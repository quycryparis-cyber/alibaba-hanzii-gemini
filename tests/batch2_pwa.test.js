import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractHanziChars } from '../src/services/writing_board.js';
import { generateStudyExercises, evaluateSpeakingTurn } from '../src/services/gemini_client.js';
import { buildGeminiContextBundle } from '../src/core/srs_engine.js';
import { STARTER_ALIBABA_WORDS, pushWordsToCloud } from '../src/services/cloud_sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('PWA Assets, Manifest, Service Worker & Bottom-Left Version Badge Invariants', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8');
  const stylesV3Path = path.join(ROOT, 'src/styles_v3.css');
  const stylesV4Path = path.join(ROOT, 'src/styles_v4_hancidian.css');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  assert.equal(manifest.display, 'standalone');
  assert.equal(fs.existsSync(stylesV3Path), true, 'src/styles_v3.css must exist');
  assert.equal(fs.existsSync(stylesV4Path), true, 'src/styles_v4_hancidian.css must exist');
  assert.match(html, /styles_v3\.css/, 'index.html must include styles_v3.css');
  assert.match(html, /styles_v4_hancidian\.css/, 'index.html must include styles_v4_hancidian.css');
  assert.match(html, /id="globalDisplayToolbar"/, 'index.html must mount #globalDisplayToolbar');
  assert.match(html, /id="appVersionBadge"/, 'index.html must preserve #appVersionBadge');
  assert.match(html, /hanzi-writer/);
  assert.match(css, /\.version-badge[\s\S]*pointer-events:\s*none/);
  assert.match(css, /@media print[\s\S]*\.version-badge/);
  assert.match(css, /bottom:\s*66px/, 'Mobile version badge must sit cleanly above bottom nav');
  assert.match(sw, /version\.json/, 'Service Worker must never stale-cache version.json');
  assert.match(sw, /hancidian-v6\.0\.0/, 'Service Worker shell cache must be hancidian-v6.0.0');
  assert.match(sw, /hancidian-dict-index-v6\.0\.0/, 'Service Worker dict index cache must be hancidian-dict-index-v6.0.0');
  assert.match(sw, /hancidian-content-v6\.0\.0/, 'Service Worker content cache must be hancidian-content-v6.0.0');
  assert.match(sw, /alibaba-hanzii-shards-v2/, 'Service Worker must preserve alibaba-hanzii-shards-v2 cache tier');
  assert.equal(versionJson.version, 'v6.0.0');
  assert.equal(pkg.version, '6.0.0');
});

test('Writing Board char extractor & Starter Alibaba pack integrity', () => {
  assert.deepEqual(extractHanziChars('阿里巴巴 (Alibaba)!'), ['阿', '里', '巴', '巴']);
  assert.deepEqual(extractHanziChars('供应商'), ['供', '应', '商']);
  assert.ok(STARTER_ALIBABA_WORDS.length >= 8);
  assert.ok(STARTER_ALIBABA_WORDS.every((w) => w.hanzi && w.pinyin && w.meaning_vi));
});

test('Gemini Client Offline Fallback & Speaking Evaluator (0-Token without API Key)', async () => {
  const bundle = buildGeminiContextBundle(
    STARTER_ALIBABA_WORDS.map((w) => ({ ...w, hanzi_key: w.hanzi, notebook: 'alibaba', status: 'active' })),
    { count: 6 }
  );

  const res = await generateStudyExercises(bundle, { geminiApiKey: '' });
  assert.equal(res.source, 'offline_tier1');
  assert.equal(res.guard.ok, true);
  assert.equal(res.exercises.vocab_quizzes.length, 6);
  assert.ok(res.exercises.speaking_roleplay.target_words.length >= 3);

  const sp = await evaluateSpeakingTurn({
    roleplay: res.exercises.speaking_roleplay,
    userReply: `我想在${bundle.allowed_hanzi[0]}看看。`,
    bundle,
    settings: { geminiApiKey: '' },
  });
  assert.equal(sp.source, 'offline_tier1');
  assert.equal(sp.score_10, 8);
});

test('Cloud Sync Zero-Wipe guard blocks empty array pushes', async () => {
  const res = await pushWordsToCloud([], { bridgeUrl: 'https://script.google.com/macros/s/fake/exec' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'ZERO_WIPE_GUARD_EMPTY_INCOMING');
});
