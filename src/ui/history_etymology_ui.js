/**
 * Tier 1 (0-Token) — HanCidian Historical Etymology, 6-Era Character Museum,
 * Semantic Evolution Timeline & Classical Allusions UI
 * Pure ES Module · 0 external dependencies · 100% XSS-safe DOM creation.
 *
 * Exports:
 *  - `sanitizeAncientSvgMarkup(rawSvg, doc)`
 *  - `renderWordHistorySection(containerEl, wordObj, opts = {})`
 *  - `renderActiveCharHistoryPanel(containerEl, wordObj, activeCharIdx = 0, opts = {})`
 */

import {
  getFullWordEtymologyProfile,
  ensureHistoricalScriptFontsMounted,
  fetchAncientRubbingSvgs,
  getWordLayerLabelVi,
} from '../services/etymology_engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ERA_MASK = Object.freeze({
  ORAC_FONT: 1,
  ORAC_SVG: 2,
  BRONZE_SVG: 4,
  SEAL_FONT: 8,
  CLER_FONT: 16,
  CLER_SVG: 32,
  KAI_FONT: 64,
});

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
]);

const SAFE_SVG_ATTRS = new Set([
  'viewBox',
  'preserveAspectRatio',
  'd',
  'points',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'transform',
  'fill-rule',
  'clip-rule',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
]);

const SAFE_ATTR_VALUE_RE = /^[a-zA-Z0-9\s.,+\-()eE%]*$/;
const SAFE_TRANSFORM_RE = /^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([0-9\s.,+\-eE]*\)\s*)+$/;
const HAN_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const CNS_ATTRIBUTION = '數位發展部，CNS11643中文標準交換碼全字庫網站，https://www.cns11643.gov.tw';

const renderTokenMap = new WeakMap();

function nextRenderToken(el) {
  const prev = renderTokenMap.get(el) || 0;
  const next = prev + 1;
  renderTokenMap.set(el, next);
  return next;
}

function isTokenCurrent(el, token) {
  return renderTokenMap.get(el) === token;
}

function resolveDoc(containerEl, explicitDoc) {
  if (explicitDoc) return explicitDoc;
  if (containerEl && containerEl.ownerDocument) return containerEl.ownerDocument;
  if (typeof document !== 'undefined') return document;
  return null;
}

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== '' && text !== null && text !== undefined) {
    el.textContent = String(text);
  }
  return el;
}

function createEmptyFragment(doc) {
  if (doc && typeof doc.createDocumentFragment === 'function') {
    return doc.createDocumentFragment();
  }
  return null;
}

function createSvgElement(doc, tag) {
  if (typeof doc.createElementNS === 'function') {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement(tag);
}

function normalizeColorMode(val) {
  const trimmed = String(val ?? '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed === 'none' || trimmed === 'transparent') return 'none';
  return 'currentColor';
}

function isSafeSvgAttrValue(name, val) {
  const s = String(val ?? '').trim();
  if (!s || s.length > 200000) return false;
  if (/javascript:|data:|vbscript:|url\s*\(|[<>;]/i.test(s)) return false;
  if (name === 'transform') return SAFE_TRANSFORM_RE.test(s);
  if (name === 'd') return /^[MmZzLlHhVvCcSsQqTtAa0-9\s.,+\-eE]+$/.test(s);
  return SAFE_ATTR_VALUE_RE.test(s);
}

function cloneSafeSvgNode(srcNode, doc) {
  if (!srcNode || srcNode.nodeType !== 1) return null;
  const tag = String(srcNode.localName || srcNode.tagName || '').toLowerCase();
  if (!ALLOWED_SVG_TAGS.has(tag)) return null;

  const out = createSvgElement(doc, tag);
  const attrs = srcNode.attributes || [];
  let hasFill = false;
  let hasStroke = false;

  for (let i = 0; i < attrs.length; i += 1) {
    const attr = attrs[i];
    if (!attr || !attr.name) continue;
    const rawName = String(attr.name);
    const lowerName = rawName.toLowerCase();

    if (lowerName.startsWith('on') || lowerName === 'style' || lowerName === 'href' || lowerName === 'xlink:href') {
      continue;
    }
    if (tag === 'svg' && (lowerName === 'width' || lowerName === 'height')) {
      continue;
    }

    if (lowerName === 'fill') {
      const mode = normalizeColorMode(attr.value);
      if (mode) {
        out.setAttribute('fill', mode);
        hasFill = true;
      }
      continue;
    }
    if (lowerName === 'stroke') {
      const mode = normalizeColorMode(attr.value);
      if (mode) {
        out.setAttribute('stroke', mode);
        hasStroke = true;
      }
      continue;
    }

    if (tag === 'rect' && (lowerName === 'width' || lowerName === 'height')) {
      if (isSafeSvgAttrValue(lowerName, attr.value)) {
        out.setAttribute(lowerName, String(attr.value).trim());
      }
      continue;
    }

    const canonicalName = lowerName === 'viewbox'
      ? 'viewBox'
      : (lowerName === 'preserveaspectratio' ? 'preserveAspectRatio' : lowerName);

    if (!SAFE_SVG_ATTRS.has(canonicalName)) continue;
    if (tag !== 'svg' && (canonicalName === 'viewBox' || canonicalName === 'preserveAspectRatio')) continue;
    if (isSafeSvgAttrValue(canonicalName, attr.value)) {
      out.setAttribute(canonicalName, String(attr.value).trim());
    }
  }

  if (tag === 'svg') {
    out.setAttribute('class', 'hc-era-svg');
    out.setAttribute('fill', hasFill ? out.getAttribute('fill') : 'currentColor');
    out.setAttribute('aria-hidden', 'true');
    out.setAttribute('focusable', 'false');
    if (!out.getAttribute('preserveAspectRatio')) {
      out.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }
  } else if (tag !== 'g' && !hasFill && !hasStroke) {
    out.setAttribute('fill', 'currentColor');
  }

  const children = srcNode.childNodes || [];
  for (let i = 0; i < children.length; i += 1) {
    const safeChild = cloneSafeSvgNode(children[i], doc);
    if (safeChild) out.appendChild(safeChild);
  }
  return out;
}

/**
 * Sanitizes an ancient rubbing SVG markup string using DOMParser and an explicit
 * tag/attribute allow-list. Strips scripts, event handlers, inline styles, foreignObject,
 * and root width/height, normalizing fills/strokes to `currentColor`.
 * Falls back to an empty DocumentFragment in headless environments without DOMParser.
 *
 * @param {string} rawSvg
 * @param {Document} [doc]
 * @returns {SVGElement|DocumentFragment|null}
 */
export function sanitizeAncientSvgMarkup(rawSvg, doc = undefined) {
  const targetDoc = resolveDoc(null, doc);
  if (!rawSvg || typeof rawSvg !== 'string' || !targetDoc) {
    return createEmptyFragment(targetDoc);
  }

  const ParserCtor = (typeof DOMParser !== 'undefined' && DOMParser)
    || (targetDoc.defaultView && targetDoc.defaultView.DOMParser)
    || null;
  if (!ParserCtor) {
    return createEmptyFragment(targetDoc);
  }

  try {
    const parser = new ParserCtor();
    const parsed = parser.parseFromString(rawSvg, 'image/svg+xml');
    if (!parsed) return createEmptyFragment(targetDoc);

    if (typeof parsed.getElementsByTagName === 'function') {
      const errs = parsed.getElementsByTagName('parsererror');
      if (errs && errs.length > 0) return createEmptyFragment(targetDoc);
    }

    const root = parsed.documentElement;
    if (!root || String(root.localName || root.tagName || '').toLowerCase() !== 'svg') {
      return createEmptyFragment(targetDoc);
    }

    const safeSvg = cloneSafeSvgNode(root, targetDoc);
    if (!safeSvg) return createEmptyFragment(targetDoc);
    return safeSvg;
  } catch {
    return createEmptyFragment(targetDoc);
  }
}

function extractHanChars(input) {
  const chars = Array.from(String(input || ''));
  return chars.filter((ch) => HAN_CHAR_RE.test(ch));
}

function clearElement(el) {
  if (!el) return;
  el.textContent = '';
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function appendTextWithSafeLinks(doc, parent, rawText) {
  const text = String(rawText ?? '');
  const urlRe = /(https?:\/\/[^\s,);]+)/g;
  let lastIdx = 0;
  let match;
  while ((match = urlRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parent.appendChild(doc.createTextNode(text.slice(lastIdx, match.index)));
    }
    const href = match[1];
    const link = createEl(doc, 'a', 'hc-history-link', href);
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    parent.appendChild(link);
    lastIdx = match.index + href.length;
  }
  if (lastIdx < text.length) {
    parent.appendChild(doc.createTextNode(text.slice(lastIdx)));
  }
}

function formatIdsReadable(rawDecomp) {
  const s = String(rawDecomp || '').trim();
  if (!s) return '';
  const ops = {
    '⿰': 'trái–phải ',
    '⿱': 'trên–dưới ',
    '⿲': '3 phần ngang ',
    '⿳': '3 phần dọc ',
    '⿴': 'bao kín ',
    '⿵': 'bao trên ',
    '⿶': 'bao dưới ',
    '⿷': 'bao trái ',
    '⿸': 'trên–trái ',
    '⿹': 'trên–phải ',
    '⿺': 'dưới–trái ',
    '⿻': 'chồng nét ',
  };
  let out = '';
  for (const ch of s) {
    if (ops[ch]) out += ops[ch];
    else if (ch === '？' || ch === '?') out += '';
    else out += ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  return out;
}

function getShortSimpBadge(charEntry, fallbackChar) {
  const d = charEntry?.data || {};
  const eras = d.eras || {};
  const tr = d.tr || eras.kai || '';
  const mod = eras.mod || d.sim || charEntry?.ch || fallbackChar || '';
  if (tr && mod && tr !== mod) return `Giản từ ${tr}`;
  return 'Đồng dạng';
}

function getWordText(wordObj) {
  if (typeof wordObj === 'string') return wordObj.trim();
  return String(wordObj?.w || wordObj?.word || wordObj?.simplified || '').trim();
}

function safeMountFonts(workerUrl, meta) {
  if (!workerUrl || !meta || typeof meta !== 'object') return;
  try {
    if (typeof ensureHistoricalScriptFontsMounted === 'function') {
      ensureHistoricalScriptFontsMounted(workerUrl, meta);
    }
  } catch {
    // Non-fatal in offline or headless test environments
  }
}

function hasAnyValidChild(node) {
  if (!node) return false;
  if (node.nodeType === 1) return true;
  if (node.childNodes && node.childNodes.length > 0) return true;
  return false;
}

function renderEraPlaceholder(doc, glyphBox, message) {
  clearElement(glyphBox);
  glyphBox.appendChild(createEl(doc, 'span', 'hc-era-missing', message));
}

function renderEraCharGlyph(doc, glyphBox, text) {
  clearElement(glyphBox);
  glyphBox.appendChild(createEl(doc, 'span', 'hc-era-glyph-char', text));
}

function buildCharEraMuseumBlock(doc, {
  charEntry,
  workerUrl,
  isCancelled,
  compact = false,
  fetchRubbings = true,
}) {
  const wrapper = createEl(doc, 'div', `hc-char-museum${compact ? ' is-compact' : ''}`);
  const ch = String(charEntry?.ch || '').trim();
  const data = charEntry?.data || null;
  const eras = data?.eras || {};
  const mask = Number(eras.mask) || 0;
  const tr = String(data?.tr || eras.kai || ch).trim();
  const modChar = String(eras.mod || data?.sim || ch).trim();

  const eraDefs = [
    {
      key: 'oracle',
      label: 'Giáp cốt văn',
      dynasty: 'Nhà Thương',
      period: 'TK XVI–XI TCN',
      cls: 'is-orac',
      hasSvg: Boolean(mask & ERA_MASK.ORAC_SVG),
      hasFont: Boolean(mask & ERA_MASK.ORAC_FONT),
      glyph: eras.orac || tr || ch,
      missingMsg: 'Chữ hậu khởi — chưa có trên giáp cốt',
    },
    {
      key: 'bronze',
      label: 'Kim văn',
      dynasty: 'Nhà Chu',
      period: '1046–256 TCN',
      cls: 'is-bronze',
      hasSvg: Boolean(mask & ERA_MASK.BRONZE_SVG),
      hasFont: false,
      glyph: '',
      missingMsg: 'Chưa có thác bản kim văn đối chiếu',
    },
    {
      key: 'seal',
      label: 'Tiểu triện',
      dynasty: 'Tần – Hán',
      period: '221 TCN–200',
      cls: 'is-seal',
      hasSvg: false,
      hasFont: Boolean(mask & ERA_MASK.SEAL_FONT),
      glyph: eras.seal || tr || ch,
      missingMsg: 'Không có trong kho Tiểu triện',
    },
    {
      key: 'clerical',
      label: 'Lệ thư',
      dynasty: 'Nhà Hán',
      period: '202 TCN–220',
      cls: 'is-cler',
      hasSvg: Boolean(mask & ERA_MASK.CLER_SVG),
      hasFont: Boolean(mask & ERA_MASK.CLER_FONT),
      glyph: eras.cler || tr || ch,
      missingMsg: 'Chưa có mẫu Lệ thư đối chiếu',
    },
    {
      key: 'kai',
      label: 'Chính khải',
      dynasty: 'Đường – Tống',
      period: 'Phồn thể',
      cls: 'is-kai',
      hasSvg: false,
      hasFont: true,
      glyph: eras.kai || tr || ch,
      missingMsg: 'Chưa có mẫu Chính khải',
    },
    {
      key: 'mod',
      label: 'Hiện đại',
      dynasty: '1956–2027',
      period: 'Chuẩn hiện hành',
      cls: 'is-mod',
      hasSvg: false,
      hasFont: true,
      glyph: modChar,
      missingMsg: '—',
      badge: getShortSimpBadge(charEntry, ch),
    },
  ];

  const grid = createEl(doc, 'div', 'hc-era-grid');
  const svgSlots = {};

  for (const era of eraDefs) {
    const card = createEl(doc, 'div', `hc-era-card ${era.cls}`);
    card.setAttribute('data-era', era.key);

    const head = createEl(doc, 'div', 'hc-era-card-head');
    head.appendChild(createEl(doc, 'div', 'hc-era-name', era.label));
    head.appendChild(createEl(doc, 'div', 'hc-era-meta', `${era.dynasty} · ${era.period}`));
    card.appendChild(head);

    const glyphBox = createEl(doc, 'div', 'hc-era-glyph-box');
    if (era.hasFont && era.glyph) {
      renderEraCharGlyph(doc, glyphBox, era.glyph);
    } else if (era.hasSvg) {
      renderEraPlaceholder(doc, glyphBox, 'Đang tải thác bản…');
    } else {
      renderEraPlaceholder(doc, glyphBox, era.missingMsg);
    }
    card.appendChild(glyphBox);

    if (era.badge) {
      card.appendChild(createEl(doc, 'div', 'hc-era-badge', era.badge));
    }

    if (era.hasSvg) {
      svgSlots[era.key] = { box: glyphBox, era };
    }

    grid.appendChild(card);
  }
  wrapper.appendChild(grid);

  // Chiết tự Lục thư & Thuyết Văn Giải Tự panel
  const shuowen = createEl(doc, 'div', 'hc-shuowen-box');
  if (!data) {
    shuowen.appendChild(
      createEl(
        doc,
        'div',
        'hc-shuowen-empty',
        `Chưa có dữ liệu Thuyết văn & cổ tự chi tiết cho chữ “${ch}”.`,
      ),
    );
  } else {
    const swHead = createEl(doc, 'div', 'hc-shuowen-head');
    const charTitle = createEl(doc, 'span', 'hc-shuowen-char', modChar || ch);
    swHead.appendChild(charTitle);

    const metaBits = [];
    if (tr && tr !== modChar) metaBits.push(`Phồn: ${tr}`);
    if (data.py) metaBits.push(data.py);
    if (data.hv) metaBits.push(`[${data.hv}]`);
    if (data.rad) metaBits.push(`Bộ: ${data.rad}${data.rad_vi ? ` (${data.rad_vi})` : ''}`);
    const readableDecomp = formatIdsReadable(data.decomp);
    if (readableDecomp) metaBits.push(`Cấu tạo: ${readableDecomp}`);
    if (metaBits.length > 0) {
      swHead.appendChild(createEl(doc, 'span', 'hc-shuowen-meta', metaBits.join(' · ')));
    }
    shuowen.appendChild(swHead);

    const ls = data.ls || {};
    if (ls.t || ls.vi || ls.sem || ls.phon) {
      const lsRow = createEl(doc, 'div', 'hc-shuowen-row');
      if (ls.t) {
        lsRow.appendChild(createEl(doc, 'span', 'hc-lucthu-pill', ls.t));
      }
      if (ls.sem) {
        lsRow.appendChild(createEl(doc, 'span', 'hc-lucthu-part', `Nghĩa phù: ${ls.sem}`));
      }
      if (ls.phon) {
        lsRow.appendChild(createEl(doc, 'span', 'hc-lucthu-part', `Thanh phù: ${ls.phon}`));
      }
      if (ls.vi) {
        lsRow.appendChild(createEl(doc, 'p', 'hc-shuowen-text', ls.vi));
      }
      shuowen.appendChild(lsRow);
    }

    const sw = data.sw || {};
    if (sw.cn || sw.vi) {
      const swQuoteBox = createEl(doc, 'div', 'hc-shuowen-quote-box');
      const swTitleBits = ['Thuyết Văn Giải Tự (說文解字)'];
      if (sw.v) swTitleBits.push(`Quyển ${sw.v}`);
      if (sw.r) swTitleBits.push(`Bộ ${sw.r}`);
      swQuoteBox.appendChild(createEl(doc, 'div', 'hc-shuowen-label', swTitleBits.join(' · ')));
      if (sw.cn) {
        swQuoteBox.appendChild(createEl(doc, 'blockquote', 'hc-shuowen-cn', sw.cn));
      }
      if (sw.vi) {
        swQuoteBox.appendChild(createEl(doc, 'p', 'hc-shuowen-text', sw.vi));
      }
      shuowen.appendChild(swQuoteBox);
    }

    const ph = data.ph || {};
    if (ph.oc || ph.mc || ph.fq) {
      const phRow = createEl(doc, 'div', 'hc-phonology-row');
      if (ph.oc) {
        const ocItem = createEl(doc, 'span', 'hc-phon-pill');
        ocItem.appendChild(createEl(doc, 'span', 'hc-phon-key', 'Thượng cổ âm: '));
        ocItem.appendChild(createEl(doc, 'span', 'hc-phon-val', ph.oc));
        phRow.appendChild(ocItem);
      }
      if (ph.mc) {
        const mcItem = createEl(doc, 'span', 'hc-phon-pill');
        mcItem.appendChild(createEl(doc, 'span', 'hc-phon-key', 'Trung cổ âm: '));
        mcItem.appendChild(createEl(doc, 'span', 'hc-phon-val', ph.mc));
        phRow.appendChild(mcItem);
      }
      if (ph.fq) {
        const fqItem = createEl(doc, 'span', 'hc-phon-pill');
        fqItem.appendChild(createEl(doc, 'span', 'hc-phon-key', 'Phiên thiết: '));
        fqItem.appendChild(createEl(doc, 'span', 'hc-phon-val', ph.fq));
        phRow.appendChild(fqItem);
      }
      shuowen.appendChild(phRow);
    }

    if (eras.simp_note) {
      const noteEl = createEl(doc, 'div', 'hc-simp-note');
      noteEl.appendChild(createEl(doc, 'span', 'hc-simp-note-label', 'Ghi chú giản/phồn: '));
      noteEl.appendChild(doc.createTextNode(String(eras.simp_note)));
      shuowen.appendChild(noteEl);
    }
  }
  wrapper.appendChild(shuowen);

  // Async hydrate real SVG rubbings from R2 when mask requests them
  const needRubbings = fetchRubbings && workerUrl && Object.keys(svgSlots).length > 0;
  if (needRubbings && typeof fetchAncientRubbingSvgs === 'function') {
    Promise.resolve(fetchAncientRubbingSvgs(ch, workerUrl))
      .then((rubbings) => {
        if (isCancelled()) return;
        for (const [key, slot] of Object.entries(svgSlots)) {
          const rawSvg = rubbings && typeof rubbings[key] === 'string' ? rubbings[key] : '';
          if (rawSvg) {
            const safeNode = sanitizeAncientSvgMarkup(rawSvg, doc);
            if (hasAnyValidChild(safeNode)) {
              clearElement(slot.box);
              const svgWrap = createEl(doc, 'div', 'hc-era-svg-wrap');
              svgWrap.appendChild(safeNode);
              slot.box.appendChild(svgWrap);
              continue;
            }
          }
          if (!slot.era.hasFont) {
            renderEraPlaceholder(doc, slot.box, slot.era.missingMsg);
          }
        }
      })
      .catch(() => {
        if (isCancelled()) return;
        for (const slot of Object.values(svgSlots)) {
          if (!slot.era.hasFont) {
            renderEraPlaceholder(doc, slot.box, slot.era.missingMsg);
          }
        }
      });
  } else if (Object.keys(svgSlots).length > 0 && !fetchRubbings) {
    for (const slot of Object.values(svgSlots)) {
      if (!slot.era.hasFont) {
        renderEraPlaceholder(doc, slot.box, slot.era.missingMsg);
      }
    }
  }

  return wrapper;
}

function buildWholeWordScriptStrip(doc, profile) {
  const forms = profile?.wholeWordScriptForms || {};
  const strip = createEl(doc, 'div', 'hc-whole-word-strip');
  strip.appendChild(createEl(doc, 'div', 'hc-block-subtitle', 'Toàn từ qua các thể chữ lịch sử'));

  const grid = createEl(doc, 'div', 'hc-whole-word-grid');
  const items = [];
  if (forms.sealAvailable && forms.seal) {
    items.push({ cls: 'is-seal', label: 'Tiểu triện (Tần–Hán)', text: forms.seal });
  }
  if (forms.clerAvailable && forms.cler) {
    items.push({ cls: 'is-cler', label: 'Lệ thư (Hán)', text: forms.cler });
  }
  items.push({
    cls: 'is-kai',
    label: 'Chính khải Phồn thể (Đường–Tống)',
    text: forms.kai || profile?.trad || profile?.word || '',
  });
  items.push({
    cls: 'is-mod',
    label: 'Chuẩn hiện đại (1956–2027)',
    text: forms.mod || profile?.word || '',
  });

  for (const item of items) {
    const cell = createEl(doc, 'div', `hc-whole-word-item ${item.cls}`);
    cell.appendChild(createEl(doc, 'span', 'hc-whole-word-label', item.label));
    cell.appendChild(createEl(doc, 'span', 'hc-era-glyph-char hc-whole-word-glyph', item.text));
    grid.appendChild(cell);
  }
  strip.appendChild(grid);
  return strip;
}

function buildSemanticTimeline(doc, wordHistory) {
  const section = createEl(doc, 'section', 'hc-history-section');
  section.appendChild(createEl(doc, 'h4', 'hc-block-subtitle', 'Diễn biến Ý nghĩa: Cổ → Trung đại → Hiện đại'));

  const timeline = createEl(doc, 'div', 'hc-semantic-timeline');
  const steps = [
    {
      num: '1',
      title: 'Nghĩa gốc cổ xưa / Khởi nguyên',
      text: wordHistory?.anc || 'Chưa có tư liệu nghĩa gốc cổ đại riêng cho mục từ này.',
      cls: 'is-anc',
    },
    {
      num: '2',
      title: 'Quá trình phát triển & chuyển nghĩa',
      text: wordHistory?.evo || 'Nghĩa mở rộng theo ngữ cảnh lịch sử và giao lưu văn hóa.',
      cls: 'is-evo',
    },
    {
      num: '3',
      title: 'Hệ thống nghĩa hiện đại đầy đủ',
      text: wordHistory?.mod || 'Sử dụng theo nghĩa chuẩn trong tiếng Trung hiện đại.',
      cls: 'is-mod',
    },
  ];

  for (const step of steps) {
    const row = createEl(doc, 'div', `hc-timeline-step ${step.cls}`);
    row.appendChild(createEl(doc, 'span', 'hc-timeline-dot', step.num));
    const body = createEl(doc, 'div', 'hc-timeline-body');
    body.appendChild(createEl(doc, 'div', 'hc-timeline-title', step.title));
    body.appendChild(createEl(doc, 'p', 'hc-timeline-text', step.text));
    row.appendChild(body);
    timeline.appendChild(row);
  }

  section.appendChild(timeline);
  return section;
}

function buildAllusionBox(doc, wordHistory) {
  const dt = wordHistory?.dt || {};
  const hasAllusion = Number(dt.has) === 1;
  const box = createEl(doc, 'section', `hc-allusion-box${hasAllusion ? ' has-allusion' : ' is-neutral'}`);
  box.appendChild(createEl(doc, 'h4', 'hc-block-subtitle', 'Biến cố Lịch sử & Điển tích'));

  if (hasAllusion) {
    const metaRow = createEl(doc, 'div', 'hc-allusion-meta');
    if (dt.dyn) metaRow.appendChild(createEl(doc, 'span', 'hc-allusion-dyn-badge', dt.dyn));
    if (dt.src) metaRow.appendChild(createEl(doc, 'span', 'hc-allusion-src', `Nguồn: ${dt.src}`));
    if (metaRow.childNodes && metaRow.childNodes.length > 0) {
      box.appendChild(metaRow);
    }
    if (dt.quote) {
      box.appendChild(createEl(doc, 'blockquote', 'hc-allusion-quote', dt.quote));
    }
    if (dt.vi) {
      box.appendChild(createEl(doc, 'p', 'hc-allusion-text', dt.vi));
    }
  } else {
    box.appendChild(
      createEl(
        doc,
        'p',
        'hc-allusion-neutral',
        dt.vi || 'Từ này không gắn với điển tích cố định riêng biệt trong thư tịch cổ.',
      ),
    );
  }

  return box;
}

function buildHistoryFooter(doc, profile, wordObj, onRequestAiCulture) {
  const footer = createEl(doc, 'div', 'hc-history-footer');
  const attrBox = createEl(doc, 'div', 'hc-history-attributions');
  const rawList = Array.isArray(profile?.attributions) ? profile.attributions : [];
  const merged = [];
  const seen = new Set();

  for (const item of [CNS_ATTRIBUTION, ...rawList]) {
    const s = String(item || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    merged.push(s);
  }

  const label = createEl(doc, 'span', 'hc-attr-prefix', 'Nguồn mở: ');
  attrBox.appendChild(label);
  appendTextWithSafeLinks(doc, attrBox, merged.join(' · '));
  footer.appendChild(attrBox);

  if (typeof onRequestAiCulture === 'function') {
    const aiBtn = createEl(
      doc,
      'button',
      'hc-history-ai-btn',
      '✨ Tạo bài đọc Văn hóa chuyên sâu bằng AI',
    );
    aiBtn.type = 'button';
    aiBtn.addEventListener('click', () => onRequestAiCulture(wordObj));
    footer.appendChild(aiBtn);
  }

  return footer;
}

function buildLoadingSkeleton(doc, titleText) {
  const card = createEl(doc, 'section', 'hc-history-card is-loading');
  card.appendChild(createEl(doc, 'div', 'hc-history-loading-title', titleText));
  const row = createEl(doc, 'div', 'hc-history-skeleton-row');
  for (let i = 0; i < 6; i += 1) {
    row.appendChild(createEl(doc, 'div', 'hc-history-skeleton-cell', ''));
  }
  card.appendChild(row);
  return card;
}

function normalizeCharHistories(profile, wordObj) {
  if (Array.isArray(profile?.charHistories) && profile.charHistories.length > 0) {
    return profile.charHistories;
  }
  const chars = extractHanChars(profile?.word || getWordText(wordObj));
  return chars.map((ch) => ({ ch, data: null }));
}

function mountFullWordHistory(containerEl, doc, profile, wordObj, opts, token) {
  const workerUrl = String(opts.workerUrl || '').trim();
  const shouldFetchRubbings = opts.fetchRubbings !== false && Boolean(workerUrl);
  const isCancelled = () => !isTokenCurrent(containerEl, token);

  safeMountFonts(workerUrl, profile?.meta);
  clearElement(containerEl);

  const wordHistory = profile?.wordHistory || {};
  const charHistories = normalizeCharHistories(profile, wordObj);
  const wordText = String(profile?.word || getWordText(wordObj)).trim();
  const allWordChars = extractHanChars(wordText);
  const hanCount = Math.max(charHistories.length, allWordChars.length);

  const card = createEl(doc, 'section', 'hc-history-card');
  card.setAttribute('data-history-word', wordText);

  // a. Header
  const header = createEl(doc, 'div', 'hc-history-header');
  const titleEl = createEl(
    doc,
    'h3',
    'hc-history-title',
    '📜 Lịch sử Chữ viết · Diễn biến Ý nghĩa & Điển tích',
  );
  header.appendChild(titleEl);

  const badges = createEl(doc, 'div', 'hc-history-badges');
  if (wordHistory.era) {
    badges.appendChild(createEl(doc, 'span', 'hc-era-summary-badge', String(wordHistory.era)));
  }
  let layerLabel = '';
  try {
    layerLabel = getWordLayerLabelVi ? String(getWordLayerLabelVi(wordHistory.s) || '') : '';
  } catch {
    layerLabel = '';
  }
  if (layerLabel) {
    badges.appendChild(createEl(doc, 'span', 'hc-layer-pill', layerLabel));
  }
  header.appendChild(badges);
  card.appendChild(header);

  // b. Whole-Word Script Strip (>= 2 Hanzi chars)
  if (hanCount >= 2) {
    card.appendChild(buildWholeWordScriptStrip(doc, profile));
  }

  // c. 6-Era Character Evolution Museum + selectable char pill strip
  if (charHistories.length > 0) {
    const museumSection = createEl(doc, 'section', 'hc-history-section');
    museumSection.appendChild(
      createEl(doc, 'h4', 'hc-block-subtitle', 'Bảo tàng Diễn biến 6 Thời kỳ Chữ Hán'),
    );

    let selectedIdx = Number.isInteger(opts.activeCharIdx) ? opts.activeCharIdx : 0;
    selectedIdx = Math.max(0, Math.min(selectedIdx, charHistories.length - 1));

    const charMuseumMount = createEl(doc, 'div', 'hc-char-museum-mount');

    const renderSelectedChar = (idx) => {
      selectedIdx = idx;
      clearElement(charMuseumMount);
      charMuseumMount.appendChild(
        buildCharEraMuseumBlock(doc, {
          charEntry: charHistories[idx],
          workerUrl,
          isCancelled: () => isCancelled() || selectedIdx !== idx,
          compact: false,
          fetchRubbings: shouldFetchRubbings,
        }),
      );
    };

    if (charHistories.length >= 2) {
      const selector = createEl(doc, 'div', 'hc-char-selector');
      selector.setAttribute('role', 'tablist');
      selector.setAttribute('aria-label', 'Chọn chữ Hán để xem lịch sử diễn biến');
      const pillButtons = [];

      charHistories.forEach((entry, idx) => {
        const ch = String(entry?.ch || '');
        const btn = createEl(
          doc,
          'button',
          `hc-char-pill${idx === selectedIdx ? ' active' : ''}`,
          ch,
        );
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', idx === selectedIdx ? 'true' : 'false');
        btn.addEventListener('click', () => {
          if (selectedIdx === idx) return;
          pillButtons.forEach((b, bIdx) => {
            const on = bIdx === idx;
            b.classList.toggle('active', on);
            b.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          renderSelectedChar(idx);
        });
        pillButtons.push(btn);
        selector.appendChild(btn);
      });
      museumSection.appendChild(selector);
    }

    renderSelectedChar(selectedIdx);
    museumSection.appendChild(charMuseumMount);
    card.appendChild(museumSection);
  }

  // d. Semantic Evolution 3-Step Timeline
  card.appendChild(buildSemanticTimeline(doc, wordHistory));

  // e. Allusions & Historical Events Box
  card.appendChild(buildAllusionBox(doc, wordHistory));

  // f. Attribution Footer & Optional AI Button
  card.appendChild(buildHistoryFooter(doc, profile, wordObj, opts.onRequestAiCulture));

  containerEl.appendChild(card);
}

/**
 * Renders the full 6-block Historical Etymology, 6-Era Character Museum,
 * Semantic Evolution Timeline, and Classical Allusions card.
 *
 * When `opts.profileOverride` is passed, renders synchronously (ideal for unit tests).
 *
 * @param {HTMLElement} containerEl
 * @param {object|string} wordObj
 * @param {object} [opts]
 * @returns {Promise<void>|undefined}
 */
export function renderWordHistorySection(containerEl, wordObj, opts = {}) {
  if (!containerEl) return undefined;
  const doc = resolveDoc(containerEl, opts.doc);
  if (!doc) return undefined;

  const token = nextRenderToken(containerEl);

  if (opts.profileOverride) {
    mountFullWordHistory(containerEl, doc, opts.profileOverride, wordObj, opts, token);
    return undefined;
  }

  clearElement(containerEl);
  containerEl.appendChild(
    buildLoadingSkeleton(doc, '📜 Đang nạp lịch sử chữ viết, diễn biến ý nghĩa & điển tích…'),
  );

  const baseUrl = opts.baseUrl;
  const workerUrl = String(opts.workerUrl || '').trim();

  return Promise.resolve(getFullWordEtymologyProfile(wordObj, { baseUrl, workerUrl }))
    .then((profile) => {
      if (!isTokenCurrent(containerEl, token)) return;
      mountFullWordHistory(containerEl, doc, profile || {}, wordObj, opts, token);
    })
    .catch(() => {
      if (!isTokenCurrent(containerEl, token)) return;
      clearElement(containerEl);
      const errCard = createEl(doc, 'section', 'hc-history-card is-error');
      errCard.appendChild(
        createEl(
          doc,
          'p',
          'hc-shuowen-empty',
          'Không thể nạp dữ liệu lịch sử chữ viết lúc này. Vui lòng thử lại sau.',
        ),
      );
      containerEl.appendChild(errCard);
    });
}

function mountActiveCharPanel(containerEl, doc, profile, wordObj, activeCharIdx, opts, token) {
  const workerUrl = String(opts.workerUrl || '').trim();
  const shouldFetchRubbings = opts.fetchRubbings !== false && Boolean(workerUrl);
  const isCancelled = () => !isTokenCurrent(containerEl, token);

  safeMountFonts(workerUrl, profile?.meta);
  clearElement(containerEl);

  const charHistories = normalizeCharHistories(profile, wordObj);
  if (charHistories.length === 0) return;

  const allWordChars = extractHanChars(profile?.word || getWordText(wordObj));
  const rawIdx = Math.max(0, Number(activeCharIdx) || 0);
  const targetCh = allWordChars[rawIdx] || '';
  const mappedIdx = targetCh ? charHistories.findIndex((item) => item?.ch === targetCh) : -1;
  const safeIdx = mappedIdx >= 0
    ? mappedIdx
    : Math.max(0, Math.min(rawIdx, charHistories.length - 1));
  const entry = charHistories[safeIdx];

  const card = createEl(doc, 'section', 'hc-history-card hc-history-compact');
  card.setAttribute('data-history-char', String(entry?.ch || ''));

  const header = createEl(doc, 'div', 'hc-history-header');
  header.appendChild(
    createEl(
      doc,
      'h4',
      'hc-history-title',
      `🏛 Diễn biến 6 thời kỳ & Thuyết Văn — “${String(entry?.ch || '')}”`,
    ),
  );
  card.appendChild(header);

  card.appendChild(
    buildCharEraMuseumBlock(doc, {
      charEntry: entry,
      workerUrl,
      isCancelled,
      compact: true,
      fetchRubbings: shouldFetchRubbings,
    }),
  );

  const attr = createEl(doc, 'div', 'hc-history-footer is-compact');
  const attrText = createEl(doc, 'div', 'hc-history-attributions');
  appendTextWithSafeLinks(doc, attrText, `Nguồn cổ tự: ${CNS_ATTRIBUTION}`);
  attr.appendChild(attrText);
  card.appendChild(attr);

  containerEl.appendChild(card);
}

/**
 * Renders the compact single-character 6-era museum + Lục thư + Thuyết văn + phonology
 * card for the `Hán tự` subtab (`#detailHanziHistoryMount`), synced with `activeCharIdx`.
 *
 * @param {HTMLElement} containerEl
 * @param {object|string} wordObj
 * @param {number} [activeCharIdx=0]
 * @param {object} [opts]
 * @returns {Promise<void>|undefined}
 */
export function renderActiveCharHistoryPanel(containerEl, wordObj, activeCharIdx = 0, opts = {}) {
  if (!containerEl) return undefined;
  const doc = resolveDoc(containerEl, opts.doc);
  if (!doc) return undefined;

  const token = nextRenderToken(containerEl);

  if (opts.profileOverride) {
    mountActiveCharPanel(
      containerEl,
      doc,
      opts.profileOverride,
      wordObj,
      activeCharIdx,
      opts,
      token,
    );
    return undefined;
  }

  clearElement(containerEl);
  containerEl.appendChild(
    buildLoadingSkeleton(doc, '🏛 Đang nạp diễn biến 6 thời kỳ cho chữ Hán…'),
  );

  const baseUrl = opts.baseUrl;
  const workerUrl = String(opts.workerUrl || '').trim();

  return Promise.resolve(getFullWordEtymologyProfile(wordObj, { baseUrl, workerUrl }))
    .then((profile) => {
      if (!isTokenCurrent(containerEl, token)) return;
      mountActiveCharPanel(containerEl, doc, profile || {}, wordObj, activeCharIdx, opts, token);
    })
    .catch(() => {
      if (!isTokenCurrent(containerEl, token)) return;
      clearElement(containerEl);
    });
}
