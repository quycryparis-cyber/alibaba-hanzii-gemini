/**
 * Tier 1 (0-Token) — HanCidian v5.0.0 HSK 3.0 Full 3-Skill Exam Engine
 * (Listening + Reading + Writing — 100% Pure Chinese Exam Papers)
 *
 * Generates 600 deterministic, authentic HSK 3.0 3-Skill exams (Levels 1..6 × 100 exams/level):
 *   - HSK 1 (speed 0.75, 2x, Pinyin ON):  20 Listening + 20 Reading + 10 Writing = 50 questions (50 min)
 *   - HSK 2 (speed 0.75, 2x, Pinyin ON):  25 Listening + 25 Reading + 10 Writing = 60 questions (60 min)
 *   - HSK 3 (speed 0.75, 1x, Pinyin OFF): 30 Listening + 30 Reading + 10 Writing = 70 questions (75 min)
 *   - HSK 4 (speed 0.90, 1x, Pinyin OFF): 35 Listening + 40 Reading + 15 Writing = 90 questions (100 min)
 *   - HSK 5 (speed 1.00, 1x, Pinyin OFF): 40 Listening + 45 Reading + 10 Writing = 95 questions (120 min)
 *   - HSK 6 (speed 1.00, 1x, Pinyin OFF): 45 Listening + 50 Reading +  1 Writing = 96 questions (135 min)
 *
 * Key Invariants:
 *  - 0% Vietnamese inside exam papers (`title_cn`, `sections`, `part_title_cn`, `prompt`, `passage`,
 *    `options`, `transcript_turns`); `passage_title` is always empty string.
 *  - Pinyin strictly ON for HSK 1-2 (`has_pinyin: true`) and strictly OFF for HSK 3-6 (`has_pinyin: false`).
 *  - Deterministic PRNG (FNV-1a + Mulberry32) + Finite-Field Transversal Designs TD(k, q)
 *    guaranteeing >= 85% pairwise Listening & Reading difference across all 4,950 pairs/level.
 *  - LRU memory cap `MAX_EXAM_CORPORA = 3` across listening corpora (`hsk123_listening_corpus.json`,
 *    `hsk456_listening_corpus.json`) and HSK 4-6 reading/writing corpora + Promise dedup.
 *  - Exact section scoring: `100 / section_question_count` per question (1-decimal precision, 100 on full),
 *    total_score_300 = L + R + W, passed = total_score_300 >= 180.
 *  - 5-Step Offline Anti-Gaming Writing Grader (Traditional->Simplified via `toSimplified()`,
 *    Gate A unique4GramRatio < 0.65 -> max 25/100, Gate B Suoxie copy8Ratio > 0.75 -> max 40/100).
 *  - Isolated storage key `hancidian_hsk_exam_history_v4` (Zero-Wipe).
 */

import {
  getHsk3LevelPool,
  getIndexEntrySync,
  toSimplified,
  toTraditional,
} from './dict_engine.js';

export const HSK_EXAM_HISTORY_STORAGE_KEY = 'hancidian_hsk_exam_history_v4';
export const MAX_EXAM_CORPORA = 3;
export const EXAMS_PER_LEVEL = 100;

export const HSK3_EXAM_SPECS = Object.freeze({
  1: Object.freeze({
    level: 1,
    code: 'HSK 1',
    label_vi: 'HSK 1 · Sơ cấp 1 (Nghe · Đọc · Viết)',
    title_cn: 'HSK 3.0 一级模拟卷',
    listening_count: 20,
    reading_count: 20,
    writing_count: 10,
    total_questions: 50,
    duration_minutes: 50,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: true,
    listening_speed: 0.75,
    listening_read_times: 2,
    pause_seconds: 5,
    requires_corpus: false,
    corpus_file: null,
    listening_corpus_key: 'listen_123',
    listening_corpus_file: 'hsk123_listening_corpus.json',
    required_bytes_approx: 510000,
    sections_summary_vi: 'Nghe 20 câu (0.75x · 2 lượt) · Đọc 20 câu · Viết 10 câu (có Pinyin)',
  }),
  2: Object.freeze({
    level: 2,
    code: 'HSK 2',
    label_vi: 'HSK 2 · Sơ cấp 2 (Nghe · Đọc · Viết)',
    title_cn: 'HSK 3.0 二级模拟卷',
    listening_count: 25,
    reading_count: 25,
    writing_count: 10,
    total_questions: 60,
    duration_minutes: 60,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: true,
    listening_speed: 0.75,
    listening_read_times: 2,
    pause_seconds: 5,
    requires_corpus: false,
    corpus_file: null,
    listening_corpus_key: 'listen_123',
    listening_corpus_file: 'hsk123_listening_corpus.json',
    required_bytes_approx: 510000,
    sections_summary_vi: 'Nghe 25 câu (0.75x · 2 lượt) · Đọc 25 câu · Viết 10 câu (có Pinyin)',
  }),
  3: Object.freeze({
    level: 3,
    code: 'HSK 3',
    label_vi: 'HSK 3 · Sơ cấp 3 (Nghe · Đọc · Viết)',
    title_cn: 'HSK 3.0 三级模拟卷',
    listening_count: 30,
    reading_count: 30,
    writing_count: 10,
    total_questions: 70,
    duration_minutes: 75,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: false,
    listening_speed: 0.75,
    listening_read_times: 1,
    pause_seconds: 7,
    requires_corpus: false,
    corpus_file: null,
    listening_corpus_key: 'listen_123',
    listening_corpus_file: 'hsk123_listening_corpus.json',
    required_bytes_approx: 510000,
    sections_summary_vi: 'Nghe 30 câu (0.75x · 1 lượt) · Đọc 30 câu · Viết 10 câu (0 Pinyin)',
  }),
  4: Object.freeze({
    level: 4,
    code: 'HSK 4',
    label_vi: 'HSK 4 · Trung cấp 1 (Nghe · Đọc · Viết)',
    title_cn: 'HSK 3.0 四级模拟卷',
    listening_count: 35,
    reading_count: 40,
    writing_count: 15,
    total_questions: 90,
    duration_minutes: 100,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: false,
    listening_speed: 0.90,
    listening_read_times: 1,
    pause_seconds: 7,
    requires_corpus: true,
    corpus_file: 'hsk4_order_corpus.json',
    listening_corpus_key: 'listen_456',
    listening_corpus_file: 'hsk456_listening_corpus.json',
    required_bytes_approx: 420000,
    sections_summary_vi: 'Nghe 35 câu (0.90x · 1 lượt) · Đọc 40 câu · Viết 15 câu (0 Pinyin)',
  }),
  5: Object.freeze({
    level: 5,
    code: 'HSK 5',
    label_vi: 'HSK 5 · Trung cấp 2 (Nghe · Đọc · Viết)',
    title_cn: 'HSK 3.0 五级模拟卷',
    listening_count: 40,
    reading_count: 45,
    writing_count: 10,
    total_questions: 95,
    duration_minutes: 120,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: false,
    listening_speed: 1.00,
    listening_read_times: 1,
    pause_seconds: 9,
    requires_corpus: true,
    corpus_file: 'hsk5_corpus.json',
    listening_corpus_key: 'listen_456',
    listening_corpus_file: 'hsk456_listening_corpus.json',
    required_bytes_approx: 770000,
    sections_summary_vi: 'Nghe 40 câu (1.00x · 1 lượt) · Đọc 45 câu · Viết 10 câu (0 Pinyin)',
  }),
  6: Object.freeze({
    level: 6,
    code: 'HSK 6',
    label_vi: 'HSK 6 · Trung cấp 3 (Nghe · Đọc · Viết 缩写)',
    title_cn: 'HSK 3.0 六级模拟卷',
    listening_count: 45,
    reading_count: 50,
    writing_count: 1,
    total_questions: 96,
    duration_minutes: 135,
    read_phase_minutes: 10,
    write_phase_minutes: 35,
    pass_score_100: 60,
    pass_score_200: 120,
    pass_score_300: 180,
    has_listening: true,
    has_pinyin: false,
    listening_speed: 1.00,
    listening_read_times: 1,
    pause_seconds: 10,
    requires_corpus: true,
    corpus_file: 'hsk6_corpus.json',
    listening_corpus_key: 'listen_456',
    listening_corpus_file: 'hsk456_listening_corpus.json',
    required_bytes_approx: 1110000,
    sections_summary_vi: 'Nghe 45 câu (1.00x · 1 lượt) · Đọc 50 câu · Viết 1 bài 缩写 ~400 chữ',
  }),
});

const OPTION_LABELS = Object.freeze(['A', 'B', 'C', 'D']);
const PERMS_ABC = Object.freeze(['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA']);
const HANZI_RE = /[\u4e00-\u9fff]/g;

// =============================================================================
// 1. DETERMINISTIC PRNG (FNV-1a + MULBERRY32) & FINITE-FIELD TD(k, q)
// =============================================================================

function fnv1a32(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function createMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function tdSlot(examIdx, slope, q) {
  const a = Math.floor(examIdx / q);
  const b = examIdx % q;
  return (b + slope * a) % q;
}

function tdExpandedSlot(examIdx, slope, q, groupSize) {
  const a = Math.floor(examIdx / q);
  const r = tdSlot(examIdx, slope, q);
  const extra = groupSize - q;
  if (extra > 0 && a >= Math.ceil(100 / q / 2) && r < extra) {
    return r + q;
  }
  return r;
}

// =============================================================================
// 2. TEXT, PINYIN & STRING-POOL UTILITIES
// =============================================================================

function wrapPy(py) {
  const clean = String(py || '').trim();
  return clean ? `{{py:${clean}}}` : '';
}

function extractHanzi(text) {
  const m = String(text || '').match(HANZI_RE);
  return m ? m.join('') : '';
}

function countHanzi(text) {
  const m = String(text || '').match(HANZI_RE);
  return m ? m.length : 0;
}

function cleanMeaningShort(rawVi) {
  if (!rawVi) return '';
  let s = String(rawVi)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .split(/[;；\n|]/)[0]
    .trim();
  s = s.replace(/^[0-9]+[\.\)、]\s*/, '').replace(/\s+/g, ' ').trim();
  if (s.length > 48) {
    const commaIdx = s.indexOf(',');
    if (commaIdx > 4 && commaIdx <= 44) s = s.slice(0, commaIdx).trim();
    else s = s.slice(0, 45).trim();
  }
  return s;
}

function getWordPinyin(entry) {
  if (!entry) return '';
  if (entry.py && String(entry.py).trim()) return String(entry.py).trim();
  const idx = getIndexEntrySync(entry.w);
  return idx && idx.py ? String(idx.py).trim() : '';
}

function getWordVi(entry) {
  if (!entry) return '';
  if (entry.vi && String(entry.vi).trim()) return cleanMeaningShort(entry.vi);
  const idx = getIndexEntrySync(entry.w);
  return idx && idx.vi ? cleanMeaningShort(idx.vi) : '';
}

function getWordTrad(entry) {
  if (!entry) return '';
  if (entry.tr && String(entry.tr).trim()) return String(entry.tr).trim();
  return toTraditional(entry.w);
}

function normalizeLevel(level) {
  const n = Number(level);
  if (!Number.isInteger(n) || n < 1 || n > 6) {
    throw new RangeError(`Invalid HSK 3.0 exam level: ${level}. Expected integer 1..6.`);
  }
  return n;
}

function normalizeExamNo(examNo) {
  const n = Number(examNo);
  if (!Number.isInteger(n) || n < 1 || n > EXAMS_PER_LEVEL) {
    throw new RangeError(`Invalid examNo: ${examNo}. Expected integer 1..${EXAMS_PER_LEVEL}.`);
  }
  return n;
}

function makeExamId(level, examNo) {
  return `hsk${level}_exam_${String(examNo).padStart(3, '0')}`;
}

function derefStr(pool, val) {
  if (typeof val === 'number' && Array.isArray(pool) && pool[val] !== undefined) {
    return String(pool[val]);
  }
  return String(val ?? '');
}

function buildMcqOptions(correctText, distractorTexts, rng) {
  const unique = [];
  const seen = new Set();
  const pushUnique = (val) => {
    const s = String(val || '').trim();
    if (!s || seen.has(s)) return false;
    seen.add(s);
    unique.push(s);
    return true;
  };
  pushUnique(correctText);
  for (const d of distractorTexts) {
    if (unique.length >= 4) break;
    pushUnique(d);
  }
  const shuffled = deterministicShuffle(unique, rng);
  const answerIndex = shuffled.indexOf(String(correctText).trim());
  return {
    options: shuffled,
    answer: shuffled[answerIndex],
    answer_index: answerIndex,
    answer_label: OPTION_LABELS[answerIndex] || 'A',
  };
}

function buildMcqOptionsWithPy(rawOptions, rawOptionsPy, answerIdx, rng, includePy) {
  const paired = rawOptions.map((text, idx) => ({
    text: String(text || '').trim(),
    py: includePy && Array.isArray(rawOptionsPy) ? String(rawOptionsPy[idx] || '').trim() : '',
    isCorrect: idx === answerIdx,
  }));
  const shuffled = deterministicShuffle(paired, rng);
  const ansIdx = shuffled.findIndex((p) => p.isCorrect);
  const res = {
    options: shuffled.map((p) => p.text),
    answer: shuffled[ansIdx].text,
    answer_index: ansIdx,
    answer_label: OPTION_LABELS[ansIdx] || 'A',
  };
  if (includePy) {
    res.options_py = shuffled.map((p) => p.py);
  }
  return res;
}

// =============================================================================
// 3. LRU CORPUS CACHE (MAX_EXAM_CORPORA = 3) + OFFLINE GRACEFUL HANDLING
// =============================================================================

const corpusCache = new Map();
const inflightCorpusLoads = new Map();

function putCorpusLru(cacheKey, payload) {
  if (corpusCache.has(cacheKey)) {
    corpusCache.delete(cacheKey);
  } else {
    while (corpusCache.size >= MAX_EXAM_CORPORA) {
      const oldestKey = corpusCache.keys().next().value;
      corpusCache.delete(oldestKey);
    }
  }
  corpusCache.set(cacheKey, payload);
}

function getCorpusLru(cacheKey) {
  if (!corpusCache.has(cacheKey)) return null;
  const val = corpusCache.get(cacheKey);
  corpusCache.delete(cacheKey);
  corpusCache.set(cacheKey, val);
  return val;
}

function resolveListeningCacheKey(keyOrLevel) {
  if (keyOrLevel === 'listen_123' || keyOrLevel === 'hsk123_listening' || keyOrLevel === 'hsk123' || keyOrLevel === '123') {
    return 'listen_123';
  }
  if (keyOrLevel === 'listen_456' || keyOrLevel === 'hsk456_listening' || keyOrLevel === 'hsk456' || keyOrLevel === '456') {
    return 'listen_456';
  }
  const n = Number(keyOrLevel);
  if (Number.isInteger(n) && n >= 1 && n <= 3) return 'listen_123';
  if (Number.isInteger(n) && n >= 4 && n <= 6) return 'listen_456';
  return null;
}

/**
 * Hydrate an exam corpus directly (Reading/Writing corpora 4..6 OR Listening corpora 'listen_123'/'listen_456').
 * Strictly enforces LRU cap MAX_EXAM_CORPORA = 3.
 */
export function hydrateExamCorpus(levelOrKey, data) {
  if (!data || typeof data !== 'object') return false;
  if (typeof levelOrKey === 'string') {
    const lk = resolveListeningCacheKey(levelOrKey);
    if (lk) {
      putCorpusLru(lk, data);
      return true;
    }
  }
  const lv = normalizeLevel(levelOrKey);
  if (lv < 4) return false;
  putCorpusLru(lv, data);
  return true;
}

/**
 * Hydrate a listening corpus bundle ('listen_123' / 'listen_456' or level 1..6).
 * Strictly enforces LRU cap MAX_EXAM_CORPORA = 3.
 */
export function hydrateListeningCorpus(bundleKeyOrLevel, data) {
  if (!data || typeof data !== 'object') return false;
  const lk = resolveListeningCacheKey(bundleKeyOrLevel);
  if (!lk) return false;
  putCorpusLru(lk, data);
  return true;
}

export function clearExamCorpusCache() {
  corpusCache.clear();
  inflightCorpusLoads.clear();
}

export function getLoadedExamCorpusLevels() {
  return Array.from(corpusCache.keys());
}

async function fetchCachedJsonCorpus(cacheKey, fileName, level, requiredBytesApprox, opts = {}) {
  const cached = getCorpusLru(cacheKey);
  if (cached) {
    return { ok: true, data: cached };
  }

  const baseUrl = String(opts.baseUrl || './data/exams').replace(/\/+$/, '');
  const url = `${baseUrl}/${fileName}`;

  if (typeof fetch !== 'function') {
    return {
      ok: false,
      error: 'OFFLINE_CORPUS_NOT_CACHED',
      level,
      requiredBytesApprox,
    };
  }

  const inflightKey = `${cacheKey}::${url}`;
  if (inflightCorpusLoads.has(inflightKey)) {
    return inflightCorpusLoads.get(inflightKey);
  }

  const promise = (async () => {
    try {
      const res = await fetch(url);
      if (!res || !res.ok) {
        return {
          ok: false,
          error: 'OFFLINE_CORPUS_NOT_CACHED',
          level,
          requiredBytesApprox,
        };
      }
      const json = await res.json();
      if (!json || typeof json !== 'object') {
        return {
          ok: false,
          error: 'OFFLINE_CORPUS_NOT_CACHED',
          level,
          requiredBytesApprox,
        };
      }
      putCorpusLru(cacheKey, json);
      return { ok: true, data: json };
    } catch {
      return {
        ok: false,
        error: 'OFFLINE_CORPUS_NOT_CACHED',
        level,
        requiredBytesApprox,
      };
    } finally {
      inflightCorpusLoads.delete(inflightKey);
    }
  })();

  inflightCorpusLoads.set(inflightKey, promise);
  return promise;
}

async function resolveExamCorpus(level, opts = {}) {
  const spec = HSK3_EXAM_SPECS[level];
  if (!spec.requires_corpus) {
    return { ok: true, data: null };
  }
  if (opts && opts.corpusOverride && typeof opts.corpusOverride === 'object') {
    return { ok: true, data: opts.corpusOverride };
  }
  return fetchCachedJsonCorpus(level, spec.corpus_file, level, spec.required_bytes_approx, opts);
}

async function resolveListeningCorpus(level, opts = {}) {
  const spec = HSK3_EXAM_SPECS[level];
  if (opts && opts.listeningCorpusOverride && typeof opts.listeningCorpusOverride === 'object') {
    return { ok: true, data: opts.listeningCorpusOverride };
  }
  return fetchCachedJsonCorpus(
    spec.listening_corpus_key,
    spec.listening_corpus_file,
    level,
    spec.required_bytes_approx,
    opts
  );
}

// =============================================================================
// 4. HISTORY STORAGE (`hancidian_hsk_exam_history_v4`) & 600-EXAM CATALOG
// =============================================================================

let memoryHistory = [];

function getStorageSafe() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (desc && 'value' in desc && desc.value && typeof desc.value.getItem === 'function') {
        return desc.value;
      }
    }
  } catch {
    // Restricted storage context
  }
  return null;
}

function clampScore100(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Number(Math.max(0, Math.min(100, n)).toFixed(1));
}

function sanitizeHistoryRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const level = Number(rec.level);
  const examNo = Number(rec.examNo);
  if (!Number.isInteger(level) || level < 1 || level > 6) return null;
  if (!Number.isInteger(examNo) || examNo < 1 || examNo > EXAMS_PER_LEVEL) return null;

  const hasListeningScore = Number.isFinite(Number(rec.listening_score_100));
  const listening100 = hasListeningScore ? clampScore100(rec.listening_score_100) : 0;
  const reading100 = clampScore100(rec.reading_score_100);
  const writing100 = clampScore100(rec.writing_score_100);

  const total200 = Number.isFinite(Number(rec.total_score_200))
    ? Number(Math.max(0, Math.min(200, Number(rec.total_score_200))).toFixed(1))
    : Number((reading100 + writing100).toFixed(1));

  const total300 = Number.isFinite(Number(rec.total_score_300))
    ? Number(Math.max(0, Math.min(300, Number(rec.total_score_300))).toFixed(1))
    : Number((listening100 + reading100 + writing100).toFixed(1));

  const total100 = Number.isFinite(Number(rec.total_score_100))
    ? clampScore100(rec.total_score_100)
    : hasListeningScore
      ? Number((total300 / 3).toFixed(1))
      : Number((total200 / 2).toFixed(1));

  const passed =
    typeof rec.passed === 'boolean'
      ? rec.passed
      : hasListeningScore
        ? total300 >= 180
        : total200 >= 120;

  return {
    id: String(rec.id || makeExamId(level, examNo)),
    level,
    examNo,
    total_score_100: total100,
    total_score_200: total200,
    total_score_300: total300,
    listening_score_100: listening100,
    reading_score_100: reading100,
    writing_score_100: writing100,
    passed,
    correct_objective: Math.max(0, Math.round(Number(rec.correct_objective) || 0)),
    total_objective: Math.max(0, Math.round(Number(rec.total_objective) || 0)),
    duration_seconds: Math.max(0, Math.round(Number(rec.duration_seconds) || 0)),
    attempted_at: String(rec.attempted_at || new Date().toISOString()),
  };
}

export function loadHskExamHistory() {
  const storage = getStorageSafe();
  if (!storage) {
    return memoryHistory.map((item) => ({ ...item }));
  }
  try {
    const raw = storage.getItem(HSK_EXAM_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeHistoryRecord).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveHskExamAttempt(summaryRecord) {
  const clean = sanitizeHistoryRecord(summaryRecord);
  if (!clean) {
    throw new TypeError('Invalid HSK exam summaryRecord: requires valid level (1..6) and examNo (1..100).');
  }
  const current = loadHskExamHistory();
  current.push(clean);
  const trimmed = current.length > 600 ? current.slice(current.length - 600) : current;
  const storage = getStorageSafe();
  if (!storage) {
    memoryHistory = trimmed;
  } else {
    try {
      storage.setItem(HSK_EXAM_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      memoryHistory = trimmed;
    }
  }
  return { ...clean };
}

export function _resetHskExamHistoryForTests() {
  memoryHistory = [];
  const storage = getStorageSafe();
  if (storage) {
    try {
      storage.removeItem(HSK_EXAM_HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function getHskExamCatalog(level) {
  const lv = normalizeLevel(level);
  const spec = HSK3_EXAM_SPECS[lv];
  const history = loadHskExamHistory();
  const byExamNo = new Map();

  for (const rec of history) {
    if (rec.level !== lv) continue;
    const prev = byExamNo.get(rec.examNo);
    if (!prev) {
      byExamNo.set(rec.examNo, {
        best_score: rec.total_score_100,
        best_score_200: rec.total_score_200,
        best_score_300: rec.total_score_300,
        passed: rec.passed,
        attempts: 1,
        last_attempted_at: rec.attempted_at,
      });
    } else {
      prev.attempts += 1;
      if (rec.total_score_100 > prev.best_score) prev.best_score = rec.total_score_100;
      if (rec.total_score_200 > prev.best_score_200) prev.best_score_200 = rec.total_score_200;
      if (rec.total_score_300 > prev.best_score_300) prev.best_score_300 = rec.total_score_300;
      if (rec.passed) prev.passed = true;
      prev.last_attempted_at = rec.attempted_at;
    }
  }

  const catalog = [];
  for (let examNo = 1; examNo <= EXAMS_PER_LEVEL; examNo++) {
    const stat = byExamNo.get(examNo);
    catalog.push({
      id: makeExamId(lv, examNo),
      level: lv,
      examNo,
      title_cn: `${spec.title_cn}（第${examNo}套）`,
      has_listening: true,
      has_pinyin: spec.has_pinyin,
      listening_count: spec.listening_count,
      reading_count: spec.reading_count,
      writing_count: spec.writing_count,
      total_questions: spec.total_questions,
      duration_minutes: spec.duration_minutes,
      best_score: stat ? stat.best_score : null,
      best_score_200: stat ? stat.best_score_200 : null,
      best_score_300: stat ? stat.best_score_300 : null,
      passed: stat ? stat.passed : false,
      attempts: stat ? stat.attempts : 0,
      last_attempted_at: stat ? stat.last_attempted_at : null,
    });
  }
  return catalog;
}


// =============================================================================
// 5. POOL PREPARATION & WORD-ORDER BANKS (PINYIN ON HSK 1-2 ONLY)
// =============================================================================

function posFamily(rawPos) {
  const p = String(rawPos || '').toLowerCase();
  if (p === 'n' || p === 'nr' || p === 'ns' || p === 'nt' || p === 'nz' || p === 'ng') return 'n';
  if (p === 'v' || p === 'vn' || p === 'vd' || p === 'vg') return 'v';
  if (p === 'a' || p === 'ad' || p === 'an' || p === 'b') return 'a';
  if (p === 'd') return 'd';
  if (p === 't') return 't';
  if (p === 's' || p === 'f') return 's';
  if (p === 'r') return 'r';
  if (p === 'q' || p === 'm') return 'q';
  if (p === 'p' || p === 'c' || p === 'cc') return 'c';
  return 'other';
}

function getNormalizedPool(level) {
  const raw = getHsk3LevelPool(level) || [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || !item.w || seen.has(item.w)) continue;
    const vi = getWordVi(item);
    const py = getWordPinyin(item);
    if (!vi || !py) continue;
    seen.add(item.w);
    out.push({
      w: item.w,
      tr: getWordTrad(item),
      py,
      vi,
      pos: item.pos || '',
      fam: posFamily(item.pos),
      mw: item.mw || '',
      rank: item.rank || 99999,
      hsk: item.hsk || level,
    });
  }
  return out;
}

function makeNonIdentityShuffle(tokens, rng) {
  if (tokens.length <= 1) return tokens.slice();
  const indices = tokens.map((_, idx) => idx);
  const shIdx = deterministicShuffle(indices, rng);
  let same = true;
  for (let i = 0; i < shIdx.length; i++) {
    if (shIdx[i] !== i) {
      same = false;
      break;
    }
  }
  if (same) {
    const tmp = shIdx[0];
    shIdx[0] = shIdx[1];
    shIdx[1] = tmp;
  }
  return shIdx;
}

// HSK 1 Word-Order Bank (with accurate Pinyin for every token)
const HSK1_WORD_ORDER_BANK = Object.freeze([
  { id: 'H1WO-01', tokens: ['我', '每天', '早上', '喝一杯', '热茶'], py: ['wǒ', 'měitiān', 'zǎoshang', 'hē yì bēi', 'rèchá'], exp: 'Chủ ngữ (我) + Thời gian (每天早上) + Động từ (喝一杯) + Tân ngữ (热茶).' },
  { id: 'H1WO-02', tokens: ['他', '在学校', '学习', '汉语'], py: ['tā', 'zài xuéxiào', 'xuéxí', 'Hànyǔ'], exp: 'Trạng ngữ địa điểm (在学校) đặt trước động từ (学习).' },
  { id: 'H1WO-03', tokens: ['今天', '天气', '非常', '暖和'], py: ['jīntiān', 'tiānqì', 'fēicháng', 'nuǎnhuo'], exp: 'Thời gian (今天) + Chủ ngữ (天气) + Phó từ (非常) + Tính từ (暖和).' },
  { id: 'H1WO-04', tokens: ['妈妈', '去超市', '买了', '很多', '水果'], py: ['māma', 'qù chāoshì', 'mǎi le', 'hěn duō', 'shuǐguǒ'], exp: 'Câu liên động: 去超市 + 买了 + 很多水果.' },
  { id: 'H1WO-05', tokens: ['我的', '好朋友', '明年', '想来', '中国旅游'], py: ['wǒ de', 'hǎo péngyou', 'míngnián', 'xiǎng lái', 'Zhōngguó lǚyóu'], exp: 'Chủ ngữ + Thời gian (明年) + 想来 + 中国旅游.' },
  { id: 'H1WO-06', tokens: ['桌子上', '放着', '两本', '中文', '词典'], py: ['zhuōzi shàng', 'fàngzhe', 'liǎng běn', 'Zhōngwén', 'cídiǎn'], exp: 'Câu tồn hiện: Địa điểm (桌子上) + 放着 + Số lượng + Danh từ.' },
  { id: 'H1WO-07', tokens: ['请你', '明天', '上午九点', '来我', '办公室'], py: ['qǐng nǐ', 'míngtiān', 'shàngwǔ jiǔ diǎn', 'lái wǒ', 'bàngōngshì'], exp: 'Câu cầu khiến 请你 + Thời gian + Động từ + Địa điểm.' },
  { id: 'H1WO-08', tokens: ['妹妹', '特别', '喜欢', '吃妈妈做的', '面条'], py: ['mèimei', 'tèbié', 'xǐhuan', 'chī māma zuò de', 'miàntiáo'], exp: 'Chủ ngữ + Phó từ (特别) + 喜欢 + Tân ngữ.' },
  { id: 'H1WO-09', tokens: ['爸爸', '每天晚上', '都看', '半小时', '报纸'], py: ['bàba', 'měitiān wǎnshang', 'dōu kàn', 'bàn xiǎoshí', 'bàozhǐ'], exp: 'Chủ ngữ + Thời gian + 都看 + Thời lượng + 报纸.' },
  { id: 'H1WO-10', tokens: ['这家', '小饭馆的', '米饭和菜', '都很', '好吃'], py: ['zhè jiā', 'xiǎo fànguǎn de', 'mǐfàn hé cài', 'dōu hěn', 'hǎochī'], exp: 'Chủ ngữ + 都很 + Tính từ (好吃).' },
  { id: 'H1WO-11', tokens: ['我们', '星期天', '一起去', '公园', '散步吧'], py: ['wǒmen', 'xīngqītiān', 'yìqǐ qù', 'gōngyuán', 'sànbù ba'], exp: 'Chủ ngữ + Thời gian + 一起去 + 公园散步吧.' },
  { id: 'H1WO-12', tokens: ['王老师', '正在', '教室里', '给学生', '上课'], py: ['Wáng lǎoshī', 'zhèngzài', 'jiàoshì lǐ', 'gěi xuésheng', 'shàngkè'], exp: 'Tiếp diễn: 正在 + Địa điểm + 给学生 + 上课.' },
  { id: 'H1WO-13', tokens: ['昨天', '下午', '外面', '下了', '一场大雨'], py: ['zuótiān', 'xiàwǔ', 'wàimiàn', 'xià le', 'yì chǎng dàyǔ'], exp: 'Thời gian + Địa điểm + 下了 + 一场大雨.' },
  { id: 'H1WO-14', tokens: ['哥哥', '坐地铁', '去公司', '只要', '二十分钟'], py: ['gēge', 'zuò dìtiě', 'qù gōngsī', 'zhǐyào', 'èrshí fēnzhōng'], exp: 'Phương tiện (坐地铁) đặt trước động từ 去公司.' },
  { id: 'H1WO-15', tokens: ['我', '还没有', '看过', '那部', '新电影'], py: ['wǒ', 'hái méiyǒu', 'kànguo', 'nà bù', 'xīn diànyǐng'], exp: 'Phủ định kinh nghiệm: 还没有 + Động từ + 过 + Tân ngữ.' },
  { id: 'H1WO-16', tokens: ['图书馆', '离我们', '宿舍', '非常', '近'], py: ['túshūguǎn', 'lí wǒmen', 'sùshè', 'fēicháng', 'jìn'], exp: 'Cấu trúc khoảng cách: A 离 B + 非常 + 近.' },
  { id: 'H1WO-17', tokens: ['姐姐', '会说', '一点儿', '英语和', '汉语'], py: ['jiějie', 'huì shuō', 'yìdiǎnr', 'Yīngyǔ hé', 'Hànyǔ'], exp: 'Động từ năng nguyện 会 + 说 + 一点儿 + Tân ngữ.' },
  { id: 'H1WO-18', tokens: ['小猫', '安静地', '躺在', '椅子下面', '睡觉'], py: ['xiǎomāo', 'ānjìng de', 'tǎng zài', 'yǐzi xiàmiàn', 'shuìjiào'], exp: 'Chủ ngữ + Trạng ngữ (安静地) + 躺在椅子下面 + 睡觉.' },
  { id: 'H1WO-19', tokens: ['这件', '白色的', '衬衫', '多少钱', '一件'], py: ['zhè jiàn', 'báisè de', 'chènshān', 'duōshao qián', 'yí jiàn'], exp: 'Hỏi giá tiền: 这件白色的衬衫 + 多少钱一件.' },
  { id: 'H1WO-20', tokens: ['同学们', '都认识', '这位', '新来的', '男老师'], py: ['tóngxuémen', 'dōu rènshi', 'zhè wèi', 'xīn lái de', 'nán lǎoshī'], exp: 'Chủ ngữ + 都认识 + Định ngữ + 男老师.' },
  { id: 'H1WO-21', tokens: ['你', '能帮我', '开一下', '窗户', '吗'], py: ['nǐ', 'néng bāng wǒ', 'kāi yíxià', 'chuānghu', 'ma'], exp: 'Câu nhờ vả lịch sự: 你能帮我 + 开一下窗户 + 吗.' },
  { id: 'H1WO-22', tokens: ['我', '晚上十点', '以前', '必须', '回到家'], py: ['wǒ', 'wǎnshang shí diǎn', 'yǐqián', 'bìxū', 'huí dào jiā'], exp: 'Thời gian (晚上十点以前) + 必须 + 回到家.' },
  { id: 'H1WO-23', tokens: ['奶奶', '今年', '已经', '七十五', '岁了'], py: ['nǎinai', 'jīnnián', 'yǐjīng', 'qīshíwǔ', 'suì le'], exp: 'Nói tuổi: Chủ ngữ + 今年已经 + 七十五岁了.' },
  { id: 'H1WO-24', tokens: ['他们', '在咖啡店', '一边喝茶', '一边', '聊天'], py: ['tāmen', 'zài kāfēidiàn', 'yìbiān hēchá', 'yìbiān', 'liáotiān'], exp: 'Cấu trúc đồng thời 一边…一边… đặt sau địa điểm.' },
  { id: 'H1WO-25', tokens: ['手机', '不在', '书包里', '在床头', '放着'], py: ['shǒujī', 'bú zài', 'shūbāo lǐ', 'zài chuángtóu', 'fàngzhe'], exp: 'Phủ định vị trí 不在书包里, vế sau nêu vị trí thật.' },
]);

// HSK 2 Word-Order Bank (with accurate Pinyin for every token)
const HSK2_WORD_ORDER_BANK = Object.freeze([
  { id: 'H2WO-01', tokens: ['今天', '比昨天', '冷了', '好几度'], py: ['jīntiān', 'bǐ zuótiān', 'lěng le', 'hǎojǐ dù'], exp: 'Câu so sánh chữ 比: A + 比 + B + Tính từ + Bổ ngữ chênh lệch.' },
  { id: 'H2WO-02', tokens: ['因为', '路上堵车', '所以我', '迟到了', '十分钟'], py: ['yīnwèi', 'lùshang dǔchē', 'suǒyǐ wǒ', 'chídào le', 'shí fēnzhōng'], exp: 'Câu nhân quả: 因为 + Nguyên nhân + 所以 + Kết quả.' },
  { id: 'H2WO-03', tokens: ['她', '已经', '在北京', '工作了', '三年多了'], py: ['tā', 'yǐjīng', 'zài Běijīng', 'gōngzuò le', 'sān nián duō le'], exp: 'Bổ ngữ thời lượng + 了 kép: 在北京工作了三年多了.' },
  { id: 'H2WO-04', tokens: ['房间里', '打扫得', '又干净', '又整齐'], py: ['fángjiān lǐ', 'dǎsǎo de', 'yòu gānjìng', 'yòu zhěngqí'], exp: 'Bổ ngữ trạng thái 得 kết hợp 又…又….' },
  { id: 'H2WO-05', tokens: ['请你', '帮我把', '这封信', '寄给', '张经理'], py: ['qǐng nǐ', 'bāng wǒ bǎ', 'zhè fēng xìn', 'jì gěi', 'Zhāng jīnglǐ'], exp: 'Câu chữ 把: 帮我把 + Tân ngữ + 寄给张经理.' },
  { id: 'H2WO-06', tokens: ['虽然', '雨下得很大', '但是大家', '还是按时', '到了'], py: ['suīrán', 'yǔ xià de hěn dà', 'dànshì dàjiā', 'háishi ànshí', 'dào le'], exp: 'Câu chuyển ngoặt 虽然…但是….' },
  { id: 'H2WO-07', tokens: ['弟弟', '跑步', '跑得', '比我快', '得多'], py: ['dìdi', 'pǎobù', 'pǎo de', 'bǐ wǒ kuài', 'de duō'], exp: 'So sánh trình độ: 跑得 + 比我快得多.' },
  { id: 'H2WO-08', tokens: ['下课以后', '我打算', '先去食堂', '吃午饭'], py: ['xiàkè yǐhòu', 'wǒ dǎsuàn', 'xiān qù shítáng', 'chī wǔfàn'], exp: 'Trình tự thời gian: 下课以后 + 我打算 + 先去食堂吃午饭.' },
  { id: 'H2WO-09', tokens: ['这双', '黑色的皮鞋', '穿着', '特别', '舒服'], py: ['zhè shuāng', 'hēisè de píxié', 'chuānzhe', 'tèbié', 'shūfu'], exp: 'Động từ + 着 diễn tả trạng thái 穿着特别舒服.' },
  { id: 'H2WO-10', tokens: ['医生', '让爷爷', '每天早上', '多喝水', '少吃盐'], py: ['yīshēng', 'ràng yéye', 'měitiān zǎoshang', 'duō hēshuǐ', 'shǎo chī yán'], exp: 'Câu kiêm ngữ chữ 让: 医生让爷爷….' },
  { id: 'H2WO-11', tokens: ['门口', '站着', '一位', '穿红衣服的', '姑娘'], py: ['ménkǒu', 'zhànzhe', 'yí wèi', 'chuān hóng yīfu de', 'gūniang'], exp: 'Câu tồn hiện: 门口 + 站着 + 一位穿红衣服的姑娘.' },
  { id: 'H2WO-12', tokens: ['我', '对中国的', '传统音乐', '非常', '感兴趣'], py: ['wǒ', 'duì Zhōngguó de', 'chuántǒng yīnyuè', 'fēicháng', 'gǎn xìngqù'], exp: 'Cấu trúc cố định 对…感兴趣.' },
  { id: 'H2WO-13', tokens: ['快要', '考试了', '同学们都在', '认真', '复习'], py: ['kuàiyào', 'kǎoshì le', 'tóngxuémen dōu zài', 'rènzhēn', 'fùxí'], exp: 'Sắp diễn ra: 快要…了 + hành động chuẩn bị.' },
  { id: 'H2WO-14', tokens: ['哥哥', '送给我', '一块', '非常漂亮的', '手表'], py: ['gēge', 'sòng gěi wǒ', 'yí kuài', 'fēicháng piàoliang de', 'shǒubiǎo'], exp: 'Câu hai tân ngữ: 送给 + 我 + 一块非常漂亮的手表.' },
  { id: 'H2WO-15', tokens: ['你', '听懂了', '老师刚才', '讲的那个', '故事吗'], py: ['nǐ', 'tīngdǒng le', 'lǎoshī gāngcái', 'jiǎng de nàge', 'gùshi ma'], exp: 'Bổ ngữ kết quả 听懂了 + Định ngữ dài.' },
  { id: 'H2WO-16', tokens: ['从我家', '到火车站', '骑自行车', '大约要', '一刻钟'], py: ['cóng wǒ jiā', 'dào huǒchēzhàn', 'qí zìxíngchē', 'dàyuē yào', 'yíkèzhōng'], exp: 'Cấu trúc 从 A 到 B + Phương tiện + Thời gian.' },
  { id: 'H2WO-17', tokens: ['外面', '刮大风了', '你出门前', '别忘了', '带外套'], py: ['wàimiàn', 'guā dàfēng le', 'nǐ chūmén qián', 'bié wàng le', 'dài wàitào'], exp: 'Lời nhắc nhở 别忘了 + 带外套.' },
  { id: 'H2WO-18', tokens: ['这本小说', '越看', '越觉得', '有意思'], py: ['zhè běn xiǎoshuō', 'yuè kàn', 'yuè juéde', 'yǒu yìsi'], exp: 'Cấu trúc 越 A 越 B diễn tả mức độ tăng dần.' },
  { id: 'H2WO-19', tokens: ['小李', '刚搬进', '新公寓', '还没来得及', '买家具'], py: ['Xiǎo Lǐ', 'gāng bānjìn', 'xīn gōngyù', 'hái méi láidejí', 'mǎi jiājù'], exp: 'Phó từ 刚 + vế sau 还没来得及 (chưa kịp).' },
  { id: 'H2WO-20', tokens: ['旅游旺季', '酒店房间', '最好提前', '半个月', '预订'], py: ['lǚyóu wàngjì', 'jiǔdiàn fángjiān', 'zuìhǎo tíqián', 'bàn ge yuè', 'yùdìng'], exp: 'Khuyên nhủ 最好提前 + Thời gian + 预订.' },
  { id: 'H2WO-21', tokens: ['经理', '看完报告后', '满意地', '点了', '点头'], py: ['jīnglǐ', 'kànwán bàogào hòu', 'mǎnyì de', 'diǎn le', 'diǎntóu'], exp: 'Hành động liên tiếp 看完报告后 + 满意地 + 点了点头.' },
  { id: 'H2WO-22', tokens: ['这道题', '没有我想象的', '那么', '难做'], py: ['zhè dào tí', 'méiyǒu wǒ xiǎngxiàng de', 'nàme', 'nán zuò'], exp: 'So sánh không bằng: A + 没有 + B + 那么 + Tính từ.' },
  { id: 'H2WO-23', tokens: ['姐姐', '一边听音乐', '一边在厨房', '准备', '晚饭'], py: ['jiějie', 'yìbiān tīng yīnyuè', 'yìbiān zài chúfáng', 'zhǔnbèi', 'wǎnfàn'], exp: 'Cấu trúc 一边…一边… diễn tả hai việc song song.' },
  { id: 'H2WO-24', tokens: ['如果明天', '不下雨', '我们就去', '郊外', '爬山'], py: ['rúguǒ míngtiān', 'bú xiàyǔ', 'wǒmen jiù qù', 'jiāowài', 'páshān'], exp: 'Câu điều kiện giả thiết 如果…就….' },
  { id: 'H2WO-25', tokens: ['奶奶', '戴上老花镜', '仔细地', '读着', '孙子的来信'], py: ['nǎinai', 'dàishang lǎohuājìng', 'zǐxì de', 'dúzhe', 'sūnzi de láixìn'], exp: 'Liên động 戴上老花镜 + 仔细地 + 读着孙子的来信.' },
]);

const HSK3_WORD_ORDER_BANK = Object.freeze([
  { id: 'H3WO-01', tokens: ['除了', '汉语以外', '小陈还会说', '流利的', '日语'], exp: 'Cấu trúc bổ sung: 除了…以外，…还…' },
  { id: 'H3WO-02', tokens: ['他', '把那份', '重要合同', '仔细检查了', '好几遍'], exp: 'Câu chữ 把 kèm bổ ngữ động lượng 好几遍 đặt cuối câu.' },
  { id: 'H3WO-03', tokens: ['我放在', '桌上的雨伞', '被同事', '不小心', '拿错了'], exp: 'Câu bị động chữ 被.' },
  { id: 'H3WO-04', tokens: ['这家餐厅', '不但环境', '十分优雅', '而且服务', '也很周到'], exp: 'Cấu trúc tăng tiến: 不但…而且….' },
  { id: 'H3WO-05', tokens: ['只要', '每天坚持', '锻炼半小时', '身体就会', '越来越健康'], exp: 'Câu điều kiện đủ: 只要…就….' },
  { id: 'H3WO-06', tokens: ['无论', '遇到什么困难', '他都能', '保持乐观的', '心态'], exp: 'Điều kiện vô điều kiện: 无论…都….' },
  { id: 'H3WO-07', tokens: ['关于', '下个月的', '出差安排', '大家还有', '什么建议吗'], exp: 'Giới từ 关于 đưa chủ đề lên đầu câu.' },
  { id: 'H3WO-08', tokens: ['经过', '三个月的努力', '她终于', '通过了', '汉语考试'], exp: 'Giới từ 经过 kết hợp phó từ 终于.' },
  { id: 'H3WO-09', tokens: ['那位老人', '虽然头发', '全白了', '但是精神', '依然很好'], exp: 'Chuyển ngoặt 虽然…但是….' },
  { id: 'H3WO-10', tokens: ['我', '差点儿', '就把护照', '忘在', '出租车上了'], exp: 'Phó từ 差点儿 + 就把…忘在….' },
  { id: 'H3WO-11', tokens: ['为了', '按时完成', '毕业论文', '他最近', '天天泡在图书馆'], exp: 'Mục đích 为了… đặt đầu câu.' },
  { id: 'H3WO-12', tokens: ['这个', '历史博物馆', '免费向', '所有市民', '开放'], exp: 'Cấu trúc 免费向…开放.' },
  { id: 'H3WO-13', tokens: ['一到', '周末假期', '这条老街', '就挤满了', '各地游客'], exp: 'Cấu trúc 一…就….' },
  { id: 'H3WO-14', tokens: ['经理', '根据客户的', '实际反馈', '修改了', '设计方案'], exp: 'Giới từ 根据 đặt trước động từ 修改了.' },
  { id: 'H3WO-15', tokens: ['她', '宁可自己', '多花点时间', '也不愿意', '敷衍了事'], exp: 'Cấu trúc lựa chọn 宁可…也不….' },
  { id: 'H3WO-16', tokens: ['只有', '多听多说', '口语表达能力', '才能迅速', '提高'], exp: 'Điều kiện cần: 只有…才….' },
  { id: 'H3WO-17', tokens: ['随着', '天气变冷', '公园里的', '银杏叶', '渐渐变黄了'], exp: 'Cấu trúc 随着….' },
  { id: 'H3WO-18', tokens: ['小李', '一边整理笔记', '一边认真', '回忆老师', '讲过的重点'], exp: 'Song song 一边…一边….' },
  { id: 'H3WO-19', tokens: ['比起', '热闹的商场', '我更喜欢', '周末去', '安静的书店'], exp: 'So sánh lựa chọn: 比起 A，我更喜欢 B.' },
  { id: 'H3WO-20', tokens: ['尽管', '工作很忙', '王阿姨依然', '每周抽空', '去陪父母吃饭'], exp: 'Nhượng bộ 尽管…依然….' },
  { id: 'H3WO-21', tokens: ['这趟高铁', '比普通列车', '节省了', '将近一半的', '时间'], exp: 'So sánh chữ 比 với động từ 节省了.' },
  { id: 'H3WO-22', tokens: ['同学们', '把教室的', '桌椅摆放得', '整整齐齐'], exp: 'Câu chữ 把 kết hợp bổ ngữ trạng thái 得.' },
  { id: 'H3WO-23', tokens: ['既然', '已经答应了', '别人的请求', '就应该', '尽力做到'], exp: 'Suy luận 既然…就….' },
  { id: 'H3WO-24', tokens: ['那场', '精彩的演出', '给观众们', '留下了', '难忘的回忆'], exp: 'Cấu trúc 给…留下了….' },
  { id: 'H3WO-25', tokens: ['老师', '耐心地帮我', '指出了', '这篇作文里的', '语法错误'], exp: 'Trạng ngữ 耐心地 + 帮我 + 指出了.' },
]);

// Curated HSK 3 Pure-Chinese Writing Part 2 contextual fill bank (ZERO Pinyin, ZERO Vietnamese!)
const HSK3_WRITE_FILL_BANK = Object.freeze([
  { id: 'H3WF-01', sentence: '经过半年的刻苦练习，他的汉语口语比以前（   ）多了。', answer: '流利', exp: 'Điền “流利” (trôi chảy) bổ nghĩa cho khẩu ngữ tiếng Trung.' },
  { id: 'H3WF-02', sentence: '出门旅游之前，一定要提前把护照和车票（   ）好。', answer: '准备', exp: 'Điền “准备” (chuẩn bị kỹ hộ chiếu và vé xe).' },
  { id: 'H3WF-03', sentence: '这家位于老街的茶馆不仅茶香浓郁，而且环境格外（   ）。', answer: '安静', exp: 'Điền “安静” (yên tĩnh) miêu tả không gian quán trà.' },
  { id: 'H3WF-04', sentence: '遇到不懂的语法问题时，应当及时向老师（   ），不要拖延。', answer: '请教', exp: 'Điền “请教” (thỉnh giáo/hỏi han thầy cô).' },
  { id: 'H3WF-05', sentence: '因为路上突然下起暴雨，原本下午两点的比赛被迫（   ）到明天。', answer: '推迟', exp: 'Điền “推迟” (hoãn lại sang ngày mai).' },
  { id: 'H3WF-06', sentence: '只要你坚持每天锻炼半小时，身体就会变得越来越（   ）。', answer: '健康', exp: 'Điền “健康” (khỏe mạnh).' },
  { id: 'H3WF-07', sentence: '虽然这次演讲她稍微有些紧张，但整体表现依然非常（   ）。', answer: '出色', exp: 'Điền “出色” (xuất sắc).' },
  { id: 'H3WF-08', sentence: '这份合作方案经过团队反复讨论，最终获得了客户的（   ）。', answer: '认可', exp: 'Điền “认可” (sự công nhận của khách hàng).' },
  { id: 'H3WF-09', sentence: '请把重要文件妥善放进文件夹里，以免不小心（   ）。', answer: '丢失', exp: 'Điền “丢失” (thất lạc/đánh mất).' },
  { id: 'H3WF-10', sentence: '在公共图书馆看书时，大家应该自觉把手机调成（   ）。', answer: '静音', exp: 'Điền “静音” (chế độ im lặng).' },
  { id: 'H3WF-11', sentence: '妈妈做的家常菜虽然简单，但每一口都让人觉得格外（   ）。', answer: '温暖', exp: 'Điền “温暖” (ấm áp).' },
  { id: 'H3WF-12', sentence: '参加面试时，除了穿戴整洁，说话清晰有条理也十分（   ）。', answer: '重要', exp: 'Điền “重要” (quan trọng).' },
  { id: 'H3WF-13', sentence: '那场精彩的音乐会给所有到场观众留下了非常（   ）的印象。', answer: '深刻', exp: 'Điền “深刻” (sâu sắc).' },
  { id: 'H3WF-14', sentence: '换季时早晚温差较大，老人和孩子要及时增添衣物（   ）感冒。', answer: '预防', exp: 'Điền “预防” (phòng ngừa cảm cúm).' },
  { id: 'H3WF-15', sentence: '比起一味抱怨困难，冷静分析原因并寻找对策显然更加（   ）。', answer: '有效', exp: 'Điền “有效” (hiệu quả).' },
  { id: 'H3WF-16', sentence: '多亏热心邻居帮忙联系物业，我家漏水的问题才得以顺利（   ）。', answer: '解决', exp: 'Điền “解决” (giải quyết thuận lợi).' },
  { id: 'H3WF-17', sentence: '毕业后无论各奔东西多远，我们都约好每年春节聚会（   ）。', answer: '见面', exp: 'Điền “见面” (gặp mặt).' },
  { id: 'H3WF-18', sentence: '这本历史小说语言生动通俗，读者翻开后常常爱不释手、越看越（   ）。', answer: '着迷', exp: 'Điền “着迷” (say mê).' },
  { id: 'H3WF-19', sentence: '新开通的地铁线路大大（   ）了城郊居民每天上班的通勤时间。', answer: '缩短', exp: 'Điền “缩短” (rút ngắn thời gian đi làm).' },
  { id: 'H3WF-20', sentence: '面对陌生环境时保持好奇与乐观，能帮我们更快（   ）新生活。', answer: '适应', exp: 'Điền “适应” (thích nghi cuộc sống mới).' },
  { id: 'H3WF-21', sentence: '为了节约纸张保护森林，办公室今年开始全面推行无纸化（   ）。', answer: '办公', exp: 'Điền “办公” (văn phòng không giấy tờ).' },
  { id: 'H3WF-22', sentence: '他在台上沉着冷静地回答了评委提出的每一个问题，赢得了热烈（   ）。', answer: '掌声', exp: 'Điền “掌声” (tràng pháo tay).' },
  { id: 'H3WF-23', sentence: '购物前先列好必需品清单，可以有效避免在打折季（   ）消费。', answer: '冲动', exp: 'Điền “冲动” (tiêu dùng bốc đồng).' },
  { id: 'H3WF-24', sentence: '爷爷每天清晨都去公园打太极拳，七十多岁了精神依然十分（   ）。', answer: '饱满', exp: 'Điền “饱满” (tràn đầy tinh thần).' },
  { id: 'H3WF-25', sentence: '和朋友产生分歧时，心平气和地坦诚沟通往往能很快（   ）误会。', answer: '消除', exp: 'Điền “消除” (xóa bỏ hiểu lầm).' },
]);

const HSK4_WORD_ORDER_BANK = Object.freeze([
  { id: 'H4WO-01', tokens: ['无论', '市场环境', '如何变化', '企业都必须', '坚守产品品质'], exp: 'Cấu trúc 无论…都….' },
  { id: 'H4WO-02', tokens: ['随着', '数字阅读的普及', '传统纸质书店', '也在积极探索', '转型之路'], exp: 'Cụm giới từ 随着… mở đầu câu.' },
  { id: 'H4WO-03', tokens: ['她', '凭借扎实的', '专业功底', '顺利通过了', '这家公司的终面'], exp: 'Giới từ 凭借 đặt trước động từ chính.' },
  { id: 'H4WO-04', tokens: ['这项', '新推出的政策', '极大缓解了', '年轻人的', '住房压力'], exp: 'Chủ ngữ + 极大缓解了 + Tân ngữ.' },
  { id: 'H4WO-05', tokens: ['与其', '抱怨机会太少', '不如静下心来', '不断提升', '自身能力'], exp: 'Cấu trúc 与其…不如….' },
  { id: 'H4WO-06', tokens: ['尽管', '筹备过程中', '困难重重', '活动最终还是', '取得了圆满成功'], exp: 'Nhượng bộ 尽管…还是….' },
  { id: 'H4WO-07', tokens: ['养成', '定期复盘的习惯', '有助于我们', '避免重复犯', '同样的错误'], exp: 'Cụm động từ làm chủ ngữ + 有助于….' },
  { id: 'H4WO-08', tokens: ['他', '把多年来', '收集的邮票', '按照年代顺序', '整齐地分类保存'], exp: 'Câu chữ 把 + Phương thức + Trạng ngữ + Động từ.' },
  { id: 'H4WO-09', tokens: ['只有', '充分尊重', '消费者权益', '品牌才能赢得', '长久的社会信赖'], exp: 'Điều kiện cần 只有…才能….' },
  { id: 'H4WO-10', tokens: ['那座', '始建于明代的古桥', '已被列为', '省级重点', '文物保护单位'], exp: 'Câu bị động văn viết 已被列为.' },
  { id: 'H4WO-11', tokens: ['在', '全班同学的', '共同努力下', '这次公益义卖', '筹集到了不少善款'], exp: 'Cấu trúc bối cảnh 在…的努力下.' },
  { id: 'H4WO-12', tokens: ['这份', '详细的调研报告', '客观指出了', '当前物流环节中', '存在的漏洞'], exp: 'Chủ ngữ + 客观指出了 + Tân ngữ dài.' },
  { id: 'H4WO-13', tokens: ['即使', '工作日程', '再紧张', '也不要忽略', '与家人的日常沟通'], exp: 'Giả thiết nhượng bộ 即使…也….' },
  { id: 'H4WO-14', tokens: ['良好的', '第一印象', '往往源于', '得体的谈吐与', '真诚的礼貌细节'], exp: 'Động từ văn viết 源于.' },
  { id: 'H4WO-15', tokens: ['由于', '航班受大雾影响', '临时延误', '会议不得不推迟到', '明天上午举行'], exp: 'Nhân quả 由于… + 不得不….' },
  { id: 'H4WO-16', tokens: ['学习一门外语', '不仅能拓宽', '职业发展空间', '更能让人体会', '多元文化魅力'], exp: 'Tăng tiến 不仅…更能….' },
  { id: 'H4WO-17', tokens: ['针对', '居民反映的', '夜间噪音问题', '社区居委会迅速', '制定了整改措施'], exp: 'Giới từ 针对 mở đầu câu.' },
  { id: 'H4WO-18', tokens: ['越来越多的人', '开始选择', '骑自行车或坐地铁', '等低碳方式', '日常通勤'], exp: 'Xu hướng 越来越多的人 + 开始选择….' },
  { id: 'H4WO-19', tokens: ['这次', '跨界艺术展览', '将传统水墨画与', '现代数字光影', '巧妙地融合在了一起'], exp: 'Giới từ 将 + A 与 B + 融合在了一起.' },
  { id: 'H4WO-20', tokens: ['父母的', '耐心倾听', '比一味严格说教', '更容易打开', '青少年的心扉'], exp: 'So sánh chữ 比.' },
  { id: 'H4WO-21', tokens: ['为了', '保护湿地生态', '当地政府决定', '暂停河岸周边的', '商业开发项目'], exp: 'Mục đích 为了… + 决定暂停….' },
  { id: 'H4WO-22', tokens: ['他', '之所以主动', '放弃高薪职位', '是因为想回乡', '陪伴年迈的父母'], exp: 'Cấu trúc 之所以…是因为….' },
  { id: 'H4WO-23', tokens: ['经过', '长达半年的', '反复测试', '这款节能家电', '终于达到了国家标准'], exp: '经过… + 终于达到了….' },
  { id: 'H4WO-24', tokens: ['合理分配', '工作与休息时间', '既能提高办事效率', '又有助于保持', '身心健康'], exp: 'Song song 既能…又有助于….' },
  { id: 'H4WO-25', tokens: ['据气象部门', '最新预报显示', '本周末北方大部分地区', '将迎来一次', '明显降温过程'], exp: 'Cấu trúc báo chí 据…显示.' },
  { id: 'H4WO-26', tokens: ['面对', '突如其来的挑战', '唯有冷静分析局势', '才能找到', '切实可行的对策'], exp: '面对… + 唯有…才能….' },
  { id: 'H4WO-27', tokens: ['这家', '百年老茶馆', '至今仍然保留着', '清晨手工炒茶的', '传统技艺'], exp: 'Phó từ 至今仍然 + 保留着….' },
  { id: 'H4WO-28', tokens: ['志愿者们', '利用周末时间', '免费为社区老人', '讲解智能手机的', '防诈骗知识'], exp: '利用… + 免费为… + 讲解….' },
  { id: 'H4WO-29', tokens: ['除了', '价格因素之外', '售后服务质量', '也是顾客做决定时的', '重要参考指标'], exp: '除了…之外，…也是….' },
  { id: 'H4WO-30', tokens: ['这场', '深入浅出的科普讲座', '激发了许多中学生', '探索宇宙奥秘的', '浓厚兴趣'], exp: 'Cấu trúc 激发了…的浓厚兴趣.' },
  { id: 'H4WO-31', tokens: ['在团队协作中', '及时坦诚地沟通', '能够有效消除', '彼此之间的', '误解与隔阂'], exp: '在…中 + 能够有效消除….' },
  { id: 'H4WO-32', tokens: ['这座', '新建的城市图书馆', '以其宽敞明亮的', '阅读空间', '吸引了大批市民'], exp: 'Giới từ 以 + 吸引了大批市民.' },
  { id: 'H4WO-33', tokens: ['与其说', '他运气特别好', '不如说他平时', '做好了充分的', '准备与积累'], exp: 'Cấu trúc 与其说 A 不如说 B.' },
  { id: 'H4WO-34', tokens: ['长期熬夜', '不仅会影响', '次日的工作专注力', '还会对心血管健康', '造成潜在危害'], exp: '不仅会…还会对…造成危害.' },
  { id: 'H4WO-35', tokens: ['通过', '实地走访农户', '科研人员掌握了', '当地土壤改良的', '第一手资料'], exp: '通过… + 掌握了 + 第一手资料.' },
  { id: 'H4WO-36', tokens: ['那位', '经验丰富的老工匠', '毫无保留地把', '毕生绝活传授给了', '年轻徒弟们'], exp: '毫无保留地 + 把…传授给了….' },
  { id: 'H4WO-37', tokens: ['虽然', '两地相隔千里', '但便捷的高铁网络', '让周末往返探亲', '成为了日常现实'], exp: '虽然…但… + 让…成为现实.' },
  { id: 'H4WO-38', tokens: ['每逢', '传统中秋佳节', '一家人围坐赏月', '品茶吃月饼', '显得格外温馨'], exp: '每逢… + 显得格外温馨.' },
  { id: 'H4WO-39', tokens: ['只有', '坚持理性消费', '才不会在促销季里', '买回一堆闲置的', '无用商品'], exp: '只有…才不会….' },
  { id: 'H4WO-40', tokens: ['这部', '取材于真实经历的电影', '用克制温暖的镜头', '打动了无数观众的', '内心深处'], exp: '用…镜头 + 打动了…内心深处.' },
  { id: 'H4WO-41', tokens: ['学校', '决定自本学期起', '每周增设两节', '户外自然观察', '实践课程'], exp: '自本学期起 + 每周增设….' },
  { id: 'H4WO-42', tokens: ['无论', '事业取得多大成就', '都应当保持谦逊', '真诚对待身边的', '每一位伙伴'], exp: '无论…都应当….' },
  { id: 'H4WO-43', tokens: ['相比于', '追求一时的高分', '培养终身阅读习惯', '对孩子的长远成长', '更具深远意义'], exp: '相比于 A，B 对…更具深远意义.' },
  { id: 'H4WO-44', tokens: ['博物馆', '通过高清数字复原', '让沉睡千年的', '敦煌壁画在屏幕上', '重新焕发光彩'], exp: '通过… + 让…重新焕发光彩.' },
  { id: 'H4WO-45', tokens: ['面对', '客户的合理质疑', '客服团队迅速核实', '并给出了诚恳透明的', '解决方案'], exp: '面对… + 迅速核实并给出了….' },
  { id: 'H4WO-46', tokens: ['只要', '各部门密切配合', '这个复杂的研发项目', '一定能够如期', '顺利交付'], exp: '只要…一定能够如期顺利交付.' },
  { id: 'H4WO-47', tokens: ['近年来', '越来越多的青年设计师', '从古老非遗技艺中', '汲取灵感打造出', '时尚国潮好物'], exp: '从…中汲取灵感.' },
  { id: 'H4WO-48', tokens: ['保持', '适度规律的有氧运动', '既能释放工作压力', '又能显著改善', '晚间的睡眠质量'], exp: '既能…又能显著改善….' },
  { id: 'H4WO-49', tokens: ['他在', '演讲结束之前', '用一段幽默的故事', '总结了整场报告的', '核心观点'], exp: '在演讲结束之前 + 用…总结了….' },
  { id: 'H4WO-50', tokens: ['既然', '大家已经就方案', '达成了基本共识', '我们明天一早就', '正式启动执行'], exp: '既然…就… + 就…达成共识.' },
  { id: 'H4WO-51', tokens: ['那条', '改造后的河滨绿道', '不仅景色宜人', '而且串联起了', '沿线多个居民社区'], exp: '不仅…而且串联起了….' },
  { id: 'H4WO-52', tokens: ['阅读', '不同领域的经典著作', '能够帮助我们', '跳出单一思维局限', '看清事物本质'], exp: '能够帮助我们 + 跳出局限 + 看清本质.' },
  { id: 'H4WO-53', tokens: ['由于', '前期准备工作', '做得非常充分', '整场国际学术论坛', '进行得井然有序'], exp: '由于… + 进行得井然有序.' },
  { id: 'H4WO-54', tokens: ['比起', '盲目跟风创业', '先在行业一线', '踏实积累实战经验', '显然更加稳妥'], exp: '比起 A，B 显然更加稳妥.' },
  { id: 'H4WO-55', tokens: ['这支', '年轻的志愿救援队', '冒着倾盆大雨', '连夜将急需物资', '送到了受灾村镇'], exp: '冒着… + 连夜将…送到了….' },
  { id: 'H4WO-56', tokens: ['学会', '合理拒绝超出能力', '范围的额外请求', '其实是职场成熟的', '重要标志之一'], exp: '学会… + 其实是…的重要标志之一.' },
  { id: 'H4WO-57', tokens: ['随着', '新能源汽车电池技术', '不断突破升级', '长途自驾出行的', '续航焦虑大幅减轻'], exp: '随着… + 续航焦虑大幅减轻.' },
  { id: 'H4WO-58', tokens: ['真正', '持久的深厚友谊', '经得起岁月考验', '不会因距离遥远而', '轻易变淡'], exp: '经得起…考验 + 不会因…而….' },
  { id: 'H4WO-59', tokens: ['医生提醒', '换季气温波动较大', '老人与儿童应当', '及时增添衣物预防', '呼吸道感冒'], exp: '医生提醒 + Mệnh đề lời khuyên.' },
  { id: 'H4WO-60', tokens: ['为了', '让传统文化走进校园', '当地非遗传承人', '定期受邀前来开设', '手工剪纸体验课'], exp: '为了… + 受邀前来开设….' },
]);

function buildContextClozeSentence(entry, level, variantIdx) {
  const mw = entry.mw ? entry.mw.split(/[,，/]/)[0].trim() : '个';
  const fam = entry.fam;
  if (level <= 2) {
    if (fam === 'n') {
      const frames = [
        `桌子上有一${mw}新的（   ），这是老师刚刚给我们的。`,
        `昨天我去商店买了一${mw}（   ），用起来非常方便。`,
        `请问，你看见我的那${mw}（   ）了吗？我到处都找不到。`,
        `妈妈说这${mw}（   ）很不错，打算周末再买一${mw}送给朋友。`,
      ];
      return frames[variantIdx % frames.length];
    }
    if (fam === 'v') {
      const frames = [
        `每天放学以后，我都会认真（   ），从不偷懒。`,
        `请问这件事应该怎么（   ）？你能教教我吗？`,
        `今天下午有空，我们一起去（   ）吧，顺便放松一下。`,
        `他已经学会（   ）了，所以现在做事比以前快得多。`,
      ];
      return frames[variantIdx % frames.length];
    }
    if (fam === 'a') {
      const frames = [
        `大家看了以后都觉得非常（   ），连声夸赞个不停。`,
        `今天的天气比昨天（   ）多了，出门散步真舒服。`,
        `虽然时间很紧，但这个办法看起来特别（   ），值得一试。`,
        `同学们一致认为这次活动安排得十分（   ）。`,
      ];
      return frames[variantIdx % frames.length];
    }
    const frames = [
      `请根据拼音在括号里写出正确的汉字：（   ）。`,
      `听完老师的朗读后，请写出括号里的词语：（   ）。`,
    ];
    return frames[variantIdx % frames.length];
  }
  const frames = [
    `在这次专题讨论会上，大家重点围绕“（   ）”提出了多项切实可行的建议。`,
    `经过多方仔细比较，团队最终选定了与这一（   ）最匹配的落地方案。`,
    `面对突如其来的变化，团队成员没有慌乱，而是迅速商量对策加以（   ）。`,
    `尽管外部条件十分有限，但这份设计稿的整体思路依然显得格外（   ）。`,
  ];
  return frames[variantIdx % frames.length];
}

// =============================================================================
// 6. COMPACT LISTENING & READING CORPUS HYDRATORS (100% PURE CHINESE)
// =============================================================================

const PART_TITLES_CN = Object.freeze({
  1: '第一部分',
  2: '第二部分',
  3: '第三部分',
  4: '第四部分',
});

function hydrateTurns(rawTurns, strPool, hasPinyin) {
  return (rawTurns || []).map((t) => {
    if (Array.isArray(t)) {
      const obj = {
        speaker: String(t[0] || 'N'),
        text: derefStr(strPool, t[1]),
      };
      if (hasPinyin && t[2] !== undefined) {
        obj.py = derefStr(strPool, t[2]);
      }
      return obj;
    }
    const obj = {
      speaker: String(t.speaker || 'N'),
      text: derefStr(strPool, t.text),
    };
    if (hasPinyin && t.py) {
      obj.py = derefStr(strPool, t.py);
    }
    return obj;
  });
}

function hydrateListeningTfItem(spec, examNo, qNum, part, partInstCn, rawItem, slotTag, strPool) {
  const hasPy = spec.has_pinyin;
  const turns = hydrateTurns(rawItem.t, strPool, hasPy);
  const qCn = derefStr(strPool, rawItem.q);
  const isTrue = Number(rawItem.a) === 1;
  const answer = isTrue ? '对' : '错';
  const answerIdx = isTrue ? 0 : 1;

  const qObj = {
    id: `hsk${spec.level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
    num: qNum,
    section: 'listening',
    part,
    part_title_cn: PART_TITLES_CN[part] || '第一部分',
    part_instruction_cn: partInstCn,
    type: 'listening_tf',
    source_key: slotTag,
    read_times: spec.listening_read_times,
    speed: spec.listening_speed,
    pause_seconds: spec.pause_seconds,
    transcript_turns: turns,
    transcript_text: turns.map((t) => t.text).join('\n'),
    question_cn: qCn,
    prompt: qCn,
    options: ['对', '错'],
    answer,
    answer_index: answerIdx,
    answer_label: answerIdx === 0 ? 'A' : 'B',
    explanation_vi: derefStr(strPool, rawItem.e),
  };

  if (hasPy) {
    const qPy = derefStr(strPool, rawItem.qp);
    qObj.question_py = qPy;
    qObj.prompt_py = qPy;
    qObj.pinyin = qPy;
    qObj.options_py = ['duì', 'cuò'];
  }
  return qObj;
}

function hydrateListeningMcItem(spec, examNo, qNum, part, partInstCn, rawItem, slotTag, strPool, qRng) {
  const hasPy = spec.has_pinyin;
  const turns = hydrateTurns(rawItem.t, strPool, hasPy);
  const qCn = derefStr(strPool, rawItem.q);
  const qPy = hasPy ? derefStr(strPool, rawItem.qp) : '';

  // Append Narrator reading the question cleanly as the final audio turn
  const nTurn = { speaker: 'N', text: qCn };
  if (hasPy && qPy) nTurn.py = qPy;
  turns.push(nTurn);

  const rawOpts = (rawItem.o || []).map((v) => derefStr(strPool, v));
  const rawOptsPy = hasPy ? (rawItem.op || []).map((v) => derefStr(strPool, v)) : null;
  const mcq = buildMcqOptionsWithPy(rawOpts, rawOptsPy, Number(rawItem.a) || 0, qRng, hasPy);

  const qObj = {
    id: `hsk${spec.level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
    num: qNum,
    section: 'listening',
    part,
    part_title_cn: PART_TITLES_CN[part] || '第二部分',
    part_instruction_cn: partInstCn,
    type: 'listening_mc',
    source_key: slotTag,
    read_times: spec.listening_read_times,
    speed: spec.listening_speed,
    pause_seconds: spec.pause_seconds,
    transcript_turns: turns,
    transcript_text: turns.map((t) => t.text).join('\n'),
    question_cn: qCn,
    prompt: qCn,
    ...mcq,
    explanation_vi: derefStr(strPool, rawItem.e),
  };

  if (hasPy) {
    qObj.question_py = qPy;
    qObj.prompt_py = qPy;
    qObj.pinyin = qPy;
  }
  return qObj;
}

function hydrateListeningMultiSet(spec, examNo, startQNum, part, partInstCn, rawSet, setTag, strPool) {
  const baseTurns = hydrateTurns(rawSet.t, strPool, false);
  const qs = Array.isArray(rawSet.qs) ? rawSet.qs : [];
  const built = [];
  let qNum = startQNum;

  for (let qi = 0; qi < qs.length; qi++) {
    qNum += 1;
    const sub = qs[qi];
    const qCn = derefStr(strPool, sub.q);
    const rawOpts = (sub.o || []).map((v) => derefStr(strPool, v));
    const qRng = createMulberry32(fnv1a32(`L${spec.level}_E${examNo}_${setTag}_Q${qi}`));
    const mcq = buildMcqOptionsWithPy(rawOpts, null, Number(sub.a) || 0, qRng, false);

    // First question in multi-Q group carries full audio turns + question; subsequent Qs carry the shared turns + their own question
    const turnsWithQ = baseTurns.map((t) => ({ ...t }));
    turnsWithQ.push({ speaker: 'N', text: qCn });

    built.push({
      id: `hsk${spec.level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'listening',
      part,
      part_title_cn: PART_TITLES_CN[part] || '第二部分',
      part_instruction_cn: partInstCn,
      type: 'listening_mc',
      source_key: `${setTag}:q${qi + 1}`,
      group_id: setTag,
      question_in_group: qi + 1,
      group_size: qs.length,
      read_times: spec.listening_read_times,
      speed: spec.listening_speed,
      pause_seconds: spec.pause_seconds,
      transcript_turns: turnsWithQ,
      transcript_text: turnsWithQ.map((t) => t.text).join('\n'),
      question_cn: qCn,
      prompt: qCn,
      ...mcq,
      explanation_vi: derefStr(strPool, sub.e),
    });
  }
  return built;
}

function hydrateReadingItem(spec, examNo, qNum, part, partInstCn, qType, rawItem, slotTag, strPool, qRng) {
  const hasPy = spec.has_pinyin;
  const promptCn = derefStr(strPool, rawItem.q);
  const passageCn = rawItem.p !== undefined ? derefStr(strPool, rawItem.p) : '';
  const rawOpts = (rawItem.o || []).map((v) => derefStr(strPool, v));
  const rawOptsPy = hasPy ? (rawItem.op || []).map((v) => derefStr(strPool, v)) : null;
  const mcq = buildMcqOptionsWithPy(rawOpts, rawOptsPy, Number(rawItem.a) || 0, qRng, hasPy);

  const qObj = {
    id: `hsk${spec.level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
    num: qNum,
    section: 'reading',
    part,
    part_title_cn: PART_TITLES_CN[part] || '第一部分',
    part_instruction_cn: partInstCn,
    type: qType,
    source_key: slotTag,
    passage_title: '',
    passage_title_cn: '',
    prompt: promptCn,
    ...mcq,
    explanation_vi: derefStr(strPool, rawItem.e),
  };

  if (passageCn) {
    qObj.passage = passageCn;
    qObj.passage_text = passageCn;
    if (hasPy && rawItem.pp !== undefined) {
      qObj.passage_py = derefStr(strPool, rawItem.pp);
    }
  }
  if (hasPy) {
    const prPy = derefStr(strPool, rawItem.qp);
    qObj.prompt_py = prPy;
    qObj.pinyin = prPy;
  }
  return qObj;
}

// =============================================================================
// 7. LEVEL 1..6 FULL 3-SKILL EXAM BUILDERS (TD(k, q) >= 85% PAIRWISE DIFF)
// =============================================================================

function buildListeningSectionForLevel(level, examNo, listenBundle) {
  const spec = HSK3_EXAM_SPECS[level];
  const examIdx = examNo - 1;
  const strPool = Array.isArray(listenBundle && listenBundle.s) ? listenBundle.s : [];
  const lvNode = listenBundle && listenBundle.levels ? listenBundle.levels[String(level)] : null;
  if (!lvNode || !lvNode.listening) {
    throw new Error(`Listening corpus missing level ${level} data.`);
  }
  const L = lvNode.listening;
  const q11 = 11;
  const qs = [];
  let qNum = 0;

  if (level === 1) {
    // 20 Qs: P1 5 TF (slopes 0..4), P2 5 Sit (slopes 5..9), P3 5 Dlg2 (slopes 0..4), P4 5 DlgQA (slopes 5..9)
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p1_tf.length;
      qs.push(hydrateListeningTfItem(spec, examNo, qNum, 1, '判断对错', L.p1_tf[idx], `H1L1:${idx}`, strPool));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 5, q11)) % L.p2_sit.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_L2_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 2, '根据听到的句子选择正确答案', L.p2_sit[idx], `H1L2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p3_dlg2.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_L3_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 3, '根据听到的对话选择正确答案', L.p3_dlg2[idx], `H1L3:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 5, q11)) % L.p4_dlgqa.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_L4_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 4, '根据听到的对话选择正确答案', L.p4_dlgqa[idx], `H1L4:${idx}`, strPool, qRng));
    }
  } else if (level === 2) {
    // 25 Qs: P1 10 TF, P2 5 Dlg2, P3 5 DlgQA, P4 5 Dlg4
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p1_tf.length;
      qs.push(hydrateListeningTfItem(spec, examNo, qNum, 1, '判断对错', L.p1_tf[idx], `H2L1:${idx}`, strPool));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p2_dlg2.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_L2_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 2, '根据听到的对话选择正确答案', L.p2_dlg2[idx], `H2L2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 5, q11)) % L.p3_dlgqa.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_L3_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 3, '根据听到的对话选择正确答案', L.p3_dlgqa[idx], `H2L3:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 1, q11)) % L.p4_dlg4.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_L4_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 4, '根据听到的对话选择正确答案', L.p4_dlg4[idx], `H2L4:${idx}`, strPool, qRng));
    }
  } else if (level === 3) {
    // 30 Qs: P1 10 TF, P2 10 Dlg2, P3 10 Dlg4
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p1_tf.length;
      qs.push(hydrateListeningTfItem(spec, examNo, qNum, 1, '判断对错', L.p1_tf[idx], `H3L1:${idx}`, strPool));
    }
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 1) % q11, q11)) % L.p2_dlg2.length;
      const qRng = createMulberry32(fnv1a32(`H3_E${examNo}_L2_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 2, '根据听到的对话选择正确答案', L.p2_dlg2[idx], `H3L2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 2) % q11, q11)) % L.p3_dlg4.length;
      const qRng = createMulberry32(fnv1a32(`H3_E${examNo}_L3_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 3, '根据听到的对话选择正确答案', L.p3_dlg4[idx], `H3L3:${idx}`, strPool, qRng));
    }
  } else if (level === 4) {
    // 35 Qs: P1 10 TF, P2 15 Dlg2, P3 10 Long
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p1_tf.length;
      qs.push(hydrateListeningTfItem(spec, examNo, qNum, 1, '判断对错', L.p1_tf[idx], `H4L1:${idx}`, strPool));
    }
    for (let g = 0; g < 15; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g % q11, q11)) % L.p2_dlg2.length;
      const qRng = createMulberry32(fnv1a32(`H4_E${examNo}_L2_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 2, '根据听到的对话选择正确答案', L.p2_dlg2[idx], `H4L2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 1) % q11, q11)) % L.p3_long.length;
      const qRng = createMulberry32(fnv1a32(`H4_E${examNo}_L3_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 3, '根据听到的对话或短文选择正确答案', L.p3_long[idx], `H4L3:${idx}`, strPool, qRng));
    }
  } else if (level === 5) {
    // 40 Qs: P1 20 Short Dlg (slopes 0..10 + 0..8), P2 10 Multi-Q sets × 2 Qs = 20 Qs (slopes 0..9)
    for (let g = 0; g < 20; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g % q11, q11)) % L.p1_short.length;
      const qRng = createMulberry32(fnv1a32(`H5_E${examNo}_L1_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 1, '根据听到的对话选择正确答案', L.p1_short[idx], `H5L1:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 10; g++) {
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p2_multi.length;
      const subQs = hydrateListeningMultiSet(spec, examNo, qNum, 2, '根据听到的长对话或短文选择正确答案', L.p2_multi[idx], `H5L2:${idx}`, strPool);
      for (const sq of subQs) qs.push(sq);
      qNum += subQs.length;
    }
  } else {
    // HSK 6: 45 Qs with strictly disjoint slope partitions over F_11:
    //   P1 15 Mono:      slopes 8, 9, 10 (5 items/slope -> max 5/45)
    //   P2 3 Interviews: slopes 0, 1, 2  (1 interview=5 Qs/slope -> max 5/45)
    //   P3 5 Lectures:   slopes 3..7     (1 lecture=3 Qs/slope -> max 3/45)
    // Guaranteed min pairwise diff across ALL 4,950 pairs = 40/45 = 88.9%!
    for (let g = 0; g < 15; g++) {
      qNum += 1;
      const slope = 8 + (g % 3);
      const idx = (g * q11 + tdSlot(examIdx, slope, q11)) % L.p1_mono.length;
      const qRng = createMulberry32(fnv1a32(`H6_E${examNo}_L1_${idx}`));
      qs.push(hydrateListeningMcItem(spec, examNo, qNum, 1, '根据听到的短文选择与内容相符的一项', L.p1_mono[idx], `H6L1:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 3; g++) {
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % L.p2_interview.length;
      const subQs = hydrateListeningMultiSet(spec, examNo, qNum, 2, '根据听到的访谈选择正确答案', L.p2_interview[idx], `H6L2:${idx}`, strPool);
      for (const sq of subQs) qs.push(sq);
      qNum += subQs.length;
    }
    for (let g = 0; g < 5; g++) {
      const idx = (g * q11 + tdSlot(examIdx, g + 3, q11)) % L.p3_lecture.length;
      const subQs = hydrateListeningMultiSet(spec, examNo, qNum, 3, '根据听到的讲座或短文选择正确答案', L.p3_lecture[idx], `H6L3:${idx}`, strPool);
      for (const sq of subQs) qs.push(sq);
      qNum += subQs.length;
    }
  }

  return qs;
}


function buildHsk1To3Exam(level, examNo, listenBundle) {
  const spec = HSK3_EXAM_SPECS[level];
  const examIdx = examNo - 1;
  const hasPy = spec.has_pinyin;
  const pool = getNormalizedPool(level);
  const strPool = Array.isArray(listenBundle && listenBundle.s) ? listenBundle.s : [];
  const lvNode = listenBundle && listenBundle.levels ? listenBundle.levels[String(level)] : null;
  if (!lvNode || !lvNode.reading) {
    throw new Error(`Listening/Reading bundle missing level ${level} reading bank.`);
  }
  const R = lvNode.reading;
  const q11 = 11;

  // --- SECTION 1: LISTENING ---
  const questions = buildListeningSectionForLevel(level, examNo, listenBundle);
  let qNum = questions.length;

  // --- SECTION 2: PURE-CHINESE READING ---
  if (level === 1) {
    // 20 Qs: P1 5 resp, P2 5 cloze, P3 5 dlg, P4 5 short
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % R.p1_resp.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_R1_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 1, '根据句子选择正确的回答', 'response_match', R.p1_resp[idx], `H1R1:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 5, q11)) % R.p2_cloze.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_R2_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 2, '选词填空', 'cloze_word', R.p2_cloze[idx], `H1R2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % R.p3_dlg.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_R3_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 3, '根据对话选择正确答案', 'mini_dialogue', R.p3_dlg[idx], `H1R3:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 5; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g + 5, q11)) % R.p4_short.length;
      const qRng = createMulberry32(fnv1a32(`H1_E${examNo}_R4_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 4, '根据短文选择正确答案', 'short_reading', R.p4_short[idx], `H1R4:${idx}`, strPool, qRng));
    }
  } else if (level === 2) {
    // 25 Qs: P1 8 resp, P2 9 cloze, P3 8 short
    for (let g = 0; g < 8; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % R.p1_resp.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_R1_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 1, '根据句子选择正确的回答', 'response_match', R.p1_resp[idx], `H2R1:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 9; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % R.p2_cloze.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_R2_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 2, '选词填空', 'cloze_word', R.p2_cloze[idx], `H2R2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 8; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 2) % q11, q11)) % R.p3_short.length;
      const qRng = createMulberry32(fnv1a32(`H2_E${examNo}_R3_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 3, '根据短文选择正确答案', 'short_reading', R.p3_short[idx], `H2R3:${idx}`, strPool, qRng));
    }
  } else {
    // HSK 3: 30 Qs (0 Pinyin): P1 10 match, P2 10 cloze, P3 10 short
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, g, q11)) % R.p1_match.length;
      const qRng = createMulberry32(fnv1a32(`H3_E${examNo}_R1_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 1, '根据句子选择匹配的回应', 'context_match', R.p1_match[idx], `H3R1:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 1) % q11, q11)) % R.p2_cloze.length;
      const qRng = createMulberry32(fnv1a32(`H3_E${examNo}_R2_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 2, '选词填空', 'cloze_word', R.p2_cloze[idx], `H3R2:${idx}`, strPool, qRng));
    }
    for (let g = 0; g < 10; g++) {
      qNum += 1;
      const idx = (g * q11 + tdSlot(examIdx, (g + 2) % q11, q11)) % R.p3_short.length;
      const qRng = createMulberry32(fnv1a32(`H3_E${examNo}_R3_${idx}`));
      questions.push(hydrateReadingItem(spec, examNo, qNum, 3, '根据短文选择正确答案', 'short_reading', R.p3_short[idx], `H3R3:${idx}`, strPool, qRng));
    }
  }

  // --- SECTION 3: PURE-CHINESE WRITING (10 Qs: 5 Word-Order + 5 Fill/Write) ---
  const woBank =
    level === 1 ? HSK1_WORD_ORDER_BANK : level === 2 ? HSK2_WORD_ORDER_BANK : HSK3_WORD_ORDER_BANK;
  const woStep = 7;
  for (let w = 0; w < 5; w++) {
    qNum += 1;
    const item = woBank[(examIdx * 5 + w * woStep) % woBank.length];
    const qRng = createMulberry32(fnv1a32(`L${level}_E${examNo}_WO${w}_${item.id}`));
    const shIdx = makeNonIdentityShuffle(item.tokens, qRng);
    const shuffled = shIdx.map((idx) => item.tokens[idx]);
    const answerCn = `${item.tokens.join('')}。`;

    const qObj = {
      id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_cn: '第一部分',
      part_instruction_cn: '连词成句',
      type: 'word_order',
      source_key: `H${level}WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      prompt: shuffled.join('   '),
      answer: answerCn,
      explanation_vi: `Đáp án chuẩn: ${answerCn} — ${item.exp}`,
    };
    if (hasPy && Array.isArray(item.py)) {
      const shPy = shIdx.map((idx) => item.py[idx]);
      qObj.tokens_py = shPy;
      qObj.prompt_py = shPy.join('   ');
      qObj.pinyin = shPy.join('   ');
    }
    questions.push(qObj);
  }

  if (level <= 2) {
    // HSK 1-2 Writing Part 2: 5 看拼音写汉字 (pure Chinese prompt + target Pinyin in structured fields)
    const fallbackPool = pool.length >= 5 ? pool : [];
    for (let w = 0; w < 5; w++) {
      qNum += 1;
      const entry = fallbackPool[(examIdx * 7 + w * 13) % fallbackPool.length];
      const sentence = buildContextClozeSentence(entry, level, w + examIdx + 3);
      questions.push({
        id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'writing',
        part: 2,
        part_title_cn: '第二部分',
        part_instruction_cn: '看拼音写汉字',
        type: level === 1 ? 'hanzi_write' : 'fill_hanzi_context',
        source_key: `H${level}W:${entry.w}`,
        target_hanzi: entry.w,
        pinyin: entry.py,
        target_pinyin: entry.py,
        target_pinyin_token: wrapPy(entry.py),
        char_count: entry.w.length,
        prompt: sentence,
        answer: entry.w,
        explanation_vi: `Chữ Hán đúng là “${entry.w}” (${entry.py}, Phồn thể: ${entry.tr}) — nghĩa: “${entry.vi}”.`,
      });
    }
  } else {
    // HSK 3 Writing Part 2: 5 Pure-Chinese contextual fill with 5-word bank (ZERO Pinyin, ZERO Vietnamese!)
    const picked = [];
    for (let w = 0; w < 5; w++) {
      picked.push(HSK3_WRITE_FILL_BANK[(examIdx * 5 + w * 3) % HSK3_WRITE_FILL_BANK.length]);
    }
    const bankRng = createMulberry32(fnv1a32(`L3_E${examNo}_WF_BANK`));
    const wordBank = deterministicShuffle(picked.map((x) => x.answer), bankRng);
    const bankStr = wordBank.join('、');

    for (let w = 0; w < 5; w++) {
      qNum += 1;
      const item = picked[w];
      questions.push({
        id: `hsk3_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'writing',
        part: 2,
        part_title_cn: '第二部分',
        part_instruction_cn: '根据语境选填词语',
        type: 'fill_hanzi_context',
        source_key: `H3WF:${item.id}`,
        target_hanzi: item.answer,
        char_count: item.answer.length,
        word_bank: wordBank.slice(),
        prompt: `${item.sentence}\n备选词语：${bankStr}`,
        answer: item.answer,
        explanation_vi: `${item.exp} Đáp án: ${item.answer}.`,
      });
    }
  }

  return assembleExamObject(spec, examNo, questions);
}

function buildHsk4Exam(examNo, corpus4, listenBundle) {
  const spec = HSK3_EXAM_SPECS[4];
  const examIdx = examNo - 1;
  const pool4 = getNormalizedPool(4);
  const orderItems = Array.isArray(corpus4 && corpus4.items) ? corpus4.items : [];
  const strPool = Array.isArray(listenBundle && listenBundle.s) ? listenBundle.s : [];
  const lvNode = listenBundle && listenBundle.levels ? listenBundle.levels['4'] : null;
  if (!lvNode || !lvNode.reading) {
    throw new Error('Listening/Reading bundle missing level 4 reading bank.');
  }
  const R = lvNode.reading;
  const q11 = 11;

  // --- SECTION 1: LISTENING (35 Qs, 0 Pinyin) ---
  const questions = buildListeningSectionForLevel(4, examNo, listenBundle);
  let qNum = questions.length;

  // --- SECTION 2: READING (40 Qs, 0 Pinyin, 0 Vietnamese) ---
  // Part 1: 15 Pure-Chinese Cloze questions (TD over F_11 on 165 items)
  for (let g = 0; g < 15; g++) {
    qNum += 1;
    const idx = (g * q11 + tdSlot(examIdx, g % q11, q11)) % R.p1_cloze.length;
    const qRng = createMulberry32(fnv1a32(`H4_E${examNo}_R1_${idx}`));
    questions.push(hydrateReadingItem(spec, examNo, qNum, 1, '选词填空', 'cloze_word', R.p1_cloze[idx], `H4R1:${idx}`, strPool, qRng));
  }

  // Part 2: 10 A-B-C Sentence Ordering items from hsk4_order_corpus.json using TD(10, 13)
  const qOrder = 13;
  for (let i = 0; i < 10; i++) {
    qNum += 1;
    const slot = tdSlot(examIdx, i, qOrder);
    const item = orderItems[(i * qOrder + slot) % orderItems.length];
    const qRng = createMulberry32(fnv1a32(`L4_E${examNo}_P2_${i}_${item.id}`));
    const distractorPerms = deterministicShuffle(
      PERMS_ABC.filter((p) => p !== item.answer),
      qRng
    ).slice(0, 3);
    const mcq = buildMcqOptions(item.answer, distractorPerms, qRng);
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'reading',
      part: 2,
      part_title_cn: '第二部分',
      part_instruction_cn: '排列顺序',
      type: 'order_abc',
      source_key: `H4O:${item.id}`,
      passage_title: '',
      passage_title_cn: '',
      sentences: { ...item.sentences },
      prompt: `A. ${item.sentences.A}\nB. ${item.sentences.B}\nC. ${item.sentences.C}`,
      ...mcq,
      explanation_vi: `Thứ tự chuẩn là ${item.answer}. ${item.explanation_vi}`,
    });
  }

  // Part 3: 15 Pure-Chinese Short Reading items (TD over F_11 on 165 items)
  for (let g = 0; g < 15; g++) {
    qNum += 1;
    const idx = (g * q11 + tdSlot(examIdx, (g + 1) % q11, q11)) % R.p3_short.length;
    const qRng = createMulberry32(fnv1a32(`H4_E${examNo}_R3_${idx}`));
    questions.push(hydrateReadingItem(spec, examNo, qNum, 3, '根据短文选择正确答案', 'short_reading', R.p3_short[idx], `H4R3:${idx}`, strPool, qRng));
  }

  // --- SECTION 3: WRITING (15 Qs, 0 Pinyin, 0 Vietnamese) ---
  // Part 1: 10 Word-Order sentences
  for (let w = 0; w < 10; w++) {
    qNum += 1;
    const item = HSK4_WORD_ORDER_BANK[(w * 6 + ((examIdx + w * 2) % 6)) % HSK4_WORD_ORDER_BANK.length];
    const qRng = createMulberry32(fnv1a32(`L4_E${examNo}_WO_${w}_${item.id}`));
    const shIdx = makeNonIdentityShuffle(item.tokens, qRng);
    const shuffled = shIdx.map((idx) => item.tokens[idx]);
    const answerCn = `${item.tokens.join('')}。`;
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_cn: '第一部分',
      part_instruction_cn: '连词成句',
      type: 'word_order',
      source_key: `H4WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      prompt: shuffled.join('   '),
      answer: answerCn,
      explanation_vi: `Đáp án chuẩn: ${answerCn} — ${item.exp}`,
    });
  }

  // Part 2: 5 Keyword Sentence writing tasks (100% pure Chinese, 0 Pinyin)
  const kwPool = pool4.filter((e) => e.w.length >= 2);
  const kwSource = kwPool.length >= 5 ? kwPool : pool4;
  for (let w = 0; w < 5; w++) {
    qNum += 1;
    const entry = kwSource[(examIdx * 5 + w * 7) % kwSource.length];
    const sampleSentence = buildContextClozeSentence(entry, 4, w + examIdx).replace('（   ）', entry.w);
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 2,
      part_title_cn: '第二部分',
      part_instruction_cn: '看词造句',
      type: 'keyword_sentence',
      source_key: `H4KW:${entry.w}`,
      required_keyword: entry.w,
      min_hanzi: 8,
      prompt: `请用所给词语写一个完整的句子（不少于8个汉字）：${entry.w}`,
      sample_answer: sampleSentence,
      explanation_vi: `Từ khóa “${entry.w}” (${entry.vi}). Câu tham khảo: ${sampleSentence}`,
    });
  }

  return assembleExamObject(spec, examNo, questions);
}

function buildHsk5Exam(examNo, corpus5, listenBundle) {
  const spec = HSK3_EXAM_SPECS[5];
  const examIdx = examNo - 1;

  const clozePool = Array.isArray(corpus5 && corpus5.cloze) ? corpus5.cloze : [];
  const gistPool = Array.isArray(corpus5 && corpus5.gist) ? corpus5.gist : [];
  const deepPool = Array.isArray(corpus5 && corpus5.deep_reading) ? corpus5.deep_reading : [];
  const write80Pool = Array.isArray(corpus5 && corpus5.writing_80) ? corpus5.writing_80 : [];
  const writeOrderPool = Array.isArray(corpus5 && corpus5.writing_order) ? corpus5.writing_order : [];

  // --- SECTION 1: LISTENING (40 Qs, 0 Pinyin) ---
  const questions = buildListeningSectionForLevel(5, examNo, listenBundle);
  let qNum = questions.length;

  const q11 = 11;

  // --- SECTION 2: READING (45 Qs, 0 Pinyin, 0 Vietnamese, NO passage_title) ---
  // Part 1: 15 Cloze questions (5 passages × 3 blanks, slopes 5..9)
  for (let g = 0; g < 5; g++) {
    const slot = tdSlot(examIdx, g + 5, q11);
    const passage = clozePool[(g * q11 + slot) % clozePool.length];
    const blanks = passage.blanks.slice(0, 3);
    for (const blank of blanks) {
      qNum += 1;
      const qRng = createMulberry32(fnv1a32(`L5_E${examNo}_C_${passage.id}_${blank.idx}`));
      const distractors = blank.options.filter((o) => o !== blank.answer);
      const mcq = buildMcqOptions(blank.answer, distractors, qRng);
      questions.push({
        id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 1,
        part_title_cn: '第一部分',
        part_instruction_cn: '选词填空',
        type: 'cloze_passage',
        source_key: `H5C:${passage.id}:${blank.idx}`,
        passage_id: passage.id,
        passage_title: '',
        passage_title_cn: '',
        passage: passage.text,
        passage_text: passage.text,
        blank_index: blank.idx,
        prompt: `请选择最恰当的词语填入第（${blank.idx}）空。`,
        ...mcq,
        explanation_vi: blank.explanation_vi,
      });
    }
  }

  // Part 2: 10 Gist Short-Reading questions (slopes 0..9 on 110 items)
  for (let g = 0; g < 10; g++) {
    qNum += 1;
    const slot = tdSlot(examIdx, g, q11);
    const item = gistPool[(g * q11 + slot) % gistPool.length];
    const qRng = createMulberry32(fnv1a32(`L5_E${examNo}_G_${item.id}`));
    const distractors = item.options.filter((o) => o !== item.answer);
    const mcq = buildMcqOptions(item.answer, distractors, qRng);
    questions.push({
      id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'reading',
      part: 2,
      part_title_cn: '第二部分',
      part_instruction_cn: '根据短文选择与内容一致的一项',
      type: 'gist_reading',
      source_key: `H5G:${item.id}`,
      passage_title: '',
      passage_title_cn: '',
      passage: item.passage,
      passage_text: item.passage,
      prompt: '根据上面这段话，可以知道：',
      ...mcq,
      explanation_vi: item.explanation_vi,
    });
  }

  // Part 3: 20 Deep Reading questions (5 passages × 4 Qs, slopes 0..4)
  for (let g = 0; g < 5; g++) {
    const slot = tdSlot(examIdx, g, q11);
    const passage = deepPool[(g * q11 + slot) % deepPool.length];
    const qs = passage.questions.slice(0, 4);
    for (let qi = 0; qi < qs.length; qi++) {
      qNum += 1;
      const q = qs[qi];
      const qRng = createMulberry32(fnv1a32(`L5_E${examNo}_R_${passage.id}_${qi}`));
      const distractors = q.options.filter((o) => o !== q.answer);
      const mcq = buildMcqOptions(q.answer, distractors, qRng);
      questions.push({
        id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 3,
        part_title_cn: '第三部分',
        part_instruction_cn: '根据短文选择正确答案',
        type: 'deep_reading',
        source_key: `H5R:${passage.id}:${qi + 1}`,
        passage_id: passage.id,
        passage_title: '',
        passage_title_cn: '',
        passage: passage.passage,
        passage_text: passage.passage,
        question_in_passage: qi + 1,
        prompt: q.q_cn,
        ...mcq,
        explanation_vi: q.explanation_vi,
      });
    }
  }

  // --- SECTION 3: WRITING (10 Qs, 0 Pinyin, 0 Vietnamese) ---
  // Part 1: 8 Sentence-Order questions
  for (let g = 0; g < 8; g++) {
    qNum += 1;
    const slot = tdSlot(examIdx, g, q11);
    const item = writeOrderPool[(g * q11 + slot) % writeOrderPool.length];
    const qRng = createMulberry32(fnv1a32(`L5_E${examNo}_WO_${item.id}`));
    const shIdx = makeNonIdentityShuffle(item.tokens, qRng);
    const shuffled = shIdx.map((idx) => item.tokens[idx]);
    questions.push({
      id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_cn: '第一部分',
      part_instruction_cn: '连词成句',
      type: 'word_order',
      source_key: `H5WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      prompt: shuffled.join('   '),
      answer: item.answer_cn,
      explanation_vi: `Đáp án chuẩn: ${item.answer_cn} — ${item.explanation_vi}`,
    });
  }

  // Part 2: 2 Essays (~80 chars: 1 keywords_5 + 1 topic_prompt) — 100% Pure Chinese!
  const kw5List = write80Pool.filter((w) => w.mode === 'keywords_5');
  const topicList = write80Pool.filter((w) => w.mode === 'topic_prompt');
  const chosenEssays = [
    kw5List[(examIdx * 7 + 1) % kw5List.length],
    topicList[(examIdx * 11 + 3) % topicList.length],
  ];

  for (let wi = 0; wi < chosenEssays.length; wi++) {
    qNum += 1;
    const item = chosenEssays[wi];
    const purePrompt =
      item.mode === 'keywords_5' && Array.isArray(item.keywords_5)
        ? `根据所给词语写一段80字左右的短文（全部使用，顺序不限）：${item.keywords_5.join('、')}`
        : String(item.prompt_cn || '根据所给情景写一段80字左右的短文。');
    questions.push({
      id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 2,
      part_title_cn: '第二部分',
      part_instruction_cn: '根据所给词语写一段80字左右的短文',
      type: 'essay_80',
      mode: item.mode,
      source_key: `H5W80:${item.id}`,
      keywords_5: item.keywords_5 ? item.keywords_5.slice() : [],
      required_keywords: (item.required_keywords || []).slice(),
      rubric_points: (item.rubric_points || []).map((rp) => ({ ...rp })),
      prompt_cn: purePrompt,
      prompt: purePrompt,
      target_chars: 80,
      min_hanzi: 70,
      max_hanzi: 110,
      sample_essay: item.sample_essay,
      explanation_vi: `Bài mẫu tham khảo (~${countHanzi(item.sample_essay)} chữ Hán):\n${item.sample_essay}`,
    });
  }

  return assembleExamObject(spec, examNo, questions);
}

function buildHsk6Exam(examNo, corpus6, listenBundle) {
  const spec = HSK3_EXAM_SPECS[6];
  const examIdx = examNo - 1;

  const faultyPool = Array.isArray(corpus6 && corpus6.bingju_faulty) ? corpus6.bingju_faulty : [];
  const cleanPool = Array.isArray(corpus6 && corpus6.bingju_clean) ? corpus6.bingju_clean : [];
  const clozePool = Array.isArray(corpus6 && corpus6.cloze_phrases) ? corpus6.cloze_phrases : [];
  const gapPool = Array.isArray(corpus6 && corpus6.gap_sentences) ? corpus6.gap_sentences : [];
  const longPool = Array.isArray(corpus6 && corpus6.long_passages) ? corpus6.long_passages : [];
  const suoxiePool = Array.isArray(corpus6 && corpus6.suoxie_essays) ? corpus6.suoxie_essays : [];

  // --- SECTION 1: LISTENING (45 Qs, 0 Pinyin) ---
  const questions = buildListeningSectionForLevel(6, examNo, listenBundle);
  let qNum = questions.length;

  const q13 = 13;
  const bingjuSlopes = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11];

  // --- SECTION 2: READING (50 Qs, 0 Pinyin, 0 Vietnamese, NO passage_title) ---
  // Part 1: 10 Bingju questions
  const cleanDeckRng = createMulberry32(fnv1a32(`L6_E${examNo}_bingju_clean_deck`));
  const shuffledClean = deterministicShuffle(cleanPool, cleanDeckRng);

  for (let g = 0; g < 10; g++) {
    qNum += 1;
    const slot = tdSlot(examIdx, bingjuSlopes[g], q13);
    const faulty = faultyPool[(g * q13 + slot) % faultyPool.length];
    const clean3 = [
      shuffledClean[(g * 3) % shuffledClean.length],
      shuffledClean[(g * 3 + 1) % shuffledClean.length],
      shuffledClean[(g * 3 + 2) % shuffledClean.length],
    ];
    const qRng = createMulberry32(fnv1a32(`L6_E${examNo}_BJ_${faulty.id}`));
    const mcq = buildMcqOptions(faulty.sentence, clean3, qRng);
    questions.push({
      id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'reading',
      part: 1,
      part_title_cn: '第一部分',
      part_instruction_cn: '选出下列四个句子中有语病的一项',
      type: 'bingju',
      source_key: `H6BJ:${faulty.id}`,
      error_family: faulty.family,
      correction: faulty.correction,
      passage_title: '',
      passage_title_cn: '',
      prompt: '选出下列四个句子中有语病的一项。',
      ...mcq,
      explanation_vi: `[${faulty.family}] ${faulty.explanation_vi} Câu sửa chuẩn: ${faulty.correction}`,
    });
  }

  // Part 2: 10 Phrase Cloze questions (3 passages: 4 + 3 + 3 blanks, slopes 7, 8, 9)
  const cloze4 = clozePool.filter((p) => p.blanks.length >= 4);
  const cloze3 = clozePool.filter((p) => p.blanks.length === 3);
  const clozeGroup0 = cloze4.length >= 13 ? cloze4 : clozePool.slice(0, 14);
  const clozeGroup1 = cloze3.length >= 26 ? cloze3.slice(0, 14) : clozePool.slice(14, 28);
  const clozeGroup2 = cloze3.length >= 26 ? cloze3.slice(14, 28) : clozePool.slice(28, 42);
  const clozeGroups = [
    { list: clozeGroup0, slope: 7, takeBlanks: 4 },
    { list: clozeGroup1, slope: 8, takeBlanks: 3 },
    { list: clozeGroup2, slope: 9, takeBlanks: 3 },
  ];

  for (const grp of clozeGroups) {
    const idxInGrp = tdExpandedSlot(examIdx, grp.slope, q13, grp.list.length);
    const passage = grp.list[idxInGrp % grp.list.length];
    const blanks = passage.blanks.slice(0, grp.takeBlanks);
    for (const blank of blanks) {
      qNum += 1;
      const qRng = createMulberry32(fnv1a32(`L6_E${examNo}_CP_${passage.id}_${blank.idx}`));
      const distractors = blank.options.filter((o) => o !== blank.answer);
      const mcq = buildMcqOptions(blank.answer, distractors, qRng);
      questions.push({
        id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 2,
        part_title_cn: '第二部分',
        part_instruction_cn: '选词填空',
        type: 'cloze_phrase',
        source_key: `H6CP:${passage.id}:${blank.idx}`,
        passage_id: passage.id,
        passage_title: '',
        passage_title_cn: '',
        passage: passage.text,
        passage_text: passage.text,
        blank_index: blank.idx,
        prompt: `请选择最恰当的词语填入第（${blank.idx}）空。`,
        ...mcq,
        explanation_vi: blank.explanation_vi,
      });
    }
  }

  // Part 3: 10 Gap-Sentence questions (2 passages × 5 gaps, slopes 5, 6)
  const halfGap = Math.floor(gapPool.length / 2);
  const gapGroups = [
    { list: gapPool.slice(0, halfGap), slope: 5 },
    { list: gapPool.slice(halfGap), slope: 6 },
  ];

  for (const grp of gapGroups) {
    const idxInGrp = tdExpandedSlot(examIdx, grp.slope, q13, grp.list.length);
    const passage = grp.list[idxInGrp % grp.list.length];
    const poolKeys = ['A', 'B', 'C', 'D', 'E'];

    for (let gi = 0; gi < 5; gi++) {
      qNum += 1;
      const correctLetter = passage.answers[gi];
      const correctSentence = passage.pool[correctLetter];
      const qRng = createMulberry32(fnv1a32(`L6_E${examNo}_GS_${passage.id}_${gi + 1}`));
      const distractorLetters = deterministicShuffle(
        poolKeys.filter((k) => k !== correctLetter),
        qRng
      ).slice(0, 3);
      const distractorSentences = distractorLetters.map((k) => passage.pool[k]);
      const mcq = buildMcqOptions(correctSentence, distractorSentences, qRng);

      questions.push({
        id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 3,
        part_title_cn: '第三部分',
        part_instruction_cn: '选句填空',
        type: 'gap_sentence',
        source_key: `H6GS:${passage.id}:${gi + 1}`,
        passage_id: passage.id,
        passage_title: '',
        passage_title_cn: '',
        passage: passage.passage,
        passage_text: passage.passage,
        gap_index: gi + 1,
        gap_pool_5: { ...passage.pool },
        prompt: `请选择最恰当的句子填入第（${gi + 1}）空。`,
        ...mcq,
        explanation_vi: passage.explanations_vi[gi] || `Câu đúng cho vị trí (${gi + 1}): ${correctSentence}`,
      });
    }
  }

  // Part 4: 20 Deep Reading questions (5 passages × 4 Qs, slopes 0..4)
  for (let g = 0; g < 5; g++) {
    const slot = tdSlot(examIdx, g, q13);
    const passage = longPool[(g * q13 + slot) % longPool.length];
    const qs = passage.questions.slice(0, 4);
    for (let qi = 0; qi < qs.length; qi++) {
      qNum += 1;
      const q = qs[qi];
      const qRng = createMulberry32(fnv1a32(`L6_E${examNo}_LR_${passage.id}_${qi}`));
      const distractors = q.options.filter((o) => o !== q.answer);
      const mcq = buildMcqOptions(q.answer, distractors, qRng);
      questions.push({
        id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 4,
        part_title_cn: '第四部分',
        part_instruction_cn: '根据短文选择正确答案',
        type: 'deep_reading',
        source_key: `H6R:${passage.id}:${qi + 1}`,
        passage_id: passage.id,
        passage_title: '',
        passage_title_cn: '',
        passage: passage.passage,
        passage_text: passage.passage,
        question_in_passage: qi + 1,
        prompt: q.q_cn,
        ...mcq,
        explanation_vi: q.explanation_vi,
      });
    }
  }

  // --- SECTION 3: WRITING (1 Suoxie Summary Essay ~400 chars, 100% Pure Chinese!) ---
  qNum += 1;
  const suoxie = suoxiePool[(examIdx * 7 + 3) % suoxiePool.length];
  questions.push({
    id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
    num: qNum,
    section: 'writing',
    part: 1,
    part_title_cn: '第一部分',
    part_instruction_cn: '缩写',
    type: 'suoxie',
    source_key: `H6SX:${suoxie.id}`,
    essay_id: suoxie.id,
    passage_title: '',
    passage_title_cn: '',
    title_cn: '',
    read_phase_minutes: 10,
    write_phase_minutes: 35,
    target_chars: 400,
    min_hanzi: 320,
    max_hanzi: 460,
    passage: suoxie.source_text,
    source_text: suoxie.source_text,
    key_points: suoxie.key_points.map((kp) => ({ ...kp, must_any_cn: kp.must_any_cn.slice() })),
    sample_summary: suoxie.sample_summary,
    prompt: '仔细阅读下面这篇文章，时间为10分钟，阅读后缩写成一篇400字左右的短文，标题自拟。',
    explanation_vi: `Bài tóm tắt mẫu (~${countHanzi(suoxie.sample_summary)} chữ Hán):\n${suoxie.sample_summary}`,
  });

  return assembleExamObject(spec, examNo, questions);
}

function assembleExamObject(spec, examNo, questions) {
  const listeningQuestions = questions.filter((q) => q.section === 'listening');
  const readingQuestions = questions.filter((q) => q.section === 'reading');
  const writingQuestions = questions.filter((q) => q.section === 'writing');

  const sections = [
    {
      key: 'listening',
      title_cn: '一、听力',
      question_count: listeningQuestions.length,
      question_ids: listeningQuestions.map((q) => q.id),
    },
    {
      key: 'reading',
      title_cn: '二、阅读',
      question_count: readingQuestions.length,
      question_ids: readingQuestions.map((q) => q.id),
    },
    {
      key: 'writing',
      title_cn: '三、书写',
      question_count: writingQuestions.length,
      question_ids: writingQuestions.map((q) => q.id),
    },
  ];

  const exam = {
    id: makeExamId(spec.level, examNo),
    level: spec.level,
    examNo,
    code: spec.code,
    title_cn: `${spec.title_cn}（第${examNo}套）`,
    duration_minutes: spec.duration_minutes,
    has_listening: true,
    has_pinyin: spec.has_pinyin,
    listening_speed: spec.listening_speed,
    listening_read_times: spec.listening_read_times,
    listening_count: listeningQuestions.length,
    reading_count: readingQuestions.length,
    writing_count: writingQuestions.length,
    total_questions: questions.length,
    pass_score_100: spec.pass_score_100,
    pass_score_200: spec.pass_score_200,
    pass_score_300: spec.pass_score_300,
    sections,
    questions,
    listening_questions: listeningQuestions,
    reading_questions: readingQuestions,
    writing_questions: writingQuestions,
  };

  if (spec.level === 6) {
    exam.read_phase_minutes = spec.read_phase_minutes;
    exam.write_phase_minutes = spec.write_phase_minutes;
  }

  return exam;
}

/**
 * Build any of the 600 deterministic HSK 3.0 3-Skill exams (level 1..6, examNo 1..100).
 * Returns `{ ok: true, exam }` or `{ ok: false, error: 'OFFLINE_CORPUS_NOT_CACHED', level, requiredBytesApprox }`.
 */
export async function buildHsk3Exam(level, examNo, opts = {}) {
  const lv = normalizeLevel(level);
  const no = normalizeExamNo(examNo);

  const [listenRes, corpusRes] = await Promise.all([
    resolveListeningCorpus(lv, opts),
    resolveExamCorpus(lv, opts),
  ]);

  if (!listenRes.ok) {
    return listenRes;
  }
  if (!corpusRes.ok) {
    return corpusRes;
  }

  let exam;
  if (lv <= 3) {
    exam = buildHsk1To3Exam(lv, no, listenRes.data);
  } else if (lv === 4) {
    exam = buildHsk4Exam(no, corpusRes.data, listenRes.data);
  } else if (lv === 5) {
    exam = buildHsk5Exam(no, corpusRes.data, listenRes.data);
  } else {
    exam = buildHsk6Exam(no, corpusRes.data, listenRes.data);
  }

  return { ok: true, exam };
}

// =============================================================================
// 8. 5-STEP OFFLINE ANTI-GAMING GRADER (`gradeHsk3Exam`) — EXACT 300-PT SCALE
// =============================================================================

const CLAUSE_SPLIT_RE = /[，。！？；、：\n,!?;]+/;
const PUNCT_STRIP_RE = /[\s，。！？、；：,.!?;:'"“”‘’（）()《》<>—…·\-]/g;

const HSK5_CONNECTORS = Object.freeze([
  '因为', '所以', '虽然', '但是', '不过', '然而', '不仅', '而且', '如果', '只要',
  '只有', '因此', '于是', '无论', '尽管', '为了', '通过', '随着', '既', '又',
  '把', '被', '却', '并', '并且', '从而', '总之', '最终', '最后', '其实', '后来',
  '起初', '结果', '此外', '同时', '不但', '反而', '甚至', '一边', '依然', '终于',
  '而是', '还是', '正是', '比起', '相比', '有的', '每当', '自从', '一旦', '尤其',
  '更加', '格外', '已经', '正在', '让', '使', '而', '也', '还', '才', '就',
]);

const SUOXIE_NARRATIVE_GROUPS = Object.freeze([
  ['起初', '最初', '当年', '去年', '前年', '曾经', '从前', '多年前', '年前', '一开始', '缘起', '以前'],
  ['不料', '岂料', '谁料', '然而', '可', '却', '突然', '偏巧', '面对', '困境', '危机', '意外'],
  ['于是', '随即', '便', '决定', '毅然', '果断', '立刻', '立即', '主动', '坚持', '提议', '带领'],
  ['最终', '终于', '后来', '从此', '此后', '事后', '不久', '半年后', '几年', '十年', '结果', '成功'],
  ['感慨', '领悟', '明白', '深知', '道出', '印证', '笑道', '感叹', '启发', '真谛', '智慧', '初心'],
]);

function computeUnique4GramRatio(hanziStr) {
  const n = hanziStr.length;
  if (n < 4) return 1;
  const total = n - 3;
  const uniq = new Set();
  for (let i = 0; i <= n - 4; i++) {
    uniq.add(hanziStr.slice(i, i + 4));
  }
  return uniq.size / total;
}

function computeMaxCharFreqRatio(hanziStr) {
  const n = hanziStr.length;
  if (n === 0) return 0;
  const freq = new Map();
  let maxCount = 0;
  for (let i = 0; i < n; i++) {
    const ch = hanziStr[i];
    const next = (freq.get(ch) || 0) + 1;
    freq.set(ch, next);
    if (next > maxCount) maxCount = next;
  }
  return maxCount / n;
}

function computeCopy8Ratio(sourceHanzi, userHanzi) {
  if (userHanzi.length < 8 || sourceHanzi.length < 8) return 0;
  const srcGrams = new Set();
  for (let i = 0; i <= sourceHanzi.length - 8; i++) {
    srcGrams.add(sourceHanzi.slice(i, i + 8));
  }
  const total = userHanzi.length - 7;
  let hits = 0;
  for (let i = 0; i <= userHanzi.length - 8; i++) {
    if (srcGrams.has(userHanzi.slice(i, i + 8))) hits += 1;
  }
  return hits / total;
}

function getMeaningfulClauses(simplifiedText) {
  return simplifiedText
    .split(CLAUSE_SPLIT_RE)
    .map((c) => c.trim())
    .filter((c) => countHanzi(c) >= 5);
}

function resolveObjectiveUserChoice(rawAnswer, options) {
  if (rawAnswer === null || rawAnswer === undefined) return '';
  if (typeof rawAnswer === 'boolean') {
    if (options.includes('对') && options.includes('错')) {
      return rawAnswer ? '对' : '错';
    }
    return '';
  }
  if (typeof rawAnswer === 'number' && Number.isInteger(rawAnswer)) {
    return options[rawAnswer] !== undefined ? options[rawAnswer] : '';
  }
  const s = String(rawAnswer).trim();
  if (!s) return '';
  if (options.includes(s)) return s;
  const upper = s.toUpperCase();
  const labelIdx = OPTION_LABELS.indexOf(upper);
  if (labelIdx >= 0 && options[labelIdx] !== undefined) {
    return options[labelIdx];
  }
  if ((upper === 'TRUE' || upper === 'T' || upper === '✓') && options.includes('对')) return '对';
  if ((upper === 'FALSE' || upper === 'F' || upper === '✗') && options.includes('错')) return '错';
  const simp = toSimplified(s);
  const found = options.find((opt) => toSimplified(opt) === simp);
  return found || s;
}

function normalizeSentenceForExactCompare(raw) {
  return toSimplified(String(raw || '').trim()).replace(PUNCT_STRIP_RE, '');
}

function gradeKeywordSentenceHsk4(rawText, q) {
  const simplified = toSimplified(String(rawText || '').trim());
  const hz = extractHanzi(simplified);
  const hzLen = hz.length;
  const flags = [];
  const notes = [];

  if (hzLen === 0) {
    return {
      score_100: 0,
      passed: false,
      flags: ['EMPTY'],
      feedback_vi: `Chưa nhập câu trả lời cho từ khóa “${q.required_keyword}”.`,
      hanzi_count: 0,
    };
  }

  const kwSimp = toSimplified(q.required_keyword || '');
  const clauses = getMeaningfulClauses(simplified);
  const hasKwInClause = clauses.some((c) => c.includes(kwSimp));
  const hasKwAnywhere = simplified.includes(kwSimp);

  let score = 0;
  if (hasKwInClause) {
    score += 45;
  } else if (hasKwAnywhere && hzLen >= 5) {
    score += 30;
    notes.push(`Đã có từ khóa “${kwSimp}” nhưng mệnh đề còn ngắn, nên mở rộng ngữ cảnh đầy đủ hơn.`);
  } else {
    notes.push(`Thiếu từ khóa bắt buộc “${kwSimp}” trong một mệnh đề có nghĩa (>= 5 chữ Hán).`);
  }

  if (hzLen >= 8 && hzLen <= 35) score += 25;
  else if ((hzLen >= 5 && hzLen <= 7) || (hzLen > 35 && hzLen <= 55)) score += 16;
  else score += 6;

  const uniqueCharRatio = new Set(hz).size / hzLen;
  if (uniqueCharRatio >= 0.6) score += 15;
  else if (uniqueCharRatio >= 0.45) score += 9;
  else score += 3;

  const hasTermPunct = /[。！？]$/.test(simplified);
  if (hasTermPunct || hzLen >= 10) score += 15;
  else score += 8;

  const unique4 = computeUnique4GramRatio(hz);
  const maxCharFreq = computeMaxCharFreqRatio(hz);
  if ((hzLen >= 8 && unique4 < 0.65) || (hzLen >= 10 && maxCharFreq > 0.35)) {
    score = Math.min(score, 25);
    flags.push('REPETITION_PASTE_CAP_25');
    notes.push(
      `Phát hiện lặp cụm/dán lặp (unique4GramRatio = ${unique4.toFixed(2)} < 0.65) → áp trần tối đa 25/100 điểm.`
    );
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const summary =
    notes.length > 0
      ? notes.join(' ')
      : `Câu hoàn chỉnh (${hzLen} chữ Hán), dùng chuẩn từ khóa “${kwSimp}” và giàu ngữ cảnh.`;
  return {
    score_100: score,
    passed: score >= 60,
    flags,
    feedback_vi: summary,
    hanzi_count: hzLen,
    unique_4gram_ratio: Number(unique4.toFixed(3)),
  };
}

function gradeHsk5Essay80(rawText, q) {
  const simplified = toSimplified(String(rawText || '').trim());
  const hz = extractHanzi(simplified);
  const hzLen = hz.length;
  const flags = [];
  const notes = [];

  if (hzLen === 0) {
    return {
      score_100: 0,
      passed: false,
      flags: ['EMPTY'],
      feedback_vi: 'Chưa viết bài đoạn văn 80 chữ HSK 5.',
      hanzi_count: 0,
      unique_4gram_ratio: 1,
      breakdown: { keywords_40: 0, length_20: 0, clauses_diversity_20: 0, grammar_connectors_20: 0 },
    };
  }

  const meaningfulClauses = getMeaningfulClauses(simplified);

  let coveredCount = 0;
  let totalTargets = 0;
  const missedLabels = [];

  if (q.mode === 'keywords_5' && Array.isArray(q.keywords_5) && q.keywords_5.length > 0) {
    totalTargets = q.keywords_5.length;
    for (const kw of q.keywords_5) {
      const kwSimp = toSimplified(kw);
      if (meaningfulClauses.some((c) => c.includes(kwSimp))) {
        coveredCount += 1;
      } else {
        missedLabels.push(kw);
      }
    }
  } else if (Array.isArray(q.rubric_points) && q.rubric_points.length > 0) {
    totalTargets = q.rubric_points.length;
    for (const rp of q.rubric_points) {
      const alts = (rp.must_any_cn || []).map((k) => toSimplified(k));
      if (alts.some((k) => meaningfulClauses.some((c) => c.includes(k)))) {
        coveredCount += 1;
      } else {
        missedLabels.push(rp.label_vi || alts[0] || '');
      }
    }
  } else {
    const req = (q.required_keywords || []).map((k) => toSimplified(k));
    totalTargets = req.length || 1;
    for (const kw of req) {
      if (meaningfulClauses.some((c) => c.includes(kw))) coveredCount += 1;
      else missedLabels.push(kw);
    }
  }

  const keywordsScore = Math.round((40 * coveredCount) / Math.max(1, totalTargets));
  if (missedLabels.length > 0) {
    notes.push(`Thiếu hoặc đặt trong câu chưa đủ ý (>=5 chữ Hán): ${missedLabels.join(', ')}.`);
  }

  let lengthScore = 3;
  if (hzLen >= 70 && hzLen <= 110) {
    lengthScore = 20;
  } else if ((hzLen >= 55 && hzLen < 70) || (hzLen > 110 && hzLen <= 135)) {
    lengthScore = 14;
    notes.push(`Độ dài ${hzLen} chữ Hán hơi lệch khung chuẩn 70–110 chữ.`);
  } else if ((hzLen >= 40 && hzLen < 55) || (hzLen > 135 && hzLen <= 165)) {
    lengthScore = 8;
    notes.push(`Độ dài ${hzLen} chữ Hán cách xa mục tiêu ~80 chữ (70–110 chữ).`);
  } else {
    lengthScore = 3;
    notes.push(`Độ dài ${hzLen} chữ Hán quá ngắn hoặc quá dài so với yêu cầu 70–110 chữ.`);
  }

  const uniqueCharRatio = new Set(hz).size / hzLen;
  let clausePts = 2;
  if (meaningfulClauses.length >= 3) clausePts = 10;
  else if (meaningfulClauses.length === 2) clausePts = 6;
  let divPts = 2;
  if (uniqueCharRatio >= 0.56) divPts = 10;
  else if (uniqueCharRatio >= 0.45) divPts = 6;
  const clausesDivScore = clausePts + divPts;

  let connHits = 0;
  for (const conn of HSK5_CONNECTORS) {
    if (simplified.includes(conn)) connHits += 1;
  }
  let grammarScore = 3;
  if (connHits >= 3) grammarScore = 20;
  else if (connHits === 2) grammarScore = 14;
  else if (connHits === 1) grammarScore = 8;
  else notes.push('Nên bổ sung liên từ kết nối mạch lạc (因为/所以/虽然/但是/不仅/而且/因此…).');

  let score = keywordsScore + lengthScore + clausesDivScore + grammarScore;

  const unique4 = computeUnique4GramRatio(hz);
  const maxCharFreq = computeMaxCharFreqRatio(hz);
  if ((hzLen >= 8 && unique4 < 0.65) || (hzLen >= 12 && maxCharFreq > 0.30)) {
    score = Math.min(score, 25);
    flags.push('REPETITION_PASTE_CAP_25');
    notes.unshift(
      `[Cổng chống gian lận A] Phát hiện dán lặp câu/cụm bất thường (unique4GramRatio = ${unique4.toFixed(2)} < 0.65) → giới hạn trần tối đa 25/100 điểm.`
    );
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const feedbackVi =
    notes.length > 0
      ? notes.join(' ')
      : `Bài viết HSK 5 đạt chất lượng tốt (${hzLen} chữ Hán, phủ ${coveredCount}/${totalTargets} ý/từ khóa, mạch liên kết tự nhiên).`;

  return {
    score_100: score,
    passed: score >= 60,
    flags,
    feedback_vi: feedbackVi,
    hanzi_count: hzLen,
    covered_points: coveredCount,
    total_points: totalTargets,
    unique_char_ratio: Number(uniqueCharRatio.toFixed(3)),
    unique_4gram_ratio: Number(unique4.toFixed(3)),
    breakdown: {
      keywords_40: keywordsScore,
      length_20: lengthScore,
      clauses_diversity_20: clausesDivScore,
      grammar_connectors_20: grammarScore,
    },
  };
}

function gradeHsk6Suoxie(rawText, q) {
  const simplified = toSimplified(String(rawText || '').trim());
  const sourceSimp = toSimplified(String(q.source_text || ''));
  const hz = extractHanzi(simplified);
  const srcHz = extractHanzi(sourceSimp);
  const hzLen = hz.length;
  const flags = [];
  const notes = [];

  if (hzLen === 0) {
    return {
      score_100: 0,
      passed: false,
      flags: ['EMPTY'],
      feedback_vi: 'Chưa viết bài tóm tắt 缩写 HSK 6.',
      hanzi_count: 0,
      unique_4gram_ratio: 1,
      copy_8gram_ratio: 0,
      breakdown: { key_points_45: 0, length_20: 0, structure_15: 0, flow_diversity_20: 0 },
    };
  }

  const meaningfulClauses = getMeaningfulClauses(simplified);

  const kps = Array.isArray(q.key_points) ? q.key_points : [];
  let kpHits = 0;
  const missedKps = [];
  for (const kp of kps) {
    const alts = (kp.must_any_cn || []).map((k) => toSimplified(k));
    if (alts.some((k) => meaningfulClauses.some((c) => c.includes(k)))) {
      kpHits += 1;
    } else {
      missedKps.push(kp.label_vi || kp.id);
    }
  }
  const keyPointsScore = kps.length > 0 ? Math.round((45 * kpHits) / kps.length) : 45;
  if (missedKps.length > 0) {
    notes.push(`Thiếu ${missedKps.length}/${kps.length} ý cốt lõi: ${missedKps.slice(0, 3).join('; ')}.`);
  }

  let lengthScore = 3;
  if (hzLen >= 320 && hzLen <= 460) {
    lengthScore = 20;
  } else if ((hzLen >= 250 && hzLen < 320) || (hzLen > 460 && hzLen <= 530)) {
    lengthScore = 14;
    notes.push(`Độ dài ${hzLen} chữ Hán hơi lệch khung chuẩn 320–460 chữ.`);
  } else if ((hzLen >= 180 && hzLen < 250) || (hzLen > 530 && hzLen <= 620)) {
    lengthScore = 8;
    notes.push(`Độ dài ${hzLen} chữ Hán cách xa mục tiêu ~400 chữ (320–460 chữ).`);
  } else {
    lengthScore = 3;
    notes.push(`Độ dài ${hzLen} chữ Hán chưa đạt khung yêu cầu bài 缩写 (320–460 chữ).`);
  }

  const lines = simplified
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter(Boolean);
  let titlePts = 2;
  let bodyLines = lines;
  if (lines.length >= 2) {
    const firstHz = countHanzi(lines[0]);
    if (firstHz >= 2 && firstHz <= 26 && !/[。！？]$/.test(lines[0])) {
      titlePts = 7;
      bodyLines = lines.slice(1);
    }
  } else if (lines.length === 1 && /《[^》]{2,24}》/.test(lines[0])) {
    titlePts = 5;
  }
  const paraPts = bodyLines.length >= 2 ? 8 : 4;
  const structureScore = titlePts + paraPts;
  if (structureScore < 12) {
    notes.push('Nên đặt 01 dòng tiêu đề ngắn ở đầu bài và chia 2–3 đoạn văn rõ ràng.');
  }

  const uniqueCharRatio = new Set(hz).size / hzLen;
  let divPts = 2;
  if (uniqueCharRatio >= 0.42) divPts = 10;
  else if (uniqueCharRatio >= 0.34) divPts = 6;

  let narGroupsHit = 0;
  for (const grp of SUOXIE_NARRATIVE_GROUPS) {
    if (grp.some((kw) => simplified.includes(kw))) narGroupsHit += 1;
  }
  let flowPts = 2;
  if (narGroupsHit >= 3 && meaningfulClauses.length >= 8) flowPts = 10;
  else if (narGroupsHit >= 2 && meaningfulClauses.length >= 5) flowPts = 6;
  const flowDivScore = divPts + flowPts;

  let score = keyPointsScore + lengthScore + structureScore + flowDivScore;

  const unique4 = computeUnique4GramRatio(hz);
  const maxCharFreq = computeMaxCharFreqRatio(hz);
  const copy8 = computeCopy8Ratio(srcHz, hz);

  if (copy8 > 0.75) {
    score = Math.min(score, 40);
    flags.push('VERBATIM_COPY_CAP_40');
    notes.unshift(
      `[Cổng chống gian lận B] Tỷ lệ chép nguyên văn bài gốc quá cao (copy8Ratio = ${(copy8 * 100).toFixed(1)}% > 75%) → áp trần tối đa 40/100 điểm. Hãy tóm lược bằng câu chữ của chính bạn.`
    );
  } else if (copy8 >= 0.5) {
    score = Math.max(0, score - 20);
    flags.push('PARTIAL_COPY_PENALTY_20');
    notes.unshift(
      `[Cổng chống gian lận B] Còn chép khá nhiều câu dài từ bài gốc (copy8Ratio = ${(copy8 * 100).toFixed(1)}% trong khoảng 50–75%) → trừ 20 điểm.`
    );
  }

  if ((hzLen >= 8 && unique4 < 0.65) || (hzLen >= 16 && maxCharFreq > 0.28)) {
    score = Math.min(score, 25);
    flags.push('REPETITION_PASTE_CAP_25');
    notes.unshift(
      `[Cổng chống gian lận A] Phát hiện dán lặp câu/cụm bất thường (unique4GramRatio = ${unique4.toFixed(2)} < 0.65) → giới hạn trần tối đa 25/100 điểm.`
    );
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const feedbackVi =
    notes.length > 0
      ? notes.join(' ')
      : `Bài tóm tắt 缩写 xuất sắc (${hzLen} chữ Hán, phủ ${kpHits}/${kps.length} ý cốt lõi, diễn đạt lại tự nhiên với tỷ lệ trùng gốc chỉ ${(copy8 * 100).toFixed(1)}%).`;

  return {
    score_100: score,
    passed: score >= 60,
    flags,
    feedback_vi: feedbackVi,
    hanzi_count: hzLen,
    covered_points: kpHits,
    total_points: kps.length,
    unique_char_ratio: Number(uniqueCharRatio.toFixed(3)),
    unique_4gram_ratio: Number(unique4.toFixed(3)),
    copy_8gram_ratio: Number(copy8.toFixed(3)),
    breakdown: {
      key_points_45: keyPointsScore,
      length_20: lengthScore,
      structure_15: structureScore,
      flow_diversity_20: flowDivScore,
    },
  };
}

/**
 * Offline 3-Skill Grader + 5-Step Anti-Gaming Writing Grader for all 6 HSK 3.0 levels.
 * Exact per-question weighting: 100 / section_question_count (rounded to 1 decimal, exact 100 on full).
 */
export function gradeHsk3Exam(examObj, userAnswers = {}) {
  if (!examObj || !Array.isArray(examObj.questions)) {
    throw new TypeError('gradeHsk3Exam requires a valid exam object with a questions array.');
  }
  const answersMap = userAnswers && typeof userAnswers === 'object' ? userAnswers : {};

  let listeningTotal = 0;
  let listeningCorrect = 0;
  let readingTotal = 0;
  let readingCorrect = 0;
  let totalObjective = 0;
  let correctObjective = 0;

  const writingScoredItems = [];
  const questionResults = [];
  const writingFeedback = [];
  const wrongQuestionIds = [];

  for (const q of examObj.questions) {
    const rawUser =
      answersMap[q.id] !== undefined
        ? answersMap[q.id]
        : answersMap[q.num] !== undefined
          ? answersMap[q.num]
          : '';

    if (q.section === 'listening') {
      listeningTotal += 1;
      totalObjective += 1;
      const picked = resolveObjectiveUserChoice(rawUser, q.options || []);
      const isCorrect = picked !== '' && picked === q.answer;
      if (isCorrect) {
        listeningCorrect += 1;
        correctObjective += 1;
      } else {
        wrongQuestionIds.push(q.id);
      }
      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'listening',
        part: q.part,
        type: q.type,
        user_answer: picked,
        correct_answer: q.answer,
        correct: isCorrect,
        score_100: isCorrect ? 100 : 0,
        explanation_vi: q.explanation_vi || '',
      });
      continue;
    }

    if (q.section === 'reading') {
      readingTotal += 1;
      totalObjective += 1;
      const picked = resolveObjectiveUserChoice(rawUser, q.options || []);
      const isCorrect = picked !== '' && picked === q.answer;
      if (isCorrect) {
        readingCorrect += 1;
        correctObjective += 1;
      } else {
        wrongQuestionIds.push(q.id);
      }
      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'reading',
        part: q.part,
        type: q.type,
        user_answer: picked,
        correct_answer: q.answer,
        correct: isCorrect,
        score_100: isCorrect ? 100 : 0,
        explanation_vi: q.explanation_vi || '',
      });
      continue;
    }

    // --- WRITING SECTION ---
    if (q.type === 'word_order' || q.type === 'hanzi_write' || q.type === 'fill_hanzi_context') {
      totalObjective += 1;
      const userNorm = normalizeSentenceForExactCompare(rawUser);
      const ansNorm = normalizeSentenceForExactCompare(q.answer);
      const isCorrect = userNorm !== '' && userNorm === ansNorm;
      if (isCorrect) correctObjective += 1;
      else wrongQuestionIds.push(q.id);

      const weight = examObj.level === 4 ? 6 : examObj.level === 5 ? 5 : 10;
      const score100 = isCorrect ? 100 : 0;
      writingScoredItems.push({ weight, score100 });

      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'writing',
        part: q.part,
        type: q.type,
        user_answer: String(rawUser || '').trim(),
        normalized_user_answer: toSimplified(String(rawUser || '').trim()),
        correct_answer: q.answer,
        correct: isCorrect,
        score_100: score100,
        explanation_vi: q.explanation_vi || '',
      });
    } else if (q.type === 'keyword_sentence') {
      const graded = gradeKeywordSentenceHsk4(rawUser, q);
      writingScoredItems.push({ weight: 8, score100: graded.score_100 });
      if (!graded.passed) wrongQuestionIds.push(q.id);

      writingFeedback.push({
        id: q.id,
        num: q.num,
        type: q.type,
        ...graded,
      });
      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'writing',
        part: q.part,
        type: q.type,
        user_answer: String(rawUser || '').trim(),
        normalized_user_answer: toSimplified(String(rawUser || '').trim()),
        correct_answer: q.sample_answer || '',
        correct: graded.passed,
        score_100: graded.score_100,
        flags: graded.flags,
        feedback_vi: graded.feedback_vi,
        explanation_vi: q.explanation_vi || '',
      });
    } else if (q.type === 'essay_80') {
      const graded = gradeHsk5Essay80(rawUser, q);
      writingScoredItems.push({ weight: 30, score100: graded.score_100 });
      if (!graded.passed) wrongQuestionIds.push(q.id);

      writingFeedback.push({
        id: q.id,
        num: q.num,
        type: q.type,
        ...graded,
      });
      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'writing',
        part: q.part,
        type: q.type,
        user_answer: String(rawUser || '').trim(),
        normalized_user_answer: toSimplified(String(rawUser || '').trim()),
        correct_answer: q.sample_essay || '',
        correct: graded.passed,
        score_100: graded.score_100,
        flags: graded.flags,
        feedback_vi: graded.feedback_vi,
        explanation_vi: q.explanation_vi || '',
      });
    } else if (q.type === 'suoxie') {
      const graded = gradeHsk6Suoxie(rawUser, q);
      writingScoredItems.push({ weight: 100, score100: graded.score_100 });
      if (!graded.passed) wrongQuestionIds.push(q.id);

      writingFeedback.push({
        id: q.id,
        num: q.num,
        type: q.type,
        ...graded,
      });
      questionResults.push({
        id: q.id,
        num: q.num,
        section: 'writing',
        part: q.part,
        type: q.type,
        user_answer: String(rawUser || '').trim(),
        normalized_user_answer: toSimplified(String(rawUser || '').trim()),
        correct_answer: q.sample_summary || '',
        correct: graded.passed,
        score_100: graded.score_100,
        flags: graded.flags,
        feedback_vi: graded.feedback_vi,
        explanation_vi: q.explanation_vi || '',
      });
    }
  }

  const listening_points_per_q = listeningTotal > 0 ? 100 / listeningTotal : 0;
  const listening_score_100 =
    listeningTotal > 0
      ? Number(((listeningCorrect * 100) / listeningTotal).toFixed(1))
      : 0;

  const reading_points_per_q = readingTotal > 0 ? 100 / readingTotal : 0;
  const reading_score_100 =
    readingTotal > 0
      ? Number(((readingCorrect * 100) / readingTotal).toFixed(1))
      : 0;

  let writing_score_100 = 0;
  if (writingScoredItems.length > 0) {
    const totalWeight = writingScoredItems.reduce((acc, it) => acc + it.weight, 0);
    const weightedSum = writingScoredItems.reduce(
      (acc, it) => acc + (it.score100 * it.weight) / 100,
      0
    );
    writing_score_100 = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;
  }

  const total_score_200 = Number((reading_score_100 + writing_score_100).toFixed(1));
  const total_score_300 = Number(
    (listening_score_100 + reading_score_100 + writing_score_100).toFixed(1)
  );
  const total_score_100 =
    listeningTotal > 0
      ? Number((total_score_300 / 3).toFixed(1))
      : Number((total_score_200 / 2).toFixed(1));
  const passed = listeningTotal > 0 ? total_score_300 >= 180 : total_score_200 >= 120;

  return {
    listening_score_100,
    listening_points_per_q,
    correct_listening: listeningCorrect,
    total_listening: listeningTotal,
    reading_score_100,
    reading_points_per_q,
    correct_reading: readingCorrect,
    total_reading: readingTotal,
    writing_score_100,
    total_score_300,
    total_score_200,
    total_score_100,
    passed,
    correct_objective: correctObjective,
    total_objective: totalObjective,
    question_results: questionResults,
    writing_feedback: writingFeedback,
    wrong_question_ids: wrongQuestionIds,
  };
}
