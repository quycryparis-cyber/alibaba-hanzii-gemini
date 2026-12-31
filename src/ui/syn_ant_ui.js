/**
 * Tier 1 (0-Token) — Synonyms & Antonyms UI Renderer
 * Pure ES Module · 0 external dependencies · Strict XSS-safe DOM (`createElement` + `textContent`).
 *
 * Renders:
 *   - Jade/emerald pills for `Từ đồng nghĩa / cận nghĩa (同义词 / 近义词)`
 *   - Warm coral/amber pills for `Từ trái nghĩa (反义词)`
 * Each pill displays Hanzi (with `data-cn-simp` for live S2T script switching),
 * `.vp-pinyin`, optional `.vp-sinovi`, and concise `.vp-vi`, clicking straight into `onSelectWord(w)`.
 */

const STYLE_ELEMENT_ID = 'hancidian-syn-ant-ui-style';

const SYN_ANT_INLINE_CSS = `
.syn-ant-pills-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.syn-ant-pill {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 112px;
  max-width: 220px;
  padding: 9px 13px;
  border-radius: 12px;
  cursor: pointer;
  text-align: left;
  transition: transform 0.14s ease, box-shadow 0.14s ease, border-color 0.14s ease;
  font-family: inherit;
}
.syn-ant-pill:hover {
  transform: translateY(-1px);
}
.syn-ant-pill-syn {
  background: rgba(13, 148, 136, 0.12);
  border: 1px solid rgba(20, 184, 166, 0.42);
  color: inherit;
}
.syn-ant-pill-syn:hover {
  background: rgba(13, 148, 136, 0.22);
  border-color: rgba(45, 212, 191, 0.72);
  box-shadow: 0 4px 12px rgba(13, 148, 136, 0.18);
}
.syn-ant-pill-ant {
  background: rgba(249, 115, 22, 0.12);
  border: 1px solid rgba(251, 146, 60, 0.46);
  color: inherit;
}
.syn-ant-pill-ant:hover {
  background: rgba(249, 115, 22, 0.22);
  border-color: rgba(251, 113, 133, 0.75);
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.18);
}
.syn-ant-pill-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}
.syn-ant-hanzi {
  font-size: 1.08rem;
  font-weight: 700;
  line-height: 1.25;
}
.syn-ant-pill-syn .syn-ant-hanzi {
  color: #2dd4bf;
}
.syn-ant-pill-ant .syn-ant-hanzi {
  color: #fb923c;
}
.syn-ant-py {
  font-size: 0.78rem;
  opacity: 0.85;
}
.syn-ant-hv {
  font-size: 0.7rem;
  letter-spacing: 0.03em;
  opacity: 0.72;
}
.syn-ant-vi {
  font-size: 0.8rem;
  line-height: 1.3;
  opacity: 0.9;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.syn-ant-badge-syn {
  background: rgba(13, 148, 136, 0.22) !important;
  color: #5eead4 !important;
}
.syn-ant-badge-ant {
  background: rgba(249, 115, 22, 0.22) !important;
  color: #fdba74 !important;
}
`;

function ensureStylesInjected(doc) {
  if (!doc || !doc.head || typeof doc.getElementById !== 'function') return;
  if (doc.getElementById(STYLE_ELEMENT_ID)) return;
  const styleEl = doc.createElement('style');
  styleEl.id = STYLE_ELEMENT_ID;
  styleEl.textContent = SYN_ANT_INLINE_CSS;
  doc.head.appendChild(styleEl);
}

function normalizeRelList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const raw = rawList[i];
    const obj = typeof raw === 'string' ? { w: raw } : raw;
    const w = String(obj?.w || obj?.hanzi || '').trim();
    if (!w || seen.has(w)) continue;
    seen.add(w);
    out.push({
      w,
      tr: String(obj?.tr || '').trim(),
      py: String(obj?.py || '').trim(),
      hv: String(obj?.hv || '').trim(),
      vi: String(obj?.vi || '').trim(),
    });
  }
  return out;
}

function truncateShortVi(vi, maxLen = 48) {
  const s = String(vi || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trim()}…`;
}

function renderRelSection(containerEl, items, config) {
  if (!containerEl) return 0;
  const doc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return 0;

  ensureStylesInjected(doc);
  containerEl.textContent = '';

  if (!items || items.length === 0) {
    containerEl.classList?.add('hidden');
    return 0;
  }

  containerEl.classList?.remove('hidden');

  const head = doc.createElement('div');
  head.className = 'sec-toggle-head syn-ant-head';
  head.setAttribute('role', 'button');
  head.setAttribute('tabindex', '0');

  const caret = doc.createElement('span');
  caret.className = 'sec-caret';
  caret.textContent = '▾';

  const heading = doc.createElement('h3');
  heading.textContent = config.title;

  const countBadge = doc.createElement('span');
  countBadge.className = `sec-count ${config.badgeClass}`;
  countBadge.textContent = String(items.length);

  head.appendChild(caret);
  head.appendChild(heading);
  head.appendChild(countBadge);
  containerEl.appendChild(head);

  const grid = doc.createElement('div');
  grid.className = `syn-ant-pills-grid ${config.gridClass}`;
  grid.setAttribute('role', 'list');

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `syn-ant-pill ${config.pillClass}`;
    btn.dataset.word = item.w;
    btn.dataset.relKind = config.kind;
    btn.setAttribute('role', 'listitem');
    btn.title = `Tra từ "${item.w}"${item.vi ? ` — ${item.vi}` : ''}`;

    const topRow = doc.createElement('span');
    topRow.className = 'syn-ant-pill-top';

    const hanziEl = doc.createElement('span');
    hanziEl.className = 'syn-ant-hanzi';
    hanziEl.setAttribute('data-cn-simp', item.w);
    if (item.tr && item.tr !== item.w) {
      hanziEl.setAttribute('data-cn-trad', item.tr);
    }
    const displayHanzi =
      typeof config.formatHanzi === 'function'
        ? String(config.formatHanzi(item.w, item.tr) || item.w)
        : item.w;
    hanziEl.textContent = displayHanzi;
    topRow.appendChild(hanziEl);

    if (item.py) {
      const pyEl = doc.createElement('span');
      pyEl.className = 'syn-ant-py vp-pinyin';
      pyEl.textContent = item.py;
      topRow.appendChild(pyEl);
    }
    btn.appendChild(topRow);

    if (item.hv) {
      const hvEl = doc.createElement('span');
      hvEl.className = 'syn-ant-hv vp-sinovi';
      hvEl.textContent = item.hv;
      btn.appendChild(hvEl);
    }

    const shortVi = truncateShortVi(item.vi);
    if (shortVi) {
      const viEl = doc.createElement('span');
      viEl.className = 'syn-ant-vi vp-vi';
      viEl.textContent = shortVi;
      btn.appendChild(viEl);
    }

    btn.addEventListener('click', () => {
      if (typeof config.onSelectWord === 'function') {
        config.onSelectWord(item.w, item);
      }
    });

    grid.appendChild(btn);
  }

  containerEl.appendChild(grid);

  const toggleCollapse = () => {
    const collapsed = grid.classList.toggle('hidden');
    caret.textContent = collapsed ? '▸' : '▾';
  };
  head.addEventListener('click', toggleCollapse);
  head.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleCollapse();
    }
  });

  return items.length;
}

/**
 * Renders both Synonyms (jade pills) and Antonyms (warm coral/amber pills)
 * for `wordObj` into `synContainer` and `antContainer` using 100% XSS-safe DOM APIs.
 *
 * @param {HTMLElement|null} synContainer
 * @param {HTMLElement|null} antContainer
 * @param {object} wordObj
 * @param {{ onSelectWord?: (w: string, item?: object) => void, formatHanzi?: (w: string, tr?: string) => string }} [options]
 * @returns {{ synCount: number, antCount: number }}
 */
export function renderSynonymsAndAntonyms(
  synContainer,
  antContainer,
  wordObj,
  { onSelectWord, formatHanzi } = {},
) {
  const synList = normalizeRelList(wordObj?.syn);
  const antList = normalizeRelList(wordObj?.ant);

  const synCount = renderRelSection(synContainer, synList, {
    kind: 'synonym',
    title: 'Từ đồng nghĩa / cận nghĩa (同义词 / 近义词)',
    pillClass: 'syn-ant-pill-syn',
    gridClass: 'syn-ant-grid-syn',
    badgeClass: 'syn-ant-badge-syn',
    onSelectWord,
    formatHanzi,
  });

  const antCount = renderRelSection(antContainer, antList, {
    kind: 'antonym',
    title: 'Từ trái nghĩa (反义词)',
    pillClass: 'syn-ant-pill-ant',
    gridClass: 'syn-ant-grid-ant',
    badgeClass: 'syn-ant-badge-ant',
    onSelectWord,
    formatHanzi,
  });

  return { synCount, antCount };
}
