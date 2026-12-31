/**
 * HanCidian v5.0.0 — Multi-User Google Apps Script Cloud Bridge (Tab-per-User + Backward Compatible)
 * Connects:
 *   1. Master Google Sheet: Alibaba_Hanzii_Vocab_DB (ID: 1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM)
 *      - Dedicated per-user tabs: `User_<safe_id>` created automatically on first save!
 *      - Legacy tab `Vocab_Alibaba` preserved 100% when called without `user_id` / `sheet_tab`.
 *   2. Live Google Doc for Gemini Gem: Alibaba_Gemini_Live_Vocab (ID: 1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8)
 *
 * Security & Reliability Invariants (TangTocAI + Luat #8):
 *   - Strict LockService.getScriptLock().tryLock(25000) on every write (25s bounded wait, no zero-ms abort).
 *   - Zero-Wipe Guard: refuses empty sync payloads (`ZERO_WIPE_GUARD_EMPTY_INCOMING`).
 *   - Always flushes writes with SpreadsheetApp.flush() before releasing lock.
 *   - Supports `upsert` (`sync_upsert`), `delete` (`remove`), `pull` (`list`), `ping` (`health`), `review_batch`.
 */

const CONFIG = {
  SPREADSHEET_ID: '1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM',
  DRIVE_DOC_ID: '1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8',
  SHEET_VOCAB: 'Vocab_Alibaba',
  SHEET_LOGS: 'Study_Logs',
  SHEET_META: 'Sync_Meta',
  DEFAULT_NOTEBOOK: 'alibaba',
  APP_VERSION: 'v5.0.0',
};

const VOCAB_HEADERS = [
  'hanzi_key', 'hanzi', 'traditional', 'pinyin', 'pinyin_plain',
  'meaning_vi', 'pos', 'example_cn', 'example_vi', 'notebook',
  'source', 'added_at', 'updated_at', 'status', 'srs_ease',
  'srs_interval_days', 'srs_reps', 'srs_lapses', 'srs_due_at',
  'last_reviewed_at', 'mastery_score', 'note',
];

const USER_TAB_HEADERS = [
  'Word', 'Traditional', 'Pinyin', 'HanViet', 'Meaning',
  'Note', 'HSK', 'SRS_Stage', 'NextReview', 'UpdatedAt', 'Source',
];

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

/**
 * Ensures a dedicated Google Sheet tab `User_<safe_id>` exists for a given userId.
 * Automatically creates the tab with standardized headers on first save.
 */
function ensureUserSheetTab_(ss, userId, requestedTabName) {
  var tabName = _sanitizeUserTabName_(userId, requestedTabName);
  if (!tabName) {
    tabName = 'User_Guest';
  }
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.getRange(1, 1, 1, USER_TAB_HEADERS.length).setValues([USER_TAB_HEADERS]);
    sheet.getRange(1, 1, 1, USER_TAB_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  } else if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, USER_TAB_HEADERS.length).setValues([USER_TAB_HEADERS]);
    sheet.getRange(1, 1, 1, USER_TAB_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  }
  return sheet;
}

function _computeHash(rows) {
  const raw = rows.map(function (r) {
    return [
      r.hanzi_key || r.hanzi || '',
      r.pinyin || '',
      r.meaning_vi || '',
      r.note || '',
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

function _readUserTabVocab(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const lastCol = Math.max(sheet.getLastColumn(), USER_TAB_HEADERS.length);
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim(); });

  function colIdx(name, fallbackIdx) {
    var idx = headers.indexOf(name);
    return idx >= 0 ? idx : fallbackIdx;
  }

  var iWord = colIdx('Word', 0);
  var iTrad = colIdx('Traditional', 1);
  var iPy = colIdx('Pinyin', 2);
  var iHv = colIdx('HanViet', 3);
  var iMean = colIdx('Meaning', 4);
  var iNote = colIdx('Note', 5);
  var iHsk = colIdx('HSK', 6);
  var iStage = colIdx('SRS_Stage', 7);
  var iNext = colIdx('NextReview', 8);
  var iUpd = colIdx('UpdatedAt', 9);
  var iSrc = colIdx('Source', 10);

  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const key = _normalizeKey(row[iWord]);
    if (!key) continue;
    const hv = String(row[iHv] || '').trim().toUpperCase();
    const srsReps = Number(row[iStage]) || 0;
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
      srs_reps: srsReps,
      srs_due_at: String(row[iNext] || '').trim(),
      updated_at: String(row[iUpd] || '').trim(),
      source: String(row[iSrc] || 'user_tab').trim(),
      notebook: CONFIG.DEFAULT_NOTEBOOK,
      status: 'active',
      _rowIndex: i + 1,
    });
  }
  return list;
}

function _entryToUserTabRow(w, nowIso) {
  var hv = String(w.sino_vi || w.han_viet || w.hv || '').trim().toUpperCase();
  if (!hv && typeof w.pos === 'string' && /^\[[^\]]+\]$/.test(w.pos.trim())) {
    hv = w.pos.trim().slice(1, -1).trim().toUpperCase();
  }
  return [
    _normalizeKey(w.hanzi_key || w.hanzi || w.word || ''),
    _normalizeKey(w.traditional || w.tr || ''),
    String(w.pinyin || w.py || '').trim(),
    hv,
    String(w.meaning_vi || w.meaning || w.vi || '').trim(),
    String(w.note !== undefined && w.note !== null ? w.note : '').trim(),
    String(w.hsk || '').trim(),
    Number(w.srs_reps !== undefined ? w.srs_reps : (w.srs_stage || 0)) || 0,
    String(w.srs_due_at || w.next_review || nowIso),
    String(w.updated_at || nowIso),
    String(w.source || 'hancidian_v5').trim(),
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

function _handlePull_(sheets, userId, requestedTab) {
  var tabName = _sanitizeUserTabName_(userId, requestedTab);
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
      user_id: String(userId || ''),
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

function _handlePing_(sheets, userId, requestedTab) {
  var tabName = _sanitizeUserTabName_(userId, requestedTab);
  var allTabs = sheets.ss.getSheets();
  if (tabName) {
    var userSheet = sheets.ss.getSheetByName(tabName);
    var userList = userSheet ? _readUserTabVocab(userSheet) : [];
    return _jsonOut({
      ok: true,
      status: 'READY',
      version: CONFIG.APP_VERSION,
      user_id: String(userId || ''),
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

function _handleUserTabUpsert_(sheets, userId, requestedTab, incoming, source, nowIso) {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return _jsonOut({ ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' });
  }
  var sheet = ensureUserSheetTab_(sheets.ss, userId, requestedTab);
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
        srs_reps: Number(rawW.srs_reps || 0) || 0,
        srs_due_at: String(rawW.srs_due_at || nowIso),
        updated_at: nowIso,
        source: String(rawW.source || source || 'hancidian_v5').trim(),
      };
      byKey[key] = entryNew;
      newRows.push(_entryToUserTabRow(entryNew, nowIso));
      added++;
    } else {
      var nextNote = incomingHasNote ? (incomingNote || '') : prev.note;
      var next = Object.assign({}, prev, {
        traditional: _normalizeKey(rawW.traditional || rawW.tr || '') || prev.traditional,
        pinyin: String(rawW.pinyin || rawW.py || '').trim() || prev.pinyin,
        sino_vi: String(rawW.sino_vi || rawW.han_viet || rawW.hv || '').trim().toUpperCase() || prev.sino_vi,
        meaning_vi: String(rawW.meaning_vi || rawW.meaning || rawW.vi || '').trim() || prev.meaning_vi,
        note: nextNote,
        hsk: String(rawW.hsk || '').trim() || prev.hsk,
        srs_reps: rawW.srs_reps !== undefined ? Number(rawW.srs_reps) : prev.srs_reps,
        srs_due_at: String(rawW.srs_due_at || '').trim() || prev.srs_due_at,
        source: String(rawW.source || source || prev.source || 'hancidian_v5').trim(),
        updated_at: nowIso,
      });
      var changed =
        next.traditional !== prev.traditional ||
        next.pinyin !== prev.pinyin ||
        next.sino_vi !== prev.sino_vi ||
        next.meaning_vi !== prev.meaning_vi ||
        next.note !== prev.note ||
        next.hsk !== prev.hsk ||
        next.srs_reps !== prev.srs_reps ||
        next.srs_due_at !== prev.srs_due_at;
      if (changed && prev._rowIndex) {
        sheet.getRange(prev._rowIndex, 1, 1, USER_TAB_HEADERS.length).setValues([
          _entryToUserTabRow(next, nowIso),
        ]);
        byKey[key] = next;
        updated++;
      }
    }
  });

  if (newRows.length > 0) {
    var startRow = Math.max(2, sheet.getLastRow() + 1);
    sheet.getRange(startRow, 1, newRows.length, USER_TAB_HEADERS.length).setValues(newRows);
  }
  SpreadsheetApp.flush();

  var freshList = _readUserTabVocab(sheet);
  var hash = _computeHash(freshList);
  _updateMeta(sheets.meta, {
    last_user_sync_tab: sheet.getName(),
    last_user_sync_at: nowIso,
  });

  return _jsonOut({
    ok: true,
    user_id: String(userId || ''),
    user_tab: sheet.getName(),
    added: added,
    updated: updated,
    total_active: freshList.length,
    public_hash: hash,
  });
}

function _handleDeleteWord_(sheets, userId, requestedTab, rawWord, nowIso) {
  var key = _normalizeKey(rawWord);
  if (!key) {
    return _jsonOut({ ok: false, error: 'MISSING_WORD_TO_DELETE' });
  }

  var tabName = _sanitizeUserTabName_(userId, requestedTab);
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
    var userRows = _readUserTabVocab(userSheet);
    var deletedCount = 0;
    // Delete bottom-up so row indices remain valid
    for (var i = userRows.length - 1; i >= 0; i--) {
      if (userRows[i].hanzi_key === key && userRows[i]._rowIndex) {
        userSheet.deleteRow(userRows[i]._rowIndex);
        deletedCount++;
      }
    }
    SpreadsheetApp.flush();
    var remainingUser = _readUserTabVocab(userSheet);
    return _jsonOut({
      ok: true,
      deleted: deletedCount > 0,
      deleted_count: deletedCount,
      word: key,
      user_tab: tabName,
      total_active: remainingUser.length,
      public_hash: _computeHash(remainingUser),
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

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'ping').toLowerCase();
    const pin = params.pin || '';
    if (!_verifyPin(pin)) {
      return _jsonOut({ ok: false, error: 'UNAUTHORIZED_PIN' });
    }

    const sheets = _getSheets();
    const userId = params.user_id || '';
    const sheetTab = params.sheet_tab || '';

    if (action === 'pull' || action === 'list') {
      return _handlePull_(sheets, userId, sheetTab);
    }

    if (action === 'ping' || action === 'health') {
      return _handlePing_(sheets, userId, sheetTab);
    }

    return _handlePing_(sheets, userId, sheetTab);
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
    const userId = String(body.user_id || '').trim();
    const sheetTab = String(body.sheet_tab || '').trim();

    if (action === 'ping' || action === 'health') {
      return _handlePing_(sheets, userId, sheetTab);
    }

    if (action === 'pull' || action === 'list') {
      return _handlePull_(sheets, userId, sheetTab);
    }

    if (action === 'delete' || action === 'remove') {
      return _handleDeleteWord_(sheets, userId, sheetTab, body.word || body.hanzi_key || body.hanzi, nowIso);
    }

    if (action === 'upsert' || action === 'sync_upsert') {
      const incoming = Array.isArray(body.words) ? body.words : [];
      if (incoming.length === 0) {
        return _jsonOut({ ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' });
      }

      // Per-user dedicated tab path when `user_id` or `sheet_tab` is present
      if (userId || sheetTab) {
        return _handleUserTabUpsert_(sheets, userId, sheetTab, incoming, body.source || 'hancidian_v5', nowIso);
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
      var targetTabName = _sanitizeUserTabName_(userId, sheetTab);
      let applied = 0;

      if (targetTabName) {
        var uSheet = sheets.ss.getSheetByName(targetTabName);
        if (uSheet && updates.length > 0) {
          var uExisting = _readUserTabVocab(uSheet);
          var uByKey = {};
          uExisting.forEach(function (w) { uByKey[w.hanzi_key] = w; });
          updates.forEach(function (u) {
            var key = _normalizeKey(u.hanzi_key || u.hanzi);
            var prev = uByKey[key];
            if (!prev || !prev._rowIndex) return;
            var next = Object.assign({}, prev, {
              srs_reps: u.srs_reps !== undefined ? u.srs_reps : prev.srs_reps,
              srs_due_at: u.srs_due_at || prev.srs_due_at,
              updated_at: nowIso,
            });
            uSheet.getRange(prev._rowIndex, 1, 1, USER_TAB_HEADERS.length).setValues([
              _entryToUserTabRow(next, nowIso),
            ]);
            applied++;
          });
          SpreadsheetApp.flush();
          var freshU = _readUserTabVocab(uSheet);
          return _jsonOut({ ok: true, user_tab: targetTabName, applied: applied, public_hash: _computeHash(freshU) });
        }
      }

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
