/**
 * BloodLink mock data layer.
 *
 * All screens talk to THIS module only. Replace the function bodies with real
 * HTTP calls later without touching any screen.
 *
 *  - Every function waits 300–700ms to mimic a network.
 *  - If the URL contains ?fail=1 every call throws so error states are visible.
 *  - State persists in localStorage. resetDemoData() wipes and reseeds it.
 *  - subscribeToRequest(id, cb) returns an unsubscribe fn (swap for websocket later).
 */

import {
  BLOOD_GROUPS,
  CITIES,
  COMPONENTS,
  DEMO_ACCOUNTS,
  REQUEST_STATUS,
  BAG_STATUS,
  ROLES,
  URGENCY,
  CRITICAL_ACCEPT_WINDOW_SECONDS,
  isExpiringSoon,
} from "@/lib/constants";

const STORAGE_KEY = "bloodlink.demoState.v2";
const USER_KEY = "bloodlink.currentUser.v1";

// ---------- helpers ----------

// Blood-group compatibility for red cells (recipient -> acceptable donor groups).
// Used to surface a Compatible-alternative card when the exact group is out.
// Ordered: safest alternatives first.
const RED_CELL_COMPATIBILITY = {
  "A+": ["A-", "O+", "O-"],
  "A-": ["O-"],
  "B+": ["B-", "O+", "O-"],
  "B-": ["O-"],
  "AB+": ["AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
  "AB-": ["A-", "B-", "O-"],
  "O+": ["O-"],
  "O-": [],
};

function delay(min = 300, max = 700) {
  const ms = Math.round(min + Math.random() * (max - min));
  return new Promise((res) => setTimeout(res, ms));
}

function shouldFail() {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("fail") === "1";
}

function uid(prefix = "id") {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function nowISO() {
  return new Date().toISOString();
}

function addDays(base, days) {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function addMinutes(base, mins) {
  const d = new Date(base);
  d.setMinutes(d.getMinutes() + mins);
  return d.toISOString();
}

// ---------- seed ----------

function seed() {
  const banks = [];
  const bagsOut = [];
  const bankNamesByCity = {
    Mumbai: [
      "City Central Blood Bank",
      "Seaview Community Blood Bank",
      "Marine Lines Hospital Blood Bank",
    ],
    Pune: [
      "Deccan Blood Services",
      "Kothrud Charitable Blood Bank",
      "Shivajinagar Govt. Blood Centre",
    ],
    Nagpur: [
      "Orange City Blood Bank",
      "Maharajbagh Hospital Blood Bank",
      "Dharampeth Charitable Blood Centre",
    ],
    Nashik: [
      "Gangapur Blood Services",
      "Panchvati Govt. Blood Bank",
      "Nashik Road Community Blood Bank",
    ],
    "Chhatrapati Sambhajinagar": [
      "Deogiri Blood Bank",
      "Garkheda Govt. Blood Centre",
      "Jalna Road Charitable Blood Bank",
    ],
  };

  // Rough lat/lng seeds per city so the map looks plausible
  const cityCenters = {
    Mumbai: { lat: 19.076, lng: 72.8777 },
    Pune: { lat: 18.5204, lng: 73.8567 },
    Nagpur: { lat: 21.1458, lng: 79.0882 },
    Nashik: { lat: 19.9975, lng: 73.7898 },
    "Chhatrapati Sambhajinagar": { lat: 19.8762, lng: 75.3433 },
  };

  CITIES.forEach((city) => {
    const names = bankNamesByCity[city];
    const types = ["Govt", "Private", "Charitable"];
    names.forEach((name, i) => {
      const center = cityCenters[city];
      banks.push({
        id: uid("bank"),
        name,
        type: types[i % types.length],
        city,
        address: `${["12A Main Road", "Plot 42, Ring Road", "Near City Hospital"][i % 3]}, ${city}`,
        lat: center.lat + (Math.random() - 0.5) * 0.08,
        lng: center.lng + (Math.random() - 0.5) * 0.08,
        lastStockUpdateAt: addMinutes(nowISO(), -Math.floor(Math.random() * 90)),
      });
    });
  });

  // Plant: Mumbai bank nearest to demo hospital has zero O- units; one Mumbai bank has 4 units expiring in 2–4 days.
  const mumbaiBanks = banks.filter((b) => b.city === "Mumbai");
  const nearestMumbaiBank = mumbaiBanks[0]; // treat first as "nearest" for demo
  const expiringBankMumbai = mumbaiBanks[1];

  banks.forEach((bank) => {
    // ~10 bags per bank => 150 bags across 15 banks
    const bagsForBank = 10;
    for (let i = 0; i < bagsForBank; i++) {
      const group = BLOOD_GROUPS[Math.floor(Math.random() * BLOOD_GROUPS.length)];
      const compKeys = Object.keys(COMPONENTS);
      const comp = compKeys[Math.floor(Math.random() * compKeys.length)];
      const collected = addDays(nowISO(), -Math.floor(Math.random() * 25));
      const expires = addDays(collected, 35 + Math.floor(Math.random() * 10));
      bagsOut.push({
        id: uid("bag"),
        bankId: bank.id,
        bloodGroup: group,
        component: comp,
        status: BAG_STATUS.AVAILABLE,
        collectedOn: collected,
        expiresOn: expires,
      });
    }
  });

  // Enforce planted conditions:
  // 1) nearestMumbaiBank has zero O- units — remove any O- bags for that bank.
  for (let i = bagsOut.length - 1; i >= 0; i--) {
    if (bagsOut[i].bankId === nearestMumbaiBank.id && bagsOut[i].bloodGroup === "O-") {
      bagsOut.splice(i, 1);
    }
  }
  // 2) expiringBankMumbai has 4 red-cells bags expiring in 2–4 days.
  for (let i = 0; i < 4; i++) {
    bagsOut.push({
      id: uid("bag"),
      bankId: expiringBankMumbai.id,
      bloodGroup: "A+",
      component: "RED_CELLS",
      status: BAG_STATUS.AVAILABLE,
      collectedOn: addDays(nowISO(), -30),
      expiresOn: addDays(nowISO(), 2 + i * 0.6),
    });
  }

  // Users — one per role plus a couple hospitals and donors.
  const hospitalId = uid("hosp");
  const bankUserBankId = banks.find((b) => b.city === "Mumbai").id;
  const donorId = uid("donor");
  const adminId = uid("admin");

  const users = [
    {
      id: hospitalId,
      role: ROLES.HOSPITAL,
      email: DEMO_ACCOUNTS.hospital.email,
      password: DEMO_ACCOUNTS.hospital.password,
      name: "Lotus Care Hospital",
      city: "Mumbai",
      address: "34 Marine Drive, Mumbai",
      contactPhone: "+91 90000 12345",
      lat: 19.03,
      lng: 72.83,
      verified: true,
    },
    {
      id: uid("user"),
      role: ROLES.BANK,
      email: DEMO_ACCOUNTS.bank.email,
      password: DEMO_ACCOUNTS.bank.password,
      name: "City Central Blood Bank",
      bankId: bankUserBankId,
      city: "Mumbai",
      address: "Fort, Mumbai",
      licenseNumber: "MH-BB-23917",
      contactPhone: "+91 90000 22345",
      verified: true,
    },
    {
      id: donorId,
      role: ROLES.DONOR,
      email: DEMO_ACCOUNTS.donor.email,
      password: DEMO_ACCOUNTS.donor.password,
      name: "Aarav Kulkarni",
      bloodGroup: "O+",
      city: "Pune",
      lastDonationOn: addDays(nowISO(), -95),
      phone: "+91 98888 11223",
      verified: true,
    },
    {
      id: adminId,
      role: ROLES.ADMIN,
      email: DEMO_ACCOUNTS.admin.email,
      password: DEMO_ACCOUNTS.admin.password,
      name: "BloodLink Admin",
      verified: true,
    },
  ];

  // Six requests in different statuses, all from the demo hospital.
  const req = (overrides) => ({
    id: uid("req"),
    hospitalId,
    bloodGroup: "O+",
    component: "RED_CELLS",
    units: 2,
    urgency: URGENCY.STANDARD,
    status: REQUEST_STATUS.REQUESTED,
    requiredBy: addMinutes(nowISO(), 180),
    note: "",
    createdAt: nowISO(),
    acceptDeadline: addMinutes(nowISO(), CRITICAL_ACCEPT_WINDOW_SECONDS / 60),
    assignedBankId: null,
    reservedBagIds: [],
    escalatedToDonors: false,
    statusHistory: [{ status: REQUEST_STATUS.REQUESTED, at: nowISO(), by: "Lotus Care Hospital" }],
    ...overrides,
  });

  const requests = [
    req({ urgency: URGENCY.CRITICAL, bloodGroup: "O-", component: "RED_CELLS", units: 4 }),
    req({
      status: REQUEST_STATUS.MATCHED_NOTIFIED,
      urgency: URGENCY.URGENT,
      bloodGroup: "A+",
      units: 3,
      statusHistory: [
        { status: REQUEST_STATUS.REQUESTED, at: addMinutes(nowISO(), -8), by: "Lotus Care Hospital" },
        { status: REQUEST_STATUS.MATCHED_NOTIFIED, at: addMinutes(nowISO(), -6), by: "System" },
      ],
      createdAt: addMinutes(nowISO(), -8),
    }),
    req({
      status: REQUEST_STATUS.ACCEPTED_RESERVED,
      urgency: URGENCY.CRITICAL,
      bloodGroup: "B+",
      component: "PLATELETS",
      units: 2,
      assignedBankId: expiringBankMumbai.id,
      statusHistory: [
        { status: REQUEST_STATUS.REQUESTED, at: addMinutes(nowISO(), -30), by: "Lotus Care Hospital" },
        { status: REQUEST_STATUS.MATCHED_NOTIFIED, at: addMinutes(nowISO(), -29), by: "System" },
        { status: REQUEST_STATUS.ACCEPTED_RESERVED, at: addMinutes(nowISO(), -20), by: expiringBankMumbai.name },
      ],
      createdAt: addMinutes(nowISO(), -30),
    }),
    req({
      status: REQUEST_STATUS.DISPATCHED,
      urgency: URGENCY.STANDARD,
      bloodGroup: "AB+",
      component: "PLASMA",
      units: 1,
      assignedBankId: nearestMumbaiBank.id,
      statusHistory: [
        { status: REQUEST_STATUS.REQUESTED, at: addMinutes(nowISO(), -120), by: "Lotus Care Hospital" },
        { status: REQUEST_STATUS.MATCHED_NOTIFIED, at: addMinutes(nowISO(), -118), by: "System" },
        { status: REQUEST_STATUS.ACCEPTED_RESERVED, at: addMinutes(nowISO(), -110), by: nearestMumbaiBank.name },
        { status: REQUEST_STATUS.DISPATCHED, at: addMinutes(nowISO(), -45), by: nearestMumbaiBank.name },
      ],
      createdAt: addMinutes(nowISO(), -120),
    }),
    req({
      status: REQUEST_STATUS.FULFILLED,
      urgency: URGENCY.URGENT,
      bloodGroup: "A-",
      component: "RED_CELLS",
      units: 2,
      assignedBankId: mumbaiBanks[2].id,
      statusHistory: [
        { status: REQUEST_STATUS.REQUESTED, at: addMinutes(nowISO(), -600), by: "Lotus Care Hospital" },
        { status: REQUEST_STATUS.MATCHED_NOTIFIED, at: addMinutes(nowISO(), -598), by: "System" },
        { status: REQUEST_STATUS.ACCEPTED_RESERVED, at: addMinutes(nowISO(), -580), by: mumbaiBanks[2].name },
        { status: REQUEST_STATUS.DISPATCHED, at: addMinutes(nowISO(), -520), by: mumbaiBanks[2].name },
        { status: REQUEST_STATUS.FULFILLED, at: addMinutes(nowISO(), -500), by: "Lotus Care Hospital" },
      ],
      createdAt: addMinutes(nowISO(), -600),
    }),
    req({
      status: REQUEST_STATUS.CANCELLED,
      urgency: URGENCY.STANDARD,
      bloodGroup: "O+",
      component: "WHOLE_BLOOD",
      units: 1,
      statusHistory: [
        { status: REQUEST_STATUS.REQUESTED, at: addMinutes(nowISO(), -200), by: "Lotus Care Hospital" },
        { status: REQUEST_STATUS.CANCELLED, at: addMinutes(nowISO(), -195), by: "Lotus Care Hospital" },
      ],
      createdAt: addMinutes(nowISO(), -200),
    }),
  ];

  // Pending verifications queue
  const pendingVerifications = [
    {
      id: uid("pend"),
      role: ROLES.HOSPITAL,
      name: "Sunrise Community Hospital",
      city: "Pune",
      submittedAt: addMinutes(nowISO(), -200),
    },
    {
      id: uid("pend"),
      role: ROLES.BANK,
      name: "Trinity Blood Services",
      city: "Nagpur",
      submittedAt: addMinutes(nowISO(), -480),
    },
  ];

  const notifications = [
    { id: uid("n"), read: false, at: addMinutes(nowISO(), -3), text: "A new request from Lotus Care Hospital needs attention." },
    { id: uid("n"), read: false, at: addMinutes(nowISO(), -45), text: "Stock for A+ red cells is low." },
    { id: uid("n"), read: true, at: addMinutes(nowISO(), -600), text: "Welcome to BloodLink." },
  ];

  return {
    banks,
    bags: bagsOut,
    users,
    requests,
    pendingVerifications,
    notifications,
  };
}

// ---------- state ----------

function loadState() {
  if (typeof window === "undefined") return seed();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const s = seed();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      return s;
    }
    return JSON.parse(raw);
  } catch {
    const s = seed();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    return s;
  }
}

function saveState(state) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let state = loadState();

// On module load, resume demo-side simulation for any in-flight requests so a
// page refresh doesn't strand them at "Waiting for a blood bank to accept.".
// Defer to a microtask so the const bindings used by scheduleDemoAcceptance
// (`scheduled`) have been initialised by the time we call it.
function resumeInFlightSchedules() {
  for (const req of state.requests) {
    if (
      req.assignedBankId &&
      [
        REQUEST_STATUS.MATCHED_NOTIFIED,
        REQUEST_STATUS.ACCEPTED_RESERVED,
        REQUEST_STATUS.DISPATCHED,
      ].includes(req.status)
    ) {
      const bank = state.banks.find((b) => b.id === req.assignedBankId);
      if (bank) scheduleDemoAcceptance(req.id, bank);
    }
  }
}
Promise.resolve().then(resumeInFlightSchedules);

export function resetDemoData() {
  state = seed();
  saveState(state);
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(USER_KEY);
  }
  emitter.emit("reset");
}

// Simple event emitter for subscribeToRequest.
const emitter = (() => {
  const listeners = new Map();
  return {
    on(key, cb) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(cb);
      return () => listeners.get(key)?.delete(cb);
    },
    emit(key, payload) {
      listeners.get(key)?.forEach((cb) => {
        try {
          cb(payload);
        } catch {
          // keep other subscribers alive on any single-listener error
        }
      });
    },
  };
})();

// ---------- auth ----------

function loadCurrentUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveCurrentUser(user) {
  if (typeof window === "undefined") return;
  if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  else window.localStorage.removeItem(USER_KEY);
}

export async function login({ email, password, role }) {
  await delay();
  if (shouldFail()) throw new Error("Email or password is incorrect.");
  const user = state.users.find(
    (u) => u.email.toLowerCase() === String(email || "").toLowerCase() && u.password === password && u.role === role,
  );
  if (!user) throw new Error("Email or password is incorrect.");
  const safe = { ...user };
  delete safe.password;
  saveCurrentUser(safe);
  return safe;
}

export async function register(payload) {
  await delay();
  if (shouldFail()) throw new Error("We could not create the account. Please try again.");
  if (!payload.email || !payload.password || !payload.role || !payload.name) {
    throw new Error("Please complete all required fields.");
  }
  if (state.users.some((u) => u.email.toLowerCase() === String(payload.email).toLowerCase())) {
    throw new Error("An account with this email already exists.");
  }
  const user = {
    id: uid("user"),
    role: payload.role,
    email: payload.email,
    password: payload.password,
    name: payload.name,
    city: payload.city || null,
    address: payload.address || null,
    licenseNumber: payload.licenseNumber || null,
    contactPhone: payload.contactPhone || null,
    phone: payload.phone || null,
    bloodGroup: payload.bloodGroup || null,
    lastDonationOn: payload.lastDonationOn || null,
    verified: payload.role === ROLES.DONOR, // donors auto-verified; hospitals/banks go to a queue
  };
  state.users.push(user);
  if (!user.verified) {
    state.pendingVerifications.push({
      id: uid("pend"),
      role: user.role,
      name: user.name,
      city: user.city,
      submittedAt: nowISO(),
    });
  }
  saveState(state);
  const safe = { ...user };
  delete safe.password;
  // Donors are signed in immediately; others must wait for verification.
  if (user.verified) saveCurrentUser(safe);
  return safe;
}

export async function logout() {
  await delay(100, 200);
  saveCurrentUser(null);
  return true;
}

export function getCurrentUser() {
  return loadCurrentUser();
}

// ---------- directory ----------

export async function getCities() {
  await delay();
  if (shouldFail()) throw new Error("We could not load cities.");
  return [...CITIES];
}

// ---------- requests ----------

function pushStatus(req, status, by) {
  req.status = status;
  req.statusHistory.push({ status, at: nowISO(), by });
  emitter.emit(`request:${req.id}`, req);
}

export async function createRequest(payload) {
  await delay();
  if (shouldFail()) throw new Error("We could not raise the request.");
  const user = getCurrentUser();
  const windowMin = payload.urgency === URGENCY.CRITICAL ? CRITICAL_ACCEPT_WINDOW_SECONDS / 60 : 30;
  const req = {
    id: uid("req"),
    hospitalId: user?.id || "unknown",
    bloodGroup: payload.bloodGroup,
    component: payload.component,
    units: Number(payload.units) || 1,
    urgency: payload.urgency || URGENCY.STANDARD,
    status: REQUEST_STATUS.REQUESTED,
    requiredBy: payload.requiredBy || addMinutes(nowISO(), 180),
    note: payload.note || "",
    deliveryAddress: payload.deliveryAddress || user?.address || "",
    createdAt: nowISO(),
    acceptDeadline: addMinutes(nowISO(), windowMin),
    assignedBankId: null,
    alertedBankIds: [],
    reservedBagIds: [],
    escalatedToDonors: false,
    statusHistory: [{ status: REQUEST_STATUS.REQUESTED, at: nowISO(), by: user?.name || "Hospital" }],
  };
  state.requests.unshift(req);
  saveState(state);

  // Critical: auto-alert the top 3 banks right away (fire-and-forget).
  if (req.urgency === URGENCY.CRITICAL) {
    // Use the same matching algorithm, synchronously-ish via a short delay.
    setTimeout(async () => {
      try {
        const matches = await getMatches(req.id);
        const top3 = matches
          .filter((m) => !m.isCompatibleAlternative && m.unitsAvailable > 0)
          .slice(0, 3);
        const freshReq = state.requests.find((r) => r.id === req.id);
        if (!freshReq) return;
        freshReq.alertedBankIds = top3.map((m) => m.bank.id);
        pushStatus(freshReq, REQUEST_STATUS.MATCHED_NOTIFIED, "System");
        saveState(state);
        // Pick the first alerted bank and simulate acceptance a few seconds later.
        if (top3[0]) scheduleDemoAcceptance(req.id, top3[0].bank);
      } catch {
        // swallow — demo-only simulation
      }
    }, 400);
  }
  return req;
}

export async function getMatches(requestId, options = {}) {
  await delay();
  if (shouldFail()) throw new Error("We could not load matches.");
  const { radiusKm = 10, sortBy = "best", includeAlternatives = true } = options;

  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  const user = state.users.find((u) => u.id === req.hospitalId);
  const hospitalCity = user?.city || "Mumbai";
  const banks = state.banks.filter((b) => b.city === hospitalCity);

  function buildMatch(bank, idx, group, isAlt) {
    const availableBags = state.bags.filter(
      (b) =>
        b.bankId === bank.id &&
        b.bloodGroup === group &&
        b.component === req.component &&
        b.status === BAG_STATUS.AVAILABLE,
    );
    const expiring = availableBags.filter((b) => isExpiringSoon(b.expiresOn)).length;
    // Deterministic distance per bank so re-renders don't jump the UI.
    const seedNum = Array.from(bank.id).reduce((a, c) => a + c.charCodeAt(0), 0);
    const distanceKm = 1.2 + ((seedNum * 37) % 180) / 20; // 1.2 – 10.2 km
    const etaMinutes = 6 + Math.round(distanceKm * 2.2);
    const unitsOk = availableBags.length >= req.units;
    return {
      bank,
      distanceKm,
      etaMinutes,
      unitsAvailable: availableBags.length,
      expiringUnits: expiring,
      rank: idx + 1,
      reason: isAlt
        ? "Compatible alternative with units available"
        : availableBags.length === 0
          ? "No matching units in stock"
          : !unitsOk
            ? `Only ${availableBags.length} of ${req.units} units`
            : expiring > 0
              ? "Has units expiring soon"
              : "Enough stock, close by",
      isCompatibleAlternative: !!isAlt,
      alternativeGroup: isAlt ? group : null,
    };
  }

  // 1) Exact-group matches, within radius.
  let exact = banks
    .map((bank, idx) => buildMatch(bank, idx, req.bloodGroup, false))
    .filter((m) => m.distanceKm <= radiusKm);

  // Sort: best = banks with enough stock first, then by distance.
  function sortBest(list) {
    return list.sort((a, b) => {
      const aEnough = a.unitsAvailable >= req.units ? 1 : 0;
      const bEnough = b.unitsAvailable >= req.units ? 1 : 0;
      if (aEnough !== bEnough) return bEnough - aEnough;
      if (a.unitsAvailable !== b.unitsAvailable) return b.unitsAvailable - a.unitsAvailable;
      return a.distanceKm - b.distanceKm;
    });
  }
  function sortFastest(list) {
    return list.sort((a, b) => a.etaMinutes - b.etaMinutes);
  }

  exact = sortBy === "fastest" ? sortFastest(exact) : sortBest(exact);
  exact.forEach((m, i) => (m.rank = i + 1));

  // 2) Compatible alternatives — ONLY if includeAlternatives AND the hospital's
  // exact group has zero units across all nearby banks.
  let alternatives = [];
  if (includeAlternatives) {
    const totalExactUnits = exact.reduce((s, m) => s + m.unitsAvailable, 0);
    if (totalExactUnits === 0) {
      const altGroups = RED_CELL_COMPATIBILITY[req.bloodGroup] || [];
      for (const altGroup of altGroups) {
        const forThisAlt = banks
          .map((bank, idx) => buildMatch(bank, idx, altGroup, true))
          .filter((m) => m.distanceKm <= radiusKm && m.unitsAvailable > 0);
        alternatives = alternatives.concat(forThisAlt);
      }
      alternatives =
        sortBy === "fastest" ? sortFastest(alternatives) : sortBest(alternatives);
      alternatives.forEach((m, i) => (m.rank = exact.length + i + 1));
    }
  }

  return [...exact, ...alternatives];
}

export async function sendRequestToBank(requestId, bankId) {
  await delay();
  if (shouldFail()) throw new Error("We could not notify the bank.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  req.assignedBankId = bankId;
  pushStatus(req, REQUEST_STATUS.MATCHED_NOTIFIED, "System");
  saveState(state);
  // Simulate the bank accepting a few seconds later for a live-feeling demo.
  const bank = state.banks.find((b) => b.id === bankId);
  if (bank) scheduleDemoAcceptance(req.id, bank);
  return req;
}

// ---------- demo simulation (bank side) ----------
// Replace these with real websocket + bank-app actions in production.

const scheduled = new Set();

function scheduleDemoAcceptance(requestId, bank) {
  if (scheduled.has(requestId)) return;
  scheduled.add(requestId);

  const scheduleDispatch = () => {
    setTimeout(() => {
      const r2 = state.requests.find((r) => r.id === requestId);
      if (!r2 || r2.status !== REQUEST_STATUS.ACCEPTED_RESERVED) {
        scheduled.delete(requestId);
        return;
      }
      pushStatus(r2, REQUEST_STATUS.DISPATCHED, bank.name);
      saveState(state);
      scheduleFulfilment();
    }, 8000 + Math.random() * 4000);
  };
  const scheduleFulfilment = () => {
    setTimeout(() => {
      const r3 = state.requests.find((r) => r.id === requestId);
      if (!r3 || r3.status !== REQUEST_STATUS.DISPATCHED) {
        scheduled.delete(requestId);
        return;
      }
      pushStatus(r3, REQUEST_STATUS.FULFILLED, "Hospital");
      saveState(state);
      scheduled.delete(requestId);
    }, 10000 + Math.random() * 5000);
  };

  const now = state.requests.find((r) => r.id === requestId);
  if (!now) {
    scheduled.delete(requestId);
    return;
  }
  // Pick up from wherever the request currently is.
  if (now.status === REQUEST_STATUS.MATCHED_NOTIFIED) {
    const acceptIn = 3500 + Math.random() * 3500;
    setTimeout(() => {
      const req = state.requests.find((r) => r.id === requestId);
      if (!req || req.status !== REQUEST_STATUS.MATCHED_NOTIFIED) {
        scheduled.delete(requestId);
        return;
      }
      if (!req.assignedBankId) req.assignedBankId = bank.id;
      const reserved = reserveBagsForRequest(req, req.assignedBankId);
      req.reservedBagIds = reserved.map((b) => b.id);
      pushStatus(req, REQUEST_STATUS.ACCEPTED_RESERVED, bank.name);
      saveState(state);
      scheduleDispatch();
    }, acceptIn);
  } else if (now.status === REQUEST_STATUS.ACCEPTED_RESERVED) {
    scheduleDispatch();
  } else if (now.status === REQUEST_STATUS.DISPATCHED) {
    scheduleFulfilment();
  } else {
    scheduled.delete(requestId);
  }
}

function reserveBagsForRequest(req, bankId) {
  const want = req.units;
  const candidates = state.bags.filter(
    (b) =>
      b.bankId === bankId &&
      b.bloodGroup === req.bloodGroup &&
      b.component === req.component &&
      b.status === BAG_STATUS.AVAILABLE,
  );
  const picked = candidates.slice(0, want);
  picked.forEach((b) => (b.status = BAG_STATUS.RESERVED));
  return picked;
}

function releaseBagsForRequest(req) {
  if (!req.reservedBagIds || req.reservedBagIds.length === 0) return;
  state.bags.forEach((b) => {
    if (req.reservedBagIds.includes(b.id) && b.status === BAG_STATUS.RESERVED) {
      b.status = BAG_STATUS.AVAILABLE;
    }
  });
  req.reservedBagIds = [];
}

export async function getRequest(requestId) {
  await delay(200, 400);
  if (shouldFail()) throw new Error("We could not load the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  return req;
}

export async function listRequests({ hospitalId, bankId, status } = {}) {
  await delay();
  if (shouldFail()) throw new Error("We could not load requests.");
  return state.requests.filter((r) => {
    if (hospitalId && r.hospitalId !== hospitalId) return false;
    if (bankId && r.assignedBankId !== bankId) return false;
    if (status && r.status !== status) return false;
    return true;
  });
}

export async function cancelRequest(requestId) {
  await delay();
  if (shouldFail()) throw new Error("We could not cancel the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  releaseBagsForRequest(req);
  pushStatus(req, REQUEST_STATUS.CANCELLED, "Hospital");
  saveState(state);
  return req;
}

export async function updateRequest(requestId, patch) {
  await delay();
  if (shouldFail()) throw new Error("We could not save the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  // Only allow editing the request while it is still at REQUESTED.
  if (req.status !== REQUEST_STATUS.REQUESTED) {
    throw new Error("This request can no longer be edited.");
  }
  Object.assign(req, patch);
  saveState(state);
  emitter.emit(`request:${req.id}`, req);
  return req;
}

export async function getHospitalStats(hospitalId) {
  await delay(150, 300);
  if (shouldFail()) throw new Error("We could not load your stats.");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const my = state.requests.filter((r) => r.hospitalId === hospitalId);
  const active = my.filter(
    (r) =>
      ![REQUEST_STATUS.FULFILLED, REQUEST_STATUS.CANCELLED].includes(r.status),
  ).length;
  const fulfilled = my.filter((r) => {
    if (r.status !== REQUEST_STATUS.FULFILLED) return false;
    const lastFulfil = [...r.statusHistory]
      .reverse()
      .find((s) => s.status === REQUEST_STATUS.FULFILLED);
    return lastFulfil && new Date(lastFulfil.at).getTime() >= monthStart;
  }).length;
  // Average time (minutes) from REQUESTED -> ACCEPTED_RESERVED across all my accepted requests.
  const diffs = my
    .map((r) => {
      const reqAt = r.statusHistory.find((s) => s.status === REQUEST_STATUS.REQUESTED)?.at;
      const accAt = r.statusHistory.find((s) => s.status === REQUEST_STATUS.ACCEPTED_RESERVED)?.at;
      if (!reqAt || !accAt) return null;
      return (new Date(accAt).getTime() - new Date(reqAt).getTime()) / 60000;
    })
    .filter((n) => n != null && n >= 0);
  const avgAcceptMin = diffs.length
    ? Math.round(diffs.reduce((s, n) => s + n, 0) / diffs.length)
    : null;
  return { active, fulfilledThisMonth: fulfilled, avgAcceptMin };
}

export function subscribeToRequest(requestId, cb) {
  return emitter.on(`request:${requestId}`, cb);
}

// ---------- bank stats & user-driven acceptance (bank role) ----------

export async function getBankStats(bankId) {
  await delay(150, 300);
  if (shouldFail()) throw new Error("We could not load your stats.");
  const bags = state.bags.filter((b) => b.bankId === bankId);
  const available = bags.filter((b) => b.status === BAG_STATUS.AVAILABLE).length;
  const reserved = bags.filter((b) => b.status === BAG_STATUS.RESERVED).length;
  const expiringSoon = bags.filter(
    (b) => b.status === BAG_STATUS.AVAILABLE && isExpiringSoon(b.expiresOn),
  ).length;
  const incoming = state.requests.filter(
    (r) =>
      r.assignedBankId === bankId && r.status === REQUEST_STATUS.MATCHED_NOTIFIED,
  ).length;
  // Earliest-expiring up to 5 bags
  const expiringList = bags
    .filter((b) => b.status === BAG_STATUS.AVAILABLE && isExpiringSoon(b.expiresOn))
    .sort((a, b) => new Date(a.expiresOn) - new Date(b.expiresOn))
    .slice(0, 5);
  return { available, reserved, expiringSoon, incoming, expiringList };
}

// Return the earliest-expiry available bags that match group+component.
export function pickBagsFEFO(bankId, bloodGroup, component, units) {
  return state.bags
    .filter(
      (b) =>
        b.bankId === bankId &&
        b.bloodGroup === bloodGroup &&
        b.component === component &&
        b.status === BAG_STATUS.AVAILABLE,
    )
    .sort((a, b) => new Date(a.expiresOn) - new Date(b.expiresOn))
    .slice(0, units);
}

/**
 * Bank clicks "Accept". This is distinct from the demo simulation: it
 * reserves the earliest-expiry bags, sets the assigned bank, and advances
 * the request. If the request is already accepted by someone else, it
 * throws so the second click can surface "Another bank already accepted".
 */
export async function bankAcceptRequest(bankId, bankName, requestId) {
  await delay();
  if (shouldFail()) throw new Error("We could not accept the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  if (
    req.status !== REQUEST_STATUS.MATCHED_NOTIFIED &&
    req.status !== REQUEST_STATUS.REQUESTED
  ) {
    throw new Error("Another bank already accepted this request.");
  }
  const picks = pickBagsFEFO(bankId, req.bloodGroup, req.component, req.units);
  if (picks.length < req.units) {
    throw new Error("Not enough units available.");
  }
  picks.forEach((b) => (b.status = BAG_STATUS.RESERVED));
  req.assignedBankId = bankId;
  req.reservedBagIds = picks.map((b) => b.id);
  pushStatus(req, REQUEST_STATUS.ACCEPTED_RESERVED, bankName);
  saveState(state);
  return { request: req, bagIds: picks.map((b) => b.id) };
}

export async function bankDispatchRequest(bankId, bankName, requestId) {
  await delay();
  if (shouldFail()) throw new Error("We could not mark as dispatched.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  if (req.assignedBankId !== bankId) {
    throw new Error("This request is assigned to a different bank.");
  }
  // Mark the reserved bags as DISPATCHED to consume stock.
  state.bags.forEach((b) => {
    if (req.reservedBagIds?.includes(b.id) && b.status === BAG_STATUS.RESERVED) {
      b.status = BAG_STATUS.DISPATCHED;
    }
  });
  pushStatus(req, REQUEST_STATUS.DISPATCHED, bankName);
  saveState(state);
  return req;
}

export async function listBankRequests(bankId, tab = "incoming") {
  await delay();
  if (shouldFail()) throw new Error("We could not load requests.");
  const mine = state.requests.filter((r) => r.assignedBankId === bankId);
  switch (tab) {
    case "incoming":
      return mine.filter((r) => r.status === REQUEST_STATUS.MATCHED_NOTIFIED);
    case "accepted":
      return mine.filter((r) => r.status === REQUEST_STATUS.ACCEPTED_RESERVED);
    case "dispatched":
      return mine.filter((r) => r.status === REQUEST_STATUS.DISPATCHED);
    case "completed":
      return mine.filter((r) =>
        [REQUEST_STATUS.FULFILLED, REQUEST_STATUS.CANCELLED].includes(r.status),
      );
    default:
      return mine;
  }
}

// ---------- donor ----------

const DONOR_WAIT_DAYS = 90;

export async function getDonorEligibility(donorId) {
  await delay(150, 300);
  if (shouldFail()) throw new Error("We could not load your profile.");
  const u = state.users.find((x) => x.id === donorId);
  if (!u) throw new Error("Donor not found.");
  const last = u.lastDonationOn ? new Date(u.lastDonationOn).getTime() : null;
  if (!last) {
    return { eligible: true, eligibleOn: null, daysRemaining: 0 };
  }
  const eligibleOn = last + DONOR_WAIT_DAYS * 24 * 60 * 60 * 1000;
  const daysRemaining = Math.max(
    0,
    Math.ceil((eligibleOn - Date.now()) / (24 * 60 * 60 * 1000)),
  );
  return {
    eligible: daysRemaining === 0,
    eligibleOn: new Date(eligibleOn).toISOString(),
    daysRemaining,
    waitDays: DONOR_WAIT_DAYS,
  };
}

export async function listDonorHistory(donorId) {
  await delay(150, 300);
  if (shouldFail()) throw new Error("We could not load your history.");
  // No real history in the seed — return the donor's last donation only.
  const u = state.users.find((x) => x.id === donorId);
  if (!u) return [];
  if (!u.lastDonationOn) return [];
  return [
    {
      id: "hist_1",
      at: u.lastDonationOn,
      place: "City Central Blood Bank",
      bloodGroup: u.bloodGroup || "O+",
    },
  ];
}

// ---------- admin ----------

export async function getAdminOverviewV2({ city } = {}) {
  await delay();
  if (shouldFail()) throw new Error("We could not load the overview.");
  const banks = city ? state.banks.filter((b) => b.city === city) : state.banks;
  const bankIds = new Set(banks.map((b) => b.id));
  const hospitals = state.users.filter(
    (u) => u.role === ROLES.HOSPITAL && (!city || u.city === city),
  );
  const activeRequests = state.requests.filter((r) => {
    if ([REQUEST_STATUS.FULFILLED, REQUEST_STATUS.CANCELLED].includes(r.status))
      return false;
    if (!city) return true;
    const h = state.users.find((u) => u.id === r.hospitalId);
    return h?.city === city;
  }).length;
  const expiringSoon = state.bags.filter(
    (b) =>
      bankIds.has(b.bankId) &&
      b.status === BAG_STATUS.AVAILABLE &&
      isExpiringSoon(b.expiresOn),
  ).length;
  // Recent activity: last 10 status transitions across all requests.
  const activity = [];
  for (const r of state.requests) {
    for (const s of r.statusHistory) {
      activity.push({
        status: s.status,
        at: s.at,
        by: s.by,
        requestId: r.id,
        bloodGroup: r.bloodGroup,
        urgency: r.urgency,
      });
    }
  }
  activity.sort((a, b) => new Date(b.at) - new Date(a.at));
  return {
    banks: banks.length,
    hospitals: hospitals.length,
    activeRequests,
    expiringSoon,
    recentActivity: activity.slice(0, 10),
  };
}

export async function listAdminUsers({ role, city, status } = {}) {
  await delay();
  if (shouldFail()) throw new Error("We could not load users.");
  return state.users
    .filter((u) => {
      if (role && u.role !== role) return false;
      if (city && u.city !== city) return false;
      if (status === "verified" && !u.verified) return false;
      if (status === "pending" && u.verified) return false;
      return true;
    })
    .map((u) => {
      const safe = { ...u };
      delete safe.password;
      return safe;
    });
}

// ---------- banks ----------

export async function getBankSummary(bankId) {
  await delay();
  if (shouldFail()) throw new Error("We could not load the bank summary.");
  const bank = state.banks.find((b) => b.id === bankId);
  if (!bank) throw new Error("Bank not found.");
  const stock = {};
  BLOOD_GROUPS.forEach((g) => (stock[g] = 0));
  state.bags
    .filter((b) => b.bankId === bankId && b.status === BAG_STATUS.AVAILABLE)
    .forEach((b) => (stock[b.bloodGroup] = (stock[b.bloodGroup] || 0) + 1));
  return { bank, stock };
}

export async function listBags(bankId) {
  await delay();
  if (shouldFail()) throw new Error("We could not load bags.");
  return state.bags.filter((b) => b.bankId === bankId);
}

export async function addBags(bankId, entries) {
  await delay();
  if (shouldFail()) throw new Error("We could not add bags.");
  entries.forEach((e) => {
    state.bags.push({
      id: uid("bag"),
      bankId,
      bloodGroup: e.bloodGroup,
      component: e.component,
      status: BAG_STATUS.AVAILABLE,
      collectedOn: e.collectedOn || nowISO(),
      expiresOn: e.expiresOn || addDays(nowISO(), 35),
    });
  });
  saveState(state);
  return true;
}

export async function updateBagStatus(bagId, status) {
  await delay();
  if (shouldFail()) throw new Error("We could not update the bag.");
  const bag = state.bags.find((b) => b.id === bagId);
  if (!bag) throw new Error("Bag not found.");
  bag.status = status;
  saveState(state);
  return bag;
}

export async function listIncomingRequests(bankId) {
  await delay();
  if (shouldFail()) throw new Error("We could not load incoming requests.");
  return state.requests.filter(
    (r) =>
      r.assignedBankId === bankId &&
      [REQUEST_STATUS.MATCHED_NOTIFIED, REQUEST_STATUS.ACCEPTED_RESERVED].includes(r.status),
  );
}

export async function acceptRequest(requestId, bankName) {
  await delay();
  if (shouldFail()) throw new Error("We could not accept the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  if (req.assignedBankId && (!req.reservedBagIds || req.reservedBagIds.length === 0)) {
    const reserved = reserveBagsForRequest(req, req.assignedBankId);
    req.reservedBagIds = reserved.map((b) => b.id);
  }
  pushStatus(req, REQUEST_STATUS.ACCEPTED_RESERVED, bankName);
  saveState(state);
  return req;
}

export async function declineRequest(requestId, bankName) {
  await delay();
  if (shouldFail()) throw new Error("We could not decline the request.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  req.assignedBankId = null;
  req.statusHistory.push({ status: "DECLINED_BY_BANK", at: nowISO(), by: bankName });
  saveState(state);
  emitter.emit(`request:${req.id}`, req);
  return req;
}

export async function markDispatched(requestId, bankName) {
  await delay();
  if (shouldFail()) throw new Error("We could not mark as dispatched.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  pushStatus(req, REQUEST_STATUS.DISPATCHED, bankName);
  saveState(state);
  return req;
}

export async function getSurplusSuggestions(bankId) {
  await delay();
  if (shouldFail()) throw new Error("We could not load surplus suggestions.");
  const expiringBags = state.bags.filter(
    (b) => b.bankId === bankId && b.status === BAG_STATUS.AVAILABLE && isExpiringSoon(b.expiresOn),
  );
  // Group by (group, component)
  const byKey = new Map();
  expiringBags.forEach((b) => {
    const key = `${b.bloodGroup}|${b.component}`;
    byKey.set(key, (byKey.get(key) || 0) + 1);
  });
  return Array.from(byKey.entries()).map(([key, count]) => {
    const [group, component] = key.split("|");
    return { bloodGroup: group, component, units: count };
  });
}

// ---------- donors ----------

export async function getDonorProfile(donorId) {
  await delay();
  if (shouldFail()) throw new Error("We could not load your profile.");
  const user = state.users.find((u) => u.id === donorId && u.role === ROLES.DONOR);
  if (!user) throw new Error("Donor not found.");
  const safe = { ...user };
  delete safe.password;
  return safe;
}

export async function listNearbyRequests(donorCity) {
  await delay();
  if (shouldFail()) throw new Error("We could not load nearby requests.");
  return state.requests
    .filter((r) => r.urgency === URGENCY.CRITICAL || r.urgency === URGENCY.URGENT)
    .slice(0, 5)
    .map((r) => ({ ...r, city: donorCity || "Pune" }));
}

export async function acceptDonation(requestId) {
  await delay();
  if (shouldFail()) throw new Error("We could not record your response.");
  const req = state.requests.find((r) => r.id === requestId);
  if (!req) throw new Error("Request not found.");
  req.escalatedToDonors = true;
  req.statusHistory.push({ status: "DONOR_ACCEPTED", at: nowISO(), by: "Donor" });
  saveState(state);
  emitter.emit(`request:${req.id}`, req);
  return true;
}

// ---------- admin ----------

export async function getAdminOverview() {
  await delay();
  if (shouldFail()) throw new Error("We could not load the overview.");
  const totalRequests = state.requests.length;
  const open = state.requests.filter(
    (r) => ![REQUEST_STATUS.FULFILLED, REQUEST_STATUS.CANCELLED].includes(r.status),
  ).length;
  const banks = state.banks.length;
  const bags = state.bags.length;
  return { totalRequests, open, banks, bags, cities: CITIES.length };
}

export async function getMapPins() {
  await delay();
  if (shouldFail()) throw new Error("We could not load the map.");
  return state.banks.map((b, i) => ({
    id: b.id,
    lat: b.lat,
    lng: b.lng,
    label: b.name,
    color: i % 3 === 0 ? "teal" : i % 3 === 1 ? "amber" : "rose",
    rankNumber: null,
  }));
}

export async function listPendingVerifications() {
  await delay();
  if (shouldFail()) throw new Error("We could not load pending verifications.");
  return [...state.pendingVerifications];
}

export async function approveUser(pendingId) {
  await delay();
  if (shouldFail()) throw new Error("We could not approve the account.");
  state.pendingVerifications = state.pendingVerifications.filter((p) => p.id !== pendingId);
  saveState(state);
  return true;
}

export async function rejectUser(pendingId) {
  await delay();
  if (shouldFail()) throw new Error("We could not reject the account.");
  state.pendingVerifications = state.pendingVerifications.filter((p) => p.id !== pendingId);
  saveState(state);
  return true;
}

// ---------- notifications ----------

export async function listNotifications() {
  await delay();
  if (shouldFail()) throw new Error("We could not load notifications.");
  return [...state.notifications];
}

export async function markAllNotificationsRead() {
  await delay(100, 200);
  state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
  saveState(state);
  return true;
}
