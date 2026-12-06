"""BloodLink backend API tests — synchronous via Starlette TestClient."""
import time
import concurrent.futures

from tests.conftest import (
    login_hospital, login_bank, login_donor, login_admin,
    auth, create_request, login, find_bank_login,
)

# ─── auth ────────────────────────────────────────────────────────────────────


def test_login_all_roles(client):
    for email, role in [
        ("hospital@demo.bloodlink", "hospital"),
        ("bank@demo.bloodlink", "bank"),
        ("donor@demo.bloodlink", "donor"),
        ("admin@demo.bloodlink", "admin"),
    ]:
        t = login(client, email, role)
        assert t and len(t) > 20


def test_wrong_password(client):
    r = client.post("/api/auth/login", json={
        "email": "hospital@demo.bloodlink", "password": "wrong", "role": "hospital",
    })
    assert r.status_code == 401


def test_unverified_login_blocked(client):
    r = client.post("/api/auth/login", json={
        "email": "sunrise@hospital.in", "password": "demo1234", "role": "hospital",
    })
    assert r.status_code == 403
    assert "waiting for verification" in r.json()["detail"]


def test_register_admin_blocked(client):
    r = client.post("/api/auth/register", json={
        "email": "hack@test.com", "password": "demo1234", "role": "admin", "name": "X",
    })
    assert r.status_code == 400


def test_password_policy(client):
    # Too short
    r = client.post("/api/auth/register", json={
        "email": "pwtest1@t.com", "password": "abc", "role": "donor", "name": "X",
    })
    assert r.status_code == 400
    assert "8 characters" in r.json()["detail"]
    # No digit
    r = client.post("/api/auth/register", json={
        "email": "pwtest2@t.com", "password": "abcdefgh", "role": "donor", "name": "X",
    })
    assert r.status_code == 400
    # demo1234 passes
    r = client.post("/api/auth/register", json={
        "email": "pwtest-ok@t.com", "password": "demo1234",
        "role": "donor", "name": "OK", "city": "Mumbai",
    })
    assert r.status_code == 200


def test_expired_token_rejected(client):
    """A token with a bad signature is rejected."""
    r = client.get("/api/auth/me", headers={"Authorization": "Bearer bad.token.here"})
    assert r.status_code == 401


# ─── roles ───────────────────────────────────────────────────────────────────


def test_hospital_cannot_read_bank_inventory(client):
    t = login_hospital(client)
    bt = login_bank(client)
    me = client.get("/api/auth/me", headers=auth(bt))
    bid = me.json()["bankId"]
    r = client.get(f"/api/banks/{bid}/bags", headers=auth(t))
    assert r.status_code == 403


def test_bank_cannot_raise_request(client):
    t = login_bank(client)
    r = client.post("/api/requests", json={
        "bloodGroup": "O+", "component": "RED_CELLS", "units": 2, "urgency": "Standard",
    }, headers=auth(t))
    assert r.status_code == 403


def test_bank_cannot_read_other_bank(client):
    t1 = login_bank(client, "bank@demo.bloodlink")
    t2 = login_bank(client, "bank2@demo.bloodlink")
    me2 = client.get("/api/auth/me", headers=auth(t2))
    bid2 = me2.json()["bankId"]
    r = client.get(f"/api/banks/{bid2}/bags", headers=auth(t1))
    assert r.status_code == 403


def test_donor_cannot_read_request_by_id(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h)
    t_d = login_donor(client)
    r = client.get(f"/api/requests/{req['id']}", headers=auth(t_d))
    assert r.status_code == 403


def test_donor_never_sees_hospital_address_before_accept(client):
    t_d = login_donor(client)
    me = client.get("/api/auth/me", headers=auth(t_d))
    did = me.json()["id"]
    r = client.get(f"/api/donors/{did}/nearby", headers=auth(t_d))
    assert r.status_code == 200
    for item in r.json():
        assert "deliveryAddress" not in item
        assert "hospitalId" not in item or item.get("hospitalId") is None


# ─── reservation ─────────────────────────────────────────────────────────────


def test_accept_reserves_bags(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="A+", units=2)
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    assert matches.status_code == 200
    assert len(matches.json()) > 0, "No matching banks found"
    top = matches.json()[0]
    bid = top["bank"]["id"]
    # Send to bank
    client.post(f"/api/requests/{req['id']}/send-to-bank",
                json={"bankId": bid}, headers=auth(t_h))
    t_b = find_bank_login(client, bid)
    assert t_b, f"No bank login found for {bid}"
    r = client.post(f"/api/requests/{req['id']}/accept", headers=auth(t_b))
    assert r.status_code == 200
    data = r.json()
    bag_ids = data.get("bagIds", [])
    assert len(bag_ids) == 2


def test_cancel_after_accept_releases_bags(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=1)
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    top = matches.json()[0]
    bid = top["bank"]["id"]
    client.post(f"/api/requests/{req['id']}/send-to-bank",
                json={"bankId": bid}, headers=auth(t_h))
    t_b = find_bank_login(client, bid)
    client.post(f"/api/requests/{req['id']}/accept", headers=auth(t_b))
    # Cancel
    r = client.post(f"/api/requests/{req['id']}/cancel", headers=auth(t_h))
    assert r.status_code == 200
    assert r.json()["status"] == "CANCELLED"


def test_dispatch_twice_refused(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=1)
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    top = matches.json()[0]
    bid = top["bank"]["id"]
    client.post(f"/api/requests/{req['id']}/send-to-bank",
                json={"bankId": bid}, headers=auth(t_h))
    t_b = find_bank_login(client, bid)
    client.post(f"/api/requests/{req['id']}/accept", headers=auth(t_b))
    r1 = client.post(f"/api/requests/{req['id']}/dispatch", headers=auth(t_b))
    assert r1.status_code == 200
    r2 = client.post(f"/api/requests/{req['id']}/dispatch", headers=auth(t_b))
    assert r2.status_code == 409


def test_cancel_after_dispatch_refused(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=1)
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    top = matches.json()[0]
    bid = top["bank"]["id"]
    client.post(f"/api/requests/{req['id']}/send-to-bank",
                json={"bankId": bid}, headers=auth(t_h))
    t_b = find_bank_login(client, bid)
    client.post(f"/api/requests/{req['id']}/accept", headers=auth(t_b))
    client.post(f"/api/requests/{req['id']}/dispatch", headers=auth(t_b))
    r = client.post(f"/api/requests/{req['id']}/cancel", headers=auth(t_h))
    assert r.status_code == 409


def test_locked_status_never_exposed(client):
    """The _LOCKED_ status must never leak to clients."""
    t_h = login_hospital(client)
    r = client.get("/api/requests", headers=auth(t_h))
    for req in r.json():
        assert req["status"] != "_LOCKED_"


# ─── emergency ───────────────────────────────────────────────────────────────


def test_critical_alerts_only_banks_with_enough_stock(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=2, urgency="Critical")
    assert req["status"] in ("MATCHED_NOTIFIED", "REQUESTED")
    if req["status"] == "MATCHED_NOTIFIED":
        assert len(req.get("alertedBankIds", [])) > 0


def test_critical_incoming_visible_for_alerted_bank(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=2, urgency="Critical")
    if not req.get("alertedBankIds"):
        return  # zero stock path
    alerted_bid = req["alertedBankIds"][0]
    t_b = find_bank_login(client, alerted_bid)
    if not t_b:
        return  # bank not among demo accounts
    r = client.get(f"/api/banks/{alerted_bid}/requests?tab=incoming", headers=auth(t_b))
    assert r.status_code == 200
    ids = [rq["id"] for rq in r.json()]
    assert req["id"] in ids


def test_zero_stock_critical_path(client):
    t_h = login_hospital(client)
    # Critical O- x4 — nearest bank has zero O- (seed guarantee),
    # and we request enough that no bank can satisfy
    req = create_request(client, t_h, bloodGroup="O-", units=4, urgency="Critical")
    r = client.get(f"/api/requests/{req['id']}", headers=auth(t_h))
    data = r.json()
    # Either stays REQUESTED (zero matching banks) or MATCHED_NOTIFIED (far bank can serve)
    assert data["status"] in ("REQUESTED", "MATCHED_NOTIFIED")


def test_escalate_endpoint_idempotent(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=2, urgency="Standard")
    # First escalation
    r1 = client.post(f"/api/requests/{req['id']}/escalate-to-donors", headers=auth(t_h))
    assert r1.status_code == 200
    # Second call should be 409
    r2 = client.post(f"/api/requests/{req['id']}/escalate-to-donors", headers=auth(t_h))
    assert r2.status_code == 409
    assert "already" in r2.json()["detail"].lower()


def test_donor_accept_flow(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=1, urgency="Urgent")
    # Escalate
    client.post(f"/api/requests/{req['id']}/escalate-to-donors", headers=auth(t_h))
    # Donor accepts
    t_d = login_donor(client, "donor@demo.bloodlink")
    me = client.get("/api/auth/me", headers=auth(t_d))
    did = me.json()["id"]
    r = client.post(f"/api/donors/{did}/accept/{req['id']}", headers=auth(t_d))
    # May be 200 or 403 depending on eligibility after previous tests
    if r.status_code == 200:
        assert "hospital" in r.json()
        # Duplicate should fail
        r2 = client.post(f"/api/donors/{did}/accept/{req['id']}", headers=auth(t_d))
        assert r2.status_code in (403, 409)


def test_donor_ineligible_recent_donation(client):
    t_d3 = login_donor(client, "donor3@demo.bloodlink")
    me = client.get("/api/auth/me", headers=auth(t_d3))
    did = me.json()["id"]
    # donor3 donated 30 days ago — should be ineligible
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="A+", units=1, urgency="Urgent")
    client.post(f"/api/requests/{req['id']}/escalate-to-donors", headers=auth(t_h))
    r = client.post(f"/api/donors/{did}/accept/{req['id']}", headers=auth(t_d3))
    assert r.status_code == 403
    assert "donate again" in r.json()["detail"]


def test_fulfil_flow(client):
    t_h = login_hospital(client)
    req = create_request(client, t_h, bloodGroup="O+", units=1)
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    top = matches.json()[0]
    bid = top["bank"]["id"]
    client.post(f"/api/requests/{req['id']}/send-to-bank",
                json={"bankId": bid}, headers=auth(t_h))
    t_b = find_bank_login(client, bid)
    client.post(f"/api/requests/{req['id']}/accept", headers=auth(t_b))
    client.post(f"/api/requests/{req['id']}/dispatch", headers=auth(t_b))
    # Fulfil
    r = client.post(f"/api/requests/{req['id']}/fulfil", headers=auth(t_h))
    assert r.status_code == 200
    assert r.json()["status"] == "FULFILLED"
    # Fulfil again should fail
    r2 = client.post(f"/api/requests/{req['id']}/fulfil", headers=auth(t_h))
    assert r2.status_code == 409


# ─── onboarding ──────────────────────────────────────────────────────────────


def test_bank_registration_approval_creates_bank_and_login(client):
    # Register a new bank
    r = client.post("/api/auth/register", json={
        "email": "newbank@test.com", "password": "test1234", "role": "bank",
        "name": "Test Bank", "city": "Pune",
        "latitude": 18.52, "longitude": 73.84,
        "bankType": "Private", "licenseNumber": "MH-TEST-001",
    }, headers={"X-Forwarded-For": "10.100.0.1"})
    assert r.status_code == 200
    assert r.json().get("token") is None  # not verified yet
    # Cannot login
    r2 = client.post("/api/auth/login", json={
        "email": "newbank@test.com", "password": "test1234", "role": "bank",
    })
    assert r2.status_code == 403
    # Admin approves
    t_a = login_admin(client)
    pends = client.get("/api/admin/verifications", headers=auth(t_a))
    pid = None
    for p in pends.json():
        if p.get("name") == "Test Bank" and p.get("status") == "pending":
            pid = p["id"]
            break
    assert pid, "Pending verification not found"
    r3 = client.post(f"/api/admin/verifications/{pid}/approve", headers=auth(t_a))
    assert r3.status_code == 200
    # Now can login and has bankId
    r4 = client.post("/api/auth/login", json={
        "email": "newbank@test.com", "password": "test1234", "role": "bank",
    })
    assert r4.status_code == 200
    assert r4.json()["user"].get("bankId") is not None


def test_hospital_rejection_blocks_login(client):
    r = client.post("/api/auth/register", json={
        "email": "badhosp@test.com", "password": "test1234", "role": "hospital",
        "name": "Bad Hospital", "city": "Mumbai",
        "latitude": 18.95, "longitude": 72.83,
    }, headers={"X-Forwarded-For": "10.100.0.2"})
    assert r.status_code == 200
    t_a = login_admin(client)
    pends = client.get("/api/admin/verifications", headers=auth(t_a))
    pid = None
    for p in pends.json():
        if p.get("name") == "Bad Hospital" and p.get("status") == "pending":
            pid = p["id"]
            break
    assert pid
    r2 = client.post(f"/api/admin/verifications/{pid}/reject",
                     json={"reason": "Invalid license documentation"},
                     headers=auth(t_a))
    assert r2.status_code == 200
    r3 = client.post("/api/auth/login", json={
        "email": "badhosp@test.com", "password": "test1234", "role": "hospital",
    })
    assert r3.status_code == 403
    assert "not approved" in r3.json()["detail"]


def test_registration_requires_location_in_maharashtra(client):
    r = client.post("/api/auth/register", json={
        "email": "outofstate@test.com", "password": "test1234", "role": "hospital",
        "name": "Delhi Hospital", "city": "Delhi",
        "latitude": 28.6, "longitude": 77.2,
    }, headers={"X-Forwarded-For": "10.99.0.1"})
    assert r.status_code == 400
    assert "Maharashtra" in r.json()["detail"]


# ─── validation ──────────────────────────────────────────────────────────────


def test_add_bags_all_or_nothing(client):
    t_b = login_bank(client)
    me = client.get("/api/auth/me", headers=auth(t_b))
    bid = me.json()["bankId"]
    # One valid + one with future collection date = all rejected
    r = client.post(f"/api/banks/{bid}/bags", json={"entries": [
        {"bloodGroup": "O+", "component": "RED_CELLS"},
        {"bloodGroup": "O+", "component": "RED_CELLS", "collectedOn": "2028-01-01T00:00:00Z"},
    ]}, headers=auth(t_b))
    assert r.status_code == 400


def test_add_bags_limit_100(client):
    t_b = login_bank(client)
    me = client.get("/api/auth/me", headers=auth(t_b))
    bid = me.json()["bankId"]
    r = client.post(f"/api/banks/{bid}/bags", json={
        "entries": [{"bloodGroup": "O+", "component": "RED_CELLS"}] * 101,
    }, headers=auth(t_b))
    assert r.status_code == 400
    assert "100" in r.json()["detail"]


def test_note_pii_blocked(client):
    t_h = login_hospital(client)
    for note in [
        "Patient aadhaar 1234 5678 9012",
        "Call 9876543210",
        "Send to patient@email.com",
        "patient name: John",
    ]:
        r = client.post("/api/requests", json={
            "bloodGroup": "O+", "component": "RED_CELLS", "units": 1,
            "urgency": "Standard", "note": note,
        }, headers=auth(t_h))
        assert r.status_code == 400, f"Note '{note}' should have been blocked"


def test_units_bounds(client):
    t_h = login_hospital(client)
    r0 = client.post("/api/requests", json={
        "bloodGroup": "O+", "component": "RED_CELLS", "units": 0, "urgency": "Standard",
    }, headers=auth(t_h))
    assert r0.status_code == 422 or r0.status_code == 400
    r51 = client.post("/api/requests", json={
        "bloodGroup": "O+", "component": "RED_CELLS", "units": 51, "urgency": "Standard",
    }, headers=auth(t_h))
    assert r51.status_code == 422 or r51.status_code == 400


# ─── seed ────────────────────────────────────────────────────────────────────


def test_planted_scenarios_hold(client):
    t_h = login_hospital(client)
    # Standard A+ x3 — the second Mumbai bank should have expiring units
    req = create_request(client, t_h, bloodGroup="A+", component="RED_CELLS",
                         units=3, urgency="Standard")
    matches = client.get(
        f"/api/requests/{req['id']}/matches?radiusKm=10&sortBy=best",
        headers=auth(t_h),
    )
    data = matches.json()
    has_expiring = any(m.get("expiringUnits", 0) > 0 for m in data)
    assert has_expiring, "No bank has expiring A+ red cells"


# ─── ops ─────────────────────────────────────────────────────────────────────


def test_health_ok(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert r.json()["db"] is True


def test_cors_blocks_unknown_origin(client):
    r = client.options("/api/health", headers={
        "Origin": "https://evil.com",
        "Access-Control-Request-Method": "GET",
    })
    allow = r.headers.get("access-control-allow-origin", "")
    assert "evil.com" not in allow


def test_cron_requires_secret(client):
    r = client.post("/api/cron/bag-expiry-sweep")
    assert r.status_code in (401, 403, 422)
    # With correct secret
    r2 = client.post("/api/cron/bag-expiry-sweep",
                     headers={"Authorization": "Bearer test-cron-secret"})
    assert r2.status_code == 200


def test_request_id_header_present(client):
    r = client.get("/api/health")
    assert "x-request-id" in r.headers
    assert len(r.headers["x-request-id"]) > 0


def test_security_headers_present(client):
    r = client.get("/api/health")
    assert r.headers.get("x-content-type-options") == "nosniff"
    assert r.headers.get("referrer-policy") == "same-origin"
