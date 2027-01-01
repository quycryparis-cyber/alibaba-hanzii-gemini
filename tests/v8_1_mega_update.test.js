import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import worker from '../cloudflare/worker.js';
import {
  decodeCompactNotebookVault,
  encodeCompactNotebookVault,
  parseImportPayload,
} from '../src/core/vocab_schema.js';
import {
  _hydrateDictionaryData,
  getRadicalsList,
  searchByRadical,
} from '../src/services/dict_engine.js';
import { isAllowedWebImageUrl } from '../src/services/web_image_loader.js';
import { resolveEffectiveNotebookVaultUrl } from '../src/core/runtime_config.js';

const ROOT = process.cwd();

test('v8.1.1 Hanzii 5-col headerless CSV parser preserves Sino-Vietnamese, meaning_vi, note & compact vault gzip round-trip', () => {
  const sampleCsv = [
    '"汉语";"Hànyǔ";"HÁN NGỮ";"Hán ngữ; tiếng Hán; tiếng Hoa";""',
    '"口";"kǒu";"KHẨU";"miệng; mồm; cửa";"Lượng từ chỉ người"',
    '"词典";"cídiǎn";"TỪ ĐIỂN";"từ điển; quyển từ điển";"Sách tra cứu"',
  ].join('\n');

  const parsed = parseImportPayload(sampleCsv, { notebook: 'alibaba', source: 'hanzii_csv' });
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries[0].hanzi, '汉语');
  assert.equal(parsed.entries[0].sino_vi, 'HÁN NGỮ');
  assert.match(parsed.entries[0].meaning_vi, /Hán ngữ/);
  assert.equal(parsed.entries[1].hanzi, '口');
  assert.equal(parsed.entries[1].sino_vi, 'KHẨU');
  assert.equal(parsed.entries[1].note, 'Lượng từ chỉ người');

  const encoded = encodeCompactNotebookVault(parsed.entries, [{ id: 'nb_work_1a2b', name: 'Công việc' }]);
  const gz = zlib.gzipSync(JSON.stringify(encoded), { level: 9 });
  const decoded = decodeCompactNotebookVault(JSON.parse(zlib.gunzipSync(gz).toString('utf8')));
  assert.equal(decoded.words.length, 3);
  assert.equal(decoded.words[1].note, 'Lượng từ chỉ người');
  assert.equal(decoded.words[1].sino_vi, 'KHẨU');
  assert.equal(decoded.customNotebooks.length, 1);
  assert.equal(decoded.customNotebooks[0].name, 'Công việc');
});

test('v8.1.2 Cloudflare Worker /api/notebook/vault secret-path HMAC storage + Zero-Wipe 409 guard + backup', async () => {
  const store = new Map();
  const mockR2 = {
    async get(key) {
      const rec = store.get(key);
      if (!rec) return null;
      return {
        body: new ReadableStream({
          start(c) {
            c.enqueue(rec.bytes);
            c.close();
          },
        }),
        httpMetadata: rec.httpMetadata,
        customMetadata: rec.customMetadata,
        async arrayBuffer() {
          return rec.bytes.buffer.slice(rec.bytes.byteOffset, rec.bytes.byteOffset + rec.bytes.byteLength);
        },
      };
    },
    async put(key, val, opts = {}) {
      const bytes = val instanceof Uint8Array ? val : new Uint8Array(val);
      store.set(key, { bytes, httpMetadata: opts.httpMetadata || {}, customMetadata: opts.customMetadata || {} });
    },
  };

  const env = { IMG_R2: mockR2, ALLOWED_ORIGINS: '*', VAULT_SECRET: 'test-secret-pepper' };
  const payload = encodeCompactNotebookVault([
    { hanzi: '词典', pinyin: 'cídiǎn', sino_vi: 'TỪ ĐIỂN', meaning_vi: 'từ điển', note: 'test note' },
  ]);
  const gz = zlib.gzipSync(JSON.stringify(payload));

  const putResp = await worker.fetch(
    new Request('https://edge.example/api/notebook/vault?email=quycryparis@gmail.com', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/gzip', 'X-Word-Count': '1' },
      body: gz,
    }),
    env,
  );
  assert.equal(putResp.status, 200);
  const putJson = await putResp.json();
  assert.equal(putJson.ok, true);
  assert.equal(putJson.count, 1);

  // Stored under secret HMAC path (never raw email in R2 key!)
  const keys = Array.from(store.keys());
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^user_vaults\/v1\/[0-9a-f]{64}\/notebook\.json\.gz$/);
  assert.ok(!keys[0].includes('quycryparis'));

  // Zero-Wipe guard blocks empty overwrite with 409
  const wipeResp = await worker.fetch(
    new Request('https://edge.example/api/notebook/vault?email=quycryparis@gmail.com', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'quycryparis@gmail.com', words: [] }),
    }),
    env,
  );
  assert.equal(wipeResp.status, 409);

  // GET returns decompressed payload with all data intact
  const getResp = await worker.fetch(
    new Request('https://edge.example/api/notebook/vault?email=quycryparis@gmail.com'),
    env,
  );
  assert.equal(getResp.status, 200);
  const getJson = await getResp.json();
  const rows = getJson.rows || getJson.vault?.rows || [];
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], '词典');
  assert.equal(resolveEffectiveNotebookVaultUrl('https://edge.example'), 'https://edge.example/api/notebook/vault');
});

test('v8.1.3 Real-Photo R2 allowlist includes thumb.wikimedia.org, visual_card_ui removes SVG fake-photo mode, and Gmail modal purges duplicates', () => {
  assert.equal(
    isAllowedWebImageUrl('https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e4/Latte_and_dark_coffee.jpg/500px-Latte_and_dark_coffee.jpg'),
    true,
  );
  const vcSrc = fs.readFileSync(path.join(ROOT, 'src/ui/visual_card_ui.js'), 'utf8');
  assert.doesNotMatch(vcSrc, /🎨 Minh họa SVG/);
  assert.match(vcSrc, /Ảnh thật/);

  const modalSrc = fs.readFileSync(path.join(ROOT, 'src/ui/gmail_sync_modal.js'), 'utf8');
  assert.match(modalSrc, /purgeAllGmailSyncModals/);
  assert.match(modalSrc, /hancidian:cloud-sync-done/);
});

test('v8.1.4 Full 214 Kangxi Radicals Simplified & Traditional enrichment + bidirectional lookup', () => {
  const radJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dict/radicals.json'), 'utf8'));
  assert.equal(radJson.radicals.length, 214);
  const diffCount = radJson.radicals.filter((r) => r.has_simp_diff).length;
  assert.ok(diffCount >= 25, `Expected >= 25 radicals with Simplified/Traditional diffs, got ${diffCount}`);

  const byTrad = new Map(radJson.radicals.map((r) => [r.r_trad, r]));
  assert.equal(byTrad.get('馬').r_simp, '马');
  assert.equal(byTrad.get('馬').strokes_simp, 3);
  assert.equal(byTrad.get('馬').strokes_trad, 10);
  assert.equal(byTrad.get('魚').r_simp, '鱼');
  assert.equal(byTrad.get('鳥').r_simp, '鸟');
  assert.equal(byTrad.get('龍').r_simp, '龙');
  assert.equal(byTrad.get('龜').r_simp, '龟');
  assert.equal(byTrad.get('頁').r_simp, '页');
  assert.equal(byTrad.get('風').r_simp, '风');
  assert.equal(byTrad.get('飛').r_simp, '飞');
  assert.equal(byTrad.get('齒').r_simp, '齿');
  assert.equal(byTrad.get('齊').r_simp, '齐');
  assert.equal(byTrad.get('見').r_simp, '见');
  assert.equal(byTrad.get('貝').r_simp, '贝');
  assert.equal(byTrad.get('車').r_simp, '车');
  assert.equal(byTrad.get('門').r_simp, '门');
  assert.ok(byTrad.get('言').variants_simp.includes('讠'));
  assert.ok(byTrad.get('食').variants_simp.includes('饣'));
  assert.ok(byTrad.get('金').variants_simp.includes('钅'));
  assert.ok(byTrad.get('糸').variants_simp.includes('纟'));

  _hydrateDictionaryData({
    meta: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dict/meta.json'), 'utf8')),
    searchIndex: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dict/search_index.json'), 'utf8')),
    curatedRich: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/dict/curated_rich.json'), 'utf8')),
    radicals: radJson,
  });
  const list = getRadicalsList();
  assert.equal(list.total, 214);
  const resTrad = searchByRadical('馬', 20);
  const resSimp = searchByRadical('马', 20);
  assert.ok(resTrad.length > 0 && resSimp.length > 0);
  assert.deepEqual(resTrad.map((x) => x.w), resSimp.map((x) => x.w));
});

test('v8.1.5 Pure-Chinese Exam & Exercise Lock CSS immunity and zero Vietnamese translation on exam content', () => {
  const cssV8 = fs.readFileSync(path.join(ROOT, 'src/styles_v8.css'), 'utf8');
  assert.match(cssV8, /\.exam-pure-cn/);
  assert.match(cssV8, /\[data-exam-locked="1"\]/);
  assert.match(cssV8, /\.hsk-vi-trans\s*\{\s*display:\s*none\s*!important;/);

  const examUi = fs.readFileSync(path.join(ROOT, 'src/ui/hsk_exam_studio_ui.js'), 'utf8');
  assert.match(examUi, /exam-pure-cn/);
  assert.doesNotMatch(examUi, /data-exam-vi-toggle/);
});
