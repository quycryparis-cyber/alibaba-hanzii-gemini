import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
} from '../src/services/dict_engine.js';
import {
  buildWordPracticePackV3,
  generateRandomExerciseVariant,
  buildRandomCatalogDrill,
  buildRelatedWordsPack,
  classifyPosProfile,
} from '../src/services/procedural_exercise_engine.js';
import {
  POS_PROFILES,
  V3_EXTRA_DRILL_TYPES,
  validatePracticePackV3,
} from '../src/core/v3_contracts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');

const meta = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'meta.json'), 'utf8'));
const searchIndex = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'search_index.json'), 'utf8'));
const searchIndexExt = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'search_index_ext.json'), 'utf8'));
const curatedRich = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'curated_rich.json'), 'utf8'));
const radicals = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'radicals.json'), 'utf8'));
const s2tMap = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 's2t_map.json'), 'utf8'));
const shard00 = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'shards', '00.json'), 'utf8'));

function hydrateV3Dictionary() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta,
    searchIndex,
    searchIndexExt,
    curatedRich,
    radicals,
    s2tMap,
    shards: { '00': shard00 },
  });
}

function measurePackDiffRatio(packA, packB) {
  let total = 0;
  let diff = 0;
  for (let i = 0; i < 10; i += 1) {
    total += 1;
    if (packA.examples[i]?.cn !== packB.examples[i]?.cn) diff += 1;
    total += 1;
    const qa = packA.mc_quizzes[i];
    const qb = packB.mc_quizzes[i];
    if (`${qa.question_vi}|${qa.sentence_cn}|${qa.options.join('|')}` !== `${qb.question_vi}|${qb.sentence_cn}|${qb.options.join('|')}`) {
      diff += 1;
    }
    total += 1;
    if (packA.translation_drills[i]?.reference_cn !== packB.translation_drills[i]?.reference_cn) {
      diff += 1;
    }
  }
  for (let i = 0; i < 4; i += 1) {
    total += 1;
    if (
      packA.word_order_puzzles[i]?.target_cn !== packB.word_order_puzzles[i]?.target_cn ||
      packA.word_order_puzzles[i]?.tokens_shuffled.join('|') !== packB.word_order_puzzles[i]?.tokens_shuffled.join('|')
    ) {
      diff += 1;
    }
  }
  const va = packA.variants;
  const vb = packB.variants;
  total += 5;
  if (JSON.stringify(va.true_false) !== JSON.stringify(vb.true_false)) diff += 1;
  if (JSON.stringify(va.matching_4x4?.pairs) !== JSON.stringify(vb.matching_4x4?.pairs) ||
      JSON.stringify(va.matching_4x4?.shuffled_vi) !== JSON.stringify(vb.matching_4x4?.shuffled_vi)) diff += 1;
  if (JSON.stringify(va.spot_error) !== JSON.stringify(vb.spot_error)) diff += 1;
  if (JSON.stringify(va.audio_quiz) !== JSON.stringify(vb.audio_quiz)) diff += 1;
  if (JSON.stringify(va.image_guess?.options) !== JSON.stringify(vb.image_guess?.options)) diff += 1;

  return diff / total;
}

function extractSvgTextContent(svg) {
  const parts = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(svg)) !== null) parts.push(m[1]);
  return parts.join(' ');
}

test('v3.1 buildWordPracticePackV3 produces exact 10/10/10/4 + 5 extra drill families on curated, shard & ext words', () => {
  hydrateV3Dictionary();

  const shardWords = Object.values(shard00).filter((e) => !curatedRich[e.w]).slice(0, 6);
  const extWords = [searchIndexExt[0], searchIndexExt[12000], searchIndexExt[23999]].map(([w, py, hv, vi]) => ({
    w, py, hv, vi,
  }));
  const testEntries = [
    curatedRich['肚子'],
    curatedRich['缝'],
    curatedRich['阿里巴巴'],
    curatedRich['供应商'],
    ...shardWords,
    ...extWords,
  ];

  for (const entry of testEntries) {
    const pack = buildWordPracticePackV3(entry, { seed: 0 });
    const validation = validatePracticePackV3(pack);
    assert.equal(validation.ok, true, `Validation failed for ${entry.w}: ${validation.errors.join('; ')}`);
    assert.equal(pack.examples.length, 10, `${entry.w}: expected 10 examples`);
    assert.equal(pack.mc_quizzes.length, 10, `${entry.w}: expected 10 mc_quizzes`);
    assert.equal(pack.translation_drills.length, 10, `${entry.w}: expected 10 translation_drills`);
    assert.equal(pack.word_order_puzzles.length, 4, `${entry.w}: expected 4 word_order_puzzles`);

    for (const q of pack.mc_quizzes) {
      assert.equal(q.options.length, 4);
      assert.equal(new Set(q.options).size, 4, `${entry.w} MC options must be unique`);
      assert.ok(q.options.includes(q.answer), `${entry.w} MC options must include answer`);
    }

    for (const puz of pack.word_order_puzzles) {
      assert.ok(puz.tokens_answer.length >= 4 && puz.tokens_answer.length <= 7);
      assert.ok(puz.tokens_answer.includes(pack.w), `${entry.w} puzzle must keep headword intact`);
      assert.notEqual(puz.tokens_shuffled.join(''), puz.tokens_answer.join(''));
    }

    const extraTypes = new Set(pack.extra_drills.map((d) => d.type));
    for (const reqType of V3_EXTRA_DRILL_TYPES) {
      assert.ok(extraTypes.has(reqType), `${entry.w} missing extra drill type ${reqType}`);
    }
    assert.equal(pack.variants.matching_4x4.pairs.length, 4);
    assert.ok(typeof pack.tr === 'string' && pack.tr.length > 0);
  }
});

test('v3.2 Multi-seed 0-AI variation: seed=0 vs seed=42 vs seed=999 differs >= 80% and stays deterministic', () => {
  hydrateV3Dictionary();

  const words = [
    curatedRich['阿里巴巴'],
    curatedRich['供应商'],
    curatedRich['采购'],
    curatedRich['学习'],
    curatedRich['肚子'],
    ...Object.values(shard00).slice(0, 15),
  ];

  let ratio0vs42 = 0;
  let ratio0vs999 = 0;
  let ratio42vs999 = 0;

  for (const entry of words) {
    const p0 = buildWordPracticePackV3(entry, { seed: 0, includeVisualCard: false, includeRelatedChain: false });
    const p0Repeat = buildWordPracticePackV3(entry, { seed: 0, includeVisualCard: false, includeRelatedChain: false });
    assert.deepEqual(p0, p0Repeat, `Same seed=0 must be deterministic for ${entry.w}`);

    const p42 = generateRandomExerciseVariant(entry, 42, { includeVisualCard: false, includeRelatedChain: false });
    const p999 = generateRandomExerciseVariant(entry, 999, { includeVisualCard: false, includeRelatedChain: false });

    assert.equal(validatePracticePackV3(p42).ok, true);
    assert.equal(validatePracticePackV3(p999).ok, true);
    assert.notEqual(p0.seed_code, p42.seed_code);
    assert.notEqual(p42.seed_code, p999.seed_code);

    ratio0vs42 += measurePackDiffRatio(p0, p42);
    ratio0vs999 += measurePackDiffRatio(p0, p999);
    ratio42vs999 += measurePackDiffRatio(p42, p999);
  }

  const avg0vs42 = (ratio0vs42 / words.length) * 100;
  const avg0vs999 = (ratio0vs999 / words.length) * 100;
  const avg42vs999 = (ratio42vs999 / words.length) * 100;

  assert.ok(avg0vs42 >= 80, `Expected seed=0 vs 42 diff >= 80%, got ${avg0vs42.toFixed(2)}%`);
  assert.ok(avg0vs999 >= 80, `Expected seed=0 vs 999 diff >= 80%, got ${avg0vs999.toFixed(2)}%`);
  assert.ok(avg42vs999 >= 80, `Expected seed=42 vs 999 diff >= 80%, got ${avg42vs999.toFixed(2)}%`);
});

test('v3.3 classifyPosProfile categorizes diverse dictionary profiles accurately', () => {
  hydrateV3Dictionary();

  assert.equal(classifyPosProfile({ w: '阿里巴巴', vi: 'tập đoàn Alibaba Trung Quốc' }), POS_PROFILES.PROPER_GEO_NAME);
  assert.equal(classifyPosProfile({ w: '张', vi: 'họ người Trung Quốc; họ Trương' }), POS_PROFILES.PROPER_SURNAME);
  assert.equal(classifyPosProfile({ w: '爲', vi: 'biến thể cũ của 为' }), POS_PROFILES.SEE_ALSO_ARCHAIC);
  assert.equal(classifyPosProfile({ w: '但是', vi: 'nhưng, tuy nhiên', pos_defs: [{ pos: 'Liên từ', items: [] }] }), POS_PROFILES.FUNCTION_WORD);
  assert.equal(classifyPosProfile({ w: '一举两得', vi: 'nhất cử lưỡng tiện', pos_defs: [{ pos: 'Thành ngữ', items: [] }] }), POS_PROFILES.IDIOM_4CHAR);
  assert.equal(classifyPosProfile({ w: '个', vi: 'lượng từ dùng chung', pos_defs: [{ pos: 'Lượng từ', items: [] }] }), POS_PROFILES.MEASURE_WORD);
  assert.equal(classifyPosProfile({ w: '采购', vi: 'thu mua hàng hóa' }), POS_PROFILES.VERB_ACTION);
  assert.equal(classifyPosProfile({ w: '方便', vi: 'thuận tiện, tiện lợi' }), POS_PROFILES.ADJ_STATE);
});

test('v3.4 buildRandomCatalogDrill generates mixed & single-mode drills quickly across 72k catalog', () => {
  hydrateV3Dictionary();

  const t0 = performance.now();
  const mixed = buildRandomCatalogDrill({ seed: 2026, mode: 'mixed', count: 8 });
  const elapsed = performance.now() - t0;

  assert.ok(elapsed < 150, `buildRandomCatalogDrill took ${elapsed.toFixed(2)}ms`);
  assert.equal(mixed.selected_words.length, 8);
  assert.ok(mixed.mc_quizzes.length === 8);
  assert.ok(mixed.translation_drills.length >= 4);
  assert.ok(mixed.word_order_puzzles.length >= 2);
  assert.ok(mixed.true_false.length >= 2);
  assert.ok(mixed.matching_4x4 && mixed.matching_4x4.pairs.length === 4);
  assert.ok(mixed.spot_error.length >= 2);
  assert.ok(mixed.audio_quiz.length >= 2);
  assert.ok(mixed.image_guess && mixed.image_guess.blind_clue_svg.startsWith('<svg'));
  assert.ok(mixed.items.length >= 12);

  // Reproducibility & mode filtering
  const mixedRepeat = buildRandomCatalogDrill({ seed: 2026, mode: 'mixed', count: 8 });
  assert.deepEqual(mixed.selected_words, mixedRepeat.selected_words);

  const mcOnly = buildRandomCatalogDrill({ seed: 555, mode: 'mc', count: 6 });
  assert.equal(mcOnly.items.length, 6);
  assert.ok(mcOnly.items.every((it) => it.kind === 'mc'));

  const matchingOnly = buildRandomCatalogDrill({ seed: 555, mode: 'matching', count: 6 });
  assert.equal(matchingOnly.items.length, 1);
  assert.equal(matchingOnly.items[0].kind, 'matching_4x4');
});

test('v3.5 buildRelatedWordsPack links root word with related compounds/synonyms into chain drills', () => {
  hydrateV3Dictionary();

  const relPack = buildRelatedWordsPack(curatedRich['供应商'], [], { seed: 101 });
  assert.equal(relPack.root_word.w, '供应商');
  assert.equal(relPack.root_word.tr, '供應商');
  assert.ok(relPack.related_words.length >= 3, 'Expected >= 3 related words');
  assert.ok(relPack.related_words.every((r) => r.w !== '供应商' && r.tr && r.py));
  assert.ok(relPack.chain_mc_quizzes.length >= 4);
  assert.ok(relPack.chain_translation_drills.length >= 3);
  assert.equal(relPack.chain_matching_4x4.pairs.length, 4);
});

test('v3.6 blind_clue_svg never leaks headword w/tr/py and sanitizes XSS payloads safely', () => {
  hydrateV3Dictionary();

  for (const key of ['肚子', '缝', '阿里巴巴', '供应商', '采购', '学习']) {
    const pack = buildWordPracticePackV3(curatedRich[key], { seed: 0, includeVisualCard: true });
    const blindSvg = pack.variants.image_guess.blind_clue_svg;
    assert.ok(blindSvg.startsWith('<svg') && blindSvg.endsWith('</svg>'));
    assert.equal(blindSvg.includes(pack.w), false, `blind_clue_svg leaked w="${pack.w}"`);
    assert.equal(blindSvg.includes(pack.tr), false, `blind_clue_svg leaked tr="${pack.tr}"`);
    const textContent = extractSvgTextContent(blindSvg).toLowerCase();
    assert.equal(textContent.includes(pack.py.toLowerCase()), false, `blind_clue_svg leaked py="${pack.py}"`);
  }

  // XSS sanitization test
  const malicious = buildWordPracticePackV3({
    w: '<script>alert("xss")</script>',
    py: 'è<img src=x onerror="alert(1)">',
    hv: 'A<B>&C',
    vi: '<script>evil()</script> <img src=x onerror=alert(1)> nghĩa kiểm thử',
  });
  for (const svg of [
    malicious.visual_card.illustration_svg,
    malicious.visual_card.decomp_svg,
    malicious.visual_card.blind_clue_svg,
    malicious.variants.image_guess.blind_clue_svg,
  ]) {
    assert.equal(/<\s*script\b/i.test(svg), false, 'SVG must not contain raw <script>');
    assert.equal(/<\s*img\b/i.test(svg), false, 'SVG must not contain raw <img>');
    assert.equal(/<[a-zA-Z][^>]*\bon\w+\s*=/i.test(svg), false, 'SVG tags must not contain event handler attributes');
    assert.equal(/javascript:/i.test(svg), false, 'SVG must not contain javascript: URI');
  }
  assert.equal(/\bonerror\s*=/i.test(malicious.variants.image_guess.blind_clue_svg), false, 'blind_clue_svg strips HTML completely');
});
