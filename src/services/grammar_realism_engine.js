/**
 * Tier 1 — Bespoke & Linguistically-Grounded Grammar Realism Engine (HanCidian v8.0.0)
 * Pure ES Module (Browser + Node 20+, 0 external deps, 0 circular imports).
 *
 * Delivers authentic, zero-boilerplate Vietnamese-learner grammar analysis for ALL 78,000+ words:
 *   1. Curated 272 bespoke grammar entries (`grammar_curated.json`)
 *   2. Idiom structural & sentiment-polarity grammar (ABAC/AABB/AABC/ABCC/V-O parallel + 褒义/贬义/中性)
 *   3. Colloquial 2027 register & formal-equivalent comparison guide
 *   4. Deep linguistic analyzer for all 72,000+ words (multi-POS transition, polyphone sense-to-reading
 *      map, separable V+O verb detection, length-aware reduplication, aspect-aware negation, semantic
 *      noun classifiers, and Vietnamese-learner common mistake pairs).
 */

import { toSimplified, toTraditional, getSingleCharPinyin } from './dict_engine.js';
import { cleanDictGlossNatural } from '../core/van_phong_tu_nhien.js';

let _curatedGrammarMap = null;

export function hydrateGrammarCurated(payload) {
  if (!payload || typeof payload !== 'object') {
    _curatedGrammarMap = null;
    return false;
  }
  const entries = payload.entries && typeof payload.entries === 'object' ? payload.entries : payload;
  _curatedGrammarMap = entries;
  return Object.keys(_curatedGrammarMap).length > 0;
}

export function isGrammarCuratedLoaded() {
  return Boolean(_curatedGrammarMap && Object.keys(_curatedGrammarMap).length > 0);
}

const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const TONE3_CHARS_RE = /[ǎěǐǒǔǚ]/;

const RADICAL_FALLBACK_GLOSS = Object.freeze({
  '肉': { hv: 'NHỤC', vi: 'thịt, cơ thể' },
  '月': { hv: 'NGUYỆT', vi: 'trăng / bộ nhục (cơ thể)' },
  '糸': { hv: 'MỊCH', vi: 'sợi tơ, dệt may' },
  '纟': { hv: 'MỊCH', vi: 'sợi tơ, dệt may' },
  '衣': { hv: 'Y', vi: 'áo quần, trang phục' },
  '衤': { hv: 'Y', vi: 'áo quần, trang phục' },
  '人': { hv: 'NHÂN', vi: 'con người' },
  '亻': { hv: 'NHÂN', vi: 'con người' },
  '口': { hv: 'KHẨU', vi: 'miệng, lời nói' },
  '心': { hv: 'TÂM', vi: 'trái tim, cảm xúc' },
  '忄': { hv: 'TÂM', vi: 'tâm lý, cảm xúc' },
  '手': { hv: 'THỦ', vi: 'bàn tay, thao tác' },
  '扌': { hv: 'THỦ', vi: 'động tác tay, thao tác' },
  '日': { hv: 'NHẬT', vi: 'mặt trời, thời gian' },
  '木': { hv: 'MỘC', vi: 'cây cối, đồ gỗ' },
  '水': { hv: 'THỦY', vi: 'nước, dòng chảy' },
  '氵': { hv: 'THỦY', vi: 'nước, chất lỏng' },
  '火': { hv: 'HỎA', vi: 'lửa, nhiệt, nấu nướng' },
  '灬': { hv: 'HỎA', vi: 'lửa, nhiệt độ' },
  '土': { hv: 'THỔ', vi: 'đất đai, địa hình' },
  '言': { hv: 'NGÔN', vi: 'ngôn ngữ, lời nói' },
  '讠': { hv: 'NGÔN', vi: 'ngôn ngữ, lời nói' },
  '贝': { hv: 'BỐI', vi: 'tiền bạc, thương mại' },
  '金': { hv: 'KIM', vi: 'kim loại, tài chính' },
  '钅': { hv: 'KIM', vi: 'kim loại, dụng cụ' },
  '子': { hv: 'TỬ', vi: 'trẻ nhỏ, học hỏi' },
  '文': { hv: 'VĂN', vi: 'văn chương, văn hóa' },
  '辶': { hv: 'SƯỚC', vi: 'bước đi, di chuyển' },
  '山': { hv: 'SƠN', vi: 'núi non, phong cảnh' },
  '食': { hv: 'THỰC', vi: 'ẩm thực, đồ ăn' },
  '饣': { hv: 'THỰC', vi: 'ẩm thực, ăn uống' },
  '目': { hv: 'MỤC', vi: 'đôi mắt, quan sát' },
  '疒': { hv: 'NẠCH', vi: 'bệnh tật, y tế' },
  '工': { hv: 'CÔNG', vi: 'công việc, kỹ nghệ' },
  '方': { hv: 'PHƯƠNG', vi: 'phương hướng, cách thức' },
  '玉': { hv: 'NGỌC', vi: 'ngọc quý, châu báu' },
  '王': { hv: 'NGỌC', vi: 'ngọc quý, đồ mỹ nghệ' },
  '羽': { hv: 'VŨ', vi: 'lông vũ, luyện tập' },
  '雨': { hv: 'VŨ', vi: 'mưa gió, thời tiết' },
  '艹': { hv: 'THẢO', vi: 'cỏ cây, thực vật' },
  '草': { hv: 'THẢO', vi: 'cỏ cây, thực vật' },
  '竹': { hv: 'TRÚC', vi: 'tre nứa, văn phòng phẩm' },
  '车': { hv: 'XA', vi: 'xe cộ, phương tiện' },
  '马': { hv: 'MÃ', vi: 'loài ngựa, tốc độ' },
  '门': { hv: 'MÔN', vi: 'cửa nẻo, lối vào' },
  '石': { hv: 'THẠCH', vi: 'đá tảng, khoáng vật' },
  '女': { hv: 'NỮ', vi: 'phụ nữ, gia tộc' },
  '足': { hv: 'TÚC', vi: 'bàn chân, vận động' },
  '刀': { hv: 'ĐAO', vi: 'dao kéo, cắt gọt' },
  '刂': { hv: 'ĐAO', vi: 'dao kéo, cắt gọt' },
  '力': { hv: 'LỰC', vi: 'sức mạnh, nỗ lực' },
  '广': { hv: 'NGHIỄM', vi: 'mái che, công trình' },
  '禾': { hv: 'HÒA', vi: 'lúa má, nông nghiệp' },
  '米': { hv: 'MỄ', vi: 'hạt gạo, lương thực' },
  '犬': { hv: 'KHUYỂN', vi: 'loài thú, động vật' },
  '犭': { hv: 'KHUYỂN', vi: 'động vật, tính cách' },
  '鱼': { hv: 'NGƯ', vi: 'thủy sản, loài cá' },
  '鸟': { hv: 'ĐIỂU', vi: 'loài chim, gia cầm' },
  '虫': { hv: 'TRÙNG', vi: 'côn trùng, sinh vật nhỏ' },
  '页': { hv: 'HIỆT', vi: 'phần đầu, trang giấy' },
  '示': { hv: 'THỊ', vi: 'lễ nghi, chúc phúc' },
  '礻': { hv: 'THỊ', vi: 'lễ nghi, tín ngưỡng' },
});

const SEPARABLE_VERBS = new Set([
  '见面', '帮忙', '结婚', '离婚', '洗澡', '睡觉', '散步', '聊天', '请假', '生气', '道歉', '加油',
  '上班', '下班', '上课', '下课', '起床', '吃饭', '喝酒', '唱歌', '跳舞', '游泳', '跑步', '考试',
  '毕业', '加班', '出差', '打折', '打车', '打工', '打针', '打牌', '打字', '打包', '点菜', '买单',
  '排队', '吹牛', '吃醋', '撒娇', '放假', '放学', '放心', '操心', '担心', '伤心', '发烧', '感冒',
  '发火', '生病', '住院', '出院', '理发', '化妆', '刷牙', '洗脸', '照相', '拍照', '握手', '鞠躬',
  '鼓掌', '举手', '点头', '摇头', '抬头', '低头', '分手', '恋爱', '约会', '相亲', '吵架', '打架',
  '开会', '开车', '说话', '讲话', '写字', '读书', '看病', '看书', '留学', '移民', '赚钱', '花钱',
  '借钱', '还钱', '存钱', '取钱', '寄信', '回信', '请客', '做客', '过年', '过节', '出事', '出国',
  '出门', '回家', '回国', '打卡', '摸鱼', '唠嗑', '碰壁', '装蒜', '上锁', '上菜', '上网', '上市',
  '下单', '下棋', '下蛋', '开门', '开灯', '开店', '开业', '走路', '过桥', '过目', '过户', '看门',
  '打水', '打饭', '打伞', '打铁', '打井', '打鼓', '打人', '带路', '让座', '把门', '把关', '把脉',
  '对表', '放手', '放羊', '出书', '出汗', '出钱', '出力', '起风', '起雾', '拍马屁', '放鸽子', '掉链子',
  '走后门', '凑热闹', '开玩笑', '打招呼', '打电话', '发微信', '过生日',
]);

const VO_VERB_HEADS = new Set(Array.from('打吃喝看说讲听写读做开关洗理拍照发寄买卖借还存赚花请帮见结离生出回上下起放过跳唱游跑排点签加休约吵握摇举鼓吹撒碰装摸唠'));
const VO_NOUN_TAILS = new Set(Array.from('面忙婚澡觉步天假气歉油班课床饭酒歌舞泳试业差折车工针牌字包菜单队醋娇心烧火病院发妆牙脸相手法躬掌头架会话书学钱信客年节事国门家水茶球伞约账票路窗灯衣帽表鱼嗑壁蒜卡'));

const NON_REDUPLICABLE_VERB_RE = /là|có|thuộc|trở thành|khiến|bị|được|biết|hiểu|nhận ra|tin|muốn|cần|phải|nên|dám|có thể|kết thúc|hoàn thành|thành công|thất bại|chết|sinh ra|tốt nghiệp|tồn tại|bao gồm|gồm có|liên quan|bắt đầu|từ chối/i;

function cleanMeaningVi(rawVi) {
  const raw = String(rawVi || '')
    .replace(/^(?:nghĩa đen|nghĩa bóng|nghĩa là|ngh\.)\s*[:：]\s*/gi, '')
    .replace(/\b(?:CL|LT|lượng từ)\s*:[^;]*/gi, '')
    .replace(/\[[^\]]+\]/g, '')
    .trim();
  if (!raw) return '';
  return (cleanDictGlossNatural(raw) || raw).replace(/\s{2,}/g, ' ').trim();
}

function stripUnbalancedParens(str) {
  let out = String(str || '').trim();
  const openIdx = out.lastIndexOf('(');
  if (openIdx !== -1 && out.indexOf(')', openIdx) === -1) {
    out = out.slice(0, openIdx).replace(/[,;:\-–—\s]+$/, '').trim();
  }
  const openCn = out.lastIndexOf('（');
  if (openCn !== -1 && out.indexOf('）', openCn) === -1) {
    out = out.slice(0, openCn).replace(/[,;:\-–—\s]+$/, '').trim();
  }
  return out;
}

function shortVi(rawVi, maxLen = 48) {
  const c = cleanMeaningVi(rawVi);
  if (!c) return '';
  let head = c.split(/[;；]/)[0].trim();
  if (head.length > maxLen) {
    const firstComma = head.split(',')[0].trim();
    if (firstComma.length >= 6) head = firstComma;
  }
  if (head.length > maxLen) {
    const cut = head.slice(0, maxLen - 1);
    const lastSpace = cut.lastIndexOf(' ');
    head = `${(lastSpace >= 12 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, '')}…`;
  }
  return stripUnbalancedParens(head);
}

function extractPosList(wordObj, posDefs) {
  const seen = new Set();
  const list = [];
  const addPos = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(clean);
  };
  if (Array.isArray(posDefs)) {
    for (let i = 0; i < posDefs.length; i += 1) {
      addPos(posDefs[i]?.pos);
      const items = Array.isArray(posDefs[i]?.items) ? posDefs[i].items : [];
      for (let j = 0; j < items.length; j += 1) {
        addPos(items[j]?.pos);
      }
    }
  }
  if (list.length === 0 && wordObj?.pos) addPos(wordObj.pos);
  return list.length > 0 ? list : ['Từ vựng thông dụng'];
}

function matchPosKey(text) {
  const s = String(text || '').toLowerCase();
  if (!s) return '';
  if (/thành ngữ|tục ngữ|quán dụng|ngạn ngữ/.test(s)) return 'idiom';
  if (/động từ|动词/.test(s)) return 'verb';
  if (/tính từ|形容词/.test(s)) return 'adj';
  if (/danh từ|名词/.test(s)) return 'noun';
  if (/lượng từ|量词/.test(s)) return 'mw';
  if (/phó từ|副词/.test(s)) return 'adv';
  if (/giới từ|介词/.test(s)) return 'prep';
  if (/liên từ|连词/.test(s)) return 'conj';
  if (/trợ từ|助词/.test(s)) return 'part';
  if (/bổ ngữ/.test(s)) return 'comp';
  if (/phương vị/.test(s)) return 'loc';
  if (/đại từ|代词/.test(s)) return 'pron';
  if (/thán từ|叹词/.test(s)) return 'interj';
  return '';
}

function primaryPosKeyFromList(posList, w, wordObj) {
  const joined = posList.join(' | ').toLowerCase();
  if (wordObj?.is_idiom || (wordObj?.literal_vi && wordObj?.tone) || /thành ngữ|tục ngữ|quán dụng|ngạn ngữ/.test(joined)) {
    return 'idiom';
  }
  // Always honor the PRIMARY (first) POS before inspecting secondary POS tags!
  const firstKey = matchPosKey(posList[0]);
  if (firstKey) return firstKey;
  const fallbackKey = matchPosKey(joined);
  if (fallbackKey) return fallbackKey;
  const chars = Array.from(w || '');
  if (chars.length === 4 && !/[\s,，]/.test(w)) return 'idiom';
  const viLow = String(wordObj?.vi || '').toLowerCase();
  if (/^(?:rất |khá )?(?:đẹp|tốt|xấu|nhanh|chậm|lớn|nhỏ|cao|thấp|rộng|hẹp|sạch|bẩn|mới|cũ|khó|dễ|rẻ|đắt|nóng|lạnh|ngon|vui|buồn|mệt|bận|khỏe|mạnh|yếu|an toàn|thuận tiện|quan trọng|nghiêm túc|cẩn thận|xinh|dễ thương|hài hước|kỳ lạ|thông minh)/.test(viLow)) {
    return 'adj';
  }
  if (/^(?:làm|đi|đến|về|ra|vào|lên|xuống|ăn|uống|nói|nghe|xem|nhìn|viết|đọc|mua|bán|gửi|nhận|mở|đóng|cầm|đặt|đánh|gọi|chơi|học|dạy|giúp|tìm|chọn|sửa|đổi|giữ|bỏ|mang|đem|dùng|tạo|xây|nấu|giặt|rửa|hỏi|trả lời|chạy|nhảy|ngồi|đứng|nằm|ngủ)/.test(viLow)) {
    return 'verb';
  }
  if (viLow && !/^(?:từ vựng|hư từ|trợ từ)/.test(viLow)) return 'noun';
  return 'general';
}

function detectSeparableVerb(w, posList, wordObj) {
  if (typeof wordObj?.is_separable === 'boolean') return wordObj.is_separable;
  const simp = toSimplified(w);
  if (SEPARABLE_VERBS.has(simp)) return true;
  const joined = posList.join(' | ').toLowerCase();
  if (!/động từ|verb/.test(joined)) return false;
  const chars = Array.from(simp);
  if (chars.length !== 2) return false;
  return VO_VERB_HEADS.has(chars[0]) && VO_NOUN_TAILS.has(chars[1]);
}

function inferNounSubtype(wordObj, coreVi) {
  const s = `${coreVi || ''} ${wordObj?.vi || ''}`.toLowerCase();
  if (/người|nhân viên|giáo viên|bác sĩ|học sinh|sinh viên|khách|bạn|đồng nghiệp|sếp|lãnh đạo|bố|mẹ|anh|chị|ông|bà|tác giả|chuyên gia|tài xế|thợ|cư dân/.test(s)) {
    return { subtype: 'person', mw: '位 / 名 / 个', mwOne: '位', label: 'Danh từ chỉ người', verbs: '认识 / 请 / 感谢 / 联系' };
  }
  if (/thư viện|bệnh viện|trường|đại học|công ty|nhà máy|cửa hàng|nhà hàng|quán|sân bay|khách sạn|văn phòng|phòng|ngân hàng|siêu thị|công viên|thành phố|quốc gia|vùng|khu vực|địa điểm|cầu|núi/.test(s)) {
    return { subtype: 'place', mw: '家 / 座 / 个', mwOne: '家', label: 'Danh từ chỉ địa điểm / cơ sở', verbs: '去 / 到 / 在…附近 / 参观' };
  }
  if (/món ăn|đồ ăn|ẩm thực|cơm|phở|mì|bánh|cà phê|trà|sữa|nước|rượu|bia|lẩu|thịt|cá|tôm|trứng|rau|trái cây|hoa quả|gia vị/.test(s)) {
    return { subtype: 'food', mw: '道 / 份 / 碗 / 杯', mwOne: '份', label: 'Danh từ ẩm thực / đồ uống', verbs: '吃 / 喝 / 点 / 品尝 / 买' };
  }
  if (/cơ thể|sức khỏe|bụng|dạ dày|mắt|tai|mũi|miệng|răng|tay|chân|tim|tóc|da|xương|cổ họng|bệnh/.test(s)) {
    return { subtype: 'body', mw: '个 / 只 / 双 / 根', mwOne: '个', label: 'Danh từ bộ phận cơ thể / sức khỏe', verbs: '保护 / 检查 / 照顾 / 活动' };
  }
  if (/xe|tàu|máy bay|thuyền|phương tiện|ô tô|xe máy|xe đạp/.test(s)) {
    return { subtype: 'vehicle', mw: '辆 / 架 / 艘', mwOne: '辆', label: 'Danh từ phương tiện giao thông', verbs: '开 / 坐 / 搭 / 停' };
  }
  if (/quần áo|áo|váy|quần|giày|mũ|túi|khăn|kính|đồng hồ/.test(s)) {
    return { subtype: 'clothing', mw: '件 / 条 / 双 / 顶', mwOne: '件', label: 'Danh từ trang phục / phụ kiện', verbs: '穿 / 戴 / 试 / 买 / 洗' };
  }
  if (/hợp đồng|báo giá|hóa đơn|hồ sơ|tài liệu|báo cáo|sách|tờ báo|tạp chí|thư|bản đồ|hộ chiếu|vé/.test(s)) {
    return { subtype: 'document', mw: '份 / 本 / 张 / 封', mwOne: '份', label: 'Danh từ văn bản / chứng từ', verbs: '看 / 写 / 核对 / 提交 / 签' };
  }
  if (/thời gian|ngày|tháng|năm|tuần|mùa|lễ|tết|kỷ nguyên|giai đoạn|buổi|giờ/.test(s)) {
    return { subtype: 'time', mw: '段 / 个', mwOne: '段', label: 'Danh từ chỉ thời gian', verbs: '在…之前 / 趁… / 安排' };
  }
  if (/máy|điện thoại|thiết bị|hàng mẫu|sản phẩm|bàn|ghế|cốc|ô|chìa khóa|dây|đèn|bút|giấy|hộp|tủ|cửa/.test(s)) {
    return { subtype: 'object', mw: '台 / 件 / 把 / 个', mwOne: '个', label: 'Danh từ đồ vật / sản phẩm', verbs: '买 / 用 / 拿 / 检查 / 放' };
  }
  return { subtype: 'abstract', mw: '种 / 项 / 个', mwOne: '种', label: 'Danh từ khái niệm / trừu tượng', verbs: '了解 / 讨论 / 重视 / 提升' };
}

function buildPolyphoneNote(wordObj, posDefs, w, primaryPy) {
  const readingToSenses = new Map();
  const addReading = (pyRaw, posRaw, viRaw) => {
    const py = String(pyRaw || '').trim();
    if (!py) return;
    if (!readingToSenses.has(py)) readingToSenses.set(py, []);
    const arr = readingToSenses.get(py);
    const shortGloss = shortVi(viRaw, 34);
    if (shortGloss && arr.length < 3) {
      const label = posRaw ? `${posRaw}: ${shortGloss}` : shortGloss;
      if (!arr.includes(label)) arr.push(label);
    }
  };

  if (Array.isArray(posDefs)) {
    for (let gi = 0; gi < posDefs.length; gi += 1) {
      const gPos = String(posDefs[gi]?.pos || '').trim();
      const items = Array.isArray(posDefs[gi]?.items) ? posDefs[gi].items : [];
      for (let ii = 0; ii < items.length; ii += 1) {
        const it = items[ii];
        if (it?.py) addReading(it.py, it.pos || gPos, it.vi);
      }
    }
  }
  const pysArr = Array.isArray(wordObj?.pys) ? wordObj.pys : (primaryPy ? [primaryPy] : []);
  for (let i = 0; i < pysArr.length; i += 1) {
    const p = String(pysArr[i] || '').trim();
    if (p && !readingToSenses.has(p)) readingToSenses.set(p, []);
  }

  const uniquePys = Array.from(readingToSenses.keys());
  if (uniquePys.length > 1) {
    const parts = uniquePys.map((p) => {
      const senses = readingToSenses.get(p);
      return senses && senses.length > 0 ? `• ${p} (${senses.join('; ')})` : `• ${p}`;
    });
    const diffSummary = (Array.isArray(wordObj?.diff) ? wordObj.diff : []).find((d) => d?.summary_vi || d?.explain_vi);
    const extra = diffSummary ? ` ${diffSummary.summary_vi || diffSummary.explain_vi}` : '';
    return `Từ đa âm (多音字 — ${uniquePys.length} cách đọc): ${parts.join(' | ')}. Xác định đúng từ loại và cụm từ đi kèm để đọc chuẩn thanh điệu.${extra}`;
  }

  // Single reading: add real phonetic / tone-sandhi tip when applicable!
  const pyShow = uniquePys[0] || primaryPy || '';
  if (w.includes('一') && w.length > 1) {
    return `Đọc chuẩn “${pyShow}”. Lưu ý biến điệu chữ 一 (yī): trước thanh 4 đọc thành thanh 2 (yí), trước thanh 1/2/3 đọc thành thanh 4 (yì).`;
  }
  if (w.includes('不') && w.length > 1) {
    return `Đọc chuẩn “${pyShow}”. Lưu ý biến điệu chữ 不 (bù): khi đứng trước âm tiết thanh 4 sẽ biến đọc thành thanh 2 (bú).`;
  }
  const syllables = pyShow.split(/\s+/).filter(Boolean);
  if (syllables.length >= 2 && TONE3_CHARS_RE.test(syllables[0]) && TONE3_CHARS_RE.test(syllables[1])) {
    return `Đọc chuẩn “${pyShow}”. Chú ý biến điệu hai thanh 3 đi liền: âm tiết đầu đọc lướt lên gần thanh 2 khi nói tự nhiên.`;
  }
  if (syllables.length >= 2 && !/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(syllables[syllables.length - 1])) {
    return `Đọc chuẩn “${pyShow}” — âm tiết cuối mang thanh nhẹ (轻声), đọc ngắn và thả lỏng để nghe chuẩn giọng Bắc Kinh/phổ thông.`;
  }
  return `Từ đơn âm đọc chuẩn là “${pyShow || w}” — giữ đúng đường nét thanh điệu để tránh nhầm với từ đồng âm khác thanh.`;
}

function buildRadicalMnemonic(wordObj, w, coreVi) {
  const breakdown = Array.isArray(wordObj?.char_breakdown) && wordObj.char_breakdown.length > 0
    ? wordObj.char_breakdown
    : Array.from(w || '').filter((ch) => HANZI_CHAR_RE.test(ch)).map((ch, idx) => ({
      ch,
      rad: idx === 0 ? String(wordObj?.rad || '').trim() : '',
      hv: String(wordObj?.hv || '').trim().split(/\s+/)[idx] || '',
      decomp: '',
    }));

  const parts = [];
  for (let i = 0; i < Math.min(breakdown.length, 4); i += 1) {
    const c = breakdown[i];
    if (!c || !c.ch) continue;
    const rad = String(c.rad || '').trim();
    const fb = RADICAL_FALLBACK_GLOSS[rad] || null;
    const rHv = c.rad_hv || fb?.hv || '';
    const rVi = c.rad_vi || fb?.vi || '';
    const radDesc = rad
      ? `bộ ${rad}${rHv ? ` (${rHv}${rVi ? ` — ${rVi}` : ''})` : (rVi ? ` (${rVi})` : '')}`
      : 'chữ cấu tạo trực tiếp';
    parts.push(`${c.ch}${c.hv ? ` [${c.hv}]` : ''}: ${radDesc}${c.decomp ? `, kết cấu ${c.decomp}` : ''}`);
  }
  if (parts.length > 0) {
    return `Chiết tự & bộ thủ — ${parts.join('； ')}.`;
  }
  return `Gắn âm Hán Việt “${wordObj?.hv || w}” với nghĩa cốt lõi “${shortVi(coreVi)}” để ghi nhớ mặt chữ nhanh hơn.`;
}

function buildCollocationTips(wordObj, posDefs, w) {
  const tips = [];

  // 1. Pull real curated phrases from polysemy_deep / posDefs
  const phraseSamples = [];
  if (Array.isArray(posDefs)) {
    for (let gi = 0; gi < posDefs.length && phraseSamples.length < 6; gi += 1) {
      const items = Array.isArray(posDefs[gi]?.items) ? posDefs[gi].items : [];
      for (let ii = 0; ii < items.length && phraseSamples.length < 6; ii += 1) {
        const phrases = Array.isArray(items[ii]?.phrases) ? items[ii].phrases : [];
        if (phrases[0] && phrases[0][0]) {
          phraseSamples.push(`${phrases[0][0]} (${shortVi(phrases[0][1] || '', 26)})`);
        }
      }
    }
  }
  if (phraseSamples.length > 0) {
    tips.push(`Cụm kết hợp thực chiến theo từng lớp nghĩa: ${phraseSamples.join(' · ')}.`);
  }

  // 2. Compounds from wordObj.cmp
  if (Array.isArray(wordObj?.cmp) && wordObj.cmp.length > 0) {
    const topCmp = wordObj.cmp.slice(0, 4)
      .filter((c) => c && c.w)
      .map((c) => `${c.w}${c.vi ? ` (${shortVi(c.vi, 24)})` : ''}`)
      .join(' · ');
    if (topCmp) tips.push(`Từ ghép mở rộng nên học kèm: ${topCmp}.`);
  }

  // 3. Synonyms
  if (Array.isArray(wordObj?.syn) && wordObj.syn.length > 0) {
    const topSyn = wordObj.syn.slice(0, 3)
      .filter((s) => s && s.w)
      .map((s) => `${s.w}${s.py ? ` (${s.py})` : ''}`)
      .join(', ');
    if (topSyn) tips.push(`Từ cận nghĩa thay thế linh hoạt theo ngữ cảnh: ${topSyn}.`);
  }

  // 4. Diff / usage tip / origin
  if (Array.isArray(wordObj?.diff) && wordObj.diff.length > 0) {
    const d0 = wordObj.diff[0];
    const dTxt = d0?.summary_vi || d0?.explain_vi || '';
    if (dTxt) tips.push(`Điểm cần phân biệt: ${dTxt}`);
  }
  if (wordObj?.origin_hint) {
    tips.push(`Điển cố / xuất xứ: ${wordObj.origin_hint}`);
  }
  if (wordObj?.cultural_note) {
    tips.push(`Ngữ cảnh văn hóa: ${wordObj.cultural_note}`);
  }
  if (tips.length === 0) {
    tips.push(`Luyện ghép “${w}” vào cả câu khẳng định lẫn phủ định trong ngữ cảnh đời sống để biến từ thụ động thành phản xạ nói.`);
  }
  return tips;
}

function buildMultiSenseTransitionNote(posDefs, w) {
  if (!Array.isArray(posDefs) || posDefs.length === 0) return '';
  const distinctPos = new Set();
  const sensePreviews = [];
  let totalSenses = 0;

  for (let gi = 0; gi < posDefs.length; gi += 1) {
    const gPos = String(posDefs[gi]?.pos || '').trim();
    const items = Array.isArray(posDefs[gi]?.items) ? posDefs[gi].items : [];
    for (let ii = 0; ii < items.length; ii += 1) {
      totalSenses += 1;
      const p = String(items[ii]?.pos || gPos || '').trim();
      if (p) distinctPos.add(p);
      if (sensePreviews.length < 4) {
        const g = shortVi(items[ii]?.vi || '', 30);
        if (g) sensePreviews.push(`${p || 'Nghĩa'} (${g})`);
      }
    }
  }

  if (distinctPos.size >= 2) {
    return `Từ đa từ loại (${distinctPos.size} từ loại, ${totalSenses} lớp nghĩa): vị trí trong câu quyết định nghĩa của “${w}” — ${sensePreviews.join(' → ')}. Cần nhìn thành phần đứng trước/sau để xác định đúng chức năng ngữ pháp.`;
  }
  if (totalSenses >= 3) {
    return `Từ đa nghĩa (${totalSenses} nghĩa phân hóa theo ngữ cảnh): “${w}” thay đổi sắc thái rõ rệt tùy tân ngữ và cụm từ đi kèm — tiêu biểu gồm ${sensePreviews.join('; ')}.`;
  }
  return '';
}

function detectIdiomStructure(w) {
  const clean = String(w || '').replace(/[，,、\s]/g, '');
  const chars = Array.from(clean);
  if (chars.length > 4) {
    return {
      key: 'proverb_long',
      label: 'Tục ngữ / Thành ngữ đa vế (2 vế đối xứng hoặc nhân quả)',
      roles: 'Thường đứng độc lập làm một phân câu, lời kết luận hoặc chêm vào giữa câu để đúc kết bài học',
      pattern1Formula: 'Chủ đề / Tình huống + ， + ' + w,
      pattern2Formula: '真是 / 正如常言所说：“' + w + '”',
    };
  }
  if (chars.length === 4) {
    const [a, b, c, d] = chars;
    if (a === c && b !== d) {
      return {
        key: 'ABAC',
        label: 'Thành ngữ cấu trúc điệp đầu ABAC (ví dụ: 一五一十, 不慌不忙)',
        roles: 'Cực hay làm trạng ngữ (+ 地 + Động từ) hoặc làm vị ngữ miêu tả cách thức/trạng thái',
        pattern1Formula: `S + ${w} + 地 + Động từ (làm trạng ngữ)`,
        pattern2Formula: `S + (做事/表现) + ${w} (làm vị ngữ)`,
      };
    }
    if (a === b && c === d) {
      return {
        key: 'AABB',
        label: 'Thành ngữ điệp âm AABB (nhấn mạnh mức độ/trạng thái liên tục)',
        roles: 'Làm định ngữ (+ 的 + N), trạng ngữ (+ 地 + V) hoặc vị ngữ miêu tả sinh động',
        pattern1Formula: `${w} + 地 + Động từ`,
        pattern2Formula: `${w} + 的 + Danh từ`,
      };
    }
    if (a === b && c !== d) {
      return {
        key: 'AABC',
        label: 'Thành ngữ cấu trúc AABC (nhấn mạnh trạng thái lặp ở hai chữ đầu)',
        roles: 'Chủ yếu làm vị ngữ, trạng ngữ (+ 地) hoặc bổ ngữ trình độ (+ 得)',
        pattern1Formula: `S + ${w} + 地 + Động từ`,
        pattern2Formula: `S + V + 得 + ${w}`,
      };
    }
    if (c === d && a !== b) {
      return {
        key: 'ABCC',
        label: 'Thành ngữ cấu trúc ABCC (hậu tố tượng hình/tượng thanh hai chữ cuối)',
        roles: 'Thiên mạnh về miêu tả hình thái/cảm xúc; làm vị ngữ, định ngữ (+ 的) hoặc trạng ngữ (+ 地)',
        pattern1Formula: `S + ${w} + 地 + Động từ`,
        pattern2Formula: `S + 显得 / 看起来 + ${w}`,
      };
    }
  }
  return {
    key: 'parallel_4',
    label: 'Thành ngữ tứ tự cổ điển (2 vế đối ngẫu hoặc nhân quả 2+2)',
    roles: 'Dùng linh hoạt làm vị ngữ, định ngữ (+ 的), trạng ngữ (+ 地) hoặc bổ ngữ kết quả (+ 得)',
    pattern1Formula: `S + (真是 / 简直是) + ${w} (làm vị ngữ đánh giá)`,
    pattern2Formula: `这种 + ${w} + 的 + 做法/行为 (làm định ngữ)`,
  };
}

function detectIdiomTone(wordObj, coreVi) {
  const explicit = String(wordObj?.tone || '').toLowerCase();
  if (explicit === 'praise' || explicit === 'criticism' || explicit === 'neutral') return explicit;
  const s = `${wordObj?.vi || ''} ${coreVi || ''}`.toLowerCase();
  if (/thừa thãi|hỏng việc|hỗn loạn|tồi tệ|lười biếng|cẩu thả|tham lam|giả dối|ích kỷ|sai lầm|cá mè một lứa|tan tác/.test(s)) {
    return 'criticism';
  }
  if (/tỉ mỉ|kiên trì|thành công|xuất sắc|thuận buồm|đoàn kết|chân thành|tài giỏi|hòa thuận|lợi ích|sạch sẽ|hoàn hảo/.test(s)) {
    return 'praise';
  }
  return 'neutral';
}

function pickExample(allExamples, idx, fallbackCn, fallbackPy, fallbackVi) {
  const ex = Array.isArray(allExamples) && allExamples[idx] ? allExamples[idx] : null;
  if (ex && ex.cn) {
    return {
      example_cn: ex.cn,
      example_py: ex.py || fallbackPy || '',
      example_vi: ex.vi || fallbackVi || '',
    };
  }
  return {
    example_cn: fallbackCn,
    example_py: fallbackPy,
    example_vi: fallbackVi,
  };
}

/**
 * Builds a complete, realistic, zero-boilerplate Vietnamese-learner grammar guide.
 */
export function buildRealisticGrammarGuide(wordObj, posDefs, allExamples, opts = {}) {
  const src = wordObj && typeof wordObj === 'object' ? wordObj : { w: String(wordObj || '').trim() };
  const w = String(src.w || src.hanzi || '').trim();
  const simpW = toSimplified(w);
  const primaryPy = String(src.py || (Array.isArray(src.pys) ? src.pys[0] : '') || '').trim();
  const effectivePosDefs = Array.isArray(posDefs) && posDefs.length > 0
    ? posDefs
    : (Array.isArray(src.pos_defs) ? src.pos_defs : []);
  const examplesArr = Array.isArray(allExamples) ? allExamples : [];
  const coreVi = cleanMeaningVi(src.vi || effectivePosDefs?.[0]?.items?.[0]?.vi || '') || w;
  const sVi = shortVi(coreVi) || coreVi;
  const posList = extractPosList(src, effectivePosDefs);

  const polyphoneNote = buildPolyphoneNote(src, effectivePosDefs, w, primaryPy);
  const radicalMnemonic = buildRadicalMnemonic(src, w, coreVi);
  const collocationTips = buildCollocationTips(src, effectivePosDefs, w);
  const multiSenseNote = buildMultiSenseTransitionNote(effectivePosDefs, w);

  // =========================================================================
  // 1. PRIORITY 1: CURATED BESPOKE GRAMMAR (`grammar_curated.json`, 272 entries)
  // =========================================================================
  const curated = _curatedGrammarMap ? (_curatedGrammarMap[w] || _curatedGrammarMap[simpW] || null) : null;
  if (curated) {
    const usageNotes = Array.isArray(curated.usage_notes) ? curated.usage_notes.slice() : [];
    if (multiSenseNote && !usageNotes.some((n) => n.includes('đa từ loại') || n.includes('đa nghĩa'))) {
      usageNotes.push(multiSenseNote);
    }
    return {
      pos_list: Array.isArray(curated.pos_list) && curated.pos_list.length > 0 ? curated.pos_list.slice() : posList,
      core_meaning_vi: coreVi,
      register: curated.register || 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: Boolean(curated.is_separable),
      reduplication: curated.reduplication || 'Không lặp lại',
      negation_rule: curated.negation_rule || `Phủ định đặt phó từ 不/没 ngay trước “${w}”.`,
      patterns: Array.isArray(curated.patterns) ? curated.patterns.map((p) => ({ ...p })) : [],
      usage_notes: usageNotes,
      common_mistakes: Array.isArray(curated.common_mistakes) ? curated.common_mistakes.map((m) => ({ ...m })) : [],
      vn_pitfall_vi: curated.vn_pitfall_vi || '',
      compare_note_vi: curated.compare_note_vi || '',
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: true,
      grammar_profile_key: `curated:${simpW}`,
    };
  }

  const primaryPosKey = primaryPosKeyFromList(posList, w, src);
  const ex0 = pickExample(examplesArr, 0, `我们在日常沟通中常常用到“${w}”。`, primaryPy, `Chúng ta hay dùng “${sVi}” trong giao tiếp hằng ngày.`);
  const ex1 = pickExample(examplesArr, 1, ex0.example_cn, ex0.example_py, ex0.example_vi);
  const ex2 = pickExample(examplesArr, 2, ex1.example_cn, ex1.example_py, ex1.example_vi);

  // =========================================================================
  // 2. PRIORITY 2: IDIOMS (`idioms_dict.json` / Thành ngữ / Tục ngữ)
  // =========================================================================
  if (primaryPosKey === 'idiom') {
    const struct = detectIdiomStructure(w);
    const tone = detectIdiomTone(src, coreVi);
    const toneMeta = tone === 'praise'
      ? {
        label: '褒义 (Khen ngợi / Tích cực)',
        warn: `Mang sắc thái khen ngợi (褒义): dùng để tán dương hành động, phẩm chất hoặc kết quả tốt; tránh dùng cho tình huống xấu (trừ khi cố ý châm biếm).`,
        mistakeWrong: `他做事马虎出错，真是${w}。`,
        mistakeRight: `他把每个细节都做到位，真是${w}！`,
        mistakeWhy: `“${w}” là thành ngữ nghĩa khen (褒义), đặt vào câu chê trách làm lỗi sai sắc thái tình cảm (褒贬误用).`,
      }
      : tone === 'criticism'
        ? {
          label: '贬义 (Phê bình / Cảnh tỉnh)',
          warn: `Mang sắc thái phê phán/cảnh báo (贬义): dùng để khuyên tránh hoặc chỉ trích hành vi không nên; TUYỆT ĐỐI không dùng để khen đối tác hay người thân.`,
          mistakeWrong: `感谢你帮忙补充细节，真是${w}！`,
          mistakeRight: `这版方案本来很完整，再硬加无关内容反而成了${w}。`,
          mistakeWhy: `“${w}” là thành ngữ nghĩa chê (贬义), dùng để cảm ơn hay khen ngợi sẽ gây hiểu lầm cực kỳ nghiêm trọng!`,
        }
        : {
          label: '中性 (Trung tính / Khách quan)',
          warn: `Mang sắc thái trung tính (中性): có thể dùng linh hoạt để miêu tả sự việc khách quan hoặc rút ra quy luật trong cả văn nói lẫn văn viết.`,
          mistakeWrong: `这件事很${w}了。(tách rời hoặc ghép phó từ mức độ gượng ép)`,
          mistakeRight: ex0.example_cn,
          mistakeWhy: `Thành ngữ là khối ngữ nghĩa hoàn chỉnh, thường không gắn trơ trọi với 很 hoặc nhét trợ từ 了 vào giữa 4 chữ.`,
        };

    const litVi = cleanMeaningVi(src.literal_vi || '');
    const figVi = cleanMeaningVi(src.fig_vi || '');
    const hasLitFigDiff = litVi && figVi && litVi.toLowerCase() !== figVi.toLowerCase();

    const usageNotes = [
      `Phân loại cấu trúc: ${struct.label}. Vai trò cú pháp: ${struct.roles}.`,
      `Sắc thái biểu cảm: ${toneMeta.label}. ${toneMeta.warn}`,
      `Tính cố định: Thành ngữ là một khối nguyên vẹn — KHÔNG tự ý đổi thứ tự chữ, không chèn 了/着/的 vào bên trong khối thành ngữ.`,
    ];
    if (src.origin_hint) {
      usageNotes.push(`Điển cố nguồn gốc: ${src.origin_hint}`);
    }

    const commonMistakes = [
      { wrong: toneMeta.mistakeWrong, right: toneMeta.mistakeRight, why_vi: toneMeta.mistakeWhy },
      {
        wrong: `为了避免重复意思，不要在“${w}”前后再堆砌完全同义的解释词。`,
        right: ex1.example_cn,
        why_vi: `Lỗi lặp nghĩa thành ngữ (语义重复): bản thân “${w}” đã gói trọn ý “${sVi}”, lặp lại nghĩa đó ngay sát bên sẽ làm câu thừa thãi.`,
      },
    ];

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Văn viết chuẩn mực & Khẩu ngữ giàu hình ảnh (Thành ngữ)',
      is_separable: false,
      reduplication: 'Không lặp lại (khối thành ngữ cố định nguyên vẹn)',
      negation_rule: `Phủ định toàn khối bằng 不必 / 不要 / 并非 / 绝不 + ${w} (ví dụ: 不要${w} — đừng làm kiểu ${sVi}); không chèn 不 vào giữa 4 chữ nếu không thuộc cấu trúc gốc.`,
      patterns: [
        {
          formula: struct.pattern1Formula,
          ...ex0,
          note_vi: `Dùng trọn khối “${w}” đúng vị trí ngữ pháp và sắc thái ${toneMeta.label}.`,
        },
        {
          formula: struct.pattern2Formula,
          ...ex1,
          note_vi: `Mở rộng cấu trúc câu đánh giá hoặc trạng ngữ miêu tả sắc nét.`,
        },
        {
          formula: `用“${w}”来形容 / 概括 + Sự việc`,
          ...ex2,
          note_vi: `Cách trích dẫn thành ngữ tự nhiên nhất khi bình luận hoặc viết bài luận.`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: commonMistakes,
      vn_pitfall_vi: hasLitFigDiff
        ? `Cẩn thận bẫy dịch sát nghĩa đen! Nghĩa đen là “${litVi}”, nhưng người Trung Quốc dùng theo nghĩa bóng “${figVi}”. Luôn nắm nghĩa bóng mới đặt câu chuẩn.`
        : `Người Việt hay dịch ghép từng chữ Hán-Việt (${src.hv || w}) theo cảm tính hoặc ghép thêm “很” trực tiếp trước mọi thành ngữ; cần nhớ đúng sắc thái ${toneMeta.label} và vai trò cú pháp của thành ngữ.`,
      compare_note_vi: `Khác với từ ghép 2 chữ thông thường, thành ngữ “${w}” mang hàm lượng hình ảnh và văn phong cô đọng hơn; khi viết email trang trọng hoặc diễn thuyết sẽ tăng sức thuyết phục rõ rệt.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `idiom:${struct.key}:${tone}`,
    };
  }

  // =========================================================================
  // 3. PRIORITY 3: COLLOQUIAL 2027 (`colloquial_2027.json` / Slang / Workplace 2027)
  // =========================================================================
  const isColloquial = Boolean(
    src.is_colloquial ||
    src.year_tag ||
    /khẩu ngữ|mạng xã hội|gen z|slang/i.test(String(src.register || '')) ||
    ['genz_2027', 'cong_nghe_ai_2027', 'cong_so', 'doi_song', 'mua_sam_am_thuc', 'giao_tiep_cua_mieng'].includes(String(src.cat || '').toLowerCase()),
  );

  if (isColloquial) {
    const formalEquiv = String(src.formal_equiv || '').trim();
    const isSep = detectSeparableVerb(w, posList, src);
    const wChars = Array.from(w);
    const isAdjLike = primaryPosKey === 'adj' || posList.some((p) => /tính từ/i.test(p));
    const isVerbLike = primaryPosKey === 'verb' || posList.some((p) => /động từ/i.test(p));

    const registerLabel = src.register
      ? `${src.register}${src.year_tag ? ` (${src.year_tag})` : ''}`
      : `Khẩu ngữ / Mạng xã hội / Công sở 2027`;

    const usageNotes = [];
    if (src.usage_tip_vi) {
      usageNotes.push(`Mẹo dùng chuẩn bản xứ: ${src.usage_tip_vi}`);
    }
    usageNotes.push(
      formalEquiv
        ? `Ngữ vực giao tiếp: Dùng cực kỳ tự nhiên trên WeChat, Xiaohongshu, hội thoại bạn bè và đồng nghiệp thân; khi viết báo cáo chính thức, hợp đồng hoặc nói chuyện với cấp trên/người lớn tuổi nên chuyển sang “${formalEquiv}”.`
        : `Ngữ vực giao tiếp: Mang đậm hơi thở khẩu ngữ hiện đại Trung Quốc; rất hợp trò chuyện thân mật, mạng xã hội, nhưng cần cân nhắc tránh lạm dụng trong văn bản hành chính trang trọng.`,
    );
    if (isSep) {
      usageNotes.push(`Cấu trúc ly hợp khẩu ngữ: “${w}” có thể tách ra chèn thành phần phụ vào giữa (${wChars[0]} + 了/个/点儿 + ${wChars.slice(1).join('')}) để tăng độ tự nhiên khi nói.`);
    }
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    const patterns = isAdjLike
      ? [
        {
          formula: `Chủ ngữ + 太 / 真 / 挺 + ${w} + (的/了)!`,
          ...ex0,
          note_vi: `Mẫu cảm thán khẩu ngữ cực phổ biến để bày tỏ mức độ “${sVi}”.`,
        },
        {
          formula: `有点儿不 + ${w} / 别太 + ${w} + 了`,
          ...ex1,
          note_vi: `Dạng phủ định mềm hoặc khuyên nhủ rất tự nhiên trong lời nói đời thường.`,
        },
      ]
      : isVerbLike
        ? [
          {
            formula: `别(再) + ${w} + 了 / 别老 + ${w}`,
            ...ex0,
            note_vi: `Câu khuyên ngăn hoặc trêu đùa thân mật thường nghe nhất ngoài đời.`,
          },
          {
            formula: isSep
              ? `${wChars[0]} + 了个 / 一下 + ${wChars.slice(1).join('')}`
              : `Chủ ngữ + 天天 / 老是 / 正在 + ${w}`,
            ...ex1,
            note_vi: isSep
              ? `Tách cụm động-tân chèn trợ từ ở giữa cho đúng khẩu ngữ bản xứ.`
              : `Đi kèm phó từ tần suất 天天/老是/正在 tạo sắc thái hội thoại sinh động.`,
          },
        ]
        : [
          {
            formula: `Chủ ngữ + 提到 / 聊起 / 成了 + ${w}`,
            ...ex0,
            note_vi: `Dùng “${w}” làm từ khóa chủ đề trong hội thoại hiện đại và mạng xã hội.`,
          },
          {
            formula: `这波 / 这种 + ${w} + 真是…`,
            ...ex1,
            note_vi: `Kết hợp với định ngữ khẩu ngữ 这波/这种 chuẩn chất Gen Z Trung Quốc.`,
          },
        ];

    const formalFallback = formalEquiv ? formalEquiv.split('/')[0].trim() : '更正式的书面表达';
    const commonMistakes = [
      {
        wrong: `正式合同/公文：本公司绝不接受${w}的行为。`,
        right: formalEquiv
          ? `正式合同/公文：本公司绝不接受${formalFallback}的行为。`
          : `私下聊天：咱们团队最不喜欢这种${w}的做法。`,
        why_vi: `Lỗi lệch ngữ vực (语体不当): “${w}” là khẩu ngữ/từ lóng hiện đại; đưa thẳng vào hợp đồng hoặc văn bản hành chính sẽ thiếu trang trọng${formalEquiv ? ` (hãy thay bằng ${formalEquiv})` : ''}.`,
      },
    ];
    if (isSep) {
      commonMistakes.push({
        wrong: `他又${w}我了。`,
        right: `他又对我${w}了。 / 他又${wChars[0]}了我的${wChars.slice(1).join('')}。`,
        why_vi: `Cụm ly hợp “${w}” đã chứa sẵn tân ngữ nội tại, không gắn thẳng đại từ người phía sau.`,
      });
    } else if (isAdjLike) {
      commonMistakes.push({
        wrong: `这个方案${w}。(nói trơ không phó từ mức độ, không có 了/的)`,
        right: `这个方案挺${w}的！/ 这个方案太${w}了！`,
        why_vi: `Tính từ khẩu ngữ làm vị ngữ thường đi kèm 挺…的, 真…, 太…了 để câu có ngữ khí tự nhiên, tránh cụt lủn.`,
      });
    }

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: registerLabel,
      is_separable: isSep,
      reduplication: isSep
        ? `Lặp kiểu ly hợp AAB (${wChars[0]}${wChars[0]}${wChars.slice(1).join('')}) hoặc giữ nguyên kèm 一下`
        : isAdjLike && wChars.length === 2
          ? `Một số tính từ khẩu ngữ có thể lặp AABB hoặc nhấn mạnh bằng 超/巨/超级 + ${w}`
          : `Thường không lặp lại; nhấn mạnh bằng phó từ khẩu ngữ 太/超/特别/真的 + ${w}`,
      negation_rule: isAdjLike
        ? `Phủ định dùng 不${w} (hoặc nói giảm lịch sự: 不太${w} / 有点儿不${w}).`
        : `Phủ định ý chí/khuyên ngăn dùng 别${w} / 不${w}; phủ định việc đã xảy ra dùng 没${w}.`,
      patterns,
      usage_notes: usageNotes,
      common_mistakes: commonMistakes,
      vn_pitfall_vi: src.usage_tip_vi
        ? `Lưu ý khi dùng: ${src.usage_tip_vi}`
        : `Người học hay dịch nghĩa từng chữ Hán-Việt (${src.hv || w}) thay vì hiểu nghĩa bóng khẩu ngữ hiện đại “${sVi}”, hoặc dùng nhầm trong bối cảnh giao tiếp trang trọng.`,
      compare_note_vi: formalEquiv
        ? `So sánh ngữ vực: “${w}” (khẩu ngữ sinh động, đời thường 2027) ↔ “${formalEquiv}” (văn viết chuẩn mực, dùng trong báo cáo, email công việc và phỏng vấn).`
        : `Từ khẩu ngữ giàu sắc thái thời đại (${src.year_tag || '2027'}), giúp giao tiếp với người Trung Quốc trẻ tự nhiên và gần gũi hơn hẳn cách nói sách giáo khoa.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `colloquial_2027:${String(src.cat || 'general')}:${primaryPosKey}`,
    };
  }

  // =========================================================================
  // 4. PRIORITY 4: DEEP LINGUISTIC ANALYZER FOR ALL 72,000+ GENERAL WORDS
  // =========================================================================
  const wChars = Array.from(w);
  const wLen = wChars.length;
  const isSep = detectSeparableVerb(w, posList, src);
  const firstMw = Array.isArray(src.mw) && src.mw[0] && (src.mw[0].w || src.mw[0].mw)
    ? { w: String(src.mw[0].w || src.mw[0].mw).trim(), py: String(src.mw[0].py || getSingleCharPinyin(src.mw[0].w || '') || '').trim(), phrase_cn: String(src.mw[0].phrase_cn || `一${src.mw[0].w || src.mw[0].mw}${w}`).trim() }
    : null;

  // --- 4A. SEPARABLE VERB (离合词) ---
  if (isSep) {
    const c1 = wChars[0];
    const c2 = wChars.slice(1).join('');
    const usageNotes = [
      `ĐỘNG TỪ LY HỢP (离合词): “${w}” cấu tạo kiểu Động từ (${c1}) + Tân ngữ (${c2}), nên tuyệt đối KHÔNG mang thêm tân ngữ trực tiếp ngay phía sau!`,
      `Cách chèn thành phần bổ sung: trợ từ động thái (了, 过, 着), số lượng (一次, 一下) hoặc thời lượng (半小时, 一会儿) phải chen vào GIỮA hai chữ: ${c1} + 了/过/一下 + ${c2}.`,
      `Khi cần nêu đối tượng liên quan, đưa đối tượng lên trước bằng giới từ 跟 / 和 / 给 / 对 (ví dụ: 跟朋友${w}), hoặc đặt vào giữa kèm 的 (${c1} + Đối tượng + 的 + ${c2}).`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: true,
      reduplication: `Lặp kiểu AAB: ${c1}${c1}${c2} (lặp động từ đầu “${c1}” biểu thị nhẹ nhàng/ngắn ngủi; TUYỆT ĐỐI không lặp kiểu ABAB *${w}${w}).`,
      negation_rule: `Phủ định ý chí/thói quen dùng 不${w}; phủ định việc đã xảy ra dùng 没(有)${w} (và bỏ 了 ở giữa); khuyên ngăn dùng 别${w}.`,
      patterns: [
        {
          formula: `Chủ ngữ + 跟/和 + Đối tượng + ${w}`,
          ...ex0,
          note_vi: `Cách chuẩn nhất khi có đối tượng tham gia: đặt giới từ 跟/和 + đối tượng TRƯỚC “${w}”.`,
        },
        {
          formula: `${c1} + 了 / 过 / 一下 / 一次 + ${c2}`,
          ...ex1,
          note_vi: `Tách đôi động từ ly hợp để chen trợ từ hoàn thành, kinh nghiệm hoặc số lần vào giữa.`,
        },
        {
          formula: `${c1} + (Khoảng thời gian) + ${c2}`,
          ...ex2,
          note_vi: `Thời lượng đặt chen giữa “${c1}” và “${c2}” (không đặt trơ phía sau *${w}一小时).`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `我明天想${w}他。`,
          right: `我明天想跟他${w}。`,
          why_vi: `“${w}” là động từ ly hợp đã có sẵn tân ngữ “${c2}”, cấm gắn trực tiếp tân ngữ thứ hai “他” phía sau.`,
        },
        {
          wrong: `我们${w}了两次。`,
          right: `我们${c1}了两次${c2}。`,
          why_vi: `Trợ từ 了 và bổ ngữ động lượng (两次/一下) phải đặt chen giữa ${c1} và ${c2}.`,
        },
      ],
      vn_pitfall_vi: `Người Việt dịch thẳng “${sVi} anh ấy” thành *${w}他 là lỗi ngữ pháp kinh điển nhất với động từ ly hợp! Hãy nhớ luôn dùng giới từ 跟/和/给 đặt trước động từ.`,
      compare_note_vi: `Khác với ngoại động từ thuần túy (mang thẳng tân ngữ phía sau), động từ ly hợp “${w}” hoạt động như một cụm V+O thu nhỏ có thể tách rời linh hoạt.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `verb:separable:${wLen}char`,
    };
  }

  // --- 4B. NON-SEPARABLE VERBS ---
  if (primaryPosKey === 'verb') {
    const isNonRedup = NON_REDUPLICABLE_VERB_RE.test(coreVi) || wLen >= 3;
    const redupRule = isNonRedup
      ? 'Không lặp lại (động từ trạng thái, tâm lý hoặc kết quả không dùng dạng lặp AA/ABAB).'
      : wLen === 1
        ? `AA / A一A / A了A (${w}${w}、${w}一${w}、${w}了${w}) — diễn tả hành động nhẹ nhàng, ngắn ngủi hoặc thử làm.`
        : `ABAB (${w}${w}) — biểu thị làm thử hoặc làm nhẹ nhàng một chút (âm tiết 2 và 4 đọc thanh nhẹ; KHÔNG lặp kiểu AABB!).`;

    const usageNotes = [
      `Chức năng chính: làm vị ngữ trung tâm chỉ hành động hoặc quá trình (“${sVi}”). Trạng ngữ thời gian, địa điểm (在+nơi chốn) và phương thức LUÔN đứng TRƯỚC “${w}”.`,
      `Kết hợp thể động thái: ${w} + 了 (hoàn thành), 正在 + ${w} (đang diễn ra), ${w} + 过 (đã từng trải nghiệm).`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);
    else {
      usageNotes.push(`Có thể mở rộng thành cụm bổ ngữ kết quả (${w}完 / ${w}好 / ${w}清楚) hoặc bổ ngữ khả năng (${w}得了 / ${w}不了) để diễn đạt cực chuẩn bản xứ.`);
    }

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: false,
      reduplication: redupRule,
      negation_rule: `Phủ định ý chí, thói quen, hiện tại/tương lai dùng 不${w}; phủ định hành động chưa xảy ra trong quá khứ dùng 没(有)${w} (và BỎ 了 động thái); cấm đoán/khuyên ngăn dùng 别${w} / 不要${w}.`,
      patterns: [
        {
          formula: `Chủ ngữ + (Thời gian/Địa điểm) + ${w} + (Tân ngữ)`,
          ...ex0,
          note_vi: `Khung câu trần thuật chuẩn: mọi trạng ngữ thời gian và nơi chốn đặt TRƯỚC động từ “${w}”.`,
        },
        {
          formula: `想 / 要 / 可以 / 已经 + ${w} + (了/过/一下)`,
          ...ex1,
          note_vi: `Kết hợp động từ năng nguyện phía trước và trợ từ thể phía sau để diễn tả sắc thái chính xác.`,
        },
        {
          formula: `把 + Tân ngữ xác định + ${w} + Bổ ngữ kết quả (完/好/清楚)`,
          ...ex2,
          note_vi: `Khi nhấn mạnh kết quả xử lý đối tượng xác định, dùng câu chữ 把 kèm bổ ngữ sau “${w}”.`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `我昨天没${w}了。`,
          right: `我昨天没${w}。`,
          why_vi: `Đã dùng phủ định quá khứ 没(有) thì hành động chưa xảy ra nên BẮT BUỘC bỏ trợ từ hoàn thành 了.`,
        },
        {
          wrong: `我${w}在公司昨天。`,
          right: `我昨天在公司${w}。`,
          why_vi: `Khác với tiếng Việt đặt thời gian/địa điểm ở cuối câu, tiếng Trung bắt buộc đặt 昨天 và 在公司 TRƯỚC động từ “${w}”.`,
        },
      ],
      vn_pitfall_vi: `Người Việt hay đặt cụm nơi chốn “ở đâu” ra sau động từ hoặc giữ nguyên chữ 了 sau 没(有). Hãy nhớ trật tự vàng: Chủ ngữ → Thời gian → Địa điểm (在…) → ${w} → Tân ngữ.`,
      compare_note_vi: isNonRedup
        ? `Là động từ mang sắc thái trạng thái/tâm lý/kết quả, thường đi với phó từ mức độ (很/非常 nếu là động từ tâm lý) thay vì lặp lại ABAB.`
        : `Là động từ hành động có thể kết hợp linh hoạt với 一下, bổ ngữ kết quả và câu chữ 把 để miêu tả diễn biến hành động chi tiết.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `verb:${isNonRedup ? 'state' : 'action'}:${wLen}char`,
    };
  }

  // --- 4C. ADJECTIVES (形容词) ---
  if (primaryPosKey === 'adj') {
    const isNonGradable = /màu|đỏ|xanh|trắng|đen|vàng|chính|phụ|nam|nữ|công lập|tư nhân|duy nhất|tuyệt đối|tối đa|cố định/i.test(coreVi) || wLen >= 3;
    const redupRule = isNonGradable
      ? 'Không lặp kiểu AABB (tính từ phân loại/trạng thái đặc biệt không nhận dạng lặp thông thường).'
      : wLen === 1
        ? `AA的 (${w}${w}的) — tăng sắc thái miêu tả sống động, thân mật; sau khi lặp KHÔNG thêm 很 ở trước.`
        : `AABB (${wChars[0]}${wChars[0]}${wChars[1]}${wChars[1]}) — nhấn mạnh mức độ sâu sắc hơn; sau khi lặp không dùng kèm 很/非常.`;

    const usageNotes = [
      `Khi “${w}” làm vị ngữ trong câu khẳng định, tiếng Trung KHÔNG dùng 是 mà thêm phó từ mức độ (很, 非常, 特别, 挺…的) ở trước để tránh tạo nghĩa so sánh ngầm.`,
      wLen === 1
        ? `Tính từ đơn âm tiết “${w}” đứng trước danh từ thân thuộc thường gắn trực tiếp không cần 的 (ví dụ: ${w} + Danh từ); khi có 很/非常 phía trước mới thêm 的.`
        : `Tính từ song âm tiết “${w}” khi làm định ngữ bổ nghĩa cho danh từ thường thêm trợ từ 的 ở giữa (${w}的 + Danh từ).`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: false,
      reduplication: redupRule,
      negation_rule: `Phủ định trực tiếp dùng 不${w}; khi muốn chê/phủ định lịch sự, giảm độ gắt dùng 不太${w} (không ... lắm) hoặc 不怎么${w} (chẳng ... mấy).`,
      patterns: [
        {
          formula: `Chủ ngữ + 很 / 非常 / 越来越 + ${w}`,
          ...ex0,
          note_vi: `Mẫu câu vị ngữ tính từ chuẩn: thêm 很/非常/越来越 ở trước, tuyệt đối không chêm 是.`,
        },
        {
          formula: `${w} + 的 + Danh từ`,
          ...ex1,
          note_vi: `Làm định ngữ đứng TRƯỚC danh từ trung tâm (ngược trật tự tiếng Việt).`,
        },
        {
          formula: `A + 比 + B + (更/还) + ${w} (+ 一点儿/得多)`,
          ...ex2,
          note_vi: `Trong câu so sánh hơn chữ 比, KHÔNG dùng 很 trước “${w}” (chỉ dùng 更/还 hoặc bổ ngữ mức độ phía sau).`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `这个方案是很${w}。`,
          right: `这个方案很${w}。`,
          why_vi: `Tính từ tiếng Trung tự làm vị ngữ được, thêm 是 trước 很+${w} là lỗi dịch từng chữ từ tiếng Việt/tiếng Anh.`,
        },
        {
          wrong: `这个比那个很${w}。`,
          right: `这个比那个${w}得多。/ 这个比那个更${w}。`,
          why_vi: `Trong câu so sánh chữ 比 cấm dùng phó từ 很 trước tính từ.`,
        },
      ],
      vn_pitfall_vi: `Người Việt hay mắc 3 lỗi kinh điển với tính từ “${w}”: (1) chêm 是 vào trước tính từ, (2) đặt tính từ SAU danh từ như tiếng Việt, và (3) dùng 很 trong câu so sánh chữ 比.`,
      compare_note_vi: `Trong tiếng Trung, câu trần thuật “S + ${w}” không có 很 thường mang hàm ý đối chiếu hai vật; muốn miêu tả trung tính đơn thuần hãy luôn đi kèm 很/挺…的.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `adj:${isNonGradable ? 'nongradable' : 'gradable'}:${wLen}char`,
    };
  }

  // --- 4D. NOUNS (名词) ---
  if (primaryPosKey === 'noun') {
    const nounInfo = inferNounSubtype(src, coreVi);
    const mwLabel = firstMw ? `${firstMw.w}${firstMw.py ? ` (${firstMw.py})` : ''}` : nounInfo.mw;
    const mwUse = firstMw ? firstMw.w : nounInfo.mwOne;
    const usageNotes = [
      `Phân nhóm ngữ nghĩa: ${nounInfo.label}. Lượng từ phù hợp nhất: ${mwLabel} (ví dụ: 一${mwUse}${w}).`,
      `Trật tự định ngữ ngược hoàn toàn tiếng Việt: mọi tính từ, sở hữu hoặc mệnh đề bổ nghĩa cho “${w}” BẮT BUỘC đứng TRƯỚC “${w}” (Định ngữ + 的 + ${w}).`,
      `Động từ kết hợp tự nhiên với nhóm danh từ này: ${nounInfo.verbs} + ${w}.`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: false,
      reduplication: nounInfo.subtype === 'time' && wLen === 1
        ? `Danh từ thời gian đơn âm có thể lặp AA (${w}${w}) mang nghĩa “mỗi một ${sVi}”.`
        : 'Không lặp lại (danh từ tiếng Trung nói chung không dùng dạng lặp).',
      negation_rule: `Danh từ KHÔNG đi trực tiếp với 不 (*不${w} ❌); phủ định định danh dùng 不是${w} (không phải là…), phủ định sở hữu/tồn tại dùng 没有${w} (không có…).`,
      patterns: [
        {
          formula: `Số từ / 这 / 那 + ${mwUse} + ${w}`,
          example_cn: firstMw ? firstMw.phrase_cn : `这${mwUse}${w}非常实用。`,
          example_py: firstMw ? (firstMw.phrase_py || `yī ${firstMw.py} ${primaryPy}`) : ex0.example_py,
          example_vi: firstMw ? `một ${sVi} (dùng chuẩn lượng từ ${firstMw.w})` : ex0.example_vi,
          note_vi: `Giữa số từ hoặc đại từ chỉ thị (这/那/哪/每) và danh từ “${w}” BẮT BUỘC có lượng từ ${mwLabel}.`,
        },
        {
          formula: `Định ngữ + 的 + ${w} + Vị ngữ`,
          ...ex0,
          note_vi: `“${w}” đứng cuối cụm danh từ làm trung tâm ngữ (Chủ ngữ hoặc Tân ngữ).`,
        },
        {
          formula: `Động từ (${nounInfo.verbs.split('/')[0].trim()}) + ${w}`,
          ...ex1,
          note_vi: `Kết hợp sau động từ phù hợp với trường nghĩa ${nounInfo.label.toLowerCase()}.`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `一${w} / 这${w}。(bỏ quên lượng từ)`,
          right: `一${mwUse}${w} / 这${mwUse}${w}。`,
          why_vi: `Trong tiếng Trung, số từ và 这/那 không đứng trực tiếp trước danh từ “${w}” mà bắt buộc có lượng từ ở giữa.`,
        },
        {
          wrong: `那个东西不${w}。`,
          right: `那个东西不是${w}。`,
          why_vi: `Phó từ 不 không phủ định trực tiếp danh từ; phải dùng 不是 (không phải) hoặc 没有 (không có).`,
        },
      ],
      vn_pitfall_vi: `Người Việt hay dịch ngược vị trí định ngữ (đặt bổ nghĩa sau “${w}”) hoặc quên lượng từ sau 这/那/一. Nhớ luôn đặt phần mô tả TRƯỚC “${w}” và thêm lượng từ “${mwUse}”.`,
      compare_note_vi: `Danh từ thuộc nhóm ${nounInfo.label.toLowerCase()} cần đi đúng cặp lượng từ (${mwLabel}) và nhóm động từ chuyên biệt (${nounInfo.verbs}) để câu nghe chuẩn người bản xứ.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `noun:${nounInfo.subtype}:${firstMw ? 'mw_exact' : 'mw_inferred'}`,
    };
  }

  // --- 4E. MEASURE WORDS (量词) ---
  if (primaryPosKey === 'mw') {
    const usageNotes = [
      `Lượng từ “${w}” (nghĩa đơn vị: ${sVi}) là cầu nối BẮT BUỘC giữa số từ / đại từ chỉ thị (这/那/哪/每/几) và danh từ phía sau.`,
      `Với số 2 đứng trước lượng từ, dùng 两 (liǎng) thay vì 二 (èr): 两${w} ✅, *二${w} ❌.`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: false,
      reduplication: wLen === 1
        ? `Lặp kiểu AA (${w}${w}) mang nghĩa “mỗi một ${sVi} đều…” (thường đi kèm 都 phía sau: ${w}${w}都…).`
        : 'Không lặp lại.',
      negation_rule: `Phủ định số lượng dùng 没(有) + 一${w} (+ Danh từ) mang nghĩa “không có lấy một…” hoặc 不是这${w}.`,
      patterns: [
        {
          formula: `Số từ (一/两/三/几) + ${w} + Danh từ`,
          ...ex0,
          note_vi: `Cấu trúc đếm đơn vị cơ bản nhất với lượng từ “${w}”.`,
        },
        {
          formula: `这 / 那 / 每 + ${w} + Danh từ`,
          ...ex1,
          note_vi: `Khi đi với đại từ chỉ thị 这/那/每, lượng từ “${w}” vẫn bắt buộc xuất hiện.`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `二${w}东西。`,
          right: `两${w}东西。`,
          why_vi: `Trước lượng từ đơn vị phải dùng 两 (liǎng), không dùng 二 (èr).`,
        },
      ],
      vn_pitfall_vi: `Người Việt hay dùng 二 thay vì 两 trước lượng từ, hoặc dịch mọi lượng từ sang 个 làm mất độ chuẩn xác của “${w}”.`,
      compare_note_vi: `Dùng chuẩn lượng từ “${w}” thay cho 个 giúp tiếng Trung của bạn tự nhiên và chính xác ngay lập tức.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `mw:${wLen}char`,
    };
  }

  // --- 4F. ADVERBS (副词) ---
  if (primaryPosKey === 'adv') {
    const usageNotes = [
      `Phó từ “${w}” (${sVi}) luôn đứng TRƯỚC động từ hoặc tính từ để bổ sung mức độ, thời gian, tần suất hoặc thái độ ngữ khí.`,
      `Phó từ KHÔNG đứng độc lập làm vị ngữ chính và KHÔNG trực tiếp bổ nghĩa cho danh từ.`,
    ];
    if (multiSenseNote) usageNotes.push(multiSenseNote);

    return {
      pos_list: posList,
      core_meaning_vi: coreVi,
      register: 'Thông dụng (Khẩu ngữ & Văn viết)',
      is_separable: false,
      reduplication: 'Không lặp lại.',
      negation_rule: `Tùy sắc thái câu, phó từ phủ định 不/没 đặt SAU “${w}” (nhấn mạnh toàn bộ phủ định) hoặc đặt TRƯỚC “${w}” (phủ định phần mức độ/tần suất).`,
      patterns: [
        {
          formula: `Chủ ngữ + ${w} + Động từ / Tính từ`,
          ...ex0,
          note_vi: `Vị trí chuẩn: ngay sau chủ ngữ và ngay trước động từ/tính từ chính.`,
        },
        {
          formula: `Chủ ngữ + ${w} + (不/没) + Vị ngữ`,
          ...ex1,
          note_vi: `Kết hợp phó từ phủ định để tạo sắc thái nhấn mạnh tự nhiên.`,
        },
      ],
      usage_notes: usageNotes,
      common_mistakes: [
        {
          wrong: `他完成了任务${w}。(đặt phó từ ở cuối câu)`,
          right: `他${w}完成了任务。`,
          why_vi: `Phó từ tiếng Trung “${w}” phải đứng TRƯỚC động từ, không đặt cuối câu như nhiều trạng từ tiếng Việt.`,
        },
      ],
      vn_pitfall_vi: `Người Việt hay đặt phó từ như “${sVi}” ra cuối câu giống thói quen tiếng Việt; trong tiếng Trung bắt buộc đưa lên TRƯỚC động từ/tính từ.`,
      compare_note_vi: `Phó từ “${w}” đóng vai trò điều chỉnh sắc thái câu cực tinh tế; hãy chú ý vị trí đứng trước vị ngữ và tương tác với 不/没.`,
      polyphone_note: polyphoneNote,
      radical_mnemonic: radicalMnemonic,
      collocation_tips: collocationTips,
      is_curated_grammar: false,
      grammar_profile_key: `adv:${wLen}char`,
    };
  }

  // --- 4G. FUNCTION WORDS (Giới từ / Liên từ / Trợ từ / Bổ ngữ / Phương vị từ / Khác) ---
  const funcNotes = [
    `Thuộc nhóm hư từ / từ chức năng (${posList.join(', ')}), đóng vai trò kết nối cấu trúc hoặc biểu đạt quan hệ ngữ pháp với nghĩa “${sVi}”.`,
    primaryPosKey === 'prep'
      ? `Giới từ “${w}” kết hợp với danh từ/đại từ tạo thành cụm giới từ (${w} + Tân ngữ) và thường đứng TRƯỚC động từ chính.`
      : primaryPosKey === 'conj'
        ? `Liên từ “${w}” nối hai vế câu hoặc hai thành phần đẳng lập để thể hiện rõ mạch logic câu.`
        : `Nên ghi nhớ “${w}” theo cả cụm cố định và vị trí xuất hiện trong câu thay vì dịch rời từng chữ.`,
  ];
  if (multiSenseNote) funcNotes.push(multiSenseNote);

  return {
    pos_list: posList,
    core_meaning_vi: coreVi,
    register: 'Thông dụng (Khẩu ngữ & Văn viết)',
    is_separable: false,
    reduplication: 'Không lặp lại.',
    negation_rule: primaryPosKey === 'prep'
      ? `Phủ định 不/没 thường đặt TRƯỚC cụm giới từ “${w} + Tân ngữ” (ví dụ: 没${w}… / 不${w}…).`
      : `Không tự phủ định trực tiếp; kết hợp trong khung mệnh đề phủ định có 不/没/别 tương ứng.`,
    patterns: [
      {
        formula: primaryPosKey === 'prep'
          ? `Chủ ngữ + ${w} + Đối tượng/Phạm vi + Động từ`
          : `Khung cấu trúc câu chuẩn với “${w}” (${posList[0]})`,
        ...ex0,
        note_vi: `Đặt đúng vị trí của “${w}” trong trật tự câu tiếng Trung để đảm bảo tự nhiên.`,
      },
      {
        formula: `Mẫu ứng dụng giao tiếp mở rộng với “${w}”`,
        ...ex1,
        note_vi: `Quan sát ngữ cảnh thực tế để nắm sắc thái chuyển ý và nhịp câu.`,
      },
    ],
    usage_notes: funcNotes,
    common_mistakes: [
      {
        wrong: primaryPosKey === 'prep'
          ? `Đặt cụm “${w} + tân ngữ” ở CUỐI câu giống tiếng Việt.`
          : `Dùng rời rạc “${w}” mà thiếu thành phần đi kèm bắt buộc trong câu.`,
        right: ex0.example_cn,
        why_vi: `Cần giữ đúng trật tự cú pháp tiếng Trung (trạng ngữ/giới từ đứng trước vị ngữ chính).`,
      },
    ],
    vn_pitfall_vi: `Người học Việt hay bê nguyên trật tự từ tiếng Việt sang khi dùng hư từ “${w}”. Hãy học thuộc nguyên cụm ví dụ mẫu để phản xạ đúng vị trí.`,
    compare_note_vi: `Nhóm ${posList[0]} thường có nhiều từ cận nghĩa khác nhau về sắc thái trang trọng/khẩu ngữ; đối chiếu kỹ ví dụ thực tế để dùng đúng ngữ cảnh.`,
    polyphone_note: polyphoneNote,
    radical_mnemonic: radicalMnemonic,
    collocation_tips: collocationTips,
    is_curated_grammar: false,
    grammar_profile_key: `func:${primaryPosKey}:${wLen}char`,
  };
}
