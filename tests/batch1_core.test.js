import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VOCAB_SHEET_HEADERS,
  normalizeHanziKey,
  stripPinyinTones,
  parseImportPayload,
  mergeVocabLists,
  entryToSheetRow,
  sheetRowToEntry,
} from '../src/core/vocab_schema.js';
import {
  reviewWord,
  selectStudyBatch,
  buildGeminiContextBundle,
  renderGeminiDriveDoc,
} from '../src/core/srs_engine.js';
import {
  buildGeminiExercisePrompt,
  validateGeminiExercises,
  generateOfflineFallbackExercises,
} from '../src/core/gemini_guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Tier-1 Parser: Hanzii CSV with quoted commas, TSV, JSON, and Mobile Quick-Paste', () => {
  const csv = [
    'Word,Pinyin,Mean,Example',
    '阿里巴巴,ālǐbābā,"Alibaba, sàn thương mại điện tử",我们在阿里巴巴采购商品。',
    '供应商,gōngyìngshāng,nhà cung cấp,这位供应商很靠谱。',
    '供应商,gōngyìngshāng,trùng lặp phải gộp,',
  ].join('\n');

  const resCsv = parseImportPayload(csv, { notebook: 'alibaba', source: 'hanzii_csv' });
  assert.equal(resCsv.detected_format, 'csv_header');
  assert.equal(resCsv.entries.length, 2);
  assert.equal(resCsv.entries[0].hanzi_key, '阿里巴巴');
  assert.equal(resCsv.entries[0].pinyin_plain, 'alibaba');
  assert.match(resCsv.entries[0].meaning_vi, /sàn thương mại/);

  const mobileText = [
    '采购 - cǎigòu - thu mua hàng hóa',
    '报价 (bàojià): báo giá sản phẩm',
    '发货：giao hàng',
    '物流',
    'not-a-chinese-line',
  ].join('\n');

  const resTxt = parseImportPayload(mobileText, { notebook: 'alibaba', source: 'mobile_quick' });
  assert.equal(resTxt.detected_format, 'plain_text');
  assert.equal(resTxt.entries.length, 4);
  assert.equal(resTxt.rejected.length, 1);
  assert.equal(resTxt.entries.find((e) => e.hanzi === '采购').meaning_vi, 'thu mua hàng hóa');
  assert.equal(resTxt.entries.find((e) => e.hanzi === '报价').pinyin, 'bàojià');
  assert.equal(resTxt.entries.find((e) => e.hanzi === '物流').hanzi_key, '物流');
});

test('Zero-Wipe Additive Merger preserves 100% SRS progress and blocks empty overwrites', () => {
  const existing = [
    {
      hanzi_key: '供应商',
      hanzi: '供应商',
      pinyin: 'gōngyìngshāng',
      meaning_vi: 'nhà cung cấp',
      notebook: 'alibaba',
      srs_ease: 2.25,
      srs_interval_days: 7,
      srs_reps: 3,
      srs_lapses: 1,
      mastery_score: 74,
      added_at: '2026-12-01T00:00:00.000Z',
    },
  ];

  // Empty payload MUST be rejected by Zero-Wipe guard
  const blocked = mergeVocabLists(existing, []);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.aborted_reason, 'ZERO_WIPE_GUARD_EMPTY_INCOMING');
  assert.equal(blocked.merged.length, 1);

  // Re-syncing existing word + 1 new word MUST preserve SRS progress
  const res = mergeVocabLists(existing, [
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp', example_cn: '找新的供应商' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.stats.added, 1);
  assert.equal(res.stats.updated, 1);
  assert.equal(res.stats.total_active, 2);

  const oldKept = res.merged.find((w) => w.hanzi_key === '供应商');
  assert.equal(oldKept.srs_reps, 3);
  assert.equal(oldKept.srs_lapses, 1);
  assert.equal(oldKept.mastery_score, 74);
  assert.equal(oldKept.example_cn, '找新的供应商');

  // Round-trip Google Sheet row conversion
  const row = entryToSheetRow(oldKept);
  assert.equal(row.length, VOCAB_SHEET_HEADERS.length);
  const restored = sheetRowToEntry(row);
  assert.equal(restored.hanzi_key, '供应商');
  assert.equal(restored.mastery_score, 74);
});

test('Tier-2 Anti-Forgetting SRS & Smart Bundler stays < 1,500 tokens on 300-word alibaba notebook', () => {
  const nowMs = Date.parse('2026-12-30T04:00:00.000Z');
  const vocab300 = [];

  // 280 older mastered words
  for (let i = 0; i < 280; i += 1) {
    const ch = String.fromCharCode(0x4e00 + i);
    vocab300.push({
      hanzi_key: `${ch}词`,
      hanzi: `${ch}词`,
      pinyin: `ci${i}`,
      meaning_vi: `nghĩa cũ số ${i}`,
      notebook: 'alibaba',
      status: 'active',
      added_at: new Date(nowMs - 30 * 86400000).toISOString(),
      srs_reps: 5,
      srs_lapses: 0,
      srs_due_at: new Date(nowMs + 10 * 86400000).toISOString(),
      last_reviewed_at: new Date(nowMs - (i + 1) * 3600000).toISOString(),
      mastery_score: 90,
    });
  }

  // 5 brand-new words added 1 hour ago
  const newWords = ['阿里巴巴', '采购', '打样', '清关', '集装箱'];
  newWords.forEach((h) => {
    vocab300.push({
      hanzi_key: h,
      hanzi: h,
      pinyin: 'test',
      meaning_vi: `từ mới ${h}`,
      notebook: 'alibaba',
      status: 'active',
      added_at: new Date(nowMs - 3600000).toISOString(),
      srs_reps: 0,
      srs_lapses: 0,
      srs_due_at: new Date(nowMs).toISOString(),
      mastery_score: 0,
    });
  });

  // 5 weak/lapsed words
  const weakWords = ['发票', '提单', '信用证', '关税', '退货'];
  weakWords.forEach((h) => {
    vocab300.push({
      hanzi_key: h,
      hanzi: h,
      pinyin: 'weak',
      meaning_vi: `từ hay quên ${h}`,
      notebook: 'alibaba',
      status: 'active',
      added_at: new Date(nowMs - 14 * 86400000).toISOString(),
      srs_reps: 2,
      srs_lapses: 3,
      srs_due_at: new Date(nowMs - 86400000).toISOString(),
      mastery_score: 25,
    });
  });

  const bundle = buildGeminiContextBundle(vocab300, { count: 15, nowMs });
  assert.equal(bundle.total_active_in_notebook, 290);
  assert.equal(bundle.selected_count, 15);
  assert.ok(bundle.estimated_tokens < 1500, `Expected < 1500 tokens, got ${bundle.estimated_tokens}`);

  // All 5 brand-new words & all 5 weak words MUST be selected!
  for (const h of newWords) {
    assert.ok(bundle.allowed_hanzi.includes(h), `Missing brand-new word ${h}`);
  }
  for (const h of weakWords) {
    assert.ok(bundle.allowed_hanzi.includes(h), `Missing weak word ${h}`);
  }

  // SM-2 review updates
  const forgotten = reviewWord(vocab300[0], 0, nowMs);
  assert.equal(forgotten.srs_lapses, 1);
  assert.equal(forgotten.srs_reps, 0);
  assert.ok(forgotten.mastery_score < vocab300[0].mastery_score);

  const good = reviewWord(vocab300[280], 2, nowMs);
  assert.equal(good.srs_reps, 1);
  assert.equal(good.srs_interval_days, 1);
  assert.ok(good.mastery_score > 0);

  // Google Doc live snapshot rendering
  const docText = renderGeminiDriveDoc(vocab300, { nowMs });
  assert.match(docText, /1\. TU MOI THEM GAN DAY \(5 tu\)/);
  assert.match(docText, /阿里巴巴/);
  assert.match(docText, /发票/);
});

test('Tier-2 Fail-Closed Gemini Guardrail catches out-of-notebook hallucinations & provides Offline Fallback', () => {
  const bundle = buildGeminiContextBundle([
    { hanzi_key: '采购', hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua', notebook: 'alibaba', status: 'active' },
    { hanzi_key: '样品', hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu', notebook: 'alibaba', status: 'active' },
    { hanzi_key: '报价', hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá', notebook: 'alibaba', status: 'active' },
  ]);

  const prompt = buildGeminiExercisePrompt(bundle);
  assert.match(prompt, /target_hanzi/);
  assert.match(prompt, /采购/);

  // Hallucinated word "太空船" must be caught fail-closed
  const hallucinated = '```json\n' + JSON.stringify({
    title: 'Test',
    vocab_quizzes: [
      { target_hanzi: '采购', question_vi: 'Q1', options: ['thu mua', 'bán'], answer: 'thu mua' },
      { target_hanzi: '太空船', question_vi: 'Q2', options: ['tàu vũ trụ', 'xe'], answer: 'tàu vũ trụ' },
    ],
    memory_prompts: [{ target_hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' }],
    writing_tasks: [{ target_hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' }],
  }) + '\n```';

  const checkBad = validateGeminiExercises(hallucinated, bundle.allowed_hanzi);
  assert.equal(checkBad.ok, false);
  assert.deepEqual(checkBad.out_of_notebook_words, ['太空船']);
  assert.equal(checkBad.sanitized.vocab_quizzes.length, 1);

  // Offline Tier-1 fallback generates complete 4-skill study set
  const offline = generateOfflineFallbackExercises(bundle);
  assert.equal(offline.fallback_offline, true);
  assert.equal(offline.vocab_quizzes.length, 3);
  assert.equal(offline.writing_tasks.length, 3);
  assert.ok(offline.speaking_roleplay && offline.speaking_roleplay.target_words.length === 3);

  const checkOffline = validateGeminiExercises(offline, bundle.allowed_hanzi);
  assert.equal(checkOffline.ok, true);
});

test('Batch 1 Infrastructure & Security Invariants: Extension manifest + Apps Script Code.gs', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'chrome-extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.host_permissions.includes('https://hanzii.net/*'));

  const gas = fs.readFileSync(path.join(ROOT, 'apps-script/Code.gs'), 'utf8');
  assert.match(gas, /1cmlvzcckKDgjZDlbRiE9uhsJbcM5XZJw9I5CxxS-IhM/);
  assert.match(gas, /1Xbk-K7298WVJjtRrkHNms5F8soP2PfrrbbJppLczAu8/);
  assert.match(gas, /tryLock\(25000\)/);
  assert.match(gas, /ZERO_WIPE_GUARD_EMPTY_INCOMING/);
  assert.equal(gas.includes('tryLock(0)'), false, 'Apps Script must NEVER use tryLock(0)');

  assert.equal(normalizeHanziKey('  阿里巴巴 \u200B '), '阿里巴巴');
  assert.equal(stripPinyinTones('cǎigòu'), 'caigou');
});
