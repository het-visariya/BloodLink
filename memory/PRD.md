# BloodLink — Product Requirements

## Problem
Build the BloodLink frontend: a calm, trustworthy web app that connects hospitals,
blood banks and verified donors across Maharashtra, India. Hospitals raise blood
requests, the system ranks nearby banks, banks accept and reserve units, and
everyone sees live status. Four roles: Hospital, Blood bank, Donor, Admin.

## Scope of first delivery (frontend only)
- Shared design system: tokens, components (Button, Input, Select, ChipGroup,
  Stepper, Badge, Card, Modal, Toast, Skeleton, Empty / Error states)
- Domain components: BloodLinkLogo, FreshnessLabel, StatusTimeline, CountdownTimer,
  MapView (Leaflet + OSM), BloodGroupChips
- Layout: Navbar (public + role variants), Footer (lavender), PageContainer
- Pages: Landing (/), Login (/login), Register (/register), NotFound (/404),
  placeholder role homes (/hospital, /bank, /donor, /admin)
- Session + route guards: unauthenticated -> /login?from=…; wrong role -> own home
- Mock service layer: /services/api with localStorage persistence, ?fail=1 kill
  switch, event-emitter subscribeToRequest (swap for websocket later),
  resetDemoData() wired to footer link
- Seed data: 15 banks (5 cities x 3), 150+ bags, 6 requests in every status,
  one demo account per role, planted conditions (Mumbai nearest bank has 0 O-;
  one Mumbai bank has 4 units expiring in 2–4 days)

## Design tokens
All colors, radii, spacing & shadow live in /src/index.css as CSS variables and
are consumed via `var(--bl-*)`. No hex colors in components.

## User personas
- Hospital staff (often stressed, needs obvious primary actions)
- Blood bank staff (keeps stock current, accepts requests)
- Verified donor (phone stays hidden until they accept)
- Admin (verifies hospitals / banks, oversees network)

## Implemented (2026-12-06)
- Design tokens + Inter font + favicon
- Landing (hero, trust strip, how it works, built for everyone, city strip,
  footer with Reset demo data)
- Login with role chips, demo-account button, show/hide password,
  spec-matching error copy ("Email or password is incorrect.") also under ?fail=1
- Register with role-specific fields (hospital/bank go to a pending-verification
  state; donors are auto-signed in)
- Route guards for /hospital, /bank, /donor, /admin
- 404 page
- Mock API persisted to localStorage; ?fail=1 kill switch wired to all calls

## Backlog (deferred from the first delivery)
P0 / next phase
- Hospital: raise request flow (group / component / units / urgency / required-by),
  ranked banks list, live status page using StatusTimeline + CountdownTimer
- Blood bank: stock table, incoming requests, accept/decline/dispatch,
  surplus suggestions
- Donor: eligibility, nearby requests, accept donation
- Admin: overview tiles, pending verifications, map of banks

P1
- Live updates via the subscribeToRequest hook (swap to real WebSocket later)
- Donor privacy details (phone reveal on acceptance)

P2
- Replace native date input with a styled calendar on donor registration
- Switch MapView internals to Google Maps (same props)


## Implemented (2026-12-06, Part 3)
- Blood Bank: Dashboard (freshness label, 4 link-cards, incoming requests with accept, stock-by-group tiles, expiring-soon list), Requests (4 tabs with counts, accept-with-FEFO-preview modal and dispatch confirmation), Inventory (filters, 15-row pagination, native status dropdown, add-units modal with auto-calculated expiry per component), Surplus suggestions
- Donor: single-column home at 520px — eligibility card (90-day rule) with progress bar, availability switch (disabled when ineligible), nearby requests (NO hospital address/phone until accept), confirmation modal, donation history, profile card with masked phone
- Admin: Overview (summary cards + recent activity, city filter), Map (Leaflet with 2-tab side panel — Expiring soon and Active shortages, list↔pin highlight), Verification queue (approve/reject with reason textarea), Users table (search, role/city/status filters)
- Notifications: bell dropdown (max 10, unread dot, mark-all, 'View all') + /notifications page with pagination (20/page)
- Part 2 critical fixes rolled in: Critical auto-accept now sets assignedBankId; demo schedules resume on module load so refresh does not strand "Waiting"; tracking ?fail=1 shows retry + distinguishes load error from not-found

## Backlog (deferred)
P1
- Live subscriptions on bank screens so incoming/accepted cards update without refresh
- Persistent Critical banner under the navbar for bank + donor roles
- CSV import on inventory (currently placeholder wired into the Add modal)
- Admin "View bank" modal with stock summary
- A couple of smaller findings from the Part 2 test report: hide Best-match badge on 0-unit cards, make "Any status/urgency" selectable again, fix "1 units" plural

## Implemented (2026-12-06, Part 4 — real backend)
- /app/BACKEND_CONTRACT.md documents every endpoint, enum, index, status-transition rule and privacy rule
- /app/backend/server.py replaces the demo stub with a complete FastAPI + Motor backend: email+password auth with JWT, bcrypt hashing, role guards on every endpoint, WebSocket at /ws?token=, Mongo seed on first boot, 2dsphere + FEFO indexes
- Reservation is atomic via an optimistic status-lock + bulk update rollback path, so concurrent accepts return "Another bank already accepted this request." exactly as the frontend expects
- Critical create auto-alerts the top 3 banks, pushes `bank.incoming_request`, and simulates nothing further — real banks do the work from here
- .emergent/crons.yml schedules bag-expiry, accept-window and donor-eligibility sweeps every 15 min (daily for eligibility); each endpoint validates `WEBHOOK_CRON_SECRET` and returns 2xx immediately
- The mock service is gone; frontend/src/services/api/index.js is now a thin HTTP + WebSocket client with the same function names, so every page keeps working unchanged
