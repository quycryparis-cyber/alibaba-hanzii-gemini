import {
  DEFAULT_NOTEBOOK,
  parseImportPayload,
} from './core/vocab_schema.js';
import {
  buildGeminiContextBundle,
  classifyWordBucket,
  renderGeminiDriveDoc,
  reviewWord,
} from './core/srs_engine.js';
import {
  DEFAULT_DRIVE_DOC_URL,
  STARTER_ALIBABA_WORDS,
  appendStudyLog,
  loadLastExercises,
  loadLocalVocab,
  loadSettings,
  pingCloudBridge,
  pullFromCloud,
  pushReviewsToCloud,
  pushWordsToCloud,
  saveLastExercises,
  saveLocalVocab,
  saveSettings,
  upsertWordsEverywhere,
} from './services/cloud_sync.js';
import {
  enrichBareHanziWithGemini,
  evaluateSpeakingTurn,
  generateStudyExercises,
} from './services/gemini_client.js';
import {
  speakChinese,
  startChineseListening,
} from './services/speech_engine.js';
import {
  WritingBoardController,
  extractHanziChars,
} from './services/writing_board.js';

const $ = (id) => document.getElementById(id);

const state = {
  settings: loadSettings(),
  vocab: loadLocalVocab(),
  bundle: null,
  exercises: loadLastExercises(),
  quizScore: { correct: 0, total: 0, answered: new Set() },
  fcIndex: 0,
  fcFlipped: false,
  writingTasks: [],
  writingWordIdx: 0,
  writingCharIdx: 0,
  writingBoard: null,
  speakingHistory: [],
  activeMic: null,
};

let toastTimer = null;
function showToast(msg) {
  const el = $('globalToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3800);
}

function activeNotebookWords() {
  const nb = (state.settings.notebook || DEFAULT_NOTEBOOK).toLowerCase();
  return state.vocab.filter(
    (w) => w.status !== 'archived' && String(w.notebook || DEFAULT_NOTEBOOK).toLowerCase() === nb
  );
}

function refreshHeaderAndStats() {
  const words = activeNotebookWords();
  const nb = state.settings.notebook || DEFAULT_NOTEBOOK;
  $('pillNotebookCount').textContent = `${words.length} từ • ${nb}`;
  $('vocabTotalLabel').textContent = String(words.length);

  state.bundle = buildGeminiContextBundle(words, {
    notebook: nb,
    count: state.settings.batchSize || 12,
    userPrompt: $('studyPromptInput')?.value || '',
  });

  if (words.length === 0) {
    $('tier2Summary').textContent = 'Tầng 2: Sổ tay chưa có từ';
    $('emptyStudyBanner').classList.remove('hidden');
    $('exerciseWorkspace').classList.add('hidden');
  } else {
    const bc = state.bundle.bucket_counts;
    $('tier2Summary').textContent =
      `Tầng 2 chọn ${state.bundle.selected_count}/${words.length} từ (${bc.NEW_RECENT} mới, ${bc.WEAK_OR_LAPSED} hay quên) • ~${state.bundle.estimated_tokens} tok`;
    $('emptyStudyBanner').classList.add('hidden');
    if (state.exercises) {
      $('exerciseWorkspace').classList.remove('hidden');
    }
  }

  // Keep Gemini Gem live preview synced
  if ($('gemPreviewDoc')) {
    $('gemPreviewDoc').value = renderGeminiDriveDoc(words, { notebook: nb });
  }
  if ($('linkGeminiDoc')) {
    $('linkGeminiDoc').href = state.settings.driveDocUrl || DEFAULT_DRIVE_DOC_URL;
  }
}

/* ---------------- NAVIGATION ---------------- */
function switchTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  if (tabName === 'vocab') renderVocabList();
  if (tabName === 'gem') refreshHeaderAndStats();
}

function switchSkill(skillName) {
  document.querySelectorAll('.skill-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.skill === skillName);
  });
  document.querySelectorAll('.skill-pane').forEach((p) => {
    p.classList.toggle('active', p.id === `skill-${skillName}`);
  });
  if (skillName === 'writing') {
    mountCurrentWritingChar();
  }
}

/* ---------------- SRS UPDATE HELPER ---------------- */
async function applyWordReview(hanziKey, rating) {
  const idx = state.vocab.findIndex((w) => w.hanzi_key === hanziKey);
  if (idx < 0) return;
  const updated = reviewWord(state.vocab[idx], rating, Date.now());
  state.vocab[idx] = updated;
  saveLocalVocab(state.vocab);
  refreshHeaderAndStats();

  // Fire-and-forget cloud sync if Bridge URL is configured
  if (state.settings.bridgeUrl) {
    pushReviewsToCloud([updated], null, state.settings).catch(() => {});
  }
}

/* ---------------- SKILL 1: VOCAB QUIZ ---------------- */
function renderQuiz() {
  const ex = state.exercises;
  const listEl = $('quizList');
  listEl.innerHTML = '';
  const quizzes = ex?.vocab_quizzes || [];
  state.quizScore = { correct: 0, total: quizzes.length, answered: new Set() };
  $('exTitle').textContent = ex?.title || 'Bài tập Từ vựng';
  $('exFocusSummary').textContent = ex?.focus_summary || '';
  $('quizScoreBadge').textContent = `0 / ${quizzes.length} đúng`;

  if (quizzes.length === 0) {
    listEl.innerHTML = '<p class="muted">Chưa có câu hỏi trắc nghiệm. Hãy bấm "Ra bài tập ngay".</p>';
    return;
  }

  quizzes.forEach((q, idx) => {
    const card = document.createElement('div');
    card.className = 'quiz-card';

    const qTitle = document.createElement('div');
    qTitle.className = 'quiz-q';
    qTitle.textContent = `Câu ${idx + 1}: ${q.question_vi || q.target_hanzi}`;
    card.appendChild(qTitle);

    if (q.sentence_cn) {
      const sent = document.createElement('div');
      sent.className = 'quiz-sent';
      sent.textContent = q.sentence_cn;
      card.appendChild(sent);
    }

    const optsWrap = document.createElement('div');
    optsWrap.className = 'quiz-opts';
    const expEl = document.createElement('div');
    expEl.className = 'quiz-exp hidden';

    (q.options || []).forEach((optText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-opt';
      btn.textContent = optText;
      btn.addEventListener('click', () => {
        if (state.quizScore.answered.has(idx)) return;
        state.quizScore.answered.add(idx);
        const isCorrect = String(optText).trim() === String(q.answer).trim();
        if (isCorrect) {
          btn.classList.add('correct');
          state.quizScore.correct += 1;
          applyWordReview(q.target_hanzi, 2);
        } else {
          btn.classList.add('wrong');
          optsWrap.querySelectorAll('.quiz-opt').forEach((b) => {
            if (b.textContent.trim() === String(q.answer).trim()) b.classList.add('correct');
          });
          applyWordReview(q.target_hanzi, 0);
        }
        optsWrap.querySelectorAll('.quiz-opt').forEach((b) => { b.disabled = true; });
        expEl.textContent = (isCorrect ? 'Chính xác! ' : `Đáp án đúng: ${q.answer}. `) + (q.explanation_vi || '');
        expEl.classList.remove('hidden');
        $('quizScoreBadge').textContent = `${state.quizScore.correct} / ${state.quizScore.total} đúng`;

        if (state.quizScore.answered.size === state.quizScore.total) {
          const pct = Math.round((state.quizScore.correct / Math.max(1, state.quizScore.total)) * 100);
          appendStudyLog({
            mode: 'vocab_quiz',
            notebook: state.settings.notebook,
            words_practiced: quizzes.map((x) => x.target_hanzi),
            total_questions: state.quizScore.total,
            correct_count: state.quizScore.correct,
            score_pct: pct,
          });
          showToast(`Hoàn thành phần Từ vựng: ${state.quizScore.correct}/${state.quizScore.total} (${pct}%)!`);
        }
      });
      optsWrap.appendChild(btn);
    });

    card.appendChild(optsWrap);
    card.appendChild(expEl);
    listEl.appendChild(card);
  });
}

/* ---------------- SKILL 2: MEMORY SRS FLASHCARDS ---------------- */
function getFlashcardPool() {
  const prompts = state.exercises?.memory_prompts || [];
  if (prompts.length > 0) return prompts;
  return (state.bundle?.words || []).map((w) => ({
    target_hanzi: w.h,
    pinyin: w.p,
    meaning_vi: w.m,
    mnemonic_vi: `Thuộc nhóm ưu tiên ${w.tag} (độ thuộc ${w.ms}%).`,
  }));
}

function renderFlashcard() {
  const pool = getFlashcardPool();
  if (pool.length === 0) {
    $('fcCounter').textContent = '0 / 0';
    $('fcHanzi').textContent = '—';
    return;
  }
  state.fcIndex = ((state.fcIndex % pool.length) + pool.length) % pool.length;
  const item = pool[state.fcIndex];
  state.fcFlipped = false;

  $('fcCounter').textContent = `${state.fcIndex + 1} / ${pool.length}`;
  $('fcHanzi').textContent = item.target_hanzi;
  $('fcPinyin').textContent = item.pinyin || '';
  $('fcMeaning').textContent = item.meaning_vi || '(Chưa có nghĩa)';
  $('fcMnemonic').textContent = item.mnemonic_vi || '';
  $('fcBack').classList.add('hidden');
}

function flipFlashcard() {
  state.fcFlipped = !state.fcFlipped;
  $('fcBack').classList.toggle('hidden', !state.fcFlipped);
}

/* ---------------- SKILL 3: WRITING BOARD (HANZI WRITER) ---------------- */
function renderWritingSetup() {
  const tasks = state.exercises?.writing_tasks || [];
  state.writingTasks = tasks.length > 0
    ? tasks
    : (state.bundle?.words || []).slice(0, 6).map((w) => ({
        target_hanzi: w.h,
        pinyin: w.p,
        meaning_vi: w.m,
        prompt_vi: `Tập viết từng nét chữ Hán cho nghĩa "${w.m || w.h}".`,
      }));
  state.writingWordIdx = 0;
  state.writingCharIdx = 0;

  const wSel = $('writingWordSelector');
  wSel.innerHTML = '';
  state.writingTasks.forEach((t, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'w-pill' + (i === 0 ? ' active' : '');
    btn.textContent = t.target_hanzi;
    btn.addEventListener('click', () => {
      state.writingWordIdx = i;
      state.writingCharIdx = 0;
      wSel.querySelectorAll('.w-pill').forEach((b, bi) => b.classList.toggle('active', bi === i));
      renderWritingChars();
      mountCurrentWritingChar();
    });
    wSel.appendChild(btn);
  });

  renderWritingChars();
}

function renderWritingChars() {
  const task = state.writingTasks[state.writingWordIdx];
  const cSel = $('writingCharSelector');
  cSel.innerHTML = '';
  if (!task) return;

  $('writingWordInfo').textContent = `${task.target_hanzi} • ${task.pinyin || ''}`;
  $('writingPromptText').textContent = task.prompt_vi || `${task.meaning_vi || ''} (${task.pinyin || ''})`;

  const chars = extractHanziChars(task.target_hanzi);
  chars.forEach((ch, ci) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'c-pill' + (ci === state.writingCharIdx ? ' active' : '');
    btn.textContent = ch;
    btn.addEventListener('click', () => {
      state.writingCharIdx = ci;
      cSel.querySelectorAll('.c-pill').forEach((b, idx) => b.classList.toggle('active', idx === ci));
      mountCurrentWritingChar();
    });
    cSel.appendChild(btn);
  });
}

function mountCurrentWritingChar() {
  const task = state.writingTasks[state.writingWordIdx];
  if (!task) return;
  const chars = extractHanziChars(task.target_hanzi);
  const ch = chars[state.writingCharIdx] || chars[0] || '';
  if (!state.writingBoard) {
    state.writingBoard = new WritingBoardController(
      $('hanziBoard'),
      $('writingStatus'),
      (summary) => {
        showToast(`Viết xong chữ "${summary.char}" (${summary.score}/100 điểm)!`);
        if (summary.score >= 80) applyWordReview(task.target_hanzi, 2);
      }
    );
  }
  state.writingBoard.mountChar(ch, { showOutline: true, startQuiz: true });
}

/* ---------------- SKILL 4: SPEAKING & ROLEPLAY ---------------- */
function renderSpeakingSetup() {
  const rp = state.exercises?.speaking_roleplay;
  const scenEl = $('speakingScenario');
  const twEl = $('speakingTargetWords');
  const logEl = $('speakingChatLog');
  twEl.innerHTML = '';
  logEl.innerHTML = '';
  state.speakingHistory = [];

  if (!rp) {
    scenEl.textContent = 'Bấm "Ra bài tập ngay" để tạo tình huống luyện nói cùng Gemini.';
    return;
  }

  scenEl.textContent = `Tình huống: ${rp.scenario_vi || 'Hội thoại thực tế từ sổ tay alibaba'}`;
  (rp.target_words || []).forEach((w) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'w-pill';
    pill.textContent = `${w} (Nghe)`;
    pill.addEventListener('click', () => speakChinese(w, Number($('speechRateSelect').value)));
    twEl.appendChild(pill);
  });

  appendSpeakingBubble('ai', {
    cn: rp.ai_opening_cn,
    pinyin: rp.ai_opening_pinyin,
    vi: rp.ai_opening_vi,
    hint: rp.suggested_reply_hint_vi,
  });
}

function appendSpeakingBubble(role, msg) {
  const logEl = $('speakingChatLog');
  const div = document.createElement('div');
  div.className = `bubble ${role}`;

  if (role === 'user') {
    const cn = document.createElement('div');
    cn.className = 'bubble-cn';
    cn.textContent = msg.cn;
    div.appendChild(cn);
  } else {
    const cn = document.createElement('div');
    cn.className = 'bubble-cn';
    cn.textContent = msg.cn || '';
    div.appendChild(cn);

    if (msg.pinyin) {
      const py = document.createElement('div');
      py.className = 'bubble-py';
      py.textContent = msg.pinyin;
      div.appendChild(py);
    }
    if (msg.vi) {
      const vi = document.createElement('div');
      vi.className = 'bubble-vi';
      vi.textContent = msg.vi;
      div.appendChild(vi);
    }
    if (msg.hint) {
      const fb = document.createElement('div');
      fb.className = 'bubble-fb';
      fb.textContent = `Gợi ý trả lời: ${msg.hint}`;
      div.appendChild(fb);
    }
    if (msg.feedback) {
      const fb = document.createElement('div');
      fb.className = 'bubble-fb';
      fb.textContent = msg.feedback;
      div.appendChild(fb);
    }

    const hearBtn = document.createElement('button');
    hearBtn.type = 'button';
    hearBtn.className = 'icon-btn';
    hearBtn.style.marginTop = '6px';
    hearBtn.textContent = 'Nghe giọng đọc';
    hearBtn.addEventListener('click', () => speakChinese(msg.cn, Number($('speechRateSelect').value)));
    div.appendChild(hearBtn);
  }

  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

/* ---------------- GENERATE EXERCISES ---------------- */
async function handleGenerateExercises() {
  const words = activeNotebookWords();
  if (words.length === 0) {
    showToast('Sổ tay "alibaba" chưa có từ nào — hãy nạp từ mẫu hoặc thêm từ mới trước nhé!');
    return;
  }

  const btn = $('btnGenerateExercises');
  btn.disabled = true;
  btn.textContent = 'Đang tạo bài tập...';
  refreshHeaderAndStats();

  try {
    const res = await generateStudyExercises(state.bundle, state.settings);
    state.exercises = res.exercises;
    saveLastExercises(res.exercises);

    const notice = $('studyNotice');
    notice.textContent = res.notice;
    notice.classList.remove('hidden');

    $('exerciseWorkspace').classList.remove('hidden');
    renderQuiz();
    renderFlashcard();
    renderWritingSetup();
    renderSpeakingSetup();
    switchSkill('vocab');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ra bài tập ngay';
  }
}

/* ---------------- VOCAB LIST TAB ---------------- */
function renderVocabList() {
  const listEl = $('vocabTableList');
  listEl.innerHTML = '';
  const query = ($('vocabSearchInput')?.value || '').trim().toLowerCase();
  const filter = $('vocabFilterSelect')?.value || 'all';
  const nowMs = Date.now();

  const words = activeNotebookWords().filter((w) => {
    if (filter !== 'all' && classifyWordBucket(w, nowMs) !== filter) return false;
    if (!query) return true;
    return (
      w.hanzi.toLowerCase().includes(query) ||
      w.pinyin.toLowerCase().includes(query) ||
      w.pinyin_plain.toLowerCase().includes(query) ||
      w.meaning_vi.toLowerCase().includes(query)
    );
  });

  if (words.length === 0) {
    listEl.innerHTML = '<p class="muted">Không có từ vựng nào khớp bộ lọc hiện tại.</p>';
    return;
  }

  const bucketLabels = {
    NEW_RECENT: { text: 'Mới thêm', cls: 'pill-jade' },
    WEAK_OR_LAPSED: { text: 'Hay quên', cls: 'pill-warn' },
    DUE_NOW: { text: 'Đến hạn ôn', cls: 'pill-ink' },
    MAINTENANCE: { text: 'Đã thuộc', cls: 'pill-jade' },
  };

  words.forEach((w) => {
    const b = classifyWordBucket(w, nowMs);
    const meta = bucketLabels[b] || bucketLabels.NEW_RECENT;

    const row = document.createElement('div');
    row.className = 'vocab-row';

    const main = document.createElement('div');
    main.className = 'v-main';
    main.innerHTML = `
      <div class="v-top">
        <span class="v-hanzi"></span>
        <span class="v-pinyin"></span>
        <span class="pill ${meta.cls}">${meta.text}</span>
      </div>
      <div class="v-meaning"></div>
      <div class="v-bar-wrap">
        <div class="v-bar"><span style="width:${w.mastery_score || 0}%"></span></div>
        <span class="muted small">Thuộc ${w.mastery_score || 0}%</span>
      </div>
    `;
    main.querySelector('.v-hanzi').textContent = w.hanzi;
    main.querySelector('.v-pinyin').textContent = w.pinyin || '';
    main.querySelector('.v-meaning').textContent = w.meaning_vi || '(Chưa có nghĩa)';

    const acts = document.createElement('div');
    acts.className = 'v-actions';

    const btnHear = document.createElement('button');
    btnHear.type = 'button';
    btnHear.className = 'icon-btn';
    btnHear.textContent = 'Nghe';
    btnHear.addEventListener('click', () => speakChinese(w.hanzi, 0.9));

    const btnWrite = document.createElement('button');
    btnWrite.type = 'button';
    btnWrite.className = 'icon-btn';
    btnWrite.textContent = 'Viết';
    btnWrite.addEventListener('click', () => {
      state.writingTasks = [{
        target_hanzi: w.hanzi,
        pinyin: w.pinyin,
        meaning_vi: w.meaning_vi,
        prompt_vi: `${w.meaning_vi || w.hanzi} (${w.pinyin || ''})`,
      }];
      state.writingWordIdx = 0;
      state.writingCharIdx = 0;
      $('exerciseWorkspace').classList.remove('hidden');
      switchTab('study');
      switchSkill('writing');
      renderWritingChars();
      mountCurrentWritingChar();
    });

    acts.appendChild(btnHear);
    acts.appendChild(btnWrite);
    row.appendChild(main);
    row.appendChild(acts);
    listEl.appendChild(row);
  });
}

/* ---------------- SETTINGS & VERSION BADGE ---------------- */
function hydrateSettingsForm() {
  $('cfgGeminiKey').value = state.settings.geminiApiKey || '';
  $('cfgGeminiModel').value = state.settings.geminiModel || 'gemini-2.5-flash';
  $('cfgBatchSize').value = String(state.settings.batchSize || 12);
  $('cfgBridgeUrl').value = state.settings.bridgeUrl || '';
  $('cfgBridgePin').value = state.settings.bridgePin || '';
  $('cfgNotebook').value = state.settings.notebook || DEFAULT_NOTEBOOK;
}

async function loadVersionBadge() {
  try {
    const resp = await fetch('./version.json', { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json();
    if (data?.version && $('appVersionBadge')) {
      $('appVersionBadge').textContent = data.version;
    }
  } catch {
    // keep static fallback badge
  }
}

/* ---------------- BIND EVENTS ---------------- */
function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('.skill-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSkill(btn.dataset.skill));
  });
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('studyPromptInput').value = chip.dataset.prompt || '';
      handleGenerateExercises();
    });
  });

  $('btnGenerateExercises').addEventListener('click', handleGenerateExercises);
  $('btnGoVocab').addEventListener('click', () => switchTab('vocab'));
  $('btnLoadStarter').addEventListener('click', async () => {
    const res = await upsertWordsEverywhere(STARTER_ALIBABA_WORDS, state.settings, 'starter_demo');
    if (res.local.ok) {
      state.vocab = res.local.merged;
      refreshHeaderAndStats();
      showToast(`Đã nạp ${res.local.stats.added} từ mẫu Alibaba — bấm "Ra bài tập ngay"!`);
      handleGenerateExercises();
    }
  });

  // Flashcards
  $('flashcardBox').addEventListener('click', flipFlashcard);
  $('btnFcFlip').addEventListener('click', flipFlashcard);
  $('btnFcSpeak').addEventListener('click', () => {
    const pool = getFlashcardPool();
    const item = pool[state.fcIndex];
    if (item) speakChinese(item.target_hanzi, 0.9);
  });
  document.querySelectorAll('.btn-rate').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pool = getFlashcardPool();
      const item = pool[state.fcIndex];
      if (!item) return;
      applyWordReview(item.target_hanzi, Number(btn.dataset.rate));
      state.fcIndex += 1;
      renderFlashcard();
      showToast(`Đã ghi nhận mức độ nhớ cho "${item.target_hanzi}"!`);
    });
  });

  // Writing controls
  $('btnWriteAnimate').addEventListener('click', () => state.writingBoard?.animate());
  $('btnWriteQuiz').addEventListener('click', () => state.writingBoard?.startQuiz());
  $('btnWriteOutline').addEventListener('click', () => state.writingBoard?.toggleOutline());
  $('btnWriteSpeak').addEventListener('click', () => {
    const task = state.writingTasks[state.writingWordIdx];
    if (task) speakChinese(task.target_hanzi, 0.85);
  });

  // Speaking controls
  $('btnMicSpeak').addEventListener('click', () => {
    if (state.activeMic) {
      state.activeMic.stop();
      state.activeMic = null;
      $('btnMicSpeak').textContent = 'Nhấn để nói tiếng Trung';
      return;
    }
    $('micStatus').textContent = 'Đang nghe tiếng Trung... chị nói tự nhiên nhé!';
    $('btnMicSpeak').textContent = 'Đang thu âm (Bấm để dừng)';
    state.activeMic = startChineseListening({
      onInterim: (txt) => { $('speakingInput').value = txt; },
      onFinal: (txt) => {
        $('speakingInput').value = txt;
        $('micStatus').textContent = `Đã nhận giọng nói: "${txt}" — bấm "Gửi Gemini chấm nói" nhé!`;
      },
      onError: (msg) => { $('micStatus').textContent = msg; },
      onEnd: () => {
        state.activeMic = null;
        $('btnMicSpeak').textContent = 'Nhấn để nói tiếng Trung';
      },
    });
  });

  $('btnSendSpeaking').addEventListener('click', async () => {
    const reply = $('speakingInput').value.trim();
    if (!reply) return;
    $('speakingInput').value = '';
    appendSpeakingBubble('user', { cn: reply });
    $('btnSendSpeaking').disabled = true;
    try {
      const evalRes = await evaluateSpeakingTurn({
        roleplay: state.exercises?.speaking_roleplay,
        userReply: reply,
        bundle: state.bundle,
        settings: state.settings,
      });
      appendSpeakingBubble('ai', {
        cn: evalRes.next_ai_cn || evalRes.correction_cn,
        pinyin: evalRes.next_ai_pinyin || evalRes.correction_pinyin,
        vi: evalRes.next_ai_vi || '',
        feedback: `Điểm: ${evalRes.score_10 ?? '?'}/10 — ${evalRes.correction_vi || ''} ${evalRes.pronunciation_tip_vi ? `| Phát âm: ${evalRes.pronunciation_tip_vi}` : ''}`,
      });
      if (evalRes.next_ai_cn) {
        speakChinese(evalRes.next_ai_cn, Number($('speechRateSelect').value));
      }
    } catch (err) {
      showToast('Lỗi chấm nói: ' + (err?.message || String(err)));
    } finally {
      $('btnSendSpeaking').disabled = false;
    }
  });

  // Quick Add Word
  $('quickAddForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const hanzi = $('inpHanzi').value.trim();
    if (!hanzi) return;
    const res = await upsertWordsEverywhere(
      [{
        hanzi,
        pinyin: $('inpPinyin').value.trim(),
        meaning_vi: $('inpMeaning').value.trim(),
        example_cn: $('inpExample').value.trim(),
      }],
      state.settings,
      'mobile_quick_add'
    );
    if (!res.local.ok) {
      showToast('Vui lòng nhập chữ Hán hợp lệ (có ít nhất 1 ký tự tiếng Trung).');
      return;
    }
    state.vocab = res.local.merged;
    $('quickAddForm').reset();
    refreshHeaderAndStats();
    renderVocabList();
    showToast(
      res.cloud?.ok
        ? `Đã lưu "${hanzi}" & đồng bộ ngay lên Google Sheet + Gemini Doc!`
        : `Đã lưu "${hanzi}" vào sổ tay alibaba!`
    );
  });

  $('btnAiEnrich').addEventListener('click', async () => {
    const hanzi = $('inpHanzi').value.trim();
    if (!hanzi) {
      showToast('Hãy nhập Chữ Hán trước rồi bấm Tự điền nhé.');
      return;
    }
    $('btnAiEnrich').disabled = true;
    try {
      const info = await enrichBareHanziWithGemini(hanzi, state.settings);
      if (info.pinyin) $('inpPinyin').value = info.pinyin;
      if (info.meaning_vi) $('inpMeaning').value = info.meaning_vi;
      if (info.example_cn) $('inpExample').value = info.example_cn;
      showToast(`Gemini đã tự điền Pinyin & nghĩa cho "${hanzi}"!`);
    } catch (err) {
      showToast(err?.message || String(err));
    } finally {
      $('btnAiEnrich').disabled = false;
    }
  });

  // Bulk Import (Text or File CSV/JSON)
  $('bulkFileInput').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('bulkImportText').value = text;
    showToast(`Đã nạp tệp "${file.name}" — bấm "Nhập & Gộp chống trùng" để lưu.`);
  });

  $('btnRunBulkImport').addEventListener('click', async () => {
    const raw = $('bulkImportText').value.trim();
    if (!raw) {
      showToast('Hãy dán danh sách hoặc chọn tệp CSV/JSON trước nhé.');
      return;
    }
    const parsed = parseImportPayload(raw, { notebook: state.settings.notebook, source: 'bulk_import' });
    if (parsed.entries.length === 0) {
      showToast('Không nhận diện được từ tiếng Trung hợp lệ nào.');
      return;
    }
    const res = await upsertWordsEverywhere(parsed.entries, state.settings, 'bulk_import');
    if (res.local.ok) {
      state.vocab = res.local.merged;
      $('bulkImportText').value = '';
      refreshHeaderAndStats();
      renderVocabList();
      showToast(`Nhập xong! Thêm mới: ${res.local.stats.added}, cập nhật: ${res.local.stats.updated}, tổng: ${res.local.stats.total_active} từ.`);
    }
  });

  $('vocabSearchInput').addEventListener('input', renderVocabList);
  $('vocabFilterSelect').addEventListener('change', renderVocabList);

  $('btnExportBackup').addEventListener('click', () => {
    const blob = new Blob(
      [JSON.stringify({ notebook: state.settings.notebook, exported_at: new Date().toISOString(), words: state.vocab }, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alibaba_vocab_backup_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Gemini Gem Prompt Copy
  $('btnCopyGemPrompt').addEventListener('click', async () => {
    const gemPrompt = [
      'Bạn là Gia sư Tiếng Trung cá nhân của chị Hướng, chuyên luyện sổ tay từ vựng "alibaba" từ tệp Google Drive "Alibaba_Gemini_Live_Vocab" đính kèm.',
      'QUY TẮC BẮT BUỘC:',
      '1. Mỗi khi chị Hướng yêu cầu ra bài tập (Từ vựng, Nói, Nhớ, Viết), CHỈ chọn từ vựng mục tiêu có trong tệp Alibaba_Gemini_Live_Vocab.',
      '2. Luôn ưu tiên 100% các từ ở Mục [1. TỪ MỚI THÊM GẦN ĐÂY] và Mục [2. TỪ HAY QUÊN / CẦN ÔN GẤP], kèm 2-3 từ xoay vòng ở Mục [3].',
      '3. Khi chấm bài hoặc hội thoại, luôn ghi rõ Chữ Hán + Pinyin có dấu + Nghĩa tiếng Việt và góp ý thanh điệu/ngữ pháp tự nhiên như người bản xứ.',
    ].join('\n');
    await navigator.clipboard.writeText(gemPrompt);
    showToast('Đã copy Prompt chuẩn cho Gemini Gem!');
  });

  $('btnCopyTodayWords').addEventListener('click', async () => {
    const lines = (state.bundle?.words || []).map((w, i) => `${i + 1}. ${w.h} (${w.p}) — ${w.m} [${w.tag}]`);
    const text = `Hãy ra bài tập luyện từ vựng, nói, nhớ, viết tiếng Trung từ 100% danh sách sổ "alibaba" sau:\n${lines.join('\n')}`;
    await navigator.clipboard.writeText(text);
    showToast(`Đã copy ${lines.length} từ ưu tiên hôm nay để dán vào Gemini!`);
  });

  // Settings & 2-Way Sync
  $('settingsForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    state.settings = saveSettings({
      geminiApiKey: $('cfgGeminiKey').value.trim(),
      geminiModel: $('cfgGeminiModel').value,
      batchSize: Math.max(5, Math.min(30, Number($('cfgBatchSize').value) || 12)),
      bridgeUrl: $('cfgBridgeUrl').value.trim(),
      bridgePin: $('cfgBridgePin').value.trim(),
      notebook: $('cfgNotebook').value.trim() || DEFAULT_NOTEBOOK,
    });
    refreshHeaderAndStats();
    $('settingsStatus').textContent = 'Đã lưu cài đặt trên thiết bị này.';
    showToast('Đã lưu cài đặt thành công!');
  });

  $('btnTestBridge').addEventListener('click', async () => {
    $('settingsStatus').textContent = 'Đang kiểm tra kết nối Google Apps Script...';
    try {
      const h = await pingCloudBridge({
        bridgeUrl: $('cfgBridgeUrl').value.trim(),
        bridgePin: $('cfgBridgePin').value.trim(),
      });
      if (h.ok) {
        $('settingsStatus').textContent = `Kết nối thành công! Kho Cloud đang có ${h.total_active_words} từ (${h.version}).`;
        showToast('Kết nối Cloud Bridge thành công!');
      } else {
        $('settingsStatus').textContent = `Chưa kết nối được: ${h.error || 'Lỗi không xác định'}`;
      }
    } catch (err) {
      $('settingsStatus').textContent = `Lỗi kết nối: ${err?.message || String(err)}`;
    }
  });

  const doTwoWaySync = async () => {
    if (!state.settings.bridgeUrl) {
      showToast('Chưa cấu hình Cloud Bridge URL — mở tab Cài đặt để gắn nhé.');
      switchTab('settings');
      return;
    }
    showToast('Đang đồng bộ 2 chiều với Google Sheet & Gemini Doc...');
    try {
      const localWords = activeNotebookWords();
      if (localWords.length > 0) {
        await pushWordsToCloud(localWords, state.settings, 'pwa_two_way_sync');
      }
      const pulled = await pullFromCloud(state.settings);
      if (pulled.ok) {
        state.vocab = pulled.merged;
        refreshHeaderAndStats();
        renderVocabList();
        showToast(`Đồng bộ 2 chiều hoàn tất! Tổng kho: ${pulled.stats.total_active} từ.`);
      } else {
        showToast('Lỗi đồng bộ: ' + (pulled.error || 'Không rõ'));
      }
    } catch (err) {
      showToast('Lỗi đồng bộ mạng: ' + (err?.message || String(err)));
    }
  };

  $('btnSyncNow').addEventListener('click', doTwoWaySync);
  $('btnTopSync').addEventListener('click', doTwoWaySync);
}

/* ---------------- INIT ---------------- */
function init() {
  hydrateSettingsForm();
  bindEvents();
  refreshHeaderAndStats();
  renderVocabList();
  loadVersionBadge();

  if (state.exercises && activeNotebookWords().length > 0) {
    renderQuiz();
    renderFlashcard();
    renderWritingSetup();
    renderSpeakingSetup();
  }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Auto-pull latest vocabulary from Cloud Sheet so Desktop <-> Mobile stay synced seamlessly
  if (state.settings.bridgeUrl && location.protocol.startsWith('http')) {
    pullFromCloud(state.settings)
      .then((res) => {
        if (res && res.ok && Array.isArray(res.merged)) {
          state.vocab = res.merged;
          refreshHeaderAndStats();
          renderVocabList();
        }
      })
      .catch(() => {});
  }
}

init();
