"""Central configuration — reads env once, validates, exports typed values."""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")

# ---------- read ----------
ENVIRONMENT: str = os.environ.get("ENVIRONMENT", "production")
MONGO_URL: str = os.environ.get("MONGO_URL", "")
DB_NAME: str = os.environ.get("DB_NAME", "")
JWT_SECRET: str = os.environ.get("JWT_SECRET", "")
WEBHOOK_CRON_SECRET: str = os.environ.get("WEBHOOK_CRON_SECRET", "")
SEED_DEMO_DATA: bool = os.environ.get("SEED_DEMO_DATA", "false").lower() in ("1", "true", "yes")
CORS_ORIGINS_RAW: str = os.environ.get("CORS_ORIGINS", "")
CRITICAL_ACCEPT_WINDOW_SECONDS: int = int(os.environ.get("CRITICAL_ACCEPT_WINDOW_SECONDS", "600"))
SENTRY_DSN: str = os.environ.get("SENTRY_DSN", "")

# ---------- validate ----------
_TESTING = os.environ.get("TESTING", "").lower() in ("1", "true", "yes")

_missing: list[str] = []
if not MONGO_URL:
    _missing.append("MONGO_URL")
if not DB_NAME:
    _missing.append("DB_NAME")
if not JWT_SECRET:
    _missing.append("JWT_SECRET")
if not WEBHOOK_CRON_SECRET:
    _missing.append("WEBHOOK_CRON_SECRET")

if _missing and not _TESTING:
    print(
        f"FATAL: missing required environment variable(s): {', '.join(_missing)}. "
        "Set them in backend/.env or the deployment environment.",
        file=sys.stderr,
    )
    sys.exit(1)

if JWT_SECRET and not _TESTING and len(JWT_SECRET) < 32:
    print(
        "FATAL: JWT_SECRET must be at least 32 characters in non-test environments.",
        file=sys.stderr,
    )
    sys.exit(1)

# ---------- derived ----------
PARSED_CORS_ORIGINS: list[str] = [
    o.strip() for o in CORS_ORIGINS_RAW.split(",") if o.strip()
]
if not PARSED_CORS_ORIGINS and ENVIRONMENT == "development":
    PARSED_CORS_ORIGINS = ["http://localhost:3000"]

VERSION = "1.0.0"
