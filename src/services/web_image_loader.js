/**
 * Tier 1 (0-Token) — Bulletproof Multi-Source Real Web Image Loader (v7.0.0)
 * Pure ES Module · 0 external dependencies · Browser & Node 20+ compatible.
 *
 * Resolution Cascade (when online):
 *   0. Cloudflare Edge Worker `/api/image-search` (Wikidata P18 + Wiki zh/en/vi + Commons + Openverse)
 *   1. Direct `zh.wikipedia.org` REST Summary API
 *   2. Direct `vi.wikipedia.org` REST Summary API
 *   3. Direct `zh.wikipedia.org` Action API (`generator=search&prop=pageimages`)
 *   4. Direct `commons.wikimedia.org` Action API (iterates ALL `commonsQueries`)
 *   5. Direct `api.openverse.org` public CC image search
 *
 * Security & Resilience Invariants:
 *   - Strict HTTPS host allowlist (`WEB_IMAGE_ALLOWED_HOSTS` from `v3_contracts.js`),
 *     rejecting `http://`, unlisted hosts, path traversal `..`, and `javascript:`.
 *   - Strict MIME (`image/jpeg`, `image/png`, `image/webp`), dimension (`>= 120x90`),
 *     and boilerplate filename filters (no SVG/TIF/OGG/PDF/flags/icons/maps/logos).
 *   - Zero raw HTML returned: all captions/titles/attributions stripped to plain text.
 *   - In-flight request deduplication Map + concurrency semaphore (max 3 concurrent requests).
 *   - Per-source rate-limit tracking (no single-source global kill switch; full circuit opens
 *     only when all active sources are rate-limited / down).
 *   - AbortController support for instant cancellation on word switch.
 *   - 7-day LRU cache in localStorage (`alibaba_web_image_cache_v3`, max 120 words)
 *     with QuotaExceededError 50%-eviction recovery and Node.js memory fallback.
 */

import {
  POS_PROFILES,
  V3_STORAGE_KEYS,
  WEB_IMAGE_ALLOWED_HOSTS,
} from '../core/v3_contracts.js';
import {
  resolveEffectiveImageProxyUrl,
  resolveEffectiveImageSearchUrl,
  resolveEffectiveVocabImageUrl,
} from '../core/runtime_config.js';

export const WEB_IMAGE_CACHE_KEY = V3_STORAGE_KEYS.WEB_IMAGE_CACHE;
export const WEB_IMAGE_CACHE_MAX_ENTRIES = 120;
export const WEB_IMAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const WEB_IMAGE_CIRCUIT_MS = 60 * 1000; // 60 seconds per-source cooldown
const CONSECUTIVE_ERROR_THRESHOLD = 3;
const DEFAULT_TIMEOUT_MS = 6500;
const MIN_IMAGE_WIDTH = 120;
const MIN_IMAGE_HEIGHT = 90;
const MAX_ASPECT_RATIO = 5.0;
const MAX_IMAGES_PER_WORD = 4;
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes memory-only miss cache
const MAX_CONCURRENT_REQUESTS = 3;

const ALLOWED_HOST_SET = new Set(
  Array.isArray(WEB_IMAGE_ALLOWED_HOSTS)
    ? WEB_IMAGE_ALLOWED_HOSTS.map((h) => String(h || '').toLowerCase())
    : ['upload.wikimedia.org'],
);

const STRICT_NON_VISUAL_PROFILES = new Set([
  POS_PROFILES.PROPER_SURNAME,
  POS_PROFILES.SEE_ALSO_ARCHAIC,
  POS_PROFILES.FUNCTION_WORD,
  POS_PROFILES.MEASURE_WORD,
]);

const SOURCE_IDS = Object.freeze(['worker', 'zh_wiki', 'vi_wiki', 'wiki_search', 'commons', 'openverse']);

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

// Curated keyword hints for commerce, everyday, HSK core & visualizable adjectives/nouns
const CURATED_COMMONS_HINTS = Object.freeze({
  词典: 'dictionary book pages',
  字典: 'Chinese dictionary book',
  书: 'books stack library',
  笔记本: 'notebook pen desk',
  桌子: 'wooden table furniture',
  椅子: 'wooden chair',
  衣服: 'clothing wardrobe',
  鞋子: 'shoes pair',
  汽车: 'car sedan road',
  自行车: 'bicycle road',
  水: 'glass of water',
  杯子: 'ceramic cup mug',
  饭: 'bowl of rice',
  菜: 'Chinese cuisine dish',
  鱼: 'fish swimming',
  鸟: 'bird perched branch',
  马: 'horse running meadow',
  牛: 'cow pasture',
  羊: 'sheep meadow',
  猪: 'pig farm',
  鸡: 'chicken farm',
  花: 'blooming flowers garden',
  树: 'green tree nature',
  山: 'mountain landscape',
  河: 'river landscape',
  海: 'ocean waves beach',
  雨: 'rain drops window',
  雪: 'snow winter landscape',
  风: 'wind trees grass',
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
  红: 'red color flowers sunset',
  红色: 'red color lantern flowers',
  蓝: 'blue sky ocean',
  绿: 'green forest leaves',
  漂亮: 'beautiful flower landscape',
  美丽: 'beautiful nature scenery',
  天气: 'weather sky clouds sunshine',
  音乐: 'musical instruments concert',
  下雨: 'rain drops umbrella',
  下雪: 'winter snow trees',
  太阳: 'sun sunshine sky',
  月亮: 'full moon night sky',
  猫: 'domestic cat portrait',
  狗: 'dog portrait',
  苹果: 'red apple fruit',
  米饭: 'steamed white rice bowl',
});

// Module state
let memoryCache = null; // Map<string, { ts: number, lastAccess: number, images: Array }>
const negativeMissCache = new Map(); // Map<string, number>
const inFlightRequests = new Map(); // Map<string, Promise<object>>
let storageHydrated = false;

// Per-source circuit & error tracking
const sourceStates = new Map();

function getSourceState(sourceId) {
  let st = sourceStates.get(sourceId);
  if (!st) {
    st = { blockedUntil: 0, consecutiveErrors: 0 };
    sourceStates.set(sourceId, st);
  }
  return st;
}

function isSourceBlocked(sourceId, now = Date.now()) {
  return now < getSourceState(sourceId).blockedUntil;
}

function tripSourceCircuit(sourceId, now = Date.now()) {
  const st = getSourceState(sourceId);
  st.blockedUntil = now + WEB_IMAGE_CIRCUIT_MS;
}

function recordSourceFailure(sourceId, now = Date.now()) {
  const st = getSourceState(sourceId);
  st.consecutiveErrors += 1;
  if (st.consecutiveErrors >= CONSECUTIVE_ERROR_THRESHOLD) {
    st.blockedUntil = now + WEB_IMAGE_CIRCUIT_MS;
  }
}

function recordSourceSuccess(sourceId) {
  const st = getSourceState(sourceId);
  st.consecutiveErrors = 0;
}

function getAllSourcesRetryAfterMs(now = Date.now()) {
  let minRemaining = Infinity;
  let blockedCount = 0;
  for (const id of SOURCE_IDS) {
    const rem = getSourceState(id).blockedUntil - now;
    if (rem > 0) {
      blockedCount += 1;
      if (rem < minRemaining) minRemaining = rem;
    }
  }
  if (blockedCount === SOURCE_IDS.length && Number.isFinite(minRemaining)) {
    return minRemaining;
  }
  return 0;
}

// Concurrency semaphore (max 3 concurrent fetch cascades)
let activeConcurrency = 0;
const concurrencyQueue = [];

function acquireConcurrencySlot(signal) {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  if (activeConcurrency < MAX_CONCURRENT_REQUESTS) {
    activeConcurrency += 1;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const waiter = { resolve, done: false };
    const onAbort = () => {
      if (waiter.done) return;
      waiter.done = true;
      const idx = concurrencyQueue.indexOf(waiter);
      if (idx >= 0) concurrencyQueue.splice(idx, 1);
      resolve(false);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
      waiter.cleanup = () => signal.removeEventListener('abort', onAbort);
    }
    concurrencyQueue.push(waiter);
  });
}

function releaseConcurrencySlot() {
  activeConcurrency = Math.max(0, activeConcurrency - 1);
  while (activeConcurrency < MAX_CONCURRENT_REQUESTS && concurrencyQueue.length > 0) {
    const next = concurrencyQueue.shift();
    if (!next || next.done) continue;
    next.done = true;
    next.cleanup?.();
    activeConcurrency += 1;
    next.resolve(true);
  }
}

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
      host === 'upload.wikimedia.org' ||
      host === 'openverse.org' ||
      host === 'www.flickr.com' ||
      host === 'unsplash.com' ||
      host === 'pixabay.com'
    ) {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Strict HTTPS URL allowlist check against `WEB_IMAGE_ALLOWED_HOSTS`
 * (including `upload.wikimedia.org`, Openverse/Flickr/Unsplash/Pixabay CDNs,
 * and Cloudflare Worker `/api/image-proxy`).
 * Rejects `http://`, unlisted hosts, path traversal `..`, and `javascript:`.
 * @param {string} url
 * @returns {boolean}
 */
export function isAllowedWebImageUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || !trimmed.startsWith('https://')) return false;
  if (/[\s<>"'`\\]/.test(trimmed)) return false;
  if (trimmed.includes('..')) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const isWorkersHost = host.endsWith('.workers.dev');
    if (!ALLOWED_HOST_SET.has(host) && !isWorkersHost) return false;
    if (!parsed.pathname || parsed.pathname.length < 4) return false;
    if (isWorkersHost) {
      if (parsed.pathname === '/api/image-proxy') {
        return Boolean(parsed.searchParams.get('url'));
      }
      if (parsed.pathname === '/api/vocab-image') {
        return Boolean(parsed.searchParams.get('w'));
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds the live Cloudflare R2 real-photo WebP vocabulary image URL (`/api/vocab-image?w=...`)
 * with optional `&vi=...` context hint for on-demand write-through real photo resolution.
 * Backward compatible when 1–3 arguments are passed.
 * @param {string} hanzi
 * @param {string|object} [workerUrl]
 * @param {string} [simplified]
 * @param {string} [viHint]
 * @returns {string}
 */
export function buildR2VocabImageUrl(hanzi, workerUrl = '', simplified = '', viHint = '') {
  const baseUrl = resolveEffectiveVocabImageUrl(hanzi, workerUrl, simplified);
  if (!baseUrl) return '';
  let finalUrl = baseUrl;
  const rawVi = String(viHint ?? '').trim();
  if (rawVi) {
    const cleanVi = cleanViTermForSearch(rawVi) || stripHtmlToText(rawVi, 48);
    if (cleanVi) {
      finalUrl = `${baseUrl}&vi=${encodeURIComponent(cleanVi)}`;
    }
  }
  return isAllowedWebImageUrl(finalUrl) ? finalUrl : '';
}

/**
 * Builds the instant primary Cloudflare R2 real-photo WebP candidate object for any vocabulary item.
 * @param {object|string} wordObj
 * @param {string|object} [workerUrl]
 * @returns {object|null}
 */
export function buildR2VocabImageCandidate(wordObj, workerUrl = '') {
  const isStr = typeof wordObj === 'string';
  const obj = isStr ? { w: wordObj } : (wordObj && typeof wordObj === 'object' ? wordObj : {});
  const hanzi = String(obj.w || obj.hanzi || obj.word || '').trim();
  if (!hanzi) return null;
  const simplified = String(obj.simplified || obj.simp || '').trim();
  const rawVi = String(obj.vi || obj.meaning_vi || '').trim();
  const url = buildR2VocabImageUrl(hanzi, workerUrl, simplified, rawVi);
  if (!url) return null;

  const cleanVi = stripHtmlToText(rawVi, 96);
  const caption = cleanVi ? `${hanzi} — ${cleanVi}` : `Ảnh thật cho "${hanzi}"`;

  return {
    url,
    thumb_url: url,
    proxy_url: '',
    width: 320,
    height: 200,
    title: hanzi,
    caption,
    attribution: 'Ảnh thật · Cloudflare R2',
    source_url: '',
    page_url: '',
    source: 'r2_webp_pack',
    is_r2_webp: true,
  };
}

function buildProxyUrlFor(rawImageUrl, workerUrl = '') {
  if (!rawImageUrl || !isAllowedWebImageUrl(rawImageUrl)) return '';
  try {
    const parsed = new URL(rawImageUrl);
    if (parsed.hostname.toLowerCase().endsWith('.workers.dev')) {
      return rawImageUrl;
    }
  } catch {
    return '';
  }
  const proxyBase = resolveEffectiveImageProxyUrl(workerUrl);
  if (!proxyBase) return '';
  const candidate = `${proxyBase}?url=${encodeURIComponent(rawImageUrl)}`;
  return isAllowedWebImageUrl(candidate) ? candidate : '';
}

function extractUrlFilenameSegments(rawUrl) {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    const segs = parsed.pathname.split('/').filter(Boolean);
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

function isAcceptableImageCandidate({ url, thumbUrl, mime, width, height, title, allowExtensionless = false }) {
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
  } else if (!allowExtensionless) {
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
  const concise = segments.find((s) => s.split(/\s+/).length <= 4) || segments[0];
  return concise;
}

/**
 * Extracts clean search keywords and guards against grammatical particles, surnames,
 * and archaic references while allowing concrete/visualizable adjectives & nouns.
 * @param {object|string} wordObj
 * @returns {{ hanzi: string, viTerm: string, enHint: string, commonsQueries: string[], isAbstract: boolean, reason: string }}
 */
export function buildImageSearchKeywords(wordObj) {
  const isStr = typeof wordObj === 'string';
  const obj = isStr ? { w: wordObj } : (wordObj && typeof wordObj === 'object' ? wordObj : {});

  const hanzi = String(obj.w || obj.hanzi || obj.word || '').trim();
  const rawVi = String(obj.vi || obj.meaning_vi || '').trim();
  const profile = typeof obj.profile === 'string' ? obj.profile.trim() : '';

  if (!hanzi) {
    return { hanzi: '', viTerm: '', enHint: '', commonsQueries: [], isAbstract: true, reason: 'empty_word' };
  }

  // 1. Strict non-visual POS profile guard (surnames, archaic refs, function words, measure words)
  // Concrete/visualizable adjectives (`adj_state`) & nouns (`noun_abstract`) are intentionally allowed!
  if (profile && STRICT_NON_VISUAL_PROFILES.has(profile)) {
    return {
      hanzi,
      viTerm: '',
      enHint: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }

  // 2. Single-character and common multi-character grammatical/function word guard
  const chars = Array.from(hanzi);
  if (chars.length === 1 && ABSTRACT_SINGLE_CHARS.has(hanzi)) {
    return {
      hanzi,
      viTerm: '',
      enHint: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }
  if (ABSTRACT_MULTI_WORDS.has(hanzi)) {
    return {
      hanzi,
      viTerm: '',
      enHint: '',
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
      enHint: '',
      commonsQueries: [],
      isAbstract: true,
      reason: 'abstract_word',
    };
  }

  const viTerm = cleanViTermForSearch(rawVi);
  const enHint = Object.prototype.hasOwnProperty.call(CURATED_COMMONS_HINTS, hanzi)
    ? CURATED_COMMONS_HINTS[hanzi]
    : '';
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

  if (enHint) pushQuery(enHint);
  pushQuery(hanzi);
  if (viTerm && viTerm.toLowerCase() !== hanzi.toLowerCase()) {
    pushQuery(viTerm);
  }

  return {
    hanzi,
    viTerm,
    enHint,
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
 * Returns cached verified image array for `hanzi` if present & within 7-day TTL, else `null`.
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
 * Resets cache, per-source rate limits, in-flight map, and counters (for deterministic unit tests).
 */
export function _resetWebImageLoaderForTests() {
  memoryCache = new Map();
  negativeMissCache.clear();
  inFlightRequests.clear();
  sourceStates.clear();
  activeConcurrency = 0;
  concurrencyQueue.length = 0;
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
 * Returns diagnostic snapshot of per-source rate-limit state, circuit status, and cache size.
 */
export function getWebImageLoaderStatus() {
  const now = Date.now();
  const cache = ensureCacheHydrated();
  const retryAfterMs = getAllSourcesRetryAfterMs(now);
  const sources = {};
  let maxConsecutiveErrors = 0;
  for (const id of SOURCE_IDS) {
    const st = getSourceState(id);
    sources[id] = {
      blocked: now < st.blockedUntil,
      retryAfterMs: Math.max(0, st.blockedUntil - now),
      consecutiveErrors: st.consecutiveErrors,
    };
    if (st.consecutiveErrors > maxConsecutiveErrors) {
      maxConsecutiveErrors = st.consecutiveErrors;
    }
  }
  return {
    cacheSize: cache.size,
    maxEntries: WEB_IMAGE_CACHE_MAX_ENTRIES,
    circuitOpen: retryAfterMs > 0,
    retryAfterMs,
    consecutiveNetworkErrors: maxConsecutiveErrors,
    inFlightCount: inFlightRequests.size,
    activeConcurrency,
    sources,
  };
}

function isAbortError(err, externalSignal) {
  if (externalSignal?.aborted) return true;
  if (!err) return false;
  return err.name === 'AbortError' || err.code === 'ABORT_ERR';
}

async function fetchJsonSafe(url, { sourceId, fetchImpl, signal, timeoutMs }) {
  if (signal?.aborted) {
    return { status: 0, aborted: true, rateLimited: false, networkError: false, data: null };
  }
  if (sourceId && isSourceBlocked(sourceId)) {
    return { status: 429, aborted: false, rateLimited: true, networkError: false, data: null, skippedBlocked: true };
  }

  let controller = null;
  let timer = null;
  let effectiveSignal = signal;
  let removeAbortListener = null;

  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    effectiveSignal = controller.signal;
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        const onExtAbort = () => controller.abort();
        signal.addEventListener('abort', onExtAbort, { once: true });
        removeAbortListener = () => signal.removeEventListener('abort', onExtAbort);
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
      if (sourceId) recordSourceFailure(sourceId);
      return { status: 0, aborted: false, rateLimited: false, networkError: true, data: null };
    }

    if (res.status === 429) {
      if (sourceId) tripSourceCircuit(sourceId);
      return { status: 429, aborted: false, rateLimited: true, networkError: false, data: null };
    }

    if (res.status === 404) {
      if (sourceId) recordSourceSuccess(sourceId);
      return { status: 404, aborted: false, rateLimited: false, networkError: false, data: null };
    }

    if (res.status >= 500) {
      if (sourceId) recordSourceFailure(sourceId);
      return { status: res.status, aborted: false, rateLimited: false, networkError: true, data: null };
    }

    if (!res.ok) {
      return { status: res.status, aborted: false, rateLimited: false, networkError: false, data: null };
    }

    if (sourceId) recordSourceSuccess(sourceId);
    const data = await res.json();
    return { status: res.status, aborted: false, rateLimited: false, networkError: false, data };
  } catch (err) {
    if (isAbortError(err, signal)) {
      return { status: 0, aborted: true, rateLimited: false, networkError: false, data: null };
    }
    if (sourceId) recordSourceFailure(sourceId);
    return { status: 0, aborted: false, rateLimited: false, networkError: true, data: null };
  } finally {
    if (timer) clearTimeout(timer);
    removeAbortListener?.();
  }
}

function parseWorkerImageSearchResults(data, workerUrl = '', maxCount = MAX_IMAGES_PER_WORD) {
  const list = Array.isArray(data?.images) ? data.images : [];
  if (list.length === 0) return [];
  const results = [];
  const seen = new Set();

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const rawThumb = String(raw.thumb_url || raw.url || '').trim();
    const rawFull = String(raw.url || rawThumb).trim();
    if (!isAcceptableImageCandidate({
      url: rawFull,
      thumbUrl: rawThumb,
      mime: String(raw.mime || ''),
      width: Number(raw.width) || 0,
      height: Number(raw.height) || 0,
      title: String(raw.title || raw.caption || ''),
      allowExtensionless: true,
    })) {
      continue;
    }

    const dedupeKey = rawThumb || rawFull;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const rawProxy = String(raw.proxy_url || '').trim();
    const proxyUrl = isAllowedWebImageUrl(rawProxy)
      ? rawProxy
      : buildProxyUrlFor(rawThumb || rawFull, workerUrl);

    const caption = stripHtmlToText(raw.caption || raw.title || '', 140);
    const title = stripHtmlToText(raw.title || raw.caption || 'Ảnh minh họa', 100);
    const attribution = stripHtmlToText(raw.attribution || 'Wikimedia Commons', 120);

    results.push({
      url: rawFull,
      thumb_url: rawThumb,
      proxy_url: proxyUrl,
      width: Number(raw.width) || 0,
      height: Number(raw.height) || 0,
      title,
      caption: caption || title,
      source: String(raw.source || 'worker_image_search'),
      attribution,
      page_url: sanitizeHttpsPageUrl(raw.page_url || raw.source_url || ''),
    });

    if (results.length >= maxCount) break;
  }
  return results;
}

function parseWikipediaSummaryImage(data, sourceName, fallbackPageBase, workerUrl = '') {
  if (!data || typeof data !== 'object') return null;
  if (data.type === 'disambiguation' || data.type === 'no-extract') return null;

  const thumb = data.thumbnail && typeof data.thumbnail === 'object' ? data.thumbnail : null;
  const orig = data.originalimage && typeof data.originalimage === 'object' ? data.originalimage : null;
  if (!thumb && !orig) return null;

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
    proxy_url: buildProxyUrlFor(finalThumb, workerUrl),
    width,
    height,
    title: title || 'Wikipedia',
    caption,
    source: sourceName,
    attribution: sourceName === 'zh.wikipedia' ? 'Wikipedia (中文) · Wikimedia' : 'Wikipedia (Tiếng Việt) · Wikimedia',
    page_url: pageUrl || sanitizeHttpsPageUrl(origUrl),
  };
}

function parseWikipediaActionPageImages(data, lang, workerUrl = '', maxCount = MAX_IMAGES_PER_WORD) {
  const pages = data?.query?.pages;
  if (!pages || typeof pages !== 'object') return [];

  const results = [];
  const seenUrls = new Set();

  for (const page of Object.values(pages)) {
    if (!page || typeof page !== 'object') continue;
    const thumb = page.thumbnail && typeof page.thumbnail === 'object' ? page.thumbnail : null;
    const orig = page.original && typeof page.original === 'object' ? page.original : null;
    if (!thumb && !orig) continue;

    const thumbUrl = String(thumb?.source || orig?.source || '').trim();
    const origUrl = String(orig?.source || thumbUrl).trim();
    const width = Number(thumb?.width || orig?.width) || 0;
    const height = Number(thumb?.height || orig?.height) || 0;
    const title = stripHtmlToText(page.title || '', 100);

    if (
      !isAcceptableImageCandidate({
        url: isAllowedWebImageUrl(origUrl) ? origUrl : thumbUrl,
        thumbUrl,
        mime: '',
        width,
        height,
        title,
      })
    ) {
      continue;
    }

    if (seenUrls.has(thumbUrl)) continue;
    seenUrls.add(thumbUrl);

    results.push({
      url: isAllowedWebImageUrl(origUrl) ? origUrl : thumbUrl,
      thumb_url: thumbUrl,
      proxy_url: buildProxyUrlFor(thumbUrl, workerUrl),
      width,
      height,
      title: title || `Wikipedia (${lang})`,
      caption: title || 'Ảnh minh họa Wikipedia',
      source: `${lang}.wikipedia.search`,
      attribution: lang === 'zh' ? 'Wikipedia (中文) · Wikimedia' : `Wikipedia (${lang}) · Wikimedia`,
      page_url: sanitizeHttpsPageUrl(page.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`),
    });

    if (results.length >= maxCount) break;
  }

  return results;
}

function parseWikimediaCommonsImages(data, maxCount = MAX_IMAGES_PER_WORD, workerUrl = '') {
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
    const cleanTitle = stripHtmlToText(
      String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' '),
      100,
    );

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
      proxy_url: buildProxyUrlFor(displayUrl, workerUrl),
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

function parseOpenverseImages(data, maxCount = MAX_IMAGES_PER_WORD, workerUrl = '') {
  const list = Array.isArray(data?.results) ? data.results : [];
  if (list.length === 0) return [];

  const results = [];
  const seenUrls = new Set();

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rawThumb = String(item.thumbnail || '').trim();
    const rawFull = String(item.url || rawThumb).trim();
    const chosenFull = isAllowedWebImageUrl(rawFull) ? rawFull : (isAllowedWebImageUrl(rawThumb) ? rawThumb : '');
    const chosenThumb = isAllowedWebImageUrl(rawThumb) ? rawThumb : chosenFull;
    if (!chosenFull || !chosenThumb) continue;

    if (
      !isAcceptableImageCandidate({
        url: chosenFull,
        thumbUrl: chosenThumb,
        mime: '',
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
        title: String(item.title || ''),
        allowExtensionless: true,
      })
    ) {
      continue;
    }

    if (seenUrls.has(chosenThumb)) continue;
    seenUrls.add(chosenThumb);

    const title = stripHtmlToText(item.title || 'Openverse CC', 100);
    const creator = stripHtmlToText(item.creator || '', 60);
    const license = stripHtmlToText(item.license ? `CC ${String(item.license).toUpperCase()}` : 'Openverse CC', 40);
    const attribution = creator ? `${creator} · ${license} (Openverse)` : `${license} (Openverse)`;

    results.push({
      url: chosenFull,
      thumb_url: chosenThumb,
      proxy_url: buildProxyUrlFor(chosenThumb, workerUrl),
      width: Number(item.width) || 0,
      height: Number(item.height) || 0,
      title,
      caption: title,
      source: 'openverse',
      attribution: stripHtmlToText(attribution, 120),
      page_url: sanitizeHttpsPageUrl(item.foreign_landing_url || 'https://openverse.org/'),
    });

    if (results.length >= maxCount) break;
  }

  return results;
}

async function runImageCascade(kw, { fetchImpl, signal, timeoutMs, maxImages, workerUrl, disableWorker }) {
  const collected = [];
  const seenUrls = new Set();
  const pushUnique = (img) => {
    if (!img || !isAllowedWebImageUrl(img.url)) return;
    const key = img.thumb_url || img.url;
    if (seenUrls.has(img.url) || seenUrls.has(key)) return;
    seenUrls.add(img.url);
    seenUrls.add(key);
    collected.push(img);
  };

  let hitRateLimit = false;
  let hitAborted = false;
  let hitNetworkError = false;

  const isOffline =
    typeof navigator !== 'undefined' && navigator && navigator.onLine === false;

  // Source 0: Cloudflare Worker `/api/image-search` (multi-source server cascade + edge cache)
  const workerSearchUrl = !disableWorker && !isOffline
    ? resolveEffectiveImageSearchUrl(workerUrl)
    : '';
  if (workerSearchUrl && !isSourceBlocked('worker') && collected.length < maxImages) {
    const qs = new URLSearchParams();
    qs.set('w', kw.hanzi);
    if (kw.viTerm) qs.set('vi', kw.viTerm);
    if (kw.enHint) qs.set('en', kw.enHint);
    qs.set('limit', String(maxImages));
    const wRes = await fetchJsonSafe(`${workerSearchUrl}?${qs.toString()}`, {
      sourceId: 'worker',
      fetchImpl,
      signal,
      timeoutMs,
    });
    if (wRes.aborted) {
      return { ok: false, reason: 'aborted', images: [], fromCache: false };
    }
    if (wRes.rateLimited) hitRateLimit = true;
    else if (wRes.networkError) hitNetworkError = true;
    else if (wRes.data && wRes.data.ok !== false) {
      const workerImgs = parseWorkerImageSearchResults(wRes.data, workerUrl, maxImages);
      for (const img of workerImgs) {
        if (collected.length >= maxImages) break;
        pushUnique(img);
      }
    }
  } else if (isSourceBlocked('worker')) {
    hitRateLimit = true;
  }

  // Source 1A: Direct `zh.wikipedia.org` REST Summary API
  if (collected.length < maxImages && !isSourceBlocked('zh_wiki')) {
    const zhWikiUrl = `https://zh.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(kw.hanzi)}`;
    const zhRes = await fetchJsonSafe(zhWikiUrl, {
      sourceId: 'zh_wiki',
      fetchImpl,
      signal,
      timeoutMs,
    });
    if (zhRes.aborted) {
      return { ok: false, reason: 'aborted', images: [], fromCache: false };
    }
    if (zhRes.rateLimited) hitRateLimit = true;
    else if (zhRes.networkError) hitNetworkError = true;
    else if (zhRes.data) {
      const img = parseWikipediaSummaryImage(zhRes.data, 'zh.wikipedia', 'https://zh.wikipedia.org/wiki/', workerUrl);
      if (img) pushUnique(img);
    }
  } else if (isSourceBlocked('zh_wiki')) {
    hitRateLimit = true;
  }

  // Source 1B: Direct `vi.wikipedia.org` REST Summary API
  if (collected.length === 0 && kw.viTerm && !isSourceBlocked('vi_wiki')) {
    const viWikiUrl = `https://vi.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(kw.viTerm)}`;
    const viRes = await fetchJsonSafe(viWikiUrl, {
      sourceId: 'vi_wiki',
      fetchImpl,
      signal,
      timeoutMs,
    });
    if (viRes.aborted) {
      return { ok: false, reason: 'aborted', images: [], fromCache: false };
    }
    if (viRes.rateLimited) hitRateLimit = true;
    else if (viRes.networkError) hitNetworkError = true;
    else if (viRes.data) {
      const img = parseWikipediaSummaryImage(viRes.data, 'vi.wikipedia', 'https://vi.wikipedia.org/wiki/', workerUrl);
      if (img) pushUnique(img);
    }
  } else if (isSourceBlocked('vi_wiki')) {
    hitRateLimit = true;
  }

  // Source 1C: Direct `zh.wikipedia.org` Action API (`generator=search&prop=pageimages`)
  if (collected.length < maxImages && !isSourceBlocked('wiki_search')) {
    const searchUrl =
      `https://zh.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(kw.hanzi)}` +
      `&gsrlimit=4&prop=pageimages|info&piprop=thumbnail|original&pithumbsize=640&inprop=url&format=json&origin=*`;
    const wsRes = await fetchJsonSafe(searchUrl, {
      sourceId: 'wiki_search',
      fetchImpl,
      signal,
      timeoutMs,
    });
    if (wsRes.aborted) {
      hitAborted = true;
    } else if (wsRes.rateLimited) {
      hitRateLimit = true;
    } else if (wsRes.networkError) {
      hitNetworkError = true;
    } else if (wsRes.data) {
      const imgs = parseWikipediaActionPageImages(wsRes.data, 'zh', workerUrl, maxImages - collected.length);
      for (const img of imgs) {
        if (collected.length >= maxImages) break;
        pushUnique(img);
      }
    }
  } else if (isSourceBlocked('wiki_search')) {
    hitRateLimit = true;
  }

  // Source 2: Direct Wikimedia Commons Action API — iterate ALL `commonsQueries`
  if (collected.length < maxImages && !isSourceBlocked('commons') && kw.commonsQueries.length > 0) {
    for (let qi = 0; qi < kw.commonsQueries.length && collected.length < maxImages; qi += 1) {
      if (isSourceBlocked('commons')) {
        hitRateLimit = true;
        break;
      }
      const query = kw.commonsQueries[qi];
      const commonsUrl =
        `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
        `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=6&prop=imageinfo` +
        `&iiprop=url|size|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;

      const cRes = await fetchJsonSafe(commonsUrl, {
        sourceId: 'commons',
        fetchImpl,
        signal,
        timeoutMs,
      });
      if (cRes.aborted) {
        hitAborted = true;
        break;
      }
      if (cRes.rateLimited) {
        hitRateLimit = true;
        break;
      }
      if (cRes.networkError) {
        hitNetworkError = true;
        continue;
      }
      if (cRes.data) {
        const commonsImgs = parseWikimediaCommonsImages(cRes.data, maxImages, workerUrl);
        for (const img of commonsImgs) {
          if (collected.length >= maxImages) break;
          pushUnique(img);
        }
      }
    }
  } else if (isSourceBlocked('commons')) {
    hitRateLimit = true;
  }

  // Source 3: Direct Openverse public CC search fallback
  if (collected.length < maxImages && !isSourceBlocked('openverse')) {
    const ovQuery = kw.enHint || kw.viTerm || kw.hanzi;
    if (ovQuery) {
      const ovUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(ovQuery)}&page_size=6&mature=false`;
      const ovRes = await fetchJsonSafe(ovUrl, {
        sourceId: 'openverse',
        fetchImpl,
        signal,
        timeoutMs,
      });
      if (ovRes.aborted) {
        hitAborted = true;
      } else if (ovRes.rateLimited) {
        hitRateLimit = true;
      } else if (ovRes.networkError) {
        hitNetworkError = true;
      } else if (ovRes.data) {
        const ovImgs = parseOpenverseImages(ovRes.data, maxImages - collected.length, workerUrl);
        for (const img of ovImgs) {
          if (collected.length >= maxImages) break;
          pushUnique(img);
        }
      }
    }
  } else if (isSourceBlocked('openverse')) {
    hitRateLimit = true;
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
    const retryAfterMs = getAllSourcesRetryAfterMs(Date.now()) || WEB_IMAGE_CIRCUIT_MS;
    return {
      ok: false,
      reason: 'rate_limited',
      images: [],
      fromCache: false,
      retryAfterMs,
    };
  }

  const allBlockedRetry = getAllSourcesRetryAfterMs(Date.now());
  if (allBlockedRetry > 0) {
    return {
      ok: false,
      reason: 'circuit_open',
      images: [],
      fromCache: false,
      retryAfterMs: allBlockedRetry,
    };
  }

  if (hitNetworkError) {
    return { ok: false, reason: 'network_error', images: [], fromCache: false };
  }

  negativeMissCache.set(kw.hanzi, Date.now());
  return { ok: false, reason: 'no_images', images: [], fromCache: false };
}

/**
 * Fetches safe, CORS-compliant real photos via Cloudflare Worker `/api/image-search`
 * with automatic multi-source fallback (Wikipedia REST + Action Search + Wikimedia Commons + Openverse),
 * in-flight deduplication, concurrency cap (max 3), and per-source rate-limit tracking.
 *
 * @param {object|string} wordObj
 * @param {object} [options]
 * @returns {Promise<{ ok: boolean, reason: string, images: Array<object>, fromCache: boolean, retryAfterMs?: number }>}
 */
export async function fetchWebImagesForWord(wordObj, options = {}) {
  const signal = options.signal || null;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const maxImages = Math.max(1, Math.min(MAX_IMAGES_PER_WORD, Number(options.maxImages) || MAX_IMAGES_PER_WORD));
  const forceRefresh = Boolean(options.forceRefresh);
  const workerUrl = String(options.workerUrl || '').trim();
  const disableWorker = Boolean(options.disableWorker);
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

  // 1. Check 7-day LRU cache first (works offline and even when sources are rate-limited)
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

  // 2. Full circuit check: only short-circuit if ALL sources are simultaneously blocked
  const allBlockedRetry = getAllSourcesRetryAfterMs(Date.now());
  if (allBlockedRetry > 0) {
    return {
      ok: false,
      reason: 'circuit_open',
      images: [],
      fromCache: false,
      retryAfterMs: allBlockedRetry,
    };
  }

  if (!fetchImpl) {
    return { ok: false, reason: 'fetch_unavailable', images: [], fromCache: false };
  }

  // 3. In-flight deduplication Map (skip coalescing when caller supplies a custom test fetchImpl)
  const canDedupe = !options.fetchImpl && !forceRefresh;
  const dedupeKey = `${kw.hanzi}|${maxImages}|${workerUrl}|${disableWorker ? 1 : 0}`;
  if (canDedupe && inFlightRequests.has(dedupeKey)) {
    const existingPromise = inFlightRequests.get(dedupeKey);
    if (!signal) {
      const res = await existingPromise;
      return { ...res, images: cloneImages(res.images) };
    }
    return new Promise((resolve) => {
      const onAbort = () => resolve({ ok: false, reason: 'aborted', images: [], fromCache: false });
      signal.addEventListener('abort', onAbort, { once: true });
      existingPromise.then((res) => {
        signal.removeEventListener('abort', onAbort);
        if (!signal.aborted) {
          resolve({ ...res, images: cloneImages(res.images) });
        }
      });
    });
  }

  const execute = async () => {
    const acquired = await acquireConcurrencySlot(signal);
    if (!acquired) {
      return { ok: false, reason: 'aborted', images: [], fromCache: false };
    }
    try {
      return await runImageCascade(kw, {
        fetchImpl,
        signal,
        timeoutMs,
        maxImages,
        workerUrl,
        disableWorker,
      });
    } finally {
      releaseConcurrencySlot();
    }
  };

  if (!canDedupe) {
    return execute();
  }

  const sharedPromise = execute().finally(() => {
    if (inFlightRequests.get(dedupeKey) === sharedPromise) {
      inFlightRequests.delete(dedupeKey);
    }
  });
  inFlightRequests.set(dedupeKey, sharedPromise);
  const res = await sharedPromise;
  return { ...res, images: cloneImages(res.images) };
}
