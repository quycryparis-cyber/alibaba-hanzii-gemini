/**
 * Tier 1 + Tier 2 (0-API-Key) — HanCidian v6.0.0 Automatic Bidirectional Translator (ZH <-> VI)
 *
 * Translation Waterfall:
 *  - Tier 1 (Online, 0 API key):
 *      1) Optional Cloudflare Worker CORS-safe proxy (`/api/translate`) when `workerBaseUrl` is set
 *      2) Google Translate public endpoint (`translate.googleapis.com/translate_a/single?client=gtx`)
 *      3) MyMemory public endpoint (`api.mymemory.translated.net/get`)
 *  - Tier 2 (Offline 100%, 0-Token):
 *      Max Forward Matching (MFM) over 72,000-entry `dict_engine.js` (`getIndexEntrySync`, `searchBilingual`)
 *      + built-in core VI->ZH grammar/phrase table.
 *  - Automatic Post-Processing:
 *      Applies `naturalizeVietnameseText` (ZH->VI) or `naturalizeChineseText` (VI->ZH) when `applyNaturalStyle !== false`,
 *      returning `{ ok, direction, source, raw_translation, translation, pinyin, natural_audit, improvements, mode_label }`.
 */

import {
  getIndexEntrySync,
  getSingleCharPinyin,
  normalizeVi,
  searchBilingual,
} from './dict_engine.js';
import {
  auditChineseNaturalness,
  auditVietnameseNaturalness,
  cleanDictGlossNatural,
  naturalizeChineseText,
  naturalizeVietnameseText,
} from '../core/van_phong_tu_nhien.js';

const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g;
const LATIN_CHAR_RE = /[A-Za-zÀ-ỹđĐ]/g;
const VI_DIACRITIC_RE = /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/;

// Core high-frequency Vietnamese -> Chinese phrases for accurate offline VI->ZH composition
const OFFLINE_VI_ZH_PHRASES = Object.freeze({
  'xin chao': { w: '你好', py: 'nǐ hǎo' },
  'cam on': { w: '谢谢', py: 'xièxie' },
  'xin loi': { w: '对不起', py: 'duìbuqǐ' },
  'khong co gi': { w: '不客气', py: 'bú kèqi' },
  'tam biet': { w: '再见', py: 'zàijiàn' },
  'chao buoi sang': { w: '早上好', py: 'zǎoshang hǎo' },
  'chao buoi toi': { w: '晚上好', py: 'wǎnshang hǎo' },
  'chuc ngu ngon': { w: '晚安', py: 'wǎn ān' },
  'chung toi': { w: '我们', py: 'wǒmen' },
  'chung ta': { w: '我们', py: 'wǒmen' },
  'cac ban': { w: '你们', py: 'nǐmen' },
  'anh ay': { w: '他', py: 'tā' },
  'co ay': { w: '她', py: 'tā' },
  'bon ho': { w: '他们', py: 'tāmen' },
  'hom nay': { w: '今天', py: 'jīntiān' },
  'ngay mai': { w: '明天', py: 'míngtiān' },
  'hom qua': { w: '昨天', py: 'zuótiān' },
  'bay gio': { w: '现在', py: 'xiànzài' },
  'hien tai': { w: '现在', py: 'xiànzài' },
  'buoi sang': { w: '早上', py: 'zǎoshang' },
  'buoi trua': { w: '中午', py: 'zhōngwǔ' },
  'buoi chieu': { w: '下午', py: 'xiàwǔ' },
  'buoi toi': { w: '晚上', py: 'wǎnshang' },
  'cuoi tuan': { w: '周末', py: 'zhōumò' },
  'tuan sau': { w: '下周', py: 'xiàzhōu' },
  'tuan truoc': { w: '上周', py: 'shàngzhōu' },
  'nam nay': { w: '今年', py: 'jīnnián' },
  'nam sau': { w: '明年', py: 'míngnián' },
  'nam ngoai': { w: '去年', py: 'qùnián' },
  'tieng trung': { w: '中文', py: 'Zhōngwén' },
  'tieng hoa': { w: '汉语', py: 'Hànyǔ' },
  'tieng viet': { w: '越南语', py: 'Yuènányǔ' },
  'trung quoc': { w: '中国', py: 'Zhōngguó' },
  'viet nam': { w: '越南', py: 'Yuènán' },
  'ha noi': { w: '河内', py: 'Hénèi' },
  'bac kinh': { w: '北京', py: 'Běijīng' },
  'thuong hai': { w: '上海', py: 'Shànghǎi' },
  'nha cung cap': { w: '供应商', py: 'gōngyìngshāng' },
  'bao gia': { w: '报价', py: 'bàojià' },
  'hang mau': { w: '样品', py: 'yàngpǐn' },
  'dat hang': { w: '下单', py: 'xiàdān' },
  'giao hang': { w: '发货', py: 'fāhuò' },
  'thong quan': { w: '清关', py: 'qīngguān' },
  'hop dong': { w: '合同', py: 'hétong' },
  'thanh toan': { w: '付款', py: 'fùkuǎn' },
  'hoc tap': { w: '学习', py: 'xuéxí' },
  'lam viec': { w: '工作', py: 'gōngzuò' },
  'cong viec': { w: '工作', py: 'gōngzuò' },
  'cong ty': { w: '公司', py: 'gōngsī' },
  'gia dinh': { w: '家庭', py: 'jiātíng' },
  'ban be': { w: '朋友', py: 'péngyou' },
  'sieu thi': { w: '超市', py: 'chāoshì' },
  'nha hang': { w: '餐厅', py: 'cāntīng' },
  'thu vien': { w: '图书馆', py: 'túshūguǎn' },
  'benh vien': { w: '医院', py: 'yīyuàn' },
  'truong hoc': { w: '学校', py: 'xuéxiào' },
  'an com': { w: '吃饭', py: 'chīfàn' },
  'uong nuoc': { w: '喝水', py: 'hēshuǐ' },
  'uong tra': { w: '喝茶', py: 'hēchá' },
  'mua sam': { w: '购物', py: 'gòuwù' },
  'mua do': { w: '买东西', py: 'mǎi dōngxi' },
  'du lich': { w: '旅游', py: 'lǚyóu' },
  'thoi gian': { w: '时间', py: 'shíjiān' },
  'thoi tiet': { w: '天气', py: 'tiānqì' },
  'van de': { w: '问题', py: 'wèntí' },
  'suc khoe': { w: '健康', py: 'jiànkāng' },
  'rat thich': { w: '很喜欢', py: 'hěn xǐhuan' },
  'rat tot': { w: '很好', py: 'hěn hǎo' },
  'bao nhieu': { w: '多少', py: 'duōshao' },
  'o dau': { w: '在哪里', py: 'zài nǎlǐ' },
  'tai sao': { w: '为什么', py: 'wèishénme' },
  'nhu the nao': { w: '怎么样', py: 'zěnmeyàng' },
  'toi': { w: '我', py: 'wǒ' },
  'ban': { w: '你', py: 'nǐ' },
  'ho': { w: '他们', py: 'tāmen' },
  'la': { w: '是', py: 'shì' },
  'co': { w: '有', py: 'yǒu' },
  'khong': { w: '不', py: 'bù' },
  'rat': { w: '很', py: 'hěn' },
  'cua': { w: '的', py: 'de' },
  'va': { w: '和', py: 'hé' },
  'o': { w: '在', py: 'zài' },
  'tai': { w: '在', py: 'zài' },
  'di': { w: '去', py: 'qù' },
  'den': { w: '来', py: 'lái' },
  'muon': { w: '想', py: 'xiǎng' },
  'thich': { w: '喜欢', py: 'xǐhuan' },
  'can': { w: '需要', py: 'xūyào' },
  'da': { w: '已经', py: 'yǐjīng' },
  'dang': { w: '正在', py: 'zhèngzài' },
  'se': { w: '会', py: 'huì' },
  'hoc': { w: '学', py: 'xué' },
  'noi': { w: '说', py: 'shuō' },
  'nghe': { w: '听', py: 'tīng' },
  'doc': { w: '读', py: 'dú' },
  'viet': { w: '写', py: 'xiě' },
  'xem': { w: '看', py: 'kàn' },
  'mua': { w: '买', py: 'mǎi' },
  'ban hang': { w: '卖货', py: 'mài huò' },
  'an': { w: '吃', py: 'chī' },
  'uong': { w: '喝', py: 'hē' },
  'nha': { w: '家', py: 'jiā' },
  'nguoi': { w: '人', py: 'rén' },
  'tot': { w: '好', py: 'hǎo' },
  'dep': { w: '漂亮', py: 'piàoliang' },
  'nhieu': { w: '很多', py: 'hěn duō' },
  'it': { w: '少', py: 'shǎo' },
  'lon': { w: '大', py: 'dà' },
  'nho': { w: '小', py: 'xiǎo' },
  'moi': { w: '新', py: 'xīn' },
  'cu': { w: '旧', py: 'jiù' },
  'nhanh': { w: '快', py: 'kuài' },
  'cham': { w: '慢', py: 'màn' },
  'dat': { w: '贵', py: 'guì' },
  're': { w: '便宜', py: 'piányi' },
  'gi': { w: '什么', py: 'shénme' },
  'ai': { w: '谁', py: 'shéi' },
  'nay': { w: '这', py: 'zhè' },
  'kia': { w: '那', py: 'nà' },
  'vi': { w: '因为', py: 'yīnwèi' },
  'nen': { w: '所以', py: 'suǒyǐ' },
  'nhung': { w: '但是', py: 'dànshì' },
  'neu': { w: '如果', py: 'rúguǒ' },
});

/**
 * Automatically detect translation direction (`'zh-vi'` or `'vi-zh'`).
 */
export function detectLanguageDirection(text) {
  const s = String(text ?? '').trim();
  if (!s) return 'zh-vi';

  const hanziCount = (s.match(HANZI_CHAR_RE) || []).length;
  if (hanziCount === 0) return 'vi-zh';

  const latinCount = (s.match(LATIN_CHAR_RE) || []).length;
  if (latinCount === 0) return 'zh-vi';

  // If mostly Vietnamese prose containing just 1–2 quoted Hanzi characters -> vi-zh
  if (VI_DIACRITIC_RE.test(s) && latinCount > hanziCount * 3.5) {
    return 'vi-zh';
  }
  return hanziCount >= Math.max(1, latinCount * 0.25) ? 'zh-vi' : 'vi-zh';
}

function buildPinyinForChinese(zhText) {
  const raw = String(zhText ?? '').trim();
  if (!raw) return '';

  const out = [];
  let i = 0;
  const maxLen = 6;
  while (i < raw.length) {
    const ch = raw[i];
    if (!/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(ch)) {
      if (/[，。！？；：、,.!?;:]/.test(ch)) {
        out.push(ch);
      } else if (/[A-Za-z0-9]/.test(ch)) {
        let j = i + 1;
        while (j < raw.length && /[A-Za-z0-9._%+-]/.test(raw[j])) j += 1;
        out.push(raw.slice(i, j));
        i = j;
        continue;
      }
      i += 1;
      continue;
    }

    let matched = null;
    const lim = Math.min(maxLen, raw.length - i);
    for (let len = lim; len >= 1; len -= 1) {
      const sub = raw.slice(i, i + len);
      const entry = getIndexEntrySync(sub);
      if (entry && entry.py) {
        matched = { len, py: String(entry.py).trim() };
        break;
      }
    }
    if (matched) {
      out.push(matched.py);
      i += matched.len;
    } else {
      const singlePy = getSingleCharPinyin(ch);
      if (singlePy) out.push(singlePy);
      i += 1;
    }
  }

  return out
    .join(' ')
    .replace(/\s+([，。！？；：、,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function fetchWithTimeout(url, init, timeoutMs, fetchImpl) {
  const fnFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
  if (!fnFetch) throw new Error('FETCH_UNAVAILABLE');

  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), Math.max(1000, Number(timeoutMs) || 6500)) : null;
  try {
    const resp = await fnFetch(url, ac ? { ...init, signal: ac.signal } : init);
    return resp;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function tryWorkerTranslateProxy(workerBaseUrl, text, sl, tl, timeoutMs, fetchImpl) {
  const base = String(workerBaseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return null;
  const endpoint = /\/api\/translate(?:\?|$)/i.test(base) ? base : `${base}/api/translate`;

  const resp = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sl, tl }),
    },
    timeoutMs,
    fetchImpl,
  );
  if (!resp || !resp.ok) return null;
  const data = await resp.json();
  const translated = String(data?.translation || '').trim();
  if (!data?.ok || !translated) return null;
  return {
    source: 'worker_proxy',
    rawTranslation: translated,
    pinyin: String(data?.pinyin || '').trim(),
  };
}

function parseGoogleGtxResponse(data, direction) {
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  const parts = [];
  let romanTarget = '';
  let romanSource = '';
  for (const row of data[0]) {
    if (!Array.isArray(row)) continue;
    if (typeof row[0] === 'string' && row[0]) {
      parts.push(row[0]);
    }
    if (typeof row[2] === 'string' && row[2]) {
      romanTarget = row[2];
    }
    if (typeof row[3] === 'string' && row[3]) {
      romanSource = row[3];
    }
  }
  const translated = parts.join('').trim();
  if (!translated) return null;
  const pinyin = direction === 'vi-zh' ? romanTarget : romanSource;
  return {
    source: 'google_gtx',
    rawTranslation: translated,
    pinyin: String(pinyin || '').trim(),
  };
}

async function tryGoogleGtxTranslate(text, sl, tl, direction, timeoutMs, fetchImpl) {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&dt=rm&q=${encodeURIComponent(text)}`;
  const resp = await fetchWithTimeout(url, { method: 'GET' }, timeoutMs, fetchImpl);
  if (!resp || !resp.ok) return null;
  const data = await resp.json();
  return parseGoogleGtxResponse(data, direction);
}

async function tryMyMemoryTranslate(text, sl, tl, timeoutMs, fetchImpl) {
  const pair = `${sl}|${tl}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
  const resp = await fetchWithTimeout(url, { method: 'GET' }, timeoutMs, fetchImpl);
  if (!resp || !resp.ok) return null;
  const data = await resp.json();
  const translated = String(data?.responseData?.translatedText || '').trim();
  if (!translated || /MYMEMORY WARNING|INVALID LANGUAGE PAIR|PLEASE SELECT TWO DISTINCT/i.test(translated)) {
    return null;
  }
  return {
    source: 'mymemory',
    rawTranslation: translated,
    pinyin: '',
  };
}

function extractPrimaryViMeaning(rawVi) {
  const clean = cleanDictGlossNatural(rawVi);
  if (!clean) return '';
  const first = clean.split(/[;；,，/]+/).map((s) => s.trim()).filter(Boolean)[0] || clean;
  return first;
}

/**
 * Tier-2 Offline ZH -> VI translation via Max Forward Matching (MFM) on `dict_engine.js`.
 */
function offlineTranslateZhToVi(text) {
  const raw = String(text ?? '').trim();
  const outTokens = [];
  const pyTokens = [];
  const maxLen = 6;
  const punctMap = { '，': ',', '。': '.', '！': '!', '？': '?', '；': ';', '：': ':', '、': ',' };

  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '\n' || ch === '\r') {
      outTokens.push('\n');
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (punctMap[ch]) {
      outTokens.push(punctMap[ch]);
      pyTokens.push(ch);
      i += 1;
      continue;
    }
    if (!/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(ch)) {
      let j = i + 1;
      while (
        j < raw.length &&
        !/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\s，。！？；：、]/.test(raw[j])
      ) {
        j += 1;
      }
      const chunk = raw.slice(i, j);
      outTokens.push(chunk);
      pyTokens.push(chunk);
      i = j;
      continue;
    }

    let matched = null;
    const lim = Math.min(maxLen, raw.length - i);
    for (let len = lim; len >= 1; len -= 1) {
      const sub = raw.slice(i, i + len);
      const entry = getIndexEntrySync(sub);
      if (entry && (entry.vi || entry.py)) {
        matched = { len, entry };
        break;
      }
    }

    if (matched) {
      const vi = extractPrimaryViMeaning(matched.entry.vi) || matched.entry.w;
      outTokens.push(vi);
      if (matched.entry.py) pyTokens.push(matched.entry.py);
      i += matched.len;
    } else {
      outTokens.push(ch);
      const sp = getSingleCharPinyin(ch);
      if (sp) pyTokens.push(sp);
      i += 1;
    }
  }

  const rawTranslation = outTokens
    .join(' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const pinyin = pyTokens
    .join(' ')
    .replace(/\s+([，。！？；：、])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    source: 'offline_dict',
    rawTranslation,
    pinyin,
  };
}

function lookupOfflineViChunk(phraseNorm, rawPhrase) {
  if (Object.prototype.hasOwnProperty.call(OFFLINE_VI_ZH_PHRASES, phraseNorm)) {
    return OFFLINE_VI_ZH_PHRASES[phraseNorm];
  }
  const hits = searchBilingual(rawPhrase, 'vi', 5);
  if (!Array.isArray(hits) || hits.length === 0) return null;

  // Prefer exact normalized primary meaning match
  for (const h of hits) {
    const firstMeaning = extractPrimaryViMeaning(h.vi || '');
    if (normalizeVi(firstMeaning) === phraseNorm && h.w) {
      return { w: h.w, py: h.py || '' };
    }
  }
  // For multi-word phrase, accept top hit only if its cleaned gloss contains the whole phrase
  if (phraseNorm.includes(' ')) {
    for (const h of hits) {
      const normGloss = normalizeVi(cleanDictGlossNatural(h.vi || ''));
      if (normGloss && normGloss.includes(phraseNorm) && h.w) {
        return { w: h.w, py: h.py || '' };
      }
    }
    return null;
  }
  // Single word fallback to top dictionary match if closely aligned
  const top = hits[0];
  if (top && top.w) {
    const topNorm = normalizeVi(cleanDictGlossNatural(top.vi || ''));
    const words = topNorm.split(/\s+/).filter(Boolean);
    if (words.includes(phraseNorm)) {
      return { w: top.w, py: top.py || '' };
    }
  }
  return null;
}

/**
 * Tier-2 Offline VI -> ZH translation via phrase matching on built-in map + `searchBilingual`.
 */
function offlineTranslateViToZh(text) {
  const raw = String(text ?? '').trim();
  const punctMap = { ',': '，', '.': '。', '!': '！', '?': '？', ';': '；', ':': '：' };
  // Split preserving punctuation and newlines as separate tokens
  const tokens = raw.match(/\n|[,.!?;:]|[^\s,.!?;:\n]+/g) || [];
  const outZh = [];
  const outPy = [];

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === '\n') {
      outZh.push('\n');
      outPy.push('\n');
      i += 1;
      continue;
    }
    if (punctMap[tok]) {
      outZh.push(punctMap[tok]);
      outPy.push(punctMap[tok]);
      i += 1;
      continue;
    }
    if (/^\d+(?:[.,:/-]\d+)*%?$/.test(tok)) {
      outZh.push(tok);
      outPy.push(tok);
      i += 1;
      continue;
    }

    let matched = null;
    const maxWords = Math.min(4, tokens.length - i);
    for (let span = maxWords; span >= 1; span -= 1) {
      const slice = tokens.slice(i, i + span);
      if (slice.some((t) => t === '\n' || Boolean(punctMap[t]))) continue;
      const rawPhrase = slice.join(' ');
      const phraseNorm = normalizeVi(rawPhrase);
      if (!phraseNorm) continue;
      const hit = lookupOfflineViChunk(phraseNorm, rawPhrase);
      if (hit) {
        matched = { span, hit };
        break;
      }
    }

    if (matched) {
      outZh.push(matched.hit.w);
      if (matched.hit.py) outPy.push(matched.hit.py);
      i += matched.span;
    } else {
      outZh.push(tok);
      outPy.push(tok);
      i += 1;
    }
  }

  const rawTranslation = outZh
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const pinyin = outPy
    .join(' ')
    .replace(/\s+([，。！？；：])/g, '$1')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return {
    source: 'offline_dict',
    rawTranslation,
    pinyin,
  };
}

function buildModeLabel(source, applyNaturalStyle, style) {
  const sourceLabels = {
    worker_proxy: 'Dịch tự động Online (Proxy)',
    google_gtx: 'Dịch tự động Online (0-Key)',
    mymemory: 'Dịch tự động Online (MyMemory)',
    offline_dict: 'Dịch Offline Từ điển 72.000 từ',
  };
  const base = sourceLabels[source] || 'Dịch tự động';
  if (!applyNaturalStyle) return `${base} · Nguyên bản`;
  return style === 'formal' ? `${base} · Văn phong trang trọng` : `${base} · Văn phong tự nhiên`;
}

/**
 * Automatic 100% 0-API-Key Bidirectional Translation (`ZH <-> VI`) with VanPhongTuNhien smoothing.
 *
 * @param {string} text
 * @param {object} [opts] - `{ direction: 'auto'|'zh-vi'|'vi-zh', style: 'natural'|'formal', applyNaturalStyle: true, workerBaseUrl: '', timeoutMs: 6500, fetchImpl }`
 */
export async function autoTranslateText(text, opts = {}) {
  const cleanText = String(text ?? '').trim();
  if (!cleanText) {
    return {
      ok: false,
      error: 'Vui lòng nhập nội dung cần dịch.',
      direction: 'zh-vi',
      source: 'none',
      raw_translation: '',
      translation: '',
      pinyin: '',
      natural_audit: null,
      improvements: [],
      mode_label: '',
    };
  }

  const direction =
    opts.direction === 'zh-vi' || opts.direction === 'vi-zh'
      ? opts.direction
      : detectLanguageDirection(cleanText);
  const style = opts.style === 'formal' ? 'formal' : 'natural';
  const applyNaturalStyle = opts.applyNaturalStyle !== false;
  const workerBaseUrl = String(opts.workerBaseUrl || '').trim();
  const timeoutMs = Number(opts.timeoutMs) || 6500;
  const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : null;
  const forceOffline = Boolean(opts.forceOffline);

  const sl = direction === 'zh-vi' ? 'zh-CN' : 'vi';
  const tl = direction === 'zh-vi' ? 'vi' : 'zh-CN';

  let result = null;

  // Tier 1: Online 0-API-Key Waterfall (Worker Proxy -> Google GTX -> MyMemory)
  if (!forceOffline) {
    if (workerBaseUrl) {
      try {
        result = await tryWorkerTranslateProxy(workerBaseUrl, cleanText, sl, tl, timeoutMs, fetchImpl);
      } catch {
        result = null;
      }
    }
    if (!result) {
      try {
        result = await tryGoogleGtxTranslate(cleanText, sl, tl, direction, timeoutMs, fetchImpl);
      } catch {
        result = null;
      }
    }
    if (!result) {
      try {
        result = await tryMyMemoryTranslate(cleanText, sl, tl, timeoutMs, fetchImpl);
      } catch {
        result = null;
      }
    }
  }

  // Tier 2: 100% Offline 0-Token Fallback via dict_engine.js
  if (!result) {
    result = direction === 'zh-vi'
      ? offlineTranslateZhToVi(cleanText)
      : offlineTranslateViToZh(cleanText);
  }

  const rawTranslation = String(result.rawTranslation || '').trim();
  let finalTranslation = rawTranslation;
  let naturalAudit = null;
  let improvements = [];

  if (direction === 'zh-vi') {
    const beforeAudit = auditVietnameseNaturalness(rawTranslation);
    if (applyNaturalStyle) {
      finalTranslation = naturalizeVietnameseText(rawTranslation);
      naturalAudit = auditVietnameseNaturalness(finalTranslation);
      if (finalTranslation !== rawTranslation) {
        improvements = beforeAudit.issues.length > 0
          ? beforeAudit.issues.slice(0, 4).map((iss) => `Đã làm mượt: ${iss}`)
          : ['Đã tối ưu câu dịch máy sang văn phong tiếng Việt tự nhiên.'];
      }
    } else {
      naturalAudit = beforeAudit;
    }
  } else {
    if (applyNaturalStyle) {
      const zhRes = naturalizeChineseText(rawTranslation, style);
      finalTranslation = zhRes.naturalized;
      naturalAudit = zhRes.audit;
      improvements = zhRes.changes;
    } else {
      naturalAudit = auditChineseNaturalness(rawTranslation);
    }
  }

  // Ensure Pinyin always matches the final Chinese text (recompute if VI->ZH naturalization changed word order)
  const zhSide = direction === 'zh-vi' ? cleanText : finalTranslation;
  const zhRewritten = direction === 'vi-zh' && finalTranslation !== rawTranslation;
  const pinyin = zhRewritten
    ? (buildPinyinForChinese(zhSide) || String(result.pinyin || '').trim())
    : (String(result.pinyin || '').trim() || buildPinyinForChinese(zhSide));

  return {
    ok: true,
    direction,
    source: result.source,
    raw_translation: rawTranslation,
    translation: finalTranslation,
    pinyin,
    natural_audit: naturalAudit,
    improvements,
    mode_label: buildModeLabel(result.source, applyNaturalStyle, style),
  };
}
