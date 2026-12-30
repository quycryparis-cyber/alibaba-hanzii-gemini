/**
 * Tier 1 + Tier 3 — Hanzii-Grade Bilingual Sharded Dictionary Engine
 * Zero external npm dependencies; runs identically in Browser ES Modules & Node 20+.
 *
 * Sharding hash: 32-bit FNV-1a (& 31 => 32 shards: 00.json .. 1f.json),
 * guaranteed bit-for-bit identical to Python `scripts/build_dictionary_db.py`.
 */

import { extractJsonFromAiText } from '../core/gemini_guard.js';
import { loadLocalVocab } from './cloud_sync.js';

const STORAGE_KEYS = {
  AI_CACHE: 'alibaba_dict_ai_cache_v1',
  USER_NOTES: 'alibaba_dict_user_notes_v1',
  LOOKUP_COUNTS: 'alibaba_dict_lookup_counts_v1',
};

const MODEL_FALLBACK_CHAIN = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const VI_DIACRITIC_RE = /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/;

// Safe storage fallback when running in Node.js (where globalThis.localStorage is undefined)
const memoryStorage = new Map();

function readStoreJson(key, fallback) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const raw = globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    }
  } catch {
    // fall through to memoryStorage
  }
  return memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
}

function writeStoreJson(key, value) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(key, JSON.stringify(value));
      return true;
    }
  } catch {
    // fall through to memoryStorage
  }
  memoryStorage.set(key, value);
  return true;
}

/**
 * Exact 32-bit FNV-1a shard hash matching Python:
 *   h = 0x811c9dc5
 *   for ch in hanzi: h ^= ord(ch); h = (h * 0x01000193) & 0xffffffff
 *   return f"{h & 31:02x}"
 */
export function fnv1aShardHex(hanzi) {
  let h = 0x811c9dc5;
  for (const ch of String(hanzi || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 31).toString(16).padStart(2, '0');
}

/**
 * Strips Vietnamese diacritics (and Pinyin tone marks) for ultra-forgiving search:
 * "bụng" -> "bung", "ĐỖ TỬ" -> "do tu", "nhà cung cấp" -> "nha cung cap".
 */
export function normalizeVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u4DBF\u4E00-\u9FFF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePinyinCompact(py) {
  return normalizeVi(py).replace(/v/g, 'u').replace(/\s+/g, '');
}

function normalizePinyinSpaced(py) {
  return normalizeVi(py).replace(/v/g, 'u');
}

function cleanBaseUrl(baseUrl) {
  return String(baseUrl || './data/dict').replace(/\/+$/, '');
}

// Built-in minimal fallback data so the app never looks empty if offline before first load
const BUILTIN_FALLBACK_RADICALS = [
  { r: '人', py: 'rén', hv: 'NHÂN', vi: 'người', strokes: 2 },
  { r: '口', py: 'kǒu', hv: 'KHẨU', vi: 'miệng', strokes: 3 },
  { r: '土', py: 'tǔ', hv: 'THỔ', vi: 'đất', strokes: 3 },
  { r: '女', py: 'nǚ', hv: 'NỮ', vi: 'phụ nữ', strokes: 3 },
  { r: '子', py: 'zǐ', hv: 'TỬ', vi: 'con cái', strokes: 3 },
  { r: '心', py: 'xīn', hv: 'TÂM', vi: 'tim, lòng', strokes: 4 },
  { r: '手', py: 'shǒu', hv: 'THỦ', vi: 'tay', strokes: 4 },
  { r: '日', py: 'rì', hv: 'NHẬT', vi: 'mặt trời, ngày', strokes: 4 },
  { r: '月', py: 'yuè', hv: 'NGUYỆT', vi: 'mặt trăng, tháng', strokes: 4 },
  { r: '木', py: 'mù', hv: 'MỘC', vi: 'cây gỗ', strokes: 4 },
  { r: '水', py: 'shuǐ', hv: 'THỦY', vi: 'nước', strokes: 4 },
  { r: '火', py: 'huǒ', hv: 'HỎA', vi: 'lửa', strokes: 4 },
  { r: '肉', py: 'ròu', hv: 'NHỤC', vi: 'thịt, cơ thể', strokes: 6 },
  { r: '糸', py: 'mì', hv: 'MỊCH', vi: 'sợi tơ', strokes: 6 },
  { r: '言', py: 'yán', hv: 'NGÔN', vi: 'lời nói', strokes: 7 },
  { r: '贝', py: 'bèi', hv: 'BỐI', vi: 'vỏ sò, tiền bạc', strokes: 4 },
  { r: '辶', py: 'chuò', hv: 'SƯỚC', vi: 'bước đi', strokes: 3 },
];

const BUILTIN_SHOWCASE_FALLBACK = [
  { w: '肚子', py: 'dùzi', hv: 'ĐỖ TỬ', vi: 'bụng; cái bụng; bắp; lòng, tâm', hsk: 'HSK 4', rad: '肉' },
  { w: '缝', py: 'fèng', hv: 'PHÙNG', vi: 'kẽ, kẽ hở, khe; mối ghép, đường may; may, khâu', hsk: 'HSK 7-9', rad: '糸' },
  { w: '阿里巴巴', py: 'Ālǐbābā', hv: 'A LÝ BA BA', vi: 'Alibaba (tập đoàn & sàn thương mại điện tử B2B hàng đầu Trung Quốc)', hsk: 'Thương mại', rad: '阜' },
  { w: '供应商', py: 'gōngyìngshāng', hv: 'CUNG ỨNG THƯƠNG', vi: 'nhà cung cấp; đơn vị cung ứng', hsk: 'HSK 6', rad: '人' },
  { w: '采购', py: 'cǎigòu', hv: 'THÁI CẤU', vi: 'thu mua; mua sắm số lượng lớn; đặt mua hàng', hsk: 'HSK 5', rad: '手' },
  { w: '报价', py: 'bàojià', hv: 'BÁO GIÁ', vi: 'báo giá; bảng báo giá; mức giá chào bán', hsk: 'HSK 6', rad: '手' },
  { w: '样品', py: 'yàngpǐn', hv: 'DẠNG PHẨM', vi: 'hàng mẫu; sản phẩm mẫu; vật mẫu', hsk: 'HSK 6', rad: '木' },
  { w: '发货', py: 'fāhuò', hv: 'PHÁT HÓA', vi: 'giao hàng; xuất hàng; gửi hàng đi', hsk: 'HSK 5', rad: '癶' },
  { w: '物流', py: 'wùliú', hv: 'VẬT LƯU', vi: 'logistics; vận chuyển hàng hóa; kho vận', hsk: 'HSK 5', rad: '牛' },
  { w: '清关', py: 'qīngguān', hv: 'THANH QUAN', vi: 'thông quan; làm thủ tục hải quan', hsk: 'HSK 7-9', rad: '水' },
  { w: '学习', py: 'xuéxí', hv: 'HỌC TẬP', vi: 'học tập; học hỏi; nghiên cứu', hsk: 'HSK 1', rad: '子' },
  { w: '文化', py: 'wénhuà', hv: 'VĂN HÓA', vi: 'văn hóa; trình độ học vấn; nền văn minh', hsk: 'HSK 3', rad: '文' },
  { w: '朋友', py: 'péngyou', hv: 'BẰNG HỮU', vi: 'bạn bè; người bạn', hsk: 'HSK 1', rad: '月' },
  { w: '时间', py: 'shíjiān', hv: 'THỜI GIAN', vi: 'thời gian; thì giờ; khoảng thời gian', hsk: 'HSK 2', rad: '日' },
  { w: '工作', py: 'gōngzuò', hv: 'CÔNG TÁC', vi: 'công việc; làm việc; vận hành', hsk: 'HSK 1', rad: '工' },
  { w: '方便', py: 'fāngbiàn', hv: 'PHƯƠNG TIỆN', vi: 'thuận tiện, tiện lợi; dư dả', hsk: 'HSK 3', rad: '方' },
  { w: '喜欢', py: 'xǐhuan', hv: 'HỈ HOAN', vi: 'thích; yêu thích; vui mừng', hsk: 'HSK 1', rad: '口' },
  { w: '习惯', py: 'xíguàn', hv: 'TẬP QUÁN', vi: 'thói quen; tập quán; quen với', hsk: 'HSK 3', rad: '羽' },
];

const SHOWCASE_PREFERRED_ORDER = [
  '肚子', '缝', '阿里巴巴', '供应商', '采购', '报价', '样品', '发货', '物流', '清关',
  '学习', '文化', '朋友', '时间', '工作', '方便', '喜欢', '习惯',
  '胃', '裁缝', '解决', '经验', '发展', '经济', '环境', '影响', '重要', '需要', '关系',
];

const state = {
  initialized: false,
  initPromise: null,
  baseUrl: './data/dict',
  meta: null,
  searchRecords: [], // Pre-normalized search_index records for <15ms search
  curatedRich: {},
  curatedRecords: [],
  radicalsList: BUILTIN_FALLBACK_RADICALS.slice(),
  radicalByChar: new Map(BUILTIN_FALLBACK_RADICALS.map((r) => [r.r, r])),
  charsMap: {}, // { '肚': { rad, hv, decomp, vi } }
  radicalToChars: new Map(), // Map<radicalChar, Set<hanziChar>>
  shardCache: new Map(), // Map<shardKey, Object>
  singleCharIndex: new Map(), // Map<singleHanzi, record>
};

function rebuildRadicalMaps(radicalsPayload) {
  const list = Array.isArray(radicalsPayload?.radicals) && radicalsPayload.radicals.length > 0
    ? radicalsPayload.radicals
    : BUILTIN_FALLBACK_RADICALS.slice();

  state.radicalsList = list.slice().sort((a, b) => (Number(a.strokes) || 0) - (Number(b.strokes) || 0));
  state.radicalByChar = new Map();
  for (const rad of state.radicalsList) {
    if (rad && rad.r) state.radicalByChar.set(rad.r, rad);
  }

  state.charsMap = radicalsPayload?.chars && typeof radicalsPayload.chars === 'object'
    ? radicalsPayload.chars
    : {};

  state.radicalToChars = new Map();
  for (const [ch, info] of Object.entries(state.charsMap)) {
    const r = info?.rad;
    if (!r) continue;
    if (!state.radicalToChars.has(r)) state.radicalToChars.set(r, new Set());
    state.radicalToChars.get(r).add(ch);
  }
}

function buildSearchRecordFromTuple(tuple) {
  if (!Array.isArray(tuple) || !tuple[0]) return null;
  const w = String(tuple[0]);
  const py = String(tuple[1] || '');
  const pyPlainRaw = String(tuple[2] || py);
  const hv = String(tuple[3] || '');
  const vi = String(tuple[4] || '');
  const hsk = String(tuple[5] || '');
  const rank = Number.isFinite(Number(tuple[6])) && Number(tuple[6]) > 0 ? Number(tuple[6]) : 999999;

  const viNorm = normalizeVi(vi);
  const viSegments = viNorm
    ? vi.split(/[;,/()；，]/).map((s) => normalizeVi(s)).filter(Boolean)
    : [];

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(pyPlainRaw),
    pySpaced: normalizePinyinSpaced(pyPlainRaw),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm,
    viSegments,
    hsk,
    rank,
    isCurated: false,
  };
}

function buildSearchRecordFromCurated(key, entry) {
  const w = String(entry?.w || key || '').trim();
  if (!w) return null;
  const py = String(entry?.py || (Array.isArray(entry?.pys) ? entry.pys[0] : '') || '');
  const hv = String(entry?.hv || '');
  const vi = String(
    entry?.vi ||
    entry?.pos_defs?.[0]?.items?.[0]?.vi ||
    ''
  );
  const hsk = String(entry?.hsk || '');
  const rank = Number.isFinite(Number(entry?.rank)) && Number(entry?.rank) > 0 ? Number(entry.rank) : 500;
  const viNorm = normalizeVi(vi);
  const viSegments = viNorm
    ? vi.split(/[;,/()；，]/).map((s) => normalizeVi(s)).filter(Boolean)
    : [];

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm,
    viSegments,
    hsk,
    rank,
    isCurated: true,
  };
}

function indexSearchRecords(rawIndex, curatedObj) {
  state.curatedRich = curatedObj && typeof curatedObj === 'object' ? curatedObj : {};
  state.curatedRecords = [];
  for (const [k, v] of Object.entries(state.curatedRich)) {
    const rec = buildSearchRecordFromCurated(k, v);
    if (rec) state.curatedRecords.push(rec);
  }

  const list = Array.isArray(rawIndex) ? rawIndex : [];
  const records = new Array(list.length);
  let count = 0;
  state.singleCharIndex = new Map();

  for (let i = 0; i < list.length; i += 1) {
    const rec = buildSearchRecordFromTuple(list[i]);
    if (!rec) continue;
    records[count] = rec;
    count += 1;
    if (rec.w.length === 1 && !state.singleCharIndex.has(rec.w)) {
      state.singleCharIndex.set(rec.w, rec);
    }
  }
  records.length = count;
  state.searchRecords = records;

  // Also ensure curated single chars exist in singleCharIndex
  for (const rec of state.curatedRecords) {
    if (rec.w.length === 1) {
      state.singleCharIndex.set(rec.w, rec);
    }
  }
}

async function safeFetchJson(url) {
  if (typeof globalThis.fetch !== 'function') return null;
  try {
    const resp = await globalThis.fetch(url, { cache: 'default' });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

/**
 * Lazily fetches & caches meta.json, search_index.json, curated_rich.json, radicals.json.
 * Gracefully handles offline/missing files without throwing.
 */
export async function initDictionary(baseUrl = './data/dict') {
  const cleanBase = cleanBaseUrl(baseUrl);
  if (state.initialized && state.baseUrl === cleanBase) {
    return {
      ok: true,
      cached: true,
      meta: getDictMeta(),
      totalEntries: state.searchRecords.length || state.curatedRecords.length,
    };
  }
  if (state.initPromise && state.baseUrl === cleanBase) {
    return state.initPromise;
  }

  state.baseUrl = cleanBase;
  state.initPromise = (async () => {
    const [metaRes, indexRes, curatedRes, radRes] = await Promise.allSettled([
      safeFetchJson(`${cleanBase}/meta.json`),
      safeFetchJson(`${cleanBase}/search_index.json`),
      safeFetchJson(`${cleanBase}/curated_rich.json`),
      safeFetchJson(`${cleanBase}/radicals.json`),
    ]);

    const meta = metaRes.status === 'fulfilled' ? metaRes.value : null;
    const searchIndex = indexRes.status === 'fulfilled' ? indexRes.value : null;
    const curated = curatedRes.status === 'fulfilled' ? curatedRes.value : null;
    const radicals = radRes.status === 'fulfilled' ? radRes.value : null;

    if (meta && typeof meta === 'object') state.meta = meta;
    if (radicals && typeof radicals === 'object') rebuildRadicalMaps(radicals);
    if (Array.isArray(searchIndex) || (curated && typeof curated === 'object')) {
      indexSearchRecords(
        Array.isArray(searchIndex) ? searchIndex : [],
        curated && typeof curated === 'object' ? curated : state.curatedRich
      );
    }

    state.initialized = true;
    state.initPromise = null;
    return {
      ok: Boolean(meta || searchIndex || curated || radicals),
      cached: false,
      meta: getDictMeta(),
      totalEntries: state.searchRecords.length || state.curatedRecords.length,
    };
  })();

  return state.initPromise;
}

/**
 * Hydrate dictionary state directly in memory (for unit tests or preloaded bundles).
 */
export function _hydrateDictionaryData({ meta, searchIndex, curatedRich, radicals, shards } = {}) {
  if (meta !== undefined) state.meta = meta;
  if (radicals !== undefined) rebuildRadicalMaps(radicals);
  if (searchIndex !== undefined || curatedRich !== undefined) {
    indexSearchRecords(
      searchIndex !== undefined ? searchIndex : [],
      curatedRich !== undefined ? curatedRich : state.curatedRich
    );
  }
  if (shards && typeof shards === 'object') {
    state.shardCache.clear();
    for (const [hex, obj] of Object.entries(shards)) {
      state.shardCache.set(`${state.baseUrl}::${hex}`, obj);
    }
  }
  state.initialized = true;
}

export function _resetDictionaryForTests() {
  state.initialized = false;
  state.initPromise = null;
  state.baseUrl = './data/dict';
  state.meta = null;
  state.searchRecords = [];
  state.curatedRich = {};
  state.curatedRecords = [];
  state.radicalsList = BUILTIN_FALLBACK_RADICALS.slice();
  state.radicalByChar = new Map(BUILTIN_FALLBACK_RADICALS.map((r) => [r.r, r]));
  state.charsMap = {};
  state.radicalToChars = new Map();
  state.shardCache.clear();
  state.singleCharIndex.clear();
  memoryStorage.clear();
}

/**
 * Returns loaded meta.json or clean fallback stats.
 */
export function getDictMeta() {
  const localVocabCount = loadLocalVocab().filter((w) => w.status !== 'archived').length;
  if (state.meta && typeof state.meta === 'object') {
    return {
      ...state.meta,
      loaded: true,
      indexed_entries: state.searchRecords.length,
      curated_entries: state.curatedRecords.length,
      radicals_count: state.radicalsList.length,
      notebook_entries: localVocabCount,
    };
  }
  return {
    version: '2.0.0',
    total_entries: Math.max(state.searchRecords.length, state.curatedRecords.length, localVocabCount),
    vi_coverage_entries: Math.max(state.curatedRecords.length, localVocabCount),
    shard_count: 32,
    total_bytes: 0,
    sources: ['local_fallback'],
    loaded: state.initialized,
    indexed_entries: state.searchRecords.length,
    curated_entries: state.curatedRecords.length,
    radicals_count: state.radicalsList.length,
    notebook_entries: localVocabCount,
  };
}

function scoreRecord(rec, ctx) {
  const { qRaw, qNorm, qCompact, hasHanzi, hasViDiacritics, mode } = ctx;
  let score = 0;
  let matchType = '';

  if (hasHanzi) {
    if (rec.w === qRaw) {
      score = 12000;
      matchType = 'hanzi_exact';
    } else if (rec.w.startsWith(qRaw)) {
      score = 7200;
      matchType = 'hanzi_prefix';
    } else if (rec.w.indexOf(qRaw) !== -1) {
      score = 4200;
      matchType = 'hanzi_contains';
    } else {
      return null;
    }
  } else {
    const cnBias = mode === 'cn' ? 1800 : mode === 'vi' ? -900 : 0;
    const viBias = mode === 'vi' ? 2000 : mode === 'cn' ? -900 : hasViDiacritics ? 900 : 0;

    // 1. Pinyin check (when mode !== 'vi' OR fallback)
    if (qCompact && rec.pyCompact) {
      if (rec.pyCompact === qCompact || rec.pySpaced === qNorm) {
        const s = 8600 + cnBias;
        if (s > score) {
          score = s;
          matchType = 'pinyin_exact';
        }
      } else if (rec.pyCompact.startsWith(qCompact) || rec.pySpaced.startsWith(qNorm)) {
        const s = 5400 + cnBias;
        if (s > score) {
          score = s;
          matchType = 'pinyin_prefix';
        }
      }
    }

    // 2. Hán Việt check
    if (qNorm && rec.hvNorm) {
      if (rec.hvNorm === qNorm) {
        const s = 8100 + Math.round(cnBias * 0.6);
        if (s > score) {
          score = s;
          matchType = 'han_viet_exact';
        }
      } else if (rec.hvNorm.startsWith(qNorm) || rec.hvNorm.indexOf(' ' + qNorm) !== -1) {
        const s = 4800 + Math.round(cnBias * 0.5);
        if (s > score) {
          score = s;
          matchType = 'han_viet_prefix';
        }
      } else if (qNorm.length >= 2 && rec.hvNorm.indexOf(qNorm) !== -1) {
        const s = 2600 + Math.round(cnBias * 0.3);
        if (s > score) {
          score = s;
          matchType = 'han_viet_contains';
        }
      }
    }

    // 3. Vietnamese meaning check
    if (qNorm && rec.viNorm) {
      let viExact = false;
      for (let i = 0; i < rec.viSegments.length; i += 1) {
        if (rec.viSegments[i] === qNorm) {
          viExact = true;
          break;
        }
      }
      if (viExact || rec.viNorm === qNorm) {
        const s = 9000 + viBias;
        if (s > score) {
          score = s;
          matchType = 'vi_exact';
        }
      } else if (
        rec.viNorm.startsWith(qNorm) ||
        rec.viNorm.indexOf(' ' + qNorm) !== -1
      ) {
        const s = 5800 + viBias;
        if (s > score) {
          score = s;
          matchType = 'vi_prefix';
        }
      } else if (rec.viNorm.indexOf(qNorm) !== -1) {
        const s = 3300 + viBias;
        if (s > score) {
          score = s;
          matchType = 'vi_contains';
        }
      }
    }

    if (score <= 0) return null;
  }

  // Quality & popularity tie-breakers
  if (rec.isCurated) score += 500;
  if (rec.inNotebook) score += 400;
  if (rec.hsk) score += 220;
  if (rec.rank && rec.rank < 999999) {
    score += Math.max(0, 420 - Math.log10(rec.rank + 1) * 70);
  }
  score -= rec.w.length * 14;

  return { score, matchType };
}

function getNotebookSearchRecords() {
  const local = loadLocalVocab();
  const out = [];
  for (let i = 0; i < local.length; i += 1) {
    const item = local[i];
    if (!item || item.status === 'archived' || !item.hanzi) continue;
    const vi = String(item.meaning_vi || '');
    const viNorm = normalizeVi(vi);
    const hv = String(item.sino_vi || '');
    out.push({
      w: item.hanzi,
      py: String(item.pinyin || ''),
      pyCompact: normalizePinyinCompact(item.pinyin_plain || item.pinyin || ''),
      pySpaced: normalizePinyinSpaced(item.pinyin_plain || item.pinyin || ''),
      hv,
      hvNorm: normalizeVi(hv),
      vi,
      viNorm,
      viSegments: viNorm ? vi.split(/[;,/()；，]/).map((s) => normalizeVi(s)).filter(Boolean) : [],
      hsk: '',
      rank: 1500,
      isCurated: false,
      inNotebook: true,
    });
  }
  return out;
}

/**
 * Bilingual search across search_index.json + curated_rich.json + local user alibaba vocab.
 * Always returns BOTH Chinese & Vietnamese fields: { w, py, hv, vi, hsk, rank, match_type, in_notebook }.
 * Optimized single-pass bounded top-K scan: < 15 ms even on 60,000+ entries.
 */
export function searchBilingual(query, mode = 'auto', limit = 16) {
  const maxItems = Math.max(1, Math.min(100, Number(limit) || 16));
  const rawMode = String(mode || 'auto').toLowerCase();
  const normalizedMode =
    rawMode === 'cn' || rawMode === 'zh' || rawMode === 'cn-vi'
      ? 'cn'
      : rawMode === 'vi' || rawMode === 'vi-cn'
        ? 'vi'
        : 'auto';

  const qRaw = String(query || '').trim();
  const notebookRecords = getNotebookSearchRecords();
  const notebookSet = new Set(notebookRecords.map((r) => r.w));

  if (!qRaw) {
    const seen = new Set();
    const popular = [];
    for (const src of [state.curatedRecords, notebookRecords, state.searchRecords]) {
      for (let i = 0; i < src.length && popular.length < maxItems; i += 1) {
        const rec = src[i];
        if (seen.has(rec.w)) continue;
        seen.add(rec.w);
        popular.push({
          w: rec.w,
          py: rec.py,
          hv: rec.hv,
          vi: rec.vi,
          hsk: rec.hsk,
          rank: rec.rank,
          match_type: 'popular',
          in_notebook: notebookSet.has(rec.w),
        });
      }
    }
    return popular;
  }

  const hasHanzi = HANZI_CHAR_RE.test(qRaw);
  const hasViDiacritics = VI_DIACRITIC_RE.test(qRaw);
  const qNorm = normalizeVi(qRaw);
  const qCompact = normalizePinyinCompact(qRaw);

  const ctx = { qRaw, qNorm, qCompact, hasHanzi, hasViDiacritics, mode: normalizedMode };

  // Keep a small bounded top-K pool (deduplicated by Hanzi word)
  const poolCap = maxItems * 3;
  const topByWord = new Map();
  let minScoreInPool = -Infinity;

  const consider = (rec) => {
    const scored = scoreRecord(rec, ctx);
    if (!scored) return;
    if (topByWord.size >= poolCap && scored.score <= minScoreInPool && !topByWord.has(rec.w)) {
      return;
    }
    const existing = topByWord.get(rec.w);
    if (existing) {
      // Merge richer fields & keep highest score
      if (scored.score > existing._score) {
        existing._score = scored.score;
        existing.match_type = scored.matchType;
      }
      if (!existing.py && rec.py) existing.py = rec.py;
      if (!existing.hv && rec.hv) existing.hv = rec.hv;
      if (!existing.vi && rec.vi) existing.vi = rec.vi;
      if (!existing.hsk && rec.hsk) existing.hsk = rec.hsk;
      if (rec.rank < existing.rank) existing.rank = rec.rank;
      if (rec.inNotebook) existing.in_notebook = true;
      return;
    }

    topByWord.set(rec.w, {
      w: rec.w,
      py: rec.py || '',
      hv: rec.hv || '',
      vi: rec.vi || '',
      hsk: rec.hsk || '',
      rank: rec.rank || 999999,
      match_type: scored.matchType,
      in_notebook: Boolean(rec.inNotebook || notebookSet.has(rec.w)),
      _score: scored.score,
    });

    if (topByWord.size > poolCap * 1.5) {
      const sorted = Array.from(topByWord.values()).sort((a, b) => b._score - a._score);
      topByWord.clear();
      for (let i = 0; i < poolCap; i += 1) {
        topByWord.set(sorted[i].w, sorted[i]);
      }
      minScoreInPool = sorted[poolCap - 1]._score;
    }
  };

  for (let i = 0; i < state.curatedRecords.length; i += 1) {
    consider(state.curatedRecords[i]);
  }
  for (let i = 0; i < notebookRecords.length; i += 1) {
    consider(notebookRecords[i]);
  }
  for (let i = 0; i < state.searchRecords.length; i += 1) {
    consider(state.searchRecords[i]);
  }

  return Array.from(topByWord.values())
    .sort((a, b) => b._score - a._score || a.rank - b.rank)
    .slice(0, maxItems)
    .map(({ _score, ...clean }) => clean);
}

/**
 * Local user lookup counter & personal notes helpers.
 */
export function getLookupCount(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return 0;
  const counts = readStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, {});
  return Math.max(0, Number(counts?.[key]) || 0);
}

function incrementLookupCount(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return 0;
  const counts = readStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, {});
  const next = (Number(counts?.[key]) || 0) + 1;
  counts[key] = next;
  writeStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, counts);
  return next;
}

export function getUserNotes(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return [];
  const all = readStoreJson(STORAGE_KEYS.USER_NOTES, {});
  return Array.isArray(all?.[key]) ? all[key].slice() : [];
}

export function addUserNote(hanzi, text, author = 'Bơ') {
  const key = String(hanzi || '').trim();
  const cleanText = String(text || '').trim();
  if (!key) return [];
  const all = readStoreJson(STORAGE_KEYS.USER_NOTES, {});
  const list = Array.isArray(all?.[key]) ? all[key].slice() : [];
  if (!cleanText) return list;

  const note = {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    author: String(author || 'Bơ').trim() || 'Bơ',
    text: cleanText,
    created_at: new Date().toISOString(),
  };
  list.unshift(note);
  all[key] = list.slice(0, 50);
  writeStoreJson(STORAGE_KEYS.USER_NOTES, all);
  return all[key].slice();
}

function getCachedAiEnrichment(hanzi) {
  const all = readStoreJson(STORAGE_KEYS.AI_CACHE, {});
  return all && typeof all === 'object' ? all[hanzi] || null : null;
}

function saveCachedAiEnrichment(hanzi, payload) {
  const all = readStoreJson(STORAGE_KEYS.AI_CACHE, {});
  all[hanzi] = {
    ...payload,
    cached_at: new Date().toISOString(),
  };
  // Keep cache bounded to 300 most recently enriched words to protect localStorage quota
  const keys = Object.keys(all);
  if (keys.length > 300) {
    keys
      .sort((a, b) => String(all[a]?.cached_at || '').localeCompare(String(all[b]?.cached_at || '')))
      .slice(0, keys.length - 300)
      .forEach((oldKey) => delete all[oldKey]);
  }
  writeStoreJson(STORAGE_KEYS.AI_CACHE, all);
}

function buildCharBreakdown(hanzi) {
  const chars = Array.from(String(hanzi || '')).filter((ch) => HANZI_CHAR_RE.test(ch));
  return chars.map((ch) => {
    const cInfo = state.charsMap[ch] || null;
    const single = state.singleCharIndex.get(ch) || null;
    const radChar = cInfo?.rad || '';
    const radObj = radChar ? state.radicalByChar.get(radChar) : null;
    return {
      ch,
      rad: radChar,
      rad_hv: radObj?.hv || '',
      rad_vi: radObj?.vi || '',
      rad_py: radObj?.py || '',
      rad_strokes: radObj?.strokes || 0,
      decomp: cInfo?.decomp || '',
      hv: cInfo?.hv || single?.hv || '',
      py: single?.py || '',
      vi: cInfo?.vi || single?.vi || '',
    };
  });
}

async function fetchShard(shardHex, baseUrl) {
  const cleanBase = cleanBaseUrl(baseUrl);
  const cacheKey = `${cleanBase}::${shardHex}`;
  if (state.shardCache.has(cacheKey)) {
    return state.shardCache.get(cacheKey);
  }
  const data = await safeFetchJson(`${cleanBase}/shards/${shardHex}.json`);
  if (data && typeof data === 'object') {
    state.shardCache.set(cacheKey, data);
    return data;
  }
  return null;
}

/**
 * Full Hanzii-grade lookup:
 * Fetches shard -> merges curated_rich -> merges local notebook -> merges cached AI enrichment
 * -> attaches character radical breakdown, lookup count, and personal notes.
 * Never crashes even for unseen phrases (builds a clean synthetic breakdown).
 */
export async function lookupWordFull(hanzi, baseUrl = './data/dict') {
  const key = String(hanzi || '').trim();
  if (!key) return null;

  const cleanBase = cleanBaseUrl(baseUrl);
  if (!state.initialized) {
    await initDictionary(cleanBase);
  }

  const shardHex = fnv1aShardHex(key);
  const shard = await fetchShard(shardHex, cleanBase);
  const shardEntry = shard && typeof shard === 'object' ? shard[key] || null : null;
  const curatedEntry = state.curatedRich[key] || null;
  const aiCached = getCachedAiEnrichment(key);

  const notebookWords = loadLocalVocab();
  const notebookEntry = notebookWords.find((w) => w.hanzi_key === key || w.hanzi === key) || null;

  const charBreakdown = buildCharBreakdown(key);
  const syntheticHv = charBreakdown.map((c) => c.hv).filter(Boolean).join(' ');
  const syntheticRad = charBreakdown.find((c) => c.rad)?.rad || '';
  const syntheticPy = charBreakdown.map((c) => c.py).filter(Boolean).join(' ');

  const foundInAnySource = Boolean(shardEntry || curatedEntry || notebookEntry || aiCached);

  // Merge base -> notebook -> curated -> AI cache (curated wins over shard; AI fills missing sections)
  const merged = {
    w: key,
    tr: curatedEntry?.tr || shardEntry?.tr || notebookEntry?.traditional || '',
    py: curatedEntry?.py || shardEntry?.py || notebookEntry?.pinyin || aiCached?.py || syntheticPy || '',
    pys: [],
    hv: curatedEntry?.hv || shardEntry?.hv || notebookEntry?.sino_vi || aiCached?.hv || syntheticHv || '',
    rad: curatedEntry?.rad || shardEntry?.rad || syntheticRad || '',
    hsk: curatedEntry?.hsk || shardEntry?.hsk || aiCached?.hsk || '',
    tocfl: curatedEntry?.tocfl || shardEntry?.tocfl || aiCached?.tocfl || '',
    rank: curatedEntry?.rank || shardEntry?.rank || 0,
    vi: curatedEntry?.vi || shardEntry?.vi || notebookEntry?.meaning_vi || aiCached?.vi || '',
    pos_defs: [],
    mw: [],
    syn: [],
    cmp: [],
    diff: [],
    cultural_note: curatedEntry?.cultural_note || aiCached?.cultural_note || '',
    char_breakdown: charBreakdown,
    in_notebook: Boolean(notebookEntry && notebookEntry.status !== 'archived'),
    ai_enriched: Boolean(aiCached),
    synthetic: !foundInAnySource,
    shard: shardHex,
  };

  // Polyphones list
  const pySet = new Set();
  if (merged.py) pySet.add(merged.py);
  for (const list of [curatedEntry?.pys, shardEntry?.pys, aiCached?.pys]) {
    if (Array.isArray(list)) list.filter(Boolean).forEach((p) => pySet.add(String(p)));
  }
  merged.pys = Array.from(pySet);

  // POS definitions
  if (Array.isArray(curatedEntry?.pos_defs) && curatedEntry.pos_defs.length > 0) {
    merged.pos_defs = curatedEntry.pos_defs;
  } else if (Array.isArray(aiCached?.pos_defs) && aiCached.pos_defs.length > 0) {
    merged.pos_defs = aiCached.pos_defs;
  } else if (Array.isArray(shardEntry?.pos_defs) && shardEntry.pos_defs.length > 0) {
    merged.pos_defs = shardEntry.pos_defs;
  } else if (notebookEntry && (notebookEntry.meaning_vi || notebookEntry.example_cn)) {
    merged.pos_defs = [
      {
        pos: notebookEntry.pos && !/^\[.*\]$/.test(notebookEntry.pos) ? notebookEntry.pos : 'Sổ tay alibaba',
        items: [
          {
            vi: notebookEntry.meaning_vi || 'Từ trong sổ tay alibaba',
            cn_gloss: '',
            examples: notebookEntry.example_cn
              ? [{ cn: notebookEntry.example_cn, py: '', vi: notebookEntry.example_vi || '' }]
              : [],
          },
        ],
      },
    ];
  } else if (!foundInAnySource && charBreakdown.length > 0) {
    const charItems = charBreakdown
      .filter((c) => c.vi || c.hv)
      .map((c) => ({
        vi: `${c.ch}${c.py ? ` (${c.py})` : ''}${c.hv ? ` [${c.hv}]` : ''}: ${c.vi || 'Hán tự thành phần'}`,
        cn_gloss: c.decomp ? `Cấu tạo: ${c.decomp}` : '',
        examples: [],
      }));
    if (charItems.length > 0) {
      merged.pos_defs = [{ pos: 'Phân tích từng chữ Hán', items: charItems }];
      if (!merged.vi) {
        merged.vi = charBreakdown.map((c) => c.vi || c.hv || c.ch).filter(Boolean).join(' · ');
      }
    }
  }

  // Measure words, synonyms, compounds, confusable distinctions
  merged.mw =
    (Array.isArray(curatedEntry?.mw) && curatedEntry.mw.length > 0 && curatedEntry.mw) ||
    (Array.isArray(aiCached?.mw) && aiCached.mw.length > 0 && aiCached.mw) ||
    (Array.isArray(shardEntry?.mw) ? shardEntry.mw : []);

  merged.syn =
    (Array.isArray(curatedEntry?.syn) && curatedEntry.syn.length > 0 && curatedEntry.syn) ||
    (Array.isArray(aiCached?.syn) && aiCached.syn.length > 0 && aiCached.syn) ||
    (Array.isArray(shardEntry?.syn) ? shardEntry.syn : []);

  merged.cmp = (
    (Array.isArray(curatedEntry?.cmp) && curatedEntry.cmp.length > 0 && curatedEntry.cmp) ||
    (Array.isArray(shardEntry?.cmp) && shardEntry.cmp.length > 0 && shardEntry.cmp) ||
    (Array.isArray(aiCached?.cmp) ? aiCached.cmp : [])
  ).slice();

  // Dynamically enrich compounds from loaded index when curated/shard has fewer than 6
  if (merged.cmp.length < 6 && state.searchRecords.length > 0) {
    const seenCmp = new Set(merged.cmp.map((c) => c?.w).filter(Boolean));
    const dynamicCompounds = findCompoundsForWord(key, 10);
    for (let i = 0; i < dynamicCompounds.length && merged.cmp.length < 10; i += 1) {
      const item = dynamicCompounds[i];
      if (!item || !item.w || seenCmp.has(item.w)) continue;
      seenCmp.add(item.w);
      merged.cmp.push(item);
    }
  }

  merged.diff =
    (Array.isArray(curatedEntry?.diff) && curatedEntry.diff.length > 0 && curatedEntry.diff) ||
    (Array.isArray(aiCached?.diff) && aiCached.diff.length > 0 && aiCached.diff) ||
    (Array.isArray(shardEntry?.diff) ? shardEntry.diff : []);

  merged.lookup_count = incrementLookupCount(key);
  merged.user_notes = getUserNotes(key);

  return merged;
}

/**
 * Returns compact dictionary records `{ w, py, hv, vi, hsk }` sampled across
 * curatedRecords + local notebook + searchRecords so quiz engines can pull
 * realistic Vietnamese meanings and Hanzi distractors in <2ms.
 */
export function getDictionarySamplePool(limit = 120) {
  const maxItems = Math.max(1, Math.min(500, Number(limit) || 120));
  const out = [];
  const seen = new Set();

  const pushRec = (rec) => {
    if (!rec || !rec.w || seen.has(rec.w)) return false;
    const vi = String(rec.vi || '').trim();
    const py = String(rec.py || '').trim();
    if (!vi && !py) return false;
    seen.add(rec.w);
    out.push({
      w: rec.w,
      py,
      hv: String(rec.hv || '').trim(),
      vi,
      hsk: String(rec.hsk || '').trim(),
    });
    return true;
  };

  // 1. Curated high-craft words first
  for (let i = 0; i < state.curatedRecords.length && out.length < maxItems; i += 1) {
    pushRec(state.curatedRecords[i]);
  }

  // 2. Local user alibaba notebook words
  const notebookRecords = getNotebookSearchRecords();
  for (let i = 0; i < notebookRecords.length && out.length < maxItems; i += 1) {
    pushRec(notebookRecords[i]);
  }

  // 3. Deterministically stride across searchRecords for diverse lengths & HSK levels
  const totalSearch = state.searchRecords.length;
  if (totalSearch > 0 && out.length < maxItems) {
    const remaining = maxItems - out.length;
    const step = Math.max(1, Math.floor(totalSearch / Math.max(remaining * 2, 1)));
    for (let i = 0; i < totalSearch && out.length < maxItems; i += step) {
      pushRec(state.searchRecords[i]);
    }
    // Fill any tail slots linearly from top of index
    for (let i = 0; i < totalSearch && out.length < maxItems; i += 1) {
      pushRec(state.searchRecords[i]);
    }
  }

  return out;
}

/**
 * Scans curatedRecords then searchRecords for multi-character entries containing `hanzi`
 * (with `rec.w !== hanzi`), sorted by curated -> HSK -> frequency rank, returning `{ w, py, hv, vi }`.
 */
export function findCompoundsForWord(hanzi, limit = 10) {
  const key = String(hanzi || '').trim();
  if (!key) return [];
  const maxItems = Math.max(1, Math.min(50, Number(limit) || 10));

  const candidates = [];
  const seen = new Set();

  const collectFrom = (records) => {
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec || !rec.w || rec.w === key || rec.w.length <= key.length) continue;
      if (rec.w.indexOf(key) === -1) continue;
      if (seen.has(rec.w)) continue;
      seen.add(rec.w);
      candidates.push(rec);
    }
  };

  collectFrom(state.curatedRecords);
  collectFrom(state.searchRecords);

  candidates.sort((a, b) => {
    if (Boolean(a.isCurated) !== Boolean(b.isCurated)) return a.isCurated ? -1 : 1;
    if (Boolean(a.hsk) !== Boolean(b.hsk)) return a.hsk ? -1 : 1;
    const rankDiff = (a.rank || 999999) - (b.rank || 999999);
    if (rankDiff !== 0) return rankDiff;
    return a.w.length - b.w.length;
  });

  return candidates.slice(0, maxItems).map((rec) => ({
    w: rec.w,
    py: rec.py || '',
    hv: rec.hv || '',
    vi: rec.vi || '',
  }));
}

/**
 * Looks up single-character Pinyin from `state.singleCharIndex` (or curatedRich fallback).
 */
export function getSingleCharPinyin(ch) {
  const key = String(ch || '').trim();
  if (!key) return '';
  const single = state.singleCharIndex.get(key);
  if (single && single.py) return String(single.py);
  const curated = state.curatedRich[key];
  if (curated && curated.py) return String(curated.py);
  return '';
}

/**
 * Returns rich starter/curated word previews (`肚子`, `缝`, `阿里巴巴`, `供应商`, `采购`, ...)
 * from loaded `curatedRich` or built-in starter fallback list.
 */
export function getCuratedShowcaseWords(limit = 18) {
  const maxItems = Math.max(1, Math.min(50, Number(limit) || 18));
  const out = [];
  const seen = new Set();

  const pushCuratedEntry = (k, entry) => {
    const w = String(entry?.w || k || '').trim();
    if (!w || seen.has(w)) return;
    seen.add(w);
    out.push({
      w,
      py: String(entry?.py || (Array.isArray(entry?.pys) ? entry.pys[0] : '') || ''),
      hv: String(entry?.hv || ''),
      vi: String(entry?.vi || entry?.pos_defs?.[0]?.items?.[0]?.vi || ''),
      hsk: String(entry?.hsk || ''),
      rad: String(entry?.rad || ''),
    });
  };

  if (state.curatedRich && Object.keys(state.curatedRich).length > 0) {
    for (const key of SHOWCASE_PREFERRED_ORDER) {
      if (out.length >= maxItems) break;
      if (state.curatedRich[key]) {
        pushCuratedEntry(key, state.curatedRich[key]);
      }
    }
    for (const [k, entry] of Object.entries(state.curatedRich)) {
      if (out.length >= maxItems) break;
      pushCuratedEntry(k, entry);
    }
  }

  for (let i = 0; i < BUILTIN_SHOWCASE_FALLBACK.length && out.length < maxItems; i += 1) {
    const fb = BUILTIN_SHOWCASE_FALLBACK[i];
    if (seen.has(fb.w)) continue;
    seen.add(fb.w);
    out.push({ ...fb });
  }

  return out.slice(0, maxItems);
}

/**
 * Returns all 214 Kangxi radicals grouped by stroke count (plus flat array & lookup map).
 */
export function getRadicalsList() {
  const byStrokesObj = {};
  for (const rad of state.radicalsList) {
    const s = Math.max(1, Number(rad.strokes) || 1);
    if (!byStrokesObj[s]) byStrokesObj[s] = [];
    byStrokesObj[s].push(rad);
  }
  const groups = Object.keys(byStrokesObj)
    .map(Number)
    .sort((a, b) => a - b)
    .map((strokes) => ({
      strokes,
      radicals: byStrokesObj[strokes],
    }));

  return {
    total: state.radicalsList.length,
    radicals: state.radicalsList.slice(),
    groups,
    by_strokes: byStrokesObj,
  };
}

/**
 * Finds all dictionary words/characters containing the given Kangxi radical.
 */
export function searchByRadical(radicalChar, limit = 60) {
  const target = String(radicalChar || '').trim();
  if (!target) return [];
  const maxItems = Math.max(1, Math.min(200, Number(limit) || 60));

  const matchingChars = new Set(state.radicalToChars.get(target) || []);
  matchingChars.add(target);

  const results = [];
  const seen = new Set();

  // 1. Single characters from charsMap with this radical (enriched with pinyin & vi)
  for (const ch of matchingChars) {
    if (seen.has(ch)) continue;
    const cInfo = state.charsMap[ch];
    const idxRec = state.singleCharIndex.get(ch);
    const curRec = state.curatedRich[ch];
    if (!cInfo && !idxRec && !curRec) continue;

    seen.add(ch);
    results.push({
      w: ch,
      py: curRec?.py || idxRec?.py || '',
      hv: curRec?.hv || cInfo?.hv || idxRec?.hv || '',
      vi: curRec?.vi || idxRec?.vi || cInfo?.vi || '',
      hsk: curRec?.hsk || idxRec?.hsk || '',
      rank: curRec?.rank || idxRec?.rank || 50000,
      rad: target,
      decomp: cInfo?.decomp || '',
      is_single_char: true,
    });
  }

  // 2. Multi-character words containing those characters from curated + search_index
  const scanWords = (records) => {
    for (let i = 0; i < records.length && results.length < maxItems * 3; i += 1) {
      const rec = records[i];
      if (seen.has(rec.w)) continue;
      let hit = false;
      for (const ch of rec.w) {
        if (matchingChars.has(ch)) {
          hit = true;
          break;
        }
      }
      if (hit) {
        seen.add(rec.w);
        results.push({
          w: rec.w,
          py: rec.py,
          hv: rec.hv,
          vi: rec.vi,
          hsk: rec.hsk,
          rank: rec.rank,
          rad: target,
          decomp: '',
          is_single_char: rec.w.length === 1,
        });
      }
    }
  };

  scanWords(state.curatedRecords);
  scanWords(state.searchRecords);

  return results
    .sort((a, b) => {
      if (a.is_single_char !== b.is_single_char) return a.is_single_char ? -1 : 1;
      if (Boolean(a.hsk) !== Boolean(b.hsk)) return a.hsk ? -1 : 1;
      return (a.rank || 999999) - (b.rank || 999999);
    })
    .slice(0, maxItems);
}

async function callGeminiJson(apiKey, preferredModel, promptText, temperature = 0.3) {
  const models = [preferredModel, ...MODEL_FALLBACK_CHAIN].filter(
    (m, i, arr) => m && arr.indexOf(m) === i
  );
  let lastErr = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: {
            temperature,
            responseMimeType: 'application/json',
          },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim() || '';
      const parsed = extractJsonFromAiText(text);
      if (parsed && typeof parsed === 'object') {
        return { parsed, model };
      }
      throw new Error('Gemini không trả về JSON hợp lệ');
    } catch (err) {
      lastErr = err;
      if (err?.status && ![400, 404, 429, 500, 503].includes(err.status)) break;
    }
  }
  throw lastErr || new Error('Không thể kết nối Gemini API');
}

/**
 * Calls Gemini API (gemini-2.5-flash -> gemini-2.5-flash-lite fallback) to generate
 * full Hanzii-grade missing sections (pos_defs, mw, syn, diff, cultural_note) in strict JSON,
 * caches in localStorage (alibaba_dict_ai_cache_v1), and returns the enriched word object.
 */
export async function enrichWordWithGemini(wordObj, settings = {}) {
  const baseObj = typeof wordObj === 'string' ? { w: wordObj } : { ...(wordObj || {}) };
  const hanzi = String(baseObj.w || baseObj.hanzi || '').trim();
  if (!hanzi) {
    throw new Error('Thiếu từ tiếng Trung cần phân tích AI.');
  }

  if (!settings?.forceRefresh) {
    const cached = getCachedAiEnrichment(hanzi);
    if (cached) {
      return {
        ...baseObj,
        py: baseObj.py || cached.py || '',
        hv: baseObj.hv || cached.hv || '',
        vi: baseObj.vi || cached.vi || '',
        pos_defs: Array.isArray(cached.pos_defs) && cached.pos_defs.length ? cached.pos_defs : baseObj.pos_defs || [],
        mw: Array.isArray(cached.mw) && cached.mw.length ? cached.mw : baseObj.mw || [],
        syn: Array.isArray(cached.syn) && cached.syn.length ? cached.syn : baseObj.syn || [],
        diff: Array.isArray(cached.diff) && cached.diff.length ? cached.diff : baseObj.diff || [],
        cultural_note: cached.cultural_note || baseObj.cultural_note || '',
        ai_enriched: true,
        source: 'ai_cache',
      };
    }
  }

  const apiKey = String(settings?.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Chưa nhập Gemini API Key miễn phí trong mục Cài đặt (⚙️) để dùng tính năng ✨ AI phân tích chuyên sâu.');
  }

  const prompt = [
    'Bạn là chuyên gia từ điển Trung-Việt chuẩn Hanzii Dict & gia sư tiếng Trung cho người Việt.',
    `Hãy phân tích chuyên sâu từ tiếng Trung: "${hanzi}"${baseObj.py ? ` (${baseObj.py})` : ''}${baseObj.vi ? ` — nghĩa cơ bản: ${baseObj.vi}` : ''}.`,
    'Trả về DUY NHẤT 1 JSON hợp lệ theo đúng cấu trúc:',
    '{',
    '  "py": "pinyin chuẩn có dấu thanh",',
    '  "pys": ["các cách đọc nếu có đa âm"],',
    '  "hv": "ÂM HÁN VIỆT IN HOA",',
    '  "vi": "nghĩa tiếng Việt cốt lõi ngắn gọn",',
    '  "hsk": "HSK X hoặc chuỗi rỗng",',
    '  "pos_defs": [',
    '    {',
    '      "pos": "Danh từ / Động từ / Tính từ...",',
    '      "items": [',
    '        {',
    '          "vi": "Nghĩa tiếng Việt rõ ràng",',
    '          "cn_gloss": "Giải thích ngắn gọn bằng tiếng Trung đơn giản",',
    '          "examples": [',
    '            { "cn": "Câu ví dụ tự nhiên có chứa từ này", "py": "Pinyin câu ví dụ", "vi": "Dịch tiếng Việt tự nhiên" }',
    '          ]',
    '        }',
    '      ]',
    '    }',
    '  ],',
    '  "mw": [',
    '    { "mw": "个", "py": "gè", "phrase_cn": "一个...", "phrase_py": "yí gè ...", "pattern": "số + lượng từ + danh từ" }',
    '  ],',
    '  "syn": [',
    '    { "w": "từ cận nghĩa", "py": "pinyin", "vi": "nghĩa ngắn" }',
    '  ],',
    '  "diff": [',
    '    { "pair": "Từ A ⇄ Từ B", "explain_vi": "Phân biệt ngắn gọn, dễ nhớ khi nào dùng A và khi nào dùng B" }',
    '  ],',
    '  "cultural_note": "1-2 câu ghi chú văn hóa / ngữ cảnh dùng thực tế tại Trung Quốc hoặc thương mại"',
    '}',
  ].join('\n');

  const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.25);

  const aiPayload = {
    py: String(parsed.py || baseObj.py || '').trim(),
    pys: Array.isArray(parsed.pys) ? parsed.pys.filter(Boolean).map(String) : [],
    hv: String(parsed.hv || baseObj.hv || '').trim().toUpperCase(),
    vi: String(parsed.vi || baseObj.vi || '').trim(),
    hsk: String(parsed.hsk || baseObj.hsk || '').trim(),
    pos_defs: Array.isArray(parsed.pos_defs) ? parsed.pos_defs : [],
    mw: Array.isArray(parsed.mw) ? parsed.mw : [],
    syn: Array.isArray(parsed.syn) ? parsed.syn : [],
    diff: Array.isArray(parsed.diff) ? parsed.diff : [],
    cultural_note: String(parsed.cultural_note || '').trim(),
    ai_model: model,
  };

  saveCachedAiEnrichment(hanzi, aiPayload);

  return {
    ...baseObj,
    w: hanzi,
    py: baseObj.py || aiPayload.py,
    pys: Array.from(new Set([...(baseObj.pys || []), ...(aiPayload.pys || []), aiPayload.py].filter(Boolean))),
    hv: baseObj.hv || aiPayload.hv,
    vi: baseObj.vi || aiPayload.vi,
    hsk: baseObj.hsk || aiPayload.hsk,
    pos_defs: aiPayload.pos_defs.length ? aiPayload.pos_defs : baseObj.pos_defs || [],
    mw: aiPayload.mw.length ? aiPayload.mw : baseObj.mw || [],
    syn: aiPayload.syn.length ? aiPayload.syn : baseObj.syn || [],
    diff: aiPayload.diff.length ? aiPayload.diff : baseObj.diff || [],
    cultural_note: aiPayload.cultural_note || baseObj.cultural_note || '',
    ai_enriched: true,
    ai_model: model,
    source: 'gemini_live',
  };
}
