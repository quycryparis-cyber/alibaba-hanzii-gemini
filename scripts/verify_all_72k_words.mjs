#!/usr/bin/env node
/**
 * AlibabaHanziiGemini v3.0.0 — Full 72,000/72,000 Word Procedural Exercise Audit
 * Scans ALL 32 shards (00.json .. 1f.json) sequentially with zero skips:
 *  - Validates buildWordPracticePackV3(entry, { seed: 0 }) + validatePracticePackV3()
 *  - Verifies exact 10 examples, 10 MC quizzes (4 unique opts, valid answer),
 *    10 translation drills, 4 word-order puzzles (4..7 tokens, intact w, shuffled != answer),
 *    all 5 extra_drills families, and valid Traditional `tr`
 *  - Stratified 320 samples (10/shard): checks includeVisualCard + includeRelatedChain +
 *    leak-proof blind_clue_svg (never leaks w / tr / py, no XSS)
 *  - Stratified 1,600 samples (50/shard): checks generateRandomExerciseVariant(entry, 777)
 *    vs seed=0 achieves >= 80% 0-AI variation rate
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
} from '../src/services/dict_engine.js';
import {
  buildWordPracticePackV3,
  generateRandomExerciseVariant,
} from '../src/services/procedural_exercise_engine.js';
import {
  V3_EXTRA_DRILL_TYPES,
  validatePracticePackV3,
} from '../src/core/v3_contracts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');
const SHARDS_DIR = path.join(DICT_DIR, 'shards');

const UNSAFE_SVG_RE = /<\s*script\b|javascript:|on\w+\s*=/i;
const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const TONE_VOWEL_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function extractSvgTextNodes(svg) {
  const texts = [];
  const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let m;
  while ((m = re.exec(svg)) !== null) {
    texts.push(m[1]);
  }
  return texts.join(' ');
}

function checkBlindSvgLeakFree(svg, pack) {
  if (typeof svg !== 'string' || !svg.trim().startsWith('<svg') || !svg.trim().endsWith('</svg>')) {
    return 'blind_clue_svg is not valid SVG markup';
  }
  if (UNSAFE_SVG_RE.test(svg)) {
    return 'blind_clue_svg contains unsafe script/event markup';
  }
  const w = String(pack.w || '').trim();
  const tr = String(pack.tr || '').trim();
  const py = String(pack.py || '').trim();

  if (w && HANZI_RE.test(w) && svg.includes(w)) {
    return `blind_clue_svg leaks headword w="${w}"`;
  }
  if (tr && HANZI_RE.test(tr) && svg.includes(tr)) {
    return `blind_clue_svg leaks traditional tr="${tr}"`;
  }

  const textBody = extractSvgTextNodes(svg);
  const textLower = textBody.toLowerCase();
  if (py && (py.length >= 2 || TONE_VOWEL_RE.test(py))) {
    const pyLower = py.toLowerCase();
    // Avoid false positives when a very short unaccented 2-letter pinyin happens to match a Vietnamese substring;
    // check exact token boundary for unaccented 2-letter py, direct substring for toned or >=3-char py.
    if (TONE_VOWEL_RE.test(py) || pyLower.length >= 3) {
      if (textLower.includes(pyLower)) {
        return `blind_clue_svg <text> leaks pinyin py="${py}"`;
      }
    } else {
      const escaped = pyLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tokenRe = new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'iu');
      if (tokenRe.test(textBody)) {
        return `blind_clue_svg <text> leaks pinyin py="${py}"`;
      }
    }
  }
  return null;
}

function validateStrictWordPack(pack) {
  const baseCheck = validatePracticePackV3(pack);
  if (!baseCheck.ok) {
    return baseCheck.errors.join('; ');
  }

  const w = pack.w;
  if (typeof pack.tr !== 'string' || pack.tr.trim().length === 0) {
    return 'Missing or empty Traditional `tr`';
  }
  if (pack.examples.length !== 10) {
    return `Expected exactly 10 examples, got ${pack.examples.length}`;
  }
  if (pack.mc_quizzes.length !== 10) {
    return `Expected exactly 10 mc_quizzes, got ${pack.mc_quizzes.length}`;
  }
  for (let i = 0; i < pack.mc_quizzes.length; i += 1) {
    const q = pack.mc_quizzes[i];
    if (!Array.isArray(q.options) || q.options.length !== 4 || new Set(q.options).size !== 4) {
      return `mc_quizzes[${i}] does not have 4 unique options`;
    }
    if (!q.options.includes(q.answer)) {
      return `mc_quizzes[${i}] answer not present in options`;
    }
  }

  if (pack.translation_drills.length !== 10) {
    return `Expected exactly 10 translation_drills, got ${pack.translation_drills.length}`;
  }

  if (pack.word_order_puzzles.length !== 4) {
    return `Expected exactly 4 word_order_puzzles, got ${pack.word_order_puzzles.length}`;
  }
  for (let i = 0; i < pack.word_order_puzzles.length; i += 1) {
    const p = pack.word_order_puzzles[i];
    if (p.tokens_answer.length < 4 || p.tokens_answer.length > 7) {
      return `word_order_puzzles[${i}] token count ${p.tokens_answer.length} outside [4..7]`;
    }
    if (!p.tokens_answer.includes(w)) {
      return `word_order_puzzles[${i}] tokens_answer does not keep "${w}" intact`;
    }
    if (p.tokens_shuffled.join('') === p.tokens_answer.join('')) {
      return `word_order_puzzles[${i}] tokens_shuffled equals tokens_answer`;
    }
  }

  const foundExtraTypes = new Set((pack.extra_drills || []).map((d) => d?.type));
  for (const reqType of V3_EXTRA_DRILL_TYPES) {
    if (!foundExtraTypes.has(reqType)) {
      return `extra_drills missing required type "${reqType}"`;
    }
  }

  return null;
}

function measurePackDifference(packA, packB) {
  let compared = 0;
  let different = 0;

  // 10 examples
  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    if (packA.examples[i]?.cn !== packB.examples[i]?.cn) different += 1;
  }

  // 10 MC quizzes (question/sentence/options signature)
  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    const qa = packA.mc_quizzes[i];
    const qb = packB.mc_quizzes[i];
    const sigA = `${qa?.question_vi}|${qa?.sentence_cn}|${(qa?.options || []).join('||')}`;
    const sigB = `${qb?.question_vi}|${qb?.sentence_cn}|${(qb?.options || []).join('||')}`;
    if (sigA !== sigB) different += 1;
  }

  // 10 translation drills
  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    const ta = packA.translation_drills[i];
    const tb = packB.translation_drills[i];
    if (ta?.reference_cn !== tb?.reference_cn || ta?.vietnamese_prompt !== tb?.vietnamese_prompt) {
      different += 1;
    }
  }

  // 4 word-order puzzles
  for (let i = 0; i < 4; i += 1) {
    compared += 1;
    const pa = packA.word_order_puzzles[i];
    const pb = packB.word_order_puzzles[i];
    if (
      pa?.target_cn !== pb?.target_cn ||
      (pa?.tokens_shuffled || []).join('|') !== (pb?.tokens_shuffled || []).join('|')
    ) {
      different += 1;
    }
  }

  // 5 extra drill families
  const va = packA.variants || {};
  const vb = packB.variants || {};

  compared += 1;
  const tfSigA = (va.true_false || []).map((x) => `${x.sentence_cn}|${x.is_true}`).join(';;');
  const tfSigB = (vb.true_false || []).map((x) => `${x.sentence_cn}|${x.is_true}`).join(';;');
  if (tfSigA !== tfSigB) different += 1;

  compared += 1;
  const mSigA = (va.matching_4x4?.pairs || []).map((x) => x.cn).join(',') + '|' + (va.matching_4x4?.shuffled_vi || []).map((x) => x.id).join(',');
  const mSigB = (vb.matching_4x4?.pairs || []).map((x) => x.cn).join(',') + '|' + (vb.matching_4x4?.shuffled_vi || []).map((x) => x.id).join(',');
  if (mSigA !== mSigB) different += 1;

  compared += 1;
  const seSigA = (va.spot_error || []).map((x) => `${x.sentence_display}|${(x.options || []).join(',')}`).join(';;');
  const seSigB = (vb.spot_error || []).map((x) => `${x.sentence_display}|${(x.options || []).join(',')}`).join(';;');
  if (seSigA !== seSigB) different += 1;

  compared += 1;
  const aqSigA = (va.audio_quiz || []).map((x) => `${x.audio_text_cn}|${(x.options || []).map((o) => o.cn).join(',')}`).join(';;');
  const aqSigB = (vb.audio_quiz || []).map((x) => `${x.audio_text_cn}|${(x.options || []).map((o) => o.cn).join(',')}`).join(';;');
  if (aqSigA !== aqSigB) different += 1;

  compared += 1;
  const igSigA = (va.image_guess?.options || []).map((o) => o.cn).join(',');
  const igSigB = (vb.image_guess?.options || []).map((o) => o.cn).join(',');
  if (igSigA !== igSigB) different += 1;

  return { compared, different };
}

function buildStratifiedIndexSet(totalLen, targetCount) {
  const set = new Set();
  if (totalLen <= 0 || targetCount <= 0) return set;
  const count = Math.min(totalLen, targetCount);
  for (let k = 0; k < count; k += 1) {
    const idx = Math.floor((k * totalLen) / count);
    set.add(idx);
  }
  return set;
}

function main() {
  const tStart = performance.now();

  // 1. Hydrate real dictionary assets
  const meta = readJson(path.join(DICT_DIR, 'meta.json'));
  const searchIndex = readJson(path.join(DICT_DIR, 'search_index.json'));
  const searchIndexExt = readJson(path.join(DICT_DIR, 'search_index_ext.json'));
  const curatedRich = readJson(path.join(DICT_DIR, 'curated_rich.json'));
  const radicals = readJson(path.join(DICT_DIR, 'radicals.json'));
  const s2tMap = readJson(path.join(DICT_DIR, 's2t_map.json'));

  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta,
    searchIndex,
    searchIndexExt,
    curatedRich,
    radicals,
    s2tMap,
  });

  let totalWordsScanned = 0;
  let passed = 0;
  let failed = 0;
  let totalBaseMc = 0;
  let totalBaseTranslations = 0;
  let totalBaseExamples = 0;
  let totalBaseWordOrder = 0;
  let totalBaseExtraDrills = 0;

  let stratifiedVisualChecked = 0;
  let stratifiedVisualFailed = 0;
  let multiSeedChecked = 0;
  let multiSeedTotalSlots = 0;
  let multiSeedDiffSlots = 0;

  const sampleFailures = [];
  const recordFailure = (shardHex, wordKey, reason) => {
    if (sampleFailures.length < 10) {
      sampleFailures.push({ shard: shardHex, word: wordKey, reason });
    }
  };

  const tScanStart = performance.now();

  for (let s = 0; s < 32; s += 1) {
    const hex = s.toString(16).padStart(2, '0');
    const shardPath = path.join(SHARDS_DIR, `${hex}.json`);
    const shard = readJson(shardPath);
    const entries = Object.entries(shard);

    const visualIdxSet = buildStratifiedIndexSet(entries.length, 10);
    const multiSeedIdxSet = buildStratifiedIndexSet(entries.length, 50);

    for (let i = 0; i < entries.length; i += 1) {
      const [key, rawEntry] = entries[i];
      const entry = rawEntry && typeof rawEntry === 'object' ? (rawEntry.w ? rawEntry : { ...rawEntry, w: key }) : { w: key };
      totalWordsScanned += 1;

      let pack;
      try {
        pack = buildWordPracticePackV3(entry, {
          seed: 0,
          includeVisualCard: false,
          includeRelatedChain: false,
        });
      } catch (err) {
        failed += 1;
        recordFailure(hex, key, `Exception in buildWordPracticePackV3: ${err?.message || String(err)}`);
        continue;
      }

      const errReason = validateStrictWordPack(pack);
      if (errReason) {
        failed += 1;
        recordFailure(hex, key, errReason);
        continue;
      }

      passed += 1;
      totalBaseMc += pack.mc_quizzes.length;
      totalBaseTranslations += pack.translation_drills.length;
      totalBaseExamples += pack.examples.length;
      totalBaseWordOrder += pack.word_order_puzzles.length;
      totalBaseExtraDrills += pack.extra_drills.length;

      // Stratified 320 samples (10/shard): visual card + related chain + blind_clue_svg leak check
      if (visualIdxSet.has(i)) {
        stratifiedVisualChecked += 1;
        try {
          const fullPack = buildWordPracticePackV3(entry, {
            seed: 0,
            includeVisualCard: true,
            includeRelatedChain: true,
          });
          const fullErr = validateStrictWordPack(fullPack);
          const blindSvg = fullPack.variants?.image_guess?.blind_clue_svg || fullPack.visual_card?.blind_clue_svg || '';
          const leakErr = checkBlindSvgLeakFree(blindSvg, fullPack);
          const visualOk =
            typeof fullPack.visual_card?.illustration_svg === 'string' &&
            fullPack.visual_card.illustration_svg.startsWith('<svg') &&
            typeof fullPack.visual_card?.decomp_svg === 'string' &&
            fullPack.visual_card.decomp_svg.startsWith('<svg') &&
            Array.isArray(fullPack.related_chain) &&
            fullPack.related_chain.length >= 1;

          if (fullErr || leakErr || !visualOk) {
            stratifiedVisualFailed += 1;
            recordFailure(
              hex,
              key,
              `[visual/related] ${fullErr || leakErr || 'Missing illustration_svg/decomp_svg/related_chain'}`,
            );
          }
        } catch (err) {
          stratifiedVisualFailed += 1;
          recordFailure(hex, key, `[visual/related] Exception: ${err?.message || String(err)}`);
        }
      }

      // Stratified 1,600 samples (50/shard): seed=777 vs seed=0 0-AI variation check
      if (multiSeedIdxSet.has(i)) {
        multiSeedChecked += 1;
        try {
          const variantPack = generateRandomExerciseVariant(entry, 777, {
            includeVisualCard: false,
            includeRelatedChain: false,
          });
          const varErr = validateStrictWordPack(variantPack);
          if (varErr) {
            failed += 1;
            passed -= 1;
            recordFailure(hex, key, `[seed=777] ${varErr}`);
          } else {
            const { compared, different } = measurePackDifference(pack, variantPack);
            multiSeedTotalSlots += compared;
            multiSeedDiffSlots += different;
          }
        } catch (err) {
          failed += 1;
          passed -= 1;
          recordFailure(hex, key, `[seed=777] Exception: ${err?.message || String(err)}`);
        }
      }
    }
  }

  const scanElapsedMs = performance.now() - tScanStart;
  const totalElapsedSec = Number(((performance.now() - tStart) / 1000).toFixed(2));
  const avgMsPerWord = Number((scanElapsedMs / Math.max(1, totalWordsScanned)).toFixed(4));
  const multiSeedDiffPct = multiSeedTotalSlots > 0
    ? Number(((multiSeedDiffSlots / multiSeedTotalSlots) * 100).toFixed(2))
    : 0;

  const report = {
    total_words_scanned: totalWordsScanned,
    passed,
    failed,
    total_base_mc: totalBaseMc,
    total_base_translations: totalBaseTranslations,
    total_base_examples: totalBaseExamples,
    total_base_word_order: totalBaseWordOrder,
    total_base_extra_drills: totalBaseExtraDrills,
    stratified_visual_checked: stratifiedVisualChecked,
    stratified_visual_failed: stratifiedVisualFailed,
    multi_seed_checked: multiSeedChecked,
    multi_seed_diff_pct: multiSeedDiffPct,
    avg_ms_per_word: avgMsPerWord,
    total_elapsed_sec: totalElapsedSec,
    sample_failures: sampleFailures,
  };

  console.log(JSON.stringify(report, null, 2));

  const ok =
    failed === 0 &&
    stratifiedVisualFailed === 0 &&
    totalWordsScanned === 72000 &&
    passed === 72000 &&
    multiSeedDiffPct >= 80;

  process.exit(ok ? 0 : 1);
}

main();
