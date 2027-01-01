#!/usr/bin/env node
/**
 * HanCidian v8.0.0 — 100% Full-Catalog Auditor (ALL ~78,333 Unique Words, ZERO Sampling)
 *
 * Loads ALL 32 base shards (data/dict/shards/00..1f.json) + base dictionary indexes +
 * ALL 5 data/dict_v8/*.json datasets directly via Node `fs`, hydrates dict_engine +
 * sense_example_engine + grammar_realism_engine, and audits EVERY SINGLE WORD:
 *   1. total_words_audited (>= 78,000)
 *   2. total_senses_audited
 *   3. senses_with_lt_10_examples (MUST BE 0)
 *   4. examples_with_empty_cn_or_py_or_vi (MUST BE 0)
 *   5. words_with_cross_sense_duplicate_examples (MUST BE 0)
 *   6. idioms_audited (5,808, ALL >= 10 ex/sense, 0 failures)
 *   7. colloquial_2027_audited (2,034, ALL >= 10 ex/sense, 0 failures)
 *   8. polysemy_3plus_words (>= 26,000)
 *   9. grammar_distinct_profiles & grammar_zero_errors (0 errors)
 *
 * Writes full audit report to `tmp/v8_full_78k_audit.json` and exits 0 ONLY if ALL
 * failure counters are 0 and all target thresholds pass.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  _hydrateDictionaryData,
  _hydrateV8LexiconData,
  _resetDictionaryForTests,
  expandPosDefsWithPolysemy,
  getColloquial2027Catalog,
  getIdiomsCatalog,
  getV8LexiconStats,
  lookupWordFull,
  searchDictionary,
  toTraditional,
} from '../src/services/dict_engine.js';
import {
  MIN_EXAMPLES_PER_SENSE,
  ensureTenExamplesPerSense,
  getAllSenseExamplesFlat,
  isCorpusExIndexLoaded,
} from '../src/services/sense_example_engine.js';
import {
  buildRealisticGrammarGuide,
  isGrammarCuratedLoaded,
} from '../src/services/grammar_realism_engine.js';
import {
  buildWordPracticePack,
  buildWordPracticePackV3,
} from '../src/services/word_studio_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');
const DICT_V8_DIR = path.join(ROOT_DIR, 'data', 'dict_v8');
const SHARDS_DIR = path.join(DICT_DIR, 'shards');
const REPORT_PATH = path.join(ROOT_DIR, 'tmp', 'v8_full_78k_audit.json');

const NORM_CN_STRIP_RE = /[\s，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,.!?;:'"]/g;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function normalizeCnKey(cn) {
  return String(cn || '').replace(NORM_CN_STRIP_RE, '').trim();
}

async function main() {
  const tStart = performance.now();

  // 1. Load all base dictionary files + all 32 shards
  const meta = readJson(path.join(DICT_DIR, 'meta.json'));
  const searchIndex = readJson(path.join(DICT_DIR, 'search_index.json'));
  const searchIndexExt = readJson(path.join(DICT_DIR, 'search_index_ext.json'));
  const curatedRich = readJson(path.join(DICT_DIR, 'curated_rich.json'));
  const radicals = readJson(path.join(DICT_DIR, 'radicals.json'));
  const s2tMap = readJson(path.join(DICT_DIR, 's2t_map.json'));
  const hsk3Levels = readJson(path.join(DICT_DIR, 'hsk3_levels.json'));
  const synAntMap = readJson(path.join(DICT_DIR, 'syn_ant.json'));

  const shardsMap = {};
  const shardEntries = new Map();
  for (let i = 0; i < 32; i += 1) {
    const hex = i.toString(16).padStart(2, '0');
    const shardObj = readJson(path.join(SHARDS_DIR, `${hex}.json`));
    shardsMap[hex] = shardObj;
    for (const [k, v] of Object.entries(shardObj)) {
      if (!shardEntries.has(k)) shardEntries.set(k, v);
    }
  }

  // 2. Load all 5 data/dict_v8/*.json datasets
  const polysemyDeep = readJson(path.join(DICT_V8_DIR, 'polysemy_deep.json'));
  const idiomsDict = readJson(path.join(DICT_V8_DIR, 'idioms_dict.json'));
  const colloquial2027 = readJson(path.join(DICT_V8_DIR, 'colloquial_2027.json'));
  const grammarCurated = readJson(path.join(DICT_V8_DIR, 'grammar_curated.json'));
  const corpusExIndex = readJson(path.join(DICT_V8_DIR, 'corpus_ex_index.json'));
  const heritageSuppPath = path.join(DICT_V8_DIR, 'heritage_supplement_300.json');
  const heritageSupplement = fs.existsSync(heritageSuppPath) ? readJson(heritageSuppPath) : null;

  // 3. Hydrate dict_engine + sense_example_engine + grammar_realism_engine
  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta,
    searchIndex,
    searchIndexExt,
    curatedRich,
    radicals,
    shards: shardsMap,
    s2tMap,
    hsk3Levels,
    synAntMap,
  });
  const v8HydrateRes = _hydrateV8LexiconData({
    polysemyDeep,
    idiomsDict,
    colloquial2027,
    grammarCurated,
    corpusExIndex,
    heritageSupplement,
  });

  const polyEntries = polysemyDeep.entries || {};
  const idiomEntries = idiomsDict.entries || {};
  const colloqCuratedEntries = colloquial2027.curated || {};
  const colloqMinedEntries = colloquial2027.mined_colloquial || {};
  const heritageEntries = heritageSupplement?.entries || {};

  // 4. Build union of 100% unique words across ALL datasets (ZERO sampling!)
  const allWordKeys = new Set();
  for (const k of shardEntries.keys()) allWordKeys.add(k);
  for (const k of Object.keys(curatedRich)) allWordKeys.add(k);
  for (const k of Object.keys(idiomEntries)) allWordKeys.add(k);
  for (const k of Object.keys(colloqCuratedEntries)) allWordKeys.add(k);
  for (const k of Object.keys(colloqMinedEntries)) allWordKeys.add(k);
  for (const k of Object.keys(polyEntries)) allWordKeys.add(k);
  for (const k of Object.keys(heritageEntries)) allWordKeys.add(k);

  const loadMs = performance.now() - tStart;
  const tAuditStart = performance.now();

  let totalWordsAudited = 0;
  let totalSensesAudited = 0;
  let totalExamplesAudited = 0;
  let sensesWithLt10Examples = 0;
  let examplesWithEmptyCnOrPyOrVi = 0;
  let wordsWithCrossSenseDuplicateExamples = 0;
  let idiomsAudited = 0;
  let idiomsFailures = 0;
  let colloquial2027Audited = 0;
  let colloquial2027Failures = 0;
  let polysemy3PlusWords = 0;
  let grammarErrors = 0;
  let curatedGrammarHits = 0;

  const grammarProfileCounts = new Map();
  const sampleFailures = [];
  const pushFailure = (kind, w, detail) => {
    if (sampleFailures.length < 30) {
      sampleFailures.push({ kind, w, detail });
    }
  };

  for (const w of allWordKeys) {
    const shardEntry = shardEntries.get(w) || null;
    const curatedEntry = curatedRich[w] || null;
    const idiomEntry = idiomEntries[w] || null;
    const colloqCuratedEntry = colloqCuratedEntries[w] || null;
    const colloqMinedEntry = colloqMinedEntries[w] || null;
    const colloqEntry = colloqCuratedEntry || colloqMinedEntry || null;
    const polyEntry = polyEntries[w] || null;

    const pySet = new Set();
    const primaryPy =
      curatedEntry?.py ||
      colloqCuratedEntry?.py ||
      idiomEntry?.py ||
      shardEntry?.py ||
      colloqMinedEntry?.py ||
      (Array.isArray(polyEntry?.pys) ? polyEntry.pys[0] : '') ||
      '';
    if (primaryPy) pySet.add(primaryPy);
    for (const list of [curatedEntry?.pys, polyEntry?.pys, shardEntry?.pys]) {
      if (Array.isArray(list)) {
        for (let i = 0; i < list.length; i += 1) {
          if (list[i]) pySet.add(String(list[i]));
        }
      }
    }
    if (Array.isArray(polyEntry?.senses)) {
      for (let i = 0; i < polyEntry.senses.length; i += 1) {
        if (polyEntry.senses[i]?.py) pySet.add(String(polyEntry.senses[i].py));
      }
    }

    const wordObj = {
      w,
      tr: toTraditional(
        w,
        curatedEntry?.tr || colloqCuratedEntry?.tr || idiomEntry?.tr || shardEntry?.tr || colloqMinedEntry?.tr || '',
      ),
      py: primaryPy,
      pys: Array.from(pySet),
      hv:
        curatedEntry?.hv ||
        colloqCuratedEntry?.hv ||
        idiomEntry?.hv ||
        shardEntry?.hv ||
        colloqMinedEntry?.hv ||
        '',
      rad: curatedEntry?.rad || shardEntry?.rad || '',
      hsk: curatedEntry?.hsk || shardEntry?.hsk || '',
      vi:
        curatedEntry?.vi ||
        colloqCuratedEntry?.vi ||
        idiomEntry?.vi ||
        shardEntry?.vi ||
        colloqMinedEntry?.vi ||
        (Array.isArray(polyEntry?.senses) ? polyEntry.senses[0]?.vi : '') ||
        '',
      mw: curatedEntry?.mw || shardEntry?.mw || [],
      syn: curatedEntry?.syn || shardEntry?.syn || [],
      cmp: curatedEntry?.cmp || shardEntry?.cmp || [],
      diff: curatedEntry?.diff || shardEntry?.diff || [],
      cultural_note: curatedEntry?.cultural_note || '',
      is_idiom: Boolean(idiomEntry),
      is_colloquial: Boolean(colloqEntry),
      year_tag: colloqEntry ? String(colloqEntry.year_tag || '2027') : '',
      register: colloqEntry ? String(colloqEntry.register || '') : '',
    };

    if (idiomEntry) {
      wordObj.literal_vi = String(idiomEntry.literal_vi || '');
      wordObj.fig_vi = String(idiomEntry.fig_vi || '');
      wordObj.tone = String(idiomEntry.tone || 'neutral');
      wordObj.origin_hint = String(idiomEntry.origin_hint || '');
      wordObj.cat = String(idiomEntry.cat || '');
    }
    if (colloqEntry) {
      if (colloqEntry.formal_equiv) wordObj.formal_equiv = String(colloqEntry.formal_equiv);
      if (colloqEntry.usage_tip_vi) wordObj.usage_tip_vi = String(colloqEntry.usage_tip_vi);
      if (colloqEntry.cat) wordObj.cat = String(colloqEntry.cat);
    }

    let basePosDefs = [];
    if (Array.isArray(curatedEntry?.pos_defs) && curatedEntry.pos_defs.length > 0) {
      basePosDefs = curatedEntry.pos_defs;
    } else if (Array.isArray(colloqCuratedEntry?.pos_defs) && colloqCuratedEntry.pos_defs.length > 0) {
      basePosDefs = colloqCuratedEntry.pos_defs;
    } else if (Array.isArray(idiomEntry?.pos_defs) && idiomEntry.pos_defs.length > 0) {
      basePosDefs = idiomEntry.pos_defs;
    } else if (Array.isArray(shardEntry?.pos_defs) && shardEntry.pos_defs.length > 0) {
      basePosDefs = shardEntry.pos_defs;
    } else if (colloqMinedEntry?.vi) {
      basePosDefs = [
        {
          pos: colloqMinedEntry.register || 'Khẩu ngữ 2027',
          items: [{ vi: colloqMinedEntry.vi, cn_gloss: '', examples: [] }],
        },
      ];
    }

    const fallbackPos = idiomEntry
      ? 'Thành ngữ (成语)'
      : colloqEntry
        ? (colloqEntry.register || 'Khẩu ngữ 2027')
        : (polyEntry?.pos || '');

    const expandedPosDefs = expandPosDefsWithPolysemy(basePosDefs, polyEntry, fallbackPos);
    const enrichedPosDefs = ensureTenExamplesPerSense(wordObj, expandedPosDefs);

    let wordSenseCount = 0;
    let wordHasDup = false;
    let wordFailedEx = false;
    const seenCnAcrossSenses = new Set();

    for (let gi = 0; gi < enrichedPosDefs.length; gi += 1) {
      const group = enrichedPosDefs[gi];
      const items = Array.isArray(group?.items) ? group.items : [];
      for (let ii = 0; ii < items.length; ii += 1) {
        wordSenseCount += 1;
        totalSensesAudited += 1;
        const exs = Array.isArray(items[ii]?.examples) ? items[ii].examples : [];
        if (exs.length < MIN_EXAMPLES_PER_SENSE) {
          sensesWithLt10Examples += 1;
          wordFailedEx = true;
          pushFailure('lt_10_examples', w, `sense ${wordSenseCount} had ${exs.length} examples`);
        }
        for (let ei = 0; ei < exs.length; ei += 1) {
          totalExamplesAudited += 1;
          const ex = exs[ei];
          const cn = String(ex?.cn || '').trim();
          const py = String(ex?.py || '').trim();
          const vi = String(ex?.vi || '').trim();
          if (!cn || !py || !vi) {
            examplesWithEmptyCnOrPyOrVi += 1;
            wordFailedEx = true;
            pushFailure('empty_ex_field', w, `sense ${wordSenseCount} ex ${ei} empty cn/py/vi`);
          }
          const cnKey = normalizeCnKey(cn);
          if (cnKey && seenCnAcrossSenses.has(cnKey)) {
            wordHasDup = true;
          } else if (cnKey) {
            seenCnAcrossSenses.add(cnKey);
          }
        }
      }
    }

    if (wordHasDup) {
      wordsWithCrossSenseDuplicateExamples += 1;
      wordFailedEx = true;
      pushFailure('cross_sense_dup', w, `duplicate example across ${wordSenseCount} senses`);
    }

    if (wordSenseCount >= 3) {
      polysemy3PlusWords += 1;
    }

    // Build grammar guide & verify bespoke realism invariants
    const flatExamples = getAllSenseExamplesFlat(enrichedPosDefs);
    let gErr = false;
    try {
      const guide = buildRealisticGrammarGuide(wordObj, enrichedPosDefs, flatExamples);
      const profileKey = String(guide?.grammar_profile_key || '').trim();
      if (!profileKey) gErr = true;
      else grammarProfileCounts.set(profileKey, (grammarProfileCounts.get(profileKey) || 0) + 1);

      if (guide?.is_curated_grammar) curatedGrammarHits += 1;

      if (
        !guide ||
        !String(guide.core_meaning_vi || '').trim() ||
        !Array.isArray(guide.patterns) || guide.patterns.length < 1 ||
        !Array.isArray(guide.usage_notes) || guide.usage_notes.length < 1 ||
        !String(guide.radical_mnemonic || '').trim() ||
        !String(guide.polyphone_note || '').trim()
      ) {
        gErr = true;
      }
    } catch (err) {
      gErr = true;
      pushFailure('grammar_exception', w, String(err?.message || err));
    }

    if (gErr) {
      grammarErrors += 1;
      pushFailure('grammar_invalid', w, 'missing required grammar fields');
    }

    if (idiomEntry) {
      idiomsAudited += 1;
      if (wordFailedEx || gErr) idiomsFailures += 1;
    }
    if (colloqEntry) {
      colloquial2027Audited += 1;
      if (wordFailedEx || gErr) colloquial2027Failures += 1;
    }

    totalWordsAudited += 1;
  }

  const auditMs = performance.now() - tAuditStart;

  // 5. Integration spot-checks on dict_engine + word_studio_engine live APIs
  const v8Stats = getV8LexiconStats();
  const idiomCat = getIdiomsCatalog({ page: 1, pageSize: 10 });
  const colloqCat = getColloquial2027Catalog({ page: 1, pageSize: 10 });
  const daFull = await lookupWordFull('打');
  const idiomFull = await lookupWordFull('画蛇添足');
  const colloqFull = await lookupWordFull('996');
  const colloqSearch = searchDictionary('996', 'auto', 5);
  const idiomSearch = searchDictionary('画蛇添足', 'auto', 5);
  const studioPack = buildWordPracticePack(daFull);
  const studioPackV3 = buildWordPracticePackV3(daFull, { seed: 0, includeVisualCard: false, includeRelatedChain: false });

  const integrationChecks = {
    corpus_ex_loaded: isCorpusExIndexLoaded(),
    grammar_curated_loaded: isGrammarCuratedLoaded(),
    v8_hydrate_ok: v8HydrateRes.ok,
    v8_stats: v8Stats,
    idioms_catalog_total: idiomCat.total,
    colloquial_catalog_total: colloqCat.total,
    lookup_da_senses: daFull.pos_defs.reduce((acc, g) => acc + g.items.length, 0),
    lookup_da_min_ex_per_sense: Math.min(...daFull.pos_defs.flatMap((g) => g.items.map((it) => it.examples.length))),
    lookup_idiom_ok: Boolean(idiomFull?.is_idiom && idiomFull?.idiom_meta && idiomFull.pos_defs[0].items[0].examples.length >= 10),
    lookup_colloquial_996_ok: Boolean(colloqFull?.is_colloquial && colloqFull?.year_tag === '2027' && colloqFull.pos_defs[0].items[0].examples.length >= 10),
    search_996_top_hit: colloqSearch[0]?.w === '996',
    search_idiom_top_hit: idiomSearch[0]?.w === '画蛇添足',
    studio_pack_examples_count: studioPack.examples.length,
    studio_pack_all_sense_examples: studioPack.all_sense_examples.length,
    studio_pack_curated_grammar: Boolean(studioPack.grammar_guide?.is_curated_grammar),
    studio_pack_v3_examples_count: studioPackV3.examples.length,
    studio_pack_v3_all_sense_examples: studioPackV3.all_sense_examples.length,
    studio_pack_v3_usage_notes_count: studioPackV3.usage_notes?.length || 0,
    studio_pack_v3_common_mistakes_count: studioPackV3.common_mistakes?.length || 0,
  };

  const grammarProfileBreakdown = Object.fromEntries(
    Array.from(grammarProfileCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40),
  );

  const report = {
    version: '8.0.0',
    audited_at: new Date().toISOString(),
    timing_ms: {
      load_and_hydrate_ms: Number(loadMs.toFixed(1)),
      full_audit_ms: Number(auditMs.toFixed(1)),
      avg_ms_per_word: Number((auditMs / Math.max(1, totalWordsAudited)).toFixed(4)),
    },
    metrics: {
      total_words_audited: totalWordsAudited,
      total_senses_audited: totalSensesAudited,
      total_examples_audited: totalExamplesAudited,
      senses_with_lt_10_examples: sensesWithLt10Examples,
      examples_with_empty_cn_or_py_or_vi: examplesWithEmptyCnOrPyOrVi,
      words_with_cross_sense_duplicate_examples: wordsWithCrossSenseDuplicateExamples,
      idioms_audited: idiomsAudited,
      idioms_failures: idiomsFailures,
      colloquial_2027_audited: colloquial2027Audited,
      colloquial_2027_failures: colloquial2027Failures,
      polysemy_3plus_words: polysemy3PlusWords,
      grammar_distinct_profiles: grammarProfileCounts.size,
      grammar_curated_hits: curatedGrammarHits,
      grammar_errors: grammarErrors,
      grammar_zero_errors: grammarErrors === 0,
    },
    grammar_top_profiles: grammarProfileBreakdown,
    integration_checks: integrationChecks,
    sample_failures: sampleFailures,
  };

  const allIntegrationPass =
    integrationChecks.corpus_ex_loaded &&
    integrationChecks.grammar_curated_loaded &&
    integrationChecks.v8_hydrate_ok &&
    integrationChecks.idioms_catalog_total === 5808 &&
    integrationChecks.colloquial_catalog_total === 2034 &&
    integrationChecks.lookup_da_senses >= 12 &&
    integrationChecks.lookup_da_min_ex_per_sense >= 10 &&
    integrationChecks.lookup_idiom_ok &&
    integrationChecks.lookup_colloquial_996_ok &&
    integrationChecks.search_996_top_hit &&
    integrationChecks.search_idiom_top_hit &&
    integrationChecks.studio_pack_examples_count >= 10 &&
    integrationChecks.studio_pack_v3_examples_count >= 10;

  const passed =
    totalWordsAudited >= 78000 &&
    sensesWithLt10Examples === 0 &&
    examplesWithEmptyCnOrPyOrVi === 0 &&
    wordsWithCrossSenseDuplicateExamples === 0 &&
    idiomsAudited === 5808 &&
    idiomsFailures === 0 &&
    colloquial2027Audited === 2034 &&
    colloquial2027Failures === 0 &&
    polysemy3PlusWords >= 26000 &&
    grammarErrors === 0 &&
    grammarProfileCounts.size >= 300 &&
    allIntegrationPass;

  report.passed = passed;

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log(JSON.stringify({
    passed,
    report_path: REPORT_PATH,
    timing_ms: report.timing_ms,
    metrics: report.metrics,
    integration_checks: report.integration_checks,
    sample_failures_count: sampleFailures.length,
  }, null, 2));

  if (!passed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('AUDIT FATAL ERROR:', err);
  process.exit(1);
});
