// Formatters — dates/times in IST, distance, ETA, pluralization.
// Keep these pure so the mock service and screens both share identical formatting.

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function toIST(input) {
  if (!input) return null;
  const d = typeof input === "string" || typeof input === "number"
    ? new Date(input)
    : input;
  if (Number.isNaN(d.getTime())) return null;
  // IST = UTC+5:30
  const utcMs = d.getTime() + d.getTimezoneOffset() * 60 * 1000;
  const istMs = utcMs + 5.5 * 60 * 60 * 1000;
  return new Date(istMs);
}

export function formatDate(input) {
  const d = toIST(input);
  if (!d) return "";
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatTime(input) {
  const d = toIST(input);
  if (!d) return "";
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatDateTime(input) {
  const d = toIST(input);
  if (!d) return "";
  return `${formatDate(d)}, ${formatTime(d)}`;
}

/**
 * Relative time like "6 min ago". After 24 hours switches to the absolute date.
 * Uses the system clock each call so a stale ref renders correctly on re-render.
 */
export function formatRelative(input) {
  if (!input) return "";
  const target = new Date(input).getTime();
  if (Number.isNaN(target)) return "";
  const diffSec = Math.round((Date.now() - target) / 1000);
  const abs = Math.abs(diffSec);
  const past = diffSec >= 0;
  if (abs < 45) return past ? "just now" : "in a moment";
  if (abs < 90) return past ? "1 min ago" : "in 1 min";
  const mins = Math.round(abs / 60);
  if (mins < 60) return past ? `${mins} min ago` : `in ${mins} min`;
  const hours = Math.round(abs / 3600);
  if (hours < 24) {
    return past ? `${hours} ${pluralize(hours, "hour")} ago` : `in ${hours} ${pluralize(hours, "hour")}`;
  }
  return formatDate(input);
}

export function formatDistanceKm(km) {
  if (km == null || Number.isNaN(km)) return "";
  const v = Number(km);
  return `${v.toFixed(1)} km`;
}

export function formatEtaMin(mins) {
  if (mins == null || Number.isNaN(mins)) return "";
  const rounded = Math.round(Number(mins));
  return `about ${rounded} min`;
}

export function pluralize(n, word, pluralSuffix = "s") {
  const count = Number(n);
  if (count === 1 || count === -1) return word;
  return `${word}${pluralSuffix}`;
}

export function formatUnits(n) {
  return `${n} ${pluralize(n, "unit")}`;
}

export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(safe / 60)).padStart(2, "0");
  const s = String(safe % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function initialsFromName(name) {
  if (!name) return "BL";
  const parts = String(name).trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || "").join("") || "BL";
}

/**
 * Greeting based on current IST hour.
 *   < 12:00 "Good morning"
 *   < 17:00 "Good afternoon"
 *   else    "Good evening"
 */
export function getGreetingIST(date = new Date()) {
  const utcMs = date.getTime() + date.getTimezoneOffset() * 60 * 1000;
  const istMs = utcMs + 5.5 * 60 * 60 * 1000;
  const h = new Date(istMs).getUTCHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
