/**
 * HanCidian v7.0.0 — Real-Time Presence Counter & Anti-Refresh Hourly Traffic Guard
 * 100% Pure ES Module (0 external dependencies, safe in Browser & Node.js 20+).
 *
 * Anti-Refresh Guarantee:
 *   - Checks `sessionStorage.getItem('hc_visit_slot_v5') === slot.key` OR
 *     `localStorage.getItem('hc_visit_ticket_v5') === slot.key`.
 *   - If already holding a ticket for the current hour slot (`YYYYMMDDHH`),
 *     F5 / Ctrl+R refreshes NEVER increment `hourly_visits` (`refreshed_without_increment: true`)
 *     and NEVER call `POST /api/traffic/enter` again!
 *   - New entrants past `cap` (default 300/hour) receive `{ blocked: true, admitted: false, retry_minutes }`,
 *     while already-ticketed users continue smoothly without interruption.
 *
 * Online Presence:
 *   - Defaults to `resolveEffectiveWorkerUrl` in Browser (or when `fetchImpl` / explicit `workerUrl` is provided),
 *     calling `/api/traffic/enter` once per hour slot & `/api/traffic/heartbeat` every 120s
 *     (skipping hidden tabs via `document.visibilityState === 'hidden'`).
 *   - Preserves offline/local `BroadcastChannel('hancidian_presence_v5')` + `localStorage` fallback cleanly.
 */

import { resolveEffectiveWorkerUrl } from '../core/runtime_config.js';

export const HOURLY_VISIT_CAP = 300;
export const DEFAULT_HEARTBEAT_MS = 120000;

const SESSION_SLOT_KEY = 'hc_visit_slot_v5';
const LOCAL_TICKET_KEY = 'hc_visit_ticket_v5';
const LOCAL_HOURLY_COUNT_KEY = 'hc_hourly_visits_v5';
const LOCAL_PEERS_KEY = 'hc_presence_peers_v5';
const SESSION_ID_KEY = 'hc_session_id_v5';
const PRESENCE_CHANNEL_NAME = 'hancidian_presence_v5';

const LOCAL_PEER_TTL_MS = 240000;

// In-memory storage fallbacks for Node.js environments without Web Storage
const _memLocal = new Map();
const _memSession = new Map();

export function _resetTrafficGuardForTests() {
  _memLocal.clear();
  _memSession.clear();
}

function createStorageAdapter(explicitStorage, globalPropName, fallbackMap) {
  function resolveBackend() {
    if (explicitStorage) return explicitStorage;
    try {
      if (typeof globalThis !== 'undefined' && globalThis[globalPropName]) {
        return globalThis[globalPropName];
      }
    } catch {
      // ignore restricted storage access
    }
    return null;
  }

  return {
    getItem(key) {
      const backend = resolveBackend();
      if (backend) {
        try {
          return backend.getItem(key);
        } catch {
          // fallback
        }
      }
      return fallbackMap.has(key) ? fallbackMap.get(key) : null;
    },
    setItem(key, value) {
      const str = String(value);
      const backend = resolveBackend();
      if (backend) {
        try {
          backend.setItem(key, str);
          return true;
        } catch {
          // fallback
        }
      }
      fallbackMap.set(key, str);
      return true;
    },
    removeItem(key) {
      const backend = resolveBackend();
      if (backend) {
        try {
          backend.removeItem(key);
          return true;
        } catch {
          // fallback
        }
      }
      fallbackMap.delete(key);
      return true;
    },
  };
}

function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
}

/**
 * Computes current hourly traffic slot (`0h–1h` .. `23h–24h`).
 * Returns `{ key: 'YYYYMMDDHH', label: '18h–19h', minutesRemaining, hour, nextHour }`.
 */
export function getCurrentHourSlot(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const year = d.getFullYear();
  const month = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  const hour = d.getHours();
  const nextHour = hour + 1;
  const minutesRemaining = Math.max(1, 60 - d.getMinutes());

  return {
    key: `${year}${month}${day}${pad2(hour)}`,
    label: `${hour}h–${nextHour}h`,
    minutesRemaining,
    hour,
    nextHour,
  };
}

function generateSessionId() {
  const rand = Math.random().toString(36).slice(2, 10);
  return `hcs_${Date.now().toString(36)}_${rand}`;
}

function normalizeWorkerUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function isPageHidden() {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function isNavigatorOnline() {
  if (typeof navigator === 'undefined') return true;
  if (typeof navigator.onLine === 'boolean') return navigator.onLine;
  return true;
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Initializes the Anti-Refresh Hourly Traffic Guard & Real-Time Online Counter.
 * Returns `{ getSnapshot(), destroy(), setWorkerUrl(url) }`.
 */
export function initTrafficGuard({
  workerUrl = '',
  disableDefaultWorker = false,
  cap = HOURLY_VISIT_CAP,
  onUpdate = null,
  nowProvider = null,
  storage = null,
  session = null,
  fetchImpl = null,
  heartbeatIntervalMs = DEFAULT_HEARTBEAT_MS,
} = {}) {
  const hourlyCap = Math.max(1, Math.floor(Number(cap) || HOURLY_VISIT_CAP));
  const getNowDate = typeof nowProvider === 'function' ? () => new Date(nowProvider()) : () => new Date();
  const localStore = createStorageAdapter(storage, 'localStorage', _memLocal);
  const sessionStore = createStorageAdapter(session, 'sessionStorage', _memSession);

  const isBrowserRuntime = typeof window !== 'undefined' && typeof document !== 'undefined';
  const explicitUrl = normalizeWorkerUrl(workerUrl);
  const shouldUseDefaultWorker =
    !explicitUrl &&
    !disableDefaultWorker &&
    (isBrowserRuntime || typeof fetchImpl === 'function');
  let activeWorkerUrl = explicitUrl
    ? resolveEffectiveWorkerUrl({ workerUrl: explicitUrl })
    : shouldUseDefaultWorker
      ? resolveEffectiveWorkerUrl({})
      : '';
  let destroyed = false;
  let heartbeatTimer = null;
  let channel = null;
  let unloadHandler = null;
  let storageHandler = null;

  // Reuse per-tab session ID across F5 refreshes inside same tab
  let sessionId = sessionStore.getItem(SESSION_ID_KEY);
  if (!sessionId) {
    sessionId = generateSessionId();
    sessionStore.setItem(SESSION_ID_KEY, sessionId);
  }

  const activePeers = new Map();
  const slot = getCurrentHourSlot(getNowDate());

  const state = {
    ok: true,
    admitted: true,
    blocked: false,
    refreshed_without_increment: false,
    hourly_visits: 0,
    hourly_cap: hourlyCap,
    online_now: 1,
    hour_slot: slot.key,
    hour_label: slot.label,
    retry_minutes: 0,
    session_id: sessionId,
    mode: activeWorkerUrl ? 'cloudflare_worker' : 'local_presence',
    worker_url: activeWorkerUrl,
    updated_at: getNowDate().toISOString(),
  };

  function emitUpdate() {
    state.updated_at = getNowDate().toISOString();
    if (typeof onUpdate === 'function') {
      try {
        onUpdate(getSnapshot());
      } catch {
        // never let UI callback crash traffic guard
      }
    }
  }

  function readLocalHourlyCount(slotKey) {
    const rec = safeParseJson(localStore.getItem(LOCAL_HOURLY_COUNT_KEY), null);
    if (rec && rec.slot === slotKey && Number.isFinite(Number(rec.count))) {
      return Math.max(0, Math.floor(Number(rec.count)));
    }
    return 0;
  }

  function writeLocalHourlyCount(slotKey, count) {
    localStore.setItem(
      LOCAL_HOURLY_COUNT_KEY,
      JSON.stringify({ slot: slotKey, count: Math.max(0, Math.floor(Number(count) || 0)) }),
    );
  }

  function hasValidTicketForSlot(slotKey) {
    return (
      sessionStore.getItem(SESSION_SLOT_KEY) === slotKey ||
      localStore.getItem(LOCAL_TICKET_KEY) === slotKey
    );
  }

  function grantTicketForSlot(slotKey) {
    sessionStore.setItem(SESSION_SLOT_KEY, slotKey);
    localStore.setItem(LOCAL_TICKET_KEY, slotKey);
  }

  function revokeTicketForSlot(slotKey) {
    if (sessionStore.getItem(SESSION_SLOT_KEY) === slotKey) {
      sessionStore.removeItem(SESSION_SLOT_KEY);
    }
    if (localStore.getItem(LOCAL_TICKET_KEY) === slotKey) {
      localStore.removeItem(LOCAL_TICKET_KEY);
    }
  }

  function pruneAndSyncLocalPeers(registerSelf = true) {
    const nowMs = getNowDate().getTime();
    const storedPeers = safeParseJson(localStore.getItem(LOCAL_PEERS_KEY), {});
    const merged = {};

    for (const [id, ts] of Object.entries(storedPeers)) {
      const nTs = Number(ts) || 0;
      if (nowMs - nTs <= LOCAL_PEER_TTL_MS) {
        merged[id] = nTs;
        activePeers.set(id, nTs);
      }
    }

    for (const [id, ts] of activePeers.entries()) {
      if (nowMs - ts > LOCAL_PEER_TTL_MS) {
        activePeers.delete(id);
      } else {
        merged[id] = Math.max(merged[id] || 0, ts);
      }
    }

    if (registerSelf && !destroyed) {
      merged[sessionId] = nowMs;
      activePeers.set(sessionId, nowMs);
    } else {
      delete merged[sessionId];
      activePeers.delete(sessionId);
    }

    localStore.setItem(LOCAL_PEERS_KEY, JSON.stringify(merged));
    if (!activeWorkerUrl) {
      state.online_now = Math.max(1, Object.keys(merged).length);
    }
  }

  function getFetch() {
    if (typeof fetchImpl === 'function') return fetchImpl;
    if (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function') {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  }

  async function callWorkerEnter(currentSlot) {
    const fetcher = getFetch();
    if (!activeWorkerUrl || !fetcher || destroyed) return;
    if (!fetchImpl && !isNavigatorOnline()) return;
    try {
      const resp = await fetcher(`${activeWorkerUrl}/api/traffic/enter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          hour_slot: currentSlot.key,
          cap: hourlyCap,
        }),
      });
      if (!resp || !resp.ok || destroyed) return;
      const data = await resp.json();
      if (!data || typeof data !== 'object' || destroyed) return;

      const visits = Number(data.hourly_visits);
      const online = Number(data.online_now);
      const serverCap = Number(data.hourly_cap);

      if (Number.isFinite(visits)) {
        state.hourly_visits = visits;
        writeLocalHourlyCount(currentSlot.key, visits);
      }
      if (Number.isFinite(online) && online >= 1) {
        state.online_now = Math.floor(online);
      }
      if (Number.isFinite(serverCap) && serverCap > 0) {
        state.hourly_cap = Math.floor(serverCap);
      }
      if (data.hour_label) state.hour_label = String(data.hour_label);

      if (data.blocked === true || data.admitted === false) {
        state.blocked = true;
        state.admitted = false;
        state.retry_minutes = Math.max(1, Number(data.retry_minutes) || currentSlot.minutesRemaining);
        revokeTicketForSlot(currentSlot.key);
      } else {
        state.blocked = false;
        state.admitted = true;
        state.retry_minutes = 0;
        grantTicketForSlot(currentSlot.key);
      }
      emitUpdate();
    } catch {
      // Keep local estimate intact on transient network failure
    }
  }

  async function callWorkerHeartbeat() {
    const fetcher = getFetch();
    if (!activeWorkerUrl || !fetcher || destroyed) return;
    if (isPageHidden()) return;
    if (!fetchImpl && !isNavigatorOnline()) return;
    const currentSlot = getCurrentHourSlot(getNowDate());
    try {
      const resp = await fetcher(`${activeWorkerUrl}/api/traffic/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          hour_slot: currentSlot.key,
        }),
      });
      if (!resp || !resp.ok || destroyed) return;
      const data = await resp.json();
      if (!data || typeof data !== 'object' || destroyed) return;

      if (Number.isFinite(Number(data.online_now))) {
        state.online_now = Math.max(1, Math.floor(Number(data.online_now)));
      }
      if (Number.isFinite(Number(data.hourly_visits))) {
        state.hourly_visits = Math.max(0, Math.floor(Number(data.hourly_visits)));
        writeLocalHourlyCount(currentSlot.key, state.hourly_visits);
      }
      if (Number.isFinite(Number(data.hourly_cap)) && Number(data.hourly_cap) > 0) {
        state.hourly_cap = Math.floor(Number(data.hourly_cap));
      }
      state.hour_slot = currentSlot.key;
      state.hour_label = String(data.hour_label || currentSlot.label);
      if (state.blocked) {
        state.retry_minutes = Math.max(1, Number(data.retry_minutes) || currentSlot.minutesRemaining);
      }
      emitUpdate();
    } catch {
      // Silent retry on next heartbeat
    }
  }

  function evaluateAdmission(currentSlot, allowWorkerEnter = true) {
    state.hour_slot = currentSlot.key;
    state.hour_label = currentSlot.label;

    if (hasValidTicketForSlot(currentSlot.key)) {
      // Anti-Refresh Guarantee: F5 NEVER increments counter & NEVER calls /api/traffic/enter!
      grantTicketForSlot(currentSlot.key);
      const currentCount = Math.max(1, readLocalHourlyCount(currentSlot.key));
      state.admitted = true;
      state.blocked = false;
      state.refreshed_without_increment = true;
      state.hourly_visits = currentCount;
      state.retry_minutes = 0;
      return { calledEnter: false };
    }

    const existingCount = readLocalHourlyCount(currentSlot.key);
    if (existingCount >= hourlyCap) {
      state.admitted = false;
      state.blocked = true;
      state.refreshed_without_increment = false;
      state.hourly_visits = existingCount;
      state.retry_minutes = currentSlot.minutesRemaining;
      return { calledEnter: false };
    }

    const nextCount = existingCount + 1;
    writeLocalHourlyCount(currentSlot.key, nextCount);
    grantTicketForSlot(currentSlot.key);
    state.admitted = true;
    state.blocked = false;
    state.refreshed_without_increment = false;
    state.hourly_visits = nextCount;
    state.retry_minutes = 0;

    if (allowWorkerEnter && activeWorkerUrl) {
      void callWorkerEnter(currentSlot);
      return { calledEnter: true };
    }
    return { calledEnter: false };
  }

  function setupLocalBroadcastChannel() {
    if (typeof globalThis === 'undefined' || typeof globalThis.BroadcastChannel !== 'function') return;
    try {
      channel = new globalThis.BroadcastChannel(PRESENCE_CHANNEL_NAME);
      channel.onmessage = (ev) => {
        if (destroyed) return;
        const msg = ev?.data;
        if (!msg || typeof msg !== 'object' || !msg.sessionId || msg.sessionId === sessionId) return;
        if (msg.type === 'ping') {
          activePeers.set(msg.sessionId, getNowDate().getTime());
          pruneAndSyncLocalPeers(true);
          try {
            channel.postMessage({ type: 'pong', sessionId, ts: getNowDate().getTime() });
          } catch {
            // ignore closed channel
          }
          emitUpdate();
        } else if (msg.type === 'pong') {
          activePeers.set(msg.sessionId, getNowDate().getTime());
          pruneAndSyncLocalPeers(true);
          emitUpdate();
        } else if (msg.type === 'bye') {
          activePeers.delete(msg.sessionId);
          pruneAndSyncLocalPeers(true);
          emitUpdate();
        }
      };
      channel.postMessage({ type: 'ping', sessionId, ts: getNowDate().getTime() });
    } catch {
      channel = null;
    }
  }

  function startHeartbeatLoop() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    const interval = Math.max(5000, Number(heartbeatIntervalMs) || DEFAULT_HEARTBEAT_MS);
    heartbeatTimer = setInterval(() => {
      if (destroyed) return;
      if (isPageHidden()) return;
      const nowSlot = getCurrentHourSlot(getNowDate());
      const slotChanged = nowSlot.key !== state.hour_slot;
      if (slotChanged) {
        evaluateAdmission(nowSlot, true);
      } else if (state.blocked) {
        state.retry_minutes = nowSlot.minutesRemaining;
      }

      if (activeWorkerUrl) {
        void callWorkerHeartbeat();
      } else {
        pruneAndSyncLocalPeers(true);
        if (channel) {
          try {
            channel.postMessage({ type: 'ping', sessionId, ts: getNowDate().getTime() });
          } catch {
            // ignore
          }
        }
        emitUpdate();
      }
    }, interval);
    // Prevent background timer from keeping Node.js test/CLI processes alive
    if (heartbeatTimer && typeof heartbeatTimer.unref === 'function') {
      heartbeatTimer.unref();
    }
  }

  // Initial admission + presence registration
  const { calledEnter } = evaluateAdmission(slot, true);
  pruneAndSyncLocalPeers(true);
  setupLocalBroadcastChannel();

  if (activeWorkerUrl && !calledEnter) {
    // Already held ticket (F5 refresh): send heartbeat ONLY, NEVER /enter!
    void callWorkerHeartbeat();
  }

  startHeartbeatLoop();

  // Browser tab lifecycle hooks (safe no-op on Node.js)
  if (typeof globalThis !== 'undefined' && typeof globalThis.addEventListener === 'function') {
    unloadHandler = () => {
      if (channel) {
        try {
          channel.postMessage({ type: 'bye', sessionId });
        } catch {
          // ignore
        }
      }
      pruneAndSyncLocalPeers(false);
    };
    storageHandler = (ev) => {
      if (destroyed) return;
      if (ev?.key === LOCAL_PEERS_KEY || ev?.key === LOCAL_HOURLY_COUNT_KEY) {
        pruneAndSyncLocalPeers(true);
        const curSlot = getCurrentHourSlot(getNowDate());
        const latestCount = readLocalHourlyCount(curSlot.key);
        if (!activeWorkerUrl && latestCount > state.hourly_visits) {
          state.hourly_visits = latestCount;
        }
        emitUpdate();
      }
    };
    try {
      globalThis.addEventListener('pagehide', unloadHandler);
      globalThis.addEventListener('beforeunload', unloadHandler);
      globalThis.addEventListener('storage', storageHandler);
    } catch {
      // ignore non-browser event targets
    }
  }

  emitUpdate();

  function getSnapshot() {
    return { ...state };
  }

  function setWorkerUrl(nextUrl) {
    if (destroyed) return getSnapshot();
    const rawClean = normalizeWorkerUrl(nextUrl);
    const cleaned = rawClean
      ? resolveEffectiveWorkerUrl({ workerUrl: rawClean })
      : '';
    if (cleaned === activeWorkerUrl) return getSnapshot();
    activeWorkerUrl = cleaned;
    state.worker_url = activeWorkerUrl;
    state.mode = activeWorkerUrl ? 'cloudflare_worker' : 'local_presence';
    if (activeWorkerUrl) {
      void callWorkerHeartbeat();
    } else {
      pruneAndSyncLocalPeers(true);
    }
    emitUpdate();
    return getSnapshot();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (channel) {
      try {
        channel.postMessage({ type: 'bye', sessionId });
        channel.close();
      } catch {
        // ignore
      }
      channel = null;
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.removeEventListener === 'function') {
      try {
        if (unloadHandler) {
          globalThis.removeEventListener('pagehide', unloadHandler);
          globalThis.removeEventListener('beforeunload', unloadHandler);
        }
        if (storageHandler) {
          globalThis.removeEventListener('storage', storageHandler);
        }
      } catch {
        // ignore
      }
    }
    pruneAndSyncLocalPeers(false);
  }

  return {
    getSnapshot,
    destroy,
    setWorkerUrl,
  };
}
