import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker from '../cloudflare/worker.js';
import {
  _hydrateDictionaryData,
  _hydrateV8LexiconData,
  _resetDictionaryForTests,
  getV8LexiconStats,
  lookupWordFull,
  searchBilingual,
} from '../src/services/dict_engine.js';
import {
  _hydrateEtymologyDataForTests,
  _resetEtymologyForTests,
  fnv1aHex16,
  fnv1aHex32,
  fnv1aHex64,
  getFullWordEtymologyProfile,
  getWordLayerLabelVi,
} from '../src/services/etymology_engine.js';
import {
  renderActiveCharHistoryPanel,
  renderWordHistorySection,
} from '../src/ui/history_etymology_ui.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT, 'data', 'dict');
const V8_DIR = path.join(ROOT, 'data', 'dict_v8');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function makeMockDom() {
  function createNode(tag) {
    const node = {
      tagName: String(tag || 'div').toUpperCase(),
      className: '',
      textContent: '',
      id: '',
      type: '',
      title: '',
      dataset: {},
      attributes: {},
      style: {},
      children: [],
      listeners: {},
      setAttribute(k, v) {
        this.attributes[k] = String(v);
      },
      getAttribute(k) {
        return this.attributes[k];
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener(ev, fn) {
        this.listeners[ev] = fn;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          if (!n || !Array.isArray(n.children)) return;
          for (const c of n.children) {
            if (sel.startsWith('.') && String(c.className || '').split(/\s+/).includes(sel.slice(1))) {
              out.push(c);
            }
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      get innerHTML() {
        return this._inner || '';
      },
      set innerHTML(val) {
        this._inner = String(val || '');
        if (val === '') this.children = [];
      },
      getAllText() {
        let txt = this.textContent || '';
        for (const c of this.children) {
          txt += ' ' + (c.getAllText ? c.getAllText() : (c.textContent || ''));
        }
        return txt;
      },
    };
    return node;
  }
  return {
    createElement: createNode,
    createElementNS: (_ns, tag) => createNode(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t ?? ''), getAllText() { return this.textContent; } }),
  };
}

test('v8.3.1 Exact 78,633 unique words & 100% etymology shard integrity', () => {
  const etyMeta = readJson(path.join(V8_DIR, 'etymology_meta.json'));
  const supp = readJson(path.join(V8_DIR, 'heritage_supplement_300.json'));

  assert.equal(etyMeta.version, '8.3.0');
  assert.equal(etyMeta.base_union_words, 78333);
  assert.equal(etyMeta.heritage_supplement_words, 300);
  assert.equal(etyMeta.total_words, 78633);
  assert.equal(Object.keys(supp.entries || {}).length, 300);
  assert.ok(etyMeta.total_chars >= 12000, `Expected >= 12000 chars, got ${etyMeta.total_chars}`);
  assert.ok(etyMeta.coverage.char_orac_font > 1000, 'Should have authentic Oracle Bone coverage');
  assert.ok(etyMeta.coverage.char_seal_font > 5000, 'Should have authentic Small Seal coverage');
  assert.ok(etyMeta.coverage.char_shuowen > 5000, 'Should have authentic Shuowen coverage');
  assert.ok(etyMeta.coverage.word_with_verified_allusion > 10000, 'Should have verified classical citations/allusions');
  assert.ok(etyMeta.max_word_shard_bytes < 5 * 1024 * 1024, 'Every word_history shard must be < 5 MB');

  // Verify 32 word shards and 16 char shards exist
  for (let i = 0; i < 32; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const p = path.join(V8_DIR, 'word_history', `${hex}.json`);
    assert.equal(fs.existsSync(p), true, `Missing word_history/${hex}.json`);
  }
  for (let i = 0; i < 16; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const p = path.join(V8_DIR, 'char_history', `${hex}.json`);
    assert.equal(fs.existsSync(p), true, `Missing char_history/${hex}.json`);
  }
});

test('v8.3.2 dict_engine integrates heritage_supplement_300 into search & lookup without breaking base tests', async () => {
  const supp = readJson(path.join(V8_DIR, 'heritage_supplement_300.json'));
  const sampleSuppWord = Object.keys(supp.entries)[0];

  _resetDictionaryForTests();
  _hydrateDictionaryData({
    searchIndex: readJson(path.join(DICT_DIR, 'search_index.json')),
    curatedRich: readJson(path.join(DICT_DIR, 'curated_rich.json')),
    radicals: readJson(path.join(DICT_DIR, 'radicals.json')),
    s2tMap: readJson(path.join(DICT_DIR, 's2t_map.json')),
  });
  _hydrateV8LexiconData({
    polysemyDeep: readJson(path.join(V8_DIR, 'polysemy_deep.json')),
    idiomsDict: readJson(path.join(V8_DIR, 'idioms_dict.json')),
    colloquial2027: readJson(path.join(V8_DIR, 'colloquial_2027.json')),
    grammarCurated: readJson(path.join(V8_DIR, 'grammar_curated.json')),
    corpusExIndex: readJson(path.join(V8_DIR, 'corpus_ex_index.json')),
    heritageSupplement: supp,
  });

  const stats = getV8LexiconStats();
  assert.equal(stats.heritage_supplement_count, 300);
  const full = await lookupWordFull(sampleSuppWord);
  assert.ok(full && full.w === sampleSuppWord, `Supplement word ${sampleSuppWord} must resolve`);
  assert.ok(full.hv && full.vi, `Supplement word ${sampleSuppWord} must have hv & vi`);

  const searchRes = searchBilingual(sampleSuppWord, 'cn', 5);
  assert.ok(searchRes.some((r) => r.w === sampleSuppWord), `Search must surface ${sampleSuppWord}`);
});

test('v8.3.3 etymology_engine returns authentic 6-era script history, semantic timeline & honest allusions', async () => {
  const meta = readJson(path.join(V8_DIR, 'etymology_meta.json'));
  const samples = ['道', '马', '经济', '卧薪尝胆', '电脑'];
  const wordShards = {};
  const charShards = {};
  for (const w of samples) {
    const whHex = fnv1aHex32(w);
    if (!wordShards[whHex]) wordShards[whHex] = readJson(path.join(V8_DIR, 'word_history', `${whHex}.json`));
    for (const ch of w) {
      const chHex = fnv1aHex16(ch);
      if (!charShards[chHex]) charShards[chHex] = readJson(path.join(V8_DIR, 'char_history', `${chHex}.json`));
    }
  }

  _resetEtymologyForTests();
  _hydrateEtymologyDataForTests({ meta, wordShards, charShards });

  // Single char with Oracle Bone + Seal + Shuowen + Allusion
  const pDao = await getFullWordEtymologyProfile({ w: '道', tr: '道' });
  assert.equal(pDao.wordHistory.s, 'char');
  assert.equal(pDao.wordHistory.dt.has, 1);
  assert.match(pDao.wordHistory.dt.src, /Đạo Đức Kinh|Luận Ngữ/);
  assert.ok(pDao.charHistories.length === 1);
  assert.ok(pDao.charHistories[0].data.sw.cn.length > 0);
  assert.ok((pDao.charHistories[0].data.eras.mask & 8) !== 0, '道 must have Seal script glyph');

  // Sino-Japanese re-import compound
  const pEcon = await getFullWordEtymologyProfile({ w: '经济', tr: '經濟' });
  assert.equal(pEcon.wordHistory.s, 'sino_mod');
  assert.equal(pEcon.wordHistory.dt.has, 1);
  assert.match(pEcon.wordHistory.evo, /Nhật Bản|economy|kinh tế/i);

  // Classical idiom with verified story
  const pIdiom = await getFullWordEtymologyProfile({ w: '卧薪尝胆', tr: '臥薪嘗膽' });
  assert.equal(pIdiom.wordHistory.s, 'idiom');
  assert.equal(pIdiom.wordHistory.dt.has, 1);
  assert.match(pIdiom.wordHistory.dt.vi, /Câu Tiễn/);

  // Modern compound (honestly marked has: 0, zero fake allusion)
  const pModern = await getFullWordEtymologyProfile({ w: '电脑', tr: '電腦' });
  assert.equal(pModern.wordHistory.dt.has, 0);
  assert.ok(pModern.wordHistory.anc.includes('电') && pModern.wordHistory.anc.includes('脑'));
  assert.ok(getWordLayerLabelVi(pModern.wordHistory.s).length > 0);

  // Test UI rendering against mock DOM
  const mockDoc = makeMockDom();
  const container = mockDoc.createElement('div');
  await renderWordHistorySection(container, { w: '卧薪尝胆', tr: '臥薪嘗膽' }, {
    doc: mockDoc,
    profileOverride: pIdiom,
  });
  const txt = container.getAllText();
  assert.match(txt, /Giáp cốt văn/);
  assert.match(txt, /Kim văn/);
  assert.match(txt, /Tiểu triện/);
  assert.match(txt, /Lệ thư/);
  assert.match(txt, /Chính khải/);
  assert.match(txt, /Hiện đại/);
  assert.match(txt, /Câu Tiễn/);
  assert.match(txt, /CNS11643/);

  const charPanel = mockDoc.createElement('div');
  await renderActiveCharHistoryPanel(charPanel, { w: '道', tr: '道' }, 0, {
    doc: mockDoc,
    profileOverride: pDao,
  });
  assert.match(charPanel.getAllText(), /Thuyết văn/);
});

test('v8.3.4 Cloudflare Worker serves /api/script-font, /api/etymology/svg-pack, /api/etymology/stats with strict validation', async () => {
  const store = new Map([
    ['etymology_v83/fonts/orac.woff2', { bytes: new Uint8Array([0x77, 0x4f, 0x46, 0x32]), etag: '"orac-v1"' }],
    ['etymology_v83/svg_packs/0a.json', { bytes: new TextEncoder().encode('{"水":{"bronze":"<svg></svg>"}}'), etag: '"svg-0a"' }],
    ['etymology_v83/manifest.json', { bytes: new TextEncoder().encode('{"version":"8.3.0","total_words":78633}'), etag: '"man-v83"' }],
  ]);

  const mockR2 = {
    async get(key) {
      const hit = store.get(key);
      if (!hit) return null;
      return {
        body: hit.bytes,
        httpEtag: hit.etag,
        async arrayBuffer() { return hit.bytes.buffer.slice(hit.bytes.byteOffset, hit.bytes.byteOffset + hit.bytes.byteLength); },
        async text() { return new TextDecoder().decode(hit.bytes); },
      };
    },
  };
  const env = { IMG_R2: mockR2 };

  // Health reports 8.3.0
  const rHealth = await worker.fetch(new Request('https://hancidian-edge.example/health'), env, {});
  const hJson = await rHealth.json();
  assert.equal(hJson.version, '8.3.0');

  // Path traversal rejected (encoded .. and mid-name ..)
  const rBad = await worker.fetch(new Request('https://hancidian-edge.example/api/script-font/%2e%2e%2fsecret.txt'), env, {});
  assert.equal(rBad.status, 400);
  const rBad2 = await worker.fetch(new Request('https://hancidian-edge.example/api/script-font/bad..name.ttf'), env, {});
  assert.equal(rBad2.status, 400);

  // Font 200 & 304
  const rFont = await worker.fetch(new Request('https://hancidian-edge.example/api/script-font/orac.woff2'), env, {});
  assert.equal(rFont.status, 200);
  assert.equal(rFont.headers.get('Content-Type'), 'font/woff2');
  const rFont304 = await worker.fetch(
    new Request('https://hancidian-edge.example/api/script-font/orac.woff2', { headers: { 'If-None-Match': '"orac-v1"' } }),
    env,
    {},
  );
  assert.equal(rFont304.status, 304);

  // SVG pack 200 & invalid 400
  const rSvgBad = await worker.fetch(new Request('https://hancidian-edge.example/api/etymology/svg-pack/zz.json'), env, {});
  assert.equal(rSvgBad.status, 400);
  const rSvg = await worker.fetch(new Request('https://hancidian-edge.example/api/etymology/svg-pack/0a.json'), env, {});
  assert.equal(rSvg.status, 200);
  const svgJson = await rSvg.json();
  assert.ok(svgJson['水']?.bronze);

  // Stats 200
  const rStats = await worker.fetch(new Request('https://hancidian-edge.example/api/etymology/stats'), env, {});
  assert.equal(rStats.status, 200);
  const stJson = await rStats.json();
  assert.equal(stJson.version, '8.3.0');
  assert.equal(stJson.total_words, 78633);
});

test('v8.3.5 Version sync v8.3.0, CSS typography hygiene & THIRD_PARTY_FONT_LICENSES.md OGDL attribution', () => {
  const versionJson = readJson(path.join(ROOT, 'version.json'));
  const pkg = readJson(path.join(ROOT, 'package.json'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const stylesV8 = fs.readFileSync(path.join(ROOT, 'src', 'styles_v8.css'), 'utf8');
  const licenses = fs.readFileSync(path.join(ROOT, 'THIRD_PARTY_FONT_LICENSES.md'), 'utf8');

  assert.equal(versionJson.version, 'v8.3.0');
  assert.equal(pkg.version, '8.3.0');
  assert.match(html, /id="appVersionBadge"[^>]*>v8\.3\.0</);
  assert.match(html, /id="detailHistoryCard"/);
  assert.match(html, /id="detailHanziHistoryMount"/);
  assert.match(sw, /APP_VERSION\s*=\s*'v8\.3\.0'/);
  assert.match(sw, /etymology_engine\.js/);
  assert.match(sw, /history_etymology_ui\.js/);
  assert.match(sw, /\/api\/script-font\//);

  assert.equal(/font-weight\s*:\s*(?:800|900)\b/i.test(stylesV8), false);
  assert.equal(/\b(?:Segoe\s+UI|system-ui)\b/i.test(stylesV8), false);
  assert.match(stylesV8, /HanCidianOrac/);
  assert.match(stylesV8, /HanCidianSeal/);
  assert.match(stylesV8, /HanCidianClerical/);
  assert.match(stylesV8, /HanCidianKai/);
  assert.match(licenses, /CNS11643中文標準交換碼全字庫網站/);
  assert.ok(fnv1aHex64('马').length === 2);
});
