import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { DEFAULT_NOTEBOOK } from '../src/core/vocab_schema.js';
import { V3_STORAGE_KEYS } from '../src/core/v3_contracts.js';
import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  cleanViForSearch,
  getIndexEntrySync,
  hasDictWord,
  normalizeVi,
  searchBilingual,
  searchStudyTopics,
  toTraditional,
} from '../src/services/dict_engine.js';
import {
  _resetDisplayPrefsForTests,
  appendStructuredText,
  applyDisplayPrefsToDocument,
  bindClickToPeek,
  getDisplayPrefs,
  renderStructuredPinyinHtml,
  stripStructuredPinyinTokens,
  toggleHideExercisePinyin,
  toggleHideVietnamese,
} from '../src/services/display_prefs.js';
import {
  assertZeroSpoilerQuiz,
  buildWordPracticePackV3,
} from '../src/services/procedural_exercise_engine.js';
import { generateHomeworkPack } from '../src/services/homework_ai.js';
import {
  HSK_EXAM_HISTORY_STORAGE_KEY,
  MAX_EXAM_CORPORA,
  _resetHskExamHistoryForTests,
  buildHsk3Exam,
  clearExamCorpusCache,
  getHskExamCatalog,
  getLoadedExamCorpusLevels,
  gradeHsk3Exam,
  hydrateExamCorpus,
  hydrateListeningCorpus,
  loadHskExamHistory,
  saveHskExamAttempt,
} from '../src/services/hsk3_exam_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');
const EXAMS_DIR = path.join(ROOT_DIR, 'data', 'exams');
const STUDY_DIR = path.join(ROOT_DIR, 'data', 'study');
const RELEASES_DIR = path.join(ROOT_DIR, 'releases');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

// Load real v4.0.0 assets once (read-only) for deterministic integration tests
const META = readJson(path.join(DICT_DIR, 'meta.json'));
const SEARCH_INDEX = readJson(path.join(DICT_DIR, 'search_index.json'));
const SEARCH_INDEX_EXT = readJson(path.join(DICT_DIR, 'search_index_ext.json'));
const CURATED_RICH = readJson(path.join(DICT_DIR, 'curated_rich.json'));
const RADICALS = readJson(path.join(DICT_DIR, 'radicals.json'));
const HSK3_LEVELS = readJson(path.join(DICT_DIR, 'hsk3_levels.json'));
const S2T_MAP = readJson(path.join(DICT_DIR, 's2t_map.json'));
const TOPICS_1600 = readJson(path.join(STUDY_DIR, 'topics_1600.json'));
const CORPUS_4 = readJson(path.join(EXAMS_DIR, 'hsk4_order_corpus.json'));
const CORPUS_5 = readJson(path.join(EXAMS_DIR, 'hsk5_corpus.json'));
const CORPUS_6 = readJson(path.join(EXAMS_DIR, 'hsk6_corpus.json'));
const LISTEN_123 = readJson(path.join(EXAMS_DIR, 'hsk123_listening_corpus.json'));
const LISTEN_456 = readJson(path.join(EXAMS_DIR, 'hsk456_listening_corpus.json'));

const VI_ACCENT_RE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;
const PINYIN_MARK_RE = /\{\{py:|[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;

function hydrateAllV4Data() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta: META,
    searchIndex: SEARCH_INDEX,
    searchIndexExt: SEARCH_INDEX_EXT,
    curatedRich: CURATED_RICH,
    radicals: RADICALS,
    hsk3Levels: HSK3_LEVELS,
    s2tMap: S2T_MAP,
    studyTopics1600: TOPICS_1600,
  });
}

function createMockElement(tagName, ownerDocument, initialClasses = [], id = '') {
  const classSet = new Set(initialClasses);
  const attrs = new Map();
  const listeners = new Map();
  if (id) attrs.set('id', id);

  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id,
    ownerDocument,
    parentElement: null,
    parentNode: null,
    children: [],
    childNodes: [],
    textContent: '',
    get className() {
      return Array.from(classSet).join(' ');
    },
    set className(val) {
      classSet.clear();
      for (const c of String(val || '').split(/\s+/)) {
        if (c) classSet.add(c);
      }
    },
    classList: {
      add: (...cls) => cls.forEach((c) => c && classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      contains: (c) => classSet.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) {
            classSet.delete(c);
            return false;
          }
          classSet.add(c);
          return true;
        }
        if (force) {
          classSet.add(c);
          return true;
        }
        classSet.delete(c);
        return false;
      },
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    appendChild: (child) => {
      if (child && typeof child === 'object') {
        child.parentElement = el;
        child.parentNode = el;
        el.childNodes.push(child);
        if (child.nodeType === 1) el.children.push(child);
      }
      return child;
    },
    contains: (target) => {
      let cur = target;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode || cur.parentElement || null;
      }
      return false;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchClick: (target) => {
      const ev = { target };
      for (const fn of listeners.get('click') || []) {
        fn(ev);
      }
    },
  };
  return el;
}

function createMockDocument() {
  const doc = {
    documentElement: null,
    body: null,
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    createElement: (tag) => createMockElement(tag, doc),
    querySelectorAll: () => [],
  };
  doc.documentElement = createMockElement('html', doc);
  doc.body = createMockElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

// ============================================================================
// TEST 1: Typography & Rebrand Hygiene
// ============================================================================
test('1. Typography & Rebrand Hygiene: 0 weight 800/900, 0 Segoe UI/system-ui, 0 Alibaba Hanzii UI, 0 .panda-motif DOM, 0 的用法 in src/', () => {
  const typoFiles = [
    'src/styles.css',
    'src/styles_v3.css',
    'src/styles_v4_hancidian.css',
    'assets/icon.svg',
    'src/services/word_studio_engine.js',
    'src/ui/visual_card_ui.js',
    'chrome-extension/popup.css',
  ];

  const badWeightRe = /font-weight\s*[:=]\s*["']?(?:800|900)\b/i;
  const badFontRe = /\b(?:Segoe\s+UI|system-ui)\b/i;

  for (const rel of typoFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.equal(badWeightRe.test(content), false, `${rel} must NOT contain font-weight 800 or 900`);
    assert.equal(badFontRe.test(content), false, `${rel} must NOT contain Segoe UI or system-ui`);
  }

  // Zero "Alibaba Hanzii" on user-facing UI shells
  const uiFiles = ['index.html', 'manifest.webmanifest', 'assets/icon.svg', 'chrome-extension/popup.html'];
  for (const rel of uiFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.equal(/Alibaba\s+Hanzii/i.test(content), false, `${rel} must NOT contain "Alibaba Hanzii" branding`);
  }

  // Zero .panda-motif in HTML/JS DOM + forced hidden override in styles_v4_hancidian.css
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.equal(indexHtml.includes('panda-motif'), false, 'index.html must contain 0 .panda-motif elements');
  const v4Css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles_v4_hancidian.css'), 'utf8');
  assert.match(v4Css, /\.panda-motif\s*\{\s*display:\s*none\s*!important;/, 'styles_v4_hancidian.css must neutralize .panda-motif');

  // Zero `的用法` across the entire src/ directory
  const srcFiles = walkFiles(path.join(ROOT_DIR, 'src'));
  const yongfaHits = [];
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('的用法')) {
      yongfaHits.push(path.relative(ROOT_DIR, file));
    }
    if (file.endsWith('.js')) {
      assert.equal(text.includes('panda-motif'), false, `${path.relative(ROOT_DIR, file)} must NOT render .panda-motif`);
    }
  }
  assert.deepEqual(yongfaHits, [], `Found forbidden "的用法" in src/: ${yongfaHits.join(', ')}`);
});

// ============================================================================
// TEST 2: 6 Golden Bilingual Search Queries
// ============================================================================
test('2. 6 Golden searchBilingual queries: p (vi/auto/cn), a (vi), an (cn/vi)', () => {
  hydrateAllV4Data();

  // 2a. p (vi): 100% primary VI meaning starts with 'p', HSK 1-4, 0 noisy hits
  const pVi = searchBilingual('p', 'vi', 10);
  assert.equal(pVi.length, 10, 'p (vi) should return 10 results');
  const forbiddenP = new Set(['腹部', '样品', '也', '很', '法度']);
  for (const r of pVi) {
    assert.equal(forbiddenP.has(r.w), false, `p (vi) must NOT return noisy word "${r.w}"`);
    const cleaned = cleanViForSearch(r.vi);
    assert.ok(
      cleaned.primaryNorm.startsWith('p'),
      `p (vi) result "${r.w}" primary meaning "${cleaned.primary}" must start with "p"`,
    );
    assert.match(r.hsk, /^HSK [1-4]$/, `p (vi) result "${r.w}" should be HSK 1-4, got "${r.hsk}"`);
  }

  // 2b. p (auto): Top 6 balanced Pinyin + Vietnamese HSK 1-3
  const pAutoTop6 = searchBilingual('p', 'auto', 10).slice(0, 6);
  assert.equal(pAutoTop6.length, 6);
  const pinyinInTop6 = pAutoTop6.filter((r) => r.match_type.startsWith('pinyin'));
  const viInTop6 = pAutoTop6.filter((r) => r.match_type.startsWith('vi_'));
  assert.ok(pinyinInTop6.length >= 2, `p (auto) Top 6 must include >= 2 Pinyin matches, got ${pinyinInTop6.length}`);
  assert.ok(viInTop6.length >= 2, `p (auto) Top 6 must include >= 2 Vietnamese matches, got ${viInTop6.length}`);
  for (const r of pAutoTop6) {
    assert.match(r.hsk, /^HSK [1-3]$/, `p (auto) Top 6 "${r.w}" should be HSK 1-3, got "${r.hsk}"`);
  }

  // 2c. p (cn): Top 8 all have Pinyin starting with 'p'
  const pCn = searchBilingual('p', 'cn', 8);
  assert.equal(pCn.length, 8);
  for (const r of pCn) {
    assert.ok(
      normalizeVi(r.py).startsWith('p'),
      `p (cn) result "${r.w}" (${r.py}) must start with Pinyin "p"`,
    );
  }

  // 2d. a (vi): 0 法度 & all primary meanings start with 'a'
  const aVi = searchBilingual('a', 'vi', 10);
  assert.equal(aVi.length, 10);
  assert.equal(aVi.some((r) => r.w === '法度'), false, 'a (vi) must NOT return 法度');
  for (const r of aVi) {
    const cleaned = cleanViForSearch(r.vi);
    assert.ok(
      cleaned.primaryNorm.startsWith('a'),
      `a (vi) result "${r.w}" primary meaning "${cleaned.primary}" must start with "a"`,
    );
  }

  // 2e. an (cn): Top 4 exact Pinyin "an"
  const anCn = searchBilingual('an', 'cn', 8);
  assert.ok(anCn.length >= 4);
  for (const r of anCn.slice(0, 4)) {
    assert.equal(
      normalizeVi(r.py).replace(/\s+/g, ''),
      'an',
      `an (cn) top result "${r.w}" (${r.py}) should match exact pinyin "an"`,
    );
  }

  // 2f. an (vi): Top 3 exact normalized Vietnamese meaning "an" (ăn / ấn / ẩn)
  const anVi = searchBilingual('an', 'vi', 8);
  assert.ok(anVi.length >= 4);
  assert.equal(anVi[0].w, '吃', 'an (vi) top hit should be 吃 (ăn)');
  for (const r of anVi.slice(0, 3)) {
    const cleaned = cleanViForSearch(r.vi);
    assert.equal(
      cleaned.primaryNorm,
      'an',
      `an (vi) top result "${r.w}" primary meaning "${cleaned.primary}" should normalize to "an"`,
    );
  }
});

// ============================================================================
// TEST 3: Zero-Spoiler Quiz on 鳝, 鹥, 朋友, 阿里巴巴 + 200 samples + 5 Negative Codes
// ============================================================================
test('3. Zero-Spoiler Quiz on 鳝, 鹥, 朋友, 阿里巴巴, 200 shard words & negative validation of all 5 error codes', () => {
  hydrateAllV4Data();

  const flagship = ['鳝', '鹥', '朋友', '阿里巴巴'];
  for (const w of flagship) {
    const entry = CURATED_RICH[w] || getIndexEntrySync(w) || { w };
    const pack = buildWordPracticePackV3(entry, { seed: 0, includeVisualCard: false, includeRelatedChain: false });
    const zs = assertZeroSpoilerQuiz(pack.mc_quizzes, entry);
    assert.equal(zs.ok, true, `Flagship "${w}" must pass Zero-Spoiler: ${JSON.stringify(zs.violations)}`);
    assert.equal(zs.violations.length, 0);
  }

  // Representative 200 words sampled across 4 shards (50/shard)
  let checked = 0;
  for (const hex of ['00', '07', '12', '1f']) {
    const shard = readJson(path.join(DICT_DIR, 'shards', `${hex}.json`));
    const entries = Object.entries(shard);
    for (let k = 0; k < 50; k += 1) {
      const idx = Math.floor((k * entries.length) / 50);
      const [key, raw] = entries[idx];
      const wordObj = raw && raw.w ? raw : { ...raw, w: key };
      const pack = buildWordPracticePackV3(wordObj, { seed: k % 3, includeVisualCard: false, includeRelatedChain: false });
      const zs = assertZeroSpoilerQuiz(pack.mc_quizzes, wordObj);
      assert.equal(zs.ok, true, `Shard ${hex} word "${key}" failed Zero-Spoiler: ${JSON.stringify(zs.violations)}`);
      checked += 1;
    }
  }
  assert.equal(checked, 200);

  // Negative checks verifying all 5 error codes fire reliably
  const wordStub = { w: '朋友', py: 'péngyou', vi: 'bạn bè' };

  const neg1 = assertZeroSpoilerQuiz(
    [{ id: 'n1', type: 'meaning', question_vi: 'Chọn nghĩa của 朋友的用法', options: ['a', 'b', 'c', 'd'], answer: 'a' }],
    wordStub,
  );
  assert.equal(neg1.ok, false);
  assert.ok(neg1.violations.some((v) => v.code === 'NO_SYNTHETIC_YONGFA'));

  const neg2 = assertZeroSpoilerQuiz(
    [{ id: 'n2', type: 'usage_collocation', question_vi: 'Câu nào có nghĩa bạn bè?', options: ['có bạn bè ở đây', 'xe đạp', 'cơm nóng', 'trà xanh'], answer: 'có bạn bè ở đây' }],
    wordStub,
  );
  assert.equal(neg2.ok, false);
  assert.ok(neg2.violations.some((v) => v.code === 'NO_ANSWER_VI_LEAK'));

  const neg3 = assertZeroSpoilerQuiz(
    [{ id: 'n3', type: 'compound_synonym', question_vi: 'Chọn từ ghép chứa 朋友:', options: ['好朋友', '学习', '时间', '文化'], answer: '好朋友' }],
    wordStub,
  );
  assert.equal(neg3.ok, false);
  assert.ok(neg3.violations.some((v) => v.code === 'NO_TARGET_HANZI_EXCLUSIVE_LEAK'));

  const neg4 = assertZeroSpoilerQuiz(
    [{ id: 'n4', type: 'meaning', question_vi: 'Chọn nghĩa', options: ['A', 'A', 'B', 'C'], answer: 'D' }],
    wordStub,
  );
  assert.equal(neg4.ok, false);
  assert.ok(neg4.violations.some((v) => v.code === 'DISTINCT_OPTIONS_WITH_VALID_ANSWER'));

  const neg5 = assertZeroSpoilerQuiz(
    [{ id: 'n5', type: 'meaning', question_vi: 'Từ 朋友 (péngyou) có nghĩa gì?', options: ['A', 'B', 'C', 'D'], answer: 'A' }],
    wordStub,
  );
  assert.equal(neg5.ok, false);
  assert.ok(neg5.violations.some((v) => v.code === 'NO_RAW_PINYIN_LEAK'));
});

// ============================================================================
// TEST 4: appendStructuredText & renderStructuredPinyinHtml (0-XSS & VI Notes)
// ============================================================================
test('4. appendStructuredText & renderStructuredPinyinHtml: 0-XSS, wraps {{py:...}}, preserves Vietnamese parentheses', () => {
  const raw = 'Từ 鹥 {{py:(yī)}} nghĩa (bụng), (nho), (trong), (AI) <img src=x onerror="alert(1)"><script>xss()</script>';

  const html = renderStructuredPinyinHtml(raw);
  assert.equal(html.includes('<img'), false, 'HTML must escape <img tag');
  assert.equal(html.includes('<script'), false, 'HTML must escape <script tag');
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'XSS payload must be HTML-escaped');
  assert.ok(html.includes('<span class="vp-pinyin"'), 'Must wrap {{py:(yī)}} into .vp-pinyin span');
  assert.ok(html.includes('>(yī)</span>'), 'Wrapped pinyin span must contain (yī)');

  for (const viParen of ['(bụng)', '(nho)', '(trong)', '(AI)']) {
    assert.ok(html.includes(viParen), `Vietnamese note ${viParen} must remain intact`);
    assert.equal(
      html.includes(`>${viParen}</span>`),
      false,
      `Vietnamese note ${viParen} must NOT be wrapped as .vp-pinyin`,
    );
  }

  assert.equal(
    stripStructuredPinyinTokens('Từ 鹥 {{py:(yī)}} (bụng)'),
    'Từ 鹥 (yī) (bụng)',
  );

  // DOM appendStructuredText check
  const doc = createMockDocument();
  const container = doc.createElement('div');
  appendStructuredText(doc, container, raw);
  assert.equal(container.children.length, 1, 'Only 1 <span> element should be created for {{py:(yī)}}');
  assert.equal(container.children[0].tagName, 'SPAN');
  assert.equal(container.children[0].classList.contains('vp-pinyin'), true);
  assert.equal(container.children[0].textContent, '(yī)');
  const plainTextCombined = container.childNodes
    .filter((n) => n.nodeType === 3)
    .map((n) => n.textContent)
    .join('');
  assert.ok(plainTextCombined.includes('(bụng)') && plainTextCombined.includes('(nho)') && plainTextCombined.includes('(trong)') && plainTextCombined.includes('(AI)'));
  assert.ok(plainTextCombined.includes('<img src=x onerror="alert(1)">'), 'XSS payload stays inert inside a TextNode');
});

// ============================================================================
// TEST 5: toggleHideExercisePinyin + bindClickToPeek
// ============================================================================
test('5. toggleHideExercisePinyin + bindClickToPeek work in quiz containers and preserve .vp-no-hide for .vp-vi', () => {
  _resetDisplayPrefsForTests();
  const doc = createMockDocument();

  assert.equal(getDisplayPrefs().hideExercisePinyin, false);
  const next = toggleHideExercisePinyin();
  assert.equal(next.hideExercisePinyin, true);
  applyDisplayPrefsToDocument(doc);
  assert.equal(doc.documentElement.classList.contains('vp-hide-ex-pinyin'), true);
  assert.equal(doc.body.classList.contains('vp-hide-ex-pinyin'), true);

  // Build quiz container that carries .vp-no-hide (protecting VI prompts) + .exercise-hide-pinyin
  const root = createMockElement('div', doc, ['quiz-card', 'vp-no-hide', 'exercise-hide-pinyin']);
  const pyNormal = createMockElement('span', doc, ['vp-pinyin']);
  const pyProtected = createMockElement('span', doc, ['vp-pinyin', 'vp-no-hide']);
  const viInsideProtected = createMockElement('span', doc, ['vp-vi']);
  root.appendChild(pyNormal);
  root.appendChild(pyProtected);
  root.appendChild(viInsideProtected);

  const outsideBox = createMockElement('div', doc, []);
  const viOutside = createMockElement('span', doc, ['vp-vi']);
  outsideBox.appendChild(viOutside);
  doc.body.appendChild(root);
  doc.body.appendChild(outsideBox);

  const unbindBody = bindClickToPeek(doc.body);

  // Clicking normal .vp-pinyin inside .quiz-card.vp-no-hide MUST peek
  doc.body.dispatchClick(pyNormal);
  assert.equal(pyNormal.classList.contains('vp-peeked'), true, '.vp-pinyin inside quiz must peek when tapped');
  doc.body.dispatchClick(pyNormal);
  assert.equal(pyNormal.classList.contains('vp-peeked'), false, 'Second tap toggles peek off');

  // Direct .vp-pinyin.vp-no-hide (e.g. pinyin_tone option) MUST NOT toggle peek
  doc.body.dispatchClick(pyProtected);
  assert.equal(pyProtected.classList.contains('vp-peeked'), false, 'Self-protected .vp-pinyin.vp-no-hide must stay un-peeked');

  // Enable hideVietnamese -> .vp-vi inside .vp-no-hide stays protected, while outside .vp-vi peeks
  toggleHideVietnamese();
  applyDisplayPrefsToDocument(doc);
  doc.body.dispatchClick(viInsideProtected);
  assert.equal(viInsideProtected.classList.contains('vp-peeked'), false, 'Ancestor .vp-no-hide must still protect .vp-vi');
  doc.body.dispatchClick(viOutside);
  assert.equal(viOutside.classList.contains('vp-peeked'), true, 'Unprotected .vp-vi must peek under vp-hide-vi');

  unbindBody();
  _resetDisplayPrefsForTests();
});

// ============================================================================
// TEST 6: Dynamic Homework Generator (2-word notebook @ HSK 2, seed 1 vs seed 2)
// ============================================================================
test('6. Dynamic Homework Generator: 2-word notebook at HSK 2 achieves >= 82% diff between seed 1 and seed 2 with 0 的用法', async () => {
  hydrateAllV4Data();

  const twoWords = [
    { hanzi: '朋友', pinyin: 'péngyou', meaning_vi: 'bạn bè' },
    { hanzi: '学习', pinyin: 'xuéxí', meaning_vi: 'học tập' },
  ];

  const hw1 = await generateHomeworkPack({ words: twoWords, topic: 'unique_china', difficulty: 'HSK 2', seed: 1 });
  const hw2 = await generateHomeworkPack({ words: twoWords, topic: 'unique_china', difficulty: 'HSK 2', seed: 2 });

  assert.equal(hw1.seed_code, '#0001');
  assert.equal(hw2.seed_code, '#0002');
  assert.equal(hw1.hsk_level_used, 'HSK 2');
  assert.equal(hw2.hsk_level_used, 'HSK 2');
  assert.ok(hw1.source_mix_label.includes('HSK 2'), `source_mix_label missing HSK 2: ${hw1.source_mix_label}`);
  assert.ok(hw2.source_mix_label.includes('HSK 2'), `source_mix_label missing HSK 2: ${hw2.source_mix_label}`);

  assert.equal(JSON.stringify(hw1).includes('的用法'), false, 'hw1 must contain 0 的用法');
  assert.equal(JSON.stringify(hw2).includes('的用法'), false, 'hw2 must contain 0 的用法');

  // Compare slot signatures across MC quizzes (5), VI->ZH tasks (4), word-order puzzles (4), cultural reading (1)
  let compared = 0;
  let different = 0;

  for (let i = 0; i < hw1.mc_quizzes.length; i += 1) {
    compared += 1;
    const a = hw1.mc_quizzes[i];
    const b = hw2.mc_quizzes[i];
    if (`${a?.question_vi}|${a?.sentence_cn}|${a?.answer}` !== `${b?.question_vi}|${b?.sentence_cn}|${b?.answer}`) {
      different += 1;
    }
  }
  for (let i = 0; i < hw1.vi_to_zh_tasks.length; i += 1) {
    compared += 1;
    const a = hw1.vi_to_zh_tasks[i];
    const b = hw2.vi_to_zh_tasks[i];
    if (`${a?.vietnamese_prompt}|${a?.reference_cn}` !== `${b?.vietnamese_prompt}|${b?.reference_cn}`) {
      different += 1;
    }
  }
  for (let i = 0; i < hw1.word_order_puzzles.length; i += 1) {
    compared += 1;
    if (hw1.word_order_puzzles[i]?.target_cn !== hw2.word_order_puzzles[i]?.target_cn) {
      different += 1;
    }
  }
  compared += 1;
  if (hw1.cultural_reading?.title_cn !== hw2.cultural_reading?.title_cn) {
    different += 1;
  }

  const diffPct = (different / compared) * 100;
  assert.ok(diffPct >= 82, `Expected >= 82% difference between seed 1 and seed 2, got ${diffPct.toFixed(1)}% (${different}/${compared})`);
});

// ============================================================================
// TEST 7: 600 HSK 3.0 Full 3-Skill Exams (Listening + Reading + Writing)
// ============================================================================
test('7. 600 HSK 3.0 3-Skill Exams: catalog 6x100, exact L+R+W counts, 0 VI in exam paper, Pinyin HSK1-2 only, 100/N scoring, LRU=3 & OFFLINE_CORPUS_NOT_CACHED', async () => {
  hydrateAllV4Data();
  _resetHskExamHistoryForTests();
  clearExamCorpusCache();

  const expectedCounts = {
    1: { listening: 20, reading: 20, writing: 10, total: 50, hasPinyin: true },
    2: { listening: 25, reading: 25, writing: 10, total: 60, hasPinyin: true },
    3: { listening: 30, reading: 30, writing: 10, total: 70, hasPinyin: false },
    4: { listening: 35, reading: 40, writing: 15, total: 90, hasPinyin: false },
    5: { listening: 40, reading: 45, writing: 10, total: 95, hasPinyin: false },
    6: { listening: 45, reading: 50, writing: 1, total: 96, hasPinyin: false },
  };

  // 7a. Catalog check across all 6 levels = 600 exams
  let totalCatalog = 0;
  for (let lv = 1; lv <= 6; lv += 1) {
    const cat = getHskExamCatalog(lv);
    assert.equal(cat.length, 100, `HSK ${lv} catalog must have 100 exams`);
    assert.equal(cat[0].total_questions, expectedCounts[lv].total);
    totalCatalog += cat.length;
  }
  assert.equal(totalCatalog, 600);

  // 7b. LRU cap check (MAX_EXAM_CORPORA = 3)
  assert.equal(MAX_EXAM_CORPORA, 3);
  hydrateListeningCorpus('listen_123', LISTEN_123);
  hydrateExamCorpus(4, CORPUS_4);
  hydrateExamCorpus(5, CORPUS_5);
  hydrateExamCorpus(6, CORPUS_6);
  assert.equal(getLoadedExamCorpusLevels().length, 3, 'LRU cache must cap loaded exam corpora at 3');
  assert.deepEqual(getLoadedExamCorpusLevels(), [4, 5, 6]);

  // 7c. Build representative 3-skill exams for HSK 1..6 & verify purity + 100/N scoring
  const corpora = { 4: CORPUS_4, 5: CORPUS_5, 6: CORPUS_6 };
  for (let lv = 1; lv <= 6; lv += 1) {
    clearExamCorpusCache();
    hydrateListeningCorpus(lv <= 3 ? 'listen_123' : 'listen_456', lv <= 3 ? LISTEN_123 : LISTEN_456);
    if (lv >= 4) hydrateExamCorpus(lv, corpora[lv]);
    const exp = expectedCounts[lv];
    const res = await buildHsk3Exam(lv, lv * 10 + 1);
    assert.equal(res.ok, true, `HSK ${lv} build failed`);
    const exam = res.exam;
    assert.equal(exam.has_listening, true);
    assert.equal(exam.has_pinyin, exp.hasPinyin);
    assert.equal(exam.listening_count, exp.listening);
    assert.equal(exam.reading_count, exp.reading);
    assert.equal(exam.writing_count, exp.writing);
    assert.equal(exam.total_questions, exp.total);
    assert.equal(exam.questions.length, exp.total);
    assert.equal(exam.listening_questions.length, exp.listening);
    assert.equal(exam.reading_questions.length, exp.reading);
    assert.equal(exam.writing_questions.length, exp.writing);

    // Pure Chinese sections & questions: 0 Vietnamese diacritics, 0 Pinyin on HSK 3-6
    for (const sec of exam.sections) {
      for (const s of [sec.title_cn, sec.title, sec.label]) {
        if (typeof s === 'string') {
          assert.equal(VI_ACCENT_RE.test(s.replace(/\{\{py:[^}]*\}\}/g, '')), false, `HSK ${lv} section has Vietnamese: ${s}`);
        }
      }
    }
    for (const q of exam.questions) {
      const fields = [
        q.part_title_cn,
        q.part_instruction_cn,
        q.prompt,
        q.passage,
        q.passage_text,
        q.question_cn,
        q.source_text,
        ...(Array.isArray(q.options) ? q.options : []),
        ...(Array.isArray(q.transcript_turns) ? q.transcript_turns.map((t) => t?.text || '') : []),
      ];
      for (const f of fields) {
        if (typeof f !== 'string' || !f) continue;
        assert.equal(
          VI_ACCENT_RE.test(f.replace(/\{\{py:[^}]*\}\}/g, '')),
          false,
          `HSK ${lv} ${q.id} leaked Vietnamese text: ${f.slice(0, 60)}`,
        );
        if (lv >= 3) {
          assert.equal(PINYIN_MARK_RE.test(f), false, `HSK ${lv} ${q.id} leaked Pinyin: ${f.slice(0, 60)}`);
        }
      }
      if (lv >= 3) {
        assert.ok(!q.prompt_py && !q.question_py && !q.pinyin, `HSK ${lv} ${q.id} must have 0 Pinyin props`);
      }
    }
    for (const lq of exam.listening_questions) {
      const expectedOptLen = lq.type === 'listening_tf' ? 2 : 4;
      assert.equal(lq.options.length, expectedOptLen);
      assert.equal(new Set(lq.options).size, expectedOptLen);
      assert.ok(lq.options.includes(lq.answer));
    }
    for (const rq of exam.reading_questions) {
      assert.equal(rq.options.length, 4);
      assert.equal(new Set(rq.options).size, 4);
      assert.ok(rq.options.includes(rq.answer));
    }

    // Verify 100 / N scoring formula for Listening & Reading + total_score_300
    const oneCorrectAnswers = {
      [exam.listening_questions[0].id]: exam.listening_questions[0].answer,
      [exam.reading_questions[0].id]: exam.reading_questions[0].answer,
    };
    const oneGrade = gradeHsk3Exam(exam, oneCorrectAnswers);
    assert.equal(oneGrade.listening_score_100, Number((100 / exp.listening).toFixed(1)));
    assert.equal(oneGrade.reading_score_100, Number((100 / exp.reading).toFixed(1)));
    assert.equal(
      oneGrade.total_score_300,
      Number((oneGrade.listening_score_100 + oneGrade.reading_score_100 + oneGrade.writing_score_100).toFixed(1)),
    );
  }

  // 7d. Offline uncached corpus check -> graceful OFFLINE_CORPUS_NOT_CACHED
  clearExamCorpusCache();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Network offline');
  };
  try {
    const offlineRes = await buildHsk3Exam(5, 1);
    assert.equal(offlineRes.ok, false);
    assert.equal(offlineRes.error, 'OFFLINE_CORPUS_NOT_CACHED');
    assert.equal(offlineRes.level, 5);
    assert.ok(offlineRes.requiredBytesApprox > 100000);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// TEST 8: 5-Step Offline Anti-Gaming Grader (gradeHsk3Exam) & History Storage
// ============================================================================
test('8. gradeHsk3Exam 5-Step Grader: Trad == Simp, Gate A <= 25, Gate B <= 40, Sample >= 85, total_score_300 & History persistence', async () => {
  hydrateAllV4Data();
  _resetHskExamHistoryForTests();
  clearExamCorpusCache();

  // 8a. HSK 5: Traditional == Simplified + Sample >= 85 + Gate A repetition cap <= 25
  hydrateListeningCorpus('listen_456', LISTEN_456);
  hydrateExamCorpus(5, CORPUS_5);
  const res5 = await buildHsk3Exam(5, 7);
  assert.equal(res5.ok, true);
  const exam5 = res5.exam;

  const simpAnswers5 = {};
  const tradAnswers5 = {};
  for (const q of exam5.questions) {
    if (q.section === 'listening' || q.section === 'reading') {
      simpAnswers5[q.id] = q.answer;
      tradAnswers5[q.id] = q.answer;
    } else if (q.type === 'word_order') {
      simpAnswers5[q.id] = q.answer;
      tradAnswers5[q.id] = toTraditional(q.answer);
    } else if (q.type === 'essay_80') {
      simpAnswers5[q.id] = q.sample_essay;
      tradAnswers5[q.id] = toTraditional(q.sample_essay);
    }
  }

  const gradeSimp5 = gradeHsk3Exam(exam5, simpAnswers5);
  const gradeTrad5 = gradeHsk3Exam(exam5, tradAnswers5);
  assert.equal(gradeSimp5.listening_score_100, 100);
  assert.equal(gradeSimp5.reading_score_100, 100);
  assert.equal(gradeTrad5.writing_score_100, gradeSimp5.writing_score_100, 'Traditional writing must score identically to Simplified');
  assert.equal(gradeTrad5.total_score_300, gradeSimp5.total_score_300);
  assert.equal(gradeTrad5.total_score_200, gradeSimp5.total_score_200);
  assert.ok(gradeSimp5.writing_score_100 >= 85, `HSK 5 sample essays must score >= 85, got ${gradeSimp5.writing_score_100}`);

  // Gate A: repetition paste attack on HSK 5 essays -> capped <= 25
  const essay5Qs = exam5.questions.filter((q) => q.type === 'essay_80');
  const pasteAnswers5 = {};
  for (const eq of essay5Qs) {
    const kws = (eq.keywords_5 && eq.keywords_5.length ? eq.keywords_5 : ['环境', '计划']).join('');
    pasteAnswers5[eq.id] = `我们一起学习${kws}非常重要，`.repeat(9);
  }
  const gradePaste5 = gradeHsk3Exam(exam5, pasteAnswers5);
  for (const fb of gradePaste5.writing_feedback) {
    assert.ok(fb.score_100 <= 25, `Gate A must cap repetitive paste <= 25, got ${fb.score_100}`);
    assert.ok(fb.flags.includes('REPETITION_PASTE_CAP_25'));
  }

  // 8b. HSK 6 Suoxie: Sample >= 85, Gate B verbatim copy <= 40, Gate A repetition <= 25
  clearExamCorpusCache();
  hydrateListeningCorpus('listen_456', LISTEN_456);
  hydrateExamCorpus(6, CORPUS_6);
  const res6 = await buildHsk3Exam(6, 12);
  assert.equal(res6.ok, true);
  const exam6 = res6.exam;
  const suoxieQ = exam6.writing_questions[0];
  assert.equal(suoxieQ.type, 'suoxie');

  const gradeSample6 = gradeHsk3Exam(exam6, { [suoxieQ.id]: suoxieQ.sample_summary });
  assert.ok(gradeSample6.writing_score_100 >= 85, `HSK 6 sample_summary must score >= 85, got ${gradeSample6.writing_score_100}`);

  const gradeSample6Trad = gradeHsk3Exam(exam6, { [suoxieQ.id]: toTraditional(suoxieQ.sample_summary) });
  assert.equal(gradeSample6Trad.writing_score_100, gradeSample6.writing_score_100, 'Traditional HSK 6 Suoxie must match Simplified score');

  // Gate B: copy verbatim first ~400 chars of source_text -> capped <= 40
  const verbatimCopy = suoxieQ.source_text.slice(0, 420);
  const gradeCopy6 = gradeHsk3Exam(exam6, { [suoxieQ.id]: verbatimCopy });
  assert.ok(gradeCopy6.writing_score_100 <= 40, `Gate B must cap verbatim copy <= 40, got ${gradeCopy6.writing_score_100}`);
  assert.ok(gradeCopy6.writing_feedback[0].flags.includes('VERBATIM_COPY_CAP_40'));

  // 8c. History persistence under hancidian_hsk_exam_history_v4
  assert.equal(HSK_EXAM_HISTORY_STORAGE_KEY, 'hancidian_hsk_exam_history_v4');
  saveHskExamAttempt({
    id: exam5.id,
    level: 5,
    examNo: 7,
    listening_score_100: gradeSimp5.listening_score_100,
    reading_score_100: gradeSimp5.reading_score_100,
    writing_score_100: gradeSimp5.writing_score_100,
    total_score_300: gradeSimp5.total_score_300,
    total_score_200: gradeSimp5.total_score_200,
    total_score_100: gradeSimp5.total_score_100,
    passed: gradeSimp5.passed,
    correct_objective: gradeSimp5.correct_objective,
    total_objective: gradeSimp5.total_objective,
    duration_seconds: 1200,
  });
  const history = loadHskExamHistory();
  assert.equal(history.length, 1);
  assert.equal(history[0].id, exam5.id);
  const cat5 = getHskExamCatalog(5);
  assert.equal(cat5[6].attempts, 1);
  assert.equal(cat5[6].best_score_300, gradeSimp5.total_score_300);
  assert.equal(cat5[6].passed, true);
  _resetHskExamHistoryForTests();
});

// ============================================================================
// TEST 9: 1,600 Study Topics (topics_1600.json, searchStudyTopics, getIndexEntrySync < 1ms)
// ============================================================================
test('9. 1,600 Study Topics: exact 400/band, searchStudyTopics accuracy, getIndexEntrySync hydration < 1ms', () => {
  hydrateAllV4Data();

  assert.equal(TOPICS_1600.topics.length, 1600);
  for (const band of ['hsk1-2', 'hsk3-4', 'hsk5-6', 'hsk7-9']) {
    const bandItems = searchStudyTopics('', band);
    assert.equal(bandItems.length, 400, `Band ${band} must contain exact 400 topics`);
  }

  // Vietnamese and Chinese search queries
  const viHits = searchStudyTopics('chào buổi sáng', 'hsk1-2');
  assert.ok(viHits.length >= 1, 'Vietnamese topic search must find matching topics');
  const cnHits = searchStudyTopics('公司', 'all');
  assert.ok(cnHits.length >= 1, 'Chinese topic search must find topics containing 公司');

  // Synchronous hydration latency check (< 1ms per topic across 100 topics)
  const sample100 = TOPICS_1600.topics.slice(0, 100);
  const t0 = performance.now();
  let hydratedWordCount = 0;
  for (const topic of sample100) {
    assert.ok(Array.isArray(topic.w) && topic.w.length >= 6);
    for (const w of topic.w) {
      const entry = getIndexEntrySync(w);
      assert.ok(entry && entry.w === w, `Topic ${topic.id} word "${w}" must hydrate via getIndexEntrySync`);
      assert.equal(hasDictWord(w), true);
      hydratedWordCount += 1;
    }
  }
  const avgMsPerTopic = (performance.now() - t0) / sample100.length;
  assert.ok(hydratedWordCount >= 600);
  assert.ok(avgMsPerTopic < 1, `Expected < 1ms/topic hydration, got ${avgMsPerTopic.toFixed(4)}ms/topic`);
});

// ============================================================================
// TEST 10: >= 4 Examples + Inline Grammar/Usage & DOM Mount Wiring
// ============================================================================
test('10. >= 4 bilingual examples + usage_notes/grammar_guide/common_mistakes_vi & DOM hooks in index.html/src/app.js', () => {
  hydrateAllV4Data();

  for (const w of ['肚子', '阿里巴巴', '朋友', '鳝']) {
    const entry = CURATED_RICH[w] || getIndexEntrySync(w);
    const pack = buildWordPracticePackV3(entry, { seed: 0, includeVisualCard: false, includeRelatedChain: false });
    assert.ok(pack.examples.length >= 4, `${w} must have >= 4 examples`);
    for (const ex of pack.examples.slice(0, 4)) {
      assert.ok(ex.cn && ex.py && ex.vi, `${w} examples must be complete bilingual tuples`);
    }
    assert.ok(Array.isArray(pack.usage_notes) && pack.usage_notes.length >= 1, `${w} missing usage_notes`);
    assert.ok(Array.isArray(pack.common_mistakes_vi) && pack.common_mistakes_vi.length >= 1, `${w} missing common_mistakes_vi`);
    assert.ok(pack.grammar_guide && pack.grammar_guide.patterns.length >= 1, `${w} missing grammar_guide.patterns`);
  }

  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'src/app.js'), 'utf8');
  for (const mountId of ['detailInlineGrammar', 'hskExamStudioMount', 'studyTopics1600Mount']) {
    assert.ok(indexHtml.includes(`id="${mountId}"`), `index.html must declare #${mountId}`);
    assert.ok(appJs.includes(mountId), `src/app.js must wire #${mountId}`);
  }
});

// ============================================================================
// TEST 11: Zero-Wipe Storage & Service Worker Preservation
// ============================================================================
test('11. Zero-Wipe Storage & SW: preserves legacy vocab/notes/prefs/shards keys and adds hancidian-content-v5.0.0', () => {
  assert.equal(DEFAULT_NOTEBOOK, 'alibaba');
  assert.equal(V3_STORAGE_KEYS.DISPLAY_PREFS, 'alibaba_display_prefs_v3');

  const cloudSync = fs.readFileSync(path.join(ROOT_DIR, 'src/services/cloud_sync.js'), 'utf8');
  assert.ok(cloudSync.includes('alibaba_hanzii_vocab_v1'), 'cloud_sync.js must preserve alibaba_hanzii_vocab_v1');

  const dictEngine = fs.readFileSync(path.join(ROOT_DIR, 'src/services/dict_engine.js'), 'utf8');
  assert.ok(dictEngine.includes('alibaba_dict_user_notes_v1'), 'dict_engine.js must preserve alibaba_dict_user_notes_v1');

  const sw = fs.readFileSync(path.join(ROOT_DIR, 'sw.js'), 'utf8');
  assert.ok(sw.includes('alibaba-hanzii-shards-v2'), 'sw.js must preserve alibaba-hanzii-shards-v2');
  assert.ok(sw.includes('hancidian-v5.1.0'), 'sw.js must declare hancidian-v5.1.0');
  assert.ok(sw.includes('hancidian-content-v5.1.0'), 'sw.js must declare hancidian-content-v5.1.0');
});

// ============================================================================
// TEST 12: Chrome Extension v5.0.0 & Release Zip Packaging
// ============================================================================
test('12. Chrome Extension v5.0.0: manifest, Jade/Amber Arial popup, v5.0.0 zip & 4 legacy zips preserved', () => {
  const manifest = readJson(path.join(ROOT_DIR, 'chrome-extension', 'manifest.json'));
  const popupHtml = fs.readFileSync(path.join(ROOT_DIR, 'chrome-extension', 'popup.html'), 'utf8');
  const popupCss = fs.readFileSync(path.join(ROOT_DIR, 'chrome-extension', 'popup.css'), 'utf8');

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '5.0.0');
  assert.ok(manifest.name.includes('HanCidian Sync'), `Unexpected extension name: ${manifest.name}`);
  assert.ok(manifest.host_permissions.includes('https://hanzii.net/*'), 'manifest must keep https://hanzii.net/*');
  assert.ok(
    manifest.host_permissions.includes('https://quycryparis-cyber.github.io/*'),
    'manifest must include https://quycryparis-cyber.github.io/*',
  );
  assert.equal(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length, 2);

  assert.ok(popupHtml.includes('HanCidian') && popupHtml.includes('v5.0.0'));
  assert.ok(popupCss.includes('#0D9488'), 'popup.css must use Scholar Jade #0D9488');
  assert.ok(popupCss.includes('#F59E0B'), 'popup.css must use Amber Gold #F59E0B');
  assert.match(popupCss, /font-family:\s*Arial/i);

  for (const zipName of [
    'hanzii-alibaba-extension-v5.0.0.zip',
    'hanzii-alibaba-extension-v4.0.0.zip',
    'hanzii-alibaba-extension-v3.0.0.zip',
    'hanzii-alibaba-extension-v2.0.0.zip',
    'hanzii-alibaba-extension-v1.1.0.zip',
  ]) {
    const zipPath = path.join(RELEASES_DIR, zipName);
    assert.equal(fs.existsSync(zipPath), true, `${zipName} must exist`);
    assert.ok(fs.statSync(zipPath).size > 4000, `${zipName} must be > 4,000 bytes`);
  }
});
