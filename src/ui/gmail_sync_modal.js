/**
 * Tier 1 (0-Token) — HanCidian v7.0.0 Gmail Cloud Sync & Custom Notebook Modals
 * Pure ES Module · 0 external dependencies · Browser & Node.js safe.
 *
 * Exports:
 *  - `validateSyncEmail(raw)`
 *  - `createGmailSyncModalController(hostAdapter = {})`
 *  - `openCreateNotebookModal(onCreated, opts = {})`
 */

import {
  createCustomNotebook,
  flushPendingSyncQueue,
  getOrCreateUserIdentity,
  getPendingSyncCount,
  getSavedUserEmail,
  hasConfirmedUserEmail,
  isGmailAddress,
  isValidEmailAddress,
  loadLocalVocab,
  loadSettings,
  pullFromCloud,
  saveUserEmailIdentity,
  syncToCloud,
} from '../services/cloud_sync.js';

const SUGGESTED_NOTEBOOK_NAMES = Object.freeze([
  'Giao tiếp hằng ngày',
  'Từ vựng công việc',
  'Du lịch & Ẩm thực',
  'Ôn thi HSK trọng tâm',
]);

let sessionSkippedPrompt = false;

export function _resetGmailSyncModalSessionForTests() {
  sessionSkippedPrompt = false;
}

/**
 * Validates an email input for cloud sync.
 * Prioritizes `@gmail.com` and accepts other valid email addresses with friendly guidance.
 */
export function validateSyncEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email) {
    return {
      ok: false,
      isGmail: false,
      email: '',
      error: 'Vui lòng nhập địa chỉ Gmail của bạn (ví dụ: tenban@gmail.com).',
    };
  }
  if (!isValidEmailAddress(email)) {
    return {
      ok: false,
      isGmail: false,
      email,
      error: 'Địa chỉ email chưa đúng định dạng. Vui lòng nhập dạng tenban@gmail.com.',
    };
  }
  const isGmail = isGmailAddress(email);
  return {
    ok: true,
    isGmail,
    email,
    hint: isGmail ? '' : 'Gợi ý: Dùng tài khoản @gmail.com để đồng bộ thuận tiện nhất trên mọi thiết bị.',
  };
}

function getDocSafe(preferredDoc) {
  if (preferredDoc && typeof preferredDoc.createElement === 'function') return preferredDoc;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') return document;
  return null;
}

function el(doc, tag, className = '', text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function purgeAllGmailSyncModals(doc) {
  if (!doc) return;
  try {
    const nodes = doc.querySelectorAll?.('.gmail-sync-modal, #gmailSyncModal');
    if (nodes) {
      for (const node of Array.from(nodes)) {
        if (node?.classList?.contains?.('create-nb-modal-overlay')) continue;
        if (node?.parentNode) node.parentNode.removeChild(node);
      }
    }
    const byId = doc.getElementById?.('gmailSyncModal');
    if (byId && byId.parentNode) byId.parentNode.removeChild(byId);
  } catch {
    // ignore minimal mock DOMs
  }
}

function dispatchCloudSyncDoneEvent(detail, doc) {
  try {
    const targetWin = typeof window !== 'undefined' ? window : null;
    if (targetWin && typeof targetWin.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      targetWin.dispatchEvent(new CustomEvent('hancidian:cloud-sync-done', { detail }));
    }
    if (doc && typeof doc.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      doc.dispatchEvent(new CustomEvent('hancidian:cloud-sync-done', { detail }));
    }
  } catch {
    // ignore in non-browser Node tests
  }
}

/**
 * Triggers silent background 2-way cloud sync after saving Gmail identity:
 * pulls from Cloudflare R2 Vault (or fallback cloud), merges locally (Zero-Wipe),
 * pushes any extra local words, guarantees modal cleanup, and fires `hancidian:cloud-sync-done`.
 */
async function runBackgroundCloudProvisionAndSync(hostAdapter, { doc = null, email = '', onFinished = null } = {}) {
  const settings = typeof hostAdapter?.getSettings === 'function'
    ? (hostAdapter.getSettings() || loadSettings())
    : loadSettings();
  const effectiveEmail = email || getSavedUserEmail();
  if (!effectiveEmail && !settings?.bridgeUrl && !settings?.cloudSyncUrl) {
    onFinished?.();
    return { ok: false, skipped: true };
  }

  try {
    // 1. Pull remote words/notebooks first so existing Cloudflare R2 Vault data merges safely (Zero-Wipe)
    const pulled = await pullFromCloud(settings);
    let finalWords = loadLocalVocab();
    if (pulled?.ok && Array.isArray(pulled.merged)) {
      finalWords = pulled.merged;
      if (typeof hostAdapter?.onVocabChanged === 'function') {
        hostAdapter.onVocabChanged(pulled.merged);
      }
    }

    // 2. Flush any queued offline changes or upload local words if vault was empty
    if (getPendingSyncCount() > 0) {
      await flushPendingSyncQueue(settings);
      finalWords = loadLocalVocab();
    } else if ((!pulled?.ok || pulled?.notFound) && finalWords.length > 0) {
      await syncToCloud(finalWords, settings, 'gmail_first_sync_v81');
    }

    const totalCount = finalWords.filter((w) => w?.status !== 'archived').length;
    const summaryMsg = `☁️ Đã đồng bộ thành công (${totalCount.toLocaleString('vi-VN')} từ)!`;

    // Guarantee any duplicate modal is removed before notifying UI
    onFinished?.();
    purgeAllGmailSyncModals(doc);

    dispatchCloudSyncDoneEvent(
      {
        ok: true,
        email: effectiveEmail,
        count: totalCount,
        words: finalWords,
        backend: pulled?.backend || 'cloud',
      },
      doc,
    );

    hostAdapter?.showToast?.(summaryMsg);
    if (typeof hostAdapter?.onSyncCompleted === 'function') {
      hostAdapter.onSyncCompleted({
        ok: true,
        count: totalCount,
        words: finalWords,
        email: effectiveEmail,
        message: summaryMsg,
      });
    }
    return { ok: true, count: totalCount, message: summaryMsg };
  } catch (err) {
    onFinished?.();
    purgeAllGmailSyncModals(doc);
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Creates a reusable controller for the Gmail Cloud Sync modal.
 * - First visit to Sổ tay (or `+ Tạo sổ tay`) when `!hasConfirmedUserEmail()` opens this modal.
 * - Once Gmail is confirmed, 2nd visit NEVER prompts again.
 * - Includes optional collapsible 6-char recovery code for Device 2 & subtle local-only escape hatch.
 */
export function createGmailSyncModalController(hostAdapter = {}) {
  let activeOverlay = null;
  let keydownHandler = null;
  let activeDoc = null;

  function close() {
    if (activeDoc && keydownHandler) {
      activeDoc.removeEventListener?.('keydown', keydownHandler);
    }
    keydownHandler = null;
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
    purgeAllGmailSyncModals(activeDoc || getDocSafe(hostAdapter?.doc));
  }

  function isOpen() {
    return Boolean(activeOverlay);
  }

  function open(opts = {}) {
    const doc = getDocSafe(opts.doc || hostAdapter?.doc);
    if (!doc) return false;
    close();
    purgeAllGmailSyncModals(doc);
    activeDoc = doc;

    const existingEmail = getSavedUserEmail();
    const currentIdentity = getOrCreateUserIdentity();
    const isEditing = Boolean(existingEmail);

    const overlay = el(doc, 'div', 'nb-note-modal-overlay gmail-sync-modal gmail-sync-modal-overlay topic-detail-overlay');
    overlay.id = 'gmailSyncModal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Đồng bộ Sổ tay đám mây');
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) {
        close();
        opts.onCancel?.();
      }
    });

    const box = el(doc, 'div', 'nb-note-modal gmail-sync-dialog card');
    box.style.maxWidth = '440px';
    box.style.width = '100%';
    box.style.padding = '20px';

    const head = el(doc, 'div', 'hsk-exam-card-top');
    head.appendChild(
      el(
        doc,
        'h3',
        '',
        isEditing ? '☁️ Tài khoản đồng bộ đám mây' : '☁️ Đồng bộ Sổ tay qua Gmail',
      ),
    );
    const xBtn = el(doc, 'button', 'btn btn-surface-sm', '✕');
    xBtn.type = 'button';
    xBtn.setAttribute('aria-label', 'Đóng');
    xBtn.addEventListener('click', () => {
      close();
      opts.onCancel?.();
    });
    head.appendChild(xBtn);
    box.appendChild(head);

    const desc = el(
      doc,
      'p',
      'muted-sm',
      isEditing
        ? 'Sổ tay, ghi chú và tiến độ ôn tập của bạn đang được tự động đồng bộ đám mây theo tài khoản bên dưới.'
        : 'Nhập Gmail một lần duy nhất để tự động lưu giữ từ vựng, ghi chú và sổ tay riêng của bạn trên mọi thiết bị.',
    );
    desc.style.margin = '8px 0 12px 0';
    desc.style.lineHeight = '1.5';
    box.appendChild(desc);

    const form = doc.createElement('form');
    form.noValidate = true;

    const emailLabel = el(doc, 'label', 'muted-sm', 'Địa chỉ Gmail của bạn');
    emailLabel.style.display = 'block';
    emailLabel.style.fontWeight = '600';
    emailLabel.style.marginBottom = '6px';
    form.appendChild(emailLabel);

    const emailInput = doc.createElement('input');
    emailInput.type = 'email';
    emailInput.className = 'hsk-writing-area gmail-sync-email-input';
    emailInput.placeholder = 'example@gmail.com';
    emailInput.autocomplete = 'email';
    emailInput.inputMode = 'email';
    emailInput.value = existingEmail;
    emailInput.style.width = '100%';
    emailInput.style.minHeight = '42px';
    emailInput.style.padding = '8px 12px';
    form.appendChild(emailInput);

    const msgEl = el(doc, 'div', 'gmail-sync-feedback muted-sm');
    msgEl.style.marginTop = '6px';
    msgEl.style.minHeight = '18px';
    form.appendChild(msgEl);

    // If user already has a confirmed email, show their 6-char recovery code for Device 2
    if (isEditing && currentIdentity?.recoveryCode6) {
      const codeBox = el(doc, 'div', 'gmail-sync-code-box');
      codeBox.style.marginTop = '10px';
      codeBox.style.padding = '10px 12px';
      codeBox.style.borderRadius = '10px';
      codeBox.style.background = 'var(--surface-2, rgba(127,127,127,0.08))';
      codeBox.style.display = 'flex';
      codeBox.style.alignItems = 'center';
      codeBox.style.justifyContent = 'space-between';
      codeBox.style.gap = '8px';

      const codeText = el(doc, 'div', 'muted-sm');
      codeText.appendChild(el(doc, 'span', '', 'Mã đồng bộ 6 ký tự (cho máy thứ 2): '));
      const codeStrong = el(doc, 'strong', '', currentIdentity.recoveryCode6);
      codeStrong.style.letterSpacing = '1.5px';
      codeText.appendChild(codeStrong);
      codeBox.appendChild(codeText);

      const copyBtn = el(doc, 'button', 'btn btn-surface-sm', '📋 Sao chép');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', () => {
        try {
          navigator?.clipboard?.writeText?.(currentIdentity.recoveryCode6);
        } catch {
          // ignore
        }
        hostAdapter?.showToast?.(`Đã sao chép mã đồng bộ: ${currentIdentity.recoveryCode6}`);
      });
      codeBox.appendChild(copyBtn);
      form.appendChild(codeBox);
    }

    // Optional collapsible Device-2 recovery code input
    const recoveryWrap = el(doc, 'div', 'gmail-sync-recovery-wrap');
    recoveryWrap.style.marginTop = '10px';

    const recoveryToggle = el(
      doc,
      'button',
      'btn btn-surface-sm gmail-sync-recovery-toggle',
      '▸ Đã dùng trên máy khác? Nhập mã 6 ký tự đồng bộ',
    );
    recoveryToggle.type = 'button';
    recoveryToggle.style.width = '100%';
    recoveryToggle.style.textAlign = 'left';
    recoveryToggle.style.fontSize = '0.82rem';
    recoveryToggle.style.whiteSpace = 'normal';
    recoveryToggle.style.lineHeight = '1.35';
    recoveryToggle.style.height = 'auto';
    recoveryToggle.style.padding = '8px 12px';

    const recoveryBody = el(doc, 'div', 'gmail-sync-recovery-body');
    recoveryBody.style.display = 'none';
    recoveryBody.style.marginTop = '8px';

    const codeInput = doc.createElement('input');
    codeInput.type = 'text';
    codeInput.className = 'hsk-writing-area gmail-sync-code-input';
    codeInput.maxLength = 6;
    codeInput.placeholder = 'Nhập 6 ký tự mã đồng bộ (ví dụ: A7K9P2)';
    codeInput.style.width = '100%';
    codeInput.style.minHeight = '40px';
    codeInput.style.padding = '8px 12px';
    codeInput.style.textTransform = 'uppercase';
    codeInput.style.letterSpacing = '2px';
    recoveryBody.appendChild(codeInput);

    let recoveryExpanded = false;
    recoveryToggle.addEventListener('click', () => {
      recoveryExpanded = !recoveryExpanded;
      recoveryBody.style.display = recoveryExpanded ? 'block' : 'none';
      recoveryToggle.textContent = recoveryExpanded
        ? '▾ Đã dùng trên máy khác? Nhập mã 6 ký tự đồng bộ'
        : '▸ Đã dùng trên máy khác? Nhập mã 6 ký tự đồng bộ';
      if (recoveryExpanded) codeInput.focus?.();
    });

    recoveryWrap.appendChild(recoveryToggle);
    recoveryWrap.appendChild(recoveryBody);
    form.appendChild(recoveryWrap);

    const actions = el(doc, 'div', 'btn-row-tight');
    actions.style.marginTop = '16px';
    actions.style.justifyContent = 'space-between';
    actions.style.alignItems = 'center';
    actions.style.flexWrap = 'wrap';
    actions.style.gap = '8px';

    const skipBtn = el(doc, 'button', 'btn btn-surface-sm gmail-sync-skip-btn', 'Dùng tạm trên máy này');
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', () => {
      sessionSkippedPrompt = true;
      close();
      opts.onSkip?.();
    });

    const submitBtn = el(
      doc,
      'button',
      'btn btn-coral-sm gmail-sync-submit-btn',
      isEditing ? '☁️ Cập nhật & Đồng bộ' : '☁️ Lưu & Đồng bộ đám mây',
    );
    submitBtn.type = 'submit';

    actions.appendChild(skipBtn);
    actions.appendChild(submitBtn);
    form.appendChild(actions);

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const check = validateSyncEmail(emailInput.value);
      if (!check.ok) {
        msgEl.textContent = check.error;
        msgEl.style.color = 'var(--danger, #dc2626)';
        emailInput.focus?.();
        return;
      }

      const codeRaw = codeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (codeRaw && codeRaw.length !== 6) {
        msgEl.textContent = 'Mã đồng bộ cần đủ đúng 6 ký tự (hoặc để trống nếu là thiết bị đầu tiên).';
        msgEl.style.color = 'var(--danger, #dc2626)';
        codeInput.focus?.();
        return;
      }

      submitBtn.disabled = true;
      const saved = saveUserEmailIdentity(check.email, { syncCode6: codeRaw });
      if (!saved.ok) {
        msgEl.textContent = saved.message || 'Không thể lưu tài khoản đồng bộ.';
        msgEl.style.color = 'var(--danger, #dc2626)';
        submitBtn.disabled = false;
        return;
      }

      sessionSkippedPrompt = false;
      close();
      purgeAllGmailSyncModals(doc);
      hostAdapter?.showToast?.(`☁️ Đang đồng bộ sổ tay (${saved.email})...`);
      hostAdapter?.onIdentityUpdated?.(saved);
      opts.onConfirmed?.(saved);

      // Silently sync with Cloudflare R2 Vault in background and guarantee modal stays closed
      runBackgroundCloudProvisionAndSync(hostAdapter, {
        doc,
        email: saved.email,
        onFinished: () => close(),
      }).catch(() => {
        close();
      });
    });

    emailInput.addEventListener('input', () => {
      const val = emailInput.value.trim();
      if (!val) {
        msgEl.textContent = '';
        return;
      }
      const check = validateSyncEmail(val);
      if (check.ok && check.hint) {
        msgEl.textContent = check.hint;
        msgEl.style.color = 'var(--muted, #64748b)';
      } else if (check.ok) {
        msgEl.textContent = '';
      }
    });

    box.appendChild(form);
    overlay.appendChild(box);
    (opts.mountParent || doc.body || doc.documentElement).appendChild(overlay);
    activeOverlay = overlay;

    keydownHandler = (ev) => {
      if (ev?.key === 'Escape') {
        close();
        opts.onCancel?.();
      }
    };
    doc.addEventListener?.('keydown', keydownHandler);
    emailInput.focus?.();
    return true;
  }

  /**
   * Ensures the user has confirmed Gmail before proceeding (only prompts on first visit
   * when `!hasConfirmedUserEmail()` and not skipped in the current session).
   */
  function ensureEmailThen(callback, opts = {}) {
    if (hasConfirmedUserEmail()) {
      callback?.({ email: getSavedUserEmail(), alreadyConfirmed: true });
      return true;
    }
    if (!opts.force && sessionSkippedPrompt) {
      callback?.({ email: '', skipped: true });
      return false;
    }
    return open({
      ...opts,
      onConfirmed: (saved) => callback?.(saved),
      onSkip: () => callback?.({ email: '', skipped: true }),
    });
  }

  function destroy() {
    close();
  }

  return {
    open,
    close,
    ensureEmailThen,
    isOpen,
    destroy,
  };
}

/**
 * Opens a focused modal for `+ Tạo sổ tay mới` and persists via `createCustomNotebook()`.
 * @param {(notebook: { id: string, name: string }) => void} [onCreated]
 * @param {object} [opts] - `{ doc, mountParent, showToast, onCancel }`
 */
export function openCreateNotebookModal(onCreated, opts = {}) {
  const doc = getDocSafe(opts.doc);
  if (!doc) return null;

  let closed = false;
  const overlay = el(doc, 'div', 'nb-note-modal-overlay gmail-sync-modal create-nb-modal-overlay topic-detail-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Tạo sổ tay mới');

  const close = () => {
    if (closed) return;
    closed = true;
    doc.removeEventListener?.('keydown', onKey);
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  };

  const onKey = (ev) => {
    if (ev?.key === 'Escape') {
      close();
      opts.onCancel?.();
    }
  };

  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) {
      close();
      opts.onCancel?.();
    }
  });

  const box = el(doc, 'div', 'nb-note-modal gmail-sync-dialog create-nb-modal card');
  box.style.maxWidth = '430px';
  box.style.width = '100%';
  box.style.padding = '20px';

  const head = el(doc, 'div', 'hsk-exam-card-top');
  head.appendChild(el(doc, 'h3', '', '📒 Tạo sổ tay mới'));
  const xBtn = el(doc, 'button', 'btn btn-surface-sm', '✕');
  xBtn.type = 'button';
  xBtn.setAttribute('aria-label', 'Đóng');
  xBtn.addEventListener('click', () => {
    close();
    opts.onCancel?.();
  });
  head.appendChild(xBtn);
  box.appendChild(head);

  const hint = el(
    doc,
    'p',
    'muted-sm',
    'Phân loại từ vựng theo chủ đề riêng để dễ ôn tập, luyện viết và làm flashcard.',
  );
  hint.style.margin = '8px 0 12px 0';
  box.appendChild(hint);

  const form = doc.createElement('form');
  form.noValidate = true;

  const input = doc.createElement('input');
  input.type = 'text';
  input.className = 'hsk-writing-area create-nb-name-input';
  input.maxLength = 48;
  input.placeholder = 'Nhập tên sổ tay (vd: Giao tiếp đi làm, Du lịch...)';
  input.style.width = '100%';
  input.style.minHeight = '42px';
  input.style.padding = '8px 12px';
  form.appendChild(input);

  const errEl = el(doc, 'div', 'muted-sm');
  errEl.style.marginTop = '6px';
  errEl.style.minHeight = '18px';
  errEl.style.color = 'var(--danger, #dc2626)';
  form.appendChild(errEl);

  const chipsWrap = el(doc, 'div', 'btn-row-tight');
  chipsWrap.style.marginTop = '6px';
  chipsWrap.style.flexWrap = 'wrap';
  chipsWrap.style.gap = '6px';
  for (const suggestion of SUGGESTED_NOTEBOOK_NAMES) {
    const chip = el(doc, 'button', 'hc-hsk-pill', `+ ${suggestion}`);
    chip.type = 'button';
    chip.style.fontSize = '0.8rem';
    chip.addEventListener('click', () => {
      input.value = suggestion;
      errEl.textContent = '';
      input.focus?.();
    });
    chipsWrap.appendChild(chip);
  }
  form.appendChild(chipsWrap);

  const actions = el(doc, 'div', 'btn-row-tight');
  actions.style.marginTop = '16px';
  actions.style.justifyContent = 'flex-end';
  actions.style.gap = '8px';

  const cancelBtn = el(doc, 'button', 'btn btn-surface-sm', 'Hủy');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => {
    close();
    opts.onCancel?.();
  });

  const createBtn = el(doc, 'button', 'btn btn-coral-sm create-nb-submit-btn', '+ Tạo sổ tay');
  createBtn.type = 'submit';

  actions.appendChild(cancelBtn);
  actions.appendChild(createBtn);
  form.appendChild(actions);

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const res = createCustomNotebook(input.value);
    if (!res.ok) {
      errEl.textContent = res.message || 'Vui lòng nhập tên sổ tay hợp lệ.';
      input.focus?.();
      return;
    }
    close();
    opts.showToast?.(
      res.existed
        ? `Đã mở sổ tay “${res.notebook.name}”.`
        : `📒 Đã tạo sổ tay mới “${res.notebook.name}”.`,
    );
    onCreated?.(res.notebook, res);
  });

  box.appendChild(form);
  overlay.appendChild(box);
  (opts.mountParent || doc.body || doc.documentElement).appendChild(overlay);
  doc.addEventListener?.('keydown', onKey);
  input.focus?.();

  return { close };
}
