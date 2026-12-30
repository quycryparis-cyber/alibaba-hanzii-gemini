/**
 * Alibaba Hanzii x Gemini — Google Apps Script Cloud Bridge (v1.0.0)
 * Connects:
 *   1. Master Google Sheet: Alibaba_Hanzii_Vocab_DB (ID: 1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM)
 *   2. Live Google Doc for Gemini Gem: Alibaba_Gemini_Live_Vocab (ID: 1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8)
 *
 * Security & Reliability Invariants (TangTocAI + Luat #8):
 *   - Strict LockService.getScriptLock().tryLock(25000) on every write (25s bounded wait, no zero-ms abort).
 *   - Zero-Wipe Guard: refuses empty sync payloads; strictly additive upsert keyed by `hanzi_key`.
 *   - Preserves 100% SRS learning progress on re-sync from Hanzii.
 *   - Auto-renders the Google Doc snapshot after every sync/review so Gemini Gem stays live-updated.
 *   - Sync PIN stored in ScriptProperties (`SYNC_PIN`), never hardcoded in client bundles.
 */

const CONFIG = {
  SPREADSHEET_ID: '1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM',
  DRIVE_DOC_ID: '1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8',
  SHEET_VOCAB: 'Vocab_Alibaba',
  SHEET_LOGS: 'Study_Logs',
  SHEET_META: 'Sync_Meta',
  DEFAULT_NOTEBOOK: 'alibaba',
  APP_VERSION: 'v1.0.0-batch1',
};

const VOCAB_HEADERS = [
  'hanzi_key', 'hanzi', 'traditional', 'pinyin', 'pinyin_plain',
  'meaning_vi', 'pos', 'example_cn', 'example_vi', 'notebook',
  'source', 'added_at', 'updated_at', 'status', 'srs_ease',
  'srs_interval_days', 'srs_reps', 'srs_lapses', 'srs_due_at',
  'last_reviewed_at', 'mastery_score',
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

function _computeHash(rows) {
  const raw = rows.map(function (r) {
    return [r.hanzi_key, r.pinyin, r.meaning_vi, r.status, r.mastery_score, r.updated_at].join('|');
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
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(1, 1, lastRow, VOCAB_HEADERS.length).getValues();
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
    obj._rowIndex = i + 1;
    list.push(obj);
  }
  return list;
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
 * Re-renders the live Google Doc (`Alibaba_Gemini_Live_Vocab`) so Gemini Gem
 * attached via "Add from Drive" always sees the freshest "alibaba" vocabulary.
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
    const ms = Number(w.mastery_score) || 0;
    const lp = Number(w.srs_lapses) || 0;
    return idx + '. ' + w.hanzi + py + mean + ' [Thuộc: ' + ms + '%' + (lp > 0 ? ', hay sai: ' + lp + ' lần' : '') + ']';
  }

  const lines = [
    'SỔ TAY TỪ VỰNG TIẾNG TRUNG: "alibaba" (ĐỒNG BỘ TỰ ĐỘNG CHO GEMINI GEM)',
    'Cập nhật lần cuối: ' + nowIso + ' | Tổng số từ đang học: ' + active.length,
    '',
    '=== HƯỚNG DẪN CHO AI GEMINI ===',
    '1. Khi chị Hướng yêu cầu ra bài tập (Từ vựng, Nói, Nhớ, Viết), CHỈ dùng các từ vựng trong tài liệu này (sổ tay "alibaba").',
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
  lines.push('=== 3. TOÀN BỘ SỔ TAY "alibaba" (' + active.length + ' từ) ===');
  if (active.length === 0) lines.push('(Sổ tay đang trống — hãy đồng bộ từ Hanzii hoặc thêm từ mới trên app)');
  else active.forEach(function (w, i) { lines.push(fmt(w, i + 1)); });

  const doc = DocumentApp.openById(CONFIG.DRIVE_DOC_ID);
  const body = doc.getBody();
  body.clear();
  body.setText(lines.join('\n'));
  doc.saveAndClose();

  return { ok: true, active_count: active.length, updated_at: nowIso };
}

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'health').toLowerCase();
    const pin = params.pin || '';
    if (!_verifyPin(pin)) {
      return _jsonOut({ ok: false, error: 'UNAUTHORIZED_PIN' });
    }

    const sheets = _getSheets();
    const list = _readAllVocab(sheets.vocab);
    const active = list.filter(function (w) { return String(w.status || 'active').toLowerCase() !== 'archived'; });

    if (action === 'list') {
      const clean = list.map(function (w) {
        const copy = Object.assign({}, w);
        delete copy._rowIndex;
        return copy;
      });
      return _jsonOut({
        ok: true,
        version: CONFIG.APP_VERSION,
        notebook: CONFIG.DEFAULT_NOTEBOOK,
        total_active: active.length,
        public_hash: _computeHash(list),
        drive_doc_url: 'https://docs.google.com/document/d/' + CONFIG.DRIVE_DOC_ID + '/edit',
        words: clean,
      });
    }

    return _jsonOut({
      ok: true,
      status: 'READY',
      version: CONFIG.APP_VERSION,
      notebook: CONFIG.DEFAULT_NOTEBOOK,
      total_active_words: active.length,
      public_hash: _computeHash(list),
      drive_doc_url: 'https://docs.google.com/document/d/' + CONFIG.DRIVE_DOC_ID + '/edit',
    });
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

    const action = String(body.action || 'sync_upsert').toLowerCase();
    const sheets = _getSheets();
    const nowIso = new Date().toISOString();

    if (action === 'sync_upsert') {
      const incoming = Array.isArray(body.words) ? body.words : [];
      if (incoming.length === 0) {
        return _jsonOut({ ok: false, error: 'ZERO_WIPE_GUARD_EMPTY_INCOMING' });
      }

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
          };
          byKey[key] = rowObj;
          newRows.push(VOCAB_HEADERS.map(function (h) { return rowObj[h]; }));
          added++;
        } else {
          // Preserve 100% SRS progress; enrich missing/richer text fields only
          const next = Object.assign({}, prev, {
            traditional: _normalizeKey(rawW.traditional || '') || prev.traditional,
            pinyin: String(rawW.pinyin || '').trim() || prev.pinyin,
            pinyin_plain: String(rawW.pinyin_plain || '').trim() || prev.pinyin_plain,
            meaning_vi: String(rawW.meaning_vi || rawW.meaning || '').trim() || prev.meaning_vi,
            pos: String(rawW.pos || '').trim() || prev.pos,
            example_cn: String(rawW.example_cn || '').trim() || prev.example_cn,
            example_vi: String(rawW.example_vi || '').trim() || prev.example_vi,
            updated_at: nowIso,
          });
          const changed =
            next.pinyin !== prev.pinyin ||
            next.meaning_vi !== prev.meaning_vi ||
            next.example_cn !== prev.example_cn ||
            next.traditional !== prev.traditional;
          if (changed && prev._rowIndex) {
            const rowArr = VOCAB_HEADERS.map(function (h) { return next[h]; });
            sheets.vocab.getRange(prev._rowIndex, 1, 1, VOCAB_HEADERS.length).setValues([rowArr]);
            byKey[key] = next;
            updated++;
          }
        }
      });

      if (newRows.length > 0) {
        const startRow = sheets.vocab.getLastRow() + 1;
        sheets.vocab.getRange(startRow, 1, newRows.length, VOCAB_HEADERS.length).setValues(newRows);
      }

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
      const existing = _readAllVocab(sheets.vocab);
      const byKey = {};
      existing.forEach(function (w) { byKey[w.hanzi_key] = w; });

      let applied = 0;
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
        sheets.vocab.getRange(prev._rowIndex, 1, 1, VOCAB_HEADERS.length).setValues([
          VOCAB_HEADERS.map(function (h) { return next[h]; }),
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
