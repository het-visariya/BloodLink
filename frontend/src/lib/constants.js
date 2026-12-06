// BloodLink constants (enums, city list, timing).
// Values here are the single source of truth — never duplicate them in components.

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export const COMPONENTS = {
  RED_CELLS: "Red cells",
  PLATELETS: "Platelets",
  PLASMA: "Plasma",
  WHOLE_BLOOD: "Whole blood",
};

export const URGENCY = {
  CRITICAL: "Critical",
  URGENT: "Urgent",
  STANDARD: "Standard",
};

export const REQUEST_STATUS = {
  REQUESTED: "REQUESTED",
  MATCHED_NOTIFIED: "MATCHED_NOTIFIED",
  ACCEPTED_RESERVED: "ACCEPTED_RESERVED",
  DISPATCHED: "DISPATCHED",
  FULFILLED: "FULFILLED",
  CANCELLED: "CANCELLED",
};

export const STATUS_LABELS = {
  REQUESTED: "Requested",
  MATCHED_NOTIFIED: "Matched and notified",
  ACCEPTED_RESERVED: "Accepted and units reserved",
  DISPATCHED: "Dispatched",
  FULFILLED: "Fulfilled",
  CANCELLED: "Cancelled",
};

export const TIMELINE_ORDER = [
  "REQUESTED",
  "MATCHED_NOTIFIED",
  "ACCEPTED_RESERVED",
  "DISPATCHED",
  "FULFILLED",
];

export const BAG_STATUS = {
  AVAILABLE: "AVAILABLE",
  RESERVED: "RESERVED",
  DISPATCHED: "DISPATCHED",
};

// Stock classification by unit count.
export const STOCK_HEALTHY_MIN = 6;
export const STOCK_LOW_MIN = 3;

export function classifyStock(units) {
  if (units >= STOCK_HEALTHY_MIN) return "healthy";
  if (units >= STOCK_LOW_MIN) return "low";
  return "shortage";
}

export const EXPIRING_SOON_DAYS = 5;

export function isExpiringSoon(expiresOn) {
  if (!expiresOn) return false;
  const now = Date.now();
  const diffMs = new Date(expiresOn).getTime() - now;
  const days = diffMs / (1000 * 60 * 60 * 24);
  return days >= 0 && days <= EXPIRING_SOON_DAYS;
}

// Timer window for the Critical-level accept flow (seconds).
// Change to 120 for demos; everything downstream reads from this constant.
export const CRITICAL_ACCEPT_WINDOW_SECONDS = 600;

export const CITIES = [
  "Mumbai",
  "Pune",
  "Nagpur",
  "Nashik",
  "Chhatrapati Sambhajinagar",
];

export const ROLES = {
  HOSPITAL: "hospital",
  BANK: "bank",
  DONOR: "donor",
  ADMIN: "admin",
};

export const ROLE_LABELS = {
  hospital: "Hospital",
  bank: "Blood bank",
  donor: "Donor",
  admin: "Admin",
};

export const ROLE_HOME_PATH = {
  hospital: "/hospital",
  bank: "/bank",
  donor: "/donor",
  admin: "/admin",
};

// Demo accounts (plain-text in the mock layer — real auth comes later).
export const DEMO_ACCOUNTS = {
  hospital: { email: "hospital@demo.bloodlink", password: "demo1234" },
  bank: { email: "bank@demo.bloodlink", password: "demo1234" },
  bank2: { email: "bank2@demo.bloodlink", password: "demo1234" },
  bank3: { email: "bank3@demo.bloodlink", password: "demo1234" },
  donor: { email: "donor@demo.bloodlink", password: "demo1234" },
  donor2: { email: "donor2@demo.bloodlink", password: "demo1234" },
  donor3: { email: "donor3@demo.bloodlink", password: "demo1234" },
  admin: { email: "admin@demo.bloodlink", password: "demo1234" },
};
