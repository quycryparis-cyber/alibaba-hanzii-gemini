import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_VOICE_PREFS,
  NEURAL_VOICES,
  _resetVoicePrefsForTests,
  getActiveVoiceSummary,
  getVoicePrefs,
  setVoicePrefs,
} from '../src/services/speech_engine.js';
import {
  auditChineseNaturalness,
  auditVietnameseNaturalness,
  naturalizeChineseText,
  naturalizeVietnameseText,
} from '../src/core/van_phong_tu_nhien.js';
import {
  autoTranslateText,
  detectLanguageDirection,
} from '../src/services/auto_translate_engine.js';
import {
  PRACTICE_MODES,
  WritingBoardController,
  scoreStrokeMasks,
} from '../src/services/writing_board.js';
import {
  HSK_CURRICULUM_MATRIX,
  SIMPLE_HSK12_RADICALS,
  getCurriculumForLevel,
} from '../src/core/hsk_curriculum_matrix.js';
import {
  getPrebuiltHomeworkPack,
} from '../src/services/homework_ai.js';
import {
  buildWordPracticePackV3,
} from '../src/services/procedural_exercise_engine.js';
import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
} from '../src/services/dict_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function makeCrossMask(size = 128, shiftX = 0, shiftY = 0, halfWidth = 4) {
  const mask = new Uint8Array(size * size);
  const cx = Math.floor(size / 2) + shiftX;
  const cy = Math.floor(size / 2) + shiftY;
  const span = Math.floor(size * 0.3);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const onHoriz = Math.abs(y - cy) <= halfWidth && Math.abs(x - cx) <= span;
      const onVert = Math.abs(x - cx) <= halfWidth && Math.abs(y - cy) <= span;
      if (onHoriz || onVert) {
        mask[y * size + x] = 1;
      }
    }
  }
  return mask;
}

// ============================================================================
// 1. UNIFIED NEURAL AI VOICE ENGINE (FEMALE DEFAULT + MALE SWITCH)
// ============================================================================
test('1. Unified Neural AI Voice prefs default to Female (Xiaoxiao) and persist Male (Yunxi)', () => {
  _resetVoicePrefsForTests();

  const initial = getVoicePrefs();
  assert.equal(initial.gender, 'female');
  assert.equal(initial.gender, DEFAULT_VOICE_PREFS.gender);
  assert.equal(NEURAL_VOICES.female, 'zh-CN-XiaoxiaoNeural');
  assert.equal(NEURAL_VOICES.male, 'zh-CN-YunxiNeural');

  const summaryFemale = getActiveVoiceSummary();
  assert.equal(summaryFemale.gender, 'female');
  assert.equal(summaryFemale.voiceId, 'zh-CN-XiaoxiaoNeural');

  const updated = setVoicePrefs({
    gender: 'male',
    rate: 0.96,
    ttsProxyUrl: 'https://worker.example.com/',
  });
  assert.equal(updated.gender, 'male');
  assert.equal(updated.rate, 0.96);
  assert.equal(updated.ttsProxyUrl, 'https://worker.example.com');

  const reloaded = getVoicePrefs();
  assert.equal(reloaded.gender, 'male');
  assert.equal(reloaded.ttsProxyUrl, 'https://worker.example.com');

  const summaryMale = getActiveVoiceSummary();
  assert.equal(summaryMale.gender, 'male');
  assert.equal(summaryMale.voiceId, 'zh-CN-YunxiNeural');
  assert.equal(summaryMale.mode, 'proxy_neural');

  // Verify speech_engine.js routes through Neural AI voice selection (no bare generic legacy voice picker)
  const speechSrc = fs.readFileSync(path.join(ROOT, 'src/services/speech_engine.js'), 'utf8');
  assert.match(speechSrc, /pickChineseNeuralVoices/);
  assert.match(speechSrc, /zh-CN-XiaoxiaoNeural/);
  assert.match(speechSrc, /zh-CN-YunxiNeural/);
  assert.doesNotMatch(speechSrc, /speakLegacySystemTts/);

  _resetVoicePrefsForTests();
});

// ============================================================================
// 2. BILINGUAL VANPHONGTUNHIEN (ZH -> VI AND VI -> ZH)
// ============================================================================
test('2. Bilingual VanPhongTuNhien smooths both ZH->VI calques and VI->ZH Chinese prose', () => {
  // ZH -> VI calque smoothing
  const rawVi = 'Của tôi bạn bè ở trong nhà ăn cơm và bị khen ngợi vì tiến hành kiểm tra rất cẩn thận.';
  const beforeViAudit = auditVietnameseNaturalness(rawVi);
  const smoothVi = naturalizeVietnameseText(rawVi);
  const afterViAudit = auditVietnameseNaturalness(smoothVi);

  assert.match(smoothVi, /Bạn của tôi/i);
  assert.match(smoothVi, /ăn cơm ở nhà/i);
  assert.match(smoothVi, /được khen ngợi/i);
  assert.doesNotMatch(smoothVi, /tiến hành kiểm tra/i);
  assert.ok(
    afterViAudit.aiRiskScore < beforeViAudit.aiRiskScore,
    `Expected VI aiRiskScore to drop (${beforeViAudit.aiRiskScore} -> ${afterViAudit.aiRiskScore})`,
  );

  // VI -> ZH naturalization & audit
  const rawZh = '在明天我们去吃饭在餐厅，非常很喜欢去喝茶，今天冷很多！！';
  const beforeZhAudit = auditChineseNaturalness(rawZh);
  assert.ok(beforeZhAudit.aiRiskScore >= 30, `Expected robotic Chinese risk >= 30, got ${beforeZhAudit.aiRiskScore}`);
  assert.ok(beforeZhAudit.issues.length >= 2);

  const zhNatural = naturalizeChineseText(rawZh, 'natural');
  assert.equal(zhNatural.changed, true);
  assert.ok(zhNatural.changes.length >= 3);
  assert.match(zhNatural.naturalized, /我们明天/);
  assert.match(zhNatural.naturalized, /去餐厅吃饭/);
  assert.match(zhNatural.naturalized, /非常喜欢喝茶/);
  assert.match(zhNatural.naturalized, /冷得多/);
  assert.doesNotMatch(zhNatural.naturalized, /！！/);
  assert.ok(
    zhNatural.audit.aiRiskScore < beforeZhAudit.aiRiskScore,
    `Expected ZH aiRiskScore to drop (${beforeZhAudit.aiRiskScore} -> ${zhNatural.audit.aiRiskScore})`,
  );

  // Formal Chinese register option
  const zhFormal = naturalizeChineseText('谢谢你帮我，但是我觉得马上处理。', 'formal');
  assert.match(zhFormal.naturalized, /非常感谢您/);
  assert.match(zhFormal.naturalized, /然而/);
  assert.match(zhFormal.naturalized, /我认为/);
});

// ============================================================================
// 3. AUTO-TRANSLATE ENGINE (0-API-KEY WATERFALL + OFFLINE FALLBACK + NATURAL)
// ============================================================================
test('3. autoTranslateText detects direction, translates offline & online, and naturalizes automatically', async () => {
  assert.equal(detectLanguageDirection('我明天想去北京看朋友'), 'zh-vi');
  assert.equal(detectLanguageDirection('Tôi muốn tìm nhà cung cấp uy tín'), 'vi-zh');
  assert.equal(detectLanguageDirection('Xin chào, cảm ơn bạn nhiều'), 'vi-zh');

  // Hydrate minimal dictionary index for offline MFM test
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    searchIndexExt: [
      ['我', 'wǒ', 'NGÃ', 'tôi'],
      ['喜欢', 'xǐhuan', 'HỶ HOAN', 'thích'],
      ['学习', 'xuéxí', 'HỌC TẬP', 'học tập'],
      ['中文', 'Zhōngwén', 'TRUNG VĂN', 'tiếng Trung'],
      ['供应商', 'gōngyìngshāng', 'CUNG ỨNG THƯƠNG', 'nhà cung cấp'],
      ['样品', 'yàngpǐn', 'DẠNG PHẨM', 'hàng mẫu'],
    ],
  });

  // Offline ZH -> VI
  const offZhVi = await autoTranslateText('我喜欢学习中文', {
    direction: 'auto',
    forceOffline: true,
    applyNaturalStyle: true,
  });
  assert.equal(offZhVi.ok, true);
  assert.equal(offZhVi.direction, 'zh-vi');
  assert.equal(offZhVi.source, 'offline_dict');
  assert.match(offZhVi.translation.toLowerCase(), /tôi/);
  assert.match(offZhVi.translation.toLowerCase(), /tiếng trung/);
  assert.ok(offZhVi.pinyin.includes('wǒ'));
  assert.ok(offZhVi.natural_audit && typeof offZhVi.natural_audit.aiRiskScore === 'number');

  // Offline VI -> ZH
  const offViZh = await autoTranslateText('Xin chào, tôi rất thích học tiếng Trung', {
    direction: 'auto',
    forceOffline: true,
    applyNaturalStyle: true,
  });
  assert.equal(offViZh.ok, true);
  assert.equal(offViZh.direction, 'vi-zh');
  assert.equal(offViZh.source, 'offline_dict');
  assert.match(offViZh.translation, /你好/);
  assert.match(offViZh.translation, /中文/);
  assert.ok(offViZh.pinyin.length > 0);

  // Mocked online Google GTX response with VI->ZH calque auto-naturalized
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return [[['在明天我们去吃饭在餐厅', 'Ngày mai chúng tôi đi ăn ở nhà hàng', null, null]]];
    },
  });
  const onViZh = await autoTranslateText('Ngày mai chúng tôi đi ăn ở nhà hàng', {
    direction: 'vi-zh',
    style: 'natural',
    applyNaturalStyle: true,
    fetchImpl: mockFetch,
  });
  assert.equal(onViZh.ok, true);
  assert.equal(onViZh.source, 'google_gtx');
  assert.equal(onViZh.raw_translation, '在明天我们去吃饭在餐厅');
  assert.equal(onViZh.translation, '我们明天去餐厅吃饭');
  assert.ok(onViZh.improvements.length >= 1);

  _resetDictionaryForTests();
});

// ============================================================================
// 4. FREEHAND WRITING BOARD & DEVIATION SCORING
// ============================================================================
test('4. Freehand Writing scoreStrokeMasks scores exact > shifted > empty and defaults to freehand mode', () => {
  const size = 128;
  const refMask = makeCrossMask(size, 0, 0, 4);
  const exactMask = makeCrossMask(size, 0, 0, 4);
  const slightShiftMask = makeCrossMask(size, 5, 4, 4);
  const farShiftMask = makeCrossMask(size, 28, -26, 4);
  const emptyMask = new Uint8Array(size * size);

  const exactRes = scoreStrokeMasks(refMask, exactMask, size);
  const slightRes = scoreStrokeMasks(refMask, slightShiftMask, size);
  const farRes = scoreStrokeMasks(refMask, farShiftMask, size);
  const emptyRes = scoreStrokeMasks(refMask, emptyMask, size);

  assert.ok(exactRes.score >= 95, `Expected exact score >= 95, got ${exactRes.score}`);
  assert.ok(exactRes.deviationPct <= 5, `Expected exact deviationPct <= 5, got ${exactRes.deviationPct}`);
  assert.ok(
    slightRes.score >= 70 && slightRes.score <= exactRes.score,
    `Expected slight shift forgiving score (>=70), got ${slightRes.score}`,
  );
  assert.ok(
    farRes.score < slightRes.score && farRes.deviationPct > slightRes.deviationPct,
    `Expected far shift worse than slight shift (score ${farRes.score} vs ${slightRes.score})`,
  );
  assert.equal(emptyRes.score, 0);
  assert.equal(emptyRes.deviationPct, 100);

  // WritingBoardController defaults to 'freehand' and supports switching/undo/clear in Node
  const statusEl = { textContent: '', dataset: {} };
  const ctrl = new WritingBoardController(null, statusEl, null);
  assert.equal(ctrl.practiceMode, PRACTICE_MODES.FREEHAND);
  assert.equal(ctrl.getPracticeMode(), 'freehand');
  assert.equal(ctrl.setPracticeMode('guided'), 'guided');
  assert.equal(ctrl.setPracticeMode('freehand'), 'freehand');
  ctrl.strokes.push([{ x: 10, y: 10 }, { x: 40, y: 40 }]);
  assert.equal(ctrl.getStrokeCount(), 1);
  assert.equal(ctrl.undoStroke(), 0);
  ctrl.clearBoard();
  assert.equal(ctrl.getStrokeCount(), 0);
});

// ============================================================================
// 5. HSK 1-9 CURRICULUM MATRIX + ZERO PLACEHOLDER / NONSENSE COLLOCATIONS
// ============================================================================
test('5. HSK 1-9 Curriculum Matrix (50 radicals, HSK 1-2 forceShowPinyin) & zero placeholder/nonsense collocations', () => {
  assert.equal(SIMPLE_HSK12_RADICALS.length, 50);
  for (const r of SIMPLE_HSK12_RADICALS) {
    assert.ok(r.radical && r.pinyin && r.han_viet && r.meaning_vi);
    assert.ok(Array.isArray(r.examples) && r.examples.length >= 2);
  }

  assert.equal(getCurriculumForLevel('HSK 1').forceShowPinyin, true);
  assert.equal(getCurriculumForLevel('HSK 2').forceShowPinyin, true);
  assert.equal(getCurriculumForLevel('HSK 1-2').forceShowPinyin, true);
  assert.equal(getCurriculumForLevel('HSK 3').forceShowPinyin, false);
  assert.equal(getCurriculumForLevel('HSK 4').forceShowPinyin, false);
  assert.equal(getCurriculumForLevel('HSK 5').forceShowPinyin, false);
  assert.equal(getCurriculumForLevel('HSK 6').forceShowPinyin, false);
  assert.equal(getCurriculumForLevel('HSK 7-9').forceShowPinyin, false);
  assert.ok(HSK_CURRICULUM_MATRIX['1'] && HSK_CURRICULUM_MATRIX['7-9']);

  // Verify homework_ai packs across HSK 1, 2, 3-4, 5-6, 7-9
  const levels = ['HSK 1', 'HSK 2', 'HSK 3-4', 'HSK 5-6', 'HSK 7-9'];
  for (const lvl of levels) {
    const res = getPrebuiltHomeworkPack({
      words: [],
      sourceMode: 'hsk',
      topic: 'unique_china',
      difficulty: lvl,
      seed: 1,
    });
    const pack = res.pack || res;
    const expectedForcePy = lvl === 'HSK 1' || lvl === 'HSK 2';
    assert.equal(
      Boolean(pack.force_show_pinyin),
      expectedForcePy,
      `Level ${lvl} force_show_pinyin should be ${expectedForcePy}`,
    );

    const dump = JSON.stringify(pack);
    assert.doesNotMatch(dump, /từ vựng tiếng Trung/i, `Found placeholder in homework pack (${lvl})`);
    assert.doesNotMatch(dump, /三本影响/, `Found broken collocation 三本影响 in homework pack (${lvl})`);
    assert.doesNotMatch(dump, /仔细检查了这个/, `Found broken collocation 仔细检查了这个 in homework pack (${lvl})`);
  }

  // Verify procedural_exercise_engine handles 大学生 -> sinh viên đại học and abstract noun 影响 cleanly
  const studentPack = buildWordPracticePackV3(
    { w: '大学生', py: 'dàxuéshēng', vi: 'sinh viên đại học', hsk: 'HSK 2' },
    { seed: 7 },
  );
  const studentDump = JSON.stringify({
    mc: studentPack.mc_quizzes,
    vi_to_zh: studentPack.vi_to_zh_tasks,
    word_order: studentPack.word_order_puzzles,
  });
  assert.match(studentDump, /sinh viên đại học/i);
  assert.doesNotMatch(studentDump, /từ vựng tiếng Trung/i);

  const impactPack = buildWordPracticePackV3(
    { w: '影响', py: 'yǐngxiǎng', vi: 'ảnh hưởng; tác động', hsk: 'HSK 3' },
    { seed: 11 },
  );
  const impactDump = JSON.stringify({
    mc: impactPack.mc_quizzes,
    vi_to_zh: impactPack.vi_to_zh_tasks,
    word_order: impactPack.word_order_puzzles,
  });
  assert.doesNotMatch(impactDump, /三本影响/);
  assert.doesNotMatch(impactDump, /仔细检查了这个/);
  assert.doesNotMatch(impactDump, /từ vựng tiếng Trung/i);
});

// ============================================================================
// 6. TET 2027 ASSETS, CSS HYGIENE & v6.0.0 UI/DOM WIRING
// ============================================================================
test('6. Tet 2027 SVGs, styles_v6_tet2027.css hygiene, and v6.0.0 HTML/Toolbar wiring exist', () => {
  const darkSvgPath = path.join(ROOT, 'assets/bg_tet_2027_dark.svg');
  const lightSvgPath = path.join(ROOT, 'assets/bg_tet_2027_light.svg');
  const v6CssPath = path.join(ROOT, 'src/styles_v6_tet2027.css');
  const indexHtmlPath = path.join(ROOT, 'index.html');
  const toolbarPath = path.join(ROOT, 'src/ui/display_toolbar.js');
  const appJsPath = path.join(ROOT, 'src/app.js');

  assert.ok(fs.existsSync(darkSvgPath), 'Missing assets/bg_tet_2027_dark.svg');
  assert.ok(fs.existsSync(lightSvgPath), 'Missing assets/bg_tet_2027_light.svg');
  assert.ok(fs.readFileSync(darkSvgPath, 'utf8').includes('<svg'));
  assert.ok(fs.readFileSync(lightSvgPath, 'utf8').includes('<svg'));

  const v6Css = fs.readFileSync(v6CssPath, 'utf8');
  assert.doesNotMatch(v6Css, /font-weight\s*:\s*(800|900)\b/i, 'styles_v6_tet2027.css must not use font-weight 800/900');
  assert.doesNotMatch(v6Css, /Segoe UI/i, 'styles_v6_tet2027.css must not use Segoe UI');

  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  assert.match(html, /<html[^>]*data-theme="dark"[^>]*data-bg-theme="tet2027"/);
  assert.match(html, /styles_v4_hancidian\.css[^>]*>\s*<link[^>]*styles_v6_tet2027\.css\?v=\d+\.\d+\.\d+/);

  const requiredHtmlIds = [
    'btnThemeQuickToggle',
    'btnBgThemeToggle',
    'cfgBgTheme',
    'cfgBgBrightnessRange',
    'cfgBgBrightnessVal',
    'cfgVoiceGender',
    'chkTransNaturalStyle',
    'transChineseStyle',
    'transSourceBadge',
    'transDiffBox',
    'btnHwModeFreehand',
    'btnHwModeGuided',
    'btnHwModalEvaluate',
    'btnHwModalUndo',
    'btnHwModalClear',
    'hwModalScoreCard',
    'hwCurriculumBanner',
  ];
  for (const id of requiredHtmlIds) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing id="${id}"`);
  }

  const toolbarSrc = fs.readFileSync(toolbarPath, 'utf8');
  assert.match(toolbarSrc, /voiceGenderGroup/);
  assert.match(toolbarSrc, /getVoicePrefs/);
  assert.match(toolbarSrc, /setVoicePrefs/);

  const appSrc = fs.readFileSync(appJsPath, 'utf8');
  assert.match(appSrc, /hancidian_appearance_v6/);
  assert.match(appSrc, /autoTranslateText/);
  assert.match(appSrc, /auditChineseNaturalness/);
  assert.match(appSrc, /getCurriculumForLevel/);
  assert.match(appSrc, /evaluateFreehand/);
  assert.match(appSrc, /setPracticeMode/);
});
