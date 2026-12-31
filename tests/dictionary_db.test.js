import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT, 'data', 'dict');
const SHARDS_DIR = path.join(DICT_DIR, 'shards');

/**
 * Exact FNV-1a 32-bit shard hash matching scripts/build_dictionary_db.py
 */
function fnv1aShardHex(hanzi) {
  let h = 0x811c9dc5;
  for (const ch of String(hanzi || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 31).toString(16).padStart(2, '0');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function getDirFilesRecursive(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getDirFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push({ path: full, size: fs.statSync(full).size });
    }
  }
  return results;
}

test('meta.json exists and satisfies >= 40,000 real Chinese-Vietnamese entries', () => {
  const metaPath = path.join(DICT_DIR, 'meta.json');
  assert.ok(fs.existsSync(metaPath), 'data/dict/meta.json must exist');
  const meta = readJson(metaPath);

  assert.equal(meta.version, '3.0.0');
  assert.equal(meta.shard_count, 32);
  assert.ok(meta.total_entries >= 40000, `Expected >= 40000 entries, got ${meta.total_entries}`);
  assert.ok(meta.vi_coverage_entries >= 40000, `Expected >= 40000 VI entries, got ${meta.vi_coverage_entries}`);
  assert.ok(Array.isArray(meta.sources) && meta.sources.length >= 3, 'Expected real open-source sources list');
  assert.ok(typeof meta.generated_at === 'string' && meta.generated_at.endsWith('Z'));
  assert.ok(typeof meta.total_bytes === 'number' && meta.total_bytes > 1_000_000);
});

test('all 32 shards (00.json .. 1f.json) exist, parse cleanly, and match meta.total_entries', () => {
  const meta = readJson(path.join(DICT_DIR, 'meta.json'));
  let sumEntries = 0;

  for (let i = 0; i < 32; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const shardPath = path.join(SHARDS_DIR, `${hex}.json`);
    assert.ok(fs.existsSync(shardPath), `Missing shard ${hex}.json`);
    const shard = readJson(shardPath);
    const keys = Object.keys(shard);
    assert.ok(keys.length >= 500, `Shard ${hex}.json unexpectedly small (${keys.length} entries)`);
    sumEntries += keys.length;
  }

  assert.equal(sumEntries, meta.total_entries, 'Sum of entries across 32 shards must equal meta.total_entries');
});

test('FNV-1a shard lookup finds 肚子, 缝, 学习, 阿里巴巴 and core Alibaba business terms', () => {
  const shardCache = new Map();
  function lookup(word) {
    const hex = fnv1aShardHex(word);
    if (!shardCache.has(hex)) {
      shardCache.set(hex, readJson(path.join(SHARDS_DIR, `${hex}.json`)));
    }
    return shardCache.get(hex)[word];
  }

  for (const w of ['肚子', '缝', '学习', '阿里巴巴', '供应商', '采购', '报价', '样品', '发货', '物流', '清关', '胃', '腹部', '裁缝']) {
    const rec = lookup(w);
    assert.ok(rec, `Word "${w}" must be found via FNV-1a shard ${fnv1aShardHex(w)}.json`);
    assert.equal(rec.w, w);
    assert.ok(rec.py && rec.py.length > 0, `${w} missing pinyin`);
    assert.ok(rec.hv && rec.hv === rec.hv.toUpperCase(), `${w} Hán Việt must be uppercase`);
    assert.ok(rec.vi && rec.vi.length > 0, `${w} missing Vietnamese meaning`);
    assert.ok(Array.isArray(rec.pos_defs) && rec.pos_defs.length >= 1, `${w} missing pos_defs`);
    assert.ok(Array.isArray(rec.cmp) && rec.cmp.length >= 1, `${w} missing cmp compounds`);
  }

  // Screenshot-specific assertions for 肚子 and 缝
  const duzi = lookup('肚子');
  assert.equal(duzi.hv, 'ĐỖ TỬ');
  assert.equal(duzi.rad, '肉');
  assert.ok(duzi.pys.includes('dùzi') && duzi.pys.includes('dǔzi'));
  assert.ok(duzi.mw.some((m) => m.w === '个'));
  assert.ok(Array.isArray(duzi.diff) && duzi.diff.length >= 1);

  const feng = lookup('缝');
  assert.equal(feng.hv, 'PHÙNG');
  assert.equal(feng.rad, '糸');
  assert.ok(feng.pys.includes('fèng') && feng.pys.includes('féng'));
  assert.ok(feng.mw.some((m) => m.w === '道'));
});

test('curated_rich.json contains all 30 Hanzii-grade rich entries with examples, compounds, and metadata', () => {
  const curated = readJson(path.join(DICT_DIR, 'curated_rich.json'));
  const required30 = [
    '肚子', '缝', '胃', '腹部', '裁缝',
    '阿里巴巴', '供应商', '采购', '报价', '样品', '发货', '物流', '清关',
    '学习', '朋友', '时间', '工作', '文化', '方便', '喜欢', '解决', '经验',
    '发展', '经济', '环境', '影响', '重要', '需要', '关系', '习惯',
  ];

  assert.ok(Object.keys(curated).length >= 30);
  for (const w of required30) {
    const entry = curated[w];
    assert.ok(entry, `curated_rich.json missing "${w}"`);
    assert.ok(Array.isArray(entry.pos_defs) && entry.pos_defs.length >= 1);
    const totalExamples = entry.pos_defs.reduce(
      (acc, pd) => acc + pd.items.reduce((s, it) => s + (it.examples?.length || 0), 0),
      0
    );
    assert.ok(totalExamples >= 1, `curated entry "${w}" must include bilingual examples`);
    assert.ok(Array.isArray(entry.cmp) && entry.cmp.length >= 2, `curated entry "${w}" must include compounds`);
  }
});

test('search_index.json has >= 40,000 bilingual tuples with Chinese + Vietnamese coverage and compact size', () => {
  const idxPath = path.join(DICT_DIR, 'search_index.json');
  const stat = fs.statSync(idxPath);
  assert.ok(stat.size <= 8 * 1024 * 1024, `search_index.json must be <= 8 MB, got ${(stat.size / 1e6).toFixed(2)} MB`);

  const idx = readJson(idxPath);
  assert.ok(Array.isArray(idx) && idx.length >= 40000, `Expected >= 40000 index entries, got ${idx.length}`);

  // Verify tuple schema: [hanzi, pinyin, pinyin_plain, han_viet, short_vi, hsk, rank]
  for (const sample of idx.slice(0, 50)) {
    assert.equal(sample.length, 7);
    assert.equal(typeof sample[0], 'string');
    assert.equal(typeof sample[1], 'string');
    assert.equal(typeof sample[2], 'string');
    assert.equal(typeof sample[3], 'string');
    assert.equal(typeof sample[4], 'string');
    assert.equal(typeof sample[5], 'string');
    assert.equal(typeof sample[6], 'number');
  }

  const byHanzi = new Map(idx.map((row) => [row[0], row]));
  assert.ok(byHanzi.has('肚子'), 'search_index must include 肚子');
  assert.ok(byHanzi.has('学习'), 'search_index must include 学习');
  assert.ok(byHanzi.has('阿里巴巴'), 'search_index must include 阿里巴巴');
  assert.ok(byHanzi.has('供应商'), 'search_index must include 供应商');
  assert.match(byHanzi.get('肚子')[4].toLowerCase(), /bụng/);
  assert.match(byHanzi.get('供应商')[4].toLowerCase(), /nhà cung cấp/);
  assert.match(byHanzi.get('学习')[4].toLowerCase(), /học/);
});

test('radicals.json has all 214 Kangxi radicals and rich character radical breakdown', () => {
  const radData = readJson(path.join(DICT_DIR, 'radicals.json'));
  assert.ok(Array.isArray(radData.radicals), 'radicals must be an array');
  assert.equal(radData.radicals.length, 214, 'Must have exactly 214 Kangxi radicals');

  for (const r of radData.radicals) {
    assert.ok(r.r && r.py && r.hv && r.vi && Number.isInteger(r.strokes));
    assert.equal(r.hv, r.hv.toUpperCase());
  }

  assert.ok(Object.keys(radData.chars).length >= 8000, 'Expected >= 8000 character entries in radicals.json');
  assert.equal(radData.chars['肚'].rad, '肉');
  assert.equal(radData.chars['肚'].hv, 'ĐỖ');
  assert.ok(radData.chars['肚'].decomp.length > 0);
  assert.equal(radData.chars['缝'].rad, '糸');
  assert.equal(radData.chars['缝'].hv, 'PHÙNG');
});

test('data/dict total size is < 45 MB (and < 100 MB) and every single file is <= 6 MB', () => {
  const files = getDirFilesRecursive(DICT_DIR);
  assert.ok(files.length >= 36, `Expected >= 36 files (32 shards + 4 meta/index/curated/radicals), got ${files.length}`);

  let totalBytes = 0;
  let maxFile = { path: '', size: 0 };
  for (const f of files) {
    totalBytes += f.size;
    if (f.size > maxFile.size) maxFile = f;
    assert.ok(
      f.size <= 6 * 1024 * 1024,
      `File ${path.basename(f.path)} is ${(f.size / 1e6).toFixed(2)} MB (> 6 MB limit)`
    );
  }

  assert.ok(
    totalBytes < 45_000_000,
    `Total data/dict size ${(totalBytes / 1e6).toFixed(2)} MB exceeds 45 MB budget`
  );
  assert.ok(totalBytes < 100 * 1024 * 1024);

  const meta = readJson(path.join(DICT_DIR, 'meta.json'));
  assert.equal(meta.total_bytes, totalBytes, 'meta.total_bytes must equal exact byte sum of all files in data/dict');
  assert.equal(meta.search_index_ext_entries, 24000);
  assert.equal(meta.search_index_total_entries, 72000);
  assert.ok(meta.s2t_map_bytes > 0 && meta.s2t_map_bytes <= 130_000);
});

test('search_index_ext.json has exact 24,000 4-col tuples and disjoint 72,000 union with search_index.json', () => {
  const extPath = path.join(DICT_DIR, 'search_index_ext.json');
  assert.ok(fs.existsSync(extPath), 'data/dict/search_index_ext.json must exist');
  const stat = fs.statSync(extPath);
  assert.ok(stat.size <= 5_000_000, `search_index_ext.json too large: ${stat.size} B`);

  const primary = readJson(path.join(DICT_DIR, 'search_index.json'));
  const ext = readJson(extPath);
  assert.equal(primary.length, 48000);
  assert.equal(ext.length, 24000);

  for (const sample of ext.slice(0, 50)) {
    assert.equal(sample.length, 4, 'search_index_ext tuples must be 4 columns [w, py, hv, vi]');
    for (let i = 0; i < 4; i += 1) {
      assert.equal(typeof sample[i], 'string');
    }
  }

  const primarySet = new Set(primary.map((r) => r[0]));
  const extSet = new Set(ext.map((r) => r[0]));
  assert.equal(primarySet.size, 48000);
  assert.equal(extSet.size, 24000);

  let overlap = 0;
  for (const w of extSet) {
    if (primarySet.has(w)) overlap += 1;
  }
  assert.equal(overlap, 0, `Expected 0 overlap between search_index and search_index_ext, got ${overlap}`);
  assert.equal(primarySet.size + extSet.size, 72000);
});

test('s2t_map.json has 4 complete S2T/T2S tables (<= 130 KB) and preserves brand & multi-sense accuracy', () => {
  const mapPath = path.join(DICT_DIR, 's2t_map.json');
  assert.ok(fs.existsSync(mapPath), 'data/dict/s2t_map.json must exist');
  const stat = fs.statSync(mapPath);
  assert.ok(stat.size <= 130_000, `s2t_map.json must be <= 130,000 B, got ${stat.size} B`);

  const rawText = fs.readFileSync(mapPath, 'utf8');
  assert.ok(!rawText.includes('阿裡巴巴'), 's2t_map.json must NEVER contain 阿裡巴巴');

  const s2t = JSON.parse(rawText);
  assert.ok(s2t.s2t_chars && typeof s2t.s2t_chars === 'object');
  assert.ok(s2t.s2t_phrases && typeof s2t.s2t_phrases === 'object');
  assert.ok(s2t.t2s_chars && typeof s2t.t2s_chars === 'object');
  assert.ok(s2t.t2s_phrases && typeof s2t.t2s_phrases === 'object');

  assert.equal(s2t.s2t_chars['里'], '里');
  assert.equal(s2t.s2t_chars['面'], '面');
  assert.equal(s2t.s2t_chars['干'], '干');
  assert.equal(s2t.s2t_chars['后'], '後');
  assert.equal(s2t.s2t_chars['发'], '發');
  assert.equal(s2t.s2t_chars['台'], '台');

  assert.ok(Object.keys(s2t.t2s_chars).length >= 3000, `Expected >= 3000 t2s_chars, got ${Object.keys(s2t.t2s_chars).length}`);
  assert.ok(Object.keys(s2t.t2s_phrases).length >= 11);

  const locativeLiCount = Object.entries(s2t.s2t_phrases).filter(
    ([k, v]) => k.includes('里') && v.includes('裡')
  ).length;
  assert.ok(locativeLiCount >= 75, `Expected >= 75 locative 里→裡 phrases, got ${locativeLiCount}`);

  function fmmConvert(text, charMap, phraseMap) {
    let out = '';
    for (let i = 0; i < text.length; ) {
      let matched = false;
      const maxLen = Math.min(8, text.length - i);
      for (let len = maxLen; len >= 2; len -= 1) {
        const sub = text.slice(i, i + len);
        if (Object.prototype.hasOwnProperty.call(phraseMap, sub)) {
          out += phraseMap[sub];
          i += len;
          matched = true;
          break;
        }
      }
      if (!matched) {
        const ch = text[i];
        out += Object.prototype.hasOwnProperty.call(phraseMap, ch)
          ? phraseMap[ch]
          : (charMap[ch] || ch);
        i += 1;
      }
    }
    return out;
  }

  // S2T spot checks
  const s2tExpected = [
    ['阿里巴巴', '阿里巴巴'],
    ['面子', '面子'],
    ['下面', '下面'],
    ['里面', '裡面'],
    ['这里', '這裡'],
    ['那里', '那裡'],
    ['哪里', '哪裡'],
    ['家里', '家裡'],
    ['心里', '心裡'],
    ['公里', '公里'],
    ['十里', '十里'],
    ['里程碑', '里程碑'],
    ['松花江', '松花江'],
    ['台风', '颱風'],
    ['台湾', '台灣'],
    ['台北', '台北'],
    ['头发', '頭髮'],
    ['发货', '發貨'],
    ['面条', '麵條'],
    ['干净', '乾淨'],
    ['干活', '幹活'],
    ['皇后', '皇后'],
    ['以后', '以後'],
    ['复习', '複習'],
    ['钟表', '鐘錶'],
    ['一只', '一隻'],
    ['只有', '只有'],
  ];
  for (const [src, exp] of s2tExpected) {
    assert.equal(fmmConvert(src, s2t.s2t_chars, s2t.s2t_phrases), exp, `S2T failed for ${src}`);
  }

  // T2S spot checks
  const t2sExpected = [
    ['學習', '学习'],
    ['供應商', '供应商'],
    ['縫', '缝'],
    ['採購', '采购'],
    ['頭髮', '头发'],
    ['頭髪', '头发'],
    ['麵條', '面条'],
    ['裡面', '里面'],
    ['裏面', '里面'],
    ['乾淨', '干净'],
    ['幹活', '干活'],
    ['乾隆', '乾隆'],
    ['妳好', '你好'],
    ['颱風', '台风'],
    ['臺灣', '台湾'],
    ['鐘錶', '钟表'],
    ['鬆餅', '松饼'],
  ];
  for (const [src, exp] of t2sExpected) {
    assert.equal(fmmConvert(src, s2t.t2s_chars, s2t.t2s_phrases), exp, `T2S failed for ${src}`);
  }
});
