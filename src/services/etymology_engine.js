/**
 * HanCidian v8.3.0 — Diachronic Etymology & Ancient Script Engine
 * Pure ES Module, zero external dependencies; runs identically in Browser & Node 20+.
 *
 * Sharding hashes (32-bit FNV-1a) are guaranteed bit-for-bit identical to Python
 * `scripts/build_v83_etymology_78633.py`:
 *   - char_history: & 15 (16 shards: 00.json .. 0f.json)
 *   - word_history: & 31 (32 shards: 00.json .. 1f.json)
 *   - svg_packs:    & 63 (64 packs:  00.json .. 3f.json on Cloudflare R2)
 */

export const DEFAULT_ETYMOLOGY_BASE = './data/dict_v8';

const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const HEX_SHARD_RE = /^[0-9a-f]{2}$/i;
const FONT_STYLE_ID = 'hcHistoricalScriptFonts';
const MAX_UNIQUE_HANZI = 16;

const WORD_LAYER_LABELS_VI = Object.freeze({
  char: 'Đơn tự gốc',
  idiom: 'Thành ngữ cổ (成语)',
  classic_cmp: 'Từ ghép cổ – văn ngôn',
  sino_mod: 'Từ Hán–Việt hiện đại',
  modern_cmp: 'Từ ghép phổ thông hiện đại',
  colloq_2027: 'Khẩu ngữ đương đại 2027',
});

const DEFAULT_ATTRIBUTIONS = Object.freeze([
  'Tiểu triện: Kaiyuan Small Seal (SIL OFL 1.1) & CNS11643 中文標準交換碼全字庫 (OGDL-Taiwan-1.0)',
  'Giáp cốt văn: Oracular 鏡原甲骨文 (SIL OFL 1.1), hanzi-glyphs-svg (CC0 1.0) & Zenodo JGW v0.3 (CC BY 4.0)',
  'Kim văn & Hán Lệ: hanzi-glyphs-svg (CC0 1.0)',
  'Lệ thư: Aoyagi Kouzan Reisho (Public Domain) · Chính khải: LXGW WenKai (SIL OFL 1.1)',
  'Dữ liệu chữ & điển tích: Thuyết văn giải tự (Apache 2.0), MakeMeAHanzi, chinese-xinhua (MIT), PHONO-ML (CC BY 4.0), CVDICT (CC BY-SA 4.0)',
]);

const etymState = {
  metaCache: new Map(),      // Map<baseUrl, object>
  metaPending: new Map(),    // Map<baseUrl, Promise<object|null>>
  wordShards: new Map(),     // Map<`${baseUrl}::${hex32}`, object>
  wordPending: new Map(),    // Map<`${baseUrl}::${hex32}`, Promise<object|null>>
  charShards: new Map(),     // Map<`${baseUrl}::${hex16}`, object>
  charPending: new Map(),    // Map<`${baseUrl}::${hex16}`, Promise<object|null>>
  svgPacks: new Map(),       // Map<`${workerBase}::${hex64}`, object>
  svgPending: new Map(),     // Map<`${workerBase}::${hex64}`, Promise<object|null>>
  hydratedMeta: null,
  hydratedWordShards: new Map(), // Map<hex32, object>
  hydratedCharShards: new Map(), // Map<hex16, object>
  hydratedSvgPacks: new Map(),   // Map<hex64, object>
};

function cleanUrl(url, fallback = '') {
  return String(url || fallback).trim().replace(/\/+$/, '');
}

/**
 * Exact 32-bit FNV-1a hash matching Python `build_v83_etymology_78633.py`:
 *   h = 0x811c9dc5
 *   for ch in s: h ^= ord(ch); h = (h * 0x01000193) & 0xffffffff
 */
export function fnv1a32(str) {
  let h = 0x811c9dc5;
  for (const ch of String(str || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 16-shard lowercase 2-digit hex bucket (`& 15`) for `char_history/`. */
export function fnv1aHex16(str) {
  return (fnv1a32(str) & 15).toString(16).padStart(2, '0');
}

/** 32-shard lowercase 2-digit hex bucket (`& 31`) for `word_history/`. */
export function fnv1aHex32(str) {
  return (fnv1a32(str) & 31).toString(16).padStart(2, '0');
}

/** 64-pack lowercase 2-digit hex bucket (`& 63`) for R2 `svg_packs/`. */
export function fnv1aHex64(str) {
  return (fnv1a32(str) & 63).toString(16).padStart(2, '0');
}

/**
 * Extracts unique Hanzi characters in order of appearance, capped at 16.
 */
export function extractUniqueHanziChars(word) {
  const out = [];
  const seen = new Set();
  for (const ch of String(word || '')) {
    if (!HANZI_CHAR_RE.test(ch)) continue;
    if (seen.has(ch)) continue;
    seen.add(ch);
    out.push(ch);
    if (out.length >= MAX_UNIQUE_HANZI) break;
  }
  return out;
}

function extractAllHanziChars(word) {
  const out = [];
  for (const ch of String(word || '')) {
    if (HANZI_CHAR_RE.test(ch)) out.push(ch);
  }
  return out;
}

async function safeFetchJson(url) {
  if (typeof globalThis.fetch !== 'function') return null;
  try {
    const res = await globalThis.fetch(url, { method: 'GET' });
    if (!res || !res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function isShardMapObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const keys = Object.keys(input);
  if (keys.length === 0) return true;
  return keys.every((k) => {
    const v = input[k];
    return HEX_SHARD_RE.test(k) && v && typeof v === 'object' && !Array.isArray(v);
  });
}

function normalizeShardedInput(input, shardFn) {
  const out = new Map();
  if (!input || typeof input !== 'object') return out;
  if (isShardMapObject(input)) {
    for (const [k, v] of Object.entries(input)) {
      if (v && typeof v === 'object') {
        out.set(k.toLowerCase(), { ...v });
      }
    }
    return out;
  }
  // Raw dictionary { wordOrChar: entry } -> bucket using exact FNV-1a shardFn
  for (const [k, v] of Object.entries(input)) {
    if (!k || !v || typeof v !== 'object') continue;
    const hex = shardFn(k);
    let bucket = out.get(hex);
    if (!bucket) {
      bucket = {};
      out.set(hex, bucket);
    }
    bucket[k] = v;
  }
  return out;
}

/**
 * Resets all in-memory etymology caches and mounted test fixtures.
 */
export function _resetEtymologyForTests() {
  etymState.metaCache.clear();
  etymState.metaPending.clear();
  etymState.wordShards.clear();
  etymState.wordPending.clear();
  etymState.charShards.clear();
  etymState.charPending.clear();
  etymState.svgPacks.clear();
  etymState.svgPending.clear();
  etymState.hydratedMeta = null;
  etymState.hydratedWordShards.clear();
  etymState.hydratedCharShards.clear();
  etymState.hydratedSvgPacks.clear();
}

/**
 * Hydrates etymology data directly in memory for Node/unit tests.
 * Each of `wordShards`, `charShards`, `svgPacks` accepts either a shard map
 * `{ '00': { ... }, ... }` or a raw map `{ wordOrChar: entry }`.
 */
export function _hydrateEtymologyDataForTests({
  meta,
  wordShards,
  charShards,
  svgPacks,
} = {}) {
  if (meta && typeof meta === 'object') {
    etymState.hydratedMeta = meta;
    etymState.metaCache.set(DEFAULT_ETYMOLOGY_BASE, meta);
  }
  if (wordShards && typeof wordShards === 'object') {
    const normalized = normalizeShardedInput(wordShards, fnv1aHex32);
    for (const [hex, obj] of normalized.entries()) {
      const merged = { ...(etymState.hydratedWordShards.get(hex) || {}), ...obj };
      etymState.hydratedWordShards.set(hex, merged);
      etymState.wordShards.set(`${DEFAULT_ETYMOLOGY_BASE}::${hex}`, merged);
    }
  }
  if (charShards && typeof charShards === 'object') {
    const normalized = normalizeShardedInput(charShards, fnv1aHex16);
    for (const [hex, obj] of normalized.entries()) {
      const merged = { ...(etymState.hydratedCharShards.get(hex) || {}), ...obj };
      etymState.hydratedCharShards.set(hex, merged);
      etymState.charShards.set(`${DEFAULT_ETYMOLOGY_BASE}::${hex}`, merged);
    }
  }
  if (svgPacks && typeof svgPacks === 'object') {
    const normalized = normalizeShardedInput(svgPacks, fnv1aHex64);
    for (const [hex, obj] of normalized.entries()) {
      const merged = { ...(etymState.hydratedSvgPacks.get(hex) || {}), ...obj };
      etymState.hydratedSvgPacks.set(hex, merged);
    }
  }
}

/**
 * Fetches & caches `${baseUrl}/etymology_meta.json` (fail-soft returns null if offline).
 */
export async function ensureEtymologyMetaLoaded(baseUrl = DEFAULT_ETYMOLOGY_BASE) {
  const cleanBase = cleanUrl(baseUrl, DEFAULT_ETYMOLOGY_BASE);
  if (etymState.metaCache.has(cleanBase)) {
    return etymState.metaCache.get(cleanBase);
  }
  if (etymState.hydratedMeta && cleanBase === DEFAULT_ETYMOLOGY_BASE) {
    return etymState.hydratedMeta;
  }
  if (etymState.metaPending.has(cleanBase)) {
    return etymState.metaPending.get(cleanBase);
  }

  const p = safeFetchJson(`${cleanBase}/etymology_meta.json`).then((data) => {
    etymState.metaPending.delete(cleanBase);
    if (data) {
      etymState.metaCache.set(cleanBase, data);
      return data;
    }
    return etymState.hydratedMeta || null;
  });

  etymState.metaPending.set(cleanBase, p);
  return p;
}

async function fetchWordShard(hex32, baseUrl = DEFAULT_ETYMOLOGY_BASE) {
  const cleanBase = cleanUrl(baseUrl, DEFAULT_ETYMOLOGY_BASE);
  const cacheKey = `${cleanBase}::${hex32}`;
  if (etymState.wordShards.has(cacheKey)) {
    return etymState.wordShards.get(cacheKey);
  }
  if (etymState.wordPending.has(cacheKey)) {
    return etymState.wordPending.get(cacheKey);
  }

  const p = safeFetchJson(`${cleanBase}/word_history/${hex32}.json`).then((data) => {
    etymState.wordPending.delete(cacheKey);
    if (data) {
      etymState.wordShards.set(cacheKey, data);
      return data;
    }
    return etymState.hydratedWordShards.get(hex32) || null;
  });

  etymState.wordPending.set(cacheKey, p);
  return p;
}

async function fetchCharShard(hex16, baseUrl = DEFAULT_ETYMOLOGY_BASE) {
  const cleanBase = cleanUrl(baseUrl, DEFAULT_ETYMOLOGY_BASE);
  const cacheKey = `${cleanBase}::${hex16}`;
  if (etymState.charShards.has(cacheKey)) {
    return etymState.charShards.get(cacheKey);
  }
  if (etymState.charPending.has(cacheKey)) {
    return etymState.charPending.get(cacheKey);
  }

  const p = safeFetchJson(`${cleanBase}/char_history/${hex16}.json`).then((data) => {
    etymState.charPending.delete(cacheKey);
    if (data) {
      etymState.charShards.set(cacheKey, data);
      return data;
    }
    return etymState.hydratedCharShards.get(hex16) || null;
  });

  etymState.charPending.set(cacheKey, p);
  return p;
}

/**
 * Lazy-fetches & caches `word_history/${fnv1aHex32(word)}.json`, returning
 * entry `{ s, era, anc, evo, mod, dt }` or `null`.
 */
export async function loadWordHistoryEntry(word, baseUrl = DEFAULT_ETYMOLOGY_BASE) {
  const key = String(word || '').trim();
  if (!key) return null;
  const hex32 = fnv1aHex32(key);
  const shard = await fetchWordShard(hex32, baseUrl);
  if (shard && shard[key] && typeof shard[key] === 'object') {
    return shard[key];
  }
  const hydrated = etymState.hydratedWordShards.get(hex32);
  if (hydrated && hydrated[key] && typeof hydrated[key] === 'object') {
    return hydrated[key];
  }
  return null;
}

/**
 * Lazy-fetches & caches `char_history/${fnv1aHex16(ch)}.json`, returning
 * entry `{ tr, sim, py, hv, rad, rad_vi, decomp, ls, sw, ph, eras, sem }` or `null`.
 */
export async function loadCharHistoryEntry(ch, baseUrl = DEFAULT_ETYMOLOGY_BASE) {
  const key = String(ch || '').trim();
  if (!key) return null;
  const firstChar = Array.from(key)[0];
  if (!firstChar) return null;
  const hex16 = fnv1aHex16(firstChar);
  const shard = await fetchCharShard(hex16, baseUrl);
  if (shard && shard[firstChar] && typeof shard[firstChar] === 'object') {
    return shard[firstChar];
  }
  const hydrated = etymState.hydratedCharShards.get(hex16);
  if (hydrated && hydrated[firstChar] && typeof hydrated[firstChar] === 'object') {
    return hydrated[firstChar];
  }
  return null;
}

/**
 * Maps word history layer tag `s` to clear Vietnamese labels.
 */
export function getWordLayerLabelVi(s) {
  const key = String(s || '').trim().toLowerCase();
  return WORD_LAYER_LABELS_VI[key] || 'Lịch sử từ vựng';
}

/**
 * Idempotently mounts `@font-face` rules for authentic historical scripts served
 * from Cloudflare R2 (`/api/script-font/...`).
 * Uses exact `unicode-range` slices from `meta.seal_unicode_ranges` so browsers
 * download only the Small Seal slice(s) required for rendered characters.
 */
export function ensureHistoricalScriptFontsMounted(workerBaseUrl, meta = null) {
  if (typeof document === 'undefined' || !document.head) return false;
  const base = cleanUrl(workerBaseUrl);
  if (!base) return false;

  const ranges = (meta && typeof meta === 'object' && meta.seal_unicode_ranges && typeof meta.seal_unicode_ranges === 'object')
    ? meta.seal_unicode_ranges
    : {};
  const hasRanges = Object.keys(ranges).length > 0;
  const mountKey = `${base}|${hasRanges ? 'r' : 'nr'}`;

  const existing = document.getElementById(FONT_STYLE_ID);
  if (existing && existing.getAttribute('data-mount-key') === mountKey) {
    return true;
  }

  const lines = [
    `@font-face { font-family: "HanCidianOrac"; src: url("${base}/api/script-font/orac.woff2") format("woff2"); font-display: swap; }`,
  ];

  for (let i = 0; i < 16; i += 1) {
    const idx = String(i).padStart(2, '0');
    const filename = `Seal-${idx}.woff2`;
    const uRange = String(
      ranges[filename] || ranges[idx] || ranges[`Seal-${idx}`] || ''
    ).trim();
    const rangeRule = uRange ? ` unicode-range: ${uRange};` : '';
    lines.push(
      `@font-face { font-family: "HanCidianSeal"; src: url("${base}/api/script-font/${filename}") format("woff2"); font-display: swap;${rangeRule} }`
    );
  }

  lines.push(
    `@font-face { font-family: "HanCidianClerical"; src: url("${base}/api/script-font/Clerical-Reisho.ttf") format("truetype"); font-display: swap; }`,
    `@font-face { font-family: "HanCidianKai"; src: url("${base}/api/script-font/WenKai-Regular.ttf") format("truetype"); font-display: swap; }`
  );

  const styleEl = existing || document.createElement('style');
  styleEl.id = FONT_STYLE_ID;
  styleEl.setAttribute('data-mount-key', mountKey);
  styleEl.textContent = lines.join('\n');
  if (!existing) {
    document.head.appendChild(styleEl);
  }
  return true;
}

/**
 * Fetches & RAM-caches `${workerBaseUrl}/api/etymology/svg-pack/${fnv1aHex64(ch)}.json`
 * and returns `pack[ch] || null` (`{ bronze?: svg, oracle?: svg, clerical?: svg }`).
 * Fail-soft returns `null`.
 */
export async function fetchAncientRubbingSvgs(ch, workerBaseUrl = '') {
  const firstChar = Array.from(String(ch || '').trim())[0];
  if (!firstChar) return null;
  const hex64 = fnv1aHex64(firstChar);

  const base = cleanUrl(workerBaseUrl);
  if (!base) {
    const localPack = etymState.hydratedSvgPacks.get(hex64);
    return localPack && localPack[firstChar] ? localPack[firstChar] : null;
  }

  const cacheKey = `${base}::${hex64}`;
  if (etymState.svgPacks.has(cacheKey)) {
    const cached = etymState.svgPacks.get(cacheKey);
    return cached && cached[firstChar] ? cached[firstChar] : null;
  }

  let packPromise = etymState.svgPending.get(cacheKey);
  if (!packPromise) {
    packPromise = safeFetchJson(`${base}/api/etymology/svg-pack/${hex64}.json`).then((data) => {
      etymState.svgPending.delete(cacheKey);
      if (data) {
        etymState.svgPacks.set(cacheKey, data);
        return data;
      }
      return etymState.hydratedSvgPacks.get(hex64) || null;
    });
    etymState.svgPending.set(cacheKey, packPromise);
  }

  const pack = await packPromise;
  return pack && pack[firstChar] ? pack[firstChar] : null;
}

/**
 * Loads the complete diachronic etymology profile for a word (string or dictionary object).
 * Honestly reports `sealAvailable` / `clerAvailable` as true ONLY when every Hanzi character
 * in the word has that era's authentic glyph available in `charHistories`.
 */
export async function getFullWordEtymologyProfile(
  wordObjOrStr,
  { baseUrl = DEFAULT_ETYMOLOGY_BASE, workerUrl = '' } = {}
) {
  const isObj = Boolean(wordObjOrStr && typeof wordObjOrStr === 'object');
  const word = String(isObj ? (wordObjOrStr.w || wordObjOrStr.word || '') : (wordObjOrStr || '')).trim();
  const trad = String(isObj ? (wordObjOrStr.tr || wordObjOrStr.trad || '') : '').trim();

  if (!word) {
    return {
      word: '',
      trad: '',
      wordHistory: null,
      charHistories: [],
      wholeWordScriptForms: {
        seal: '',
        cler: '',
        kai: '',
        mod: '',
        sealAvailable: false,
        clerAvailable: false,
      },
      attributions: DEFAULT_ATTRIBUTIONS.slice(),
      metaLoaded: false,
    };
  }

  const uniqueChars = extractUniqueHanziChars(word);
  const allChars = extractAllHanziChars(word);

  const [meta, wordHistory, charDataList] = await Promise.all([
    ensureEtymologyMetaLoaded(baseUrl),
    loadWordHistoryEntry(word, baseUrl),
    Promise.all(uniqueChars.map((ch) => loadCharHistoryEntry(ch, baseUrl))),
  ]);

  if (workerUrl) {
    ensureHistoricalScriptFontsMounted(workerUrl, meta);
  }

  const charHistories = uniqueChars.map((ch, idx) => ({
    ch,
    data: charDataList[idx] || null,
  }));
  const charByKey = new Map(charHistories.map((item) => [item.ch, item.data]));

  const sealParts = [];
  const clerParts = [];
  const kaiParts = [];
  const modParts = [];
  let sealAvailable = allChars.length > 0;
  let clerAvailable = allChars.length > 0;

  for (const ch of allChars) {
    const data = charByKey.get(ch) || null;
    const eras = data && data.eras && typeof data.eras === 'object' ? data.eras : {};

    const sealGlyph = typeof eras.seal === 'string' ? eras.seal : '';
    const clerGlyph = typeof eras.cler === 'string' ? eras.cler : '';
    const kaiGlyph = (typeof eras.kai === 'string' && eras.kai) || (data && data.tr) || ch;
    const modGlyph = (typeof eras.mod === 'string' && eras.mod) || (data && data.sim) || ch;

    if (!sealGlyph) sealAvailable = false;
    if (!clerGlyph) clerAvailable = false;

    sealParts.push(sealGlyph || kaiGlyph);
    clerParts.push(clerGlyph || kaiGlyph);
    kaiParts.push(kaiGlyph);
    modParts.push(modGlyph);
  }

  const attributions = Array.isArray(meta?.attributions) && meta.attributions.length > 0
    ? meta.attributions.slice()
    : DEFAULT_ATTRIBUTIONS.slice();

  return {
    word,
    trad: trad || kaiParts.join('') || word,
    wordHistory,
    charHistories,
    wholeWordScriptForms: {
      seal: sealAvailable ? sealParts.join('') : '',
      cler: clerAvailable ? clerParts.join('') : '',
      kai: kaiParts.join('') || trad || word,
      mod: modParts.join('') || word,
      sealAvailable,
      clerAvailable,
    },
    attributions,
    metaLoaded: Boolean(meta),
  };
}
