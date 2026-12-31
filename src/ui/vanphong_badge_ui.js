/**
 * Tier 1 (0-Token) — VanPhongTuNhien Badge & 1-Click Naturalizer UI Component
 * Pure ES Module · 0 external dependencies · NEVER imports `src/app.js`.
 *
 * Exports:
 *  - `renderVanPhongWidget(containerEl, text, options = {})`
 *  - `attachVanPhongAuditBadge(targetEl, getTextFn, onPolishedFn)`
 */

import {
  auditVietnameseNaturalness,
  getNaturalnessBadgeInfo,
  naturalizeVietnameseText,
} from '../core/van_phong_tu_nhien.js';

const attachedBadgeMap = new WeakMap();

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function toneClassFor(audit, badge) {
  if (!audit) return 'v3-vp-tone-good';
  if (audit.aiRiskScore > 25 && badge?.tone === 'ok') return 'v3-vp-tone-warn';
  if (badge?.tone === 'bad') return 'v3-vp-tone-bad';
  if (badge?.tone === 'warn') return 'v3-vp-tone-warn';
  if (badge?.tone === 'ok') return 'v3-vp-tone-ok';
  return 'v3-vp-tone-good';
}

function formatBadgeText(audit, badge) {
  const label = badge?.grade || badge?.label || 'Tự nhiên';
  return `✨ Văn phong: ${label} (AI ${audit.aiRiskScore}/100 · Dễ hiểu ${audit.readabilityScore})`;
}

/**
 * Renders the interactive VanPhongTuNhien audit badge, concise issue hints, and
 * 1-click "🪄 Chuẩn hóa Văn Phong Tự Nhiên" button with Before → After delta view.
 *
 * @param {HTMLElement} containerEl
 * @param {string} text
 * @param {object} [options] - { compact, showIssues, onPolished, showPreview }
 * @returns {{ audit: object, badge: object, updateText: (nextText: string) => object, polish: () => object } | null}
 */
export function renderVanPhongWidget(containerEl, text, options = {}) {
  if (!containerEl || typeof containerEl.ownerDocument === 'undefined') return null;
  const doc = containerEl.ownerDocument;

  let currentText = String(text ?? '').trim();
  let currentAudit = auditVietnameseNaturalness(currentText);
  let currentBadge = getNaturalnessBadgeInfo(currentAudit);
  let lastPolishState = null;

  containerEl.textContent = '';

  const root = createEl(
    doc,
    'div',
    options?.compact ? 'v3-vp-widget v3-vp-widget-compact' : 'v3-vp-widget',
  );
  containerEl.appendChild(root);

  const headerRow = createEl(doc, 'div', 'v3-vp-row');
  const badgeEl = createEl(doc, 'span', 'v3-vp-badge');
  const polishBtn = createEl(doc, 'button', 'v3-vp-polish-btn', '🪄 Chuẩn hóa Văn Phong Tự Nhiên');
  polishBtn.type = 'button';
  polishBtn.title = 'Tự động lược bỏ cụm từ máy móc, giữ nguyên 100% chữ Hán, số liệu và đường dẫn';

  headerRow.appendChild(badgeEl);
  headerRow.appendChild(polishBtn);
  root.appendChild(headerRow);

  const issuesWrap = createEl(doc, 'div', 'v3-vp-issues hidden');
  root.appendChild(issuesWrap);

  const compareWrap = createEl(doc, 'div', 'v3-vp-compare hidden');
  root.appendChild(compareWrap);

  function renderView() {
    currentAudit = auditVietnameseNaturalness(currentText);
    currentBadge = getNaturalnessBadgeInfo(currentAudit);

    badgeEl.className = `v3-vp-badge ${toneClassFor(currentAudit, currentBadge)}`;
    badgeEl.textContent = formatBadgeText(currentAudit, currentBadge);
    badgeEl.title = currentBadge.tooltip || '';

    const hasText = currentText.length > 0;
    polishBtn.disabled = !hasText;
    polishBtn.classList.toggle('hidden', !hasText);

    issuesWrap.textContent = '';
    const showIssues = options?.showIssues !== false;
    if (showIssues && hasText && (currentAudit.issues.length > 0 || currentAudit.aiRiskScore > 25)) {
      const list = createEl(doc, 'ul', 'v3-vp-issue-list');
      const items = currentAudit.issues.length > 0
        ? currentAudit.issues.slice(0, 3)
        : ['Văn phong hơi cứng — bấm nút chuẩn hóa để câu mượt tự nhiên hơn.'];
      for (const issue of items) {
        list.appendChild(createEl(doc, 'li', '', issue));
      }
      if (currentAudit.suggestions.length > 0) {
        const tip = createEl(doc, 'div', 'v3-vp-tip', `Gợi ý: ${currentAudit.suggestions[0]}`);
        issuesWrap.appendChild(list);
        issuesWrap.appendChild(tip);
      } else {
        issuesWrap.appendChild(list);
      }
      issuesWrap.classList.remove('hidden');
    } else {
      issuesWrap.classList.add('hidden');
    }

    compareWrap.textContent = '';
    if (lastPolishState) {
      const { beforeAudit, afterAudit, polishedText, changed } = lastPolishState;
      const deltaAi = beforeAudit.aiRiskScore - afterAudit.aiRiskScore;
      const deltaRead = afterAudit.readabilityScore - beforeAudit.readabilityScore;

      const deltaLine = createEl(doc, 'div', 'v3-vp-delta');
      const statusText = changed
        ? `Đã chuẩn hóa: AI Risk ${beforeAudit.aiRiskScore} → ${afterAudit.aiRiskScore}` +
          (deltaAi > 0 ? ` (giảm ${deltaAi} điểm)` : '') +
          ` · Dễ hiểu ${beforeAudit.readabilityScore} → ${afterAudit.readabilityScore}` +
          (deltaRead > 0 ? ` (+${deltaRead})` : '')
        : `Văn bản đã tự nhiên sẵn (AI Risk ${afterAudit.aiRiskScore}/100 · Dễ hiểu ${afterAudit.readabilityScore}/100).`;
      deltaLine.textContent = statusText;
      compareWrap.appendChild(deltaLine);

      if (options?.showPreview !== false && polishedText) {
        const preview = createEl(doc, 'div', 'v3-vp-preview', polishedText);
        compareWrap.appendChild(preview);
      }
      compareWrap.classList.remove('hidden');
    } else {
      compareWrap.classList.add('hidden');
    }
  }

  function runPolish() {
    if (!currentText) {
      return {
        originalText: '',
        polishedText: '',
        changed: false,
        beforeAudit: currentAudit,
        afterAudit: currentAudit,
      };
    }

    const beforeText = currentText;
    const beforeAudit = auditVietnameseNaturalness(beforeText);
    const polishedText = naturalizeVietnameseText(beforeText);
    const afterAudit = auditVietnameseNaturalness(polishedText);
    const changed = polishedText !== beforeText;

    currentText = polishedText;
    lastPolishState = { beforeAudit, afterAudit, polishedText, changed };
    renderView();

    const payload = {
      originalText: beforeText,
      polishedText,
      changed,
      beforeAudit,
      afterAudit,
    };
    if (typeof options?.onPolished === 'function') {
      options.onPolished(polishedText, payload);
    }
    return payload;
  }

  polishBtn.addEventListener('click', () => {
    runPolish();
  });

  renderView();

  return {
    get audit() {
      return currentAudit;
    },
    get badge() {
      return currentBadge;
    },
    updateText(nextText) {
      currentText = String(nextText ?? '').trim();
      lastPolishState = null;
      renderView();
      return currentAudit;
    },
    polish: runPolish,
  };
}

/**
 * Attaches a live VanPhongTuNhien audit & 1-click polish bar directly inside `targetEl`.
 * Safe to call repeatedly on the same `targetEl` (reuses/replaces its dedicated slot cleanly).
 *
 * @param {HTMLElement} targetEl
 * @param {(() => string) | string} getTextFn
 * @param {(polishedText: string, meta: object) => void} [onPolishedFn]
 * @returns {{ refresh: () => object, polish: () => object, destroy: () => void } | null}
 */
export function attachVanPhongAuditBadge(targetEl, getTextFn, onPolishedFn) {
  if (!targetEl || typeof targetEl.ownerDocument === 'undefined') return null;
  const doc = targetEl.ownerDocument;

  const prev = attachedBadgeMap.get(targetEl);
  if (prev && typeof prev.destroy === 'function') {
    prev.destroy();
  }

  const slot = createEl(doc, 'div', 'v3-vp-attached-slot');
  targetEl.appendChild(slot);

  const readText = () => {
    if (typeof getTextFn === 'function') {
      try {
        return String(getTextFn() ?? '').trim();
      } catch {
        return '';
      }
    }
    return String(getTextFn ?? '').trim();
  };

  const widget = renderVanPhongWidget(slot, readText(), {
    compact: true,
    showIssues: true,
    showPreview: true,
    onPolished(polishedText, meta) {
      if (typeof onPolishedFn === 'function') {
        onPolishedFn(polishedText, meta);
      }
    },
  });

  const handle = {
    refresh() {
      return widget?.updateText(readText());
    },
    polish() {
      widget?.updateText(readText());
      return widget?.polish();
    },
    destroy() {
      if (slot.parentNode === targetEl) {
        targetEl.removeChild(slot);
      }
      if (attachedBadgeMap.get(targetEl) === handle) {
        attachedBadgeMap.delete(targetEl);
      }
    },
  };

  attachedBadgeMap.set(targetEl, handle);
  return handle;
}
