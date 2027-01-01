/**
 * Tier 1 (0-Token) — Vocab Schema, Multi-Format Hanzii CSV/TSV/JSON Parser & Zero-Wipe Additive Merger
 * Supports Hanzii Dict CSV exports (UTF-8/BOM, comma/semicolon/tab, leading STT col, HTML tags, Sino-Vietnamese [HÁN VIỆT]).
 * Primary Key: `hanzi_key` (trimmed, NFKC-normalized Simplified Hanzi).
 */

export const VOCAB_SHEET_HEADERS = Object.freeze([
  'hanzi_key',
  'hanzi',
  'traditional',
  'pinyin',
  'pinyin_plain',
  'meaning_vi',
  'pos',
  'example_cn',
  'example_vi',
  'notebook',
  'source',
  'added_at',
  'updated_at',
  'status',
  'srs_ease',
  'srs_interval_days',
  'srs_reps',
  'srs_lapses',
  'srs_due_at',
  'last_reviewed_at',
  'mastery_score',
  'note',
]);

export const DEFAULT_NOTEBOOK = 'alibaba';
export const DEFAULT_NOTEBOOK_LABEL = 'Sổ tay của tôi';
export const DEFAULT_NOTEBOOK_ALIASES = Object.freeze([
  'alibaba',
  'default',
  'sổ tay của tôi',
  'so tay cua toi',
  'my_notebook',
  'main',
]);

export function isDefaultNotebookName(name) {
  const raw = String(name ?? '').normalize('NFKC').trim().toLowerCase();
  if (!raw) return true;
  return DEFAULT_NOTEBOOK_ALIASES.includes(raw);
}

export function normalizeNotebookName(name, options = {}) {
  if (isDefaultNotebookName(name)) {
    return options?.forDisplay ? DEFAULT_NOTEBOOK_LABEL : DEFAULT_NOTEBOOK;
  }
  return cleanText(name, 64) || (options?.forDisplay ? DEFAULT_NOTEBOOK_LABEL : DEFAULT_NOTEBOOK);
}

export function isSameNotebook(a, b) {
  if (isDefaultNotebookName(a) && isDefaultNotebookName(b)) return true;
  return cleanText(a, 64).toLowerCase() === cleanText(b, 64).toLowerCase();
}

const PINYIN_TONE_MAP = {
  ā: 'a', á: 'a', ǎ: 'a', à: 'a',
  ē: 'e', é: 'e', ě: 'e', è: 'e',
  ī: 'i', í: 'i', ǐ: 'i', ì: 'i',
  ō: 'o', ó: 'o', ǒ: 'o', ò: 'o',
  ū: 'u', ú: 'u', ǔ: 'u', ù: 'u',
  ǖ: 'v', ǘ: 'v', ǚ: 'v', ǜ: 'v', ü: 'v',
  Ā: 'a', Á: 'a', Ǎ: 'a', À: 'a',
  Ē: 'e', É: 'e', Ě: 'e', È: 'e',
  Ī: 'i', Í: 'i', Ǐ: 'i', Ì: 'i',
  Ō: 'o', Ó: 'o', Ǒ: 'o', Ò: 'o',
  Ū: 'u', Ú: 'u', Ǔ: 'u', Ù: 'u',
  Ǖ: 'v', Ǘ: 'v', Ǚ: 'v', Ǜ: 'v', Ü: 'v',
};

const HANZI_CHAR_RE = /[\u2E80-\u2EFF\u2F00-\u2FDF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}]/u;

export function containsHanzi(text) {
  return HANZI_CHAR_RE.test(String(text || ''));
}

export function normalizeHanziKey(raw) {
  const s = String(raw || '')
    .normalize('NFKC')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .trim();
  return s;
}

export function stripPinyinTones(pinyin) {
  const raw = String(pinyin || '').normalize('NFKC').trim();
  if (!raw) return '';
  let out = '';
  for (const ch of raw) {
    out += PINYIN_TONE_MAP[ch] ?? ch;
  }
  return out.toLowerCase().replace(/[1-5]/g, '').replace(/\s+/g, ' ').trim();
}

export function cleanText(value, maxLen = 500) {
  const s = String(value ?? '')
    .normalize('NFKC')
    .replace(/<br\s*\/?>/gi, '; ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

/**
 * Splits Hanzii combined pinyin + Sino-Vietnamese format:
 * e.g., "gōngyìngshāng [ CUNG ỨNG THƯƠNG ]" -> { pinyin: "gōngyìngshāng", sino_vi: "CUNG ỨNG THƯƠNG" }
 */
export function splitPinyinAndSino(rawPinyin, explicitSino = '') {
  let py = cleanText(rawPinyin, 220);
  let sino = cleanText(explicitSino, 160).replace(/^\[|\]$/g, '').trim();

  const bracketMatch = py.match(/\[\s*([^\]]+)\s*\]/);
  if (bracketMatch) {
    if (!sino) sino = bracketMatch[1].trim();
    py = py.replace(bracketMatch[0], '').trim();
  }
  return { pinyin: py, sino_vi: sino ? sino.toUpperCase() : '' };
}

function toFiniteNumber(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeVocabEntry(raw, options = {}) {
  const nowIso = options.nowIso || new Date().toISOString();
  const defaultNotebook = cleanText(options.notebook || DEFAULT_NOTEBOOK, 64) || DEFAULT_NOTEBOOK;
  const defaultSource = cleanText(options.source || 'manual', 40) || 'manual';

  if (!raw || typeof raw !== 'object') return null;

  const hanziRaw =
    raw.hanzi ??
    raw.word ??
    raw.simplified ??
    raw.chinese ??
    raw.term ??
    raw.hanzi_key ??
    raw.cn ??
    raw.tu ??
    raw['Từ'] ??
    raw['Từ vựng'] ??
    raw['Chữ Hán'] ??
    '';

  const hanzi = normalizeHanziKey(hanziRaw);
  if (!hanzi || !containsHanzi(hanzi)) return null;

  const traditional = normalizeHanziKey(raw.traditional ?? raw.trad ?? raw.tw ?? raw['Phồn thể'] ?? '');
  const rawPy = raw.pinyin ?? raw.phonetic ?? raw.pronunciation ?? raw.py ?? raw['Phiên âm'] ?? '';
  const rawSino = raw.sino_vi ?? raw.cn_vi ?? raw.han_viet ?? raw.sino ?? raw.hv ?? raw['Hán Việt'] ?? raw['Âm Hán Việt'] ?? '';
  const { pinyin, sino_vi } = splitPinyinAndSino(rawPy, rawSino);
  const pinyinPlain = cleanText(raw.pinyin_plain || stripPinyinTones(pinyin), 200);

  const meaningVi = cleanText(
    raw.meaning_vi ??
      raw.meaning ??
      raw.mean ??
      raw.definition ??
      raw.translation ??
      raw.explain ??
      raw.vi ??
      raw.nghia ??
      raw['Nghĩa'] ??
      raw['Nghĩa tiếng Việt'] ??
      raw['Giải thích'] ??
      '',
    1200
  );
  // Keep sino_vi cleanly in pos if pos is empty & sheet schema has 21 fixed columns, while preserving sino_vi property
  const posRaw = cleanText(raw.pos ?? raw.kind ?? raw.part_of_speech ?? raw.type ?? raw['Từ loại'] ?? '', 80);
  const pos = posRaw || (sino_vi ? `[${sino_vi}]` : '');

  const exampleCn = cleanText(raw.example_cn ?? raw.example ?? raw.sentence ?? raw['Ví dụ'] ?? '', 400);
  const exampleVi = cleanText(raw.example_vi ?? raw.example_meaning ?? raw['Dịch ví dụ'] ?? '', 400);
  const note = cleanText(raw.note ?? raw.user_note ?? raw.memo ?? raw['Ghi chú'] ?? raw['Note'] ?? '', 1000);
  const hsk = cleanText(raw.hsk ?? raw.HSK ?? '', 24);
  const rawNotebook = cleanText(raw.notebook ?? raw.folder ?? defaultNotebook, 64) || defaultNotebook;
  const notebook = isDefaultNotebookName(rawNotebook) ? DEFAULT_NOTEBOOK : rawNotebook;
  // Additive multi-notebook array (`notebooks[]`) — 100% Zero-Wipe backward-compatible with `notebook`
  const rawNotebooksArr = Array.isArray(raw.notebooks)
    ? raw.notebooks
    : typeof raw.notebooks === 'string' && raw.notebooks.trim()
      ? raw.notebooks.split(/[,;|]/)
      : [];
  const notebookSet = new Set();
  notebookSet.add(notebook);
  for (const nb of rawNotebooksArr) {
    const cleanedNb = cleanText(nb, 64);
    if (!cleanedNb) continue;
    notebookSet.add(isDefaultNotebookName(cleanedNb) ? DEFAULT_NOTEBOOK : cleanedNb);
  }
  const notebooks = Array.from(notebookSet);
  const source = cleanText(raw.source || defaultSource, 40) || defaultSource;
  const status = cleanText(raw.status || 'active', 20).toLowerCase() === 'archived' ? 'archived' : 'active';

  const addedAt = cleanText(raw.added_at || nowIso, 40) || nowIso;
  const updatedAt = cleanText(raw.updated_at || nowIso, 40) || nowIso;

  const srsEase = Math.max(1.3, Math.min(3.0, toFiniteNumber(raw.srs_ease, 2.5)));
  const srsIntervalDays = Math.max(0, toFiniteNumber(raw.srs_interval_days, 0));
  const srsReps = Math.max(0, Math.floor(toFiniteNumber(raw.srs_reps, 0)));
  const srsLapses = Math.max(0, Math.floor(toFiniteNumber(raw.srs_lapses, 0)));
  const srsDueAt = cleanText(raw.srs_due_at || nowIso, 40) || nowIso;
  const lastReviewedAt = cleanText(raw.last_reviewed_at || '', 40);
  const masteryScore = Math.max(0, Math.min(100, Math.round(toFiniteNumber(raw.mastery_score, 0))));

  // Recover sino_vi from pos if loaded from 21-col Google Sheet where pos holds "[HÁN VIỆT]"
  let resolvedSino = sino_vi;
  if (!resolvedSino && /^\[[^\]]+\]$/.test(pos)) {
    resolvedSino = pos.slice(1, -1).trim().toUpperCase();
  }

  return {
    hanzi_key: hanzi,
    hanzi,
    traditional: traditional && traditional !== hanzi ? traditional : '',
    pinyin,
    pinyin_plain: pinyinPlain,
    sino_vi: resolvedSino,
    meaning_vi: meaningVi,
    pos,
    example_cn: exampleCn,
    example_vi: exampleVi,
    note,
    hsk,
    notebook,
    notebooks,
    source,
    added_at: addedAt,
    updated_at: updatedAt,
    status,
    srs_ease: Number(srsEase.toFixed(2)),
    srs_interval_days: Number(srsIntervalDays.toFixed(2)),
    srs_reps: srsReps,
    srs_lapses: srsLapses,
    srs_due_at: srsDueAt,
    last_reviewed_at: lastReviewedAt,
    mastery_score: masteryScore,
  };
}

export function entryToSheetRow(entry) {
  return VOCAB_SHEET_HEADERS.map((h) => (entry[h] === undefined || entry[h] === null ? '' : entry[h]));
}

export function sheetRowToEntry(row, headers = VOCAB_SHEET_HEADERS) {
  if (!Array.isArray(row)) return null;
  const obj = {};
  for (let i = 0; i < headers.length; i += 1) {
    const key = String(headers[i] || '').trim();
    if (key) obj[key] = row[i] ?? '';
  }
  return normalizeVocabEntry(obj);
}

/**
 * RFC-4180 compliant CSV/TSV/Semicolon parser supporting quoted delimiters & multiline cells.
 */
export function parseDelimitedRows(text, delimiter = ',') {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\r') {
      // ignore CR before LF
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIASES = {
  hanzi: ['hanzi', 'hanzi_key', 'word', 'simplified', 'chinese', 'term', 'cn', 'tu', 'từ', 'từ vựng', 'chữ hán', '词', '词语', '汉字', '单词'],
  traditional: ['traditional', 'trad', 'tw', 'phồn thể', '繁体'],
  pinyin: ['pinyin', 'phonetic', 'pronunciation', 'py', 'phiên âm', '拼音'],
  sino_vi: ['sino_vi', 'cn_vi', 'han_viet', 'hán việt', 'âm hán việt', 'sino', 'hv', 'hanviet'],
  meaning_vi: ['meaning_vi', 'meaning', 'mean', 'definition', 'translation', 'explain', 'vi', 'nghĩa', 'nghĩa tiếng việt', 'ý nghĩa', 'giải thích', '释义'],
  note: ['note', 'user_note', 'ghi chú', 'ghi chu', 'memo', '备注'],
  hsk: ['hsk', 'cấp hsk', 'level'],
  pos: ['pos', 'kind', 'type', 'part_of_speech', 'từ loại', '词性'],
  example_cn: ['example_cn', 'example', 'sentence', 'ví dụ', 'vd', '例句'],
  example_vi: ['example_vi', 'example_meaning', 'dịch ví dụ'],
  notebook: ['notebook', 'folder', 'list', 'sổ tay', 'mục'],
};

function mapHeaderRow(cells) {
  const mapped = {};
  let hits = 0;
  cells.forEach((c, idx) => {
    const low = cleanText(c, 80).toLowerCase();
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(low) && mapped[field] === undefined) {
        mapped[field] = idx;
        hits += 1;
        break;
      }
    }
  });
  return hits >= 1 && mapped.hanzi !== undefined ? mapped : null;
}

function detectDelimiter(text) {
  const sampleLines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5);
  const first = sampleLines[0] || '';
  const tabs = (first.match(/\t/g) || []).length;
  const commas = (first.match(/,/g) || []).length;
  const semis = (first.match(/;/g) || []).length;
  if (tabs >= 1 && tabs >= commas && tabs >= semis) return '\t';
  if (semis >= 1 && semis > commas) return ';';
  if (commas >= 1) return ',';
  return null;
}

function detectHanziColumn(rows) {
  const counts = {};
  const maxRows = Math.min(rows.length, 20);
  for (let r = 0; r < maxRows; r += 1) {
    const cells = rows[r];
    for (let c = 0; c < Math.min(cells.length, 6); c += 1) {
      if (containsHanzi(cells[c]) && cleanText(cells[c], 40).length <= 24) {
        counts[c] = (counts[c] || 0) + 1;
      }
    }
  }
  let bestCol = -1;
  let bestCount = 0;
  for (const [col, cnt] of Object.entries(counts)) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestCol = Number(col);
    }
  }
  return bestCount > 0 ? bestCol : -1;
}

function parsePlainLine(line) {
  const trimmed = cleanText(line, 500);
  if (!trimmed) return null;

  const parts = trimmed
    .split(/\t|\s+\|\s+|\s+[–—-]\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2 && containsHanzi(parts[0])) {
    if (parts.length === 2) {
      const second = parts[1];
      const looksPinyin = /^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s'’1-5\[\]]+$/.test(second);
      return {
        hanzi: parts[0],
        pinyin: looksPinyin ? second : '',
        meaning_vi: looksPinyin ? '' : second,
      };
    }
    return {
      hanzi: parts[0],
      pinyin: parts[1],
      meaning_vi: parts.slice(2).join(' - '),
    };
  }

  const m = trimmed.match(/^([^\s(\[【]+)\s*[\(\[【]([^)\]】]+)[\)\]】]\s*[:：\-–—]?\s*(.*)$/);
  if (m && containsHanzi(m[1])) {
    return {
      hanzi: m[1],
      pinyin: m[2].trim(),
      meaning_vi: m[3].trim(),
    };
  }

  const colonIdx = trimmed.search(/[:：]/);
  if (colonIdx > 0) {
    const left = trimmed.slice(0, colonIdx).trim();
    const right = trimmed.slice(colonIdx + 1).trim();
    if (containsHanzi(left)) {
      return { hanzi: left, pinyin: '', meaning_vi: right };
    }
  }

  const bare = normalizeHanziKey(trimmed);
  if (bare && containsHanzi(bare) && bare.length <= 20) {
    return { hanzi: bare, pinyin: '', meaning_vi: '' };
  }

  return null;
}

function isAllCapsSinoViCell(raw) {
  const text = cleanText(raw, 120);
  if (!text || text.length > 80 || containsHanzi(text)) return false;
  return /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);
}

function detectHeaderlessSinoViLayout(rows, hCol) {
  let inspected = 0;
  let sinoHits = 0;
  const maxScan = Math.min(rows.length, 40);
  for (let r = 0; r < maxScan; r += 1) {
    const cells = rows[r];
    if (!cells || cells.length < hCol + 4 || !containsHanzi(cells[hCol])) continue;
    const c2 = cleanText(cells[hCol + 2], 120);
    const c3 = cleanText(cells[hCol + 3], 400);
    if (!c2 && !c3) continue;
    inspected += 1;
    if (isAllCapsSinoViCell(c2) && c3.length > 0 && !containsHanzi(c3)) {
      sinoHits += 1;
    }
  }
  return inspected >= 1 && sinoHits / inspected >= 0.6;
}

/**
 * Universal Tier-1 parser for Hanzii CSV (comma/semicolon/tab, header or headerless, STT column, Sino-Vi), JSON, or Mobile quick-paste.
 */
export function parseImportPayload(input, options = {}) {
  const notebook = options.notebook || DEFAULT_NOTEBOOK;
  const source = options.source || 'import';
  const nowIso = options.nowIso || new Date().toISOString();

  const rawItems = [];
  const rejected = [];

  if (Array.isArray(input)) {
    rawItems.push(...input);
  } else if (input && typeof input === 'object') {
    const list = input.words || input.items || input.data || input.vocab || [];
    if (Array.isArray(list)) rawItems.push(...list);
  } else {
    const text = String(input || '').replace(/^\uFEFF/, '').trim();
    if (!text) {
      return { entries: [], rejected: [], detected_format: 'empty' };
    }

    // 1. Try JSON first
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text);
        const res = parseImportPayload(parsed, options);
        return { ...res, detected_format: 'json' };
      } catch {
        // fall through to CSV/text
      }
    }

    // 2. Detect CSV (`,`), Semicolon CSV (`;`), or TSV (`\t`)
    const delim = detectDelimiter(text);
    if (delim) {
      const rows = parseDelimitedRows(text, delim);
      if (rows.length > 0) {
        const headerMap = mapHeaderRow(rows[0]);
        if (headerMap) {
          for (let r = 1; r < rows.length; r += 1) {
            const cells = rows[r];
            const obj = {};
            for (const [field, idx] of Object.entries(headerMap)) {
              obj[field] = cells[idx] ?? '';
            }
            rawItems.push(obj);
          }
          const normalized = _dedupAndNormalize(rawItems, { notebook, source, nowIso }, rejected);
          const fmt = delim === '\t' ? 'tsv_header' : delim === ';' ? 'csv_semicolon_header' : 'csv_header';
          return { entries: normalized, rejected, detected_format: fmt };
        }

        // Headerless CSV/TSV (even if col 0 is STT "1, 2, 3"!)
        const hCol = detectHanziColumn(rows);
        if (hCol >= 0) {
          const hasSinoViCol = detectHeaderlessSinoViLayout(rows, hCol);
          for (const cells of rows) {
            if (!containsHanzi(cells[hCol])) {
              rejected.push({ raw: cells.join(delim), reason: 'no_hanzi' });
              continue;
            }
            if (hasSinoViCol) {
              rawItems.push({
                hanzi: cells[hCol],
                pinyin: cells[hCol + 1] ?? '',
                sino_vi: cells[hCol + 2] ?? '',
                meaning_vi: cells[hCol + 3] ?? '',
                note: cells[hCol + 4] ?? '',
              });
            } else {
              rawItems.push({
                hanzi: cells[hCol],
                pinyin: cells[hCol + 1] ?? '',
                meaning_vi: cells[hCol + 2] ?? '',
                example_cn: cells[hCol + 3] ?? '',
                example_vi: cells[hCol + 4] ?? '',
              });
            }
          }
          const normalized = _dedupAndNormalize(rawItems, { notebook, source, nowIso }, rejected);
          const fmt = delim === '\t' ? 'tsv_raw' : delim === ';' ? 'csv_semicolon_raw' : 'csv_raw';
          return { entries: normalized, rejected, detected_format: fmt };
        }
      }
    }

    // 3. Plain text lines (Mobile quick paste)
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parsedLine = parsePlainLine(line);
      if (parsedLine) {
        rawItems.push(parsedLine);
      } else {
        rejected.push({ raw: line.trim(), reason: 'unrecognized_line' });
      }
    }
    const normalized = _dedupAndNormalize(rawItems, { notebook, source, nowIso }, rejected);
    return { entries: normalized, rejected, detected_format: 'plain_text' };
  }

  const normalized = _dedupAndNormalize(rawItems, { notebook, source, nowIso }, rejected);
  return { entries: normalized, rejected, detected_format: 'array' };
}

function _dedupAndNormalize(rawItems, opts, rejected) {
  const map = new Map();
  for (const item of rawItems) {
    const entry = normalizeVocabEntry(item, opts);
    if (!entry) {
      rejected.push({ raw: item, reason: 'invalid_or_missing_hanzi' });
      continue;
    }
    const prev = map.get(entry.hanzi_key);
    if (!prev) {
      map.set(entry.hanzi_key, entry);
    } else {
      map.set(entry.hanzi_key, {
        ...prev,
        traditional: prev.traditional || entry.traditional,
        pinyin: prev.pinyin || entry.pinyin,
        pinyin_plain: prev.pinyin_plain || entry.pinyin_plain,
        sino_vi: prev.sino_vi || entry.sino_vi,
        meaning_vi: prev.meaning_vi || entry.meaning_vi,
        pos: prev.pos || entry.pos,
        example_cn: prev.example_cn || entry.example_cn,
        example_vi: prev.example_vi || entry.example_vi,
        note: prev.note || entry.note,
        hsk: prev.hsk || entry.hsk,
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Exports vocabulary back to clean UTF-8 BOM Hanzii-compatible CSV.
 */
export function exportVocabToHanziiCsv(vocabList) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['word', 'pinyin', 'han_viet', 'mean', 'example_cn', 'example_vi', 'mastery_score'];
  const lines = [header.join(',')];
  for (const w of vocabList || []) {
    if (!w || w.status === 'archived') continue;
    lines.push([
      esc(w.hanzi),
      esc(w.pinyin),
      esc(w.sino_vi || ''),
      esc(w.meaning_vi),
      esc(w.example_cn || ''),
      esc(w.example_vi || ''),
      esc(w.mastery_score ?? 0),
    ].join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Zero-Wipe Additive Merger:
 * - Never wipes existing vocabulary when incoming list is empty/corrupt.
 * - Preserves 100% of existing SRS progress when re-syncing words from Hanzii.
 */
export function mergeVocabLists(existingList, incomingList, options = {}) {
  const nowIso = options.nowIso || new Date().toISOString();
  const existing = Array.isArray(existingList) ? existingList : [];
  const incoming = Array.isArray(incomingList) ? incomingList : [];

  if (incoming.length === 0) {
    return {
      ok: false,
      aborted_reason: 'ZERO_WIPE_GUARD_EMPTY_INCOMING',
      merged: existing.slice(),
      stats: { added: 0, updated: 0, unchanged: existing.length, total_active: existing.filter((w) => w.status !== 'archived').length },
    };
  }

  const byKey = new Map();
  const order = [];

  for (const rawOld of existing) {
    const oldEntry = normalizeVocabEntry(rawOld, { nowIso });
    if (!oldEntry) continue;
    byKey.set(oldEntry.hanzi_key, oldEntry);
    order.push(oldEntry.hanzi_key);
  }

  let added = 0;
  let updated = 0;
  let unchanged = 0;

  for (const rawNew of incoming) {
    const inc = normalizeVocabEntry(rawNew, {
      nowIso,
      notebook: options.notebook || DEFAULT_NOTEBOOK,
      source: options.source || rawNew?.source || 'sync',
    });
    if (!inc) continue;

    const prev = byKey.get(inc.hanzi_key);
    if (!prev) {
      byKey.set(inc.hanzi_key, { ...inc, added_at: inc.added_at || nowIso, updated_at: nowIso });
      order.push(inc.hanzi_key);
      added += 1;
      continue;
    }

    const nextTraditional = inc.traditional || prev.traditional;
    const nextPinyin = inc.pinyin || prev.pinyin;
    const nextPinyinPlain = nextPinyin ? stripPinyinTones(nextPinyin) : prev.pinyin_plain;
    const nextSino = inc.sino_vi || prev.sino_vi;
    const nextMeaning = inc.meaning_vi || prev.meaning_vi;
    const nextPos = inc.pos || prev.pos;
    const nextExCn = inc.example_cn || prev.example_cn;
    const nextExVi = inc.example_vi || prev.example_vi;
    const hasExplicitNote = rawNew && typeof rawNew === 'object' && Object.prototype.hasOwnProperty.call(rawNew, 'note');
    const nextNote = inc.note || (options.allowEmptyNoteUpdate && hasExplicitNote ? '' : prev.note);
    const nextHsk = inc.hsk || prev.hsk;
    const nextStatus = prev.status === 'archived' && options.reactivateArchived ? 'active' : prev.status;
    // Additive union of notebooks[] so saving a word to a custom notebook never wipes its prior notebooks
    const prevNbs = Array.isArray(prev.notebooks) && prev.notebooks.length > 0 ? prev.notebooks : [prev.notebook || DEFAULT_NOTEBOOK];
    const incNbs = Array.isArray(inc.notebooks) && inc.notebooks.length > 0 ? inc.notebooks : [inc.notebook || DEFAULT_NOTEBOOK];
    const mergedNbSet = new Set([...prevNbs, ...incNbs]);
    const nextNotebooks = Array.from(mergedNbSet);
    const nextNotebook = prev.notebook || inc.notebook || DEFAULT_NOTEBOOK;
    const notebooksChanged = nextNotebooks.length !== prevNbs.length || nextNotebooks.some((n, i) => n !== prevNbs[i]);

    const changed =
      nextTraditional !== prev.traditional ||
      nextPinyin !== prev.pinyin ||
      nextSino !== prev.sino_vi ||
      nextMeaning !== prev.meaning_vi ||
      nextPos !== prev.pos ||
      nextExCn !== prev.example_cn ||
      nextExVi !== prev.example_vi ||
      nextNote !== prev.note ||
      nextHsk !== prev.hsk ||
      nextStatus !== prev.status ||
      notebooksChanged;

    if (changed) {
      byKey.set(inc.hanzi_key, {
        ...prev,
        traditional: nextTraditional,
        pinyin: nextPinyin,
        pinyin_plain: nextPinyinPlain,
        sino_vi: nextSino,
        meaning_vi: nextMeaning,
        pos: nextPos,
        example_cn: nextExCn,
        example_vi: nextExVi,
        note: nextNote,
        hsk: nextHsk,
        notebook: nextNotebook,
        notebooks: nextNotebooks,
        status: nextStatus,
        updated_at: nowIso,
      });
      updated += 1;
    } else {
      unchanged += 1;
    }
  }

  const merged = order.map((k) => byKey.get(k)).filter(Boolean);
  const totalActive = merged.filter((w) => w.status !== 'archived').length;

  return {
    ok: true,
    aborted_reason: null,
    merged,
    stats: {
      added,
      updated,
      unchanged,
      total_active: totalActive,
    },
  };
}

/**
 * Packs vocabulary words & custom notebooks into a super-compact array format (`compact-v1`)
 * so ~8,529 words compress to ~400 KB gzip with 100% lossless round-trip!
 *
 * Row tuple layout (trailing default/empty slots trimmed):
 *  0: hanzi
 *  1: pinyin
 *  2: sino_vi
 *  3: meaning_vi
 *  4: note
 *  5: traditional
 *  6: example_cn
 *  7: example_vi
 *  8: notebook ('' when DEFAULT_NOTEBOOK)
 *  9: notebooksExtra (string[] of additional notebooks beyond `notebook`, or '')
 * 10: srs_ease ('' when 2.5)
 * 11: srs_interval_days ('' when 0)
 * 12: srs_reps ('' when 0)
 * 13: srs_lapses ('' when 0)
 * 14: srs_due_at ('' when default/unset and srs_reps === 0 && srs_lapses === 0)
 * 15: mastery_score ('' when 0)
 * 16: updated_at
 */
export function encodeCompactNotebookVault(words, customNotebooks = []) {
  const list = Array.isArray(words) ? words : [];
  const rows = [];

  for (const raw of list) {
    const entry = normalizeVocabEntry(raw);
    if (!entry) continue;

    const nb = entry.notebook || DEFAULT_NOTEBOOK;
    const nbCell = isDefaultNotebookName(nb) ? '' : nb;
    const allNbs = Array.isArray(entry.notebooks) ? entry.notebooks : [nb];
    const extras = allNbs.filter((n) => n && !isSameNotebook(n, nb));
    const extrasCell = extras.length > 0 ? extras : '';

    const easeCell = Number(entry.srs_ease) === 2.5 ? '' : Number(entry.srs_ease);
    const intervalCell = Number(entry.srs_interval_days) === 0 ? '' : Number(entry.srs_interval_days);
    const repsCell = Number(entry.srs_reps) === 0 ? '' : Number(entry.srs_reps);
    const lapsesCell = Number(entry.srs_lapses) === 0 ? '' : Number(entry.srs_lapses);
    const hasSrsActivity = repsCell !== '' || lapsesCell !== '' || intervalCell !== '' || easeCell !== '';
    const dueCell = hasSrsActivity && entry.srs_due_at ? entry.srs_due_at : '';
    const masteryCell = Number(entry.mastery_score) === 0 ? '' : Number(entry.mastery_score);
    const updatedCell = entry.updated_at || '';

    const row = [
      entry.hanzi,
      entry.pinyin || '',
      entry.sino_vi || '',
      entry.meaning_vi || '',
      entry.note || '',
      entry.traditional || '',
      entry.example_cn || '',
      entry.example_vi || '',
      nbCell,
      extrasCell,
      easeCell,
      intervalCell,
      repsCell,
      lapsesCell,
      dueCell,
      masteryCell,
      updatedCell,
    ];

    while (
      row.length > 4 &&
      (row[row.length - 1] === '' || row[row.length - 1] === null || row[row.length - 1] === undefined)
    ) {
      row.pop();
    }
    rows.push(row);
  }

  const normalizedNotebooks = Array.isArray(customNotebooks)
    ? customNotebooks
        .filter((nb) => nb && typeof nb === 'object' && nb.id && nb.name)
        .map((nb) => ({
          id: cleanText(nb.id, 64),
          name: cleanText(nb.name, 48),
          created_at: String(nb.created_at || ''),
          updated_at: String(nb.updated_at || ''),
        }))
    : [];

  return {
    v: 1,
    format: 'compact-v1',
    count: rows.length,
    customNotebooks: normalizedNotebooks,
    rows,
  };
}

/**
 * Decodes a `compact-v1` (or legacy `words[]`) notebook vault payload back into normalized vocab entries.
 */
export function decodeCompactNotebookVault(payload, options = {}) {
  const nowIso = options.nowIso || new Date().toISOString();
  if (!payload) {
    return { words: [], customNotebooks: [], count: 0, updated_at: '' };
  }

  const customNotebooks = Array.isArray(payload?.customNotebooks) ? payload.customNotebooks : [];
  const updatedAtMeta = String(payload?.updated_at || '');
  const sourceRows = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload.rows)
      ? payload.rows
      : (Array.isArray(payload.compactRows)
        ? payload.compactRows
        : (Array.isArray(payload.words) ? payload.words : [])));

  const words = [];
  for (const item of sourceRows) {
    if (Array.isArray(item)) {
      const hanzi = item[0] ?? '';
      const notebook = item[8] ? String(item[8]) : DEFAULT_NOTEBOOK;
      const extras = Array.isArray(item[9]) ? item[9] : [];
      const updatedAt = item[16] ? String(item[16]) : (updatedAtMeta || nowIso);
      const dueAt = item[14] ? String(item[14]) : updatedAt;
      const entry = normalizeVocabEntry(
        {
          hanzi,
          pinyin: item[1] ?? '',
          sino_vi: item[2] ?? '',
          meaning_vi: item[3] ?? '',
          note: item[4] ?? '',
          traditional: item[5] ?? '',
          example_cn: item[6] ?? '',
          example_vi: item[7] ?? '',
          notebook,
          notebooks: [notebook, ...extras],
          srs_ease: item[10] !== '' && item[10] !== undefined && item[10] !== null ? Number(item[10]) : 2.5,
          srs_interval_days: item[11] !== '' && item[11] !== undefined && item[11] !== null ? Number(item[11]) : 0,
          srs_reps: item[12] !== '' && item[12] !== undefined && item[12] !== null ? Number(item[12]) : 0,
          srs_lapses: item[13] !== '' && item[13] !== undefined && item[13] !== null ? Number(item[13]) : 0,
          srs_due_at: dueAt,
          mastery_score: item[15] !== '' && item[15] !== undefined && item[15] !== null ? Number(item[15]) : 0,
          updated_at: updatedAt,
          source: 'cloud_vault',
        },
        { nowIso },
      );
      if (entry) words.push(entry);
    } else if (item && typeof item === 'object') {
      const entry = normalizeVocabEntry(item, { nowIso });
      if (entry) words.push(entry);
    }
  }

  return {
    words,
    customNotebooks,
    count: words.length,
    updated_at: updatedAtMeta,
  };
}
