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

// Built-in minimal fallback data so the app never looks empty if offline before first load
const BUILTIN_FALLBACK_RADICALS = [
  { r: '人', py: 'rén', hv: 'NHÂN', vi: 'người', strokes: 2 },
  { r: '口', py: 'kǒu', hv: 'KHẨU', vi: 'miệng', strokes: 3 },
  { r: '土', py: 'tǔ', hv: 'THỔ', vi: 'đất', strokes: 3 },
  { r: '女', py: 'nǚ', hv: 'NỮ', vi: 'phụ nữ', strokes: 3 },
  { r: '子', py: 'zǐ', hv: 'TỬ', vi: 'con cái', strokes: 3 },
  { r: '心', py: 'xīn', hv: 'TÂM', vi: 'tim, lòng', strokes: 4 },
  { r: '手', py: 'shǒu', hv: 'THỦ', vi: 'tay', strokes: 4 },
  { r: '日', py: 'rì', hv: 'NHẬT', vi: 'mặt trời, ngày', strokes: 4 },
  { r: '月', py: 'yuè', hv: 'NGUYỆT', vi: 'mặt trăng, tháng', strokes: 4 },
  { r: '木', py: 'mù', hv: 'MỘC', vi: 'cây gỗ', strokes: 4 },
  { r: '水', py: 'shuǐ', hv: 'THỦY', vi: 'nước', strokes: 4 },
  { r: '火', py: 'huǒ', hv: 'HỎA', vi: 'lửa', strokes: 4 },
  { r: '肉', py: 'ròu', hv: 'NHỤC', vi: 'thịt, cơ thể', strokes: 6 },
  { r: '糸', py: 'mì', hv: 'MỊCH', vi: 'sợi tơ', strokes: 6 },
  { r: '言', py: 'yán', hv: 'NGÔN', vi: 'lời nói', strokes: 7 },
  { r: '贝', py: 'bèi', hv: 'BỐI', vi: 'vỏ sò, tiền bạc', strokes: 4 },
  { r: '辶', py: 'chuò', hv: 'SƯỚC', vi: 'bước đi', strokes: 3 },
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

function rebuildRadicalMaps(radicalsPayload) {
  const list = Array.isArray(radicalsPayload?.radicals) && radicalsPayload.radicals.length > 0
    ? radicalsPayload.radicals
    : BUILTIN_FALLBACK_RADICALS.slice();

  state.radicalsList = list.slice().sort((a, b) => (Number(a.strokes) || 0) - (Number(b.strokes) || 0));
  state.radicalByChar = new Map();
  for (const rad of state.radicalsList) {
    if (rad && rad.r) state.radicalByChar.set(rad.r, rad);
  }

  state.charsMap = radicalsPayload?.chars && typeof radicalsPayload.chars === 'object'
    ? radicalsPayload.chars
    : {};

  state.radicalToChars = new Map();
  for (const [ch, info] of Object.entries(state.charsMap)) {
    const r = info?.rad;
    if (!r) continue;
    if (!state.radicalToChars.has(r)) state.radicalToChars.set(r, new Set());
    state.radicalToChars.get(r).add(ch);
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

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(pyPlainRaw),
    pySpaced: normalizePinyinSpaced(pyPlainRaw),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: normalizeVi(vi),
    hsk,
    rank,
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

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: normalizeVi(vi),
    hsk: '',
    rank,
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

  return {
    w,
    py,
    pyCompact: normalizePinyinCompact(py),
    pySpaced: normalizePinyinSpaced(py),
    hv,
    hvNorm: normalizeVi(hv),
    vi,
    viNorm: normalizeVi(vi),
    hsk,
    rank,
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
 * Lazily fetches & caches meta.json, search_index.json, curated_rich.json, radicals.json, s2t_map.json,
 * and schedules Idle-Eager background loading of search_index_ext.json (total 72,000 words).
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
  state.initPromise = (async () => {
    const [metaRes, indexRes, curatedRes, radRes, s2tRes] = await Promise.allSettled([
      safeFetchJson(`${cleanBase}/meta.json`),
      safeFetchJson(`${cleanBase}/search_index.json`),
      safeFetchJson(`${cleanBase}/curated_rich.json`),
      safeFetchJson(`${cleanBase}/radicals.json`),
      safeFetchJson(`${cleanBase}/s2t_map.json`),
    ]);

    const meta = metaRes.status === 'fulfilled' ? metaRes.value : null;
    const searchIndex = indexRes.status === 'fulfilled' ? indexRes.value : null;
    const curated = curatedRes.status === 'fulfilled' ? curatedRes.value : null;
    const radicals = radRes.status === 'fulfilled' ? radRes.value : null;
    const s2tMap = s2tRes.status === 'fulfilled' ? s2tRes.value : null;

    if (meta && typeof meta === 'object') state.meta = meta;
    if (radicals && typeof radicals === 'object') rebuildRadicalMaps(radicals);
    if (s2tMap && typeof s2tMap === 'object') applyS2TMap(s2tMap);
    if (Array.isArray(searchIndex) || (curated && typeof curated === 'object')) {
      indexSearchRecords(
        Array.isArray(searchIndex) ? searchIndex : [],
        curated && typeof curated === 'object' ? curated : state.curatedRich
      );
    }

    state.initialized = true;
    state.initPromise = null;

    const ok = Boolean(meta || searchIndex || curated || radicals || s2tMap);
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
  if (shards && typeof shards === 'object') {
    state.shardCache.clear();
    for (const [hex, obj] of Object.entries(shards)) {
      state.shardCache.set(`${state.baseUrl}::${hex}`, obj);
    }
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
    curated_entries: state.curatedRecords.length,
    radicals_count: state.radicalsList.length,
    notebook_entries: localVocabCount,
  };
}

function isViSegmentExact(viRaw, qNorm) {
  if (!viRaw) return false;
  const parts = viRaw.split(/[;,/()；，]/);
  for (let i = 0; i < parts.length; i += 1) {
    if (normalizeVi(parts[i]) === qNorm) return true;
  }
  return false;
}

function scoreRecord(rec, ctx) {
  const { qRaw, qSimp, qNorm, qCompact, hasHanzi, hasViDiacritics, mode } = ctx;
  let score = 0;
  let matchType = '';

  if (hasHanzi) {
    if (rec.w === qSimp || (qSimp !== qRaw && rec.w === qRaw)) {
      score = 12000;
      matchType = 'hanzi_exact';
    } else if (rec.w.startsWith(qSimp) || (qSimp !== qRaw && rec.w.startsWith(qRaw))) {
      score = 7200;
      matchType = 'hanzi_prefix';
    } else if (rec.w.indexOf(qSimp) !== -1 || (qSimp !== qRaw && rec.w.indexOf(qRaw) !== -1)) {
      score = 4200;
      matchType = 'hanzi_contains';
    } else {
      return null;
    }
  } else {
    const cnBias = mode === 'cn' ? 1800 : mode === 'vi' ? -900 : 0;
    const viBias = mode === 'vi' ? 2000 : mode === 'cn' ? -900 : hasViDiacritics ? 900 : 0;

    // 1. Pinyin check (when mode !== 'vi' OR fallback)
    if (qCompact && rec.pyCompact) {
      if (rec.pyCompact === qCompact || rec.pySpaced === qNorm) {
        const s = 8600 + cnBias;
        if (s > score) {
          score = s;
          matchType = 'pinyin_exact';
        }
      } else if (rec.pyCompact.startsWith(qCompact) || rec.pySpaced.startsWith(qNorm)) {
        const s = 5400 + cnBias;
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
        if (rec.hvNorm === qNorm) {
          const s = 8100 + Math.round(cnBias * 0.6);
          if (s > score) {
            score = s;
            matchType = 'han_viet_exact';
          }
        } else if (hvIdx === 0 || rec.hvNorm.charCodeAt(hvIdx - 1) === 32) {
          const s = 4800 + Math.round(cnBias * 0.5);
          if (s > score) {
            score = s;
            matchType = 'han_viet_prefix';
          }
        } else if (qNorm.length >= 2) {
          const s = 2600 + Math.round(cnBias * 0.3);
          if (s > score) {
            score = s;
            matchType = 'han_viet_contains';
          }
        }
      }
    }

    // 3. Vietnamese meaning check (fast substring pre-filter avoids segment splitting on 99% records)
    if (qNorm && rec.viNorm) {
      const viIdx = rec.viNorm.indexOf(qNorm);
      if (viIdx !== -1) {
        if (rec.viNorm === qNorm || isViSegmentExact(rec.vi, qNorm)) {
          const s = 9000 + viBias;
          if (s > score) {
            score = s;
            matchType = 'vi_exact';
          }
        } else if (viIdx === 0 || rec.viNorm.charCodeAt(viIdx - 1) === 32 || rec.viNorm.indexOf(' ' + qNorm) !== -1) {
          const s = 5800 + viBias;
          if (s > score) {
            score = s;
            matchType = 'vi_prefix';
          }
        } else {
          const s = 3300 + viBias;
          if (s > score) {
            score = s;
            matchType = 'vi_contains';
          }
        }
      }
    }

    if (score <= 0) return null;
  }

  // Quality & popularity tie-breakers
  if (rec.isCurated) score += 500;
  if (rec.inNotebook) score += 400;
  if (rec.hsk) score += 220;
  if (rec.rank && rec.rank < 999999) {
    score += Math.max(0, 420 - Math.log10(rec.rank + 1) * 70);
  }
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
    out.push({
      w: item.hanzi,
      py: String(item.pinyin || ''),
      pyCompact: normalizePinyinCompact(item.pinyin_plain || item.pinyin || ''),
      pySpaced: normalizePinyinSpaced(item.pinyin_plain || item.pinyin || ''),
      hv,
      hvNorm: normalizeVi(hv),
      vi,
      viNorm: normalizeVi(vi),
      hsk: '',
      rank: 1500,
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

  const ctx = { qRaw, qSimp, qNorm, qCompact, hasHanzi, hasViDiacritics, mode: normalizedMode };

  // Keep a small bounded top-K pool (deduplicated by Hanzi word)
  const poolCap = maxItems * 3;
  const topByWord = new Map();
  let minScoreInPool = -Infinity;

  const consider = (rec) => {
    const scored = scoreRecord(rec, ctx);
    if (!scored) return;
    if (topByWord.size >= poolCap && scored.score <= minScoreInPool && !topByWord.has(rec.w)) {
      return;
    }
    const existing = topByWord.get(rec.w);
    if (existing) {
      // Merge richer fields & keep highest score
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
      const sorted = Array.from(topByWord.values()).sort((a, b) => b._score - a._score);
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

  const ranked = Array.from(topByWord.values())
    .sort((a, b) => b._score - a._score || a.rank - b.rank)
    .slice(0, maxItems);

  // Trigger background load of extended 24k index if no strong match found yet
  const bestScore = ranked.length > 0 ? ranked[0]._score : 0;
  if (!state.extLoaded && !state.extPromise && state.initialized && (ranked.length === 0 || bestScore < 8000)) {
    ensureFullIndexLoaded(state.baseUrl).catch(() => {});
  }

  return ranked.map(({ _score, ...clean }) => ({
    ...clean,
    tr: toTraditional(clean.w),
  }));
}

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
      rad_hv: radObj?.hv || '',
      rad_vi: radObj?.vi || '',
      rad_py: radObj?.py || '',
      rad_strokes: radObj?.strokes || 0,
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

  // Fallback to rawKey if it exists verbatim while simplified form does not
  if (!shardEntry && !curatedEntry && rawKey !== simpKey) {
    const rawCurated = state.curatedRich[rawKey] || null;
    const rawShardHex = fnv1aShardHex(rawKey);
    const rawShard = rawShardHex === shardHex ? shard : await fetchShard(rawShardHex, cleanBase);
    const rawShardEntry = rawShard && typeof rawShard === 'object' ? rawShard[rawKey] || null : null;
    if (rawCurated || rawShardEntry) {
      key = rawKey;
      shardHex = rawShardHex;
      shard = rawShard;
      shardEntry = rawShardEntry;
      curatedEntry = rawCurated;
    }
  }

  const indexedEntry = state.exactRecordMap.get(key) || null;
  const aiCached = getCachedAiEnrichment(key);

  const notebookWords = loadLocalVocab();
  const notebookEntry =
    notebookWords.find((w) => w.hanzi_key === key || w.hanzi === key || w.hanzi === rawKey) || null;

  const charBreakdown = buildCharBreakdown(key);
  const syntheticHv = charBreakdown.map((c) => c.hv).filter(Boolean).join(' ');
  const syntheticRad = charBreakdown.find((c) => c.rad)?.rad || '';
  const syntheticPy = charBreakdown.map((c) => c.py).filter(Boolean).join(' ');

  const foundInAnySource = Boolean(shardEntry || curatedEntry || notebookEntry || aiCached || indexedEntry);

  // Merge base -> index -> notebook -> curated -> AI cache (curated wins over shard; AI fills missing sections)
  const rawTr = curatedEntry?.tr || shardEntry?.tr || notebookEntry?.traditional || '';
  const merged = {
    w: key,
    tr: toTraditional(key, rawTr),
    py: curatedEntry?.py || shardEntry?.py || indexedEntry?.py || notebookEntry?.pinyin || aiCached?.py || syntheticPy || '',
    pys: [],
    hv: curatedEntry?.hv || shardEntry?.hv || indexedEntry?.hv || notebookEntry?.sino_vi || aiCached?.hv || syntheticHv || '',
    rad: curatedEntry?.rad || shardEntry?.rad || syntheticRad || '',
    hsk: curatedEntry?.hsk || shardEntry?.hsk || indexedEntry?.hsk || aiCached?.hsk || '',
    tocfl: curatedEntry?.tocfl || shardEntry?.tocfl || aiCached?.tocfl || '',
    rank: curatedEntry?.rank || shardEntry?.rank || indexedEntry?.rank || 0,
    vi: curatedEntry?.vi || shardEntry?.vi || indexedEntry?.vi || notebookEntry?.meaning_vi || aiCached?.vi || '',
    pos_defs: [],
    mw: [],
    syn: [],
    cmp: [],
    diff: [],
    cultural_note: curatedEntry?.cultural_note || aiCached?.cultural_note || '',
    char_breakdown: charBreakdown,
    in_notebook: Boolean(notebookEntry && notebookEntry.status !== 'archived'),
    ai_enriched: Boolean(aiCached),
    synthetic: !foundInAnySource,
    shard: shardHex,
  };

  // Polyphones list
  const pySet = new Set();
  if (merged.py) pySet.add(merged.py);
  for (const list of [curatedEntry?.pys, shardEntry?.pys, aiCached?.pys]) {
    if (Array.isArray(list)) list.filter(Boolean).forEach((p) => pySet.add(String(p)));
  }
  merged.pys = Array.from(pySet);

  // POS definitions
  if (Array.isArray(curatedEntry?.pos_defs) && curatedEntry.pos_defs.length > 0) {
    merged.pos_defs = curatedEntry.pos_defs;
  } else if (Array.isArray(aiCached?.pos_defs) && aiCached.pos_defs.length > 0) {
    merged.pos_defs = aiCached.pos_defs;
  } else if (Array.isArray(shardEntry?.pos_defs) && shardEntry.pos_defs.length > 0) {
    merged.pos_defs = shardEntry.pos_defs;
  } else if (notebookEntry && (notebookEntry.meaning_vi || notebookEntry.example_cn)) {
    merged.pos_defs = [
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
      merged.pos_defs = [{ pos: 'Phân tích từng chữ Hán', items: charItems }];
      if (!merged.vi) {
        merged.vi = charBreakdown.map((c) => c.vi || c.hv || c.ch).filter(Boolean).join(' · ');
      }
    }
  }

  // Measure words, synonyms, compounds, confusable distinctions
  merged.mw =
    (Array.isArray(curatedEntry?.mw) && curatedEntry.mw.length > 0 && curatedEntry.mw) ||
    (Array.isArray(aiCached?.mw) && aiCached.mw.length > 0 && aiCached.mw) ||
    (Array.isArray(shardEntry?.mw) ? shardEntry.mw : []);

  merged.syn =
    (Array.isArray(curatedEntry?.syn) && curatedEntry.syn.length > 0 && curatedEntry.syn) ||
    (Array.isArray(aiCached?.syn) && aiCached.syn.length > 0 && aiCached.syn) ||
    (Array.isArray(shardEntry?.syn) ? shardEntry.syn : []);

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

  merged.lookup_count = incrementLookupCount(key);
  merged.user_notes = getUserNotes(key);

  return merged;
}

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
 */
export function searchByRadical(radicalChar, limit = 60) {
  const target = String(radicalChar || '').trim();
  if (!target) return [];
  const maxItems = Math.max(1, Math.min(200, Number(limit) || 60));

  const matchingChars = new Set(state.radicalToChars.get(target) || []);
  matchingChars.add(target);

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
      py: curRec?.py || idxRec?.py || '',
      hv: curRec?.hv || cInfo?.hv || idxRec?.hv || '',
      vi: curRec?.vi || idxRec?.vi || cInfo?.vi || '',
      hsk: curRec?.hsk || idxRec?.hsk || '',
      rank: curRec?.rank || idxRec?.rank || 50000,
      rad: target,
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
          py: rec.py,
          hv: rec.hv,
          vi: rec.vi,
          hsk: rec.hsk,
          rank: rec.rank,
          rad: target,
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
    '    { "w": "từ cận nghĩa", "py": "pinyin", "vi": "nghĩa ngắn" }',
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
    diff: aiPayload.diff.length ? aiPayload.diff : baseObj.diff || [],
    cultural_note: aiPayload.cultural_note || baseObj.cultural_note || '',
    ai_enriched: true,
    ai_model: model,
    source: 'gemini_live',
  };
}
