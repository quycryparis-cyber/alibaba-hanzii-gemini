/**
 * Tier 1 (0-Token) — Safe, CORS-friendly Real Web Image Loader
 * Pure ES Module · 0 external dependencies · Browser & Node 20+ compatible.
 *
 * Sources (100% public, CORS-safe, 0 API key):
 *   1. Wikipedia REST Summary API (zh.wikipedia.org -> vi.wikipedia.org fallback)
 *   2. Wikimedia Commons Action API (origin=*, namespace 6)
 *
 * Security & Resilience Invariants:
 *   - Hard URL allowlist: ONLY `https://upload.wikimedia.org/` images accepted.
 *   - Strict MIME (`image/jpeg`, `image/png`, `image/webp`), dimension (`>= 120x90`),
 *     and boilerplate filename filters (no SVG/TIF/OGG/PDF/flags/icons/maps/logos).
 *   - Zero raw HTML returned: all captions/titles/attributions stripped to plain text.
 *   - AbortController support for instant cancellation on word switch.
 *   - 60s Circuit Breaker on HTTP 429 or 3 consecutive network errors.
 *   - 7-day LRU cache in localStorage (`alibaba_web_image_cache_v3`, max 120 words)
 *     with QuotaExceededError 50%-eviction recovery and Node.js memory fallback.
 */

import {
  POS_PROFILE_META,
  V3_STORAGE_KEYS,
  WEB_IMAGE_ALLOWED_PREFIX,
} from '../core/v3_contracts.js';

export const WEB_IMAGE_CACHE_KEY = V3_STORAGE_KEYS.WEB_IMAGE_CACHE;
export const WEB_IMAGE_CACHE_MAX_ENTRIES = 120;
export const WEB_IMAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const WEB_IMAGE_CIRCUIT_MS = 60 * 1000; // 60 seconds
const CONSECUTIVE_ERROR_THRESHOLD = 3;
const DEFAULT_TIMEOUT_MS = 7000;
const MIN_IMAGE_WIDTH = 120;
const MIN_IMAGE_HEIGHT = 90;
const MAX_ASPECT_RATIO = 5.0;
const MAX_IMAGES_PER_WORD = 4;
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes memory-only miss cache

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXT_RE = /\.(?:jpe?g|png|webp)(?:$|[?#])/i;
const BLOCKED_EXT_RE = /\.(?:svg|svgz|tif|tiff|ogg|ogv|oga|pdf|djvu|webm|mp4|ogm|gif|bmp|ico|xcf)(?:$|[/?#]|\.(?:png|jpe?g|webp))/i;
const BLOCKED_FILENAME_RE =
  /(?:flag_of_|commons-logo|wiki(?:pedia|media|tionary|source|quote|books|news|versity)?[-_.]|icon_|disambig|map_|locator_map|blank_map|location_map|coat_of_arms|emblem_of|symbol_|nuvola_|crystal_clear_|ambox_|question_book|stub_|no_image|padlock|red_pog|blue_pog|location_dot|oojs_ui|gnome-|gtk-|tango-|portal-puzzle|broom_icon|edit-clear|merge-arrow|split-arrow|speaker_icon|loudspeaker|sound-icon|audio-icon|wiktionary|wikimedia_logo)/i;

// Single-character & high-frequency abstract/grammatical particles that have no concrete photo
const ABSTRACT_SINGLE_CHARS = new Set(
  Array.from(
    '的了吗呢着啊吧嘛呀哇哦噢嗯呗哈啦哪么地得之乎者也而且与和跟或但却虽若因故所以为被把将给向往从自于比很太最更真也都就才还再又不没非未别勿莫这那谁某各每其此彼该何几个些点乃即亦仍既尚仅只凡已正曾将欲可应须必当令让使叫',
  ),
);

const ABSTRACT_MULTI_WORDS = new Set([
  '因为', '所以', '虽然', '但是', '如果', '或者', '而且', '并且', '然而', '因此',
  '于是', '不仅', '既然', '无论', '不管', '尽管', '即使', '由于', '关于', '对于',
  '按照', '通过', '什么', '怎么', '为什么', '怎么样', '可以', '应该', '必须',
  '已经', '正在', '非常', '十分', '特别', '比较', '稍微', '一定', '可能', '也许',
  '大概', '居然', '竟然', '其实', '当然', '还是', '就是', '不是', '没有', '这里',
  '那里', '哪里', '这样', '那样', '这么', '那么', '自己', '别人', '大家', '咱们',
  '我们', '你们', '他们', '她们', '它们', '这个', '那个', '这些', '那些', '一切',
  '所有', '任何', '本来', '原来', '一直', '曾经', '刚才', '立刻', '马上', '终于',
]);

const ABSTRACT_VI_META_RE =
  /^(?:họ\s*\(|biến thể(?:\s+cũ|\s+khác)?\s+của|dị thể\s+của|chữ cũ\s+của|cách viết(?:\s+cũ)?\s+của|xem\s+thêm|xem\s+|trợ từ|liên từ|giới từ|thán từ|phó từ|lượng từ)/i;

// Curated keyword hints for commerce, everyday & HSK core words to improve Wikimedia relevance
const CURATED_COMMONS_HINTS = Object.freeze({
  阿里巴巴: 'Alibaba Group Hangzhou',
  供应商: 'factory warehouse manufacturing',
  采购: 'wholesale warehouse procurement',
  报价: 'business quotation invoice',
  样品: 'product sample packaging',
  发货: 'shipping warehouse parcels',
  物流: 'container shipping logistics',
  清关: 'customs container port',
  肚子: 'human abdomen torso',
  裁缝: 'tailor sewing machine',
  缝: 'needle thread sewing',
  面条: 'Chinese noodles bowl',
  面包: 'fresh bread bakery',
  饺子: 'jiaozi Chinese dumplings',
  火锅: 'Chinese hot pot',
  咖啡: 'coffee cup cafe',
  茶: 'Chinese tea cup',
  医院: 'hospital building',
  学校: 'university campus',
  图书馆: 'library bookshelves',
  长城: 'Great Wall of China',
  故宫: 'Forbidden City Beijing',
  熊猫: 'giant panda',
  火车: 'China high speed train',
  飞机: 'commercial airplane',
  电脑: 'laptop computer desk',
  手机: 'smartphone hand',
  学习: 'students studying library',
});

// Module state
let memoryCache = null; // Map<string, { ts: number, lastAccess: number, images: Array }>
const negativeMissCache = new Map(); // Map<string, number> (timestamp)
let circuitOpenUntil = 0;
let consecutiveNetworkErrors = 0;
let storageHydrated = false;

function getLocalStorageSafe() {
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

/**
 * Strips any HTML markup and decodes basic entities into clean plain text.
 */
function stripHtmlToText(input, maxLen = 180) {
  if (input === null || input === undefined) return '';
  let text = String(input)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > maxLen) {
    text = `${text.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
  }
  return text;
}

function sanitizeHttpsPageUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'commons.wikimedia.org' ||
      host.endsWith('.wikipedia.org') ||
      host === 'upload.wikimedia.org'
    ) {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Hard URL allowlist check: ONLY accepts valid HTTPS URLs on `https://upload.wikimedia.org/`.
 * @param {string} url
 * @returns {boolean}
 */
export function isAllowedWebImageUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || !trimmed.startsWith(WEB_IMAGE_ALLOWED_PREFIX)) return false;
  if (/[\s<>"'`\\]/.test(trimmed)) return false;
  if (trimmed.includes('..')) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname.toLowerCase() !== 'upload.wikimedia.org') return false;
    if (!parsed.pathname || parsed.pathname.length < 4) return false;
    return true;
  } catch {
    return false;
  }
}

function extractUrlFilenameSegments(rawUrl) {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    const segs = parsed.pathname.split('/').filter(Boolean);
    // For thumb URLs like /wikipedia/commons/thumb/a/ab/Foo.jpg/640px-Foo.jpg,
    // check only the file segments (last 2 segments), never host or /wikipedia/commons/
    const tail = segs.slice(-2).map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
    return tail.join(' ');
  } catch {
    return String(rawUrl || '');
  }
}

function isAcceptableImageCandidate({ url, thumbUrl, mime, width, height, title }) {
  const effectiveUrl = thumbUrl || url;
  if (!isAllowedWebImageUrl(effectiveUrl)) return false;
  if (url && !isAllowedWebImageUrl(url)) return false;

  const urlChecks = [effectiveUrl, url || '', title || ''];
  for (const s of urlChecks) {
    if (BLOCKED_EXT_RE.test(s)) return false;
  }

  const filenameChecks = [
    extractUrlFilenameSegments(effectiveUrl),
    extractUrlFilenameSegments(url),
    String(title || ''),
  ];
  for (const s of filenameChecks) {
    if (BLOCKED_FILENAME_RE.test(s)) return false;
  }

  if (mime) {
    const normalizedMime = String(mime).toLowerCase().trim();
    if (!ALLOWED_MIMES.has(normalizedMime)) return false;
  } else {
    // When MIME is omitted (e.g., Wikipedia REST Summary), verify URL extension
    if (!ALLOWED_EXT_RE.test(effectiveUrl)) return false;
  }

  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w > 0 && h > 0) {
    if (w < MIN_IMAGE_WIDTH || h < MIN_IMAGE_HEIGHT) return false;
    const ratio = w / h;
    if (ratio > MAX_ASPECT_RATIO || ratio < 1 / MAX_ASPECT_RATIO) return false;
  } else if (w > 0 && w < MIN_IMAGE_WIDTH) {
    return false;
  } else if (h > 0 && h < MIN_IMAGE_HEIGHT) {
    return false;
  }

  return true;
}

function cleanViTermForSearch(rawVi) {
  const raw = String(rawVi || '').trim();
  if (!raw) return '';
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:CL|LT|lượng từ)\s*:[^;,.]*/gi, ' ')
    .trim();
  const segments = cleaned
    .split(/[;；,/]/)
    .map((s) => s.replace(/^[\s\-–—:]+|[\s\-–—:.]+$/g, '').trim())
    .filter((s) => s.length >= 2 && s.length <= 40 && !ABSTRACT_VI_META_RE.test(s));

  if (segments.length === 0) return '';
  // Prefer a concise 1–4 word concrete Vietnamese phrase
  const concise = segments.find((s) => s.split(/\s+/).length <= 4) || segments[0];
  return concise;
}

/**
 * Extracts clean search keywords and guards against abstract/grammatical function words.
 * @param {object|string} wordObj
 * @returns {{ hanzi: string, viTerm: string, commonsQueries: string[], isAbstract: boolean, reason: string }}
 */
export function buildImageSearchKeywords(wordObj) {
  const isStr = typeof wordObj === 'string';
  const obj = isStr ? { w: wordObj } : (wordObj && typeof wordObj === 'object' ? wordObj : {});

  const hanzi = String(obj.w || obj.hanzi || obj.word || '').trim();
  const rawVi = String(obj.vi || obj.meaning_vi || '').trim();
  const profile = typeof obj.profile === 'string' ? obj.profile.trim() : '';

  if (!hanzi) {
    return { hanzi: '', viTerm: '', commonsQueries: [], isAbstract: true, reason: 'empty_word' };
  }

  // 1. Explicit POS profile guard from v3_contracts
  if (profile && POS_PROFILE_META[profile] && POS_PROFILE_META[profile].supports_web_image === false) {
    return {
      hanzi,
      viTerm: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }

  // 2. Single-character and common multi-character function word guard
  const chars = Array.from(hanzi);
  if (chars.length === 1 && ABSTRACT_SINGLE_CHARS.has(hanzi)) {
    return {
      hanzi,
      viTerm: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }
  if (ABSTRACT_MULTI_WORDS.has(hanzi)) {
    return {
      hanzi,
      viTerm: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }

  // 3. Metadata / surname / archaic gloss guard when no concrete secondary gloss exists
  if (rawVi && ABSTRACT_VI_META_RE.test(rawVi) && !rawVi.includes(';')) {
    return {
      hanzi,
      viTerm: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }

  const viTerm = cleanViTermForSearch(rawVi);
  const commonsQueries = [];
  const seen = new Set();

  const pushQuery = (q) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 1) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    commonsQueries.push(clean);
  };

  if (Object.prototype.hasOwnProperty.call(CURATED_COMMONS_HINTS, hanzi)) {
    pushQuery(CURATED_COMMONS_HINTS[hanzi]);
  }
  pushQuery(hanzi);
  if (viTerm && viTerm.toLowerCase() !== hanzi.toLowerCase()) {
    pushQuery(viTerm);
  }

  return {
    hanzi,
    viTerm,
    commonsQueries,
    isAbstract: false,
    reason: '',
  };
}

function cloneImages(images) {
  if (!Array.isArray(images)) return [];
  return images.map((item) => ({ ...item }));
}

function ensureCacheHydrated() {
  if (storageHydrated && memoryCache) return memoryCache;
  memoryCache = new Map();
  storageHydrated = true;

  const ls = getLocalStorageSafe();
  if (!ls) return memoryCache;

  try {
    const raw = ls.getItem(WEB_IMAGE_CACHE_KEY);
    if (!raw) return memoryCache;
    const parsed = JSON.parse(raw);
    const entries = parsed && typeof parsed === 'object' ? parsed.entries : null;
    if (!entries || typeof entries !== 'object') return memoryCache;

    const now = Date.now();
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== 'object' || !Array.isArray(entry.images)) continue;
      const ts = Number(entry.ts) || 0;
      if (!ts || now - ts > WEB_IMAGE_CACHE_TTL_MS) continue;
      const safeImages = entry.images.filter(
        (img) => img && isAllowedWebImageUrl(img.url) && isAllowedWebImageUrl(img.thumb_url || img.url),
      );
      if (safeImages.length === 0) continue;
      memoryCache.set(key, {
        ts,
        lastAccess: Number(entry.lastAccess) || ts,
        images: safeImages.slice(0, MAX_IMAGES_PER_WORD),
      });
    }
  } catch {
    // Corrupted JSON or unavailable storage — start fresh cleanly
  }
  return memoryCache;
}

function evictExpiredAndTrim(cache, maxEntries = WEB_IMAGE_CACHE_MAX_ENTRIES) {
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (!entry || now - (Number(entry.ts) || 0) > WEB_IMAGE_CACHE_TTL_MS) {
      cache.delete(key);
    }
  }

  if (cache.size <= maxEntries) return;
  const sorted = Array.from(cache.entries()).sort(
    (a, b) => (a[1].lastAccess || a[1].ts || 0) - (b[1].lastAccess || b[1].ts || 0),
  );
  const toRemove = cache.size - maxEntries;
  for (let i = 0; i < toRemove; i += 1) {
    cache.delete(sorted[i][0]);
  }
}

function serializeCache(cache) {
  const entries = {};
  for (const [k, v] of cache.entries()) {
    entries[k] = {
      ts: v.ts,
      lastAccess: v.lastAccess,
      images: v.images.slice(0, MAX_IMAGES_PER_WORD),
    };
  }
  return JSON.stringify({ version: 3, entries });
}

function persistCache(cache) {
  evictExpiredAndTrim(cache, WEB_IMAGE_CACHE_MAX_ENTRIES);
  const ls = getLocalStorageSafe();
  if (!ls) return;

  try {
    ls.setItem(WEB_IMAGE_CACHE_KEY, serializeCache(cache));
  } catch {
    // Handle QuotaExceededError: drop oldest 50% of OUR cache entries only and retry once
    const targetHalf = Math.max(1, Math.floor(cache.size / 2));
    evictExpiredAndTrim(cache, targetHalf);
    try {
      ls.setItem(WEB_IMAGE_CACHE_KEY, serializeCache(cache));
    } catch {
      // Keep working cleanly with memoryCache only — never throw or touch other storage keys
    }
  }
}

/**
 * Returns cached Wikimedia image array for `hanzi` if present & within 7-day TTL, else `null`.
 * @param {string} hanzi
 * @returns {Array<object>|null}
 */
export function getCachedWebImages(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return null;
  const cache = ensureCacheHydrated();
  const entry = cache.get(key);
  if (!entry) return null;

  const now = Date.now();
  if (now - (Number(entry.ts) || 0) > WEB_IMAGE_CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }

  const valid = entry.images.filter(
    (img) => img && isAllowedWebImageUrl(img.url) && isAllowedWebImageUrl(img.thumb_url || img.url),
  );
  if (valid.length === 0) {
    cache.delete(key);
    return null;
  }

  entry.lastAccess = now;
  return cloneImages(valid);
}

function setCachedWebImages(hanzi, images) {
  const key = String(hanzi || '').trim();
  if (!key || !Array.isArray(images) || images.length === 0) return;
  const cache = ensureCacheHydrated();
  const now = Date.now();
  cache.set(key, {
    ts: now,
    lastAccess: now,
    images: cloneImages(images).slice(0, MAX_IMAGES_PER_WORD),
  });
  persistCache(cache);
}

/**
 * Clears the v3 web image cache in both memory and localStorage.
 */
export function clearWebImageCache() {
  if (memoryCache) memoryCache.clear();
  else memoryCache = new Map();
  negativeMissCache.clear();
  storageHydrated = true;

  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      ls.removeItem(WEB_IMAGE_CACHE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Resets cache, circuit breaker, and error counters (for deterministic unit tests).
 */
export function _resetWebImageLoaderForTests() {
  memoryCache = new Map();
  negativeMissCache.clear();
  circuitOpenUntil = 0;
  consecutiveNetworkErrors = 0;
  storageHydrated = false;
  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      ls.removeItem(WEB_IMAGE_CACHE_KEY);
    } catch {
      // Ignore
    }
  }
}

/**
 * Returns diagnostic snapshot of circuit breaker and cache size.
 */
export function getWebImageLoaderStatus() {
  const now = Date.now();
  const cache = ensureCacheHydrated();
  return {
    cacheSize: cache.size,
    maxEntries: WEB_IMAGE_CACHE_MAX_ENTRIES,
    circuitOpen: now < circuitOpenUntil,
    retryAfterMs: Math.max(0, circuitOpenUntil - now),
    consecutiveNetworkErrors,
  };
}

function isAbortError(err, externalSignal) {
  if (externalSignal?.aborted) return true;
  if (!err) return false;
  return err.name === 'AbortError' || err.code === 'ABORT_ERR';
}

function tripCircuitBreaker(now = Date.now()) {
  circuitOpenUntil = now + WEB_IMAGE_CIRCUIT_MS;
}

function recordNetworkFailure(now = Date.now()) {
  consecutiveNetworkErrors += 1;
  if (consecutiveNetworkErrors >= CONSECUTIVE_ERROR_THRESHOLD) {
    tripCircuitBreaker(now);
  }
}

function recordNetworkSuccess() {
  consecutiveNetworkErrors = 0;
}

async function fetchJsonSafe(url, { fetchImpl, signal, timeoutMs }) {
  if (signal?.aborted) {
    return { status: 0, aborted: true, rateLimited: false, networkError: false, data: null };
  }

  let controller = null;
  let timer = null;
  let effectiveSignal = signal;

  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    effectiveSignal = controller.signal;
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }
    if (timeoutMs > 0) {
      timer = setTimeout(() => controller.abort(), timeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    }
  }

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: effectiveSignal,
    });

    if (!res) {
      recordNetworkFailure();
      return { status: 0, aborted: false, rateLimited: false, networkError: true, data: null };
    }

    if (res.status === 429) {
      tripCircuitBreaker();
      return { status: 429, aborted: false, rateLimited: true, networkError: false, data: null };
    }

    if (res.status === 404) {
      // 404 means endpoint is reachable, just no matching article
      recordNetworkSuccess();
      return { status: 404, aborted: false, rateLimited: false, networkError: false, data: null };
    }

    if (res.status >= 500) {
      recordNetworkFailure();
      return { status: res.status, aborted: false, rateLimited: false, networkError: true, data: null };
    }

    if (!res.ok) {
      return { status: res.status, aborted: false, rateLimited: false, networkError: false, data: null };
    }

    recordNetworkSuccess();
    const data = await res.json();
    return { status: res.status, aborted: false, rateLimited: false, networkError: false, data };
  } catch (err) {
    if (isAbortError(err, signal)) {
      return { status: 0, aborted: true, rateLimited: false, networkError: false, data: null };
    }
    recordNetworkFailure();
    return { status: 0, aborted: false, rateLimited: false, networkError: true, data: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseWikipediaSummaryImage(data, sourceName, fallbackPageBase) {
  if (!data || typeof data !== 'object') return null;
  if (data.type === 'disambiguation' || data.type === 'no-extract') return null;

  const thumb = data.thumbnail && typeof data.thumbnail === 'object' ? data.thumbnail : null;
  const orig = data.originalimage && typeof data.originalimage === 'object' ? data.originalimage : null;
  if (!thumb && !orig) return null;

  // Prefer thumbnail (fast, ~320-640px) if it meets size threshold, else originalimage
  const chosen =
    thumb && Number(thumb.width) >= MIN_IMAGE_WIDTH && Number(thumb.height) >= MIN_IMAGE_HEIGHT
      ? thumb
      : (orig || thumb);

  const chosenUrl = String(chosen?.source || '').trim();
  const thumbUrl = String(thumb?.source || chosenUrl).trim();
  const origUrl = String(orig?.source || chosenUrl).trim();

  const width = Number(chosen?.width || orig?.width || thumb?.width) || 0;
  const height = Number(chosen?.height || orig?.height || thumb?.height) || 0;
  const title = stripHtmlToText(data.titles?.normalized || data.title || '', 100);

  if (
    !isAcceptableImageCandidate({
      url: chosenUrl,
      thumbUrl: isAllowedWebImageUrl(thumbUrl) ? thumbUrl : chosenUrl,
      mime: '',
      width,
      height,
      title,
    })
  ) {
    return null;
  }

  const finalThumb = isAllowedWebImageUrl(thumbUrl) && !BLOCKED_EXT_RE.test(thumbUrl) ? thumbUrl : chosenUrl;
  const caption = stripHtmlToText(data.description || data.extract || title, 140);
  const pageUrl = sanitizeHttpsPageUrl(
    data.content_urls?.desktop?.page ||
      (title ? `${fallbackPageBase}${encodeURIComponent(title)}` : ''),
  );

  return {
    url: chosenUrl,
    thumb_url: finalThumb,
    width,
    height,
    title: title || 'Wikipedia',
    caption,
    source: sourceName,
    attribution: sourceName === 'zh.wikipedia' ? 'Wikipedia (中文) · Wikimedia' : 'Wikipedia (Tiếng Việt) · Wikimedia',
    page_url: pageUrl || sanitizeHttpsPageUrl(origUrl),
  };
}

function parseWikimediaCommonsImages(data, maxCount = MAX_IMAGES_PER_WORD) {
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return [];

  const results = [];
  const seenUrls = new Set();

  for (const page of Object.values(pages)) {
    if (!page || typeof page !== 'object') continue;
    const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
    if (!info || typeof info !== 'object') continue;

    const rawUrl = String(info.url || '').trim();
    const rawThumb = String(info.thumburl || '').trim();
    const displayUrl = rawThumb || rawUrl;
    const width = Number(info.thumbwidth || info.width) || 0;
    const height = Number(info.thumbheight || info.height) || 0;
    const mime = String(info.mime || '').trim();
    const cleanTitle = stripHtmlToText(String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' '), 100);

    if (
      !isAcceptableImageCandidate({
        url: displayUrl,
        thumbUrl: displayUrl,
        mime,
        width,
        height,
        title: String(page.title || ''),
      })
    ) {
      continue;
    }

    if (seenUrls.has(displayUrl)) continue;
    seenUrls.add(displayUrl);

    const ext = info.extmetadata && typeof info.extmetadata === 'object' ? info.extmetadata : {};
    const desc = stripHtmlToText(ext.ImageDescription?.value || ext.ObjectName?.value || cleanTitle, 140);
    const artist = stripHtmlToText(ext.Artist?.value || '', 60);
    const license = stripHtmlToText(ext.LicenseShortName?.value || 'Wikimedia Commons', 40);
    const attributionParts = [artist, license].filter(Boolean);
    const attribution = attributionParts.length > 0
      ? `${attributionParts.join(' · ')} (Wikimedia Commons)`
      : 'Wikimedia Commons';

    results.push({
      url: displayUrl,
      thumb_url: displayUrl,
      width,
      height,
      title: cleanTitle || 'Wikimedia Commons',
      caption: desc || cleanTitle || 'Ảnh minh họa thực tế',
      source: 'wikimedia.commons',
      attribution: stripHtmlToText(attribution, 120),
      page_url: sanitizeHttpsPageUrl(info.descriptionurl || ''),
    });

    if (results.length >= maxCount) break;
  }

  return results;
}

/**
 * Fetches safe, CORS-compliant real photos from Wikipedia REST Summary & Wikimedia Commons.
 * @param {object|string} wordObj
 * @param {object} [options]
 * @returns {Promise<{ ok: boolean, reason: string, images: Array<object>, fromCache: boolean, retryAfterMs?: number }>}
 */
export async function fetchWebImagesForWord(wordObj, options = {}) {
  const signal = options.signal || null;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const maxImages = Math.max(1, Math.min(MAX_IMAGES_PER_WORD, Number(options.maxImages) || MAX_IMAGES_PER_WORD));
  const forceRefresh = Boolean(options.forceRefresh);
  const fetchImpl = typeof options.fetchImpl === 'function'
    ? options.fetchImpl
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  if (signal?.aborted) {
    return { ok: false, reason: 'aborted', images: [], fromCache: false };
  }

  const kw = buildImageSearchKeywords(wordObj);
  if (kw.isAbstract) {
    return { ok: false, reason: kw.reason || 'abstract_word', images: [], fromCache: false };
  }

  // 1. Check 7-day LRU cache first (works offline and even while circuit breaker is open)
  if (!forceRefresh) {
    const cached = getCachedWebImages(kw.hanzi);
    if (cached && cached.length > 0) {
      return {
        ok: true,
        reason: 'cache_hit',
        images: cached.slice(0, maxImages),
        fromCache: true,
      };
    }

    const missTs = negativeMissCache.get(kw.hanzi);
    if (missTs && Date.now() - missTs < NEGATIVE_CACHE_TTL_MS) {
      return { ok: false, reason: 'no_images', images: [], fromCache: true };
    }
  }

  // 2. Circuit breaker check
  const now = Date.now();
  if (now < circuitOpenUntil) {
    return {
      ok: false,
      reason: 'circuit_open',
      images: [],
      fromCache: false,
      retryAfterMs: circuitOpenUntil - now,
    };
  }

  if (!fetchImpl) {
    return { ok: false, reason: 'fetch_unavailable', images: [], fromCache: false };
  }

  const collected = [];
  const seenUrls = new Set();
  const pushUnique = (img) => {
    if (!img || !isAllowedWebImageUrl(img.url)) return;
    if (seenUrls.has(img.url)) return;
    seenUrls.add(img.url);
    collected.push(img);
  };

  let hitRateLimit = false;
  let hitAborted = false;
  let hitNetworkError = false;

  // 3. Source 1A: zh.wikipedia.org REST Summary API
  const zhWikiUrl = `https://zh.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(kw.hanzi)}`;
  const zhRes = await fetchJsonSafe(zhWikiUrl, { fetchImpl, signal, timeoutMs });
  if (zhRes.aborted) {
    return { ok: false, reason: 'aborted', images: [], fromCache: false };
  }
  if (zhRes.rateLimited) {
    return {
      ok: false,
      reason: 'rate_limited',
      images: [],
      fromCache: false,
      retryAfterMs: Math.max(0, circuitOpenUntil - Date.now()),
    };
  }
  if (zhRes.networkError) hitNetworkError = true;
  if (zhRes.data) {
    const img = parseWikipediaSummaryImage(zhRes.data, 'zh.wikipedia', 'https://zh.wikipedia.org/wiki/');
    if (img) pushUnique(img);
  }

  // 4. Source 1B: vi.wikipedia.org REST Summary fallback (if still < maxImages and circuit still closed)
  if (collected.length === 0 && kw.viTerm && Date.now() >= circuitOpenUntil) {
    const viWikiUrl = `https://vi.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(kw.viTerm)}`;
    const viRes = await fetchJsonSafe(viWikiUrl, { fetchImpl, signal, timeoutMs });
    if (viRes.aborted) {
      return { ok: false, reason: 'aborted', images: [], fromCache: false };
    }
    if (viRes.rateLimited) {
      return {
        ok: false,
        reason: 'rate_limited',
        images: [],
        fromCache: false,
        retryAfterMs: Math.max(0, circuitOpenUntil - Date.now()),
      };
    }
    if (viRes.networkError) hitNetworkError = true;
    if (viRes.data) {
      const img = parseWikipediaSummaryImage(viRes.data, 'vi.wikipedia', 'https://vi.wikipedia.org/wiki/');
      if (img) pushUnique(img);
    }
  }

  // 5. Source 2: Wikimedia Commons Action API (populates additional photos for "🔄 Đổi ảnh")
  if (collected.length < maxImages && Date.now() >= circuitOpenUntil && kw.commonsQueries.length > 0) {
    const primaryQuery = kw.commonsQueries[0];
    const commonsUrl =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
      `&gsrsearch=${encodeURIComponent(primaryQuery)}&gsrlimit=6&prop=imageinfo` +
      `&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;

    const cRes = await fetchJsonSafe(commonsUrl, { fetchImpl, signal, timeoutMs });
    if (cRes.aborted) {
      hitAborted = true;
    } else if (cRes.rateLimited) {
      hitRateLimit = true;
    } else if (cRes.networkError) {
      hitNetworkError = true;
    } else if (cRes.data) {
      const commonsImgs = parseWikimediaCommonsImages(cRes.data, maxImages);
      for (const img of commonsImgs) {
        if (collected.length >= maxImages) break;
        pushUnique(img);
      }
    }
  }

  if (hitAborted && collected.length === 0) {
    return { ok: false, reason: 'aborted', images: [], fromCache: false };
  }

  if (collected.length > 0) {
    negativeMissCache.delete(kw.hanzi);
    setCachedWebImages(kw.hanzi, collected);
    return {
      ok: true,
      reason: 'fetched',
      images: cloneImages(collected.slice(0, maxImages)),
      fromCache: false,
    };
  }

  if (hitRateLimit) {
    return {
      ok: false,
      reason: 'rate_limited',
      images: [],
      fromCache: false,
      retryAfterMs: Math.max(0, circuitOpenUntil - Date.now()),
    };
  }

  if (Date.now() < circuitOpenUntil) {
    return {
      ok: false,
      reason: 'circuit_open',
      images: [],
      fromCache: false,
      retryAfterMs: Math.max(0, circuitOpenUntil - Date.now()),
    };
  }

  if (hitNetworkError) {
    return { ok: false, reason: 'network_error', images: [], fromCache: false };
  }

  // Genuine empty result while online — cache miss in memory briefly to avoid redundant requests
  negativeMissCache.set(kw.hanzi, Date.now());
  return { ok: false, reason: 'no_images', images: [], fromCache: false };
}
