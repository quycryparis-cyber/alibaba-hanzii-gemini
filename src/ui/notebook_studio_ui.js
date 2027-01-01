/**
 * Tier 1 (0-Token) — HanCidian v7.0.0 Notebook Studio UI
 * Multi-Notebook Personal & HSK 3.0 / TOCFL Level Vocabulary Studio
 * Pure ES Module · 0 external dependencies · decoupled via hostAdapter.
 *
 * Exports:
 *  - `NOTEBOOK_PAGE_SIZE` (24)
 *  - `MY_NOTEBOOK_ID` ('my_notebook')
 *  - `HSK_NOTEBOOK_IDS` (['HSK 1', ..., 'HSK 6', 'HSK 7-9'])
 *  - `TOCFL_NOTEBOOK_IDS` (['TOCFL 1', ..., 'TOCFL 6'])
 *  - `normalizeNotebookId(rawId)`
 *  - `getLevelNotebookWords(levelId)`
 *  - `buildSvgVisualCardDataUri(wordObj)`
 *  - `renderNotebookStudio(mountEl, hostAdapter = {})`
 *      -> `{ openNotebook(notebookId), refresh(), getActiveNotebookId(), setViewMode(mode), promptGmailSyncIfNeeded(), destroy() }`
 */

import {
  DEFAULT_NOTEBOOK,
  DEFAULT_NOTEBOOK_LABEL,
  normalizeHanziKey,
  stripPinyinTones,
} from '../core/vocab_schema.js';
import {
  deleteCustomNotebook,
  getSavedUserEmail,
  hasConfirmedUserEmail,
  loadCustomNotebooks,
  loadLocalVocab,
  loadSettings,
  removeWordEverywhere,
  updateWordNoteEverywhere,
  upsertWordsEverywhere,
} from '../services/cloud_sync.js';
import {
  getHsk3LevelPool,
  getIndexEntrySync,
  normalizeVi,
  toTraditional,
} from '../services/dict_engine.js';
import {
  appendStructuredText,
  bindClickToPeek,
  formatHanziHtml,
  getDisplayPrefs,
  refreshScriptNodesInDom,
  subscribeDisplayPrefs,
  toggleHidePinyin,
  toggleHideSinoVi,
  toggleHideVietnamese,
} from '../services/display_prefs.js';
import {
  cancelSpeech as cancelEngineSpeech,
} from '../services/speech_engine.js';
import {
  buildR2VocabImageUrl,
  fetchWebImagesForWord,
  isAllowedWebImageUrl,
} from '../services/web_image_loader.js';
import {
  buildVisualCard,
} from '../services/word_studio_engine.js';
import {
  createGmailSyncModalController,
  openCreateNotebookModal,
} from './gmail_sync_modal.js';

export const NOTEBOOK_PAGE_SIZE = 24;
export const MY_NOTEBOOK_ID = 'my_notebook';
export const CUSTOM_NOTEBOOK_PREFIX = 'custom:';
export const VIEW_MODE_STORAGE_KEY = 'hancidian_notebook_view_mode_v5';

export const HSK_NOTEBOOK_IDS = Object.freeze([
  'HSK 1',
  'HSK 2',
  'HSK 3',
  'HSK 4',
  'HSK 5',
  'HSK 6',
  'HSK 7-9',
]);

export const TOCFL_NOTEBOOK_IDS = Object.freeze([
  'TOCFL 1',
  'TOCFL 2',
  'TOCFL 3',
  'TOCFL 4',
  'TOCFL 5',
  'TOCFL 6',
]);

const TOCFL_BAND_DESCRIPTIONS = Object.freeze({
  'TOCFL 1': 'Band A · Nhập môn (Phồn thể)',
  'TOCFL 2': 'Band A · Căn bản (Phồn thể)',
  'TOCFL 3': 'Band B · Tiến cấp (Phồn thể)',
  'TOCFL 4': 'Band B · Cao cấp (Phồn thể)',
  'TOCFL 5': 'Band C · Lưu loát (Phồn thể)',
  'TOCFL 6': 'Band C · Tinh thông (Phồn thể)',
});

const QUICK_ACTIONS = Object.freeze([
  { id: 'review', icon: '📁', label: 'Ôn tập', hint: 'Luyện trắc nghiệm & ghi nhớ' },
  { id: 'write', icon: '✏️', label: 'Tập viết', hint: 'Luyện thứ tự nét chuẩn' },
  { id: 'pronounce', icon: '🎙️', label: 'Phát âm', hint: 'Luyện đọc chấm điểm AI' },
  { id: 'flashcard', icon: '🃏', label: 'Flashcard', hint: 'Lật thẻ nhớ nhanh SRS' },
]);

const VIEW_MODES = Object.freeze([
  { id: 'image', label: '🖼️ Ảnh', title: 'Chế độ lưới ảnh minh họa 2 cột' },
  { id: 'grid', label: '⊞ Thẻ', title: 'Chế độ lưới thẻ gọn 2 cột' },
  { id: 'list', label: '☰ Danh sách', title: 'Chế độ danh sách chi tiết 1 cột' },
]);

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const SVG_CACHE_MAX = 160;

const mountedNotebookMap = new WeakMap();
const levelNotebookCache = new Map();
const svgDataUriCache = new Map();

function getStorageSafe() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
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

function loadSavedViewMode(fallback = 'grid') {
  const ls = getStorageSafe();
  if (!ls) return fallback;
  try {
    const raw = ls.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'image' || raw === 'grid' || raw === 'list') return raw;
  } catch {
    // ignore
  }
  return fallback;
}

function saveViewMode(mode) {
  const ls = getStorageSafe();
  if (!ls) return;
  try {
    ls.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function readCurrentPrefs(hostAdapter) {
  if (typeof hostAdapter?.getDisplayPrefs === 'function') {
    const p = hostAdapter.getDisplayPrefs();
    if (p && typeof p === 'object') return p;
  }
  return getDisplayPrefs();
}

function truncateText(text, maxLen = 52) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
}

function cleanShortVi(rawVi) {
  if (!rawVi) return '';
  let s = String(rawVi)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .split(/[;；\n|]/)[0]
    .trim();
  s = s.replace(/^[0-9]+[.)、]\s*/, '').replace(/\s+/g, ' ').trim();
  return truncateText(s || String(rawVi).trim(), 68);
}

export function isCustomNotebookId(notebookId) {
  const s = String(notebookId || '').trim();
  return s.startsWith(CUSTOM_NOTEBOOK_PREFIX) && s.length > CUSTOM_NOTEBOOK_PREFIX.length;
}

export function extractCustomNotebookId(notebookId) {
  const s = String(notebookId || '').trim();
  return isCustomNotebookId(s) ? s.slice(CUSTOM_NOTEBOOK_PREFIX.length).trim() : '';
}

function wordBelongsToCustomNotebook(item, customId) {
  if (!item || !customId) return false;
  if (Array.isArray(item.notebooks) && item.notebooks.includes(customId)) return true;
  if (item.notebook === customId) return true;
  return false;
}

/**
 * Normalizes any notebook identifier into canonical form:
 *  - `'my_notebook'`
 *  - `'custom:<id>'`
 *  - `'HSK 1'` .. `'HSK 6'`, `'HSK 7-9'`
 *  - `'TOCFL 1'` .. `'TOCFL 6'`
 */
export function normalizeNotebookId(rawId) {
  const raw = String(rawId ?? '').trim();
  if (!raw) return MY_NOTEBOOK_ID;

  if (raw.startsWith(CUSTOM_NOTEBOOK_PREFIX) && raw.length > CUSTOM_NOTEBOOK_PREFIX.length) {
    const cid = raw.slice(CUSTOM_NOTEBOOK_PREFIX.length).trim();
    if (cid) return `${CUSTOM_NOTEBOOK_PREFIX}${cid}`;
  }

  const compact = raw
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    compact === MY_NOTEBOOK_ID ||
    compact === 'my' ||
    compact === 'personal' ||
    compact === 'default' ||
    compact === 'saved' ||
    compact === 'sổ tay của tôi' ||
    compact === 'so tay cua toi'
  ) {
    return MY_NOTEBOOK_ID;
  }

  const tocflMatch = compact.match(/^tocfl\s*[-_ ]?\s*([1-6])$/i);
  if (tocflMatch) {
    return `TOCFL ${tocflMatch[1]}`;
  }

  const hskRangeMatch = compact.match(/^(?:hsk\s*[-_ ]?)?(7\s*-\s*9|7|8|9)$/i);
  if (hskRangeMatch) {
    return 'HSK 7-9';
  }

  const hskMatch = compact.match(/^(?:hsk\s*[-_ ]?)?([1-6])$/i);
  if (hskMatch) {
    return `HSK ${hskMatch[1]}`;
  }

  return MY_NOTEBOOK_ID;
}

/**
 * Returns the full vocabulary list for an HSK 3.0 (`HSK 1`..`HSK 6`, `HSK 7-9`)
 * or TOCFL (`TOCFL 1`..`TOCFL 6`) level notebook.
 *
 * TOCFL levels map deterministically onto the corresponding HSK 1..6 pool and attach
 * guaranteed Traditional Chinese `tr` via `toTraditional()`.
 */
export function getLevelNotebookWords(levelId) {
  const canonical = normalizeNotebookId(levelId);
  if (canonical === MY_NOTEBOOK_ID || isCustomNotebookId(canonical)) return [];

  const isTocfl = canonical.startsWith('TOCFL ');
  const levelKey = isTocfl
    ? canonical.replace(/^TOCFL\s+/i, '').trim()
    : canonical.replace(/^HSK\s+/i, '').trim();

  const rawPool = getHsk3LevelPool(levelKey);
  if (!Array.isArray(rawPool) || rawPool.length === 0) {
    return [];
  }

  const cached = levelNotebookCache.get(canonical);
  if (cached && cached.sourceLen === rawPool.length && cached.sourceRef === rawPool) {
    return cached.items;
  }

  const items = new Array(rawPool.length);
  for (let i = 0; i < rawPool.length; i += 1) {
    const rec = rawPool[i];
    const w = String(rec?.w || rec?.hanzi || '').trim();
    const tr = String(rec?.tr || toTraditional(w));
    const py = String(rec?.py || rec?.pinyin || '').trim();
    const hv = String(rec?.hv || '').trim();
    const vi = String(rec?.vi || rec?.meaning_vi || '').trim();
    const hskLabel = rec?.hsk || (isTocfl ? `HSK ${levelKey}` : canonical);
    const pinyinPlain = stripPinyinTones(py);

    items[i] = {
      w,
      hanzi: w,
      hanzi_key: normalizeHanziKey(w) || w,
      tr,
      traditional: tr,
      py,
      pinyin: py,
      pinyin_plain: pinyinPlain,
      hv,
      vi,
      meaning_vi: vi,
      hsk: hskLabel,
      tocfl: isTocfl ? canonical : '',
      levelBadge: canonical,
      isTocfl,
      pos: rec?.pos || '',
      rank: Number(rec?.rank || rec?.freq || i + 1),
      mw: rec?.mw || '',
      note: '',
      _searchBlob: buildNotebookSearchBlob({
        w,
        tr,
        py,
        pinyin_plain: pinyinPlain,
        vi,
        hv,
        note: '',
      }),
    };
  }

  levelNotebookCache.set(canonical, { sourceLen: rawPool.length, sourceRef: rawPool, items });
  return items;
}

/**
 * Generates an instant 0ms SVG visual card `data:image/svg+xml` URI for a word
 * using `buildVisualCard()` from `word_studio_engine.js` with an in-memory LRU cache.
 */
export function buildSvgVisualCardDataUri(wordObj) {
  const w = String(wordObj?.w || wordObj?.hanzi || '').trim() || '汉字';
  const py = String(wordObj?.py || wordObj?.pinyin || '').trim();
  const vi = String(wordObj?.vi || wordObj?.meaning_vi || '').trim();
  const cacheKey = `${w}|${py}|${vi.slice(0, 32)}`;

  if (svgDataUriCache.has(cacheKey)) {
    const hit = svgDataUriCache.get(cacheKey);
    svgDataUriCache.delete(cacheKey);
    svgDataUriCache.set(cacheKey, hit);
    return hit;
  }

  const card = buildVisualCard({
    w,
    py,
    hv: wordObj?.hv || '',
    vi,
    hsk: wordObj?.hsk || '',
  });

  const svg = String(card?.illustration_svg || '').trim();
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  if (svgDataUriCache.size >= SVG_CACHE_MAX) {
    const oldestKey = svgDataUriCache.keys().next().value;
    if (oldestKey !== undefined) svgDataUriCache.delete(oldestKey);
  }
  svgDataUriCache.set(cacheKey, uri);
  return uri;
}

function normalizePersonalEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.status === 'archived') return null;

  const w = String(raw.hanzi || raw.w || raw.hanzi_key || '').trim();
  if (!w) return null;

  const dictHit = getIndexEntrySync(w);
  const tr = String(raw.traditional || raw.tr || dictHit?.tr || (HANZI_RE.test(w) ? toTraditional(w) : w));
  const py = String(raw.pinyin || raw.py || dictHit?.py || '').trim();
  const hv = String(raw.sino_vi || raw.hv || dictHit?.hv || '').trim();
  const vi = String(raw.meaning_vi || raw.vi || dictHit?.vi || '').trim();
  const hsk = String(raw.hsk || dictHit?.hsk || '').trim();
  const note = String(raw.note || '').trim();
  const notebook = String(raw.notebook || DEFAULT_NOTEBOOK).trim() || DEFAULT_NOTEBOOK;
  const notebooks = Array.isArray(raw.notebooks) && raw.notebooks.length > 0
    ? raw.notebooks.slice()
    : [notebook];

  const pinyinPlain = String(raw.pinyin_plain || stripPinyinTones(py));
  const noteNorm = note ? normalizeVi(note) : '';
  return {
    ...raw,
    w,
    hanzi: w,
    hanzi_key: normalizeHanziKey(raw.hanzi_key || w) || w,
    tr,
    traditional: tr,
    py,
    pinyin: py,
    pinyin_plain: pinyinPlain,
    hv,
    vi,
    meaning_vi: vi,
    hsk,
    tocfl: '',
    levelBadge: hsk,
    isTocfl: false,
    note,
    _noteNorm: noteNorm,
    _searchBlob: buildNotebookSearchBlob({
      w,
      tr,
      py,
      pinyin_plain: pinyinPlain,
      vi,
      hv,
      note,
    }),
    notebook,
    notebooks,
  };
}

function createCnSpan(doc, simpText, tradText = '', className = '', preferTraditional = false) {
  const simp = String(simpText ?? '');
  const trad = String(tradText || (HANZI_RE.test(simp) ? toTraditional(simp) : simp));
  const span = createEl(doc, 'span', className);
  span.setAttribute('data-cn-simp', simp);
  if (trad !== simp) {
    span.setAttribute('data-cn-trad', trad);
  }
  const activeMode = getDisplayPrefs().scriptMode;
  if (preferTraditional && activeMode === 'simplified' && trad && trad !== simp) {
    span.innerHTML = formatHanziHtml(simp, trad, 'both');
  } else {
    span.innerHTML = formatHanziHtml(simp, trad, activeMode);
  }
  return span;
}

function getNotebookTitle(notebookId, customNotebooks = []) {
  if (notebookId === MY_NOTEBOOK_ID) return DEFAULT_NOTEBOOK_LABEL;
  if (isCustomNotebookId(notebookId)) {
    const cid = extractCustomNotebookId(notebookId);
    const found = customNotebooks.find((nb) => nb.id === cid);
    return found ? found.name : 'Sổ tay riêng';
  }
  if (notebookId.startsWith('TOCFL ')) {
    const desc = TOCFL_BAND_DESCRIPTIONS[notebookId];
    return desc ? `${notebookId} · ${desc}` : notebookId;
  }
  if (notebookId === 'HSK 7-9') return 'HSK 7–9 · Cao cấp chuyên sâu';
  return `${notebookId} · Chuẩn HSK 3.0`;
}

export function buildNotebookSearchBlob(item) {
  if (!item || typeof item !== 'object') return '';
  const w = String(item.w || item.hanzi || '').trim().toLowerCase();
  const tr = String(item.tr || item.traditional || '').trim().toLowerCase();
  const py = String(item.py || item.pinyin || '').trim().toLowerCase();
  const pyPlain = String(item.pinyin_plain || (py ? stripPinyinTones(py) : '')).trim().toLowerCase();
  const viRaw = item.vi ?? item.meaning_vi ?? '';
  const hvRaw = item.hv ?? item.sino_vi ?? '';
  const noteRaw = item.note ?? '';
  const vi = viRaw ? normalizeVi(viRaw) : '';
  const hv = hvRaw ? normalizeVi(hvRaw) : '';
  const note = noteRaw ? normalizeVi(noteRaw) : '';
  return `${w} ${tr} ${py} ${pyPlain} ${vi} ${hv} ${note}`.trim();
}

export function filterNotebookItems(items, query, savedMap = null) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const rawQ = String(query || '').trim();
  if (!rawQ) return items;

  const rawParts = rawQ.split(/\s+/);
  const tokensA = [];
  const tokensB = [];
  for (let i = 0; i < rawParts.length; i += 1) {
    const part = rawParts[i];
    if (!part) continue;
    const viTok = normalizeVi(part);
    const pyTok = stripPinyinTones(part);
    const hasUmlaut = /[üǖǘǚǜ]/i.test(part);
    const a = hasUmlaut ? (pyTok || viTok || part.toLowerCase()) : (viTok || part.toLowerCase());
    const b = hasUmlaut
      ? (part.toLowerCase() !== a ? part.toLowerCase() : '')
      : (pyTok && pyTok !== a ? pyTok : '');
    tokensA.push(a);
    tokensB.push(b);
  }
  const tokenCount = tokensA.length;
  if (tokenCount === 0) return items;

  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    let blob = item._searchBlob;
    if (blob === undefined) {
      blob = buildNotebookSearchBlob(item);
      item._searchBlob = blob;
    }
    const saved = savedMap ? savedMap.get(item.hanzi_key) : null;
    let savedNoteNorm = '';
    if (saved && saved.note) {
      savedNoteNorm = saved._noteNorm;
      if (savedNoteNorm === undefined) {
        savedNoteNorm = normalizeVi(saved.note);
        saved._noteNorm = savedNoteNorm;
      }
    }

    let allMatch = true;
    for (let t = 0; t < tokenCount; t += 1) {
      const tokA = tokensA[t];
      const tokB = tokensB[t];
      const hit =
        blob.includes(tokA) ||
        (tokB && blob.includes(tokB)) ||
        (savedNoteNorm && (savedNoteNorm.includes(tokA) || (tokB && savedNoteNorm.includes(tokB))));
      if (!hit) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      out.push(item);
    }
  }
  return out;
}

/**
 * Mounts the HanCidian v7.0.0 Notebook Studio inside `mountEl`.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ getSavedVocab, openWordDetail, speakChinese, cancelSpeech, onNotebookAction, onSaveWordModal, onEditNote, onUnsaveWord, onAddWord, showToast, getDisplayPrefs, getSettings, onVocabChanged }`
 */
export function renderNotebookStudio(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;

  const prev = mountedNotebookMap.get(mountEl);
  if (prev && typeof prev.destroy === 'function') {
    prev.destroy();
  }

  let destroyed = false;
  let unsubPrefs = null;
  let unbindPeek = null;
  let filterDebounceTimer = null;
  let webImageAbortCtrl = null;
  let activeModalOverlay = null;

  // Autoplay state
  let autoplayActive = false;
  let autoplayToken = 0;
  let autoplayTimer = null;
  let activeSpeakingKey = '';
  let currentCardNodes = new Map();

  // Control refs for live preference sync
  let rootEl = null;
  let pyToggleBtnRef = null;
  let viToggleBtnRef = null;
  let sinoViToggleBtnRef = null;
  let autoplayBtnRef = null;

  const state = {
    activeNotebookId: normalizeNotebookId(hostAdapter?.initialNotebookId || MY_NOTEBOOK_ID),
    viewMode: loadSavedViewMode(hostAdapter?.initialViewMode || 'grid'),
    query: '',
    page: 1,
    savedList: [],
    savedMap: new Map(),
    customNotebooks: [],
  };

  function getSettingsSafe() {
    if (typeof hostAdapter?.getSettings === 'function') {
      return hostAdapter.getSettings() || loadSettings();
    }
    return loadSettings();
  }

  const gmailModalCtrl = createGmailSyncModalController({
    doc,
    getSettings: getSettingsSafe,
    showToast: (msg) => hostAdapter?.showToast?.(msg),
    onIdentityUpdated: () => {
      if (!destroyed) refresh();
    },
    onVocabChanged: () => {
      hostAdapter?.onVocabChanged?.();
      if (!destroyed) refresh();
    },
  });

  function openGmailModalUnified(opts = {}, onReady = null) {
    if (destroyed) return false;
    if (typeof hostAdapter?.openGmailSyncModal === 'function') {
      hostAdapter.openGmailSyncModal({
        ...opts,
        onConfirmed: () => {
          if (!destroyed) refresh();
          if (typeof onReady === 'function') onReady();
        },
      });
      return true;
    }
    if (typeof onReady === 'function') {
      return gmailModalCtrl.ensureEmailThen(onReady, { doc, ...opts });
    }
    gmailModalCtrl.open({ doc, ...opts });
    return true;
  }

  function promptGmailSyncIfNeeded(opts = {}) {
    if (destroyed) return false;
    if (hasConfirmedUserEmail() && !opts.force) return false;
    return openGmailModalUnified(opts, () => {});
  }

  function reloadSavedCache() {
    const rawList =
      typeof hostAdapter?.getSavedVocab === 'function'
        ? hostAdapter.getSavedVocab() || []
        : loadLocalVocab();
    const list = [];
    const map = new Map();
    for (let i = 0; i < rawList.length; i += 1) {
      const norm = normalizePersonalEntry(rawList[i]);
      if (!norm) continue;
      if (map.has(norm.hanzi_key)) continue;
      map.set(norm.hanzi_key, norm);
      list.push(norm);
    }
    state.savedList = list;
    state.savedMap = map;
    state.customNotebooks = loadCustomNotebooks();

    // If active custom notebook was deleted externally, fall back cleanly to MY_NOTEBOOK_ID
    if (isCustomNotebookId(state.activeNotebookId)) {
      const cid = extractCustomNotebookId(state.activeNotebookId);
      if (!state.customNotebooks.some((nb) => nb.id === cid)) {
        state.activeNotebookId = MY_NOTEBOOK_ID;
      }
    }
  }

  function isPersonalScope(notebookId = state.activeNotebookId) {
    return notebookId === MY_NOTEBOOK_ID || isCustomNotebookId(notebookId);
  }

  function getActiveNotebookWords() {
    if (state.activeNotebookId === MY_NOTEBOOK_ID) {
      return state.savedList;
    }
    if (isCustomNotebookId(state.activeNotebookId)) {
      const customId = extractCustomNotebookId(state.activeNotebookId);
      return state.savedList.filter((w) => wordBelongsToCustomNotebook(w, customId));
    }
    return getLevelNotebookWords(state.activeNotebookId);
  }

  function getEffectiveItem(item) {
    if (isPersonalScope(state.activeNotebookId)) {
      return { ...item, isSaved: true };
    }
    const saved = state.savedMap.get(item.hanzi_key);
    if (!saved) {
      return { ...item, isSaved: false };
    }
    return {
      ...item,
      note: saved.note || item.note || '',
      isSaved: true,
      savedEntry: saved,
    };
  }

  function getFilteredWords() {
    const base = getActiveNotebookWords();
    const isPersonal = isPersonalScope(state.activeNotebookId);
    return filterNotebookItems(base, state.query, isPersonal ? null : state.savedMap);
  }

  function cancelPendingWebImages() {
    if (webImageAbortCtrl) {
      try {
        webImageAbortCtrl.abort();
      } catch {
        // ignore
      }
      webImageAbortCtrl = null;
    }
  }

  function clearSpeakingHighlights() {
    activeSpeakingKey = '';
    for (const node of currentCardNodes.values()) {
      node.classList?.remove('is-speaking');
    }
  }

  function stopAutoplay() {
    autoplayToken += 1;
    autoplayActive = false;
    if (autoplayTimer !== null) {
      clearTimeout(autoplayTimer);
      autoplayTimer = null;
    }
    try {
      if (typeof hostAdapter?.cancelSpeech === 'function') {
        hostAdapter.cancelSpeech();
      } else {
        cancelEngineSpeech();
      }
    } catch {
      // ignore
    }
    clearSpeakingHighlights();
    syncAutoplayButton();
  }

  function syncAutoplayButton() {
    if (!autoplayBtnRef) return;
    autoplayBtnRef.classList.toggle('active', autoplayActive);
    autoplayBtnRef.setAttribute('aria-pressed', autoplayActive ? 'true' : 'false');
    autoplayBtnRef.textContent = autoplayActive ? '⏹ Dừng phát' : '▶ Phát tự động';
  }

  function waitCancelable(ms, token) {
    return new Promise((resolve) => {
      autoplayTimer = setTimeout(() => {
        autoplayTimer = null;
        resolve(token === autoplayToken && !destroyed);
      }, ms);
    });
  }

  async function speakOneForAutoplay(wordText, token) {
    if (token !== autoplayToken || destroyed) return false;
    try {
      if (typeof hostAdapter?.speakChinese === 'function') {
        const res = hostAdapter.speakChinese(wordText);
        const waitable = res?.promise && typeof res.promise.then === 'function'
          ? res.promise
          : (res && typeof res.then === 'function' ? res : null);
        if (waitable) {
          await waitable;
          if (token !== autoplayToken || destroyed) return false;
          return waitCancelable(450, token);
        }
      }
    } catch {
      // continue cleanly
    }

    const approxMs = Math.max(1200, Math.min(2600, 900 + String(wordText || '').length * 280));
    return waitCancelable(approxMs, token);
  }

  async function startAutoplay(pageItems) {
    if (!Array.isArray(pageItems) || pageItems.length === 0) {
      hostAdapter?.showToast?.('Không có từ nào trên trang này để phát tự động.');
      return;
    }
    stopAutoplay();
    autoplayActive = true;
    const myToken = autoplayToken;
    syncAutoplayButton();

    for (let i = 0; i < pageItems.length; i += 1) {
      if (myToken !== autoplayToken || destroyed) break;
      const item = pageItems[i];
      clearSpeakingHighlights();
      activeSpeakingKey = item.hanzi_key;
      const cardNode = currentCardNodes.get(item.hanzi_key);
      if (cardNode) {
        cardNode.classList.add('is-speaking');
        if (typeof cardNode.scrollIntoView === 'function') {
          try {
            cardNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          } catch {
            // ignore in non-browser DOMs
          }
        }
      }

      const keepGoing = await speakOneForAutoplay(item.w, myToken);
      if (!keepGoing) break;
    }

    if (myToken === autoplayToken && !destroyed) {
      autoplayActive = false;
      clearSpeakingHighlights();
      syncAutoplayButton();
    }
  }

  function syncPrefsButtons(prefs) {
    const activePrefs = prefs || readCurrentPrefs(hostAdapter);
    const hidePy = Boolean(activePrefs.hidePinyin);
    const hideVi = Boolean(activePrefs.hideVietnamese);
    const hideSinoVi = Boolean(activePrefs.hideSinoVi);

    if (pyToggleBtnRef) {
      pyToggleBtnRef.classList.toggle('active', hidePy);
      pyToggleBtnRef.setAttribute('aria-pressed', hidePy ? 'true' : 'false');
      pyToggleBtnRef.textContent = hidePy ? '👁 Hiện Pinyin' : '👁 Ẩn Pinyin';
    }
    if (viToggleBtnRef) {
      viToggleBtnRef.classList.toggle('active', hideVi);
      viToggleBtnRef.setAttribute('aria-pressed', hideVi ? 'true' : 'false');
      viToggleBtnRef.textContent = hideVi ? '👁 Hiện Tiếng Việt' : '👁 Ẩn Tiếng Việt';
    }
    if (sinoViToggleBtnRef) {
      sinoViToggleBtnRef.classList.toggle('active', hideSinoVi);
      sinoViToggleBtnRef.setAttribute('aria-pressed', hideSinoVi ? 'true' : 'false');
      sinoViToggleBtnRef.textContent = hideSinoVi ? '👁 Hiện Hán Việt' : '👁 Ẩn Hán Việt';
    }
    if (rootEl && activePrefs.scriptMode) {
      refreshScriptNodesInDom(rootEl, (s) => toTraditional(s), activePrefs.scriptMode);
    }
  }

  unsubPrefs = subscribeDisplayPrefs((prefs) => {
    syncPrefsButtons(prefs);
  });

  function closeInlineModal() {
    if (activeModalOverlay && activeModalOverlay.parentNode) {
      activeModalOverlay.parentNode.removeChild(activeModalOverlay);
    }
    activeModalOverlay = null;
  }

  function onDocKeyDown(ev) {
    if (ev?.key === 'Escape' && activeModalOverlay) {
      closeInlineModal();
    }
  }
  doc.addEventListener?.('keydown', onDocKeyDown);

  /**
   * Built-in fallback Save / Edit Note modal when `hostAdapter.onSaveWordModal` / `onEditNote` is not provided.
   */
  function openBuiltInNoteModal(item, mode = 'edit') {
    closeInlineModal();
    const isSaveNew = mode === 'save';

    const overlay = createEl(doc, 'div', 'nb-note-modal-overlay topic-detail-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) closeInlineModal();
    });

    const box = createEl(doc, 'div', 'nb-note-modal card');
    box.style.maxWidth = '460px';
    box.style.width = '92%';
    box.style.padding = '18px';

    const head = createEl(doc, 'div', 'hsk-exam-card-top');
    head.appendChild(
      createEl(
        doc,
        'h3',
        '',
        isSaveNew ? `🔖 Lưu từ “${item.w}” vào Sổ tay` : `📝 Ghi chú cá nhân cho “${item.w}”`,
      ),
    );
    const xBtn = createEl(doc, 'button', 'btn btn-surface-sm', '✕');
    xBtn.type = 'button';
    xBtn.addEventListener('click', closeInlineModal);
    head.appendChild(xBtn);
    box.appendChild(head);

    const preview = createEl(doc, 'div', 'muted-sm');
    preview.style.margin = '6px 0 10px 0';
    preview.textContent = `${item.w}${item.py ? ` (${item.py})` : ''}${item.vi ? ` — ${cleanShortVi(item.vi)}` : ''}`;
    box.appendChild(preview);

    const textarea = doc.createElement('textarea');
    textarea.className = 'hsk-writing-area nb-note-textarea';
    textarea.rows = 3;
    textarea.placeholder = 'Nhập ghi chú mẹo nhớ, ngữ cảnh hoặc ví dụ riêng của bạn...';
    textarea.value = item.note || '';
    textarea.style.width = '100%';
    box.appendChild(textarea);

    // Optional custom notebook selector if user has custom notebooks
    let nbSelect = null;
    if (state.customNotebooks.length > 0 && isSaveNew) {
      const nbLabel = createEl(doc, 'label', 'muted-sm', 'Lưu kèm vào sổ tay:');
      nbLabel.style.display = 'block';
      nbLabel.style.marginTop = '10px';
      nbLabel.style.marginBottom = '4px';
      box.appendChild(nbLabel);

      nbSelect = doc.createElement('select');
      nbSelect.className = 'hsk-writing-area';
      nbSelect.style.width = '100%';
      nbSelect.style.minHeight = '38px';
      const defaultOpt = doc.createElement('option');
      defaultOpt.value = DEFAULT_NOTEBOOK;
      defaultOpt.textContent = `⭐ ${DEFAULT_NOTEBOOK_LABEL}`;
      nbSelect.appendChild(defaultOpt);
      for (const nb of state.customNotebooks) {
        const opt = doc.createElement('option');
        opt.value = nb.id;
        opt.textContent = `📒 ${nb.name}`;
        nbSelect.appendChild(opt);
      }
      box.appendChild(nbSelect);
    }

    const actions = createEl(doc, 'div', 'btn-row-tight');
    actions.style.marginTop = '12px';
    actions.style.justifyContent = 'flex-end';

    const cancelBtn = createEl(doc, 'button', 'btn btn-surface-sm', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeInlineModal);

    const saveBtn = createEl(doc, 'button', 'btn btn-coral-sm', isSaveNew ? '🔖 Lưu vào sổ tay' : '💾 Lưu ghi chú');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      const noteVal = textarea.value.trim();
      const settings = getSettingsSafe();
      const chosenNb = nbSelect ? nbSelect.value : DEFAULT_NOTEBOOK;
      const notebooks = chosenNb && chosenNb !== DEFAULT_NOTEBOOK
        ? [DEFAULT_NOTEBOOK, chosenNb]
        : [DEFAULT_NOTEBOOK];
      try {
        if (isSaveNew || !state.savedMap.has(item.hanzi_key)) {
          await upsertWordsEverywhere(
            [
              {
                hanzi: item.w,
                traditional: item.tr,
                pinyin: item.py,
                sino_vi: item.hv,
                meaning_vi: item.vi,
                hsk: item.hsk,
                note: noteVal,
                notebook: chosenNb || DEFAULT_NOTEBOOK,
                notebooks,
              },
            ],
            { ...settings, allowEmptyNoteUpdate: true },
            'notebook_studio_save',
          );
          hostAdapter?.showToast?.(`Đã lưu “${item.w}” vào Sổ tay.`);
        } else {
          await updateWordNoteEverywhere(item.w, noteVal, settings);
          hostAdapter?.showToast?.(`Đã cập nhật ghi chú cho “${item.w}”.`);
        }
        closeInlineModal();
        hostAdapter?.onVocabChanged?.();
        refresh();
      } catch {
        hostAdapter?.showToast?.('Không thể lưu lúc này, vui lòng thử lại.');
        saveBtn.disabled = false;
      }
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(saveBtn);
    box.appendChild(actions);
    overlay.appendChild(box);
    (doc.body || mountEl).appendChild(overlay);
    activeModalOverlay = overlay;
    textarea.focus?.();
  }

  function openBuiltInQuickAddModal() {
    closeInlineModal();
    const activeCustomId = extractCustomNotebookId(state.activeNotebookId);
    const activeTitle = getNotebookTitle(state.activeNotebookId, state.customNotebooks);

    const overlay = createEl(doc, 'div', 'nb-note-modal-overlay topic-detail-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) closeInlineModal();
    });

    const box = createEl(doc, 'div', 'nb-note-modal card');
    box.style.maxWidth = '460px';
    box.style.width = '92%';
    box.style.padding = '18px';

    const head = createEl(doc, 'div', 'hsk-exam-card-top');
    head.appendChild(createEl(doc, 'h3', '', `+ Thêm từ mới vào ${activeTitle}`));
    const xBtn = createEl(doc, 'button', 'btn btn-surface-sm', '✕');
    xBtn.type = 'button';
    xBtn.addEventListener('click', closeInlineModal);
    head.appendChild(xBtn);
    box.appendChild(head);

    const makeInput = (placeholder, isArea = false) => {
      const inp = doc.createElement(isArea ? 'textarea' : 'input');
      if (!isArea) inp.type = 'text';
      else inp.rows = 2;
      inp.className = 'hsk-writing-area';
      inp.placeholder = placeholder;
      inp.style.width = '100%';
      inp.style.minHeight = isArea ? '64px' : '40px';
      inp.style.marginTop = '8px';
      inp.style.padding = '8px 10px';
      return inp;
    };

    const inHanzi = makeInput('Chữ Hán (vd: 柔软剂)');
    const inPy = makeInput('Pinyin (tự điền nếu có trong từ điển)');
    const inVi = makeInput('Nghĩa tiếng Việt (tự điền nếu có trong từ điển)');
    const inNote = makeInput('Ghi chú cá nhân (tùy chọn)', true);

    inHanzi.addEventListener('blur', () => {
      const hit = getIndexEntrySync(inHanzi.value.trim());
      if (hit) {
        if (!inPy.value.trim() && hit.py) inPy.value = hit.py;
        if (!inVi.value.trim() && hit.vi) inVi.value = hit.vi;
      }
    });

    box.appendChild(inHanzi);
    box.appendChild(inPy);
    box.appendChild(inVi);
    box.appendChild(inNote);

    const actions = createEl(doc, 'div', 'btn-row-tight');
    actions.style.marginTop = '12px';
    actions.style.justifyContent = 'flex-end';

    const cancelBtn = createEl(doc, 'button', 'btn btn-surface-sm', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeInlineModal);

    const addBtn = createEl(doc, 'button', 'btn btn-coral-sm', '💾 Lưu từ mới');
    addBtn.type = 'button';
    addBtn.addEventListener('click', async () => {
      const hanzi = inHanzi.value.trim();
      if (!hanzi || !HANZI_RE.test(hanzi)) {
        hostAdapter?.showToast?.('Vui lòng nhập chữ Hán hợp lệ.');
        return;
      }
      addBtn.disabled = true;
      const hit = getIndexEntrySync(hanzi);
      const targetNotebooks = activeCustomId
        ? [DEFAULT_NOTEBOOK, activeCustomId]
        : [DEFAULT_NOTEBOOK];
      await upsertWordsEverywhere(
        [
          {
            hanzi,
            traditional: hit?.tr || toTraditional(hanzi),
            pinyin: inPy.value.trim() || hit?.py || '',
            meaning_vi: inVi.value.trim() || hit?.vi || '',
            hsk: hit?.hsk || '',
            note: inNote.value.trim(),
            notebook: activeCustomId || DEFAULT_NOTEBOOK,
            notebooks: targetNotebooks,
          },
        ],
        { ...getSettingsSafe(), allowEmptyNoteUpdate: true },
        'notebook_studio_add',
      );
      closeInlineModal();
      hostAdapter?.showToast?.(`Đã thêm “${hanzi}” vào ${activeTitle}.`);
      hostAdapter?.onVocabChanged?.();
      refresh();
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(addBtn);
    box.appendChild(actions);
    overlay.appendChild(box);
    (doc.body || mountEl).appendChild(overlay);
    activeModalOverlay = overlay;
    inHanzi.focus?.();
  }

  function openConfirmDeleteNotebookModal(customNb) {
    if (!customNb) return;
    closeInlineModal();
    const overlay = createEl(doc, 'div', 'nb-note-modal-overlay topic-detail-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) closeInlineModal();
    });

    const box = createEl(doc, 'div', 'nb-note-modal card');
    box.style.maxWidth = '420px';
    box.style.width = '92%';
    box.style.padding = '18px';

    box.appendChild(createEl(doc, 'h3', '', `🗑️ Xóa sổ tay “${customNb.name}”?`));
    const desc = createEl(
      doc,
      'p',
      'muted-sm',
      'Thao tác này chỉ gỡ nhãn sổ tay này. Các từ đã lưu trong Sổ tay của tôi vẫn được giữ nguyên an toàn.',
    );
    desc.style.margin = '10px 0 14px 0';
    box.appendChild(desc);

    const actions = createEl(doc, 'div', 'btn-row-tight');
    actions.style.justifyContent = 'flex-end';
    const cancelBtn = createEl(doc, 'button', 'btn btn-surface-sm', 'Hủy');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', closeInlineModal);

    const delBtn = createEl(doc, 'button', 'btn btn-coral-sm', '🗑️ Xóa sổ tay');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => {
      deleteCustomNotebook(customNb.id);
      closeInlineModal();
      state.activeNotebookId = MY_NOTEBOOK_ID;
      state.page = 1;
      hostAdapter?.showToast?.(`Đã xóa sổ tay “${customNb.name}”.`);
      hostAdapter?.onVocabChanged?.();
      refresh();
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(delBtn);
    box.appendChild(actions);
    overlay.appendChild(box);
    (doc.body || mountEl).appendChild(overlay);
    activeModalOverlay = overlay;
  }

  function handleCreateNotebookClick() {
    const launchCreate = () => {
      openCreateNotebookModal(
        (createdNb) => {
          if (createdNb?.id) {
            state.activeNotebookId = `${CUSTOM_NOTEBOOK_PREFIX}${createdNb.id}`;
            state.page = 1;
            state.query = '';
          }
          hostAdapter?.onVocabChanged?.();
          refresh();
        },
        {
          doc,
          showToast: (msg) => hostAdapter?.showToast?.(msg),
        },
      );
    };

    if (!hasConfirmedUserEmail()) {
      openGmailModalUnified({}, () => launchCreate());
      return;
    }
    launchCreate();
  }

  async function handleSaveWord(item) {
    if (typeof hostAdapter?.onSaveWordModal === 'function') {
      hostAdapter.onSaveWordModal(item);
      return;
    }
    openBuiltInNoteModal(item, 'save');
  }

  async function handleEditNote(item) {
    if (typeof hostAdapter?.onEditNote === 'function') {
      hostAdapter.onEditNote(item);
      return;
    }
    if (typeof hostAdapter?.onSaveWordModal === 'function') {
      hostAdapter.onSaveWordModal(item);
      return;
    }
    openBuiltInNoteModal(item, item.isSaved ? 'edit' : 'save');
  }

  async function handleUnsaveWord(item) {
    const activeCustomId = extractCustomNotebookId(state.activeNotebookId);
    if (activeCustomId) {
      const res = await removeWordEverywhere(item.w, {
        ...getSettingsSafe(),
        notebookId: activeCustomId,
      });
      if (res?.removed) {
        const msg = res.removedFromNotebookOnly
          ? `Đã gỡ “${item.w}” khỏi sổ tay này (vẫn giữ trong Sổ tay của tôi).`
          : `Đã hủy lưu “${item.w}” khỏi Sổ tay.`;
        hostAdapter?.showToast?.(msg);
        hostAdapter?.onVocabChanged?.();
        refresh();
      }
      return;
    }

    if (typeof hostAdapter?.onUnsaveWord === 'function') {
      const res = hostAdapter.onUnsaveWord(item.w, item);
      if (res && typeof res.then === 'function') {
        await res;
      }
      refresh();
      return;
    }
    const res = await removeWordEverywhere(item.w, getSettingsSafe());
    if (res?.removed) {
      hostAdapter?.showToast?.(`Đã hủy lưu “${item.w}” khỏi Sổ tay của tôi.`);
      hostAdapter?.onVocabChanged?.();
      refresh();
    }
  }

  function handleAddWord() {
    if (isCustomNotebookId(state.activeNotebookId)) {
      openBuiltInQuickAddModal();
      return;
    }
    if (typeof hostAdapter?.onAddWord === 'function') {
      hostAdapter.onAddWord();
      return;
    }
    openBuiltInQuickAddModal();
  }

  function triggerQuickAction(actionId) {
    const filtered = getFilteredWords();
    const effectiveList = filtered.map(getEffectiveItem);
    if (effectiveList.length === 0) {
      hostAdapter?.showToast?.('Sổ tay hiện chưa có từ nào để ôn luyện.');
      return;
    }
    const title = getNotebookTitle(state.activeNotebookId, state.customNotebooks);
    if (typeof hostAdapter?.onNotebookAction === 'function') {
      hostAdapter.onNotebookAction(actionId, effectiveList, title, state.activeNotebookId);
    } else {
      hostAdapter?.showToast?.(`Đã chọn ${actionId} (${effectiveList.length} từ · ${title}).`);
    }
  }

  function resolveWorkerUrlForImages() {
    const settings = getSettingsSafe();
    return String(hostAdapter?.workerUrl || settings?.ttsProxyUrl || '').trim();
  }

  /**
   * Attaches the live Cloudflare R2 real-photo WebP vocabulary image (`buildR2VocabImageUrl`)
   * with Vietnamese gloss hint. Hides the thumbnail wrapper cleanly on 404/error/offline
   * (zero broken `<img>`, zero fake SVG cards).
   */
  function attachR2VocabImage(imgEl, thumbWrap, item, onMissing = null) {
    const workerUrl = resolveWorkerUrlForImages();
    const viHint = String(item?.vi || item?.meaning_vi || '').trim();
    const r2Url = buildR2VocabImageUrl(item.w, workerUrl, item.simplified || '', viHint);
    imgEl.alt = `${item.w}${viHint ? ` - ${cleanShortVi(viHint)}` : ''}`;
    imgEl.loading = 'lazy';
    imgEl.decoding = 'async';
    imgEl.referrerPolicy = 'no-referrer';

    const handleMissing = () => {
      imgEl.onerror = null;
      imgEl.classList.remove('nb-card-img-r2', 'nb-card-img-real');
      try {
        imgEl.removeAttribute('src');
      } catch {
        // ignore
      }
      if (typeof onMissing === 'function') {
        onMissing();
      } else {
        thumbWrap?.classList?.add('hidden');
      }
    };

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (r2Url && !isOffline) {
      imgEl.onerror = handleMissing;
      imgEl.classList.add('nb-card-img-r2');
      imgEl.src = r2Url;
      return r2Url;
    }

    handleMissing();
    return '';
  }

  /**
   * Fallback real-photo lookup for Image-view cards when R2 returns 404.
   * If a verified real web photo exists, reveals `imgBox`; otherwise hides `imgBox` cleanly
   * (zero broken `<img>`, zero fake SVG cards).
   */
  function scheduleWebImageFallback(imgEl, imgBox, item, signal) {
    if (!imgEl || !item?.w) {
      imgBox?.classList?.add('hidden');
      return;
    }
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      imgBox?.classList?.add('hidden');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      imgBox?.classList?.add('hidden');
      return;
    }

    const hideBox = () => {
      imgEl.onerror = null;
      imgEl.classList.remove('nb-card-img-real', 'nb-card-img-r2');
      try {
        imgEl.removeAttribute('src');
      } catch {
        // ignore
      }
      imgBox?.classList?.add('hidden');
    };

    fetchWebImagesForWord(
      { w: item.w, tr: item.tr, py: item.py, vi: item.vi, hsk: item.hsk },
      { signal, maxImages: 1, workerUrl: resolveWorkerUrlForImages() },
    )
      .then((res) => {
        if (destroyed || signal?.aborted) return;
        const first = Array.isArray(res?.images) ? res.images[0] : null;
        const primaryUrl = first?.thumb_url || first?.proxy_url || first?.url || '';
        const proxyUrl = first?.proxy_url && first.proxy_url !== primaryUrl ? first.proxy_url : '';
        if (!primaryUrl || !isAllowedWebImageUrl(primaryUrl)) {
          hideBox();
          return;
        }

        imgEl.referrerPolicy = 'no-referrer';
        let triedProxy = primaryUrl === proxyUrl;
        imgEl.onerror = () => {
          if (!triedProxy && proxyUrl && isAllowedWebImageUrl(proxyUrl)) {
            triedProxy = true;
            imgEl.src = proxyUrl;
            return;
          }
          hideBox();
        };
        imgBox?.classList?.remove('hidden');
        imgEl.src = primaryUrl;
        imgEl.classList.add('nb-card-img-real');
      })
      .catch(() => {
        hideBox();
      });
  }

  // ===========================================================================
  // CARD RENDERERS (3 VIEW MODES: IMAGE / GRID / LIST — REAL R2 WEBP PHOTOS)
  // ===========================================================================
  function buildImageCard(item, seqNum, signal) {
    const card = createEl(doc, 'article', 'nb-card nb-card-image');
    card.dataset.word = item.w;
    if (activeSpeakingKey === item.hanzi_key) card.classList.add('is-speaking');

    const imgBox = createEl(doc, 'div', 'nb-card-img-box');
    const img = doc.createElement('img');
    img.className = 'nb-card-img';
    attachR2VocabImage(img, imgBox, item, () => {
      scheduleWebImageFallback(img, imgBox, item, signal);
    });
    imgBox.appendChild(img);

    if (item.levelBadge) {
      imgBox.appendChild(createEl(doc, 'span', 'nb-card-badge hc-ex-badge', item.levelBadge));
    }

    imgBox.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    card.appendChild(imgBox);

    const body = createEl(doc, 'div', 'nb-card-image-body');
    const titleRow = createEl(doc, 'div', 'nb-card-title-row');

    const wordBtn = createEl(doc, 'button', 'nb-card-hanzi-btn');
    wordBtn.type = 'button';
    wordBtn.appendChild(createEl(doc, 'span', 'nb-card-num', `${seqNum}. `));
    wordBtn.appendChild(createCnSpan(doc, item.w, item.tr, 'nb-card-hanzi', item.isTocfl));
    wordBtn.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    titleRow.appendChild(wordBtn);

    const spkBtn = createEl(doc, 'button', 'ex-spk-btn', '🔊');
    spkBtn.type = 'button';
    spkBtn.title = `Nghe phát âm ${item.w}`;
    spkBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hostAdapter?.speakChinese?.(item.w);
    });
    titleRow.appendChild(spkBtn);
    body.appendChild(titleRow);

    if (item.py) {
      const pyLine = createEl(doc, 'div', 'nb-card-py');
      appendStructuredText(doc, pyLine, `{{py:${item.py}}}`);
      if (item.hv) {
        pyLine.appendChild(createEl(doc, 'span', 'nb-card-hv vp-sinovi muted-sm', ` [${item.hv}]`));
      }
      body.appendChild(pyLine);
    }

    if (item.note) {
      const noteEl = createEl(doc, 'button', 'nb-note-chip nb-note-chip-filled', `📝 ${truncateText(item.note, 42)}`);
      noteEl.type = 'button';
      noteEl.addEventListener('click', () => handleEditNote(item));
      body.appendChild(noteEl);
    } else if (item.vi) {
      body.appendChild(createEl(doc, 'div', 'nb-card-vi vp-vi', cleanShortVi(item.vi)));
    }

    card.appendChild(body);
    return card;
  }

  function buildGridCard(item, seqNum) {
    const isPersonal = isPersonalScope(state.activeNotebookId);
    const card = createEl(doc, 'article', 'nb-card nb-card-grid');
    card.dataset.word = item.w;
    if (activeSpeakingKey === item.hanzi_key) card.classList.add('is-speaking');

    // Real Cloudflare R2 WebP thumbnail at top of Grid card (hides cleanly on 404)
    const thumbWrap = createEl(doc, 'div', 'nb-grid-thumb-wrap');
    const thumbImg = doc.createElement('img');
    thumbImg.className = 'nb-grid-thumb';
    attachR2VocabImage(thumbImg, thumbWrap, item);
    thumbWrap.appendChild(thumbImg);
    thumbWrap.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    card.appendChild(thumbWrap);

    const topRow = createEl(doc, 'div', 'nb-card-top');
    const leftTop = createEl(doc, 'div', 'nb-card-title-row');
    leftTop.appendChild(createEl(doc, 'span', 'nb-card-num', `${seqNum}.`));

    const wordBtn = createEl(doc, 'button', 'nb-card-hanzi-btn');
    wordBtn.type = 'button';
    wordBtn.appendChild(createCnSpan(doc, item.w, item.tr, 'nb-card-hanzi', item.isTocfl));
    wordBtn.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    leftTop.appendChild(wordBtn);

    if (item.levelBadge) {
      leftTop.appendChild(createEl(doc, 'span', 'hc-ex-badge', item.levelBadge));
    }

    const spkBtn = createEl(doc, 'button', 'ex-spk-btn', '🔊');
    spkBtn.type = 'button';
    spkBtn.title = `Nghe phát âm ${item.w}`;
    spkBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      hostAdapter?.speakChinese?.(item.w);
    });

    topRow.appendChild(leftTop);
    topRow.appendChild(spkBtn);
    card.appendChild(topRow);

    if (item.py || item.hv) {
      const pyRow = createEl(doc, 'div', 'nb-card-py');
      if (item.py) appendStructuredText(doc, pyRow, `{{py:${item.py}}}`);
      if (item.hv) pyRow.appendChild(createEl(doc, 'span', 'nb-card-hv vp-sinovi muted-sm', ` [${item.hv}]`));
      card.appendChild(pyRow);
    }

    if (item.vi) {
      card.appendChild(createEl(doc, 'div', 'nb-card-vi vp-vi', cleanShortVi(item.vi)));
    }

    const foot = createEl(doc, 'div', 'nb-card-foot');
    const noteChip = createEl(
      doc,
      'button',
      `nb-note-chip${item.note ? ' nb-note-chip-filled' : ''}`,
      item.note ? `📝 ${truncateText(item.note, 28)}` : '📝 Ghi chú',
    );
    noteChip.type = 'button';
    noteChip.title = item.note ? `Sửa ghi chú: ${item.note}` : 'Thêm ghi chú cá nhân';
    noteChip.addEventListener('click', () => handleEditNote(item));
    foot.appendChild(noteChip);

    if (isPersonal) {
      const delBtn = createEl(doc, 'button', 'btn btn-surface-sm nb-unsave-btn', '🗑️');
      delBtn.type = 'button';
      delBtn.title = isCustomNotebookId(state.activeNotebookId)
        ? `Gỡ ${item.w} khỏi sổ tay này`
        : `Hủy lưu ${item.w}`;
      delBtn.setAttribute('aria-label', `Hủy lưu ${item.w}`);
      delBtn.addEventListener('click', () => handleUnsaveWord(item));
      foot.appendChild(delBtn);
    } else {
      const saveBtn = createEl(
        doc,
        'button',
        `btn btn-surface-sm nb-save-btn${item.isSaved ? ' is-saved' : ''}`,
        item.isSaved ? '✓ Đã lưu' : '🔖 Lưu',
      );
      saveBtn.type = 'button';
      saveBtn.title = item.isSaved ? 'Đã có trong Sổ tay — bấm để sửa ghi chú' : 'Lưu vào Sổ tay của tôi';
      saveBtn.addEventListener('click', () => (item.isSaved ? handleEditNote(item) : handleSaveWord(item)));
      foot.appendChild(saveBtn);
    }

    card.appendChild(foot);
    return card;
  }

  function buildListCard(item, seqNum) {
    const isPersonal = isPersonalScope(state.activeNotebookId);
    const card = createEl(doc, 'article', 'nb-card nb-card-list');
    card.dataset.word = item.w;
    if (activeSpeakingKey === item.hanzi_key) card.classList.add('is-speaking');

    // Compact real Cloudflare R2 WebP thumbnail (72px x 45px) on the left of List item (hides cleanly on 404)
    const thumbWrap = createEl(doc, 'div', 'nb-list-thumb-wrap');
    const thumbImg = doc.createElement('img');
    thumbImg.className = 'nb-list-thumb';
    attachR2VocabImage(thumbImg, thumbWrap, item);
    thumbWrap.appendChild(thumbImg);
    thumbWrap.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    card.appendChild(thumbWrap);

    const mainCol = createEl(doc, 'div', 'nb-list-main');
    const headLine = createEl(doc, 'div', 'nb-list-head');
    headLine.appendChild(createEl(doc, 'span', 'nb-card-num', `${seqNum}.`));

    const wordBtn = createEl(doc, 'button', 'nb-card-hanzi-btn');
    wordBtn.type = 'button';
    wordBtn.appendChild(createCnSpan(doc, item.w, item.tr, 'nb-card-hanzi', item.isTocfl));
    wordBtn.addEventListener('click', () => hostAdapter?.openWordDetail?.(item.w));
    headLine.appendChild(wordBtn);

    if (item.tr && item.tr !== item.w) {
      headLine.appendChild(createEl(doc, 'span', 'nb-card-trad muted-sm', `繁 ${item.tr}`));
    }
    if (item.py) {
      appendStructuredText(doc, headLine, ` {{py:${item.py}}}`, { pinyinClass: 'nb-card-py-inline' });
    }
    if (item.hv) {
      headLine.appendChild(createEl(doc, 'span', 'nb-card-hv vp-sinovi muted-sm', `[${item.hv}]`));
    }
    if (item.levelBadge) {
      headLine.appendChild(createEl(doc, 'span', 'hc-ex-badge', item.levelBadge));
    }
    mainCol.appendChild(headLine);

    if (item.vi) {
      mainCol.appendChild(createEl(doc, 'div', 'nb-card-vi vp-vi', item.vi));
    }

    if (item.note) {
      const noteBox = createEl(doc, 'div', 'nb-note-box');
      noteBox.appendChild(createEl(doc, 'span', 'nb-note-box-label', '📝 Ghi chú: '));
      noteBox.appendChild(createEl(doc, 'span', '', item.note));
      mainCol.appendChild(noteBox);
    }

    const actionsCol = createEl(doc, 'div', 'nb-card-actions');

    const spkBtn = createEl(doc, 'button', 'ex-spk-btn', '🔊');
    spkBtn.type = 'button';
    spkBtn.title = `Nghe phát âm ${item.w}`;
    spkBtn.addEventListener('click', () => hostAdapter?.speakChinese?.(item.w));
    actionsCol.appendChild(spkBtn);

    const noteBtn = createEl(doc, 'button', 'btn btn-surface-sm nb-edit-note-btn', '✏️ Ghi chú');
    noteBtn.type = 'button';
    noteBtn.addEventListener('click', () => handleEditNote(item));
    actionsCol.appendChild(noteBtn);

    if (isPersonal) {
      const unsaveBtn = createEl(
        doc,
        'button',
        'btn btn-surface-sm nb-unsave-btn',
        isCustomNotebookId(state.activeNotebookId) ? '🗑️ Gỡ từ' : '🗑️ Hủy lưu',
      );
      unsaveBtn.type = 'button';
      unsaveBtn.addEventListener('click', () => handleUnsaveWord(item));
      actionsCol.appendChild(unsaveBtn);
    } else {
      const saveBtn = createEl(
        doc,
        'button',
        `btn btn-surface-sm nb-save-btn${item.isSaved ? ' is-saved' : ''}`,
        item.isSaved ? '✓ Đã lưu' : '🔖 Lưu',
      );
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', () => (item.isSaved ? handleEditNote(item) : handleSaveWord(item)));
      actionsCol.appendChild(saveBtn);
    }

    card.appendChild(mainCol);
    card.appendChild(actionsCol);
    return card;
  }

  // ===========================================================================
  // MAIN STUDIO RENDERER
  // ===========================================================================
  function renderAll() {
    if (destroyed) return;
    stopAutoplay();
    cancelPendingWebImages();

    if (typeof unbindPeek === 'function') {
      try {
        unbindPeek();
      } catch {
        // ignore
      }
      unbindPeek = null;
    }

    reloadSavedCache();
    mountEl.textContent = '';

    const root = createEl(doc, 'div', 'nb-studio');
    root.setAttribute('data-notebook-studio', '1');
    mountEl.appendChild(root);
    rootEl = root;
    unbindPeek = bindClickToPeek(root);

    // -------------------------------------------------------------------------
    // 1. Notebook Switcher (.nb-switcher) — Personal + Custom + "+ Tạo sổ tay" at TOP
    // -------------------------------------------------------------------------
    const switcher = createEl(doc, 'div', 'nb-switcher');
    switcher.setAttribute('role', 'tablist');
    switcher.setAttribute('aria-label', 'Chọn sổ tay từ vựng');

    const myGroup = createEl(doc, 'div', 'nb-switcher-group nb-switcher-personal');

    const myBtn = createEl(
      doc,
      'button',
      `nb-tab-btn nb-tab-my hc-hsk-pill${state.activeNotebookId === MY_NOTEBOOK_ID ? ' active' : ''}`,
      `⭐ ${DEFAULT_NOTEBOOK_LABEL} (${state.savedList.length})`,
    );
    myBtn.type = 'button';
    myBtn.dataset.notebookId = MY_NOTEBOOK_ID;
    myBtn.setAttribute('role', 'tab');
    myBtn.setAttribute('aria-selected', state.activeNotebookId === MY_NOTEBOOK_ID ? 'true' : 'false');
    myBtn.addEventListener('click', () => openNotebook(MY_NOTEBOOK_ID));
    myGroup.appendChild(myBtn);

    // Render all user-created custom notebooks right alongside Sổ tay của tôi
    for (const nb of state.customNotebooks) {
      const fullId = `${CUSTOM_NOTEBOOK_PREFIX}${nb.id}`;
      const active = state.activeNotebookId === fullId;
      const nbCount = state.savedList.filter((w) => wordBelongsToCustomNotebook(w, nb.id)).length;
      const cBtn = createEl(
        doc,
        'button',
        `nb-tab-btn nb-tab-custom hc-hsk-pill${active ? ' active' : ''}`,
        `📒 ${nb.name} (${nbCount})`,
      );
      cBtn.type = 'button';
      cBtn.dataset.notebookId = fullId;
      cBtn.setAttribute('role', 'tab');
      cBtn.setAttribute('aria-selected', active ? 'true' : 'false');
      cBtn.addEventListener('click', () => openNotebook(fullId));
      myGroup.appendChild(cBtn);
    }

    // Prominent "+ Tạo sổ tay" CTA right at the top (above HSK/TOCFL level notebooks)
    const createNbBtn = createEl(doc, 'button', 'btn btn-coral-sm nb-create-notebook-btn', '+ Tạo sổ tay');
    createNbBtn.type = 'button';
    createNbBtn.title = 'Tạo sổ tay từ vựng riêng theo chủ đề của bạn';
    createNbBtn.addEventListener('click', handleCreateNotebookClick);
    myGroup.appendChild(createNbBtn);

    switcher.appendChild(myGroup);

    const hskGroup = createEl(doc, 'div', 'nb-switcher-group');
    hskGroup.appendChild(createEl(doc, 'span', 'nb-switcher-label muted-sm', 'HSK 3.0:'));
    for (const id of HSK_NOTEBOOK_IDS) {
      const active = state.activeNotebookId === id;
      const btn = createEl(doc, 'button', `nb-tab-btn nb-tab-hsk hc-hsk-pill${active ? ' active' : ''}`, id);
      btn.type = 'button';
      btn.dataset.notebookId = id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.addEventListener('click', () => openNotebook(id));
      hskGroup.appendChild(btn);
    }
    switcher.appendChild(hskGroup);

    const tocflGroup = createEl(doc, 'div', 'nb-switcher-group');
    tocflGroup.appendChild(createEl(doc, 'span', 'nb-switcher-label muted-sm', 'TOCFL:'));
    for (const id of TOCFL_NOTEBOOK_IDS) {
      const active = state.activeNotebookId === id;
      const btn = createEl(doc, 'button', `nb-tab-btn nb-tab-tocfl hc-hsk-pill${active ? ' active' : ''}`, id);
      btn.type = 'button';
      btn.dataset.notebookId = id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.addEventListener('click', () => openNotebook(id));
      tocflGroup.appendChild(btn);
    }
    switcher.appendChild(tocflGroup);
    root.appendChild(switcher);

    // -------------------------------------------------------------------------
    // 2. Notebook Header (.nb-header) — Clean neutral cloud badge (0 internal storage jargon)
    // -------------------------------------------------------------------------
    const allWords = getActiveNotebookWords();
    const isPersonal = isPersonalScope(state.activeNotebookId);
    const activeCustomId = extractCustomNotebookId(state.activeNotebookId);
    const activeCustomNb = activeCustomId
      ? state.customNotebooks.find((nb) => nb.id === activeCustomId) || null
      : null;
    const savedEmail = getSavedUserEmail();
    const confirmedEmail = hasConfirmedUserEmail();

    const header = createEl(doc, 'div', 'nb-header card');
    const headerMain = createEl(doc, 'div', 'nb-header-main');

    const titleLine = createEl(doc, 'div', 'nb-title-row');
    const titlePrefix = activeCustomNb ? '📒 ' : (isPersonal ? '⭐ ' : '📚 ');
    titleLine.appendChild(
      createEl(
        doc,
        'h2',
        'nb-title',
        `${titlePrefix}${getNotebookTitle(state.activeNotebookId, state.customNotebooks)}`,
      ),
    );
    const countBadge = createEl(
      doc,
      'span',
      'nb-count-badge hc-ex-badge hc-ex-badge-gold',
      `${allWords.length.toLocaleString('vi-VN')} từ`,
    );
    titleLine.appendChild(countBadge);
    headerMain.appendChild(titleLine);

    const metaRow = createEl(doc, 'div', 'nb-header-meta');
    const cloudBadge = createEl(
      doc,
      'button',
      'nb-cloud-badge hc-ex-badge',
      confirmedEmail && savedEmail ? `☁️ ${savedEmail}` : '☁️ Đồng bộ đám mây',
    );
    cloudBadge.type = 'button';
    cloudBadge.style.cursor = 'pointer';
    cloudBadge.style.border = 'none';
    cloudBadge.title = confirmedEmail && savedEmail
      ? 'Tài khoản đồng bộ đám mây — bấm để xem mã đồng bộ hoặc đổi Gmail'
      : 'Nhập Gmail để đồng bộ sổ tay đám mây trên mọi thiết bị';
    cloudBadge.addEventListener('click', () => {
      openGmailModalUnified({ force: true });
    });
    metaRow.appendChild(cloudBadge);
    headerMain.appendChild(metaRow);
    header.appendChild(headerMain);

    const headerActions = createEl(doc, 'div', 'nb-header-actions hsk-timer-actions');

    const pyBtn = createEl(doc, 'button', 'hc-ex-pinyin-btn', '👁 Ẩn Pinyin');
    pyBtn.type = 'button';
    pyBtn.setAttribute('data-nb-pinyin-toggle', '1');
    pyBtn.setAttribute('aria-pressed', 'false');
    pyBtn.addEventListener('click', () => {
      const next = toggleHidePinyin();
      syncPrefsButtons(next);
    });
    pyToggleBtnRef = pyBtn;

    const viBtn = createEl(doc, 'button', 'hc-ex-vi-btn hc-ex-pinyin-btn', '👁 Ẩn Tiếng Việt');
    viBtn.type = 'button';
    viBtn.setAttribute('data-nb-vi-toggle', '1');
    viBtn.setAttribute('aria-pressed', 'false');
    viBtn.addEventListener('click', () => {
      const next = toggleHideVietnamese();
      syncPrefsButtons(next);
    });
    viToggleBtnRef = viBtn;

    const sinoViBtn = createEl(doc, 'button', 'hc-ex-sinovi-btn hc-ex-pinyin-btn', '👁 Ẩn Hán Việt');
    sinoViBtn.type = 'button';
    sinoViBtn.setAttribute('data-nb-sinovi-toggle', '1');
    sinoViBtn.setAttribute('aria-pressed', 'false');
    sinoViBtn.addEventListener('click', () => {
      const next = toggleHideSinoVi();
      syncPrefsButtons(next);
    });
    sinoViToggleBtnRef = sinoViBtn;

    headerActions.appendChild(pyBtn);
    headerActions.appendChild(viBtn);
    headerActions.appendChild(sinoViBtn);

    if (isPersonal) {
      const addBtn = createEl(doc, 'button', 'btn btn-coral-sm nb-add-word-btn', '+ Thêm từ');
      addBtn.type = 'button';
      addBtn.addEventListener('click', handleAddWord);
      headerActions.appendChild(addBtn);
    }

    if (activeCustomNb) {
      const delNbBtn = createEl(doc, 'button', 'btn btn-surface-sm nb-delete-notebook-btn', '🗑️ Xóa sổ');
      delNbBtn.type = 'button';
      delNbBtn.title = `Xóa sổ tay “${activeCustomNb.name}”`;
      delNbBtn.addEventListener('click', () => openConfirmDeleteNotebookModal(activeCustomNb));
      headerActions.appendChild(delNbBtn);
    }

    header.appendChild(headerActions);
    root.appendChild(header);

    syncPrefsButtons(readCurrentPrefs(hostAdapter));

    // -------------------------------------------------------------------------
    // 3. 4 Quick Practice Buttons (2×2 Grid `.nb-quick-grid`)
    // -------------------------------------------------------------------------
    const quickGrid = createEl(doc, 'div', 'nb-quick-grid');
    for (const act of QUICK_ACTIONS) {
      const btn = createEl(doc, 'button', 'nb-quick-btn');
      btn.type = 'button';
      btn.dataset.action = act.id;
      btn.appendChild(createEl(doc, 'span', 'nb-quick-icon', act.icon));
      const textWrap = createEl(doc, 'span', 'nb-quick-text');
      textWrap.appendChild(createEl(doc, 'strong', 'nb-quick-label', act.label));
      textWrap.appendChild(createEl(doc, 'span', 'nb-quick-hint muted-sm', act.hint));
      btn.appendChild(textWrap);
      btn.addEventListener('click', () => triggerQuickAction(act.id));
      quickGrid.appendChild(btn);
    }
    root.appendChild(quickGrid);

    // -------------------------------------------------------------------------
    // 4. Filter Toolbar & 3 View Modes (`.nb-toolbar`, `.nb-view-switcher`)
    // -------------------------------------------------------------------------
    const toolbar = createEl(doc, 'div', 'nb-toolbar');

    const searchInput = doc.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'nb-search-input hsk-writing-area';
    searchInput.placeholder = '🔍 Lọc theo chữ Hán, Pinyin, nghĩa Việt hoặc ghi chú...';
    searchInput.value = state.query;
    searchInput.addEventListener('input', () => {
      const val = searchInput.value;
      if (filterDebounceTimer !== null) clearTimeout(filterDebounceTimer);
      filterDebounceTimer = setTimeout(() => {
        filterDebounceTimer = null;
        state.query = val;
        state.page = 1;
        renderItemsAndBottomBar();
      }, 100);
    });
    toolbar.appendChild(searchInput);

    const viewSwitcher = createEl(doc, 'div', 'nb-view-switcher');
    viewSwitcher.setAttribute('role', 'group');
    viewSwitcher.setAttribute('aria-label', 'Chế độ hiển thị sổ tay');
    const viewBtns = new Map();
    for (const vm of VIEW_MODES) {
      const vBtn = createEl(
        doc,
        'button',
        `nb-view-btn${state.viewMode === vm.id ? ' active' : ''}`,
        vm.label,
      );
      vBtn.type = 'button';
      vBtn.title = vm.title;
      vBtn.dataset.viewMode = vm.id;
      vBtn.setAttribute('aria-pressed', state.viewMode === vm.id ? 'true' : 'false');
      vBtn.addEventListener('click', () => {
        if (state.viewMode === vm.id) return;
        state.viewMode = vm.id;
        saveViewMode(vm.id);
        for (const [id, b] of viewBtns.entries()) {
          const on = id === state.viewMode;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        renderItemsAndBottomBar();
      });
      viewSwitcher.appendChild(vBtn);
      viewBtns.set(vm.id, vBtn);
    }
    toolbar.appendChild(viewSwitcher);
    root.appendChild(toolbar);

    const itemsWrap = createEl(doc, 'div', 'nb-items-wrap');
    const bottomBar = createEl(doc, 'div', 'nb-bottom-bar');
    root.appendChild(itemsWrap);
    root.appendChild(bottomBar);

    function renderItemsAndBottomBar() {
      if (destroyed) return;
      stopAutoplay();
      cancelPendingWebImages();

      const filtered = getFilteredWords();
      const totalItems = filtered.length;
      const totalBase = getActiveNotebookWords().length;
      if (state.query.trim()) {
        countBadge.textContent = `${totalItems.toLocaleString('vi-VN')} / ${totalBase.toLocaleString('vi-VN')} từ`;
      } else {
        countBadge.textContent = `${totalBase.toLocaleString('vi-VN')} từ`;
      }
      const totalPages = Math.max(1, Math.ceil(totalItems / NOTEBOOK_PAGE_SIZE));
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;

      const startIdx = (state.page - 1) * NOTEBOOK_PAGE_SIZE;
      const endIdx = Math.min(totalItems, startIdx + NOTEBOOK_PAGE_SIZE);
      const pageItems = filtered.slice(startIdx, endIdx).map(getEffectiveItem);

      itemsWrap.textContent = '';
      itemsWrap.className = `nb-items-wrap nb-view-${state.viewMode}`;
      currentCardNodes = new Map();

      if (pageItems.length === 0) {
        const empty = createEl(doc, 'div', 'nb-empty-state card');
        if (state.query.trim()) {
          empty.appendChild(createEl(doc, 'p', '', `Không tìm thấy từ nào khớp “${state.query.trim()}”.`));
          const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Xóa từ khóa lọc');
          clearBtn.type = 'button';
          clearBtn.addEventListener('click', () => {
            state.query = '';
            searchInput.value = '';
            state.page = 1;
            renderItemsAndBottomBar();
          });
          empty.appendChild(clearBtn);
        } else if (activeCustomNb) {
          empty.appendChild(createEl(doc, 'h3', '', `📒 Sổ tay “${activeCustomNb.name}” đang trống`));
          empty.appendChild(
            createEl(
              doc,
              'p',
              'muted-sm',
              'Bấm “+ Thêm từ” để thêm từ vựng mới trực tiếp vào sổ tay này.',
            ),
          );
          const addNow = createEl(doc, 'button', 'btn btn-coral-sm', '+ Thêm từ đầu tiên');
          addNow.type = 'button';
          addNow.addEventListener('click', handleAddWord);
          empty.appendChild(addNow);
        } else if (isPersonal) {
          empty.appendChild(createEl(doc, 'h3', '', '⭐ Sổ tay của tôi đang trống'));
          empty.appendChild(
            createEl(
              doc,
              'p',
              'muted-sm',
              'Bấm “+ Thêm từ”, “+ Tạo sổ tay” hoặc mở bất kỳ sổ HSK 1..7-9 / TOCFL 1..6 bên trên và bấm “🔖 Lưu” để gom từ cần nhớ kèm ghi chú cá nhân.',
            ),
          );
          const addNow = createEl(doc, 'button', 'btn btn-coral-sm', '+ Thêm từ đầu tiên');
          addNow.type = 'button';
          addNow.addEventListener('click', handleAddWord);
          empty.appendChild(addNow);
        } else {
          empty.appendChild(
            createEl(
              doc,
              'p',
              'muted-sm',
              `Đang nạp dữ liệu cấp độ ${state.activeNotebookId} — vui lòng đợi giây lát hoặc bấm làm mới.`,
            ),
          );
        }
        itemsWrap.appendChild(empty);
      } else {
        if (state.viewMode === 'image' && typeof AbortController !== 'undefined') {
          webImageAbortCtrl = new AbortController();
        }
        const signal = webImageAbortCtrl?.signal;

        const frag = typeof doc.createDocumentFragment === 'function' ? doc.createDocumentFragment() : itemsWrap;
        for (let i = 0; i < pageItems.length; i += 1) {
          const item = pageItems[i];
          const seqNum = startIdx + i + 1;
          let card;
          if (state.viewMode === 'image') {
            card = buildImageCard(item, seqNum, signal);
          } else if (state.viewMode === 'list') {
            card = buildListCard(item, seqNum);
          } else {
            card = buildGridCard(item, seqNum);
          }
          currentCardNodes.set(item.hanzi_key, card);
          frag.appendChild(card);
        }
        if (frag !== itemsWrap) {
          itemsWrap.appendChild(frag);
        }
      }

      // -----------------------------------------------------------------------
      // 5. Bottom Bar: Autoplay + Pagination (.nb-bottom-bar)
      // -----------------------------------------------------------------------
      bottomBar.textContent = '';

      const autoBtn = createEl(doc, 'button', 'btn btn-coral-sm nb-autoplay-btn', '▶ Phát tự động');
      autoBtn.type = 'button';
      autoBtn.setAttribute('aria-pressed', 'false');
      autoBtn.disabled = pageItems.length === 0;
      autoBtn.addEventListener('click', () => {
        if (autoplayActive) {
          stopAutoplay();
        } else {
          startAutoplay(pageItems);
        }
      });
      autoplayBtnRef = autoBtn;
      syncAutoplayButton();
      bottomBar.appendChild(autoBtn);

      const pager = createEl(doc, 'div', 'nb-pagination');
      const prevBtn = createEl(doc, 'button', 'nb-page-btn hsk-page-btn', '‹');
      prevBtn.type = 'button';
      prevBtn.setAttribute('aria-label', 'Trang trước');
      prevBtn.disabled = state.page <= 1;
      prevBtn.addEventListener('click', () => {
        if (state.page > 1) {
          state.page -= 1;
          renderItemsAndBottomBar();
        }
      });

      const pageInfo = createEl(doc, 'span', 'nb-page-info', `${state.page} / ${totalPages}`);
      pageInfo.title = `Hiển thị ${totalItems > 0 ? `${startIdx + 1}–${endIdx}` : '0'} trên tổng ${totalItems.toLocaleString('vi-VN')} từ`;

      const nextBtn = createEl(doc, 'button', 'nb-page-btn hsk-page-btn', '›');
      nextBtn.type = 'button';
      nextBtn.setAttribute('aria-label', 'Trang sau');
      nextBtn.disabled = state.page >= totalPages;
      nextBtn.addEventListener('click', () => {
        if (state.page < totalPages) {
          state.page += 1;
          renderItemsAndBottomBar();
        }
      });

      pager.appendChild(prevBtn);
      pager.appendChild(pageInfo);
      pager.appendChild(nextBtn);
      bottomBar.appendChild(pager);
    }

    renderItemsAndBottomBar();
  }

  function openNotebook(notebookId) {
    const nextId = normalizeNotebookId(notebookId);
    state.activeNotebookId = nextId;
    state.page = 1;
    state.query = '';
    renderAll();
  }

  function refresh() {
    renderAll();
  }

  function getActiveNotebookId() {
    return state.activeNotebookId;
  }

  function setViewMode(mode) {
    if (mode !== 'image' && mode !== 'grid' && mode !== 'list') return;
    state.viewMode = mode;
    saveViewMode(mode);
    renderAll();
  }

  function destroy() {
    destroyed = true;
    stopAutoplay();
    cancelPendingWebImages();
    closeInlineModal();
    gmailModalCtrl.destroy();
    if (filterDebounceTimer !== null) {
      clearTimeout(filterDebounceTimer);
      filterDebounceTimer = null;
    }
    doc.removeEventListener?.('keydown', onDocKeyDown);
    if (typeof unbindPeek === 'function') {
      try {
        unbindPeek();
      } catch {
        // ignore
      }
      unbindPeek = null;
    }
    if (typeof unsubPrefs === 'function') {
      try {
        unsubPrefs();
      } catch {
        // ignore
      }
      unsubPrefs = null;
    }
    if (mountedNotebookMap.get(mountEl) === controller) {
      mountedNotebookMap.delete(mountEl);
    }
  }

  const controller = {
    openNotebook,
    refresh,
    getActiveNotebookId,
    setViewMode,
    promptGmailSyncIfNeeded,
    destroy,
  };

  mountedNotebookMap.set(mountEl, controller);
  renderAll();
  return controller;
}
