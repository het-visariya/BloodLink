"""BloodLink backend — FastAPI + Motor (MongoDB).

Single-file Phase 1 implementation per /app/BACKEND_CONTRACT.md.
"""

import json
import math
import os
import asyncio
import hmac
import logging
import random
import re
import time
import uuid
from collections import deque
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import bcrypt
import jwt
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
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.middleware.cors import CORSMiddleware

# ---------- bootstrap (from settings) ----------

from settings import (
    MONGO_URL, DB_NAME, JWT_SECRET, WEBHOOK_CRON_SECRET,
    SEED_DEMO_DATA, PARSED_CORS_ORIGINS, CRITICAL_ACCEPT_WINDOW_SECONDS,
    ENVIRONMENT, SENTRY_DSN, VERSION,
)

CRON_SECRET = WEBHOOK_CRON_SECRET  # alias used by cron guard
JWT_ALG = "HS256"
JWT_TTL_HOURS = 24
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
# ⚠️ CLINICAL REVIEW REQUIRED: These compatibility tables must be verified
# by a licensed clinician before any real use.
RED_CELL_COMPAT = {
    "A+": ["A-", "O+", "O-"], "A-": ["O-"],
    "B+": ["B-", "O+", "O-"], "B-": ["O-"],
    "AB+": ["AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
    "AB-": ["A-", "B-", "O-"],
    "O+": ["O-"], "O-": [],
}
# PLASMA: ABO rule only, Rh ignored. Excludes the exact group itself.
PLASMA_COMPAT = {
    "O+":  ["O-", "A+", "A-", "B+", "B-", "AB+", "AB-"],
    "O-":  ["O+", "A+", "A-", "B+", "B-", "AB+", "AB-"],
    "A+":  ["A-", "AB+", "AB-"],
    "A-":  ["A+", "AB+", "AB-"],
    "B+":  ["B-", "AB+", "AB-"],
    "B-":  ["B+", "AB+", "AB-"],
    "AB+": ["AB-"],
    "AB-": ["AB+"],
}
# Ranking weights per urgency (expiry-aware ranking)
MATCH_WEIGHTS = {
    "Standard": {"wD": 0.40, "wQ": 0.25, "wE": 0.35},
    "Urgent":   {"wD": 0.50, "wQ": 0.35, "wE": 0.15},
}

def compatible_alternatives(group: str, component: str) -> list:
    """Return compatible alternative blood groups for a request.
    RED_CELLS: standard red-cell compatibility table.
    PLASMA: ABO rule only, Rh ignored.
    WHOLE_BLOOD / PLATELETS: no automatic alternatives (empty list).
    ⚠️ This table must be reviewed by a clinician before any real use.
    """
    if component == "RED_CELLS":
        return RED_CELL_COMPAT.get(group, [])
    elif component == "PLASMA":
        return PLASMA_COMPAT.get(group, [])
    # WHOLE_BLOOD, PLATELETS: no automatic alternatives
    return []

logger = logging.getLogger("bloodlink")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

mongo = AsyncIOMotorClient(MONGO_URL)
db = mongo[DB_NAME]

app = FastAPI(title="BloodLink", docs_url="/api/docs", openapi_url="/api/openapi.json")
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
        IndexModel([("status", ASCENDING), ("acceptDeadline", ASCENDING)], name="req_sweep"),
        IndexModel([("alertedBankIds", ASCENDING)], name="req_alerted"),
    ],
    "notifications": [
        IndexModel([("userId", ASCENDING), ("read", ASCENDING), ("at", DESCENDING)], name="notif_user_read"),
    ],
    "donor_responses": [
        IndexModel([("donorId", ASCENDING), ("at", DESCENDING)], name="donor_resp_user"),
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
    now = now_dt()
    payload = {
        "sub": user_id, "role": role,
        "iat": now,
        "exp": now + timedelta(hours=JWT_TTL_HOURS),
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

# ---------- location helpers ----------

def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return the great-circle distance in km between two points (decimal degrees)."""
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

def within_km(point_a: Optional[dict], point_b: Optional[dict], km: float) -> bool:
    """Check if two GeoJSON Points are within *km* of each other.

    Points are ``{type: "Point", coordinates: [lng, lat]}``.
    Returns False if either point is missing or malformed.
    """
    if not point_a or not point_b:
        return False
    try:
        c_a = point_a["coordinates"]
        c_b = point_b["coordinates"]
        return haversine_km(c_a[1], c_a[0], c_b[1], c_b[0]) <= km
    except (KeyError, IndexError, TypeError):
        return False

def point_distance_km(point_a: Optional[dict], point_b: Optional[dict]) -> Optional[float]:
    """Return haversine distance in km between two GeoJSON Points, or None."""
    if not point_a or not point_b:
        return None
    try:
        c_a = point_a["coordinates"]
        c_b = point_b["coordinates"]
        return haversine_km(c_a[1], c_a[0], c_b[1], c_b[0])
    except (KeyError, IndexError, TypeError):
        return None

def masked_name(full_name: str) -> str:
    """Return 'First L.' from a full name."""
    parts = (full_name or "").strip().split()
    if len(parts) >= 2:
        return f"{parts[0]} {parts[-1][0]}."
    return parts[0] if parts else "Donor"

# Maharashtra bounds for registration validation
MH_LAT_MIN, MH_LAT_MAX = 15.6, 22.1
MH_LNG_MIN, MH_LNG_MAX = 72.6, 80.9

# Component shelf-life defaults (days)
SHELF_LIFE_DAYS = {"PLATELETS": 5, "RED_CELLS": 35, "PLASMA": 365, "WHOLE_BLOOD": 35}

# ---------- rate limiter ----------

class SlidingWindowLimiter:
    """In-memory sliding window rate limiter.

    Keys are arbitrary strings; each key tracks a deque of timestamps.
    Periodically prunes keys that have been quiet longer than *window*.
    """

    def __init__(self):
        self._store: Dict[str, deque] = {}
        self._last_cleanup = time.monotonic()
        self._cleanup_interval = 300  # seconds

    def _maybe_cleanup(self, window: float):
        now = time.monotonic()
        if now - self._last_cleanup < self._cleanup_interval:
            return
        self._last_cleanup = now
        cutoff = now - window
        dead = [k for k, dq in self._store.items() if not dq or dq[-1] < cutoff]
        for k in dead:
            del self._store[k]

    def hit(self, key: str, limit: int, window: float) -> bool:
        """Record a hit. Return True if OVER the limit (should block)."""
        now = time.monotonic()
        self._maybe_cleanup(window)
        dq = self._store.setdefault(key, deque())
        # Drop old entries
        while dq and dq[0] <= now - window:
            dq.popleft()
        if len(dq) >= limit:
            return True  # blocked
        dq.append(now)
        return False

    def reset(self, key: str):
        self._store.pop(key, None)

_limiter = SlidingWindowLimiter()

def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return (request.client.host if request.client else "unknown")

# PII patterns for note validation
_PII_12_DIGIT = re.compile(r"\d[\d\s\-]{10,}\d")  # 12+ digits with optional space/hyphen
_PII_PHONE = re.compile(r"\d{10}")
_PII_EMAIL = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")
_PII_PHRASES = re.compile(r"patient\s+name|aadhaar", re.IGNORECASE)

def _note_has_pii(text: str) -> bool:
    """Return True if text contains PII patterns."""
    if not text:
        return False
    # Check for 12-digit number (Aadhaar-style)
    digits_only = re.sub(r"[\s\-]", "", text)
    if re.search(r"\d{12}", digits_only):
        return True
    if _PII_PHONE.search(digits_only):
        return True
    if _PII_EMAIL.search(text):
        return True
    if _PII_PHRASES.search(text):
        return True
    return False

def _validate_password(pw: str) -> bool:
    """At least 8 chars, at least one letter and one number."""
    if len(pw) < 8:
        return False
    if not re.search(r"[a-zA-Z]", pw):
        return False
    if not re.search(r"[0-9]", pw):
        return False
    return True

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
    # Token role must match stored role
    if payload.get("role") != user["role"]:
        raise HTTPException(401, "Please sign in.")
    # Enforce verified for hospital/bank even with an existing token
    if user["role"] in ("hospital", "bank") and not user.get("verified", False):
        vs = user.get("verificationStatus", "approved")
        if vs == "rejected":
            raise HTTPException(403, "Your account was not approved. Contact support.")
        raise HTTPException(403, "Your account is waiting for verification.")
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
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    bankType: Optional[str] = None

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
async def register(payload: RegisterIn, request: Request):
    if payload.role == "admin":
        raise HTTPException(400, "Admin accounts cannot be created here.")
    if payload.role not in ("hospital", "bank", "donor"):
        raise HTTPException(400, "Unknown role.")

    # Rate limit: 5 registrations per hour per IP
    ip = _client_ip(request)
    if _limiter.hit(f"register:{ip}", 5, 3600):
        raise HTTPException(429, "Too many attempts. Try again shortly.",
                            headers={"Retry-After": "60"})

    # Password policy
    if not _validate_password(payload.password):
        raise HTTPException(400, "Use at least 8 characters with a letter and a number.")
    if payload.role == "admin":
        raise HTTPException(400, "Admin accounts cannot be created here.")
    if payload.role not in ("hospital", "bank", "donor"):
        raise HTTPException(400, "Unknown role.")
    exists = await db.users.find_one({"email": payload.email.lower()})
    if exists:
        raise HTTPException(409, "An account with this email already exists.")

    # Location validation for hospital and bank
    if payload.role in ("hospital", "bank"):
        if payload.latitude is not None and payload.longitude is not None:
            if not (MH_LAT_MIN <= payload.latitude <= MH_LAT_MAX and
                    MH_LNG_MIN <= payload.longitude <= MH_LNG_MAX):
                raise HTTPException(400, "Choose a location inside Maharashtra.")
        else:
            raise HTTPException(400, "Choose your location on the map.")

    verified = payload.role == "donor"
    verification_status = "approved" if verified else "pending"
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
        "verificationStatus": verification_status,
        "authProvider": "password",
        "createdAt": now_iso(),
    }
    # Store location
    if payload.latitude is not None and payload.longitude is not None:
        user["hospitalLoc"] = {"type": "Point", "coordinates": [payload.longitude, payload.latitude]}
        user["registeredLat"] = payload.latitude
        user["registeredLng"] = payload.longitude
    elif payload.role == "donor" and payload.city and payload.city in CITY_CENTERS:
        lat, lng = CITY_CENTERS[payload.city]
        user["hospitalLoc"] = {"type": "Point", "coordinates": [lng, lat]}
    # Store bankType for bank registrations
    if payload.role == "bank" and payload.bankType:
        user["bankType"] = payload.bankType

    await db.users.insert_one(user)
    if not verified:
        await db.pending_verifications.insert_one({
            "id": new_id("pend"), "userId": user["id"], "role": payload.role,
            "name": payload.name, "city": payload.city, "submittedAt": now_iso(),
            "status": "pending",
        })
    safe = strip_user(user)
    token = issue_token(user["id"], user["role"]) if verified else None
    return {"user": safe, "token": token}

@api.post("/auth/login")
async def login(payload: LoginIn, request: Request):
    # Rate limit: 10 login attempts per minute per (IP + email)
    ip = _client_ip(request)
    limit_key = f"login:{ip}:{payload.email.lower()}"
    if _limiter.hit(limit_key, 10, 60):
        raise HTTPException(429, "Too many attempts. Try again shortly.",
                            headers={"Retry-After": "10"})
    user = await db.users.find_one({
        "email": payload.email.lower(), "role": payload.role,
    })
    if not user or not check_password(payload.password, user["passwordHash"]):
        raise HTTPException(401, "Email or password is incorrect.")
    # Enforce verification for hospital and bank roles
    vs = user.get("verificationStatus", "approved")  # old docs default approved
    if user["role"] in ("hospital", "bank") and not user.get("verified", False):
        if vs == "rejected":
            raise HTTPException(403, "Your account was not approved. Contact support.")
        raise HTTPException(403, "Your account is waiting for verification.")
    # Success: reset the rate-limit key
    _limiter.reset(limit_key)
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

def req_doc_safe(r: dict, caller_role: str = "admin") -> dict:
    """Return a request dict safe for the wire.

    Adds defaults for fields that may not exist on old documents.
    For hospital callers, donorResponses entries omit donorId (keep maskedName + at).
    """
    r = {**r}
    r.pop("_id", None)
    # defaults for fields added in later steps
    r.setdefault("partialStock", False)
    r.setdefault("donorsNotifiedCount", 0)
    r.setdefault("escalatedAt", None)
    r.setdefault("donorResponses", [])
    r.setdefault("fulfilledAt", None)
    r.setdefault("lockedAt", None)
    r.setdefault("escalatedToDonors", False)
    r.setdefault("alertedBankIds", [])
    # Never expose _LOCKED_ to clients: show the previous real status
    if r.get("status") == "_LOCKED_":
        hist = r.get("statusHistory", [])
        r["status"] = hist[-1]["status"] if hist else "REQUESTED"
    # Privacy: hospitals must not see donor ids
    if caller_role == "hospital":
        r["donorResponses"] = [
            {"maskedName": dr.get("maskedName", "Donor"), "at": dr.get("at")}
            for dr in r.get("donorResponses", [])
        ]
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
    # Validate note for PII
    note_text = (payload.note or "").strip()
    if _note_has_pii(note_text):
        raise HTTPException(400, "Do not enter patient names or ID numbers.")
    # Require hospital location
    hosp_user = await db.users.find_one({"id": user["id"]})
    if not hosp_user or not hosp_user.get("hospitalLoc"):
        raise HTTPException(400, "Your hospital location is missing. Contact an admin.")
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
        "donorsNotifiedCount": 0,
        "donorResponses": [],
        "statusHistory": [{"status": "REQUESTED", "at": now_iso(), "by": user["name"]}],
    }
    await db.requests.insert_one(req)
    await hub.to_role("admin", "request.created", {"request": req_doc_safe(req)})

    if payload.urgency == "Critical":
        matches = await compute_matches(req, radius_km=MATCH_DEFAULT_RADIUS_KM,
                                        sort_by="best", include_alts=False)
        # Only alert banks that have at least the requested number of units
        top3 = [m for m in matches if not m.get("isCompatibleAlternative")
                and m["unitsAvailable"] >= req["units"]][:3]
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
        else:
            # Zero stock: request stays REQUESTED but accept window is set.
            # The background sweep will escalate to donors when the window ends.
            logger.info("Critical request %s: no banks with enough stock, will escalate to donors after accept window", req["id"])
            await db.requests.replace_one({"id": req["id"]}, req)
    return req_doc_safe(req)


async def compute_matches(req: dict, radius_km: float, sort_by: str, include_alts: bool) -> list:
    from services.geo import route_eta, batch_route_eta, estimate_eta, haversine_km as geo_haversine

    hospital = await db.users.find_one({"id": req["hospitalId"]})
    city = hospital.get("city") if hospital else "Mumbai"
    center = hospital.get("hospitalLoc")
    hosp_lat = center["coordinates"][1] if center else None
    hosp_lng = center["coordinates"][0] if center else None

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

    is_critical = req.get("urgency") == "Critical"
    urgency = req.get("urgency", "Standard")
    weights = MATCH_WEIGHTS.get(urgency, MATCH_WEIGHTS["Standard"])
    now = now_dt()

    async def build(bank: dict, group: str, is_alt: bool, idx: int) -> dict:
        bags = await db.bags.find({
            "bankId": bank["id"], "bloodGroup": group,
            "component": req["component"], "status": "AVAILABLE",
        }).to_list(500)
        n = len(bags)
        enough = n >= req["units"]
        dist_km = (bank.get("distanceMeters", (idx + 1) * 1500) / 1000.0)
        est = estimate_eta(dist_km)

        # Expiring usable: units whose expiry is between 2 and 5 days from now
        # (units under 2 days excluded — cannot be transported and used safely)
        expiring_usable = 0
        soonest_days = None
        expiring_total = 0
        for b in bags:
            try:
                exp = datetime.fromisoformat(b["expiresOn"].replace("Z", "+00:00"))
                days_left = (exp - now).total_seconds() / 86400
                if 0 <= days_left <= 5:
                    expiring_total += 1
                if 2 <= days_left <= 5:
                    expiring_usable += 1
                    if soonest_days is None or days_left < soonest_days:
                        soonest_days = days_left
            except Exception:
                pass

        # Score: S = wD×D + wQ×Q + wE×E
        D = max(0.0, 1 - dist_km / radius_km) if radius_km > 0 else 0.0
        Q = min(1.0, n / max(req["units"], 1))
        E = min(1.0, expiring_usable / max(req["units"], 1))
        S = weights["wD"] * D + weights["wQ"] * Q + weights["wE"] * E
        match_score = min(100, max(0, round(S * 100)))

        # Build specific reason text
        if is_alt:
            reason = f"Compatible alternative ({group}). Needs clinical verification before use."
        elif n == 0:
            reason = "No matching units in stock"
        elif not enough:
            reason = f"Only {n} of {req['units']} units available"
        elif expiring_usable > 0:
            d_text = f"{soonest_days:.0f}" if soonest_days is not None else "5"
            reason = f"{n} units, {expiring_usable} expire in {d_text} days. Using them first reduces wastage."
        else:
            reason = f"{n} units available, {dist_km:.1f} km away"

        return {
            "bank": {k: bank[k] for k in ("id", "name", "type", "city", "address",
                                           "lat", "lng", "contactPhone", "lastStockUpdateAt")
                     if k in bank},
            "distanceKm": round(dist_km, 2),
            "etaMinutes": est["etaMinutes"],
            "etaSource": "estimate",
            "unitsAvailable": n,
            "expiringUnits": expiring_total,
            "expiringUsableUnits": expiring_usable,
            "rank": 0,
            "reason": reason,
            "reasonCode": reason,
            "matchScore": match_score,
            "score": round(S, 4),
            "isCompatibleAlternative": is_alt,
            "alternativeGroup": group if is_alt else None,
            "_Q": Q,
        }

    exact = [await build(b, req["bloodGroup"], False, i) for i, b in enumerate(banks)]

    # ── route_eta for top 5 candidates ────────────────────────────────────
    if hosp_lat is not None and exact:
        prelim = sorted(exact, key=lambda m: -m["score"])
        by_stock = sorted(exact, key=lambda m: -m["unitsAvailable"])
        top_ids = set()
        for m in prelim[:5]:
            top_ids.add(m["bank"]["id"])
        for m in by_stock[:3]:
            top_ids.add(m["bank"]["id"])
        top5 = [m for m in exact if m["bank"]["id"] in top_ids][:5]

        pairs = []
        for m in top5:
            b_lat = m["bank"].get("lat")
            b_lng = m["bank"].get("lng")
            if b_lat and b_lng:
                pairs.append((hosp_lat, hosp_lng, b_lat, b_lng))
            else:
                pairs.append(None)

        valid_pairs = [(i, p) for i, p in enumerate(pairs) if p is not None]
        if valid_pairs:
            try:
                results = await asyncio.wait_for(
                    batch_route_eta([p for _, p in valid_pairs]),
                    timeout=2.5,
                )
                for (idx_p, _), result in zip(valid_pairs, results):
                    m = top5[idx_p]
                    m["distanceKm"] = result["distanceKm"]
                    m["etaMinutes"] = result["etaMinutes"]
                    m["etaSource"] = result["source"]
                    new_D = max(0.0, 1 - result["distanceKm"] / radius_km) if radius_km > 0 else 0.0
                    new_S = weights["wD"] * new_D + weights["wQ"] * m["_Q"] + weights["wE"] * min(1.0, m["expiringUsableUnits"] / max(req["units"], 1))
                    m["score"] = round(new_S, 4)
                    m["matchScore"] = min(100, max(0, round(new_S * 100)))
            except asyncio.TimeoutError:
                logger.warning("Geoapify batch_route_eta timed out for request %s", req["id"])

    # ── final sort ────────────────────────────────────────────────────────
    if is_critical:
        # Critical: rank by etaMinutes ascending, ties broken by more units
        exact = sorted(exact, key=lambda m: (m["etaMinutes"], -m["unitsAvailable"]))
    else:
        if sort_by == "fastest":
            exact = sorted(exact, key=lambda m: m["etaMinutes"])
        else:
            # Banks with Q < 1 rank AFTER all banks with Q == 1
            exact = sorted(exact, key=lambda m: (0 if m["_Q"] >= 1.0 else 1, -m["score"]))

    # ── alternatives (component-aware) ────────────────────────────────────
    alts: List[dict] = []
    req_comp = req.get("component", "RED_CELLS")
    if include_alts and not is_critical and sum(m["unitsAvailable"] for m in exact) == 0:
        alt_groups = compatible_alternatives(req["bloodGroup"], req_comp)
        for alt_group in alt_groups:
            for i, b in enumerate(banks):
                m = await build(b, alt_group, True, i)
                if m["unitsAvailable"] > 0:
                    alts.append(m)
        alts = sorted(alts, key=lambda m: -m["score"]) if sort_by != "fastest" else sorted(alts, key=lambda m: m["etaMinutes"])

    # Clean up internal fields
    for m in exact + alts:
        m.pop("_Q", None)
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
    # Step 3: re-check bank stock before sending
    avail = await db.bags.count_documents({
        "bankId": bankId, "bloodGroup": req["bloodGroup"],
        "component": req["component"], "status": "AVAILABLE",
    })
    if avail < req["units"]:
        raise HTTPException(409, "This bank no longer has enough units.")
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
    return req_doc_safe(req, caller_role=role)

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

    # For Critical requests, also allow accept from alerted banks
    check_req = await db.requests.find_one({"id": rid})
    if check_req:
        assigned = check_req.get("assignedBankId")
        alerted = check_req.get("alertedBankIds", [])
        if assigned and assigned != bank_id and bank_id not in alerted:
            raise HTTPException(403, "This request was not sent to your bank.")
        if not assigned and alerted and bank_id not in alerted:
            raise HTTPException(403, "This request was not sent to your bank.")

    # Atomic-ish via optimistic locking (demo preview may lack replica set).
    # 1) Lock the request by status.
    req = await db.requests.find_one_and_update(
        {"id": rid, "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]}},
        {"$set": {"status": "_LOCKED_", "lockedAt": now_iso()}},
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
        await hub.to_role("hospital", "stock.updated", {"bankId": bank_id})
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
    await hub.to_role("hospital", "stock.updated", {"bankId": user.get("bankId")})
    return req_doc_safe(req)

@api.post("/requests/{rid}/fulfil")
async def fulfil_request(rid: str, user: dict = Depends(require_role("hospital"))):
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] != "DISPATCHED":
        raise HTTPException(409, "This request cannot be marked received yet.")
    push_status(req, "FULFILLED", user["name"])
    req["fulfilledAt"] = now_iso()
    await db.requests.replace_one({"id": rid}, req)
    await emit_request_update(req_doc_safe(req))
    # Notify the assigned bank
    if req.get("assignedBankId"):
        bank_user = await db.users.find_one({"role": "bank", "bankId": req["assignedBankId"]})
        if bank_user:
            await _notify(bank_user["id"], "Hospital confirmed receipt.")
    await db.events.insert_one({
        "id": new_id("ev"), "at": now_iso(), "actor": user["name"],
        "action": "request.fulfilled", "subjectType": "request",
        "subjectId": rid, "payload": {},
    })
    return req_doc_safe(req, caller_role="hospital")


async def _escalate_request_to_donors(req: dict) -> int:
    """Escalate a request to eligible donors (idempotent). Returns the count notified."""
    # Idempotent check: only flip the flag once
    result = await db.requests.update_one(
        {"id": req["id"], "escalatedToDonors": False},
        {"$set": {"escalatedToDonors": True, "escalatedAt": now_iso()}},
    )
    if result.modified_count == 0:
        # Already escalated; return stored count
        fresh = await db.requests.find_one({"id": req["id"]}, {"donorsNotifiedCount": 1})
        return (fresh or {}).get("donorsNotifiedCount", 0)

    hosp = await db.users.find_one({"id": req["hospitalId"]})
    notified_count = 0
    if hosp and hosp.get("hospitalLoc"):
        h_loc = hosp["hospitalLoc"]
        req_group = req.get("bloodGroup")
        req_comp = req.get("component")
        # Blood group compatibility depends on component
        if req_comp in ("RED_CELLS", "WHOLE_BLOOD"):
            compatible_groups = [req_group] + RED_CELL_COMPAT.get(req_group, [])
        else:
            compatible_groups = [req_group]

        donors = await db.users.find({
            "role": "donor",
            "availableForAlerts": True,
            "verified": True,
            "bloodGroup": {"$in": compatible_groups},
        }).to_list(500)

        # Filter by distance and waiting period in Python
        eligible = []
        for d in donors:
            d_loc = d.get("hospitalLoc")
            if not d_loc:
                continue
            dist = point_distance_km(h_loc, d_loc)
            if dist is None or dist > DONOR_ESCALATION_RADIUS_KM:
                continue
            if d.get("lastDonationOn"):
                try:
                    last = datetime.fromisoformat(d["lastDonationOn"].replace("Z", "+00:00"))
                    if last + timedelta(days=DONOR_WAIT_DAYS) > now_dt():
                        continue
                except Exception:
                    pass
            eligible.append((d, dist))

        eligible.sort(key=lambda x: x[1])
        eligible = eligible[:50]

        comp_label = req_comp.replace("_", " ").lower()
        unit_word = "unit" if req["units"] == 1 else "units"
        for d, _ in eligible:
            await _notify(d["id"],
                          f"Critical need: {req_group} {comp_label}, {req['units']} {unit_word} near you",
                          kind="critical", data={"requestId": req["id"]})
        notified_count = len(eligible)

    # Update the request with count
    await db.requests.update_one({"id": req["id"]}, {"$set": {
        "donorsNotifiedCount": notified_count,
    }})
    req["escalatedToDonors"] = True
    req["donorsNotifiedCount"] = notified_count
    req["escalatedAt"] = now_iso()

    await hub.to_user(req["hospitalId"], "request.escalated_to_donors",
                      {"request": req_doc_safe(req)})
    await hub.to_role("admin", "request.escalated_to_donors",
                      {"request": req_doc_safe(req)})
    return notified_count


@api.post("/requests/{rid}/escalate-to-donors")
async def escalate_to_donors_endpoint(rid: str, user: dict = Depends(require_role("hospital"))):
    """Hospital manually triggers donor escalation for a request."""
    req = await db.requests.find_one({"id": rid, "hospitalId": user["id"]})
    if not req: raise HTTPException(404, "Request not found.")
    if req["status"] not in ("REQUESTED", "MATCHED_NOTIFIED"):
        raise HTTPException(409, "This request can no longer be edited.")
    if req.get("escalatedToDonors"):
        raise HTTPException(409, "Donors have already been notified.")
    count = await _escalate_request_to_donors(req)
    fresh = await db.requests.find_one({"id": rid})
    return {"notified": count, "request": req_doc_safe(fresh, caller_role="hospital")}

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
    entries = payload.entries
    # Limit check
    if len(entries) > 100:
        raise HTTPException(400, "Add up to 100 units at a time.")

    # Validate ALL entries first (all or nothing)
    now_str = now_iso()
    today = now_dt().date()
    docs = []
    for e in entries:
        bg = e.get("bloodGroup")
        comp = e.get("component")
        if bg not in BLOOD_GROUPS or comp not in COMPONENTS:
            raise HTTPException(400, "Choose a valid blood group and component.")
        collected_str = e.get("collectedOn") or now_str
        try:
            collected_dt = datetime.fromisoformat(collected_str.replace("Z", "+00:00"))
        except Exception:
            collected_dt = now_dt()
        if collected_dt.date() > today:
            raise HTTPException(400, "Collection date cannot be in the future.")
        # Default expiry from shelf life when missing
        if e.get("expiresOn"):
            expires_str = e["expiresOn"]
        else:
            shelf = SHELF_LIFE_DAYS.get(comp, 35)
            expires_str = (collected_dt + timedelta(days=shelf)).isoformat()
        try:
            expires_dt = datetime.fromisoformat(expires_str.replace("Z", "+00:00"))
        except Exception:
            expires_dt = collected_dt + timedelta(days=35)
        if expires_dt <= collected_dt:
            raise HTTPException(400, "Expiry date must be after the collection date.")
        if expires_dt < now_dt():
            raise HTTPException(400, "That unit has already expired.")
        docs.append({
            "id": new_id("bag"), "bankId": bid,
            "bloodGroup": bg, "component": comp,
            "status": "AVAILABLE",
            "collectedOn": collected_dt.isoformat(),
            "expiresOn": expires_dt.isoformat(),
            "reservedForRequestId": None,
        })

    if docs:
        await db.bags.insert_many(docs)
        await db.banks.update_one({"id": bid}, {"$set": {"lastStockUpdateAt": now_str}})
        await hub.to_role("admin", "bank.stock_changed", {"bankId": bid})
        await hub.to_role("hospital", "stock.updated", {"bankId": bid})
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
    await hub.to_role("hospital", "stock.updated", {"bankId": bag["bankId"]})
    return {"ok": True}

@api.get("/banks/{bid}/stats")
async def bank_stats(bid: str, user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    all_bags = await db.bags.find({"bankId": bid}).to_list(2000)
    available = sum(1 for b in all_bags if b["status"] == "AVAILABLE")
    reserved = sum(1 for b in all_bags if b["status"] == "RESERVED")
    expiring_bags = [b for b in all_bags if b["status"] == "AVAILABLE" and is_expiring_soon(b["expiresOn"])]
    expiring_bags.sort(key=lambda b: b["expiresOn"])
    incoming = await db.requests.count_documents(bank_incoming_filter(bid))
    return {
        "available": available, "reserved": reserved,
        "expiringSoon": len(expiring_bags), "incoming": incoming,
        "expiringList": [{k: b[k] for k in ("id", "bloodGroup", "component", "expiresOn")}
                         for b in expiring_bags[:5]],
    }

def bank_incoming_filter(bank_id: str) -> dict:
    """Filter for requests visible in a bank's incoming tab."""
    return {
        "status": "MATCHED_NOTIFIED",
        "$or": [
            {"assignedBankId": bank_id},
            {"alertedBankIds": bank_id},
        ],
    }

@api.get("/banks/{bid}/requests")
async def bank_requests(bid: str, tab: str = "incoming",
                        user: dict = Depends(require_role("bank"))):
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    if tab == "incoming":
        filt = bank_incoming_filter(bid)
    elif tab == "accepted":
        filt = {"assignedBankId": bid, "status": "ACCEPTED_RESERVED"}
    elif tab == "dispatched":
        filt = {"assignedBankId": bid, "status": "DISPATCHED"}
    elif tab == "completed":
        filt = {"assignedBankId": bid, "status": {"$in": ["FULFILLED", "CANCELLED"]}}
    else:
        filt = {"assignedBankId": bid}
    reqs = await db.requests.find(filt, {"_id": 0}).sort("createdAt", -1).to_list(500)
    return [req_doc_safe(r, caller_role="bank") for r in reqs]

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

@api.get("/banks/{bid}/radar")
async def bank_radar(bid: str, user: dict = Depends(require_role("bank"))):
    """Bank Radar: own pin, nearby Critical requests (area only), expiring units."""
    if user.get("bankId") != bid: raise HTTPException(403, "Not allowed.")
    bank = await db.banks.find_one({"id": bid}, {"_id": 0})
    if not bank: raise HTTPException(404, "Bank not found.")

    # Nearby Critical requests within 25 km — NEVER reveal hospital identity
    nearby_critical = []
    crit_reqs = await db.requests.find({
        "urgency": "Critical",
        "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]},
    }, {"_id": 0}).to_list(100)
    for r in crit_reqs:
        hosp = await db.users.find_one({"id": r["hospitalId"]}, {"hospitalLoc": 1, "city": 1})
        if not hosp or not hosp.get("hospitalLoc"):
            continue
        h_loc = hosp["hospitalLoc"]
        dist = point_distance_km(bank.get("loc"), h_loc)
        if dist is not None and dist <= 25:
            nearby_critical.append({
                "id": r["id"],
                "bloodGroup": r["bloodGroup"],
                "component": r["component"],
                "units": r["units"],
                "urgency": r["urgency"],
                "city": r.get("city", hosp.get("city", "")),
                "distanceKm": round(dist, 1),
                "acceptDeadline": r.get("acceptDeadline"),
                "createdAt": r.get("createdAt"),
                # Area marker: approximate location (city center), never exact hospital
                "areaLat": CITY_CENTERS.get(hosp.get("city", ""), (0, 0))[0],
                "areaLng": CITY_CENTERS.get(hosp.get("city", ""), (0, 0))[1],
            })

    # Units expiring within 5 days grouped by group/component
    bags = await db.bags.find({"bankId": bid, "status": "AVAILABLE"}).to_list(2000)
    expiring_groups: Dict[str, dict] = {}
    for b in bags:
        if is_expiring_soon(b["expiresOn"]):
            key = f"{b['bloodGroup']}|{b['component']}"
            if key not in expiring_groups:
                expiring_groups[key] = {
                    "bloodGroup": b["bloodGroup"], "component": b["component"],
                    "units": 0, "soonestExpiry": b["expiresOn"],
                }
            expiring_groups[key]["units"] += 1
            if b["expiresOn"] < expiring_groups[key]["soonestExpiry"]:
                expiring_groups[key]["soonestExpiry"] = b["expiresOn"]
    expiring_list = sorted(expiring_groups.values(), key=lambda x: x["soonestExpiry"])

    return {
        "bank": {"id": bank["id"], "name": bank["name"], "lat": bank["lat"],
                 "lng": bank["lng"], "city": bank.get("city", "")},
        "nearbyCritical": nearby_critical,
        "expiringUnits": expiring_list,
    }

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

    # Only return escalated requests
    # Must be escalatedToDonors=True, in an actionable status
    base_filter = {
        "escalatedToDonors": True,
        "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]},
    }
    reqs = await db.requests.find(base_filter, {"_id": 0}).sort("createdAt", -1).to_list(50)

    # Filter for this donor's eligibility
    donor_group = user.get("bloodGroup")
    donor_opted_in = user.get("availableForAlerts", False)
    donor_verified = user.get("verified", False)

    # Check waiting period
    donor_eligible = True
    if user.get("lastDonationOn"):
        last = datetime.fromisoformat(user["lastDonationOn"].replace("Z", "+00:00"))
        eligible_on = last + timedelta(days=DONOR_WAIT_DAYS)
        if eligible_on > now_dt():
            donor_eligible = False

    if not donor_opted_in or not donor_verified or not donor_eligible:
        return []

    # Filter requests by blood group compatibility and distance
    result = []
    d_loc = user.get("hospitalLoc")
    if not d_loc:
        return []  # donor has no location
    for r in reqs:
        # Check blood group compatibility (component-aware)
        req_group = r.get("bloodGroup")
        req_comp = r.get("component", "RED_CELLS")
        if req_comp in ("RED_CELLS", "WHOLE_BLOOD"):
            compat = [req_group] + RED_CELL_COMPAT.get(req_group, [])
        else:
            compat = [req_group]
        if donor_group not in compat:
            continue

        # Check distance from hospital (within DONOR_ESCALATION_RADIUS_KM) using Python haversine
        hosp = await db.users.find_one({"id": r["hospitalId"]}, {"city": 1, "hospitalLoc": 1})
        h_loc = hosp.get("hospitalLoc") if hosp else None
        dist = point_distance_km(d_loc, h_loc)
        if dist is None or dist > DONOR_ESCALATION_RADIUS_KM:
            continue

        # Check if this donor already responded
        already = any(dr.get("donorId") == did for dr in r.get("donorResponses", []))

        # Return limited fields only - never address, hospital name or phone
        result.append({
            "id": r["id"],
            "bloodGroup": r.get("bloodGroup"),
            "component": r.get("component"),
            "units": r.get("units"),
            "urgency": r.get("urgency"),
            "createdAt": r.get("createdAt"),
            "acceptDeadline": r.get("acceptDeadline"),
            "hospitalArea": hosp.get("city") if hosp else None,
            "distanceKm": round(dist * 2) / 2,  # round to nearest 0.5
            "alreadyResponded": already,
        })
        if len(result) >= 10:
            break

    return result

@api.get("/donors/{did}/history")
async def donor_history(did: str, user: dict = Depends(require_role("donor", "admin"))):
    if user["role"] == "donor" and user["id"] != did: raise HTTPException(403, "Not allowed.")
    # Return real donation history from the donor_responses collection
    records = await db.donor_responses.find({"donorId": did}, {"_id": 0}).sort("at", -1).to_list(100)
    return records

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
        raise HTTPException(403, "Turn on emergency alerts to respond.")

    # Check waiting period
    if user.get("lastDonationOn"):
        try:
            last = datetime.fromisoformat(user["lastDonationOn"].replace("Z", "+00:00"))
            eligible_on = last + timedelta(days=DONOR_WAIT_DAYS)
            if eligible_on > now_dt():
                d_str = eligible_on.strftime("%-d %b %Y")
                raise HTTPException(403, f"You can donate again on {d_str}.")
        except HTTPException:
            raise
        except Exception:
            pass

    donor_group = user.get("bloodGroup")
    req_group = req.get("bloodGroup")
    req_comp = req.get("component", "RED_CELLS")
    if donor_group and req_group and donor_group != req_group:
        if req_comp in ("RED_CELLS", "WHOLE_BLOOD"):
            compat = RED_CELL_COMPAT.get(req_group, [])
        else:
            compat = []
        if donor_group not in compat:
            raise HTTPException(403, "Your blood group is not compatible with this request.")

    # Distance check using Python haversine (not MongoDB operators)
    hosp = await db.users.find_one({"id": req["hospitalId"]})
    if not hosp: raise HTTPException(404, "Request not found.")
    h_loc = hosp.get("hospitalLoc")
    d_loc = user.get("hospitalLoc")
    if not d_loc:
        raise HTTPException(403, "Add your city to receive nearby requests.")
    dist = point_distance_km(d_loc, h_loc)
    if dist is None or dist > DONOR_ESCALATION_RADIUS_KM:
        raise HTTPException(403, "This request is outside your area.")

    # Block duplicate: atomic conditional push
    mname = masked_name(user.get("name", ""))
    donor_response = {"donorId": did, "maskedName": mname, "at": now_iso()}
    dup_check = await db.requests.update_one(
        {"id": rid, "donorResponses.donorId": {"$ne": did}},
        {"$push": {"donorResponses": donor_response}},
    )
    if dup_check.modified_count == 0:
        raise HTTPException(409, "You have already responded to this request.")

    # Record donation response
    await db.donor_responses.insert_one({
        "id": new_id("don"),
        "donorId": did,
        "requestId": rid,
        "at": now_iso(),
        "place": hosp.get("name", "Unknown Hospital"),
        "bloodGroup": user.get("bloodGroup", ""),
        "component": req.get("component", ""),
    })

    # Update donor's lastDonationOn
    await db.users.update_one({"id": did}, {"$set": {"lastDonationOn": now_iso()}})

    # Notify the hospital with masked name only
    await _notify(req["hospitalId"],
                  f"A donor ({mname}) is on the way.",
                  kind="info",
                  data={"requestId": rid})

    # Emit request update
    fresh = await db.requests.find_one({"id": rid})
    if fresh:
        await emit_request_update(req_doc_safe(fresh))

    # Only reveal the hospital address and phone to this specific donor
    return {
        "hospital": {"name": hosp["name"], "address": hosp.get("address", ""),
                      "phone": hosp.get("contactPhone", "")},
        "request": req_doc_safe(fresh or req, caller_role="donor"),
    }


# ---------- meta / district stats ----------

# District name aliases: maps alternative spellings to canonical display name
_DISTRICT_ALIASES = {
    "aurangabad": "Chhatrapati Sambhajinagar",
    "osmanabad": "Dharashiv",
}

@api.get("/meta/district-stats")
async def get_district_stats(user: dict = Depends(current_user)):
    """Return 35 Maharashtra district stats. Any logged-in user."""
    docs = await db.district_stats.find({}, {"_id": 0}).to_list(50)
    return docs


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
    if pending.get("status") in ("approved", "rejected"):
        raise HTTPException(409, "This request was already resolved.")
    target = await db.users.find_one({"id": pending["userId"]})
    if not target:
        raise HTTPException(404, "User not found.")

    if target["role"] == "bank":
        # Create a bank document
        bank_id = new_id("bank")
        bank_doc = {
            "id": bank_id,
            "name": target["name"],
            "type": target.get("bankType", "Private"),
            "city": target.get("city", ""),
            "address": target.get("address", ""),
            "lat": target.get("registeredLat", 0),
            "lng": target.get("registeredLng", 0),
            "loc": target.get("hospitalLoc"),
            "contactPhone": target.get("contactPhone", ""),
            "licenseNumber": target.get("licenseNumber", ""),
            "lastStockUpdateAt": now_iso(),
            "source": "registration",
        }
        await db.banks.insert_one(bank_doc)
        await db.users.update_one({"id": target["id"]}, {"$set": {
            "verified": True, "verificationStatus": "approved", "bankId": bank_id,
        }})
    elif target["role"] == "hospital":
        updates = {"verified": True, "verificationStatus": "approved"}
        # If the user registered with coordinates, make sure hospitalLoc is set
        if target.get("registeredLat") and target.get("registeredLng"):
            updates["hospitalLoc"] = {
                "type": "Point",
                "coordinates": [target["registeredLng"], target["registeredLat"]],
            }
        await db.users.update_one({"id": target["id"]}, {"$set": updates})
    else:
        await db.users.update_one({"id": target["id"]}, {"$set": {
            "verified": True, "verificationStatus": "approved",
        }})

    await db.pending_verifications.update_one({"id": pid}, {"$set": {
        "status": "approved", "resolvedAt": now_iso(), "resolvedBy": user["name"],
    }})
    return {"ok": True}

@api.post("/admin/verifications/{pid}/reject")
async def admin_reject(pid: str, reason: str = Body("", embed=True),
                       user: dict = Depends(require_role("admin"))):
    if not reason or len(reason.strip()) < 5:
        raise HTTPException(400, "Enter a reason.")
    pending = await db.pending_verifications.find_one({"id": pid})
    if not pending: raise HTTPException(404, "Not found.")
    if pending.get("status") in ("approved", "rejected"):
        raise HTTPException(409, "This request was already resolved.")
    await db.users.update_one({"id": pending["userId"]}, {"$set": {
        "verified": False, "verificationStatus": "rejected",
    }})
    await db.pending_verifications.update_one({"id": pid}, {"$set": {
        "status": "rejected", "reason": reason.strip(),
        "resolvedAt": now_iso(), "resolvedBy": user["name"],
    }})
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
        await hub.to_role("hospital", "stock.updated", {"bankId": bid})

async def _run_accept_window_sweep():
    now = now_iso()
    # Cover Critical requests in REQUESTED or MATCHED_NOTIFIED status
    # that are past acceptDeadline and not yet escalated
    cur = db.requests.find({
        "urgency": "Critical",
        "status": {"$in": ["REQUESTED", "MATCHED_NOTIFIED"]},
        "acceptDeadline": {"$lt": now},
        "escalatedToDonors": {"$ne": True},
    })
    async for r in cur:
        logger.info("Accept window expired for Critical request %s, escalating to donors", r["id"])
        await _escalate_request_to_donors(r)


async def _recover_locked_requests():
    """Find requests stuck in _LOCKED_ for >60s and restore their previous status."""
    cutoff = (now_dt() - timedelta(seconds=60)).isoformat()
    cur = db.requests.find({"status": "_LOCKED_", "lockedAt": {"$lt": cutoff}})
    async for r in cur:
        # Restore to the last status before the lock
        hist = r.get("statusHistory", [])
        prev_status = hist[-1]["status"] if hist else "REQUESTED"
        await db.requests.update_one(
            {"id": r["id"], "status": "_LOCKED_"},
            {"$set": {"status": prev_status, "lockedAt": None}},
        )
        logger.warning("Recovered locked request %s to status %s", r["id"], prev_status)


async def _background_sweep_loop():
    """Background loop that runs the accept-window sweep every 10 seconds."""
    while True:
        try:
            await _run_accept_window_sweep()
            await _recover_locked_requests()
        except Exception as e:
            logger.error("Background sweep error: %s", e)
        await asyncio.sleep(10)

# ---------- WebSocket ----------

@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket, token: str = Query(...)):
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        await ws.close(code=1008)
        return
    user_id, role = payload["sub"], payload["role"]
    # Check the user is still valid and verified
    user = await db.users.find_one({"id": user_id})
    if not user:
        await ws.close(code=1008)
        return
    if payload.get("role") != user.get("role"):
        await ws.close(code=1008)
        return
    if user.get("role") in ("hospital", "bank") and not user.get("verified", False):
        await ws.close(code=1008)
        return
    await hub.connect(ws, user_id, role)
    try:
        # Send pings every 25 seconds; read in a loop
        async def ping_loop():
            while True:
                await asyncio.sleep(25)
                try:
                    await ws.send_json({"event": "ping"})
                except Exception:
                    break
        ping_task = asyncio.create_task(ping_loop())
        try:
            while True:
                await asyncio.wait_for(ws.receive_text(), timeout=60)
        except asyncio.TimeoutError:
            pass  # client unresponsive, disconnect
        finally:
            ping_task.cancel()
            with suppress(asyncio.CancelledError):
                await ping_task
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        hub.disconnect(ws, user_id, role)

# ---------- seed ----------

async def _wipe_and_seed():
    for col in ("users", "banks", "bags", "requests", "notifications",
                "pending_verifications", "events", "donor_responses", "district_stats"):
        await db[col].delete_many({})
    await _seed()


# Component-based expiry / shelf-life for seed
_COMPONENT_SHELF = {"PLATELETS": 5, "RED_CELLS": 42, "PLASMA": 365, "WHOLE_BLOOD": 35}
_COMPONENT_EXPIRY_MIN = {"PLATELETS": 1, "RED_CELLS": 5, "PLASMA": 30, "WHOLE_BLOOD": 5}
_COMPONENT_EXPIRY_MAX = {"PLATELETS": 5, "RED_CELLS": 42, "PLASMA": 365, "WHOLE_BLOOD": 35}

_SIZE_TIER_BAG_COUNT = {"large": 90, "medium": 70, "small": 55}

_BG_WEIGHTS = {"O+": 35, "B+": 25, "A+": 20, "AB+": 5, "O-": 5, "A-": 4, "B-": 4, "AB-": 2}
_COMP_WEIGHTS = {"RED_CELLS": 60, "PLASMA": 20, "PLATELETS": 12, "WHOLE_BLOOD": 8}

async def _seed():
    rng = random.Random(20261206)  # Deterministic seed — MUST be this value

    # ── STEP 7: Load and validate showcase banks ─────────────────────────
    banks_path = Path(__file__).parent / "data" / "banks_maharashtra.json"
    with open(banks_path) as f:
        bank_data = json.load(f)

    MH_LAT = (15.6, 22.1)
    MH_LNG = (72.6, 80.9)
    SHOWCASE_CITIES = {"Mumbai", "Pune", "Nagpur", "Nashik", "Chhatrapati Sambhajinagar"}
    SYNTHETIC_NAMES = {"demo", "test", "example", "placeholder", "sample", "fictional"}
    city_counts: Dict[str, int] = {}
    seen_keys: set = set()
    seen_names_by_city: Dict[str, set] = {}

    for bd in bank_data:
        lat, lng = bd["latitude"], bd["longitude"]
        assert MH_LAT[0] <= lat <= MH_LAT[1] and MH_LNG[0] <= lng <= MH_LNG[1], \
            f"SEED FAIL: Bank '{bd['name']}' coords ({lat},{lng}) outside Maharashtra bounds"
        key = bd["key"]
        assert key not in seen_keys, f"SEED FAIL: Duplicate bank key '{key}'"
        seen_keys.add(key)
        city = bd["city"]
        city_counts[city] = city_counts.get(city, 0) + 1
        name_lower = bd["name"].lower()
        city_names = seen_names_by_city.setdefault(city, set())
        assert name_lower not in city_names, f"SEED FAIL: Duplicate name '{bd['name']}' in {city}"
        city_names.add(name_lower)
        for syn in SYNTHETIC_NAMES:
            assert syn not in name_lower, f"SEED FAIL: Synthetic name detected: '{bd['name']}'"

    for sc in SHOWCASE_CITIES:
        cnt = city_counts.get(sc, 0)
        assert cnt >= 3, f"SEED FAIL: {sc} has only {cnt} banks (need >= 3)"

    # ── Load district stats ──────────────────────────────────────────────
    dist_path = Path(__file__).parent / "data" / "maharashtra_district_blood_summary.json"
    with open(dist_path) as f:
        dist_data = json.load(f)
    seen_districts: set = set()
    dist_docs = []
    for row in dist_data:
        d = row["district_display"]
        assert d not in seen_districts, f"SEED FAIL: Duplicate district '{d}'"
        seen_districts.add(d)
        # Hide component_separation_percent when quality flag is set
        quality_flags = row.get("data_quality_flags", "") or ""
        show_comp_sep = row.get("component_separation_percent_display")
        if "do not display" in quality_flags.lower():
            show_comp_sep = None
        dist_docs.append({
            "id": new_id("dist"),
            "district": d,
            "districtSource": row.get("district_source", d),
            "appCity": row.get("app_city", ""),
            "hqLat": row.get("hq_lat_approx"),
            "hqLng": row.get("hq_lng_approx"),
            "totalCentres": row.get("total_centres"),
            "annualCollectionUnits": row.get("annual_collection_units"),
            "voluntaryUnitsPerYear": row.get("voluntary_units_per_year"),
            "replacementUnitsPerYear": row.get("replacement_units_per_year"),
            "voluntaryDonationPercent": row.get("voluntary_donation_percent"),
            "componentSeparationPercentDisplay": show_comp_sep,
            "unitsPerCentreYear": row.get("units_per_centre_year"),
            "unitsPerCentreDay": row.get("units_per_centre_day"),
            "sizeTier": row.get("size_tier", "small"),
            "dataQualityFlags": quality_flags,
            "source": "historical_aggregate",
            "provenance": "real_directory",
            "sourceAttribution": row.get("source", ""),
        })
    assert len(dist_docs) == 35, f"SEED FAIL: Expected 35 districts, got {len(dist_docs)}"
    await db.district_stats.insert_many(dist_docs)

    # ── Map district size tiers to banks ─────────────────────────────────
    dist_tier_map: Dict[str, str] = {}
    for dd in dist_docs:
        dist_tier_map[dd["district"]] = dd["sizeTier"]
        # Also map source district name
        dist_tier_map[dd["districtSource"]] = dd["sizeTier"]

    # Hospital location: Marine Drive, Mumbai
    hosp_lat, hosp_lng = 18.944, 72.823

    # ── Create bank documents ────────────────────────────────────────────
    bank_docs: Dict[str, dict] = {}
    for bd in bank_data:
        b_id = new_id("bank")
        district = bd.get("district", "")
        tier = dist_tier_map.get(district, "medium")
        b = {
            "id": b_id, "key": bd["key"],
            "name": bd["name"], "type": bd["type"],
            "city": bd["city"], "district": district,
            "address": bd["address"], "pincode": bd.get("pincode", ""),
            "lat": bd["latitude"], "lng": bd["longitude"],
            "loc": {"type": "Point", "coordinates": [bd["longitude"], bd["latitude"]]},
            "contactPhone": bd.get("contactPhone", ""),
            "licenseNumber": bd.get("license", ""),
            "lastStockUpdateAt": (now_dt() - timedelta(minutes=rng.randint(0, 90))).isoformat(),
            "source": "real_directory",
            "sourceAttribution": "Blood Bank Directory, Government of India (data.gov.in)",
            "provenance": "real_directory",
            "sizeTier": tier,
            "componentsListed": bd.get("componentsListed", ""),
        }
        bank_docs[b_id] = b
    await db.banks.insert_many(list(bank_docs.values()))

    # Identify Mumbai banks and sort by distance from demo hospital
    mumbai_banks = [b for b in bank_docs.values() if b["city"] == "Mumbai"]
    mumbai_banks.sort(key=lambda b: haversine_km(hosp_lat, hosp_lng, b["lat"], b["lng"]))
    nearest_bank = mumbai_banks[0] if len(mumbai_banks) >= 1 else None
    second_bank = mumbai_banks[1] if len(mumbai_banks) >= 2 else None
    far_bank = mumbai_banks[2] if len(mumbai_banks) >= 3 else None

    # Build weighted pools
    bg_pool = []
    for g, w in _BG_WEIGHTS.items():
        bg_pool.extend([g] * w)
    comp_pool = []
    for c, w in _COMP_WEIGHTS.items():
        comp_pool.extend([c] * w)

    # Generate bags for all banks
    bags: List[dict] = []
    for b in bank_docs.values():
        tier = b.get("sizeTier", "medium")
        num_bags = _SIZE_TIER_BAG_COUNT.get(tier, 70)
        for _ in range(num_bags):
            group = rng.choice(bg_pool)
            comp = rng.choice(comp_pool)
            # Expiry range based on component
            exp_min = _COMPONENT_EXPIRY_MIN[comp]
            exp_max = _COMPONENT_EXPIRY_MAX[comp]
            days_until_expiry = rng.randint(exp_min, exp_max)
            shelf_life = _COMPONENT_SHELF[comp]
            expires = now_dt() + timedelta(days=days_until_expiry)
            collected = expires - timedelta(days=shelf_life)
            # Ensure collection date is not in the future
            if collected > now_dt():
                collected = now_dt() - timedelta(days=rng.randint(0, 2))
            bags.append({
                "id": new_id("bag"), "bankId": b["id"],
                "bloodGroup": group, "component": comp, "status": "AVAILABLE",
                "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                "reservedForRequestId": None,
                "provenance": "simulated",
            })

    # Guarantee: every Mumbai bank has at least 4 each of O+, A+, B+ red cells
    for mb in mumbai_banks:
        for grp in ["O+", "A+", "B+"]:
            existing = [bg for bg in bags if bg["bankId"] == mb["id"]
                        and bg["bloodGroup"] == grp and bg["component"] == "RED_CELLS"]
            while len(existing) < 4:
                collected = now_dt() - timedelta(days=rng.randint(0, 20))
                expires = collected + timedelta(days=35)
                bag = {
                    "id": new_id("bag"), "bankId": mb["id"],
                    "bloodGroup": grp, "component": "RED_CELLS", "status": "AVAILABLE",
                    "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                    "reservedForRequestId": None, "provenance": "simulated",
                }
                bags.append(bag)
                existing.append(bag)

    # (a) Nearest bank: ZERO O- bags of every component
    if nearest_bank:
        bags = [bg for bg in bags if not (bg["bankId"] == nearest_bank["id"] and bg["bloodGroup"] == "O-")]
        o_neg = [bg for bg in bags if bg["bankId"] == nearest_bank["id"] and bg["bloodGroup"] == "O-"]
        assert len(o_neg) == 0, f"SEED ASSERTION FAILED: Nearest bank still has {len(o_neg)} O- bags"

    # (b) Second bank: exactly 4 A+ red-cell bags expiring in 2, 3, 3, 4 days (in addition to normal)
    if second_bank:
        for exp_days in [2, 3, 3, 4]:
            bags.append({
                "id": new_id("bag"), "bankId": second_bank["id"],
                "bloodGroup": "A+", "component": "RED_CELLS", "status": "AVAILABLE",
                "collectedOn": (now_dt() - timedelta(days=33)).isoformat(),
                "expiresOn": (now_dt() + timedelta(days=exp_days)).isoformat(),
                "reservedForRequestId": None, "provenance": "simulated",
            })

    # (c) Far bank: at least 12 O- red cells and 6 O- platelets
    if far_bank:
        far_o_neg_rc = [bg for bg in bags if bg["bankId"] == far_bank["id"]
                        and bg["bloodGroup"] == "O-" and bg["component"] == "RED_CELLS"]
        while len(far_o_neg_rc) < 12:
            collected = now_dt() - timedelta(days=rng.randint(0, 20))
            expires = collected + timedelta(days=35)
            bag = {
                "id": new_id("bag"), "bankId": far_bank["id"],
                "bloodGroup": "O-", "component": "RED_CELLS", "status": "AVAILABLE",
                "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                "reservedForRequestId": None, "provenance": "simulated",
            }
            bags.append(bag)
            far_o_neg_rc.append(bag)
        far_o_neg_pl = [bg for bg in bags if bg["bankId"] == far_bank["id"]
                        and bg["bloodGroup"] == "O-" and bg["component"] == "PLATELETS"]
        while len(far_o_neg_pl) < 6:
            collected = now_dt() - timedelta(days=rng.randint(0, 2))
            expires = now_dt() + timedelta(days=rng.randint(1, 5))
            bag = {
                "id": new_id("bag"), "bankId": far_bank["id"],
                "bloodGroup": "O-", "component": "PLATELETS", "status": "AVAILABLE",
                "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                "reservedForRequestId": None, "provenance": "simulated",
            }
            bags.append(bag)
            far_o_neg_pl.append(bag)
        assert len(far_o_neg_rc) >= 12, f"SEED: Far bank has {len(far_o_neg_rc)} O- RC"
        assert len(far_o_neg_pl) >= 6, f"SEED: Far bank has {len(far_o_neg_pl)} O- PLT"

    # (d) Pune O+ platelets expiring within 3 days; Nashik bank with < 3 O+ platelets
    pune_banks = [b for b in bank_docs.values() if b["city"] == "Pune"]
    nashik_banks = [b for b in bank_docs.values() if b["city"] == "Nashik"]
    if pune_banks:
        target_pune = pune_banks[0]
        pune_o_pl = [bg for bg in bags if bg["bankId"] == target_pune["id"]
                     and bg["bloodGroup"] == "O+" and bg["component"] == "PLATELETS"]
        while len([x for x in pune_o_pl if (datetime.fromisoformat(x["expiresOn"].replace("Z", "+00:00")) - now_dt()).days <= 3]) < 8:
            collected = now_dt() - timedelta(days=rng.randint(2, 4))
            expires = now_dt() + timedelta(days=rng.randint(1, 3))
            bag = {
                "id": new_id("bag"), "bankId": target_pune["id"],
                "bloodGroup": "O+", "component": "PLATELETS", "status": "AVAILABLE",
                "collectedOn": collected.isoformat(), "expiresOn": expires.isoformat(),
                "reservedForRequestId": None, "provenance": "simulated",
            }
            bags.append(bag)
            pune_o_pl.append(bag)
    if nashik_banks:
        target_nashik = nashik_banks[-1]  # pick one bank
        # Remove excess O+ platelets from this Nashik bank
        nash_o_pl = [bg for bg in bags if bg["bankId"] == target_nashik["id"]
                     and bg["bloodGroup"] == "O+" and bg["component"] == "PLATELETS"]
        while len(nash_o_pl) >= 3:
            bags.remove(nash_o_pl.pop())

    await db.bags.insert_many(bags)

    # SEED REPORT
    logger.info("=" * 70)
    logger.info("SEED REPORT")
    logger.info("%-40s %-6s %5s %5s %5s %5s", "Bank", "City", "Dist", "Bags", "O-", "Exp5d")
    for b in bank_docs.values():
        b_bags = [bg for bg in bags if bg["bankId"] == b["id"]]
        o_neg = [bg for bg in b_bags if bg["bloodGroup"] == "O-"]
        exp5 = [bg for bg in b_bags if is_expiring_soon(bg["expiresOn"])]
        dist_str = ""
        if b["city"] == "Mumbai":
            dist_str = f"{haversine_km(hosp_lat, hosp_lng, b['lat'], b['lng']):.1f}"
        logger.info("%-40s %-6s %5s %5d %5d %5d",
                     b["name"][:40], b["city"][:6], dist_str, len(b_bags), len(o_neg), len(exp5))
    logger.info("=" * 70)

    # Demo users
    demo_pw = hash_password("demo1234")
    nearest_bank_id = nearest_bank["id"] if nearest_bank else None
    second_bank_id = second_bank["id"] if second_bank else None
    far_bank_id = far_bank["id"] if far_bank else None
    users = [
        {"id": new_id("user"), "email": "hospital@demo.bloodlink", "passwordHash": demo_pw,
         "role": "hospital", "name": "Lotus Care Hospital", "city": "Mumbai",
         "address": "Marine Drive, Mumbai 400020", "contactPhone": "+91 22 2281 0001",
         "hospitalLoc": {"type": "Point", "coordinates": [hosp_lng, hosp_lat]},
         "verified": True, "verificationStatus": "approved",
         "provenance": "simulated",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "bank@demo.bloodlink", "passwordHash": demo_pw,
         "role": "bank", "name": nearest_bank["name"] if nearest_bank else "Demo Bank 1",
         "bankId": nearest_bank_id,
         "city": "Mumbai", "address": nearest_bank["address"] if nearest_bank else "",
         "licenseNumber": nearest_bank.get("licenseNumber", "") if nearest_bank else "",
         "contactPhone": nearest_bank.get("contactPhone", "") if nearest_bank else "",
         "verified": True, "verificationStatus": "approved",
         "provenance": "derived",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "bank2@demo.bloodlink", "passwordHash": demo_pw,
         "role": "bank", "name": second_bank["name"] if second_bank else "Demo Bank 2",
         "bankId": second_bank_id,
         "city": "Mumbai", "address": second_bank["address"] if second_bank else "",
         "licenseNumber": second_bank.get("licenseNumber", "") if second_bank else "",
         "contactPhone": second_bank.get("contactPhone", "") if second_bank else "",
         "verified": True, "verificationStatus": "approved",
         "provenance": "derived",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "bank3@demo.bloodlink", "passwordHash": demo_pw,
         "role": "bank", "name": far_bank["name"] if far_bank else "Demo Bank 3",
         "bankId": far_bank_id,
         "city": "Mumbai", "address": far_bank["address"] if far_bank else "",
         "licenseNumber": far_bank.get("licenseNumber", "") if far_bank else "",
         "contactPhone": far_bank.get("contactPhone", "") if far_bank else "",
         "verified": True, "verificationStatus": "approved",
         "provenance": "derived",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "donor@demo.bloodlink", "passwordHash": demo_pw,
         "role": "donor", "name": "Aarav Kulkarni", "bloodGroup": "O+",
         "city": "Mumbai", "lastDonationOn": (now_dt() - timedelta(days=95)).isoformat(),
         "phone": "+91 98888 11223", "availableForAlerts": True,
         "hospitalLoc": {"type": "Point", "coordinates": [hosp_lng + 0.01, hosp_lat + 0.01]},
         "verified": True, "verificationStatus": "approved",
         "provenance": "simulated",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "donor2@demo.bloodlink", "passwordHash": demo_pw,
         "role": "donor", "name": "Priya Deshmukh", "bloodGroup": "O-",
         "city": "Mumbai", "lastDonationOn": (now_dt() - timedelta(days=100)).isoformat(),
         "phone": "+91 98888 44556", "availableForAlerts": True,
         "hospitalLoc": {"type": "Point", "coordinates": [hosp_lng + 0.015, hosp_lat - 0.01]},
         "verified": True, "verificationStatus": "approved",
         "provenance": "simulated",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "donor3@demo.bloodlink", "passwordHash": demo_pw,
         "role": "donor", "name": "Rahul Sharma", "bloodGroup": "A+",
         "city": "Mumbai", "lastDonationOn": (now_dt() - timedelta(days=30)).isoformat(),
         "phone": "+91 98888 77889", "availableForAlerts": True,
         "hospitalLoc": {"type": "Point", "coordinates": [hosp_lng - 0.005, hosp_lat + 0.005]},
         "verified": True, "verificationStatus": "approved",
         "provenance": "simulated",
         "authProvider": "password", "createdAt": now_iso()},
        {"id": new_id("user"), "email": "admin@demo.bloodlink", "passwordHash": demo_pw,
         "role": "admin", "name": "BloodLink Admin",
         "verified": True, "verificationStatus": "approved",
         "provenance": "simulated",
         "authProvider": "password", "createdAt": now_iso()},
    ]
    await db.users.insert_many(users)
    hospital_user = users[0]

    # Seeded pending verifications — real users with verified=False
    pend_hosp_id = new_id("user")
    pend_bank_id = new_id("user")
    pend_hosp = {
        "id": pend_hosp_id, "email": "sunrise@hospital.in", "passwordHash": demo_pw,
        "role": "hospital", "name": "Sunrise Community Hospital", "city": "Pune",
        "address": "15 MG Road, Pune", "contactPhone": "+91 20 1234 5678",
        "registeredLat": 18.52, "registeredLng": 73.84,
        "hospitalLoc": {"type": "Point", "coordinates": [73.84, 18.52]},
        "verified": False, "verificationStatus": "pending",
        "authProvider": "password", "createdAt": now_iso(),
    }
    pend_bank = {
        "id": pend_bank_id, "email": "trinity@bloodbank.in", "passwordHash": demo_pw,
        "role": "bank", "name": "Trinity Blood Services", "city": "Nagpur",
        "address": "10 Station Road, Nagpur", "contactPhone": "+91 712 999 0000",
        "licenseNumber": "MH-BB-99901", "bankType": "Private",
        "registeredLat": 21.15, "registeredLng": 79.08,
        "hospitalLoc": {"type": "Point", "coordinates": [79.08, 21.15]},
        "verified": False, "verificationStatus": "pending", "bankId": None,
        "authProvider": "password", "createdAt": now_iso(),
    }
    await db.users.insert_many([pend_hosp, pend_bank])
    await db.pending_verifications.insert_many([
        {"id": new_id("pend"), "userId": pend_hosp_id, "role": "hospital",
         "name": "Sunrise Community Hospital", "city": "Pune",
         "submittedAt": (now_dt() - timedelta(minutes=200)).isoformat(),
         "status": "pending"},
        {"id": new_id("pend"), "userId": pend_bank_id, "role": "bank",
         "name": "Trinity Blood Services", "city": "Nagpur",
         "submittedAt": (now_dt() - timedelta(minutes=480)).isoformat(),
         "status": "pending"},
    ])

    # Six requests across statuses
    nearest_name = nearest_bank["name"] if nearest_bank else "Bank"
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
            "donorsNotifiedCount": 0,
            "donorResponses": [],
            "partialStock": False,
            "escalatedAt": None,
            "fulfilledAt": None,
            "lockedAt": None,
            "provenance": "simulated",
            "statusHistory": [{"status": "REQUESTED", "at": now_iso(), "by": hospital_user["name"]}],
        }
        base.update(kwargs)
        return base
    reqs = [
        mk_req(urgency="Critical", bloodGroup="O-", units=4),
        mk_req(urgency="Urgent", bloodGroup="A+", units=3, status="MATCHED_NOTIFIED",
               assignedBankId=nearest_bank_id,
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=8)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=6)).isoformat(), "by": "System"},
               ]),
        mk_req(urgency="Standard", bloodGroup="AB+", component="PLASMA", units=1,
               status="DISPATCHED", assignedBankId=nearest_bank_id,
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=120)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=118)).isoformat(), "by": "System"},
                   {"status": "ACCEPTED_RESERVED", "at": (now_dt() - timedelta(minutes=110)).isoformat(), "by": nearest_name},
                   {"status": "DISPATCHED", "at": (now_dt() - timedelta(minutes=45)).isoformat(), "by": nearest_name},
               ]),
        mk_req(urgency="Urgent", bloodGroup="A-", units=2, status="FULFILLED",
               assignedBankId=nearest_bank_id,
               fulfilledAt=(now_dt() - timedelta(minutes=500)).isoformat(),
               statusHistory=[
                   {"status": "REQUESTED", "at": (now_dt() - timedelta(minutes=600)).isoformat(), "by": hospital_user["name"]},
                   {"status": "MATCHED_NOTIFIED", "at": (now_dt() - timedelta(minutes=598)).isoformat(), "by": "System"},
                   {"status": "ACCEPTED_RESERVED", "at": (now_dt() - timedelta(minutes=580)).isoformat(), "by": nearest_name},
                   {"status": "DISPATCHED", "at": (now_dt() - timedelta(minutes=520)).isoformat(), "by": nearest_name},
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
    allow_origins=PARSED_CORS_ORIGINS,
    allow_methods=["*"], allow_headers=["*"],
)

# ---------- C5: request-id + logging + security headers ----------

@app.middleware("http")
async def request_id_and_logging_middleware(request: Request, call_next):
    req_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    request.state.request_id = req_id
    t0 = time.monotonic()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled [%s] %s %s", req_id, request.method, request.url.path)
        return JSONResponse(
            {"detail": "Something went wrong. Please try again."},
            status_code=500,
            headers={"X-Request-ID": req_id},
        )
    ms = round((time.monotonic() - t0) * 1000)
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.url.path != "/api/health":
        logger.info("%s %s %d %dms [%s]", request.method, request.url.path, response.status_code, ms, req_id)
    return response

# ---------- health ----------

@api.get("/health")
async def health_check():
    db_ok = False
    try:
        await asyncio.wait_for(db.command("ping"), timeout=2.0)
        db_ok = True
    except Exception:
        pass
    code = 200 if db_ok else 503
    return JSONResponse({
        "status": "ok" if db_ok else "degraded",
        "db": db_ok,
        "version": VERSION,
        "environment": ENVIRONMENT,
        "seed": SEED_DEMO_DATA,
    }, status_code=code)

_sweep_task: Optional[asyncio.Task] = None

@app.on_event("startup")
async def on_startup():
    global _sweep_task
    logger.info("BloodLink starting: env=%s seed=%s cors=%s", ENVIRONMENT, SEED_DEMO_DATA, PARSED_CORS_ORIGINS)
    await ensure_indexes()
    if SEED_DEMO_DATA and await db.banks.count_documents({}) == 0:
        logger.info("Seeding BloodLink demo data (SEED_DEMO_DATA=true)...")
        await _seed()
    elif not SEED_DEMO_DATA:
        logger.info("SEED_DEMO_DATA is off — no demo accounts will be created.")
    # Start background sweep (accept-window + lock recovery) every 10 seconds
    _sweep_task = asyncio.create_task(_background_sweep_loop())
    logger.info("Background sweep loop started (every 10s).")

@app.on_event("shutdown")
async def on_shutdown():
    global _sweep_task
    if _sweep_task:
        _sweep_task.cancel()
        with suppress(asyncio.CancelledError):
            await _sweep_task
    # Close geo HTTP client
    from services.geo import close_client as geo_close
    await geo_close()
    mongo.close()
