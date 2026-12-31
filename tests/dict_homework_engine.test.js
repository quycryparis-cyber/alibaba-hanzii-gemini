import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fnv1aShardHex,
  normalizeVi,
  initDictionary,
  getDictMeta,
  searchBilingual,
  lookupWordFull,
  getRadicalsList,
  searchByRadical,
  enrichWordWithGemini,
  getUserNotes,
  addUserNote,
  getLookupCount,
  _hydrateDictionaryData,
  _resetDictionaryForTests,
} from '../src/services/dict_engine.js';

import {
  CULTURAL_TOPICS,
  generateHomeworkPack,
  gradeTranslationWithGemini,
  askTutorOrTranslate,
} from '../src/services/homework_ai.js';

import {
  getUserProfile,
  saveUserProfile,
  loadStreakState,
  markTodayStudied,
  restoreStreak,
  loadReminderConfig,
  saveReminderConfig,
  checkDueReminder,
  buildReminderIcs,
  _resetReminderStreakForTests,
} from '../src/services/reminder_streak.js';

test('FNV-1a shard hash matches Python 32-bit reference bit-for-bit (including surrogate pairs)', () => {
  const pythonReference = {
    '肚子': '07',
    '缝': '08',
    '阿里巴巴': '06',
    '供应商': '04',
    '采购': '11',
    '学习': '1b',
    '裁缝': '03',
    '文化': '10',
    '𠀀': '1f',
  };

  for (const [hanzi, expectedHex] of Object.entries(pythonReference)) {
    const actual = fnv1aShardHex(hanzi);
    assert.equal(actual, expectedHex, `Shard mismatch for ${hanzi}: got ${actual}, expected ${expectedHex}`);
    const shardNum = Number.parseInt(actual, 16);
    assert.ok(shardNum >= 0 && shardNum <= 31, `Shard out of 0..31 range: ${actual}`);
  }
});

test('normalizeVi strips Vietnamese diacritics, đ/Đ, and Pinyin tones forgivingly', () => {
  assert.equal(normalizeVi('bụng'), 'bung');
  assert.equal(normalizeVi('ĐỖ TỬ'), 'do tu');
  assert.equal(normalizeVi('nhà cung cấp'), 'nha cung cap');
  assert.equal(normalizeVi('gōngyìngshāng'), 'gongyingshang');
  assert.equal(normalizeVi('  Đặt hàng — báo giá!  '), 'dat hang bao gia');
});

test('Bilingual search ranking (auto / cn / vi), always returns Chinese + Vietnamese fields, and runs fast on 60,000 entries', () => {
  _resetDictionaryForTests();

  // Build synthetic 60,000-entry search_index alongside key real words
  const index = [
    ['肚子', 'dùzi', 'du zi', 'ĐỖ TỬ', 'bụng, dạ dày', 'HSK 4', 1423],
    ['缝', 'féng', 'feng', 'PHÙNG', 'khâu, may vá; khe hở', 'HSK 5', 2210],
    ['供应商', 'gōngyìngshāng', 'gong ying shang', 'CUNG ỨNG THƯƠNG', 'nhà cung cấp', 'HSK 5', 1800],
    ['安', 'ān', 'an', 'AN', 'yên ổn, bình an', 'HSK 3', 600],
    ['吃', 'chī', 'chi', 'NGẬT', 'ăn, dùng bữa', 'HSK 1', 120],
    ['阿里巴巴', 'ālǐbābā', 'a li ba ba', 'A LÝ BA BA', 'Alibaba, sàn thương mại điện tử', '', 900],
  ];
  for (let i = 0; i < 60000; i += 1) {
    index.push([`词${i}`, `cí${i}`, `ci${i}`, `TỪ ${i}`, `nghĩa mẫu số ${i}`, i % 20 === 0 ? 'HSK 4' : '', 5000 + i]);
  }

  _hydrateDictionaryData({
    meta: { version: '2.0.0', total_entries: index.length, vi_coverage_entries: index.length, shard_count: 32 },
    searchIndex: index,
    curatedRich: {
      '肚子': {
        w: '肚子',
        py: 'dùzi',
        pys: ['dùzi', 'dǔzi'],
        hv: 'ĐỖ TỬ',
        hsk: 'HSK 4',
        tocfl: 'TOCFL 1',
        rank: 1423,
        vi: 'bụng, dạ dày',
        pos_defs: [{ pos: 'Danh từ', items: [{ vi: 'bụng', cn_gloss: '腹部', examples: [] }] }],
      },
    },
  });

  const meta = getDictMeta();
  assert.equal(meta.total_entries, 60006);
  assert.equal(meta.indexed_entries, 60006);

  // Forgiving Vietnamese without diacritics: "bung" -> 肚子
  const t0 = performance.now();
  const resVi = searchBilingual('bung', 'auto', 10);
  const elapsedMs = performance.now() - t0;
  assert.ok(resVi.length >= 1);
  assert.equal(resVi[0].w, '肚子');
  assert.equal(resVi[0].py, 'dùzi');
  assert.equal(resVi[0].hv, 'ĐỖ TỬ');
  assert.match(resVi[0].vi, /bụng/);
  assert.ok(resVi[0].match_type);
  assert.ok(elapsedMs < 120, `60k search should be super fast (got ${elapsedMs.toFixed(1)}ms)`);

  // Forgiving Hán Việt without diacritics: "do tu" -> 肚子
  const resHv = searchBilingual('do tu', 'cn', 8);
  assert.equal(resHv[0].w, '肚子');

  // Forgiving multi-word Vietnamese: "nha cung cap" -> 供应商
  const resNcc = searchBilingual('nha cung cap', 'vi', 8);
  assert.equal(resNcc[0].w, '供应商');
  assert.equal(resNcc[0].py, 'gōngyìngshāng');

  // Mode disambiguation for "an": 'cn' prioritizes 安 (ān), 'vi' prioritizes 吃 (ăn)
  const resCnMode = searchBilingual('an', 'cn', 5);
  assert.equal(resCnMode[0].w, '安');
  const resViMode = searchBilingual('an', 'vi', 5);
  assert.equal(resViMode[0].w, '吃');
});

test('lookupWordFull merges shard + curated + radical breakdown, supports synthetic phrases, notes & lookup counter', async () => {
  _resetDictionaryForTests();

  const duziShardHex = fnv1aShardHex('肚子');
  _hydrateDictionaryData({
    meta: { version: '2.0.0', total_entries: 50000, shard_count: 32 },
    searchIndex: [
      ['肚', 'dù', 'du', 'ĐỖ', 'bụng', 'HSK 4', 2100],
      ['子', 'zǐ', 'zi', 'TỬ', 'con, hạt', 'HSK 1', 150],
      ['肚子', 'dùzi', 'du zi', 'ĐỖ TỬ', 'bụng', 'HSK 4', 1423],
      ['裁缝', 'cáifeng', 'cai feng', 'TÀI PHÙNG', 'thợ may', 'HSK 5', 4200],
    ],
    radicals: {
      radicals: [
        { r: '子', py: 'zǐ', hv: 'TỬ', vi: 'con cái', strokes: 3 },
        { r: '肉', py: 'ròu', hv: 'NHỤC', vi: 'thịt', strokes: 6 },
        { r: '糸', py: 'mì', hv: 'MỊCH', vi: 'sợi tơ', strokes: 6 },
      ],
      chars: {
        '肚': { rad: '肉', hv: 'ĐỖ', decomp: '⿰月土', vi: 'bụng' },
        '子': { rad: '子', hv: 'TỬ', decomp: '单一', vi: 'con' },
        '缝': { rad: '糸', hv: 'PHÙNG', decomp: '⿰纟逢', vi: 'khâu vá' },
      },
    },
    curatedRich: {
      '肚子': {
        w: '肚子',
        py: 'dùzi',
        pys: ['dùzi', 'dǔzi'],
        hv: 'ĐỖ TỬ',
        hsk: 'HSK 4',
        tocfl: 'TOCFL 1',
        rank: 1423,
        vi: 'bụng',
        pos_defs: [{ pos: 'Danh từ', items: [{ vi: 'bụng', cn_gloss: '腹部', examples: [{ cn: '我肚子饿了。', py: 'Wǒ dùzi è le.', vi: 'Tôi đói bụng rồi.' }] }] }],
        mw: [{ mw: '个', py: 'gè', phrase_cn: '一个肚子', phrase_py: 'yí gè dùzi', pattern: 'số + lượng từ + danh từ' }],
        syn: [{ w: '腹部', py: 'fùbù', vi: 'vùng bụng' }],
        diff: [{ pair: '胃 ⇄ 肚子', explain_vi: '胃 chỉ dạ dày bên trong; 肚子 chỉ phần bụng nói chung.' }],
      },
    },
    shards: {
      [duziShardHex]: {
        '肚子': {
          w: '肚子',
          py: 'dùzi',
          hv: 'ĐỖ TỬ',
          vi: 'bụng (shard)',
          cmp: [{ w: '拉肚子', py: 'lā dùzi', hv: 'LẠP ĐỖ TỬ', vi: 'đau bụng tiêu chảy' }],
        },
      },
    },
  });

  // Add personal user note before lookup
  const notes = addUserNote('肚子', 'Nhớ cụm 肚子饿 = đói bụng!', 'Bơ');
  assert.equal(notes.length, 1);
  assert.equal(getUserNotes('肚子')[0].author, 'Bơ');

  const full = await lookupWordFull('肚子');
  assert.equal(full.w, '肚子');
  assert.equal(full.hsk, 'HSK 4');
  assert.equal(full.synthetic, false);
  assert.equal(full.lookup_count, 1);
  assert.equal(getLookupCount('肚子'), 1);
  assert.equal(full.char_breakdown.length, 2);
  assert.equal(full.char_breakdown[0].rad, '肉');
  assert.equal(full.char_breakdown[0].rad_hv, 'NHỤC');
  assert.equal(full.char_breakdown[0].decomp, '⿰月土');
  assert.equal(full.cmp.length, 1);
  assert.equal(full.mw.length, 1);
  assert.equal(full.user_notes.length, 1);

  // Lookup again increments counter
  const full2 = await lookupWordFull('肚子');
  assert.equal(full2.lookup_count, 2);

  // Radicals list grouped by stroke count + searchByRadical
  const radInfo = getRadicalsList();
  assert.equal(radInfo.total, 3);
  assert.equal(radInfo.groups[0].strokes, 3);
  assert.equal(radInfo.groups[1].strokes, 6);
  const meatMatches = searchByRadical('肉', 20);
  assert.ok(meatMatches.some((m) => m.w === '肚'));
  assert.ok(meatMatches.some((m) => m.w === '肚子'));

  // Synthetic fallback for unseen long phrase NEVER crashes
  const synth = await lookupWordFull('肚子子');
  assert.equal(synth.w, '肚子子');
  assert.equal(synth.synthetic, true);
  assert.equal(synth.char_breakdown.length, 3);
  assert.ok(synth.hv.includes('ĐỖ'));

  // Offline initDictionary gracefully handles unreachable URL without throwing
  const initRes = await initDictionary('./nonexistent/dict/path');
  assert.equal(typeof initRes.ok, 'boolean');
});

test('enrichWordWithGemini caches Gemini enrichment & falls back across model chain', async () => {
  _resetDictionaryForTests();
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = async (url) => {
    calls += 1;
    if (String(url).includes('gemini-2.5-flash:')) {
      return {
        ok: false,
        status: 429,
        json: async () => ({ error: { message: 'Rate limited' } }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    py: 'bàojià',
                    hv: 'BÁO GIÁ',
                    vi: 'báo giá',
                    pos_defs: [{ pos: 'Động từ', items: [{ vi: 'báo giá cho khách', cn_gloss: '提出价格', examples: [] }] }],
                    mw: [{ mw: '份', py: 'fèn', phrase_cn: '一份报价单', phrase_py: 'yí fèn bàojiàdān', pattern: 'số + lượng từ + danh từ' }],
                    syn: [{ w: '开价', py: 'kāijià', vi: 'ra giá' }],
                    diff: [{ pair: '报价 ⇄ 讨价', explain_vi: '报价 là người bán báo giá; 讨价 là người mua mặc cả.' }],
                    cultural_note: 'Trên Alibaba nên hỏi rõ báo giá FOB hay EXW.',
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  try {
    const enriched = await enrichWordWithGemini({ w: '报价' }, { geminiApiKey: 'test-key' });
    assert.equal(enriched.source, 'gemini_live');
    assert.equal(enriched.ai_model, 'gemini-2.5-flash-lite');
    assert.equal(enriched.ai_enriched, true);
    assert.equal(enriched.diff.length, 1);
    assert.equal(calls, 2);

    // Second call uses local cache with 0 network calls
    const cached = await enrichWordWithGemini({ w: '报价' }, { geminiApiKey: 'test-key' });
    assert.equal(cached.source, 'ai_cache');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Offline Homework Pack generates 8 CULTURAL_TOPICS, 5 MC quizzes, 4 VI->ZH translation tasks, and rich Cultural Reading', async () => {
  assert.equal(CULTURAL_TOPICS.length, 8);
  assert.ok(CULTURAL_TOPICS.some((t) => t.label.includes('Nét độc lạ Trung Quốc')));
  assert.ok(CULTURAL_TOPICS.some((t) => t.label.includes('Thương mại điện tử & Kinh doanh')));

  const sampleWords = [
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
    { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
    { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển' },
  ];

  const res = await generateHomeworkPack({
    words: sampleWords,
    topic: 'unique_china',
    difficulty: 'HSK 3-4',
    settings: { geminiApiKey: '' },
  });

  assert.equal(res.source, 'offline_tier1');
  assert.equal(res.mc_quizzes.length, 5);
  assert.equal(res.vi_to_zh_tasks.length, 4);
  assert.ok(res.pack === res.pack && res.pack.mc_quizzes.length === 5);

  // Verify every MC quiz has options containing the exact answer
  for (const q of res.mc_quizzes) {
    assert.ok(Array.isArray(q.options) && q.options.length === 4);
    assert.ok(q.options.includes(q.answer), `MC answer not in options: ${q.id}`);
    assert.ok(q.explanation_vi.length > 5);
  }

  // Verify VI->ZH tasks incorporate the user's alibaba words
  const allRequired = res.vi_to_zh_tasks.flatMap((t) => t.required_words);
  assert.ok(allRequired.includes('供应商'));
  assert.ok(allRequired.includes('报价'));
  for (const task of res.vi_to_zh_tasks) {
    assert.ok(task.vietnamese_prompt.length > 10);
    assert.ok(task.reference_cn.length > 5);
    assert.ok(task.grammar_note_vi.length > 5);
  }

  // Verify Cultural Reading
  const cr = res.cultural_reading;
  assert.ok(cr.title_cn.length > 4);
  assert.ok(cr.title_vi.length > 4);
  assert.ok(cr.passage_cn.length > 80);
  assert.ok(cr.passage_pinyin.length > 80);
  assert.ok(cr.passage_vi.length > 80);
  assert.ok(Array.isArray(cr.highlighted_words) && cr.highlighted_words.length >= 3);
  assert.ok(Array.isArray(cr.mc_questions) && cr.mc_questions.length >= 2);
  assert.ok(cr.essay_question_vi.length > 10);
});

test('gradeTranslationWithGemini & askTutorOrTranslate deterministic offline fallbacks', async () => {
  const emptyGrade = await gradeTranslationWithGemini({
    vietnamesePrompt: 'Xin gửi báo giá',
    requiredWords: ['报价'],
    userAnswerCn: '',
    referenceCn: '请发给我报价。',
    settings: {},
  });
  assert.equal(emptyGrade.score_10, 0);
  assert.deepEqual(emptyGrade.missing_required_words, ['报价']);

  const exactGrade = await gradeTranslationWithGemini({
    vietnamesePrompt: 'Xin vui lòng gửi cho tôi bảng báo giá mới nhất.',
    requiredWords: ['报价'],
    userAnswerCn: '请发给我最新的报价单。',
    referenceCn: '请发给我最新的报价单。',
    settings: {},
  });
  assert.equal(exactGrade.source, 'offline_tier1');
  assert.equal(exactGrade.score_10, 10);
  assert.deepEqual(exactGrade.used_required_words, ['报价']);
  assert.deepEqual(exactGrade.missing_required_words, []);

  const partialGrade = await gradeTranslationWithGemini({
    vietnamesePrompt: 'Chúng tôi tìm nhà cung cấp trên Alibaba.',
    requiredWords: ['阿里巴巴', '供应商'],
    userAnswerCn: '我们在阿里巴巴买东西。',
    referenceCn: '我们在阿里巴巴找供应商。',
    settings: {},
  });
  assert.ok(partialGrade.score_10 >= 4 && partialGrade.score_10 <= 8);
  assert.deepEqual(partialGrade.used_required_words, ['阿里巴巴']);
  assert.deepEqual(partialGrade.missing_required_words, ['供应商']);

  const trRes = await askTutorOrTranslate({
    mode: 'translate',
    text: '供应商',
    direction: 'auto',
    vocabContext: [{ hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' }],
    settings: {},
  });
  assert.equal(trRes.mode, 'translate');
  assert.equal(trRes.direction, 'zh_to_vi');
  assert.ok(trRes.key_words.some((k) => k.w === '供应商'));

  const askRes = await askTutorOrTranslate({
    mode: 'ask',
    text: 'Phân biệt 供应商 và 采购 giúp mình',
    vocabContext: [{ hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' }],
    settings: {},
  });
  assert.equal(askRes.mode, 'ask');
  assert.ok(askRes.answer_vi.length > 20);
  assert.ok(askRes.key_words.some((k) => k.w === '供应商'));
});

test('User Profile, Streak T2-CN logic (including Sunday & restoreStreak), Reminder Check & RFC-5545 .ics export', () => {
  _resetReminderStreakForTests();

  // Default profile
  const defProfile = getUserProfile();
  assert.deepEqual(defProfile, { name: 'Bơ', avatar: '🥑', theme: 'dark' });
  const savedProfile = saveUserProfile({ name: 'Chị Hướng', theme: 'light' });
  assert.deepEqual(savedProfile, { name: 'Chị Hướng', avatar: '🥑', theme: 'light' });

  // Streak across Monday -> Wednesday -> skipped Thursday -> Friday (restore Thursday!)
  const mon = new Date(2026, 11, 28, 19, 30, 0); // Mon Dec 28, 2026
  const tue = new Date(2026, 11, 29, 20, 15, 0); // Tue Dec 29, 2026
  const wed = new Date(2026, 11, 30, 21, 0, 0);  // Wed Dec 30, 2026
  const fri = new Date(2027, 0, 1, 20, 30, 0);   // Fri Jan 1, 2027 (skipped Thu Dec 31)
  const sun = new Date(2027, 0, 3, 18, 0, 0);    // Sun Jan 3, 2027 (day 0 => CN index 6)

  // Before 20:00 on Monday -> reminder NOT due yet
  saveReminderConfig({ enabled: true, time: '20:00', label: 'Ôn từ alibaba' });
  const beforeDue = checkDueReminder(mon);
  assert.equal(beforeDue.due, false);

  // After 20:00 on Tuesday before studying -> reminder IS due!
  const onTimeDue = checkDueReminder(tue);
  assert.equal(onTimeDue.due, true);
  assert.match(onTimeDue.message, /20:00/);

  // Study Mon, Tue, Wed
  markTodayStudied('homework', mon);
  markTodayStudied('flashcard', tue);
  const wedState = markTodayStudied('reading', wed);

  assert.equal(wedState.current_streak, 3);
  assert.equal(wedState.longest_streak, 3);
  assert.equal(wedState.studied_today, true);
  assert.deepEqual(
    wedState.week_days.map((d) => d.label),
    ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
  );
  assert.equal(wedState.week_days[0].done, true);  // T2
  assert.equal(wedState.week_days[1].done, true);  // T3
  assert.equal(wedState.week_days[2].done, true);  // T4
  assert.equal(wedState.week_days[2].is_today, true);
  assert.equal(wedState.week_days[3].done, false); // T5

  // Reminder is NOT due once today is already studied!
  const afterStudiedDue = checkDueReminder(wed);
  assert.equal(afterStudiedDue.due, false);

  // On Friday (Thu Dec 31 was missed): streak dropped to 0, can_restore is true!
  const friBefore = loadStreakState(fri);
  assert.equal(friBefore.current_streak, 0);
  assert.equal(friBefore.can_restore, true);

  // Restore Thursday -> streak immediately recovers to 4 (Mon..Thu)!
  const restored = restoreStreak(fri);
  assert.equal(restored.restored, true);
  assert.equal(restored.restored_date, '2026-12-31');
  assert.equal(restored.current_streak, 4);

  // Study Friday -> streak reaches 5!
  const friAfter = markTodayStudied('homework', fri);
  assert.equal(friAfter.current_streak, 5);
  assert.equal(friAfter.longest_streak, 5);

  // Verify Sunday maps to CN (index 6) in the Monday..Sunday week
  const sunState = loadStreakState(sun);
  assert.equal(sunState.week_days[6].label, 'CN');
  assert.equal(sunState.week_days[6].is_today, true);
  assert.equal(sunState.week_days[0].date, '2026-12-28');

  // Verify valid RFC-5545 .ics export
  const cfg = loadReminderConfig();
  assert.equal(cfg.time, '20:00');
  const ics = buildReminderIcs(cfg, wed);
  assert.ok(ics.includes('\r\n'), 'ICS must use CRLF line endings per RFC-5545');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.includes('VERSION:2.0\r\n'));
  assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('DTSTART:20261230T200000\r\n'));
  assert.ok(ics.includes('DTEND:20261230T202000\r\n'));
  assert.ok(ics.includes('RRULE:FREQ=DAILY\r\n'));
  assert.ok(ics.includes('BEGIN:VALARM\r\n'));
  assert.ok(ics.includes('END:VEVENT\r\n'));
  assert.ok(ics.includes('END:VCALENDAR\r\n'));
});
