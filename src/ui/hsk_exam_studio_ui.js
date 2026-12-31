/**
 * Tier 1 (0-Token) — HanCidian v5.0.0 HSK 3.0 Full 3-Skill Exam Studio UI
 * (Pure-Chinese Listening + Reading + Writing Exam Room · 600 Exams · /300 Scale)
 * Pure ES Module · 0 external dependencies · decoupled via hostAdapter (zero import of src/app.js).
 *
 * Exports:
 *  - `renderHskExamStudio(mountEl, hostAdapter = {})` -> `{ setLevel(lv), openExam(lv, no), destroy() }`
 *
 * Key Guarantees:
 *  - Catalog / Library view outside the exam room displays clean Vietnamese guidance for HSK 1..6,
 *    3-skill counts (Nghe + Đọc + Viết), official speeds (0.75x / 0.90x / 1.00x), and /300 scores.
 *  - Inside `.hsk-exam-scope` (Exam Room): 100% Pure Chinese UI & Paper (ZERO Vietnamese text),
 *    ZERO passage titles, Pinyin strictly ON for HSK 1-2 (`exam.has_pinyin === true`) and strictly
 *    OFF for HSK 3-6 (`exam.has_pinyin === false`, no Pinyin/Vietnamese toggle buttons).
 *  - Authentic HSK 3.0 Listening Player (`.hsk-listening-player`) powered by `hsk_audio_engine.js`:
 *    Prelude Music -> Official Level Intro -> Continuous Dual-Voice Male/Female AI Playback
 *    (Xiaoxiao + Yunxi) with live clock, progress bar, phase indicator, auto-highlight & scroll.
 *  - Listening Transcript (`原文`) strictly HIDDEN by default (`hidden`), with toggle button
 *    `📄 显示原文 (Transcript)` / `📄 隐藏原文` + `🔊 重听本题` (`speakSingleListeningQuestion`).
 *  - Exact 300-point Scorecard (`100 / section_question_count` per Listening/Reading item,
 *    4-criteria Writing rubric + anti-gaming warnings, `>= 180/300` pass threshold) persisted via
 *    `saveHskExamAttempt()`, with full audio & timer teardown on leave / reset / `destroy()`.
 */

import {
  HSK3_EXAM_SPECS,
  buildHsk3Exam,
  getHskExamCatalog,
  gradeHsk3Exam,
  loadHskExamHistory,
  saveHskExamAttempt,
} from '../services/hsk3_exam_engine.js';
import {
  createHskListeningSession,
  getHskListeningSpeed,
  pickChineseNeuralVoices,
  speakSingleListeningQuestion,
} from '../services/hsk_audio_engine.js';
import {
  appendStructuredText,
  formatHanziHtml,
  getDisplayPrefs,
} from '../services/display_prefs.js';
import {
  formatScriptText,
  toSimplified,
  toTraditional,
} from '../services/dict_engine.js';

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const HANZI_GLOBAL_RE = /[\u4e00-\u9fff]/g;
const STRUCTURED_PY_SPLIT_RE = /(\{\{py:[^}]+\}\})/g;
const STRUCTURED_PY_SINGLE_RE = /^\{\{py:[^}]+\}\}$/;
const VIET_DIACRITICS_RE = /[ăâđêôơưĂÂĐÊÔƠƯáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵÁÀẢÃẠẮẰẲẴẶẤẦẨẪẬÉÈẺẼẸẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌỐỒỔỖỘỚỜỞỠỢÚÙỦŨỤỨỪỬỮỰÝỲỶỸỴ]/g;
const OPTION_LABELS = Object.freeze(['A', 'B', 'C', 'D']);
const PAGE_SIZE = 20;

const mountedStudioMap = new WeakMap();

const FILTER_DEFS = Object.freeze([
  { id: 'all', label: 'Tất cả' },
  { id: 'unattempted', label: 'Chưa làm' },
  { id: 'attempted', label: 'Đã làm' },
  { id: 'passed', label: 'Đạt' },
]);

const ANTI_GAMING_FLAG_LABELS_CN = Object.freeze({
  EMPTY: '未输入有效作答内容。',
  REPETITION_PASTE_CAP_25: '防作弊检测（A项）：检测到异常重复粘贴片段，书写最高限分 25 / 100。',
  VERBATIM_COPY_CAP_40: '防作弊检测（B项）：原文照抄率超过 75%，缩写最高限分 40 / 100。',
  PARTIAL_COPY_PENALTY_20: '防作弊检测（B项）：原文照抄率处于 50%–75%，扣减 20 分。',
});

const V5_EXAM_STYLE_ID = 'hsk-v5-exam-styles';
const V5_EXAM_STYLE_CSS = `
.hsk-listening-player {
  background: linear-gradient(135deg, rgba(13, 148, 136, 0.14) 0%, var(--hc-surface, #111827) 65%, rgba(245, 158, 11, 0.10) 100%);
  border: 1.5px solid var(--hc-jade-border, rgba(20, 184, 166, 0.45));
  border-radius: 16px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: var(--shadow-sm, 0 2px 10px rgba(0, 0, 0, 0.12));
}
.hsk-listen-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.hsk-listen-voice {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--hc-ink, #f8fafc);
}
.hsk-listen-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.hsk-listen-btn-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.hsk-listen-clock {
  font-size: 13.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--hc-jade-text, #5eead4);
}
.hsk-listen-phase {
  font-size: 13px;
  font-weight: 600;
  color: var(--hc-gold-soft, #fbbf24);
}
.hsk-listen-progress-track {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: var(--hc-surface-2, rgba(255, 255, 255, 0.08));
  border: 1px solid var(--hc-border, rgba(255, 255, 255, 0.12));
  overflow: hidden;
}
.hsk-listen-progress-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--hc-jade, #14b8a6), var(--hc-gold, #f59e0b));
  transition: width 0.25s linear;
}
.hsk-q-card.is-playing-q {
  border-color: var(--hc-gold, #f59e0b);
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.28);
}
.hsk-py-line {
  display: block;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--hc-ink-soft, #94a3b8);
  margin-bottom: 2px;
  font-weight: 500;
}
.hsk-opt-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.hsk-transcript-box {
  margin-top: 10px;
  padding: 11px 13px;
  border-radius: 11px;
  background: var(--hc-surface-2, rgba(15, 23, 42, 0.55));
  border: 1px dashed var(--hc-jade-border, rgba(20, 184, 166, 0.45));
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
  line-height: 1.65;
}
.hsk-transcript-box.hidden,
.hsk-transcript-box[hidden] {
  display: none !important;
}
.hsk-transcript-turn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
.hsk-speaker-tag {
  font-weight: 700;
  color: var(--hc-jade-text, #5eead4);
  white-space: nowrap;
}
.hsk-wo-chip-inner {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.25;
}
.hsk-result-split.is-four-col {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.hsk-listen-practice-panel {
  margin-top: 4px;
  padding: 11px 12px;
  border-radius: 12px;
  background: var(--hc-surface-2, rgba(15, 23, 42, 0.62));
  border: 1px dashed var(--hc-gold-border, rgba(245, 158, 11, 0.45));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.hsk-listen-practice-panel.hidden {
  display: none !important;
}
.hsk-listen-practice-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.hsk-listen-seek-slider,
.hsk-listen-speed-slider {
  flex: 1 1 180px;
  min-width: 140px;
  accent-color: var(--hc-gold, #f59e0b);
  cursor: pointer;
}
.hsk-listen-jump-select {
  background: var(--hc-surface, #0f172a);
  color: var(--hc-ink, #f8fafc);
  border: 1px solid var(--hc-border-strong, #334155);
  border-radius: 9px;
  padding: 5px 10px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}
.hsk-speed-presets {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.hsk-speed-pill {
  border: 1px solid var(--hc-border-strong, #334155);
  background: var(--hc-surface, #0f172a);
  color: var(--hc-ink-soft, #cbd5e1);
  border-radius: 999px;
  padding: 4px 9px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.hsk-speed-pill.active {
  background: var(--hc-gold, #f59e0b);
  border-color: var(--hc-gold, #f59e0b);
  color: #080d18;
}
@media (max-width: 720px) {
  .hsk-result-split.is-four-col {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
`;

function ensureV5ExamStyles(doc) {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
  try {
    if (typeof doc.getElementById === 'function' && doc.getElementById(V5_EXAM_STYLE_ID)) return;
    const styleEl = doc.createElement('style');
    styleEl.id = V5_EXAM_STYLE_ID;
    styleEl.textContent = V5_EXAM_STYLE_CSS;
    doc.head.appendChild(styleEl);
  } catch {
    // Ignore in minimal mock DOMs without doc.head
  }
}

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function setElementHidden(el, shouldHide) {
  if (!el) return;
  const hide = Boolean(shouldHide);
  el.hidden = hide;
  if (hide) {
    if (typeof el.setAttribute === 'function') el.setAttribute('hidden', '');
    el.classList?.add('hidden');
  } else {
    if (typeof el.removeAttribute === 'function') el.removeAttribute('hidden');
    el.classList?.remove('hidden');
  }
}

function countHanzi(text) {
  const m = String(text || '').match(HANZI_GLOBAL_RE);
  return m ? m.length : 0;
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function stripPinyinMarkup(rawText) {
  return String(rawText ?? '').replace(STRUCTURED_PY_SPLIT_RE, '').replace(/\s+/g, ' ').trim();
}

function createCnSpan(doc, simpText, tradText = '', className = '') {
  const simp = String(simpText ?? '');
  const trad = String(tradText || (HANZI_RE.test(simp) ? toTraditional(simp) : simp));
  const span = createEl(doc, 'span', className);
  span.setAttribute('data-cn-simp', simp);
  if (trad !== simp) {
    span.setAttribute('data-cn-trad', trad);
  }
  const mode = getDisplayPrefs().scriptMode;
  span.innerHTML = formatHanziHtml(simp, trad, mode);
  return span;
}

/**
 * Safe structured text appender for exam content.
 * - On HSK 3-6 (`allowPinyin === false`), strips any `{{py:...}}` tokens cleanly.
 * - On HSK 1-2 (`allowPinyin === true`), renders Pinyin safely with `protectPinyin: true` (never blurred).
 */
function appendExamText(doc, containerEl, rawText, opts = {}) {
  const allowPinyin = Boolean(opts.allowPinyin);
  const text = allowPinyin ? String(rawText ?? '') : stripPinyinMarkup(rawText);
  if (!text || !containerEl) return containerEl;

  const enableScriptSwitch = Boolean(opts.enableScriptSwitch);
  const hasToken = allowPinyin && text.includes('{{py:');

  if (!enableScriptSwitch) {
    appendStructuredText(doc, containerEl, text, { protectPinyin: true });
    return containerEl;
  }

  if (!hasToken) {
    if (HANZI_RE.test(text)) {
      containerEl.appendChild(createCnSpan(doc, text, '', opts.cnClass || ''));
    } else {
      appendStructuredText(doc, containerEl, text, { protectPinyin: true });
    }
    return containerEl;
  }

  const parts = text.split(STRUCTURED_PY_SPLIT_RE);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (STRUCTURED_PY_SINGLE_RE.test(part)) {
      appendStructuredText(doc, containerEl, part, { protectPinyin: true });
    } else if (HANZI_RE.test(part)) {
      containerEl.appendChild(createCnSpan(doc, part, '', opts.cnClass || ''));
    } else {
      appendStructuredText(doc, containerEl, part, { protectPinyin: true });
    }
  }
  return containerEl;
}

function appendPinyinLine(doc, containerEl, pyText, allowPinyin) {
  if (!allowPinyin) return;
  const clean = String(pyText || '').trim();
  if (!clean) return;
  containerEl.appendChild(createEl(doc, 'span', 'hsk-py-line', clean));
}

function sanitizeVoiceShortName(rawName, fallback) {
  const s = String(rawName || '').trim();
  if (!s || VIET_DIACRITICS_RE.test(s)) return fallback;
  if (/xiaoxiao/i.test(s)) return 'Xiaoxiao';
  if (/yunxi/i.test(s)) return 'Yunxi';
  if (/xiaoyi/i.test(s)) return 'Xiaoyi';
  if (/yunjian/i.test(s)) return 'Yunjian';
  if (/yunyang/i.test(s)) return 'Yunyang';
  if (/kangkang/i.test(s)) return 'Kangkang';
  if (/ting[-\s]?ting/i.test(s)) return 'Tingting';
  if (/meijia/i.test(s)) return 'Meijia';
  if (/普通话|mandarin/i.test(s)) return '普通话';
  return fallback;
}

function formatPureChineseVoiceLabel(voices) {
  if (voices && voices.hasDistinctPair && voices.female && voices.male) {
    const fName = sanitizeVoiceShortName(voices.female.name, 'Xiaoxiao');
    const mName = sanitizeVoiceShortName(voices.male.name, 'Yunxi');
    return `🎙️ AI双人声（女声 ${fName} · 男声 ${mName}）`;
  }
  return '🎙️ AI双人声（女声 Xiaoxiao · 男声 Yunxi）';
}

function speakerLabelCn(speaker) {
  if (speaker === 'F') return '女声';
  if (speaker === 'M') return '男声';
  if (speaker === 'N') return '播音员';
  return '播放中';
}

function speakerTurnPrefixCn(speaker, isQuestionTurn) {
  if (speaker === 'F') return '女：';
  if (speaker === 'M') return '男：';
  return isQuestionTurn ? '问：' : '播音：';
}

function sectionTitleShortCn(sectionKey) {
  if (sectionKey === 'listening') return '听力';
  if (sectionKey === 'reading') return '阅读';
  if (sectionKey === 'writing') return '书写';
  return '';
}

function phaseStatusCn(lState, readTimes) {
  const phase = lState?.phase || 'idle';
  if (phase === 'prelude') return '开场音乐';
  if (phase === 'intro') return '考试说明';
  if (phase === 'question') {
    const qNo = lState.currentQuestionNum || 1;
    const sp = speakerLabelCn(lState.currentSpeaker);
    const passTag = readTimes > 1 ? ` · 第${lState.currentReadPass || 1}遍` : '';
    return `第 ${qNo} 题 · ${sp}${passTag}`;
  }
  if (phase === 'pause') {
    const qNo = lState.currentQuestionNum || 1;
    const rem = Math.max(0, Math.ceil(Number(lState.pauseRemainingSec) || 0));
    return `第 ${qNo} 题 · 答题停顿（${rem}秒）`;
  }
  if (phase === 'ending') return '听力结束提示';
  if (phase === 'done') return '听力结束';
  return '准备就绪 · 点击“开始听力考试”';
}

function computeGlobalHistoryStats() {
  const history = loadHskExamHistory();
  const attemptedIds = new Set();
  const passedIds = new Set();
  const perLevel = {};

  for (let lv = 1; lv <= 6; lv += 1) {
    perLevel[lv] = { attempted: new Set(), passed: new Set() };
  }

  for (let i = 0; i < history.length; i += 1) {
    const rec = history[i];
    if (!rec || !rec.id) continue;
    attemptedIds.add(rec.id);
    if (rec.passed) passedIds.add(rec.id);
    if (perLevel[rec.level]) {
      perLevel[rec.level].attempted.add(rec.id);
      if (rec.passed) perLevel[rec.level].passed.add(rec.id);
    }
  }

  return {
    totalAttempts: history.length,
    uniqueAttempted: attemptedIds.size,
    uniquePassed: passedIds.size,
    perLevel,
  };
}

function buildWritingFeedbackCn(fb) {
  if (!fb || typeof fb !== 'object') return '';
  if (Array.isArray(fb.flags) && fb.flags.includes('EMPTY')) {
    return '未作答。';
  }
  const parts = [];
  const hz = Number(fb.hanzi_count) || 0;
  parts.push(`汉字数：${hz} 字`);
  if (typeof fb.covered_points === 'number' && typeof fb.total_points === 'number' && fb.total_points > 0) {
    parts.push(`要点/关键词覆盖：${fb.covered_points}/${fb.total_points}`);
  }
  if (typeof fb.copy_8gram_ratio === 'number') {
    parts.push(`原文重合率：${(fb.copy_8gram_ratio * 100).toFixed(1)}%`);
  }
  parts.push(fb.passed ? '评价：达标 ✓' : '评价：建议继续完善结构与关键词覆盖。');
  return parts.join(' · ');
}

/**
 * Mounts the 600-Exam HSK 3.0 3-Skill Studio (Listening + Reading + Writing) inside `mountEl`.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ speakChinese, openWordDetail, recordActivity, showToast, getDisplayPrefs, getTtsProxyUrl }`
 * @returns {{ setLevel: (lv: number) => void, openExam: (lv: number, no: number) => Promise<void>, destroy: () => void } | null}
 */
export function renderHskExamStudio(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;
  ensureV5ExamStyles(doc);

  // Clean up any previous instance on this mountEl
  const prevCtrl = mountedStudioMap.get(mountEl);
  if (prevCtrl && typeof prevCtrl.destroy === 'function') {
    prevCtrl.destroy();
  }

  let destroyed = false;
  let openSeq = 0;

  const state = {
    view: 'catalog', // 'catalog' | 'loading' | 'offline' | 'exam'
    level: 1,
    filter: 'all', // 'all' | 'unattempted' | 'attempted' | 'passed'
    page: 1,
    exam: null,
    activeSection: 'listening', // 'listening' | 'reading' | 'writing'
    currentQuestionId: null,
    playingQuestionId: null,
    answers: {}, // { [q.id]: string }
    graded: null,
    reviewFilter: 'all', // 'all' | 'wrong'
    remainingSeconds: 0,
    timerPaused: false,
    startedAt: 0,
    // HSK 6 Suoxie 2-phase state
    suoxiePhase: 'read', // 'read' | 'write'
    suoxieReadRemainingSec: 600,
    suoxieSourcePeekOpen: false,
    // Listening player state mirror
    voiceLabelCn: '🎙️ AI双人声（女声 Xiaoxiao · 男声 Yunxi）',
    freePracticeMode: false,
    customListeningSpeed: null,
    listeningState: {
      status: 'idle',
      phase: 'idle',
      elapsedSec: 0,
      estimatedTotalSec: 1,
      progressPct: 0,
      currentQuestionIdx: -1,
      currentQuestionNum: null,
      currentReadPass: 0,
      currentSpeaker: null,
      pauseRemainingSec: 0,
    },
    // Offline fallback payload
    offlineError: null,
    pendingOpen: null,
  };

  let timerIntervalId = null;
  let listeningSession = null;
  let singleReplayCtrl = null;

  // Live DOM refs (cleared on each re-render)
  let clockEl = null;
  let pauseBtnEl = null;
  let suoxiePhaseTimerEl = null;
  let navButtonsById = new Map();
  let listeningCardsById = new Map();
  let progressLabelEl = null;
  let listeningTabBtnEl = null;
  let readingTabBtnEl = null;
  let writingTabBtnEl = null;
  let playerVoiceEl = null;
  let playerSpeedBadgeEl = null;
  let playerModeBtnEl = null;
  let playerPracticePanelEl = null;
  let playerSeekSliderEl = null;
  let playerJumpSelectEl = null;
  let playerSpeedSliderEl = null;
  let playerSpeedPillEls = [];
  let playerPlayBtnEl = null;
  let playerStopBtnEl = null;
  let playerClockEl = null;
  let playerPhaseEl = null;
  let playerProgressFillEl = null;

  function stopTimer() {
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function stopSingleReplay() {
    if (singleReplayCtrl) {
      try {
        singleReplayCtrl.stop();
      } catch {
        // ignore
      }
      singleReplayCtrl = null;
    }
  }

  function stopListeningSession() {
    if (listeningSession) {
      try {
        listeningSession.stop();
      } catch {
        // ignore
      }
      listeningSession = null;
    }
    state.playingQuestionId = null;
  }

  function stopAllAudio() {
    stopSingleReplay();
    stopListeningSession();
  }

  function clearExamDomRefs() {
    clockEl = null;
    pauseBtnEl = null;
    suoxiePhaseTimerEl = null;
    navButtonsById = new Map();
    listeningCardsById = new Map();
    progressLabelEl = null;
    listeningTabBtnEl = null;
    readingTabBtnEl = null;
    writingTabBtnEl = null;
    playerVoiceEl = null;
    playerSpeedBadgeEl = null;
    playerModeBtnEl = null;
    playerPracticePanelEl = null;
    playerSeekSliderEl = null;
    playerJumpSelectEl = null;
    playerSpeedSliderEl = null;
    playerSpeedPillEls = [];
    playerPlayBtnEl = null;
    playerStopBtnEl = null;
    playerClockEl = null;
    playerPhaseEl = null;
    playerProgressFillEl = null;
  }

  function isQuestionAnswered(q) {
    const val = state.answers[q.id];
    return typeof val === 'string' && val.trim().length > 0;
  }

  function countAnsweredBySection(sectionKey) {
    if (!state.exam) return 0;
    const list =
      sectionKey === 'listening'
        ? state.exam.listening_questions || []
        : sectionKey === 'reading'
          ? state.exam.reading_questions || []
          : state.exam.writing_questions || [];
    let cnt = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (isQuestionAnswered(list[i])) cnt += 1;
    }
    return cnt;
  }

  function updateNavAndProgress() {
    if (!state.exam) return;
    const lAns = countAnsweredBySection('listening');
    const rAns = countAnsweredBySection('reading');
    const wAns = countAnsweredBySection('writing');
    const totalAns = lAns + rAns + wAns;

    if (progressLabelEl) {
      progressLabelEl.textContent = `已答：${totalAns}/${state.exam.total_questions}`;
    }
    if (listeningTabBtnEl) {
      listeningTabBtnEl.textContent = `一、听力 (${lAns}/${state.exam.listening_count})`;
    }
    if (readingTabBtnEl) {
      readingTabBtnEl.textContent = `二、阅读 (${rAns}/${state.exam.reading_count})`;
    }
    if (writingTabBtnEl) {
      writingTabBtnEl.textContent = `三、书写 (${wAns}/${state.exam.writing_count})`;
    }

    const resultById = new Map();
    if (state.graded && Array.isArray(state.graded.question_results)) {
      for (const r of state.graded.question_results) {
        resultById.set(r.id, r);
      }
    }

    for (const q of state.exam.questions) {
      const btn = navButtonsById.get(q.id);
      if (!btn) continue;
      const res = resultById.get(q.id);
      btn.classList.toggle('is-current', state.currentQuestionId === q.id);
      if (res) {
        btn.classList.remove('is-answered');
        btn.classList.toggle('is-correct', Boolean(res.correct));
        btn.classList.toggle('is-wrong', !res.correct);
      } else {
        btn.classList.remove('is-correct', 'is-wrong');
        btn.classList.toggle('is-answered', isQuestionAnswered(q));
      }
    }
  }

  function updateClockDom() {
    if (clockEl) {
      clockEl.textContent = `⏱ ${formatClock(state.remainingSeconds)}${state.timerPaused ? '（已暂停）' : ''}`;
      clockEl.classList.toggle('is-warn', state.remainingSeconds <= 600 && state.remainingSeconds > 180);
      clockEl.classList.toggle('is-danger', state.remainingSeconds <= 180);
    }
    if (pauseBtnEl) {
      pauseBtnEl.textContent = state.timerPaused ? '▶ 继续' : '⏸ 暂停';
    }
    if (suoxiePhaseTimerEl && state.suoxiePhase === 'read') {
      suoxiePhaseTimerEl.textContent = `⏱ 剩余阅读时间：${formatClock(state.suoxieReadRemainingSec)}`;
    }
  }

  function getActiveListeningSpeed() {
    const official = Number(state.exam?.listening_speed || getHskListeningSpeed(state.exam?.level || 1));
    if (state.freePracticeMode && typeof state.customListeningSpeed === 'number' && Number.isFinite(state.customListeningSpeed)) {
      return Math.max(0.5, Math.min(2.0, state.customListeningSpeed));
    }
    return official;
  }

  function applyFreePracticeSpeed(nextRate) {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(Number(nextRate) * 100) / 100));
    if (!Number.isFinite(clamped)) return;
    state.customListeningSpeed = clamped;
    if (listeningSession && typeof listeningSession.setSpeed === 'function') {
      state.listeningState = listeningSession.setSpeed(clamped);
    }
    syncListeningPlayerDom();
  }

  function toggleFreePracticeMode() {
    state.freePracticeMode = !state.freePracticeMode;
    const official = Number(state.exam?.listening_speed || getHskListeningSpeed(state.exam?.level || 1));
    if (!state.freePracticeMode) {
      state.customListeningSpeed = null;
      if (listeningSession && typeof listeningSession.resetOfficialSpeed === 'function') {
        state.listeningState = listeningSession.resetOfficialSpeed();
      }
    } else if (state.customListeningSpeed === null) {
      state.customListeningSpeed = official;
    }
    syncListeningPlayerDom();
  }

  function syncListeningPlayerDom() {
    const lState = state.listeningState;
    const readTimes = state.exam?.listening_read_times || 1;
    const activeSpeed = getActiveListeningSpeed();
    if (playerVoiceEl) {
      playerVoiceEl.textContent = state.voiceLabelCn;
    }
    if (playerSpeedBadgeEl) {
      playerSpeedBadgeEl.textContent = `语速：${activeSpeed.toFixed(2)}×`;
    }
    if (playerModeBtnEl) {
      playerModeBtnEl.textContent = state.freePracticeMode ? '🔒 返回真实考试模式' : '🔓 退出真实考试模式';
      playerModeBtnEl.classList.toggle('btn-coral-sm', state.freePracticeMode);
      playerModeBtnEl.classList.toggle('btn-surface-sm', !state.freePracticeMode);
    }
    if (playerPracticePanelEl) {
      playerPracticePanelEl.classList.toggle('hidden', !state.freePracticeMode);
    }
    const posVal = Number.isInteger(lState.currentQuestionIdx) && lState.currentQuestionIdx >= 0
      ? lState.currentQuestionIdx + 1
      : 0;
    if (playerSeekSliderEl) {
      playerSeekSliderEl.value = String(posVal);
    }
    if (playerJumpSelectEl) {
      playerJumpSelectEl.value = String(posVal);
    }
    if (playerSpeedSliderEl) {
      playerSpeedSliderEl.value = String(activeSpeed);
    }
    for (const pill of playerSpeedPillEls) {
      const rate = Number(pill.dataset.rate);
      pill.classList.toggle('active', Math.abs(rate - activeSpeed) < 0.02);
    }
    if (playerPlayBtnEl) {
      if (lState.status === 'playing') {
        playerPlayBtnEl.textContent = '⏸ 暂停听力';
      } else if (lState.status === 'paused') {
        playerPlayBtnEl.textContent = '▶ 继续听力';
      } else {
        playerPlayBtnEl.textContent = state.freePracticeMode ? '▶ 开始自由练习' : '▶ 开始听力考试';
      }
    }
    if (playerStopBtnEl) {
      playerStopBtnEl.disabled = lState.status !== 'playing' && lState.status !== 'paused';
    }
    if (playerClockEl) {
      playerClockEl.textContent = `⏱ ${formatClock(lState.elapsedSec)} / ${formatClock(lState.estimatedTotalSec)}`;
    }
    if (playerPhaseEl) {
      playerPhaseEl.textContent = phaseStatusCn(lState, readTimes);
    }
    if (playerProgressFillEl && playerProgressFillEl.style) {
      const pct = Math.max(0, Math.min(100, Number(lState.progressPct) || 0));
      playerProgressFillEl.style.width = `${pct}%`;
    }
  }

  function syncPlayingQuestionHighlight(shouldScroll = false) {
    for (const [qid, cardEl] of listeningCardsById.entries()) {
      const isPlaying = Boolean(state.playingQuestionId && qid === state.playingQuestionId);
      cardEl.classList.toggle('is-playing-q', isPlaying);
      if (isPlaying && shouldScroll && state.activeSection === 'listening') {
        if (typeof cardEl.scrollIntoView === 'function') {
          try {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch {
            // ignore in mock DOM
          }
        }
      }
    }
  }

  function ensureListeningSession() {
    if (!state.exam) return null;
    if (listeningSession) return listeningSession;
    const ttsProxyUrl =
      typeof hostAdapter?.getTtsProxyUrl === 'function' ? hostAdapter.getTtsProxyUrl() : null;

    listeningSession = createHskListeningSession(
      state.exam,
      {
        onTick(lState) {
          if (destroyed) return;
          state.listeningState = { ...lState };
          syncListeningPlayerDom();
        },
        onPhaseChange(_phase, lState) {
          if (destroyed) return;
          state.listeningState = { ...lState };
          if (lState.phase === 'done' || lState.phase === 'idle') {
            state.playingQuestionId = null;
            syncPlayingQuestionHighlight(false);
          }
          syncListeningPlayerDom();
        },
        onQuestionChange(_qIdx, qObj) {
          if (destroyed || !qObj) return;
          state.playingQuestionId = qObj.id;
          state.currentQuestionId = qObj.id;
          syncPlayingQuestionHighlight(true);
          updateNavAndProgress();
        },
        onComplete(lState) {
          if (destroyed) return;
          state.listeningState = { ...lState };
          state.playingQuestionId = null;
          syncPlayingQuestionHighlight(false);
          syncListeningPlayerDom();
        },
        onError() {
          // Audio playback errors are handled gracefully without injecting non-Chinese text into exam room
        },
      },
      {
        ttsProxyUrl,
        speedOverride: state.freePracticeMode ? getActiveListeningSpeed() : undefined,
      },
    );

    state.listeningState = listeningSession.getState();
    return listeningSession;
  }

  function handlePlayPauseListening() {
    if (!state.exam) return;
    stopSingleReplay();
    const session = ensureListeningSession();
    if (!session) return;
    const cur = session.getState();
    if (cur.status === 'playing') {
      state.listeningState = session.pause();
    } else if (cur.status === 'paused') {
      state.listeningState = session.resume();
    } else {
      state.listeningState = session.start();
    }
    syncListeningPlayerDom();
  }

  function handleStopListening() {
    stopSingleReplay();
    if (listeningSession) {
      state.listeningState = listeningSession.stop();
      listeningSession = null;
    } else {
      state.listeningState = {
        ...state.listeningState,
        status: 'stopped',
        phase: 'idle',
        elapsedSec: 0,
        progressPct: 0,
        currentQuestionIdx: -1,
        currentQuestionNum: null,
        currentSpeaker: null,
        pauseRemainingSec: 0,
      };
    }
    state.playingQuestionId = null;
    syncPlayingQuestionHighlight(false);
    syncListeningPlayerDom();
  }

  function replaySingleListeningItem(q, btnEl) {
    if (!state.exam || !q) return;
    if (listeningSession && listeningSession.getState().status === 'playing') {
      state.listeningState = listeningSession.pause();
      syncListeningPlayerDom();
    }
    stopSingleReplay();

    const ttsProxyUrl =
      typeof hostAdapter?.getTtsProxyUrl === 'function' ? hostAdapter.getTtsProxyUrl() : null;
    state.playingQuestionId = q.id;
    syncPlayingQuestionHighlight(false);
    if (btnEl) btnEl.textContent = '🔊 播放中…';

    singleReplayCtrl = speakSingleListeningQuestion(q, state.exam.level, {
      ttsProxyUrl,
      speed: getActiveListeningSpeed(),
      onEnd() {
        if (destroyed) return;
        if (btnEl) btnEl.textContent = '🔊 重听本题';
        if (state.playingQuestionId === q.id) {
          state.playingQuestionId = null;
          syncPlayingQuestionHighlight(false);
        }
      },
      onError() {
        if (destroyed) return;
        if (btnEl) btnEl.textContent = '🔊 重听本题';
      },
    });
  }

  function startExamTimer() {
    stopTimer();
    timerIntervalId = setInterval(() => {
      if (destroyed || state.view !== 'exam' || state.graded || state.timerPaused) return;

      if (state.remainingSeconds > 0) {
        state.remainingSeconds -= 1;
      }

      // Tick HSK 6 Suoxie Phase 1 read timer when currently viewing Writing in Read phase
      if (
        state.exam?.level === 6 &&
        state.activeSection === 'writing' &&
        state.suoxiePhase === 'read'
      ) {
        if (state.suoxieReadRemainingSec > 0) {
          state.suoxieReadRemainingSec -= 1;
        }
        if (state.suoxieReadRemainingSec === 0) {
          state.suoxiePhase = 'write';
          state.suoxieSourcePeekOpen = false;
          renderCurrentView();
          return;
        }
      }

      updateClockDom();

      if (state.remainingSeconds === 0) {
        stopTimer();
        submitCurrentExam();
      }
    }, 1000);
  }

  function submitCurrentExam() {
    if (!state.exam || state.graded) return;
    stopTimer();
    stopAllAudio();

    const exam = state.exam;
    const grade = gradeHsk3Exam(exam, state.answers);
    state.graded = grade;
    state.reviewFilter = 'all';

    const elapsedSec = Math.max(1, Math.round((Date.now() - (state.startedAt || Date.now())) / 1000));
    try {
      saveHskExamAttempt({
        id: exam.id,
        level: exam.level,
        examNo: exam.examNo,
        total_score_100: grade.total_score_100,
        total_score_200: grade.total_score_200,
        total_score_300: grade.total_score_300,
        listening_score_100: grade.listening_score_100,
        reading_score_100: grade.reading_score_100,
        writing_score_100: grade.writing_score_100,
        passed: grade.passed,
        correct_objective: grade.correct_objective,
        total_objective: grade.total_objective,
        duration_seconds: elapsedSec,
      });
    } catch {
      // Storage failure should never crash grading display
    }

    hostAdapter?.recordActivity?.(`hsk${exam.level}_exam_submit`);
    hostAdapter?.showToast?.(
      `${exam.title_cn} · ${grade.total_score_300.toFixed(1)}/300 (${grade.passed ? '合格' : '未达标'})`,
    );

    renderCurrentView();
    if (typeof mountEl.scrollIntoView === 'function') {
      try {
        mountEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {
        // ignore in mock DOM
      }
    }
  }

  function resetCurrentExam() {
    if (!state.exam) return;
    stopAllAudio();
    const spec = HSK3_EXAM_SPECS[state.exam.level];
    state.answers = {};
    state.graded = null;
    state.reviewFilter = 'all';
    state.activeSection = 'listening';
    state.currentQuestionId = state.exam.questions[0]?.id || null;
    state.playingQuestionId = null;
    state.remainingSeconds = (spec?.duration_minutes || state.exam.duration_minutes || 50) * 60;
    state.timerPaused = false;
    state.startedAt = Date.now();
    state.suoxiePhase = 'read';
    state.suoxieReadRemainingSec = (state.exam.read_phase_minutes || 10) * 60;
    state.suoxieSourcePeekOpen = false;
    state.listeningState = {
      status: 'idle',
      phase: 'idle',
      elapsedSec: 0,
      estimatedTotalSec: 1,
      progressPct: 0,
      currentQuestionIdx: -1,
      currentQuestionNum: null,
      currentReadPass: 0,
      currentSpeaker: null,
      pauseRemainingSec: 0,
    };
    ensureListeningSession();
    renderCurrentView();
    startExamTimer();
  }

  // ===========================================================================
  // VIEW 1: 600-EXAM LIBRARY CATALOG (Vietnamese UI outside the exam room)
  // ===========================================================================
  function renderCatalogView(root) {
    const spec = HSK3_EXAM_SPECS[state.level] || HSK3_EXAM_SPECS[1];
    const stats = computeGlobalHistoryStats();
    const fullCatalog = getHskExamCatalog(state.level);
    const levelStat = stats.perLevel[state.level] || { attempted: new Set(), passed: new Set() };

    // Hero
    const hero = createEl(doc, 'div', 'hsk-studio-hero');
    const heroLeft = createEl(doc, 'div', '');
    heroLeft.appendChild(
      createEl(doc, 'span', 'kicker', 'HSK 3.0 · 600 ĐỀ FULL 3 KỸ NĂNG · NGHE + ĐỌC + VIẾT'),
    );
    heroLeft.appendChild(createEl(doc, 'h2', '', 'Phòng Thi Thử 600 Đề HSK 3.0 (Nghe · Đọc · Viết)'));
    heroLeft.appendChild(
      createEl(
        doc,
        'p',
        'muted-sm',
        '6 cấp độ × 100 đề chuẩn kỳ thi HSK 3.0 thật: bên trong phòng thi 100% tiếng Trung, phần Nghe phát nhạc dạo + giọng đọc AI Nam–Nữ đúng tốc độ (0.75x / 0.90x / 1.00x), chấm điểm tự động thang /300.',
      ),
    );
    hero.appendChild(heroLeft);

    const heroStats = createEl(doc, 'div', 'hsk-studio-stats');
    const chipTotal = createEl(doc, 'span', 'hsk-stat-chip');
    chipTotal.appendChild(createEl(doc, 'strong', '', '600'));
    chipTotal.appendChild(doc.createTextNode('Đề 3 Kỹ Năng'));

    const chipDone = createEl(doc, 'span', 'hsk-stat-chip');
    chipDone.appendChild(createEl(doc, 'strong', '', `${stats.uniqueAttempted}/600`));
    chipDone.appendChild(doc.createTextNode('Đã làm'));

    const chipPass = createEl(doc, 'span', 'hsk-stat-chip');
    chipPass.appendChild(createEl(doc, 'strong', '', `${stats.uniquePassed}`));
    chipPass.appendChild(doc.createTextNode('Đạt >= 180/300'));

    heroStats.appendChild(chipTotal);
    heroStats.appendChild(chipDone);
    heroStats.appendChild(chipPass);
    hero.appendChild(heroStats);
    root.appendChild(hero);

    // 6-Level Tabs Bar (HSK 1 .. HSK 6)
    const levelBar = createEl(doc, 'div', 'hsk-level-bar');
    levelBar.setAttribute('role', 'tablist');
    levelBar.setAttribute('aria-label', 'Chọn cấp độ HSK 1 đến HSK 6');

    for (let lv = 1; lv <= 6; lv += 1) {
      const lvSpec = HSK3_EXAM_SPECS[lv];
      const lvSt = stats.perLevel[lv];
      const lvSpeed = getHskListeningSpeed(lv).toFixed(2);
      const tab = createEl(doc, 'button', `hsk-level-tab${lv === state.level ? ' active' : ''}`);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', lv === state.level ? 'true' : 'false');
      tab.dataset.level = String(lv);

      tab.appendChild(createEl(doc, 'span', 'hsk-level-tab-title', lvSpec.code));
      tab.appendChild(
        createEl(
          doc,
          'span',
          'hsk-level-tab-sub',
          `${lvSpec.total_questions} câu · ${lvSpec.duration_minutes}p · ${lvSpeed}x`,
        ),
      );
      tab.appendChild(
        createEl(
          doc,
          'span',
          'hsk-level-tab-sub',
          `${lvSt.attempted.size}/100 · ${lvSt.passed.size} đạt`,
        ),
      );

      tab.addEventListener('click', () => {
        if (state.level === lv) return;
        state.level = lv;
        state.page = 1;
        state.filter = 'all';
        renderCurrentView();
      });
      levelBar.appendChild(tab);
    }
    root.appendChild(levelBar);

    // Active Level Spec Card
    const specBar = createEl(doc, 'div', 'hsk-section-header');
    const specLeft = createEl(doc, 'div', '');
    specLeft.appendChild(createEl(doc, 'h3', '', `${spec.label_vi} — ${spec.title_cn}`));
    specLeft.appendChild(
      createEl(
        doc,
        'div',
        'muted-sm',
        `Nghe ${spec.listening_count} câu (${spec.listening_speed.toFixed(2)}x · ${spec.listening_read_times} lượt) + Đọc ${spec.reading_count} câu + Viết ${spec.writing_count} câu = ${spec.total_questions} câu · ${spec.duration_minutes} phút · Đạt >= 180/300 · ${spec.has_pinyin ? 'Có Pinyin (chuẩn HSK 1–2)' : '0 Pinyin (chuẩn HSK 3–6)'}`,
      ),
    );
    specLeft.appendChild(createEl(doc, 'div', 'muted-sm', spec.sections_summary_vi));
    specBar.appendChild(specLeft);

    const specRight = createEl(doc, 'div', 'hsk-timer-actions');
    specRight.appendChild(
      createEl(
        doc,
        'span',
        'hc-ex-badge hc-ex-badge-gold',
        `Tiến độ ${spec.code}: ${levelStat.attempted.size}/100 đã làm · ${levelStat.passed.size} đạt`,
      ),
    );
    const nextUnattempted = fullCatalog.find((e) => e.attempts === 0) || fullCatalog[0];
    const quickStartBtn = createEl(
      doc,
      'button',
      'btn btn-coral-sm',
      `▶ Vào thi Đề ${String(nextUnattempted.examNo).padStart(2, '0')}`,
    );
    quickStartBtn.type = 'button';
    quickStartBtn.addEventListener('click', () => {
      openExam(state.level, nextUnattempted.examNo);
    });
    specRight.appendChild(quickStartBtn);
    specBar.appendChild(specRight);
    root.appendChild(specBar);

    // Filter Toolbar
    const filteredList = fullCatalog.filter((item) => {
      if (state.filter === 'unattempted') return item.attempts === 0;
      if (state.filter === 'attempted') return item.attempts > 0;
      if (state.filter === 'passed') return item.passed;
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filteredList.length / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;

    const toolbar = createEl(doc, 'div', 'hsk-catalog-toolbar');
    const filterPills = createEl(doc, 'div', 'hc-hsk-pills');
    const counts = {
      all: fullCatalog.length,
      unattempted: fullCatalog.filter((x) => x.attempts === 0).length,
      attempted: fullCatalog.filter((x) => x.attempts > 0).length,
      passed: fullCatalog.filter((x) => x.passed).length,
    };

    for (const f of FILTER_DEFS) {
      const btn = createEl(
        doc,
        'button',
        `hc-hsk-pill${state.filter === f.id ? ' active' : ''}`,
        `${f.label} (${counts[f.id]})`,
      );
      btn.type = 'button';
      btn.dataset.filter = f.id;
      btn.addEventListener('click', () => {
        state.filter = f.id;
        state.page = 1;
        renderCurrentView();
      });
      filterPills.appendChild(btn);
    }
    toolbar.appendChild(filterPills);

    const startIdx = (state.page - 1) * PAGE_SIZE;
    const endIdx = Math.min(filteredList.length, startIdx + PAGE_SIZE);
    toolbar.appendChild(
      createEl(
        doc,
        'span',
        'muted-sm',
        filteredList.length > 0
          ? `Hiển thị ${startIdx + 1}–${endIdx} / ${filteredList.length} đề`
          : 'Không có đề nào khớp bộ lọc hiện tại',
      ),
    );
    root.appendChild(toolbar);

    // 20-Card Grid
    const pageItems = filteredList.slice(startIdx, endIdx);
    if (pageItems.length === 0) {
      const emptyBox = createEl(doc, 'div', 'hsk-offline-notice');
      emptyBox.appendChild(
        createEl(
          doc,
          'p',
          '',
          'Chưa có đề nào trong nhóm lọc này. Bạn có thể chuyển lại mục "Tất cả" để chọn đề mới!',
        ),
      );
      const resetFilterBtn = createEl(doc, 'button', 'btn btn-indigo-sm', 'Xem tất cả 100 đề');
      resetFilterBtn.type = 'button';
      resetFilterBtn.addEventListener('click', () => {
        state.filter = 'all';
        state.page = 1;
        renderCurrentView();
      });
      emptyBox.appendChild(resetFilterBtn);
      root.appendChild(emptyBox);
    } else {
      const grid = createEl(doc, 'div', 'hsk-exam-grid');
      for (const item of pageItems) {
        const cls = item.passed
          ? 'hsk-exam-card is-passed'
          : item.attempts > 0
            ? 'hsk-exam-card is-attempted'
            : 'hsk-exam-card';
        const card = createEl(doc, 'button', cls);
        card.type = 'button';
        card.dataset.examId = item.id;

        const bestScore300 =
          item.best_score_300 !== null && item.best_score_300 !== undefined
            ? item.best_score_300
            : item.best_score_200;

        const top = createEl(doc, 'div', 'hsk-exam-card-top');
        top.appendChild(createEl(doc, 'span', 'hsk-exam-no', `Đề ${String(item.examNo).padStart(2, '0')}`));

        const badgeText = item.passed
          ? `✓ Đạt · ${bestScore300}/300`
          : item.attempts > 0
            ? `${bestScore300}/300`
            : 'Chưa làm';
        top.appendChild(createEl(doc, 'span', 'hsk-exam-badge', badgeText));
        card.appendChild(top);

        card.appendChild(
          createEl(
            doc,
            'div',
            'hsk-exam-meta',
            `Nghe ${item.listening_count} · Đọc ${item.reading_count} · Viết ${item.writing_count} · ${item.duration_minutes}p`,
          ),
        );
        card.appendChild(
          createEl(
            doc,
            'div',
            'hsk-exam-meta',
            item.attempts > 0
              ? `Đã làm ${item.attempts} lần · Cao nhất ${bestScore300}/300`
              : `${spec.code} · Nghe ${spec.listening_speed.toFixed(2)}x · Thang /300`,
          ),
        );

        card.addEventListener('click', () => {
          openExam(item.level, item.examNo);
        });
        grid.appendChild(card);
      }
      root.appendChild(grid);
    }

    // Pagination (5 pages of 20: Đề 01–20 .. Đề 81–100)
    if (totalPages > 1) {
      const pager = createEl(doc, 'div', 'hsk-pager');
      const prevBtn = createEl(doc, 'button', 'hsk-page-btn', '‹ Trước');
      prevBtn.type = 'button';
      prevBtn.disabled = state.page <= 1;
      prevBtn.addEventListener('click', () => {
        if (state.page > 1) {
          state.page -= 1;
          renderCurrentView();
        }
      });
      pager.appendChild(prevBtn);

      for (let p = 1; p <= totalPages; p += 1) {
        const rangeFrom = String((p - 1) * PAGE_SIZE + 1).padStart(2, '0');
        const rangeTo = String(Math.min(filteredList.length, p * PAGE_SIZE)).padStart(2, '0');
        const pLabel = state.filter === 'all' ? `Đề ${rangeFrom}–${rangeTo}` : `Trang ${p}`;
        const pBtn = createEl(
          doc,
          'button',
          `hsk-page-btn${p === state.page ? ' active' : ''}`,
          pLabel,
        );
        pBtn.type = 'button';
        pBtn.addEventListener('click', () => {
          state.page = p;
          renderCurrentView();
        });
        pager.appendChild(pBtn);
      }

      const nextBtn = createEl(doc, 'button', 'hsk-page-btn', 'Sau ›');
      nextBtn.type = 'button';
      nextBtn.disabled = state.page >= totalPages;
      nextBtn.addEventListener('click', () => {
        if (state.page < totalPages) {
          state.page += 1;
          renderCurrentView();
        }
      });
      pager.appendChild(nextBtn);
      root.appendChild(pager);
    }
  }

  // ===========================================================================
  // VIEW 2: LOADING & OFFLINE FALLBACK
  // ===========================================================================
  function renderLoadingView(root) {
    const box = createEl(doc, 'div', 'hsk-q-card');
    const lv = state.pendingOpen?.level || state.level;
    const no = state.pendingOpen?.examNo || 1;
    box.appendChild(
      createEl(
        doc,
        'h3',
        '',
        `⏳ Đang dựng Đề số ${String(no).padStart(2, '0')} · HSK ${lv} (Nghe · Đọc · Viết)...`,
      ),
    );
    box.appendChild(
      createEl(
        doc,
        'p',
        'muted-sm',
        'Đang nạp kho đề thi chuẩn HSK 3.0 3 kỹ năng (100% tiếng Trung trong phòng thi). Vui lòng đợi trong giây lát.',
      ),
    );
    root.appendChild(box);
  }

  function renderOfflineView(root) {
    const err = state.offlineError || {};
    const lv = err.level || state.pendingOpen?.level || state.level;
    const no = state.pendingOpen?.examNo || 1;
    const approxKb = Math.max(50, Math.round((Number(err.requiredBytesApprox) || 400000) / 1024));

    const box = createEl(doc, 'div', 'hsk-offline-notice');
    box.appendChild(
      createEl(
        doc,
        'h3',
        '',
        `📡 Kho ngữ liệu HSK ${lv} (~${approxKb} KB) chưa được lưu đệm ngoại tuyến`,
      ),
    );
    box.appendChild(
      createEl(
        doc,
        'p',
        '',
        `Để mở Đề số ${String(no).padStart(2, '0')} · HSK ${lv}, vui lòng kết nối mạng 1 lần để trình duyệt tải và lưu đệm kho Nghe–Đọc–Viết HSK ${lv} về máy.`,
      ),
    );

    const actions = createEl(doc, 'div', 'hsk-timer-actions');
    if (actions.style) actions.style.marginTop = '12px';

    const retryBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '🔄 Thử tải lại');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => openExam(lv, no));

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← Quay lại danh sách');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      state.view = 'catalog';
      renderCurrentView();
    });

    actions.appendChild(retryBtn);
    actions.appendChild(backBtn);
    box.appendChild(actions);
    root.appendChild(box);
  }

  // ===========================================================================
  // VIEW 3: 100% PURE-CHINESE INTERACTIVE EXAM ROOM (.hsk-exam-room.hsk-exam-scope)
  // ===========================================================================
  function buildTranscriptElement(q, allowPinyin) {
    const box = createEl(doc, 'div', 'hsk-transcript-box hidden');
    box.setAttribute('data-transcript-box', '1');
    setElementHidden(box, true);

    const turns = Array.isArray(q.transcript_turns) ? q.transcript_turns : [];
    for (let i = 0; i < turns.length; i += 1) {
      const turn = turns[i];
      if (!turn || !turn.text) continue;
      const isLastQuestionTurn =
        q.type === 'listening_mc' && i === turns.length - 1 && turn.speaker === 'N';
      const row = createEl(doc, 'div', 'hsk-transcript-turn');
      row.appendChild(
        createEl(doc, 'span', 'hsk-speaker-tag', speakerTurnPrefixCn(turn.speaker, isLastQuestionTurn)),
      );
      const body = createEl(doc, 'div', 'hsk-opt-content');
      appendPinyinLine(doc, body, turn.py, allowPinyin);
      const txt = createEl(doc, 'span', '');
      appendExamText(doc, txt, turn.text, { allowPinyin, enableScriptSwitch: true });
      body.appendChild(txt);
      row.appendChild(body);
      box.appendChild(row);
    }

    return box;
  }

  function renderResultCard(parentEl, exam, grade) {
    const allowPinyin = Boolean(exam.has_pinyin);
    const card = createEl(doc, 'section', 'hsk-result-card');
    const lScore = Number(grade.listening_score_100 || 0);
    const rScore = Number(grade.reading_score_100 || 0);
    const wScore = Number(grade.writing_score_100 || 0);
    const total300 = Number(grade.total_score_300 || 0);
    const lPerQ = Number(grade.listening_points_per_q || 0);
    const rPerQ = Number(grade.reading_points_per_q || 0);

    // Hero
    const hero = createEl(doc, 'div', 'hsk-result-hero');
    const scoreWrap = createEl(doc, 'div', '');
    scoreWrap.appendChild(
      createEl(
        doc,
        'div',
        'kicker',
        `${exam.title_cn} · ${grade.passed ? '🎉 合格（>= 180）' : '💪 未达标（< 180）'}`,
      ),
    );
    scoreWrap.appendChild(
      createEl(doc, 'div', 'hsk-result-score', `总分：${total300.toFixed(1)} / 300`),
    );
    scoreWrap.appendChild(
      createEl(
        doc,
        'div',
        'muted-sm',
        `客观题正确：${grade.correct_objective}/${grade.total_objective} 题 · 合格标准：>= ${exam.pass_score_300 || 180} / 300`,
      ),
    );
    hero.appendChild(scoreWrap);

    const heroActions = createEl(doc, 'div', 'hsk-timer-actions');
    const retryBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '↺ 重新作答');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', resetCurrentExam);
    heroActions.appendChild(retryBtn);

    if (exam.examNo < 100) {
      const nextNo = exam.examNo + 1;
      const nextBtn = createEl(
        doc,
        'button',
        'btn btn-coral-sm',
        `➡ 下一套（第${nextNo}套）`,
      );
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => openExam(exam.level, nextNo));
      heroActions.appendChild(nextBtn);
    }

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← 返回题库');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      stopTimer();
      stopAllAudio();
      state.view = 'catalog';
      renderCurrentView();
    });
    heroActions.appendChild(backBtn);
    hero.appendChild(heroActions);
    card.appendChild(hero);

    // 4 Score Boxes (Listening /100, Reading /100, Writing /100, Total /300)
    const split = createEl(doc, 'div', 'hsk-result-split is-four-col');
    if (split.style) {
      split.style.gridTemplateColumns = 'repeat(auto-fit, minmax(150px, 1fr))';
    }

    const boxL = createEl(doc, 'div', 'hsk-score-box');
    boxL.appendChild(createEl(doc, 'strong', '', `听力：${lScore.toFixed(1)} / 100`));
    boxL.appendChild(
      createEl(
        doc,
        'span',
        '',
        `正确 ${grade.correct_listening}/${grade.total_listening} 题 · 每题 ${lPerQ.toFixed(2)} 分`,
      ),
    );

    const boxR = createEl(doc, 'div', 'hsk-score-box');
    boxR.appendChild(createEl(doc, 'strong', '', `阅读：${rScore.toFixed(1)} / 100`));
    boxR.appendChild(
      createEl(
        doc,
        'span',
        '',
        `正确 ${grade.correct_reading}/${grade.total_reading} 题 · 每题 ${rPerQ.toFixed(2)} 分`,
      ),
    );

    const boxW = createEl(doc, 'div', 'hsk-score-box');
    boxW.appendChild(createEl(doc, 'strong', '', `书写：${wScore.toFixed(1)} / 100`));
    boxW.appendChild(createEl(doc, 'span', '', '书写评分（满分 100 分）'));

    const boxT = createEl(doc, 'div', 'hsk-score-box');
    boxT.appendChild(createEl(doc, 'strong', '', `总分：${total300.toFixed(1)} / 300`));
    boxT.appendChild(
      createEl(doc, 'span', '', grade.passed ? '合格 >= 180 ✓' : '未达标 < 180'),
    );

    split.appendChild(boxL);
    split.appendChild(boxR);
    split.appendChild(boxW);
    split.appendChild(boxT);
    card.appendChild(split);

    // Writing 4-Criteria Rubric Feedback & Anti-Gaming Warnings (100% Pure Chinese)
    if (Array.isArray(grade.writing_feedback) && grade.writing_feedback.length > 0) {
      const wfWrap = createEl(doc, 'div', 'hsk-review-list');
      if (wfWrap.style) wfWrap.style.marginBottom = '14px';
      wfWrap.appendChild(createEl(doc, 'h4', '', '✍️ 书写评分细则（四项标准与防作弊检测）'));

      for (const fb of grade.writing_feedback) {
        const qObj = exam.questions.find((x) => x.id === fb.id);
        const item = createEl(doc, 'div', `hsk-review-item${fb.passed ? '' : ' is-wrong'}`);

        const headLine = createEl(doc, 'div', 'hsk-exam-card-top');
        const taskTypeCn =
          fb.type === 'suoxie' ? '缩写（约400字）' : fb.type === 'essay_80' ? '短文（约80字）' : '看词造句';
        headLine.appendChild(createEl(doc, 'strong', '', `${fb.num}. ${taskTypeCn}`));
        headLine.appendChild(
          createEl(
            doc,
            'span',
            'hc-ex-badge hc-ex-badge-gold',
            `${fb.score_100} / 100 分 · ${fb.hanzi_count || 0} 字`,
          ),
        );
        item.appendChild(headLine);

        if (fb.breakdown && typeof fb.breakdown === 'object') {
          const bd = fb.breakdown;
          const chips = createEl(doc, 'div', 'hc-seed-meta-bar');
          if (fb.type === 'suoxie') {
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `1. 核心要点：${bd.key_points_45 ?? 0}/45`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `2. 字数（320–460）：${bd.length_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `3. 标题与结构：${bd.structure_15 ?? 0}/15`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `4. 连贯与词汇：${bd.flow_diversity_20 ?? 0}/20`));
          } else if (fb.type === 'essay_80') {
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `1. 关键词/要点：${bd.keywords_40 ?? 0}/40`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `2. 字数（70–110）：${bd.length_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `3. 句式与词汇：${bd.clauses_diversity_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `4. 关联词与语法：${bd.grammar_connectors_20 ?? 0}/20`));
          }
          if (typeof fb.copy_8gram_ratio === 'number') {
            chips.appendChild(
              createEl(
                doc,
                'span',
                'hc-ex-badge hc-ex-badge-gold',
                `原文重合率：${(fb.copy_8gram_ratio * 100).toFixed(1)}%`,
              ),
            );
          }
          item.appendChild(chips);
        }

        if (Array.isArray(fb.flags) && fb.flags.length > 0) {
          for (const flag of fb.flags) {
            const warnBox = createEl(doc, 'div', 'hsk-offline-notice');
            if (warnBox.style) {
              warnBox.style.marginTop = '8px';
              warnBox.style.padding = '8px 12px';
            }
            warnBox.textContent = `⚠️ ${ANTI_GAMING_FLAG_LABELS_CN[flag] || '防作弊检测提示'}`;
            item.appendChild(warnBox);
          }
        }

        const summaryCn = buildWritingFeedbackCn(fb);
        if (summaryCn) {
          const fbP = createEl(doc, 'div', '', summaryCn);
          if (fbP.style) fbP.style.marginTop = '6px';
          item.appendChild(fbP);
        }

        const sampleText = qObj?.sample_summary || qObj?.sample_essay || qObj?.sample_answer || '';
        if (sampleText) {
          const toggleSampleBtn = createEl(doc, 'button', 'btn btn-surface-sm', '📖 查看参考范文');
          toggleSampleBtn.type = 'button';
          if (toggleSampleBtn.style) toggleSampleBtn.style.marginTop = '8px';

          const sampleBox = createEl(doc, 'div', 'hsk-passage-box hidden');
          setElementHidden(sampleBox, true);
          appendExamText(doc, sampleBox, sampleText, { allowPinyin, enableScriptSwitch: true });

          toggleSampleBtn.addEventListener('click', () => {
            const nextHidden = !sampleBox.hidden;
            setElementHidden(sampleBox, nextHidden);
            toggleSampleBtn.textContent = nextHidden ? '📖 查看参考范文' : '🙈 隐藏参考范文';
          });
          item.appendChild(toggleSampleBtn);
          item.appendChild(sampleBox);
        }

        wfWrap.appendChild(item);
      }
      card.appendChild(wfWrap);
    }

    // Question-by-question Review Filter & List (100% Pure Chinese)
    const reviewHead = createEl(doc, 'div', 'hsk-catalog-toolbar');
    if (reviewHead.style) reviewHead.style.marginBottom = '10px';
    reviewHead.appendChild(createEl(doc, 'h4', '', '📋 答题详情与参考答案'));

    const reviewPills = createEl(doc, 'div', 'hc-hsk-pills');
    const btnAll = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.reviewFilter === 'all' ? ' active' : ''}`,
      `全部 (${grade.question_results.length})`,
    );
    btnAll.type = 'button';
    const btnWrong = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.reviewFilter === 'wrong' ? ' active' : ''}`,
      `错题 (${grade.wrong_question_ids.length})`,
    );
    btnWrong.type = 'button';

    const reviewList = createEl(doc, 'div', 'hsk-review-list');
    const qById = new Map(exam.questions.map((q) => [q.id, q]));

    function populateReviewList() {
      reviewList.textContent = '';
      btnAll.classList.toggle('active', state.reviewFilter === 'all');
      btnWrong.classList.toggle('active', state.reviewFilter === 'wrong');

      const items =
        state.reviewFilter === 'wrong'
          ? grade.question_results.filter((r) => !r.correct)
          : grade.question_results;

      if (items.length === 0) {
        reviewList.appendChild(
          createEl(doc, 'div', 'hsk-review-item', '🎉 全部正确，没有错题！'),
        );
        return;
      }

      for (const r of items) {
        const qObj = qById.get(r.id);
        const row = createEl(doc, 'div', `hsk-review-item${r.correct ? '' : ' is-wrong'}`);
        const top = createEl(doc, 'div', 'hsk-exam-card-top');
        top.appendChild(
          createEl(
            doc,
            'strong',
            '',
            `${r.num}. ${sectionTitleShortCn(r.section)} — ${r.correct ? '✓ 正确' : '✗ 错误'}`,
          ),
        );
        top.appendChild(createEl(doc, 'span', 'hc-ex-badge', `${r.score_100}/100`));
        row.appendChild(top);

        const ansLine = createEl(doc, 'div', 'muted-sm');
        if (ansLine.style) ansLine.style.marginTop = '4px';
        ansLine.appendChild(doc.createTextNode('您的作答：'));
        appendExamText(doc, ansLine, r.user_answer || '（未作答）', {
          allowPinyin,
          enableScriptSwitch: true,
        });
        ansLine.appendChild(doc.createTextNode(' · 参考答案：'));
        appendExamText(doc, ansLine, r.correct_answer || '（见参考范文）', {
          allowPinyin,
          enableScriptSwitch: true,
        });
        row.appendChild(ansLine);

        if (qObj && qObj.correction) {
          const corrLine = createEl(doc, 'div', '');
          if (corrLine.style) corrLine.style.marginTop = '5px';
          corrLine.appendChild(doc.createTextNode('参考改法：'));
          appendExamText(doc, corrLine, qObj.correction, { allowPinyin: false, enableScriptSwitch: true });
          row.appendChild(corrLine);
        }

        if (qObj && r.section === 'listening') {
          const tools = createEl(doc, 'div', 'hsk-timer-actions');
          if (tools.style) tools.style.marginTop = '8px';

          const replayBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 重听本题');
          replayBtn.type = 'button';
          replayBtn.addEventListener('click', () => replaySingleListeningItem(qObj, replayBtn));

          const trBox = buildTranscriptElement(qObj, allowPinyin);
          const trBtn = createEl(doc, 'button', 'btn btn-surface-sm', '📄 显示原文 (Transcript)');
          trBtn.type = 'button';
          trBtn.addEventListener('click', () => {
            const nextHidden = !trBox.hidden;
            setElementHidden(trBox, nextHidden);
            trBtn.textContent = nextHidden ? '📄 显示原文 (Transcript)' : '📄 隐藏原文';
          });

          tools.appendChild(replayBtn);
          tools.appendChild(trBtn);
          row.appendChild(tools);
          row.appendChild(trBox);
        }

        reviewList.appendChild(row);
      }
    }

    btnAll.addEventListener('click', () => {
      state.reviewFilter = 'all';
      populateReviewList();
    });
    btnWrong.addEventListener('click', () => {
      state.reviewFilter = 'wrong';
      populateReviewList();
    });

    reviewPills.appendChild(btnAll);
    reviewPills.appendChild(btnWrong);
    reviewHead.appendChild(reviewPills);
    card.appendChild(reviewHead);
    card.appendChild(reviewList);
    populateReviewList();

    parentEl.appendChild(card);
  }

  function renderListeningPlayerBar(parentEl, exam) {
    const speed = Number(exam.listening_speed || getHskListeningSpeed(exam.level));
    const readTimes = Number(exam.listening_read_times || 1);

    const player = createEl(doc, 'section', 'hsk-listening-player');
    player.setAttribute('data-listening-player', '1');

    // Row 1: Voice AI Config + Mode Switch + Speed + Read count
    const head = createEl(doc, 'div', 'hsk-listen-head');
    playerVoiceEl = createEl(doc, 'span', 'hsk-listen-voice', state.voiceLabelCn);
    head.appendChild(playerVoiceEl);

    const badges = createEl(doc, 'div', 'hsk-timer-actions');
    playerSpeedBadgeEl = createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', `语速：${getActiveListeningSpeed().toFixed(2)}×`);
    badges.appendChild(playerSpeedBadgeEl);
    badges.appendChild(createEl(doc, 'span', 'hc-ex-badge', `朗读 ${readTimes} 遍`));

    playerModeBtnEl = createEl(
      doc,
      'button',
      `btn ${state.freePracticeMode ? 'btn-coral-sm' : 'btn-surface-sm'}`,
      state.freePracticeMode ? '🔒 返回真实考试模式' : '🔓 退出真实考试模式',
    );
    playerModeBtnEl.type = 'button';
    playerModeBtnEl.setAttribute('data-free-practice-toggle', '1');
    playerModeBtnEl.addEventListener('click', toggleFreePracticeMode);
    badges.appendChild(playerModeBtnEl);

    head.appendChild(badges);
    player.appendChild(head);

    // Row 2: Play/Pause + Stop + Clock + Phase status
    const controls = createEl(doc, 'div', 'hsk-listen-controls');
    const btnGroup = createEl(doc, 'div', 'hsk-listen-btn-group');

    playerPlayBtnEl = createEl(doc, 'button', 'btn btn-coral-sm', '▶ 开始听力考试');
    playerPlayBtnEl.type = 'button';
    playerPlayBtnEl.setAttribute('data-listening-start-btn', '1');
    playerPlayBtnEl.addEventListener('click', handlePlayPauseListening);

    playerStopBtnEl = createEl(doc, 'button', 'btn btn-surface-sm', '⏹ 停止');
    playerStopBtnEl.type = 'button';
    playerStopBtnEl.disabled = true;
    playerStopBtnEl.addEventListener('click', handleStopListening);

    btnGroup.appendChild(playerPlayBtnEl);
    btnGroup.appendChild(playerStopBtnEl);
    controls.appendChild(btnGroup);

    const statusGroup = createEl(doc, 'div', 'hsk-listen-btn-group');
    playerClockEl = createEl(doc, 'span', 'hsk-listen-clock', '⏱ 00:00 / 00:00');
    playerPhaseEl = createEl(doc, 'span', 'hsk-listen-phase', '准备就绪 · 点击“开始听力考试”');
    statusGroup.appendChild(playerClockEl);
    statusGroup.appendChild(playerPhaseEl);
    controls.appendChild(statusGroup);
    player.appendChild(controls);

    // Row 3: Progress Bar
    const track = createEl(doc, 'div', 'hsk-listen-progress-track');
    playerProgressFillEl = createEl(doc, 'div', 'hsk-listen-progress-fill');
    track.appendChild(playerProgressFillEl);
    player.appendChild(track);

    // Row 4: Free-Practice Controls (Position Jump / Seek / Speed 0.5x–2.0x — 100% Pure Chinese)
    const totalListening = (exam.listening_questions || []).length;
    const practicePanel = createEl(
      doc,
      'div',
      `hsk-listen-practice-panel${state.freePracticeMode ? '' : ' hidden'}`,
    );
    practicePanel.setAttribute('data-free-practice-panel', '1');
    playerPracticePanelEl = practicePanel;

    const seekRow = createEl(doc, 'div', 'hsk-listen-practice-row');
    const seekBtns = createEl(doc, 'div', 'hsk-listen-btn-group');

    const prevQBtn = createEl(doc, 'button', 'btn btn-surface-sm', '⏮ 上一题');
    prevQBtn.type = 'button';
    prevQBtn.addEventListener('click', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      const curIdx = state.listeningState.currentQuestionIdx;
      state.listeningState = s.jumpToQuestion(curIdx <= 0 ? -1 : curIdx - 1);
      syncListeningPlayerDom();
    });

    const back5Btn = createEl(doc, 'button', 'btn btn-surface-sm', '⏪ -5秒');
    back5Btn.type = 'button';
    back5Btn.addEventListener('click', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      state.listeningState = s.seekAudioBySeconds(-5);
      syncListeningPlayerDom();
    });

    const fwd5Btn = createEl(doc, 'button', 'btn btn-surface-sm', '⏩ +5秒');
    fwd5Btn.type = 'button';
    fwd5Btn.addEventListener('click', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      state.listeningState = s.seekAudioBySeconds(5);
      syncListeningPlayerDom();
    });

    const nextQBtn = createEl(doc, 'button', 'btn btn-surface-sm', '⏭ 下一题');
    nextQBtn.type = 'button';
    nextQBtn.addEventListener('click', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      const curIdx = state.listeningState.currentQuestionIdx;
      const nextIdx = curIdx < 0 ? 0 : Math.min(totalListening - 1, curIdx + 1);
      state.listeningState = s.jumpToQuestion(nextIdx);
      syncListeningPlayerDom();
    });

    seekBtns.appendChild(prevQBtn);
    seekBtns.appendChild(back5Btn);
    seekBtns.appendChild(fwd5Btn);
    seekBtns.appendChild(nextQBtn);

    const seekSlider = doc.createElement('input');
    seekSlider.type = 'range';
    seekSlider.className = 'hsk-listen-seek-slider';
    seekSlider.min = '0';
    seekSlider.max = String(Math.max(0, totalListening));
    seekSlider.step = '1';
    seekSlider.value = '0';
    seekSlider.setAttribute('aria-label', '音频位置');
    seekSlider.addEventListener('change', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      const v = Number.parseInt(seekSlider.value, 10) || 0;
      state.listeningState = s.jumpToQuestion(v - 1);
      syncListeningPlayerDom();
    });
    playerSeekSliderEl = seekSlider;

    const jumpSelect = doc.createElement('select');
    jumpSelect.className = 'hsk-listen-jump-select';
    jumpSelect.setAttribute('aria-label', '选择题目位置');
    const optIntro = doc.createElement('option');
    optIntro.value = '0';
    optIntro.textContent = '片头（音乐与说明）';
    jumpSelect.appendChild(optIntro);
    for (let i = 0; i < totalListening; i += 1) {
      const lq = exam.listening_questions[i];
      const opt = doc.createElement('option');
      opt.value = String(i + 1);
      opt.textContent = `第 ${lq?.num ?? i + 1} 题`;
      jumpSelect.appendChild(opt);
    }
    jumpSelect.addEventListener('change', () => {
      stopSingleReplay();
      const s = ensureListeningSession();
      if (!s) return;
      const v = Number.parseInt(jumpSelect.value, 10) || 0;
      state.listeningState = s.jumpToQuestion(v - 1);
      syncListeningPlayerDom();
    });
    playerJumpSelectEl = jumpSelect;

    seekRow.appendChild(seekBtns);
    seekRow.appendChild(seekSlider);
    seekRow.appendChild(jumpSelect);
    practicePanel.appendChild(seekRow);

    // Speed Row (0.5x .. 2.0x)
    const speedRow = createEl(doc, 'div', 'hsk-listen-practice-row');
    speedRow.appendChild(createEl(doc, 'span', 'hsk-listen-voice', '⏩ 倍速（0.5×–2.0×）：'));

    const presetsWrap = createEl(doc, 'div', 'hsk-speed-presets');
    playerSpeedPillEls = [];
    const PRESET_RATES = [0.5, 0.75, 0.9, 1.0, 1.25, 1.5, 1.75, 2.0];
    for (const rate of PRESET_RATES) {
      const pBtn = createEl(doc, 'button', 'hsk-speed-pill', `${rate}×`);
      pBtn.type = 'button';
      pBtn.dataset.rate = String(rate);
      pBtn.addEventListener('click', () => applyFreePracticeSpeed(rate));
      presetsWrap.appendChild(pBtn);
      playerSpeedPillEls.push(pBtn);
    }

    const speedSlider = doc.createElement('input');
    speedSlider.type = 'range';
    speedSlider.className = 'hsk-listen-speed-slider';
    speedSlider.min = '0.5';
    speedSlider.max = '2.0';
    speedSlider.step = '0.05';
    speedSlider.value = String(getActiveListeningSpeed());
    speedSlider.setAttribute('aria-label', '播放速度');
    speedSlider.addEventListener('input', () => {
      applyFreePracticeSpeed(Number(speedSlider.value));
    });
    playerSpeedSliderEl = speedSlider;

    speedRow.appendChild(presetsWrap);
    speedRow.appendChild(speedSlider);
    practicePanel.appendChild(speedRow);

    player.appendChild(practicePanel);

    parentEl.appendChild(player);
    syncListeningPlayerDom();
  }

  function renderListeningQuestionCard(parentEl, q, resultMap, allowPinyin) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const isPlaying = Boolean(state.playingQuestionId && state.playingQuestionId === q.id);
    const card = createEl(
      doc,
      'article',
      `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}${isPlaying ? ' is-playing-q' : ''}`,
    );
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;
    listeningCardsById.set(q.id, card);

    // Header: ONLY question number + optional result badge + replay & transcript buttons
    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));

    const headTools = createEl(doc, 'div', 'hsk-timer-actions');
    if (res) {
      headTools.appendChild(
        createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', res.correct ? '✓ 正确' : '✗ 错误'),
      );
    }

    const replayBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 重听本题');
    replayBtn.type = 'button';
    replayBtn.addEventListener('click', () => replaySingleListeningItem(q, replayBtn));
    headTools.appendChild(replayBtn);

    const trBox = buildTranscriptElement(q, allowPinyin);
    const trToggleBtn = createEl(doc, 'button', 'btn btn-surface-sm', '📄 显示原文 (Transcript)');
    trToggleBtn.type = 'button';
    trToggleBtn.setAttribute('data-transcript-toggle', '1');
    trToggleBtn.addEventListener('click', () => {
      const nextHidden = !trBox.hidden;
      setElementHidden(trBox, nextHidden);
      trToggleBtn.textContent = nextHidden ? '📄 显示原文 (Transcript)' : '📄 隐藏原文';
    });
    headTools.appendChild(trToggleBtn);

    headRow.appendChild(headTools);
    card.appendChild(headRow);

    // True/False statement printed on real HSK paper (audio speaks the stimulus, statement is judged 对/错)
    if (q.type === 'listening_tf' && (q.question_cn || q.prompt)) {
      const stmtWrap = createEl(doc, 'div', '');
      if (stmtWrap.style) {
        stmtWrap.style.marginTop = '8px';
        stmtWrap.style.lineHeight = '1.65';
      }
      appendPinyinLine(doc, stmtWrap, q.prompt_py || q.question_py, allowPinyin);
      const stmtTxt = createEl(doc, 'div', '');
      appendExamText(doc, stmtTxt, q.question_cn || q.prompt, {
        allowPinyin,
        enableScriptSwitch: true,
      });
      stmtWrap.appendChild(stmtTxt);
      card.appendChild(stmtWrap);
    }

    // Options (对/错 or A/B/C/D)
    const opts = Array.isArray(q.options) ? q.options : [];
    const optsPy = allowPinyin && Array.isArray(q.options_py) ? q.options_py : null;
    const needsSingleCol =
      q.type !== 'listening_tf' && opts.some((o) => String(o || '').length > 18);
    const optList = createEl(doc, 'div', `hsk-opt-list${needsSingleCol ? ' is-single-col' : ''}`);
    const optButtons = [];

    opts.forEach((optText, idx) => {
      const val = String(optText ?? '');
      const btn = createEl(doc, 'button', 'hsk-opt-btn');
      btn.type = 'button';
      btn.dataset.val = val;

      const labelText = q.type === 'listening_tf' ? (idx === 0 ? '✓' : '✗') : `${OPTION_LABELS[idx] || idx + 1}.`;
      btn.appendChild(createEl(doc, 'span', 'v3-opt-letter', labelText));

      const contentWrap = createEl(doc, 'span', 'hsk-opt-content');
      if (optsPy && optsPy[idx]) {
        appendPinyinLine(doc, contentWrap, optsPy[idx], true);
      }
      const textSpan = createEl(doc, 'span', '');
      appendExamText(doc, textSpan, val, { allowPinyin, enableScriptSwitch: true });
      contentWrap.appendChild(textSpan);
      btn.appendChild(contentWrap);

      const userPicked = state.answers[q.id] || '';
      if (state.graded) {
        btn.disabled = true;
        if (val === q.answer) btn.classList.add('correct');
        else if (val === userPicked && val !== q.answer) btn.classList.add('wrong');
      } else if (userPicked === val) {
        btn.classList.add('selected');
      }

      btn.addEventListener('click', () => {
        if (state.graded) return;
        state.answers[q.id] = val;
        state.currentQuestionId = q.id;
        for (const b of optButtons) {
          b.classList.toggle('selected', b === btn);
        }
        updateNavAndProgress();
      });

      optButtons.push(btn);
      optList.appendChild(btn);
    });

    card.appendChild(optList);

    // Default-hidden Transcript box (原文)
    card.appendChild(trBox);

    if (res && !res.correct) {
      const ansNote = createEl(doc, 'div', 'hsk-review-item is-wrong');
      if (ansNote.style) ansNote.style.marginTop = '10px';
      ansNote.appendChild(doc.createTextNode('参考答案：'));
      appendExamText(doc, ansNote, q.answer || '', { allowPinyin, enableScriptSwitch: true });
      card.appendChild(ansNote);
    }

    parentEl.appendChild(card);
  }

  function renderReadingMcqCard(parentEl, q, resultMap, allowPinyin) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    // Header: ONLY question number (+ result badge after submit) — ZERO Vietnamese, ZERO topic tags
    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));
    if (res) {
      headRow.appendChild(
        createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', res.correct ? '✓ 正确' : '✗ 错误'),
      );
    }
    card.appendChild(headRow);

    // Question Body by Reading type (100% Pure Chinese, ZERO passage titles)
    if (q.type === 'order_abc' && q.sentences && typeof q.sentences === 'object') {
      const box = createEl(doc, 'div', 'hsk-passage-box');
      for (const letter of ['A', 'B', 'C']) {
        if (!q.sentences[letter]) continue;
        const line = createEl(doc, 'div', '');
        line.appendChild(createEl(doc, 'strong', '', `${letter}. `));
        appendExamText(doc, line, q.sentences[letter], { allowPinyin: false, enableScriptSwitch: true });
        box.appendChild(line);
      }
      card.appendChild(box);
    } else {
      // Single-question passage (when NOT shared via q.passage_id)
      if (!q.passage_id && (q.passage_text || q.passage)) {
        const box = createEl(doc, 'div', 'hsk-passage-box');
        appendPinyinLine(doc, box, q.passage_py, allowPinyin);
        const pTxt = createEl(doc, 'div', '');
        appendExamText(doc, pTxt, q.passage_text || q.passage, {
          allowPinyin,
          enableScriptSwitch: true,
        });
        box.appendChild(pTxt);
        card.appendChild(box);
      }

      if (q.prompt) {
        const promptEl = createEl(doc, 'div', '');
        if (promptEl.style) {
          promptEl.style.marginTop = '8px';
          promptEl.style.whiteSpace = 'pre-wrap';
          promptEl.style.lineHeight = '1.65';
        }
        appendPinyinLine(doc, promptEl, q.prompt_py, allowPinyin);
        const prTxt = createEl(doc, 'div', '');
        appendExamText(doc, prTxt, q.prompt, { allowPinyin, enableScriptSwitch: true });
        promptEl.appendChild(prTxt);
        card.appendChild(promptEl);
      }
    }

    // Options grid
    const opts = Array.isArray(q.options) ? q.options : [];
    const optsPy = allowPinyin && Array.isArray(q.options_py) ? q.options_py : null;
    const needsSingleCol =
      q.type === 'bingju' ||
      q.type === 'gap_sentence' ||
      q.type === 'gist_reading' ||
      opts.some((o) => String(o || '').length > 22);
    const optList = createEl(doc, 'div', `hsk-opt-list${needsSingleCol ? ' is-single-col' : ''}`);
    const optButtons = [];

    opts.forEach((optText, idx) => {
      const val = String(optText ?? '');
      const btn = createEl(doc, 'button', 'hsk-opt-btn');
      btn.type = 'button';
      btn.dataset.val = val;

      btn.appendChild(createEl(doc, 'span', 'v3-opt-letter', `${OPTION_LABELS[idx] || idx + 1}.`));
      const contentWrap = createEl(doc, 'span', 'hsk-opt-content');
      if (optsPy && optsPy[idx]) {
        appendPinyinLine(doc, contentWrap, optsPy[idx], true);
      }
      const textSpan = createEl(doc, 'span', '');
      appendExamText(doc, textSpan, val, { allowPinyin, enableScriptSwitch: true });
      contentWrap.appendChild(textSpan);
      btn.appendChild(contentWrap);

      const userPicked = state.answers[q.id] || '';
      if (state.graded) {
        btn.disabled = true;
        if (val === q.answer) btn.classList.add('correct');
        else if (val === userPicked && val !== q.answer) btn.classList.add('wrong');
      } else if (userPicked === val) {
        btn.classList.add('selected');
      }

      btn.addEventListener('click', () => {
        if (state.graded) return;
        state.answers[q.id] = val;
        state.currentQuestionId = q.id;
        for (const b of optButtons) {
          b.classList.toggle('selected', b === btn);
        }
        updateNavAndProgress();
      });

      optButtons.push(btn);
      optList.appendChild(btn);
    });

    card.appendChild(optList);

    if (res && (!res.correct || q.correction)) {
      const expEl = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (expEl.style) expEl.style.marginTop = '10px';
      expEl.appendChild(doc.createTextNode('参考答案：'));
      appendExamText(doc, expEl, q.answer || '', { allowPinyin, enableScriptSwitch: true });
      if (q.correction) {
        expEl.appendChild(doc.createTextNode(' · 参考改法：'));
        appendExamText(doc, expEl, q.correction, { allowPinyin: false, enableScriptSwitch: true });
      }
      card.appendChild(expEl);
    }

    parentEl.appendChild(card);
  }

  function renderWordOrderCard(parentEl, q, resultMap, allowPinyin) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));
    if (res) {
      headRow.appendChild(
        createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', res.correct ? '✓ 正确' : '✗ 错误'),
      );
    }
    card.appendChild(headRow);

    const tokens = Array.isArray(q.tokens) ? q.tokens : [];
    const tokensPy = allowPinyin && Array.isArray(q.tokens_py) ? q.tokens_py : null;
    let pickedIndices = [];

    const tray = createEl(doc, 'div', 'wo-tray');
    if (tray.style) tray.style.marginTop = '10px';
    const bank = createEl(doc, 'div', 'wo-bank');
    if (bank.style) bank.style.marginTop = '8px';

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'hsk-writing-area';
    if (input.style) {
      input.style.minHeight = '44px';
      input.style.marginTop = '8px';
    }
    input.value = state.answers[q.id] || '';
    input.placeholder = '点击上方词语或直接输入完整句子…';
    input.disabled = Boolean(state.graded);

    const tools = createEl(doc, 'div', 'hsk-timer-actions');
    if (tools.style) tools.style.marginTop = '8px';
    const undoBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↶ 撤销');
    undoBtn.type = 'button';
    undoBtn.disabled = Boolean(state.graded);
    const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ 重置');
    clearBtn.type = 'button';
    clearBtn.disabled = Boolean(state.graded);
    tools.appendChild(undoBtn);
    tools.appendChild(clearBtn);

    function appendChipContent(chip, tokIdx) {
      const inner = createEl(doc, 'span', 'hsk-wo-chip-inner');
      if (tokensPy && tokensPy[tokIdx]) {
        appendPinyinLine(doc, inner, tokensPy[tokIdx], true);
      }
      inner.appendChild(createCnSpan(doc, tokens[tokIdx], '', ''));
      chip.appendChild(inner);
    }

    function syncTokensDom() {
      tray.textContent = '';
      if (pickedIndices.length === 0) {
        tray.appendChild(createEl(doc, 'span', 'wo-placeholder', '请依次点击下方词语连词成句…'));
      } else {
        pickedIndices.forEach((tokIdx, pos) => {
          const chip = createEl(doc, 'button', 'wo-chip in-tray');
          chip.type = 'button';
          chip.disabled = Boolean(state.graded);
          appendChipContent(chip, tokIdx);
          chip.addEventListener('click', () => {
            if (state.graded) return;
            pickedIndices.splice(pos, 1);
            const built = pickedIndices.map((i) => tokens[i]).join('');
            input.value = built;
            state.answers[q.id] = built;
            state.currentQuestionId = q.id;
            syncTokensDom();
            updateNavAndProgress();
          });
          tray.appendChild(chip);
        });
      }

      bank.textContent = '';
      tokens.forEach((_tok, tokIdx) => {
        const used = pickedIndices.includes(tokIdx);
        const chip = createEl(doc, 'button', used ? 'wo-chip used' : 'wo-chip');
        chip.type = 'button';
        chip.disabled = used || Boolean(state.graded);
        appendChipContent(chip, tokIdx);
        chip.addEventListener('click', () => {
          if (state.graded || pickedIndices.includes(tokIdx)) return;
          pickedIndices.push(tokIdx);
          const built = pickedIndices.map((i) => tokens[i]).join('');
          input.value = built;
          state.answers[q.id] = built;
          state.currentQuestionId = q.id;
          syncTokensDom();
          updateNavAndProgress();
        });
        bank.appendChild(chip);
      });
    }

    undoBtn.addEventListener('click', () => {
      if (state.graded || pickedIndices.length === 0) return;
      pickedIndices.pop();
      const built = pickedIndices.map((i) => tokens[i]).join('');
      input.value = built;
      state.answers[q.id] = built;
      syncTokensDom();
      updateNavAndProgress();
    });

    clearBtn.addEventListener('click', () => {
      if (state.graded) return;
      pickedIndices = [];
      input.value = '';
      state.answers[q.id] = '';
      syncTokensDom();
      updateNavAndProgress();
    });

    input.addEventListener('input', () => {
      state.answers[q.id] = input.value;
      state.currentQuestionId = q.id;
      updateNavAndProgress();
    });

    syncTokensDom();

    card.appendChild(tray);
    card.appendChild(bank);
    card.appendChild(input);
    card.appendChild(tools);

    if (res) {
      const exp = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (exp.style) exp.style.marginTop = '10px';
      exp.appendChild(doc.createTextNode(res.correct ? '✓ 正确 · 参考答案：' : '✗ 参考答案：'));
      appendExamText(doc, exp, q.answer || '', { allowPinyin, enableScriptSwitch: true });
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderShortHanziWriteCard(parentEl, q, resultMap, allowPinyin) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));

    const badges = createEl(doc, 'div', 'hsk-timer-actions');
    if (allowPinyin && (q.target_pinyin || q.pinyin)) {
      badges.appendChild(
        createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', `拼音：${q.target_pinyin || q.pinyin}`),
      );
    }
    if (res) {
      badges.appendChild(
        createEl(doc, 'span', 'hc-ex-badge', res.correct ? '✓ 正确' : '✗ 错误'),
      );
    }
    headRow.appendChild(badges);
    card.appendChild(headRow);

    const promptEl = createEl(doc, 'div', '');
    if (promptEl.style) {
      promptEl.style.marginTop = '8px';
      promptEl.style.whiteSpace = 'pre-wrap';
      promptEl.style.lineHeight = '1.65';
    }
    appendExamText(doc, promptEl, q.prompt || '', { allowPinyin, enableScriptSwitch: true });
    card.appendChild(promptEl);

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'hsk-writing-area';
    if (input.style) {
      input.style.minHeight = '46px';
      input.style.marginTop = '10px';
    }
    input.value = state.answers[q.id] || '';
    input.placeholder = `请输入汉字（${q.char_count || 1}字）…`;
    input.disabled = Boolean(state.graded);

    const meta = createEl(doc, 'div', 'hsk-writing-meta');
    const counter = createEl(doc, 'span', 'hsk-char-counter', '');
    const updateCounter = () => {
      const n = countHanzi(input.value);
      counter.textContent = `已输入：${n} / ${q.char_count || 1} 字`;
    };
    updateCounter();
    meta.appendChild(counter);

    input.addEventListener('input', () => {
      state.answers[q.id] = input.value;
      state.currentQuestionId = q.id;
      updateCounter();
      updateNavAndProgress();
    });

    card.appendChild(input);
    card.appendChild(meta);

    if (res) {
      const exp = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (exp.style) exp.style.marginTop = '10px';
      exp.appendChild(doc.createTextNode(res.correct ? '✓ 正确 · 参考答案：' : '✗ 参考答案：'));
      appendExamText(doc, exp, q.answer || '', { allowPinyin, enableScriptSwitch: true });
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderKeywordSentenceCard(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));
    const kwChip = createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold');
    kwChip.appendChild(doc.createTextNode('词语：'));
    kwChip.appendChild(createCnSpan(doc, q.required_keyword || '', '', ''));
    headRow.appendChild(kwChip);
    card.appendChild(headRow);

    const promptEl = createEl(doc, 'div', '');
    if (promptEl.style) {
      promptEl.style.marginTop = '8px';
      promptEl.style.lineHeight = '1.65';
    }
    appendExamText(doc, promptEl, q.prompt || '', { allowPinyin: false, enableScriptSwitch: true });
    card.appendChild(promptEl);

    const area = doc.createElement('textarea');
    area.className = 'hsk-writing-area';
    if (area.style) {
      area.style.minHeight = '92px';
      area.style.marginTop = '10px';
    }
    area.rows = 3;
    area.value = state.answers[q.id] || '';
    area.placeholder = `请用“${q.required_keyword || ''}”写一个完整的句子（不少于${q.min_hanzi || 8}个汉字）…`;
    area.disabled = Boolean(state.graded);

    const meta = createEl(doc, 'div', 'hsk-writing-meta');
    const counter = createEl(doc, 'span', 'hsk-char-counter', '');
    const kwStatus = createEl(doc, 'span', 'hc-ex-badge', '');

    const updateLive = () => {
      const n = countHanzi(area.value);
      const simpVal = toSimplified(area.value);
      const kwSimp = toSimplified(q.required_keyword || '');
      const hasKw = Boolean(kwSimp && simpVal.includes(kwSimp));
      counter.textContent = `字数：${n}（不少于 ${q.min_hanzi || 8} 字）`;
      kwStatus.textContent = hasKw
        ? `✓ 已包含“${q.required_keyword}”`
        : `待包含“${q.required_keyword}”`;
    };
    updateLive();

    area.addEventListener('input', () => {
      state.answers[q.id] = area.value;
      state.currentQuestionId = q.id;
      updateLive();
      updateNavAndProgress();
    });

    meta.appendChild(counter);
    meta.appendChild(kwStatus);
    card.appendChild(area);
    card.appendChild(meta);

    if (res) {
      const exp = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (exp.style) exp.style.marginTop = '10px';
      exp.appendChild(doc.createTextNode(`得分：${res.score_100}/100`));
      if (q.sample_answer) {
        exp.appendChild(doc.createTextNode(' · 参考例句：'));
        appendExamText(doc, exp, q.sample_answer, { allowPinyin: false, enableScriptSwitch: true });
      }
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderEssay80Card(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));
    headRow.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', '约80字（70–110字）'));
    card.appendChild(headRow);

    const promptCnText = q.prompt_cn || q.prompt || '';
    if (promptCnText) {
      const cnBox = createEl(doc, 'div', 'hsk-passage-box');
      appendExamText(doc, cnBox, promptCnText, { allowPinyin: false, enableScriptSwitch: true });
      card.appendChild(cnBox);
    }

    // Live required keywords tracker
    const kwChips = [];
    if (Array.isArray(q.keywords_5) && q.keywords_5.length > 0) {
      const kwBar = createEl(doc, 'div', 'hc-seed-meta-bar');
      kwBar.appendChild(createEl(doc, 'span', 'muted-sm', '必用词语：'));
      for (const kw of q.keywords_5) {
        const chip = createEl(doc, 'span', 'hc-ex-badge');
        chip.appendChild(createCnSpan(doc, kw, '', ''));
        kwBar.appendChild(chip);
        kwChips.push({ kw: toSimplified(kw), raw: kw, el: chip });
      }
      card.appendChild(kwBar);
    }

    const area = doc.createElement('textarea');
    area.className = 'hsk-writing-area';
    if (area.style) area.style.marginTop = '10px';
    area.rows = 6;
    area.value = state.answers[q.id] || '';
    area.placeholder = '请写一段80字左右的短文（推荐 70–110 字）…';
    area.disabled = Boolean(state.graded);

    const meta = createEl(doc, 'div', 'hsk-writing-meta');
    const counter = createEl(doc, 'span', 'hsk-char-counter', '');
    const statusSpan = createEl(doc, 'span', '', '');

    const updateLive = () => {
      const n = countHanzi(area.value);
      const simpVal = toSimplified(area.value);
      let hitCount = 0;
      for (const k of kwChips) {
        const hit = simpVal.includes(k.kw);
        if (hit) hitCount += 1;
        k.el.classList.toggle('hc-ex-badge-gold', !hit);
        k.el.textContent = `${hit ? '✓ ' : ''}${formatScriptText(k.raw, '', getDisplayPrefs().scriptMode)}`;
      }
      counter.textContent = `字数：${n} / 80（推荐 70–110 字）`;
      if (n < 70) statusSpan.textContent = `还差约 ${70 - n} 字`;
      else if (n <= 110) statusSpan.textContent = '✓ 字数符合要求';
      else statusSpan.textContent = '略超推荐字数（> 110字）';
      if (kwChips.length > 0) {
        statusSpan.textContent += ` · 关键词 ${hitCount}/${kwChips.length}`;
      }
    };
    updateLive();

    area.addEventListener('input', () => {
      state.answers[q.id] = area.value;
      state.currentQuestionId = q.id;
      updateLive();
      updateNavAndProgress();
    });

    meta.appendChild(counter);
    meta.appendChild(statusSpan);
    card.appendChild(area);
    card.appendChild(meta);

    if (res) {
      const exp = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (exp.style) exp.style.marginTop = '10px';
      exp.textContent = `书写得分：${res.score_100} / 100`;
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderSuoxieCard(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `${q.num}`));
    headRow.appendChild(
      createEl(
        doc,
        'span',
        'hc-ex-badge hc-ex-badge-gold',
        state.suoxiePhase === 'read' ? '第一阶段：阅读原文（10分钟）' : '第二阶段：缩写（35分钟）',
      ),
    );
    card.appendChild(headRow);

    const promptEl = createEl(doc, 'div', 'muted-sm');
    if (promptEl.style) promptEl.style.marginTop = '6px';
    appendExamText(doc, promptEl, q.prompt || '', { allowPinyin: false, enableScriptSwitch: true });
    card.appendChild(promptEl);

    const sourceChars = countHanzi(q.source_text || '');

    if (state.suoxiePhase === 'read' && !state.graded) {
      const phaseBar = createEl(doc, 'div', 'hc-ex-pinyin-bar');
      if (phaseBar.style) phaseBar.style.marginTop = '10px';
      suoxiePhaseTimerEl = createEl(
        doc,
        'span',
        'hsk-char-counter',
        `⏱ 剩余阅读时间：${formatClock(state.suoxieReadRemainingSec)}`,
      );
      phaseBar.appendChild(suoxiePhaseTimerEl);

      const toWriteBtn = createEl(doc, 'button', 'btn btn-coral-sm', '✍️ 隐藏原文，开始缩写 →');
      toWriteBtn.type = 'button';
      toWriteBtn.addEventListener('click', () => {
        state.suoxiePhase = 'write';
        state.suoxieSourcePeekOpen = false;
        renderCurrentView();
      });
      phaseBar.appendChild(toWriteBtn);
      card.appendChild(phaseBar);

      // Source narrative text WITHOUT any title (pure HSK 6 format)
      const srcBox = createEl(doc, 'div', 'hsk-passage-box');
      appendExamText(doc, srcBox, q.source_text || '', { allowPinyin: false, enableScriptSwitch: true });
      card.appendChild(srcBox);

      const bottomNext = createEl(
        doc,
        'button',
        'btn btn-coral',
        '✍️ 阅读完毕 — 隐藏原文并开始缩写（约400字）',
      );
      bottomNext.type = 'button';
      if (bottomNext.style) bottomNext.style.marginTop = '8px';
      bottomNext.addEventListener('click', () => {
        state.suoxiePhase = 'write';
        state.suoxieSourcePeekOpen = false;
        renderCurrentView();
      });
      card.appendChild(bottomNext);
    } else {
      const maskBox = createEl(doc, 'div', 'hsk-passage-masked');
      if (maskBox.style) maskBox.style.marginTop = '10px';
      maskBox.appendChild(
        createEl(doc, 'div', '', `🔒 原文（${sourceChars} 字）已按 HSK 6 缩写规定隐藏。`),
      );
      const peekBtn = createEl(
        doc,
        'button',
        'btn btn-surface-sm',
        state.suoxieSourcePeekOpen ? '🙈 隐藏原文' : '👁 查看原文（练习模式）',
      );
      peekBtn.type = 'button';
      if (peekBtn.style) peekBtn.style.marginTop = '8px';
      peekBtn.addEventListener('click', () => {
        state.suoxieSourcePeekOpen = !state.suoxieSourcePeekOpen;
        renderCurrentView();
      });
      maskBox.appendChild(peekBtn);
      card.appendChild(maskBox);

      if (state.suoxieSourcePeekOpen) {
        const peekBox = createEl(doc, 'div', 'hsk-passage-box');
        appendExamText(doc, peekBox, q.source_text || '', { allowPinyin: false, enableScriptSwitch: true });
        card.appendChild(peekBox);
      }

      const area = doc.createElement('textarea');
      area.className = 'hsk-writing-area';
      if (area.style) {
        area.style.minHeight = '240px';
        area.style.marginTop = '12px';
      }
      area.rows = 12;
      area.value = state.answers[q.id] || '';
      area.placeholder =
        '第一行：自拟短文标题（不加句号）\n第二行起：请用自己的语言将原文缩写成400字左右的短文（推荐 320–460 字，分2–3段）…';
      area.disabled = Boolean(state.graded);

      const meta = createEl(doc, 'div', 'hsk-writing-meta');
      const counter = createEl(doc, 'span', 'hsk-char-counter', '');
      const statusSpan = createEl(doc, 'span', '', '');

      const updateLive = () => {
        const n = countHanzi(area.value);
        counter.textContent = `字数：${n} / 400（推荐 320–460 字）`;
        if (n < 320) statusSpan.textContent = `还差约 ${320 - n} 字`;
        else if (n <= 460) statusSpan.textContent = '✓ 字数符合缩写要求';
        else statusSpan.textContent = `略超推荐字数（${n} > 460）`;
      };
      updateLive();

      area.addEventListener('input', () => {
        state.answers[q.id] = area.value;
        state.currentQuestionId = q.id;
        updateLive();
        updateNavAndProgress();
      });

      meta.appendChild(counter);
      meta.appendChild(statusSpan);
      card.appendChild(area);
      card.appendChild(meta);
    }

    if (res) {
      const exp = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      if (exp.style) exp.style.marginTop = '10px';
      exp.textContent = `缩写得分：${res.score_100} / 100`;
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderExamRoomView(root) {
    const exam = state.exam;
    if (!exam) return;
    const allowPinyin = Boolean(exam.has_pinyin);

    const room = createEl(doc, 'div', 'hsk-exam-room hsk-exam-scope');
    room.setAttribute('data-hsk-level', String(exam.level));
    room.setAttribute('data-has-pinyin', allowPinyin ? '1' : '0');
    root.appendChild(room);

    // 1. Sticky Top Timer & Controls Bar (100% Pure Chinese — ZERO Pinyin/Vietnamese toggles!)
    const timerBar = createEl(doc, 'div', 'hsk-timer-bar');
    const leftGroup = createEl(doc, 'div', 'hsk-timer-left');

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← 返回题库');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      stopTimer();
      stopAllAudio();
      state.view = 'catalog';
      renderCurrentView();
    });

    const examTitleEl = createEl(doc, 'strong', '', exam.title_cn);
    clockEl = createEl(doc, 'span', 'hsk-timer-clock', `⏱ ${formatClock(state.remainingSeconds)}`);

    pauseBtnEl = createEl(
      doc,
      'button',
      'btn btn-surface-sm',
      state.timerPaused ? '▶ 继续' : '⏸ 暂停',
    );
    pauseBtnEl.type = 'button';
    pauseBtnEl.disabled = Boolean(state.graded);
    pauseBtnEl.addEventListener('click', () => {
      if (state.graded) return;
      state.timerPaused = !state.timerPaused;
      updateClockDom();
    });

    leftGroup.appendChild(backBtn);
    leftGroup.appendChild(examTitleEl);
    leftGroup.appendChild(clockEl);
    leftGroup.appendChild(pauseBtnEl);

    const rightGroup = createEl(doc, 'div', 'hsk-timer-actions');
    const topSubmitBtn = createEl(
      doc,
      'button',
      'btn btn-coral-sm',
      state.graded ? '↺ 重新作答' : '✓ 交卷评分',
    );
    topSubmitBtn.type = 'button';
    topSubmitBtn.setAttribute('data-submit-exam-btn', '1');
    topSubmitBtn.addEventListener('click', () => {
      if (state.graded) resetCurrentExam();
      else submitCurrentExam();
    });
    rightGroup.appendChild(topSubmitBtn);

    timerBar.appendChild(leftGroup);
    timerBar.appendChild(rightGroup);
    room.appendChild(timerBar);
    updateClockDom();

    // 2. Exam 2-Column Layout
    const layout = createEl(doc, 'div', 'hsk-exam-layout');
    const mainCol = createEl(doc, 'div', 'hsk-exam-main');
    const sideCol = createEl(doc, 'aside', 'hsk-exam-sidebar');
    layout.appendChild(mainCol);
    layout.appendChild(sideCol);
    room.appendChild(layout);

    // 2a. Scorecard at top of mainCol when graded
    const resultMap = new Map();
    if (state.graded) {
      for (const r of state.graded.question_results || []) {
        resultMap.set(r.id, r);
      }
      renderResultCard(mainCol, exam, state.graded);
    }

    // 2b. 3-Skill Section Switcher (一、听力 / 二、阅读 / 三、书写)
    const sectionNav = createEl(doc, 'div', 'hc-studio-subnav');

    listeningTabBtnEl = createEl(
      doc,
      'button',
      `hc-subnav-btn${state.activeSection === 'listening' ? ' active' : ''}`,
      `一、听力 (0/${exam.listening_count})`,
    );
    listeningTabBtnEl.type = 'button';
    listeningTabBtnEl.dataset.section = 'listening';
    listeningTabBtnEl.addEventListener('click', () => {
      if (state.activeSection === 'listening') return;
      state.activeSection = 'listening';
      renderCurrentView();
    });

    readingTabBtnEl = createEl(
      doc,
      'button',
      `hc-subnav-btn${state.activeSection === 'reading' ? ' active' : ''}`,
      `二、阅读 (0/${exam.reading_count})`,
    );
    readingTabBtnEl.type = 'button';
    readingTabBtnEl.dataset.section = 'reading';
    readingTabBtnEl.addEventListener('click', () => {
      if (state.activeSection === 'reading') return;
      state.activeSection = 'reading';
      renderCurrentView();
    });

    writingTabBtnEl = createEl(
      doc,
      'button',
      `hc-subnav-btn${state.activeSection === 'writing' ? ' active' : ''}`,
      `三、书写 (0/${exam.writing_count})`,
    );
    writingTabBtnEl.type = 'button';
    writingTabBtnEl.dataset.section = 'writing';
    writingTabBtnEl.addEventListener('click', () => {
      if (state.activeSection === 'writing') return;
      state.activeSection = 'writing';
      renderCurrentView();
    });

    sectionNav.appendChild(listeningTabBtnEl);
    sectionNav.appendChild(readingTabBtnEl);
    sectionNav.appendChild(writingTabBtnEl);
    mainCol.appendChild(sectionNav);

    // 2c. Listening Player Bar at top of 一、听力 tab
    if (state.activeSection === 'listening') {
      renderListeningPlayerBar(mainCol, exam);
    }

    // 2d. Render Questions for active section (Part headers in pure Chinese + shared passage deduplication without titles)
    const visibleQs =
      state.activeSection === 'listening'
        ? exam.listening_questions || []
        : state.activeSection === 'reading'
          ? exam.reading_questions || []
          : exam.writing_questions || [];
    let lastPartKey = '';
    let lastPassageId = '';

    for (let i = 0; i < visibleQs.length; i += 1) {
      const q = visibleQs[i];
      const partKey = `${q.section}:${q.part}`;
      if (partKey !== lastPartKey) {
        lastPartKey = partKey;
        const secHead = createEl(doc, 'div', 'hsk-section-header');
        secHead.appendChild(createEl(doc, 'h3', '', q.part_title_cn || `第${q.part}部分`));
        if (q.part_instruction_cn) {
          secHead.appendChild(createEl(doc, 'span', 'hc-ex-badge', q.part_instruction_cn));
        }
        mainCol.appendChild(secHead);
      }

      // Render shared reading passage ONCE when multiple questions share `q.passage_id` (ZERO title!)
      if (q.section === 'reading' && q.passage_id && (q.passage_text || q.passage) && q.passage_id !== lastPassageId) {
        lastPassageId = q.passage_id;
        const pCard = createEl(doc, 'div', 'hsk-q-card');
        const pBox = createEl(doc, 'div', 'hsk-passage-box');
        if (pBox.style) pBox.style.margin = '0';
        appendExamText(doc, pBox, q.passage_text || q.passage, {
          allowPinyin,
          enableScriptSwitch: true,
        });
        pCard.appendChild(pBox);

        // HSK 6 Part 3 gap_sentence A–E pool (100% pure Chinese)
        if (q.type === 'gap_sentence' && q.gap_pool_5 && typeof q.gap_pool_5 === 'object') {
          const poolBox = createEl(doc, 'div', 'hsk-passage-box');
          if (poolBox.style) {
            poolBox.style.fontSize = '14px';
            poolBox.style.lineHeight = '1.65';
            poolBox.style.marginTop = '10px';
          }
          for (const key of ['A', 'B', 'C', 'D', 'E']) {
            if (!q.gap_pool_5[key]) continue;
            const ln = createEl(doc, 'div', '');
            ln.appendChild(createEl(doc, 'strong', '', `${key}. `));
            appendExamText(doc, ln, q.gap_pool_5[key], { allowPinyin: false, enableScriptSwitch: true });
            poolBox.appendChild(ln);
          }
          pCard.appendChild(poolBox);
        }

        mainCol.appendChild(pCard);
      }

      if (q.section === 'listening') {
        renderListeningQuestionCard(mainCol, q, state.graded ? resultMap : null, allowPinyin);
      } else if (q.section === 'reading') {
        renderReadingMcqCard(mainCol, q, state.graded ? resultMap : null, allowPinyin);
      } else if (q.type === 'word_order') {
        renderWordOrderCard(mainCol, q, state.graded ? resultMap : null, allowPinyin);
      } else if (q.type === 'hanzi_write' || q.type === 'fill_hanzi_context') {
        renderShortHanziWriteCard(mainCol, q, state.graded ? resultMap : null, allowPinyin);
      } else if (q.type === 'keyword_sentence') {
        renderKeywordSentenceCard(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'essay_80') {
        renderEssay80Card(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'suoxie') {
        renderSuoxieCard(mainCol, q, state.graded ? resultMap : null);
      } else {
        renderReadingMcqCard(mainCol, q, state.graded ? resultMap : null, allowPinyin);
      }
    }

    // Bottom Navigation & Submit Bar (100% Pure Chinese)
    const bottomBar = createEl(doc, 'div', 'hsk-catalog-toolbar');
    if (bottomBar.style) {
      bottomBar.style.marginTop = '8px';
      bottomBar.style.paddingBottom = '24px';
    }

    const navStepWrap = createEl(doc, 'div', 'hsk-timer-actions');
    if (state.activeSection === 'listening') {
      const toReadingBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '二、阅读 →');
      toReadingBtn.type = 'button';
      toReadingBtn.addEventListener('click', () => {
        state.activeSection = 'reading';
        renderCurrentView();
        try {
          mountEl.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        } catch {
          // ignore
        }
      });
      navStepWrap.appendChild(toReadingBtn);
    } else if (state.activeSection === 'reading') {
      const backListenBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← 一、听力');
      backListenBtn.type = 'button';
      backListenBtn.addEventListener('click', () => {
        state.activeSection = 'listening';
        renderCurrentView();
      });
      const toWritingBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '三、书写 →');
      toWritingBtn.type = 'button';
      toWritingBtn.addEventListener('click', () => {
        state.activeSection = 'writing';
        renderCurrentView();
        try {
          mountEl.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        } catch {
          // ignore
        }
      });
      navStepWrap.appendChild(backListenBtn);
      navStepWrap.appendChild(toWritingBtn);
    } else {
      const backReadBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← 二、阅读');
      backReadBtn.type = 'button';
      backReadBtn.addEventListener('click', () => {
        state.activeSection = 'reading';
        renderCurrentView();
      });
      navStepWrap.appendChild(backReadBtn);
    }
    bottomBar.appendChild(navStepWrap);

    if (!state.graded) {
      const bottomSubmitBtn = createEl(doc, 'button', 'btn btn-coral', '✓ 交卷评分');
      bottomSubmitBtn.type = 'button';
      bottomSubmitBtn.addEventListener('click', submitCurrentExam);
      bottomBar.appendChild(bottomSubmitBtn);
    }
    mainCol.appendChild(bottomBar);

    // 2e. Sidebar Answer Sheet (`答题卡`) — 100% Pure Chinese
    sideCol.appendChild(createEl(doc, 'strong', '', '答题卡'));
    progressLabelEl = createEl(doc, 'div', 'muted-sm', `已答：0/${exam.total_questions}`);
    sideCol.appendChild(progressLabelEl);

    const buildNavSection = (labelCn, qList) => {
      sideCol.appendChild(createEl(doc, 'div', 'muted-sm', labelCn));
      const grid = createEl(doc, 'div', 'question-nav-grid');
      for (const q of qList) {
        const nb = createEl(doc, 'button', 'qnav-btn', String(q.num));
        nb.type = 'button';
        nb.dataset.qid = q.id;
        nb.title = `第 ${q.num} 题`;
        nb.addEventListener('click', () => {
          state.currentQuestionId = q.id;
          if (state.activeSection !== q.section) {
            state.activeSection = q.section;
            renderCurrentView();
          } else {
            updateNavAndProgress();
          }
          const targetEl = doc.getElementById?.(`hsk-q-${q.id}`);
          if (targetEl && typeof targetEl.scrollIntoView === 'function') {
            try {
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } catch {
              // ignore
            }
          }
        });
        navButtonsById.set(q.id, nb);
        grid.appendChild(nb);
      }
      sideCol.appendChild(grid);
    };

    buildNavSection(`一、听力 (${exam.listening_count})`, exam.listening_questions || []);
    buildNavSection(`二、阅读 (${exam.reading_count})`, exam.reading_questions || []);
    buildNavSection(`三、书写 (${exam.writing_count})`, exam.writing_questions || []);

    const sideActionBtn = createEl(
      doc,
      'button',
      state.graded ? 'btn btn-indigo-sm' : 'btn btn-coral',
      state.graded ? '↺ 重新作答' : '✓ 交卷评分',
    );
    sideActionBtn.type = 'button';
    if (sideActionBtn.style) sideActionBtn.style.width = '100%';
    sideActionBtn.addEventListener('click', () => {
      if (state.graded) resetCurrentExam();
      else submitCurrentExam();
    });
    sideCol.appendChild(sideActionBtn);

    updateNavAndProgress();
    syncPlayingQuestionHighlight(false);
  }

  // ===========================================================================
  // MASTER RENDER DISPATCHER & PUBLIC CONTROLLER API
  // ===========================================================================
  function renderCurrentView() {
    if (destroyed) return;
    clearExamDomRefs();
    mountEl.textContent = '';

    const studioRoot = createEl(doc, 'div', 'hsk-exam-studio');
    mountEl.appendChild(studioRoot);

    if (state.view === 'catalog') {
      renderCatalogView(studioRoot);
    } else if (state.view === 'loading') {
      renderLoadingView(studioRoot);
    } else if (state.view === 'offline') {
      renderOfflineView(studioRoot);
    } else if (state.view === 'exam') {
      renderExamRoomView(studioRoot);
    }
  }

  function setLevel(lv) {
    const parsed = Math.max(1, Math.min(6, Number(lv) || 1));
    stopTimer();
    stopAllAudio();
    state.level = parsed;
    state.page = 1;
    state.filter = 'all';
    state.view = 'catalog';
    state.exam = null;
    state.graded = null;
    renderCurrentView();
  }

  async function openExam(lv, no) {
    const level = Math.max(1, Math.min(6, Number(lv) || state.level || 1));
    const examNo = Math.max(1, Math.min(100, Number(no) || 1));
    const seq = ++openSeq;

    stopTimer();
    stopAllAudio();
    state.level = level;
    state.pendingOpen = { level, examNo };
    state.offlineError = null;
    state.view = 'loading';
    renderCurrentView();

    try {
      const res = await buildHsk3Exam(level, examNo);
      if (destroyed || seq !== openSeq) return;

      if (!res || !res.ok || !res.exam) {
        state.offlineError = res || { error: 'OFFLINE_CORPUS_NOT_CACHED', level };
        state.view = 'offline';
        renderCurrentView();
        return;
      }

      const exam = res.exam;
      state.exam = exam;
      state.answers = {};
      state.graded = null;
      state.reviewFilter = 'all';
      state.activeSection = 'listening';
      state.currentQuestionId = exam.questions[0]?.id || null;
      state.playingQuestionId = null;
      state.remainingSeconds = (exam.duration_minutes || 50) * 60;
      state.timerPaused = false;
      state.startedAt = Date.now();
      state.suoxiePhase = 'read';
      state.suoxieReadRemainingSec = (exam.read_phase_minutes || 10) * 60;
      state.suoxieSourcePeekOpen = false;
      state.voiceLabelCn = '🎙️ AI双人声（女声 Xiaoxiao · 男声 Yunxi）';
      state.listeningState = {
        status: 'idle',
        phase: 'idle',
        elapsedSec: 0,
        estimatedTotalSec: 1,
        progressPct: 0,
        currentQuestionIdx: -1,
        currentQuestionNum: null,
        currentReadPass: 0,
        currentSpeaker: null,
        pauseRemainingSec: 0,
      };
      ensureListeningSession();
      state.view = 'exam';
      renderCurrentView();
      startExamTimer();

      // Detect neural Chinese voices asynchronously without blocking exam entry
      pickChineseNeuralVoices(800)
        .then((voices) => {
          if (destroyed || seq !== openSeq || state.view !== 'exam') return;
          state.voiceLabelCn = formatPureChineseVoiceLabel(voices);
          syncListeningPlayerDom();
        })
        .catch(() => {
          // Keep default pure-Chinese voice label
        });
    } catch {
      if (destroyed || seq !== openSeq) return;
      state.offlineError = { error: 'OFFLINE_CORPUS_NOT_CACHED', level };
      state.view = 'offline';
      renderCurrentView();
    }
  }

  function destroy() {
    destroyed = true;
    stopTimer();
    stopAllAudio();
    clearExamDomRefs();
    if (mountedStudioMap.get(mountEl) === controller) {
      mountedStudioMap.delete(mountEl);
    }
  }

  const controller = {
    setLevel,
    openExam,
    destroy,
  };

  mountedStudioMap.set(mountEl, controller);
  renderCurrentView();
  return controller;
}
