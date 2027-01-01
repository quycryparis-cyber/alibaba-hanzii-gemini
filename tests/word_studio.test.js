import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  buildWordPracticePack,
  gradeWordOrderAttempt,
  generateToneDistractors,
} from '../src/services/word_studio_engine.js';

import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  findCompoundsForWord,
  getCuratedShowcaseWords,
  lookupWordFull,
} from '../src/services/dict_engine.js';

import { getPrebuiltHomeworkPack } from '../src/services/homework_ai.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');

// Load real dictionary assets once (read-only) for deterministic, real-data unit tests
const curatedRich = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'curated_rich.json'), 'utf8'));
const radicalsData = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'radicals.json'), 'utf8'));
const searchIndex = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'search_index.json'), 'utf8'));
const shard00 = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'shards', '00.json'), 'utf8'));

function hydrateRealDictionary() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    curatedRich,
    radicals: radicalsData,
    searchIndex,
    shards: { '00': shard00 },
  });
}

function assertValidSvgMarkup(svg, label) {
  assert.equal(typeof svg, 'string', `${label} must be a string`);
  const trimmed = svg.trim();
  assert.ok(trimmed.startsWith('<svg'), `${label} must start with <svg`);
  assert.ok(trimmed.endsWith('</svg>'), `${label} must end with </svg>`);
  assert.ok(trimmed.includes('xmlns="http://www.w3.org/2000/svg"'), `${label} must declare SVG namespace`);
}

function assertValidPracticePackSchema(pack, targetWord, label) {
  // 1. Examples (>= 3, all with non-empty cn, py, vi)
  assert.ok(Array.isArray(pack.examples), `${label}: examples must be an array`);
  assert.ok(pack.examples.length >= 3, `${label}: expected >= 3 examples, got ${pack.examples.length}`);
  for (let i = 0; i < pack.examples.length; i += 1) {
    const ex = pack.examples[i];
    assert.ok(typeof ex.cn === 'string' && ex.cn.trim().length > 0, `${label}: example[${i}].cn empty`);
    assert.ok(typeof ex.py === 'string' && ex.py.trim().length > 0, `${label}: example[${i}].py empty`);
    assert.ok(typeof ex.vi === 'string' && ex.vi.trim().length > 0, `${label}: example[${i}].vi empty`);
  }

  // 2. MC quizzes (exact 4 types, 4 distinct options, answer included)
  assert.ok(Array.isArray(pack.mc_quizzes), `${label}: mc_quizzes must be an array`);
  assert.equal(pack.mc_quizzes.length, 4, `${label}: expected 4 mc_quizzes`);
  const expectedTypes = ['meaning', 'pinyin_tone', 'fill_blank', 'measure_or_compound'];
  const actualTypes = pack.mc_quizzes.map((q) => q.type);
  assert.deepEqual(
    actualTypes,
    expectedTypes,
    `${label}: mc_quizzes must cover ${expectedTypes.join(', ')}`
  );
  for (const q of pack.mc_quizzes) {
    assert.ok(Array.isArray(q.options), `${label} (${q.type}): options must be an array`);
    assert.equal(q.options.length, 4, `${label} (${q.type}): must have 4 options`);
    assert.equal(
      new Set(q.options).size,
      4,
      `${label} (${q.type}): all 4 options must be distinct, got ${JSON.stringify(q.options)}`
    );
    assert.ok(
      q.options.includes(q.answer),
      `${label} (${q.type}): options must include answer "${q.answer}"`
    );
  }

  // 3. Word order puzzles (exact 2, tokens_answer >= 3, distinct shuffle, intact targetWord)
  assert.ok(Array.isArray(pack.word_order_puzzles), `${label}: word_order_puzzles must be an array`);
  assert.equal(pack.word_order_puzzles.length, 2, `${label}: expected 2 word_order_puzzles`);
  for (let i = 0; i < pack.word_order_puzzles.length; i += 1) {
    const puz = pack.word_order_puzzles[i];
    assert.ok(Array.isArray(puz.tokens_answer), `${label} puzzle[${i}]: tokens_answer must be array`);
    assert.ok(Array.isArray(puz.tokens_shuffled), `${label} puzzle[${i}]: tokens_shuffled must be array`);
    assert.ok(
      puz.tokens_answer.length >= 3,
      `${label} puzzle[${i}]: tokens_answer.length must be >= 3, got ${puz.tokens_answer.length}`
    );
    assert.equal(
      puz.tokens_shuffled.length,
      puz.tokens_answer.length,
      `${label} puzzle[${i}]: tokens_shuffled length mismatch`
    );
    assert.notEqual(
      puz.tokens_shuffled.join(''),
      puz.tokens_answer.join(''),
      `${label} puzzle[${i}]: tokens_shuffled must differ from tokens_answer`
    );
    assert.deepEqual(
      [...puz.tokens_shuffled].sort(),
      [...puz.tokens_answer].sort(),
      `${label} puzzle[${i}]: tokens_shuffled must be a permutation of tokens_answer`
    );
    assert.ok(
      puz.tokens_answer.includes(targetWord),
      `${label} puzzle[${i}]: target word "${targetWord}" must stay intact inside tokens_answer (${JSON.stringify(puz.tokens_answer)})`
    );
  }

  // 4. Translation drills (exact 2, vietnamese_prompt, required_words contains w, reference_cn)
  assert.ok(Array.isArray(pack.translation_drills), `${label}: translation_drills must be an array`);
  assert.equal(pack.translation_drills.length, 2, `${label}: expected 2 translation_drills`);
  for (let i = 0; i < pack.translation_drills.length; i += 1) {
    const drill = pack.translation_drills[i];
    assert.ok(
      typeof drill.vietnamese_prompt === 'string' && drill.vietnamese_prompt.trim().length > 0,
      `${label} drill[${i}]: vietnamese_prompt empty`
    );
    assert.ok(
      Array.isArray(drill.required_words) && drill.required_words.includes(targetWord),
      `${label} drill[${i}]: required_words must include "${targetWord}"`
    );
    assert.ok(
      typeof drill.reference_cn === 'string' && drill.reference_cn.trim().length > 0,
      `${label} drill[${i}]: reference_cn empty`
    );
  }

  // 5. Grammar guide
  assert.ok(pack.grammar_guide && typeof pack.grammar_guide === 'object', `${label}: grammar_guide missing`);
  assert.ok(
    Array.isArray(pack.grammar_guide.patterns) && pack.grammar_guide.patterns.length >= 1,
    `${label}: grammar_guide.patterns must have >= 1 entry`
  );
  assert.ok(
    typeof pack.grammar_guide.core_meaning_vi === 'string' && pack.grammar_guide.core_meaning_vi.trim().length > 0,
    `${label}: grammar_guide.core_meaning_vi empty`
  );
  assert.ok(
    typeof pack.grammar_guide.radical_mnemonic === 'string' && pack.grammar_guide.radical_mnemonic.trim().length > 0,
    `${label}: grammar_guide.radical_mnemonic empty`
  );

  // 6. Visual card SVGs
  assert.ok(pack.visual_card && typeof pack.visual_card === 'object', `${label}: visual_card missing`);
  assertValidSvgMarkup(pack.visual_card.illustration_svg, `${label} illustration_svg`);
  assertValidSvgMarkup(pack.visual_card.decomp_svg, `${label} decomp_svg`);
}

test('1. buildWordPracticePack() produces full study pack on real curated rich words and escapes XML/XSS safely', async () => {
  hydrateRealDictionary();

  const targetCuratedWords = ['肚子', '缝', '阿里巴巴', '供应商'];
  for (const w of targetCuratedWords) {
    assert.ok(curatedRich[w], `curated_rich.json must contain "${w}"`);

    // Verify both direct curated object AND lookupWordFull (enriched with radicals.json breakdown)
    const directPack = buildWordPracticePack(curatedRich[w]);
    assertValidPracticePackSchema(directPack, w, `curated direct(${w})`);

    const fullEntry = await lookupWordFull(w);
    assert.ok(fullEntry.char_breakdown.length >= 1, `${w} should have char_breakdown from radicals.json`);
    const fullPack = buildWordPracticePack(fullEntry);
    assertValidPracticePackSchema(fullPack, w, `curated full(${w})`);

    // Determinism check: repeated calls produce identical structure
    assert.deepEqual(
      buildWordPracticePack(fullEntry),
      fullPack,
      `buildWordPracticePack(${w}) must be deterministic`
    );
  }

  // XSS / XML-escaping check on synthetic malicious word
  const xssWord = '<script>alert("xss")</script>';
  const xssPack = buildWordPracticePack({
    w: xssWord,
    py: 'cè<shì>&"py"',
    hv: 'A&B<C>',
    vi: '<img src=x onerror="alert(1)"> & test',
  });
  assertValidSvgMarkup(xssPack.visual_card.illustration_svg, 'XSS illustration_svg');
  assertValidSvgMarkup(xssPack.visual_card.decomp_svg, 'XSS decomp_svg');

  for (const [name, svg] of [
    ['illustration_svg', xssPack.visual_card.illustration_svg],
    ['decomp_svg', xssPack.visual_card.decomp_svg],
  ]) {
    assert.equal(svg.includes('<script'), false, `${name} must NOT contain unescaped <script tag`);
    assert.equal(svg.includes('<img'), false, `${name} must NOT contain unescaped <img tag`);
    assert.ok(
      svg.includes('&lt;script&gt;'),
      `${name} must properly XML-escape <script> to &lt;script&gt;`
    );
  }
});

test('2. buildWordPracticePack() handles 25 real non-curated shard 00.json words (0 examples & empty py) in < 5ms/word', () => {
  hydrateRealDictionary();

  const nonCuratedEntries = Object.entries(shard00).filter(([w]) => !curatedRich[w]);

  const zeroExampleEntries = nonCuratedEntries.filter(([, entry]) => {
    let count = 0;
    for (const g of entry.pos_defs || []) {
      for (const it of g.items || []) {
        count += (it.examples || []).length;
      }
    }
    return count === 0;
  });

  const emptyExamplePyEntries = nonCuratedEntries.filter(([, entry]) =>
    (entry.pos_defs || []).some((g) =>
      (g.items || []).some((it) => (it.examples || []).some((ex) => !ex.py))
    )
  );

  assert.ok(zeroExampleEntries.length >= 13, 'shard 00.json must have >= 13 non-curated words with 0 examples');
  assert.ok(emptyExamplePyEntries.length >= 12, 'shard 00.json must have >= 12 non-curated words with empty example py');

  // 13 words with 0 original examples + 12 words whose original examples have empty `py` = 25 real shard words
  const sample25 = [
    ...zeroExampleEntries.slice(0, 13),
    ...emptyExamplePyEntries.slice(0, 12),
  ];
  assert.equal(sample25.length, 25);

  const t0 = performance.now();
  const packs = sample25.map(([, entry]) => buildWordPracticePack(entry));
  const elapsedMs = performance.now() - t0;
  const avgMsPerWord = elapsedMs / sample25.length;

  for (let i = 0; i < sample25.length; i += 1) {
    const [w] = sample25[i];
    assertValidPracticePackSchema(packs[i], w, `shard00[${i}](${w})`);
  }

  assert.ok(
    avgMsPerWord < 5,
    `Expected < 5ms/word for 25 shard words, got ${avgMsPerWord.toFixed(3)}ms/word (total ${elapsedMs.toFixed(2)}ms)`
  );

  // Also explicitly verify words with empty top-level `py` synthesize valid pinyin & quizzes
  for (let i = 0; i < 3; i += 1) {
    const [w, entry] = sample25[i];
    const withoutTopPy = { ...entry, py: '', pys: [] };
    const pack = buildWordPracticePack(withoutTopPy);
    assert.ok(typeof pack.py === 'string' && pack.py.trim().length > 0, `${w} with empty py must synthesize pack.py`);
    assertValidPracticePackSchema(pack, w, `shard00-empty-py(${w})`);
  }
});

test('3. gradeWordOrderAttempt() accepts exact tokens_answer and rejects wrong order or incomplete selection', () => {
  hydrateRealDictionary();

  const pack = buildWordPracticePack(curatedRich['肚子']);
  const puzzle = pack.word_order_puzzles[0];

  // Exact answer -> ok: true
  const exactRes = gradeWordOrderAttempt(puzzle, puzzle.tokens_answer);
  assert.equal(exactRes.ok, true);
  assert.ok(exactRes.feedback_vi.length > 0);
  assert.equal(exactRes.user_cn, puzzle.tokens_answer.join(''));

  // Wrong order (shuffled tokens) -> ok: false
  const wrongOrderRes = gradeWordOrderAttempt(puzzle, puzzle.tokens_shuffled);
  assert.equal(wrongOrderRes.ok, false);
  assert.ok(wrongOrderRes.feedback_vi.length > 0);

  // Incomplete selection (missing trailing tokens) -> ok: false
  const incompleteRes = gradeWordOrderAttempt(puzzle, puzzle.tokens_answer.slice(0, 2));
  assert.equal(incompleteRes.ok, false);
  assert.ok(incompleteRes.feedback_vi.length > 0);

  // Empty selection -> ok: false
  const emptyRes = gradeWordOrderAttempt(puzzle, []);
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.user_cn, '');
});

test('4. generateToneDistractors() returns 3 distinct valid pinyin variants different from input', () => {
  const inputs = [
    { py: 'dùzi', expectedBasePattern: /^d[ūúǔù]zi$/ },
    { py: 'fèng', expectedBasePattern: /^f[ēéěè]ng$/ },
  ];

  for (const { py, expectedBasePattern } of inputs) {
    const distractors = generateToneDistractors(py);
    assert.ok(Array.isArray(distractors), `Distractors for "${py}" must be an array`);
    assert.equal(distractors.length, 3, `Expected 3 distractors for "${py}"`);
    assert.equal(
      new Set(distractors).size,
      3,
      `Distractors for "${py}" must be distinct: ${JSON.stringify(distractors)}`
    );
    for (const d of distractors) {
      assert.notEqual(d, py, `Distractor must differ from input "${py}"`);
      assert.match(
        d,
        expectedBasePattern,
        `Distractor "${d}" for "${py}" should be a valid tone-shifted pinyin variant`
      );
    }

    // Deterministic output check
    assert.deepEqual(generateToneDistractors(py), distractors);
  }
});

test('5. getPrebuiltHomeworkPack() covers all 7 cultural topics with distinct readings synchronously in < 100ms', () => {
  hydrateRealDictionary();

  const topics = [
    'unique_china',
    'street_food_tea',
    'world_festivals',
    'alibaba_hangzhou',
    'chinese_etiquette',
    'world_wonders_travel',
    'china_youth_life',
  ];

  const titles = [];
  const t0 = performance.now();
  const packs = topics.map((topic) => getPrebuiltHomeworkPack({ topic }));
  const totalMs = performance.now() - t0;

  assert.ok(totalMs < 100, `All 7 prebuilt homework packs must generate in < 100ms (got ${totalMs.toFixed(2)}ms)`);

  for (let i = 0; i < topics.length; i += 1) {
    const topic = topics[i];
    const res = packs[i];

    // Must be synchronous (not a Promise)
    assert.notEqual(typeof res?.then, 'function', `${topic}: getPrebuiltHomeworkPack must return synchronously`);
    assert.equal(res.source, 'prebuilt_ready', `${topic}: source should be prebuilt_ready`);

    // Cultural reading title_cn non-empty & collected for uniqueness check
    assert.ok(res.cultural_reading && typeof res.cultural_reading === 'object', `${topic}: missing cultural_reading`);
    const titleCn = String(res.cultural_reading.title_cn || '').trim();
    assert.ok(titleCn.length > 0, `${topic}: empty cultural_reading.title_cn`);
    titles.push(titleCn);

    // Exact counts
    assert.equal(res.mc_quizzes.length, 5, `${topic}: expected 5 mc_quizzes`);
    for (const q of res.mc_quizzes) {
      assert.ok(Array.isArray(q.options) && q.options.length === 4, `${topic}: quiz must have 4 options`);
      assert.ok(q.options.includes(q.answer), `${topic}: quiz options must include answer`);
    }

    assert.equal(res.vi_to_zh_tasks.length, 4, `${topic}: expected 4 vi_to_zh_tasks`);
    for (const task of res.vi_to_zh_tasks) {
      assert.ok(task.vietnamese_prompt && task.reference_cn, `${topic}: translation task incomplete`);
      assert.ok(Array.isArray(task.required_words) && task.required_words.length >= 1, `${topic}: missing required_words`);
    }

    assert.ok(
      Array.isArray(res.word_order_puzzles) && res.word_order_puzzles.length >= 2,
      `${topic}: expected >= 2 word_order_puzzles, got ${res.word_order_puzzles?.length}`
    );
    for (const puz of res.word_order_puzzles) {
      assert.ok(puz.tokens_answer.length >= 3, `${topic}: puzzle tokens_answer too short`);
      assert.notEqual(puz.tokens_shuffled.join(''), puz.tokens_answer.join(''), `${topic}: puzzle not shuffled`);
    }
  }

  assert.equal(
    new Set(titles).size,
    7,
    `Expected 7 DISTINCT cultural_reading.title_cn across 7 topics, got ${new Set(titles).size}: ${JSON.stringify(titles)}`
  );
});

test('6. findCompoundsForWord(), getCuratedShowcaseWords(), and lookupWordFull() compound enrichment work on real dict data', async () => {
  hydrateRealDictionary();

  // findCompoundsForWord() bilingual verification
  const compoundsForLai = findCompoundsForWord('来', 10);
  assert.ok(compoundsForLai.length >= 5, `Expected >= 5 compounds for "来", got ${compoundsForLai.length}`);
  for (const item of compoundsForLai) {
    assert.ok(typeof item.w === 'string' && item.w.includes('来') && item.w !== '来');
    assert.ok(typeof item.py === 'string' && item.py.trim().length > 0, `Compound "${item.w}" missing py`);
    assert.ok(typeof item.vi === 'string' && item.vi.trim().length > 0, `Compound "${item.w}" missing vi`);
  }

  // getCuratedShowcaseWords() bilingual verification
  const showcase = getCuratedShowcaseWords(12);
  assert.equal(showcase.length, 12);
  const showcaseWords = showcase.map((x) => x.w);
  for (const flagship of ['肚子', '缝', '阿里巴巴', '供应商']) {
    assert.ok(showcaseWords.includes(flagship), `Showcase should include flagship word "${flagship}"`);
  }
  for (const entry of showcase) {
    assert.ok(entry.w && entry.py && entry.vi, `Showcase entry "${entry.w}" must have w, py, vi`);
  }

  // lookupWordFull() dynamically enriches compounds when shard entry has < 6 compounds
  const shardEntryWithFewCmp = Object.entries(shard00).find(
    ([w, entry]) =>
      !curatedRich[w] &&
      (!Array.isArray(entry.cmp) || entry.cmp.length < 6) &&
      findCompoundsForWord(w, 10).length >= 6
  );
  assert.ok(shardEntryWithFewCmp, 'Must find a real shard 00.json word with < 6 original compounds and >= 6 index compounds');

  const [targetW, rawShardEntry] = shardEntryWithFewCmp;
  const originalCmpLen = Array.isArray(rawShardEntry.cmp) ? rawShardEntry.cmp.length : 0;
  assert.ok(originalCmpLen < 6, `Precondition failed: "${targetW}" had ${originalCmpLen} original compounds`);

  const fullWord = await lookupWordFull(targetW);
  assert.equal(fullWord.w, targetW);
  assert.ok(
    fullWord.cmp.length > originalCmpLen && fullWord.cmp.length >= 6,
    `lookupWordFull("${targetW}") should dynamically enrich cmp from ${originalCmpLen} to >= 6 (got ${fullWord.cmp.length})`
  );
  const uniqueCmpW = new Set(fullWord.cmp.map((c) => c.w));
  assert.equal(uniqueCmpW.size, fullWord.cmp.length, 'Enriched compounds must not contain duplicate words');
});

test('7. Release packaging check: v5.0.0 manifest/popup/package versions and extension release zips exist & match', () => {
  const manifestPath = path.join(ROOT_DIR, 'chrome-extension', 'manifest.json');
  const popupPath = path.join(ROOT_DIR, 'chrome-extension', 'popup.html');
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  const zipV5Path = path.join(ROOT_DIR, 'releases', 'hanzii-alibaba-extension-v5.0.0.zip');
  const zipV4Path = path.join(ROOT_DIR, 'releases', 'hanzii-alibaba-extension-v4.0.0.zip');
  const zipV3Path = path.join(ROOT_DIR, 'releases', 'hanzii-alibaba-extension-v3.0.0.zip');
  const zipV2Path = path.join(ROOT_DIR, 'releases', 'hanzii-alibaba-extension-v2.0.0.zip');
  const zipV11Path = path.join(ROOT_DIR, 'releases', 'hanzii-alibaba-extension-v1.1.0.zip');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.version, '5.0.0', 'chrome-extension/manifest.json version must be 5.0.0');

  const popupHtml = fs.readFileSync(popupPath, 'utf8');
  assert.ok(popupHtml.includes('v5.0.0'), 'chrome-extension/popup.html must contain v5.0.0');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.equal(pkg.version, '8.1.0', 'package.json version must be 8.1.0');

  assert.equal(fs.existsSync(zipV5Path), true, 'releases/hanzii-alibaba-extension-v5.0.0.zip must exist');
  assert.equal(fs.existsSync(zipV4Path), true, 'releases/hanzii-alibaba-extension-v4.0.0.zip must remain intact');
  assert.equal(fs.existsSync(zipV3Path), true, 'releases/hanzii-alibaba-extension-v3.0.0.zip must remain intact');
  assert.equal(fs.existsSync(zipV2Path), true, 'releases/hanzii-alibaba-extension-v2.0.0.zip must remain intact');
  assert.equal(fs.existsSync(zipV11Path), true, 'releases/hanzii-alibaba-extension-v1.1.0.zip must remain intact');

  const statV5 = fs.statSync(zipV5Path);
  const statV4 = fs.statSync(zipV4Path);
  const statV3 = fs.statSync(zipV3Path);
  const statV2 = fs.statSync(zipV2Path);
  const statV11 = fs.statSync(zipV11Path);
  assert.ok(statV5.size > 4000, `v5.0.0 zip size must be > 4000 bytes (got ${statV5.size})`);
  assert.ok(statV4.size > 4000, `v4.0.0 zip size must be > 4000 bytes (got ${statV4.size})`);
  assert.ok(statV3.size > 4000, `v3.0.0 zip size must be > 4000 bytes (got ${statV3.size})`);
  assert.ok(statV2.size > 4000, `v2.0.0 zip size must be > 4000 bytes (got ${statV2.size})`);
  assert.ok(statV11.size > 4000, `v1.1.0 zip size must be > 4000 bytes (got ${statV11.size})`);
});
