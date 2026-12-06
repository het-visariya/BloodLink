# BloodLink backend plan

A real FastAPI + MongoDB backend behind the existing BloodLink frontend, replacing the in-browser mock so hospitals, blood banks, donors and admins across Maharashtra coordinate live.

## Who it's for
- **Hospitals** raising blood requests under time pressure
- **Blood banks** keeping stock current and accepting requests
- **Verified donors** eligible to help on short notice
- **Admins** who verify hospitals and banks and watch the network

## Core features and experience
- Google sign-in or email + password sign-in; donors and admins join from either
- Hospitals raise a request and immediately see the nearest banks ranked by **real distance** plus stock plus expiry; a Critical request auto-alerts the top three banks and starts a ten-minute countdown
- Blood banks see incoming requests, accept them with the earliest-expiry bags reserved, and mark them dispatched; their numbers stay in sync across dashboard, inventory and stock tiles
- Donors who opt in see **in-app** alerts when a Critical request is near them and no bank accepted in time; their phone number stays hidden until the hospital receives their confirmation
- Admins approve new hospitals and banks, see the live supply and demand map, and reach a reset button that wipes the demo data (available in production too)
- Every number on screen comes from the server — no more localStorage simulation

## User flow
1. A visitor signs up as hospital, bank or donor; admins are created by seed only
2. New hospital and bank accounts land in a pending queue until an admin approves them
3. A hospital raises a request; the server ranks nearby banks, alerts them live over WebSocket, and the hospital watches the status change in real time
4. A bank accepts; the server locks the exact bags (earliest expiry first); only the first accepter wins a tie
5. A Critical request that no bank accepts in ten minutes escalates to eligible donors within ten kilometres
6. The request moves through Accepted → Dispatched → Fulfilled; both sides see every step live

## UI/UX feel
Unchanged from the existing frontend — calm, trustworthy, no new screens. Only the data source behind every page changes.

## Implementation phases

### Phase 1 — MVP (built now)
Deliverable: a `BACKEND_CONTRACT.md` file at the project root documenting every section below, plus the backend that implements it. The frontend's `services/api` is rewired to call these endpoints; the mock in-browser layer is removed.

**1. Data model.** Collections — `users`, `banks`, `hospitals`, `donors`, `bags`, `requests`, `notifications`, `events`. Every field is typed, required-or-not, and uses the exact enums already in the frontend (`BLOOD_GROUPS`, `COMPONENTS`, `URGENCY`, `REQUEST_STATUS`, `BAG_STATUS`). The badges "Expiring soon", "Healthy / Low / Shortage" and the five-day expiry classification stay **derived**, never stored.

**2. Indexes.** Geospatial 2dsphere index on bank and donor coordinates for "banks within N km"; compound on `bags(bankId, bloodGroup, component, status, expiresOn)` so reservation picks earliest-expiry fast; compound on `requests(hospitalId, status, createdAt)` and `requests(assignedBankId, status)` for the dashboard and bank queues.

**3. API list.** One row per existing `services/api` function, with HTTP verb, path, the role allowed to call it, request and response shape, every error message **matching what the frontend already shows** ("Email or password is incorrect.", "Another bank already accepted this request.", "Not enough units available.", "This request can no longer be edited."). Atomic endpoints flagged explicitly: `bankAcceptRequest`, `cancelRequest`, `bankDispatchRequest`, `addBags`, `updateBagStatus`.

**4. Status rules.** A table of every allowed transition on a request — `REQUESTED → MATCHED_NOTIFIED → ACCEPTED_RESERVED → DISPATCHED → FULFILLED`, plus `→ CANCELLED` (hospital only, blocked once Dispatched or Fulfilled), plus `escalatedToDonors = true` on Critical window expiry. Every transition lists who may trigger it and what happens to bags and counts. Anything not listed is rejected with `409`.

**5. Reservation rule.** Earliest-expiry-first (FEFO) from the accepting bank's available bags matching group and component. Concurrent accepts are resolved by a Mongo transaction that conditions on `request.status === MATCHED_NOTIFIED` and on each target bag still being `AVAILABLE`; the losing caller receives "Another bank already accepted this request." and sees the card disappear. On any failure the bags revert to `AVAILABLE` and the request stays on its previous status.

**6. Matching rule.** Critical: among banks within ten kilometres that have enough units of the exact group and component, rank by ETA ascending; the top three are alerted. Urgent and Standard: rank by a score combining distance (inverse), units available (ratio of requested), and expiry urgency (bonus for bags expiring within five days), exact matches above alternatives. Compatible alternative cards are listed only when the exact group is unavailable **across all** nearby banks; each carries the "Needs clinical verification before use." badge and is never ranked as an exact match.

**7. Live events over WebSocket** (per-user channel, replaces `subscribeToRequest`): `request.created`, `request.status_changed`, `request.cancelled`, `request.escalated_to_donors`, `bank.incoming_request`, `bank.stock_changed`, `notification.new`. Each event carries the full updated resource so the client can rerender without a round-trip.

**8. Background jobs** via `.emergent/crons.yml` (max 5 crons, 15-minute minimum cadence in production):
   - `bag-expiry-sweep` — hourly in preview, every 15 minutes in production: marks expired bags, emits `bank.stock_changed`
   - `accept-window-sweep` — every minute in preview, every 15 minutes in production: finds Critical requests past their `acceptDeadline` still waiting, sets `escalatedToDonors = true`, finds eligible donors within 10 km, writes `notifications` for each, emits `request.escalated_to_donors`
   - `donor-eligibility-tick` — daily: recomputes donor "eligible on" dates
   
   Every cron endpoint validates the `WEBHOOK_CRON_SECRET` bearer and returns 2xx immediately before doing any work. In-process asyncio timers handle the Critical countdown precisely between cron ticks within a single server lifetime; the cron sweep is the source of truth on restart so no request is stranded.

**9. Security and privacy.**
   - Sign-in is **both** Google (Emergent-managed Clerk) and email + password. The app's `users` collection joins Clerk user IDs to role, city, bankId, bloodGroup.
   - Role check on every endpoint, enforced in a FastAPI dependency; hospitals cannot read bank inventory, banks cannot read donor profiles, donors cannot read hospital identifiers of requests they haven't accepted.
   - Donor phone and name are hidden from the hospital until the donor confirms; returned as `null` and replaced by a masked value in the API payload for every pre-acceptance read.
   - No patient names, IDs or medical records are stored — the `note` field is capped at 200 characters and flagged for review if it matches obvious PII patterns.
   - Passwords (for the email path) are stored as Argon2 hashes.

**10. Seed plan.** On first boot the backend seeds 5 cities × 3 banks, 150+ bags with realistic expiry spread, demo accounts for hospital, bank, donor and admin, and the two planted scenarios the frontend relies on — nearest Mumbai bank has zero O-, one Mumbai bank has 4 units expiring in 2–4 days. A `/api/admin/reset-demo-data` endpoint re-runs the seed; it stays enabled in production (user chose this) and is role-gated to admin.

**11. Gaps.** The contract will list any remaining mismatch between the mock and the real backend — for example, the current mock's `distanceKm` values are fabricated per bank and must be replaced by a real geo-query; the current `getBankSummary` phone number is a placeholder and needs a real `contactPhone` field on banks.

### Phase 2 — Production hardening
Rate limiting per IP and per user on raise-request and accept; audit log endpoint exposing the `events` collection for admins; CSV import on the bank inventory page; donor email delivery (Emergent-managed Resend) as an opt-in second channel; stricter PII filter on patient notes.

### Phase 3 — Growth
Push notifications via the platform's web-push for banks and donors; analytics endpoints for admin trend charts (request volume by city, median time to accept, wastage rate); multi-admin support with per-city scoping; exportable monthly reports.

## Assumptions
- Backend stack is FastAPI with Motor (async MongoDB), matching the project template.
- Reservation atomicity uses a MongoDB transaction on a replica set; if the preview environment doesn't expose one, an application-level optimistic lock on `request.status` and each `bag._id` is the fallback.
- WebSocket authentication reuses the signed-in session; no separate token is minted.
- Distance is computed with MongoDB's `$geoNear` (Haversine), not a routing service — ETA is a simple function of distance (about 2.2 min per km).
- The ten-kilometre donor-escalation radius matches the frontend copy and is a server constant; same for the ten-minute Critical accept window.
- Admin accounts are created only by seed; the register endpoint rejects `role = admin`.
- Demo accounts and demo data stay in place in production because the user chose the reset endpoint to remain publicly accessible — so this is a demo-friendly deployment, not a locked-down one.
- The frontend's current localStorage state is ignored at cutover; everything comes from the backend after the switch.
