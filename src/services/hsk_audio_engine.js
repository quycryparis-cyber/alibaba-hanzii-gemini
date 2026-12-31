/**
 * Tier 1 (0-Token) — HanCidian v5.0.0 HSK 3.0 Neural Audio & Listening Exam Engine
 *
 * Features:
 *  - Authentic HSK 3.0 listening playback flow:
 *      Prelude Music (hsk3_prelude_music.mp3)
 *      -> Official Intro Announcement (hsk3_intro_hsk1..6.mp3)
 *      -> Continuous Part & Question Playback (Part Chime -> 第X题 -> F/M/N turns × read_times -> Answer Pause -> Q Chime)
 *      -> Ending Announcement (hsk3_end.mp3)
 *  - Dual Male–Female Chinese Neural Voice selection (`Xiaoxiao` + `Yunxi` on Edge/Chrome/macOS/iOS,
 *    with automatic pitch separation Male=0.84 / Female=1.06 when OS only provides 1 Chinese voice).
 *  - Optional Cloudflare Worker `/api/tts` MP3 proxy with Blob URL caching and seamless fallback to Web SpeechSynthesis.
 *  - 100% safe to import & unit-test under Node.js (zero top-level `window`/`Audio`/`speechSynthesis` assumptions).
 */

export const HSK_AUDIO_FILES = Object.freeze({
  prelude: 'hsk3_prelude_music.mp3',
  partChime: 'hsk3_chime_part.mp3',
  qChime: 'hsk3_chime_q.mp3',
  end: 'hsk3_end.mp3',
  introByLevel: Object.freeze({
    1: 'hsk3_intro_hsk1.mp3',
    2: 'hsk3_intro_hsk2.mp3',
    3: 'hsk3_intro_hsk3.mp3',
    4: 'hsk3_intro_hsk4.mp3',
    5: 'hsk3_intro_hsk5.mp3',
    6: 'hsk3_intro_hsk6.mp3',
  }),
});

export const HSK_LISTENING_SPEEDS = Object.freeze({
  1: 0.75,
  2: 0.75,
  3: 0.75,
  4: 0.90,
  5: 1.00,
  6: 1.00,
});

export const DEFAULT_NEURAL_VOICE_IDS = Object.freeze({
  F: 'zh-CN-XiaoxiaoNeural',
  M: 'zh-CN-YunxiNeural',
  N: 'zh-CN-XiaoxiaoNeural',
});

const MAX_TTS_BLOB_CACHE = 80;
const ttsBlobCache = new Map();

/**
 * Parse an HSK level input (number or string like '4', 'HSK 5', '7-9') into a positive integer.
 */
export function normalizeHskLevel(level) {
  if (typeof level === 'number' && Number.isFinite(level)) {
    return Math.max(1, Math.round(level));
  }
  const raw = String(level ?? '').trim();
  if (!raw) return 1;
  if (/7\s*[-–~]\s*9/.test(raw)) return 7;
  const match = raw.match(/\d+/);
  if (match) {
    const parsed = Number.parseInt(match[0], 10);
    if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  }
  return 1;
}

/**
 * Official HSK 3.0 listening playback speed by level:
 *  - HSK 1, 2, 3 -> 0.75x
 *  - HSK 4       -> 0.90x
 *  - HSK 5, 6, 7-9 -> 1.00x
 */
export function getHskListeningSpeed(level) {
  const lv = normalizeHskLevel(level);
  if (lv <= 3) return 0.75;
  if (lv === 4) return 0.90;
  return 1.00;
}

/**
 * Return paths to the 5 pre-rendered HSK 3.0 MP3 audio assets for a given level.
 */
export function getHskAudioAssets(level, baseUrl = '.') {
  const lv = Math.min(6, Math.max(1, normalizeHskLevel(level)));
  const cleanBase = String(baseUrl ?? '.').replace(/\/+$/, '');
  const prefix = cleanBase ? `${cleanBase}/assets/audio` : 'assets/audio';
  return {
    prelude: `${prefix}/${HSK_AUDIO_FILES.prelude}`,
    intro: `${prefix}/${HSK_AUDIO_FILES.introByLevel[lv]}`,
    partChime: `${prefix}/${HSK_AUDIO_FILES.partChime}`,
    qChime: `${prefix}/${HSK_AUDIO_FILES.qChime}`,
    end: `${prefix}/${HSK_AUDIO_FILES.end}`,
  };
}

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

function stripPinyinMarkup(text) {
  return String(text ?? '')
    .replace(/\{\{py:[^}]*\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure voice selector from a SpeechSynthesisVoice[] list (also unit-testable in Node.js).
 */
export function selectChineseVoicesFromList(voices = []) {
  const list = Array.isArray(voices) ? voices.filter(Boolean) : [];
  const isZh = (v) =>
    /^zh/i.test(String(v.lang || '')) ||
    /chinese|mandarin|普通话|中文|xiaoxiao|xiaoyi|yunxi|yunjian|yunyang|kangkang|ting[-\s]?ting|meijia/i.test(
      String(v.name || '')
    );
  const isZhCn = (v) =>
    /^zh[-_]?cn/i.test(String(v.lang || '')) ||
    /普通话|mainland|xiaoxiao|xiaoyi|yunxi|yunjian|yunyang|kangkang|ting[-\s]?ting/i.test(
      String(v.name || '')
    );

  const zhVoices = list.filter(isZh);
  const zhCnVoices = zhVoices.filter(isZhCn);
  const pool = zhCnVoices.length > 0 ? zhCnVoices : zhVoices;

  const findByPatterns = (candidates, patterns, excludeVoice = null) => {
    for (const re of patterns) {
      const hit = candidates.find(
        (v) =>
          (!excludeVoice || (v !== excludeVoice && v.name !== excludeVoice.name)) &&
          re.test(String(v.name || ''))
      );
      if (hit) return hit;
    }
    return null;
  };

  // Female (F) priority:
  // Microsoft Xiaoxiao Online (Natural) > Xiaoxiao > Xiaoyi > Google 普通话 > Tingting > Meijia > any zh-CN / zh
  const femalePatterns = [
    /microsoft\s+xiaoxiao.*online.*natural/i,
    /xiaoxiao.*natural/i,
    /xiaoxiao/i,
    /xiaoyi/i,
    /google\s*普通话|google.*zh[-_]?cn|google.*mandarin/i,
    /ting[-\s]?ting/i,
    /meijia/i,
  ];
  const maleNameHint = /yunxi|yunjian|yunyang|kangkang|yunhao|yunze|zhiwei|male|男/i;

  let female =
    findByPatterns(pool, femalePatterns) ||
    findByPatterns(zhVoices, femalePatterns) ||
    pool.find((v) => !maleNameHint.test(String(v.name || ''))) ||
    pool[0] ||
    zhVoices[0] ||
    null;

  // Male (M) priority:
  // Microsoft Yunxi Online (Natural) > Yunxi > Yunjian > Yunyang > Kangkang > any other zh-CN / zh voice
  const malePatterns = [
    /microsoft\s+yunxi.*online.*natural/i,
    /yunxi.*natural/i,
    /yunxi/i,
    /yunjian/i,
    /yunyang/i,
    /kangkang/i,
    /yunhao|yunze|zhiwei|male|男/i,
  ];

  let male =
    findByPatterns(pool, malePatterns, female) ||
    findByPatterns(zhVoices, malePatterns, female) ||
    pool.find((v) => v !== female && v.name !== female?.name) ||
    zhVoices.find((v) => v !== female && v.name !== female?.name) ||
    null;

  const hasDistinctPair = Boolean(female && male && female !== male && female.name !== male.name);
  if (!male && female) {
    male = female;
  }

  // Narrator (N) priority: Xiaoxiao > female
  const narrator =
    findByPatterns(pool, [/microsoft\s+xiaoxiao.*online.*natural/i, /xiaoxiao.*natural/i, /xiaoxiao/i]) ||
    female ||
    male ||
    null;

  const femalePitch = hasDistinctPair ? 1.0 : 1.06;
  const malePitch = hasDistinctPair ? 1.0 : 0.84;
  const narratorPitch = 1.0;

  let summaryLabel = 'Chưa phát hiện giọng tiếng Trung trên trình duyệt';
  if (hasDistinctPair) {
    summaryLabel = `Nữ: ${female.name} · Nam: ${male.name}`;
  } else if (female) {
    summaryLabel = `${female.name} (tách cao độ Nữ 1.06 / Nam 0.84)`;
  }

  return {
    female,
    male,
    narrator,
    hasDistinctPair,
    femalePitch,
    malePitch,
    narratorPitch,
    summaryLabel,
  };
}

/**
 * Scan `window.speechSynthesis.getVoices()` (waiting briefly for `voiceschanged` if initially empty)
 * and select the most natural Mandarin Female / Male / Narrator voice trio.
 */
export async function pickChineseNeuralVoices(timeoutMs = 1500) {
  if (!isBrowserSpeechAvailable()) {
    return {
      female: null,
      male: null,
      narrator: null,
      hasDistinctPair: false,
      femalePitch: 1.06,
      malePitch: 0.84,
      narratorPitch: 1.0,
      summaryLabel: 'Chế độ không có trình duyệt (Node/Offline)',
    };
  }

  const synth = window.speechSynthesis;
  let voices = [];
  try {
    voices = synth.getVoices ? synth.getVoices() : [];
  } catch {
    voices = [];
  }

  if (voices && voices.length > 0) {
    return selectChineseVoicesFromList(voices);
  }

  const loaded = await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        synth.removeEventListener?.('voiceschanged', onChanged);
      } catch {
        // ignore
      }
      let next = [];
      try {
        next = synth.getVoices ? synth.getVoices() : [];
      } catch {
        next = [];
      }
      resolve(next);
    };
    const onChanged = () => {
      const next = synth.getVoices ? synth.getVoices() : [];
      if (next && next.length > 0) finish();
    };
    const timer = setTimeout(finish, Math.max(100, Number(timeoutMs) || 1500));
    try {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', onChanged);
      } else {
        const prev = synth.onvoiceschanged;
        synth.onvoiceschanged = () => {
          prev?.();
          onChanged();
        };
      }
    } catch {
      finish();
    }
  });

  return selectChineseVoicesFromList(loaded);
}

/**
 * Split long Chinese text into sentence chunks <= maxChars to prevent Chrome's 15s TTS stall.
 */
function chunkChineseText(text, maxChars = 130) {
  const clean = stripPinyinMarkup(text);
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[。！？；!?])/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let buf = '';
  for (const seg of sentences) {
    if ((buf + seg).length <= maxChars) {
      buf += seg;
    } else {
      if (buf) chunks.push(buf);
      if (seg.length <= maxChars) {
        buf = seg;
      } else {
        // Hard-wrap very long clause without terminal punctuation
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

/**
 * Extract normalized spoken turns from a listening question object.
 */
function getQuestionTurns(questionObj) {
  if (!questionObj || typeof questionObj !== 'object') return [];
  if (Array.isArray(questionObj.transcript_turns) && questionObj.transcript_turns.length > 0) {
    return questionObj.transcript_turns
      .map((t) => ({
        speaker: t?.speaker === 'M' ? 'M' : t?.speaker === 'F' ? 'F' : 'N',
        text: stripPinyinMarkup(t?.text || ''),
      }))
      .filter((t) => t.text.length > 0);
  }
  const fallbackText = stripPinyinMarkup(questionObj.transcript_text || questionObj.question_cn || '');
  return fallbackText ? [{ speaker: 'N', text: fallbackText }] : [];
}

function getDefaultPauseSeconds(level) {
  const lv = normalizeHskLevel(level);
  if (lv <= 2) return 5;
  if (lv <= 4) return 6;
  return 8;
}

function getQuestionReadTimes(questionObj, level) {
  const rt = Number(questionObj?.read_times);
  if (Number.isFinite(rt) && rt >= 1) return Math.min(3, Math.round(rt));
  return normalizeHskLevel(level) <= 2 ? 2 : 1;
}

/**
 * Estimate duration in seconds for a single listening question (for progress bar & jump offsets).
 */
function estimateQuestionSeconds(questionObj, level, speed) {
  const turns = getQuestionTurns(questionObj);
  const readTimes = getQuestionReadTimes(questionObj, level);
  const pauseSec = Number.isFinite(Number(questionObj?.pause_seconds))
    ? Math.max(1, Number(questionObj.pause_seconds))
    : getDefaultPauseSeconds(level);
  const chars = turns.reduce((acc, t) => acc + t.text.length, 0);
  // Roughly ~4.2 Chinese chars/sec at 1.0x speed
  const speakSecPerPass = Math.max(1.8, chars / Math.max(0.5, 4.2 * speed)) + turns.length * 0.35;
  const announcementSec = 1.4; // 第X题
  const repeatGap = readTimes > 1 ? 0.9 * (readTimes - 1) : 0;
  return announcementSec + speakSecPerPass * readTimes + repeatGap + pauseSec + 0.7;
}

function rateToEdgePercent(rate) {
  const pct = Math.round((Math.max(0.5, Math.min(1.5, Number(rate) || 1.0)) - 1.0) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

async function fetchTtsProxyBlobUrl(ttsProxyUrl, text, speaker, rate) {
  const voice = DEFAULT_NEURAL_VOICE_IDS[speaker] || DEFAULT_NEURAL_VOICE_IDS.N;
  const rateStr = rateToEdgePercent(rate);
  const cacheKey = `${ttsProxyUrl}|${voice}|${rateStr}|${text}`;
  if (ttsBlobCache.has(cacheKey)) {
    return ttsBlobCache.get(cacheKey);
  }
  if (typeof fetch !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const resp = await fetch(ttsProxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, rate: rateStr, speaker }),
  });
  if (!resp.ok) {
    throw new Error(`TTS proxy HTTP ${resp.status}`);
  }
  const blob = await resp.blob();
  if (!blob || blob.size < 200) {
    throw new Error('TTS proxy returned empty audio');
  }
  const blobUrl = URL.createObjectURL(blob);
  if (ttsBlobCache.size >= MAX_TTS_BLOB_CACHE) {
    const oldestKey = ttsBlobCache.keys().next().value;
    const oldUrl = ttsBlobCache.get(oldestKey);
    ttsBlobCache.delete(oldestKey);
    try {
      URL.revokeObjectURL(oldUrl);
    } catch {
      // ignore
    }
  }
  ttsBlobCache.set(cacheKey, blobUrl);
  return blobUrl;
}

/**
 * Create a continuous HSK 3.0 Listening Exam Playback Session.
 *
 * @param {object} examObj - Exam object with `level` and `listening_questions[]`.
 * @param {object} callbacks - `{ onTick(state), onQuestionChange(qIdx, qObj), onPhaseChange(phase, state), onComplete(state), onError(err) }`
 * @param {object} opts - `{ baseUrl, ttsProxyUrl, speedOverride, skipPrelude, skipIntro, tickIntervalMs }`
 */
export function createHskListeningSession(examObj = {}, callbacks = {}, opts = {}) {
  const level = normalizeHskLevel(examObj?.level ?? 1);
  const questions = Array.isArray(examObj?.listening_questions) ? examObj.listening_questions : [];
  const baseUrl = opts.baseUrl ?? '.';
  const assets = getHskAudioAssets(level, baseUrl);
  const officialSpeed = getHskListeningSpeed(level);
  let currentSpeed =
    typeof opts.speedOverride === 'number' && Number.isFinite(opts.speedOverride)
      ? Math.max(0.5, Math.min(2.0, Number(opts.speedOverride.toFixed(2))))
      : officialSpeed;
  let hasCustomSpeed = typeof opts.speedOverride === 'number' && Number.isFinite(opts.speedOverride);
  const ttsProxyUrl = typeof opts.ttsProxyUrl === 'string' && opts.ttsProxyUrl.trim() ? opts.ttsProxyUrl.trim() : null;
  const tickIntervalMs = Math.max(100, Number(opts.tickIntervalMs) || 250);

  // Precompute question duration offsets for accurate progress estimation
  const preludeEst = opts.skipPrelude ? 0 : 12.2;
  const introEst = opts.skipIntro ? 0 : level <= 2 ? 22.2 : level <= 4 ? 20.8 : 18.2;
  const endEst = 5.0;
  const qOffsets = [];
  let cursorEst = preludeEst + introEst;
  let lastPartEst = null;
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (q?.part != null && q.part !== lastPartEst) {
      cursorEst += 2.2; // part chime + part title
      lastPartEst = q.part;
    }
    qOffsets.push(cursorEst);
    const qSpeed = Number.isFinite(Number(q?.speed)) ? Number(q.speed) : currentSpeed;
    cursorEst += estimateQuestionSeconds(q, level, qSpeed);
  }
  const estimatedTotalSec = Math.max(1, Math.round(cursorEst + endEst));

  let runId = 0;
  let activeAudio = null;
  let tickTimer = null;
  let clockLastMs = 0;
  let isPaused = false;
  let pauseResolvers = [];
  let currentUtteranceCancel = null;
  let resolvedVoices = null;

  const state = {
    status: 'idle', // 'idle' | 'playing' | 'paused' | 'stopped' | 'done'
    phase: 'idle',  // 'idle' | 'prelude' | 'intro' | 'question' | 'pause' | 'ending' | 'done'
    level,
    speed: currentSpeed,
    officialSpeed,
    elapsedSec: 0,
    estimatedTotalSec,
    progressPct: 0,
    currentQuestionIdx: -1,
    currentQuestionNum: null,
    totalQuestions: questions.length,
    currentPart: null,
    currentPartTitle: '',
    currentReadPass: 0,
    currentSpeaker: null,
    currentText: '',
    pauseRemainingSec: 0,
    voiceSummary: '',
  };

  function getState() {
    return {
      ...state,
      elapsedSec: Number(state.elapsedSec.toFixed(1)),
      pauseRemainingSec: Number(Math.max(0, state.pauseRemainingSec).toFixed(1)),
      progressPct: Math.min(100, Math.max(0, Math.round((state.elapsedSec / Math.max(1, state.estimatedTotalSec)) * 100))),
    };
  }

  function emitTick() {
    try {
      callbacks?.onTick?.(getState());
    } catch {
      // keep engine resilient
    }
  }

  function setPhase(nextPhase) {
    if (state.phase !== nextPhase) {
      state.phase = nextPhase;
      try {
        callbacks?.onPhaseChange?.(nextPhase, getState());
      } catch {
        // ignore
      }
    }
    emitTick();
  }

  function startClock() {
    stopClock();
    clockLastMs = Date.now();
    tickTimer = setInterval(() => {
      if (state.status !== 'playing' || isPaused) {
        clockLastMs = Date.now();
        return;
      }
      const now = Date.now();
      const dt = Math.max(0, (now - clockLastMs) / 1000);
      clockLastMs = now;
      state.elapsedSec += dt;
      emitTick();
    }, tickIntervalMs);
  }

  function stopClock() {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function cancelActiveMedia() {
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.pause();
        activeAudio.src = '';
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    if (currentUtteranceCancel) {
      try {
        currentUtteranceCancel();
      } catch {
        // ignore
      }
      currentUtteranceCancel = null;
    }
    if (isBrowserSpeechAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  function flushPauseWaiters() {
    const waiters = pauseResolvers.splice(0, pauseResolvers.length);
    for (const fn of waiters) fn();
  }

  async function waitIfPaused(myRunId) {
    while (isPaused && runId === myRunId) {
      await new Promise((resolve) => pauseResolvers.push(resolve));
    }
    return runId === myRunId;
  }

  async function sleepPauseAware(ms, myRunId, onRemainSec = null) {
    let remaining = Math.max(0, Number(ms) || 0);
    const step = 100;
    while (remaining > 0) {
      if (runId !== myRunId) return false;
      if (isPaused) {
        const ok = await waitIfPaused(myRunId);
        if (!ok) return false;
        continue;
      }
      const slice = Math.min(step, remaining);
      await new Promise((r) => setTimeout(r, slice));
      if (runId !== myRunId) return false;
      if (!isPaused) {
        remaining -= slice;
        if (onRemainSec) onRemainSec(Math.max(0, remaining / 1000));
      }
    }
    return runId === myRunId;
  }

  async function playAudioFile(url, myRunId) {
    if (runId !== myRunId) return false;
    if (!(await waitIfPaused(myRunId))) return false;
    if (!isBrowserAudioAvailable()) {
      // Non-browser environment (Node smoke test): yield briefly
      await sleepPauseAware(20, myRunId);
      return runId === myRunId;
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        if (activeAudio === audio) activeAudio = null;
        resolve(ok && runId === myRunId);
      };

      const audio = new Audio(url);
      audio.preload = 'auto';
      try {
        audio.playbackRate = Math.max(0.5, Math.min(2.0, currentSpeed));
      } catch {
        // ignore if unsupported
      }
      activeAudio = audio;

      const watchdog = setTimeout(() => {
        done(false);
      }, 45000);

      audio.onended = () => done(true);
      audio.onerror = (ev) => {
        try {
          callbacks?.onError?.(new Error(`Không thể phát tệp âm thanh: ${url}`));
        } catch {
          // ignore
        }
        done(false);
      };

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          try {
            callbacks?.onError?.(err);
          } catch {
            // ignore
          }
          done(false);
        });
      }
    });
  }

  async function speakChunkWebSpeech(chunk, speaker, rate, myRunId) {
    if (runId !== myRunId) return false;
    if (!(await waitIfPaused(myRunId))) return false;
    if (!isBrowserSpeechAvailable()) {
      await sleepPauseAware(20, myRunId);
      return runId === myRunId;
    }

    const voices = resolvedVoices || (await pickChineseNeuralVoices());
    resolvedVoices = voices;
    state.voiceSummary = voices.summaryLabel;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        if (currentUtteranceCancel === cancelMe) currentUtteranceCancel = null;
        resolve(ok && runId === myRunId);
      };

      const cancelMe = () => finish(false);
      currentUtteranceCancel = cancelMe;

      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = 'zh-CN';
      utter.rate = Math.max(0.5, Math.min(2.0, Number(rate) || currentSpeed));

      if (speaker === 'M') {
        if (voices.male) utter.voice = voices.male;
        utter.pitch = voices.malePitch;
      } else if (speaker === 'F') {
        if (voices.female) utter.voice = voices.female;
        utter.pitch = voices.femalePitch;
      } else {
        if (voices.narrator) utter.voice = voices.narrator;
        utter.pitch = voices.narratorPitch;
      }

      // Generous watchdog prevents permanent freeze if browser drops `onend`
      const watchdogMs = Math.max(9000, Math.round((chunk.length * 520) / Math.max(0.5, utter.rate)) + 4000);
      const watchdog = setTimeout(() => {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        finish(true);
      }, watchdogMs);

      utter.onend = () => finish(true);
      utter.onerror = (ev) => {
        // 'interrupted' / 'canceled' happens on stop/jump — don't spam error callback
        if (ev?.error && ev.error !== 'interrupted' && ev.error !== 'canceled') {
          try {
            callbacks?.onError?.(new Error(`Lỗi giọng đọc TTS: ${ev.error}`));
          } catch {
            // ignore
          }
        }
        finish(false);
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch (err) {
        try {
          callbacks?.onError?.(err);
        } catch {
          // ignore
        }
        finish(false);
      }
    });
  }

  async function speakText(text, speaker, rate, myRunId) {
    const clean = stripPinyinMarkup(text);
    if (!clean) return runId === myRunId;

    state.currentSpeaker = speaker;
    state.currentText = clean;
    emitTick();

    // Optional Cloudflare Worker `/api/tts` Neural MP3 proxy with Blob caching
    if (ttsProxyUrl) {
      try {
        const blobUrl = await fetchTtsProxyBlobUrl(ttsProxyUrl, clean, speaker, rate);
        if (blobUrl && runId === myRunId) {
          const ok = await playAudioFile(blobUrl, myRunId);
          if (ok || runId !== myRunId) return runId === myRunId;
        }
      } catch {
        // Seamless fallback to Web Neural SpeechSynthesis
      }
    }

    const chunks = chunkChineseText(clean, 130);
    for (const chunk of chunks) {
      if (runId !== myRunId) return false;
      const ok = await speakChunkWebSpeech(chunk, speaker, rate, myRunId);
      if (runId !== myRunId) return false;
      if (!ok && isPaused) {
        // If paused mid-utterance and resumed, continue cleanly
        if (!(await waitIfPaused(myRunId))) return false;
      }
    }
    return runId === myRunId;
  }

  async function runSequence(startIdx, includeOpening, myRunId) {
    resolvedVoices = await pickChineseNeuralVoices();
    if (runId !== myRunId) return;
    state.voiceSummary = resolvedVoices.summaryLabel;

    // 1. Opening Prelude Music + Official Level Intro
    if (includeOpening) {
      if (!opts.skipPrelude) {
        state.currentQuestionIdx = -1;
        state.currentQuestionNum = null;
        state.currentSpeaker = null;
        state.currentText = '';
        setPhase('prelude');
        await playAudioFile(assets.prelude, myRunId);
        if (runId !== myRunId) return;
      }

      if (!opts.skipIntro) {
        state.currentSpeaker = 'N';
        setPhase('intro');
        await playAudioFile(assets.intro, myRunId);
        if (runId !== myRunId) return;
        await sleepPauseAware(600, myRunId);
        if (runId !== myRunId) return;
      }
    }

    // 2. Continuous Question Loop
    let lastPart = startIdx > 0 ? questions[startIdx - 1]?.part ?? null : null;
    for (let i = startIdx; i < questions.length; i += 1) {
      if (runId !== myRunId) return;
      const q = questions[i];
      const qNum = q?.num ?? i + 1;
      const qPart = q?.part ?? 1;
      const qPartTitle = stripPinyinMarkup(q?.part_title_cn || '');
      const qSpeed = hasCustomSpeed
        ? currentSpeed
        : Number.isFinite(Number(q?.speed))
          ? Number(q.speed)
          : currentSpeed;
      const readTimes = getQuestionReadTimes(q, level);
      const pauseSec = Number.isFinite(Number(q?.pause_seconds))
        ? Math.max(1, Number(q.pause_seconds))
        : getDefaultPauseSeconds(level);
      const turns = getQuestionTurns(q);

      state.currentQuestionIdx = i;
      state.currentQuestionNum = qNum;
      state.currentPart = qPart;
      state.currentPartTitle = qPartTitle;
      state.speed = qSpeed;
      state.pauseRemainingSec = 0;
      state.currentReadPass = 1;

      setPhase('question');
      try {
        callbacks?.onQuestionChange?.(i, q);
      } catch {
        // ignore
      }

      // Section chime + section announcement on part change
      if (qPart !== lastPart) {
        lastPart = qPart;
        state.currentSpeaker = 'N';
        await playAudioFile(assets.partChime, myRunId);
        if (runId !== myRunId) return;
        if (qPartTitle) {
          await speakText(`${qPartTitle}。`, 'N', Math.max(0.85, qSpeed), myRunId);
          if (runId !== myRunId) return;
          await sleepPauseAware(450, myRunId);
          if (runId !== myRunId) return;
        }
      }

      // Announce question number: 第X题
      await speakText(`第${qNum}题。`, 'N', Math.max(0.85, qSpeed), myRunId);
      if (runId !== myRunId) return;
      await sleepPauseAware(350, myRunId);
      if (runId !== myRunId) return;

      // Play turns (repeated readTimes = 2 for HSK 1-2, 1 for HSK 3-6)
      for (let pass = 1; pass <= readTimes; pass += 1) {
        if (runId !== myRunId) return;
        state.currentReadPass = pass;
        emitTick();

        for (let tIdx = 0; tIdx < turns.length; tIdx += 1) {
          if (runId !== myRunId) return;
          const turn = turns[tIdx];
          await speakText(turn.text, turn.speaker, qSpeed, myRunId);
          if (runId !== myRunId) return;
          if (tIdx < turns.length - 1) {
            await sleepPauseAware(320, myRunId);
            if (runId !== myRunId) return;
          }
        }

        if (pass < readTimes) {
          await sleepPauseAware(900, myRunId);
          if (runId !== myRunId) return;
        }
      }

      // Answer selection pause
      state.currentSpeaker = null;
      state.currentText = '';
      state.pauseRemainingSec = pauseSec;
      setPhase('pause');
      await sleepPauseAware(pauseSec * 1000, myRunId, (rem) => {
        state.pauseRemainingSec = rem;
      });
      if (runId !== myRunId) return;
      state.pauseRemainingSec = 0;

      // Gentle transition chime before next question
      if (i < questions.length - 1) {
        await playAudioFile(assets.qChime, myRunId);
        if (runId !== myRunId) return;
      }
    }

    // 3. Official Ending Announcement
    state.currentSpeaker = 'N';
    state.currentText = '';
    setPhase('ending');
    await playAudioFile(assets.end, myRunId);
    if (runId !== myRunId) return;

    // 4. Complete
    stopClock();
    state.status = 'done';
    state.currentSpeaker = null;
    state.elapsedSec = Math.max(state.elapsedSec, state.estimatedTotalSec);
    setPhase('done');
    try {
      callbacks?.onComplete?.(getState());
    } catch {
      // ignore
    }
  }

  function start() {
    if (state.status === 'paused') {
      resume();
      return getState();
    }
    if (state.status === 'playing') {
      return getState();
    }
    runId += 1;
    const myRunId = runId;
    isPaused = false;
    cancelActiveMedia();
    state.status = 'playing';
    state.elapsedSec = 0;
    state.pauseRemainingSec = 0;
    state.currentQuestionIdx = -1;
    state.currentQuestionNum = null;
    startClock();
    const startIdx =
      Number.isInteger(opts.startAtQuestionIdx) && opts.startAtQuestionIdx >= 0
        ? Math.min(questions.length - 1, opts.startAtQuestionIdx)
        : 0;
    const includeOpening = !(Number.isInteger(opts.startAtQuestionIdx) && opts.startAtQuestionIdx > 0);
    void runSequence(startIdx, includeOpening, myRunId);
    return getState();
  }

  function pause() {
    if (state.status !== 'playing' || isPaused) return getState();
    isPaused = true;
    state.status = 'paused';
    if (activeAudio) {
      try {
        activeAudio.pause();
      } catch {
        // ignore
      }
    }
    if (isBrowserSpeechAvailable()) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // ignore
      }
    }
    emitTick();
    return getState();
  }

  function resume() {
    if (state.status !== 'paused') return getState();
    isPaused = false;
    state.status = 'playing';
    clockLastMs = Date.now();
    if (activeAudio) {
      try {
        const p = activeAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // ignore
      }
    }
    if (isBrowserSpeechAvailable()) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    }
    flushPauseWaiters();
    emitTick();
    return getState();
  }

  function stop() {
    runId += 1;
    isPaused = false;
    stopClock();
    cancelActiveMedia();
    flushPauseWaiters();
    state.status = 'stopped';
    state.phase = 'idle';
    state.currentSpeaker = null;
    state.currentText = '';
    state.pauseRemainingSec = 0;
    emitTick();
    return getState();
  }

  function setSpeed(nextRate) {
    const parsed = Number(nextRate);
    if (!Number.isFinite(parsed)) return getState();
    currentSpeed = Math.max(0.5, Math.min(2.0, Math.round(parsed * 100) / 100));
    hasCustomSpeed = true;
    state.speed = currentSpeed;
    if (activeAudio) {
      try {
        activeAudio.playbackRate = currentSpeed;
      } catch {
        // ignore
      }
    }
    emitTick();
    return getState();
  }

  function resetOfficialSpeed() {
    currentSpeed = officialSpeed;
    hasCustomSpeed = false;
    state.speed = currentSpeed;
    if (activeAudio) {
      try {
        activeAudio.playbackRate = currentSpeed;
      } catch {
        // ignore
      }
    }
    emitTick();
    return getState();
  }

  function jumpToQuestion(idx) {
    if (questions.length === 0) return getState();
    const rawIdx = Number.parseInt(idx, 10);
    if (Number.isFinite(rawIdx) && rawIdx < 0) {
      // Jump back to opening prelude & intro
      runId += 1;
      const myRunId = runId;
      isPaused = false;
      cancelActiveMedia();
      flushPauseWaiters();
      state.status = 'playing';
      state.elapsedSec = 0;
      state.pauseRemainingSec = 0;
      state.currentQuestionIdx = -1;
      state.currentQuestionNum = null;
      startClock();
      void runSequence(0, true, myRunId);
      return getState();
    }
    const clamped = Math.max(0, Math.min(questions.length - 1, Number.isFinite(rawIdx) ? rawIdx : 0));
    runId += 1;
    const myRunId = runId;
    isPaused = false;
    cancelActiveMedia();
    flushPauseWaiters();
    state.status = 'playing';
    state.elapsedSec = qOffsets[clamped] ?? 0;
    state.pauseRemainingSec = 0;
    startClock();
    void runSequence(clamped, false, myRunId);
    return getState();
  }

  function seekAudioBySeconds(deltaSec) {
    const delta = Number(deltaSec) || 0;
    if (activeAudio && Number.isFinite(activeAudio.duration) && activeAudio.duration > 0) {
      const nextTime = Math.max(0, Math.min(activeAudio.duration - 0.1, (activeAudio.currentTime || 0) + delta));
      try {
        activeAudio.currentTime = nextTime;
      } catch {
        // ignore
      }
      state.elapsedSec = Math.max(0, state.elapsedSec + delta);
      emitTick();
      return getState();
    }
    if (questions.length === 0) return getState();
    const curIdx = state.currentQuestionIdx;
    if (delta < 0) {
      if (curIdx <= 0) return jumpToQuestion(-1);
      return jumpToQuestion(curIdx - 1);
    }
    if (curIdx < 0) return jumpToQuestion(0);
    return jumpToQuestion(Math.min(questions.length - 1, curIdx + 1));
  }

  return {
    start,
    pause,
    resume,
    stop,
    jumpToQuestion,
    seekToPosition: jumpToQuestion,
    setSpeed,
    resetOfficialSpeed,
    seekAudioBySeconds,
    getState,
    destroy: stop,
  };
}

/**
 * Replay a single listening question cleanly (used in review & transcript verification after submission).
 * Returns a thenable controller `{ stop(), promise, then, catch, finally }`.
 */
export function speakSingleListeningQuestion(questionObj, level = 1, opts = {}) {
  const lv = normalizeHskLevel(level);
  const speed =
    typeof opts.speed === 'number' && Number.isFinite(opts.speed)
      ? Math.max(0.5, Math.min(2.0, opts.speed))
      : Number.isFinite(Number(questionObj?.speed))
        ? Number(questionObj.speed)
        : getHskListeningSpeed(lv);
  const readTimes =
    typeof opts.readTimes === 'number' && opts.readTimes >= 1
      ? Math.min(3, Math.round(opts.readTimes))
      : opts.useExamReadTimes
        ? getQuestionReadTimes(questionObj, lv)
        : 1;
  const ttsProxyUrl = typeof opts.ttsProxyUrl === 'string' && opts.ttsProxyUrl.trim() ? opts.ttsProxyUrl.trim() : null;
  const turns = getQuestionTurns(questionObj);

  let stopped = false;
  let activeAudio = null;

  function stop() {
    stopped = true;
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.pause();
        activeAudio.src = '';
      } catch {
        // ignore
      }
      activeAudio = null;
    }
    if (isBrowserSpeechAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  const promise = (async () => {
    if (turns.length === 0) {
      opts.onEnd?.();
      return { ok: false, reason: 'empty_transcript' };
    }

    if (isBrowserSpeechAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    const voices = await pickChineseNeuralVoices();
    if (stopped) return { ok: false, reason: 'stopped' };

    for (let pass = 0; pass < readTimes; pass += 1) {
      for (let i = 0; i < turns.length; i += 1) {
        if (stopped) return { ok: false, reason: 'stopped' };
        const turn = turns[i];
        opts.onTurnStart?.(i, turn, pass + 1);

        let playedViaProxy = false;
        if (ttsProxyUrl && isBrowserAudioAvailable()) {
          try {
            const blobUrl = await fetchTtsProxyBlobUrl(ttsProxyUrl, turn.text, turn.speaker, speed);
            if (blobUrl && !stopped) {
              await new Promise((resolve) => {
                const audio = new Audio(blobUrl);
                activeAudio = audio;
                audio.onended = () => {
                  if (activeAudio === audio) activeAudio = null;
                  resolve();
                };
                audio.onerror = () => {
                  if (activeAudio === audio) activeAudio = null;
                  resolve();
                };
                const p = audio.play();
                if (p && typeof p.catch === 'function') p.catch(() => resolve());
              });
              playedViaProxy = true;
            }
          } catch {
            playedViaProxy = false;
          }
        }

        if (!playedViaProxy && !stopped && isBrowserSpeechAvailable()) {
          const chunks = chunkChineseText(turn.text, 130);
          for (const chunk of chunks) {
            if (stopped) break;
            await new Promise((resolve) => {
              const utter = new SpeechSynthesisUtterance(chunk);
              utter.lang = 'zh-CN';
              utter.rate = speed;
              if (turn.speaker === 'M') {
                if (voices.male) utter.voice = voices.male;
                utter.pitch = voices.malePitch;
              } else if (turn.speaker === 'F') {
                if (voices.female) utter.voice = voices.female;
                utter.pitch = voices.femalePitch;
              } else {
                if (voices.narrator) utter.voice = voices.narrator;
                utter.pitch = voices.narratorPitch;
              }
              const watchdog = setTimeout(() => {
                try {
                  window.speechSynthesis.cancel();
                } catch {
                  // ignore
                }
                resolve();
              }, Math.max(9000, Math.round((chunk.length * 520) / Math.max(0.5, speed)) + 4000));
              utter.onend = () => {
                clearTimeout(watchdog);
                resolve();
              };
              utter.onerror = (ev) => {
                clearTimeout(watchdog);
                if (ev?.error && ev.error !== 'interrupted' && ev.error !== 'canceled') {
                  opts.onError?.(new Error(`Lỗi đọc câu nghe: ${ev.error}`));
                }
                resolve();
              };
              try {
                window.speechSynthesis.speak(utter);
              } catch (err) {
                clearTimeout(watchdog);
                opts.onError?.(err);
                resolve();
              }
            });
          }
        }

        if (!stopped && i < turns.length - 1) {
          await new Promise((r) => setTimeout(r, 280));
        }
      }
      if (!stopped && pass < readTimes - 1) {
        await new Promise((r) => setTimeout(r, 700));
      }
    }

    if (!stopped) {
      opts.onEnd?.();
      return { ok: true, voiceSummary: voices.summaryLabel };
    }
    return { ok: false, reason: 'stopped' };
  })();

  return {
    stop,
    promise,
    then: (onFulfilled, onRejected) => promise.then(onFulfilled, onRejected),
    catch: (onRejected) => promise.catch(onRejected),
    finally: (onFinally) => promise.finally(onFinally),
  };
}
