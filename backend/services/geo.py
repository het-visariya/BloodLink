"""Geoapify routing & geocoding service for BloodLink.

Provides:
  route_eta(origin_lat, origin_lng, dest_lat, dest_lng) -> dict
    Returns {distanceKm, etaMinutes, source} where source is "geoapify" or "estimate".

Design:
  - 2-second HTTP timeout, 1 retry on 5xx, circuit breaker (3 failures → 60s pause).
  - In-memory cache (max 2000 entries, 6-hour TTL), coordinates rounded to 4 decimals.
  - Concurrency capped at 5 simultaneous Geoapify calls via asyncio.Semaphore.
  - Daily budget (GEOAPIFY_DAILY_BUDGET env, default 2000); once exhausted, estimate.
  - If GEOAPIFY_API_KEY is absent, all calls use the estimate silently.

Estimate constants:
  - road_km = haversine_km × 1.35  (typical Indian road winding factor)
  - etaMinutes = round(4 + road_km / 28 × 60)
    4 min = base departure delay; 28 km/h = average urban driving speed in Indian cities.
"""

import asyncio
import logging
import math
import os
import time
from typing import Optional

import httpx

logger = logging.getLogger("bloodlink.geo")

# ── config ────────────────────────────────────────────────────────────────────

_API_KEY: str = os.environ.get("GEOAPIFY_API_KEY", "")
_DAILY_BUDGET: int = int(os.environ.get("GEOAPIFY_DAILY_BUDGET", "2000"))
_ROUTING_URL = "https://api.geoapify.com/v1/routing"
_GEOCODE_URL = "https://api.geoapify.com/v1/geocode/search"

# Log once at import time
if not _API_KEY:
    logger.info("GEOAPIFY_API_KEY not set — routing/geocoding will use estimates.")


def _reload_key():
    """Re-read the key from env (useful after secrets injection / restart)."""
    global _API_KEY
    _API_KEY = os.environ.get("GEOAPIFY_API_KEY", "")


# ── haversine ─────────────────────────────────────────────────────────────────

def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (math.sin(dlat / 2) ** 2 +
         math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) *
         math.sin(dlng / 2) ** 2)
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_eta(haversine_dist_km: float) -> dict:
    """Fallback: road distance ≈ haversine × 1.35; ETA from 28 km/h average."""
    road_km = round(haversine_dist_km * 1.35, 2)
    eta_min = round(4 + road_km / 28 * 60)
    return {"distanceKm": road_km, "etaMinutes": eta_min, "source": "estimate"}


# ── circuit breaker ───────────────────────────────────────────────────────────

class _CircuitBreaker:
    """After `threshold` consecutive failures, open for `cooldown` seconds."""

    def __init__(self, threshold: int = 3, cooldown: float = 60.0):
        self._threshold = threshold
        self._cooldown = cooldown
        self._failures = 0
        self._opened_at: Optional[float] = None

    @property
    def is_open(self) -> bool:
        if self._opened_at is None:
            return False
        if time.monotonic() - self._opened_at >= self._cooldown:
            # half-open: allow one attempt
            self._opened_at = None
            self._failures = 0
            return False
        return True

    def record_success(self):
        self._failures = 0
        self._opened_at = None

    def record_failure(self):
        self._failures += 1
        if self._failures >= self._threshold:
            self._opened_at = time.monotonic()
            logger.warning("Geoapify circuit breaker OPEN — will use estimates for %ds.", self._cooldown)


_breaker = _CircuitBreaker(threshold=3, cooldown=60.0)

# ── budget ────────────────────────────────────────────────────────────────────

class _DailyBudget:
    def __init__(self, limit: int):
        self._limit = limit
        self._count = 0
        self._day: Optional[int] = None
        self._exhausted_logged = False

    def can_call(self) -> bool:
        import datetime
        today = datetime.datetime.now(datetime.timezone.utc).toordinal()
        if self._day != today:
            self._day = today
            self._count = 0
            self._exhausted_logged = False
        if self._count >= self._limit:
            if not self._exhausted_logged:
                logger.warning("Geoapify daily budget (%d) exhausted — using estimates.", self._limit)
                self._exhausted_logged = True
            return False
        return True

    def record(self):
        self._count += 1


_budget = _DailyBudget(_DAILY_BUDGET)

# ── cache ─────────────────────────────────────────────────────────────────────

_MAX_CACHE = 2000
_CACHE_TTL = 6 * 3600  # 6 hours in seconds
_cache: dict[str, tuple[float, dict]] = {}  # key → (timestamp, result)


def _cache_key(lat1: float, lng1: float, lat2: float, lng2: float) -> str:
    return f"{lat1:.4f},{lng1:.4f}|{lat2:.4f},{lng2:.4f}"


def _cache_get(key: str) -> Optional[dict]:
    entry = _cache.get(key)
    if entry is None:
        return None
    ts, result = entry
    if time.monotonic() - ts > _CACHE_TTL:
        del _cache[key]
        return None
    return result


def _cache_put(key: str, result: dict):
    if len(_cache) >= _MAX_CACHE:
        # Evict oldest entry
        oldest_key = min(_cache, key=lambda k: _cache[k][0])
        del _cache[oldest_key]
    _cache[key] = (time.monotonic(), result)


# ── semaphore ─────────────────────────────────────────────────────────────────

_sem = asyncio.Semaphore(5)

# ── shared httpx client ──────────────────────────────────────────────────────

_http_client: Optional[httpx.AsyncClient] = None


def _get_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(timeout=httpx.Timeout(2.0, connect=2.0))
    return _http_client


async def close_client():
    """Call on app shutdown."""
    global _http_client
    if _http_client and not _http_client.is_closed:
        await _http_client.aclose()
        _http_client = None


# ── routing ──────────────────────────────────────────────────────────────────

def _redact_url(url: str) -> str:
    """Remove apiKey parameter from URL for logging."""
    import re
    return re.sub(r'apiKey=[^&]+', 'apiKey=REDACTED', str(url))


async def _call_geoapify_route(olat: float, olng: float, dlat: float, dlng: float) -> Optional[dict]:
    """Make the actual HTTP call. Returns parsed result or None on failure."""
    _reload_key()
    if not _API_KEY:
        return None

    params = {
        "waypoints": f"{olat},{olng}|{dlat},{dlng}",
        "mode": "drive",
        "apiKey": _API_KEY,
    }

    client = _get_client()
    last_exc = None

    for attempt in range(2):  # 1 initial + 1 retry on 5xx
        try:
            resp = await client.get(_ROUTING_URL, params=params)
            if resp.status_code >= 500:
                last_exc = Exception(f"HTTP {resp.status_code}")
                if attempt == 0:
                    continue  # retry once on 5xx
                break
            if resp.status_code != 200:
                logger.warning("Geoapify route %d: %s", resp.status_code,
                               _redact_url(str(resp.url)))
                return None
            data = resp.json()
            features = data.get("features", [])
            if not features:
                return None
            props = features[0].get("properties", {})
            dist_m = props.get("distance")
            time_s = props.get("time")
            if dist_m is None or time_s is None:
                return None
            return {
                "distanceKm": round(dist_m / 1000, 2),
                "etaMinutes": round(time_s / 60),
                "source": "geoapify",
            }
        except (httpx.TimeoutException, httpx.ConnectError, httpx.ReadTimeout) as exc:
            last_exc = exc
            if attempt == 0:
                continue
            break
        except Exception as exc:
            logger.error("Geoapify route error: %s", exc)
            last_exc = exc
            break

    if last_exc:
        logger.debug("Geoapify route failed: %s", last_exc)
    return None


async def route_eta(
    origin_lat: float, origin_lng: float,
    dest_lat: float, dest_lng: float,
) -> dict:
    """Get driving distance and ETA between two points.

    Returns {distanceKm: float, etaMinutes: int, source: "geoapify"|"estimate"}.
    Always returns a valid result, falling back to estimates on any failure.
    """
    h_km = haversine_km(origin_lat, origin_lng, dest_lat, dest_lng)
    fallback = estimate_eta(h_km)

    # Fast paths: no key, circuit open, budget spent
    _reload_key()
    if not _API_KEY or _breaker.is_open or not _budget.can_call():
        return fallback

    # Cache check
    ck = _cache_key(origin_lat, origin_lng, dest_lat, dest_lng)
    cached = _cache_get(ck)
    if cached is not None:
        return cached

    # Call Geoapify with semaphore
    async with _sem:
        result = await _call_geoapify_route(origin_lat, origin_lng, dest_lat, dest_lng)

    if result is not None:
        _breaker.record_success()
        _budget.record()
        _cache_put(ck, result)
        return result
    else:
        _breaker.record_failure()
        return fallback


async def batch_route_eta(pairs: list[tuple[float, float, float, float]]) -> list[dict]:
    """Call route_eta concurrently for multiple origin-destination pairs.

    Each element is (origin_lat, origin_lng, dest_lat, dest_lng).
    Concurrency is internally capped by the semaphore (5).
    """
    return await asyncio.gather(*(route_eta(*p) for p in pairs))


# ── testing helpers ──────────────────────────────────────────────────────────

def reset_internals():
    """Reset circuit breaker, budget, and cache for testing."""
    _breaker._failures = 0
    _breaker._opened_at = None
    _budget._count = 0
    _budget._day = None
    _budget._exhausted_logged = False
    _cache.clear()
