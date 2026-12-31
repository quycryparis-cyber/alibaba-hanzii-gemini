/**
 * Tier-1 (0-Token) — HanCidian v7.0.0 Neural Mandarin Speech Engine (TTS & STT)
 *
 * Features:
 *  - Dual AI Neural Voices app-wide: Female default (`zh-CN-XiaoxiaoNeural`) & Male (`zh-CN-YunxiNeural`).
 *  - Automatic Cloudflare Edge Worker + R2 Neural MP3 playback (`resolveEffectiveTtsProxyUrl`)
 *    on every browser/mobile device (Android/iOS/Chrome/Brave/Desktop) with zero manual setup.
 *  - Persistent Browser Cache API (`hancidian-tts-v7`) + 40-entry LRU Blob URL cache (`TTS_MAX_ACTIVE_BLOB_URLS`).
 *  - Shared single gesture-unlocked `<audio>` element (`unlockMobileAudio`) so async `await fetch`
 *    never hits iOS/Android autoplay restrictions.
 *  - Canonical `+0%` Worker requests + single client-side `audio.playbackRate` scaling (0 double-speed bugs).
 *  - 1 retry with 6s timeout before falling back to browser `speechSynthesis` ONLY when offline or Worker fails.
 *  - Exports `fetchSharedTtsArrayBuffer` for DSP Pronunciation Scorer reference decoding & `cancelSpeech` alias.
 *  - 100% backward-compatible `DEFAULT_VOICE_PREFS`, `speakChinese`, `speakChineseDialogue`,
 *    `isSpeechRecognitionSupported`, `startChineseListening`, and safe to import/test in Node.js.
 */

import {
  TTS_CACHE_STORAGE_NAME,
  TTS_MAX_ACTIVE_BLOB_URLS,
  resolveEffectiveTtsProxyUrl,
} from '../core/runtime_config.js';
import {
  pickChineseNeuralVoices,
  selectChineseVoicesFromList,
} from './hsk_audio_engine.js';

export { resolveEffectiveTtsProxyUrl } from '../core/runtime_config.js';

export const VOICE_PREFS_STORAGE_KEY = 'hancidian_voice_prefs_v6';

export const NEURAL_VOICES = Object.freeze({
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural',
});

export const DEFAULT_VOICE_PREFS = Object.freeze({
  gender: 'female',
  rate: 0.92,
  ttsProxyUrl: '',
});

const MAX_TTS_BLOB_CACHE = TTS_MAX_ACTIVE_BLOB_URLS; // 40 active Blob URLs max
const TTS_FETCH_TIMEOUT_MS = 6000;
const TTS_FETCH_MAX_RETRIES = 1;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const ttsBlobLruCache = new Map(); // canonicalKey -> blobUrl (Map insertion order = LRU -> MRU)
const inFlightBufferFetches = new Map(); // canonicalKey -> Promise<ArrayBuffer | null>
const memoryStorage = new Map();

let cachedBrowserVoices = null;
let activeRunId = 0;
let sharedAudioEl = null;
let mobileAudioUnlocked = false;
let gestureUnlockAttached = false;
let activeAudioCancel = null;
let activeUtteranceCancel = null;

function isBrowserSpeechAvailable() {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function isBrowserAudioAvailable() {
  return typeof Audio !== 'undefined' || (typeof document !== 'undefined' && typeof document.createElement === 'function');
}

function isNavigatorOnline() {
  if (typeof navigator === 'undefined') return true;
  if (typeof navigator.onLine === 'boolean') return navigator.onLine;
  return true;
}

function normalizeGender(raw, fallback = 'female') {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'nam' || s === 'yunxi' || s === 'zh-cn-yunxineural') return 'male';
  if (
    s === 'female' ||
    s === 'f' ||
    s === 'nu' ||
    s === 'nữ' ||
    s === 'n' ||
    s === 'xiaoxiao' ||
    s === 'zh-cn-xiaoxiaoneural'
  ) {
    return 'female';
  }
  return fallback === 'male' ? 'male' : 'female';
}

function clampRate(rate, fallback = DEFAULT_VOICE_PREFS.rate) {
  const num = Number(rate);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Number(Math.max(0.5, Math.min(1.5, num)).toFixed(2));
}

function normalizeProxyUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return s.replace(/\/+$/, '');
}

function stripPinyinMarkup(text) {
  return String(text ?? '')
    .replace(/\{\{py:[^}]*\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readRawPrefs() {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage.getItem(VOICE_PREFS_STORAGE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
  return memoryStorage.has(VOICE_PREFS_STORAGE_KEY) ? memoryStorage.get(VOICE_PREFS_STORAGE_KEY) : null;
}

function writeRawPrefs(jsonStr) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(VOICE_PREFS_STORAGE_KEY, jsonStr);
      return true;
    }
  } catch {
    // ignore storage access errors
  }
  memoryStorage.set(VOICE_PREFS_STORAGE_KEY, jsonStr);
  return true;
}

function getOrCreateSharedAudioEl() {
  if (!isBrowserAudioAvailable()) return null;
  if (!sharedAudioEl) {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      sharedAudioEl = document.createElement('audio');
    } else if (typeof Audio !== 'undefined') {
      sharedAudioEl = new Audio();
    }
    if (sharedAudioEl) {
      sharedAudioEl.preload = 'auto';
      try {
        sharedAudioEl.playsInline = true;
      } catch {
        // ignore
      }
    }
  }
  return sharedAudioEl;
}

function attachPassiveGestureUnlock() {
  if (gestureUnlockAttached || typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
    return;
  }
  gestureUnlockAttached = true;
  const onGesture = () => {
    unlockMobileAudio();
    if (mobileAudioUnlocked) {
      try {
        document.removeEventListener('pointerdown', onGesture, true);
        document.removeEventListener('touchstart', onGesture, true);
        document.removeEventListener('click', onGesture, true);
      } catch {
        // ignore
      }
    }
  };
  try {
    document.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    document.addEventListener('touchstart', onGesture, { capture: true, passive: true });
    document.addEventListener('click', onGesture, { capture: true, passive: true });
  } catch {
    // ignore
  }
}

/**
 * Unlock the shared `<audio>` element synchronously inside a user-gesture handler
 * so subsequent async `await fetch` TTS playback succeeds on iOS Safari & Android Chrome/Brave.
 */
export function unlockMobileAudio() {
  if (!isBrowserAudioAvailable()) return false;
  attachPassiveGestureUnlock();
  const audio = getOrCreateSharedAudioEl();
  if (!audio) return false;
  if (mobileAudioUnlocked) return true;

  // Never interrupt audio that is already actively playing
  if (audio.paused === false && audio.src && audio.src !== SILENT_WAV_DATA_URI) {
    mobileAudioUnlocked = true;
    return true;
  }

  try {
    const prevMuted = audio.muted;
    audio.muted = true;
    audio.src = SILENT_WAV_DATA_URI;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        try {
          if (audio.src === SILENT_WAV_DATA_URI) {
            audio.pause();
            audio.currentTime = 0;
          }
          audio.muted = prevMuted;
        } catch {
          // ignore
        }
        mobileAudioUnlocked = true;
      }).catch(() => {
        try {
          audio.muted = prevMuted;
        } catch {
          // ignore
        }
      });
    } else {
      audio.muted = prevMuted;
      mobileAudioUnlocked = true;
    }
  } catch {
    // ignore
  }
  return true;
}

/**
 * Load persisted voice preferences (`hancidian_voice_prefs_v6`).
 * Default: `{ gender: 'female', rate: 0.92, ttsProxyUrl: '' }`.
 */
export function getVoicePrefs() {
  const raw = readRawPrefs();
  if (!raw) {
    return { ...DEFAULT_VOICE_PREFS };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_VOICE_PREFS };
    }
    return {
      gender: normalizeGender(parsed.gender, DEFAULT_VOICE_PREFS.gender),
      rate: clampRate(parsed.rate, DEFAULT_VOICE_PREFS.rate),
      ttsProxyUrl: normalizeProxyUrl(parsed.ttsProxyUrl),
    };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

/**
 * Merge & persist partial voice preferences to `localStorage` (`hancidian_voice_prefs_v6`).
 */
export function setVoicePrefs(partial = {}) {
  const current = getVoicePrefs();
  const patch = partial && typeof partial === 'object' ? partial : {};
  const next = {
    gender: patch.gender !== undefined ? normalizeGender(patch.gender, current.gender) : current.gender,
    rate: patch.rate !== undefined ? clampRate(patch.rate, current.rate) : current.rate,
    ttsProxyUrl: patch.ttsProxyUrl !== undefined ? normalizeProxyUrl(patch.ttsProxyUrl) : current.ttsProxyUrl,
  };
  writeRawPrefs(JSON.stringify(next));
  return next;
}

function getSyncSelectedBrowserVoices(voicesOverride = null) {
  if (Array.isArray(voicesOverride)) {
    return selectChineseVoicesFromList(voicesOverride);
  }
  if (isBrowserSpeechAvailable()) {
    try {
      const list = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      if (list && list.length > 0) {
        cachedBrowserVoices = selectChineseVoicesFromList(list);
        return cachedBrowserVoices;
      }
    } catch {
      // ignore
    }
  }
  return cachedBrowserVoices || selectChineseVoicesFromList([]);
}

/**
 * Return structured summary of the currently active Neural AI voice configuration.
 * Reflects Cloud Neural (Xiaoxiao / Yunxi via Cloudflare Worker/R2) when online,
 * and falls back to browser voices when offline or explicitly disabled.
 */
export function getActiveVoiceSummary(opts = {}) {
  const prefs = getVoicePrefs();
  const gender = opts.gender !== undefined ? normalizeGender(opts.gender, prefs.gender) : prefs.gender;
  const rate = opts.rate !== undefined ? clampRate(opts.rate, prefs.rate) : prefs.rate;
  const rawProxyUrl = opts.ttsProxyUrl !== undefined ? normalizeProxyUrl(opts.ttsProxyUrl) : prefs.ttsProxyUrl;
  const effectiveProxyUrl = resolveEffectiveTtsProxyUrl(rawProxyUrl, {
    disableDefault: Boolean(opts.disableDefaultProxy),
  });
  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;
  const genderVi = gender === 'male' ? 'Nam AI' : 'Nữ AI';
  const voiceShort = gender === 'male' ? 'Yunxi' : 'Xiaoxiao';

  if (effectiveProxyUrl && isNavigatorOnline()) {
    const label = `Giọng ${genderVi} · ${voiceShort} (${voiceId} · Cloud Neural)`;
    return {
      gender,
      voiceId,
      voiceName: voiceId,
      mode: 'proxy_neural',
      hasDistinctPair: true,
      pitch: 1.0,
      rate,
      ttsProxyUrl: effectiveProxyUrl,
      label,
      summaryLabel: label,
      toString() {
        return this.label;
      },
    };
  }

  const picked = getSyncSelectedBrowserVoices(opts.voices);
  const chosenVoice = gender === 'male' ? picked.male : picked.female;
  const pitch = gender === 'male' ? picked.malePitch : picked.femalePitch;

  let mode = 'offline';
  let voiceName = voiceId;
  let label = `Giọng ${genderVi} · ${voiceId} (ngoại tuyến)`;

  if (chosenVoice && chosenVoice.name) {
    voiceName = chosenVoice.name;
    if (picked.hasDistinctPair) {
      mode = 'browser_neural';
      label = `Giọng ${genderVi} · ${chosenVoice.name}`;
    } else {
      mode = 'browser_pitch_split';
      label = `Giọng ${genderVi} · ${chosenVoice.name} (cao độ ${pitch.toFixed(2)})`;
    }
  }

  return {
    gender,
    voiceId,
    voiceName,
    mode,
    hasDistinctPair: Boolean(picked.hasDistinctPair),
    pitch,
    rate,
    ttsProxyUrl: '',
    label,
    summaryLabel: picked.summaryLabel || label,
    toString() {
      return this.label;
    },
  };
}

function lruGetBlobUrl(key) {
  if (!ttsBlobLruCache.has(key)) return null;
  const val = ttsBlobLruCache.get(key);
  // Refresh recency (LRU -> MRU)
  ttsBlobLruCache.delete(key);
  ttsBlobLruCache.set(key, val);
  return val;
}

function lruSetBlobUrl(key, blobUrl) {
  if (ttsBlobLruCache.has(key)) {
    const prev = ttsBlobLruCache.get(key);
    ttsBlobLruCache.delete(key);
    if (prev && prev !== blobUrl) {
      try {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(prev);
        }
      } catch {
        // ignore
      }
    }
  }
  while (ttsBlobLruCache.size >= MAX_TTS_BLOB_CACHE) {
    const oldestKey = ttsBlobLruCache.keys().next().value;
    const oldUrl = ttsBlobLruCache.get(oldestKey);
    ttsBlobLruCache.delete(oldestKey);
    try {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && oldUrl) {
        URL.revokeObjectURL(oldUrl);
      }
    } catch {
      // ignore revoke errors
    }
  }
  ttsBlobLruCache.set(key, blobUrl);
}

function clearTtsBlobCache() {
  for (const oldUrl of ttsBlobLruCache.values()) {
    try {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && oldUrl) {
        URL.revokeObjectURL(oldUrl);
      }
    } catch {
      // ignore
    }
  }
  ttsBlobLruCache.clear();
  inFlightBufferFetches.clear();
}

export function getTtsCacheStats() {
  return {
    size: ttsBlobLruCache.size,
    maxEntries: MAX_TTS_BLOB_CACHE,
    cacheStorageName: TTS_CACHE_STORAGE_NAME,
  };
}

function buildCanonicalTtsRequest(cleanText, opts = {}) {
  const prefs = getVoicePrefs();
  const rawGender = opts.gender ?? opts.speaker ?? opts.voice;
  const gender = rawGender !== undefined ? normalizeGender(rawGender, prefs.gender) : prefs.gender;
  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;
  const rawProxy = opts.ttsProxyUrl !== undefined ? opts.ttsProxyUrl : prefs.ttsProxyUrl;
  const endpoint = resolveEffectiveTtsProxyUrl(rawProxy, {
    disableDefault: Boolean(opts.disableDefaultProxy),
  });
  if (!endpoint) return null;

  // ALWAYS request canonical `+0%` from Worker/R2 so cache hit rate is maximized
  // and speed is applied ONLY once via `audio.playbackRate` on the client!
  const sep = endpoint.includes('?') ? '&' : '?';
  const reqUrl =
    `${endpoint}${sep}text=${encodeURIComponent(cleanText)}` +
    `&voice=${encodeURIComponent(gender)}` +
    `&voiceId=${encodeURIComponent(voiceId)}` +
    `&ssmlRate=%2B0%25`;
  const cacheKey = `${endpoint}|${gender}|${voiceId}|+0%|${cleanText}`;

  return { endpoint, reqUrl, cacheKey, gender, voiceId };
}

async function openPersistentTtsCache() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.caches && typeof globalThis.caches.open === 'function') {
      return await globalThis.caches.open(TTS_CACHE_STORAGE_NAME);
    }
  } catch {
    // Private mode / Node.js / restricted origin
  }
  return null;
}

async function fetchWithTimeout(fnFetch, url, timeoutMs = TTS_FETCH_TIMEOUT_MS) {
  const ms = Math.max(500, Number(timeoutMs) || TTS_FETCH_TIMEOUT_MS);
  if (typeof AbortController !== 'function') {
    return fnFetch(url, { method: 'GET' });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }, ms);
  try {
    return await fnFetch(url, { method: 'GET', signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch the canonical `+0%` Neural MP3 as an `ArrayBuffer` (for Web Audio API / DSP Pronunciation Scorer
 * and internal Blob URL construction). Checks persistent Browser Cache API (`hancidian-tts-v7`) first,
 * then retries Worker `/api/tts` once (6s timeout per attempt) and writes through to Cache API.
 *
 * @param {string} text - Mandarin text to synthesize
 * @param {object|string} [opts] - `{ gender, speaker, ttsProxyUrl, disableDefaultProxy, fetchImpl, timeoutMs, retries }` or `'female'|'male'`
 * @returns {Promise<ArrayBuffer|null>}
 */
export async function fetchSharedTtsArrayBuffer(text, opts = {}) {
  const normOpts = typeof opts === 'string' ? { gender: opts } : (opts && typeof opts === 'object' ? opts : {});
  const cleanText = stripPinyinMarkup(text);
  if (!cleanText) return null;

  const req = buildCanonicalTtsRequest(cleanText, normOpts);
  if (!req) return null;

  // 1. Check persistent Browser Cache API (`hancidian-tts-v7`) first (works even offline!)
  const cacheStorage = await openPersistentTtsCache();
  if (cacheStorage) {
    try {
      const hit = await cacheStorage.match(req.reqUrl);
      if (hit && hit.ok) {
        const cachedBuf = await hit.arrayBuffer();
        if (cachedBuf && cachedBuf.byteLength >= 128) {
          return cachedBuf;
        }
      }
    } catch {
      // ignore cache read error
    }
  }

  // 2. If offline and no explicit fetchImpl mock is supplied, skip network cleanly
  const fnFetch =
    typeof normOpts.fetchImpl === 'function'
      ? normOpts.fetchImpl
      : (typeof fetch === 'function' ? fetch : null);
  if (!fnFetch) return null;
  if (!normOpts.fetchImpl && !isNavigatorOnline()) {
    return null;
  }

  // 3. Deduplicate concurrent identical fetches
  const dedupeKey = normOpts.fetchImpl ? null : req.cacheKey;
  if (dedupeKey && inFlightBufferFetches.has(dedupeKey)) {
    const sharedBuf = await inFlightBufferFetches.get(dedupeKey);
    return sharedBuf ? sharedBuf.slice(0) : null;
  }

  const maxRetries = Math.max(0, Number(normOpts.retries ?? TTS_FETCH_MAX_RETRIES));
  const timeoutMs = Math.max(500, Number(normOpts.timeoutMs ?? TTS_FETCH_TIMEOUT_MS));

  const fetchTask = (async () => {
    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const resp = await fetchWithTimeout(fnFetch, req.reqUrl, timeoutMs);
        if (!resp || !resp.ok) {
          throw new Error(`TTS proxy HTTP ${resp ? resp.status : 'NO_RESPONSE'}`);
        }
        const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
        if (contentType.includes('application/json')) {
          throw new Error('TTS proxy returned JSON error instead of audio');
        }
        const buf =
          typeof resp.arrayBuffer === 'function'
            ? await resp.arrayBuffer()
            : typeof resp.blob === 'function'
              ? await (await resp.blob()).arrayBuffer()
              : null;
        if (!buf || buf.byteLength < 128) {
          throw new Error('TTS proxy returned empty audio');
        }

        // Write-through to persistent Browser Cache API (`hancidian-tts-v7`)
        if (cacheStorage && typeof Response !== 'undefined') {
          try {
            await cacheStorage.put(
              req.reqUrl,
              new Response(buf.slice(0), {
                status: 200,
                headers: {
                  'Content-Type': 'audio/mpeg',
                  'Cache-Control': 'public, max-age=2592000, immutable',
                  'X-Voice-Id': req.voiceId,
                },
              }),
            );
          } catch {
            // ignore quota / cache put failures
          }
        }
        return buf;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 280));
        }
      }
    }
    throw lastError || new Error('TTS_FETCH_FAILED');
  })();

  if (dedupeKey) {
    inFlightBufferFetches.set(dedupeKey, fetchTask);
  }
  try {
    const result = await fetchTask;
    return dedupeKey && result ? result.slice(0) : result;
  } finally {
    if (dedupeKey && inFlightBufferFetches.get(dedupeKey) === fetchTask) {
      inFlightBufferFetches.delete(dedupeKey);
    }
  }
}

/**
 * Fetch (or reuse from LRU / Cache API) a Blob URL for canonical `+0%` Neural MP3 audio.
 * Enforces an LRU cap of `<= 40` active Blob URLs (`TTS_MAX_ACTIVE_BLOB_URLS`).
 *
 * @param {string} text - Mandarin text to synthesize
 * @param {object|string} [opts] - `{ gender, speaker, ttsProxyUrl, disableDefaultProxy, fetchImpl, timeoutMs, retries }` or `'female'|'male'`
 * @returns {Promise<string|null>}
 */
export async function fetchSharedTtsBlobUrl(text, opts = {}) {
  const normOpts = typeof opts === 'string' ? { gender: opts } : (opts && typeof opts === 'object' ? opts : {});
  const cleanText = stripPinyinMarkup(text);
  if (!cleanText) return null;

  const req = buildCanonicalTtsRequest(cleanText, normOpts);
  if (!req) return null;

  const cachedBlobUrl = lruGetBlobUrl(req.cacheKey);
  if (cachedBlobUrl) return cachedBlobUrl;

  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') {
    return null;
  }

  const buf = await fetchSharedTtsArrayBuffer(cleanText, normOpts);
  if (!buf || buf.byteLength < 128) return null;

  // Re-check LRU in case a concurrent call already created a Blob URL for the same key
  const raceCached = lruGetBlobUrl(req.cacheKey);
  if (raceCached) return raceCached;

  const blob = new Blob([buf], { type: 'audio/mpeg' });
  const blobUrl = URL.createObjectURL(blob);
  lruSetBlobUrl(req.cacheKey, blobUrl);
  return blobUrl;
}

function playBlobUrlAudio(blobUrl, rate, myRunId) {
  const audio = getOrCreateSharedAudioEl();
  if (!audio) return Promise.resolve(false);

  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      if (activeAudioCancel === cancelMe) activeAudioCancel = null;
      audio.onended = null;
      audio.onerror = null;
      resolve(Boolean(ok && activeRunId === myRunId));
    };

    const cancelMe = () => {
      try {
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
      } catch {
        // ignore
      }
      done(false);
    };

    activeAudioCancel = cancelMe;

    try {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.muted = false;
      audio.src = blobUrl;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore if metadata not yet loaded
      }
      try {
        audio.preservesPitch = true;
        audio.mozPreservesPitch = true;
        audio.webkitPreservesPitch = true;
      } catch {
        // ignore
      }
      // Apply playback speed ONCE on the client (Worker audio is always canonical +0%)
      audio.playbackRate = clampRate(rate);
    } catch {
      done(false);
      return;
    }

    const watchdog = setTimeout(() => done(false), 30000);
    audio.onended = () => done(true);
    audio.onerror = () => done(false);

    try {
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          mobileAudioUnlocked = true;
        }).catch(() => done(false));
      } else {
        mobileAudioUnlocked = true;
      }
    } catch {
      done(false);
    }
  });
}

function chunkChineseText(text, maxChars = 140) {
  const clean = stripPinyinMarkup(text);
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const segments = clean.split(/(?<=[。！？；!?])/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let buf = '';
  for (const seg of segments) {
    if ((buf + seg).length <= maxChars) {
      buf += seg;
    } else {
      if (buf) chunks.push(buf);
      if (seg.length <= maxChars) {
        buf = seg;
      } else {
        for (let i = 0; i < seg.length; i += maxChars) {
          chunks.push(seg.slice(i, i + maxChars));
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function speakChunkViaWebNeural(chunk, pickedVoices, gender, rate, myRunId) {
  if (!isBrowserSpeechAvailable() || activeRunId !== myRunId) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      if (activeUtteranceCancel === cancelMe) activeUtteranceCancel = null;
      resolve(Boolean(ok && activeRunId === myRunId));
    };

    const cancelMe = () => finish(false);
    activeUtteranceCancel = cancelMe;

    const utter = new SpeechSynthesisUtterance(chunk);
    utter.lang = 'zh-CN';
    utter.rate = clampRate(rate);

    if (gender === 'male') {
      if (pickedVoices.male) utter.voice = pickedVoices.male;
      utter.pitch = pickedVoices.malePitch; // 1.0 when distinct pair, 0.84 when single voice
    } else {
      if (pickedVoices.female) utter.voice = pickedVoices.female;
      utter.pitch = pickedVoices.femalePitch; // 1.0 when distinct pair, 1.06 when single voice
    }

    const watchdogMs = Math.max(8000, Math.round((chunk.length * 520) / Math.max(0.5, utter.rate)) + 4000);
    const watchdog = setTimeout(() => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finish(true);
    }, watchdogMs);

    utter.onend = () => finish(true);
    utter.onerror = () => finish(false);

    try {
      window.speechSynthesis.speak(utter);
    } catch {
      finish(false);
    }
  });
}

async function resolveBrowserNeuralVoices() {
  if (!isBrowserSpeechAvailable()) {
    return selectChineseVoicesFromList([]);
  }
  try {
    const syncList = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    if (syncList && syncList.length > 0) {
      cachedBrowserVoices = selectChineseVoicesFromList(syncList);
      return cachedBrowserVoices;
    }
  } catch {
    // fall through to async wait
  }
  cachedBrowserVoices = await pickChineseNeuralVoices(1200);
  return cachedBrowserVoices;
}

async function speakSingleTurnInternal(cleanText, gender, rate, effectiveProxyUrl, myRunId, opts = {}) {
  if (activeRunId !== myRunId) return { ok: false, cancelled: true };

  // 1. Primary path: Cloudflare Worker `/api/tts` + R2 + Cache API (`hancidian-tts-v7`) + 40-LRU Blob URL
  if (effectiveProxyUrl && isBrowserAudioAvailable()) {
    try {
      const blobUrl = await fetchSharedTtsBlobUrl(cleanText, {
        gender,
        ttsProxyUrl: effectiveProxyUrl,
        disableDefaultProxy: Boolean(opts.disableDefaultProxy),
        fetchImpl: opts.fetchImpl,
        timeoutMs: opts.timeoutMs,
        retries: opts.retries,
      });
      if (blobUrl && activeRunId === myRunId) {
        const played = await playBlobUrlAudio(blobUrl, rate, myRunId);
        if (played) {
          return { ok: true, mode: 'proxy_neural', gender, voiceId: NEURAL_VOICES[gender] };
        }
        if (activeRunId !== myRunId) {
          return { ok: false, cancelled: true };
        }
      }
    } catch {
      // Fall back to browser speechSynthesis ONLY when offline or Worker fails
    }
  }

  // 2. Offline / Worker-unavailable fallback: pickChineseNeuralVoices()
  if (!isBrowserSpeechAvailable()) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.', mode: 'unsupported', gender };
  }

  const picked = await resolveBrowserNeuralVoices();
  if (activeRunId !== myRunId) return { ok: false, cancelled: true };

  const chunks = chunkChineseText(cleanText, 140);
  for (const chunk of chunks) {
    if (activeRunId !== myRunId) return { ok: false, cancelled: true };
    const ok = await speakChunkViaWebNeural(chunk, picked, gender, rate, myRunId);
    if (activeRunId !== myRunId) return { ok: false, cancelled: true };
    if (!ok) {
      return { ok: false, mode: 'browser_neural', gender, voiceId: NEURAL_VOICES[gender] };
    }
  }

  return {
    ok: true,
    mode: picked.hasDistinctPair ? 'browser_neural' : 'browser_pitch_split',
    gender,
    voiceId: NEURAL_VOICES[gender],
    voiceName: gender === 'male' ? picked.male?.name || '' : picked.female?.name || '',
  };
}

/**
 * Stop any active audio playback, speechSynthesis utterance, or ongoing dialogue.
 * Preserves `sharedAudioEl` so mobile gesture unlock stays intact for subsequent plays.
 */
export function stopChineseSpeech() {
  activeRunId += 1;
  if (activeAudioCancel) {
    try {
      activeAudioCancel();
    } catch {
      // ignore
    }
    activeAudioCancel = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.onended = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.pause();
    } catch {
      // ignore
    }
  }
  if (activeUtteranceCancel) {
    try {
      activeUtteranceCancel();
    } catch {
      // ignore
    }
    activeUtteranceCancel = null;
  }
  if (isBrowserSpeechAvailable()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/** Alias of `stopChineseSpeech` for convenience across UI/DSP callers. */
export const cancelSpeech = stopChineseSpeech;

/**
 * Speak Mandarin Chinese text using Neural AI Female (`zh-CN-XiaoxiaoNeural`, default)
 * or Male (`zh-CN-YunxiNeural`) voice via Cloudflare Worker/R2 with offline fallback.
 *
 * Signature is 100% backward compatible with `speakChinese(text, rate)`:
 *  - `speakChinese(text)`
 *  - `speakChinese(text, 0.9)`
 *  - `speakChinese(text, 0.92, { gender: 'male', ttsProxyUrl: 'https://.../api/tts' })`
 *  - `speakChinese(text, { gender: 'female', rate: 0.88 })`
 */
export function speakChinese(text, rate, opts = {}) {
  let effectiveOpts = opts && typeof opts === 'object' ? opts : {};
  let rateArg = rate;
  if (rate && typeof rate === 'object') {
    effectiveOpts = rate;
    rateArg = rate.rate;
  }

  const prefs = getVoicePrefs();
  const gender = effectiveOpts.gender !== undefined
    ? normalizeGender(effectiveOpts.gender, prefs.gender)
    : prefs.gender;
  const effectiveRate = clampRate(
    rateArg !== undefined ? rateArg : effectiveOpts.rate,
    prefs.rate,
  );
  const rawProxyUrl = effectiveOpts.ttsProxyUrl !== undefined
    ? normalizeProxyUrl(effectiveOpts.ttsProxyUrl)
    : prefs.ttsProxyUrl;
  const effectiveProxyUrl = resolveEffectiveTtsProxyUrl(rawProxyUrl, {
    disableDefault: Boolean(effectiveOpts.disableDefaultProxy),
  });
  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;

  const clean = stripPinyinMarkup(text);
  if (!clean) {
    return { ok: false, error: 'Không có nội dung để đọc.', gender, voiceId };
  }

  const hasBrowserSpeech = isBrowserSpeechAvailable();
  const canUseProxy = Boolean(
    effectiveProxyUrl &&
    (typeof effectiveOpts.fetchImpl === 'function' || typeof fetch === 'function') &&
    isBrowserAudioAvailable(),
  );

  if (!hasBrowserSpeech && !canUseProxy) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.', gender, voiceId };
  }

  // Synchronously unlock shared mobile <audio> inside the user click stack BEFORE any await
  unlockMobileAudio();
  stopChineseSpeech();
  const myRunId = activeRunId;

  const promise = speakSingleTurnInternal(clean, gender, effectiveRate, effectiveProxyUrl, myRunId, effectiveOpts)
    .then((res) => {
      if (res?.ok) effectiveOpts.onEnd?.(res);
      return res;
    })
    .catch((err) => {
      effectiveOpts.onError?.(err);
      return { ok: false, error: err?.message || String(err), gender, voiceId };
    });

  return {
    ok: true,
    gender,
    voiceId,
    rate: effectiveRate,
    mode: effectiveProxyUrl && isNavigatorOnline() ? 'proxy_neural' : 'browser_neural',
    promise,
  };
}

/**
 * Play a multi-turn Mandarin dialogue alternating Male / Female Neural AI voices.
 *
 * @param {Array<{ speaker?: string, gender?: string, text: string, rate?: number } | string>} turns
 * @param {object} [opts] - `{ rate, pauseMs, ttsProxyUrl, disableDefaultProxy, onTurnStart, onTurnEnd, onComplete, onError, signal, fetchImpl }`
 */
export async function speakChineseDialogue(turns = [], opts = {}) {
  const list = Array.isArray(turns) ? turns : [];
  const normalizedTurns = list
    .map((item, idx) => {
      if (typeof item === 'string') {
        const clean = stripPinyinMarkup(item);
        return clean ? { gender: idx % 2 === 0 ? 'female' : 'male', text: clean, rate: undefined } : null;
      }
      if (!item || typeof item !== 'object') return null;
      const clean = stripPinyinMarkup(item.text || item.cn || '');
      if (!clean) return null;
      const fallbackGender = idx % 2 === 0 ? 'female' : 'male';
      const rawSpeaker = item.gender ?? item.speaker;
      return {
        gender: rawSpeaker !== undefined ? normalizeGender(rawSpeaker, fallbackGender) : fallbackGender,
        text: clean,
        rate: item.rate,
      };
    })
    .filter(Boolean);

  if (normalizedTurns.length === 0) {
    return { ok: false, error: 'Không có lượt thoại để đọc.', spokenCount: 0, cancelled: false };
  }

  const prefs = getVoicePrefs();
  const baseRate = clampRate(opts.rate, prefs.rate);
  const pauseMs = Math.max(0, Math.min(3000, Number(opts.pauseMs ?? 320) || 0));
  const rawProxyUrl = opts.ttsProxyUrl !== undefined
    ? normalizeProxyUrl(opts.ttsProxyUrl)
    : prefs.ttsProxyUrl;
  const effectiveProxyUrl = resolveEffectiveTtsProxyUrl(rawProxyUrl, {
    disableDefault: Boolean(opts.disableDefaultProxy),
  });

  if (!isBrowserSpeechAvailable() && !(effectiveProxyUrl && isBrowserAudioAvailable())) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.', spokenCount: 0, cancelled: false };
  }

  unlockMobileAudio();
  stopChineseSpeech();
  const myRunId = activeRunId;

  const onAbort = () => {
    if (activeRunId === myRunId) stopChineseSpeech();
  };
  if (opts.signal) {
    if (opts.signal.aborted) {
      return { ok: false, spokenCount: 0, cancelled: true };
    }
    opts.signal.addEventListener?.('abort', onAbort, { once: true });
  }

  let spokenCount = 0;
  try {
    for (let i = 0; i < normalizedTurns.length; i += 1) {
      if (activeRunId !== myRunId || opts.signal?.aborted) {
        return { ok: false, spokenCount, cancelled: true };
      }
      const turn = normalizedTurns[i];
      const turnRate = turn.rate !== undefined ? clampRate(turn.rate, baseRate) : baseRate;
      const voiceId = NEURAL_VOICES[turn.gender];
      opts.onTurnStart?.(i, { ...turn, voiceId, rate: turnRate });

      const res = await speakSingleTurnInternal(turn.text, turn.gender, turnRate, effectiveProxyUrl, myRunId, opts);
      if (activeRunId !== myRunId || opts.signal?.aborted) {
        return { ok: false, spokenCount, cancelled: true };
      }
      if (res.ok) spokenCount += 1;
      opts.onTurnEnd?.(i, { ...turn, voiceId, rate: turnRate, ok: Boolean(res.ok) });

      if (i < normalizedTurns.length - 1 && pauseMs > 0) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }

    const summary = { ok: true, spokenCount, totalTurns: normalizedTurns.length, cancelled: false };
    opts.onComplete?.(summary);
    return summary;
  } catch (err) {
    opts.onError?.(err);
    return { ok: false, error: err?.message || String(err), spokenCount, cancelled: false };
  } finally {
    opts.signal?.removeEventListener?.('abort', onAbort);
  }
}

export function isSpeechRecognitionSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startChineseListening({ onInterim, onFinal, onError, onEnd }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    onError?.('Trình duyệt hiện tại chưa hỗ trợ thu âm trực tiếp — chị có thể gõ câu trả lời tiếng Trung hoặc Pinyin bên dưới nhé.');
    return null;
  }

  const recog = new SR();
  recog.lang = 'zh-CN';
  recog.continuous = false;
  recog.interimResults = true;
  recog.maxAlternatives = 1;

  let finalText = '';

  recog.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
      const piece = ev.results[i][0]?.transcript || '';
      if (ev.results[i].isFinal) finalText += piece;
      else interim += piece;
    }
    if (interim) onInterim?.(finalText + interim);
    if (finalText) onFinal?.(finalText.trim());
  };

  recog.onerror = (ev) => {
    const code = ev?.error || 'unknown';
    const msgMap = {
      'not-allowed': 'Chưa cấp quyền micro cho trình duyệt — hãy cho phép Micro rồi thử lại.',
      'no-speech': 'Chưa nghe thấy giọng nói — chị nói rõ hơn gần micro rồi thử lại nhé.',
      network: 'Lỗi kết nối khi nhận diện giọng nói — chị có thể gõ trực tiếp bên dưới.',
    };
    onError?.(msgMap[code] || `Lỗi nhận diện giọng nói (${code}).`);
  };

  recog.onend = () => onEnd?.();

  try {
    recog.start();
  } catch (err) {
    onError?.(err?.message || String(err));
    return null;
  }
  return recog;
}

export function _resetVoicePrefsForTests() {
  stopChineseSpeech();
  clearTtsBlobCache();
  cachedBrowserVoices = null;
  sharedAudioEl = null;
  mobileAudioUnlocked = false;
  memoryStorage.delete(VOICE_PREFS_STORAGE_KEY);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(VOICE_PREFS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}
