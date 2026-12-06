"""BloodLink backend — FastAPI + Motor (MongoDB).

Single-file Phase 1 implementation per /app/BACKEND_CONTRACT.md.
"""

import os
import asyncio
import hmac
import logging
import random
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import (
    APIRouter,
    Body,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.middleware.cors import CORSMiddleware

# ---------- bootstrap ----------

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")

JWT_SECRET = os.environ.get("JWT_SECRET") or (_ for _ in ()).throw(RuntimeError("JWT_SECRET is required"))
JWT_ALG = "HS256"
JWT_TTL_HOURS = 24 * 7
CRON_SECRET = os.environ.get("WEBHOOK_CRON_SECRET") or (_ for _ in ()).throw(RuntimeError("WEBHOOK_CRON_SECRET is required"))
# SEED_DEMO_DATA=true turns on the seeded demo accounts + records. Always
# turn it OFF in production once you have real admins.
SEED_DEMO_DATA = os.environ.get("SEED_DEMO_DATA", "false").lower() in ("1", "true", "yes")

CRITICAL_ACCEPT_WINDOW_SECONDS = 600
DONOR_WAIT_DAYS = 90
DONOR_ESCALATION_RADIUS_KM = 10
MATCH_DEFAULT_RADIUS_KM = 10

BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
COMPONENTS = ["RED_CELLS", "PLATELETS", "PLASMA", "WHOLE_BLOOD"]
URGENCIES = ["Critical", "Urgent", "Standard"]
REQUEST_STATUSES = [
    "REQUESTED", "MATCHED_NOTIFIED", "ACCEPTED_RESERVED",
    "DISPATCHED", "FULFILLED", "CANCELLED",
]
BAG_STATUSES = ["AVAILABLE", "RESERVED", "DISPATCHED", "EXPIRED"]
CITIES = ["Mumbai", "Pune", "Nagpur", "Nashik", "Chhatrapati Sambhajinagar"]
CITY_CENTERS = {
    "Mumbai": (19.076, 72.8777),
    "Pune": (18.5204, 73.8567),
    "Nagpur": (21.1458, 79.0882),
    "Nashik": (19.9975, 73.7898),
    "Chhatrapati Sambhajinagar": (19.8762, 75.3433),
}
RED_CELL_COMPAT = {
    "A+": ["A-", "O+", "O-"], "A-": ["O-"],
    "B+": ["B-", "O+", "O-"], "B-": ["O-"],
    "AB+": ["AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
    "AB-": ["A-", "B-", "O-"],
    "O+": ["O-"], "O-": [],
}

logger = logging.getLogger("bloodlink")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

mongo = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = mongo[os.environ["DB_NAME"]]

app = FastAPI()
api = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)

# ---------- indexes ----------

INDEXES: Dict[str, List[IndexModel]] = {
    "users": [
        IndexModel([("email", ASCENDING)], unique=True, name="email_uniq"),
        IndexModel([("hospitalLoc", "2dsphere")], name="user_loc_2dsphere"),
    ],
    "banks": [IndexModel([("loc", "2dsphere")], name="bank_loc_2dsphere")],
    "bags": [
        IndexModel(
            [("bankId", ASCENDING), ("bloodGroup", ASCENDING), ("component", ASCENDING),
             ("status", ASCENDING), ("expiresOn", ASCENDING)],
            name="bag_fefo",
        ),
        IndexModel([("expiresOn", ASCENDING)], name="bag_expires"),
    ],
    "requests": [
        IndexModel([("hospitalId", ASCENDING), ("status", ASCENDING),
                    ("createdAt", DESCENDING)], name="req_hospital"),
        IndexModel([("assignedBankId", ASCENDING), ("status", ASCENDING)], name="req_bank"),
    ],
    "notifications": [
        IndexModel([("userId", ASCENDING), ("at", DESCENDING)], name="notif_user"),
    ],
}


async def ensure_indexes():
    for col, models in INDEXES.items():
        for m in models:
            try:
                await db[col].create_indexes([m])
            except Exception as exc:
                logger.error("index %s.%s: %s", col, m.document["name"], exc)

# ---------- helpers ----------

def now_dt() -> datetime:
    return datetime.now(timezone.utc)

def now_iso() -> str:
    return now_dt().isoformat()

def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"

def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")

def check_password(pw: str, h: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode("utf-8"), h.encode("utf-8"))
    except Exception:
        return False

def issue_token(user_id: str, role: str) -> str:
    payload = {
        "sub": user_id, "role": role,
        "exp": now_dt() + timedelta(hours=JWT_TTL_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)

def strip_user(u: dict) -> dict:
    u = {**u}
    u.pop("passwordHash", None)
    u.pop("_id", None)
    return u

def classify_stock(n: int) -> str:
    if n >= 6: return "healthy"
    if n >= 3: return "low"
    return "shortage"

def is_expiring_soon(expires_on: str) -> bool:
    try:
        dt = datetime.fromisoformat(expires_on.replace("Z", "+00:00"))
        delta = (dt - now_dt()).total_seconds() / 86400
        return 0 <= delta <= 5
    except Exception:
        return False

async def current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
) -> dict:
    if not creds:
        raise HTTPException(401, "Please sign in.")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Please sign in.")
    user = await db.users.find_one({"id": payload["sub"]})
    if not user:
        raise HTTPException(401, "Please sign in.")
    return strip_user(user)

def require_role(*roles: str):
    async def dep(user: dict = Depends(current_user)):
        if user["role"] not in roles:
            raise HTTPException(403, "That action is not allowed for your role.")
        return user
    return dep

# ---------- events (WebSocket) ----------

class Hub:
    def __init__(self):
        self._by_user: Dict[str, List[WebSocket]] = {}
        self._by_role: Dict[str, List[WebSocket]] = {}

    async def connect(self, ws: WebSocket, user_id: str, role: str):
        await ws.accept()
        self._by_user.setdefault(user_id, []).append(ws)
        self._by_role.setdefault(role, []).append(ws)

    def disconnect(self, ws: WebSocket, user_id: str, role: str):
        for lst in (self._by_user.get(user_id, []), self._by_role.get(role, [])):
            if ws in lst:
                lst.remove(ws)

    async def to_user(self, user_id: str, event: str, data: Any):
        await self._send(self._by_user.get(user_id, []), event, data)

    async def to_role(self, role: str, event: str, data: Any):
        await self._send(self._by_role.get(role, []), event, data)

    async def broadcast(self, event: str, data: Any):
        seen = set()
        for lst in list(self._by_user.values()):
            for ws in lst:
                if id(ws) in seen: continue
                seen.add(id(ws))
                try:
                    await ws.send_json({"event": event, "data": data})
                except Exception:
                    pass

    async def _send(self, lst: List[WebSocket], event: str, data: Any):
        for ws in list(lst):
            try:
                await ws.send_json({"event": event, "data": data})
            except Exception:
                pass

hub = Hub()

# ---------- schemas ----------

class LoginIn(BaseModel):
    email: EmailStr
    password: str
    role: str

class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    role: str
    name: str
    city: Optional[str] = None
    address: Optional[str] = None
    contactPhone: Optional[str] = None
    licenseNumber: Optional[str] = None
    phone: Optional[str] = None
    bloodGroup: Optional[str] = None
    lastDonationOn: Optional[str] = None

class CreateRequestIn(BaseModel):
    bloodGroup: str
    component: str
    units: int = Field(ge=1, le=50)
    urgency: str
    requiredBy: Optional[str] = None
    note: Optional[str] = Field(default="", max_length=200)
    deliveryAddress: Optional[str] = ""

class UpdateRequestIn(BaseModel):
    bloodGroup: Optional[str] = None
    component: Optional[str] = None
    units: Optional[int] = Field(default=None, ge=1, le=50)
    urgency: Optional[str] = None
    requiredBy: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=200)
    deliveryAddress: Optional[str] = None

class AddBagsIn(BaseModel):
    entries: List[dict]

# ---------- auth ----------

@api.post("/auth/register")
async def register(payload: RegisterIn):
    if payload.role == "admin":
        raise HTTPException(400, "Admin accounts cannot be created here.")
    if payload.role not in ("hospital", "bank", "donor"):
        raise HTTPException(400, "Unknown role.")
    exists = await db.users.find_one({"email": payload.email.lower()})
    if exists:
        raise HTTPException(409, "An account with this email already exists.")
    verified = payload.role == "donor"
    user = {
        "id": new_id("user"),
        "email": payload.email.lower(),
        "passwordHash": hash_password(payload.password),
        "role": payload.role,
        "name": payload.name,
        "city": payload.city,
        "address": payload.address,
        "contactPhone": payload.contactPhone,
        "phone": payload.phone,
        "bloodGroup": payload.bloodGroup,
        "lastDonationOn": payload.lastDonationOn,
        "licenseNumber": payload.licenseNumber,
        "availableForAlerts": payload.role == "donor",
        "bankId": None,
        "verified": verified,
        "authProvider": "password",
        "createdAt": now_iso(),
    }
    if payload.role == "donor" and payload.city and payload.city in CITY_CENTERS:
        lat, lng = CITY_CENTERS[payload.city]
        user["hospitalLoc"] = {"type": "Point", "coordinates": [lng, lat]}
    await db.users.insert_one(user)
    if not verified:
        await db.pending_verifications.insert_one({
            "id": new_id("pend"), "userId": user["id"], "role": payload.role,
            "name": payload.name, "city": payload.city, "submittedAt": now_iso(),
        })
    safe = strip_user(user)
    token = issue_token(user["id"], user["role"]) if verified else None
    return {"user": safe, "token": token}

@api.post("/auth/login")
async def login(payload: LoginIn):
    user = await db.users.find_one({
        "email": payload.email.lower(), "role": payload.role,
    })
    if not user or not check_password(payload.password, user["passwordHash"]):
        raise HTTPException(401, "Email or password is incorrect.")
    return {"user": strip_user(user), "token": issue_token(user["id"], user["role"])}

@api.post("/auth/logout")
async def logout(user: dict = Depends(current_user)):
    return {"ok": True}

@api.get("/auth/me")
async def me(user: dict = Depends(current_user)):
    return user

@api.get("/meta/cities")
async def cities():
    return CITIES

# ---------- requests (hospital-driven) ----------

def req_doc_safe(r: dict) -> dict:
    r = {**r}
    r.pop("_id", None)
    return r

def push_status(r: dict, status: str, by: str):
    r["status"] = status
    r["statusHistory"].append({"status": status, "at": now_iso(), "by": by})

async def emit_request_update(r: dict):
    data = {"request": r}
    await hub.to_user(r["hospitalId"], "request.status_changed", data)
    if r.get("assignedBankId"):
        bank_user = await db.users.find_one({"role": "bank", "bankId": r["assignedBankId"]})
        if bank_user:
            await hub.to_user(bank_user["id"], "request.status_changed", data)
    await hub.to_role("admin", "request.status_changed", data)

@api.post("/requests")
async def create_request(payload: CreateRequestIn, user: dict = Depends(require_role("hospital"))):
    if payload.bloodGroup not in BLOOD_GROUPS: raise HTTPException(400, "Choose a valid blood group.")
    if payload.component not in COMPONENTS: raise HTTPException(400, "Choose a valid component.")
    if payload.urgency not in URGENCIES: raise HTTPException(400, "Choose a valid urgency.")
    window_min = CRITICAL_ACCEPT_WINDOW_SECONDS // 60 if payload.urgency == "Critical" else 60
    req = {
        "id": new_id("req"),
        "hospitalId": user["id"],
        "bloodGroup": payload.bloodGroup,
        "component": payload.component,
        "units": payload.units,
        "urgency": payload.urgency,
        "status": "REQUESTED",
        "requiredBy": payload.requiredBy or (now_dt() + timedelta(hours=3)).isoformat(),
        "note": payload.note or "",
        "deliveryAddress": payload.deliveryAddress or user.get("address") or "",
        "createdAt": now_iso(),
        "acceptDeadline": (now_dt() + timedelta(minutes=window_min)).isoformat(),
        "assignedBankId": None,
        "alertedBankIds": [],
        "reservedBagIds": [],
        "escalatedToDonors": False,
        "statusHistory": [{"status": "REQUESTED", "at": now_iso(), "by": user["name"]}],
    }
    await db.requests.insert_one(req)
    await hub.to_role("admin", "request.created", {"request": req_doc_safe(req)})

    if payload.urgency == "Critical":
        matches = await compute_matches(req, radius_km=MATCH_DEFAULT_RADIUS_KM,
                                        sort_by="best", include_alts=False)
        top3 = [m for m in matches if not m.get("isCompatibleAlternative") and m["unitsAvailable"] > 0][:3]
        if top3:
            req["alertedBankIds"] = [m["bank"]["id"] for m in top3]
            push_status(req, "MATCHED_NOTIFIED", "System")
            await db.requests.replace_one({"id": req["id"]}, req)
            for m in top3:
                bank_user = await db.users.find_one({"role": "bank", "bankId": m["bank"]["id"]})
                if bank_user:
                    await _notify(bank_user["id"],
                                  f"New Critical request: {req['bloodGroup']} "
                                  f"{req['component'].replace('_', ' ').lower()}, {req['units']} units")
                    await hub.to_user(bank_user["id"], "bank.incoming_request",
                                      {"request": req_doc_safe(req)})
            await emit_request_update(req_doc_safe(req))
    return req_doc_safe(req)


async def compute_matches(req: dict, radius_km: float, sort_by: str, include_alts: bool) -> list:
    hospital = await db.users.find_one({"id": req["hospitalId"]})
    city = hospital.get("city") if hospital else "Mumbai"
    center = hospital.get("hospitalLoc")
    pipeline: List[dict]
    if center:
        pipeline = [{
            "$geoNear": {
                "near": center, "distanceField": "distanceMeters",
                "maxDistance": radius_km * 1000, "spherical": True,
                "query": {"city": city},
            }
        }]
    else:
        pipeline = [{"$match": {"city": city}}]
    banks = await db.banks.aggregate(pipeline).to_list(50)

    async def build(bank: dict, group: str, is_alt: bool, idx: int) -> dict:
        bags = await db.bags.find({
            "bankId": bank["id"], "bloodGroup": group,
            "component": req["component"], "status": "AVAILABLE",
        }).to_list(500)
        expiring = sum(1 for b in bags if is_expiring_soon(b["expiresOn"]))
        dist_km = (bank.get("distanceMeters", (idx + 1) * 1500) / 1000.0)
        eta = 6 + round(dist_km * 2.2)
        n = len(bags)
        enough = n >= req["units"]
        reason = ("Compatible alternative with units available" if is_alt
                  else "No matching units in stock" if n == 0
                  else f"Only {n} of {req['units']} units" if not enough
                  else "Has units expiring soon" if expiring > 0
                  else "Enough stock, close by")
        return {
            "bank": {k: bank[k] for k in ("id", "name", "type", "city", "address",
                                           "lat", "lng", "contactPhone", "lastStockUpdateAt")
                     if k in bank},
            "distanceKm": round(dist_km, 2),
            "etaMinutes": eta,
            "unitsAvailable": n,
            "expiringUnits": expiring,
            "rank": 0,
            "reason": reason,
            "isCompatibleAlternative": is_alt,
            "alternativeGroup": group if is_alt else None,
        }

    exact = [await build(b, req["bloodGroup"], False, i) for i, b in enumerate(banks)]

    def sort_best(xs):
        return sorted(xs, key=lambda m: (
            -(1 if m["unitsAvailable"] >= req["units"] else 0),
            -m["unitsAvailable"], m["distanceKm"],
        ))
    def sort_fast(xs): return sorted(xs, key=lambda m: m["etaMinutes"])

    exact = sort_fast(exact) if sort_by == "fastest" else sort_best(exact)

    alts: List[dict] = []
    if include_alts and sum(m["unitsAvailable"] for m in exact) == 0:
        for alt_group in RED_CELL_COMPAT.get(req["bloodGroup"], []):
            for i, b in enumerate(banks):
                m = await build(b, alt_group, True, i)
                if m["unitsAvailable"] > 0:
                    alts.append(m)
        alts = sort_fast(alts) if sort_by == "fastest" else sort_best(alts)

    for i, m in enumerate(exact): m["rank"] = i + 1
    for i, m in enumerate(alts): m["rank"] = len(exact) + i + 1
    return exact + alts

@api.get("/requests/{rid}/matches")
async def get_matches(
    rid: str,
    radiusKm: float = Query(MATCH_DEFAULT_RADIUS_KM, ge=1, le=100),
    sortBy: str = Query("best"),
    user: dict = Depends(require_role("hospital")),
):
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    return await compute_matches(req, radiusKm, sortBy, include_alts=True)

@api.post("/requests/{rid}/send-to-bank")
async def send_to_bank(rid: str, bankId: str = Body(..., embed=True),
                      user: dict = Depends(require_role("hospital"))):
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] not in ("REQUESTED", "MATCHED_NOTIFIED"):
        raise HTTPException(409, "This request can no longer be edited.")
    if not await db.banks.find_one({"id": bankId}, {"_id": 1}):
        raise HTTPException(404, "Bank not found.")
    req["assignedBankId"] = bankId
    push_status(req, "MATCHED_NOTIFIED", "System")
    await db.requests.replace_one({"id": rid}, req)
    bank_user = await db.users.find_one({"role": "bank", "bankId": bankId})
    if bank_user:
        await _notify(bank_user["id"], f"New request: {req['bloodGroup']} {req['units']} units")
        await hub.to_user(bank_user["id"], "bank.incoming_request", {"request": req_doc_safe(req)})
    await emit_request_update(req_doc_safe(req))
    return req_doc_safe(req)

@api.get("/requests/{rid}")
async def get_request(rid: str, user: dict = Depends(current_user)):
    req = await db.requests.find_one({"id": rid})
    if not req: raise HTTPException(404, "Request not found.")
    role = user["role"]
    if role == "hospital" and req["hospitalId"] != user["id"]:
        raise HTTPException(403, "Not allowed.")
    if role == "bank" and req.get("assignedBankId") != user.get("bankId"):
        if user.get("bankId") not in req.get("alertedBankIds", []):
            raise HTTPException(403, "Not allowed.")
    if role == "donor":
        # Donors see requests only via their nearby/history views, not by id.
        raise HTTPException(403, "Not allowed.")
    return req_doc_safe(req)

@api.get("/requests")
async def list_requests(
    hospitalId: Optional[str] = None, bankId: Optional[str] = None,
    status: Optional[str] = None, user: dict = Depends(current_user),
):
    q: Dict[str, Any] = {}
    role = user["role"]
    if role == "hospital":
        q["hospitalId"] = user["id"]
    elif role == "bank":
        q["assignedBankId"] = user.get("bankId")
    elif role == "admin":
        if hospitalId: q["hospitalId"] = hospitalId
        if bankId: q["assignedBankId"] = bankId
    else:
        # Donors: use /donors/{id}/nearby for an identity-stripped view.
        raise HTTPException(403, "Not allowed.")
    if status: q["status"] = status
    rows = await db.requests.find(q, {"_id": 0}).sort("createdAt", -1).to_list(500)
    return rows

@api.post("/requests/{rid}/cancel")
async def cancel_request(rid: str, user: dict = Depends(require_role("hospital"))):
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] in ("DISPATCHED", "FULFILLED", "CANCELLED"):
        raise HTTPException(409, "This request can no longer be edited.")
    # Release reserved bags
    if req.get("reservedBagIds"):
        await db.bags.update_many(
            {"id": {"$in": req["reservedBagIds"]}, "status": "RESERVED"},
            {"$set": {"status": "AVAILABLE", "reservedForRequestId": None}},
        )
        req["reservedBagIds"] = []
    push_status(req, "CANCELLED", "Hospital")
    await db.requests.replace_one({"id": rid}, req)
    await emit_request_update(req_doc_safe(req))
    return req_doc_safe(req)

@api.patch("/requests/{rid}")
async def update_request(rid: str, patch: UpdateRequestIn,
                         user: dict = Depends(require_role("hospital"))):
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] != "REQUESTED":
        raise HTTPException(409, "This request can no longer be edited.")
    updates = {k: v for k, v in patch.model_dump(exclude_unset=True).items() if v is not None}
    if "bloodGroup" in updates and updates["bloodGroup"] not in BLOOD_GROUPS:
        raise HTTPException(400, "Invalid blood group.")
    if "component" in updates and updates["component"] not in COMPONENTS:
        raise HTTPException(400, "Invalid component.")
    if "urgency" in updates and updates["urgency"] not in URGENCIES:
        raise HTTPException(400, "Invalid urgency.")
    if "units" in updates and not (1 <= int(updates["units"]) <= 50):
        raise HTTPException(400, "Units must be between 1 and 50.")
    await db.requests.update_one({"id": rid}, {"$set": updates})
    req = await db.requests.find_one({"id": rid})
    await emit_request_update(req_doc_safe(req))
    return req_doc_safe(req)

# ---------- bank ----------

@api.post("/requests/{rid}/accept")
async def bank_accept(rid: str, user: dict = Depends(require_role("bank"))):
    bank_id = user.get("bankId")
    if not bank_id: raise HTTPException(400, "Your bank is not configured.")

    # Atomic-ish via optimistic locking (demo preview may lack replica set).
    # 1) Lock the request by status.
    req = await db.requests.find_one_and_update(
        {"id": rid, "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]}},
        {"$set": {"status": "_LOCKED_"}},
        return_document=True,
    )
    if not req:
        raise HTTPException(409, "Another bank already accepted this request.")
    try:
        bags = await db.bags.find({
            "bankId": bank_id, "bloodGroup": req["bloodGroup"],
            "component": req["component"], "status": "AVAILABLE",
        }).sort("expiresOn", 1).to_list(500)
        if len(bags) < req["units"]:
            # revert status
            await db.requests.update_one(
                {"id": rid},
                {"$set": {"status": req["statusHistory"][-1]["status"]}},
            )
            raise HTTPException(409, "Not enough units available.")
        picks = bags[: req["units"]]
        pick_ids = [b["id"] for b in picks]
        res = await db.bags.update_many(
            {"id": {"$in": pick_ids}, "status": "AVAILABLE"},
            {"$set": {"status": "RESERVED", "reservedForRequestId": rid}},
        )
        if res.modified_count < req["units"]:
            # Roll back: free whatever we grabbed.
            await db.bags.update_many(
                {"id": {"$in": pick_ids}, "reservedForRequestId": rid},
                {"$set": {"status": "AVAILABLE", "reservedForRequestId": None}},
            )
            await db.requests.update_one(
                {"id": rid},
                {"$set": {"status": req["statusHistory"][-1]["status"]}},
            )
            raise HTTPException(409, "Not enough units available.")
        push_status(req, "ACCEPTED_RESERVED", user["name"])
        req["assignedBankId"] = bank_id
        req["reservedBagIds"] = pick_ids
        await db.requests.replace_one({"id": rid}, req)
        await emit_request_update(req_doc_safe(req))
        await hub.to_role("admin", "bank.stock_changed", {"bankId": bank_id})
        return {"request": req_doc_safe(req), "bagIds": pick_ids}
    except HTTPException:
        raise
    except Exception as e:
        # On unexpected error, revert
        await db.requests.update_one(
            {"id": rid}, {"$set": {"status": req["statusHistory"][-1]["status"]}},
        )
        raise HTTPException(500, "We could not accept the request.") from e

@api.post("/requests/{rid}/dispatch")
async def bank_dispatch(rid: str, user: dict = Depends(require_role("bank"))):
    req = await db.requests.find_one({"id": rid, "assignedBankId": user.get("bankId")})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] != "ACCEPTED_RESERVED":
        raise HTTPException(409, "This request cannot be dispatched right now.")
    await db.bags.update_many(
        {"id": {"$in": req.get("reservedBagIds", [])}, "status": "RESERVED"},
        {"$set": {"status": "DISPATCHED"}},
    )
    push_status(req, "DISPATCHED", user["name"])
    await db.requests.replace_one({"id": rid}, req)
    await emit_request_update(req_doc_safe(req))
    await hub.to_role("admin", "bank.stock_changed", {"bankId": user.get("bankId")})
    return req_doc_safe(req)

@api.post("/requests/{rid}/decline")
async def bank_decline(rid: str, user: dict = Depends(require_role("bank"))):
    req = await db.requests.find_one({"id": rid})
    if not req: raise HTTPException(404, "Request not found.")
    bank_id = user.get("bankId")
    if req.get("assignedBankId") == bank_id:
        await db.requests.update_one({"id": rid},
                                     {"$set": {"assignedBankId": None,
                                               "status": "REQUESTED"}})
    await db.requests.update_one({"id": rid},
                                 {"$pull": {"alertedBankIds": bank_id}})
    return {"ok": True}

@api.get("/banks/{bid}/summary")
async def bank_summary(bid: str, user: dict = Depends(current_user)):
    # Private inventory: only the owning bank or an admin may view counts.
    if user["role"] == "bank" and user.get("bankId") != bid:
        raise HTTPException(403, "Not allowed.")
    if user["role"] not in ("bank", "admin"):
        raise HTTPException(403, "Not allowed.")
    bank = await db.banks.find_one({"id": bid}, {"_id": 0})
    if not bank: raise HTTPException(404, "Bank not found.")
    counts = {g: 0 for g in BLOOD_GROUPS}
    async for bag in db.bags.find({"bankId": bid, "status": "AVAILABLE"}, {"bloodGroup": 1}):
        counts[bag["bloodGroup"]] = counts.get(bag["bloodGroup"], 0) + 1
    return {"bank": bank, "stock": counts}

@api.get("/banks/{bid}/bags")
async def list_bags(bid: str, user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    return await db.bags.find({"bankId": bid}, {"_id": 0}).sort("expiresOn", 1).to_list(1000)

@api.post("/banks/{bid}/bags")
async def add_bags(bid: str, payload: AddBagsIn, user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    now = now_iso()
    docs = []
    for e in payload.entries:
        if e.get("bloodGroup") not in BLOOD_GROUPS or e.get("component") not in COMPONENTS:
            continue
        docs.append({
            "id": new_id("bag"), "bankId": bid,
            "bloodGroup": e["bloodGroup"], "component": e["component"],
            "status": "AVAILABLE",
            "collectedOn": e.get("collectedOn") or now,
            "expiresOn": e.get("expiresOn") or (now_dt() + timedelta(days=35)).isoformat(),
            "reservedForRequestId": None,
        })
    if docs:
        await db.bags.insert_many(docs)
        await db.banks.update_one({"id": bid}, {"$set": {"lastStockUpdateAt": now}})
        await hub.to_role("admin", "bank.stock_changed", {"bankId": bid})
    return [{k: v for k, v in d.items() if k != "_id"} for d in docs]

@api.patch("/bags/{bag_id}/status")
async def bag_set_status(bag_id: str, status: str = Body(..., embed=True),
                         user: dict = Depends(require_role("bank"))):
    bag = await db.bags.find_one({"id": bag_id})
    if not bag: raise HTTPException(404, "Bag not found.")
    if bag.get("bankId") != user.get("bankId"): raise HTTPException(403, "Not allowed.")
    cur, nxt = bag["status"], status
    allowed = {
        "AVAILABLE": {"RESERVED"}, "RESERVED": {"AVAILABLE", "DISPATCHED"},
    }
    if nxt not in allowed.get(cur, set()):
        raise HTTPException(409, "That status change is not allowed.")
    await db.bags.update_one({"id": bag_id}, {"$set": {"status": nxt}})
    await hub.to_role("admin", "bank.stock_changed", {"bankId": bag["bankId"]})
    return {"ok": True}

@api.get("/banks/{bid}/stats")
async def bank_stats(bid: str, user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    all_bags = await db.bags.find({"bankId": bid}).to_list(2000)
    available = sum(1 for b in all_bags if b["status"] == "AVAILABLE")
    reserved = sum(1 for b in all_bags if b["status"] == "RESERVED")
    expiring_bags = [b for b in all_bags if b["status"] == "AVAILABLE" and is_expiring_soon(b["expiresOn"])]
    expiring_bags.sort(key=lambda b: b["expiresOn"])
    incoming = await db.requests.count_documents({"assignedBankId": bid, "status": "MATCHED_NOTIFIED"})
    return {
        "available": available, "reserved": reserved,
        "expiringSoon": len(expiring_bags), "incoming": incoming,
        "expiringList": [{k: b[k] for k in ("id", "bloodGroup", "component", "expiresOn")}
                         for b in expiring_bags[:5]],
    }

@api.get("/banks/{bid}/requests")
async def bank_requests(bid: str, tab: str = "incoming",
                        user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    filt = {
        "incoming": {"status": "MATCHED_NOTIFIED"},
        "accepted": {"status": "ACCEPTED_RESERVED"},
        "dispatched": {"status": "DISPATCHED"},
        "completed": {"status": {"$in": ["FULFILLED", "CANCELLED"]}},
    }.get(tab, {})
    return await db.requests.find({"assignedBankId": bid, **filt}, {"_id": 0}).sort("createdAt", -1).to_list(500)

@api.get("/banks/{bid}/surplus")
async def bank_surplus(bid: str, user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    bags = await db.bags.find({"bankId": bid, "status": "AVAILABLE"}).to_list(2000)
    by_key: Dict[str, int] = {}
    for b in bags:
        if is_expiring_soon(b["expiresOn"]):
            key = f"{b['bloodGroup']}|{b['component']}"
            by_key[key] = by_key.get(key, 0) + 1
    return [
        {"bloodGroup": k.split("|")[0], "component": k.split("|")[1], "units": v}
        for k, v in by_key.items()
    ]

# ---------- hospital stats ----------

@api.get("/hospitals/{hid}/stats")
async def hospital_stats(hid: str, user: dict = Depends(require_role("hospital"))):
    if user["id"] != hid: raise HTTPException(403, "Not allowed.")
    rows = await db.requests.find({"hospitalId": hid}).to_list(2000)
    active = sum(1 for r in rows if r["status"] not in ("FULFILLED", "CANCELLED"))
    month_start = datetime(now_dt().year, now_dt().month, 1, tzinfo=timezone.utc).isoformat()
    fulfilled = 0
    diffs: List[float] = []
    for r in rows:
        last_f = next((s for s in reversed(r["statusHistory"]) if s["status"] == "FULFILLED"), None)
        if last_f and last_f["at"] >= month_start:
            fulfilled += 1
        req_at = next((s["at"] for s in r["statusHistory"] if s["status"] == "REQUESTED"), None)
        acc_at = next((s["at"] for s in r["statusHistory"] if s["status"] == "ACCEPTED_RESERVED"), None)
        if req_at and acc_at:
            diffs.append((datetime.fromisoformat(acc_at) - datetime.fromisoformat(req_at)).total_seconds() / 60)
    avg = round(sum(diffs) / len(diffs)) if diffs else None
    return {"active": active, "fulfilledThisMonth": fulfilled, "avgAcceptMin": avg}

# ---------- donor ----------

@api.get("/donors/{did}/eligibility")
async def donor_eligibility(did: str, user: dict = Depends(require_role("donor", "admin"))):
    if user["role"] == "donor" and user["id"] != did: raise HTTPException(403, "Not allowed.")
    u = await db.users.find_one({"id": did}, {"_id": 0})
    if not u: raise HTTPException(404, "Donor not found.")
    if not u.get("lastDonationOn"):
        return {"eligible": True, "eligibleOn": None, "daysRemaining": 0, "waitDays": DONOR_WAIT_DAYS}
    last = datetime.fromisoformat(u["lastDonationOn"].replace("Z", "+00:00"))
    eligible_on = last + timedelta(days=DONOR_WAIT_DAYS)
    rem = max(0, (eligible_on - now_dt()).days)
    return {"eligible": rem == 0, "eligibleOn": eligible_on.isoformat(),
            "daysRemaining": rem, "waitDays": DONOR_WAIT_DAYS}

@api.get("/donors/{did}/nearby")
async def donor_nearby(did: str, user: dict = Depends(require_role("donor"))):
    if user["id"] != did: raise HTTPException(403, "Not allowed.")
    reqs = await db.requests.find(
        {"urgency": {"$in": ["Critical", "Urgent"]},
         "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]}},
        {"_id": 0},
    ).sort("createdAt", -1).to_list(10)
    # Scrub hospital identifiers
    for r in reqs:
        hosp = await db.users.find_one({"id": r["hospitalId"]}, {"city": 1})
        r["hospitalArea"] = hosp.get("city") if hosp else None
        r["hospitalId"] = None
    return reqs

@api.get("/donors/{did}/history")
async def donor_history(did: str, user: dict = Depends(require_role("donor", "admin"))):
    if user["role"] == "donor" and user["id"] != did: raise HTTPException(403, "Not allowed.")
    u = await db.users.find_one({"id": did}, {"_id": 0})
    if not u or not u.get("lastDonationOn"): return []
    return [{"id": "hist_1", "at": u["lastDonationOn"], "place": "City Central Blood Bank",
             "bloodGroup": u.get("bloodGroup", "O+")}]

@api.post("/donors/{did}/accept/{rid}")
async def donor_accept(did: str, rid: str, user: dict = Depends(require_role("donor"))):
    if user["id"] != did: raise HTTPException(403, "Not allowed.")
    req = await db.requests.find_one({"id": rid})
    if not req: raise HTTPException(404, "Request not found.")
    # Only reveal hospital contact if this request was actually escalated to
    # donors AND this donor is eligible to see it: opted-in, group-compatible,
    # within radius of the hospital, and still in an actionable status.
    if not req.get("escalatedToDonors"):
        raise HTTPException(403, "This request has not been escalated to donors.")
    if req.get("status") in ("FULFILLED", "CANCELLED", "DISPATCHED"):
        raise HTTPException(409, "This request can no longer be edited.")
    if not user.get("availableForAlerts"):
        raise HTTPException(403, "You are not opted in for donor alerts.")
    donor_group = user.get("bloodGroup")
    req_group = req.get("bloodGroup")
    if donor_group and req_group and donor_group != req_group:
        if donor_group not in RED_CELL_COMPAT.get(req_group, []):
            raise HTTPException(403, "Your blood group is not compatible with this request.")
    # Distance check: donor must be within DONOR_ESCALATION_RADIUS_KM of the hospital.
    hosp = await db.users.find_one({"id": req["hospitalId"]})
    if not hosp: raise HTTPException(404, "Request not found.")
    h_loc = hosp.get("hospitalLoc")
    if h_loc and user.get("hospitalLoc"):
        near = await db.users.count_documents({
            "id": user["id"],
            "hospitalLoc": {
                "$nearSphere": {
                    "$geometry": h_loc,
                    "$maxDistance": DONOR_ESCALATION_RADIUS_KM * 1000,
                },
            },
        })
        if not near:
            raise HTTPException(403, "You are outside this request's donor radius.")
    await _notify(req["hospitalId"], "A donor has accepted your request.")
    return {"hospital": {"name": hosp["name"], "address": hosp.get("address", ""),
                         "phone": hosp.get("contactPhone", "")}}

# ---------- admin ----------

@api.get("/admin/overview")
async def admin_overview(city: Optional[str] = None, user: dict = Depends(require_role("admin"))):
    bank_filter = {"city": city} if city else {}
    banks = await db.banks.count_documents(bank_filter)
    hosp_filter = {"role": "hospital"}
    if city: hosp_filter["city"] = city
    hospitals = await db.users.count_documents(hosp_filter)
    active_req_filter = {"status": {"$nin": ["FULFILLED", "CANCELLED"]}}
    if city:
        hosp_ids = [u["id"] async for u in db.users.find(hosp_filter, {"id": 1})]
        active_req_filter["hospitalId"] = {"$in": hosp_ids}
    active = await db.requests.count_documents(active_req_filter)
    bank_ids = [b["id"] async for b in db.banks.find(bank_filter, {"id": 1})]
    expiring = 0
    async for b in db.bags.find({"bankId": {"$in": bank_ids}, "status": "AVAILABLE"},
                                 {"expiresOn": 1}):
        if is_expiring_soon(b["expiresOn"]): expiring += 1
    # recent activity
    recent: List[dict] = []
    async for r in db.requests.find({}, {"statusHistory": 1, "bloodGroup": 1, "urgency": 1}):
        for s in r.get("statusHistory", []):
            recent.append({"status": s["status"], "at": s["at"], "by": s.get("by", ""),
                           "requestId": r.get("id"), "bloodGroup": r["bloodGroup"],
                           "urgency": r["urgency"]})
    recent.sort(key=lambda a: a["at"], reverse=True)
    return {"banks": banks, "hospitals": hospitals, "activeRequests": active,
            "expiringSoon": expiring, "recentActivity": recent[:10]}

@api.get("/admin/map")
async def admin_map(user: dict = Depends(require_role("admin"))):
    out = []
    i = 0
    async for b in db.banks.find({}, {"_id": 0}):
        out.append({
            "id": b["id"], "lat": b["lat"], "lng": b["lng"], "label": b["name"],
            "color": ["teal", "amber", "rose"][i % 3], "rankNumber": None,
        })
        i += 1
    return out

@api.get("/admin/verifications")
async def admin_verifications(user: dict = Depends(require_role("admin"))):
    return await db.pending_verifications.find({}, {"_id": 0}).to_list(500)

@api.post("/admin/verifications/{pid}/approve")
async def admin_approve(pid: str, user: dict = Depends(require_role("admin"))):
    pending = await db.pending_verifications.find_one({"id": pid})
    if not pending: raise HTTPException(404, "Not found.")
    await db.users.update_one({"id": pending["userId"]}, {"$set": {"verified": True}})
    await db.pending_verifications.delete_one({"id": pid})
    return {"ok": True}

@api.post("/admin/verifications/{pid}/reject")
async def admin_reject(pid: str, reason: str = Body("", embed=True),
                       user: dict = Depends(require_role("admin"))):
    await db.pending_verifications.delete_one({"id": pid})
    return {"ok": True}

@api.get("/admin/users")
async def admin_users(role: Optional[str] = None, city: Optional[str] = None,
                      status: Optional[str] = None,
                      user: dict = Depends(require_role("admin"))):
    q: Dict[str, Any] = {}
    if role: q["role"] = role
    if city: q["city"] = city
    if status == "verified": q["verified"] = True
    elif status == "pending": q["verified"] = False
    rows = await db.users.find(q, {"_id": 0, "passwordHash": 0}).to_list(500)
    return rows

@api.post("/admin/reset-demo-data")
async def admin_reset_demo(user: dict = Depends(require_role("admin"))):
    # Explicit admin action only. Hard delete is scoped to BloodLink's own
    # demo collections — never drops the database or runs on unrelated data.
    if not SEED_DEMO_DATA:
        raise HTTPException(403, "Demo reset is disabled in this environment.")
    await _wipe_and_seed()
    return {"ok": True}

# ---------- notifications ----------

async def _notify(user_id: str, text: str, kind: str = "info", data: Optional[dict] = None):
    doc = {"id": new_id("n"), "userId": user_id, "at": now_iso(),
           "text": text, "kind": kind, "read": False, "data": data}
    await db.notifications.insert_one(doc)
    doc.pop("_id", None)
    await hub.to_user(user_id, "notification.new", doc)

@api.get("/notifications")
async def list_notifications(user: dict = Depends(current_user)):
    return await db.notifications.find({"userId": user["id"]}, {"_id": 0}).sort("at", -1).to_list(100)

@api.post("/notifications/read-all")
async def read_all_notifications(user: dict = Depends(current_user)):
    await db.notifications.update_many({"userId": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}

# ---------- crons ----------

def require_cron(request: Request):
    header = request.headers.get("authorization", "")
    expected = f"Bearer {CRON_SECRET}"
    if not hmac.compare_digest(header, expected):
        raise HTTPException(401, "Unauthorized")
    return True

@api.post("/cron/bag-expiry-sweep")
async def cron_bag_expiry(request: Request, _: bool = Depends(require_cron)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    asyncio.create_task(_run_bag_expiry_sweep())
    return {"ok": True}

@api.post("/cron/accept-window-sweep")
async def cron_accept_window(request: Request, _: bool = Depends(require_cron)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    asyncio.create_task(_run_accept_window_sweep())
    return {"ok": True}

@api.post("/cron/donor-eligibility-tick")
async def cron_donor_elig(request: Request, _: bool = Depends(require_cron)):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    asyncio.create_task(asyncio.sleep(0))
    return {"ok": True}

async def _run_bag_expiry_sweep():
    now = now_iso()
    cur = db.bags.find({"status": "AVAILABLE", "expiresOn": {"$lt": now}})
    affected_banks = set()
    async for b in cur:
        affected_banks.add(b["bankId"])
        await db.bags.update_one({"id": b["id"]}, {"$set": {"status": "EXPIRED"}})
    for bid in affected_banks:
        await hub.to_role("admin", "bank.stock_changed", {"bankId": bid})

async def _run_accept_window_sweep():
    now = now_iso()
    cur = db.requests.find({
        "urgency": "Critical", "status": "MATCHED_NOTIFIED",
        "acceptDeadline": {"$lt": now}, "escalatedToDonors": False,
    })
    async for r in cur:
        await db.requests.update_one({"id": r["id"]}, {"$set": {"escalatedToDonors": True}})
        hosp = await db.users.find_one({"id": r["hospitalId"]})
        if hosp and hosp.get("hospitalLoc"):
            donors = await db.users.find({
                "role": "donor", "availableForAlerts": True, "verified": True,
                "bloodGroup": r["bloodGroup"],
                "hospitalLoc": {
                    "$near": {
                        "$geometry": hosp["hospitalLoc"],
                        "$maxDistance": DONOR_ESCALATION_RADIUS_KM * 1000,
                    }
                },
            }).to_list(50)
            for d in donors:
                await _notify(d["id"],
                              f"Critical need: {r['bloodGroup']} {r['units']} units nearby",
                              kind="critical", data={"requestId": r["id"]})
        await hub.to_user(r["hospitalId"], "request.escalated_to_donors", {"request": req_doc_safe(r)})

# ---------- WebSocket ----------

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket, token: str = Query(...)):
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        await ws.close(code=1008)
        return
    user_id, role = payload["sub"], payload["role"]
    await hub.connect(ws, user_id, role)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        hub.disconnect(ws, user_id, role)
    except Exception:
        hub.disconnect(ws, user_id, role)

# ---------- seed ----------

async def _wipe_and_seed():
    for col in ("users", "banks", "bags", "requests", "notifications",
                "pending_verifications", "events"):
        await db[col].delete_many({})
    await _seed()

async def _seed():
    bank_names = {
        "Mumbai": ["City Central Blood Bank", "Seaview Community Blood Bank", "Marine Lines Hospital Blood Bank"],
        "Pune": ["Deccan Blood Services", "Kothrud Charitable Blood Bank", "Shivajinagar Govt. Blood Centre"],
        "Nagpur": ["Orange City Blood Bank", "Maharajbagh Hospital Blood Bank", "Dharampeth Charitable Blood Centre"],
        "Nashik": ["Gangapur Blood Services", "Panchvati Govt. Blood Bank", "Nashik Road Community Blood Bank"],
        "Chhatrapati Sambhajinagar": ["Deogiri Blood Bank", "Garkheda Govt. Blood Centre", "Jalna Road Charitable Blood Bank"],
    }
    types = ["Govt", "Private", "Charitable"]
    banks_by_id: Dict[str, dict] = {}
    for city in CITIES:
        center_lat, center_lng = CITY_CENTERS[city]
        for i, name in enumerate(bank_names[city]):
            lat = center_lat + (random.random() - 0.5) * 0.08
            lng = center_lng + (random.random() - 0.5) * 0.08
            b = {
                "id": new_id("bank"), "name": name, "type": types[i % 3],
                "city": city, "address": f"Plot {i+1}, Main Road, {city}",
                "lat": lat, "lng": lng,
                "loc": {"type": "Point", "coordinates": [lng, lat]},
                "contactPhone": "+91 90000 00000",
                "lastStockUpdateAt": (now_dt() - timedelta(minutes=random.randint(0, 90))).isoformat(),
            }
            banks_by_id[b["id"]] = b
    await db.banks.insert_many(list(banks_by_id.values()))

    # Bags: 10 per bank, random distribution
    bags: List[dict] = []
    for b in banks_by_id.values():
        for _ in range(10):
            group = random.choice(BLOOD_GROUPS)
            comp = random.choice(COMPONENTS)
            collected = now_dt() - timedelta(days=random.randint(0, 25))
            expires = collected + timedelta(days=35 + random.randint(0, 10))
            bags.append({
                "id": new_id("bag"), "bankId": b["id"],
                "bloodGroup": group, "component": comp, "status": "AVAILABLE",
                "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                "reservedForRequestId": None,
            })
    # Planted scenarios: nearest Mumbai bank has zero O-; one Mumbai bank has 4 units expiring in 2-4 days
    mumbai_banks = [b for b in banks_by_id.values() if b["city"] == "Mumbai"]
    if mumbai_banks:
        nearest = mumbai_banks[0]
        bags = [bg for bg in bags if not (bg["bankId"] == nearest["id"] and bg["bloodGroup"] == "O-")]
        if len(mumbai_banks) > 1:
            expiring_bank = mumbai_banks[1]
            for i in range(4):
                bags.append({
                    "id": new_id("bag"), "bankId": expiring_bank["id"],
                    "bloodGroup": "A+", "component": "RED_CELLS", "status": "AVAILABLE",
                    "collectedOn": (now_dt() - timedelta(days=30)).isoformat(),
                    "expiresOn": (now_dt() + timedelta(days=2 + i * 0.6)).isoformat(),
                    "reservedForRequestId": None,
                })
    await db.bags.insert_many(bags)

    # Demo users
    demo_pw = hash_password("demo1234")
    hosp_bank = mumbai_banks[0]["id"] if mumbai_banks else None
    hosp_lat, hosp_lng = 19.03, 72.83
    users = [
        {"id": new_id("user"), "email": "hospital@demo.bloodlink", "passwordHash": demo_pw,
         "role": "hospital", "name": "Lotus Care Hospital", "city": "Mumbai",
         "address": "34 Marine Drive, Mumbai", "contactPhone": "+91 90000 12345",
         "hospitalLoc": {"type": "Point", "coordinates": [hosp_lng, hosp_lat]},
         "verified": True, "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "bank@demo.bloodlink", "passwordHash": demo_pw,
         "role": "bank", "name": "City Central Blood Bank", "bankId": hosp_bank,
         "city": "Mumbai", "address": "Fort, Mumbai", "licenseNumber": "MH-BB-23917",
         "contactPhone": "+91 90000 22345",
         "verified": True, "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "donor@demo.bloodlink", "passwordHash": demo_pw,
         "role": "donor", "name": "Aarav Kulkarni", "bloodGroup": "O+",
         "city": "Pune", "lastDonationOn": (now_dt() - timedelta(days=95)).isoformat(),
         "phone": "+91 98888 11223", "availableForAlerts": True,
         "hospitalLoc": {"type": "Point", "coordinates": [CITY_CENTERS["Pune"][1], CITY_CENTERS["Pune"][0]]},
         "verified": True, "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "admin@demo.bloodlink", "passwordHash": demo_pw,
         "role": "admin", "name": "BloodLink Admin",
         "verified": True, "authProvider": "password", "createdAt": now_iso()},
    ]
    await db.users.insert_many(users)
    hospital_user = users[0]

    # Six requests across statuses
    def mk_req(**kwargs):
        base = {
            "id": new_id("req"), "hospitalId": hospital_user["id"],
            "bloodGroup": "O+", "component": "RED_CELLS", "units": 2,
            "urgency": "Standard", "status": "REQUESTED",
            "requiredBy": (now_dt() + timedelta(hours=3)).isoformat(),
            "note": "", "deliveryAddress": hospital_user["address"],
            "createdAt": now_iso(),
            "acceptDeadline": (now_dt() + timedelta(minutes=10)).isoformat(),
            "assignedBankId": None, "alertedBankIds": [], "reservedBagIds": [],
            "escalatedToDonors": False,
            "statusHistory": [{"status": "REQUESTED", "at": now_iso(), "by": hospital_user["name"]}],
        }
        base.update(kwargs)
        return base
    reqs = [
        mk_req(urgency="Critical", bloodGroup="O-", units=4),
        mk_req(urgency="Urgent", bloodGroup="A+", units=3, status="MATCHED_NOTIFIED",
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=8)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=6)).isoformat(), "by": "System"},
               ]),
        mk_req(urgency="Standard", bloodGroup="AB+", component="PLASMA", units=1,
               status="DISPATCHED", assignedBankId=hosp_bank,
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=120)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=118)).isoformat(), "by": "System"},
                   {"status": "ACCEPTED_RESERVED", "at": (now_dt() - timedelta(minutes=110)).isoformat(), "by": "City Central Blood Bank"},
                   {"status": "DISPATCHED", "at": (now_dt() - timedelta(minutes=45)).isoformat(), "by": "City Central Blood Bank"},
               ]),
        mk_req(urgency="Urgent", bloodGroup="A-", units=2, status="FULFILLED",
               assignedBankId=hosp_bank,
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=600)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=598)).isoformat(), "by": "System"},
                   {"status": "ACCEPTED_RESERVED", "at": (now_dt() - timedelta(minutes=580)).isoformat(), "by": "City Central Blood Bank"},
                   {"status": "DISPATCHED", "at": (now_dt() - timedelta(minutes=520)).isoformat(), "by": "City Central Blood Bank"},
                   {"status": "FULFILLED", "at": (now_dt() - timedelta(minutes=500)).isoformat(), "by": hospital_user["name"]},
               ]),
        mk_req(urgency="Standard", component="WHOLE_BLOOD", units=1, status="CANCELLED",
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=200)).isoformat(), "by": hospital_user["name"]},
                   {"status": "CANCELLED", "at": (now_dt() - timedelta(minutes=195)).isoformat(), "by": hospital_user["name"]},
               ]),
        mk_req(urgency="Standard", bloodGroup="B+", units=1),
    ]
    await db.requests.insert_many(reqs)

    # Pending verifications
    await db.pending_verifications.insert_many([
        {"id": new_id("pend"), "userId": "x-pending-1", "role": "hospital",
         "name": "Sunrise Community Hospital", "city": "Pune",
         "submittedAt": (now_dt() - timedelta(minutes=200)).isoformat()},
        {"id": new_id("pend"), "userId": "x-pending-2", "role": "bank",
         "name": "Trinity Blood Services", "city": "Nagpur",
         "submittedAt": (now_dt() - timedelta(minutes=480)).isoformat()},
    ])

    # Notifications for the bank user
    await db.notifications.insert_many([
        {"id": new_id("n"), "userId": users[1]["id"],
         "at": (now_dt() - timedelta(minutes=3)).isoformat(),
         "text": "A new request needs attention.", "kind": "info", "read": False, "data": None},
        {"id": new_id("n"), "userId": users[1]["id"],
         "at": (now_dt() - timedelta(minutes=45)).isoformat(),
         "text": "Stock for A+ red cells is low.", "kind": "info", "read": False, "data": None},
    ])

# ---------- wire up ----------

app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"], allow_headers=["*"],
)

@app.on_event("startup")
async def on_startup():
    await ensure_indexes()
    if SEED_DEMO_DATA and await db.banks.count_documents({}) == 0:
        logger.info("Seeding BloodLink demo data (SEED_DEMO_DATA=true)...")
        await _seed()
    elif not SEED_DEMO_DATA:
        logger.info("SEED_DEMO_DATA is off — no demo accounts will be created.")

@app.on_event("shutdown")
async def on_shutdown():
    mongo.close()
