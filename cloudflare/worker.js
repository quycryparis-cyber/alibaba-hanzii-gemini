/**
 * HanCidian v8.3.0 — Cloudflare Edge Worker
 * Pure ES Module · 0 external dependencies (no `cloudflare:workers` import for Node test compatibility)
 * Bindings:
 *   - `TRAFFIC_DO` : SQLite Durable Object (`TrafficRoomDO`) for exact online_now & UTC+7 hourly reset
 *   - `TRAFFIC_KV` : KV Namespace (`HANCIDIAN_TRAFFIC_KV`) fallback with 5-min write throttle & try/catch quota guard
 *   - `TTS_R2`     : R2 Bucket (`hancidian-audio`) read-through & write-through MP3 cache
 *   - `IMG_R2`     : R2 Bucket (`hancidian-images`) 100% Real-Photo WebP vault (`photos/`, `real_idx/`, `real_packs/`)
 *                    + Etymology v8.3 assets (`etymology_v83/fonts/`, `etymology_v83/svg_packs/`, `etymology_v83/manifest.json`)
 *                    + private Secret-Path Compressed User Notebook Vault (`user_vaults/v1/<hmac>/notebook.json.gz`)
 *
 * Endpoints:
 *   - GET/POST     /api/tts                       : True Microsoft Edge Neural TTS (`zh-CN-XiaoxiaoNeural` & `zh-CN-YunxiNeural`)
 *                                                   via WebSocket (`Sec-MS-GEC v2`), backed by Edge Cache + R2 `TTS_R2`
 *   - GET/POST     /api/translate                 : CORS-safe Google Translate (`single text` OR batched `items[] <= 12` 1:1)
 *   - GET          /api/vocab-image               : 100% Real-Photo vocabulary image via R2 (`photos/` + `real_packs/` + write-through)
 *   - GET          /api/vocab-image/stats         : Real-Photo vault statistics (`real_manifest.json` from `IMG_R2`)
 *   - GET          /api/script-font/:filename     : Paleographic script fonts (`etymology_v83/fonts/*`, woff2/ttf, ETag 304)
 *   - GET          /api/etymology/svg-pack/:pack  : Sharded etymology SVG packs (`etymology_v83/svg_packs/<hex>.json`, ETag 304)
 *   - GET          /api/etymology/stats           : Etymology v8.3 manifest (`etymology_v83/manifest.json`)
 *   - GET/PUT/POST /api/notebook/vault            : Secret-Path HMAC-SHA256 gzipped user notebook vault (ETag 304 + Zero-Wipe + migration)
 *   - GET          /api/image-search              : Multi-source web image resolver (Wikidata P18 -> Wikipedia zh/en/vi -> Commons -> Openverse)
 *   - GET          /api/image-proxy               : SSRF-proof HTTPS allowlisted image proxy (7d Edge Cache, <= 5 MB, image/* only)
 *   - POST         /api/traffic/enter|heartbeat|leave, GET /api/traffic/status : DO SQLite + KV fallback traffic guard
 *   - GET          /health                        : Service diagnostics & binding status
 */

const DEFAULT_HOURLY_CAP = 300;
const DEFAULT_TZ_OFFSET_HOURS = 7; // Asia/Ho_Chi_Minh (UTC+7)
const HOURLY_COUNTER_TTL_SEC = 7200;
const ONLINE_SESSION_TTL_SEC = 180;
const DO_ONLINE_TTL_MS = 150_000;
const KV_WRITE_THROTTLE_MS = 5 * 60 * 1000; // Protect CF Free 1,000 KV writes/day

const NEURAL_VOICE_MAP = Object.freeze({
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural',
});

// Microsoft Edge Neural TTS constants (edge-tts 7.4.2 protocol)
const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM_FULL_VERSION = '143.0.3650.75';
const EDGE_CHROMIUM_MAJOR = '143';
const EDGE_SEC_MS_GEC_VERSION = `2-${EDGE_CHROMIUM_FULL_VERSION}`;
const EDGE_TTS_ENDPOINT =
  `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}`;
const EDGE_USER_AGENT =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ` +
  `Chrome/${EDGE_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${EDGE_CHROMIUM_MAJOR}.0.0.0`;

const IMAGE_PROXY_ALLOWED_HOSTS = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
  'live.staticflickr.com',
  'images.unsplash.com',
  'cdn.pixabay.com',
  'pixabay.com',
  'api.openverse.org',
  'i.imgur.com',
]);

const WIKIMEDIA_USER_AGENT = 'HanCidian/8.1 (https://quycryparis-cyber.github.io/alibaba-hanzii-gemini/; quycryparis@gmail.com)';

// =============================================================================
// Bit-Exact Edge-TTS 7.4.2 Sec-MS-GEC v2 (CS64 + Custom SHA-256) in Pure JS
// =============================================================================
const WIN_EPOCH = 11644473600;
const _SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const _SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const _SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const _SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const _SHA256_ADJUSTMENT = 0xc9dc06a7;
const _SHA256_BLOCK_CONSTANTS = [
  ..._SHA256_ROUND_CONSTANTS.slice(0, 14),
  _SHA256_ADJUSTMENT,
  ..._SHA256_ROUND_CONSTANTS.slice(15),
];
const _SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80;
const _SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0;
const _CS64_COEFFICIENTS = [
  [0xe82e91b1, 0xb32700d0], [0x44de24c6, 0x88dff51d], [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf], [0x8d1ec211, 0xd405b4d5], [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6], [0xf0a5b9d5, 0x82b2c1fb], [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464], [0xbed20560, 0x3c3c74f3], [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1], [0xcb49e3c6, 0xc5626167],
];
const _CS64_FACTOR = 0x82893933;
const _CS64_ADJUSTMENT0 = 0xf2f90b1a;
const _CS64_ADJUSTMENT1 = 0x0b1a0000;

function _rotr32(v, n) {
  return ((v >>> n) | (v << (32 - n))) >>> 0;
}

function _rol16(v) {
  return (((v << 16) | (v >>> 16)) >>> 0);
}

function _sigma0(v) {
  return (_rotr32(v, 7) ^ _rotr32(v, 18) ^ (v >>> 3)) >>> 0;
}

function _sigma1(v) {
  return (_rotr32(v, 17) ^ _rotr32(v, 19) ^ (v >>> 10)) >>> 0;
}

function _sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const K = firstRound === 14 ? _SHA256_BLOCK_CONSTANTS : _SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i += 1) {
    const S1 = (_rotr32(e, 6) ^ _rotr32(e, 11) ^ _rotr32(e, 25)) >>> 0;
    const ch = (g ^ (e & (f ^ g))) >>> 0;
    const t1 = (h + S1 + ch + K[i] + words[i]) >>> 0;
    const S0 = (_rotr32(a, 2) ^ _rotr32(a, 13) ^ _rotr32(a, 22)) >>> 0;
    const maj = ((a & b) | (c & (a | b))) >>> 0;
    const t2 = (S0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function _expandSha256Schedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i += 1) {
    const s1 = _sigma1(words[i - 2]);
    const s0 = _sigma0(words[i - 15]);
    words[i] = (s1 + words[i - 7] + s0 + words[i - 16]) >>> 0;
  }
}

function _sha256Init(data7) {
  const words = new Array(64).fill(0);
  words[14] = ((data7[0] << 16) | (data7[1] << 8) | data7[2]) >>> 0;
  words[15] = (((data7[3] << 24) >>> 0) | (data7[4] << 16) | (data7[5] << 8) | data7[6]) >>> 0;
  for (let i = 16; i < 30; i += 1) {
    let val = _SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) {
      const s1 = _sigma1(words[i - 2]);
      val = (val + (i === 16 ? ((s1 ^ _SHA256_SIGMA1_ADJUSTMENT) >>> 0) : s1)) >>> 0;
    }
    if (i - 7 >= 14) {
      val = (val + words[i - 7]) >>> 0;
    }
    if (i - 15 >= 14) {
      const s0 = _sigma0(words[i - 15]);
      val = (val + (i === 29 ? ((s0 ^ _SHA256_SIGMA0_ADJUSTMENT) >>> 0) : s0)) >>> 0;
    }
    words[i] = val >>> 0;
  }
  words[30] =
    (_sigma1(words[28]) + words[23] + _sigma0(words[15]) + words[14] + _SHA256_ADJUSTMENT - _SHA256_ROUND_CONSTANTS[14]) >>> 0;
  _expandSha256Schedule(words, 31);
  const working = _sha256Rounds(_SHA256_STATE, words, 14);
  return _SHA256_INITIAL.map((x, idx) => (x + working[idx]) >>> 0);
}

function _sha256TokenDigest(bytes) {
  const totalLen = 57 + bytes.length;
  const tail = bytes.slice(7);
  const padZeroCount = ((55 - totalLen) % 64 + 64) % 64;
  const padded = new Uint8Array(tail.length + 1 + padZeroCount + 8);
  padded.set(tail, 0);
  padded[tail.length] = 0x80;
  const bitLen = BigInt(totalLen) * 8n;
  const dv = new DataView(padded.buffer);
  dv.setBigUint64(padded.length - 8, bitLen, false);

  let state = _sha256Init(bytes.slice(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words = new Array(64).fill(0);
    for (let j = 0; j < 16; j += 1) {
      words[j] = dv.getUint32(off + j * 4, false);
    }
    _expandSha256Schedule(words, 16);
    const working = _sha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]) >>> 0);
  }
  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outDv.setUint32(i * 4, state[i], false);
  return out;
}

function _wordsLe4Even(data) {
  const padLen = (4 - (data.length % 4)) % 4;
  const padded = new Uint8Array(data.length + padLen);
  padded.set(data, 0);
  const dv = new DataView(padded.buffer);
  const words = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(dv.getUint32(i, true));
  }
  if (words.length % 2 === 1) words.push(0);
  return words;
}

function _cs64Digest(bytes, digestBytes) {
  const dv = new DataView(digestBytes.buffer, digestBytes.byteOffset, digestBytes.byteLength);
  const keyA = (dv.getUint32(0, true) | 1) >>> 0;
  const keyB = (dv.getUint32(4, true) | 1) >>> 0;
  const factors = [Math.imul(keyA, _CS64_FACTOR) >>> 0, Math.imul(keyB, _CS64_FACTOR) >>> 0];

  const terms = [];
  const offsets = [];
  for (let i = 0; i < _CS64_COEFFICIENTS.length; i += 1) {
    terms.push(Math.imul(_CS64_COEFFICIENTS[i][0], factors[i % 2]) >>> 0);
    offsets.push(_CS64_COEFFICIENTS[i][1] >>> 0);
  }

  const prefixed = new Uint8Array(bytes.length + 1);
  prefixed[0] = 0;
  prefixed.set(bytes, 1);
  const leWords = _wordsLe4Even(prefixed);
  for (let i = 0; i < leWords.length; i += 1) {
    const w = leWords[i];
    let term = Math.imul(w, i % 2 === 0 ? keyA : keyB) >>> 0;
    let offset = Math.imul(_rol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db) >>> 0;
    if (i === 0) {
      term = (term + (Math.imul(_CS64_ADJUSTMENT0, factors[0]) >>> 0)) >>> 0;
      offset = (offset + _CS64_ADJUSTMENT1) >>> 0;
    }
    terms.push(term >>> 0);
    offsets.push(offset >>> 0);
  }

  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = _rol16((offsets[i] + x) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    swapAcc = (swapAcc + ((Math.imul(_rol16(q), 0xc3efea97) + q) >>> 0)) >>> 0;

    t = _rol16((offsets[i + 1] + y) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    swapLast = (Math.imul(_rol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (Math.imul(state, keyA) + x) >>> 0;
    state = Math.imul(_rol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(_rol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(_rol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(_rol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;

    t = (Math.imul(state, keyB) + y) >>> 0;
    t = Math.imul(_rol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(_rol16(t), 0xd38396ff) >>> 0;
    state = Math.imul(_rol16(Math.imul(_rol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }

  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

function bytesToUpperHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out.toUpperCase();
}

export function generateSecMsGecV2(unixTimestampSec = Date.now() / 1000) {
  let ticks = Number(unixTimestampSec) + WIN_EPOCH;
  ticks -= ticks % 300;
  const ticks100ns = Math.round(ticks * 1e7);
  const strToHash = `${ticks100ns}${EDGE_TRUSTED_CLIENT_TOKEN}`;
  const bytes = new TextEncoder().encode(strToHash);
  const sha = _sha256TokenDigest(bytes);
  const [w0, w1] = _cs64Digest(bytes, sha);
  const csBytes = new Uint8Array(8);
  const csDv = new DataView(csBytes.buffer);
  csDv.setUint32(0, w0, true);
  csDv.setUint32(4, w1, true);
  return `${bytesToUpperHex(csBytes)}-${bytesToUpperHex(sha)}`;
}

function randomHex32() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToUpperHex(bytes);
}

// =============================================================================
// In-Isolate Traffic & KV Quota Protection (CF Free 1,000 KV writes/day)
// =============================================================================
const _isolateKvCache = new Map();
const _isolateLastKvWrite = new Map();

function getKvStore(env) {
  if (env && env.TRAFFIC_KV && typeof env.TRAFFIC_KV.get === 'function') {
    return env.TRAFFIC_KV;
  }
  return null;
}

async function safeKvGet(env, key) {
  const mem = _isolateKvCache.get(key);
  if (mem && (!mem.expiresAt || Date.now() < mem.expiresAt)) {
    return mem.value;
  }
  const kv = getKvStore(env);
  if (!kv) return null;
  try {
    const val = await kv.get(key);
    if (val !== null) {
      _isolateKvCache.set(key, { value: val, expiresAt: Date.now() + 60_000 });
    }
    return val;
  } catch {
    return mem ? mem.value : null;
  }
}

async function safeKvPut(env, key, value, ttlSec, { throttleKey = '' } = {}) {
  const now = Date.now();
  _isolateKvCache.set(key, { value: String(value), expiresAt: ttlSec ? now + ttlSec * 1000 : 0 });
  const kv = getKvStore(env);
  if (!kv) return false;

  if (throttleKey) {
    const lastWrite = _isolateLastKvWrite.get(throttleKey) || 0;
    if (now - lastWrite < KV_WRITE_THROTTLE_MS) {
      return false; // Keep isolate memory fresh without burning CF Free KV write quota
    }
    _isolateLastKvWrite.set(throttleKey, now);
  }
  try {
    await kv.put(key, String(value), ttlSec ? { expirationTtl: ttlSec } : undefined);
    return true;
  } catch {
    // Graceful degradation when CF Free 1,000 writes/day cap is hit
    return false;
  }
}

const _isolateOnlineSessions = new Map();
let _lastIsolateSlotKey = '';

function pruneIsolateTrafficState(currentSlotKey) {
  const now = Date.now();
  for (const [k, exp] of _isolateOnlineSessions.entries()) {
    if (exp <= now) _isolateOnlineSessions.delete(k);
  }
  if (_lastIsolateSlotKey && _lastIsolateSlotKey !== currentSlotKey) {
    for (const k of _isolateKvCache.keys()) {
      if ((k.startsWith('visit_count:') || k.startsWith('visit_ticket:')) && !k.includes(currentSlotKey)) {
        _isolateKvCache.delete(k);
      }
    }
    for (const k of _isolateLastKvWrite.keys()) {
      if (!k.includes(currentSlotKey)) {
        _isolateLastKvWrite.delete(k);
      }
    }
  }
  _lastIsolateSlotKey = currentSlotKey;
}

function touchOnlineSession(sessionId, currentSlotKey = '') {
  const now = Date.now();
  _isolateOnlineSessions.set(sessionId, now + ONLINE_SESSION_TTL_SEC * 1000);
  pruneIsolateTrafficState(currentSlotKey);
  return Math.max(1, _isolateOnlineSessions.size);
}

// =============================================================================
// Shared Helpers
// =============================================================================
function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0');
}

function getHourSlotInfo(nowDate = new Date(), tzOffsetHours = DEFAULT_TZ_OFFSET_HOURS) {
  const nowMs = nowDate.getTime();
  const shiftedMs = nowMs + tzOffsetHours * 3600 * 1000;
  const d = new Date(shiftedMs);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = d.getUTCHours();
  const nextHour = hour + 1;
  const nextHourBoundaryShifted = (Math.floor(shiftedMs / 3_600_000) + 1) * 3_600_000;
  const resetInMs = Math.max(1, nextHourBoundaryShifted - shiftedMs);
  const minutesRemaining = Math.max(1, 60 - d.getUTCMinutes());
  return {
    key: `${year}${month}${day}${pad2(hour)}`,
    label: `${hour}h–${nextHour}h`,
    minutesRemaining,
    serverNowMs: nowMs,
    resetInMs,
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
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Content-Encoding, If-None-Match, X-Vault-Email, X-Word-Count, X-Sync-Key',
    'Access-Control-Expose-Headers': 'ETag, X-Vault-Compressed-Bytes, X-Vault-Word-Count, X-Vault-Updated-At, X-Vocab-Image, X-Vocab-Cache',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(payload, status, corsHeaders, cacheControl = 'no-store') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...corsHeaders,
    },
  });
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

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str)));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeTtsVoice(rawVoice) {
  const s = String(rawVoice || '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'nam' || s === 'yunxi' || s === 'yunqi' || s === 'zh-cn-yunxineural') {
    return { gender: 'male', voiceId: NEURAL_VOICE_MAP.male };
  }
  return { gender: 'female', voiceId: NEURAL_VOICE_MAP.female };
}

function parseTtsRate(rawRate) {
  const str = String(rawRate ?? '').trim();
  if (!str) return { numeric: 1.0, percent: '+0%' };
  if (/^[+-]?\d+%$/.test(str)) {
    const pct = Math.max(-50, Math.min(50, Number.parseInt(str, 10) || 0));
    const numeric = Number(Math.max(0.5, Math.min(1.5, 1 + pct / 100)).toFixed(2));
    return { numeric, percent: `${pct >= 0 ? '+' : ''}${pct}%` };
  }
  const num = Number(str);
  const clamped = Number.isFinite(num) && num > 0 ? Number(Math.max(0.5, Math.min(1.5, num)).toFixed(2)) : 1.0;
  const pct = Math.round((clamped - 1) * 100);
  return { numeric: clamped, percent: `${pct >= 0 ? '+' : ''}${pct}%` };
}

function stripIncompatibleChars(text) {
  return String(text || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ').trim();
}

// =============================================================================
// Route 1: Microsoft Edge Neural TTS via Cloudflare Outbound WebSocket + R2
// =============================================================================
function formatEdgeDate(d = new Date()) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return (
    `${days[d.getUTCDay()]} ${mons[d.getUTCMonth()]} ${pad2(d.getUTCDate())} ${d.getUTCFullYear()} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`
  );
}

async function synthesizeEdgeNeuralMp3(text, voiceId, ratePercent = '+0%', clockSkewSec = 0) {
  const connId = randomHex32().toLowerCase();
  const secMsGec = generateSecMsGecV2(Date.now() / 1000 + clockSkewSec);
  const wsUrl =
    `${EDGE_TTS_ENDPOINT}&ConnectionId=${connId}` +
    `&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

  const resp = await fetch(wsUrl, {
    headers: {
      Upgrade: 'websocket',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent': EDGE_USER_AGENT,
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: `muid=${randomHex32()};`,
    },
  });

  if (resp.status === 403 && clockSkewSec === 0) {
    const serverDate = resp.headers.get('Date');
    if (serverDate) {
      const parsedMs = Date.parse(serverDate);
      if (Number.isFinite(parsedMs)) {
        const skew = (parsedMs - Date.now()) / 1000;
        if (Math.abs(skew) > 30) {
          return synthesizeEdgeNeuralMp3(text, voiceId, ratePercent, skew);
        }
      }
    }
  }

  const ws = resp.webSocket;
  if (!ws) {
    throw new Error(`EDGE_WS_UPGRADE_FAILED_HTTP_${resp.status}`);
  }
  ws.accept();

  const nowStr = formatEdgeDate();
  const reqId = randomHex32().toLowerCase();
  const longVoiceName =
    voiceId === 'zh-CN-YunxiNeural'
      ? 'Microsoft Server Speech Text to Speech Voice (zh-CN, YunxiNeural)'
      : 'Microsoft Server Speech Text to Speech Voice (zh-CN, XiaoxiaoNeural)';
  const ssml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
    `<voice name='${longVoiceName}'>` +
    `<prosody pitch='+0Hz' rate='${ratePercent}' volume='+0%'>${escapeXml(text)}</prosody>` +
    `</voice></speak>`;

  const configMsg =
    `X-Timestamp:${nowStr}\r\n` +
    `Content-Type:application/json; charset=utf-8\r\n` +
    `Path:speech.config\r\n\r\n` +
    `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`;

  const ssmlMsg =
    `X-RequestId:${reqId}\r\n` +
    `Content-Type:application/ssml+xml\r\n` +
    `X-Timestamp:${nowStr}Z\r\n` +
    `Path:ssml\r\n\r\n${ssml}`;

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    let pendingBlobs = 0;
    let turnEnded = false;

    const tryComplete = () => {
      if (turnEnded && pendingBlobs === 0) finish(null);
    };

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      if (err) {
        reject(err);
        return;
      }
      if (totalBytes < 128) {
        reject(new Error('EDGE_NO_AUDIO_BYTES'));
        return;
      }
      const merged = new Uint8Array(totalBytes);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.byteLength;
      }
      resolve(merged);
    };

    const processBinaryBytes = (bytes) => {
      if (!bytes || bytes.length < 2) return;
      const headerLen = (bytes[0] << 8) | bytes[1];
      const audioStart = 2 + headerLen;
      if (audioStart >= bytes.length) return;
      const headerText = new TextDecoder().decode(bytes.subarray(2, audioStart)).toLowerCase();
      if (headerText.includes('path:audio') && headerText.includes('audio/mpeg')) {
        const slice = bytes.subarray(audioStart);
        if (slice.byteLength > 0) {
          chunks.push(slice);
          totalBytes += slice.byteLength;
        }
      }
    };

    const timer = setTimeout(() => finish(new Error('EDGE_WS_TIMEOUT')), 12000);

    ws.addEventListener('message', (event) => {
      const data = event.data;
      if (typeof data === 'string') {
        if (data.includes('Path:turn.end')) {
          turnEnded = true;
          tryComplete();
        }
        return;
      }
      if (data instanceof ArrayBuffer) {
        processBinaryBytes(new Uint8Array(data));
      } else if (ArrayBuffer.isView(data)) {
        processBinaryBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      } else if (data && typeof data.arrayBuffer === 'function') {
        pendingBlobs += 1;
        data.arrayBuffer().then((ab) => {
          processBinaryBytes(new Uint8Array(ab));
          pendingBlobs -= 1;
          tryComplete();
        }).catch(() => {
          pendingBlobs -= 1;
          tryComplete();
        });
      } else if (data && typeof data.byteLength === 'number') {
        processBinaryBytes(new Uint8Array(data));
      }
    });

    ws.addEventListener('error', () => finish(new Error('EDGE_WS_SOCKET_ERROR')));
    ws.addEventListener('close', () => {
      if (!settled) {
        if (totalBytes >= 128 && pendingBlobs === 0) finish(null);
        else finish(new Error('EDGE_WS_CLOSED_EARLY'));
      }
    });

    try {
      ws.send(configMsg);
      ws.send(ssmlMsg);
    } catch (sendErr) {
      finish(sendErr);
    }
  });
}

async function handleTtsRoute(request, url, env, ctx, corsHeaders) {
  const body = request.method === 'POST' ? await readJsonBody(request) : {};
  const rawText = stripIncompatibleChars(body.text ?? url.searchParams.get('text') ?? '');
  if (!rawText) {
    return jsonResponse({ ok: false, error: 'MISSING_TEXT' }, 400, corsHeaders);
  }
  const text = rawText.slice(0, 500);
  const rawVoice =
    body.voice ?? body.voiceId ?? body.speaker ?? body.gender ??
    url.searchParams.get('voice') ?? url.searchParams.get('voiceId') ?? url.searchParams.get('gender') ?? 'female';
  const { gender, voiceId } = normalizeTtsVoice(rawVoice);
  // Server synthesizes at canonical +0% unless explicit SSML rate requested; client handles speed via playbackRate
  // to avoid double-speed distortion AND maximize R2 cache hit rate!
  const rawRate = body.ssmlRate ?? url.searchParams.get('ssmlRate') ?? '+0%';
  const rate = parseTtsRate(rawRate);

  const hashKey = await sha256Hex(`${voiceId}|${rate.percent}|${text}`);
  const r2Key = `v1/${voiceId}/${hashKey}.mp3`;
  const edgeCacheUrl = new Request(
    `https://hancidian-tts-cache.internal/${encodeURIComponent(r2Key)}`,
    { method: 'GET' },
  );

  const audioHeaders = (sourceTag) => ({
    ...corsHeaders,
    'Content-Type': 'audio/mpeg',
    'Cache-Control': 'public, max-age=2592000, immutable',
    'X-Voice-Id': voiceId,
    'X-Voice-Gender': gender,
    'X-TTS-Source': sourceTag,
    'X-TTS-Cache-Key': r2Key,
  });

  // Tier 1: Cloudflare Edge Cache
  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(edgeCacheUrl);
      if (hit) {
        const buf = await hit.arrayBuffer();
        return new Response(buf, { status: 200, headers: audioHeaders('edge_cache') });
      }
    } catch { /* ignore */ }
  }

  // Tier 2: Cloudflare R2 (`TTS_R2` = `hancidian-audio`) — pre-baked + write-through MP3s
  if (env?.TTS_R2 && typeof env.TTS_R2.get === 'function') {
    try {
      const obj = await env.TTS_R2.get(r2Key);
      if (obj) {
        const buf = await obj.arrayBuffer();
        const resp = new Response(buf, { status: 200, headers: audioHeaders('r2_neural') });
        if (edgeCache && ctx?.waitUntil) {
          ctx.waitUntil(edgeCache.put(edgeCacheUrl, resp.clone()).catch(() => {}));
        }
        return resp;
      }
    } catch { /* ignore R2 read error and try live synthesis */ }
  }

  // Tier 3A: Official Azure Neural TTS if secret configured
  let mp3Bytes = null;
  let sourceTag = 'edge_ws_neural';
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
        'User-Agent': 'HanCidian-v7',
      },
      body: ssml,
    });
    if (azureResp.ok) {
      mp3Bytes = new Uint8Array(await azureResp.arrayBuffer());
      sourceTag = 'azure_neural';
    }
  }

  // Tier 3B: Custom Neural TTS upstream URL if configured
  if (!mp3Bytes && env?.TTS_UPSTREAM_URL) {
    try {
      const customResp = await fetch(String(env.TTS_UPSTREAM_URL).trim().replace(/\/+$/, ''), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceId, gender, rate: rate.percent }),
      });
      if (customResp.ok) {
        mp3Bytes = new Uint8Array(await customResp.arrayBuffer());
        sourceTag = 'custom_neural';
      }
    } catch { /* fall through */ }
  }

  // Tier 3C (0-Key Default): Live Microsoft Edge Neural TTS WebSocket (Xiaoxiao & Yunxi)
  let edgeError = '';
  if (!mp3Bytes) {
    try {
      mp3Bytes = await synthesizeEdgeNeuralMp3(text, voiceId, rate.percent, 0);
      sourceTag = 'edge_ws_neural';
    } catch (err) {
      edgeError = String(err?.message || err);
    }
  }

  if (!mp3Bytes || mp3Bytes.byteLength < 128) {
    // Honesty invariant: NEVER silently substitute Google female robot voice for Yunxi/Xiaoxiao!
    return jsonResponse(
      {
        ok: false,
        error: 'NEURAL_TTS_UNAVAILABLE',
        detail: edgeError || 'EMPTY_SYNTHESIS',
        voiceId,
        gender,
        r2Key,
      },
      503,
      corsHeaders,
    );
  }

  // Write-through to R2 + Edge Cache asynchronously
  const resp = new Response(mp3Bytes, { status: 200, headers: audioHeaders(sourceTag) });
  if (env?.TTS_R2 && typeof env.TTS_R2.put === 'function') {
    const putTask = env.TTS_R2.put(r2Key, mp3Bytes, {
      httpMetadata: { contentType: 'audio/mpeg', cacheControl: 'public, max-age=2592000, immutable' },
      customMetadata: { voiceId, gender, rate: rate.percent },
    }).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(putTask);
    else await putTask;
  }
  if (edgeCache && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(edgeCacheUrl, resp.clone()).catch(() => {}));
  }
  return resp;
}

// =============================================================================
// Route 2: CORS-Safe Bidirectional Translator (Single + Batched `items[] <= 12`)
// =============================================================================
async function translateSingleViaGoogleGtx(text, sl, tl) {
  const clipped = String(text || '').trim().slice(0, 4000);
  if (!clipped) return { translation: '', pinyin: '', detected_sl: sl };
  const upstreamUrl =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=rm&q=${encodeURIComponent(clipped)}`;
  const resp = await fetch(upstreamUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'application/json,text/plain,*/*',
    },
  });
  if (!resp.ok) {
    throw new Error(`UPSTREAM_HTTP_${resp.status}`);
  }
  const data = await resp.json();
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
  const detectedSl = typeof data?.[2] === 'string' ? data[2] : sl;
  const pinyin = /^zh/i.test(tl) ? targetRoman : sourceRoman;
  return { translation, pinyin: String(pinyin || '').trim(), detected_sl: detectedSl };
}

async function handleTranslateRoute(request, url, corsHeaders) {
  const body = request.method === 'POST' ? await readJsonBody(request) : {};
  const dir = String(body.direction ?? url.searchParams.get('direction') ?? '').trim().toLowerCase();
  let sl = String(body.sl ?? url.searchParams.get('sl') ?? '').trim();
  let tl = String(body.tl ?? url.searchParams.get('tl') ?? '').trim();
  if (!sl || !tl) {
    if (dir === 'zh-vi') { sl = sl || 'zh-CN'; tl = tl || 'vi'; }
    else if (dir === 'vi-zh') { sl = sl || 'vi'; tl = tl || 'zh-CN'; }
    else { sl = sl || 'auto'; tl = tl || 'vi'; }
  }

  // Batched 1:1 translation mode (`items: string[]`, max 12 items per call — zero separator corruption)
  if (Array.isArray(body.items)) {
    const items = body.items.slice(0, 12).map((x) => String(x ?? '').trim().slice(0, 1500));
    if (items.length === 0) {
      return jsonResponse({ ok: true, source: 'google_gtx_batch', sl, tl, translations: [] }, 200, corsHeaders);
    }
    const translations = await Promise.all(
      items.map(async (item) => {
        if (!item) return '';
        try {
          const r = await translateSingleViaGoogleGtx(item, sl, tl);
          return r.translation || '';
        } catch {
          return '';
        }
      }),
    );
    return jsonResponse(
      { ok: true, source: 'google_gtx_batch', sl, tl, translations },
      200,
      corsHeaders,
      'public, max-age=86400',
    );
  }

  const rawText = String(body.text ?? body.q ?? url.searchParams.get('text') ?? url.searchParams.get('q') ?? '').trim();
  if (!rawText) {
    return jsonResponse({ ok: false, error: 'MISSING_TEXT' }, 400, corsHeaders);
  }

  const res = await translateSingleViaGoogleGtx(rawText, sl, tl);
  if (!res.translation) {
    return jsonResponse({ ok: false, error: 'EMPTY_TRANSLATION' }, 502, corsHeaders);
  }

  return jsonResponse(
    {
      ok: true,
      source: 'google_gtx',
      sl,
      tl,
      detected_sl: res.detected_sl,
      translation: res.translation,
      pinyin: res.pinyin,
    },
    200,
    corsHeaders,
    'public, max-age=86400',
  );
}

// =============================================================================
// Route 3: Multi-Source Web Image Search & SSRF-Proof Image Proxy
// =============================================================================
const BLOCKED_IMG_EXT_RE = /\.(svg|pdf|djvu|tif|tiff|ogg|ogv|webm|mp4|wav|flac|mid|xcf)(\?|$)/i;
const BAD_TITLE_RE = /(flag_of|coat_of_arms|map_of|locator_map|logo|icon|symbol|diagram|chart|signature|pronunciation|stroke_order)/i;

function isSafeHttpsImageUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    if (!IMAGE_PROXY_ALLOWED_HOSTS.has(u.hostname.toLowerCase())) return false;
    if (u.pathname.includes('..')) return false;
    return true;
  } catch {
    return false;
  }
}

function makeProxyUrl(workerOrigin, rawUrl) {
  return `${workerOrigin}/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
}

async function searchWikidataImage(hanzi, workerOrigin) {
  try {
    const searchUrl =
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(hanzi)}` +
      `&language=zh&uselang=zh&type=item&limit=3&format=json`;
    const r = await fetch(searchUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
    if (!r.ok) return [];
    const data = await r.json();
    const ids = (data?.search || []).map((x) => x.id).filter(Boolean).slice(0, 3);
    if (!ids.length) return [];

    const entUrl =
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(ids.join('|'))}` +
      `&props=claims|labels&languages=zh|vi|en&format=json`;
    const r2 = await fetch(entUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
    if (!r2.ok) return [];
    const d2 = await r2.json();
    const fileNames = [];
    for (const id of ids) {
      const ent = d2?.entities?.[id];
      const p18 = ent?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (typeof p18 === 'string' && p18 && !BLOCKED_IMG_EXT_RE.test(p18) && !BAD_TITLE_RE.test(p18)) {
        fileNames.push({ file: `File:${p18}`, label: ent?.labels?.vi?.value || ent?.labels?.zh?.value || hanzi, id });
      }
    }
    if (!fileNames.length) return [];

    const infoUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileNames.map((f) => f.file).join('|'))}` +
      `&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640&format=json`;
    const r3 = await fetch(infoUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
    if (!r3.ok) return [];
    const d3 = await r3.json();
    const out = [];
    for (const page of Object.values(d3?.query?.pages || {})) {
      const ii = page?.imageinfo?.[0];
      if (!ii) continue;
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(String(ii.mime || ''))) continue;
      if (Number(ii.width || 0) < 120 || Number(ii.height || 0) < 90) continue;
      const url = ii.thumburl || ii.url;
      if (!isSafeHttpsImageUrl(url)) continue;
      out.push({
        url: ii.url || url,
        thumb_url: url,
        proxy_url: makeProxyUrl(workerOrigin, url),
        caption: fileNames[0].label || hanzi,
        attribution: 'Wikimedia Commons / Wikidata',
        source_url: ii.descriptionurl || 'https://commons.wikimedia.org/',
        source: 'wikidata_p18',
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikipediaPageImages(lang, query, workerOrigin) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const apiUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}` +
      `&gsrlimit=5&prop=pageimages|info&piprop=thumbnail|original&pithumbsize=640&inprop=url&format=json`;
    const r = await fetch(apiUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
    if (!r.ok) return [];
    const data = await r.json();
    const out = [];
    for (const page of Object.values(data?.query?.pages || {})) {
      const thumb = page?.thumbnail?.source || '';
      const orig = page?.original?.source || thumb;
      const picked = thumb || orig;
      if (!picked || BLOCKED_IMG_EXT_RE.test(picked) || BAD_TITLE_RE.test(picked)) continue;
      if (!isSafeHttpsImageUrl(picked)) continue;
      if (Number(page?.thumbnail?.width || 640) < 120) continue;
      out.push({
        url: isSafeHttpsImageUrl(orig) ? orig : picked,
        thumb_url: picked,
        proxy_url: makeProxyUrl(workerOrigin, picked),
        caption: String(page.title || q),
        attribution: `Wikipedia (${lang})`,
        source_url: page.fullurl || `https://${lang}.wikipedia.org/`,
        source: `wikipedia_${lang}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikimediaCommons(query, workerOrigin) {
  const q = String(query || '').trim();
  if (!q) return [];
  try {
    const apiUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent(q)}&gsrlimit=10&prop=imageinfo` +
      `&iiprop=url|mime|size|extmetadata&iiurlwidth=640&format=json`;
    const r = await fetch(apiUrl, { headers: { 'User-Agent': WIKIMEDIA_USER_AGENT } });
    if (!r.ok) return [];
    const data = await r.json();
    const out = [];
    for (const page of Object.values(data?.query?.pages || {})) {
      const title = String(page?.title || '');
      if (BLOCKED_IMG_EXT_RE.test(title) || BAD_TITLE_RE.test(title)) continue;
      const ii = page?.imageinfo?.[0];
      if (!ii) continue;
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(String(ii.mime || ''))) continue;
      if (Number(ii.width || 0) < 150 || Number(ii.height || 0) < 100) continue;
      const picked = ii.thumburl || ii.url;
      if (!isSafeHttpsImageUrl(picked)) continue;
      out.push({
        url: isSafeHttpsImageUrl(ii.url) ? ii.url : picked,
        thumb_url: picked,
        proxy_url: makeProxyUrl(workerOrigin, picked),
        caption: title.replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120),
        attribution: 'Wikimedia Commons',
        source_url: ii.descriptionurl || 'https://commons.wikimedia.org/',
        source: 'wikimedia_commons',
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function searchOpenverseImages(enQuery, workerOrigin) {
  const q = String(enQuery || '').trim();
  if (!q) return [];
  try {
    const apiUrl =
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=6&mature=false`;
    const r = await fetch(apiUrl, {
      headers: { 'User-Agent': WIKIMEDIA_USER_AGENT, Accept: 'application/json' },
    });
    if (!r.ok) return [];
    const data = await r.json();
    const out = [];
    for (const item of data?.results || []) {
      const thumb = String(item?.thumbnail || '');
      const full = String(item?.url || thumb);
      const safeDirect = isSafeHttpsImageUrl(full) ? full : (isSafeHttpsImageUrl(thumb) ? thumb : '');
      if (!safeDirect) continue;
      out.push({
        url: safeDirect,
        thumb_url: isSafeHttpsImageUrl(thumb) ? thumb : safeDirect,
        proxy_url: makeProxyUrl(workerOrigin, isSafeHttpsImageUrl(thumb) ? thumb : safeDirect),
        caption: String(item?.title || q).slice(0, 120),
        attribution: String(item?.creator || 'Openverse CC').slice(0, 80),
        source_url: String(item?.foreign_landing_url || 'https://openverse.org/'),
        source: 'openverse',
      });
      if (out.length >= 3) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function handleImageSearchRoute(request, url, ctx, corsHeaders) {
  const w = String(url.searchParams.get('w') || '').trim().slice(0, 60);
  const vi = String(url.searchParams.get('vi') || '').trim().slice(0, 80);
  let en = String(url.searchParams.get('en') || '').trim().slice(0, 80);
  const limit = Math.max(1, Math.min(4, Number.parseInt(url.searchParams.get('limit') || '2', 10) || 2));

  if (!w && !vi && !en) {
    return jsonResponse({ ok: false, error: 'MISSING_QUERY', images: [] }, 400, corsHeaders);
  }

  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheReq = new Request(
    `https://hancidian-img-search.internal/?w=${encodeURIComponent(w)}&vi=${encodeURIComponent(vi)}&en=${encodeURIComponent(en)}&limit=${limit}`,
    { method: 'GET' },
  );
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) return new Response(hit.body, { status: 200, headers: { ...Object.fromEntries(hit.headers), ...corsHeaders } });
    } catch { /* ignore */ }
  }

  const workerOrigin = url.origin;
  const seen = new Set();
  const collected = [];
  const pushUnique = (list) => {
    for (const img of list || []) {
      const k = img.thumb_url || img.url;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      collected.push(img);
      if (collected.length >= limit) break;
    }
  };

  // Tier 1: Wikidata P18 + Chinese Wikipedia search in parallel
  if (w) {
    const [wdImgs, zhWikiImgs] = await Promise.all([
      searchWikidataImage(w, workerOrigin),
      searchWikipediaPageImages('zh', w, workerOrigin),
    ]);
    pushUnique(wdImgs);
    if (collected.length < limit) pushUnique(zhWikiImgs);
  }

  // Tier 2: Translate Hanzi -> English gloss once if still missing images
  if (collected.length < limit && !en && w) {
    try {
      const tr = await translateSingleViaGoogleGtx(w, 'zh-CN', 'en');
      en = String(tr.translation || '').replace(/[^a-zA-Z0-9\s-]/g, ' ').trim().slice(0, 60);
    } catch { /* ignore */ }
  }

  // Tier 3: English Wikipedia + Vietnamese Wikipedia + Wikimedia Commons (EN then ZH)
  if (collected.length < limit) {
    const tasks = [];
    if (en) tasks.push(searchWikipediaPageImages('en', en, workerOrigin));
    if (vi) tasks.push(searchWikipediaPageImages('vi', vi, workerOrigin));
    if (en) tasks.push(searchWikimediaCommons(en, workerOrigin));
    if (w) tasks.push(searchWikimediaCommons(w, workerOrigin));
    const results = await Promise.all(tasks);
    for (const list of results) {
      pushUnique(list);
      if (collected.length >= limit) break;
    }
  }

  // Tier 4: Openverse CC photos via English gloss
  if (collected.length < limit && (en || vi)) {
    const ovImgs = await searchOpenverseImages(en || vi, workerOrigin);
    pushUnique(ovImgs);
  }

  const resp = jsonResponse(
    { ok: collected.length > 0, query: { w, vi, en }, images: collected.slice(0, limit) },
    200,
    corsHeaders,
    'public, max-age=86400',
  );
  if (edgeCache && collected.length > 0 && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(cacheReq, resp.clone()).catch(() => {}));
  }
  return resp;
}

async function handleImageProxyRoute(request, url, ctx, corsHeaders) {
  const targetRaw = String(url.searchParams.get('url') || '').trim();
  if (!isSafeHttpsImageUrl(targetRaw)) {
    return jsonResponse({ ok: false, error: 'FORBIDDEN_IMAGE_HOST' }, 403, corsHeaders);
  }

  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheReq = new Request(`https://hancidian-img-proxy.internal/?u=${encodeURIComponent(targetRaw)}`, { method: 'GET' });
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        return new Response(hit.body, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': hit.headers.get('Content-Type') || 'image/jpeg',
            'Cache-Control': 'public, max-age=604800, immutable',
            'X-Image-Proxy': 'edge_cache',
          },
        });
      }
    } catch { /* ignore */ }
  }

  const upstream = await fetch(targetRaw, {
    method: 'GET',
    headers: { 'User-Agent': WIKIMEDIA_USER_AGENT, Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8' },
  });
  if (!upstream.ok) {
    return jsonResponse({ ok: false, error: `UPSTREAM_IMAGE_HTTP_${upstream.status}` }, 502, corsHeaders);
  }

  const contentType = String(upstream.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    return jsonResponse({ ok: false, error: 'INVALID_IMAGE_MIME' }, 415, corsHeaders);
  }

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > 5 * 1024 * 1024) {
    return jsonResponse({ ok: false, error: 'IMAGE_SIZE_OUT_OF_RANGE' }, 413, corsHeaders);
  }

  const resp = new Response(buf, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=604800, immutable',
      'X-Image-Proxy': 'upstream',
    },
  });
  if (edgeCache && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(cacheReq, resp.clone()).catch(() => {}));
  }
  return resp;
}

// =============================================================================
// Route 4: 100% WebP Vocabulary Vault via Cloudflare R2 256-Pack Range Reads
// =============================================================================
const _isolateImgIdxCache = new Map();
const IMG_IDX_LRU_MAX = 256;
const IMG_IDX_TTL_MS = 6 * 3600 * 1000;

/**
 * Bit-exact 32-bit FNV-1a pack shard function matching `scripts/build_all_vocab_webp_r2.py`.
 * Iterates Unicode code points (`for...of`) so BMP and Ext-B+ CJK characters match Python `ord(ch)` bit-for-bit.
 */
export function fnv1aPackHex(hanzi) {
  let h = 0x811c9dc5;
  for (const ch of String(hanzi || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 255).toString(16).padStart(2, '0');
}

function setIsolateImgIdx(packHex, data) {
  if (_isolateImgIdxCache.has(packHex)) {
    _isolateImgIdxCache.delete(packHex);
  } else if (_isolateImgIdxCache.size >= IMG_IDX_LRU_MAX) {
    const oldestKey = _isolateImgIdxCache.keys().next().value;
    if (oldestKey !== undefined) _isolateImgIdxCache.delete(oldestKey);
  }
  _isolateImgIdxCache.set(packHex, { data, expiresAt: Date.now() + IMG_IDX_TTL_MS });
}

async function loadVocabPackIndex(packHex, env, ctx) {
  const now = Date.now();
  const cached = _isolateImgIdxCache.get(packHex);
  if (cached && cached.expiresAt > now) {
    // Refresh LRU order
    _isolateImgIdxCache.delete(packHex);
    _isolateImgIdxCache.set(packHex, cached);
    return cached.data;
  }

  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const idxCacheReq = new Request(`https://hancidian-vocab-idx.internal/v81/real_idx/${packHex}.json`, { method: 'GET' });
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(idxCacheReq);
      if (hit) {
        const parsed = await hit.json();
        if (parsed && typeof parsed === 'object') {
          setIsolateImgIdx(packHex, parsed);
          return parsed;
        }
      }
    } catch { /* fall through to R2 */ }
  }

  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return null;
  }

  const obj = await env.IMG_R2.get(`real_idx/${packHex}.json`);
  if (!obj) return null;
  const rawText = await obj.text();
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object') return null;

  setIsolateImgIdx(packHex, parsed);
  if (edgeCache && ctx?.waitUntil) {
    const cacheResp = new Response(rawText, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      },
    });
    ctx.waitUntil(edgeCache.put(idxCacheReq, cacheResp).catch(() => {}));
  }
  return parsed;
}

async function resolveVocabPackEntry(word, env, ctx) {
  const cleaned = String(word || '').trim();
  if (!cleaned) return null;
  const packHex = fnv1aPackHex(cleaned);
  const idxMap = await loadVocabPackIndex(packHex, env, ctx);
  if (!idxMap) return null;
  const entry = idxMap[cleaned];
  if (!Array.isArray(entry) || entry.length < 2) return null;
  const offset = Number(entry[0]);
  const length = Number(entry[1]);
  if (!Number.isFinite(offset) || !Number.isFinite(length) || offset < 0 || length <= 0) {
    return null;
  }
  return { packHex, offset, length, matchedWord: cleaned };
}

async function findAndFetchRealPhotoWriteThrough(w, s, vi, enHint, workerOrigin) {
  const targetWord = s || w;
  let en = String(enHint || '').trim().slice(0, 60);
  const seen = new Set();
  const candidates = [];
  const pushCandidates = (list) => {
    for (const img of list || []) {
      const u = img?.thumb_url || img?.url || '';
      if (!u || seen.has(u) || BLOCKED_IMG_EXT_RE.test(u) || BAD_TITLE_RE.test(u)) continue;
      if (!isSafeHttpsImageUrl(u)) continue;
      seen.add(u);
      candidates.push({ ...img, fetchUrl: u });
      if (candidates.length >= 6) break;
    }
  };

  // Tier 1: Wikidata P18 + Chinese Wikipedia pageimages
  const [wdImgs, zhWikiImgs] = await Promise.all([
    searchWikidataImage(targetWord, workerOrigin),
    searchWikipediaPageImages('zh', targetWord, workerOrigin),
  ]);
  pushCandidates(wdImgs);
  if (candidates.length < 3) pushCandidates(zhWikiImgs);

  // Tier 2: Translate Hanzi -> English once if needed
  if (candidates.length < 2 && !en && targetWord) {
    try {
      const tr = await translateSingleViaGoogleGtx(targetWord, 'zh-CN', 'en');
      en = String(tr.translation || '').replace(/[^a-zA-Z0-9\s-]/g, ' ').trim().slice(0, 60);
    } catch { /* ignore */ }
  }

  // Tier 3: English Wikipedia + Vietnamese Wikipedia + Wikimedia Commons
  if (candidates.length < 3) {
    const tasks = [];
    if (en) tasks.push(searchWikipediaPageImages('en', en, workerOrigin));
    if (vi) tasks.push(searchWikipediaPageImages('vi', vi, workerOrigin));
    if (en) tasks.push(searchWikimediaCommons(en, workerOrigin));
    if (targetWord) tasks.push(searchWikimediaCommons(targetWord, workerOrigin));
    const resLists = await Promise.all(tasks);
    for (const list of resLists) {
      pushCandidates(list);
      if (candidates.length >= 6) break;
    }
  }

  // Tier 4: Openverse CC photos
  if (candidates.length < 2 && (en || vi)) {
    const ovImgs = await searchOpenverseImages(en || vi, workerOrigin);
    pushCandidates(ovImgs);
  }

  for (const cand of candidates.slice(0, 4)) {
    try {
      const up = await fetch(cand.fetchUrl, {
        method: 'GET',
        headers: {
          'User-Agent': WIKIMEDIA_USER_AGENT,
          Accept: 'image/webp,image/jpeg,image/png;q=0.9',
        },
      });
      if (!up.ok) continue;
      const ct = String(up.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(ct)) continue;
      const buf = await up.arrayBuffer();
      if (buf.byteLength < 1024 || buf.byteLength > 2 * 1024 * 1024) continue;
      return {
        bytes: new Uint8Array(buf),
        contentType: ct === 'image/jpg' ? 'image/jpeg' : ct,
        source: String(cand.source || 'web_photo'),
        caption: String(cand.caption || targetWord).slice(0, 120),
        attribution: String(cand.attribution || 'Wikimedia / Openverse').slice(0, 80),
      };
    } catch {
      // try next candidate
    }
  }
  return null;
}

const NON_PHOTO_RADICALS = new Set(Array.from('冫灬氵扌亻艹辶阝彳宀广厂廴凵冂冖勹匚匸卩厶夂夊尢屮巛幺廾弋彐彡攴禸艸虍襾辵讠饣钅纟丨丶丿亅亠囗疒癶彑刂忄犭礻衤⺼'));

async function handleVocabImageRoute(request, url, env, ctx, corsHeaders) {
  const w = String(url.searchParams.get('w') || '').trim().slice(0, 64);
  const s = String(url.searchParams.get('s') || '').trim().slice(0, 64);
  const vi = String(url.searchParams.get('vi') || '').trim().slice(0, 80);
  const en = String(url.searchParams.get('en') || '').trim().slice(0, 80);
  if (!w) {
    return jsonResponse({ ok: false, error: 'MISSING_WORD' }, 400, corsHeaders);
  }
  if ((w.length === 1 && NON_PHOTO_RADICALS.has(w)) || /^bộ\s+/i.test(vi)) {
    return jsonResponse({ ok: false, error: 'RADICAL_NO_PHOTO', w }, 404, corsHeaders, 'public, max-age=86400');
  }
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND', w }, 503, corsHeaders);
  }

  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheReq = new Request(
    `https://hancidian-vocab-img.internal/v81c?w=${encodeURIComponent(w)}${s && s !== w ? `&s=${encodeURIComponent(s)}` : ''}`,
    { method: 'GET' },
  );

  // Tier 1: Cloudflare Edge Cache (including 1-hour negative 404 cache)
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        if (hit.status === 404) {
          return jsonResponse({ ok: false, error: 'NO_REAL_PHOTO_FOUND', w }, 404, corsHeaders, 'public, max-age=3600');
        }
        const hitBuf = await hit.arrayBuffer();
        return new Response(hitBuf, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': hit.headers.get('Content-Type') || 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Vocab-Image': 'r2_real_photo',
            'X-Vocab-Cache': 'edge_hit',
            ...(hit.headers.get('X-Vocab-Pack') ? { 'X-Vocab-Pack': hit.headers.get('X-Vocab-Pack') } : {}),
          },
        });
      }
    } catch { /* ignore edge cache read error */ }
  }

  // Tier 2a: Pre-baked ultra-lightweight real-photo WebP packs in R2 (`real_idx/<hex>.json` + `real_packs/<hex>.bin`)
  let match = await resolveVocabPackEntry(w, env, ctx);
  if (!match && s && s !== w) {
    match = await resolveVocabPackEntry(s, env, ctx);
  }
  if (match) {
    const obj = await env.IMG_R2.get(`real_packs/${match.packHex}.bin`, {
      range: { offset: match.offset, length: match.length },
    });
    if (obj) {
      const buf = await obj.arrayBuffer();
      const resp = new Response(buf, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'image/webp',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Vocab-Image': 'r2_real_photo',
          'X-Vocab-Cache': 'r2_real_pack',
          'X-Vocab-Pack': match.packHex,
        },
      });
      if (edgeCache && ctx?.waitUntil) {
        ctx.waitUntil(edgeCache.put(cacheReq, resp.clone()).catch(() => {}));
      }
      return resp;
    }
  }

  // Tier 2b: Individual cached real photo in R2 (`photos/<sha256Hex(w)>.webp`)
  const wordHash = await sha256Hex(w);
  const photoKey = `photos/${wordHash}.webp`;
  let photoObj = await env.IMG_R2.get(photoKey);
  if (!photoObj && s && s !== w) {
    const simpHash = await sha256Hex(s);
    photoObj = await env.IMG_R2.get(`photos/${simpHash}.webp`);
  }
  if (photoObj) {
    const buf = await photoObj.arrayBuffer();
    const ct = photoObj.httpMetadata?.contentType || 'image/webp';
    const resp = new Response(buf, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': ct,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Vocab-Image': 'r2_real_photo',
        'X-Vocab-Cache': 'r2_photo',
      },
    });
    if (edgeCache && ctx?.waitUntil) {
      ctx.waitUntil(edgeCache.put(cacheReq, resp.clone()).catch(() => {}));
    }
    return resp;
  }

  // Tier 3: Write-Through Real Photo on-demand (Wikidata/Wikipedia/Commons/Openverse -> store permanently in R2 `photos/`)
  const fetched = await findAndFetchRealPhotoWriteThrough(w, s, vi, en, url.origin);
  if (fetched && fetched.bytes.byteLength >= 1024) {
    const resp = new Response(fetched.bytes, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': fetched.contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Vocab-Image': 'r2_real_photo',
        'X-Vocab-Cache': 'write_through',
        'X-Vocab-Source': fetched.source,
      },
    });
    if (typeof env.IMG_R2.put === 'function') {
      const putTask = env.IMG_R2.put(photoKey, fetched.bytes, {
        httpMetadata: {
          contentType: fetched.contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
        customMetadata: {
          word: w,
          source: fetched.source,
          caption: fetched.caption,
          attribution: fetched.attribution,
        },
      }).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(putTask);
      else await putTask;
    }
    if (edgeCache && ctx?.waitUntil) {
      ctx.waitUntil(edgeCache.put(cacheReq, resp.clone()).catch(() => {}));
    }
    return resp;
  }

  // No real photo exists for abstract word -> 404 (negatively cached for 1 hour)
  const notFoundResp = jsonResponse(
    { ok: false, error: 'NO_REAL_PHOTO_FOUND', w },
    404,
    corsHeaders,
    'public, max-age=3600',
  );
  if (edgeCache && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(cacheReq, notFoundResp.clone()).catch(() => {}));
  }
  return notFoundResp;
}

async function handleVocabImageStatsRoute(request, env, ctx, corsHeaders) {
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, corsHeaders);
  }

  const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const statsCacheReq = new Request('https://hancidian-vocab-img.internal/v81/real_manifest.json', { method: 'GET' });
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(statsCacheReq);
      if (hit) {
        const txt = await hit.text();
        return new Response(txt, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
            ...corsHeaders,
          },
        });
      }
    } catch { /* ignore */ }
  }

  const obj = await env.IMG_R2.get('real_manifest.json');
  if (!obj) {
    return jsonResponse({ ok: false, error: 'MANIFEST_NOT_FOUND' }, 404, corsHeaders);
  }
  const manifest = await obj.json();
  const resp = jsonResponse({ ok: true, ...manifest }, 200, corsHeaders, 'public, max-age=300');
  if (edgeCache && ctx?.waitUntil) {
    ctx.waitUntil(edgeCache.put(statsCacheReq, resp.clone()).catch(() => {}));
  }
  return resp;
}

// =============================================================================
// Route 5: Secret-Path Compressed User Notebook Vault (`IMG_R2` `user_vaults/`)
// =============================================================================
const DEFAULT_VAULT_SECRET = 'hancidian-vault-k81-s3cr3t-pepper-2027';
const VAULT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

function normalizeVaultEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  return VAULT_EMAIL_RE.test(email) ? email : '';
}

export async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret || DEFAULT_VAULT_SECRET)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function resolveUserVaultKeys(email, env) {
  const normalized = normalizeVaultEmail(email);
  const secret = String(env?.VAULT_SECRET || DEFAULT_VAULT_SECRET);
  const hmacHex = await hmacSha256Hex(secret, normalized);
  return {
    email: normalized,
    hmacHex,
    primaryKey: `user_vaults/v1/${hmacHex}/notebook.json.gz`,
    backupKey: `user_vaults/v1/${hmacHex}/notebook_prev.json.gz`,
  };
}

function isValidGzipBytes(bytes) {
  return bytes && bytes.byteLength >= 10 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function gzipBytesWorker(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  const cs = new CompressionStream('gzip');
  const outPromise = new Response(cs.readable).arrayBuffer();
  const writer = cs.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  return new Uint8Array(await outPromise);
}

async function gunzipBytesWorker(gzBytes) {
  const bytes = gzBytes instanceof Uint8Array ? gzBytes : new Uint8Array(gzBytes);
  const ds = new DecompressionStream('gzip');
  const outPromise = new Response(ds.readable).arrayBuffer();
  const writer = ds.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  return new Uint8Array(await outPromise);
}

function matchesIfNoneMatch(ifNoneMatchHeader, etag) {
  const raw = String(ifNoneMatchHeader || '').trim();
  if (!raw) return false;
  if (raw === '*') return true;
  const normalizeTag = (t) => t.trim().replace(/^W\//i, '');
  const targetNorm = normalizeTag(etag);
  return raw.split(',').some((part) => {
    const p = part.trim();
    return p === etag || normalizeTag(p) === targetNorm;
  });
}

async function handleNotebookVaultGet(request, url, env, corsHeaders) {
  const email = normalizeVaultEmail(url.searchParams.get('email') || request.headers.get('X-Vault-Email'));
  if (!email) {
    return jsonResponse({ ok: false, error: 'INVALID_EMAIL' }, 400, corsHeaders);
  }
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, corsHeaders);
  }

  const { primaryKey, backupKey } = await resolveUserVaultKeys(email, env);
  let obj = await env.IMG_R2.get(primaryKey);
  let legacyBytesCache = null;
  let migratedFromLegacy = false;

  const configuredSecret = String(env?.VAULT_SECRET || '').trim();
  if (!obj && configuredSecret && configuredSecret !== DEFAULT_VAULT_SECRET) {
    const legacyKeys = await resolveUserVaultKeys(email, { ...env, VAULT_SECRET: DEFAULT_VAULT_SECRET });
    if (legacyKeys.primaryKey !== primaryKey) {
      const legacyObj = await env.IMG_R2.get(legacyKeys.primaryKey);
      if (legacyObj) {
        legacyBytesCache = new Uint8Array(await legacyObj.arrayBuffer());
        if (typeof env.IMG_R2.put === 'function') {
          await env.IMG_R2.put(primaryKey, legacyBytesCache, {
            httpMetadata: legacyObj.httpMetadata || { contentType: 'application/gzip' },
            customMetadata: {
              ...(legacyObj.customMetadata || {}),
              email,
              migratedFrom: 'default-vault-secret',
            },
          });
          try {
            const legacyPrev = await env.IMG_R2.get(legacyKeys.backupKey);
            if (legacyPrev) {
              const prevBytes = new Uint8Array(await legacyPrev.arrayBuffer());
              await env.IMG_R2.put(backupKey, prevBytes, {
                httpMetadata: legacyPrev.httpMetadata || { contentType: 'application/gzip' },
                customMetadata: legacyPrev.customMetadata || { email },
              });
            }
          } catch { /* ignore backup migration failure */ }
        }
        obj = legacyObj;
        migratedFromLegacy = true;
      }
    }
  }

  if (!obj) {
    return jsonResponse({ ok: false, error: 'VAULT_NOT_FOUND', email }, 404, corsHeaders);
  }

  const rawBytes = legacyBytesCache || new Uint8Array(await obj.arrayBuffer());
  const wordCount = String(obj.customMetadata?.wordCount || '0');
  const updatedAt = String(obj.customMetadata?.updatedAt || '');
  const etag = `W/"${updatedAt}|${wordCount}|${rawBytes.byteLength}"`;
  const vaultHeaders = {
    ...corsHeaders,
    'Cache-Control': 'no-store',
    ETag: etag,
    'X-Vault-Compressed-Bytes': String(rawBytes.byteLength),
    'X-Vault-Word-Count': wordCount,
    ...(updatedAt ? { 'X-Vault-Updated-At': updatedAt } : {}),
    ...(migratedFromLegacy ? { 'X-Vault-Migrated': '1' } : {}),
  };

  const force = url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
  if (!force && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: vaultHeaders,
    });
  }

  const wantRaw =
    url.searchParams.get('raw') === '1' ||
    url.searchParams.get('format') === 'raw' ||
    url.searchParams.get('encoding') === 'gzip';
  if (wantRaw) {
    return new Response(rawBytes, {
      status: 200,
      headers: {
        ...vaultHeaders,
        'Content-Type': 'application/gzip',
      },
    });
  }

  const plainBytes = isValidGzipBytes(rawBytes) ? await gunzipBytesWorker(rawBytes) : rawBytes;
  return new Response(plainBytes, {
    status: 200,
    headers: {
      ...vaultHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function handleNotebookVaultWrite(request, url, env, corsHeaders) {
  if (!env?.IMG_R2 || typeof env.IMG_R2.put !== 'function' || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, corsHeaders);
  }

  const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
  const contentEncoding = String(request.headers.get('Content-Encoding') || '').toLowerCase();
  const isRawGzip =
    contentType.includes('application/gzip') ||
    contentType.includes('application/x-gzip') ||
    contentEncoding.includes('gzip');

  const updatedAt = new Date().toISOString();

  if (isRawGzip) {
    const email = normalizeVaultEmail(url.searchParams.get('email') || request.headers.get('X-Vault-Email'));
    if (!email) {
      return jsonResponse({ ok: false, error: 'INVALID_EMAIL' }, 400, corsHeaders);
    }
    const gzBytes = new Uint8Array(await request.arrayBuffer());
    if (!isValidGzipBytes(gzBytes)) {
      return jsonResponse({ ok: false, error: 'INVALID_GZIP_HEADER' }, 400, corsHeaders);
    }

    const headerCountRaw = request.headers.get('X-Word-Count');
    let incomingCount = headerCountRaw !== null ? Number.parseInt(headerCountRaw, 10) : NaN;
    if (!Number.isFinite(incomingCount) || incomingCount < 0) {
      try {
        const plain = new TextDecoder().decode(await gunzipBytesWorker(gzBytes));
        const parsed = JSON.parse(plain);
        if (Array.isArray(parsed?.rows)) incomingCount = parsed.rows.length;
        else if (Array.isArray(parsed?.compactRows)) incomingCount = parsed.compactRows.length;
        else if (Array.isArray(parsed?.words)) incomingCount = parsed.words.length;
        else incomingCount = Number(parsed?.count) || 0;
      } catch {
        return jsonResponse({ ok: false, error: 'CORRUPT_GZIP_JSON' }, 400, corsHeaders);
      }
    }

    const allowEmpty =
      url.searchParams.get('allowEmpty') === '1' ||
      url.searchParams.get('allowEmpty') === 'true';

    const { primaryKey, backupKey } = await resolveUserVaultKeys(email, env);
    const existingObj = await env.IMG_R2.get(primaryKey);
    const existingCount = Number.parseInt(existingObj?.customMetadata?.wordCount || '0', 10) || 0;

    if (incomingCount === 0 && existingCount > 0 && !allowEmpty) {
      return jsonResponse(
        {
          ok: false,
          error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING',
          existing_count: existingCount,
        },
        409,
        corsHeaders,
      );
    }
    if (incomingCount === 0 && !allowEmpty) {
      return jsonResponse(
        {
          ok: false,
          error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING',
          existing_count: existingCount,
        },
        409,
        corsHeaders,
      );
    }

    if (existingObj) {
      try {
        const prevBytes = new Uint8Array(await existingObj.arrayBuffer());
        if (prevBytes.byteLength > 0) {
          await env.IMG_R2.put(backupKey, prevBytes, {
            httpMetadata: { contentType: 'application/gzip' },
            customMetadata: {
              email,
              wordCount: String(existingCount),
              updatedAt: existingObj.customMetadata?.updatedAt || updatedAt,
              format: existingObj.customMetadata?.format || 'compact-v1',
            },
          });
        }
      } catch { /* backup failure must not block primary write */ }
    }

    await env.IMG_R2.put(primaryKey, gzBytes, {
      httpMetadata: { contentType: 'application/gzip' },
      customMetadata: {
        email,
        wordCount: String(incomingCount),
        updatedAt,
        format: 'compact-v1',
      },
    });

    return jsonResponse(
      {
        ok: true,
        email,
        count: incomingCount,
        compressed_bytes: gzBytes.byteLength,
        updated_at: updatedAt,
        backed_up: Boolean(existingObj),
        format: 'compact-v1',
      },
      200,
      corsHeaders,
    );
  }

  // JSON body mode
  const body = await readJsonBody(request);
  const email = normalizeVaultEmail(
    body.email || url.searchParams.get('email') || request.headers.get('X-Vault-Email'),
  );
  if (!email) {
    return jsonResponse({ ok: false, error: 'INVALID_EMAIL' }, 400, corsHeaders);
  }

  const rowsList = Array.isArray(body.rows)
    ? body.rows
    : (Array.isArray(body.compactRows) ? body.compactRows : null);
  const wordsList = Array.isArray(body.words) ? body.words : null;
  const incomingCount = rowsList ? rowsList.length : (wordsList ? wordsList.length : 0);
  const allowEmpty = Boolean(
    body.allowEmpty ||
    url.searchParams.get('allowEmpty') === '1' ||
    url.searchParams.get('allowEmpty') === 'true',
  );

  const { primaryKey, backupKey } = await resolveUserVaultKeys(email, env);
  const existingObj = await env.IMG_R2.get(primaryKey);
  const existingCount = Number.parseInt(existingObj?.customMetadata?.wordCount || '0', 10) || 0;

  if (incomingCount === 0 && !allowEmpty) {
    return jsonResponse(
      {
        ok: false,
        error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING',
        existing_count: existingCount,
      },
      409,
      corsHeaders,
    );
  }

  const storedFormat = rowsList ? 'compact-v1' : 'words-v1';
  const payloadObj = {
    ok: true,
    v: 1,
    format: storedFormat,
    email,
    count: incomingCount,
    updated_at: updatedAt,
    source: String(body.source || body.mode || 'client').slice(0, 64),
    customNotebooks: Array.isArray(body.customNotebooks) ? body.customNotebooks : [],
    ...(rowsList ? { rows: rowsList } : { words: wordsList || [] }),
  };

  const gzBytes = await gzipBytesWorker(new TextEncoder().encode(JSON.stringify(payloadObj)));

  if (existingObj) {
    try {
      const prevBytes = new Uint8Array(await existingObj.arrayBuffer());
      if (prevBytes.byteLength > 0) {
        await env.IMG_R2.put(backupKey, prevBytes, {
          httpMetadata: { contentType: 'application/gzip' },
          customMetadata: {
            email,
            wordCount: String(existingCount),
            updatedAt: existingObj.customMetadata?.updatedAt || updatedAt,
            format: existingObj.customMetadata?.format || 'compact-v1',
          },
        });
      }
    } catch { /* ignore backup error */ }
  }

  await env.IMG_R2.put(primaryKey, gzBytes, {
    httpMetadata: { contentType: 'application/gzip' },
    customMetadata: {
      email,
      wordCount: String(incomingCount),
      updatedAt,
      format: storedFormat,
    },
  });

  return jsonResponse(
    {
      ok: true,
      email,
      count: incomingCount,
      compressed_bytes: gzBytes.byteLength,
      updated_at: updatedAt,
      backed_up: Boolean(existingObj),
      format: storedFormat,
    },
    200,
    corsHeaders,
  );
}

// =============================================================================
// Route 6: Etymology v8.3.0 Assets (`IMG_R2` prefix `etymology_v83/`)
// =============================================================================
const ETYMOLOGY_R2_PREFIX = 'etymology_v83';
const SCRIPT_FONT_FILENAME_RE = /^[A-Za-z0-9._-]+\.(?:woff2|ttf)$/;
const ETYMOLOGY_SVG_PACK_RE = /^[0-9a-f]{2}\.json$/;

function decodeRouteParamSafe(rawParam) {
  try {
    return decodeURIComponent(String(rawParam || ''));
  } catch {
    return null;
  }
}

function resolveR2ObjectEtag(obj, fallbackPrefix = 'etym') {
  if (obj?.httpEtag) return String(obj.httpEtag);
  if (obj?.etag) return `"${String(obj.etag).replace(/^"+|"+$/g, '')}"`;
  if (Number.isFinite(Number(obj?.size))) return `W/"${fallbackPrefix}-${Number(obj.size)}"`;
  return '';
}

async function readR2ObjectBody(obj) {
  if (typeof obj?.arrayBuffer === 'function') return await obj.arrayBuffer();
  if (typeof obj?.text === 'function') return await obj.text();
  if (typeof obj?.json === 'function') return JSON.stringify(await obj.json());
  return '';
}

async function handleScriptFontRoute(request, rawFilename, env, corsHeaders) {
  const filename = decodeRouteParamSafe(rawFilename);
  if (
    !filename ||
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    !SCRIPT_FONT_FILENAME_RE.test(filename)
  ) {
    return jsonResponse(
      { ok: false, error: 'INVALID_FONT_FILENAME' },
      400,
      { ...corsHeaders, 'Access-Control-Allow-Origin': '*' },
    );
  }
  const fontCorsHeaders = { ...corsHeaders, 'Access-Control-Allow-Origin': '*' };
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, fontCorsHeaders);
  }

  const obj = await env.IMG_R2.get(`${ETYMOLOGY_R2_PREFIX}/fonts/${filename}`);
  if (!obj) {
    return jsonResponse({ ok: false, error: 'FONT_NOT_FOUND', filename }, 404, fontCorsHeaders);
  }

  const etag = resolveR2ObjectEtag(obj, `font-${filename}`);
  const headers = {
    ...fontCorsHeaders,
    'Cache-Control': 'public, max-age=31536000, immutable',
    ...(etag ? { ETag: etag } : {}),
  };
  if (etag && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const contentType = filename.endsWith('.woff2') ? 'font/woff2' : 'font/ttf';
  const body = await readR2ObjectBody(obj);
  return new Response(body, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': contentType,
    },
  });
}

async function handleEtymologySvgPackRoute(request, rawPack, env, corsHeaders) {
  const pack = decodeRouteParamSafe(rawPack);
  if (!pack || !ETYMOLOGY_SVG_PACK_RE.test(pack)) {
    return jsonResponse({ ok: false, error: 'INVALID_SVG_PACK' }, 400, corsHeaders);
  }
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, corsHeaders);
  }

  const obj = await env.IMG_R2.get(`${ETYMOLOGY_R2_PREFIX}/svg_packs/${pack}`);
  if (!obj) {
    return jsonResponse({ ok: false, error: 'SVG_PACK_NOT_FOUND', pack }, 404, corsHeaders);
  }

  const etag = resolveR2ObjectEtag(obj, `svg-${pack}`);
  const headers = {
    ...corsHeaders,
    'Cache-Control': 'public, max-age=31536000, immutable',
    ...(etag ? { ETag: etag } : {}),
  };
  if (etag && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const body = await readR2ObjectBody(obj);
  return new Response(body, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

async function handleEtymologyStatsRoute(request, env, corsHeaders) {
  if (!env?.IMG_R2 || typeof env.IMG_R2.get !== 'function') {
    return jsonResponse({ ok: false, error: 'IMG_R2_NOT_BOUND' }, 503, corsHeaders);
  }

  const obj = await env.IMG_R2.get(`${ETYMOLOGY_R2_PREFIX}/manifest.json`);
  if (!obj) {
    return jsonResponse({ ok: false, error: 'ETYMOLOGY_MANIFEST_NOT_FOUND' }, 404, corsHeaders);
  }

  const etag = resolveR2ObjectEtag(obj, 'etym-manifest');
  const headers = {
    ...corsHeaders,
    'Cache-Control': 'public, max-age=3600',
    ...(etag ? { ETag: etag } : {}),
  };
  if (etag && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const body = await readR2ObjectBody(obj);
  return new Response(body, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

// =============================================================================
// SQLite Durable Object: Exact Global Traffic Counter & Online Presence (v8.2.0)
// =============================================================================
export class TrafficRoomDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx?.storage?.sql;
    this._initPromise =
      this.ctx && typeof this.ctx.blockConcurrencyWhile === 'function'
        ? Promise.resolve(
            this.ctx.blockConcurrencyWhile(async () => {
              this._ensureTables();
            }),
          )
        : Promise.resolve(this._ensureTables());
  }

  _ensureTables() {
    if (!this.sql || typeof this.sql.exec !== 'function') return;
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS hourly_visits (
         slot_key TEXT PRIMARY KEY,
         count INTEGER NOT NULL
       );`,
    );
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS hourly_tickets (
         slot_key TEXT NOT NULL,
         session_id TEXT NOT NULL,
         created_at_ms INTEGER NOT NULL,
         PRIMARY KEY (slot_key, session_id)
       );`,
    );
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS online_sessions (
         session_id TEXT PRIMARY KEY,
         last_seen_ms INTEGER NOT NULL,
         slot_key TEXT NOT NULL
       );`,
    );
  }

  _firstRow(query, ...params) {
    const cursor = this.sql.exec(query, ...params);
    if (!cursor) return null;
    if (typeof cursor.toArray === 'function') {
      const rows = cursor.toArray();
      return rows.length > 0 ? rows[0] : null;
    }
    for (const row of cursor) {
      return row;
    }
    return null;
  }

  _getCounts(slotKey) {
    const onlineRow = this._firstRow('SELECT COUNT(*) AS cnt FROM online_sessions');
    const onlineNow = Math.max(0, Number(onlineRow?.cnt || 0));
    const visitRow = this._firstRow('SELECT count FROM hourly_visits WHERE slot_key = ?', slotKey);
    const hourlyVisits = Math.max(0, Number(visitRow?.count || 0));
    return { onlineNow, hourlyVisits };
  }

  async fetch(request) {
    await this._initPromise;
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const hourlyCap = Math.max(
      1,
      Math.floor(Number(request.headers.get('X-Hourly-Cap') ?? this.env?.HOURLY_VISIT_CAP) || DEFAULT_HOURLY_CAP),
    );
    const tzRaw = request.headers.get('X-Tz-Offset') ?? this.env?.TZ_OFFSET_HOURS;
    const tzOffset =
      tzRaw !== null && tzRaw !== undefined && String(tzRaw).trim() !== '' && Number.isFinite(Number(tzRaw))
        ? Number(tzRaw)
        : DEFAULT_TZ_OFFSET_HOURS;

    const nowMs = Date.now();
    const slot = getHourSlotInfo(new Date(nowMs), tzOffset);

    // Prune stale sessions (150s), purge old-hour tickets, and hard-reset hourly_visits on hour boundary
    this.sql.exec('DELETE FROM online_sessions WHERE last_seen_ms <= ?', nowMs - DO_ONLINE_TTL_MS);
    this.sql.exec('DELETE FROM hourly_tickets WHERE slot_key != ?', slot.key);
    this.sql.exec('DELETE FROM hourly_visits WHERE slot_key != ?', slot.key);

    if (pathname === '/api/traffic/enter' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const sessionId = sanitizeSessionId(body.session_id);

      this.sql.exec(
        `INSERT INTO online_sessions (session_id, last_seen_ms, slot_key)
         VALUES (?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET last_seen_ms = excluded.last_seen_ms, slot_key = excluded.slot_key`,
        sessionId,
        nowMs,
        slot.key,
      );

      const existingTicket = this._firstRow(
        'SELECT 1 AS ok FROM hourly_tickets WHERE slot_key = ? AND session_id = ?',
        slot.key,
        sessionId,
      );
      const { onlineNow, hourlyVisits: currentCount } = this._getCounts(slot.key);

      if (existingTicket) {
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
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          {},
        );
      }

      if (currentCount >= hourlyCap) {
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
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          {},
        );
      }

      this.sql.exec(
        `INSERT INTO hourly_visits (slot_key, count)
         VALUES (?, 1)
         ON CONFLICT(slot_key) DO UPDATE SET count = count + 1`,
        slot.key,
      );
      this.sql.exec(
        `INSERT OR IGNORE INTO hourly_tickets (slot_key, session_id, created_at_ms)
         VALUES (?, ?, ?)`,
        slot.key,
        sessionId,
        nowMs,
      );

      return jsonResponse(
        {
          ok: true,
          admitted: true,
          blocked: false,
          refreshed_without_increment: false,
          hourly_visits: currentCount + 1,
          hourly_cap: hourlyCap,
          online_now: onlineNow,
          hour_slot: slot.key,
          hour_label: slot.label,
          retry_minutes: 0,
          server_now_ms: nowMs,
          reset_in_ms: slot.resetInMs,
        },
        200,
        {},
      );
    }

    if (pathname === '/api/traffic/heartbeat' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const sessionId = sanitizeSessionId(body.session_id);

      this.sql.exec(
        `INSERT INTO online_sessions (session_id, last_seen_ms, slot_key)
         VALUES (?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET last_seen_ms = excluded.last_seen_ms, slot_key = excluded.slot_key`,
        sessionId,
        nowMs,
        slot.key,
      );

      const { onlineNow, hourlyVisits } = this._getCounts(slot.key);
      const blocked = hourlyVisits >= hourlyCap;
      return jsonResponse(
        {
          ok: true,
          online_now: onlineNow,
          hourly_visits: hourlyVisits,
          hourly_cap: hourlyCap,
          blocked,
          hour_slot: slot.key,
          hour_label: slot.label,
          retry_minutes: blocked ? slot.minutesRemaining : 0,
          server_now_ms: nowMs,
          reset_in_ms: slot.resetInMs,
        },
        200,
        {},
      );
    }

    if (pathname === '/api/traffic/leave' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const rawSid = String(body.session_id || '').trim();
      if (rawSid) {
        const sessionId = sanitizeSessionId(rawSid);
        this.sql.exec('DELETE FROM online_sessions WHERE session_id = ?', sessionId);
      }
      const { onlineNow, hourlyVisits } = this._getCounts(slot.key);
      return jsonResponse(
        {
          ok: true,
          left: true,
          online_now: onlineNow,
          hourly_visits: hourlyVisits,
          hourly_cap: hourlyCap,
          hour_slot: slot.key,
          hour_label: slot.label,
          server_now_ms: nowMs,
          reset_in_ms: slot.resetInMs,
        },
        200,
        {},
      );
    }

    if (pathname === '/api/traffic/status' && request.method === 'GET') {
      const { onlineNow, hourlyVisits } = this._getCounts(slot.key);
      const blocked = hourlyVisits >= hourlyCap;
      return jsonResponse(
        {
          ok: true,
          online_now: onlineNow,
          hourly_visits: hourlyVisits,
          hourly_cap: hourlyCap,
          blocked,
          hour_slot: slot.key,
          hour_label: slot.label,
          retry_minutes: blocked ? slot.minutesRemaining : 0,
          server_now_ms: nowMs,
          reset_in_ms: slot.resetInMs,
        },
        200,
        {},
      );
    }

    return jsonResponse({ ok: false, error: 'NOT_FOUND', path: pathname }, 404, {});
  }
}

// =============================================================================
// Main Worker Router
// =============================================================================
export default {
  async fetch(request, env, ctx) {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const hourlyCap = Math.max(1, Math.floor(Number(env?.HOURLY_VISIT_CAP) || DEFAULT_HOURLY_CAP));
    const tzRaw = env?.TZ_OFFSET_HOURS;
    const tzOffset =
      tzRaw !== null && tzRaw !== undefined && String(tzRaw).trim() !== '' && Number.isFinite(Number(tzRaw))
        ? Number(tzRaw)
        : DEFAULT_TZ_OFFSET_HOURS;
    const nowMs = Date.now();
    const slot = getHourSlotInfo(new Date(nowMs), tzOffset);
    const countKey = `visit_count:${slot.key}`;

    try {
      if (pathname.startsWith('/api/traffic/') && env?.TRAFFIC_DO && typeof env.TRAFFIC_DO.get === 'function') {
        const stubId = env.TRAFFIC_DO.idFromName('global_traffic_v82');
        const stub = env.TRAFFIC_DO.get(stubId);
        const fwdHeaders = new Headers(request.headers);
        fwdHeaders.set('X-Hourly-Cap', String(hourlyCap));
        fwdHeaders.set('X-Tz-Offset', String(tzOffset));
        const fwdInit = {
          method: request.method,
          headers: fwdHeaders,
        };
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fwdInit.body = await request.arrayBuffer();
        }
        const doResp = await stub.fetch(new Request(request.url, fwdInit));
        const respHeaders = new Headers(doResp.headers);
        for (const [k, v] of Object.entries(corsHeaders)) {
          respHeaders.set(k, v);
        }
        return new Response(doResp.body, {
          status: doResp.status,
          headers: respHeaders,
        });
      }

      pruneIsolateTrafficState(slot.key);

      if (pathname === '/api/traffic/enter' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const sessionId = sanitizeSessionId(body.session_id);
        const ticketKey = `visit_ticket:${slot.key}:${sessionId}`;
        const onlineNow = touchOnlineSession(sessionId, slot.key);

        const [rawCount, existingTicket] = await Promise.all([
          safeKvGet(env, countKey),
          safeKvGet(env, ticketKey),
        ]);
        const currentCount = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);

        if (existingTicket) {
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
              server_now_ms: nowMs,
              reset_in_ms: slot.resetInMs,
            },
            200,
            corsHeaders,
          );
        }

        if (currentCount >= hourlyCap) {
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
              server_now_ms: nowMs,
              reset_in_ms: slot.resetInMs,
            },
            200,
            corsHeaders,
          );
        }

        const nextCount = currentCount + 1;
        // Mark ticket in-isolate immediately and throttle KV writes to stay well inside CF Free 1k writes/day
        _isolateKvCache.set(ticketKey, { value: '1', expiresAt: Date.now() + HOURLY_COUNTER_TTL_SEC * 1000 });
        await safeKvPut(env, countKey, String(nextCount), HOURLY_COUNTER_TTL_SEC, { throttleKey: countKey });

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
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/traffic/heartbeat' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const sessionId = sanitizeSessionId(body.session_id);
        const onlineNow = touchOnlineSession(sessionId, slot.key);
        const rawCount = await safeKvGet(env, countKey);
        const hourlyVisits = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);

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
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/traffic/leave' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const rawSid = String(body.session_id || '').trim();
        if (rawSid) {
          _isolateOnlineSessions.delete(sanitizeSessionId(rawSid));
        }
        pruneIsolateTrafficState(slot.key);
        const onlineNow = _isolateOnlineSessions.size;
        const rawCount = await safeKvGet(env, countKey);
        const hourlyVisits = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);

        return jsonResponse(
          {
            ok: true,
            left: true,
            online_now: onlineNow,
            hourly_visits: hourlyVisits,
            hourly_cap: hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/traffic/status' && request.method === 'GET') {
        const rawCount = await safeKvGet(env, countKey);
        const hourlyVisits = Math.max(0, Number.parseInt(rawCount || '0', 10) || 0);
        const onlineNow = _isolateOnlineSessions.size;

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
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
          },
          200,
          corsHeaders,
        );
      }

      if (pathname === '/api/translate' && (request.method === 'GET' || request.method === 'POST')) {
        return await handleTranslateRoute(request, url, corsHeaders);
      }

      if (pathname === '/api/tts' && (request.method === 'GET' || request.method === 'POST')) {
        return await handleTtsRoute(request, url, env, ctx, corsHeaders);
      }

      if (pathname === '/api/vocab-image' && request.method === 'GET') {
        return await handleVocabImageRoute(request, url, env, ctx, corsHeaders);
      }

      if (pathname === '/api/vocab-image/stats' && request.method === 'GET') {
        return await handleVocabImageStatsRoute(request, env, ctx, corsHeaders);
      }

      if (pathname.startsWith('/api/script-font/') && request.method === 'GET') {
        const rawFilename = pathname.slice('/api/script-font/'.length);
        return await handleScriptFontRoute(request, rawFilename, env, corsHeaders);
      }

      if (pathname.startsWith('/api/etymology/svg-pack/') && request.method === 'GET') {
        const rawPack = pathname.slice('/api/etymology/svg-pack/'.length);
        return await handleEtymologySvgPackRoute(request, rawPack, env, corsHeaders);
      }

      if (pathname === '/api/etymology/stats' && request.method === 'GET') {
        return await handleEtymologyStatsRoute(request, env, corsHeaders);
      }

      if (pathname === '/api/notebook/vault' && request.method === 'GET') {
        return await handleNotebookVaultGet(request, url, env, corsHeaders);
      }

      if (pathname === '/api/notebook/vault' && (request.method === 'PUT' || request.method === 'POST')) {
        return await handleNotebookVaultWrite(request, url, env, corsHeaders);
      }

      if (pathname === '/api/image-search' && request.method === 'GET') {
        return await handleImageSearchRoute(request, url, ctx, corsHeaders);
      }

      if (pathname === '/api/image-proxy' && request.method === 'GET') {
        return await handleImageProxyRoute(request, url, ctx, corsHeaders);
      }

      if (pathname === '/' || pathname === '/health') {
        return jsonResponse(
          {
            ok: true,
            service: 'hancidian-edge',
            version: '8.3.0',
            hourly_cap: hourlyCap,
            hour_slot: slot.key,
            hour_label: slot.label,
            server_now_ms: nowMs,
            reset_in_ms: slot.resetInMs,
            bindings: {
              do: Boolean(env?.TRAFFIC_DO),
              kv: Boolean(env?.TRAFFIC_KV),
              r2: Boolean(env?.TTS_R2),
              img_r2: Boolean(env?.IMG_R2),
            },
            voices: NEURAL_VOICE_MAP,
            endpoints: [
              'POST /api/traffic/enter',
              'POST /api/traffic/heartbeat',
              'POST /api/traffic/leave',
              'GET /api/traffic/status',
              'GET/POST /api/translate',
              'GET/POST /api/tts',
              'GET /api/vocab-image',
              'GET /api/vocab-image/stats',
              'GET /api/script-font/:filename',
              'GET /api/etymology/svg-pack/:pack',
              'GET /api/etymology/stats',
              'GET/PUT/POST /api/notebook/vault',
              'GET /api/image-search',
              'GET /api/image-proxy',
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
