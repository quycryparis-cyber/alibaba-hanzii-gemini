/**
 * Tier 1 (0-Token) — Word Practice V3 Workbook & Tab 3 720,000-Exercise Random Studio UI
 * Pure ES Module · 0 external dependencies · NEVER imports `src/app.js`.
 *
 * Exports:
 *  - `renderWordPracticeV3Pane(paneEl, wordObj, packV3, hostAdapter = {})`
 *  - `renderRandomCatalogStudio(containerEl, hostAdapter = {})`
 *
 * Architectural Guarantees:
 *  - All app integrations flow through `hostAdapter` (`speakChinese`, `openWordDetail`,
 *    `gradeTranslation`, `recordActivity`, `showToast`, `openPronounceModal`,
 *    `switchDetailSubtab`, `startChineseListening`, `renderWordOrderPuzzleList`,
 *    `getAlibabaWords`, `getLearningWords`).
 *  - Every Hanzi text node carries `[data-cn-simp]` (and `[data-cn-trad]`) so global
 *    Simplified / Traditional / Both toggles update IN PLACE without wiping quiz state.
 *  - Questions and core answer choices carry `.vp-no-hide` so `Ẩn Pinyin` / `Ẩn Tiếng Việt`
 *    never obscures quiz prompts.
 */

import {
  formatHanziHtml,
  getDisplayPrefs,
  refreshScriptNodesInDom,
} from '../services/display_prefs.js';
import {
  getDictionarySamplePool,
  toSimplified,
  toTraditional,
} from '../services/dict_engine.js';
import {
  buildRandomCatalogDrill,
  buildRelatedWordsPack,
  buildWordPracticePackV3,
  generateRandomExerciseVariant,
  seedToCode,
} from '../services/procedural_exercise_engine.js';
import { mountQuizVisualImage } from './visual_card_ui.js';

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const paneCleanupMap = new WeakMap();

const MC_TYPE_META = Object.freeze({
  meaning: { label: 'Nghĩa từ', cls: 'v3-tag-indigo' },
  tone_pinyin: { label: 'Thanh điệu', cls: 'v3-tag-coral' },
  fill_blank: { label: 'Điền từ', cls: 'v3-tag-amber' },
  measure_word: { label: 'Lượng từ', cls: 'v3-tag-jade' },
  han_viet: { label: 'Hán Việt', cls: 'v3-tag-jade' },
  simp_trad: { label: 'Giản – Phồn', cls: 'v3-tag-indigo' },
  usage_collocation: { label: 'Ngữ cảnh', cls: 'v3-tag-orange' },
  vi_to_zh: { label: 'Việt → Trung', cls: 'v3-tag-coral' },
  compound_synonym: { label: 'Từ ghép', cls: 'v3-tag-indigo' },
  context_comprehension: { label: 'Đọc hiểu', cls: 'v3-tag-jade' },
});

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/**
 * Creates a Hanzi span marked with `data-cn-simp` & `data-cn-trad` so in-place
 * script switching updates it cleanly while keeping all exercise state intact.
 */
function createCnSpan(doc, simpText, tradText = '', className = '', opts = {}) {
  const simp = String(simpText ?? '');
  const trad = String(tradText || (HANZI_RE.test(simp) ? toTraditional(simp) : simp));
  const span = createEl(doc, 'span', className);
  span.setAttribute('data-cn-simp', simp);
  if (trad !== simp) {
    span.setAttribute('data-cn-trad', trad);
  }
  if (opts.highlight) {
    span.setAttribute('data-cn-highlight', String(opts.highlight));
  }
  const mode = getDisplayPrefs().scriptMode;
  span.innerHTML = formatHanziHtml(simp, trad, mode, {
    highlight: opts.highlight,
    highlightTrad: opts.highlight ? toTraditional(String(opts.highlight)) : '',
  });
  return span;
}

function registerCleanup(rootEl, fn) {
  let list = paneCleanupMap.get(rootEl);
  if (!list) {
    list = [];
    paneCleanupMap.set(rootEl, list);
  }
  list.push(fn);
}

function runCleanup(rootEl) {
  const list = paneCleanupMap.get(rootEl);
  if (!list) return;
  for (const fn of list) {
    try {
      fn();
    } catch {
      // Ignore cleanup errors
    }
  }
  list.length = 0;
}

function fallbackGradeOffline({ requiredWords = [], userAnswerCn = '', referenceCn = '' }) {
  const rawUser = String(userAnswerCn || '').trim();
  const rawRef = String(referenceCn || '').trim();
  const normUser = toSimplified(rawUser);
  const normRef = toSimplified(rawRef);
  const reqs = Array.isArray(requiredWords) ? requiredWords.map(String).filter(Boolean) : [];

  if (!normUser) {
    return {
      score_10: 0,
      used_required_words: [],
      missing_required_words: reqs,
      natural_cn: rawRef,
      grammar_feedback_vi: 'Bạn chưa nhập câu dịch tiếng Trung. Hãy thử gõ hoặc dùng micro nói nhé!',
      encouragement_vi: 'Thử viết câu ngắn trước, làm từng bước sẽ nhớ rất lâu!',
    };
  }

  const userChars = Array.from(normUser).filter((ch) => HANZI_RE.test(ch));
  const used = reqs.filter((w) => normUser.includes(toSimplified(w)));
  const missing = reqs.filter((w) => !normUser.includes(toSimplified(w)));

  if (userChars.length === 0) {
    return {
      score_10: 1,
      used_required_words: [],
      missing_required_words: reqs,
      natural_cn: rawRef,
      grammar_feedback_vi: 'Câu trả lời chưa có chữ Hán. Hãy gõ chữ Hán (Giản thể hoặc Phồn thể đều được chấp nhận).',
      encouragement_vi: 'Thử lại bằng chữ Hán nhé!',
    };
  }

  const refSet = new Set(Array.from(normRef).filter((ch) => HANZI_RE.test(ch)));
  const userSet = new Set(userChars);
  let overlap = 0;
  for (const ch of userSet) {
    if (refSet.has(ch)) overlap += 1;
  }
  const union = new Set([...refSet, ...userSet]).size || 1;
  const simRatio = refSet.size > 0 ? overlap / union : 0.5;
  const reqRatio = reqs.length > 0 ? used.length / reqs.length : 1;
  const lenPts = Math.min(1.5, (userChars.length / 6) * 1.5);
  const score10 = normUser === normRef
    ? 10
    : Math.max(2, Math.min(10, Math.round(reqRatio * 5 + simRatio * 3.5 + lenPts)));

  const notes = [];
  if (used.length > 0) notes.push(`Đã dùng đúng từ bắt buộc: ${used.join(', ')}.`);
  if (missing.length > 0) notes.push(`Còn thiếu từ bắt buộc: ${missing.join(', ')}.`);
  if (normUser !== rawUser) notes.push('Đã nhận diện & chấm công bằng chữ Phồn thể bạn nhập.');
  if (normUser === normRef) notes.push('Khớp chuẩn 100% với câu mẫu!');

  return {
    score_10: score10,
    used_required_words: used,
    missing_required_words: missing,
    natural_cn: rawRef,
    grammar_feedback_vi: notes.join(' ') || 'Câu dịch rõ ý, hãy đối chiếu thêm câu mẫu bên dưới.',
    encouragement_vi: score10 >= 8 ? 'Xuất sắc! Câu dịch tự nhiên và đúng trọng tâm.' : 'Rất tốt! Thử luyện thêm 1 lượt để đạt 9–10 điểm.',
  };
}

/**
 * Renders a list of interactive Multiple-Choice questions (`mc_quizzes`).
 */
function renderMcQuizList(doc, container, quizzes, hostAdapter, opts = {}) {
  container.textContent = '';
  const items = Array.isArray(quizzes) ? quizzes : [];
  const total = items.length;
  let answeredCount = 0;
  let correctCount = 0;

  const head = createEl(doc, 'div', 'v3-subpane-head');
  const scorePill = createEl(doc, 'span', 'pill pill-indigo v3-score-pill', `Điểm: 0/${total}`);
  const resetBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Làm lại');
  resetBtn.type = 'button';
  head.appendChild(scorePill);
  head.appendChild(resetBtn);
  container.appendChild(head);

  const list = createEl(doc, 'div', 'quiz-list v3-quiz-list');
  container.appendChild(list);

  function updateScoreBadge() {
    scorePill.textContent = `Điểm: ${correctCount}/${total}${answeredCount > 0 ? ` (đã làm ${answeredCount}/${total})` : ''}`;
    scorePill.classList.toggle('pill-jade', answeredCount === total && correctCount >= Math.ceil(total * 0.7));
  }

  function buildCards() {
    answeredCount = 0;
    correctCount = 0;
    updateScoreBadge();
    list.textContent = '';

    items.forEach((q, idx) => {
      const card = createEl(doc, 'div', 'quiz-card v3-mc-card');
      const isScriptDistinction = q.type === 'simp_trad';

      // Top metadata row (Index + Type badge)
      const topRow = createEl(doc, 'div', 'v3-card-top');
      const numBadge = createEl(doc, 'span', 'v3-q-num', `Câu ${idx + 1}/${total}`);
      const typeMeta = MC_TYPE_META[q.type] || { label: q.type || 'Trắc nghiệm', cls: 'v3-tag-indigo' };
      const typeBadge = createEl(doc, 'span', `v3-type-badge ${typeMeta.cls}`, typeMeta.label);
      topRow.appendChild(numBadge);
      topRow.appendChild(typeBadge);
      card.appendChild(topRow);

      // Question prompt — protected with .vp-no-hide so Hide Pinyin/Vi never blanks out questions
      const qEl = createEl(doc, 'div', 'quiz-q vp-no-hide', q.question_vi || '');
      card.appendChild(qEl);

      // Optional sentence context box
      if (q.sentence_cn) {
        const sentRow = createEl(doc, 'div', 'quiz-sent v3-quiz-sent-row');
        if (isScriptDistinction || !HANZI_RE.test(q.sentence_cn)) {
          const rawSpan = createEl(doc, 'span', 'vp-no-hide', q.sentence_cn);
          sentRow.appendChild(rawSpan);
        } else {
          sentRow.appendChild(createCnSpan(doc, q.sentence_cn, q.sentence_tr || '', 'vp-no-hide'));
        }
        if (HANZI_RE.test(q.sentence_cn) && typeof hostAdapter?.speakChinese === 'function') {
          const spk = createEl(doc, 'button', 'ex-spk-btn', '🔊');
          spk.type = 'button';
          spk.title = 'Nghe đọc câu';
          spk.addEventListener('click', () => hostAdapter.speakChinese(q.sentence_cn));
          sentRow.appendChild(spk);
        }
        card.appendChild(sentRow);
      }

      // 4 Options — protected with .vp-no-hide
      const optsGrid = createEl(doc, 'div', 'quiz-opts');
      const expBox = createEl(doc, 'div', 'quiz-exp vp-no-hide hidden');
      let locked = false;

      const optButtons = [];
      (q.options || []).forEach((opt, optIdx) => {
        const optText = String(opt ?? '');
        const btn = createEl(doc, 'button', 'quiz-opt vp-no-hide');
        btn.type = 'button';

        const letter = createEl(doc, 'span', 'v3-opt-letter', `${String.fromCharCode(65 + optIdx)}. `);
        btn.appendChild(letter);

        if (!isScriptDistinction && HANZI_RE.test(optText)) {
          btn.appendChild(createCnSpan(doc, optText, '', 'vp-no-hide'));
        } else {
          btn.appendChild(createEl(doc, 'span', 'vp-no-hide', optText));
        }

        btn.addEventListener('click', () => {
          if (locked) return;
          locked = true;
          answeredCount += 1;
          const isRight = optText === q.answer;
          if (isRight) {
            correctCount += 1;
            btn.classList.add('correct');
          } else {
            btn.classList.add('wrong');
            for (const other of optButtons) {
              if (other.dataset.val === q.answer) other.classList.add('correct');
            }
          }
          for (const b of optButtons) b.disabled = true;

          expBox.textContent = `${isRight ? '✅ Chính xác! ' : '❌ Chưa đúng. '}${q.explanation_vi || `Đáp án đúng: ${q.answer}`}`;
          expBox.classList.remove('hidden');
          expBox.classList.toggle('v3-exp-wrong', !isRight);

          updateScoreBadge();
          hostAdapter?.recordActivity?.(opts.activityKey || 'word_practice_mc');
        });

        btn.dataset.val = optText;
        optButtons.push(btn);
        optsGrid.appendChild(btn);
      });

      card.appendChild(optsGrid);
      card.appendChild(expBox);
      list.appendChild(card);
    });
  }

  resetBtn.addEventListener('click', buildCards);
  buildCards();
}

/**
 * Renders interactive Vietnamese → Chinese translation drills (`translation_drills`).
 */
function renderTranslationDrillList(doc, container, drills, hostAdapter, opts = {}) {
  container.textContent = '';
  const items = Array.isArray(drills) ? drills : [];
  const list = createEl(doc, 'div', 'v3-tr-list');
  container.appendChild(list);

  items.forEach((tr, idx) => {
    const card = createEl(doc, 'div', 'quiz-card v3-tr-card');

    const topRow = createEl(doc, 'div', 'v3-card-top');
    topRow.appendChild(createEl(doc, 'span', 'v3-q-num', `Bài dịch ${idx + 1}/${items.length}`));
    if (tr.level) {
      topRow.appendChild(createEl(doc, 'span', 'v3-type-badge v3-tag-indigo', tr.level));
    }
    card.appendChild(topRow);

    // Vietnamese prompt — protected so Hide Vietnamese never hides the task
    const promptEl = createEl(doc, 'div', 'v3-tr-prompt vp-no-hide', tr.vietnamese_prompt || '');
    card.appendChild(promptEl);

    // Required words badges
    if (Array.isArray(tr.required_words) && tr.required_words.length > 0) {
      const reqRow = createEl(doc, 'div', 'v3-req-row');
      reqRow.appendChild(createEl(doc, 'span', 'v3-req-label vp-no-hide', 'Từ bắt buộc:'));
      for (const rw of tr.required_words) {
        const chip = createEl(doc, 'span', 'v3-req-chip');
        chip.appendChild(createCnSpan(doc, rw, '', ''));
        reqRow.appendChild(chip);
      }
      card.appendChild(reqRow);
    }

    // Pinyin hint (toggleable via Hide Pinyin / Click-to-Peek!)
    if (tr.hint_pinyin) {
      const pyRow = createEl(doc, 'div', 'v3-tr-hint-row');
      pyRow.appendChild(createEl(doc, 'span', 'v3-hint-prefix vp-no-hide', 'Gợi ý Pinyin: '));
      pyRow.appendChild(createEl(doc, 'span', 'vp-pinyin v3-tr-pinyin', tr.hint_pinyin));
      card.appendChild(pyRow);
    }

    // Textarea input
    const textarea = doc.createElement('textarea');
    textarea.className = 'v3-tr-input';
    textarea.rows = 2;
    textarea.placeholder = 'Nhập câu tiếng Trung (Giản thể hoặc Phồn thể đều được chấm chính xác)...';
    card.appendChild(textarea);

    // Action buttons
    const actions = createEl(doc, 'div', 'btn-row-tight v3-tr-actions');
    const btnGrade = createEl(doc, 'button', 'btn btn-indigo-sm', '✅ Chấm điểm');
    btnGrade.type = 'button';

    const btnMic = createEl(doc, 'button', 'btn btn-surface-sm', '🎤 Thu âm');
    btnMic.type = 'button';
    btnMic.title = 'Nói tiếng Trung để điền tự động';

    const btnRef = createEl(doc, 'button', 'btn btn-surface-sm', '👁 Đáp án chuẩn');
    btnRef.type = 'button';

    actions.appendChild(btnGrade);
    actions.appendChild(btnMic);
    actions.appendChild(btnRef);
    card.appendChild(actions);

    const feedbackBox = createEl(doc, 'div', 'v3-tr-feedback vp-no-hide hidden');
    card.appendChild(feedbackBox);

    const refBox = createEl(doc, 'div', 'v3-tr-ref hidden');
    const refTop = createEl(doc, 'div', 'v3-tr-ref-top');
    refTop.appendChild(createCnSpan(doc, tr.reference_cn || '', tr.reference_tr || '', 'v3-tr-ref-cn'));
    const btnSpeakRef = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe');
    btnSpeakRef.type = 'button';
    btnSpeakRef.addEventListener('click', () => hostAdapter?.speakChinese?.(tr.reference_cn));
    refTop.appendChild(btnSpeakRef);
    refBox.appendChild(refTop);

    if (tr.reference_pinyin || tr.hint_pinyin) {
      refBox.appendChild(createEl(doc, 'div', 'vp-pinyin v3-tr-ref-py', tr.reference_pinyin || tr.hint_pinyin));
    }
    if (tr.grammar_note_vi) {
      refBox.appendChild(createEl(doc, 'div', 'v3-tr-grammar vp-no-hide', `💡 ${tr.grammar_note_vi}`));
    }
    card.appendChild(refBox);

    btnRef.addEventListener('click', () => {
      const hidden = refBox.classList.toggle('hidden');
      btnRef.textContent = hidden ? '👁 Đáp án chuẩn' : '🙈 Ẩn đáp án';
    });

    btnMic.addEventListener('click', () => {
      if (typeof hostAdapter?.startChineseListening === 'function') {
        hostAdapter.startChineseListening((transcript) => {
          if (transcript) {
            textarea.value = transcript;
            textarea.focus();
          }
        });
      } else {
        hostAdapter?.showToast?.('Trình duyệt hiện tại chưa bật nhận diện giọng nói tiếng Trung.');
      }
    });

    btnGrade.addEventListener('click', async () => {
      const userAnswerCn = textarea.value.trim();
      btnGrade.disabled = true;
      btnGrade.textContent = '⏳ Đang chấm...';
      try {
        let res;
        if (typeof hostAdapter?.gradeTranslation === 'function') {
          res = await hostAdapter.gradeTranslation({
            vietnamesePrompt: tr.vietnamese_prompt,
            requiredWords: tr.required_words || [],
            userAnswerCn,
            referenceCn: tr.reference_cn || '',
          });
        } else {
          res = fallbackGradeOffline({
            vietnamesePrompt: tr.vietnamese_prompt,
            requiredWords: tr.required_words || [],
            userAnswerCn,
            referenceCn: tr.reference_cn || '',
          });
        }

        const score = Number(res?.score_10 ?? 0);
        feedbackBox.textContent = '';
        feedbackBox.classList.remove('hidden', 'ok', 'warn', 'err');
        feedbackBox.classList.add(score >= 8 ? 'ok' : score >= 5 ? 'warn' : 'err');

        const scoreLine = createEl(
          doc,
          'div',
          'v3-tr-score-line',
          `Điểm: ${score}/10 ${score >= 8 ? '🎉' : score >= 5 ? '👍' : '💪'}`,
        );
        feedbackBox.appendChild(scoreLine);
        if (res?.grammar_feedback_vi) {
          feedbackBox.appendChild(createEl(doc, 'div', 'v3-tr-fb-text', res.grammar_feedback_vi));
        }
        if (res?.encouragement_vi) {
          feedbackBox.appendChild(createEl(doc, 'div', 'v3-tr-enc', res.encouragement_vi));
        }

        hostAdapter?.recordActivity?.(opts.activityKey || 'word_practice_translation');
      } catch {
        feedbackBox.textContent = 'Không chấm được lúc này — hãy đối chiếu đáp án chuẩn bên dưới.';
        feedbackBox.classList.remove('hidden');
      } finally {
        btnGrade.disabled = false;
        btnGrade.textContent = '✅ Chấm điểm';
      }
    });

    list.appendChild(card);
  });
}

/**
 * Built-in interactive Word-Order Puzzle renderer (used when hostAdapter does not supply one).
 */
function renderBuiltInWordOrderList(doc, container, puzzles, hostAdapter) {
  container.textContent = '';
  const list = createEl(doc, 'div', 'wo-list');
  container.appendChild(list);

  (puzzles || []).forEach((puzzle, idx) => {
    const card = createEl(doc, 'div', 'wo-card v3-wo-card');
    const tokensShuffled = Array.isArray(puzzle.tokens_shuffled) ? puzzle.tokens_shuffled : [];
    const tokensAnswer = Array.isArray(puzzle.tokens_answer) ? puzzle.tokens_answer : [];
    const answerJoined = tokensAnswer.join('');

    const promptRow = createEl(doc, 'div', 'wo-prompt-row');
    const meaning = createEl(doc, 'div', 'wo-meaning vp-no-hide', `${idx + 1}. ${puzzle.meaning_vi || 'Sắp xếp thành câu tiếng Trung hoàn chỉnh:'}`);
    const spkBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe câu mẫu');
    spkBtn.type = 'button';
    spkBtn.addEventListener('click', () => hostAdapter?.speakChinese?.(puzzle.target_cn || answerJoined));
    promptRow.appendChild(meaning);
    promptRow.appendChild(spkBtn);
    card.appendChild(promptRow);

    const tray = createEl(doc, 'div', 'wo-tray');
    const bank = createEl(doc, 'div', 'wo-bank');
    const actions = createEl(doc, 'div', 'btn-row-tight');
    const btnCheck = createEl(doc, 'button', 'btn btn-indigo-sm', '✅ Kiểm tra');
    btnCheck.type = 'button';
    const btnReset = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Xếp lại');
    btnReset.type = 'button';
    actions.appendChild(btnCheck);
    actions.appendChild(btnReset);

    const feedback = createEl(doc, 'div', 'wo-feedback vp-no-hide hidden');

    let pickedIndices = [];

    function renderChips() {
      tray.textContent = '';
      tray.classList.remove('ok', 'err');
      if (pickedIndices.length === 0) {
        tray.appendChild(createEl(doc, 'span', 'wo-placeholder', 'Bấm lần lượt các thẻ từ bên dưới để ghép câu...'));
      } else {
        pickedIndices.forEach((bankIdx, pos) => {
          const tok = tokensShuffled[bankIdx];
          const chip = createEl(doc, 'button', 'wo-chip in-tray');
          chip.type = 'button';
          chip.appendChild(createCnSpan(doc, tok, '', ''));
          chip.addEventListener('click', () => {
            pickedIndices.splice(pos, 1);
            feedback.classList.add('hidden');
            renderChips();
          });
          tray.appendChild(chip);
        });
      }

      bank.textContent = '';
      tokensShuffled.forEach((tok, bankIdx) => {
        const isUsed = pickedIndices.includes(bankIdx);
        const chip = createEl(doc, 'button', isUsed ? 'wo-chip used' : 'wo-chip');
        chip.type = 'button';
        chip.disabled = isUsed;
        chip.appendChild(createCnSpan(doc, tok, '', ''));
        chip.addEventListener('click', () => {
          if (pickedIndices.includes(bankIdx)) return;
          pickedIndices.push(bankIdx);
          feedback.classList.add('hidden');
          renderChips();
        });
        bank.appendChild(chip);
      });
    }

    btnCheck.addEventListener('click', () => {
      if (pickedIndices.length === 0) {
        hostAdapter?.showToast?.('Hãy bấm chọn các thẻ từ để ghép câu trước nhé!');
        return;
      }
      const built = pickedIndices.map((i) => tokensShuffled[i]).join('');
      const isOk = built === answerJoined;
      tray.classList.toggle('ok', isOk);
      tray.classList.toggle('err', !isOk);
      feedback.textContent = '';
      feedback.classList.remove('hidden', 'ok', 'err');
      feedback.classList.add(isOk ? 'ok' : 'err');

      const line = createEl(doc, 'div', '', isOk ? '✅ Chính xác hoàn toàn!' : '❌ Trật tự từ chưa đúng. Câu chuẩn là:');
      feedback.appendChild(line);

      const meta = createEl(doc, 'div', 'wo-feedback-meta');
      meta.appendChild(createCnSpan(doc, puzzle.target_cn || answerJoined, puzzle.target_tr || '', ''));
      if (puzzle.target_py) {
        meta.appendChild(createEl(doc, 'div', 'vp-pinyin', puzzle.target_py));
      }
      feedback.appendChild(meta);

      if (isOk) hostAdapter?.recordActivity?.('word_practice_order');
    });

    btnReset.addEventListener('click', () => {
      pickedIndices = [];
      feedback.classList.add('hidden');
      renderChips();
    });

    card.appendChild(tray);
    card.appendChild(bank);
    card.appendChild(actions);
    card.appendChild(feedback);
    list.appendChild(card);
    renderChips();
  });
}

/**
 * Renders an interactive 4×4 Matching board (`matching_4x4`).
 */
function renderMatching4x4Card(doc, container, matching, hostAdapter) {
  if (!matching || !Array.isArray(matching.pairs) || matching.pairs.length < 2) return;

  const card = createEl(doc, 'div', 'v3-variant-card v3-match-card-wrap');
  const head = createEl(doc, 'div', 'v3-variant-head');
  head.appendChild(createEl(doc, 'h4', 'v3-variant-title', '🧩 Ghép cặp 4×4 (Chữ Hán ↔ Nghĩa Việt)'));
  const progressBadge = createEl(doc, 'span', 'pill pill-indigo', `Đã ghép: 0/${matching.pairs.length}`);
  const resetBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Chơi lại');
  resetBtn.type = 'button';
  const rightMeta = createEl(doc, 'div', 'v3-variant-head-right');
  rightMeta.appendChild(progressBadge);
  rightMeta.appendChild(resetBtn);
  head.appendChild(rightMeta);
  card.appendChild(head);

  card.appendChild(createEl(doc, 'p', 'muted-sm vp-no-hide', 'Chạm 1 thẻ chữ Hán bên trái rồi chạm 1 thẻ nghĩa tiếng Việt bên phải để nối cặp chuẩn.'));

  const grid = createEl(doc, 'div', 'v3-match-grid');
  const statusBanner = createEl(doc, 'div', 'v3-match-done vp-no-hide hidden');
  card.appendChild(grid);
  card.appendChild(statusBanner);

  const leftItems = Array.isArray(matching.shuffled_cn) && matching.shuffled_cn.length > 0
    ? matching.shuffled_cn
    : matching.pairs;
  const rightItems = Array.isArray(matching.shuffled_vi) && matching.shuffled_vi.length > 0
    ? matching.shuffled_vi
    : matching.pairs;

  function buildBoard() {
    grid.textContent = '';
    statusBanner.classList.add('hidden');
    statusBanner.textContent = '';

    const leftCol = createEl(doc, 'div', 'v3-match-col');
    const rightCol = createEl(doc, 'div', 'v3-match-col');
    grid.appendChild(leftCol);
    grid.appendChild(rightCol);

    const matchedIds = new Set();
    let selectedLeft = null;
    let selectedRight = null;
    let busy = false;

    const leftButtons = new Map();
    const rightButtons = new Map();

    const updateProgress = () => {
      const total = matching.pairs.length;
      progressBadge.textContent = `Đã ghép: ${matchedIds.size}/${total}`;
      progressBadge.classList.toggle('pill-jade', matchedIds.size === total);
      if (matchedIds.size === total) {
        statusBanner.textContent = `🎉 Xuất sắc! Bạn đã hoàn thành ghép ${total}/${total} cặp chính xác!`;
        statusBanner.classList.remove('hidden');
        hostAdapter?.recordActivity?.('word_practice_matching');
      }
    };

    const evaluatePair = () => {
      if (!selectedLeft || !selectedRight) return;
      const lId = selectedLeft.dataset.pairId;
      const rId = selectedRight.dataset.pairId;

      if (lId === rId) {
        matchedIds.add(lId);
        selectedLeft.classList.remove('selected');
        selectedRight.classList.remove('selected');
        selectedLeft.classList.add('v3-match-matched');
        selectedRight.classList.add('v3-match-matched');
        selectedLeft.disabled = true;
        selectedRight.disabled = true;
        selectedLeft = null;
        selectedRight = null;
        updateProgress();
      } else {
        busy = true;
        const lEl = selectedLeft;
        const rEl = selectedRight;
        lEl.classList.remove('selected');
        rEl.classList.remove('selected');
        lEl.classList.add('v3-match-wrong');
        rEl.classList.add('v3-match-wrong');
        selectedLeft = null;
        selectedRight = null;
        setTimeout(() => {
          lEl.classList.remove('v3-match-wrong');
          rEl.classList.remove('v3-match-wrong');
          busy = false;
        }, 460);
      }
    };

    for (const item of leftItems) {
      const btn = createEl(doc, 'button', 'v3-match-card v3-match-cn');
      btn.type = 'button';
      btn.dataset.pairId = item.id;

      const hanziLine = createEl(doc, 'div', 'v3-match-hanzi');
      hanziLine.appendChild(createCnSpan(doc, item.cn, item.tr || '', ''));
      btn.appendChild(hanziLine);

      if (item.py) {
        btn.appendChild(createEl(doc, 'div', 'v3-match-py vp-pinyin', item.py));
      }

      btn.addEventListener('click', () => {
        if (busy || matchedIds.has(item.id)) return;
        if (selectedLeft === btn) {
          btn.classList.remove('selected');
          selectedLeft = null;
          return;
        }
        if (selectedLeft) selectedLeft.classList.remove('selected');
        selectedLeft = btn;
        btn.classList.add('selected');
        evaluatePair();
      });

      leftButtons.set(item.id, btn);
      leftCol.appendChild(btn);
    }

    for (const item of rightItems) {
      const btn = createEl(doc, 'button', 'v3-match-card v3-match-vi vp-no-hide');
      btn.type = 'button';
      btn.dataset.pairId = item.id;
      btn.textContent = item.vi || '';

      btn.addEventListener('click', () => {
        if (busy || matchedIds.has(item.id)) return;
        if (selectedRight === btn) {
          btn.classList.remove('selected');
          selectedRight = null;
          return;
        }
        if (selectedRight) selectedRight.classList.remove('selected');
        selectedRight = btn;
        btn.classList.add('selected');
        evaluatePair();
      });

      rightButtons.set(item.id, btn);
      rightCol.appendChild(btn);
    }

    updateProgress();
  }

  resetBtn.addEventListener('click', buildBoard);
  buildBoard();
  container.appendChild(card);
}

/**
 * Renders True/False context drills (`true_false`).
 */
function renderTrueFalseSection(doc, container, items, hostAdapter) {
  if (!Array.isArray(items) || items.length === 0) return;

  const section = createEl(doc, 'div', 'v3-variant-card');
  const head = createEl(doc, 'div', 'v3-variant-head');
  head.appendChild(createEl(doc, 'h4', 'v3-variant-title', '⚖️ Đúng / Sai ngữ cảnh'));
  head.appendChild(createEl(doc, 'span', 'v3-type-badge v3-tag-indigo', `${items.length} câu`));
  section.appendChild(head);

  const stack = createEl(doc, 'div', 'v3-variant-stack');
  items.forEach((tf, idx) => {
    const itemEl = createEl(doc, 'div', 'v3-tf-card');
    const sentRow = createEl(doc, 'div', 'v3-tf-sent-row');
    const sentText = tf.sentence_cn || tf.statement_cn || '';
    sentRow.appendChild(createCnSpan(doc, sentText, tf.sentence_tr || '', 'v3-tf-cn'));
    if (HANZI_RE.test(sentText)) {
      const spk = createEl(doc, 'button', 'ex-spk-btn', '🔊');
      spk.type = 'button';
      spk.addEventListener('click', () => hostAdapter?.speakChinese?.(sentText));
      sentRow.appendChild(spk);
    }
    itemEl.appendChild(sentRow);

    if (tf.statement_py) {
      itemEl.appendChild(createEl(doc, 'div', 'vp-pinyin v3-tf-py', tf.statement_py));
    }

    itemEl.appendChild(
      createEl(doc, 'div', 'v3-tf-claim vp-no-hide', `${idx + 1}. ${tf.claim_vi || tf.statement_vi || ''}`),
    );

    const btnRow = createEl(doc, 'div', 'v3-tf-actions');
    const btnTrue = createEl(doc, 'button', 'btn btn-surface-sm v3-tf-btn vp-no-hide', '✅ Đúng');
    btnTrue.type = 'button';
    const btnFalse = createEl(doc, 'button', 'btn btn-surface-sm v3-tf-btn vp-no-hide', '❌ Sai');
    btnFalse.type = 'button';
    btnRow.appendChild(btnTrue);
    btnRow.appendChild(btnFalse);
    itemEl.appendChild(btnRow);

    const exp = createEl(doc, 'div', 'quiz-exp vp-no-hide hidden');
    itemEl.appendChild(exp);

    let done = false;
    const choose = (choice) => {
      if (done) return;
      done = true;
      const isRight = choice === Boolean(tf.is_true);
      btnTrue.disabled = true;
      btnFalse.disabled = true;
      (choice ? btnTrue : btnFalse).classList.add(isRight ? 'v3-btn-ok' : 'v3-btn-err');
      if (!isRight) {
        (tf.is_true ? btnTrue : btnFalse).classList.add('v3-btn-ok');
      }
      exp.textContent = `${isRight ? '✅ Chuẩn xác! ' : '❌ Chưa đúng. '}${tf.explanation_vi || ''}`;
      exp.classList.remove('hidden');
      exp.classList.toggle('v3-exp-wrong', !isRight);
      hostAdapter?.recordActivity?.('word_practice_tf');
    };

    btnTrue.addEventListener('click', () => choose(true));
    btnFalse.addEventListener('click', () => choose(false));
    stack.appendChild(itemEl);
  });

  section.appendChild(stack);
  container.appendChild(section);
}

/**
 * Renders Spot-Error drills (`spot_error`).
 */
function renderSpotErrorSection(doc, container, items, hostAdapter) {
  if (!Array.isArray(items) || items.length === 0) return;

  const section = createEl(doc, 'div', 'v3-variant-card');
  const head = createEl(doc, 'div', 'v3-variant-head');
  head.appendChild(createEl(doc, 'h4', 'v3-variant-title', '🔎 Tìm & sửa lỗi sai'));
  head.appendChild(createEl(doc, 'span', 'v3-type-badge v3-tag-coral', `${items.length} câu`));
  section.appendChild(head);

  const stack = createEl(doc, 'div', 'v3-variant-stack');
  items.forEach((se, idx) => {
    const itemEl = createEl(doc, 'div', 'v3-spot-card');
    itemEl.appendChild(createEl(doc, 'div', 'quiz-q vp-no-hide', `${idx + 1}. ${se.prompt_vi || se.question_vi || ''}`));

    if (se.sentence_display) {
      const disp = createEl(doc, 'div', 'quiz-sent v3-spot-display vp-no-hide');
      if (HANZI_RE.test(se.sentence_display)) {
        disp.appendChild(createCnSpan(doc, se.sentence_display, '', 'vp-no-hide'));
      } else {
        disp.textContent = se.sentence_display;
      }
      itemEl.appendChild(disp);
    }

    const optsGrid = createEl(doc, 'div', 'quiz-opts');
    const exp = createEl(doc, 'div', 'quiz-exp vp-no-hide hidden');
    let locked = false;
    const btns = [];

    (se.options || []).forEach((opt, oIdx) => {
      const val = String(opt ?? '');
      const btn = createEl(doc, 'button', 'quiz-opt vp-no-hide');
      btn.type = 'button';
      btn.dataset.val = val;
      btn.appendChild(createEl(doc, 'span', 'v3-opt-letter', `${String.fromCharCode(65 + oIdx)}. `));
      if (HANZI_RE.test(val)) {
        btn.appendChild(createCnSpan(doc, val, '', 'vp-no-hide'));
      } else {
        btn.appendChild(createEl(doc, 'span', 'vp-no-hide', val));
      }

      btn.addEventListener('click', () => {
        if (locked) return;
        locked = true;
        const ok = val === se.answer;
        btn.classList.add(ok ? 'correct' : 'wrong');
        if (!ok) {
          for (const b of btns) {
            if (b.dataset.val === se.answer) b.classList.add('correct');
          }
        }
        for (const b of btns) b.disabled = true;

        exp.textContent = '';
        exp.appendChild(createEl(doc, 'span', '', `${ok ? '✅ Sửa chuẩn! ' : '❌ Chưa đúng. '}${se.explanation_vi || ''}`));
        if (se.corrected_cn) {
          const corrLine = createEl(doc, 'div', 'v3-spot-corrected');
          corrLine.appendChild(createEl(doc, 'span', '', 'Câu chuẩn: '));
          corrLine.appendChild(createCnSpan(doc, se.corrected_cn, se.corrected_tr || '', ''));
          exp.appendChild(corrLine);
        }
        exp.classList.remove('hidden');
        exp.classList.toggle('v3-exp-wrong', !ok);
        hostAdapter?.recordActivity?.('word_practice_spot');
      });

      btns.push(btn);
      optsGrid.appendChild(btn);
    });

    itemEl.appendChild(optsGrid);
    itemEl.appendChild(exp);
    stack.appendChild(itemEl);
  });

  section.appendChild(stack);
  container.appendChild(section);
}

/**
 * Renders Audio Quiz drills (`audio_quiz`).
 */
function renderAudioQuizSection(doc, container, items, hostAdapter) {
  if (!Array.isArray(items) || items.length === 0) return;

  const section = createEl(doc, 'div', 'v3-variant-card');
  const head = createEl(doc, 'div', 'v3-variant-head');
  head.appendChild(createEl(doc, 'h4', 'v3-variant-title', '🎧 Nghe đọc chọn chữ Hán'));
  head.appendChild(createEl(doc, 'span', 'v3-type-badge v3-tag-jade', `${items.length} câu`));
  section.appendChild(head);

  const stack = createEl(doc, 'div', 'v3-variant-stack');
  items.forEach((aq, idx) => {
    const itemEl = createEl(doc, 'div', 'v3-audio-card');
    itemEl.appendChild(createEl(doc, 'div', 'quiz-q vp-no-hide', `${idx + 1}. ${aq.question_vi || 'Nghe phát âm và chọn chữ Hán đúng:'}`));

    const controls = createEl(doc, 'div', 'v3-audio-controls');
    const playBtn = createEl(doc, 'button', 'btn btn-coral-sm', '🔊 Nghe câu/từ');
    playBtn.type = 'button';
    playBtn.addEventListener('click', () => {
      if (typeof hostAdapter?.speakChinese === 'function') {
        hostAdapter.speakChinese(aq.audio_text_cn || aq.answer_cn || '');
      } else {
        hostAdapter?.showToast?.(`Âm cần nghe: ${aq.hint_py || aq.audio_text_cn}`);
      }
    });

    const slowBtn = createEl(doc, 'button', 'btn btn-surface-sm', '🐢 Nghe chậm');
    slowBtn.type = 'button';
    slowBtn.addEventListener('click', () => {
      hostAdapter?.speakChinese?.(aq.audio_text_cn || aq.answer_cn || '', 0.72);
    });

    controls.appendChild(playBtn);
    controls.appendChild(slowBtn);
    if (aq.hint_py) {
      const peekHint = createEl(doc, 'span', 'v3-audio-hint-wrap');
      peekHint.appendChild(createEl(doc, 'span', 'vp-pinyin v3-audio-py-chip', aq.hint_py));
      controls.appendChild(peekHint);
    }
    itemEl.appendChild(controls);

    const optsGrid = createEl(doc, 'div', 'quiz-opts');
    const exp = createEl(doc, 'div', 'quiz-exp vp-no-hide hidden');
    let locked = false;
    const btns = [];
    const targetAns = aq.answer_cn || aq.answer;

    (aq.options || []).forEach((opt) => {
      const optCn = typeof opt === 'string' ? opt : String(opt?.cn || '');
      const optTr = typeof opt === 'object' ? String(opt?.tr || '') : '';
      const optVi = typeof opt === 'object' ? String(opt?.vi || '') : '';

      const btn = createEl(doc, 'button', 'quiz-opt v3-audio-opt vp-no-hide');
      btn.type = 'button';
      btn.dataset.val = optCn;
      btn.appendChild(createCnSpan(doc, optCn, optTr, 'v3-choice-cn'));
      if (optVi) {
        btn.appendChild(createEl(doc, 'span', 'v3-choice-vi vp-vi', ` — ${optVi}`));
      }

      btn.addEventListener('click', () => {
        if (locked) return;
        locked = true;
        const ok = optCn === targetAns;
        btn.classList.add(ok ? 'correct' : 'wrong');
        if (!ok) {
          for (const b of btns) {
            if (b.dataset.val === targetAns) b.classList.add('correct');
          }
        }
        for (const b of btns) b.disabled = true;

        exp.textContent = `${ok ? '✅ Nghe rất chuẩn! ' : '❌ Chưa đúng. '}${aq.explanation_vi || ''}`;
        exp.classList.remove('hidden');
        exp.classList.toggle('v3-exp-wrong', !ok);
        hostAdapter?.recordActivity?.('word_practice_audio');
      });

      btns.push(btn);
      optsGrid.appendChild(btn);
    });

    itemEl.appendChild(optsGrid);
    itemEl.appendChild(exp);
    stack.appendChild(itemEl);
  });

  section.appendChild(stack);
  container.appendChild(section);
}

/**
 * Renders Image Guess drill (`image_guess`) using `mountQuizVisualImage` (zero answer leak).
 */
function renderImageGuessSection(doc, container, drill, wordObj, hostAdapter, cleanupRoot) {
  if (!drill || typeof drill !== 'object') return;

  const section = createEl(doc, 'div', 'v3-variant-card v3-img-guess-card');
  const head = createEl(doc, 'div', 'v3-variant-head');
  head.appendChild(createEl(doc, 'h4', 'v3-variant-title', '🖼️ Nhìn ảnh đoán từ'));
  if (drill.category_vi) {
    head.appendChild(createEl(doc, 'span', 'v3-type-badge v3-tag-amber', drill.category_vi));
  }
  section.appendChild(head);

  const visualSlot = createEl(doc, 'div', 'v3-img-guess-stage');
  section.appendChild(visualSlot);

  const visualCtrl = mountQuizVisualImage(visualSlot, wordObj, drill.blind_clue_svg, {
    shouldTryWebImage: drill.should_try_web_image,
  });
  if (visualCtrl?.destroy && cleanupRoot) {
    registerCleanup(cleanupRoot, () => visualCtrl.destroy());
  }

  if (drill.clue_vi) {
    section.appendChild(createEl(doc, 'div', 'v3-img-clue vp-no-hide', drill.clue_vi));
  }

  const optsGrid = createEl(doc, 'div', 'quiz-opts');
  const exp = createEl(doc, 'div', 'quiz-exp vp-no-hide hidden');
  let locked = false;
  const btns = [];
  const targetAns = drill.answer_cn || drill.answer;

  (drill.options || []).forEach((opt) => {
    const optCn = typeof opt === 'string' ? opt : String(opt?.cn || '');
    const optTr = typeof opt === 'object' ? String(opt?.tr || '') : '';
    const optPy = typeof opt === 'object' ? String(opt?.py || '') : '';

    const btn = createEl(doc, 'button', 'quiz-opt v3-img-opt vp-no-hide');
    btn.type = 'button';
    btn.dataset.val = optCn;
    btn.appendChild(createCnSpan(doc, optCn, optTr, 'v3-choice-cn'));
    if (optPy) {
      btn.appendChild(createEl(doc, 'span', 'vp-pinyin v3-choice-py', ` (${optPy})`));
    }

    btn.addEventListener('click', () => {
      if (locked) return;
      locked = true;
      const ok = optCn === targetAns;
      btn.classList.add(ok ? 'correct' : 'wrong');
      if (!ok) {
        for (const b of btns) {
          if (b.dataset.val === targetAns) b.classList.add('correct');
        }
      }
      for (const b of btns) b.disabled = true;

      exp.textContent = `${ok ? '✅ Đoán chính xác! ' : '❌ Chưa đúng. '}${drill.explanation_vi || ''}`;
      exp.classList.remove('hidden');
      exp.classList.toggle('v3-exp-wrong', !ok);
      hostAdapter?.recordActivity?.('word_practice_image');
    });

    btns.push(btn);
    optsGrid.appendChild(btn);
  });

  section.appendChild(optsGrid);
  section.appendChild(exp);
  container.appendChild(section);
}

/**
 * Renders the Related Words Chain tab + inline "⚡ Luyện chuỗi Từ liên quan (0-AI)" arena.
 */
function renderRelatedChainTab(doc, container, wordObj, pack, hostAdapter) {
  container.textContent = '';
  const chain = Array.isArray(pack?.related_chain) ? pack.related_chain : [];

  const topCard = createEl(doc, 'div', 'v3-related-hero');
  const titleWrap = createEl(doc, 'div', '');
  titleWrap.appendChild(createEl(doc, 'h4', 'v3-variant-title', `🔗 Chuỗi từ liên quan của “${pack.w || wordObj?.w || ''}”`));
  titleWrap.appendChild(
    createEl(
      doc,
      'p',
      'muted-sm vp-no-hide',
      chain.length > 0
        ? `Mở rộng ${chain.length} từ ghép & cận nghĩa — luyện nối tiếp ngay 0ms không cần AI.`
        : 'Chưa có từ ghép mở rộng trong từ điển cho mục từ này — bạn vẫn có thể bấm nút bên dưới để luyện chuỗi trộn.',
    ),
  );

  const btnChainDrill = createEl(doc, 'button', 'btn btn-coral-sm', '⚡ Luyện chuỗi Từ liên quan (0-AI)');
  btnChainDrill.type = 'button';

  topCard.appendChild(titleWrap);
  topCard.appendChild(btnChainDrill);
  container.appendChild(topCard);

  const chainArena = createEl(doc, 'div', 'v3-chain-arena hidden');
  container.appendChild(chainArena);

  let chainOpen = false;
  btnChainDrill.addEventListener('click', () => {
    if (chainOpen) {
      chainOpen = false;
      chainArena.classList.add('hidden');
      btnChainDrill.textContent = '⚡ Luyện chuỗi Từ liên quan (0-AI)';
      return;
    }
    chainOpen = true;
    btnChainDrill.textContent = '✕ Đóng bài luyện chuỗi';
    chainArena.classList.remove('hidden');
    chainArena.textContent = '';

    const chainPack = buildRelatedWordsPack(wordObj, chain, {
      seed: pack.seed || 0,
      scriptMode: getDisplayPrefs().scriptMode,
    });

    const banner = createEl(
      doc,
      'div',
      'v3-chain-banner',
      `⚡ Đang luyện chuỗi ${chainPack.stats.node_count} từ (${chainPack.seed_code}) — Trắc nghiệm tổng hợp + Ghép cặp 4×4`,
    );
    chainArena.appendChild(banner);

    const matchSlot = createEl(doc, 'div', '');
    renderMatching4x4Card(doc, matchSlot, chainPack.chain_matching_4x4, hostAdapter);
    chainArena.appendChild(matchSlot);

    const mcSlot = createEl(doc, 'div', '');
    renderMcQuizList(doc, mcSlot, chainPack.chain_mc_quizzes, hostAdapter, {
      activityKey: 'word_practice_related_chain',
    });
    chainArena.appendChild(mcSlot);
  });

  if (chain.length === 0) return;

  const grid = createEl(doc, 'div', 'v3-related-grid');
  for (const rel of chain) {
    const card = createEl(doc, 'div', 'v3-related-card');
    const info = createEl(doc, 'div', 'v3-related-info');

    const headLine = createEl(doc, 'div', 'v3-related-head');
    headLine.appendChild(createCnSpan(doc, rel.w, rel.tr || '', 'v3-related-hanzi'));
    if (rel.py) headLine.appendChild(createEl(doc, 'span', 'vp-pinyin v3-related-py', rel.py));
    if (rel.hv) headLine.appendChild(createEl(doc, 'span', 'v3-related-hv', rel.hv));
    if (rel.hsk) headLine.appendChild(createEl(doc, 'span', 'ac-hsk', rel.hsk));
    info.appendChild(headLine);

    if (rel.vi) {
      info.appendChild(createEl(doc, 'div', 'vp-vi v3-related-vi', rel.vi));
    }

    const actions = createEl(doc, 'div', 'v3-related-actions');
    const btnPractice = createEl(doc, 'button', 'btn btn-indigo-sm', '📝 Làm 10+10+10 bài của từ này');
    btnPractice.type = 'button';
    btnPractice.addEventListener('click', () => {
      if (typeof hostAdapter?.openWordDetail === 'function') {
        const maybePromise = hostAdapter.openWordDetail(rel.w, { subtab: 'practice' });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(() => hostAdapter?.switchDetailSubtab?.('practice')).catch(() => {});
        } else {
          hostAdapter?.switchDetailSubtab?.('practice');
        }
      }
    });

    const btnLookup = createEl(doc, 'button', 'btn btn-surface-sm', '🔍 Tra từ');
    btnLookup.type = 'button';
    btnLookup.addEventListener('click', () => {
      hostAdapter?.openWordDetail?.(rel.w, { subtab: 'dict' });
    });

    actions.appendChild(btnPractice);
    actions.appendChild(btnLookup);
    card.appendChild(info);
    card.appendChild(actions);
    grid.appendChild(card);
  }
  container.appendChild(grid);
}

/**
 * Main v3 Word Practice Pane (rendered inside Word Detail → Bài tập subtab).
 *
 * @param {HTMLElement} paneEl
 * @param {object} wordObj
 * @param {object} packV3
 * @param {object} [hostAdapter]
 * @returns {{ setSeed: (seed: number) => void, switchGroup: (id: string) => void, getPack: () => object, destroy: () => void } | null}
 */
export function renderWordPracticeV3Pane(paneEl, wordObj, packV3, hostAdapter = {}) {
  if (!paneEl || typeof paneEl.ownerDocument === 'undefined') return null;
  const doc = paneEl.ownerDocument;

  runCleanup(paneEl);

  let currentPack =
    packV3 && Array.isArray(packV3.mc_quizzes) && packV3.mc_quizzes.length > 0
      ? packV3
      : buildWordPracticePackV3(wordObj, { seed: 0, scriptMode: getDisplayPrefs().scriptMode });

  let activeGroup = hostAdapter?.initialGroup || 'mc';

  function renderAll() {
    runCleanup(paneEl);
    paneEl.textContent = '';

    const root = createEl(doc, 'div', 'v3-practice-root');
    paneEl.appendChild(root);

    // 1. Hero Header Bar
    const hero = createEl(doc, 'div', 'card v3-practice-hero');
    const heroTop = createEl(doc, 'div', 'v3-hero-top');

    const titleBlock = createEl(doc, 'div', 'v3-hero-title-block');
    const kickerRow = createEl(doc, 'div', 'v3-hero-kicker-row');
    kickerRow.appendChild(createEl(doc, 'span', 'kicker', '72.000 từ × 10 = 720.000+ bài tập sẵn sàng 0ms'));
    const seedBadge = createEl(
      doc,
      'span',
      'v3-seed-badge',
      currentPack.seed_code || seedToCode(currentPack.seed || 0),
    );
    kickerRow.appendChild(seedBadge);
    if (currentPack.profile_meta?.label_vi) {
      kickerRow.appendChild(createEl(doc, 'span', 'v3-profile-badge', currentPack.profile_meta.label_vi));
    }
    titleBlock.appendChild(kickerRow);

    const h2 = createEl(doc, 'h2', 'v3-hero-word-title');
    h2.appendChild(createEl(doc, 'span', '', 'Luyện tập: '));
    h2.appendChild(createCnSpan(doc, currentPack.w || wordObj?.w || '', currentPack.tr || '', 'v3-hero-hanzi'));
    if (currentPack.py) {
      h2.appendChild(createEl(doc, 'span', 'vp-pinyin v3-hero-py', ` (${currentPack.py})`));
    }
    titleBlock.appendChild(h2);

    heroTop.appendChild(titleBlock);
    hero.appendChild(heroTop);

    // Seed + Quick Action Controls
    const heroActions = createEl(doc, 'div', 'v3-hero-actions');

    const btnNewSeed = createEl(doc, 'button', 'btn btn-coral-sm', '🎲 Tạo đề mới (0-AI)');
    btnNewSeed.type = 'button';
    btnNewSeed.dataset.action = 'new-seed';
    btnNewSeed.addEventListener('click', () => {
      const nextSeed = (((Date.now() & 0xffff) ^ ((Math.random() * 0xffff) | 0)) >>> 0) || 1337;
      currentPack = generateRandomExerciseVariant(wordObj, nextSeed, {
        prevSeed: currentPack.seed || 0,
        scriptMode: getDisplayPrefs().scriptMode,
      });
      renderAll();
      hostAdapter?.showToast?.(`Đã tạo đề mới 0ms (${currentPack.seed_code})!`);
    });

    const btnOrigSeed = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Đề gốc #0');
    btnOrigSeed.type = 'button';
    btnOrigSeed.dataset.action = 'reset-seed';
    btnOrigSeed.disabled = (currentPack.seed || 0) === 0;
    btnOrigSeed.addEventListener('click', () => {
      currentPack = buildWordPracticePackV3(wordObj, {
        seed: 0,
        scriptMode: getDisplayPrefs().scriptMode,
      });
      renderAll();
      hostAdapter?.showToast?.('Đã quay lại Đề gốc #0000.');
    });

    const btnSpeak = createEl(doc, 'button', 'btn btn-surface-sm', '🔊 Nghe');
    btnSpeak.type = 'button';
    btnSpeak.addEventListener('click', () => hostAdapter?.speakChinese?.(currentPack.w || wordObj?.w || ''));

    const btnPronounce = createEl(doc, 'button', 'btn btn-surface-sm', '🎤 Phát âm');
    btnPronounce.type = 'button';
    btnPronounce.addEventListener('click', () => hostAdapter?.openPronounceModal?.(wordObj));

    const btnWrite = createEl(doc, 'button', 'btn btn-surface-sm', '✍️ Tập viết nét');
    btnWrite.type = 'button';
    btnWrite.addEventListener('click', () => hostAdapter?.switchDetailSubtab?.('hanzi'));

    heroActions.appendChild(btnNewSeed);
    heroActions.appendChild(btnOrigSeed);
    heroActions.appendChild(btnSpeak);
    heroActions.appendChild(btnPronounce);
    heroActions.appendChild(btnWrite);
    hero.appendChild(heroActions);
    root.appendChild(hero);

    // 2. 5-Pill Navigation Bar (compact & smooth horizontal scroll on Mobile 390px)
    const mcCount = (currentPack.mc_quizzes || []).length;
    const trCount = (currentPack.translation_drills || []).length;
    const woCount = (currentPack.word_order_puzzles || []).length;
    const relCount = (currentPack.related_chain || []).length;

    const pillDefs = [
      { id: 'mc', label: `Trắc nghiệm (${mcCount})` },
      { id: 'translation', label: `Dịch câu (${trCount})` },
      { id: 'word_order', label: `Xếp câu (${woCount})` },
      { id: 'variants', label: 'Biến thể mới (5 dạng)' },
      { id: 'related', label: relCount > 0 ? `Từ liên quan (${relCount})` : 'Từ liên quan' },
    ];

    const pillsBar = createEl(doc, 'div', 'v3-practice-pills');
    pillsBar.setAttribute('role', 'tablist');
    pillsBar.setAttribute('aria-label', '5 nhóm bài tập của từ');

    const panesWrap = createEl(doc, 'div', 'v3-practice-panes');
    const pillButtons = new Map();
    const paneNodes = new Map();

    // Build all 5 panes once per seed so switching pills NEVER wipes answers!
    for (const def of pillDefs) {
      const btn = createEl(doc, 'button', 'v3-pill-tab', def.label);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.dataset.group = def.id;
      btn.addEventListener('click', () => selectGroup(def.id));
      pillsBar.appendChild(btn);
      pillButtons.set(def.id, btn);

      const pEl = createEl(doc, 'div', 'v3-practice-subpane hidden');
      pEl.dataset.groupPane = def.id;
      panesWrap.appendChild(pEl);
      paneNodes.set(def.id, pEl);
    }

    root.appendChild(pillsBar);
    root.appendChild(panesWrap);

    // Populate Pane 1: MC Quizzes (10)
    renderMcQuizList(doc, paneNodes.get('mc'), currentPack.mc_quizzes || [], hostAdapter);

    // Populate Pane 2: Translation Drills (10)
    renderTranslationDrillList(
      doc,
      paneNodes.get('translation'),
      currentPack.translation_drills || [],
      hostAdapter,
    );

    // Populate Pane 3: Word-Order Puzzles (4)
    const woPane = paneNodes.get('word_order');
    if (typeof hostAdapter?.renderWordOrderPuzzleList === 'function') {
      hostAdapter.renderWordOrderPuzzleList(woPane, currentPack.word_order_puzzles || []);
      refreshScriptNodesInDom(woPane, (s) => toTraditional(s), getDisplayPrefs().scriptMode);
    } else {
      renderBuiltInWordOrderList(doc, woPane, currentPack.word_order_puzzles || [], hostAdapter);
    }

    // Populate Pane 4: 5 New 0-AI Variant Families
    const varPane = paneNodes.get('variants');
    const variants = currentPack.variants || {};
    const extra = Array.isArray(currentPack.extra_drills) ? currentPack.extra_drills : [];
    const tfItems = variants.true_false || variants.true_false_context || extra.filter((d) => d.type === 'true_false');
    const match4x4 = variants.matching_4x4 || extra.find((d) => d.type === 'matching_4x4');
    const spotItems = variants.spot_error || variants.error_spotting || extra.filter((d) => d.type === 'spot_error');
    const audioItems = variants.audio_quiz || variants.listening_choice || extra.filter((d) => d.type === 'audio_quiz');
    const imageGuess = variants.image_guess || extra.find((d) => d.type === 'image_guess');

    renderTrueFalseSection(doc, varPane, tfItems, hostAdapter);
    renderMatching4x4Card(doc, varPane, match4x4, hostAdapter);
    renderSpotErrorSection(doc, varPane, spotItems, hostAdapter);
    renderAudioQuizSection(doc, varPane, audioItems, hostAdapter);
    renderImageGuessSection(doc, varPane, imageGuess, wordObj, hostAdapter, paneEl);

    // Populate Pane 5: Related Chain
    renderRelatedChainTab(doc, paneNodes.get('related'), wordObj, currentPack, hostAdapter);

    function selectGroup(groupId) {
      activeGroup = paneNodes.has(groupId) ? groupId : 'mc';
      for (const [id, btn] of pillButtons.entries()) {
        const isOn = id === activeGroup;
        btn.classList.toggle('active', isOn);
        btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
      }
      for (const [id, node] of paneNodes.entries()) {
        node.classList.toggle('hidden', id !== activeGroup);
      }
    }

    selectGroup(activeGroup);
  }

  renderAll();

  return {
    setSeed(seed) {
      currentPack = buildWordPracticePackV3(wordObj, {
        seed,
        scriptMode: getDisplayPrefs().scriptMode,
      });
      renderAll();
    },
    switchGroup(groupId) {
      activeGroup = groupId;
      const btn = paneEl.querySelector(`.v3-pill-tab[data-group="${groupId}"]`);
      if (btn) btn.click();
    },
    getPack() {
      return currentPack;
    },
    destroy() {
      runCleanup(paneEl);
    },
  };
}

/**
 * Tab 3 Random 720,000-Exercise Studio ("🎲 Kho 720.000 Bài Tập Random 0-AI")
 * Lets users pick source (Toàn kho 72.000 từ / Sổ tay alibaba / Từ đang học) and count (6/10/15),
 * generate a fresh mixed drill in < 15ms, and practice immediately in place.
 *
 * @param {HTMLElement} containerEl
 * @param {object} [hostAdapter]
 * @returns {{ regenerate: (seed?: number) => object, destroy: () => void } | null}
 */
export function renderRandomCatalogStudio(containerEl, hostAdapter = {}) {
  if (!containerEl || typeof containerEl.ownerDocument === 'undefined') return null;
  const doc = containerEl.ownerDocument;

  runCleanup(containerEl);
  containerEl.textContent = '';

  const state = {
    source: 'catalog', // 'catalog' | 'alibaba' | 'learning'
    count: 10,
    drill: null,
  };

  const studio = createEl(doc, 'section', 'card v3-catalog-studio');
  containerEl.appendChild(studio);

  // Header
  const head = createEl(doc, 'div', 'v3-studio-head');
  const titleBox = createEl(doc, 'div', '');
  titleBox.appendChild(createEl(doc, 'span', 'kicker', '0-AI · 0 TOKEN · < 15MS'));
  titleBox.appendChild(createEl(doc, 'h2', 'v3-studio-title', '🎲 Kho 720.000 Bài Tập Random 0-AI'));
  titleBox.appendChild(
    createEl(
      doc,
      'p',
      'muted-sm vp-no-hide',
      'Sinh bộ bài tập trộn ngẫu nhiên (Trắc nghiệm, Đúng/Sai, Ghép cặp 4×4, Tìm lỗi sai, Dịch câu) trực tiếp trên máy.',
    ),
  );
  head.appendChild(titleBox);

  const metaBox = createEl(doc, 'div', 'v3-studio-meta');
  const seedBadge = createEl(doc, 'span', 'v3-seed-badge', 'SEED #0000');
  const speedBadge = createEl(doc, 'span', 'pill pill-jade', '0ms');
  metaBox.appendChild(seedBadge);
  metaBox.appendChild(speedBadge);
  head.appendChild(metaBox);
  studio.appendChild(head);

  // Controls Row (Source + Count + Generate button)
  const controls = createEl(doc, 'div', 'v3-studio-controls');

  const sourceGroup = createEl(doc, 'div', 'v3-studio-group');
  sourceGroup.appendChild(createEl(doc, 'span', 'v3-studio-label', 'Nguồn từ:'));
  const sourcePills = createEl(doc, 'div', 'v3-studio-pills');
  const sourceDefs = [
    { id: 'catalog', label: 'Toàn kho 72.000 từ' },
    { id: 'alibaba', label: 'Sổ tay alibaba' },
    { id: 'learning', label: 'Từ đang học' },
  ];
  const srcBtns = new Map();
  for (const s of sourceDefs) {
    const b = createEl(doc, 'button', 'v3-mini-pill', s.label);
    b.type = 'button';
    b.dataset.source = s.id;
    b.addEventListener('click', () => {
      state.source = s.id;
      syncControlButtons();
      generateAndRender();
    });
    sourcePills.appendChild(b);
    srcBtns.set(s.id, b);
  }
  sourceGroup.appendChild(sourcePills);

  const countGroup = createEl(doc, 'div', 'v3-studio-group');
  countGroup.appendChild(createEl(doc, 'span', 'v3-studio-label', 'Số lượng:'));
  const countPills = createEl(doc, 'div', 'v3-studio-pills');
  const cntBtns = new Map();
  for (const n of [6, 10, 15]) {
    const b = createEl(doc, 'button', 'v3-mini-pill', `${n} câu`);
    b.type = 'button';
    b.dataset.count = String(n);
    b.addEventListener('click', () => {
      state.count = n;
      syncControlButtons();
      generateAndRender();
    });
    countPills.appendChild(b);
    cntBtns.set(n, b);
  }
  countGroup.appendChild(countPills);

  const genBtn = createEl(doc, 'button', 'btn btn-coral', '🎲 Sinh bộ bài ngẫu nhiên mới (0-AI)');
  genBtn.type = 'button';
  genBtn.addEventListener('click', () => {
    const freshSeed = (((Date.now() & 0xffff) ^ ((Math.random() * 0xffff) | 0)) >>> 0) || 2026;
    generateAndRender(freshSeed);
    hostAdapter?.showToast?.(`Đã sinh bộ bài ngẫu nhiên ${state.drill?.seed_code || ''} (${state.drill?.stats?.elapsed_ms ?? 1}ms)!`);
  });

  controls.appendChild(sourceGroup);
  controls.appendChild(countGroup);
  controls.appendChild(genBtn);
  studio.appendChild(controls);

  const sourceNote = createEl(doc, 'div', 'v3-studio-note muted-sm hidden');
  studio.appendChild(sourceNote);

  const wordsStrip = createEl(doc, 'div', 'v3-studio-words-strip');
  studio.appendChild(wordsStrip);

  const drillBody = createEl(doc, 'div', 'v3-studio-body');
  studio.appendChild(drillBody);

  function syncControlButtons() {
    for (const [id, b] of srcBtns.entries()) b.classList.toggle('active', id === state.source);
    for (const [n, b] of cntBtns.entries()) b.classList.toggle('active', n === state.count);
  }

  function resolveSourceWords() {
    const alibabaWords = typeof hostAdapter?.getAlibabaWords === 'function'
      ? hostAdapter.getAlibabaWords() || []
      : [];

    if (state.source === 'alibaba') {
      if (alibabaWords.length > 0) {
        sourceNote.classList.add('hidden');
        return alibabaWords;
      }
      sourceNote.textContent = 'Sổ tay alibaba chưa có từ nào — đang tạm lấy mẫu từ Toàn kho 72.000 từ.';
      sourceNote.classList.remove('hidden');
      return getDictionarySamplePool(240);
    }

    if (state.source === 'learning') {
      const learningWords = typeof hostAdapter?.getLearningWords === 'function'
        ? hostAdapter.getLearningWords() || []
        : alibabaWords.filter((w) => {
            const mastery = Number(w?.mastery ?? w?.srs?.reps ?? 0);
            return mastery < 3;
          });
      if (learningWords.length > 0) {
        sourceNote.classList.add('hidden');
        return learningWords;
      }
      sourceNote.textContent = 'Chưa có từ đang học riêng — đang tạm lấy mẫu từ Toàn kho 72.000 từ.';
      sourceNote.classList.remove('hidden');
      return getDictionarySamplePool(240);
    }

    sourceNote.classList.add('hidden');
    return getDictionarySamplePool(240);
  }

  function generateAndRender(explicitSeed) {
    runCleanup(containerEl);
    const words = resolveSourceWords();
    const drill = buildRandomCatalogDrill({
      words,
      seed: explicitSeed,
      mode: 'mixed',
      count: state.count,
      scriptMode: getDisplayPrefs().scriptMode,
    });
    state.drill = drill;

    seedBadge.textContent = drill.seed_code || seedToCode(drill.seed);
    speedBadge.textContent = `${drill.stats?.elapsed_ms ?? 0} ms`;

    // Clickable selected-words strip
    wordsStrip.textContent = '';
    if (Array.isArray(drill.selected_words) && drill.selected_words.length > 0) {
      wordsStrip.appendChild(createEl(doc, 'span', 'v3-studio-label', 'Từ trong đề:'));
      for (const sw of drill.selected_words) {
        const chip = createEl(doc, 'button', 'pop-chip v3-word-chip');
        chip.type = 'button';
        chip.appendChild(createCnSpan(doc, sw.w, sw.tr || '', 'v3-word-chip-cn'));
        if (sw.vi) chip.appendChild(createEl(doc, 'span', 'vp-vi', sw.vi));
        chip.addEventListener('click', () => hostAdapter?.openWordDetail?.(sw.w));
        wordsStrip.appendChild(chip);
      }
    }

    // Render interactive sections inside drillBody
    drillBody.textContent = '';

    // 1. MC section
    const mcSliceCount = Math.max(3, Math.min(drill.mc_quizzes.length, Math.ceil(state.count * 0.45)));
    if (drill.mc_quizzes.length > 0) {
      const sec = createEl(doc, 'div', 'v3-studio-section');
      sec.appendChild(createEl(doc, 'h3', 'v3-studio-sec-title', `1️⃣ Trắc nghiệm nhanh (${mcSliceCount} câu)`));
      const slot = createEl(doc, 'div', '');
      renderMcQuizList(doc, slot, drill.mc_quizzes.slice(0, mcSliceCount), hostAdapter, {
        activityKey: 'catalog_720k_mc',
      });
      sec.appendChild(slot);
      drillBody.appendChild(sec);
    }

    // 2. True/False section
    if (drill.true_false?.length > 0) {
      const sec = createEl(doc, 'div', 'v3-studio-section');
      renderTrueFalseSection(doc, sec, drill.true_false.slice(0, 3), hostAdapter);
      drillBody.appendChild(sec);
    }

    // 3. Matching 4x4
    if (drill.matching_4x4) {
      const sec = createEl(doc, 'div', 'v3-studio-section');
      renderMatching4x4Card(doc, sec, drill.matching_4x4, hostAdapter);
      drillBody.appendChild(sec);
    }

    // 4. Spot Error
    if (drill.spot_error?.length > 0) {
      const sec = createEl(doc, 'div', 'v3-studio-section');
      renderSpotErrorSection(doc, sec, drill.spot_error.slice(0, 2), hostAdapter);
      drillBody.appendChild(sec);
    }

    // 5. Translation drills
    const trSliceCount = Math.max(2, Math.min(drill.translation_drills.length, state.count >= 15 ? 4 : state.count >= 10 ? 3 : 2));
    if (drill.translation_drills?.length > 0) {
      const sec = createEl(doc, 'div', 'v3-studio-section');
      sec.appendChild(createEl(doc, 'h3', 'v3-studio-sec-title', `✍️ Dịch câu Việt → Trung (${trSliceCount} câu)`));
      const slot = createEl(doc, 'div', '');
      renderTranslationDrillList(doc, slot, drill.translation_drills.slice(0, trSliceCount), hostAdapter, {
        activityKey: 'catalog_720k_translation',
      });
      sec.appendChild(slot);
      drillBody.appendChild(sec);
    }

    return drill;
  }

  syncControlButtons();
  generateAndRender(2026);

  return {
    regenerate: generateAndRender,
    destroy() {
      runCleanup(containerEl);
    },
  };
}
