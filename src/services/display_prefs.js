/**
 * Tier 1 (0-Token) — Global Display Preferences & In-Place Script/Peek Controller
 * Manages: { hidePinyin: false, hideVietnamese: false, scriptMode: 'simplified' }
 * Persists in localStorage (`alibaba_display_prefs_v3`) with safe memory fallback for Node.js.
 *
 * Key Invariants:
 *  - `applyDisplayPrefsToDocument` sets `vp-hide-pinyin`, `vp-hide-vi`, `vp-script-trad`,
 *    `vp-script-both` classes (and data-attributes) while respecting `.vp-no-hide`.
 *  - `refreshScriptNodesInDom` updates `[data-cn-simp]` nodes IN PLACE without re-rendering
 *    parent containers, preserving 100% of active exercise selections & progress.
 *  - `bindClickToPeek` attaches a single delegated click listener so tapping blurred
 *    `.vp-pinyin` / `.vp-vi` elements toggles `.vp-peeked` immediately.
 */

import {
  DEFAULT_DISPLAY_PREFS,
  SCRIPT_MODES,
  V3_STORAGE_KEYS,
  normalizeScriptMode,
} from '../core/v3_contracts.js';

const STORAGE_KEY = V3_STORAGE_KEYS.DISPLAY_PREFS;

let memoryStore = { ...DEFAULT_DISPLAY_PREFS };
let cachedPrefs = null;
const listeners = new Set();
const boundPeekRoots = new WeakMap();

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

function sanitizePrefs(raw, base = DEFAULT_DISPLAY_PREFS) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    hidePinyin: typeof src.hidePinyin === 'boolean' ? src.hidePinyin : Boolean(base.hidePinyin),
    hideVietnamese:
      typeof src.hideVietnamese === 'boolean' ? src.hideVietnamese : Boolean(base.hideVietnamese),
    scriptMode:
      src.scriptMode !== undefined
        ? normalizeScriptMode(src.scriptMode, base.scriptMode || SCRIPT_MODES.SIMPLIFIED)
        : normalizeScriptMode(base.scriptMode, SCRIPT_MODES.SIMPLIFIED),
  };
}

function persistPrefs(prefs) {
  memoryStore = { ...prefs };
  const ls = getLocalStorageSafe();
  if (!ls) return;
  try {
    ls.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // QuotaExceededError or private mode — keep memoryStore intact
  }
}

function notifyListeners(prefs) {
  const snapshot = { ...prefs };
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // Isolate subscriber errors
    }
  }
}

/**
 * Loads display preferences from localStorage (or memory fallback in Node.js).
 */
export function loadDisplayPrefs() {
  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      const raw = ls.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        cachedPrefs = sanitizePrefs(parsed, DEFAULT_DISPLAY_PREFS);
        memoryStore = { ...cachedPrefs };
        return { ...cachedPrefs };
      }
    } catch {
      // Malformed JSON or storage error — fall back cleanly
    }
  }
  cachedPrefs = sanitizePrefs(memoryStore, DEFAULT_DISPLAY_PREFS);
  return { ...cachedPrefs };
}

/**
 * Returns current display preferences snapshot.
 */
export function getDisplayPrefs() {
  if (!cachedPrefs) return loadDisplayPrefs();
  return { ...cachedPrefs };
}

/**
 * Saves partial preference updates, persists, notifies subscribers, and updates document if available.
 */
export function saveDisplayPrefs(partial) {
  const current = getDisplayPrefs();
  const next = sanitizePrefs(partial, current);
  cachedPrefs = next;
  persistPrefs(next);
  if (typeof document !== 'undefined') {
    applyDisplayPrefsToDocument(document);
  }
  notifyListeners(next);
  return { ...next };
}

export function toggleHidePinyin() {
  const current = getDisplayPrefs();
  return saveDisplayPrefs({ hidePinyin: !current.hidePinyin });
}

export function toggleHideVietnamese() {
  const current = getDisplayPrefs();
  return saveDisplayPrefs({ hideVietnamese: !current.hideVietnamese });
}

export function setScriptMode(mode) {
  const normalized = normalizeScriptMode(mode, getDisplayPrefs().scriptMode);
  return saveDisplayPrefs({ scriptMode: normalized });
}

/**
 * Subscribes to preference changes. Returns an unsubscribe callback.
 */
export function subscribeDisplayPrefs(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function syncClassesOnElement(el, prefs) {
  if (!el || !el.classList) return;
  el.classList.toggle('vp-hide-pinyin', Boolean(prefs.hidePinyin));
  el.classList.toggle('vp-hide-vi', Boolean(prefs.hideVietnamese));
  el.classList.toggle('vp-script-trad', prefs.scriptMode === SCRIPT_MODES.TRADITIONAL);
  el.classList.toggle('vp-script-both', prefs.scriptMode === SCRIPT_MODES.BOTH);

  if (typeof el.setAttribute === 'function') {
    el.setAttribute('data-hide-pinyin', prefs.hidePinyin ? '1' : '0');
    el.setAttribute('data-hide-vi', prefs.hideVietnamese ? '1' : '0');
    el.setAttribute('data-script-mode', prefs.scriptMode);
  }
}

/**
 * Applies preference classes (`vp-hide-pinyin`, `vp-hide-vi`, `vp-script-trad`, `vp-script-both`)
 * to `document.body` and `document.documentElement` while respecting `.vp-no-hide`.
 */
export function applyDisplayPrefsToDocument(doc) {
  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  const prefs = getDisplayPrefs();
  if (!targetDoc) return prefs;

  if (targetDoc.documentElement) {
    syncClassesOnElement(targetDoc.documentElement, prefs);
  }
  if (targetDoc.body) {
    syncClassesOnElement(targetDoc.body, prefs);
  }

  // Clear stale peeked flags when hiding is turned off
  if (typeof targetDoc.querySelectorAll === 'function') {
    if (!prefs.hidePinyin) {
      for (const node of targetDoc.querySelectorAll('.vp-pinyin.vp-peeked')) {
        node.classList?.remove('vp-peeked');
        node.removeAttribute?.('data-vp-peeked');
      }
    }
    if (!prefs.hideVietnamese) {
      for (const node of targetDoc.querySelectorAll('.vp-vi.vp-peeked')) {
        node.classList?.remove('vp-peeked');
        node.removeAttribute?.('data-vp-peeked');
      }
    }
  }

  return prefs;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderWithHighlight(text, highlight, markClass) {
  const s = String(text ?? '');
  const h = String(highlight ?? '').trim();
  if (!h || !s.includes(h)) return escapeHtml(s);
  const parts = s.split(h);
  const escapedMark = `<mark class="${escapeHtml(markClass)}">${escapeHtml(h)}</mark>`;
  return parts.map(escapeHtml).join(escapedMark);
}

/**
 * Formats Hanzi HTML safely according to `scriptMode` ('simplified' | 'traditional' | 'both').
 * @param {string} simpText
 * @param {string} [tradText]
 * @param {string} [mode]
 * @param {object} [opts]
 * @returns {string}
 */
export function formatHanziHtml(simpText, tradText = '', mode = undefined, opts = {}) {
  const simp = String(simpText ?? '');
  const trad = String(tradText || simp);
  const activeMode = normalizeScriptMode(mode ?? getDisplayPrefs().scriptMode);
  const markClass = opts?.markClass || 'vp-cn-mark';
  const highlightSimp = opts?.highlight ? String(opts.highlight) : '';
  const highlightTrad = opts?.highlightTrad ? String(opts.highlightTrad) : highlightSimp;

  let innerHtml = '';
  if (activeMode === SCRIPT_MODES.TRADITIONAL) {
    innerHtml = renderWithHighlight(trad, highlightTrad, markClass);
  } else if (activeMode === SCRIPT_MODES.BOTH) {
    const simpRendered = renderWithHighlight(simp, highlightSimp, markClass);
    if (trad && (trad !== simp || opts?.alwaysShowBoth)) {
      const tradRendered = renderWithHighlight(trad, highlightTrad, markClass);
      innerHtml =
        `<span class="vp-hanzi-simp">${simpRendered}</span>` +
        `<span class="vp-hanzi-trad-sub"> (${tradRendered})</span>`;
    } else {
      innerHtml = simpRendered;
    }
  } else {
    innerHtml = renderWithHighlight(simp, highlightSimp, markClass);
  }

  if (opts?.wrap || opts?.tag) {
    const tag = String(opts.tag || 'span').replace(/[^a-zA-Z0-9-]/g, '') || 'span';
    const clsAttr = opts.className ? ` class="${escapeHtml(opts.className)}"` : '';
    const tradAttr = trad !== simp ? ` data-cn-trad="${escapeHtml(trad)}"` : '';
    const hlAttr = highlightSimp ? ` data-cn-highlight="${escapeHtml(highlightSimp)}"` : '';
    return `<${tag}${clsAttr} data-cn-simp="${escapeHtml(simp)}"${tradAttr}${hlAttr}>${innerHtml}</${tag}>`;
  }

  return innerHtml;
}

function isEditableFormControl(el) {
  const tag = String(el?.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return true;
  if (el?.isContentEditable || el?.getAttribute?.('contenteditable') === 'true') return true;
  return false;
}

/**
 * In-place DOM script switcher: scans all `[data-cn-simp]` elements under `rootEl`
 * and updates their rendered Hanzi WITHOUT re-rendering parent elements, preserving
 * 100% of active exercise answers, scores, and user input.
 * @param {Element|Document} rootEl
 * @param {(simp: string) => string} [convertFn]
 * @param {string} [mode]
 * @returns {number} number of updated elements
 */
export function refreshScriptNodesInDom(rootEl, convertFn = null, mode = undefined) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return 0;

  const activeMode = normalizeScriptMode(mode ?? getDisplayPrefs().scriptMode);
  const nodes = [];
  if (typeof rootEl.hasAttribute === 'function' && rootEl.hasAttribute('data-cn-simp')) {
    nodes.push(rootEl);
  }
  const found = rootEl.querySelectorAll('[data-cn-simp]');
  for (let i = 0; i < found.length; i += 1) {
    nodes.push(found[i]);
  }

  let updated = 0;
  for (const el of nodes) {
    if (!el || isEditableFormControl(el)) continue;

    const simp = el.getAttribute('data-cn-simp') ?? '';
    let trad = el.getAttribute('data-cn-trad');
    if (!trad) {
      trad = typeof convertFn === 'function' ? String(convertFn(simp) ?? simp) : simp;
      if (typeof el.setAttribute === 'function' && trad !== simp) {
        el.setAttribute('data-cn-trad', trad);
      }
    }

    const highlight =
      el.getAttribute('data-cn-highlight') || el.getAttribute('data-cn-target') || '';

    if (!highlight && activeMode !== SCRIPT_MODES.BOTH) {
      const nextText = activeMode === SCRIPT_MODES.TRADITIONAL ? trad || simp : simp;
      if (el.textContent !== nextText) {
        el.textContent = nextText;
      }
    } else {
      const highlightTrad =
        highlight && typeof convertFn === 'function'
          ? String(convertFn(highlight) ?? highlight)
          : highlight;
      const html = formatHanziHtml(simp, trad, activeMode, {
        highlight,
        highlightTrad,
      });
      if ('innerHTML' in el) {
        el.innerHTML = html;
      } else {
        el.textContent = activeMode === SCRIPT_MODES.TRADITIONAL ? trad || simp : simp;
      }
    }
    updated += 1;
  }

  return updated;
}

function isProtectedNoHide(el, stopRoot) {
  if (typeof el?.closest === 'function') {
    return Boolean(el.closest('.vp-no-hide'));
  }
  let cur = el;
  while (cur && cur !== stopRoot) {
    if (cur.classList?.contains('vp-no-hide')) return true;
    cur = cur.parentElement || cur.parentNode || null;
  }
  return false;
}

function findPeekTarget(startEl, stopRoot) {
  if (!startEl) return null;
  if (typeof startEl.closest === 'function') {
    const match = startEl.closest('.vp-pinyin, .vp-vi');
    if (!match) return null;
    if (stopRoot && typeof stopRoot.contains === 'function' && !stopRoot.contains(match)) {
      return null;
    }
    return match;
  }
  let cur = startEl;
  while (cur) {
    if (cur.classList?.contains('vp-pinyin') || cur.classList?.contains('vp-vi')) {
      return cur;
    }
    if (cur === stopRoot) break;
    cur = cur.parentElement || cur.parentNode || null;
  }
  return null;
}

/**
 * Binds a single delegated click handler on `rootEl` so tapping any blurred
 * `.vp-pinyin` or `.vp-vi` element toggles `.vp-peeked` immediately.
 * Elements inside `.vp-no-hide` are never touched.
 * Idempotent per `rootEl`; returns an unbind function.
 */
export function bindClickToPeek(rootEl) {
  if (!rootEl || typeof rootEl.addEventListener !== 'function') {
    return () => {};
  }
  if (boundPeekRoots.has(rootEl)) {
    return boundPeekRoots.get(rootEl);
  }

  const handler = (event) => {
    const target = findPeekTarget(event?.target, rootEl);
    if (!target || isProtectedNoHide(target, rootEl)) return;

    const prefs = getDisplayPrefs();
    const doc = target.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const bodyClasses = doc?.body?.classList;
    const htmlClasses = doc?.documentElement?.classList;

    const hidePinyinActive =
      prefs.hidePinyin ||
      Boolean(bodyClasses?.contains('vp-hide-pinyin') || htmlClasses?.contains('vp-hide-pinyin'));
    const hideViActive =
      prefs.hideVietnamese ||
      Boolean(bodyClasses?.contains('vp-hide-vi') || htmlClasses?.contains('vp-hide-vi'));

    const isPinyin = Boolean(target.classList?.contains('vp-pinyin'));
    const isVi = Boolean(target.classList?.contains('vp-vi'));

    if ((isPinyin && hidePinyinActive) || (isVi && hideViActive)) {
      const peeked = target.classList.toggle('vp-peeked');
      target.setAttribute?.('data-vp-peeked', peeked ? '1' : '0');
    }
  };

  rootEl.addEventListener('click', handler);
  const unbind = () => {
    rootEl.removeEventListener('click', handler);
    boundPeekRoots.delete(rootEl);
  };
  boundPeekRoots.set(rootEl, unbind);
  return unbind;
}

/**
 * Resets internal preference cache, memory store, subscribers, and storage key for unit tests.
 */
export function _resetDisplayPrefsForTests() {
  memoryStore = { ...DEFAULT_DISPLAY_PREFS };
  cachedPrefs = null;
  listeners.clear();
  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      ls.removeItem(STORAGE_KEY);
    } catch {
      // Ignore in restricted environments
    }
  }
}
