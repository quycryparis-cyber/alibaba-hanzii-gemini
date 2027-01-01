import {
  resolveEffectiveWorkerUrl,
} from './core/runtime_config.js';
import {
  DEFAULT_NOTEBOOK,
  DEFAULT_NOTEBOOK_LABEL,
  exportVocabToHanziiCsv,
  isSameNotebook,
  normalizeNotebookName,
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
  buildUserSheetTabName,
  createCustomNotebook,
  deleteCustomNotebook,
  flushPendingSyncQueue,
  getOrCreateUserIdentity,
  getSavedUserEmail,
  hasConfirmedUserEmail,
  loadCustomNotebooks,
  loadLastExercises,
  loadLocalVocab,
  loadSettings,
  pingCloudBridge,
  pullFromCloud,
  pushReviewsToCloud,
  pushWordsToCloud,
  removeWordEverywhere,
  saveLastExercises,
  saveLocalVocab,
  saveSettings,
  saveUserEmailIdentity,
  saveUserIdentity,
  updateWordNoteEverywhere,
  upsertWordsEverywhere,
} from './services/cloud_sync.js';
import {
  enrichBareHanziWithGemini,
  evaluateSpeakingTurn,
  generateStudyExercises,
} from './services/gemini_client.js';
import {
  cancelSpeech,
  fetchSharedTtsArrayBuffer,
  getVoicePrefs,
  resolveEffectiveTtsProxyUrl,
  setVoicePrefs,
  speakChinese,
  startChineseListening,
  unlockMobileAudio,
} from './services/speech_engine.js';
import {
  autoTranslateText,
} from './services/auto_translate_engine.js';
import {
  WritingBoardController,
  extractHanziChars,
  extractHanziCharsForScript,
} from './services/writing_board.js';
import {
  addUserNote,
  enrichWordWithGemini,
  ensureFullIndexLoaded,
  formatScriptText,
  getColloquial2027Catalog,
  getCuratedShowcaseWords,
  getDictMeta,
  getIdiomsCatalog,
  getIndexEntrySync,
  getLookupCount,
  getRadicalsList,
  getUserNotes,
  getV8LexiconStats,
  initDictionary,
  lookupWordFull,
  searchBilingual,
  searchByRadical,
  toSimplified,
  toTraditional,
} from './services/dict_engine.js';
import {
  ensureTenExamplesPerSense,
  getAllSenseExamplesFlat,
} from './services/sense_example_engine.js';
import {
  buildR2VocabImageUrl,
} from './services/web_image_loader.js';
import {
  CULTURAL_TOPICS,
  askTutorOrTranslate,
  generateHomeworkPack,
  getPrebuiltHomeworkPack,
  gradeTranslationWithGemini,
} from './services/homework_ai.js';
import {
  buildReminderIcs,
  checkDueReminder,
  getUserProfile,
  loadReminderConfig,
  loadStreakState,
  markTodayStudied,
  restoreStreak,
  saveReminderConfig,
  saveUserProfile,
} from './services/reminder_streak.js';
import {
  gradeWordOrderAttempt,
} from './services/word_studio_engine.js';
import {
  appendStructuredText,
  applyDisplayPrefsToDocument,
  bindClickToPeek,
  formatHanziHtml,
  getDisplayPrefs,
  setHideExercisePinyin,
  subscribeDisplayPrefs,
  toggleHideExercisePinyin,
  toggleHidePinyin,
  toggleHideSinoVi,
  toggleHideVietnamese,
} from './services/display_prefs.js';
import {
  HOURLY_VISIT_CAP,
  initTrafficGuard,
} from './services/traffic_guard.js';
import {
  buildWordPracticePackV3,
} from './services/procedural_exercise_engine.js';
import {
  mountDisplayToolbar,
  syncAllScriptNodes,
} from './ui/display_toolbar.js';
import {
  renderVisualCardV3,
} from './ui/visual_card_ui.js';
import {
  renderRandomCatalogStudio,
  renderWordPracticeV3Pane,
} from './ui/word_practice_v3_ui.js';
import {
  renderHskExamStudio,
} from './ui/hsk_exam_studio_ui.js';
import {
  renderStudyTopics1600,
} from './ui/study_topics_1600_ui.js';
import {
  normalizeNotebookId,
  renderNotebookStudio,
} from './ui/notebook_studio_ui.js';
import {
  renderSynonymsAndAntonyms,
} from './ui/syn_ant_ui.js';
import {
  createPronunciationStudioController,
} from './ui/pronunciation_studio_ui.js';
import {
  createGmailSyncModalController,
  openCreateNotebookModal,
} from './ui/gmail_sync_modal.js';
import {
  attachVanPhongAuditBadge,
  renderVanPhongWidget,
} from './ui/vanphong_badge_ui.js';
import {
  renderColloquial2027Explorer,
  renderIdiomsExplorer,
} from './ui/v8_lexicon_browser_ui.js';
import {
  renderActiveCharHistoryPanel,
  renderWordHistorySection,
} from './ui/history_etymology_ui.js';
import {
  auditChineseNaturalness,
  cleanDictGlossNatural,
  getNaturalnessBadgeInfo,
} from './core/van_phong_tu_nhien.js';
import {
  SIMPLE_HSK12_RADICALS,
  getCurriculumForLevel,
} from './core/hsk_curriculum_matrix.js';

const $ = (id) => document.getElementById(id);
const PAGE_SIZE = 24;
const TRAFFIC_WORKER_URL_KEY = 'hancidian_traffic_worker_url_v5';
const APPEARANCE_V6_KEY = 'hancidian_appearance_v6';
const VOICE_PREFS_EVENT = 'hancidian:voice-prefs-changed';
let homeworkSeed = 0;

function loadAppearanceV6() {
  const defaults = { bgTheme: 'tet2027', bgBrightness: 92 };
  try {
    const raw = window.localStorage.getItem(APPEARANCE_V6_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const bgTheme = parsed?.bgTheme === 'minimal' ? 'minimal' : 'tet2027';
    const num = Number(parsed?.bgBrightness);
    const bgBrightness = Number.isFinite(num) ? Math.max(60, Math.min(110, Math.round(num))) : 92;
    return { bgTheme, bgBrightness };
  } catch {
    return defaults;
  }
}

function saveAppearanceV6(partial = {}) {
  const cur = loadAppearanceV6();
  const next = {
    bgTheme: partial.bgTheme !== undefined
      ? (partial.bgTheme === 'minimal' ? 'minimal' : 'tet2027')
      : cur.bgTheme,
    bgBrightness: partial.bgBrightness !== undefined
      ? Math.max(60, Math.min(110, Math.round(Number(partial.bgBrightness) || 92)))
      : cur.bgBrightness,
  };
  try {
    window.localStorage.setItem(APPEARANCE_V6_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

function loadTrafficWorkerUrl() {
  try {
    return String(window.localStorage.getItem(TRAFFIC_WORKER_URL_KEY) || '').trim();
  } catch {
    return '';
  }
}

function saveTrafficWorkerUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) window.localStorage.setItem(TRAFFIC_WORKER_URL_KEY, clean);
    else window.localStorage.removeItem(TRAFFIC_WORKER_URL_KEY);
  } catch {
    // ignore
  }
  return clean;
}

function resolveDisplayUserName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed || trimmed === 'Bơ') return 'Người học';
  return trimmed;
}

function resolveReminderLabel(rawLabel) {
  const trimmed = String(rawLabel || '').trim();
  if (!trimmed || /sổ tay alibaba/i.test(trimmed)) {
    return 'Ôn từ Sổ tay & làm bài tập tiếng Trung';
  }
  return trimmed;
}

const state = {
  settings: loadSettings(),
  profile: getUserProfile(),
  appearance: loadAppearanceV6(),
  reminder: loadReminderConfig(),
  streak: loadStreakState(),
  vocab: loadLocalVocab(),
  bundle: null,
  exercises: loadLastExercises(),
  quizScore: { correct: 0, total: 0, answered: new Set() },
  fcIndex: 0,
  fcFlipped: false,
  fcShowImage: true,
  writingTasks: [],
  writingWordIdx: 0,
  writingCharIdx: 0,
  writingBoard: null,
  activeMic: null,

  // Tab & Dictionary state
  activeTab: 'dict',
  activeDictSubView: 'home', // 'home' | 'detail' | 'idioms' | 'colloquial'
  searchMode: 'auto', // 'auto' | 'cn' | 'vi'
  currentWord: null,
  currentWordPack: null,
  currentVisualMode: 'illustration', // 'illustration' | 'decomp'
  currentPolyIdx: 0,
  currentMwIdx: 0,
  currentDetailSubtab: 'vocab',
  detailReturnTab: 'dict',
  detailReturnSubView: 'home',
  detailWritingBoard: null,
  detailHanziCharIdx: 0,

  // Modals state
  hwModalBoard: null,
  hwModalChars: [],
  hwModalCharIdx: 0,
  radicalStrokeFilter: 'all',
  radicalScriptFilter: 'both',
  pronMic: null,

  // Translate & Tutor state
  transDirection: 'auto',
  lastTransText: '',
  lastTransChinese: '',

  // Homework Studio state
  activeHwSubpane: 'hsk600',
  activeStudySubpane: 'topics1600',
  activeHwTopicId: 'unique_china',
  homeworkPack: null,
  hwMcScore: { correct: 0, total: 0, answered: new Set() },
  hwCultureScore: { correct: 0, total: 0, answered: new Set() },

  // Sổ tay state
  vocabFilter: 'all',
  viewMode: 'grid',
  page: 1,
  autoplayTimer: null,
  autoplayIndex: -1,
  pendingCsvEntries: [],
  pendingCsvSource: 'hanzii_csv_upload',
  saveNoteModalWord: null,
  trafficWorkerUrl: loadTrafficWorkerUrl(),

  // v5.0.0 - v7.0.0 UI Controllers & Adapter
  uiHostAdapter: null,
  displayToolbarCtrl: null,
  visualCardCtrl: null,
  wordPracticeV3Ctrl: null,
  randomCatalogCtrl: null,
  hskExamStudioCtrl: null,
  studyTopics1600Ctrl: null,
  notebookStudioCtrl: null,
  trafficGuardCtrl: null,
  studyPronounceStudio: null,
  modalPronounceStudio: null,
  gmailSyncModal: null,
  unsubExercisePinyinPrefs: null,
  v8IdiomsCtrl: null,
  v8ColloquialCtrl: null,
};

function getEffectiveWorkerUrlForImages() {
  return String(state.settings?.workerUrl || state.trafficWorkerUrl || '').trim();
}

function attachR2WebpImg(
  imgEl,
  hanzi,
  { alt = '', vi = '', simplified = '', lazy = true, hideTarget = null } = {}
) {
  if (!imgEl) return;
  const word = String(hanzi || '').trim();
  const viHint = String(vi || '').trim();
  const targetToHide = hideTarget || imgEl.closest('.nb-list-thumb-wrap, .fc-media-wrap') || imgEl;
  const hideThumb = () => {
    if (targetToHide && targetToHide !== imgEl) {
      targetToHide.classList.add('hidden');
    } else {
      imgEl.classList.add('hidden');
      imgEl.style.display = 'none';
    }
  };
  const showThumb = () => {
    if (targetToHide && targetToHide !== imgEl) {
      targetToHide.classList.remove('hidden');
    }
    imgEl.classList.remove('hidden');
    imgEl.style.display = '';
  };

  const r2Url = word ? buildR2VocabImageUrl(word, getEffectiveWorkerUrlForImages(), simplified, viHint) : '';
  imgEl.alt = alt;
  imgEl.loading = lazy ? 'lazy' : 'eager';
  imgEl.decoding = 'async';
  imgEl.referrerPolicy = 'no-referrer';

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (r2Url && !isOffline) {
    showThumb();
    imgEl.onerror = () => {
      imgEl.onerror = null;
      hideThumb();
    };
    imgEl.src = r2Url;
  } else {
    imgEl.onerror = null;
    imgEl.removeAttribute('src');
    hideThumb();
  }
}

const HANZI_ANY_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const STRUCTURED_PY_SPLIT_RE = /(\{\{py:[^}]+\}\})/g;
const STRUCTURED_PY_SINGLE_RE = /^\{\{py:[^}]+\}\}$/;

function appendAppStructuredText(
  containerEl,
  rawText,
  { protectPinyin = false, enableScriptSwitch = false } = {}
) {
  if (!containerEl) return containerEl;
  const text = String(rawText ?? '');
  if (!text) return containerEl;

  if (!enableScriptSwitch) {
    appendStructuredText(document, containerEl, text, { protectPinyin });
    return containerEl;
  }

  if (!text.includes('{{py:')) {
    if (HANZI_ANY_RE.test(text)) {
      const sp = document.createElement('span');
      setCnElement(sp, text);
      containerEl.appendChild(sp);
    } else {
      appendStructuredText(document, containerEl, text, { protectPinyin });
    }
    return containerEl;
  }

  const parts = text.split(STRUCTURED_PY_SPLIT_RE);
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (STRUCTURED_PY_SINGLE_RE.test(part)) {
      appendStructuredText(document, containerEl, part, { protectPinyin });
    } else if (HANZI_ANY_RE.test(part)) {
      const sp = document.createElement('span');
      setCnElement(sp, part);
      containerEl.appendChild(sp);
    } else {
      appendStructuredText(document, containerEl, part, { protectPinyin });
    }
  }
  return containerEl;
}

function isHsk12LevelLabel(levelStr) {
  const s = String(levelStr || '').trim().toUpperCase();
  if (!s) return false;
  return /^(?:HSK\s*)?(?:1|2|1\s*[-–—]\s*2)(?:\b|$)/.test(s);
}

function isWordHsk12(hanzi) {
  const w = String(hanzi || '').trim();
  if (!w) return false;
  const hit = getIndexEntrySync(w);
  return isHsk12LevelLabel(hit?.hsk || '');
}

function stripStructuredPinyinTokens(rawText) {
  return String(rawText ?? '')
    .replace(/\{\{py:[^}]+\}\}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripExamGlossLeaks(rawText) {
  return String(rawText ?? '')
    .replace(/\(\s*(?:Hán\s*Việt|Nghĩa|nghĩa|Gợi\s*ý)\s*:[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function appendExamPureText(containerEl, rawText, { allowPinyin = false, enableScriptSwitch = true } = {}) {
  const cleaned = allowPinyin ? stripExamGlossLeaks(rawText) : stripStructuredPinyinTokens(stripExamGlossLeaks(rawText));
  return appendAppStructuredText(containerEl, cleaned, {
    protectPinyin: Boolean(allowPinyin),
    enableScriptSwitch,
  });
}

function syncExercisePinyinScopes(prefs) {
  const active = prefs || getDisplayPrefs();
  const hidePyGlobal = Boolean(active.hidePinyin || active.hideExercisePinyin);

  // Pure-Chinese locked exam & exercise workspaces are strictly immune to global Hide Pinyin / Vi / Han-Viet
  ['hwWorkspace', 'detailInlinePracticeBanner', 'exerciseWorkspace'].forEach((id) => {
    const el = $(id);
    if (!el) return;
    if (el.classList.contains('exam-pure-cn') || el.getAttribute('data-exam-locked') === '1') {
      el.classList.remove('exercise-hide-pinyin');
      return;
    }
    el.classList.toggle('exercise-hide-pinyin', hidePyGlobal);
  });
}

function renderCnHtml(
  simpText,
  { tradText = '', highlight = '', className = '', tag = 'span', markClass = 'hl-word' } = {}
) {
  const simp = String(simpText ?? '');
  if (!simp) return '';
  const trad = String(tradText || (HANZI_ANY_RE.test(simp) ? toTraditional(simp) : simp));
  const mode = getDisplayPrefs().scriptMode;
  const highlightTrad = highlight ? toTraditional(String(highlight)) : '';
  return formatHanziHtml(simp, trad, mode, {
    wrap: true,
    tag,
    className,
    highlight,
    highlightTrad,
    markClass,
  });
}

function setCnElement(el, simpText, tradText = '', { highlight = '', markClass = 'hl-word' } = {}) {
  if (!el) return;
  const simp = String(simpText ?? '');
  const trad = String(tradText || (HANZI_ANY_RE.test(simp) ? toTraditional(simp) : simp));
  el.setAttribute('data-cn-simp', simp);
  if (trad !== simp) {
    el.setAttribute('data-cn-trad', trad);
  } else {
    el.removeAttribute('data-cn-trad');
  }
  if (highlight) {
    el.setAttribute('data-cn-highlight', String(highlight));
  } else {
    el.removeAttribute('data-cn-highlight');
  }
  const mode = getDisplayPrefs().scriptMode;
  const highlightTrad = highlight ? toTraditional(String(highlight)) : '';
  el.innerHTML = formatHanziHtml(simp, trad, mode, {
    highlight,
    highlightTrad,
    markClass,
  });
}

function createUiHostAdapter() {
  return {
    speakChinese(text, rate = 0.9) {
      return speakChinese(text, rate);
    },
    cancelSpeech() {
      return cancelSpeech();
    },
    getTtsProxyUrl() {
      return resolveEffectiveTtsProxyUrl(state.trafficWorkerUrl);
    },
    openWordDetail(hanzi, opts = {}) {
      const requestedTab = opts?.initialSubtab || opts?.subtab || 'vocab';
      const normalizedSubtab = requestedTab === 'dict' ? 'vocab' : requestedTab;
      return openWordDetail(hanzi, {
        returnTab: opts?.returnTab ?? state.activeTab ?? 'dict',
        initialSubtab: normalizedSubtab,
      });
    },
    openWordPractice(hanzi) {
      return openWordDetail(hanzi, {
        returnTab: state.activeTab || 'dict',
        initialSubtab: 'practice',
      });
    },
    gradeTranslation(payload = {}) {
      return gradeTranslationWithGemini({
        vietnamesePrompt: payload.vietnamesePrompt || '',
        requiredWords: payload.requiredWords || [],
        userAnswerCn: payload.userAnswerCn || '',
        referenceCn: payload.referenceCn || '',
        settings: state.settings,
      });
    },
    recordActivity(activityLabel = 'word_practice', showFeedback = false) {
      recordTodayActivity(activityLabel, Boolean(showFeedback));
    },
    showToast(msg) {
      showToast(msg);
    },
    getDisplayPrefs() {
      return getDisplayPrefs();
    },
    setHideExercisePinyin(val) {
      return setHideExercisePinyin(val);
    },
    openPronounceModal(wordObj) {
      openPronounceModal(wordObj);
    },
    switchDetailSubtab(subtab) {
      switchDetailSubtab(subtab === 'dict' ? 'vocab' : subtab);
    },
    startChineseListening(cbOrOpts) {
      if (typeof cbOrOpts === 'function') {
        return startChineseListening({
          onInterim: (t) => cbOrOpts(t),
          onFinal: (t) => cbOrOpts(t),
          onError: (msg) => showToast(msg),
        });
      }
      return startChineseListening(cbOrOpts || {});
    },
    renderWordOrderPuzzleList(containerEl, puzzles, opts = {}) {
      return renderWordOrderPuzzleList(containerEl, puzzles, opts);
    },
    getSavedVocab() {
      return activeNotebookWords();
    },
    getNotebookWords() {
      return activeNotebookWords();
    },
    getAlibabaWords() {
      return activeNotebookWords();
    },
    getLearningWords() {
      return activeNotebookWords().filter((w) => Number(w?.mastery_score ?? 0) < 70);
    },
    isWordInAlibaba(hanzi) {
      return isWordInAlibaba(hanzi);
    },
    getTrafficWorkerUrl() {
      return state.trafficWorkerUrl || '';
    },
    openNotebookLevel(levelId) {
      const normalized = normalizeNotebookId(levelId);
      switchTab('notebook');
      state.notebookStudioCtrl?.openNotebook(normalized);
    },
    onSaveWordModal(wordObj) {
      openSaveWordNoteModal(wordObj);
    },
    openGmailSyncModal(opts = {}) {
      if (!state.gmailSyncModal) return false;
      if (typeof opts === 'function') {
        return state.gmailSyncModal.ensureEmailThen(opts);
      }
      if (typeof opts?.onComplete === 'function') {
        return state.gmailSyncModal.ensureEmailThen(opts.onComplete, opts);
      }
      return state.gmailSyncModal.open(opts);
    },
    applyWordReview(hanzi, rating) {
      return applyWordReview(hanzi, rating);
    },
    onScriptModeChange(mode) {
      syncAllScriptNodes(document.body, mode);
      if (state.currentWord) {
        renderDetailHanziTab(state.currentWord);
        if (state.currentDetailSubtab === 'hanzi') {
          mountDetailHanziChar();
        }
      }
      if (state.writingTasks.length > 0) {
        renderWritingChars();
        if (state.activeTab === 'study' && $('skill-writing')?.classList.contains('active')) {
          mountCurrentWritingChar();
        }
      }
    },
  };
}

let toastTimer = null;
function showToast(msg) {
  const el = $('globalToast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4200);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlightTargetHtml(sentence, targetWord) {
  const safe = escapeHtml(sentence || '');
  const t = String(targetWord || '').trim();
  if (!t) return safe;
  const escapedTarget = escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(escapedTarget, 'g'), `<span class="hl-word">${escapeHtml(t)}</span>`);
}

function activeNotebookWords() {
  const nb = state.settings.notebook || DEFAULT_NOTEBOOK;
  return state.vocab.filter(
    (w) => w.status !== 'archived' && isSameNotebook(w.notebook || DEFAULT_NOTEBOOK, nb)
  );
}

function findSavedVocabEntry(hanzi) {
  const raw = String(hanzi || '').trim();
  if (!raw) return null;
  const simp = toSimplified(raw);
  return activeNotebookWords().find(
    (w) => w.hanzi_key === simp || w.hanzi === simp || w.hanzi === raw || w.hanzi_key === raw
  ) || null;
}

function isWordInAlibaba(hanzi) {
  return Boolean(findSavedVocabEntry(hanzi));
}

function refreshNotebookStudioSafe() {
  if (state.notebookStudioCtrl && typeof state.notebookStudioCtrl.refresh === 'function') {
    state.notebookStudioCtrl.refresh();
  }
}

function formatNumberVi(n) {
  const num = Number(n) || 0;
  if (num >= 1000) return num.toLocaleString('vi-VN');
  return String(num);
}

/* ==========================================================================
   PROFILE, THEME, STREAK & DAILY REMINDER
   ========================================================================== */
function applyProfileAndTheme() {
  const p = state.profile;
  const theme = p.theme === 'light' ? 'light' : 'dark';
  const appCfg = state.appearance || loadAppearanceV6();
  const bgTheme = appCfg.bgTheme === 'minimal' ? 'minimal' : 'tet2027';
  const bgBrightness = Number.isFinite(Number(appCfg.bgBrightness))
    ? Math.max(60, Math.min(110, Math.round(Number(appCfg.bgBrightness))))
    : 92;

  document.documentElement.dataset.theme = theme;
  document.documentElement.setAttribute('data-bg-theme', bgTheme);
  document.documentElement.style.setProperty('--hc-bg-brightness', String(bgBrightness / 100));

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = theme === 'light' ? '#FFFFFF' : '#0D9488';

  const quickThemeBtn = $('btnThemeQuickToggle');
  if (quickThemeBtn) {
    quickThemeBtn.textContent = theme === 'light' ? '☀️' : '🌙';
    quickThemeBtn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    quickThemeBtn.title = theme === 'light'
      ? 'Đang ở chế độ Sáng — bấm để chuyển Tối'
      : 'Đang ở chế độ Tối — bấm để chuyển Sáng';
  }

  const bgThemeBtn = $('btnBgThemeToggle');
  if (bgThemeBtn) {
    const isTet = bgTheme === 'tet2027';
    bgThemeBtn.classList.toggle('active', isTet);
    bgThemeBtn.setAttribute('aria-pressed', isTet ? 'true' : 'false');
    bgThemeBtn.textContent = isTet ? '🏮 Tết 2027' : '🎨 Nền tối giản';
    bgThemeBtn.title = isTet
      ? 'Đang bật nền Tết Đinh Mùi 2027 — bấm để chuyển nền tối giản'
      : 'Đang ở nền tối giản — bấm để bật nền Tết Đinh Mùi 2027';
  }

  const displayName = resolveDisplayUserName(p.name);
  if ($('topAvatar')) $('topAvatar').textContent = p.avatar || '🥑';
  if ($('homeAvatar')) $('homeAvatar').textContent = p.avatar || '🥑';
  if ($('topUserName')) $('topUserName').textContent = displayName;
  if ($('homeUserName')) $('homeUserName').textContent = displayName;
}

function renderStreakUI() {
  state.streak = loadStreakState();
  const s = state.streak;

  if ($('homeStreakFlameNum')) $('homeStreakFlameNum').textContent = String(s.current_streak || 0);
  if ($('homeStreakText')) $('homeStreakText').textContent = `chuỗi ${s.current_streak || 0} ngày`;
  if ($('studyStreakCount')) $('studyStreakCount').textContent = `${s.current_streak || 0} ngày`;

  const rem = state.reminder;
  const remLabel = resolveReminderLabel(rem.label);
  if ($('studyReminderSummary')) {
    $('studyReminderSummary').textContent = rem.enabled
      ? `Nhắc học hằng ngày lúc ${rem.time} • ${remLabel}`
      : 'Nhắc học hằng ngày đang tắt (bật trong Cài đặt)';
  }

  // Render 7 circles T2..CN on Home Dashboard
  const homeDays = $('homeStreakDays');
  if (homeDays) {
    homeDays.innerHTML = '';
    (s.week_days || []).forEach((d) => {
      const item = document.createElement('div');
      item.className = `streak-day-item${d.done ? ' done' : ''}${d.is_today ? ' today' : ''}`;
      item.title = `${d.label} (${d.date})${d.done ? ' — Đã học' : ''}`;
      item.innerHTML = `
        <span class="streak-circle">${d.done ? '✓' : ''}</span>
        <span class="streak-day-label">${escapeHtml(d.label)}</span>
      `;
      homeDays.appendChild(item);
    });
  }

  // Render compact T2..CN strip on Study Tab
  const miniDays = $('studyStreakDays');
  if (miniDays) {
    miniDays.innerHTML = '';
    (s.week_days || []).forEach((d) => {
      const dot = document.createElement('span');
      dot.className = `mini-day-dot${d.done ? ' done' : ''}`;
      dot.textContent = d.done ? '✓' : d.label;
      dot.title = `${d.label} (${d.date})`;
      miniDays.appendChild(dot);
    });
  }

  // Check Due Reminder Banner on Home
  const dueInfo = checkDueReminder();
  const banner = $('homeReminderBanner');
  if (banner) {
    if (dueInfo.due) {
      if ($('homeReminderMsg')) $('homeReminderMsg').textContent = resolveReminderLabel(dueInfo.message);
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }
}

function recordTodayActivity(activityLabel = 'homework', showFeedback = false) {
  const before = state.streak?.studied_today;
  state.streak = markTodayStudied(activityLabel);
  renderStreakUI();
  if (showFeedback || !before) {
    showToast(`🔥 Đã ghi nhận học tập hôm nay! Chuỗi hiện tại: ${state.streak.current_streak} ngày.`);
  }
}

function downloadReminderIcsFile() {
  const ics = buildReminderIcs({
    ...state.reminder,
    label: resolveReminderLabel(state.reminder.label),
  });
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nhac-hoc-tieng-trung-hancidian.ics';
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Đã tải lịch nhắc hằng ngày lúc ${state.reminder.time} (.ics) — mở tệp để thêm vào Lịch điện thoại!`);
}

/* ==========================================================================
   HEADER STATS, DICTIONARY META & NAVIGATION
   ========================================================================== */
function updateDictStatusPill() {
  const meta = getDictMeta();
  const v8Stats = getV8LexiconStats();
  const total = Math.max(
    meta?.total_entries || 0,
    meta?.indexed_entries || 0,
    v8Stats?.total_indexed_words || 0,
    v8Stats?.total_catalog_words || 0,
  );
  const label = total >= 1000
    ? `${formatNumberVi(total)} từ Trung–Việt`
    : 'Từ điển Trung–Việt & Sổ tay';
  const compactCount = total >= 1000
    ? `${formatNumberVi(total)} từ`
    : '78.000+ từ';
  if ($('dictStatusPill')) $('dictStatusPill').textContent = label;
  if ($('topDictCount')) $('topDictCount').textContent = compactCount;
}

function refreshHeaderAndStats() {
  const words = activeNotebookWords();
  const nb = state.settings.notebook || DEFAULT_NOTEBOOK;
  const nbLabel = normalizeNotebookName(nb, { forDisplay: true }) || DEFAULT_NOTEBOOK_LABEL;
  if ($('pillNotebookCount')) $('pillNotebookCount').textContent = `${words.length} từ đã lưu`;
  if ($('vocabTotalLabel')) $('vocabTotalLabel').textContent = String(words.length);
  if ($('notebookTitleHeading')) $('notebookTitleHeading').textContent = nbLabel;
  if ($('promoWordCount')) $('promoWordCount').textContent = String(words.length);

  state.bundle = buildGeminiContextBundle(words, {
    notebook: nb,
    count: state.settings.batchSize || 12,
    userPrompt: $('studyPromptInput')?.value || '',
  });

  if (words.length === 0) {
    if ($('tier2Summary')) $('tier2Summary').textContent = 'Tầng 2: Sổ tay chưa có từ';
    $('emptyStudyBanner')?.classList.remove('hidden');
    $('emptyVocabBanner')?.classList.remove('hidden');
    $('exerciseWorkspace')?.classList.add('hidden');
  } else {
    const bc = state.bundle.bucket_counts;
    if ($('tier2Summary')) {
      $('tier2Summary').textContent =
        `Tầng 2 chọn ${state.bundle.selected_count}/${words.length} từ (${bc.NEW_RECENT} mới, ${bc.WEAK_OR_LAPSED} hay quên) • ~${state.bundle.estimated_tokens} tok`;
    }
    $('emptyStudyBanner')?.classList.add('hidden');
    $('emptyVocabBanner')?.classList.add('hidden');
    if (state.exercises) {
      $('exerciseWorkspace')?.classList.remove('hidden');
    }
  }

  if ($('gemPreviewDoc')) {
    $('gemPreviewDoc').value = renderGeminiDriveDoc(words, { notebook: nb });
  }
  if ($('linkGeminiDoc')) {
    $('linkGeminiDoc').href = state.settings.driveDocUrl || DEFAULT_DRIVE_DOC_URL;
  }

  renderHwWordPicker();
  renderHomeNotebooksStrip();
  state.studyPronounceStudio?.refreshNotebookWords?.();
  state.modalPronounceStudio?.refreshNotebookWords?.();
}

function getAllActiveVocabWords() {
  return state.vocab.filter((w) => w && w.status !== 'archived');
}

function countWordsInCustomNotebook(nbId) {
  const target = String(nbId || '').trim();
  if (!target) return 0;
  return getAllActiveVocabWords().filter((w) => {
    const nbs = Array.isArray(w.notebooks) && w.notebooks.length > 0 ? w.notebooks : [w.notebook || DEFAULT_NOTEBOOK];
    return nbs.includes(target) || w.notebook === target;
  }).length;
}

function renderHomeNotebooksStrip() {
  const row = $('homeNotebooksRow');
  if (!row) return;
  row.textContent = '';

  const myWordsCount = activeNotebookWords().length;
  const customNotebooks = loadCustomNotebooks();

  const makeChip = (label, count, nbTargetId, isPrimary = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nb-custom-chip${isPrimary ? ' active' : ''}`;
    btn.dataset.homeNb = nbTargetId;

    const lblSpan = document.createElement('span');
    lblSpan.textContent = label;
    const cntSpan = document.createElement('span');
    cntSpan.className = 'nb-custom-chip-count';
    cntSpan.textContent = String(count);

    btn.appendChild(lblSpan);
    btn.appendChild(cntSpan);
    btn.addEventListener('click', () => {
      switchTab('notebook');
      state.notebookStudioCtrl?.openNotebook(nbTargetId);
    });
    return btn;
  };

  row.appendChild(makeChip('⭐ Sổ tay của tôi', myWordsCount, 'my_notebook', true));

  customNotebooks.forEach((nb) => {
    const cnt = countWordsInCustomNotebook(nb.id);
    row.appendChild(makeChip(`📒 ${nb.name}`, cnt, `custom:${nb.id}`, false));
  });
}

function openHomeCreateNotebookFlow() {
  const launch = () => {
    openCreateNotebookModal(
      (notebook) => {
        renderHomeNotebooksStrip();
        refreshNotebookStudioSafe();
        if (notebook?.id) {
          switchTab('notebook');
          state.notebookStudioCtrl?.openNotebook(`custom:${notebook.id}`);
        }
      },
      { showToast },
    );
  };
  if (state.gmailSyncModal && !hasConfirmedUserEmail()) {
    state.gmailSyncModal.ensureEmailThen(() => launch());
  } else {
    launch();
  }
}

function renderHomeWordShowcase() {
  const grid = $('homeWordShowcaseGrid');
  if (!grid) return;
  const words = getCuratedShowcaseWords(12);
  grid.innerHTML = '';

  words.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'showcase-word-card';

    const top = document.createElement('div');
    top.innerHTML = `
      <div class="swc-top">
        <div class="swc-hanzi" title="Tra từ điển HanCidian">${renderCnHtml(item.w, { tradText: item.tr || '' })}</div>
        ${item.hsk ? `<span class="ac-hsk">${escapeHtml(item.hsk)}</span>` : ''}
      </div>
      <div class="swc-py">${item.py ? `<span class="vp-pinyin">${escapeHtml(item.py)}</span>` : ''}${item.hv ? ` · <span class="vp-sinovi">${escapeHtml(item.hv)}</span>` : ''}</div>
      <div class="swc-vi vp-vi">${escapeHtml(item.vi || 'Bấm để tra nghĩa & luyện bài tập A–Z')}</div>
    `;
    top.querySelector('.swc-hanzi')?.addEventListener('click', () =>
      openWordDetail(item.w, { returnTab: 'dict', initialSubtab: 'vocab' })
    );

    const actions = document.createElement('div');
    actions.className = 'swc-actions';

    const lookupBtn = document.createElement('button');
    lookupBtn.type = 'button';
    lookupBtn.className = 'swc-btn';
    lookupBtn.textContent = 'Tra từ';
    lookupBtn.addEventListener('click', () =>
      openWordDetail(item.w, { returnTab: 'dict', initialSubtab: 'vocab' })
    );

    const practiceBtn = document.createElement('button');
    practiceBtn.type = 'button';
    practiceBtn.className = 'swc-btn swc-btn-practice';
    practiceBtn.textContent = 'Bài tập';
    practiceBtn.addEventListener('click', () =>
      openWordDetail(item.w, { returnTab: 'dict', initialSubtab: 'practice' })
    );

    actions.appendChild(lookupBtn);
    actions.appendChild(practiceBtn);
    card.appendChild(top);
    card.appendChild(actions);
    grid.appendChild(card);
  });
}

function renderWordOrderPuzzleList(containerEl, puzzles, { scoreEl = null, activityTag = 'word_order', allowPinyin = false } = {}) {
  if (!containerEl) return;
  containerEl.innerHTML = '';
  const list = Array.isArray(puzzles) ? puzzles : [];
  const solvedSet = new Set();

  const updateScore = () => {
    if (!scoreEl) return;
    scoreEl.textContent = list.length > 0
      ? `${solvedSet.size} / ${list.length} câu đúng`
      : 'Chưa có bài xếp câu';
  };
  updateScore();

  if (list.length === 0) {
    containerEl.innerHTML = '<p class="muted-sm">Chưa có bài xếp câu cho mục này.</p>';
    return;
  }

  list.forEach((puzzle, idx) => {
    const tokensShuffled = Array.isArray(puzzle.tokens_shuffled) ? puzzle.tokens_shuffled : [];
    const selectedIndices = [];
    const puzzleAllowPy = Boolean(allowPinyin || isWordHsk12(puzzle.target_hanzi));

    const card = document.createElement('div');
    card.className = 'wo-card';

    // Pure-Chinese Lock: system prompt in Vietnamese, ZERO Vietnamese translation of the Chinese sentence!
    const header = document.createElement('div');
    header.className = 'wo-prompt-row';
    header.innerHTML = `
      <div class="wo-meaning">Câu ${idx + 1}: Sắp xếp các từ thành câu hoàn chỉnh</div>
      ${puzzle.target_hanzi ? `<span class="pill pill-coral">${renderCnHtml(puzzle.target_hanzi)}</span>` : ''}
    `;

    const tray = document.createElement('div');
    tray.className = 'wo-tray';

    const bank = document.createElement('div');
    bank.className = 'wo-bank';

    const feedback = document.createElement('div');
    feedback.className = 'wo-feedback hidden';

    const renderChips = () => {
      tray.innerHTML = '';
      if (selectedIndices.length === 0) {
        const ph = document.createElement('span');
        ph.className = 'wo-placeholder';
        ph.textContent = 'Chạm vào các thẻ từ bên dưới theo đúng thứ tự...';
        tray.appendChild(ph);
      } else {
        selectedIndices.forEach((srcIdx, pos) => {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'wo-chip in-tray';
          setCnElement(chip, tokensShuffled[srcIdx]);
          chip.title = 'Chạm để bỏ thẻ này khỏi câu';
          chip.addEventListener('click', () => {
            selectedIndices.splice(pos, 1);
            tray.classList.remove('ok', 'err');
            feedback.classList.add('hidden');
            renderChips();
          });
          tray.appendChild(chip);
        });
      }

      bank.innerHTML = '';
      tokensShuffled.forEach((tok, srcIdx) => {
        const used = selectedIndices.includes(srcIdx);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `wo-chip${used ? ' used' : ''}`;
        btn.disabled = used;
        setCnElement(btn, tok);
        btn.addEventListener('click', () => {
          if (selectedIndices.includes(srcIdx)) return;
          selectedIndices.push(srcIdx);
          tray.classList.remove('ok', 'err');
          feedback.classList.add('hidden');
          renderChips();
        });
        bank.appendChild(btn);
      });
    };

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'btn btn-coral-sm';
    checkBtn.textContent = 'Kiểm tra';
    checkBtn.addEventListener('click', () => {
      const userTokens = selectedIndices.map((i) => tokensShuffled[i]);
      const res = gradeWordOrderAttempt(puzzle, userTokens);
      tray.classList.toggle('ok', res.ok);
      tray.classList.toggle('err', !res.ok);

      feedback.classList.remove('hidden', 'ok', 'err');
      feedback.classList.add(res.ok ? 'ok' : 'err');
      feedback.innerHTML = `
        <div><strong>${res.ok ? '🎉 Chính xác!' : '💡 Chưa đúng thứ tự:'}</strong></div>
        <div class="wo-feedback-meta">
          ${puzzle.target_cn ? `<div><strong>Đáp án:</strong> ${renderCnHtml(puzzle.target_cn)}</div>` : ''}
          ${puzzleAllowPy && puzzle.target_py ? `<div><span class="vp-pinyin vp-no-hide vp-pinyin-required">${escapeHtml(puzzle.target_py)}</span></div>` : ''}
        </div>
        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-surface-sm wo-spk-ans">🔊 Nghe lại</button>
        </div>
      `;
      feedback.querySelector('.wo-spk-ans')?.addEventListener('click', () =>
        speakChinese(puzzle.target_cn || res.expected_cn, 0.9)
      );

      if (res.ok) {
        solvedSet.add(idx);
        updateScore();
        recordTodayActivity(activityTag, false);
        if (puzzle.target_hanzi && isWordInAlibaba(puzzle.target_hanzi)) {
          applyWordReview(puzzle.target_hanzi, 2);
        }
      }
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-surface-sm';
    resetBtn.textContent = 'Làm lại';
    resetBtn.addEventListener('click', () => {
      selectedIndices.length = 0;
      tray.classList.remove('ok', 'err');
      feedback.classList.add('hidden');
      renderChips();
    });

    const listenBtn = document.createElement('button');
    listenBtn.type = 'button';
    listenBtn.className = 'btn btn-surface-sm';
    listenBtn.textContent = '🔊 Nghe lại';
    listenBtn.addEventListener('click', () => speakChinese(puzzle.target_cn || '', 0.9));

    btnRow.appendChild(checkBtn);
    btnRow.appendChild(resetBtn);
    btnRow.appendChild(listenBtn);

    renderChips();
    card.appendChild(header);
    card.appendChild(tray);
    card.appendChild(bank);
    card.appendChild(btnRow);
    card.appendChild(feedback);
    containerEl.appendChild(card);
  });
}

function switchHomeworkSubpane(paneKey = 'hsk600') {
  const valid = paneKey === 'dynamic' || paneKey === 'catalog720k' ? paneKey : 'hsk600';
  state.activeHwSubpane = valid;
  document.querySelectorAll('#hwStudioSubnav .hc-subnav-btn').forEach((btn) => {
    const isAct = btn.dataset.hwPane === valid;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });
  $('hwPaneHsk600')?.classList.toggle('hidden', valid !== 'hsk600');
  $('hwPaneDynamic')?.classList.toggle('hidden', valid !== 'dynamic');
  $('hwPaneCatalog720k')?.classList.toggle('hidden', valid !== 'catalog720k');
  if (valid === 'dynamic' && !state.homeworkPack) {
    loadPrebuiltHomeworkInstant(state.activeHwTopicId || 'unique_china');
  }
}

function switchStudySubpane(paneKey = 'topics1600', opts = {}) {
  const valid = paneKey === 'skills4' ? 'skills4' : 'topics1600';
  state.activeStudySubpane = valid;
  document.querySelectorAll('#studyStudioSubnav .hc-subnav-btn').forEach((btn) => {
    const isAct = btn.dataset.studyPane === valid;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
  });
  $('studyPaneTopics1600')?.classList.toggle('hidden', valid !== 'topics1600');
  $('studyPaneSkills4')?.classList.toggle('hidden', valid !== 'skills4');
  if (valid === 'skills4') {
    if (!opts.skipPersonalReset) {
      ensurePersonalNotebookExercises();
    }
    if ($('skill-writing')?.classList.contains('active')) {
      mountCurrentWritingChar();
    }
  } else {
    state.studyPronounceStudio?.stop?.();
  }
}

function switchTab(tabName, opts = {}) {
  stopAutoplay();
  if (tabName !== 'study') {
    state.studyPronounceStudio?.stop?.();
  }
  state.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  if (tabName === 'notebook') {
    refreshNotebookStudioSafe();
    renderVocabList();
    refreshHeaderAndStats();
    if (!hasConfirmedUserEmail() && state.gmailSyncModal) {
      state.gmailSyncModal.ensureEmailThen(() => {});
    }
  }
  if (tabName === 'study') {
    renderStreakUI();
    refreshHeaderAndStats();
    if (!opts.skipPersonalReset && state.activeStudySubpane === 'skills4') {
      ensurePersonalNotebookExercises();
    }
  }
  if (tabName === 'dict') {
    renderStreakUI();
    renderHomeNotebooksStrip();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function showDictHomeView() {
  state.activeDictSubView = 'home';
  $('dictDetailView')?.classList.add('hidden');
  $('v8IdiomsPanel')?.classList.add('hidden');
  $('v8ColloquialPanel')?.classList.add('hidden');
  $('dictHomeView')?.classList.remove('hidden');
  hideAllAutocomplete();
  renderStreakUI();
}

function openV8IdiomsExplorer() {
  if (state.activeTab !== 'dict') {
    switchTab('dict');
  }
  state.activeDictSubView = 'idioms';
  $('dictHomeView')?.classList.add('hidden');
  $('dictDetailView')?.classList.add('hidden');
  $('v8ColloquialPanel')?.classList.add('hidden');
  $('v8IdiomsPanel')?.classList.remove('hidden');
  hideAllAutocomplete();

  const mountEl = $('v8IdiomsMount');
  if (mountEl) {
    if (!state.v8IdiomsCtrl) {
      state.v8IdiomsCtrl = renderIdiomsExplorer(mountEl, {
        getIdiomsCatalog: (opts) => getIdiomsCatalog(opts),
        openWordDetail: (word) => openWordDetail(word, { returnTab: 'dict', returnSubView: 'idioms' }),
        speakChinese: (text) => speakChinese(text, 0.88),
        workerUrl: getEffectiveWorkerUrlForImages(),
      });
    } else {
      state.v8IdiomsCtrl.refresh();
    }
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openV8Colloquial2027Explorer() {
  if (state.activeTab !== 'dict') {
    switchTab('dict');
  }
  state.activeDictSubView = 'colloquial';
  $('dictHomeView')?.classList.add('hidden');
  $('dictDetailView')?.classList.add('hidden');
  $('v8IdiomsPanel')?.classList.add('hidden');
  $('v8ColloquialPanel')?.classList.remove('hidden');
  hideAllAutocomplete();

  const mountEl = $('v8ColloquialMount');
  if (mountEl) {
    if (!state.v8ColloquialCtrl) {
      state.v8ColloquialCtrl = renderColloquial2027Explorer(mountEl, {
        getColloquial2027Catalog: (opts) => getColloquial2027Catalog(opts),
        openWordDetail: (word) => openWordDetail(word, { returnTab: 'dict', returnSubView: 'colloquial' }),
        speakChinese: (text) => speakChinese(text, 0.88),
        workerUrl: getEffectiveWorkerUrlForImages(),
      });
    } else {
      state.v8ColloquialCtrl.refresh();
    }
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openModal(modalId) {
  const el = $(modalId);
  if (!el) return;
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(modalId) {
  const el = $(modalId);
  if (!el) return;
  el.classList.add('hidden');
  if (modalId === 'pronounceModal') {
    state.modalPronounceStudio?.stop?.();
    if (state.pronMic) {
      try { state.pronMic.stop(); } catch { /* ignore */ }
      state.pronMic = null;
    }
  }
  const anyOpen = document.querySelector('.modal-backdrop:not(.hidden)');
  if (!anyOpen) document.body.style.overflow = '';
}

/* ==========================================================================
   BILINGUAL LIVE AUTOCOMPLETE & SEARCH LANGUAGE TOGGLE
   ========================================================================== */
function syncLangToggleUI() {
  [$('homeLangToggle'), $('detailLangToggle')].forEach((btn) => {
    if (!btn) return;
    btn.dataset.activeLang = state.searchMode;
    btn.title = state.searchMode === 'cn'
      ? 'Đang ưu tiên Trung → Việt (bấm để đổi)'
      : state.searchMode === 'vi'
        ? 'Đang ưu tiên Việt → Trung (bấm để đổi)'
        : 'Đang tìm Song ngữ tự động Trung + Việt (bấm để khóa cn/vi)';
  });
}

function cycleSearchLangMode() {
  state.searchMode = state.searchMode === 'auto' ? 'cn' : state.searchMode === 'cn' ? 'vi' : 'auto';
  syncLangToggleUI();
  const label = state.searchMode === 'cn' ? 'Ưu tiên Trung → Việt (cn)' : state.searchMode === 'vi' ? 'Ưu tiên Việt → Trung (vi)' : 'Song ngữ tự động (cn | vi)';
  showToast(label);
  // Refresh open dropdown if any
  if ($('homeSearchInput')?.value.trim()) {
    renderAutocomplete($('homeSearchInput').value, $('homeAutocomplete'));
  }
  if ($('detailSearchInput')?.value.trim() && !$('dictDetailView')?.classList.contains('hidden')) {
    renderAutocomplete($('detailSearchInput').value, $('detailAutocomplete'));
  }
}

function hideAllAutocomplete() {
  $('homeAutocomplete')?.classList.add('hidden');
  $('detailAutocomplete')?.classList.add('hidden');
}

function renderAutocomplete(query, containerEl) {
  if (!containerEl) return;
  const q = String(query || '').trim();
  if (!q) {
    containerEl.classList.add('hidden');
    containerEl.innerHTML = '';
    return;
  }

  const hits = searchBilingual(q, state.searchMode, 14);
  containerEl.innerHTML = '';

  if (hits.length === 0) {
    const fallbackBtn = document.createElement('button');
    fallbackBtn.type = 'button';
    fallbackBtn.className = 'ac-item';
    fallbackBtn.innerHTML = `
      <div class="ac-left">
        <div class="ac-top-line"><span class="ac-hanzi">${escapeHtml(q)}</span></div>
        <div class="ac-vi">Chưa có trong chỉ mục nhanh — bấm để tra chi tiết &amp; phân tích bằng ✨ AI</div>
      </div>
    `;
    fallbackBtn.addEventListener('click', () => openWordDetail(q));
    containerEl.appendChild(fallbackBtn);
    containerEl.classList.remove('hidden');
    return;
  }

  hits.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ac-item';
    btn.setAttribute('role', 'option');

    const thumbImg = document.createElement('img');
    thumbImg.className = 'search-item-thumb';
    attachR2WebpImg(thumbImg, item.w, {
      alt: '',
      vi: item.vi || '',
      lazy: true,
      hideTarget: thumbImg,
    });

    const leftDiv = document.createElement('div');
    leftDiv.className = 'ac-left';
    leftDiv.innerHTML = `
      <div class="ac-top-line">
        ${renderCnHtml(item.w, { tradText: item.tr || '', className: 'ac-hanzi' })}
        ${item.py ? `<span class="ac-pinyin vp-pinyin">${escapeHtml(item.py)}</span>` : ''}
        ${item.hv ? `<span class="ac-hv vp-sinovi">[${escapeHtml(item.hv)}]</span>` : ''}
      </div>
      <div class="ac-vi vp-vi">${escapeHtml(item.vi || '(Bấm để xem chi tiết đầy đủ)')}</div>
    `;

    const rightDiv = document.createElement('div');
    rightDiv.className = 'ac-right';
    rightDiv.innerHTML = `
      ${item.is_idiom ? `<span class="ac-hsk">🏮 Thành ngữ</span>` : ''}
      ${item.is_colloquial ? `<span class="ac-hsk">💬 2027</span>` : ''}
      ${item.hsk ? `<span class="ac-hsk">${escapeHtml(item.hsk)}</span>` : ''}
      ${item.in_notebook ? `<span class="ac-saved">🔖 Đã lưu</span>` : ''}
    `;

    btn.appendChild(thumbImg);
    btn.appendChild(leftDiv);
    btn.appendChild(rightDiv);
    btn.addEventListener('click', () => openWordDetail(item.w));
    containerEl.appendChild(btn);
  });

  containerEl.classList.remove('hidden');
}

/* ==========================================================================
   FULL WORD DETAIL VIEW (Matching Screenshots 1 & 2)
   ========================================================================== */
async function openWordDetail(hanzi, { returnTab = null, initialSubtab = 'vocab', returnSubView = null } = {}) {
  const clean = String(hanzi || '').trim();
  if (!clean) return;

  hideAllAutocomplete();
  state.detailReturnTab = returnTab || state.activeTab || 'dict';
  state.detailReturnSubView = returnSubView || (state.activeDictSubView === 'idioms' || state.activeDictSubView === 'colloquial' ? state.activeDictSubView : 'home');

  // Ensure Dict tab is visible and show Detail view
  if (state.activeTab !== 'dict') {
    switchTab('dict');
  }
  state.activeDictSubView = 'detail';
  $('dictHomeView')?.classList.add('hidden');
  $('v8IdiomsPanel')?.classList.add('hidden');
  $('v8ColloquialPanel')?.classList.add('hidden');
  $('dictDetailView')?.classList.remove('hidden');
  if ($('detailSearchInput')) $('detailSearchInput').value = clean;

  const full = await lookupWordFull(clean);
  if (!full) {
    showToast(`Không tìm thấy thông tin cho "${clean}".`);
    return;
  }

  state.currentWord = full;
  state.currentPolyIdx = 0;
  state.currentMwIdx = 0;
  state.detailHanziCharIdx = 0;

  renderWordDetail(full);
  switchDetailSubtab(initialSubtab);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function switchDetailSubtab(subtab) {
  state.currentDetailSubtab = subtab;
  document.querySelectorAll('.dsub-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.dtab === subtab);
  });
  document.querySelectorAll('.dpane').forEach((p) => {
    p.classList.toggle('active', p.id === `dpane-${subtab}`);
  });
  if (subtab === 'hanzi' && state.currentWord) {
    mountDetailHanziChar();
  }
}

function updateBookmarkButtonUI(hanzi) {
  const saved = isWordInAlibaba(hanzi);
  const btn = $('btnDetailBookmark');
  const badge = $('detailBookmarkBadge');
  if (btn) {
    btn.classList.toggle('saved', saved);
    btn.title = saved ? 'Đã lưu trong Sổ tay — bấm để sửa ghi chú hoặc hủy lưu' : 'Lưu vào Sổ tay kèm ghi chú';
  }
  if (badge) {
    badge.textContent = saved ? '✓' : '';
    badge.classList.toggle('hidden', !saved);
  }
}

function buildSaveWordPayload(wordObj, noteVal = '') {
  const w = typeof wordObj === 'string' ? { w: wordObj } : (wordObj || {});
  const rawWord = String(w.w || w.hanzi || w.hanzi_key || '').trim();
  if (!rawWord) return null;
  const simpKey = toSimplified(rawWord) || rawWord;
  const tradWord = String(w.tr || w.traditional || '').trim() || toTraditional(simpKey);
  const firstEx = w.pos_defs?.[0]?.items?.[0]?.examples?.[0];
  return {
    hanzi_key: simpKey,
    hanzi: simpKey,
    traditional: tradWord && tradWord !== simpKey ? tradWord : '',
    pinyin: w.py || w.pinyin || (Array.isArray(w.pys) ? w.pys[0] : '') || '',
    sino_vi: w.hv || w.sino_vi || '',
    meaning_vi: cleanDictGlossNatural(w.vi || w.meaning_vi || w.pos_defs?.[0]?.items?.[0]?.vi || ''),
    example_cn: w.example_cn || firstEx?.cn || '',
    example_vi: w.example_vi || firstEx?.vi || '',
    hsk: w.hsk || '',
    note: String(noteVal ?? '').trim(),
  };
}

function openSaveWordNoteModal(wordObj) {
  const w = typeof wordObj === 'string' ? { w: wordObj } : (wordObj || {});
  const rawWord = String(w.w || w.hanzi || w.hanzi_key || '').trim();
  if (!rawWord) return;

  const existing = findSavedVocabEntry(rawWord);
  const isSaved = Boolean(existing);
  const resolvedTrad = String(w.tr || w.traditional || existing?.traditional || '').trim() || toTraditional(rawWord);
  const py = w.py || w.pinyin || (Array.isArray(w.pys) ? w.pys[0] : '') || existing?.pinyin || '';
  const vi = cleanDictGlossNatural(w.vi || w.meaning_vi || w.pos_defs?.[0]?.items?.[0]?.vi || existing?.meaning_vi || '');

  state.saveNoteModalWord = {
    ...w,
    w: rawWord,
    tr: resolvedTrad,
    py,
    vi,
    isSaved,
  };

  if ($('saveWordNoteTitle')) {
    $('saveWordNoteTitle').textContent = isSaved
      ? '📝 Sửa ghi chú & Quản lý từ đã lưu'
      : '🔖 Lưu vào Sổ tay & Ghi chú';
  }
  if ($('saveWordNoteHanzi')) setCnElement($('saveWordNoteHanzi'), rawWord, resolvedTrad);
  if ($('saveWordNotePinyin')) $('saveWordNotePinyin').textContent = py;
  if ($('saveWordNoteMeaning')) {
    $('saveWordNoteMeaning').classList.add('vp-vi');
    $('saveWordNoteMeaning').textContent = vi || '(Từ vựng tiếng Trung)';
  }
  if ($('saveWordNoteSheetBadge')) {
    const savedEmail = getSavedUserEmail();
    $('saveWordNoteSheetBadge').textContent = savedEmail ? `☁️ Đồng bộ tự động` : '☁️ Đồng bộ tự động';
  }

  // Populate notebook selector (`Sổ tay của tôi` + all custom notebooks)
  const nbSelect = $('saveWordNoteNotebookSelect');
  if (nbSelect) {
    nbSelect.textContent = '';
    const defaultOpt = document.createElement('option');
    defaultOpt.value = DEFAULT_NOTEBOOK;
    defaultOpt.textContent = `⭐ ${DEFAULT_NOTEBOOK_LABEL}`;
    nbSelect.appendChild(defaultOpt);

    const customNotebooks = loadCustomNotebooks();
    customNotebooks.forEach((nb) => {
      const opt = document.createElement('option');
      opt.value = nb.id;
      opt.textContent = `📒 ${nb.name}`;
      nbSelect.appendChild(opt);
    });

    const activeNb = state.notebookStudioCtrl?.getActiveNotebookId?.() || 'my_notebook';
    if (activeNb.startsWith('custom:')) {
      const cid = activeNb.slice('custom:'.length);
      if (customNotebooks.some((nb) => nb.id === cid)) {
        nbSelect.value = cid;
      }
    } else if (existing?.notebooks?.length > 0 && existing.notebooks[0] && existing.notebooks[0] !== DEFAULT_NOTEBOOK) {
      if (customNotebooks.some((nb) => nb.id === existing.notebooks[0])) {
        nbSelect.value = existing.notebooks[0];
      }
    } else {
      nbSelect.value = DEFAULT_NOTEBOOK;
    }
  }

  if ($('saveWordNoteInput')) {
    $('saveWordNoteInput').value = existing?.note ?? w.note ?? '';
  }

  $('btnSaveWordConfirm')?.classList.toggle('hidden', isSaved);
  $('btnUpdateWordNote')?.classList.toggle('hidden', !isSaved);
  $('btnUnsaveWordConfirm')?.classList.toggle('hidden', !isSaved);

  openModal('saveWordNoteModal');
  setTimeout(() => $('saveWordNoteInput')?.focus(), 40);
}

async function bookmarkWordToAlibaba(wordObj, noteVal = '', opts = {}) {
  const entry = buildSaveWordPayload(wordObj, noteVal);
  if (!entry) return null;
  const targetNb = String(opts.notebookId || DEFAULT_NOTEBOOK).trim() || DEFAULT_NOTEBOOK;
  const existing = findSavedVocabEntry(entry.hanzi);
  const existingNbs = Array.isArray(existing?.notebooks) && existing.notebooks.length > 0
    ? existing.notebooks
    : (existing?.notebook ? [existing.notebook] : []);
  const mergedNotebooks = Array.from(new Set([...existingNbs, targetNb, DEFAULT_NOTEBOOK].filter(Boolean)));
  entry.notebook = DEFAULT_NOTEBOOK;
  entry.notebooks = targetNb === DEFAULT_NOTEBOOK
    ? Array.from(new Set([...existingNbs, DEFAULT_NOTEBOOK].filter(Boolean)))
    : mergedNotebooks;

  let localCommitted = false;
  const res = await upsertWordsEverywhere(
    [entry],
    {
      ...state.settings,
      notebook: DEFAULT_NOTEBOOK,
      allowEmptyNoteUpdate: true,
      onLocalDone: (merged, identity) => {
        localCommitted = true;
        state.vocab = merged;
        refreshHeaderAndStats();
        refreshNotebookStudioSafe();
        if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
        if (typeof opts.onLocalDone === 'function') opts.onLocalDone(merged, identity);
        showToast(`🔖 Đã lưu "${entry.hanzi}" vào Sổ tay của bạn!`);
      },
    },
    'dict_bookmark',
  );
  if (res.local.ok) {
    if (!localCommitted) {
      state.vocab = res.local.merged;
      refreshHeaderAndStats();
      refreshNotebookStudioSafe();
      if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
    }
    if (res.cloud?.ok) {
      showToast(`☁️ Đã lưu "${entry.hanzi}" & đồng bộ đám mây thành công!`);
    }
  }
  return res;
}

function handleSaveWordModalConfirm() {
  if (!state.saveNoteModalWord) return;
  const targetWord = state.saveNoteModalWord;
  const noteVal = ($('saveWordNoteInput')?.value || '').trim();
  const selectedNb = $('saveWordNoteNotebookSelect')?.value || DEFAULT_NOTEBOOK;
  const btn = $('btnSaveWordConfirm');
  if (btn) btn.disabled = true;
  let closed = false;
  const closeNow = () => {
    if (closed) return;
    closed = true;
    closeModal('saveWordNoteModal');
    if (btn) btn.disabled = false;
  };
  bookmarkWordToAlibaba(targetWord, noteVal, { notebookId: selectedNb, onLocalDone: closeNow })
    .catch(() => {})
    .finally(closeNow);
}

function handleUpdateWordNoteConfirm() {
  if (!state.saveNoteModalWord) return;
  const targetWord = state.saveNoteModalWord;
  const noteVal = ($('saveWordNoteInput')?.value || '').trim();
  const selectedNb = $('saveWordNoteNotebookSelect')?.value || DEFAULT_NOTEBOOK;
  const rawWord = targetWord.w;
  const btn = $('btnUpdateWordNote');
  if (btn) btn.disabled = true;
  let closed = false;
  const closeNow = () => {
    if (closed) return;
    closed = true;
    closeModal('saveWordNoteModal');
    if (btn) btn.disabled = false;
  };
  const existing = findSavedVocabEntry(rawWord);
  const needsNotebookTag = Boolean(
    selectedNb &&
    selectedNb !== DEFAULT_NOTEBOOK &&
    !(Array.isArray(existing?.notebooks) && existing.notebooks.includes(selectedNb))
  );
  if (needsNotebookTag) {
    bookmarkWordToAlibaba(targetWord, noteVal, { notebookId: selectedNb, onLocalDone: closeNow })
      .catch(() => {})
      .finally(closeNow);
    return;
  }
  updateWordNoteEverywhere(rawWord, noteVal, {
    ...state.settings,
    onLocalDone: () => {
      state.vocab = loadLocalVocab();
      refreshHeaderAndStats();
      refreshNotebookStudioSafe();
      if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
      showToast(`💾 Đã cập nhật ghi chú cho "${rawWord}"!`);
      closeNow();
    },
  }).then((res) => {
    if (!res?.ok) {
      return bookmarkWordToAlibaba(targetWord, noteVal, { notebookId: selectedNb, onLocalDone: closeNow });
    }
    return res;
  }).catch(() => {}).finally(closeNow);
}

function handleUnsaveWordConfirm() {
  if (!state.saveNoteModalWord) return;
  const rawWord = state.saveNoteModalWord.w;
  const btn = $('btnUnsaveWordConfirm');
  if (btn) btn.disabled = true;
  let closed = false;
  const closeNow = () => {
    if (closed) return;
    closed = true;
    closeModal('saveWordNoteModal');
    if (btn) btn.disabled = false;
  };
  removeWordEverywhere(rawWord, {
    ...state.settings,
    onLocalDone: (_remaining, removed) => {
      state.vocab = loadLocalVocab();
      refreshHeaderAndStats();
      refreshNotebookStudioSafe();
      if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
      showToast(
        removed
          ? `🗑️ Đã hủy lưu "${rawWord}" khỏi Sổ tay!`
          : `Từ "${rawWord}" không còn trong Sổ tay.`,
      );
      closeNow();
    },
  }).catch(() => {}).finally(closeNow);
}

function renderTrafficSnapshot(snap) {
  if (!snap) return;
  const textEl = $('liveTrafficText');
  if (textEl) {
    const rawOnline = snap.online_now;
    const online =
      rawOnline !== null && rawOnline !== '' && Number.isFinite(Number(rawOnline))
        ? Math.max(0, Math.floor(Number(rawOnline)))
        : 1;
    const visits = Math.max(0, Number(snap.hourly_visits) || 0);
    const cap = Math.max(1, Number(snap.hourly_cap) || HOURLY_VISIT_CAP);
    const slotLabel = snap.hour_label ? ` (${snap.hour_label})` : '';
    const nextText = `${online} đang học · ${visits}/${cap} lượt${slotLabel}`;
    if (textEl.textContent !== nextText) {
      textEl.textContent = nextText;
    }
  }
  const badge = $('liveTrafficBadge');
  if (badge) {
    const ratio = (Number(snap.hourly_visits) || 0) / Math.max(1, Number(snap.hourly_cap) || HOURLY_VISIT_CAP);
    badge.classList.toggle('is-warn', ratio >= 0.85 && !snap.blocked);
    badge.classList.toggle('is-blocked', Boolean(snap.blocked));
  }
  const overlay = $('trafficCapOverlay');
  if (overlay) {
    overlay.classList.toggle('hidden', !snap.blocked);
    const capMetaEl = $('trafficCapMeta');
    if (snap.blocked && capMetaEl) {
      const nextMeta =
        `Khung giờ ${snap.hour_label || ''}: ${snap.hourly_visits}/${snap.hourly_cap} lượt · ` +
        `Vui lòng quay lại sau khoảng ${snap.retry_minutes || 1} phút (người đang học F5 không bị gián đoạn).`;
      if (capMetaEl.textContent !== nextMeta) {
        capMetaEl.textContent = nextMeta;
      }
    }
  }
}

function computeCloudVocabSnapshotKey(words) {
  const arr = Array.isArray(words) ? words : [];
  const customKey = loadCustomNotebooks()
    .map((nb) => `${nb?.id || ''}:${nb?.name || ''}`)
    .join('|');
  const wordsKey = arr
    .map((w) => {
      const k = String(w?.hanzi_key || w?.hanzi || w?.w || '').trim();
      const nbs = Array.isArray(w?.notebooks) ? w.notebooks.join(',') : (w?.notebook || '');
      return `${k}~${w?.status || ''}~${w?.meaning_vi || ''}~${w?.note || ''}~${nbs}~${w?.updated_at || w?.saved_at || ''}`;
    })
    .join(';');
  return `${customKey}::${wordsKey}`;
}

function computePersonalNotebookSignature(words) {
  const arr = Array.isArray(words) ? words : [];
  return arr
    .map((w) => String(w?.hanzi_key || w?.hanzi || w?.w || '').trim())
    .filter(Boolean)
    .sort()
    .join('|');
}

function isPersonalOrCustomNotebookId(notebookId) {
  const raw = String(notebookId || '').trim();
  if (!raw || raw === 'my_notebook' || raw === DEFAULT_NOTEBOOK) return true;
  if (raw.startsWith('custom:') || raw.startsWith('nb_')) return true;
  return false;
}

function renderTemporaryLevelStudyNotice(notebookTitle, wordCount) {
  const notice = $('studyNotice');
  if (!notice) return;
  notice.textContent = '';
  notice.classList.remove('hidden');

  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.alignItems = 'center';
  wrap.style.justifyContent = 'space-between';
  wrap.style.flexWrap = 'wrap';
  wrap.style.gap = '8px';

  const msg = document.createElement('span');
  msg.textContent = `📚 Đang luyện tạm từ sổ cấp độ "${notebookTitle}" (${wordCount} từ — không ghi đè Sổ tay cá nhân).`;

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'btn btn-coral-sm';
  backBtn.textContent = '↩ Quay lại luyện Sổ tay của tôi';
  backBtn.addEventListener('click', () => {
    ensurePersonalNotebookExercises({ forcePersonal: true });
    showToast('↩ Đã quay lại luyện đúng các từ trong Sổ tay của tôi!');
  });

  wrap.appendChild(msg);
  wrap.appendChild(backBtn);
  notice.appendChild(wrap);
}

async function ensurePersonalNotebookExercises({ forcePersonal = false } = {}) {
  const personalWords = activeNotebookWords();
  const currentSig = computePersonalNotebookSignature(personalWords);

  if (personalWords.length === 0) {
    state.exercises = null;
    $('exerciseWorkspace')?.classList.add('hidden');
    $('emptyStudyBanner')?.classList.remove('hidden');
    $('studyNotice')?.classList.add('hidden');
    return;
  }

  const ex = state.exercises;
  const srcId = String(ex?.source_notebook_id || '').trim();
  const isLevelHijack = Boolean(ex && srcId && !isPersonalOrCustomNotebookId(srcId));
  const isMissingOrStale = !ex || isLevelHijack || !ex.word_signature || ex.word_signature !== currentSig || forcePersonal;

  if (!isMissingOrStale) {
    $('emptyStudyBanner')?.classList.add('hidden');
    $('exerciseWorkspace')?.classList.remove('hidden');
    return;
  }

  const nb = state.settings.notebook || DEFAULT_NOTEBOOK;
  state.bundle = buildGeminiContextBundle(personalWords, {
    notebook: nb,
    count: state.settings.batchSize || 12,
    userPrompt: $('studyPromptInput')?.value || '',
  });

  try {
    const res = await generateStudyExercises(state.bundle, { geminiApiKey: '' });
    if (res?.exercises) {
      state.exercises = {
        ...res.exercises,
        source_notebook_id: 'my_notebook',
        word_signature: currentSig,
      };
      saveLastExercises(state.exercises);
    }
  } catch {
    // non-fatal fallback
  }

  if (state.exercises) {
    $('emptyStudyBanner')?.classList.add('hidden');
    $('exerciseWorkspace')?.classList.remove('hidden');
    $('studyNotice')?.classList.add('hidden');
    renderQuiz();
    renderFlashcard();
    renderWritingSetup();
    renderSpeakingSetup();
  }
}

async function handleNotebookStudioAction(actionId, wordsList, notebookTitle = 'Sổ tay', notebookId = 'my_notebook') {
  const list = Array.isArray(wordsList) ? wordsList : [];
  if (list.length === 0) {
    showToast('Sổ tay hiện chưa có từ nào để luyện tập.');
    return;
  }
  const normalizedNbId = String(notebookId || 'my_notebook').trim() || 'my_notebook';
  const isPersonalOrCustom = isPersonalOrCustomNotebookId(normalizedNbId);

  const slice = list.slice(0, 15).map((item) => ({
    hanzi: item.w || item.hanzi || '',
    hanzi_key: item.hanzi_key || item.w || item.hanzi || '',
    traditional: item.tr || item.traditional || '',
    pinyin: item.py || item.pinyin || '',
    sino_vi: item.hv || item.sino_vi || '',
    meaning_vi: item.vi || item.meaning_vi || '',
    note: item.note || '',
    mastery_score: Number(item.mastery_score ?? 20),
    status: 'active',
  })).filter((x) => x.hanzi);

  if (slice.length === 0) {
    showToast('Không có từ hợp lệ để luyện tập.');
    return;
  }

  const skillMap = {
    review: 'vocab',
    write: 'writing',
    pronounce: 'speaking',
    flashcard: 'memory',
  };
  const labelMap = {
    review: 'Ôn tập',
    write: 'Tập viết',
    pronounce: 'Phát âm',
    flashcard: 'Flashcard',
  };
  const targetSkill = skillMap[actionId] || 'vocab';
  const actionLabel = labelMap[actionId] || 'Luyện tập';
  const wordSignature = computePersonalNotebookSignature(
    normalizedNbId === 'my_notebook' ? activeNotebookWords() : slice,
  );

  const customBundle = buildGeminiContextBundle(slice, {
    notebook: notebookTitle,
    count: Math.min(12, slice.length),
    userPrompt: `Luyện ${actionLabel} theo ${notebookTitle}`,
  });
  state.bundle = customBundle;

  try {
    const res = await generateStudyExercises(customBundle, {
      ...state.settings,
      geminiApiKey: '',
    });
    if (res?.exercises) {
      state.exercises = {
        ...res.exercises,
        title: `${actionLabel} · ${notebookTitle}`,
        focus_summary: `Đang luyện ${slice.length} từ trích từ ${notebookTitle}.`,
        source_notebook_id: normalizedNbId,
        word_signature: wordSignature,
      };
    }
  } catch {
    state.exercises = {
      title: `${actionLabel} · ${notebookTitle}`,
      focus_summary: `Đang luyện ${slice.length} từ trích từ ${notebookTitle}.`,
      source_notebook_id: normalizedNbId,
      word_signature: wordSignature,
      vocab_quizzes: [],
      memory_prompts: slice.map((w) => ({
        target_hanzi: w.hanzi,
        pinyin: w.pinyin,
        meaning_vi: w.meaning_vi,
        mnemonic_vi: w.note || `Từ vựng thuộc ${notebookTitle}.`,
      })),
      writing_tasks: slice.slice(0, 10).map((w) => ({
        target_hanzi: w.hanzi,
        pinyin: w.pinyin,
        meaning_vi: w.meaning_vi,
        prompt_vi: `Tập viết từ "${w.meaning_vi || w.hanzi}" (${w.pinyin || ''})`,
      })),
      speaking_roleplay: null,
    };
  }

  // NEVER persist level-notebook (HSK/TOCFL) exercises into personal `saveLastExercises()`!
  if (isPersonalOrCustom && state.exercises) {
    saveLastExercises(state.exercises);
  }

  switchTab('study', { skipPersonalReset: true });
  switchStudySubpane('skills4', { skipPersonalReset: true });
  $('emptyStudyBanner')?.classList.add('hidden');
  $('exerciseWorkspace')?.classList.remove('hidden');

  if (!isPersonalOrCustom) {
    renderTemporaryLevelStudyNotice(notebookTitle, slice.length);
  } else {
    $('studyNotice')?.classList.add('hidden');
  }

  renderQuiz();
  renderFlashcard();
  renderWritingSetup();
  renderSpeakingSetup();
  if (targetSkill === 'speaking' && slice[0]) {
    state.studyPronounceStudio?.setTargetWord?.(slice[0]);
  }
  switchSkill(targetSkill);
  showToast(`🎯 Đang mở ${actionLabel} · ${notebookTitle} (${slice.length} từ)!`);
}

function renderWordDetail(w) {
  // 0. Build complete 0ms v3.0.0 Procedural Practice Pack (10 ex + 10 MC + 10 trans + 4 order + 5 variants + related)
  const prefs = getDisplayPrefs();
  const pack = buildWordPracticePackV3(w, { seed: 0, scriptMode: prefs.scriptMode });
  state.currentWordPack = pack;
  state.currentVisualMode = 'web';

  // 1. Polyphones pills
  const polyWrap = $('detailPolyphones');
  polyWrap.innerHTML = '';
  const pys = Array.isArray(w.pys) && w.pys.length > 0 ? w.pys : (w.py ? [w.py] : []);
  if (pys.length > 0) {
    pys.forEach((py, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `poly-pill${idx === state.currentPolyIdx ? ' active' : ''}`;
      btn.innerHTML = `<span class="vp-pinyin">${escapeHtml(py)}</span>`;
      btn.addEventListener('click', () => {
        state.currentPolyIdx = idx;
        polyWrap.querySelectorAll('.poly-pill').forEach((b, bi) => b.classList.toggle('active', bi === idx));
        renderPhoneticLine(w, py);
        speakChinese(w.w, 0.88);
      });
      polyWrap.appendChild(btn);
    });
  }

  // 2. Headword Block (script-aware with in-place data-cn-simp / data-cn-trad)
  const resolvedTrad = String(w.tr || '').trim() || toTraditional(w.w);
  setCnElement($('detailWord'), w.w, resolvedTrad);
  const tradEl = $('detailTradBadge');
  if (resolvedTrad && resolvedTrad !== w.w) {
    tradEl.textContent = `Phồn thể: ${resolvedTrad}`;
    tradEl.classList.remove('hidden');
  } else {
    tradEl.classList.add('hidden');
  }
  renderPhoneticLine(w, pys[state.currentPolyIdx] || w.py || pack.py || '');
  updateBookmarkButtonUI(w.w);

  // 3. Radicals & Levels Line (Bộ: NHỤC 肉, TỬ 子 | Cấp độ: HSK 4 / TOCFL 1)
  const radLine = $('detailRadicalsLine');
  radLine.innerHTML = '<span class="meta-label">Bộ:</span>';
  const charRads = [];
  const seenRad = new Set();
  (w.char_breakdown || []).forEach((c) => {
    if (c.rad && !seenRad.has(c.rad)) {
      seenRad.add(c.rad);
      charRads.push({ r: c.rad, hv: c.rad_hv || '' });
    }
  });
  if (charRads.length === 0 && w.rad) {
    charRads.push({ r: w.rad, hv: '' });
  }
  if (charRads.length > 0) {
    charRads.forEach((item) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'rad-inline-chip';
      chip.textContent = `${item.hv ? `${item.hv} ` : ''}${item.r}`;
      chip.title = `Xem các chữ chứa bộ ${item.r}`;
      chip.addEventListener('click', () => {
        openModal('radicalsModal');
        renderRadicalsGrid();
        selectRadicalInModal(item.r, item.hv);
      });
      radLine.appendChild(chip);
    });
  } else {
    radLine.innerHTML += '<span>Đang cập nhật</span>';
  }

  const lvlLine = $('detailLevelsLine');
  lvlLine.innerHTML = '';
  const levelTokens = [];
  const pushLevels = (rawVal, kind) => {
    if (!rawVal) return;
    String(rawVal)
      .split(/[,/|]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((tok) => {
        const canonical = normalizeNotebookId(tok);
        const display = canonical && canonical !== 'my_notebook' ? canonical : tok;
        levelTokens.push({ display, targetId: display, kind });
      });
  };
  pushLevels(w.hsk, 'hsk');
  pushLevels(w.tocfl, 'tocfl');

  if (levelTokens.length > 0) {
    const labelSpan = document.createElement('span');
    labelSpan.className = 'meta-label';
    labelSpan.textContent = 'Cấp độ:';
    lvlLine.appendChild(labelSpan);

    levelTokens.forEach((lv) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `level-chip-btn ${lv.kind === 'tocfl' ? 'badge-tocfl' : 'badge-hsk'}`;
      btn.dataset.levelNotebook = lv.targetId;
      btn.title = `Mở sổ từ vựng ${lv.display}`;
      btn.textContent = lv.display;
      btn.addEventListener('click', () => {
        switchTab('notebook');
        state.notebookStudioCtrl?.openNotebook(lv.targetId);
        showToast(`📚 Đã mở sổ từ vựng ${lv.display}!`);
      });
      lvlLine.appendChild(btn);
    });
    lvlLine.classList.remove('hidden');
  } else {
    lvlLine.classList.add('hidden');
  }

  // 4. Collapsible POS Definition Blocks (guaranteed >= 4 open examples via pack.examples)
  renderPosDefinitions(w, pack);

  // 4A. Lịch sử Chữ viết 6 Triều đại · Diễn biến Ý nghĩa & Điển tích (HanCidian v8.3.0)
  const historyEl = $('detailHistoryCard');
  if (historyEl) {
    renderWordHistorySection(historyEl, w, {
      baseUrl: './data/dict_v8',
      workerUrl: resolveEffectiveWorkerUrl(),
      activeCharIdx: state.detailHanziCharIdx || 0,
      onRequestAiCulture: (wordObj) => {
        const targetW = wordObj?.w || w.w;
        switchTab('homework');
        switchHomeworkSubpane('dynamic');
        if ($('hwTopicSelect')) $('hwTopicSelect').value = 'custom';
        $('hwCustomTopicWrap')?.classList.remove('hidden');
        if ($('hwCustomTopic')) $('hwCustomTopic').value = `Văn hóa & đời sống Trung Quốc xoay quanh từ "${targetW}"`;
        handleGenerateHomework();
      },
    }).catch(() => {});
  }

  // 4B. Inline Cách dùng & Ngữ pháp cốt lõi Card on Tab 1 Từ vựng
  renderDetailInlineGrammar(w, pack);

  // 5. Lượng từ (Measure Words interactive selector)
  renderMeasureWordsSection(w);

  // 6. Từ cận nghĩa (Synonyms)
  renderSynonymsSection(w);

  // 7. Từ ghép (Compounds horizontal cards)
  renderCompoundsSection(w);

  // 8. Phân biệt X ⇄ Y
  renderDiffSection(w);

  // 8B. Hình ảnh Minh họa / Chiết tự SVG Card
  renderDetailVisualCard(w, pack);

  // 9. AI Enrichment / Cultural Note Box
  renderDetailAiBox(w);

  // 10. Popularity & Lookup Count
  const popEl = $('detailPopularity');
  const lookups = w.lookup_count || getLookupCount(w.w) || 1;
  popEl.innerHTML = `
    ${w.rank ? `<span>🔥 Độ phổ biến: <span class="pop-rank">#${escapeHtml(w.rank)}</span></span>` : ''}
    <span>🔍 Tra cứu <strong>${formatNumberVi(lookups)}</strong> lần</span>
  `;

  // 11. Personal Notes
  renderDetailNotes(w.w);

  // 11B. Inline Practice Banner + Instant Warm-up Question
  renderDetailInlinePracticeBanner(w, pack);

  // 12. Bottom Related Compound Words List (like 裁缝 in Screenshot 2)
  renderRelatedWordsList(w);

  // 13. Other 5 Sub-tabs (Hán tự, Ngữ pháp, Mẫu câu, Kết hợp, Bài tập)
  renderDetailHanziTab(w);
  renderDetailGrammarTab(w, pack);
  renderDetailExamplesTab(w, pack);
  renderDetailCombosTab(w, pack);
  renderDetailPracticeTab(w, pack);
}

function renderPhoneticLine(w, activePy) {
  const el = $('detailPhonetic');
  if (!el) return;
  const parts = [];
  if (activePy) parts.push(`<span class="vp-pinyin">[${escapeHtml(activePy)}]</span>`);
  if (w.hv) parts.push(`<span class="vp-sinovi">[${escapeHtml(w.hv.toUpperCase())}]</span>`);
  el.innerHTML = parts.join(' ');
}

function resolveIdiomToneBadge(tone) {
  if (tone === 'praise') return { cls: 'tone-praise', label: '褒义 · Khen ngợi' };
  if (tone === 'criticism') return { cls: 'tone-criticism', label: '贬义 · Phê phán' };
  return { cls: 'tone-neutral', label: '中性 · Trung tính' };
}

function renderV8LexiconBanners(wrap, w) {
  const idiomMeta = w.idiom_meta || (w.is_idiom ? w : null);
  if (idiomMeta && (w.is_idiom || w.idiom_meta)) {
    const banner = document.createElement('div');
    banner.className = 'v8-idiom-banner';
    const toneInfo = resolveIdiomToneBadge(idiomMeta.tone);
    const headRow = document.createElement('div');
    headRow.className = 'sense-header-row';
    headRow.style.marginBottom = '2px';
    const left = document.createElement('div');
    left.className = 'sense-header-left';
    const badgeMain = document.createElement('span');
    badgeMain.className = 'hc-ex-badge hc-ex-badge-gold';
    badgeMain.textContent = '🏮 Thành ngữ (成语)';
    const toneEl = document.createElement('span');
    toneEl.className = `v8-tone-badge ${toneInfo.cls}`;
    toneEl.textContent = toneInfo.label;
    left.appendChild(badgeMain);
    left.appendChild(toneEl);
    headRow.appendChild(left);
    banner.appendChild(headRow);

    if (idiomMeta.literal_vi) {
      const lit = document.createElement('div');
      lit.className = 'v8-lex-meaning-line vp-vi';
      lit.innerHTML = `<span class="v8-meaning-label">Nghĩa đen: </span>${escapeHtml(idiomMeta.literal_vi)}`;
      banner.appendChild(lit);
    }
    if (idiomMeta.fig_vi) {
      const fig = document.createElement('div');
      fig.className = 'v8-lex-meaning-line vp-vi';
      fig.innerHTML = `<span class="v8-meaning-label">Nghĩa bóng: </span>${escapeHtml(idiomMeta.fig_vi)}`;
      banner.appendChild(fig);
    }
    if (idiomMeta.origin_hint) {
      const ori = document.createElement('div');
      ori.className = 'v8-lex-hint vp-vi';
      ori.textContent = `📜 Xuất xứ / Điển tích: ${idiomMeta.origin_hint}`;
      banner.appendChild(ori);
    }
    wrap.appendChild(banner);
  }

  const colMeta = w.colloquial_meta || (w.is_colloquial ? w : null);
  if (colMeta && (w.is_colloquial || w.colloquial_meta)) {
    const banner = document.createElement('div');
    banner.className = 'v8-colloquial-banner';
    const headRow = document.createElement('div');
    headRow.className = 'sense-header-row';
    headRow.style.marginBottom = '2px';
    const left = document.createElement('div');
    left.className = 'sense-header-left';
    const yrBadge = document.createElement('span');
    yrBadge.className = 'v8-year-badge is-2027';
    yrBadge.textContent = `🆕 ${colMeta.year_tag || '2027'}`;
    left.appendChild(yrBadge);
    if (colMeta.register) {
      const regBadge = document.createElement('span');
      regBadge.className = 'v8-register-badge';
      regBadge.textContent = `💬 ${colMeta.register}`;
      left.appendChild(regBadge);
    }
    headRow.appendChild(left);
    banner.appendChild(headRow);

    if (colMeta.formal_equiv) {
      const formalEl = document.createElement('div');
      formalEl.className = 'v8-lex-formal';
      formalEl.innerHTML = `<span>Văn viết tương đương: </span><span class="v8-formal-val">${renderCnHtml(colMeta.formal_equiv)}</span>`;
      banner.appendChild(formalEl);
    }
    if (colMeta.usage_tip_vi) {
      const tipEl = document.createElement('div');
      tipEl.className = 'v8-lex-hint vp-vi';
      tipEl.textContent = `💡 Mẹo dùng khẩu ngữ: ${colMeta.usage_tip_vi}`;
      banner.appendChild(tipEl);
    }
    wrap.appendChild(banner);
  }
}

function getEnsuredPosDefsV8(w, pack = null) {
  const packDefs = Array.isArray(pack?.pos_defs) && pack.pos_defs.length > 0 ? pack.pos_defs : null;
  if (
    packDefs &&
    packDefs.every((g) => Array.isArray(g.items) && g.items.length > 0 && g.items.every((it) => Array.isArray(it.examples) && it.examples.length >= 10))
  ) {
    return packDefs;
  }

  const basePosDefs = Array.isArray(packDefs || w.pos_defs) && (packDefs || w.pos_defs).length > 0
    ? (packDefs || w.pos_defs).map((g) => ({
        ...g,
        items: Array.isArray(g.items)
          ? g.items.map((it) => ({ ...it, examples: Array.isArray(it.examples) ? it.examples.slice() : [] }))
          : [],
      }))
    : (w.vi
        ? [{ pos: w.pos || 'Nghĩa tiếng Việt', items: [{ vi: w.vi, cn_gloss: '', examples: [] }] }]
        : [{ pos: 'Nghĩa cốt lõi', items: [{ vi: pack?.vi || w.w || 'Bấm nút ✨ AI ở trên để Gemini phân tích chuyên sâu thêm cho từ này.', cn_gloss: '', examples: [] }] }]);

  const enriched = ensureTenExamplesPerSense(w, basePosDefs);
  if (pack && typeof pack === 'object') {
    pack.pos_defs = enriched;
  }
  return enriched;
}

function renderPosDefinitions(w, pack = null) {
  const wrap = $('detailPosDefs');
  if (!wrap) return;
  wrap.innerHTML = '';

  // Render v8 Idiom / Colloquial 2027 banners at top of definitions when applicable
  renderV8LexiconBanners(wrap, w);

  // Guarantee EVERY SINGLE meaning across EVERY POS group has >= 10 distinct bilingual examples!
  const enrichedPosDefs = getEnsuredPosDefsV8(w, pack);
  const primaryPyNorm = String(w.py || (Array.isArray(w.pys) ? w.pys[0] : '') || '').trim().toLowerCase();

  enrichedPosDefs.forEach((group) => {
    const items = Array.isArray(group.items) ? group.items : [];
    const block = document.createElement('section');
    block.className = 'pos-block';

    const head = document.createElement('div');
    head.className = 'sec-toggle-head';
    head.innerHTML = `
      <span class="sec-caret">▾</span>
      <h3>${escapeHtml(group.pos || 'Từ vựng')}</h3>
      <span class="sec-count">${items.length}</span>
    `;

    const body = document.createElement('div');
    body.className = 'pos-body';

    head.addEventListener('click', () => {
      const collapsed = body.classList.toggle('hidden');
      head.querySelector('.sec-caret').textContent = collapsed ? '▸' : '▾';
    });

    items.forEach((item, idx) => {
      const itemEl = document.createElement('div');
      itemEl.className = 'meaning-item';

      const exList = Array.isArray(item.examples) ? item.examples : [];

      // Sense header row: number + Vietnamese gloss + optional polyphone [py] + optional domain pill + count badge
      const headerRow = document.createElement('div');
      headerRow.className = 'sense-header-row';

      const headerLeft = document.createElement('div');
      headerLeft.className = 'sense-header-left';

      const viTitle = document.createElement('span');
      viTitle.className = 'meaning-vi vp-vi';
      viTitle.textContent = `${idx + 1}. ${item.vi || ''}`;
      headerLeft.appendChild(viTitle);

      const sensePy = String(item.py || '').trim();
      if (sensePy && sensePy.toLowerCase() !== primaryPyNorm) {
        const pyTag = document.createElement('span');
        pyTag.className = 'hc-ex-badge vp-pinyin';
        pyTag.textContent = `[${sensePy}]`;
        headerLeft.appendChild(pyTag);
      }

      if (item.dom) {
        const domPill = document.createElement('span');
        domPill.className = 'sense-domain-pill';
        domPill.textContent = item.dom;
        headerLeft.appendChild(domPill);
      }

      const countBadge = document.createElement('span');
      countBadge.className = 'sense-count-badge';
      countBadge.textContent = `${exList.length} ví dụ`;

      headerRow.appendChild(headerLeft);
      headerRow.appendChild(countBadge);
      itemEl.appendChild(headerRow);

      if (item.cn_gloss) {
        const gloss = document.createElement('div');
        gloss.className = 'meaning-cn-gloss';
        setCnElement(gloss, item.cn_gloss, '', { highlight: w.w });
        itemEl.appendChild(gloss);
      }

      if (exList.length > 0) {
        const exWrap = document.createElement('div');
        exWrap.className = 'ex-list hc-inline-examples-wrap';

        const makeExRow = (ex) => {
          const row = document.createElement('div');
          row.className = 'ex-row hc-inline-ex-row';
          const cnLine = document.createElement('div');
          cnLine.className = 'ex-cn-line';
          const spk = document.createElement('button');
          spk.type = 'button';
          spk.className = 'ex-spk-btn';
          spk.textContent = '🔊';
          spk.title = 'Nghe câu ví dụ';
          spk.addEventListener('click', () => speakChinese(ex.cn, 0.9));
          cnLine.appendChild(spk);

          if (ex.context_vi) {
            const ctxTag = document.createElement('span');
            ctxTag.className = 'ex-ctx-tag';
            ctxTag.textContent = ex.context_vi;
            cnLine.appendChild(ctxTag);
          }

          const span = document.createElement('span');
          setCnElement(span, ex.cn, ex.tr || '', { highlight: w.w });
          cnLine.appendChild(span);
          row.appendChild(cnLine);

          if (ex.py) {
            const py = document.createElement('div');
            py.className = 'ex-py vp-pinyin';
            py.textContent = ex.py;
            row.appendChild(py);
          }
          if (ex.vi) {
            const vi = document.createElement('div');
            vi.className = 'ex-vi vp-vi';
            vi.textContent = ex.vi;
            row.appendChild(vi);
          }
          return row;
        };

        const initialOpenCount = Math.min(3, exList.length);
        exList.slice(0, initialOpenCount).forEach((ex) => exWrap.appendChild(makeExRow(ex)));

        if (exList.length > initialOpenCount) {
          const extraCount = exList.length - initialOpenCount;
          const extraWrap = document.createElement('div');
          extraWrap.className = 'ex-extra hidden';
          extraWrap.style.display = 'flex';
          extraWrap.style.flexDirection = 'column';
          extraWrap.style.gap = '8px';
          exList.slice(initialOpenCount).forEach((ex) => extraWrap.appendChild(makeExRow(ex)));
          exWrap.appendChild(extraWrap);

          const moreBtn = document.createElement('button');
          moreBtn.type = 'button';
          moreBtn.className = 'sense-expand-btn';
          const expandLabel = `Xem đủ ${exList.length} ví dụ (+${extraCount}) ⌄`;
          moreBtn.textContent = expandLabel;
          moreBtn.addEventListener('click', () => {
            const hidden = extraWrap.classList.toggle('hidden');
            moreBtn.textContent = hidden ? expandLabel : 'Thu gọn ⌃';
          });
          exWrap.appendChild(moreBtn);
        }

        itemEl.appendChild(exWrap);
      }

      body.appendChild(itemEl);
    });

    block.appendChild(head);
    block.appendChild(body);
    wrap.appendChild(block);
  });
}

function appendV8GrammarMetaAndMistakes(containerEl, guide, { maxMistakes = 3, compact = false } = {}) {
  if (!containerEl || !guide || typeof guide !== 'object') return;

  // Meta pills: register, separable verb badge, reduplication, negation rule
  const hasMeta = Boolean(guide.register || guide.is_separable || guide.reduplication || guide.negation_rule);
  if (hasMeta) {
    const metaRow = document.createElement('div');
    metaRow.className = 'grammar-meta-pills';

    if (guide.register) {
      const p = document.createElement('span');
      p.className = 'grammar-meta-pill';
      p.textContent = `🗣️ ${guide.register}`;
      metaRow.appendChild(p);
    }
    if (guide.is_separable) {
      const sep = document.createElement('span');
      sep.className = 'grammar-meta-pill is-separable';
      sep.textContent = '⚡ Động từ ly hợp (离合词)';
      metaRow.appendChild(sep);
    }
    if (guide.reduplication && !/^Không lặp lại/i.test(String(guide.reduplication).trim())) {
      const red = document.createElement('span');
      red.className = 'grammar-meta-pill';
      red.textContent = `🔁 ${compact ? String(guide.reduplication).slice(0, 72) : guide.reduplication}`;
      metaRow.appendChild(red);
    }
    containerEl.appendChild(metaRow);

    if (guide.negation_rule) {
      const negBox = document.createElement('div');
      negBox.className = 'grammar-register-box';
      const strong = document.createElement('strong');
      strong.textContent = '🚫 Quy tắc phủ định: ';
      negBox.appendChild(strong);
      appendAppStructuredText(negBox, guide.negation_rule, { enableScriptSwitch: true });
      containerEl.appendChild(negBox);
    }
    if (!compact && guide.reduplication) {
      const redBox = document.createElement('div');
      redBox.className = 'grammar-register-box';
      const strong = document.createElement('strong');
      strong.textContent = '🔁 Dạng lặp lại: ';
      redBox.appendChild(strong);
      appendAppStructuredText(redBox, guide.reduplication, { enableScriptSwitch: true });
      containerEl.appendChild(redBox);
    }
  }

  // Visual ❌ Sai -> ✅ Đúng mistake cards from guide.common_mistakes
  const structuredMistakes = Array.isArray(guide.common_mistakes)
    ? guide.common_mistakes.filter((m) => m && typeof m === 'object' && (m.wrong || m.right))
    : [];
  if (structuredMistakes.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'grammar-mistake-grid';

    structuredMistakes.slice(0, maxMistakes).forEach((m) => {
      const row = document.createElement('div');
      row.className = 'grammar-mistake-row';

      if (m.wrong) {
        const wrongEl = document.createElement('div');
        wrongEl.className = 'mistake-wrong';
        wrongEl.textContent = `❌ Sai: ${m.wrong}`;
        row.appendChild(wrongEl);
      }
      if (m.right) {
        const rightEl = document.createElement('div');
        rightEl.className = 'mistake-right';
        rightEl.textContent = `✅ Đúng: ${m.right}`;
        row.appendChild(rightEl);
      }
      if (m.why_vi) {
        const whyEl = document.createElement('div');
        whyEl.className = 'muted-sm vp-vi';
        whyEl.style.margin = '2px 0 0 0';
        appendAppStructuredText(whyEl, `💡 ${m.why_vi}`, { enableScriptSwitch: true });
        row.appendChild(whyEl);
      }
      grid.appendChild(row);
    });
    containerEl.appendChild(grid);
  }

  if (guide.vn_pitfall_vi) {
    const pit = document.createElement('div');
    pit.className = 'grammar-vn-pitfall vp-vi';
    const strong = document.createElement('strong');
    strong.textContent = '🇻🇳 Bẫy dễ nhầm cho người Việt: ';
    pit.appendChild(strong);
    appendAppStructuredText(pit, guide.vn_pitfall_vi, { enableScriptSwitch: true });
    containerEl.appendChild(pit);
  }

  if (guide.compare_note_vi) {
    const cmp = document.createElement('div');
    cmp.className = 'grammar-register-box vp-vi';
    const strong = document.createElement('strong');
    strong.textContent = '⚖️ So sánh thực tế: ';
    cmp.appendChild(strong);
    appendAppStructuredText(cmp, guide.compare_note_vi, { enableScriptSwitch: true });
    containerEl.appendChild(cmp);
  }
}

function renderDetailInlineGrammar(w, pack = null) {
  const sec = $('detailInlineGrammar');
  if (!sec) return;

  const effectivePack = pack || buildWordPracticePackV3(w, { seed: 0, scriptMode: getDisplayPrefs().scriptMode });
  const guide = effectivePack?.grammar_guide || {};
  const posList = Array.isArray(guide.pos_list) && guide.pos_list.length > 0
    ? guide.pos_list
    : [(w.pos_defs?.[0]?.pos || 'Từ vựng')];
  const hskLabel = w.hsk || effectivePack?.hsk || '';
  const patterns = (Array.isArray(guide.patterns) ? guide.patterns : []).slice(0, 2);
  const usageNotes = Array.isArray(guide.usage_notes) && guide.usage_notes.length > 0
    ? guide.usage_notes
    : (Array.isArray(effectivePack?.usage_notes) ? effectivePack.usage_notes : []);
  const hasStructuredMistakes = Array.isArray(guide.common_mistakes) && guide.common_mistakes.some((m) => m && typeof m === 'object' && (m.wrong || m.right));
  const commonMistakes = !hasStructuredMistakes && Array.isArray(effectivePack?.common_mistakes_vi) && effectivePack.common_mistakes_vi.length > 0
    ? effectivePack.common_mistakes_vi
    : (!hasStructuredMistakes && Array.isArray(guide.common_mistakes_vi) ? guide.common_mistakes_vi : []);

  const mws = Array.isArray(w.mw) ? w.mw.slice(0, 3) : [];
  const cmps = Array.isArray(w.cmp) ? w.cmp.slice(0, 4) : [];

  sec.classList.remove('hidden');
  sec.innerHTML = '';

  // 1. Header with HSK 3.0 badge, POS badges, and quick jump to Ngữ pháp sub-tab
  const head = document.createElement('div');
  head.className = 'hc-inline-grammar-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'hc-inline-grammar-title';
  titleWrap.innerHTML = `
    <span>📐 Cách dùng &amp; Ngữ pháp cốt lõi</span>
    ${hskLabel ? `<span class="hc-ex-badge hc-ex-badge-gold">${escapeHtml(hskLabel)}</span>` : ''}
    ${posList.slice(0, 3).map((p) => `<span class="hc-ex-badge">${escapeHtml(p)}</span>`).join('')}
  `;

  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'btn btn-surface-sm';
  jumpBtn.textContent = 'Mở tab Ngữ pháp →';
  jumpBtn.addEventListener('click', () => switchDetailSubtab('grammar'));

  head.appendChild(titleWrap);
  head.appendChild(jumpBtn);
  sec.appendChild(head);

  // 2. Measure words & common collocations inline strip
  if (mws.length > 0 || cmps.length > 0) {
    const metaStrip = document.createElement('div');
    metaStrip.className = 'hc-seed-meta-bar';
    metaStrip.style.marginTop = '0';
    metaStrip.style.marginBottom = '10px';

    if (mws.length > 0) {
      const mwHtml = mws.map((m) => {
        const mwChar = m.mw || m.char || m.w || '';
        const mwPy = m.py ? ` <span class="vp-pinyin">(${escapeHtml(m.py)})</span>` : '';
        return `${renderCnHtml(mwChar)}${mwPy}`;
      }).join(' · ');
      const mwSpan = document.createElement('span');
      mwSpan.className = 'hc-ex-badge';
      mwSpan.innerHTML = `Lượng từ: ${mwHtml}`;
      metaStrip.appendChild(mwSpan);
    }

    if (cmps.length > 0) {
      const cmpHtml = cmps.map((c) => renderCnHtml(c.w, { tradText: c.tr || '' })).join(' · ');
      const cmpSpan = document.createElement('span');
      cmpSpan.className = 'hc-ex-badge';
      cmpSpan.innerHTML = `Cụm đi kèm: ${cmpHtml}`;
      metaStrip.appendChild(cmpSpan);
    }
    sec.appendChild(metaStrip);
  }

  // 3. Two Core Grammar Formulas Grid
  if (patterns.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'hc-usage-grid';

    patterns.forEach((pat, idx) => {
      const tile = document.createElement('div');
      tile.className = 'hc-usage-tile';

      const formula = document.createElement('div');
      formula.className = 'hc-usage-formula';
      formula.textContent = `Công thức ${idx + 1}: ${pat.formula || ''}`;
      tile.appendChild(formula);

      if (pat.note_vi) {
        const desc = document.createElement('div');
        desc.className = 'hc-usage-desc';
        appendAppStructuredText(desc, pat.note_vi, { enableScriptSwitch: true });
        tile.appendChild(desc);
      }

      if (pat.example_cn) {
        const sample = document.createElement('div');
        sample.className = 'hc-usage-sample';

        const cnRow = document.createElement('div');
        cnRow.className = 'ex-cn-line';
        const spk = document.createElement('button');
        spk.type = 'button';
        spk.className = 'ex-spk-btn';
        spk.textContent = '🔊';
        spk.title = 'Nghe câu mẫu công thức';
        spk.addEventListener('click', () => speakChinese(pat.example_cn, 0.9));
        const cnText = document.createElement('span');
        setCnElement(cnText, pat.example_cn, '', { highlight: w.w });
        cnRow.appendChild(spk);
        cnRow.appendChild(cnText);
        sample.appendChild(cnRow);

        if (pat.example_py) {
          const pyEl = document.createElement('div');
          pyEl.className = 'vp-pinyin';
          pyEl.textContent = pat.example_py;
          sample.appendChild(pyEl);
        }
        if (pat.example_vi) {
          const viEl = document.createElement('div');
          viEl.className = 'vp-vi';
          viEl.textContent = pat.example_vi;
          sample.appendChild(viEl);
        }

        tile.appendChild(sample);
      }

      grid.appendChild(tile);
    });

    sec.appendChild(grid);
  }

  // 4. Concrete Usage Notes
  if (usageNotes.length > 0) {
    const notesBlock = document.createElement('div');
    notesBlock.className = 'hc-usage-desc';
    notesBlock.style.marginBottom = '8px';

    const label = document.createElement('strong');
    label.textContent = '💡 Lưu ý cách dùng:';
    notesBlock.appendChild(label);

    const ul = document.createElement('ul');
    ul.className = 'grammar-tips-list';
    ul.style.marginTop = '4px';
    ul.style.marginBottom = '0';
    usageNotes.slice(0, 3).forEach((note) => {
      const li = document.createElement('li');
      appendAppStructuredText(li, note, { enableScriptSwitch: true });
      ul.appendChild(li);
    });
    notesBlock.appendChild(ul);
    sec.appendChild(notesBlock);
  }

  // 5. Bespoke v8 Meta Pills, ❌ Sai -> ✅ Đúng Cards, 🇻🇳 Pitfall & ⚖️ Compare Box
  appendV8GrammarMetaAndMistakes(sec, guide, { maxMistakes: 2, compact: true });

  // Fallback legacy string common_mistakes_vi when no structured mistake pairs exist
  if (commonMistakes.length > 0) {
    const mistakeBox = document.createElement('div');
    mistakeBox.className = 'hc-usage-note';

    const label = document.createElement('strong');
    label.textContent = '⚠️ Lỗi người Việt hay nhầm: ';
    mistakeBox.appendChild(label);

    const list = document.createElement('ul');
    list.style.margin = '4px 0 0 18px';
    list.style.padding = '0';
    commonMistakes.slice(0, 2).forEach((m) => {
      const li = document.createElement('li');
      appendAppStructuredText(li, m, { enableScriptSwitch: true });
      list.appendChild(li);
    });
    mistakeBox.appendChild(list);
    sec.appendChild(mistakeBox);
  }
}

function renderMeasureWordsSection(w) {
  const sec = $('detailMeasureWords');
  const mws = Array.isArray(w.mw) ? w.mw : [];
  if (mws.length === 0) {
    sec.classList.add('hidden');
    sec.innerHTML = '';
    return;
  }

  sec.classList.remove('hidden');
  sec.innerHTML = `
    <div class="sec-toggle-head">
      <span class="sec-caret">▾</span>
      <h3>Lượng từ</h3>
      <span class="sec-count">${mws.length}</span>
    </div>
    <div class="mw-tiles-row" id="mwTilesRow"></div>
    <div class="mw-preview-box" id="mwPreviewBox"></div>
  `;

  const row = sec.querySelector('#mwTilesRow');
  const preview = sec.querySelector('#mwPreviewBox');

  const updatePreview = (idx) => {
    state.currentMwIdx = idx;
    row.querySelectorAll('.mw-tile').forEach((t, ti) => t.classList.toggle('active', ti === idx));
    const m = mws[idx] || mws[0];
    const mwChar = m.mw || m.char || m.w || '个';
    const phraseCn = m.phrase_cn || `一${mwChar}${w.w}`;
    const phrasePy = m.phrase_py || `yī ${m.py || ''} ${w.py || ''}`.trim();
    const pattern = m.pattern || 'số + lượng từ + danh từ';

    preview.innerHTML = `
      <div>
        <div class="mw-phrase-cn">${renderCnHtml(phraseCn, { highlight: mwChar })}</div>
        <div class="mw-phrase-py vp-pinyin">${escapeHtml(phrasePy)}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <span class="mw-pattern">${escapeHtml(pattern)}</span>
        <button type="button" class="ex-spk-btn" title="Nghe cụm từ">🔊</button>
      </div>
    `;
    preview.querySelector('.ex-spk-btn').addEventListener('click', () => speakChinese(phraseCn, 0.88));
  };

  mws.forEach((m, idx) => {
    const mwChar = m.mw || m.char || m.w || '个';
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `mw-tile${idx === 0 ? ' active' : ''}`;
    tile.innerHTML = `
      <div class="mw-py vp-pinyin">${escapeHtml(m.py || '')}</div>
      <div class="mw-char">${renderCnHtml(mwChar)}</div>
      <div class="mw-hv vp-sinovi">${escapeHtml(m.hv || '')}</div>
    `;
    tile.addEventListener('click', () => updatePreview(idx));
    row.appendChild(tile);
  });

  updatePreview(0);
}

function renderSynonymsSection(w) {
  renderSynonymsAndAntonyms($('detailSynonyms'), $('detailAntonyms'), w, {
    onSelectWord: (word) => openWordDetail(word, { returnTab: state.detailReturnTab }),
    formatHanzi: (simp, trad) => formatScriptText(simp, trad || '', getDisplayPrefs().scriptMode),
  });
}

function renderCompoundsSection(w) {
  const sec = $('detailCompounds');
  const cmps = Array.isArray(w.cmp) ? w.cmp : [];
  if (cmps.length === 0) {
    sec.classList.add('hidden');
    sec.innerHTML = '';
    return;
  }

  sec.classList.remove('hidden');
  sec.innerHTML = `
    <div class="sec-toggle-head">
      <span class="sec-caret">▾</span>
      <h3>Từ ghép</h3>
      <span class="sec-count">${cmps.length}</span>
    </div>
    <div class="hscroll-cards"></div>
  `;
  const list = sec.querySelector('.hscroll-cards');
  cmps.forEach((obj) => {
    if (!obj?.w) return;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'mini-word-card';
    card.innerHTML = `
      <div class="mwc-py vp-pinyin">${escapeHtml(obj.py || '')}</div>
      <div class="mwc-hanzi">${renderCnHtml(obj.w, { tradText: obj.tr || '', highlight: w.w })}</div>
      ${obj.hv ? `<div class="mwc-hv vp-sinovi">${escapeHtml(obj.hv)}</div>` : ''}
      ${obj.vi ? `<div class="mwc-vi vp-vi">${escapeHtml(obj.vi)}</div>` : ''}
    `;
    card.addEventListener('click', () => openWordDetail(obj.w, { returnTab: state.detailReturnTab }));
    list.appendChild(card);
  });
}

function renderDiffSection(w) {
  const sec = $('detailDiff');
  const diffs = Array.isArray(w.diff) ? w.diff : [];
  if (diffs.length === 0) {
    sec.classList.add('hidden');
    sec.innerHTML = '';
    return;
  }

  sec.classList.remove('hidden');
  sec.innerHTML = '';

  diffs.forEach((d) => {
    const pairParts = Array.isArray(d.pair)
      ? d.pair.map((s) => String(s || '').trim()).filter(Boolean)
      : String(d.pair || (d.a && d.b ? `${d.a} ⇄ ${d.b}` : `${w.w}`)).split(/[⇄↔\/]/).map((s) => s.trim()).filter(Boolean);
    const wordA = d.a || pairParts[0] || '';
    const wordB = d.b || pairParts[1] || w.w;

    const itemCardsHtml = Array.isArray(d.items) && d.items.length > 0
      ? d.items.map((it, i) => `
          <div class="diff-card-item ${i === 0 ? 'side-a' : 'side-b'}">
            <strong>${renderCnHtml(it.w || '')}</strong>
            <span class="vp-vi">${escapeHtml(it.note_vi || '')}</span>
          </div>
        `).join('')
      : `
          ${d.a_note ? `<div class="diff-card-item side-a"><strong>${renderCnHtml(wordA)}</strong><span class="vp-vi">${escapeHtml(d.a_note)}</span></div>` : ''}
          ${d.b_note ? `<div class="diff-card-item side-b"><strong>${renderCnHtml(wordB)}</strong><span class="vp-vi">${escapeHtml(d.b_note)}</span></div>` : ''}
        `;
    const summaryText = d.summary_vi || d.explain_vi || d.note_vi || '';

    const wrap = document.createElement('div');
    wrap.style.marginBottom = '10px';
    wrap.innerHTML = `
      <div class="sec-toggle-head">
        <span class="sec-caret">▾</span>
        <h3>Phân biệt</h3>
        <span class="diff-header-tags">
          ${wordA ? `<span class="diff-tag-a">${renderCnHtml(wordA)}</span>` : ''}
          <span>⇄</span>
          ${wordB ? `<span class="diff-tag-b">${renderCnHtml(wordB)}</span>` : ''}
        </span>
      </div>
      ${itemCardsHtml}
      ${summaryText ? `<div class="diff-explain vp-vi">${highlightTargetHtml(summaryText, w.w)}</div>` : ''}
    `;
    sec.appendChild(wrap);
  });
}

function renderDetailVisualCard(w, pack) {
  const sec = $('detailVisualCard');
  if (!sec) return;
  if (state.visualCardCtrl && typeof state.visualCardCtrl.destroy === 'function') {
    state.visualCardCtrl.destroy();
    state.visualCardCtrl = null;
  }
  const adapter = state.uiHostAdapter || createUiHostAdapter();
  state.visualCardCtrl = renderVisualCardV3(sec, w, pack, {
    ...adapter,
    onModeChange(mode) {
      state.currentVisualMode = mode;
    },
  });
}

function renderDetailInlinePracticeBanner(w, pack) {
  const sec = $('detailInlinePracticeBanner');
  if (!sec) return;
  const q0 = pack?.mc_quizzes?.[0] || null;
  sec.classList.add('v3-practice-scope');
  sec.setAttribute('data-exercise-scope', '1');
  sec.classList.toggle('exercise-hide-pinyin', Boolean(getDisplayPrefs().hideExercisePinyin));
  bindClickToPeek(sec);

  sec.innerHTML = `
    <div class="dip-head">
      <div class="dip-title-wrap">
        <h3>Luyện từ "${renderCnHtml(w.w, { tradText: w.tr || '' })}" ngay</h3>
        <span class="pill pill-jade">10+10+10 · 0-AI</span>
      </div>
      <div class="dip-actions">
        <button type="button" class="btn btn-surface-sm" id="btnInlineGoHanzi">✍️ Tập viết</button>
        <button type="button" class="btn btn-coral-sm" id="btnInlineGoPractice">Mở trọn bộ bài tập →</button>
      </div>
    </div>
  `;

  sec.querySelector('#btnInlineGoPractice')?.addEventListener('click', () => switchDetailSubtab('practice'));
  sec.querySelector('#btnInlineGoHanzi')?.addEventListener('click', () => switchDetailSubtab('hanzi'));

  if (!q0) return;

  const isToneQ = Boolean(q0.pinyinRequired || q0.type === 'pinyin_tone' || q0.type === 'tone_pinyin');
  const isScriptQ = q0.type === 'simp_trad' || q0.type === 'script_trad_simp';

  const warm = document.createElement('div');
  warm.className = 'dip-warmup-box';

  const tagEl = document.createElement('div');
  tagEl.className = 'dip-warmup-tag';
  tagEl.textContent = '⚡ Khởi động nhanh 1 câu tại chỗ';
  warm.appendChild(tagEl);

  const qEl = document.createElement('div');
  qEl.className = 'quiz-q';
  appendAppStructuredText(qEl, q0.question_vi || '', { enableScriptSwitch: !isScriptQ });
  warm.appendChild(qEl);

  if (q0.sentence_cn) {
    const sentEl = document.createElement('div');
    sentEl.className = 'quiz-sent';
    if (q0.sentence_cn.includes('{{py:')) {
      appendAppStructuredText(sentEl, q0.sentence_cn, { enableScriptSwitch: !isScriptQ });
    } else if (!isScriptQ && HANZI_ANY_RE.test(q0.sentence_cn)) {
      setCnElement(sentEl, q0.sentence_cn, '', { highlight: q0.type === 'fill_blank' ? '' : w.w });
    } else {
      appendAppStructuredText(sentEl, q0.sentence_cn);
    }
    warm.appendChild(sentEl);
  }

  const optsWrap = document.createElement('div');
  optsWrap.className = 'quiz-opts';
  const expEl = document.createElement('div');
  expEl.className = 'quiz-exp hidden';
  let answered = false;

  (q0.options || []).forEach((optText) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quiz-opt';
    b.dataset.val = String(optText);
    appendAppStructuredText(b, String(optText), {
      protectPinyin: isToneQ,
      enableScriptSwitch: !isScriptQ,
    });
    b.addEventListener('click', () => {
      if (answered) return;
      answered = true;
      const ok = String(optText).trim() === String(q0.answer).trim();
      if (ok) {
        b.classList.add('correct');
      } else {
        b.classList.add('wrong');
        optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => {
          if (String(ob.dataset.val || ob.textContent).trim() === String(q0.answer).trim()) ob.classList.add('correct');
        });
      }
      optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => { ob.disabled = true; });
      expEl.textContent = '';
      appendAppStructuredText(
        expEl,
        (ok ? '🎉 Chính xác! ' : `Đáp án đúng: ${q0.answer}. `) + (q0.explanation_vi || ''),
        { enableScriptSwitch: !isScriptQ }
      );
      expEl.classList.remove('hidden');
      recordTodayActivity('word_practice', false);
      if (isWordInAlibaba(w.w)) {
        applyWordReview(w.w, ok ? 2 : 0);
      }
    });
    optsWrap.appendChild(b);
  });

  warm.appendChild(optsWrap);
  warm.appendChild(expEl);
  sec.appendChild(warm);
}

function renderDetailAiBox(w) {
  const box = $('detailAiBox');
  if (!w.cultural_note && !w.ai_enriched) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `
    <h4>✨ Ghi chú Văn hóa &amp; Phân tích AI ${w.ai_model ? `(${escapeHtml(w.ai_model)})` : ''}</h4>
    <p style="margin:0;font-size:14px;line-height:1.6;">${highlightTargetHtml(w.cultural_note || 'Đã bổ sung đầy đủ nghĩa, lượng từ và phân biệt từ bằng Gemini AI.', w.w)}</p>
  `;
}

function renderDetailNotes(hanzi) {
  const listEl = $('detailNotesList');
  listEl.innerHTML = '';
  const notes = getUserNotes(hanzi);
  if (notes.length === 0) {
    listEl.innerHTML = '<div class="muted-sm">Chưa có ghi chú riêng cho từ này. Hãy thêm mẹo nhớ hoặc ví dụ thực tế của chị nhé!</div>';
    return;
  }
  notes.forEach((n) => {
    const card = document.createElement('div');
    card.className = 'note-card';
    const dStr = n.created_at ? new Date(n.created_at).toLocaleDateString('vi-VN') : '';
    card.innerHTML = `
      <div>${escapeHtml(n.text)}</div>
      <div class="note-meta">${escapeHtml(resolveDisplayUserName(n.author || state.profile.name))} • ${escapeHtml(dStr)}</div>
    `;
    listEl.appendChild(card);
  });
}

function renderRelatedWordsList(w) {
  const listEl = $('detailRelatedList');
  listEl.innerHTML = '';
  const related = (Array.isArray(w.cmp) ? w.cmp : []).slice(0, 6);
  if (related.length === 0) return;

  related.forEach((item) => {
    if (!item?.w) return;
    const row = document.createElement('div');
    row.className = 'related-word-row';

    const main = document.createElement('div');
    main.className = 'related-word-main';
    main.innerHTML = `
      <div class="related-word-top">
        <span class="related-hanzi">${renderCnHtml(item.w, { tradText: item.tr || '', highlight: w.w })}</span>
        ${item.py ? `<span class="related-py vp-pinyin">[${escapeHtml(item.py)}]</span>` : ''}
        ${item.hv ? `<span class="related-hv vp-sinovi">[${escapeHtml(item.hv)}]</span>` : ''}
      </div>
      <div class="related-vi vp-vi">${escapeHtml(item.vi || 'Bấm để tra từ ghép này')}</div>
    `;
    main.addEventListener('click', () => openWordDetail(item.w, { returnTab: state.detailReturnTab }));

    const actions = document.createElement('div');
    actions.className = 'related-actions';

    const spkBtn = document.createElement('button');
    spkBtn.type = 'button';
    spkBtn.className = 'hw-icon-btn';
    spkBtn.textContent = '🔊';
    spkBtn.title = 'Nghe phát âm';
    spkBtn.addEventListener('click', () => speakChinese(item.w, 0.9));

    const bmBtn = document.createElement('button');
    bmBtn.type = 'button';
    bmBtn.className = `hw-icon-btn${isWordInAlibaba(item.w) ? ' saved' : ''}`;
    bmBtn.textContent = '🔖';
    bmBtn.title = 'Lưu vào Sổ tay kèm ghi chú';
    bmBtn.addEventListener('click', () => {
      openSaveWordNoteModal(item);
    });

    actions.appendChild(spkBtn);
    actions.appendChild(bmBtn);
    row.appendChild(main);
    row.appendChild(actions);
    listEl.appendChild(row);
  });
}

function getDetailHanziCharsForCurrentScript(w) {
  if (!w?.w) return [];
  const mode = getDisplayPrefs().scriptMode;
  const tradWord = String(w.tr || '').trim() || toTraditional(w.w, w.tr);
  const chars = extractHanziCharsForScript(w.w, mode, tradWord, (s) => toTraditional(s, w.tr));
  return chars.length > 0 ? chars : extractHanziChars(w.w);
}

/* Sub-tab 2: Hán tự (Hanzi Writer + Traditional Script Support + Radical Decomposition) */
function renderDetailHanziTab(w) {
  const mode = getDisplayPrefs().scriptMode;
  const chars = getDetailHanziCharsForCurrentScript(w);
  if (state.detailHanziCharIdx >= chars.length) {
    state.detailHanziCharIdx = 0;
  }
  const pillWrap = $('detailHanziCharPills');
  pillWrap.innerHTML = '';
  const displayWord = formatScriptText(w.w, w.tr || '', mode);
  const modeTag = mode === 'traditional' ? ' · Phồn thể' : mode === 'both' ? ' · Song song' : '';
  $('detailHanziInfo').textContent = `${displayWord} • ${chars.length} chữ Hán${modeTag}`;

  const syncHanziHistoryMount = (idx) => {
    const mountEl = $('detailHanziHistoryMount');
    if (!mountEl) return;
    renderActiveCharHistoryPanel(mountEl, w, idx, {
      baseUrl: './data/dict_v8',
      workerUrl: resolveEffectiveWorkerUrl(),
    }).catch(() => {});
  };

  chars.forEach((ch, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `c-pill${idx === state.detailHanziCharIdx ? ' active' : ''}`;
    btn.textContent = ch;
    btn.addEventListener('click', () => {
      state.detailHanziCharIdx = idx;
      pillWrap.querySelectorAll('.c-pill').forEach((b, bi) => b.classList.toggle('active', bi === idx));
      mountDetailHanziChar();
      syncHanziHistoryMount(idx);
    });
    pillWrap.appendChild(btn);
  });

  syncHanziHistoryMount(state.detailHanziCharIdx || 0);

  const bdGrid = $('detailCharBreakdown');
  bdGrid.innerHTML = '';
  (w.char_breakdown || []).forEach((c) => {
    const card = document.createElement('div');
    card.className = 'breakdown-card';
    card.innerHTML = `
      <div class="bd-char">${renderCnHtml(c.ch)}</div>
      <div class="bd-info">
        <div><strong>Hán Việt:</strong> <span class="vp-sinovi">${escapeHtml(c.hv || '—')}</span> ${c.py ? `(<span class="vp-pinyin">${escapeHtml(c.py)}</span>)` : ''}</div>
        <div><strong>Bộ thủ:</strong> ${escapeHtml(c.rad_hv || '')} ${escapeHtml(c.rad || '—')} ${c.rad_vi ? `(<span class="vp-vi">${escapeHtml(c.rad_vi)}</span>)` : ''}</div>
        ${c.decomp ? `<div><strong>Chiết tự:</strong> ${escapeHtml(c.decomp)}</div>` : ''}
        ${c.vi ? `<div><strong>Nghĩa gốc:</strong> <span class="vp-vi">${escapeHtml(c.vi)}</span></div>` : ''}
      </div>
    `;
    bdGrid.appendChild(card);
  });
}

function renderWritingScoreCard(cardEl, result) {
  if (!cardEl) return;
  if (!result || result.empty) {
    cardEl.classList.add('hidden');
    cardEl.innerHTML = '';
    return;
  }
  const score = Math.max(0, Math.min(100, Math.round(Number(result.score) || 0)));
  const matchPct = Math.max(0, Math.min(100, Math.round(Number(result.matchPct ?? (100 - (result.deviationPct || 0))))));
  const deviationPct = Math.max(0, Math.min(100, Math.round(Number(result.deviationPct) || 0)));
  const centerScore = Math.max(0, Math.min(100, Math.round(Number(result.centerScore) || 0)));

  const toneClass = score >= 75 ? 'is-great' : score >= 50 ? 'is-good' : 'is-retry';
  const matchTone = matchPct >= 75 ? 'is-good' : matchPct >= 50 ? 'is-warn' : 'is-bad';
  const devTone = deviationPct <= 25 ? 'is-good' : deviationPct <= 48 ? 'is-warn' : 'is-bad';
  const balTone = centerScore >= 75 ? 'is-good' : centerScore >= 50 ? 'is-warn' : 'is-bad';

  const headline = score >= 88
    ? `Xuất sắc! Chữ "${result.char || ''}" viết cân đối và rất chuẩn nét.`
    : score >= 75
      ? `Khá chuẩn! Chữ "${result.char || ''}" đẹp mắt, chỉ hơi lệch nhẹ vài đoạn.`
      : score >= 55
        ? `Đã ra dáng chữ "${result.char || ''}" — chỉnh nhẹ các nét vàng/đỏ để tròn hơn nhé!`
        : `Chữ "${result.char || ''}" còn lệch khá nhiều — bấm "Xem nét mẫu" rồi viết lại nhé!`;

  cardEl.className = `wb-score-card ${toneClass}`;
  cardEl.innerHTML = `
    <div class="wb-score-ring" style="--wb-score-pct:${score};">
      ${score}
      <small>/100</small>
    </div>
    <div class="wb-score-body">
      <div class="wb-score-headline">${escapeHtml(headline)}</div>
      <div class="wb-metrics-row">
        <span class="wb-metric-pill ${matchTone}">Độ khớp nét ${matchPct}%</span>
        <span class="wb-metric-pill ${devTone}">Độ lệch ${deviationPct}%</span>
        <span class="wb-metric-pill ${balTone}">Cân đối ${centerScore}%</span>
      </div>
      <div class="wb-color-legend" aria-label="Chú thích màu độ khớp nét">
        <span class="wb-legend-item"><span class="wb-legend-dot is-green"></span>🟢 Khớp nét</span>
        <span class="wb-legend-item"><span class="wb-legend-dot is-amber"></span>🟡 Hơi lệch</span>
        <span class="wb-legend-item"><span class="wb-legend-dot is-red"></span>🔴 Lệch nhiều</span>
      </div>
    </div>
  `;
}

function syncWritingModeControls(prefix, mode) {
  const isFreehand = mode !== 'guided';
  const idMap = {
    modal: {
      free: 'btnHwModeFreehand',
      guided: 'btnHwModeGuided',
      evalBtn: 'btnHwModalEvaluate',
      undo: 'btnHwModalUndo',
      clear: 'btnHwModalClear',
      quiz: 'btnHwModalQuiz',
      scoreCard: 'hwModalScoreCard',
    },
    detail: {
      free: 'btnDetailHwModeFreehand',
      guided: 'btnDetailHwModeGuided',
      evalBtn: 'btnDetailHwEvaluate',
      undo: 'btnDetailHwUndo',
      clear: 'btnDetailHwClear',
      quiz: 'btnDetailHwQuiz',
      scoreCard: 'detailHwScoreCard',
    },
    study: {
      free: 'btnWriteModeFreehand',
      guided: 'btnWriteModeGuided',
      evalBtn: 'btnWriteEvaluate',
      undo: 'btnWriteUndo',
      clear: 'btnWriteClear',
      quiz: 'btnWriteQuiz',
      scoreCard: 'writingScoreCard',
    },
  };
  const ids = idMap[prefix] || idMap.detail;
  const btnFree = $(ids.free);
  const btnGuided = $(ids.guided);
  const btnEval = $(ids.evalBtn);
  const btnUndo = $(ids.undo);
  const btnClear = $(ids.clear);
  const btnQuiz = $(ids.quiz);
  const scoreCard = $(ids.scoreCard);

  if (btnFree) {
    btnFree.className = `btn ${isFreehand ? 'btn-coral-sm active' : 'btn-surface-sm'}`;
    btnFree.setAttribute('aria-pressed', isFreehand ? 'true' : 'false');
  }
  if (btnGuided) {
    btnGuided.className = `btn ${!isFreehand ? 'btn-coral-sm active' : 'btn-surface-sm'}`;
    btnGuided.setAttribute('aria-pressed', !isFreehand ? 'true' : 'false');
  }
  btnEval?.classList.toggle('hidden', !isFreehand);
  btnUndo?.classList.toggle('hidden', !isFreehand);
  btnClear?.classList.toggle('hidden', !isFreehand);
  btnQuiz?.classList.toggle('hidden', isFreehand);
  if (!isFreehand && scoreCard) {
    scoreCard.classList.add('hidden');
  }
}

function mountDetailHanziChar() {
  if (!state.currentWord) return;
  const mode = getDisplayPrefs().scriptMode;
  const chars = getDetailHanziCharsForCurrentScript(state.currentWord);
  const ch = chars[state.detailHanziCharIdx] || chars[0] || '';
  if (!state.detailWritingBoard) {
    state.detailWritingBoard = new WritingBoardController(
      $('detailHanziBoard'),
      $('detailHanziStatus'),
      (summary) => {
        if (summary?.mode === 'freehand') {
          renderWritingScoreCard($('detailHwScoreCard'), summary);
        }
        showToast(`Viết xong chữ "${summary.char}" (${summary.score}/100 điểm)!`);
        recordTodayActivity('writing', false);
      },
      { scriptMode: mode, practiceMode: 'freehand' }
    );
  }
  $('detailHwScoreCard')?.classList.add('hidden');
  syncWritingModeControls('detail', state.detailWritingBoard.getPracticeMode());
  state.detailWritingBoard.mountChar(ch, { showOutline: true, startQuiz: true, scriptMode: mode });
}

/* Sub-tab 3: Ngữ pháp (Full Pre-Built Bespoke v8 Grammar Blueprint — NEVER empty) */
function renderDetailGrammarTab(w, pack = null) {
  const el = $('detailGrammarContent');
  if (!el) return;
  const effectivePack = pack || buildWordPracticePackV3(w, { seed: 0, scriptMode: getDisplayPrefs().scriptMode });
  const guide = effectivePack?.grammar_guide || {};
  const posList = guide?.pos_list || (w.pos_defs || []).map((p) => p.pos).filter(Boolean);
  const patterns = Array.isArray(guide?.patterns) ? guide.patterns : [];
  const tips = Array.isArray(guide?.collocation_tips) ? guide.collocation_tips : [];
  const usageNotes = Array.isArray(guide?.usage_notes) ? guide.usage_notes : [];

  const diffHtml = (w.diff || []).map((d) => {
    const title = Array.isArray(d.pair) ? d.pair.join(' ⇄ ') : (d.pair || '');
    const notes = Array.isArray(d.items) ? d.items.map((it) => `${it.w}: ${it.note_vi}`).join(' | ') : '';
    const explain = d.summary_vi || d.explain_vi || '';
    return `<div class="diff-card-item"><strong>${escapeHtml(title)}</strong>${notes ? `<div class="vp-vi" style="margin-bottom:4px;">${escapeHtml(notes)}</div>` : ''}<div class="vp-vi">${escapeHtml(explain)}</div></div>`;
  }).join('');

  el.innerHTML = `
    <div class="pane-head">
      <div>
        <span class="kicker">CẨM NANG NGỮ PHÁP THỰC CHIẾN V8</span>
        <h3 style="margin:2px 0 0 0;">Ngữ pháp &amp; Cách dùng "${renderCnHtml(w.w, { tradText: w.tr || '' })}"</h3>
      </div>
      <button id="btnGrammarAskAi" class="btn btn-indigo-sm" type="button">✨ Hỏi Gemini mở rộng</button>
    </div>
    <div class="meta-line" style="margin-bottom:10px;">
      <span class="meta-label">Từ loại:</span>
      ${posList.map((p) => `<span class="pill pill-indigo">${escapeHtml(p)}</span>`).join('')}
      ${guide?.core_meaning_vi ? `<span class="muted-sm vp-vi" style="margin:0;">• ${escapeHtml(guide.core_meaning_vi)}</span>` : ''}
    </div>
    <div id="detailGrammarV8Meta"></div>
    <div id="detailGrammarPatterns"></div>
    ${usageNotes.length ? `<div style="margin-top:12px;"><strong>💡 Lưu ý cách dùng thực tế:</strong><ul class="grammar-tips-list">${usageNotes.map((n) => `<li class="vp-vi">${escapeHtml(n)}</li>`).join('')}</ul></div>` : ''}
    <div id="detailGrammarV8Mistakes"></div>
    ${guide?.polyphone_note ? `<div class="grammar-callout"><strong>🔊 Lưu ý phát âm / đa âm:</strong> ${escapeHtml(guide.polyphone_note)}</div>` : ''}
    ${guide?.radical_mnemonic ? `<div class="grammar-callout radical"><strong>🧩 Mẹo nhớ mặt chữ &amp; bộ thủ:</strong> ${escapeHtml(guide.radical_mnemonic)}</div>` : ''}
    ${tips.length ? `<div style="margin-top:12px;"><strong>Mẹo ghép cụm &amp; ngữ cảnh thực tế:</strong><ul class="grammar-tips-list">${tips.map((t) => `<li>${highlightTargetHtml(t, w.w)}</li>`).join('')}</ul></div>` : ''}
    ${diffHtml ? `<div style="margin-top:14px;"><strong>Phân biệt từ dễ nhầm:</strong><div style="margin-top:6px;">${diffHtml}</div></div>` : ''}
  `;

  // Render meta pills (register, separable verb, reduplication, negation) above patterns
  const metaWrap = el.querySelector('#detailGrammarV8Meta');
  if (metaWrap) {
    appendV8GrammarMetaAndMistakes(metaWrap, {
      register: guide.register,
      is_separable: guide.is_separable,
      reduplication: guide.reduplication,
      negation_rule: guide.negation_rule,
    }, { maxMistakes: 0, compact: false });
  }

  // Render visual ❌ Sai -> ✅ Đúng cards + 🇻🇳 Vietnamese pitfall + ⚖️ Compare note below patterns
  const mistakesWrap = el.querySelector('#detailGrammarV8Mistakes');
  if (mistakesWrap) {
    appendV8GrammarMetaAndMistakes(mistakesWrap, {
      common_mistakes: guide.common_mistakes,
      vn_pitfall_vi: guide.vn_pitfall_vi,
      compare_note_vi: guide.compare_note_vi,
    }, { maxMistakes: 4, compact: false });
  }

  const patWrap = el.querySelector('#detailGrammarPatterns');
  patterns.forEach((pat, idx) => {
    const card = document.createElement('div');
    card.className = 'grammar-pattern-card';
    card.innerHTML = `
      <div class="grammar-formula">Mẫu ${idx + 1}: ${escapeHtml(pat.formula || '')}</div>
      <div class="ex-cn-line">
        <button type="button" class="ex-spk-btn" title="Nghe câu mẫu">🔊</button>
        <span>${renderCnHtml(pat.example_cn || '', { highlight: w.w })}</span>
      </div>
      ${pat.example_py ? `<div class="ex-py vp-pinyin">${escapeHtml(pat.example_py)}</div>` : ''}
      ${pat.example_vi ? `<div class="ex-vi vp-vi">${escapeHtml(pat.example_vi)}</div>` : ''}
      ${pat.note_vi ? `<div class="muted-sm vp-vi" style="margin:6px 0 0 24px;">💡 ${escapeHtml(pat.note_vi)}</div>` : ''}
    `;
    card.querySelector('.ex-spk-btn')?.addEventListener('click', () => speakChinese(pat.example_cn || '', 0.9));
    patWrap.appendChild(card);
  });

  el.querySelector('#btnGrammarAskAi')?.addEventListener('click', () => {
    switchTab('translate');
    if ($('tutorAskInput')) {
      $('tutorAskInput').value = `Giải thích cấu trúc ngữ pháp, cách dùng tự nhiên và lỗi người Việt hay sai khi dùng từ "${w.w}" (${w.py || ''})`;
    }
    handleAskTutor();
  });
}

/* Sub-tab 4: Mẫu câu (ALL 10+ Examples Grouped by Sense + Interactive Sense Filter Pills + Self-Translation Drill) */
function renderDetailExamplesTab(w, pack = null) {
  const el = $('detailExamplesContent');
  if (!el) return;
  const effectivePack = pack || buildWordPracticePackV3(w, { seed: 0, scriptMode: getDisplayPrefs().scriptMode });
  const enrichedPosDefs = getEnsuredPosDefsV8(w, effectivePack);
  const allEx = getAllSenseExamplesFlat(enrichedPosDefs);

  // Build sense metadata for interactive filter pills
  const senseMetaList = [];
  let runningSenseIdx = 0;
  enrichedPosDefs.forEach((grp) => {
    (grp.items || []).forEach((it) => {
      const cnt = allEx.filter((e) => e.sense_idx === runningSenseIdx).length;
      if (cnt > 0) {
        senseMetaList.push({
          senseIdx: runningSenseIdx,
          pos: String(it.pos || grp.pos || '').trim(),
          vi: String(it.vi || '').trim(),
          count: cnt,
        });
      }
      runningSenseIdx += 1;
    });
  });

  let activeSenseFilter = 'all';

  el.innerHTML = `
    <div class="pane-head">
      <div>
        <span class="kicker">MẪU CÂU THEO TỪNG NGHĨA V8 • 10+ CÂU / NGHĨA</span>
        <h3 style="margin:2px 0 0 0;">Mẫu câu với "${renderCnHtml(w.w, { tradText: w.tr || '' })}" (${allEx.length} câu · ${senseMetaList.length} nghĩa)</h3>
      </div>
      <button id="btnExamplesAskAi" class="btn btn-indigo-sm" type="button">✨ Thêm mẫu câu AI</button>
    </div>
    <div id="detailExamplesSensePills" class="v8-explorer-pills" style="margin-bottom:12px;" role="group" aria-label="Lọc mẫu câu theo nghĩa"></div>
    <div id="detailAllExamplesList" class="quiz-list"></div>
  `;

  const pillsWrap = el.querySelector('#detailExamplesSensePills');
  const list = el.querySelector('#detailAllExamplesList');

  const renderFilteredExamples = () => {
    const visibleEx = activeSenseFilter === 'all'
      ? allEx
      : allEx.filter((e) => e.sense_idx === Number(activeSenseFilter));

    list.innerHTML = '';

    // Group visible examples by sense_idx for clean section headings
    let lastSenseIdx = -1;
    visibleEx.forEach((ex, idx) => {
      if (activeSenseFilter === 'all' && ex.sense_idx !== lastSenseIdx) {
        lastSenseIdx = ex.sense_idx;
        const meta = senseMetaList.find((s) => s.senseIdx === ex.sense_idx);
        const sHead = document.createElement('div');
        sHead.className = 'sense-header-row';
        sHead.style.marginTop = idx > 0 ? '10px' : '2px';
        sHead.innerHTML = `
          <div class="sense-header-left">
            <span class="sense-count-badge">Nghĩa ${ex.sense_idx + 1}</span>
            ${meta?.pos ? `<span class="sense-domain-pill">${escapeHtml(meta.pos)}</span>` : ''}
            <span class="meaning-vi vp-vi">${escapeHtml(ex.sense_vi || meta?.vi || '')}</span>
          </div>
          <span class="sense-count-badge">${meta?.count || 10} ví dụ</span>
        `;
        list.appendChild(sHead);
      }

      const card = document.createElement('div');
      card.className = 'ex-card-item';
      card.innerHTML = `
        <div class="ex-row">
          <div class="ex-cn-line">
            <span class="v3-q-num" style="flex-shrink:0;">${idx + 1}/${visibleEx.length}</span>
            <button type="button" class="ex-spk-btn" title="Nghe câu ví dụ">🔊</button>
            ${ex.context_vi ? `<span class="ex-ctx-tag">${escapeHtml(ex.context_vi)}</span>` : ''}
            <span class="ex-cn-text">${renderCnHtml(ex.cn, { tradText: ex.tr || '', highlight: w.w })}</span>
          </div>
          ${ex.py ? `<div class="ex-py vp-pinyin">${escapeHtml(ex.py)}</div>` : ''}
          ${ex.vi ? `<div class="ex-vi vp-vi">${escapeHtml(ex.vi)}</div>` : ''}
        </div>
        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-surface-sm ex-toggle-drill">✍️ Tự luyện dịch câu này</button>
        </div>
        <div class="ex-drill-box hidden">
          <div class="muted-sm" style="margin-top:0;">Dịch lại sang tiếng Trung (có dùng từ <strong>${renderCnHtml(w.w, { tradText: w.tr || '' })}</strong>): "${escapeHtml(ex.vi || '')}"</div>
          <textarea rows="2" class="ex-drill-input" placeholder="Gõ hoặc nói lại câu tiếng Trung của bạn (Giản thể hay Phồn thể đều được chấm)..."></textarea>
          <div class="btn-row">
            <button type="button" class="btn btn-indigo-sm ex-drill-grade">✨ Chấm câu dịch</button>
            <button type="button" class="btn btn-surface-sm ex-drill-speak">🔊 Nghe câu gốc</button>
          </div>
          <div class="grade-result hidden ex-drill-res"></div>
        </div>
      `;

      card.querySelector('.ex-spk-btn')?.addEventListener('click', () => speakChinese(ex.cn, 0.9));
      card.querySelector('.ex-drill-speak')?.addEventListener('click', () => speakChinese(ex.cn, 0.9));

      const toggleBtn = card.querySelector('.ex-toggle-drill');
      const drillBox = card.querySelector('.ex-drill-box');
      const inputEl = card.querySelector('.ex-drill-input');
      const gradeBtn = card.querySelector('.ex-drill-grade');
      const resBox = card.querySelector('.ex-drill-res');

      toggleBtn?.addEventListener('click', () => {
        const hidden = drillBox.classList.toggle('hidden');
        toggleBtn.textContent = hidden ? '✍️ Tự luyện dịch câu này' : '⌃ Ẩn khung tự luyện';
        if (!hidden) inputEl?.focus();
      });

      gradeBtn?.addEventListener('click', async () => {
        const userAns = (inputEl?.value || '').trim();
        if (!userAns) {
          showToast('Hãy gõ câu tiếng Trung bạn tự dịch trước khi chấm nhé!');
          return;
        }
        gradeBtn.disabled = true;
        gradeBtn.textContent = 'Đang chấm...';
        try {
          const res = await gradeTranslationWithGemini({
            vietnamesePrompt: ex.vi || `Câu ví dụ ${idx + 1} với từ ${w.w}`,
            requiredWords: [w.w],
            userAnswerCn: userAns,
            referenceCn: ex.cn,
            settings: state.settings,
          });
          resBox.classList.remove('hidden');
          resBox.innerHTML = `
            <div class="grade-score">Điểm: ${escapeHtml(res.score_10)}/10</div>
            <div><strong>Câu mẫu chuẩn:</strong> ${renderCnHtml(res.natural_cn || ex.cn)}</div>
            <div style="margin-top:4px;">${escapeHtml(res.grammar_feedback_vi || '')}</div>
            <div style="margin-top:4px;color:var(--indigo-text);font-weight:600;">${escapeHtml(res.encouragement_vi || '')}</div>
          `;
          recordTodayActivity('word_practice', false);
        } finally {
          gradeBtn.disabled = false;
          gradeBtn.textContent = '✨ Chấm câu dịch';
        }
      });

      list.appendChild(card);
    });
  };

  if (pillsWrap) {
    const syncPills = () => {
      pillsWrap.querySelectorAll('.v8-filter-pill').forEach((b) => {
        const on = b.dataset.senseFilter === String(activeSenseFilter);
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    };

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'v8-filter-pill active';
    allBtn.dataset.senseFilter = 'all';
    allBtn.textContent = `Tất cả (${allEx.length})`;
    allBtn.addEventListener('click', () => {
      activeSenseFilter = 'all';
      syncPills();
      renderFilteredExamples();
    });
    pillsWrap.appendChild(allBtn);

    senseMetaList.forEach((s, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'v8-filter-pill';
      btn.dataset.senseFilter = String(s.senseIdx);
      const shortGloss = s.vi ? ` · ${s.vi.slice(0, 22)}${s.vi.length > 22 ? '…' : ''}` : '';
      btn.textContent = `Nghĩa ${i + 1} (${s.count})${senseMetaList.length <= 6 ? shortGloss : ''}`;
      btn.title = s.vi || `Nghĩa ${i + 1}`;
      btn.addEventListener('click', () => {
        activeSenseFilter = String(s.senseIdx);
        syncPills();
        renderFilteredExamples();
      });
      pillsWrap.appendChild(btn);
    });
  }

  renderFilteredExamples();

  el.querySelector('#btnExamplesAskAi')?.addEventListener('click', () => {
    switchTab('translate');
    if ($('tutorAskInput')) {
      $('tutorAskInput').value = `Cho tôi 5 câu ví dụ giao tiếp đời sống và thương mại cực tự nhiên dùng từ "${w.w}" kèm Pinyin và dịch tiếng Việt`;
    }
    handleAskTutor();
  });
}

/* Sub-tab 5: Kết hợp */
function renderDetailCombosTab(w, pack = null) {
  const el = $('detailCombosContent');
  const cmps = Array.isArray(w.cmp) ? w.cmp : [];
  const syns = Array.isArray(w.syn) ? w.syn : [];
  const ants = Array.isArray(w.ant) ? w.ant : [];
  const seen = new Set();
  const combined = [];
  [...cmps, ...syns, ...ants].forEach((item) => {
    const obj = typeof item === 'string' ? { w: item } : item;
    if (!obj?.w || seen.has(obj.w)) return;
    seen.add(obj.w);
    combined.push(obj);
  });

  el.innerHTML = `
    <div class="pane-head">
      <h3>Từ ghép &amp; Kết hợp phổ biến với "${renderCnHtml(w.w, { tradText: w.tr || '' })}" (${combined.length})</h3>
      <button type="button" class="btn btn-coral-sm" id="btnCombosGoPractice">📝 Làm bài tập từ này</button>
    </div>
  `;
  el.querySelector('#btnCombosGoPractice')?.addEventListener('click', () => switchDetailSubtab('practice'));

  if (combined.length === 0) {
    const tips = pack?.grammar_guide?.collocation_tips || [];
    el.innerHTML += tips.length
      ? `<ul class="grammar-tips-list">${tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
      : '<p class="muted-sm">Chưa có cụm kết hợp sẵn — hãy bấm nút ✨ AI ở đầu trang để Gemini bổ sung.</p>';
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'radical-words-list';
  combined.forEach((obj) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'mini-word-card';
    card.style.maxWidth = 'none';
    card.innerHTML = `
      <div class="mwc-py vp-pinyin">${escapeHtml(obj.py || '')}</div>
      <div class="mwc-hanzi">${renderCnHtml(obj.w, { tradText: obj.tr || '', highlight: w.w })}</div>
      ${obj.hv ? `<div class="mwc-hv vp-sinovi">${escapeHtml(obj.hv)}</div>` : ''}
      ${obj.vi ? `<div class="mwc-vi vp-vi">${escapeHtml(obj.vi)}</div>` : ''}
    `;
    card.addEventListener('click', () => openWordDetail(obj.w, { returnTab: state.detailReturnTab }));
    grid.appendChild(card);
  });
  el.appendChild(grid);
}

/* Sub-tab 6: Bài tập (v3.0.0 5-Pill Procedural Workbook: 10 MC | 10 Dịch | 4 Xếp câu | 5 Biến thể | Từ liên quan) */
function renderDetailPracticeTab(w, pack = null) {
  const pane = $('dpane-practice');
  if (!pane) return;
  if (state.wordPracticeV3Ctrl && typeof state.wordPracticeV3Ctrl.destroy === 'function') {
    state.wordPracticeV3Ctrl.destroy();
    state.wordPracticeV3Ctrl = null;
  }
  const effectivePack =
    pack && Array.isArray(pack.mc_quizzes) && pack.mc_quizzes.length > 0
      ? pack
      : buildWordPracticePackV3(w, { seed: 0, scriptMode: getDisplayPrefs().scriptMode });
  const adapter = state.uiHostAdapter || createUiHostAdapter();
  state.wordPracticeV3Ctrl = renderWordPracticeV3Pane(pane, w, effectivePack, adapter);
}

/* ==========================================================================
   MODALS: 214 KANGXI RADICALS (SIMPLIFIED + TRADITIONAL), HANDWRITING, PRONUNCIATION
   ========================================================================== */
function normalizeRadicalQuery(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function matchesStrokeBucket(strokes, bucket) {
  if (!bucket || bucket === 'all') return true;
  if (bucket === '1-3') return strokes >= 1 && strokes <= 3;
  if (bucket === '4-6') return strokes >= 4 && strokes <= 6;
  if (bucket === '7-9') return strokes >= 7 && strokes <= 9;
  if (bucket === '10+') return strokes >= 10;
  return true;
}

function formatRadicalDisplayTitle(rad, fallbackChar = '') {
  if (!rad) return String(fallbackChar || '');
  const rTrad = rad.r_trad || rad.r || fallbackChar;
  const rSimp = rad.r_simp || rTrad;
  const vSimp = Array.isArray(rad.variants_simp) ? rad.variants_simp.filter((v) => v && v !== rSimp) : [];
  if (rad.has_simp_diff) {
    if (rSimp && rTrad && rSimp !== rTrad) {
      return `${rSimp} / ${rTrad}`;
    }
    if (vSimp.length > 0) {
      return `${rTrad} (${vSimp[0]})`;
    }
  }
  return rTrad;
}

function renderRadicalsGrid() {
  const data = getRadicalsList();
  const rawQuery = ($('radicalSearchInput')?.value || '').trim();
  const queryLow = rawQuery.toLowerCase();
  const queryNorm = normalizeRadicalQuery(rawQuery);
  const strokeFilter = state.radicalStrokeFilter || 'all';
  const scriptFilter = state.radicalScriptFilter || 'both';

  const grid = $('radicalGrid');
  if (!grid) return;
  grid.innerHTML = '';
  grid.classList.remove('hidden');
  $('radicalResultsBox')?.classList.add('hidden');

  const filtered = (data.radicals || [])
    .filter((rad) => {
      if (scriptFilter === 'diff' && !rad.has_simp_diff) return false;

      const stTrad = Number(rad.strokes_trad || rad.strokes) || 0;
      const stSimp = Number(rad.strokes_simp || rad.strokes) || 0;
      if (scriptFilter === 'simplified') {
        if (!matchesStrokeBucket(stSimp, strokeFilter)) return false;
      } else if (scriptFilter === 'traditional') {
        if (!matchesStrokeBucket(stTrad, strokeFilter)) return false;
      } else {
        if (!matchesStrokeBucket(stTrad, strokeFilter) && !matchesStrokeBucket(stSimp, strokeFilter)) {
          return false;
        }
      }

      if (!rawQuery) return true;
      const vSimp = Array.isArray(rad.variants_simp) ? rad.variants_simp.join(' ') : '';
      const vTrad = Array.isArray(rad.variants_trad) ? rad.variants_trad.join(' ') : '';
      const charHaystack = `${rad.r || ''} ${rad.r_trad || ''} ${rad.r_simp || ''} ${vSimp} ${vTrad}`;
      if (charHaystack.includes(rawQuery)) return true;
      if (rawQuery.replace(/^#/, '') === String(rad.no || '')) return true;

      const hvLow = String(rad.hv || '').toLowerCase();
      const viLow = String(rad.vi || '').toLowerCase();
      const pyLow = String(rad.py || '').toLowerCase();
      if (hvLow.includes(queryLow) || viLow.includes(queryLow) || pyLow.includes(queryLow)) return true;

      return (
        queryNorm.length > 0 &&
        (normalizeRadicalQuery(rad.hv).includes(queryNorm) ||
          normalizeRadicalQuery(rad.vi).includes(queryNorm) ||
          normalizeRadicalQuery(rad.py).includes(queryNorm))
      );
    })
    .sort((a, b) => {
      if (scriptFilter === 'simplified') {
        const ds = (Number(a.strokes_simp || a.strokes) || 0) - (Number(b.strokes_simp || b.strokes) || 0);
        return ds !== 0 ? ds : (Number(a.no) || 0) - (Number(b.no) || 0);
      }
      const dt = (Number(a.strokes_trad || a.strokes) || 0) - (Number(b.strokes_trad || b.strokes) || 0);
      return dt !== 0 ? dt : (Number(a.no) || 0) - (Number(b.no) || 0);
    });

  if (filtered.length === 0) {
    grid.innerHTML = '<p class="muted-sm" style="grid-column:1/-1;text-align:center;padding:16px 0;">Không tìm thấy bộ thủ khớp bộ lọc hiện tại.</p>';
    return;
  }

  filtered.forEach((rad) => {
    const rTrad = rad.r_trad || rad.r || '';
    const rSimp = rad.r_simp || rTrad;
    const stTrad = Number(rad.strokes_trad || rad.strokes) || 0;
    const stSimp = Number(rad.strokes_simp || rad.strokes) || 0;
    const vSimp = Array.isArray(rad.variants_simp) ? rad.variants_simp.filter((v) => v && v !== rSimp) : [];
    const vTrad = Array.isArray(rad.variants_trad) ? rad.variants_trad.filter((v) => v && v !== rTrad) : [];

    let charHtml = '';
    let variantsHtml = '';
    let strokeText = '';

    if (scriptFilter === 'simplified') {
      if (rad.has_simp_diff && rSimp === rTrad && vSimp.length > 0) {
        charHtml = `<div class="rad-tile-char rad-tile-pair"><span class="rad-tile-simp">${escapeHtml(rSimp)}</span><span class="rad-tile-trad">(${escapeHtml(vSimp[0])})</span></div>`;
        const extra = vSimp.slice(1);
        if (extra.length > 0) {
          variantsHtml = `<div class="rad-tile-variants">${escapeHtml(extra.join(' · '))}</div>`;
        }
      } else {
        charHtml = `<div class="rad-tile-char"><span class="rad-tile-simp">${escapeHtml(rSimp)}</span></div>`;
        if (vSimp.length > 0) {
          variantsHtml = `<div class="rad-tile-variants">${escapeHtml(vSimp.slice(0, 3).join(' · '))}</div>`;
        }
      }
      strokeText = `${stSimp || '?'} nét`;
    } else if (scriptFilter === 'traditional') {
      charHtml = `<div class="rad-tile-char"><span class="rad-tile-trad">${escapeHtml(rTrad)}</span></div>`;
      if (vTrad.length > 0) {
        variantsHtml = `<div class="rad-tile-variants">${escapeHtml(vTrad.slice(0, 3).join(' · '))}</div>`;
      }
      strokeText = `${stTrad || '?'} nét`;
    } else {
      // 'both' or 'diff' mode: prominently display Simplified / Traditional pair when differing
      if (rad.has_simp_diff) {
        if (rSimp !== rTrad) {
          charHtml = `<div class="rad-tile-char rad-tile-pair"><span class="rad-tile-simp" title="Giản thể">${escapeHtml(rSimp)}</span><span class="rad-tile-sep">/</span><span class="rad-tile-trad" title="Phồn thể">${escapeHtml(rTrad)}</span></div>`;
        } else if (vSimp.length > 0) {
          charHtml = `<div class="rad-tile-char rad-tile-pair"><span class="rad-tile-simp" title="Giản thể">${escapeHtml(rSimp)}</span><span class="rad-tile-trad" title="Biến thể Giản thể">(${escapeHtml(vSimp[0])})</span></div>`;
        } else {
          charHtml = `<div class="rad-tile-char">${escapeHtml(rTrad)}</div>`;
        }
        const combinedVars = Array.from(new Set([...vSimp, ...vTrad])).filter(
          (v) => v !== rSimp && v !== rTrad && !(rSimp === rTrad && v === vSimp[0])
        );
        if (combinedVars.length > 0) {
          variantsHtml = `<div class="rad-tile-variants">${escapeHtml(combinedVars.slice(0, 3).join(' · '))}</div>`;
        }
        strokeText = stSimp !== stTrad ? `${stSimp} / ${stTrad} nét` : `${stTrad || '?'} nét`;
      } else {
        charHtml = `<div class="rad-tile-char">${escapeHtml(rTrad)}</div>`;
        const sharedVars = Array.from(new Set([...vSimp, ...vTrad])).filter((v) => v !== rTrad);
        if (sharedVars.length > 0) {
          variantsHtml = `<div class="rad-tile-variants">${escapeHtml(sharedVars.slice(0, 3).join(' · '))}</div>`;
        }
        strokeText = `${stTrad || '?'} nét`;
      }
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `rad-tile${rad.has_simp_diff ? ' rad-tile-diff' : ''}`;
    btn.title = `#${rad.no || ''} ${rad.hv || ''} (${rSimp !== rTrad ? `${rSimp} / ${rTrad}` : rTrad}) — ${rad.vi || ''}`;
    btn.innerHTML = `
      ${charHtml}
      ${variantsHtml}
      <div class="rad-tile-hv vp-sinovi">${escapeHtml(rad.hv || '')}</div>
      <div class="rad-tile-vi">${escapeHtml(rad.vi || '')}</div>
      <div class="rad-tile-st">${escapeHtml(strokeText)}</div>
    `;
    btn.addEventListener('click', () => selectRadicalInModal(rad));
    grid.appendChild(btn);
  });
}

function selectRadicalInModal(radOrChar, radHv = '') {
  let radObj = null;
  let radChar = '';
  if (radOrChar && typeof radOrChar === 'object') {
    radObj = radOrChar;
    radChar = String(radObj.r || radObj.r_trad || radObj.r_simp || '').trim();
  } else {
    radChar = String(radOrChar || '').trim();
    const allRads = getRadicalsList().radicals || [];
    radObj = allRads.find(
      (item) =>
        item.r === radChar ||
        item.r_trad === radChar ||
        item.r_simp === radChar ||
        (Array.isArray(item.variants_simp) && item.variants_simp.includes(radChar)) ||
        (Array.isArray(item.variants_trad) && item.variants_trad.includes(radChar))
    ) || null;
  }

  const hv = radHv || radObj?.hv || '';
  const words = searchByRadical(radChar, 60);
  const displayLabel = formatRadicalDisplayTitle(radObj, radChar);
  $('radicalGrid')?.classList.add('hidden');
  $('radicalResultsBox')?.classList.remove('hidden');
  if ($('radicalResultsTitle')) {
    $('radicalResultsTitle').textContent = `Bộ ${hv ? `${hv} ` : ''}${displayLabel} (${words.length} từ/chữ)`;
  }

  const list = $('radicalResultsList');
  if (!list) return;
  list.innerHTML = '';
  if (words.length === 0) {
    list.innerHTML = '<p class="muted-sm">Chưa tìm thấy chữ nào khớp bộ thủ này trong từ điển cục bộ.</p>';
    return;
  }
  words.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-word-card';
    btn.style.maxWidth = 'none';
    btn.innerHTML = `
      <div class="mwc-py vp-pinyin">${escapeHtml(item.py || '')} ${item.hsk ? `• ${escapeHtml(item.hsk)}` : ''}</div>
      <div class="mwc-hanzi">${renderCnHtml(item.w, { tradText: item.tr || '' })}</div>
      ${item.hv ? `<div class="mwc-hv vp-sinovi">${escapeHtml(item.hv)}</div>` : ''}
      <div class="mwc-vi vp-vi">${escapeHtml(item.vi || '')}</div>
    `;
    btn.addEventListener('click', () => {
      closeModal('radicalsModal');
      openWordDetail(item.w);
    });
    list.appendChild(btn);
  });
}

function loadHandwritingModalText(rawText) {
  const chars = extractHanziChars(rawText);
  state.hwModalChars = chars.length > 0 ? chars : ['肚'];
  state.hwModalCharIdx = 0;

  const pills = $('hwModalCharPills');
  pills.innerHTML = '';
  state.hwModalChars.forEach((ch, idx) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `c-pill${idx === 0 ? ' active' : ''}`;
    b.textContent = ch;
    b.addEventListener('click', () => {
      state.hwModalCharIdx = idx;
      pills.querySelectorAll('.c-pill').forEach((el, ei) => el.classList.toggle('active', ei === idx));
      mountHandwritingModalChar();
    });
    pills.appendChild(b);
  });
  mountHandwritingModalChar();
}

function mountHandwritingModalChar() {
  const ch = state.hwModalChars[state.hwModalCharIdx] || '肚';
  if (!state.hwModalBoard) {
    state.hwModalBoard = new WritingBoardController(
      $('hwModalBoard'),
      $('hwModalStatus'),
      (summary) => {
        if (summary?.mode === 'freehand') {
          renderWritingScoreCard($('hwModalScoreCard'), summary);
        }
        showToast(`Viết xong chữ "${summary.char}" (${summary.score}/100 điểm)!`);
        recordTodayActivity('writing', false);
      },
      { practiceMode: 'freehand' }
    );
  }
  $('hwModalScoreCard')?.classList.add('hidden');
  syncWritingModeControls('modal', state.hwModalBoard.getPracticeMode());
  state.hwModalBoard.mountChar(ch, { showOutline: true, startQuiz: true });
}

function openPronounceModal(wordObj) {
  const raw = typeof wordObj === 'string' ? { w: wordObj } : (wordObj || {});
  const hanzi = String(raw.w || raw.hanzi || raw.hanzi_key || '').trim();
  if (!hanzi) return;
  const py = raw.py || raw.pinyin || '';
  const hv = raw.hv || raw.sino_vi || '';
  const vi = cleanDictGlossNatural(raw.vi || raw.meaning_vi || raw.pos_defs?.[0]?.items?.[0]?.vi || '');

  setCnElement($('pronWord'), hanzi, raw.tr || raw.traditional || '');
  const parts = [];
  if (py) parts.push(`<span class="vp-pinyin">[${escapeHtml(py)}]</span>`);
  if (hv) parts.push(`<span class="vp-sinovi">[${escapeHtml(hv)}]</span>`);
  $('pronPinyin').innerHTML = parts.join(' ');
  $('pronResultBox').classList.add('hidden');
  $('pronResultBox').textContent = '';

  if (state.modalPronounceStudio) {
    state.modalPronounceStudio.refreshNotebookWords();
    state.modalPronounceStudio.setTargetWord({ hanzi, pinyin: py, meaning_vi: vi });
  }
  openModal('pronounceModal');
}

/* ==========================================================================
   TAB 2: TRANSLATOR & FREE-FORM AI TUTOR
   ========================================================================== */
function extractChineseWordChipsLocal(zhText, maxChips = 10) {
  const raw = String(zhText || '').trim();
  if (!raw || !HANZI_ANY_RE.test(raw)) return [];
  const chips = [];
  const seen = new Set();
  let i = 0;
  while (i < raw.length && chips.length < maxChips) {
    if (!HANZI_ANY_RE.test(raw[i])) {
      i += 1;
      continue;
    }
    let matched = null;
    const lim = Math.min(4, raw.length - i);
    for (let len = lim; len >= 1; len -= 1) {
      const sub = raw.slice(i, i + len);
      const entry = getIndexEntrySync(sub);
      if (entry && entry.w) {
        matched = { len, entry };
        break;
      }
    }
    if (matched) {
      if (!seen.has(matched.entry.w) && (matched.entry.w.length >= 2 || matched.entry.vi)) {
        seen.add(matched.entry.w);
        chips.push({
          w: matched.entry.w,
          py: matched.entry.py || '',
          vi: cleanDictGlossNatural(matched.entry.vi || '').split(/[;；]/)[0] || '',
        });
      }
      i += matched.len;
    } else {
      i += 1;
    }
  }
  return chips;
}

function renderChineseNaturalAuditCard(mountEl, audit, improvements = []) {
  if (!mountEl || !audit) return;
  const meta = getNaturalnessBadgeInfo(audit);
  const items = [];
  if (Array.isArray(improvements) && improvements.length > 0) {
    items.push(...improvements.map((s) => `✨ ${s}`));
  }
  if (Array.isArray(audit.issues) && audit.issues.length > 0) {
    items.push(...audit.issues);
  }
  mountEl.innerHTML = `
    <div class="auto-tr-diff" style="margin-top:10px;">
      <div class="auto-tr-diff-head">
        <span>Văn Phong Tự Nhiên (Tiếng Trung)</span>
        <span class="auto-tr-badge ${meta.tone === 'good' ? 'is-natural' : meta.tone === 'ok' ? '' : 'is-formal'}">
          ${escapeHtml(meta.icon)} ${escapeHtml(meta.grade)} · Mùi AI ${meta.aiRiskScore}/100 · Dễ hiểu ${meta.readabilityScore}/100
        </span>
      </div>
      ${items.length ? `<div class="muted-sm" style="margin:0;">${items.slice(0, 3).map((x) => `<div>• ${escapeHtml(x)}</div>`).join('')}</div>` : ''}
    </div>
  `;
}

async function handleRunTranslate() {
  const text = ($('transInput')?.value || '').trim();
  if (!text) {
    showToast('Chị hãy nhập câu tiếng Việt hoặc tiếng Trung cần dịch nhé.');
    return;
  }
  const btn = $('btnRunTranslate');
  btn.disabled = true;
  btn.textContent = 'Đang dịch...';

  try {
    const dirMap = { auto: 'auto', vi2zh: 'vi-zh', zh2vi: 'zh-vi' };
    const applyNaturalStyle = $('chkTransNaturalStyle') ? Boolean($('chkTransNaturalStyle').checked) : true;
    const style = $('transChineseStyle')?.value === 'formal' ? 'formal' : 'natural';
    const directionOpt = dirMap[state.transDirection] || 'auto';

    // 100% Automatic 0-API-Key Bidirectional Translation + VanPhongTuNhien (ZH <-> VI)
    const autoRes = await autoTranslateText(text, {
      direction: directionOpt,
      style,
      applyNaturalStyle,
      workerBaseUrl: state.trafficWorkerUrl || '',
    });

    if (!autoRes || !autoRes.ok) {
      throw new Error(autoRes?.error || 'Không thể dịch nội dung lúc này.');
    }

    const finalText = autoRes.translation || '';
    const rawText = autoRes.raw_translation || '';
    const direction = autoRes.direction || (HANZI_ANY_RE.test(finalText) ? 'vi-zh' : 'zh-vi');
    const chineseSide = direction === 'vi-zh' ? finalText : text;

    state.lastTransText = finalText;
    state.lastTransChinese = chineseSide;
    $('transResultCard').classList.remove('hidden');

    const badgeEl = $('transSourceBadge');
    if (badgeEl) {
      badgeEl.textContent = autoRes.mode_label || 'Dịch tự động + Văn Phong Tự Nhiên';
      badgeEl.className = `auto-tr-badge ${applyNaturalStyle ? 'is-natural' : ''}`;
    }

    const mainOut = $('transOutputMain');
    mainOut.classList.toggle('vp-vi', direction === 'zh-vi');
    if (HANZI_ANY_RE.test(finalText)) {
      setCnElement(mainOut, finalText);
    } else {
      mainOut.removeAttribute('data-cn-simp');
      mainOut.removeAttribute('data-cn-trad');
      mainOut.textContent = finalText || '(Không có bản dịch)';
    }

    $('transOutputPinyin').textContent = autoRes.pinyin || '';
    $('transOutputLiteral').textContent = '';

    const diffBox = $('transDiffBox');
    const hasDiff = Boolean(applyNaturalStyle && rawText && finalText && rawText.trim() !== finalText.trim());
    if (diffBox) {
      if (hasDiff) {
        const impList = Array.isArray(autoRes.improvements) ? autoRes.improvements : [];
        const diffViCls = direction === 'zh-vi' ? ' vp-vi' : '';
        diffBox.classList.remove('hidden');
        diffBox.innerHTML = `
          <div class="auto-tr-diff-head">
            <span>✨ So sánh Trước / Sau khi tinh chỉnh Văn Phong Tự Nhiên</span>
            <span class="auto-tr-badge is-natural">${direction === 'vi-zh' ? 'Việt → Trung' : 'Trung → Việt'}</span>
          </div>
          <div class="auto-tr-diff-grid">
            <div class="auto-tr-diff-col is-raw">
              <span class="auto-tr-diff-label">Bản dịch thô</span>
              <div class="${diffViCls.trim()}">${escapeHtml(rawText)}</div>
            </div>
            <div class="auto-tr-diff-col is-natural">
              <span class="auto-tr-diff-label">Sau khi làm tự nhiên</span>
              <div class="${diffViCls.trim()}">${escapeHtml(finalText)}</div>
            </div>
          </div>
          ${impList.length ? `<div class="muted-sm vp-vi" style="margin:0;">${impList.slice(0, 3).map((it) => `• ${escapeHtml(it)}`).join('<br>')}</div>` : ''}
        `;
      } else {
        diffBox.classList.add('hidden');
        diffBox.innerHTML = '';
      }
    }

    const noteEl = $('transOutputNote');
    if (noteEl) {
      const impSummary = Array.isArray(autoRes.improvements) && autoRes.improvements.length > 0
        ? `Tinh chỉnh tự nhiên: ${autoRes.improvements[0]}`
        : '';
      noteEl.textContent = impSummary;
    }

    // Mount VanPhongTuNhien naturalness audit widget for BOTH ZH->VI and VI->ZH
    const vpMount = $('transVanPhongMount');
    if (vpMount) {
      if (direction === 'zh-vi' && finalText) {
        renderVanPhongWidget(vpMount, finalText, {
          compact: false,
          showIssues: true,
          showPreview: true,
          onPolished(polished) {
            state.lastTransText = polished;
            $('transOutputMain').textContent = polished;
            showToast('✨ Đã chuẩn hóa bản dịch sang Văn Phong Tự Nhiên!');
          },
        });
      } else if (direction === 'vi-zh' && finalText) {
        const zhAudit = autoRes.natural_audit || auditChineseNaturalness(finalText);
        renderChineseNaturalAuditCard(vpMount, zhAudit, autoRes.improvements);
      } else {
        vpMount.textContent = '';
      }
    }

    // Extract clickable HanCidian dictionary word chips from the Chinese side (0-Token)
    const chipsWrap = $('transWordChips');
    chipsWrap.innerHTML = '';
    const keyWords = extractChineseWordChipsLocal(chineseSide, 10);
    keyWords.forEach((kw) => {
      const btnChip = document.createElement('button');
      btnChip.type = 'button';
      btnChip.className = 'trans-word-chip';
      btnChip.innerHTML = `<strong>${renderCnHtml(kw.w)}</strong> <span>${kw.py ? `<span class="vp-pinyin">${escapeHtml(kw.py)}</span>` : ''}${kw.vi ? ` — <span class="vp-vi">${escapeHtml(kw.vi)}</span>` : ''}</span>`;
      btnChip.addEventListener('click', () => openWordDetail(kw.w, { returnTab: 'translate' }));
      chipsWrap.appendChild(btnChip);
    });
  } catch (err) {
    showToast('Lỗi dịch: ' + (err?.message || String(err)));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Dịch ngay ✨';
  }
}

async function handleAskTutor() {
  const inputEl = $('tutorAskInput');
  const q = (inputEl?.value || '').trim();
  if (!q) return;
  inputEl.value = '';

  const logEl = $('tutorChatLog');
  const userBubble = document.createElement('div');
  userBubble.className = 'bubble user';
  userBubble.textContent = q;
  logEl.appendChild(userBubble);
  logEl.scrollTop = logEl.scrollHeight;

  const btn = $('btnAskTutor');
  btn.disabled = true;
  try {
    const res = await askTutorOrTranslate({
      mode: 'ask',
      text: q,
      vocabContext: activeNotebookWords().slice(0, 15),
      settings: state.settings,
    });

    const aiBubble = document.createElement('div');
    aiBubble.className = 'bubble ai';

    let ansEl = null;
    if (res.answer_vi) {
      ansEl = document.createElement('div');
      ansEl.className = 'bubble-vi';
      ansEl.textContent = res.answer_vi;
      aiBubble.appendChild(ansEl);
    }
    if (res.summary_cn) {
      const cn = document.createElement('div');
      cn.className = 'bubble-cn';
      cn.style.marginTop = '6px';
      setCnElement(cn, res.summary_cn);
      aiBubble.appendChild(cn);
      if (res.summary_pinyin) {
        const py = document.createElement('div');
        py.className = 'bubble-py vp-pinyin';
        py.textContent = res.summary_pinyin;
        aiBubble.appendChild(py);
      }
      const spk = document.createElement('button');
      spk.type = 'button';
      spk.className = 'btn btn-surface-sm';
      spk.style.marginTop = '6px';
      spk.textContent = '🔊 Nghe câu chuẩn';
      spk.addEventListener('click', () => speakChinese(res.summary_cn, 0.9));
      aiBubble.appendChild(spk);
    }
    if (Array.isArray(res.examples) && res.examples.length > 0) {
      const exBox = document.createElement('div');
      exBox.className = 'ex-list';
      res.examples.forEach((ex) => {
        const row = document.createElement('div');
        row.className = 'ex-row';
        row.innerHTML = `<div class="ex-cn-line"><button type="button" class="ex-spk-btn">🔊</button><span>${renderCnHtml(ex.cn)}</span></div><div class="ex-py vp-pinyin">${escapeHtml(ex.py || '')}</div><div class="ex-vi vp-vi">${escapeHtml(ex.vi || '')}</div>`;
        row.querySelector('.ex-spk-btn').addEventListener('click', () => speakChinese(ex.cn, 0.9));
        exBox.appendChild(row);
      });
      aiBubble.appendChild(exBox);
    }
    if (Array.isArray(res.key_words) && res.key_words.length > 0) {
      const chipWrap = document.createElement('div');
      chipWrap.className = 'word-chips-wrap';
      chipWrap.style.marginTop = '8px';
      res.key_words.forEach((kw) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'trans-word-chip';
        b.innerHTML = `<strong>${renderCnHtml(kw.w)}</strong> <span class="vp-vi">${escapeHtml(kw.vi || kw.py || '')}</span>`;
        b.addEventListener('click', () => openWordDetail(kw.w, { returnTab: 'translate' }));
        chipWrap.appendChild(b);
      });
      aiBubble.appendChild(chipWrap);
    }
    if (res.tips_vi) {
      const tip = document.createElement('div');
      tip.className = 'bubble-fb';
      tip.textContent = `💡 ${res.tips_vi}`;
      aiBubble.appendChild(tip);
    }
    if (ansEl && res.answer_vi) {
      attachVanPhongAuditBadge(
        aiBubble,
        () => ansEl.textContent || '',
        (polished) => {
          ansEl.textContent = polished;
          showToast('✨ Đã chuẩn hóa câu trả lời Gia sư AI sang Văn Phong Tự Nhiên!');
        }
      );
    }

    logEl.appendChild(aiBubble);
    logEl.scrollTop = logEl.scrollHeight;
  } catch (err) {
    showToast('Lỗi hỏi Gia sư AI: ' + (err?.message || String(err)));
  } finally {
    btn.disabled = false;
  }
}

/* ==========================================================================
   TAB 3: AI HOMEWORK STUDIO (PRE-BUILT 7 TOPICS + PER-WORD PICKER + WORD ORDER)
   ========================================================================== */
function hydrateHomeworkTopics() {
  const sel = $('hwTopicSelect');
  if (sel) {
    sel.innerHTML = '';
    CULTURAL_TOPICS.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.icon || '🌏'} ${t.label}`;
      sel.appendChild(opt);
    });
  }

  const shelf = $('hwTopicShelf');
  if (shelf) {
    shelf.innerHTML = '';
    CULTURAL_TOPICS.filter((t) => t.id !== 'custom').forEach((t) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `hw-topic-pill${t.id === state.activeHwTopicId ? ' active' : ''}`;
      pill.dataset.hwTopic = t.id;
      pill.innerHTML = `<span>${escapeHtml(t.icon || '🌏')}</span><span>${escapeHtml(t.label)}</span>`;
      pill.title = t.description_vi || t.label;
      pill.addEventListener('click', () => {
        if ($('hwTopicSelect')) $('hwTopicSelect').value = t.id;
        $('hwCustomTopicWrap')?.classList.add('hidden');
        loadPrebuiltHomeworkInstant(t.id);
      });
      shelf.appendChild(pill);
    });
    shelf.scrollLeft = 0;
  }
}

function syncHwTopicShelfActive(topicId) {
  state.activeHwTopicId = topicId;
  document.querySelectorAll('#hwTopicShelf .hw-topic-pill').forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.hwTopic === topicId);
  });
}

function renderHwWordPicker() {
  const listEl = $('hwWordPickerList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const combined = [];
  const seen = new Set();

  // 1. User's alibaba notebook words first
  activeNotebookWords().slice(0, 12).forEach((w) => {
    const key = String(w.hanzi || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    combined.push({ w: key, py: w.pinyin || '', vi: w.meaning_vi || '', fromAlibaba: true });
  });

  // 2. Curated showcase words (14)
  getCuratedShowcaseWords(14).forEach((w) => {
    const key = String(w.w || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    combined.push({ w: key, py: w.py || '', vi: w.vi || '', fromAlibaba: false });
  });

  combined.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hw-word-pill${item.fromAlibaba ? ' from-alibaba' : ''}`;
    const rawShort = String(item.vi || '')
      .split(/[;；(（]/)[0]
      .replace(/[()（）\[\]]/g, '')
      .trim();
    const shortBase = rawShort.length > 22 && rawShort.includes(',')
      ? rawShort.split(',')[0].trim()
      : rawShort;
    const shortMeaning = shortBase.length > 22
      ? `${shortBase.slice(0, 21).trim()}…`
      : shortBase;
    btn.innerHTML = `<strong>${renderCnHtml(item.w)}</strong><span class="vp-vi">${escapeHtml(shortMeaning || item.py || 'Luyện ngay')}</span>`;
    btn.title = `Mở trọn bộ bài tập A–Z cho từ "${item.w}"`;
    btn.addEventListener('click', () =>
      openWordDetail(item.w, { returnTab: 'homework', initialSubtab: 'practice' })
    );
    listEl.appendChild(btn);
  });
}

function renderHwCurriculumBanner(difficultyStr, pack = null) {
  const banner = $('hwCurriculumBanner');
  if (!banner) return;
  const levelStr = difficultyStr || pack?.hsk_level_used || pack?.difficulty || $('hwDifficultySelect')?.value || 'HSK 3-4';
  const cur = getCurriculumForLevel(levelStr);
  const forcePy = Boolean(pack?.force_show_pinyin ?? cur.forceShowPinyin);
  const types = Array.isArray(cur.recommended_exercise_types) ? cur.recommended_exercise_types : [];
  const sampleRadicals = cur.band === 'hsk1-2'
    ? SIMPLE_HSK12_RADICALS.slice(0, 12).map((r) => `${r.display} (${r.han_viet})`).join(' · ')
    : '';

  banner.innerHTML = `
    <div class="hsk-roadmap-head">
      <h3 class="hsk-roadmap-title">🧭 Lộ trình ${escapeHtml(cur.label)} (${escapeHtml(cur.cefr_approx)} · ~${formatNumberVi(cur.vocab_target)} từ)</h3>
      <span class="hsk-roadmap-pill ${forcePy ? 'is-pinyin-on' : ''}">
        ${forcePy ? '📌 Pinyin bắt buộc bật (HSK 1–2)' : '🎯 Luyện đọc trực tiếp chữ Hán'}
      </span>
    </div>
    <p class="hsk-roadmap-desc"><strong>${escapeHtml(cur.stage_name_vi)}</strong> — ${escapeHtml(cur.study_tips_vi)}</p>
    <div class="hsk-roadmap-pills">
      ${types.map((t) => `<span class="hsk-roadmap-pill" title="${escapeHtml(t.description_vi || '')}">✓ ${escapeHtml(t.label_vi)}</span>`).join('')}
    </div>
    ${sampleRadicals ? `<div class="hsk-roadmap-radicals"><strong>🧩 50 bộ thủ đơn giản HSK 1–2:</strong> <span>${escapeHtml(sampleRadicals)}…</span></div>` : ''}
  `;
}

function renderActiveHomeworkPack(pack, { badgeText = '', noticeText = '' } = {}) {
  if (!pack) return;
  state.homeworkPack = pack;

  if ($('hwNotice') && noticeText) {
    $('hwNotice').textContent = noticeText;
    $('hwNotice').classList.remove('hidden');
  }
  if ($('hwStatusBadge') && badgeText) {
    $('hwStatusBadge').textContent = badgeText;
  }
  const metaEl = $('hwDynamicMeta');
  if (metaEl) {
    metaEl.textContent =
      pack.source_mix_label ||
      `Đề ${pack.seed_code || '#0000'} · ${pack.hsk_level_used || pack.difficulty || 'HSK 3-4'}`;
  }

  renderHwCurriculumBanner(pack.hsk_level_used || pack.difficulty || $('hwDifficultySelect')?.value, pack);

  const ws = $('hwWorkspace');
  if (ws) {
    ws.classList.remove('hidden');
    ws.classList.add('v3-practice-scope', 'exam-pure-cn');
    ws.setAttribute('data-exercise-scope', '1');
    ws.setAttribute('data-exam-locked', '1');
  }
  syncExercisePinyinScopes();

  const allowPinyin = Boolean(
    pack.force_show_pinyin || isHsk12LevelLabel(pack.hsk_level_used || pack.difficulty)
  );

  renderHomeworkMcSection(pack.mc_quizzes || [], allowPinyin);
  renderHomeworkTransSection(pack.vi_to_zh_tasks || [], allowPinyin);
  renderWordOrderPuzzleList($('hwWordOrderList'), pack.word_order_puzzles || [], {
    scoreEl: $('hwWordOrderScore'),
    activityTag: 'homework_word_order',
    allowPinyin,
  });
  renderHomeworkCultureSection(pack.cultural_reading || null, allowPinyin);
}

function resolveHwSourceMode(rawVal) {
  const v = String(rawVal || 'notebook').trim().toLowerCase();
  if (v === 'topic' || v === 'culture') return 'topic';
  if (v === 'hsk' || v === 'level') return 'hsk';
  return 'notebook';
}

function loadPrebuiltHomeworkInstant(topicId = 'unique_china') {
  const safeTopic = CULTURAL_TOPICS.some((t) => t.id === topicId && t.id !== 'custom')
    ? topicId
    : 'unique_china';
  const sourceMode = resolveHwSourceMode($('hwSourceSelect')?.value);
  const difficulty = $('hwDifficultySelect')?.value || 'HSK 3-4';
  const words = sourceMode === 'notebook' ? activeNotebookWords() : [];

  const res = getPrebuiltHomeworkPack({
    words,
    sourceMode,
    topic: safeTopic,
    difficulty,
    seed: 0,
  });

  if ($('hwTopicSelect')) $('hwTopicSelect').value = safeTopic;
  syncHwTopicShelfActive(safeTopic);
  renderActiveHomeworkPack(res.pack || res, {
    badgeText: 'Có sẵn 0ms • Làm ngay',
    noticeText: res.notice || 'Bộ bài tập văn hóa đã sẵn sàng làm ngay!',
  });
}

async function handleGenerateHomework() {
  const btn = $('btnGenerateHomework') || $('btnBuildHomework');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang soạn bộ đề mới...';
  }

  try {
    homeworkSeed += 1;
    const sourceMode = resolveHwSourceMode($('hwSourceSelect')?.value);
    const topic = $('hwTopicSelect')?.value || CULTURAL_TOPICS[0]?.id || 'unique_china';
    const customTopic = $('hwCustomTopic')?.value?.trim() || '';
    const difficulty = $('hwDifficultySelect')?.value || 'HSK 3-4';
    const words = sourceMode === 'notebook' ? activeNotebookWords() : [];

    const res = await generateHomeworkPack({
      words,
      sourceMode,
      topic,
      customTopic,
      difficulty,
      seed: homeworkSeed,
      settings: state.settings,
    });

    const pack = res.pack || res;
    syncHwTopicShelfActive(topic);
    renderActiveHomeworkPack(pack, {
      badgeText: res.source === 'gemini_live'
        ? `Gemini (${res.model}) · ${pack.seed_code || `#${String(homeworkSeed).padStart(4, '0')}`}`
        : `Đề động 0-Token · ${pack.hsk_level_used || difficulty}`,
      noticeText: res.notice || `Đã tạo xong ${pack.source_mix_label || 'bộ bài tập mới'}!`,
    });

    $('hwWorkspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Đã tạo bộ bài tập mới: ${pack.source_mix_label || pack.title || difficulty}`);
  } catch (err) {
    showToast('Lỗi tạo bài tập: ' + (err?.message || String(err)));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '✨ Tạo Bộ Bài Tập Về Nhà Đủ Dạng';
    }
  }
}

function renderHomeworkMcSection(quizzes, allowPinyin = false) {
  const listEl = $('hwMcList');
  listEl.innerHTML = '';
  state.hwMcScore = { correct: 0, total: quizzes.length, answered: new Set() };
  $('hwMcScore').textContent = `0 / ${quizzes.length} đúng`;

  const PURE_CN_STEM_TYPES = new Set([
    'fill_blank',
    'measure_word',
    'synonym',
    'context_usage',
    'ba_bei_complement',
    'conjunction_pair',
    'near_synonym',
    'idiom_context',
    'bingju_correction',
  ]);

  quizzes.forEach((q, idx) => {
    const isToneQ = Boolean(q.pinyinRequired || q.type === 'pinyin_tone' || q.type === 'tone_pinyin');
    const qAllowPy = Boolean(allowPinyin || isToneQ);
    const hasPureCnStem = Boolean(q.sentence_cn && HANZI_ANY_RE.test(q.sentence_cn) && PURE_CN_STEM_TYPES.has(q.type));

    const card = document.createElement('div');
    card.className = 'quiz-card';

    const qEl = document.createElement('div');
    qEl.className = 'quiz-q';
    if (hasPureCnStem) {
      qEl.textContent = `Câu ${idx + 1}`;
    } else if (q.type === 'meaning' && q.target_hanzi && HANZI_ANY_RE.test(q.target_hanzi)) {
      appendExamPureText(qEl, `Câu ${idx + 1}: ${q.target_hanzi}`, { allowPinyin: qAllowPy });
    } else {
      appendExamPureText(qEl, `Câu ${idx + 1}: ${q.question_vi || ''}`, { allowPinyin: qAllowPy });
    }
    card.appendChild(qEl);

    if (q.sentence_cn && (hasPureCnStem || HANZI_ANY_RE.test(q.sentence_cn))) {
      const sent = document.createElement('div');
      sent.className = 'quiz-sent';
      appendExamPureText(sent, q.sentence_cn, { allowPinyin: qAllowPy });
      card.appendChild(sent);
      if (allowPinyin && q.sentence_py) {
        const pyLine = document.createElement('div');
        pyLine.className = 'vp-pinyin vp-no-hide vp-pinyin-required';
        pyLine.textContent = q.sentence_py;
        card.appendChild(pyLine);
      }
    }

    const optsWrap = document.createElement('div');
    optsWrap.className = 'quiz-opts';
    const expEl = document.createElement('div');
    expEl.className = 'quiz-exp hidden';

    (q.options || []).forEach((optText) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quiz-opt';
      b.dataset.val = String(optText);
      const displayOpt = qAllowPy ? String(optText) : stripStructuredPinyinTokens(optText);
      appendExamPureText(b, displayOpt, { allowPinyin: qAllowPy });
      b.addEventListener('click', () => {
        if (state.hwMcScore.answered.has(idx)) return;
        state.hwMcScore.answered.add(idx);
        const ok = String(optText).trim() === String(q.answer).trim();
        if (ok) {
          b.classList.add('correct');
          state.hwMcScore.correct += 1;
          if (q.target_hanzi) applyWordReview(q.target_hanzi, 2);
        } else {
          b.classList.add('wrong');
          optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => {
            if (String(ob.dataset.val || ob.textContent).trim() === String(q.answer).trim()) ob.classList.add('correct');
          });
          if (q.target_hanzi) applyWordReview(q.target_hanzi, 0);
        }
        optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => { ob.disabled = true; });
        expEl.textContent = '';
        const cleanAns = qAllowPy ? String(q.answer || '') : stripStructuredPinyinTokens(q.answer || '');
        appendExamPureText(
          expEl,
          ok ? 'Chính xác!' : `Đáp án đúng: ${cleanAns}`,
          { allowPinyin: qAllowPy }
        );
        expEl.classList.remove('hidden');
        $('hwMcScore').textContent = `${state.hwMcScore.correct} / ${state.hwMcScore.total} đúng`;

        if (state.hwMcScore.answered.size === state.hwMcScore.total) {
          recordTodayActivity('homework_mc', true);
        }
      });
      optsWrap.appendChild(b);
    });

    card.appendChild(optsWrap);
    card.appendChild(expEl);
    listEl.appendChild(card);
  });
}

function renderHomeworkTransSection(tasks, allowPinyin = false) {
  const listEl = $('hwTransList');
  listEl.innerHTML = '';

  tasks.forEach((task, idx) => {
    const card = document.createElement('div');
    card.className = 'trans-task-card';

    const prompt = document.createElement('div');
    prompt.className = 'trans-task-prompt';
    appendExamPureText(prompt, `Câu ${idx + 1}: "${task.vietnamese_prompt || ''}"`, {
      allowPinyin: Boolean(allowPinyin),
      enableScriptSwitch: false,
    });
    card.appendChild(prompt);

    if (Array.isArray(task.required_words) && task.required_words.length > 0) {
      const reqRow = document.createElement('div');
      reqRow.className = 'req-words-row';
      reqRow.innerHTML = '<span class="muted-sm" style="margin:0;">Từ gợi ý:</span>';
      task.required_words.forEach((rw) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'req-pill';
        setCnElement(pill, rw);
        pill.addEventListener('click', () => openWordDetail(rw, { returnTab: 'homework' }));
        reqRow.appendChild(pill);
      });
      card.appendChild(reqRow);
    }

    if (allowPinyin && task.hint_pinyin) {
      const hint = document.createElement('div');
      hint.className = 'muted-sm';
      hint.innerHTML = `Pinyin: <span class="vp-pinyin vp-no-hide vp-pinyin-required">${escapeHtml(task.hint_pinyin)}</span>`;
      card.appendChild(hint);
    }

    const ta = document.createElement('textarea');
    ta.rows = 2;
    ta.placeholder = 'Gõ câu dịch tiếng Trung của chị hoặc bấm Micro để nói...';
    card.appendChild(ta);

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';

    const micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'btn btn-surface-sm';
    micBtn.textContent = '🎤 Nói tiếng Trung';
    let localMic = null;
    micBtn.addEventListener('click', () => {
      if (localMic) {
        localMic.stop();
        localMic = null;
        micBtn.textContent = '🎤 Nói tiếng Trung';
        return;
      }
      micBtn.textContent = '⏹ Đang nghe...';
      localMic = startChineseListening({
        onInterim: (t) => { ta.value = t; },
        onFinal: (t) => { ta.value = t; },
        onError: (msg) => showToast(msg),
        onEnd: () => {
          localMic = null;
          micBtn.textContent = '🎤 Nói tiếng Trung';
        },
      });
    });

    const gradeBtn = document.createElement('button');
    gradeBtn.type = 'button';
    gradeBtn.className = 'btn btn-indigo-sm';
    gradeBtn.textContent = '✨ Gemini chấm bài dịch';

    const refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'btn btn-surface-sm';
    refBtn.textContent = 'Xem câu mẫu';

    const resultBox = document.createElement('div');
    resultBox.className = 'grade-result hidden';

    refBtn.addEventListener('click', () => {
      resultBox.classList.remove('hidden');
      resultBox.innerHTML = '';

      const refLine = document.createElement('div');
      refLine.innerHTML = `<strong>Câu tham khảo:</strong> ${renderCnHtml(task.reference_cn || '')}`;
      resultBox.appendChild(refLine);

      if (allowPinyin && task.reference_pinyin) {
        const pyDiv = document.createElement('div');
        pyDiv.className = 'ex-py vp-pinyin vp-no-hide vp-pinyin-required';
        pyDiv.style.paddingLeft = '0';
        pyDiv.textContent = task.reference_pinyin;
        resultBox.appendChild(pyDiv);
      }
      if (task.grammar_note_vi) {
        const noteDiv = document.createElement('div');
        noteDiv.className = 'muted-sm';
        appendAppStructuredText(noteDiv, task.grammar_note_vi, { enableScriptSwitch: true });
        resultBox.appendChild(noteDiv);
      }
    });

    gradeBtn.addEventListener('click', async () => {
      const userAns = ta.value.trim();
      if (!userAns) {
        showToast('Chị hãy nhập hoặc nói câu dịch tiếng Trung trước khi chấm nhé.');
        return;
      }
      gradeBtn.disabled = true;
      gradeBtn.textContent = 'Đang chấm bài...';
      try {
        const res = await gradeTranslationWithGemini({
          vietnamesePrompt: task.vietnamese_prompt,
          requiredWords: task.required_words || [],
          userAnswerCn: userAns,
          referenceCn: task.reference_cn || '',
          settings: state.settings,
        });

        resultBox.classList.remove('hidden');
        resultBox.innerHTML = `
          <div class="grade-score">Điểm: ${escapeHtml(res.score_10)}/10</div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <strong>Câu tự nhiên chuẩn bản xứ:</strong>
            <span>${renderCnHtml(res.natural_cn || '')}</span>
            <button type="button" class="ex-spk-btn" title="Nghe câu chuẩn">🔊</button>
          </div>
          ${res.natural_pinyin ? `<div class="ex-py vp-pinyin" style="padding-left:0;margin-bottom:4px;">${escapeHtml(res.natural_pinyin)}</div>` : ''}
          <div class="hw-grade-fb" style="margin-bottom:4px;"><strong>Nhận xét ngữ pháp:</strong> </div>
          <div style="color:var(--indigo-text);font-weight:600;">${escapeHtml(res.encouragement_vi || '')}</div>
        `;
        const fbNode = resultBox.querySelector('.hw-grade-fb');
        if (fbNode) appendAppStructuredText(fbNode, res.grammar_feedback_vi || '', { enableScriptSwitch: true });
        resultBox.querySelector('.ex-spk-btn')?.addEventListener('click', () => speakChinese(res.natural_cn, 0.9));
        recordTodayActivity('homework_translation', false);
      } catch (err) {
        showToast('Lỗi chấm bài dịch: ' + (err?.message || String(err)));
      } finally {
        gradeBtn.disabled = false;
        gradeBtn.textContent = '✨ Gemini chấm bài dịch';
      }
    });

    btnRow.appendChild(micBtn);
    btnRow.appendChild(gradeBtn);
    btnRow.appendChild(refBtn);
    card.appendChild(btnRow);
    card.appendChild(resultBox);
    listEl.appendChild(card);
  });
}

function buildInteractivePassageFragment(passageCn, highlightedWords) {
  const frag = document.createDocumentFragment();
  const words = Array.from(new Set((highlightedWords || []).filter(Boolean)))
    .sort((a, b) => b.length - a.length);

  if (words.length === 0) {
    const span = document.createElement('span');
    setCnElement(span, passageCn || '');
    frag.appendChild(span);
    return frag;
  }

  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'g');
  const parts = String(passageCn || '').split(re);

  parts.forEach((part) => {
    if (!part) return;
    if (words.includes(part)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'passage-hl-btn';
      setCnElement(btn, part);
      btn.title = `Bấm để tra từ điển HanCidian: ${part}`;
      btn.addEventListener('click', () => openWordDetail(part, { returnTab: 'homework' }));
      frag.appendChild(btn);
    } else if (HANZI_ANY_RE.test(part)) {
      const span = document.createElement('span');
      setCnElement(span, part);
      frag.appendChild(span);
    } else {
      frag.appendChild(document.createTextNode(part));
    }
  });
  return frag;
}

function renderHomeworkCultureSection(reading, allowPinyin = false) {
  if (!reading) return;
  $('hwCultureRegion').textContent = `🌏 ${reading.region_tag || 'VĂN HÓA ĐỘC LẠ'}`;
  setCnElement($('hwCultureTitleCn'), reading.title_cn || '阅读理解');

  // Pure-Chinese Lock: NEVER show Vietnamese title/translation of reading passage inside exercises
  const titleViEl = $('hwCultureTitleVi');
  if (titleViEl) {
    titleViEl.textContent = '';
    titleViEl.classList.add('hidden');
  }

  const cnBox = $('hwCulturePassageCn');
  cnBox.innerHTML = '';
  cnBox.appendChild(buildInteractivePassageFragment(reading.passage_cn, reading.highlighted_words));

  // Pinyin ONLY for HSK 1-2, locked visible; hidden completely for HSK 3+
  const pyBox = $('hwCulturePassagePy');
  if (pyBox) {
    if (allowPinyin && reading.passage_pinyin) {
      pyBox.textContent = reading.passage_pinyin;
      pyBox.className = 'culture-passage-py vp-pinyin vp-no-hide vp-pinyin-required';
    } else {
      pyBox.textContent = '';
      pyBox.classList.add('hidden');
    }
  }
  $('btnToggleCulturePinyin')?.classList.add('hidden');

  const viBox = $('hwCulturePassageVi');
  if (viBox) {
    viBox.textContent = '';
    viBox.classList.add('hidden');
  }
  $('btnToggleCultureVi')?.classList.add('hidden');

  const cultureVpMount = $('hwCultureVanPhongMount');
  if (cultureVpMount) {
    cultureVpMount.textContent = '';
  }

  // Reading Comprehension MC Questions (strip Pinyin unless HSK 1-2)
  const mcList = $('hwCultureMcList');
  mcList.innerHTML = '';
  const mcs = Array.isArray(reading.mc_questions) ? reading.mc_questions : [];
  state.hwCultureScore = { correct: 0, total: mcs.length, answered: new Set() };

  mcs.forEach((q, idx) => {
    const card = document.createElement('div');
    card.className = 'quiz-card';
    const qEl = document.createElement('div');
    qEl.className = 'quiz-q';
    appendExamPureText(qEl, `Đọc hiểu ${idx + 1}: ${q.question_vi || ''}`, { allowPinyin });
    card.appendChild(qEl);

    const optsWrap = document.createElement('div');
    optsWrap.className = 'quiz-opts';
    const expEl = document.createElement('div');
    expEl.className = 'quiz-exp hidden';

    (q.options || []).forEach((optText) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quiz-opt';
      b.dataset.val = String(optText);
      appendExamPureText(b, String(optText), { allowPinyin });
      b.addEventListener('click', () => {
        if (state.hwCultureScore.answered.has(idx)) return;
        state.hwCultureScore.answered.add(idx);
        const ok = String(optText).trim() === String(q.answer).trim();
        if (ok) {
          b.classList.add('correct');
          state.hwCultureScore.correct += 1;
        } else {
          b.classList.add('wrong');
          optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => {
            if (String(ob.dataset.val || ob.textContent).trim() === String(q.answer).trim()) ob.classList.add('correct');
          });
        }
        optsWrap.querySelectorAll('.quiz-opt').forEach((ob) => { ob.disabled = true; });
        expEl.textContent = '';
        appendExamPureText(
          expEl,
          ok ? 'Chính xác!' : `Đáp án đúng: ${q.answer}`,
          { allowPinyin }
        );
        expEl.classList.remove('hidden');

        if (state.hwCultureScore.answered.size === state.hwCultureScore.total) {
          recordTodayActivity('cultural_reading', true);
        }
      });
      optsWrap.appendChild(b);
    });

    card.appendChild(optsWrap);
    card.appendChild(expEl);
    mcList.appendChild(card);
  });

  // Cultural Essay Question
  const essayBox = $('hwCultureEssayBox');
  if (reading.essay_question_vi) {
    essayBox.classList.remove('hidden');
    $('hwCultureEssayQ').textContent = reading.essay_question_vi;
    $('hwCultureEssayHint').textContent = reading.essay_hint_vi || '';
    $('hwCultureEssayInput').value = '';
    $('hwCultureEssayResult').classList.add('hidden');
  } else {
    essayBox.classList.add('hidden');
  }
}

/* ==========================================================================
   SRS UPDATE + PRESERVED v1.1.0 4-SKILL STUDY & HANZII NOTEBOOK ALIBABA
   ========================================================================== */
function switchSkill(skillName) {
  document.querySelectorAll('.skill-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.skill === skillName);
  });
  document.querySelectorAll('.skill-pane').forEach((p) => {
    p.classList.toggle('active', p.id === `skill-${skillName}`);
  });
  if (skillName !== 'speaking') {
    state.studyPronounceStudio?.stop?.();
  }
  if (skillName === 'writing') {
    mountCurrentWritingChar();
  }
  if (skillName === 'speaking') {
    state.studyPronounceStudio?.refreshNotebookWords?.();
  }
}

async function applyWordReview(hanziKey, rating) {
  const rawKey = String(hanziKey || '').trim();
  const simpKey = toSimplified(rawKey) || rawKey;
  const idx = state.vocab.findIndex(
    (w) => w.hanzi_key === simpKey || w.hanzi === simpKey || w.hanzi_key === rawKey || w.hanzi === rawKey
  );
  if (idx < 0) return;
  const updated = reviewWord(state.vocab[idx], rating, Date.now());
  state.vocab[idx] = updated;
  saveLocalVocab(state.vocab);
  refreshHeaderAndStats();

  if (state.settings.bridgeUrl) {
    pushReviewsToCloud([updated], null, state.settings).catch(() => {});
  }
}

function decodeFileBytesSmart(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function stageCsvTextForPreview(rawText, sourceLabel = 'hanzii_csv_upload') {
  const parsed = parseImportPayload(rawText, {
    notebook: state.settings.notebook || DEFAULT_NOTEBOOK,
    source: sourceLabel,
  });

  if (parsed.entries.length === 0) {
    showToast('Chưa đọc được từ tiếng Trung nào từ tệp này. Kiểm tra lại tệp CSV Hanzii nhé!');
    return;
  }

  const existingKeys = new Set(activeNotebookWords().map((w) => w.hanzi_key));
  const newCount = parsed.entries.filter((e) => !existingKeys.has(e.hanzi_key)).length;
  const dupCount = parsed.entries.length - newCount;

  state.pendingCsvEntries = parsed.entries;
  state.pendingCsvSource = sourceLabel;

  $('csvPreviewSummary').textContent =
    `Đã đọc ${parsed.entries.length} từ (${newCount} từ mới, ${dupCount} từ cập nhật/trùng) • Định dạng: ${parsed.detected_format}`;

  const ul = $('csvPreviewList');
  ul.innerHTML = '';
  parsed.entries.slice(0, 8).forEach((w) => {
    const li = document.createElement('li');
    const left = document.createElement('strong');
    left.textContent = w.hanzi + (w.pinyin ? ` (${w.pinyin})` : '');
    const right = document.createElement('span');
    right.textContent = w.meaning_vi || '(chưa có nghĩa)';
    li.appendChild(left);
    li.appendChild(right);
    ul.appendChild(li);
  });
  if (parsed.entries.length > 8) {
    const more = document.createElement('li');
    more.textContent = `... và ${parsed.entries.length - 8} từ khác sẵn sàng chuyển đổi`;
    ul.appendChild(more);
  }
  $('csvPreviewBox').classList.remove('hidden');
  showToast(`Đã đọc xong ${parsed.entries.length} từ từ tệp Hanzii — bấm "Convert lên Web & Đồng bộ ngay"!`);
}

async function handleCsvFileSelected(file) {
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const text = decodeFileBytesSmart(buf);
    stageCsvTextForPreview(text, `hanzii_csv:${file.name}`);
  } catch (err) {
    showToast('Lỗi đọc tệp CSV: ' + (err?.message || String(err)));
  }
}

async function confirmCsvConvertAndSync() {
  if (!state.pendingCsvEntries.length) return;
  const btn = $('btnConfirmCsvConvert');
  btn.disabled = true;
  btn.textContent = 'Đang chuyển đổi & đồng bộ...';
  try {
    const res = await upsertWordsEverywhere(state.pendingCsvEntries, state.settings, state.pendingCsvSource);
    if (res.local.ok) {
      state.vocab = res.local.merged;
      state.pendingCsvEntries = [];
      state.page = 1;
      $('csvPreviewBox').classList.add('hidden');
      if ($('bulkImportText')) $('bulkImportText').value = '';
      if ($('notebookUpdatedLabel')) {
        $('notebookUpdatedLabel').textContent = `Cập nhật ${new Date().toLocaleDateString('vi-VN')}`;
      }
      refreshHeaderAndStats();
      refreshNotebookStudioSafe();
      renderVocabList();
      const cloudMsg = res.cloud?.ok
        ? ' + đã tự đồng bộ đám mây thành công!'
        : ' (đã lưu trên web).';
      showToast(
        `Nhập thành công! Thêm mới: ${res.local.stats.added}, cập nhật: ${res.local.stats.updated}, tổng sổ: ${res.local.stats.total_active} từ${cloudMsg}`
      );
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Nhập lên Web & Đồng bộ ngay';
  }
}

function getFilteredVocab() {
  const query = ($('vocabSearchInput')?.value || '').trim().toLowerCase();
  const filter = state.vocabFilter || 'all';
  const nowMs = Date.now();

  return activeNotebookWords().filter((w) => {
    if (filter !== 'all' && classifyWordBucket(w, nowMs) !== filter) return false;
    if (!query) return true;
    return (
      w.hanzi.toLowerCase().includes(query) ||
      (w.pinyin || '').toLowerCase().includes(query) ||
      (w.pinyin_plain || '').toLowerCase().includes(query) ||
      (w.sino_vi || '').toLowerCase().includes(query) ||
      (w.meaning_vi || '').toLowerCase().includes(query)
    );
  });
}

function stopAutoplay() {
  if (state.autoplayTimer) {
    clearTimeout(state.autoplayTimer);
    state.autoplayTimer = null;
  }
  state.autoplayIndex = -1;
  document.querySelectorAll('.hz-card.playing').forEach((el) => el.classList.remove('playing'));
  const btn = $('btnAutoplayPage');
  if (btn) btn.textContent = '🔊 Phát tự động';
  cancelSpeech();
}

function toggleAutoplayCurrentPage() {
  if (state.autoplayIndex >= 0) {
    stopAutoplay();
    return;
  }
  const cards = Array.from(document.querySelectorAll('#vocabTableList .hz-card'));
  if (!cards.length) {
    showToast('Trang hiện tại chưa có từ để phát.');
    return;
  }
  const btn = $('btnAutoplayPage');
  if (btn) btn.textContent = '⏹ Dừng phát tự động';

  const playNext = (idx) => {
    document.querySelectorAll('.hz-card.playing').forEach((el) => el.classList.remove('playing'));
    if (idx >= cards.length) {
      stopAutoplay();
      return;
    }
    state.autoplayIndex = idx;
    const card = cards[idx];
    card.classList.add('playing');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const hanzi = card.dataset.hanzi || '';
    speakChinese(hanzi, 0.9);
    state.autoplayTimer = setTimeout(() => playNext(idx + 1), 2200);
  };
  playNext(0);
}

function renderVocabList() {
  stopAutoplay();
  const listEl = $('vocabTableList');
  if (!listEl) return;
  listEl.innerHTML = '';
  listEl.classList.toggle('list-mode', state.viewMode === 'list');

  const allFiltered = getFilteredVocab();
  const totalPages = Math.max(1, Math.ceil(allFiltered.length / PAGE_SIZE));
  state.page = Math.max(1, Math.min(state.page, totalPages));

  const start = (state.page - 1) * PAGE_SIZE;
  const pageWords = allFiltered.slice(start, start + PAGE_SIZE);

  $('pagerInfo').textContent = `Trang ${state.page} / ${totalPages}`;
  $('btnPagePrev').disabled = state.page <= 1;
  $('btnPageNext').disabled = state.page >= totalPages;
  $('vocabPaginationBar').classList.toggle('hidden', allFiltered.length === 0);

  if (pageWords.length === 0) {
    if (activeNotebookWords().length > 0) {
      listEl.innerHTML = '<p class="muted-sm" style="grid-column:1/-1;text-align:center;padding:18px;">Không tìm thấy từ vựng khớp từ khóa hoặc bộ lọc hiện tại.</p>';
    }
    return;
  }

  const nowMs = Date.now();
  const bucketLabels = {
    NEW_RECENT: { text: 'Mới thêm', cls: 'pill-jade' },
    WEAK_OR_LAPSED: { text: 'Hay quên', cls: 'pill-warn' },
    DUE_NOW: { text: 'Đến hạn ôn', cls: 'pill-ink' },
    MAINTENANCE: { text: 'Đã thuộc', cls: 'pill-indigo' },
  };

  pageWords.forEach((w) => {
    const b = classifyWordBucket(w, nowMs);
    const meta = bucketLabels[b] || bucketLabels.NEW_RECENT;
    const card = document.createElement('article');
    card.className = 'hz-card';
    card.dataset.hanzi = w.hanzi;

    const thumb = document.createElement('div');
    thumb.className = 'hz-thumb';
    thumb.title = 'Xem chi tiết từ điển HanCidian';
    thumb.addEventListener('click', () => openWordDetail(w.hanzi, { returnTab: 'notebook' }));
    const thumbChar = document.createElement('div');
    thumbChar.className = 'hz-thumb-char';
    const thumbSimp = w.hanzi.length <= 2 ? w.hanzi : w.hanzi.slice(0, 2);
    const thumbTrad = w.traditional ? (w.traditional.length <= 2 ? w.traditional : w.traditional.slice(0, 2)) : '';
    setCnElement(thumbChar, thumbSimp, thumbTrad);
    const bar = document.createElement('div');
    bar.className = 'hz-thumb-bar';
    const fill = document.createElement('span');
    fill.style.width = `${w.mastery_score || 0}%`;
    bar.appendChild(fill);
    thumb.appendChild(thumbChar);
    thumb.appendChild(bar);

    const body = document.createElement('div');
    body.className = 'hz-body';

    const head = document.createElement('div');
    head.className = 'hz-head';
    const wordEl = document.createElement('div');
    wordEl.className = 'hz-word';
    setCnElement(wordEl, w.hanzi, w.traditional || '');
    wordEl.title = 'Bấm để tra chi tiết HanCidian';
    wordEl.addEventListener('click', () => openWordDetail(w.hanzi, { returnTab: 'notebook' }));

    const spkBtn = document.createElement('button');
    spkBtn.type = 'button';
    spkBtn.className = 'hz-speaker';
    spkBtn.textContent = '🔊 Nghe';
    spkBtn.addEventListener('click', () => speakChinese(w.hanzi, 0.9));
    head.appendChild(wordEl);
    head.appendChild(spkBtn);

    const pyLine = document.createElement('div');
    pyLine.className = 'hz-py-line';
    if (w.pinyin) {
      const pySpan = document.createElement('span');
      pySpan.className = 'vp-pinyin';
      pySpan.textContent = w.pinyin;
      pyLine.appendChild(pySpan);
    }
    if (w.sino_vi) {
      const sinoSpan = document.createElement('span');
      sinoSpan.className = 'hz-sino vp-sinovi';
      sinoSpan.textContent = `[${w.sino_vi}]`;
      pyLine.appendChild(sinoSpan);
    }

    const meanEl = document.createElement('div');
    meanEl.className = 'hz-meaning vp-vi';
    meanEl.textContent = w.meaning_vi || '(Chưa có nghĩa tiếng Việt)';

    body.appendChild(head);
    if (w.pinyin || w.sino_vi) body.appendChild(pyLine);
    body.appendChild(meanEl);

    if (w.example_cn) {
      const exEl = document.createElement('div');
      exEl.className = 'hz-example';
      const exCnSpan = document.createElement('span');
      setCnElement(exCnSpan, w.example_cn);
      exEl.appendChild(exCnSpan);
      if (w.example_vi) {
        const sep = document.createTextNode(' — ');
        const exViSpan = document.createElement('span');
        exViSpan.className = 'vp-vi';
        exViSpan.textContent = w.example_vi;
        exEl.appendChild(sep);
        exEl.appendChild(exViSpan);
      }
      body.appendChild(exEl);
    }

    const foot = document.createElement('div');
    foot.className = 'hz-foot';
    const tag = document.createElement('span');
    tag.className = `pill ${meta.cls}`;
    tag.textContent = `${meta.text} • ${w.mastery_score || 0}%`;

    const rightBtns = document.createElement('div');
    rightBtns.style.display = 'flex';
    rightBtns.style.gap = '6px';

    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.className = 'hz-mini-btn';
    detailBtn.textContent = 'Chi tiết';
    detailBtn.addEventListener('click', () => openWordDetail(w.hanzi, { returnTab: 'notebook' }));

    const writeBtn = document.createElement('button');
    writeBtn.type = 'button';
    writeBtn.className = 'hz-mini-btn';
    writeBtn.textContent = 'Tập viết >';
    writeBtn.addEventListener('click', () => {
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
      switchStudySubpane('skills4');
      switchSkill('writing');
      renderWritingChars();
      mountCurrentWritingChar();
    });

    rightBtns.appendChild(detailBtn);
    rightBtns.appendChild(writeBtn);
    foot.appendChild(tag);
    foot.appendChild(rightBtns);
    body.appendChild(foot);

    card.appendChild(thumb);
    card.appendChild(body);
    listEl.appendChild(card);
  });
}

/* ---------------- 4-SKILL STUDY WORKSPACE (PURE-CHINESE LOCKED) ---------------- */
function renderQuiz() {
  const ws = $('exerciseWorkspace');
  if (ws) {
    ws.classList.add('v3-practice-scope', 'exam-pure-cn');
    ws.setAttribute('data-exam-locked', '1');
  }
  const ex = state.exercises;
  const listEl = $('quizList');
  listEl.innerHTML = '';
  const quizzes = ex?.vocab_quizzes || [];
  state.quizScore = { correct: 0, total: quizzes.length, answered: new Set() };
  $('exTitle').textContent = ex?.title || 'Bài tập Từ vựng';
  $('exFocusSummary').textContent = ex?.focus_summary || '';
  $('quizScoreBadge').textContent = `0 / ${quizzes.length} đúng`;

  if (quizzes.length === 0) {
    listEl.innerHTML = '<p class="muted-sm">Chưa có câu hỏi trắc nghiệm. Hãy bấm "Ra bài tập ngay".</p>';
    return;
  }

  quizzes.forEach((q, idx) => {
    const isToneQ = Boolean(q.pinyinRequired || q.type === 'pinyin_tone' || q.type === 'tone_pinyin');
    const qAllowPy = Boolean(isToneQ || isWordHsk12(q.target_hanzi) || isHsk12LevelLabel(q.hsk || ex?.source_notebook_id));
    const card = document.createElement('div');
    card.className = 'quiz-card';

    const qHeadRow = document.createElement('div');
    qHeadRow.style.display = 'flex';
    qHeadRow.style.alignItems = 'center';
    qHeadRow.style.gap = '10px';
    qHeadRow.style.marginBottom = '6px';

    if (q.target_hanzi && HANZI_ANY_RE.test(q.target_hanzi)) {
      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'nb-list-thumb-wrap';
      const thumbImg = document.createElement('img');
      thumbImg.className = 'nb-list-thumb';
      const dictVi = q.meaning_vi || getIndexEntrySync(q.target_hanzi)?.vi || '';
      attachR2WebpImg(thumbImg, q.target_hanzi, {
        alt: '',
        vi: dictVi,
        lazy: true,
        hideTarget: thumbWrap,
      });
      thumbWrap.appendChild(thumbImg);
      qHeadRow.appendChild(thumbWrap);
    }

    const qTitle = document.createElement('div');
    qTitle.className = 'quiz-q';
    qTitle.style.marginBottom = '0';
    const hasCnSentence = Boolean(q.sentence_cn && HANZI_ANY_RE.test(q.sentence_cn));
    if (hasCnSentence && (q.type === 'fill_blank' || q.type === 'context_usage' || q.type === 'measure_word' || q.type === 'synonym')) {
      qTitle.textContent = `Câu ${idx + 1}`;
    } else if (q.target_hanzi && HANZI_ANY_RE.test(q.target_hanzi) && q.type !== 'vi_to_zh') {
      appendExamPureText(qTitle, `Câu ${idx + 1}: ${q.target_hanzi}`, { allowPinyin: qAllowPy });
    } else {
      appendExamPureText(qTitle, `Câu ${idx + 1}: ${q.question_vi || q.target_hanzi || ''}`, { allowPinyin: qAllowPy });
    }
    qHeadRow.appendChild(qTitle);
    card.appendChild(qHeadRow);

    if (hasCnSentence) {
      const sent = document.createElement('div');
      sent.className = 'quiz-sent';
      appendExamPureText(sent, q.sentence_cn, { allowPinyin: qAllowPy });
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
      btn.dataset.val = String(optText);
      const displayOpt = qAllowPy ? String(optText) : stripStructuredPinyinTokens(optText);
      appendExamPureText(btn, displayOpt, { allowPinyin: qAllowPy });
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
            if (String(b.dataset.val || b.textContent).trim() === String(q.answer).trim()) b.classList.add('correct');
          });
          applyWordReview(q.target_hanzi, 0);
        }
        optsWrap.querySelectorAll('.quiz-opt').forEach((b) => { b.disabled = true; });
        expEl.textContent = '';
        const cleanAns = qAllowPy ? String(q.answer || '') : stripStructuredPinyinTokens(q.answer || '');
        appendExamPureText(
          expEl,
          isCorrect ? 'Chính xác!' : `Đáp án đúng: ${cleanAns}`,
          { allowPinyin: qAllowPy }
        );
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
          recordTodayActivity('vocab_quiz', false);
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

function syncFlashcardImageToggleUI() {
  const mediaWrap = $('fcMediaWrap');
  const toggleBtn = $('btnFcToggleImg');
  if (mediaWrap) {
    mediaWrap.classList.toggle('hidden', !state.fcShowImage);
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', state.fcShowImage ? 'true' : 'false');
    toggleBtn.textContent = state.fcShowImage ? '🖼️ Ẩn ảnh' : '🖼️ Hiện ảnh';
  }
}

function renderFlashcard() {
  const pool = getFlashcardPool();
  if (pool.length === 0) {
    $('fcCounter').textContent = '0 / 0';
    $('fcHanzi').textContent = '—';
    $('fcMediaWrap')?.classList.add('hidden');
    return;
  }
  state.fcIndex = ((state.fcIndex % pool.length) + pool.length) % pool.length;
  const item = pool[state.fcIndex];
  state.fcFlipped = false;

  // Clear any stale click-to-peek reveal flags so hidden Pinyin/Vietnamese stays hidden on new cards
  ['fcPinyin', 'fcMeaning', 'fcMnemonic'].forEach((id) => {
    const node = $(id);
    if (!node) return;
    node.classList.remove('vp-peeked');
    node.removeAttribute('data-vp-peeked');
  });

  // Update real Cloudflare R2 photo for flashcard (gracefully hides container on 404, no fake SVG)
  const fcImg = $('fcWebpImg');
  if (fcImg) {
    attachR2WebpImg(fcImg, item.target_hanzi, {
      alt: item.target_hanzi || '',
      vi: item.meaning_vi || '',
      lazy: false,
      hideTarget: $('fcMediaWrap'),
    });
  }
  if (!state.fcShowImage) {
    syncFlashcardImageToggleUI();
  }

  $('fcCounter').textContent = `${state.fcIndex + 1} / ${pool.length}`;
  setCnElement($('fcHanzi'), item.target_hanzi);
  $('fcPinyin').textContent = item.pinyin || '';
  $('fcMeaning').textContent = item.meaning_vi || '(Chưa có nghĩa)';
  const mnEl = $('fcMnemonic');
  if (mnEl) {
    mnEl.classList.add('vp-vi');
    mnEl.textContent = '';
    appendAppStructuredText(mnEl, item.mnemonic_vi || '', { enableScriptSwitch: true });
  }
  $('fcBack').classList.add('hidden');
}

function flipFlashcard(e) {
  if (e) {
    if (e.__vpPeekHandled) return;
    const peekTarget = e.target?.closest?.('.vp-pinyin, .vp-vi, .vp-sinovi');
    if (peekTarget) {
      const prefs = getDisplayPrefs();
      const isPyHidden = peekTarget.classList.contains('vp-pinyin') && (prefs.hidePinyin || prefs.hideExercisePinyin);
      const isViHidden = peekTarget.classList.contains('vp-vi') && prefs.hideVietnamese;
      const isSvHidden = peekTarget.classList.contains('vp-sinovi') && prefs.hideSinoVi;
      if (isPyHidden || isViHidden || isSvHidden) {
        return;
      }
    }
  }
  state.fcFlipped = !state.fcFlipped;
  $('fcBack').classList.toggle('hidden', !state.fcFlipped);
}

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
    setCnElement(btn, t.target_hanzi);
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

  const mode = getDisplayPrefs().scriptMode;
  const infoEl = $('writingWordInfo');
  if (infoEl) {
    infoEl.textContent = '';
    const hzSpan = document.createElement('span');
    setCnElement(hzSpan, task.target_hanzi);
    infoEl.appendChild(hzSpan);
    if (task.pinyin) {
      infoEl.appendChild(document.createTextNode(' • '));
      const pySpan = document.createElement('span');
      pySpan.className = 'vp-pinyin';
      pySpan.textContent = task.pinyin;
      infoEl.appendChild(pySpan);
    }
  }
  const promptEl = $('writingPromptText');
  if (promptEl) {
    promptEl.classList.add('vp-vi');
    promptEl.textContent = '';
    const rawPrompt = task.prompt_vi || `${task.meaning_vi || ''}${task.pinyin ? ` ({{py:${task.pinyin}}})` : ''}`;
    appendAppStructuredText(promptEl, rawPrompt, { enableScriptSwitch: true });
  }

  const chars = extractHanziCharsForScript(task.target_hanzi, mode, '', toTraditional);
  if (state.writingCharIdx >= chars.length) state.writingCharIdx = 0;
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
  const mode = getDisplayPrefs().scriptMode;
  const chars = extractHanziCharsForScript(task.target_hanzi, mode, '', toTraditional);
  const ch = chars[state.writingCharIdx] || chars[0] || '';
  if (!state.writingBoard) {
    state.writingBoard = new WritingBoardController(
      $('hanziBoard'),
      $('writingStatus'),
      (summary) => {
        if (summary?.mode === 'freehand') {
          renderWritingScoreCard($('writingScoreCard'), summary);
        }
        showToast(`Viết xong chữ "${summary.char}" (${summary.score}/100 điểm)!`);
        if (summary.score >= 80) applyWordReview(task.target_hanzi, 2);
        recordTodayActivity('writing', false);
      },
      { scriptMode: mode, practiceMode: 'freehand' }
    );
  }
  $('writingScoreCard')?.classList.add('hidden');
  syncWritingModeControls('study', state.writingBoard.getPracticeMode());
  state.writingBoard.mountChar(ch, { showOutline: true, startQuiz: true, scriptMode: mode });
}

function renderSpeakingSetup() {
  const rp = state.exercises?.speaking_roleplay;
  const scenEl = $('speakingScenario');
  const twEl = $('speakingTargetWords');
  const logEl = $('speakingChatLog');
  twEl.innerHTML = '';
  logEl.innerHTML = '';

  if (state.studyPronounceStudio) {
    state.studyPronounceStudio.refreshNotebookWords();
    const firstNb = activeNotebookWords()[0];
    if (firstNb) {
      state.studyPronounceStudio.setTargetWord({
        hanzi: firstNb.hanzi,
        pinyin: firstNb.pinyin || '',
        meaning_vi: firstNb.meaning_vi || '',
      });
    }
  }

  if (!rp) {
    scenEl.classList.add('vp-vi');
    scenEl.textContent = 'Bấm "Ra bài tập ngay" để tạo tình huống luyện hội thoại nâng cao cùng AI.';
    return;
  }

  scenEl.classList.add('vp-vi');
  scenEl.textContent = `Tình huống: ${rp.scenario_vi || 'Hội thoại thực tế từ Sổ tay'}`;
  (rp.target_words || []).forEach((w) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'w-pill';
    pill.innerHTML = `${renderCnHtml(w)} 🔊`;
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
    if (HANZI_ANY_RE.test(msg.cn || '')) setCnElement(cn, msg.cn);
    else cn.textContent = msg.cn;
    div.appendChild(cn);
  } else {
    const cn = document.createElement('div');
    cn.className = 'bubble-cn';
    if (HANZI_ANY_RE.test(msg.cn || '')) setCnElement(cn, msg.cn);
    else cn.textContent = msg.cn || '';
    div.appendChild(cn);

    if (msg.pinyin) {
      const py = document.createElement('div');
      py.className = 'bubble-py vp-pinyin';
      py.textContent = msg.pinyin;
      div.appendChild(py);
    }
    if (msg.vi) {
      const vi = document.createElement('div');
      vi.className = 'bubble-vi vp-vi';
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
    hearBtn.className = 'btn btn-surface-sm';
    hearBtn.style.marginTop = '6px';
    hearBtn.textContent = '🔊 Nghe giọng đọc';
    hearBtn.addEventListener('click', () => speakChinese(msg.cn, Number($('speechRateSelect').value)));
    div.appendChild(hearBtn);
  }

  logEl.appendChild(div);
  logEl.scrollTop = logEl.scrollHeight;
}

async function handleGenerateExercises(targetSkill = 'vocab') {
  const words = activeNotebookWords();
  if (words.length === 0) {
    showToast('Sổ tay chưa có từ nào — bạn hãy nhập tệp CSV từ vựng hoặc nạp 8 từ mẫu nhé!');
    return;
  }

  const btn = $('btnGenerateExercises');
  btn.disabled = true;
  btn.textContent = 'Đang tạo bài tập...';
  refreshHeaderAndStats();

  try {
    const res = await generateStudyExercises(state.bundle, state.settings);
    state.exercises = {
      ...res.exercises,
      source_notebook_id: 'my_notebook',
      word_signature: computePersonalNotebookSignature(words),
    };
    saveLastExercises(state.exercises);

    const notice = $('studyNotice');
    notice.textContent = res.notice;
    notice.classList.remove('hidden');

    $('exerciseWorkspace').classList.remove('hidden');
    renderQuiz();
    renderFlashcard();
    renderWritingSetup();
    renderSpeakingSetup();
    switchSkill(targetSkill);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ra bài tập ngay';
  }
}

/* ==========================================================================
   SETTINGS HYDRATION, VERSION BADGE & STARTER WORDS
   ========================================================================== */
function updateSettingsSheetPreview(rawAccountName) {
  const preview = $('cfgSheetTabPreview');
  if (!preview) return;
  const clean = String(rawAccountName || '').trim();
  preview.textContent = clean
    ? `☁️ Đồng bộ đám mây theo tài khoản: ${clean}`
    : '☁️ Đồng bộ đám mây tự động';
}

function hydrateSettingsForm() {
  const identity = getOrCreateUserIdentity();
  const savedEmail = getSavedUserEmail();
  const appCfg = state.appearance || loadAppearanceV6();
  const voicePrefs = getVoicePrefs();
  if ($('cfgUserName')) $('cfgUserName').value = resolveDisplayUserName(state.profile.name);
  if ($('cfgUserAvatar')) $('cfgUserAvatar').value = state.profile.avatar || '🥑';
  if ($('cfgTheme')) $('cfgTheme').value = state.profile.theme || 'dark';
  if ($('cfgBgTheme')) $('cfgBgTheme').value = appCfg.bgTheme || 'tet2027';
  if ($('cfgBgBrightnessRange')) $('cfgBgBrightnessRange').value = String(appCfg.bgBrightness ?? 92);
  if ($('cfgBgBrightnessVal')) $('cfgBgBrightnessVal').textContent = `${appCfg.bgBrightness ?? 92}%`;
  if ($('cfgVoiceGender')) $('cfgVoiceGender').value = voicePrefs.gender || 'female';
  if ($('cfgUserAccountInput')) $('cfgUserAccountInput').value = savedEmail || identity.accountName || '';
  updateSettingsSheetPreview(savedEmail || identity.accountName || '');

  if ($('cfgReminderEnabled')) $('cfgReminderEnabled').value = String(Boolean(state.reminder.enabled));
  if ($('cfgReminderTime')) $('cfgReminderTime').value = state.reminder.time || '20:00';
  if ($('cfgReminderLabel')) $('cfgReminderLabel').value = resolveReminderLabel(state.reminder.label);

  if ($('cfgGeminiKey')) $('cfgGeminiKey').value = state.settings.geminiApiKey || '';
  if ($('cfgGeminiModel')) $('cfgGeminiModel').value = state.settings.geminiModel || 'gemini-2.5-flash';
  if ($('cfgBatchSize')) $('cfgBatchSize').value = String(state.settings.batchSize || 12);
  if ($('cfgBridgeUrl')) $('cfgBridgeUrl').value = state.settings.bridgeUrl || '';
  if ($('cfgTrafficWorkerUrl')) $('cfgTrafficWorkerUrl').value = state.trafficWorkerUrl || '';
  if ($('cfgBridgePin')) $('cfgBridgePin').value = state.settings.bridgePin || '';
  if ($('cfgNotebook')) {
    $('cfgNotebook').value = normalizeNotebookName(state.settings.notebook || DEFAULT_NOTEBOOK, { forDisplay: true });
  }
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
    // keep static v8.0.0 fallback badge
  }
}

async function loadStarterDemoWords() {
  const res = await upsertWordsEverywhere(STARTER_ALIBABA_WORDS, state.settings, 'starter_demo');
  if (res.local.ok) {
    state.vocab = res.local.merged;
    state.page = 1;
    refreshHeaderAndStats();
    refreshNotebookStudioSafe();
    renderVocabList();
    showToast(`Đã nạp ${res.local.stats.added} từ mẫu Kinh doanh vào Sổ tay!`);
  }
}

/* ==========================================================================
   BIND ALL EVENTS
   ========================================================================== */
function bindEvents() {
  // Unlock shared mobile <audio> element on first user gesture so async Cloudflare MP3 never blocks
  const onFirstAudioGesture = () => {
    unlockMobileAudio();
  };
  document.addEventListener('pointerdown', onFirstAudioGesture, { once: true, passive: true });
  document.addEventListener('click', onFirstAudioGesture, { once: true, passive: true });

  // Home Quick Create Notebook CTA
  $('btnHomeCreateNotebook')?.addEventListener('click', openHomeCreateNotebookFlow);

  // Primary 5-Tab Navigation (Desktop + Mobile)
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab === 'dict' && state.activeTab === 'dict') {
        showDictHomeView();
      } else {
        switchTab(tab);
      }
    });
  });

  $('btnBrandHome')?.addEventListener('click', () => {
    switchTab('dict');
    showDictHomeView();
  });

  // Settings Modal triggers
  const openSettings = () => {
    hydrateSettingsForm();
    openModal('settingsModal');
  };
  $('btnOpenSettings')?.addEventListener('click', openSettings);
  $('btnHomeSettings')?.addEventListener('click', openSettings);
  $('btnHomeReminder')?.addEventListener('click', openSettings);
  $('btnStudyReminderCfg')?.addEventListener('click', openSettings);

  // 1-Tap Dark/Light Theme & Tết 2027 Background Toggles
  $('btnThemeQuickToggle')?.addEventListener('click', () => {
    const nextTheme = state.profile.theme === 'light' ? 'dark' : 'light';
    state.profile = saveUserProfile({ theme: nextTheme });
    applyProfileAndTheme();
    if ($('cfgTheme')) $('cfgTheme').value = nextTheme;
    showToast(nextTheme === 'light' ? '☀️ Đã chuyển sang chế độ Sáng dịu mắt!' : '🌙 Đã chuyển sang chế độ Tối bảo vệ mắt!');
  });

  $('btnBgThemeToggle')?.addEventListener('click', () => {
    const curBg = state.appearance?.bgTheme === 'minimal' ? 'minimal' : 'tet2027';
    const nextBg = curBg === 'tet2027' ? 'minimal' : 'tet2027';
    state.appearance = saveAppearanceV6({ bgTheme: nextBg });
    applyProfileAndTheme();
    if ($('cfgBgTheme')) $('cfgBgTheme').value = nextBg;
    showToast(
      nextBg === 'tet2027'
        ? '🏮 Đã bật hình nền Tết Đinh Mùi 2027 dịu mắt!'
        : '🎨 Đã chuyển sang nền tối giản không họa tiết.'
    );
  });

  $('cfgBgBrightnessRange')?.addEventListener('input', (ev) => {
    const val = Math.max(60, Math.min(110, Math.round(Number(ev.target.value) || 92)));
    if ($('cfgBgBrightnessVal')) $('cfgBgBrightnessVal').textContent = `${val}%`;
    state.appearance = saveAppearanceV6({ bgBrightness: val });
    applyProfileAndTheme();
  });

  $('cfgBgTheme')?.addEventListener('change', (ev) => {
    const nextBg = ev.target.value === 'minimal' ? 'minimal' : 'tet2027';
    state.appearance = saveAppearanceV6({ bgTheme: nextBg });
    applyProfileAndTheme();
  });

  window.addEventListener(VOICE_PREFS_EVENT, (ev) => {
    const gender = ev?.detail?.gender || getVoicePrefs().gender;
    if ($('cfgVoiceGender')) $('cfgVoiceGender').value = gender;
  });

  // Edit profile name inline / modal
  $('btnEditProfile')?.addEventListener('click', () => {
    const nextName = window.prompt('Nhập tên hiển thị của bạn:', resolveDisplayUserName(state.profile.name));
    if (nextName && nextName.trim()) {
      state.profile = saveUserProfile({ name: nextName.trim() });
      applyProfileAndTheme();
      showToast(`Đã đổi tên hiển thị thành "${resolveDisplayUserName(state.profile.name)}"!`);
    }
  });

  // Close Modals (button, backdrop click, Escape)
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (ev) => {
      if (ev.target === bd) closeModal(bd.id);
    });
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => closeModal(m.id));
      hideAllAutocomplete();
    }
  });

  // Hide autocomplete on outside click
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.search-input-wrap') && !ev.target.closest('.detail-search-box')) {
      hideAllAutocomplete();
    }
  });

  // Home Search Input & Live Bilingual Autocomplete
  const homeInput = $('homeSearchInput');
  homeInput?.addEventListener('input', () => {
    const v = homeInput.value;
    $('btnHomeSearchClear')?.classList.toggle('hidden', !v);
    renderAutocomplete(v, $('homeAutocomplete'));
  });
  homeInput?.addEventListener('focus', () => {
    if (homeInput.value.trim()) renderAutocomplete(homeInput.value, $('homeAutocomplete'));
  });
  homeInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && homeInput.value.trim()) {
      ev.preventDefault();
      const first = searchBilingual(homeInput.value.trim(), state.searchMode, 1)[0];
      openWordDetail(first?.w || homeInput.value.trim());
    }
  });
  $('btnHomeSearchClear')?.addEventListener('click', () => {
    homeInput.value = '';
    $('btnHomeSearchClear').classList.add('hidden');
    hideAllAutocomplete();
    homeInput.focus();
  });

  // Detail Sticky Search Input & Autocomplete
  const detailInput = $('detailSearchInput');
  detailInput?.addEventListener('input', () => {
    renderAutocomplete(detailInput.value, $('detailAutocomplete'));
  });
  detailInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && detailInput.value.trim()) {
      ev.preventDefault();
      const first = searchBilingual(detailInput.value.trim(), state.searchMode, 1)[0];
      openWordDetail(first?.w || detailInput.value.trim(), { returnTab: state.detailReturnTab });
    }
  });
  $('btnDetailSearchClear')?.addEventListener('click', () => {
    detailInput.value = '';
    hideAllAutocomplete();
    detailInput.focus();
  });

  $('homeLangToggle')?.addEventListener('click', cycleSearchLangMode);
  $('detailLangToggle')?.addEventListener('click', cycleSearchLangMode);

  // 5 Quick Actions on Home Dashboard
  $('btnQuickCsv')?.addEventListener('click', () => {
    switchTab('notebook');
    setTimeout(() => $('csvQuickFileInput')?.click(), 120);
  });
  $('btnQuickVoice')?.addEventListener('click', () => {
    showToast('🎤 Đang nghe giọng nói tiếng Trung để tra từ...');
    startChineseListening({
      onInterim: (txt) => {
        if (homeInput) homeInput.value = txt;
        renderAutocomplete(txt, $('homeAutocomplete'));
      },
      onFinal: (txt) => {
        if (homeInput) homeInput.value = txt;
        const first = searchBilingual(txt, 'cn', 1)[0];
        if (first) openWordDetail(first.w);
        else renderAutocomplete(txt, $('homeAutocomplete'));
      },
      onError: (msg) => showToast(msg),
    });
  });
  $('btnQuickHandwrite')?.addEventListener('click', () => {
    openModal('handwritingModal');
    loadHandwritingModalText($('hwModalInput')?.value || '肚子');
  });
  $('btnQuickRadicals')?.addEventListener('click', () => {
    openModal('radicalsModal');
    renderRadicalsGrid();
  });
  $('btnQuickAlibaba')?.addEventListener('click', () => switchTab('notebook'));

  // Home Feature Highlight Banner + Restore Streak + Tiện ích (7 utility cards)
  $('btnBannerHsk600')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('hsk600');
  });
  $('btnBannerWordPractice')?.addEventListener('click', () => {
    openWordDetail(state.currentWord?.w || '肚子', { returnTab: 'dict', initialSubtab: 'practice' });
  });
  $('btnBannerCulture')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('catalog720k');
  });
  $('btnHomeOpenIdioms')?.addEventListener('click', openV8IdiomsExplorer);
  $('btnHomeOpenColloquial2027')?.addEventListener('click', openV8Colloquial2027Explorer);
  $('btnV8IdiomsBack')?.addEventListener('click', showDictHomeView);
  $('btnV8ColloquialBack')?.addEventListener('click', showDictHomeView);

  $('btnHomeRestoreStreak')?.addEventListener('click', () => {
    const res = restoreStreak();
    renderStreakUI();
    if (res.restored) {
      showToast(`↺ Đã khôi phục chuỗi ngày ${res.restored_date}! Chuỗi hiện tại: ${res.current_streak} ngày.`);
    } else {
      showToast(`Hôm qua đã có dấu học rồi! Chuỗi hiện tại: ${res.current_streak} ngày.`);
    }
  });

  $('utilHsk600')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('hsk600');
  });
  $('utilStudyTopics1600')?.addEventListener('click', () => {
    switchTab('study');
    switchStudySubpane('topics1600');
  });
  $('utilWordPractice')?.addEventListener('click', () => {
    openWordDetail(state.currentWord?.w || '肚子', { returnTab: 'dict', initialSubtab: 'practice' });
  });
  $('utilCultureTopics')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('dynamic');
    if (!state.homeworkPack) loadPrebuiltHomeworkInstant('unique_china');
  });
  $('utilRadicals')?.addEventListener('click', () => {
    openModal('radicalsModal');
    renderRadicalsGrid();
  });
  $('utilHandwriting')?.addEventListener('click', () => {
    openModal('handwritingModal');
    loadHandwritingModalText($('hwModalInput')?.value || '肚子');
  });
  $('utilTranslate')?.addEventListener('click', () => switchTab('translate'));
  $('utilImportCsv')?.addEventListener('click', () => {
    switchTab('notebook');
    setTimeout(() => $('csvQuickFileInput')?.click(), 120);
  });

  // Home Reminder Banner + Popular Word Chips + AI Lesson Cards + ICS
  $('btnReminderGoHomework')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('dynamic');
    if (!state.homeworkPack) loadPrebuiltHomeworkInstant('unique_china');
  });
  $('btnReminderDismiss')?.addEventListener('click', () => {
    $('homeReminderBanner')?.classList.add('hidden');
  });

  document.querySelectorAll('[data-lookup]').forEach((chip) => {
    chip.addEventListener('click', () => openWordDetail(chip.dataset.lookup));
  });

  $('cardAiHomework')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('dynamic');
    if (!state.homeworkPack) loadPrebuiltHomeworkInstant('unique_china');
  });
  $('cardAiAlibaba')?.addEventListener('click', () => {
    switchTab('study');
    switchStudySubpane('skills4');
  });

  $('btnQuickIcs')?.addEventListener('click', downloadReminderIcsFile);
  $('btnStudyDownloadIcs')?.addEventListener('click', downloadReminderIcsFile);
  $('btnModalDownloadIcs')?.addEventListener('click', downloadReminderIcsFile);

  // Word Detail View Controls
  $('btnDetailBack')?.addEventListener('click', () => {
    if (state.detailReturnTab && state.detailReturnTab !== 'dict') {
      const target = state.detailReturnTab;
      state.detailReturnTab = 'dict';
      state.detailReturnSubView = 'home';
      showDictHomeView();
      switchTab(target);
    } else if (state.detailReturnSubView === 'idioms') {
      state.detailReturnSubView = 'home';
      openV8IdiomsExplorer();
    } else if (state.detailReturnSubView === 'colloquial') {
      state.detailReturnSubView = 'home';
      openV8Colloquial2027Explorer();
    } else {
      showDictHomeView();
    }
  });

  document.querySelectorAll('.dsub-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchDetailSubtab(btn.dataset.dtab));
  });

  $('btnDetailAudio')?.addEventListener('click', () => {
    if (state.currentWord) speakChinese(state.currentWord.w, 0.88);
  });
  $('btnDetailBookmark')?.addEventListener('click', () => {
    if (state.currentWord) openSaveWordNoteModal(state.currentWord);
  });
  $('btnSaveWordConfirm')?.addEventListener('click', handleSaveWordModalConfirm);
  $('btnUpdateWordNote')?.addEventListener('click', handleUpdateWordNoteConfirm);
  $('btnUnsaveWordConfirm')?.addEventListener('click', handleUnsaveWordConfirm);
  $('btnTrafficCapRetry')?.addEventListener('click', () => {
    const snap = state.trafficGuardCtrl?.getSnapshot?.();
    if (snap && !snap.blocked) {
      renderTrafficSnapshot(snap);
    } else {
      window.location.reload();
    }
  });
  $('btnDetailAiEnrich')?.addEventListener('click', async () => {
    if (!state.currentWord) return;
    const btn = $('btnDetailAiEnrich');
    btn.disabled = true;
    btn.textContent = '✨ Đang phân tích...';
    try {
      const enriched = await enrichWordWithGemini(state.currentWord, state.settings);
      state.currentWord = enriched;
      renderWordDetail(enriched);
      showToast(`✨ Gemini đã làm giàu chi tiết cho "${enriched.w}"!`);
    } catch (err) {
      showToast(err?.message || String(err));
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI';
    }
  });

  $('btnDetailPronounce')?.addEventListener('click', () => {
    if (state.currentWord) openPronounceModal(state.currentWord);
  });
  $('btnDetailCulture')?.addEventListener('click', () => {
    if (!state.currentWord) return;
    switchDetailSubtab('vocab');
    const historyEl = $('detailHistoryCard');
    if (historyEl) {
      historyEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      historyEl.classList.remove('hc-history-highlight');
      void historyEl.offsetWidth;
      historyEl.classList.add('hc-history-highlight');
      setTimeout(() => historyEl.classList.remove('hc-history-highlight'), 1800);
    }
  });
  $('btnDetailJumpExamples')?.addEventListener('click', () => switchDetailSubtab('examples'));
  $('btnDetailJumpPractice')?.addEventListener('click', () => switchDetailSubtab('practice'));

  // Detail Personal Note submit
  $('detailNoteForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!state.currentWord) return;
    const txt = $('detailNoteInput').value.trim();
    if (!txt) return;
    addUserNote(state.currentWord.w, txt, resolveDisplayUserName(state.profile.name));
    $('detailNoteInput').value = '';
    renderDetailNotes(state.currentWord.w);
    showToast('Đã lưu ghi chú cá nhân cho từ này!');
  });

  // Detail Hanzi Writer controls (Freehand default + Guided mode)
  $('btnDetailHwModeFreehand')?.addEventListener('click', () => {
    state.detailWritingBoard?.setPracticeMode('freehand');
    syncWritingModeControls('detail', 'freehand');
    $('detailHwScoreCard')?.classList.add('hidden');
  });
  $('btnDetailHwModeGuided')?.addEventListener('click', () => {
    state.detailWritingBoard?.setPracticeMode('guided');
    syncWritingModeControls('detail', 'guided');
    $('detailHwScoreCard')?.classList.add('hidden');
  });
  $('btnDetailHwEvaluate')?.addEventListener('click', () => {
    const res = state.detailWritingBoard?.evaluateFreehand();
    if (res && !res.empty) {
      renderWritingScoreCard($('detailHwScoreCard'), res);
    }
  });
  $('btnDetailHwUndo')?.addEventListener('click', () => {
    state.detailWritingBoard?.undoStroke();
    $('detailHwScoreCard')?.classList.add('hidden');
  });
  $('btnDetailHwClear')?.addEventListener('click', () => {
    state.detailWritingBoard?.clearBoard();
    $('detailHwScoreCard')?.classList.add('hidden');
  });
  $('btnDetailHwAnimate')?.addEventListener('click', () => state.detailWritingBoard?.animate());
  $('btnDetailHwQuiz')?.addEventListener('click', () => state.detailWritingBoard?.startQuiz());
  $('btnDetailHwOutline')?.addEventListener('click', () => state.detailWritingBoard?.toggleOutline());
  $('btnDetailHwSpeak')?.addEventListener('click', () => {
    if (state.currentWord) speakChinese(state.currentWord.w, 0.85);
  });

  // Radicals Modal controls (Search + Simplified/Traditional Script Tabs + Stroke Filter)
  $('radicalSearchInput')?.addEventListener('input', renderRadicalsGrid);
  document.querySelectorAll('#radicalScriptFilter .f-pill').forEach((p) => {
    p.addEventListener('click', () => {
      state.radicalScriptFilter = p.dataset.radScript || 'both';
      document.querySelectorAll('#radicalScriptFilter .f-pill').forEach((x) => {
        const active = x === p;
        x.classList.toggle('active', active);
        x.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderRadicalsGrid();
    });
  });
  document.querySelectorAll('#radicalStrokeFilter .f-pill').forEach((p) => {
    p.addEventListener('click', () => {
      state.radicalStrokeFilter = p.dataset.strokes || 'all';
      document.querySelectorAll('#radicalStrokeFilter .f-pill').forEach((x) => x.classList.toggle('active', x === p));
      renderRadicalsGrid();
    });
  });
  $('btnClearRadicalSelect')?.addEventListener('click', renderRadicalsGrid);

  // Handwriting Modal controls (Freehand default + Guided mode)
  $('btnHwModalLoad')?.addEventListener('click', () => loadHandwritingModalText($('hwModalInput').value));
  $('btnHwModalLookup')?.addEventListener('click', () => {
    const val = $('hwModalInput').value.trim();
    if (!val) return;
    closeModal('handwritingModal');
    openWordDetail(val);
  });
  $('btnHwModeFreehand')?.addEventListener('click', () => {
    state.hwModalBoard?.setPracticeMode('freehand');
    syncWritingModeControls('modal', 'freehand');
    $('hwModalScoreCard')?.classList.add('hidden');
  });
  $('btnHwModeGuided')?.addEventListener('click', () => {
    state.hwModalBoard?.setPracticeMode('guided');
    syncWritingModeControls('modal', 'guided');
    $('hwModalScoreCard')?.classList.add('hidden');
  });
  $('btnHwModalEvaluate')?.addEventListener('click', () => {
    const res = state.hwModalBoard?.evaluateFreehand();
    if (res && !res.empty) {
      renderWritingScoreCard($('hwModalScoreCard'), res);
    }
  });
  $('btnHwModalUndo')?.addEventListener('click', () => {
    state.hwModalBoard?.undoStroke();
    $('hwModalScoreCard')?.classList.add('hidden');
  });
  $('btnHwModalClear')?.addEventListener('click', () => {
    state.hwModalBoard?.clearBoard();
    $('hwModalScoreCard')?.classList.add('hidden');
  });
  $('btnHwModalAnimate')?.addEventListener('click', () => state.hwModalBoard?.animate());
  $('btnHwModalQuiz')?.addEventListener('click', () => state.hwModalBoard?.startQuiz());
  $('btnHwModalOutline')?.addEventListener('click', () => state.hwModalBoard?.toggleOutline());

  // Pronunciation Modal controls
  $('btnPronListen')?.addEventListener('click', () => {
    if (state.currentWord) speakChinese(state.currentWord.w, 0.9);
  });
  $('btnPronSlow')?.addEventListener('click', () => {
    if (state.currentWord) speakChinese(state.currentWord.w, 0.68);
  });
  $('btnPronRecord')?.addEventListener('click', () => {
    if (!state.currentWord) return;
    const btn = $('btnPronRecord');
    const resBox = $('pronResultBox');
    if (state.pronMic) {
      state.pronMic.stop();
      state.pronMic = null;
      btn.textContent = '🎤 Bấm để đọc theo';
      return;
    }
    btn.textContent = '⏹ Đang nghe...';
    resBox.classList.remove('hidden');
    resBox.textContent = 'Hãy đọc rõ từ tiếng Trung trên màn hình...';
    state.pronMic = startChineseListening({
      onInterim: (txt) => { resBox.textContent = `Đang nghe: "${txt}"`; },
      onFinal: (txt) => {
        const hit = txt.includes(state.currentWord.w);
        resBox.innerHTML = hit
          ? `<strong style="color:var(--jade-text);">🎉 Tuyệt vời! Nhận diện chuẩn khớp: "${escapeHtml(txt)}"</strong>`
          : `Máy nghe thấy: <strong>"${escapeHtml(txt)}"</strong> — thử bấm <em>Nghe chậm</em> rồi đọc lại nhé!`;
        if (hit) recordTodayActivity('pronunciation', false);
      },
      onError: (msg) => { resBox.textContent = msg; },
      onEnd: () => {
        state.pronMic = null;
        btn.textContent = '🎤 Bấm để đọc theo';
      },
    });
  });

  // TAB 2: Translate & Ask AI Tutor
  document.querySelectorAll('#transDirControl .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.transDirection = btn.dataset.dir || 'auto';
      document.querySelectorAll('#transDirControl .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });
  $('btnRunTranslate')?.addEventListener('click', handleRunTranslate);
  $('btnTransClear')?.addEventListener('click', () => {
    $('transInput').value = '';
    $('transResultCard').classList.add('hidden');
    if ($('transDiffBox')) {
      $('transDiffBox').classList.add('hidden');
      $('transDiffBox').innerHTML = '';
    }
    if ($('transVanPhongMount')) $('transVanPhongMount').textContent = '';
  });
  $('btnTransVoice')?.addEventListener('click', () => {
    showToast('🎤 Đang thu âm câu tiếng Trung...');
    startChineseListening({
      onInterim: (t) => { $('transInput').value = t; },
      onFinal: (t) => { $('transInput').value = t; handleRunTranslate(); },
      onError: (msg) => showToast(msg),
    });
  });
  $('btnTransSpeak')?.addEventListener('click', () => {
    const toSpeak = state.lastTransChinese || state.lastTransText;
    if (toSpeak) speakChinese(toSpeak, 0.9);
  });
  $('btnTransCopy')?.addEventListener('click', async () => {
    if (!state.lastTransText) return;
    await navigator.clipboard.writeText(state.lastTransText);
    showToast('Đã copy bản dịch!');
  });

  $('btnAskTutor')?.addEventListener('click', handleAskTutor);
  $('tutorAskInput')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      handleAskTutor();
    }
  });
  document.querySelectorAll('.tutor-quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('tutorAskInput').value = chip.dataset.ask || '';
      handleAskTutor();
    });
  });

  // TAB 3: Subnav Switcher (600 Đề HSK | Bài Tập Động | 720k 0-AI) + Dynamic Homework Studio
  document.querySelectorAll('#hwStudioSubnav .hc-subnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchHomeworkSubpane(btn.dataset.hwPane));
  });

  $('hwTopicSelect')?.addEventListener('change', () => {
    const val = $('hwTopicSelect').value;
    const isCustom = val === 'custom';
    $('hwCustomTopicWrap')?.classList.toggle('hidden', !isCustom);
    if (!isCustom) {
      loadPrebuiltHomeworkInstant(val);
    } else {
      syncHwTopicShelfActive('custom');
    }
  });
  $('hwSourceSelect')?.addEventListener('change', () => {
    const val = $('hwTopicSelect')?.value || state.activeHwTopicId || 'unique_china';
    if (val !== 'custom') {
      loadPrebuiltHomeworkInstant(val);
    }
  });
  $('hwDifficultySelect')?.addEventListener('change', () => {
    const difficulty = $('hwDifficultySelect')?.value || 'HSK 3-4';
    renderHwCurriculumBanner(difficulty);
    const val = $('hwTopicSelect')?.value || state.activeHwTopicId || 'unique_china';
    if (val !== 'custom') {
      loadPrebuiltHomeworkInstant(val);
    }
  });
  $('btnGenerateHomework')?.addEventListener('click', handleGenerateHomework);
  $('btnBuildHomework')?.addEventListener('click', handleGenerateHomework);
  const handleHwTogglePinyinClick = () => {
    if (state.homeworkPack?.force_show_pinyin) {
      showToast('📌 HSK 1–2 luôn hiển thị Pinyin để hỗ trợ đọc chuẩn thanh điệu!');
      syncExercisePinyinScopes();
      return;
    }
    const next = toggleHidePinyin();
    syncExercisePinyinScopes(next);
    showToast(
      next.hidePinyin
        ? 'Đã ẩn Pinyin toàn bộ — chạm trực tiếp vào chữ mờ để hé xem!'
        : 'Đã hiện lại Pinyin.'
    );
  };
  const handleSkills4TogglePinyinClick = () => {
    const next = toggleHidePinyin();
    syncExercisePinyinScopes(next);
    showToast(
      next.hidePinyin
        ? 'Đã ẩn Pinyin toàn bộ — chạm trực tiếp vào chữ mờ để hé xem!'
        : 'Đã hiện lại Pinyin.'
    );
  };
  const handleToggleExerciseViClick = () => {
    const next = toggleHideVietnamese();
    syncExercisePinyinScopes(next);
    showToast(
      next.hideVietnamese
        ? 'Đã ẩn Tiếng Việt toàn bộ — chạm vào chữ mờ để hé xem!'
        : 'Đã hiện lại Tiếng Việt.'
    );
  };
  const handleToggleExerciseSinoViClick = () => {
    const next = toggleHideSinoVi();
    syncExercisePinyinScopes(next);
    showToast(
      next.hideSinoVi
        ? 'Đã ẩn âm Hán Việt — chạm vào chữ mờ để hé xem!'
        : 'Đã hiện lại âm Hán Việt.'
    );
  };
  $('btnHwTogglePinyin')?.addEventListener('click', handleHwTogglePinyinClick);
  $('btnSkills4TogglePinyin')?.addEventListener('click', handleSkills4TogglePinyinClick);
  $('btnHwToggleVi')?.addEventListener('click', handleToggleExerciseViClick);
  $('btnSkills4ToggleVi')?.addEventListener('click', handleToggleExerciseViClick);
  $('btnHwToggleSinoVi')?.addEventListener('click', handleToggleExerciseSinoViClick);
  $('btnSkills4ToggleSinoVi')?.addEventListener('click', handleToggleExerciseSinoViClick);
  $('btnHwMarkDone')?.addEventListener('click', () => recordTodayActivity('homework_complete', true));
  $('btnCultureSpeak')?.addEventListener('click', () => {
    const passage = state.homeworkPack?.cultural_reading?.passage_cn;
    if (passage) speakChinese(passage, 0.9);
  });
  $('btnToggleCulturePinyin')?.addEventListener('click', () => {
    const hidden = $('hwCulturePassagePy').classList.toggle('hidden');
    $('btnToggleCulturePinyin').textContent = hidden ? 'Hiện Pinyin' : 'Ẩn Pinyin';
  });
  $('btnToggleCultureVi')?.addEventListener('click', () => {
    const hidden = $('hwCulturePassageVi').classList.toggle('hidden');
    $('btnToggleCultureVi').textContent = hidden ? 'Hiện Dịch Việt' : 'Ẩn Dịch Việt';
  });
  $('btnGradeCultureEssay')?.addEventListener('click', async () => {
    const userEssay = ($('hwCultureEssayInput')?.value || '').trim();
    if (!userEssay) {
      showToast('Hãy viết 2–3 câu tiếng Trung trước khi nhờ Gemini nhận xét nhé!');
      return;
    }
    const btn = $('btnGradeCultureEssay');
    btn.disabled = true;
    btn.textContent = 'Đang nhận xét...';
    try {
      const reading = state.homeworkPack?.cultural_reading;
      const res = await gradeTranslationWithGemini({
        vietnamesePrompt: reading?.essay_question_vi || 'Viết cảm nghĩ về đoạn văn văn hóa',
        requiredWords: (reading?.highlighted_words || []).slice(0, 3),
        userAnswerCn: userEssay,
        referenceCn: reading?.essay_hint_vi || '',
        settings: state.settings,
      });
      const box = $('hwCultureEssayResult');
      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="grade-score">Điểm tự luận: ${escapeHtml(res.score_10)}/10</div>
        <div><strong>Câu gợi ý tự nhiên:</strong> ${escapeHtml(res.natural_cn || '')}</div>
        <div style="margin-top:4px;">${escapeHtml(res.grammar_feedback_vi || '')}</div>
        <div style="margin-top:4px;color:var(--indigo-text);font-weight:600;">${escapeHtml(res.encouragement_vi || '')}</div>
      `;
      recordTodayActivity('cultural_essay', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Gemini nhận xét bài viết';
    }
  });

  // TAB 4: Subnav Switcher (1.600 Chủ đề HSK 3.0 | 4 Kỹ năng Sổ alibaba) & Quick Study Tools
  document.querySelectorAll('#studyStudioSubnav .hc-subnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchStudySubpane(btn.dataset.studyPane));
  });
  $('btnStudyQuickWrite')?.addEventListener('click', () => {
    openModal('handwritingModal');
    loadHandwritingModalText($('hwModalInput')?.value || '肚子');
  });
  $('btnStudyQuickRadicals')?.addEventListener('click', () => {
    openModal('radicalsModal');
    renderRadicalsGrid();
  });
  $('btnStudyQuickCulture7')?.addEventListener('click', () => {
    switchTab('homework');
    switchHomeworkSubpane('dynamic');
    if (!state.homeworkPack) loadPrebuiltHomeworkInstant('unique_china');
  });
  $('btnStudyJumpSkills4')?.addEventListener('click', () => switchStudySubpane('skills4'));

  // TAB 4: 4-Skill Study controls (preserved v1.1.0)
  document.querySelectorAll('.skill-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSkill(btn.dataset.skill));
  });
  document.querySelectorAll('.study-prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('studyPromptInput').value = chip.dataset.prompt || '';
      handleGenerateExercises('vocab');
    });
  });
  $('btnGenerateExercises')?.addEventListener('click', () => handleGenerateExercises('vocab'));
  $('btnLoadStarter')?.addEventListener('click', async () => {
    await loadStarterDemoWords();
    handleGenerateExercises('vocab');
  });
  $('btnGoVocab')?.addEventListener('click', () => switchTab('notebook'));

  // Flashcards
  $('flashcardBox')?.addEventListener('click', flipFlashcard);
  $('btnFcFlip')?.addEventListener('click', flipFlashcard);
  $('btnFcToggleImg')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    state.fcShowImage = !state.fcShowImage;
    syncFlashcardImageToggleUI();
  });
  $('btnFcSpeak')?.addEventListener('click', () => {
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
      recordTodayActivity('flashcard', false);
      state.fcIndex += 1;
      renderFlashcard();
      showToast(`Đã ghi nhận mức độ nhớ cho "${item.target_hanzi}"!`);
    });
  });

  // Writing Board controls (Study 4-Skill Tab — Freehand default + Guided mode)
  $('btnWriteModeFreehand')?.addEventListener('click', () => {
    state.writingBoard?.setPracticeMode('freehand');
    syncWritingModeControls('study', 'freehand');
    $('writingScoreCard')?.classList.add('hidden');
  });
  $('btnWriteModeGuided')?.addEventListener('click', () => {
    state.writingBoard?.setPracticeMode('guided');
    syncWritingModeControls('study', 'guided');
    $('writingScoreCard')?.classList.add('hidden');
  });
  $('btnWriteEvaluate')?.addEventListener('click', () => {
    const res = state.writingBoard?.evaluateFreehand();
    if (res && !res.empty) {
      renderWritingScoreCard($('writingScoreCard'), res);
    }
  });
  $('btnWriteUndo')?.addEventListener('click', () => {
    state.writingBoard?.undoStroke();
    $('writingScoreCard')?.classList.add('hidden');
  });
  $('btnWriteClear')?.addEventListener('click', () => {
    state.writingBoard?.clearBoard();
    $('writingScoreCard')?.classList.add('hidden');
  });
  $('btnWriteAnimate')?.addEventListener('click', () => state.writingBoard?.animate());
  $('btnWriteQuiz')?.addEventListener('click', () => state.writingBoard?.startQuiz());
  $('btnWriteOutline')?.addEventListener('click', () => state.writingBoard?.toggleOutline());
  $('btnWriteSpeak')?.addEventListener('click', () => {
    const task = state.writingTasks[state.writingWordIdx];
    if (task) speakChinese(task.target_hanzi, 0.85);
  });

  // Speaking Roleplay controls
  $('btnMicSpeak')?.addEventListener('click', () => {
    if (state.activeMic) {
      state.activeMic.stop();
      state.activeMic = null;
      $('btnMicSpeak').textContent = '🎤 Nhấn để nói tiếng Trung';
      return;
    }
    $('micStatus').textContent = 'Đang nghe tiếng Trung... chị nói tự nhiên nhé!';
    $('btnMicSpeak').textContent = '⏹ Đang thu âm (Bấm để dừng)';
    state.activeMic = startChineseListening({
      onInterim: (txt) => { $('speakingInput').value = txt; },
      onFinal: (txt) => {
        $('speakingInput').value = txt;
        $('micStatus').textContent = `Đã nhận giọng nói: "${txt}" — bấm "Gửi Gemini chấm nói" nhé!`;
      },
      onError: (msg) => { $('micStatus').textContent = msg; },
      onEnd: () => {
        state.activeMic = null;
        $('btnMicSpeak').textContent = '🎤 Nhấn để nói tiếng Trung';
      },
    });
  });

  $('btnSendSpeaking')?.addEventListener('click', async () => {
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
      recordTodayActivity('speaking', false);
      if (evalRes.next_ai_cn) {
        speakChinese(evalRes.next_ai_cn, Number($('speechRateSelect').value));
      }
    } catch (err) {
      showToast('Lỗi chấm nói: ' + (err?.message || String(err)));
    } finally {
      $('btnSendSpeaking').disabled = false;
    }
  });

  // TAB 5: Sổ tay alibaba (100% preserved v1.1.0)
  document.querySelectorAll('[data-jump-skill]').forEach((tile) => {
    tile.addEventListener('click', async () => {
      const sk = tile.dataset.jumpSkill || 'vocab';
      if (activeNotebookWords().length === 0) {
        showToast('Hãy nạp file CSV từ Hanzii hoặc nạp 8 từ mẫu trước khi luyện nhé!');
        return;
      }
      switchTab('study');
      switchStudySubpane('skills4');
      if (!state.exercises) {
        await handleGenerateExercises(sk);
      } else {
        $('exerciseWorkspace').classList.remove('hidden');
        switchSkill(sk);
      }
    });
  });

  $('btnPromoStartGemini')?.addEventListener('click', () => {
    switchTab('study');
    switchStudySubpane('skills4');
    handleGenerateExercises('vocab');
  });

  document.querySelectorAll('#tab-notebook .f-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.vocabFilter = pill.dataset.filter || 'all';
      state.page = 1;
      document.querySelectorAll('#tab-notebook .f-pill').forEach((b) => b.classList.toggle('active', b === pill));
      renderVocabList();
    });
  });

  $('btnViewGrid')?.addEventListener('click', () => {
    state.viewMode = 'grid';
    $('btnViewGrid').classList.add('active');
    $('btnViewList').classList.remove('active');
    renderVocabList();
  });
  $('btnViewList')?.addEventListener('click', () => {
    state.viewMode = 'list';
    $('btnViewList').classList.add('active');
    $('btnViewGrid').classList.remove('active');
    renderVocabList();
  });

  $('btnPagePrev')?.addEventListener('click', () => {
    if (state.page > 1) { state.page -= 1; renderVocabList(); }
  });
  $('btnPageNext')?.addEventListener('click', () => {
    state.page += 1;
    renderVocabList();
  });
  $('btnAutoplayPage')?.addEventListener('click', toggleAutoplayCurrentPage);
  $('vocabSearchInput')?.addEventListener('input', () => {
    state.page = 1;
    renderVocabList();
  });

  // 1-Click CSV Upload + Drag & Drop
  const triggerCsvPicker = () => {
    $('csvQuickFileInput').value = '';
    $('csvQuickFileInput').click();
  };
  $('btnTriggerCsvTop')?.addEventListener('click', triggerCsvPicker);
  $('btnChooseCsvSidebar')?.addEventListener('click', triggerCsvPicker);
  $('btnEmptyUploadCsv')?.addEventListener('click', triggerCsvPicker);
  $('csvQuickFileInput')?.addEventListener('change', (ev) => {
    handleCsvFileSelected(ev.target.files?.[0]);
  });

  const dropzone = $('csvDropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (ev) => {
        ev.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (ev) => {
        ev.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', (ev) => {
      const file = ev.dataTransfer?.files?.[0];
      if (file) handleCsvFileSelected(file);
    });
  }

  $('btnConfirmCsvConvert')?.addEventListener('click', confirmCsvConvertAndSync);
  $('btnCancelCsvPreview')?.addEventListener('click', () => {
    state.pendingCsvEntries = [];
    $('csvPreviewBox').classList.add('hidden');
  });

  $('btnRunBulkImport')?.addEventListener('click', () => {
    const raw = $('bulkImportText').value.trim();
    if (!raw) {
      showToast('Hãy dán nội dung CSV hoặc danh sách từ vựng trước nhé.');
      return;
    }
    stageCsvTextForPreview(raw, 'hanzii_paste');
  });

  $('btnToggleQuickAdd')?.addEventListener('click', () => $('quickAddDrawer').classList.toggle('hidden'));
  $('btnCloseQuickAdd')?.addEventListener('click', () => $('quickAddDrawer').classList.add('hidden'));
  $('btnLoadStarterVocab')?.addEventListener('click', loadStarterDemoWords);

  $('quickAddForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const hanzi = $('inpHanzi').value.trim();
    if (!hanzi) return;
    const res = await upsertWordsEverywhere(
      [{
        hanzi,
        pinyin: $('inpPinyin').value.trim(),
        sino_vi: $('inpSinoVi')?.value.trim() || '',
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
    refreshNotebookStudioSafe();
    renderVocabList();
    showToast(
      res.cloud?.ok
        ? `Đã lưu "${hanzi}" & đồng bộ đám mây thành công!`
        : `Đã lưu "${hanzi}" vào Sổ tay!`
    );
  });

  $('btnAiEnrich')?.addEventListener('click', async () => {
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

  // Export CSV & JSON Backup
  $('btnExportCsv')?.addEventListener('click', () => {
    const csv = exportVocabToHanziiCsv(activeNotebookWords());
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hancidian_sotay_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $('btnExportBackup')?.addEventListener('click', () => {
    const blob = new Blob(
      [JSON.stringify({ notebook: normalizeNotebookName(state.settings.notebook, { forDisplay: true }), exported_at: new Date().toISOString(), words: state.vocab }, null, 2)],
      { type: 'application/json;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hancidian_vocab_backup_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Gemini Gem Live Sync buttons
  $('btnCopyGemPrompt')?.addEventListener('click', async () => {
    const gemPrompt = [
      'Bạn là Gia sư Tiếng Trung cá nhân trên hệ thống HanCidian, chuyên luyện Sổ tay từ vựng cá nhân từ tệp Google Drive đính kèm.',
      'QUY TẮC BẮT BUỘC:',
      '1. Mỗi khi người học yêu cầu ra bài tập (Từ vựng, Nói, Nhớ, Viết), CHỈ chọn từ vựng mục tiêu có trong tệp Sổ tay đính kèm.',
      '2. Luôn ưu tiên 100% các từ ở Mục [1. TỪ MỚI THÊM GẦN ĐÂY] và Mục [2. TỪ HAY QUÊN / CẦN ÔN GẤP], kèm 2-3 từ xoay vòng ở Mục [3].',
      '3. Khi chấm bài hoặc hội thoại, luôn ghi rõ Chữ Hán + Pinyin có dấu + Nghĩa tiếng Việt và góp ý thanh điệu/ngữ pháp tự nhiên như người bản xứ.',
    ].join('\n');
    await navigator.clipboard.writeText(gemPrompt);
    showToast('Đã copy Prompt chuẩn cho Gemini Gem!');
  });

  $('btnCopyTodayWords')?.addEventListener('click', async () => {
    const lines = (state.bundle?.words || []).map((w, i) => `${i + 1}. ${w.h} (${w.p}) — ${w.m} [${w.tag}]`);
    const text = `Hãy ra bài tập luyện từ vựng, nói, nhớ, viết tiếng Trung từ 100% danh sách Sổ tay sau:\n${lines.join('\n')}`;
    await navigator.clipboard.writeText(text);
    showToast(`Đã copy ${lines.length} từ ưu tiên hôm nay để dán vào Gemini!`);
  });

  // Live Sheet Tab Preview in Settings Modal
  $('cfgUserAccountInput')?.addEventListener('input', (ev) => {
    updateSettingsSheetPreview(ev.target.value);
  });

  // Settings Modal Form & 2-Way Sync
  $('settingsForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    state.profile = saveUserProfile({
      name: $('cfgUserName').value.trim() || 'Người học',
      avatar: $('cfgUserAvatar').value || '🥑',
      theme: $('cfgTheme').value === 'light' ? 'light' : 'dark',
    });
    state.appearance = saveAppearanceV6({
      bgTheme: $('cfgBgTheme')?.value === 'minimal' ? 'minimal' : 'tet2027',
      bgBrightness: Number($('cfgBgBrightnessRange')?.value) || 92,
    });
    const rawAccount = $('cfgUserAccountInput')?.value.trim() || '';
    if (rawAccount && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(rawAccount)) {
      saveUserEmailIdentity(rawAccount);
    } else {
      saveUserIdentity({ accountName: rawAccount });
    }
    state.reminder = saveReminderConfig({
      enabled: $('cfgReminderEnabled').value === 'true',
      time: $('cfgReminderTime').value || '20:00',
      label: $('cfgReminderLabel').value.trim() || 'Ôn từ Sổ tay & làm bài tập tiếng Trung',
    });
    state.trafficWorkerUrl = saveTrafficWorkerUrl($('cfgTrafficWorkerUrl')?.value || '');
    state.trafficGuardCtrl?.setWorkerUrl?.(state.trafficWorkerUrl);
    const updatedVoice = setVoicePrefs({
      gender: $('cfgVoiceGender')?.value === 'male' ? 'male' : 'female',
      ttsProxyUrl: state.trafficWorkerUrl || '',
    });
    if (typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(VOICE_PREFS_EVENT, { detail: updatedVoice }));
    }
    state.displayToolbarCtrl?.sync?.();

    state.settings = saveSettings({
      geminiApiKey: $('cfgGeminiKey').value.trim(),
      geminiModel: $('cfgGeminiModel').value,
      batchSize: Math.max(5, Math.min(30, Number($('cfgBatchSize').value) || 12)),
      bridgeUrl: $('cfgBridgeUrl').value.trim(),
      bridgePin: $('cfgBridgePin').value.trim(),
      notebook: normalizeNotebookName($('cfgNotebook').value.trim() || DEFAULT_NOTEBOOK),
    });

    applyProfileAndTheme();
    renderStreakUI();
    refreshHeaderAndStats();
    refreshNotebookStudioSafe();
    renderVocabList();
    $('settingsStatus').textContent = '☁️ Đã lưu cài đặt & kích hoạt đồng bộ đám mây tự động!';
    showToast('☁️ Đã lưu cài đặt & kích hoạt đồng bộ đám mây thành công!');
    closeModal('settingsModal');
  });

  $('btnTestBridge')?.addEventListener('click', async () => {
    $('settingsStatus').textContent = 'Đang kiểm tra kết nối máy chủ đồng bộ đám mây...';
    try {
      const h = await pingCloudBridge({
        bridgeUrl: $('cfgBridgeUrl').value.trim(),
        bridgePin: $('cfgBridgePin').value.trim(),
      });
      if (h.ok) {
        $('settingsStatus').textContent = `Kết nối thành công! Kho đám mây đang có ${h.total_active_words} từ (${h.version}).`;
        showToast('Kết nối đồng bộ đám mây thành công!');
      } else {
        $('settingsStatus').textContent = `Chưa kết nối được: ${h.error || 'Lỗi không xác định'}`;
      }
    } catch (err) {
      $('settingsStatus').textContent = `Lỗi kết nối: ${err?.message || String(err)}`;
    }
  });

  const doTwoWaySync = async () => {
    if (!state.settings.bridgeUrl) {
      showToast('Chưa cấu hình máy chủ đồng bộ đám mây — mở Cài đặt ⚙️ để kiểm tra nhé.');
      openSettings();
      return;
    }
    if (!hasConfirmedUserEmail() && state.gmailSyncModal) {
      state.gmailSyncModal.open({ force: true });
      return;
    }
    showToast('☁️ Đang đồng bộ sổ tay đám mây...');
    try {
      await flushPendingSyncQueue(state.settings).catch(() => {});
      const localWords = activeNotebookWords();
      if (localWords.length > 0) {
        await pushWordsToCloud(localWords, state.settings, 'pwa_two_way_sync');
      }
      const pulled = await pullFromCloud(state.settings);
      if (pulled.ok) {
        if (!pulled.unchanged && Array.isArray(pulled.merged)) {
          const prevKey = computeCloudVocabSnapshotKey(state.vocab);
          const nextKey = computeCloudVocabSnapshotKey(pulled.merged);
          state.vocab = pulled.merged;
          if (prevKey !== nextKey) {
            refreshHeaderAndStats();
            refreshNotebookStudioSafe();
            renderVocabList();
          }
        }
        showToast(`☁️ Đồng bộ đám mây hoàn tất! Tổng kho: ${pulled.stats?.total_active ?? activeNotebookWords().length} từ.`);
      } else {
        showToast('Lỗi đồng bộ: ' + (pulled.error || 'Không rõ'));
      }
    } catch (err) {
      showToast('Lỗi đồng bộ mạng: ' + (err?.message || String(err)));
    }
  };

  $('btnSyncNow')?.addEventListener('click', doTwoWaySync);
  $('btnTopSync')?.addEventListener('click', doTwoWaySync);
  $('btnNotebookSyncSheet')?.addEventListener('click', doTwoWaySync);
}

function showSoftUpdateBanner() {
  if ($('hcSoftUpdateBanner')) return;
  const banner = document.createElement('div');
  banner.id = 'hcSoftUpdateBanner';
  banner.className = 'hc-soft-update-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const msg = document.createElement('span');
  msg.textContent = '✨ Đã có phiên bản HanCidian mới — Bấm để tải lại';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'btn btn-coral-sm';
  reloadBtn.textContent = 'Tải lại ngay';
  reloadBtn.addEventListener('click', () => {
    window.location.reload();
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'btn btn-surface-sm';
  dismissBtn.textContent = 'Để sau';
  dismissBtn.addEventListener('click', () => {
    banner.remove();
  });

  banner.appendChild(msg);
  banner.appendChild(reloadBtn);
  banner.appendChild(dismissBtn);
  document.body.appendChild(banner);
}

/* ==========================================================================
   PWA INSTALL CONTROLLER (1-TAP NATIVE PROMPT + IOS/ANDROID GUIDE FALLBACK)
   ========================================================================== */
let deferredPwaPrompt = null;

function isRunningAsInstalledPwa() {
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
    );
  } catch {
    return false;
  }
}

function syncPwaInstallButtons() {
  const installed = isRunningAsInstalledPwa();
  const topBtn = $('btnInstallPwa');
  const modalNowBtn = $('btnPwaModalInstallNow');
  if (topBtn) {
    topBtn.classList.toggle('is-installed', installed);
    const lbl = topBtn.querySelector('.pwa-install-label');
    if (lbl) {
      lbl.textContent = installed ? 'Đã cài' : 'Tải App';
    } else {
      topBtn.textContent = installed ? '✓ Đã cài' : '📲 Tải App';
    }
    topBtn.title = installed
      ? 'HanCidian đang chạy ở chế độ ứng dụng PWA'
      : deferredPwaPrompt
        ? 'Bấm để cài đặt ứng dụng HanCidian (PWA) ngay lập tức'
        : 'Xem hướng dẫn cài đặt HanCidian dạng ứng dụng (PWA)';
  }
  if (modalNowBtn) {
    modalNowBtn.classList.toggle('hidden', installed || !deferredPwaPrompt);
  }
}

async function triggerPwaInstallFlow() {
  if (isRunningAsInstalledPwa()) {
    showToast('✅ HanCidian đã được cài sẵn dạng ứng dụng PWA trên thiết bị này!');
    return;
  }
  if (deferredPwaPrompt) {
    try {
      deferredPwaPrompt.prompt();
      const choice = await deferredPwaPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast('📲 Đang cài đặt ứng dụng HanCidian về thiết bị của bạn!');
        deferredPwaPrompt = null;
        closeModal('pwaInstallModal');
        syncPwaInstallButtons();
        return;
      }
      showToast('Bạn có thể bấm nút 📲 Tải App bất cứ lúc nào để cài lại.');
      return;
    } catch {
      // Fallback to guide modal if prompt already consumed
    }
  }
  syncPwaInstallButtons();
  openModal('pwaInstallModal');
}

function initPwaInstallController() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPwaPrompt = event;
    syncPwaInstallButtons();
  });
  window.addEventListener('appinstalled', () => {
    deferredPwaPrompt = null;
    syncPwaInstallButtons();
    closeModal('pwaInstallModal');
    showToast('🎉 Đã cài đặt ứng dụng HanCidian thành công!');
  });
  $('btnInstallPwa')?.addEventListener('click', triggerPwaInstallFlow);
  $('btnPwaModalInstallNow')?.addEventListener('click', triggerPwaInstallFlow);
  syncPwaInstallButtons();
}

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */
async function init() {
  applyProfileAndTheme();
  applyDisplayPrefsToDocument();
  setVoicePrefs({ ttsProxyUrl: state.trafficWorkerUrl || '' });
  initPwaInstallController();
  state.uiHostAdapter = createUiHostAdapter();
  state.displayToolbarCtrl = mountDisplayToolbar($('globalDisplayToolbar'), state.uiHostAdapter);

  if (typeof state.unsubExercisePinyinPrefs === 'function') {
    state.unsubExercisePinyinPrefs();
  }
  state.unsubExercisePinyinPrefs = subscribeDisplayPrefs((prefs) => {
    syncExercisePinyinScopes(prefs);
  });

  syncLangToggleUI();
  hydrateHomeworkTopics();
  hydrateSettingsForm();
  bindEvents();
  renderStreakUI();
  renderHomeWordShowcase();
  refreshHeaderAndStats();
  renderVocabList();
  loadVersionBadge();

  // Lock Pure-Chinese workspaces (#hwWorkspace & #exerciseWorkspace) — NEVER bind click-to-peek on them
  ['hwWorkspace', 'exerciseWorkspace'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.classList.add('exam-pure-cn');
      el.setAttribute('data-exam-locked', '1');
      el.classList.remove('exercise-hide-pinyin');
    }
  });
  const inlinePracticeEl = $('detailInlinePracticeBanner');
  if (inlinePracticeEl && !inlinePracticeEl.classList.contains('exam-pure-cn')) {
    bindClickToPeek(inlinePracticeEl);
  }
  syncExercisePinyinScopes();

  // Auto-hydrate Tab 3 immediately (600 HSK 3.0 Exams + Dynamic Homework + 720,000 Random Catalog Studio)
  loadPrebuiltHomeworkInstant('unique_china');

  const hskExamMount = $('hskExamStudioMount');
  if (hskExamMount) {
    try {
      state.hskExamStudioCtrl = renderHskExamStudio(hskExamMount, state.uiHostAdapter);
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — HSK 600 Exam Studio:', err);
    }
  }

  const catalogMount = $('v3CatalogPracticeMount') || $('hwRandomCatalogMount');
  if (catalogMount) {
    try {
      state.randomCatalogCtrl = renderRandomCatalogStudio(catalogMount, state.uiHostAdapter);
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — 720k Random Catalog Studio:', err);
    }
  }

  // Mount Tab 4 1,600 HSK 3.0 Study Topics Studio with Defensive Mount Guard
  const topicsMount = $('studyTopics1600Mount');
  if (topicsMount) {
    try {
      state.studyTopics1600Ctrl = renderStudyTopics1600(topicsMount, state.uiHostAdapter);
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — Study Topics 1600 Studio:', err);
    }
  }

  // Initialize First-Time Gmail Cloud Sync Modal Controller
  state.gmailSyncModal = createGmailSyncModalController({
    getSettings: () => state.settings,
    showToast: (msg) => showToast(msg),
    onIdentityUpdated: () => {
      hydrateSettingsForm();
      refreshHeaderAndStats();
      refreshNotebookStudioSafe();
      renderHomeNotebooksStrip();
    },
    onVocabChanged: (merged) => {
      if (Array.isArray(merged)) {
        state.vocab = merged;
        refreshHeaderAndStats();
        refreshNotebookStudioSafe();
        renderVocabList();
      }
    },
    onSyncCompleted: () => {
      showToast('☁️ Đã đồng bộ sổ tay đám mây thành công!');
    },
  });

  // Mount Pure-Code DSP Pronunciation Studio in BOTH #skill-speaking AND #pronounceModal
  const dspHostAdapter = {
    getNotebookWords: () => activeNotebookWords(),
    searchDictionary: (q) => searchBilingual(q, 'auto', 8),
    lookupWord: (w) => lookupWordFull(w),
    speakWord: (text, gender) => speakChinese(text, { gender }),
    fetchReferenceAudio: (text, gender) =>
      fetchSharedTtsArrayBuffer(text, {
        gender,
        ttsProxyUrl: resolveEffectiveTtsProxyUrl(state.trafficWorkerUrl),
      }),
    onScoreComplete: ({ target, result }) => {
      if (result?.ok) {
        recordTodayActivity('pronunciation', false);
        if (target?.hanzi && isWordInAlibaba(target.hanzi) && Number(result.overall) >= 75) {
          applyWordReview(target.hanzi, 2);
        }
      }
    },
  };

  const studyDspMount = $('pronunciationStudioMount');
  if (studyDspMount) {
    try {
      state.studyPronounceStudio = createPronunciationStudioController(studyDspMount, dspHostAdapter);
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — Study DSP Pronunciation Studio:', err);
    }
  }

  const modalDspMount = $('pronounceModalDspMount');
  if (modalDspMount) {
    try {
      state.modalPronounceStudio = createPronunciationStudioController(modalDspMount, dspHostAdapter);
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — Modal DSP Pronunciation Studio:', err);
    }
  }

  // Mount Tab 5 Notebook Studio v7.0.0 (Multi-Notebook + 3 View Modes + HSK 1..7-9 / TOCFL 1..6 + Autoplay)
  const nbMount = $('notebookStudioMount');
  if (nbMount) {
    try {
      state.notebookStudioCtrl = renderNotebookStudio(nbMount, {
        getSavedVocab: () => activeNotebookWords(),
        openWordDetail: (hanzi, opts) => openWordDetail(hanzi, { returnTab: 'notebook', ...(opts || {}) }),
        speakChinese: (text, rate = 0.9) => speakChinese(text, rate),
        cancelSpeech: () => cancelSpeech(),
        onSaveWordModal: (item) => openSaveWordNoteModal(item),
        onEditNote: (item) => openSaveWordNoteModal(item),
        onEditNoteModal: (item) => openSaveWordNoteModal(item),
        onUnsaveWord: async (hanzi) => {
          const res = await removeWordEverywhere(hanzi, state.settings);
          state.vocab = loadLocalVocab();
          refreshHeaderAndStats();
          if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
          showToast(res?.removed ? `🗑️ Đã hủy lưu "${hanzi}" khỏi Sổ tay.` : `Không tìm thấy "${hanzi}" trong Sổ tay.`);
          return res;
        },
        onAddWord: () => {
          $('quickAddDrawer')?.classList.remove('hidden');
          $('quickAddDrawer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          $('inpHanzi')?.focus();
        },
        onVocabChanged: () => {
          state.vocab = loadLocalVocab();
          refreshHeaderAndStats();
          if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
        },
        onNotebookAction: (actionId, wordsList, notebookTitle, notebookId) =>
          handleNotebookStudioAction(actionId, wordsList, notebookTitle, notebookId),
        openGmailSyncModal: (opts = {}) => {
          if (!state.gmailSyncModal) return false;
          if (typeof opts === 'function') {
            return state.gmailSyncModal.ensureEmailThen(opts);
          }
          if (typeof opts?.onComplete === 'function') {
            return state.gmailSyncModal.ensureEmailThen(opts.onComplete, opts);
          }
          return state.gmailSyncModal.open(opts);
        },
        showToast: (msg) => showToast(msg),
        getDisplayPrefs: () => getDisplayPrefs(),
        getSettings: () => state.settings,
      });
    } catch (err) {
      console.warn('[HanCidian] Defensive mount guard — Notebook Studio v7:', err);
    }
  }

  // Initialize Real-Time Presence Counter & Anti-Refresh Hourly Traffic Guard (300 visits/hr cap)
  try {
    state.trafficGuardCtrl = initTrafficGuard({
      workerUrl: state.trafficWorkerUrl,
      cap: HOURLY_VISIT_CAP,
      onUpdate: renderTrafficSnapshot,
    });
  } catch (err) {
    console.warn('[HanCidian] Defensive mount guard — Traffic Guard:', err);
  }

  switchHomeworkSubpane(state.activeHwSubpane);
  switchStudySubpane(state.activeStudySubpane);
  renderHomeNotebooksStrip();

  // Sync any static [data-cn-simp] nodes to persisted script mode
  syncAllScriptNodes(document.body);

  // Auto-hydrate Tab 4 4-skill exercises strictly from personal notebook (prevents HSK 7-9 hijack!)
  await ensurePersonalNotebookExercises();

  // Register Service Worker with Soft-Update Banner (never forced location.reload() mid-exam)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        showSoftUpdateBanner();
      }
    });
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Lazily load bilingual dictionary index + curated rich entries + 214 radicals + v8 mega lexicon + 72k extended index
  initDictionary('./data/dict')
    .then(() => {
      updateDictStatusPill();
      renderHomeWordShowcase();
      renderHwWordPicker();
      refreshNotebookStudioSafe();
      state.v8IdiomsCtrl?.refresh?.();
      state.v8ColloquialCtrl?.refresh?.();
      syncAllScriptNodes(document.body);
      // Warm up full 72,000-entry search index & v8 mega lexicon in background (0 blocking)
      ensureFullIndexLoaded('./data/dict')
        .then(() => {
          updateDictStatusPill();
          state.v8IdiomsCtrl?.refresh?.();
          state.v8ColloquialCtrl?.refresh?.();
        })
        .catch(() => {});
    })
    .catch(() => {
      updateDictStatusPill();
    });

  // Refresh UI immediately whenever Gmail sync modal completes Cloudflare R2 Vault pull in background
  window.addEventListener('hancidian:cloud-sync-done', (ev) => {
    const detail = ev?.detail || {};
    if (detail.unchanged === true) return;
    const nextVocab = Array.isArray(detail.merged)
      ? detail.merged
      : (Array.isArray(detail.words) ? detail.words : loadLocalVocab());
    const prevKey = computeCloudVocabSnapshotKey(state.vocab);
    const nextKey = computeCloudVocabSnapshotKey(nextVocab);
    const accountInput = $('cfgUserAccountInput');
    const emailChanged = Boolean(detail.email) && (!accountInput || accountInput.value !== detail.email);

    if (emailChanged) {
      hydrateSettingsForm();
    }
    if (prevKey === nextKey) return;

    state.vocab = nextVocab;
    refreshHeaderAndStats();
    refreshNotebookStudioSafe();
    renderVocabList();
    if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
    ensurePersonalNotebookExercises().catch(() => {});
  });

  // Auto-pull latest Cloudflare R2 Vault & flush offline queue silently on startup when email is already confirmed
  if (location.protocol.startsWith('http') && (hasConfirmedUserEmail() || state.settings.bridgeUrl)) {
    if (hasConfirmedUserEmail()) {
      flushPendingSyncQueue(state.settings).catch(() => {});
    }
    pullFromCloud(state.settings)
      .then((res) => {
        if (!res || !res.ok || res.unchanged === true || !Array.isArray(res.merged)) return;
        const prevKey = computeCloudVocabSnapshotKey(state.vocab);
        const nextKey = computeCloudVocabSnapshotKey(res.merged);
        if (prevKey === nextKey) return;

        state.vocab = res.merged;
        refreshHeaderAndStats();
        refreshNotebookStudioSafe();
        renderVocabList();
        if (state.currentWord) updateBookmarkButtonUI(state.currentWord.w);
        ensurePersonalNotebookExercises().catch(() => {});
      })
      .catch(() => {});
  }
}

init();
