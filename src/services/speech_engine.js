/**
 * Tier-1 (0-Token) — HanCidian v6.0.0 Neural Mandarin Speech Engine (TTS & STT)
 *
 * Features:
 *  - Dual AI Neural Voices app-wide: Female default (`zh-CN-XiaoxiaoNeural`) & Male (`zh-CN-YunxiNeural`).
 *  - Persists user voice preferences in `localStorage` (`hancidian_voice_prefs_v6`).
 *  - Optional Cloudflare Worker `/api/tts` Neural MP3 proxy with 100-entry LRU Blob cache.
 *  - Automatic offline/no-proxy fallback to `pickChineseNeuralVoices()` (Microsoft Xiaoxiao Online (Natural),
 *    Microsoft Yunxi Online (Natural), Google 普通话) with pitch separation Female 1.06 / Male 0.84
 *    when the device only exposes 1 Chinese voice.
 *  - Dialogue playback (`speakChineseDialogue`) alternating Male / Female speakers cleanly.
 *  - 100% backward-compatible `speakChinese`, `isSpeechRecognitionSupported`, `startChineseListening`,
 *    and safe to import & unit-test under Node.js.
 */

import {
  pickChineseNeuralVoices,
  selectChineseVoicesFromList,
} from './hsk_audio_engine.js';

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

const MAX_TTS_BLOB_CACHE = 100;
const ttsBlobLruCache = new Map(); // key -> blobUrl (Map insertion order = LRU -> MRU)
const memoryStorage = new Map();

let cachedBrowserVoices = null;
let activeRunId = 0;
let activeAudioEl = null;
let activeUtteranceCancel = null;

function isBrowserSpeechAvailable() {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function isBrowserAudioAvailable() {
  return typeof Audio !== 'undefined';
}

function normalizeGender(raw, fallback = 'female') {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'male' || s === 'm' || s === 'nam' || s === 'zh-cn-yunxineural') return 'male';
  if (s === 'female' || s === 'f' || s === 'nu' || s === 'nữ' || s === 'n' || s === 'zh-cn-xiaoxiaoneural') {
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

function resolveTtsEndpoint(rawProxyUrl) {
  const clean = normalizeProxyUrl(rawProxyUrl);
  if (!clean) return '';
  if (/\/api\/tts(?:\?|$)/i.test(clean)) return clean;
  return `${clean}/api/tts`;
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
 * Includes `.toString()` returning `label` so it works seamlessly as both object and string.
 */
export function getActiveVoiceSummary(opts = {}) {
  const prefs = getVoicePrefs();
  const gender = opts.gender !== undefined ? normalizeGender(opts.gender, prefs.gender) : prefs.gender;
  const rate = opts.rate !== undefined ? clampRate(opts.rate, prefs.rate) : prefs.rate;
  const ttsProxyUrl = opts.ttsProxyUrl !== undefined ? normalizeProxyUrl(opts.ttsProxyUrl) : prefs.ttsProxyUrl;
  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;
  const genderVi = gender === 'male' ? 'Nam AI' : 'Nữ AI';

  if (ttsProxyUrl) {
    const label = `Giọng ${genderVi} · ${voiceId} (Neural Cloud)`;
    return {
      gender,
      voiceId,
      voiceName: voiceId,
      mode: 'proxy_neural',
      hasDistinctPair: true,
      pitch: 1.0,
      rate,
      ttsProxyUrl,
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
  let label = `Giọng ${genderVi} · ${voiceId} (mặc định hệ thống)`;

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
    ttsBlobLruCache.delete(key);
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
}

export function getTtsCacheStats() {
  return {
    size: ttsBlobLruCache.size,
    maxEntries: MAX_TTS_BLOB_CACHE,
  };
}

async function fetchNeuralProxyBlobUrl(proxyUrl, text, gender, rate, fetchImpl = null) {
  const endpoint = resolveTtsEndpoint(proxyUrl);
  if (!endpoint) return null;
  const fnFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
  if (!fnFetch || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }

  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;
  const rateNorm = clampRate(rate);
  const cacheKey = `${endpoint}|${gender}|${voiceId}|${rateNorm}|${text}`;
  const cached = lruGetBlobUrl(cacheKey);
  if (cached) return cached;

  const sep = endpoint.includes('?') ? '&' : '?';
  const reqUrl =
    `${endpoint}${sep}text=${encodeURIComponent(text)}` +
    `&voice=${encodeURIComponent(gender)}` +
    `&voiceId=${encodeURIComponent(voiceId)}` +
    `&rate=${encodeURIComponent(String(rateNorm))}`;

  const resp = await fnFetch(reqUrl, { method: 'GET' });
  if (!resp || !resp.ok) {
    throw new Error(`TTS proxy HTTP ${resp ? resp.status : 'NO_RESPONSE'}`);
  }
  const blob = await resp.blob();
  if (!blob || blob.size < 128) {
    throw new Error('TTS proxy returned empty audio');
  }
  const blobUrl = URL.createObjectURL(blob);
  lruSetBlobUrl(cacheKey, blobUrl);
  return blobUrl;
}

function playBlobUrlAudio(blobUrl, rate, myRunId) {
  if (!isBrowserAudioAvailable()) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      if (activeAudioEl === audio) activeAudioEl = null;
      resolve(Boolean(ok && activeRunId === myRunId));
    };

    const audio = new Audio(blobUrl);
    audio.preload = 'auto';
    try {
      audio.playbackRate = clampRate(rate);
    } catch {
      // ignore if browser disallows custom playbackRate
    }
    activeAudioEl = audio;

    const watchdog = setTimeout(() => done(false), 30000);
    audio.onended = () => done(true);
    audio.onerror = () => done(false);

    try {
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => done(false));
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

async function speakSingleTurnInternal(cleanText, gender, rate, ttsProxyUrl, myRunId, opts = {}) {
  if (activeRunId !== myRunId) return { ok: false, cancelled: true };

  // 1. Try Cloudflare Worker `/api/tts` Neural MP3 proxy (with 100-entry LRU Blob cache)
  if (ttsProxyUrl) {
    try {
      const blobUrl = await fetchNeuralProxyBlobUrl(ttsProxyUrl, cleanText, gender, rate, opts.fetchImpl);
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
      // Seamless fallback to Web Neural SpeechSynthesis when proxy fails or offline
    }
  }

  // 2. Fallback: pickChineseNeuralVoices() -> Microsoft Xiaoxiao/Yunxi Online (Natural) / Google 普通话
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
 */
export function stopChineseSpeech() {
  activeRunId += 1;
  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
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

/**
 * Speak Mandarin Chinese text using Neural AI Female (`zh-CN-XiaoxiaoNeural`, default)
 * or Male (`zh-CN-YunxiNeural`) voice.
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
  const ttsProxyUrl = effectiveOpts.ttsProxyUrl !== undefined
    ? normalizeProxyUrl(effectiveOpts.ttsProxyUrl)
    : prefs.ttsProxyUrl;
  const voiceId = NEURAL_VOICES[gender] || NEURAL_VOICES.female;

  const clean = stripPinyinMarkup(text);
  if (!clean) {
    return { ok: false, error: 'Không có nội dung để đọc.', gender, voiceId };
  }

  const hasBrowserSpeech = isBrowserSpeechAvailable();
  const canUseProxy = Boolean(ttsProxyUrl && (typeof effectiveOpts.fetchImpl === 'function' || typeof fetch === 'function') && isBrowserAudioAvailable());

  if (!hasBrowserSpeech && !canUseProxy) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.', gender, voiceId };
  }

  stopChineseSpeech();
  const myRunId = activeRunId;

  const promise = speakSingleTurnInternal(clean, gender, effectiveRate, ttsProxyUrl, myRunId, effectiveOpts)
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
    mode: ttsProxyUrl ? 'proxy_neural' : 'browser_neural',
    promise,
  };
}

/**
 * Play a multi-turn Mandarin dialogue alternating Male / Female Neural AI voices.
 *
 * @param {Array<{ speaker?: string, gender?: string, text: string, rate?: number } | string>} turns
 * @param {object} [opts] - `{ rate, pauseMs, ttsProxyUrl, onTurnStart, onTurnEnd, onComplete, onError, signal, fetchImpl }`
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
  const ttsProxyUrl = opts.ttsProxyUrl !== undefined
    ? normalizeProxyUrl(opts.ttsProxyUrl)
    : prefs.ttsProxyUrl;

  if (!isBrowserSpeechAvailable() && !(ttsProxyUrl && isBrowserAudioAvailable())) {
    return { ok: false, error: 'Trình duyệt không hỗ trợ đọc giọng nói.', spokenCount: 0, cancelled: false };
  }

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

      const res = await speakSingleTurnInternal(turn.text, turn.gender, turnRate, ttsProxyUrl, myRunId, opts);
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
  memoryStorage.delete(VOICE_PREFS_STORAGE_KEY);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.removeItem(VOICE_PREFS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}
