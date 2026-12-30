/**
 * Tier-1 Local + Cloud Persistence Service (Zero-Wipe Data Continuity)
 * Stores local vocab & user config safely in localStorage, and syncs 2-way with
 * Google Apps Script Cloud Bridge (Google Sheet + Live Google Doc for Gemini Gem).
 */

import {
  DEFAULT_NOTEBOOK,
  mergeVocabLists,
  normalizeVocabEntry,
} from '../core/vocab_schema.js';

const STORAGE_KEYS = {
  VOCAB: 'alibaba_hanzii_vocab_v1',
  SETTINGS: 'alibaba_hanzii_settings_v1',
  LOGS: 'alibaba_hanzii_study_logs_v1',
  LAST_EXERCISES: 'alibaba_hanzii_last_ex_v1',
};

export const DEFAULT_BRIDGE_URL =
  'https://script.google.com/macros/s/AKfycby8-lUc3ACveAuTkNnhv1ONQob58cN-wDY9bv067m-Ud7Y-LqhFKGRcdOjsq1nfM1W0PA/exec';

export const DEFAULT_DRIVE_DOC_URL =
  'https://docs.google.com/document/d/1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8/edit';

export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM/edit';

export const STARTER_ALIBABA_WORDS = [
  { hanzi: '阿里巴巴', pinyin: 'ālǐbābā', meaning_vi: 'Alibaba (sàn thương mại điện tử)', example_cn: '我们在阿里巴巴找供应商。', example_vi: 'Chúng tôi tìm nhà cung cấp trên Alibaba.' },
  { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua, mua hàng sỉ', example_cn: '公司需要采购一批新产品。', example_vi: 'Công ty cần thu mua một lô sản phẩm mới.' },
  { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp', example_cn: '这家供应商的价格很合理。', example_vi: 'Giá của nhà cung cấp này rất hợp lý.' },
  { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá', example_cn: '请发给我最新的报价单。', example_vi: 'Vui lòng gửi cho tôi bảng báo giá mới nhất.' },
  { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu', example_cn: '下单前我们先看样品。', example_vi: 'Trước khi đặt hàng chúng ta xem hàng mẫu trước.' },
  { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'giao hàng, xuất hàng', example_cn: '付款后三天内安排发货。', example_vi: 'Sắp xếp giao hàng trong vòng 3 ngày sau khi thanh toán.' },
  { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, logistics', example_cn: '请帮我查一下物流信息。', example_vi: 'Vui lòng kiểm tra giúp tôi thông tin vận chuyển.' },
  { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan hải quan', example_cn: '这批货物已经顺利清关了。', example_vi: 'Lô hàng này đã thông quan thuận lợi rồi.' },
];

function safeStorageGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeStorageSet(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings() {
  const saved = safeStorageGet(STORAGE_KEYS.SETTINGS, {});
  return {
    notebook: saved.notebook || DEFAULT_NOTEBOOK,
    geminiApiKey: saved.geminiApiKey || '',
    geminiModel: saved.geminiModel || 'gemini-2.5-flash',
    bridgeUrl: saved.bridgeUrl !== undefined && saved.bridgeUrl !== '' ? saved.bridgeUrl : DEFAULT_BRIDGE_URL,
    bridgePin: saved.bridgePin || '',
    driveDocUrl: saved.driveDocUrl || DEFAULT_DRIVE_DOC_URL,
    batchSize: Number(saved.batchSize) || 12,
  };
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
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
 * 2-Way Cloud Bridge Health Check
 */
export async function pingCloudBridge(settings) {
  if (!settings?.bridgeUrl) {
    return { ok: false, error: 'Chưa nhập đường dẫn Google Apps Script Web App.' };
  }
  const url = new URL(settings.bridgeUrl);
  url.searchParams.set('action', 'health');
  if (settings.bridgePin) url.searchParams.set('pin', settings.bridgePin);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Pull full vocabulary from Google Sheet Cloud Bridge & merge locally (Zero-Wipe!)
 */
export async function pullFromCloud(settings) {
  if (!settings?.bridgeUrl) {
    return { ok: false, error: 'Chưa cấu hình Cloud Bridge URL.' };
  }
  const url = new URL(settings.bridgeUrl);
  url.searchParams.set('action', 'list');
  if (settings.bridgePin) url.searchParams.set('pin', settings.bridgePin);

  const resp = await fetch(url.toString(), { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  if (!data.ok) return data;

  const remoteWords = Array.isArray(data.words) ? data.words : [];
  const localWords = loadLocalVocab();
  if (remoteWords.length === 0) {
    return {
      ok: true,
      merged: localWords,
      stats: { added: 0, updated: 0, unchanged: localWords.length, total_active: localWords.length },
      drive_doc_url: data.drive_doc_url || settings.driveDocUrl,
    };
  }

  // Merge remote into local while keeping whichever has newer review timestamp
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
      const winner = rTs >= lTs ? { ...lw, ...rw } : { ...rw, ...lw };
      byKey.set(rw.hanzi_key, winner);
      updated += 1;
    }
  }

  const merged = Array.from(byKey.values());
  saveLocalVocab(merged);
  return {
    ok: true,
    merged,
    stats: { added, updated, total_active: merged.filter((w) => w.status !== 'archived').length },
    drive_doc_url: data.drive_doc_url || settings.driveDocUrl,
  };
}

/**
 * Push new/updated words to Google Sheet Cloud Bridge (triggers live Google Doc refresh!)
 */
export async function pushWordsToCloud(words, settings, source = 'pwa_mobile') {
  if (!settings?.bridgeUrl) {
    return { ok: false, skipped: true, error: 'Chế độ lưu cục bộ (chưa gắn Cloud Bridge URL).' };
  }
  if (!Array.isArray(words) || words.length === 0) {
    return { ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' };
  }
  const resp = await fetch(settings.bridgeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'sync_upsert',
      pin: settings.bridgePin || '',
      notebook: settings.notebook || DEFAULT_NOTEBOOK,
      source,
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
  if (!settings?.bridgeUrl) return { ok: false, skipped: true };
  const resp = await fetch(settings.bridgeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'review_batch',
      pin: settings.bridgePin || '',
      updates: updatedWords,
      study_log: studyLog || null,
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

/**
 * Local Zero-Wipe merge + optional instant cloud push
 */
export async function upsertWordsEverywhere(incomingWords, settings, source = 'pwa_quick_add') {
  const existing = loadLocalVocab();
  const mergedRes = mergeVocabLists(existing, incomingWords, {
    notebook: settings?.notebook || DEFAULT_NOTEBOOK,
    source,
  });
  if (!mergedRes.ok) return { local: mergedRes, cloud: null };

  saveLocalVocab(mergedRes.merged);

  let cloud = null;
  if (settings?.bridgeUrl) {
    try {
      cloud = await pushWordsToCloud(incomingWords, settings, source);
    } catch (err) {
      cloud = { ok: false, error: err?.message || String(err) };
    }
  }
  return { local: mergedRes, cloud };
}
