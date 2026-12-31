/**
 * Tier 1 (0-Token) — Learning Display Toolbar Controller
 * Pure ES Module · 0 external dependencies · NEVER imports `src/app.js`.
 *
 * Provides:
 *  - `mountDisplayToolbar(containerEl, hostAdapter = {})`
 *  - `syncAllScriptNodes(rootEl, mode)`
 *
 * Syncs multiple mounted toolbars via `subscribeDisplayPrefs()`, updates Hanzi
 * script (`simplified` | `traditional` | `both`) IN PLACE via `[data-cn-simp]`
 * without re-rendering parent containers (preserving 100% of active quiz progress),
 * and binds global click-to-peek once on `document.body`.
 */

import { SCRIPT_MODES, normalizeScriptMode } from '../core/v3_contracts.js';
import {
  applyDisplayPrefsToDocument,
  bindClickToPeek,
  getDisplayPrefs,
  loadDisplayPrefs,
  refreshScriptNodesInDom,
  setHideExercisePinyin,
  setScriptMode,
  subscribeDisplayPrefs,
  toggleHidePinyin,
  toggleHideSinoVi,
  toggleHideVietnamese,
} from '../services/display_prefs.js';
import { toTraditional } from '../services/dict_engine.js';
import {
  VOICE_PREFS_STORAGE_KEY,
  getVoicePrefs,
  setVoicePrefs,
} from '../services/speech_engine.js';

const VOICE_PREFS_EVENT = 'hancidian:voice-prefs-changed';
const mountedToolbarMap = new WeakMap();

const VOICE_BUTTONS = Object.freeze([
  {
    gender: 'female',
    shortLabel: '👩 Nữ AI',
    neuralTag: ' · Xiaoxiao',
    label: '👩 Nữ AI · Xiaoxiao',
    title: 'Giọng Nữ AI Neural thật (zh-CN-XiaoxiaoNeural — Mặc định toàn ứng dụng)',
  },
  {
    gender: 'male',
    shortLabel: '👨 Nam AI',
    neuralTag: ' · Yunxi',
    label: '👨 Nam AI · Yunxi',
    title: 'Giọng Nam AI Neural thật (zh-CN-YunxiNeural — Toàn ứng dụng)',
  },
]);

const SCRIPT_BUTTONS = Object.freeze([
  { mode: SCRIPT_MODES.SIMPLIFIED, shortLabel: '简', label: 'Giản', title: 'Chữ Giản thể (简体)' },
  { mode: SCRIPT_MODES.TRADITIONAL, shortLabel: '繁', label: 'Phồn', title: 'Chữ Phồn thể (繁體)' },
  { mode: SCRIPT_MODES.BOTH, shortLabel: '简+繁', label: 'Song song', title: 'Hiển thị song song Giản thể + Phồn thể' },
]);

/**
 * Updates every `[data-cn-simp]` node inside `rootEl` IN PLACE according to the
 * active (or specified) script mode without destroying DOM state or exercise progress.
 *
 * @param {Element|Document} [rootEl]
 * @param {string} [mode]
 * @returns {number} Number of DOM nodes synchronized
 */
export function syncAllScriptNodes(rootEl, mode = undefined) {
  const targetRoot =
    rootEl ||
    (typeof document !== 'undefined' ? document.body || document.documentElement : null);
  if (!targetRoot) return 0;

  const activeMode = normalizeScriptMode(mode ?? getDisplayPrefs().scriptMode);
  return refreshScriptNodesInDom(
    targetRoot,
    (simp) => toTraditional(simp),
    activeMode,
  );
}

function createToolbarButton(doc, className, text) {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = className;
  if (text) btn.textContent = text;
  return btn;
}

/**
 * Mounts the compact v3 Display Toolbar (Ẩn/Hiện Pinyin · Ẩn/Hiện Tiếng Việt · 简/繁/简+繁)
 * into `containerEl`. Multiple toolbars mounted simultaneously stay synchronized automatically.
 *
 * @param {HTMLElement} containerEl
 * @param {object} [hostAdapter] - Optional hooks: { onScriptModeChange, onPrefsChange, showToast, compact }
 * @returns {{ destroy: () => void, sync: () => void, getPrefs: () => object } | null}
 */
export function mountDisplayToolbar(containerEl, hostAdapter = {}) {
  if (!containerEl || typeof containerEl.ownerDocument === 'undefined') return null;
  const doc = containerEl.ownerDocument;

  // Tear down any previous toolbar instance mounted on the same container
  const existing = mountedToolbarMap.get(containerEl);
  if (existing && typeof existing.destroy === 'function') {
    existing.destroy();
  }

  // Ensure persisted preferences are loaded and applied to document
  const initialPrefs = loadDisplayPrefs();
  applyDisplayPrefsToDocument(doc);

  // Bind click-to-peek once on document.body (idempotent per root in display_prefs.js)
  const peekRoot = doc.body || doc.documentElement;
  if (peekRoot) {
    bindClickToPeek(peekRoot);
  }

  // Build toolbar DOM safely (no innerHTML XSS surface)
  containerEl.textContent = '';

  const bar = doc.createElement('div');
  bar.className = hostAdapter?.compact
    ? 'v3-display-toolbar v3-display-toolbar-compact'
    : 'v3-display-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Thanh công cụ hiển thị học tập');

  const togglesWrap = doc.createElement('div');
  togglesWrap.className = 'v3-dt-toggles';

  const btnPinyin = createToolbarButton(doc, 'v3-dt-btn', '👁 Ẩn Pinyin');
  btnPinyin.dataset.action = 'toggle-pinyin';
  btnPinyin.setAttribute('aria-pressed', 'false');
  btnPinyin.title = 'Ẩn hoặc hiện toàn bộ Pinyin (chạm vào chữ bị che để hé xem từng dòng)';

  const btnVi = createToolbarButton(doc, 'v3-dt-btn', '👁 Ẩn Tiếng Việt');
  btnVi.dataset.action = 'toggle-vi';
  btnVi.setAttribute('aria-pressed', 'false');
  btnVi.title = 'Ẩn hoặc hiện nghĩa tiếng Việt (chạm vào nghĩa bị che để hé xem từng dòng)';

  const btnSinoVi = createToolbarButton(doc, 'v3-dt-btn', '👁 Ẩn Hán Việt');
  btnSinoVi.dataset.action = 'toggle-sinovi';
  btnSinoVi.setAttribute('aria-pressed', 'false');
  btnSinoVi.title = 'Ẩn hoặc hiện âm Hán Việt [CHI], [DĨ] trên toàn ứng dụng (chạm để hé xem)';

  togglesWrap.appendChild(btnPinyin);
  togglesWrap.appendChild(btnVi);
  togglesWrap.appendChild(btnSinoVi);

  const scriptGroup = doc.createElement('div');
  scriptGroup.className = 'v3-script-group';
  scriptGroup.setAttribute('role', 'group');
  scriptGroup.setAttribute('aria-label', 'Chế độ chữ Hán Giản thể và Phồn thể');

  const scriptBtns = [];
  for (const spec of SCRIPT_BUTTONS) {
    const sBtn = createToolbarButton(doc, 'v3-script-btn', '');
    sBtn.dataset.script = spec.mode;
    sBtn.title = spec.title;
    sBtn.setAttribute('aria-pressed', 'false');

    const codeSpan = doc.createElement('span');
    codeSpan.className = 'v3-script-code';
    codeSpan.textContent = spec.shortLabel;

    const textSpan = doc.createElement('span');
    textSpan.className = 'v3-script-label';
    textSpan.textContent = ` ${spec.label}`;

    sBtn.appendChild(codeSpan);
    sBtn.appendChild(textSpan);
    scriptGroup.appendChild(sBtn);
    scriptBtns.push(sBtn);
  }

  const voiceGroup = doc.createElement('div');
  const existingVoiceGroup =
    typeof doc.getElementById === 'function' ? doc.getElementById('voiceGenderGroup') : null;
  if (!existingVoiceGroup) {
    voiceGroup.id = 'voiceGenderGroup';
  }
  voiceGroup.className = 'voice-gender-group';
  voiceGroup.setAttribute('role', 'group');
  voiceGroup.setAttribute('aria-label', 'Chọn giọng đọc AI Neural Nữ Xiaoxiao hoặc Nam Yunxi');

  const voiceBtns = [];
  for (const spec of VOICE_BUTTONS) {
    const vBtn = createToolbarButton(doc, 'voice-pill-btn', '');
    vBtn.dataset.voiceGender = spec.gender;
    vBtn.title = spec.title;
    vBtn.setAttribute('aria-label', spec.title);
    vBtn.setAttribute('aria-pressed', spec.gender === 'female' ? 'true' : 'false');
    if (spec.gender === 'female') vBtn.classList.add('active');

    const mainSpan = doc.createElement('span');
    mainSpan.className = 'voice-pill-main';
    mainSpan.textContent = spec.shortLabel;

    const neuralSpan = doc.createElement('span');
    neuralSpan.className = 'voice-pill-neural';
    neuralSpan.textContent = spec.neuralTag;

    vBtn.appendChild(mainSpan);
    vBtn.appendChild(neuralSpan);
    voiceGroup.appendChild(vBtn);
    voiceBtns.push(vBtn);
  }

  bar.appendChild(togglesWrap);
  bar.appendChild(scriptGroup);
  bar.appendChild(voiceGroup);
  containerEl.appendChild(bar);

  let lastScriptMode = initialPrefs.scriptMode;

  function renderVoiceState(overridePrefs = null) {
    const vPrefs =
      overridePrefs && typeof overridePrefs === 'object' && overridePrefs.gender
        ? overridePrefs
        : getVoicePrefs();
    const activeGender = vPrefs.gender === 'male' ? 'male' : 'female';
    for (const vBtn of voiceBtns) {
      const isCurrent = vBtn.dataset.voiceGender === activeGender;
      vBtn.classList.toggle('active', isCurrent);
      vBtn.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
    }
  }

  function renderState(prefs) {
    const safePrefs = prefs && typeof prefs === 'object' ? prefs : getDisplayPrefs();
    const hidePy = Boolean(safePrefs.hidePinyin || safePrefs.hideExercisePinyin);
    const hideVi = Boolean(safePrefs.hideVietnamese);
    const hideSinoVi = Boolean(safePrefs.hideSinoVi);
    const scriptMode = normalizeScriptMode(safePrefs.scriptMode);

    btnPinyin.textContent = hidePy ? '👁 Hiện Pinyin' : '👁 Ẩn Pinyin';
    btnPinyin.setAttribute('aria-pressed', hidePy ? 'true' : 'false');
    btnPinyin.classList.toggle('active', hidePy);

    btnVi.textContent = hideVi ? '👁 Hiện Tiếng Việt' : '👁 Ẩn Tiếng Việt';
    btnVi.setAttribute('aria-pressed', hideVi ? 'true' : 'false');
    btnVi.classList.toggle('active', hideVi);

    btnSinoVi.textContent = hideSinoVi ? '👁 Hiện Hán Việt' : '👁 Ẩn Hán Việt';
    btnSinoVi.setAttribute('aria-pressed', hideSinoVi ? 'true' : 'false');
    btnSinoVi.classList.toggle('active', hideSinoVi);

    for (const sBtn of scriptBtns) {
      const isCurrent = sBtn.dataset.script === scriptMode;
      sBtn.classList.toggle('active', isCurrent);
      sBtn.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
    }

    renderVoiceState();
  }

  function onPinyinClick() {
    const current = getDisplayPrefs();
    const next =
      current.hideExercisePinyin && !current.hidePinyin
        ? setHideExercisePinyin(false)
        : toggleHidePinyin();
    if (next.hidePinyin || next.hideExercisePinyin) {
      hostAdapter?.showToast?.('Đã che Pinyin toàn ứng dụng — chạm trực tiếp vào dòng mờ để hé xem');
    }
  }

  function onViClick() {
    const next = toggleHideVietnamese();
    if (next.hideVietnamese) {
      hostAdapter?.showToast?.('Đã che Tiếng Việt — chạm trực tiếp vào dòng mờ để hé xem');
    }
  }

  function onSinoViClick() {
    const next = toggleHideSinoVi();
    if (next.hideSinoVi) {
      hostAdapter?.showToast?.('Đã che âm Hán Việt — chạm trực tiếp vào chữ mờ để hé xem');
    }
  }

  function onScriptClick(event) {
    const target = event.currentTarget;
    const mode = target?.dataset?.script;
    if (!mode) return;
    setScriptMode(mode);
  }

  function onVoiceClick(event) {
    const target = event.currentTarget;
    const gender = target?.dataset?.voiceGender;
    if (!gender) return;
    const next = setVoicePrefs({ gender });
    renderVoiceState(next);
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    if (win && typeof win.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
      win.dispatchEvent(new CustomEvent(VOICE_PREFS_EVENT, { detail: next }));
    }
    hostAdapter?.showToast?.(
      next.gender === 'male'
        ? '👨 Đã chuyển sang Giọng Nam AI Neural (Yunxi) toàn ứng dụng'
        : '👩 Đã chuyển sang Giọng Nữ AI Neural (Xiaoxiao) toàn ứng dụng',
    );
  }

  function onExternalVoiceChange(event) {
    renderVoiceState(event?.detail || null);
  }

  function onStorageChange(event) {
    if (!event || !event.key || event.key === VOICE_PREFS_STORAGE_KEY) {
      renderVoiceState();
    }
    if (!event || !event.key || event.key.includes('display_prefs')) {
      const fresh = loadDisplayPrefs();
      renderState(fresh);
      applyDisplayPrefsToDocument(doc);
    }
  }

  btnPinyin.addEventListener('click', onPinyinClick);
  btnVi.addEventListener('click', onViClick);
  btnSinoVi.addEventListener('click', onSinoViClick);
  for (const sBtn of scriptBtns) {
    sBtn.addEventListener('click', onScriptClick);
  }
  for (const vBtn of voiceBtns) {
    vBtn.addEventListener('click', onVoiceClick);
  }
  const hostWin = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  hostWin?.addEventListener?.(VOICE_PREFS_EVENT, onExternalVoiceChange);
  hostWin?.addEventListener?.('storage', onStorageChange);

  // Subscribe to global prefs so every mounted toolbar stays 100% synced
  const unsubscribe = subscribeDisplayPrefs((prefs) => {
    renderState(prefs);
    applyDisplayPrefsToDocument(doc);

    if (prefs.scriptMode !== lastScriptMode) {
      lastScriptMode = prefs.scriptMode;
      syncAllScriptNodes(doc.body || doc.documentElement, prefs.scriptMode);
      hostAdapter?.onScriptModeChange?.(prefs.scriptMode);
    }

    hostAdapter?.onPrefsChange?.(prefs);
  });

  // Initial visual sync + ensure existing script nodes reflect persisted scriptMode
  renderState(initialPrefs);
  if (initialPrefs.scriptMode !== SCRIPT_MODES.SIMPLIFIED) {
    syncAllScriptNodes(doc.body || doc.documentElement, initialPrefs.scriptMode);
  }

  const controller = {
    sync() {
      const prefs = getDisplayPrefs();
      renderState(prefs);
      applyDisplayPrefsToDocument(doc);
      syncAllScriptNodes(doc.body || doc.documentElement, prefs.scriptMode);
    },
    getPrefs() {
      return getDisplayPrefs();
    },
    destroy() {
      unsubscribe();
      btnPinyin.removeEventListener('click', onPinyinClick);
      btnVi.removeEventListener('click', onViClick);
      btnSinoVi.removeEventListener('click', onSinoViClick);
      for (const sBtn of scriptBtns) {
        sBtn.removeEventListener('click', onScriptClick);
      }
      for (const vBtn of voiceBtns) {
        vBtn.removeEventListener('click', onVoiceClick);
      }
      hostWin?.removeEventListener?.(VOICE_PREFS_EVENT, onExternalVoiceChange);
      hostWin?.removeEventListener?.('storage', onStorageChange);
      if (mountedToolbarMap.get(containerEl) === controller) {
        mountedToolbarMap.delete(containerEl);
      }
    },
  };

  mountedToolbarMap.set(containerEl, controller);
  return controller;
}
