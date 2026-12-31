/**
 * Tier 1 (0-Token) — HanCidian v4.0.0 1,600 HSK 3.0 Study Topics Studio UI
 * Pure ES Module · 0 external dependencies · decoupled via hostAdapter (no app bootstrap dependency).
 *
 * Exports:
 *  - `renderStudyTopics1600(mountEl, hostAdapter = {})` -> `{ setBand(band), search(q), destroy() }`
 *
 * Features:
 *  - Lazy loads `data/study/topics_1600.json` via `getStudyTopics1600()` with loading & retry states.
 *  - Overview hero displaying `1.600 chủ đề học tập chuẩn HSK 3.0` + personal progress persisted
 *    under isolated storage key `hancidian_study_progress_v4`.
 *  - 5 Band filters: `Tất cả (1.600)`, `HSK 1–2 (400)`, `HSK 3–4 (400)`, `HSK 5–6 (400)`, `HSK 7–9 (400)`
 *    + dynamic category pills (`band_categories[band]`) + 120ms debounced instant search
 *    (`searchStudyTopics()`) + 24 cards/page pagination.
 *  - 0ms Topic Study Modal/Drawer:
 *    - Bilingual header (`tv` & `tc` + `🔊` speak + `👁 Ẩn/Hiện Pinyin` synced via
 *      `toggleHideExercisePinyin()` & `bindClickToPeek()`).
 *    - Grammar focus card (`g`).
 *    - 8–15 Core HSK 3.0 words hydrated synchronously in < 1ms via `getIndexEntrySync(w)`;
 *      clicking any word calls `hostAdapter.openWordDetail?.(w)`.
 *    - Minimum 4 contextual bilingual example sentences (`q` + topic-grounded sentences with
 *      `{{py:...}}` & `🔊` audio).
 *    - 4-question 0-spoiler Mini-Quiz inside the lesson + `✓ Đánh dấu đã học chủ đề này`.
 */

import {
  getIndexEntrySync,
  getSingleCharPinyin,
  getStudyTopics1600,
  searchStudyTopics,
  toTraditional,
} from '../services/dict_engine.js';
import {
  appendStructuredText,
  bindClickToPeek,
  formatHanziHtml,
  getDisplayPrefs,
  subscribeDisplayPrefs,
  toggleHideExercisePinyin,
  toggleHideSinoVi,
  toggleHideVietnamese,
} from '../services/display_prefs.js';

export const STUDY_PROGRESS_STORAGE_KEY = 'hancidian_study_progress_v4';

const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const PAGE_SIZE = 24;

const BAND_CARDS = Object.freeze([
  { id: 'hsk1-2', label: 'HSK 1–2', countLabel: '400 chủ đề · Sơ cấp' },
  { id: 'hsk3-4', label: 'HSK 3–4', countLabel: '400 chủ đề · Trung cấp' },
  { id: 'hsk5-6', label: 'HSK 5–6', countLabel: '400 chủ đề · Cao cấp' },
  { id: 'hsk7-9', label: 'HSK 7–9', countLabel: '400 chủ đề · Chuyên sâu' },
]);

const BAND_LABEL_MAP = Object.freeze({
  'hsk1-2': 'HSK 1–2',
  'hsk3-4': 'HSK 3–4',
  'hsk5-6': 'HSK 5–6',
  'hsk7-9': 'HSK 7–9',
});

const FALLBACK_QUIZ_DISTRACTORS = Object.freeze([
  { w: '时间', py: 'shíjiān', vi: 'thời gian' },
  { w: '环境', py: 'huánjìng', vi: 'môi trường' },
  { w: '文化', py: 'wénhuà', vi: 'văn hóa' },
  { w: '方法', py: 'fāngfǎ', vi: 'phương pháp' },
  { w: '计划', py: 'jìhuà', vi: 'kế hoạch' },
  { w: '经验', py: 'jīngyàn', vi: 'kinh nghiệm' },
]);

const mountedTopicsMap = new WeakMap();
let memoryCompletedSet = new Set();

function getStorageSafe() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (desc && 'value' in desc && desc.value && typeof desc.value.getItem === 'function') {
        return desc.value;
      }
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

function loadCompletedTopicIds() {
  const ls = getStorageSafe();
  if (!ls) return new Set(memoryCompletedSet);
  try {
    const raw = ls.getItem(STUDY_PROGRESS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x) => typeof x === 'string' && x.trim().length > 0));
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.completed)) {
      return new Set(parsed.completed.filter((x) => typeof x === 'string' && x.trim().length > 0));
    }
  } catch {
    // Malformed storage payload
  }
  return new Set();
}

function saveCompletedTopicIds(idSet) {
  const list = Array.from(idSet);
  memoryCompletedSet = new Set(list);
  const ls = getStorageSafe();
  if (!ls) return;
  try {
    ls.setItem(
      STUDY_PROGRESS_STORAGE_KEY,
      JSON.stringify({
        version: '4.0.0',
        completed: list,
        updated_at: new Date().toISOString(),
      }),
    );
  } catch {
    // Keep memory store intact
  }
}

function createEl(doc, tag, className = '', text = '') {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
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
  span.innerHTML = formatHanziHtml(simp, trad, getDisplayPrefs().scriptMode);
  return span;
}

function cleanShortVi(rawVi) {
  if (!rawVi) return '';
  let s = String(rawVi)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .split(/[;；\n|]/)[0]
    .trim();
  s = s.replace(/^[0-9]+[\.\)、]\s*/, '').replace(/\s+/g, ' ').trim();
  if (s.length > 42) {
    const idx = s.indexOf(',');
    if (idx > 4 && idx <= 38) s = s.slice(0, idx).trim();
    else s = s.slice(0, 39).trim();
  }
  return s;
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleDet(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function normalizeBandArg(band) {
  const raw = String(band || 'all').trim().toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (!raw || raw === 'all') return 'all';
  if (raw === '1-2' || raw === 'hsk1-2') return 'hsk1-2';
  if (raw === '3-4' || raw === 'hsk3-4') return 'hsk3-4';
  if (raw === '5-6' || raw === 'hsk5-6') return 'hsk5-6';
  if (raw === '7-9' || raw === 'hsk7-9') return 'hsk7-9';
  return 'all';
}

function synthesizeSentencePinyin(sentence, knownWordsMap) {
  const str = String(sentence || '').trim();
  if (!str) return '';
  const parts = [];
  const chars = Array.from(str);
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (!HANZI_RE.test(ch)) {
      if (/[，。！？；：、,.!?;:]/.test(ch)) {
        const mapP = { '，': ',', '。': '.', '！': '!', '？': '?', '；': ';', '：': ':', '、': ',' };
        if (parts.length > 0) parts[parts.length - 1] += mapP[ch] || ch;
      }
      i += 1;
      continue;
    }

    let matched = false;
    for (let len = Math.min(4, chars.length - i); len >= 2; len -= 1) {
      const sub = chars.slice(i, i + len).join('');
      const hit = knownWordsMap.get(sub) || getIndexEntrySync(sub);
      if (hit && hit.py) {
        parts.push(hit.py);
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const single = knownWordsMap.get(ch) || getIndexEntrySync(ch);
      const py = single?.py || getSingleCharPinyin(ch);
      if (py) parts.push(py);
      i += 1;
    }
  }
  return parts.join(' ').trim();
}

function hydrateTopicWords(topic) {
  const rawList = Array.isArray(topic?.w) ? topic.w : [];
  const seen = new Set();
  const hydrated = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const w = String(rawList[i] || '').trim();
    if (!w || seen.has(w)) continue;
    seen.add(w);
    const idx = getIndexEntrySync(w);
    const py = idx?.py || Array.from(w).map((ch) => getSingleCharPinyin(ch)).filter(Boolean).join(' ');
    const fullVi = idx?.vi || '';
    const shortVi = cleanShortVi(fullVi);
    hydrated.push({
      w,
      tr: idx?.tr || toTraditional(w),
      py,
      vi: fullVi,
      shortVi,
      hsk: idx?.hsk || BAND_LABEL_MAP[topic?.b] || '',
    });
  }

  return hydrated;
}

/**
 * Generates >= 4 bilingual contextual example sentences for a topic:
 *  - #1: Authentic `topic.q` sentence with synthesized Pinyin
 *  - #2..#4: Contextual sentences grounded directly in the topic's hydrated vocabulary
 */
function buildTopicExamples(topic, hydratedWords) {
  const knownMap = new Map(hydratedWords.map((item) => [item.w, item]));
  const examples = [];

  // 1. Original topic sentence `topic.q`
  if (topic?.q) {
    const qPy = synthesizeSentencePinyin(topic.q, knownMap);
    examples.push({
      label: 'Câu tình huống gốc',
      cn: topic.q,
      tr: toTraditional(topic.q),
      py: qPy,
      vi: `${topic.tv}${topic.d ? ` — ${topic.d}` : ''}`,
    });
  }

  const usable = hydratedWords.filter((item) => item.w && item.py && item.shortVi);
  const pickWord = (idx) => usable[idx] || hydratedWords[idx] || null;
  const band = topic?.b || 'hsk1-2';

  const w0 = pickWord(0);
  const w1 = pickWord(1);
  const w2 = pickWord(2);
  const w3 = pickWord(3);

  const buildTemplates = () => {
    if (band === 'hsk1-2') {
      return [
        w0 && {
          label: `Ứng dụng “${w0.w}”`,
          cn: `今天我们一起学习“${w0.w}”这个常用词。`,
          py: `Jīntiān wǒmen yìqǐ xuéxí "${w0.py}" zhège chángyòngcí.`,
          vi: `Hôm nay chúng ta cùng luyện từ thông dụng “${w0.w}” (${w0.shortVi || 'từ khóa chủ đề'}).`,
        },
        w1 && {
          label: `Hội thoại ngắn với “${w1.w}”`,
          cn: `请问，日常交流中应该怎么自然地使用“${w1.w}”？`,
          py: `Qǐngwèn, rìcháng jiāoliú zhōng yīnggāi zěnme zìrán de shǐyòng "${w1.py}"?`,
          vi: `Xin hỏi trong giao tiếp hằng ngày nên dùng “${w1.w}” (${w1.shortVi || 'từ trọng tâm'}) sao cho tự nhiên?`,
        },
        w2 && {
          label: `Ghi nhớ ngữ cảnh “${w2.w}”`,
          cn: `在这个生活场景里，用上“${w2.w}”听起来非常地道。`,
          py: `Zài zhège shēnghuó chǎngjǐng lǐ, yòngshàng "${w2.py}" tīng qǐlái fēicháng dìdào.`,
          vi: `Trong tình huống đời sống này, dùng “${w2.w}” (${w2.shortVi || 'từ cốt lõi'}) nghe rất tự nhiên và chuẩn bản xứ.`,
        },
        w3 && {
          label: `Mở rộng câu với “${w3.w}”`,
          cn: `每次复习这个主题时，我都会重点练习“${w3.w}”。`,
          py: `Měicì fùxí zhège zhǔtí shí, wǒ dōu huì zhòngdiǎn liànxí "${w3.py}".`,
          vi: `Mỗi lần ôn chủ đề này, tôi đều tập trung luyện kỹ từ “${w3.w}” (${w3.shortVi || 'từ vựng trọng tâm'}).`,
        },
      ];
    }

    if (band === 'hsk3-4') {
      return [
        w0 && {
          label: `Thực chiến “${w0.w}”`,
          cn: `在实际沟通和工作场景里，灵活运用“${w0.w}”来表达观点非常关键。`,
          py: `Zài shíjì gōutōng hé gōngzuò chǎngjǐng lǐ, línghuó yùnyòng "${w0.py}" lái biǎodá guāndiǎn fēicháng guānjiàn.`,
          vi: `Trong giao tiếp và công việc thực tế, vận dụng linh hoạt “${w0.w}” (${w0.shortVi || 'từ khóa'}) để diễn đạt quan điểm rất quan trọng.`,
        },
        w1 && {
          label: `Đối thoại với “${w1.w}”`,
          cn: `同事刚才围绕“${w1.w}”提出了几个非常实用的建议。`,
          py: `Tóngshì gāngcái wéirào "${w1.py}" tíchū le jǐ gè fēicháng shíyòng de jiànyì.`,
          vi: `Đồng nghiệp vừa đưa ra vài gợi ý rất thiết thực xoay quanh “${w1.w}” (${w1.shortVi || 'nội dung chính'}).`,
        },
        w2 && {
          label: `Kết hợp ngữ pháp & “${w2.w}”`,
          cn: `只要结合具体情境反复练习，就能流利表达“${w2.w}”相关内容。`,
          py: `Zhǐyào jiéhé jùtǐ qíngjìng fǎnfù liànxí, jiù néng liúlì biǎodá "${w2.py}" xiāngguān nèiróng.`,
          vi: `Chỉ cần luyện đều theo tình huống cụ thể, bạn sẽ diễn đạt trôi chảy các ý liên quan tới “${w2.w}” (${w2.shortVi || 'từ vựng'}).`,
        },
        w3 && {
          label: `Tổng kết chủ đề với “${w3.w}”`,
          cn: `整理完本课笔记后，我对“${w3.w}”的理解比以前更透彻了。`,
          py: `Zhěnglǐ wán běnkè bǐjì hòu, wǒ duì "${w3.py}" de lǐjiě bǐ yǐqián gèng tòuchè le.`,
          vi: `Sau khi ghi chú bài này, tôi hiểu về “${w3.w}” (${w3.shortVi || 'từ cốt lõi'}) sâu sắc hơn trước nhiều.`,
        },
      ];
    }

    // HSK 5-6 & HSK 7-9 formal / analytical sentences
    return [
      w0 && {
        label: `Văn phong chuyên sâu “${w0.w}”`,
        cn: `在深入探讨这一议题时，“${w0.w}”往往是不可忽视的核心概念。`,
        py: `Zài shēnrù tàntǎo zhè yī yìtí shí, "${w0.py}" wǎngwǎng shì bùkě hūshì de héxīn gàiniàn.`,
        vi: `Khi phân tích sâu chủ đề này, “${w0.w}” (${w0.shortVi || 'khái niệm trọng tâm'}) thường là yếu tố cốt lõi không thể bỏ qua.`,
      },
      w1 && {
        label: `Lập luận học thuật “${w1.w}”`,
        cn: `最新行业报告结合多个案例，客观评估了“${w1.w}”带来的长远影响。`,
        py: `Zuìxīn hángyè bàogào jiéhé duō gè ànlì, kèguān pínggū le "${w1.py}" dàilái de chángyuǎn yǐngxiǎng.`,
        vi: `Báo cáo chuyên ngành mới nhất đã kết hợp nhiều ví dụ để đánh giá khách quan tác động dài hạn của “${w1.w}” (${w1.shortVi || 'vấn đề chính'}).`,
      },
      w2 && {
        label: `Diễn đạt trang trọng “${w2.w}”`,
        cn: `无论是书面论述还是正式发言，恰当运用“${w2.w}”都能提升表达说服力。`,
        py: `Wúlùn shì shūmiàn lùnshù háishì zhèngshì fāyán, qiàdàng yùnyòng "${w2.py}" dōu néng tíshēng biǎodá shuōfúlì.`,
        vi: `Dù viết học thuật hay phát biểu chính thức, dùng chuẩn “${w2.w}” (${w2.shortVi || 'thuật ngữ'}) đều giúp lập luận thuyết phục hơn.`,
      },
      w3 && {
        label: `Liên hệ thực tiễn “${w3.w}”`,
        cn: `围绕“${w3.w}”展开思辨讨论，有助于全面把握这一领域的发展脉络。`,
        py: `Wéirào "${w3.py}" zhǎnkāi sībiàn tǎolùn, yǒuzhùyú quánmiàn bǎwò zhè yī lǐngyù de fāzhǎn màiluò.`,
        vi: `Thảo luận phản biện xoay quanh “${w3.w}” (${w3.shortVi || 'từ khóa'}) giúp nắm toàn diện mạch phát triển của lĩnh vực này.`,
      },
    ];
  };

  for (const cand of buildTemplates()) {
    if (!cand || examples.length >= 4) continue;
    examples.push({
      ...cand,
      tr: toTraditional(cand.cn),
    });
  }

  // Guarantee at least 4 examples even if topic had minimal words
  const padFallback = [
    {
      label: 'Luyện tập mở rộng',
      cn: `今天我认真复习了“${topic?.tc || '本主题'}”的核心表达。`,
      py: `Jīntiān wǒ rènzhēn fùxí le "${synthesizeSentencePinyin(topic?.tc || '', knownMap) || 'běn zhǔtí'}" de héxīn biǎodá.`,
      vi: `Hôm nay tôi ôn kỹ các cách diễn đạt trọng tâm của chủ đề “${topic?.tv || ''}”.`,
    },
  ];
  while (examples.length < 4) {
    const f = padFallback[examples.length % padFallback.length];
    examples.push({ ...f, tr: toTraditional(f.cn) });
  }

  return examples;
}

function mutatePinyinTone(py) {
  const s = String(py || '').trim();
  const swaps = [
    ['ā', 'á'], ['á', 'ǎ'], ['ǎ', 'à'], ['à', 'ā'],
    ['ē', 'é'], ['é', 'ě'], ['ě', 'è'], ['è', 'ē'],
    ['ī', 'í'], ['í', 'ǐ'], ['ǐ', 'ì'], ['ì', 'ī'],
    ['ō', 'ó'], ['ó', 'ǒ'], ['ǒ', 'ò'], ['ò', 'ō'],
    ['ū', 'ú'], ['ú', 'ǔ'], ['ǔ', 'ù'], ['ù', 'ū'],
  ];
  const variants = new Set();
  for (let pass = 0; pass < swaps.length && variants.size < 3; pass += 1) {
    const [from, to] = swaps[pass];
    if (s.includes(from)) {
      const next = s.replace(from, to);
      if (next !== s) variants.add(next);
    }
  }
  return Array.from(variants);
}

/**
 * Builds a deterministic 4-question 0-spoiler Mini-Quiz right inside the Topic lesson.
 */
function buildTopicMiniQuiz(topic, hydratedWords, examples) {
  const rng = makeRng(fnv1a(`topic_quiz_${topic?.id || '0'}`));
  const withVi = hydratedWords.filter((item) => item.w && item.shortVi);
  const pool = [...withVi, ...FALLBACK_QUIZ_DISTRACTORS];
  const quizzes = [];

  const ensureFour = (correct, cands, fallbackArr) => {
    const out = [correct];
    const seen = new Set([String(correct).toLowerCase()]);
    for (const c of [...cands, ...fallbackArr]) {
      if (out.length >= 4) break;
      const val = String(c || '').trim();
      if (!val || seen.has(val.toLowerCase())) continue;
      seen.add(val.toLowerCase());
      out.push(val);
    }
    return shuffleDet(out, rng);
  };

  // Q1: Hanzi -> Vietnamese meaning
  const w0 = pool[0];
  if (w0) {
    const distVi = shuffleDet(
      pool.filter((x) => x.w !== w0.w && x.shortVi && x.shortVi.toLowerCase() !== w0.shortVi.toLowerCase()),
      rng,
    ).map((x) => x.shortVi);
    quizzes.push({
      id: `${topic.id}_mq1`,
      type: 'meaning',
      protectPinyin: false,
      prompt: `Từ cốt lõi “${w0.w}”${w0.py ? ` {{py:(${w0.py})}}` : ''} trong chủ đề này mang nghĩa tiếng Việt là gì?`,
      options: ensureFour(w0.shortVi, distVi, ['thời gian rảnh', 'môi trường sống', 'kế hoạch làm việc', 'kinh nghiệm thực tế']),
      answer: w0.shortVi,
      explanation: `“${w0.w}”${w0.py ? ` {{py:(${w0.py})}}` : ''} có nghĩa là “${w0.shortVi}”.`,
    });
  }

  // Q2: Vietnamese meaning -> Hanzi
  const w1 = pool[1] || pool[0];
  if (w1) {
    const distW = shuffleDet(pool.filter((x) => x.w !== w1.w), rng).map((x) => x.w);
    quizzes.push({
      id: `${topic.id}_mq2`,
      type: 'vi_to_zh',
      protectPinyin: false,
      prompt: `Chọn chữ Hán chuẩn trong bài học tương ứng với nghĩa “${w1.shortVi}”:`,
      options: ensureFour(w1.w, distW, ['时间', '环境', '文化', '方法']),
      answer: w1.w,
      explanation: `Nghĩa “${w1.shortVi}” tương ứng với chữ Hán “${w1.w}”${w1.py ? ` {{py:(${w1.py})}}` : ''}.`,
    });
  }

  // Q3: Contextual fill-in-the-blank from topic examples (0-spoiler)
  const w2 = pool[2] || pool[0];
  if (w2) {
    const matchEx = examples.find((e) => e.cn.includes(w2.w));
    const blankSentence = matchEx
      ? matchEx.cn.split(w2.w).join('______')
      : `在今天学习的主题场景里，我们经常会用到“______”。`;
    const distW = shuffleDet(pool.filter((x) => x.w !== w2.w), rng).map((x) => x.w);
    quizzes.push({
      id: `${topic.id}_mq3`,
      type: 'cloze',
      protectPinyin: false,
      prompt: `Điền từ vựng chủ đề thích hợp vào chỗ trống (gợi ý nghĩa: “${w2.shortVi}”):\n${blankSentence}`,
      options: ensureFour(w2.w, distW, ['计划', '经验', '方法', '时间']),
      answer: w2.w,
      explanation: `Từ thích hợp điền vào chỗ trống là “${w2.w}”${w2.py ? ` {{py:(${w2.py})}}` : ''} (${w2.shortVi}).`,
    });
  }

  // Q4: Pinyin / Tone recognition (NO Pinyin in prompt; options use protectPinyin: true!)
  const w3 = pool.find((x, idx) => idx >= 3 && x.py) || pool.find((x) => x.py) || FALLBACK_QUIZ_DISTRACTORS[0];
  if (w3) {
    const mutated = mutatePinyinTone(w3.py);
    const otherPys = shuffleDet(
      pool.filter((x) => x.w !== w3.w && x.py && x.py !== w3.py),
      rng,
    ).map((x) => x.py);
    quizzes.push({
      id: `${topic.id}_mq4`,
      type: 'pinyin_tone',
      protectPinyin: true,
      prompt: `Chọn phiên âm Pinyin đọc chuẩn của từ “${w3.w}” (nghĩa: ${w3.shortVi}):`,
      options: ensureFour(w3.py, [...mutated, ...otherPys], ['shíjiān', 'huánjìng', 'wénhuà', 'jìhuà']),
      answer: w3.py,
      explanation: `Phiên âm chuẩn của “${w3.w}” là {{py:${w3.py}}}.`,
    });
  }

  return quizzes.slice(0, 4);
}

/**
 * Mounts the 1,600 HSK 3.0 Study Topics Studio inside `mountEl`.
 *
 * @param {HTMLElement} mountEl
 * @param {object} [hostAdapter] - `{ speakChinese, openWordDetail, recordActivity, showToast, getDisplayPrefs }`
 * @returns {{ setBand: (band: string) => void, search: (q: string) => void, destroy: () => void } | null}
 */
export function renderStudyTopics1600(mountEl, hostAdapter = {}) {
  if (!mountEl || typeof mountEl.ownerDocument === 'undefined') return null;
  const doc = mountEl.ownerDocument;

  const prev = mountedTopicsMap.get(mountEl);
  if (prev && typeof prev.destroy === 'function') {
    prev.destroy();
  }

  let destroyed = false;
  let searchDebounceTimer = null;
  let unsubPrefs = null;
  let unbindModalPeek = null;
  let unbindGridPeek = null;
  let activeOverlayEl = null;
  let activeModalPanelEl = null;
  let activeGridRootEl = null;
  let activeModalPinyinBtn = null;
  let activeModalViBtn = null;
  let activeModalSinoViBtn = null;
  let activeGridPinyinBtn = null;
  let activeGridViBtn = null;
  let activeGridSinoViBtn = null;

  const state = {
    loading: true,
    error: false,
    dataset: null,
    band: 'all', // 'all' | 'hsk1-2' | 'hsk3-4' | 'hsk5-6' | 'hsk7-9'
    category: 'all',
    query: '',
    page: 1,
    completedIds: loadCompletedTopicIds(),
    openTopic: null,
  };

  function syncPinyinBtnNode(btn, hideEx) {
    if (!btn) return;
    btn.classList.toggle('active', hideEx);
    btn.setAttribute('aria-pressed', hideEx ? 'true' : 'false');
    btn.textContent = hideEx ? '👁 Hiện Pinyin' : '👁 Ẩn Pinyin';
  }

  function syncViBtnNode(btn, hideVi) {
    if (!btn) return;
    btn.classList.toggle('active', hideVi);
    btn.setAttribute('aria-pressed', hideVi ? 'true' : 'false');
    btn.textContent = hideVi ? '👁 Hiện Tiếng Việt' : '👁 Ẩn Tiếng Việt';
  }

  function syncSinoViBtnNode(btn, hideSinoVi) {
    if (!btn) return;
    btn.classList.toggle('active', hideSinoVi);
    btn.setAttribute('aria-pressed', hideSinoVi ? 'true' : 'false');
    btn.textContent = hideSinoVi ? '👁 Hiện Hán Việt' : '👁 Ẩn Hán Việt';
  }

  function syncModalPinyinUi(prefs) {
    const activePrefs = prefs || readCurrentPrefs(hostAdapter);
    const hideEx = Boolean(activePrefs.hideExercisePinyin || activePrefs.hidePinyin);
    const hideVi = Boolean(activePrefs.hideVietnamese);
    const hideSinoVi = Boolean(activePrefs.hideSinoVi);
    if (activeModalPanelEl) {
      activeModalPanelEl.classList.toggle('exercise-hide-pinyin', hideEx);
    }
    if (activeGridRootEl) {
      activeGridRootEl.classList.toggle('exercise-hide-pinyin', hideEx);
    }
    syncPinyinBtnNode(activeModalPinyinBtn, hideEx);
    syncViBtnNode(activeModalViBtn, hideVi);
    syncSinoViBtnNode(activeModalSinoViBtn, hideSinoVi);
    syncPinyinBtnNode(activeGridPinyinBtn, hideEx);
    syncViBtnNode(activeGridViBtn, hideVi);
    syncSinoViBtnNode(activeGridSinoViBtn, hideSinoVi);
  }

  unsubPrefs = subscribeDisplayPrefs((prefs) => {
    syncModalPinyinUi(prefs);
  });

  function closeModal() {
    state.openTopic = null;
    if (typeof unbindModalPeek === 'function') {
      try {
        unbindModalPeek();
      } catch {
        // ignore
      }
      unbindModalPeek = null;
    }
    if (activeOverlayEl && activeOverlayEl.parentNode) {
      activeOverlayEl.parentNode.removeChild(activeOverlayEl);
    }
    activeOverlayEl = null;
    activeModalPanelEl = null;
    activeModalPinyinBtn = null;
    activeModalViBtn = null;
    activeModalSinoViBtn = null;
  }

  function onKeyDown(ev) {
    if (ev?.key === 'Escape' && activeOverlayEl) {
      closeModal();
    }
  }
  doc.addEventListener?.('keydown', onKeyDown);

  function openTopicModal(topic) {
    if (!topic || destroyed) return;
    closeModal();
    state.openTopic = topic;

    const hydratedWords = hydrateTopicWords(topic);
    const examples = buildTopicExamples(topic, hydratedWords);
    const miniQuizzes = buildTopicMiniQuiz(topic, hydratedWords, examples);

    const overlay = createEl(doc, 'div', 'topic-detail-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', topic.tv || 'Bài học chủ đề HSK 3.0');
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    const panel = createEl(doc, 'div', 'topic-detail-panel v3-practice-scope');
    panel.setAttribute('data-exercise-scope', '1');
    activeOverlayEl = overlay;
    activeModalPanelEl = panel;
    unbindModalPeek = bindClickToPeek(panel);

    // 1. Header
    const head = createEl(doc, 'div', 'topic-detail-head');
    const headInfo = createEl(doc, 'div', '');

    const tagsRow = createEl(doc, 'div', 'hc-seed-meta-bar');
    tagsRow.style.marginTop = '0';
    tagsRow.style.marginBottom = '6px';
    tagsRow.appendChild(createEl(doc, 'span', 'topic-band-tag', BAND_LABEL_MAP[topic.b] || topic.b || 'HSK 3.0'));
    tagsRow.appendChild(createEl(doc, 'span', 'hc-ex-badge', topic.c || 'Chủ đề'));
    const doneTag = createEl(
      doc,
      'span',
      `hc-ex-badge hc-ex-badge-gold${state.completedIds.has(topic.id) ? '' : ' hidden'}`,
      '✓ Đã học',
    );
    tagsRow.appendChild(doneTag);
    headInfo.appendChild(tagsRow);

    headInfo.appendChild(createEl(doc, 'h3', 'topic-title-vi vp-vi', topic.tv || ''));

    const cnRow = createEl(doc, 'div', 'hsk-timer-actions');
    cnRow.style.marginTop = '4px';
    cnRow.appendChild(createCnSpan(doc, topic.tc || '', '', 'topic-title-cn'));
    if (topic.tc && typeof hostAdapter?.speakChinese === 'function') {
      const spkTitleBtn = createEl(doc, 'button', 'ex-spk-btn', '🔊');
      spkTitleBtn.type = 'button';
      spkTitleBtn.title = 'Nghe tiêu đề tiếng Trung';
      spkTitleBtn.addEventListener('click', () => hostAdapter.speakChinese(topic.tc));
      cnRow.appendChild(spkTitleBtn);
    }
    headInfo.appendChild(cnRow);

    if (topic.d) {
      const desc = createEl(doc, 'p', 'muted-sm vp-vi', topic.d);
      desc.style.margin = '6px 0 0 0';
      headInfo.appendChild(desc);
    }
    head.appendChild(headInfo);

    const headControls = createEl(doc, 'div', 'hsk-timer-actions');
    const pyToggleBtn = createEl(doc, 'button', 'hc-ex-pinyin-btn', '👁 Ẩn Pinyin');
    pyToggleBtn.type = 'button';
    pyToggleBtn.setAttribute('data-ex-pinyin-toggle', '1');
    pyToggleBtn.setAttribute('aria-pressed', 'false');
    pyToggleBtn.addEventListener('click', () => {
      const next = toggleHideExercisePinyin();
      syncModalPinyinUi(next);
    });
    activeModalPinyinBtn = pyToggleBtn;

    const viToggleBtn = createEl(doc, 'button', 'hc-ex-vi-btn hc-ex-pinyin-btn', '👁 Ẩn Tiếng Việt');
    viToggleBtn.type = 'button';
    viToggleBtn.setAttribute('data-ex-vi-toggle', '1');
    viToggleBtn.setAttribute('aria-pressed', 'false');
    viToggleBtn.addEventListener('click', () => {
      const next = toggleHideVietnamese();
      syncModalPinyinUi(next);
      if (next.hideVietnamese) {
        hostAdapter?.showToast?.('Đã ẩn nghĩa Tiếng Việt — chạm trực tiếp vào chữ mờ để hé xem!');
      } else {
        hostAdapter?.showToast?.('Đã hiện lại nghĩa Tiếng Việt.');
      }
    });
    activeModalViBtn = viToggleBtn;

    const sinoViToggleBtn = createEl(doc, 'button', 'hc-ex-sinovi-btn hc-ex-pinyin-btn', '👁 Ẩn Hán Việt');
    sinoViToggleBtn.type = 'button';
    sinoViToggleBtn.setAttribute('data-ex-sinovi-toggle', '1');
    sinoViToggleBtn.setAttribute('aria-pressed', 'false');
    sinoViToggleBtn.addEventListener('click', () => {
      const next = toggleHideSinoVi();
      syncModalPinyinUi(next);
      if (next.hideSinoVi) {
        hostAdapter?.showToast?.('Đã ẩn âm Hán Việt — chạm trực tiếp vào chữ mờ để hé xem!');
      } else {
        hostAdapter?.showToast?.('Đã hiện lại âm Hán Việt.');
      }
    });
    activeModalSinoViBtn = sinoViToggleBtn;

    const closeBtn = createEl(doc, 'button', 'btn btn-surface-sm', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Đóng bài học');
    closeBtn.addEventListener('click', closeModal);

    headControls.appendChild(pyToggleBtn);
    headControls.appendChild(viToggleBtn);
    headControls.appendChild(sinoViToggleBtn);
    headControls.appendChild(closeBtn);
    head.appendChild(headControls);
    panel.appendChild(head);

    syncModalPinyinUi(readCurrentPrefs(hostAdapter));

    // 2. Body
    const body = createEl(doc, 'div', 'topic-detail-body');

    // 2a. Grammar Focus Card
    if (topic.g) {
      const gramBox = createEl(doc, 'div', 'topic-grammar-box');
      const gramLabel = createEl(doc, 'div', 'kicker', '📐 TRỌNG TÂM NGỮ PHÁP');
      gramLabel.style.marginBottom = '4px';
      gramBox.appendChild(gramLabel);
      const gramText = createEl(doc, 'div', '');
      appendStructuredText(doc, gramText, topic.g);
      gramBox.appendChild(gramText);
      body.appendChild(gramBox);
    }

    // 2b. Core Vocabulary (8-15 real HSK 3.0 words, hydrated < 1ms via getIndexEntrySync)
    const vocabSec = createEl(doc, 'section', '');
    vocabSec.appendChild(
      createEl(
        doc,
        'h4',
        '',
        `📚 Từ vựng cốt lõi (${hydratedWords.length} từ HSK 3.0 — chạm từ để tra sâu 4+ ví dụ & bài tập)`,
      ),
    );
    const vocabGrid = createEl(doc, 'div', 'topic-vocab-grid');
    for (const item of hydratedWords) {
      const vCard = createEl(doc, 'div', 'topic-vocab-item');
      vCard.setAttribute('role', 'button');
      vCard.tabIndex = 0;

      const left = createEl(doc, 'div', '');
      const topLine = createEl(doc, 'div', 'hsk-timer-actions');
      topLine.appendChild(createCnSpan(doc, item.w, item.tr, 'topic-vocab-hanzi'));
      if (item.py) {
        appendStructuredText(doc, topLine, ` {{py:${item.py}}}`, { pinyinClass: 'topic-vocab-py' });
      }
      if (item.hsk) {
        topLine.appendChild(createEl(doc, 'span', 'hc-ex-badge', item.hsk));
      }
      left.appendChild(topLine);

      left.appendChild(
        createEl(
          doc,
          'div',
          'topic-vocab-vi vp-vi',
          item.shortVi || item.vi || 'Bấm để tra chi tiết từ điển',
        ),
      );
      vCard.appendChild(left);

      const right = createEl(doc, 'div', 'hsk-timer-actions');
      if (typeof hostAdapter?.speakChinese === 'function') {
        const spk = createEl(doc, 'button', 'ex-spk-btn', '🔊');
        spk.type = 'button';
        spk.title = `Nghe phát âm ${item.w}`;
        spk.addEventListener('click', (ev) => {
          ev.stopPropagation();
          hostAdapter.speakChinese(item.w);
        });
        right.appendChild(spk);
      }
      vCard.appendChild(right);

      const openWord = () => {
        closeModal();
        hostAdapter?.openWordDetail?.(item.w);
      };
      vCard.addEventListener('click', openWord);
      vCard.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openWord();
        }
      });

      vocabGrid.appendChild(vCard);
    }
    vocabSec.appendChild(vocabGrid);
    body.appendChild(vocabSec);

    // 2c. >= 4 Contextual Bilingual Examples
    const exSec = createEl(doc, 'section', '');
    exSec.appendChild(createEl(doc, 'h4', '', `💬 ${examples.length} Câu ví dụ tình huống song ngữ`));
    const exList = createEl(doc, 'div', 'topic-examples-list');

    examples.forEach((ex, idx) => {
      const row = createEl(doc, 'div', 'hc-inline-ex-row');
      const headLine = createEl(doc, 'div', 'hsk-exam-card-top');
      headLine.appendChild(createEl(doc, 'span', 'hc-ex-badge', `Ví dụ ${idx + 1} · ${ex.label}`));
      if (typeof hostAdapter?.speakChinese === 'function') {
        const spk = createEl(doc, 'button', 'ex-spk-btn', '🔊');
        spk.type = 'button';
        spk.title = 'Nghe đọc ví dụ';
        spk.addEventListener('click', () => hostAdapter.speakChinese(ex.cn));
        headLine.appendChild(spk);
      }
      row.appendChild(headLine);

      const cnLine = createEl(doc, 'div', '');
      cnLine.style.marginTop = '5px';
      cnLine.style.fontSize = '15.5px';
      cnLine.style.fontWeight = '700';
      cnLine.appendChild(createCnSpan(doc, ex.cn, ex.tr, ''));
      row.appendChild(cnLine);

      if (ex.py) {
        const pyLine = createEl(doc, 'div', '');
        pyLine.style.marginTop = '2px';
        appendStructuredText(doc, pyLine, `{{py:${ex.py}}}`, { pinyinClass: 'topic-vocab-py' });
        row.appendChild(pyLine);
      }

      if (ex.vi) {
        const viLine = createEl(doc, 'div', 'vp-vi muted-sm');
        viLine.style.marginTop = '3px';
        appendStructuredText(doc, viLine, ex.vi);
        row.appendChild(viLine);
      }

      exList.appendChild(row);
    });
    exSec.appendChild(exList);
    body.appendChild(exSec);

    // 2d. 4-Question 0-Spoiler Mini-Quiz
    const quizSec = createEl(doc, 'section', '');
    const qHead = createEl(doc, 'div', 'hsk-exam-card-top');
    qHead.appendChild(createEl(doc, 'h4', '', `⚡ Mini-Quiz kiểm tra nhanh (${miniQuizzes.length} câu · 0-Spoiler)`));
    const scorePill = createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', `Điểm: 0/${miniQuizzes.length}`);
    qHead.appendChild(scorePill);
    quizSec.appendChild(qHead);

    let quizScore = 0;
    let quizAnswered = 0;
    const quizList = createEl(doc, 'div', 'topic-examples-list');
    quizList.style.marginTop = '8px';

    miniQuizzes.forEach((mq, idx) => {
      const qCard = createEl(doc, 'div', 'hsk-q-card');
      const qText = createEl(doc, 'div', '');
      qText.style.whiteSpace = 'pre-wrap';
      qText.style.fontWeight = '700';
      appendStructuredText(doc, qText, `Câu ${idx + 1}: ${mq.prompt}`, {
        protectPinyin: Boolean(mq.protectPinyin),
      });
      qCard.appendChild(qText);

      const optsGrid = createEl(doc, 'div', 'hsk-opt-list');
      const expEl = createEl(doc, 'div', 'hsk-review-item hidden');
      expEl.style.marginTop = '8px';
      let locked = false;
      const btns = [];

      mq.options.forEach((opt, oIdx) => {
        const val = String(opt);
        const btn = createEl(doc, 'button', 'hsk-opt-btn');
        btn.type = 'button';
        btn.dataset.val = val;
        btn.appendChild(createEl(doc, 'span', 'v3-opt-letter', `${String.fromCharCode(65 + oIdx)}.`));
        const optSpan = createEl(doc, 'span', '');
        if (mq.protectPinyin) {
          appendStructuredText(doc, optSpan, `{{py:${val}}}`, { protectPinyin: true });
        } else if (HANZI_RE.test(val)) {
          optSpan.appendChild(createCnSpan(doc, val, '', ''));
        } else {
          appendStructuredText(doc, optSpan, val);
        }
        btn.appendChild(optSpan);

        btn.addEventListener('click', () => {
          if (locked) return;
          locked = true;
          quizAnswered += 1;
          const ok = val === mq.answer;
          if (ok) {
            quizScore += 1;
            btn.classList.add('correct');
          } else {
            btn.classList.add('wrong');
            for (const b of btns) {
              if (b.dataset.val === mq.answer) b.classList.add('correct');
            }
          }
          for (const b of btns) b.disabled = true;

          scorePill.textContent = `Điểm: ${quizScore}/${miniQuizzes.length} (đã làm ${quizAnswered}/${miniQuizzes.length})`;
          expEl.textContent = '';
          expEl.classList.remove('hidden');
          expEl.classList.toggle('is-wrong', !ok);
          appendStructuredText(
            doc,
            expEl,
            `${ok ? '✅ Chính xác! ' : '❌ Chưa đúng. '}${mq.explanation}`,
            { protectPinyin: Boolean(mq.protectPinyin) },
          );
          hostAdapter?.recordActivity?.('study_topic_quiz');
        });

        btns.push(btn);
        optsGrid.appendChild(btn);
      });

      qCard.appendChild(optsGrid);
      qCard.appendChild(expEl);
      quizList.appendChild(qCard);
    });

    quizSec.appendChild(quizList);
    body.appendChild(quizSec);

    // 2e. Mark Completed Action Bar
    const actionsRow = createEl(doc, 'div', 'topic-detail-actions');
    const markBtn = createEl(doc, 'button', 'btn btn-coral', '');
    markBtn.type = 'button';

    function syncMarkBtn() {
      const done = state.completedIds.has(topic.id);
      markBtn.textContent = done
        ? '✅ Đã học chủ đề này (bấm để bỏ đánh dấu)'
        : '✓ Đánh dấu đã học chủ đề này';
      doneTag.classList.toggle('hidden', !done);
    }
    syncMarkBtn();

    markBtn.addEventListener('click', () => {
      if (state.completedIds.has(topic.id)) {
        state.completedIds.delete(topic.id);
        hostAdapter?.showToast?.(`Đã bỏ đánh dấu chủ đề “${topic.tv}”.`);
      } else {
        state.completedIds.add(topic.id);
        hostAdapter?.recordActivity?.('study_topic_complete');
        hostAdapter?.showToast?.(`🎉 Đã hoàn thành chủ đề “${topic.tv}” (${state.completedIds.size}/1.600)!`);
      }
      saveCompletedTopicIds(state.completedIds);
      syncMarkBtn();
      renderMainStudio();
    });

    const closeFooterBtn = createEl(doc, 'button', 'btn btn-surface-sm', 'Đóng bài học');
    closeFooterBtn.type = 'button';
    closeFooterBtn.addEventListener('click', closeModal);

    actionsRow.appendChild(markBtn);
    actionsRow.appendChild(closeFooterBtn);
    body.appendChild(actionsRow);

    panel.appendChild(body);
    overlay.appendChild(panel);
    (doc.body || mountEl).appendChild(overlay);
  }

  // ===========================================================================
  // MAIN CATALOG STUDIO RENDERER
  // ===========================================================================
  function renderMainStudio() {
    if (destroyed) return;
    if (typeof unbindGridPeek === 'function') {
      try {
        unbindGridPeek();
      } catch {
        // ignore
      }
      unbindGridPeek = null;
    }
    activeGridPinyinBtn = null;
    activeGridViBtn = null;
    activeGridSinoViBtn = null;
    activeGridRootEl = null;
    mountEl.textContent = '';

    const root = createEl(doc, 'div', 'topics1600-studio');
    activeGridRootEl = root;
    mountEl.appendChild(root);
    unbindGridPeek = bindClickToPeek(root);

    const totalCount = state.dataset?.total || state.dataset?.total_topics || 1600;
    const completedCount = state.completedIds.size;

    // 1. Overview Hero
    const hero = createEl(doc, 'div', 'topics1600-hero');
    const heroLeft = createEl(doc, 'div', '');
    heroLeft.appendChild(createEl(doc, 'span', 'kicker', 'KHO CHỦ ĐỀ CHUẨN HSK 3.0 · 4 BẬC · 68 LĨNH VỰC'));
    heroLeft.appendChild(createEl(doc, 'h2', '', '1.600 chủ đề học tập chuẩn HSK 3.0'));
    heroLeft.appendChild(
      createEl(
        doc,
        'p',
        'muted-sm',
        'Mỗi chủ đề gồm ngữ pháp trọng tâm, 8–15 từ vựng HSK 3.0 thật, 4+ câu ví dụ tình huống song ngữ và Mini-Quiz kiểm tra nhanh 0ms.',
      ),
    );
    hero.appendChild(heroLeft);

    const heroStats = createEl(doc, 'div', 'hsk-studio-stats');
    const c1 = createEl(doc, 'span', 'hsk-stat-chip');
    c1.appendChild(createEl(doc, 'strong', '', `${totalCount.toLocaleString('vi-VN')}`));
    c1.appendChild(doc.createTextNode('Chủ đề'));

    const c2 = createEl(doc, 'span', 'hsk-stat-chip');
    c2.appendChild(createEl(doc, 'strong', '', `${completedCount}/${totalCount}`));
    c2.appendChild(doc.createTextNode('Đã hoàn thành'));

    const pct = totalCount > 0 ? ((completedCount / totalCount) * 100).toFixed(1) : '0.0';
    const c3 = createEl(doc, 'span', 'hsk-stat-chip');
    c3.appendChild(createEl(doc, 'strong', '', `${pct}%`));
    c3.appendChild(doc.createTextNode('Tiến độ cá nhân'));

    heroStats.appendChild(c1);
    heroStats.appendChild(c2);
    heroStats.appendChild(c3);
    hero.appendChild(heroStats);
    root.appendChild(hero);

    // Loading state
    if (state.loading) {
      const loadBox = createEl(doc, 'div', 'hsk-q-card');
      loadBox.appendChild(createEl(doc, 'h3', '', '⏳ Đang nạp kho 1.600 chủ đề học tập HSK 3.0...'));
      loadBox.appendChild(createEl(doc, 'p', 'muted-sm', 'Dữ liệu chỉ tải 1 lần duy nhất và mở từng chủ đề trong 0ms.'));
      root.appendChild(loadBox);
      return;
    }

    // Error / Empty state with Retry
    if (state.error || !state.dataset || !Array.isArray(state.dataset.topics) || state.dataset.topics.length === 0) {
      const errBox = createEl(doc, 'div', 'hsk-offline-notice');
      errBox.appendChild(createEl(doc, 'h3', '', '📡 Không tải được dữ liệu 1.600 chủ đề lúc này'));
      errBox.appendChild(
        createEl(
          doc,
          'p',
          '',
          'Vui lòng kiểm tra kết nối mạng rồi bấm Thử lại để nạp kho 1.600 chủ đề HSK 3.0.',
        ),
      );
      const retryBtn = createEl(doc, 'button', 'btn btn-coral-sm', '🔄 Thử tải lại');
      retryBtn.type = 'button';
      retryBtn.addEventListener('click', loadDataset);
      errBox.appendChild(retryBtn);
      root.appendChild(errBox);
      return;
    }

    // 2. Band Selector: 4 HSK 3.0 Band Cards + `Tất cả (1.600)` Tab
    const allBandRow = createEl(doc, 'div', 'hc-hsk-pills');
    const allBtn = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.band === 'all' ? ' active' : ''}`,
      `📚 Tất cả (${totalCount.toLocaleString('vi-VN')})`,
    );
    allBtn.type = 'button';
    allBtn.dataset.band = 'all';
    allBtn.addEventListener('click', () => {
      state.band = 'all';
      state.category = 'all';
      state.page = 1;
      renderMainStudio();
    });
    allBandRow.appendChild(allBtn);

    const bandCounts = state.dataset.bands || {};
    for (const bc of BAND_CARDS) {
      const quickPill = createEl(
        doc,
        'button',
        `hc-hsk-pill${state.band === bc.id ? ' active' : ''}`,
        `${bc.label} (${bandCounts[bc.id] ?? 400})`,
      );
      quickPill.type = 'button';
      quickPill.dataset.bandQuick = bc.id;
      quickPill.addEventListener('click', () => {
        state.band = bc.id;
        state.category = 'all';
        state.page = 1;
        renderMainStudio();
      });
      allBandRow.appendChild(quickPill);
    }
    root.appendChild(allBandRow);

    const bandsGrid = createEl(doc, 'div', 'topics1600-bands');
    for (const bc of BAND_CARDS) {
      const bTopics = state.dataset.topics.filter((t) => t.b === bc.id);
      const bDone = bTopics.filter((t) => state.completedIds.has(t.id)).length;
      const btn = createEl(
        doc,
        'button',
        `topics1600-band-btn${state.band === bc.id ? ' active' : ''}`,
      );
      btn.type = 'button';
      btn.dataset.band = bc.id;
      btn.appendChild(createEl(doc, 'span', 'topics1600-band-title', `${bc.label} (${bandCounts[bc.id] ?? 400})`));
      btn.appendChild(createEl(doc, 'span', 'topics1600-band-count', `${bc.countLabel} · ${bDone} đã học`));
      btn.addEventListener('click', () => {
        state.band = state.band === bc.id ? 'all' : bc.id;
        state.category = 'all';
        state.page = 1;
        renderMainStudio();
      });
      bandsGrid.appendChild(btn);
    }
    root.appendChild(bandsGrid);

    // 3. Category Pills + Instant Search (debounced 120ms)
    const filtersRow = createEl(doc, 'div', 'topics1600-filters');

    const catPillsWrap = createEl(doc, 'div', 'topics1600-cat-pills');
    const availableCats =
      state.band === 'all'
        ? (state.dataset.categories || [])
        : (state.dataset.band_categories?.[state.band] || []);

    const allCatBtn = createEl(
      doc,
      'button',
      `hc-hsk-pill${state.category === 'all' ? ' active' : ''}`,
      'Tất cả lĩnh vực',
    );
    allCatBtn.type = 'button';
    allCatBtn.addEventListener('click', () => {
      state.category = 'all';
      state.page = 1;
      renderResultsOnly();
    });
    catPillsWrap.appendChild(allCatBtn);

    const catButtons = [allCatBtn];
    for (const catName of availableCats) {
      const cBtn = createEl(
        doc,
        'button',
        `hc-hsk-pill${state.category === catName ? ' active' : ''}`,
        catName,
      );
      cBtn.type = 'button';
      cBtn.dataset.category = catName;
      cBtn.addEventListener('click', () => {
        state.category = catName;
        state.page = 1;
        renderResultsOnly();
      });
      catPillsWrap.appendChild(cBtn);
      catButtons.push(cBtn);
    }

    const searchInput = doc.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'hsk-writing-area';
    searchInput.style.minHeight = '40px';
    searchInput.style.padding = '8px 12px';
    searchInput.style.fontSize = '13.5px';
    searchInput.placeholder = '🔍 Tìm chủ đề (Việt không dấu, Hán tự, ngữ pháp, từ vựng)...';
    searchInput.value = state.query;

    searchInput.addEventListener('input', () => {
      const nextVal = searchInput.value;
      if (searchDebounceTimer !== null) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        searchDebounceTimer = null;
        state.query = nextVal;
        state.page = 1;
        renderResultsOnly();
      }, 120);
    });

    filtersRow.appendChild(catPillsWrap);
    filtersRow.appendChild(searchInput);
    root.appendChild(filtersRow);

    const resultsMeta = createEl(doc, 'div', 'hsk-catalog-toolbar');
    const resultsMount = createEl(doc, 'div', '');
    root.appendChild(resultsMeta);
    root.appendChild(resultsMount);

    function renderResultsOnly() {
      // Sync category active styles without losing input focus!
      for (const b of catButtons) {
        const isAll = !b.dataset.category;
        b.classList.toggle('active', isAll ? state.category === 'all' : b.dataset.category === state.category);
      }

      const matched = searchStudyTopics(state.query, state.band, state.category, 0);
      const totalPages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;

      const startIdx = (state.page - 1) * PAGE_SIZE;
      const endIdx = Math.min(matched.length, startIdx + PAGE_SIZE);
      const pageTopics = matched.slice(startIdx, endIdx);

      resultsMeta.textContent = '';
      resultsMeta.appendChild(
        createEl(
          doc,
          'span',
          'muted-sm',
          matched.length > 0
            ? `Tìm thấy ${matched.length.toLocaleString('vi-VN')} chủ đề · Hiển thị ${startIdx + 1}–${endIdx} (Trang ${state.page}/${totalPages})`
            : 'Không tìm thấy chủ đề nào khớp từ khóa.',
        ),
      );

      const toolbarRight = createEl(doc, 'div', 'hsk-timer-actions');
      const gridPyBtn = createEl(doc, 'button', 'hc-ex-pinyin-btn', '👁 Ẩn Pinyin');
      gridPyBtn.type = 'button';
      gridPyBtn.setAttribute('data-ex-pinyin-toggle', '1');
      gridPyBtn.setAttribute('aria-pressed', 'false');
      gridPyBtn.addEventListener('click', () => {
        const next = toggleHideExercisePinyin();
        syncModalPinyinUi(next);
      });
      activeGridPinyinBtn = gridPyBtn;

      const gridViBtn = createEl(doc, 'button', 'hc-ex-vi-btn hc-ex-pinyin-btn', '👁 Ẩn Tiếng Việt');
      gridViBtn.type = 'button';
      gridViBtn.setAttribute('data-ex-vi-toggle', '1');
      gridViBtn.setAttribute('aria-pressed', 'false');
      gridViBtn.addEventListener('click', () => {
        const next = toggleHideVietnamese();
        syncModalPinyinUi(next);
      });
      activeGridViBtn = gridViBtn;

      const gridSinoViBtn = createEl(doc, 'button', 'hc-ex-sinovi-btn hc-ex-pinyin-btn', '👁 Ẩn Hán Việt');
      gridSinoViBtn.type = 'button';
      gridSinoViBtn.setAttribute('data-ex-sinovi-toggle', '1');
      gridSinoViBtn.setAttribute('aria-pressed', 'false');
      gridSinoViBtn.addEventListener('click', () => {
        const next = toggleHideSinoVi();
        syncModalPinyinUi(next);
      });
      activeGridSinoViBtn = gridSinoViBtn;

      toolbarRight.appendChild(gridPyBtn);
      toolbarRight.appendChild(gridViBtn);
      toolbarRight.appendChild(gridSinoViBtn);

      if (state.query || state.category !== 'all' || state.band !== 'all') {
        const clearBtn = createEl(doc, 'button', 'btn btn-surface-sm', '↺ Xóa bộ lọc');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          state.band = 'all';
          state.category = 'all';
          state.query = '';
          state.page = 1;
          renderMainStudio();
        });
        toolbarRight.appendChild(clearBtn);
      }

      resultsMeta.appendChild(toolbarRight);
      syncModalPinyinUi(readCurrentPrefs(hostAdapter));

      resultsMount.textContent = '';

      if (pageTopics.length === 0) {
        const empty = createEl(doc, 'div', 'hsk-offline-notice');
        empty.textContent = 'Không có chủ đề khớp truy vấn hiện tại — hãy thử từ khóa ngắn hơn hoặc đổi bậc HSK.';
        resultsMount.appendChild(empty);
        return;
      }

      const grid = createEl(doc, 'div', 'topics1600-grid');
      for (const topic of pageTopics) {
        const isDone = state.completedIds.has(topic.id);
        const card = createEl(doc, 'button', `topic-card${isDone ? ' is-done' : ''}`);
        card.type = 'button';
        card.dataset.topicId = topic.id;

        const topWrap = createEl(doc, 'div', '');
        const headRow = createEl(doc, 'div', 'topic-card-head');
        headRow.appendChild(createEl(doc, 'span', 'topic-band-tag', BAND_LABEL_MAP[topic.b] || topic.b || 'HSK'));
        headRow.appendChild(createEl(doc, 'span', 'topic-cat-tag', topic.c || ''));
        if (isDone) {
          headRow.appendChild(createEl(doc, 'span', 'hc-ex-badge hc-ex-badge-gold', '✓ Đã học'));
        }
        topWrap.appendChild(headRow);

        const titleVi = createEl(doc, 'h3', 'topic-title-vi vp-vi', topic.tv || '');
        titleVi.style.marginTop = '8px';
        topWrap.appendChild(titleVi);

        const titleCn = createEl(doc, 'div', 'topic-title-cn');
        titleCn.appendChild(createCnSpan(doc, topic.tc || '', '', ''));
        topWrap.appendChild(titleCn);

        if (topic.d) {
          const desc = createEl(doc, 'p', 'topic-desc vp-vi', topic.d);
          desc.style.marginTop = '6px';
          topWrap.appendChild(desc);
        }

        const words = Array.isArray(topic.w) ? topic.w : [];
        if (words.length > 0) {
          const preview = createEl(doc, 'div', 'topic-words-preview');
          preview.style.marginTop = '8px';
          for (const w of words.slice(0, 5)) {
            const chip = createEl(doc, 'span', 'topic-word-chip');
            chip.appendChild(createCnSpan(doc, w, '', ''));
            preview.appendChild(chip);
          }
          if (words.length > 5) {
            preview.appendChild(createEl(doc, 'span', 'muted-sm', `+${words.length - 5}`));
          }
          topWrap.appendChild(preview);
        }

        card.appendChild(topWrap);

        const foot = createEl(doc, 'div', 'topic-card-foot');
        foot.appendChild(createEl(doc, 'span', '', `${words.length} từ HSK · 4 ví dụ · Quiz`));
        foot.appendChild(createEl(doc, 'span', '', isDone ? 'Ôn lại →' : 'Học ngay →'));
        card.appendChild(foot);

        card.addEventListener('click', () => openTopicModal(topic));
        grid.appendChild(card);
      }
      resultsMount.appendChild(grid);

      // Compact windowed pagination (24 cards/page)
      if (totalPages > 1) {
        const pager = createEl(doc, 'div', 'hsk-pager');
        pager.style.marginTop = '14px';

        const prevBtn = createEl(doc, 'button', 'hsk-page-btn', '‹ Trước');
        prevBtn.type = 'button';
        prevBtn.disabled = state.page <= 1;
        prevBtn.addEventListener('click', () => {
          if (state.page > 1) {
            state.page -= 1;
            renderResultsOnly();
          }
        });
        pager.appendChild(prevBtn);

        const pageNums = new Set([1, totalPages]);
        for (let p = Math.max(1, state.page - 2); p <= Math.min(totalPages, state.page + 2); p += 1) {
          pageNums.add(p);
        }
        const sortedPages = Array.from(pageNums).sort((a, b) => a - b);
        let lastP = 0;
        for (const p of sortedPages) {
          if (lastP > 0 && p - lastP > 1) {
            const dots = createEl(doc, 'span', 'muted-sm', '…');
            dots.style.padding = '0 4px';
            pager.appendChild(dots);
          }
          const pBtn = createEl(
            doc,
            'button',
            `hsk-page-btn${p === state.page ? ' active' : ''}`,
            String(p),
          );
          pBtn.type = 'button';
          pBtn.addEventListener('click', () => {
            state.page = p;
            renderResultsOnly();
          });
          pager.appendChild(pBtn);
          lastP = p;
        }

        const nextBtn = createEl(doc, 'button', 'hsk-page-btn', 'Sau ›');
        nextBtn.type = 'button';
        nextBtn.disabled = state.page >= totalPages;
        nextBtn.addEventListener('click', () => {
          if (state.page < totalPages) {
            state.page += 1;
            renderResultsOnly();
          }
        });
        pager.appendChild(nextBtn);
        resultsMount.appendChild(pager);
      }
    }

    renderResultsOnly();
  }

  async function loadDataset() {
    state.loading = true;
    state.error = false;
    renderMainStudio();

    try {
      const payload = await getStudyTopics1600();
      if (destroyed) return;
      if (payload && Array.isArray(payload.topics) && payload.topics.length > 0) {
        state.dataset = payload;
        state.loading = false;
        state.error = false;
      } else {
        state.dataset = null;
        state.loading = false;
        state.error = true;
      }
    } catch {
      if (destroyed) return;
      state.dataset = null;
      state.loading = false;
      state.error = true;
    }
    renderMainStudio();
  }

  function setBand(band) {
    state.band = normalizeBandArg(band);
    state.category = 'all';
    state.page = 1;
    renderMainStudio();
  }

  function search(q) {
    state.query = String(q ?? '');
    state.page = 1;
    renderMainStudio();
  }

  function destroy() {
    destroyed = true;
    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    closeModal();
    if (typeof unbindGridPeek === 'function') {
      try {
        unbindGridPeek();
      } catch {
        // ignore
      }
      unbindGridPeek = null;
    }
    activeGridPinyinBtn = null;
    activeGridViBtn = null;
    activeGridSinoViBtn = null;
    activeGridRootEl = null;
    doc.removeEventListener?.('keydown', onKeyDown);
    if (typeof unsubPrefs === 'function') {
      try {
        unsubPrefs();
      } catch {
        // ignore
      }
      unsubPrefs = null;
    }
    if (mountedTopicsMap.get(mountEl) === controller) {
      mountedTopicsMap.delete(mountEl);
    }
  }

  const controller = {
    setBand,
    search,
    destroy,
  };

  mountedTopicsMap.set(mountEl, controller);
  loadDataset();
  return controller;
}
