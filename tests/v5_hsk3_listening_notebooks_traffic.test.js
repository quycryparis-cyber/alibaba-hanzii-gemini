import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_NOTEBOOK } from '../src/core/vocab_schema.js';
import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
} from '../src/services/dict_engine.js';
import {
  HSK_AUDIO_FILES,
  getHskAudioAssets,
  getHskListeningSpeed,
} from '../src/services/hsk_audio_engine.js';
import {
  buildHsk3Exam,
  clearExamCorpusCache,
  gradeHsk3Exam,
  hydrateExamCorpus,
  hydrateListeningCorpus,
} from '../src/services/hsk3_exam_engine.js';
import {
  CULTURAL_TOPICS,
  generateHomeworkPack,
} from '../src/services/homework_ai.js';
import {
  HSK_NOTEBOOK_IDS,
  TOCFL_NOTEBOOK_IDS,
  getLevelNotebookWords,
} from '../src/ui/notebook_studio_ui.js';
import {
  _resetCloudSyncMemoryForTests,
  buildUserSheetTabName,
  getOrCreateUserIdentity,
  loadLocalVocab,
  removeWordEverywhere,
  saveUserIdentity,
  updateWordNoteEverywhere,
  upsertWordsEverywhere,
} from '../src/services/cloud_sync.js';
import {
  HOURLY_VISIT_CAP,
  _resetTrafficGuardForTests,
  getCurrentHourSlot,
  initTrafficGuard,
} from '../src/services/traffic_guard.js';
import trafficWorker from '../cloudflare/worker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');
const EXAMS_DIR = path.join(ROOT_DIR, 'data', 'exams');
const AUDIO_DIR = path.join(ROOT_DIR, 'assets', 'audio');
const RELEASES_DIR = path.join(ROOT_DIR, 'releases');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const META = readJson(path.join(DICT_DIR, 'meta.json'));
const SEARCH_INDEX = readJson(path.join(DICT_DIR, 'search_index.json'));
const SEARCH_INDEX_EXT = readJson(path.join(DICT_DIR, 'search_index_ext.json'));
const CURATED_RICH = readJson(path.join(DICT_DIR, 'curated_rich.json'));
const RADICALS = readJson(path.join(DICT_DIR, 'radicals.json'));
const HSK3_LEVELS = readJson(path.join(DICT_DIR, 'hsk3_levels.json'));
const S2T_MAP = readJson(path.join(DICT_DIR, 's2t_map.json'));
const CORPUS_4 = readJson(path.join(EXAMS_DIR, 'hsk4_order_corpus.json'));
const CORPUS_5 = readJson(path.join(EXAMS_DIR, 'hsk5_corpus.json'));
const CORPUS_6 = readJson(path.join(EXAMS_DIR, 'hsk6_corpus.json'));
const LISTEN_123 = readJson(path.join(EXAMS_DIR, 'hsk123_listening_corpus.json'));
const LISTEN_456 = readJson(path.join(EXAMS_DIR, 'hsk456_listening_corpus.json'));

const VI_ACCENT_RE =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;
const PINYIN_MARK_RE = /\{\{py:|[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;

function hydrateDictionaryV5() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta: META,
    searchIndex: SEARCH_INDEX,
    searchIndexExt: SEARCH_INDEX_EXT,
    curatedRich: CURATED_RICH,
    radicals: RADICALS,
    hsk3Levels: HSK3_LEVELS,
    s2tMap: S2T_MAP,
  });
}

function createMemoryWebStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

// ============================================================================
// TEST 1: 10 Real HSK 3.0 MP3 Audio Files & Official Listening Speeds
// ============================================================================
test('v5.1 10 real HSK 3.0 MP3 audio files (> 3 KB each, total < 1.2 MB) & getHskListeningSpeed (0.75/0.75/0.75/0.9/1/1/1)', () => {
  const expectedMp3Files = [
    HSK_AUDIO_FILES.prelude,
    HSK_AUDIO_FILES.partChime,
    HSK_AUDIO_FILES.qChime,
    HSK_AUDIO_FILES.introByLevel[1],
    HSK_AUDIO_FILES.introByLevel[2],
    HSK_AUDIO_FILES.introByLevel[3],
    HSK_AUDIO_FILES.introByLevel[4],
    HSK_AUDIO_FILES.introByLevel[5],
    HSK_AUDIO_FILES.introByLevel[6],
    HSK_AUDIO_FILES.end,
  ];
  assert.equal(expectedMp3Files.length, 10);

  let totalBytes = 0;
  for (const filename of expectedMp3Files) {
    const fullPath = path.join(AUDIO_DIR, filename);
    assert.equal(fs.existsSync(fullPath), true, `Missing HSK audio file: ${filename}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 3072, `${filename} must be > 3 KB (got ${stat.size} bytes)`);
    totalBytes += stat.size;
  }
  assert.ok(
    totalBytes < 1_200_000,
    `Total audio bundle size must be < 1.2 MB (got ${totalBytes} bytes)`,
  );

  // Speed mapping: HSK 1..3 = 0.75, HSK 4 = 0.9, HSK 5..7-9 = 1.0
  assert.equal(getHskListeningSpeed(1), 0.75);
  assert.equal(getHskListeningSpeed(2), 0.75);
  assert.equal(getHskListeningSpeed(3), 0.75);
  assert.equal(getHskListeningSpeed(4), 0.9);
  assert.equal(getHskListeningSpeed(5), 1);
  assert.equal(getHskListeningSpeed(6), 1);
  assert.equal(getHskListeningSpeed('7-9'), 1);

  const lv4Assets = getHskAudioAssets(4, '.');
  assert.equal(lv4Assets.prelude, './assets/audio/hsk3_prelude_music.mp3');
  assert.equal(lv4Assets.intro, './assets/audio/hsk3_intro_hsk4.mp3');
  assert.equal(lv4Assets.end, './assets/audio/hsk3_end.mp3');
});

// ============================================================================
// TEST 2: 600 HSK 3.0 Pure Chinese Exams + Default-Hidden Transcript UI
// ============================================================================
test('v5.2 600 HSK 3.0 exams are 100% pure Chinese (0 VI, 0 passage_title, Pinyin HSK 1-2 only, transcript hidden by default in UI)', async () => {
  hydrateDictionaryV5();
  const corpora = { 4: CORPUS_4, 5: CORPUS_5, 6: CORPUS_6 };

  let totalChecked = 0;
  for (let lv = 1; lv <= 6; lv += 1) {
    clearExamCorpusCache();
    hydrateListeningCorpus(lv <= 3 ? 'listen_123' : 'listen_456', lv <= 3 ? LISTEN_123 : LISTEN_456);
    if (lv >= 4) hydrateExamCorpus(lv, corpora[lv]);

    for (let examNo = 1; examNo <= 100; examNo += 1) {
      const { ok, exam } = await buildHsk3Exam(lv, examNo);
      assert.equal(ok, true, `HSK ${lv} #${examNo} failed`);
      assert.equal(exam.has_pinyin, lv <= 2, `HSK ${lv} #${examNo} has_pinyin mismatch`);

      for (const sec of exam.sections) {
        for (const s of [sec.title_cn, sec.title, sec.label]) {
          if (typeof s === 'string') {
            assert.equal(
              VI_ACCENT_RE.test(s.replace(/\{\{py:[^}]*\}\}/g, '')),
              false,
              `HSK ${lv} #${examNo} section leaked VI: ${s}`,
            );
          }
        }
      }

      for (const q of exam.questions) {
        assert.equal(
          String(q.passage_title || '').trim(),
          '',
          `HSK ${lv} #${examNo} ${q.id} leaked passage_title: ${q.passage_title}`,
        );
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
          const stripped = f.replace(/\{\{py:[^}]*\}\}/g, '');
          assert.equal(
            VI_ACCENT_RE.test(stripped),
            false,
            `HSK ${lv} #${examNo} ${q.id} leaked Vietnamese: ${stripped.slice(0, 60)}`,
          );
          if (lv >= 3) {
            assert.equal(
              PINYIN_MARK_RE.test(f),
              false,
              `HSK ${lv} #${examNo} ${q.id} leaked Pinyin: ${f.slice(0, 60)}`,
            );
          }
        }
        if (lv >= 3) {
          assert.ok(
            !q.prompt_py && !q.question_py && !q.pinyin && !(q.options_py && q.options_py.length),
            `HSK ${lv} #${examNo} ${q.id} must have 0 Pinyin fields`,
          );
        }
      }
      totalChecked += 1;
    }
  }
  assert.equal(totalChecked, 600);

  // Transcript must be hidden by default in UI (`hsk_exam_studio_ui.js`)
  const examUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/hsk_exam_studio_ui.js'), 'utf8');
  assert.match(examUi, /hsk-transcript-box hidden/, 'Transcript container must start with .hidden class');
  assert.match(examUi, /setElementHidden\(box,\s*true\)/, 'Transcript box must be hidden by default');
  assert.match(examUi, /data-transcript-toggle/, 'Transcript toggle button must exist');
});

// ============================================================================
// TEST 3: Exact 100 / N Scoring Formula for Listening & Reading + total_score_300
// ============================================================================
test('v5.3 Exact 100 / N scoring formula: 5.0 (1/20), 2.0 (1/50), 2.2 (1/45), 100 on full & total_score_300', async () => {
  hydrateDictionaryV5();
  clearExamCorpusCache();

  // HSK 1: 20 Listening, 20 Reading -> 1/20 = 5.0
  hydrateListeningCorpus('listen_123', LISTEN_123);
  const { exam: exam1 } = await buildHsk3Exam(1, 1);
  const g1One = gradeHsk3Exam(exam1, {
    [exam1.listening_questions[0].id]: exam1.listening_questions[0].answer,
    [exam1.reading_questions[0].id]: exam1.reading_questions[0].answer,
  });
  assert.equal(g1One.listening_score_100, 5.0);
  assert.equal(g1One.reading_score_100, 5.0);
  assert.equal(g1One.total_score_300, 10.0);
  assert.equal(g1One.passed, false);

  const full1Ans = {};
  for (const q of exam1.listening_questions) full1Ans[q.id] = q.answer;
  for (const q of exam1.reading_questions) full1Ans[q.id] = q.answer;
  for (const q of exam1.writing_questions) full1Ans[q.id] = q.answer;
  const g1Full = gradeHsk3Exam(exam1, full1Ans);
  assert.equal(g1Full.listening_score_100, 100);
  assert.equal(g1Full.reading_score_100, 100);
  assert.equal(g1Full.writing_score_100, 100);
  assert.equal(g1Full.total_score_300, 300);
  assert.equal(g1Full.passed, true);

  // HSK 6: 45 Listening -> 1/45 = 2.2; 50 Reading -> 1/50 = 2.0
  clearExamCorpusCache();
  hydrateListeningCorpus('listen_456', LISTEN_456);
  hydrateExamCorpus(6, CORPUS_6);
  const { exam: exam6 } = await buildHsk3Exam(6, 1);
  const g6One = gradeHsk3Exam(exam6, {
    [exam6.listening_questions[0].id]: exam6.listening_questions[0].answer,
    [exam6.reading_questions[0].id]: exam6.reading_questions[0].answer,
  });
  assert.equal(g6One.listening_score_100, 2.2);
  assert.equal(g6One.reading_score_100, 2.0);
  assert.equal(g6One.total_score_300, 4.2);

  const full6Obj = {};
  for (const q of exam6.listening_questions) full6Obj[q.id] = q.answer;
  for (const q of exam6.reading_questions) full6Obj[q.id] = q.answer;
  const g6FullObj = gradeHsk3Exam(exam6, full6Obj);
  assert.equal(g6FullObj.listening_score_100, 100);
  assert.equal(g6FullObj.reading_score_100, 100);
  assert.equal(
    g6FullObj.total_score_300,
    Number((g6FullObj.listening_score_100 + g6FullObj.reading_score_100 + g6FullObj.writing_score_100).toFixed(1)),
  );
  assert.equal(g6FullObj.passed, true);
});

// ============================================================================
// TEST 4: Both Hide/Show Pinyin & Vietnamese Toggle Buttons in All Study Modules
// ============================================================================
test('v5.4 Both Ẩn/Hiện Pinyin and Ẩn/Hiện Tiếng Việt toggles exist across all study modules (and no VI leak in HSK exam room)', () => {
  const topicsUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/study_topics_1600_ui.js'), 'utf8');
  assert.ok(topicsUi.includes('toggleHideExercisePinyin'), 'study_topics_1600_ui.js must wire toggleHideExercisePinyin');
  assert.ok(topicsUi.includes('toggleHideVietnamese'), 'study_topics_1600_ui.js must wire toggleHideVietnamese');
  assert.match(topicsUi, /Ẩn Pinyin|Hiện Pinyin/);
  assert.match(topicsUi, /Ẩn Tiếng Việt|Hiện Tiếng Việt/);

  const practiceUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/word_practice_v3_ui.js'), 'utf8');
  assert.ok(practiceUi.includes('toggleHideExercisePinyin'), 'word_practice_v3_ui.js must wire toggleHideExercisePinyin');
  assert.ok(practiceUi.includes('toggleHideVietnamese'), 'word_practice_v3_ui.js must wire toggleHideVietnamese');
  assert.match(practiceUi, /Ẩn Pinyin|Hiện Pinyin/);
  assert.match(practiceUi, /Ẩn Tiếng Việt|Hiện Tiếng Việt/);

  const notebookUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/notebook_studio_ui.js'), 'utf8');
  assert.ok(notebookUi.includes('toggleHidePinyin'), 'notebook_studio_ui.js must wire toggleHidePinyin');
  assert.ok(notebookUi.includes('toggleHideVietnamese'), 'notebook_studio_ui.js must wire toggleHideVietnamese');
  assert.match(notebookUi, /Ẩn Pinyin|Hiện Pinyin/);
  assert.match(notebookUi, /Ẩn Tiếng Việt|Hiện Tiếng Việt/);

  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('id="btnHwTogglePinyin"'), 'index.html must include #btnHwTogglePinyin');
  assert.ok(indexHtml.includes('id="btnHwToggleVi"'), 'index.html must include #btnHwToggleVi');
  assert.ok(indexHtml.includes('id="btnSkills4TogglePinyin"'), 'index.html must include #btnSkills4TogglePinyin');
  assert.ok(indexHtml.includes('id="btnSkills4ToggleVi"'), 'index.html must include #btnSkills4ToggleVi');
  assert.ok(indexHtml.includes('Ẩn Pinyin') && indexHtml.includes('Ẩn Tiếng Việt'));

  // HSK exam room stays pure Chinese: does not render Vietnamese prompt toggles inside exam questions
  const examUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/hsk_exam_studio_ui.js'), 'utf8');
  assert.equal(examUi.includes('toggleHideVietnamese'), false, 'HSK exam room must not include Vietnamese translation toggle');
  const examRoomSlice = examUi.slice(examUi.indexOf('VIEW 3: 100% PURE-CHINESE INTERACTIVE EXAM ROOM'));
  assert.ok(examRoomSlice.length > 500);
  assert.equal(examRoomSlice.includes('explanation_vi'), false, 'Active HSK exam room must not leak explanation_vi');
});

// ============================================================================
// TEST 5: Clean UI Rebrand (No Alibaba/Bơ UI Labels) + 100% Zero-Wipe Key Preservation
// ============================================================================
test('v5.5 UI removes Alibaba/Bơ branding across index.html, manifest, homework_ai & notebook_studio_ui while keeping alibaba_hanzii_vocab_v1', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  // Strip tags/attributes to audit visible rendered UI copy
  const visibleHtmlText = indexHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(/\balibaba\b/i.test(visibleHtmlText), false, 'index.html visible text must contain 0 "Alibaba" labels');
  assert.equal(/(?<!Quả\s)\bBơ\b/.test(visibleHtmlText), false, 'index.html visible text must contain 0 "Bơ" persona branding');

  const manifest = readJson(path.join(ROOT_DIR, 'manifest.webmanifest'));
  const manifestStr = JSON.stringify(manifest);
  assert.equal(/alibaba/i.test(manifestStr), false, 'manifest.webmanifest must not mention Alibaba');
  assert.equal(/\bBơ\b/.test(manifestStr), false, 'manifest.webmanifest must not mention Bơ');

  // Homework topics must not brand labels with Alibaba/Bơ
  for (const t of CULTURAL_TOPICS) {
    assert.equal(/alibaba/i.test(t.label), false, `CULTURAL_TOPICS label must not contain Alibaba: ${t.label}`);
    assert.equal(/\bBơ\b/.test(t.label), false, `CULTURAL_TOPICS label must not contain Bơ: ${t.label}`);
  }
  const homeworkSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/homework_ai.js'), 'utf8');
  assert.equal(/Sổ tay\s+alibaba/i.test(homeworkSrc), false, 'homework_ai.js must not show "Sổ tay alibaba"');

  const notebookUi = fs.readFileSync(path.join(ROOT_DIR, 'src/ui/notebook_studio_ui.js'), 'utf8');
  assert.equal(/Sổ tay\s+alibaba/i.test(notebookUi), false, 'notebook_studio_ui.js must not show "Sổ tay alibaba"');
  assert.equal(/\bBơ\b/.test(notebookUi), false, 'notebook_studio_ui.js must not contain "Bơ"');

  // 100% Zero-Wipe preservation of internal storage key & default notebook schema
  const cloudSyncSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/services/cloud_sync.js'), 'utf8');
  assert.ok(cloudSyncSrc.includes("'alibaba_hanzii_vocab_v1'"), 'cloud_sync.js must preserve alibaba_hanzii_vocab_v1');
  assert.equal(DEFAULT_NOTEBOOK, 'alibaba');
});

// ============================================================================
// TEST 6: generateHomeworkPack supports all 3 sourceModes ('notebook' | 'topic' | 'hsk')
// ============================================================================
test('v5.6 generateHomeworkPack works across all 3 sourceModes: notebook, topic & hsk', async () => {
  hydrateDictionaryV5();

  const notebookWords = [
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
    { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
    { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển' },
    { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan' },
  ];

  const modes = [
    { sourceMode: 'notebook', words: notebookWords, topic: 'unique_china', difficulty: 'HSK 3-4' },
    { sourceMode: 'topic', words: [], topic: 'street_food_tea', difficulty: 'HSK 3-4' },
    { sourceMode: 'hsk', words: [], topic: 'world_festivals', difficulty: 'HSK 4' },
  ];

  for (const cfg of modes) {
    const pack = await generateHomeworkPack({ ...cfg, seed: 1, settings: { geminiApiKey: '' } });
    assert.equal(pack.source, 'offline_tier1', `${cfg.sourceMode} should run offline_tier1`);
    assert.equal(pack.source_mode, cfg.sourceMode, `Expected source_mode=${cfg.sourceMode}, got ${pack.source_mode}`);
    assert.equal(pack.mc_quizzes.length, 5, `${cfg.sourceMode} must have 5 MC quizzes`);
    assert.equal(pack.vi_to_zh_tasks.length, 4, `${cfg.sourceMode} must have 4 VI->ZH tasks`);
    assert.ok(pack.cultural_reading && pack.cultural_reading.passage_cn.length > 60);
    for (const q of pack.mc_quizzes) {
      assert.equal(q.options.length, 4);
      assert.ok(q.options.includes(q.answer), `${cfg.sourceMode} MC answer missing from options`);
    }
    if (cfg.sourceMode === 'notebook') {
      const targetHanzi = (pack.target_words || []).map((w) => w.hanzi);
      assert.ok(targetHanzi.includes('供应商'), 'notebook mode must use user notebook words');
    }
  }
});

// ============================================================================
// TEST 7: Level Notebooks HSK 1..7-9 & TOCFL 1..6 + .level-chip-btn in src/app.js
// ============================================================================
test('v5.7 Level Notebooks HSK 1..7-9 & TOCFL 1..6 exact counts (HSK 1=506, TOCFL 2=750, HSK 7-9=5606) & .level-chip-btn', () => {
  hydrateDictionaryV5();

  assert.deepEqual(HSK_NOTEBOOK_IDS, ['HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6', 'HSK 7-9']);
  assert.deepEqual(TOCFL_NOTEBOOK_IDS, ['TOCFL 1', 'TOCFL 2', 'TOCFL 3', 'TOCFL 4', 'TOCFL 5', 'TOCFL 6']);

  const hsk1 = getLevelNotebookWords('HSK 1');
  const tocfl2 = getLevelNotebookWords('TOCFL 2');
  const hsk79 = getLevelNotebookWords('HSK 7-9');

  assert.equal(hsk1.length, 506, `Expected HSK 1 = 506 words, got ${hsk1.length}`);
  assert.equal(tocfl2.length, 750, `Expected TOCFL 2 = 750 words, got ${tocfl2.length}`);
  assert.equal(hsk79.length, 5606, `Expected HSK 7-9 = 5606 words, got ${hsk79.length}`);

  // Verify every HSK & TOCFL level returns structured entries
  for (const id of [...HSK_NOTEBOOK_IDS, ...TOCFL_NOTEBOOK_IDS]) {
    const words = getLevelNotebookWords(id);
    assert.ok(words.length >= 500, `${id} should have >= 500 words (got ${words.length})`);
    assert.ok(words[0].hanzi && words[0].pinyin && words[0].meaning_vi, `${id} entry missing core fields`);
  }

  // .level-chip-btn rendered and wired in src/app.js
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'src/app.js'), 'utf8');
  assert.ok(appJs.includes('level-chip-btn'), 'src/app.js must render .level-chip-btn level chips');
});

// ============================================================================
// TEST 8: Save with Note, Update Note, Unsave & Per-User Google Sheet Tab
// ============================================================================
test('v5.8 Save with note, updateWordNoteEverywhere, removeWordEverywhere & per-user Google Sheet tab isolation', async () => {
  _resetCloudSyncMemoryForTests();

  const origFetch = globalThis.fetch;
  const capturedPosts = [];
  globalThis.fetch = async (url, init = {}) => {
    capturedPosts.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, deleted: true, user_tab: 'User_minhanh' }),
    };
  };

  try {
    // 1. Per-user identity & deterministic tab naming
    const id1 = getOrCreateUserIdentity();
    assert.match(id1.userId, /^HC-[A-Z0-9]{6}$/);
    assert.match(id1.sheetTabName, /^User_/);

    const savedId = saveUserIdentity({ accountName: 'Minh Ánh' });
    assert.equal(savedId.userId, id1.userId);
    assert.equal(savedId.sheetTabName, 'User_minhanh');
    assert.equal(buildUserSheetTabName('HC-ABC123', 'alice@gmail.com'), 'User_alice');

    const settings = { bridgeUrl: 'https://script.google.com/macros/s/fake-v5/exec', notebook: 'alibaba' };

    // 2. Save word WITH personal note
    const upRes = await upsertWordsEverywhere(
      [{ hanzi: '学习', pinyin: 'xuéxí', meaning_vi: 'học tập', note: 'Ghi chú ban đầu: ôn mỗi tối 20h' }],
      settings,
      'dict_save',
    );
    assert.equal(upRes.local.ok, true);
    assert.equal(upRes.identity.sheetTabName, 'User_minhanh');
    let local = loadLocalVocab();
    assert.equal(local.length, 1);
    assert.equal(local[0].note, 'Ghi chú ban đầu: ôn mỗi tối 20h');
    assert.equal(capturedPosts[0].body.action, 'upsert');
    assert.equal(capturedPosts[0].body.sheet_tab, 'User_minhanh');
    assert.equal(capturedPosts[0].body.user_id, savedId.userId);
    assert.equal(capturedPosts[0].body.words[0].note, 'Ghi chú ban đầu: ôn mỗi tối 20h');

    // 3. Update personal note
    const noteRes = await updateWordNoteEverywhere('学习', 'Đã thuộc kỹ cụm 好好学习!', settings);
    assert.equal(noteRes.ok, true);
    assert.equal(noteRes.entry.note, 'Đã thuộc kỹ cụm 好好学习!');
    local = loadLocalVocab();
    assert.equal(local[0].note, 'Đã thuộc kỹ cụm 好好学习!');
    assert.equal(capturedPosts[1].body.action, 'upsert');
    assert.equal(capturedPosts[1].body.words[0].note, 'Đã thuộc kỹ cụm 好好学习!');

    // 4. Unsave / remove word locally & send `{ action: 'delete' }` to user's Sheet tab
    const delRes = await removeWordEverywhere('学习', settings);
    assert.equal(delRes.ok, true);
    assert.equal(delRes.removed, true);
    assert.equal(delRes.remaining_count, 0);
    assert.equal(loadLocalVocab().length, 0);
    assert.equal(capturedPosts[2].body.action, 'delete');
    assert.equal(capturedPosts[2].body.word, '学习');
    assert.equal(capturedPosts[2].body.sheet_tab, 'User_minhanh');
    assert.equal(capturedPosts[2].body.user_id, savedId.userId);

    // 5. Verify Google Apps Script Code.gs implements `ensureUserSheetTab_` and `delete`
    const codeGs = fs.readFileSync(path.join(ROOT_DIR, 'apps-script/Code.gs'), 'utf8');
    assert.match(codeGs, /function\s+ensureUserSheetTab_\s*\(/, 'Code.gs must define ensureUserSheetTab_');
    assert.match(codeGs, /action\s*===\s*'delete'/, 'Code.gs must handle action === "delete"');
    assert.match(codeGs, /_handleDeleteWord_/, 'Code.gs must implement _handleDeleteWord_');
  } finally {
    globalThis.fetch = origFetch;
    _resetCloudSyncMemoryForTests();
  }
});

// ============================================================================
// TEST 9: traffic_guard.js Anti-F5 Spam + Cap 300 Blocking & Cloudflare Worker
// ============================================================================
test('v5.9 traffic_guard.js anti-F5 spam (5 refreshes keep count unchanged), cap 300 blocking & Cloudflare worker/wrangler.toml', async () => {
  _resetTrafficGuardForTests();

  const fixedNow = () => new Date(2026, 11, 31, 18, 25, 0).getTime();
  const sharedLocal = createMemoryWebStorage();
  const tabSession = createMemoryWebStorage();

  // First visit increments hourly_visits from 0 -> 1
  const g0 = initTrafficGuard({
    cap: HOURLY_VISIT_CAP,
    nowProvider: fixedNow,
    storage: sharedLocal,
    session: tabSession,
  });
  const s0 = g0.getSnapshot();
  assert.equal(s0.hourly_cap, 300);
  assert.equal(s0.admitted, true);
  assert.equal(s0.blocked, false);
  assert.equal(s0.hourly_visits, 1);
  assert.equal(s0.refreshed_without_increment, false);
  g0.destroy();

  // Simulate 5 consecutive F5 refreshes -> hourly_visits MUST remain 1 & refreshed_without_increment === true
  for (let i = 0; i < 5; i += 1) {
    const gRefresh = initTrafficGuard({
      cap: HOURLY_VISIT_CAP,
      nowProvider: fixedNow,
      storage: sharedLocal,
      session: tabSession,
    });
    const snap = gRefresh.getSnapshot();
    assert.equal(snap.hourly_visits, 1, `Refresh #${i + 1} must NOT increment hourly_visits`);
    assert.equal(snap.refreshed_without_increment, true, `Refresh #${i + 1} must flag refreshed_without_increment`);
    assert.equal(snap.blocked, false);
    gRefresh.destroy();
  }

  // Simulate cap reached (300) -> brand-new visitor without ticket MUST be blocked
  const slot = getCurrentHourSlot(new Date(fixedNow()));
  const fullLocal = createMemoryWebStorage();
  fullLocal.setItem('hc_hourly_visits_v5', JSON.stringify({ slot: slot.key, count: 300 }));
  const newVisitorSession = createMemoryWebStorage();
  const gBlocked = initTrafficGuard({
    cap: HOURLY_VISIT_CAP,
    nowProvider: fixedNow,
    storage: fullLocal,
    session: newVisitorSession,
  });
  const sBlocked = gBlocked.getSnapshot();
  assert.equal(sBlocked.blocked, true);
  assert.equal(sBlocked.admitted, false);
  assert.equal(sBlocked.hourly_visits, 300);
  assert.ok(sBlocked.retry_minutes >= 1);
  gBlocked.destroy();

  // Verify Cloudflare Worker directly (enter + idempotent refresh + cap block + status)
  const kvStore = new Map();
  const mockEnv = {
    HOURLY_VISIT_CAP: '2',
    TZ_OFFSET_HOURS: '7',
    ALLOWED_ORIGINS: '*',
    TRAFFIC_KV: {
      async get(k) {
        return kvStore.has(k) ? kvStore.get(k) : null;
      },
      async put(k, v) {
        kvStore.set(k, String(v));
      },
      async list({ prefix = '' } = {}) {
        return {
          keys: Array.from(kvStore.keys())
            .filter((k) => k.startsWith(prefix))
            .map((name) => ({ name })),
          list_complete: true,
        };
      },
    },
  };

  const wEnter1 = await (
    await trafficWorker.fetch(
      new Request('https://guard.example/api/traffic/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'sess_A' }),
      }),
      mockEnv,
    )
  ).json();
  assert.equal(wEnter1.admitted, true);
  assert.equal(wEnter1.hourly_visits, 1);

  // Same session re-calling enter is idempotent (no double increment)
  const wEnter1Dup = await (
    await trafficWorker.fetch(
      new Request('https://guard.example/api/traffic/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'sess_A' }),
      }),
      mockEnv,
    )
  ).json();
  assert.equal(wEnter1Dup.refreshed_without_increment, true);
  assert.equal(wEnter1Dup.hourly_visits, 1);

  await trafficWorker.fetch(
    new Request('https://guard.example/api/traffic/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: 'sess_B' }),
    }),
    mockEnv,
  );
  const wEnter3Blocked = await (
    await trafficWorker.fetch(
      new Request('https://guard.example/api/traffic/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'sess_C' }),
      }),
      mockEnv,
    )
  ).json();
  assert.equal(wEnter3Blocked.blocked, true);
  assert.equal(wEnter3Blocked.admitted, false);

  // Validate cloudflare/wrangler.toml
  const wranglerToml = fs.readFileSync(path.join(ROOT_DIR, 'cloudflare/wrangler.toml'), 'utf8');
  assert.match(wranglerToml, /main\s*=\s*"worker\.js"/);
  assert.match(wranglerToml, /HOURLY_VISIT_CAP\s*=\s*"300"/);
  assert.match(wranglerToml, /binding\s*=\s*"TRAFFIC_KV"/);
});

// ============================================================================
// TEST 10: Chrome Extension v5.0.0 & All 5 Release Zips
// ============================================================================
test('v5.10 Chrome Extension v5.0.0: manifest 5.0.0, 100% Arial weight <= 700, no Alibaba label on popup & 5 release zips', () => {
  const manifest = readJson(path.join(ROOT_DIR, 'chrome-extension/manifest.json'));
  const popupHtml = fs.readFileSync(path.join(ROOT_DIR, 'chrome-extension/popup.html'), 'utf8');
  const popupCss = fs.readFileSync(path.join(ROOT_DIR, 'chrome-extension/popup.css'), 'utf8');

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '5.0.0');
  assert.equal(manifest.name, 'HanCidian Sync — Đồng bộ Sổ tay Từ vựng');
  assert.equal(/alibaba/i.test(manifest.name), false);
  assert.equal(/alibaba/i.test(manifest.description), false);
  assert.ok(manifest.host_permissions.includes('https://hanzii.net/*'));
  assert.ok(manifest.host_permissions.includes('https://quycryparis-cyber.github.io/*'));
  assert.equal(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length, 2);

  assert.ok(popupHtml.includes('v5.0.0'), 'popup.html must display v5.0.0');
  assert.ok(popupHtml.includes('Sổ tay của tôi'), 'popup.html must label Sổ tay của tôi');
  assert.equal(/alibaba/i.test(popupHtml), false, 'popup.html must contain 0 Alibaba labels');

  assert.match(popupCss, /font-family:\s*Arial/i);
  assert.equal(/font-weight\s*:\s*(?:800|900)\b/i.test(popupCss), false, 'popup.css must keep font-weight <= 700');
  assert.equal(/\b(?:Segoe\s+UI|system-ui)\b/i.test(popupCss), false, 'popup.css must use Arial, not Segoe UI/system-ui');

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
