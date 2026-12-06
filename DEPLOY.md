# BloodLink — Deployment Guide

## Environment Variables

| Variable | Required | Secret | Example | Notes |
|---|---|---|---|---|
| `MONGO_URL` | Yes | Yes | `mongodb+srv://user:pw@cluster/bloodlink` | Connection string |
| `DB_NAME` | Yes | No | `bloodlink` | Database name |
| `JWT_SECRET` | Yes | Yes | *(random 64+ chars)* | Min 32 chars in production |
| `WEBHOOK_CRON_SECRET` | Yes | Yes | *(random 32+ chars)* | Shared with cron scheduler |
| `SEED_DEMO_DATA` | No | No | `true` | Set `true` for demo deployments |
| `CORS_ORIGINS` | No | No | `https://app.example.com` | Comma-separated origins |
| `ENVIRONMENT` | No | No | `production` | `development` or `production` |
| `CRITICAL_ACCEPT_WINDOW_SECONDS` | No | No | `600` | Seconds before escalating to donors |
| `SENTRY_DSN` | No | No | `https://…@sentry.io/…` | Optional error tracking |

Frontend: `REACT_APP_BACKEND_URL` — set by the platform.

## Deployment Steps

1. Set all required environment variables above.
2. `pip install -r backend/requirements.txt`
3. `cd frontend && yarn install --frozen-lockfile && CI=true yarn build`
4. The backend binds to `0.0.0.0:8001`; the frontend dev-server is `0.0.0.0:3000`.
5. Start services via supervisor (Emergent handles this automatically).
6. Verify: `GET /api/health` returns `{"status":"ok"}`.

## Demo Mode (`SEED_DEMO_DATA=true`)

- On first start (or after a reset) the server creates demo accounts and data.
- Demo accounts: `hospital@demo.bloodlink`, `bank@demo.bloodlink`, etc. (password `demo1234`).
- **Admin reset**: `POST /api/admin/reset-demo-data` (admin token required) wipes and re-seeds.
- Turn `SEED_DEMO_DATA` **off** in production once real admins exist.

## Scheduled Cron Endpoints

The platform calls these with `Authorization: Bearer {WEBHOOK_CRON_SECRET}`.
Set a **15-minute** interval (minimum) on the platform; they are a safety net.

| Endpoint | Purpose |
|---|---|
| `POST /api/cron/bag-expiry-sweep` | Mark expired bags |
| `POST /api/cron/accept-window-sweep` | Escalate unanswered Critical requests |
| `POST /api/cron/donor-eligibility-tick` | Reserved for future use |

The **primary escalation mechanism** is a 10-second in-process asyncio loop
that checks accept windows continuously. The crons are only a safety net.

## Known Limits

- WebSocket state is in one process — run a **single worker**.
- In-memory rate limiting is per-process.
- The background sweep loop runs inside the application process.

## Rollback

- Redeploy the previous image (Emergent keeps previous builds).
- If the database schema changed, check the seed section in `server.py` for new field defaults.
