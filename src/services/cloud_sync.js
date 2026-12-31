/**
 * Tier-1 Local + Multi-User Cloud Persistence Service (Zero-Wipe Data Continuity)
 * Stores local vocab & user config safely in localStorage (preserving legacy
 * `alibaba_hanzii_vocab_v1` key for 100% Zero-Wipe migration), and syncs 2-way with
 * Google Apps Script Cloud Bridge (per-user dedicated Sheet tab `User_<safe_id>`).
 */

import {
  DEFAULT_NOTEBOOK,
  DEFAULT_NOTEBOOK_LABEL,
  cleanText,
  mergeVocabLists,
  normalizeHanziKey,
  normalizeNotebookName,
  normalizeVocabEntry,
} from '../core/vocab_schema.js';

const STORAGE_KEYS = {
  VOCAB: 'alibaba_hanzii_vocab_v1',
  SETTINGS: 'alibaba_hanzii_settings_v1',
  LOGS: 'alibaba_hanzii_study_logs_v1',
  LAST_EXERCISES: 'alibaba_hanzii_last_ex_v1',
  USER_IDENTITY: 'hancidian_user_identity_v5',
};

export const USER_IDENTITY_STORAGE_KEY = STORAGE_KEYS.USER_IDENTITY;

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

// In-memory storage fallback for Node.js environments without localStorage
const _memoryStorage = new Map();

function hasBrowserLocalStorage() {
  try {
    return typeof globalThis !== 'undefined' && typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage !== null;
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
}

function stripVietnameseAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function generateRandomUserId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(6);
      globalThis.crypto.getRandomValues(buf);
      for (let i = 0; i < 6; i += 1) {
        code += chars[buf[i] % chars.length];
      }
      return `HC-${code}`;
    }
  } catch {
    // fallback to Math.random
  }
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `HC-${code}`;
}

/**
 * Builds a Google Sheet safe tab name `User_<safe_id>` (<= 31 chars, no forbidden Sheet chars).
 * Example:
 *  - accountName "Nguyễn Kim Hướng" -> "User_nguyenkimhuong"
 *  - accountName "alice@gmail.com"  -> "User_alice"
 *  - userId "HC-A1B2C3" (no name)   -> "User_HC_A1B2C3"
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
 * Gets or creates persistent per-user identity stored under `hancidian_user_identity_v5`.
 * Returns `{ userId, accountName, sheetTabName }`.
 */
export function getOrCreateUserIdentity() {
  const saved = safeStorageGet(STORAGE_KEYS.USER_IDENTITY, null);
  if (saved && typeof saved === 'object' && typeof saved.userId === 'string' && saved.userId.trim()) {
    const userId = saved.userId.trim();
    const accountName = String(saved.accountName || '').trim();
    const sheetTabName = saved.sheetTabName && /^User_[A-Za-z0-9_-]{1,26}$/.test(saved.sheetTabName)
      ? saved.sheetTabName
      : buildUserSheetTabName(userId, accountName);
    const identity = { userId, accountName, sheetTabName };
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

/**
 * Updates persistent per-user identity (`accountName` and/or `userId`) and recomputes `sheetTabName`.
 */
export function saveUserIdentity({ accountName, userId } = {}) {
  const current = getOrCreateUserIdentity();
  const nextUserId = typeof userId === 'string' && userId.trim()
    ? cleanText(userId, 48)
    : current.userId;
  const nextAccountName = accountName !== undefined
    ? cleanText(accountName, 80)
    : current.accountName;
  const nextSheetTabName = buildUserSheetTabName(nextUserId, nextAccountName);
  const identity = {
    userId: nextUserId,
    accountName: nextAccountName,
    sheetTabName: nextSheetTabName,
  };
  safeStorageSet(STORAGE_KEYS.USER_IDENTITY, identity);
  return identity;
}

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
  const sheetTabName = (settings?.sheetTabName && String(settings.sheetTabName).trim())
    || (userId === identity.userId && accountName === identity.accountName
      ? identity.sheetTabName
      : buildUserSheetTabName(userId, accountName));
  return { userId, accountName, sheetTabName };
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

/**
 * 2-Way Cloud Bridge Health Check (`ping` with per-user sheet tab awareness)
 */
export async function pingCloudBridge(settings) {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) {
    return { ok: false, error: 'Chưa nhập đường dẫn Google Apps Script Web App.' };
  }
  const identity = resolveIdentityForRequest(settings);
  const url = new URL(cloudUrl);
  url.searchParams.set('action', 'ping');
  url.searchParams.set('user_id', identity.userId);
  url.searchParams.set('sheet_tab', identity.sheetTabName);
  if (settings?.bridgePin) url.searchParams.set('pin', settings.bridgePin);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Pull full vocabulary from Google Sheet Cloud Bridge (user's dedicated tab) & merge locally (Zero-Wipe!)
 */
export async function pullFromCloud(settings) {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) {
    return { ok: false, error: 'Chưa cấu hình Cloud Bridge URL.' };
  }
  const identity = resolveIdentityForRequest(settings);
  const url = new URL(cloudUrl);
  url.searchParams.set('action', 'pull');
  url.searchParams.set('user_id', identity.userId);
  url.searchParams.set('sheet_tab', identity.sheetTabName);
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
      user_tab: data.user_tab || identity.sheetTabName,
      merged: localWords,
      stats: { added: 0, updated: 0, unchanged: localWords.length, total_active: localWords.length },
      drive_doc_url: data.drive_doc_url || settings?.driveDocUrl,
    };
  }

  // Merge remote into local while keeping whichever has newer review timestamp and preserving notes
  const byKey = new Map();
  for (const w of localWords) byKey.set(w.hanzi_key, w);
  let added = 0;
  let updated = 0;

  for (const raw of remoteWords) {
    const rw = normalizeVocabEntry(raw);
    if (!rw) continue;
    const lw = byKey.get(rw.hanzi_key);
    if (!lw) {
      byKey.set(rw.hanzi_key, rw);
      added += 1;
    } else {
      const rTs = Date.parse(rw.updated_at || '') || 0;
      const lTs = Date.parse(lw.updated_at || '') || 0;
      const winner = rTs >= lTs
        ? { ...lw, ...rw, note: rw.note || lw.note }
        : { ...rw, ...lw, note: lw.note || rw.note };
      byKey.set(rw.hanzi_key, winner);
      updated += 1;
    }
  }

  const merged = Array.from(byKey.values());
  saveLocalVocab(merged);
  return {
    ok: true,
    user_tab: data.user_tab || identity.sheetTabName,
    merged,
    stats: { added, updated, total_active: merged.filter((w) => w.status !== 'archived').length },
    drive_doc_url: data.drive_doc_url || settings?.driveDocUrl,
  };
}

export const pullCloudVocab = pullFromCloud;

/**
 * Push new/updated words to user's dedicated Google Sheet tab via Cloud Bridge
 */
export async function pushWordsToCloud(words, settings, source = 'pwa_mobile') {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) {
    return { ok: false, skipped: true, error: 'Chế độ lưu cục bộ (chưa gắn Cloud Bridge URL).' };
  }
  if (!Array.isArray(words) || words.length === 0) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }
  const identity = resolveIdentityForRequest(settings);
  const resp = await fetch(cloudUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'upsert',
      pin: settings?.bridgePin || '',
      notebook: normalizeNotebookName(settings?.notebook || DEFAULT_NOTEBOOK),
      source,
      user_id: identity.userId,
      account_name: identity.accountName,
      sheet_tab: identity.sheetTabName,
      words,
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Push SRS review updates + study log to Cloud Bridge
 */
export async function pushReviewsToCloud(updatedWords, studyLog, settings) {
  const cloudUrl = resolveCloudSyncUrl(settings);
  if (!cloudUrl) return { ok: false, skipped: true };
  const identity = resolveIdentityForRequest(settings);
  const resp = await fetch(cloudUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'review_batch',
      pin: settings?.bridgePin || '',
      user_id: identity.userId,
      sheet_tab: identity.sheetTabName,
      updates: updatedWords,
      study_log: studyLog || null,
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Local Zero-Wipe merge + instant per-user cloud upsert (preserves personal `note`)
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

  // Build normalized payload preserving each word's latest `note` & metadata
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
  let cloud = null;
  if (cloudUrl && cloudWords.length > 0) {
    try {
      cloud = await pushWordsToCloud(cloudWords, settings, source);
    } catch (err) {
      cloud = { ok: false, error: err?.message || String(err) };
    }
  }
  return {
    local: mergedRes,
    cloud,
    identity,
  };
}

/**
 * Updates personal `note` for an existing saved word locally & syncs to user's Google Sheet tab.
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
  let cloud = null;
  if (cloudUrl) {
    try {
      cloud = await pushWordsToCloud([updatedEntry], settings, 'note_update');
    } catch (err) {
      cloud = { ok: false, error: err?.message || String(err) };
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
 * Removes (unsaves) a word from local notebook immediately & sends `{ action: 'delete' }` to user's Sheet tab.
 */
export async function removeWordEverywhere(hanzi, settings = {}) {
  const key = normalizeHanziKey(hanzi);
  if (!key) {
    return { ok: false, removed: false, error: 'INVALID_HANZI', cloud: null };
  }

  const existing = loadLocalVocab();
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
  let cloud = null;
  if (cloudUrl) {
    try {
      const resp = await fetch(cloudUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'delete',
          pin: settings?.bridgePin || '',
          word: key,
          hanzi_key: key,
          user_id: identity.userId,
          sheet_tab: identity.sheetTabName,
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      cloud = await resp.json();
    } catch (err) {
      cloud = { ok: false, error: err?.message || String(err) };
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
