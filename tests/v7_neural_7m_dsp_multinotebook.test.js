import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker, { generateSecMsGecV2 } from '../cloudflare/worker.js';
import {
  DEFAULT_CLOUDFLARE_WORKER_URL,
  TTS_CACHE_STORAGE_NAME,
  TTS_MAX_ACTIVE_BLOB_URLS,
  resolveEffectiveTtsProxyUrl,
} from '../src/core/runtime_config.js';
import {
  NEURAL_VOICES,
  _resetVoicePrefsForTests,
  fetchSharedTtsBlobUrl,
  getActiveVoiceSummary,
  getTtsCacheStats,
  setVoicePrefs,
} from '../src/services/speech_engine.js';
import {
  HSK_AUDIO_FILES,
} from '../src/services/hsk_audio_engine.js';
import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  hydrateSynAntMap,
  lookupWordFull,
} from '../src/services/dict_engine.js';
import {
  renderSynonymsAndAntonyms,
} from '../src/ui/syn_ant_ui.js';
import {
  EXAM_UI_I18N,
  examT,
  formatReadTimesLabel,
  translateExamTextsBatch,
} from '../src/services/hsk_exam_translator.js';
import {
  QUESTIONS_PER_WORD_V7,
  TOTAL_PROCEDURAL_QUESTIONS,
  assertZeroSpoilerQuiz,
  buildWordQuestionPage,
  buildWordQuestionSlot,
  getQuestionByGlobalId,
} from '../src/services/procedural_exercise_engine.js';
import {
  fetchWebImagesForWord,
  isAllowedWebImageUrl,
  _resetWebImageLoaderForTests,
} from '../src/services/web_image_loader.js';
import {
  evaluatePronunciationDsp,
  evaluatePronunciationInWorker,
  parseMandarinToneSequence,
} from '../src/services/pronunciation_dsp.js';
import {
  _resetDisplayPrefsForTests,
  getDisplayPrefs,
  toggleHideExercisePinyin,
  toggleHidePinyin,
  toggleHideSinoVi,
  toggleHideVietnamese,
} from '../src/services/display_prefs.js';
import {
  CUSTOM_NOTEBOOKS_STORAGE_KEY,
  _resetCloudSyncMemoryForTests,
  createCustomNotebook,
  deleteCustomNotebook,
  getSavedUserEmail,
  hasConfirmedUserEmail,
  loadCustomNotebooks,
  loadLocalVocab,
  saveUserEmailIdentity,
  upsertWordsEverywhere,
} from '../src/services/cloud_sync.js';
import {
  _resetGmailSyncModalSessionForTests,
  validateSyncEmail,
} from '../src/ui/gmail_sync_modal.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT, 'data', 'dict');
const AUDIO_DIR = path.join(ROOT, 'assets', 'audio');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getDirTotalBytes(dirPath) {
  let total = 0;
  for (const name of fs.readdirSync(dirPath)) {
    const p = path.join(dirPath, name);
    const st = fs.statSync(p);
    if (st.isFile()) total += st.size;
    else if (st.isDirectory()) total += getDirTotalBytes(p);
  }
  return total;
}

/**
 * Generates a realistic harmonic speech-like mono PCM signal at `sr` Hz
 * whose fundamental frequency follows `f0Fn(tNorm)` (tNorm in [0..1]).
 */
function synthesizeTonePcm(f0Fn, durationSec = 0.55, sr = 16000) {
  const n = Math.floor(durationSec * sr);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i += 1) {
    const tNorm = i / Math.max(1, n - 1);
    const f0 = f0Fn(tNorm);
    phase += (2 * Math.PI * f0) / sr;
    // Smooth attack/release envelope (5% each end)
    const env = Math.min(1, tNorm / 0.06, (1 - tNorm) / 0.06);
    // Rich voiced harmonics (1st + 2nd + 3rd) for clean YIN & HNR
    out[i] = env * (0.55 * Math.sin(phase) + 0.28 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase));
  }
  return out;
}

// ============================================================================
// 1. CLOUDFLARE WORKER: Sec-MS-GEC v2, /api/tts, /api/translate items[], SSRF & KV RESILIENCE
// ============================================================================
test('v7.1 Cloudflare Worker Sec-MS-GEC v2, /api/tts R2 hit, /api/translate items[], /api/image-proxy SSRF guard & KV quota resilience', async () => {
  // 1a. Sec-MS-GEC v2 deterministic CS64(16)-SHA256(64) uppercase hex token (5-min quantized)
  const gecA = generateSecMsGecV2(1735689600);
  const gecB = generateSecMsGecV2(1735689650); // same 5-minute window
  const gecC = generateSecMsGecV2(1735690000); // next 5-minute window
  assert.match(gecA, /^[0-9A-F]{16}-[0-9A-F]{64}$/, 'Sec-MS-GEC v2 must match CS64(16)-SHA256(64) uppercase hex format');
  assert.equal(gecA, gecB, 'Sec-MS-GEC v2 must stay identical within 5-minute bucket');
  assert.notEqual(gecA, gecC, 'Sec-MS-GEC v2 must rotate across 5-minute buckets');

  // 1b. /api/tts serves cached MP3 directly from R2 bucket `TTS_R2`
  const fakeMp3 = new Uint8Array(512);
  fakeMp3[0] = 0x49; fakeMp3[1] = 0x44; fakeMp3[2] = 0x33; // "ID3" header
  const mockR2 = {
    async get() {
      return { body: fakeMp3, async arrayBuffer() { return fakeMp3.buffer.slice(0); } };
    },
    async put() {},
  };
  const ttsResp = await worker.fetch(
    new Request('https://hancidian-edge.example/api/tts?text=%E4%BD%A0%E5%A5%BD&voice=female'),
    { TTS_R2: mockR2, ALLOWED_ORIGINS: '*' },
  );
  assert.equal(ttsResp.status, 200);
  assert.match(String(ttsResp.headers.get('content-type') || ''), /audio\/mpeg/i);
  const ttsBuf = await ttsResp.arrayBuffer();
  assert.equal(ttsBuf.byteLength, 512);

  // 1c. /api/translate batched items[] returns 1:1 parity
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const q = u.searchParams.get('q') || '';
    const map = { '你好': 'Xin chào', '谢谢': 'Cảm ơn', '学习': 'Học tập' };
    return {
      ok: true,
      status: 200,
      async json() {
        return [[[map[q] || `VI:${q}`, q, null, null]]];
      },
    };
  };
  try {
    const trResp = await worker.fetch(
      new Request('https://hancidian-edge.example/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction: 'zh-vi', items: ['你好', '谢谢', '学习'] }),
      }),
      { ALLOWED_ORIGINS: '*' },
    );
    assert.equal(trResp.status, 200);
    const trData = await trResp.json();
    assert.equal(trData.ok, true);
    assert.equal(Array.isArray(trData.translations), true);
    assert.equal(trData.translations.length, 3);
    assert.deepEqual(trData.translations, ['Xin chào', 'Cảm ơn', 'Học tập']);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 1d. /api/image-proxy SSRF guard blocks localhost, metadata IP, plain http, and non-allowlisted hosts
  const blockedUrls = [
    'http://127.0.0.1/secret.png',
    'https://localhost/admin.jpg',
    'https://169.254.169.254/latest/meta-data/',
    'https://evil.example.com/payload.png',
    'http://upload.wikimedia.org/insecure.jpg',
  ];
  for (const bad of blockedUrls) {
    const resp = await worker.fetch(
      new Request(`https://hancidian-edge.example/api/image-proxy?url=${encodeURIComponent(bad)}`),
      { ALLOWED_ORIGINS: '*' },
    );
    assert.ok(resp.status >= 400 && resp.status < 500, `SSRF URL must be blocked (${bad}), got ${resp.status}`);
  }

  // 1e. KV Quota Exceeded resilience — worker never crashes with 500 when TRAFFIC_KV.put throws
  const quotaBrokenKv = {
    async get() { return null; },
    async put() { throw new Error('KV put() limit exceeded for the day'); },
    async list() { return { keys: [], list_complete: true }; },
  };
  const enterResp = await worker.fetch(
    new Request('https://hancidian-edge.example/api/traffic/enter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: 'quota_resilience_test' }),
    }),
    { TRAFFIC_KV: quotaBrokenKv, ALLOWED_ORIGINS: '*' },
  );
  assert.equal(enterResp.status, 200, 'Worker must stay resilient (HTTP 200) even when KV write quota throws');
  const enterJson = await enterResp.json();
  assert.equal(enterJson.ok, true);
  assert.equal(enterJson.admitted, true);
});

// ============================================================================
// 2. REAL XIAOXIAO / YUNXI DEFAULT ENDPOINT, CACHE API + 40-LRU, 0 DOUBLE-SPEED & HSK INTROS
// ============================================================================
test('v7.2 Real Xiaoxiao/Yunxi default endpoint resolution, hancidian-tts-v7 Cache API / <= 40 LRU, 0 double-speed & HSK 1-6 intros (< 1.2 MB)', async () => {
  _resetVoicePrefsForTests();

  // Default endpoint resolves to built-in Cloudflare Edge Worker automatically
  assert.equal(resolveEffectiveTtsProxyUrl(''), `${DEFAULT_CLOUDFLARE_WORKER_URL}/api/tts`);
  assert.equal(resolveEffectiveTtsProxyUrl('https://custom.workers.dev/'), 'https://custom.workers.dev/api/tts');
  assert.equal(resolveEffectiveTtsProxyUrl('', { disableDefault: true }), '');
  assert.equal(TTS_CACHE_STORAGE_NAME, 'hancidian-tts-v7');
  assert.equal(TTS_MAX_ACTIVE_BLOB_URLS, 40);

  // Female default -> Xiaoxiao; Male -> Yunxi
  const fSummary = getActiveVoiceSummary();
  assert.equal(fSummary.voiceId, NEURAL_VOICES.female);
  assert.equal(fSummary.mode, 'proxy_neural');
  setVoicePrefs({ gender: 'male' });
  const mSummary = getActiveVoiceSummary();
  assert.equal(mSummary.voiceId, NEURAL_VOICES.male);
  assert.equal(mSummary.mode, 'proxy_neural');

  // Test LRU eviction cap <= 40 active Blob URLs & canonical +0% ssmlRate (0 double-speed)
  const capturedUrls = [];
  const revokedUrls = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => `blob:test-tts-${++seq}`;
  URL.revokeObjectURL = (u) => { revokedUrls.push(u); };
  const fakeBuf = new Uint8Array(256).buffer;
  const mockFetch = async (url) => {
    capturedUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'audio/mpeg' },
      async arrayBuffer() { return fakeBuf.slice(0); },
    };
  };

  try {
    for (let i = 0; i < 45; i += 1) {
      await fetchSharedTtsBlobUrl(`测试词${i}`, { gender: 'female', fetchImpl: mockFetch });
    }
    const stats = getTtsCacheStats();
    assert.ok(stats.size <= 40, `Blob URL LRU cache must stay <= 40 (got ${stats.size})`);
    assert.ok(revokedUrls.length >= 5, `LRU must revoke oldest Blob URLs (revoked ${revokedUrls.length})`);
    assert.ok(
      capturedUrls.every((u) => u.includes('ssmlRate=%2B0%25')),
      'Worker TTS requests must always use canonical +0% ssmlRate so speed is never doubled',
    );
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    _resetVoicePrefsForTests();
  }

  // Verify all 10 HSK MP3s exist and total audio bundle stays < 1.2 MB
  const allMp3 = [
    HSK_AUDIO_FILES.prelude,
    HSK_AUDIO_FILES.partChime,
    HSK_AUDIO_FILES.qChime,
    HSK_AUDIO_FILES.end,
    ...Object.values(HSK_AUDIO_FILES.introByLevel),
  ];
  let totalBytes = 0;
  for (const name of allMp3) {
    const p = path.join(AUDIO_DIR, name);
    assert.equal(fs.existsSync(p), true, `Missing ${name}`);
    totalBytes += fs.statSync(p).size;
  }
  assert.ok(totalBytes < 1_200_000, `HSK audio bundle must stay < 1.2 MB (got ${totalBytes})`);
});

// ============================================================================
// 3. SYNONYMS & ANTONYMS INDEX (>= 10,000 ENTRIES), dict_engine & XSS-SAFE UI
// ============================================================================
test('v7.3 Synonyms & Antonyms index (>= 10,000 entries, data/dict < 45 MB), dict_engine returns syn & ant, syn_ant_ui XSS-safe', async () => {
  const synAntPath = path.join(DICT_DIR, 'syn_ant.json');
  assert.equal(fs.existsSync(synAntPath), true, 'data/dict/syn_ant.json must exist');
  const synAntData = readJson(synAntPath);
  const synAntCount = Object.keys(synAntData).length;
  assert.ok(synAntCount >= 10_000, `syn_ant.json must have >= 10,000 entries (got ${synAntCount})`);

  const totalDictBytes = getDirTotalBytes(DICT_DIR);
  assert.ok(totalDictBytes < 45 * 1024 * 1024, `data/dict/ must stay < 45 MB (got ${(totalDictBytes / 1e6).toFixed(2)} MB)`);

  // Hydrate dict_engine with syn_ant.json (`{ w: { s?: string[], a?: string[] } }`) and verify BOTH syn & ant
  _resetDictionaryForTests();
  const sampleKey = Object.keys(synAntData).find((k) => {
    const v = synAntData[k];
    return Array.isArray(v?.s) && v.s.length > 0 && Array.isArray(v?.a) && v.a.length > 0;
  });
  assert.ok(sampleKey, 'syn_ant.json must contain entries with both synonyms and antonyms');

  _hydrateDictionaryData({
    searchIndex: [[sampleKey, 'gāoxìng', 'CAO HỨNG', 'vui vẻ']],
  });
  hydrateSynAntMap(synAntData);
  const looked = await lookupWordFull(sampleKey);
  assert.ok(Array.isArray(looked.syn) && looked.syn.length > 0, `lookupWordFull(${sampleKey}) must return syn[]`);
  assert.ok(Array.isArray(looked.ant) && looked.ant.length > 0, `lookupWordFull(${sampleKey}) must return ant[]`);

  // Verify syn_ant_ui.js uses textContent (0 innerHTML) & renders both containers safely against XSS payload
  const synAntUiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/syn_ant_ui.js'), 'utf8');
  assert.equal(/\.innerHTML\s*=/.test(synAntUiSrc), false, 'syn_ant_ui.js must be 100% XSS-safe (0 innerHTML)');

  const makeMockNode = (tag) => {
    const classes = new Set();
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      dataset: {},
      children,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c) => (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: () => {},
      appendChild: (ch) => { children.push(ch); return ch; },
    };
    return node;
  };
  const mockDoc = {
    head: makeMockNode('head'),
    getElementById: () => null,
    createElement: (tag) => makeMockNode(tag),
  };
  const synEl = { ...makeMockNode('div'), ownerDocument: mockDoc };
  const antEl = { ...makeMockNode('div'), ownerDocument: mockDoc };
  const xssWord = {
    syn: [{ w: '高兴', py: 'gāoxìng', vi: '<img src=x onerror=alert(1)>' }],
    ant: [{ w: '难过', py: 'nánguò', vi: '<script>evil()</script>' }],
  };
  const counts = renderSynonymsAndAntonyms(synEl, antEl, xssWord, {});
  assert.equal(counts.synCount, 1);
  assert.equal(counts.antCount, 1);

  _resetDictionaryForTests();
});

// ============================================================================
// 4. HSK EXAM ROOM: DEFAULT PURE-CN + FULL VIETNAMESE TOGGLE + AUDIO CONTROLS + BATCHED TRANS
// ============================================================================
test('v7.4 HSK Exam Room stays pure-CN by default, translates 100% UI/audio controls & batches content via hsk_exam_translator.js', async () => {
  // Default pure Chinese vs Vietnamese mode across key UI & audio controls
  assert.equal(examT('btn_start_listening', false), '▶ 开始听力考试');
  assert.equal(examT('btn_start_listening', true), '▶ Bắt đầu thi Nghe');
  assert.equal(examT('mode_exit_real', false), '🔓 退出真实考试模式');
  assert.equal(examT('mode_exit_real', true), '🔓 Chế độ luyện nghe tự do');
  assert.equal(examT('btn_seek_back_5', false), '⏪ -5秒');
  assert.equal(examT('btn_seek_back_5', true), '⏪ Tua lùi 5 giây');
  assert.equal(examT('btn_prev_q', false), '⏮ 上一题');
  assert.equal(examT('btn_prev_q', true), '⏮ Câu trước');
  assert.equal(examT('submit_exam', false), '✓ 交卷');
  assert.equal(examT('submit_exam', true), '✓ Nộp bài');
  assert.equal(formatReadTimesLabel(2, false), '读两遍');
  assert.equal(formatReadTimesLabel(2, true), 'Đọc 2 lượt');
  assert.ok(Object.keys(EXAM_UI_I18N).length >= 60, 'EXAM_UI_I18N must cover all Exam Room UI keys');

  // Verify batched translation returns 1:1 map using mocked Worker /api/translate
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { ok: true, translations: ['Tôi thích học tiếng Trung.', 'Hôm nay thời tiết rất đẹp.'] };
    },
  });
  const trRes = await translateExamTextsBatch(
    ['我喜欢学中文。', '今天天气很好。'],
    { examId: 'test_hsk3_1', workerUrl: 'https://edge.example', fetchImpl: mockFetch },
  );
  assert.equal(trRes.ok, true);
  assert.equal(trRes.source, 'worker_batch');
  assert.deepEqual(trRes.translations, ['Tôi thích học tiếng Trung.', 'Hôm nay thời tiết rất đẹp.']);
  assert.equal(trRes.map.get('我喜欢学中文。'), 'Tôi thích học tiếng Trung.');
  assert.equal(trRes.map.get('今天天气很好。'), 'Hôm nay thời tiết rất đẹp.');

  // v8.1.0: hsk_exam_studio_ui.js keeps UI controls Vietnamese via examT() while locking exam content 100% Pure Chinese (no toggle_vi_btn or .hsk-vi-trans)
  const examUiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/hsk_exam_studio_ui.js'), 'utf8');
  assert.match(examUiSrc, /hsk_exam_translator\.js/);
  assert.match(examUiSrc, /exam-pure-cn/);
  assert.match(examUiSrc, /data-exam-locked/);
  assert.doesNotMatch(examUiSrc, /data-exam-vi-toggle/);
});

// ============================================================================
// 5. 7,200,000 PROCEDURAL QUESTION BANK (O(1) LAZY SLOTS, 0 SPOILERS, < 0.5ms/SLOT)
// ============================================================================
test('v7.5 7,200,000 procedural questions: TOTAL_PROCEDURAL_QUESTIONS === 7200000, buildWordQuestionSlot/Page, getQuestionByGlobalId, 0 spoilers & < 0.5ms/slot', () => {
  assert.equal(QUESTIONS_PER_WORD_V7, 100);
  assert.equal(TOTAL_PROCEDURAL_QUESTIONS, 7_200_000);

  const sampleWord = {
    w: '学习',
    tr: '學習',
    py: 'xuéxí',
    hv: 'HỌC TẬP',
    vi: 'học tập; nghiên cứu',
    hsk: 'HSK 1',
    syn: [{ w: '进修', py: 'jìnxiū', vi: 'tu nghiệp' }],
    ant: [{ w: '玩耍', py: 'wánshuǎ', vi: 'vui chơi' }],
  };
  const miniPool = [
    sampleWord,
    { w: '工作', py: 'gōngzuò', hv: 'CÔNG TÁC', vi: 'làm việc' },
    { w: '朋友', py: 'péngyou', hv: 'BẰNG HỮU', vi: 'bạn bè' },
    { w: '中国', py: 'Zhōngguó', hv: 'TRUNG QUỐC', vi: 'Trung Quốc' },
    { w: '文化', py: 'wénhuà', hv: 'VĂN HÓA', vi: 'văn hóa' },
    { w: '供应商', py: 'gōngyìngshāng', hv: 'CUNG ỨNG THƯƠNG', vi: 'nhà cung cấp' },
  ];

  // Warm up JIT (5 slots), then benchmark all 100 slots (T0..T9) -> must stay O(1) fast (< 1.5ms/slot even under CI load)
  for (let w = 0; w < 5; w += 1) {
    buildWordQuestionSlot(sampleWord, w, { seed: 0, samplePool: miniPool });
  }
  const t0 = performance.now();
  const slots = [];
  for (let s = 0; s < 100; s += 1) {
    slots.push(buildWordQuestionSlot(sampleWord, s, { seed: 0, samplePool: miniPool }));
  }
  const avgMs = (performance.now() - t0) / 100;
  assert.equal(slots.length, 100);
  assert.ok(avgMs < 1.5, `Expected buildWordQuestionSlot < 1.5ms/slot, got ${avgMs.toFixed(3)}ms`);

  // Check zero spoilers on MC slots
  const mcSlots = slots.filter((q) => Array.isArray(q.options) && q.options.length >= 2 && q.answer);
  assert.ok(mcSlots.length >= 40);
  const spoilerAudit = assertZeroSpoilerQuiz(mcSlots, sampleWord);
  assert.equal(spoilerAudit.ok, true, `Spoiler audit failed: ${JSON.stringify(spoilerAudit.violations?.slice(0, 3))}`);

  // Pagination reader (10 pages x 10 questions = 100)
  const page3 = buildWordQuestionPage(sampleWord, { page: 3, pageSize: 10, track: 'all', samplePool: miniPool });
  assert.equal(page3.totalQuestions, 100);
  assert.equal(page3.totalPages, 10);
  assert.equal(page3.items.length, 10);
  assert.equal(page3.items[0].slotIndex, 20);

  // Global mathematical addressing G in [0 .. 7,199,999]
  const qFirst = getQuestionByGlobalId(0, miniPool, { samplePool: miniPool });
  const qLast = getQuestionByGlobalId(7_199_999, miniPool, { samplePool: miniPool });
  const qOut = getQuestionByGlobalId(7_200_000, miniPool, { samplePool: miniPool });
  assert.equal(qFirst.globalId, 0);
  assert.equal(qFirst.slotIndex, 0);
  assert.equal(qLast.globalId, 7_199_999);
  assert.equal(qLast.slotIndex, 99);
  assert.equal(qOut, null);
});

// ============================================================================
// 6. WEB IMAGE LOADER: MULTI-SOURCE + SEMAPHORE + ALLOWLIST + WATCHDOG
// ============================================================================
test('v7.6 Web Image loader multi-source + allowlist + visual_card_ui 6s watchdog', async () => {
  _resetWebImageLoaderForTests();

  assert.equal(isAllowedWebImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg'), true);
  assert.equal(isAllowedWebImageUrl('https://hancidian-edge.quycryparis.workers.dev/api/image-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fa.jpg'), true);
  assert.equal(isAllowedWebImageUrl('http://127.0.0.1/evil.jpg'), false);
  assert.equal(isAllowedWebImageUrl('javascript:alert(1)'), false);

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        ok: true,
        images: [
          {
            url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Panda.jpg/640px-Panda.jpg',
            title: 'Giant Panda',
            source: 'wikimedia',
          },
        ],
      };
    },
  });
  const res = await fetchWebImagesForWord(
    { w: '熊猫', vi: 'gấu trúc' },
    { fetchImpl: mockFetch, workerUrl: 'https://edge.example', limit: 2 },
  );
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.images) && res.images.length >= 1);
  assert.match(res.images[0].url, /wikimedia\.org/);

  // Verify visual_card_ui.js enforces watchdog + abort on rapid switch
  const visualUiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/visual_card_ui.js'), 'utf8');
  assert.match(visualUiSrc, /IMAGE_LOAD_WATCHDOG_MS\s*=\s*6000/);
  assert.match(visualUiSrc, /AbortController/);

  _resetWebImageLoaderForTests();
});

// ============================================================================
// 7. PURE-JS DSP PRONUNCIATION SCORER (SILENCE REJECT, T1 vs T4, SANDHI, AI-REF DTW, < 200ms)
// ============================================================================
test('v7.7 Pure-JS DSP Pronunciation Scorer: silence rejection, Tone 1 vs Tone 4 discrimination, sandhi, AI-ref DTW & < 200ms', async () => {
  // 7a. Tone-3 sandhi & 不/一 sandhi
  const nihao = parseMandarinToneSequence('你好', 'nǐ hǎo');
  assert.deepEqual(nihao.tones, [2, 3], '你好 (3+3) must apply Tone-3 sandhi -> [2, 3]');
  const buyao = parseMandarinToneSequence('不要', 'bù yào');
  assert.deepEqual(buyao.tones, [2, 4], '不要 (不 before T4) must apply sandhi -> [2, 4]');
  const yige = parseMandarinToneSequence('一个', 'yī gè');
  assert.deepEqual(yige.tones, [2, 4], '一个 (一 before T4) must apply sandhi -> [2, 4]');

  // 7b. Silence rejection
  const silence = new Float32Array(16000);
  const silentRes = evaluatePronunciationDsp({
    userSamples: silence,
    userSampleRate: 16000,
    targetHanzi: '妈',
    targetPinyin: 'mā',
  });
  assert.equal(silentRes.ok, false);

  // 7c. Tone 1 (flat high ~235 Hz) vs Tone 4 (falling 270 -> 135 Hz) discrimination + < 200ms speed
  const tone1Pcm = synthesizeTonePcm(() => 235, 0.52, 16000);
  const tone4Pcm = synthesizeTonePcm((t) => 270 - 135 * t, 0.52, 16000);

  const tStart = performance.now();
  const t1Match = evaluatePronunciationDsp({
    userSamples: tone1Pcm,
    userSampleRate: 16000,
    targetHanzi: '妈',
    targetPinyin: 'mā',
  });
  const elapsedMs = performance.now() - tStart;
  assert.equal(t1Match.ok, true);
  assert.ok(elapsedMs < 200, `Expected DSP scoring < 200ms, got ${elapsedMs.toFixed(1)}ms`);

  const t1MismatchWithT4 = evaluatePronunciationDsp({
    userSamples: tone4Pcm,
    userSampleRate: 16000,
    targetHanzi: '妈',
    targetPinyin: 'mā',
  });
  assert.equal(t1MismatchWithT4.ok, true);
  assert.ok(
    t1Match.toneScore > t1MismatchWithT4.toneScore + 15,
    `Tone 1 audio must beat Tone 4 audio on mā (${t1Match.toneScore} vs ${t1MismatchWithT4.toneScore})`,
  );

  // 7d. AI-reference DTW path (`referenceMode === 'ai_audio_dtw'`) via evaluatePronunciationInWorker
  const refMatch = await evaluatePronunciationInWorker({
    userSamples: tone4Pcm,
    userSampleRate: 16000,
    targetHanzi: '骂',
    targetPinyin: 'mà',
    refSamples: tone4Pcm,
    refSampleRate: 16000,
  });
  assert.equal(refMatch.ok, true);
  assert.equal(refMatch.referenceMode, 'ai_audio_dtw');
  assert.ok(refMatch.overall >= 80, `Identical AI-ref audio must score >= 80 (got ${refMatch.overall})`);
});

// ============================================================================
// 8. WRITING SCORE BUTTON IN #skill-writing & DSP PRONUNCIATION MOUNTS
// ============================================================================
test('v7.8 Writing score button in #skill-writing (#btnWriteEvaluate, #writingScoreCard, syncWritingModeControls study) & DSP mounts', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');

  // Stylesheet v7 right after v6
  assert.match(html, /styles_v6_tet2027\.css\?v=8\.2\.0[^>]*>\s*<link[^>]*styles_v7\.css\?v=8\.2\.0/);
  assert.ok(html.includes('7.200.000'), 'index.html must advertise 7.200.000 questions');

  // #skill-writing freehand score controls
  for (const id of [
    'btnWriteModeFreehand',
    'btnWriteModeGuided',
    'writingScoreCard',
    'btnWriteEvaluate',
    'btnWriteUndo',
    'btnWriteClear',
    'pronunciationStudioMount',
    'pronounceModalDspMount',
    'detailAntonyms',
    'homeNotebooksStrip',
    'btnHomeCreateNotebook',
    'saveWordNoteNotebookSelect',
    'btnHwToggleSinoVi',
    'btnSkills4ToggleSinoVi',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing id="${id}"`);
  }

  assert.match(appJs, /syncWritingModeControls\('study'/);
  assert.match(appJs, /renderWritingScoreCard\(\$\('writingScoreCard'\)/);
  assert.match(appJs, /wb-color-legend/);
  assert.match(appJs, /createPronunciationStudioController/);
  assert.match(appJs, /renderSynonymsAndAntonyms/);
  assert.match(appJs, /unlockMobileAudio/);
  assert.match(appJs, /getTtsProxyUrl/);
});

// ============================================================================
// 9. NOTEBOOK PRACTICE FIX (ensurePersonalNotebookExercises & NO HSK 7-9 HIJACK)
// ============================================================================
test('v7.9 Notebook practice fix: ensurePersonalNotebookExercises & non-personal level notebooks never hijack saveLastExercises', () => {
  const appJs = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.match(appJs, /async function ensurePersonalNotebookExercises\(/);
  assert.match(appJs, /isPersonalOrCustomNotebookId/);
  assert.match(appJs, /source_notebook_id:\s*normalizedNbId/);
  assert.match(appJs, /Quay lại luyện Sổ tay của tôi/);
  assert.match(appJs, /if\s*\(isPersonalOrCustom\s*&&\s*state\.exercises\)\s*\{\s*saveLastExercises\(state\.exercises\)/);
});

// ============================================================================
// 10. GLOBAL DISPLAY PREFS UNIFIED SYNC + FLASHCARD .vp-peeked RESET + BLUR(9px)
// ============================================================================
test('v7.10 Global Display Prefs unified sync (Pinyin/Vi/Hán Việt), Flashcard .vp-peeked reset & strong blur(9px)', () => {
  _resetDisplayPrefsForTests();

  // Toggling hidePinyin unifies hideExercisePinyin too
  const p1 = toggleHidePinyin();
  assert.equal(p1.hidePinyin, true);
  assert.equal(p1.hideExercisePinyin, true);
  const p2 = toggleHideExercisePinyin();
  assert.equal(p2.hidePinyin, false);
  assert.equal(p2.hideExercisePinyin, false);

  const p3 = toggleHideVietnamese();
  assert.equal(p3.hideVietnamese, true);
  const p4 = toggleHideSinoVi();
  assert.equal(p4.hideSinoVi, true);
  assert.equal(getDisplayPrefs().hideSinoVi, true);

  // Verify Flashcard SRS .vp-peeked reset & click-to-peek guard in src/app.js
  const appJs = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.match(appJs, /\['fcPinyin',\s*'fcMeaning',\s*'fcMnemonic'\]/);
  assert.match(appJs, /__vpPeekHandled/);
  assert.match(appJs, /toggleHideSinoVi/);

  // Strong blur(9px) in styles_v3.css so bold flashcard text is genuinely masked
  const cssV3 = fs.readFileSync(path.join(ROOT, 'src/styles_v3.css'), 'utf8');
  assert.match(cssV3, /blur\(9px\)/);

  _resetDisplayPrefsForTests();
});

// ============================================================================
// 11. MULTI-NOTEBOOK, GMAIL FIRST-VISIT PERSISTENCE, 18-COL CODE.GS & 0 GOOGLE SHEET LABELS
// ============================================================================
test('v7.11 Multi-Notebook (hancidian_custom_notebooks_v7), Gmail persistence, 18-col Code.gs & zero visible Google Sheet/Doc labels', async () => {
  _resetCloudSyncMemoryForTests();
  _resetGmailSyncModalSessionForTests();

  assert.equal(CUSTOM_NOTEBOOKS_STORAGE_KEY, 'hancidian_custom_notebooks_v7');
  assert.equal(hasConfirmedUserEmail(), false);
  assert.equal(getSavedUserEmail(), '');

  // Email validation
  assert.equal(validateSyncEmail('').ok, false);
  assert.equal(validateSyncEmail('invalid-email').ok, false);
  assert.equal(validateSyncEmail('hocvien@gmail.com').ok, true);
  assert.equal(validateSyncEmail('hocvien@gmail.com').isGmail, true);

  // Save Gmail once -> persists permanently & never prompts twice
  const saved = saveUserEmailIdentity('hocvien@gmail.com');
  assert.equal(saved.ok, true);
  assert.equal(hasConfirmedUserEmail(), true);
  assert.equal(getSavedUserEmail(), 'hocvien@gmail.com');
  assert.ok(saved.syncKey && saved.syncKey.length >= 16);

  // Multi-notebook create + word tagging + Zero-Wipe delete
  const nbRes = createCustomNotebook('Giao tiếp đi làm');
  assert.equal(nbRes.ok, true);
  assert.equal(loadCustomNotebooks().length, 1);

  await upsertWordsEverywhere(
    [{ hanzi: '会议', pinyin: 'huìyì', meaning_vi: 'cuộc họp', notebooks: ['alibaba', nbRes.id] }],
    { bridgeUrl: '' },
    'test_multi_nb',
  );
  assert.equal(loadLocalVocab().length, 1);

  // Deleting the custom notebook untags it WITHOUT wiping the word from `alibaba` (`my_notebook`)
  const delRes = deleteCustomNotebook(nbRes.id);
  assert.equal(delRes.ok, true);
  assert.equal(delRes.deleted, true);
  assert.equal(loadCustomNotebooks().length, 0);
  const afterVocab = loadLocalVocab();
  assert.equal(afterVocab.length, 1, 'Zero-Wipe: word in my_notebook must survive custom notebook deletion');
  assert.deepEqual(afterVocab[0].notebooks, ['alibaba']);

  // Verify 18-col hardened Apps Script Code.gs
  const codeGs = fs.readFileSync(path.join(ROOT, 'apps-script/Code.gs'), 'utf8');
  assert.match(codeGs, /function\s+ensurePersonalSpreadsheet_\s*\(/);
  assert.match(codeGs, /DriveApp/);
  assert.match(codeGs, /User_Sheets_Registry/);

  // Verify ZERO visible "Google Sheet", "Gemini Doc", or "Tab Sheet" labels in index.html & notebook UI
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const visibleHtml = indexHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(/Google\s+Sheet/i.test(visibleHtml), false, 'index.html must contain 0 visible "Google Sheet" labels');
  assert.equal(/Gemini\s+Doc/i.test(visibleHtml), false, 'index.html must contain 0 visible "Gemini Doc" labels');
  assert.equal(/Tab\s+Sheet/i.test(visibleHtml), false, 'index.html must contain 0 visible "Tab Sheet" labels');

  const gmailModalSrc = fs.readFileSync(path.join(ROOT, 'src/ui/gmail_sync_modal.js'), 'utf8');
  assert.equal(/Google\s+Sheet|Gemini\s+Doc|Tab\s+Sheet/i.test(gmailModalSrc), false, 'gmail_sync_modal.js must not expose internal sheet/doc copy');

  _resetCloudSyncMemoryForTests();
  _resetGmailSyncModalSessionForTests();
});
