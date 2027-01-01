import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker, { fnv1aPackHex } from '../cloudflare/worker.js';
import {
  DEFAULT_CLOUDFLARE_WORKER_URL,
  resolveEffectiveVocabImageUrl,
} from '../src/core/runtime_config.js';
import {
  _hydrateDictionaryData,
  _hydrateV8LexiconData,
  _resetDictionaryForTests,
  getColloquial2027Catalog,
  getIdiomsCatalog,
  getV8LexiconStats,
  lookupWordFull,
  searchBilingual,
} from '../src/services/dict_engine.js';
import {
  MIN_EXAMPLES_PER_SENSE,
  ensureTenExamplesPerSense,
  getAllSenseExamplesFlat,
  hydrateCorpusExIndex,
} from '../src/services/sense_example_engine.js';
import {
  buildRealisticGrammarGuide,
  hydrateGrammarCurated,
} from '../src/services/grammar_realism_engine.js';
import {
  buildR2VocabImageUrl,
  isAllowedWebImageUrl,
} from '../src/services/web_image_loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT, 'data', 'dict');
const DICT_V8_DIR = path.join(ROOT, 'data', 'dict_v8');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const SEARCH_INDEX = readJson(path.join(DICT_DIR, 'search_index.json'));
const CURATED_RICH = readJson(path.join(DICT_DIR, 'curated_rich.json'));
const RADICALS = readJson(path.join(DICT_DIR, 'radicals.json'));
const S2T_MAP = readJson(path.join(DICT_DIR, 's2t_map.json'));

const POLYSEMY_DEEP = readJson(path.join(DICT_V8_DIR, 'polysemy_deep.json'));
const IDIOMS_DICT = readJson(path.join(DICT_V8_DIR, 'idioms_dict.json'));
const COLLOQUIAL_2027 = readJson(path.join(DICT_V8_DIR, 'colloquial_2027.json'));
const GRAMMAR_CURATED = readJson(path.join(DICT_V8_DIR, 'grammar_curated.json'));
const CORPUS_EX_INDEX = readJson(path.join(DICT_V8_DIR, 'corpus_ex_index.json'));

function hydrateAllV8Data() {
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    searchIndex: SEARCH_INDEX,
    curatedRich: CURATED_RICH,
    radicals: RADICALS,
    s2tMap: S2T_MAP,
  });
  _hydrateV8LexiconData({
    polysemyDeep: POLYSEMY_DEEP,
    idiomsDict: IDIOMS_DICT,
    colloquial2027: COLLOQUIAL_2027,
    grammarCurated: GRAMMAR_CURATED,
    corpusExIndex: CORPUS_EX_INDEX,
  });
  hydrateGrammarCurated(GRAMMAR_CURATED);
  hydrateCorpusExIndex(CORPUS_EX_INDEX);
}

// ============================================================================
// v8.1: ALL 5 data/dict_v8/*.json COUNTS & SCHEMAS
// ============================================================================
test('v8.1 All 5 data/dict_v8/*.json datasets exist with valid counts and schemas', () => {
  const requiredFiles = [
    'polysemy_deep.json',
    'idioms_dict.json',
    'colloquial_2027.json',
    'grammar_curated.json',
    'corpus_ex_index.json',
  ];
  for (const name of requiredFiles) {
    assert.equal(fs.existsSync(path.join(DICT_V8_DIR, name)), true, `Missing data/dict_v8/${name}`);
  }

  // 1. polysemy_deep.json
  const polyKeys = Object.keys(POLYSEMY_DEEP.entries || {});
  assert.ok(polyKeys.length >= 26_000, `polysemy_deep.json expected >= 26,000 entries, got ${polyKeys.length}`);
  assert.ok(POLYSEMY_DEEP.entries['打']?.senses?.length >= 8, 'polysemy_deep["打"] must have >= 8 senses');

  // 2. idioms_dict.json
  const idiomKeys = Object.keys(IDIOMS_DICT.entries || {});
  assert.equal(idiomKeys.length, 5808, `idioms_dict.json expected 5808 entries, got ${idiomKeys.length}`);
  const sampleIdiom = IDIOMS_DICT.entries['画蛇添足'];
  assert.ok(sampleIdiom && sampleIdiom.w === '画蛇添足' && sampleIdiom.py && sampleIdiom.tone);

  // 3. colloquial_2027.json
  const curatedCol = Array.isArray(COLLOQUIAL_2027.curated)
    ? COLLOQUIAL_2027.curated
    : Object.values(COLLOQUIAL_2027.curated || {});
  const minedCol = Array.isArray(COLLOQUIAL_2027.mined_colloquial)
    ? COLLOQUIAL_2027.mined_colloquial
    : Object.values(COLLOQUIAL_2027.mined_colloquial || {});
  assert.equal(curatedCol.length, 700, `colloquial_2027 curated expected 700, got ${curatedCol.length}`);
  assert.equal(curatedCol.length + minedCol.length, 2034, 'colloquial_2027 total expected 2034');
  assert.equal(Array.isArray(COLLOQUIAL_2027.categories) ? COLLOQUIAL_2027.categories.length : 0, 12);

  // 4. grammar_curated.json
  const gramKeys = Object.keys(GRAMMAR_CURATED.entries || {});
  assert.ok(gramKeys.length >= 270, `grammar_curated.json expected >= 270 entries, got ${gramKeys.length}`);
  assert.ok(GRAMMAR_CURATED.entries['见面']?.is_separable === true, '见面 must be marked separable');

  // 5. corpus_ex_index.json
  assert.ok(Array.isArray(CORPUS_EX_INDEX.pool) && CORPUS_EX_INDEX.pool.length >= 25_000);
  assert.ok(Object.keys(CORPUS_EX_INDEX.index || {}).length >= 20_000);
});

// ============================================================================
// v8.2: POLYSEMY + ensureTenExamplesPerSense (打 / 来 / 上 / 开)
// ============================================================================
test('v8.2 Deep Polysemy & ensureTenExamplesPerSense: 打/来/上/开 have >= 10 unique bilingual examples per sense, 0 empty py/vi, 0 cross-sense dupes', async () => {
  hydrateAllV8Data();

  assert.equal(MIN_EXAMPLES_PER_SENSE, 10);
  const stats = getV8LexiconStats();
  assert.equal(stats.v8_loaded, true);
  assert.equal(stats.idioms_count, 5808);
  assert.equal(stats.colloquial_total, 2034);

  const polyWords = ['打', '来', '上', '开'];
  for (const w of polyWords) {
    const full = await lookupWordFull(w);
    assert.ok(full && full.w === w, `lookupWordFull("${w}") must succeed`);

    const enriched = ensureTenExamplesPerSense(full, full.pos_defs);
    let totalSenses = 0;
    const seenAcrossAllSenses = new Set();

    for (const grp of enriched) {
      assert.ok(Array.isArray(grp.items) && grp.items.length >= 1, `${w} POS group "${grp.pos}" empty`);
      for (const item of grp.items) {
        totalSenses += 1;
        assert.ok(
          Array.isArray(item.examples) && item.examples.length >= 10,
          `${w} sense "${item.vi}" expected >= 10 examples, got ${item.examples?.length || 0}`,
        );
        for (const ex of item.examples) {
          assert.ok(typeof ex.cn === 'string' && ex.cn.trim().length > 0, `${w}: empty ex.cn`);
          assert.ok(typeof ex.py === 'string' && ex.py.trim().length > 0, `${w}: empty ex.py for "${ex.cn}"`);
          assert.ok(typeof ex.vi === 'string' && ex.vi.trim().length > 0, `${w}: empty ex.vi for "${ex.cn}"`);
          assert.ok(typeof ex.context_vi === 'string' && ex.context_vi.trim().length > 0, `${w}: empty ex.context_vi`);

          const normCn = ex.cn.replace(/[\s，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,.!?;:'"]/g, '');
          assert.equal(
            seenAcrossAllSenses.has(normCn),
            false,
            `${w}: cross-sense duplicate example detected: "${ex.cn}"`,
          );
          seenAcrossAllSenses.add(normCn);
        }
      }
    }

    assert.ok(totalSenses >= 5, `${w} expected >= 5 polysemous senses, got ${totalSenses}`);
    const flat = getAllSenseExamplesFlat(enriched);
    assert.ok(
      flat.length >= totalSenses * 10,
      `${w} flat examples (${flat.length}) must be >= ${totalSenses * 10}`,
    );
  }
});

// ============================================================================
// v8.3: IDIOMS (画蛇添足 / 一举两得 / 半途而废) + 5,808 CATALOG
// ============================================================================
test('v8.3 Idioms Catalog (5,808 entries) & detail metadata for 画蛇添足, 一举两得, 半途而废', async () => {
  hydrateAllV8Data();

  const fullCatalog = getIdiomsCatalog({ page: 1, pageSize: 24 });
  assert.equal(fullCatalog.total, 5808);
  assert.equal(fullCatalog.items.length, 24);

  const praiseCatalog = getIdiomsCatalog({ tone: 'praise', page: 1, pageSize: 12 });
  assert.ok(praiseCatalog.total >= 400);
  assert.ok(praiseCatalog.items.every((it) => it.tone === 'praise'));

  const flagshipIdioms = [
    { w: '画蛇添足', expectedTone: 'criticism' },
    { w: '一举两得', expectedTone: 'praise' },
    { w: '半途而废', expectedTone: 'criticism' },
  ];

  for (const { w, expectedTone } of flagshipIdioms) {
    const full = await lookupWordFull(w);
    assert.ok(full && full.w === w, `lookupWordFull idiom "${w}" failed`);
    assert.equal(full.is_idiom, true, `"${w}" must have is_idiom === true`);
    assert.ok(full.idiom_meta && typeof full.idiom_meta === 'object', `"${w}" missing idiom_meta`);
    assert.equal(full.idiom_meta.tone, expectedTone, `"${w}" expected tone ${expectedTone}`);
    assert.ok(full.idiom_meta.literal_vi || full.idiom_meta.fig_vi, `"${w}" missing literal/fig explanation`);

    const posDefs = ensureTenExamplesPerSense(full, full.pos_defs);
    assert.ok(posDefs[0].items[0].examples.length >= 10, `Idiom "${w}" must have >= 10 examples`);

    const queryCat = getIdiomsCatalog({ query: w, page: 1, pageSize: 10 });
    assert.ok(queryCat.items.some((x) => x.w === w), `getIdiomsCatalog query "${w}" must find "${w}"`);
  }
});

// ============================================================================
// v8.4: COLLOQUIAL 2027 (内卷 / 搭子 / 靠谱 / 大模型 / 996) + 2,034 CATALOG
// ============================================================================
test('v8.4 Colloquial 2027 Catalog (2,034 total / 700 curated) & lookup for 内卷, 搭子, 靠谱, 大模型, 996', async () => {
  hydrateAllV8Data();

  const allCol = getColloquial2027Catalog({ curatedOnly: false, page: 1, pageSize: 24 });
  assert.equal(allCol.total, 2034);
  assert.equal(allCol.items.length, 24);

  const curatedCol = getColloquial2027Catalog({ curatedOnly: true, page: 1, pageSize: 24 });
  assert.equal(curatedCol.total, 700);
  assert.ok(curatedCol.items.every((it) => it.is_curated === true));

  const flagshipCol = ['内卷', '搭子', '靠谱', '大模型', '996'];
  for (const w of flagshipCol) {
    const full = await lookupWordFull(w);
    assert.ok(full && full.w === w, `lookupWordFull colloquial "${w}" failed`);
    assert.equal(full.is_colloquial, true, `"${w}" must have is_colloquial === true`);
    assert.ok(full.colloquial_meta && typeof full.colloquial_meta === 'object', `"${w}" missing colloquial_meta`);
    assert.ok(full.colloquial_meta.register, `"${w}" missing register`);
    assert.ok(full.colloquial_meta.usage_tip_vi, `"${w}" missing usage_tip_vi`);

    const searchHits = searchBilingual(w, 'auto', 10);
    assert.ok(searchHits.some((h) => h.w === w), `searchBilingual("${w}") must find "${w}"`);

    const catHits = getColloquial2027Catalog({ query: w, curatedOnly: false, page: 1, pageSize: 10 });
    assert.ok(catHits.items.some((x) => x.w === w), `getColloquial2027Catalog query "${w}" must find "${w}"`);
  }
});

// ============================================================================
// v8.5: BESPOKE GRAMMAR REALISM DIVERSITY (ZERO IDENTICAL BOILERPLATE!)
// ============================================================================
test('v8.5 Bespoke Grammar Realism: 见面 separable, 了, 小心, idiom, colloquial, noun/verb/adj have zero identical boilerplate', async () => {
  hydrateAllV8Data();

  const targets = [
    { w: '见面', check: (g) => assert.equal(g.is_separable, true, '见面 must be separable') },
    { w: '了', check: (g) => assert.equal(g.is_curated_grammar, true, '了 must use curated grammar') },
    { w: '小心', check: (g) => assert.equal(g.is_curated_grammar, true, '小心 must use curated grammar') },
    { w: '画蛇添足', check: (g) => assert.ok(String(g.grammar_profile_key || '').includes('idiom') || g.is_curated_grammar) },
    { w: '内卷', check: (g) => assert.ok(String(g.grammar_profile_key || '').includes('colloquial') || g.is_curated_grammar) },
    { w: '电脑', check: (g) => assert.ok(Array.isArray(g.patterns) && g.patterns.length >= 2) },
    { w: '跑步', check: (g) => assert.ok(g.negation_rule && g.usage_notes.length >= 1) },
    { w: '漂亮', check: (g) => assert.ok(g.reduplication && g.vn_pitfall_vi) },
  ];

  const pitfalls = new Set();
  const usageFirstLines = new Set();

  for (const t of targets) {
    const full = await lookupWordFull(t.w);
    const enrichedPosDefs = ensureTenExamplesPerSense(full, full.pos_defs);
    const flatEx = getAllSenseExamplesFlat(enrichedPosDefs);
    const guide = buildRealisticGrammarGuide({ ...full, pos_defs: enrichedPosDefs }, { examples: flatEx });

    assert.ok(guide && typeof guide === 'object', `Grammar guide missing for ${t.w}`);
    assert.ok(Array.isArray(guide.patterns) && guide.patterns.length >= 1, `${t.w}: missing patterns`);
    assert.ok(Array.isArray(guide.usage_notes) && guide.usage_notes.length >= 1, `${t.w}: missing usage_notes`);
    assert.ok(Array.isArray(guide.common_mistakes) && guide.common_mistakes.length >= 1, `${t.w}: missing common_mistakes`);
    assert.ok(typeof guide.vn_pitfall_vi === 'string' && guide.vn_pitfall_vi.trim().length > 10, `${t.w}: missing vn_pitfall_vi`);
    assert.ok(typeof guide.compare_note_vi === 'string' && guide.compare_note_vi.trim().length > 10, `${t.w}: missing compare_note_vi`);
    t.check(guide);

    pitfalls.add(guide.vn_pitfall_vi.trim());
    usageFirstLines.add(guide.usage_notes[0].trim());
  }

  // Zero identical boilerplate across all 8 diverse words!
  assert.equal(pitfalls.size, targets.length, `Expected ${targets.length} unique vn_pitfall_vi, got ${pitfalls.size}`);
  assert.equal(usageFirstLines.size, targets.length, `Expected ${targets.length} unique usage_notes[0], got ${usageFirstLines.size}`);
});

// ============================================================================
// v8.6: CLOUDFLARE R2 WEBP 100% WIRING (WORKER, WRANGLER, RUNTIME, UI, HTML)
// ============================================================================
test('v8.6 Cloudflare R2 WebP 100% wiring: runtime resolver, allowlist, worker /api/vocab-image, wrangler.toml & UI hooks', async () => {
  // 1. URL resolver & allowlist
  const r2Url = resolveEffectiveVocabImageUrl('熊猫');
  assert.equal(r2Url, `${DEFAULT_CLOUDFLARE_WORKER_URL}/api/vocab-image?w=${encodeURIComponent('熊猫')}`);
  assert.equal(buildR2VocabImageUrl('画蛇添足'), `${DEFAULT_CLOUDFLARE_WORKER_URL}/api/vocab-image?w=${encodeURIComponent('画蛇添足')}`);
  assert.equal(isAllowedWebImageUrl(r2Url), true, 'R2 /api/vocab-image URL must be allowlisted');
  assert.equal(isAllowedWebImageUrl('http://127.0.0.1/api/vocab-image?w=test'), false);
  assert.equal(isAllowedWebImageUrl('javascript:alert(1)'), false);

  // 2. Worker /api/vocab-image mock R2 pack range-read -> returns image/webp
  // Minimal valid RIFF....WEBP header bytes (16 bytes)
  const fakeWebp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x08, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
  ]);
  // Compute bit-exact FNV-1a pack hex matching worker.js (`real_idx/{hex}.json` + `real_packs/{hex}.bin`)
  const word = '词典';
  const packHex = fnv1aPackHex(word);
  assert.match(packHex, /^[0-9a-f]{2}$/);
  const mockImgR2 = {
    async get(key) {
      if (key === `real_idx/${packHex}.json`) {
        const body = JSON.stringify({ [word]: [0, fakeWebp.byteLength] });
        return {
          async text() { return body; },
          async json() { return JSON.parse(body); },
        };
      }
      if (key === `real_packs/${packHex}.bin`) {
        return {
          body: fakeWebp,
          async arrayBuffer() { return fakeWebp.buffer.slice(0); },
        };
      }
      if (key === 'real_manifest.json') {
        const body = JSON.stringify({ version: '8.1.0', format: 'real_photo_webp', total_words: 500, packs: 200 });
        return {
          async text() { return body; },
          async json() { return JSON.parse(body); },
        };
      }
      return null;
    },
  };

  const imgResp = await worker.fetch(
    new Request(`https://hancidian-edge.example/api/vocab-image?w=${encodeURIComponent(word)}`),
    { IMG_R2: mockImgR2, ALLOWED_ORIGINS: '*' },
  );
  assert.equal(imgResp.status, 200, `Expected 200 from /api/vocab-image, got ${imgResp.status}`);
  assert.match(String(imgResp.headers.get('content-type') || ''), /image\/webp/i);
  const imgBytes = new Uint8Array(await imgResp.arrayBuffer());
  assert.equal(imgBytes.byteLength, fakeWebp.byteLength);

  const statsResp = await worker.fetch(
    new Request('https://hancidian-edge.example/api/vocab-image/stats'),
    { IMG_R2: mockImgR2, ALLOWED_ORIGINS: '*' },
  );
  assert.equal(statsResp.status, 200);
  const statsJson = await statsResp.json();
  assert.equal(statsJson.ok, true);

  // 3. wrangler.toml & UI/HTML hooks
  const wranglerToml = fs.readFileSync(path.join(ROOT, 'cloudflare/wrangler.toml'), 'utf8');
  assert.match(wranglerToml, /binding\s*=\s*"IMG_R2"/);
  assert.match(wranglerToml, /bucket_name\s*=\s*"hancidian-images"/);

  const visualCardSrc = fs.readFileSync(path.join(ROOT, 'src/ui/visual_card_ui.js'), 'utf8');
  assert.match(visualCardSrc, /buildR2VocabImageCandidate/);

  const notebookUiSrc = fs.readFileSync(path.join(ROOT, 'src/ui/notebook_studio_ui.js'), 'utf8');
  assert.match(notebookUiSrc, /buildR2VocabImageUrl/);
  assert.match(notebookUiSrc, /nb-grid-thumb/);
  assert.match(notebookUiSrc, /nb-list-thumb/);

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const id of [
    'fcMediaWrap',
    'fcWebpImg',
    'btnFcToggleImg',
    'btnHomeOpenIdioms',
    'btnHomeOpenColloquial2027',
    'v8IdiomsPanel',
    'v8IdiomsMount',
    'v8ColloquialPanel',
    'v8ColloquialMount',
  ]) {
    assert.ok(indexHtml.includes(`id="${id}"`), `index.html missing id="${id}"`);
  }

  const appJs = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.match(appJs, /ensureTenExamplesPerSense/);
  assert.match(appJs, /getAllSenseExamplesFlat/);
  assert.match(appJs, /buildR2VocabImageUrl/);
  assert.match(appJs, /renderIdiomsExplorer/);
  assert.match(appJs, /renderColloquial2027Explorer/);
  assert.match(appJs, /search-item-thumb/);
  assert.match(appJs, /v8-idiom-banner/);
  assert.match(appJs, /v8-colloquial-banner/);
});

// ============================================================================
// v8.7: VERSION SYNC v8.0.0, SW PRECACHING, .GITIGNORE & ARIAL CSS HYGIENE
// ============================================================================
test('v8.7 Version sync v8.0.0, SW precache/R2 cache, .gitignore .wrangler & styles_v8.css Arial weight <= 700 hygiene', () => {
  const versionJson = readJson(path.join(ROOT, 'version.json'));
  const pkg = readJson(path.join(ROOT, 'package.json'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  const stylesV8 = fs.readFileSync(path.join(ROOT, 'src/styles_v8.css'), 'utf8');

  assert.equal(versionJson.version, 'v8.2.0');
  assert.ok(typeof versionJson.updated_at === 'string' && versionJson.updated_at.length > 0);
  assert.ok(typeof versionJson.notes === 'string' && versionJson.notes.length > 0);
  assert.equal(pkg.version, '8.2.0');

  assert.match(html, /styles_v8\.css\?v=8\.2\.0/);
  assert.match(html, /src\/app\.js\?v=8\.2\.0/);
  assert.match(html, /id="appVersionBadge"[^>]*>v8\.2\.0</);

  assert.match(sw, /APP_VERSION\s*=\s*'v8\.2\.0'/);
  assert.match(sw, /hancidian-v8\.2\.0/);
  assert.match(sw, /hancidian-content-v8\.2\.0/);
  assert.match(sw, /\.\/src\/styles_v8\.css/);
  assert.match(sw, /\.\/src\/services\/sense_example_engine\.js/);
  assert.match(sw, /\.\/src\/services\/grammar_realism_engine\.js/);
  assert.match(sw, /\.\/src\/ui\/v8_lexicon_browser_ui\.js/);
  assert.match(sw, /\/api\/vocab-image/);
  assert.match(sw, /\/data\/dict_v8\//);

  assert.match(gitignore, /\.wrangler\//);
  assert.match(gitignore, /cloudflare\/\.wrangler\//);

  // CSS hygiene: Arial font family, strictly weight <= 700, 0 Segoe UI / system-ui
  assert.equal(/font-weight\s*:\s*(?:800|900)\b/i.test(stylesV8), false, 'styles_v8.css must NOT use font-weight 800 or 900');
  assert.equal(/\b(?:Segoe\s+UI|system-ui)\b/i.test(stylesV8), false, 'styles_v8.css must NOT use Segoe UI or system-ui');
  assert.match(stylesV8, /font-family:\s*Arial/i, 'styles_v8.css must enforce Arial typography');
});
