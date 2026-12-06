"""Shared pytest fixtures for BloodLink backend tests.

Uses Starlette's synchronous TestClient to avoid Motor event-loop mismatches.
"""
import os
import uuid

import pytest
from starlette.testclient import TestClient

# Set test environment BEFORE importing app
os.environ["TESTING"] = "true"
os.environ["MONGO_URL"] = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
os.environ["JWT_SECRET"] = "test-secret-at-least-32-characters-long!!"
os.environ["WEBHOOK_CRON_SECRET"] = "test-cron-secret"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["CORS_ORIGINS"] = "http://localhost:3000"
os.environ["ENVIRONMENT"] = "development"
os.environ["CRITICAL_ACCEPT_WINDOW_SECONDS"] = "2"  # very short for tests

_test_db_name = f"bloodlink_test_{uuid.uuid4().hex[:8]}"
os.environ["DB_NAME"] = _test_db_name


@pytest.fixture(scope="session")
def client():
    import server
    with TestClient(server.app, raise_server_exceptions=False) as c:
        yield c


def login(client, email, role, password="demo1234"):
    resp = client.post("/api/auth/login", json={
        "email": email, "password": password, "role": role,
    })
    assert resp.status_code == 200, f"Login failed for {email}: {resp.text}"
    return resp.json()["token"]


def login_hospital(client):
    return login(client, "hospital@demo.bloodlink", "hospital")


def login_bank(client, email="bank@demo.bloodlink"):
    return login(client, email, "bank")


def login_donor(client, email="donor@demo.bloodlink"):
    return login(client, email, "donor")


def login_admin(client):
    return login(client, "admin@demo.bloodlink", "admin")


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def create_request(client, token, **overrides):
    payload = {
        "bloodGroup": "O+", "component": "RED_CELLS",
        "units": 2, "urgency": "Standard",
    }
    payload.update(overrides)
    resp = client.post("/api/requests", json=payload, headers=auth(token))
    assert resp.status_code == 200, f"create_request failed: {resp.text}"
    return resp.json()


def find_bank_login(client, target_bid):
    """Find the demo bank email that owns target_bid."""
    for email in ["bank@demo.bloodlink", "bank2@demo.bloodlink", "bank3@demo.bloodlink"]:
        t_b = login_bank(client, email)
        me = client.get("/api/auth/me", headers=auth(t_b))
        if me.json().get("bankId") == target_bid:
            return t_b
    return None
