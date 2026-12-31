/**
 * HanCidian v5.0.0 — Cloudflare Worker Traffic Guard & Real-Time Presence Counter
 * Pure ES Module · 0 external dependencies · KV Binding: `TRAFFIC_KV`
 *
 * Endpoints:
 *   - POST /api/traffic/enter     : Enforces hard hourly cap (default 300 new visits/hour, TTL 7200s)
 *   - POST /api/traffic/heartbeat : Tracks real-time online sessions (TTL 90s) & returns exact `online_now`
 *   - GET  /api/traffic/status    : Returns live `online_now`, `hourly_visits`, `hourly_cap`, `hour_label`
 *
 * Deploy: `cd cloudflare && npx wrangler deploy`
 */

const DEFAULT_HOURLY_CAP = 300;
const DEFAULT_TZ_OFFSET_HOURS = 7; // Asia/Ho_Chi_Minh (UTC+7)
const HOURLY_COUNTER_TTL_SEC = 7200; // 2 hours
const ONLINE_SESSION_TTL_SEC = 90; // 90 seconds

// Fallback in-memory KV for local testing without Miniflare/Wrangler
const _fallbackKvMap = new Map();

function getKvStore(env) {
  if (env && env.TRAFFIC_KV && typeof env.TRAFFIC_KV.get === 'function') {
    return env.TRAFFIC_KV;
  }
  return {
    async get(key) {
      const rec = _fallbackKvMap.get(key);
      if (!rec) return null;
      if (rec.expiresAt && Date.now() > rec.expiresAt) {
        _fallbackKvMap.delete(key);
        return null;
      }
      return rec.value;
    },
    async put(key, value, opts = {}) {
      const ttlMs = Number(opts?.expirationTtl) > 0 ? Number(opts.expirationTtl) * 1000 : 0;
      _fallbackKvMap.set(key, {
        value: String(value),
        expiresAt: ttlMs ? Date.now() + ttlMs : 0,
      });
    },
    async list({ prefix = '' } = {}) {
      const now = Date.now();
      const keys = [];
      for (const [k, rec] of _fallbackKvMap.entries()) {
        if (rec.expiresAt && now > rec.expiresAt) {
          _fallbackKvMap.delete(k);
          continue;
        }
        if (!prefix || k.startsWith(prefix)) {
          keys.push({ name: k });
        }
      }
      return { keys, list_complete: true };
    },
  };
}

function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
}

function getHourSlotInfo(nowDate = new Date(), tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  const shiftedMs = nowDate.getTime() + tzOffsetHours * 3600 * 1000;
  const d = new Date(shiftedMs);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = d.getUTCHours();
  const nextHour = hour + 1;
  const minutesRemaining = Math.max(1, 60 - d.getUTCMinutes());

  return {
    key: `${year}${month}${day}${pad2(hour)}`,
    label: `${hour}h–${nextHour}h`,
    minutesRemaining,
  };
}

function sanitizeSessionId(raw) {
  const cleaned = String(raw || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildCorsHeaders(request, env) {
  const allowedRaw = String(env?.ALLOWED_ORIGINS || '*').trim();
  const reqOrigin = request.headers.get('Origin') || '';
  let allowOrigin = '*';
  if (allowedRaw !== '*' && reqOrigin) {
    const allowedList = allowedRaw.split(',').map((s) => s.trim()).filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0] || '*';
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
  };
}

function jsonResponse(payload, status, corsHeaders) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

async function countOnlineSessions(kv) {
  let total = 0;
  let cursor = undefined;
  for (let page = 0; page < 10; page += 1) {
    const res = await kv.list({ prefix: 'online:', cursor, limit: 1000 });
    const keys = Array.isArray(res?.keys) ? res.keys : [];
    total += keys.length;
    if (!res || res.list_complete || !res.cursor) break;
    cursor = res.cursor;
  }
  return total;
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const kv = getKvStore(env);
    const hourlyCap = Math.max(1, Math.floor(Number(env?.HOURLY_VISIT_CAP) || DEFAULT_HOURLY_CAP));
    const tzOffset = Number.isFinite(Number(env?.TZ_OFFSET_HOURS))
      ? Number(env.TZ_OFFSET_HOURS)
      : DEFAULT_TZ_OFFSET_HOURS;
    const slot = getHourSlotInfo(new Date(), tzOffset);
    const countKey = `visit_count:${slot.key}`;

    try {
      if (pathname === '/api/traffic/enter' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const sessionId = sanitizeSessionId(body.session_id);
        const ticketKey = `visit_ticket:${slot.key}:${sessionId}`;
        const onlineKey = `online:${sessionId}`;

        const [rawCount, existingTicket] = await Promise.all([
          kv.get(countKey),
          kv.get(ticketKey),
        ]);
        const currentCount = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);

        // Idempotent guard: same session in same hour slot never double-increments
        if (existingTicket) {
          await kv.put(onlineKey, String(Date.now()), { expirationTtl: ONLINE_SESSION_TTL_SEC });
          const onlineNow = Math.max(1, await countOnlineSessions(kv));
          return jsonResponse(
            {
              ok: true,
              admitted: true,
              blocked: false,
              refreshed_without_increment: true,
              hourly_visits: currentCount,
              hourly_cap: hourlyCap,
              online_now: onlineNow,
              hour_slot: slot.key,
              hour_label: slot.label,
              retry_minutes: 0,
            },
            200,
            corsHeaders,
          );
        }

        if (currentCount >= hourlyCap) {
          const onlineNow = Math.max(1, await countOnlineSessions(kv));
          return jsonResponse(
            {
              ok: true,
              admitted: false,
              blocked: true,
              refreshed_without_increment: false,
              hourly_visits: currentCount,
              hourly_cap: hourlyCap,
              online_now: onlineNow,
              hour_slot: slot.key,
              hour_label: slot.label,
              retry_minutes: slot.minutesRemaining,
            },
            200,
            corsHeaders,
          );
        }

        const nextCount = currentCount + 1;
        await Promise.all([
          kv.put(countKey, String(nextCount), { expirationTtl: HOURLY_COUNTER_TTL_SEC }),
          kv.put(ticketKey, '1', { expirationTtl: HOURLY_COUNTER_TTL_SEC }),
          kv.put(onlineKey, String(Date.now()), { expirationTtl: ONLINE_SESSION_TTL_SEC }),
        ]);

        const onlineNow = Math.max(1, await countOnlineSessions(kv));
        return jsonResponse(
          {
            ok: true,
            admitted: true,
            blocked: false,
            refreshed_without_increment: false,
            hourly_visits: nextCount,
            hourly_cap: hourlyCap,
            online_now: onlineNow,
            hour_slot: slot.key,
            hour_label: slot.label,
            retry_minutes: 0,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/traffic/heartbeat' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const sessionId = sanitizeSessionId(body.session_id);
        const onlineKey = `online:${sessionId}`;

        await kv.put(onlineKey, String(Date.now()), { expirationTtl: ONLINE_SESSION_TTL_SEC });
        const [rawCount, onlineCount] = await Promise.all([
          kv.get(countKey),
          countOnlineSessions(kv),
        ]);
        const hourlyVisits = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);
        const onlineNow = Math.max(1, onlineCount);

        return jsonResponse(
          {
            ok: true,
            online_now: onlineNow,
            hourly_visits: hourlyVisits,
            hourly_cap: hourlyCap,
            blocked: hourlyVisits >= hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            retry_minutes: hourlyVisits >= hourlyCap ? slot.minutesRemaining : 0,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/traffic/status' && request.method === 'GET') {
        const [rawCount, onlineCount] = await Promise.all([
          kv.get(countKey),
          countOnlineSessions(kv),
        ]);
        const hourlyVisits = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);
        const onlineNow = Math.max(0, onlineCount);

        return jsonResponse(
          {
            ok: true,
            online_now: onlineNow,
            hourly_visits: hourlyVisits,
            hourly_cap: hourlyCap,
            blocked: hourlyVisits >= hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            retry_minutes: hourlyVisits >= hourlyCap ? slot.minutesRemaining : 0,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/' || pathname === '/health') {
        return jsonResponse(
          {
            ok: true,
            service: 'hancidian-traffic-guard',
            version: '5.0.0',
            hourly_cap: hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            endpoints: [
              'POST /api/traffic/enter',
              'POST /api/traffic/heartbeat',
              'GET /api/traffic/status',
            ],
          },
          200,
          corsHeaders,
        );
      }

      return jsonResponse({ ok: false, error: 'NOT_FOUND', path: pathname }, 404, corsHeaders);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: String(err && err.message ? err.message : err) },
        500,
        corsHeaders,
      );
    }
  },
};
