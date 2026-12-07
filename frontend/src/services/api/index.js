/**
 * BloodLink services/api — Phase 1 cutover.
 *
 * Thin HTTP + WebSocket client that keeps the exact same function names and
 * payload shapes the screens already use. The in-browser mock is gone; every
 * number comes from the FastAPI backend documented in /app/BACKEND_CONTRACT.md.
 *
 * Clear any leftover v1/v2 mock state so demo data cannot collide.
 */

if (typeof window !== "undefined") {
  for (const k of [
    "bloodlink.demoState.v1",
    "bloodlink.demoState.v2",
  ]) {
    try { window.localStorage.removeItem(k); } catch { /* ignore */ }
  }
}

const BASE = (process.env.REACT_APP_BACKEND_URL || "").replace(/\/+$/, "") + "/api";
const TOKEN_KEY = "bloodlink.token.v1";
const USER_KEY = "bloodlink.currentUser.v1";

// ---------- helpers ----------

function getToken() {
  try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function setToken(t) {
  try {
    if (t) window.localStorage.setItem(TOKEN_KEY, t);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

function shouldFail() {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("fail") === "1";
}

let _sessionExpiredHandled = false;

function _clearSession() {
  try { window.localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  try { window.localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
}

function _handleSessionExpiry() {
  if (_sessionExpiredHandled) return;
  _sessionExpiredHandled = true;
  _clearSession();
  // Toast + redirect — only once per page load
  try {
    // If BLToast is available, show it
    const event = new CustomEvent("bloodlink:session-expired");
    window.dispatchEvent(event);
  } catch { /* ignore */ }
  const from = encodeURIComponent(window.location.pathname + window.location.search);
  setTimeout(() => { window.location.href = `/login?from=${from}`; }, 100);
}

async function http(method, path, body) {
  if (shouldFail()) throw new Error("We could not reach the server.");
  const headers = { "Content-Type": "application/json" };
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeout);
    if (err.name === "AbortError") {
      throw new Error("The server is taking too long. Please try again.");
    }
    // Retry GET once on network error
    if (method === "GET") {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const controller2 = new AbortController();
        const timeout2 = setTimeout(() => controller2.abort(), 15000);
        res = await fetch(`${BASE}${path}`, {
          method, headers, signal: controller2.signal,
        });
        clearTimeout(timeout2);
      } catch (err2) {
        if (err2.name === "AbortError") {
          throw new Error("The server is taking too long. Please try again.");
        }
        throw new Error("We could not reach the server.");
      }
    } else {
      throw new Error("We could not reach the server.");
    }
  }
  clearTimeout(timeout);

  let data = null;
  try { data = await res.json(); } catch { /* 204 etc */ }
  if (!res.ok) {
    if (res.status === 401 && t) {
      _handleSessionExpiry();
    }
    const msg = (data && data.detail) || res.statusText || "Something went wrong.";
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- auth ----------

export async function login({ email, password, role }) {
  const data = await http("POST", "/auth/login", { email, password, role });
  setToken(data.token);
  try { window.localStorage.setItem(USER_KEY, JSON.stringify(data.user)); } catch { /* ignore */ }
  openSocket(data.token);
  return data.user;
}

export async function register(payload) {
  const data = await http("POST", "/auth/register", payload);
  if (data.token) {
    setToken(data.token);
    try { window.localStorage.setItem(USER_KEY, JSON.stringify(data.user)); } catch { /* ignore */ }
    openSocket(data.token);
  }
  return data.user;
}

export async function logout() {
  try { await http("POST", "/auth/logout"); } catch { /* ignore */ }
  setToken(null);
  try { window.localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  closeSocket();
  return true;
}

export function getCurrentUser() {
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

// ---------- directory ----------

export async function getCities() {
  return http("GET", "/meta/cities");
}

// ---------- requests (hospital) ----------

export async function createRequest(payload) {
  return http("POST", "/requests", payload);
}
export async function getMatches(requestId, options = {}) {
  const sp = new URLSearchParams();
  if (options.radiusKm) sp.set("radiusKm", options.radiusKm);
  if (options.sortBy) sp.set("sortBy", options.sortBy);
  const qs = sp.toString() ? `?${sp.toString()}` : "";
  return http("GET", `/requests/${requestId}/matches${qs}`);
}
export async function sendRequestToBank(requestId, bankId) {
  return http("POST", `/requests/${requestId}/send-to-bank`, { bankId });
}
export async function getRequest(requestId) {
  return http("GET", `/requests/${requestId}`);
}
export async function listRequests(filters = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString() ? `?${sp.toString()}` : "";
  return http("GET", `/requests${qs}`);
}
export async function cancelRequest(requestId) {
  return http("POST", `/requests/${requestId}/cancel`);
}
export async function updateRequest(requestId, patch) {
  return http("PATCH", `/requests/${requestId}`, patch);
}
export async function getHospitalStats(hospitalId) {
  return http("GET", `/hospitals/${hospitalId}/stats`);
}

// ---------- banks ----------

export async function getBankSummary(bankId) {
  return http("GET", `/banks/${bankId}/summary`);
}
export async function listBags(bankId) {
  return http("GET", `/banks/${bankId}/bags`);
}
export async function addBags(bankId, entries) {
  return http("POST", `/banks/${bankId}/bags`, { entries });
}
export async function updateBagStatus(bagId, status) {
  return http("PATCH", `/bags/${bagId}/status`, { status });
}
export async function getBankStats(bankId) {
  return http("GET", `/banks/${bankId}/stats`);
}
export async function listBankRequests(bankId, tab = "incoming") {
  return http("GET", `/banks/${bankId}/requests?tab=${encodeURIComponent(tab)}`);
}
export async function bankAcceptRequest(bankId, bankName, requestId) {
  return http("POST", `/requests/${requestId}/accept`);
}
export async function bankDispatchRequest(bankId, bankName, requestId) {
  return http("POST", `/requests/${requestId}/dispatch`);
}
export async function declineRequest(requestId) {
  return http("POST", `/requests/${requestId}/decline`);
}
export async function acceptRequest(requestId, bankName) {
  return http("POST", `/requests/${requestId}/accept`);
}
export async function markDispatched(requestId, bankName) {
  return http("POST", `/requests/${requestId}/dispatch`);
}
export async function getSurplusSuggestions(bankId) {
  return http("GET", `/banks/${bankId}/surplus`);
}

/**
 * pickBagsFEFO was synchronous in the mock (used by the Bank accept modal
 * to preview the bags). We proxy it with a quick client-side computation
 * by fetching the bank's bags once per call. Callers already await it as a
 * promise through the modal's render-time use.
 */
export async function pickBagsFEFO(bankId, bloodGroup, component, units) {
  try {
    const bags = await listBags(bankId);
    return bags
      .filter(
        (b) =>
          b.bloodGroup === bloodGroup &&
          b.component === component &&
          b.status === "AVAILABLE",
      )
      .sort((a, b) => new Date(a.expiresOn) - new Date(b.expiresOn))
      .slice(0, units);
  } catch {
    return [];
  }
}

// ---------- donor ----------

export async function getDonorProfile(donorId) {
  return http("GET", `/donors/${donorId}`);
}
export async function getDonorEligibility(donorId) {
  return http("GET", `/donors/${donorId}/eligibility`);
}
export async function listNearbyRequests(donorCity) {
  const user = getCurrentUser();
  if (!user) return [];
  return http("GET", `/donors/${user.id}/nearby`);
}
export async function listDonorHistory(donorId) {
  return http("GET", `/donors/${donorId}/history`);
}
export async function acceptDonation(requestId) {
  const user = getCurrentUser();
  if (!user) throw new Error("Please sign in.");
  return http("POST", `/donors/${user.id}/accept/${requestId}`);
}

export async function escalateToDonors(requestId) {
  return http("POST", `/requests/${requestId}/escalate-to-donors`);
}

export async function escalateRequest(requestId) {
  return escalateToDonors(requestId);
}

export async function fulfilRequest(requestId) {
  return http("POST", `/requests/${requestId}/fulfil`);
}

// ---------- subscribe helpers ----------

export function onBankIncoming(cb) {
  return emitter.on("bank:incoming", cb);
}
export function onNotification(cb) {
  return emitter.on("notification:new", cb);
}
export function onStockUpdated(cb) {
  return emitter.on("stock:updated", cb);
}
export function onReconnect(cb) {
  return emitter.on("socket:reconnected", cb);
}

// ---------- admin ----------

export async function getAdminOverview() {
  return http("GET", `/admin/overview`);
}
export async function getAdminOverviewV2({ city } = {}) {
  const qs = city ? `?city=${encodeURIComponent(city)}` : "";
  return http("GET", `/admin/overview${qs}`);
}
export async function getMapPins() {
  return http("GET", `/admin/map`);
}
export async function getDistrictStats() {
  return http("GET", `/meta/district-stats`);
}

export async function listPendingVerifications() {
  return http("GET", `/admin/verifications`);
}
export async function approveUser(pid) {
  return http("POST", `/admin/verifications/${pid}/approve`);
}
export async function rejectUser(pid, reason) {
  return http("POST", `/admin/verifications/${pid}/reject`, { reason: reason || "" });
}
export async function listAdminUsers(filters = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString() ? `?${sp.toString()}` : "";
  return http("GET", `/admin/users${qs}`);
}

// ---------- notifications ----------

export async function listNotifications() {
  return http("GET", `/notifications`);
}
export async function markAllNotificationsRead() {
  return http("POST", `/notifications/read-all`);
}

// ---------- demo reset ----------

export async function resetDemoData() {
  try {
    await http("POST", `/admin/reset-demo-data`);
  } catch {
    // If the caller is not an admin we silently no-op here — the footer
    // button only shows up in a demo, and admins control the real reset.
  }
  emitter.emit("reset");
}

// ---------- WebSocket / subscriptions ----------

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
        try { cb(payload); } catch { /* ignore one subscriber */ }
      });
    },
  };
})();

let _socket = null;
let _reconnectTimer = null;
let _reconnectDelay = 3000; // exponential backoff: 3s, 6s, 12s, 30s max
let _disconnectedSince = null;

function openSocket(token) {
  if (typeof window === "undefined" || !token) return;
  closeSocket();
  try {
    const base = (process.env.REACT_APP_BACKEND_URL || "")
      .replace(/^http/, "ws")
      .replace(/\/+$/, "");
    const ws = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
    _socket = ws;
    ws.onopen = () => {
      // Reset backoff on successful connection
      const wasDisconnected = _disconnectedSince !== null;
      _reconnectDelay = 3000;
      _disconnectedSince = null;
      if (wasDisconnected) {
        emitter.emit("socket:reconnected", {});
      }
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        // Ignore server ping frames
        if (msg.event === "ping") return;
        const data = msg.data || {};
        if (msg.event === "request.status_changed" && data.request) {
          emitter.emit(`request:${data.request.id}`, data.request);
        } else if (msg.event === "request.escalated_to_donors" && data.request) {
          emitter.emit(`request:${data.request.id}`, data.request);
        } else if (msg.event === "bank.incoming_request" && data.request) {
          emitter.emit("bank:incoming", data.request);
        } else if (msg.event === "notification.new") {
          emitter.emit("notification:new", data);
        } else if (msg.event === "stock.updated") {
          emitter.emit("stock:updated", data);
        } else if (msg.event === "bank.stock_changed") {
          emitter.emit("bank:stock_changed", data);
        }
      } catch { /* ignore malformed frame */ }
    };
    ws.onclose = () => {
      _socket = null;
      if (_disconnectedSince === null) _disconnectedSince = Date.now();
      // Exponential backoff reconnect
      if (getToken()) {
        if (_reconnectTimer) clearTimeout(_reconnectTimer);
        _reconnectTimer = setTimeout(() => openSocket(getToken()), _reconnectDelay);
        _reconnectDelay = Math.min(_reconnectDelay * 2, 30000);
      }
      // Fire disconnected event after 5 seconds
      setTimeout(() => {
        if (_disconnectedSince && Date.now() - _disconnectedSince >= 5000) {
          emitter.emit("socket:disconnected", {});
        }
      }, 5100);
    };
  } catch { /* ignore */ }
}

function closeSocket() {
  if (_reconnectTimer) { clearTimeout(_reconnectTimer); _reconnectTimer = null; }
  if (_socket) {
    try { _socket.close(); } catch { /* ignore */ }
    _socket = null;
  }
  _disconnectedSince = null;
}

// Open the socket on module load if we still have a valid token.
if (typeof window !== "undefined") {
  const t = getToken();
  if (t) openSocket(t);
}

export function subscribeToRequest(requestId, cb) {
  return emitter.on(`request:${requestId}`, cb);
}

export function subscribeToStockUpdates(cb) {
  const off1 = emitter.on("stock:updated", cb);
  const off2 = emitter.on("bank:stock_changed", cb);
  return () => { off1(); off2(); };
}

export function subscribeToBankIncoming(cb) {
  return emitter.on("bank:incoming", cb);
}

export async function getBankRadar(bankId) {
  return http("GET", `/banks/${bankId}/radar`);
}
