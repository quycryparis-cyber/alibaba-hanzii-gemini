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
  auditVietnameseNaturalness,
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

function shortViHw(rawVi, maxLen = 40) {
  const raw = String(rawVi || '').replace(/\b(?:LT|CL)\s*:[^;,.()]+/gi, '').replace(/\[[^\]]*\]/g, '').trim();
  const first = raw.split(/[;；(（]/)[0].trim();
  let chosen = first || raw || 'từ vựng tiếng Trung';
  if (chosen.includes(',')) {
    const parts = chosen.split(',').map((p) => p.trim()).filter(Boolean);
    chosen = parts.length >= 2 && parts[0].length + parts[1].length + 2 <= maxLen
      ? `${parts[0]}, ${parts[1]}`
      : (parts[0] || chosen);
  }
  chosen = chosen.replace(/[:：,\-–—\s]+$/, '').trim();
  if (chosen.length > maxLen) return `${chosen.slice(0, maxLen - 1).trim()}…`;
  return chosen || 'từ vựng tiếng Trung';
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

const HW_MEANING_SENTENCE_FRAMES = Object.freeze([
  (w) => `我们在今天的日常交流中提到了“${w.hanzi}”。`,
  (w) => `学会灵活运用“${w.hanzi}”，能让表达更地道。`,
  (w) => `同事在刚才的会议纪要里专门标出了“${w.hanzi}”。`,
  (w) => `读完这段中文文章，我对“${w.hanzi}”印象很深刻。`,
  (w) => `请你把“${w.hanzi}”放进今天的重点复习清单里。`,
  (w) => `在实际沟通时，准确理解“${w.hanzi}”非常重要。`,
  (w) => `这段对话里反复出现了关键词“${w.hanzi}”。`,
  (w) => `如果能用“${w.hanzi}”造两个自然句子，就记得特别牢。`,
]);

const HW_FILL_BLANK_FRAMES = Object.freeze([
  (w, m) => ({ cn: `今天在工作中，我们经常会提到“______”。`, vi: `Hôm nay trong công việc, chúng tôi rất hay nhắc tới “${m}”.` }),
  (w, m) => ({ cn: `在和客户沟通之前，请先确认清楚“______”。`, vi: `Trước khi trao đổi với khách hàng, hãy xác nhận rõ “${m}”.` }),
  (w, m) => ({ cn: `这段关于中国文化的短文里重点讲到了“______”。`, vi: `Đoạn văn ngắn về văn hóa Trung Hoa này nhắc trọng tâm tới “${m}”.` }),
  (w, m) => ({ cn: `如果每天都花十分钟练习“______”，进步就会很快。`, vi: `Nếu mỗi ngày dành 10 phút luyện “${m}” thì sẽ tiến bộ rất nhanh.` }),
  (w, m) => ({ cn: `大家在讨论方案时，一致认为“______”最关键。`, vi: `Khi bàn phương án, mọi người đều đồng ý “${m}” là then chốt nhất.` }),
  (w, m) => ({ cn: `老师提醒我们写句子时别忘了用上“______”。`, vi: `Thầy giáo nhắc chúng tôi khi đặt câu đừng quên dùng “${m}”.` }),
  (w, m) => ({ cn: `最近在朋友圈和新闻里，经常能看到“______”。`, vi: `Gần đây trên mạng xã hội và tin tức rất hay bắt gặp “${m}”.` }),
  (w, m) => ({ cn: `做好笔记以后，我对“______”的理解更透彻了。`, vi: `Sau khi ghi chú cẩn thận, tôi đã hiểu sâu hơn về “${m}”.` }),
]);

// 16 Distinct Vietnamese -> Chinese Translation Frames (disjoint rotation per seed)
const VI_TO_ZH_FRAMES = Object.freeze([
  (w, m, py) => ({
    vietnamese_prompt: `Hôm nay tôi đang ôn tập và sử dụng từ "${m}" trong công việc hằng ngày.`,
    hint_pinyin: `Jīntiān wǒ zài gōngzuò zhōng shǐyòng le ${py}.`,
    reference_cn: w.example_cn || `今天我在工作中使用了${w.hanzi}。`,
    reference_pinyin: `Jīntiān wǒ zài gōngzuò zhōng shǐyòng le ${py}.`,
    grammar_note_vi: `Cấu trúc "在 + địa điểm/ngữ cảnh + động từ" (trong công việc...), đặt "${w.hanzi}" ${wrapHwPy(py, true)} đúng vị trí tân ngữ.`,
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Xin vui lòng gửi giúp tôi thông tin mới nhất về "${m}" trước thứ Sáu nhé.`,
    hint_pinyin: `Qǐng zài xīngqīwǔ zhīqián fā gěi wǒ zuìxīn de ${py} xìnxī.`,
    reference_cn: `请在星期五之前发给我最新的${w.hanzi}信息。`,
    reference_pinyin: `Qǐng zài xīngqīwǔ zhīqián fā gěi wǒ zuìxīn de ${py} xìnxī.`,
    grammar_note_vi: 'Cấu trúc thời gian "在 + mốc thời gian + 之前" luôn đứng TRƯỚC động từ chính "发给我".',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Trước khi quyết định, chúng ta nên kiểm tra kỹ "${m}" rồi mới trao đổi tiếp.`,
    hint_pinyin: `Juédìng zhīqián, wǒmen yīnggāi zǐxì jiǎnchá ${py} zài gōutōng.`,
    reference_cn: `决定之前，我们应该仔细检查${w.hanzi}再沟通。`,
    reference_pinyin: `Juédìng zhīqián, wǒmen yīnggāi zǐxì jiǎnchá ${py} zài gōutōng.`,
    grammar_note_vi: 'Cấu trúc "应该... 再..." diễn tả trình tự làm việc A trước rồi mới thực hiện việc B.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Nhờ tìm hiểu văn hóa Trung Quốc và luyện tập từ "${m}", tiếng Trung của tôi ngày càng tốt hơn!`,
    hint_pinyin: `Tōngguò liǎojiě Zhōngguó wénhuà hé liànxí ${py}, wǒ de Zhōngwén yuèláiyuè hǎo le!`,
    reference_cn: `通过了解中国文化和练习“${w.hanzi}”，我的中文越来越好了！`,
    reference_pinyin: `Tōngguò liǎojiě Zhōngguó wénhuà hé liànxí "${py}", wǒ de Zhōngwén yuèláiyuè hǎo le!`,
    grammar_note_vi: 'Mẫu câu "通过... + 越来越 + Tính từ" diễn đạt kết quả tích lũy tăng dần rất tự nhiên.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Cuối tuần này tôi dự định cùng bạn bè bàn kỹ hơn về "${m}".`,
    hint_pinyin: `Zhè ge zhōumò wǒ dǎsuàn hé péngyou yìqǐ tǎolùn ${py}.`,
    reference_cn: `这个周末我打算和朋友一起仔细讨论${w.hanzi}。`,
    reference_pinyin: `Zhè ge zhōumò wǒ dǎsuàn hé péngyou yìqǐ zǐxì tǎolùn ${py}.`,
    grammar_note_vi: 'Mẫu "打算 + và/cùng ai (和……一起) + Động từ": cụm "和朋友一起" luôn đứng trước động từ.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Theo bạn thì yếu tố "${m}" có quan trọng đối với kế hoạch tháng tới không?`,
    hint_pinyin: `Nǐ juéde ${py} duì xià gè yuè de jìhuà zhòngyào ma?`,
    reference_cn: `你觉得${w.hanzi}对下个月的计划重要吗？`,
    reference_pinyin: `Nǐ juéde ${py} duì xià gè yuè de jìhuà zhòngyào ma?`,
    grammar_note_vi: 'Cấu trúc "A 对 B + Tính từ" (A đối với B như thế nào), chú ý đưa cụm "对……" lên trước tính từ 重要.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Sáng nay trong cuộc họp, quản lý đã nhấn mạnh ba lần về "${m}".`,
    hint_pinyin: `Jīntiān shàngwǔ zài huìyì shàng, jīnglǐ qiángdiào le sān cì ${py}.`,
    reference_cn: `今天上午在会议上，经理强调了三次${w.hanzi}。`,
    reference_pinyin: `Jīntiān shàngwǔ zài huìyì shàng, jīnglǐ qiángdiào le sān cì ${py}.`,
    grammar_note_vi: 'Trật tự trạng ngữ chuẩn: Thời gian (今天上午) + Địa điểm (在会议上) + Chủ ngữ + Động từ + Số lần (三次).',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Nếu đối tác muốn biết thêm về "${m}", chúng ta có thể gửi tài liệu ngay hôm nay.`,
    hint_pinyin: `Rúguǒ hézuò huǒbàn xiǎng liǎojiě ${py}, wǒmen jīntiān jiù kěyǐ fā zīliào.`,
    reference_cn: `如果合作伙伴想了解${w.hanzi}，我们今天就可以发资料。`,
    reference_pinyin: `Rúguǒ hézuò huǒbàn xiǎng liǎojiě ${py}, wǒmen jīntiān jiù kěyǐ fā zīliào.`,
    grammar_note_vi: 'Cặp liên từ điều kiện "如果……，就……" (nếu… thì…), nhớ đặt 就 sau chủ ngữ 我们 ở vế hai.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Hôm qua tôi chưa kịp xem kỹ phần ghi chú liên quan đến "${m}".`,
    hint_pinyin: `Zuótiān wǒ méi láidejí zǐxì kàn guānyú ${py} de bǐjì.`,
    reference_cn: `昨天我没来得及仔细看关于${w.hanzi}的笔记。`,
    reference_pinyin: `Zuótiān wǒ méi láidejí zǐxì kàn guānyú ${py} de bǐjì.`,
    grammar_note_vi: 'Phủ định việc chưa kịp làm trong quá khứ dùng "没来得及" {{py:(méi láidejí)}}, không dùng 不.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `So với năm ngoái, năm nay mọi người quan tâm nhiều hơn tới "${m}".`,
    hint_pinyin: `Gēn qùnián bǐ, jīnnián dàjiā gèng guānzhù ${py}.`,
    reference_cn: `跟去年比，今年大家更关注${w.hanzi}。`,
    reference_pinyin: `Gēn qùnián bǐ, jīnnián dàjiā gèng guānzhù ${py}.`,
    grammar_note_vi: 'Mẫu so sánh "跟 A 比，B 更……" (so với A thì B càng...), tránh dùng 很 sau 比.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Làm ơn giải thích ngắn gọn giúp tôi điểm khác biệt của "${m}" được không?`,
    hint_pinyin: `Qǐngwèn néng bù néng jiǎndān jiěshì yíxià ${py} de qūbié?`,
    reference_cn: `请问能不能简单解释一下${w.hanzi}的区别？`,
    reference_pinyin: `Qǐngwèn néng bù néng jiǎndān jiěshì yíxià ${py} de qūbié?`,
    grammar_note_vi: 'Câu hỏi lịch sự chính phản "请问能不能 + Động từ + 一下" rất hay dùng khi giao tiếp thực tế.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Tôi đã lưu cụm từ "${m}" vào sổ tay để mỗi sáng đọc lại một lượt.`,
    hint_pinyin: `Wǒ bǎ ${py} cún jìn le bǐjìběn, měitiān zǎoshang dú yí biàn.`,
    reference_cn: `我把“${w.hanzi}”存进了笔记本，每天早上读一遍。`,
    reference_pinyin: `Wǒ bǎ "${py}" cún jìn le bǐjìběn, měitiān zǎoshang dú yí biàn.`,
    grammar_note_vi: 'Câu chữ 把: "Chủ ngữ + 把 + Tân ngữ + Động từ + Bổ ngữ kết quả (进/好/完)".',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Dù lịch làm việc khá bận, cô ấy vẫn sắp xếp thời gian tìm hiểu "${m}".`,
    hint_pinyin: `Suīrán gōngzuò hěn máng, dànshì tā háishì ānpái shíjiān liǎojiě ${py}.`,
    reference_cn: `虽然工作很忙，但是她还是安排时间了解${w.hanzi}。`,
    reference_pinyin: `Suīrán gōngzuò hěn máng, dànshì tā háishì ānpái shíjiān liǎojiě ${py}.`,
    grammar_note_vi: 'Cặp liên từ nhượng bộ "虽然……，但是……还是……" (tuy… nhưng vẫn…).',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Ở Hàng Châu và Thượng Hải, người trẻ rất hay nhắc đến "${m}" khi trò chuyện.`,
    hint_pinyin: `Zài Hángzhōu hé Shànghǎi, niánqīngrén liáotiān shí cháng tídào ${py}.`,
    reference_cn: `在杭州和上海，年轻人聊天时常提到${w.hanzi}。`,
    reference_pinyin: `Zài Hángzhōu hé Shànghǎi, niánqīngrén liáotiān shí cháng tídào ${py}.`,
    grammar_note_vi: 'Cụm thời gian "……时" (khi...) đặt ngay sau chủ ngữ và trước phó từ tần suất 常.',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Chỉ cần chuẩn bị chu đáo phần "${m}", buổi trao đổi ngày mai sẽ rất suôn sẻ.`,
    hint_pinyin: `Zhǐyào zhǔnbèi hǎo ${py}, míngtiān de gōutōng jiù huì hěn shùnlì.`,
    reference_cn: `只要准备好${w.hanzi}，明天的沟通就会很顺利。`,
    reference_pinyin: `Zhǐyào zhǔnbèi hǎo ${py}, míngtiān de gōutōng jiù huì hěn shùnlì.`,
    grammar_note_vi: 'Cấu trúc điều kiện đủ "只要……，就……" (chỉ cần… là sẽ…).',
  }),
  (w, m, py) => ({
    vietnamese_prompt: `Bạn đã từng gặp tình huống thực tế nào cần dùng đến "${m}" chưa?`,
    hint_pinyin: `Nǐ yǐqián yùdào guò xūyào yòngdào ${py} de qíngkuàng ma?`,
    reference_cn: `你以前遇到过需要用到${w.hanzi}的情况吗？`,
    reference_pinyin: `Nǐ yǐqián yùdào guò xūyào yòngdào ${py} de qíngkuàng ma?`,
    grammar_note_vi: 'Trợ từ động thái "过" {{py:(guò)}} sau động từ 遇到 diễn tả trải nghiệm "đã từng gặp qua".',
  }),
]);

// 8 Distinct Word-Order Puzzle Templates (4 disjoint templates per seed)
const WORD_ORDER_FRAMES = Object.freeze([
  (w, m, py) => ({
    tokens: ['今天', '我在', '工作中', '使用了', w.hanzi],
    target_cn: `今天我在工作中使用了${w.hanzi}。`,
    target_py: `Jīntiān wǒ zài gōngzuò zhōng shǐyòng le ${py}.`,
    meaning_vi: `Hôm nay tôi đã sử dụng "${m}" trong công việc.`,
  }),
  (w, m, py) => ({
    tokens: ['请在', '星期五之前', '发给我', '最新的', w.hanzi, '信息'],
    target_cn: `请在星期五之前发给我最新的${w.hanzi}信息。`,
    target_py: `Qǐng zài xīngqīwǔ zhīqián fā gěi wǒ zuìxīn de ${py} xìnxī.`,
    meaning_vi: `Vui lòng gửi cho tôi thông tin mới nhất về "${m}" trước thứ Sáu.`,
  }),
  (w, m, py) => ({
    tokens: ['决定之前，', '我们应该', '仔细检查', w.hanzi, '再沟通'],
    target_cn: `决定之前，我们应该仔细检查${w.hanzi}再沟通。`,
    target_py: `Juédìng zhīqián, wǒmen yīnggāi zǐxì jiǎnchá ${py} zài gōutōng.`,
    meaning_vi: `Trước khi quyết định, chúng ta nên kiểm tra kỹ "${m}" rồi mới trao đổi tiếp.`,
  }),
  (w, m, py) => ({
    tokens: ['通过了解', '中国文化和', '练习', w.hanzi, '我的中文', '越来越好了'],
    target_cn: `通过了解中国文化和练习${w.hanzi}，我的中文越来越好了！`,
    target_py: `Tōngguò liǎojiě Zhōngguó wénhuà hé liànxí ${py}, wǒ de Zhōngwén yuèláiyuè hǎo le!`,
    meaning_vi: `Nhờ tìm hiểu văn hóa Trung Quốc và luyện "${m}", tiếng Trung của tôi ngày càng tiến bộ!`,
  }),
  (w, m, py) => ({
    tokens: ['这个周末', '我打算', '和朋友一起', '认真讨论', w.hanzi],
    target_cn: `这个周末我打算和朋友一起认真讨论${w.hanzi}。`,
    target_py: `Zhè ge zhōumò wǒ dǎsuàn hé péngyou yìqǐ rènzhēn tǎolùn ${py}.`,
    meaning_vi: `Cuối tuần này tôi dự định cùng bạn bè thảo luận kỹ về "${m}".`,
  }),
  (w, m, py) => ({
    tokens: ['只要', '提前准备好', w.hanzi, '明天的会议', '就会很顺利'],
    target_cn: `只要提前准备好${w.hanzi}，明天的会议就会很顺利。`,
    target_py: `Zhǐyào tíqián zhǔnbèi hǎo ${py}, míngtiān de huìyì jiù huì hěn shùnlì.`,
    meaning_vi: `Chỉ cần chuẩn bị trước "${m}", cuộc họp ngày mai sẽ rất suôn sẻ.`,
  }),
  (w, m, py) => ({
    tokens: ['大家在', '会议室里', '重点分享了', '关于', w.hanzi, '的经验'],
    target_cn: `大家在会议室里重点分享了关于${w.hanzi}的经验。`,
    target_py: `Dàjiā zài huìyìshì lǐ zhòngdiǎn fēnxiǎng le guānyú ${py} de jīngyàn.`,
    meaning_vi: `Mọi người trong phòng họp đã chia sẻ trọng tâm kinh nghiệm về "${m}".`,
  }),
  (w, m, py) => ({
    tokens: ['虽然', '时间很紧，', '但是她依然', '耐心核对了', w.hanzi],
    target_cn: `虽然时间很紧，但是她依然耐心核对了${w.hanzi}。`,
    target_py: `Suīrán shíjiān hěn jǐn, dànshì tā yīrán nàixīn héduì le ${py}.`,
    meaning_vi: `Dù thời gian gấp rút, cô ấy vẫn kiên nhẫn đối chiếu "${m}".`,
  }),
]);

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

function normalizeWordInput(w) {
  if (!w) return null;
  if (typeof w === 'string') {
    const clean = w.trim();
    return clean ? { hanzi: clean, pinyin: '', meaning_vi: '' } : null;
  }
  const hanzi = String(w.hanzi || w.h || w.w || w.hanzi_key || '').trim();
  if (!hanzi) return null;
  return {
    hanzi,
    pinyin: String(w.pinyin || w.p || w.py || '').trim(),
    meaning_vi: String(w.meaning_vi || w.m || w.vi || '').trim(),
    example_cn: String(w.example_cn || w.ex || '').trim(),
    example_vi: String(w.example_vi || '').trim(),
  };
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

function getHskCandidateWords(diffInfo) {
  const seen = new Set();
  const out = [];

  const pushEntry = (raw) => {
    const norm = normalizeWordInput(raw);
    if (!norm || !norm.hanzi || seen.has(norm.hanzi)) return;
    if (!HANZI_RE.test(norm.hanzi)) return;
    const idx = (!norm.pinyin || !norm.meaning_vi) ? getIndexEntrySync(norm.hanzi) : null;
    const py = norm.pinyin || idx?.py || '';
    const vi = shortViHw(norm.meaning_vi || idx?.vi || '', 40);
    if (!py || !vi || vi === 'từ vựng tiếng Trung') return;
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

  // Primary source: live HSK 3.0 pool from dict_engine.js
  const livePool = getHsk3LevelPool(diffInfo.poolKey);
  if (Array.isArray(livePool) && livePool.length > 0) {
    for (let i = 0; i < livePool.length; i += 1) {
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

  return out;
}

function getTopicCandidateWords(topicObj, diffInfo) {
  const seen = new Set();
  const out = [];

  const pushEntry = (raw) => {
    const norm = normalizeWordInput(raw);
    if (!norm || !norm.hanzi || seen.has(norm.hanzi)) return;
    if (!HANZI_RE.test(norm.hanzi)) return;
    const idx = (!norm.pinyin || !norm.meaning_vi) ? getIndexEntrySync(norm.hanzi) : null;
    const py = norm.pinyin || idx?.py || '';
    const vi = shortViHw(norm.meaning_vi || idx?.vi || '', 40);
    if (!py || !vi || vi === 'từ vựng tiếng Trung') return;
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

  // Clean & enrich user notebook words
  const cleanNotebook = [];
  const seenNb = new Set();
  for (let i = 0; i < wordList.length; i += 1) {
    const w = wordList[i];
    if (!w || !w.hanzi || seenNb.has(w.hanzi)) continue;
    seenNb.add(w.hanzi);
    const idx = (!w.pinyin || !w.meaning_vi) ? getIndexEntrySync(w.hanzi) : null;
    cleanNotebook.push({
      ...w,
      pinyin: w.pinyin || idx?.py || '',
      meaning_vi: shortViHw(w.meaning_vi || idx?.vi || w.pinyin || w.hanzi, 40),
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
  const prng = createMulberry32(hashSeedStr(`hw:${resolvedSourceMode}:${topicObj.id}:${diffInfo.label}:${resolvedSeed}`) || 1337);

  const {
    activeWords,
    anchorWords,
    hskSupplements,
    hskCandidates,
    seedCode,
    sourceMixLabel,
  } = blendHomeworkWords(wordList, diffInfo, resolvedSeed, prng, resolvedSourceMode, topicObj);

  const distractorPool = [...activeWords, ...hskCandidates.slice(0, 48), ...DEFAULT_FALLBACK_WORDS];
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

  // Word ordering for MC quizzes: honor explicit sourceMode (`notebook` & `topic` prioritize anchors first)
  const mcWordSource = resolvedSeed === 0 || resolvedSourceMode === 'notebook' || resolvedSourceMode === 'topic'
    ? (resolvedSeed === 0 ? activeWords : [...shuffleArrPrng(anchorWords, prng), ...shuffleArrPrng(hskSupplements, prng)])
    : [...shuffleArrPrng(hskSupplements, prng), ...shuffleArrPrng(anchorWords, prng)];
  const safeMcWords = mcWordSource.length > 0 ? mcWordSource : activeWords;

  // 1. 5 Zero-Spoiler Multiple-Choice Quizzes rotating across 6 types by seed
  const mcTypeRotation = [
    ['meaning', 'fill_blank', 'measure_word', 'context_usage', 'vi_to_zh'],
    ['fill_blank', 'pinyin_tone', 'context_usage', 'meaning', 'measure_word'],
    ['vi_to_zh', 'meaning', 'measure_word', 'pinyin_tone', 'context_usage'],
    ['context_usage', 'vi_to_zh', 'fill_blank', 'measure_word', 'meaning'],
    ['pinyin_tone', 'context_usage', 'vi_to_zh', 'fill_blank', 'measure_word'],
    ['meaning', 'measure_word', 'pinyin_tone', 'fill_blank', 'vi_to_zh'],
  ];
  const activeMcTypes = mcTypeRotation[resolvedSeed % mcTypeRotation.length];

  const mcQuizzes = [];
  for (let i = 0; i < 5; i += 1) {
    const qType = activeMcTypes[i];
    const w = safeMcWords[(i + resolvedSeed * 2) % safeMcWords.length];
    const correctMeaning = shortViHw(w.meaning_vi || w.pinyin || w.hanzi, 38);
    const safeMeaningHint = w.hanzi && correctMeaning.includes(w.hanzi)
      ? correctMeaning.split(w.hanzi).join('___')
      : correctMeaning;
    const pyStr = w.pinyin || '';

    if (qType === 'fill_blank') {
      const fbDists = [];
      const seenH = new Set([w.hanzi]);
      const startD = (resolvedSeed * 5 + i * 3) % distractorPool.length;
      for (let k = 0; k < distractorPool.length && fbDists.length < 3; k += 1) {
        const cand = distractorPool[(startD + k * 3) % distractorPool.length];
        if (!cand || !cand.hanzi || seenH.has(cand.hanzi)) continue;
        seenH.add(cand.hanzi);
        fbDists.push(cand.hanzi);
      }
      const frame = HW_FILL_BLANK_FRAMES[(resolvedSeed * 3 + i) % HW_FILL_BLANK_FRAMES.length](w, safeMeaningHint);
      const useEx = w.example_cn && w.example_cn.includes(w.hanzi) && resolvedSeed === 0;
      const sentence = useEx ? w.example_cn.split(w.hanzi).join('______') : frame.cn;
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'fill_blank',
        target_hanzi: w.hanzi,
        question_vi: `Chọn từ tiếng Trung thích hợp điền vào chỗ trống (${useEx ? `nghĩa: "${safeMeaningHint}"` : frame.vi}):`,
        sentence_cn: sentence,
        options: pickFourUnique(w.hanzi, fbDists, ['学习', '工作', '朋友', '文化']),
        answer: w.hanzi,
        explanation_vi: `Từ cần điền là “${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} — nghĩa là "${correctMeaning}".`,
        pinyinRequired: false,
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
      });
    } else {
      // Meaning quiz (0-spoiler, no synthetic suffix, Pinyin wrapped in {{py:...}})
      const mDists = [];
      const seenM = new Set([correctMeaning.toLowerCase()]);
      const startD = (resolvedSeed * 7 + i * 4 + 1) % distractorPool.length;
      for (let k = 0; k < distractorPool.length && mDists.length < 3; k += 1) {
        const cand = distractorPool[(startD + k * 3) % distractorPool.length];
        const cm = shortViHw(cand?.meaning_vi || '', 38);
        if (!cm || cm === 'từ vựng tiếng Trung' || seenM.has(cm.toLowerCase())) continue;
        if (cm.toLowerCase().includes(correctMeaning.toLowerCase()) || correctMeaning.toLowerCase().includes(cm.toLowerCase())) continue;
        seenM.add(cm.toLowerCase());
        mDists.push(cm);
      }
      const sentFrame = HW_MEANING_SENTENCE_FRAMES[(resolvedSeed * 3 + i) % HW_MEANING_SENTENCE_FRAMES.length];
      mcQuizzes.push({
        id: `mc_${resolvedSeed}_${i + 1}`,
        type: 'meaning',
        target_hanzi: w.hanzi,
        question_vi: `Từ “${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} có nghĩa tiếng Việt sát nhất là gì?`,
        sentence_cn: (w.example_cn && resolvedSeed === 0) ? w.example_cn : sentFrame(w),
        options: pickFourUnique(correctMeaning, mDists, backupDistractors),
        answer: correctMeaning,
        explanation_vi: `“${w.hanzi}”${pyStr ? ` ${wrapHwPy(pyStr, true)}` : ''} có nghĩa là: ${correctMeaning}.`,
        pinyinRequired: false,
      });
    }
  }

  // 2. 4 Vietnamese -> Chinese Essay Translation Tasks (rotating across 16 disjoint frames!)
  const transWordPicks = [];
  const usedTransW = new Set();
  const pushTransWord = (wObj) => {
    if (!wObj || !wObj.hanzi || usedTransW.has(wObj.hanzi)) return;
    usedTransW.add(wObj.hanzi);
    transWordPicks.push(wObj);
  };
  if (resolvedSeed === 0) {
    for (let i = 0; i < activeWords.length && transWordPicks.length < 4; i += 1) pushTransWord(activeWords[i]);
  } else if (resolvedSourceMode === 'notebook' || resolvedSourceMode === 'topic') {
    const rotAnchors = shuffleArrPrng(anchorWords, prng);
    for (const a of rotAnchors) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(a);
    }
    const rotHsk = shuffleArrPrng(hskSupplements, prng);
    for (const h of rotHsk) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(h);
    }
  } else {
    // Include anchor notebook words first (max 2) + fresh HSK words so consecutive seeds mix anchor + fresh vocab
    const rotAnchors = shuffleArrPrng(anchorWords, prng).slice(0, Math.min(2, anchorWords.length));
    for (const a of rotAnchors) pushTransWord(a);
    const rotHsk = shuffleArrPrng(hskSupplements, prng);
    for (const h of rotHsk) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(h);
    }
    for (const a of activeWords) {
      if (transWordPicks.length >= 4) break;
      pushTransWord(a);
    }
  }
  while (transWordPicks.length < 4) {
    transWordPicks.push(activeWords[transWordPicks.length % activeWords.length]);
  }

  const frameStart = (resolvedSeed * 4) % VI_TO_ZH_FRAMES.length;
  const viToZhTasks = transWordPicks.slice(0, 4).map((wObj, idx) => {
    const frameIdx = (frameStart + idx) % VI_TO_ZH_FRAMES.length;
    const m = shortViHw(wObj.meaning_vi || wObj.hanzi, 36);
    const py = wObj.pinyin || wObj.hanzi;
    const built = VI_TO_ZH_FRAMES[frameIdx](wObj, m, py);
    return {
      id: `tr_${resolvedSeed}_${idx + 1}`,
      vietnamese_prompt: built.vietnamese_prompt,
      required_words: [wObj.hanzi],
      hint_pinyin: built.hint_pinyin,
      reference_cn: built.reference_cn,
      reference_pinyin: built.reference_pinyin,
      grammar_note_vi: built.grammar_note_vi,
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

  const userHitsInPassage = activeWords
    .map((w) => w.hanzi)
    .filter((h) => baseReading.passage_cn.includes(h));
  const highlightedWords = Array.from(new Set([...userHitsInPassage, ...(baseReading.highlighted_words || [])]));

  const culturalReading = {
    ...baseReading,
    highlighted_words: highlightedWords,
    mc_questions: rotatedReadingMcs,
  };

  // 4. Ready-to-play Sentence Ordering Puzzles (rotating across 8 disjoint frames!)
  const wopStart = (resolvedSeed * 4) % WORD_ORDER_FRAMES.length;
  const wopWords = resolvedSeed === 0
    ? transWordPicks.slice(0, 4)
    : [...shuffleArrPrng(hskSupplements, prng).slice(0, 3), ...anchorWords.slice(0, 1)];
  while (wopWords.length < 4) {
    wopWords.push(activeWords[wopWords.length % activeWords.length]);
  }

  const wordOrderPuzzles = wopWords.slice(0, 4).map((wObj, idx) => {
    const tplFn = WORD_ORDER_FRAMES[(wopStart + idx) % WORD_ORDER_FRAMES.length];
    const m = shortViHw(wObj.meaning_vi || wObj.hanzi, 36);
    const py = wObj.pinyin || wObj.hanzi;
    const tpl = tplFn(wObj, m, py);
    const tokensAnswer = tpl.tokens.slice();
    return {
      id: `hw_wop_${resolvedSeed}_${idx + 1}`,
      target_hanzi: wObj.hanzi,
      target_cn: tpl.target_cn,
      target_py: tpl.target_py,
      meaning_vi: tpl.meaning_vi,
      tokens_answer: tokensAnswer,
      tokens_shuffled: shuffleWordOrderTokens(
        tokensAnswer,
        `hw_wop:${topicObj.id}:${resolvedSeed}:${idx}:${wObj.hanzi}`,
      ),
    };
  });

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
    created_at: new Date().toISOString(),
    target_words: activeWords.slice(0, 12).map((w) => ({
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
