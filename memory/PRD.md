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

