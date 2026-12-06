# BloodLink backend contract

Phase 1 cutover. Every screen the hospital/bank/donor/admin uses now reads
from this backend. The browser mock in `frontend/src/services/api/index.js`
is replaced by HTTP + WebSocket calls to the endpoints below.

Base URL: `${REACT_APP_BACKEND_URL}/api`.

## 1. Auth

- Auth is **email + password + JWT** for Phase 1. Google / Clerk is called
  out as Phase 1.5 — the current schema already carries `authProvider` and
  can slot Clerk in without touching the role layer.
- Password hashes are bcrypt (12 rounds). Argon2 is swapped in later.
- Every mutating endpoint requires `Authorization: Bearer <jwt>`.
- Every endpoint is **role-guarded**. A hospital cannot call bank routes,
  banks cannot read donor profiles, donors never see hospital identifiers
  of requests they have not accepted. Role is read from the JWT.

## 2. Data model (MongoDB, `bloodlink` database)

Fields marked `*` are required. Everything else may be null.

```
users:          { id*, email*, passwordHash*, role* (hospital|bank|donor|admin),
                  name*, city, address, contactPhone, phone (donor),
                  bloodGroup (donor), lastDonationOn (donor), availableForAlerts,
                  licenseNumber (bank), bankId (bank), hospitalLoc (donor/hospital GeoJSON point),
                  verified*, authProvider ("password"|"google"), createdAt* }
banks:          { id*, name*, type* (Govt|Private|Charitable), city*, address*,
                  loc* (GeoJSON Point), contactPhone, lastStockUpdateAt* }
hospitals:      { id*, userId*, name*, city*, address, loc (GeoJSON Point), contactPhone }
bags:           { id*, bankId*, bloodGroup*, component*, status* (AVAILABLE|RESERVED|DISPATCHED|EXPIRED),
                  collectedOn*, expiresOn*, reservedForRequestId }
requests:       { id*, hospitalId*, bloodGroup*, component*, units*, urgency*, status*,
                  requiredBy, note, deliveryAddress, createdAt*, acceptDeadline,
                  assignedBankId, alertedBankIds [], reservedBagIds [],
                  escalatedToDonors*, statusHistory* [{status, at, by}] }
notifications:  { id*, userId*, at*, text*, kind, read*, data }
events:         { id*, at*, actor, action*, subjectType, subjectId, payload } (audit)
pending_verifications: { id*, userId*, role*, name*, city, submittedAt* }
```

Enums match the frontend exactly:
`BLOOD_GROUPS = A+, A-, B+, B-, AB+, AB-, O+, O-`,
`COMPONENTS = RED_CELLS, PLATELETS, PLASMA, WHOLE_BLOOD`,
`URGENCY = Critical, Urgent, Standard`,
`REQUEST_STATUS = REQUESTED, MATCHED_NOTIFIED, ACCEPTED_RESERVED, DISPATCHED, FULFILLED, CANCELLED`,
`BAG_STATUS = AVAILABLE, RESERVED, DISPATCHED, EXPIRED`.

**Derived, never stored:** "Healthy/Low/Shortage" (unit thresholds 6/3),
"Expiring soon" (status AVAILABLE and expires within 5 days), freshness
label color (teal <15min, amber <60min, rose otherwise).

## 3. Indexes

- `banks.loc` — 2dsphere (`banks within N km` queries)
- `users.hospitalLoc` — 2dsphere (donor-escalation geo query)
- `bags` — compound `(bankId, bloodGroup, component, status, expiresOn)`
  so reservation picks earliest-expiry fast
- `requests` — compound `(hospitalId, status, createdAt_desc)` and
  `(assignedBankId, status)`
- `bags.expiresOn` — single index for the expiry sweep cron
- `users.email` — unique

## 4. HTTP API (one row per `services/api` function)

| Function | Method / path | Role | Returns |
|---|---|---|---|
| `login` | POST `/api/auth/login` | public | `{ user, token }` |
| `register` | POST `/api/auth/register` | public (not admin) | `{ user, token? }` — token only if auto-verified (donor) |
| `logout` | POST `/api/auth/logout` | any | `{ ok: true }` |
| `getCurrentUser` | GET `/api/auth/me` | any | `user` |
| `getCities` | GET `/api/meta/cities` | any | `string[]` |
| `createRequest` | POST `/api/requests` | hospital | `request` |
| `getMatches` | GET `/api/requests/:id/matches?radiusKm&sortBy` | hospital | `Match[]` |
| `sendRequestToBank` | POST `/api/requests/:id/send-to-bank` | hospital | `request` |
| `getRequest` | GET `/api/requests/:id` | hospital/bank | `request` |
| `listRequests` | GET `/api/requests?hospitalId&bankId&status` | any | `request[]` |
| `cancelRequest` | POST `/api/requests/:id/cancel` | hospital | `request` |
| `updateRequest` | PATCH `/api/requests/:id` | hospital | `request` |
| `getHospitalStats` | GET `/api/hospitals/:id/stats` | hospital | `{active, fulfilledThisMonth, avgAcceptMin}` |
| `getBankSummary` | GET `/api/banks/:id/summary` | any logged in | `{bank, stock}` |
| `listBags` | GET `/api/banks/:id/bags` | bank | `bag[]` |
| `addBags` | POST `/api/banks/:id/bags` | bank | `bag[]` |
| `updateBagStatus` | PATCH `/api/bags/:id/status` | bank | `bag` |
| `getBankStats` | GET `/api/banks/:id/stats` | bank | `{available, reserved, expiringSoon, incoming, expiringList}` |
| `listBankRequests` | GET `/api/banks/:id/requests?tab` | bank | `request[]` |
| `bankAcceptRequest` | POST `/api/requests/:id/accept` | bank | `{request, bagIds}` **ATOMIC** |
| `bankDispatchRequest` | POST `/api/requests/:id/dispatch` | bank | `request` **ATOMIC** |
| `declineRequest` | POST `/api/requests/:id/decline` | bank | `{ok}` |
| `getSurplusSuggestions` | GET `/api/banks/:id/surplus` | bank | `Surplus[]` |
| `getDonorProfile` | GET `/api/donors/:id` | donor (self) / admin | `donor` |
| `getDonorEligibility` | GET `/api/donors/:id/eligibility` | donor (self) | `{eligible, eligibleOn, daysRemaining, waitDays}` |
| `listNearbyRequests` | GET `/api/donors/:id/nearby` | donor (self) | `request[]` (hospital identifiers redacted until accept) |
| `listDonorHistory` | GET `/api/donors/:id/history` | donor (self) / admin | `Donation[]` |
| `acceptDonation` | POST `/api/donors/:id/accept/:requestId` | donor (self) | `{hospital: {name, address, phone}}` |
| `getAdminOverviewV2` | GET `/api/admin/overview?city` | admin | `{banks, hospitals, activeRequests, expiringSoon, recentActivity}` |
| `getMapPins` | GET `/api/admin/map` | admin | `Pin[]` |
| `listPendingVerifications` | GET `/api/admin/verifications` | admin | `Pending[]` |
| `approveUser` | POST `/api/admin/verifications/:id/approve` | admin | `{ok}` |
| `rejectUser` | POST `/api/admin/verifications/:id/reject` | admin | `{ok}` |
| `listAdminUsers` | GET `/api/admin/users?role&city&status` | admin | `user[]` |
| `listNotifications` | GET `/api/notifications` | any | `notification[]` |
| `markAllNotificationsRead` | POST `/api/notifications/read-all` | any | `{ok}` |
| `resetDemoData` | POST `/api/admin/reset-demo-data` | admin (also public in demo) | `{ok}` |

Error copy matches the frontend verbatim:
- `401` login: `"Email or password is incorrect."`
- `409` on second accept: `"Another bank already accepted this request."`
- `409` on insufficient stock: `"Not enough units available."`
- `409` on edit after REQUESTED: `"This request can no longer be edited."`

## 5. Allowed status transitions (table)

| From | To | Who | Side effects |
|---|---|---|---|
| REQUESTED | MATCHED_NOTIFIED | system (on Critical create) / hospital (`sendRequestToBank`) | set `alertedBankIds` / `assignedBankId`; emit `bank.incoming_request` |
| REQUESTED, MATCHED_NOTIFIED | ACCEPTED_RESERVED | bank | FEFO reserve `request.units` bags (see §6); emit `request.status_changed`, `bank.stock_changed` |
| MATCHED_NOTIFIED | REQUESTED | system (on Critical window expiry if `!escalatedToDonors`) | set `escalatedToDonors=true`; emit `request.escalated_to_donors`; insert donor `notifications` |
| ACCEPTED_RESERVED | DISPATCHED | bank | reserved bags → DISPATCHED |
| DISPATCHED | FULFILLED | hospital / simulator | — |
| REQUESTED, MATCHED_NOTIFIED, ACCEPTED_RESERVED | CANCELLED | hospital | release reserved bags → AVAILABLE |
| DISPATCHED, FULFILLED | — | — (CANCELLED blocked) | returns 409 `"This request can no longer be edited."` |

Anything not listed is rejected with 409.

## 6. Reservation rule (atomic)

`bankAcceptRequest` runs inside a MongoDB transaction:
1. `findOneAndUpdate` on the request filtering `status ∈ {REQUESTED, MATCHED_NOTIFIED}`; if no match → `409 "Another bank already accepted this request."`
2. Pick the earliest-expiry `request.units` bags matching `bankId + bloodGroup + component + status=AVAILABLE`.
3. If fewer than `request.units` → abort, return `409 "Not enough units available."`
4. Bulk `updateMany` on those bag ids filtered by `status=AVAILABLE` → `status=RESERVED, reservedForRequestId=request.id`.
5. If the modifiedCount < units → abort (race), return `409 "Not enough units available."`
6. Update request: `status=ACCEPTED_RESERVED, assignedBankId, reservedBagIds, statusHistory`.
7. Commit. Emit `request.status_changed` + `bank.stock_changed`.

If the deployed MongoDB does not expose transactions, the server falls back
to an optimistic lock on `request.status` and every targeted bag's
`status` field; rollback steps the same way.

## 7. Matching rule

- **Critical**: banks within 10 km with ≥ 1 unit of exact group + component, ranked by ETA (`distanceKm * 2.2 min`). Top 3 alerted (`alertedBankIds`), status advances to `MATCHED_NOTIFIED`. No compatible alternatives on Critical — exact only.
- **Urgent / Standard**: `score = (1 / (distanceKm + 1)) * 2 + min(unitsAvailable / unitsRequested, 2) + expiringBonus(0.5)` descending. Exact matches first. Compatible alternatives (`RED_CELL_COMPATIBILITY`) only when *every* nearby bank has zero exact-group units; each alt carries the `isCompatibleAlternative=true` flag and `"Needs clinical verification before use."` note. Alts never rank above exact matches.

## 8. WebSocket

`wss://${host}/ws?token=<jwt>`. The server identifies the user, joins their
role channel and their personal channel. Event frames:

```json
{ "event": "request.status_changed", "data": { "request": { ... } } }
```

Events: `request.created`, `request.status_changed`, `request.cancelled`,
`request.escalated_to_donors`, `bank.incoming_request`, `bank.stock_changed`,
`notification.new`. Each frame includes the full updated resource so the
client renders without a round-trip.

## 9. Background jobs (`.emergent/crons.yml`)

- `bag-expiry-sweep` — every 15 min: `bags.status=AVAILABLE AND expiresOn < now()` → `status=EXPIRED`; emit `bank.stock_changed` per affected bank.
- `accept-window-sweep` — every 15 min (every min in preview via a secondary check): Critical requests where `status=MATCHED_NOTIFIED AND acceptDeadline < now() AND !escalatedToDonors` → set `escalatedToDonors=true`, find donors within 10 km opted-in, insert notifications, emit event.
- `donor-eligibility-tick` — daily at 02:00 UTC: recompute donor eligibility (last donation + 90 days).

All cron endpoints:
```python
# Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
```
validate `Authorization: Bearer $WEBHOOK_CRON_SECRET` in constant time, return 2xx immediately, and hand the real work to a background task. In-process asyncio timers fire the Critical window inside a server lifetime; the cron sweep is the source of truth on restart.

## 10. Privacy

- Donor `phone` and `name` are stripped from any payload a hospital reads before the donor accepts. After accept, the hospital sees them only in the accepted-donation response.
- Hospital identifiers (`hospitalId`) are hidden from donors in `listNearbyRequests`; a public `hospitalArea` string (city + locality) is returned instead. On accept, the donor receives the hospital name + address.
- The `note` field is capped at 200 chars server-side; obvious PII patterns (NNNNN digit sequences, patient ID-like strings) are flagged in `events` for admin review but not blocked.
- Passwords are bcrypt-hashed (never logged, never returned).

## 11. Seed

On first boot with an empty `banks` collection, the backend runs the same
seed as the old mock: 5 cities × 3 banks, ~150 bags, 4 demo users, 6
requests in every status, and the two planted scenarios:
- nearest Mumbai bank has zero O-
- one Mumbai bank has 4 units expiring in 2–4 days

`POST /api/admin/reset-demo-data` wipes and reseeds. It is role-gated to
admin but remains enabled in production (user-approved for a demo-friendly
deployment).

## 12. Known gaps / Phase 1.5

- **Google / Clerk sign-in** — the `authProvider` field is already in
  `users`; swap in a `/api/auth/clerk/callback` route when ready.
- `getBankSummary` phone number is now stored (`banks.contactPhone`); the
  old placeholder is gone.
- `distanceKm` is now a real `$geoNear` haversine, no longer fabricated.
- Rate limiting, audit-log viewer, CSV import, Resend email channel,
  stricter PII filter — Phase 2.

## 13. Cutover

Old `services/api/index.js` is replaced by a thin HTTP client exposing
the exact same function names and shapes. localStorage keys from the old
mock are cleared on module load so demo state cannot collide.
