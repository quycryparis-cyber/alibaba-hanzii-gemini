/**
 * Tier 2 + Tier 3 — AI Homework Studio, Cultural Reading & 2-Way Tutor/Translator
 * Zero external npm packages; works cleanly in Browser ES Modules & Node 20+.
 *
 * Includes a 100% rich Tier-1 Offline Fallback (authentic cultural readings,
 * Vietnamese->Chinese translation exercises using user's saved notebook, topic, or HSK vocab,
 * MC quizzes, and deterministic translation grading) when no Gemini API key is set.
 */

import { extractJsonFromAiText } from '../core/gemini_guard.js';
import {
  getCurriculumForLevel,
  SIMPLE_HSK12_RADICALS,
} from '../core/hsk_curriculum_matrix.js';
import {
  auditVietnameseNaturalness,
  cleanDictGlossNatural,
  naturalizeVietnameseText,
} from '../core/van_phong_tu_nhien.js';
import {
  getHsk3LevelPool,
  getIndexEntrySync,
  searchBilingual,
  toSimplified,
} from './dict_engine.js';
import { generateToneDistractors } from './word_studio_engine.js';

const MODEL_FALLBACK_CHAIN = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const HANZI_SEQ_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/g;

function wrapHwPy(py, withParens = false) {
  const s = String(py || '').trim();
  if (!s) return '';
  return withParens ? `{{py:(${s})}}` : `{{py:${s}}}`;
}

function hashSeedStr(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function normalizeHwSeed(seedInput) {
  if (seedInput === undefined || seedInput === null || seedInput === '') return 0;
  if (typeof seedInput === 'number') {
    if (!Number.isFinite(seedInput)) return 0;
    return Math.abs(Math.trunc(seedInput)) >>> 0;
  }
  const raw = String(seedInput).trim();
  if (!raw) return 0;
  const numMatch = raw.match(/^#?(\d+)$/);
  if (numMatch) return Number.parseInt(numMatch[1], 10) >>> 0;
  return hashSeedStr(raw);
}

function formatSeedCode(seedNum) {
  const n = Math.abs(Math.trunc(Number(seedNum) || 0)) % 10000;
  return `#${String(n).padStart(4, '0')}`;
}

function createMulberry32(seedNum) {
  let a = (Number(seedNum) >>> 0) || 0x6d2b79f5;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleArrPrng(arr, prng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(prng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

const HW_PLACEHOLDER_VI_RE = /^(?:từ\s+vựng\s+tiếng\s+trung|từ\s+tiếng\s+trung|từ\s+vựng|từ\s+mới)$/i;
const HW_PERSON_VI_RE = /(?<!\p{L})(?:sinh viên|học sinh|giáo viên|thầy cô|thầy giáo|cô giáo|bác sĩ|y tá|nhân viên|quản lý|giám đốc|nhà cung cấp|khách hàng|bạn bè|người bạn|đồng nghiệp|kỹ sư|tài xế|du khách|thợ|người trẻ|giới trẻ|đối tác|lãnh đạo|chuyên gia|cư dân|trẻ em)(?!\p{L})/iu;
const HW_PLACE_VI_RE = /(?<!\p{L})(?:thư viện|bệnh viện|trường học|đại học|công ty|nhà máy|cửa hàng|nhà hàng|quán ăn|quán trà|quán cà phê|sân bay|khách sạn|căn phòng|văn phòng|ngân hàng|siêu thị|công viên|thành phố|cổ trấn|lớp học|nhà ga|tòa nhà|chung cư)(?!\p{L})/iu;
const HW_FOOD_VI_RE = /(?<!\p{L})(?:quả táo|trái cây|hoa quả|cơm|phở|bún|mì|bánh|cà phê|sữa|trà sữa|nước trà|trà|lẩu|món ăn|ẩm thực|điểm tâm|dimsum|dầu mè|hoa tiêu|bánh trôi|bia|rượu|thịt|cá|tôm|trứng|rau)(?!\p{L})/iu;
const HW_BODY_VI_RE = /(?<!\p{L})(?:bụng|dạ dày|đôi mắt|con mắt|cơ thể|sức khỏe|bàn tay|bàn chân|cái đầu|trái tim|làn da|hàm răng|đôi tai|cổ họng)(?!\p{L})/iu;
const HW_GOODS_VI_RE = /(?<!\p{L})(?:hàng mẫu|sản phẩm|lô hàng|kiện hàng|máy tính|điện thoại|quần áo|áo khoác|giày|mũ|túi xách|đồng hồ|tờ báo|quyển sách|từ điển|sổ tay|vali|hành lý|hộ chiếu|bản đồ|hóa đơn|bảng báo giá|hợp đồng|đơn hàng|danh thiếp|quà tặng|đèn lồng|bao bì|hồ sơ|tài liệu|xe buýt|tàu điện|bộ phim)(?!\p{L})/iu;
const HW_VERB_VI_RE = /^(?:học|làm|đi|đến|nói|viết|đọc|nghe|nhìn|xem|mua|bán|giao|gửi|nhận|thu mua|báo giá|đặt|chuẩn bị|giới thiệu|giúp đỡ|nghỉ ngơi|du lịch|hy vọng|trả lời|vận động|giải quyết|quyết định|lựa chọn|tham gia|chăm sóc|quan tâm|nâng cao|kiểm tra|phát triển|giao lưu|trao đổi|sắp xếp|bảo đảm|cạnh tranh|khích lệ|kiên trì|tích lũy|liên hệ|thích nghi|hợp tác|đàm phán|đổi mới|phân tích|tối ưu|đánh giá|quán triệt|đột phá|điều phối|cân nhắc|đo lường|làm nổi bật|bao hàm|phối hợp|thông quan|trao quyền|cải tiến|truy xuất|thực hiện|gia công|đổi trả|chào mừng|ăn cơm|uống trà|đọc sách|nói chuyện|chụp ảnh|quét mã|yêu thích|tôn trọng|cảm ơn|phát hiện|đại diện)(?!\p{L})/iu;
const HW_ADJ_VI_RE = /^(?:vui vẻ|phấn khởi|rẻ|thuận tiện|rõ ràng|nghiêm túc|hài lòng|khỏe mạnh|thuận lợi|kiên nhẫn|ổn thỏa|kỳ diệu|náo nhiệt|nhẹ nhàng|trong vắt|chân thành|lịch sự|lễ phép|thời thượng|bền|đẹp|tốt|nhanh|chậm|nóng|lạnh|mới|cũ)(?!\p{L})/iu;

const HW_DIRTY_GLOSS_RE = /\[|<|\b(?:CL|LT)\s*:|biến thể|chữ cũ|cách viết|dị thể|xem thêm|được sử dụng để/i;

function shortViHw(rawVi, maxLen = 40) {
  const pre = String(rawVi || '').trim();
  if (!pre || HW_PLACEHOLDER_VI_RE.test(pre)) return '';
  const cleaned = HW_DIRTY_GLOSS_RE.test(pre)
    ? (cleanDictGlossNatural(pre.replace(/\b(?:LT|CL)\s*:[^;,.()]+/gi, '').replace(/\[[^\]]*\]/g, '').trim()) || pre)
    : pre;
  const first = cleaned.split(/[;；(（]/)[0].trim();
  let chosen = first || cleaned;
  if (chosen.includes(',')) {
    const parts = chosen.split(',').map((p) => p.trim()).filter(Boolean);
    chosen = parts.length >= 2 && parts[0].length + parts[1].length + 2 <= maxLen
      ? `${parts[0]}, ${parts[1]}`
      : (parts[0] || chosen);
  }
  chosen = chosen.replace(/[:：,\-–—\s]+$/, '').trim();
  if (!chosen || chosen.length < 2 || HW_PLACEHOLDER_VI_RE.test(chosen)) return '';
  if (chosen.length > maxLen) return `${chosen.slice(0, maxLen - 1).trim()}…`;
  return chosen;
}

function classifyHwWordGroup(wObj) {
  const vi = String(wObj?.meaning_vi || '').trim();
  const h = String(wObj?.hanzi || '').trim();
  if (HW_PERSON_VI_RE.test(vi)) return 'person';
  if (HW_PLACE_VI_RE.test(vi) || (h.length >= 2 && /[馆院店校厂场室厅站楼桥园街村镇]$/.test(h))) return 'place';
  if (HW_FOOD_VI_RE.test(vi)) return 'food';
  if (HW_BODY_VI_RE.test(vi)) return 'body';
  if (HW_GOODS_VI_RE.test(vi)) return 'goods';
  if (HW_ADJ_VI_RE.test(vi)) return 'adj';
  if (HW_VERB_VI_RE.test(vi)) return 'verb';
  return 'abstract';
}

function resolveDifficultyToHsk(difficulty) {
  const raw = String(difficulty || 'HSK 3-4').trim();
  const low = raw.toLowerCase().replace(/[–—]/g, '-');
  if (/alibaba|thương\s*mại|thuong\s*mai|kinh\s*doanh|công\s*sở|cong\s*so|b2b/.test(low)) {
    return { poolKey: '5-6', label: 'Kinh doanh & Công sở', isBusiness: true, isAlibaba: true };
  }
  const m = low.match(/^(?:hsk\s*)?(1-2|3-4|5-6|7-9|[1-6])$/);
  if (m) {
    const key = m[1];
    return { poolKey: key, label: `HSK ${key}`, isBusiness: false, isAlibaba: false };
  }
  if (low.includes('7') || low.includes('8') || low.includes('9')) {
    return { poolKey: '7-9', label: 'HSK 7-9', isBusiness: false, isAlibaba: false };
  }
  return { poolKey: '3-4', label: raw || 'HSK 3-4', isBusiness: false, isAlibaba: false };
}

function normalizeSourceMode(sourceMode) {
  const low = String(sourceMode || 'auto').trim().toLowerCase();
  if (low === 'notebook' || low === 'sotay' || low === 'saved' || low === 'my_notebook') return 'notebook';
  if (low === 'topic' || low === 'chude' || low === 'cultural') return 'topic';
  if (low === 'hsk' || low === 'level' || low === 'hsk_only') return 'hsk';
  return 'auto';
}

// Built-in HSK 1..7-9 & Alibaba fallback pools used when dict_engine hsk3_levels.json is not hydrated
const BUILTIN_HSK_FALLBACK_BANK = Object.freeze({
  '1': [
    { hanzi: '朋友', pinyin: 'péngyou', meaning_vi: 'bạn bè, người bạn' },
    { hanzi: '学习', pinyin: 'xuéxí', meaning_vi: 'học tập' },
    { hanzi: '工作', pinyin: 'gōngzuò', meaning_vi: 'công việc, làm việc' },
    { hanzi: '喜欢', pinyin: 'xǐhuan', meaning_vi: 'yêu thích' },
    { hanzi: '老师', pinyin: 'lǎoshī', meaning_vi: 'thầy cô giáo' },
    { hanzi: '学生', pinyin: 'xuésheng', meaning_vi: 'học sinh, sinh viên' },
    { hanzi: '电脑', pinyin: 'diànnǎo', meaning_vi: 'máy tính' },
    { hanzi: '手机', pinyin: 'shǒujī', meaning_vi: 'điện thoại di động' },
    { hanzi: '水果', pinyin: 'shuǐguǒ', meaning_vi: 'hoa quả, trái cây' },
    { hanzi: '天气', pinyin: 'tiānqì', meaning_vi: 'thời tiết' },
    { hanzi: '医生', pinyin: 'yīshēng', meaning_vi: 'bác sĩ' },
    { hanzi: '医院', pinyin: 'yīyuàn', meaning_vi: 'bệnh viện' },
    { hanzi: '商店', pinyin: 'shāngdiàn', meaning_vi: 'cửa hàng' },
    { hanzi: '电影', pinyin: 'diànyǐng', meaning_vi: 'bộ phim, điện ảnh' },
    { hanzi: '米饭', pinyin: 'mǐfàn', meaning_vi: 'cơm trắng' },
    { hanzi: '苹果', pinyin: 'píngguǒ', meaning_vi: 'quả táo' },
    { hanzi: '衣服', pinyin: 'yīfu', meaning_vi: 'quần áo' },
    { hanzi: '高兴', pinyin: 'gāoxìng', meaning_vi: 'vui vẻ, phấn khởi' },
    { hanzi: '说话', pinyin: 'shuōhuà', meaning_vi: 'nói chuyện' },
    { hanzi: '吃饭', pinyin: 'chīfàn', meaning_vi: 'ăn cơm' },
    { hanzi: '喝茶', pinyin: 'hēchá', meaning_vi: 'uống trà' },
    { hanzi: '看书', pinyin: 'kànshū', meaning_vi: 'đọc sách' },
    { hanzi: '明天', pinyin: 'míngtiān', meaning_vi: 'ngày mai' },
    { hanzi: '星期', pinyin: 'xīngqī', meaning_vi: 'tuần lễ, thứ' },
  ],
  '2': [
    { hanzi: '时间', pinyin: 'shíjiān', meaning_vi: 'thời gian' },
    { hanzi: '准备', pinyin: 'zhǔnbèi', meaning_vi: 'chuẩn bị' },
    { hanzi: '问题', pinyin: 'wèntí', meaning_vi: 'vấn đề, câu hỏi' },
    { hanzi: '公司', pinyin: 'gōngsī', meaning_vi: 'công ty' },
    { hanzi: '介绍', pinyin: 'jièshào', meaning_vi: 'giới thiệu' },
    { hanzi: '帮助', pinyin: 'bāngzhù', meaning_vi: 'giúp đỡ' },
    { hanzi: '休息', pinyin: 'xiūxi', meaning_vi: 'nghỉ ngơi' },
    { hanzi: '旅游', pinyin: 'lǚyóu', meaning_vi: 'du lịch' },
    { hanzi: '机场', pinyin: 'jīchǎng', meaning_vi: 'sân bay' },
    { hanzi: '房间', pinyin: 'fángjiān', meaning_vi: 'căn phòng' },
    { hanzi: '便宜', pinyin: 'piányi', meaning_vi: 'rẻ, giá hợp lý' },
    { hanzi: '希望', pinyin: 'xīwàng', meaning_vi: 'hy vọng' },
    { hanzi: '回答', pinyin: 'huídá', meaning_vi: 'trả lời' },
    { hanzi: '身体', pinyin: 'shēntǐ', meaning_vi: 'sức khỏe, cơ thể' },
    { hanzi: '运动', pinyin: 'yùndòng', meaning_vi: 'vận động, thể thao' },
    { hanzi: '眼睛', pinyin: 'yǎnjing', meaning_vi: 'đôi mắt' },
    { hanzi: '咖啡', pinyin: 'kāfēi', meaning_vi: 'cà phê' },
    { hanzi: '牛奶', pinyin: 'niúnǎi', meaning_vi: 'sữa tươi' },
    { hanzi: '公共汽车', pinyin: 'gōnggòng qìchē', meaning_vi: 'xe buýt' },
    { hanzi: '地铁', pinyin: 'dìtiě', meaning_vi: 'tàu điện ngầm' },
    { hanzi: '报纸', pinyin: 'bàozhǐ', meaning_vi: 'tờ báo' },
    { hanzi: '手表', pinyin: 'shǒubiǎo', meaning_vi: 'đồng hồ đeo tay' },
    { hanzi: '颜色', pinyin: 'yánsè', meaning_vi: 'màu sắc' },
    { hanzi: '意思', pinyin: 'yìsi', meaning_vi: 'ý nghĩa, thú vị' },
  ],
  '3': [
    { hanzi: '文化', pinyin: 'wénhuà', meaning_vi: 'văn hóa' },
    { hanzi: '方便', pinyin: 'fāngbiàn', meaning_vi: 'thuận tiện' },
    { hanzi: '习惯', pinyin: 'xíguàn', meaning_vi: 'thói quen' },
    { hanzi: '环境', pinyin: 'huánjìng', meaning_vi: 'môi trường' },
    { hanzi: '影响', pinyin: 'yǐngxiǎng', meaning_vi: 'ảnh hưởng' },
    { hanzi: '解决', pinyin: 'jiějué', meaning_vi: 'giải quyết' },
    { hanzi: '决定', pinyin: 'juédìng', meaning_vi: 'quyết định' },
    { hanzi: '选择', pinyin: 'xuǎnzé', meaning_vi: 'lựa chọn' },
    { hanzi: '参加', pinyin: 'cānjiā', meaning_vi: 'tham gia' },
    { hanzi: '照顾', pinyin: 'zhàogù', meaning_vi: 'chăm sóc' },
    { hanzi: '关心', pinyin: 'guānxīn', meaning_vi: 'quan tâm' },
    { hanzi: '清楚', pinyin: 'qīngchu', meaning_vi: 'rõ ràng' },
    { hanzi: '认真', pinyin: 'rènzhēn', meaning_vi: 'nghiêm túc' },
    { hanzi: '满意', pinyin: 'mǎnyì', meaning_vi: 'hài lòng' },
    { hanzi: '历史', pinyin: 'lìshǐ', meaning_vi: 'lịch sử' },
    { hanzi: '地图', pinyin: 'dìtú', meaning_vi: 'bản đồ' },
    { hanzi: '行李箱', pinyin: 'xínglixiāng', meaning_vi: 'vali hành lý' },
    { hanzi: '护照', pinyin: 'hùzhào', meaning_vi: 'hộ chiếu' },
    { hanzi: '银行', pinyin: 'yínháng', meaning_vi: 'ngân hàng' },
    { hanzi: '图书馆', pinyin: 'túshūguǎn', meaning_vi: 'thư viện' },
    { hanzi: '季节', pinyin: 'jìjié', meaning_vi: 'mùa trong năm' },
    { hanzi: '健康', pinyin: 'jiànkāng', meaning_vi: 'khỏe mạnh' },
    { hanzi: '提高', pinyin: 'tígāo', meaning_vi: 'nâng cao' },
    { hanzi: '检查', pinyin: 'jiǎnchá', meaning_vi: 'kiểm tra' },
  ],
  '4': [
    { hanzi: '经验', pinyin: 'jīngyàn', meaning_vi: 'kinh nghiệm' },
    { hanzi: '经济', pinyin: 'jīngjì', meaning_vi: 'kinh tế' },
    { hanzi: '发展', pinyin: 'fāzhǎn', meaning_vi: 'phát triển' },
    { hanzi: '交流', pinyin: 'jiāoliú', meaning_vi: 'giao lưu, trao đổi' },
    { hanzi: '计划', pinyin: 'jìhuà', meaning_vi: 'kế hoạch' },
    { hanzi: '安排', pinyin: 'ānpái', meaning_vi: 'sắp xếp' },
    { hanzi: '保证', pinyin: 'bǎozhèng', meaning_vi: 'bảo đảm' },
    { hanzi: '质量', pinyin: 'zhìliàng', meaning_vi: 'chất lượng' },
    { hanzi: '价格', pinyin: 'jiàgé', meaning_vi: 'giá cả' },
    { hanzi: '收入', pinyin: 'shōurù', meaning_vi: 'thu nhập' },
    { hanzi: '竞争', pinyin: 'jìngzhēng', meaning_vi: 'cạnh tranh' },
    { hanzi: '鼓励', pinyin: 'gǔlì', meaning_vi: 'khích lệ' },
    { hanzi: '坚持', pinyin: 'jiānchí', meaning_vi: 'kiên trì' },
    { hanzi: '积累', pinyin: 'jīlěi', meaning_vi: 'tích lũy' },
    { hanzi: '联系', pinyin: 'liánxì', meaning_vi: 'liên hệ' },
    { hanzi: '适应', pinyin: 'shìyìng', meaning_vi: 'thích nghi' },
    { hanzi: '态度', pinyin: 'tàidù', meaning_vi: 'thái độ' },
    { hanzi: '责任', pinyin: 'zérèn', meaning_vi: 'trách nhiệm' },
    { hanzi: '印象', pinyin: 'yìnxiàng', meaning_vi: 'ấn tượng' },
    { hanzi: '细节', pinyin: 'xìjié', meaning_vi: 'chi tiết nhỏ' },
    { hanzi: '规律', pinyin: 'guīlǜ', meaning_vi: 'quy luật' },
    { hanzi: '效率', pinyin: 'xiàolǜ', meaning_vi: 'hiệu suất' },
    { hanzi: '顺利', pinyin: 'shùnlì', meaning_vi: 'thuận lợi' },
    { hanzi: '耐心', pinyin: 'nàixīn', meaning_vi: 'kiên nhẫn' },
  ],
  '5': [
    { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua hàng sỉ' },
    { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'xuất kho giao hàng' },
    { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, kho vận' },
    { hanzi: '合作', pinyin: 'hézuò', meaning_vi: 'hợp tác' },
    { hanzi: '谈判', pinyin: 'tánpàn', meaning_vi: 'đàm phán' },
    { hanzi: '合同', pinyin: 'hétong', meaning_vi: 'hợp đồng' },
    { hanzi: '利润', pinyin: 'lìrùn', meaning_vi: 'lợi nhuận' },
    { hanzi: '成本', pinyin: 'chéngběn', meaning_vi: 'chi phí, giá vốn' },
    { hanzi: '市场', pinyin: 'shìchǎng', meaning_vi: 'thị trường' },
    { hanzi: '趋势', pinyin: 'qūshì', meaning_vi: 'xu hướng' },
    { hanzi: '创新', pinyin: 'chuàngxīn', meaning_vi: 'đổi mới sáng tạo' },
    { hanzi: '分析', pinyin: 'fēnxī', meaning_vi: 'phân tích' },
    { hanzi: '方案', pinyin: 'fāng\'àn', meaning_vi: 'phương án' },
    { hanzi: '原则', pinyin: 'yuánzé', meaning_vi: 'nguyên tắc' },
    { hanzi: '核心', pinyin: 'héxīn', meaning_vi: 'cốt lõi' },
    { hanzi: '渠道', pinyin: 'qúdào', meaning_vi: 'kênh phân phối' },
    { hanzi: '品牌', pinyin: 'pǐnpái', meaning_vi: 'thương hiệu' },
    { hanzi: '信誉', pinyin: 'xìnyù', meaning_vi: 'uy tín' },
    { hanzi: '客户', pinyin: 'kèhù', meaning_vi: 'khách hàng' },
    { hanzi: '订单', pinyin: 'dìngdān', meaning_vi: 'đơn đặt hàng' },
    { hanzi: '标准', pinyin: 'biāozhǔn', meaning_vi: 'tiêu chuẩn' },
    { hanzi: '优化', pinyin: 'yōuhuà', meaning_vi: 'tối ưu hóa' },
    { hanzi: '评估', pinyin: 'pínggū', meaning_vi: 'đánh giá' },
    { hanzi: '风险', pinyin: 'fēngxiǎn', meaning_vi: 'rủi ro' },
  ],
  '6': [
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
    { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
    { hanzi: '供应链', pinyin: 'gōngyìngliàn', meaning_vi: 'chuỗi cung ứng' },
    { hanzi: '战略', pinyin: 'zhànlüè', meaning_vi: 'chiến lược' },
    { hanzi: '共识', pinyin: 'gòngshí', meaning_vi: 'sự đồng thuận' },
    { hanzi: '贯彻', pinyin: 'guànchè', meaning_vi: 'quán triệt, thực thi' },
    { hanzi: '突破', pinyin: 'tūpò', meaning_vi: 'đột phá' },
    { hanzi: '机制', pinyin: 'jīzhì', meaning_vi: 'cơ chế' },
    { hanzi: '格局', pinyin: 'géjú', meaning_vi: 'cục diện' },
    { hanzi: '统筹', pinyin: 'tǒngchóu', meaning_vi: 'điều phối tổng thể' },
    { hanzi: '妥善', pinyin: 'tuǒshàn', meaning_vi: 'ổn thỏa, chu đáo' },
    { hanzi: '斟酌', pinyin: 'zhēnzhuó', meaning_vi: 'cân nhắc kỹ lưỡng' },
    { hanzi: '衡量', pinyin: 'héngliáng', meaning_vi: 'đo lường, cân nhắc' },
    { hanzi: '凸显', pinyin: 'tūxiǎn', meaning_vi: 'làm nổi bật' },
    { hanzi: '涵盖', pinyin: 'hángài', meaning_vi: 'bao hàm' },
    { hanzi: '瓶颈', pinyin: 'píngjǐng', meaning_vi: 'nút thắt cổ chai' },
    { hanzi: '契机', pinyin: 'qìjī', meaning_vi: 'thời cơ thuận lợi' },
    { hanzi: '韧性', pinyin: 'rènxìng', meaning_vi: 'sức bền, khả năng chống chịu' },
    { hanzi: '协同', pinyin: 'xiétóng', meaning_vi: 'phối hợp đồng bộ' },
  ],
  '7-9': [
    { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thủ tục thông quan' },
    { hanzi: '缝', pinyin: 'fèng', meaning_vi: 'kẽ hở, đường may, khâu vá' },
    { hanzi: '跨境电商', pinyin: 'kuàjìng diànshāng', meaning_vi: 'thương mại điện tử xuyên biên giới' },
    { hanzi: '宏观调控', pinyin: 'hóngguān tiáokòng', meaning_vi: 'điều tiết vĩ mô' },
    { hanzi: '合规', pinyin: 'héguī', meaning_vi: 'tuân thủ quy định' },
    { hanzi: '赋能', pinyin: 'fùnéng', meaning_vi: 'trao quyền, tăng năng lực' },
    { hanzi: '迭代', pinyin: 'diédài', meaning_vi: 'cải tiến lặp vòng' },
    { hanzi: '生态圈', pinyin: 'shēngtàiquān', meaning_vi: 'hệ sinh thái' },
    { hanzi: '数字化', pinyin: 'shùzìhuà', meaning_vi: 'chuyển đổi số' },
    { hanzi: '溯源', pinyin: 'sùyuán', meaning_vi: 'truy xuất nguồn gốc' },
    { hanzi: '履约', pinyin: 'lǚyuē', meaning_vi: 'thực hiện cam kết hợp đồng' },
    { hanzi: '壁垒', pinyin: 'bìlěi', meaning_vi: 'rào cản thương mại' },
    { hanzi: '增值', pinyin: 'zēngzhí', meaning_vi: 'gia tăng giá trị' },
    { hanzi: '契约', pinyin: 'qìyuē', meaning_vi: 'khế ước, thỏa thuận' },
    { hanzi: '博弈', pinyin: 'bóyì', meaning_vi: 'cạnh tranh chiến lược' },
    { hanzi: '枢纽', pinyin: 'shūniǔ', meaning_vi: 'đầu mối then chốt' },
    { hanzi: '洞察', pinyin: 'dòngchá', meaning_vi: 'nhìn thấu bản chất' },
    { hanzi: '统筹兼顾', pinyin: 'tǒngchóu jiāngù', meaning_vi: 'cân đối toàn diện' },
    { hanzi: '精益求精', pinyin: 'jīngyì qiújīng', meaning_vi: 'tỉ mỉ hướng tới hoàn hảo' },
    { hanzi: '循序渐进', pinyin: 'xúnxù jiànjìn', meaning_vi: 'tiến từng bước vững chắc' },
  ],
  business: [
    { hanzi: '电子商务', pinyin: 'diànzǐ shāngwù', meaning_vi: 'thương mại điện tử' },
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
    { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua hàng sỉ' },
    { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
    { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'giao hàng, xuất kho' },
    { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, logistics' },
    { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan hải quan' },
    { hanzi: '起订量', pinyin: 'qǐdìngliàng', meaning_vi: 'số lượng đặt tối thiểu (MOQ)' },
    { hanzi: '报价单', pinyin: 'bàojiàdān', meaning_vi: 'bảng báo giá chi tiết' },
    { hanzi: '质检', pinyin: 'zhìjiǎn', meaning_vi: 'kiểm định chất lượng (QC)' },
    { hanzi: '工厂', pinyin: 'gōngchǎng', meaning_vi: 'nhà máy sản xuất' },
    { hanzi: '包装', pinyin: 'bāozhuāng', meaning_vi: 'đóng gói bao bì' },
    { hanzi: '运费', pinyin: 'yùnfèi', meaning_vi: 'cước vận chuyển' },
    { hanzi: '交期', pinyin: 'jiāoqī', meaning_vi: 'thời hạn giao hàng' },
    { hanzi: '定金', pinyin: 'dìngjīn', meaning_vi: 'tiền đặt cọc' },
    { hanzi: '尾款', pinyin: 'wěikuǎn', meaning_vi: 'tiền thanh toán đợt cuối' },
    { hanzi: '发票', pinyin: 'fāpiào', meaning_vi: 'hóa đơn chứng từ' },
    { hanzi: '退换货', pinyin: 'tuìhuànhuò', meaning_vi: 'đổi trả hàng hóa' },
    { hanzi: '定制', pinyin: 'dìngzhì', meaning_vi: 'gia công theo yêu cầu (OEM)' },
  ],
});

// Topic-specific vocabulary pools for `sourceMode: 'topic'`
const TOPIC_VOCAB_BANK = Object.freeze({
  unique_china: [
    { hanzi: '重庆', pinyin: 'Chóngqìng', meaning_vi: 'thành phố Trùng Khánh' },
    { hanzi: '轻轨', pinyin: 'qīngguǐ', meaning_vi: 'tàu điện trên cao' },
    { hanzi: '特色', pinyin: 'tèsè', meaning_vi: 'nét đặc sắc' },
    { hanzi: '文化', pinyin: 'wénhuà', meaning_vi: 'văn hóa' },
    { hanzi: '习惯', pinyin: 'xíguàn', meaning_vi: 'thói quen' },
    { hanzi: '居民楼', pinyin: 'jūmínlóu', meaning_vi: 'tòa nhà chung cư' },
    { hanzi: '神奇', pinyin: 'shénqí', meaning_vi: 'kỳ diệu, thần kỳ' },
    { hanzi: '技术', pinyin: 'jìshù', meaning_vi: 'công nghệ, kỹ thuật' },
    { hanzi: '广场舞', pinyin: 'guǎngchǎngwǔ', meaning_vi: 'vũ điệu quảng trường' },
    { hanzi: '发现', pinyin: 'fāxiàn', meaning_vi: 'phát hiện, nhận ra' },
    { hanzi: '交流', pinyin: 'jiāoliú', meaning_vi: 'giao lưu, trao đổi' },
    { hanzi: '城市', pinyin: 'chéngshì', meaning_vi: 'thành phố, đô thị' },
  ],
  street_food_tea: [
    { hanzi: '火锅', pinyin: 'huǒguō', meaning_vi: 'món lẩu' },
    { hanzi: '功夫茶', pinyin: 'gōngfuchá', meaning_vi: 'trà Công Phu' },
    { hanzi: '美食', pinyin: 'měishí', meaning_vi: 'ẩm thực, món ngon' },
    { hanzi: '味道', pinyin: 'wèidao', meaning_vi: 'hương vị, mùi vị' },
    { hanzi: '餐厅', pinyin: 'cāntīng', meaning_vi: 'nhà hàng, quán ăn' },
    { hanzi: '礼貌', pinyin: 'lǐmào', meaning_vi: 'lễ phép, lịch sự' },
    { hanzi: '感谢', pinyin: 'gǎnxiè', meaning_vi: 'cảm ơn, biết ơn' },
    { hanzi: '香油', pinyin: 'xiāngyóu', meaning_vi: 'dầu mè thơm' },
    { hanzi: '花椒', pinyin: 'huājiāo', meaning_vi: 'hoa tiêu, hạt tê' },
    { hanzi: '细节', pinyin: 'xìjié', meaning_vi: 'chi tiết tinh tế' },
    { hanzi: '茶馆', pinyin: 'cháguǎn', meaning_vi: 'quán trà truyền thống' },
    { hanzi: '点心', pinyin: 'diǎnxin', meaning_vi: 'điểm tâm, dimsum' },
  ],
  world_festivals: [
    { hanzi: '节日', pinyin: 'jiérì', meaning_vi: 'ngày lễ, lễ hội' },
    { hanzi: '热闹', pinyin: 'rènao', meaning_vi: 'náo nhiệt, sôi động' },
    { hanzi: '传统', pinyin: 'chuántǒng', meaning_vi: 'truyền thống' },
    { hanzi: '庆祝', pinyin: 'qìngzhù', meaning_vi: 'chào mừng, ăn mừng' },
    { hanzi: '游客', pinyin: 'yóukè', meaning_vi: 'du khách' },
    { hanzi: '祝福', pinyin: 'zhùfú', meaning_vi: 'lời chúc phúc' },
    { hanzi: '元宵节', pinyin: 'Yuánxiāojié', meaning_vi: 'Tết Nguyên Tiêu' },
    { hanzi: '灯笼', pinyin: 'dēnglong', meaning_vi: 'đèn lồng' },
    { hanzi: '汤圆', pinyin: 'tāngyuán', meaning_vi: 'bánh trôi nước' },
    { hanzi: '团圆', pinyin: 'tuányuán', meaning_vi: 'đoàn viên, sum họp' },
    { hanzi: '代表', pinyin: 'dàibiǎo', meaning_vi: 'đại diện, tượng trưng' },
    { hanzi: '心愿', pinyin: 'xīnyuàn', meaning_vi: 'ước nguyện, mong muốn' },
  ],
  alibaba_hangzhou: [
    { hanzi: '电子商务', pinyin: 'diànzǐ shāngwù', meaning_vi: 'thương mại điện tử' },
    { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
    { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua hàng sỉ' },
    { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
    { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
    { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'giao hàng, xuất kho' },
    { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, logistics' },
    { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan hải quan' },
    { hanzi: '工厂', pinyin: 'gōngchǎng', meaning_vi: 'nhà máy sản xuất' },
    { hanzi: '包装', pinyin: 'bāozhuāng', meaning_vi: 'đóng gói bao bì' },
    { hanzi: '合作', pinyin: 'hézuò', meaning_vi: 'hợp tác kinh doanh' },
    { hanzi: '跨境电商', pinyin: 'kuàjìng diànshāng', meaning_vi: 'thương mại điện tử xuyên biên giới' },
  ],
  chinese_etiquette: [
    { hanzi: '礼貌', pinyin: 'lǐmào', meaning_vi: 'lịch sự, lễ độ' },
    { hanzi: '面子', pinyin: 'miànzi', meaning_vi: 'thể diện, danh dự' },
    { hanzi: '数字', pinyin: 'shùzì', meaning_vi: 'con số' },
    { hanzi: '祝福', pinyin: 'zhùfú', meaning_vi: 'lời chúc tốt đẹp' },
    { hanzi: '朋友', pinyin: 'péngyou', meaning_vi: 'bạn bè' },
    { hanzi: '尊重', pinyin: 'zūnzhòng', meaning_vi: 'tôn trọng' },
    { hanzi: '称呼', pinyin: 'chēnghu', meaning_vi: 'cách xưng hô' },
    { hanzi: '名片', pinyin: 'míngpiàn', meaning_vi: 'danh thiếp' },
    { hanzi: '礼物', pinyin: 'lǐwù', meaning_vi: 'quà tặng' },
    { hanzi: '信任', pinyin: 'xìnrèn', meaning_vi: 'sự tin tưởng' },
    { hanzi: '真诚', pinyin: 'zhēnchéng', meaning_vi: 'chân thành' },
    { hanzi: '细节', pinyin: 'xìjié', meaning_vi: 'chi tiết nhỏ' },
  ],
  world_wonders_travel: [
    { hanzi: '旅游', pinyin: 'lǚyóu', meaning_vi: 'du lịch' },
    { hanzi: '风景', pinyin: 'fēngjǐng', meaning_vi: 'phong cảnh' },
    { hanzi: '古镇', pinyin: 'gǔzhèn', meaning_vi: 'cổ trấn, thị trấn cổ' },
    { hanzi: '历史', pinyin: 'lìshǐ', meaning_vi: 'lịch sử' },
    { hanzi: '世界', pinyin: 'shìjiè', meaning_vi: 'thế giới' },
    { hanzi: '游客', pinyin: 'yóukè', meaning_vi: 'du khách' },
    { hanzi: '灵感', pinyin: 'línggǎn', meaning_vi: 'nguồn cảm hứng' },
    { hanzi: '清澈', pinyin: 'qīngchè', meaning_vi: 'trong vắt, trong trẻo' },
    { hanzi: '奇观', pinyin: 'qíguān', meaning_vi: 'kỳ quan thiên nhiên' },
    { hanzi: '雪山', pinyin: 'xuěshān', meaning_vi: 'núi tuyết' },
    { hanzi: '传统', pinyin: 'chuántǒng', meaning_vi: 'truyền thống' },
    { hanzi: '清单', pinyin: 'qīngdān', meaning_vi: 'danh sách cần làm' },
  ],
  china_youth_life: [
    { hanzi: '年轻人', pinyin: 'niánqīngrén', meaning_vi: 'giới trẻ, người trẻ' },
    { hanzi: '奶茶', pinyin: 'nǎichá', meaning_vi: 'trà sữa' },
    { hanzi: '生活', pinyin: 'shēnghuó', meaning_vi: 'cuộc sống, đời sống' },
    { hanzi: '网络', pinyin: 'wǎngluò', meaning_vi: 'mạng Internet' },
    { hanzi: '时尚', pinyin: 'shíshàng', meaning_vi: 'thời thượng, xu hướng' },
    { hanzi: '手机', pinyin: 'shǒujī', meaning_vi: 'điện thoại di động' },
    { hanzi: '效率', pinyin: 'xiàolǜ', meaning_vi: 'hiệu suất, tốc độ' },
    { hanzi: '方便', pinyin: 'fāngbiàn', meaning_vi: 'thuận tiện, tiện lợi' },
    { hanzi: '打卡', pinyin: 'dǎkǎ', meaning_vi: 'chụp ảnh check-in' },
    { hanzi: '咖啡馆', pinyin: 'kāfēiguǎn', meaning_vi: 'quán cà phê' },
    { hanzi: '扫码', pinyin: 'sǎomǎ', meaning_vi: 'quét mã QR' },
    { hanzi: '轻松', pinyin: 'qīngsōng', meaning_vi: 'nhẹ nhàng, thư thái' },
  ],
});

const HW_MEASURE_WORD_BANK = Object.freeze([
  { sentence: '我们收到了三___新样品。', vi: 'Chúng tôi đã nhận 3 lô hàng mẫu mới.', ans: '批', ansPy: 'pī', dists: [['条', 'tiáo'], ['张', 'zhāng'], ['杯', 'bēi']], exp: 'Lượng từ “批” {{py:(pī)}} dùng cho lô hàng hoặc đợt mẫu (一批样品).' },
  { sentence: '请发给我一___最新的报价单。', vi: 'Vui lòng gửi giúp tôi một bản báo giá mới nhất.', ans: '份', ansPy: 'fèn', dists: [['辆', 'liàng'], ['棵', 'kē'], ['双', 'shuāng']], exp: 'Lượng từ “份” {{py:(fèn)}} dùng cho tài liệu, hợp đồng, bảng báo giá (一份报价单).' },
  { sentence: '这家工厂是我们合作多年的___靠谱供应商。', vi: 'Nhà máy này là một nhà cung cấp uy tín hợp tác lâu năm với chúng tôi.', ans: '家', ansPy: 'jiā', dists: [['本', 'běn'], ['条', 'tiáo'], ['朵', 'duǒ']], exp: 'Lượng từ “家” {{py:(jiā)}} dùng cho công ty, nhà máy, cửa hàng, nhà cung cấp.' },
  { sentence: '会议室里坐着五___来自杭州的客户。', vi: 'Trong phòng họp có năm vị khách hàng đến từ Hàng Châu.', ans: '位', ansPy: 'wèi', dists: [['张', 'zhāng'], ['件', 'jiàn'], ['支', 'zhī']], exp: 'Lượng từ “位” {{py:(wèi)}} dùng trang trọng, lịch sự khi đếm người.' },
  { sentence: '桌子上放着两___中文词典。', vi: 'Trên bàn có đặt hai quyển từ điển tiếng Trung.', ans: '本', ansPy: 'běn', dists: [['只', 'zhī'], ['杯', 'bēi'], ['座', 'zuò']], exp: 'Lượng từ “本” {{py:(běn)}} dùng cho sách vở, từ điển, sổ tay (两本词典).' },
  { sentence: '我想点两___热茶和一份点心。', vi: 'Tôi muốn gọi hai ly trà nóng và một phần dimsum.', ans: '杯', ansPy: 'bēi', dists: [['批', 'pī'], ['条', 'tiáo'], ['座', 'zuò']], exp: 'Lượng từ “杯” {{py:(bēi)}} dùng cho đồ uống đựng trong cốc, ly (两杯热茶).' },
  { sentence: '这___新款外套的面料非常舒服。', vi: 'Chiếc áo khoác mẫu mới này có chất vải rất dễ chịu.', ans: '件', ansPy: 'jiàn', dists: [['杯', 'bēi'], ['辆', 'liàng'], ['页', 'yè']], exp: 'Lượng từ “件” {{py:(jiàn)}} dùng cho áo, quần áo, sự việc và kiện hàng (一件外套).' },
  { sentence: '我们在重庆坐了那___穿楼而过的轻轨。', vi: 'Ở Trùng Khánh chúng tôi đã đi tuyến tàu điện xuyên chung cư đó.', ans: '条', ansPy: 'tiáo', dists: [['本', 'běn'], ['杯', 'bēi'], ['位', 'wèi']], exp: 'Lượng từ “条” {{py:(tiáo)}} dùng cho vật dài, con đường, tuyến tàu, tin nhắn.' },
  { sentence: '请把这___发票仔细核对一下。', vi: 'Vui lòng đối chiếu kỹ tờ hóa đơn này.', ans: '张', ansPy: 'zhāng', dists: [['位', 'wèi'], ['批', 'pī'], ['辆', 'liàng']], exp: 'Lượng từ “张” {{py:(zhāng)}} dùng cho vật có bề mặt phẳng như tờ giấy, hóa đơn, vé, bàn.' },
  { sentence: '他们公司刚买了一___新的货车运送货物。', vi: 'Công ty họ vừa mua một chiếc xe tải mới để chở hàng.', ans: '辆', ansPy: 'liàng', dists: [['份', 'fèn'], ['杯', 'bēi'], ['本', 'běn']], exp: 'Lượng từ “辆” {{py:(liàng)}} dùng cho các phương tiện có bánh xe như ô tô, xe tải, xe đạp.' },
  { sentence: '远处的山谷里有一___历史悠久的古桥。', vi: 'Trong thung lũng phía xa có một cây cầu cổ lâu đời.', ans: '座', ansPy: 'zuò', dists: [['张', 'zhāng'], ['支', 'zhī'], ['杯', 'bēi']], exp: 'Lượng từ “座” {{py:(zuò)}} dùng cho núi, cầu, tòa nhà, công trình cố định lớn.' },
  { sentence: '老板给大家讲了一___非常实用的谈判经验。', vi: 'Sếp đã chia sẻ với mọi người một đoạn kinh nghiệm đàm phán rất thực tế.', ans: '段', ansPy: 'duàn', dists: [['双', 'shuāng'], ['辆', 'liàng'], ['棵', 'kē']], exp: 'Lượng từ “段” {{py:(duàn)}} dùng cho khoảng thời gian, đoạn đường, đoạn chuyện/kinh nghiệm.' },
]);

const HW_CONTEXT_USAGE_BANK = Object.freeze([
  { q: 'Trong thương mại & đời sống, từ nào diễn đạt đúng “báo giá cho khách hàng”?', sentence: '请尽快给客户___。', ans: '报价', ansPy: 'bàojià', dists: [['肚子', 'dùzi'], ['轻轨', 'qīngguǐ'], ['喝茶', 'hēchá']], exp: '“报价” {{py:(bàojià)}} nghĩa là báo giá; thường dùng trong câu “请发给我最新的报价单”.' },
  { q: 'Khi muốn nói “kiểm tra kỹ hàng mẫu trước khi đặt sỉ”, chọn từ đúng điền vào chỗ trống:', sentence: '下单前请先仔细查看___。', ans: '样品', ansPy: 'yàngpǐn', dists: [['天气', 'tiānqì'], ['公园', 'gōngyuán'], ['音乐', 'yīnyuè']], exp: '“样品” {{py:(yàngpǐn)}} nghĩa là hàng mẫu để kiểm tra chất lượng trước khi chốt đơn lớn.' },
  { q: 'Muốn hỏi đối tác về “tiến độ vận chuyển quốc tế”, từ nào chính xác nhất?', sentence: '我们可以随时在网上跟踪国际___。', ans: '物流', ansPy: 'wùliú', dists: [['菜单', 'càidān'], ['铅笔', 'qiānbǐ'], ['电影', 'diànyǐng']], exp: '“物流” {{py:(wùliú)}} là vận chuyển / kho vận (logistics), rất hay dùng khi theo dõi đơn hàng.' },
  { q: 'Khi nói “thích nghi với môi trường làm việc mới”, từ nào điền chuẩn nhất?', sentence: '她很快就___了新公司的工作节奏。', ans: '适应', ansPy: 'shìyìng', dists: [['苹果', 'píngguǒ'], ['桌子', 'zhuōzi'], ['行李', 'xíngli']], exp: '“适应” {{py:(shìyìng)}} là động từ “thích nghi, làm quen với” môi trường hoặc nhịp sống mới.' },
  { q: 'Để diễn đạt “giải quyết ổn thỏa vấn đề khách hàng nêu ra”, chọn từ đúng:', sentence: '客服团队及时___了客户的疑问。', ans: '解决', ansPy: 'jiějué', dists: [['睡觉', 'shuìjiào'], ['下雨', 'xiàyǔ'], ['游泳', 'yóuyǒng']], exp: '“解决” {{py:(jiějué)}} đi rất chuẩn với tân ngữ 问题 (vấn đề) hoặc 疑问 (thắc mắc).' },
  { q: 'Muốn nói “tích lũy kinh nghiệm thực tế từng ngày”, từ nào khớp ngữ cảnh nhất?', sentence: '多参加项目能帮你积累宝贵的___。', ans: '经验', ansPy: 'jīngyàn', dists: [['牛奶', 'niúnǎi'], ['帽子', 'màozi'], ['火车', 'huǒchē']], exp: '“经验” {{py:(jīngyàn)}} nghĩa là kinh nghiệm; cụm cố định hay gặp là “积累经验”.' },
  { q: 'Khi nói “đàm phán điều khoản hợp tác lâu dài”, chọn từ phù hợp nhất:', sentence: '两家公司正在就长期___进行谈判。', ans: '合作', ansPy: 'hézuò', dists: [['米饭', 'mǐfàn'], ['下雨', 'xiàyǔ'], ['衣服', 'yīfu']], exp: '“合作” {{py:(hézuò)}} là hợp tác; cụm “长期合作” nghĩa là hợp tác lâu dài.' },
  { q: 'Khi muốn bày tỏ “rất hài lòng với chất lượng sản phẩm”, từ nào điền đúng?', sentence: '客户对这批产品的质量非常___。', ans: '满意', ansPy: 'mǎnyì', dists: [['地图', 'dìtú'], ['机场', 'jīchǎng'], ['书包', 'shūbāo']], exp: '“满意” {{py:(mǎnyì)}} là tính từ “hài lòng”, thường đi theo khung “对……满意”.' },
  { q: 'Khi muốn nhắc nhở “nên hình thành thói quen ôn bài mỗi tối”, chọn từ đúng:', sentence: '每天坚持复习，很快就能养成好___。', ans: '习惯', ansPy: 'xíguàn', dists: [['医院', 'yīyuàn'], ['茶馆', 'cháguǎn'], ['飞机', 'fēijī']], exp: '“习惯” {{py:(xíguàn)}} là thói quen; đi cùng động từ 养成 (hình thành thói quen).' },
  { q: 'Trong câu “mua sắm trực tuyến ngày càng thuận tiện”, chọn từ chính xác:', sentence: '现在用手机在网上购物越来越___了。', ans: '方便', ansPy: 'fāngbiàn', dists: [['护照', 'hùzhào'], ['冰箱', 'bīngxiāng'], ['筷子', 'kuàizi']], exp: '“方便” {{py:(fāngbiàn)}} nghĩa là thuận tiện, tiện lợi — đi tự nhiên sau 越来越.' },
  { q: 'Khi nói “đảm bảo xuất kho giao hàng đúng hạn”, từ nào chuẩn xác nhất?', sentence: '工厂承诺这周一定按时___。', ans: '发货', ansPy: 'fāhuò', dists: [['唱歌', 'chànggē'], ['散步', 'sànbù'], ['看病', 'kànbìng']], exp: '“发货” {{py:(fāhuò)}} nghĩa là xuất kho giao hàng; cụm “按时发货” = giao hàng đúng hẹn.' },
  { q: 'Khi muốn nói “nâng cao hiệu suất làm việc của cả nhóm”, chọn động từ phù hợp:', sentence: '优化流程以后，大家明显___了工作效率。', ans: '提高', ansPy: 'tígāo', dists: [['喝水', 'hēshuǐ'], ['关门', 'guānmén'], ['睡觉', 'shuìjiào']], exp: '“提高” {{py:(tígāo)}} nghĩa là nâng cao, cải thiện — kết hợp chuẩn với 效率 (hiệu suất) hoặc 水平 (trình độ).' },
]);

// HSK 3-4: Câu chữ 把 / 被 & Bổ ngữ kết quả / xu hướng
const HW_BA_BEI_COMPLEMENT_BANK = Object.freeze([
  { q: 'Chọn câu chữ 把 đúng ngữ pháp nhất (Tôi đã để hộ chiếu vào trong ba lô rồi):', sentence: '我___护照放进背包里了。', ans: '把', ansPy: 'bǎ', dists: [['被', 'bèi'], ['比', 'bǐ'], ['跟', 'gēn']], exp: 'Câu chữ “把” {{py:(bǎ)}} nhấn mạnh chủ ngữ tác động làm thay đổi vị trí của tân ngữ (把护照放进背包里了).' },
  { q: 'Hoàn thành câu bị động đúng chuẩn (Chiếc điện thoại đặt trên bàn bị em trai cầm đi mất rồi):', sentence: '桌上的手机___弟弟拿走了。', ans: '被', ansPy: 'bèi', dists: [['把', 'bǎ'], ['给', 'gěi'], ['对', 'duì']], exp: 'Câu chữ “被” {{py:(bèi)}} biểu thị ý bị động: chủ ngữ 手机 chịu tác động từ 弟弟拿走了.' },
  { q: 'Chọn bổ ngữ kết quả thích hợp (Tôi đã xem xong bản báo cáo rồi):', sentence: '这份报告我已经看___了，内容很清楚。', ans: '完', ansPy: 'wán', dists: [['走', 'zǒu'], ['开', 'kāi'], ['破', 'pò']], exp: 'Bổ ngữ kết quả “完” {{py:(wán)}} đặt sau động từ 看 biểu thị hành động đã kết thúc trọn vẹn (看完 = xem xong).' },
  { q: 'Chọn bổ ngữ kết quả đúng ngữ cảnh (Xin lỗi, tôi viết nhầm số điện thoại rồi):', sentence: '不好意思，我把电话号码写___了。', ans: '错', ansPy: 'cuò', dists: [['满', 'mǎn'], ['懂', 'dǒng'], ['熟', 'shú']], exp: '“写错” {{py:(xiěcuò)}} dùng bổ ngữ kết quả 错 để chỉ thao tác viết bị sai/nhầm.' },
  { q: 'Chọn bổ ngữ khả năng phù hợp (Chữ trên bảng nhỏ quá, ngồi hàng cuối tôi không nhìn rõ):', sentence: '黑板上的字太小了，坐在后排我看不___。', ans: '清楚', ansPy: 'qīngchu', dists: [['干净', 'gānjìng'], ['便宜', 'piányi'], ['热情', 'rèqíng']], exp: '“看不清楚” {{py:(kàn bù qīngchu)}} là bổ ngữ khả năng phủ định mang nghĩa “không nhìn rõ”.' },
  { q: 'Chọn bổ ngữ xu hướng đúng (Trời đổ mưa rồi, mau mang quần áo phơi ngoài ban công vào nhà đi):', sentence: '下雨了，快把阳台上晒的衣服收___吧！', ans: '进来', ansPy: 'jìnlái', dists: [['出去', 'chūqù'], ['下去', 'xiàqù'], ['过去', 'guòqù']], exp: 'Người nói đang ở trong nhà nên dùng bổ ngữ xu hướng “进来” {{py:(jìnlái)}} (mang từ ngoài vào trong hướng về phía người nói).' },
  { q: 'Chọn bổ ngữ kết quả chuẩn (Bài giảng hôm nay thầy nói rất dễ hiểu, tôi nghe hiểu hết rồi):', sentence: '今天的课老师讲得很明白，我都听___了。', ans: '懂', ansPy: 'dǒng', dists: [['饱', 'bǎo'], ['坏', 'huài'], ['丢', 'diū']], exp: '“听懂” {{py:(tīngdǒng)}} kết hợp động từ 听 với bổ ngữ kết quả 懂 (nghe hiểu).' },
  { q: 'Chọn câu chữ 把 đúng trật tự phủ định (Hôm qua anh ấy chưa làm xong bài tập đã đi ngủ rồi):', sentence: '昨天他___作业做完就去睡觉了。', ans: '没把', ansPy: 'méi bǎ', dists: [['把没', 'bǎ méi'], ['把不', 'bǎ bù'], ['不把', 'bù bǎ']], exp: 'Trong câu chữ 把 ở quá khứ, phó từ phủ định “没” bắt buộc đứng TRƯỚC “把” (没把作业做完).' },
  { q: 'Chọn bổ ngữ kết quả tự nhiên nhất (Chúng tôi đã chuẩn bị ổn thỏa hết tài liệu họp rồi):', sentence: '开会要用的材料我们已经准备___了。', ans: '好', ansPy: 'hǎo', dists: [['累', 'lèi'], ['远', 'yuǎn'], ['冷', 'lěng']], exp: 'Bổ ngữ kết quả “好” {{py:(hǎo)}} đứng sau động từ 准备 biểu thị đã chuẩn bị xong xuôi, sẵn sàng.' },
  { q: 'Chọn câu bị động hợp lý nhất (Kế hoạch cuối tuần bị hoãn lại vì trời mưa lớn):', sentence: '周末的郊游计划因为大雨___推迟了。', ans: '被', ansPy: 'bèi', dists: [['把', 'bǎ'], ['比', 'bǐ'], ['向', 'xiàng']], exp: 'Dùng “被” {{py:(bèi)}} để diễn tả kế hoạch chịu tác động bị hoãn lại (被推迟了).' },
]);

// HSK 3-4: Cặp liên từ ghép vế (虽然…但是…, 不但…而且…, 因为…所以…)
const HW_CONJUNCTION_PAIR_BANK = Object.freeze([
  { q: 'Chọn cặp liên từ nhượng bộ chuẩn nhất (Tuy trời mưa to nhưng mọi người vẫn đến đúng giờ):', sentence: '___外面下着大雨，___大家还是准时到了。', ans: '虽然……但是……', ansPy: 'suīrán... dànshì...', dists: [['因为……所以……', 'yīnwèi... suǒyǐ...'], ['如果……就……', 'rúguǒ... jiù...'], ['不但……而且……', 'búdàn... érqiě...']], exp: 'Quan hệ đối lập/nhượng bộ dùng cặp “虽然……但是……” (tuy… nhưng…).' },
  { q: 'Chọn cặp liên từ tăng tiến phù hợp (Cửa hàng này đồ ăn không những ngon mà giá còn phải chăng):', sentence: '这家餐厅的菜___味道地道，___价格很实惠。', ans: '不但……而且……', ansPy: 'búdàn... érqiě...', dists: [['虽然……但是……', 'suīrán... dànshì...'], ['因为……所以……', 'yīnwèi... suǒyǐ...'], ['只要……就……', 'zhǐyào... jiù...']], exp: 'Quan hệ tăng tiến bổ sung thêm ưu điểm dùng “不但……而且……” (không những… mà còn…).' },
  { q: 'Chọn cặp liên từ nguyên nhân – kết quả (Vì chuẩn bị chu đáo từ sớm nên buổi thuyết trình rất thành công):', sentence: '___她提前准备得很充分，___今天的演讲非常成功。', ans: '因为……所以……', ansPy: 'yīnwèi... suǒyǐ...', dists: [['虽然……但是……', 'suīrán... dànshì...'], ['即使……也……', 'jíshǐ... yě...'], ['不是……而是……', 'búshì... érshì...']], exp: 'Vế trước nêu nguyên nhân, vế sau nêu kết quả dùng “因为……所以……” (vì… nên…).' },
  { q: 'Chọn cặp liên từ điều kiện đủ (Chỉ cần mỗi ngày kiên trì luyện 20 phút, phát âm sẽ tiến bộ rõ rệt):', sentence: '___每天坚持练习二十分钟，发音___会有明显进步。', ans: '只要……就……', ansPy: 'zhǐyào... jiù...', dists: [['只有……才……', 'zhǐyǒu... cái...'], ['虽然……但是……', 'suīrán... dànshì...'], ['因为……所以……', 'yīnwèi... suǒyǐ...']], exp: '“只要……就……” diễn tả điều kiện đủ (chỉ cần… là sẽ…).' },
  { q: 'Chọn cặp liên từ điều kiện duy nhất (Chỉ có tự mình trải nghiệm mới hiểu hết cái khó của nghề):', sentence: '___亲身经历过，___能真正体会其中的不容易。', ans: '只有……才……', ansPy: 'zhǐyǒu... cái...', dists: [['只要……就……', 'zhǐyào... jiù...'], ['如果……就……', 'rúguǒ... jiù...'], ['一边……一边……', 'yìbiān... yìbiān...']], exp: '“只有……才……” nhấn mạnh điều kiện cần thiết/duy nhất (chỉ có… mới…).' },
  { q: 'Chọn cặp liên từ song song (Chiếc áo này vừa nhẹ vừa ấm áp):', sentence: '这件羽绒服___轻便___保暖，冬天穿很舒服。', ans: '既……又……', ansPy: 'jì... yòu...', dists: [['因为……所以……', 'yīnwèi... suǒyǐ...'], ['虽然……但是……', 'suīrán... dànshì...'], ['如果……就……', 'rúguǒ... jiù...']], exp: '“既……又……” nối hai đặc điểm song song cùng tồn tại (vừa… vừa…).' },
  { q: 'Chọn cặp liên từ giả thiết (Nếu cuối tuần thời tiết đẹp, chúng tôi sẽ đi dạo công viên):', sentence: '___周末天气晴朗，我们___去公园散步。', ans: '如果……就……', ansPy: 'rúguǒ... jiù...', dists: [['虽然……但是……', 'suīrán... dànshì...'], ['不但……而且……', 'búdàn... érqiě...'], ['因为……所以……', 'yīnwèi... suǒyǐ...']], exp: '“如果……就……” dùng cho câu điều kiện giả thiết (nếu… thì…).' },
  { q: 'Chọn cặp liên từ không điều kiện (Bất kể công việc bận đến đâu, anh ấy vẫn dành thời gian tập thể dục):', sentence: '___工作多忙，他每天___会抽出半小时锻炼。', ans: '无论……都……', ansPy: 'wúlùn... dōu...', dists: [['因为……所以……', 'yīnwèi... suǒyǐ...'], ['不但……而且……', 'búdàn... érqiě...'], ['如果……就……', 'rúguǒ... jiù...']], exp: '“无论……都……” mang nghĩa “bất kể… đều…”, nhấn mạnh kết quả không đổi trong mọi hoàn cảnh.' },
  { q: 'Chọn cặp liên từ nối hành động liên tiếp (Vừa bước ra khỏi ga tàu, cô ấy liền gọi điện về nhà):', sentence: '她___走出车站，___立刻给家里打了个电话。', ans: '一……就……', ansPy: 'yī... jiù...', dists: [['虽然……但是……', 'suīrán... dànshì...'], ['既……又……', 'jì... yòu...'], ['不是……而是……', 'búshì... érshì...']], exp: '“一……就……” diễn tả hành động thứ hai xảy ra ngay lập tức sau hành động thứ nhất (vừa… liền…).' },
  { q: 'Chọn cặp liên từ phủ định – khẳng định (Anh ấy không phải không muốn giúp mà thật sự đang bận việc gấp):', sentence: '他___不想帮忙，___手头确实有急事走不开。', ans: '不是……而是……', ansPy: 'búshì... érshì...', dists: [['不但……而且……', 'búdàn... érqiě...'], ['因为……所以……', 'yīnwèi... suǒyǐ...'], ['只要……就……', 'zhǐyào... jiù...']], exp: '“不是……而是……” phủ định vế đầu và khẳng định lý do thực ở vế sau (không phải… mà là…).' },
]);

// HSK 5-6: Phân biệt từ cận nghĩa tinh tế
const HW_NEAR_SYNONYM_BANK = Object.freeze([
  { q: 'Phân biệt từ cận nghĩa “适应” và “适合” — chọn từ đúng điền vào chỗ trống:', sentence: '刚换到新城市工作时，她花了一个月才___当地的气候。', ans: '适应', ansPy: 'shìyìng', dists: [['适合', 'shìhé'], ['合适', 'héshì'], ['配合', 'pèihé']], exp: '“适应” là động từ chỉ việc tự điều chỉnh để quen với môi trường/khí hậu mới; còn “适合” chỉ sự phù hợp giữa A và B.' },
  { q: 'Phân biệt “提高” và “增加” — chọn động từ kết hợp đúng với tân ngữ “销量” (doanh số):', sentence: '推出新包装后，这款产品的季度销量明显___了。', ans: '增加', ansPy: 'zēngjiā', dists: [['提高', 'tígāo'], ['进步', 'jìnbù'], ['改善', 'gǎishàn']], exp: '“增加” đi với số lượng (销量, 数量, 人数); còn “提高” đi với trình độ, chất lượng, hiệu suất (水平, 质量, 效率).' },
  { q: 'Phân biệt “反应” và “反映” — chọn từ đúng nghĩa “phản ánh tình hình lên cấp trên”:', sentence: '同事们把客户遇到的物流问题如实___给了主管。', ans: '反映', ansPy: 'fǎnyìng', dists: [['反应', 'fǎnyìng'], ['反对', 'fǎnduì'], ['反思', 'fǎnsī']], exp: '“反映” nghĩa là phản ánh sự việc/ý kiến lên người có trách nhiệm; “反应” là phản ứng sinh lý hoặc thái độ tức thì.' },
  { q: 'Phân biệt “居然” và “果然” — chọn phó từ diễn tả kết quả “đúng như dự đoán”:', sentence: '天气预报说下午会转晴，到了两点___出太阳了。', ans: '果然', ansPy: 'guǒrán', dists: [['居然', 'jūrán'], ['竟然', 'jìngrán'], ['突然', 'tūrán']], exp: '“果然” dùng khi sự việc diễn ra đúng hệt như dự báo; còn “居然/竟然” bày tỏ sự bất ngờ nằm ngoài dự đoán.' },
  { q: 'Phân biệt “改善” và “改变” — chọn động từ mang sắc thái “cải thiện tốt lên”:', sentence: '开通新地铁线以后，周边居民的出行条件大大___了。', ans: '改善', ansPy: 'gǎishàn', dists: [['改变', 'gǎibiàn'], ['改造', 'gǎizào'], ['改正', 'gǎizhèng']], exp: '“改善” luôn hướng tới làm cho điều kiện/đời sống tốt hơn (改善条件/生活); “改变” là thay đổi trung tính.' },
  { q: 'Phân biệt “坚持” và “维持” — chọn từ đúng nghĩa “kiên trì theo đuổi nguyên tắc”:', sentence: '无论市场怎么波动，这家老厂始终___严把质量关。', ans: '坚持', ansPy: 'jiānchí', dists: [['维持', 'wéichí'], ['保持', 'bǎochí'], ['主持', 'zhǔchí']], exp: '“坚持” nhấn mạnh sự kiên định làm đến cùng; “维持” thường chỉ duy trì nguyên trạng ở mức tối thiểu (维持秩序/生计).' },
  { q: 'Phân biệt “熟悉” và “熟练” — chọn từ mô tả thao tác “thuần thục, thành thạo”:', sentence: '经过半年实操，她对整个报关流程已经操作得非常___。', ans: '熟练', ansPy: 'shúliàn', dists: [['熟悉', 'shúxī'], ['熟人', 'shúrén'], ['成熟', 'chéngshú']], exp: '“熟练” tả kỹ năng, động tác thuần thục; “熟悉” tả mức độ hiểu biết quen thuộc về người, địa điểm hoặc kiến thức.' },
  { q: 'Phân biệt “克服” và “战胜” — chọn động từ kết hợp chuẩn với tân ngữ “困难”:', sentence: '只要团队齐心协力，就一定能___眼前的困难。', ans: '克服', ansPy: 'kèfú', dists: [['战胜', 'zhànshèng'], ['征服', 'zhēngfú'], ['赢得', 'yíngdé']], exp: 'Cụm cố định chuẩn là “克服困难” (vượt qua khó khăn/khuyết điểm); “战胜” thường đi với 敌人, 疾病, 恐惧.' },
  { q: 'Phân biệt “采取” và “采用” — chọn động từ đi chuẩn với “措施” (biện pháp):', sentence: '针对交货延迟的情况，项目组及时___了补救措施。', ans: '采取', ansPy: 'cǎiqǔ', dists: [['采用', 'cǎiyòng'], ['采购', 'cǎigòu'], ['采访', 'cǎifǎng']], exp: '“采取” kết hợp cố định với 措施 (biện pháp), 行动 (hành động), 态度 (thái độ); “采用” đi với công nghệ/phương pháp (新技术/方法).' },
  { q: 'Phân biệt “珍惜” và “爱惜” — chọn từ hợp nhất với khái niệm trừu tượng “机会” (cơ hội):', sentence: '这次赴总部交流的名额很难得，你一定要好好___。', ans: '珍惜', ansPy: 'zhēnxī', dists: [['爱惜', 'àixī'], ['可惜', 'kěxī'], ['怜惜', 'liánxī']], exp: '“珍惜” thường đi với đối tượng trừu tượng quý giá (机会, 时间, 友谊); “爱惜” hay đi với đồ vật, tài nguyên hoặc sức khỏe.' },
]);

// HSK 5-6: Thành ngữ 4 chữ (成语) trong ngữ cảnh thật
const HW_IDIOM_CONTEXT_BANK = Object.freeze([
  { q: 'Chọn thành ngữ 4 chữ phù hợp nhất với ngữ cảnh “làm việc tỉ mỉ, luôn muốn hoàn thiện tốt hơn nữa”:', sentence: '他们对每一道质检工序都___，因此退货率极低。', ans: '精益求精', ansPy: 'jīngyì qiújīng', dists: [['半途而废', 'bàntú\'érfèi'], ['走马观花', 'zǒumǎ guānhuā'], ['画蛇添足', 'huàshé tiānzú']], exp: '“精益求精” nghĩa là đã tốt lại càng muốn hoàn hảo hơn nữa, rất khớp với kiểm định chất lượng nghiêm ngặt.' },
  { q: 'Chọn thành ngữ diễn đạt đúng “học ngoại ngữ cần tiến từng bước vững chắc, không nên nóng vội”:', sentence: '学习中文讲究___，每天积累一点，半年后进步就非常明显。', ans: '循序渐进', ansPy: 'xúnxù jiànjìn', dists: [['拔苗助长', 'bámiáo zhùzhǎng'], ['一目十行', 'yímù shíháng'], ['南辕北辙', 'nányuán běizhé']], exp: '“循序渐进” nghĩa là làm tuần tự từng bước, đi từ dễ đến khó.' },
  { q: 'Chọn thành ngữ đúng nghĩa “một công đôi việc”:', sentence: '骑自行车上下班既能省钱又能锻炼身体，真是___。', ans: '一举两得', ansPy: 'yìjǔ liǎngdé', dists: [['得不偿失', 'débùchángshī'], ['两败俱伤', 'liǎngbài jùshāng'], ['无济于事', 'wújì yúshì']], exp: '“一举两得” (nhất cử lưỡng tiện) = làm một việc mà đạt được hai lợi ích cùng lúc.' },
  { q: 'Chọn thành ngữ đúng nghĩa “tôn trọng sự thật khách quan, không thổi phồng”:', sentence: '写项目复盘报告时要___，成绩和不足都应该如实说明。', ans: '实事求是', ansPy: 'shíshì qiúshì', dists: [['夸大其词', 'kuādà qící'], ['掩耳盗铃', 'yǎn\'ěr dàolíng'], ['自相矛盾', 'zìxiāng máodùn']], exp: '“实事求是” (thực sự cầu thị) = xuất phát từ thực tế, đánh giá trung thực.' },
  { q: 'Chọn thành ngữ phù hợp nhất với “chọn đúng phương pháp thì bỏ ít công mà đạt hiệu quả cao”:', sentence: '先梳理词根和部首再背单词，往往能达到___的效果。', ans: '事半功倍', ansPy: 'shìbàn gōngbèi', dists: [['事倍功半', 'shìbèi gōngbàn'], ['徒劳无功', 'túláo wúgōng'], ['弄巧成拙', 'nòngqiǎo chéngzhuō']], exp: '“事半功倍” = bỏ nửa công sức nhưng thu về hiệu quả gấp đôi.' },
  { q: 'Chọn thành ngữ mang nghĩa “giúp đỡ đúng lúc người khác gặp khó khăn nhất”:', sentence: '在公司资金最紧张的时候，老客户提前付清尾款，真是___。', ans: '雪中送炭', ansPy: 'xuězhōng sòngtàn', dists: [['锦上添花', 'jǐnshàng tiānhuā'], ['落井下石', 'luòjǐng xiàshí'], ['袖手旁观', 'xiùshǒu pángguān']], exp: '“雪中送炭” (tặng than giữa trời tuyết) = giúp đỡ kịp thời trong lúc khó khăn.' },
  { q: 'Chọn thành ngữ diễn tả “thích nghi linh hoạt theo điều kiện từng địa phương”:', sentence: '不同区域的消费习惯差异很大，营销方案必须___。', ans: '因地制宜', ansPy: 'yīndì zhìyí', dists: [['一成不变', 'yìchéng búbiàn'], ['生搬硬套', 'shēngbān yìngtào'], ['千篇一律', 'qiānpiān yílǜ']], exp: '“因地制宜” = căn cứ vào tình hình thực tế của từng địa phương để đưa ra cách làm phù hợp.' },
  { q: 'Chọn thành ngữ phù hợp nhất với “khiến người ta thấy mới mẻ, ấn tượng hẳn lên”:', sentence: '新版界面去掉了繁杂装饰，整体排版让人___。', ans: '耳目一新', ansPy: 'ěrmù yìxīn', dists: [['司空见惯', 'sīkōng jiànguàn'], ['索然无味', 'suǒrán wúwèi'], ['老生常谈', 'lǎoshēng chángtán']], exp: '“耳目一新” = mang lại cảm giác hoàn toàn mới mẻ, sáng sủa.' },
  { q: 'Chọn thành ngữ diễn tả “giữ vị trí vô cùng then chốt, có sức nặng quyết định”:', sentence: '稳定的物流网络在跨境贸易中起着___的作用。', ans: '举足轻重', ansPy: 'jǔzú qīngzhòng', dists: [['微不足道', 'wēibùzúdào'], ['可有可无', 'kěyǒu kěwú'], ['无足轻重', 'wúzú qīngzhòng']], exp: '“举足轻重” = chỉ vai trò trọng yếu, tác động lớn tới cục diện.' },
  { q: 'Chọn thành ngữ đúng nghĩa “làm quen tay, xử lý trôi chảy nhẹ nhàng”:', sentence: '熟悉了商务汉语的常用句式后，她和供应商沟通越来越___。', ans: '得心应手', ansPy: 'déxīn yìngshǒu', dists: [['手忙脚乱', 'shǒumáng jiǎoluàn'], ['束手无策', 'shùshǒu wúcè'], ['力不从心', 'lìbù cóngxīn']], exp: '“得心应手” = trong lòng nghĩ sao tay làm được vậy, xử lý cực kỳ thành thạo.' },
]);

// HSK 5-6: Sửa câu sai ngữ pháp (病句 chuẩn HSK 5-6 — logic & thực tế 100%)
const HW_BINGJU_BANK = Object.freeze([
  {
    q: 'Trong 4 câu sau, câu nào ĐÚNG ngữ pháp (không mắc lỗi 病句)?',
    sentence: 'Tìm câu không mắc lỗi thiếu chủ ngữ / lặp nghĩa / sai kết hợp từ:',
    ans: '通过这次培训，大家的沟通效率提高了很多。',
    dists: [
      '通过这次培训，使大家的沟通效率提高了很多。',
      '我们要尽量避免今后不再出现类似的失误。',
      '参加这次交流会的大约有五十个人左右。',
    ],
    exp: 'Câu đúng là “通过这次培训，大家的沟通效率提高了很多。”. Ba câu sai lần lượt mắc lỗi: “通过…使…” làm mất chủ ngữ; “避免不再…” phủ định kép sai nghĩa; “大约…左右” thừa chữ lặp nghĩa ước lượng.',
  },
  {
    q: 'Chọn câu ĐÚNG ngữ pháp tiếng Trung (tránh lỗi 病句 thường gặp ở HSK 6):',
    sentence: 'Phân biệt kết hợp động từ – tân ngữ và logic vế câu:',
    ans: '这份新方案不仅降低了成本，而且缩短了交货周期。',
    dists: [
      '这份新方案不仅降低了成本，而且提高了交货周期。',
      '能否按时完成项目，关键在于团队认真配合。',
      '因为天气突然变冷的原因，活动改在室内举行。',
    ],
    exp: '“缩短交货周期” (rút ngắn chu kỳ giao hàng) mới chuẩn kết hợp từ; “提高周期” sai kết hợp, “能否…在于认真配合” lệch 2 mặt vs 1 mặt, “因为…的原因” bị lặp cấu trúc nguyên nhân.',
  },
  {
    q: 'Chọn câu diễn đạt mạch lạc, KHÔNG mắc lỗi 病句:',
    sentence: 'Kiểm tra lỗi lặp từ và sai trật tự định ngữ:',
    ans: '他在会议上提出了一项非常实用的改进建议。',
    dists: [
      '他在会议上提出了一项非常实用改进的建议。',
      '为了防止类似的问题不再发生，我们修订了流程。',
      '这本书的作者是由一位年轻的语言学家写的。',
    ],
    exp: '“非常实用的改进建议” đúng trật tự định ngữ. Các câu còn lại mắc lỗi: “防止…不再” phủ định kép thừa; “作者是由…写的” lẫn hai khung câu (句式杂糅).',
  },
  {
    q: 'Chọn câu viết CHUẨN ngữ pháp nhất trong 4 phương án dưới đây:',
    sentence: 'Kiểm tra quan hệ nhân quả và cấu trúc câu:',
    ans: '随着人工智能的发展，越来越多的人开始关注数字技能。',
    dists: [
      '随着人工智能的发展，使越来越多的人开始关注数字技能。',
      '她把桌子上所有的文件已经全部整理得很整齐了。',
      '我们听取并讨论了经理关于明年预算的发言意见。',
    ],
    exp: '“随着…使…” làm câu mất chủ ngữ; “已经” phải đứng trước “把” (已经把…); “发言意见” thừa nghĩa.',
  },
  {
    q: 'Chọn câu KHÔNG mắc lỗi ngữ pháp 病句:',
    sentence: 'Kiểm tra logic so sánh và lượng từ ước lượng:',
    ans: '今年春季的订单量比去年同期增长了近三成。',
    dists: [
      '今年春季的订单量比去年同期减少了近两倍。',
      '从这家工厂发货到港口，至少需要三天以上。',
      '经过仔细核对，我们及时发现了并纠正了账目错误。',
    ],
    exp: 'Tiếng Trung không dùng “减少 + 倍” (giảm dùng phần trăm/thành); “至少…以上” lặp nghĩa; “发现了并纠正了” thừa chữ “了” ở động từ đầu.',
  },
  {
    q: 'Chọn câu ĐÚNG ngữ pháp tiếng Trung:',
    sentence: 'Kiểm tra sự tương ứng hai vế (一面与两面):',
    ans: '产品质量是否过关，直接决定了品牌能否赢得长期口碑。',
    dists: [
      '产品质量是否过关，直接决定了品牌赢得长期口碑。',
      '他虽然来公司不到半年，但是却积累了丰富的工作经验。',
      '由于受到暴雨的影响下，航班不得不推迟起飞。',
    ],
    exp: '“是否过关” (2 mặt) tương ứng hoàn hảo với “能否赢得” (2 mặt). “但是却” lặp từ chuyển ý; “由于受到…的影响下” trộn lẫn cấu trúc.',
  },
  {
    q: 'Chọn câu diễn đạt CHUẨN xác, không bị lỗi kết hợp từ:',
    sentence: 'Kiểm tra động từ đi cùng tân ngữ:',
    ans: '多阅读原版报刊有助于拓宽视野、丰富词汇量。',
    dists: [
      '多阅读原版报刊有助于提高视野、增加水平。',
      '老师耐心地指出了我作文中存在的错别字和语法。',
      '大家对这位新同事的第一印象都觉得非常不错。',
    ],
    exp: '“拓宽视野” (mở rộng tầm nhìn) và “丰富词汇量” (làm giàu vốn từ) chuẩn kết hợp từ; không nói “提高视野/增加水平” hay “指出语法” (phải là 语法错误).',
  },
  {
    q: 'Chọn câu KHÔNG mắc lỗi 病句:',
    sentence: 'Kiểm tra cấu trúc bao hàm và phân loại:',
    ans: '这家书店不仅有中文教材，还有许多历史和科普读物。',
    dists: [
      '超市里摆满了苹果、香蕉、西瓜和新鲜水果。',
      '对于这件事的处理办法，大家基本上都完全同意。',
      '她每天坚持早起锻炼，身体比以前更越来越健康了。',
    ],
    exp: '“苹果、香蕉、西瓜和新鲜水果” mắc lỗi gộp chung tập con với tập cha; “基本上” và “完全” mâu thuẫn nhau; “更越来越” lặp phó từ mức độ.',
  },
]);

// HSK 5-6: Điền từ đoạn văn dài (2-3 câu liên kết)
const HW_CLOZE_PASSAGE_BANK = Object.freeze([
  {
    q: 'Đọc đoạn văn ngắn và chọn từ nối mạch hợp lý nhất điền vào chỗ trống:',
    sentence: '近年来，线上办公逐渐成为许多企业的常态。这种方式不仅节省了通勤时间，也提升了跨地区协作的灵活性。然而，如何___团队成员之间的凝聚力，依然是管理者需要思考的课题。',
    ans: '保持',
    ansPy: 'bǎochí',
    dists: [['发明', 'fāmíng'], ['取消', 'qǔxiāo'], ['拒绝', 'jùjué']],
    exp: '“保持凝聚力” (duy trì sự gắn kết của tập thể) khớp tuyệt đối với mạch văn nêu thách thức khi làm việc từ xa.',
  },
  {
    q: 'Đọc đoạn văn và chọn từ khớp ngữ cảnh kinh tế nhất:',
    sentence: '随着消费者环保意识的增强，简约、可循环使用的包装设计越来越受欢迎。不少品牌已经开始调整生产策略，试图在控制___的同时实现绿色转型。',
    ans: '成本',
    ansPy: 'chéngběn',
    dists: [['风景', 'fēngjǐng'], ['气候', 'qìhòu'], ['脾气', 'píqi']],
    exp: '“控制成本” (kiểm soát chi phí) là cụm cố định kinh doanh khớp chặt với bối cảnh chuyển đổi bao bì xanh.',
  },
  {
    q: 'Đọc đoạn văn và chọn động từ chuẩn nhất cho chỗ trống:',
    sentence: '一项好的公共服务，往往体现在细微之处。比如在地铁站增设多语种指引牌，看似只是小小改动，却能极大___外地游客的出行体验。',
    ans: '改善',
    ansPy: 'gǎishàn',
    dists: [['浪费', 'làngfèi'], ['推迟', 'tuīchí'], ['妨碍', 'fáng\'ài']],
    exp: '“改善出行体验” (cải thiện trải nghiệm đi lại) phù hợp với ý nghĩa tích cực của biển chỉ dẫn đa ngôn ngữ.',
  },
  {
    q: 'Đọc đoạn văn và chọn danh từ chính xác nhất:',
    sentence: '跨文化商务谈判中，语言流利固然重要，但理解对方的商业习惯同样关键。如果能提前了解当地的礼仪与沟通___，合作往往会事半功倍。',
    ans: '方式',
    ansPy: 'fāngshì',
    dists: [['重量', 'zhòngliàng'], ['温度', 'wēndù'], ['味道', 'wèidao']],
    exp: '“沟通方式” (cách thức giao tiếp) liên kết mượt với “商业习惯” và “礼仪”.',
  },
  {
    q: 'Đọc đoạn văn và chọn từ thích hợp điền vào chỗ trống:',
    sentence: '读书笔记并不是把原书内容一字不差地抄下来，而是用自己的话提炼核心观点。长期坚持这样做，不仅能加深理解，还能在写作时随时___灵感。',
    ans: '获得',
    ansPy: 'huòdé',
    dists: [['丢失', 'diūshī'], ['停止', 'tíngzhǐ'], ['怀疑', 'huáiyí']],
    exp: '“获得灵感” (có thêm nguồn cảm hứng) đi tự nhiên với vế trước “加深理解”.',
  },
  {
    q: 'Đọc đoạn văn và chọn từ chính xác nhất:',
    sentence: '在信息碎片化的时代，人们每天都会接触到海量资讯。学会筛选可靠来源、独立___信息真伪，已经成为现代人不可或缺的能力。',
    ans: '判断',
    ansPy: 'pànduàn',
    dists: [['修理', 'xiūlǐ'], ['搬运', 'bānyùn'], ['模仿', 'mófǎng']],
    exp: '“判断信息真伪” (phán đoán thật giả của thông tin) chuẩn ngữ nghĩa và văn phong báo chí HSK 5-6.',
  },
]);

// HSK 7-9: Văn viết / Thư diện ngữ (书面语)
const HW_SHUMIANYU_BANK = Object.freeze([
  { q: 'Chọn từ văn viết (书面语) chuẩn sắc thái nhất cho ngữ cảnh “Xét thấy thị trường biến động…”:', sentence: '___当前国际航运运力紧张，公司决定提前两周锁定舱位。', ans: '鉴于', ansPy: 'jiànyú', dists: [['反正', 'fǎnzhèng'], ['干脆', 'gāncuì'], ['好歹', 'hǎodǎi']], exp: '“鉴于” (xét thấy, căn cứ vào) là giới từ thư diện ngữ trang trọng mở đầu lý do cho quyết định ở vế sau.' },
  { q: 'Chọn từ 书面语 mang nghĩa “đang cấp thiết cần được giải quyết”:', sentence: '供应链数字化转型过程中，数据标准不统一的问题___解决。', ans: '亟待', ansPy: 'jídài', dists: [['顺便', 'shùnbiàn'], ['勉强', 'miǎnqiǎng'], ['稍微', 'shāowēi']], exp: '“亟待解决” là cụm văn viết chuẩn mực mang nghĩa “cấp bách cần được giải quyết ngay”.' },
  { q: 'Chọn động từ thư diện ngữ mang nghĩa “dành cho / thực hiện (sự hỗ trợ, phê duyệt)”:', sentence: '对于符合合规要求的重点创新项目，园区将___政策扶持。', ans: '予以', ansPy: 'yǔyǐ', dists: [['弄成', 'nòngchéng'], ['凑合', 'còuhe'], ['搭理', 'dāli']], exp: '“予以” đi trước danh từ/động từ hai âm tiết trang trọng (予以支持, 予以批准, 予以扶持).' },
  { q: 'Chọn liên từ 书面语 diễn tả mức độ mở rộng tăng tiến “thậm chí đến cả…”:', sentence: '这一技术突破不仅改变了制造业格局，___对整个服务业生态产生了深远影响。', ans: '乃至', ansPy: 'nǎizhì', dists: [['哪怕', 'nǎpà'], ['莫非', 'mòfēi'], ['何况', 'hékuàng']], exp: '“乃至” (cho đến, thậm chí tới cả) là liên từ văn viết biểu thị phạm vi mở rộng từ hẹp đến rộng.' },
  { q: 'Chọn cụm từ thư diện ngữ mang nghĩa “rất có giá trị / khá nổi bật”:', sentence: '这份行业调研报告数据翔实、论证严密，___参考价值。', ans: '颇具', ansPy: 'pōjù', dists: [['有点儿', 'yǒudiǎnr'], ['挺像', 'tǐngxiàng'], ['差不多', 'chàbuduō']], exp: '“颇具参考价值” (rất có giá trị tham khảo) đúng chuẩn văn phong học thuật và báo cáo HSK 7-9.' },
  { q: 'Chọn động từ văn viết mang nghĩa “đặt hết tâm sức hướng tới mục tiêu dài hạn”:', sentence: '该研究团队长期___于可再生能源存储技术的攻关。', ans: '致力', ansPy: 'zhìlì', dists: [['折腾', 'zhēteng'], ['瞎忙', 'xiāmáng'], ['应付', 'yìngfu']], exp: '“致力于……” (dốc sức cống hiến cho…) là cấu trúc thư diện ngữ kinh điển trong báo chí và văn bản chính thức.' },
  { q: 'Chọn động từ thư diện ngữ mang nghĩa “dựa vào nền tảng có sẵn để phát triển”:', sentence: '跨境企业正___智慧港口枢纽，打造更高效的区域分拨网络。', ans: '依托', ansPy: 'yītuō', dists: [['指望', 'zhǐwàng'], ['巴结', 'bājie'], ['凑巧', 'còuqiǎo']], exp: '“依托……” (dựa trên, lấy… làm điểm tựa) dùng cực chuẩn trong văn bản kinh tế – chiến lược.' },
  { q: 'Chọn động từ văn viết diễn tả “thực hành nhất quán một lý niệm / cam kết”:', sentence: '企业唯有在日常运营中切实___绿色低碳理念，方能赢得持久信赖。', ans: '践行', ansPy: 'jiànxíng', dists: [['溜达', 'liūda'], ['摆设', 'bǎishè'], ['敷衍', 'fūyǎn']], exp: '“践行理念” (thực thi bằng hành động thực tế một triết lý/cam kết) thuộc lớp từ 书面语 cao cấp.' },
]);

// HSK 7-9: Sắc thái ngữ nghĩa & Tu từ cao cấp
const HW_NUANCE_RHETORIC_BANK = Object.freeze([
  { q: 'Xác định biện pháp tu từ nổi bật trong câu văn nghị luận sau:', sentence: '如果说基础设施是城市运行的骨架，那么高效的公共治理便是滋养民生的血脉。', ans: '比喻（暗喻）', ansPy: 'bǐyù (ànyù)', dists: [['反问', 'fǎnwèn'], ['夸张', 'kuāzhāng'], ['双关', 'shuāngguān']], exp: 'Câu ví hạ tầng là “khung xương” (骨架), quản trị công là “mạch máu” (血脉) bằng từ nối 是/便是 — đây là phép ẩn dụ (暗喻).' },
  { q: 'Chọn từ diễn tả chính xác sắc thái “khen ngợi trang trọng” (褒义词) thay cho từ trung tính:', sentence: '面对复杂变局，管理层展现出的战略定力与前瞻视野令人___。', ans: '钦佩', ansPy: 'qīnpèi', dists: [['眼红', 'yǎnhóng'], ['嫉妒', 'jídù'], ['吹捧', 'chuīpěng']], exp: '“钦佩” mang sắc thái khâm phục trang trọng; “吹捧” là tâng bốc (贬义), còn “眼红/嫉妒” mang nghĩa ghen tị.' },
  { q: 'Nhận diện đúng hiệu quả của câu phản vấn (反问) sau trong văn nghị luận:', sentence: '若连最基本的契约精神都无法恪守，又何谈建立跨国长期互信呢？', ans: '强调“恪守契约精神”是跨国互信不可或缺的前提', ansPy: 'qiángdiào qiántí', dists: [['表示说话人对契约精神毫无了解', 'biǎoshì bù liǎojiě'], ['建议完全放弃跨国商业合作', 'jiànyì fàngqì'], ['单纯询问契约精神的定义', 'xúnwèn dìngyì']], exp: 'Câu hỏi tu từ “若……又何谈……呢？” dùng để khẳng định mạnh mẽ rằng giữ chữ tín là điều kiện tiên quyết không thể thiếu.' },
  { q: 'Chọn cặp từ tương phản làm nổi bật cấu trúc đối ngẫu (对比) chặt chẽ nhất:', sentence: '真正的长期主义从不追求一时的流量喧嚣，而是专注于产品价值的___。', ans: '沉淀', ansPy: 'chéndiàn', dists: [['挥霍', 'huīhuò'], ['浮躁', 'fúzào'], ['盲从', 'mángcóng']], exp: '“喧嚣” (ồn ào nhất thời) đối lập tinh tế với “沉淀” (lắng đọng, tích lũy chiều sâu giá trị).' },
  { q: 'Chọn phó từ diễn đạt sắc thái uyển chuyển nhưng kiên quyết trong đàm phán cấp cao:', sentence: '这一条款涉及核心合规底线，我方___难以作出让步。', ans: '实属', ansPy: 'shíshǔ', dists: [['胡乱', 'húluàn'], ['随便', 'suíbiàn'], ['白白', 'báibái']], exp: '“实属难以……” (quả thực rất khó…) là cách từ chối lịch thiệp nhưng dứt khoát trong văn phong ngoại giao và thương mại.' },
  { q: 'Nhận diện sắc thái nghĩa ẩn của câu văn sau:', sentence: '在技术迭代日益加速的今天，固守昨日的成功经验，往往会成为明日转型的绊脚石。', ans: '警示企业不能因循守旧，必须持续自我革新', ansPy: 'jǐngshì géxīn', dists: [['认为过去的经验完全没有任何价值', 'fǒudìng jīngyàn'], ['主张停止一切技术研发投入', 'tíngzhǐ yánfā'], ['说明转型过程不会遇到任何阻碍', 'wú zǔ\'ài']], exp: 'Câu dùng ẩn dụ “绊脚石” (hòn đá cản đường) để cảnh báo rằng bảo thủ bám víu thành công cũ sẽ cản trở đổi mới.' },
]);

// HSK 7-9: Thành ngữ & Điển tích chuyên sâu
const HW_IDIOM_ALLUSION_BANK = Object.freeze([
  { q: 'Chọn thành ngữ diễn tả “lo xa chuẩn bị trước khi rủi ro ập tới”:', sentence: '面对潜在的原材料价格波动，成熟企业都会提前建立多元货源，做到___。', ans: '未雨绸缪', ansPy: 'wèiyǔ chóumóu', dists: [['亡羊补牢', 'wángyáng bǔláo'], ['临渴掘井', 'línkě juéjǐng'], ['坐井观天', 'zuòjǐng guāntiān']], exp: '“未雨绸缪” (trời chưa mưa đã lo sửa mái nhà) nghĩa là chủ động phòng bị từ sớm; trái ngược với “临渴掘井” (nước đến chân mới nhảy).' },
  { q: 'Chọn thành ngữ mang nghĩa “một nét chấm phá quyết định làm cả tác phẩm/bài nói bừng sáng”:', sentence: '演讲结尾处的那段数据案例堪称___，瞬间点亮了全文主旨。', ans: '画龙点睛', ansPy: 'huàlóng diǎnjīng', dists: [['画蛇添足', 'huàshé tiānzú'], ['照本宣科', 'zhàoběn xuānkē'], ['老调重弹', 'lǎodiào chóngtán']], exp: 'Điển tích “画龙点睛” (vẽ rồng điểm mắt) chỉ chi tiết then chốt giúp toàn bài trở nên sống động và sắc bén.' },
  { q: 'Chọn thành ngữ diễn đạt “tích lũy bền bỉ lâu ngày rồi bứt phá mạnh mẽ”:', sentence: '十年磨一剑的研发投入，终于让这家科技企业迎来了___的收获期。', ans: '厚积薄发', ansPy: 'hòujī bófā', dists: [['急功近利', 'jígōng jìnlì'], ['昙花一现', 'tánhuā yíxiàn'], ['浅尝辄止', 'qiǎncháng zhézhǐ']], exp: '“厚积薄发” (tích sâu phát mạnh) tôn vinh nền tảng tích lũy dài hạn tạo nên thành quả vững bền.' },
  { q: 'Chọn thành ngữ mang nghĩa “hai yếu tố bổ trợ khiến nhau cùng nổi bật hơn”:', sentence: '传统工艺美学与现代智能制造___，为国货品牌注入了全新生命力。', ans: '相得益彰', ansPy: 'xiāngdé yìzhāng', dists: [['水火不容', 'shuǐhuǒ bùróng'], ['格格不入', 'gégé búrù'], ['背道而驰', 'bèidào érchí']], exp: '“相得益彰” = hai mặt kết hợp hài hòa khiến ưu điểm của cả hai cùng tỏa sáng.' },
  { q: 'Chọn thành ngữ mang nghĩa “tập hợp trí tuệ của tập thể để tìm giải pháp tối ưu”:', sentence: '在制定年度战略前，团队召开了多场跨部门研讨会，力求___。', ans: '集思广益', ansPy: 'jísī guǎngyì', dists: [['独断专行', 'dúduàn zhuānxíng'], ['闭门造车', 'bìmén zàochē'], ['一意孤行', 'yíyì gūxíng']], exp: '“集思广益” = lắng nghe ý kiến đa chiều của tập thể để mở rộng hiệu quả.' },
  { q: 'Chọn thành ngữ mang nghĩa “nhìn một dấu hiệu nhỏ đã dự báo được xu hướng lớn”:', sentence: '优秀的行业分析师总能从细微的消费数据变化中___，率先洞察市场拐点。', ans: '见微知著', ansPy: 'jiànwēi zhīzhù', dists: [['一叶障目', 'yíyè zhàngmù'], ['视而不见', 'shì\'érbújiàn'], ['盲人摸象', 'mángrén mōxiàng']], exp: '“见微知著” = từ manh mối nhỏ nhận ra xu thế phát triển lớn.' },
  { q: 'Chọn thành ngữ diễn tả “ngăn chặn mầm mống sai sót ngay từ lúc còn rất nhỏ”:', sentence: '完善的风控机制强调___，把合规隐患化解在萌芽阶段。', ans: '防微杜渐', ansPy: 'fángwēi dùjiàn', dists: [['放任自流', 'fàngrèn zìliú'], ['养虎遗患', 'yǎnghǔ yíhuàn'], ['掉以轻心', 'diàoyǐ qīngxīn']], exp: '“防微杜渐” = phòng ngừa ngay khi lỗi lầm mới chớm xuất hiện.' },
  { q: 'Chọn thành ngữ mang nghĩa “kết nối thông suốt nhiều mảng kiến thức thành hệ thống thống nhất”:', sentence: '只有将语言逻辑、文化语境与专业术语___，译文才能真正达到信达雅。', ans: '融会贯通', ansPy: 'rónghuì guàntōng', dists: [['生吞活剥', 'shēngtūn huóbō'], ['断章取义', 'duànzhāng qǔyì'], ['囫囵吞枣', 'húlún tūnzǎo']], exp: '“融会贯通” = nắm thấu đáo và xâu chuỗi linh hoạt nhiều mảng kiến thức với nhau.' },
]);

const HW_MEANING_SENTENCE_FRAMES_BASIC = Object.freeze([
  (w, py) => `今天我们学习“${w.hanzi}”${py ? ` (${py})` : ''}。 {{py:Jīntiān wǒmen xuéxí "${py || w.hanzi}".}}`,
  (w, py) => `请听一听并读出“${w.hanzi}”${py ? ` (${py})` : ''}。 {{py:Qǐng tīng yi tīng bìng dú chū "${py || w.hanzi}".}}`,
  (w, py) => `你会用“${w.hanzi}”${py ? ` (${py})` : ''}说一句简单的话吗？ {{py:Nǐ huì yòng "${py || w.hanzi}" shuō yí jù jiǎndān de huà ma?}}`,
  (w, py) => `这是一个常用的基础词：“${w.hanzi}”${py ? ` (${py})` : ''}。 {{py:Zhè shì yí gè chángyòng de jīchǔ cí.}}`,
]);

const HW_MEANING_SENTENCE_FRAMES = Object.freeze([
  (w) => `我们在日常对话中经常会用到“${w.hanzi}”。`,
  (w) => `准确理解“${w.hanzi}”的意思，能让中文表达更自然。`,
  (w) => `这段对话里反复出现了关键词“${w.hanzi}”。`,
  (w) => `试着用“${w.hanzi}”造一句贴近生活的中文句子。`,
]);

function buildHwFillBlankPrompt(w, m, py, slotIdx, forceShowPinyin = false) {
  const group = classifyHwWordGroup(w);
  const byGroup = {
    person: [
      { cn: `昨天在学校活动上，我认识了一位热情的______。`, py: `Zuótiān zài xuéxiào huódòng shàng, wǒ rènshi le yí wèi rèqíng de ______.`, vi: `Hôm qua ở buổi giao lưu trường học, tôi quen một ${m} rất nhiệt tình.` },
      { cn: `这位______做事特别细心，大家都很喜欢和他交流。`, py: `Zhè wèi ______ zuòshì tèbié xìxīn, dàjiā dōu hěn xǐhuan hé tā jiāoliú.`, vi: `${m.charAt(0).toUpperCase() + m.slice(1)} này làm việc cực kỳ chu đáo, ai cũng quý.` },
      { cn: `遇到难题时，我常向那位有经验的______请教。`, py: `Yùdào nántí shí, wǒ cháng xiàng nà wèi yǒu jīngyàn de ______ qǐngjiào.`, vi: `Lúc gặp việc khó, tôi hay hỏi kinh nghiệm từ ${m} lâu năm ấy.` },
      { cn: `周末我打算约几位______一起喝茶聊天。`, py: `Zhōumò wǒ dǎsuàn yuē jǐ wèi ______ yìqǐ hēchá liáotiān.`, vi: `Cuối tuần tôi định hẹn mấy ${m} đi uống trà trò chuyện.` },
    ],
    place: [
      { cn: `我家附近的那个______环境安静，交通也很方便。`, py: `Wǒ jiā fùjìn de nàge ______ huánjìng ānjìng, jiāotōng yě hěn fāngbiàn.`, vi: `${m.charAt(0).toUpperCase() + m.slice(1)} gần nhà tôi vừa yên tĩnh vừa tiện đi lại.` },
      { cn: `明天下午我打算顺路去______办一点事。`, py: `Míngtiān xiàwǔ wǒ dǎsuàn shùnlù qù ______ bàn yìdiǎn shì.`, vi: `Chiều mai tôi định tiện đường ghé ${m} giải quyết chút việc.` },
      { cn: `请问从地铁站走到那个______大概需要几分钟？`, py: `Qǐngwèn cóng dìtiězhàn zǒudào nàge ______ dàgài xūyào jǐ fēnzhōng?`, vi: `Cho hỏi đi bộ từ ga tàu điện tới ${m} kia mất khoảng mấy phút?` },
      { cn: `我们约定下午两点在______门口碰面。`, py: `Wǒmen yuēdìng xiàwǔ liǎng diǎn zài ______ ménkǒu pèngmiàn.`, vi: `Chúng tôi hẹn gặp nhau lúc 2 giờ chiều trước cổng ${m}.` },
    ],
    food: [
      { cn: `这家小店的______味道特别地道，朋友都很爱吃。`, py: `Zhè jiā xiǎodiàn de ______ wèidao tèbié dìdào, péngyou dōu hěn ài chī.`, vi: `${m.charAt(0).toUpperCase() + m.slice(1)} ở quán nhỏ này ngon chuẩn vị lắm, bạn bè ai cũng thích.` },
      { cn: `下班回家的路上，我顺便买了一些新鲜的______。`, py: `Xiàbān huíjiā de lùshang, wǒ shùnbiàn mǎi le yìxiē xīnxiān de ______.`, vi: `Trên đường tan làm về nhà, tôi tiện ghé mua ít ${m} tươi.` },
      { cn: `周末和朋友聚餐，大家先点了一份招牌______。`, py: `Zhōumò hé péngyou jùcān, dàjiā xiān diǎn le yí fèn zhāopái ______.`, vi: `Cuối tuần đi ăn cùng bạn, cả nhóm gọi ngay một phần ${m} đặc sản.` },
      { cn: `你平时喜欢喝或者吃______吗？`, py: `Nǐ píngshí xǐhuan hē huòzhě chī ______ ma?`, vi: `Bình thường bạn có thích ${m} không?` },
    ],
    body: [
      { cn: `工作再忙也要按时休息，好好照顾自己的______。`, py: `Gōngzuò zài máng yě yào ànshí xiūxi, hǎohǎo zhàogù zìjǐ de ______.`, vi: `Công việc bận mấy cũng nhớ nghỉ ngơi đúng giờ, giữ gìn ${m} cẩn thận.` },
      { cn: `昨晚吹了点冷风，今天起床觉得______不太舒服。`, py: `Zuówǎn chuī le diǎn lěngfēng, jīntiān qǐchuáng juéde ______ bú tài shūfu.`, vi: `Tối qua dính gió lạnh nên sáng nay ngủ dậy thấy ${m} hơi khó chịu.` },
      { cn: `坚持每天散步半小时，对保护______非常有帮助。`, py: `Jiānchí měitiān sànbù bàn xiǎoshí, duì bǎohù ______ fēicháng yǒu bāngzhù.`, vi: `Kiên trì đi bộ nửa tiếng mỗi ngày rất tốt để bảo vệ ${m}.` },
      { cn: `医生提醒大家冬天出门注意保暖，别让______受凉。`, py: `Yīshēng tíxǐng dàjiā dōngtiān chūmén zhùyì bǎonuǎn, bié ràng ______ shòuliáng.`, vi: `Bác sĩ dặn mùa đông ra ngoài nhớ giữ ấm, đừng để lạnh ${m}.` },
    ],
    goods: [
      { cn: `开会前，请帮我核对一下桌上的______。`, py: `Kāihuì qián, qǐng bāng wǒ héduì yíxià zhuō shàng de ______.`, vi: `Trước giờ họp, nhờ bạn đối chiếu lại ${m} trên bàn giúp tôi.` },
      { cn: `新换的这个______既轻便又实用，大家都很满意。`, py: `Xīn huàn de zhège ______ jì qīngbiàn yòu shíyòng, dàjiā dōu hěn mǎnyì.`, vi: `${m.charAt(0).toUpperCase() + m.slice(1)} mới đổi này vừa gọn nhẹ vừa tiện dụng, ai cũng ưng.` },
      { cn: `用完______记得放回原位，下次找起来才方便。`, py: `Yòngwán ______ jìde fànghuí yuánwèi, xiàcì zhǎo qǐlái cái fāngbiàn.`, vi: `Dùng xong ${m} nhớ cất về chỗ cũ để lần sau dễ tìm.` },
      { cn: `昨天下午同事已经把最新的______发到我手里了。`, py: `Zuótiān xiàwǔ tóngshì yǐjīng bǎ zuìxīn de ______ fādào wǒ shǒulǐ le.`, vi: `Chiều qua đồng nghiệp đã chuyển ${m} mới nhất cho tôi rồi.` },
    ],
    verb: [
      { cn: `明天上午我们打算一起认真______一下。`, py: `Míngtiān shàngwǔ wǒmen dǎsuàn yìqǐ rènzhēn ______ yíxià.`, vi: `Sáng mai chúng tôi dự định cùng nhau nghiêm túc ${m} một chút.` },
      { cn: `经过这段时间的练习，她现在______得比以前熟练多了。`, py: `Jīngguò zhè duàn shíjiān de liànxí, tā xiànzài ______ de bǐ yǐqián shúliàn duō le.`, vi: `Sau đợt luyện tập vừa rồi, giờ cô ấy ${m} thành thạo hơn trước nhiều.` },
      { cn: `如果提前______清楚，后面的工作就会顺利很多。`, py: `Rúguǒ tíqián ______ qīngchu, hòumiàn de gōngzuò jiù huì shùnlì hěn duō.`, vi: `Nếu ${m} rõ ràng từ sớm thì công việc phía sau sẽ trôi chảy hơn hẳn.` },
      { cn: `这件事我们已经顺利______完了，大家不用担心。`, py: `Zhè jiàn shì wǒmen yǐjīng shùnlì ______ wán le, dàjiā búyòng dānxīn.`, vi: `Việc này tụi mình đã ${m} xong xuôi cả rồi, mọi người yên tâm nhé.` },
    ],
    adj: [
      { cn: `大家觉得这个新方案非常______，一致同意采用。`, py: `Dàjiā juéde zhège xīn fāng'àn fēicháng ______, yízhì tóngyì cǎiyòng.`, vi: `Mọi người thấy phương án mới này rất ${m} nên đồng ý áp dụng ngay.` },
      { cn: `经过调整之后，整体情况变得越来越______了。`, py: `Jīngguò tiáozhěng zhīhòu, zhěngtǐ qíngkuàng biànde yuèláiyuè ______ le.`, vi: `Sau khi điều chỉnh, tình hình chung ngày càng ${m} hơn hẳn.` },
      { cn: `今天的氛围既轻松又______，大家都聊得很开心。`, py: `Jīntiān de fēnwéi jì qīngsōng yòu ______, dàjiā dōu liáo de hěn kāixīn.`, vi: `Không khí hôm nay vừa thoải mái vừa ${m}, ai cũng trò chuyện vui vẻ.` },
      { cn: `目前的准备还不够______，我们再完善一下细节吧。`, py: `Mùqián de zhǔnbèi hái búgòu ______, wǒmen zài wánshàn yíxià xìjié ba.`, vi: `Khâu chuẩn bị hiện tại vẫn chưa đủ ${m}, tụi mình trau chuốt thêm nhé.` },
    ],
    abstract: [
      { cn: `在日常工作和生活里，大家越来越重视______。`, py: `Zài rìcháng gōngzuò hé shēnghuó lǐ, dàjiā yuèláiyuè zhòngshì ______.`, vi: `Trong công việc và đời sống hằng ngày, mọi người ngày càng coi trọng ${m}.` },
      { cn: `昨天的讨论会上，同事们重点聊到了关于______的看法。`, py: `Zuótiān de tǎolùnhuì shàng, tóngshìmen zhòngdiǎn liáodào le guānyú ______ de kànfǎ.`, vi: `Trong buổi thảo luận hôm qua, đồng nghiệp bàn rất kỹ quan điểm về ${m}.` },
      { cn: `只要平时多留心______，做决定就会更有把握。`, py: `Zhǐyào píngshí duō liúxīn ______, zuò juédìng jiù huì gèng yǒu bǎwò.`, vi: `Chỉ cần hằng ngày để tâm tới ${m}, lúc ra quyết định sẽ vững vàng hơn nhiều.` },
      { cn: `读完这篇文章后，我对______有了更深入的认识。`, py: `Dúwán zhè piān wénzhāng hòu, wǒ duì ______ yǒu le gèng shēnrù de rènshi.`, vi: `Đọc xong bài viết này, tôi hiểu sâu hơn hẳn về ${m}.` },
    ],
  };
  const pool = byGroup[group] || byGroup.abstract;
  const item = pool[slotIdx % pool.length];
  return forceShowPinyin
    ? { cn: item.cn, py: item.py, vi: item.vi }
    : { cn: item.cn, py: '', vi: item.vi };
}

function buildHwViToZhTask(w, m, py, slotIdx, band = 'hsk3-4') {
  const group = classifyHwWordGroup(w);
  const h = w.hanzi;
  const capM = m.charAt(0).toUpperCase() + m.slice(1);

  if (band === 'hsk1-2') {
    const simpleByGroup = {
      person: [
        { vi: `Tôi rất thích trò chuyện cùng ${m} vào cuối tuần.`, cn: `周末我很喜欢和${h}聊天。`, py: `Zhōumò wǒ hěn xǐhuan hé ${py} liáotiān.`, note: 'Cấu trúc “和 + Ai + Động từ” (làm gì cùng ai), trạng ngữ thời gian 周末 đặt đầu câu.' },
        { vi: `${capM} kia là người bạn mới quen của tôi ở trường.`, cn: `那位${h}是我在学校新认识的朋友。`, py: `Nà wèi ${py} shì wǒ zài xuéxiào xīn rènshi de péngyou.`, note: 'Lượng từ trang trọng “位” {{py:(wèi)}} dùng cho người; định ngữ đứng trước “的”.' },
        { vi: `Sáng nay tôi gặp ${m} ở gần nhà.`, cn: `今天上午我在家附近见到了${h}。`, py: `Jīntiān shàngwǔ wǒ zài jiā fùjìn jiàndào le ${py}.`, note: 'Trật tự câu ngắn chuẩn: Thời gian → Chủ ngữ → Nơi chốn → Động từ + Tân ngữ.' },
        { vi: `Ngày mai tôi và ${m} sẽ đi ăn cơm cùng nhau.`, cn: `明天我和${h}一起去吃饭。`, py: `Míngtiān wǒ hé ${py} yìqǐ qù chīfàn.`, note: 'Cụm “一起” {{py:(yìqǐ)}} luôn đứng ngay trước động từ “去吃饭”.' },
      ],
      place: [
        { vi: `Cuối tuần tôi thường đi ${m} cùng bạn bè.`, cn: `周末我常和朋友一起去${h}。`, py: `Zhōumò wǒ cháng hé péngyou yìqǐ qù ${py}.`, note: 'Cấu trúc S + Thời gian/Tần suất + Động từ 去 + Địa điểm.' },
        { vi: `Xin hỏi ${m} có cách đây xa không?`, cn: `请问，${h}离这儿远吗？`, py: `Qǐngwèn, ${py} lí zhèr yuǎn ma?`, note: 'Mẫu câu hỏi khoảng cách chuẩn HSK 1-2: “A 离 B 远吗？”.' },
        { vi: `${capM} gần nhà tôi vừa sạch sẽ vừa yên tĩnh.`, cn: `我家附近的${h}又干净又安静。`, py: `Wǒ jiā fùjìn de ${py} yòu gānjìng yòu ānjìng.`, note: 'Mẫu “又……又……” nối hai tính từ song song rất hay dùng hằng ngày.' },
        { vi: `Chiều nay tôi muốn ghé qua ${m} một lát.`, cn: `今天下午我想去${h}看看。`, py: `Jīntiān xiàwǔ wǒ xiǎng qù ${py} kànkan.`, note: 'Động từ lặp lại “看看” mang sắc thái nhẹ nhàng “xem qua một chút”.' },
      ],
      food: [
        { vi: `Hôm nay tôi muốn mua một ít ${m} tươi.`, cn: `今天我想买一点儿新鲜的${h}。`, py: `Jīntiān wǒ xiǎng mǎi yìdiǎnr xīnxiān de ${py}.`, note: '“想 + Động từ” biểu thị mong muốn; tính từ 新鲜 đứng trước 的 + Danh từ.' },
        { vi: `${capM} ở quán này ngon lắm, bạn thử xem!`, cn: `这家店的${h}很好吃，你尝尝！`, py: `Zhè jiā diàn de ${py} hěn hǎochī, nǐ chángchang!`, note: 'Tính từ 好吃 thường đi cùng phó từ 很; “尝尝” = nếm thử nhé.' },
        { vi: `Buổi sáng tôi rất thích dùng ${m}.`, cn: `早上我很喜欢吃${h}。`, py: `Zǎoshang wǒ hěn xǐhuan chī ${py}.`, note: 'Câu ngắn S+V+O chuẩn HSK 1-2, đặt thời gian 早上 lên đầu câu.' },
        { vi: `Bình thường bạn có thích ${m} không?`, cn: `你平时喜欢${h}吗？`, py: `Nǐ píngshí xǐhuan ${py} ma?`, note: 'Câu hỏi Có/Không thêm trợ từ nghi vấn “吗” ở cuối câu.' },
      ],
      goods: [
        { vi: `Cái ${m} mới mua này dùng rất tiện.`, cn: `新买的这个${h}很好用。`, py: `Xīn mǎi de zhège ${py} hěn hǎoyòng.`, note: 'Định ngữ “新买的” đứng trước “这个 + Danh từ”.' },
        { vi: `Tôi để ${m} ngay trên bàn trong phòng.`, cn: `我把${h}放在房间的桌上了。`, py: `Wǒ bǎ ${py} fàng zài fángjiān de zhuō shàng le.`, note: 'Mẫu câu ngắn chỉ vị trí: “把 + Vật + 放在 + Vị trí”.' },
        { vi: `Chiều mai tôi định đi cửa hàng mua một cái ${m}.`, cn: `明天下午我打算去商店买一个${h}。`, py: `Míngtiān xiàwǔ wǒ dǎsuàn qù shāngdiàn mǎi yí gè ${py}.`, note: '“打算 + Động từ” = dự định làm gì.' },
        { vi: `Bạn thấy kiểu ${m} này thế nào?`, cn: `你觉得这个${h}怎么样？`, py: `Nǐ juéde zhège ${py} zěnmeyàng?`, note: 'Mẫu hỏi ý kiến cực thông dụng: “你觉得……怎么样？”.' },
      ],
      verb: [
        { vi: `Mỗi ngày tôi đều dành 30 phút để ${m}.`, cn: `我每天都花三十分钟${h}。`, py: `Wǒ měitiān dōu huā sānshí fēnzhōng ${py}.`, note: 'Cấu trúc “花 + Thời gian + Động từ” (dành bao nhiêu thời gian làm gì).' },
        { vi: `Tối nay bạn có rảnh cùng tôi ${m} không?`, cn: `今天晚上你有空和我一起${h}吗？`, py: `Jīntiān wǎnshang nǐ yǒukòng hé wǒ yìqǐ ${py} ma?`, note: '“有空” {{py:(yǒukòng)}} nghĩa là có thời gian rảnh.' },
        { vi: `Cô ấy rất thích ${m} cùng bạn bè.`, cn: `她很喜欢和朋友一起${h}。`, py: `Tā hěn xǐhuan hé péngyou yìqǐ ${py}.`, note: 'Cụm “和朋友一起” luôn đứng TRƯỚC động từ chính.' },
        { vi: `Hôm qua tôi đã ${m} xong sớm rồi.`, cn: `昨天我早就${h}完了。`, py: `Zuótiān wǒ zǎo jiù ${py} wán le.`, note: 'Bổ ngữ kết quả “完” + “了” biểu thị việc đã hoàn tất.' },
      ],
      adj: [
        { vi: `Hôm nay mọi người ai cũng thấy rất ${m}.`, cn: `今天大家都很${h}。`, py: `Jīntiān dàjiā dōu hěn ${py}.`, note: 'Tính từ làm vị ngữ trong tiếng Trung đi kèm phó từ mức độ 很.' },
        { vi: `Cách làm này ngày càng ${m} hơn rồi.`, cn: `这个办法越来越${h}了。`, py: `Zhège bànfǎ yuèláiyuè ${py} le.`, note: 'Mẫu “越来越 + Tính từ + 了” = ngày càng… hơn rồi.' },
        { vi: `Bạn thấy căn phòng này có ${m} không?`, cn: `你觉得这个房间${h}吗？`, py: `Nǐ juéde zhège fángjiān ${py} ma?`, note: 'Câu hỏi cảm nhận ngắn gọn chuẩn HSK 1-2.' },
        { vi: `Nơi này không chỉ đẹp mà còn rất ${m}.`, cn: `这里不但好看，而且很${h}。`, py: `Zhèlǐ búdàn hǎokàn, érqiě hěn ${py}.`, note: 'Cặp “不但……而且……” nối hai ưu điểm tự nhiên.' },
      ],
      abstract: [
        { vi: `Hôm nay tôi mới học thêm từ "${m}" trên lớp.`, cn: `今天我在课堂上新学了“${h}”。`, py: `Jīntiān wǒ zài kètáng shàng xīn xué le "${py}".`, note: 'Trạng ngữ thời gian (今天) + nơi chốn (在课堂上) đứng trước động từ 学.' },
        { vi: `Cuối tuần tôi thường ôn lại những câu có "${m}".`, cn: `周末我常复习有关“${h}”的句子。`, py: `Zhōumò wǒ cháng fùxí yǒuguān "${py}" de jùzi.`, note: 'Cụm định ngữ “有关……的” đặt trước danh từ 句子.' },
        { vi: `Bạn có biết "${m}" nói bằng tiếng Trung thế nào không?`, cn: `你知道“${h}”用中文怎么说吗？`, py: `Nǐ zhīdào "${py}" yòng Zhōngwén zěnme shuō ma?`, note: 'Mẫu câu hỏi cực thực tế khi giao tiếp: “……用中文怎么说？”.' },
        { vi: `Tôi đã ghi "${m}" vào sổ tay để nhớ lâu hơn.`, cn: `我把“${h}”记在笔记本里了。`, py: `Wǒ bǎ "${py}" jì zài bǐjìběn lǐ le.`, note: 'Câu chữ 把 ngắn gọn: “我把 X 记在笔记本里了”.' },
      ],
    };
    const pool = simpleByGroup[group] || simpleByGroup.abstract;
    const item = pool[slotIdx % pool.length];
    return {
      vietnamese_prompt: item.vi,
      hint_pinyin: item.py,
      reference_cn: item.cn,
      reference_pinyin: item.py,
      grammar_note_vi: item.note,
    };
  }

  // HSK 3-4 / 5-6 / 7-9: Rich semantic-coherent workplace, journalism & formal frames
  const advancedByGroup = {
    person: [
      { vi: `Trong cuộc họp sáng nay, chúng tôi đã trao đổi rất kỹ với ${m} về kế hoạch quý tới.`, cn: `今天上午在会议上，我们和${h}深入交流了下个季度的计划。`, py: `Jīntiān shàngwǔ zài huìyì shàng, wǒmen hé ${py} shēnrù jiāoliú le xià gè jìdù de jìhuà.`, note: 'Trật tự chuẩn: Thời gian + Địa điểm + Chủ ngữ + 和 + Đối tượng + Động từ.' },
      { vi: `Dù lịch trình khá dày, ${m} ấy vẫn luôn phản hồi rất nhanh và chu đáo.`, cn: `虽然日程很满，但是那位${h}依然回复得非常及时周到。`, py: `Suīrán rìchéng hěn mǎn, dànshì nà wèi ${py} yīrán huífù de fēicháng jíshí zhōudào.`, note: 'Kết hợp cặp liên từ “虽然……但是……” với bổ ngữ trạng thái “回复得……”.' },
      { vi: `Nếu cần tìm hiểu thêm tình hình thực tế, bạn cứ liên hệ trực tiếp với ${m} phụ trách khu vực này.`, cn: `如果想了解实际情况，你可以直接联系负责这一块的${h}。`, py: `Rúguǒ xiǎng liǎojiě shíjì qíngkuàng, nǐ kěyǐ zhíjiē liánxì fùzé zhè yí kuài de ${py}.`, note: 'Cấu trúc điều kiện “如果……，可以……” và định ngữ dài đặt trước 的.' },
      { vi: `Nhờ hợp tác ăn ý với ${m} lâu năm, tiến độ dự án đợt này trôi chảy hơn hẳn.`, cn: `因为和资深${h}配合得很默契，这次项目的进度顺利多了。`, py: `Yīnwèi hé zīshēn ${py} pèihé de hěn mòqì, zhè cì xiàngmù de jìndù shùnlì duō le.`, note: 'Mẫu “因为……” mở đầu nguyên nhân; “顺利多了” = suôn sẻ hơn hẳn.' },
    ],
    place: [
      { vi: `Trước khi sang khảo sát ${m}, nhóm chúng tôi đã chuẩn bị sẵn danh sách câu hỏi cần trao đổi.`, cn: `去${h}实地考察之前，我们团队已经列好了沟通清单。`, py: `Qù ${py} shídì kǎochá zhīqián, wǒmen tuánduì yǐjīng lièhǎo le gōutōng qīngdān.`, note: 'Cụm mốc thời gian “……之前” đặt ở vế đầu trước hành động đã hoàn tất “已经列好了”.' },
      { vi: `So với năm ngoái, khu vực quanh ${m} năm nay nhộn nhịp và thuận tiện đi lại hơn nhiều.`, cn: `跟去年比，今年${h}周边不仅更热闹，而且交通也方便多了。`, py: `Gēn qùnián bǐ, jīnnián ${py} zhōubiān bùjǐn gèng rènao, érqiě jiāotōng yě fāngbiàn duō le.`, note: 'Kết hợp câu so sánh “跟……比” với cặp liên từ tăng tiến “不仅……而且……”.' },
      { vi: `Nếu có dịp đi công tác ngang qua đó, tôi rất muốn ghé thăm ${m} nổi tiếng này.`, cn: `以后出差路过那里的话，我真想顺便去参观一下这座著名的${h}。`, py: `Yǐhòu chūchāi lùguò nàlǐ de huà, wǒ zhēn xiǎng shùnbiàn qù cānguān yíxià zhè zuò zhùmíng de ${py}.`, note: 'Cấu trúc giả thiết khẩu ngữ trang nhã “……的话” = nếu… thì.' },
      { vi: `Chỉ cần xuất phát sớm hơn 15 phút là chúng ta sẽ tới ${m} trước giờ hẹn.`, cn: `只要提前十五分钟出发，我们就能在约定时间前到达${h}。`, py: `Zhǐyào tíqián shíwǔ fēnzhōng chūfā, wǒmen jiù néng zài yuēdìng shíjiān qián dàodá ${py}.`, note: 'Cặp điều kiện đủ “只要……就……” đi cùng mốc thời gian “在……前”.' },
    ],
    food: [
      { vi: `Mỗi lần tiếp đãi đối tác phương xa, công ty thường mời họ thưởng thức món ${m} đặc trưng của địa phương.`, cn: `每次招待远道而来的合作伙伴，公司都会请他们品尝当地特色${h}。`, py: `Měicì zhāodài yuǎndào\'érlái de hézuò huǒbàn, gōngsī dōu huì qǐng tāmen pǐncháng dāngdì tèsè ${py}.`, note: 'Mẫu “每次……都……” diễn tả thói quen lặp lại đều đặn.' },
      { vi: `Không chỉ giữ nguyên hương vị truyền thống, ${m} ở đây còn được trình bày rất tinh tế.`, cn: `这里的${h}不仅保留了传统风味，而且摆盘也非常精致。`, py: `Zhèlǐ de ${py} bùjǐn bǎoliú le chuántǒng fēngwèi, érqiě bǎipán yě fēicháng jīngzhì.`, note: 'Cặp liên từ “不仅……而且……” làm nổi bật hai điểm cộng.' },
      { vi: `Hôm qua đi dạo phố cổ, chúng tôi tình cờ tìm được một quán ${m} cực kỳ đông khách.`, cn: `昨天逛老街的时候，我们偶然发现了一家生意特别红火的${h}店。`, py: `Zuótiān guàng lǎojiē de shíhou, wǒmen ǒurán fāxiàn le yì jiā shēngyi tèbié hónghuo de ${py} diàn.`, note: 'Cụm “……的时候” chỉ bối cảnh thời gian; lượng từ “家” dùng cho cửa quán.' },
      { vi: `Bạn có nhớ quán ${m} lần trước hai đứa mình ghé ở Hàng Châu không?`, cn: `你还记得上次我们在杭州去过的那家${h}店吗？`, py: `Nǐ hái jìde shàngcì wǒmen zài Hángzhōu qùguò de nà jiā ${py} diàn ma?`, note: 'Trợ từ “过” biểu thị trải nghiệm đã từng đi qua.' },
    ],
    body: [
      { vi: `Dù dự án đang vào giai đoạn nước rút, bạn cũng đừng quên nghỉ ngơi để giữ gìn ${m}.`, cn: `虽然项目正处在冲刺阶段，但是你也别忘了按时休息、照顾好${h}。`, py: `Suīrán xiàngmù zhèng chǔzài chōngcì jiēduàn, dànshì nǐ yě bié wàng le ànshí xiūxi, zhàogù hǎo ${py}.`, note: 'Cặp “虽然……但是……” kèm bổ ngữ kết quả “照顾好”.' },
      { vi: `Sau ba tháng duy trì thói quen chạy bộ buổi sáng, tôi cảm thấy ${m} khỏe khoắn hơn hẳn.`, cn: `坚持晨跑三个月以后，我明显感觉${h}比以前轻松有活力多了。`, py: `Jiānchí chénpǎo sān gè yuè yǐhòu, wǒ míngxiǎn gǎnjué ${py} bǐ yǐqián qīngsōng yǒu huólì duō le.`, note: 'So sánh “比以前……多了” không dùng kèm phó từ “很”.' },
      { vi: `Bác sĩ khuyên những người hay ngồi máy tính nên đứng dậy vận động để giảm mỏi cho ${m}.`, cn: `医生建议经常用电脑的人定时起身活动，减轻${h}的负担。`, py: `Yīshēng jiànyì jīngcháng yòng diànnǎo de rén dìngshí qǐshēn huódòng, jiǎnqīng ${py} de fùdān.`, note: 'Cấu trúc “建议 + Đối tượng + Hành động” tự nhiên trong văn viết.' },
      { vi: `Nếu thấy ${m} khó chịu kéo dài, bạn nên đi kiểm tra sớm cho yên tâm.`, cn: `如果${h}一直觉得不舒服，最好早点去检查一下才放心。`, py: `Rúguǒ ${py} yìzhí juéde bù shūfu, zuìhǎo zǎodiǎn qù jiǎnchá yíxià cái fàngxīn.`, note: 'Mẫu “如果……，最好……才……” đưa lời khuyên chân thành.' },
    ],
    goods: [
      { vi: `Trước khi chốt đơn số lượng lớn, chúng tôi luôn kiểm tra kỹ chất lượng của ${m}.`, cn: `在正式批量下单之前，我们都会仔细检验${h}的质量。`, py: `Zài zhèngshì pīliàng xiàdān zhīqián, wǒmen dōu huì zǐxì jiǎnyàn ${py} de zhìliàng.`, note: 'Cụm “在……之前” đứng đầu câu nêu trình tự làm việc chuẩn.' },
      { vi: `Vui lòng gửi giúp tôi thông tin mới nhất về ${m} trước chiều thứ Sáu nhé.`, cn: `请在星期五下午之前把最新的${h}资料发给我。`, py: `Qǐng zài xīngqīwǔ xiàwǔ zhīqián bǎ zuìxīn de ${py} zīliào fāgěi wǒ.`, note: 'Câu chữ 把 lịch sự kết hợp mốc thời gian “在……之前”.' },
      { vi: `So với phiên bản cũ, mẫu ${m} mới cải tiến này bền và tiện sử dụng hơn nhiều.`, cn: `跟旧版比，这款改进后的新${h}既耐用又顺手。`, py: `Gēn jiùbǎn bǐ, zhè kuǎn gǎijìn hòu de xīn ${py} jì nàiyòng yòu shùnshǒu.`, note: 'Kết hợp “跟……比” với cấu trúc song song “既……又……”.' },
      { vi: `Tôi đã cất gọn toàn bộ ${m} vào tủ hồ sơ để mọi người tiện lấy khi cần.`, cn: `我已经把所有${h}整理进柜子里了，大家需要时随时可取。`, py: `Wǒ yǐjīng bǎ suǒyǒu ${py} zhěnglǐ jìn guìzi lǐ le, dàjiā xūyào shí suíshí kěqǔ.`, note: 'Câu chữ 把 kèm bổ ngữ kết quả “整理进……里了”.' },
    ],
    verb: [
      { vi: `Chỉ cần cả nhóm phối hợp ${m} từ sớm, buổi làm việc ngày mai chắc chắn sẽ rất suôn sẻ.`, cn: `只要大家提前配合${h}好，明天的对接一定会非常顺利。`, py: `Zhǐyào dàjiā tíqián pèihé ${py} hǎo, míngtiān de duìjiē yídìng huì fēicháng shùnlì.`, note: 'Cặp liên từ điều kiện đủ “只要……就/一定……” với bổ ngữ kết quả 好.' },
      { vi: `Trước khi đưa ra quyết định cuối cùng, chúng ta nên bình tĩnh ${m} lại một lượt nữa.`, cn: `做最终决定之前，我们应该冷静地再${h}一遍。`, py: `Zuò zuìzhōng juédìng zhīqián, wǒmen yīnggāi lěngjìng de zài ${py} yí biàn.`, note: 'Phó từ “再” dùng cho hành động lặp lại chưa xảy ra; “一遍” chỉ một lượt trọn vẹn.' },
      { vi: `Dù khối lượng việc tuần này khá nhiều, cô ấy vẫn cố gắng ${m} xong đúng hạn.`, cn: `尽管这周任务很重，她还是坚持按时${h}完了。`, py: `Jǐnguǎn zhè zhōu rènwu hěn zhòng, tā háishì jiānchí ànshí ${py} wán le.`, note: 'Cặp nhượng bộ “尽管……还是……” tự nhiên trong giao tiếp công sở.' },
      { vi: `Nhờ kiên trì ${m} mỗi ngày, năng lực xử lý công việc của cậu ấy tiến bộ thấy rõ.`, cn: `通过每天坚持${h}，他的业务处理能力提高得非常明显。`, py: `Tōngguò měitiān jiānchí ${py}, tā de yèwù chǔlǐ nénglì tígāo de fēicháng míngxiǎn.`, note: 'Giới từ “通过……” nêu phương pháp, kết hợp bổ ngữ mức độ “提高得……”.' },
    ],
    adj: [
      { vi: `Theo bạn thì phương án điều chỉnh lần này đã đủ ${m} để triển khai chưa?`, cn: `你觉得这次调整后的方案已经够${h}了吗？`, py: `Nǐ juéde zhè cì tiáozhěng hòu de fāng'àn yǐjīng gòu ${py} le ma?`, note: 'Cấu trúc “够 + Tính từ + 了吗？” hỏi xem mức độ đã đạt yêu cầu chưa.' },
      { vi: `Sau khi tối ưu lại quy trình, trải nghiệm của khách hàng trở nên ${m} hơn trước rất nhiều.`, cn: `优化流程以后，客户的使用体验比以前${h}多了。`, py: `Yōuhuà liúchéng yǐhòu, kèhù de shǐyòng tǐyàn bǐ yǐqián ${py} duō le.`, note: 'So sánh hơn “A 比 B + Tính từ + 多了” không kẹp 很 ở giữa.' },
      { vi: `Không chỉ có chi phí hợp lý, dịch vụ hỗ trợ ở đây cũng khiến mọi người rất ${m}.`, cn: `这里不仅费用合理，而且服务细节也让人非常${h}。`, py: `Zhèlǐ bùjǐn fèiyòng hélǐ, érqiě fúwù xìjié yě ràng rén fēicháng ${py}.`, note: 'Cấu trúc kiêm ngữ “让人 + Tính từ” (khiến người ta cảm thấy…).' },
      { vi: `Khi xử lý tình huống bất ngờ, giữ được thái độ ${m} là điều quan trọng nhất.`, cn: `遇到突发情况时，保持${h}的态度是最关键的。`, py: `Yùdào tūfā qíngkuàng shí, bǎochí ${py} de tàidù shì zuì guānjiàn de.`, note: 'Mẫu nhấn mạnh “是……的” làm nổi bật yếu tố trọng tâm.' },
    ],
    abstract: [
      { vi: `Theo bạn thì yếu tố "${m}" có tác động lớn đến kế hoạch tháng tới không?`, cn: `你觉得“${h}”对下个月的计划影响大吗？`, py: `Nǐ juéde "${py}" duì xià gè yuè de jìhuà yǐngxiǎng dà ma?`, note: 'Cấu trúc “A 对 B + Vị ngữ” luôn đưa cụm “对 B” lên trước vị ngữ.' },
      { vi: `Sáng nay trong cuộc họp, quản lý đã nhấn mạnh rất kỹ tầm quan trọng của "${m}".`, cn: `今天上午在会议上，经理重点强调了“${h}”的重要性。`, py: `Jīntiān shàngwǔ zài huìyì shàng, jīnglǐ zhòngdiǎn qiángdiào le "${py}" de zhòngyàoxìng.`, note: 'Trật tự trạng ngữ: Thời gian (今天上午) → Địa điểm (在会议上) → Chủ ngữ → Động từ.' },
      { vi: `So với năm ngoái, năm nay cả ngành đều chú trọng hơn hẳn tới "${m}".`, cn: `跟去年比，今年整个行业都更重视“${h}”了。`, py: `Gēn qùnián bǐ, jīnnián zhěnggè hángyè dōu gèng zhòngshì "${py}" le.`, note: 'Mẫu so sánh “跟 A 比，B 更……” tự nhiên trong tin tức và công việc.' },
      { vi: `Dù bận rộn, cô ấy vẫn dành thời gian nghiên cứu sâu hơn về "${m}".`, cn: `虽然平时工作很忙，但是她还是抽出时间深入研究“${h}”。`, py: `Suīrán píngshí gōngzuò hěn máng, dànshì tā háishì chōuchū shíjiān shēnrù yánjiū "${py}".`, note: 'Cặp liên từ nhượng bộ “虽然……但是……还是……” (tuy… nhưng vẫn…).' },
    ],
  };
  const pool = advancedByGroup[group] || advancedByGroup.abstract;
  const item = pool[slotIdx % pool.length];
  return {
    vietnamese_prompt: item.vi,
    hint_pinyin: item.py,
    reference_cn: item.cn,
    reference_pinyin: item.py,
    grammar_note_vi: item.note,
  };
}

function buildHwWordOrderPuzzle(w, m, py, slotIdx, band = 'hsk3-4') {
  const group = classifyHwWordGroup(w);
  const h = w.hanzi;
  const capM = m.charAt(0).toUpperCase() + m.slice(1);

  if (band === 'hsk1-2') {
    const shortByGroup = {
      person: [
        { tokens: ['周末', '我喜欢', '和', h, '一起聊天'], tokens_py: ['zhōumò', 'wǒ xǐhuan', 'hé', py, 'yìqǐ liáotiān'], target_cn: `周末我喜欢和${h}一起聊天。`, target_py: `Zhōumò wǒ xǐhuan hé ${py} yìqǐ liáotiān.`, vi: `Cuối tuần tôi thích trò chuyện cùng ${m}.` },
        { tokens: ['那位', h, '是我的', '好朋友'], tokens_py: ['nà wèi', py, 'shì wǒ de', 'hǎo péngyou'], target_cn: `那位${h}是我的好朋友。`, target_py: `Nà wèi ${py} shì wǒ de hǎo péngyou.`, vi: `${capM} kia là bạn thân của tôi.` },
        { tokens: ['昨天', '我在学校', '见到了', '一位', h], tokens_py: ['zuótiān', 'wǒ zài xuéxiào', 'jiàndào le', 'yí wèi', py], target_cn: `昨天我在学校见到了一位${h}。`, target_py: `Zuótiān wǒ zài xuéxiào jiàndào le yí wèi ${py}.`, vi: `Hôm qua tôi gặp một ${m} ở trường.` },
        { tokens: ['这位', h, '做事', '非常认真'], tokens_py: ['zhè wèi', py, 'zuòshì', 'fēicháng rènzhēn'], target_cn: `这位${h}做事非常认真。`, target_py: `Zhè wèi ${py} zuòshì fēicháng rènzhēn.`, vi: `${capM} này làm việc rất nghiêm túc.` },
      ],
      place: [
        { tokens: ['周末', '我打算', '和朋友', '去', h], tokens_py: ['zhōumò', 'wǒ dǎsuàn', 'hé péngyou', 'qù', py], target_cn: `周末我打算和朋友去${h}。`, target_py: `Zhōumò wǒ dǎsuàn hé péngyou qù ${py}.`, vi: `Cuối tuần tôi định đi ${m} cùng bạn.` },
        { tokens: ['附近', '那个', h, '非常安静'], tokens_py: ['fùjìn', 'nàge', py, 'fēicháng ānjìng'], target_cn: `附近那个${h}非常安静。`, target_py: `Fùjìn nàge ${py} fēicháng ānjìng.`, vi: `${capM} ở gần đây rất yên tĩnh.` },
        { tokens: ['我们', '下午', '在', h, '门口见'], tokens_py: ['wǒmen', 'xiàwǔ', 'zài', py, 'ménkǒu jiàn'], target_cn: `我们下午在${h}门口见。`, target_py: `Wǒmen xiàwǔ zài ${py} ménkǒu jiàn.`, vi: `Chiều nay tụi mình gặp trước cổng ${m} nhé.` },
        { tokens: ['请问', '那个', h, '离这儿', '远吗'], tokens_py: ['qǐngwèn', 'nàge', py, 'lí zhèr', 'yuǎn ma'], target_cn: `请问那个${h}离这儿远吗？`, target_py: `Qǐngwèn nàge ${py} lí zhèr yuǎn ma?`, vi: `Cho hỏi ${m} kia cách đây có xa không?` },
      ],
      food: [
        { tokens: ['这家店的', h, '味道', '很不错'], tokens_py: ['zhè jiā diàn de', py, 'wèidao', 'hěn búcuò'], target_cn: `这家店的${h}味道很不错。`, target_py: `Zhè jiā diàn de ${py} wèidao hěn búcuò.`, vi: `${capM} ở quán này ngon lắm.` },
        { tokens: ['昨天', '我买了', '新鲜的', h, '回家'], tokens_py: ['zuótiān', 'wǒ mǎi le', 'xīnxiān de', py, 'huíjiā'], target_cn: `昨天我买了新鲜的${h}回家。`, target_py: `Zuótiān wǒ mǎi le xīnxiān de ${py} huíjiā.`, vi: `Hôm qua tôi mua ${m} tươi mang về nhà.` },
        { tokens: ['你平时', '喜欢', h, '吗'], tokens_py: ['nǐ píngshí', 'xǐhuan', py, 'ma'], target_cn: `你平时喜欢${h}吗？`, target_py: `Nǐ píngshí xǐhuan ${py} ma?`, vi: `Bình thường bạn có thích ${m} không?` },
        { tokens: ['大家', '点了一份', '热腾腾的', h], tokens_py: ['dàjiā', 'diǎn le yí fèn', 'rèténgténg de', py], target_cn: `大家点了一份热腾腾的${h}。`, target_py: `Dàjiā diǎn le yí fèn rèténgténg de ${py}.`, vi: `Cả nhóm gọi một phần ${m} nóng hổi.` },
      ],
      goods: [
        { tokens: ['新买的', h, '用起来', '很方便'], tokens_py: ['xīn mǎi de', py, 'yòng qǐlái', 'hěn fāngbiàn'], target_cn: `新买的${h}用起来很方便。`, target_py: `Xīn mǎi de ${py} yòng qǐlái hěn fāngbiàn.`, vi: `${capM} mới mua dùng rất tiện.` },
        { tokens: ['我把', h, '放在', '桌子上了'], tokens_py: ['wǒ bǎ', py, 'fàng zài', 'zhuōzi shàng le'], target_cn: `我把${h}放在桌子上了。`, target_py: `Wǒ bǎ ${py} fàng zài zhuōzi shàng le.`, vi: `Tôi đã để ${m} lên bàn rồi.` },
        { tokens: ['明天', '我想去', '买一个', '新的', h], tokens_py: ['míngtiān', 'wǒ xiǎng qù', 'mǎi yí gè', 'xīn de', py], target_cn: `明天我想去买一个新的${h}。`, target_py: `Míngtiān wǒ xiǎng qù mǎi yí gè xīn de ${py}.`, vi: `Ngày mai tôi muốn đi mua một cái ${m} mới.` },
        { tokens: ['请把', h, '收好', '别弄丢了'], tokens_py: ['qǐng bǎ', py, 'shōuhǎo', 'bié nòngdiū le'], target_cn: `请把${h}收好，别弄丢了。`, target_py: `Qǐng bǎ ${py} shōuhǎo, bié nòngdiū le.`, vi: `Nhớ cất gọn ${m} kẻo làm thất lạc nhé.` },
      ],
      verb: [
        { tokens: ['每天', '我都在家', '认真', h], tokens_py: ['měitiān', 'wǒ dōu zài jiā', 'rènzhēn', py], target_cn: `每天我都在家认真${h}。`, target_py: `Měitiān wǒ dōu zài jiā rènzhēn ${py}.`, vi: `Ngày nào tôi cũng chăm chỉ ${m} ở nhà.` },
        { tokens: ['明天', '我们', '一起', h, '吧'], tokens_py: ['míngtiān', 'wǒmen', 'yìqǐ', py, 'ba'], target_cn: `明天我们一起${h}吧！`, target_py: `Míngtiān wǒmen yìqǐ ${py} ba!`, vi: `Ngày mai tụi mình cùng nhau ${m} nhé!` },
        { tokens: ['她已经', '顺利', h, '完了'], tokens_py: ['tā yǐjīng', 'shùnlì', py, 'wán le'], target_cn: `她已经顺利${h}完了。`, target_py: `Tā yǐjīng shùnlì ${py} wán le.`, vi: `Cô ấy đã ${m} xong xuôi rồi.` },
        { tokens: ['请问', '你现在', '有空', h, '吗'], tokens_py: ['qǐngwèn', 'nǐ xiànzài', 'yǒukòng', py, 'ma'], target_cn: `请问你现在有空${h}吗？`, target_py: `Qǐngwèn nǐ xiànzài yǒukòng ${py} ma?`, vi: `Cho hỏi bây giờ bạn có rảnh ${m} không?` },
      ],
      adj: [
        { tokens: ['今天', '大家', '觉得', '非常', h], tokens_py: ['jīntiān', 'dàjiā', 'juéde', 'fēicháng', py], target_cn: `今天大家觉得非常${h}。`, target_py: `Jīntiān dàjiā juéde fēicháng ${py}.`, vi: `Hôm nay mọi người ai cũng thấy rất ${m}.` },
        { tokens: ['这个', '办法', '越来越', h, '了'], tokens_py: ['zhège', 'bànfǎ', 'yuèláiyuè', py, 'le'], target_cn: `这个办法越来越${h}了。`, target_py: `Zhège bànfǎ yuèláiyuè ${py} le.`, vi: `Cách làm này ngày càng ${m} hơn rồi.` },
        { tokens: ['这里的', '环境', '既干净又', h], tokens_py: ['zhèlǐ de', 'huánjìng', 'jì gānjìng yòu', py], target_cn: `这里的环境既干净又${h}。`, target_py: `Zhèlǐ de huánjìng jì gānjìng yòu ${py}.`, vi: `Không gian ở đây vừa sạch vừa ${m}.` },
        { tokens: ['你觉得', '今天', '够', h, '吗'], tokens_py: ['nǐ juéde', 'jīntiān', 'gòu', py, 'ma'], target_cn: `你觉得今天够${h}吗？`, target_py: `Nǐ juéde jīntiān gòu ${py} ma?`, vi: `Bạn thấy hôm nay đã đủ ${m} chưa?` },
      ],
      abstract: [
        { tokens: ['今天', '我们在班里', '学了', h], tokens_py: ['jīntiān', 'wǒmen zài bān lǐ', 'xué le', py], target_cn: `今天我们在班里学了“${h}”。`, target_py: `Jīntiān wǒmen zài bān lǐ xué le "${py}".`, vi: `Hôm nay cả lớp đã học từ "${m}".` },
        { tokens: ['我把', h, '记在了', '生词本里'], tokens_py: ['wǒ bǎ', py, 'jì zài le', 'shēngcíběn lǐ'], target_cn: `我把“${h}”记在了生词本里。`, target_py: `Wǒ bǎ "${py}" jì zài le shēngcíběn lǐ.`, vi: `Tôi đã ghi "${m}" vào sổ từ vựng.` },
        { tokens: ['这个词', h, '在生活中', '很常用'], tokens_py: ['zhège cí', py, 'zài shēnghuó zhōng', 'hěn chángyòng'], target_cn: `这个词“${h}”在生活中很常用。`, target_py: `Zhège cí "${py}" zài shēnghuó zhōng hěn chángyòng.`, vi: `Từ "${m}" rất hay dùng trong đời sống.` },
        { tokens: ['每天', '复习', h, '让我进步很快'], tokens_py: ['měitiān', 'fùxí', py, 'ràng wǒ jìnbù hěn kuài'], target_cn: `每天复习“${h}”让我进步很快。`, target_py: `Měitiān fùxí "${py}" ràng wǒ jìnbù hěn kuài.`, vi: `Ôn từ "${m}" mỗi ngày giúp tôi tiến bộ nhanh lắm.` },
      ],
    };
    const pool = shortByGroup[group] || shortByGroup.abstract;
    const item = pool[slotIdx % pool.length];
    return {
      tokens: item.tokens,
      tokens_py: item.tokens_py,
      target_cn: item.target_cn,
      target_py: item.target_py,
      meaning_vi: item.vi,
    };
  }

  // HSK 3-9 logical multi-clause word order puzzles
  const complexByGroup = {
    person: [
      { tokens: ['昨天上午', '我们在会议室', '认识了一位', '经验丰富的', h], target_cn: `昨天上午我们在会议室认识了一位经验丰富的${h}。`, target_py: `Zuótiān shàngwǔ wǒmen zài huìyìshì rènshi le yí wèi jīngyàn fēngfù de ${py}.`, vi: `Sáng qua trong phòng họp, chúng tôi quen một ${m} giàu kinh nghiệm.` },
      { tokens: ['虽然日程很紧，', '那位', h, '依然及时', '回复了消息'], target_cn: `虽然日程很紧，那位${h}依然及时回复了消息。`, target_py: `Suīrán rìchéng hěn jǐn, nà wèi ${py} yīrán jíshí huífù le xiāoxi.`, vi: `Dù lịch trình dày đặc, ${m} đó vẫn phản hồi tin nhắn rất kịp thời.` },
      { tokens: ['如果遇到难题，', '你可以先向', '靠谱的', h, '请教一下'], target_cn: `如果遇到难题，你可以先向靠谱的${h}请教一下。`, target_py: `Rúguǒ yùdào nántí, nǐ kěyǐ xiān xiàng kàopǔ de ${py} qǐngjiào yíxià.`, vi: `Nếu gặp việc khó, bạn cứ hỏi ý kiến ${m} uy tín trước nhé.` },
      { tokens: ['因为大家和', h, '配合默契，', '项目进展', '非常顺利'], target_cn: `因为大家和${h}配合默契，项目进展非常顺利。`, target_py: `Yīnwèi dàjiā hé ${py} pèihé mòqì, xiàngmù jìnzhǎn fēicháng shùnlì.`, vi: `Nhờ phối hợp ăn ý với ${m}, tiến độ dự án rất suôn sẻ.` },
    ],
    place: [
      { tokens: ['去那个', h, '考察之前，', '我们先整理好了', '沟通清单'], target_cn: `去那个${h}考察之前，我们先整理好了沟通清单。`, target_py: `Qù nàge ${py} kǎochá zhīqián, wǒmen xiān zhěnglǐ hǎo le gōutōng qīngdān.`, vi: `Trước khi qua ${m} khảo sát, tụi mình đã soạn sẵn danh sách cần trao đổi.` },
      { tokens: ['新开的', h, '不仅环境整洁，', '而且离地铁口', '也很近'], target_cn: `新开的${h}不仅环境整洁，而且离地铁口也很近。`, target_py: `Xīn kāi de ${py} bùjǐn huánjìng zhěngjié, érqiě lí dìtiěkǒu yě hěn jìn.`, vi: `${capM} mới mở không chỉ sạch sẽ mà còn rất gần ga tàu điện.` },
      { tokens: ['只要提前', '十分钟出门，', '我们就能准时', '到达', h], target_cn: `只要提前十分钟出门，我们就能准时到达${h}。`, target_py: `Zhǐyào tíqián shí fēnzhōng chūmén, wǒmen jiù néng zhǔnshí dàodá ${py}.`, vi: `Chỉ cần ra khỏi nhà sớm 10 phút là tụi mình tới ${m} đúng giờ.` },
      { tokens: ['上周末', '同事带我参观了', '那座有名的', h], target_cn: `上周末同事带我参观了那座有名的${h}。`, target_py: `Shàng zhōumò tóngshì dài wǒ cānguān le nà zuò yǒumíng de ${py}.`, vi: `Cuối tuần trước đồng nghiệp dẫn tôi ghé thăm ${m} nổi tiếng đó.` },
    ],
    goods: [
      { tokens: ['请在星期五之前', '把最新的', h, '发到我的', '邮箱里'], target_cn: `请在星期五之前把最新的${h}发到我的邮箱里。`, target_py: `Qǐng zài xīngqīwǔ zhīqián bǎ zuìxīn de ${py} fādào wǒ de yóuxiāng lǐ.`, vi: `Vui lòng gửi ${m} mới nhất vào hộp thư của tôi trước thứ Sáu.` },
      { tokens: ['下单之前，', '我们应该先', '仔细核对', h, '的细节'], target_cn: `下单之前，我们应该先仔细核对${h}的细节。`, target_py: `Xiàdān zhīqián, wǒmen yīnggāi xiān zǐxì héduì ${py} de xìjié.`, vi: `Trước khi chốt đơn, chúng ta nên đối chiếu kỹ chi tiết của ${m}.` },
      { tokens: ['相比旧款，', '这批新到的', h, '既耐用', '又顺手'], target_cn: `相比旧款，这批新到的${h}既耐用又顺手。`, target_py: `Xiāngbǐ jiùkuǎn, zhè pī xīn dào de ${py} jì nàiyòng yòu shùnshǒu.`, vi: `So với mẫu cũ, ${m} mới về này vừa bền vừa tiện dùng.` },
      { tokens: ['虽然时间很紧，', '她依然耐心', '检查好了', '每一份', h], target_cn: `虽然时间很紧，她依然耐心检查好了每一份${h}。`, target_py: `Suīrán shíjiān hěn jǐn, tā yīrán nàixīn jiǎnchá hǎo le měi yí fèn ${py}.`, vi: `Dù thời gian gấp gáp, cô ấy vẫn kiên nhẫn kiểm tra kỹ từng ${m}.` },
    ],
    verb: [
      { tokens: ['只要提前', '认真', h, '明天的会议', '就会很顺利'], target_cn: `只要提前认真${h}，明天的会议就会很顺利。`, target_py: `Zhǐyào tíqián rènzhēn ${py}, míngtiān de huìyì jiù huì hěn shùnlì.`, vi: `Chỉ cần nghiêm túc ${m} từ trước, cuộc họp ngày mai sẽ rất suôn sẻ.` },
      { tokens: ['决定之前，', '我们最好', '再仔细', h, '一遍'], target_cn: `决定之前，我们最好再仔细${h}一遍。`, target_py: `Juédìng zhīqián, wǒmen zuìhǎo zài zǐxì ${py} yí biàn.`, vi: `Trước khi quyết định, chúng ta nên cẩn thận ${m} thêm một lượt nữa.` },
      { tokens: ['经过半年练习，', '她现在', h, '得比以前', '熟练多了'], target_cn: `经过半年练习，她现在${h}得比以前熟练多了。`, target_py: `Jīngguò bànnián liànxí, tā xiànzài ${py} de bǐ yǐqián shúliàn duō le.`, vi: `Sau nửa năm luyện tập, giờ cô ấy ${m} thuần thục hơn trước nhiều.` },
      { tokens: ['虽然任务很重，', '团队依然按时', h, '完了全部工作'], target_cn: `虽然任务很重，团队依然按时${h}完了全部工作。`, target_py: `Suīrán rènwu hěn zhòng, tuánduì yīrán ànshí ${py} wán le quánbù gōngzuò.`, vi: `Dù khối lượng việc lớn, cả nhóm vẫn ${m} xong toàn bộ đúng hạn.` },
    ],
    adj: [
      { tokens: ['优化流程之后，', '整体方案', '变得越来越', h, '了'], target_cn: `优化流程之后，整体方案变得越来越${h}了。`, target_py: `Yōuhuà liúchéng zhīhòu, zhěngtǐ fāng'àn biànde yuèláiyuè ${py} le.`, vi: `Sau khi tối ưu quy trình, phương án chung ngày càng ${m} hơn.` },
      { tokens: ['这次活动', '不仅内容充实，', '而且安排得', '非常', h], target_cn: `这次活动不仅内容充实，而且安排得非常${h}。`, target_py: `Zhè cì huódòng bùjǐn nèiróng chōngshí, érqiě ānpái de fēicháng ${py}.`, vi: `Buổi hoạt động này không chỉ phong phú nội dung mà còn sắp xếp rất ${m}.` },
      { tokens: ['客户觉得', '新版本的设计', '比以前', h, '多了'], target_cn: `客户觉得新版本的设计比以前${h}多了。`, target_py: `Kèhù juéde xīn bǎnběn de shèjì bǐ yǐqián ${py} duō le.`, vi: `Khách hàng thấy thiết kế bản mới ${m} hơn bản cũ nhiều.` },
      { tokens: ['面对新挑战，', '保持', h, '的心态', '非常重要'], target_cn: `面对新挑战，保持${h}的心态非常重要。`, target_py: `Miànduì xīn tiǎozhàn, bǎochí ${py} de xīntài fēicháng zhòngyào.`, vi: `Trước thử thách mới, giữ tâm thế ${m} là điều rất quan trọng.` },
    ],
    abstract: [
      { tokens: ['大家在', '会议室里', '重点分享了', '关于', h, '的经验'], target_cn: `大家在会议室里重点分享了关于${h}的经验。`, target_py: `Dàjiā zài huìyìshì lǐ zhòngdiǎn fēnxiǎng le guānyú ${py} de jīngyàn.`, vi: `Mọi người trong phòng họp đã chia sẻ kỹ kinh nghiệm về ${m}.` },
      { tokens: ['通过了解', '中国文化和', '积累', h, '我的中文', '越来越好了'], target_cn: `通过了解中国文化和积累${h}，我的中文越来越好了！`, target_py: `Tōngguò liǎojiě Zhōngguó wénhuà hé jīlěi ${py}, wǒ de Zhōngwén yuèláiyuè hǎo le!`, vi: `Nhờ tìm hiểu văn hóa Trung Quốc và tích lũy ${m}, tiếng Trung của tôi ngày càng tiến bộ!` },
      { tokens: ['这个周末', '我打算', '和朋友一起', '认真讨论', h], target_cn: `这个周末我打算和朋友一起认真讨论${h}。`, target_py: `Zhège zhōumò wǒ dǎsuàn hé péngyou yìqǐ rènzhēn tǎolùn ${py}.`, vi: `Cuối tuần này tôi định cùng bạn bè bàn kỹ hơn về ${m}.` },
      { tokens: ['因为大家', '高度重视', h, '项目的口碑', '越来越好'], target_cn: `因为大家高度重视${h}，项目的口碑越来越好。`, target_py: `Yīnwèi dàjiā gāodù zhòngshì ${py}, xiàngmù de kǒubēi yuèláiyuè hǎo.`, vi: `Vì mọi người đều coi trọng ${m}, uy tín của dự án ngày càng tốt lên.` },
    ],
  };
  const pool = complexByGroup[group] || complexByGroup.abstract;
  const item = pool[slotIdx % pool.length];
  return {
    tokens: item.tokens,
    tokens_py: [],
    target_cn: item.target_cn,
    target_py: item.target_py,
    meaning_vi: item.vi,
  };
}

/**
 * 8 Curated Cultural & Practical Homework Topics
 */
export const CULTURAL_TOPICS = Object.freeze([
  {
    id: 'unique_china',
    label: 'Nét độc lạ Trung Quốc',
    region: 'Trung Quốc',
    icon: '🏮',
    description_vi: 'Tàu điện xuyên chung cư Trùng Khánh 8D, khiêu vũ quảng trường, chợ mai mối công viên, lì xì WeChat.',
    sample_keywords: ['重庆', '轻轨', '特色', '文化', '习惯'],
  },
  {
    id: 'street_food_tea',
    label: 'Ẩm thực đường phố & Trà đạo',
    region: 'Tứ Xuyên · Quảng Đông · Phúc Kiến',
    icon: '🍵',
    description_vi: 'Lẩu cay Tứ Xuyên, trà Công Phu, gõ ngón tay cảm ơn khi rót trà, dimsum sáng Quảng Đông.',
    sample_keywords: ['火锅', '功夫茶', '美食', '味道', '餐厅'],
  },
  {
    id: 'world_festivals',
    label: 'Lễ hội kỳ lạ thế giới',
    region: 'Thế giới & Châu Á',
    icon: '🎉',
    description_vi: 'Lễ hội Băng Cáp Nhĩ Tân, Té nước Songkran, Ném cà chua La Tomatina, Tết Nguyên Tiêu thả đèn.',
    sample_keywords: ['节日', '热闹', '传统', '庆祝', '游客'],
  },
  {
    id: 'alibaba_hangzhou',
    aliases: ['alibaba_ecommerce', 'ecommerce_business'],
    label: 'Thương mại điện tử & Kinh doanh',
    region: 'Hàng Châu · Nghĩa Ô',
    icon: '📦',
    description_vi: 'Thủ phủ TMĐT Hàng Châu, chợ sỉ Nghĩa Ô, đàm phán nhà cung cấp, báo giá, hàng mẫu & logistics.',
    sample_keywords: ['电子商务', '供应商', '采购', '报价', '物流'],
  },
  {
    id: 'chinese_etiquette',
    label: 'Phong tục giao tiếp Trung Hoa',
    region: 'Trung Hoa',
    icon: '🤝',
    description_vi: 'Văn hóa bàn tiệc, ý nghĩa con số may mắn 6-8-9, nghệ thuật tặng quà và giữ thể diện (面子).',
    sample_keywords: ['礼貌', '面子', '数字', '祝福', '朋友'],
  },
  {
    id: 'world_wonders_travel',
    label: 'Du lịch & Kỳ quan thế giới',
    region: 'Thế giới',
    icon: '🏔️',
    description_vi: 'Trương Gia Giới nơi quay Avatar, Cửu Trại Câu ngũ sắc, Con đường Tơ lụa, những cổ trấn nghìn năm.',
    sample_keywords: ['旅游', '风景', '古镇', '历史', '世界'],
  },
  {
    id: 'china_youth_life',
    label: 'Đời sống giới trẻ Trung Quốc',
    region: 'Bắc Kinh · Thượng Hải · Thành Đô',
    icon: '🧋',
    description_vi: 'Văn hóa trà sữa, thuật ngữ mạng Gen Z Trung Quốc, cà phê sáng, check-in thành phố cổ Citywalk.',
    sample_keywords: ['年轻人', '奶茶', '生活', '网络', '时尚'],
  },
  {
    id: 'custom',
    label: 'Tự nhập chủ đề bất kỳ',
    region: 'Tùy chọn',
    icon: '✍️',
    description_vi: 'Tự nhập chủ đề bạn thích (nhập hàng, phim ảnh, kinh doanh, sức khỏe...) để Gemini soạn riêng.',
    sample_keywords: ['学习', '经验', '重要', '发展', '方便'],
  },
]);

const DEFAULT_FALLBACK_WORDS = [
  { hanzi: '电子商务', pinyin: 'diànzǐ shāngwù', meaning_vi: 'thương mại điện tử' },
  { hanzi: '供应商', pinyin: 'gōngyìngshāng', meaning_vi: 'nhà cung cấp' },
  { hanzi: '采购', pinyin: 'cǎigòu', meaning_vi: 'thu mua, mua hàng sỉ' },
  { hanzi: '报价', pinyin: 'bàojià', meaning_vi: 'báo giá' },
  { hanzi: '样品', pinyin: 'yàngpǐn', meaning_vi: 'hàng mẫu' },
  { hanzi: '发货', pinyin: 'fāhuò', meaning_vi: 'giao hàng, xuất hàng' },
  { hanzi: '物流', pinyin: 'wùliú', meaning_vi: 'vận chuyển, logistics' },
  { hanzi: '清关', pinyin: 'qīngguān', meaning_vi: 'thông quan hải quan' },
];

const CURATED_OFFLINE_READINGS = {
  unique_china: {
    title_cn: '重庆“8D魔幻城市”：轻轨穿楼的奇观',
    title_vi: 'Trùng Khánh “thành phố ma thuật 8D”: Kỳ quan tàu điện xuyên tòa nhà',
    region_tag: 'Trùng Khánh · Trung Quốc',
    passage_cn:
      '在中国西南部的重庆，有一座让全世界游客都感到惊讶的“8D魔幻城市”。因为重庆建在高山和长江之间，很多马路和高楼一层套一层。最著名的是李子坝轻轨站——每天都有轻轨直接从一栋十九层居民楼的六楼穿过去！更神奇的是，虽然列车就在楼里开过，但因为采用了特殊的减震和降噪技术，楼里的居民一点也不觉得吵。很多第一次来重庆的朋友常常感叹：明明以为自己在一楼，往窗外一看，才发现脚下还有十层楼！',
    passage_pinyin:
      'Zài Zhōngguó xīnánbù de Chóngqìng, yǒu yí zuò ràng quán shìjiè yóukè dōu gǎndào jīngyà de "8D móhuàn chéngshì". Yīnwèi Chóngqìng jiàn zài gāoshān hé Chángjiāng zhījiān, hěn duō mǎlù hé gāolóu yì céng tào yì céng. Zuì zhùmíng de shì Lǐzǐbà qīngguǐzhàn — měitiān dōu yǒu qīngguǐ zhíjiē cóng yí dòng shíjiǔ céng jūmínlóu de liù lóu chuān guòqù! Gèng shénqí de shì, suīrán lièchē jiù zài lóu lǐ kāiguò, dàn yīnwèi cǎiyòng le tèshū de jiǎnzhèn hé jiàngzào jìshù, lóu lǐ de jūmín yìdiǎn yě bù juéde chǎo. Hěn duō dì yī cì lái Chóngqìng de péngyou chángcháng gǎntàn: míngmíng yǐwéi zìjǐ zài yī lóu, wǎng chuāngwài yí kàn, cái fāxiàn jiǎoxià hái yǒu shí céng lóu!',
    passage_vi:
      'Ở Trùng Khánh thuộc vùng Tây Nam Trung Quốc, có một “thành phố ma thuật 8D” khiến du khách khắp thế giới kinh ngạc. Vì Trùng Khánh được xây dựng giữa núi cao và sông Trường Giang, nhiều con đường và tòa nhà chồng tầng lên nhau. Nổi tiếng nhất là ga tàu điện Lý Tử Bá — mỗi ngày tàu điện chạy thẳng xuyên qua tầng 6 của một chung cư 19 tầng! Kỳ diệu hơn nữa, dù tàu chạy xuyên qua tòa nhà, nhờ áp dụng công nghệ giảm rung và chống ồn đặc biệt nên cư dân sống bên trong hầu như không thấy ồn. Nhiều người lần đầu đến Trùng Khánh phải thốt lên: cứ ngỡ mình đang đứng ở tầng 1, nhìn ra cửa sổ mới phát hiện dưới chân còn tới mười tầng nhà nữa!',
    highlighted_words: ['游客', '居民楼', '神奇', '技术', '发现'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Vì sao Trùng Khánh được gọi là “thành phố ma thuật 8D”?',
        options: [
          'Vì thành phố nằm giữa núi cao và sông, đường sá và nhà cửa chồng nhiều tầng',
          'Vì thành phố chỉ có 8 con đường lớn',
          'Vì mọi tòa nhà đều cao đúng 8 tầng',
          'Vì ở đó không có tàu điện ngầm',
        ],
        answer: 'Vì thành phố nằm giữa núi cao và sông, đường sá và nhà cửa chồng nhiều tầng',
        explanation_vi: 'Đoạn văn nêu rõ: 因为重庆建在高山和长江之间，很多马路和高楼一层套一层.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Cư dân sống trong tòa nhà ở ga Lý Tử Bá cảm thấy thế nào khi tàu chạy qua?',
        options: [
          'Hầu như không thấy ồn nhờ công nghệ giảm rung và chống ồn',
          'Rất ồn nên phải chuyển nhà đi hết',
          'Tàu chỉ chạy vào ban đêm lúc 2 giờ sáng',
          'Tòa nhà đó bỏ trống không có người ở',
        ],
        answer: 'Hầu như không thấy ồn nhờ công nghệ giảm rung và chống ồn',
        explanation_vi: 'Câu gốc: 因为采用了特殊的减震和降噪技术，楼里的居民一点也不觉得吵.',
      },
    ],
    essay_question_vi:
      'Nếu bạn có dịp đến Trùng Khánh, bạn muốn trải nghiệm điều gì nhất? Hãy viết 2–3 câu tiếng Trung (có thể dùng: 旅游, 神奇, 发现, 朋友).',
    essay_hint_vi: 'Gợi ý mở đầu: 如果我有机会去重庆，我最想去看李子坝轻轨站，因为我觉得它非常神奇！',
  },

  street_food_tea: {
    title_cn: '广东喝茶的秘密：为什么要“敲桌子”？',
    title_vi: 'Bí mật văn hóa uống trà Quảng Đông: Tại sao lại “gõ ngón tay xuống bàn”?',
    region_tag: 'Quảng Đông · Phúc Kiến',
    passage_cn:
      '如果你在广东或福建的茶楼喝早茶，当别人给你倒茶的时候，你会发现当地人常常把食指和中指弯曲，轻轻敲两下桌面。这个有趣的动作叫“叩茶礼”。传说清朝乾隆皇帝微服私访时，在茶馆亲自给大臣倒茶。大臣不敢暴露皇帝的身份，又不能直接下跪谢恩，只好灵机一动，用弯曲的手指代替双腿跪拜，轻轻敲桌表示感谢。这个温暖又讲究礼貌的习惯一直流传到今天，成为中国茶文化里最迷人的细节之一。',
    passage_pinyin:
      'Rúguǒ nǐ zài Guǎngdōng huò Fújiàn de chálóu hē zǎochá, dāng biérén gěi nǐ dào chá de shíhou, nǐ huì fāxiàn dāngdìrén chángcháng bǎ shízhǐ hé zhōngzhǐ wānqū, qīngqīng qiāo liǎng xià zhuōmiàn. Zhège yǒuqù de dòngzuò jiào "kòu chá lǐ". Chuánshuō Qīngcháo Qiánlóng huángdì wēifú sīfǎng shí, zài cháguǎn qīnzì gěi dàchén dào chá. Dàchén bù gǎn bàolù huángdì de shēnfèn, yòu bù néng zhíjiē xiàguì xiè\'ēn, zhǐhǎo língjī yídòng, yòng wānqū de shǒuzhǐ dàitì shuāngtuǐ guìbài, qīngqīng qiāo zhuō biǎoshì gǎnxiè. Zhège wēnnuǎn yòu jiǎngjiu lǐmào de xíguàn yìzhí liúchuán dào jīntiān, chéngwéi Zhōngguó chá wénhuà lǐ zuì mírén de xìjié zhī yī.',
    passage_vi:
      'Nếu bạn đi uống trà sáng ở quán trà Quảng Đông hay Phúc Kiến, khi người khác rót trà cho mình, bạn sẽ thấy người bản địa thường gập ngón trỏ và ngón giữa lại, gõ nhẹ hai cái lên mặt bàn. Động tác thú vị này gọi là “Khấu trà lễ”. Tương truyền khi vua Càn Long nhà Thanh vi hành, ngài đích thân rót trà cho đại thần trong quán trà. Đại thần không dám lộ thân phận nhà vua nhưng cũng không thể quỳ lạy tạ ơn, bèn nảy ra sáng kiến dùng hai ngón tay gập lại thay cho đôi chân quỳ lạy, gõ nhẹ lên bàn để tỏ lòng cảm ơn. Thói quen ấm áp và tinh tế này lưu truyền đến tận hôm nay, trở thành một trong những chi tiết duyên dáng nhất của văn hóa trà Trung Hoa.',
    highlighted_words: ['习惯', '礼貌', '感谢', '文化', '细节'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Động tác gập ngón tay gõ nhẹ lên bàn khi được rót trà mang ý nghĩa gì?',
        options: [
          'Bày tỏ lời cảm ơn người rót trà một cách lịch sự',
          'Ra hiệu rằng trà quá nóng',
          'Gọi nhân viên tính tiền',
          'Báo rằng đã uống đủ rồi không rót nữa',
        ],
        answer: 'Bày tỏ lời cảm ơn người rót trà một cách lịch sự',
        explanation_vi: 'Đoạn văn viết: 轻轻敲桌表示感谢 (gõ nhẹ lên bàn để tỏ lòng cảm ơn).',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Theo truyền thuyết, nghi thức “Khấu trà lễ” bắt nguồn từ thời vị vua nào?',
        options: ['Vua Càn Long nhà Thanh', 'Tần Thủy Hoàng', 'Võ Tắc Thiên', 'Khổng Tử'],
        answer: 'Vua Càn Long nhà Thanh',
        explanation_vi: 'Câu gốc: 传说清朝乾隆皇帝微服私访时，在茶馆亲自给大臣倒茶.',
      },
    ],
    essay_question_vi:
      'Ở Việt Nam cũng có nét văn hóa uống trà rất thú vị. Bạn hãy viết 2 câu tiếng Trung giới thiệu thói quen uống trà hoặc cà phê của người Việt!',
    essay_hint_vi: 'Gợi ý: 在越南，很多人喜欢一边喝冰咖啡或热茶，一边和朋友聊天。',
  },

  alibaba_hangzhou: {
    title_cn: '杭州与跨境电商：从西湖边走向世界的商业之都',
    title_vi: 'Hàng Châu & Thương mại điện tử: Từ bờ Tây Hồ vươn ra thủ phủ kinh doanh toàn cầu',
    region_tag: 'Hàng Châu · Chiết Giang',
    passage_cn:
      '提到中国的电子商务，大家第一个想到的城市就是杭州。这里不仅有风景如画的西湖，还是众多跨境电商平台的总部所在地。如今，来自世界各地的买家每天都在电商平台上寻找靠谱的供应商，比较报价、查看样品、确认发货时间并跟踪国际物流。有趣的是，在杭州和附近的义乌，很多年轻的创业者通过手机直播向全球客户介绍产品，从下单到清关发货，速度比十年前快了好几倍，让跨国采购变得越来越方便。',
    passage_pinyin:
      'Tídào Zhōngguó de diànzǐ shāngwù, dàjiā dì yī gè xiǎngdào de chéngshì jiùshì Hángzhōu. Zhèlǐ bùjǐn yǒu fēngjǐng rúhuà de Xīhú, hái shì zhòngduō kuàjìng diànshāng píngtái de zǒngbù suǒzàidì. Rújīn, láizì shìjiè gèdì de mǎijiā měitiān dōu zài diànshāng píngtái shàng xúnzhǎo kàopǔ de gōngyìngshāng, bǐjiào bàojià, chákàn yàngpǐn, quèrèn fāhuò shíjiān bìng gēnzōng guójì wùliú. Yǒuqù de shì, zài Hángzhōu hé fùjìn de Yìwū, hěn duō niánqīng de chuàngyèzhě tōngguò shǒujī zhíbō xiàng quánqiú kèhù jièshào chǎnpǐn, cóng xiàdān dào qīngguān fāhuò, sùdù bǐ shí nián qián kuài le hǎo jǐ bèi, ràng kuàguó cǎigòu biànde yuèláiyuè fāngbiàn.',
    passage_vi:
      'Nhắc đến thương mại điện tử Trung Quốc, thành phố đầu tiên mọi người nghĩ đến chính là Hàng Châu. Nơi đây không chỉ có Tây Hồ đẹp như tranh mà còn là trụ sở của nhiều nền tảng thương mại điện tử xuyên biên giới hàng đầu. Ngày nay, người mua từ khắp nơi trên thế giới mỗi ngày đều lên các sàn giao dịch tìm nhà cung cấp uy tín, so sánh báo giá, xem hàng mẫu, chốt lịch giao hàng và theo dõi vận chuyển quốc tế. Điều thú vị là ở Hàng Châu và Nghĩa Ô lân cận, nhiều nhà khởi nghiệp trẻ livestream bằng điện thoại giới thiệu sản phẩm tới khách toàn cầu; từ lúc đặt đơn đến thông quan xuất hàng nhanh gấp nhiều lần so với 10 năm trước, giúp việc thu mua xuyên biên giới ngày càng thuận tiện.',
    highlighted_words: ['电子商务', '供应商', '报价', '样品', '发货', '物流', '清关', '采购'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Người mua toàn cầu thường làm những bước nào trên các nền tảng thương mại điện tử theo đoạn văn?',
        options: [
          'Tìm nhà cung cấp, so sánh báo giá, xem hàng mẫu, chốt giao hàng và theo dõi vận chuyển',
          'Chỉ xem cảnh đẹp Tây Hồ qua mạng',
          'Chỉ mua đồ ăn sáng trực tiếp tại cửa hàng',
          'Không cần xem hàng mẫu trước khi đặt đơn',
        ],
        answer: 'Tìm nhà cung cấp, so sánh báo giá, xem hàng mẫu, chốt giao hàng và theo dõi vận chuyển',
        explanation_vi: 'Câu gốc: 寻找靠谱的供应商，比较报价、查看样品、确认发货时间并跟踪国际物流.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Các nhà khởi nghiệp trẻ ở Hàng Châu và Nghĩa Ô giới thiệu sản phẩm bằng cách nào?',
        options: [
          'Livestream trực tiếp bằng điện thoại tới khách hàng toàn cầu',
          'Chỉ gửi thư tay qua bưu điện',
          'Đóng cửa hàng không bán trực tuyến',
          'Chỉ bán cho khách sống tại Tây Hồ',
        ],
        answer: 'Livestream trực tiếp bằng điện thoại tới khách hàng toàn cầu',
        explanation_vi: 'Đoạn văn nêu: 通过手机直播向全球客户介绍产品.',
      },
    ],
    essay_question_vi:
      'Khi đặt hàng từ nhà cung cấp Trung Quốc qua thương mại điện tử, bước nào bạn thấy quan trọng nhất (xem mẫu, chốt giá hay vận chuyển)? Viết 2–3 câu tiếng Trung nhé!',
    essay_hint_vi: 'Gợi ý: 我觉得下单前先看样品非常重要，这样可以保证产品质量，也能和供应商建立长期合作。',
  },

  world_festivals: {
    title_cn: '世界奇妙节日：哈尔滨冰雪大世界与泰国泼水节',
    title_vi: 'Lễ hội kỳ thú thế giới: Thế giới Băng Tuyết Cáp Nhĩ Tân & Lễ hội Té nước',
    region_tag: 'Cáp Nhĩ Tân · Đông Nam Á',
    passage_cn:
      '世界各地都有令人难忘的特色节日。每年冬天，中国东北的哈尔滨会用松花江里采来的天然冰块，建起一座像童话城堡一样的“冰雪大世界”。即使气温降到零下二十多度，夜晚五彩缤纷的冰灯依然吸引着无数游客拍照打卡。而在温暖的东南亚，每年四月的泼水节正好相反：人们走上街头互相泼洒清水，水花越大，代表送出的祝福越多！一冷一热，却都体现了人类热爱生活、互相祝福的共同心愿。',
    passage_pinyin:
      'Shìjiè gèdì dōu yǒu lìng rén nánwàng de tèsè jiérì. Měinián dōngtiān, Zhōngguó Dōngběi de Hā\'ěrbīn huì yòng Sōnghuājiāng lǐ cǎi lái de tiānrán bīngkuài, jiàn qǐ yí zuò xiàng tónghuà chéngbǎo yíyàng de "Bīngxuě Dàshìjiè". Jíshǐ qìwēn jiàng dào língxià èrshí duō dù, yèwǎn wǔcǎi bīnfēn de bīngdēng yīrán xīyǐn zhe wúshù yóukè pāizhào dǎkǎ. Ér zài wēnnuǎn de Dōngnányà, měinián sìyuè de Pōshuǐjié zhènghǎo xiāngfǎn: rénmen zǒu shàng jiētóu hùxiāng pōsǎ qīngshuǐ, shuǐhuā yuè dà, dàibiǎo sòng chū de zhùfú yuè duō! Yì lěng yì rè, què dōu tǐxiàn le rénlèi rè\'ài shēnghuó, hùxiāng zhùfú de gòngtóng xīnyuàn.',
    passage_vi:
      'Khắp nơi trên thế giới đều có những lễ hội đặc sắc khó quên. Mỗi mùa đông, Cáp Nhĩ Tân vùng Đông Bắc Trung Quốc lại dùng những khối băng tự nhiên cắt từ sông Tùng Hoa dựng nên một “Thế giới Băng Tuyết” tựa lâu đài cổ tích. Dù nhiệt độ xuống dưới âm 20 độ C, đèn băng rực rỡ về đêm vẫn thu hút vô số du khách chụp ảnh check-in. Trái ngược hoàn toàn ở vùng Đông Nam Á ấm áp, lễ hội Té nước tháng 4 khiến mọi người xuống phố té nước sạch vào nhau — tia nước càng lớn càng tượng trưng cho lời chúc phúc càng nhiều! Một lạnh một nóng, nhưng cả hai đều thể hiện ước nguyện chung của con người: yêu đời và chúc lành cho nhau.',
    highlighted_words: ['节日', '游客', '代表', '祝福', '生活'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Các khối băng xây nên Thế giới Băng Tuyết Cáp Nhĩ Tân được lấy từ đâu?',
        options: [
          'Băng tự nhiên khai thác từ sông Tùng Hoa',
          'Chở bằng máy bay từ Bắc Cực',
          'Làm bằng nhựa trong suốt',
          'Nhập từ Đông Nam Á',
        ],
        answer: 'Băng tự nhiên khai thác từ sông Tùng Hoa',
        explanation_vi: 'Câu gốc: 用松花江里采来的天然冰块.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Trong lễ hội Té nước, tia nước bắn càng lớn tượng trưng cho điều gì?',
        options: [
          'Gửi trao càng nhiều lời chúc phúc tốt lành',
          'Trời sắp có bão lớn',
          'Thể hiện sự giận dữ',
          'Chấm dứt lễ hội ngay lập tức',
        ],
        answer: 'Gửi trao càng nhiều lời chúc phúc tốt lành',
        explanation_vi: 'Câu gốc: 水花越大，代表送出的祝福越多！',
      },
    ],
    essay_question_vi:
      'Giữa Lễ hội Băng Tuyết Cáp Nhĩ Tân (lạnh -20°C) và Lễ hội Té nước (nóng rực rỡ), bạn thích tham gia lễ hội nào hơn? Viết 2 câu tiếng Trung giải thích nhé!',
    essay_hint_vi: 'Gợi ý: 我更想去哈尔滨看冰雪大世界，因为我想亲眼看看五彩缤纷的冰灯。',
  },

  chinese_etiquette: {
    title_cn: '中国数字里的文化密码：为什么大家偏爱 6、8、9？',
    title_vi: 'Mật mã văn hóa trong con số Trung Hoa: Vì sao mọi người mê số 6, 8, 9?',
    region_tag: 'Văn hóa Trung Hoa',
    passage_cn:
      '和中国朋友做生意或聊天时，你会发现中国人对数字非常有讲究。在中文里，数字“8”的发音和“发财”的“发”很像，所以商店开业、买手机号甚至选车牌，大家都特别喜欢带8的数字。数字“6”代表“六六大顺”，意思是万事顺利，微信上发66.6元红包表示祝你一切顺利。而“9”与“久”同音，象征长长久久，所以情侣常常在九月九日或送九十九朵玫瑰来表达真挚的感情。了解这些小细节，会让你的跨文化交流更加得心应手！',
    passage_pinyin:
      'Hé Zhōngguó péngyou zuò shēngyi huò liáotiān shí, nǐ huì fāxiàn Zhōngguórén duì shùzì fēicháng yǒu jiǎngjiu. Zài Zhōngwén lǐ, shùzì "8" de fāyīn hé "fācái" de "fā" hěn xiàng, suǒyǐ shāngdiàn kāiyè, mǎi shǒujīhào shènzhì xuǎn chēpái, dàjiā dōu tèbié xǐhuan dài 8 de shùzì. Shùzì "6" dàibiǎo "liùliù dàshùn", yìsi shì wànshì shùnlì, Wēixìn shàng fā 66.6 yuán hóngbāo biǎoshì zhù nǐ yíqiè shùnlì. Ér "9" yǔ "jiǔ" tóngyīn, xiàngzhēng chángcháng jiǔjiǔ, suǒyǐ qínglǚ chángcháng zài jiǔyuè jiǔrì huò sòng jiǔshíjiǔ duǒ méiguī lái biǎodá zhēnzhì de gǎnqíng. Liǎojiě zhèxiē xiǎo xìjié, huì ràng nǐ de kuà wénhuà jiāoliú gèngjiā déxīn yìngshǒu!',
    passage_vi:
      'Khi kinh doanh hay trò chuyện với bạn Trung Quốc, bạn sẽ nhận ra người Trung Quốc cực kỳ tinh ý với các con số. Trong tiếng Trung, số “8” phát âm gần giống chữ “phát” trong “phát tài”, nên khai trương cửa hàng, chọn số điện thoại hay biển số xe ai cũng thích có số 8. Số “6” tượng trưng cho “lục lục đại thuận”, nghĩa là vạn sự hanh thông; lì xì WeChat 66,6 tệ là lời chúc mọi việc thuận buồm xuôi gió. Còn số “9” đồng âm với chữ “cửu” (lâu dài), tượng trưng cho bền lâu mãi mãi, nên các cặp đôi hay tặng 99 bông hoa hồng để bày tỏ tình cảm chân thành. Hiểu những chi tiết nhỏ này sẽ giúp giao tiếp liên văn hóa của bạn trôi chảy hơn rất nhiều!',
    highlighted_words: ['数字', '顺利', '代表', '交流', '文化'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Gửi lì xì WeChat 66,6 tệ mang ý nghĩa chúc điều gì?',
        options: [
          'Chúc mọi việc thuận lợi, hanh thông (六六大顺)',
          'Chúc đi du lịch 6 nước',
          'Mời ăn 6 món ăn',
          'Nhắc trả nợ vào ngày mùng 6',
        ],
        answer: 'Chúc mọi việc thuận lợi, hanh thông (六六大顺)',
        explanation_vi: 'Đoạn văn viết: 微信上发66.6元红包表示祝你一切顺利.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Vì sao các cặp đôi thích tặng 99 bông hoa hồng?',
        options: [
          'Vì số 9 đồng âm với chữ “久” (lâu dài, bền chặt)',
          'Vì hoa hồng bán theo bó 99 bông mới rẻ',
          'Vì số 9 nghĩa là phát tài',
          'Vì tháng 9 là mùa xuân',
        ],
        answer: 'Vì số 9 đồng âm với chữ “久” (lâu dài, bền chặt)',
        explanation_vi: 'Câu gốc: “9”与“久”同音，象征长长久久.',
      },
    ],
    essay_question_vi:
      'Bạn thích con số may mắn nào nhất khi chọn số điện thoại hoặc ngày khai trương? Hãy viết 2 câu tiếng Trung chia sẻ lý do nhé!',
    essay_hint_vi: 'Gợi ý: 我最喜欢的数字是8和6，因为我希望生意顺顺利利、越来越红火！',
  },

  world_wonders_travel: {
    title_cn: '人间仙境：张家界的“阿凡达悬浮山”与五彩九寨沟',
    title_vi: 'Chốn bồng lai hạ giới: Núi bay Avatar Trương Gia Giới & Cửu Trại Câu ngũ sắc',
    region_tag: 'Hồ Nam · Tứ Xuyên · Trung Quốc',
    passage_cn:
      '在中国众多自然奇观中，湖南的张家界和四川的九寨沟最让世界各地的游客向往。张家界拥有三千多座拔地而起的石峰，云雾缭绕时就像漂浮在空中的仙山，著名科幻电影《阿凡达》里的“悬浮山”正是从这里的风景获得了灵感。而位于四川高原的九寨沟，则以五彩缤纷的高山湖泊闻名天下：湖水清澈见底，在阳光下会呈现出蓝、绿、黄等不同色彩，倒映着雪山与红叶，美得像一幅流动的油画。如果你热爱旅游和古镇历史，这两个世界级奇观绝对值得放进一生必去的旅行清单！',
    passage_pinyin:
      'Zài Zhōngguó zhòngduō zìrán qíguān zhōng, Húnán de Zhāngjiājiè hé Sìchuān de Jiǔzhàigōu zuì ràng shìjiè gèdì de yóukè xiàngwǎng. Zhāngjiājiè yōngyǒu sānqiān duō zuò bádì\'érqǐ de shífēng, yúnwù liáorào shí jiù xiàng piāofú zài kōngzhōng de xiānshān, zhùmíng kēhuàn diànyǐng "Āfándá" lǐ de "xuánfúshān" zhèngshì cóng zhèlǐ de fēngjǐng huòdé le línggǎn. Ér wèiyú Sìchuān gāoyuán de Jiǔzhàigōu, zé yǐ wǔcǎi bīnfēn de gāoshān húpō wénmíng tiānxià: húshuǐ qīngchè jiàndǐ, zài yángguāng xià huì chéngxiàn chū lán, lǜ, huáng děng bùtóng sècǎi, dàoyìng zhe xuěshān yǔ hóngyè, měi de xiàng yì fú liúdòng de yóuhuà. Rúguǒ nǐ rè\'ài lǚyóu hé gǔzhèn lìshǐ, zhè liǎng gè shìjièjí qíguān juéduì zhídé fàng jìn yìshēng bì qù de lǚxíng qīngdān!',
    passage_vi:
      'Trong vô vàn kỳ quan thiên nhiên ở Trung Quốc, Trương Gia Giới (Hồ Nam) và Cửu Trại Câu (Tứ Xuyên) là hai điểm đến khiến du khách khắp thế giới khao khát nhất. Trương Gia Giới sở hữu hơn ba nghìn cột đá vươn thẳng lên trời; khi mây mù giăng kín trông tựa tiên sơn lơ lửng giữa không trung — những “ngọn núi bay” trong siêu phẩm điện ảnh Avatar chính là lấy cảm hứng từ phong cảnh nơi đây. Còn Cửu Trại Câu nằm trên cao nguyên Tứ Xuyên lại nổi tiếng khắp thiên hạ với hệ thống hồ núi cao ngũ sắc: nước hồ trong vắt thấy đáy, dưới nắng ánh lên đủ sắc xanh lam, lục, vàng, soi bóng núi tuyết và lá đỏ đẹp như bức tranh sơn dầu chuyển động. Nếu bạn yêu du lịch và lịch sử cổ trấn, hai kỳ quan tầm cỡ thế giới này chắc chắn xứng đáng có mặt trong danh sách phải đi một lần trong đời!',
    highlighted_words: ['游客', '风景', '灵感', '清澈', '旅游', '世界'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Cảnh đẹp “núi bay” (悬浮山) trong bộ phim Avatar được lấy cảm hứng từ địa danh nào?',
        options: [
          'Hơn 3.000 cột đá mây phủ ở Trương Gia Giới (Hồ Nam)',
          'Cáp Nhĩ Tân vùng Đông Bắc Trung Quốc',
          'Bờ Tây Hồ ở Hàng Châu',
          'Phố cổ Thành Đô',
        ],
        answer: 'Hơn 3.000 cột đá mây phủ ở Trương Gia Giới (Hồ Nam)',
        explanation_vi: 'Đoạn văn nêu rõ: 张家界拥有三千多座拔地而起的石峰……《阿凡达》里的“悬浮山”正是从这里的风景获得了灵感.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Nét đặc trưng nổi tiếng nhất của Cửu Trại Câu (Tứ Xuyên) trong bài đọc là gì?',
        options: [
          'Hồ núi cao trong vắt ánh lên nhiều màu xanh, lục, vàng soi bóng núi tuyết lá đỏ',
          'Tàu điện chạy xuyên qua tòa nhà 19 tầng',
          'Những khu chợ sỉ điện tử hoạt động suốt đêm',
          'Sa mạc cát đỏ không có nước',
        ],
        answer: 'Hồ núi cao trong vắt ánh lên nhiều màu xanh, lục, vàng soi bóng núi tuyết lá đỏ',
        explanation_vi: 'Câu gốc: 九寨沟以五彩缤纷的高山湖泊闻名天下：湖水清澈见底，在阳光下会呈现出蓝、绿、黄等不同色彩.',
      },
    ],
    essay_question_vi:
      'Giữa kỳ quan núi đá Trương Gia Giới và hồ ngũ sắc Cửu Trại Câu, bạn muốn đi đâu trước? Hãy viết 2–3 câu tiếng Trung (có thể dùng: 旅游, 风景, 喜欢, 世界).',
    essay_hint_vi: 'Gợi ý: 我最想去九寨沟旅游，因为那里的湖水清澈见底，风景美得像一幅画！',
  },

  china_youth_life: {
    title_cn: '当代中国年轻人的周末：手捧奶茶，来一场老街 Citywalk！',
    title_vi: 'Cuối tuần của giới trẻ Trung Quốc: Tay cầm trà sữa, dạo Citywalk phố cổ & check-in',
    region_tag: 'Thành Đô · Thượng Hải · Trung Quốc',
    passage_cn:
      '如果你想了解当代中国年轻人的日常生活，从一杯奶茶和一场“Citywalk（城市漫步）”开始最合适不过了。在上海的梧桐老街或成都的宽窄巷子里，周末总能看到三五成群的年轻人手里拿着冰镇果茶或鲜奶茶，悠闲地逛着独立书店、复古咖啡馆和创意小店。他们不再一味赶热门景点，而是喜欢放慢脚步，用手机拍下街角温暖的阳光和有趣的招牌，发到社交网络上“打卡”分享。这种轻松自在、注重生活品质的时尚方式，已经成为中国大城市里一道充满活力的风景线。',
    passage_pinyin:
      'Rúguǒ nǐ xiǎng liǎojiě dāngdài Zhōngguó niánqīngrén de rìcháng shēnghuó, cóng yì bēi nǎichá hé yì chǎng "Citywalk (chéngshì mànbù)" kāishǐ zuì héshì búguò le. Zài Shànghǎi de wútóng lǎojiē huò Chéngdū de Kuānzhǎi Xiàngzi lǐ, zhōumò zǒng néng kàndào sānwǔ chéngqún de niánqīngrén shǒulǐ ná zhe bīngzhèn guǒchá huò xiān nǎichá, yōuxián de guàng zhe dúlì shūdiàn, fùgǔ kāfēiguǎn hé chuàngyì xiǎodiàn. Tāmen búzài yíwèi gǎn rèmén jǐngdiǎn, érshì xǐhuan fàngmàn jiǎobù, yòng shǒujī pāi xià jiējiǎo wēnnuǎn de yángguāng hé yǒuqù de zhāopái, fā dào shèjiāo wǎngluò shàng "dǎkǎ" fēnxiǎng. Zhè zhǒng qīngsōng zìzài, zhùzhòng shēnghuó pǐnzhì de shíshàng fāngshì, yǐjīng chéngwéi Zhōngguó dà chéngshì lǐ yí dào chōngmǎn huólì de fēngjǐngxiàn.',
    passage_vi:
      'Nếu muốn hiểu đời sống thường nhật của giới trẻ Trung Quốc hiện nay, bắt đầu từ một ly trà sữa và một buổi “Citywalk (dạo bộ phố phường)” là chuẩn xác nhất. Trên những con phố rợp bóng ngô đồng ở Thượng Hải hay ngõ Khoan Trách tại Thành Đô, cuối tuần lúc nào cũng thấy từng nhóm bạn trẻ tay cầm trà trái cây mát lạnh hoặc trà sữa tươi, thong thả ghé hiệu sách độc lập, quán cà phê vintage và các tiệm nhỏ sáng tạo. Họ không còn chạy vội qua các điểm du lịch đông đúc mà thích đi chậm lại, dùng điện thoại chụp vệt nắng ấm góc phố hay tấm biển hiệu thú vị rồi đăng lên mạng xã hội “check-in” (打卡) chia sẻ. Lối sống thời thượng nhẹ nhàng, chú trọng chất lượng trải nghiệm này đã trở thành một nét chấm phá đầy sức sống ở các đô thị lớn Trung Quốc.',
    highlighted_words: ['年轻人', '奶茶', '生活', '网络', '时尚'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Trào lưu “Citywalk” (城市漫步) của giới trẻ ở Thượng Hải và Thành Đô có đặc điểm gì?',
        options: [
          'Đi chậm rãi dạo phố cổ, cầm trà sữa ghé tiệm sách, quán cà phê nhỏ và chụp ảnh góc phố',
          'Chạy đua marathon qua 10 điểm du lịch trong một buổi sáng',
          'Chỉ ngồi trong nhà xem TV không ra ngoài',
          'Bắt buộc phải đi bằng tàu cao tốc liên tỉnh',
        ],
        answer: 'Đi chậm rãi dạo phố cổ, cầm trà sữa ghé tiệm sách, quán cà phê nhỏ và chụp ảnh góc phố',
        explanation_vi: 'Đoạn văn viết: 不再一味赶热门景点，而是喜欢放慢脚步，悠闲地逛着独立书店、复古咖啡馆和创意小店.',
      },
      {
        id: 'cr_mc_2',
        question_vi: 'Từ “打卡” {{py:(dǎkǎ)}} trong bài đọc được giới trẻ dùng với nghĩa nào?',
        options: [
          'Chụp ảnh check-in tại quán đẹp/góc phố rồi chia sẻ lên mạng xã hội',
          'Quẹt thẻ đi làm vào buổi sáng ở nhà máy',
          'Rút tiền mặt tại cây ATM',
          'Mua vé xem phim ngoài rạp',
        ],
        answer: 'Chụp ảnh check-in tại quán đẹp/góc phố rồi chia sẻ lên mạng xã hội',
        explanation_vi: 'Câu gốc: 用手机拍下街角温暖的阳光和有趣的招牌，发到社交网络上“打卡”分享.',
      },
    ],
    essay_question_vi:
      'Cuối tuần bạn có thích đi dạo phố (Citywalk), uống trà sữa hay cà phê cùng bạn bè không? Hãy viết 2–3 câu tiếng Trung chia sẻ thói quen cuối tuần của bạn nhé!',
    essay_hint_vi: 'Gợi ý: 周末我喜欢和朋友一起喝奶茶，在老街慢慢散步、拍照打卡，感觉非常放松！',
  },
};

// Alternate Cultural Readings so consecutive seeds rotate passages, MC questions & essays
const ALT_OFFLINE_READINGS = {
  unique_china: {
    title_cn: '中国公园的傍晚：热闹的“广场舞”与相亲角',
    title_vi: 'Buổi chiều công viên Trung Quốc: Vũ điệu quảng trường sôi động & góc mai mối',
    region_tag: 'Bắc Kinh · Thượng Hải · Trung Quốc',
    passage_cn:
      '每天傍晚吃完晚饭，如果你走进中国的公园或社区广场，一定会听到欢快的音乐声。成群结队的阿姨和大叔排成整齐的队列，跟着节奏跳起充满活力的“广场舞”。对许多退休老人来说，这不仅是锻炼身体的好习惯，也是结交新朋友的温暖社交方式。而在上海人民公园等大城市里，周末还有独特的“相亲角”：父母们把子女的简介贴在雨伞上，互相交流条件，希望能为忙碌的年轻人牵线搭桥。一动一静，展现了中国城市生活里最接地气的人情味。',
    passage_pinyin:
      'Měitiān bàngwǎn chīwán wǎnfàn, rúguǒ nǐ zǒujìn Zhōngguó de gōngyuán huò shèqū guǎngchǎng, yídìng huì tīngdào huānkuài de yīnyuèshēng. Chéngqúnjiéduì de āyí hé dàshū páichéng zhěngqí de duìliè, gēnzhe jiézòu tiàoqǐ chōngmǎn huólì de "guǎngchǎngwǔ". Duì xǔduō tuìxiū lǎorén lái shuō, zhè bùjǐn shì duànliàn shēntǐ de hǎo xíguàn, yě shì jiéjiāo xīn péngyou de wēnnuǎn shèjiāo fāngshì. Ér zài Shànghǎi Rénmín Gōngyuán děng dà chéngshì lǐ, zhōumò hái yǒu dútè de "xiāngqīnjiǎo": fùmǔmen bǎ zǐnǚ de jiǎnjiè tiē zài yǔsǎn shàng, hùxiāng jiāoliú tiáojiàn, xīwàng néng wèi mánglù de niánqīngrén qiānxiàn dāqiáo. Yí dòng yí jìng, zhǎnxiàn le Zhōngguó chéngshì shēnghuó lǐ zuì jiēdìqì de rénqíngwèi.',
    passage_vi:
      'Mỗi chiều tối sau bữa cơm, bước vào công viên hay quảng trường khu dân cư ở Trung Quốc bạn sẽ nghe ngay tiếng nhạc rộn ràng. Từng tốp cô chú xếp hàng ngay ngắn, nhảy theo điệu “vũ điệu quảng trường” tràn đầy năng lượng. Với nhiều người về hưu, đây vừa là thói quen rèn luyện sức khỏe vừa là cách kết bạn ấm áp. Còn tại các công viên lớn như Công viên Nhân dân Thượng Hải, cuối tuần có “góc mai mối” độc đáo: các bậc cha mẹ dán hồ sơ giới thiệu con cái lên chiếc ô mở rộng để trò chuyện, mong se duyên cho lớp trẻ bận rộn.',
    highlighted_words: ['广场舞', '习惯', '朋友', '交流', '生活'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Với nhiều người lớn tuổi Trung Quốc, nhảy “广场舞” {{py:(guǎngchǎngwǔ)}} mang lại hai lợi ích chính nào?',
        options: [
          'Rèn luyện sức khỏe và kết giao thêm bạn bè mới',
          'Kiếm tiền biểu diễn chuyên nghiệp ở rạp hát',
          'Thi đấu giải thể thao quốc tế',
          'Thay thế hoàn toàn bữa cơm tối',
        ],
        answer: 'Rèn luyện sức khỏe và kết giao thêm bạn bè mới',
        explanation_vi: 'Đoạn văn viết: 这不仅是锻炼身体的好习惯，也是结交新朋友的温暖社交方式.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Tại “góc mai mối” ở công viên Thượng Hải, các bậc phụ huynh thường dán thông tin con cái ở đâu?',
        options: [
          'Dán lên mặt những chiếc ô mở sẵn đặt trên lối đi',
          'Dán lên cửa xe buýt công cộng',
          'Gửi qua báo giấy mỗi sáng',
          'Treo trên ngọn cây cao nhất',
        ],
        answer: 'Dán lên mặt những chiếc ô mở sẵn đặt trên lối đi',
        explanation_vi: 'Câu gốc: 父母们把子女的简介贴在雨伞上，互相交流条件.',
      },
    ],
    essay_question_vi: 'Buổi chiều tối ở khu bạn sống mọi người hay tập thể dục hay sinh hoạt cộng đồng thế nào? Hãy viết 2–3 câu tiếng Trung chia sẻ nhé!',
    essay_hint_vi: 'Gợi ý: 每天傍晚，我家附近的公园里有很多人散步、慢跑，气氛非常热闹。',
  },

  street_food_tea: {
    title_cn: '成都的灵魂美食：麻辣火锅与香油蒜泥蘸料',
    title_vi: 'Linh hồn ẩm thực Thành Đô: Lẩu cay Tứ Xuyên & chén nước chấm dầu mè tỏi băm',
    region_tag: 'Thành Đô · Tứ Xuyên',
    passage_cn:
      '去四川成都旅游，绝对不能错过热气腾腾的麻辣火锅。很多人以为四川火锅只有“辣”，其实当地人最讲究的是“麻”与“香”的平衡——花椒带来微微发麻的口感，牛油锅底越煮越醇厚。更有趣的是四川人的蘸料秘诀：他们不会放太多酱油，而是在小碗里倒满香油，加上蒜泥、香菜和一点点醋。香油不仅能瞬间给刚捞出来的烫菜降温，还能保护肠胃、衬托食材本身的鲜味。围着红彤彤的火锅边吃边聊，正是成都慢生活最迷人的打开方式！',
    passage_pinyin:
      'Qù Sìchuān Chéngdū lǚyóu, juéduì bù néng cuòguò rèqì téngténg de málà huǒguō. Hěn duō rén yǐwéi Sìchuān huǒguō zhǐyǒu "là", qíshí dāngdìrén zuì jiǎngjiu de shì "má" yǔ "xiāng" de pínghéng — huājiāo dàilái wēiwēi fāmá de kǒugǎn, niúyóu guōdǐ yuè zhǔ yuè chúnhòu. Gèng yǒuqù de shì Sìchuānrén de zhànliào mìjué: tāmen búhuì fàng tài duō jiàngyóu, érshì zài xiǎowǎn lǐ dàomǎn xiāngyóu, jiāshàng suànní, xiāngcài hé yìdiǎndiǎn cù. Xiāngyóu bùjǐn néng shùnjiān gěi gāng lāo chūlái de tàng cài jiàngwēn, hái néng bǎohù chángwèi, chèntuō shícái běnshēn de xiānwèi. Wéizhe hóngtōngtōng de huǒguō biān chī biān liáo, zhèngshì Chéngdū màn shēnghuó zuì mírén de dǎkāi fāngshì!',
    passage_vi:
      'Du lịch Thành Đô (Tứ Xuyên) tuyệt đối không thể bỏ lỡ nồi lẩu cay nghi ngút khói. Nhiều người tưởng lẩu Tứ Xuyên chỉ có vị cay, nhưng người bản địa coi trọng sự cân bằng giữa tê nhẹ của hoa tiêu và hương thơm đậm đà của cốt lẩu. Bí quyết thú vị nằm ở chén nước chấm: họ rót dầu mè thơm cùng tỏi băm, rau mùi và chút giấm — dầu mè giúp làm dịu độ nóng của đồ ăn vừa gắp ra, bảo vệ dạ dày và tôn vị ngọt tự nhiên của nguyên liệu.',
    highlighted_words: ['火锅', '旅游', '香油', '保护', '生活'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Vì sao người Tứ Xuyên hay dùng dầu mè (香油) làm nước chấm chính khi ăn lẩu cay?',
        options: [
          'Giúp làm nguội nhanh đồ ăn nóng, dịu dạ dày và dậy vị thơm nguyên liệu',
          'Vì ở Tứ Xuyên không bán muối hay giấm',
          'Để làm món ăn cay gấp đôi',
          'Chỉ dùng để trang trí bàn tiệc',
        ],
        answer: 'Giúp làm nguội nhanh đồ ăn nóng, dịu dạ dày và dậy vị thơm nguyên liệu',
        explanation_vi: 'Câu gốc: 香油不仅能瞬间给刚捞出来的烫菜降温，还能保护肠胃、衬托食材本身的鲜味.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Gia vị nào tạo nên cảm giác “tê nhẹ đầu lưỡi” (麻) đặc trưng của lẩu Tứ Xuyên?',
        options: ['Hoa tiêu (花椒)', 'Đường phèn', 'Trà xanh', 'Hạt sen'],
        answer: 'Hoa tiêu (花椒)',
        explanation_vi: 'Đoạn văn nêu: 花椒带来微微发麻的口感.',
      },
    ],
    essay_question_vi: 'Bạn có ăn được đồ cay không? Hãy viết 2 câu tiếng Trung giới thiệu món lẩu hoặc món ăn bạn yêu thích!',
    essay_hint_vi: 'Gợi ý: 我很喜欢和朋友一起吃火锅，虽然不太能吃辣，但觉得特别香！',
  },

  alibaba_hangzhou: {
    title_cn: '义乌国际商贸城：连通全球买家的“世界超市”',
    title_vi: 'Chợ thương mại quốc tế Nghĩa Ô: “Siêu thị thế giới” kết nối nhà mua hàng toàn cầu',
    region_tag: 'Nghĩa Ô · Chiết Giang',
    passage_cn:
      '如果说杭州是数字经济的互联网大脑，那么距离杭州不远的义乌就是名副其实的“世界超市”。义乌国际商贸城拥有七万多个商铺，哪怕你在每个摊位只停留三分钟，每天逛八个小时，也要走上好几个月才能看完！来自亚洲、欧洲和非洲的采购商在这里直接与工厂面对面看样品、谈起订量、确认包装和交期。如今，许多义乌商家不仅会说流利的英语和阿拉伯语，还借助AI工具翻译产品介绍、在跨境电商国际站接单发货，把小商品做成了大生意。',
    passage_pinyin:
      'Rúguǒ shuō Hángzhōu shì shùzì jīngjì de hùliánwǎng dànǎo, nàme jùlí Hángzhōu bù yuǎn de Yìwū jiùshì míngfùqíshí de "shìjiè chāoshì". Yìwū Guójì Shāngmàochéng yōngyǒu qīwàn duō gè shāngpù, nǎpà nǐ zài měi gè tānwèi zhǐ tíngliú sān fēnzhōng, měitiān guàng bā gè xiǎoshí, yě yào zǒu shàng hǎo jǐ gè yuè cái néng kànwán! Láizì Yàzhōu, Ōuzhōu hé Fēizhōu de cǎigòushāng zài zhèlǐ zhíjiē yǔ gōngchǎng miànduìmiàn kàn yàngpǐn, tán qǐdìngliàng, quèrèn bāozhuāng hé jiāoqī. Rújīn, xǔduō Yìwū shāngjiā bùjǐn huì shuō liúlì de Yīngyǔ hé Ālābóyǔ, hái jièzhù AI gōngjù fānyì chǎnpǐn jièshào, zài kuàjìng diànshāng guójìzhàn jiēdān fāhuò, bǎ xiǎo shāngpǐn zuòchéng le dà shēngyi.',
    passage_vi:
      'Nếu Hàng Châu là bộ não Internet của kinh tế số, thì Nghĩa Ô ngay gần đó chính là “siêu thị thế giới” đúng nghĩa. Chợ thương mại quốc tế Nghĩa Ô có hơn 70.000 gian hàng; dù chỉ dừng 3 phút mỗi quầy, đi 8 tiếng mỗi ngày cũng mất nhiều tháng mới xem hết! Nhà thu mua từ khắp châu Á, Âu, Phi trực tiếp gặp xưởng xem hàng mẫu, thương lượng MOQ, chốt bao bì và ngày giao hàng. Ngày nay nhiều tiểu thương Nghĩa Ô còn tận dụng AI dịch giới thiệu sản phẩm và chốt đơn xuất hàng trên các sàn thương mại điện tử quốc tế.',
    highlighted_words: ['跨境电商', '样品', '发货', '工厂', '采购'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Tại chợ Nghĩa Ô, các nhà thu mua quốc tế thường trực tiếp trao đổi những nội dung nào với nhà máy?',
        options: [
          'Xem hàng mẫu, bàn số lượng đặt tối thiểu (MOQ), chốt bao bì và thời hạn giao hàng',
          'Chỉ mua vé tham quan bảo tàng',
          'Thuê khách sạn nghỉ dưỡng mùa đông',
          'Học cách nấu trà đạo',
        ],
        answer: 'Xem hàng mẫu, bàn số lượng đặt tối thiểu (MOQ), chốt bao bì và thời hạn giao hàng',
        explanation_vi: 'Đoạn văn viết: 面对面看样品、谈起订量、确认包装和交期.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Nhiều chủ gian hàng Nghĩa Ô hiện nay tận dụng công cụ gì để mở rộng đơn hàng quốc tế?',
        options: [
          'Ngoại ngữ, công cụ dịch AI và nền tảng thương mại điện tử quốc tế để nhận đơn xuất hàng',
          'Chỉ viết thư tay gửi đường biển',
          'Chỉ bán lẻ trong phạm vi một con phố',
          'Tạm dừng kinh doanh trực tuyến',
        ],
        answer: 'Ngoại ngữ, công cụ dịch AI và nền tảng thương mại điện tử quốc tế để nhận đơn xuất hàng',
        explanation_vi: 'Câu gốc: 借助AI工具翻译产品介绍、在跨境电商国际站接单发货.',
      },
    ],
    essay_question_vi: 'Nếu được sang Nghĩa Ô hoặc Hàng Châu tìm nguồn hàng, bạn muốn tìm mặt hàng nào? Viết 2–3 câu tiếng Trung nhé!',
    essay_hint_vi: 'Gợi ý: 如果去义乌考察，我想找靠谱的工厂供应商，比较样品质量和起订量。',
  },

  world_festivals: {
    title_cn: '元宵节的浪漫：赏花灯、猜灯谜与吃汤圆',
    title_vi: 'Nét lãng mạn Tết Nguyên Tiêu: Ngắm hoa đăng, giải đố đèn lồng & ăn bánh trôi',
    region_tag: 'Trung Hoa · Lễ hội truyền thống',
    passage_cn:
      '每年农历正月十五是中国的元宵节，也标志着春节庆祝活动达到高潮。夜幕降临时，大街小巷和古镇河畔挂满形态各异的彩色花灯，有威武的龙灯、可爱的兔子灯，还有写着汉字谜语的灯笼。人们一边散步赏灯，一边兴致勃勃地“猜灯谜”——猜中了不仅有小奖品，还寓意新年聪明顺遂。回到家后，全家人会围坐在一起吃热乎乎的汤圆，圆滚滚的汤圆读音接近“团圆”，寄托着阖家平安、幸福美满的美好祝愿。',
    passage_pinyin:
      'Měinián nónglì zhēngyuè shíwǔ shì Zhōngguó de Yuánxiāojié, yě biāozhì zhe Chūnjié qìngzhù huódòng dádào gāocháo. Yèmù jiànglín shí, dàjiē xiǎoxiàng hé gǔzhèn hépàn guàmǎn xíngtài gèyì de cǎisè huādēng, yǒu wēiwǔ de lóngdēng, kě\'ài de tùzidēng, hái yǒu xiězhe Hànzì míyǔ de dēnglong. Rénmen yìbiān sànbù shǎngdēng, yìbiān xìngzhì bóbó de "cāi dēngmí" — cāizhòng le bùjǐn yǒu xiǎo jiǎngpǐn, hái yùyì xīnnián cōngming shùnsuì. Huídào jiā hòu, quánjiārén huì wéizuò zài yìqǐ chī rèhūhū de tāngyuán, yuángǔngǔn de tāngyuán dúyīn jiējìn "tuányuán", jìtuō zhe héjiā píng\'ān, xìngfú měimǎn de měihǎo zhùyuàn.',
    passage_vi:
      'Rằm tháng Giêng âm lịch hằng năm là Tết Nguyên Tiêu Trung Quốc, đánh dấu cao trào mùa lễ hội đầu xuân. Khi màn đêm buông xuống, phố xá và ven sông cổ trấn rực sáng muôn kiểu hoa đăng: đèn rồng, đèn thỏ và đèn lồng viết câu đố chữ Hán. Mọi người vừa dạo phố ngắm đèn vừa hào hứng giải đố đèn lồng, rồi quây quần bên gia đình ăn bát bánh trôi nóng hổi — tên gọi “thang viên” gần âm với “đoàn viên”, gửi gắm ước mong cả nhà sum vầy bình an.',
    highlighted_words: ['元宵节', '灯笼', '汤圆', '团圆', '传统'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Món bánh trôi “汤圆” {{py:(tāngyuán)}} dịp Tết Nguyên Tiêu mang biểu tượng gì?',
        options: [
          'Đoàn viên, sum họp gia đình bình an hạnh phúc',
          'Mùa thu hoạch lúa mì',
          'Kỷ niệm ngày khai giảng',
          'Lời chào tạm biệt mùa hè',
        ],
        answer: 'Đoàn viên, sum họp gia đình bình an hạnh phúc',
        explanation_vi: 'Đoạn văn viết: 圆滚滚的汤圆读音接近“团圆”，寄托着阖家平安、幸福美满的美好祝愿.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Hoạt động giải trí nào thường diễn ra ngay bên những chiếc đèn lồng rực rỡ?',
        options: [
          'Giải đố chữ Hán treo trên đèn lồng (猜灯谜)',
          'Đua thuyền rồng trên sông',
          'Trượt tuyết trên núi cao',
          'Đấu giá tranh sơn dầu',
        ],
        answer: 'Giải đố chữ Hán treo trên đèn lồng (猜灯谜)',
        explanation_vi: 'Câu gốc: 人们一边散步赏灯，一边兴致勃勃地“猜灯谜”.',
      },
    ],
    essay_question_vi: 'Ở Việt Nam cũng có lễ hội đèn lồng rất đẹp (như Hội An hay Trung Thu). Hãy viết 2 câu tiếng Trung kể về lễ hội đèn lồng bạn từng thấy!',
    essay_hint_vi: 'Gợi ý: 在越南中秋节，街道上也挂满五颜六色的灯笼，孩子们特别开心！',
  },

  chinese_etiquette: {
    title_cn: '中国商务礼仪小课堂：送礼与称呼的讲究',
    title_vi: 'Lớp học nhỏ về lễ nghi thương mại Trung Hoa: Nghệ thuật tặng quà & cách xưng hô',
    region_tag: 'Giao tiếp & Thương mại',
    passage_cn:
      '和中国合作伙伴初次见面，掌握几个贴心的礼仪细节会立刻拉近距离。首先在称呼上，中国人习惯把姓氏放在职务前面，比如称呼姓李的经理为“李经理”、姓王的老师为“王老师”，递名片或礼物时最好双手奉上以示尊重。其次在送礼方面，茶叶、地方特产和精致文具都很受欢迎，但要注意避开送钟表（因为“送钟”与“送终”同音）以及单独送梨（“分梨”听起来像“分离”）。真诚周到的礼貌，往往比昂贵的礼物更能赢得长期信任。',
    passage_pinyin:
      'Hé Zhōngguó hézuò huǒbàn chūcì jiànmiàn, zhǎngwò jǐ gè tiēxīn de lǐyí xìjié huì lìkè lājìn jùlí. Shǒuxiān zài chēnghu shàng, Zhōngguórén xíguàn bǎ xìngshì fàng zài zhíwù qiánmiàn, bǐrú chēnghu xìng Lǐ de jīnglǐ wéi "Lǐ jīnglǐ", xìng Wáng de lǎoshī wéi "Wáng lǎoshī", dì míngpiàn huò lǐwù shí zuìhǎo shuāngshǒu fèngshàng yǐshì zūnzhòng. Qícì zài sònglǐ fāngmiàn, cháyè, dìfāng tèchǎn hé jīngzhì wénjù dōu hěn shòu huānyíng, dàn yào zhùyì bìkāi sòng zhōngbiǎo (yīnwèi "sòngzhōng" yǔ "sòngzhōng" tóngyīn) yǐjí dāndú sòng lí ("fēnlí" tīng qǐlái xiàng "fēnlí"). Zhēnchéng zhōudào de lǐmào, wǎngwǎng bǐ ángguì de lǐwù gèng néng yíngdé chángqī xìnrèn.',
    passage_vi:
      'Lần đầu gặp đối tác Trung Quốc, nắm vài chi tiết lễ nghi tinh tế sẽ giúp rút ngắn khoảng cách ngay lập tức. Về xưng hô, người Trung Quốc đặt họ trước chức danh như “Lý kinh lý” (李经理), “Vương lão sư” (王老师), khi trao danh thiếp hay quà nên đưa bằng hai tay. Khi tặng quà, trà ngon, đặc sản vùng miền hay văn phòng phẩm tinh tế rất được ưa chuộng, nhưng cần tránh tặng đồng hồ (đồng âm với từ kiêng kỵ) hoặc chia lê (đồng âm với chia ly).',
    highlighted_words: ['合作', '礼貌', '习惯', '细节', '信任'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Khi gọi một quản lý mang họ Lý (李) theo chuẩn giao tiếp Trung Quốc, cách gọi nào đúng?',
        options: ['李经理 (Họ đứng trước chức danh)', '经理李 (Chức danh đứng trước họ)', 'Gọi thẳng tên không kèm chức danh', 'Không bao giờ dùng chức danh'],
        answer: '李经理 (Họ đứng trước chức danh)',
        explanation_vi: 'Đoạn văn nêu: 中国人习惯把姓氏放在职务前面，比如称呼姓李的经理为“李经理”.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Món quà nào được khuyên NÊN TRÁNH tặng đối tác Trung Quốc vì yếu tố đồng âm?',
        options: ['Đồng hồ (钟表)', 'Trà ngon đặc sản', 'Sổ tay & bút ký tinh tế', 'Cà phê đặc sản Việt Nam'],
        answer: 'Đồng hồ (钟表)',
        explanation_vi: 'Câu gốc: 要注意避开送钟表（因为“送钟”与“送终”同音）.',
      },
    ],
    essay_question_vi: 'Nếu chuẩn bị một món quà đặc sản Việt Nam tặng đối tác Trung Quốc, bạn sẽ chọn gì? Viết 2 câu tiếng Trung nhé!',
    essay_hint_vi: 'Gợi ý: 我想送给中国合作伙伴一盒越南咖啡或特产茶叶，希望双方合作愉快！',
  },

  world_wonders_travel: {
    title_cn: '云南丽江古城：小桥流水与纳西族的慢时光',
    title_vi: 'Cổ trấn Lệ Giang (Vân Nam): Cầu nhỏ nước chảy & nhịp sống chậm vùng cao nguyên',
    region_tag: 'Vân Nam · Trung Quốc',
    passage_cn:
      '位于云南高原的丽江古城，已有八百多年历史，是中国保存最完整的古城之一。走进古城，脚下是磨得发亮的五花石板路，抬头便能望见终年积雪的玉龙雪山。最迷人的是纵横交错的清澈溪水——雪山融水穿街过巷，几乎家家门前都有小桥流水、鲜花垂柳。夜晚华灯初上，纳西族传统音乐从木质老宅里悠扬传出，游客们坐在临水茶馆品一杯普洱茶，仿佛时间一下子慢了下来，让人流连忘返。',
    passage_pinyin:
      'Wèiyú Yúnnán gāoyuán de Lìjiāng Gǔchéng, yǐ yǒu bābǎi duō nián lìshǐ, shì Zhōngguó bǎocún zuì wánzhěng de gǔchéng zhī yī. Zǒujìn gǔchéng, jiǎoxià shì mó de fāliàng de wǔhuā shíbǎnlù, táitóu biàn néng wàngjiàn zhōngnián jīxuě de Yùlóng Xuěshān. Zuì mírén de shì zònghéng jiāocuò de qīngchè xīshuǐ — xuěshān róngshuǐ chuān jiē guò xiàng, jīhū jiājiā ménqián dōu yǒu xiǎoqiáo liúshuǐ, xiānhuā chuíliǔ. Yèwǎn huádēng chūshàng, Nàxīzú chuántǒng yīnyuè cóng mùzhì lǎozhái lǐ yōuyáng chuánchū, yóukèmen zuò zài línshuǐ cháguǎn pǐn yì bēi Pǔ\'ěrchá, fǎngfú shíjiān yíxiàzi màn le xiàlái, ràng rén liúlián wàngfǎn.',
    passage_vi:
      'Nằm trên cao nguyên Vân Nam, cổ trấn Lệ Giang đã hơn 800 năm lịch sử và là một trong những cổ trấn được bảo tồn nguyên vẹn nhất Trung Quốc. Bước chân trên con đường lát đá bóng mịn, ngẩng đầu thấy ngay núi tuyết Ngọc Long quanh năm phủ trắng. Dòng suối trong vắt từ băng tuyết tan chảy len lỏi khắp ngõ nhỏ tạo nên khung cảnh cầu gỗ, hoa tươi và liễu rủ trước từng nếp nhà; tối xuống ngồi quán trà ven suối nhâm nhi trà Phổ Nhĩ khiến thời gian như lắng đọng.',
    highlighted_words: ['古城', '历史', '游客', '传统', '时间'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Dòng nước trong vắt chảy len lỏi khắp cổ trấn Lệ Giang bắt nguồn từ đâu?',
        options: [
          'Nước tuyết tan từ núi tuyết Ngọc Long',
          'Nước biển bơm từ phía Đông',
          'Hồ nhân tạo xây năm ngoái',
          'Sông Tùng Hoa ở Đông Bắc',
        ],
        answer: 'Nước tuyết tan từ núi tuyết Ngọc Long',
        explanation_vi: 'Câu gốc: 抬头便能望见终年积雪的玉龙雪山……雪山融水穿街过巷.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Du khách thường làm gì vào buổi tối tại cổ trấn Lệ Giang theo đoạn văn?',
        options: [
          'Ngồi quán trà ven suối thưởng trà Phổ Nhĩ và nghe nhạc truyền thống dân tộc Nạp Tây',
          'Đi siêu thị điện tử mua linh kiện',
          'Xem đua tàu điện 8D',
          'Lặn biển ngắm san hô',
        ],
        answer: 'Ngồi quán trà ven suối thưởng trà Phổ Nhĩ và nghe nhạc truyền thống dân tộc Nạp Tây',
        explanation_vi: 'Đoạn văn nêu: 纳西族传统音乐从木质老宅里悠扬传出，游客们坐在临水茶馆品一杯普洱茶.',
      },
    ],
    essay_question_vi: 'Bạn thích du lịch cổ trấn yên bình hay thành phố hiện đại sôi động hơn? Viết 2 câu tiếng Trung giải thích nhé!',
    essay_hint_vi: 'Gợi ý: 我更喜欢去历史悠久的古镇旅游，因为那里风景安静，可以放松心情。',
  },

  china_youth_life: {
    title_cn: '手机扫一扫：中国日常生活的无现金便利',
    title_vi: 'Quét mã QR một chạm: Nhịp sống không tiền mặt cực tiện lợi tại Trung Quốc',
    region_tag: 'Thâm Quyến · Hàng Châu · Trung Quốc',
    passage_cn:
      '如今到中国出差或旅行，最让人印象深刻的体验之一就是“一部手机走天下”。不管是早点摊买一根油条、坐地铁公交，还是在商场购物、在餐厅扫码点单，大家几乎都习惯用微信或支付宝“扫一扫”完成付款，很少再带厚厚的现金钱包。就连街边租借充电宝和共享单车，也只需要扫码几秒钟就能立刻使用。这种高效率的数字生活方式，让日常出行、办公和跨境商务都变得前所未有的轻松方便。',
    passage_pinyin:
      'Rújīn dào Zhōngguó chūchāi huò lǚxíng, zuì ràng rén yìnxiàng shēnkè de tǐyàn zhī yī jiùshì "yí bù shǒujī zǒu tiānxià". Bùguǎn shì zǎodiǎntān mǎi yì gēn yóutiáo, zuò dìtiě gōngjiāo, háishì zài shāngchǎng gòuwù, zài cāntīng sǎomǎ diǎndān, dàjiā jīhū dōu xíguàn yòng Wēixìn huò Zhīfùbǎo "sǎo yì sǎo" wánchéng fùkuǎn, hěn shǎo zài dài hòuhòu de xiànjīn qiánbāo. Jiù lián jiēbiān zūjiè chōngdiànbǎo hé gòngxiǎng dānchē, yě zhǐ xūyào sǎomǎ jǐ miǎozhōng jiù néng lìkè shǐyòng. Zhè zhǒng gāo xiàolǜ de shùzì shēnghuó fāngshì, ràng rìcháng chūxíng, bàngōng hé kuàjìng shāngwù dōu biànde qiánsuǒwèiyǒu de qīngsōng fāngbiàn.',
    passage_vi:
      'Ngày nay đi công tác hay du lịch Trung Quốc, ấn tượng mạnh nhất là cảnh “một chiếc điện thoại đi khắp nơi”. Từ mua đồ ăn sáng vỉa hè, đi tàu điện ngầm, mua sắm trung tâm thương mại cho tới gọi món tại nhà hàng, ai cũng quen quét mã WeChat hoặc Alipay trong vài giây thay vì mang ví tiền mặt dày cộm. Ngay cả thuê pin sạc dự phòng hay xe đạp công cộng ven đường cũng chỉ mất vài giây quét mã.',
    highlighted_words: ['手机', '习惯', '方便', '效率', '生活'],
    mc_questions: [
      {
        id: 'cr_alt_1',
        question_vi: 'Cụm “一部手机走天下” trong bài đọc mô tả thói quen nào tại Trung Quốc?',
        options: [
          'Chỉ cần một chiếc điện thoại quét mã là có thể thanh toán, đi tàu, gọi món và thuê xe đạp khắp nơi',
          'Mọi người chỉ dùng điện thoại để gọi điện thoại bàn',
          'Bắt buộc phải mang theo nhiều tiền xu khi đi tàu điện',
          'Không được dùng điện thoại trong nhà hàng',
        ],
        answer: 'Chỉ cần một chiếc điện thoại quét mã là có thể thanh toán, đi tàu, gọi món và thuê xe đạp khắp nơi',
        explanation_vi: 'Đoạn văn nêu: 大家几乎都习惯用微信或支付宝“扫一扫”完成付款，就连租借充电宝和共享单车也只需扫码.',
      },
      {
        id: 'cr_alt_2',
        question_vi: 'Hai ứng dụng thanh toán mã QR phổ biến nhất được nhắc tới trong đoạn văn là gì?',
        options: ['WeChat (微信) và Alipay (支付宝)', 'Email và SMS', 'Bản đồ giấy và thẻ từ', 'Fax và tiền xu'],
        answer: 'WeChat (微信) và Alipay (支付宝)',
        explanation_vi: 'Câu gốc: 习惯用微信或支付宝“扫一扫”完成付款.',
      },
    ],
    essay_question_vi: 'Hằng ngày bạn thích thanh toán bằng mã QR chuyển khoản hay tiền mặt hơn? Viết 2 câu tiếng Trung chia sẻ nhé!',
    essay_hint_vi: 'Gợi ý: 我平时习惯用手机扫码付款，既快捷又方便，出门不用带太多现金。',
  },
};

const ALL_CULTURAL_READING_POOL = Object.freeze([
  ...Object.values(CURATED_OFFLINE_READINGS),
  ...Object.values(ALT_OFFLINE_READINGS),
]);

function extractPosDefsViHw(posDefs) {
  if (!Array.isArray(posDefs)) return '';
  for (const group of posDefs) {
    for (const item of group?.items || []) {
      const vi = shortViHw(item?.vi || '', 40);
      if (vi) return vi;
    }
  }
  return '';
}

function normalizeWordInput(w) {
  if (!w) return null;
  if (typeof w === 'string') {
    const clean = w.trim();
    if (!clean) return null;
    const idx = getIndexEntrySync(clean) || getIndexEntrySync(toSimplified(clean));
    return {
      hanzi: clean,
      pinyin: String(idx?.py || '').trim(),
      meaning_vi: shortViHw(idx?.vi || '', 40),
      example_cn: '',
      example_vi: '',
    };
  }
  const hanzi = String(w.hanzi || w.h || w.w || w.hanzi_key || '').trim();
  if (!hanzi) return null;
  const rawPy = String(w.pinyin || w.p || w.py || '').trim();
  const rawVi = shortViHw(w.meaning_vi || w.m || w.vi || '', 40) || extractPosDefsViHw(w.pos_defs);
  const idx = (!rawPy || !rawVi)
    ? (getIndexEntrySync(hanzi) || getIndexEntrySync(toSimplified(hanzi)))
    : null;
  const finalPy = rawPy || String(idx?.py || '').trim();
  const finalVi = rawVi || shortViHw(idx?.vi || '', 40);
  return {
    hanzi,
    pinyin: finalPy,
    meaning_vi: finalVi,
    example_cn: String(w.example_cn || w.ex || '').trim(),
    example_vi: String(w.example_vi || '').trim(),
  };
}

function filterValidQuizWords(wordsList) {
  const out = [];
  const seenHanzi = new Set();
  const seenVi = new Set();
  for (let i = 0; i < wordsList.length; i += 1) {
    const item = wordsList[i];
    if (!item || !item.hanzi || seenHanzi.has(item.hanzi)) continue;
    const cleanVi = shortViHw(item.meaning_vi, 40);
    if (!cleanVi || cleanVi.length < 2) continue;
    const viKey = cleanVi.toLowerCase();
    if (seenVi.has(viKey)) continue;
    seenHanzi.add(item.hanzi);
    seenVi.add(viKey);
    out.push({ ...item, meaning_vi: cleanVi });
  }
  return out;
}

function resolveTopic(topicId, customTopic) {
  const cleanCustom = String(customTopic || '').trim();
  if (cleanCustom) {
    return {
      id: 'custom',
      label: cleanCustom,
      region: 'Chủ đề tự chọn',
      description_vi: `Chủ đề tùy chọn: ${cleanCustom}`,
    };
  }
  const raw = String(topicId || '').trim();
  const low = raw.toLowerCase();
  if (
    low === 'alibaba_ecommerce' ||
    low === 'alibaba_hangzhou' ||
    low === 'ecommerce_business' ||
    low === 'thương mại điện tử & kinh doanh' ||
    low === 'thương mại điện tử alibaba & hàng châu'
  ) {
    const biz = CULTURAL_TOPICS.find((t) => t.id === 'alibaba_hangzhou');
    if (biz) return biz;
  }
  const found = CULTURAL_TOPICS.find(
    (t) =>
      t.id === raw ||
      t.label === raw ||
      (Array.isArray(t.aliases) && t.aliases.includes(low))
  );
  return found || CULTURAL_TOPICS[0];
}

async function callGeminiJson(apiKey, preferredModel, promptText, temperature = 0.45) {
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
  throw lastErr || new Error('Gemini API không phản hồi');
}

function shuffleWordOrderTokens(tokens, seedStr) {
  const arr = tokens.slice();
  if (arr.length <= 1) return arr;
  let seed = 0x811c9dc5;
  const s = String(seedStr || '');
  for (let i = 0; i < s.length; i += 1) {
    seed ^= s.charCodeAt(i);
    seed = Math.imul(seed, 0x01000193) >>> 0;
  }
  const origJoined = arr.join('');
  for (let i = arr.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  if (arr.join('') !== origJoined) return arr;

  const rotated = tokens.slice(1).concat(tokens[0]);
  if (rotated.join('') !== origJoined) return rotated;

  const swapped = tokens.slice();
  for (let i = 0; i < swapped.length - 1; i += 1) {
    if (swapped[i] !== swapped[i + 1]) {
      const tmp = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = tmp;
      return swapped;
    }
  }
  return rotated;
}

const hskCandidateCache = new Map();

function getHskCandidateWords(diffInfo) {
  // Primary source: live HSK 3.0 pool from dict_engine.js
  const livePool = getHsk3LevelPool(diffInfo.poolKey);
  const liveLen = Array.isArray(livePool) ? livePool.length : 0;
  const liveFirstW = liveLen > 0 ? String(livePool[0]?.w || livePool[0]?.hanzi || '') : '';
  const cacheKey = `${diffInfo.poolKey}|${diffInfo.isBusiness ? 1 : 0}|${liveLen}|${liveFirstW}`;
  if (hskCandidateCache.has(cacheKey)) {
    return hskCandidateCache.get(cacheKey);
  }

  const seen = new Set();
  const out = [];

  const pushEntry = (raw) => {
    const norm = normalizeWordInput(raw);
    if (!norm || !norm.hanzi || seen.has(norm.hanzi)) return;
    if (!HANZI_RE.test(norm.hanzi)) return;
    const idx = (!norm.pinyin || !norm.meaning_vi)
      ? (getIndexEntrySync(norm.hanzi) || getIndexEntrySync(toSimplified(norm.hanzi)))
      : null;
    const py = norm.pinyin || String(idx?.py || '').trim();
    const vi = shortViHw(norm.meaning_vi || idx?.vi || '', 40);
    if (!py || !vi || vi.length < 2) return;
    seen.add(norm.hanzi);
    out.push({
      hanzi: norm.hanzi,
      pinyin: py,
      meaning_vi: vi,
      example_cn: norm.example_cn || '',
      example_vi: norm.example_vi || '',
    });
  };

  if (diffInfo.isBusiness || diffInfo.isAlibaba) {
    for (const w of BUILTIN_HSK_FALLBACK_BANK.business) pushEntry(w);
  }

  if (liveLen > 0) {
    for (let i = 0; i < liveLen; i += 1) {
      pushEntry(livePool[i]);
    }
  }

  // Fallback built-in HSK bank when dict_engine is not hydrated
  if (out.length < 24) {
    const keysToPull = diffInfo.poolKey === '1-2'
      ? ['1', '2']
      : diffInfo.poolKey === '3-4'
        ? ['3', '4']
        : diffInfo.poolKey === '5-6'
          ? ['5', '6']
          : [diffInfo.poolKey];
    for (const k of keysToPull) {
      const bank = BUILTIN_HSK_FALLBACK_BANK[k] || BUILTIN_HSK_FALLBACK_BANK['3'];
      for (const item of bank) pushEntry(item);
    }
    for (const item of DEFAULT_FALLBACK_WORDS) pushEntry(item);
  }

  if (hskCandidateCache.size > 24) hskCandidateCache.clear();
  hskCandidateCache.set(cacheKey, out);
  return out;
}

function getTopicCandidateWords(topicObj, diffInfo) {
  const seen = new Set();
  const out = [];

  const pushEntry = (raw) => {
    const norm = normalizeWordInput(raw);
    if (!norm || !norm.hanzi || seen.has(norm.hanzi)) return;
    if (!HANZI_RE.test(norm.hanzi)) return;
    const idx = (!norm.pinyin || !norm.meaning_vi)
      ? (getIndexEntrySync(norm.hanzi) || getIndexEntrySync(toSimplified(norm.hanzi)))
      : null;
    const py = norm.pinyin || String(idx?.py || '').trim();
    const vi = shortViHw(norm.meaning_vi || idx?.vi || '', 40);
    if (!py || !vi || vi.length < 2) return;
    seen.add(norm.hanzi);
    out.push({
      hanzi: norm.hanzi,
      pinyin: py,
      meaning_vi: vi,
      example_cn: norm.example_cn || '',
      example_vi: norm.example_vi || '',
      _fromTopic: true,
    });
  };

  if (topicObj?.id === 'custom' && topicObj.label) {
    try {
      const hits = searchBilingual(topicObj.label, 'auto', 14);
      for (const h of hits) pushEntry(h);
    } catch {
      // safe fallback when dictionary is not hydrated
    }
  }

  const bank = TOPIC_VOCAB_BANK[topicObj?.id] || TOPIC_VOCAB_BANK.unique_china;
  for (const item of bank) pushEntry(item);

  const primaryReading = CURATED_OFFLINE_READINGS[topicObj?.id];
  const altReading = ALT_OFFLINE_READINGS[topicObj?.id];
  for (const hw of [...(primaryReading?.highlighted_words || []), ...(altReading?.highlighted_words || [])]) {
    pushEntry(hw);
  }

  if (out.length < 10) {
    for (const item of getHskCandidateWords(diffInfo)) {
      if (out.length >= 14) break;
      pushEntry(item);
    }
  }
  return out;
}

/**
 * Multi-Source Dynamic Word Selection:
 *  - `sourceMode === 'notebook'`: prioritizes saved user notebook words (up to 10; tops up with HSK only if < 10)
 *  - `sourceMode === 'topic'`: strictly draws from selected cultural/custom topic vocabulary & reading
 *  - `sourceMode === 'hsk'`: strictly 100% standard HSK words for selected difficulty level
 *  - `sourceMode === 'auto'`: backward-compatible Notebook-Anchored Dynamic Blending
 */
function blendHomeworkWords(wordList, diffInfo, resolvedSeed, prng, sourceMode = 'auto', topicObj = null) {
  const TARGET_TOTAL = 10;
  const mode = normalizeSourceMode(sourceMode);
  const hskCandidates = getHskCandidateWords(diffInfo);
  const seedCode = formatSeedCode(resolvedSeed);

  // Clean & hydrate user notebook words strictly via getIndexEntrySync (skip words with empty/invalid vi)
  const cleanNotebook = [];
  const seenNb = new Set();
  for (let i = 0; i < wordList.length; i += 1) {
    const w = normalizeWordInput(wordList[i]);
    if (!w || !w.hanzi || seenNb.has(w.hanzi)) continue;
    const idx = (!w.pinyin || !w.meaning_vi)
      ? (getIndexEntrySync(w.hanzi) || getIndexEntrySync(toSimplified(w.hanzi)))
      : null;
    const hydratedPy = w.pinyin || String(idx?.py || '').trim();
    const hydratedVi = shortViHw(w.meaning_vi || idx?.vi || '', 40);
    if (!hydratedVi || hydratedVi.length < 2) continue;
    seenNb.add(w.hanzi);
    cleanNotebook.push({
      ...w,
      pinyin: hydratedPy,
      meaning_vi: hydratedVi,
      _fromNotebook: true,
    });
  }

  const drawFromPool = (pool, needed, usedSet) => {
    const drawn = [];
    if (needed <= 0 || !pool.length) return drawn;
    const n = pool.length;
    const primes = [1, 7, 11, 13, 17, 19, 23, 29, 31];
    const windowStride = primes[(resolvedSeed + 1) % primes.length];
    const startOffset = ((resolvedSeed * 13) + Math.floor(prng() * Math.min(7, n))) % n;
    for (let k = 0; k < n && drawn.length < needed; k += 1) {
      const cand = pool[(startOffset + k * windowStride) % n];
      if (!cand || usedSet.has(cand.hanzi)) continue;
      usedSet.add(cand.hanzi);
      drawn.push({ ...cand, _fromNotebook: false });
    }
    if (drawn.length < needed) {
      for (let k = 0; k < n && drawn.length < needed; k += 1) {
        const cand = pool[(startOffset + k) % n];
        if (!cand || usedSet.has(cand.hanzi)) continue;
        usedSet.add(cand.hanzi);
        drawn.push({ ...cand, _fromNotebook: false });
      }
    }
    return drawn;
  };

  if (mode === 'hsk') {
    const usedHanzi = new Set();
    const hskOnly = drawFromPool(hskCandidates, TARGET_TOTAL, usedHanzi);
    const finalWords = hskOnly.length > 0 ? hskOnly : DEFAULT_FALLBACK_WORDS.slice();
    return {
      sourceMode: 'hsk',
      activeWords: finalWords,
      anchorWords: [],
      hskSupplements: finalWords,
      hskCandidates,
      notebookCount: 0,
      hskCount: finalWords.length,
      seedCode,
      sourceMixLabel: `Đề ${seedCode} · ${diffInfo.label} (100% ${finalWords.length} từ ${diffInfo.label})`,
    };
  }

  if (mode === 'topic') {
    const topicPool = getTopicCandidateWords(topicObj || CULTURAL_TOPICS[0], diffInfo);
    const usedHanzi = new Set();
    const topicWords = drawFromPool(topicPool, TARGET_TOTAL, usedHanzi);
    const supHsk = drawFromPool(hskCandidates, Math.max(0, TARGET_TOTAL - topicWords.length), usedHanzi);
    const finalWords = [...topicWords, ...supHsk];
    const safeWords = finalWords.length > 0 ? finalWords : DEFAULT_FALLBACK_WORDS.slice();
    const topicName = topicObj?.label || 'Chủ đề';
    return {
      sourceMode: 'topic',
      activeWords: safeWords,
      anchorWords: topicWords,
      hskSupplements: supHsk,
      hskCandidates,
      notebookCount: 0,
      hskCount: supHsk.length,
      seedCode,
      sourceMixLabel: `Đề ${seedCode} · Chủ đề "${topicName}" (${safeWords.length} từ · ${diffInfo.label})`,
    };
  }

  let anchorWords = [];
  if (mode === 'notebook') {
    if (cleanNotebook.length >= 4) {
      const poolNb = resolvedSeed === 0 ? cleanNotebook.slice() : shuffleArrPrng(cleanNotebook, prng);
      anchorWords = poolNb.slice(0, Math.min(poolNb.length, TARGET_TOTAL));
    } else {
      anchorWords = cleanNotebook.slice();
    }
  } else {
    // 'auto' mode (backward-compatible)
    if (cleanNotebook.length >= 1 && cleanNotebook.length <= 3) {
      anchorWords = cleanNotebook.slice();
    } else if (cleanNotebook.length >= 4) {
      if (resolvedSeed === 0) {
        anchorWords = cleanNotebook.slice(0, Math.min(cleanNotebook.length, 6));
      } else {
        const shuffledNb = shuffleArrPrng(cleanNotebook, prng);
        const keepCount = Math.min(cleanNotebook.length, 4);
        anchorWords = shuffledNb.slice(0, keepCount);
      }
    }
  }

  const usedHanzi = new Set(anchorWords.map((w) => w.hanzi));
  const hskNeeded = Math.max(0, TARGET_TOTAL - anchorWords.length);
  const hskSupplements = drawFromPool(hskCandidates, hskNeeded, usedHanzi);

  const blended = [...anchorWords, ...hskSupplements];
  const finalWords = blended.length > 0 ? blended : DEFAULT_FALLBACK_WORDS.slice();
  const nbCount = anchorWords.length;
  const hskCount = hskSupplements.length;

  let sourceMixLabel;
  if (mode === 'notebook') {
    if (nbCount > 0 && hskCount > 0) {
      sourceMixLabel = `Đề ${seedCode} · Sổ tay của tôi (${nbCount} từ Sổ tay của tôi + ${hskCount} từ ${diffInfo.label})`;
    } else if (nbCount > 0) {
      sourceMixLabel = `Đề ${seedCode} · Sổ tay của tôi (${nbCount} từ Sổ tay của tôi · ${diffInfo.label})`;
    } else {
      sourceMixLabel = `Đề ${seedCode} · ${diffInfo.label} (Sổ tay của tôi chưa có từ, dùng ${finalWords.length} từ ${diffInfo.label})`;
    }
  } else if (nbCount > 0 && hskCount > 0) {
    sourceMixLabel = `Đề ${seedCode} · ${diffInfo.label} (${nbCount} từ Sổ tay của tôi + ${hskCount} từ ${diffInfo.label})`;
  } else if (nbCount > 0) {
    sourceMixLabel = `Đề ${seedCode} · ${diffInfo.label} (${nbCount} từ Sổ tay của tôi)`;
  } else {
    sourceMixLabel = `Đề ${seedCode} · ${diffInfo.label} (${finalWords.length} từ ${diffInfo.label})`;
  }

  return {
    sourceMode: mode,
    activeWords: finalWords,
    anchorWords,
    hskSupplements,
    hskCandidates,
    notebookCount: nbCount,
    hskCount,
    seedCode,
    sourceMixLabel,
  };
}

function buildOfflineHomeworkPack({ wordList, topicObj, difficulty, seed = 0, sourceMode = 'auto' }) {
  const resolvedSeed = normalizeHwSeed(seed);
  const resolvedSourceMode = normalizeSourceMode(sourceMode);
  const diffInfo = resolveDifficultyToHsk(difficulty);
  const curriculum = getCurriculumForLevel(difficulty || diffInfo.label);
  const forceShowPinyin = Boolean(curriculum.forceShowPinyin);
  const prng = createMulberry32(hashSeedStr(`hw:${resolvedSourceMode}:${topicObj.id}:${diffInfo.label}:${resolvedSeed}`) || 1337);

  const {
    activeWords,
    anchorWords,
    hskSupplements,
    hskCandidates,
    seedCode,
    sourceMixLabel,
  } = blendHomeworkWords(wordList, diffInfo, resolvedSeed, prng, resolvedSourceMode, topicObj);

  const validActiveWords = filterValidQuizWords(activeWords);
  const safePool = validActiveWords.length >= 4
    ? validActiveWords
    : filterValidQuizWords([...validActiveWords, ...hskCandidates, ...DEFAULT_FALLBACK_WORDS]);

  const distractorPool = filterValidQuizWords([
    ...safePool,
    ...hskCandidates.slice(0, 48),
    ...DEFAULT_FALLBACK_WORDS,
  ]);
  const backupDistractors = [
    'thời gian rảnh rỗi',
    'đặt lịch hẹn họp',
    'kiểm tra chất lượng',
    'phương thức thanh toán',
    'kinh nghiệm thực tế',
    'thủ tục thông quan',
    'lịch trình du lịch',
    'sức khỏe hằng ngày',
  ];

  const pickFourUnique = (answer, candidates, fallbacks) => {
    const ans = String(answer || '').trim();
    const list = [ans];
    const seen = new Set([ans]);
    for (const c of candidates) {
      if (list.length >= 4) break;
      const clean = String(c || '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push(clean);
    }
    for (const fb of fallbacks) {
      if (list.length >= 4) break;
      const clean = String(fb || '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push(clean);
    }
    return shuffleArrPrng(list, prng);
  };

  // Word ordering for MC quizzes: strictly valid hydrated words (0 empty/placeholder/duplicate vi)
  const validAnchors = filterValidQuizWords(anchorWords);
  const validHskSup = filterValidQuizWords(hskSupplements);
  const mcWordSource = resolvedSeed === 0 || resolvedSourceMode === 'notebook' || resolvedSourceMode === 'topic'
    ? (resolvedSeed === 0 ? safePool : [...shuffleArrPrng(validAnchors, prng), ...shuffleArrPrng(validHskSup, prng)])
    : [...shuffleArrPrng(validHskSup, prng), ...shuffleArrPrng(validAnchors, prng)];
  const safeMcWords = filterValidQuizWords(mcWordSource.length > 0 ? mcWordSource : safePool);

  // 1. 5 Zero-Spoiler HSK 3.0 Curriculum-Aligned MC Quizzes rotating by seed
  const levelRotations = curriculum.mc_type_rotations;
  const activeMcTypes = levelRotations[resolvedSeed % levelRotations.length];

  const mcQuizzes = [];
  for (let i = 0; i < 5; i += 1) {
    const qType = activeMcTypes[i];
    const w = safeMcWords[(i + resolvedSeed * 2) % safeMcWords.length];
    const correctMeaning = shortViHw(w.meaning_vi, 38);
    const safeMeaningHint = w.hanzi && correctMeaning.includes(w.hanzi)
      ? correctMeaning.split(w.hanzi).join('___')
      : correctMeaning;
    const pyStr = w.pinyin || '';

    if (qType === 'simple_radical') {
      // HSK 1-2: 50 simple easy-to-remember radicals with Pinyin & HSK 1-2 examples
      const radIdx = (resolvedSeed * 7 + i * 5) % SIMPLE_HSK12_RADICALS.length;
      const rad = SIMPLE_HSK12_RADICALS[radIdx];
      const exStr = rad.examples.map((e) => `${e.ch} ${wrapHwPy(e.py, true)}`).join(' · ');
      const exCharsOnly = rad.examples.map((e) => `${e.ch} (${e.vi})`).join(', ');
      if ((resolvedSeed + i) % 2 === 0) {
        const radMeaningDists = [];
        const seenM = new Set([rad.meaning_vi.toLowerCase()]);
        for (let k = 1; k < SIMPLE_HSK12_RADICALS.length && radMeaningDists.length < 3; k += 1) {
          const cand = SIMPLE_HSK12_RADICALS[(radIdx + k * 7) % SIMPLE_HSK12_RADICALS.length];
          if (!cand || seenM.has(cand.meaning_vi.toLowerCase())) continue;
          seenM.add(cand.meaning_vi.toLowerCase());
          radMeaningDists.push(cand.meaning_vi);
        }
        mcQuizzes.push({
          id: `mc_${resolvedSeed}_${i + 1}`,
          type: 'simple_radical',
          target_hanzi: rad.radical,
          question_vi: `Bộ thủ đơn giản “${rad.display}” ${wrapHwPy(rad.pinyin, true)} (Hán Việt: ${rad.han_viet}) biểu thị nhóm nghĩa nào?`,
          sentence_cn: `Bộ ${rad.display} ${wrapHwPy(rad.pinyin, true)} · Ví dụ HSK 1-2: ${exStr}`,
          options: pickFourUnique(rad.meaning_vi, radMeaningDists, ['nước, sông hồ, chất lỏng', 'cây cối, vật dụng bằng gỗ', 'miệng, ăn uống, lời nói']),
          answer: rad.meaning_vi,
          explanation_vi: `Bộ “${rad.display}” ${wrapHwPy(rad.pinyin, true)} (${rad.han_viet}) nghĩa là “${rad.meaning_vi}”. Mẹo nhớ: ${rad.mnemonic_vi} Ví dụ: ${exCharsOnly}.`,
          pinyinRequired: false,
          force_show_pinyin: true,
        });
      } else {
        const ansOpt = `${rad.display} ${wrapHwPy(rad.pinyin, true)}`;
        const radFormDists = [];
        const seenR = new Set([rad.radical]);
        for (let k = 1; k < SIMPLE_HSK12_RADICALS.length && radFormDists.length < 3; k += 1) {
          const cand = SIMPLE_HSK12_RADICALS[(radIdx + k * 11) % SIMPLE_HSK12_RADICALS.length];
          if (!cand || seenR.has(cand.radical)) continue;
          seenR.add(cand.radical);
          radFormDists.push(`${cand.display} ${wrapHwPy(cand.pinyin, true)}`);
        }
        mcQuizzes.push({
          id: `mc_${resolvedSeed}_${i + 1}`,
          type: 'simple_radical',
          target_hanzi: rad.radical,
          question_vi: `Bộ thủ cơ bản nào dưới đây mang nghĩa “${rad.meaning_vi}”?`,
          sentence_cn: `Mẹo nhớ: ${rad.mnemonic_vi}`,
          options: pickFourUnique(ansOpt, radFormDists, ['水 / 氵 {{py:(shuǐ)}}', '木 {{py:(mù)}}', '口 {{py:(kǒu)}}']),
          answer: ansOpt,
          explanation_vi: `Đáp án là bộ “${rad.display}” ${wrapHwPy(rad.pinyin, true)} (${rad.han_viet}) — xuất hiện trong các chữ HSK 1-2: ${exCharsOnly}.`,
          pinyinRequired: false,
          force_show_pinyin: true,
        });
      }
    } else if (qType === 'ba_bei_complement') {
      const item = HW_BA_BEI_COMPLEMENT_BANK[(resolvedSeed * 5 + i) % HW_BA_BEI_COMPLEMENT_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'ba_bei_complement',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['把', '被', '完', '好']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'conjunction_pair') {
      const item = HW_CONJUNCTION_PAIR_BANK[(resolvedSeed * 5 + i) % HW_CONJUNCTION_PAIR_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'conjunction_pair',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['虽然……但是……', '不但……而且……', '因为……所以……', '只要……就……']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'near_synonym') {
      const item = HW_NEAR_SYNONYM_BANK[(resolvedSeed * 5 + i) % HW_NEAR_SYNONYM_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'near_synonym',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['适应', '适合', '改善', '坚持']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'idiom_context') {
      const item = HW_IDIOM_CONTEXT_BANK[(resolvedSeed * 5 + i) % HW_IDIOM_CONTEXT_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'idiom_context',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['精益求精', '循序渐进', '一举两得', '实事求是']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'bingju_correction') {
      const item = HW_BINGJU_BANK[(resolvedSeed * 5 + i) % HW_BINGJU_BANK.length];
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'bingju_correction',
        target_hanzi: '病句',
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(item.ans, item.dists, item.dists),
        answer: item.ans,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'cloze_passage') {
      const item = HW_CLOZE_PASSAGE_BANK[(resolvedSeed * 5 + i) % HW_CLOZE_PASSAGE_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'cloze_passage',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['保持', '成本', '改善', '判断']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'shumianyu') {
      const item = HW_SHUMIANYU_BANK[(resolvedSeed * 5 + i) % HW_SHUMIANYU_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'shumianyu',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['鉴于', '亟待', '予以', '乃至']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'nuance_rhetoric') {
      const item = HW_NUANCE_RHETORIC_BANK[(resolvedSeed * 5 + i) % HW_NUANCE_RHETORIC_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'nuance_rhetoric',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, distOpts),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'idiom_allusion') {
      const item = HW_IDIOM_ALLUSION_BANK[(resolvedSeed * 5 + i) % HW_IDIOM_ALLUSION_BANK.length];
      const ansOpt = item.ans;
      const distOpts = item.dists.map(([dW]) => dW);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'idiom_allusion',
        target_hanzi: item.ans,
        question_vi: item.q,
        sentence_cn: item.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['未雨绸缪', '画龙点睛', '厚积薄发', '相得益彰']),
        answer: ansOpt,
        explanation_vi: item.exp,
        pinyinRequired: false,
        force_show_pinyin: false,
      });
    } else if (qType === 'fill_blank') {
      const fbDists = [];
      const seenH = new Set([w.hanzi]);
      const startD = (resolvedSeed * 5 + i * 3) % distractorPool.length;
      for (let k = 0; k < distractorPool.length && fbDists.length < 3; k += 1) {
        const cand = distractorPool[(startD + k * 3) % distractorPool.length];
        if (!cand || !cand.hanzi || seenH.has(cand.hanzi)) continue;
        seenH.add(cand.hanzi);
        fbDists.push(cand.hanzi);
      }
      const frame = buildHwFillBlankPrompt(w, safeMeaningHint, pyStr, resolvedSeed * 3 + i, forceShowPinyin);
      const useEx = w.example_cn && w.example_cn.includes(w.hanzi) && resolvedSeed === 0;
      const sentence = useEx ? w.example_cn.split(w.hanzi).join('______') : frame.cn;
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'fill_blank',
        target_hanzi: w.hanzi,
        question_vi: `Chọn từ tiếng Trung thích hợp điền vào chỗ trống (${useEx ? `nghĩa: "${safeMeaningHint}"` : frame.vi}):`,
        sentence_cn: sentence,
        ...(forceShowPinyin && frame.py ? { sentence_py: frame.py } : {}),
        options: pickFourUnique(w.hanzi, fbDists, ['学习', '工作', '朋友', '文化']),
        answer: w.hanzi,
        explanation_vi: `Từ cần điền là “${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} — nghĩa là "${correctMeaning}".`,
        pinyinRequired: false,
        force_show_pinyin: forceShowPinyin,
      });
    } else if (qType === 'measure_word') {
      const mwItem = HW_MEASURE_WORD_BANK[(resolvedSeed * 5 + i) % HW_MEASURE_WORD_BANK.length];
      const ansOpt = `${mwItem.ans} ${wrapHwPy(mwItem.ansPy, true)}`;
      const distOpts = mwItem.dists.map(([mW, mPy]) => `${mW} ${wrapHwPy(mPy, true)}`);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'measure_word',
        target_hanzi: mwItem.ans,
        question_vi: `Chọn lượng từ chuẩn nhất để điền vào chỗ trống (${mwItem.vi}):`,
        sentence_cn: mwItem.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['个 {{py:(gè)}}', '条 {{py:(tiáo)}}', '张 {{py:(zhāng)}}', '份 {{py:(fèn)}}']),
        answer: ansOpt,
        explanation_vi: mwItem.exp,
        pinyinRequired: false,
        force_show_pinyin: forceShowPinyin,
      });
    } else if (qType === 'context_usage') {
      const ctxItem = HW_CONTEXT_USAGE_BANK[(resolvedSeed * 5 + i) % HW_CONTEXT_USAGE_BANK.length];
      const ansOpt = `${ctxItem.ans} ${wrapHwPy(ctxItem.ansPy, true)}`;
      const distOpts = ctxItem.dists.map(([cW, cPy]) => `${cW} ${wrapHwPy(cPy, true)}`);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'synonym',
        target_hanzi: ctxItem.ans,
        question_vi: ctxItem.q,
        sentence_cn: ctxItem.sentence,
        options: pickFourUnique(ansOpt, distOpts, ['报价 {{py:(bàojià)}}', '合作 {{py:(hézuò)}}', '习惯 {{py:(xíguàn)}}', '方便 {{py:(fāngbiàn)}}']),
        answer: ansOpt,
        explanation_vi: ctxItem.exp,
        pinyinRequired: false,
        force_show_pinyin: forceShowPinyin,
      });
    } else if (qType === 'pinyin_tone' && pyStr) {
      const toneDists = generateToneDistractors(pyStr);
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'pinyin_tone',
        target_hanzi: w.hanzi,
        question_vi: `Chọn phiên âm Pinyin và thanh điệu chuẩn của từ “${w.hanzi}” (nghĩa: ${safeMeaningHint}):`,
        sentence_cn: `${w.hanzi} · Chọn thanh điệu đúng`,
        options: pickFourUnique(pyStr, toneDists, ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá']),
        answer: pyStr,
        explanation_vi: `Phiên âm chuẩn của “${w.hanzi}” là ${wrapHwPy(pyStr)} (${correctMeaning}).`,
        pinyinRequired: true,
        force_show_pinyin: true,
      });
    } else if (qType === 'vi_to_zh') {
      const hDists = [];
      const seenH = new Set([w.hanzi]);
      const startD = (resolvedSeed * 7 + i * 5) % distractorPool.length;
      for (let k = 0; k < distractorPool.length && hDists.length < 3; k += 1) {
        const cand = distractorPool[(startD + k * 3) % distractorPool.length];
        if (!cand || !cand.hanzi || seenH.has(cand.hanzi)) continue;
        seenH.add(cand.hanzi);
        hDists.push(cand.hanzi);
      }
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'vi_to_zh',
        target_hanzi: w.hanzi,
        question_vi: `Từ tiếng Trung nào dưới đây mang nghĩa “${safeMeaningHint}”?`,
        sentence_cn: safeMeaningHint,
        options: pickFourUnique(w.hanzi, hDists, ['时间', '朋友', '文化', '工作']),
        answer: w.hanzi,
        explanation_vi: `Nghĩa “${correctMeaning}” tương ứng với chữ Hán “${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''}.`,
        pinyinRequired: false,
        force_show_pinyin: forceShowPinyin,
      });
    } else {
      // Meaning quiz (0-spoiler, no synthetic suffix, Pinyin wrapped in {{py:...}})
      const mDists = [];
      const seenM = new Set([correctMeaning.toLowerCase()]);
      const startD = (resolvedSeed * 7 + i * 4 + 1) % distractorPool.length;
      for (let k = 0; k < distractorPool.length && mDists.length < 3; k += 1) {
        const cand = distractorPool[(startD + k * 3) % distractorPool.length];
        const cm = shortViHw(cand?.meaning_vi || '', 38);
        if (!cm || cm.length < 2 || seenM.has(cm.toLowerCase())) continue;
        if (cm.toLowerCase().includes(correctMeaning.toLowerCase()) || correctMeaning.toLowerCase().includes(cm.toLowerCase())) continue;
        seenM.add(cm.toLowerCase());
        mDists.push(cm);
      }
      const sentFrameList = forceShowPinyin ? HW_MEANING_SENTENCE_FRAMES_BASIC : HW_MEANING_SENTENCE_FRAMES;
      const sentFrame = sentFrameList[(resolvedSeed * 3 + i) % sentFrameList.length];
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'meaning',
        target_hanzi: w.hanzi,
        question_vi: `Từ “${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} có nghĩa tiếng Việt sát nhất là gì?`,
        sentence_cn: (w.example_cn && resolvedSeed === 0 && !forceShowPinyin) ? w.example_cn : sentFrame(w, pyStr),
        options: pickFourUnique(correctMeaning, mDists, backupDistractors),
        answer: correctMeaning,
        explanation_vi: `“${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} có nghĩa là: ${correctMeaning}.`,
        pinyinRequired: false,
        force_show_pinyin: forceShowPinyin,
      });
    }
  }

  // 2. 4 Vietnamese -> Chinese Essay Translation Tasks (semantic-coherent & HSK-level-aligned!)
  const transWordPicks = [];
  const usedTransW = new Set();
  const pushTransWord = (wObj) => {
    if (!wObj || !wObj.hanzi || usedTransW.has(wObj.hanzi)) return;
    const m = shortViHw(wObj.meaning_vi, 36);
    if (!m || m.length < 2) return;
    usedTransW.add(wObj.hanzi);
    transWordPicks.push({ ...wObj, meaning_vi: m });
  };
  if (resolvedSeed === 0) {
    for (let i = 0; i < safePool.length && transWordPicks.length < 4; i += 1) pushTransWord(safePool[i]);
  } else if (resolvedSourceMode === 'notebook' || resolvedSourceMode === 'topic') {
    const rotAnchors = shuffleArrPrng(validAnchors, prng);
    for (const a of rotAnchors) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(a);
    }
    const rotHsk = shuffleArrPrng(validHskSup, prng);
    for (const h of rotHsk) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(h);
    }
  } else {
    const rotAnchors = shuffleArrPrng(validAnchors, prng).slice(0, Math.min(2, validAnchors.length));
    for (const a of rotAnchors) pushTransWord(a);
    const rotHsk = shuffleArrPrng(validHskSup, prng);
    for (const h of rotHsk) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(h);
    }
    for (const a of safePool) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(a);
    }
  }
  while (transWordPicks.length < 4) {
    transWordPicks.push(safePool[transWordPicks.length % safePool.length]);
  }

  const viToZhTasks = transWordPicks.slice(0, 4).map((wObj, idx) => {
    const m = shortViHw(wObj.meaning_vi, 36);
    const py = wObj.pinyin || wObj.hanzi;
    const built = buildHwViToZhTask(wObj, m, py, resolvedSeed * 3 + idx, curriculum.band);
    return {
      id: `tr_${resolvedSeed}_${idx + 1}`,
      vietnamese_prompt: built.vietnamese_prompt,
      required_words: [wObj.hanzi],
      hint_pinyin: built.hint_pinyin,
      reference_cn: built.reference_cn,
      reference_pinyin: built.reference_pinyin,
      grammar_note_vi: built.grammar_note_vi,
      force_show_pinyin: forceShowPinyin,
    };
  });

  // 3. Curated Cultural Reading — exact 1-to-1 primary match at seed=0, rotating readings on seed>0!
  const readingKey = CURATED_OFFLINE_READINGS[topicObj.id]
    ? topicObj.id
    : 'alibaba_hangzhou';

  let baseReading;
  if (resolvedSeed === 0) {
    baseReading = CURATED_OFFLINE_READINGS[readingKey] || CURATED_OFFLINE_READINGS.unique_china;
  } else if (resolvedSeed === 1) {
    baseReading = ALT_OFFLINE_READINGS[readingKey] || CURATED_OFFLINE_READINGS[readingKey] || ALL_CULTURAL_READING_POOL[0];
  } else {
    const topicPair = [
      CURATED_OFFLINE_READINGS[readingKey],
      ALT_OFFLINE_READINGS[readingKey],
    ].filter(Boolean);
    const primaryIdx = ALL_CULTURAL_READING_POOL.indexOf(topicPair[0]);
    const poolIdx = ((primaryIdx >= 0 ? primaryIdx : 0) + resolvedSeed) % ALL_CULTURAL_READING_POOL.length;
    baseReading = ALL_CULTURAL_READING_POOL[poolIdx] || topicPair[resolvedSeed % topicPair.length];
  }

  // Rotate option order inside reading MC questions cleanly on seed > 0
  const rotatedReadingMcs = (baseReading.mc_questions || []).map((q, qIdx) => ({
    ...q,
    id: `${q.id || `cr_mc_${qIdx + 1}`}_s${resolvedSeed}`,
    options: resolvedSeed === 0 ? q.options.slice() : shuffleArrPrng(q.options || [], prng),
  }));

  const userHitsInPassage = safePool
    .map((w) => w.hanzi)
    .filter((h) => baseReading.passage_cn.includes(h));
  const highlightedWords = Array.from(new Set([...userHitsInPassage, ...(baseReading.highlighted_words || [])]));

  const culturalReading = {
    ...baseReading,
    highlighted_words: highlightedWords,
    mc_questions: rotatedReadingMcs,
  };

  // 4. Ready-to-play Sentence Ordering Puzzles (semantic-coherent & HSK-level-aligned!)
  const wopWords = resolvedSeed === 0
    ? transWordPicks.slice(0, 4)
    : [...shuffleArrPrng(validHskSup, prng).slice(0, 3), ...validAnchors.slice(0, 1)];
  while (wopWords.length < 4) {
    wopWords.push(safePool[wopWords.length % safePool.length]);
  }

  const wordOrderPuzzles = wopWords.slice(0, 4).map((wObj, idx) => {
    const m = shortViHw(wObj.meaning_vi, 36);
    const py = wObj.pinyin || wObj.hanzi;
    const tpl = buildHwWordOrderPuzzle(wObj, m, py, resolvedSeed * 3 + idx, curriculum.band);
    const tokensAnswer = tpl.tokens.slice();
    return {
      id: `hw_wop_${resolvedSeed}_${idx + 1}`,
      target_hanzi: wObj.hanzi,
      target_cn: tpl.target_cn,
      target_py: tpl.target_py,
      meaning_vi: tpl.meaning_vi,
      tokens_answer: tokensAnswer,
      ...(forceShowPinyin && tpl.tokens_py?.length ? { tokens_py: tpl.tokens_py } : {}),
      tokens_shuffled: shuffleWordOrderTokens(
        tokensAnswer,
        `hw_wop:${topicObj.id}:${resolvedSeed}:${idx}:${wObj.hanzi}`,
      ),
      force_show_pinyin: forceShowPinyin,
    };
  });

  const curriculumMeta = {
    level_key: curriculum.level_key,
    band: curriculum.band,
    label: curriculum.label,
    cefr_approx: curriculum.cefr_approx,
    vocab_target: curriculum.vocab_target,
    stage_name_vi: curriculum.stage_name_vi,
    forceShowPinyin,
    force_show_pinyin: forceShowPinyin,
    word_order_token_range: curriculum.word_order_token_range,
    translation_style: curriculum.translation_style,
    recommended_exercise_types: curriculum.recommended_exercise_types,
    study_tips_vi: curriculum.study_tips_vi,
  };

  return {
    id: `hw_offline_${resolvedSeed}_${Date.now()}`,
    title: `Bộ Bài Tập Về Nhà — ${topicObj.label} (${diffInfo.label})`,
    topic_label: topicObj.label,
    difficulty: diffInfo.label,
    source_mode: resolvedSourceMode,
    seed: resolvedSeed,
    seed_code: seedCode,
    hsk_level_used: diffInfo.label,
    source_mix_label: sourceMixLabel,
    force_show_pinyin: forceShowPinyin,
    curriculum_meta: curriculumMeta,
    created_at: new Date().toISOString(),
    target_words: safePool.slice(0, 12).map((w) => ({
      hanzi: w.hanzi,
      pinyin: w.pinyin,
      meaning_vi: w.meaning_vi,
    })),
    mc_quizzes: mcQuizzes,
    vi_to_zh_tasks: viToZhTasks,
    word_order_puzzles: wordOrderPuzzles,
    cultural_reading: culturalReading,
  };
}

/**
 * Synchronous 0ms Pre-Built Homework Pack generator.
 * Immediately returns a complete ready-to-do pack (`source: 'prebuilt_ready'`)
 * with MC quizzes, VI->ZH translation drills, Word-Order puzzles, and exact
 * Cultural Reading for all 7 cultural topics (no network wait, 0 tokens).
 */
export function getPrebuiltHomeworkPack({
  words = [],
  sourceMode = 'auto',
  topic = 'unique_china',
  customTopic = '',
  difficulty = 'HSK 3-4',
  seed = 0,
} = {}) {
  const normalizedWords = (Array.isArray(words) ? words : [])
    .map(normalizeWordInput)
    .filter(Boolean)
    .slice(0, 20);

  const topicObj = resolveTopic(topic, customTopic);
  const diffLabel = String(difficulty || 'HSK 3-4').trim();
  const prebuiltPack = buildOfflineHomeworkPack({
    wordList: normalizedWords,
    topicObj,
    difficulty: diffLabel,
    seed,
    sourceMode,
  });

  return {
    source: 'prebuilt_ready',
    model: 'local-0-token',
    notice: `Bộ bài tập có sẵn ${prebuiltPack.source_mix_label} — chủ đề "${topicObj.label}" đã sẵn sàng làm ngay 0ms!`,
    ...prebuiltPack,
    pack: prebuiltPack,
  };
}

function sanitizeAiHomeworkPack(parsed, fallbackPack) {
  if (!parsed || typeof parsed !== 'object') return fallbackPack;

  const mcQuizzes = Array.isArray(parsed.mc_quizzes) && parsed.mc_quizzes.length > 0
    ? parsed.mc_quizzes.slice(0, 6).map((q, idx) => ({
        id: String(q.id || `mc_${idx + 1}`),
        type: String(q.type || 'meaning'),
        target_hanzi: String(q.target_hanzi || ''),
        question_vi: String(q.question_vi || '').trim(),
        sentence_cn: String(q.sentence_cn || '').trim(),
        options: Array.isArray(q.options) && q.options.length >= 2 ? q.options.map(String) : ['A', 'B', 'C', 'D'],
        answer: String(q.answer || (Array.isArray(q.options) ? q.options[0] : '')),
        explanation_vi: String(q.explanation_vi || '').trim(),
      }))
    : fallbackPack.mc_quizzes;

  const viToZhTasks = Array.isArray(parsed.vi_to_zh_tasks) && parsed.vi_to_zh_tasks.length > 0
    ? parsed.vi_to_zh_tasks.slice(0, 5).map((t, idx) => ({
        id: String(t.id || `tr_${idx + 1}`),
        vietnamese_prompt: String(t.vietnamese_prompt || '').trim(),
        required_words: Array.isArray(t.required_words) ? t.required_words.map(String).filter(Boolean) : [],
        hint_pinyin: String(t.hint_pinyin || '').trim(),
        reference_cn: String(t.reference_cn || '').trim(),
        reference_pinyin: String(t.reference_pinyin || '').trim(),
        grammar_note_vi: String(t.grammar_note_vi || '').trim(),
      }))
    : fallbackPack.vi_to_zh_tasks;

  const cr = parsed.cultural_reading && typeof parsed.cultural_reading === 'object'
    ? parsed.cultural_reading
    : null;

  const culturalReading = cr && cr.passage_cn
    ? (() => {
        const passageVi = naturalizeVietnameseText(String(cr.passage_vi || ''));
        return {
          title_cn: String(cr.title_cn || fallbackPack.cultural_reading.title_cn),
          title_vi: naturalizeVietnameseText(String(cr.title_vi || fallbackPack.cultural_reading.title_vi)),
          region_tag: String(cr.region_tag || fallbackPack.cultural_reading.region_tag),
          passage_cn: String(cr.passage_cn),
          passage_pinyin: String(cr.passage_pinyin || ''),
          passage_vi: passageVi,
          van_phong_audit: auditVietnameseNaturalness(passageVi),
          highlighted_words: Array.isArray(cr.highlighted_words) ? cr.highlighted_words.map(String).filter(Boolean) : [],
          mc_questions: Array.isArray(cr.mc_questions) && cr.mc_questions.length > 0
            ? cr.mc_questions.map((q, idx) => ({
                id: String(q.id || `cr_mc_${idx + 1}`),
                question_vi: String(q.question_vi || ''),
                options: Array.isArray(q.options) ? q.options.map(String) : [],
                answer: String(q.answer || ''),
                explanation_vi: naturalizeVietnameseText(String(q.explanation_vi || '')),
              }))
            : fallbackPack.cultural_reading.mc_questions,
          essay_question_vi: String(cr.essay_question_vi || fallbackPack.cultural_reading.essay_question_vi),
          essay_hint_vi: String(cr.essay_hint_vi || fallbackPack.cultural_reading.essay_hint_vi),
        };
      })()
    : {
        ...fallbackPack.cultural_reading,
        van_phong_audit: auditVietnameseNaturalness(fallbackPack.cultural_reading?.passage_vi || ''),
      };

  return {
    ...fallbackPack,
    id: `hw_ai_${Date.now()}`,
    title: String(parsed.title || fallbackPack.title),
    mc_quizzes: mcQuizzes,
    vi_to_zh_tasks: viToZhTasks,
    cultural_reading: culturalReading,
  };
}

/**
 * Generates ONE complete structured Homework Pack (MC Quizzes + VI->ZH Translation + Cultural Reading).
 * Uses compact Tier-2 bundling (< 1,800 tokens) with Gemini API and 100% rich Tier-1 Offline Fallback.
 */
export async function generateHomeworkPack({
  words = [],
  sourceMode = 'auto',
  topic = 'unique_china',
  customTopic = '',
  difficulty = 'HSK 3-4',
  seed = 0,
  settings = {},
} = {}) {
  const normalizedWords = (Array.isArray(words) ? words : [])
    .map(normalizeWordInput)
    .filter(Boolean)
    .slice(0, 20);

  const topicObj = resolveTopic(topic, customTopic);
  const diffLabel = String(difficulty || 'HSK 3-4').trim();
  const offlinePack = buildOfflineHomeworkPack({
    wordList: normalizedWords,
    topicObj,
    difficulty: diffLabel,
    seed,
    sourceMode,
  });
  if (offlinePack.cultural_reading && !offlinePack.cultural_reading.van_phong_audit) {
    offlinePack.cultural_reading = {
      ...offlinePack.cultural_reading,
      van_phong_audit: auditVietnameseNaturalness(offlinePack.cultural_reading.passage_vi || ''),
    };
  }

  const apiKey = String(settings?.geminiApiKey || '').trim();
  if (!apiKey) {
    return {
      source: 'offline_tier1',
      model: 'local-0-token',
      notice: `${offlinePack.source_mix_label} — Đang dùng Bộ Bài Tập Offline 0-Token chuẩn văn hóa (bấm lại để đổi đề mới ngay, hoặc nhập Gemini API Key miễn phí trong ⚙️ Cài đặt để AI sáng tác thêm).`,
      ...offlinePack,
      pack: offlinePack,
    };
  }

  const vocabLines = (offlinePack.target_words && offlinePack.target_words.length > 0 ? offlinePack.target_words : DEFAULT_FALLBACK_WORDS)
    .map((w, i) => `${i + 1}. ${w.hanzi}${w.pinyin ? ` (${w.pinyin})` : ''} = ${w.meaning_vi || '?'}`)
    .join('\n');

  const sourceHeaderLabel = offlinePack.source_mode === 'notebook'
    ? 'TỪ VỰNG TỪ SỔ TAY CỦA TÔI CẦN LỒNG GHÉP:'
    : offlinePack.source_mode === 'topic'
      ? `TỪ VỰNG THEO CHỦ ĐỀ "${topicObj.label}" CẦN LỒNG GHÉP:`
      : `TỪ VỰNG CHUẨN ${offlinePack.difficulty} CẦN LỒNG GHÉP:`;

  const prompt = [
    'Bạn là Giáo sư Tiếng Trung sáng tạo, đang soạn Bộ Bài Tập Về Nhà trọn gói cho học viên Việt Nam.',
    `CHỦ ĐỀ VĂN HÓA: "${topicObj.label}" (${topicObj.region}) — ${topicObj.description_vi}`,
    `TRÌNH ĐỘ: ${offlinePack.difficulty}`,
    sourceHeaderLabel,
    vocabLines,
    '',
    'YÊU CẦU ĐẦU RA — Trả về DUY NHẤT 1 đối tượng JSON hợp lệ (không giải thích ngoài JSON):',
    '{',
    '  "title": "Tiêu đề bộ bài tập hấp dẫn",',
    '  "mc_quizzes": [',
    '    // ĐÚNG 5 câu đa dạng: meaning, fill_blank, measure_word, synonym',
    '    { "id": "mc_1", "type": "meaning|fill_blank|measure_word|synonym", "target_hanzi": "...", "question_vi": "...", "sentence_cn": "...", "options": ["A","B","C","D"], "answer": "khớp 1 option", "explanation_vi": "..." }',
    '  ],',
    '  "vi_to_zh_tasks": [',
    '    // ĐÚNG 4 câu tự luận dịch Tiếng Việt -> Tiếng Trung bắt buộc dùng từ trong danh sách',
    '    { "id": "tr_1", "vietnamese_prompt": "Câu tiếng Việt tự nhiên...", "required_words": ["từ 1"], "hint_pinyin": "...", "reference_cn": "...", "reference_pinyin": "...", "grammar_note_vi": "..." }',
    '  ],',
    '  "cultural_reading": {',
    '    "title_cn": "Tiêu đề bài đọc văn hóa độc lạ bằng tiếng Trung",',
    '    "title_vi": "Tiêu đề tiếng Việt",',
    '    "region_tag": "Địa danh / Khu vực",',
    '    "passage_cn": "Đoạn văn tiếng Trung 120-200 chữ cực thú vị về nét văn hóa độc lạ thuộc chủ đề, lồng khéo 3-5 từ vựng sổ tay",',
    '    "passage_pinyin": "Pinyin chuẩn đầy đủ cho đoạn văn",',
    '    "passage_vi": "Bản dịch tiếng Việt mượt mà",',
    '    "highlighted_words": ["các từ quan trọng xuất hiện nguyên văn trong passage_cn"],',
    '    "mc_questions": [',
    '      { "id": "cr_1", "question_vi": "...", "options": ["A","B","C","D"], "answer": "...", "explanation_vi": "..." }',
    '    ],',
    '    "essay_question_vi": "1 câu hỏi tự luận ngắn yêu cầu trả lời 2-3 câu tiếng Trung",',
    '    "essay_hint_vi": "Gợi ý cấu trúc trả lời"',
    '  }',
    '}',
  ].join('\n');

  try {
    const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.55);
    const pack = sanitizeAiHomeworkPack(parsed, offlinePack);
    return {
      source: 'gemini_live',
      model,
      notice: `Gemini (${model}) đã soạn trọn bộ bài tập chủ đề "${topicObj.label}"!`,
      ...pack,
      pack,
    };
  } catch (err) {
    return {
      source: 'offline_fallback_on_error',
      model: 'local-0-token',
      notice: `Gemini tạm bận (${err?.message || 'lỗi mạng'}) — đã tự chuyển sang Bộ Bài Tập Văn Hóa Offline 0-Token.`,
      ...offlinePack,
      pack: offlinePack,
    };
  }
}

function extractCjkChars(str) {
  return Array.from(String(str || '')).filter((ch) => HANZI_RE.test(ch));
}

function offlineGradeTranslation({ vietnamesePrompt, requiredWords, userAnswerCn, referenceCn }) {
  const rawAnswer = String(userAnswerCn || '').trim();
  const rawRef = String(referenceCn || '').trim();
  const reqList = Array.isArray(requiredWords) ? requiredWords.map(String).filter(Boolean) : [];

  // Normalize both Simplified and Traditional Chinese inputs so Traditional answers grade 100% accurately
  const answer = toSimplified(rawAnswer);
  const ref = toSimplified(rawRef);
  const usedTraditionalInput = rawAnswer.length > 0 && answer !== rawAnswer;

  if (!answer) {
    const feedback = 'Bạn chưa nhập câu dịch tiếng Trung. Hãy thử viết hoặc bấm micro để nói nhé!';
    return {
      source: 'offline_tier1',
      score_10: 0,
      used_required_words: [],
      missing_required_words: reqList,
      natural_cn: rawRef,
      natural_pinyin: '',
      grammar_feedback_vi: feedback,
      encouragement_vi: 'Cứ mạnh dạn đặt câu từng bước — sai đâu mình sửa đó là nhớ rất lâu!',
      van_phong_audit: auditVietnameseNaturalness(feedback),
    };
  }

  const userChars = extractCjkChars(answer);
  const usedRequired = reqList.filter((w) => answer.includes(toSimplified(w)));
  const missingRequired = reqList.filter((w) => !answer.includes(toSimplified(w)));

  if (userChars.length === 0) {
    const feedback = 'Câu trả lời hiện chưa có chữ Hán. Bạn hãy gõ chữ Hán (Giản thể hoặc Phồn thể, hoặc dùng bàn phím Pinyin / Micro nói tiếng Trung).';
    return {
      source: 'offline_tier1',
      score_10: 1,
      used_required_words: [],
      missing_required_words: reqList,
      natural_cn: rawRef || rawAnswer,
      natural_pinyin: '',
      grammar_feedback_vi: feedback,
      encouragement_vi: 'Thử lại bằng chữ Hán nhé, bạn làm được mà!',
      van_phong_audit: auditVietnameseNaturalness(feedback),
    };
  }

  // Deterministic transparent score (1..10):
  // - Required words coverage: up to 5 points
  // - Character similarity against reference: up to 3.5 points
  // - Sentence completeness (length >= 4 CJK chars): up to 1.5 points
  const reqRatio = reqList.length > 0 ? usedRequired.length / reqList.length : 1;
  let simRatio = 0.5;
  if (ref) {
    const refSet = new Set(extractCjkChars(ref));
    const userSet = new Set(userChars);
    let overlap = 0;
    for (const ch of userSet) {
      if (refSet.has(ch)) overlap += 1;
    }
    const union = new Set([...refSet, ...userSet]).size || 1;
    simRatio = overlap / union;
  }
  const lengthPts = Math.min(1.5, (userChars.length / 6) * 1.5);
  const rawScore = Math.round(reqRatio * 5 + simRatio * 3.5 + lengthPts);
  const exactMatch = Boolean(ref) && answer === ref;
  const score10 = Math.max(2, Math.min(10, exactMatch ? 10 : rawScore));

  const feedbackParts = [];
  if (usedTraditionalInput) {
    feedbackParts.push('Đã tự động nhận diện và chấm chuẩn chữ Phồn thể bạn nhập.');
  }
  if (usedRequired.length > 0) {
    feedbackParts.push(`Đã lồng đúng từ bắt buộc: ${usedRequired.join(', ')}.`);
  }
  if (missingRequired.length > 0) {
    feedbackParts.push(`Còn thiếu từ bắt buộc: ${missingRequired.join(', ')}.`);
  }
  if (ref && !exactMatch) {
    feedbackParts.push('So sánh với câu tham khảo để học thêm cách diễn đạt tự nhiên hơn (chế độ chấm Offline 0-Token; nhập Gemini API Key để AI sửa ngữ pháp chi tiết từng chữ).');
  } else if (exactMatch) {
    feedbackParts.push('Khớp chuẩn 100% với câu mẫu tiếng Trung!');
  }

  const encouragement =
    score10 >= 8
      ? 'Xuất sắc quá! Câu dịch rõ ý và đúng trọng tâm từ vựng!'
      : score10 >= 6
        ? 'Rất tốt! Bạn đã nắm được khung câu, thử bổ sung thêm từ bắt buộc để đạt 9–10 điểm nhé!'
        : `Cố lên nhé! Câu gốc "${vietnamesePrompt || ''}" hơi dài một chút — bạn xem câu mẫu bên trên rồi viết lại 1 lần là thuộc ngay!`;

  const grammarFeedback = naturalizeVietnameseText(feedbackParts.join(' '));

  return {
    source: 'offline_tier1',
    score_10: score10,
    used_required_words: usedRequired,
    missing_required_words: missingRequired,
    natural_cn: rawRef || rawAnswer,
    natural_pinyin: '',
    grammar_feedback_vi: grammarFeedback,
    encouragement_vi: naturalizeVietnameseText(encouragement),
    van_phong_audit: auditVietnameseNaturalness(grammarFeedback),
  };
}

/**
 * Grades user's Vietnamese->Chinese translation via Gemini with deterministic offline fallback.
 * Accepts both Simplified and Traditional Chinese seamlessly via `toSimplified()`.
 */
export async function gradeTranslationWithGemini({
  vietnamesePrompt = '',
  requiredWords = [],
  userAnswerCn = '',
  referenceCn = '',
  settings = {},
} = {}) {
  const apiKey = String(settings?.geminiApiKey || '').trim();
  const offline = offlineGradeTranslation({ vietnamesePrompt, requiredWords, userAnswerCn, referenceCn });

  if (!apiKey || !String(userAnswerCn || '').trim()) {
    return offline;
  }

  const normalizedUserCn = toSimplified(String(userAnswerCn || '').trim());
  const normalizedRefCn = toSimplified(String(referenceCn || '').trim());

  const prompt = [
    'Bạn là giáo viên tiếng Trung bản xứ chấm bài dịch Việt -> Trung cho học viên Việt Nam. Chấp nhận cả chữ Giản thể lẫn chữ Phồn thể tương đương 100%.',
    `Đề tiếng Việt: "${vietnamesePrompt}"`,
    `Từ bắt buộc nên dùng: ${(requiredWords || []).join(', ') || '(không bắt buộc)'}`,
    `Câu tham khảo: "${normalizedRefCn || referenceCn}"`,
    `Bài dịch của học viên: "${userAnswerCn}"${normalizedUserCn !== String(userAnswerCn || '').trim() ? ` (quy đổi Giản thể: "${normalizedUserCn}")` : ''}`,
    'Hãy chấm điểm công tâm (0-10) và trả về DUY NHẤT 1 JSON:',
    '{',
    '  "score_10": 8,',
    '  "used_required_words": ["từ đã dùng đúng"],',
    '  "missing_required_words": ["từ còn thiếu nếu có"],',
    '  "natural_cn": "Câu tiếng Trung tự nhiên như người bản xứ",',
    '  "natural_pinyin": "Pinyin của câu natural_cn",',
    '  "grammar_feedback_vi": "Nhận xét rõ ràng bằng tiếng Việt tự nhiên: khen điểm đúng + giải thích lỗi trật tự từ/dùng từ nếu có",',
    '  "encouragement_vi": "1 câu động viên ấm áp ngắn gọn"',
    '}',
  ].join('\n');

  try {
    const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.3);
    const score = Math.max(0, Math.min(10, Math.round(Number(parsed.score_10) || offline.score_10)));
    const grammarFeedback = naturalizeVietnameseText(
      String(parsed.grammar_feedback_vi || offline.grammar_feedback_vi),
    );
    const encouragement = naturalizeVietnameseText(
      String(parsed.encouragement_vi || offline.encouragement_vi),
    );
    return {
      source: 'gemini_live',
      model,
      score_10: score,
      used_required_words: Array.isArray(parsed.used_required_words)
        ? parsed.used_required_words.map(String)
        : offline.used_required_words,
      missing_required_words: Array.isArray(parsed.missing_required_words)
        ? parsed.missing_required_words.map(String)
        : offline.missing_required_words,
      natural_cn: String(parsed.natural_cn || referenceCn || userAnswerCn),
      natural_pinyin: String(parsed.natural_pinyin || ''),
      grammar_feedback_vi: grammarFeedback,
      encouragement_vi: encouragement,
      van_phong_audit: auditVietnameseNaturalness(grammarFeedback),
    };
  } catch {
    return offline;
  }
}

function detectTranslationDirection(text, direction) {
  const dir = String(direction || 'auto').toLowerCase();
  if (dir === 'zh_to_vi' || dir === 'cn_to_vi' || dir === 'cn-vi' || dir === 'zh-vi') return 'zh_to_vi';
  if (dir === 'vi_to_zh' || dir === 'vi_to_cn' || dir === 'vi-cn' || dir === 'vi-zh') return 'vi_to_zh';
  return HANZI_RE.test(String(text || '')) ? 'zh_to_vi' : 'vi_to_zh';
}

function collectOfflineKeyWords(text, vocabContext = []) {
  const src = String(text || '').trim();
  const keyWords = [];
  const seen = new Set();

  // 1. Check user's vocabContext matches
  for (const raw of Array.isArray(vocabContext) ? vocabContext : []) {
    const w = normalizeWordInput(raw);
    if (!w || seen.has(w.hanzi)) continue;
    const hitCn = src.includes(w.hanzi);
    const hitVi = w.meaning_vi && src.toLowerCase().includes(w.meaning_vi.toLowerCase().split(/[,;]/)[0].trim());
    if (hitCn || hitVi) {
      seen.add(w.hanzi);
      keyWords.push({ w: w.hanzi, py: w.pinyin, hv: '', vi: w.meaning_vi });
    }
  }

  // 2. Query dictionary engine for exact Hanzi chunks or Vietnamese query
  const hanziChunks = src.match(HANZI_SEQ_RE) || [];
  for (const chunk of hanziChunks.slice(0, 6)) {
    const hits = searchBilingual(chunk, 'cn', 4);
    for (const h of hits) {
      if (seen.has(h.w)) continue;
      if (chunk.includes(h.w) || h.w === chunk) {
        seen.add(h.w);
        keyWords.push({ w: h.w, py: h.py, hv: h.hv, vi: h.vi });
      }
    }
  }

  if (keyWords.length === 0 && src) {
    const hits = searchBilingual(src, HANZI_RE.test(src) ? 'cn' : 'vi', 5);
    for (const h of hits) {
      if (seen.has(h.w)) continue;
      seen.add(h.w);
      keyWords.push({ w: h.w, py: h.py, hv: h.hv, vi: h.vi });
    }
  }

  return keyWords.slice(0, 8);
}

/**
 * 2-Way Translator (`mode === 'translate'`) & Free-Form AI Tutor (`mode === 'ask'`).
 */
export async function askTutorOrTranslate({
  mode = 'translate',
  text = '',
  direction = 'auto',
  vocabContext = [],
  settings = {},
} = {}) {
  const input = String(text || '').trim();
  const resolvedMode = mode === 'ask' ? 'ask' : 'translate';
  const resolvedDir = detectTranslationDirection(input, direction);

  if (!input) {
    if (resolvedMode === 'translate') {
      return {
        source: 'offline_tier1',
        mode: 'translate',
        direction: resolvedDir,
        input_text: '',
        translated_text: '',
        pinyin: '',
        literal_vi: '',
        key_words: [],
        usage_note_vi: 'Hãy nhập câu tiếng Việt hoặc tiếng Trung cần dịch nhé!',
      };
    }
    return {
      source: 'offline_tier1',
      mode: 'ask',
      answer_vi: 'Hãy nhập câu hỏi ngữ pháp, phân biệt từ gần nghĩa, hoặc dán câu tiếng Trung cần sửa nhé!',
      summary_cn: '',
      summary_pinyin: '',
      examples: [],
      key_words: [],
      tips_vi: '',
    };
  }

  const apiKey = String(settings?.geminiApiKey || '').trim();
  const offlineKeyWords = collectOfflineKeyWords(input, vocabContext);

  // Offline fallback if no Gemini API key
  if (!apiKey) {
    if (resolvedMode === 'translate') {
      const glossText =
        offlineKeyWords.length > 0
          ? offlineKeyWords
              .map((k) => (resolvedDir === 'zh_to_vi' ? `${k.w} (${k.vi || k.hv || k.py})` : `${k.w} [${k.py}]`))
              .join(' · ')
          : '(Chế độ Offline: chưa tìm thấy cụm từ khớp trong từ điển cục bộ)';
      const usageNote =
        'Đang chạy tra cứu từ khóa Offline 0-Token. Nhập Gemini API Key miễn phí trong mục ⚙️ Cài đặt để dịch mượt cả đoạn văn 2 chiều Việt ⇄ Trung kèm phân tích ngữ pháp!';
      return {
        source: 'offline_tier1',
        mode: 'translate',
        direction: resolvedDir,
        input_text: input,
        translated_text: glossText,
        pinyin: offlineKeyWords.map((k) => k.py).filter(Boolean).join(' '),
        literal_vi: offlineKeyWords.map((k) => `${k.w}: ${k.vi || k.hv || '?'}`).join(' | '),
        key_words: offlineKeyWords,
        usage_note_vi: usageNote,
        van_phong_audit: auditVietnameseNaturalness(resolvedDir === 'zh_to_vi' ? glossText : usageNote),
      };
    }

    const answerVi =
      offlineKeyWords.length > 0
        ? `Gia sư Offline tìm thấy ${offlineKeyWords.length} từ khóa liên quan trong từ điển và Sổ tay của tôi. Hãy bấm vào từng thẻ từ bên dưới để xem chi tiết bộ thủ, lượng từ và ví dụ. Nhập Gemini API Key miễn phí trong ⚙️ Cài đặt để hỏi đáp ngữ pháp & sửa câu tự do!`
        : 'Để hỏi đáp Gia sư AI (giải thích ngữ pháp, phân biệt từ gần nghĩa, sửa bài viết), bạn hãy dán Gemini API Key miễn phí trong mục ⚙️ Cài đặt nhé!';
    return {
      source: 'offline_tier1',
      mode: 'ask',
      answer_vi: answerVi,
      summary_cn: offlineKeyWords.map((k) => k.w).join('、'),
      summary_pinyin: offlineKeyWords.map((k) => k.py).filter(Boolean).join(', '),
      examples: [],
      key_words: offlineKeyWords,
      tips_vi: 'Mẹo: Bạn có thể bấm trực tiếp vào bất kỳ thẻ từ khóa nào để tra từ điển HanCidian đầy đủ ngay lập tức.',
      van_phong_audit: auditVietnameseNaturalness(answerVi),
    };
  }

  const vocabHint = (Array.isArray(vocabContext) ? vocabContext : [])
    .slice(0, 12)
    .map(normalizeWordInput)
    .filter(Boolean)
    .map((w) => `${w.hanzi}(${w.meaning_vi || w.pinyin})`)
    .join(', ');

  if (resolvedMode === 'translate') {
    const dirDesc = resolvedDir === 'zh_to_vi' ? 'Tiếng Trung -> Tiếng Việt' : 'Tiếng Việt -> Tiếng Trung';
    const prompt = [
      `Bạn là biên dịch viên Trung-Việt chuyên nghiệp. Hãy dịch câu sau theo chiều: ${dirDesc}.`,
      vocabHint ? `Từ vựng sổ tay người dùng (ưu tiên dùng nếu hợp ngữ cảnh): ${vocabHint}` : '',
      `Nội dung cần dịch: "${input}"`,
      'Trả về DUY NHẤT 1 JSON:',
      '{',
      '  "translated_text": "Bản dịch tự nhiên, chuẩn xác nhất",',
      '  "pinyin": "Pinyin có dấu thanh cho phần tiếng Trung",',
      '  "literal_vi": "Dịch sát nghĩa từng cụm để người học hiểu cấu trúc",',
      '  "key_words": [',
      '    { "w": "Từ tiếng Trung", "py": "pinyin", "hv": "HÁN VIỆT", "vi": "nghĩa ngắn" }',
      '  ],',
      '  "usage_note_vi": "Ghi chú ngắn gọn về sắc thái/ngữ cảnh dùng tự nhiên"',
      '}',
    ].filter(Boolean).join('\n');

    try {
      const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.25);
      const rawTranslated = String(parsed.translated_text || '');
      const translatedText = resolvedDir === 'zh_to_vi'
        ? naturalizeVietnameseText(rawTranslated)
        : rawTranslated;
      const usageNoteVi = naturalizeVietnameseText(String(parsed.usage_note_vi || ''));
      const literalVi = naturalizeVietnameseText(String(parsed.literal_vi || ''));
      const auditSample = resolvedDir === 'zh_to_vi'
        ? (translatedText || usageNoteVi)
        : (usageNoteVi || literalVi);
      return {
        source: 'gemini_live',
        model,
        mode: 'translate',
        direction: resolvedDir,
        input_text: input,
        translated_text: translatedText,
        pinyin: String(parsed.pinyin || ''),
        literal_vi: literalVi,
        key_words: Array.isArray(parsed.key_words)
          ? parsed.key_words.map((k) => ({
              w: String(k?.w || ''),
              py: String(k?.py || ''),
              hv: String(k?.hv || '').toUpperCase(),
              vi: String(k?.vi || ''),
            })).filter((k) => k.w)
          : offlineKeyWords,
        usage_note_vi: usageNoteVi,
        van_phong_audit: auditVietnameseNaturalness(auditSample),
      };
    } catch (err) {
      const fallbackNote = `Gemini tạm bận (${err?.message || 'lỗi mạng'}). Đã hiển thị từ khóa tra nhanh ngoại tuyến.`;
      return {
        source: 'offline_fallback_on_error',
        mode: 'translate',
        direction: resolvedDir,
        input_text: input,
        translated_text: offlineKeyWords.map((k) => `${k.w} (${k.vi || k.py})`).join(' · ') || input,
        pinyin: offlineKeyWords.map((k) => k.py).filter(Boolean).join(' '),
        literal_vi: '',
        key_words: offlineKeyWords,
        usage_note_vi: fallbackNote,
        van_phong_audit: auditVietnameseNaturalness(fallbackNote),
      };
    }
  }

  // mode === 'ask'
  const prompt = [
    'Bạn là Gia sư Tiếng Trung tận tâm, giải thích ngắn gọn, dễ hiểu cho học viên Việt Nam.',
    vocabHint ? `Ngữ cảnh Sổ tay của tôi: ${vocabHint}` : '',
    `Câu hỏi / đoạn cần giải thích hoặc sửa lỗi: "${input}"`,
    'Trả về DUY NHẤT 1 JSON:',
    '{',
    '  "answer_vi": "Câu trả lời rõ ràng, có cấu trúc dễ đọc bằng tiếng Việt",',
    '  "summary_cn": "Câu chốt / mẫu câu chuẩn bằng tiếng Trung",',
    '  "summary_pinyin": "Pinyin của câu chốt",',
    '  "examples": [',
    '    { "cn": "Câu ví dụ 1", "py": "Pinyin", "vi": "Nghĩa tiếng Việt" }',
    '  ],',
    '  "key_words": [',
    '    { "w": "Từ trọng tâm", "py": "pinyin", "hv": "HÁN VIỆT", "vi": "nghĩa ngắn" }',
    '  ],',
    '  "tips_vi": "1 mẹo ghi nhớ nhanh tránh nhầm lẫn"',
    '}',
  ].filter(Boolean).join('\n');

  try {
    const { parsed, model } = await callGeminiJson(apiKey, settings?.geminiModel, prompt, 0.35);
    const answerVi = naturalizeVietnameseText(String(parsed.answer_vi || ''));
    const tipsVi = naturalizeVietnameseText(String(parsed.tips_vi || ''));
    return {
      source: 'gemini_live',
      model,
      mode: 'ask',
      answer_vi: answerVi,
      summary_cn: String(parsed.summary_cn || ''),
      summary_pinyin: String(parsed.summary_pinyin || ''),
      examples: Array.isArray(parsed.examples)
        ? parsed.examples.map((ex) => ({
            cn: String(ex?.cn || ''),
            py: String(ex?.py || ''),
            vi: naturalizeVietnameseText(String(ex?.vi || '')),
          })).filter((ex) => ex.cn)
        : [],
      key_words: Array.isArray(parsed.key_words)
        ? parsed.key_words.map((k) => ({
            w: String(k?.w || ''),
            py: String(k?.py || ''),
            hv: String(k?.hv || '').toUpperCase(),
            vi: String(k?.vi || ''),
          })).filter((k) => k.w)
        : offlineKeyWords,
      tips_vi: tipsVi,
      van_phong_audit: auditVietnameseNaturalness(answerVi),
    };
  } catch (err) {
    const fallbackAns = `Gemini tạm bận (${err?.message || 'lỗi mạng'}). Dưới đây là các từ khóa khớp trong từ điển cục bộ để chị tra nhanh.`;
    return {
      source: 'offline_fallback_on_error',
      mode: 'ask',
      answer_vi: fallbackAns,
      summary_cn: offlineKeyWords.map((k) => k.w).join('、'),
      summary_pinyin: offlineKeyWords.map((k) => k.py).filter(Boolean).join(', '),
      examples: [],
      key_words: offlineKeyWords,
      tips_vi: 'Thử bấm gửi lại sau vài giây nhé!',
      van_phong_audit: auditVietnameseNaturalness(fallbackAns),
    };
  }
}
