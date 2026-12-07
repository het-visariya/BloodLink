# BloodLink — Product Requirements Document

## Problem Statement
BloodLink is a production-bound web app connecting hospitals, blood banks, and verified donors across Maharashtra, India. Hospitals raise blood requests, the system ranks nearby banks by distance/stock/expiry, banks accept and reserve units (FEFO), and everyone sees live status updates. Four roles: Hospital, Blood Bank, Donor, Admin.

## Architecture
- **Frontend**: React 19 (CRA/craco), Tailwind CSS, Shadcn/UI, Leaflet maps
- **Backend**: FastAPI + Motor (async MongoDB), single `server.py`
- **Database**: MongoDB (local), deterministic seed from `data/banks_maharashtra.json`
- **Auth**: JWT (HS256, 24h TTL), bcrypt passwords, role-based access
- **Real-time**: WebSocket hub with role/user targeting

## User Personas
- Hospital staff (stressed, needs obvious primary actions)
- Blood bank staff (keeps stock current, accepts requests)
- Verified donor (phone hidden until they accept a request)
- Admin (verifies hospitals/banks, oversees network)

## Core Requirements

### Emergency Path (Prompt A)
- Critical requests auto-alert top 3 banks with sufficient stock
- Zero-stock Critical requests stay REQUESTED; background sweep escalates to donors after accept window expires
- Accept-window sweep runs every 10s via background asyncio task
- Donor escalation: filters by verified, opted-in, 90-day wait, compatible group, 10km radius
- Donor accept returns hospital contact info; duplicates blocked
- Bank accept uses atomic `_LOCKED_` status with FEFO reservation
- Full request lifecycle: REQUESTED → MATCHED_NOTIFIED → ACCEPTED_RESERVED → DISPATCHED → FULFILLED
- Privacy: hospitals never see donor phone/full name; donors don't see hospital identity before acceptance

### Data Foundation (Prompt B)
- 15 deterministic Maharashtra banks from `banks_maharashtra.json`
- Planted seed scenarios: nearest bank 0 O-, second bank expiring A+ units, far bank 12+ O- RC
- Demo accounts for all roles with realistic data
- Registration requires Maharashtra coordinates for hospital/bank
- Verification lifecycle: hospital/bank pending at registration, donor auto-approved
- Admin approve creates bank document and enables login; reject blocks login

### Production Hardening (Prompt C)
- Typed `settings.py` with startup validation and clear fatal messages
- Health endpoint: `/api/health` returns db status, version, environment
- Rate limiting: 10 login/min per IP+email, 5 registrations/hour per IP, with Retry-After
- Password policy: 8+ chars, letter + digit
- Bag validation: all-or-nothing, 100-unit limit, future date check, component shelf-life defaults
- Note PII checking on create/update (Aadhaar, phone, email, patient name patterns)
- Request-ID middleware with X-Request-ID response header
- Security headers: X-Content-Type-Options, Referrer-Policy
- Stale lock recovery (60s timeout)
- Global exception handler (no stack traces to client)
- Frontend: ErrorBoundary, manifest.json, optional deps in optionalDependencies
- Backend test suite: 36 pytest tests covering auth, roles, reservation, emergency, onboarding, validation, seed, ops
- Smoke test script: 14 checks against live API

## Implemented (as of 2026-12-06)

### Frontend
- Design system with CSS variables, Inter font, favicon
- Landing page (hero, trust strip, how-it-works, city strip, footer)
- Login with role chips, demo accounts, show/hide password
- Register with role-specific fields, map location picker
- Route guards for all role pages
- Hospital: request creation, match results, request tracking, status timeline
- Bank: dashboard, requests, bags/inventory, surplus suggestions
- Donor: home with nearby requests, accept flow, eligibility display
- Admin: overview, pending verifications, map, user management
- API client with abort timeout, GET retry, 401 session handling, WebSocket reconnect
- ErrorBoundary wrapping App router
- manifest.json linked from index.html
- Production build: 171.18 kB JS + 17.49 kB CSS (gzipped), 0 warnings

### Backend
- FastAPI with Motor, all CRUD endpoints for requests/bags/banks
- JWT auth with 24h TTL, bcrypt, role-based middleware
- Deterministic seed from 15 Maharashtra banks with planted scenarios
- Critical request auto-matching with bank stock filtering
- Background sweep: accept-window expiry + stale lock recovery
- Donor escalation with geographic filtering and eligibility checks
- Atomic bank accept with _LOCKED_ status and FEFO bag reservation
- Full request lifecycle with status history
- WebSocket hub for real-time updates
- Cron endpoints with bearer secret auth
- Registration with Maharashtra bounds validation, verification lifecycle
- Admin approval/rejection with bank document creation
- Input validation: PII notes, bag all-or-nothing, password policy
- Rate limiting: sliding window per IP+email
- Settings validation with clear startup errors
- Request-ID + security headers middleware
- Global exception handler
- Health endpoint with DB ping
- **Geoapify routing integration** (`services/geo.py`): real driving ETA for top 5 candidate banks, with circuit breaker (3 failures → 60s pause), in-memory cache (2000 entries, 6h TTL), daily budget cap, 2.5s overall timeout, estimate fallback
- **Geocoding script** (`scripts/geocode_banks.py`): offline batch geocoder for bank addresses, Geoapify-powered with cache, throttle, Maharashtra bounds validation

### Testing & Ops
- 46 pytest tests (36 API + 10 geo service, all passing, ~34s)
- 14-check smoke test script (passing locally + preview)
- CI=true yarn build succeeds with 0 warnings
- DEPLOY.md with configuration, deployment, reset instructions

## Backlog

### P0 (Next)
- Full Prompt A frontend wiring verification (CriticalBanner, live WebSocket subscriptions on bank/donor pages)
- Prompt B frontend: map pin in registration, demo account grouped login UI, surplus suggestion display
- Login rate limit test (currently skipped in full suite due to shared state)

### P1
- Restricted CORS in production (replace `*` with app domain)
- Optional Sentry DSN integration
- WebSocket verified-user checks, ping/timeout, connection cap
- Frontend console.log cleanup
- yarn.lock frozen install verification

### P2
- Concurrent bank accept race condition test (currently single-threaded in TestClient)
- Notification preferences for donors
- Request analytics dashboard for admin
- Mobile-responsive polish for all pages
