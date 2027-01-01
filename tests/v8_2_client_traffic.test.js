import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_HEARTBEAT_MS,
  HOURLY_VISIT_CAP,
  _resetTrafficGuardForTests,
  getCurrentHourSlot,
  initTrafficGuard,
} from '../src/services/traffic_guard.js';

function createMemoryWebStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

function createEventBusMock() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) {
        fn(event);
      }
    },
    count(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

function createNavigatorMock(sendBeaconFn) {
  const originalDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const mockNav = {
    onLine: true,
    ...(sendBeaconFn ? { sendBeacon: sendBeaconFn } : {}),
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: mockNav,
  });
  return () => {
    if (originalDesc) {
      Object.defineProperty(globalThis, 'navigator', originalDesc);
    } else {
      delete globalThis.navigator;
    }
  };
}

function installWindowAndDocumentMocks() {
  const winBus = createEventBusMock();
  const docBus = createEventBusMock();

  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  const origWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const origDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');

  const docObj = {
    visibilityState: 'visible',
    addEventListener: docBus.addEventListener,
    removeEventListener: docBus.removeEventListener,
    dispatch: docBus.dispatch,
    count: docBus.count,
  };

  globalThis.addEventListener = winBus.addEventListener;
  globalThis.removeEventListener = winBus.removeEventListener;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      addEventListener: winBus.addEventListener,
      removeEventListener: winBus.removeEventListener,
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: docObj,
  });

  return {
    winBus,
    docBus,
    docObj,
    restore() {
      if (origAdd === undefined) delete globalThis.addEventListener;
      else globalThis.addEventListener = origAdd;
      if (origRemove === undefined) delete globalThis.removeEventListener;
      else globalThis.removeEventListener = origRemove;
      if (origWindowDesc) Object.defineProperty(globalThis, 'window', origWindowDesc);
      else delete globalThis.window;
      if (origDocDesc) Object.defineProperty(globalThis, 'document', origDocDesc);
      else delete globalThis.document;
    },
  };
}

test('v8.2 DEFAULT_HEARTBEAT_MS is 45000ms (45s)', () => {
  assert.equal(DEFAULT_HEARTBEAT_MS, 45000);
});

test('v8.2 sendBeacon sends POST /api/traffic/leave with session_id on pagehide, dedupes beforeunload, resets on pageshow, and destroy() does not fire network', async () => {
  _resetTrafficGuardForTests();
  const env = installWindowAndDocumentMocks();
  const beaconCalls = [];
  const fetchCalls = [];
  const restoreNav = createNavigatorMock((url, body) => {
    beaconCalls.push({ url, body });
    return true;
  });

  const storage = createMemoryWebStorage();
  const session = createMemoryWebStorage();

  const mockFetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        admitted: true,
        blocked: false,
        hourly_visits: 1,
        hourly_cap: 300,
        online_now: 3,
        server_now_ms: Date.now(),
      }),
    };
  };

  try {
    const guard = initTrafficGuard({
      workerUrl: 'https://edge.example.com',
      cap: HOURLY_VISIT_CAP,
      nowProvider: () => new Date(2027, 0, 1, 13, 20, 0).getTime(),
      storage,
      session,
      fetchImpl: mockFetch,
    });

    await new Promise((r) => setTimeout(r, 20));
    const snap = guard.getSnapshot();
    assert.equal(snap.online_now, 3);
    assert.equal(fetchCalls.filter((c) => c.url.endsWith('/api/traffic/enter')).length, 1);

    // 1. Dispatch pagehide -> sendBeacon called once with /api/traffic/leave + session_id
    env.winBus.dispatch('pagehide');
    assert.equal(beaconCalls.length, 1);
    assert.equal(beaconCalls[0].url, 'https://edge.example.com/api/traffic/leave');
    assert.ok(beaconCalls[0].body instanceof Blob);
    const leavePayload1 = JSON.parse(await beaconCalls[0].body.text());
    assert.equal(leavePayload1.session_id, snap.session_id);
    assert.equal(leavePayload1.hour_slot, snap.hour_slot);

    // 2. Subsequent beforeunload in same tab close must NOT duplicate leave beacon
    env.winBus.dispatch('beforeunload');
    assert.equal(beaconCalls.length, 1);

    // 3. pageshow resets the dedupe flag -> next pagehide can fire again
    env.winBus.dispatch('pageshow');
    env.winBus.dispatch('pagehide');
    assert.equal(beaconCalls.length, 2);

    // 4. destroy() removes all listeners & timers and does NOT send /leave
    const leaveFetchesBeforeDestroy = fetchCalls.filter((c) => c.url.endsWith('/api/traffic/leave')).length;
    guard.destroy();
    assert.equal(beaconCalls.length, 2);
    assert.equal(fetchCalls.filter((c) => c.url.endsWith('/api/traffic/leave')).length, leaveFetchesBeforeDestroy);
    assert.equal(env.winBus.count('pagehide'), 0);
    assert.equal(env.winBus.count('beforeunload'), 0);
    assert.equal(env.winBus.count('pageshow'), 0);
    assert.equal(env.winBus.count('storage'), 0);
    assert.equal(env.docBus.count('visibilitychange'), 0);
  } finally {
    restoreNav();
    env.restore();
    _resetTrafficGuardForTests();
  }
});

test('v8.2 fallback fetch(..., { keepalive: true }) fires when navigator.sendBeacon is unavailable, and never fires when activeWorkerUrl is empty', async () => {
  _resetTrafficGuardForTests();
  const env = installWindowAndDocumentMocks();
  const restoreNav = createNavigatorMock(null); // no sendBeacon
  const fetchCalls = [];

  const mockFetch = async (url, init = {}) => {
    fetchCalls.push({
      url: String(url),
      method: init.method,
      keepalive: init.keepalive,
      body: init.body ? JSON.parse(init.body) : null,
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, admitted: true, hourly_visits: 1, online_now: 1 }),
    };
  };

  try {
    const gWorker = initTrafficGuard({
      workerUrl: 'https://edge.example.com',
      nowProvider: () => new Date(2027, 0, 1, 10, 0, 0).getTime(),
      storage: createMemoryWebStorage(),
      session: createMemoryWebStorage(),
      fetchImpl: mockFetch,
    });
    env.winBus.dispatch('pagehide');
    const leaveReqs = fetchCalls.filter((c) => c.url === 'https://edge.example.com/api/traffic/leave');
    assert.equal(leaveReqs.length, 1);
    assert.equal(leaveReqs[0].method, 'POST');
    assert.equal(leaveReqs[0].keepalive, true);
    assert.equal(leaveReqs[0].body.session_id, gWorker.getSnapshot().session_id);
    gWorker.destroy();

    // Local presence mode (activeWorkerUrl === '') must NEVER fire /leave
    const beforeLocalCount = fetchCalls.length;
    const gLocal = initTrafficGuard({
      disableDefaultWorker: true,
      nowProvider: () => new Date(2027, 0, 1, 10, 0, 0).getTime(),
      storage: createMemoryWebStorage(),
      session: createMemoryWebStorage(),
    });
    env.winBus.dispatch('pagehide');
    assert.equal(fetchCalls.length, beforeLocalCount);
    gLocal.destroy();
  } finally {
    restoreNav();
    env.restore();
    _resetTrafficGuardForTests();
  }
});

test('v8.2 Crossing :00 hour boundary (13:59:59 -> 14:00:01) auto-resets hourly_visits and unlocks blocked user at 300 cap', async () => {
  _resetTrafficGuardForTests();
  const env = installWindowAndDocumentMocks();
  const restoreNav = createNavigatorMock(() => true);

  try {
    const startFakeMs = new Date(2027, 0, 1, 13, 59, 59, 700).getTime();
    const realStartMs = Date.now();
    const dynamicNow = () => startFakeMs + (Date.now() - realStartMs);

    const oldSlot = getCurrentHourSlot(new Date(startFakeMs));
    const storage = createMemoryWebStorage();
    storage.setItem('hc_hourly_visits_v5', JSON.stringify({ slot: oldSlot.key, count: 300 }));
    const session = createMemoryWebStorage();

    const snapshots = [];
    const guard = initTrafficGuard({
      disableDefaultWorker: true,
      cap: HOURLY_VISIT_CAP,
      nowProvider: dynamicNow,
      storage,
      session,
      onUpdate: (snap) => snapshots.push(snap),
    });

    // Initially blocked at 13:59:59.700 with 300 visits
    const initial = guard.getSnapshot();
    assert.equal(initial.blocked, true);
    assert.equal(initial.admitted, false);
    assert.equal(initial.hourly_visits, 300);
    assert.equal(initial.hour_slot, oldSlot.key);

    // Wait ~450ms for hourBoundaryTimer (300ms + 50ms buffer) to tick past 14:00:00
    await new Promise((r) => setTimeout(r, 480));

    const afterRollover = guard.getSnapshot();
    const newSlot = getCurrentHourSlot(new Date(2027, 0, 1, 14, 0, 1, 0));
    assert.equal(afterRollover.hour_slot, newSlot.key);
    assert.equal(afterRollover.hour_label, newSlot.label);
    assert.equal(afterRollover.blocked, false);
    assert.equal(afterRollover.admitted, true);
    assert.ok(afterRollover.hourly_visits === 0 || afterRollover.hourly_visits === 1);
    assert.equal(afterRollover.hourly_visits, 1, 'Visible page re-evaluates admission for the new hour slot');
    assert.ok(snapshots.some((s) => s.hour_slot === newSlot.key && s.hourly_visits === 0 && s.blocked === false));

    guard.destroy();
  } finally {
    restoreNav();
    env.restore();
    _resetTrafficGuardForTests();
  }
});

test('v8.2 visibilitychange to visible unlocks across :00 boundary and triggers immediate heartbeat', async () => {
  _resetTrafficGuardForTests();
  const env = installWindowAndDocumentMocks();
  const restoreNav = createNavigatorMock(() => true);

  let fakeNowMs = new Date(2027, 0, 1, 13, 59, 59, 0).getTime();
  const oldSlot = getCurrentHourSlot(new Date(fakeNowMs));
  const storage = createMemoryWebStorage();
  storage.setItem('hc_hourly_visits_v5', JSON.stringify({ slot: oldSlot.key, count: 300 }));
  const session = createMemoryWebStorage();

  const endpoints = [];
  const mockFetch = async (url) => {
    endpoints.push(String(url));
    if (String(url).endsWith('/api/traffic/enter')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          admitted: true,
          blocked: false,
          hourly_visits: 1,
          hourly_cap: 300,
          online_now: 2,
          server_now_ms: fakeNowMs,
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        hourly_visits: 1,
        hourly_cap: 300,
        online_now: 4,
        server_now_ms: fakeNowMs,
      }),
    };
  };

  try {
    env.docObj.visibilityState = 'hidden';
    const guard = initTrafficGuard({
      workerUrl: 'https://edge.example.com',
      cap: HOURLY_VISIT_CAP,
      nowProvider: () => fakeNowMs,
      storage,
      session,
      fetchImpl: mockFetch,
    });

    assert.equal(guard.getSnapshot().blocked, true);

    // Clock advances past 14:00:01 while tab becomes visible
    fakeNowMs = new Date(2027, 0, 1, 14, 0, 1, 0).getTime();
    env.docObj.visibilityState = 'visible';
    env.docObj.dispatch('visibilitychange');

    await new Promise((r) => setTimeout(r, 20));
    const snap = guard.getSnapshot();
    const newSlot = getCurrentHourSlot(new Date(fakeNowMs));
    assert.equal(snap.hour_slot, newSlot.key);
    assert.equal(snap.blocked, false);
    assert.equal(snap.admitted, true);
    assert.equal(snap.hourly_visits, 1);
    assert.equal(snap.online_now, 4);
    assert.ok(endpoints.some((u) => u.endsWith('/api/traffic/enter')));
    assert.ok(endpoints.some((u) => u.endsWith('/api/traffic/heartbeat')));

    guard.destroy();
  } finally {
    restoreNav();
    env.restore();
    _resetTrafficGuardForTests();
  }
});

test('v8.2 F5 refresh preserves refreshed_without_increment: true and never double-counts or re-calls /enter', async () => {
  _resetTrafficGuardForTests();
  const env = installWindowAndDocumentMocks();
  const restoreNav = createNavigatorMock(() => true);

  const fixedNow = () => new Date(2027, 0, 1, 14, 15, 0).getTime();
  const storage = createMemoryWebStorage();
  const session = createMemoryWebStorage();
  const calledPaths = [];

  const mockFetch = async (url) => {
    const pathname = new URL(String(url)).pathname;
    calledPaths.push(pathname);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        admitted: true,
        blocked: false,
        hourly_visits: 1,
        hourly_cap: 300,
        online_now: 2,
      }),
    };
  };

  try {
    // First visit
    const g1 = initTrafficGuard({
      workerUrl: 'https://edge.example.com',
      cap: HOURLY_VISIT_CAP,
      nowProvider: fixedNow,
      storage,
      session,
      fetchImpl: mockFetch,
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(g1.getSnapshot().hourly_visits, 1);
    assert.equal(g1.getSnapshot().refreshed_without_increment, false);
    assert.deepEqual(calledPaths, ['/api/traffic/enter']);
    g1.destroy();

    // F5 refresh with same session + storage
    calledPaths.length = 0;
    const g2 = initTrafficGuard({
      workerUrl: 'https://edge.example.com',
      cap: HOURLY_VISIT_CAP,
      nowProvider: fixedNow,
      storage,
      session,
      fetchImpl: mockFetch,
    });
    await new Promise((r) => setTimeout(r, 15));
    const snap2 = g2.getSnapshot();
    assert.equal(snap2.hourly_visits, 1);
    assert.equal(snap2.refreshed_without_increment, true);
    assert.equal(snap2.blocked, false);
    assert.deepEqual(calledPaths, ['/api/traffic/heartbeat']);
    g2.destroy();
  } finally {
    restoreNav();
    env.restore();
    _resetTrafficGuardForTests();
  }
});
