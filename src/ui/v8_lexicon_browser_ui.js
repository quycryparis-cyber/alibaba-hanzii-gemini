/**
 * Tier 1 (0-Token) — HanCidian v8.0.0 Idioms & Colloquial 2027 Lexicon Explorers
 * Pure ES Module · 0 external dependencies · 100% XSS-safe DOM creation (textContent only).
 *
 * Exports:
 *  - `V8_EXPLORER_PAGE_SIZE` (24)
 *  - `IDIOM_CATEGORIES`
 *  - `IDIOM_TONES`
 *  - `COLLOQUIAL_2027_CATEGORIES`
 *  - `renderIdiomsExplorer(mountEl, hostAdapter = {})`
 *  - `renderColloquial2027Explorer(mountEl, hostAdapter = {})`
 */

import { buildR2VocabImageUrl } from '../services/web_image_loader.js';

export const V8_EXPLORER_PAGE_SIZE = 24;

export const IDIOM_CATEGORIES = Object.freeze([
  { id: 'all', label: 'Tất cả' },
  { id: 'cuoc_song', label: 'Cuộc sống' },
  { id: 'hoc_tap', label: 'Học tập' },
  { id: 'cong_viec', label: 'Công việc' },
  { id: 'triet_ly', label: 'Triết lý' },
  { id: 'tinh_cam', label: 'Tình cảm' },
  { id: 'thien_nhien', label: 'Thiên nhiên' },
  { id: 'tinh_cach', label: 'Tính cách' },
  { id: 'lich_su', label: 'Lịch sử' },
]);

export const IDIOM_TONES = Object.freeze([
  { id: 'all', label: 'Tất cả sắc thái' },
  { id: 'praise', label: 'Khen ngợi 褒义' },
  { id: 'criticism', label: 'Phê phán 贬义' },
  { id: 'neutral', label: 'Trung tính' },
]);

export const COLLOQUIAL_2027_CATEGORIES = Object.freeze([
  { id: 'all', label: 'Tất cả' },
  { id: 'doi_song', label: 'Đời sống' },
  { id: 'genz_2027', label: 'Gen Z & Hot 2027' },
  { id: 'cong_so', label: 'Công sở' },
  { id: 'cong_nghe_ai_2027', label: 'AI & Công nghệ 2027' },
  { id: 'mua_sam_am_thuc', label: 'Mua sắm & Ẩm thực' },
  { id: 'tinh_cam_quan_he', label: 'Tình cảm & Quan hệ' },
  { id: 'cam_xuc_thai_do', label: 'Cảm xúc & Thái độ' },
  { id: 'giao_tiep_cua_mieng', label: 'Câu cửa miệng' },
  { id: 'giao_thong_nha_o', label: 'Đi lại & Nhà ở' },
  { id: 'hoc_duong_thi_cu', label: 'Học đường & Thi cử' },
  { id: 'giai_tri_game', label: 'Giải trí & Game' },
  { id: 'suc_khoe_the_thao', label: 'Sức khỏe & Thể thao' },
]);

const IDIOM_CAT_LABELS = new Map(IDIOM_CATEGORIES.map((c) => [c.id, c.label]));
const COLLOQ_CAT_LABELS = new Map(COLLOQUIAL_2027_CATEGORIES.map((c) => [c.id, c.label]));

const mountedExplorerMap = new WeakMap();

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text, maxLen = 88) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
}

/**
 * Generates an instant 0ms offline SVG fallback data URI for any lexicon card
 * when offline or if an image load fails.
 */
function buildOfflineCardSvgUri(word, badgeLabel = 'HanCidian', accentColor = '#0D9488') {
  const safeWord = escapeXml(truncateText(word || '汉典', 12));
  const safeBadge = escapeXml(truncateText(badgeLabel || 'HanCidian', 20));
  const fontSize = safeWord.length >= 6 ? 26 : (safeWord.length >= 4 ? 32 : 40);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200">` +
    `<rect x="0" y="0" width="320" height="200" rx="14" fill="#0F172A"/>` +
    `<rect x="6" y="6" width="308" height="188" rx="10" fill="none" stroke="${accentColor}" stroke-opacity="0.48" stroke-width="1.5"/>` +
    `<rect x="14" y="14" width="128" height="22" rx="11" fill="${accentColor}" fill-opacity="0.22"/>` +
    `<text x="78" y="29" text-anchor="middle" fill="#FCD34D" font-size="11" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">${safeBadge}</text>` +
    `<text x="160" y="114" text-anchor="middle" fill="#F1F5F9" font-size="${fontSize}" font-family="Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif" font-weight="700">${safeWord}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function attachExplorerR2Image(imgEl, item, workerUrl, badgeLabel, accentColor) {
  const fallbackUri = buildOfflineCardSvgUri(item.w, badgeLabel, accentColor);
  const r2Url = buildR2VocabImageUrl(item.w, workerUrl);
  imgEl.alt = `${item.w}${item.vi ? ` - ${truncateText(item.vi, 60)}` : ''}`;
  imgEl.loading = 'lazy';
  imgEl.decoding = 'async';
  imgEl.referrerPolicy = 'no-referrer';

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (r2Url && !isOffline) {
    imgEl.onerror = () => {
      imgEl.onerror = null;
      imgEl.src = fallbackUri;
    };
    imgEl.src = r2Url;
  } else {
    imgEl.src = fallbackUri;
  }
}

function normalizeTextForMatch(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function countItemSenses(item) {
  if (!item || !Array.isArray(item.pos_defs)) return 1;
  let total = 0;
  for (const grp of item.pos_defs) {
    if (Array.isArray(grp?.items)) total += grp.items.length;
  }
  return Math.max(1, total);
}

/**
 * Normalizes catalog responses from either paginated `{ items, total, totalPages, page }`
 * objects or raw item arrays (with graceful client-side pagination fallback).
 */
function normalizeCatalogResult(raw, { page, pageSize, filterFn }) {
  if (!raw) {
    return { ready: false, items: [], total: 0, totalPages: 1, page: 1, totalAll: 0 };
  }
  if (Array.isArray(raw)) {
    const filtered = typeof filterFn === 'function' ? raw.filter(filterFn) : raw;
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const start = (safePage - 1) * pageSize;
    return {
      ready: true,
      items: filtered.slice(start, start + pageSize),
      total,
      totalPages,
      page: safePage,
      totalAll: raw.length,
    };
  }
  if (typeof raw === 'object') {
    const list = Array.isArray(raw.items)
      ? raw.items
      : (Array.isArray(raw.entries) ? raw.entries : []);
    const ready = raw.ready !== false && raw.loaded !== false;
    const total = Number.isFinite(Number(raw.total)) ? Number(raw.total) : list.length;
    const totalPages = Number.isFinite(Number(raw.totalPages))
      ? Math.max(1, Number(raw.totalPages))
      : Math.max(1, Math.ceil(total / pageSize));
    const safePage = Number.isFinite(Number(raw.page))
      ? Math.max(1, Math.min(Number(raw.page), totalPages))
      : Math.max(1, Math.min(page, totalPages));
    const totalAll = Number.isFinite(Number(raw.totalAll))
      ? Number(raw.totalAll)
      : (Number.isFinite(Number(raw.totalCatalog)) ? Number(raw.totalCatalog) : total);
    return {
      ready,
      items: list,
      total,
      totalPages,
      page: safePage,
      totalAll,
      curatedTotal: Number(raw.curatedTotal || 0),
    };
  }
  return { ready: false, items: [], total: 0, totalPages: 1, page: 1, totalAll: 0 };
}

function getToneMeta(tone) {
  if (tone === 'praise') return { cls: 'tone-praise', label: 'Khen ngợi 褒义' };
  if (tone === 'criticism') return { cls: 'tone-criticism', label: 'Phê phán 贬义' };
  return { cls: 'tone-neutral', label: 'Trung tính' };
}

function buildPaginationBar(doc, { page, totalPages, total, pageSize, onPageChange }) {
  const bar = createEl(doc, 'div', 'v8-explorer-pager');
  const start = total > 0 ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(total, page * pageSize);

  const summary = createEl(
    doc,
    'span',
    'v8-pager-summary',
    total > 0
      ? `Hiển thị ${start.toLocaleString('vi-VN')}–${end.toLocaleString('vi-VN')} / ${total.toLocaleString('vi-VN')} mục`
      : '0 mục phù hợp',
  );
  bar.appendChild(summary);

  const controls = createEl(doc, 'div', 'v8-pager-controls');

  const firstBtn = createEl(doc, 'button', 'v8-page-btn', '«');
  firstBtn.type = 'button';
  firstBtn.title = 'Trang đầu';
  firstBtn.disabled = page <= 1;
  firstBtn.addEventListener('click', () => onPageChange(1));

  const prevBtn = createEl(doc, 'button', 'v8-page-btn', '‹ Trước');
  prevBtn.type = 'button';
  prevBtn.disabled = page <= 1;
  prevBtn.addEventListener('click', () => onPageChange(Math.max(1, page - 1)));

  const indicator = createEl(doc, 'span', 'v8-page-indicator', `Trang ${page} / ${totalPages}`);

  const nextBtn = createEl(doc, 'button', 'v8-page-btn', 'Sau ›');
  nextBtn.type = 'button';
  nextBtn.disabled = page >= totalPages;
  nextBtn.addEventListener('click', () => onPageChange(Math.min(totalPages, page + 1)));

  const lastBtn = createEl(doc, 'button', 'v8-page-btn', '»');
  lastBtn.type = 'button';
  lastBtn.title = 'Trang cuối';
  lastBtn.disabled = page >= totalPages;
  lastBtn.addEventListener('click', () => onPageChange(totalPages));

  controls.appendChild(firstBtn);
  controls.appendChild(prevBtn);
  controls.appendChild(indicator);
  controls.appendChild(nextBtn);
  controls.appendChild(lastBtn);
  bar.appendChild(controls);

  return bar;
}

// ============================================================================
// 1. IDIOMS EXPLORER (5.808 THÀNH NGỮ)
// ============================================================================

/**
 * Renders the searchable, filterable **🏮 Từ điển Thành ngữ (5.808 thành ngữ)** panel.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ getIdiomsCatalog, openWordDetail, speakChinese, workerUrl, initialQuery, initialCat, initialTone }`
 * @returns {{ refresh: () => void, setFilter: (patch: object) => void, destroy: () => void, getState: () => object } | null}
 */
export function renderIdiomsExplorer(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;

  const prev = mountedExplorerMap.get(mountEl);
  if (prev && typeof prev.destroy === 'function') prev.destroy();

  let destroyed = false;
  let searchTimer = null;
  let renderSeq = 0;

  const state = {
    query: String(hostAdapter.initialQuery || '').trim(),
    cat: String(hostAdapter.initialCat || 'all'),
    tone: String(hostAdapter.initialTone || 'all'),
    page: 1,
    pageSize: Number(hostAdapter.pageSize) || V8_EXPLORER_PAGE_SIZE,
    totalAll: 5808,
  };

  const workerUrl = String(hostAdapter.workerUrl || '').trim();

  mountEl.textContent = '';
  const shell = createEl(doc, 'section', 'v8-explorer-shell v8-idioms-explorer');
  shell.setAttribute('data-v8-explorer', 'idioms');

  // Hero Header
  const hero = createEl(doc, 'div', 'v8-explorer-hero v8-idiom-hero');
  const heroCopy = createEl(doc, 'div', 'v8-explorer-hero-copy');
  const titleEl = createEl(doc, 'h2', 'v8-explorer-title', '🏮 Từ điển Thành ngữ (5.808 thành ngữ)');
  const subEl = createEl(
    doc,
    'p',
    'v8-explorer-sub',
    'Tra cứu thành ngữ tiếng Trung kèm nghĩa đen, nghĩa bóng, sắc thái khen/chê, điển tích và 10+ ví dụ thực tế cho từng nghĩa.',
  );
  heroCopy.appendChild(titleEl);
  heroCopy.appendChild(subEl);

  const heroBadges = createEl(doc, 'div', 'v8-explorer-hero-badges');
  heroBadges.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', '10+ ví dụ/nghĩa'));
  heroBadges.appendChild(createEl(doc, 'span', 'hc-ex-badge', 'Ảnh WebP R2 100%'));
  hero.appendChild(heroCopy);
  hero.appendChild(heroBadges);
  shell.appendChild(hero);

  // Controls: Search + Category Pills + Tone Filter
  const controls = createEl(doc, 'div', 'v8-explorer-controls');

  const searchRow = createEl(doc, 'div', 'v8-explorer-search-row');
  const searchInput = doc.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'v8-explorer-search-input';
  searchInput.placeholder = '🔍 Tìm thành ngữ theo chữ Hán, Pinyin, Hán Việt hoặc nghĩa tiếng Việt...';
  searchInput.value = state.query;
  searchInput.setAttribute('aria-label', 'Tìm thành ngữ');

  const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm v8-search-clear-btn', '✕ Xóa lọc');
  clearBtn.type = 'button';
  clearBtn.classList.toggle('hidden', !state.query && state.cat === 'all' && state.tone === 'all');

  searchRow.appendChild(searchInput);
  searchRow.appendChild(clearBtn);
  controls.appendChild(searchRow);

  // Category pills
  const catRow = createEl(doc, 'div', 'v8-explorer-pills');
  catRow.setAttribute('role', 'group');
  catRow.setAttribute('aria-label', 'Chủ đề thành ngữ');
  const catBtns = new Map();
  for (const cat of IDIOM_CATEGORIES) {
    const btn = createEl(
      doc,
      'button',
      `v8-filter-pill${state.cat === cat.id ? ' active' : ''}`,
      cat.label,
    );
    btn.type = 'button';
    btn.dataset.cat = cat.id;
    btn.setAttribute('aria-pressed', state.cat === cat.id ? 'true' : 'false');
    btn.addEventListener('click', () => {
      if (state.cat === cat.id) return;
      state.cat = cat.id;
      state.page = 1;
      syncFilterButtons();
      renderPage();
    });
    catBtns.set(cat.id, btn);
    catRow.appendChild(btn);
  }
  controls.appendChild(catRow);

  // Tone filter pills
  const toneRow = createEl(doc, 'div', 'v8-explorer-pills v8-tone-pills');
  toneRow.setAttribute('role', 'group');
  toneRow.setAttribute('aria-label', 'Sắc thái thành ngữ');
  const toneBtns = new Map();
  for (const tone of IDIOM_TONES) {
    const btn = createEl(
      doc,
      'button',
      `v8-filter-pill v8-tone-pill${tone.id !== 'all' ? ` tone-${tone.id}` : ''}${state.tone === tone.id ? ' active' : ''}`,
      tone.label,
    );
    btn.type = 'button';
    btn.dataset.tone = tone.id;
    btn.setAttribute('aria-pressed', state.tone === tone.id ? 'true' : 'false');
    btn.addEventListener('click', () => {
      if (state.tone === tone.id) return;
      state.tone = tone.id;
      state.page = 1;
      syncFilterButtons();
      renderPage();
    });
    toneBtns.set(tone.id, btn);
    toneRow.appendChild(btn);
  }
  controls.appendChild(toneRow);
  shell.appendChild(controls);

  const gridEl = createEl(doc, 'div', 'v8-explorer-grid');
  const pagerSlot = createEl(doc, 'div', 'v8-explorer-pager-slot');
  shell.appendChild(gridEl);
  shell.appendChild(pagerSlot);
  mountEl.appendChild(shell);

  function syncFilterButtons() {
    for (const [id, b] of catBtns.entries()) {
      const on = id === state.cat;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    for (const [id, b] of toneBtns.entries()) {
      const on = id === state.tone;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    clearBtn.classList.toggle('hidden', !state.query && state.cat === 'all' && state.tone === 'all');
  }

  searchInput.addEventListener('input', () => {
    const nextVal = searchInput.value;
    if (searchTimer !== null) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      state.query = nextVal.trim();
      state.page = 1;
      syncFilterButtons();
      renderPage();
    }, 120);
  });

  clearBtn.addEventListener('click', () => {
    state.query = '';
    state.cat = 'all';
    state.tone = 'all';
    state.page = 1;
    searchInput.value = '';
    syncFilterButtons();
    renderPage();
  });

  function buildIdiomCard(item) {
    const card = createEl(doc, 'article', 'v8-lex-card v8-idiom-card');
    card.dataset.word = item.w || '';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Mở chi tiết thành ngữ ${item.w || ''}`);

    const openDetail = () => {
      if (item.w) hostAdapter?.openWordDetail?.(item.w);
    };
    card.addEventListener('click', openDetail);
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openDetail();
      }
    });

    // R2 WebP thumbnail frame (keep unobstructed so baked-in WebP tags stay crisp)
    const thumbWrap = createEl(doc, 'div', 'v8-lex-thumb-wrap');
    const img = doc.createElement('img');
    img.className = 'v8-lex-thumb';
    attachExplorerR2Image(img, item, workerUrl, 'Thành ngữ 成语', '#D97706');
    thumbWrap.appendChild(img);
    card.appendChild(thumbWrap);

    // Body
    const body = createEl(doc, 'div', 'v8-lex-card-body');
    const toneMeta = getToneMeta(item.tone);
    const badgeRow = createEl(doc, 'div', 'v8-lex-thumb-badges');
    badgeRow.appendChild(createEl(doc, 'span', `v8-tone-badge ${toneMeta.cls}`, toneMeta.label));
    const catLabel = IDIOM_CAT_LABELS.get(item.cat) || '';
    if (catLabel) {
      badgeRow.appendChild(createEl(doc, 'span', 'v8-cat-badge', catLabel));
    }
    body.appendChild(badgeRow);
    const headRow = createEl(doc, 'div', 'v8-lex-head-row');

    const headwordWrap = createEl(doc, 'div', 'v8-lex-headword-wrap');
    headwordWrap.appendChild(createEl(doc, 'span', 'v8-lex-hanzi', item.w || ''));
    if (item.tr && item.tr !== item.w) {
      headwordWrap.appendChild(createEl(doc, 'span', 'v8-lex-trad', `繁 ${item.tr}`));
    }
    headRow.appendChild(headwordWrap);

    const spkBtn = createEl(doc, 'button', 'ex-spk-btn v8-lex-spk-btn', '🔊');
    spkBtn.type = 'button';
    spkBtn.title = `Nghe phát âm ${item.w || ''}`;
    spkBtn.setAttribute('aria-label', `Nghe phát âm ${item.w || ''}`);
    spkBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (item.w) hostAdapter?.speakChinese?.(item.w);
    });
    headRow.appendChild(spkBtn);
    body.appendChild(headRow);

    if (item.py || item.hv) {
      const phonRow = createEl(doc, 'div', 'v8-lex-phonetic');
      if (item.py) phonRow.appendChild(createEl(doc, 'span', 'v8-lex-py vp-py', item.py));
      if (item.hv) phonRow.appendChild(createEl(doc, 'span', 'v8-lex-hv vp-sinovi', `[${item.hv}]`));
      body.appendChild(phonRow);
    }

    // Literal + figurative meaning preview
    const literal = String(item.literal_vi || '').trim();
    const fig = String(item.fig_vi || '').trim();
    const fallbackVi = String(item.vi || '').trim();

    if (literal && fig && literal.toLowerCase() !== fig.toLowerCase()) {
      const litEl = createEl(doc, 'div', 'v8-lex-meaning-line vp-vi');
      litEl.appendChild(createEl(doc, 'span', 'v8-meaning-label', 'Nghĩa đen: '));
      litEl.appendChild(createEl(doc, 'span', '', truncateText(literal, 72)));
      body.appendChild(litEl);

      const figEl = createEl(doc, 'div', 'v8-lex-meaning-line v8-meaning-fig vp-vi');
      figEl.appendChild(createEl(doc, 'span', 'v8-meaning-label', 'Nghĩa bóng: '));
      figEl.appendChild(createEl(doc, 'span', '', truncateText(fig, 84)));
      body.appendChild(figEl);
    } else if (fig || literal || fallbackVi) {
      body.appendChild(createEl(doc, 'div', 'v8-lex-meaning vp-vi', truncateText(fig || literal || fallbackVi, 110)));
    }

    if (item.origin_hint) {
      body.appendChild(createEl(doc, 'div', 'v8-lex-hint', `📜 ${truncateText(item.origin_hint, 68)}`));
    }

    const footer = createEl(doc, 'div', 'v8-lex-card-foot');
    const senseCount = countItemSenses(item);
    footer.appendChild(
      createEl(
        doc,
        'span',
        'hc-ex-badge hc-ex-badge-gold',
        senseCount > 1 ? `${senseCount} nghĩa · 10+ ví dụ/nghĩa` : '10+ ví dụ/nghĩa',
      ),
    );
    footer.appendChild(createEl(doc, 'span', 'v8-lex-open-cta', 'Chi tiết →'));
    body.appendChild(footer);

    card.appendChild(body);
    return card;
  }

  async function renderPage() {
    if (destroyed) return;
    const seq = ++renderSeq;
    const fetcher = typeof hostAdapter?.getIdiomsCatalog === 'function' ? hostAdapter.getIdiomsCatalog : null;

    if (!fetcher) {
      gridEl.textContent = '';
      pagerSlot.textContent = '';
      const loadingBox = createEl(doc, 'div', 'v8-explorer-empty card');
      loadingBox.appendChild(createEl(doc, 'p', '', '⏳ Đang nạp kho 5.808 Thành ngữ Trung–Việt...'));
      gridEl.appendChild(loadingBox);
      return;
    }

    try {
      const rawRes = await Promise.resolve(
        fetcher({
          query: state.query,
          cat: state.cat,
          tone: state.tone,
          page: state.page,
          pageSize: state.pageSize,
        }),
      );
      if (destroyed || seq !== renderSeq) return;

      const normQ = normalizeTextForMatch(state.query);
      const result = normalizeCatalogResult(rawRes, {
        page: state.page,
        pageSize: state.pageSize,
        filterFn: (it) => {
          if (!it) return false;
          if (state.cat !== 'all' && it.cat !== state.cat) return false;
          if (state.tone !== 'all' && it.tone !== state.tone) return false;
          if (!normQ) return true;
          const hay = normalizeTextForMatch(
            `${it.w || ''} ${it.tr || ''} ${it.py || ''} ${it.hv || ''} ${it.vi || ''} ${it.literal_vi || ''} ${it.fig_vi || ''}`,
          );
          return hay.includes(normQ);
        },
      });

      if (result.totalAll > 0 && state.cat === 'all' && state.tone === 'all' && !state.query) {
        state.totalAll = result.totalAll;
        titleEl.textContent = `🏮 Từ điển Thành ngữ (${state.totalAll.toLocaleString('vi-VN')} thành ngữ)`;
      }

      gridEl.textContent = '';
      pagerSlot.textContent = '';

      if (!result.ready) {
        const loadingBox = createEl(doc, 'div', 'v8-explorer-empty card');
        loadingBox.appendChild(createEl(doc, 'p', '', '⏳ Đang tải kho Thành ngữ (5.808 mục)...'));
        const retryBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Tải lại');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => renderPage());
        loadingBox.appendChild(retryBtn);
        gridEl.appendChild(loadingBox);
        return;
      }

      if (result.items.length === 0) {
        const emptyBox = createEl(doc, 'div', 'v8-explorer-empty card');
        emptyBox.appendChild(createEl(doc, 'p', '', 'Không tìm thấy thành ngữ nào khớp bộ lọc hiện tại.'));
        const resetBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Hiện tất cả thành ngữ');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', () => {
          state.query = '';
          state.cat = 'all';
          state.tone = 'all';
          state.page = 1;
          searchInput.value = '';
          syncFilterButtons();
          renderPage();
        });
        emptyBox.appendChild(resetBtn);
        gridEl.appendChild(emptyBox);
        return;
      }

      const frag = typeof doc.createDocumentFragment === 'function' ? doc.createDocumentFragment() : gridEl;
      for (const item of result.items) {
        frag.appendChild(buildIdiomCard(item));
      }
      if (frag !== gridEl) gridEl.appendChild(frag);

      pagerSlot.appendChild(
        buildPaginationBar(doc, {
          page: result.page,
          totalPages: result.totalPages,
          total: result.total,
          pageSize: state.pageSize,
          onPageChange: (nextPage) => {
            state.page = nextPage;
            renderPage();
            shell.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          },
        }),
      );
    } catch {
      if (destroyed || seq !== renderSeq) return;
      gridEl.textContent = '';
      const errBox = createEl(doc, 'div', 'v8-explorer-empty card');
      errBox.appendChild(createEl(doc, 'p', '', 'Không thể nạp danh sách thành ngữ lúc này.'));
      const retryBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Thử lại');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => renderPage());
      errBox.appendChild(retryBtn);
      gridEl.appendChild(errBox);
    }
  }

  const controller = {
    refresh() {
      renderPage();
    },
    setFilter(patch = {}) {
      if (patch.query !== undefined) {
        state.query = String(patch.query).trim();
        searchInput.value = state.query;
      }
      if (patch.cat !== undefined) state.cat = String(patch.cat || 'all');
      if (patch.tone !== undefined) state.tone = String(patch.tone || 'all');
      state.page = Number(patch.page) || 1;
      syncFilterButtons();
      renderPage();
    },
    getState() {
      return { ...state };
    },
    destroy() {
      destroyed = true;
      if (searchTimer !== null) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      if (mountedExplorerMap.get(mountEl) === controller) {
        mountedExplorerMap.delete(mountEl);
      }
    },
  };

  mountedExplorerMap.set(mountEl, controller);
  renderPage();
  return controller;
}

// ============================================================================
// 2. COLLOQUIAL 2027 EXPLORER (2.034 MỤC KHẨU NGỮ)
// ============================================================================

/**
 * Renders the searchable, filterable **💬 Khẩu ngữ Trung Quốc 2027 (2.034 mục)** panel.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ getColloquial2027Catalog, openWordDetail, speakChinese, workerUrl, initialQuery, initialCat, initialCuratedOnly }`
 * @returns {{ refresh: () => void, setFilter: (patch: object) => void, destroy: () => void, getState: () => object } | null}
 */
export function renderColloquial2027Explorer(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;

  const prev = mountedExplorerMap.get(mountEl);
  if (prev && typeof prev.destroy === 'function') prev.destroy();

  let destroyed = false;
  let searchTimer = null;
  let renderSeq = 0;

  const state = {
    query: String(hostAdapter.initialQuery || '').trim(),
    cat: String(hostAdapter.initialCat || 'all'),
    curatedOnly: hostAdapter.initialCuratedOnly !== undefined ? Boolean(hostAdapter.initialCuratedOnly) : true,
    page: 1,
    pageSize: Number(hostAdapter.pageSize) || V8_EXPLORER_PAGE_SIZE,
    totalAll: 2034,
    curatedTotal: 700,
  };

  const workerUrl = String(hostAdapter.workerUrl || '').trim();

  mountEl.textContent = '';
  const shell = createEl(doc, 'section', 'v8-explorer-shell v8-colloquial-explorer');
  shell.setAttribute('data-v8-explorer', 'colloquial_2027');

  // Hero Header
  const hero = createEl(doc, 'div', 'v8-explorer-hero v8-colloquial-hero');
  const heroCopy = createEl(doc, 'div', 'v8-explorer-hero-copy');
  const titleEl = createEl(doc, 'h2', 'v8-explorer-title', '💬 Khẩu ngữ Trung Quốc 2027 (2.034 mục)');
  const subEl = createEl(
    doc,
    'p',
    'v8-explorer-sub',
    'Tiếng Trung đời sống bản xứ, Gen Z, công sở, AI & kinh tế số cập nhật đến 2027 — kèm văn viết tương đương và lưu ý ngữ cảnh.',
  );
  heroCopy.appendChild(titleEl);
  heroCopy.appendChild(subEl);

  const heroBadges = createEl(doc, 'div', 'v8-explorer-hero-badges');
  heroBadges.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', '🆕 Cập nhật 2027'));
  heroBadges.appendChild(createEl(doc, 'span', 'hc-ex-badge', 'Ảnh WebP R2 100%'));
  hero.appendChild(heroCopy);
  hero.appendChild(heroBadges);
  shell.appendChild(hero);

  // Controls: Search + Curated Toggle + 12 Category Pills
  const controls = createEl(doc, 'div', 'v8-explorer-controls');

  const searchRow = createEl(doc, 'div', 'v8-explorer-search-row');
  const searchInput = doc.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'v8-explorer-search-input';
  searchInput.placeholder = '🔍 Tìm khẩu ngữ 2027 theo chữ Hán, Pinyin, tiếng Việt (vd: 内卷, 搭子, 靠谱, 大模型)...';
  searchInput.value = state.query;
  searchInput.setAttribute('aria-label', 'Tìm khẩu ngữ Trung Quốc 2027');

  const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm v8-search-clear-btn', '✕ Xóa lọc');
  clearBtn.type = 'button';
  clearBtn.classList.toggle('hidden', !state.query && state.cat === 'all');

  searchRow.appendChild(searchInput);
  searchRow.appendChild(clearBtn);
  controls.appendChild(searchRow);

  // Mode toggle: Curated 700 vs All 2,034
  const scopeRow = createEl(doc, 'div', 'v8-explorer-scope-row');
  scopeRow.setAttribute('role', 'group');
  scopeRow.setAttribute('aria-label', 'Phạm vi khẩu ngữ');

  const btnCurated = createEl(
    doc,
    'button',
    `v8-scope-btn${state.curatedOnly ? ' active' : ''}`,
    `⭐ Chọn lọc 2027 (${state.curatedTotal})`,
  );
  btnCurated.type = 'button';
  btnCurated.setAttribute('aria-pressed', state.curatedOnly ? 'true' : 'false');

  const btnAll = createEl(
    doc,
    'button',
    `v8-scope-btn${!state.curatedOnly ? ' active' : ''}`,
    `Tất cả khẩu ngữ (${state.totalAll.toLocaleString('vi-VN')})`,
  );
  btnAll.type = 'button';
  btnAll.setAttribute('aria-pressed', !state.curatedOnly ? 'true' : 'false');

  btnCurated.addEventListener('click', () => {
    if (state.curatedOnly) return;
    state.curatedOnly = true;
    state.page = 1;
    syncFilterButtons();
    renderPage();
  });

  btnAll.addEventListener('click', () => {
    if (!state.curatedOnly) return;
    state.curatedOnly = false;
    state.page = 1;
    syncFilterButtons();
    renderPage();
  });

  scopeRow.appendChild(btnCurated);
  scopeRow.appendChild(btnAll);
  controls.appendChild(scopeRow);

  // 12 Category Pills
  const catRow = createEl(doc, 'div', 'v8-explorer-pills');
  catRow.setAttribute('role', 'group');
  catRow.setAttribute('aria-label', 'Chủ đề khẩu ngữ 2027');
  const catBtns = new Map();
  for (const cat of COLLOQUIAL_2027_CATEGORIES) {
    const btn = createEl(
      doc,
      'button',
      `v8-filter-pill${state.cat === cat.id ? ' active' : ''}`,
      cat.label,
    );
    btn.type = 'button';
    btn.dataset.cat = cat.id;
    btn.setAttribute('aria-pressed', state.cat === cat.id ? 'true' : 'false');
    btn.addEventListener('click', () => {
      if (state.cat === cat.id) return;
      state.cat = cat.id;
      state.page = 1;
      syncFilterButtons();
      renderPage();
    });
    catBtns.set(cat.id, btn);
    catRow.appendChild(btn);
  }
  controls.appendChild(catRow);
  shell.appendChild(controls);

  const gridEl = createEl(doc, 'div', 'v8-explorer-grid');
  const pagerSlot = createEl(doc, 'div', 'v8-explorer-pager-slot');
  shell.appendChild(gridEl);
  shell.appendChild(pagerSlot);
  mountEl.appendChild(shell);

  function syncFilterButtons() {
    btnCurated.classList.toggle('active', state.curatedOnly);
    btnCurated.setAttribute('aria-pressed', state.curatedOnly ? 'true' : 'false');
    btnAll.classList.toggle('active', !state.curatedOnly);
    btnAll.setAttribute('aria-pressed', !state.curatedOnly ? 'true' : 'false');

    for (const [id, b] of catBtns.entries()) {
      const on = id === state.cat;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    clearBtn.classList.toggle('hidden', !state.query && state.cat === 'all');
  }

  searchInput.addEventListener('input', () => {
    const nextVal = searchInput.value;
    if (searchTimer !== null) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchTimer = null;
      state.query = nextVal.trim();
      state.page = 1;
      syncFilterButtons();
      renderPage();
    }, 120);
  });

  clearBtn.addEventListener('click', () => {
    state.query = '';
    state.cat = 'all';
    state.page = 1;
    searchInput.value = '';
    syncFilterButtons();
    renderPage();
  });

  function buildColloquialCard(item) {
    const card = createEl(doc, 'article', 'v8-lex-card v8-colloquial-card');
    card.dataset.word = item.w || '';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Mở chi tiết khẩu ngữ ${item.w || ''}`);

    const openDetail = () => {
      if (item.w) hostAdapter?.openWordDetail?.(item.w);
    };
    card.addEventListener('click', openDetail);
    card.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openDetail();
      }
    });

    // R2 WebP thumbnail frame (keep unobstructed so baked-in WebP tags stay crisp)
    const thumbWrap = createEl(doc, 'div', 'v8-lex-thumb-wrap');
    const img = doc.createElement('img');
    img.className = 'v8-lex-thumb';
    const is2027 = String(item.year_tag || '').includes('2027');
    attachExplorerR2Image(img, item, workerUrl, is2027 ? 'Khẩu ngữ 2027' : 'Khẩu ngữ', '#0D9488');
    thumbWrap.appendChild(img);
    card.appendChild(thumbWrap);

    // Body
    const body = createEl(doc, 'div', 'v8-lex-card-body');
    const badgeRow = createEl(doc, 'div', 'v8-lex-thumb-badges');
    badgeRow.appendChild(
      createEl(
        doc,
        'span',
        `v8-year-badge${is2027 ? ' is-2027' : ''}`,
        is2027 ? '🆕 2027' : '💬 Khẩu ngữ',
      ),
    );
    if (item.register) {
      badgeRow.appendChild(createEl(doc, 'span', 'v8-register-badge', String(item.register)));
    }
    body.appendChild(badgeRow);
    const headRow = createEl(doc, 'div', 'v8-lex-head-row');

    const headwordWrap = createEl(doc, 'div', 'v8-lex-headword-wrap');
    headwordWrap.appendChild(createEl(doc, 'span', 'v8-lex-hanzi', item.w || ''));
    if (item.tr && item.tr !== item.w) {
      headwordWrap.appendChild(createEl(doc, 'span', 'v8-lex-trad', `繁 ${item.tr}`));
    }
    headRow.appendChild(headwordWrap);

    const spkBtn = createEl(doc, 'button', 'ex-spk-btn v8-lex-spk-btn', '🔊');
    spkBtn.type = 'button';
    spkBtn.title = `Nghe phát âm ${item.w || ''}`;
    spkBtn.setAttribute('aria-label', `Nghe phát âm ${item.w || ''}`);
    spkBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (item.w) hostAdapter?.speakChinese?.(item.w);
    });
    headRow.appendChild(spkBtn);
    body.appendChild(headRow);

    if (item.py || item.hv) {
      const phonRow = createEl(doc, 'div', 'v8-lex-phonetic');
      if (item.py) phonRow.appendChild(createEl(doc, 'span', 'v8-lex-py vp-py', item.py));
      if (item.hv) phonRow.appendChild(createEl(doc, 'span', 'v8-lex-hv vp-sinovi', `[${item.hv}]`));
      body.appendChild(phonRow);
    }

    if (item.vi) {
      body.appendChild(createEl(doc, 'div', 'v8-lex-meaning vp-vi', truncateText(item.vi, 110)));
    }

    if (item.formal_equiv) {
      const formalEl = createEl(doc, 'div', 'v8-lex-formal');
      formalEl.appendChild(createEl(doc, 'span', 'v8-meaning-label', 'Văn viết: '));
      formalEl.appendChild(createEl(doc, 'span', 'v8-formal-val', String(item.formal_equiv)));
      body.appendChild(formalEl);
    }

    if (item.usage_tip_vi) {
      body.appendChild(createEl(doc, 'div', 'v8-lex-hint', `💡 ${truncateText(item.usage_tip_vi, 78)}`));
    }

    const footer = createEl(doc, 'div', 'v8-lex-card-foot');
    const catLabel = COLLOQ_CAT_LABELS.get(item.cat) || '';
    if (catLabel) {
      footer.appendChild(createEl(doc, 'span', 'hc-ex-badge', catLabel));
    } else {
      footer.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', '10+ ví dụ/nghĩa'));
    }
    footer.appendChild(createEl(doc, 'span', 'v8-lex-open-cta', 'Chi tiết →'));
    body.appendChild(footer);

    card.appendChild(body);
    return card;
  }

  async function renderPage() {
    if (destroyed) return;
    const seq = ++renderSeq;
    const fetcher =
      typeof hostAdapter?.getColloquial2027Catalog === 'function'
        ? hostAdapter.getColloquial2027Catalog
        : null;

    if (!fetcher) {
      gridEl.textContent = '';
      pagerSlot.textContent = '';
      const loadingBox = createEl(doc, 'div', 'v8-explorer-empty card');
      loadingBox.appendChild(createEl(doc, 'p', '', '⏳ Đang nạp kho Khẩu ngữ Trung Quốc 2027 (2.034 mục)...'));
      gridEl.appendChild(loadingBox);
      return;
    }

    try {
      const rawRes = await Promise.resolve(
        fetcher({
          query: state.query,
          cat: state.cat,
          curatedOnly: state.curatedOnly,
          page: state.page,
          pageSize: state.pageSize,
        }),
      );
      if (destroyed || seq !== renderSeq) return;

      const normQ = normalizeTextForMatch(state.query);
      const result = normalizeCatalogResult(rawRes, {
        page: state.page,
        pageSize: state.pageSize,
        filterFn: (it) => {
          if (!it) return false;
          if (state.cat !== 'all' && it.cat !== state.cat) return false;
          if (state.curatedOnly && it.is_mined) return false;
          if (!normQ) return true;
          const hay = normalizeTextForMatch(
            `${it.w || ''} ${it.tr || ''} ${it.py || ''} ${it.hv || ''} ${it.vi || ''} ${it.formal_equiv || ''} ${it.usage_tip_vi || ''}`,
          );
          return hay.includes(normQ);
        },
      });

      if (result.totalAll > 0 && !state.curatedOnly && state.cat === 'all' && !state.query) {
        state.totalAll = result.totalAll;
        titleEl.textContent = `💬 Khẩu ngữ Trung Quốc 2027 (${state.totalAll.toLocaleString('vi-VN')} mục)`;
        btnAll.textContent = `Tất cả khẩu ngữ (${state.totalAll.toLocaleString('vi-VN')})`;
      }
      if (result.curatedTotal > 0) {
        state.curatedTotal = result.curatedTotal;
        btnCurated.textContent = `⭐ Chọn lọc 2027 (${state.curatedTotal.toLocaleString('vi-VN')})`;
      }

      gridEl.textContent = '';
      pagerSlot.textContent = '';

      if (!result.ready) {
        const loadingBox = createEl(doc, 'div', 'v8-explorer-empty card');
        loadingBox.appendChild(createEl(doc, 'p', '', '⏳ Đang tải kho Khẩu ngữ 2027 (2.034 mục)...'));
        const retryBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Tải lại');
        retryBtn.type = 'button';
        retryBtn.addEventListener('click', () => renderPage());
        loadingBox.appendChild(retryBtn);
        gridEl.appendChild(loadingBox);
        return;
      }

      if (result.items.length === 0) {
        const emptyBox = createEl(doc, 'div', 'v8-explorer-empty card');
        emptyBox.appendChild(
          createEl(
            doc,
            'p',
            '',
            state.curatedOnly
              ? 'Không tìm thấy mục nào trong bộ Chọn lọc 2027. Hãy thử chuyển sang "Tất cả khẩu ngữ".'
              : 'Không tìm thấy mục khẩu ngữ nào khớp bộ lọc hiện tại.',
          ),
        );
        const btnRow = createEl(doc, 'div', 'btn-row-tight');
        btnRow.style.justifyContent = 'center';
        if (state.curatedOnly) {
          const allBtn = createEl(doc, 'button', 'btn btn-coral-sm', 'Mở tất cả khẩu ngữ');
          allBtn.type = 'button';
          allBtn.addEventListener('click', () => {
            state.curatedOnly = false;
            state.page = 1;
            syncFilterButtons();
            renderPage();
          });
          btnRow.appendChild(allBtn);
        }
        const resetBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Xóa bộ lọc');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', () => {
          state.query = '';
          state.cat = 'all';
          state.page = 1;
          searchInput.value = '';
          syncFilterButtons();
          renderPage();
        });
        btnRow.appendChild(resetBtn);
        emptyBox.appendChild(btnRow);
        gridEl.appendChild(emptyBox);
        return;
      }

      const frag = typeof doc.createDocumentFragment === 'function' ? doc.createDocumentFragment() : gridEl;
      for (const item of result.items) {
        frag.appendChild(buildColloquialCard(item));
      }
      if (frag !== gridEl) gridEl.appendChild(frag);

      pagerSlot.appendChild(
        buildPaginationBar(doc, {
          page: result.page,
          totalPages: result.totalPages,
          total: result.total,
          pageSize: state.pageSize,
          onPageChange: (nextPage) => {
            state.page = nextPage;
            renderPage();
            shell.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          },
        }),
      );
    } catch {
      if (destroyed || seq !== renderSeq) return;
      gridEl.textContent = '';
      const errBox = createEl(doc, 'div', 'v8-explorer-empty card');
      errBox.appendChild(createEl(doc, 'p', '', 'Không thể nạp danh sách khẩu ngữ 2027 lúc này.'));
      const retryBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Thử lại');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', () => renderPage());
      errBox.appendChild(retryBtn);
      gridEl.appendChild(errBox);
    }
  }

  const controller = {
    refresh() {
      renderPage();
    },
    setFilter(patch = {}) {
      if (patch.query !== undefined) {
        state.query = String(patch.query).trim();
        searchInput.value = state.query;
      }
      if (patch.cat !== undefined) state.cat = String(patch.cat || 'all');
      if (patch.curatedOnly !== undefined) state.curatedOnly = Boolean(patch.curatedOnly);
      state.page = Number(patch.page) || 1;
      syncFilterButtons();
      renderPage();
    },
    getState() {
      return { ...state };
    },
    destroy() {
      destroyed = true;
      if (searchTimer !== null) {
        clearTimeout(searchTimer);
        searchTimer = null;
      }
      if (mountedExplorerMap.get(mountEl) === controller) {
        mountedExplorerMap.delete(mountEl);
      }
    },
  };

  mountedExplorerMap.set(mountEl, controller);
  renderPage();
  return controller;
}
