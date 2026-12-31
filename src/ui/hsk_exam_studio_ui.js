/**
 * Tier 1 (0-Token) — HanCidian v4.0.0 HSK 3.0 600-Exam Reading & Writing Studio UI
 * Pure ES Module · 0 external dependencies · decoupled via hostAdapter (no app bootstrap dependency).
 *
 * Exports:
 *  - `renderHskExamStudio(mountEl, hostAdapter = {})` -> `{ setLevel(lv), openExam(lv, no), destroy() }`
 *
 * Features:
 *  - 600-Exam Library (HSK 1..6 × 100 Reading & Writing exams, ZERO Listening sections)
 *    with 20/page pagination, status filters (Tất cả / Chưa làm / Đã làm / Đạt), and history stats.
 *  - Interactive Exam Room (`.hsk-exam-scope`) with countdown timer (pause/resume),
 *    dedicated `👁 Ẩn/Hiện Pinyin đề thi` toggle synced via `toggleHideExercisePinyin()`
 *    + `bindClickToPeek()`, `.question-nav-grid`, full Reading & Writing question types
 *    (MCQ, A-B-C ordering, Cloze, Gap-Sentence A-E, Bingju, Word-Order chips + direct input,
 *    Hanzi write, HSK 4 keyword sentence, HSK 5 80-char essay with live keyword hits,
 *    and HSK 6 2-phase 缩写: 10m Read source -> 35m Hidden-Source Write ~400 chars).
 *  - Graceful offline handling for `OFFLINE_CORPUS_NOT_CACHED` (HSK 4-6).
 *  - Instant offline anti-gaming grading via `gradeHsk3Exam()`, history persistence via
 *    `saveHskExamAttempt()`, 4-criteria writing breakdown, anti-gaming flags & sample essays.
 *  - 100% structured rendering via `appendStructuredText()` (0 raw `{{py:...}}`, 0-XSS).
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
  appendStructuredText,
  bindClickToPeek,
  formatHanziHtml,
  getDisplayPrefs,
  subscribeDisplayPrefs,
  toggleHideExercisePinyin,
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
const OPTION_LABELS = Object.freeze(['A', 'B', 'C', 'D']);
const PAGE_SIZE = 20;

const mountedStudioMap = new WeakMap();

const FILTER_DEFS = Object.freeze([
  { id: 'all', label: 'Tất cả' },
  { id: 'unattempted', label: 'Chưa làm' },
  { id: 'attempted', label: 'Đã làm' },
  { id: 'passed', label: 'Đạt' },
]);

const ANTI_GAMING_FLAG_LABELS = Object.freeze({
  EMPTY: 'Chưa có nội dung bài viết.',
  REPETITION_PASTE_CAP_25: 'Cảnh báo chống gian lận (Cổng A): Phát hiện dán lặp cụm câu bất thường — điểm viết bị áp trần tối đa 25/100.',
  VERBATIM_COPY_CAP_40: 'Cảnh báo chống gian lận (Cổng B): Tỷ lệ chép nguyên văn bài gốc vượt 75% — điểm 缩写 bị áp trần tối đa 40/100.',
  PARTIAL_COPY_PENALTY_20: 'Cảnh báo sao chép một phần (Cổng B): Chép nhiều đoạn dài từ bài gốc (50–75%) — bị trừ 20 điểm.',
});

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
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

function readCurrentPrefs(hostAdapter) {
  if (typeof hostAdapter?.getDisplayPrefs === 'function') {
    const p = hostAdapter.getDisplayPrefs();
    if (p && typeof p === 'object') return p;
  }
  return getDisplayPrefs();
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
 * Safe structured renderer: parses `{{py:...}}` through `appendStructuredText()` (0-XSS)
 * and optionally marks Hanzi segments with `[data-cn-simp]` for live script switching.
 */
function appendExamText(doc, containerEl, rawText, opts = {}) {
  const text = String(rawText ?? '');
  if (!text || !containerEl) return containerEl;

  const protectPinyin = Boolean(opts.protectPinyin);
  const enableScriptSwitch = Boolean(opts.enableScriptSwitch);
  const hasToken = text.includes('{{py:');

  if (!enableScriptSwitch) {
    appendStructuredText(doc, containerEl, text, { protectPinyin });
    return containerEl;
  }

  if (!hasToken) {
    if (HANZI_RE.test(text)) {
      containerEl.appendChild(createCnSpan(doc, text, '', opts.cnClass || ''));
    } else {
      appendStructuredText(doc, containerEl, text, { protectPinyin });
    }
    return containerEl;
  }

  const parts = text.split(STRUCTURED_PY_SPLIT_RE);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (STRUCTURED_PY_SINGLE_RE.test(part)) {
      appendStructuredText(doc, containerEl, part, { protectPinyin });
    } else if (HANZI_RE.test(part)) {
      containerEl.appendChild(createCnSpan(doc, part, '', opts.cnClass || ''));
    } else {
      appendStructuredText(doc, containerEl, part, { protectPinyin });
    }
  }
  return containerEl;
}

function stripPinyinForSpeech(rawText) {
  return String(rawText || '').replace(STRUCTURED_PY_SPLIT_RE, '').replace(/\s+/g, ' ').trim();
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

/**
 * Mounts the 600-Exam HSK 3.0 Reading & Writing Studio inside `mountEl`.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ speakChinese, openWordDetail, recordActivity, showToast, getDisplayPrefs }`
 * @returns {{ setLevel: (lv: number) => void, openExam: (lv: number, no: number) => Promise<void>, destroy: () => void } | null}
 */
export function renderHskExamStudio(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;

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
    activeSection: 'reading', // 'reading' | 'writing'
    currentQuestionId: null,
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
    // Offline fallback payload
    offlineError: null,
    pendingOpen: null,
  };

  let timerIntervalId = null;
  let unsubPrefs = null;
  let unbindPeek = null;
  let activeExamScopeEl = null;
  let activePinyinBtn = null;
  let clockEl = null;
  let pauseBtnEl = null;
  let suoxiePhaseTimerEl = null;
  let navButtonsById = new Map();
  let progressLabelEl = null;
  let readingTabBtnEl = null;
  let writingTabBtnEl = null;

  function stopTimer() {
    if (timerIntervalId !== null) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function clearExamScopeBindings() {
    if (typeof unbindPeek === 'function') {
      try {
        unbindPeek();
      } catch {
        // ignore
      }
      unbindPeek = null;
    }
    activeExamScopeEl = null;
    activePinyinBtn = null;
    clockEl = null;
    pauseBtnEl = null;
    suoxiePhaseTimerEl = null;
    navButtonsById = new Map();
    progressLabelEl = null;
    readingTabBtnEl = null;
    writingTabBtnEl = null;
  }

  function syncExercisePinyinUi(prefs) {
    const activePrefs = prefs || readCurrentPrefs(hostAdapter);
    const hideEx = Boolean(activePrefs.hideExercisePinyin);
    if (activeExamScopeEl) {
      activeExamScopeEl.classList.toggle('exercise-hide-pinyin', hideEx);
    }
    if (activePinyinBtn) {
      activePinyinBtn.classList.toggle('active', hideEx);
      activePinyinBtn.setAttribute('aria-pressed', hideEx ? 'true' : 'false');
      activePinyinBtn.textContent = hideEx ? '👁 Hiện Pinyin đề thi' : '👁 Ẩn Pinyin đề thi';
    }
  }

  unsubPrefs = subscribeDisplayPrefs((prefs) => {
    syncExercisePinyinUi(prefs);
  });

  function isQuestionAnswered(q) {
    const val = state.answers[q.id];
    return typeof val === 'string' && val.trim().length > 0;
  }

  function countAnsweredBySection(sectionKey) {
    if (!state.exam) return 0;
    const list = sectionKey === 'reading' ? state.exam.reading_questions : state.exam.writing_questions;
    let cnt = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (isQuestionAnswered(list[i])) cnt += 1;
    }
    return cnt;
  }

  function updateNavAndProgress() {
    if (!state.exam) return;
    const rAns = countAnsweredBySection('reading');
    const wAns = countAnsweredBySection('writing');
    const totalAns = rAns + wAns;

    if (progressLabelEl) {
      progressLabelEl.textContent = `Đã làm: ${totalAns}/${state.exam.total_questions} câu`;
    }
    if (readingTabBtnEl) {
      readingTabBtnEl.textContent = `📖 Phần 1: Đọc hiểu (${rAns}/${state.exam.reading_count})`;
    }
    if (writingTabBtnEl) {
      writingTabBtnEl.textContent = `✍️ Phần 2: Viết (${wAns}/${state.exam.writing_count})`;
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
      clockEl.textContent = `⏱ ${formatClock(state.remainingSeconds)}${state.timerPaused ? ' (Tạm dừng)' : ''}`;
      clockEl.classList.toggle('is-warn', state.remainingSeconds <= 600 && state.remainingSeconds > 180);
      clockEl.classList.toggle('is-danger', state.remainingSeconds <= 180);
    }
    if (pauseBtnEl) {
      pauseBtnEl.textContent = state.timerPaused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
    }
    if (suoxiePhaseTimerEl && state.suoxiePhase === 'read') {
      suoxiePhaseTimerEl.textContent = `⏱ Thời gian đọc bài gốc còn lại: ${formatClock(state.suoxieReadRemainingSec)}`;
    }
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
          hostAdapter?.showToast?.('Hết 10 phút đọc bài gốc — chuyển sang Pha 2: Viết tóm tắt 缩写 (ẩn bài gốc)!');
          renderCurrentView();
          return;
        }
      }

      updateClockDom();

      if (state.remainingSeconds === 0) {
        stopTimer();
        hostAdapter?.showToast?.('Đã hết giờ làm bài — hệ thống tự động nộp và chấm điểm ngay!');
        submitCurrentExam();
      }
    }, 1000);
  }

  function submitCurrentExam() {
    if (!state.exam || state.graded) return;
    stopTimer();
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
      grade.passed
        ? `🎉 Chúc mừng! Bạn đạt ${grade.total_score_200}/200 (Đọc ${grade.reading_score_100} + Viết ${grade.writing_score_100}) — ĐẠT chuẩn ${exam.code}!`
        : `Đã chấm xong: ${grade.total_score_200}/200 (Đọc ${grade.reading_score_100} + Viết ${grade.writing_score_100}) — xem giải thích chi tiết bên dưới.`,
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
    const spec = HSK3_EXAM_SPECS[state.exam.level];
    state.answers = {};
    state.graded = null;
    state.reviewFilter = 'all';
    state.activeSection = 'reading';
    state.currentQuestionId = state.exam.questions[0]?.id || null;
    state.remainingSeconds = (spec?.duration_minutes || state.exam.duration_minutes || 40) * 60;
    state.timerPaused = false;
    state.startedAt = Date.now();
    state.suoxiePhase = 'read';
    state.suoxieReadRemainingSec = (state.exam.read_phase_minutes || 10) * 60;
    state.suoxieSourcePeekOpen = false;
    renderCurrentView();
    startExamTimer();
  }

  // ===========================================================================
  // VIEW 1: 600-EXAM LIBRARY CATALOG
  // ===========================================================================
  function renderCatalogView(root) {
    const spec = HSK3_EXAM_SPECS[state.level] || HSK3_EXAM_SPECS[1];
    const stats = computeGlobalHistoryStats();
    const fullCatalog = getHskExamCatalog(state.level);
    const levelStat = stats.perLevel[state.level] || { attempted: new Set(), passed: new Set() };

    // Hero
    const hero = createEl(doc, 'div', 'hsk-studio-hero');
    const heroLeft = createEl(doc, 'div', '');
    heroLeft.appendChild(createEl(doc, 'span', 'kicker', 'HSK 3.0 · 600 ĐỀ ĐỌC & VIẾT · KHÔNG NGHE'));
    heroLeft.appendChild(createEl(doc, 'h2', '', 'Phòng Thi Thử 600 Đề HSK 3.0 (Đọc & Viết)'));
    heroLeft.appendChild(
      createEl(
        doc,
        'p',
        'muted-sm',
        '6 cấp độ × 100 đề mô phỏng chuẩn HSK 3.0 mới nhất (chỉ Đọc & Viết, 0 phần Nghe), chấm điểm tự động ngay trên máy.',
      ),
    );
    hero.appendChild(heroLeft);

    const heroStats = createEl(doc, 'div', 'hsk-studio-stats');
    const chipTotal = createEl(doc, 'span', 'hsk-stat-chip');
    chipTotal.appendChild(createEl(doc, 'strong', '', '600'));
    chipTotal.appendChild(doc.createTextNode('Đề Đọc & Viết'));

    const chipDone = createEl(doc, 'span', 'hsk-stat-chip');
    chipDone.appendChild(createEl(doc, 'strong', '', `${stats.uniqueAttempted}/600`));
    chipDone.appendChild(doc.createTextNode('Đã làm'));

    const chipPass = createEl(doc, 'span', 'hsk-stat-chip');
    chipPass.appendChild(createEl(doc, 'strong', '', `${stats.uniquePassed}`));
    chipPass.appendChild(doc.createTextNode('Đạt >= 120/200'));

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
      const tab = createEl(doc, 'button', `hsk-level-tab${lv === state.level ? ' active' : ''}`);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', lv === state.level ? 'true' : 'false');
      tab.dataset.level = String(lv);

      tab.appendChild(createEl(doc, 'span', 'hsk-level-tab-title', lvSpec.code));
      tab.appendChild(
        createEl(doc, 'span', 'hsk-level-tab-sub', `${lvSpec.total_questions} câu · ${lvSpec.duration_minutes}p`),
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
    const specTitle = createEl(doc, 'h3', '', `${spec.label_vi} — ${spec.title_cn}`);
    specLeft.appendChild(specTitle);
    specLeft.appendChild(
      createEl(
        doc,
        'div',
        'muted-sm',
        `Đọc ${spec.reading_count} câu + Viết ${spec.writing_count} câu = ${spec.total_questions} câu · Thời gian ${spec.duration_minutes} phút · Đọc & Viết — Không Nghe · ${spec.requires_corpus ? 'Nạp kho ngữ liệu chuyên sâu' : 'Chạy 100% Offline'}`,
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
      `▶ Làm ngay Đề ${String(nextUnattempted.examNo).padStart(2, '0')}`,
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
    const rangeLabel = createEl(
      doc,
      'span',
      'muted-sm',
      filteredList.length > 0
        ? `Hiển thị ${startIdx + 1}–${endIdx} / ${filteredList.length} đề`
        : 'Không có đề nào khớp bộ lọc hiện tại',
    );
    toolbar.appendChild(rangeLabel);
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

        const top = createEl(doc, 'div', 'hsk-exam-card-top');
        top.appendChild(createEl(doc, 'span', 'hsk-exam-no', `Đề ${String(item.examNo).padStart(2, '0')}`));

        const badgeText = item.passed
          ? `✓ Đạt · ${item.best_score_200}/200`
          : item.attempts > 0
            ? `${item.best_score_200}/200`
            : 'Chưa làm';
        top.appendChild(createEl(doc, 'span', 'hsk-exam-badge', badgeText));
        card.appendChild(top);

        card.appendChild(
          createEl(
            doc,
            'div',
            'hsk-exam-meta',
            `Đọc ${item.reading_count} + Viết ${item.writing_count} · ${item.duration_minutes}p`,
          ),
        );
        card.appendChild(
          createEl(
            doc,
            'div',
            'hsk-exam-meta',
            item.attempts > 0
              ? `Đã làm ${item.attempts} lần · Cao nhất ${item.best_score_200}/200`
              : `${spec.code} Đọc & Viết · Không Nghe`,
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
        `⏳ Đang dựng Đề số ${String(no).padStart(2, '0')} · HSK ${lv} Đọc & Viết...`,
      ),
    );
    box.appendChild(
      createEl(
        doc,
        'p',
        'muted-sm',
        'Đang nạp dữ liệu đề thi chuẩn HSK 3.0 (chỉ Đọc & Viết, không Nghe). Vui lòng đợi trong giây lát.',
      ),
    );
    root.appendChild(box);
  }

  function renderOfflineView(root) {
    const err = state.offlineError || {};
    const lv = err.level || state.pendingOpen?.level || state.level;
    const no = state.pendingOpen?.examNo || 1;
    const approxKb = Math.max(50, Math.round((Number(err.requiredBytesApprox) || 200000) / 1024));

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
        `Để làm Đề số ${String(no).padStart(2, '0')} · HSK ${lv}, bạn cần kết nối mạng 1 lần để trình duyệt tải và lưu kho bài đọc / viết HSK ${lv} về máy. Trong lúc ngoại tuyến, toàn bộ 300 đề HSK 1–3 luôn chạy mượt 100% không cần mạng!`,
      ),
    );

    const actions = createEl(doc, 'div', 'hsk-timer-actions');
    actions.style.marginTop = '12px';

    const retryBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '🔄 Thử tải lại khi có mạng');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => openExam(lv, no));

    const offlineHsk3Btn = createEl(
      doc,
      'button',
      'btn btn-coral-sm',
      '📚 Làm ngay HSK 1–3 (100% Offline)',
    );
    offlineHsk3Btn.type = 'button';
    offlineHsk3Btn.addEventListener('click', () => {
      state.level = 3;
      state.page = 1;
      state.view = 'catalog';
      renderCurrentView();
    });

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← Quay lại danh sách');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      state.view = 'catalog';
      renderCurrentView();
    });

    actions.appendChild(retryBtn);
    actions.appendChild(offlineHsk3Btn);
    actions.appendChild(backBtn);
    box.appendChild(actions);
    root.appendChild(box);
  }

  // ===========================================================================
  // VIEW 3: INTERACTIVE EXAM ROOM (.hsk-exam-room.hsk-exam-scope)
  // ===========================================================================
  function renderResultCard(parentEl, exam, grade) {
    const card = createEl(doc, 'section', 'hsk-result-card');

    // Hero
    const hero = createEl(doc, 'div', 'hsk-result-hero');
    const scoreWrap = createEl(doc, 'div', '');
    scoreWrap.appendChild(
      createEl(
        doc,
        'div',
        'kicker',
        `${exam.title_vi} · ${grade.passed ? '🎉 ĐẠT CHUẨN HSK 3.0' : '💪 CẦN LUYỆN THÊM'}`,
      ),
    );
    scoreWrap.appendChild(
      createEl(doc, 'div', 'hsk-result-score', `${grade.total_score_200} / 200 điểm`),
    );
    scoreWrap.appendChild(
      createEl(
        doc,
        'div',
        'muted-sm',
        `Trắc nghiệm & Câu khách quan đúng: ${grade.correct_objective}/${grade.total_objective} câu · Ngưỡng đạt: >= ${exam.pass_score_200 || 120}/200`,
      ),
    );
    hero.appendChild(scoreWrap);

    const heroActions = createEl(doc, 'div', 'hsk-timer-actions');
    const retryBtn = createEl(doc, 'button', 'btn btn-indigo-sm', '↺ Làm lại đề này');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', resetCurrentExam);
    heroActions.appendChild(retryBtn);

    if (exam.examNo < 100) {
      const nextNo = exam.examNo + 1;
      const nextBtn = createEl(
        doc,
        'button',
        'btn btn-coral-sm',
        `➡ Đề tiếp theo (Đề ${String(nextNo).padStart(2, '0')})`,
      );
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => openExam(exam.level, nextNo));
      heroActions.appendChild(nextBtn);
    }

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← Thư viện 600 đề');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      stopTimer();
      state.view = 'catalog';
      renderCurrentView();
    });
    heroActions.appendChild(backBtn);
    hero.appendChild(heroActions);
    card.appendChild(hero);

    // 3 Score Boxes
    const split = createEl(doc, 'div', 'hsk-result-split');
    const boxR = createEl(doc, 'div', 'hsk-score-box');
    boxR.appendChild(createEl(doc, 'strong', '', `${grade.reading_score_100} / 100`));
    boxR.appendChild(createEl(doc, 'span', '', 'Phần Đọc hiểu'));

    const boxW = createEl(doc, 'div', 'hsk-score-box');
    boxW.appendChild(createEl(doc, 'strong', '', `${grade.writing_score_100} / 100`));
    boxW.appendChild(createEl(doc, 'span', '', 'Phần Viết'));

    const boxT = createEl(doc, 'div', 'hsk-score-box');
    boxT.appendChild(createEl(doc, 'strong', '', `${grade.total_score_200} / 200`));
    boxT.appendChild(createEl(doc, 'span', '', grade.passed ? 'Kết quả: ĐẠT ✓' : 'Kết quả: Chưa đạt'));

    split.appendChild(boxR);
    split.appendChild(boxW);
    split.appendChild(boxT);
    card.appendChild(split);

    // Writing 4-Criteria Rubric Feedback & Anti-Gaming Warnings
    if (Array.isArray(grade.writing_feedback) && grade.writing_feedback.length > 0) {
      const wfWrap = createEl(doc, 'div', 'hsk-review-list');
      wfWrap.style.marginBottom = '14px';
      wfWrap.appendChild(createEl(doc, 'h4', '', '✍️ Bảng chấm chi tiết phần Viết (4 tiêu chí & Kiểm định chống gian lận)'));

      for (const fb of grade.writing_feedback) {
        const qObj = exam.questions.find((x) => x.id === fb.id);
        const item = createEl(doc, 'div', `hsk-review-item${fb.passed ? '' : ' is-wrong'}`);

        const headLine = createEl(doc, 'div', 'hsk-exam-card-top');
        headLine.appendChild(
          createEl(
            doc,
            'strong',
            '',
            `Câu ${fb.num} (${fb.type === 'suoxie' ? 'Tóm tắt 缩写 ~400 chữ' : fb.type === 'essay_80' ? 'Đoạn văn ~80 chữ' : 'Đặt câu từ khóa'})`,
          ),
        );
        headLine.appendChild(
          createEl(
            doc,
            'span',
            'hc-ex-badge hc-ex-badge-gold',
            `${fb.score_100}/100 điểm · ${fb.hanzi_count || 0} chữ Hán`,
          ),
        );
        item.appendChild(headLine);

        // 4-criteria chips if present
        if (fb.breakdown && typeof fb.breakdown === 'object') {
          const bd = fb.breakdown;
          const chips = createEl(doc, 'div', 'hc-seed-meta-bar');
          if (fb.type === 'suoxie') {
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `1. Ý cốt lõi: ${bd.key_points_45 ?? 0}/45`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `2. Độ dài (320–460): ${bd.length_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `3. Tiêu đề & Bố cục: ${bd.structure_15 ?? 0}/15`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `4. Mạch tự sự & Đa dạng từ: ${bd.flow_diversity_20 ?? 0}/20`));
          } else if (fb.type === 'essay_80') {
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `1. Từ khóa / Ý chính: ${bd.keywords_40 ?? 0}/40`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `2. Độ dài (70–110): ${bd.length_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `3. Mệnh đề & Đa dạng từ: ${bd.clauses_diversity_20 ?? 0}/20`));
            chips.appendChild(createEl(doc, 'span', 'hc-ex-badge', `4. Liên từ & Ngữ pháp: ${bd.grammar_connectors_20 ?? 0}/20`));
          }
          if (typeof fb.copy_8gram_ratio === 'number') {
            chips.appendChild(
              createEl(
                doc,
                'span',
                'hc-ex-badge hc-ex-badge-gold',
                `Tỷ lệ trùng bài gốc: ${(fb.copy_8gram_ratio * 100).toFixed(1)}%`,
              ),
            );
          }
          item.appendChild(chips);
        }

        // Anti-gaming warnings
        if (Array.isArray(fb.flags) && fb.flags.length > 0) {
          for (const flag of fb.flags) {
            const warnBox = createEl(doc, 'div', 'hsk-offline-notice');
            warnBox.style.marginTop = '8px';
            warnBox.style.padding = '8px 12px';
            warnBox.textContent = `⚠️ ${ANTI_GAMING_FLAG_LABELS[flag] || flag}`;
            item.appendChild(warnBox);
          }
        }

        if (fb.feedback_vi) {
          const fbP = createEl(doc, 'div', '');
          fbP.style.marginTop = '6px';
          appendExamText(doc, fbP, fb.feedback_vi);
          item.appendChild(fbP);
        }

        // Sample essay toggle
        const sampleText = qObj?.sample_summary || qObj?.sample_essay || qObj?.sample_answer || '';
        if (sampleText) {
          const toggleSampleBtn = createEl(doc, 'button', 'btn btn-surface-sm', '📖 Xem bài mẫu tham khảo');
          toggleSampleBtn.type = 'button';
          toggleSampleBtn.style.marginTop = '8px';

          const sampleBox = createEl(doc, 'div', 'hsk-passage-box hidden');
          appendExamText(doc, sampleBox, sampleText, { enableScriptSwitch: true });

          toggleSampleBtn.addEventListener('click', () => {
            const nowHidden = sampleBox.classList.toggle('hidden');
            toggleSampleBtn.textContent = nowHidden ? '📖 Xem bài mẫu tham khảo' : '🙈 Ẩn bài mẫu';
          });
          item.appendChild(toggleSampleBtn);
          item.appendChild(sampleBox);
        }

        wfWrap.appendChild(item);
      }
      card.appendChild(wfWrap);
    }

    // Question-by-question Review Filter & List
    const reviewHead = createEl(doc, 'div', 'hsk-catalog-toolbar');
    reviewHead.style.marginBottom = '10px';
    reviewHead.appendChild(createEl(doc, 'h4', '', '📋 Giải thích chi tiết từng câu'));

    const reviewPills = createEl(doc, 'div', 'hc-hsk-pills');
    const btnAll = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.reviewFilter === 'all' ? ' active' : ''}`,
      `Tất cả (${grade.question_results.length})`,
    );
    btnAll.type = 'button';
    const btnWrong = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.reviewFilter === 'wrong' ? ' active' : ''}`,
      `Chỉ câu sai (${grade.wrong_question_ids.length})`,
    );
    btnWrong.type = 'button';

    const reviewList = createEl(doc, 'div', 'hsk-review-list');

    function populateReviewList() {
      reviewList.textContent = '';
      btnAll.classList.toggle('active', state.reviewFilter === 'all');
      btnWrong.classList.toggle('active', state.reviewFilter === 'wrong');

      const items = state.reviewFilter === 'wrong'
        ? grade.question_results.filter((r) => !r.correct)
        : grade.question_results;

      if (items.length === 0) {
        reviewList.appendChild(
          createEl(doc, 'div', 'hsk-review-item', '🎉 Tuyệt vời! Không có câu nào sai trong đề thi này.'),
        );
        return;
      }

      for (const r of items) {
        const row = createEl(doc, 'div', `hsk-review-item${r.correct ? '' : ' is-wrong'}`);
        const top = createEl(doc, 'div', 'hsk-exam-card-top');
        top.appendChild(
          createEl(
            doc,
            'strong',
            '',
            `Câu ${r.num} (${r.section === 'reading' ? 'Đọc' : 'Viết'}) — ${r.correct ? '✅ Đúng' : '❌ Chưa đúng'}`,
          ),
        );
        top.appendChild(createEl(doc, 'span', 'hc-ex-badge', `${r.score_100}/100`));
        row.appendChild(top);

        const ansLine = createEl(doc, 'div', 'muted-sm');
        ansLine.style.marginTop = '4px';
        ansLine.appendChild(doc.createTextNode('Bạn chọn/viết: '));
        appendExamText(doc, ansLine, r.user_answer || '(Bỏ trống)', { enableScriptSwitch: true });
        ansLine.appendChild(doc.createTextNode(' · Đáp án chuẩn: '));
        appendExamText(doc, ansLine, r.correct_answer || '(Xem bài mẫu)', { enableScriptSwitch: true });
        row.appendChild(ansLine);

        if (r.explanation_vi) {
          const expLine = createEl(doc, 'div', '');
          expLine.style.marginTop = '5px';
          appendExamText(doc, expLine, r.explanation_vi);
          row.appendChild(expLine);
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

  function renderMcqQuestionCard(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `Câu ${q.num}`));
    const badges = createEl(doc, 'div', 'hsk-timer-actions');
    if (q.topic) badges.appendChild(createEl(doc, 'span', 'hc-ex-badge', q.topic));
    if (res) {
      badges.appendChild(
        createEl(
          doc,
          'span',
          'hc-ex-badge hc-ex-badge-gold',
          res.correct ? '✅ Đúng' : '❌ Sai',
        ),
      );
    }
    headRow.appendChild(badges);
    card.appendChild(headRow);

    // Special handling for HSK 4 A-B-C ordering sentences
    if (q.type === 'order_abc' && q.sentences && typeof q.sentences === 'object') {
      const promptEl = createEl(doc, 'div', '');
      promptEl.style.marginTop = '6px';
      appendExamText(doc, promptEl, 'Sắp xếp 3 câu A, B, C theo trật tự logic mạch lạc nhất:');
      card.appendChild(promptEl);

      const box = createEl(doc, 'div', 'hsk-passage-box');
      for (const letter of ['A', 'B', 'C']) {
        if (!q.sentences[letter]) continue;
        const line = createEl(doc, 'div', '');
        line.appendChild(createEl(doc, 'strong', '', `${letter}. `));
        appendExamText(doc, line, q.sentences[letter], { enableScriptSwitch: true });
        box.appendChild(line);
      }
      card.appendChild(box);
    } else if (q.type === 'gist_reading' && q.passage_text) {
      const promptEl = createEl(doc, 'div', '');
      promptEl.style.marginTop = '6px';
      appendExamText(doc, promptEl, 'Đọc đoạn văn sau và chọn nhận định khớp chính xác nhất với nội dung:');
      card.appendChild(promptEl);

      const box = createEl(doc, 'div', 'hsk-passage-box');
      appendExamText(doc, box, q.passage_text, { enableScriptSwitch: true });
      card.appendChild(box);
    } else {
      const promptEl = createEl(doc, 'div', '');
      promptEl.style.marginTop = '8px';
      promptEl.style.whiteSpace = 'pre-wrap';
      promptEl.style.lineHeight = '1.65';
      appendExamText(doc, promptEl, q.prompt || '', { enableScriptSwitch: false });
      card.appendChild(promptEl);
    }

    // Optional speak button for Chinese text in prompt
    const speakTarget = q.passage_text || (HANZI_RE.test(q.prompt || '') ? stripPinyinForSpeech(q.prompt) : '');
    if (speakTarget && typeof hostAdapter?.speakChinese === 'function' && !q.passage_id) {
      const spkBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe đọc');
      spkBtn.type = 'button';
      spkBtn.style.marginTop = '6px';
      spkBtn.addEventListener('click', () => hostAdapter.speakChinese(speakTarget));
      card.appendChild(spkBtn);
    }

    // Options grid (auto single-column when options are long sentences like bingju / gap_sentence / deep_reading)
    const opts = Array.isArray(q.options) ? q.options : [];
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

      const labelSpan = createEl(doc, 'span', 'v3-opt-letter', `${OPTION_LABELS[idx] || idx + 1}.`);
      const textSpan = createEl(doc, 'span', '');
      appendExamText(doc, textSpan, val, { enableScriptSwitch: true });
      btn.appendChild(labelSpan);
      btn.appendChild(textSpan);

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

    if (res && q.explanation_vi) {
      const expEl = createEl(doc, 'div', `hsk-review-item${res.correct ? '' : ' is-wrong'}`);
      expEl.style.marginTop = '10px';
      appendExamText(doc, expEl, `${res.correct ? '✅ ' : '💡 '}${q.explanation_vi}`);
      card.appendChild(expEl);
    }

    parentEl.appendChild(card);
  }

  function renderWordOrderCard(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `Câu ${q.num} · Sắp xếp từ thành câu`));
    if (q.grammar_point_vi) {
      headRow.appendChild(createEl(doc, 'span', 'hc-ex-badge', q.grammar_point_vi));
    }
    card.appendChild(headRow);

    const promptLine = createEl(doc, 'div', 'muted-sm');
    promptLine.style.marginTop = '6px';
    appendExamText(
      doc,
      promptLine,
      'Bấm từng thẻ từ bên dưới để lắp câu hoàn chỉnh (hoặc gõ trực tiếp vào ô bên dưới; chấp nhận cả Giản thể và Phồn thể):',
    );
    card.appendChild(promptLine);

    const tokens = Array.isArray(q.tokens) ? q.tokens : [];
    let pickedIndices = [];

    const tray = createEl(doc, 'div', 'wo-tray');
    tray.style.marginTop = '10px';
    const bank = createEl(doc, 'div', 'wo-bank');
    bank.style.marginTop = '8px';

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'hsk-writing-area';
    input.style.minHeight = '44px';
    input.style.marginTop = '8px';
    input.value = state.answers[q.id] || '';
    input.placeholder = 'Câu đã ghép sẽ hiện tại đây hoặc bạn có thể gõ trực tiếp...';
    input.disabled = Boolean(state.graded);

    const tools = createEl(doc, 'div', 'hsk-timer-actions');
    tools.style.marginTop = '8px';
    const undoBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↶ Hoàn tác');
    undoBtn.type = 'button';
    undoBtn.disabled = Boolean(state.graded);
    const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Xếp lại');
    clearBtn.type = 'button';
    clearBtn.disabled = Boolean(state.graded);
    tools.appendChild(undoBtn);
    tools.appendChild(clearBtn);

    function syncTokensDom() {
      tray.textContent = '';
      if (pickedIndices.length === 0) {
        tray.appendChild(
          createEl(doc, 'span', 'wo-placeholder', 'Chạm lần lượt các thẻ cụm từ để ghép thành câu...'),
        );
      } else {
        pickedIndices.forEach((tokIdx, pos) => {
          const chip = createEl(doc, 'button', 'wo-chip in-tray');
          chip.type = 'button';
          chip.disabled = Boolean(state.graded);
          chip.appendChild(createCnSpan(doc, tokens[tokIdx], '', ''));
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
      tokens.forEach((tok, tokIdx) => {
        const used = pickedIndices.includes(tokIdx);
        const chip = createEl(doc, 'button', used ? 'wo-chip used' : 'wo-chip');
        chip.type = 'button';
        chip.disabled = used || Boolean(state.graded);
        chip.appendChild(createCnSpan(doc, tok, '', ''));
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
      exp.style.marginTop = '10px';
      appendExamText(doc, exp, `${res.correct ? '✅ Chính xác! ' : '❌ Chưa khớp. '}${q.explanation_vi || ''}`);
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderShortHanziWriteCard(parentEl, q, resultMap) {
    const res = resultMap ? resultMap.get(q.id) : null;
    const card = createEl(doc, 'article', `hsk-q-card${state.currentQuestionId === q.id ? ' is-active' : ''}`);
    card.id = `hsk-q-${q.id}`;
    card.dataset.questionId = q.id;

    const headRow = createEl(doc, 'div', 'hsk-exam-card-top');
    headRow.appendChild(createEl(doc, 'strong', '', `Câu ${q.num} · Viết chữ Hán (${q.char_count || 1} chữ)`));
    if (res) {
      headRow.appendChild(
        createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', res.correct ? '✅ Đúng' : '❌ Chưa đúng'),
      );
    }
    card.appendChild(headRow);

    // For 看拼音写汉字 (hanzi_write / fill_hanzi_context), Pinyin in prompt is the core clue so protectPinyin: true
    const promptEl = createEl(doc, 'div', '');
    promptEl.style.marginTop = '8px';
    promptEl.style.whiteSpace = 'pre-wrap';
    promptEl.style.lineHeight = '1.65';
    appendExamText(doc, promptEl, q.prompt || '', { protectPinyin: true });
    card.appendChild(promptEl);

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'hsk-writing-area';
    input.style.minHeight = '46px';
    input.style.marginTop = '10px';
    input.value = state.answers[q.id] || '';
    input.placeholder = `Nhập ${q.char_count || 1} chữ Hán chính xác (hỗ trợ Giản thể & Phồn thể)...`;
    input.disabled = Boolean(state.graded);

    const meta = createEl(doc, 'div', 'hsk-writing-meta');
    const counter = createEl(doc, 'span', 'hsk-char-counter', '');
    const updateCounter = () => {
      const n = countHanzi(input.value);
      counter.textContent = `Số chữ Hán đã gõ: ${n} / ${q.char_count || 1}`;
    };
    updateCounter();
    meta.appendChild(counter);
    meta.appendChild(createEl(doc, 'span', '', 'Chấp nhận Giản thể & Phồn thể'));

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
      exp.style.marginTop = '10px';
      appendExamText(doc, exp, `${res.correct ? '✅ Chính xác! ' : '❌ Đáp án: '}${q.explanation_vi || ''}`);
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
    headRow.appendChild(createEl(doc, 'strong', '', `Câu ${q.num} · Đặt câu theo từ khóa HSK 4`));
    const kwChip = createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold');
    kwChip.appendChild(doc.createTextNode('Từ khóa: '));
    kwChip.appendChild(createCnSpan(doc, q.required_keyword || '', '', ''));
    headRow.appendChild(kwChip);
    card.appendChild(headRow);

    const promptEl = createEl(doc, 'div', '');
    promptEl.style.marginTop = '8px';
    promptEl.style.lineHeight = '1.65';
    appendExamText(doc, promptEl, q.prompt || '');
    card.appendChild(promptEl);

    const area = doc.createElement('textarea');
    area.className = 'hsk-writing-area';
    area.style.minHeight = '92px';
    area.style.marginTop = '10px';
    area.rows = 3;
    area.value = state.answers[q.id] || '';
    area.placeholder = `Viết 01 câu hoàn chỉnh (>= ${q.min_hanzi || 8} chữ Hán) chứa từ “${q.required_keyword || ''}”...`;
    area.disabled = Boolean(state.graded);

    const meta = createEl(doc, 'div', 'hsk-writing-meta');
    const counter = createEl(doc, 'span', 'hsk-char-counter', '');
    const kwStatus = createEl(doc, 'span', 'hc-ex-badge', '');

    const updateLive = () => {
      const n = countHanzi(area.value);
      const simpVal = toSimplified(area.value);
      const kwSimp = toSimplified(q.required_keyword || '');
      const hasKw = Boolean(kwSimp && simpVal.includes(kwSimp));
      counter.textContent = `Số chữ Hán: ${n} (Mục tiêu >= ${q.min_hanzi || 8} chữ)`;
      kwStatus.textContent = hasKw ? `✓ Đã chứa từ khóa “${q.required_keyword}”` : `Chưa có từ khóa “${q.required_keyword}”`;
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
      exp.style.marginTop = '10px';
      appendExamText(doc, exp, `Điểm: ${res.score_100}/100 — ${res.feedback_vi || q.explanation_vi || ''}`);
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
    headRow.appendChild(
      createEl(
        doc,
        'strong',
        '',
        `Câu ${q.num} · Viết đoạn văn ngắn ~80 chữ HSK 5 (${q.mode === 'keywords_5' ? '5 từ khóa bắt buộc' : 'Viết theo chủ đề'})`,
      ),
    );
    headRow.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', 'Mục tiêu: 70–110 chữ Hán'));
    card.appendChild(headRow);

    const promptVi = createEl(doc, 'div', '');
    promptVi.style.marginTop = '8px';
    appendExamText(doc, promptVi, q.prompt_vi || q.prompt || '');
    card.appendChild(promptVi);

    if (q.prompt_cn) {
      const cnBox = createEl(doc, 'div', 'hsk-passage-box');
      appendExamText(doc, cnBox, q.prompt_cn, { enableScriptSwitch: true });
      card.appendChild(cnBox);
    }

    // Live required keywords tracker
    const kwChips = [];
    if (Array.isArray(q.keywords_5) && q.keywords_5.length > 0) {
      const kwBar = createEl(doc, 'div', 'hc-seed-meta-bar');
      kwBar.appendChild(createEl(doc, 'span', 'muted-sm', 'Từ khóa bắt buộc:'));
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
    area.style.marginTop = '10px';
    area.rows = 6;
    area.value = state.answers[q.id] || '';
    area.placeholder = 'Viết đoạn văn khoảng 80 chữ Hán (70–110 chữ), kết hợp đủ các từ khóa và liên từ tự nhiên...';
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
      counter.textContent = `Số chữ Hán: ${n} / 80 (Khung chuẩn: 70–110 chữ)`;
      if (n < 70) statusSpan.textContent = `Còn thiếu khoảng ${70 - n} chữ Hán`;
      else if (n <= 110) statusSpan.textContent = '✓ Đạt khung độ dài chuẩn';
      else statusSpan.textContent = 'Đoạn văn hơi dài (> 110 chữ)';
      if (kwChips.length > 0) {
        statusSpan.textContent += ` · Từ khóa: ${hitCount}/${kwChips.length}`;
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
      exp.style.marginTop = '10px';
      appendExamText(doc, exp, `Điểm viết: ${res.score_100}/100 — ${res.feedback_vi || ''}`);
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
    headRow.appendChild(
      createEl(
        doc,
        'strong',
        '',
        `Câu ${q.num} · HSK 6 Viết tóm tắt 缩写 (~400 chữ Hán · 2 Pha)`,
      ),
    );
    headRow.appendChild(
      createEl(
        doc,
        'span',
        'hc-ex-badge hc-ex-badge-gold',
        state.suoxiePhase === 'read' ? 'Pha 1/2 · Đọc bài gốc (10 phút)' : 'Pha 2/2 · Viết tóm tắt (35 phút)',
      ),
    );
    card.appendChild(headRow);

    const promptEl = createEl(doc, 'div', 'muted-sm');
    promptEl.style.marginTop = '6px';
    appendExamText(doc, promptEl, q.prompt || '');
    card.appendChild(promptEl);

    const sourceChars = countHanzi(q.source_text || '');

    if (state.suoxiePhase === 'read' && !state.graded) {
      // PHASE 1: Read original narrative (10-minute phase timer)
      const phaseBar = createEl(doc, 'div', 'hc-ex-pinyin-bar');
      phaseBar.style.marginTop = '10px';
      suoxiePhaseTimerEl = createEl(
        doc,
        'span',
        'hsk-char-counter',
        `⏱ Thời gian đọc bài gốc còn lại: ${formatClock(state.suoxieReadRemainingSec)}`,
      );
      phaseBar.appendChild(suoxiePhaseTimerEl);

      const phaseBtns = createEl(doc, 'div', 'hsk-timer-actions');
      if (typeof hostAdapter?.speakChinese === 'function') {
        const spkBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe bài gốc');
        spkBtn.type = 'button';
        spkBtn.addEventListener('click', () => hostAdapter.speakChinese(q.source_text || ''));
        phaseBtns.appendChild(spkBtn);
      }

      const toWriteBtn = createEl(
        doc,
        'button',
        'btn btn-coral-sm',
        '✍️ Chuyển sang Pha 2: Ẩn bài gốc & Viết tóm tắt →',
      );
      toWriteBtn.type = 'button';
      toWriteBtn.addEventListener('click', () => {
        state.suoxiePhase = 'write';
        state.suoxieSourcePeekOpen = false;
        renderCurrentView();
      });
      phaseBtns.appendChild(toWriteBtn);
      phaseBar.appendChild(phaseBtns);
      card.appendChild(phaseBar);

      const titleLine = createEl(doc, 'h4', '');
      titleLine.style.margin = '10px 0 4px 0';
      titleLine.appendChild(createCnSpan(doc, q.title_cn || '', '', ''));
      if (q.title_vi) {
        titleLine.appendChild(doc.createTextNode(` — ${q.title_vi} (${sourceChars} chữ Hán)`));
      }
      card.appendChild(titleLine);

      const srcBox = createEl(doc, 'div', 'hsk-passage-box');
      appendExamText(doc, srcBox, q.source_text || '', { enableScriptSwitch: true });
      card.appendChild(srcBox);

      const bottomNext = createEl(
        doc,
        'button',
        'btn btn-coral',
        '✍️ Đã ghi nhớ xong — Ẩn bài gốc & Bắt đầu viết 缩写 (~400 chữ)',
      );
      bottomNext.type = 'button';
      bottomNext.style.marginTop = '8px';
      bottomNext.addEventListener('click', () => {
        state.suoxiePhase = 'write';
        state.suoxieSourcePeekOpen = false;
        renderCurrentView();
      });
      card.appendChild(bottomNext);
    } else {
      // PHASE 2: Source text masked + ~400-char summary editor + optional self-practice peek toggle
      const maskBox = createEl(doc, 'div', 'hsk-passage-masked');
      maskBox.style.marginTop = '10px';
      maskBox.appendChild(
        createEl(
          doc,
          'div',
          '',
          `🔒 Bài gốc “${q.title_cn || ''}” (${sourceChars} chữ Hán) đã được ẩn đúng quy chế thi HSK 6 缩写.`,
        ),
      );
      const peekBtn = createEl(
        doc,
        'button',
        'btn btn-surface-sm',
        state.suoxieSourcePeekOpen ? '🙈 Ẩn lại bài gốc' : '👁 Mở lại bài gốc (chế độ tự luyện)',
      );
      peekBtn.type = 'button';
      peekBtn.style.marginTop = '8px';
      peekBtn.addEventListener('click', () => {
        state.suoxieSourcePeekOpen = !state.suoxieSourcePeekOpen;
        renderCurrentView();
      });
      maskBox.appendChild(peekBtn);
      card.appendChild(maskBox);

      if (state.suoxieSourcePeekOpen) {
        const peekBox = createEl(doc, 'div', 'hsk-passage-box');
        appendExamText(doc, peekBox, q.source_text || '', { enableScriptSwitch: true });
        card.appendChild(peekBox);
      }

      const area = doc.createElement('textarea');
      area.className = 'hsk-writing-area';
      area.style.minHeight = '240px';
      area.style.marginTop = '12px';
      area.rows = 12;
      area.value = state.answers[q.id] || '';
      area.placeholder =
        'Dòng 1: Tự đặt tiêu đề ngắn (không dấu chấm cuối dòng)\nDòng 2+: Viết tóm tắt câu chuyện bằng lời văn của bạn trong 2–3 đoạn (~400 chữ Hán, khung chuẩn 320–460 chữ)...';
      area.disabled = Boolean(state.graded);

      const meta = createEl(doc, 'div', 'hsk-writing-meta');
      const counter = createEl(doc, 'span', 'hsk-char-counter', '');
      const statusSpan = createEl(doc, 'span', '', '');

      const updateLive = () => {
        const n = countHanzi(area.value);
        counter.textContent = `Số chữ Hán: ${n} / 400 (Khung chuẩn: 320–460 chữ)`;
        if (n < 320) statusSpan.textContent = `Cần thêm khoảng ${320 - n} chữ Hán để vào khung chuẩn`;
        else if (n <= 460) statusSpan.textContent = '✓ Đạt khung độ dài chuẩn 缩写 (320–460 chữ)';
        else statusSpan.textContent = `Hơi vượt khung (${n} > 460 chữ), nên cô đọng lại`;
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
      exp.style.marginTop = '10px';
      appendExamText(doc, exp, `Điểm 缩写: ${res.score_100}/100 — ${res.feedback_vi || ''}`);
      card.appendChild(exp);
    }

    parentEl.appendChild(card);
  }

  function renderExamRoomView(root) {
    const exam = state.exam;
    if (!exam) return;

    const room = createEl(doc, 'div', 'hsk-exam-room hsk-exam-scope');
    room.setAttribute('data-exercise-scope', '1');
    activeExamScopeEl = room;
    unbindPeek = bindClickToPeek(room);
    root.appendChild(room);

    // 1. Sticky Top Timer & Controls Bar
    const timerBar = createEl(doc, 'div', 'hsk-timer-bar');
    const leftGroup = createEl(doc, 'div', 'hsk-timer-left');

    const backBtn = createEl(doc, 'button', 'btn btn-surface-sm', '← Thư viện đề');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      stopTimer();
      state.view = 'catalog';
      renderCurrentView();
    });

    const examTitleEl = createEl(doc, 'strong', '', exam.title_vi);

    clockEl = createEl(doc, 'span', 'hsk-timer-clock', `⏱ ${formatClock(state.remainingSeconds)}`);

    pauseBtnEl = createEl(
      doc,
      'button',
      'btn btn-surface-sm',
      state.timerPaused ? '▶ Tiếp tục' : '⏸ Tạm dừng',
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
    const pinyinBtn = createEl(doc, 'button', 'hc-ex-pinyin-btn', '👁 Ẩn Pinyin đề thi');
    pinyinBtn.type = 'button';
    pinyinBtn.setAttribute('data-ex-pinyin-toggle', '1');
    pinyinBtn.addEventListener('click', () => {
      const next = toggleHideExercisePinyin();
      syncExercisePinyinUi(next);
      hostAdapter?.showToast?.(
        next.hideExercisePinyin
          ? 'Đã ẩn Pinyin trong đề thi — chạm vào vùng mờ để hé xem.'
          : 'Đã hiện lại Pinyin đề thi.',
      );
    });
    activePinyinBtn = pinyinBtn;

    const topSubmitBtn = createEl(
      doc,
      'button',
      'btn btn-coral-sm',
      state.graded ? '↺ Làm lại đề này' : '✅ Nộp bài & Chấm điểm',
    );
    topSubmitBtn.type = 'button';
    topSubmitBtn.addEventListener('click', () => {
      if (state.graded) resetCurrentExam();
      else submitCurrentExam();
    });

    rightGroup.appendChild(pinyinBtn);
    rightGroup.appendChild(topSubmitBtn);

    timerBar.appendChild(leftGroup);
    timerBar.appendChild(rightGroup);
    room.appendChild(timerBar);

    updateClockDom();
    syncExercisePinyinUi(readCurrentPrefs(hostAdapter));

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

    // 2b. Section Switcher (Reading / Writing)
    const sectionNav = createEl(doc, 'div', 'hc-studio-subnav');
    readingTabBtnEl = createEl(
      doc,
      'button',
      `hc-subnav-btn${state.activeSection === 'reading' ? ' active' : ''}`,
      `📖 Phần 1: Đọc hiểu (0/${exam.reading_count})`,
    );
    readingTabBtnEl.type = 'button';
    readingTabBtnEl.addEventListener('click', () => {
      if (state.activeSection === 'reading') return;
      state.activeSection = 'reading';
      renderCurrentView();
    });

    writingTabBtnEl = createEl(
      doc,
      'button',
      `hc-subnav-btn${state.activeSection === 'writing' ? ' active' : ''}`,
      `✍️ Phần 2: Viết (0/${exam.writing_count})`,
    );
    writingTabBtnEl.type = 'button';
    writingTabBtnEl.addEventListener('click', () => {
      if (state.activeSection === 'writing') return;
      state.activeSection = 'writing';
      renderCurrentView();
    });

    sectionNav.appendChild(readingTabBtnEl);
    sectionNav.appendChild(writingTabBtnEl);
    mainCol.appendChild(sectionNav);

    // 2c. Render Questions for active section (with Part headers & shared passage deduplication)
    const visibleQs =
      state.activeSection === 'reading' ? exam.reading_questions : exam.writing_questions;
    let lastPartKey = '';
    let lastPassageId = '';

    for (let i = 0; i < visibleQs.length; i += 1) {
      const q = visibleQs[i];
      const partKey = `${q.section}:${q.part}`;
      if (partKey !== lastPartKey) {
        lastPartKey = partKey;
        const secHead = createEl(doc, 'div', 'hsk-section-header');
        secHead.appendChild(createEl(doc, 'h3', '', q.part_title_vi || `Phần ${q.part}`));
        if (q.part_title_cn) {
          secHead.appendChild(createEl(doc, 'span', 'hc-ex-badge', q.part_title_cn));
        }
        mainCol.appendChild(secHead);
      }

      // Render shared passage card ONCE when multiple questions share `q.passage_id`
      if (q.passage_id && q.passage_text && q.passage_id !== lastPassageId) {
        lastPassageId = q.passage_id;
        const pCard = createEl(doc, 'div', 'hsk-q-card');
        const pTop = createEl(doc, 'div', 'hsk-exam-card-top');
        const pTitle = createEl(
          doc,
          'strong',
          '',
          q.passage_title_cn
            ? `📄 Bài đọc: ${q.passage_title_cn}`
            : `📄 Đoạn văn chủ đề: ${q.topic || 'Đọc hiểu'}`,
        );
        pTop.appendChild(pTitle);

        if (typeof hostAdapter?.speakChinese === 'function') {
          const spkBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe đoạn văn');
          spkBtn.type = 'button';
          spkBtn.addEventListener('click', () => hostAdapter.speakChinese(q.passage_text));
          pTop.appendChild(spkBtn);
        }
        pCard.appendChild(pTop);

        const pBox = createEl(doc, 'div', 'hsk-passage-box');
        appendExamText(doc, pBox, q.passage_text, { enableScriptSwitch: true });
        pCard.appendChild(pBox);

        // If HSK 6 Part 3 gap_sentence, also show the A–E reference sentence pool cleanly!
        if (q.type === 'gap_sentence' && q.gap_pool_5 && typeof q.gap_pool_5 === 'object') {
          const poolTitle = createEl(doc, 'div', 'muted-sm', 'Kho 5 câu ghép A–E tham khảo cho các chỗ trống (1)–(5):');
          poolTitle.style.marginTop = '8px';
          pCard.appendChild(poolTitle);

          const poolBox = createEl(doc, 'div', 'hsk-passage-box');
          poolBox.style.fontSize = '14px';
          poolBox.style.lineHeight = '1.65';
          for (const key of ['A', 'B', 'C', 'D', 'E']) {
            if (!q.gap_pool_5[key]) continue;
            const ln = createEl(doc, 'div', '');
            ln.appendChild(createEl(doc, 'strong', '', `${key}. `));
            appendExamText(doc, ln, q.gap_pool_5[key], { enableScriptSwitch: true });
            poolBox.appendChild(ln);
          }
          pCard.appendChild(poolBox);
        }

        mainCol.appendChild(pCard);
      }

      if (q.section === 'reading') {
        renderMcqQuestionCard(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'word_order') {
        renderWordOrderCard(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'hanzi_write' || q.type === 'fill_hanzi_context') {
        renderShortHanziWriteCard(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'keyword_sentence') {
        renderKeywordSentenceCard(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'essay_80') {
        renderEssay80Card(mainCol, q, state.graded ? resultMap : null);
      } else if (q.type === 'suoxie') {
        renderSuoxieCard(mainCol, q, state.graded ? resultMap : null);
      } else {
        renderMcqQuestionCard(mainCol, q, state.graded ? resultMap : null);
      }
    }

    // Bottom Navigation & Submit Bar (with mobile clearance above #appVersionBadge)
    const bottomBar = createEl(doc, 'div', 'hsk-catalog-toolbar');
    bottomBar.style.marginTop = '8px';
    bottomBar.style.paddingBottom = '24px';

    if (state.activeSection === 'reading') {
      const toWritingBtn = createEl(
        doc,
        'button',
        'btn btn-indigo-sm',
        `✍️ Chuyển sang Phần 2: Viết (${exam.writing_count} câu) →`,
      );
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
      bottomBar.appendChild(toWritingBtn);
    } else {
      const toReadingBtn = createEl(
        doc,
        'button',
        'btn btn-surface-sm',
        '← Quay lại Phần 1: Đọc hiểu',
      );
      toReadingBtn.type = 'button';
      toReadingBtn.addEventListener('click', () => {
        state.activeSection = 'reading';
        renderCurrentView();
      });
      bottomBar.appendChild(toReadingBtn);
    }

    if (!state.graded) {
      const bottomSubmitBtn = createEl(doc, 'button', 'btn btn-coral', '✅ Nộp bài & Chấm điểm ngay');
      bottomSubmitBtn.type = 'button';
      bottomSubmitBtn.addEventListener('click', submitCurrentExam);
      bottomBar.appendChild(bottomSubmitBtn);
    }
    mainCol.appendChild(bottomBar);

    // 2d. Sidebar Question Map (.question-nav-grid)
    const sideTitle = createEl(doc, 'strong', '', '🗺️ Bản đồ câu hỏi');
    progressLabelEl = createEl(doc, 'div', 'muted-sm', `Đã làm: 0/${exam.total_questions} câu`);
    sideCol.appendChild(sideTitle);
    sideCol.appendChild(progressLabelEl);

    const buildNavSection = (label, qList) => {
      sideCol.appendChild(createEl(doc, 'div', 'muted-sm', label));
      const grid = createEl(doc, 'div', 'question-nav-grid');
      for (const q of qList) {
        const nb = createEl(doc, 'button', 'qnav-btn', String(q.num));
        nb.type = 'button';
        nb.dataset.qid = q.id;
        nb.title = `Câu ${q.num} (${q.section === 'reading' ? 'Đọc' : 'Viết'})`;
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

    buildNavSection(`Phần Đọc (${exam.reading_count} câu)`, exam.reading_questions);
    buildNavSection(`Phần Viết (${exam.writing_count} câu)`, exam.writing_questions);

    const sideActionBtn = createEl(
      doc,
      'button',
      state.graded ? 'btn btn-indigo-sm' : 'btn btn-coral',
      state.graded ? '↺ Làm lại đề này' : '✅ Nộp bài & Chấm điểm',
    );
    sideActionBtn.type = 'button';
    sideActionBtn.style.width = '100%';
    sideActionBtn.addEventListener('click', () => {
      if (state.graded) resetCurrentExam();
      else submitCurrentExam();
    });
    sideCol.appendChild(sideActionBtn);

    updateNavAndProgress();
  }

  // ===========================================================================
  // MASTER RENDER DISPATCHER & PUBLIC CONTROLLER API
  // ===========================================================================
  function renderCurrentView() {
    if (destroyed) return;
    clearExamScopeBindings();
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
      state.activeSection = 'reading';
      state.currentQuestionId = exam.questions[0]?.id || null;
      state.remainingSeconds = (exam.duration_minutes || 40) * 60;
      state.timerPaused = false;
      state.startedAt = Date.now();
      state.suoxiePhase = 'read';
      state.suoxieReadRemainingSec = (exam.read_phase_minutes || 10) * 60;
      state.suoxieSourcePeekOpen = false;
      state.view = 'exam';
      renderCurrentView();
      startExamTimer();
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
    clearExamScopeBindings();
    if (typeof unsubPrefs === 'function') {
      try {
        unsubPrefs();
      } catch {
        // ignore
      }
      unsubPrefs = null;
    }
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
