#!/usr/bin/env node
/**
 * HanCidian v4.0.0 — Full 72,000/72,000 Word Exhaustive Zero-Spoiler & Content Audit
 *
 * Hydrates meta.json, search_index.json, search_index_ext.json, curated_rich.json,
 * radicals.json, hsk3_levels.json, and s2t_map.json, then sequentially audits ALL
 * 32 dictionary shards (00.json .. 1f.json = 72,000 words) with ZERO skips:
 *  - buildWordPracticePackV3(wordObj, { seed: 0 }) + validatePracticePackV3(pack)
 *  - assertZeroSpoilerQuiz(pack.mc_quizzes, wordObj) -> 0 violations across 72,000/72,000 words!
 *  - 0 occurrences of forbidden synthetic suffix `的用法` in prompt/options/explanation/examples/drills
 *  - 0 raw parenthesized Mandarin Pinyin leaks `(pinyin)` outside `{{py:...}}` (excluding `pinyin_tone` / `pinyinRequired`)
 *  - >= 4 (exact 10) bilingual examples with non-empty cn, py, vi
 *  - Complete `usage_notes`, `grammar_guide`, and `common_mistakes_vi` on every word
 *  - Stratified 320 samples (10/shard): visual card + related chain + leak-proof blind_clue_svg
 *  - Stratified 1,600 samples (50/shard): seed=777 vs seed=0 variation rate >= 80%
 *  - Measures exact average ms/word and returns exit code 0 iff 100% pass (non-zero otherwise).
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
  assertZeroSpoilerQuiz,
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
const FORBIDDEN_YONGFA = '的用法';
const VI_ONLY_LETTER_RE = /[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳýỷỹỵẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲÝỶỸỴ]/;
const MANDARIN_ONLY_TONE_RE = /[āǎēěīǐōǒūǔǖǘǚǜü]/i;
const STRICT_PINYIN_SYLLABLE_RE = /^(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|uang|iong|iao|ian|uai|uan|ang|eng|ing|ong|ai|ei|ao|ou|an|en|in|un|ia|ie|iu|ua|uo|ui|ue|ve|er|[aoeiuv])r?$/;
const MANDARIN_HINT_RE = /^(?:zh|ch|sh|[jqxzw])|[āǎēěīǐōǒūǔǖǘǚǜü]/i;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function stripToneMarks(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[āáǎà]/g, 'a')
    .replace(/[ēéěè]/g, 'e')
    .replace(/[īíǐì]/g, 'i')
    .replace(/[ōóǒò]/g, 'o')
    .replace(/[ūúǔù]/g, 'u')
    .replace(/[ǖǘǚǜü]/g, 'v');
}

function isStrictMandarinPinyinPhrase(inner) {
  if (!inner || VI_ONLY_LETTER_RE.test(inner) || !TONE_VOWEL_RE.test(inner)) return false;
  if (!/^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛüÜ\s'·/-]+$/.test(inner)) return false;
  const tokens = inner.split(/[\s'·/-]+/).filter(Boolean);
  if (tokens.length === 0) return false;
  if (MANDARIN_ONLY_TONE_RE.test(inner)) return true;
  let hasDistinctive = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const base = stripToneMarks(tok);
    if (MANDARIN_HINT_RE.test(tok)) hasDistinctive = true;
    if (STRICT_PINYIN_SYLLABLE_RE.test(base)) continue;
    const joinedOk = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|uang|iong|iao|ian|uai|uan|ang|eng|ing|ong|ai|ei|ao|ou|an|en|in|un|ia|ie|iu|ua|uo|ui|ue|ve|er|[aoeiuv]))+$/.test(base);
    if (!joinedOk) return false;
    if (base.length >= 5) hasDistinctive = true;
  }
  return hasDistinctive;
}

function findRawParenPinyin(text, knownPys = [], allowedViGloss = '') {
  const s = String(text || '');
  if (!s || (s.indexOf('(') === -1 && s.indexOf('（') === -1)) return '';
  const stripped = s.replace(/\{\{py:[^}]*\}\}/g, '');
  if (stripped.indexOf('(') === -1 && stripped.indexOf('（') === -1) return '';
  const allowedLow = String(allowedViGloss || '').trim().toLowerCase();
  const parenRe = /[（(]([^()（）]{1,40})[)）]/g;
  let m;
  while ((m = parenRe.exec(stripped)) !== null) {
    const inner = m[1].trim();
    if (allowedLow && inner.toLowerCase() === allowedLow) continue;
    for (let i = 0; i < knownPys.length; i += 1) {
      const py = knownPys[i];
      if (py && inner === py) return m[0];
    }
    if (isStrictMandarinPinyinPhrase(inner)) return m[0];
  }
  return '';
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

function scanPackForYongfaAndRawPinyin(pack) {
  const knownPys = Array.from(new Set([pack.py, ...(Array.isArray(pack.pys) ? pack.pys : [])].filter(Boolean)));
  let yongfaHit = '';
  let rawPinyinHit = '';

  const checkYongfa = (str, loc) => {
    if (!yongfaHit && typeof str === 'string' && str.includes(FORBIDDEN_YONGFA)) {
      yongfaHit = `${loc}: "${str.slice(0, 80)}"`;
    }
  };

  // Examples
  for (let i = 0; i < pack.examples.length; i += 1) {
    const ex = pack.examples[i];
    checkYongfa(ex?.cn, `examples[${i}].cn`);
    checkYongfa(ex?.vi, `examples[${i}].vi`);
  }

  // MC quizzes (prompt / options / explanation)
  for (let i = 0; i < pack.mc_quizzes.length; i += 1) {
    const q = pack.mc_quizzes[i];
    checkYongfa(q?.question_vi, `mc_quizzes[${i}].question_vi`);
    checkYongfa(q?.sentence_cn, `mc_quizzes[${i}].sentence_cn`);
    checkYongfa(q?.explanation_vi, `mc_quizzes[${i}].explanation_vi`);
    for (let j = 0; j < (q?.options || []).length; j += 1) {
      checkYongfa(q.options[j], `mc_quizzes[${i}].options[${j}]`);
    }
  }

  // Translation drills & word-order puzzles
  for (let i = 0; i < pack.translation_drills.length; i += 1) {
    const t = pack.translation_drills[i];
    checkYongfa(t?.vietnamese_prompt, `translation_drills[${i}].vietnamese_prompt`);
    checkYongfa(t?.reference_cn, `translation_drills[${i}].reference_cn`);
    checkYongfa(t?.grammar_note_vi, `translation_drills[${i}].grammar_note_vi`);
  }
  for (let i = 0; i < pack.word_order_puzzles.length; i += 1) {
    const p = pack.word_order_puzzles[i];
    checkYongfa(p?.target_cn, `word_order_puzzles[${i}].target_cn`);
    checkYongfa(p?.meaning_vi, `word_order_puzzles[${i}].meaning_vi`);
  }

  // Extra drills: check 的用法 + raw (pinyin) outside {{py:...}} (skip pinyinRequired items)
  for (let i = 0; i < (pack.extra_drills || []).length; i += 1) {
    const d = pack.extra_drills[i];
    if (!d) continue;
    const fields = [d.question_vi, d.prompt_vi, d.statement_vi, d.sentence_cn, d.sentence_display, d.explanation_vi, d.clue_vi];
    for (let k = 0; k < fields.length; k += 1) {
      const f = fields[k];
      if (typeof f !== 'string') continue;
      checkYongfa(f, `extra_drills[${i}](${d.type})`);
      if (!rawPinyinHit && d.pinyinRequired !== true && d.type !== 'pinyin_tone') {
        const leak = findRawParenPinyin(f, knownPys, pack.short_vi);
        if (leak) rawPinyinHit = `extra_drills[${i}](${d.type}): ${leak}`;
      }
    }
  }

  return { yongfaHit, rawPinyinHit };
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
  if (!Array.isArray(pack.examples) || pack.examples.length < 4 || pack.examples.length !== 10) {
    return `Expected 10 (>= 4) bilingual examples, got ${pack.examples?.length}`;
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

  // v4.0.0 inline grammar & usage requirements
  const gg = pack.grammar_guide;
  if (
    !gg ||
    typeof gg !== 'object' ||
    typeof gg.core_meaning_vi !== 'string' ||
    gg.core_meaning_vi.trim().length === 0 ||
    !Array.isArray(gg.patterns) ||
    gg.patterns.length < 1 ||
    typeof gg.radical_mnemonic !== 'string' ||
    gg.radical_mnemonic.trim().length === 0
  ) {
    return 'Missing or incomplete grammar_guide';
  }

  const usageNotes = Array.isArray(pack.usage_notes) ? pack.usage_notes : gg.usage_notes;
  if (!Array.isArray(usageNotes) || usageNotes.length < 1 || !usageNotes.every((u) => typeof u === 'string' && u.trim().length > 0)) {
    return 'Missing or empty usage_notes';
  }

  const commonMistakes = Array.isArray(pack.common_mistakes_vi) ? pack.common_mistakes_vi : gg.common_mistakes_vi;
  if (!Array.isArray(commonMistakes) || commonMistakes.length < 1 || !commonMistakes.every((m) => typeof m === 'string' && m.trim().length > 0)) {
    return 'Missing or empty common_mistakes_vi';
  }

  return null;
}

function measurePackDifference(packA, packB) {
  let compared = 0;
  let different = 0;

  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    if (packA.examples[i]?.cn !== packB.examples[i]?.cn) different += 1;
  }
  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    const qa = packA.mc_quizzes[i];
    const qb = packB.mc_quizzes[i];
    const sigA = `${qa?.question_vi}|${qa?.sentence_cn}|${(qa?.options || []).join('||')}`;
    const sigB = `${qb?.question_vi}|${qb?.sentence_cn}|${(qb?.options || []).join('||')}`;
    if (sigA !== sigB) different += 1;
  }
  for (let i = 0; i < 10; i += 1) {
    compared += 1;
    const ta = packA.translation_drills[i];
    const tb = packB.translation_drills[i];
    if (ta?.reference_cn !== tb?.reference_cn || ta?.vietnamese_prompt !== tb?.vietnamese_prompt) {
      different += 1;
    }
  }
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

  // 1. Hydrate ALL real v4.0.0 dictionary assets (including hsk3_levels.json & s2t_map.json)
  const meta = readJson(path.join(DICT_DIR, 'meta.json'));
  const searchIndex = readJson(path.join(DICT_DIR, 'search_index.json'));
  const searchIndexExt = readJson(path.join(DICT_DIR, 'search_index_ext.json'));
  const curatedRich = readJson(path.join(DICT_DIR, 'curated_rich.json'));
  const radicals = readJson(path.join(DICT_DIR, 'radicals.json'));
  const hsk3Levels = readJson(path.join(DICT_DIR, 'hsk3_levels.json'));
  const s2tMap = readJson(path.join(DICT_DIR, 's2t_map.json'));

  _resetDictionaryForTests();
  _hydrateDictionaryData({
    meta,
    searchIndex,
    searchIndexExt,
    curatedRich,
    radicals,
    hsk3Levels,
    s2tMap,
  });

  let totalWordsScanned = 0;
  let passed = 0;
  let failed = 0;
  let zeroSpoilerViolationWords = 0;
  let zeroSpoilerViolationTotal = 0;
  let yongfaViolations = 0;
  let rawPinyinViolations = 0;
  let grammarUsageViolations = 0;
  let minExamplesPerWord = Infinity;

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
  const sampleZeroSpoilerViolations = [];
  const violationCodeHistogram = {};

  const recordFailure = (shardHex, wordKey, reason) => {
    if (sampleFailures.length < 15) {
      sampleFailures.push({ shard: shardHex, word: wordKey, reason });
    }
  };

  let pureBuildMs = 0;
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
      const entry =
        rawEntry && typeof rawEntry === 'object'
          ? rawEntry.w
            ? rawEntry
            : { ...rawEntry, w: key }
          : { w: key };
      totalWordsScanned += 1;

      let pack;
      const tBuild0 = performance.now();
      try {
        pack = buildWordPracticePackV3(entry, {
          seed: 0,
          includeVisualCard: false,
          includeRelatedChain: false,
        });
      } catch (err) {
        pureBuildMs += performance.now() - tBuild0;
        failed += 1;
        recordFailure(hex, key, `Exception in buildWordPracticePackV3: ${err?.message || String(err)}`);
        continue;
      }
      pureBuildMs += performance.now() - tBuild0;

      const errReason = validateStrictWordPack(pack);
      if (errReason) {
        failed += 1;
        if (errReason.includes('grammar_guide') || errReason.includes('usage_notes') || errReason.includes('common_mistakes_vi')) {
          grammarUsageViolations += 1;
        }
        recordFailure(hex, key, errReason);
        continue;
      }

      if (pack.examples.length < minExamplesPerWord) {
        minExamplesPerWord = pack.examples.length;
      }

      // Mandatory Zero-Spoiler Audit on ALL 72,000/72,000 words
      const zsRes = assertZeroSpoilerQuiz(pack.mc_quizzes, entry);
      if (!zsRes.ok) {
        failed += 1;
        zeroSpoilerViolationWords += 1;
        zeroSpoilerViolationTotal += zsRes.violations.length;
        for (const v of zsRes.violations) {
          violationCodeHistogram[v.code] = (violationCodeHistogram[v.code] || 0) + 1;
          if (v.code === 'NO_SYNTHETIC_YONGFA') yongfaViolations += 1;
          if (v.code === 'NO_RAW_PINYIN_LEAK') rawPinyinViolations += 1;
        }
        if (sampleZeroSpoilerViolations.length < 15) {
          sampleZeroSpoilerViolations.push({
            shard: hex,
            word: key,
            py: pack.py,
            vi: pack.short_vi,
            violations: zsRes.violations.slice(0, 3),
          });
        }
        recordFailure(
          hex,
          key,
          `ZeroSpoiler: ${zsRes.violations.map((v) => `${v.code}(${v.type}): ${v.detail}`).join(' | ')}`,
        );
        continue;
      }

      // Secondary sweep across examples, translations, word-order, extra_drills for 的用法 & raw (pinyin)
      const { yongfaHit, rawPinyinHit } = scanPackForYongfaAndRawPinyin(pack);
      if (yongfaHit || rawPinyinHit) {
        failed += 1;
        if (yongfaHit) yongfaViolations += 1;
        if (rawPinyinHit) rawPinyinViolations += 1;
        recordFailure(hex, key, [yongfaHit && `YONGFA(${yongfaHit})`, rawPinyinHit && `RAW_PY(${rawPinyinHit})`].filter(Boolean).join('; '));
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
          const fullZs = assertZeroSpoilerQuiz(fullPack.mc_quizzes, entry);
          const blindSvg = fullPack.variants?.image_guess?.blind_clue_svg || fullPack.visual_card?.blind_clue_svg || '';
          const leakErr = checkBlindSvgLeakFree(blindSvg, fullPack);
          const visualOk =
            typeof fullPack.visual_card?.illustration_svg === 'string' &&
            fullPack.visual_card.illustration_svg.startsWith('<svg') &&
            typeof fullPack.visual_card?.decomp_svg === 'string' &&
            fullPack.visual_card.decomp_svg.startsWith('<svg') &&
            Array.isArray(fullPack.related_chain) &&
            fullPack.related_chain.length >= 1;

          if (fullErr || !fullZs.ok || leakErr || !visualOk) {
            stratifiedVisualFailed += 1;
            recordFailure(
              hex,
              key,
              `[visual/related] ${fullErr || (!fullZs.ok ? fullZs.violations[0]?.detail : '') || leakErr || 'Missing illustration_svg/decomp_svg/related_chain'}`,
            );
          }
        } catch (err) {
          stratifiedVisualFailed += 1;
          recordFailure(hex, key, `[visual/related] Exception: ${err?.message || String(err)}`);
        }
      }

      // Stratified 1,600 samples (50/shard): seed=777 vs seed=0 0-AI variation + zero-spoiler check
      if (multiSeedIdxSet.has(i)) {
        multiSeedChecked += 1;
        try {
          const variantPack = generateRandomExerciseVariant(entry, 777, {
            includeVisualCard: false,
            includeRelatedChain: false,
          });
          const varErr = validateStrictWordPack(variantPack);
          const varZs = assertZeroSpoilerQuiz(variantPack.mc_quizzes, entry);
          if (varErr || !varZs.ok) {
            failed += 1;
            passed -= 1;
            if (!varZs.ok) {
              zeroSpoilerViolationWords += 1;
              zeroSpoilerViolationTotal += varZs.violations.length;
              if (sampleZeroSpoilerViolations.length < 15) {
                sampleZeroSpoilerViolations.push({
                  shard: hex,
                  word: key,
                  seed: 777,
                  violations: varZs.violations.slice(0, 3),
                });
              }
            }
            recordFailure(hex, key, `[seed=777] ${varErr || varZs.violations.map((v) => v.code).join(',')}`);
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
  const avgBuildMsPerWord = Number((pureBuildMs / Math.max(1, totalWordsScanned)).toFixed(4));
  const avgTotalMsPerWord = Number((scanElapsedMs / Math.max(1, totalWordsScanned)).toFixed(4));
  const multiSeedDiffPct =
    multiSeedTotalSlots > 0
      ? Number(((multiSeedDiffSlots / multiSeedTotalSlots) * 100).toFixed(2))
      : 0;

  const report = {
    version: '4.0.0',
    total_words_scanned: totalWordsScanned,
    passed,
    failed,
    zero_spoiler_violation_words: zeroSpoilerViolationWords,
    zero_spoiler_violation_total: zeroSpoilerViolationTotal,
    violation_code_histogram: violationCodeHistogram,
    yongfa_violations: yongfaViolations,
    raw_pinyin_violations: rawPinyinViolations,
    grammar_usage_violations: grammarUsageViolations,
    min_examples_per_word: minExamplesPerWord === Infinity ? 0 : minExamplesPerWord,
    total_base_mc: totalBaseMc,
    total_base_translations: totalBaseTranslations,
    total_base_examples: totalBaseExamples,
    total_base_word_order: totalBaseWordOrder,
    total_base_extra_drills: totalBaseExtraDrills,
    stratified_visual_checked: stratifiedVisualChecked,
    stratified_visual_failed: stratifiedVisualFailed,
    multi_seed_checked: multiSeedChecked,
    multi_seed_diff_pct: multiSeedDiffPct,
    avg_build_ms_per_word: avgBuildMsPerWord,
    avg_total_ms_per_word: avgTotalMsPerWord,
    total_elapsed_sec: totalElapsedSec,
    sample_zero_spoiler_violations: sampleZeroSpoilerViolations,
    sample_failures: sampleFailures,
  };

  console.log(JSON.stringify(report, null, 2));

  const ok =
    totalWordsScanned === 72000 &&
    passed === 72000 &&
    failed === 0 &&
    zeroSpoilerViolationWords === 0 &&
    zeroSpoilerViolationTotal === 0 &&
    yongfaViolations === 0 &&
    rawPinyinViolations === 0 &&
    grammarUsageViolations === 0 &&
    minExamplesPerWord >= 4 &&
    stratifiedVisualFailed === 0 &&
    multiSeedDiffPct >= 80;

  process.exit(ok ? 0 : 1);
}

main();
