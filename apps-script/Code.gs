/**
 * HanCidian v7.0.0 — Hardened Multi-User Cloud Sync Bridge (Hướng A Gia Cố + Backward Compatible)
 * Connects:
 *   1. Master Google Sheet: Alibaba_Hanzii_Vocab_DB (ID: 1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM)
 *      - `User_Sheets_Registry` tab mapping `email_hash -> { email, spreadsheet_id, spreadsheet_url, sync_key_hash, recovery_code_6, fallback_tab, created_at, updated_at }`.
 *      - Lazy Personal Spreadsheet provisioning (`HanCidian — <email>`) with 18-column schema + `DriveApp.addEditor(email)`,
 *        guarded by daily creation cap (50/day) & graceful fallback to a dedicated 18-col `User_<slug>_<hash4>` tab.
 *      - Dedicated per-user tabs (`User_<safe_id>`) & legacy tab `Vocab_Alibaba` preserved 100% for backward compatibility.
 *   2. Live Google Doc for Gemini Gem: Alibaba_Gemini_Live_Vocab (ID: 1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8)
 *
 * Security & Reliability Invariants (TangTocAI + Luat #8):
 *   - Strict LockService.getScriptLock().tryLock(25000) on every write (25s bounded wait, never zero-ms abort).
 *   - Zero-Wipe Guard: refuses empty sync payloads (`ZERO_WIPE_GUARD_EMPTY_INCOMING`).
 *   - Anti-IDOR Guard: verifies `sync_key` hash (or 6-char `recovery_code` on Device 2) against `User_Sheets_Registry`
 *     before returning or overwriting any personal sheet.
 *   - Always flushes writes with SpreadsheetApp.flush() before releasing lock.
 *   - Run `authorizeDriveScope()` once in Apps Script Editor to approve DriveApp sharing scope.
 */

const CONFIG = {
  SPREADSHEET_ID: '1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM',
  DRIVE_DOC_ID: '1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8',
  SHEET_VOCAB: 'Vocab_Alibaba',
  SHEET_LOGS: 'Study_Logs',
  SHEET_META: 'Sync_Meta',
  SHEET_REGISTRY: 'User_Sheets_Registry',
  PERSONAL_VOCAB_TAB: 'Vocab',
  DEFAULT_NOTEBOOK: 'alibaba',
  DAILY_SHEET_CREATE_CAP: 50,
  APP_VERSION: 'v7.0.0',
};

const VOCAB_HEADERS = [
  'hanzi_key', 'hanzi', 'traditional', 'pinyin', 'pinyin_plain',
  'meaning_vi', 'pos', 'example_cn', 'example_vi', 'notebook',
  'source', 'added_at', 'updated_at', 'status', 'srs_ease',
  'srs_interval_days', 'srs_reps', 'srs_lapses', 'srs_due_at',
  'last_reviewed_at', 'mastery_score', 'note',
];

// 18-Column Personal & Per-User Sheet Schema (preserves all 5 SM-2 SRS fields + Multi-Notebook `Notebooks`)
const USER_SHEET_HEADERS_V7 = [
  'Word', 'Traditional', 'Pinyin', 'HanViet', 'Meaning',
  'Note', 'HSK', 'Notebooks', 'Status', 'AddedAt',
  'UpdatedAt', 'Source', 'SRS_Ease', 'SRS_IntervalDays',
  'SRS_Reps', 'SRS_Lapses', 'SRS_DueAt', 'MasteryScore',
];

// Registry tab headers on Master Sheet
const REGISTRY_HEADERS = [
  'email_hash', 'email', 'spreadsheet_id', 'spreadsheet_url',
  'sync_key_hash', 'recovery_code_6', 'fallback_tab', 'created_at', 'updated_at',
];

/**
 * Run this function ONCE inside Google Apps Script Editor to approve both
 * SpreadsheetApp and DriveApp OAuth scopes for automatic personal sheet sharing (`addEditor`).
 */
function authorizeDriveScope() {
  var ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var rootName = DriveApp.getRootFolder().getName();
  var reg = ensureRegistrySheet_(ss);
  return {
    ok: true,
    version: CONFIG.APP_VERSION,
    master_sheet: ss.getName(),
    registry_tab: reg.getName(),
    drive_root: rootName,
  };
}

function _jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function _getExpectedPin() {
  const props = PropertiesService.getScriptProperties();
  return String(props.getProperty('SYNC_PIN') || '').trim();
}

function _verifyPin(providedPin) {
  const expected = _getExpectedPin();
  if (!expected) return true; // Optional PIN until user sets SYNC_PIN in ScriptProperties
  return String(providedPin || '').trim() === expected;
}

function _normalizeKey(raw) {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function _normalizeEmail_(raw) {
  var s = String(raw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return '';
  return s;
}

function _normalizeRecoveryCode_(raw) {
  var s = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return s.length === 6 ? s : '';
}

function _generateRecoveryCode6_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var out = '';
  for (var i = 0; i < 6; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

function _sha256Hex_(input, byteLen) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input || ''),
    Utilities.Charset.UTF_8
  );
  var slice = byteLen ? bytes.slice(0, byteLen) : bytes;
  return slice.map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

function _hashEmail_(email) {
  return _sha256Hex_('hc_email_v7:' + _normalizeEmail_(email), 12);
}

function _hashSyncKey_(syncKey) {
  var clean = String(syncKey || '').trim();
  if (!clean) return '';
  return _sha256Hex_('hc_sync_key_v7:' + clean, 16);
}

function _buildCollisionSafeTabName_(email) {
  var norm = _normalizeEmail_(email);
  var localPart = norm.indexOf('@') > 0 ? norm.split('@')[0] : norm;
  var slug = localPart
    .replace(/[:\\/?*\[\]]/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
  if (!slug) slug = 'user';
  var hash4 = _sha256Hex_(norm || slug, 2); // 4 hex chars
  var maxSlug = 31 - 'User_'.length - 1 - hash4.length;
  return 'User_' + slug.slice(0, maxSlug) + '_' + hash4;
}

function _sanitizeUserTabName_(rawUserId, requestedTabName) {
  var candidate = String(requestedTabName || '').trim();
  if (!candidate) {
    candidate = String(rawUserId || '').trim();
  }
  if (!candidate) return '';

  // Strip Google Sheet forbidden chars : \ / ? * [ ] and normalize to safe ASCII
  candidate = candidate.replace(/^User_/i, '');
  if (candidate.indexOf('@') > 0) {
    candidate = candidate.split('@')[0];
  }
  candidate = candidate
    .replace(/[:\\/?*\[\]]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (!candidate) candidate = 'Guest';
  var maxSuffix = 31 - 'User_'.length; // Google Sheet tab limit <= 31 chars
  return 'User_' + candidate.slice(0, maxSuffix);
}

function _ensureHeadersV7_(sheet) {
  if (!sheet) return;
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([USER_SHEET_HEADERS_V7]);
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
    return;
  }
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  // Auto-upgrade legacy 11-col user tab to full 18-col v7 schema without losing rows
  if (existingHeaders.length < USER_SHEET_HEADERS_V7.length || existingHeaders.indexOf('Notebooks') === -1) {
    var existingRows = _readUserTabVocab(sheet);
    sheet.clearContents();
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([USER_SHEET_HEADERS_V7]);
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    if (existingRows.length > 0) {
      var nowIso = new Date().toISOString();
      var migrated = existingRows.map(function (w) { return _entryToUserSheetRowV7_(w, nowIso); });
      sheet.getRange(2, 1, migrated.length, USER_SHEET_HEADERS_V7.length).setValues(migrated);
    }
    SpreadsheetApp.flush();
  }
}

/**
 * Ensures a dedicated Google Sheet tab `User_<safe_id>` exists for a given userId.
 * Automatically creates the tab with standardized 18-column v7 headers on first save.
 */
function ensureUserSheetTab_(ss, userId, requestedTabName) {
  var tabName = _sanitizeUserTabName_(userId, requestedTabName);
  if (!tabName) {
    tabName = 'User_Guest';
  }
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([USER_SHEET_HEADERS_V7]);
    sheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  } else {
    _ensureHeadersV7_(sheet);
  }
  return sheet;
}

/**
 * Ensures `User_Sheets_Registry` tab exists on Master Spreadsheet.
 */
function ensureRegistrySheet_(masterSs) {
  var reg = masterSs.getSheetByName(CONFIG.SHEET_REGISTRY);
  if (!reg) {
    reg = masterSs.insertSheet(CONFIG.SHEET_REGISTRY);
    reg.getRange(1, 1, 1, REGISTRY_HEADERS.length).setValues([REGISTRY_HEADERS]);
    reg.getRange(1, 1, 1, REGISTRY_HEADERS.length).setFontWeight('bold');
    reg.setFrozenRows(1);
    SpreadsheetApp.flush();
  } else if (reg.getLastRow() === 0) {
    reg.getRange(1, 1, 1, REGISTRY_HEADERS.length).setValues([REGISTRY_HEADERS]);
    reg.getRange(1, 1, 1, REGISTRY_HEADERS.length).setFontWeight('bold');
    reg.setFrozenRows(1);
    SpreadsheetApp.flush();
  }
  return reg;
}

function _getTodayPropKey_() {
  var d = new Date();
  var yyyy = d.getUTCFullYear();
  var mm = ('0' + (d.getUTCMonth() + 1)).slice(-2);
  var dd = ('0' + d.getUTCDate()).slice(-2);
  return 'DAILY_SHEET_CREATES_' + yyyy + '_' + mm + '_' + dd;
}

function _canCreatePersonalSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var count = Number(props.getProperty(_getTodayPropKey_()) || '0') || 0;
  return count < CONFIG.DAILY_SHEET_CREATE_CAP;
}

function _incrementDailySheetCreates_() {
  var props = PropertiesService.getScriptProperties();
  var key = _getTodayPropKey_();
  var count = Number(props.getProperty(key) || '0') || 0;
  props.setProperty(key, String(count + 1));
}

function _findRegistryRecord_(regSheet, emailHash) {
  if (!regSheet || regSheet.getLastRow() < 2) return null;
  var values = regSheet.getRange(1, 1, regSheet.getLastRow(), REGISTRY_HEADERS.length).getValues();
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (String(row[0] || '').trim() === emailHash) {
      return {
        _rowIndex: i + 1,
        email_hash: String(row[0] || '').trim(),
        email: String(row[1] || '').trim().toLowerCase(),
        spreadsheet_id: String(row[2] || '').trim(),
        spreadsheet_url: String(row[3] || '').trim(),
        sync_key_hash: String(row[4] || '').trim(),
        recovery_code_6: String(row[5] || '').trim().toUpperCase(),
        fallback_tab: String(row[6] || '').trim(),
        created_at: String(row[7] || '').trim(),
        updated_at: String(row[8] || '').trim(),
      };
    }
  }
  return null;
}

function _verifyRegistryAuth_(record, syncKey, recoveryCode) {
  if (!record) return { ok: true, matchedViaRecovery: false };
  var storedHashes = String(record.sync_key_hash || '')
    .split(',')
    .map(function (h) { return h.trim(); })
    .filter(Boolean);
  var storedRecovery = _normalizeRecoveryCode_(record.recovery_code_6);

  // If no sync key was registered yet, allow first-time bind
  if (storedHashes.length === 0 && !storedRecovery) {
    return { ok: true, matchedViaRecovery: false };
  }

  var providedHash = _hashSyncKey_(syncKey);
  if (providedHash && storedHashes.indexOf(providedHash) !== -1) {
    return { ok: true, matchedViaRecovery: false };
  }

  var providedRecovery = _normalizeRecoveryCode_(recoveryCode);
  if (providedRecovery && storedRecovery && providedRecovery === storedRecovery) {
    return { ok: true, matchedViaRecovery: true, newSyncKeyHash: providedHash };
  }

  return { ok: false, error: 'UNAUTHORIZED_SYNC_KEY' };
}

/**
 * Lazy Personal Sheet Provisioning (Hướng A Gia Cố):
 * - Checks `User_Sheets_Registry` by `email_hash`.
 * - Enforces anti-IDOR `sync_key` / `recovery_code_6` verification.
 * - Creates personal Spreadsheet `HanCidian — <email>` (up to 50/day) with 18-col headers
 *   and shares editor access via `DriveApp.getFileById(ssId).addEditor(email)` (inside try/catch).
 * - Gracefully falls back to dedicated 18-col tab on Master Sheet if daily cap reached or Drive scope not yet authorized.
 */
function ensurePersonalSpreadsheet_(masterSs, email, syncKey, recoveryCode, readOnlyMode) {
  var normEmail = _normalizeEmail_(email);
  if (!normEmail) {
    return { ok: false, error: 'INVALID_EMAIL' };
  }

  var regSheet = ensureRegistrySheet_(masterSs);
  var emailHash = _hashEmail_(normEmail);
  var existing = _findRegistryRecord_(regSheet, emailHash);
  var nowIso = new Date().toISOString();

  if (existing) {
    var auth = _verifyRegistryAuth_(existing, syncKey, recoveryCode);
    if (!auth.ok) {
      return { ok: false, error: auth.error || 'UNAUTHORIZED_SYNC_KEY' };
    }

    // If Device 2 authenticated via valid 6-char recovery code, authorize its sync_key_hash too (max 5 devices)
    if (auth.matchedViaRecovery && auth.newSyncKeyHash) {
      var hashList = String(existing.sync_key_hash || '').split(',').map(function (h) { return h.trim(); }).filter(Boolean);
      if (hashList.indexOf(auth.newSyncKeyHash) === -1) {
        hashList.push(auth.newSyncKeyHash);
        if (hashList.length > 5) hashList = hashList.slice(hashList.length - 5);
        regSheet.getRange(existing._rowIndex, 5).setValue(hashList.join(','));
        regSheet.getRange(existing._rowIndex, 9).setValue(nowIso);
        SpreadsheetApp.flush();
      }
    }

    if (existing.spreadsheet_id) {
      try {
        var personalSs = SpreadsheetApp.openById(existing.spreadsheet_id);
        var pSheet = personalSs.getSheetByName(CONFIG.PERSONAL_VOCAB_TAB) || personalSs.getSheets()[0];
        if (!readOnlyMode) {
          _ensureHeadersV7_(pSheet);
        }
        return {
          ok: true,
          sheet: pSheet,
          spreadsheetId: existing.spreadsheet_id,
          spreadsheetUrl: existing.spreadsheet_url,
          tabName: pSheet.getName(),
          storageMode: 'personal_spreadsheet',
          recoveryCode6: existing.recovery_code_6,
        };
      } catch (_openErr) {
        // Fallback to dedicated Master Sheet tab if personal file was deleted/unaccessible
      }
    }

    var existingFallbackName = existing.fallback_tab || _buildCollisionSafeTabName_(normEmail);
    var fbSheet = readOnlyMode
      ? masterSs.getSheetByName(existingFallbackName)
      : ensureUserSheetTab_(masterSs, normEmail, existingFallbackName);
    return {
      ok: true,
      sheet: fbSheet,
      spreadsheetId: CONFIG.SPREADSHEET_ID,
      spreadsheetUrl: '',
      tabName: existingFallbackName,
      storageMode: 'master_user_tab',
      recoveryCode6: existing.recovery_code_6,
    };
  }

  // First-time read-only pull/ping for an unregistered email: do NOT create files yet (lazy provisioning!)
  var fallbackTab = _buildCollisionSafeTabName_(normEmail);
  if (readOnlyMode) {
    var maybeLegacy = masterSs.getSheetByName(fallbackTab);
    return {
      ok: true,
      sheet: maybeLegacy,
      spreadsheetId: CONFIG.SPREADSHEET_ID,
      spreadsheetUrl: '',
      tabName: fallbackTab,
      storageMode: 'unprovisioned',
      recoveryCode6: '',
    };
  }

  // First-time write provisioning for this Gmail
  var syncKeyHash = _hashSyncKey_(syncKey);
  var finalRecovery = _normalizeRecoveryCode_(recoveryCode) || _generateRecoveryCode6_();
  var provisionedSsId = '';
  var provisionedSsUrl = '';
  var targetSheet = null;
  var storageMode = 'master_user_tab';

  if (_canCreatePersonalSpreadsheet_()) {
    try {
      var newSs = SpreadsheetApp.create('HanCidian — ' + normEmail);
      provisionedSsId = newSs.getId();
      provisionedSsUrl = newSs.getUrl();
      var firstSheet = newSs.getSheets()[0];
      firstSheet.setName(CONFIG.PERSONAL_VOCAB_TAB);
      firstSheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([USER_SHEET_HEADERS_V7]);
      firstSheet.getRange(1, 1, 1, USER_SHEET_HEADERS_V7.length).setFontWeight('bold');
      firstSheet.setFrozenRows(1);
      SpreadsheetApp.flush();

      // Share editor access with the user's Gmail (wrapped safely so missing Drive scope never crashes!)
      try {
        DriveApp.getFileById(provisionedSsId).addEditor(normEmail);
      } catch (_shareErr) {
        // Continues cleanly even before authorizeDriveScope() is granted or for non-Google emails
      }

      _incrementDailySheetCreates_();
      targetSheet = firstSheet;
      storageMode = 'personal_spreadsheet';
    } catch (_createErr) {
      provisionedSsId = '';
      provisionedSsUrl = '';
      targetSheet = ensureUserSheetTab_(masterSs, normEmail, fallbackTab);
      storageMode = 'master_user_tab';
    }
  } else {
    targetSheet = ensureUserSheetTab_(masterSs, normEmail, fallbackTab);
    storageMode = 'master_user_tab';
  }

  regSheet.appendRow([
    emailHash,
    normEmail,
    provisionedSsId,
    provisionedSsUrl,
    syncKeyHash,
    finalRecovery,
    fallbackTab,
    nowIso,
    nowIso,
  ]);
  SpreadsheetApp.flush();

  return {
    ok: true,
    sheet: targetSheet,
    spreadsheetId: provisionedSsId || CONFIG.SPREADSHEET_ID,
    spreadsheetUrl: provisionedSsUrl,
    tabName: targetSheet ? targetSheet.getName() : fallbackTab,
    storageMode: storageMode,
    recoveryCode6: finalRecovery,
  };
}

function _computeHash(rows) {
  const raw = rows.map(function (r) {
    return [
      r.hanzi_key || r.hanzi || '',
      r.pinyin || '',
      r.meaning_vi || '',
      r.note || '',
      Array.isArray(r.notebooks) ? r.notebooks.join(',') : (r.notebook || ''),
      r.status || 'active',
      r.mastery_score || 0,
      r.updated_at || '',
    ].join('|');
  }).join('\n');
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return bytes.slice(0, 8).map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

function _getSheets() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  return {
    ss: ss,
    vocab: ss.getSheetByName(CONFIG.SHEET_VOCAB),
    logs: ss.getSheetByName(CONFIG.SHEET_LOGS),
    meta: ss.getSheetByName(CONFIG.SHEET_META),
  };
}

function _readAllVocab(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const lastCol = Math.max(sheet.getLastColumn(), 21);
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = row[c];
    }
    const key = _normalizeKey(obj.hanzi_key || obj.hanzi);
    if (!key) continue;
    obj.hanzi_key = key;
    obj.hanzi = key;
    obj.note = String(obj.note || '').trim();
    obj._rowIndex = i + 1;
    list.push(obj);
  }
  return list;
}

function _ensureLegacyNoteHeader(sheet) {
  if (!sheet) return 21;
  const lastCol = Math.max(sheet.getLastColumn(), 21);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  if (headers.indexOf('note') === -1 && lastCol < VOCAB_HEADERS.length) {
    sheet.getRange(1, VOCAB_HEADERS.length).setValue('note');
  }
  return VOCAB_HEADERS.length;
}

function _parseNotebooksCell_(rawVal) {
  var arr = Array.isArray(rawVal)
    ? rawVal
    : String(rawVal || '').split(/[,;|]/);
  var out = [];
  var seen = {};
  for (var i = 0; i < arr.length; i++) {
    var clean = String(arr[i] || '').trim();
    if (!clean || seen[clean]) continue;
    seen[clean] = true;
    out.push(clean);
  }
  if (out.length === 0) out.push(CONFIG.DEFAULT_NOTEBOOK);
  return out;
}

/**
 * Reads BOTH legacy 11-column user tabs and v7 18-column user sheets cleanly via header lookup.
 */
function _readUserTabVocab(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const lastCol = Math.max(sheet.getLastColumn(), 11);
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim(); });

  function colIdx(name, fallbackIdx) {
    var idx = headers.indexOf(name);
    return idx >= 0 ? idx : fallbackIdx;
  }

  var isV7 = headers.indexOf('Notebooks') >= 0 || headers.indexOf('SRS_Ease') >= 0;

  var iWord = colIdx('Word', 0);
  var iTrad = colIdx('Traditional', 1);
  var iPy = colIdx('Pinyin', 2);
  var iHv = colIdx('HanViet', 3);
  var iMean = colIdx('Meaning', 4);
  var iNote = colIdx('Note', 5);
  var iHsk = colIdx('HSK', 6);
  var iNotebooks = isV7 ? colIdx('Notebooks', 7) : -1;
  var iStatus = isV7 ? colIdx('Status', 8) : -1;
  var iAdded = isV7 ? colIdx('AddedAt', 9) : -1;
  var iUpd = isV7 ? colIdx('UpdatedAt', 10) : colIdx('UpdatedAt', 9);
  var iSrc = isV7 ? colIdx('Source', 11) : colIdx('Source', 10);
  var iEase = isV7 ? colIdx('SRS_Ease', 12) : -1;
  var iInterval = isV7 ? colIdx('SRS_IntervalDays', 13) : -1;
  var iReps = isV7 ? colIdx('SRS_Reps', 14) : colIdx('SRS_Stage', 7);
  var iLapses = isV7 ? colIdx('SRS_Lapses', 15) : -1;
  var iDue = isV7 ? colIdx('SRS_DueAt', 16) : colIdx('NextReview', 8);
  var iMastery = isV7 ? colIdx('MasteryScore', 17) : -1;

  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const key = _normalizeKey(row[iWord]);
    if (!key) continue;
    const hv = String(row[iHv] || '').trim().toUpperCase();
    const notebooks = iNotebooks >= 0 ? _parseNotebooksCell_(row[iNotebooks]) : [CONFIG.DEFAULT_NOTEBOOK];
    const statusRaw = iStatus >= 0 ? String(row[iStatus] || 'active').trim().toLowerCase() : 'active';
    const srsEase = iEase >= 0 && row[iEase] !== '' ? (Number(row[iEase]) || 2.5) : 2.5;
    const srsInterval = iInterval >= 0 ? (Number(row[iInterval]) || 0) : 0;
    const srsReps = iReps >= 0 ? (Number(row[iReps]) || 0) : 0;
    const srsLapses = iLapses >= 0 ? (Number(row[iLapses]) || 0) : 0;
    const srsDue = iDue >= 0 ? String(row[iDue] || '').trim() : '';
    const mastery = iMastery >= 0 ? (Number(row[iMastery]) || 0) : 0;
    const updAt = iUpd >= 0 ? String(row[iUpd] || '').trim() : '';
    const addAt = iAdded >= 0 ? String(row[iAdded] || '').trim() : updAt;

    list.push({
      hanzi_key: key,
      hanzi: key,
      traditional: _normalizeKey(row[iTrad] || ''),
      pinyin: String(row[iPy] || '').trim(),
      sino_vi: hv,
      pos: hv ? ('[' + hv + ']') : '',
      meaning_vi: String(row[iMean] || '').trim(),
      note: String(row[iNote] || '').trim(),
      hsk: String(row[iHsk] || '').trim(),
      notebook: notebooks[0] || CONFIG.DEFAULT_NOTEBOOK,
      notebooks: notebooks,
      status: statusRaw === 'archived' ? 'archived' : 'active',
      added_at: addAt,
      updated_at: updAt,
      source: iSrc >= 0 ? String(row[iSrc] || 'user_sheet_v7').trim() : 'user_sheet_v7',
      srs_ease: srsEase,
      srs_interval_days: srsInterval,
      srs_reps: srsReps,
      srs_lapses: srsLapses,
      srs_due_at: srsDue,
      mastery_score: mastery,
      _rowIndex: i + 1,
    });
  }
  return list;
}

function _entryToUserSheetRowV7_(w, nowIso) {
  var hv = String(w.sino_vi || w.han_viet || w.hv || '').trim().toUpperCase();
  if (!hv && typeof w.pos === 'string' && /^\[[^\]]+\]$/.test(w.pos.trim())) {
    hv = w.pos.trim().slice(1, -1).trim().toUpperCase();
  }
  var notebooksArr = _parseNotebooksCell_(
    Array.isArray(w.notebooks) && w.notebooks.length > 0 ? w.notebooks : (w.notebook || CONFIG.DEFAULT_NOTEBOOK)
  );
  return [
    _normalizeKey(w.hanzi_key || w.hanzi || w.word || ''),
    _normalizeKey(w.traditional || w.tr || ''),
    String(w.pinyin || w.py || '').trim(),
    hv,
    String(w.meaning_vi || w.meaning || w.vi || '').trim(),
    String(w.note !== undefined && w.note !== null ? w.note : '').trim(),
    String(w.hsk || '').trim(),
    notebooksArr.join(','),
    String(w.status || 'active').toLowerCase() === 'archived' ? 'archived' : 'active',
    String(w.added_at || w.updated_at || nowIso),
    String(w.updated_at || nowIso),
    String(w.source || 'hancidian_v7').trim(),
    Number(w.srs_ease !== undefined && w.srs_ease !== '' ? w.srs_ease : 2.5) || 2.5,
    Number(w.srs_interval_days || 0) || 0,
    Number(w.srs_reps !== undefined ? w.srs_reps : (w.srs_stage || 0)) || 0,
    Number(w.srs_lapses || 0) || 0,
    String(w.srs_due_at || w.next_review || nowIso),
    Number(w.mastery_score || 0) || 0,
  ];
}

function _updateMeta(metaSheet, kvMap) {
  if (!metaSheet) return;
  const nowIso = new Date().toISOString();
  const lastRow = Math.max(1, metaSheet.getLastRow());
  const data = metaSheet.getRange(1, 1, lastRow, 3).getValues();
  const rowByKey = {};
  for (let i = 1; i < data.length; i++) {
    const k = String(data[i][0] || '').trim();
    if (k) rowByKey[k] = i + 1;
  }
  Object.keys(kvMap).forEach(function (k) {
    const val = String(kvMap[k]);
    if (rowByKey[k]) {
      metaSheet.getRange(rowByKey[k], 2, 1, 2).setValues([[val, nowIso]]);
    } else {
      metaSheet.appendRow([k, val, nowIso]);
    }
  });
}

function _classifyBucket(w, nowMs) {
  const addedMs = Date.parse(String(w.added_at || '')) || 0;
  const dueMs = Date.parse(String(w.srs_due_at || '')) || 0;
  const reps = Number(w.srs_reps) || 0;
  const lapses = Number(w.srs_lapses) || 0;
  const mastery = Number(w.mastery_score) || 0;
  if (reps === 0 || (addedMs > 0 && nowMs - addedMs <= 72 * 3600 * 1000)) return 'NEW_RECENT';
  if ((lapses >= 1 && mastery < 65) || mastery < 50) return 'WEAK_OR_LAPSED';
  if (dueMs <= nowMs) return 'DUE_NOW';
  return 'MAINTENANCE';
}

/**
 * Re-renders the live Google Doc so Gemini Gem attached via "Add from Drive"
 * always sees the freshest vocabulary.
 */
function syncDriveDocNow(vocabListOpt) {
  const sheets = _getSheets();
  const list = vocabListOpt || _readAllVocab(sheets.vocab);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const active = list.filter(function (w) { return String(w.status || 'active').toLowerCase() !== 'archived'; });

  const newRecent = [];
  const weakOrDue = [];
  active.forEach(function (w) {
    const b = _classifyBucket(w, nowMs);
    if (b === 'NEW_RECENT') newRecent.push(w);
    else if (b === 'WEAK_OR_LAPSED' || b === 'DUE_NOW') weakOrDue.push(w);
  });

  function fmt(w, idx) {
    const py = w.pinyin ? ' (' + w.pinyin + ')' : '';
    const mean = w.meaning_vi ? ' — ' + w.meaning_vi : '';
    const noteStr = w.note ? ' | Ghi chú: ' + w.note : '';
    const ms = Number(w.mastery_score) || 0;
    const lp = Number(w.srs_lapses) || 0;
    return idx + '. ' + w.hanzi + py + mean + noteStr + ' [Thuộc: ' + ms + '%' + (lp > 0 ? ', hay sai: ' + lp + ' lần' : '') + ']';
  }

  const lines = [
    'SỔ TAY TỪ VỰNG TIẾNG TRUNG — HANCIDIAN (ĐỒNG BỘ TỰ ĐỘNG CHO GEMINI GEM)',
    'Cập nhật lần cuối: ' + nowIso + ' | Tổng số từ đang học: ' + active.length,
    '',
    '=== HƯỚNG DẪN CHO AI GEMINI ===',
    '1. Khi học viên yêu cầu ra bài tập (Từ vựng, Nói, Nhớ, Viết), ưu tiên sử dụng các từ vựng trong tài liệu này.',
    '2. Ưu tiên cao nhất cho Mục [1. TỪ MỚI THÊM] và Mục [2. TỪ HAY QUÊN / CẦN ÔN GẤP], xen kẽ thêm 2-3 từ ở Mục [3] để không quên từ cũ.',
    '3. Không tự bịa từ mục tiêu ngoài danh sách. Luôn hiển thị Chữ Hán + Pinyin + Nghĩa tiếng Việt khi chấm bài.',
    '',
    '=== 1. TỪ MỚI THÊM GẦN ĐÂY (' + newRecent.length + ' từ) ===',
  ];
  if (newRecent.length === 0) lines.push('(Chưa có từ mới trong 72 giờ qua)');
  else newRecent.forEach(function (w, i) { lines.push(fmt(w, i + 1)); });

  lines.push('');
  lines.push('=== 2. TỪ HAY QUÊN / CẦN ÔN GẤP (' + weakOrDue.length + ' từ) ===');
  if (weakOrDue.length === 0) lines.push('(Không có từ bị trễ hạn ôn)');
  else weakOrDue.forEach(function (w, i) { lines.push(fmt(w, i + 1)); });

  lines.push('');
  lines.push('=== 3. TOÀN BỘ SỔ TAY CỦA TÔI (' + active.length + ' từ) ===');
  if (active.length === 0) lines.push('(Sổ tay đang trống — hãy lưu từ mới trên HanCidian)');
  else active.forEach(function (w, i) { lines.push(fmt(w, i + 1)); });

  const doc = DocumentApp.openById(CONFIG.DRIVE_DOC_ID);
  const body = doc.getBody();
  body.clear();
  body.setText(lines.join('\n'));
  doc.saveAndClose();

  return { ok: true, active_count: active.length, updated_at: nowIso };
}

function _handlePull_(sheets, ctx) {
  var normEmail = _normalizeEmail_(ctx.email);
  if (normEmail) {
    var prov = ensurePersonalSpreadsheet_(sheets.ss, normEmail, ctx.syncKey, ctx.recoveryCode, true);
    if (!prov.ok) {
      return _jsonOut({ ok: false, error: prov.error });
    }
    var pList = prov.sheet ? _readUserTabVocab(prov.sheet) : [];
    var cleanPersonal = pList.map(function (w) {
      var copy = Object.assign({}, w);
      delete copy._rowIndex;
      return copy;
    });
    return _jsonOut({
      ok: true,
      version: CONFIG.APP_VERSION,
      storage_mode: prov.storageMode,
      user_tab: prov.tabName,
      total_active: cleanPersonal.filter(function (w) { return w.status !== 'archived'; }).length,
      public_hash: _computeHash(pList),
      words: cleanPersonal,
    });
  }

  var tabName = _sanitizeUserTabName_(ctx.userId, ctx.sheetTab);
  if (tabName) {
    var userSheet = sheets.ss.getSheetByName(tabName);
    var userList = userSheet ? _readUserTabVocab(userSheet) : [];
    var cleanUser = userList.map(function (w) {
      var copy = Object.assign({}, w);
      delete copy._rowIndex;
      return copy;
    });
    return _jsonOut({
      ok: true,
      version: CONFIG.APP_VERSION,
      user_id: String(ctx.userId || ''),
      user_tab: tabName,
      tab_exists: Boolean(userSheet),
      total_active: cleanUser.length,
      public_hash: _computeHash(userList),
      words: cleanUser,
    });
  }

  // Legacy default Vocab_Alibaba pull
  const list = _readAllVocab(sheets.vocab);
  const active = list.filter(function (w) { return String(w.status || 'active').toLowerCase() !== 'archived'; });
  const clean = list.map(function (w) {
    const copy = Object.assign({}, w);
    delete copy._rowIndex;
    return copy;
  });
  return _jsonOut({
    ok: true,
    version: CONFIG.APP_VERSION,
    notebook: CONFIG.DEFAULT_NOTEBOOK,
    user_tab: CONFIG.SHEET_VOCAB,
    total_active: active.length,
    public_hash: _computeHash(list),
    drive_doc_url: 'https://docs.google.com/document/d/' + CONFIG.DRIVE_DOC_ID + '/edit',
    words: clean,
  });
}

function _handlePing_(sheets, ctx) {
  var normEmail = _normalizeEmail_(ctx.email);
  if (normEmail) {
    var prov = ensurePersonalSpreadsheet_(sheets.ss, normEmail, ctx.syncKey, ctx.recoveryCode, true);
    if (!prov.ok) {
      return _jsonOut({ ok: false, error: prov.error });
    }
    var pList = prov.sheet ? _readUserTabVocab(prov.sheet) : [];
    return _jsonOut({
      ok: true,
      status: 'READY',
      version: CONFIG.APP_VERSION,
      storage_mode: prov.storageMode,
      user_tab: prov.tabName,
      total_active_words: pList.length,
      public_hash: _computeHash(pList),
    });
  }

  var tabName = _sanitizeUserTabName_(ctx.userId, ctx.sheetTab);
  var allTabs = sheets.ss.getSheets();
  if (tabName) {
    var userSheet = sheets.ss.getSheetByName(tabName);
    var userList = userSheet ? _readUserTabVocab(userSheet) : [];
    return _jsonOut({
      ok: true,
      status: 'READY',
      version: CONFIG.APP_VERSION,
      user_id: String(ctx.userId || ''),
      user_tab: tabName,
      tab_exists: Boolean(userSheet),
      total_tabs: allTabs.length,
      total_active_words: userList.length,
      public_hash: _computeHash(userList),
    });
  }

  const list = _readAllVocab(sheets.vocab);
  const active = list.filter(function (w) { return String(w.status || 'active').toLowerCase() !== 'archived'; });
  return _jsonOut({
    ok: true,
    status: 'READY',
    version: CONFIG.APP_VERSION,
    notebook: CONFIG.DEFAULT_NOTEBOOK,
    user_tab: CONFIG.SHEET_VOCAB,
    total_tabs: allTabs.length,
    total_active_words: active.length,
    public_hash: _computeHash(list),
    drive_doc_url: 'https://docs.google.com/document/d/' + CONFIG.DRIVE_DOC_ID + '/edit',
  });
}

function _upsertIntoUserSheetV7_(sheet, incoming, source, nowIso) {
  _ensureHeadersV7_(sheet);
  var existing = _readUserTabVocab(sheet);
  var byKey = {};
  existing.forEach(function (w) { byKey[w.hanzi_key] = w; });

  var added = 0;
  var updated = 0;
  var newRows = [];

  incoming.forEach(function (rawW) {
    var key = _normalizeKey(rawW.hanzi_key || rawW.hanzi || rawW.word || rawW.w);
    if (!key) return;
    var prev = byKey[key];
    var incomingHasNote = Object.prototype.hasOwnProperty.call(rawW, 'note');
    var incomingNote = incomingHasNote ? String(rawW.note !== null && rawW.note !== undefined ? rawW.note : '').trim() : null;
    var hasExplicitNotebooks = Array.isArray(rawW.notebooks) && rawW.notebooks.length > 0;
    var incomingNotebooks = hasExplicitNotebooks
      ? _parseNotebooksCell_(rawW.notebooks)
      : (rawW.notebook ? _parseNotebooksCell_(rawW.notebook) : null);

    if (!prev) {
      var entryNew = {
        hanzi_key: key,
        hanzi: key,
        traditional: _normalizeKey(rawW.traditional || rawW.tr || ''),
        pinyin: String(rawW.pinyin || rawW.py || '').trim(),
        sino_vi: String(rawW.sino_vi || rawW.han_viet || rawW.hv || '').trim().toUpperCase(),
        pos: String(rawW.pos || '').trim(),
        meaning_vi: String(rawW.meaning_vi || rawW.meaning || rawW.vi || '').trim(),
        note: incomingNote !== null ? incomingNote : '',
        hsk: String(rawW.hsk || '').trim(),
        notebooks: incomingNotebooks || [CONFIG.DEFAULT_NOTEBOOK],
        status: String(rawW.status || 'active').toLowerCase() === 'archived' ? 'archived' : 'active',
        added_at: String(rawW.added_at || nowIso),
        updated_at: nowIso,
        source: String(rawW.source || source || 'hancidian_v7').trim(),
        srs_ease: Number(rawW.srs_ease !== undefined && rawW.srs_ease !== '' ? rawW.srs_ease : 2.5) || 2.5,
        srs_interval_days: Number(rawW.srs_interval_days || 0) || 0,
        srs_reps: Number(rawW.srs_reps || 0) || 0,
        srs_lapses: Number(rawW.srs_lapses || 0) || 0,
        srs_due_at: String(rawW.srs_due_at || nowIso),
        mastery_score: Number(rawW.mastery_score || 0) || 0,
      };
      byKey[key] = entryNew;
      newRows.push(_entryToUserSheetRowV7_(entryNew, nowIso));
      added++;
    } else {
      var nextNote = incomingHasNote ? (incomingNote || '') : prev.note;
      var nextNotebooks = incomingNotebooks ? incomingNotebooks : prev.notebooks;
      var next = Object.assign({}, prev, {
        traditional: _normalizeKey(rawW.traditional || rawW.tr || '') || prev.traditional,
        pinyin: String(rawW.pinyin || rawW.py || '').trim() || prev.pinyin,
        sino_vi: String(rawW.sino_vi || rawW.han_viet || rawW.hv || '').trim().toUpperCase() || prev.sino_vi,
        meaning_vi: String(rawW.meaning_vi || rawW.meaning || rawW.vi || '').trim() || prev.meaning_vi,
        note: nextNote,
        hsk: String(rawW.hsk || '').trim() || prev.hsk,
        notebooks: nextNotebooks,
        status: rawW.status ? (String(rawW.status).toLowerCase() === 'archived' ? 'archived' : 'active') : prev.status,
        srs_ease: rawW.srs_ease !== undefined && rawW.srs_ease !== '' ? Number(rawW.srs_ease) : prev.srs_ease,
        srs_interval_days: rawW.srs_interval_days !== undefined ? Number(rawW.srs_interval_days) : prev.srs_interval_days,
        srs_reps: rawW.srs_reps !== undefined ? Number(rawW.srs_reps) : prev.srs_reps,
        srs_lapses: rawW.srs_lapses !== undefined ? Number(rawW.srs_lapses) : prev.srs_lapses,
        srs_due_at: String(rawW.srs_due_at || '').trim() || prev.srs_due_at,
        mastery_score: rawW.mastery_score !== undefined ? Number(rawW.mastery_score) : prev.mastery_score,
        source: String(rawW.source || source || prev.source || 'hancidian_v7').trim(),
        updated_at: nowIso,
      });

      var prevNbStr = (prev.notebooks || []).join(',');
      var nextNbStr = (next.notebooks || []).join(',');
      var changed =
        next.traditional !== prev.traditional ||
        next.pinyin !== prev.pinyin ||
        next.sino_vi !== prev.sino_vi ||
        next.meaning_vi !== prev.meaning_vi ||
        next.note !== prev.note ||
        next.hsk !== prev.hsk ||
        nextNbStr !== prevNbStr ||
        next.status !== prev.status ||
        next.srs_ease !== prev.srs_ease ||
        next.srs_interval_days !== prev.srs_interval_days ||
        next.srs_reps !== prev.srs_reps ||
        next.srs_lapses !== prev.srs_lapses ||
        next.srs_due_at !== prev.srs_due_at ||
        next.mastery_score !== prev.mastery_score;

      if (changed && prev._rowIndex) {
        sheet.getRange(prev._rowIndex, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([
          _entryToUserSheetRowV7_(next, nowIso),
        ]);
        byKey[key] = next;
        updated++;
      }
    }
  });

  if (newRows.length > 0) {
    var startRow = Math.max(2, sheet.getLastRow() + 1);
    sheet.getRange(startRow, 1, newRows.length, USER_SHEET_HEADERS_V7.length).setValues(newRows);
  }
  SpreadsheetApp.flush();

  var freshList = _readUserTabVocab(sheet);
  return {
    added: added,
    updated: updated,
    total_active: freshList.filter(function (w) { return w.status !== 'archived'; }).length,
    public_hash: _computeHash(freshList),
  };
}

function _handleUserTabUpsert_(sheets, userId, requestedTab, incoming, source, nowIso) {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return _jsonOut({ ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' });
  }
  var sheet = ensureUserSheetTab_(sheets.ss, userId, requestedTab);
  var res = _upsertIntoUserSheetV7_(sheet, incoming, source, nowIso);
  _updateMeta(sheets.meta, {
    last_user_sync_tab: sheet.getName(),
    last_user_sync_at: nowIso,
  });

  return _jsonOut({
    ok: true,
    version: CONFIG.APP_VERSION,
    user_id: String(userId || ''),
    user_tab: sheet.getName(),
    added: res.added,
    updated: res.updated,
    total_active: res.total_active,
    public_hash: res.public_hash,
  });
}

function _deleteWordFromUserSheet_(sheet, key) {
  if (!sheet) return { deleted: false, deletedCount: 0, remaining: [] };
  var userRows = _readUserTabVocab(sheet);
  var deletedCount = 0;
  for (var i = userRows.length - 1; i >= 0; i--) {
    if (userRows[i].hanzi_key === key && userRows[i]._rowIndex) {
      sheet.deleteRow(userRows[i]._rowIndex);
      deletedCount++;
    }
  }
  SpreadsheetApp.flush();
  var remaining = _readUserTabVocab(sheet);
  return { deleted: deletedCount > 0, deletedCount: deletedCount, remaining: remaining };
}

function _handleDeleteWord_(sheets, ctx, rawWord, nowIso) {
  var key = _normalizeKey(rawWord);
  if (!key) {
    return _jsonOut({ ok: false, error: 'MISSING_WORD_TO_DELETE' });
  }

  var normEmail = _normalizeEmail_(ctx.email);
  if (normEmail) {
    var prov = ensurePersonalSpreadsheet_(sheets.ss, normEmail, ctx.syncKey, ctx.recoveryCode, true);
    if (!prov.ok) {
      return _jsonOut({ ok: false, error: prov.error });
    }
    var delPersonal = _deleteWordFromUserSheet_(prov.sheet, key);
    return _jsonOut({
      ok: true,
      version: CONFIG.APP_VERSION,
      storage_mode: prov.storageMode,
      deleted: delPersonal.deleted,
      deleted_count: delPersonal.deletedCount,
      word: key,
      user_tab: prov.tabName,
      total_active: delPersonal.remaining.length,
      public_hash: _computeHash(delPersonal.remaining),
    });
  }

  var tabName = _sanitizeUserTabName_(ctx.userId, ctx.sheetTab);
  if (tabName) {
    var userSheet = sheets.ss.getSheetByName(tabName);
    if (!userSheet) {
      return _jsonOut({
        ok: true,
        deleted: false,
        word: key,
        user_tab: tabName,
        total_active: 0,
      });
    }
    var delTab = _deleteWordFromUserSheet_(userSheet, key);
    return _jsonOut({
      ok: true,
      deleted: delTab.deleted,
      deleted_count: delTab.deletedCount,
      word: key,
      user_tab: tabName,
      total_active: delTab.remaining.length,
      public_hash: _computeHash(delTab.remaining),
    });
  }

  // Legacy default Vocab_Alibaba deletion
  var existing = _readAllVocab(sheets.vocab);
  var deletedLegacy = 0;
  for (var j = existing.length - 1; j >= 0; j--) {
    if (existing[j].hanzi_key === key && existing[j]._rowIndex) {
      sheets.vocab.deleteRow(existing[j]._rowIndex);
      deletedLegacy++;
    }
  }
  SpreadsheetApp.flush();
  var remainingLegacy = _readAllVocab(sheets.vocab);
  var activeLegacy = remainingLegacy.filter(function (w) { return String(w.status || 'active') !== 'archived'; }).length;
  var hash = _computeHash(remainingLegacy);
  _updateMeta(sheets.meta, { total_active_words: activeLegacy, public_hash: hash, last_sync_at: nowIso });
  try { syncDriveDocNow(remainingLegacy); } catch (_e) {}

  return _jsonOut({
    ok: true,
    deleted: deletedLegacy > 0,
    deleted_count: deletedLegacy,
    word: key,
    user_tab: CONFIG.SHEET_VOCAB,
    total_active: activeLegacy,
    public_hash: hash,
  });
}

function _applyReviewBatchToUserSheetV7_(sheet, updates, nowIso) {
  if (!sheet || !Array.isArray(updates) || updates.length === 0) {
    return { applied: 0, list: sheet ? _readUserTabVocab(sheet) : [] };
  }
  _ensureHeadersV7_(sheet);
  var existing = _readUserTabVocab(sheet);
  var byKey = {};
  existing.forEach(function (w) { byKey[w.hanzi_key] = w; });
  var applied = 0;

  updates.forEach(function (u) {
    var key = _normalizeKey(u.hanzi_key || u.hanzi);
    var prev = byKey[key];
    if (!prev || !prev._rowIndex) return;
    var next = Object.assign({}, prev, {
      srs_ease: u.srs_ease !== undefined ? Number(u.srs_ease) : prev.srs_ease,
      srs_interval_days: u.srs_interval_days !== undefined ? Number(u.srs_interval_days) : prev.srs_interval_days,
      srs_reps: u.srs_reps !== undefined ? Number(u.srs_reps) : prev.srs_reps,
      srs_lapses: u.srs_lapses !== undefined ? Number(u.srs_lapses) : prev.srs_lapses,
      srs_due_at: u.srs_due_at || prev.srs_due_at,
      mastery_score: u.mastery_score !== undefined ? Number(u.mastery_score) : prev.mastery_score,
      updated_at: nowIso,
    });
    sheet.getRange(prev._rowIndex, 1, 1, USER_SHEET_HEADERS_V7.length).setValues([
      _entryToUserSheetRowV7_(next, nowIso),
    ]);
    applied++;
  });
  SpreadsheetApp.flush();
  return { applied: applied, list: _readUserTabVocab(sheet) };
}

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'ping').toLowerCase();
    const pin = params.pin || '';
    if (!_verifyPin(pin)) {
      return _jsonOut({ ok: false, error: 'UNAUTHORIZED_PIN' });
    }

    const sheets = _getSheets();
    const ctx = {
      userId: String(params.user_id || '').trim(),
      sheetTab: String(params.sheet_tab || '').trim(),
      email: String(params.email || '').trim(),
      syncKey: String(params.sync_key || '').trim(),
      recoveryCode: String(params.recovery_code || '').trim(),
      mode: String(params.mode || '').trim(),
    };

    if (action === 'pull' || action === 'list') {
      return _handlePull_(sheets, ctx);
    }

    if (action === 'ping' || action === 'health') {
      return _handlePing_(sheets, ctx);
    }

    return _handlePing_(sheets, ctx);
  } catch (err) {
    return _jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return _jsonOut({ ok: false, error: 'LOCK_BUSY_RETRY_LATER' });
  }
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    if (!_verifyPin(body.pin)) {
      return _jsonOut({ ok: false, error: 'UNAUTHORIZED_PIN' });
    }

    const action = String(body.action || 'upsert').toLowerCase();
    const sheets = _getSheets();
    const nowIso = new Date().toISOString();
    const ctx = {
      userId: String(body.user_id || '').trim(),
      sheetTab: String(body.sheet_tab || '').trim(),
      email: String(body.email || '').trim(),
      syncKey: String(body.sync_key || '').trim(),
      recoveryCode: String(body.recovery_code || '').trim(),
      mode: String(body.mode || '').trim(),
    };

    if (action === 'ping' || action === 'health') {
      return _handlePing_(sheets, ctx);
    }

    if (action === 'pull' || action === 'list') {
      return _handlePull_(sheets, ctx);
    }

    if (action === 'delete' || action === 'remove') {
      return _handleDeleteWord_(sheets, ctx, body.word || body.hanzi_key || body.hanzi, nowIso);
    }

    if (action === 'upsert' || action === 'sync_upsert') {
      const incoming = Array.isArray(body.words) ? body.words : [];
      if (incoming.length === 0) {
        return _jsonOut({ ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' });
      }

      // v7 Hardened Personal Sheet path when valid `email` is provided
      const normEmail = _normalizeEmail_(ctx.email);
      if (normEmail) {
        const prov = ensurePersonalSpreadsheet_(sheets.ss, normEmail, ctx.syncKey, ctx.recoveryCode, false);
        if (!prov.ok) {
          return _jsonOut({ ok: false, error: prov.error });
        }
        const upRes = _upsertIntoUserSheetV7_(prov.sheet, incoming, body.source || 'hancidian_v7', nowIso);
        _updateMeta(sheets.meta, {
          last_user_sync_tab: prov.tabName,
          last_user_sync_at: nowIso,
        });
        return _jsonOut({
          ok: true,
          version: CONFIG.APP_VERSION,
          storage_mode: prov.storageMode,
          user_tab: prov.tabName,
          added: upRes.added,
          updated: upRes.updated,
          total_active: upRes.total_active,
          public_hash: upRes.public_hash,
        });
      }

      // Per-user dedicated tab path when `user_id` or `sheet_tab` is present (v5.8 backward compatible)
      if (ctx.userId || ctx.sheetTab) {
        return _handleUserTabUpsert_(sheets, ctx.userId, ctx.sheetTab, incoming, body.source || 'hancidian_v7', nowIso);
      }

      // Legacy default Vocab_Alibaba path (100% backward compatible)
      const colCount = _ensureLegacyNoteHeader(sheets.vocab);
      const existing = _readAllVocab(sheets.vocab);
      const byKey = {};
      existing.forEach(function (w) { byKey[w.hanzi_key] = w; });

      let added = 0;
      let updated = 0;
      const newRows = [];

      incoming.forEach(function (rawW) {
        const key = _normalizeKey(rawW.hanzi_key || rawW.hanzi || rawW.word);
        if (!key) return;
        const prev = byKey[key];
        const hasNote = Object.prototype.hasOwnProperty.call(rawW, 'note');
        const noteVal = hasNote ? String(rawW.note !== null && rawW.note !== undefined ? rawW.note : '').trim() : '';

        if (!prev) {
          const rowObj = {
            hanzi_key: key,
            hanzi: key,
            traditional: _normalizeKey(rawW.traditional || ''),
            pinyin: String(rawW.pinyin || '').trim(),
            pinyin_plain: String(rawW.pinyin_plain || '').trim(),
            meaning_vi: String(rawW.meaning_vi || rawW.meaning || '').trim(),
            pos: String(rawW.pos || '').trim(),
            example_cn: String(rawW.example_cn || '').trim(),
            example_vi: String(rawW.example_vi || '').trim(),
            notebook: String(rawW.notebook || body.notebook || CONFIG.DEFAULT_NOTEBOOK).trim(),
            source: String(rawW.source || body.source || 'sync').trim(),
            added_at: String(rawW.added_at || nowIso),
            updated_at: nowIso,
            status: 'active',
            srs_ease: 2.5,
            srs_interval_days: 0,
            srs_reps: 0,
            srs_lapses: 0,
            srs_due_at: nowIso,
            last_reviewed_at: '',
            mastery_score: 0,
            note: noteVal,
          };
          byKey[key] = rowObj;
          newRows.push(VOCAB_HEADERS.slice(0, colCount).map(function (h) { return rowObj[h]; }));
          added++;
        } else {
          const next = Object.assign({}, prev, {
            traditional: _normalizeKey(rawW.traditional || '') || prev.traditional,
            pinyin: String(rawW.pinyin || '').trim() || prev.pinyin,
            pinyin_plain: String(rawW.pinyin_plain || '').trim() || prev.pinyin_plain,
            meaning_vi: String(rawW.meaning_vi || rawW.meaning || '').trim() || prev.meaning_vi,
            pos: String(rawW.pos || '').trim() || prev.pos,
            example_cn: String(rawW.example_cn || '').trim() || prev.example_cn,
            example_vi: String(rawW.example_vi || '').trim() || prev.example_vi,
            note: hasNote ? noteVal : (prev.note || ''),
            updated_at: nowIso,
          });
          const changed =
            next.pinyin !== prev.pinyin ||
            next.meaning_vi !== prev.meaning_vi ||
            next.example_cn !== prev.example_cn ||
            next.traditional !== prev.traditional ||
            next.note !== (prev.note || '');
          if (changed && prev._rowIndex) {
            const rowArr = VOCAB_HEADERS.slice(0, colCount).map(function (h) { return next[h]; });
            sheets.vocab.getRange(prev._rowIndex, 1, 1, colCount).setValues([rowArr]);
            byKey[key] = next;
            updated++;
          }
        }
      });

      if (newRows.length > 0) {
        const startRow = sheets.vocab.getLastRow() + 1;
        sheets.vocab.getRange(startRow, 1, newRows.length, colCount).setValues(newRows);
      }
      SpreadsheetApp.flush();

      const freshList = _readAllVocab(sheets.vocab);
      const activeCount = freshList.filter(function (w) { return String(w.status || 'active') !== 'archived'; }).length;
      const hash = _computeHash(freshList);
      _updateMeta(sheets.meta, {
        total_active_words: activeCount,
        public_hash: hash,
        last_sync_at: nowIso,
      });

      let docSynced = false;
      try {
        syncDriveDocNow(freshList);
        docSynced = true;
      } catch (_docErr) {
        docSynced = false;
      }

      return _jsonOut({
        ok: true,
        user_tab: CONFIG.SHEET_VOCAB,
        added: added,
        updated: updated,
        total_active: activeCount,
        public_hash: hash,
        drive_doc_synced: docSynced,
        drive_doc_url: 'https://docs.google.com/document/d/' + CONFIG.DRIVE_DOC_ID + '/edit',
      });
    }

    if (action === 'review_batch') {
      const updates = Array.isArray(body.updates) ? body.updates : [];
      const normEmailRev = _normalizeEmail_(ctx.email);
      if (normEmailRev) {
        const provRev = ensurePersonalSpreadsheet_(sheets.ss, normEmailRev, ctx.syncKey, ctx.recoveryCode, false);
        if (!provRev.ok) {
          return _jsonOut({ ok: false, error: provRev.error });
        }
        const revRes = _applyReviewBatchToUserSheetV7_(provRev.sheet, updates, nowIso);
        return _jsonOut({
          ok: true,
          version: CONFIG.APP_VERSION,
          storage_mode: provRev.storageMode,
          user_tab: provRev.tabName,
          applied: revRes.applied,
          public_hash: _computeHash(revRes.list),
        });
      }

      var targetTabName = _sanitizeUserTabName_(ctx.userId, ctx.sheetTab);
      if (targetTabName) {
        var uSheet = sheets.ss.getSheetByName(targetTabName);
        if (uSheet && updates.length > 0) {
          var tabRev = _applyReviewBatchToUserSheetV7_(uSheet, updates, nowIso);
          return _jsonOut({
            ok: true,
            user_tab: targetTabName,
            applied: tabRev.applied,
            public_hash: _computeHash(tabRev.list),
          });
        }
      }

      let applied = 0;
      const colCount = _ensureLegacyNoteHeader(sheets.vocab);
      const existing = _readAllVocab(sheets.vocab);
      const byKey = {};
      existing.forEach(function (w) { byKey[w.hanzi_key] = w; });

      updates.forEach(function (u) {
        const key = _normalizeKey(u.hanzi_key || u.hanzi);
        const prev = byKey[key];
        if (!prev || !prev._rowIndex) return;
        const next = Object.assign({}, prev, {
          srs_ease: u.srs_ease !== undefined ? u.srs_ease : prev.srs_ease,
          srs_interval_days: u.srs_interval_days !== undefined ? u.srs_interval_days : prev.srs_interval_days,
          srs_reps: u.srs_reps !== undefined ? u.srs_reps : prev.srs_reps,
          srs_lapses: u.srs_lapses !== undefined ? u.srs_lapses : prev.srs_lapses,
          srs_due_at: u.srs_due_at || prev.srs_due_at,
          last_reviewed_at: u.last_reviewed_at || nowIso,
          mastery_score: u.mastery_score !== undefined ? u.mastery_score : prev.mastery_score,
          updated_at: nowIso,
        });
        sheets.vocab.getRange(prev._rowIndex, 1, 1, colCount).setValues([
          VOCAB_HEADERS.slice(0, colCount).map(function (h) { return next[h]; }),
        ]);
        applied++;
      });

      if (body.study_log && sheets.logs) {
        const lg = body.study_log;
        sheets.logs.appendRow([
          String(lg.session_id || ('sess_' + Date.now())),
          String(lg.timestamp || nowIso),
          String(lg.mode || 'mixed_4_skills'),
          String(lg.notebook || CONFIG.DEFAULT_NOTEBOOK),
          JSON.stringify(lg.words_practiced || []),
          Number(lg.total_questions) || 0,
          Number(lg.correct_count) || 0,
          Number(lg.score_pct) || 0,
          JSON.stringify(lg.mistakes || []),
          String(lg.ai_feedback_summary || '').slice(0, 600),
        ]);
      }
      SpreadsheetApp.flush();

      const freshList = _readAllVocab(sheets.vocab);
      const hash = _computeHash(freshList);
      _updateMeta(sheets.meta, { public_hash: hash, last_review_at: nowIso });
      try { syncDriveDocNow(freshList); } catch (_e) {}

      return _jsonOut({ ok: true, applied: applied, public_hash: hash });
    }

    return _jsonOut({ ok: false, error: 'UNKNOWN_ACTION:' + action });
  } catch (err) {
    return _jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Trigger handler for manual edits in Google Sheet -> keeps Gemini Google Doc synced.
 */
function onSheetChangeSyncDoc() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    syncDriveDocNow();
  } finally {
    lock.releaseLock();
  }
}
