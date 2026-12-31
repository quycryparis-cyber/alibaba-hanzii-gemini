import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  getDictMeta,
  getS2TStats,
  searchBilingual,
  toSimplified,
  toTraditional,
  formatScriptText,
} from '../src/services/dict_engine.js';
import {
  getPrebuiltHomeworkPack,
  gradeTranslationWithGemini,
} from '../src/services/homework_ai.js';
import {
  _resetDisplayPrefsForTests,
  applyDisplayPrefsToDocument,
  bindClickToPeek,
  getDisplayPrefs,
  loadDisplayPrefs,
  refreshScriptNodesInDom,
  saveDisplayPrefs,
  setScriptMode,
  toggleHidePinyin,
  toggleHideVietnamese,
} from '../src/services/display_prefs.js';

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

function hydrateFull72k() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta,
    searchIndex,
    searchIndexExt,
    curatedRich,
    radicals,
    s2tMap,
  });
}

function createFakeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) { set.add(c); return true; }
      set.delete(c); return false;
    },
  };
}

function createFakeEl(tagName, { classes = [], attrs = {}, textContent = '', value = '', parent = null } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const el = {
    tagName: tagName.toUpperCase(),
    classList: createFakeClassList(classes),
    textContent,
    innerHTML: textContent,
    value,
    parentElement: parent,
    parentNode: parent,
    children: [],
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    removeAttribute: (k) => attrMap.delete(k),
    hasAttribute: (k) => attrMap.has(k),
  };
  if (parent) parent.children.push(el);
  return el;
}

test('v3.7 s2t_map.json loads all 4 tables cleanly via _hydrateDictionaryData and getS2TStats', () => {
  hydrateFull72k();
  const stats = getS2TStats();
  assert.equal(stats.loaded, true);
  assert.ok(stats.s2t_chars >= 2000, `Expected >= 2000 s2t_chars, got ${stats.s2t_chars}`);
  assert.ok(stats.s2t_phrases >= 1000, `Expected >= 1000 s2t_phrases, got ${stats.s2t_phrases}`);
  assert.ok(stats.t2s_chars >= 2500, `Expected >= 2500 t2s_chars, got ${stats.t2s_chars}`);
  assert.ok(stats.t2s_phrases >= 50, `Expected >= 50 t2s_phrases, got ${stats.t2s_phrases}`);
});

test('v3.8 Zero dirty Traditional conversions on all 7 cultural readings & all 30 curated_rich entries', () => {
  hydrateFull72k();

  const FORBIDDEN_TRAD = ['阿裡巴巴', '麵子', '下麵', '鬆花江', '臺風', '哪裏', '這裏', '十裡'];

  // Explicit context-sensitive accuracy assertions
  assert.equal(toTraditional('阿里巴巴'), '阿里巴巴');
  assert.equal(toTraditional('面子'), '面子');
  assert.equal(toTraditional('下面'), '下面');
  assert.equal(toTraditional('松花江'), '松花江');
  assert.equal(toTraditional('台风'), '颱風');
  assert.equal(toTraditional('头发'), '頭髮');
  assert.equal(toTraditional('这里'), '這裡');
  assert.equal(toTraditional('哪里'), '哪裡');
  assert.equal(toTraditional('十里'), '十里');
  assert.equal(toTraditional('面条'), '麵條');
  assert.equal(formatScriptText('学习', '', 'both'), '学习 (學習)');
  assert.equal(formatScriptText('阿里巴巴', '', 'both'), '阿里巴巴');

  // All 7 cultural readings in homework_ai.js
  const topics = [
    'unique_china',
    'street_food_tea',
    'world_festivals',
    'alibaba_hangzhou',
    'chinese_etiquette',
    'world_wonders_travel',
    'china_youth_life',
  ];
  for (const topic of topics) {
    const pack = getPrebuiltHomeworkPack({ topic });
    const tradTitle = toTraditional(pack.cultural_reading.title_cn);
    const tradPassage = toTraditional(pack.cultural_reading.passage_cn);
    for (const bad of FORBIDDEN_TRAD) {
      assert.equal(tradTitle.includes(bad), false, `Topic ${topic} title produced forbidden "${bad}"`);
      assert.equal(tradPassage.includes(bad), false, `Topic ${topic} passage produced forbidden "${bad}"`);
    }
  }

  // All 30 curated_rich.json entries (headwords + examples)
  const curatedKeys = Object.keys(curatedRich);
  assert.equal(curatedKeys.length, 30);
  for (const key of curatedKeys) {
    const entry = curatedRich[key];
    const tradW = toTraditional(entry.w, entry.tr || '');
    for (const bad of FORBIDDEN_TRAD) {
      assert.equal(tradW.includes(bad), false, `Curated "${key}" produced forbidden "${bad}"`);
    }
    for (const g of entry.pos_defs || []) {
      for (const item of g.items || []) {
        for (const ex of item.examples || []) {
          const tradEx = toTraditional(ex.cn);
          for (const bad of FORBIDDEN_TRAD) {
            assert.equal(tradEx.includes(bad), false, `Curated "${key}" example produced forbidden "${bad}"`);
          }
        }
      }
    }
  }
});

test('v3.9 toSimplified resolves 11 high-risk Traditional collision & multi-char cases accurately', () => {
  hydrateFull72k();

  const cases = [
    ['妳', '你'],
    ['乾隆', '乾隆'],
    ['颱風', '台风'],
    ['頭髪', '头发'],
    ['頭髮', '头发'],
    ['學習', '学习'],
    ['供應商', '供应商'],
    ['採購', '采购'],
    ['縫', '缝'],
    ['這裡', '这里'],
    ['鐘錶', '钟表'],
  ];

  for (const [trad, expectedSimp] of cases) {
    assert.equal(
      toSimplified(trad),
      expectedSimp,
      `toSimplified("${trad}") expected "${expectedSimp}", got "${toSimplified(trad)}"`,
    );
  }
});

test('v3.10 Full 72,000/72,000 bilingual search supports Traditional queries and search_index_ext.json entries', () => {
  hydrateFull72k();

  const dMeta = getDictMeta();
  assert.equal(dMeta.indexed_entries, 72000, `Expected 72000 indexed entries, got ${dMeta.indexed_entries}`);
  assert.equal(dMeta.ext_loaded, true);

  // Traditional queries map cleanly to Simplified canonical entries
  const tradQueries = [
    ['學習', '学习'],
    ['供應商', '供应商'],
    ['採購', '采购'],
    ['縫', '缝'],
  ];
  for (const [qTrad, expectedW] of tradQueries) {
    const hits = searchBilingual(qTrad, 'cn', 8);
    assert.ok(hits.length > 0, `No results for Traditional query "${qTrad}"`);
    assert.equal(hits[0].w, expectedW, `Top hit for "${qTrad}" must be "${expectedW}", got "${hits[0].w}"`);
    assert.ok(typeof hits[0].tr === 'string' && hits[0].tr.length > 0);
  }

  // Extended 24,000 words (search_index_ext.json) are directly searchable
  const extSamples = [searchIndexExt[0], searchIndexExt[8000], searchIndexExt[16000], searchIndexExt[23999]];
  for (const tuple of extSamples) {
    const word = tuple[0];
    const hits = searchBilingual(word, 'cn', 5);
    assert.ok(
      hits.some((h) => h.w === word),
      `searchBilingual must find search_index_ext.json word "${word}"`,
    );
  }
});

test('v3.11 display_prefs manages hidePinyin, hideVietnamese, scriptMode, click-to-peek & in-place DOM refresh', () => {
  _resetDisplayPrefsForTests();
  hydrateFull72k();

  const initial = loadDisplayPrefs();
  assert.deepEqual(initial, { hidePinyin: false, hideVietnamese: false, scriptMode: 'simplified' });

  toggleHidePinyin();
  toggleHideVietnamese();
  setScriptMode('traditional');
  assert.deepEqual(getDisplayPrefs(), { hidePinyin: true, hideVietnamese: true, scriptMode: 'traditional' });

  // Fake document with body, documentElement, data-cn-simp nodes, editable input & .vp-no-hide
  const body = createFakeEl('body');
  const htmlEl = createFakeEl('html');
  const hanziNode = createFakeEl('span', { attrs: { 'data-cn-simp': '供应商' }, textContent: '供应商', parent: body });
  const inputNode = createFakeEl('input', { attrs: { 'data-cn-simp': '学习' }, value: '我的输入保持不变', parent: body });
  const peekablePy = createFakeEl('span', { classes: ['vp-pinyin'], textContent: 'gōngyìngshāng', parent: body });
  const noHideWrap = createFakeEl('div', { classes: ['vp-no-hide'], parent: body });
  const protectedVi = createFakeEl('span', { classes: ['vp-vi'], textContent: 'nhà cung cấp', parent: noHideWrap });

  const clickListeners = [];
  const fakeDoc = {
    body,
    documentElement: htmlEl,
    querySelectorAll: (sel) => {
      if (sel === '[data-cn-simp]') return [hanziNode, inputNode];
      if (sel === '.vp-pinyin.vp-peeked') return peekablePy.classList.contains('vp-peeked') ? [peekablePy] : [];
      if (sel === '.vp-vi.vp-peeked') return [];
      return [];
    },
    addEventListener: (ev, fn) => { if (ev === 'click') clickListeners.push(fn); },
    removeEventListener: (ev, fn) => {
      const idx = clickListeners.indexOf(fn);
      if (idx >= 0) clickListeners.splice(idx, 1);
    },
  };
  peekablePy.ownerDocument = fakeDoc;
  protectedVi.ownerDocument = fakeDoc;

  applyDisplayPrefsToDocument(fakeDoc);
  assert.equal(body.classList.contains('vp-hide-pinyin'), true);
  assert.equal(body.classList.contains('vp-hide-vi'), true);
  assert.equal(body.classList.contains('vp-script-trad'), true);

  // In-place refresh converts span without mutating <input> value or recreating node
  const updatedCount = refreshScriptNodesInDom(fakeDoc, toTraditional, 'traditional');
  assert.equal(updatedCount, 1);
  assert.equal(hanziNode.textContent, '供應商');
  assert.equal(inputNode.value, '我的输入保持不变', 'Editable input state must remain 100% preserved');

  // Switch to 'both' mode
  saveDisplayPrefs({ scriptMode: 'both' });
  refreshScriptNodesInDom(fakeDoc, toTraditional, 'both');
  assert.ok(hanziNode.innerHTML.includes('供应商') && hanziNode.innerHTML.includes('供應商'));

  // Click-to-peek works on .vp-pinyin but skips elements inside .vp-no-hide
  const unbind = bindClickToPeek(fakeDoc);
  assert.equal(clickListeners.length, 1);
  clickListeners[0]({ target: peekablePy });
  assert.equal(peekablePy.classList.contains('vp-peeked'), true);
  clickListeners[0]({ target: protectedVi });
  assert.equal(protectedVi.classList.contains('vp-peeked'), false, '.vp-no-hide must block click-to-peek');
  unbind();
  _resetDisplayPrefsForTests();
});

test('v3.12 gradeTranslationWithGemini accepts Traditional Chinese answers with high/perfect score', async () => {
  hydrateFull72k();

  // Exact Traditional equivalent of reference sentence -> 10/10
  const exactRes = await gradeTranslationWithGemini({
    vietnamesePrompt: 'Hôm nay tôi đang sử dụng nhà cung cấp trong công việc.',
    requiredWords: ['供应商'],
    userAnswerCn: '今天我在工作中使用了供應商。',
    referenceCn: '今天我在工作中使用了供应商。',
    settings: { geminiApiKey: '' },
  });
  assert.equal(exactRes.score_10, 10, `Expected 10/10 for exact Traditional answer, got ${exactRes.score_10}`);
  assert.deepEqual(exactRes.used_required_words, ['供应商']);
  assert.deepEqual(exactRes.missing_required_words, []);

  // Natural Traditional paraphrase using required word -> high score (>= 8/10)
  const paraRes = await gradeTranslationWithGemini({
    vietnamesePrompt: 'Xin gửi giúp tôi thông tin mới nhất về thu mua trước thứ Sáu.',
    requiredWords: ['采购'],
    userAnswerCn: '請在星期五之前發給我最新的採購信息。',
    referenceCn: '请在星期五之前发给我最新的采购信息。',
    settings: { geminiApiKey: '' },
  });
  assert.ok(paraRes.score_10 >= 9, `Expected >= 9/10 for Traditional answer, got ${paraRes.score_10}`);
  assert.deepEqual(paraRes.used_required_words, ['采购']);
});
