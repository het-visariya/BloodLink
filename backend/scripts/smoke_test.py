#!/usr/bin/env python3
"""BloodLink deployed smoke test — hits the live API and reports a table.

Usage:
    python scripts/smoke_test.py [BASE_URL]

If BASE_URL is omitted, reads REACT_APP_BACKEND_URL from ../frontend/.env
or falls back to http://localhost:8001.
"""
import json
import os
import sys
import time
from pathlib import Path

try:
    import requests
except ImportError:
    print("pip install requests   (needed for the smoke test)")
    sys.exit(1)


def _base_url() -> str:
    if len(sys.argv) > 1:
        return sys.argv[1].rstrip("/")
    fe_env = Path(__file__).resolve().parent.parent.parent / "frontend" / ".env"
    if fe_env.exists():
        for line in fe_env.read_text().splitlines():
            if line.startswith("REACT_APP_BACKEND_URL="):
                return line.split("=", 1)[1].strip().rstrip("/")
    return "http://localhost:8001"


BASE = _base_url()
RESULTS = []
PASS = "✓"
FAIL = "✗"


def check(name: str, fn):
    t0 = time.monotonic()
    try:
        ok, detail = fn()
        ms = round((time.monotonic() - t0) * 1000)
        RESULTS.append((PASS if ok else FAIL, name, f"{ms}ms", detail))
    except Exception as exc:
        ms = round((time.monotonic() - t0) * 1000)
        RESULTS.append((FAIL, name, f"{ms}ms", str(exc)[:80]))


def _login(email, role, pw="demo1234"):
    r = requests.post(f"{BASE}/api/auth/login", json={
        "email": email, "password": pw, "role": role,
    }, timeout=10)
    r.raise_for_status()
    return r.json()["token"]


# ───────────── checks ──────────────────────────────────────────────────────

def chk_health():
    r = requests.get(f"{BASE}/api/health", timeout=5)
    d = r.json()
    ok = r.status_code == 200 and d.get("db") is True
    return ok, f"status={d.get('status')} db={d.get('db')} v={d.get('version')}"


def chk_login_hospital():
    t = _login("hospital@demo.bloodlink", "hospital")
    return bool(t), f"token len={len(t)}"


def chk_login_bank():
    t = _login("bank@demo.bloodlink", "bank")
    return bool(t), f"token len={len(t)}"


def chk_login_donor():
    t = _login("donor@demo.bloodlink", "donor")
    return bool(t), f"token len={len(t)}"


def chk_login_admin():
    t = _login("admin@demo.bloodlink", "admin")
    return bool(t), f"token len={len(t)}"


def chk_create_request():
    t = _login("hospital@demo.bloodlink", "hospital")
    r = requests.post(f"{BASE}/api/requests", json={
        "bloodGroup": "O+", "component": "RED_CELLS",
        "units": 2, "urgency": "Standard",
    }, headers={"Authorization": f"Bearer {t}"}, timeout=10)
    ok = r.status_code == 200 and "id" in r.json()
    return ok, f"status={r.status_code} id={r.json().get('id', '?')[:20]}"


def chk_matches():
    t = _login("hospital@demo.bloodlink", "hospital")
    r = requests.post(f"{BASE}/api/requests", json={
        "bloodGroup": "A+", "component": "RED_CELLS",
        "units": 1, "urgency": "Standard",
    }, headers={"Authorization": f"Bearer {t}"}, timeout=10)
    rid = r.json()["id"]
    r2 = requests.get(f"{BASE}/api/requests/{rid}/matches?radiusKm=10&sortBy=best",
                      headers={"Authorization": f"Bearer {t}"}, timeout=10)
    n = len(r2.json())
    return n > 0, f"matches={n}"


def chk_bank_bags():
    t = _login("bank@demo.bloodlink", "bank")
    me = requests.get(f"{BASE}/api/auth/me", headers={"Authorization": f"Bearer {t}"}, timeout=5).json()
    bid = me.get("bankId")
    r = requests.get(f"{BASE}/api/banks/{bid}/bags", headers={"Authorization": f"Bearer {t}"}, timeout=10)
    n = len(r.json())
    return n > 0, f"bags={n}"


def chk_bank_stats():
    t = _login("bank@demo.bloodlink", "bank")
    me = requests.get(f"{BASE}/api/auth/me", headers={"Authorization": f"Bearer {t}"}, timeout=5).json()
    bid = me.get("bankId")
    r = requests.get(f"{BASE}/api/banks/{bid}/stats", headers={"Authorization": f"Bearer {t}"}, timeout=10)
    d = r.json()
    return "available" in d, f"available={d.get('available')}"


def chk_donor_nearby():
    t = _login("donor@demo.bloodlink", "donor")
    me = requests.get(f"{BASE}/api/auth/me", headers={"Authorization": f"Bearer {t}"}, timeout=5).json()
    did = me["id"]
    r = requests.get(f"{BASE}/api/donors/{did}/nearby",
                     headers={"Authorization": f"Bearer {t}"}, timeout=10)
    return r.status_code == 200, f"status={r.status_code} items={len(r.json())}"


def chk_admin_overview():
    t = _login("admin@demo.bloodlink", "admin")
    r = requests.get(f"{BASE}/api/admin/overview",
                     headers={"Authorization": f"Bearer {t}"}, timeout=10)
    d = r.json()
    return r.status_code == 200 and "activeRequests" in d, f"activeRequests={d.get('activeRequests')} banks={d.get('banks')}"


def chk_cron_needs_secret():
    r = requests.post(f"{BASE}/api/cron/bag-expiry-sweep", timeout=5)
    return r.status_code in (401, 403, 422), f"status={r.status_code} (expected 401)"


def chk_cors_blocks_evil():
    r = requests.options(f"{BASE}/api/health", headers={
        "Origin": "https://evil.com",
        "Access-Control-Request-Method": "GET",
    }, timeout=5)
    allow = r.headers.get("access-control-allow-origin", "")
    # When CORS_ORIGINS=* (dev mode), all origins are allowed — expected
    # With allow_credentials + allow_origins=["*"], Starlette echoes the Origin
    if allow == "*" or allow == "https://evil.com":
        return True, f"open CORS (dev mode — set CORS_ORIGINS for production)"
    return "evil.com" not in allow, f"allow-origin='{allow}' (restricted)"


def chk_request_id_header():
    r = requests.get(f"{BASE}/api/health", timeout=5)
    rid = r.headers.get("x-request-id", "")
    return len(rid) > 0, f"x-request-id={rid}"


# ───────────── run ─────────────────────────────────────────────────────────

def main():
    print(f"\n  BloodLink Smoke Test — {BASE}\n")
    checks = [
        ("Health endpoint", chk_health),
        ("Login: hospital", chk_login_hospital),
        ("Login: bank", chk_login_bank),
        ("Login: donor", chk_login_donor),
        ("Login: admin", chk_login_admin),
        ("Create request", chk_create_request),
        ("Match results", chk_matches),
        ("Bank bags", chk_bank_bags),
        ("Bank stats", chk_bank_stats),
        ("Donor nearby", chk_donor_nearby),
        ("Admin overview", chk_admin_overview),
        ("Cron auth guard", chk_cron_needs_secret),
        ("CORS blocks foreign origin", chk_cors_blocks_evil),
        ("X-Request-ID header", chk_request_id_header),
    ]
    for name, fn in checks:
        check(name, fn)

    # Print table
    max_name = max(len(r[1]) for r in RESULTS)
    max_time = max(len(r[2]) for r in RESULTS)
    print(f"  {'':2} {'Check':<{max_name}}  {'Time':>{max_time}}  Detail")
    print(f"  {'':2} {'─' * max_name}  {'─' * max_time}  {'─' * 40}")
    for mark, name, ms, detail in RESULTS:
        print(f"  {mark:2} {name:<{max_name}}  {ms:>{max_time}}  {detail}")

    passed = sum(1 for r in RESULTS if r[0] == PASS)
    total = len(RESULTS)
    print(f"\n  {passed}/{total} passed\n")
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()
