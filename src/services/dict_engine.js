/**
 * Tier 1 + Tier 3 — Hanzii-Grade Bilingual Sharded Dictionary Engine
 * Zero external npm dependencies; runs identically in Browser ES Modules & Node 20+.
 *
 * Sharding hash: 32-bit FNV-1a (& 31 => 32 shards: 00.json .. 1f.json),
 * guaranteed bit-for-bit identical to Python `scripts/build_dictionary_db.py`.
 */

import { extractJsonFromAiText } from '../core/gemini_guard.js';
import { SCRIPT_MODES, normalizeScriptMode } from '../core/v3_contracts.js';
import { loadLocalVocab } from './cloud_sync.js';
import { ensureTenExamplesPerSense, hydrateCorpusExIndex } from './sense_example_engine.js';
import { hydrateGrammarCurated } from './grammar_realism_engine.js';

const STORAGE_KEYS = {
  AI_CACHE: 'alibaba_dict_ai_cache_v1',
  USER_NOTES: 'alibaba_dict_user_notes_v1',
  LOOKUP_COUNTS: 'alibaba_dict_lookup_counts_v1',
  LOCAL_VOCAB: 'alibaba_hanzii_vocab_v1',
};

const MODEL_FALLBACK_CHAIN = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;
const VI_DIACRITIC_RE = /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/;
const DIRTY_TRAD_RE = /(?:阿裡巴巴|麵子|下麵|鬆花江|臺風|公裡|十裡|萬裡|裡程|裏)/;
const LI_GUARD_BEFORE_SET = new Set(
  Array.from('一二两兩三四五六七八九十百千万萬公英海华華市阿巴德路苏蘇克弗奥奧莫哈萨薩居故')
);
const ZAI_LI_RE = /在([\u4e00-\u9fff]{1,8})里(?![程面长長方巴山人谚諺])/g;
const CHAR_INDEX_CAP = 20;

// Compact built-in S2T/T2S fallback tables used before s2t_map.json finishes loading
const BUILTIN_S2T_PHRASES = Object.freeze({
  阿里巴巴: '阿里巴巴',
  面子: '面子',
  下面: '下面',
  上面: '上面',
  前面: '前面',
  后面: '後面',
  对面: '對面',
  里面: '裡面',
  外面: '外面',
  面条: '麵條',
  面包: '麵包',
  面粉: '麵粉',
  松花江: '松花江',
  公里: '公里',
  十里: '十里',
  万里: '萬里',
  里程: '里程',
  里程碑: '里程碑',
  台风: '颱風',
  台湾: '台灣',
  台北: '台北',
  头发: '頭髮',
  发货: '發貨',
  发现: '發現',
  发展: '發展',
  这里: '這裡',
  那里: '那裡',
  哪里: '哪裡',
  家里: '家裡',
  心里: '心裡',
  手里: '手裡',
  楼里: '樓裡',
  干净: '乾淨',
  干活: '幹活',
  皇后: '皇后',
  以后: '以後',
  然后: '然後',
  复习: '複習',
  复杂: '複雜',
  钟表: '鐘錶',
  一只: '一隻',
  只有: '只有',
  采购: '採購',
  供应商: '供應商',
  学习: '學習',
  报价: '報價',
  样品: '樣品',
  清关: '清關',
  裁缝: '裁縫',
  习惯: '習慣',
  喜欢: '喜歡',
  时间: '時間',
  经济: '經濟',
  环境: '環境',
  影响: '影響',
  关系: '關係',
  经验: '經驗',
  解决: '解決',
  汉语: '漢語',
  词典: '詞典',
  练习: '練習',
  翻译: '翻譯',
  阅读: '閱讀',
});

const BUILTIN_S2T_CHARS = Object.freeze({
  里: '里',
  面: '面',
  干: '干',
  后: '後',
  发: '發',
  台: '台',
  复: '復',
  学: '學',
  习: '習',
  应: '應',
  缝: '縫',
  采: '採',
  购: '購',
  报: '報',
  价: '價',
  样: '樣',
  货: '貨',
  关: '關',
  风: '風',
  头: '頭',
  条: '條',
  来: '來',
  们: '們',
  这: '這',
  个: '個',
  时: '時',
  间: '間',
  国: '國',
  语: '語',
  汉: '漢',
  说: '說',
  话: '話',
  读: '讀',
  写: '寫',
  听: '聽',
  见: '見',
  经: '經',
  济: '濟',
  环: '環',
  响: '響',
  欢: '歡',
  惯: '慣',
  万: '萬',
  钟: '鐘',
  为: '為',
  对: '對',
  点: '點',
  动: '動',
  词: '詞',
  义: '義',
  练: '練',
  题: '題',
  译: '譯',
  问: '問',
  网: '網',
  电: '電',
  脑: '腦',
  机: '機',
  车: '車',
  门: '門',
  开: '開',
  书: '書',
  买: '買',
  卖: '賣',
  钱: '錢',
  贵: '貴',
  单: '單',
  产: '產',
  质: '質',
  运: '運',
  输: '輸',
  厂: '廠',
  业: '業',
  务: '務',
  乐: '樂',
  爱: '愛',
  亲: '親',
  体: '體',
  会: '會',
  认: '認',
  识: '識',
  记: '記',
  错: '錯',
  难: '難',
  简: '簡',
  系: '係',
  验: '驗',
  决: '決',
  展: '展',
  净: '淨',
  杂: '雜',
  广: '廣',
  数: '數',
  据: '據',
});

const BUILTIN_T2S_PHRASES = Object.freeze({
  乾隆: '乾隆',
  乾坤: '乾坤',
  乾卦: '乾卦',
  乾清宮: '乾清宫',
  頭髪: '头发',
  頭髮: '头发',
  颱風: '台风',
  臺灣: '台湾',
  鐘錶: '钟表',
  麵條: '面条',
  供應商: '供应商',
  採購: '采购',
  學習: '学习',
});

const BUILTIN_T2S_CHARS = Object.freeze({
  學: '学',
  習: '习',
  應: '应',
  縫: '缝',
  採: '采',
  購: '购',
  妳: '你',
  颱: '台',
  臺: '台',
  風: '风',
  頭: '头',
  髪: '发',
  髮: '发',
  發: '发',
  裡: '里',
  裏: '里',
  麵: '面',
  幹: '干',
  乾: '干',
  後: '后',
  複: '复',
  復: '复',
  報: '报',
  價: '价',
  樣: '样',
  貨: '货',
  關: '关',
  條: '条',
  來: '来',
  們: '们',
  這: '这',
  個: '个',
  時: '时',
  間: '间',
  國: '国',
  語: '语',
  漢: '汉',
  說: '说',
  話: '话',
  讀: '读',
  寫: '写',
  聽: '听',
  見: '见',
  經: '经',
  濟: '济',
  環: '环',
  響: '响',
  歡: '欢',
  慣: '惯',
  萬: '万',
  鐘: '钟',
  錶: '表',
  隻: '只',
  為: '为',
  對: '对',
  點: '点',
  動: '动',
  詞: '词',
  義: '义',
  練: '练',
  題: '题',
  譯: '译',
  問: '问',
  網: '网',
  電: '电',
  腦: '脑',
  機: '机',
  車: '车',
  門: '门',
  開: '开',
  書: '书',
  買: '买',
  賣: '卖',
  錢: '钱',
  貴: '贵',
  單: '单',
  產: '产',
  質: '质',
  運: '运',
  輸: '输',
  廠: '厂',
  業: '业',
  務: '务',
  樂: '乐',
  愛: '爱',
  親: '亲',
  體: '体',
  會: '会',
  認: '认',
  識: '识',
  記: '记',
  錯: '错',
  難: '难',
  簡: '简',
  鬆: '松',
  餘: '余',
  參: '参',
  麼: '么',
  淨: '净',
  廣: '广',
  係: '系',
  驗: '验',
  決: '决',
  雜: '杂',
  數: '数',
  據: '据',
  館: '馆',
  廳: '厅',
  飯: '饭',
  樓: '楼',
  處: '处',
  週: '周',
  邊: '边',
});

// Safe storage fallback when running in Node.js (where globalThis.localStorage is undefined)
const memoryStorage = new Map();

function readStoreJson(key, fallback) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const raw = globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    }
  } catch {
    // fall through to memoryStorage
  }
  return memoryStorage.has(key) ? memoryStorage.get(key) : fallback;
}

function writeStoreJson(key, value) {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(key, JSON.stringify(value));
      return true;
    }
  } catch {
    // fall through to memoryStorage
  }
  memoryStorage.set(key, value);
  return true;
}

/**
 * Exact 32-bit FNV-1a shard hash matching Python:
 *   h = 0x811c9dc5
 *   for ch in hanzi: h ^= ord(ch); h = (h * 0x01000193) & 0xffffffff
 *   return f"{h & 31:02x}"
 */
export function fnv1aShardHex(hanzi) {
  let h = 0x811c9dc5;
  for (const ch of String(hanzi || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 31).toString(16).padStart(2, '0');
}

/**
 * Strips Vietnamese diacritics (and Pinyin tone marks) for ultra-forgiving search:
 * "bụng" -> "bung", "ĐỖ TỬ" -> "do tu", "nhà cung cấp" -> "nha cung cap".
 */
export function normalizeVi(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u4DBF\u4E00-\u9FFF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePinyinCompact(py) {
  return normalizeVi(py).replace(/v/g, 'u').replace(/\s+/g, '');
}

function normalizePinyinSpaced(py) {
  return normalizeVi(py).replace(/v/g, 'u');
}

function cleanBaseUrl(baseUrl) {
  return String(baseUrl || './data/dict').replace(/\/+$/, '');
}

const ALL_HSK3_LEVEL_KEYS = Object.freeze(['1', '2', '3', '4', '5', '6', '7-9']);
const HSK3_LEVEL_TO_LABEL = Object.freeze({
  '1': 'HSK 1',
  '2': 'HSK 2',
  '3': 'HSK 3',
  '4': 'HSK 4',
  '5': 'HSK 5',
  '6': 'HSK 6',
  '7-9': 'HSK 7-9',
});
const HSK_BONUS_MAP = Object.freeze({
  '1': 720,
  '2': 580,
  '3': 440,
  '4': 300,
  '5': 180,
  '6': 90,
  '7-9': 20,
});

const VI_SURNAME_KEEP_RE = /^họ\s+(?:tên|hàng|tộc|và\s+tên|kép)(?:\s|$)/i;
const VI_SURNAME_BRACKET_RE = /(^|[;,/|；，])\s*họ\s*\[[^\]]*\](?=\s*(?:[;,/|；，]|$))/gi;
const VI_LT_CL_CLAUSE_RE = /(?:LT|CL|Lượng\s+từ)\s*:[^;；]*/gi;

function parseHskLevelKey(hsk) {
  const raw = String(hsk || '').trim().toUpperCase();
  if (!raw) return '';
  const m = raw.match(/^(?:HSK\s*)?(7\s*[-–—]\s*9|[1-9])$/);
  if (!m) return '';
  const token = m[1].replace(/\s+/g, '').replace(/[–—]/g, '-');
  if (token === '7' || token === '8' || token === '9' || token === '7-9') return '7-9';
  return token;
}

function getHskBonus(hsk) {
  const key = parseHskLevelKey(hsk);
  return key ? (HSK_BONUS_MAP[key] || 0) : 0;
}

function isHsk1to3Key(hskKey) {
  return hskKey === '1' || hskKey === '2' || hskKey === '3';
}

function computeRankBonus(rank) {
  const n = Number(rank);
  const safeRank = Number.isFinite(n) && n > 0 ? n : 999999;
  return Math.round(350 / (1 + Math.log10(Math.max(1, safeRank))));
}

function isSingleCharPlainLatin(qNorm, hasViDiacritics) {
  return !hasViDiacritics && qNorm.length === 1 && /^[a-z]$/.test(qNorm);
}

/**
 * Cleans Vietnamese dictionary gloss for accurate search matching:
 * - Strips bracketed metadata `(...)`, `（...）`, `[...]`, `【...】` (and truncated unclosed tails)
 * - Strips measure-word metadata `LT:...`, `CL:...`, `Lượng từ:...`
 * - Strips surname metadata `họ [...]` and leading `họ ` prefix (preserving real words like `họ tên`, `họ hàng`)
 * - Splits meanings by `;`, `/`, `|`, `,` into structured primary/secondary/full + normalized forms.
 */
export function cleanViForSearch(rawVi) {
  const raw = String(rawVi || '').trim();
  if (!raw) {
    return {
      primary: '',
      secondary: '',
      full: '',
      primaryNorm: '',
      secondaryNorm: '',
      fullNorm: '',
      segmentsNorm: [],
    };
  }

  // Fast path: plain single-segment Vietnamese string with no metadata markers or delimiters
  if (
    raw.indexOf('(') === -1 &&
    raw.indexOf('[') === -1 &&
    raw.indexOf('（') === -1 &&
    raw.indexOf('【') === -1 &&
    raw.indexOf(':') === -1 &&
    raw.indexOf(';') === -1 &&
    raw.indexOf(',') === -1 &&
    raw.indexOf('/') === -1 &&
    raw.indexOf('|') === -1 &&
    raw.indexOf('；') === -1 &&
    raw.indexOf('，') === -1 &&
    !/^họ\s+/i.test(raw)
  ) {
    const cleanText = raw.replace(/\s+/g, ' ');
    const norm = normalizeVi(cleanText);
    if (!norm) {
      return {
        primary: '',
        secondary: '',
        full: '',
        primaryNorm: '',
        secondaryNorm: '',
        fullNorm: '',
        segmentsNorm: [],
      };
    }
    return {
      primary: cleanText,
      secondary: '',
      full: cleanText,
      primaryNorm: norm,
      secondaryNorm: '',
      fullNorm: norm,
      segmentsNorm: [norm],
    };
  }

  let s = raw;
  const hasBracket =
    s.indexOf('(') !== -1 ||
    s.indexOf('[') !== -1 ||
    s.indexOf('（') !== -1 ||
    s.indexOf('【') !== -1;
  const hadBracketSurname = hasBracket && s.indexOf('[') !== -1 && /họ\s*\[/i.test(s);

  // 1. Strip surname-with-bracket metadata (e.g. "họ [Ye3]") before removing brackets
  if (hadBracketSurname) {
    s = s.replace(VI_SURNAME_BRACKET_RE, '$1');
  }

  // 2. Strip bracketed metadata (...), （...）, [...], 【...】 + truncated unclosed tails
  if (hasBracket) {
    let prev;
    let guard = 0;
    do {
      prev = s;
      s = s
        .replace(/\([^()]*\)/g, ' ')
        .replace(/（[^（）]*）/g, ' ')
        .replace(/\[[^\[\]]*\]/g, ' ')
        .replace(/【[^【】]*】/g, ' ');
      guard += 1;
    } while (s !== prev && guard < 4);
    s = s.replace(/[\(（\[【][^\)）\]】]*$/g, ' ');
  }

  // 3. Strip measure-word clauses LT:..., CL:..., Lượng từ:...
  if (s.indexOf(':') !== -1) {
    s = s.replace(VI_LT_CL_CLAUSE_RE, '');
  }

  // 4. Split on ; / | , (and fullwidth ； ，)
  const rawParts = s.split(/[;,/|；，]/);
  const cleanParts = [];
  const segmentsNorm = [];
  const seenNorm = new Set();

  for (let i = 0; i < rawParts.length; i += 1) {
    let seg = rawParts[i].replace(/\s+/g, ' ').trim();
    if (!seg) continue;

    const c0 = seg.charCodeAt(0);
    if (c0 === 104 || c0 === 72) {
      // Drop duplicate bare "họ" on surname entries that carried "họ [Pinyin]"
      if (hadBracketSurname && /^họ$/i.test(seg)) continue;

      // Strip leading surname prefix "họ " unless it's a real Vietnamese compound ("họ tên", "họ hàng", ...)
      if (/^họ\s+/i.test(seg) && !VI_SURNAME_KEEP_RE.test(seg)) {
        seg = seg.replace(/^họ\s+/i, '').trim();
        if (!seg) continue;
      }
    }

    const norm = normalizeVi(seg);
    if (!norm || seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    cleanParts.push(seg);
    segmentsNorm.push(norm);
  }

  if (cleanParts.length === 0) {
    return {
      primary: '',
      secondary: '',
      full: '',
      primaryNorm: '',
      secondaryNorm: '',
      fullNorm: '',
      segmentsNorm: [],
    };
  }

  const primary = cleanParts[0];
  const secondary = cleanParts.length > 1 ? cleanParts.slice(1).join('; ') : '';
  const full = cleanParts.join('; ');
  const primaryNorm = segmentsNorm[0];
  const secondaryNorm = segmentsNorm.length > 1 ? segmentsNorm.slice(1).join(' ') : '';
  const fullNorm = segmentsNorm.join(' ');

  return {
    primary,
    secondary,
    full,
    primaryNorm,
    secondaryNorm,
    fullNorm,
    segmentsNorm,
  };
}

function resolveTopics1600Url(baseUrl) {
  if (!baseUrl) {
    const dictBase = String(state.baseUrl || './data/dict').replace(/\/+$/, '');
    if (dictBase.endsWith('/data/dict')) {
      return `${dictBase.slice(0, -'/data/dict'.length)}/data/study/topics_1600.json`;
    }
    if (dictBase === 'data/dict') {
      return 'data/study/topics_1600.json';
    }
    return './data/study/topics_1600.json';
  }
  const clean = String(baseUrl).trim().replace(/\/+$/, '');
  if (!clean || clean === '.') return './data/study/topics_1600.json';
  if (/\.json$/i.test(clean)) return clean;
  if (clean.endsWith('/data/study') || clean === 'data/study') return `${clean}/topics_1600.json`;
  if (clean.endsWith('/data/dict')) {
    return `${clean.slice(0, -'/data/dict'.length)}/data/study/topics_1600.json`;
  }
  if (clean === 'data/dict') return 'data/study/topics_1600.json';
  return `${clean}/data/study/topics_1600.json`;
}

function resolveDictV8Base(baseUrl) {
  const clean = cleanBaseUrl(baseUrl || state.baseUrl);
  if (clean.endsWith('/data/dict_v8') || clean === 'data/dict_v8') return clean;
  if (clean.endsWith('/data/dict')) {
    return `${clean.slice(0, -'/data/dict'.length)}/data/dict_v8`;
  }
  if (clean === 'data/dict') return 'data/dict_v8';
  if (clean.endsWith('/dict')) {
    return `${clean.slice(0, -'/dict'.length)}/dict_v8`;
  }
  if (clean === 'dict') return 'dict_v8';
  return `${clean}_v8`;
}

// Built-in minimal fallback data so the app never looks empty if offline before first load
const BUILTIN_FALLBACK_RADICALS = [
  { no: 9, r: '人', r_trad: '人', r_simp: '人', py: 'rén', hv: 'NHÂN', vi: 'người', strokes: 2, strokes_trad: 2, strokes_simp: 2, variants_trad: ['亻', '𠆢'], variants_simp: ['亻', '𠆢'], has_simp_diff: false },
  { no: 30, r: '口', r_trad: '口', r_simp: '口', py: 'kǒu', hv: 'KHẨU', vi: 'miệng', strokes: 3, strokes_trad: 3, strokes_simp: 3, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 32, r: '土', r_trad: '土', r_simp: '土', py: 'tǔ', hv: 'THỔ', vi: 'đất', strokes: 3, strokes_trad: 3, strokes_simp: 3, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 38, r: '女', r_trad: '女', r_simp: '女', py: 'nǚ', hv: 'NỮ', vi: 'phụ nữ', strokes: 3, strokes_trad: 3, strokes_simp: 3, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 39, r: '子', r_trad: '子', r_simp: '子', py: 'zǐ', hv: 'TỬ', vi: 'con cái', strokes: 3, strokes_trad: 3, strokes_simp: 3, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 61, r: '心', r_trad: '心', r_simp: '心', py: 'xīn', hv: 'TÂM', vi: 'tim, lòng', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: ['忄', '⺗'], variants_simp: ['忄', '⺗'], has_simp_diff: false },
  { no: 64, r: '手', r_trad: '手', r_simp: '手', py: 'shǒu', hv: 'THỦ', vi: 'tay', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: ['扌', '龵'], variants_simp: ['扌', '龵'], has_simp_diff: false },
  { no: 72, r: '日', r_trad: '日', r_simp: '日', py: 'rì', hv: 'NHẬT', vi: 'mặt trời, ngày', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 74, r: '月', r_trad: '月', r_simp: '月', py: 'yuè', hv: 'NGUYỆT', vi: 'mặt trăng, tháng', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 75, r: '木', r_trad: '木', r_simp: '木', py: 'mù', hv: 'MỘC', vi: 'cây gỗ', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: [], variants_simp: [], has_simp_diff: false },
  { no: 85, r: '水', r_trad: '水', r_simp: '水', py: 'shuǐ', hv: 'THỦY', vi: 'nước', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: ['氵', '氺'], variants_simp: ['氵', '氺'], has_simp_diff: false },
  { no: 86, r: '火', r_trad: '火', r_simp: '火', py: 'huǒ', hv: 'HỎA', vi: 'lửa', strokes: 4, strokes_trad: 4, strokes_simp: 4, variants_trad: ['灬'], variants_simp: ['灬'], has_simp_diff: false },
  { no: 130, r: '肉', r_trad: '肉', r_simp: '肉', py: 'ròu', hv: 'NHỤC', vi: 'thịt, cơ thể', strokes: 6, strokes_trad: 6, strokes_simp: 6, variants_trad: ['⺼', '月'], variants_simp: ['⺼', '月'], has_simp_diff: false },
  { no: 120, r: '糸', r_trad: '糸', r_simp: '糸', py: 'mì', hv: 'MỊCH', vi: 'sợi tơ', strokes: 6, strokes_trad: 6, strokes_simp: 3, variants_trad: ['糹'], variants_simp: ['纟'], has_simp_diff: true },
  { no: 149, r: '言', r_trad: '言', r_simp: '言', py: 'yán', hv: 'NGÔN', vi: 'lời nói', strokes: 7, strokes_trad: 7, strokes_simp: 2, variants_trad: ['訁'], variants_simp: ['讠'], has_simp_diff: true },
  { no: 154, r: '貝', r_trad: '貝', r_simp: '贝', py: 'bèi', hv: 'BỐI', vi: 'vỏ sò, tiền bạc', strokes: 7, strokes_trad: 7, strokes_simp: 4, variants_trad: [], variants_simp: ['贝'], has_simp_diff: true },
  { no: 162, r: '辵', r_trad: '辵', r_simp: '辵', py: 'chuò', hv: 'SƯỚC', vi: 'bước đi', strokes: 7, strokes_trad: 7, strokes_simp: 3, variants_trad: ['辶', '⻌', '⻍'], variants_simp: ['辶'], has_simp_diff: true },
];

const BUILTIN_SHOWCASE_FALLBACK = [
  { w: '肚子', py: 'dùzi', hv: 'ĐỖ TỬ', vi: 'bụng; cái bụng; bắp; lòng, tâm', hsk: 'HSK 4', rad: '肉' },
  { w: '缝', py: 'fèng', hv: 'PHÙNG', vi: 'kẽ, kẽ hở, khe; mối ghép, đường may; may, khâu', hsk: 'HSK 7-9', rad: '糸' },
  { w: '阿里巴巴', py: 'Ālǐbābā', hv: 'A LÝ BA BA', vi: 'Alibaba (tập đoàn & sàn thương mại điện tử B2B hàng đầu Trung Quốc)', hsk: 'Thương mại', rad: '阜' },
  { w: '供应商', py: 'gōngyìngshāng', hv: 'CUNG ỨNG THƯƠNG', vi: 'nhà cung cấp; đơn vị cung ứng', hsk: 'HSK 6', rad: '人' },
  { w: '采购', py: 'cǎigòu', hv: 'THÁI CẤU', vi: 'thu mua; mua sắm số lượng lớn; đặt mua hàng', hsk: 'HSK 5', rad: '手' },
  { w: '报价', py: 'bàojià', hv: 'BÁO GIÁ', vi: 'báo giá; bảng báo giá; mức giá chào bán', hsk: 'HSK 6', rad: '手' },
  { w: '样品', py: 'yàngpǐn', hv: 'DẠNG PHẨM', vi: 'hàng mẫu; sản phẩm mẫu; vật mẫu', hsk: 'HSK 6', rad: '木' },
  { w: '发货', py: 'fāhuò', hv: 'PHÁT HÓA', vi: 'giao hàng; xuất hàng; gửi hàng đi', hsk: 'HSK 5', rad: '癶' },
  { w: '物流', py: 'wùliú', hv: 'VẬT LƯU', vi: 'logistics; vận chuyển hàng hóa; kho vận', hsk: 'HSK 5', rad: '牛' },
  { w: '清关', py: 'qīngguān', hv: 'THANH QUAN', vi: 'thông quan; làm thủ tục hải quan', hsk: 'HSK 7-9', rad: '水' },
  { w: '学习', py: 'xuéxí', hv: 'HỌC TẬP', vi: 'học tập; học hỏi; nghiên cứu', hsk: 'HSK 1', rad: '子' },
  { w: '文化', py: 'wénhuà', hv: 'VĂN HÓA', vi: 'văn hóa; trình độ học vấn; nền văn minh', hsk: 'HSK 3', rad: '文' },
  { w: '朋友', py: 'péngyou', hv: 'BẰNG HỮU', vi: 'bạn bè; người bạn', hsk: 'HSK 1', rad: '月' },
  { w: '时间', py: 'shíjiān', hv: 'THỜI GIAN', vi: 'thời gian; thì giờ; khoảng thời gian', hsk: 'HSK 2', rad: '日' },
  { w: '工作', py: 'gōngzuò', hv: 'CÔNG TÁC', vi: 'công việc; làm việc; vận hành', hsk: 'HSK 1', rad: '工' },
  { w: '方便', py: 'fāngbiàn', hv: 'PHƯƠNG TIỆN', vi: 'thuận tiện, tiện lợi; dư dả', hsk: 'HSK 3', rad: '方' },
  { w: '喜欢', py: 'xǐhuan', hv: 'HỈ HOAN', vi: 'thích; yêu thích; vui mừng', hsk: 'HSK 1', rad: '口' },
  { w: '习惯', py: 'xíguàn', hv: 'TẬP QUÁN', vi: 'thói quen; tập quán; quen với', hsk: 'HSK 3', rad: '羽' },
];

const SHOWCASE_PREFERRED_ORDER = [
  '肚子', '缝', '阿里巴巴', '供应商', '采购', '报价', '样品', '发货', '物流', '清关',
  '学习', '文化', '朋友', '时间', '工作', '方便', '喜欢', '习惯',
  '胃', '裁缝', '解决', '经验', '发展', '经济', '环境', '影响', '重要', '需要', '关系',
];

const state = {
  initialized: false,
  initPromise: null,
  baseUrl: './data/dict',
  meta: null,
  searchRecords: [], // Pre-normalized search_index (+ ext) records for <15ms search
  exactRecordMap: new Map(), // Map<hanzi, record> for O(1) dedup & lookup
  extLoaded: false,
  extPromise: null,
  extBaseUrl: null,
  idleTimerHandle: null,
  idleTimerType: null,
  curatedRich: {},
  curatedRecords: [],
  radicalsList: BUILTIN_FALLBACK_RADICALS.slice(),
  radicalByChar: new Map(BUILTIN_FALLBACK_RADICALS.map((r) => [r.r, r])),
  charsMap: {}, // { '肚': { rad, hv, decomp, vi } }
  radicalToChars: new Map(), // Map<radicalChar, Set<hanziChar>>
  shardCache: new Map(), // Map<shardKey, Object>
  singleCharIndex: new Map(), // Map<singleHanzi, record>
  charToWordsIndex: null, // Lazy Map<hanziChar, record[]> for O(1) related word lookup
  // S2T / T2S tables
  s2tLoaded: false,
  s2tChars: BUILTIN_S2T_CHARS,
  s2tPhrases: BUILTIN_S2T_PHRASES,
  t2sChars: BUILTIN_T2S_CHARS,
  t2sPhrases: BUILTIN_T2S_PHRASES,
  s2tMaxPhraseLen: 4,
  t2sMaxPhraseLen: 4,
  // Memoized sample pool & localStorage vocab revision tracking
  lastLocalVocabRaw: null,
  localVocabRevision: 0,
  cachedNotebookRecords: null,
  samplePoolCacheKey: '',
  samplePoolByLimit: new Map(),
  // v4.0 HSK 3.0 levels, frequency bands & 1,600 study topics
  hsk3Loaded: false,
  hsk3LevelsRaw: null,
  hsk3MetaByWord: new Map(),
  hsk3PoolCache: new Map(),
  singleCharsByFreqBands: null,
  studyTopics1600: null,
  studyTopicsPromise: null,
  studyTopicsSearchIndex: null,
  // v7.0 Synonyms & Antonyms offline index + O(1) lazy VI-gloss synonym fallback
  synAntLoaded: false,
  synAntMap: null,
  viPrimaryToWordsIndex: null,
  // v8.0 Deep Polysemy, 5,808 Idioms, 2,034 Colloquial 2027, Curated Grammar & Corpus Examples
  polysemyDeepMap: {},
  idiomsMap: {},
  idiomsList: [],
  idiomsMeta: null,
  colloquialCuratedMap: {},
  colloquialMinedMap: {},
  colloquialList: [],
  colloquialCategories: [],
  colloquialMeta: null,
  heritageSupplementMap: {},
  v8Loaded: false,
  v8Promise: null,
  v8BaseUrl: null,
  grammarCuratedCount: 0,
  corpusExIndexedWords: 0,
  corpusExUniqueSentences: 0,
};

function computeMaxPhraseLen(phraseObj, minCap = 4) {
  let maxLen = minCap;
  if (!phraseObj || typeof phraseObj !== 'object') return maxLen;
  for (const key of Object.keys(phraseObj)) {
    if (key.length > maxLen) maxLen = key.length;
  }
  return Math.min(12, maxLen);
}

function applyS2TMap(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const hasAny =
    (payload.s2t_chars && typeof payload.s2t_chars === 'object') ||
    (payload.s2t_phrases && typeof payload.s2t_phrases === 'object') ||
    (payload.t2s_chars && typeof payload.t2s_chars === 'object') ||
    (payload.t2s_phrases && typeof payload.t2s_phrases === 'object');
  if (!hasAny) return false;

  state.s2tChars = payload.s2t_chars && typeof payload.s2t_chars === 'object'
    ? payload.s2t_chars
    : BUILTIN_S2T_CHARS;
  state.s2tPhrases = payload.s2t_phrases && typeof payload.s2t_phrases === 'object'
    ? payload.s2t_phrases
    : BUILTIN_S2T_PHRASES;
  state.t2sChars = payload.t2s_chars && typeof payload.t2s_chars === 'object'
    ? payload.t2s_chars
    : BUILTIN_T2S_CHARS;
  state.t2sPhrases = payload.t2s_phrases && typeof payload.t2s_phrases === 'object'
    ? payload.t2s_phrases
    : BUILTIN_T2S_PHRASES;
  state.s2tMaxPhraseLen = computeMaxPhraseLen(state.s2tPhrases, 4);
  state.t2sMaxPhraseLen = computeMaxPhraseLen(state.t2sPhrases, 4);
  state.s2tLoaded = true;
  return true;
}

function invalidateDerivedCaches() {
  state.samplePoolCacheKey = '';
  state.samplePoolByLimit.clear();
  state.charToWordsIndex = null;
  state.hsk3PoolCache.clear();
  state.singleCharsByFreqBands = null;
  state.viPrimaryToWordsIndex = null;
}

function cancelIdleExtLoad() {
  if (!state.idleTimerHandle) return;
  try {
    if (state.idleTimerType === 'ric' && typeof globalThis.cancelIdleCallback === 'function') {
      globalThis.cancelIdleCallback(state.idleTimerHandle);
    } else {
      clearTimeout(state.idleTimerHandle);
    }
  } catch {
    // Ignore timer cancellation issues
  }
  state.idleTimerHandle = null;
  state.idleTimerType = null;
}

function scheduleIdleExtLoad(baseUrl) {
  if (state.extLoaded || state.extPromise || state.idleTimerHandle) return;
  if (typeof globalThis.fetch !== 'function') return;
  const run = () => {
    state.idleTimerHandle = null;
    state.idleTimerType = null;
    if (!state.extLoaded && !state.extPromise && state.baseUrl === baseUrl) {
      ensureFullIndexLoaded(baseUrl).catch(() => {});
    }
  };
  if (typeof globalThis.requestIdleCallback === 'function') {
    state.idleTimerType = 'ric';
    state.idleTimerHandle = globalThis.requestIdleCallback(run, { timeout: 1500 });
  } else {
    state.idleTimerType = 'timeout';
    const handle = setTimeout(run, 150);
    if (handle && typeof handle.unref === 'function') {
      handle.unref();
    }
    state.idleTimerHandle = handle;
  }
}

function fmmConvert(text, charMap, phraseMap, maxPhraseLen) {
  const str = String(text || '');
  if (!str || !HANZI_CHAR_RE.test(str)) return str;
  let out = '';
  const n = str.length;
  for (let i = 0; i < n; ) {
    let matched = false;
    const limit = Math.min(maxPhraseLen, n - i);
    for (let len = limit; len >= 2; len -= 1) {
      const sub = str.slice(i, i + len);
      if (Object.prototype.hasOwnProperty.call(phraseMap, sub)) {
        out += phraseMap[sub];
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const cp = str.codePointAt(i);
      const step = cp > 0xffff ? 2 : 1;
      const ch = step === 2 ? str.slice(i, i + 2) : str[i];
      if (Object.prototype.hasOwnProperty.call(phraseMap, ch)) {
        out += phraseMap[ch];
      } else if (Object.prototype.hasOwnProperty.call(charMap, ch)) {
        out += charMap[ch];
      } else {
        out += ch;
      }
      i += step;
    }
  }
  return out;
}

/**
 * Converts Simplified Chinese text (word or sentence) to accurate Traditional Chinese:
 * - Honors clean `entryTr` when matching the exact headword length (unless overridden by `s2t_phrases` or dirty).
 * - Applies longest-match `s2t_phrases` first, then `s2t_chars`, then guarded `在...里` → `在...裡`.
 */
export function toTraditional(text, entryTr = '') {
  const str = String(text ?? '');
  if (!str || !HANZI_CHAR_RE.test(str)) return str;

  if (Object.prototype.hasOwnProperty.call(state.s2tPhrases, str)) {
    return state.s2tPhrases[str];
  }

  const candidateTr = String(entryTr || '').trim();
  if (candidateTr && !DIRTY_TRAD_RE.test(candidateTr)) {
    const strLen = str.length <= 12 ? Array.from(str).length : -1;
    if (strLen > 0 && Array.from(candidateTr).length === strLen) {
      return candidateTr;
    }
  }

  const converted = fmmConvert(str, state.s2tChars, state.s2tPhrases, state.s2tMaxPhraseLen);
  if (!converted.includes('里') || !converted.includes('在')) {
    return converted;
  }
  return converted.replace(ZAI_LI_RE, (full, mid) => {
    const prevChar = mid[mid.length - 1];
    if (LI_GUARD_BEFORE_SET.has(prevChar)) return full;
    return `在${mid}裡`;
  });
}

/**
 * Converts Traditional Chinese text to canonical Simplified Chinese:
 * Longest-match `t2s_phrases` first, then `t2s_chars`.
 */
export function toSimplified(text) {
  const str = String(text ?? '');
  if (!str || !HANZI_CHAR_RE.test(str)) return str;
  return fmmConvert(str, state.t2sChars, state.t2sPhrases, state.t2sMaxPhraseLen);
}

/**
 * Formats Simplified Chinese text according to scriptMode ('simplified' | 'traditional' | 'both').
 * In 'both' mode, returns `${simp} (${trad})` only when `trad !== simp`.
 */
export function formatScriptText(simpText, entryTr = '', scriptMode = SCRIPT_MODES.SIMPLIFIED) {
  const simp = String(simpText ?? '');
  if (!simp) return '';
  const mode = normalizeScriptMode(scriptMode, SCRIPT_MODES.SIMPLIFIED);
  if (mode === SCRIPT_MODES.SIMPLIFIED) return simp;
  const trad = toTraditional(simp, entryTr);
  if (mode === SCRIPT_MODES.TRADITIONAL) return trad;
  return trad && trad !== simp ? `${simp} (${trad})` : simp;
}

/**
 * Returns statistics for the active S2T/T2S conversion tables.
 */
export function getS2TStats() {
  return {
    loaded: state.s2tLoaded,
    s2t_chars: Object.keys(state.s2tChars).length,
    s2t_phrases: Object.keys(state.s2tPhrases).length,
    t2s_chars: Object.keys(state.t2sChars).length,
    t2s_phrases: Object.keys(state.t2sPhrases).length,
    s2t_max_phrase_len: state.s2tMaxPhraseLen,
    t2s_max_phrase_len: state.t2sMaxPhraseLen,
  };
}

function normalizeRadicalEntry(raw, fallbackIndex = 1) {
  if (!raw || typeof raw !== 'object') return null;
  const r = String(raw.r || raw.r_trad || raw.r_simp || '').trim();
  if (!r) return null;
  const rTrad = String(raw.r_trad || r).trim();
  const rSimp = String(raw.r_simp || rTrad).trim();
  const strokesTrad = Number(raw.strokes_trad || raw.strokes) || 1;
  const strokesSimp = Number(raw.strokes_simp || strokesTrad) || strokesTrad;
  const variantsTrad = Array.isArray(raw.variants_trad)
    ? raw.variants_trad.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const variantsSimp = Array.isArray(raw.variants_simp)
    ? raw.variants_simp.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const hasSimpDiff = typeof raw.has_simp_diff === 'boolean'
    ? raw.has_simp_diff
    : (rSimp !== rTrad || strokesSimp !== strokesTrad || variantsSimp.join(',') !== variantsTrad.join(','));
  return {
    ...raw,
    no: Number(raw.no) || fallbackIndex,
    r,
    r_trad: rTrad,
    r_simp: rSimp,
    strokes: Number(raw.strokes) || strokesTrad,
    strokes_trad: strokesTrad,
    strokes_simp: strokesSimp,
    variants_trad: variantsTrad,
    variants_simp: variantsSimp,
    has_simp_diff: hasSimpDiff,
  };
}

function rebuildRadicalMaps(radicalsPayload) {
  const rawList = Array.isArray(radicalsPayload?.radicals) && radicalsPayload.radicals.length > 0
    ? radicalsPayload.radicals
    : BUILTIN_FALLBACK_RADICALS.slice();

  const normalized = rawList
    .map((item, i) => normalizeRadicalEntry(item, i + 1))
    .filter(Boolean);

  state.radicalsList = normalized.slice().sort((a, b) => {
    const ds = (Number(a.strokes) || 0) - (Number(b.strokes) || 0);
    return ds !== 0 ? ds : (Number(a.no) || 0) - (Number(b.no) || 0);
  });

  state.radicalByChar = new Map();
  const canonicalKeys = new Set();

  // Pass 1: Register canonical Kangxi radicals first so colliding forms (e.g. 斗 #68 vs 鬥 #191, 月 #74 vs 肉 #130) stay exact
  for (const rad of state.radicalsList) {
    if (rad.r) {
      state.radicalByChar.set(rad.r, rad);
      canonicalKeys.add(rad.r);
    }
    if (rad.r_trad && !state.radicalByChar.has(rad.r_trad)) {
      state.radicalByChar.set(rad.r_trad, rad);
      canonicalKeys.add(rad.r_trad);
    }
  }

  // Pass 2: Register Simplified forms and Traditional/Simplified positional variants without clobbering canonicals
  for (const rad of state.radicalsList) {
    const aliases = [rad.r_simp, ...(rad.variants_simp || []), ...(rad.variants_trad || [])];
    for (const alias of aliases) {
      if (alias && !state.radicalByChar.has(alias)) {
        state.radicalByChar.set(alias, rad);
      }
    }
  }

  state.charsMap = radicalsPayload?.chars && typeof radicalsPayload.chars === 'object'
    ? radicalsPayload.chars
    : {};

  // Build canonical radical -> Set<char> first from charsMap
  const canonicalCharSets = new Map();
  for (const [ch, info] of Object.entries(state.charsMap)) {
    const r = info?.rad;
    if (!r) continue;
    if (!canonicalCharSets.has(r)) canonicalCharSets.set(r, new Set());
    canonicalCharSets.get(r).add(ch);
  }

  // Ensure each radical's own Traditional & Simplified characters are in its canonical set
  for (const rad of state.radicalsList) {
    const set = canonicalCharSets.get(rad.r) || new Set();
    if (rad.r) set.add(rad.r);
    if (rad.r_trad) set.add(rad.r_trad);
    if (rad.r_simp && (!canonicalKeys.has(rad.r_simp) || rad.r_simp === rad.r)) {
      set.add(rad.r_simp);
    }
    canonicalCharSets.set(rad.r, set);
  }

  // Index radicalToChars under BOTH r (r_trad), r_simp, and ALL variants_trad / variants_simp
  state.radicalToChars = new Map();
  for (const [canonKey, charSet] of canonicalCharSets.entries()) {
    state.radicalToChars.set(canonKey, new Set(charSet));
  }

  for (const rad of state.radicalsList) {
    const baseChars = canonicalCharSets.get(rad.r) || new Set();
    const aliasKeys = [rad.r_trad, rad.r_simp, ...(rad.variants_trad || []), ...(rad.variants_simp || [])];
    for (const alias of aliasKeys) {
      if (!alias || alias === rad.r) continue;
      // Do not overwrite another canonical radical's exact char bucket (e.g. 月 #74 or 斗 #68)
      if (canonicalKeys.has(alias)) continue;
      let targetSet = state.radicalToChars.get(alias);
      if (!targetSet) {
        targetSet = new Set();
        state.radicalToChars.set(alias, targetSet);
      }
      for (const ch of baseChars) {
        targetSet.add(ch);
      }
      targetSet.add(alias);
    }
  }
}

function buildSearchRecordFromTuple(tuple) {
  if (!Array.isArray(tuple) || !tuple[0]) return null;
  const w = String(tuple[0]);
  const py = String(tuple[1] || '');
  const pyPlainRaw = String(tuple[2] || py);
  const hv = String(tuple[3] || '');
  const vi = String(tuple[4] || '');
  const hsk = String(tuple[5] || '');
  const rank = Number.isFinite(Number(tuple[6])) && Number(tuple[6]) > 0 ? Number(tuple[6]) : 999999;
  const viClean = cleanViForSearch(vi);
  const hskLevel = parseHskLevelKey(hsk);

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(pyPlainRaw),
    pySpaced: normalizePinyinSpaced(pyPlainRaw),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: viClean.fullNorm,
    viPrimary: viClean.primary,
    viPrimaryNorm: viClean.primaryNorm,
    viSecondaryNorm: viClean.secondaryNorm,
    viSegmentsNorm: viClean.segmentsNorm,
    hsk,
    hskLevel,
    hskBonus: hskLevel ? (HSK_BONUS_MAP[hskLevel] || 0) : 0,
    rank,
    rankBonus: computeRankBonus(rank),
    isCurated: false,
  };
}

function buildSearchRecordFromExtTuple(tuple, extIdx) {
  if (!Array.isArray(tuple) || !tuple[0]) return null;
  if (tuple.length >= 7) {
    return buildSearchRecordFromTuple(tuple);
  }
  const w = String(tuple[0]);
  const py = String(tuple[1] || '');
  const hv = String(tuple[2] || '');
  const vi = String(tuple[3] || '');
  const rank = 50000 + extIdx;
  const viClean = cleanViForSearch(vi);

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: viClean.fullNorm,
    viPrimary: viClean.primary,
    viPrimaryNorm: viClean.primaryNorm,
    viSecondaryNorm: viClean.secondaryNorm,
    viSegmentsNorm: viClean.segmentsNorm,
    hsk: '',
    hskLevel: '',
    hskBonus: 0,
    rank,
    rankBonus: computeRankBonus(rank),
    isCurated: false,
  };
}

function buildSearchRecordFromCurated(key, entry) {
  const w = String(entry?.w || key || '').trim();
  if (!w) return null;
  const py = String(entry?.py || (Array.isArray(entry?.pys) ? entry.pys[0] : '') || '');
  const hv = String(entry?.hv || '');
  const vi = String(
    entry?.vi ||
    entry?.pos_defs?.[0]?.items?.[0]?.vi ||
    ''
  );
  const hsk = String(entry?.hsk || '');
  const rank = Number.isFinite(Number(entry?.rank)) && Number(entry?.rank) > 0 ? Number(entry.rank) : 500;
  const viClean = cleanViForSearch(vi);
  const hskLevel = parseHskLevelKey(hsk);

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: viClean.fullNorm,
    viPrimary: viClean.primary,
    viPrimaryNorm: viClean.primaryNorm,
    viSecondaryNorm: viClean.secondaryNorm,
    viSegmentsNorm: viClean.segmentsNorm,
    hsk,
    hskLevel,
    hskBonus: hskLevel ? (HSK_BONUS_MAP[hskLevel] || 0) : 0,
    rank,
    rankBonus: computeRankBonus(rank),
    isCurated: true,
  };
}

function indexSearchRecords(rawIndex, curatedObj) {
  state.curatedRich = curatedObj && typeof curatedObj === 'object' ? curatedObj : {};
  state.curatedRecords = [];
  for (const [k, v] of Object.entries(state.curatedRich)) {
    const rec = buildSearchRecordFromCurated(k, v);
    if (rec) state.curatedRecords.push(rec);
  }

  const list = Array.isArray(rawIndex) ? rawIndex : [];
  const records = new Array(list.length);
  let count = 0;
  state.singleCharIndex = new Map();
  state.exactRecordMap = new Map();

  for (let i = 0; i < list.length; i += 1) {
    const rec = buildSearchRecordFromTuple(list[i]);
    if (!rec || state.exactRecordMap.has(rec.w)) continue;
    records[count] = rec;
    count += 1;
    state.exactRecordMap.set(rec.w, rec);
    if (rec.w.length === 1 && !state.singleCharIndex.has(rec.w)) {
      state.singleCharIndex.set(rec.w, rec);
    }
  }
  records.length = count;
  state.searchRecords = records;
  state.extLoaded = false;

  // Also ensure curated single chars exist in singleCharIndex
  for (const rec of state.curatedRecords) {
    if (rec.w.length === 1) {
      state.singleCharIndex.set(rec.w, rec);
    }
  }

  invalidateDerivedCaches();
}

function mergeExtSearchRecords(extList) {
  if (!Array.isArray(extList) || extList.length === 0) return 0;
  let added = 0;
  for (let i = 0; i < extList.length; i += 1) {
    const rec = buildSearchRecordFromExtTuple(extList[i], i);
    if (!rec || state.exactRecordMap.has(rec.w)) continue;
    state.searchRecords.push(rec);
    state.exactRecordMap.set(rec.w, rec);
    if (rec.w.length === 1 && !state.singleCharIndex.has(rec.w)) {
      state.singleCharIndex.set(rec.w, rec);
    }
    added += 1;
  }
  if (added > 0) {
    invalidateDerivedCaches();
  }
  return added;
}

const ASCII_ALNUM_RE = /[a-zA-Z0-9]/;

function buildSearchRecordFromV8Entry(w, entry, kind, idx) {
  const word = String(entry?.w || w || '').trim();
  if (!word) return null;
  const py = String(entry?.py || (Array.isArray(entry?.pys) ? entry.pys[0] : '') || '').trim();
  const hv = String(entry?.hv || '').trim();
  const vi = String(entry?.vi || entry?.fig_vi || entry?.literal_vi || entry?.pos_defs?.[0]?.items?.[0]?.vi || '').trim();
  const viClean = cleanViForSearch(vi);
  const isIdiom = kind === 'idiom';
  const isColloquial = kind === 'colloquial_curated' || kind === 'colloquial_mined';
  const isHeritage = kind === 'heritage_supplement';
  const rank = kind === 'colloquial_curated'
    ? 6000 + idx
    : isIdiom
      ? (entry?.origin_hint ? 12000 + idx : 18000 + idx)
      : isHeritage
        ? 14000 + idx
        : 22000 + idx;

  return {
    w: word,
    wNorm: ASCII_ALNUM_RE.test(word) ? normalizeVi(word) : '',
    tr: String(entry?.tr || '').trim(),
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: viClean.fullNorm,
    viPrimary: viClean.primary,
    viPrimaryNorm: viClean.primaryNorm,
    viSecondaryNorm: viClean.secondaryNorm,
    viSegmentsNorm: viClean.segmentsNorm,
    hsk: '',
    hskLevel: '',
    hskBonus: 0,
    rank,
    rankBonus: computeRankBonus(rank),
    isCurated: false,
    isIdiom,
    isColloquial,
    yearTag: isColloquial ? String(entry?.year_tag || '2027') : '',
    register: isColloquial ? String(entry?.register || '') : '',
    cat: String(entry?.cat || ''),
    tone: isIdiom ? String(entry?.tone || 'neutral') : '',
  };
}

function mergeV8EntriesIntoSearchIndex() {
  let added = 0;

  const mergeEntry = (w, entry, kind, idx) => {
    const word = String(entry?.w || w || '').trim();
    if (!word) return;
    const isIdiom = kind === 'idiom';
    const isColloquial = kind === 'colloquial_curated' || kind === 'colloquial_mined';
    const existing = state.exactRecordMap.get(word);

    if (existing) {
      if (isIdiom) {
        existing.isIdiom = true;
        if (!existing.tone && entry?.tone) existing.tone = String(entry.tone);
        if (!existing.cat && entry?.cat) existing.cat = String(entry.cat);
      }
      if (isColloquial) {
        existing.isColloquial = true;
        existing.yearTag = String(entry?.year_tag || existing.yearTag || '2027');
        if (entry?.register) existing.register = String(entry.register);
        if (entry?.cat && !existing.cat) existing.cat = String(entry.cat);
      }
      if (!existing.py && entry?.py) {
        existing.py = String(entry.py);
        existing.pyCompact = normalizePinyinCompact(existing.py);
        existing.pySpaced = normalizePinyinSpaced(existing.py);
      }
      if (!existing.hv && entry?.hv) {
        existing.hv = String(entry.hv);
        existing.hvNorm = normalizeVi(existing.hv);
      }
      if (!existing.vi && entry?.vi) {
        existing.vi = String(entry.vi);
        const viClean = cleanViForSearch(existing.vi);
        existing.viNorm = viClean.fullNorm;
        existing.viPrimary = viClean.primary;
        existing.viPrimaryNorm = viClean.primaryNorm;
        existing.viSecondaryNorm = viClean.secondaryNorm;
        existing.viSegmentsNorm = viClean.segmentsNorm;
      }
      if (!existing.wNorm && ASCII_ALNUM_RE.test(word)) {
        existing.wNorm = normalizeVi(word);
      }
      return;
    }

    const rec = buildSearchRecordFromV8Entry(word, entry, kind, idx);
    if (!rec) return;
    state.searchRecords.push(rec);
    state.exactRecordMap.set(rec.w, rec);
    if (rec.w.length === 1 && !state.singleCharIndex.has(rec.w)) {
      state.singleCharIndex.set(rec.w, rec);
    }
    added += 1;
  };

  let idx = 0;
  for (const [k, v] of Object.entries(state.idiomsMap)) {
    mergeEntry(k, v, 'idiom', idx);
    idx += 1;
  }
  idx = 0;
  for (const [k, v] of Object.entries(state.colloquialCuratedMap)) {
    mergeEntry(k, v, 'colloquial_curated', idx);
    idx += 1;
  }
  idx = 0;
  for (const [k, v] of Object.entries(state.colloquialMinedMap)) {
    mergeEntry(k, v, 'colloquial_mined', idx);
    idx += 1;
  }
  idx = 0;
  for (const [k, v] of Object.entries(state.heritageSupplementMap || {})) {
    mergeEntry(k, v, 'heritage_supplement', idx);
    idx += 1;
  }

  if (added > 0) {
    invalidateDerivedCaches();
  }
  return added;
}

function buildIdiomsListFromMap(idiomsMap) {
  const out = [];
  for (const [k, entry] of Object.entries(idiomsMap || {})) {
    if (!entry || typeof entry !== 'object') continue;
    const w = String(entry.w || k || '').trim();
    if (!w) continue;
    const tr = String(entry.tr || '').trim() || toTraditional(w);
    const py = String(entry.py || '').trim();
    const hv = String(entry.hv || '').trim();
    const vi = String(entry.vi || '').trim();
    const literal_vi = String(entry.literal_vi || '').trim();
    const fig_vi = String(entry.fig_vi || '').trim();
    const tone = String(entry.tone || 'neutral').trim().toLowerCase();
    const cat = String(entry.cat || 'cuoc_song').trim().toLowerCase();
    const origin_hint = String(entry.origin_hint || '').trim();
    out.push({
      w,
      tr,
      py,
      hv,
      vi,
      literal_vi,
      fig_vi,
      tone,
      cat,
      origin_hint,
      _pyCompact: normalizePinyinCompact(py),
      _pySpaced: normalizePinyinSpaced(py),
      _hvNorm: normalizeVi(hv),
      _viNorm: normalizeVi(`${vi} ${literal_vi} ${fig_vi}`),
    });
  }
  return out;
}

function buildColloquialListFromMaps(curatedMap, minedMap) {
  const out = [];
  const seen = new Set();
  const pushOne = (k, entry, isCurated) => {
    if (!entry || typeof entry !== 'object') return;
    const w = String(entry.w || k || '').trim();
    if (!w || seen.has(w)) return;
    seen.add(w);
    const tr = String(entry.tr || '').trim() || toTraditional(w);
    const py = String(entry.py || '').trim();
    const hv = String(entry.hv || '').trim();
    const vi = String(entry.vi || '').trim();
    const cat = String(entry.cat || 'doi_song').trim().toLowerCase();
    const year_tag = String(entry.year_tag || '2027').trim();
    const register = String(entry.register || '').trim();
    const formal_equiv = String(entry.formal_equiv || '').trim();
    const usage_tip_vi = String(entry.usage_tip_vi || '').trim();
    const tag = String(entry.tag || '').trim();
    out.push({
      w,
      tr,
      py,
      hv,
      vi,
      cat,
      year_tag,
      register,
      formal_equiv,
      usage_tip_vi,
      tag,
      is_curated: isCurated,
      _wNorm: ASCII_ALNUM_RE.test(w) ? normalizeVi(w) : '',
      _pyCompact: normalizePinyinCompact(py),
      _pySpaced: normalizePinyinSpaced(py),
      _hvNorm: normalizeVi(hv),
      _viNorm: normalizeVi(`${vi} ${register} ${tag} ${formal_equiv} ${usage_tip_vi}`),
    });
  };
  for (const [k, v] of Object.entries(curatedMap || {})) pushOne(k, v, true);
  for (const [k, v] of Object.entries(minedMap || {})) pushOne(k, v, false);
  return out;
}

/**
 * Hydrates HanCidian v8.0.0 Lexicon datasets directly in memory (Node tests, 78k auditor & browser loader):
 * - polysemy_deep.json (26,288 deep polysemy entries)
 * - idioms_dict.json (5,808 idioms)
 * - colloquial_2027.json (2,034 colloquial 2027 entries)
 * - grammar_curated.json (272 bespoke grammar guides)
 * - corpus_ex_index.json (26,822 real corpus example sentences)
 */
export function _hydrateV8LexiconData({
  polysemyDeep,
  idiomsDict,
  colloquial2027,
  grammarCurated,
  corpusExIndex,
  heritageSupplement,
} = {}) {
  let hydratedAny = false;

  if (polysemyDeep && typeof polysemyDeep === 'object') {
    const entries = polysemyDeep.entries && typeof polysemyDeep.entries === 'object'
      ? polysemyDeep.entries
      : polysemyDeep;
    state.polysemyDeepMap = entries;
    if (Object.keys(entries).length > 0) hydratedAny = true;
  }

  if (idiomsDict && typeof idiomsDict === 'object') {
    const entries = idiomsDict.entries && typeof idiomsDict.entries === 'object'
      ? idiomsDict.entries
      : idiomsDict;
    state.idiomsMap = entries;
    state.idiomsMeta = idiomsDict.meta && typeof idiomsDict.meta === 'object' ? idiomsDict.meta : null;
    state.idiomsList = buildIdiomsListFromMap(entries);
    if (state.idiomsList.length > 0) hydratedAny = true;
  }

  if (colloquial2027 && typeof colloquial2027 === 'object') {
    state.colloquialCuratedMap = colloquial2027.curated && typeof colloquial2027.curated === 'object'
      ? colloquial2027.curated
      : {};
    state.colloquialMinedMap = colloquial2027.mined_colloquial && typeof colloquial2027.mined_colloquial === 'object'
      ? colloquial2027.mined_colloquial
      : {};
    state.colloquialCategories = Array.isArray(colloquial2027.categories) ? colloquial2027.categories.slice() : [];
    state.colloquialMeta = colloquial2027.meta && typeof colloquial2027.meta === 'object' ? colloquial2027.meta : null;
    state.colloquialList = buildColloquialListFromMaps(state.colloquialCuratedMap, state.colloquialMinedMap);
    if (state.colloquialList.length > 0) hydratedAny = true;
  }

  if (grammarCurated && typeof grammarCurated === 'object') {
    const okG = hydrateGrammarCurated(grammarCurated);
    const entries = grammarCurated.entries && typeof grammarCurated.entries === 'object'
      ? grammarCurated.entries
      : grammarCurated;
    state.grammarCuratedCount = okG ? Object.keys(entries).length : 0;
    if (okG) hydratedAny = true;
  }

  if (corpusExIndex && typeof corpusExIndex === 'object') {
    const okC = hydrateCorpusExIndex(corpusExIndex);
    state.corpusExIndexedWords = okC && corpusExIndex.index ? Object.keys(corpusExIndex.index).length : 0;
    state.corpusExUniqueSentences = okC && Array.isArray(corpusExIndex.pool) ? corpusExIndex.pool.length : 0;
    if (okC) hydratedAny = true;
  }

  if (heritageSupplement && typeof heritageSupplement === 'object') {
    const entries = heritageSupplement.entries && typeof heritageSupplement.entries === 'object'
      ? heritageSupplement.entries
      : heritageSupplement;
    state.heritageSupplementMap = entries;
    if (Object.keys(entries).length > 0) hydratedAny = true;
  }

  const addedToSearch = mergeV8EntriesIntoSearchIndex();
  if (hydratedAny) {
    state.v8Loaded = true;
  }

  return {
    ok: hydratedAny,
    added_to_search: addedToSearch,
    stats: getV8LexiconStats(),
  };
}

/**
 * Loads all 5 `data/dict_v8/*.json` files in parallel (fail-soft) and hydrates v8 engines.
 */
export async function ensureV8LexiconLoaded(baseUrl = state.baseUrl) {
  const v8Base = resolveDictV8Base(baseUrl);
  if (state.v8Loaded && state.v8BaseUrl === v8Base) {
    return { ok: true, cached: true, stats: getV8LexiconStats() };
  }
  if (state.v8Promise && state.v8BaseUrl === v8Base) {
    return state.v8Promise;
  }

  state.v8BaseUrl = v8Base;
  state.v8Promise = (async () => {
    const [polyRes, idiomsRes, colloqRes, gramRes, corpusRes, heritageRes] = await Promise.allSettled([
      safeFetchJson(`${v8Base}/polysemy_deep.json`),
      safeFetchJson(`${v8Base}/idioms_dict.json`),
      safeFetchJson(`${v8Base}/colloquial_2027.json`),
      safeFetchJson(`${v8Base}/grammar_curated.json`),
      safeFetchJson(`${v8Base}/corpus_ex_index.json`),
      safeFetchJson(`${v8Base}/heritage_supplement_300.json`),
    ]);

    const res = _hydrateV8LexiconData({
      polysemyDeep: polyRes.status === 'fulfilled' ? polyRes.value : null,
      idiomsDict: idiomsRes.status === 'fulfilled' ? idiomsRes.value : null,
      colloquial2027: colloqRes.status === 'fulfilled' ? colloqRes.value : null,
      grammarCurated: gramRes.status === 'fulfilled' ? gramRes.value : null,
      corpusExIndex: corpusRes.status === 'fulfilled' ? corpusRes.value : null,
      heritageSupplement: heritageRes.status === 'fulfilled' ? heritageRes.value : null,
    });
    state.v8Promise = null;
    return { ...res, cached: false };
  })();

  return state.v8Promise;
}

function countHeritageSupplement() {
  return Object.keys(state.heritageSupplementMap || {}).length;
}

/**
 * Returns statistics for HanCidian v8.0.0–v8.3.0 Lexicon datasets.
 */
export function getV8LexiconStats() {
  const heritageCount = countHeritageSupplement();
  return {
    v8_loaded: state.v8Loaded,
    total_indexed_words: state.searchRecords.length,
    polysemy_deep_words: Object.keys(state.polysemyDeepMap).length,
    idioms_count: state.idiomsList.length,
    colloquial_total: state.colloquialList.length,
    colloquial_curated: Object.keys(state.colloquialCuratedMap).length,
    colloquial_mined: Object.keys(state.colloquialMinedMap).length,
    grammar_curated_count: state.grammarCuratedCount,
    corpus_ex_indexed_words: state.corpusExIndexedWords,
    corpus_ex_unique_sentences: state.corpusExUniqueSentences,
    heritage_supplement_count: heritageCount,
    total_catalog_words: Math.max(state.searchRecords.length, state.v8Loaded ? 78333 + heritageCount : 0),
  };
}

/**
 * Paginated filter/search over the 5,808-entry Idioms Catalog (`idioms_dict.json`).
 */
export function getIdiomsCatalog({ query = '', cat = 'all', tone = 'all', page = 1, pageSize = 24 } = {}) {
  const safePageSize = Math.max(1, Math.min(200, Number(pageSize) || 24));
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const catFilter = String(cat || 'all').trim().toLowerCase();
  const toneFilter = String(tone || 'all').trim().toLowerCase();
  const qRaw = String(query || '').trim();
  const hasHanzi = HANZI_CHAR_RE.test(qRaw);
  const qSimp = hasHanzi ? toSimplified(qRaw) : qRaw;
  const qNorm = normalizeVi(qRaw);
  const qCompact = normalizePinyinCompact(qRaw);

  const filtered = [];
  for (let i = 0; i < state.idiomsList.length; i += 1) {
    const it = state.idiomsList[i];
    if (catFilter && catFilter !== 'all' && it.cat !== catFilter) continue;
    if (toneFilter && toneFilter !== 'all' && it.tone !== toneFilter) continue;
    if (qRaw) {
      if (hasHanzi) {
        if (!it.w.includes(qSimp) && !it.w.includes(qRaw) && !it.tr.includes(qRaw)) continue;
      } else {
        const hit =
          (qCompact && it._pyCompact.includes(qCompact)) ||
          (qNorm && (it._pySpaced.includes(qNorm) || it._hvNorm.includes(qNorm) || it._viNorm.includes(qNorm)));
        if (!hit) continue;
      }
    }
    filtered.push(it);
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const clampedPage = Math.min(safePage, totalPages);
  const start = (clampedPage - 1) * safePageSize;
  const slice = filtered.slice(start, start + safePageSize).map((it) => ({
    w: it.w,
    tr: it.tr,
    py: it.py,
    hv: it.hv,
    vi: it.vi,
    literal_vi: it.literal_vi,
    fig_vi: it.fig_vi,
    tone: it.tone,
    cat: it.cat,
    origin_hint: it.origin_hint,
  }));

  return {
    total,
    page: clampedPage,
    pageSize: safePageSize,
    totalPages,
    categories: state.idiomsMeta?.categories ? { ...state.idiomsMeta.categories } : {},
    tones: state.idiomsMeta?.tones ? { ...state.idiomsMeta.tones } : {},
    items: slice,
  };
}

/**
 * Paginated filter/search over the 2,034-entry Colloquial 2027 Catalog (`colloquial_2027.json`).
 */
export function getColloquial2027Catalog({ query = '', cat = 'all', curatedOnly = false, page = 1, pageSize = 24 } = {}) {
  const safePageSize = Math.max(1, Math.min(200, Number(pageSize) || 24));
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const catFilter = String(cat || 'all').trim().toLowerCase();
  const qRaw = String(query || '').trim();
  const hasHanzi = HANZI_CHAR_RE.test(qRaw);
  const qSimp = hasHanzi ? toSimplified(qRaw) : qRaw;
  const qNorm = normalizeVi(qRaw);
  const qCompact = normalizePinyinCompact(qRaw);

  const filtered = [];
  for (let i = 0; i < state.colloquialList.length; i += 1) {
    const it = state.colloquialList[i];
    if (curatedOnly && !it.is_curated) continue;
    if (catFilter && catFilter !== 'all' && it.cat !== catFilter) continue;
    if (qRaw) {
      if (hasHanzi) {
        if (!it.w.includes(qSimp) && !it.w.includes(qRaw) && !it.tr.includes(qRaw) && !it.formal_equiv.includes(qSimp)) {
          continue;
        }
      } else {
        const hit =
          (qNorm && it._wNorm && it._wNorm.includes(qNorm)) ||
          (qCompact && it._pyCompact.includes(qCompact)) ||
          (qNorm && (it._pySpaced.includes(qNorm) || it._hvNorm.includes(qNorm) || it._viNorm.includes(qNorm)));
        if (!hit) continue;
      }
    }
    filtered.push(it);
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const clampedPage = Math.min(safePage, totalPages);
  const start = (clampedPage - 1) * safePageSize;
  const slice = filtered.slice(start, start + safePageSize).map((it) => ({
    w: it.w,
    tr: it.tr,
    py: it.py,
    hv: it.hv,
    vi: it.vi,
    cat: it.cat,
    year_tag: it.year_tag,
    register: it.register,
    formal_equiv: it.formal_equiv,
    usage_tip_vi: it.usage_tip_vi,
    tag: it.tag,
    is_curated: it.is_curated,
  }));

  return {
    total,
    page: clampedPage,
    pageSize: safePageSize,
    totalPages,
    categories: state.colloquialCategories.slice(),
    items: slice,
  };
}

/**
 * Expands `basePosDefs` with ALL senses from a `polysemy_deep.json` entry (and optional extra POS defs),
 * grouped cleanly by `pos` while preserving existing curated/shard examples & glosses without loss.
 */
export function expandPosDefsWithPolysemy(basePosDefs, polyEntry, fallbackPos = '') {
  const groups = [];
  const groupByPosKey = new Map();
  const itemKeySet = new Set();

  const ensureGroup = (posRaw) => {
    const pos = String(posRaw || fallbackPos || 'Từ vựng thông dụng').trim();
    const posKey = pos.toLowerCase();
    let g = groupByPosKey.get(posKey);
    if (!g) {
      g = { pos, items: [] };
      groupByPosKey.set(posKey, g);
      groups.push(g);
    }
    return g;
  };

  const makeSenseDedupeKey = (vi, py) => `${normalizeVi(vi)}||${normalizePinyinCompact(py)}`;

  // 1. Deep-copy existing basePosDefs first so curated/shard glosses & examples are 100% preserved
  const existingItemByKey = new Map();
  if (Array.isArray(basePosDefs)) {
    for (let gi = 0; gi < basePosDefs.length; gi += 1) {
      const srcG = basePosDefs[gi];
      if (!srcG || typeof srcG !== 'object') continue;
      const g = ensureGroup(srcG.pos);
      const srcItems = Array.isArray(srcG.items) ? srcG.items : [];
      for (let ii = 0; ii < srcItems.length; ii += 1) {
        const it = srcItems[ii];
        if (!it || typeof it !== 'object') continue;
        const cloned = {
          ...it,
          examples: Array.isArray(it.examples) ? it.examples.map((e) => (e && typeof e === 'object' ? { ...e } : e)) : [],
        };
        const dKey = makeSenseDedupeKey(cloned.vi, cloned.py || '');
        const viOnlyKey = normalizeVi(cloned.vi);
        if (viOnlyKey && !existingItemByKey.has(viOnlyKey)) {
          existingItemByKey.set(viOnlyKey, cloned);
        }
        if (dKey) itemKeySet.add(dKey);
        g.items.push(cloned);
      }
    }
  }

  // 2. Merge ALL senses from polysemy_deep entry
  if (polyEntry && Array.isArray(polyEntry.senses) && polyEntry.senses.length > 0) {
    const defaultPolyPos = String(polyEntry.pos || fallbackPos || 'Nghĩa mở rộng').trim();
    for (let si = 0; si < polyEntry.senses.length; si += 1) {
      const s = polyEntry.senses[si];
      if (!s || typeof s !== 'object') continue;
      const sVi = String(s.vi || '').trim();
      if (!sVi) continue;
      const sPos = String(s.pos || defaultPolyPos).trim();
      const sPy = String(s.py || '').trim();
      const sDom = String(s.dom || '').trim();
      const sPhrases = Array.isArray(s.phrases) ? s.phrases.slice() : [];

      const viOnlyKey = normalizeVi(sVi);
      const dKey = makeSenseDedupeKey(sVi, sPy);

      // If an existing curated/shard item already carries the exact same gloss (and compatible reading), enrich it in-place
      const matchedExisting = viOnlyKey ? existingItemByKey.get(viOnlyKey) : null;
      if (matchedExisting && (!sPy || !matchedExisting.py || normalizePinyinCompact(matchedExisting.py) === normalizePinyinCompact(sPy))) {
        if (sPy && !matchedExisting.py) matchedExisting.py = sPy;
        if (sDom && !matchedExisting.dom) matchedExisting.dom = sDom;
        if (sPhrases.length > 0 && (!Array.isArray(matchedExisting.phrases) || matchedExisting.phrases.length === 0)) {
          matchedExisting.phrases = sPhrases;
        }
        continue;
      }

      if (dKey && itemKeySet.has(dKey)) continue;
      if (dKey) itemKeySet.add(dKey);

      const g = ensureGroup(sPos);
      const newItem = {
        vi: sVi,
        pos: sPos,
        py: sPy,
        dom: sDom,
        phrases: sPhrases,
        cn_gloss: '',
        examples: [],
      };
      if (viOnlyKey && !existingItemByKey.has(viOnlyKey)) {
        existingItemByKey.set(viOnlyKey, newItem);
      }
      g.items.push(newItem);
    }
  }

  return groups.filter((g) => g.items.length > 0);
}

async function safeFetchJson(url) {
  if (typeof globalThis.fetch !== 'function') return null;
  try {
    const resp = await globalThis.fetch(url, { cache: 'default' });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

/**
 * Loads `search_index_ext.json` (24,000 extended 4-column entries) and merges
 * into `state.searchRecords` without duplicates (total 72,000/72,000 entries).
 */
export async function ensureFullIndexLoaded(baseUrl = state.baseUrl) {
  const cleanBase = cleanBaseUrl(baseUrl || state.baseUrl);
  if (state.extLoaded && state.baseUrl === cleanBase) {
    return {
      ok: true,
      cached: true,
      extLoaded: true,
      addedEntries: 0,
      totalEntries: state.searchRecords.length,
    };
  }
  if (state.extPromise && state.extBaseUrl === cleanBase) {
    return state.extPromise;
  }

  cancelIdleExtLoad();
  state.extBaseUrl = cleanBase;
  state.extPromise = (async () => {
    const extIndex = await safeFetchJson(`${cleanBase}/search_index_ext.json`);
    if (Array.isArray(extIndex) && extIndex.length > 0) {
      const added = mergeExtSearchRecords(extIndex);
      state.extLoaded = true;
      state.extPromise = null;
      return {
        ok: true,
        cached: false,
        extLoaded: true,
        addedEntries: added,
        totalEntries: state.searchRecords.length,
      };
    }
    state.extPromise = null;
    return {
      ok: false,
      cached: false,
      extLoaded: state.extLoaded,
      addedEntries: 0,
      totalEntries: state.searchRecords.length,
    };
  })();

  return state.extPromise;
}

/**
 * Hydrates official HSK 3.0 levels payload (`data/dict/hsk3_levels.json`) into memory
 * and builds an O(1) word metadata lookup map (`pos`, `mw`, `rank`, `hsk`).
 */
export function hydrateHsk3Levels(payload) {
  if (!payload || typeof payload !== 'object' || !payload.levels || typeof payload.levels !== 'object') {
    return false;
  }
  const metaByWord = new Map();
  for (let li = 0; li < ALL_HSK3_LEVEL_KEYS.length; li += 1) {
    const lvKey = ALL_HSK3_LEVEL_KEYS[li];
    const rows = payload.levels[lvKey];
    if (!Array.isArray(rows)) continue;
    const hskLabel = HSK3_LEVEL_TO_LABEL[lvKey];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!Array.isArray(row) || !row[0]) continue;
      const w = String(row[0]);
      const rank = Number.isFinite(Number(row[1])) && Number(row[1]) > 0 ? Number(row[1]) : 999999;
      const pos = String(row[2] || '');
      const mw = String(row[3] || '');
      metaByWord.set(w, {
        level: lvKey,
        hsk: hskLabel,
        rank,
        pos,
        mw,
      });
    }
  }
  state.hsk3LevelsRaw = payload;
  state.hsk3MetaByWord = metaByWord;
  state.hsk3Loaded = metaByWord.size > 0;
  state.hsk3PoolCache.clear();
  return state.hsk3Loaded;
}

/**
 * Hydrates offline Synonyms & Antonyms map (`data/dict/syn_ant.json`: `{ w: { s?: string[], a?: string[] } }`).
 */
export function hydrateSynAntMap(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return false;
  }
  state.synAntMap = payload;
  state.synAntLoaded = Object.keys(payload).length > 0;
  return state.synAntLoaded;
}

const RUNTIME_SYN_SKIP_VI = new Set([
  'lam', 'cai', 'mot', 'nguoi', 'do', 'su', 'viec', 'co', 'khong', 'la',
  'di', 'den', 'ra', 'vao', 'len', 'xuong', 've', 'cho', 'cua', 'va', 'voi',
  'nhu', 'de', 'ma', 'thi', 'bi', 'duoc', 'tai', 'tu', 'trong', 'ngoai',
  'ten', 'ho', 'so', 'loai', 'hang', 'bo', 'phan', 'mat', 'dau', 'tay',
]);

function ensureViPrimaryToWordsIndex() {
  if (state.viPrimaryToWordsIndex) return state.viPrimaryToWordsIndex;
  const idx = new Map();
  const addRec = (rec) => {
    if (!rec || !rec.w || rec.w.length < 2) return;
    const pNorm = rec.viPrimaryNorm || '';
    if (!pNorm || pNorm.length < 4 || pNorm.length > 26) return;
    if (RUNTIME_SYN_SKIP_VI.has(pNorm)) return;
    let bucket = idx.get(pNorm);
    if (!bucket) {
      bucket = [];
      idx.set(pNorm, bucket);
    }
    if (bucket.length < 8) {
      bucket.push(rec);
    }
  };
  for (let i = 0; i < state.curatedRecords.length; i += 1) {
    addRec(state.curatedRecords[i]);
  }
  for (let i = 0; i < state.searchRecords.length; i += 1) {
    addRec(state.searchRecords[i]);
  }
  state.viPrimaryToWordsIndex = idx;
  return idx;
}

function hydrateRelItem(item) {
  if (!item) return null;
  const isStr = typeof item === 'string';
  const rawW = isStr ? item.trim() : String(item.w || item.hanzi || '').trim();
  if (!rawW) return null;
  const idxEntry = getIndexEntrySync(rawW);
  const w = idxEntry?.w || rawW;
  const rawTr = (!isStr && item.tr) ? String(item.tr).trim() : (idxEntry?.tr || '');
  return {
    w,
    tr: toTraditional(w, rawTr),
    py: (!isStr && item.py) ? String(item.py).trim() : (idxEntry?.py || ''),
    hv: (!isStr && item.hv) ? String(item.hv).trim() : (idxEntry?.hv || ''),
    vi: (!isStr && item.vi) ? String(item.vi).trim() : (idxEntry?.vi || ''),
  };
}

function mergeHydratedRelLists(selfKey, lists, excludeSet = null, cap = 8) {
  const out = [];
  const seen = new Set([selfKey]);
  if (excludeSet) {
    for (const ex of excludeSet) seen.add(ex);
  }
  for (let li = 0; li < lists.length && out.length < cap; li += 1) {
    const arr = lists[li];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length && out.length < cap; i += 1) {
      const hydrated = hydrateRelItem(arr[i]);
      if (!hydrated || seen.has(hydrated.w)) continue;
      seen.add(hydrated.w);
      out.push(hydrated);
    }
  }
  return out;
}

/**
 * Synchronous O(1) lookup of hydrated synonyms & antonyms for a word.
 * @returns {{ syn: Array<{w,tr,py,hv,vi}>, ant: Array<{w,tr,py,hv,vi}> }}
 */
export function getSynAntForWord(hanzi, { extraSyn = [], extraAnt = [] } = {}) {
  const raw = String(hanzi || '').trim();
  if (!raw) return { syn: [], ant: [] };
  const key = HANZI_CHAR_RE.test(raw) ? toSimplified(raw) : raw;
  const mapEntry = state.synAntMap && (state.synAntMap[key] || state.synAntMap[raw]) || null;

  const ant = mergeHydratedRelLists(key, [extraAnt, mapEntry?.a], null, 6);
  const antSet = new Set(ant.map((x) => x.w));
  const syn = mergeHydratedRelLists(key, [extraSyn, mapEntry?.s], antSet, 8);

  // Lightweight O(1) runtime fallback for synonyms if still empty
  if (syn.length === 0 && state.searchRecords.length > 0) {
    const selfRec = state.exactRecordMap.get(key) || null;
    const pNorm = selfRec?.viPrimaryNorm || '';
    if (pNorm && pNorm.length >= 4 && pNorm.length <= 26 && !RUNTIME_SYN_SKIP_VI.has(pNorm)) {
      const bucket = ensureViPrimaryToWordsIndex().get(pNorm);
      if (bucket && bucket.length > 1) {
        const seen = new Set([key, ...antSet]);
        for (let i = 0; i < bucket.length && syn.length < 6; i += 1) {
          const cand = bucket[i];
          if (!cand || seen.has(cand.w)) continue;
          seen.add(cand.w);
          syn.push({
            w: cand.w,
            tr: toTraditional(cand.w),
            py: cand.py || '',
            hv: cand.hv || '',
            vi: cand.vi || '',
          });
        }
      }
    }
  }

  return { syn, ant };
}

/**
 * Lazily fetches & caches meta.json, search_index.json, curated_rich.json, radicals.json, s2t_map.json,
 * hsk3_levels.json (fail-soft), and schedules Idle-Eager background loading of search_index_ext.json (total 72,000 words).
 * Gracefully handles offline/missing files without throwing.
 */
export async function initDictionary(baseUrl = './data/dict') {
  const cleanBase = cleanBaseUrl(baseUrl);
  if (state.initialized && state.baseUrl === cleanBase) {
    if (!state.extLoaded) scheduleIdleExtLoad(cleanBase);
    return {
      ok: true,
      cached: true,
      meta: getDictMeta(),
      totalEntries: state.searchRecords.length || state.curatedRecords.length,
    };
  }
  if (state.initPromise && state.baseUrl === cleanBase) {
    return state.initPromise;
  }

  cancelIdleExtLoad();
  state.baseUrl = cleanBase;
  state.extPromise = null;
  const v8Base = resolveDictV8Base(cleanBase);
  state.v8BaseUrl = v8Base;
  state.v8Promise = null;
  state.initPromise = (async () => {
    const [
      metaRes,
      indexRes,
      curatedRes,
      radRes,
      s2tRes,
      hsk3Res,
      synAntRes,
      polyRes,
      idiomsRes,
      colloqRes,
      gramRes,
      corpusRes,
      heritageRes,
    ] = await Promise.allSettled([
      safeFetchJson(`${cleanBase}/meta.json`),
      safeFetchJson(`${cleanBase}/search_index.json`),
      safeFetchJson(`${cleanBase}/curated_rich.json`),
      safeFetchJson(`${cleanBase}/radicals.json`),
      safeFetchJson(`${cleanBase}/s2t_map.json`),
      safeFetchJson(`${cleanBase}/hsk3_levels.json`),
      safeFetchJson(`${cleanBase}/syn_ant.json`),
      safeFetchJson(`${v8Base}/polysemy_deep.json`),
      safeFetchJson(`${v8Base}/idioms_dict.json`),
      safeFetchJson(`${v8Base}/colloquial_2027.json`),
      safeFetchJson(`${v8Base}/grammar_curated.json`),
      safeFetchJson(`${v8Base}/corpus_ex_index.json`),
      safeFetchJson(`${v8Base}/heritage_supplement_300.json`),
    ]);

    const meta = metaRes.status === 'fulfilled' ? metaRes.value : null;
    const searchIndex = indexRes.status === 'fulfilled' ? indexRes.value : null;
    const curated = curatedRes.status === 'fulfilled' ? curatedRes.value : null;
    const radicals = radRes.status === 'fulfilled' ? radRes.value : null;
    const s2tMap = s2tRes.status === 'fulfilled' ? s2tRes.value : null;
    const hsk3Levels = hsk3Res.status === 'fulfilled' ? hsk3Res.value : null;
    const synAntMap = synAntRes.status === 'fulfilled' ? synAntRes.value : null;
    const polysemyDeep = polyRes.status === 'fulfilled' ? polyRes.value : null;
    const idiomsDict = idiomsRes.status === 'fulfilled' ? idiomsRes.value : null;
    const colloquial2027 = colloqRes.status === 'fulfilled' ? colloqRes.value : null;
    const grammarCurated = gramRes.status === 'fulfilled' ? gramRes.value : null;
    const corpusExIndex = corpusRes.status === 'fulfilled' ? corpusRes.value : null;
    const heritageSupplement = heritageRes.status === 'fulfilled' ? heritageRes.value : null;

    if (meta && typeof meta === 'object') state.meta = meta;
    if (radicals && typeof radicals === 'object') rebuildRadicalMaps(radicals);
    if (s2tMap && typeof s2tMap === 'object') applyS2TMap(s2tMap);
    if (Array.isArray(searchIndex) || (curated && typeof curated === 'object')) {
      indexSearchRecords(
        Array.isArray(searchIndex) ? searchIndex : [],
        curated && typeof curated === 'object' ? curated : state.curatedRich
      );
    }
    if (hsk3Levels && typeof hsk3Levels === 'object') {
      hydrateHsk3Levels(hsk3Levels);
    }
    if (synAntMap && typeof synAntMap === 'object') {
      hydrateSynAntMap(synAntMap);
    }
    if (polysemyDeep || idiomsDict || colloquial2027 || grammarCurated || corpusExIndex || heritageSupplement) {
      _hydrateV8LexiconData({
        polysemyDeep,
        idiomsDict,
        colloquial2027,
        grammarCurated,
        corpusExIndex,
        heritageSupplement,
      });
    }

    state.initialized = true;
    state.initPromise = null;

    const ok = Boolean(
      meta || searchIndex || curated || radicals || s2tMap || hsk3Levels || synAntMap || state.v8Loaded
    );
    if (ok && !state.extLoaded) {
      scheduleIdleExtLoad(cleanBase);
    }

    return {
      ok,
      cached: false,
      meta: getDictMeta(),
      totalEntries: state.searchRecords.length || state.curatedRecords.length,
    };
  })();

  return state.initPromise;
}

export const loadDictionary = initDictionary;

/**
 * Hydrate dictionary state directly in memory (for unit tests or preloaded bundles).
 */
export function _hydrateDictionaryData({
  meta,
  searchIndex,
  searchIndexExt,
  curatedRich,
  radicals,
  shards,
  s2tMap,
  hsk3Levels,
  studyTopics1600,
  synAntMap,
  polysemyDeep,
  idiomsDict,
  colloquial2027,
  grammarCurated,
  corpusExIndex,
  heritageSupplement,
} = {}) {
  cancelIdleExtLoad();
  if (meta !== undefined) state.meta = meta;
  if (radicals !== undefined) rebuildRadicalMaps(radicals);
  if (s2tMap !== undefined) applyS2TMap(s2tMap);
  if (searchIndex !== undefined || curatedRich !== undefined) {
    indexSearchRecords(
      searchIndex !== undefined ? searchIndex : [],
      curatedRich !== undefined ? curatedRich : state.curatedRich
    );
  }
  if (searchIndexExt !== undefined) {
    if (Array.isArray(searchIndexExt)) {
      mergeExtSearchRecords(searchIndexExt);
      state.extLoaded = searchIndexExt.length > 0;
    }
  }
  if (hsk3Levels !== undefined) {
    hydrateHsk3Levels(hsk3Levels);
  }
  if (studyTopics1600 !== undefined) {
    hydrateStudyTopics1600(studyTopics1600);
  }
  if (synAntMap !== undefined) {
    hydrateSynAntMap(synAntMap);
  }
  if (shards && typeof shards === 'object') {
    state.shardCache.clear();
    for (const [hex, obj] of Object.entries(shards)) {
      state.shardCache.set(`${state.baseUrl}::${hex}`, obj);
    }
  }
  if (polysemyDeep || idiomsDict || colloquial2027 || grammarCurated || corpusExIndex || heritageSupplement) {
    _hydrateV8LexiconData({
      polysemyDeep,
      idiomsDict,
      colloquial2027,
      grammarCurated,
      corpusExIndex,
      heritageSupplement,
    });
  }
  state.initialized = true;
}

export function _resetDictionaryForTests() {
  cancelIdleExtLoad();
  state.initialized = false;
  state.initPromise = null;
  state.baseUrl = './data/dict';
  state.meta = null;
  state.searchRecords = [];
  state.exactRecordMap.clear();
  state.extLoaded = false;
  state.extPromise = null;
  state.extBaseUrl = null;
  state.curatedRich = {};
  state.curatedRecords = [];
  state.radicalsList = BUILTIN_FALLBACK_RADICALS.slice();
  state.radicalByChar = new Map(BUILTIN_FALLBACK_RADICALS.map((r) => [r.r, r]));
  state.charsMap = {};
  state.radicalToChars = new Map();
  state.shardCache.clear();
  state.singleCharIndex.clear();
  state.charToWordsIndex = null;
  state.s2tLoaded = false;
  state.s2tChars = BUILTIN_S2T_CHARS;
  state.s2tPhrases = BUILTIN_S2T_PHRASES;
  state.t2sChars = BUILTIN_T2S_CHARS;
  state.t2sPhrases = BUILTIN_T2S_PHRASES;
  state.s2tMaxPhraseLen = 4;
  state.t2sMaxPhraseLen = 4;
  state.lastLocalVocabRaw = null;
  state.localVocabRevision = 0;
  state.cachedNotebookRecords = null;
  state.samplePoolCacheKey = '';
  state.samplePoolByLimit.clear();
  state.hsk3Loaded = false;
  state.hsk3LevelsRaw = null;
  state.hsk3MetaByWord.clear();
  state.hsk3PoolCache.clear();
  state.singleCharsByFreqBands = null;
  state.studyTopics1600 = null;
  state.studyTopicsPromise = null;
  state.studyTopicsSearchIndex = null;
  state.synAntLoaded = false;
  state.synAntMap = null;
  state.viPrimaryToWordsIndex = null;
  state.polysemyDeepMap = {};
  state.idiomsMap = {};
  state.idiomsList = [];
  state.idiomsMeta = null;
  state.colloquialCuratedMap = {};
  state.colloquialMinedMap = {};
  state.colloquialList = [];
  state.colloquialCategories = [];
  state.colloquialMeta = null;
  state.heritageSupplementMap = {};
  state.v8Loaded = false;
  state.v8Promise = null;
  state.v8BaseUrl = null;
  state.grammarCuratedCount = 0;
  state.corpusExIndexedWords = 0;
  state.corpusExUniqueSentences = 0;
  hydrateCorpusExIndex(null);
  hydrateGrammarCurated(null);
  memoryStorage.clear();
}

/**
 * Returns loaded meta.json or clean fallback stats.
 */
export function getDictMeta() {
  const localVocabCount = getNotebookSearchRecords().length;
  if (state.meta && typeof state.meta === 'object') {
    return {
      ...state.meta,
      loaded: true,
      indexed_entries: state.searchRecords.length,
      ext_loaded: state.extLoaded,
      s2t_loaded: state.s2tLoaded,
      hsk3_loaded: state.hsk3Loaded,
      syn_ant_loaded: state.synAntLoaded,
      v8_loaded: state.v8Loaded,
      idioms_count: state.idiomsList.length,
      colloquial_2027_count: state.colloquialList.length,
      polysemy_deep_count: Object.keys(state.polysemyDeepMap).length,
      curated_entries: state.curatedRecords.length,
      radicals_count: state.radicalsList.length,
      notebook_entries: localVocabCount,
    };
  }
  return {
    version: '2.0.0',
    total_entries: Math.max(state.searchRecords.length, state.curatedRecords.length, localVocabCount),
    vi_coverage_entries: Math.max(state.curatedRecords.length, localVocabCount),
    shard_count: 32,
    total_bytes: 0,
    sources: ['local_fallback'],
    loaded: state.initialized,
    indexed_entries: state.searchRecords.length,
    ext_loaded: state.extLoaded,
    s2t_loaded: state.s2tLoaded,
    hsk3_loaded: state.hsk3Loaded,
    syn_ant_loaded: state.synAntLoaded,
    v8_loaded: state.v8Loaded,
    idioms_count: state.idiomsList.length,
    colloquial_2027_count: state.colloquialList.length,
    polysemy_deep_count: Object.keys(state.polysemyDeepMap).length,
    curated_entries: state.curatedRecords.length,
    radicals_count: state.radicalsList.length,
    notebook_entries: localVocabCount,
  };
}

function resolveHsk3LevelRequest(level) {
  if (level === null || level === undefined) return { cacheKey: '', keys: [] };
  const raw = String(level)
    .trim()
    .toLowerCase()
    .replace(/^hsk\s*/, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '');
  if (!raw) return { cacheKey: '', keys: [] };
  if (raw === 'all' || raw === '1-9') {
    return { cacheKey: 'all', keys: ALL_HSK3_LEVEL_KEYS };
  }
  if (raw === '1-2') return { cacheKey: '1-2', keys: ['1', '2'] };
  if (raw === '3-4') return { cacheKey: '3-4', keys: ['3', '4'] };
  if (raw === '5-6') return { cacheKey: '5-6', keys: ['5', '6'] };
  if (raw === '7-9' || raw === '7' || raw === '8' || raw === '9') {
    return { cacheKey: '7-9', keys: ['7-9'] };
  }
  if (/^[1-6]$/.test(raw)) {
    return { cacheKey: raw, keys: [raw] };
  }
  return { cacheKey: '', keys: [] };
}

function buildSingleHsk3LevelPool(lvKey) {
  const cached = state.hsk3PoolCache.get(lvKey);
  if (cached) return cached;

  const hskLabel = HSK3_LEVEL_TO_LABEL[lvKey] || '';
  const out = [];

  if (state.hsk3Loaded && state.hsk3LevelsRaw?.levels && Array.isArray(state.hsk3LevelsRaw.levels[lvKey])) {
    const rows = state.hsk3LevelsRaw.levels[lvKey];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!Array.isArray(row) || !row[0]) continue;
      const w = String(row[0]);
      const idxRec = state.exactRecordMap.get(w) || null;
      const curated = state.curatedRich[w] || null;
      const rank = Number.isFinite(Number(row[1])) && Number(row[1]) > 0
        ? Number(row[1])
        : (idxRec?.rank || curated?.rank || 999999);
      out.push({
        w,
        tr: toTraditional(w, curated?.tr || ''),
        py: idxRec?.py || curated?.py || '',
        hv: idxRec?.hv || curated?.hv || '',
        vi: idxRec?.vi || curated?.vi || '',
        hsk: hskLabel,
        pos: String(row[2] || ''),
        freq: rank,
        rank,
        mw: String(row[3] || ''),
      });
    }
  } else {
    // Graceful fallback from loaded searchRecords + curatedRecords when hsk3_levels.json is not yet loaded
    const seen = new Set();
    const fallbackRecs = [];
    for (let i = 0; i < state.searchRecords.length; i += 1) {
      const rec = state.searchRecords[i];
      if (rec.hskLevel === lvKey && !seen.has(rec.w)) {
        seen.add(rec.w);
        fallbackRecs.push(rec);
      }
    }
    for (let i = 0; i < state.curatedRecords.length; i += 1) {
      const rec = state.curatedRecords[i];
      if (rec.hskLevel === lvKey && !seen.has(rec.w)) {
        seen.add(rec.w);
        fallbackRecs.push(rec);
      }
    }
    fallbackRecs.sort((a, b) => (a.rank || 999999) - (b.rank || 999999));
    for (let i = 0; i < fallbackRecs.length; i += 1) {
      const rec = fallbackRecs[i];
      const curated = state.curatedRich[rec.w] || null;
      const rank = rec.rank || 999999;
      out.push({
        w: rec.w,
        tr: toTraditional(rec.w, curated?.tr || ''),
        py: rec.py || '',
        hv: rec.hv || '',
        vi: rec.vi || '',
        hsk: hskLabel,
        pos: '',
        freq: rank,
        rank,
        mw: '',
      });
    }
  }

  state.hsk3PoolCache.set(lvKey, out);
  return out;
}

/**
 * Returns O(1)-cached official HSK 3.0 word pool for level `1..6`, `'1'..'6'`, `'7-9'`,
 * `'HSK 1'..'HSK 6'`, `'HSK 7-9'`, `'1-2'`, `'3-4'`, `'5-6'`, or `'all'`.
 * Combines `hsk3_levels.json` with `state.exactRecordMap` (falls back to `searchRecords` if unloaded).
 */
export function getHsk3LevelPool(level) {
  const { cacheKey, keys } = resolveHsk3LevelRequest(level);
  if (!cacheKey || keys.length === 0) return [];
  const cached = state.hsk3PoolCache.get(cacheKey);
  if (cached) return cached;

  if (keys.length === 1) {
    return buildSingleHsk3LevelPool(keys[0]);
  }

  const combined = [];
  for (let i = 0; i < keys.length; i += 1) {
    const part = buildSingleHsk3LevelPool(keys[i]);
    for (let j = 0; j < part.length; j += 1) {
      combined.push(part[j]);
    }
  }
  state.hsk3PoolCache.set(cacheKey, combined);
  return combined;
}

export const getHskWordsByLevel = getHsk3LevelPool;

/**
 * Synchronous O(1) dictionary index lookup (with Traditional -> Simplified fallback).
 * Returns `{ w, tr, py, hv, vi, hsk, rank, pos, mw } | null`.
 */
export function getIndexEntrySync(hanzi) {
  const raw = String(hanzi || '').trim();
  if (!raw) return null;

  let key = raw;
  let rec = state.exactRecordMap.get(key) || null;
  if (!rec && HANZI_CHAR_RE.test(raw)) {
    const simp = toSimplified(raw);
    if (simp !== raw) {
      rec = state.exactRecordMap.get(simp) || null;
      if (rec) key = simp;
    }
  }

  if (rec) {
    const hskMeta = state.hsk3MetaByWord.get(rec.w) || null;
    const curated = state.curatedRich[rec.w] || null;
    return {
      w: rec.w,
      tr: toTraditional(rec.w, curated?.tr || ''),
      py: rec.py || curated?.py || '',
      hv: rec.hv || curated?.hv || '',
      vi: rec.vi || curated?.vi || '',
      hsk: rec.hsk || hskMeta?.hsk || curated?.hsk || '',
      rank: rec.rank < 999999 ? rec.rank : (hskMeta?.rank || curated?.rank || 999999),
      pos: hskMeta?.pos || '',
      mw: hskMeta?.mw || '',
    };
  }

  // Fallback to curatedRich if searchIndex was not loaded
  let curated = Object.prototype.hasOwnProperty.call(state.curatedRich, raw) ? state.curatedRich[raw] : null;
  if (!curated && HANZI_CHAR_RE.test(raw)) {
    const simp = toSimplified(raw);
    if (simp !== raw && Object.prototype.hasOwnProperty.call(state.curatedRich, simp)) {
      curated = state.curatedRich[simp];
      key = simp;
    }
  }
  if (!curated) return null;

  const hskMeta = state.hsk3MetaByWord.get(key) || null;
  return {
    w: key,
    tr: toTraditional(key, curated.tr || ''),
    py: String(curated.py || (Array.isArray(curated.pys) ? curated.pys[0] : '') || ''),
    hv: String(curated.hv || ''),
    vi: String(curated.vi || curated.pos_defs?.[0]?.items?.[0]?.vi || ''),
    hsk: String(curated.hsk || hskMeta?.hsk || ''),
    rank: Number.isFinite(Number(curated.rank)) && Number(curated.rank) > 0
      ? Number(curated.rank)
      : (hskMeta?.rank || 999999),
    pos: hskMeta?.pos || '',
    mw: hskMeta?.mw || '',
  };
}

/**
 * O(1) dictionary membership check across primary + extended index (and curated entries).
 */
export function hasDictWord(hanzi) {
  const raw = String(hanzi || '').trim();
  if (!raw) return false;
  if (state.exactRecordMap.has(raw) || Object.prototype.hasOwnProperty.call(state.curatedRich, raw)) {
    return true;
  }
  if (HANZI_CHAR_RE.test(raw)) {
    const simp = toSimplified(raw);
    if (simp !== raw) {
      return state.exactRecordMap.has(simp) || Object.prototype.hasOwnProperty.call(state.curatedRich, simp);
    }
  }
  return false;
}

/**
 * O(1) frequency rank lookup (`state.exactRecordMap.get(hanzi)?.rank ?? 999999`).
 */
export function getWordRank(hanzi) {
  const raw = String(hanzi || '').trim();
  if (!raw) return 999999;
  let rec = state.exactRecordMap.get(raw) || null;
  if (!rec && HANZI_CHAR_RE.test(raw)) {
    const simp = toSimplified(raw);
    if (simp !== raw) {
      rec = state.exactRecordMap.get(simp) || null;
    }
  }
  if (rec && Number.isFinite(rec.rank) && rec.rank > 0) {
    return rec.rank;
  }
  const hskMeta = state.hsk3MetaByWord.get(raw);
  if (hskMeta && Number.isFinite(hskMeta.rank) && hskMeta.rank > 0) {
    return hskMeta.rank;
  }
  return 999999;
}

/**
 * Cached once per index load: returns single Hanzi characters grouped by frequency rank bands:
 * - `band0`: rank <= 2500
 * - `band1`: 2501..8000
 * - `band2`: 8001..25000
 * Excludes archaic/rare characters with `rank > 25000`.
 */
export function getSingleCharsByFreqBands() {
  if (state.singleCharsByFreqBands) {
    return state.singleCharsByFreqBands;
  }
  const b0 = [];
  const b1 = [];
  const b2 = [];
  const seen = new Set();

  const collect = (records) => {
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec || !rec.w || seen.has(rec.w)) continue;
      // Fast single-codepoint Hanzi check (supports BMP and CJK Ext-B surrogate pairs)
      if (rec.w.length > 2) continue;
      if (rec.w.length === 2 && rec.w.codePointAt(0) <= 0xffff) continue;
      if (!HANZI_CHAR_RE.test(rec.w)) continue;

      const rank = Number(rec.rank);
      if (!Number.isFinite(rank) || rank <= 0 || rank > 25000) continue;

      seen.add(rec.w);
      if (rank <= 2500) b0.push({ w: rec.w, rank });
      else if (rank <= 8000) b1.push({ w: rec.w, rank });
      else b2.push({ w: rec.w, rank });
    }
  };

  collect(state.searchRecords);
  collect(state.curatedRecords);

  b0.sort((a, b) => a.rank - b.rank);
  b1.sort((a, b) => a.rank - b.rank);
  b2.sort((a, b) => a.rank - b.rank);

  state.singleCharsByFreqBands = {
    band0: b0.map((x) => x.w),
    band1: b1.map((x) => x.w),
    band2: b2.map((x) => x.w),
  };
  return state.singleCharsByFreqBands;
}

function normalizeTopicBandKey(band) {
  const raw = String(band || '').trim().toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (!raw || raw === 'all') return '';
  if (raw === '1-2' || raw === 'hsk1-2') return 'hsk1-2';
  if (raw === '3-4' || raw === 'hsk3-4') return 'hsk3-4';
  if (raw === '5-6' || raw === 'hsk5-6') return 'hsk5-6';
  if (raw === '7-9' || raw === 'hsk7-9') return 'hsk7-9';
  return raw;
}

/**
 * Hydrates `data/study/topics_1600.json` directly into memory and builds its fast search index.
 * Returns normalized payload containing both `total` and `total_topics` (or `null` if invalid).
 */
export function hydrateStudyTopics1600(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.topics)) {
    return null;
  }
  const total = Number(payload.total ?? payload.total_topics ?? payload.topics.length) || payload.topics.length;
  const normalized = {
    ...payload,
    total,
    total_topics: total,
  };
  state.studyTopics1600 = normalized;
  state.studyTopicsSearchIndex = payload.topics.map((topic, idx) => ({
    idx,
    topic,
    idNorm: String(topic?.id || '').toLowerCase(),
    bandNorm: normalizeTopicBandKey(topic?.b),
    catRaw: String(topic?.c || ''),
    catNorm: normalizeVi(topic?.c || ''),
    tvNorm: normalizeVi(topic?.tv || ''),
    tc: String(topic?.tc || ''),
    descNorm: normalizeVi(topic?.d || ''),
    gramNorm: normalizeVi(topic?.g || ''),
    qText: String(topic?.q || ''),
    wordsJoined: Array.isArray(topic?.w) ? topic.w.join(' ') : '',
  }));
  return normalized;
}

/**
 * Lazy-fetch singleton loader for `data/study/topics_1600.json`.
 * Returns payload guaranteed to expose both `total` and `total_topics`.
 */
export async function getStudyTopics1600(baseUrl) {
  if (state.studyTopics1600) {
    return state.studyTopics1600;
  }
  if (state.studyTopicsPromise) {
    return state.studyTopicsPromise;
  }

  const url = resolveTopics1600Url(baseUrl);
  state.studyTopicsPromise = (async () => {
    const raw = await safeFetchJson(url);
    state.studyTopicsPromise = null;
    const hydrated = hydrateStudyTopics1600(raw);
    if (hydrated) return hydrated;
    return {
      version: '4.0.0',
      total: 0,
      total_topics: 0,
      bands: {},
      categories: [],
      band_categories: {},
      topics: [],
    };
  })();

  return state.studyTopicsPromise;
}

export const loadStudyTopics1600 = getStudyTopics1600;

/**
 * Fast synchronous filter/search over hydrated `topics_1600.json` by query, band, and category.
 */
export function searchStudyTopics(query = '', band = 'all', category = 'all', limit = 0) {
  const index = state.studyTopicsSearchIndex;
  if (!Array.isArray(index) || index.length === 0) return [];

  const bandFilter = normalizeTopicBandKey(band);
  const rawCat = String(category || '').trim();
  const catFilterNorm = rawCat && rawCat.toLowerCase() !== 'all' ? normalizeVi(rawCat) : '';
  const qRaw = String(query || '').trim();
  const hasHanzi = HANZI_CHAR_RE.test(qRaw);
  const qSimp = hasHanzi ? toSimplified(qRaw) : qRaw;
  const qNorm = normalizeVi(qRaw);
  const qTokens = !hasHanzi && qNorm.includes(' ') ? qNorm.split(' ').filter(Boolean) : null;
  const maxItems = Number(limit) > 0 ? Math.floor(Number(limit)) : 0;

  if (!qRaw) {
    const filtered = [];
    for (let i = 0; i < index.length; i += 1) {
      const item = index[i];
      if (bandFilter && item.bandNorm !== bandFilter) continue;
      if (catFilterNorm && item.catNorm !== catFilterNorm) continue;
      filtered.push(item.topic);
      if (maxItems > 0 && filtered.length >= maxItems) break;
    }
    return filtered;
  }

  const scored = [];
  for (let i = 0; i < index.length; i += 1) {
    const item = index[i];
    if (bandFilter && item.bandNorm !== bandFilter) continue;
    if (catFilterNorm && item.catNorm !== catFilterNorm) continue;

    let score = 0;
    if (hasHanzi) {
      if (item.tc.includes(qSimp) || (qSimp !== qRaw && item.tc.includes(qRaw))) {
        score = 100;
      } else if (item.wordsJoined.includes(qSimp) || (qSimp !== qRaw && item.wordsJoined.includes(qRaw))) {
        score = 80;
      } else if (item.qText.includes(qSimp) || (qSimp !== qRaw && item.qText.includes(qRaw))) {
        score = 60;
      }
    } else if (qNorm) {
      if (item.tvNorm === qNorm) {
        score = 120;
      } else if (item.tvNorm.startsWith(qNorm)) {
        score = 100;
      } else if (item.tvNorm.includes(qNorm)) {
        score = 85;
      } else if (item.catNorm.includes(qNorm)) {
        score = 70;
      } else if (item.descNorm.includes(qNorm)) {
        score = 55;
      } else if (item.gramNorm.includes(qNorm)) {
        score = 45;
      } else if (item.idNorm === qNorm) {
        score = 90;
      } else if (qTokens && qTokens.length > 1) {
        const hay = `${item.tvNorm} ${item.catNorm} ${item.descNorm} ${item.gramNorm}`;
        let allHit = true;
        for (let t = 0; t < qTokens.length; t += 1) {
          if (!hay.includes(qTokens[t])) {
            allHit = false;
            break;
          }
        }
        if (allHit) score = 50;
      }
    }

    if (score > 0) {
      scored.push({ topic: item.topic, score, idx: item.idx });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const sliced = maxItems > 0 ? scored.slice(0, maxItems) : scored;
  return sliced.map((x) => x.topic);
}

function isViSegmentExact(viRawOrSegs, qNorm, hasViDiacritics = false, startIdx = 0) {
  if (!viRawOrSegs || !qNorm) return false;
  if (isSingleCharPlainLatin(qNorm, hasViDiacritics)) return false;
  const segs = Array.isArray(viRawOrSegs)
    ? viRawOrSegs
    : (typeof viRawOrSegs === 'object' ? viRawOrSegs.segmentsNorm : cleanViForSearch(viRawOrSegs).segmentsNorm);
  if (!Array.isArray(segs)) return false;
  for (let i = startIdx; i < segs.length; i += 1) {
    if (segs[i] === qNorm) return true;
  }
  return false;
}

function scoreRecord(rec, ctx) {
  const { qRaw, qRawLower, qSimp, qNorm, spaceQNorm, qCompact, hasHanzi, hasViDiacritics, mode, singleCharPlainLatin } = ctx;
  let score = 0;
  let matchType = '';

  if (hasHanzi) {
    if (rec.w === qSimp || (qSimp !== qRaw && rec.w === qRaw) || (rec.tr && rec.tr === qRaw)) {
      score = 12000;
      matchType = 'hanzi_exact';
    } else if (rec.w.startsWith(qSimp) || (qSimp !== qRaw && rec.w.startsWith(qRaw)) || (rec.tr && rec.tr.startsWith(qRaw))) {
      score = 7200;
      matchType = 'hanzi_prefix';
    } else if (rec.w.indexOf(qSimp) !== -1 || (qSimp !== qRaw && rec.w.indexOf(qRaw) !== -1) || (rec.tr && rec.tr.indexOf(qRaw) !== -1)) {
      score = 4200;
      matchType = 'hanzi_contains';
    } else {
      return null;
    }
  } else {
    const cnBias = mode === 'cn' ? 1800 : mode === 'vi' ? -1800 : 0;
    const viBias = mode === 'vi' ? 2000 : mode === 'cn' ? -1200 : hasViDiacritics ? 900 : 0;

    // 0. Exact/prefix match for alphanumeric headwords (e.g. "996", "88", "OOTD", "AI", "PUA")
    if (qNorm && rec.wNorm) {
      if (rec.wNorm === qNorm) {
        score = 12000;
        matchType = 'headword_exact';
      } else if (rec.wNorm.startsWith(qNorm)) {
        score = 7200;
        matchType = 'headword_prefix';
      }
    }

    // 1. Pinyin check
    if (qCompact && rec.pyCompact) {
      if (rec.pyCompact === qCompact || rec.pySpaced === qNorm) {
        const s = 8800 + cnBias;
        if (s > score) {
          score = s;
          matchType = 'pinyin_exact';
        }
      } else if (rec.pyCompact.startsWith(qCompact) || rec.pySpaced.startsWith(qNorm)) {
        const s = 7200 + cnBias;
        if (s > score) {
          score = s;
          matchType = 'pinyin_prefix';
        }
      }
    }

    // 2. Hán Việt check
    if (qNorm && rec.hvNorm) {
      const hvIdx = rec.hvNorm.indexOf(qNorm);
      if (hvIdx !== -1) {
        if (!singleCharPlainLatin && rec.hvNorm === qNorm) {
          const s = 8100 + Math.round(cnBias * 0.6);
          if (s > score) {
            score = s;
            matchType = 'han_viet_exact';
          }
        } else if (hvIdx === 0) {
          const s = 4800 + Math.round(cnBias * 0.5);
          if (s > score) {
            score = s;
            matchType = 'han_viet_prefix';
          }
        } else if (rec.hvNorm.charCodeAt(hvIdx - 1) === 32) {
          const s = 3200 + Math.round(cnBias * 0.5);
          if (s > score) {
            score = s;
            matchType = 'han_viet_prefix';
          }
        } else if (qNorm.length >= 2) {
          const s = 2200 + Math.round(cnBias * 0.3);
          if (s > score) {
            score = s;
            matchType = 'han_viet_contains';
          }
        }
      }
    }

    // 3. Vietnamese meaning check on cleaned primary/secondary segments (fast substring pre-filter)
    const fullNorm = rec.viNorm;
    if (qNorm && fullNorm && fullNorm.indexOf(qNorm) !== -1) {
      const primaryNorm = rec.viPrimaryNorm || '';
      const secondaryNorm = rec.viSecondaryNorm || '';
      const segs = rec.viSegmentsNorm || [];

      let viBase = 0;
      let viType = '';

      if (!singleCharPlainLatin && primaryNorm === qNorm) {
        viBase = 9200;
        viType = 'vi_primary_exact';
      } else if (primaryNorm.startsWith(qNorm)) {
        viBase = 7300;
        viType = 'vi_primary_prefix';
      } else if (segs.length > 1 && isViSegmentExact(segs, qNorm, hasViDiacritics, 1)) {
        viBase = 6100;
        viType = 'vi_secondary_exact';
      } else {
        let secPrefix = false;
        for (let i = 1; i < segs.length; i += 1) {
          if (segs[i].startsWith(qNorm)) {
            secPrefix = true;
            break;
          }
        }
        if (secPrefix) {
          viBase = 4600;
          viType = 'vi_secondary_prefix';
        } else if (primaryNorm.indexOf(spaceQNorm) !== -1) {
          viBase = 3400;
          viType = 'vi_primary_word';
        } else if (secondaryNorm && secondaryNorm.indexOf(spaceQNorm) !== -1) {
          viBase = 2800;
          viType = 'vi_secondary_word';
        } else {
          viBase = qNorm.length >= 2 ? 1800 : 1200;
          viType = 'vi_contains';
        }
      }

      if (viBase > 0) {
        let s = viBase + viBias;
        // Prefer exact Vietnamese diacritics match when user explicitly typed tones
        if (hasViDiacritics && rec.viPrimary) {
          const pLow = rec.viPrimary.toLowerCase();
          if (pLow === qRawLower) s += 160;
          else if (pLow.startsWith(qRawLower)) s += 100;
        }
        if (s > score) {
          score = s;
          matchType = viType;
        }
      }
    }

    if (score <= 0) return null;
  }

  // Quality & popularity tie-breakers (v4.0 HSK 3.0 frequency-first)
  if (rec.isCurated) score += 60;
  if (rec.inNotebook) score += 400;
  score += rec.hskBonus !== undefined ? rec.hskBonus : getHskBonus(rec.hsk);
  score += rec.rankBonus !== undefined ? rec.rankBonus : computeRankBonus(rec.rank);
  score -= rec.w.length * 14;

  return { score, matchType };
}

function getLocalVocabRevision() {
  let raw = null;
  try {
    if (typeof globalThis.localStorage !== 'undefined' && typeof globalThis.localStorage.getItem === 'function') {
      raw = globalThis.localStorage.getItem(STORAGE_KEYS.LOCAL_VOCAB);
    }
  } catch {
    raw = null;
  }
  if (raw !== state.lastLocalVocabRaw) {
    state.lastLocalVocabRaw = raw;
    state.localVocabRevision += 1;
    state.cachedNotebookRecords = null;
  }
  return state.localVocabRevision;
}

function getNotebookSearchRecords() {
  getLocalVocabRevision();
  if (state.cachedNotebookRecords) {
    return state.cachedNotebookRecords;
  }
  const local = loadLocalVocab();
  const out = [];
  for (let i = 0; i < local.length; i += 1) {
    const item = local[i];
    if (!item || item.status === 'archived' || !item.hanzi) continue;
    const vi = String(item.meaning_vi || '');
    const hv = String(item.sino_vi || '');
    const viClean = cleanViForSearch(vi);
    out.push({
      w: item.hanzi,
      py: String(item.pinyin || ''),
      pyCompact: normalizePinyinCompact(item.pinyin_plain || item.pinyin || ''),
      pySpaced: normalizePinyinSpaced(item.pinyin_plain || item.pinyin || ''),
      hv,
      hvNorm: normalizeVi(hv),
      vi,
      viNorm: viClean.fullNorm,
      viPrimary: viClean.primary,
      viPrimaryNorm: viClean.primaryNorm,
      viSecondaryNorm: viClean.secondaryNorm,
      viSegmentsNorm: viClean.segmentsNorm,
      hsk: '',
      hskLevel: '',
      hskBonus: 0,
      rank: 1500,
      rankBonus: computeRankBonus(1500),
      isCurated: false,
      inNotebook: true,
    });
  }
  state.cachedNotebookRecords = out;
  return out;
}

/**
 * Bilingual search across search_index.json (+ search_index_ext.json) + curated_rich.json + local user alibaba vocab.
 * Supports Simplified & Traditional Chinese queries (auto-converted via `toSimplified`),
 * always returns `{ w, tr, py, hv, vi, hsk, rank, match_type, in_notebook }`.
 * Optimized single-pass bounded top-K scan: < 15 ms even on all 72,000 entries.
 */
export function searchBilingual(query, mode = 'auto', limit = 16) {
  const maxItems = Math.max(1, Math.min(100, Number(limit) || 16));
  const rawMode = String(mode || 'auto').toLowerCase();
  const normalizedMode =
    rawMode === 'cn' || rawMode === 'zh' || rawMode === 'cn-vi'
      ? 'cn'
      : rawMode === 'vi' || rawMode === 'vi-cn'
        ? 'vi'
        : 'auto';

  const qRaw = String(query || '').trim();
  const notebookRecords = getNotebookSearchRecords();
  const notebookSet = new Set(notebookRecords.map((r) => r.w));

  if (!qRaw) {
    const seen = new Set();
    const popular = [];
    for (const src of [state.curatedRecords, notebookRecords, state.searchRecords]) {
      for (let i = 0; i < src.length && popular.length < maxItems; i += 1) {
        const rec = src[i];
        if (seen.has(rec.w)) continue;
        seen.add(rec.w);
        popular.push({
          w: rec.w,
          tr: toTraditional(rec.w),
          py: rec.py,
          hv: rec.hv,
          vi: rec.vi,
          hsk: rec.hsk,
          rank: rec.rank,
          match_type: 'popular',
          in_notebook: notebookSet.has(rec.w),
        });
      }
    }
    return popular;
  }

  const hasHanzi = HANZI_CHAR_RE.test(qRaw);
  const qSimp = hasHanzi ? toSimplified(qRaw) : qRaw;
  const hasViDiacritics = VI_DIACRITIC_RE.test(qRaw);
  const qNorm = normalizeVi(qRaw);
  const qCompact = normalizePinyinCompact(qRaw);
  const singleCharPlainLatin = isSingleCharPlainLatin(qNorm, hasViDiacritics);

  const ctx = {
    qRaw,
    qRawLower: qRaw.toLowerCase(),
    qSimp,
    qNorm,
    spaceQNorm: ' ' + qNorm,
    qCompact,
    hasHanzi,
    hasViDiacritics,
    singleCharPlainLatin,
    mode: normalizedMode,
  };

  const needAutoInterleave =
    normalizedMode === 'auto' && !hasHanzi && !hasViDiacritics && qNorm.length >= 1 && qNorm.length <= 2;

  // Keep a small bounded top-K pool (deduplicated by Hanzi word)
  const poolCap = Math.max(maxItems * 3, 36);
  const topByWord = new Map();
  let minScoreInPool = -Infinity;

  // Dedicated Top-6 interleaving side-pools so neither Pinyin HSK 1-3 nor VI-primary HSK 1-3 is ever evicted
  const pyQuotaMap = needAutoInterleave ? new Map() : null;
  const viQuotaMap = needAutoInterleave ? new Map() : null;
  const quotaCap = 12;

  const upsertCandidate = (map, rec, score, matchType, cap) => {
    const existing = map.get(rec.w);
    if (existing) {
      if (score > existing._score) {
        existing._score = score;
        existing.match_type = matchType;
      }
      if (!existing.py && rec.py) existing.py = rec.py;
      if (!existing.hv && rec.hv) existing.hv = rec.hv;
      if (!existing.vi && rec.vi) existing.vi = rec.vi;
      if (!existing.hsk && rec.hsk) existing.hsk = rec.hsk;
      if (rec.rank < existing.rank) existing.rank = rec.rank;
      if (rec.inNotebook) existing.in_notebook = true;
      return;
    }
    map.set(rec.w, {
      w: rec.w,
      py: rec.py || '',
      hv: rec.hv || '',
      vi: rec.vi || '',
      hsk: rec.hsk || '',
      rank: rec.rank || 999999,
      match_type: matchType,
      in_notebook: Boolean(rec.inNotebook || notebookSet.has(rec.w)),
      _score: score,
    });
    if (cap && map.size > cap * 2) {
      const sorted = Array.from(map.values()).sort((a, b) => b._score - a._score || a.rank - b.rank);
      map.clear();
      for (let i = 0; i < cap; i += 1) {
        map.set(sorted[i].w, sorted[i]);
      }
    }
  };

  const consider = (rec) => {
    const scored = scoreRecord(rec, ctx);
    if (!scored) return;

    if (needAutoInterleave && isHsk1to3Key(rec.hskLevel)) {
      const bonus =
        (rec.isCurated ? 60 : 0) +
        (rec.inNotebook ? 400 : 0) +
        rec.hskBonus +
        rec.rankBonus -
        rec.w.length * 14;

      // Track Pinyin HSK 1-3 candidates
      if (qCompact && rec.pyCompact) {
        if (rec.pyCompact === qCompact || rec.pySpaced === qNorm) {
          upsertCandidate(pyQuotaMap, rec, 8800 + bonus, 'pinyin_exact', quotaCap);
        } else if (rec.pyCompact.startsWith(qCompact) || rec.pySpaced.startsWith(qNorm)) {
          upsertCandidate(pyQuotaMap, rec, 7200 + bonus, 'pinyin_prefix', quotaCap);
        }
      }

      // Track VI-primary HSK 1-3 candidates
      const pNorm = rec.viPrimaryNorm || '';
      if (pNorm) {
        if (!singleCharPlainLatin && pNorm === qNorm) {
          upsertCandidate(viQuotaMap, rec, 9200 + bonus, 'vi_primary_exact', quotaCap);
        } else if (pNorm.startsWith(qNorm)) {
          upsertCandidate(viQuotaMap, rec, 7300 + bonus, 'vi_primary_prefix', quotaCap);
        }
      }
    }

    if (topByWord.size >= poolCap && scored.score <= minScoreInPool && !topByWord.has(rec.w)) {
      return;
    }
    const existing = topByWord.get(rec.w);
    if (existing) {
      if (scored.score > existing._score) {
        existing._score = scored.score;
        existing.match_type = scored.matchType;
      }
      if (!existing.py && rec.py) existing.py = rec.py;
      if (!existing.hv && rec.hv) existing.hv = rec.hv;
      if (!existing.vi && rec.vi) existing.vi = rec.vi;
      if (!existing.hsk && rec.hsk) existing.hsk = rec.hsk;
      if (rec.rank < existing.rank) existing.rank = rec.rank;
      if (rec.inNotebook) existing.in_notebook = true;
      return;
    }

    topByWord.set(rec.w, {
      w: rec.w,
      py: rec.py || '',
      hv: rec.hv || '',
      vi: rec.vi || '',
      hsk: rec.hsk || '',
      rank: rec.rank || 999999,
      match_type: scored.matchType,
      in_notebook: Boolean(rec.inNotebook || notebookSet.has(rec.w)),
      _score: scored.score,
    });

    if (topByWord.size > poolCap * 1.5) {
      const sorted = Array.from(topByWord.values()).sort((a, b) => b._score - a._score || a.rank - b.rank);
      topByWord.clear();
      for (let i = 0; i < poolCap; i += 1) {
        topByWord.set(sorted[i].w, sorted[i]);
      }
      minScoreInPool = sorted[poolCap - 1]._score;
    }
  };

  for (let i = 0; i < state.curatedRecords.length; i += 1) {
    consider(state.curatedRecords[i]);
  }
  for (let i = 0; i < notebookRecords.length; i += 1) {
    consider(notebookRecords[i]);
  }
  for (let i = 0; i < state.searchRecords.length; i += 1) {
    consider(state.searchRecords[i]);
  }

  let ranked = Array.from(topByWord.values()).sort((a, b) => b._score - a._score || a.rank - b.rank);

  // Quota Interleaving Top 6 in 'auto' mode for short accentless Latin queries (<= 2 chars):
  // guarantee >= 2 Pinyin HSK 1-3 AND >= 2 VI-primary HSK 1-3 within Top 6 when available.
  if (needAutoInterleave && maxItems >= 2 && pyQuotaMap.size > 0 && viQuotaMap.size > 0) {
    const pyList = Array.from(pyQuotaMap.values()).sort((a, b) => b._score - a._score || a.rank - b.rank);
    const viList = Array.from(viQuotaMap.values()).sort((a, b) => b._score - a._score || a.rank - b.rank);

    const interleaved = [];
    const used = new Set();
    const firstIsPy = pyList[0]._score > viList[0]._score;
    const primaryList = firstIsPy ? pyList : viList;
    const secondaryList = firstIsPy ? viList : pyList;

    // Prefer pure non-overlapping items for the secondary quota first so match_type & prefix checks both pass
    const pickNext = (list, excludeSet) => {
      for (let i = 0; i < list.length; i += 1) {
        if (!used.has(list[i].w) && (!excludeSet || !excludeSet.has(list[i].w))) {
          return list[i];
        }
      }
      for (let i = 0; i < list.length; i += 1) {
        if (!used.has(list[i].w)) return list[i];
      }
      return null;
    };

    const primaryWordSet = new Set(primaryList.slice(0, 4).map((x) => x.w));
    const quotaEach = Math.min(2, Math.floor(Math.min(6, maxItems) / 2));

    for (let round = 0; round < quotaEach; round += 1) {
      const a = pickNext(primaryList, null);
      if (a && interleaved.length < maxItems) {
        used.add(a.w);
        interleaved.push(a);
      }
      const b = pickNext(secondaryList, primaryWordSet);
      if (b && interleaved.length < maxItems) {
        used.add(b.w);
        interleaved.push(b);
      }
    }

    for (let i = 0; i < ranked.length && interleaved.length < maxItems; i += 1) {
      if (used.has(ranked[i].w)) continue;
      used.add(ranked[i].w);
      interleaved.push(ranked[i]);
    }
    ranked = interleaved;
  } else {
    ranked = ranked.slice(0, maxItems);
  }

  // Trigger background load of extended 24k index if no strong match found yet
  const bestScore = ranked.length > 0 ? ranked[0]._score : 0;
  if (!state.extLoaded && !state.extPromise && state.initialized && (ranked.length === 0 || bestScore < 8000)) {
    ensureFullIndexLoaded(state.baseUrl).catch(() => {});
  }

  return ranked.map(({ _score, ...clean }) => {
    const recRef = state.exactRecordMap.get(clean.w);
    const out = {
      ...clean,
      tr: toTraditional(clean.w, recRef?.tr || ''),
    };
    if (recRef?.isIdiom) out.is_idiom = true;
    if (recRef?.isColloquial) {
      out.is_colloquial = true;
      if (recRef.yearTag) out.year_tag = recRef.yearTag;
      if (recRef.register) out.register = recRef.register;
    }
    return out;
  });
}

export const searchDictionary = searchBilingual;

/**
 * Local user lookup counter & personal notes helpers.
 */
export function getLookupCount(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return 0;
  const counts = readStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, {});
  return Math.max(0, Number(counts?.[key]) || 0);
}

function incrementLookupCount(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return 0;
  const counts = readStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, {});
  const next = (Number(counts?.[key]) || 0) + 1;
  counts[key] = next;
  writeStoreJson(STORAGE_KEYS.LOOKUP_COUNTS, counts);
  return next;
}

export function getUserNotes(hanzi) {
  const key = String(hanzi || '').trim();
  if (!key) return [];
  const all = readStoreJson(STORAGE_KEYS.USER_NOTES, {});
  return Array.isArray(all?.[key]) ? all[key].slice() : [];
}

export function addUserNote(hanzi, text, author = 'Bơ') {
  const key = String(hanzi || '').trim();
  const cleanText = String(text || '').trim();
  if (!key) return [];
  const all = readStoreJson(STORAGE_KEYS.USER_NOTES, {});
  const list = Array.isArray(all?.[key]) ? all[key].slice() : [];
  if (!cleanText) return list;

  const note = {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    author: String(author || 'Bơ').trim() || 'Bơ',
    text: cleanText,
    created_at: new Date().toISOString(),
  };
  list.unshift(note);
  all[key] = list.slice(0, 50);
  writeStoreJson(STORAGE_KEYS.USER_NOTES, all);
  return all[key].slice();
}

function getCachedAiEnrichment(hanzi) {
  const all = readStoreJson(STORAGE_KEYS.AI_CACHE, {});
  return all && typeof all === 'object' ? all[hanzi] || null : null;
}

function saveCachedAiEnrichment(hanzi, payload) {
  const all = readStoreJson(STORAGE_KEYS.AI_CACHE, {});
  all[hanzi] = {
    ...payload,
    cached_at: new Date().toISOString(),
  };
  // Keep cache bounded to 300 most recently enriched words to protect localStorage quota
  const keys = Object.keys(all);
  if (keys.length > 300) {
    keys
      .sort((a, b) => String(all[a]?.cached_at || '').localeCompare(String(all[b]?.cached_at || '')))
      .slice(0, keys.length - 300)
      .forEach((oldKey) => delete all[oldKey]);
  }
  writeStoreJson(STORAGE_KEYS.AI_CACHE, all);
}

function buildCharBreakdown(hanzi) {
  const chars = Array.from(String(hanzi || '')).filter((ch) => HANZI_CHAR_RE.test(ch));
  return chars.map((ch) => {
    const cInfo = state.charsMap[ch] || null;
    const single = state.singleCharIndex.get(ch) || null;
    const radChar = cInfo?.rad || '';
    const radObj = radChar ? state.radicalByChar.get(radChar) : null;
    return {
      ch,
      rad: radChar,
      rad_trad: radObj?.r_trad || radChar,
      rad_simp: radObj?.r_simp || radChar,
      rad_has_simp_diff: Boolean(radObj?.has_simp_diff),
      rad_hv: radObj?.hv || '',
      rad_vi: radObj?.vi || '',
      rad_py: radObj?.py || '',
      rad_strokes: radObj?.strokes || 0,
      rad_strokes_simp: radObj?.strokes_simp || radObj?.strokes || 0,
      decomp: cInfo?.decomp || '',
      hv: cInfo?.hv || single?.hv || '',
      py: single?.py || '',
      vi: cInfo?.vi || single?.vi || '',
    };
  });
}

async function fetchShard(shardHex, baseUrl) {
  const cleanBase = cleanBaseUrl(baseUrl);
  const cacheKey = `${cleanBase}::${shardHex}`;
  if (state.shardCache.has(cacheKey)) {
    return state.shardCache.get(cacheKey);
  }
  const data = await safeFetchJson(`${cleanBase}/shards/${shardHex}.json`);
  if (data && typeof data === 'object') {
    state.shardCache.set(cacheKey, data);
    return data;
  }
  return null;
}

/**
 * Full Hanzii-grade lookup:
 * Accepts both Simplified and Traditional Chinese queries (canonicalizes via `toSimplified`),
 * fetches shard -> merges curated_rich -> merges local notebook -> merges cached AI enrichment
 * -> attaches character radical breakdown, lookup count, and personal notes.
 * Never crashes even for unseen phrases (builds a clean synthetic breakdown).
 */
export async function lookupWordFull(hanzi, baseUrl = './data/dict') {
  const rawKey = String(hanzi || '').trim();
  if (!rawKey) return null;

  const cleanBase = cleanBaseUrl(baseUrl);
  if (!state.initialized) {
    await initDictionary(cleanBase);
  }

  const simpKey = HANZI_CHAR_RE.test(rawKey) ? toSimplified(rawKey) : rawKey;
  let key = simpKey;
  let shardHex = fnv1aShardHex(key);
  let shard = await fetchShard(shardHex, cleanBase);
  let shardEntry = shard && typeof shard === 'object' ? shard[key] || null : null;
  let curatedEntry = state.curatedRich[key] || null;
  let idiomEntry = state.idiomsMap[key] || null;
  let heritageEntry = (state.heritageSupplementMap && state.heritageSupplementMap[key]) || null;
  let colloqCuratedEntry = state.colloquialCuratedMap[key] || null;
  let colloqMinedEntry = state.colloquialMinedMap[key] || null;
  let polyEntry = state.polysemyDeepMap[key] || null;

  // Fallback to rawKey if it exists verbatim while simplified form does not
  if (!shardEntry && !curatedEntry && !idiomEntry && !heritageEntry && !colloqCuratedEntry && !colloqMinedEntry && !polyEntry && rawKey !== simpKey) {
    const rawCurated = state.curatedRich[rawKey] || null;
    const rawIdiom = state.idiomsMap[rawKey] || null;
    const rawHeritage = (state.heritageSupplementMap && state.heritageSupplementMap[rawKey]) || null;
    const rawColloqCurated = state.colloquialCuratedMap[rawKey] || null;
    const rawColloqMined = state.colloquialMinedMap[rawKey] || null;
    const rawPoly = state.polysemyDeepMap[rawKey] || null;
    const rawShardHex = fnv1aShardHex(rawKey);
    const rawShard = rawShardHex === shardHex ? shard : await fetchShard(rawShardHex, cleanBase);
    const rawShardEntry = rawShard && typeof rawShard === 'object' ? rawShard[rawKey] || null : null;
    if (rawCurated || rawShardEntry || rawIdiom || rawHeritage || rawColloqCurated || rawColloqMined || rawPoly) {
      key = rawKey;
      shardHex = rawShardHex;
      shard = rawShard;
      shardEntry = rawShardEntry;
      curatedEntry = rawCurated;
      idiomEntry = rawIdiom;
      heritageEntry = rawHeritage;
      colloqCuratedEntry = rawColloqCurated;
      colloqMinedEntry = rawColloqMined;
      polyEntry = rawPoly;
    }
  }

  const colloqEntry = colloqCuratedEntry || colloqMinedEntry || null;
  const indexedEntry = state.exactRecordMap.get(key) || null;
  const aiCached = getCachedAiEnrichment(key);

  const notebookWords = loadLocalVocab();
  const notebookEntry =
    notebookWords.find((w) => w.hanzi_key === key || w.hanzi === key || w.hanzi === rawKey) || null;

  const charBreakdown = buildCharBreakdown(key);
  const syntheticHv = charBreakdown.map((c) => c.hv).filter(Boolean).join(' ');
  const syntheticRad = charBreakdown.find((c) => c.rad)?.rad || '';
  const syntheticPy = charBreakdown.map((c) => c.py).filter(Boolean).join(' ');

  const foundInAnySource = Boolean(
    shardEntry || curatedEntry || idiomEntry || heritageEntry || colloqEntry || polyEntry || notebookEntry || aiCached || indexedEntry
  );

  // Merge base -> index -> notebook -> v8 -> curated -> AI cache
  const rawTr =
    curatedEntry?.tr ||
    colloqCuratedEntry?.tr ||
    idiomEntry?.tr ||
    heritageEntry?.tr ||
    shardEntry?.tr ||
    colloqMinedEntry?.tr ||
    notebookEntry?.traditional ||
    '';
  const merged = {
    w: key,
    tr: toTraditional(key, rawTr),
    py:
      curatedEntry?.py ||
      colloqCuratedEntry?.py ||
      idiomEntry?.py ||
      heritageEntry?.py ||
      shardEntry?.py ||
      colloqMinedEntry?.py ||
      indexedEntry?.py ||
      notebookEntry?.pinyin ||
      aiCached?.py ||
      (Array.isArray(polyEntry?.pys) ? polyEntry.pys[0] : '') ||
      syntheticPy ||
      '',
    pys: [],
    hv:
      curatedEntry?.hv ||
      colloqCuratedEntry?.hv ||
      idiomEntry?.hv ||
      heritageEntry?.hv ||
      shardEntry?.hv ||
      colloqMinedEntry?.hv ||
      indexedEntry?.hv ||
      notebookEntry?.sino_vi ||
      aiCached?.hv ||
      syntheticHv ||
      '',
    rad: curatedEntry?.rad || heritageEntry?.rad || shardEntry?.rad || syntheticRad || '',
    hsk: curatedEntry?.hsk || heritageEntry?.hsk || shardEntry?.hsk || indexedEntry?.hsk || aiCached?.hsk || '',
    tocfl: curatedEntry?.tocfl || heritageEntry?.tocfl || shardEntry?.tocfl || aiCached?.tocfl || '',
    rank: curatedEntry?.rank || shardEntry?.rank || indexedEntry?.rank || 0,
    vi:
      curatedEntry?.vi ||
      colloqCuratedEntry?.vi ||
      idiomEntry?.vi ||
      heritageEntry?.vi ||
      shardEntry?.vi ||
      colloqMinedEntry?.vi ||
      indexedEntry?.vi ||
      notebookEntry?.meaning_vi ||
      aiCached?.vi ||
      (Array.isArray(polyEntry?.senses) ? polyEntry.senses[0]?.vi : '') ||
      '',
    pos_defs: [],
    mw: [],
    syn: [],
    ant: [],
    cmp: [],
    diff: [],
    cultural_note: curatedEntry?.cultural_note || aiCached?.cultural_note || '',
    char_breakdown: charBreakdown,
    in_notebook: Boolean(notebookEntry && notebookEntry.status !== 'archived'),
    ai_enriched: Boolean(aiCached),
    synthetic: !foundInAnySource,
    shard: shardHex,
    // v8.0.0 rich metadata
    is_idiom: Boolean(idiomEntry),
    idiom_meta: idiomEntry
      ? {
        literal_vi: String(idiomEntry.literal_vi || ''),
        fig_vi: String(idiomEntry.fig_vi || ''),
        tone: String(idiomEntry.tone || 'neutral'),
        cat: String(idiomEntry.cat || ''),
        origin_hint: String(idiomEntry.origin_hint || ''),
      }
      : null,
    is_colloquial: Boolean(colloqEntry),
    colloquial_meta: colloqEntry
      ? {
        cat: String(colloqEntry.cat || ''),
        year_tag: String(colloqEntry.year_tag || '2027'),
        register: String(colloqEntry.register || ''),
        formal_equiv: String(colloqEntry.formal_equiv || ''),
        usage_tip_vi: String(colloqEntry.usage_tip_vi || ''),
        tag: String(colloqEntry.tag || ''),
        is_curated: Boolean(colloqCuratedEntry),
      }
      : null,
    year_tag: colloqEntry ? String(colloqEntry.year_tag || '2027') : '',
    register: colloqEntry ? String(colloqEntry.register || '') : '',
  };

  if (idiomEntry) {
    merged.literal_vi = String(idiomEntry.literal_vi || '');
    merged.fig_vi = String(idiomEntry.fig_vi || '');
    merged.tone = String(idiomEntry.tone || 'neutral');
    merged.origin_hint = String(idiomEntry.origin_hint || '');
    if (!merged.cat && idiomEntry.cat) merged.cat = String(idiomEntry.cat);
  }
  if (colloqEntry) {
    if (colloqEntry.formal_equiv) merged.formal_equiv = String(colloqEntry.formal_equiv);
    if (colloqEntry.usage_tip_vi) merged.usage_tip_vi = String(colloqEntry.usage_tip_vi);
    if (colloqEntry.cat) merged.cat = String(colloqEntry.cat);
  }

  if (heritageEntry) {
    merged.is_heritage = true;
    if (!merged.cat && heritageEntry.cat) merged.cat = String(heritageEntry.cat);
    if (!merged.origin_hint && heritageEntry.origin_hint) merged.origin_hint = String(heritageEntry.origin_hint);
    merged.source_tag = String(heritageEntry.source_tag || 'heritage_supplement_v83');
  }

  // Polyphones list
  const pySet = new Set();
  if (merged.py) pySet.add(merged.py);
  for (const list of [curatedEntry?.pys, polyEntry?.pys, heritageEntry?.pys, shardEntry?.pys, aiCached?.pys]) {
    if (Array.isArray(list)) list.filter(Boolean).forEach((p) => pySet.add(String(p)));
  }
  if (Array.isArray(polyEntry?.senses)) {
    for (let i = 0; i < polyEntry.senses.length; i += 1) {
      const sp = polyEntry.senses[i]?.py;
      if (sp) pySet.add(String(sp));
    }
  }
  merged.pys = Array.from(pySet);

  // Base POS definitions (preserving curated -> AI -> colloquial curated -> idiom -> heritage -> shard -> notebook -> synthetic)
  let basePosDefs = [];
  if (Array.isArray(curatedEntry?.pos_defs) && curatedEntry.pos_defs.length > 0) {
    basePosDefs = curatedEntry.pos_defs;
  } else if (Array.isArray(aiCached?.pos_defs) && aiCached.pos_defs.length > 0) {
    basePosDefs = aiCached.pos_defs;
  } else if (Array.isArray(colloqCuratedEntry?.pos_defs) && colloqCuratedEntry.pos_defs.length > 0) {
    basePosDefs = colloqCuratedEntry.pos_defs;
  } else if (Array.isArray(idiomEntry?.pos_defs) && idiomEntry.pos_defs.length > 0) {
    basePosDefs = idiomEntry.pos_defs;
  } else if (Array.isArray(heritageEntry?.pos_defs) && heritageEntry.pos_defs.length > 0) {
    basePosDefs = heritageEntry.pos_defs;
  } else if (Array.isArray(shardEntry?.pos_defs) && shardEntry.pos_defs.length > 0) {
    basePosDefs = shardEntry.pos_defs;
  } else if (colloqMinedEntry?.vi) {
    basePosDefs = [
      {
        pos: colloqMinedEntry.register || 'Khẩu ngữ 2027',
        items: [{ vi: colloqMinedEntry.vi, cn_gloss: '', examples: [] }],
      },
    ];
  } else if (notebookEntry && (notebookEntry.meaning_vi || notebookEntry.example_cn)) {
    basePosDefs = [
      {
        pos: notebookEntry.pos && !/^\[.*\]$/.test(notebookEntry.pos) ? notebookEntry.pos : 'Sổ tay alibaba',
        items: [
          {
            vi: notebookEntry.meaning_vi || 'Từ trong sổ tay alibaba',
            cn_gloss: '',
            examples: notebookEntry.example_cn
              ? [{ cn: notebookEntry.example_cn, py: '', vi: notebookEntry.example_vi || '' }]
              : [],
          },
        ],
      },
    ];
  } else if (!foundInAnySource && charBreakdown.length > 0) {
    const charItems = charBreakdown
      .filter((c) => c.vi || c.hv)
      .map((c) => ({
        vi: `${c.ch}${c.py ? ` (${c.py})` : ''}${c.hv ? ` [${c.hv}]` : ''}: ${c.vi || 'Hán tự thành phần'}`,
        cn_gloss: c.decomp ? `Cấu tạo: ${c.decomp}` : '',
        examples: [],
      }));
    if (charItems.length > 0) {
      basePosDefs = [{ pos: 'Phân tích từng chữ Hán', items: charItems }];
      if (!merged.vi) {
        merged.vi = charBreakdown.map((c) => c.vi || c.hv || c.ch).filter(Boolean).join(' · ');
      }
    }
  }

  // Expand ALL senses from polysemy_deep (preserving curated/shard glosses & examples)
  const fallbackPos = idiomEntry
    ? 'Thành ngữ (成语)'
    : colloqEntry
      ? (colloqEntry.register || 'Khẩu ngữ 2027')
      : (polyEntry?.pos || '');
  const expandedPosDefs = expandPosDefsWithPolysemy(basePosDefs, polyEntry, fallbackPos);
  merged.pos_defs = expandedPosDefs;

  // Measure words, synonyms, antonyms, compounds, confusable distinctions
  merged.mw =
    (Array.isArray(curatedEntry?.mw) && curatedEntry.mw.length > 0 && curatedEntry.mw) ||
    (Array.isArray(aiCached?.mw) && aiCached.mw.length > 0 && aiCached.mw) ||
    (Array.isArray(shardEntry?.mw) ? shardEntry.mw : []);

  const mapSynAnt = state.synAntMap && (state.synAntMap[key] || state.synAntMap[rawKey]) || null;
  merged.ant = mergeHydratedRelLists(
    key,
    [curatedEntry?.ant, aiCached?.ant, shardEntry?.ant, mapSynAnt?.a],
    null,
    6,
  );
  const antSet = new Set(merged.ant.map((x) => x.w));
  merged.syn = mergeHydratedRelLists(
    key,
    [curatedEntry?.syn, aiCached?.syn, shardEntry?.syn, mapSynAnt?.s],
    antSet,
    8,
  );

  // Lightweight O(1) runtime fallback for synonyms if still empty
  if (merged.syn.length === 0 && state.searchRecords.length > 0) {
    const pNorm = indexedEntry?.viPrimaryNorm || cleanViForSearch(merged.vi).primaryNorm;
    if (pNorm && pNorm.length >= 4 && pNorm.length <= 26 && !RUNTIME_SYN_SKIP_VI.has(pNorm)) {
      const bucket = ensureViPrimaryToWordsIndex().get(pNorm);
      if (bucket && bucket.length > 1) {
        const seenSyn = new Set([key, ...antSet]);
        for (let i = 0; i < bucket.length && merged.syn.length < 6; i += 1) {
          const cand = bucket[i];
          if (!cand || seenSyn.has(cand.w)) continue;
          seenSyn.add(cand.w);
          merged.syn.push({
            w: cand.w,
            tr: toTraditional(cand.w),
            py: cand.py || '',
            hv: cand.hv || '',
            vi: cand.vi || '',
          });
        }
      }
    }
  }

  merged.cmp = (
    (Array.isArray(curatedEntry?.cmp) && curatedEntry.cmp.length > 0 && curatedEntry.cmp) ||
    (Array.isArray(shardEntry?.cmp) && shardEntry.cmp.length > 0 && shardEntry.cmp) ||
    (Array.isArray(aiCached?.cmp) ? aiCached.cmp : [])
  ).slice();

  // Dynamically enrich compounds from loaded index when curated/shard has fewer than 6
  if (merged.cmp.length < 6 && state.searchRecords.length > 0) {
    const seenCmp = new Set(merged.cmp.map((c) => c?.w).filter(Boolean));
    const dynamicCompounds = findCompoundsForWord(key, 10);
    for (let i = 0; i < dynamicCompounds.length && merged.cmp.length < 10; i += 1) {
      const item = dynamicCompounds[i];
      if (!item || !item.w || seenCmp.has(item.w)) continue;
      seenCmp.add(item.w);
      merged.cmp.push(item);
    }
  }

  merged.diff =
    (Array.isArray(curatedEntry?.diff) && curatedEntry.diff.length > 0 && curatedEntry.diff) ||
    (Array.isArray(aiCached?.diff) && aiCached.diff.length > 0 && aiCached.diff) ||
    (Array.isArray(shardEntry?.diff) ? shardEntry.diff : []);

  // Guarantee EVERY SINGLE SENSE has >= 10 distinct, sense-specific bilingual examples!
  merged.pos_defs = ensureTenExamplesPerSense(merged, merged.pos_defs);

  merged.lookup_count = incrementLookupCount(key);
  merged.user_notes = getUserNotes(key);

  return merged;
}

export const lookupWord = lookupWordFull;

/**
 * Returns compact dictionary records `{ w, py, hv, vi, hsk }` sampled across
 * curatedRecords + local notebook + searchRecords so quiz engines can pull
 * realistic Vietnamese meanings and Hanzi distractors in <0.1ms/call (memoized).
 * Supports limits up to 2000 (default 120 for full backward compatibility).
 */
export function getDictionarySamplePool(limit = 120) {
  const maxItems = Math.max(1, Math.min(2000, Number(limit) || 120));
  const vocabRev = getLocalVocabRevision();
  const revKey = `${state.curatedRecords.length}|${state.searchRecords.length}|${vocabRev}`;

  if (state.samplePoolCacheKey !== revKey) {
    state.samplePoolCacheKey = revKey;
    state.samplePoolByLimit.clear();
  }

  const cached = state.samplePoolByLimit.get(maxItems);
  if (cached) {
    return cached;
  }

  const out = [];
  const seen = new Set();

  const pushRec = (rec) => {
    if (!rec || !rec.w || seen.has(rec.w)) return false;
    const vi = String(rec.vi || '').trim();
    const py = String(rec.py || '').trim();
    if (!vi && !py) return false;
    seen.add(rec.w);
    out.push({
      w: rec.w,
      py,
      hv: String(rec.hv || '').trim(),
      vi,
      hsk: String(rec.hsk || '').trim(),
    });
    return true;
  };

  // 1. Curated high-craft words first
  for (let i = 0; i < state.curatedRecords.length && out.length < maxItems; i += 1) {
    pushRec(state.curatedRecords[i]);
  }

  // 2. Local user alibaba notebook words (cached per vocab revision)
  const notebookRecords = getNotebookSearchRecords();
  for (let i = 0; i < notebookRecords.length && out.length < maxItems; i += 1) {
    pushRec(notebookRecords[i]);
  }

  // 3. Deterministically stride across searchRecords for diverse lengths & HSK levels
  const totalSearch = state.searchRecords.length;
  if (totalSearch > 0 && out.length < maxItems) {
    const remaining = maxItems - out.length;
    const step = Math.max(1, Math.floor(totalSearch / Math.max(remaining * 2, 1)));
    for (let i = 0; i < totalSearch && out.length < maxItems; i += step) {
      pushRec(state.searchRecords[i]);
    }
    // Fill any tail slots linearly from top of index
    for (let i = 0; i < totalSearch && out.length < maxItems; i += 1) {
      pushRec(state.searchRecords[i]);
    }
  }

  if (state.samplePoolByLimit.size >= 16) {
    state.samplePoolByLimit.clear();
  }
  state.samplePoolByLimit.set(maxItems, out);
  return out;
}

function ensureCharToWordsIndex() {
  if (state.charToWordsIndex) return state.charToWordsIndex;
  const idx = new Map();

  const addRecord = (rec) => {
    if (!rec || !rec.w) return;
    const seenChars = new Set();
    for (const ch of rec.w) {
      if (!HANZI_CHAR_RE.test(ch) || seenChars.has(ch)) continue;
      seenChars.add(ch);
      let bucket = idx.get(ch);
      if (!bucket) {
        bucket = [];
        idx.set(ch, bucket);
      }
      if (bucket.length < CHAR_INDEX_CAP) {
        bucket.push(rec);
      }
    }
  };

  // Pass 1: Curated words highest priority
  for (let i = 0; i < state.curatedRecords.length; i += 1) {
    addRecord(state.curatedRecords[i]);
  }
  // Pass 2: HSK-tagged words
  for (let i = 0; i < state.searchRecords.length; i += 1) {
    if (state.searchRecords[i].hsk) addRecord(state.searchRecords[i]);
  }
  // Pass 3: Remaining words in index frequency order
  for (let i = 0; i < state.searchRecords.length; i += 1) {
    if (!state.searchRecords[i].hsk) addRecord(state.searchRecords[i]);
  }

  state.charToWordsIndex = idx;
  return idx;
}

/**
 * Returns up to `limit` related words for `hanzi` (or word object) in O(1) amortized time (< 0.1ms/call):
 * prioritizes compounds/synonyms -> words containing `hanzi` -> words sharing a character -> same radical -> sample pool.
 */
export function getRelatedWordsForWord(hanziOrObj, limit = 6) {
  const isObj = hanziOrObj && typeof hanziOrObj === 'object';
  const rawHanzi = isObj ? String(hanziOrObj.w || hanziOrObj.hanzi || '').trim() : String(hanziOrObj || '').trim();
  if (!rawHanzi) return [];

  const key = HANZI_CHAR_RE.test(rawHanzi) ? toSimplified(rawHanzi) : rawHanzi;
  const maxItems = Math.max(1, Math.min(30, Number(limit) || 6));
  const out = [];
  const seen = new Set([key]);

  const pushCandidate = (item, relation) => {
    if (out.length >= maxItems || !item) return false;
    const w = String(item.w || '').trim();
    if (!w || seen.has(w)) return false;
    const vi = String(item.vi || '').trim();
    const py = String(item.py || '').trim();
    if (!vi && !py) return false;
    seen.add(w);
    out.push({
      w,
      tr: toTraditional(w, item.tr || ''),
      py,
      hv: String(item.hv || '').trim(),
      vi,
      hsk: String(item.hsk || '').trim(),
      relation,
    });
    return true;
  };

  // 1. Direct cmp / syn from supplied object or curatedRich
  const sourceObj = isObj ? hanziOrObj : state.curatedRich[key] || null;
  if (sourceObj) {
    if (Array.isArray(sourceObj.cmp)) {
      for (let i = 0; i < sourceObj.cmp.length && out.length < maxItems; i += 1) {
        pushCandidate(sourceObj.cmp[i], 'compound');
      }
    }
    if (Array.isArray(sourceObj.syn)) {
      for (let i = 0; i < sourceObj.syn.length && out.length < maxItems; i += 1) {
        pushCandidate(sourceObj.syn[i], 'synonym');
      }
    }
  }

  // 2. O(1) char-to-words inverted index: compounds containing full `key`, then shared-character words
  if (out.length < maxItems) {
    const charIndex = ensureCharToWordsIndex();
    const chars = Array.from(key).filter((ch) => HANZI_CHAR_RE.test(ch));

    if (chars.length > 0) {
      const firstBucket = charIndex.get(chars[0]) || [];
      for (let i = 0; i < firstBucket.length && out.length < maxItems; i += 1) {
        const rec = firstBucket[i];
        if (rec.w.length > key.length && rec.w.indexOf(key) !== -1) {
          pushCandidate(rec, 'compound');
        }
      }
    }

    for (let c = 0; c < chars.length && out.length < maxItems; c += 1) {
      const bucket = charIndex.get(chars[c]) || [];
      for (let i = 0; i < bucket.length && out.length < maxItems; i += 1) {
        pushCandidate(bucket[i], 'shared_char');
      }
    }

    // 3. Same Kangxi radical fallback
    if (out.length < maxItems) {
      const rad = (isObj && hanziOrObj.rad) || (chars[0] ? state.charsMap[chars[0]]?.rad : '');
      if (rad) {
        const radChars = state.radicalToChars.get(rad);
        if (radChars) {
          for (const rc of radChars) {
            if (out.length >= maxItems) break;
            const single = state.singleCharIndex.get(rc);
            if (single) pushCandidate(single, 'same_radical');
            if (out.length >= maxItems) break;
            const bucket = charIndex.get(rc);
            if (bucket && bucket.length > 0) {
              pushCandidate(bucket[0], 'same_radical');
            }
          }
        }
      }
    }
  }

  // 4. Memoized sample pool fallback if still under limit
  if (out.length < maxItems) {
    const pool = getDictionarySamplePool(120);
    for (let i = 0; i < pool.length && out.length < maxItems; i += 1) {
      pushCandidate(pool[i], 'related');
    }
  }

  return out;
}

/**
 * Scans curatedRecords then searchRecords for multi-character entries containing `hanzi`
 * (with `rec.w !== hanzi`), sorted by curated -> HSK -> frequency rank, returning `{ w, py, hv, vi }`.
 */
export function findCompoundsForWord(hanzi, limit = 10) {
  const rawKey = String(hanzi || '').trim();
  if (!rawKey) return [];
  const key = HANZI_CHAR_RE.test(rawKey) ? toSimplified(rawKey) : rawKey;
  const maxItems = Math.max(1, Math.min(50, Number(limit) || 10));

  const candidates = [];
  const seen = new Set();

  const collectFrom = (records) => {
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec || !rec.w || rec.w === key || rec.w.length <= key.length) continue;
      if (rec.w.indexOf(key) === -1) continue;
      if (seen.has(rec.w)) continue;
      seen.add(rec.w);
      candidates.push(rec);
    }
  };

  collectFrom(state.curatedRecords);
  collectFrom(state.searchRecords);

  candidates.sort((a, b) => {
    if (Boolean(a.isCurated) !== Boolean(b.isCurated)) return a.isCurated ? -1 : 1;
    if (Boolean(a.hsk) !== Boolean(b.hsk)) return a.hsk ? -1 : 1;
    const rankDiff = (a.rank || 999999) - (b.rank || 999999);
    if (rankDiff !== 0) return rankDiff;
    return a.w.length - b.w.length;
  });

  return candidates.slice(0, maxItems).map((rec) => ({
    w: rec.w,
    py: rec.py || '',
    hv: rec.hv || '',
    vi: rec.vi || '',
  }));
}

/**
 * Looks up single-character Pinyin from `state.singleCharIndex` (or curatedRich fallback).
 */
export function getSingleCharPinyin(ch) {
  const rawKey = String(ch || '').trim();
  if (!rawKey) return '';
  const key = HANZI_CHAR_RE.test(rawKey) ? toSimplified(rawKey) : rawKey;
  const single = state.singleCharIndex.get(key) || state.singleCharIndex.get(rawKey);
  if (single && single.py) return String(single.py);
  const curated = state.curatedRich[key] || state.curatedRich[rawKey];
  if (curated && curated.py) return String(curated.py);
  return '';
}

/**
 * Returns rich starter/curated word previews (`肚子`, `缝`, `阿里巴巴`, `供应商`, `采购`, ...)
 * from loaded `curatedRich` or built-in starter fallback list.
 */
export function getCuratedShowcaseWords(limit = 18) {
  const maxItems = Math.max(1, Math.min(50, Number(limit) || 18));
  const out = [];
  const seen = new Set();

  const pushCuratedEntry = (k, entry) => {
    const w = String(entry?.w || k || '').trim();
    if (!w || seen.has(w)) return;
    seen.add(w);
    out.push({
      w,
      py: String(entry?.py || (Array.isArray(entry?.pys) ? entry.pys[0] : '') || ''),
      hv: String(entry?.hv || ''),
      vi: String(entry?.vi || entry?.pos_defs?.[0]?.items?.[0]?.vi || ''),
      hsk: String(entry?.hsk || ''),
      rad: String(entry?.rad || ''),
    });
  };

  if (state.curatedRich && Object.keys(state.curatedRich).length > 0) {
    for (const key of SHOWCASE_PREFERRED_ORDER) {
      if (out.length >= maxItems) break;
      if (state.curatedRich[key]) {
        pushCuratedEntry(key, state.curatedRich[key]);
      }
    }
    for (const [k, entry] of Object.entries(state.curatedRich)) {
      if (out.length >= maxItems) break;
      pushCuratedEntry(k, entry);
    }
  }

  for (let i = 0; i < BUILTIN_SHOWCASE_FALLBACK.length && out.length < maxItems; i += 1) {
    const fb = BUILTIN_SHOWCASE_FALLBACK[i];
    if (seen.has(fb.w)) continue;
    seen.add(fb.w);
    out.push({ ...fb });
  }

  return out.slice(0, maxItems);
}

/**
 * Returns all 214 Kangxi radicals grouped by stroke count (plus flat array & lookup map).
 */
export function getRadicalsList() {
  const byStrokesObj = {};
  for (const rad of state.radicalsList) {
    const s = Math.max(1, Number(rad.strokes) || 1);
    if (!byStrokesObj[s]) byStrokesObj[s] = [];
    byStrokesObj[s].push(rad);
  }
  const groups = Object.keys(byStrokesObj)
    .map(Number)
    .sort((a, b) => a - b)
    .map((strokes) => ({
      strokes,
      radicals: byStrokesObj[strokes],
    }));

  return {
    total: state.radicalsList.length,
    radicals: state.radicalsList.slice(),
    groups,
    by_strokes: byStrokesObj,
  };
}

/**
 * Finds all dictionary words/characters containing the given Kangxi radical.
 * Resolves Traditional (馬, 魚, 言), Simplified (马, 鱼, 讠), or positional variants (氵, 扌, 钅)
 * and returns characters & words matching BOTH Simplified and Traditional forms.
 */
export function searchByRadical(radicalChar, limit = 60) {
  const target = String(radicalChar || '').trim();
  if (!target) return [];
  const maxItems = Math.max(1, Math.min(200, Number(limit) || 60));

  const radObj = state.radicalByChar.get(target) || null;
  const matchingChars = new Set(state.radicalToChars.get(target) || []);
  if (radObj && radObj.r && radObj.r !== target) {
    for (const ch of (state.radicalToChars.get(radObj.r) || [])) {
      matchingChars.add(ch);
    }
  }
  matchingChars.add(target);
  if (radObj?.r_trad) matchingChars.add(radObj.r_trad);
  if (radObj?.r_simp) matchingChars.add(radObj.r_simp);

  const canonicalRad = radObj?.r || target;
  const results = [];
  const seen = new Set();

  // 1. Single characters from charsMap with this radical (enriched with pinyin & vi)
  for (const ch of matchingChars) {
    if (seen.has(ch)) continue;
    const cInfo = state.charsMap[ch];
    const idxRec = state.singleCharIndex.get(ch);
    const curRec = state.curatedRich[ch];
    if (!cInfo && !idxRec && !curRec) continue;

    seen.add(ch);
    results.push({
      w: ch,
      tr: curRec?.tr || toTraditional(ch),
      py: curRec?.py || idxRec?.py || '',
      hv: curRec?.hv || cInfo?.hv || idxRec?.hv || '',
      vi: curRec?.vi || idxRec?.vi || cInfo?.vi || '',
      hsk: curRec?.hsk || idxRec?.hsk || '',
      rank: curRec?.rank || idxRec?.rank || 50000,
      rad: canonicalRad,
      decomp: cInfo?.decomp || '',
      is_single_char: true,
    });
  }

  // 2. Multi-character words containing those characters from curated + search_index
  const scanWords = (records) => {
    for (let i = 0; i < records.length && results.length < maxItems * 3; i += 1) {
      const rec = records[i];
      if (seen.has(rec.w)) continue;
      let hit = false;
      for (const ch of rec.w) {
        if (matchingChars.has(ch)) {
          hit = true;
          break;
        }
      }
      if (hit) {
        seen.add(rec.w);
        results.push({
          w: rec.w,
          tr: rec.tr || toTraditional(rec.w),
          py: rec.py,
          hv: rec.hv,
          vi: rec.vi,
          hsk: rec.hsk,
          rank: rec.rank,
          rad: canonicalRad,
          decomp: '',
          is_single_char: rec.w.length === 1,
        });
      }
    }
  };

  scanWords(state.curatedRecords);
  scanWords(state.searchRecords);

  return results
    .sort((a, b) => {
      if (a.is_single_char !== b.is_single_char) return a.is_single_char ? -1 : 1;
      if (Boolean(a.hsk) !== Boolean(b.hsk)) return a.hsk ? -1 : 1;
      return (a.rank || 999999) - (b.rank || 999999);
    })
    .slice(0, maxItems);
}

async function callGeminiJson(apiKey, preferredModel, promptText, temperature = 0.3) {
  const models = [preferredModel, ...MODEL_FALLBACK_CHAIN].filter(
    (m, i, arr) => m && arr.indexOf(m) === i
  );
  let lastErr = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: {
            temperature,
            responseMimeType: 'application/json',
          },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const err = new Error(data?.error?.message || `HTTP ${resp.status}`);
        err.status = resp.status;
        throw err;
      }
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim() || '';
      const parsed = extractJsonFromAiText(text);
      if (parsed && typeof parsed === 'object') {
        return { parsed, model };
      }
      throw new Error('Gemini không trả về JSON hợp lệ');
    } catch (err) {
      lastErr = err;
      if (err?.status && ![400, 404, 429, 500, 503].includes(err.status)) break;
    }
  }
  throw lastErr || new Error('Không thể kết nối Gemini API');
}

/**
 * Calls Gemini API (gemini-2.5-flash -> gemini-2.5-flash-lite fallback) to generate
 * full Hanzii-grade missing sections (pos_defs, mw, syn, diff, cultural_note) in strict JSON,
 * caches in localStorage (alibaba_dict_ai_cache_v1), and returns the enriched word object.
 */
export async function enrichWordWithGemini(wordObj, settings = {}) {
  const baseObj = typeof wordObj === 'string' ? { w: wordObj } : { ...(wordObj || {}) };
  const hanzi = String(baseObj.w || baseObj.hanzi || '').trim();
  if (!hanzi) {
    throw new Error('Thiếu từ tiếng Trung cần phân tích AI.');
  }

  if (!settings?.forceRefresh) {
    const cached = getCachedAiEnrichment(hanzi);
    if (cached) {
      return {
        ...baseObj,
        py: baseObj.py || cached.py || '',
        hv: baseObj.hv || cached.hv || '',
        vi: baseObj.vi || cached.vi || '',
        pos_defs: Array.isArray(cached.pos_defs) && cached.pos_defs.length ? cached.pos_defs : baseObj.pos_defs || [],
        mw: Array.isArray(cached.mw) && cached.mw.length ? cached.mw : baseObj.mw || [],
        syn: Array.isArray(cached.syn) && cached.syn.length ? cached.syn : baseObj.syn || [],
        ant: Array.isArray(cached.ant) && cached.ant.length ? cached.ant : baseObj.ant || [],
        diff: Array.isArray(cached.diff) && cached.diff.length ? cached.diff : baseObj.diff || [],
        cultural_note: cached.cultural_note || baseObj.cultural_note || '',
        ai_enriched: true,
        source: 'ai_cache',
      };
    }
  }

  const apiKey = String(settings?.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Chưa nhập Gemini API Key miễn phí trong mục Cài đặt (⚙️) để dùng tính năng ✨ AI phân tích chuyên sâu.');
  }

  const prompt = [
    'Bạn là chuyên gia từ điển Trung-Việt chuẩn Hanzii Dict & gia sư tiếng Trung cho người Việt.',
    `Hãy phân tích chuyên sâu từ tiếng Trung: "${hanzi}"${baseObj.py ? ` (${baseObj.py})` : ''}${baseObj.vi ? ` — nghĩa cơ bản: ${baseObj.vi}` : ''}.`,
    'Trả về DUY NHẤT 1 JSON hợp lệ theo đúng cấu trúc:',
    '{',
    '  "py": "pinyin chuẩn có dấu thanh",',
    '  "pys": ["các cách đọc nếu có đa âm"],',
    '  "hv": "ÂM HÁN VIỆT IN HOA",',
    '  "vi": "nghĩa tiếng Việt cốt lõi ngắn gọn",',
    '  "hsk": "HSK X hoặc chuỗi rỗng",',
    '  "pos_defs": [',
    '    {',
    '      "pos": "Danh từ / Động từ / Tính từ...",',
    '      "items": [',
    '        {',
    '          "vi": "Nghĩa tiếng Việt rõ ràng",',
    '          "cn_gloss": "Giải thích ngắn gọn bằng tiếng Trung đơn giản",',
    '          "examples": [',
    '            { "cn": "Câu ví dụ tự nhiên có chứa từ này", "py": "Pinyin câu ví dụ", "vi": "Dịch tiếng Việt tự nhiên" }',
    '          ]',
    '        }',
    '      ]',
    '    }',
    '  ],',
    '  "mw": [',
    '    { "mw": "个", "py": "gè", "phrase_cn": "一个...", "phrase_py": "yí gè ...", "pattern": "số + lượng từ + danh từ" }',
    '  ],',
    '  "syn": [',
    '    { "w": "từ đồng nghĩa / cận nghĩa", "py": "pinyin", "vi": "nghĩa ngắn" }',
    '  ],',
    '  "ant": [',
    '    { "w": "từ trái nghĩa (nếu có)", "py": "pinyin", "vi": "nghĩa ngắn" }',
    '  ],',
    '  "diff": [',
    '    { "pair": "Từ A ⇄ Từ B", "explain_vi": "Phân biệt ngắn gọn, dễ nhớ khi nào dùng A và khi nào dùng B" }',
    '  ],',
    '  "cultural_note": "1-2 câu ghi chú văn hóa / ngữ cảnh dùng thực tế tại Trung Quốc hoặc thương mại"',
    '}',
  ].join('\n');

  const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.25);

  const aiPayload = {
    py: String(parsed.py || baseObj.py || '').trim(),
    pys: Array.isArray(parsed.pys) ? parsed.pys.filter(Boolean).map(String) : [],
    hv: String(parsed.hv || baseObj.hv || '').trim().toUpperCase(),
    vi: String(parsed.vi || baseObj.vi || '').trim(),
    hsk: String(parsed.hsk || baseObj.hsk || '').trim(),
    pos_defs: Array.isArray(parsed.pos_defs) ? parsed.pos_defs : [],
    mw: Array.isArray(parsed.mw) ? parsed.mw : [],
    syn: Array.isArray(parsed.syn) ? parsed.syn : [],
    ant: Array.isArray(parsed.ant) ? parsed.ant : [],
    diff: Array.isArray(parsed.diff) ? parsed.diff : [],
    cultural_note: String(parsed.cultural_note || '').trim(),
    ai_model: model,
  };

  saveCachedAiEnrichment(hanzi, aiPayload);

  return {
    ...baseObj,
    w: hanzi,
    py: baseObj.py || aiPayload.py,
    pys: Array.from(new Set([...(baseObj.pys || []), ...(aiPayload.pys || []), aiPayload.py].filter(Boolean))),
    hv: baseObj.hv || aiPayload.hv,
    vi: baseObj.vi || aiPayload.vi,
    hsk: baseObj.hsk || aiPayload.hsk,
    pos_defs: aiPayload.pos_defs.length ? aiPayload.pos_defs : baseObj.pos_defs || [],
    mw: aiPayload.mw.length ? aiPayload.mw : baseObj.mw || [],
    syn: aiPayload.syn.length ? aiPayload.syn : baseObj.syn || [],
    ant: aiPayload.ant.length ? aiPayload.ant : baseObj.ant || [],
    diff: aiPayload.diff.length ? aiPayload.diff : baseObj.diff || [],
    cultural_note: aiPayload.cultural_note || baseObj.cultural_note || '',
    ai_enriched: true,
    ai_model: model,
    source: 'gemini_live',
  };
}
