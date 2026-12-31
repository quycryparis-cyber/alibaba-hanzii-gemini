#!/usr/bin/env node
/**
 * HanCidian v5.0.0 — Exhaustive Audit of:
 *  1) 600/600 HSK 3.0 Full 3-Skill Exams (Levels 1..6 x examNo 1..100 — Listening + Reading + Writing):
 *     - Exact HSK 3.0 counts:
 *         HSK 1: 20L + 20R + 10W = 50 (has_pinyin: true)
 *         HSK 2: 25L + 25R + 10W = 60 (has_pinyin: true)
 *         HSK 3: 30L + 30R + 10W = 70 (has_pinyin: false)
 *         HSK 4: 35L + 40R + 15W = 90 (has_pinyin: false)
 *         HSK 5: 40L + 45R + 10W = 95 (has_pinyin: false)
 *         HSK 6: 45L + 50R +  1W = 96 (has_pinyin: false)
 *     - 0 Vietnamese diacritics across all 600 exam papers (`sections`, `part_title_cn`,
 *       `part_instruction_cn`, `prompt`, `passage`, `options`, `transcript_turns`)
 *     - 0 `passage_title` leaks across all 600 exams
 *     - `has_pinyin === true` for HSK 1-2, and 0 Pinyin anywhere in HSK 3-6
 *     - 100% Listening TF have 2 distinct options containing `answer`; 100% MCQ have 4 distinct options containing `answer`
 *     - 100% HSK 6 `bingju` (病句辨析) have 1 faulty from `bingju_faulty` + 3 distinct clean from `bingju_clean`
 *     - Exact `100 / tổng số câu` scoring formula for Listening & Reading + `total_score_300`
 *     - Pairwise Listening & Reading difference across ALL 4,950 pairs/level (29,700 pairs total) >= 85%
 *     - Average & max exam build latency < 15 ms/exam
 *     - 0 `的用法` strings and 0 unwrapped raw Mandarin `(pinyin)` outside `{{py:...}}`
 *  2) 1,600/1,600 Study Topics (`data/study/topics_1600.json`):
 *     - Exact 1,600 topics (400 per band: `hsk1-2`, `hsk3-4`, `hsk5-6`, `hsk7-9`)
 *     - 1,600/1,600 unique `tv` and `tc`; 0 mechanical suffixes (`#\d+`, `Tình huống \d+`, `Phần \d+`)
 *     - Every topic has >= 6 valid HSK 3.0 words present in the dictionary
 *     - Global coverage over all 10,969 HSK 3.0 words >= 98%
 *  3) Chrome Extension release zip integrity:
 *     - All 5 zips: `v5.0.0`, `v4.0.0`, `v3.0.0`, `v2.0.0`, `v1.1.0` (> 4,000 B each)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import {
  _hydrateDictionaryData,
  _resetDictionaryForTests,
  hasDictWord,
} from '../src/services/dict_engine.js';
import {
  buildHsk3Exam,
  clearExamCorpusCache,
  gradeHsk3Exam,
  hydrateExamCorpus,
  hydrateListeningCorpus,
} from '../src/services/hsk3_exam_engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DICT_DIR = path.join(ROOT_DIR, 'data', 'dict');
const EXAMS_DIR = path.join(ROOT_DIR, 'data', 'exams');
const STUDY_DIR = path.join(ROOT_DIR, 'data', 'study');
const RELEASES_DIR = path.join(ROOT_DIR, 'releases');

const EXPECTED_COUNTS = {
  1: { listening: 20, reading: 20, writing: 10, total: 50, hasPinyin: true },
  2: { listening: 25, reading: 25, writing: 10, total: 60, hasPinyin: true },
  3: { listening: 30, reading: 30, writing: 10, total: 70, hasPinyin: false },
  4: { listening: 35, reading: 40, writing: 15, total: 90, hasPinyin: false },
  5: { listening: 40, reading: 45, writing: 10, total: 95, hasPinyin: false },
  6: { listening: 45, reading: 50, writing: 1, total: 96, hasPinyin: false },
};

const FORBIDDEN_YONGFA = '的用法';
const MECHANICAL_SUFFIX_RE = /#\d+|Tình huống\s+\d+|Phần\s+\d+/i;
const TONE_VOWEL_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;
const VI_ACCENT_RE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;
const VI_ONLY_LETTER_RE = /[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳýỷỹỵẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲÝỶỸỴ]/;
const MANDARIN_ONLY_TONE_RE = /[āǎēěīǐōǒūǔǖǘǚǜü]/i;
const PINYIN_ANY_RE = /\{\{py:|[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;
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

function findRawParenPinyin(text, { requireMandarinOnlyTone = false } = {}) {
  const s = String(text || '');
  if (!s || (s.indexOf('(') === -1 && s.indexOf('（') === -1)) return '';
  const stripped = s.replace(/\{\{py:[^}]*\}\}/g, '');
  if (stripped.indexOf('(') === -1 && stripped.indexOf('（') === -1) return '';
  const parenRe = /[（(]([^()（）]{1,40})[)）]/g;
  let m;
  while ((m = parenRe.exec(stripped)) !== null) {
    const inner = m[1].trim();
    if (requireMandarinOnlyTone && !MANDARIN_ONLY_TONE_RE.test(inner)) continue;
    if (isStrictMandarinPinyinPhrase(inner)) return m[0];
  }
  return '';
}

function computePairwiseDiffStats(keySets, denom) {
  let minDiffPct = 100;
  let diffPctSum = 0;
  let pairCount = 0;
  let minDiffPair = null;

  for (let i = 0; i < keySets.length; i += 1) {
    const setA = keySets[i];
    for (let j = i + 1; j < keySets.length; j += 1) {
      const setB = keySets[j];
      let overlap = 0;
      for (const k of setA) {
        if (setB.has(k)) overlap += 1;
      }
      const d = Math.max(1, denom);
      const diffPct = ((d - overlap) / d) * 100;
      diffPctSum += diffPct;
      pairCount += 1;
      if (diffPct < minDiffPct) {
        minDiffPct = diffPct;
        minDiffPair = [i + 1, j + 1, overlap];
      }
    }
  }

  return {
    pairCount,
    minDiffPct,
    avgDiffPct: pairCount > 0 ? diffPctSum / pairCount : 0,
    minDiffPair,
  };
}

async function audit600HskExams(corpora, listeningCorpora) {
  const bingjuFaultySet = new Set((corpora[6]?.bingju_faulty || []).map((x) => String(x?.sentence || '').trim()));
  const bingjuCleanSet = new Set((corpora[6]?.bingju_clean || []).map((x) => String(x || '').trim()));

  let totalExamsAudited = 0;
  let totalQuestionsAudited = 0;
  let totalListeningAudited = 0;
  let totalMcqAudited = 0;
  let totalBingjuAudited = 0;
  let listeningViolations = 0;
  let countViolations = 0;
  let vietnameseViolations = 0;
  let pinyinPolicyViolations = 0;
  let passageTitleViolations = 0;
  let scoringViolations = 0;
  let mcqViolations = 0;
  let bingjuViolations = 0;
  let yongfaViolations = 0;
  let rawPinyinViolations = 0;
  let timingViolations = 0;

  let globalBuildMsSum = 0;
  let globalMaxBuildMs = 0;
  const failures = [];
  const recordFail = (msg) => {
    if (failures.length < 20) failures.push(msg);
  };

  const perLevelSummary = {};

  // Warmup JIT across one build per level before strict timing measurement
  for (let lv = 1; lv <= 6; lv += 1) {
    clearExamCorpusCache();
    hydrateListeningCorpus(lv <= 3 ? 'listen_123' : 'listen_456', lv <= 3 ? listeningCorpora.listen_123 : listeningCorpora.listen_456);
    if (lv >= 4) hydrateExamCorpus(lv, corpora[lv]);
    await buildHsk3Exam(lv, 1);
  }

  for (let lv = 1; lv <= 6; lv += 1) {
    clearExamCorpusCache();
    hydrateListeningCorpus(lv <= 3 ? 'listen_123' : 'listen_456', lv <= 3 ? listeningCorpora.listen_123 : listeningCorpora.listen_456);
    if (lv >= 4) {
      hydrateExamCorpus(lv, corpora[lv]);
    }

    const exp = EXPECTED_COUNTS[lv];
    const listeningKeySets = [];
    const readingKeySets = [];
    let lvBuildMsSum = 0;
    let lvMaxBuildMs = 0;

    for (let examNo = 1; examNo <= 100; examNo += 1) {
      const t0 = performance.now();
      const res = await buildHsk3Exam(lv, examNo);
      const elapsed = performance.now() - t0;

      totalExamsAudited += 1;
      lvBuildMsSum += elapsed;
      globalBuildMsSum += elapsed;
      if (elapsed > lvMaxBuildMs) lvMaxBuildMs = elapsed;
      if (elapsed > globalMaxBuildMs) globalMaxBuildMs = elapsed;
      if (elapsed >= 15) {
        timingViolations += 1;
        recordFail(`HSK ${lv} exam #${examNo}: build took ${elapsed.toFixed(2)}ms (>= 15ms)`);
      }

      if (!res?.ok || !res.exam) {
        countViolations += 1;
        recordFail(`HSK ${lv} exam #${examNo}: failed to build (${res?.error || 'unknown'})`);
        listeningKeySets.push(new Set());
        readingKeySets.push(new Set());
        continue;
      }

      const exam = res.exam;
      totalQuestionsAudited += (exam.questions || []).length;

      // 1. Full 3-skill Listening presence + Pinyin policy
      const hasListenSection = (exam.sections || []).some((sec) => sec?.key === 'listening');
      if (exam.has_listening !== true || !hasListenSection) {
        listeningViolations += 1;
        recordFail(`HSK ${lv} exam #${examNo}: missing listening section`);
      }

      if (exam.has_pinyin !== exp.hasPinyin) {
        pinyinPolicyViolations += 1;
        recordFail(`HSK ${lv} exam #${examNo}: expected has_pinyin=${exp.hasPinyin}, got ${exam.has_pinyin}`);
      }

      // 2. Exact HSK 3.0 Listening + Reading + Writing counts
      if (
        exam.listening_count !== exp.listening ||
        exam.reading_count !== exp.reading ||
        exam.writing_count !== exp.writing ||
        exam.total_questions !== exp.total ||
        exam.questions.length !== exp.total ||
        (exam.listening_questions || []).length !== exp.listening ||
        (exam.reading_questions || []).length !== exp.reading ||
        (exam.writing_questions || []).length !== exp.writing
      ) {
        countViolations += 1;
        recordFail(
          `HSK ${lv} exam #${examNo}: expected ${exp.listening}L+${exp.reading}R+${exp.writing}W=${exp.total}, got ${exam.listening_count}L+${exam.reading_count}R+${exam.writing_count}W=${exam.total_questions}`,
        );
      }

      // 3. Check section titles for 0 Vietnamese diacritics & 0 Pinyin on HSK 3-6
      for (const sec of exam.sections || []) {
        for (const sf of [sec?.title_cn, sec?.title, sec?.label]) {
          if (typeof sf !== 'string' || !sf) continue;
          const stripped = sf.replace(/\{\{py:[^}]*\}\}/g, '');
          if (VI_ACCENT_RE.test(stripped)) {
            vietnameseViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo}: Vietnamese in section title "${sf}"`);
          }
          if (lv >= 3 && PINYIN_ANY_RE.test(sf)) {
            pinyinPolicyViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo}: Pinyin in HSK ${lv} section "${sf}"`);
          }
        }
      }

      // 4. Inspect every question across Listening, Reading & Writing
      const listeningKeys = new Set();
      const readingKeys = new Set();
      let bingjuCount = 0;

      for (const q of exam.questions) {
        if (q.section === 'listening') {
          totalListeningAudited += 1;
          listeningKeys.add(String(q.source_key || q.id));
          const turns = Array.isArray(q.transcript_turns) ? q.transcript_turns : [];
          if (turns.length === 0 || turns.some((t) => !t || !String(t.text || '').trim())) {
            listeningViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: empty transcript_turns`);
          }
        } else if (q.section === 'reading') {
          readingKeys.add(String(q.source_key || q.id));
        }

        if (q.passage_title && String(q.passage_title).trim() !== '') {
          passageTitleViolations += 1;
          recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: non-empty passage_title "${q.passage_title}"`);
        }

        // Objective options check (Listening TF = 2 options; Listening MC & Reading = 4 options)
        if (q.section === 'listening' || q.section === 'reading' || Array.isArray(q.options)) {
          totalMcqAudited += 1;
          const opts = Array.isArray(q.options) ? q.options : [];
          const expectedLen = q.type === 'listening_tf' ? 2 : 4;
          const cleanOpts = new Set(opts.map((o) => String(o ?? '').trim()).filter(Boolean));
          if (opts.length !== expectedLen || cleanOpts.size !== expectedLen || !opts.includes(q.answer)) {
            mcqViolations += 1;
            recordFail(
              `HSK ${lv} exam #${examNo} Q${q.num} (${q.type}): invalid options count/answer (expected ${expectedLen}, got ${opts.length})`,
            );
          }
        }

        // HSK 6 Bingju check
        if (lv === 6 && q.type === 'bingju') {
          bingjuCount += 1;
          totalBingjuAudited += 1;
          const ansInFaulty = bingjuFaultySet.has(String(q.answer || '').trim());
          const others = (q.options || []).filter((o) => o !== q.answer);
          const cleanDistinctOthers = new Set(others.map((o) => String(o || '').trim()));
          const allOthersClean =
            others.length === 3 &&
            cleanDistinctOthers.size === 3 &&
            others.every((o) => bingjuCleanSet.has(String(o || '').trim()));
          if (!ansInFaulty || !allOthersClean) {
            bingjuViolations += 1;
            recordFail(
              `HSK 6 exam #${examNo} Q${q.num} (bingju): ansInFaulty=${ansInFaulty}, allOthersClean=${allOthersClean}`,
            );
          }
        }

        // Pure-Chinese exam paper fields: 0 Vietnamese diacritics, 0 Pinyin on HSK 3-6
        const examPaperFields = [
          q.part_title_cn,
          q.part_instruction_cn,
          q.prompt,
          q.passage,
          q.passage_text,
          q.question_cn,
          q.source_text,
          ...(Array.isArray(q.options) ? q.options : []),
          ...(Array.isArray(q.transcript_turns) ? q.transcript_turns.map((t) => t?.text || '') : []),
        ];
        for (const ef of examPaperFields) {
          if (typeof ef !== 'string' || !ef) continue;
          const stripped = ef.replace(/\{\{py:[^}]*\}\}/g, '');
          if (VI_ACCENT_RE.test(stripped)) {
            vietnameseViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: Vietnamese diacritics in exam field "${stripped.slice(0, 60)}"`);
          }
          if (lv >= 3 && PINYIN_ANY_RE.test(ef)) {
            pinyinPolicyViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: Pinyin leaked into HSK ${lv} field "${ef.slice(0, 60)}"`);
          }
        }

        // HSK 3-6 must carry ZERO Pinyin properties anywhere
        if (lv >= 3) {
          const hasAnyPyProp = Boolean(
            q.prompt_py ||
            q.question_py ||
            q.pinyin ||
            (Array.isArray(q.options_py) && q.options_py.length > 0) ||
            (Array.isArray(q.tokens_py) && q.tokens_py.length > 0) ||
            (Array.isArray(q.transcript_turns) && q.transcript_turns.some((t) => Boolean(t?.py))),
          );
          if (hasAnyPyProp) {
            pinyinPolicyViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: HSK ${lv} has forbidden pinyin metadata property`);
          }
        }

        // 0 的用法 & 0 raw (pinyin) outside {{py:...}} across all text fields
        const allTextFields = [
          ...examPaperFields.map((val) => ({ val, viField: false })),
          { val: q.explanation_vi, viField: true },
          { val: q.sample_answer, viField: false },
          { val: q.sample_essay, viField: false },
          { val: q.sample_summary, viField: false },
        ];
        for (const { val: tf, viField } of allTextFields) {
          if (typeof tf !== 'string' || !tf) continue;
          if (tf.includes(FORBIDDEN_YONGFA)) {
            yongfaViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: contains 的用法`);
          }
          const pyLeak = findRawParenPinyin(tf, { requireMandarinOnlyTone: viField });
          if (pyLeak) {
            rawPinyinViolations += 1;
            recordFail(`HSK ${lv} exam #${examNo} Q${q.num}: raw pinyin leak ${pyLeak}`);
          }
        }
      }

      if (lv === 6 && bingjuCount !== 10) {
        bingjuViolations += 1;
        recordFail(`HSK 6 exam #${examNo}: expected 10 bingju questions, got ${bingjuCount}`);
      }

      // 5. Verify exact 100 / N scoring + total_score_300 on exam #1 of each level
      if (examNo === 1) {
        const oneCorrect = {
          [exam.listening_questions[0].id]: exam.listening_questions[0].answer,
          [exam.reading_questions[0].id]: exam.reading_questions[0].answer,
        };
        const g1 = gradeHsk3Exam(exam, oneCorrect);
        const expL1 = Number((100 / exp.listening).toFixed(1));
        const expR1 = Number((100 / exp.reading).toFixed(1));
        const expTot1 = Number((g1.listening_score_100 + g1.reading_score_100 + g1.writing_score_100).toFixed(1));
        if (g1.listening_score_100 !== expL1 || g1.reading_score_100 !== expR1 || g1.total_score_300 !== expTot1) {
          scoringViolations += 1;
          recordFail(
            `HSK ${lv} exam #1 (1-correct): expected L=${expL1}, R=${expR1}, tot=${expTot1}; got L=${g1.listening_score_100}, R=${g1.reading_score_100}, tot=${g1.total_score_300}`,
          );
        }

        const allObjCorrect = {};
        for (const q of exam.listening_questions) allObjCorrect[q.id] = q.answer;
        for (const q of exam.reading_questions) allObjCorrect[q.id] = q.answer;
        const gFull = gradeHsk3Exam(exam, allObjCorrect);
        if (gFull.listening_score_100 !== 100 || gFull.reading_score_100 !== 100 || gFull.total_score_300 < 200) {
          scoringViolations += 1;
          recordFail(
            `HSK ${lv} exam #1 (all L+R): expected L=100, R=100, tot>=200; got L=${gFull.listening_score_100}, R=${gFull.reading_score_100}, tot=${gFull.total_score_300}`,
          );
        }
      }

      listeningKeySets.push(listeningKeys);
      readingKeySets.push(readingKeys);
    }

    // 6. Exhaustive pairwise Listening & Reading difference across all C(100, 2) = 4,950 pairs
    const listenDiff = computePairwiseDiffStats(listeningKeySets, exp.listening);
    const readDiff = computePairwiseDiffStats(readingKeySets, exp.reading);

    if (listenDiff.minDiffPct < 85) {
      recordFail(
        `HSK ${lv}: pairwise Listening diff ${listenDiff.minDiffPct.toFixed(2)}% < 85% (pair #${listenDiff.minDiffPair?.[0]} vs #${listenDiff.minDiffPair?.[1]}, overlap ${listenDiff.minDiffPair?.[2]}/${exp.listening})`,
      );
    }
    if (readDiff.minDiffPct < 85) {
      recordFail(
        `HSK ${lv}: pairwise Reading diff ${readDiff.minDiffPct.toFixed(2)}% < 85% (pair #${readDiff.minDiffPair?.[0]} vs #${readDiff.minDiffPair?.[1]}, overlap ${readDiff.minDiffPair?.[2]}/${exp.reading})`,
      );
    }

    perLevelSummary[`HSK ${lv}`] = {
      exams: 100,
      has_pinyin: exp.hasPinyin,
      expected_counts: { listening: exp.listening, reading: exp.reading, writing: exp.writing, total: exp.total },
      avg_build_ms: Number((lvBuildMsSum / 100).toFixed(3)),
      max_build_ms: Number(lvMaxBuildMs.toFixed(3)),
      pairs_checked: readDiff.pairCount,
      min_pairwise_listening_diff_pct: Number(listenDiff.minDiffPct.toFixed(2)),
      avg_pairwise_listening_diff_pct: Number(listenDiff.avgDiffPct.toFixed(2)),
      min_pairwise_reading_diff_pct: Number(readDiff.minDiffPct.toFixed(2)),
      avg_pairwise_reading_diff_pct: Number(readDiff.avgDiffPct.toFixed(2)),
    };
  }

  const minPairwiseListeningAcrossAll = Math.min(
    ...Object.values(perLevelSummary).map((x) => x.min_pairwise_listening_diff_pct),
  );
  const minPairwiseReadingAcrossAll = Math.min(
    ...Object.values(perLevelSummary).map((x) => x.min_pairwise_reading_diff_pct),
  );

  const ok =
    totalExamsAudited === 600 &&
    listeningViolations === 0 &&
    countViolations === 0 &&
    vietnameseViolations === 0 &&
    pinyinPolicyViolations === 0 &&
    passageTitleViolations === 0 &&
    scoringViolations === 0 &&
    mcqViolations === 0 &&
    bingjuViolations === 0 &&
    yongfaViolations === 0 &&
    rawPinyinViolations === 0 &&
    timingViolations === 0 &&
    minPairwiseListeningAcrossAll >= 85 &&
    minPairwiseReadingAcrossAll >= 85 &&
    globalMaxBuildMs < 15;

  return {
    ok,
    total_exams_audited: totalExamsAudited,
    total_questions_audited: totalQuestionsAudited,
    total_listening_audited: totalListeningAudited,
    total_mcq_audited: totalMcqAudited,
    total_bingju_audited: totalBingjuAudited,
    listening_violations: listeningViolations,
    count_violations: countViolations,
    vietnamese_violations: vietnameseViolations,
    pinyin_policy_violations: pinyinPolicyViolations,
    passage_title_violations: passageTitleViolations,
    scoring_violations: scoringViolations,
    mcq_violations: mcqViolations,
    bingju_violations: bingjuViolations,
    yongfa_violations: yongfaViolations,
    raw_pinyin_violations: rawPinyinViolations,
    timing_violations: timingViolations,
    avg_build_ms: Number((globalBuildMsSum / Math.max(1, totalExamsAudited)).toFixed(3)),
    max_build_ms: Number(globalMaxBuildMs.toFixed(3)),
    min_pairwise_listening_diff_pct: Number(minPairwiseListeningAcrossAll.toFixed(2)),
    min_pairwise_reading_diff_pct: Number(minPairwiseReadingAcrossAll.toFixed(2)),
    per_level: perLevelSummary,
    sample_failures: failures,
  };
}

function audit1600Topics(topicsPayload, hsk3Levels) {
  const topics = Array.isArray(topicsPayload?.topics) ? topicsPayload.topics : [];
  const officialHskSet = new Set();
  for (const rows of Object.values(hsk3Levels?.levels || {})) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (Array.isArray(row) && row[0]) officialHskSet.add(String(row[0]));
    }
  }

  const bandCounts = { 'hsk1-2': 0, 'hsk3-4': 0, 'hsk5-6': 0, 'hsk7-9': 0 };
  const tvSet = new Set();
  const tcSet = new Set();
  const coveredHskWords = new Set();

  let duplicateTv = 0;
  let duplicateTc = 0;
  let mechanicalSuffixViolations = 0;
  let topicWordCountViolations = 0;
  let invalidDictWordViolations = 0;
  let yongfaViolations = 0;
  const failures = [];
  const recordFail = (msg) => {
    if (failures.length < 20) failures.push(msg);
  };

  for (let i = 0; i < topics.length; i += 1) {
    const t = topics[i];
    const id = String(t?.id || `idx_${i}`);
    const band = String(t?.b || '');
    const tv = String(t?.tv || '').trim();
    const tc = String(t?.tc || '').trim();
    const d = String(t?.d || '');
    const g = String(t?.g || '');
    const q = String(t?.q || '');

    if (Object.prototype.hasOwnProperty.call(bandCounts, band)) {
      bandCounts[band] += 1;
    } else {
      recordFail(`${id}: unknown band "${band}"`);
    }

    if (!tv || tvSet.has(tv)) {
      duplicateTv += 1;
      recordFail(`${id}: empty or duplicate tv "${tv}"`);
    } else {
      tvSet.add(tv);
    }

    if (!tc || tcSet.has(tc)) {
      duplicateTc += 1;
      recordFail(`${id}: empty or duplicate tc "${tc}"`);
    } else {
      tcSet.add(tc);
    }

    if (MECHANICAL_SUFFIX_RE.test(tv) || MECHANICAL_SUFFIX_RE.test(tc)) {
      mechanicalSuffixViolations += 1;
      recordFail(`${id}: mechanical suffix in tv/tc ("${tv}" / "${tc}")`);
    }

    if ([tv, tc, d, g, q].some((s) => s.includes(FORBIDDEN_YONGFA))) {
      yongfaViolations += 1;
      recordFail(`${id}: contains forbidden 的用法`);
    }

    const words = Array.isArray(t?.w) ? t.w : [];
    const validHskWords = [];
    for (const wRaw of words) {
      const w = String(wRaw || '').trim();
      if (!w) continue;
      const inDict = hasDictWord(w);
      const inHsk = officialHskSet.has(w);
      if (!inDict) {
        invalidDictWordViolations += 1;
        recordFail(`${id}: word "${w}" not found in dictionary`);
      }
      if (inDict && inHsk) {
        validHskWords.push(w);
        coveredHskWords.add(w);
      }
    }
    if (validHskWords.length < 6) {
      topicWordCountViolations += 1;
      recordFail(`${id}: only ${validHskWords.length} valid HSK 3.0 words (< 6)`);
    }
  }

  const hskCoveragePct =
    officialHskSet.size > 0
      ? Number(((coveredHskWords.size / officialHskSet.size) * 100).toFixed(2))
      : 0;

  const exactBandsOk =
    bandCounts['hsk1-2'] === 400 &&
    bandCounts['hsk3-4'] === 400 &&
    bandCounts['hsk5-6'] === 400 &&
    bandCounts['hsk7-9'] === 400;

  const ok =
    topics.length === 1600 &&
    exactBandsOk &&
    tvSet.size === 1600 &&
    tcSet.size === 1600 &&
    duplicateTv === 0 &&
    duplicateTc === 0 &&
    mechanicalSuffixViolations === 0 &&
    topicWordCountViolations === 0 &&
    invalidDictWordViolations === 0 &&
    yongfaViolations === 0 &&
    officialHskSet.size === 10969 &&
    hskCoveragePct >= 98;

  return {
    ok,
    total_topics: topics.length,
    band_counts: bandCounts,
    unique_tv: tvSet.size,
    unique_tc: tcSet.size,
    duplicate_tv: duplicateTv,
    duplicate_tc: duplicateTc,
    mechanical_suffix_violations: mechanicalSuffixViolations,
    topic_word_count_violations: topicWordCountViolations,
    invalid_dict_word_violations: invalidDictWordViolations,
    yongfa_violations: yongfaViolations,
    official_hsk3_total: officialHskSet.size,
    covered_hsk3_words: coveredHskWords.size,
    hsk3_coverage_pct: hskCoveragePct,
    sample_failures: failures,
  };
}

function auditExtensionReleaseZips() {
  const requiredZips = [
    'hanzii-alibaba-extension-v5.0.0.zip',
    'hanzii-alibaba-extension-v4.0.0.zip',
    'hanzii-alibaba-extension-v3.0.0.zip',
    'hanzii-alibaba-extension-v2.0.0.zip',
    'hanzii-alibaba-extension-v1.1.0.zip',
  ];
  const files = {};
  let allOk = true;
  for (const name of requiredZips) {
    const fullPath = path.join(RELEASES_DIR, name);
    const exists = fs.existsSync(fullPath);
    const size = exists ? fs.statSync(fullPath).size : 0;
    const valid = exists && size > 4000;
    files[name] = { exists, size_bytes: size, ok: valid };
    if (!valid) allOk = false;
  }
  return { ok: allOk, files };
}

async function main() {
  const tStart = performance.now();

  // Hydrate full dictionary + HSK 3.0 levels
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

  const corpora = {
    4: readJson(path.join(EXAMS_DIR, 'hsk4_order_corpus.json')),
    5: readJson(path.join(EXAMS_DIR, 'hsk5_corpus.json')),
    6: readJson(path.join(EXAMS_DIR, 'hsk6_corpus.json')),
  };
  const listeningCorpora = {
    listen_123: readJson(path.join(EXAMS_DIR, 'hsk123_listening_corpus.json')),
    listen_456: readJson(path.join(EXAMS_DIR, 'hsk456_listening_corpus.json')),
  };

  const topicsPayload = readJson(path.join(STUDY_DIR, 'topics_1600.json'));

  const hsk600Report = await audit600HskExams(corpora, listeningCorpora);
  const topics1600Report = audit1600Topics(topicsPayload, hsk3Levels);
  const releaseZipsReport = auditExtensionReleaseZips();

  const totalElapsedSec = Number(((performance.now() - tStart) / 1000).toFixed(2));
  const ok = hsk600Report.ok && topics1600Report.ok && releaseZipsReport.ok;

  const report = {
    version: '5.0.0',
    ok,
    total_elapsed_sec: totalElapsedSec,
    hsk_600_exams: hsk600Report,
    topics_1600: topics1600Report,
    release_zips: releaseZipsReport,
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(ok ? 0 : 1);
}

main();
