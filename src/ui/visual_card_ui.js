/**
 * Tier 1 (0-Token) — Real-Photo & Radical Decomposition Visual Card UI (v8.1.0)
 * Pure ES Module · 0 external dependencies · decoupled via hostAdapter (no app bootstrap dependency).
 *
 * Modes:
 *   1. `📷 Ảnh thật` — Default visual mode backed by Cloudflare R2 real-photo WebP (`/api/vocab-image`)
 *      + multi-source real photo cascade (Wikidata P18 -> Wikipedia -> Wikimedia Commons -> Openverse):
 *      - Clean shimmer loading placeholder while real photo loads (NEVER a fake synthetic SVG photo!)
 *      - Direct-first `referrerPolicy="no-referrer"` + Worker proxy fallback + 6s load watchdog
 *      - Compact neutral note for purely abstract words (`Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ`)
 *      - Strict `textContent` attribution (0 XSS)
 *   2. `🧩 Chiết tự` — Instant 0ms radical decomposition diagram.
 *   + `🔄 Đổi ảnh` button whenever >= 2 valid real photos are available.
 */

import {
  buildImageSearchKeywords,
  buildR2VocabImageCandidate,
  fetchWebImagesForWord,
  isAllowedWebImageUrl,
} from '../services/web_image_loader.js';
import {
  resolveEffectiveImageProxyUrl,
} from '../core/runtime_config.js';

const UNSAFE_SVG_RE = /<\s*script\b|javascript:|on\w+\s*=/i;
const IMAGE_LOAD_WATCHDOG_MS = 6000;

// Track active AbortController + watchdog timers + sequence per container so rapid word switches
// cancel in-flight fetches & pending timeouts cleanly and stale responses never touch the DOM.
const containerStateMap = new WeakMap();

function cleanupSessionTimers(session) {
  if (!session?.timers) return;
  for (const t of session.timers) {
    clearTimeout(t);
  }
  session.timers.clear();
}

function getNextContainerSession(containerEl) {
  const prev = containerStateMap.get(containerEl);
  if (prev) {
    cleanupSessionTimers(prev);
    if (prev.abortController) {
      try {
        prev.abortController.abort();
      } catch {
        // Ignore abort errors
      }
    }
  }
  const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const token = (prev?.token || 0) + 1;
  const session = { token, abortController, timers: new Set() };
  containerStateMap.set(containerEl, session);
  return session;
}

function isSessionActive(containerEl, session) {
  return containerStateMap.get(containerEl) === session && !session.abortController?.signal?.aborted;
}

function isSafeSvgMarkup(svg) {
  if (typeof svg !== 'string') return false;
  const trimmed = svg.trim();
  if (!trimmed || !trimmed.startsWith('<svg')) return false;
  return !UNSAFE_SVG_RE.test(trimmed);
}

function buildFallbackSvg(label = 'Minh họa') {
  const safeLabel = String(label || 'Minh họa')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" width="100%" role="img" aria-label="${safeLabel}">` +
    `<rect x="0" y="0" width="640" height="240" rx="18" fill="#0F172A"/>` +
    `<rect x="8" y="8" width="624" height="224" rx="14" fill="none" stroke="#0D9488" stroke-opacity="0.45" stroke-width="1.5"/>` +
    `<rect x="20" y="18" width="132" height="26" rx="13" fill="#0D9488" fill-opacity="0.2" stroke="#F59E0B" stroke-opacity="0.65" stroke-width="1"/>` +
    `<text x="86" y="35" text-anchor="middle" fill="#F59E0B" font-size="12" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">HanCidian 汉典</text>` +
    `<text x="320" y="132" text-anchor="middle" fill="#F1F5F9" font-size="22" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">${safeLabel}</text>` +
    `</svg>`
  );
}

function buildBlindPlaceholderSvg() {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 220" width="100%" role="img" aria-label="Hình ảnh câu hỏi đoán từ">` +
    `<rect x="0" y="0" width="640" height="220" rx="16" fill="#0F172A"/>` +
    `<rect x="8" y="8" width="624" height="204" rx="12" fill="none" stroke="#0D9488" stroke-opacity="0.45" stroke-width="1.5"/>` +
    `<rect x="20" y="16" width="132" height="24" rx="12" fill="#0D9488" fill-opacity="0.2" stroke="#F59E0B" stroke-opacity="0.65" stroke-width="1"/>` +
    `<text x="86" y="32" text-anchor="middle" fill="#F59E0B" font-size="12" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">HanCidian 汉典</text>` +
    `<circle cx="320" cy="100" r="46" fill="#0D9488" fill-opacity="0.2" stroke="#0D9488" stroke-width="2"/>` +
    `<text x="320" y="116" text-anchor="middle" fill="#F59E0B" font-size="44" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">？</text>` +
    `<text x="320" y="176" text-anchor="middle" fill="#CBD5E1" font-size="14" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="400">Quan sát gợi ý và chọn từ đúng</text>` +
    `</svg>`
  );
}

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/**
 * Builds the deduplicated per-candidate fallback URL chain:
 *   1. Direct `thumb_url` (zero worker bandwidth)
 *   2. Worker `proxy_url` (`/api/image-proxy?url=...`) for networks/devices where direct CDN fails
 *   3. Direct full `url` (if distinct from `thumb_url`)
 */
function buildCandidateUrlChain(item, workerUrl = '') {
  const chain = [];
  const seen = new Set();
  const push = (u) => {
    const clean = String(u || '').trim();
    if (!clean || seen.has(clean) || !isAllowedWebImageUrl(clean)) return;
    seen.add(clean);
    chain.push(clean);
  };

  const thumb = String(item?.thumb_url || '').trim();
  const full = String(item?.url || '').trim();
  let proxy = String(item?.proxy_url || '').trim();

  if (!proxy) {
    const directSource = isAllowedWebImageUrl(thumb) ? thumb : (isAllowedWebImageUrl(full) ? full : '');
    if (directSource) {
      try {
        const parsed = new URL(directSource);
        if (!parsed.hostname.toLowerCase().endsWith('.workers.dev')) {
          const proxyBase = resolveEffectiveImageProxyUrl(workerUrl);
          if (proxyBase) {
            proxy = `${proxyBase}?url=${encodeURIComponent(directSource)}`;
          }
        }
      } catch {
        // ignore invalid URL
      }
    }
  }

  // Direct-first (`thumb_url`) -> Worker proxy (`proxy_url`) -> full `url`
  push(thumb);
  push(proxy);
  push(full);
  return chain;
}

function hasAnyValidUrl(item) {
  if (!item || typeof item !== 'object') return false;
  return (
    isAllowedWebImageUrl(item.thumb_url) ||
    isAllowedWebImageUrl(item.proxy_url) ||
    isAllowedWebImageUrl(item.url)
  );
}

/**
 * Loads an <img> across a fallback URL chain with `referrerPolicy="no-referrer"`
 * and a 6-second per-URL watchdog timeout so stalled mobile connections fail over cleanly.
 */
function loadImgWithFallbackChain(doc, containerEl, session, urlChain, { className, alt, onSuccess, onAllFailed }) {
  let stepIdx = 0;

  const tryStep = () => {
    if (!isSessionActive(containerEl, session)) return;
    if (stepIdx >= urlChain.length) {
      onAllFailed();
      return;
    }

    const src = urlChain[stepIdx];
    stepIdx += 1;

    const imgEl = doc.createElement('img');
    imgEl.className = className;
    imgEl.decoding = 'async';
    imgEl.loading = 'eager';
    imgEl.referrerPolicy = 'no-referrer';
    imgEl.alt = alt;

    let settled = false;
    let watchdogTimer = null;

    const clearWatchdog = () => {
      if (watchdogTimer !== null) {
        clearTimeout(watchdogTimer);
        session.timers.delete(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const failStep = () => {
      if (settled) return;
      settled = true;
      clearWatchdog();
      try {
        imgEl.removeAttribute('src');
      } catch {
        // Ignore
      }
      if (!isSessionActive(containerEl, session)) return;
      tryStep();
    };

    const succeedStep = () => {
      if (settled) return;
      if (!imgEl.complete || !(imgEl.naturalWidth > 0)) {
        failStep();
        return;
      }
      settled = true;
      clearWatchdog();
      if (!isSessionActive(containerEl, session)) return;
      onSuccess(imgEl, src);
    };

    watchdogTimer = setTimeout(() => {
      if (!settled) failStep();
    }, IMAGE_LOAD_WATCHDOG_MS);
    if (watchdogTimer && typeof watchdogTimer.unref === 'function') {
      watchdogTimer.unref();
    }
    session.timers.add(watchdogTimer);

    imgEl.addEventListener('load', succeedStep, { once: true });
    imgEl.addEventListener('error', failStep, { once: true });
    imgEl.src = src;

    // Handle synchronous cache-hit completion in browsers
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      succeedStep();
    }
  };

  tryStep();
}

/**
 * Renders the v8.1 Real-Photo & Radical Decomposition Visual Card inside `containerEl`.
 * Shows ONLY real photographs in `📷 Ảnh thật` mode (never synthetic SVG fake photos),
 * with a clean loading shimmer placeholder while loading and a compact neutral note
 * for abstract words without real photographs.
 *
 * @param {HTMLElement} containerEl
 * @param {object} wordObj
 * @param {object} pack
 * @param {object} [hostAdapter] - Optional hooks: { initialMode, onModeChange, fetchWebImages, workerUrl }
 * @returns {{ setMode: (mode: string) => void, nextImage: () => void, destroy: () => void, getState: () => object } | null}
 */
export function renderVisualCardV3(containerEl, wordObj, pack, hostAdapter = {}) {
  if (!containerEl || typeof containerEl.ownerDocument === 'undefined') return null;
  const doc = containerEl.ownerDocument;

  const vc = pack?.visual_card && typeof pack.visual_card === 'object' ? pack.visual_card : {};
  const hasDecompSvg = isSafeSvgMarkup(vc.decomp_svg);
  const decompSvg = hasDecompSvg
    ? vc.decomp_svg
    : buildFallbackSvg(wordObj?.w ? `Chiết tự ${wordObj.w}` : 'Chiết tự chữ Hán');

  if (!vc.decomp_svg && !vc.illustration_svg && !wordObj?.w) {
    containerEl.classList?.add('hidden');
    containerEl.textContent = '';
    return null;
  }

  const session = getNextContainerSession(containerEl);
  const fetchFn = typeof hostAdapter.fetchWebImages === 'function'
    ? hostAdapter.fetchWebImages
    : fetchWebImagesForWord;
  const workerUrl = String(hostAdapter.workerUrl || '').trim();

  const kwInfo = buildImageSearchKeywords(wordObj);
  const r2Candidate = !kwInfo.isAbstract ? buildR2VocabImageCandidate(wordObj, workerUrl) : null;
  const initialMode = hostAdapter.initialMode === 'decomp' ? 'decomp' : 'web';

  const cardState = {
    mode: initialMode,
    collapsed: false,
    webImages: r2Candidate ? [r2Candidate] : [],
    failedKeys: new Set(),
    currentIdx: 0,
    fetchDone: false,
    fetchReason: '',
    showingRealPhoto: false,
  };

  containerEl.classList?.remove('hidden');
  containerEl.classList?.add('v3-visual-card');
  containerEl.classList?.remove('is-no-photo');
  containerEl.textContent = '';

  // Header
  const header = createEl(doc, 'div', 'visual-card-header v3-visual-header');
  const toggleHead = createEl(doc, 'div', 'sec-toggle-head');
  toggleHead.id = 'visualCardToggleHead';
  toggleHead.style.marginBottom = '0';

  const caretEl = createEl(doc, 'span', 'sec-caret', '▾');
  const titleEl = createEl(doc, 'h3', '', 'Hình ảnh');
  toggleHead.appendChild(caretEl);
  toggleHead.appendChild(titleEl);

  if (vc.category_vi) {
    const catBadge = createEl(doc, 'span', 'sec-count', String(vc.category_vi));
    toggleHead.appendChild(catBadge);
  }
  const brandBadge = createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', 'HanCidian 汉典');
  toggleHead.appendChild(brandBadge);

  const controlsWrap = createEl(doc, 'div', 'visual-toggle-pills v3-visual-pills');
  controlsWrap.setAttribute('role', 'group');
  controlsWrap.setAttribute('aria-label', 'Chế độ hình ảnh');

  const btnWeb = createEl(doc, 'button', 'visual-mode-btn', '📷 Ảnh thật');
  btnWeb.type = 'button';
  btnWeb.dataset.vmode = 'web';

  const btnDecomp = createEl(doc, 'button', 'visual-mode-btn', '🧩 Chiết tự');
  btnDecomp.type = 'button';
  btnDecomp.dataset.vmode = 'decomp';

  const btnNextImg = createEl(doc, 'button', 'visual-mode-btn v3-next-img-btn hidden', '🔄 Đổi ảnh');
  btnNextImg.type = 'button';
  btnNextImg.dataset.action = 'next-image';
  btnNextImg.title = 'Xem ảnh thật khác';

  controlsWrap.appendChild(btnWeb);
  controlsWrap.appendChild(btnDecomp);
  controlsWrap.appendChild(btnNextImg);

  header.appendChild(toggleHead);
  header.appendChild(controlsWrap);
  containerEl.appendChild(header);

  // Body frame (Loading shimmer + Real Photo stage + Neutral no-photo note + Chiết tự stage)
  const bodyEl = createEl(doc, 'div', 'visual-svg-frame v3-visual-body');
  bodyEl.id = 'visualCardBody';

  const loadingStage = createEl(doc, 'div', 'v3-visual-photo-loading hidden');
  const loadingDot = createEl(doc, 'span', 'v3-visual-loading-dot');
  const loadingLabel = createEl(doc, 'span', 'v3-visual-loading-text', 'Đang tải ảnh thật...');
  loadingStage.appendChild(loadingDot);
  loadingStage.appendChild(loadingLabel);

  const noPhotoStage = createEl(doc, 'div', 'v3-visual-no-photo hidden');
  const svgStage = createEl(doc, 'div', 'v3-visual-svg-stage hidden');
  const photoStage = createEl(doc, 'div', 'v3-visual-photo-stage hidden');
  const statusBar = createEl(doc, 'div', 'v3-visual-status muted-sm hidden');

  bodyEl.appendChild(loadingStage);
  bodyEl.appendChild(noPhotoStage);
  bodyEl.appendChild(svgStage);
  bodyEl.appendChild(photoStage);
  bodyEl.appendChild(statusBar);
  containerEl.appendChild(bodyEl);

  const modeButtons = [btnWeb, btnDecomp];

  function getItemKey(item) {
    return String(item?.thumb_url || item?.url || item?.proxy_url || '');
  }

  function getWorkingImages() {
    return cardState.webImages.filter(
      (img) => hasAnyValidUrl(img) && !cardState.failedKeys.has(getItemKey(img)),
    );
  }

  function updateNextImageButton() {
    const working = getWorkingImages();
    const showNext = cardState.mode === 'web' && working.length >= 2;
    btnNextImg.classList.toggle('hidden', !showNext);
    if (showNext) {
      const displayPos = (cardState.currentIdx % working.length) + 1;
      btnNextImg.textContent = `🔄 Đổi ảnh (${displayPos}/${working.length})`;
    }
  }

  function updateModeButtons() {
    for (const btn of modeButtons) {
      btn.classList.toggle('active', btn.dataset.vmode === cardState.mode);
    }
    updateNextImageButton();
  }

  function setStatusMessage(msg) {
    if (!msg) {
      statusBar.textContent = '';
      statusBar.classList.add('hidden');
    } else {
      statusBar.textContent = msg;
      statusBar.classList.remove('hidden');
    }
  }

  function showLoadingPlaceholder(labelText = 'Đang tải ảnh thật...') {
    cardState.showingRealPhoto = false;
    containerEl.classList?.remove('is-no-photo');
    loadingLabel.textContent = labelText;
    loadingStage.classList.remove('hidden');
    noPhotoStage.classList.add('hidden');
    noPhotoStage.textContent = '';
    svgStage.classList.add('hidden');
    svgStage.textContent = '';
    photoStage.classList.add('hidden');
    photoStage.textContent = '';
    setStatusMessage('');
    updateNextImageButton();
  }

  function showNoPhotoNote(message = 'Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ') {
    cardState.showingRealPhoto = false;
    containerEl.classList?.add('is-no-photo');
    loadingStage.classList.add('hidden');
    svgStage.classList.add('hidden');
    svgStage.textContent = '';
    photoStage.classList.add('hidden');
    photoStage.textContent = '';

    noPhotoStage.textContent = '';
    const msgEl = createEl(doc, 'span', 'v3-visual-no-photo-text', message);
    noPhotoStage.appendChild(msgEl);

    if (decompSvg) {
      const goDecompBtn = createEl(doc, 'button', 'btn btn-surface-sm v3-visual-go-decomp-btn', '🧩 Xem Chiết tự');
      goDecompBtn.type = 'button';
      goDecompBtn.addEventListener('click', () => setMode('decomp'));
      noPhotoStage.appendChild(goDecompBtn);
    }

    noPhotoStage.classList.remove('hidden');
    setStatusMessage('');
    updateNextImageButton();
  }

  function showDecompLayer() {
    cardState.showingRealPhoto = false;
    containerEl.classList?.remove('is-no-photo');
    loadingStage.classList.add('hidden');
    noPhotoStage.classList.add('hidden');
    noPhotoStage.textContent = '';
    photoStage.classList.add('hidden');
    photoStage.textContent = '';
    svgStage.classList.remove('hidden');
    svgStage.innerHTML = decompSvg;
    setStatusMessage('');
    updateNextImageButton();
  }

  function mountVerifiedWebPhoto(item, activeIndex, totalWorking) {
    if (!isSessionActive(containerEl, session) || cardState.mode !== 'web') return;
    const urlChain = buildCandidateUrlChain(item, workerUrl);
    if (urlChain.length === 0) {
      cardState.failedKeys.add(getItemKey(item));
      tryRenderCurrentWebImage();
      return;
    }

    const altText = item.title
      ? `Ảnh thật ${wordObj?.w || ''}: ${item.title}`
      : `Ảnh thật cho từ ${wordObj?.w || ''}`;

    if (!cardState.showingRealPhoto) {
      showLoadingPlaceholder('Đang tải ảnh thật...');
    }

    // Load across fallback chain (thumb -> proxy -> full) with 6s watchdog
    loadImgWithFallbackChain(doc, containerEl, session, urlChain, {
      className: 'v3-visual-real-img',
      alt: altText,
      onSuccess(imgEl) {
        if (!isSessionActive(containerEl, session) || cardState.mode !== 'web') return;

        photoStage.textContent = '';
        const figure = createEl(doc, 'figure', 'v3-visual-figure');
        figure.appendChild(imgEl);

        // Strict textContent attribution/caption bar (0 XSS)
        const figcaption = createEl(doc, 'figcaption', 'v3-visual-caption');
        const capText = createEl(doc, 'div', 'v3-visual-caption-text');
        capText.textContent = item.caption || item.title || `Ảnh thật cho "${wordObj?.w || ''}"`;
        figcaption.appendChild(capText);

        const metaRow = createEl(doc, 'div', 'v3-visual-attribution');
        const sourceSpan = createEl(doc, 'span', 'v3-visual-source-badge');
        const counterPrefix = totalWorking > 1 ? `Ảnh ${activeIndex + 1}/${totalWorking} · ` : '';
        sourceSpan.textContent = `${counterPrefix}${item.attribution || 'Ảnh thật · Cloudflare R2'}`;
        metaRow.appendChild(sourceSpan);

        if (typeof item.page_url === 'string' && item.page_url.startsWith('https://')) {
          const link = doc.createElement('a');
          link.className = 'v3-visual-source-link';
          link.href = item.page_url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'Nguồn ↗';
          metaRow.appendChild(link);
        }

        figcaption.appendChild(metaRow);
        figure.appendChild(figcaption);
        photoStage.appendChild(figure);

        loadingStage.classList.add('hidden');
        noPhotoStage.classList.add('hidden');
        svgStage.classList.add('hidden');
        photoStage.classList.remove('hidden');
        containerEl.classList?.remove('is-no-photo');
        cardState.showingRealPhoto = true;
        setStatusMessage('');
        updateNextImageButton();
      },
      onAllFailed() {
        cardState.failedKeys.add(getItemKey(item));
        if (!isSessionActive(containerEl, session) || cardState.mode !== 'web') return;
        tryRenderCurrentWebImage();
      },
    });
  }

  function tryRenderCurrentWebImage() {
    const working = getWorkingImages();
    if (working.length === 0) {
      if (!cardState.fetchDone && !kwInfo.isAbstract) {
        showLoadingPlaceholder('Đang tải ảnh thật...');
        return;
      }
      const note =
        cardState.fetchReason === 'network_error'
          ? 'Không có kết nối mạng để tải ảnh thật — bấm 🧩 Chiết tự để xem cấu tạo chữ'
          : 'Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ';
      showNoPhotoNote(note);
      return;
    }
    cardState.currentIdx = ((cardState.currentIdx % working.length) + working.length) % working.length;
    mountVerifiedWebPhoto(working[cardState.currentIdx], cardState.currentIdx, working.length);
  }

  function appendUniqueWebCandidates(extras) {
    if (!Array.isArray(extras) || extras.length === 0) return 0;
    const existingKeys = new Set(cardState.webImages.map((img) => getItemKey(img)));
    let added = 0;
    for (const img of extras) {
      if (!hasAnyValidUrl(img)) continue;
      const key = getItemKey(img);
      if (!key || existingKeys.has(key)) continue;
      existingKeys.add(key);
      cardState.webImages.push(img);
      added += 1;
    }
    return added;
  }

  async function triggerWebFetchIfNeeded() {
    if (cardState.fetchDone) {
      if (cardState.mode === 'web' && !cardState.showingRealPhoto) {
        tryRenderCurrentWebImage();
      } else {
        updateNextImageButton();
      }
      return;
    }

    if (kwInfo.isAbstract) {
      cardState.fetchDone = true;
      cardState.fetchReason = kwInfo.reason || 'abstract_word';
      if (cardState.mode === 'web') {
        showNoPhotoNote('Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ');
      }
      return;
    }

    try {
      const res = await fetchFn(wordObj, { signal: session.abortController?.signal, workerUrl });
      if (!isSessionActive(containerEl, session)) return;

      cardState.fetchDone = true;
      cardState.fetchReason = res?.reason || '';
      const valid = Array.isArray(res?.images)
        ? res.images.filter((img) => hasAnyValidUrl(img))
        : [];
      appendUniqueWebCandidates(valid);

      if (cardState.mode === 'web') {
        if (cardState.showingRealPhoto) {
          // Keep already-mounted instant R2 real photo visible without flicker; unlock 🔄 Đổi ảnh!
          updateNextImageButton();
        } else if (getWorkingImages().length > 0) {
          tryRenderCurrentWebImage();
        } else {
          const fallbackNote =
            res?.reason === 'circuit_open' || res?.reason === 'rate_limited'
              ? 'Tạm nghỉ gọi ảnh thật — bấm 🧩 Chiết tự để xem cấu tạo chữ'
              : 'Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ';
          showNoPhotoNote(fallbackNote);
        }
      }
    } catch {
      if (!isSessionActive(containerEl, session)) return;
      cardState.fetchDone = true;
      cardState.fetchReason = 'network_error';
      if (cardState.mode === 'web' && !cardState.showingRealPhoto && getWorkingImages().length === 0) {
        showNoPhotoNote('Ngoại tuyến — bấm 🧩 Chiết tự để xem cấu tạo chữ');
      }
    }
  }

  function setMode(nextMode) {
    const validMode = nextMode === 'decomp' ? 'decomp' : 'web';
    cardState.mode = validMode;
    cardState.collapsed = false;
    bodyEl.classList.remove('hidden');
    caretEl.textContent = '▾';
    updateModeButtons();

    if (validMode === 'decomp') {
      showDecompLayer();
    } else if (kwInfo.isAbstract) {
      cardState.fetchDone = true;
      cardState.fetchReason = kwInfo.reason || 'abstract_word';
      showNoPhotoNote('Từ trừu tượng — bấm 🧩 Chiết tự để xem cấu tạo chữ');
    } else {
      const working = getWorkingImages();
      if (working.length > 0) {
        tryRenderCurrentWebImage();
      } else {
        showLoadingPlaceholder('Đang tải ảnh thật...');
      }
      triggerWebFetchIfNeeded();
    }

    hostAdapter.onModeChange?.(validMode);
  }

  function nextImage() {
    if (cardState.mode !== 'web') return;
    const working = getWorkingImages();
    if (working.length < 2) return;
    cardState.currentIdx = (cardState.currentIdx + 1) % working.length;
    tryRenderCurrentWebImage();
  }

  toggleHead.addEventListener('click', () => {
    cardState.collapsed = bodyEl.classList.toggle('hidden');
    caretEl.textContent = cardState.collapsed ? '▸' : '▾';
  });

  btnWeb.addEventListener('click', () => setMode('web'));
  btnDecomp.addEventListener('click', () => setMode('decomp'));
  btnNextImg.addEventListener('click', () => nextImage());

  // Mount initial mode immediately
  setMode(initialMode);

  return {
    setMode,
    nextImage,
    destroy() {
      cleanupSessionTimers(session);
      if (session.abortController) {
        try {
          session.abortController.abort();
        } catch {
          // Ignore
        }
      }
    },
    getState() {
      return {
        mode: cardState.mode,
        collapsed: cardState.collapsed,
        webImageCount: getWorkingImages().length,
        showingRealPhoto: cardState.showingRealPhoto,
        fetchDone: cardState.fetchDone,
      };
    },
  };
}

/**
 * Mounts a zero-spoiler visual image for the `image_guess` ("Nhìn ảnh đoán từ") quiz:
 *   - 0ms immediate render of `blindClueSvg` (never leaks the answer).
 *   - Asynchronously upgrades to a verified real photo (direct-first -> proxy -> full -> next candidate,
 *     with 6-second load watchdog) while hiding any caption/filename that could leak the answer.
 *   - Never leaves a broken `<img>` in the DOM.
 *
 * @param {HTMLElement} slotEl
 * @param {object} wordObj
 * @param {string} blindClueSvg
 * @param {object} [options] - { shouldTryWebImage, fetchWebImages, workerUrl }
 * @returns {{ destroy: () => void } | null}
 */
export function mountQuizVisualImage(slotEl, wordObj, blindClueSvg, options = {}) {
  if (!slotEl || typeof slotEl.ownerDocument === 'undefined') return null;
  const doc = slotEl.ownerDocument;
  const session = getNextContainerSession(slotEl);

  const safeSvg = isSafeSvgMarkup(blindClueSvg) ? blindClueSvg : buildBlindPlaceholderSvg();
  const fetchFn = typeof options.fetchWebImages === 'function'
    ? options.fetchWebImages
    : fetchWebImagesForWord;
  const workerUrl = String(options.workerUrl || '').trim();

  slotEl.textContent = '';
  const svgWrap = createEl(doc, 'div', 'v3-quiz-visual-svg');
  svgWrap.innerHTML = safeSvg;
  const photoWrap = createEl(doc, 'div', 'v3-quiz-visual-photo hidden');
  slotEl.appendChild(svgWrap);
  slotEl.appendChild(photoWrap);

  const shouldTry = options.shouldTryWebImage !== false && !buildImageSearchKeywords(wordObj).isAbstract;

  if (shouldTry) {
    (async () => {
      try {
        const candidates = [];
        const r2Cand = buildR2VocabImageCandidate(wordObj, workerUrl);
        if (r2Cand && hasAnyValidUrl(r2Cand)) {
          candidates.push(r2Cand);
        }
        const res = await fetchFn(wordObj, {
          signal: session.abortController?.signal,
          maxImages: 3,
          workerUrl,
        });
        if (!isSessionActive(slotEl, session)) return;
        if (Array.isArray(res?.images)) {
          for (const img of res.images) {
            if (hasAnyValidUrl(img)) candidates.push(img);
          }
        }
        if (candidates.length === 0) return;

        const tryLoadAt = (idx) => {
          if (!isSessionActive(slotEl, session) || idx >= candidates.length) return;
          const item = candidates[idx];
          const urlChain = buildCandidateUrlChain(item, workerUrl);
          if (urlChain.length === 0) {
            tryLoadAt(idx + 1);
            return;
          }

          loadImgWithFallbackChain(doc, slotEl, session, urlChain, {
            className: 'v3-quiz-real-img',
            // Deliberately generic alt text so screen readers / tooltips never leak the answer
            alt: 'Hình ảnh câu hỏi đoán từ',
            onSuccess(img) {
              if (!isSessionActive(slotEl, session)) return;
              photoWrap.textContent = '';
              photoWrap.appendChild(img);

              // Blind attribution badge ONLY — hides title/caption so the answer is never leaked
              const badge = createEl(doc, 'div', 'v3-quiz-photo-badge');
              badge.textContent = '📷 Ảnh thực tế (đã ẩn chú thích đáp án)';
              photoWrap.appendChild(badge);

              svgWrap.classList.add('hidden');
              photoWrap.classList.remove('hidden');
            },
            onAllFailed() {
              tryLoadAt(idx + 1);
            },
          });
        };

        tryLoadAt(0);
      } catch {
        // Keep blindClueSvg smoothly on any error
      }
    })();
  }

  return {
    destroy() {
      cleanupSessionTimers(session);
      if (session.abortController) {
        try {
          session.abortController.abort();
        } catch {
          // Ignore
        }
      }
    },
  };
}
