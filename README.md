# 🩸 BloodLink — Intelligent Real-Time Blood Bank Coordination Network

> **Tagline:** *Every Drop Matters. Every Second Counts.*  
> Built by **Team 3 Musketeers** at **Builders' Sprint 2026**

[![Tech Stack](https://img.shields.io/badge/Stack-MERN%20%2B%20Socket.IO-blue.svg)](#tech-stack)
[![Architecture](https://img.shields.io/badge/Architecture-Event--Driven%20Modular%20Monolith-brightgreen.svg)](#system-architecture)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](#license)

---

## 📌 Problem Statement

In critical medical emergencies, hospitals frequently face urgent blood shortages while nearby blood banks hold underutilized units that risk expiring unused. Existing directories rely on manual stock updates, passive lookup tables, or unverified donor phone lists—leading to:
- **Stale inventory counts** and wasted emergency minutes calling multiple centres.
- **Double-booking / race conditions** when multiple hospitals claim the same scarce units.
- **Avoidable blood wastage** due to lack of expiry-first rotation.

**BloodLink** solves this by transforming fragmented blood bank coordination into a **centralized, real-time supply coordination ecosystem** connecting **Hospitals, Blood Banks, Verified Donors, and Admins**.

---

## ✨ Core Features

1. **FEFO-Powered Smart Matching & Compatibility Engine**
   - Ranks nearby blood banks using a weighted score of **ETA (Google Maps / Routes API) + Available Component Stock + Expiry Urgency (First-Expired, First-Out)**.
   - Automatically surfaces medically compatible ABO/Rh substitutes (e.g., `O-` PRBCs) flagged for clinical cross-match verification when exact groups are out of stock.

2. **Atomic Real-Time Inventory with Reservation Locking**
   - Tracks blood bags across four explicit states: `Available` → `Reserved` → `Dispatched` → `Expiring Soon`.
   - Uses MongoDB atomic `findOneAndUpdate()` locks with a 10-minute hold lease so two hospitals can never claim the same unit simultaneously.

3. **Tiered Emergency Priority & Automated Donor Fallback**
   - Hospitals tag requests as **Critical**, **Urgent**, or **Standard**.
   - If no nearby blood bank can fulfill a critical request within the SLA window (or stock is zero), the system automatically escalates to **Verified Eligible Donors** within a 10 km radius—respecting post-donation cooldowns and masking phone numbers until acceptance.

4. **End-to-End Live Request State Machine**
   - Real-time status tracking (`Requested` → `Matched` → `Reserved` → `Dispatched` → `Fulfilled`) synced via **Scoped Socket.IO Rooms** without page refreshes.

5. **Unified Supply-Demand Map & Expiry Radar**
   - Interactive map displaying color-coded blood bank pins (Healthy Stock, Expiring Soon ≤ 5 Days, Critical Shortage) alongside an active deficit panel.

---

## 🏗️ System Architecture

BloodLink is built as an **Event-Driven Modular Monolith** with CQRS-lite separation:
- **Client & Edge Layer:** Responsive React.js + Tailwind CSS role-based dashboards protected by JWT Auth, RBAC, Rate Limiting, and Idempotency-Key deduplication.
- **Matching & Routing Pipeline:** Clinical Compatibility Normalizer → MongoDB `2dsphere` `$geoNear` pre-filter → ETA Engine with Circuit Breaker fallback → FEFO Weighted Scoring.
- **Transactional Write Core:** Atomic reservation locking, strict request state machine, and an append-only immutable audit ledger.
- **Async Event Bus & Workers:** Internal pub/sub dispatcher triggering scoped Socket.IO notifications, 90s auto-escalation timers, and `node-cron` expiry/lease cleanup jobs.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React.js, Tailwind CSS, Socket.IO Client |
| **Backend** | Node.js, Express.js, Socket.IO, `node-cron` |
| **Database** | MongoDB Atlas (`2dsphere` Geospatial & Compound Indexes) |
| **Maps & Routing** | Google Maps JavaScript API, Geocoding API, Routes API *(or Geoapify)* |
| **Auth & Security** | JSON Web Tokens (JWT), Role-Based Access Control (RBAC) |

---

## 🚀 Getting Started

### Prerequisites
- Node.js `v18+`
- MongoDB Atlas account (M0 Free Tier supported)
- Google Maps API Key *(or Geoapify / TomTom key)*

### 1. Clone the Repository
```bash
git clone https://github.com/<your-username>/bloodlink.git
cd bloodlink
```

### 2. Configure Environment Variables
Create a `.env` file in the backend root directory:
```env
PORT=5000
MONGODB_URI=mongodb+srv://<username>:<password>@bloodlinkcluster.xxxxx.mongodb.net/bloodlink?retryWrites=true&w=majority
JWT_SECRET=<your_64_byte_hex_secret>

# Maps Provider
GOOGLE_MAPS_API_KEY=<your_google_maps_api_key>

# Optional Alerts
BREVO_API_KEY=<your_brevo_key>
FIREBASE_VAPID_KEY=<your_fcm_vapid_key>
```

### 3. Install Dependencies & Seed Data
```bash
# Install backend dependencies
cd server
npm install

# (Optional) Seed sample blood banks & inventory
npm run seed

# Install frontend dependencies
cd ../client
npm install
```

### 4. Run Locally
```bash
# Start Backend (from /server)
npm run dev

# Start Frontend (from /client)
npm start
```

---

## 👥 Team — 3 Musketeers

| Name | Role | Institute |
| :--- | :--- | :--- |
| **Het Visariya** | Team Lead | DBIT |
| **Sujal More** | Developer | KGCE |
| **Sumit Chavan** | Developer | Watumull |

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.
