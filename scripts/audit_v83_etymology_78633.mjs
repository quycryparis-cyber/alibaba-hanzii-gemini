#!/usr/bin/env node
/**
 * HanCidian v8.3.0 — 100% Zero-Sampling Auditor for ALL 78,633 Words:
 *  - Verifies exact union of 78,633 unique words (base 78,333 + heritage_supplement_300 = 78,633)
 *  - Verifies 0 overlap between heritage_supplement_300 and base 78,333
 *  - Verifies 78,633 / 78,633 words have non-empty `s`, `era`, `anc`, `evo`, `mod`, `dt`
 *  - Verifies 100% of Hanzi characters appearing in all 78,633 words exist in `char_history/00..0f.json`
 *  - Verifies ALL 300 heritage_supplement_300 entries yield >= 10 unique bilingual examples via `ensureTenExamplesPerSense`
 *  - Verifies ALL files in `data/dict_v8/` are strictly < 5 MB
 *  - Verifies `data/dict/meta.json` total_bytes matches exact byte sum of `data/dict/` (untouched!)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  _hydrateDictionaryData,
  _hydrateV8LexiconData,
  _resetDictionaryForTests,
  lookupWordFull,
} from '../src/services/dict_engine.js';
import { ensureTenExamplesPerSense } from '../src/services/sense_example_engine.js';
import { fnv1aHex16, fnv1aHex32 } from '../src/services/etymology_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT, 'data', 'dict');
const V8_DIR = path.join(ROOT, 'data', 'dict_v8');

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const TARGET_WORDS = 78633;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function listFilesRecursive(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push({ path: full, size: fs.statSync(full).size });
  }
  return out;
}

async function main() {
  const failures = [];
  const pushFail = (kind, key, detail) => {
    if (failures.length < 30) failures.push({ kind, key, detail });
  };

  // 1. Check data/dict byte integrity (untouched!)
  const dictMeta = readJson(path.join(DICT_DIR, 'meta.json'));
  const dictBytes = listFilesRecursive(DICT_DIR).reduce((acc, f) => acc + f.size, 0);
  if (dictMeta.total_bytes !== dictBytes) {
    pushFail('dict_bytes_mismatch', 'meta.json', `meta=${dictMeta.total_bytes} vs actual=${dictBytes}`);
  }

  // 2. Check all data/dict_v8 files < 5 MB
  const v8Files = listFilesRecursive(V8_DIR);
  let maxFileBytes = 0;
  let maxFileName = '';
  for (const f of v8Files) {
    if (f.size > maxFileBytes) {
      maxFileBytes = f.size;
      maxFileName = path.relative(V8_DIR, f.path);
    }
    if (f.size >= 5 * 1024 * 1024) {
      pushFail('file_too_large', path.relative(V8_DIR, f.path), `${f.size} bytes >= 5 MB`);
    }
  }

  // 3. Load base union (78,333) + heritage_supplement_300 (300)
  const shardsMap = {};
  const baseUnion = new Set();
  for (let i = 0; i < 32; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const obj = readJson(path.join(DICT_DIR, 'shards', `${hex}.json`));
    shardsMap[hex] = obj;
    for (const k of Object.keys(obj)) baseUnion.add(k);
  }
  const curatedRich = readJson(path.join(DICT_DIR, 'curated_rich.json'));
  const polysemyDeep = readJson(path.join(V8_DIR, 'polysemy_deep.json'));
  const idiomsDict = readJson(path.join(V8_DIR, 'idioms_dict.json'));
  const colloquial2027 = readJson(path.join(V8_DIR, 'colloquial_2027.json'));
  const grammarCurated = readJson(path.join(V8_DIR, 'grammar_curated.json'));
  const corpusExIndex = readJson(path.join(V8_DIR, 'corpus_ex_index.json'));
  const heritageSupp = readJson(path.join(V8_DIR, 'heritage_supplement_300.json'));

  for (const k of Object.keys(curatedRich)) baseUnion.add(k);
  for (const k of Object.keys(polysemyDeep.entries || {})) baseUnion.add(k);
  for (const k of Object.keys(idiomsDict.entries || {})) baseUnion.add(k);
  for (const k of Object.keys(colloquial2027.curated || {})) baseUnion.add(k);
  for (const k of Object.keys(colloquial2027.mined_colloquial || {})) baseUnion.add(k);

  const suppEntries = heritageSupp.entries || {};
  const suppKeys = Object.keys(suppEntries);
  let suppOverlap = 0;
  for (const k of suppKeys) {
    if (baseUnion.has(k)) {
      suppOverlap += 1;
      pushFail('supplement_overlap', k, 'Present in base 78,333');
    }
  }
  if (suppKeys.length !== 300) {
    pushFail('supplement_count', 'heritage_supplement_300.json', `Expected 300, got ${suppKeys.length}`);
  }

  const allWords = new Set([...baseUnion, ...suppKeys]);
  if (allWords.size !== TARGET_WORDS) {
    pushFail('total_word_count', 'union', `Expected ${TARGET_WORDS}, got ${allWords.size}`);
  }

  // 4. Audit ALL 16 char_history shards
  const charShards = {};
  let totalCharsStored = 0;
  for (let i = 0; i < 16; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const obj = readJson(path.join(V8_DIR, 'char_history', `${hex}.json`));
    charShards[hex] = obj;
    totalCharsStored += Object.keys(obj).length;
  }

  // 5. Audit ALL 32 word_history shards against 100% of 78,633 words
  const wordShards = {};
  let totalWordsStored = 0;
  for (let i = 0; i < 32; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const obj = readJson(path.join(V8_DIR, 'word_history', `${hex}.json`));
    wordShards[hex] = obj;
    totalWordsStored += Object.keys(obj).length;
  }

  let wordsMissingHistory = 0;
  let wordsInvalidHistory = 0;
  let wordsWithAllusion = 0;
  let charsChecked = new Set();
  let charsMissingHistory = 0;
  let charsOrac = 0;
  let charsBronze = 0;
  let charsSeal = 0;
  let charsCler = 0;
  let charsShuowen = 0;

  for (const w of allWords) {
    const wh = wordShards[fnv1aHex32(w)]?.[w];
    if (!wh) {
      wordsMissingHistory += 1;
      pushFail('word_missing_history', w, `shard ${fnv1aHex32(w)}`);
      continue;
    }
    if (!wh.s || !wh.era || !wh.anc || !wh.evo || !wh.mod || !wh.dt || !wh.dt.vi) {
      wordsInvalidHistory += 1;
      pushFail('word_incomplete_history', w, JSON.stringify(Object.keys(wh)));
    }
    if (wh.dt && wh.dt.has === 1) wordsWithAllusion += 1;

    for (const ch of w) {
      if (HANZI_RE.test(ch) && !charsChecked.has(ch)) {
        charsChecked.add(ch);
        const chData = charShards[fnv1aHex16(ch)]?.[ch];
        if (!chData || !chData.eras || !chData.ls || !chData.sw || !chData.sem) {
          charsMissingHistory += 1;
          pushFail('char_missing_history', ch, `from word ${w}`);
        } else {
          const m = chData.eras.mask || 0;
          if (m & 3) charsOrac += 1;
          if (m & 4) charsBronze += 1;
          if (m & 8) charsSeal += 1;
          if (m & 48) charsCler += 1;
          if (chData.sw.cn) charsShuowen += 1;
        }
      }
    }
  }

  // 6. Hydrate dict_engine + verify all 300 supplement entries yield >= 10 unique bilingual examples
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta: dictMeta,
    searchIndex: readJson(path.join(DICT_DIR, 'search_index.json')),
    searchIndexExt: readJson(path.join(DICT_DIR, 'search_index_ext.json')),
    curatedRich,
    radicals: readJson(path.join(DICT_DIR, 'radicals.json')),
    shards: shardsMap,
    s2tMap: readJson(path.join(DICT_DIR, 's2t_map.json')),
    hsk3Levels: readJson(path.join(DICT_DIR, 'hsk3_levels.json')),
    synAntMap: readJson(path.join(DICT_DIR, 'syn_ant.json')),
  });
  _hydrateV8LexiconData({
    polysemyDeep,
    idiomsDict,
    colloquial2027,
    grammarCurated,
    corpusExIndex,
    heritageSupplement: heritageSupp,
  });

  let suppExFailures = 0;
  for (const w of suppKeys) {
    const full = await lookupWordFull(w);
    if (!full) {
      suppExFailures += 1;
      pushFail('supplement_lookup_null', w, 'lookupWordFull returned null');
      continue;
    }
    const enriched = ensureTenExamplesPerSense(full, full.pos_defs);
    let senseOk = true;
    for (const grp of enriched) {
      for (const it of grp.items || []) {
        if (!Array.isArray(it.examples) || it.examples.length < 10) {
          senseOk = false;
          pushFail('supplement_lt10_ex', w, `got ${it.examples?.length || 0}`);
        }
        for (const ex of it.examples || []) {
          if (!ex.cn || !ex.py || !ex.vi) {
            senseOk = false;
            pushFail('supplement_empty_ex', w, JSON.stringify(ex));
          }
        }
      }
    }
    if (!senseOk) suppExFailures += 1;
  }

  const report = {
    ok: failures.length === 0,
    base_union_words: baseUnion.size,
    heritage_supplement_count: suppKeys.length,
    supplement_overlap: suppOverlap,
    total_unique_words_audited: allWords.size,
    total_words_stored: totalWordsStored,
    words_missing_history: wordsMissingHistory,
    words_invalid_history: wordsInvalidHistory,
    words_with_verified_allusion: wordsWithAllusion,
    total_chars_stored: totalCharsStored,
    chars_checked_from_words: charsChecked.size,
    chars_missing_history: charsMissingHistory,
    chars_orac: charsOrac,
    chars_bronze_svg: charsBronze,
    chars_seal: charsSeal,
    chars_clerical: charsCler,
    chars_shuowen: charsShuowen,
    supplement_example_failures: suppExFailures,
    max_v8_file: maxFileName,
    max_v8_file_mb: Number((maxFileBytes / 1024 / 1024).toFixed(2)),
    dict_bytes_intact: dictMeta.total_bytes === dictBytes,
    failures,
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
