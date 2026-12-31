/**
 * Tier 1 (0-Token) — HanCidian v4.0.0 HSK 3.0 Reading & Writing Exam Engine
 *
 * Generates 600 deterministic, authentic HSK 3.0 Reading & Writing exams
 * (Levels 1..6 × 100 exams/level = 600 exams, ZERO Listening sections/questions):
 *   - HSK 1: 20 Reading + 10 Writing = 30 questions (35 min)
 *   - HSK 2: 25 Reading + 10 Writing = 35 questions (40 min)
 *   - HSK 3: 30 Reading + 10 Writing = 40 questions (45 min)
 *   - HSK 4: 40 Reading (incl. 10 A-B-C order) + 15 Writing = 55 questions (55 min)
 *   - HSK 5: 45 Reading (15 Cloze + 10 Gist + 20 Deep) + 10 Writing (8 Order + 2×80w) = 55 questions (65 min)
 *   - HSK 6: 50 Reading (10 Bingju + 10 Cloze + 10 Gap + 20 Deep) + 1 Suoxie (~400w) = 51 questions (75 min)
 *
 * Key Invariants:
 *  - Deterministic PRNG (FNV-1a + Mulberry32) + Finite-Field Transversal Designs TD(k, q)
 *    guaranteeing >= 85% pairwise Reading difference across ALL 4,950 pairs per level.
 *  - Every displayed Pinyin string is wrapped in `{{py:...}}` (0 raw parenthetical Pinyin leaks).
 *  - LRU memory cap `MAX_EXAM_CORPORA = 2` for Levels 4-6 JSON corpora + Promise dedup.
 *  - 5-Step Offline Anti-Gaming Grader (Traditional->Simplified via `toSimplified()`,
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
export const MAX_EXAM_CORPORA = 2;
export const EXAMS_PER_LEVEL = 100;

export const HSK3_EXAM_SPECS = Object.freeze({
  1: Object.freeze({
    level: 1,
    code: 'HSK 1',
    label_vi: 'HSK 1 · Sơ cấp 1 (Đọc & Viết)',
    title_cn: 'HSK 3.0 一级读写模拟卷',
    reading_count: 20,
    writing_count: 10,
    total_questions: 30,
    duration_minutes: 35,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: false,
    corpus_file: null,
    required_bytes_approx: 0,
    sections_summary_vi: 'Đọc 20 câu (Nghĩa/Điền từ/Hội thoại) · Viết 10 câu (Xếp câu/Gõ Hán tự)',
  }),
  2: Object.freeze({
    level: 2,
    code: 'HSK 2',
    label_vi: 'HSK 2 · Sơ cấp 2 (Đọc & Viết)',
    title_cn: 'HSK 3.0 二级读写模拟卷',
    reading_count: 25,
    writing_count: 10,
    total_questions: 35,
    duration_minutes: 40,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: false,
    corpus_file: null,
    required_bytes_approx: 0,
    sections_summary_vi: 'Đọc 25 câu (Ngữ cảnh/Điền từ/Đọc ngắn) · Viết 10 câu (Xếp câu/Điền Hán tự)',
  }),
  3: Object.freeze({
    level: 3,
    code: 'HSK 3',
    label_vi: 'HSK 3 · Sơ cấp 3 (Đọc & Viết)',
    title_cn: 'HSK 3.0 三级读写模拟卷',
    reading_count: 30,
    writing_count: 10,
    total_questions: 40,
    duration_minutes: 45,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: false,
    corpus_file: null,
    required_bytes_approx: 0,
    sections_summary_vi: 'Đọc 30 câu (Hội thoại/Điền từ/Đọc hiểu) · Viết 10 câu (Xếp câu/Điền Hán tự)',
  }),
  4: Object.freeze({
    level: 4,
    code: 'HSK 4',
    label_vi: 'HSK 4 · Trung cấp 1 (Đọc & Viết)',
    title_cn: 'HSK 3.0 四级读写模拟卷',
    reading_count: 40,
    writing_count: 15,
    total_questions: 55,
    duration_minutes: 55,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: true,
    corpus_file: 'hsk4_order_corpus.json',
    required_bytes_approx: 70000,
    sections_summary_vi: 'Đọc 40 câu (15 Điền từ + 10 Xếp đoạn A-B-C + 15 Đọc ngắn) · Viết 15 câu (10 Xếp từ + 5 Đặt câu từ khóa)',
  }),
  5: Object.freeze({
    level: 5,
    code: 'HSK 5',
    label_vi: 'HSK 5 · Trung cấp 2 (Đọc & Viết)',
    title_cn: 'HSK 3.0 五级读写模拟卷',
    reading_count: 45,
    writing_count: 10,
    total_questions: 55,
    duration_minutes: 65,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: true,
    corpus_file: 'hsk5_corpus.json',
    required_bytes_approx: 420000,
    sections_summary_vi: 'Đọc 45 câu (15 Cloze + 10 Tóm ý + 20 Đọc sâu) · Viết 10 câu (8 Xếp câu + 2 Đoạn 80 chữ)',
  }),
  6: Object.freeze({
    level: 6,
    code: 'HSK 6',
    label_vi: 'HSK 6 · Trung cấp 3 (Đọc & Viết 缩写)',
    title_cn: 'HSK 3.0 六级读写模拟卷',
    reading_count: 50,
    writing_count: 1,
    total_questions: 51,
    duration_minutes: 75,
    read_phase_minutes: 10,
    write_phase_minutes: 35,
    pass_score_100: 60,
    pass_score_200: 120,
    has_listening: false,
    requires_corpus: true,
    corpus_file: 'hsk6_corpus.json',
    required_bytes_approx: 760000,
    sections_summary_vi: 'Đọc 50 câu (10 病句 + 10 Điền cụm + 10 Điền câu + 20 Đọc sâu) · Viết 1 bài 缩写 (~400 chữ)',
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

/**
 * Transversal Design TD(k, q) index over finite field F_q (q prime, q^2 >= 100).
 * Encodes examIdx (0..99) as (a, b) in F_q^2 and picks (b + slope * a) mod q.
 * Any two distinct exams collide in AT MOST ONE slope across all disjoint slopes in F_q.
 */
function tdSlot(examIdx, slope, q) {
  const a = Math.floor(examIdx / q);
  const b = examIdx % q;
  return (b + slope * a) % q;
}

/**
 * Maps TD(k, q) residue into a slightly larger group (size >= q) while keeping
 * idx % q === residue, so collisions still ONLY occur when residues match mod q.
 */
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
// 2. STRUCTURED PINYIN & TEXT UTILITIES (ZERO RAW PINYIN LEAKS)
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

// =============================================================================
// 3. LRU CORPUS CACHE (MAX_EXAM_CORPORA = 2) + OFFLINE GRACEFUL HANDLING
// =============================================================================

const corpusCache = new Map();
const inflightCorpusLoads = new Map();

function putCorpusLru(level, payload) {
  if (corpusCache.has(level)) {
    corpusCache.delete(level);
  } else {
    while (corpusCache.size >= MAX_EXAM_CORPORA) {
      const oldestKey = corpusCache.keys().next().value;
      corpusCache.delete(oldestKey);
    }
  }
  corpusCache.set(level, payload);
}

function getCorpusLru(level) {
  if (!corpusCache.has(level)) return null;
  const val = corpusCache.get(level);
  corpusCache.delete(level);
  corpusCache.set(level, val);
  return val;
}

/**
 * Hydrate an exam corpus directly (used by Node.js unit/smoke tests or preloaded bundles).
 * Strictly enforces LRU cap MAX_EXAM_CORPORA = 2.
 */
export function hydrateExamCorpus(level, data) {
  const lv = normalizeLevel(level);
  if (lv < 4 || !data || typeof data !== 'object') {
    return false;
  }
  putCorpusLru(lv, data);
  return true;
}

export function clearExamCorpusCache() {
  corpusCache.clear();
  inflightCorpusLoads.clear();
}

export function getLoadedExamCorpusLevels() {
  return Array.from(corpusCache.keys());
}

async function resolveExamCorpus(level, opts = {}) {
  const spec = HSK3_EXAM_SPECS[level];
  if (!spec.requires_corpus) {
    return { ok: true, data: null };
  }
  if (opts && opts.corpusOverride && typeof opts.corpusOverride === 'object') {
    return { ok: true, data: opts.corpusOverride };
  }
  const cached = getCorpusLru(level);
  if (cached) {
    return { ok: true, data: cached };
  }

  const baseUrl = String(opts.baseUrl || './data/exams').replace(/\/+$/, '');
  const url = `${baseUrl}/${spec.corpus_file}`;

  if (typeof fetch !== 'function') {
    return {
      ok: false,
      error: 'OFFLINE_CORPUS_NOT_CACHED',
      level,
      requiredBytesApprox: spec.required_bytes_approx,
    };
  }

  const inflightKey = `${level}::${url}`;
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
          requiredBytesApprox: spec.required_bytes_approx,
        };
      }
      const json = await res.json();
      if (!json || typeof json !== 'object') {
        return {
          ok: false,
          error: 'OFFLINE_CORPUS_NOT_CACHED',
          level,
          requiredBytesApprox: spec.required_bytes_approx,
        };
      }
      putCorpusLru(level, json);
      return { ok: true, data: json };
    } catch {
      return {
        ok: false,
        error: 'OFFLINE_CORPUS_NOT_CACHED',
        level,
        requiredBytesApprox: spec.required_bytes_approx,
      };
    } finally {
      inflightCorpusLoads.delete(inflightKey);
    }
  })();

  inflightCorpusLoads.set(inflightKey, promise);
  return promise;
}

// =============================================================================
// 4. HISTORY STORAGE (`hancidian_hsk_exam_history_v4`) & 100-EXAM CATALOG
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

function sanitizeHistoryRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const level = Number(rec.level);
  const examNo = Number(rec.examNo);
  if (!Number.isInteger(level) || level < 1 || level > 6) return null;
  if (!Number.isInteger(examNo) || examNo < 1 || examNo > EXAMS_PER_LEVEL) return null;
  const reading100 = Math.max(0, Math.min(100, Math.round(Number(rec.reading_score_100) || 0)));
  const writing100 = Math.max(0, Math.min(100, Math.round(Number(rec.writing_score_100) || 0)));
  const total200 =
    Number.isFinite(Number(rec.total_score_200))
      ? Math.max(0, Math.min(200, Math.round(Number(rec.total_score_200))))
      : reading100 + writing100;
  const total100 =
    Number.isFinite(Number(rec.total_score_100))
      ? Math.max(0, Math.min(100, Math.round(Number(rec.total_score_100))))
      : Math.round(total200 / 2);
  return {
    id: String(rec.id || makeExamId(level, examNo)),
    level,
    examNo,
    total_score_100: total100,
    total_score_200: total200,
    reading_score_100: reading100,
    writing_score_100: writing100,
    passed: typeof rec.passed === 'boolean' ? rec.passed : total200 >= 120,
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
        passed: rec.passed,
        attempts: 1,
        last_attempted_at: rec.attempted_at,
      });
    } else {
      prev.attempts += 1;
      if (rec.total_score_100 > prev.best_score) prev.best_score = rec.total_score_100;
      if (rec.total_score_200 > prev.best_score_200) prev.best_score_200 = rec.total_score_200;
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
      title_vi: `Đề ${String(examNo).padStart(2, '0')} · ${spec.code} Đọc & Viết`,
      title_cn: `${spec.title_cn}（第${examNo}套）`,
      reading_count: spec.reading_count,
      writing_count: spec.writing_count,
      total_questions: spec.total_questions,
      duration_minutes: spec.duration_minutes,
      best_score: stat ? stat.best_score : null,
      best_score_200: stat ? stat.best_score_200 : null,
      passed: stat ? stat.passed : false,
      attempts: stat ? stat.attempts : 0,
      last_attempted_at: stat ? stat.last_attempted_at : null,
    });
  }
  return catalog;
}


// =============================================================================
// 5. POOL PREPARATION & AUTHENTIC HSK 1-4 QUESTION BUILDERS
// =============================================================================

const POS_LABELS_VI = Object.freeze({
  n: 'Danh từ',
  v: 'Động từ',
  vn: 'Danh động từ',
  a: 'Tính từ',
  ad: 'Tính từ làm trạng ngữ',
  b: 'Định từ phân biệt',
  d: 'Phó từ',
  r: 'Đại từ',
  t: 'Danh từ thời gian',
  s: 'Danh từ phương vị / nơi chốn',
  f: 'Phương vị từ',
  m: 'Số từ',
  q: 'Lượng từ',
  p: 'Giới từ',
  c: 'Liên từ',
  cc: 'Liên từ đẳng lập',
  u: 'Trợ từ',
  y: 'Trợ từ ngữ khí',
  e: 'Thán từ',
});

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

function pickDistinctDistractorEntries(target, pool, count, rng, requireUniqueVi = false) {
  const out = [];
  const usedW = new Set([target.w]);
  const usedVi = new Set([target.vi.toLowerCase()]);
  const sameFam = pool.filter((e) => e.fam === target.fam && e.w !== target.w);
  const sameLen = sameFam.filter((e) => e.w.length === target.w.length);

  const tryFrom = (source) => {
    if (!source.length || out.length >= count) return;
    const n = source.length;
    const start = Math.floor(rng() * n);
    const step = n > 7 ? 7 : 1;
    for (let k = 0; k < n && out.length < count; k++) {
      const cand = source[(start + k * step) % n];
      if (!cand || usedW.has(cand.w)) continue;
      const viLow = cand.vi.toLowerCase();
      if (requireUniqueVi && usedVi.has(viLow)) continue;
      usedW.add(cand.w);
      usedVi.add(viLow);
      out.push(cand);
    }
  };

  tryFrom(sameLen);
  tryFrom(sameFam);
  tryFrom(pool);
  return out;
}

function pickTdWord(pool, examIdx, bucketIdx, q, bucketCount) {
  const needed = bucketCount * q;
  if (pool.length >= needed) {
    const slot = tdSlot(examIdx, bucketIdx, q);
    return pool[bucketIdx * q + slot];
  }
  const slot = tdSlot(examIdx, bucketIdx, q);
  return pool[(bucketIdx * q + slot) % pool.length];
}

function makeNonIdentityShuffle(tokens, rng) {
  if (tokens.length <= 1) return tokens.slice();
  const sh = deterministicShuffle(tokens, rng);
  let same = true;
  for (let i = 0; i < tokens.length; i++) {
    if (sh[i] !== tokens[i]) {
      same = false;
      break;
    }
  }
  if (same) {
    const tmp = sh[0];
    sh[0] = sh[1];
    sh[1] = tmp;
  }
  return sh;
}

// Curated authentic sentence-order banks for HSK 1-4 Writing Part 1
const HSK1_WORD_ORDER_BANK = Object.freeze([
  { id: 'H1WO-01', tokens: ['我', '每天', '早上', '喝一杯', '热茶'], exp: 'Chủ ngữ (我) + Thời gian (每天早上) + Động từ (喝一杯) + Tân ngữ (热茶).' },
  { id: 'H1WO-02', tokens: ['他', '在学校', '学习', '汉语'], exp: 'Trạng ngữ địa điểm (在学校) đặt trước động từ (学习).' },
  { id: 'H1WO-03', tokens: ['今天', '天气', '非常', '暖和'], exp: 'Thời gian (今天) + Chủ ngữ (天气) + Phó từ mức độ (非常) + Tính từ (暖和).' },
  { id: 'H1WO-04', tokens: ['妈妈', '去超市', '买了', '很多', '水果'], exp: 'Câu liên động: 去超市 (đến siêu thị) + 买了 (mua) + 很多水果.' },
  { id: 'H1WO-05', tokens: ['我的', '好朋友', '明年', '想来', '中国旅游'], exp: 'Chủ ngữ (我的好朋友) + Thời gian (明年) + Động từ năng nguyện (想来) + Mục đích (中国旅游).' },
  { id: 'H1WO-06', tokens: ['桌子上', '放着', '两本', '中文', '词典'], exp: 'Câu tồn hiện: Địa điểm (桌子上) + 放着 + Số lượng (两本) + Danh từ (中文词典).' },
  { id: 'H1WO-07', tokens: ['请你', '明天', '上午九点', '来我', '办公室'], exp: 'Câu cầu khiến 请你 + Thời gian (明天上午九点) + Động từ (来我办公室).' },
  { id: 'H1WO-08', tokens: ['妹妹', '特别', '喜欢', '吃妈妈做的', '面条'], exp: 'Chủ ngữ (妹妹) + Phó từ (特别) + 喜欢 + 吃妈妈做的面条.' },
  { id: 'H1WO-09', tokens: ['爸爸', '每天晚上', '都看', '半小时', '报纸'], exp: 'Chủ ngữ + Thời gian (每天晚上) + 都看 + Thời lượng (半小时) + Tân ngữ (报纸).' },
  { id: 'H1WO-10', tokens: ['这家', '小饭馆的', '米饭和菜', '都很', '好吃'], exp: 'Chủ ngữ (这家小饭馆的米饭和菜) + 都很 + Tính từ (好吃).' },
  { id: 'H1WO-11', tokens: ['我们', '星期天', '一起去', '公园', '散步吧'], exp: 'Chủ ngữ + Thời gian (星期天) + 一起去 + 公园散步吧.' },
  { id: 'H1WO-12', tokens: ['王老师', '正在', '教室里', '给学生', '上课'], exp: 'Tiếp diễn: 正在 + Địa điểm (教室里) + 给学生 + 上课.' },
  { id: 'H1WO-13', tokens: ['昨天', '下午', '外面', '下了', '一场大雨'], exp: 'Thời gian (昨天下午) + Địa điểm (外面) + 下了 + 一场大雨.' },
  { id: 'H1WO-14', tokens: ['哥哥', '坐地铁', '去公司', '只要', '二十分钟'], exp: 'Phương tiện (坐地铁) đặt trước động từ 去公司.' },
  { id: 'H1WO-15', tokens: ['我', '还没有', '看过', '那部', '新电影'], exp: 'Phủ định kinh nghiệm: 还没有 + Động từ + 过 + Tân ngữ (那部新电影).' },
  { id: 'H1WO-16', tokens: ['图书馆', '离我们', '宿舍', '非常', '近'], exp: 'Cấu trúc khoảng cách: A 离 B + Phó từ (非常) + 近/远.' },
  { id: 'H1WO-17', tokens: ['姐姐', '会说', '一点儿', '英语和', '汉语'], exp: 'Động từ năng nguyện 会 + Động từ 说 + 一点儿 + Tân ngữ.' },
  { id: 'H1WO-18', tokens: ['小猫', '安静地', '躺在', '椅子下面', '睡觉'], exp: 'Chủ ngữ (小猫) + Trạng ngữ (安静地) + 躺在椅子下面 + 睡觉.' },
  { id: 'H1WO-19', tokens: ['这件', '白色的', '衬衫', '多少钱', '一件'], exp: 'Hỏi giá tiền: 这件白色的衬衫 + 多少钱一件.' },
  { id: 'H1WO-20', tokens: ['同学们', '都认识', '这位', '新来的', '男老师'], exp: 'Chủ ngữ (同学们) + 都认识 + Định ngữ (这位新来的) + 男老师.' },
  { id: 'H1WO-21', tokens: ['你', '能帮我', '开一下', '窗户', '吗'], exp: 'Câu nhờ vả lịch sự: 你能帮我 + 开一下窗户 + 吗.' },
  { id: 'H1WO-22', tokens: ['我', '晚上十点', '以前', '必须', '回到家'], exp: 'Thời gian (晚上十点以前) + 必须 + 回到家.' },
  { id: 'H1WO-23', tokens: ['奶奶', '今年', '已经', '七十五', '岁了'], exp: 'Nói tuổi: Chủ ngữ (奶奶) + 今年已经 + 七十五岁了.' },
  { id: 'H1WO-24', tokens: ['他们', '在咖啡店', '一边喝茶', '一边', '聊天'], exp: 'Cấu trúc đồng thời: 一边…一边… đặt sau địa điểm 在咖啡店.' },
  { id: 'H1WO-25', tokens: ['手机', '不在', '书包里', '在床头', '放着'], exp: 'Phủ định vị trí 不在书包里, vế sau nêu vị trí thật 在床头放着.' },
]);

const HSK2_WORD_ORDER_BANK = Object.freeze([
  { id: 'H2WO-01', tokens: ['今天', '比昨天', '冷了', '好几度'], exp: 'Câu so sánh chữ 比: A + 比 + B + Tính từ + Bổ ngữ chênh lệch (好几度).' },
  { id: 'H2WO-02', tokens: ['因为', '路上堵车', '所以我', '迟到了', '十分钟'], exp: 'Câu nhân quả: 因为 + Nguyên nhân + 所以 + Kết quả.' },
  { id: 'H2WO-03', tokens: ['她', '已经', '在北京', '工作了', '三年多了'], exp: 'Bổ ngữ thời lượng + 了 kép: 在北京工作了三年多了.' },
  { id: 'H2WO-04', tokens: ['房间里', '打扫得', '又干净', '又整齐'], exp: 'Bổ ngữ trạng thái 得 kết hợp cấu trúc song song 又…又….' },
  { id: 'H2WO-05', tokens: ['请你', '帮我把', '这封信', '寄给', '张经理'], exp: 'Câu chữ 把: 帮我 + 把 + Tân ngữ (这封信) + 寄给张经理.' },
  { id: 'H2WO-06', tokens: ['虽然', '雨下得很大', '但是大家', '还是按时', '到了'], exp: 'Câu chuyển ngoặt: 虽然…但是… (tuy mưa to nhưng mọi người vẫn đến đúng giờ).' },
  { id: 'H2WO-07', tokens: ['弟弟', '跑步', '跑得', '比我快', '得多'], exp: 'So sánh trình độ: 跑得 + 比我快得多.' },
  { id: 'H2WO-08', tokens: ['下课以后', '我打算', '先去食堂', '吃午饭'], exp: 'Trình tự thời gian: 下课以后 + 我打算 + 先去食堂吃午饭.' },
  { id: 'H2WO-09', tokens: ['这双', '黑色的皮鞋', '穿着', '特别', '舒服'], exp: 'Động từ + 着 diễn tả trạng thái kèm đánh giá 穿着特别舒服.' },
  { id: 'H2WO-10', tokens: ['医生', '让爷爷', '每天早上', '多喝水', '少吃盐'], exp: 'Câu kiêm ngữ chữ 让: 医生让爷爷 + 每天早上多喝水少吃盐.' },
  { id: 'H2WO-11', tokens: ['门口', '站着', '一位', '穿红衣服的', '姑娘'], exp: 'Câu tồn hiện: Địa điểm (门口) + 站着 + 一位穿红衣服的姑娘.' },
  { id: 'H2WO-12', tokens: ['我', '对中国的', '传统音乐', '非常', '感兴趣'], exp: 'Cấu trúc cố định: 对…感兴趣 (rất hứng thú với…).' },
  { id: 'H2WO-13', tokens: ['快要', '考试了', '同学们都在', '认真', '复习'], exp: 'Sắp diễn ra: 快要…了 + vế hành động chuẩn bị.' },
  { id: 'H2WO-14', tokens: ['哥哥', '送给我', '一块', '非常漂亮的', '手表'], exp: 'Câu hai tân ngữ: 送给 + Tân ngữ gián tiếp (我) + Tân ngữ trực tiếp (一块非常漂亮的手表).' },
  { id: 'H2WO-15', tokens: ['你', '听懂了', '老师刚才', '讲的那个', '故事吗'], exp: 'Bổ ngữ kết quả 听懂了 + Định ngữ dài 老师刚才讲的那个 + 故事吗.' },
  { id: 'H2WO-16', tokens: ['从我家', '到火车站', '骑自行车', '大约要', '一刻钟'], exp: 'Cấu trúc 从 A 到 B + Phương tiện (骑自行车) + Thời gian (大约要一刻钟).' },
  { id: 'H2WO-17', tokens: ['外面', '刮大风了', '你出门前', '别忘了', '带外套'], exp: 'Lời nhắc nhở: 别忘了 + Động từ (带外套).' },
  { id: 'H2WO-18', tokens: ['这本小说', '越看', '越觉得', '有意思'], exp: 'Cấu trúc 越 A 越 B diễn tả mức độ tăng dần.' },
  { id: 'H2WO-19', tokens: ['小李', '刚搬进', '新公寓', '还没来得及', '买家具'], exp: 'Phó từ 刚 + Động từ, vế sau 还没来得及 (chưa kịp).' },
  { id: 'H2WO-20', tokens: ['旅游旺季', '酒店房间', '最好提前', '半个月', '预订'], exp: 'Khuyên nhủ 最好提前 + Thời gian (半个月) + 预订.' },
  { id: 'H2WO-21', tokens: ['经理', '看完报告后', '满意地', '点了', '点头'], exp: 'Hành động liên tiếp 看完报告后 + Trạng ngữ (满意地) + 点了点头.' },
  { id: 'H2WO-22', tokens: ['这道题', '没有我想象的', '那么', '难做'], exp: 'So sánh không bằng: A + 没有 + B + 那么 + Tính từ.' },
  { id: 'H2WO-23', tokens: ['姐姐', '一边听音乐', '一边在厨房', '准备', '晚饭'], exp: 'Cấu trúc 一边…一边… diễn tả hai việc làm song song.' },
  { id: 'H2WO-24', tokens: ['如果明天', '不下雨', '我们就去', '郊外', '爬山'], exp: 'Câu điều kiện giả thiết 如果…就….' },
  { id: 'H2WO-25', tokens: ['奶奶', '戴上老花镜', '仔细地', '读着', '孙子的来信'], exp: 'Liên động 戴上老花镜 + Trạng ngữ 仔细地 + 读着孙子的来信.' },
]);

const HSK3_WORD_ORDER_BANK = Object.freeze([
  { id: 'H3WO-01', tokens: ['除了', '汉语以外', '小陈还会说', '流利的', '日语'], exp: 'Cấu trúc bổ sung: 除了…以外，…还…' },
  { id: 'H3WO-02', tokens: ['他', '把那份', '重要合同', '仔细检查了', '好几遍'], exp: 'Câu chữ 把 kèm bổ ngữ động lượng 好几遍 đặt cuối câu.' },
  { id: 'H3WO-03', tokens: ['我放在', '桌上的雨伞', '被同事', '不小心', '拿错了'], exp: 'Câu bị động chữ 被: Chủ ngữ + 被 + Tác nhân (同事) + 不小心 + 拿错了.' },
  { id: 'H3WO-04', tokens: ['这家餐厅', '不但环境', '十分优雅', '而且服务', '也很周到'], exp: 'Cấu trúc tăng tiến: 不但…而且….' },
  { id: 'H3WO-05', tokens: ['只要', '每天坚持', '锻炼半小时', '身体就会', '越来越健康'], exp: 'Câu điều kiện đủ: 只要…就….' },
  { id: 'H3WO-06', tokens: ['无论', '遇到什么困难', '他都能', '保持乐观的', '心态'], exp: 'Điều kiện vô điều kiện: 无论…都….' },
  { id: 'H3WO-07', tokens: ['关于', '下个月的', '出差安排', '大家还有', '什么建议吗'], exp: 'Giới từ 关于 đưa chủ đề lên đầu câu trước mệnh đề hỏi.' },
  { id: 'H3WO-08', tokens: ['经过', '三个月的努力', '她终于', '通过了', '汉语考试'], exp: 'Giới từ 经过 nêu quá trình, kết hợp phó từ 终于 (cuối cùng đã).' },
  { id: 'H3WO-09', tokens: ['那位老人', '虽然头发', '全白了', '但是精神', '依然很好'], exp: 'Chuyển ngoặt 虽然…但是… kết hợp phó từ 依然.' },
  { id: 'H3WO-10', tokens: ['我', '差点儿', '就把护照', '忘在', '出租车上了'], exp: 'Phó từ 差点儿 (suýt chút nữa) + 就把…忘在….' },
  { id: 'H3WO-11', tokens: ['为了', '按时完成', '毕业论文', '他最近', '天天泡在图书馆'], exp: 'Mục đích 为了… đặt đầu câu làm trạng ngữ.' },
  { id: 'H3WO-12', tokens: ['这个', '历史博物馆', '免费向', '所有市民', '开放'], exp: 'Cấu trúc 免费向…开放 (mở cửa miễn phí cho…).' },
  { id: 'H3WO-13', tokens: ['一到', '周末假期', '这条老街', '就挤满了', '各地游客'], exp: 'Cấu trúc 一…就… (hễ đến cuối tuần là chật kín du khách).' },
  { id: 'H3WO-14', tokens: ['经理', '根据客户的', '实际反馈', '修改了', '设计方案'], exp: 'Giới từ 根据 (căn cứ vào) đặt trước động từ 修改了.' },
  { id: 'H3WO-15', tokens: ['她', '宁可自己', '多花点时间', '也不愿意', '敷衍了事'], exp: 'Cấu trúc lựa chọn 宁可…也不… (thà… chứ không chịu…).' },
  { id: 'H3WO-16', tokens: ['只有', '多听多说', '口语表达能力', '才能迅速', '提高'], exp: 'Điều kiện cần: 只有…才….' },
  { id: 'H3WO-17', tokens: ['随着', '天气变冷', '公园里的', '银杏叶', '渐渐变黄了'], exp: 'Cấu trúc 随着… diễn tả sự biến đổi song hành.' },
  { id: 'H3WO-18', tokens: ['小李', '一边整理笔记', '一边认真', '回忆老师', '讲过的重点'], exp: 'Song song 一边…一边… kèm định ngữ 老师讲过的.' },
  { id: 'H3WO-19', tokens: ['比起', '热闹的商场', '我更喜欢', '周末去', '安静的书店'], exp: 'So sánh lựa chọn: 比起 A，我更喜欢 B.' },
  { id: 'H3WO-20', tokens: ['尽管', '工作很忙', '王阿姨依然', '每周抽空', '去陪父母吃饭'], exp: 'Nhượng bộ 尽管…依然….' },
  { id: 'H3WO-21', tokens: ['这趟高铁', '比普通列车', '节省了', '将近一半的', '时间'], exp: 'So sánh chữ 比 với động từ 节省了 và tân ngữ 将近一半的时间.' },
  { id: 'H3WO-22', tokens: ['同学们', '把教室的', '桌椅摆放得', '整整齐齐'], exp: 'Câu chữ 把 kết hợp bổ ngữ trạng thái 得 + 整整齐齐.' },
  { id: 'H3WO-23', tokens: ['既然', '已经答应了', '别人的请求', '就应该', '尽力做到'], exp: 'Suy luận từ sự việc đã rồi: 既然…就….' },
  { id: 'H3WO-24', tokens: ['那场', '精彩的演出', '给观众们', '留下了', '难忘的回忆'], exp: 'Cấu trúc 给…留下了… (để lại cho ai kỷ niệm khó quên).' },
  { id: 'H3WO-25', tokens: ['老师', '耐心地帮我', '指出了', '这篇作文里的', '语法错误'], exp: 'Trạng ngữ 耐心地 + 帮我 + 指出了 + Tân ngữ.' },
]);

const HSK4_WORD_ORDER_BANK = Object.freeze([
  { id: 'H4WO-01', tokens: ['无论', '市场环境', '如何变化', '企业都必须', '坚守产品品质'], exp: 'Cấu trúc 无论…都…: Dù môi trường thay đổi thế nào, doanh nghiệp vẫn phải giữ chất lượng.' },
  { id: 'H4WO-02', tokens: ['随着', '数字阅读的普及', '传统纸质书店', '也在积极探索', '转型之路'], exp: 'Cụm giới từ 随着… làm bối cảnh đầu câu + Chủ ngữ + Vị ngữ.' },
  { id: 'H4WO-03', tokens: ['她', '凭借扎实的', '专业功底', '顺利通过了', '这家公司的终面'], exp: 'Giới từ 凭借 (dựa vào) đứng trước động từ chính 顺利通过了.' },
  { id: 'H4WO-04', tokens: ['这项', '新推出的政策', '极大缓解了', '年轻人的', '住房压力'], exp: 'Chủ ngữ (这项新推出的政策) + 极大缓解了 + Tân ngữ (年轻人的住房压力).' },
  { id: 'H4WO-05', tokens: ['与其', '抱怨机会太少', '不如静下心来', '不断提升', '自身能力'], exp: 'Cấu trúc so sánh lựa chọn 与其…不如… (thay vì… chi bằng…).' },
  { id: 'H4WO-06', tokens: ['尽管', '筹备过程中', '困难重重', '活动最终还是', '取得了圆满成功'], exp: 'Nhượng bộ 尽管…还是… kèm cụm cố định 取得圆满成功.' },
  { id: 'H4WO-07', tokens: ['养成', '定期复盘的习惯', '有助于我们', '避免重复犯', '同样的错误'], exp: 'Cụm động từ làm chủ ngữ + 有助于 + Mệnh đề kết quả.' },
  { id: 'H4WO-08', tokens: ['他', '把多年来', '收集的邮票', '按照年代顺序', '整齐地分类保存'], exp: 'Câu chữ 把 + Phương thức 按照年代顺序 + Trạng ngữ 整齐地 + Động từ.' },
  { id: 'H4WO-09', tokens: ['只有', '充分尊重', '消费者权益', '品牌才能赢得', '长久的社会信赖'], exp: 'Điều kiện cần 只有…才能….' },
  { id: 'H4WO-10', tokens: ['那座', '始建于明代的古桥', '已被列为', '省级重点', '文物保护单位'], exp: 'Câu bị động văn viết 已被列为 (đã được xếp vào diện…).' },
  { id: 'H4WO-11', tokens: ['在', '全班同学的', '共同努力下', '这次公益义卖', '筹集到了不少善款'], exp: 'Cấu trúc bối cảnh 在…的努力下 đứng đầu câu.' },
  { id: 'H4WO-12', tokens: ['这份', '详细的调研报告', '客观指出了', '当前物流环节中', '存在的漏洞'], exp: 'Chủ ngữ + Trạng ngữ 客观 + Động từ 指出了 + Tân ngữ dài.' },
  { id: 'H4WO-13', tokens: ['即使', '工作日程', '再紧张', '也不要忽略', '与家人的日常沟通'], exp: 'Giả thiết nhượng bộ 即使…也….' },
  { id: 'H4WO-14', tokens: ['良好的', '第一印象', '往往源于', '得体的谈吐与', '真诚的礼貌细节'], exp: 'Động từ văn viết 源于 (bắt nguồn từ) nối chủ ngữ và cụm danh từ song song.' },
  { id: 'H4WO-15', tokens: ['由于', '航班受大雾影响', '临时延误', '会议不得不推迟到', '明天上午举行'], exp: 'Nhân quả 由于… + 不得不 (đành phải) + 推迟到…举行.' },
  { id: 'H4WO-16', tokens: ['学习一门外语', '不仅能拓宽', '职业发展空间', '更能让人体会', '多元文化魅力'], exp: 'Tăng tiến 不仅…更能….' },
  { id: 'H4WO-17', tokens: ['针对', '居民反映的', '夜间噪音问题', '社区居委会迅速', '制定了整改措施'], exp: 'Giới từ 针对 (nhắm vào vấn đề) mở đầu câu.' },
  { id: 'H4WO-18', tokens: ['越来越多的人', '开始选择', '骑自行车或坐地铁', '等低碳方式', '日常通勤'], exp: 'Xu hướng 越来越多的人 + 开始选择 + Phương thức + Động từ 通勤.' },
  { id: 'H4WO-19', tokens: ['这次', '跨界艺术展览', '将传统水墨画与', '现代数字光影', '巧妙地融合在了一起'], exp: 'Giới từ 将 (bản văn viết của 把) + A 与 B + 融合在了一起.' },
  { id: 'H4WO-20', tokens: ['父母的', '耐心倾听', '比一味严格说教', '更容易打开', '青少年的心扉'], exp: 'So sánh chữ 比: A + 比 + B + 更容易打开心扉.' },
  { id: 'H4WO-21', tokens: ['为了', '保护湿地生态', '当地政府决定', '暂停河岸周边的', '商业开发项目'], exp: 'Mục đích 为了… + Chủ ngữ 当地政府 + 决定暂停….' },
  { id: 'H4WO-22', tokens: ['他', '之所以主动', '放弃高薪职位', '是因为想回乡', '陪伴年迈的父母'], exp: 'Cấu trúc giải thích nguyên nhân 之所以…是因为….' },
  { id: 'H4WO-23', tokens: ['经过', '长达半年的', '反复测试', '这款节能家电', '终于达到了国家标准'], exp: '经过 + Quá trình dài + 终于达到了 + Tiêu chuẩn.' },
  { id: 'H4WO-24', tokens: ['合理分配', '工作与休息时间', '既能提高办事效率', '又有助于保持', '身心健康'], exp: 'Song song 既能…又有助于….' },
  { id: 'H4WO-25', tokens: ['据气象部门', '最新预报显示', '本周末北方大部分地区', '将迎来一次', '明显降温过程'], exp: 'Cấu trúc báo chí 据…显示 mở đầu câu.' },
  { id: 'H4WO-26', tokens: ['面对', '突如其来的挑战', '唯有冷静分析局势', '才能找到', '切实可行的对策'], exp: '面对… + 唯有…才能… (chỉ có… mới có thể…).' },
  { id: 'H4WO-27', tokens: ['这家', '百年老茶馆', '至今仍然保留着', '清晨手工炒茶的', '传统技艺'], exp: 'Phó từ 至今仍然 (đến nay vẫn còn) + 保留着 + Tân ngữ.' },
  { id: 'H4WO-28', tokens: ['志愿者们', '利用周末时间', '免费为社区老人', '讲解智能手机的', '防诈骗知识'], exp: '利用… + 免费为… + 讲解 + Tân ngữ.' },
  { id: 'H4WO-29', tokens: ['除了', '价格因素之外', '售后服务质量', '也是顾客做决定时的', '重要参考指标'], exp: '除了…之外，…也是….' },
  { id: 'H4WO-30', tokens: ['这场', '深入浅出的科普讲座', '激发了许多中学生', '探索宇宙奥秘的', '浓厚兴趣'], exp: 'Cấu trúc 激发了…的浓厚兴趣 (khơi dậy niềm hứng thú sâu sắc).' },
  { id: 'H4WO-31', tokens: ['在团队协作中', '及时坦诚地沟通', '能够有效消除', '彼此之间的', '误解与隔阂'], exp: 'Địa điểm trừu tượng 在…中 + Chủ ngữ + 能够有效消除….' },
  { id: 'H4WO-32', tokens: ['这座', '新建的城市图书馆', '以其宽敞明亮的', '阅读空间', '吸引了大批市民'], exp: 'Giới từ 以 (bằng / nhờ vào) + 吸引了大批市民.' },
  { id: 'H4WO-33', tokens: ['与其说', '他运气特别好', '不如说他平时', '做好了充分的', '准备与积累'], exp: 'Cấu trúc 与其说 A 不如说 B (thà nói là B còn hơn là A).' },
  { id: 'H4WO-34', tokens: ['长期熬夜', '不仅会影响', '次日的工作专注力', '还会对心血管健康', '造成潜在危害'], exp: '不仅会…还会对…造成危害.' },
  { id: 'H4WO-35', tokens: ['通过', '实地走访农户', '科研人员掌握了', '当地土壤改良的', '第一手资料'], exp: 'Phương thức 通过… + 掌握了 + 第一手资料.' },
  { id: 'H4WO-36', tokens: ['那位', '经验丰富的老工匠', '毫无保留地把', '毕生绝活传授给了', '年轻徒弟们'], exp: 'Trạng ngữ 毫无保留地 + 把…传授给了….' },
  { id: 'H4WO-37', tokens: ['虽然', '两地相隔千里', '但便捷的高铁网络', '让周末往返探亲', '成为了日常现实'], exp: 'Chuyển ngoặt 虽然…但… + 让…成为现实.' },
  { id: 'H4WO-38', tokens: ['每逢', '传统中秋佳节', '一家人围坐赏月', '品茶吃月饼', '显得格外温馨'], exp: '每逢… (mỗi dịp lễ) + hoạt động + 显得格外温馨.' },
  { id: 'H4WO-39', tokens: ['只有', '坚持理性消费', '才不会在促销季里', '买回一堆闲置的', '无用商品'], exp: '只有…才不会… (chỉ có tiêu dùng lý trí mới không mua thừa đồ vô dụng).' },
  { id: 'H4WO-40', tokens: ['这部', '取材于真实经历的电影', '用克制温暖的镜头', '打动了无数观众的', '内心深处'], exp: 'Chủ ngữ + 用…镜头 + 打动了…内心深处.' },
  { id: 'H4WO-41', tokens: ['学校', '决定自本学期起', '每周增设两节', '户外自然观察', '实践课程'], exp: 'Thời điểm bắt đầu 自本学期起 đặt trước động từ 增设.' },
  { id: 'H4WO-42', tokens: ['无论', '事业取得多大成就', '都应当保持谦逊', '真诚对待身边的', '每一位伙伴'], exp: '无论…都应当….' },
  { id: 'H4WO-43', tokens: ['相比于', '追求一时的高分', '培养终身阅读习惯', '对孩子的长远成长', '更具深远意义'], exp: 'So sánh 相比于 A，B 对…更具深远意义.' },
  { id: 'H4WO-44', tokens: ['博物馆', '通过高清数字复原', '让沉睡千年的', '敦煌壁画在屏幕上', '重新焕发光彩'], exp: '通过… + 让…重新焕发光彩.' },
  { id: 'H4WO-45', tokens: ['面对', '客户的合理质疑', '客服团队迅速核实', '并给出了诚恳透明的', '解决方案'], exp: '面对… + 迅速核实并给出了…解决方案.' },
  { id: 'H4WO-46', tokens: ['只要', '各部门密切配合', '这个复杂的研发项目', '一定能够如期', '顺利交付'], exp: '只要…一定能够如期顺利交付.' },
  { id: 'H4WO-47', tokens: ['近年来', '越来越多的青年设计师', '从古老非遗技艺中', '汲取灵感打造出', '时尚国潮好物'], exp: '从…中汲取灵感 (chắt lọc cảm hứng từ…).' },
  { id: 'H4WO-48', tokens: ['保持', '适度规律的有氧运动', '既能释放工作压力', '又能显著改善', '晚间的睡眠质量'], exp: '既能…又能显著改善….' },
  { id: 'H4WO-49', tokens: ['他在', '演讲结束之前', '用一段幽默的故事', '总结了整场报告的', '核心观点'], exp: 'Thời gian 在演讲结束之前 + 用…总结了….' },
  { id: 'H4WO-50', tokens: ['既然', '大家已经就方案', '达成了基本共识', '我们明天一早就', '正式启动执行'], exp: '既然…就… kèm cụm cố định 就…达成共识.' },
  { id: 'H4WO-51', tokens: ['那条', '改造后的河滨绿道', '不仅景色宜人', '而且串联起了', '沿线多个居民社区'], exp: '不仅…而且串联起了….' },
  { id: 'H4WO-52', tokens: ['阅读', '不同领域的经典著作', '能够帮助我们', '跳出单一思维局限', '看清事物本质'], exp: '能够帮助我们 + 跳出局限 + 看清本质.' },
  { id: 'H4WO-53', tokens: ['由于', '前期准备工作', '做得非常充分', '整场国际学术论坛', '进行得井然有序'], exp: '由于… + 进行得井然有序.' },
  { id: 'H4WO-54', tokens: ['比起', '盲目跟风创业', '先在行业一线', '踏实积累实战经验', '显然更加稳妥'], exp: '比起 A，B 显然更加稳妥.' },
  { id: 'H4WO-55', tokens: ['这支', '年轻的志愿救援队', '冒着倾盆大雨', '连夜将急需物资', '送到了受灾村镇'], exp: '冒着… + 连夜将…送到了….' },
  { id: 'H4WO-56', tokens: ['学会', '合理拒绝超出能力', '范围的额外请求', '其实是职场成熟的', '重要标志之一'], exp: '学会… + 其实是…的重要标志之一.' },
  { id: 'H4WO-57', tokens: ['随着', '新能源汽车电池技术', '不断突破升级', '长途自驾出行的', '续航焦虑大幅减轻'], exp: '随着… + 续航焦虑大幅减轻.' },
  { id: 'H4WO-58', tokens: ['真正', '持久的深厚友谊', '经得起岁月考验', '不会因距离遥远而', '轻易变淡'], exp: '经得起…考验 + 不会因…而….' },
  { id: 'H4WO-59', tokens: ['医生提醒', '换季气温波动较大', '老人与儿童应当', '及时增添衣物预防', '呼吸道感冒'], exp: 'Chủ ngữ 医生提醒 + Mệnh đề lời khuyên.' },
  { id: 'H4WO-60', tokens: ['为了', '让传统文化走进校园', '当地非遗传承人', '定期受邀前来开设', '手工剪纸体验课'], exp: '为了… + 受邀前来开设….' },
]);

/**
 * Generates an authentic POS-aware contextual sentence for an HSK 1-4 word with a blank `（   ）`
 * or highlighted usage without ever leaking the target word or raw Pinyin.
 */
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
    if (fam === 't') {
      const frames = [
        `我们约好了（   ）在图书馆门口见面，请你别迟到。`,
        `他打算（   ）去拜访那位好久不见的老同学。`,
        `（   ）天气凉快些，我们再去公园散步吧。`,
      ];
      return frames[variantIdx % frames.length];
    }
    if (fam === 's') {
      const frames = [
        `往（   ）走大约两百米，就能看见那家有名的书店了。`,
        `大家把行李先放在（   ），休息几分钟再出发。`,
        `从（   ）看出去，整座城市的夜景格外迷人。`,
      ];
      return frames[variantIdx % frames.length];
    }
    if (fam === 'd') {
      const frames = [
        `他平时工作（   ）认真负责，深受同事们信任。`,
        `这件事我（   ）听说过，只是还不了解全部细节。`,
        `明天（   ）要出发了，大家今晚早点休息吧。`,
      ];
      return frames[variantIdx % frames.length];
    }
    const frames = [
      `在下面的句子里，填入“（   ）”最符合语境与语法习惯。`,
      `听完对方的解释，他立刻明白了这里应该使用“（   ）”。`,
    ];
    return frames[variantIdx % frames.length];
  }

  // Level 3-4 richer contextual frames
  if (fam === 'n') {
    const frames = [
      `在这次专题讨论会上，大家重点围绕“（   ）”提出了多项切实可行的建议。`,
      `经过多方仔细比较，团队最终选定了与这一（   ）最匹配的落地方案。`,
      `无论在日常学习还是职场沟通中，正确理解这一（   ）都大有裨益。`,
      `这篇报刊评论结合最新数据，深入剖析了当代社会中（   ）的变化趋势。`,
    ];
    return frames[variantIdx % frames.length];
  }
  if (fam === 'v') {
    const frames = [
      `面对突如其来的变化，团队成员没有慌乱，而是迅速商量对策加以（   ）。`,
      `导师在批注里特别提醒我们，写报告前应当先结合真实案例认真（   ）。`,
      `只要各方坦诚交流、密切配合，这个困扰已久的难题一定能够顺利（   ）。`,
      `多年坚持这一习惯，不仅开阔了她的视野，也促使她学会更加理性地（   ）。`,
    ];
    return frames[variantIdx % frames.length];
  }
  if (fam === 'a') {
    const frames = [
      `尽管外部条件十分有限，但这份设计稿的整体思路依然显得格外（   ）。`,
      `老前辈处理突发状况时的表现非常（   ），让在场所有年轻人都佩服不已。`,
      `相比以往繁琐的流程，升级后的线上办理方式明显更加（   ），省时省力。`,
      `读者普遍评价这本书的语言既生动又（   ），读起来毫不枯燥。`,
    ];
    return frames[variantIdx % frames.length];
  }
  if (fam === 'd') {
    const frames = [
      `虽然前期遇到了几次波折，但项目进度（   ）按原定节点顺利推进。`,
      `她做事一向细致严谨，（   ）不会在关键数据核对上敷衍了事。`,
      `听到这个令人振奋的好消息，会议室里（   ）响起了热烈的掌声。`,
    ];
    return frames[variantIdx % frames.length];
  }
  const frames = [
    `结合前后分句的逻辑衔接关系，空格处填入“（   ）”最为恰当自然。`,
    `在正式书面表达中，此处选用“（   ）”能使整句话语义更严密顺畅。`,
  ];
  return frames[variantIdx % frames.length];
}

function buildMiniDialogueOrShortReading(entry, level, distractors, rng, qIdx) {
  const showPy = level <= 2;
  const wordDisplay = showPy ? `${entry.w} ${wrapPy(entry.py)}` : entry.w;
  const posVi = POS_LABELS_VI[entry.pos] || 'Từ vựng trọng tâm';

  if (level === 1) {
    // Mini dialogue matching meaning / practical response
    const dlgTemplates = [
      `A：请问，“${wordDisplay}”在日常生活里是什么意思？\nB：这个词常用来表达“______”。`,
      `A：老师，我在课本里看见“${wordDisplay}”这个词。\nB：记住了，它对应的越南语核心意思是“______”。`,
      `A：这句对话里的关键词是“${wordDisplay}”。\nB：明白了，它的准确含义是“______”。`,
    ];
    const prompt = dlgTemplates[qIdx % dlgTemplates.length];
    const mcq = buildMcqOptions(
      entry.vi,
      distractors.map((d) => d.vi),
      rng
    );
    return {
      prompt,
      ...mcq,
      explanation_vi: `Từ “${entry.w}” ${wrapPy(entry.py)} (${posVi}) có nghĩa chuẩn là “${entry.vi}”.`,
    };
  }

  if (level === 2) {
    const shortTemplates = [
      `小王今天复习汉语时重点记下了“${wordDisplay}”，他发现这个词在日常交流中非常实用，并且专门查了词典确认它的准确意思。根据短文，小王学到的这个词核心含义是什么？`,
      `林老师在课堂上提醒大家，阅读短对话时如果遇到“${wordDisplay}”，一定要准确把握它的意思，这样才不会误解说话人的想法。文中“${wordDisplay}”指的是什么？`,
      `张明和朋友聊天时多次提到了“${wordDisplay}”，刚学汉语不久的弟弟听完赶紧记在生词本上。这个关键词最准确的意思是哪一项？`,
    ];
    const prompt = shortTemplates[qIdx % shortTemplates.length];
    const mcq = buildMcqOptions(
      entry.vi,
      distractors.map((d) => d.vi),
      rng
    );
    return {
      prompt,
      ...mcq,
      explanation_vi: `Từ HSK 2 “${entry.w}” ${wrapPy(entry.py)} (${posVi}) mang nghĩa “${entry.vi}”.`,
    };
  }

  // Level 3-4 short contextual inference (asking which word best fits the Vietnamese/Chinese semantic summary)
  const frames = [
    `阅读下面这段简短说明，选出与描述完全吻合的汉语词汇：\n“某位同学正在整理 HSK ${level} 核心笔记，他需要找一个词性为「${posVi}」、核心含义表示「${entry.vi}」的标准汉语词汇。”`,
    `在撰写一篇中文短文时，作者想用准确的 HSK ${level} 词汇表达“${entry.vi}”（${posVi}）这一概念。下面四个选项中，最贴切的一项是？`,
    `情景阅读：两位同事正在核对中越双语会议纪要，需要将越南语要点“${entry.vi}”（${posVi}）准确还原为地道中文词条，应当选用哪一项？`,
  ];
  const prompt = frames[qIdx % frames.length];
  const mcq = buildMcqOptions(
    entry.w,
    distractors.map((d) => d.w),
    rng
  );
  return {
    prompt,
    ...mcq,
    explanation_vi: `“${entry.w}” ${wrapPy(entry.py)} (${posVi}) khớp chính xác với nghĩa “${entry.vi}”.`,
  };
}

function buildHsk1To3Exam(level, examNo) {
  const spec = HSK3_EXAM_SPECS[level];
  const examIdx = examNo - 1;
  const pool = getNormalizedPool(level);
  const rng = createMulberry32(fnv1a32(`hancidian_v4_hsk${level}_exam_${examNo}`));

  // Transversal Design prime per level:
  // HSK 1: k=20, q=23 (460 <= 506) -> min pairwise diff 95.0%
  // HSK 2: k=25, q=29 (725 <= 750) -> min pairwise diff 96.0%
  // HSK 3: k=30, q=31 (930 <= 953) -> min pairwise diff 96.67%
  const qPrime = level === 1 ? 23 : level === 2 ? 29 : 31;
  const rCount = spec.reading_count;

  const readingWords = [];
  const usedInReading = new Set();
  for (let i = 0; i < rCount; i++) {
    const entry = pickTdWord(pool, examIdx, i, qPrime, rCount);
    readingWords.push(entry);
    usedInReading.add(entry.w);
  }

  const questions = [];
  let qNum = 0;

  const p1End = level === 1 ? 7 : level === 2 ? 8 : 10;
  const p2End = level === 1 ? 14 : level === 2 ? 17 : 20;

  // --- READING SECTION ---
  for (let i = 0; i < rCount; i++) {
    qNum += 1;
    const entry = readingWords[i];
    const qRng = createMulberry32(fnv1a32(`L${level}_E${examNo}_R${i}_${entry.w}`));
    const posVi = POS_LABELS_VI[entry.pos] || 'Từ vựng';

    if (i < p1End) {
      // Part 1: Meaning / Context Recognition
      const distractors = pickDistinctDistractorEntries(entry, pool, 3, qRng, true);
      if (level <= 2) {
        const prompt = `Chọn nghĩa tiếng Việt chính xác nhất cho từ HSK ${level}: “${entry.w}” ${wrapPy(entry.py)}`;
        const mcq = buildMcqOptions(
          entry.vi,
          distractors.map((d) => d.vi),
          qRng
        );
        questions.push({
          id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
          num: qNum,
          section: 'reading',
          part: 1,
          part_title_vi: level === 1 ? 'Đọc · Phần 1: Nhận diện từ & nghĩa' : 'Đọc · Phần 1: Nhận diện nghĩa ngữ cảnh',
          part_title_cn: '阅读第一部分',
          type: 'meaning_match',
          source_key: `H${level}R:${entry.w}`,
          target_hanzi: entry.w,
          prompt,
          ...mcq,
          explanation_vi: `“${entry.w}” ${wrapPy(entry.py)} (${posVi}) có nghĩa là “${entry.vi}”.`,
        });
      } else {
        // Level 3 Part 1: Choose accurate Hanzi matching Vietnamese meaning + POS
        const prompt = `Chọn từ HSK 3 (${posVi}) có nghĩa là “${entry.vi}”:`;
        const mcq = buildMcqOptions(
          entry.w,
          distractors.map((d) => d.w),
          qRng
        );
        questions.push({
          id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
          num: qNum,
          section: 'reading',
          part: 1,
          part_title_vi: 'Đọc · Phần 1: Ghép từ ngữ cảnh chuẩn HSK 3',
          part_title_cn: '阅读第一部分',
          type: 'context_match',
          source_key: `H${level}R:${entry.w}`,
          target_hanzi: entry.w,
          prompt,
          ...mcq,
          explanation_vi: `Đáp án đúng là “${entry.w}” ${wrapPy(entry.py)} (${posVi}) — “${entry.vi}”.`,
        });
      }
    } else if (i < p2End) {
      // Part 2: Contextual Cloze Fill-in-Blank
      const distractors = pickDistinctDistractorEntries(entry, pool, 3, qRng, false);
      const sentence = buildContextClozeSentence(entry, level, i + examIdx);
      const prompt = `Chọn từ thích hợp điền vào chỗ trống (gợi ý nghĩa: “${entry.vi}”):\n${sentence}`;
      const mcq = buildMcqOptions(
        entry.w,
        distractors.map((d) => d.w),
        qRng
      );
      questions.push({
        id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 2,
        part_title_vi: 'Đọc · Phần 2: Chọn từ điền vào chỗ trống',
        part_title_cn: '阅读第二部分',
        type: 'cloze_word',
        source_key: `H${level}R:${entry.w}`,
        target_hanzi: entry.w,
        prompt,
        ...mcq,
        explanation_vi: `Điền “${entry.w}” ${wrapPy(entry.py)} (${posVi}: ${entry.vi}) để câu hoàn chỉnh và tự nhiên.`,
      });
    } else {
      // Part 3: Mini Dialogue / Short Reading
      const distractors = pickDistinctDistractorEntries(entry, pool, 3, qRng, true);
      const built = buildMiniDialogueOrShortReading(entry, level, distractors, qRng, i + examIdx);
      questions.push({
        id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
        num: qNum,
        section: 'reading',
        part: 3,
        part_title_vi: level === 1 ? 'Đọc · Phần 3: Hội thoại ngắn' : 'Đọc · Phần 3: Đọc hiểu ngắn',
        part_title_cn: '阅读第三部分',
        type: level === 1 ? 'mini_dialogue' : 'short_reading',
        source_key: `H${level}R:${entry.w}`,
        target_hanzi: entry.w,
        prompt: built.prompt,
        options: built.options,
        answer: built.answer,
        answer_index: built.answer_index,
        answer_label: built.answer_label,
        explanation_vi: built.explanation_vi,
      });
    }
  }

  // --- WRITING SECTION (10 Qs: 5 Word-Order + 5 Hanzi Context Write) ---
  const woBank =
    level === 1 ? HSK1_WORD_ORDER_BANK : level === 2 ? HSK2_WORD_ORDER_BANK : HSK3_WORD_ORDER_BANK;
  const woStep = 7; // gcd(7, 25) = 1
  for (let w = 0; w < 5; w++) {
    qNum += 1;
    const item = woBank[(examIdx * 5 + w * woStep) % woBank.length];
    const qRng = createMulberry32(fnv1a32(`L${level}_E${examNo}_WO${w}_${item.id}`));
    const shuffled = makeNonIdentityShuffle(item.tokens, qRng);
    const answerCn = `${item.tokens.join('')}。`;
    questions.push({
      id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_vi: 'Viết · Phần 1: Sắp xếp từ thành câu hoàn chỉnh',
      part_title_cn: '书写第一部分（连词成句）',
      type: 'word_order',
      source_key: `H${level}WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      prompt: `Sắp xếp các từ/cụm từ sau thành câu tiếng Trung đúng ngữ pháp:\n${shuffled.join('  /  ')}`,
      answer: answerCn,
      explanation_vi: `Đáp án chuẩn: ${answerCn} — ${item.exp}`,
    });
  }

  // Writing Part 2: 5 Hanzi Write / Context Fill (pick words NOT in Reading section of same exam)
  const writePool = pool.filter((e) => !usedInReading.has(e.w));
  const fallbackPool = writePool.length >= 5 ? writePool : pool;
  for (let w = 0; w < 5; w++) {
    qNum += 1;
    const entry = fallbackPool[(examIdx * 7 + w * 13) % fallbackPool.length];
    const sentence = buildContextClozeSentence(entry, level, w + examIdx + 3);
    const prompt =
      level === 1
        ? `Gõ chính xác chữ Hán (${entry.w.length} chữ) có phiên âm ${wrapPy(entry.py)} và nghĩa tiếng Việt “${entry.vi}”:`
        : `Đọc câu sau và gõ chính xác chữ Hán (${entry.w.length} chữ, phiên âm ${wrapPy(entry.py)}, nghĩa “${entry.vi}”) điền vào chỗ trống:\n${sentence}`;
    questions.push({
      id: `hsk${level}_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 2,
      part_title_vi: 'Viết · Phần 2: Điền & viết chữ Hán theo ngữ cảnh',
      part_title_cn: '书写第二部分（看拼音写汉字）',
      type: level === 1 ? 'hanzi_write' : 'fill_hanzi_context',
      source_key: `H${level}W:${entry.w}`,
      target_hanzi: entry.w,
      target_pinyin_token: wrapPy(entry.py),
      char_count: entry.w.length,
      prompt,
      answer: entry.w,
      explanation_vi: `Chữ Hán đúng là “${entry.w}” ${wrapPy(entry.py)} (Phồn thể: ${entry.tr}) — nghĩa: “${entry.vi}”.`,
    });
  }

  return assembleExamObject(spec, examNo, questions, rng);
}

function buildHsk4Exam(examNo, corpus4) {
  const spec = HSK3_EXAM_SPECS[4];
  const examIdx = examNo - 1;
  const pool4 = getNormalizedPool(4);
  const orderItems = Array.isArray(corpus4 && corpus4.items) ? corpus4.items : [];
  const rng = createMulberry32(fnv1a32(`hancidian_v4_hsk4_exam_${examNo}`));

  // TD(30, 31) on 930/972 words + TD(10, 13) on 130 ordering items => max overlap 2/40 => >= 95.0% diff!
  const qWord = 31;
  const readingWords = [];
  const usedInReading = new Set();
  for (let i = 0; i < 30; i++) {
    const entry = pickTdWord(pool4, examIdx, i, qWord, 30);
    readingWords.push(entry);
    usedInReading.add(entry.w);
  }

  const questions = [];
  let qNum = 0;

  // Reading Part 1: 15 Cloze Word questions (readingWords[0..14])
  for (let i = 0; i < 15; i++) {
    qNum += 1;
    const entry = readingWords[i];
    const qRng = createMulberry32(fnv1a32(`L4_E${examNo}_P1_${i}_${entry.w}`));
    const distractors = pickDistinctDistractorEntries(entry, pool4, 3, qRng, false);
    const sentence = buildContextClozeSentence(entry, 4, i + examIdx);
    const posVi = POS_LABELS_VI[entry.pos] || 'Từ vựng HSK 4';
    const mcq = buildMcqOptions(
      entry.w,
      distractors.map((d) => d.w),
      qRng
    );
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'reading',
      part: 1,
      part_title_vi: 'Đọc · Phần 1: Điền từ HSK 4 vào ngữ cảnh',
      part_title_cn: '阅读第一部分（选词填空）',
      type: 'cloze_word',
      source_key: `H4R:${entry.w}`,
      target_hanzi: entry.w,
      prompt: `Chọn từ HSK 4 phù hợp nhất điền vào chỗ trống (gợi ý nghĩa: “${entry.vi}”):\n${sentence}`,
      ...mcq,
      explanation_vi: `Đáp án là “${entry.w}” ${wrapPy(entry.py)} (${posVi}) — nghĩa: “${entry.vi}”.`,
    });
  }

  // Reading Part 2: 10 A-B-C Sentence Ordering items from hsk4_order_corpus.json using TD(10, 13)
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
      part_title_vi: 'Đọc · Phần 2: Sắp xếp trật tự 3 câu A–B–C',
      part_title_cn: '阅读第二部分（排列顺序）',
      type: 'order_abc',
      source_key: `H4O:${item.id}`,
      topic: item.topic,
      sentences: { ...item.sentences },
      prompt: `Sắp xếp 3 câu A, B, C theo trật tự logic mạch lạc nhất:\nA. ${item.sentences.A}\nB. ${item.sentences.B}\nC. ${item.sentences.C}`,
      ...mcq,
      explanation_vi: `Thứ tự chuẩn là ${item.answer}. ${item.explanation_vi}`,
    });
  }

  // Reading Part 3: 15 Short Contextual Reading items (readingWords[15..29])
  for (let i = 15; i < 30; i++) {
    qNum += 1;
    const entry = readingWords[i];
    const qRng = createMulberry32(fnv1a32(`L4_E${examNo}_P3_${i}_${entry.w}`));
    const distractors = pickDistinctDistractorEntries(entry, pool4, 3, qRng, true);
    const built = buildMiniDialogueOrShortReading(entry, 4, distractors, qRng, i + examIdx);
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'reading',
      part: 3,
      part_title_vi: 'Đọc · Phần 3: Đọc hiểu ngữ cảnh ngắn HSK 4',
      part_title_cn: '阅读第三部分（短文理解）',
      type: 'short_reading',
      source_key: `H4R:${entry.w}`,
      target_hanzi: entry.w,
      prompt: built.prompt,
      options: built.options,
      answer: built.answer,
      answer_index: built.answer_index,
      answer_label: built.answer_label,
      explanation_vi: built.explanation_vi,
    });
  }

  // Writing Part 1: 10 Word-Order sentences from HSK4_WORD_ORDER_BANK (60 items, 10 groups of 6)
  for (let w = 0; w < 10; w++) {
    qNum += 1;
    const item = HSK4_WORD_ORDER_BANK[(w * 6 + ((examIdx + w * 2) % 6)) % HSK4_WORD_ORDER_BANK.length];
    const qRng = createMulberry32(fnv1a32(`L4_E${examNo}_WO_${w}_${item.id}`));
    const shuffled = makeNonIdentityShuffle(item.tokens, qRng);
    const answerCn = `${item.tokens.join('')}。`;
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_vi: 'Viết · Phần 1: Sắp xếp từ thành câu HSK 4',
      part_title_cn: '书写第一部分（完成句子）',
      type: 'word_order',
      source_key: `H4WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      prompt: `Sắp xếp các cụm từ sau thành câu tiếng Trung hoàn chỉnh chuẩn HSK 4:\n${shuffled.join('  /  ')}`,
      answer: answerCn,
      explanation_vi: `Đáp án chuẩn: ${answerCn} — ${item.exp}`,
    });
  }

  // Writing Part 2: 5 Keyword Sentence writing tasks (pick HSK 4 words not used in Reading)
  const kwPool = pool4.filter((e) => !usedInReading.has(e.w) && e.w.length >= 2);
  const kwSource = kwPool.length >= 5 ? kwPool : pool4;
  for (let w = 0; w < 5; w++) {
    qNum += 1;
    const entry = kwSource[(examIdx * 5 + w * 7) % kwSource.length];
    const posVi = POS_LABELS_VI[entry.pos] || 'Từ vựng';
    const sampleSentence = buildContextClozeSentence(entry, 4, w + examIdx).replace('（   ）', entry.w);
    questions.push({
      id: `hsk4_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 2,
      part_title_vi: 'Viết · Phần 2: Đặt câu hoàn chỉnh theo từ khóa HSK 4',
      part_title_cn: '书写第二部分（看词造句）',
      type: 'keyword_sentence',
      source_key: `H4KW:${entry.w}`,
      required_keyword: entry.w,
      keyword_pinyin_token: wrapPy(entry.py),
      keyword_vi: entry.vi,
      min_hanzi: 8,
      prompt: `Hãy viết 01 câu tiếng Trung hoàn chỉnh, tự nhiên (tối thiểu 8 chữ Hán) có sử dụng từ khóa HSK 4: “${entry.w}” ${wrapPy(entry.py)} (${posVi} · nghĩa: ${entry.vi}).`,
      sample_answer: sampleSentence,
      explanation_vi: `Câu tham khảo: ${sampleSentence}`,
    });
  }

  return assembleExamObject(spec, examNo, questions, rng);
}


// =============================================================================
// 6. HSK 5 & HSK 6 CORPUS-DRIVEN EXAM BUILDERS (DISJOINT-SLOPE TD OVER F_q)
// =============================================================================

function buildHsk5Exam(examNo, corpus5) {
  const spec = HSK3_EXAM_SPECS[5];
  const examIdx = examNo - 1;
  const rng = createMulberry32(fnv1a32(`hancidian_v4_hsk5_exam_${examNo}`));

  const clozePool = Array.isArray(corpus5 && corpus5.cloze) ? corpus5.cloze : [];
  const gistPool = Array.isArray(corpus5 && corpus5.gist) ? corpus5.gist : [];
  const deepPool = Array.isArray(corpus5 && corpus5.deep_reading) ? corpus5.deep_reading : [];
  const write80Pool = Array.isArray(corpus5 && corpus5.writing_80) ? corpus5.writing_80 : [];
  const writeOrderPool = Array.isArray(corpus5 && corpus5.writing_order) ? corpus5.writing_order : [];

  const questions = [];
  let qNum = 0;

  // Prime q = 11 over F_11:
  //   - Deep Reading (5 passages x 4 Qs = 20 Qs): slopes 0..4 on 55 passages (5 groups of 11)
  //   - Cloze        (5 passages x 3 Qs = 15 Qs): slopes 5..9 on 55 passages (5 groups of 11)
  //   - Gist         (10 items          = 10 Qs): slopes 0..9 on 110 items   (10 groups of 11)
  // Disjoint slopes {0..4} vs {5..9} => AT MOST 1 passage collision total (max 4 Qs) + at most 1 Gist = 5/45 => >= 88.89% diff!
  const q11 = 11;

  // --- Reading Part 1: 15 Cloze questions (5 passages x 3 blanks, slopes 5..9) ---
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
        part_title_vi: 'Đọc · Phần 1: Điền từ vào đoạn văn (Cloze)',
        part_title_cn: '阅读第一部分（完形填空）',
        type: 'cloze_passage',
        source_key: `H5C:${passage.id}:${blank.idx}`,
        passage_id: passage.id,
        topic: passage.topic,
        passage_text: passage.text,
        blank_index: blank.idx,
        prompt: `Đọc đoạn văn chủ đề “${passage.topic}” và chọn từ thích hợp điền vào chỗ trống （${blank.idx}）:`,
        ...mcq,
        explanation_vi: blank.explanation_vi,
      });
    }
  }

  // --- Reading Part 2: 10 Gist Short-Reading questions (slopes 0..9 on 110 items) ---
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
      part_title_vi: 'Đọc · Phần 2: Chọn kết luận khớp chính xác nhất',
      part_title_cn: '阅读第二部分（概括理解）',
      type: 'gist_reading',
      source_key: `H5G:${item.id}`,
      topic: item.topic,
      passage_text: item.passage,
      prompt: `Đọc đoạn văn sau và chọn nhận định khớp chính xác nhất với nội dung:\n${item.passage}`,
      ...mcq,
      explanation_vi: item.explanation_vi,
    });
  }

  // --- Reading Part 3: 20 Deep Reading questions (5 passages x 4 Qs, slopes 0..4) ---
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
        part_title_vi: 'Đọc · Phần 3: Đọc hiểu chuyên sâu HSK 5',
        part_title_cn: '阅读第三部分（深度阅读）',
        type: 'deep_reading',
        source_key: `H5R:${passage.id}:${qi + 1}`,
        passage_id: passage.id,
        passage_title_cn: passage.title_cn || '',
        topic: passage.topic,
        passage_text: passage.passage,
        question_in_passage: qi + 1,
        prompt: q.q_cn,
        ...mcq,
        explanation_vi: q.explanation_vi,
      });
    }
  }

  // --- Writing Part 1: 8 Sentence-Order questions (TD(8, 11) on 110 items) ---
  for (let g = 0; g < 8; g++) {
    qNum += 1;
    const slot = tdSlot(examIdx, g, q11);
    const item = writeOrderPool[(g * q11 + slot) % writeOrderPool.length];
    const qRng = createMulberry32(fnv1a32(`L5_E${examNo}_WO_${item.id}`));
    const shuffled = makeNonIdentityShuffle(item.tokens, qRng);
    questions.push({
      id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 1,
      part_title_vi: 'Viết · Phần 1: Sắp xếp từ thành câu HSK 5',
      part_title_cn: '书写第一部分（完成句子）',
      type: 'word_order',
      source_key: `H5WO:${item.id}`,
      tokens: shuffled,
      answer_tokens: item.tokens.slice(),
      grammar_point_vi: item.grammar_point_vi || '',
      prompt: `Sắp xếp các từ/cụm từ sau thành câu tiếng Trung hoàn chỉnh chuẩn HSK 5:\n${shuffled.join('  /  ')}`,
      answer: item.answer_cn,
      explanation_vi: `Đáp án chuẩn: ${item.answer_cn} — ${item.explanation_vi}`,
    });
  }

  // --- Writing Part 2: 2 Essays (~80 chars: 1 keywords_5 + 1 topic_prompt) ---
  const kw5List = write80Pool.filter((w) => w.mode === 'keywords_5');
  const topicList = write80Pool.filter((w) => w.mode === 'topic_prompt');
  const chosenEssays = [
    kw5List[(examIdx * 7 + 1) % kw5List.length],
    topicList[(examIdx * 11 + 3) % topicList.length],
  ];

  for (let wi = 0; wi < chosenEssays.length; wi++) {
    qNum += 1;
    const item = chosenEssays[wi];
    const kwLine =
      item.mode === 'keywords_5' && Array.isArray(item.keywords_5)
        ? `\nTừ khóa bắt buộc: ${item.keywords_5.join(' · ')}`
        : '';
    questions.push({
      id: `hsk5_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
      num: qNum,
      section: 'writing',
      part: 2,
      part_title_vi: 'Viết · Phần 2: Viết đoạn văn ngắn ~80 chữ',
      part_title_cn: '书写第二部分（短文写作）',
      type: 'essay_80',
      mode: item.mode,
      source_key: `H5W80:${item.id}`,
      keywords_5: item.keywords_5 ? item.keywords_5.slice() : [],
      required_keywords: (item.required_keywords || []).slice(),
      rubric_points: (item.rubric_points || []).map((rp) => ({ ...rp })),
      prompt_vi: item.prompt_vi,
      prompt_cn: item.prompt_cn,
      prompt: `${item.prompt_vi}${kwLine}\n${item.prompt_cn}`,
      target_chars: 80,
      min_hanzi: 70,
      max_hanzi: 110,
      sample_essay: item.sample_essay,
      explanation_vi: `Bài mẫu tham khảo (~${countHanzi(item.sample_essay)} chữ Hán):\n${item.sample_essay}`,
    });
  }

  return assembleExamObject(spec, examNo, questions, rng);
}

function buildHsk6Exam(examNo, corpus6) {
  const spec = HSK3_EXAM_SPECS[6];
  const examIdx = examNo - 1;
  const rng = createMulberry32(fnv1a32(`hancidian_v4_hsk6_exam_${examNo}`));

  const faultyPool = Array.isArray(corpus6 && corpus6.bingju_faulty) ? corpus6.bingju_faulty : [];
  const cleanPool = Array.isArray(corpus6 && corpus6.bingju_clean) ? corpus6.bingju_clean : [];
  const clozePool = Array.isArray(corpus6 && corpus6.cloze_phrases) ? corpus6.cloze_phrases : [];
  const gapPool = Array.isArray(corpus6 && corpus6.gap_sentences) ? corpus6.gap_sentences : [];
  const longPool = Array.isArray(corpus6 && corpus6.long_passages) ? corpus6.long_passages : [];
  const suoxiePool = Array.isArray(corpus6 && corpus6.suoxie_essays) ? corpus6.suoxie_essays : [];

  const questions = [];
  let qNum = 0;

  // Prime q = 13 over F_13 (13^2 = 169 >= 100):
  //   - Deep Reading (5 passages x 4 Qs = 20 Qs): slopes 0, 1, 2, 3, 4  (65 = 5 x 13)
  //   - Gap Sentence (2 passages x 5 Qs = 10 Qs): slopes 5, 6           (40 = 2 x 20, residue mod 13 preserved)
  //   - Phrase Cloze (3 passages: 4+3+3 = 10 Qs): slopes 7, 8, 9        (42 = 3 x 14, residue mod 13 preserved)
  //   - Bingju       (10 Qs)                    : slopes [0,1,2,3,4,7,8,9,10,11] (skips 5,6!)
  // Disjoint slopes guarantee worst-case overlap across ALL 4,950 pairs is max(5+0, 4+1) = 5/50 => >= 90.0% diff!
  const q13 = 13;
  const bingjuSlopes = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11];

  // --- Reading Part 1: 10 Bingju questions (1 faulty + 3 distinct clean, 0 clean repeat in exam) ---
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
      part_title_vi: 'Đọc · Phần 1: Nhận diện câu mắc lỗi ngữ pháp (病句辨析)',
      part_title_cn: '阅读第一部分（病句辨析）',
      type: 'bingju',
      source_key: `H6BJ:${faulty.id}`,
      error_family: faulty.family,
      correction: faulty.correction,
      prompt: '选出下列四个句子中有语病的一项（Chọn 01 câu mắc lỗi ngữ pháp trong 4 câu sau）:',
      ...mcq,
      explanation_vi: `[${faulty.family}] ${faulty.explanation_vi} Câu sửa chuẩn: ${faulty.correction}`,
    });
  }

  // --- Reading Part 2: 10 Phrase Cloze questions (3 passages: 4 + 3 + 3 blanks, slopes 7, 8, 9) ---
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
        part_title_vi: 'Đọc · Phần 2: Điền cụm từ / thành ngữ vào đoạn văn',
        part_title_cn: '阅读第二部分（选词填空）',
        type: 'cloze_phrase',
        source_key: `H6CP:${passage.id}:${blank.idx}`,
        passage_id: passage.id,
        topic: passage.topic,
        passage_text: passage.text,
        blank_index: blank.idx,
        prompt: `Đọc đoạn văn chủ đề “${passage.topic}” và chọn cụm từ/thành ngữ chính xác cho vị trí （${blank.idx}）:`,
        ...mcq,
        explanation_vi: blank.explanation_vi,
      });
    }
  }

  // --- Reading Part 3: 10 Gap-Sentence questions (2 passages x 5 gaps, slopes 5, 6) ---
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
      // Present 4 distinct sentence options (exact correct sentence + 3 deterministic distractors from pool A..E)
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
        part_title_vi: 'Đọc · Phần 3: Điền câu khớp mạch văn (5 chỗ trống)',
        part_title_cn: '阅读第三部分（选句填空）',
        type: 'gap_sentence',
        source_key: `H6GS:${passage.id}:${gi + 1}`,
        passage_id: passage.id,
        topic: passage.topic,
        passage_text: passage.passage,
        gap_index: gi + 1,
        gap_pool_5: { ...passage.pool },
        prompt: `Đọc đoạn văn chủ đề “${passage.topic}” và chọn câu thích hợp nhất điền vào vị trí （${gi + 1}）:`,
        ...mcq,
        explanation_vi: passage.explanations_vi[gi] || `Câu đúng cho vị trí (${gi + 1}): ${correctSentence}`,
      });
    }
  }

  // --- Reading Part 4: 20 Deep Reading questions (5 passages x 4 Qs, slopes 0..4) ---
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
        part_title_vi: 'Đọc · Phần 4: Đọc hiểu học thuật chuyên sâu HSK 6',
        part_title_cn: '阅读第四部分（深度阅读）',
        type: 'deep_reading',
        source_key: `H6R:${passage.id}:${qi + 1}`,
        passage_id: passage.id,
        passage_title_cn: passage.title_cn || '',
        topic: passage.topic,
        passage_text: passage.passage,
        question_in_passage: qi + 1,
        prompt: q.q_cn,
        ...mcq,
        explanation_vi: q.explanation_vi,
      });
    }
  }

  // --- Writing Section: 1 Suoxie Summary Essay (~400 chars, 10m read + 35m write) ---
  qNum += 1;
  const suoxie = suoxiePool[(examIdx * 7 + 3) % suoxiePool.length];
  questions.push({
    id: `hsk6_e${String(examNo).padStart(3, '0')}_q${String(qNum).padStart(2, '0')}`,
    num: qNum,
    section: 'writing',
    part: 1,
    part_title_vi: 'Viết · Phần 1: Đọc hiểu & viết tóm tắt 缩写 (~400 chữ)',
    part_title_cn: '书写（缩写）',
    type: 'suoxie',
    source_key: `H6SX:${suoxie.id}`,
    essay_id: suoxie.id,
    title_cn: suoxie.title_cn,
    title_vi: suoxie.title_vi,
    read_phase_minutes: 10,
    write_phase_minutes: 35,
    target_chars: 400,
    min_hanzi: 320,
    max_hanzi: 460,
    source_text: suoxie.source_text,
    key_points: suoxie.key_points.map((kp) => ({ ...kp, must_any_cn: kp.must_any_cn.slice() })),
    sample_summary: suoxie.sample_summary,
    prompt: `Hãy đọc kỹ bài tự sự gốc “${suoxie.title_cn}” (${suoxie.title_vi}) trong 10 phút, sau đó viết lại bản tóm tắt (缩写) bằng lời văn của bạn dài khoảng 400 chữ Hán trong 35 phút (tự đặt tiêu đề, giữ đủ các ý cốt lõi, không chép nguyên văn bài gốc).`,
    explanation_vi: `Bài tóm tắt mẫu (~${countHanzi(suoxie.sample_summary)} chữ Hán):\n${suoxie.sample_summary}`,
  });

  return assembleExamObject(spec, examNo, questions, rng);
}

function assembleExamObject(spec, examNo, questions) {
  const readingQuestions = questions.filter((q) => q.section === 'reading');
  const writingQuestions = questions.filter((q) => q.section === 'writing');

  const sections = [
    {
      key: 'reading',
      title_vi: `Phần 1: Đọc hiểu (${readingQuestions.length} câu)`,
      title_cn: '第一部分：阅读',
      question_count: readingQuestions.length,
      question_ids: readingQuestions.map((q) => q.id),
    },
    {
      key: 'writing',
      title_vi: `Phần 2: Viết (${writingQuestions.length} câu)`,
      title_cn: '第二部分：书写',
      question_count: writingQuestions.length,
      question_ids: writingQuestions.map((q) => q.id),
    },
  ];

  const exam = {
    id: makeExamId(spec.level, examNo),
    level: spec.level,
    examNo,
    code: spec.code,
    title_vi: `Đề số ${String(examNo).padStart(2, '0')} · ${spec.code} Đọc & Viết`,
    title_cn: `${spec.title_cn}（第${examNo}套）`,
    duration_minutes: spec.duration_minutes,
    has_listening: false,
    listening_count: 0,
    reading_count: readingQuestions.length,
    writing_count: writingQuestions.length,
    total_questions: questions.length,
    pass_score_100: spec.pass_score_100,
    pass_score_200: spec.pass_score_200,
    sections,
    questions,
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
 * Build any of the 600 deterministic HSK 3.0 Reading & Writing exams (level 1..6, examNo 1..100).
 * Returns `{ ok: true, exam }` or `{ ok: false, error: 'OFFLINE_CORPUS_NOT_CACHED', level, requiredBytesApprox }`.
 */
export async function buildHsk3Exam(level, examNo, opts = {}) {
  const lv = normalizeLevel(level);
  const no = normalizeExamNo(examNo);

  const corpusRes = await resolveExamCorpus(lv, opts);
  if (!corpusRes.ok) {
    return corpusRes;
  }

  let exam;
  if (lv <= 3) {
    exam = buildHsk1To3Exam(lv, no);
  } else if (lv === 4) {
    exam = buildHsk4Exam(no, corpusRes.data);
  } else if (lv === 5) {
    exam = buildHsk5Exam(no, corpusRes.data);
  } else {
    exam = buildHsk6Exam(no, corpusRes.data);
  }

  return { ok: true, exam };
}

// =============================================================================
// 7. 5-STEP OFFLINE ANTI-GAMING GRADER (`gradeHsk3Exam`)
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
  // Support Traditional input matching a Simplified option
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
  // 45 pts keyword usage in meaningful clause
  if (hasKwInClause) {
    score += 45;
  } else if (hasKwAnywhere && hzLen >= 5) {
    score += 30;
    notes.push(`Đã có từ khóa “${kwSimp}” nhưng mệnh đề còn ngắn, nên mở rộng ngữ cảnh đầy đủ hơn.`);
  } else {
    notes.push(`Thiếu từ khóa bắt buộc “${kwSimp}” trong một mệnh đề có nghĩa (>= 5 chữ Hán).`);
  }

  // 25 pts length
  if (hzLen >= 8 && hzLen <= 35) score += 25;
  else if ((hzLen >= 5 && hzLen <= 7) || (hzLen > 35 && hzLen <= 55)) score += 16;
  else score += 6;

  // 15 pts lexical diversity
  const uniqueCharRatio = new Set(hz).size / hzLen;
  if (uniqueCharRatio >= 0.6) score += 15;
  else if (uniqueCharRatio >= 0.45) score += 9;
  else score += 3;

  // 15 pts punctuation / completeness
  const hasTermPunct = /[。！？]$/.test(simplified);
  if (hasTermPunct || hzLen >= 10) score += 15;
  else score += 8;

  // Anti-gaming Gate A: repetition paste cap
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
  // Step 1: Normalize Traditional -> Simplified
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

  // Step 2: 40 pts keyword / rubric point coverage inside meaningful clauses (>= 5 Hanzi)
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

  // Step 3: 20 pts length (70..110 Hanzi full marks)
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

  // Step 4: 20 pts clause count & uniqueCharRatio
  const uniqueCharRatio = new Set(hz).size / hzLen;
  let clausePts = 2;
  if (meaningfulClauses.length >= 3) clausePts = 10;
  else if (meaningfulClauses.length === 2) clausePts = 6;
  let divPts = 2;
  if (uniqueCharRatio >= 0.56) divPts = 10;
  else if (uniqueCharRatio >= 0.45) divPts = 6;
  const clausesDivScore = clausePts + divPts;

  // 20 pts connectors & grammar cohesion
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

  // Step 5: Anti-Gaming Gate A (unique4GramRatio < 0.65 -> hard cap 25/100)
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
  // Step 1: Normalize Traditional -> Simplified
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

  // Step 2: 45 pts key_points coverage inside meaningful clauses (>= 5 Hanzi)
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

  // Step 3: 20 pts length (320..460 Hanzi full marks)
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

  // Step 4: 15 pts title & paragraph structure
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

  // 20 pts narrative coherence & lexical diversity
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

  // Step 5: TWO Hard Anti-Gaming Gates (Gate A & Gate B)
  const unique4 = computeUnique4GramRatio(hz);
  const maxCharFreq = computeMaxCharFreqRatio(hz);
  const copy8 = computeCopy8Ratio(srcHz, hz);

  // Gate B: Verbatim copy detection against source_text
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

  // Gate A: Repetition paste detection (applies hard cap 25/100, stricter than Gate B)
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
 * Offline 5-step anti-gaming exam grader for all 6 HSK 3.0 levels.
 * Accepts Traditional or Simplified Chinese writing answers via `toSimplified()`.
 */
export function gradeHsk3Exam(examObj, userAnswers = {}) {
  if (!examObj || !Array.isArray(examObj.questions)) {
    throw new TypeError('gradeHsk3Exam requires a valid exam object with a questions array.');
  }
  const answersMap = userAnswers && typeof userAnswers === 'object' ? userAnswers : {};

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

  const reading_score_100 =
    readingTotal > 0 ? Math.round((readingCorrect / readingTotal) * 100) : 0;

  let writing_score_100 = 0;
  if (writingScoredItems.length > 0) {
    const totalWeight = writingScoredItems.reduce((acc, it) => acc + it.weight, 0);
    const weightedSum = writingScoredItems.reduce(
      (acc, it) => acc + (it.score100 * it.weight) / 100,
      0
    );
    writing_score_100 = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) : 0;
  }

  const total_score_200 = reading_score_100 + writing_score_100;
  const total_score_100 = Math.round(total_score_200 / 2);
  const passed = total_score_200 >= 120;

  return {
    total_score_100,
    total_score_200,
    reading_score_100,
    writing_score_100,
    passed,
    correct_objective: correctObjective,
    total_objective: totalObjective,
    question_results: questionResults,
    writing_feedback: writingFeedback,
    wrong_question_ids: wrongQuestionIds,
  };
}
