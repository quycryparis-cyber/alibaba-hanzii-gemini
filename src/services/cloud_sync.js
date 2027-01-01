/**
 * Tier-1 Local + Multi-User Cloud Persistence Service (v7.0.0 Zero-Wipe Data Continuity)
 * - Stores local vocab & user config safely in localStorage (preserving legacy
 *   `alibaba_hanzii_vocab_v1` key for 100% Zero-Wipe migration).
 * - Multi-Notebook Registry (`hancidian_custom_notebooks_v7`, Zero-Wipe).
 * - Persistent Gmail Identity + Invisible 24-char Sync Key (`hancidian_sync_key_v7`)
 *   + optional 6-char Device-2 recovery code (never prompts twice on returning visits).
 * - Offline Pending Sync Queue (`hancidian_pending_sync_v7`) with 80-word chunked auto-flush
 *   on `online` event.
 * - Clean neutral cloud status copy (100% free of internal backend storage terminology).
 */

import {
  DEFAULT_NOTEBOOK,
  DEFAULT_NOTEBOOK_LABEL,
  cleanText,
  decodeCompactNotebookVault,
  encodeCompactNotebookVault,
  isDefaultNotebookName,
  mergeVocabLists,
  normalizeHanziKey,
  normalizeNotebookName,
  normalizeVocabEntry,
} from '../core/vocab_schema.js';
import {
  CUSTOM_NOTEBOOKS_STORAGE_KEY,
  PENDING_SYNC_QUEUE_STORAGE_KEY,
  USER_SYNC_KEY_STORAGE_KEY,
  resolveEffectiveNotebookVaultUrl,
} from '../core/runtime_config.js';

export {
  CUSTOM_NOTEBOOKS_STORAGE_KEY,
  PENDING_SYNC_QUEUE_STORAGE_KEY,
  USER_SYNC_KEY_STORAGE_KEY,
};

export const VAULT_META_STORAGE_KEY = 'hancidian_vault_meta_v8';

const STORAGE_KEYS = {
  VOCAB: 'alibaba_hanzii_vocab_v1',
  SETTINGS: 'alibaba_hanzii_settings_v1',
  LOGS: 'alibaba_hanzii_study_logs_v1',
  LAST_EXERCISES: 'alibaba_hanzii_last_ex_v1',
  USER_IDENTITY: 'hancidian_user_identity_v5',
  CUSTOM_NOTEBOOKS: CUSTOM_NOTEBOOKS_STORAGE_KEY,
  PENDING_SYNC: PENDING_SYNC_QUEUE_STORAGE_KEY,
  SYNC_KEY: USER_SYNC_KEY_STORAGE_KEY,
  VAULT_META: VAULT_META_STORAGE_KEY,
};

export const USER_IDENTITY_STORAGE_KEY = STORAGE_KEYS.USER_IDENTITY;
export const PENDING_SYNC_CHUNK_SIZE = 80;
export const CLOUD_SYNC_MODE_V7 = 'personal_sheet_v7';

export const DEFAULT_BRIDGE_URL =
  'https://script.google.com/macros/s/AKfycby8-lUc3ACveAuTkNnhv1ONQob58cN-wDY9bv067m-Ud7Y-LqhFKGRcdOjsq1nfM1W0PA/exec';

export const DEFAULT_DRIVE_DOC_URL =
  'https://docs.google.com/document/d/1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8/edit';

export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM/edit';

export const STARTER_ALIBABA_WORDS = [
  { hanzi: '商务', pinyin: 'shāngwù', meaning_vi: 'thương mại, kinh doanh', example_cn: '我们在商务合作中非常重视信誉。', example_vi: 'Chúng tôi rất coi trọng uy tín trong hợp tác kinh doanh.' },
  { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua, mua hàng sỉ', example_cn: '公司需要采购一批新产品。', example_vi: 'Công ty cần thu mua một lô sản phẩm mới.' },
  { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp', example_cn: '这家供应商的价格很合理。', example_vi: 'Giá của nhà cung cấp này rất hợp lý.' },
  { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá', example_cn: '请发给我最新的报价单。', example_vi: 'Vui lòng gửi cho tôi bảng báo giá mới nhất.' },
  { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu', example_cn: '下单前我们先看样品。', example_vi: 'Trước khi đặt hàng chúng ta xem hàng mẫu trước.' },
  { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'giao hàng, xuất hàng', example_cn: '付款后三天内安排发货。', example_vi: 'Sắp xếp giao hàng trong vòng 3 ngày sau khi thanh toán.' },
  { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, logistics', example_cn: '请帮我查一下物流信息。', example_vi: 'Vui lòng kiểm tra giúp tôi thông tin vận chuyển.' },
  { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan hải quan', example_cn: '这批货物已经顺利清关了。', example_vi: 'Lô hàng này đã thông quan thuận lợi rồi.' },
];

export const STARTER_VOCAB_WORDS = STARTER_ALIBABA_WORDS;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const GMAIL_RE = /^[^\s@]+@gmail\.com$/i;

// In-memory storage fallback for Node.js environments without localStorage
const _memoryStorage = new Map();
let _onlineListenerAttached = false;
let _onlineSettingsGetter = null;
let _flushInProgress = false;

function hasBrowserLocalStorage() {
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage !== null;
  } catch {
    return false;
  }
}

function isNavigatorOffline() {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  } catch {
    return false;
  }
}

function safeStorageGet(key, fallback) {
  try {
    const raw = hasBrowserLocalStorage()
      ? globalThis.localStorage.getItem(key)
      : (_memoryStorage.has(key) ? _memoryStorage.get(key) : null);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeStorageSet(key, val) {
  try {
    const serialized = JSON.stringify(val);
    if (hasBrowserLocalStorage()) {
      globalThis.localStorage.setItem(key, serialized);
    } else {
      _memoryStorage.set(key, serialized);
    }
    return true;
  } catch {
    return false;
  }
}

export function _resetCloudSyncMemoryForTests() {
  _memoryStorage.clear();
  _flushInProgress = false;
  try {
    if (hasBrowserLocalStorage() && typeof globalThis.localStorage.removeItem === 'function') {
      globalThis.localStorage.removeItem(STORAGE_KEYS.VAULT_META);
    }
  } catch {
    // ignore
  }
}

function stripVietnameseAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function randomFromAlphabet(alphabet, length) {
  let out = '';
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(length);
      globalThis.crypto.getRandomValues(buf);
      for (let i = 0; i < length; i += 1) {
        out += alphabet[buf[i] % alphabet.length];
      }
      return out;
    }
  } catch {
    // fallback to Math.random
  }
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function generateRandomUserId() {
  return `HC-${randomFromAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 6)}`;
}

function generateSyncKey24() {
  return randomFromAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', 24);
}

function generateRecoveryCode6() {
  return randomFromAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 6);
}

function normalizeRecoveryCode6(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return cleaned.length === 6 ? cleaned : '';
}

function deterministicHash4(str) {
  const input = String(str || '').trim().toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1679616).toString(36).padStart(4, '0').slice(0, 4);
}

export function isValidEmailAddress(email) {
  return EMAIL_RE.test(String(email || '').trim());
}

export function isGmailAddress(email) {
  return GMAIL_RE.test(String(email || '').trim());
}

/**
 * Builds a safe tab name `User_<safe_id>` (<= 31 chars, no forbidden chars).
 * Kept 100% compatible with v5.8 assertions:
 *  - buildUserSheetTabName('HC-ABC123', 'alice@gmail.com') -> "User_alice"
 *  - accountName "Minh Ánh" -> "User_minhanh"
 */
export function buildUserSheetTabName(userId, accountName = '') {
  const rawAccount = String(accountName || '').trim();
  const rawId = String(userId || '').trim() || 'HC-000000';

  let safeBase = '';
  if (rawAccount) {
    const basePart = rawAccount.includes('@') ? rawAccount.split('@')[0] : rawAccount;
    const ascii = stripVietnameseAccents(basePart).toLowerCase();
    safeBase = ascii
      .replace(/[:\\/?*\[\]]/g, '')
      .replace(/[^a-z0-9]+/g, '')
      .trim();
  }

  if (!safeBase) {
    safeBase = stripVietnameseAccents(rawId)
      .replace(/[:\\/?*\[\]]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  if (!safeBase) safeBase = 'HC_USER';
  const maxBaseLen = 31 - 'User_'.length;
  return `User_${safeBase.slice(0, maxBaseLen)}`;
}

/**
 * Collision-safe v7 personal tab name `User_<slug>_<4charHash>` (<= 31 chars).
 * Distinguishes `alice.a@gmail.com` vs `alicea@gmail.com` vs `alice@yahoo.com`.
 */
export function buildCollisionSafeTabName(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const localPart = normalized.includes('@') ? normalized.split('@')[0] : normalized;
  let safeSlug = stripVietnameseAccents(localPart)
    .toLowerCase()
    .replace(/[:\\/?*\[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
  if (!safeSlug) safeSlug = 'user';
  const hash4 = deterministicHash4(normalized || safeSlug);
  const maxSlugLen = 31 - 'User_'.length - 1 - hash4.length; // 21 chars
  return `User_${safeSlug.slice(0, maxSlugLen)}_${hash4}`;
}

/**
 * Ensures an invisible 24-char sync key & 6-char Device-2 recovery code exist in `hancidian_sync_key_v7`.
 */
export function getOrCreateSyncKey() {
  const saved = safeStorageGet(STORAGE_KEYS.SYNC_KEY, null);
  if (saved && typeof saved === 'object' && typeof saved.syncKey === 'string' && saved.syncKey.length >= 16) {
    const recoveryCode6 = normalizeRecoveryCode6(saved.recoveryCode6) || generateRecoveryCode6();
    if (saved.recoveryCode6 !== recoveryCode6) {
      safeStorageSet(STORAGE_KEYS.SYNC_KEY, {
        syncKey: saved.syncKey,
        recoveryCode6,
        updatedAt: new Date().toISOString(),
      });
    }
    return { syncKey: saved.syncKey, recoveryCode6 };
  }
  const created = {
    syncKey: generateSyncKey24(),
    recoveryCode6: generateRecoveryCode6(),
    updatedAt: new Date().toISOString(),
  };
  safeStorageSet(STORAGE_KEYS.SYNC_KEY, created);
  return { syncKey: created.syncKey, recoveryCode6: created.recoveryCode6 };
}

/**
 * Gets or creates persistent per-user identity stored under `hancidian_user_identity_v5`.
 * Returns `{ userId, accountName, sheetTabName, email, emailConfirmed, syncKey, recoveryCode6, personalTabName }`.
 */
export function getOrCreateUserIdentity() {
  const saved = safeStorageGet(STORAGE_KEYS.USER_IDENTITY, null);
  if (saved && typeof saved === 'object' && typeof saved.userId === 'string' && saved.userId.trim()) {
    const userId = saved.userId.trim();
    const accountName = String(saved.accountName || '').trim();
    const email = String(saved.email || '').trim().toLowerCase();
    const emailConfirmed = Boolean(saved.emailConfirmed && isValidEmailAddress(email));
    const sheetTabName = saved.sheetTabName && /^User_[A-Za-z0-9_-]{1,26}$/.test(saved.sheetTabName)
      ? saved.sheetTabName
      : buildUserSheetTabName(userId, accountName || email);
    const personalTabName = email
      ? (saved.personalTabName || buildCollisionSafeTabName(email))
      : '';
    const syncKeyObj = saved.syncKey ? { syncKey: saved.syncKey, recoveryCode6: normalizeRecoveryCode6(saved.recoveryCode6) } : null;
    const identity = {
      userId,
      accountName,
      sheetTabName,
      ...(email ? { email } : {}),
      ...(emailConfirmed ? { emailConfirmed: true } : {}),
      ...(syncKeyObj?.syncKey ? { syncKey: syncKeyObj.syncKey } : {}),
      ...(syncKeyObj?.recoveryCode6 ? { recoveryCode6: syncKeyObj.recoveryCode6 } : {}),
      ...(personalTabName ? { personalTabName } : {}),
    };
    if (saved.sheetTabName !== sheetTabName) {
      safeStorageSet(STORAGE_KEYS.USER_IDENTITY, identity);
    }
    return identity;
  }

  const userId = generateRandomUserId();
  const accountName = '';
  const sheetTabName = buildUserSheetTabName(userId, accountName);
  const created = { userId, accountName, sheetTabName };
  safeStorageSet(STORAGE_KEYS.USER_IDENTITY, created);
  return created;
}

export const getUserIdentity = getOrCreateUserIdentity;

/**
 * Updates persistent per-user identity (`accountName` and/or `userId`) and recomputes `sheetTabName`.
 * Preserves existing confirmed email & syncKey fields cleanly.
 */
export function saveUserIdentity({ accountName, userId, email, emailConfirmed } = {}) {
  const current = getOrCreateUserIdentity();
  const nextUserId = typeof userId === 'string' && userId.trim()
    ? cleanText(userId, 48)
    : current.userId;
  const nextAccountName = accountName !== undefined
    ? cleanText(accountName, 80)
    : current.accountName;
  const nextEmail = email !== undefined
    ? String(email || '').trim().toLowerCase()
    : (current.email || '');
  const nextConfirmed = emailConfirmed !== undefined
    ? Boolean(emailConfirmed && isValidEmailAddress(nextEmail))
    : Boolean(current.emailConfirmed && isValidEmailAddress(nextEmail));
  const nextSheetTabName = buildUserSheetTabName(nextUserId, nextAccountName || nextEmail);
  const nextPersonalTab = nextEmail ? buildCollisionSafeTabName(nextEmail) : (current.personalTabName || '');

  const identity = {
    userId: nextUserId,
    accountName: nextAccountName,
    sheetTabName: nextSheetTabName,
    ...(nextEmail ? { email: nextEmail } : {}),
    ...(nextConfirmed ? { emailConfirmed: true } : {}),
    ...(current.syncKey ? { syncKey: current.syncKey } : {}),
    ...(current.recoveryCode6 ? { recoveryCode6: current.recoveryCode6 } : {}),
    ...(nextPersonalTab ? { personalTabName: nextPersonalTab } : {}),
  };
  safeStorageSet(STORAGE_KEYS.USER_IDENTITY, identity);
  return identity;
}

/**
 * Returns true once the user has confirmed a valid email address so returning visits never prompt again.
 */
export function hasConfirmedUserEmail() {
  const saved = safeStorageGet(STORAGE_KEYS.USER_IDENTITY, null);
  return Boolean(saved && saved.emailConfirmed === true && isValidEmailAddress(saved.email));
}

/**
 * Returns the saved lowercase user email if present, or empty string.
 */
export function getSavedUserEmail() {
  const saved = safeStorageGet(STORAGE_KEYS.USER_IDENTITY, null);
  const email = String(saved?.email || '').trim().toLowerCase();
  return isValidEmailAddress(email) ? email : '';
}

/**
 * Persists user Gmail permanently in `hancidian_user_identity_v5` + `hancidian_sync_key_v7`,
 * auto-generating an invisible 24-char `syncKey` (Device 1) and storing optional 6-char `syncCode6` (Device 2).
 */
export function saveUserEmailIdentity(email, { syncCode6 = '' } = {}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!isValidEmailAddress(normalizedEmail)) {
    return { ok: false, error: 'INVALID_EMAIL', message: 'Địa chỉ Gmail không hợp lệ.' };
  }

  const current = getOrCreateUserIdentity();
  const keyBundle = getOrCreateSyncKey();
  const explicitRecovery = normalizeRecoveryCode6(syncCode6);
  const recoveryCode6 = explicitRecovery || keyBundle.recoveryCode6;

  // Persist sync key & recovery code in `hancidian_sync_key_v7`
  safeStorageSet(STORAGE_KEYS.SYNC_KEY, {
    syncKey: keyBundle.syncKey,
    recoveryCode6,
    updatedAt: new Date().toISOString(),
  });

  const nextAccountName = current.accountName || normalizedEmail.split('@')[0];
  const nextSheetTabName = buildUserSheetTabName(current.userId, normalizedEmail);
  const personalTabName = buildCollisionSafeTabName(normalizedEmail);

  const identity = {
    userId: current.userId,
    accountName: nextAccountName,
    sheetTabName: nextSheetTabName,
    email: normalizedEmail,
    emailConfirmed: true,
    syncKey: keyBundle.syncKey,
    recoveryCode6,
    personalTabName,
  };
  safeStorageSet(STORAGE_KEYS.USER_IDENTITY, identity);
  return {
    ok: true,
    message: 'Đã lưu tài khoản đồng bộ',
    ...identity,
  };
}

// ============================================================================
// MULTI-NOTEBOOK REGISTRY (`hancidian_custom_notebooks_v7`, Zero-Wipe)
// ============================================================================

function normalizeCustomNotebookIdRaw(rawId) {
  const s = String(rawId || '').trim();
  if (!s) return '';
  if (s.startsWith('custom:')) return s.slice('custom:'.length).trim();
  return s;
}

function buildCustomNotebookId(name) {
  const slug = stripVietnameseAccents(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20) || 'notebook';
  const suffix = randomFromAlphabet('abcdefghjkmnpqrstuvwxyz23456789', 4);
  return `nb_${slug}_${suffix}`;
}

/**
 * Loads all user-created custom notebooks from `hancidian_custom_notebooks_v7`.
 * @returns {Array<{ id: string, name: string, created_at: string, updated_at: string }>}
 */
export function loadCustomNotebooks() {
  const raw = safeStorageGet(STORAGE_KEYS.CUSTOM_NOTEBOOKS, []);
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = cleanText(item.id || '', 64);
    const name = cleanText(item.name || '', 48);
    if (!id || !name || seen.has(id) || isDefaultNotebookName(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      created_at: String(item.created_at || item.updated_at || new Date().toISOString()),
      updated_at: String(item.updated_at || item.created_at || new Date().toISOString()),
    });
  }
  return out;
}

function saveCustomNotebooks(list) {
  if (!Array.isArray(list)) return false;
  return safeStorageSet(STORAGE_KEYS.CUSTOM_NOTEBOOKS, list);
}

/**
 * Creates a new custom notebook (Zero-Wipe). Prevents empty or duplicate names.
 */
export function createCustomNotebook(name) {
  const cleaned = cleanText(name || '', 48);
  if (!cleaned) {
    return { ok: false, error: 'EMPTY_NOTEBOOK_NAME', message: 'Vui lòng nhập tên sổ tay.' };
  }
  if (isDefaultNotebookName(cleaned)) {
    return { ok: false, error: 'RESERVED_NOTEBOOK_NAME', message: 'Tên sổ tay này đã được dùng làm sổ mặc định.' };
  }

  const existing = loadCustomNotebooks();
  const dup = existing.find((nb) => nb.name.toLowerCase() === cleaned.toLowerCase());
  if (dup) {
    return { ok: true, existed: true, id: dup.id, name: dup.name, notebook: dup, notebooks: existing };
  }

  const nowIso = new Date().toISOString();
  const notebook = {
    id: buildCustomNotebookId(cleaned),
    name: cleaned,
    created_at: nowIso,
    updated_at: nowIso,
  };
  const next = [...existing, notebook];
  saveCustomNotebooks(next);
  return { ok: true, existed: false, id: notebook.id, name: notebook.name, notebook, notebooks: next };
}

/**
 * Renames an existing custom notebook by ID.
 */
export function renameCustomNotebook(id, nextName) {
  const targetId = normalizeCustomNotebookIdRaw(id);
  const cleaned = cleanText(nextName || '', 48);
  if (!targetId) return { ok: false, error: 'INVALID_NOTEBOOK_ID' };
  if (!cleaned) return { ok: false, error: 'EMPTY_NOTEBOOK_NAME', message: 'Vui lòng nhập tên sổ tay mới.' };

  const existing = loadCustomNotebooks();
  const idx = existing.findIndex((nb) => nb.id === targetId);
  if (idx === -1) return { ok: false, error: 'NOTEBOOK_NOT_FOUND' };

  const updated = {
    ...existing[idx],
    name: cleaned,
    updated_at: new Date().toISOString(),
  };
  const next = existing.slice();
  next[idx] = updated;
  saveCustomNotebooks(next);
  return { ok: true, notebook: updated, notebooks: next };
}

/**
 * Deletes a custom notebook by ID.
 * Zero-Wipe rule: removes that notebook tag from words WITHOUT deleting words that still belong
 * to `my_notebook` (`alibaba`) or any other notebook!
 */
export function deleteCustomNotebook(id) {
  const targetId = normalizeCustomNotebookIdRaw(id);
  if (!targetId || isDefaultNotebookName(targetId)) {
    return { ok: false, error: 'CANNOT_DELETE_DEFAULT_NOTEBOOK' };
  }

  const existingNotebooks = loadCustomNotebooks();
  const nextNotebooks = existingNotebooks.filter((nb) => nb.id !== targetId);
  const existed = nextNotebooks.length !== existingNotebooks.length;
  if (existed) {
    saveCustomNotebooks(nextNotebooks);
  }

  // Strip the deleted notebook tag from saved words safely
  const nowIso = new Date().toISOString();
  const vocab = loadLocalVocab();
  const updatedVocab = [];
  let wordsUntagged = 0;
  let wordsRemoved = 0;
  const changedForSync = [];

  for (const word of vocab) {
    const nbList = Array.isArray(word.notebooks) && word.notebooks.length > 0
      ? word.notebooks.slice()
      : [word.notebook || DEFAULT_NOTEBOOK];
    const hasTag = nbList.includes(targetId) || word.notebook === targetId;
    if (!hasTag) {
      updatedVocab.push(word);
      continue;
    }

    const remainingTags = nbList.filter((t) => t !== targetId);
    if (remainingTags.length > 0) {
      const nextWord = {
        ...word,
        notebook: remainingTags[0],
        notebooks: remainingTags,
        updated_at: nowIso,
      };
      updatedVocab.push(nextWord);
      changedForSync.push(nextWord);
      wordsUntagged += 1;
    } else {
      // Word belonged ONLY to the deleted custom notebook (not in `my_notebook`)
      wordsRemoved += 1;
    }
  }

  if (wordsUntagged > 0 || wordsRemoved > 0) {
    saveLocalVocab(updatedVocab);
    if (changedForSync.length > 0) {
      enqueuePendingUpsert(changedForSync);
    }
  }

  return {
    ok: true,
    deleted: existed,
    deletedId: targetId,
    notebooks: nextNotebooks,
    wordsUntagged,
    wordsRemoved,
  };
}

function registerDiscoveredCustomNotebooksFromWords(words) {
  if (!Array.isArray(words) || words.length === 0) return;
  const existing = loadCustomNotebooks();
  const byId = new Set(existing.map((nb) => nb.id));
  const nowIso = new Date().toISOString();
  let changed = false;

  for (const w of words) {
    const nbs = Array.isArray(w?.notebooks) ? w.notebooks : (w?.notebook ? [w.notebook] : []);
    for (const nb of nbs) {
      const id = cleanText(nb || '', 64);
      if (!id || isDefaultNotebookName(id) || byId.has(id)) continue;
      // Derive friendly display name from id if not yet registered locally
      const pretty = id.replace(/^nb_/i, '').replace(/_[a-z0-9]{4}$/i, '').replace(/_/g, ' ').trim() || id;
      existing.push({
        id,
        name: pretty.charAt(0).toUpperCase() + pretty.slice(1),
        created_at: nowIso,
        updated_at: nowIso,
      });
      byId.add(id);
      changed = true;
    }
  }
  if (changed) {
    saveCustomNotebooks(existing);
  }
}

// ============================================================================
// OFFLINE PENDING SYNC QUEUE (`hancidian_pending_sync_v7`)
// ============================================================================

export function loadPendingSyncQueue() {
  const raw = safeStorageGet(STORAGE_KEYS.PENDING_SYNC, null);
  if (!raw || typeof raw !== 'object') {
    return { upserts: {}, deletes: {}, updated_at: '' };
  }
  return {
    upserts: raw.upserts && typeof raw.upserts === 'object' ? { ...raw.upserts } : {},
    deletes: raw.deletes && typeof raw.deletes === 'object' ? { ...raw.deletes } : {},
    updated_at: String(raw.updated_at || ''),
  };
}

function savePendingSyncQueue(queue) {
  return safeStorageSet(STORAGE_KEYS.PENDING_SYNC, {
    upserts: queue.upserts || {},
    deletes: queue.deletes || {},
    updated_at: new Date().toISOString(),
  });
}

export function getPendingSyncCount() {
  const q = loadPendingSyncQueue();
  return Object.keys(q.upserts).length + Object.keys(q.deletes).length;
}

export function enqueuePendingUpsert(words) {
  const arr = Array.isArray(words) ? words : [words];
  if (arr.length === 0) return 0;
  const q = loadPendingSyncQueue();
  let added = 0;
  for (const raw of arr) {
    const entry = normalizeVocabEntry(raw);
    if (!entry) continue;
    q.upserts[entry.hanzi_key] = entry;
    delete q.deletes[entry.hanzi_key];
    added += 1;
  }
  if (added > 0) savePendingSyncQueue(q);
  return getPendingSyncCount();
}

export function enqueuePendingDelete(word, opts = {}) {
  const key = normalizeHanziKey(word);
  if (!key) return getPendingSyncCount();
  const q = loadPendingSyncQueue();
  delete q.upserts[key];
  q.deletes[key] = {
    word: key,
    notebookId: opts?.notebookId ? normalizeCustomNotebookIdRaw(opts.notebookId) : '',
    ts: new Date().toISOString(),
  };
  savePendingSyncQueue(q);
  return getPendingSyncCount();
}

/**
 * Flushes queued offline upserts (chunked 80 words/batch) & deletes to cloud.
 */
export async function flushPendingSyncQueue(settings = {}, { chunkSize = PENDING_SYNC_CHUNK_SIZE } = {}) {
  if (_flushInProgress) {
    return { ok: true, skipped: true, reason: 'already_flushing', pending: getPendingSyncCount() };
  }
  const cloudUrl = resolveCloudSyncUrl(settings);
  const vaultUrl = resolveVaultSyncUrl(settings);
  if (!cloudUrl && !vaultUrl) {
    return { ok: false, skipped: true, message: 'Chế độ lưu cục bộ trên máy.', pending: getPendingSyncCount() };
  }
  if (isNavigatorOffline()) {
    return { ok: false, offline: true, message: 'Đang chờ kết nối mạng để đồng bộ đám mây.', pending: getPendingSyncCount() };
  }

  const q = loadPendingSyncQueue();
  const upsertEntries = Object.values(q.upserts);
  const deleteEntries = Object.values(q.deletes);
  if (upsertEntries.length === 0 && deleteEntries.length === 0) {
    return { ok: true, flushedUpserts: 0, flushedDeletes: 0, pending: 0, message: 'Đã đồng bộ đám mây' };
  }

  _flushInProgress = true;
  const effectiveChunk = Math.max(1, Math.min(200, Number(chunkSize) || PENDING_SYNC_CHUNK_SIZE));
  let flushedUpserts = 0;
  let flushedDeletes = 0;

  try {
    // 1. Chunked upserts (80 words per batch)
    for (let i = 0; i < upsertEntries.length; i += effectiveChunk) {
      const batch = upsertEntries.slice(i, i + effectiveChunk);
      const res = await pushWordsToCloud(batch, settings, 'offline_queue_flush', { skipEnqueueOnFailure: true });
      if (!res || !res.ok) {
        return {
          ok: false,
          flushedUpserts,
          flushedDeletes,
          pending: getPendingSyncCount(),
          error: res?.error || 'FLUSH_UPSERT_FAILED',
        };
      }
      const latestQ = loadPendingSyncQueue();
      for (const item of batch) {
        delete latestQ.upserts[item.hanzi_key];
      }
      savePendingSyncQueue(latestQ);
      flushedUpserts += batch.length;
    }

    // 2. Queued deletes
    for (const del of deleteEntries) {
      const res = await deleteFromCloud(del.word, settings, { skipEnqueueOnFailure: true });
      if (!res || !res.ok) {
        return {
          ok: false,
          flushedUpserts,
          flushedDeletes,
          pending: getPendingSyncCount(),
          error: res?.error || 'FLUSH_DELETE_FAILED',
        };
      }
      const latestQ = loadPendingSyncQueue();
      delete latestQ.deletes[del.word];
      savePendingSyncQueue(latestQ);
      flushedDeletes += 1;
    }

    return {
      ok: true,
      flushedUpserts,
      flushedDeletes,
      pending: getPendingSyncCount(),
      message: 'Đã đồng bộ đám mây',
    };
  } catch (err) {
    return {
      ok: false,
      flushedUpserts,
      flushedDeletes,
      pending: getPendingSyncCount(),
      error: err?.message || String(err),
    };
  } finally {
    _flushInProgress = false;
  }
}

/**
 * Registers a single browser `online` event listener to automatically flush pending offline sync deltas.
 */
export function initOfflineSyncAutoFlush(getSettingsFn = loadSettings) {
  if (typeof getSettingsFn === 'function') {
    _onlineSettingsGetter = getSettingsFn;
  }
  if (_onlineListenerAttached) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  _onlineListenerAttached = true;
  window.addEventListener('online', () => {
    const settings = typeof _onlineSettingsGetter === 'function' ? _onlineSettingsGetter() : loadSettings();
    if (getPendingSyncCount() > 0) {
      flushPendingSyncQueue(settings).catch(() => {});
    }
  });
}

// ============================================================================
// REQUEST IDENTITY & SETTINGS HELPERS
// ============================================================================

function resolveCloudSyncUrl(settings) {
  if (!settings || typeof settings !== 'object') return '';
  if (typeof settings.cloudSyncUrl === 'string' && settings.cloudSyncUrl.trim()) {
    return settings.cloudSyncUrl.trim();
  }
  if (typeof settings.bridgeUrl === 'string' && settings.bridgeUrl.trim()) {
    return settings.bridgeUrl.trim();
  }
  return '';
}

function resolveIdentityForRequest(settings) {
  const identity = getOrCreateUserIdentity();
  const userId = (settings?.userId && String(settings.userId).trim()) || identity.userId;
  const accountName = settings?.accountName !== undefined
    ? String(settings.accountName || '').trim()
    : identity.accountName;
  const email = (settings?.email !== undefined ? String(settings.email || '').trim().toLowerCase() : (identity.email || ''));
  const sheetTabName = (settings?.sheetTabName && String(settings.sheetTabName).trim())
    || (userId === identity.userId && accountName === identity.accountName
      ? identity.sheetTabName
      : buildUserSheetTabName(userId, accountName || email));
  const personalTabName = email ? buildCollisionSafeTabName(email) : (identity.personalTabName || '');

  let syncKey = identity.syncKey || '';
  let recoveryCode6 = identity.recoveryCode6 || '';
  if (email && !syncKey) {
    const bundle = getOrCreateSyncKey();
    syncKey = bundle.syncKey;
    recoveryCode6 = recoveryCode6 || bundle.recoveryCode6;
  }

  return {
    userId,
    accountName,
    sheetTabName,
    email,
    emailConfirmed: Boolean(identity.emailConfirmed && isValidEmailAddress(email)),
    syncKey,
    recoveryCode6,
    personalTabName,
  };
}

export function loadSettings() {
  const saved = safeStorageGet(STORAGE_KEYS.SETTINGS, {});
  const bridgeUrl = saved.bridgeUrl !== undefined && saved.bridgeUrl !== ''
    ? saved.bridgeUrl
    : (saved.cloudSyncUrl !== undefined && saved.cloudSyncUrl !== '' ? saved.cloudSyncUrl : DEFAULT_BRIDGE_URL);
  return {
    notebook: normalizeNotebookName(saved.notebook || DEFAULT_NOTEBOOK),
    notebookLabel: DEFAULT_NOTEBOOK_LABEL,
    geminiApiKey: saved.geminiApiKey || '',
    geminiModel: saved.geminiModel || 'gemini-2.5-flash',
    bridgeUrl,
    cloudSyncUrl: bridgeUrl,
    bridgePin: saved.bridgePin || '',
    driveDocUrl: saved.driveDocUrl || DEFAULT_DRIVE_DOC_URL,
    batchSize: Number(saved.batchSize) || 12,
  };
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  if (partial && partial.cloudSyncUrl !== undefined && partial.bridgeUrl === undefined) {
    next.bridgeUrl = partial.cloudSyncUrl;
  } else if (partial && partial.bridgeUrl !== undefined && partial.cloudSyncUrl === undefined) {
    next.cloudSyncUrl = partial.bridgeUrl;
  }
  safeStorageSet(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export function loadLocalVocab() {
  const list = safeStorageGet(STORAGE_KEYS.VOCAB, []);
  if (!Array.isArray(list)) return [];
  return list.map((item) => normalizeVocabEntry(item)).filter(Boolean);
}

export function saveLocalVocab(list) {
  if (!Array.isArray(list)) return false;
  return safeStorageSet(STORAGE_KEYS.VOCAB, list);
}

export function loadStudyLogs() {
  const logs = safeStorageGet(STORAGE_KEYS.LOGS, []);
  return Array.isArray(logs) ? logs : [];
}

export function appendStudyLog(logEntry) {
  const logs = loadStudyLogs();
  const entry = {
    session_id: logEntry.session_id || `sess_${Date.now()}`,
    timestamp: logEntry.timestamp || new Date().toISOString(),
    ...logEntry,
  };
  logs.unshift(entry);
  safeStorageSet(STORAGE_KEYS.LOGS, logs.slice(0, 100));
  return entry;
}

export function loadLastExercises() {
  return safeStorageGet(STORAGE_KEYS.LAST_EXERCISES, null);
}

export function saveLastExercises(ex) {
  safeStorageSet(STORAGE_KEYS.LAST_EXERCISES, ex);
}

// ============================================================================
// CLOUDFLARE R2 NOTEBOOK VAULT HELPERS (v8.1 Ultra-Fast Gzip Compact Sync)
// ============================================================================

/**
 * Compresses a UTF-8 string into gzip bytes using standard Web CompressionStream API
 * (browser & Node 20+), falling back gracefully to plain UTF-8 bytes if unavailable.
 */
export async function gzipBytes(str) {
  const encoded = new TextEncoder().encode(String(str ?? ''));
  try {
    if (typeof CompressionStream === 'function') {
      const cs = new CompressionStream('gzip');
      const outPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      await writer.write(encoded);
      await writer.close();
      return { compressed: true, bytes: new Uint8Array(await outPromise) };
    }
  } catch {
    // Graceful fallback to plain JSON
  }
  return { compressed: false, bytes: encoded };
}

function isCloudSyncExplicitlyDisabled(settings) {
  if (!settings || typeof settings !== 'object') return false;
  if (settings.disableVault || settings.disableCloud) return true;
  const hasExplicitEmptyBridge =
    Object.prototype.hasOwnProperty.call(settings, 'bridgeUrl') &&
    settings.bridgeUrl === '' &&
    !settings.cloudSyncUrl &&
    !settings.workerUrl &&
    !settings.vaultUrl;
  return hasExplicitEmptyBridge;
}

function getRespHeader(resp, name) {
  if (!resp || !resp.headers) return '';
  if (typeof resp.headers.get === 'function') {
    return String(resp.headers.get(name) || '');
  }
  const direct = resp.headers[name] ?? resp.headers[name.toLowerCase()];
  return direct ? String(direct) : '';
}

export function loadVaultMeta() {
  const raw = safeStorageGet(STORAGE_KEYS.VAULT_META, null);
  if (!raw || typeof raw !== 'object') return null;
  return {
    email: String(raw.email || '').trim().toLowerCase(),
    etag: String(raw.etag || '').trim(),
    updatedAt: String(raw.updatedAt || '').trim(),
    count: Number.isFinite(Number(raw.count)) ? Number(raw.count) : 0,
  };
}

function saveVaultMeta({ email, etag, updatedAt, count } = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const meta = {
    email: cleanEmail,
    etag: String(etag || '').trim(),
    updatedAt: String(updatedAt || '').trim(),
    count: Number.isFinite(Number(count)) ? Number(count) : 0,
  };
  safeStorageSet(STORAGE_KEYS.VAULT_META, meta);
  return meta;
}

function resolveVaultSyncUrl(settings, identityMaybe = null) {
  if (isCloudSyncExplicitlyDisabled(settings)) return '';
  const identity = identityMaybe || resolveIdentityForRequest(settings);
  if (!isValidEmailAddress(identity?.email)) return '';
  if (settings?.vaultUrl && String(settings.vaultUrl).trim()) {
    return String(settings.vaultUrl).trim();
  }
  return resolveEffectiveNotebookVaultUrl(settings?.workerUrl || settings?.ttsProxyUrl || '');
}

function mergeCustomNotebooksZeroWipe(remoteNotebooks) {
  if (!Array.isArray(remoteNotebooks) || remoteNotebooks.length === 0) return loadCustomNotebooks();
  const existing = loadCustomNotebooks();
  const byId = new Map(existing.map((nb) => [nb.id, nb]));
  let changed = false;
  for (const nb of remoteNotebooks) {
    if (!nb || typeof nb !== 'object') continue;
    const id = cleanText(nb.id || '', 64);
    const name = cleanText(nb.name || '', 48);
    if (!id || !name || isDefaultNotebookName(id)) continue;
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        name,
        created_at: String(nb.created_at || nb.updated_at || new Date().toISOString()),
        updated_at: String(nb.updated_at || nb.created_at || new Date().toISOString()),
      });
      changed = true;
    }
  }
  const merged = Array.from(byId.values());
  if (changed) saveCustomNotebooks(merged);
  return merged;
}

function mergeRemoteAndLocalVocabZeroWipe(localWords, remoteWords) {
  const byKey = new Map();
  for (const w of localWords) byKey.set(w.hanzi_key, w);
  const remoteKeySet = new Set();
  let added = 0;
  let updated = 0;

  for (const raw of remoteWords) {
    const rw = normalizeVocabEntry(raw);
    if (!rw) continue;
    remoteKeySet.add(rw.hanzi_key);
    const lw = byKey.get(rw.hanzi_key);
    if (!lw) {
      byKey.set(rw.hanzi_key, rw);
      added += 1;
    } else {
      const rTs = Date.parse(rw.updated_at || '') || 0;
      const lTs = Date.parse(lw.updated_at || '') || 0;
      const nbUnion = Array.from(
        new Set([...(lw.notebooks || [lw.notebook]), ...(rw.notebooks || [rw.notebook])].filter(Boolean)),
      );
      const winner =
        rTs >= lTs
          ? { ...lw, ...rw, note: rw.note || lw.note, notebooks: nbUnion }
          : { ...rw, ...lw, note: lw.note || rw.note, notebooks: nbUnion };
      byKey.set(rw.hanzi_key, winner);
      updated += 1;
    }
  }

  let localOnlyCount = 0;
  for (const lw of localWords) {
    if (!remoteKeySet.has(lw.hanzi_key)) localOnlyCount += 1;
  }

  const merged = Array.from(byKey.values());
  return { merged, added, updated, localOnlyCount };
}

/**
 * Uploads the full compact gzipped notebook snapshot to Cloudflare R2 Vault (`PUT /api/notebook/vault`).
 */
export async function pushSnapshotToCloudflareVault(words, settings = {}, opts = {}) {
  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  if (!vaultUrl) {
    return { ok: false, skipped: true, reason: 'NO_VAULT_OR_EMAIL' };
  }
  const list = Array.isArray(words) ? words : [];
  const allowEmpty = Boolean(opts.allowEmpty);
  if (list.length === 0 && !allowEmpty) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }
  if (isNavigatorOffline()) {
    return { ok: false, offline: true, queued: true, message: 'Đang chờ kết nối mạng để đồng bộ đám mây.' };
  }

  const customNotebooks = loadCustomNotebooks();
  const encoded = encodeCompactNotebookVault(list, customNotebooks);
  if (encoded.count === 0 && !allowEmpty) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }

  const payload = {
    ok: true,
    v: 1,
    format: 'compact-v1',
    email: identity.email,
    count: encoded.count,
    updated_at: new Date().toISOString(),
    source: String(opts.source || 'pwa_vault'),
    customNotebooks: encoded.customNotebooks,
    rows: encoded.rows,
    ...(allowEmpty ? { allowEmpty: true } : {}),
  };

  const jsonStr = JSON.stringify(payload);
  const { compressed, bytes } = await gzipBytes(jsonStr);
  const targetUrl = new URL(vaultUrl);
  targetUrl.searchParams.set('email', identity.email);
  if (allowEmpty) targetUrl.searchParams.set('allowEmpty', '1');

  const headers = {
    'X-Vault-Email': identity.email,
    'X-Word-Count': String(encoded.count),
    ...(identity.syncKey ? { 'X-Sync-Key': identity.syncKey } : {}),
  };

  let resp;
  if (compressed) {
    headers['Content-Type'] = 'application/gzip';
    resp = await fetch(targetUrl.toString(), {
      method: 'PUT',
      headers,
      body: bytes,
    });
  } else {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    resp = await fetch(targetUrl.toString(), {
      method: 'PUT',
      headers,
      body: jsonStr,
    });
  }

  if (!resp.ok) {
    let errBody = null;
    try { errBody = await resp.json(); } catch { /* ignore */ }
    if (errBody && errBody.error) {
      return { ok: false, status: resp.status, ...errBody };
    }
    throw new Error(`VAULT_HTTP_${resp.status}`);
  }

  const res = await resp.json();
  const hdrEtag = getRespHeader(resp, 'ETag');
  const hdrUpdatedAt = getRespHeader(resp, 'X-Vault-Updated-At');
  const hdrWordCount = Number.parseInt(getRespHeader(resp, 'X-Vault-Word-Count'), 10);
  saveVaultMeta({
    email: identity.email,
    etag: String(hdrEtag || res?.etag || '').trim(),
    updatedAt: String(hdrUpdatedAt || res?.updated_at || payload.updated_at || '').trim(),
    count: Number.isFinite(hdrWordCount)
      ? hdrWordCount
      : (Number.isFinite(Number(res?.count)) ? Number(res.count) : encoded.count),
  });
  return {
    message: 'Đã đồng bộ đám mây',
    backend: 'cloudflare_r2_vault',
    ...res,
  };
}

/**
 * Pulls user's compressed notebook vault from Cloudflare R2 (`GET /api/notebook/vault?email=...`).
 * Supports smart Delta sync via `ETag` (`If-None-Match`) + HTTP 304 short-circuit.
 */
export async function pullFromCloudflareVault(settings = {}, opts = {}) {
  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  if (!vaultUrl) {
    return { ok: false, skipped: true, reason: 'NO_VAULT_OR_EMAIL' };
  }

  const localWords = loadLocalVocab();
  const savedMeta = loadVaultMeta();
  const targetUrl = new URL(vaultUrl);
  targetUrl.searchParams.set('email', identity.email);

  const reqHeaders = {
    ...(identity.syncKey ? { 'X-Sync-Key': identity.syncKey } : {}),
  };
  if (
    !opts?.force &&
    localWords.length > 0 &&
    savedMeta &&
    savedMeta.email === identity.email &&
    savedMeta.etag
  ) {
    reqHeaders['If-None-Match'] = savedMeta.etag;
  }

  const resp = await fetch(targetUrl.toString(), {
    method: 'GET',
    headers: reqHeaders,
  });

  if (resp.status === 304) {
    return {
      ok: true,
      unchanged: true,
      backend: 'cloudflare_r2_vault',
      message: 'Sổ tay đã đồng bộ mới nhất',
      user_tab: identity.sheetTabName,
      merged: localWords,
      count: localWords.length,
      stats: {
        added: 0,
        updated: 0,
        unchanged: localWords.length,
        total_active: localWords.filter((w) => w.status !== 'archived').length,
      },
      drive_doc_url: settings?.driveDocUrl,
    };
  }
  if (resp.status === 404) {
    return { ok: false, notFound: true, status: 404 };
  }
  if (!resp.ok) {
    throw new Error(`VAULT_HTTP_${resp.status}`);
  }

  const data = await resp.json();
  const decoded = decodeCompactNotebookVault(data);
  const remoteWords = decoded.words;
  mergeCustomNotebooksZeroWipe(decoded.customNotebooks);

  const hdrEtag = getRespHeader(resp, 'ETag');
  const hdrUpdatedAt = getRespHeader(resp, 'X-Vault-Updated-At');
  const hdrWordCount = Number.parseInt(getRespHeader(resp, 'X-Vault-Word-Count'), 10);
  saveVaultMeta({
    email: identity.email,
    etag: String(hdrEtag || data?.etag || '').trim(),
    updatedAt: String(hdrUpdatedAt || data?.updated_at || data?.updatedAt || '').trim(),
    count: Number.isFinite(hdrWordCount)
      ? hdrWordCount
      : (Number.isFinite(Number(data?.count)) ? Number(data.count) : remoteWords.length),
  });

  if (remoteWords.length === 0) {
    if (localWords.length > 0) {
      pushSnapshotToCloudflareVault(localWords, settings, { source: 'vault_backfill_local' }).catch(() => {});
    }
    return {
      ok: true,
      backend: 'cloudflare_r2_vault',
      message: 'Đã đồng bộ đám mây',
      user_tab: identity.sheetTabName,
      merged: localWords,
      count: localWords.length,
      stats: { added: 0, updated: 0, unchanged: localWords.length, total_active: localWords.length },
      drive_doc_url: settings?.driveDocUrl,
    };
  }

  const { merged, added, updated, localOnlyCount } = mergeRemoteAndLocalVocabZeroWipe(localWords, remoteWords);
  saveLocalVocab(merged);
  registerDiscoveredCustomNotebooksFromWords(merged);

  // If local had extra words not yet in Cloudflare Vault, push merged snapshot back (Zero-Wipe!)
  if (localOnlyCount > 0 && merged.length > 0) {
    pushSnapshotToCloudflareVault(merged, settings, { source: 'vault_merge_pushback' }).catch(() => {});
  }

  return {
    ok: true,
    backend: 'cloudflare_r2_vault',
    message: 'Đã đồng bộ đám mây',
    user_tab: identity.sheetTabName,
    merged,
    count: merged.length,
    stats: { added, updated, total_active: merged.filter((w) => w.status !== 'archived').length },
    drive_doc_url: settings?.driveDocUrl,
  };
}

// ============================================================================
// CLOUD SYNC OPERATIONS (v8.1 Cloudflare R2 Vault Primary + Apps Script Fallback)
// ============================================================================

/**
 * 2-Way Cloud Sync Health Check (`ping`)
 */
export async function pingCloudBridge(settings) {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) {
    return { ok: false, error: 'Chưa cấu hình máy chủ đồng bộ đám mây.' };
  }
  const identity = resolveIdentityForRequest(settings);
  const url = new URL(cloudUrl);
  url.searchParams.set('action', 'ping');
  url.searchParams.set('user_id', identity.userId);
  url.searchParams.set('sheet_tab', identity.sheetTabName);
  url.searchParams.set('mode', CLOUD_SYNC_MODE_V7);
  if (identity.email) url.searchParams.set('email', identity.email);
  if (identity.syncKey) url.searchParams.set('sync_key', identity.syncKey);
  if (identity.recoveryCode6) url.searchParams.set('recovery_code', identity.recoveryCode6);
  if (settings?.bridgePin) url.searchParams.set('pin', settings.bridgePin);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Pull full vocabulary from cloud & merge locally (Zero-Wipe + Multi-Notebook union!).
 * Primary: Cloudflare R2 Vault (sub-second gzipped snapshot) when email is set.
 * Fallback: Apps Script `bridgeUrl` if vault is empty/404 or email is absent.
 */
export async function pullFromCloud(settings, opts = {}) {
  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  const cloudUrl = resolveCloudSyncUrl(settings);

  // 1. Primary ultra-fast backend: Cloudflare R2 Compressed Vault
  if (vaultUrl) {
    try {
      const vaultRes = await pullFromCloudflareVault(settings, opts);
      if (vaultRes && vaultRes.ok) {
        return vaultRes;
      }
      // If vault is 404 (brand-new user) and no Apps Script fallback, still push local if any
      if (vaultRes?.notFound && !cloudUrl) {
        const localWords = loadLocalVocab();
        if (localWords.length > 0) {
          pushSnapshotToCloudflareVault(localWords, settings, { source: 'vault_init_push' }).catch(() => {});
        }
        return {
          ok: true,
          backend: 'cloudflare_r2_vault',
          message: 'Đã đồng bộ đám mây',
          user_tab: identity.sheetTabName,
          merged: localWords,
          count: localWords.length,
          stats: { added: 0, updated: 0, unchanged: localWords.length, total_active: localWords.length },
          drive_doc_url: settings?.driveDocUrl,
        };
      }
    } catch {
      // Fall through cleanly to Apps Script fallback if configured
      if (!cloudUrl) {
        return { ok: false, error: 'VAULT_PULL_FAILED' };
      }
    }
  }

  // 2. Fallback backend: Apps Script bridgeUrl
  if (!cloudUrl) {
    return { ok: false, error: 'Chưa cấu hình máy chủ đồng bộ đám mây.' };
  }
  const url = new URL(cloudUrl);
  url.searchParams.set('action', 'pull');
  url.searchParams.set('user_id', identity.userId);
  url.searchParams.set('sheet_tab', identity.sheetTabName);
  url.searchParams.set('mode', CLOUD_SYNC_MODE_V7);
  if (identity.email) url.searchParams.set('email', identity.email);
  if (identity.syncKey) url.searchParams.set('sync_key', identity.syncKey);
  if (identity.recoveryCode6) url.searchParams.set('recovery_code', identity.recoveryCode6);
  if (settings?.bridgePin) url.searchParams.set('pin', settings.bridgePin);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  if (!data.ok) return data;

  const remoteWords = Array.isArray(data.words) ? data.words : [];
  const localWords = loadLocalVocab();
  if (remoteWords.length === 0) {
    return {
      ok: true,
      message: 'Đã đồng bộ đám mây',
      user_tab: data.user_tab || identity.sheetTabName,
      merged: localWords,
      count: localWords.length,
      stats: { added: 0, updated: 0, unchanged: localWords.length, total_active: localWords.length },
      drive_doc_url: data.drive_doc_url || settings?.driveDocUrl,
    };
  }

  const { merged, added, updated } = mergeRemoteAndLocalVocabZeroWipe(localWords, remoteWords);
  saveLocalVocab(merged);
  registerDiscoveredCustomNotebooksFromWords(merged);

  // Backfill Cloudflare R2 Vault so subsequent loads are instant
  if (vaultUrl && merged.length > 0) {
    pushSnapshotToCloudflareVault(merged, settings, { source: 'apps_script_to_vault_migration' }).catch(() => {});
  }

  return {
    ok: true,
    message: 'Đã đồng bộ đám mây',
    user_tab: data.user_tab || identity.sheetTabName,
    merged,
    count: merged.length,
    stats: { added, updated, total_active: merged.filter((w) => w.status !== 'archived').length },
    drive_doc_url: data.drive_doc_url || settings?.driveDocUrl,
  };
}

export const pullCloudVocab = pullFromCloud;

async function postWordsToAppsScriptBridge(words, settings, identity, source) {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) return null;
  const resp = await fetch(cloudUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'upsert',
      mode: CLOUD_SYNC_MODE_V7,
      pin: settings?.bridgePin || '',
      notebook: normalizeNotebookName(settings?.notebook || DEFAULT_NOTEBOOK),
      source,
      user_id: identity.userId,
      account_name: identity.accountName,
      sheet_tab: identity.sheetTabName,
      personal_tab: identity.personalTabName || '',
      email: identity.email || '',
      sync_key: identity.syncKey || '',
      recovery_code: identity.recoveryCode6 || '',
      words,
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const res = await resp.json();
  if (res && res.ok) {
    return { message: 'Đã đồng bộ đám mây', ...res };
  }
  return res;
}

/**
 * Push new/updated words to cloud (Primary: Cloudflare R2 Vault gzipped snapshot when email is confirmed;
 * non-blocking Apps Script fallback if configured; offline pending queue on failure).
 */
export async function pushWordsToCloud(words, settings, source = 'pwa_mobile', opts = {}) {
  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  const cloudUrl = resolveCloudSyncUrl(settings);

  if (!Array.isArray(words) || words.length === 0) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }
  if (!cloudUrl && !vaultUrl) {
    return { ok: false, skipped: true, error: 'Chế độ lưu cục bộ trên máy.' };
  }
  if (isNavigatorOffline()) {
    if (!opts.skipEnqueueOnFailure) enqueuePendingUpsert(words);
    return {
      ok: false,
      offline: true,
      queued: true,
      message: 'Đang chờ kết nối mạng để đồng bộ đám mây.',
    };
  }

  initOfflineSyncAutoFlush();

  // 1. Primary Cloudflare R2 Vault full compact snapshot sync (when email is confirmed)
  if (vaultUrl) {
    const localSnapshot = loadLocalVocab();
    const { merged } = mergeRemoteAndLocalVocabZeroWipe(localSnapshot, words);
    if (merged.length > 0) {
      try {
        const vaultRes = await pushSnapshotToCloudflareVault(merged, settings, { source });
        if (vaultRes && vaultRes.ok) {
          // Keep Apps Script fallback non-blocking for small batches if configured
          if (cloudUrl && words.length <= PENDING_SYNC_CHUNK_SIZE) {
            postWordsToAppsScriptBridge(words, settings, identity, source).catch(() => {});
          }
          return vaultRes;
        }
      } catch (vaultErr) {
        if (!cloudUrl) {
          if (!opts.skipEnqueueOnFailure) enqueuePendingUpsert(words);
          throw vaultErr;
        }
        // Fall through to Apps Script bridge if vault failed
      }
    }
  }

  // 2. Apps Script bridge fallback (or primary when user has no confirmed email)
  try {
    return await postWordsToAppsScriptBridge(words, settings, identity, source);
  } catch (err) {
    if (!opts.skipEnqueueOnFailure) enqueuePendingUpsert(words);
    throw err;
  }
}

/**
 * Full/partial sync helper (`syncToCloud`):
 * - With confirmed email + Cloudflare R2 Vault: single-shot gzipped PUT (~400 KB for 8,529 words, < 1s!).
 * - Without email / legacy bridge: safely batches 80 words/request to Apps Script.
 */
export async function syncToCloud(wordsOrSettings, settingsMaybe = null, source = 'cloud_sync_v7') {
  const words = Array.isArray(wordsOrSettings) ? wordsOrSettings : loadLocalVocab();
  const settings = Array.isArray(wordsOrSettings) ? (settingsMaybe || loadSettings()) : (wordsOrSettings || loadSettings());

  if (!Array.isArray(words) || words.length === 0) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }

  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  const cloudUrl = resolveCloudSyncUrl(settings);

  if (vaultUrl && !isNavigatorOffline()) {
    try {
      const vaultRes = await pushSnapshotToCloudflareVault(words, settings, { source });
      if (vaultRes && vaultRes.ok) {
        if (cloudUrl && words.length <= PENDING_SYNC_CHUNK_SIZE) {
          postWordsToAppsScriptBridge(words, settings, identity, source).catch(() => {});
        }
        return {
          ...vaultRes,
          ok: true,
          synced_count: words.length,
          message: 'Đã đồng bộ đám mây',
        };
      }
    } catch {
      if (!cloudUrl) {
        enqueuePendingUpsert(words);
        return { ok: false, queued: true, error: 'VAULT_SYNC_FAILED' };
      }
    }
  }

  let totalAdded = 0;
  let totalUpdated = 0;
  let lastRes = null;

  for (let i = 0; i < words.length; i += PENDING_SYNC_CHUNK_SIZE) {
    const chunk = words.slice(i, i + PENDING_SYNC_CHUNK_SIZE);
    const res = await pushWordsToCloud(chunk, settings, source);
    if (!res || !res.ok) return res;
    totalAdded += Number(res.added || 0);
    totalUpdated += Number(res.updated || 0);
    lastRes = res;
  }

  return {
    ...(lastRes || {}),
    ok: true,
    added: totalAdded,
    updated: totalUpdated,
    synced_count: words.length,
    message: 'Đã đồng bộ đám mây',
  };
}

/**
 * Sends a single word deletion to cloud (`deleteFromCloud`).
 * Updates Cloudflare R2 Vault snapshot when email is confirmed & fires non-blocking Apps Script delete.
 */
export async function deleteFromCloud(word, settings = {}, opts = {}) {
  const key = normalizeHanziKey(word);
  if (!key) return { ok: false, error: 'INVALID_HANZI' };

  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl && !vaultUrl) return { ok: false, skipped: true };

  if (isNavigatorOffline()) {
    if (!opts.skipEnqueueOnFailure) enqueuePendingDelete(key, opts);
    return {
      ok: false,
      offline: true,
      queued: true,
      message: 'Đang chờ kết nối mạng để đồng bộ đám mây.',
    };
  }

  initOfflineSyncAutoFlush();

  const postDeleteBridge = async () => {
    if (!cloudUrl) return null;
    const resp = await fetch(cloudUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'delete',
        mode: CLOUD_SYNC_MODE_V7,
        pin: settings?.bridgePin || '',
        word: key,
        hanzi_key: key,
        user_id: identity.userId,
        sheet_tab: identity.sheetTabName,
        personal_tab: identity.personalTabName || '',
        email: identity.email || '',
        sync_key: identity.syncKey || '',
        recovery_code: identity.recoveryCode6 || '',
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const res = await resp.json();
    return res && res.ok ? { message: 'Đã đồng bộ đám mây', ...res } : res;
  };

  if (vaultUrl) {
    const remaining = loadLocalVocab().filter((w) => w.hanzi_key !== key && w.hanzi !== key);
    try {
      const vaultRes = await pushSnapshotToCloudflareVault(remaining, settings, {
        source: 'delete_word',
        allowEmpty: remaining.length === 0,
      });
      if (vaultRes && vaultRes.ok) {
        if (cloudUrl) postDeleteBridge().catch(() => {});
        return { ...vaultRes, deleted: true };
      }
    } catch (vaultErr) {
      if (!cloudUrl) {
        if (!opts.skipEnqueueOnFailure) enqueuePendingDelete(key, opts);
        throw vaultErr;
      }
    }
  }

  try {
    return await postDeleteBridge();
  } catch (err) {
    if (!opts.skipEnqueueOnFailure) enqueuePendingDelete(key, opts);
    throw err;
  }
}

/**
 * Push SRS review updates + study log to cloud
 */
export async function pushReviewsToCloud(updatedWords, studyLog, settings) {
  const identity = resolveIdentityForRequest(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl && !vaultUrl) return { ok: false, skipped: true };

  if (vaultUrl && !isNavigatorOffline()) {
    const localWords = loadLocalVocab();
    if (localWords.length > 0) {
      try {
        const vaultRes = await pushSnapshotToCloudflareVault(localWords, settings, { source: 'srs_review_batch' });
        if (vaultRes && vaultRes.ok) {
          if (cloudUrl) {
            fetch(cloudUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                action: 'review_batch',
                mode: CLOUD_SYNC_MODE_V7,
                pin: settings?.bridgePin || '',
                user_id: identity.userId,
                sheet_tab: identity.sheetTabName,
                personal_tab: identity.personalTabName || '',
                email: identity.email || '',
                sync_key: identity.syncKey || '',
                recovery_code: identity.recoveryCode6 || '',
                updates: updatedWords,
                study_log: studyLog || null,
              }),
            }).catch(() => {});
          }
          return vaultRes;
        }
      } catch {
        if (!cloudUrl) return { ok: false, error: 'VAULT_REVIEW_SYNC_FAILED' };
      }
    }
  }

  if (!cloudUrl) return { ok: false, skipped: true };
  const resp = await fetch(cloudUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'review_batch',
      mode: CLOUD_SYNC_MODE_V7,
      pin: settings?.bridgePin || '',
      user_id: identity.userId,
      sheet_tab: identity.sheetTabName,
      personal_tab: identity.personalTabName || '',
      email: identity.email || '',
      sync_key: identity.syncKey || '',
      recovery_code: identity.recoveryCode6 || '',
      updates: updatedWords,
      study_log: studyLog || null,
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Local Zero-Wipe merge + instant per-user cloud upsert (preserves personal `note` & multi-notebook tags)
 */
export async function upsertWordsEverywhere(incomingWords, settings = {}, source = 'pwa_quick_add') {
  const existing = loadLocalVocab();
  const normalizedIncoming = (Array.isArray(incomingWords) ? incomingWords : [incomingWords])
    .filter(Boolean);
  const mergedRes = mergeVocabLists(existing, normalizedIncoming, {
    notebook: normalizeNotebookName(settings?.notebook || DEFAULT_NOTEBOOK),
    source,
    allowEmptyNoteUpdate: Boolean(settings?.allowEmptyNoteUpdate),
  });
  if (!mergedRes.ok) return { local: mergedRes, cloud: null };

  saveLocalVocab(mergedRes.merged);
  const identity = resolveIdentityForRequest(settings);
  if (typeof settings?.onLocalDone === 'function') {
    try { settings.onLocalDone(mergedRes.merged, identity); } catch (_) { /* ignore */ }
  }

  // Build normalized payload preserving each word's latest `note`, `notebooks` & metadata
  const byKey = new Map(mergedRes.merged.map((w) => [w.hanzi_key, w]));
  const cloudWords = [];
  const seenKeys = new Set();
  for (const raw of normalizedIncoming) {
    const k = normalizeHanziKey(raw?.hanzi_key ?? raw?.hanzi ?? raw?.word ?? raw?.w ?? '');
    if (!k || seenKeys.has(k)) continue;
    seenKeys.add(k);
    const entry = byKey.get(k);
    if (entry) cloudWords.push(entry);
  }

  const cloudUrl = resolveCloudSyncUrl(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  let cloud = null;
  if ((cloudUrl || vaultUrl) && cloudWords.length > 0) {
    try {
      cloud = await pushWordsToCloud(cloudWords, settings, source);
    } catch (err) {
      cloud = { ok: false, queued: true, error: err?.message || String(err) };
    }
  }
  return {
    local: mergedRes,
    cloud,
    identity,
  };
}

/**
 * Updates personal `note` for an existing saved word locally & syncs to cloud.
 */
export async function updateWordNoteEverywhere(hanzi, note, settings = {}) {
  const key = normalizeHanziKey(hanzi);
  if (!key) {
    return { ok: false, error: 'INVALID_HANZI', entry: null, cloud: null };
  }
  const cleanedNote = cleanText(note ?? '', 1000);
  const nowIso = new Date().toISOString();
  const list = loadLocalVocab();
  const idx = list.findIndex((w) => w.hanzi_key === key || w.hanzi === key);
  if (idx === -1) {
    return { ok: false, error: 'WORD_NOT_FOUND', entry: null, cloud: null };
  }

  const updatedEntry = {
    ...list[idx],
    note: cleanedNote,
    updated_at: nowIso,
  };
  list[idx] = updatedEntry;
  saveLocalVocab(list);

  const identity = resolveIdentityForRequest(settings);
  if (typeof settings?.onLocalDone === 'function') {
    try { settings.onLocalDone(list, updatedEntry, identity); } catch (_) { /* ignore */ }
  }
  const cloudUrl = resolveCloudSyncUrl(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  let cloud = null;
  if (cloudUrl || vaultUrl) {
    try {
      cloud = await pushWordsToCloud([updatedEntry], settings, 'note_update');
    } catch (err) {
      cloud = { ok: false, queued: true, error: err?.message || String(err) };
    }
  }

  return {
    ok: true,
    entry: updatedEntry,
    identity,
    cloud,
  };
}

/**
 * Removes (unsaves) a word from local notebook immediately & syncs to cloud.
 * Multi-notebook safe: if `{ notebookId }` points to a custom notebook and the word also
 * belongs to other notebooks (e.g. `my_notebook`), removes ONLY that notebook tag without
 * deleting the word globally!
 */
export async function removeWordEverywhere(hanzi, settings = {}) {
  const key = normalizeHanziKey(hanzi);
  if (!key) {
    return { ok: false, removed: false, error: 'INVALID_HANZI', cloud: null };
  }

  const rawNbId = settings?.notebookId ? normalizeCustomNotebookIdRaw(settings.notebookId) : '';
  const isCustomNotebookTarget = Boolean(rawNbId && !isDefaultNotebookName(rawNbId));

  const existing = loadLocalVocab();
  const targetIdx = existing.findIndex((w) => w.hanzi_key === key || w.hanzi === key);

  // If deleting from a custom notebook and word exists in multiple notebooks -> untag ONLY!
  if (isCustomNotebookTarget && targetIdx !== -1) {
    const targetWord = existing[targetIdx];
    const currentNotebooks = Array.isArray(targetWord.notebooks) && targetWord.notebooks.length > 0
      ? targetWord.notebooks.slice()
      : [targetWord.notebook || DEFAULT_NOTEBOOK];
    const nextNotebooks = currentNotebooks.filter((nb) => nb !== rawNbId);

    if (nextNotebooks.length > 0 && nextNotebooks.length < currentNotebooks.length) {
      const nowIso = new Date().toISOString();
      const updatedEntry = {
        ...targetWord,
        notebook: nextNotebooks[0],
        notebooks: nextNotebooks,
        updated_at: nowIso,
      };
      const nextList = existing.slice();
      nextList[targetIdx] = updatedEntry;
      saveLocalVocab(nextList);

      const identity = resolveIdentityForRequest(settings);
      if (typeof settings?.onLocalDone === 'function') {
        try { settings.onLocalDone(nextList, true, identity); } catch (_) { /* ignore */ }
      }

      const cloudUrl = resolveCloudSyncUrl(settings);
      const vaultUrl = resolveVaultSyncUrl(settings, identity);
      let cloud = null;
      if (cloudUrl || vaultUrl) {
        try {
          cloud = await pushWordsToCloud([updatedEntry], settings, 'notebook_untag');
        } catch (err) {
          cloud = { ok: false, queued: true, error: err?.message || String(err) };
        }
      }

      return {
        ok: true,
        word: key,
        removed: true,
        removedFromNotebookOnly: rawNbId,
        entry: updatedEntry,
        remaining_count: nextList.length,
        identity,
        local: {
          removed: true,
          total_active: nextList.filter((w) => w.status !== 'archived').length,
        },
        cloud,
      };
    }
  }

  // Otherwise delete word globally & send `{ action: 'delete' }` to cloud
  const remaining = existing.filter((w) => w.hanzi_key !== key && w.hanzi !== key);
  const removed = remaining.length !== existing.length;
  if (removed) {
    saveLocalVocab(remaining);
  }

  const identity = resolveIdentityForRequest(settings);
  if (typeof settings?.onLocalDone === 'function') {
    try { settings.onLocalDone(remaining, removed, identity); } catch (_) { /* ignore */ }
  }
  const cloudUrl = resolveCloudSyncUrl(settings);
  const vaultUrl = resolveVaultSyncUrl(settings, identity);
  let cloud = null;
  if (cloudUrl || vaultUrl) {
    try {
      cloud = await deleteFromCloud(key, settings);
    } catch (err) {
      cloud = { ok: false, queued: true, error: err?.message || String(err) };
    }
  }

  return {
    ok: true,
    word: key,
    removed,
    remaining_count: remaining.length,
    identity,
    local: {
      removed,
      total_active: remaining.filter((w) => w.status !== 'archived').length,
    },
    cloud,
  };
}
