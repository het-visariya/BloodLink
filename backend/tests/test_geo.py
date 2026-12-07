"""Tests for backend/services/geo.py — all HTTP calls are mocked."""
import asyncio
import os
import time
from unittest.mock import AsyncMock, patch, MagicMock

import pytest
import httpx

os.environ.setdefault("GEOAPIFY_API_KEY", "test-key-do-not-use")
os.environ.setdefault("GEOAPIFY_DAILY_BUDGET", "5")

from services.geo import (
    route_eta, estimate_eta, haversine_km,
    _breaker, _budget, _cache, reset_internals,
)

# Mumbai Marine Drive → Sion (approx 10 km)
ORIGIN = (18.944, 72.823)
DEST = (19.045, 72.862)

FAKE_GEOAPIFY_RESPONSE = {
    "features": [{
        "properties": {
            "distance": 12300,  # metres
            "time": 1620,       # seconds (27 min)
        }
    }]
}


@pytest.fixture(autouse=True)
def _reset():
    reset_internals()
    yield
    reset_internals()


def _mock_response(status=200, json_data=None, exc=None):
    """Create a mock httpx response or raise an exception."""
    if exc:
        m = AsyncMock(side_effect=exc)
        return m
    resp = MagicMock(spec=httpx.Response)
    resp.status_code = status
    resp.json.return_value = json_data or {}
    resp.url = "https://api.geoapify.com/v1/routing?apiKey=REDACTED"
    return resp


# ── basic tests ──────────────────────────────────────────────────────────────

def test_haversine():
    d = haversine_km(18.944, 72.823, 19.045, 72.862)
    assert 11 < d < 12  # roughly 11.5 km


def test_estimate_eta():
    est = estimate_eta(10.0)
    assert est["source"] == "estimate"
    assert est["distanceKm"] == 13.5  # 10 * 1.35
    assert est["etaMinutes"] == 33    # round(4 + 13.5/28*60)


# ── success ──────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_route_eta_success():
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(return_value=_mock_response(200, FAKE_GEOAPIFY_RESPONSE))

    with patch("services.geo._get_client", return_value=mock_client):
        result = await route_eta(*ORIGIN, *DEST)

    assert result["source"] == "geoapify"
    assert result["distanceKm"] == 12.3
    assert result["etaMinutes"] == 27
    mock_client.get.assert_called_once()


# ── timeout fallback ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_route_eta_timeout_returns_estimate():
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(side_effect=httpx.ReadTimeout("timeout"))

    with patch("services.geo._get_client", return_value=mock_client):
        result = await route_eta(*ORIGIN, *DEST)

    assert result["source"] == "estimate"
    assert result["etaMinutes"] > 0


# ── 500 then success (retry) ────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_route_eta_500_then_success():
    resp_500 = _mock_response(500)
    resp_ok = _mock_response(200, FAKE_GEOAPIFY_RESPONSE)

    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(side_effect=[resp_500, resp_ok])

    with patch("services.geo._get_client", return_value=mock_client):
        result = await route_eta(*ORIGIN, *DEST)

    assert result["source"] == "geoapify"
    assert mock_client.get.call_count == 2  # initial + 1 retry


# ── circuit breaker ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_circuit_breaker_opens_after_3_failures():
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(side_effect=httpx.ConnectError("refused"))

    with patch("services.geo._get_client", return_value=mock_client):
        # 3 failures open the circuit
        for i in range(3):
            result = await route_eta(*(ORIGIN[0] + i * 0.001, ORIGIN[1], *DEST))
            assert result["source"] == "estimate"

        # 4th call should not even hit the client
        mock_client.get.reset_mock()
        result = await route_eta(*ORIGIN, *DEST)
        assert result["source"] == "estimate"
        mock_client.get.assert_not_called()  # circuit is open


# ── cache hit ────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_cache_hit_no_second_call():
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(return_value=_mock_response(200, FAKE_GEOAPIFY_RESPONSE))

    with patch("services.geo._get_client", return_value=mock_client):
        r1 = await route_eta(*ORIGIN, *DEST)
        assert r1["source"] == "geoapify"
        assert mock_client.get.call_count == 1

        # Same coordinates — should hit cache
        mock_client.get.reset_mock()
        r2 = await route_eta(*ORIGIN, *DEST)
        assert r2["source"] == "geoapify"
        mock_client.get.assert_not_called()


# ── budget exhausted ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_budget_exhausted():
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(return_value=_mock_response(200, FAKE_GEOAPIFY_RESPONSE))

    with patch("services.geo._get_client", return_value=mock_client):
        # Daily budget is 5 (set via env); make 5 calls with unique coords
        for i in range(5):
            await route_eta(ORIGIN[0] + i * 0.01, ORIGIN[1], *DEST)

        # 6th call should use estimate
        mock_client.get.reset_mock()
        result = await route_eta(ORIGIN[0] + 0.1, ORIGIN[1], *DEST)
        assert result["source"] == "estimate"
        mock_client.get.assert_not_called()


# ── missing key ──────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_missing_key_uses_estimate():
    with patch.dict(os.environ, {"GEOAPIFY_API_KEY": ""}, clear=False):
        result = await route_eta(*ORIGIN, *DEST)
    assert result["source"] == "estimate"
    assert result["etaMinutes"] > 0


# ── matching returns within 2.5s ────────────────────────────────────────────

@pytest.mark.asyncio
async def test_route_eta_always_returns_valid():
    """Even with failures, we always get a valid result with etaMinutes."""
    mock_client = AsyncMock()
    mock_client.is_closed = False
    mock_client.get = AsyncMock(side_effect=httpx.ReadTimeout("slow"))

    with patch("services.geo._get_client", return_value=mock_client):
        t0 = time.monotonic()
        result = await route_eta(*ORIGIN, *DEST)
        elapsed = time.monotonic() - t0

    assert "etaMinutes" in result
    assert result["etaMinutes"] > 0
    assert "distanceKm" in result
    assert elapsed < 2.5
