import test from 'node:test';
import assert from 'node:assert/strict';

import {
  exportVocabToHanziiCsv,
  parseImportPayload,
  splitPinyinAndSino,
  entryToSheetRow,
  sheetRowToEntry,
} from '../src/core/vocab_schema.js';

test('Hanzii CSV: UTF-8 BOM, combined Pinyin [SINO-VI], semicolon Excel CSV, HTML tags & STT column', () => {
  // 1. Standard Hanzii CSV with UTF-8 BOM & [ HÁN VIỆT ]
  const bomCsv = '\uFEFF"word","pinyin","mean"\n"不","bù [ BẤT ]","Không"\n"会","huì [ HỘI ]","Sẽ, biết làm"';
  const r1 = parseImportPayload(bomCsv, { notebook: 'alibaba', source: 'hanzii_csv' });
  assert.equal(r1.detected_format, 'csv_header');
  assert.equal(r1.entries.length, 2);
  assert.equal(r1.entries[0].hanzi, '不');
  assert.equal(r1.entries[0].pinyin, 'bù');
  assert.equal(r1.entries[0].sino_vi, 'BẤT');
  assert.equal(r1.entries[0].meaning_vi, 'Không');

  // Verify round-trip through 21-col Google Sheet recovers sino_vi cleanly
  const row = entryToSheetRow(r1.entries[0]);
  const restored = sheetRowToEntry(row);
  assert.equal(restored.sino_vi, 'BẤT');

  // 2. Semicolon Excel CSV with explicit Hán Việt column and HTML <br> tags
  const semiCsv = 'Từ vựng;Phiên âm;Hán Việt;Nghĩa\n供应商;gōngyìngshāng;cung ứng thương;Nhà cung cấp<br>Đối tác nguồn hàng';
  const r2 = parseImportPayload(semiCsv, { notebook: 'alibaba' });
  assert.equal(r2.detected_format, 'csv_semicolon_header');
  assert.equal(r2.entries.length, 1);
  assert.equal(r2.entries[0].sino_vi, 'CUNG ỨNG THƯƠNG');
  assert.equal(r2.entries[0].meaning_vi, 'Nhà cung cấp; Đối tác nguồn hàng');

  // 3. Headerless CSV with leading STT column (1, 2, 3...)
  const sttCsv = '1,阿里巴巴,ālǐbābā,Sàn Alibaba\n2,采购,cǎigòu,Thu mua';
  const r3 = parseImportPayload(sttCsv, { notebook: 'alibaba' });
  assert.equal(r3.entries.length, 2);
  assert.equal(r3.entries[0].hanzi, '阿里巴巴');
  assert.equal(r3.entries[0].pinyin, 'ālǐbābā');
  assert.equal(r3.entries[0].meaning_vi, 'Sàn Alibaba');

  // 4. Export back to Hanzii CSV & re-import losslessly
  const exported = exportVocabToHanziiCsv(r1.entries);
  assert.ok(exported.startsWith('\uFEFF'));
  const reimported = parseImportPayload(exported);
  assert.equal(reimported.entries.length, 2);
  assert.equal(reimported.entries[1].sino_vi, 'HỘI');

  // 5. splitPinyinAndSino helper
  assert.deepEqual(splitPinyinAndSino('le [ LIỄU ]'), { pinyin: 'le', sino_vi: 'LIỄU' });
});
