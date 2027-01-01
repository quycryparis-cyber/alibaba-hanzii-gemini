import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

import worker, { TrafficRoomDO, resolveUserVaultKeys } from '../cloudflare/worker.js';
import { encodeCompactNotebookVault } from '../src/core/vocab_schema.js';

const ROOT = process.cwd();

function createMockSqlStorage() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    exec(query, ...params) {
      const trimmed = String(query).trim();
      if (params.length === 0 && /^(CREATE|DROP|PRAGMA|BEGIN|COMMIT)/i.test(trimmed)) {
        db.exec(trimmed);
        return { toArray: () => [], *[Symbol.iterator]() {} };
      }
      const stmt = db.prepare(trimmed);
      if (/^(SELECT|PRAGMA|WITH)/i.test(trimmed)) {
        const rows = stmt.all(...params);
        return {
          toArray: () => rows,
          *[Symbol.iterator]() {
            yield* rows;
          },
        };
      }
      stmt.run(...params);
      return { toArray: () => [], *[Symbol.iterator]() {} };
    },
  };
}

function createDoHarness(envOverrides = {}) {
  const sql = createMockSqlStorage();
  const ctx = {
    storage: { sql },
    blockConcurrencyWhile(fn) {
      return Promise.resolve(fn());
    },
  };
  const doEnv = {
    HOURLY_VISIT_CAP: '300',
    TZ_OFFSET_HOURS: '7',
    ...envOverrides,
  };
  const doInstance = new TrafficRoomDO(ctx, doEnv);
  const namespace = {
    idFromName(name) {
      return `do:${name}`;
    },
    get(id) {
      assert.equal(id, 'do:global_traffic_v82');
      return {
        fetch(req) {
          return doInstance.fetch(req);
        },
      };
    },
  };
  return { sql, doInstance, namespace };
}

function createMockR2() {
  const store = new Map();
  return {
    store,
    async get(key) {
      const rec = store.get(key);
      if (!rec) return null;
      return {
        httpMetadata: rec.httpMetadata,
        customMetadata: rec.customMetadata,
        async arrayBuffer() {
          return rec.bytes.buffer.slice(rec.bytes.byteOffset, rec.bytes.byteOffset + rec.bytes.byteLength);
        },
      };
    },
    async put(key, val, opts = {}) {
      const bytes = val instanceof Uint8Array ? new Uint8Array(val) : new Uint8Array(val);
      store.set(key, {
        bytes,
        httpMetadata: opts.httpMetadata || {},
        customMetadata: opts.customMetadata || {},
      });
    },
  };
}

test('v8.2.1 wrangler.toml binds TrafficRoomDO SQLite migration & /health reports v8.2.0', async () => {
  const toml = fs.readFileSync(path.join(ROOT, 'cloudflare/wrangler.toml'), 'utf8');
  assert.match(toml, /\[\[durable_objects\.bindings\]\]/);
  assert.match(toml, /name\s*=\s*"TRAFFIC_DO"/);
  assert.match(toml, /class_name\s*=\s*"TrafficRoomDO"/);
  assert.match(toml, /\[\[migrations\]\]/);
  assert.match(toml, /tag\s*=\s*"v1"/);
  assert.match(toml, /new_sqlite_classes\s*=\s*\["TrafficRoomDO"\]/);
  assert.match(toml, /binding\s*=\s*"TRAFFIC_KV"/);
  assert.match(toml, /binding\s*=\s*"TTS_R2"/);
  assert.match(toml, /binding\s*=\s*"IMG_R2"/);

  const { namespace } = createDoHarness();
  const healthWithDo = await (
    await worker.fetch(new Request('https://edge.example/health'), {
      TRAFFIC_DO: namespace,
      ALLOWED_ORIGINS: '*',
    })
  ).json();
  assert.equal(healthWithDo.version, '8.3.0');
  assert.equal(healthWithDo.bindings.do, true);
  assert.ok(healthWithDo.endpoints.includes('POST /api/traffic/leave'));
  assert.equal(typeof healthWithDo.server_now_ms, 'number');
  assert.equal(typeof healthWithDo.reset_in_ms, 'number');

  const healthNoDo = await (
    await worker.fetch(new Request('https://edge.example/health'), { ALLOWED_ORIGINS: '*' })
  ).json();
  assert.equal(healthNoDo.bindings.do, false);
});

test('v8.2.2 TrafficRoomDO multi-isolate enter, F5 idempotency, cap 300 block, sendBeacon leave & TTL prune', async () => {
  const realDateNow = Date.now;
  let fakeNowMs = Date.parse('2027-01-15T10:25:00.000+07:00');
  Date.now = () => fakeNowMs;

  try {
    const { sql, namespace } = createDoHarness({ HOURLY_VISIT_CAP: '300', TZ_OFFSET_HOURS: '7' });
    const envIsolateA = { TRAFFIC_DO: namespace, HOURLY_VISIT_CAP: '300', TZ_OFFSET_HOURS: '7', ALLOWED_ORIGINS: '*' };
    const envIsolateB = { TRAFFIC_DO: namespace, HOURLY_VISIT_CAP: '300', TZ_OFFSET_HOURS: '7', ALLOWED_ORIGINS: '*' };

    const callTraffic = async (env, pathname, method = 'POST', bodyObj = null, contentType = 'application/json') => {
      const init = { method, headers: {} };
      if (bodyObj !== null) {
        init.headers['Content-Type'] = contentType;
        init.body = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
      }
      const resp = await worker.fetch(new Request(`https://edge.example${pathname}`, init), env);
      assert.equal(resp.headers.get('Access-Control-Allow-Origin'), '*');
      return resp.json();
    };

    // 1. User 1 enters via Isolate A
    const e1 = await callTraffic(envIsolateA, '/api/traffic/enter', 'POST', { session_id: 'u_001' });
    assert.equal(e1.admitted, true);
    assert.equal(e1.blocked, false);
    assert.equal(e1.refreshed_without_increment, false);
    assert.equal(e1.hourly_visits, 1);
    assert.equal(e1.online_now, 1);
    assert.equal(e1.hour_slot, '2027011510');
    assert.equal(e1.hour_label, '10h–11h');
    assert.equal(e1.server_now_ms, fakeNowMs);
    assert.equal(e1.reset_in_ms, 35 * 60 * 1000);

    // 2. F5 refresh via Isolate B -> idempotent (count stays 1)
    const e1Refresh = await callTraffic(envIsolateB, '/api/traffic/enter', 'POST', { session_id: 'u_001' });
    assert.equal(e1Refresh.admitted, true);
    assert.equal(e1Refresh.refreshed_without_increment, true);
    assert.equal(e1Refresh.hourly_visits, 1);
    assert.equal(e1Refresh.online_now, 1);

    // 3. User 2 enters via Isolate B -> count = 2, online_now = 2
    const e2 = await callTraffic(envIsolateB, '/api/traffic/enter', 'POST', { session_id: 'u_002' });
    assert.equal(e2.hourly_visits, 2);
    assert.equal(e2.online_now, 2);

    // 4. User 1 leaves via navigator.sendBeacon (text/plain) -> online_now drops immediately to 1
    const leave1 = await callTraffic(
      envIsolateA,
      '/api/traffic/leave',
      'POST',
      JSON.stringify({ session_id: 'u_001' }),
      'text/plain;charset=UTF-8',
    );
    assert.equal(leave1.ok, true);
    assert.equal(leave1.left, true);
    assert.equal(leave1.online_now, 1);
    assert.equal(leave1.hourly_visits, 2);

    const statusAfterLeave1 = await callTraffic(envIsolateB, '/api/traffic/status', 'GET');
    assert.equal(statusAfterLeave1.online_now, 1);
    assert.equal(statusAfterLeave1.hourly_visits, 2);

    // User 2 leaves via application/json -> online_now drops to 0
    const leave2 = await callTraffic(envIsolateB, '/api/traffic/leave', 'POST', { session_id: 'u_002' });
    assert.equal(leave2.online_now, 0);

    // 5. Fill remaining 298 slots (3..300) and verify 301st session is blocked
    for (let i = 3; i <= 300; i += 1) {
      const r = await callTraffic(i % 2 === 0 ? envIsolateA : envIsolateB, '/api/traffic/enter', 'POST', {
        session_id: `u_${String(i).padStart(3, '0')}`,
      });
      assert.equal(r.admitted, true);
      assert.equal(r.hourly_visits, i);
    }

    const blockedRes = await callTraffic(envIsolateA, '/api/traffic/enter', 'POST', { session_id: 'u_301' });
    assert.equal(blockedRes.admitted, false);
    assert.equal(blockedRes.blocked, true);
    assert.equal(blockedRes.hourly_visits, 300);
    assert.equal(blockedRes.hourly_cap, 300);
    assert.equal(blockedRes.retry_minutes, 35);

    // Existing ticket holder u_001 can still re-enter without increment
    const ticketRefresh = await callTraffic(envIsolateB, '/api/traffic/enter', 'POST', { session_id: 'u_001' });
    assert.equal(ticketRefresh.admitted, true);
    assert.equal(ticketRefresh.refreshed_without_increment, true);
    assert.equal(ticketRefresh.hourly_visits, 300);

    // 6. Advance clock by 151s (> 150,000 ms) within same hour -> online_sessions pruned to 0
    fakeNowMs += 151_000;
    const prunedStatus = await callTraffic(envIsolateA, '/api/traffic/status', 'GET');
    assert.equal(prunedStatus.online_now, 0);
    assert.equal(prunedStatus.hourly_visits, 300);
    const activeRows = sql.db.prepare('SELECT COUNT(*) AS cnt FROM online_sessions').get();
    assert.equal(activeRows.cnt, 0);
  } finally {
    Date.now = realDateNow;
  }
});

test('v8.2.3 TrafficRoomDO performs hard hourly reset at UTC+7 :00:00 boundary & purges old rows', async () => {
  const realDateNow = Date.now;
  let fakeNowMs = Date.parse('2027-01-15T10:59:59.000+07:00');
  Date.now = () => fakeNowMs;

  try {
    const { sql, namespace } = createDoHarness({ HOURLY_VISIT_CAP: '2', TZ_OFFSET_HOURS: '7' });
    const env = { TRAFFIC_DO: namespace, HOURLY_VISIT_CAP: '2', TZ_OFFSET_HOURS: '7', ALLOWED_ORIGINS: '*' };

    const e1 = await (
      await worker.fetch(
        new Request('https://edge.example/api/traffic/enter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 'hr_u1' }),
        }),
        env,
      )
    ).json();
    assert.equal(e1.hour_slot, '2027011510');
    assert.equal(e1.hourly_visits, 1);
    assert.equal(e1.reset_in_ms, 1000);

    // Cross into 11:00:00.500+07:00
    fakeNowMs = Date.parse('2027-01-15T11:00:00.500+07:00');

    const hb = await (
      await worker.fetch(
        new Request('https://edge.example/api/traffic/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 'hr_u1' }),
        }),
        env,
      )
    ).json();
    assert.equal(hb.hour_slot, '2027011511');
    assert.equal(hb.hour_label, '11h–12h');
    assert.equal(hb.hourly_visits, 0);
    assert.equal(hb.blocked, false);
    assert.equal(hb.online_now, 1);
    assert.equal(hb.server_now_ms, fakeNowMs);
    assert.equal(hb.reset_in_ms, 3_599_500);

    // Old hour tickets & visits must be deleted from SQLite
    const oldTickets = sql.db.prepare('SELECT COUNT(*) AS cnt FROM hourly_tickets WHERE slot_key = ?').get('2027011510');
    const oldVisits = sql.db.prepare('SELECT COUNT(*) AS cnt FROM hourly_visits WHERE slot_key = ?').get('2027011510');
    assert.equal(oldTickets.cnt, 0);
    assert.equal(oldVisits.cnt, 0);

    // Same user entering in new hour starts fresh count at 1
    const eNewHour = await (
      await worker.fetch(
        new Request('https://edge.example/api/traffic/enter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 'hr_u1' }),
        }),
        env,
      )
    ).json();
    assert.equal(eNewHour.hourly_visits, 1);
    assert.equal(eNewHour.refreshed_without_increment, false);
  } finally {
    Date.now = realDateNow;
  }
});

test('v8.2.4 KV fallback mode supports /api/traffic/leave & cleans up on slot rollover', async () => {
  const realDateNow = Date.now;
  let fakeNowMs = Date.parse('2027-01-16T08:10:00.000+07:00');
  Date.now = () => fakeNowMs;

  try {
    const kv = new Map();
    const env = {
      HOURLY_VISIT_CAP: '5',
      TZ_OFFSET_HOURS: '7',
      ALLOWED_ORIGINS: '*',
      TRAFFIC_KV: {
        async get(k) {
          return kv.has(k) ? kv.get(k) : null;
        },
        async put(k, v) {
          kv.set(k, String(v));
        },
      },
    };

    const enter = await (
      await worker.fetch(
        new Request('https://edge.example/api/traffic/enter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ session_id: 'kv_u1' }),
        }),
        env,
      )
    ).json();
    assert.equal(enter.hourly_visits, 1);
    assert.equal(enter.online_now, 1);

    const leave = await (
      await worker.fetch(
        new Request('https://edge.example/api/traffic/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ session_id: 'kv_u1' }),
        }),
        env,
      )
    ).json();
    assert.equal(leave.ok, true);
    assert.equal(leave.left, true);
    assert.equal(leave.online_now, 0);

    // Rollover to next hour
    fakeNowMs = Date.parse('2027-01-16T09:00:05.000+07:00');
    const st = await (await worker.fetch(new Request('https://edge.example/api/traffic/status'), env)).json();
    assert.equal(st.hour_slot, '2027011609');
    assert.equal(st.hourly_visits, 0);
  } finally {
    Date.now = realDateNow;
  }
});

test('v8.2.5 /api/notebook/vault supports ETag 304 Delta Sync, ?force=1 bypass & VAULT_SECRET legacy migration', async () => {
  const r2 = createMockR2();
  const email = 'vault.user@example.com';

  // CORS exposes ETag & allows If-None-Match
  const optResp = await worker.fetch(
    new Request('https://edge.example/api/notebook/vault', { method: 'OPTIONS' }),
    { IMG_R2: r2, ALLOWED_ORIGINS: '*' },
  );
  assert.match(optResp.headers.get('Access-Control-Allow-Headers') || '', /\bIf-None-Match\b/);
  assert.match(optResp.headers.get('Access-Control-Expose-Headers') || '', /\bETag\b/);

  // Seed legacy vault using DEFAULT_VAULT_SECRET (no VAULT_SECRET in env)
  const compact = encodeCompactNotebookVault([
    { hanzi: '长城', pinyin: 'Chángchéng', sino_vi: 'TRƯỜNG THÀNH', meaning_vi: 'Vạn Lý Trường Thành', note: 'legacy' },
  ]);
  const gz = zlib.gzipSync(JSON.stringify(compact));
  const putResp = await worker.fetch(
    new Request(`https://edge.example/api/notebook/vault?email=${encodeURIComponent(email)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/gzip', 'X-Word-Count': '1' },
      body: gz,
    }),
    { IMG_R2: r2, ALLOWED_ORIGINS: '*' },
  );
  assert.equal(putResp.status, 200);

  const legacyKeys = await resolveUserVaultKeys(email, {});
  const rotatedEnv = { IMG_R2: r2, ALLOWED_ORIGINS: '*', VAULT_SECRET: 'v82-rotated-secret-pepper' };
  const newKeys = await resolveUserVaultKeys(email, rotatedEnv);
  assert.notEqual(legacyKeys.primaryKey, newKeys.primaryKey);
  assert.equal(r2.store.has(legacyKeys.primaryKey), true);
  assert.equal(r2.store.has(newKeys.primaryKey), false);

  // First GET under rotated VAULT_SECRET auto-migrates legacy key -> primaryKey and returns 200 + ETag
  const get1 = await worker.fetch(
    new Request(`https://edge.example/api/notebook/vault?email=${encodeURIComponent(email)}`),
    rotatedEnv,
  );
  assert.equal(get1.status, 200);
  assert.equal(r2.store.has(newKeys.primaryKey), true, 'Zero-Wipe migration must copy legacy vault to new primaryKey');
  const etag = get1.headers.get('ETag');
  assert.ok(etag && etag.startsWith('W/"'), `Expected weak ETag, got ${etag}`);
  assert.equal(get1.headers.get('X-Vault-Word-Count'), '1');
  assert.ok(get1.headers.get('X-Vault-Updated-At'));
  const body1 = await get1.json();
  assert.equal(body1.rows[0][0], '长城');

  // Second GET with matching If-None-Match -> 304 Not Modified
  const get304 = await worker.fetch(
    new Request(`https://edge.example/api/notebook/vault?email=${encodeURIComponent(email)}`, {
      headers: { 'If-None-Match': etag },
    }),
    rotatedEnv,
  );
  assert.equal(get304.status, 304);
  assert.equal(get304.headers.get('ETag'), etag);
  assert.equal(get304.headers.get('X-Vault-Word-Count'), '1');
  assert.ok(get304.headers.get('X-Vault-Updated-At'));
  assert.equal(await get304.text(), '');

  // ?force=1 bypasses ETag 304
  const getForce = await worker.fetch(
    new Request(`https://edge.example/api/notebook/vault?email=${encodeURIComponent(email)}&force=1`, {
      headers: { 'If-None-Match': etag },
    }),
    rotatedEnv,
  );
  assert.equal(getForce.status, 200);
  const bodyForce = await getForce.json();
  assert.equal(bodyForce.rows[0][0], '长城');

  // Stale ETag returns 200
  const getStale = await worker.fetch(
    new Request(`https://edge.example/api/notebook/vault?email=${encodeURIComponent(email)}`, {
      headers: { 'If-None-Match': 'W/"stale|0|0"' },
    }),
    rotatedEnv,
  );
  assert.equal(getStale.status, 200);
});
