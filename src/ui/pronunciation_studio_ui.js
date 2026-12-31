/**
 * Tier-1 (0-Token) — Reusable Pure-DOM DSP Pronunciation Studio UI Controller
 * Mountable inside BOTH `#skill-speaking` AND `#pronounceModal` with zero external dependencies.
 *
 * Features:
 *  - Free Word/Phrase Picker: 72k dictionary search + Notebook dropdown/chips + Custom Chinese input
 *  - Mobile-safe Recorder: multi-codec MediaRecorder (webm/opus -> mp4 -> ogg) + Web Audio PCM WAV fallback
 *  - Hard 8-second auto-stop cap + live animated VU meter + optional non-blocking zh-CN ASR bonus
 *  - Single shared AudioContext lifecycle (proper resume/suspend + track.stop() on stop/error/destroy/visibilitychange)
 *  - Explicit `✅ Chấm điểm phát âm` button: decodes user recording + Xiaoxiao/Yunxi AI MP3 (offline Chao fallback)
 *    and evaluates inside Inline Blob Web Worker (`evaluatePronunciationInWorker`)
 *  - Renders 4-metric score grid, acoustic telemetry, per-character tone pills + tips, and Canvas pitch chart
 */

import {
  evaluatePronunciationInWorker,
  parseMandarinToneSequence,
} from '../services/pronunciation_dsp.js';
import {
  fetchSharedTtsArrayBuffer,
  getVoicePrefs,
  isSpeechRecognitionSupported,
  speakChinese,
  startChineseListening,
  stopChineseSpeech,
} from '../services/speech_engine.js';
import {
  getIndexEntrySync,
  lookupWordFull,
  searchBilingual,
} from '../services/dict_engine.js';

const MAX_RECORD_MS = 8000;
const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

const DEFAULT_STARTER_WORDS = Object.freeze([
  { hanzi: '你好', pinyin: 'nǐ hǎo', meaning_vi: 'Xin chào' },
  { hanzi: '谢谢', pinyin: 'xiè xie', meaning_vi: 'Cảm ơn' },
  { hanzi: '中国', pinyin: 'zhōng guó', meaning_vi: 'Trung Quốc' },
  { hanzi: '学习', pinyin: 'xué xí', meaning_vi: 'Học tập' },
  { hanzi: '请问', pinyin: 'qǐng wèn', meaning_vi: 'Xin hỏi' },
  { hanzi: '没关系', pinyin: 'méi guān xi', meaning_vi: 'Không có gì' },
  { hanzi: '不客气', pinyin: 'bù kè qi', meaning_vi: 'Đừng khách sáo' },
  { hanzi: '一起', pinyin: 'yī qǐ', meaning_vi: 'Cùng nhau' },
]);

const MEDIA_RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

// ---- Single Reusable Shared AudioContext (prevents mobile 6-AudioContext crash) ----
let sharedAudioContext = null;

function getSharedAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

async function ensureAudioContextRunning() {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // ignore resume errors outside gesture
    }
  }
  return ctx;
}

function suspendSharedAudioContextSafely() {
  if (sharedAudioContext && sharedAudioContext.state === 'running') {
    try {
      sharedAudioContext.suspend().catch(() => {});
    } catch {
      // ignore
    }
  }
}

/**
 * Decode an ArrayBuffer (MP3 / WebM / MP4 / OGG / WAV) to mono Float32Array + sampleRate
 * using the single shared AudioContext.
 */
async function decodeAudioBufferToMonoPcm(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 44) return null;
  const ctx = await ensureAudioContextRunning();
  if (!ctx) return null;

  // decodeAudioData detaches the passed buffer in some browsers -> always clone!
  const copy = arrayBuffer.slice(0);
  const audioBuf = await new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(
        copy,
        (decoded) => resolve(decoded),
        (err) => reject(err || new Error('DECODE_AUDIO_FAILED')),
      );
      if (p && typeof p.then === 'function') {
        p.then(resolve).catch(reject);
      }
    } catch (err) {
      reject(err);
    }
  });

  if (!audioBuf || !audioBuf.length) return null;
  const numChannels = audioBuf.numberOfChannels || 1;
  const len = audioBuf.length;
  let mono;
  if (numChannels === 1) {
    mono = new Float32Array(audioBuf.getChannelData(0));
  } else {
    mono = new Float32Array(len);
    for (let c = 0; c < numChannels; c += 1) {
      const ch = audioBuf.getChannelData(c);
      for (let i = 0; i < len; i += 1) {
        mono[i] += ch[i] / numChannels;
      }
    }
  }
  return {
    samples: mono,
    sampleRate: audioBuf.sampleRate || 16000,
    durationSec: audioBuf.duration || len / (audioBuf.sampleRate || 16000),
  };
}

/**
 * Encode mono Float32Array PCM samples into a standard 16-bit RIFF WAV Blob
 * (fallback when MediaRecorder is unsupported or fails on older mobile WebViews).
 */
function encodeMonoPcmToWavBlob(samples, sampleRate = 16000) {
  const numSamples = samples.length;
  const bytesPerSample = 2;
  const dataSize = numSamples * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat = PCM
  view.setUint16(22, 1, true);  // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function concatFloat32Chunks(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function pickSupportedRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of MEDIA_RECORDER_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // try next
    }
  }
  return '';
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'className') {
      node.className = String(v);
    } else if (k === 'text') {
      node.textContent = String(v);
    } else if (k === 'style' && typeof v === 'object') {
      Object.assign(node.style, v);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'disabled' || k === 'hidden' || k === 'controls') {
      node[k] = Boolean(v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const childList = Array.isArray(children) ? children : [children];
  for (const ch of childList) {
    if (ch === undefined || ch === null || ch === false) continue;
    if (typeof ch === 'string' || typeof ch === 'number') {
      node.appendChild(document.createTextNode(String(ch)));
    } else {
      node.appendChild(ch);
    }
  }
  return node;
}

function scoreTierClass(score) {
  const n = Number(score) || 0;
  if (n >= 80) return 'is-great';
  if (n >= 60) return 'is-good';
  return 'is-retry';
}

function normalizeWordEntry(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const clean = raw.trim();
    return clean ? { hanzi: clean, pinyin: '', meaning_vi: '' } : null;
  }
  const hanzi = String(raw.hanzi || raw.simplified || raw.word || raw.cn || '').trim();
  if (!hanzi) return null;
  const pinyin = String(raw.pinyin || raw.py || '').trim();
  const meaningVi = String(raw.meaning_vi || raw.meaningVi || raw.vi || raw.meaning || '').trim();
  return { hanzi, pinyin, meaning_vi: meaningVi };
}

function resolvePinyinForHanziSync(hanzi, fallbackLookup) {
  const clean = String(hanzi || '').trim();
  if (!clean) return { pinyin: '', meaning_vi: '' };

  try {
    const direct = typeof fallbackLookup === 'function' ? fallbackLookup(clean) : getIndexEntrySync(clean);
    if (direct && (direct.pinyin || direct.py)) {
      return {
        pinyin: String(direct.pinyin || direct.py || '').trim(),
        meaning_vi: String(direct.meaning_vi || direct.vi || direct.meaning || '').trim(),
      };
    }
  } catch {
    // ignore
  }

  // Resolve character-by-character from dictionary index + DSP fallback parser
  const chars = Array.from(clean).filter((c) => HANZI_CHAR_RE.test(c));
  if (chars.length === 0) return { pinyin: '', meaning_vi: '' };

  const pyTokens = [];
  for (const ch of chars) {
    let charPy = '';
    try {
      const hit = getIndexEntrySync(ch);
      if (hit && hit.pinyin) {
        charPy = String(hit.pinyin).split(/[,;/\s]+/).filter(Boolean)[0] || '';
      }
    } catch {
      // ignore
    }
    if (!charPy) {
      const parsed = parseMandarinToneSequence(ch, '');
      charPy = parsed.pinyins[0] || '';
    }
    if (charPy) pyTokens.push(charPy);
  }
  return { pinyin: pyTokens.join(' '), meaning_vi: '' };
}

function formatSandhiSummary(toneInfo) {
  if (!toneInfo || !Array.isArray(toneInfo.items)) return '';
  const notes = [];
  for (const item of toneInfo.items) {
    if (item.sandhiApplied === 'tone3_sandhi') {
      notes.push(`${item.char}: biến điệu Thanh 3 → 2`);
    } else if (item.sandhiApplied === 'bu_before_t4') {
      notes.push('不 trước Thanh 4 → đọc bú (T2)');
    } else if (item.sandhiApplied === 'yi_before_t4') {
      notes.push('一 trước Thanh 4 → đọc yí (T2)');
    } else if (item.sandhiApplied === 'yi_before_t123') {
      notes.push('一 trước T1/2/3 → đọc yì (T4)');
    }
  }
  return notes.join(' · ');
}

/**
 * Draw high-DPI F0 Pitch Contour Comparison chart onto `.dsp-pitch-canvas`.
 */
function renderPitchContourCanvas(canvas, result) {
  if (!canvas || !result) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
  const cssW = Math.max(260, Math.round(canvas.clientWidth || 520));
  const cssH = Math.max(120, Math.round(canvas.clientHeight || 150));
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isLight =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light';

  const bgColor = isLight ? '#F8FAFC' : '#0F172A';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(148, 163, 184, 0.16)';
  const textColor = isLight ? '#475569' : '#94A3B8';
  const refColor = isLight ? '#0F766E' : '#2DD4BF';

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, cssW, cssH);

  const padL = 34;
  const padR = 14;
  const padT = 24;
  const padB = 18;
  const plotW = Math.max(40, cssW - padL - padR);
  const plotH = Math.max(40, cssH - padT - padB);

  const userContour = Array.isArray(result.userContour) ? result.userContour : [];
  const refContour = Array.isArray(result.refContour) ? result.refContour : [];

  // Normalize display range around [-6.5, +6.5] semitones (or expand if curves exceed)
  let minY = -6.0;
  let maxY = 6.0;
  for (const v of userContour) {
    if (v < minY) minY = Math.max(-12, v - 0.8);
    if (v > maxY) maxY = Math.min(12, v + 0.8);
  }
  for (const v of refContour) {
    if (v < minY) minY = Math.max(-12, v - 0.8);
    if (v > maxY) maxY = Math.min(12, v + 0.8);
  }

  const xOf = (idx, len) => padL + (len <= 1 ? 0 : (idx / (len - 1)) * plotW);
  const yOf = (st) => padT + ((maxY - st) / Math.max(1e-3, maxY - minY)) * plotH;

  // Horizontal semitone grid lines
  ctx.font = '600 10px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const gridTicks = [4, 0, -4];
  for (const tick of gridTicks) {
    const y = yOf(tick);
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = tick === 0 ? 1.2 : 0.8;
    ctx.setLineDash(tick === 0 ? [3, 3] : []);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.fillText(`${tick > 0 ? '+' : ''}${tick}st`, padL - 5, y);
  }
  ctx.setLineDash([]);

  // Vertical syllable dividers + Hanzi labels along top
  const chars = Array.isArray(result.perCharScores) ? result.perCharScores : [];
  if (chars.length > 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '700 12px Arial, "Noto Sans SC", "Microsoft YaHei", sans-serif';
    const segW = plotW / chars.length;
    for (let i = 0; i < chars.length; i += 1) {
      const cx = padL + segW * (i + 0.5);
      ctx.fillStyle = isLight ? '#0F172A' : '#E2E8F0';
      ctx.fillText(`${chars[i].char} (T${chars[i].expectedTone})`, cx, 4);
      if (i > 0) {
        const divX = padL + segW * i;
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(divX, padT);
        ctx.lineTo(divX, padT + plotH);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  // 1. Dashed reference curve (AI Xiaoxiao/Yunxi or Chao canonical)
  if (refContour.length >= 2) {
    ctx.save();
    ctx.strokeStyle = refColor;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (let i = 0; i < refContour.length; i += 1) {
      const x = xOf(i, refContour.length);
      const y = yOf(refContour[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 2. Solid user pitch curve (color-coded by per-syllable score!)
  if (userContour.length >= 2) {
    ctx.save();
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const sylCount = Math.max(1, chars.length);

    for (let i = 0; i < userContour.length - 1; i += 1) {
      const sylIdx = Math.min(sylCount - 1, Math.floor((i / userContour.length) * sylCount));
      const cScore = chars[sylIdx] ? chars[sylIdx].score : result.toneScore;
      ctx.strokeStyle = cScore >= 80 ? '#10B981' : cScore >= 60 ? '#F59E0B' : '#EF4444';
      ctx.beginPath();
      ctx.moveTo(xOf(i, userContour.length), yOf(userContour[i]));
      ctx.lineTo(xOf(i + 1, userContour.length), yOf(userContour[i + 1]));
      ctx.stroke();
    }

    // Start & end accent dots
    const firstX = xOf(0, userContour.length);
    const firstY = yOf(userContour[0]);
    const lastX = xOf(userContour.length - 1, userContour.length);
    const lastY = yOf(userContour[userContour.length - 1]);
    ctx.fillStyle = result.toneScore >= 80 ? '#10B981' : result.toneScore >= 60 ? '#F59E0B' : '#EF4444';
    ctx.beginPath();
    ctx.arc(firstX, firstY, 3.5, 0, Math.PI * 2);
    ctx.arc(lastX, lastY, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Create a reusable Pure-DOM Pronunciation Studio Controller mounted into `mountEl`.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter]
 *  - `getNotebookWords(): Array<object>`
 *  - `searchDictionary(q): Array<object> | Promise<Array<object>>`
 *  - `lookupWord(w): object | Promise<object>`
 *  - `speakWord(text, gender): any`
 *  - `fetchReferenceAudio(text, gender): Promise<ArrayBuffer | null>`
 *  - `onScoreComplete?(payload): void`
 */
export function createPronunciationStudioController(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof document === 'undefined') {
    return {
      setTargetWord() {},
      getTargetWord: () => null,
      refreshNotebookWords() {},
      stop() {},
      destroy() {},
    };
  }

  const adapter = {
    getNotebookWords:
      typeof hostAdapter.getNotebookWords === 'function'
        ? hostAdapter.getNotebookWords
        : () => [],
    searchDictionary:
      typeof hostAdapter.searchDictionary === 'function'
        ? hostAdapter.searchDictionary
        : (q) => searchBilingual(q, { limit: 8 }),
    lookupWord:
      typeof hostAdapter.lookupWord === 'function'
        ? hostAdapter.lookupWord
        : (w) => lookupWordFull(w),
    speakWord:
      typeof hostAdapter.speakWord === 'function'
        ? hostAdapter.speakWord
        : (text, gender) => speakChinese(text, { gender }),
    fetchReferenceAudio:
      typeof hostAdapter.fetchReferenceAudio === 'function'
        ? hostAdapter.fetchReferenceAudio
        : (text, gender) => fetchSharedTtsArrayBuffer(text, { gender }),
    onScoreComplete:
      typeof hostAdapter.onScoreComplete === 'function' ? hostAdapter.onScoreComplete : null,
  };

  let destroyed = false;
  let currentVoiceGender = getVoicePrefs().gender || 'female';
  let currentTarget = { ...DEFAULT_STARTER_WORDS[0] };

  // Recording state
  let isRecording = false;
  let isScoring = false;
  let mediaStream = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let pcmFallbackProcessor = null;
  let pcmFallbackSource = null;
  let pcmFallbackChunks = [];
  let pcmFallbackSampleRate = 16000;
  let vuAnalyser = null;
  let vuSource = null;
  let vuRafId = 0;
  let recordTimerId = 0;
  let recordStartAt = 0;
  let activeAsr = null;
  let capturedAsrTranscript = '';

  // Last recorded artifact
  let recordedBlob = null;
  let recordedBlobUrl = null;
  let recordedPcmDirect = null; // { samples: Float32Array, sampleRate } when PCM fallback used
  let lastResult = null;
  let searchDebounceTimer = 0;

  // ---- Build Pure-DOM Tree ----
  mountEl.textContent = '';
  const root = el('div', { className: 'dsp-studio', 'data-dsp-studio': 'v7' });

  // 1. Word / Phrase Picker
  const searchInput = el('input', {
    className: 'dsp-picker-input',
    type: 'text',
    placeholder: 'Tìm trong 72.000 từ hoặc nhập bất kỳ cụm tiếng Trung nào (VD: 你好, 没关系)...',
    'aria-label': 'Tìm từ hoặc nhập cụm tiếng Trung cần luyện phát âm',
  });

  const applyCustomBtn = el('button', {
    type: 'button',
    className: 'hsk-audio-ctrl-pill',
    text: 'Chọn từ này',
    title: 'Dùng ngay cụm tiếng Trung đang nhập để luyện phát âm',
  });

  const voiceToggleBtn = el('button', {
    type: 'button',
    className: 'hsk-audio-ctrl-pill',
    'aria-label': 'Đổi giọng mẫu AI Xiaoxiao / Yunxi',
  });

  const searchResultsBox = el('div', {
    className: 'dsp-picker-chips',
    hidden: true,
    style: { marginTop: '2px' },
  });

  const notebookSelect = el('select', {
    className: 'dsp-picker-input',
    style: { flex: '0 1 220px', fontSize: '13px', padding: '7px 10px' },
    'aria-label': 'Chọn từ từ Sổ tay của bạn',
  });

  const quickChipsBox = el('div', { className: 'dsp-picker-chips' });

  const pickerSection = el('div', { className: 'dsp-word-picker' }, [
    el('div', { className: 'dsp-picker-row' }, [searchInput, applyCustomBtn, voiceToggleBtn]),
    searchResultsBox,
    el('div', { className: 'dsp-picker-row' }, [notebookSelect, quickChipsBox]),
  ]);

  // 2. Target Word Display Card
  const targetHanziEl = el('div', { className: 'dsp-target-hanzi' });
  const targetPinyinEl = el('div', {
    style: { fontSize: '15px', fontWeight: '700', color: 'var(--hc-jade-bright, #14B8A6)' },
  });
  const targetMeaningEl = el('div', {
    style: { fontSize: '13px', color: 'var(--ink-soft)' },
  });
  const targetSandhiEl = el('div', {
    hidden: true,
    style: {
      fontSize: '11.5px',
      fontWeight: '700',
      color: '#F59E0B',
      marginTop: '2px',
    },
  });
  const targetSpeakBtn = el('button', {
    type: 'button',
    className: 'hsk-audio-ctrl-pill',
    text: '🔊 Nghe giọng mẫu AI',
  });

  const targetCard = el('div', { className: 'dsp-target-card' }, [
    targetHanziEl,
    el('div', { className: 'dsp-target-meta' }, [targetPinyinEl, targetMeaningEl, targetSandhiEl]),
    targetSpeakBtn,
  ]);

  // 3. Recorder + VU Meter + Playback + Explicit Score CTA
  const recBtn = el('button', {
    type: 'button',
    className: 'dsp-rec-btn',
    text: '🎙 Bắt đầu ghi âm',
  });

  const replayBtn = el('button', {
    type: 'button',
    className: 'hsk-audio-ctrl-pill',
    text: '▶️ Nghe lại giọng mình',
    disabled: true,
  });

  const aiSampleBtn = el('button', {
    type: 'button',
    className: 'hsk-audio-ctrl-pill',
    text: '🔊 Nghe giọng mẫu AI',
  });

  const scoreBtn = el('button', {
    type: 'button',
    className: 'dsp-btn-score',
    text: '✅ Chấm điểm phát âm',
    disabled: true,
  });

  const recTimerBadge = el('span', {
    style: {
      fontSize: '12px',
      fontWeight: '700',
      color: 'var(--ink-soft)',
      fontVariantNumeric: 'tabular-nums',
      marginLeft: 'auto',
    },
    text: 'Tối đa 8.0s',
  });

  const vuFillEl = el('div', { className: 'dsp-vu-fill' });
  const vuBarEl = el('div', {
    className: 'dsp-vu-bar',
    role: 'meter',
    'aria-label': 'Mức âm lượng micro trực tiếp',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0',
  }, [vuFillEl]);

  const userAudioEl = el('audio', {
    controls: true,
    hidden: true,
    style: { width: '100%', maxWidth: '100%', height: '36px', borderRadius: '9px' },
  });

  const statusBannerEl = el('div', {
    hidden: true,
    style: {
      padding: '8px 12px',
      borderRadius: '10px',
      fontSize: '12.5px',
      fontWeight: '600',
      background: 'var(--surface-2)',
      border: '1px solid var(--border-strong)',
      color: 'var(--ink)',
    },
  });

  const controlsSection = el('div', { className: 'dsp-rec-controls' }, [
    recBtn,
    replayBtn,
    aiSampleBtn,
    scoreBtn,
    recTimerBadge,
  ]);

  // 4. Results Container (hidden until user clicks `✅ Chấm điểm phát âm`)
  const resultsWrap = el('div', {
    hidden: true,
    style: { display: 'flex', flexDirection: 'column', gap: '12px' },
  });

  root.appendChild(pickerSection);
  root.appendChild(targetCard);
  root.appendChild(controlsSection);
  root.appendChild(vuBarEl);
  root.appendChild(userAudioEl);
  root.appendChild(statusBannerEl);
  root.appendChild(resultsWrap);
  mountEl.appendChild(root);

  // ---- Helper UI Updaters ----

  function setStatus(msg, tone = 'info') {
    if (!msg) {
      statusBannerEl.hidden = true;
      statusBannerEl.textContent = '';
      return;
    }
    statusBannerEl.hidden = false;
    statusBannerEl.textContent = msg;
    if (tone === 'error') {
      statusBannerEl.style.borderColor = 'rgba(239, 68, 68, 0.55)';
      statusBannerEl.style.color = '#F87171';
    } else if (tone === 'success') {
      statusBannerEl.style.borderColor = 'rgba(16, 185, 129, 0.55)';
      statusBannerEl.style.color = '#10B981';
    } else {
      statusBannerEl.style.borderColor = 'var(--border-strong)';
      statusBannerEl.style.color = 'var(--ink)';
    }
  }

  function updateVoiceToggleLabel() {
    const isMale = currentVoiceGender === 'male';
    const label = isMale ? '👨 Giọng mẫu: Yunxi (Nam)' : '👩 Giọng mẫu: Xiaoxiao (Nữ)';
    voiceToggleBtn.textContent = label;
    const shortVoice = isMale ? 'Yunxi' : 'Xiaoxiao';
    aiSampleBtn.textContent = `🔊 Nghe giọng mẫu AI (${shortVoice})`;
    targetSpeakBtn.textContent = `🔊 Nghe AI (${shortVoice})`;
  }

  function renderTargetCard() {
    const hanzi = currentTarget.hanzi || '你好';
    const pinyin = currentTarget.pinyin || '';
    const meaning = currentTarget.meaning_vi || '';

    targetHanziEl.textContent = hanzi;
    const toneInfo = parseMandarinToneSequence(hanzi, pinyin);
    const displayPy = pinyin || toneInfo.pinyins.join(' ');
    const toneNums = toneInfo.tones.map((t) => `T${t}`).join('-');
    targetPinyinEl.textContent = displayPy ? `${displayPy}  [${toneNums}]` : `[${toneNums}]`;
    targetMeaningEl.textContent = meaning || 'Cụm luyện phát âm tiếng Trung';

    const sandhiText = formatSandhiSummary(toneInfo);
    if (sandhiText) {
      targetSandhiEl.hidden = false;
      targetSandhiEl.textContent = `⚡ ${sandhiText}`;
    } else {
      targetSandhiEl.hidden = true;
      targetSandhiEl.textContent = '';
    }
  }

  function revokeRecordedBlobUrl() {
    if (recordedBlobUrl) {
      try {
        URL.revokeObjectURL(recordedBlobUrl);
      } catch {
        // ignore
      }
      recordedBlobUrl = null;
    }
  }

  function clearRecordedState() {
    revokeRecordedBlobUrl();
    recordedBlob = null;
    recordedPcmDirect = null;
    capturedAsrTranscript = '';
    lastResult = null;
    userAudioEl.hidden = true;
    userAudioEl.removeAttribute('src');
    replayBtn.disabled = true;
    scoreBtn.disabled = true;
    resultsWrap.hidden = true;
    resultsWrap.textContent = '';
    recTimerBadge.textContent = 'Tối đa 8.0s';
  }

  function stopVuMeter() {
    if (vuRafId) {
      cancelAnimationFrame(vuRafId);
      vuRafId = 0;
    }
    if (vuSource) {
      try {
        vuSource.disconnect();
      } catch {
        // ignore
      }
      vuSource = null;
    }
    if (vuAnalyser) {
      try {
        vuAnalyser.disconnect();
      } catch {
        // ignore
      }
      vuAnalyser = null;
    }
    vuFillEl.style.width = '0%';
    vuBarEl.setAttribute('aria-valuenow', '0');
  }

  function stopAsrQuietly() {
    if (activeAsr) {
      try {
        activeAsr.stop();
      } catch {
        // ignore
      }
      activeAsr = null;
    }
  }

  function releaseMicStream() {
    if (pcmFallbackProcessor) {
      try {
        pcmFallbackProcessor.disconnect();
        pcmFallbackProcessor.onaudioprocess = null;
      } catch {
        // ignore
      }
      pcmFallbackProcessor = null;
    }
    if (pcmFallbackSource) {
      try {
        pcmFallbackSource.disconnect();
      } catch {
        // ignore
      }
      pcmFallbackSource = null;
    }
    if (mediaStream) {
      try {
        mediaStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      } catch {
        // ignore
      }
      mediaStream = null;
    }
  }

  function finalizeRecordingArtifact(blob, pcmDirect = null) {
    if (destroyed) return;
    revokeRecordedBlobUrl();
    recordedBlob = blob;
    recordedPcmDirect = pcmDirect;

    if (blob && blob.size > 0) {
      try {
        recordedBlobUrl = URL.createObjectURL(blob);
        userAudioEl.src = recordedBlobUrl;
        userAudioEl.hidden = false;
      } catch {
        // ignore
      }
      replayBtn.disabled = false;
      scoreBtn.disabled = false;
      setStatus(
        'Đã thu âm xong! Bạn có thể bấm "▶️ Nghe lại giọng mình" hoặc bấm "✅ Chấm điểm phát âm".',
        'success',
      );
    } else {
      replayBtn.disabled = true;
      scoreBtn.disabled = true;
      setStatus('Không thu được dữ liệu âm thanh. Hãy thử ghi âm lại nhé.', 'error');
    }
  }

  function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    clearInterval(recordTimerId);
    recordTimerId = 0;
    recBtn.classList.remove('is-recording');
    recBtn.textContent = '🎙 Bắt đầu ghi âm';
    stopVuMeter();
    stopAsrQuietly();

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.stop();
      } catch {
        releaseMicStream();
      }
      return;
    }

    // PCM fallback finish
    if (pcmFallbackChunks.length > 0) {
      const merged = concatFloat32Chunks(pcmFallbackChunks);
      pcmFallbackChunks = [];
      const wavBlob = encodeMonoPcmToWavBlob(merged, pcmFallbackSampleRate);
      releaseMicStream();
      suspendSharedAudioContextSafely();
      finalizeRecordingArtifact(wavBlob, { samples: merged, sampleRate: pcmFallbackSampleRate });
    } else {
      releaseMicStream();
      suspendSharedAudioContextSafely();
    }
  }

  async function startRecording() {
    if (isRecording || isScoring || destroyed) return;
    stopChineseSpeech();
    clearRecordedState();
    setStatus('Đang xin quyền micro...', 'info');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus(
        'Trình duyệt hiện tại chưa hỗ trợ ghi âm micro (yêu cầu HTTPS hoặc Chrome/Safari mới).',
        'error',
      );
      return;
    }

    try {
      const ctx = await ensureAudioContextRunning();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (destroyed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      mediaStream = stream;
      isRecording = true;
      recordStartAt = Date.now();
      capturedAsrTranscript = '';
      recBtn.classList.add('is-recording');
      recBtn.textContent = '⏹ Dừng ghi âm';
      setStatus(`Đang ghi âm "${currentTarget.hanzi}"... Hãy đọc rõ ràng vào micro!`, 'info');

      // Live VU meter via shared AudioContext AnalyserNode
      if (ctx) {
        try {
          vuSource = ctx.createMediaStreamSource(stream);
          vuAnalyser = ctx.createAnalyser();
          vuAnalyser.fftSize = 256;
          vuSource.connect(vuAnalyser);
          const timeData = new Uint8Array(vuAnalyser.fftSize);
          const tickVu = () => {
            if (!isRecording || !vuAnalyser || destroyed) return;
            vuAnalyser.getByteTimeDomainData(timeData);
            let sumSq = 0;
            for (let i = 0; i < timeData.length; i += 1) {
              const v = (timeData[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / timeData.length);
            const pct = Math.min(100, Math.round(rms * 320));
            vuFillEl.style.width = `${pct}%`;
            vuBarEl.setAttribute('aria-valuenow', String(pct));
            vuRafId = requestAnimationFrame(tickVu);
          };
          vuRafId = requestAnimationFrame(tickVu);
        } catch {
          // VU meter is non-fatal
        }
      }

      // Optional non-blocking parallel zh-CN SpeechRecognition for 10% ASR bonus
      if (isSpeechRecognitionSupported()) {
        try {
          activeAsr = startChineseListening({
            onInterim: (txt) => {
              if (txt && txt.length > capturedAsrTranscript.length) {
                capturedAsrTranscript = txt;
              }
            },
            onFinal: (txt) => {
              if (txt) capturedAsrTranscript = txt;
            },
            onError: () => {
              // Silent non-blocking: DSP scoring works 100% without ASR
            },
            onEnd: () => {
              activeAsr = null;
            },
          });
        } catch {
          activeAsr = null;
        }
      }

      // Primary: MediaRecorder with multi-codec fallback; Secondary: Web Audio PCM WAV fallback
      const mimeType = pickSupportedRecorderMimeType();
      let startedMediaRecorder = false;

      if (mimeType !== null && typeof MediaRecorder !== 'undefined') {
        try {
          recordedChunks = [];
          const options = mimeType ? { mimeType } : undefined;
          const mr = new MediaRecorder(stream, options);
          mediaRecorder = mr;

          mr.ondataavailable = (ev) => {
            if (ev && ev.data && ev.data.size > 0) {
              recordedChunks.push(ev.data);
            }
          };

          mr.onstop = () => {
            const chunksCopy = recordedChunks.slice();
            recordedChunks = [];
            const effectiveType = mr.mimeType || mimeType || 'audio/webm';
            mediaRecorder = null;
            releaseMicStream();
            suspendSharedAudioContextSafely();
            const blob = new Blob(chunksCopy, { type: effectiveType });
            finalizeRecordingArtifact(blob, null);
          };

          mr.onerror = () => {
            mediaRecorder = null;
            stopRecording();
            setStatus('Lỗi bộ ghi âm trình duyệt. Hãy thử bấm ghi âm lại.', 'error');
          };

          mr.start(100);
          startedMediaRecorder = true;
        } catch {
          mediaRecorder = null;
        }
      }

      if (!startedMediaRecorder) {
        // Web Audio PCM WAV fallback (guarantees recording on Safari/old Android WebView)
        if (!ctx || typeof ctx.createScriptProcessor !== 'function') {
          releaseMicStream();
          isRecording = false;
          recBtn.classList.remove('is-recording');
          recBtn.textContent = '🎙 Bắt đầu ghi âm';
          setStatus('Trình duyệt không hỗ trợ MediaRecorder lẫn PCM fallback.', 'error');
          return;
        }
        pcmFallbackChunks = [];
        pcmFallbackSampleRate = ctx.sampleRate || 16000;
        pcmFallbackSource = ctx.createMediaStreamSource(stream);
        pcmFallbackProcessor = ctx.createScriptProcessor(2048, 1, 1);
        pcmFallbackProcessor.onaudioprocess = (ev) => {
          if (!isRecording) return;
          const ch0 = ev.inputBuffer.getChannelData(0);
          pcmFallbackChunks.push(new Float32Array(ch0));
        };
        pcmFallbackSource.connect(pcmFallbackProcessor);
        pcmFallbackProcessor.connect(ctx.destination);
      }

      // Live timer + hard 8-second auto-stop cap
      recTimerBadge.textContent = '0.0s / 8.0s';
      recordTimerId = setInterval(() => {
        const elapsed = Date.now() - recordStartAt;
        const sec = Math.min(MAX_RECORD_MS / 1000, elapsed / 1000);
        recTimerBadge.textContent = `${sec.toFixed(1)}s / 8.0s`;
        if (elapsed >= MAX_RECORD_MS) {
          stopRecording();
        }
      }, 100);
    } catch (err) {
      releaseMicStream();
      stopVuMeter();
      stopAsrQuietly();
      isRecording = false;
      recBtn.classList.remove('is-recording');
      recBtn.textContent = '🎙 Bắt đầu ghi âm';
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setStatus('Bạn chưa cấp quyền Micro. Hãy cho phép quyền Micro trên trình duyệt rồi thử lại.', 'error');
      } else if (errName === 'NotFoundError') {
        setStatus('Không tìm thấy Micro trên thiết bị. Hãy kiểm tra kết nối Micro.', 'error');
      } else {
        setStatus(`Không thể mở Micro: ${err?.message || errName || 'Lỗi không xác định'}.`, 'error');
      }
    }
  }

  // ---- Scoring Pipeline (`✅ Chấm điểm phát âm`) ----

  function renderScoreResults(result) {
    resultsWrap.textContent = '';
    resultsWrap.hidden = false;
    lastResult = result;

    // 1. 4-Metric Score Breakdown Grid
    const scoreGrid = el('div', { className: 'dsp-score-grid' }, [
      el('div', { className: `dsp-score-card ${scoreTierClass(result.overall)}` }, [
        el('div', { className: 'dsp-score-val', text: `${result.overall}` }),
        el('div', { className: 'dsp-score-label', text: `Tổng · ${result.gradeLabel}` }),
      ]),
      el('div', { className: `dsp-score-card ${scoreTierClass(result.toneScore)}` }, [
        el('div', { className: 'dsp-score-val', text: `${result.toneScore}` }),
        el('div', { className: 'dsp-score-label', text: 'Thanh điệu (40%)' }),
      ]),
      el('div', { className: `dsp-score-card ${scoreTierClass(result.articulationScore)}` }, [
        el('div', { className: 'dsp-score-val', text: `${result.articulationScore}` }),
        el('div', { className: 'dsp-score-label', text: 'Độ rõ âm (30%)' }),
      ]),
      el('div', { className: `dsp-score-card ${scoreTierClass(result.rhythmScore)}` }, [
        el('div', { className: 'dsp-score-val', text: `${result.rhythmScore}` }),
        el('div', { className: 'dsp-score-label', text: 'Nhịp điệu (20%)' }),
      ]),
    ]);
    resultsWrap.appendChild(scoreGrid);

    // 2. Overall Feedback + Acoustic Telemetry Badges
    const refLabel = result.referenceMode === 'ai_audio_dtw'
      ? `Đối chiếu AI (${currentVoiceGender === 'male' ? 'Yunxi' : 'Xiaoxiao'} DTW)`
      : 'Đối chiếu chuẩn Chao (Offline)';

    const telemetryItems = [
      `F0: ${result.medianF0Hz || 0} Hz`,
      `HNR: ${result.meanHnr || 0} dB`,
      `Thời lượng: ${result.durationSec || 0}s (${result.voicedMs || 0}ms giọng)`,
      `Âm tiết: ${result.syllableCount}/${result.targetSyllableCount || result.perCharScores?.length || 1}`,
      refLabel,
    ];
    if (result.asrScore !== null && result.asrScore !== undefined) {
      telemetryItems.push(`ASR Bonus: ${result.asrScore}/100`);
    }

    const telemetryBox = el('div', {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '10px 12px',
        borderRadius: '12px',
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
      },
    }, [
      el('div', {
        style: { fontSize: '13.5px', fontWeight: '700', color: 'var(--ink)', lineHeight: '1.45' },
        text: result.feedbackVi || '',
      }),
      el('div', {
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          fontSize: '11.5px',
          fontWeight: '600',
          color: 'var(--ink-soft)',
        },
      }, telemetryItems.map((txt) =>
        el('span', {
          style: {
            padding: '3px 8px',
            borderRadius: '999px',
            background: 'var(--surface)',
            border: '1px solid var(--border-strong)',
          },
          text: txt,
        }),
      )),
    ]);
    resultsWrap.appendChild(telemetryBox);

    // 3. Per-Character / Syllable Breakdown Pills + Tips
    if (Array.isArray(result.perCharScores) && result.perCharScores.length > 0) {
      const charPills = el('div', { className: 'dsp-char-pills' });
      const tipsList = el('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          fontSize: '12px',
          color: 'var(--ink-soft)',
        },
      });

      for (const ch of result.perCharScores) {
        const pill = el('div', {
          className: `dsp-char-pill ${scoreTierClass(ch.score)}`,
          title: ch.tipVi,
        }, [
          el('div', { className: 'dsp-char-hanzi', text: ch.char }),
          el('div', { className: 'dsp-char-tone', text: ch.pinyin || `T${ch.expectedTone}` }),
          el('div', {
            className: 'dsp-char-tone',
            text: `Chuẩn T${ch.expectedTone} · Đọc T${ch.detectedTone}`,
          }),
          el('div', { className: 'dsp-char-score', text: `${ch.score}đ` }),
        ]);
        charPills.appendChild(pill);

        tipsList.appendChild(
          el('div', {}, [
            el('strong', { text: `${ch.char} (${ch.pinyin || `T${ch.expectedTone}`}): `, style: { color: 'var(--ink)' } }),
            ch.tipVi,
          ]),
        );
      }

      resultsWrap.appendChild(charPills);
      resultsWrap.appendChild(tipsList);
    }

    // 4. Canvas Pitch Contour Comparison Chart
    const canvas = el('canvas', {
      className: 'dsp-pitch-canvas',
      'aria-label': 'Biểu đồ so sánh đường thanh điệu F0 giữa giọng bạn và giọng mẫu',
    });
    const legend = el('div', { className: 'dsp-pitch-legend' }, [
      el('span', { text: '┄┄ Đường chuẩn AI / Chao', style: { color: '#14B8A6' } }),
      el('span', { text: '━━ Giọng của bạn (Xanh ≥80 · Vàng 60–79 · Đỏ <60)' }),
    ]);
    const pitchWrap = el('div', { className: 'dsp-pitch-wrap' }, [canvas, legend]);
    resultsWrap.appendChild(pitchWrap);

    // Draw after DOM layout so canvas.clientWidth is accurate
    requestAnimationFrame(() => {
      if (!destroyed) renderPitchContourCanvas(canvas, result);
    });
  }

  async function runPronunciationScoring() {
    if (isScoring || isRecording || destroyed) return;
    if (!recordedBlob && !recordedPcmDirect) {
      setStatus('Hãy ghi âm giọng của bạn trước khi bấm chấm điểm nhé.', 'error');
      return;
    }

    isScoring = true;
    scoreBtn.disabled = true;
    scoreBtn.textContent = '⏳ Đang phân tích DSP...';
    setStatus('Đang giải mã âm thanh & so khớp thanh điệu DTW với giọng mẫu AI...', 'info');

    try {
      // 1. Decode user recorded audio to mono PCM
      let userPcm = recordedPcmDirect;
      if (!userPcm && recordedBlob) {
        const userBuf = await recordedBlob.arrayBuffer();
        userPcm = await decodeAudioBufferToMonoPcm(userBuf);
      }
      if (!userPcm || !userPcm.samples || userPcm.samples.length === 0) {
        setStatus('Không thể giải mã tệp ghi âm. Hãy thử ghi âm lại nhé.', 'error');
        return;
      }

      // 2. Fetch exact Xiaoxiao/Yunxi reference MP3 & decode to PCM (graceful offline fallback)
      let refPcm = null;
      try {
        const refBuf = await adapter.fetchReferenceAudio(currentTarget.hanzi, currentVoiceGender);
        if (refBuf && refBuf.byteLength >= 128) {
          refPcm = await decodeAudioBufferToMonoPcm(refBuf);
        }
      } catch {
        refPcm = null;
      }

      // 3. Evaluate in Inline Blob Web Worker (0 main-thread jank)
      const result = await evaluatePronunciationInWorker({
        userSamples: userPcm.samples,
        userSampleRate: userPcm.sampleRate,
        targetHanzi: currentTarget.hanzi,
        targetPinyin: currentTarget.pinyin,
        refSamples: refPcm ? refPcm.samples : null,
        refSampleRate: refPcm ? refPcm.sampleRate : 16000,
        asrTranscript: capturedAsrTranscript,
      });

      if (destroyed) return;

      if (!result || !result.ok) {
        resultsWrap.hidden = true;
        setStatus(
          result?.feedbackVi || 'Chưa phát hiện giọng nói rõ ràng. Hãy nói gần micro và thử lại.',
          'error',
        );
        return;
      }

      setStatus(
        result.referenceMode === 'ai_audio_dtw'
          ? 'Đã chấm xong bằng đối chiếu âm học DTW trực tiếp với giọng mẫu AI!'
          : 'Đã chấm xong bằng chuẩn đường thanh điệu Chao 5 mức (chế độ Offline).',
        'success',
      );
      renderScoreResults(result);
      adapter.onScoreComplete?.({ target: { ...currentTarget }, result });
    } catch (err) {
      setStatus(`Lỗi khi chấm điểm phát âm: ${err?.message || String(err)}`, 'error');
    } finally {
      suspendSharedAudioContextSafely();
      isScoring = false;
      scoreBtn.textContent = '✅ Chấm điểm phát âm';
      scoreBtn.disabled = !(recordedBlob || recordedPcmDirect);
    }
  }

  // ---- Word Picker & Notebook Integration ----

  async function setTargetWord(wordInput) {
    const norm = normalizeWordEntry(wordInput);
    if (!norm) return;

    stopRecording();
    clearRecordedState();
    setStatus('');

    // Auto-resolve Pinyin & Vietnamese meaning if omitted
    let { hanzi, pinyin, meaning_vi } = norm;
    if (!pinyin || !meaning_vi) {
      const syncResolved = resolvePinyinForHanziSync(hanzi);
      if (!pinyin && syncResolved.pinyin) pinyin = syncResolved.pinyin;
      if (!meaning_vi && syncResolved.meaning_vi) meaning_vi = syncResolved.meaning_vi;
    }

    currentTarget = { hanzi, pinyin, meaning_vi };
    renderTargetCard();

    // Async enrich via full dictionary lookup if still missing meaning or pinyin
    if (!pinyin || !meaning_vi) {
      try {
        const looked = await adapter.lookupWord(hanzi);
        if (destroyed || currentTarget.hanzi !== hanzi) return;
        const resolved = normalizeWordEntry(looked);
        if (resolved) {
          currentTarget = {
            hanzi,
            pinyin: currentTarget.pinyin || resolved.pinyin,
            meaning_vi: currentTarget.meaning_vi || resolved.meaning_vi,
          };
          renderTargetCard();
        }
      } catch {
        // non-fatal
      }
    }
  }

  function refreshNotebookWords() {
    let nbWords = [];
    try {
      const raw = adapter.getNotebookWords();
      if (Array.isArray(raw)) {
        nbWords = raw.map(normalizeWordEntry).filter(Boolean);
      }
    } catch {
      nbWords = [];
    }

    notebookSelect.textContent = '';
    notebookSelect.appendChild(
      el('option', {
        value: '',
        text: nbWords.length > 0
          ? `📒 Sổ tay của bạn (${nbWords.length} từ)...`
          : '📒 Sổ tay (chưa có từ — chọn mẫu bên cạnh)',
      }),
    );

    const seen = new Set();
    for (const item of nbWords.slice(0, 60)) {
      if (seen.has(item.hanzi)) continue;
      seen.add(item.hanzi);
      notebookSelect.appendChild(
        el('option', {
          value: item.hanzi,
          text: `${item.hanzi}${item.pinyin ? ` (${item.pinyin})` : ''}${item.meaning_vi ? ` — ${item.meaning_vi.slice(0, 28)}` : ''}`,
        }),
      );
    }

    quickChipsBox.textContent = '';
    const chipPool = nbWords.length > 0 ? nbWords.slice(0, 6) : DEFAULT_STARTER_WORDS.slice(0, 6);
    for (const item of chipPool) {
      const chip = el('button', {
        type: 'button',
        className: 'nb-custom-chip',
        text: `${item.hanzi}`,
        title: `${item.pinyin || ''} ${item.meaning_vi || ''}`.trim(),
        onClick: () => setTargetWord(item),
      });
      quickChipsBox.appendChild(chip);
    }
  }

  async function handleDictionarySearch(query) {
    const q = String(query || '').trim();
    if (!q) {
      searchResultsBox.hidden = true;
      searchResultsBox.textContent = '';
      return;
    }
    try {
      const hits = await adapter.searchDictionary(q);
      if (destroyed) return;
      const list = Array.isArray(hits) ? hits.map(normalizeWordEntry).filter(Boolean).slice(0, 8) : [];
      searchResultsBox.textContent = '';
      if (list.length === 0) {
        if (HANZI_CHAR_RE.test(q)) {
          searchResultsBox.hidden = false;
          searchResultsBox.appendChild(
            el('button', {
              type: 'button',
              className: 'nb-custom-chip',
              text: `✨ Luyện cụm tự nhập: "${q}"`,
              onClick: () => {
                searchResultsBox.hidden = true;
                setTargetWord({ hanzi: q });
              },
            }),
          );
        } else {
          searchResultsBox.hidden = true;
        }
        return;
      }

      searchResultsBox.hidden = false;
      for (const hit of list) {
        searchResultsBox.appendChild(
          el('button', {
            type: 'button',
            className: 'nb-custom-chip',
            text: `${hit.hanzi}${hit.pinyin ? ` · ${hit.pinyin}` : ''}`,
            title: hit.meaning_vi || '',
            onClick: () => {
              searchResultsBox.hidden = true;
              searchInput.value = hit.hanzi;
              setTargetWord(hit);
            },
          }),
        );
      }
    } catch {
      searchResultsBox.hidden = true;
    }
  }

  // ---- Event Listeners ----

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      handleDictionarySearch(searchInput.value);
    }, 180);
  });

  searchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const val = searchInput.value.trim();
      if (val) {
        searchResultsBox.hidden = true;
        setTargetWord({ hanzi: val });
      }
    }
  });

  applyCustomBtn.addEventListener('click', () => {
    const val = searchInput.value.trim();
    if (!val) {
      setStatus('Hãy nhập chữ Hán hoặc tìm từ trong ô tìm kiếm trước nhé.', 'info');
      return;
    }
    searchResultsBox.hidden = true;
    setTargetWord({ hanzi: val });
  });

  notebookSelect.addEventListener('change', () => {
    const val = notebookSelect.value;
    if (!val) return;
    const nbWords = (adapter.getNotebookWords() || []).map(normalizeWordEntry).filter(Boolean);
    const match = nbWords.find((x) => x.hanzi === val);
    setTargetWord(match || { hanzi: val });
    notebookSelect.value = '';
  });

  voiceToggleBtn.addEventListener('click', () => {
    currentVoiceGender = currentVoiceGender === 'female' ? 'male' : 'female';
    updateVoiceToggleLabel();
  });

  const playAiSample = () => {
    if (!currentTarget.hanzi) return;
    adapter.speakWord(currentTarget.hanzi, currentVoiceGender);
  };
  targetSpeakBtn.addEventListener('click', playAiSample);
  aiSampleBtn.addEventListener('click', playAiSample);

  recBtn.addEventListener('click', () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  });

  replayBtn.addEventListener('click', () => {
    if (!recordedBlobUrl) return;
    stopChineseSpeech();
    userAudioEl.currentTime = 0;
    userAudioEl.play().catch(() => {});
  });

  scoreBtn.addEventListener('click', () => {
    runPronunciationScoring();
  });

  // Mobile lifecycle guard: stop mic & suspend AudioContext whenever tab/app hides
  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      if (isRecording) stopRecording();
      releaseMicStream();
      suspendSharedAudioContextSafely();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Redraw canvas responsively on resize
  const onWindowResize = () => {
    if (!destroyed && lastResult) {
      const canvas = resultsWrap.querySelector('.dsp-pitch-canvas');
      if (canvas) renderPitchContourCanvas(canvas, lastResult);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWindowResize);
  }

  // Initial render
  updateVoiceToggleLabel();
  refreshNotebookWords();
  renderTargetCard();

  return {
    setTargetWord,
    getTargetWord: () => ({ ...currentTarget }),
    refreshNotebookWords,
    stop() {
      stopRecording();
      releaseMicStream();
      stopChineseSpeech();
      suspendSharedAudioContextSafely();
    },
    destroy() {
      destroyed = true;
      clearTimeout(searchDebounceTimer);
      clearInterval(recordTimerId);
      stopRecording();
      releaseMicStream();
      stopAsrQuietly();
      stopVuMeter();
      revokeRecordedBlobUrl();
      suspendSharedAudioContextSafely();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onWindowResize);
      }
      mountEl.textContent = '';
    },
  };
}
