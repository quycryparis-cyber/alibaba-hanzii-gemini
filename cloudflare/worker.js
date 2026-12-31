/**
 * HanCidian v6.0.0 — Cloudflare Worker Traffic Guard, CORS-Safe Auto-Translate & Neural TTS Proxy
 * Pure ES Module · 0 external dependencies · KV Binding: `TRAFFIC_KV`
 *
 * Endpoints:
 *   - POST /api/traffic/enter     : Enforces hard hourly cap (default 300 new visits/hour, TTL 7200s)
 *   - POST /api/traffic/heartbeat : Tracks real-time online sessions (TTL 90s) & returns exact `online_now`
 *   - GET  /api/traffic/status    : Returns live `online_now`, `hourly_visits`, `hourly_cap`, `hour_label`
 *   - GET/POST /api/translate     : CORS-safe bidirectional forwarder to Google Translate (`client=gtx`)
 *   - GET/POST /api/tts           : CORS-safe Mandarin Neural/MP3 audio proxy (`voice=female|male`, `rate`)
 *
 * Deploy: `cd cloudflare && npx wrangler deploy`
 */

const DEFAULT_HOURLY_CAP = 300;
const DEFAULT_TZ_OFFSET_HOURS = 7; // Asia/Ho_Chi_Minh (UTC+7)
const HOURLY_COUNTER_TTL_SEC = 7200; // 2 hours
const ONLINE_SESSION_TTL_SEC = 90; // 90 seconds

const NEURAL_VOICE_MAP = Object.freeze({
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural',
});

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

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeTtsVoice(rawVoice) {
  const s = String(rawVoice || '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'nam' || s === 'zh-cn-yunxineural') {
    return { gender: 'male', voiceId: NEURAL_VOICE_MAP.male };
  }
  return { gender: 'female', voiceId: NEURAL_VOICE_MAP.female };
}

function parseTtsRate(rawRate) {
  const str = String(rawRate ?? '').trim();
  if (!str) return { numeric: 0.92, percent: '-8%' };
  if (/^[+-]?\d+%$/.test(str)) {
    const pct = Math.max(-50, Math.min(50, Number.parseInt(str, 10) || 0));
    const numeric = Number(Math.max(0.5, Math.min(1.5, 1 + pct / 100)).toFixed(2));
    return { numeric, percent: `${pct >= 0 ? '+' : ''}${pct}%` };
  }
  const num = Number(str);
  const clamped = Number.isFinite(num) && num > 0 ? Number(Math.max(0.5, Math.min(1.5, num)).toFixed(2)) : 0.92;
  const pct = Math.round((clamped - 1) * 100);
  return { numeric: clamped, percent: `${pct >= 0 ? '+' : ''}${pct}%` };
}

async function handleTranslateRoute(request, url, corsHeaders) {
  const body = request.method === 'POST' ? await readJsonBody(request) : {};
  const rawText = String(body.text ?? body.q ?? url.searchParams.get('text') ?? url.searchParams.get('q') ?? '').trim();
  if (!rawText) {
    return jsonResponse({ ok: false, error: 'MISSING_TEXT' }, 400, corsHeaders);
  }
  const clippedText = rawText.slice(0, 4000);
  const dir = String(body.direction ?? url.searchParams.get('direction') ?? '').trim().toLowerCase();

  let sl = String(body.sl ?? url.searchParams.get('sl') ?? '').trim();
  let tl = String(body.tl ?? url.searchParams.get('tl') ?? '').trim();
  if (!sl || !tl) {
    if (dir === 'zh-vi') {
      sl = sl || 'zh-CN';
      tl = tl || 'vi';
    } else if (dir === 'vi-zh') {
      sl = sl || 'vi';
      tl = tl || 'zh-CN';
    } else {
      sl = sl || 'auto';
      tl = tl || 'vi';
    }
  }

  const upstreamUrl =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=rm&q=${encodeURIComponent(clippedText)}`;

  const upstreamResp = await fetch(upstreamUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'application/json,text/plain,*/*',
    },
  });

  if (!upstreamResp.ok) {
    return jsonResponse(
      { ok: false, error: `UPSTREAM_HTTP_${upstreamResp.status}` },
      502,
      corsHeaders,
    );
  }

  const data = await upstreamResp.json();
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const translatedParts = [];
  let targetRoman = '';
  let sourceRoman = '';
  for (const row of segments) {
    if (!Array.isArray(row)) continue;
    if (typeof row[0] === 'string' && row[0]) translatedParts.push(row[0]);
    if (typeof row[2] === 'string' && row[2]) targetRoman = row[2];
    if (typeof row[3] === 'string' && row[3]) sourceRoman = row[3];
  }
  const translation = translatedParts.join('').trim();
  if (!translation) {
    return jsonResponse({ ok: false, error: 'EMPTY_TRANSLATION' }, 502, corsHeaders);
  }

  const detectedSl = typeof data?.[2] === 'string' ? data[2] : sl;
  const pinyin = /^zh/i.test(tl) ? targetRoman : sourceRoman;

  return jsonResponse(
    {
      ok: true,
      source: 'google_gtx',
      sl,
      tl,
      detected_sl: detectedSl,
      translation,
      pinyin: String(pinyin || '').trim(),
    },
    200,
    corsHeaders,
  );
}

async function handleTtsRoute(request, url, env, corsHeaders) {
  const body = request.method === 'POST' ? await readJsonBody(request) : {};
  const rawText = String(body.text ?? url.searchParams.get('text') ?? '').trim();
  if (!rawText) {
    return jsonResponse({ ok: false, error: 'MISSING_TEXT' }, 400, corsHeaders);
  }
  const text = rawText.slice(0, 500);
  const rawVoice = body.voice ?? body.speaker ?? body.gender ?? url.searchParams.get('voice') ?? url.searchParams.get('gender') ?? 'female';
  const { gender, voiceId } = normalizeTtsVoice(rawVoice);
  const rate = parseTtsRate(body.rate ?? url.searchParams.get('rate'));

  const audioCorsHeaders = {
    ...corsHeaders,
    'Content-Type': 'audio/mpeg',
    'Cache-Control': 'public, max-age=86400',
    'X-Voice-Id': voiceId,
    'X-Voice-Gender': gender,
  };

  // Option A: Official Azure Neural TTS if Worker secret `AZURE_TTS_KEY` + `AZURE_TTS_REGION` configured
  if (env?.AZURE_TTS_KEY && env?.AZURE_TTS_REGION) {
    const region = String(env.AZURE_TTS_REGION).trim();
    const ssml =
      `<speak version="1.0" xml:lang="zh-CN">` +
      `<voice xml:lang="zh-CN" name="${voiceId}">` +
      `<prosody rate="${rate.percent}">${escapeXml(text)}</prosody>` +
      `</voice></speak>`;
    const azureResp = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': String(env.AZURE_TTS_KEY),
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'HanCidian-v6',
      },
      body: ssml,
    });
    if (azureResp.ok) {
      const buf = await azureResp.arrayBuffer();
      return new Response(buf, { status: 200, headers: audioCorsHeaders });
    }
  }

  // Option B: Custom Neural TTS upstream URL if configured via Worker env `TTS_UPSTREAM_URL`
  if (env?.TTS_UPSTREAM_URL) {
    const customBase = String(env.TTS_UPSTREAM_URL).trim().replace(/\/+$/, '');
    const customResp = await fetch(customBase, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice: voiceId, gender, rate: rate.percent }),
    });
    if (customResp.ok) {
      const buf = await customResp.arrayBuffer();
      return new Response(buf, { status: 200, headers: audioCorsHeaders });
    }
  }

  // Option C (Default 0-Key): Clean CORS-safe MP3 audio proxy via Google Translate TTS
  const ttsSpeed = rate.numeric < 0.82 ? '0.6' : '1';
  const upstreamUrl =
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=zh-CN` +
    `&ttsspeed=${encodeURIComponent(ttsSpeed)}&q=${encodeURIComponent(text)}`;

  const ttsResp = await fetch(upstreamUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Referer: 'https://translate.google.com/',
    },
  });

  if (!ttsResp.ok) {
    return jsonResponse(
      { ok: false, error: `TTS_UPSTREAM_HTTP_${ttsResp.status}` },
      502,
      corsHeaders,
    );
  }

  const audioBuf = await ttsResp.arrayBuffer();
  return new Response(audioBuf, { status: 200, headers: audioCorsHeaders });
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

      if (pathname === '/api/translate' && (request.method === 'GET' || request.method === 'POST')) {
        return await handleTranslateRoute(request, url, corsHeaders);
      }

      if (pathname === '/api/tts' && (request.method === 'GET' || request.method === 'POST')) {
        return await handleTtsRoute(request, url, env, corsHeaders);
      }

      if (pathname === '/' || pathname === '/health') {
        return jsonResponse(
          {
            ok: true,
            service: 'hancidian-traffic-guard',
            version: '6.0.0',
            hourly_cap: hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            endpoints: [
              'POST /api/traffic/enter',
              'POST /api/traffic/heartbeat',
              'GET /api/traffic/status',
              'GET /api/translate',
              'POST /api/translate',
              'GET /api/tts',
              'POST /api/tts',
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
