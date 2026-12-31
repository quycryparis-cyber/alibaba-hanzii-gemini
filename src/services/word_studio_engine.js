/**
 * Tier 1 — Universal Pre-Built Word Study Studio Engine (0ms, 0 external deps)
 * Pure ES Module compatible with Browser & Node 20+.
 *
 * Guarantees that EVERY SINGLE ONE of the 72,000+ dictionary words (curated,
 * sharded, notebook, or synthetic) immediately opens with complete A-Z study
 * material:
 *   - >= 3 bilingual examples with full Pinyin (auto-synthesized if shard py is empty)
 *   - 4 tailored Multiple-Choice Quizzes (meaning, pinyin tone, fill-blank, MW/Hán Việt/compound)
 *   - 2 interactive Sentence Ordering puzzles (keeping target word intact) + grader
 *   - 2 Vietnamese -> Chinese translation drills with grammar hints
 *   - Structured Grammar Blueprint (POS patterns, polyphone, radical mnemonic, collocations)
 *   - Hanzii-style Visual Card (semantic SVG illustration + radical decomposition diagram)
 */

import {
  getDictionarySamplePool,
  getIndexEntrySync,
  getSingleCharPinyin,
  getSingleCharsByFreqBands,
  getWordRank,
  hasDictWord,
  toSimplified,
  toTraditional,
} from './dict_engine.js';
import { cleanDictGlossNatural } from '../core/van_phong_tu_nhien.js';
import {
  ensureTenExamplesPerSense,
  getAllSenseExamplesFlat,
} from './sense_example_engine.js';
import { buildRealisticGrammarGuide } from './grammar_realism_engine.js';
import {
  buildWordPracticePackV3 as _baseBuildWordPracticePackV3,
} from './procedural_exercise_engine.js';

const SVG_FONT_FAMILY = "Arial, 'Noto Sans SC', 'Microsoft YaHei', sans-serif";
const STUDIO_RADICAL_SEMANTICS = Object.freeze({
  '鱼': 'thủy sản, loài cá', '鸟': 'loài chim, gia cầm', '虫': 'côn trùng, sinh vật nhỏ',
  '木': 'cây cối, vật liệu gỗ', '水': 'nước, sông hồ, chất lỏng', '火': 'lửa, nhiệt độ, đun nấu',
  '土': 'đất đai, địa hình', '金': 'kim loại, khí cụ', '心': 'tâm lý, cảm xúc',
  '手': 'động tác tay, thao tác', '口': 'miệng, phát âm', '言': 'ngôn ngữ, lời nói',
  '足': 'bàn chân, vận động', '目': 'đôi mắt, quan sát', '月': 'mặt trăng, thời gian',
  '肉': 'cơ thể, bộ phận sinh học', '日': 'mặt trời, ngày giờ', '草': 'thực vật, cỏ cây',
  '竹': 'tre nứa, văn cụ', '丝': 'sợi tơ, dệt may', '衣': 'trang phục, vải vóc',
  '食': 'ẩm thực, ăn uống', '车': 'xe cộ, phương tiện', '马': 'loài ngựa, di chuyển',
  '门': 'cửa nẻo, lối vào', '雨': 'thời tiết, mưa sương', '石': 'đá tảng, khoáng vật',
  '山': 'núi non, địa hình cao', '女': 'phụ nữ, gia tộc', '人': 'con người, hành vi',
  '广': 'mái che, công trình', '病': 'bệnh lý, y tế', '玉': 'ngọc quý, châu báu',
  '贝': 'tiền bạc, giao dịch', '页': 'phần đầu, trang giấy', '走': 'bước đi, di chuyển',
  '辶': 'hành trình, đường đi', '禾': 'lúa má, ngũ cốc', '米': 'hạt gạo, lương thực',
  '犬': 'loài thú, động vật', '牛': 'gia súc lớn, trâu bò', '羊': 'dê cừu, điềm lành',
  '舟': 'thuyền bè, đường thủy', '刀': 'dao kéo, cắt gọt', '力': 'sức mạnh, nỗ lực',
  '示': 'lễ nghi, tín ngưỡng', '皿': 'chén bát, đồ đựng', '羽': 'lông cánh, bay lượn',
  '革': 'da thuộc, đổi mới', '鬼': 'thần bí, linh hồn', '骨': 'xương cốt, thể chất',
  '角': 'sừng thú, góc cạnh',
});
const STUDIO_RADICAL_ALIAS = Object.freeze({
  '魚': '鱼', '鳥': '鸟', '氵': '水', '灬': '火', '钅': '金', '忄': '心', '扌': '手',
  '讠': '言', '艹': '草', '艸': '草', '糸': '丝', '纟': '丝', '衤': '衣', '饣': '食',
  '車': '车', '馬': '马', '門': '门', '亻': '人', '疒': '病', '王': '玉', '貝': '贝',
  '頁': '页', '辵': '辶', '犭': '犬', '刂': '刀', '礻': '示', '⺼': '肉',
});
const STUDIO_FALLBACK_CHARS = Object.freeze(
  Array.from('山水木火土金日月星风云雨石田禾米竹草花茶书车马门船桥灯雪衣食手口目心足耳'),
);
const STUDIO_POS_ROLE_MAP = Object.freeze({
  noun: 'Làm chủ ngữ hoặc tân ngữ chỉ sự vật, khái niệm trong câu',
  verb: 'Làm vị ngữ chỉ hành động hoặc quá trình, có thể mang tân ngữ',
  adj: 'Làm vị ngữ hoặc định ngữ miêu tả tính chất, trạng thái',
  adv: 'Đứng trước động từ hoặc tính từ để bổ sung mức độ, sắc thái',
  mw: 'Đứng giữa số từ hoặc đại từ chỉ thị và danh từ để đếm đơn vị',
  idiom: 'Cụm cố định bốn chữ đóng vai trò một khối ngữ nghĩa trọn vẹn',
  general: 'Từ vựng tiếng Trung thông dụng dùng linh hoạt theo ngữ cảnh câu',
});

function wrapPyToken(py, withParens = false) {
  const s = String(py || '').trim();
  if (!s) return '';
  return withParens ? `{{py:(${s})}}` : `{{py:${s}}}`;
}

const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const PUNCT_STRIP_RE = /[，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,\.!?;:'"\s]/g;
const CLAUSE_SPLIT_RE = /[，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,\.!?;:'"]+/;
const RAW_META_GLOSS_RE = /biến thể|cách viết|viết tắt|xem |chữ cũ|họ \(|dị thể|\[.*\]/i;
const PLACEHOLDER_VI_RE = /^(?:từ\s+vựng\s+tiếng\s+trung|từ\s+tiếng\s+trung|từ\s+vựng|từ\s+mới)$/i;
const STUDIO_PERSON_VI_RE = /(?<!\p{L})(?:sinh viên|học sinh|giáo viên|thầy|cô giáo|bác sĩ|y tá|nhân viên|quản lý|giám đốc|nhà cung cấp|khách hàng|bạn bè|người bạn|đồng nghiệp|kỹ sư|tài xế|du khách|thợ|người trẻ|đối tác|lãnh đạo|chuyên gia|cư dân|trẻ em|bố|mẹ|anh|chị)(?!\p{L})/iu;
const STUDIO_PLACE_VI_RE = /(?<!\p{L})(?:thư viện|bệnh viện|trường học|đại học|công ty|nhà máy|cửa hàng|nhà hàng|quán ăn|quán trà|quán cà phê|sân bay|khách sạn|căn phòng|văn phòng|ngân hàng|siêu thị|công viên|thành phố|cổ trấn|lớp học|nhà ga|chợ|tòa nhà|chung cư)(?!\p{L})/iu;
const STUDIO_FOOD_VI_RE = /(?<!\p{L})(?:quả táo|trái cây|hoa quả|cơm|phở|bún|mì|bánh|cà phê|sữa|trà sữa|nước trà|trà|lẩu|món ăn|ẩm thực|điểm tâm|dimsum|dầu mè|hoa tiêu|bia|rượu|thịt|cá|tôm|trứng|rau)(?!\p{L})/iu;
const STUDIO_BODY_VI_RE = /(?<!\p{L})(?:bụng|dạ dày|đôi mắt|con mắt|cơ thể|sức khỏe|bàn tay|bàn chân|cái đầu|trái tim|làn da|hàm răng|đôi tai|cổ họng)(?!\p{L})/iu;
const STUDIO_GOODS_VI_RE = /(?<!\p{L})(?:hàng mẫu|sản phẩm|lô hàng|kiện hàng|máy tính|điện thoại|quần áo|áo khoác|giày|mũ|túi xách|đồng hồ|tờ báo|quyển sách|từ điển|sổ tay|vali|hành lý|hộ chiếu|bản đồ|hóa đơn|báo giá|hợp đồng|đơn hàng|danh thiếp|quà tặng|đèn lồng|bao bì|hồ sơ|tài liệu|chiếc bàn|cái ghế|xe|cây bút|tờ giấy|cái cốc|thiết bị)(?!\p{L})/iu;

// Tone mark lookup tables for deterministic, realistic Pinyin tone distractors
const TONE_GROUPS = [
  ['ā', 'á', 'ǎ', 'à'],
  ['ē', 'é', 'ě', 'è'],
  ['ī', 'í', 'ǐ', 'ì'],
  ['ō', 'ó', 'ǒ', 'ò'],
  ['ū', 'ú', 'ǔ', 'ù'],
  ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
  ['Ā', 'Á', 'Ǎ', 'À'],
  ['Ē', 'É', 'Ě', 'È'],
  ['Ī', 'Í', 'Ǐ', 'Ì'],
  ['Ō', 'Ó', 'Ǒ', 'Ò'],
  ['Ū', 'Ú', 'Ǔ', 'Ù'],
  ['Ǖ', 'Ǘ', 'Ǚ', 'Ǜ'],
];

const CHAR_TO_TONE_INFO = new Map();
for (const group of TONE_GROUPS) {
  for (let toneIdx = 0; toneIdx < group.length; toneIdx += 1) {
    CHAR_TO_TONE_INFO.set(group[toneIdx], { group, toneIdx });
  }
}

const PLAIN_VOWEL_TO_TONES = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
  A: ['Ā', 'Á', 'Ǎ', 'À'],
  E: ['Ē', 'É', 'Ě', 'È'],
  I: ['Ī', 'Í', 'Ǐ', 'Ì'],
  O: ['Ō', 'Ó', 'Ǒ', 'Ò'],
  U: ['Ū', 'Ú', 'Ǔ', 'Ù'],
};

// Grammatical particles that should default to their neutral sentence reading
// instead of rare dictionary headword readings (e.g., 了 -> le rather than liǎo).
const SENTENCE_PARTICLE_PINYIN = {
  '的': 'de', '了': 'le', '着': 'zhe', '吗': 'ma', '呢': 'ne',
  '吧': 'ba', '们': 'men', '啊': 'a', '呀': 'ya', '过': 'guò',
  '和': 'hé', '还': 'hái', '都': 'dōu',
};

// High-frequency single-character Pinyin fallback map so shard examples without `py`
// always render readable Pinyin even before the full 72k search index is hydrated.
const COMMON_CHAR_PINYIN = {
  '我': 'wǒ', '你': 'nǐ', '您': 'nín', '他': 'tā', '她': 'tā', '它': 'tā', '们': 'men',
  '的': 'de', '地': 'de', '得': 'de', '了': 'le', '着': 'zhe', '过': 'guò', '吗': 'ma',
  '呢': 'ne', '吧': 'ba', '啊': 'a', '呀': 'ya', '在': 'zài', '是': 'shì', '有': 'yǒu',
  '没': 'méi', '不': 'bù', '很': 'hěn', '太': 'tài', '最': 'zuì', '更': 'gèng', '真': 'zhēn',
  '也': 'yě', '都': 'dōu', '就': 'jiù', '才': 'cái', '还': 'hái', '再': 'zài', '又': 'yòu',
  '这': 'zhè', '那': 'nà', '哪': 'nǎ', '谁': 'shéi', '什': 'shén', '么': 'me', '怎': 'zěn',
  '一': 'yī', '二': 'èr', '两': 'liǎng', '三': 'sān', '四': 'sì', '五': 'wǔ', '六': 'liù',
  '七': 'qī', '八': 'bā', '九': 'jiǔ', '十': 'shí', '百': 'bǎi', '千': 'qiān', '万': 'wàn',
  '个': 'gè', '位': 'wèi', '只': 'zhī', '条': 'tiáo', '张': 'zhāng', '件': 'jiàn', '本': 'běn',
  '份': 'fèn', '批': 'pī', '家': 'jiā', '种': 'zhǒng', '次': 'cì', '道': 'dào', '把': 'bǎ',
  '被': 'bèi', '给': 'gěi', '和': 'hé', '跟': 'gēn', '对': 'duì', '向': 'xiàng', '从': 'cóng',
  '到': 'dào', '为': 'wèi', '让': 'ràng', '比': 'bǐ', '用': 'yòng', '以': 'yǐ', '因': 'yīn',
  '所': 'suǒ', '但': 'dàn', '而': 'ér', '且': 'qiě', '如': 'rú', '果': 'guǒ', '虽': 'suī',
  '然': 'rán', '请': 'qǐng', '问': 'wèn', '说': 'shuō', '话': 'huà', '看': 'kàn', '见': 'jiàn',
  '听': 'tīng', '写': 'xiě', '读': 'dú', '学': 'xué', '习': 'xí', '工': 'gōng', '作': 'zuò',
  '做': 'zuò', '去': 'qù', '来': 'lái', '回': 'huí', '出': 'chū', '进': 'jìn', '上': 'shàng',
  '下': 'xià', '前': 'qián', '后': 'hòu', '里': 'lǐ', '外': 'wài', '中': 'zhōng', '间': 'jiān',
  '大': 'dà', '小': 'xiǎo', '多': 'duō', '少': 'shǎo', '好': 'hǎo', '坏': 'huài', '新': 'xīn',
  '老': 'lǎo', '高': 'gāo', '低': 'dī', '长': 'cháng', '短': 'duǎn', '快': 'kuài', '慢': 'màn',
  '早': 'zǎo', '晚': 'wǎn', '今': 'jīn', '明': 'míng', '昨': 'zuó', '天': 'tiān', '年': 'nián',
  '月': 'yuè', '日': 'rì', '时': 'shí', '分': 'fēn', '点': 'diǎn', '人': 'rén', '心': 'xīn',
  '手': 'shǒu', '口': 'kǒu', '目': 'mù', '水': 'shuǐ', '火': 'huǒ', '山': 'shān', '木': 'mù',
  '车': 'chē', '书': 'shū', '电': 'diàn', '脑': 'nǎo', '机': 'jī', '钱': 'qián', '货': 'huò',
  '物': 'wù', '品': 'pǐn', '事': 'shì', '情': 'qíng', '意': 'yì', '思': 'sī', '想': 'xiǎng',
  '要': 'yào', '会': 'huì', '能': 'néng', '可': 'kě', '应': 'yīng', '该': 'gāi', '须': 'xū',
  '必': 'bì', '需': 'xū', '希': 'xī', '望': 'wàng', '觉': 'jué', '知': 'zhī', '懂': 'dǒng',
  '记': 'jì', '住': 'zhù', '找': 'zhǎo', '买': 'mǎi', '卖': 'mài', '吃': 'chī', '喝': 'hē',
  '茶': 'chá', '饭': 'fàn', '菜': 'cài', '衣': 'yī', '服': 'fú', '房': 'fáng', '门': 'mén',
  '路': 'lù', '走': 'zǒu', '跑': 'pǎo', '开': 'kāi', '关': 'guān', '发': 'fā', '送': 'sòng',
  '收': 'shōu', '帮': 'bāng', '助': 'zhù', '谢': 'xiè', '爱': 'ài', '喜': 'xǐ', '欢': 'huān',
  '朋': 'péng', '友': 'yǒu', '师': 'shī', '生': 'shēng', '活': 'huó', '国': 'guó', '文': 'wén',
  '化': 'huà', '汉': 'hàn', '语': 'yǔ', '字': 'zì', '词': 'cí', '句': 'jù', '题': 'tí',
  '重': 'zhòng', '常': 'cháng', '经': 'jīng', '非': 'fēi', '特': 'tè', '别': 'bié', '先': 'xiān',
  '正': 'zhèng', '已': 'yǐ', '每': 'měi', '全': 'quán', '部': 'bù', '完': 'wán', '成': 'chéng',
  '顺': 'shùn', '利': 'lì', '方': 'fāng', '便': 'biàn', '容': 'róng', '易': 'yì', '难': 'nán',
  '客': 'kè', '户': 'hù', '公': 'gōng', '司': 'sī', '商': 'shāng', '价': 'jià', '质': 'zhì',
  '量': 'liàng', '保': 'bǎo', '证': 'zhèng', '确': 'què', '认': 'rèn', '检': 'jiǎn', '查': 'chá',
  '终': 'zhōng', '于': 'yú', '始': 'shǐ', '直': 'zhí', '接': 'jiē', '定': 'dìng', '决': 'jué',
};

// Built-in rich distractor pool covering 1-char, 2-char, 3-char, 4-char HSK & commerce words
const BUILTIN_DISTRACTOR_POOL = [
  { w: '看', py: 'kàn', hv: 'KHÁN', vi: 'nhìn, xem', hsk: 'HSK 1' },
  { w: '走', py: 'zǒu', hv: 'TẨU', vi: 'đi bộ, rời đi', hsk: 'HSK 1' },
  { w: '买', py: 'mǎi', hv: 'MÃI', vi: 'mua sắm', hsk: 'HSK 1' },
  { w: '写', py: 'xiě', hv: 'TẢ', vi: 'viết lách', hsk: 'HSK 1' },
  { w: '水', py: 'shuǐ', hv: 'THỦY', vi: 'nước sạch', hsk: 'HSK 1' },
  { w: '山', py: 'shān', hv: 'SƠN', vi: 'ngọn núi', hsk: 'HSK 1' },
  { w: '门', py: 'mén', hv: 'MÔN', vi: 'cánh cửa', hsk: 'HSK 2' },
  { w: '桥', py: 'qiáo', hv: 'KIỀU', vi: 'cây cầu', hsk: 'HSK 3' },
  { w: '茶', py: 'chá', hv: 'TRÀ', vi: 'lá trà, nước trà', hsk: 'HSK 1' },
  { w: '包', py: 'bāo', hv: 'BAO', vi: 'túi xách, gói bọc', hsk: 'HSK 1' },
  { w: '时间', py: 'shíjiān', hv: 'THỜI GIAN', vi: 'thời gian, thì giờ', hsk: 'HSK 2' },
  { w: '朋友', py: 'péngyou', hv: 'BẰNG HỮU', vi: 'bạn bè, người bạn', hsk: 'HSK 1' },
  { w: '学习', py: 'xuéxí', hv: 'HỌC TẬP', vi: 'học tập, nghiên cứu', hsk: 'HSK 1' },
  { w: '文化', py: 'wénhuà', hv: 'VĂN HÓA', vi: 'văn hóa, văn minh', hsk: 'HSK 3' },
  { w: '工作', py: 'gōngzuò', hv: 'CÔNG TÁC', vi: 'công việc, làm việc', hsk: 'HSK 1' },
  { w: '方便', py: 'fāngbiàn', hv: 'PHƯƠNG TIỆN', vi: 'thuận tiện, tiện lợi', hsk: 'HSK 3' },
  { w: '喜欢', py: 'xǐhuan', hv: 'HỈ HOAN', vi: 'yêu thích, có cảm tình', hsk: 'HSK 1' },
  { w: '习惯', py: 'xíguàn', hv: 'TẬP QUÁN', vi: 'thói quen, quen với', hsk: 'HSK 3' },
  { w: '采购', py: 'cǎigòu', hv: 'THÁI CẤU', vi: 'thu mua hàng sỉ', hsk: 'HSK 5' },
  { w: '报价', py: 'bàojià', hv: 'BÁO GIÁ', vi: 'báo giá, mức giá chào', hsk: 'HSK 6' },
  { w: '样品', py: 'yàngpǐn', hv: 'DẠNG PHẨM', vi: 'hàng mẫu kiểm tra', hsk: 'HSK 6' },
  { w: '发货', py: 'fāhuò', hv: 'PHÁT HÓA', vi: 'xuất kho giao hàng', hsk: 'HSK 5' },
  { w: '物流', py: 'wùliú', hv: 'VẬT LƯU', vi: 'vận chuyển, kho vận', hsk: 'HSK 5' },
  { w: '清关', py: 'qīngguān', hv: 'THANH QUAN', vi: 'thủ tục thông quan', hsk: 'HSK 7-9' },
  { w: '环境', py: 'huánjìng', hv: 'HOÀN CẢNH', vi: 'môi trường, không gian', hsk: 'HSK 3' },
  { w: '经验', py: 'jīngyàn', hv: 'KINH NGHIỆM', vi: 'kinh nghiệm thực tế', hsk: 'HSK 4' },
  { w: '影响', py: 'yǐngxiǎng', hv: 'ẢNH HƯỞNG', vi: 'ảnh hưởng, tác động', hsk: 'HSK 3' },
  { w: '解决', py: 'jiějué', hv: 'GIẢI QUYẾT', vi: 'giải quyết vấn đề', hsk: 'HSK 3' },
  { w: '供应商', py: 'gōngyìngshāng', hv: 'CUNG ỨNG THƯƠNG', vi: 'nhà cung cấp hàng hóa', hsk: 'HSK 6' },
  { w: '报价单', py: 'bàojiàdān', hv: 'BÁO GIÁ ĐƠN', vi: 'bảng báo giá chi tiết', hsk: 'HSK 6' },
  { w: '朋友圈', py: 'péngyouquān', hv: 'BẰNG HỮU KHUYÊN', vi: 'vòng bạn bè mạng xã hội', hsk: 'HSK 4' },
  { w: '图书馆', py: 'túshūguǎn', hv: 'ĐỒ THƯ QUÁN', vi: 'thư viện đọc sách', hsk: 'HSK 3' },
  { w: '咖啡馆', py: 'kāfēiguǎn', hv: 'CA PHÊ QUÁN', vi: 'quán cà phê', hsk: 'HSK 3' },
  { w: '大学生', py: 'dàxuéshēng', hv: 'ĐẠI HỌC SINH', vi: 'sinh viên đại học', hsk: 'HSK 2' },
  { w: '阿里巴巴', py: 'Ālǐbābā', hv: 'A LÝ BA BA', vi: 'sàn thương mại điện tử Alibaba', hsk: 'Thương mại' },
  { w: '电子商务', py: 'diànzǐ shāngwù', hv: 'ĐIỆN TỬ THƯƠNG VỤ', vi: 'thương mại điện tử', hsk: 'HSK 5' },
  { w: '传统文化', py: 'chuántǒng wénhuà', hv: 'TRUYỀN THỐNG VĂN HÓA', vi: 'văn hóa truyền thống', hsk: 'HSK 4' },
  { w: '日常生活', py: 'rìcháng shēnghuó', hv: 'NHẬT THƯỜNG SINH HOẠT', vi: 'cuộc sống hằng ngày', hsk: 'HSK 4' },
  { w: '身体健康', py: 'shēntǐ jiànkāng', hv: 'THÂN THỂ KIỆN KHANG', vi: 'sức khỏe dồi dào', hsk: 'HSK 3' },
  { w: '经济实惠', py: 'jīngjì shíhuì', hv: 'KINH TẾ THỰC HUỆ', vi: 'ngon bổ rẻ, hợp túi tiền', hsk: 'HSK 5' },
];

const COMMON_MEASURE_WORDS = [
  { w: '个', py: 'gè', note: 'dùng phổ biến cho người, vật nói chung' },
  { w: '位', py: 'wèi', note: 'dùng lịch sự cho người' },
  { w: '条', py: 'tiáo', note: 'dùng cho vật dài, đường, khe, tin tức' },
  { w: '张', py: 'zhāng', note: 'dùng cho mặt phẳng, giấy, bàn, vé' },
  { w: '件', py: 'jiàn', note: 'dùng cho quần áo, sự việc, kiện hàng' },
  { w: '份', py: 'fèn', note: 'dùng cho hồ sơ, báo giá, công việc, phần ăn' },
  { w: '批', py: 'pī', note: 'dùng cho lô hàng, đợt mẫu, nhóm người' },
  { w: '家', py: 'jiā', note: 'dùng cho công ty, cửa hàng, nhà cung cấp' },
  { w: '种', py: 'zhǒng', note: 'dùng cho chủng loại, phương pháp, thói quen' },
  { w: '本', py: 'běn', note: 'dùng cho sách vở, sổ tay' },
  { w: '座', py: 'zuò', note: 'dùng cho núi, cầu, tòa nhà lớn' },
  { w: '道', py: 'dào', note: 'dùng cho vết nứt, khe hở, món ăn, câu hỏi' },
  { w: '段', py: 'duàn', note: 'dùng cho khoảng thời gian, đoạn đường' },
  { w: '只', py: 'zhī', note: 'dùng cho động vật nhỏ, một chiếc trong đôi' },
  { w: '次', py: 'cì', note: 'dùng cho số lần thực hiện hành động' },
  { w: '杯', py: 'bēi', note: 'dùng cho ly trà, cốc nước' },
];

// Common 2-3 char Chinese units for natural sentence chunking in word-order puzzles
const COMMON_CHINESE_UNITS = [
  '越来越', '没办法', '没关系', '为什么', '怎么样', '不知道', '差不多', '一次性',
  '我们', '你们', '他们', '她们', '大家', '自己', '这个', '那个', '这些', '那些',
  '什么', '怎么', '今天', '明天', '昨天', '现在', '最近', '每天', '以后', '以前',
  '之前', '之后', '时候', '时间', '已经', '正在', '经常', '常常', '非常', '特别',
  '有点', '一点', '一起', '一直', '一定', '可以', '能够', '应该', '必须', '需要',
  '希望', '觉得', '知道', '认为', '喜欢', '帮助', '准备', '开始', '完成', '继续',
  '因为', '所以', '虽然', '但是', '如果', '只要', '不仅', '而且', '或者', '还有',
  '很多', '许多', '容易', '重要', '方便', '问题', '工作', '生活', '学习', '朋友',
  '老师', '医生', '公司', '中国', '汉语', '中文', '日常', '交流', '质量', '产品',
  '价格', '客户', '手机', '电脑', '衣服', '地方', '方面', '一下', '东西', '起来',
  '出来', '进去', '过来', '过去', '关于', '通过', '按照', '为了', '认真', '仔细',
  '顺利', '计划', '安排', '确认', '检查', '决定', '发现', '了解', '记住', '使用',
  '提到', '形容', '运用', '适合', '擅长', '佩服', '同意', '放心', '好看', '实用',
  '坚持', '影响', '发展', '保护', '养成', '保持', '对比', '选择', '减少', '增加',
  '她的', '他的', '我的', '你的', '这里', '那里', '桌上', '墙上', '身上', '心里',
  '上午', '下午', '晚上', '周末', '刚才', '马上', '终于', '忽然', '突然', '慢慢',
];
const COMMON_UNIT_SET = new Set(COMMON_CHINESE_UNITS);

const IDS_MEANING_VI = {
  '⿰': 'Trái–Phải',
  '⿱': 'Trên–Dưới',
  '⿲': 'Trái–Giữa–Phải',
  '⿳': 'Trên–Giữa–Dưới',
  '⿴': 'Bao quanh kín',
  '⿵': 'Bao trên–trái–phải',
  '⿶': 'Bao dưới–trái–phải',
  '⿷': 'Bao trái–trên–dưới',
  '⿸': 'Bao góc trên–trái',
  '⿹': 'Bao góc trên–phải',
  '⿺': 'Bao góc dưới–trái',
  '⿻': 'Lồng ghép',
};

const RADICAL_FALLBACK_GLOSS = {
  '肉': { hv: 'NHỤC', vi: 'thịt, cơ thể' },
  '月': { hv: 'NGUYỆT', vi: 'trăng / bộ nhục (cơ thể)' },
  '糸': { hv: 'MỊCH', vi: 'sợi tơ, dệt may' },
  '衣': { hv: 'Y', vi: 'áo quần, trang phục' },
  '人': { hv: 'NHÂN', vi: 'con người' },
  '口': { hv: 'KHẨU', vi: 'miệng, lời nói' },
  '心': { hv: 'TÂM', vi: 'trái tim, cảm xúc' },
  '手': { hv: 'THỦ', vi: 'bàn tay, hành động' },
  '日': { hv: 'NHẬT', vi: 'mặt trời, thời gian' },
  '木': { hv: 'MỘC', vi: 'cây cối, đồ gỗ' },
  '水': { hv: 'THỦY', vi: 'nước, dòng chảy' },
  '火': { hv: 'HỎA', vi: 'lửa, nhiệt, nấu nướng' },
  '土': { hv: 'THỔ', vi: 'đất đai, địa lý' },
  '言': { hv: 'NGÔN', vi: 'ngôn ngữ, lời nói' },
  '贝': { hv: 'BỐI', vi: 'tiền bạc, thương mại' },
  '金': { hv: 'KIM', vi: 'kim loại, tài chính' },
  '子': { hv: 'TỬ', vi: 'trẻ nhỏ, học hỏi' },
  '文': { hv: 'VĂN', vi: 'văn chương, văn hóa' },
  '辶': { hv: 'SƯỚC', vi: 'bước đi, di chuyển' },
  '山': { hv: 'SƠN', vi: 'núi non, phong cảnh' },
  '食': { hv: 'THỰC', vi: 'ẩm thực, đồ ăn' },
  '目': { hv: 'MỤC', vi: 'đôi mắt, quan sát' },
  '疒': { hv: 'NẠCH', vi: 'bệnh tật, y tế' },
  '工': { hv: 'CÔNG', vi: 'công việc, kỹ nghệ' },
  '方': { hv: 'PHƯƠNG', vi: 'phương hướng, cách thức' },
  '阜': { hv: 'PHỤ', vi: 'gò đất, địa danh' },
  '牛': { hv: 'NGƯU', vi: 'trâu bò, vật chất' },
  '玉': { hv: 'NGỌC', vi: 'ngọc quý, hoàn mỹ' },
  '羽': { hv: 'VŨ', vi: 'lông vũ, luyện tập' },
  '雨': { hv: 'VŨ', vi: 'mưa gió, thời tiết' },
  '癶': { hv: 'BÁT', vi: 'bước chân mở rộng' },
};

function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function deterministicShuffle(arr, seedStr) {
  const copy = arr.slice();
  let seed = hashString(seedStr) || 1337;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(str, maxLen = 46) {
  const clean = String(str || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
}

function cleanMeaningVi(rawVi) {
  const pre = String(rawVi || '')
    .replace(/^[:：\-\s]+/, '')
    .replace(/\b(?:LT|CL)\s*:[^;]*/gi, '')
    .replace(/\[[^\]]+\]/g, '')
    .trim();
  if (!pre || PLACEHOLDER_VI_RE.test(pre)) return '';
  const naturalized = cleanDictGlossNatural(pre) || pre;
  const parts = naturalized
    .split(/[;；]/)
    .map((p) => p.trim())
    .filter((p) => p && !PLACEHOLDER_VI_RE.test(p));
  const deduped = [];
  const seen = new Set();
  for (const p of parts) {
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(p);
  }
  const out = deduped.join('; ').trim();
  return out && !PLACEHOLDER_VI_RE.test(out) ? out : '';
}

function extractPosDefsViStudio(posDefs) {
  if (!Array.isArray(posDefs)) return '';
  for (const group of posDefs) {
    for (const item of group?.items || []) {
      const cleaned = cleanMeaningVi(item?.vi || '');
      if (cleaned) return cleaned;
    }
  }
  return '';
}

function synthesizeStudioFallbackVi(w, hv) {
  const chars = Array.from(String(w || '')).filter((c) => HANZI_CHAR_RE.test(c));
  if (chars.length >= 1 && chars.length <= 4) {
    const parts = [];
    for (const ch of chars) {
      const ce = getIndexEntrySync(ch);
      const cVi = shortMeaningVi(ce?.vi || '');
      if (cVi) parts.push(cVi);
    }
    if (parts.length > 0) return truncateText(Array.from(new Set(parts)).join(', '), 38);
  }
  if (hv) return `nghĩa gốc Hán Việt: ${hv.toLowerCase()}`;
  return 'khái niệm cần ghi nhớ';
}

function stripUnbalancedParens(str) {
  let out = String(str || '').trim();
  const openIdx = out.lastIndexOf('(');
  if (openIdx !== -1 && out.indexOf(')', openIdx) === -1) {
    out = out.slice(0, openIdx).replace(/[,;:\-–—\s]+$/, '').trim();
  }
  const openCnIdx = out.lastIndexOf('（');
  if (openCnIdx !== -1 && out.indexOf('）', openCnIdx) === -1) {
    out = out.slice(0, openCnIdx).replace(/[,;:\-–—\s]+$/, '').trim();
  }
  return out;
}

function shortMeaningVi(rawVi) {
  const cleaned = cleanMeaningVi(rawVi);
  const first = stripUnbalancedParens(cleaned.split(/[;；,]/)[0].trim());
  return stripUnbalancedParens(truncateText(first || cleaned, 44));
}

function cleanNaturalDistractorVi(rawVi) {
  const raw = String(rawVi || '').trim();
  if (!raw || RAW_META_GLOSS_RE.test(raw)) return '';
  const cleaned = cleanMeaningVi(raw);
  // Drop parenthetical glosses and multi-sense tails so every distractor is crisp & natural
  let first = cleaned.split(/[;；(（]/)[0].trim();
  if (first.includes(',')) {
    const parts = first.split(',').map((p) => p.trim()).filter(Boolean);
    first = parts.length >= 2 && (parts[0].length + parts[1].length + 2) <= 36
      ? `${parts[0]}, ${parts[1]}`
      : (parts[0] || first);
  }
  first = stripUnbalancedParens(first)
    .replace(/[()（）\[\]]/g, '')
    .replace(/[:：,\-–—\s]+$/, '')
    .trim();
  if (!first || first.length < 2) return '';
  return stripUnbalancedParens(truncateText(first, 40));
}

function normalizeWordInput(wordObj) {
  if (typeof wordObj === 'string') {
    const w = wordObj.trim();
    const idx = w ? getIndexEntrySync(toSimplified(w)) : null;
    const py = String(idx?.py || '').trim();
    const hv = String(idx?.hv || '').trim().toUpperCase();
    const vi = cleanMeaningVi(idx?.vi || '') || synthesizeStudioFallbackVi(w, hv);
    return {
      w,
      py,
      pys: py ? [py] : [],
      hv,
      vi,
      hsk: String(idx?.hsk || '').trim(),
      rad: String(idx?.rad || '').trim(),
      pos_defs: [],
      mw: [],
      syn: [],
      cmp: [],
      diff: [],
      char_breakdown: [],
    };
  }
  const src = wordObj && typeof wordObj === 'object' ? wordObj : {};
  const w = String(src.w || src.hanzi || src.hanzi_key || '').trim();
  const directVi = cleanMeaningVi(src.vi || src.meaning_vi || '');
  const posDefs = Array.isArray(src.pos_defs) ? src.pos_defs : [];
  const needsIdx = Boolean(w) && (!directVi || !src.py || !src.hv || !src.hsk);
  const idx = needsIdx ? getIndexEntrySync(toSimplified(w)) : null;
  const py = String(src.py || src.pinyin || (Array.isArray(src.pys) ? src.pys[0] : '') || idx?.py || '').trim();
  const pys = Array.isArray(src.pys) && src.pys.length > 0
    ? src.pys.map((p) => String(p || '').trim()).filter(Boolean)
    : (py ? [py] : []);
  const hv = String(src.hv || src.sino_vi || idx?.hv || '').trim().toUpperCase();
  const vi = directVi || extractPosDefsViStudio(posDefs) || cleanMeaningVi(idx?.vi || '') || synthesizeStudioFallbackVi(w, hv);
  return {
    ...src,
    w,
    py,
    pys,
    hv,
    vi,
    hsk: String(src.hsk || idx?.hsk || '').trim(),
    rad: String(src.rad || src.char_breakdown?.[0]?.rad || idx?.rad || '').trim(),
    pos_defs: posDefs,
    mw: Array.isArray(src.mw) ? src.mw : [],
    syn: Array.isArray(src.syn) ? src.syn : [],
    cmp: Array.isArray(src.cmp) ? src.cmp : [],
    diff: Array.isArray(src.diff) ? src.diff : [],
    char_breakdown: Array.isArray(src.char_breakdown) ? src.char_breakdown : [],
  };
}

function capitalizeFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Synthesizes readable Pinyin for a Chinese sentence when shard examples lack `py`.
 * Preserves target word & compound pinyin intact, uses `getSingleCharPinyin()` + common map,
 * and gracefully maps Chinese punctuation.
 */
function synthesizePinyinForSentence(cn, wordObj) {
  const text = String(cn || '').trim();
  if (!text) return '';

  const targetW = wordObj?.w || '';
  const targetPy = wordObj?.py || '';
  const cmpPairs = (Array.isArray(wordObj?.cmp) ? wordObj.cmp : [])
    .filter((c) => c && c.w && c.py && c.w.length >= 2)
    .sort((a, b) => b.w.length - a.w.length);

  const tokens = [];
  let i = 0;
  while (i < text.length) {
    // 1. Exact match on target word
    if (targetW && targetPy && text.startsWith(targetW, i)) {
      tokens.push({ type: 'word', text: targetPy });
      i += targetW.length;
      continue;
    }

    // 2. Match known compound from wordObj.cmp
    let matchedCmp = null;
    for (let k = 0; k < cmpPairs.length; k += 1) {
      if (text.startsWith(cmpPairs[k].w, i)) {
        matchedCmp = cmpPairs[k];
        break;
      }
    }
    if (matchedCmp) {
      tokens.push({ type: 'word', text: matchedCmp.py });
      i += matchedCmp.w.length;
      continue;
    }

    const ch = text[i];
    if (HANZI_CHAR_RE.test(ch)) {
      const looked = SENTENCE_PARTICLE_PINYIN[ch] || getSingleCharPinyin(ch) || COMMON_CHAR_PINYIN[ch] || ch;
      tokens.push({ type: 'word', text: looked });
      i += 1;
      continue;
    }

    // Map Chinese punctuation cleanly
    if (ch === '，' || ch === '、') tokens.push({ type: 'punct', text: ',' });
    else if (ch === '。') tokens.push({ type: 'punct', text: '.' });
    else if (ch === '？') tokens.push({ type: 'punct', text: '?' });
    else if (ch === '！') tokens.push({ type: 'punct', text: '!' });
    else if (ch === '；') tokens.push({ type: 'punct', text: ';' });
    else if (ch === '：') tokens.push({ type: 'punct', text: ':' });
    else if (ch === '“' || ch === '”' || ch === '「' || ch === '」') tokens.push({ type: 'quote', text: '"' });
    else if (ch === '《' || ch === '》') tokens.push({ type: 'quote', text: '"' });
    else if (!/\s/.test(ch)) tokens.push({ type: 'raw', text: ch });
    i += 1;
  }

  let out = '';
  for (let t = 0; t < tokens.length; t += 1) {
    const cur = tokens[t];
    if (cur.type === 'punct') {
      out += cur.text;
    } else if (cur.type === 'quote') {
      out += out.endsWith(' ') || !out ? cur.text : ` ${cur.text}`;
    } else {
      if (out && !out.endsWith(' ') && !out.endsWith('"')) out += ' ';
      out += cur.text;
    }
  }
  return capitalizeFirst(out.replace(/\s+/g, ' ').replace(/\s+([,.?!;:])/g, '$1').trim());
}

/**
 * Generates 3 deterministic, realistic tone-shifted Pinyin distractors
 * by shifting vowel tone marks (ā/á/ǎ/à) on the input Pinyin.
 */
export function generateToneDistractors(pinyin) {
  const base = String(pinyin || '').trim();
  const fallbacks = ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'];
  if (!base) return fallbacks.slice(0, 3);

  const chars = Array.from(base);
  const markedPositions = [];
  for (let i = 0; i < chars.length; i += 1) {
    const info = CHAR_TO_TONE_INFO.get(chars[i]);
    if (info) markedPositions.push({ idx: i, group: info.group, toneIdx: info.toneIdx });
  }

  const variants = [];
  const seen = new Set([base]);

  const tryAdd = (cand) => {
    const clean = String(cand || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    variants.push(clean);
  };

  if (markedPositions.length === 1) {
    const pos = markedPositions[0];
    for (let shift = 1; shift <= 3; shift += 1) {
      const next = chars.slice();
      next[pos.idx] = pos.group[(pos.toneIdx + shift) % 4];
      tryAdd(next.join(''));
    }
  } else if (markedPositions.length >= 2) {
    const p0 = markedPositions[0];
    const p1 = markedPositions[1];
    // Candidate 1: shift first syllable tone (+1)
    {
      const next = chars.slice();
      next[p0.idx] = p0.group[(p0.toneIdx + 1) % 4];
      tryAdd(next.join(''));
    }
    // Candidate 2: shift second syllable tone (+2)
    {
      const next = chars.slice();
      next[p1.idx] = p1.group[(p1.toneIdx + 2) % 4];
      tryAdd(next.join(''));
    }
    // Candidate 3: shift both syllables (+2, +1)
    {
      const next = chars.slice();
      next[p0.idx] = p0.group[(p0.toneIdx + 2) % 4];
      next[p1.idx] = p1.group[(p1.toneIdx + 1) % 4];
      tryAdd(next.join(''));
    }
    // Extra safety shifts if needed
    for (let s = 1; s <= 3 && variants.length < 3; s += 1) {
      const next = chars.slice();
      next[p0.idx] = p0.group[(p0.toneIdx + s) % 4];
      tryAdd(next.join(''));
    }
    for (let s = 1; s <= 3 && variants.length < 3; s += 1) {
      const next = chars.slice();
      next[p1.idx] = p1.group[(p1.toneIdx + s) % 4];
      tryAdd(next.join(''));
    }
  } else {
    // No tone marks (neutral tone or plain ASCII pinyin): apply standard Pinyin tone nucleus rule
    let targetIdx = -1;
    for (let i = 0; i < chars.length; i += 1) {
      const low = chars[i].toLowerCase();
      if (low === 'a' || low === 'e') {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx === -1) {
      for (let i = chars.length - 1; i >= 0; i -= 1) {
        if (PLAIN_VOWEL_TO_TONES[chars[i]]) {
          targetIdx = i;
          break;
        }
      }
    }
    if (targetIdx !== -1) {
      const group = PLAIN_VOWEL_TO_TONES[chars[targetIdx]];
      for (let t = 0; t < 4 && variants.length < 3; t += 1) {
        const next = chars.slice();
        next[targetIdx] = group[t];
        tryAdd(next.join(''));
      }
    }
  }

  for (let i = 0; i < fallbacks.length && variants.length < 3; i += 1) {
    tryAdd(fallbacks[i]);
  }

  return variants.slice(0, 3);
}

function detectPrimaryPos(wordObj) {
  const posList = (wordObj.pos_defs || [])
    .map((g) => String(g?.pos || '').trim())
    .filter(Boolean);

  const joined = posList.join(' | ').toLowerCase();
  if (joined.includes('thành ngữ') || (wordObj.w.length === 4 && !joined)) {
    return { key: 'idiom', label: posList[0] || 'Thành ngữ', posList: posList.length ? posList : ['Thành ngữ'] };
  }
  if (joined.includes('lượng từ')) {
    return { key: 'mw', label: posList[0] || 'Lượng từ', posList };
  }
  if (joined.includes('phó từ')) {
    return { key: 'adv', label: posList[0] || 'Phó từ', posList };
  }
  if (joined.includes('tính từ')) {
    return { key: 'adj', label: posList[0] || 'Tính từ', posList };
  }
  if (joined.includes('động từ')) {
    return { key: 'verb', label: posList[0] || 'Động từ', posList };
  }
  if (joined.includes('danh từ')) {
    return { key: 'noun', label: posList[0] || 'Danh từ', posList };
  }
  return {
    key: 'general',
    label: posList[0] || 'Từ vựng thông dụng',
    posList: posList.length ? posList : ['Từ vựng thông dụng'],
  };
}

function getFirstMeasureWord(wordObj) {
  if (!Array.isArray(wordObj.mw) || wordObj.mw.length === 0) return null;
  for (const m of wordObj.mw) {
    const ch = String(m?.w || m?.mw || '').trim();
    if (!ch) continue;
    return {
      w: ch,
      py: String(m?.py || getSingleCharPinyin(ch) || '').trim(),
      phrase_cn: String(m?.phrase_cn || `一${ch}${wordObj.w}`).trim(),
      phrase_py: String(m?.phrase_py || '').trim(),
      pattern: String(m?.pattern || 'số + lượng từ + danh từ').trim(),
    };
  }
  return null;
}

function buildExamplesForWord(wordObj, posInfo) {
  const w = wordObj.w;
  const py = wordObj.py || synthesizePinyinForSentence(w, wordObj) || w;
  const shortVi = shortMeaningVi(wordObj.vi);
  const firstMw = getFirstMeasureWord(wordObj);
  const firstCmp = (wordObj.cmp || []).find((c) => c && c.w && c.w !== w && c.w.includes(w)) || null;

  const collected = [];
  const seenCn = new Set();

  const pushEx = (cnRaw, pyRaw, viRaw, source) => {
    const cn = String(cnRaw || '').trim();
    if (!cn || seenCn.has(cn)) return;
    seenCn.add(cn);
    const cleanedVi = String(viRaw || '').replace(/^[:：\-\s]+/, '').trim();
    const finalPy = String(pyRaw || '').trim() || synthesizePinyinForSentence(cn, wordObj);
    collected.push({
      cn,
      py: finalPy,
      vi: cleanedVi || `Ví dụ minh họa cách dùng từ “${w}” (${shortVi}).`,
      source,
    });
  };

  // 1. Collect existing dictionary/curated examples
  for (const group of wordObj.pos_defs || []) {
    for (const item of group?.items || []) {
      for (const ex of item?.examples || []) {
        if (!ex?.cn) continue;
        pushEx(ex.cn, ex.py, ex.vi, ex.py ? 'curated' : 'dictionary');
      }
    }
  }
  if (Array.isArray(wordObj.examples)) {
    for (const ex of wordObj.examples) {
      if (!ex?.cn) continue;
      pushEx(ex.cn, ex.py, ex.vi, ex.source || 'dictionary');
    }
  }

  // 2. Synthesize natural, POS-tailored bilingual examples whenever < 3 or none contains `w` cleanly
  const templates = [];

  if (posInfo.key === 'noun') {
    const viCheck = `${wordObj.vi || ''} ${shortVi}`;
    if (STUDIO_PERSON_VI_RE.test(viCheck)) {
      templates.push(
        {
          cn: `这位${w}做事非常认真，大家都很信任他。`,
          py: `Zhè wèi ${py} zuòshì fēicháng rènzhēn, dàjiā dōu hěn xìnrèn tā.`,
          vi: `${capitalizeFirst(shortVi)} này làm việc rất nghiêm túc, ai cũng tin tưởng.`,
        },
        {
          cn: `昨天我在活动上认识了一位热情的${w}。`,
          py: `Zuótiān wǒ zài huódòng shàng rènshi le yí wèi rèqíng de ${py}.`,
          vi: `Hôm qua tôi quen một ${shortVi} rất nhiệt tình tại buổi giao lưu.`,
        },
        {
          cn: `和有经验的${w}多交流，能学到不少实用办法。`,
          py: `Hé yǒu jīngyàn de ${py} duō jiāoliú, néng xuédào bùshǎo shíyòng bànfǎ.`,
          vi: `Trao đổi nhiều với những ${shortVi} có kinh nghiệm sẽ học được khối cách làm hay.`,
        }
      );
    } else if (STUDIO_PLACE_VI_RE.test(viCheck)) {
      templates.push(
        {
          cn: `附近那个${w}环境很安静，交通也方便。`,
          py: `Fùjìn nàge ${py} huánjìng hěn ānjìng, jiāotōng yě fāngbiàn.`,
          vi: `${capitalizeFirst(shortVi)} gần đây không gian rất yên tĩnh, đi lại cũng tiện.`,
        },
        {
          cn: `周末我打算和朋友一起去${w}看看。`,
          py: `Zhōumò wǒ dǎsuàn hé péngyou yìqǐ qù ${py} kànkan.`,
          vi: `Cuối tuần tôi định cùng bạn ghé qua ${shortVi} xem thử.`,
        },
        {
          cn: `请问从这里走到那个${w}大概需要几分钟？`,
          py: `Qǐngwèn cóng zhèlǐ zǒudào nàge ${py} dàgài xūyào jǐ fēnzhōng?`,
          vi: `Cho hỏi đi bộ từ đây đến ${shortVi} kia mất khoảng mấy phút ạ?`,
        }
      );
    } else if (STUDIO_FOOD_VI_RE.test(viCheck)) {
      templates.push(
        {
          cn: `这家店的${w}味道很地道，朋友都很喜欢。`,
          py: `Zhè jiā diàn de ${py} wèidao hěn dìdào, péngyou dōu hěn xǐhuan.`,
          vi: `${capitalizeFirst(shortVi)} ở quán này chuẩn vị lắm, bạn bè ai cũng thích.`,
        },
        {
          cn: `昨天下午我顺路买了一些新鲜的${w}回家。`,
          py: `Zuótiān xiàwǔ wǒ shùnlù mǎi le yìxiē xīnxiān de ${py} huíjiā.`,
          vi: `Chiều qua tôi tiện đường mua ít ${shortVi} tươi mang về nhà.`,
        },
        {
          cn: `你平时喜欢${w}吗？`,
          py: `Nǐ píngshí xǐhuan ${py} ma?`,
          vi: `Bình thường bạn có thích ${shortVi} không?`,
        }
      );
    } else if (STUDIO_BODY_VI_RE.test(viCheck)) {
      templates.push(
        {
          cn: `平时工作再忙，也要好好照顾自己的${w}。`,
          py: `Píngshí gōngzuò zài máng, yě yào hǎohǎo zhàogù zìjǐ de ${py}.`,
          vi: `Công việc bận đến đâu cũng nhớ giữ gìn ${shortVi} cẩn thận.`,
        },
        {
          cn: `天气转凉了，出门记得保暖，别让${w}受凉。`,
          py: `Tiānqì zhuǎnliáng le, chūmén jìde bǎonuǎn, bié ràng ${py} shòuliáng.`,
          vi: `Trời trở lạnh rồi, ra ngoài nhớ giữ ấm đừng để lạnh ${shortVi}.`,
        },
        {
          cn: `医生提醒我们多注意休息，保护好${w}。`,
          py: `Yīshēng tíxǐng wǒmen duō zhùyì xiūxi, bǎohù hǎo ${py}.`,
          vi: `Bác sĩ dặn chúng tôi chú ý nghỉ ngơi để bảo vệ ${shortVi}.`,
        }
      );
    } else if (STUDIO_GOODS_VI_RE.test(viCheck)) {
      if (firstMw) {
        templates.push({
          cn: `请帮我准备一${firstMw.w}${w}，下午开会要用。`,
          py: `Qǐng bāng wǒ zhǔnbèi yī ${firstMw.py || firstMw.w} ${py}, xiàwǔ kāihuì yào yòng.`,
          vi: `Nhờ bạn chuẩn bị giúp tôi một ${shortVi}, chiều nay họp cần dùng tới.`,
        });
      }
      templates.push(
        {
          cn: `这个新款${w}既轻便又实用，大家评价都很好。`,
          py: `Zhège xīnkuǎn ${py} jì qīngbiàn yòu shíyòng, dàjiā píngjià dōu hěn hǎo.`,
          vi: `Mẫu ${shortVi} mới này vừa gọn nhẹ vừa tiện dụng, ai cũng khen.`,
        },
        {
          cn: `用完${w}记得放回原位，下次找起来更省事。`,
          py: `Yòngwán ${py} jìde fànghuí yuánwèi, xiàcì zhǎo qǐlái gèng shěngshì.`,
          vi: `Dùng xong ${shortVi} nhớ cất lại chỗ cũ để lần sau khỏi mất công tìm.`,
        }
      );
    } else {
      templates.push(
        {
          cn: `我们在日常交流中经常会提到“${w}”。`,
          py: `Wǒmen zài rìcháng jiāoliú zhōng jīngcháng huì tídào "${py}".`,
          vi: `Trong giao tiếp hằng ngày chúng ta rất thường nhắc tới "${shortVi}".`,
        },
        {
          cn: `关于${w}，大家都希望能了解得更深入一些。`,
          py: `Guānyú ${py}, dàjiā dōu xīwàng néng liǎojiě de gèng shēnrù yìxiē.`,
          vi: `Mọi người đều muốn tìm hiểu sâu hơn về ${shortVi}.`,
        },
        {
          cn: `昨天在讨论时，同事重点提到了${w}。`,
          py: `Zuótiān zài tǎolùn shí, tóngshì zhòngdiǎn tídào le ${py}.`,
          vi: `Hôm qua lúc thảo luận, đồng nghiệp có nhắc trọng tâm tới ${shortVi}.`,
        }
      );
    }
  } else if (posInfo.key === 'verb') {
    templates.push(
      {
        cn: `我们今天计划一起${w}，希望能顺利完成。`,
        py: `Wǒmen jīntiān jìhuà yìqǐ ${py}, xīwàng néng shùnlì wánchéng.`,
        vi: `Hôm nay chúng tôi dự định cùng nhau ${shortVi}, hy vọng sẽ hoàn thành suôn sẻ.`,
      },
      {
        cn: `在开始之前，请先认真${w}一下。`,
        py: `Zài kāishǐ zhīqián, qǐng xiān rènzhēn ${py} yíxià.`,
        vi: `Trước khi bắt đầu, xin hãy nghiêm túc ${shortVi} một chút trước đã.`,
      },
      {
        cn: `她非常擅长${w}，大家都很佩服她。`,
        py: `Tā fēicháng shàncháng ${py}, dàjiā dōu hěn pèifú tā.`,
        vi: `Cô ấy rất giỏi ${shortVi}, mọi người ai cũng khâm phục cô ấy.`,
      }
    );
  } else if (posInfo.key === 'adj') {
    templates.push(
      {
        cn: `我觉得这个方案非常${w}，大家都同意。`,
        py: `Wǒ juéde zhège fāng'àn fēicháng ${py}, dàjiā dōu tóngyì.`,
        vi: `Tôi thấy phương án này vô cùng ${shortVi}, mọi người đều đồng ý.`,
      },
      {
        cn: `最近的情况越来越${w}了，让人很放心。`,
        py: `Zuìjìn de qíngkuàng yuèláiyuè ${py} le, ràng rén hěn fàngxīn.`,
        vi: `Tình hình gần đây ngày càng ${shortVi} hơn rồi, khiến ai cũng yên tâm.`,
      },
      {
        cn: `不仅设计好看，而且用起来也很${w}。`,
        py: `Bùjǐn shèjì hǎokàn, érqiě yòng qǐlái yě hěn ${py}.`,
        vi: `Không chỉ thiết kế đẹp mắt mà khi sử dụng cũng rất ${shortVi}.`,
      }
    );
  } else if (posInfo.key === 'adv') {
    templates.push(
      {
        cn: `我们${w}完成了今天的全部工作任务。`,
        py: `Wǒmen ${py} wánchéng le jīntiān de quánbù gōngzuò rènwu.`,
        vi: `Chúng tôi đã hoàn thành toàn bộ công việc hôm nay (với sắc thái: ${shortVi}).`,
      },
      {
        cn: `在实际口语中，人们经常把“${w}”放在动词前面。`,
        py: `Zài shíjì kǒuyǔ zhōng, rénmen jīngcháng bǎ "${py}" fàng zài dòngcí qiánmiàn.`,
        vi: `Trong khẩu ngữ thực tế, người ta thường đặt từ “${w}” (${shortVi}) ngay trước động từ.`,
      },
      {
        cn: `学会正确使用“${w}”，能让句子表达更地道。`,
        py: `Xuéhuì zhèngquè shǐyòng "${py}", néng ràng jùzi biǎodá gèng dìdào.`,
        vi: `Biết cách dùng đúng “${w}” (${shortVi}) sẽ giúp câu tiếng Trung tự nhiên chuẩn bản xứ hơn.`,
      }
    );
  } else if (posInfo.key === 'mw') {
    templates.push(
      {
        cn: `请给我一${w}，非常感谢你的帮助！`,
        py: `Qǐng gěi wǒ yī ${py}, fēicháng gǎnxiè nǐ de bāngzhù!`,
        vi: `Xin cho tôi một ${shortVi}, cảm ơn sự giúp đỡ của bạn rất nhiều!`,
      },
      {
        cn: `桌上放着三${w}刚才准备好的材料。`,
        py: `Zhuō shàng fàng zhe sān ${py} gāngcái zhǔnbèi hǎo de cáiliào.`,
        vi: `Trên bàn đặt ba ${shortVi} tài liệu vừa mới chuẩn bị xong.`,
      },
      {
        cn: `量词“${w}”常与数词搭配，构成“一${w}”的常用结构。`,
        py: `Liàngcí "${py}" cháng yǔ shùcí dāpèi, gòuchéng "yī ${py}" de chángyòng jiégòu.`,
        vi: `Lượng từ “${w}” (${shortVi}) thường đi cùng số từ tạo thành cấu trúc quen thuộc “一${w}”.`,
      }
    );
  } else if (posInfo.key === 'idiom') {
    templates.push(
      {
        cn: `老师用“${w}”来形容这次难忘的经历。`,
        py: `Lǎoshī yòng "${py}" lái xíngróng zhè cì nánwàng de jīnglì.`,
        vi: `Thầy giáo dùng thành ngữ “${w}” (${shortVi}) để miêu tả trải nghiệm khó quên lần này.`,
      },
      {
        cn: `在作文里恰当运用“${w}”，文章会更有文采。`,
        py: `Zài zuòwén lǐ qiàdàng yùnyòng "${py}", wénzhāng huì gèng yǒu wéncǎi.`,
        vi: `Vận dụng khéo léo thành ngữ “${w}” (${shortVi}) trong bài viết sẽ giúp câu văn giàu sức biểu đạt hơn.`,
      },
      {
        cn: `大家都听说过“${w}”这个经典的成语。`,
        py: `Dàjiā dōu tīngshuō guò "${py}" zhège jīngdiǎn de chéngyǔ.`,
        vi: `Mọi người đều từng nghe qua thành ngữ kinh điển “${w}” (${shortVi}).`,
      }
    );
  } else {
    templates.push(
      {
        cn: `今天我新学会了中文词语“${w}”，觉得非常实用。`,
        py: `Jīntiān wǒ xīn xuéhuì le Zhōngwén cíyǔ "${py}", juéde fēicháng shíyòng.`,
        vi: `Hôm nay tôi mới học thêm từ tiếng Trung “${w}” (${shortVi}), thấy vô cùng thiết thực.`,
      },
      {
        cn: `如果多用“${w}”造句，就能记得更牢固。`,
        py: `Rúguǒ duō yòng "${py}" zàojù, jiù néng jìde gèng láogù.`,
        vi: `Nếu thường xuyên đặt câu với “${w}” (${shortVi}) thì sẽ nhớ chắc hơn nhiều.`,
      },
      {
        cn: `请把“${w}”放进生词本里，每天复习一遍。`,
        py: `Qǐng bǎ "${py}" fàng jìn shēngcíběn lǐ, měitiān fùxí yí biàn.`,
        vi: `Hãy lưu “${w}” (${shortVi}) vào sổ từ mới và ôn lại một lượt mỗi ngày.`,
      }
    );
  }

  if (firstCmp) {
    const cmpVi = shortMeaningVi(firstCmp.vi);
    const cmpPy = firstCmp.py || synthesizePinyinForSentence(firstCmp.w, wordObj);
    templates.push({
      cn: `学会“${w}”之后，你就能很快记住常用词“${firstCmp.w}”。`,
      py: `Xuéhuì "${py}" zhīhòu, nǐ jiù néng hěn kuài jìzhù chángyòngcí "${cmpPy}".`,
      vi: `Sau khi học từ “${w}” (${shortVi}), bạn sẽ nhanh chóng nhớ được cụm từ quen thuộc “${firstCmp.w}” (${cmpVi}).`,
    });
  }

  // Ensure at least 3 examples AND at least 2 examples containing `w` verbatim
  for (const tpl of templates) {
    const containingCount = collected.filter((ex) => ex.cn.includes(w)).length;
    if (collected.length >= 3 && containingCount >= 2) break;
    pushEx(tpl.cn, tpl.py, tpl.vi, 'synthesized');
  }

  // Extra universal fallback if somehow still < 3
  const emergency = [
    {
      cn: `我们一起复习常用词“${w}”的准确用法。`,
      py: `Wǒmen yìqǐ fùxí chángyòngcí "${py}" de zhǔnquè yòngfǎ.`,
      vi: `Chúng ta cùng ôn lại cách dùng chuẩn của từ “${w}” (${shortVi}).`,
    },
    {
      cn: `这个例句里出现了关键词“${w}”。`,
      py: `Zhège lìjù lǐ chūxiàn le guānjiàncí "${py}".`,
      vi: `Trong câu ví dụ này có xuất hiện từ khóa “${w}” (${shortVi}).`,
    },
    {
      cn: `每天练习“${w}”两次，口语会进步很快。`,
      py: `Měitiān liànxí "${py}" liǎng cì, kǒuyǔ huì jìnbù hěn kuài.`,
      vi: `Mỗi ngày luyện từ “${w}” (${shortVi}) hai lần, kỹ năng nói sẽ tiến bộ rất nhanh.`,
    },
  ];
  for (const tpl of emergency) {
    if (collected.length >= 3) break;
    pushEx(tpl.cn, tpl.py, tpl.vi, 'synthesized');
  }

  return collected.slice(0, 6);
}

function getCombinedSamplePool() {
  const dynamicPool = getDictionarySamplePool(120);
  const combined = [];
  const seen = new Set();
  for (const item of dynamicPool) {
    if (!item || !item.w || seen.has(item.w)) continue;
    seen.add(item.w);
    combined.push(item);
  }
  for (const item of BUILTIN_DISTRACTOR_POOL) {
    if (seen.has(item.w)) continue;
    seen.add(item.w);
    combined.push(item);
  }
  return combined;
}

function buildMcQuizzesForWord(wordObj, examples, pool) {
  const w = wordObj.w;
  const py = wordObj.py || synthesizePinyinForSentence(w, wordObj) || 'wú';
  const hv = wordObj.hv || '';
  const coreVi = cleanMeaningVi(wordObj.vi) || synthesizeStudioFallbackVi(w, hv);
  const shortVi = shortMeaningVi(coreVi) || coreVi;

  // Deterministically order pool per word so different words get varied distractors
  const orderedPool = deterministicShuffle(pool, `pool:${w}`);

  // --- Q1: Meaning ---
  const q1Distractors = [];
  const q1SeenNorm = new Set([coreVi.toLowerCase(), shortVi.toLowerCase()]);
  for (const cand of orderedPool) {
    if (q1Distractors.length >= 3) break;
    if (!cand || cand.w === w || !cand.vi) continue;
    const candVi = cleanNaturalDistractorVi(cand.vi);
    const norm = candVi.toLowerCase();
    if (!candVi || q1SeenNorm.has(norm) || norm.includes(shortVi.toLowerCase()) || shortVi.toLowerCase().includes(norm)) {
      continue;
    }
    q1SeenNorm.add(norm);
    q1Distractors.push(candVi);
  }
  const q1Backup = ['kế hoạch du lịch', 'thủ tục hành chính', 'kinh nghiệm sống', 'phương tiện giao thông'];
  for (const fb of q1Backup) {
    if (q1Distractors.length >= 3) break;
    if (!q1SeenNorm.has(fb.toLowerCase())) {
      q1SeenNorm.add(fb.toLowerCase());
      q1Distractors.push(fb);
    }
  }
  const q1Options = deterministicShuffle([coreVi, ...q1Distractors.slice(0, 3)], `q1:${w}`);
  const exWithWord = examples.find((ex) => ex.cn.includes(w)) || examples[0];

  const q1 = {
    id: `wq_${hashString(w).toString(36)}_1`,
    type: 'meaning',
    target_hanzi: w,
    question_vi: `Từ “${w}”${py ? ` ${wrapPyToken(py, true)}` : ''} có nghĩa tiếng Việt là gì?`,
    sentence_cn: exWithWord?.cn || `我们在例句里常常见到“${w}”。`,
    options: q1Options,
    answer: coreVi,
    explanation_vi: `“${w}”${py ? ` ${wrapPyToken(py, true)}` : ''}${hv ? ` [Hán Việt: ${hv}]` : ''} có nghĩa là: ${coreVi}.`,
    pinyinRequired: false,
  };

  // --- Q2: Pinyin & Tone ---
  const toneDistractors = generateToneDistractors(py);
  const q2Options = deterministicShuffle([py, ...toneDistractors], `q2:${w}`);
  const hasPolyphone = Array.isArray(wordObj.pys) && new Set(wordObj.pys.map((p) => p.toLowerCase())).size > 1;
  const q2 = {
    id: `wq_${hashString(w).toString(36)}_2`,
    type: 'pinyin_tone',
    target_hanzi: w,
    question_vi: hasPolyphone
      ? `Chọn phiên âm Pinyin và thanh điệu đúng của từ “${w}” (nghĩa: ${shortVi}):`
      : `Chọn phiên âm Pinyin và thanh điệu đúng của từ “${w}”:`,
    sentence_cn: `${w}${hv ? ` · ${hv}` : ''}`,
    options: q2Options,
    answer: py,
    explanation_vi: hasPolyphone
      ? `Với nghĩa “${shortVi}”, “${w}” đọc là ${wrapPyToken(py)} (từ đa âm — các cách đọc khác: ${wordObj.pys.map((p) => wrapPyToken(p)).join(', ')}).`
      : `Phiên âm Pinyin chuẩn của “${w}” là ${wrapPyToken(py)}.`,
    pinyinRequired: true,
  };

  // --- Q3: Fill-in-the-blank ---
  const fillExample = examples.find((ex) => ex.cn.includes(w)) || {
    cn: `我们在今天的对话中用到了“${w}”。`,
    py: `Wǒmen zài jīntiān de duìhuà zhōng yòngdào le "${py}".`,
    vi: `Trong cuộc hội thoại hôm nay chúng ta đã dùng tới “${shortVi}”.`,
  };
  const blankSentence = fillExample.cn.split(w).join('______');
  const safeFillVi = w && fillExample.vi.includes(w)
    ? fillExample.vi.split(w).join('___')
    : fillExample.vi;

  const q3Distractors = [];
  const q3Seen = new Set([w]);
  // Prefer same character length first
  for (const cand of orderedPool) {
    if (q3Distractors.length >= 3) break;
    if (!cand || !cand.w || q3Seen.has(cand.w)) continue;
    if (cand.w.length === w.length) {
      q3Seen.add(cand.w);
      q3Distractors.push(cand.w);
    }
  }
  // Fallback to any distinct real Hanzi word if not enough same-length candidates
  for (const cand of orderedPool) {
    if (q3Distractors.length >= 3) break;
    if (!cand || !cand.w || q3Seen.has(cand.w)) continue;
    q3Seen.add(cand.w);
    q3Distractors.push(cand.w);
  }
  const q3Options = deterministicShuffle([w, ...q3Distractors.slice(0, 3)], `q3:${w}`);

  const q3 = {
    id: `wq_${hashString(w).toString(36)}_3`,
    type: 'fill_blank',
    target_hanzi: w,
    question_vi: `Chọn từ tiếng Trung thích hợp điền vào chỗ trống (nghĩa: “${safeFillVi}”):`,
    sentence_cn: blankSentence,
    options: q3Options,
    answer: w,
    explanation_vi: `Đáp án đúng là “${w}” ${wrapPyToken(py, true)}. Câu hoàn chỉnh: ${fillExample.cn}`,
    pinyinRequired: false,
  };

  // --- Q4: Measure word OR Hán Việt OR 0-Spoiler Compound/Synonym/Radical/POS (keeps type 'measure_or_compound') ---
  const firstMw = getFirstMeasureWord(wordObj);
  let q4;

  if (firstMw && firstMw.w !== w) {
    const mwSet = new Set(
      wordObj.mw.map((m) => String(m?.w || m?.mw || '').trim()).filter(Boolean)
    );
    const mwPy = firstMw.py || 'gè';
    const correctOpt = `${firstMw.w} ${wrapPyToken(mwPy, true)}`;
    const mwDistractors = [];
    const shuffledMw = deterministicShuffle(COMMON_MEASURE_WORDS, `mw:${w}`);
    for (const m of shuffledMw) {
      if (mwDistractors.length >= 3) break;
      if (mwSet.has(m.w) || m.w === w) continue;
      mwDistractors.push(`${m.w} ${wrapPyToken(m.py, true)}`);
    }
    const q4Options = deterministicShuffle([correctOpt, ...mwDistractors.slice(0, 3)], `q4:${w}`);
    q4 = {
      id: `wq_${hashString(w).toString(36)}_4`,
      type: 'measure_or_compound',
      target_hanzi: w,
      question_vi: `Chọn lượng từ chuẩn nhất để điền vào cụm “一___${w}”:`,
      sentence_cn: `一___${w}`,
      options: q4Options,
      answer: correctOpt,
      explanation_vi: `Lượng từ chuẩn dùng với “${w}” là “${firstMw.w}” ${wrapPyToken(mwPy, true)} — ví dụ: ${firstMw.phrase_cn}${firstMw.phrase_py ? ` ${wrapPyToken(firstMw.phrase_py, true)}` : ''}.`,
      pinyinRequired: false,
    };
  } else if (hv) {
    const hvWordsCount = hv.split(/\s+/).filter(Boolean).length;
    const hvDistractors = [];
    const hvSeen = new Set([hv]);
    // Prefer matching syllable count
    for (const cand of orderedPool) {
      if (hvDistractors.length >= 3) break;
      const candHv = String(cand?.hv || '').trim().toUpperCase();
      if (!candHv || hvSeen.has(candHv)) continue;
      if (candHv.split(/\s+/).filter(Boolean).length === hvWordsCount) {
        hvSeen.add(candHv);
        hvDistractors.push(candHv);
      }
    }
    for (const cand of orderedPool) {
      if (hvDistractors.length >= 3) break;
      const candHv = String(cand?.hv || '').trim().toUpperCase();
      if (!candHv || hvSeen.has(candHv)) continue;
      hvSeen.add(candHv);
      hvDistractors.push(candHv);
    }
    const hvFallback = ['HỌC TẬP', 'VĂN HÓA', 'THỜI GIAN', 'PHƯƠNG TIỆN'];
    for (const fb of hvFallback) {
      if (hvDistractors.length >= 3) break;
      if (!hvSeen.has(fb)) {
        hvSeen.add(fb);
        hvDistractors.push(fb);
      }
    }
    const q4Options = deterministicShuffle([hv, ...hvDistractors.slice(0, 3)], `q4:${w}`);
    q4 = {
      id: `wq_${hashString(w).toString(36)}_4`,
      type: 'measure_or_compound',
      target_hanzi: w,
      question_vi: `Âm Hán Việt chuẩn của từ “${w}” ${wrapPyToken(py, true)} là gì?`,
      sentence_cn: `${w} ${wrapPyToken(py, true)}`,
      options: q4Options,
      answer: hv,
      explanation_vi: `“${w}” ${wrapPyToken(py, true)} có âm Hán Việt là ${hv}, giúp liên tưởng nhanh nghĩa “${shortVi}”.`,
      pinyinRequired: false,
    };
  } else {
    // 0-Spoiler Fallback Ladder: real syn -> 1-char cmp completion -> semantic radical -> POS role
    const shortViLow = shortVi.toLowerCase();
    const wLen = Array.from(w).length;
    const validSyn = (wordObj.syn || []).find(
      (s) => s && s.w && HANZI_CHAR_RE.test(s.w) && s.w !== w && !s.w.includes(w) && !w.includes(s.w)
    );
    const validCmp = (wordObj.cmp || []).find((c) => {
      if (!c || !c.w || c.w === w) return false;
      const chars = Array.from(c.w);
      return chars.length === wLen + 1 && chars.every((ch) => HANZI_CHAR_RE.test(ch)) && (c.w.startsWith(w) || c.w.endsWith(w));
    });
    const rawRad = String(wordObj.rad || wordObj.char_breakdown?.[0]?.rad || '').trim();
    const canonRad = STUDIO_RADICAL_ALIAS[rawRad] || rawRad;
    const radGroup = STUDIO_RADICAL_SEMANTICS[canonRad] || '';
    const canUseRad = Boolean(
      canonRad &&
      radGroup &&
      canonRad !== w &&
      !canonRad.includes(w) &&
      !(shortViLow.length >= 2 && (radGroup.toLowerCase().includes(shortViLow) || shortViLow.includes(radGroup.toLowerCase())))
    );

    if (validSyn) {
      const synDistractors = [];
      const synSeen = new Set([validSyn.w, w]);
      for (const cand of orderedPool) {
        if (synDistractors.length >= 3) break;
        if (!cand || !cand.w || synSeen.has(cand.w) || cand.w.includes(w) || !HANZI_CHAR_RE.test(cand.w)) continue;
        synSeen.add(cand.w);
        synDistractors.push(cand.w);
      }
      for (const fb of ['时间', '朋友', '文化', '环境']) {
        if (synDistractors.length >= 3) break;
        if (!synSeen.has(fb)) {
          synSeen.add(fb);
          synDistractors.push(fb);
        }
      }
      const q4Options = deterministicShuffle([validSyn.w, ...synDistractors.slice(0, 3)], `q4:${w}`);
      q4 = {
        id: `wq_${hashString(w).toString(36)}_4`,
        type: 'measure_or_compound',
        target_hanzi: w,
        question_vi: `Chọn từ đồng nghĩa hoặc cận nghĩa gần nhất với “${w}” ${wrapPyToken(py, true)}:`,
        sentence_cn: `${w} ≈ ?`,
        options: q4Options,
        answer: validSyn.w,
        explanation_vi: `“${validSyn.w}”${validSyn.py ? ` ${wrapPyToken(validSyn.py, true)}` : ''} là từ cận nghĩa với “${w}” (${shortVi}).`,
        pinyinRequired: false,
      };
    } else if (validCmp) {
      const isPrefix = validCmp.w.startsWith(w);
      const cChars = Array.from(validCmp.w);
      const missingChar = isPrefix ? cChars[cChars.length - 1] : cChars[0];
      const bands = getSingleCharsByFreqBands();
      const rank = getWordRank(missingChar);
      const primaryBand = rank <= 2500 ? (bands?.band0 || []) : rank <= 8000 ? (bands?.band1 || []) : (bands?.band2 || []);
      const charPools = [primaryBand, bands?.band0 || [], bands?.band1 || [], bands?.band2 || [], STUDIO_FALLBACK_CHARS];
      const existingCmps = new Set((wordObj.cmp || []).map((c) => c?.w).filter(Boolean));
      const charDists = [];
      const seenChars = new Set([missingChar, w]);
      const baseHash = hashString(`cmp:${w}`);
      for (let p = 0; p < charPools.length && charDists.length < 3; p += 1) {
        const arr = charPools[p];
        if (!arr.length) continue;
        const start = baseHash % arr.length;
        const maxTry = Math.min(arr.length, 24);
        for (let k = 0; k < maxTry && charDists.length < 3; k += 1) {
          const ch = arr[(start + k * 7) % arr.length];
          if (!ch || seenChars.has(ch) || Array.from(ch).length !== 1 || !HANZI_CHAR_RE.test(ch)) continue;
          const testWord = isPrefix ? `${w}${ch}` : `${ch}${w}`;
          if (existingCmps.has(testWord) || hasDictWord(testWord)) continue;
          seenChars.add(ch);
          charDists.push(ch);
        }
      }
      for (const fb of STUDIO_FALLBACK_CHARS) {
        if (charDists.length >= 3) break;
        if (!seenChars.has(fb)) {
          seenChars.add(fb);
          charDists.push(fb);
        }
      }
      const q4Options = deterministicShuffle([missingChar, ...charDists.slice(0, 3)], `q4:${w}`);
      q4 = {
        id: `wq_${hashString(w).toString(36)}_4`,
        type: 'measure_or_compound',
        target_hanzi: w,
        question_vi: `Điền 1 chữ Hán thích hợp ghép cùng “${w}” ${wrapPyToken(py, true)} thành từ ghép có nghĩa (${isPrefix ? `${w} + __` : `__ + ${w}`}):`,
        sentence_cn: isPrefix ? `${w}__` : `__${w}`,
        options: q4Options,
        answer: missingChar,
        explanation_vi: `Ghép “${missingChar}” tạo thành từ ghép có thật “${validCmp.w}”${validCmp.py ? ` ${wrapPyToken(validCmp.py, true)}` : ''}${validCmp.vi ? ` (${shortMeaningVi(validCmp.vi)})` : ''}.`,
        pinyinRequired: false,
      };
    } else if (canUseRad) {
      const ansRad = `Bộ ${canonRad} — ${radGroup}`;
      const radDists = deterministicShuffle(
        Object.keys(STUDIO_RADICAL_SEMANTICS).filter((r) => {
          if (r === canonRad || r === w || r.includes(w)) return false;
          const g = STUDIO_RADICAL_SEMANTICS[r].toLowerCase();
          return !(shortViLow.length >= 2 && (g.includes(shortViLow) || shortViLow.includes(g)));
        }),
        `rad:${w}`
      )
        .slice(0, 3)
        .map((r) => `Bộ ${r} — ${STUDIO_RADICAL_SEMANTICS[r]}`);
      const q4Options = deterministicShuffle([ansRad, ...radDists], `q4:${w}`);
      q4 = {
        id: `wq_${hashString(w).toString(36)}_4`,
        type: 'measure_or_compound',
        target_hanzi: w,
        question_vi: `Chữ “${w}” ${wrapPyToken(py, true)} mang bộ thủ ngữ nghĩa nào (gợi ý nhóm nghĩa cốt lõi)?`,
        sentence_cn: `${w} · Bộ thủ ngữ nghĩa`,
        options: q4Options,
        answer: ansRad,
        explanation_vi: `Chữ “${w}” thuộc bộ ${canonRad} (${radGroup}), gợi mở trực tiếp tới nghĩa “${shortVi}”.`,
        pinyinRequired: false,
      };
    } else {
      const posInfo = detectPrimaryPos(wordObj);
      const ansRole = STUDIO_POS_ROLE_MAP[posInfo.key] || STUDIO_POS_ROLE_MAP.general;
      const roleDists = deterministicShuffle(
        Object.values(STUDIO_POS_ROLE_MAP).filter((d) => d !== ansRole),
        `pos:${w}`
      ).slice(0, 3);
      const q4Options = deterministicShuffle([ansRole, ...roleDists], `q4:${w}`);
      q4 = {
        id: `wq_${hashString(w).toString(36)}_4`,
        type: 'measure_or_compound',
        target_hanzi: w,
        question_vi: `Trong câu tiếng Trung, từ “${w}” ${wrapPyToken(py, true)} đảm nhiệm vai trò ngữ pháp nào sau đây?`,
        sentence_cn: `${w} · Vai trò ngữ pháp`,
        options: q4Options,
        answer: ansRole,
        explanation_vi: `Từ “${w}” ${wrapPyToken(py, true)} thuộc nhóm ${posInfo.label}: ${ansRole.toLowerCase()}.`,
        pinyinRequired: false,
      };
    }
  }

  return [q1, q2, q3, q4];
}

function segmentPlainChinesePiece(piece) {
  const clean = String(piece || '').replace(PUNCT_STRIP_RE, '');
  if (!clean) return [];
  const out = [];
  let i = 0;
  while (i < clean.length) {
    if (i + 3 <= clean.length && COMMON_UNIT_SET.has(clean.slice(i, i + 3))) {
      out.push(clean.slice(i, i + 3));
      i += 3;
      continue;
    }
    if (i + 2 <= clean.length && COMMON_UNIT_SET.has(clean.slice(i, i + 2))) {
      out.push(clean.slice(i, i + 2));
      i += 2;
      continue;
    }
    // Keep 2-char chunk when remaining >= 2 and not single-char particle boundary
    const ch = clean[i];
    if ('的了着过吗呢吧在把被给和跟很也都就才不再'.includes(ch)) {
      out.push(ch);
      i += 1;
      continue;
    }
    if (i + 2 <= clean.length) {
      out.push(clean.slice(i, i + 2));
      i += 2;
    } else {
      out.push(ch);
      i += 1;
    }
  }
  return out;
}

/**
 * Splits a Chinese sentence into 4..7 natural chunks while ALWAYS preserving `targetWord`
 * intact as a single locked chunk.
 */
function splitSentenceForWordOrder(sentence, targetWord) {
  const raw = String(sentence || '').trim();
  const cleanTarget = String(targetWord || '').trim();

  // Split by punctuation clauses first to preserve natural phrasing
  const clauses = raw.split(CLAUSE_SPLIT_RE).map((c) => c.trim()).filter(Boolean);
  const chunks = [];
  let targetLocked = false;

  for (const clause of clauses) {
    if (!targetLocked && cleanTarget && clause.includes(cleanTarget)) {
      const idx = clause.indexOf(cleanTarget);
      const before = clause.slice(0, idx);
      const after = clause.slice(idx + cleanTarget.length);
      for (const piece of segmentPlainChinesePiece(before)) {
        chunks.push({ text: piece, locked: false });
      }
      chunks.push({ text: cleanTarget, locked: true });
      targetLocked = true;
      for (const piece of segmentPlainChinesePiece(after)) {
        chunks.push({ text: piece, locked: false });
      }
    } else {
      for (const piece of segmentPlainChinesePiece(clause)) {
        chunks.push({ text: piece, locked: false });
      }
    }
  }

  // Merge adjacent non-locked chunks until length <= 7
  while (chunks.length > 7) {
    let bestIdx = -1;
    let bestCombinedLen = Infinity;
    for (let i = 0; i < chunks.length - 1; i += 1) {
      if (chunks[i].locked || chunks[i + 1].locked) continue;
      const len = chunks[i].text.length + chunks[i + 1].text.length;
      if (len < bestCombinedLen) {
        bestCombinedLen = len;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    chunks.splice(bestIdx, 2, {
      text: chunks[bestIdx].text + chunks[bestIdx + 1].text,
      locked: false,
    });
  }

  // Split longest non-locked chunk until length >= 4
  while (chunks.length < 4) {
    let bestIdx = -1;
    let bestLen = 1;
    for (let i = 0; i < chunks.length; i += 1) {
      if (chunks[i].locked) continue;
      if (chunks[i].text.length > bestLen) {
        bestLen = chunks[i].text.length;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const txt = chunks[bestIdx].text;
    const mid = Math.max(1, Math.floor(txt.length / 2));
    chunks.splice(
      bestIdx,
      1,
      { text: txt.slice(0, mid), locked: false },
      { text: txt.slice(mid), locked: false }
    );
  }

  return chunks.map((c) => c.text).filter(Boolean);
}

function buildShuffledDistinct(tokens, seedStr) {
  if (tokens.length <= 1) return tokens.slice();
  const originalJoined = tokens.join('');
  let candidate = deterministicShuffle(tokens, seedStr);
  if (candidate.join('') !== originalJoined) return candidate;

  // Rotate left by 1
  candidate = tokens.slice(1).concat(tokens[0]);
  if (candidate.join('') !== originalJoined) return candidate;

  // Swap first two distinct tokens
  const swapped = tokens.slice();
  for (let i = 0; i < swapped.length - 1; i += 1) {
    if (swapped[i] !== swapped[i + 1]) {
      const tmp = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = tmp;
      return swapped;
    }
  }
  return candidate;
}

function buildWordOrderPuzzles(wordObj, examples) {
  const w = wordObj.w;
  const py = wordObj.py || synthesizePinyinForSentence(w, wordObj);
  const shortVi = shortMeaningVi(wordObj.vi);

  // Pick 2 best examples containing `w` with enough length to form 4..7 chunks
  const eligible = examples.filter(
    (ex) => ex.cn.includes(w) && ex.cn.replace(PUNCT_STRIP_RE, '').length >= w.length + 3
  );
  const fallbackPool = [
    {
      cn: `我们今天认真学习了中文词语${w}。`,
      py: `Wǒmen jīntiān rènzhēn xuéxí le Zhōngwén cíyǔ ${py}.`,
      vi: `Hôm nay chúng ta đã nghiêm túc học từ tiếng Trung "${shortVi}".`,
    },
    {
      cn: `请在日常生活里经常练习${w}。`,
      py: `Qǐng zài rìcháng shēnghuó lǐ jīngcháng liànxí ${py}.`,
      vi: `Hãy thường xuyên luyện tập "${shortVi}" trong cuộc sống hằng ngày.`,
    },
  ];

  const chosen = [];
  for (const ex of eligible) {
    if (chosen.length >= 2) break;
    const tokens = splitSentenceForWordOrder(ex.cn, w);
    if (tokens.length >= 4 && tokens.length <= 7 && tokens.includes(w)) {
      chosen.push({ ex, tokens });
    }
  }
  for (const fb of fallbackPool) {
    if (chosen.length >= 2) break;
    const tokens = splitSentenceForWordOrder(fb.cn, w);
    chosen.push({ ex: fb, tokens });
  }

  return chosen.slice(0, 2).map(({ ex, tokens }, idx) => ({
    id: `wop_${hashString(w).toString(36)}_${idx + 1}`,
    target_hanzi: w,
    target_cn: ex.cn,
    target_py: ex.py,
    meaning_vi: ex.vi,
    tokens_answer: tokens,
    tokens_shuffled: buildShuffledDistinct(tokens, `order:${w}:${idx}`),
  }));
}

/**
 * Deterministically grades a user's sentence-ordering attempt.
 */
export function gradeWordOrderAttempt(puzzle, userTokens) {
  const answerTokens = Array.isArray(puzzle?.tokens_answer) ? puzzle.tokens_answer : [];
  const expectedClean = toSimplified(answerTokens.join('').replace(PUNCT_STRIP_RE, ''));
  const expectedDisplay = String(puzzle?.target_cn || answerTokens.join('')).trim();

  const userArr = Array.isArray(userTokens)
    ? userTokens.map((t) => String(t || '').trim()).filter(Boolean)
    : String(userTokens || '').trim()
      ? [String(userTokens).trim()]
      : [];
  const userCn = userArr.join('');
  const userClean = toSimplified(userCn.replace(PUNCT_STRIP_RE, ''));

  if (!userClean) {
    return {
      ok: false,
      expected_cn: expectedDisplay,
      user_cn: '',
      feedback_vi: 'Bạn chưa ghép mảnh nào. Hãy bấm lần lượt các thẻ từ bên dưới để hoàn thành câu nhé!',
    };
  }

  const ok = Boolean(expectedClean && userClean === expectedClean);
  if (ok) {
    return {
      ok: true,
      expected_cn: expectedDisplay,
      user_cn: userCn,
      feedback_vi: `Chính xác 100%! Câu chuẩn: “${expectedDisplay}” (${puzzle?.target_py || ''}).`,
    };
  }

  // Helpful mismatch pinpointing (supports both Simplified and Traditional user tokens)
  let matchedPrefix = 0;
  for (let i = 0; i < Math.min(answerTokens.length, userArr.length); i += 1) {
    if (toSimplified(answerTokens[i]) === toSimplified(userArr[i])) matchedPrefix += 1;
    else break;
  }

  const nextHint = answerTokens[matchedPrefix]
    ? `Ở vị trí số ${matchedPrefix + 1}, thử dùng mảnh “${answerTokens[matchedPrefix]}”.`
    : 'Kiểm tra lại thứ tự Chủ ngữ → Trạng ngữ → Động từ → Tân ngữ nhé!';

  return {
    ok: false,
    expected_cn: expectedDisplay,
    user_cn: userCn,
    feedback_vi: `Chưa đúng trật tự rồi (khớp ${matchedPrefix}/${answerTokens.length} mảnh đầu). ${nextHint}`,
  };
}

function inferGrammarNoteForExample(cn, wordObj, posInfo) {
  const w = wordObj.w;
  if (cn.includes('把')) {
    return `Chú ý câu chữ 把: “Chủ ngữ + 把 + Tân ngữ + Động từ + Thành phần khác”, lồng đúng từ “${w}”.`;
  }
  if (cn.includes('越来越')) {
    return `Mẫu câu “越来越 + Tính từ/Động từ tâm lý” diễn tả mức độ tăng dần (ngày càng...), giữ đúng vị trí của “${w}”.`;
  }
  if (cn.includes('不仅') && cn.includes('而且')) {
    return `Cấu trúc liên kết “不仅……，而且……” (không những… mà còn…), chú ý đặt “${w}” tự nhiên ở vế sau.`;
  }
  if (cn.includes('之前') || cn.includes('以前')) {
    return `Cụm mốc thời gian “…之前 / 以前” (trước khi…) đặt trước vế hành động chính, kết hợp từ “${w}”.`;
  }
  if (cn.includes('如果')) {
    return `Câu điều kiện “如果……，就……” (nếu… thì…), giữ nguyên từ trọng tâm “${w}”.`;
  }
  if (cn.includes('在') && (cn.includes('里') || cn.includes('中') || cn.includes('上'))) {
    return `Trạng ngữ địa điểm/phạm vi “在 + nơi chốn/bối cảnh + 里/中/上” luôn đứng TRƯỚC động từ chính.`;
  }
  if (cn.includes('比')) {
    return `Câu so sánh hơn “A 比 B + Tính từ/Động từ”, nhớ không dùng “很” trực tiếp trước tính từ trong câu chữ 比.`;
  }
  const firstMw = getFirstMeasureWord(wordObj);
  if (firstMw && cn.includes(firstMw.w)) {
    return `Chú ý cụm lượng từ chuẩn “Số từ + ${firstMw.w} + ${w}” (${firstMw.phrase_cn}).`;
  }
  return `Từ “${w}” đóng vai trò ${posInfo.label}; nhớ giữ trật tự câu chuẩn tiếng Trung: Thời gian/Chủ ngữ → Trạng ngữ → Vị ngữ.`;
}

function buildTranslationDrills(wordObj, examples, posInfo) {
  const w = wordObj.w;
  const candidates = examples.filter((ex) => ex.cn.includes(w));
  const selected = candidates.length >= 2 ? candidates.slice(0, 2) : examples.slice(0, 2);

  return selected.map((ex, idx) => ({
    id: `wtr_${hashString(w).toString(36)}_${idx + 1}`,
    vietnamese_prompt: ex.vi,
    required_words: [w],
    hint_pinyin: ex.py,
    reference_cn: ex.cn,
    reference_pinyin: ex.py,
    grammar_note_vi: inferGrammarNoteForExample(ex.cn, wordObj, posInfo),
  }));
}

function buildGrammarGuide(wordObj, examples, posInfo) {
  const w = wordObj.w;
  const py = wordObj.py || synthesizePinyinForSentence(w, wordObj);
  const coreVi = cleanMeaningVi(wordObj.vi) || synthesizeStudioFallbackVi(w, wordObj.hv);
  const shortVi = shortMeaningVi(coreVi) || coreVi;
  const firstMw = getFirstMeasureWord(wordObj);
  const ex0 = examples[0];
  const ex1 = examples[1] || examples[0];

  const patterns = [];

  if (firstMw) {
    patterns.push({
      formula: `Số từ (一/两/这/那) + ${firstMw.w} (${firstMw.py}) + ${w}`,
      example_cn: firstMw.phrase_cn,
      example_py: firstMw.phrase_py || `yī ${firstMw.py} ${py}`,
      example_vi: `một ${shortVi} (dùng chuẩn lượng từ ${firstMw.w})`,
      note_vi: `Lượng từ chuẩn nhất cho “${w}” là “${firstMw.w}”.`,
    });
  }

  if (posInfo.key === 'noun') {
    patterns.push(
      {
        formula: `Định ngữ + 的 + ${w} + Vị ngữ`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `“${w}” làm Danh từ trung tâm, có thể đứng làm Chủ ngữ hoặc Tân ngữ sau động từ.`,
      },
      {
        formula: `Động từ (看 / 找 / 准备 / 检查) + ${w}`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Kết hợp trực tiếp sau ngoại động từ để biểu thị đối tượng tác động.`,
      }
    );
  } else if (posInfo.key === 'verb') {
    patterns.push(
      {
        formula: `Chủ ngữ + 正在 / 已经 / 想 + ${w} (+ Tân ngữ)`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `Động từ “${w}” đi sau phó từ thời gian hoặc động từ năng nguyện (想, 要, 可以).`,
      },
      {
        formula: `请 + ${w} + 一下 / ${w} + 了 + (Tân ngữ)`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Thêm “一下” giúp lời đề nghị nhẹ nhàng, thêm “了” báo hiệu hành động đã hoàn tất.`,
      }
    );
  } else if (posInfo.key === 'adj') {
    patterns.push(
      {
        formula: `Chủ ngữ + 很 / 非常 / 越来越 + ${w}`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `Tính từ tiếng Trung làm vị ngữ thường đi kèm phó từ mức độ như 很, 非常, 特别.`,
      },
      {
        formula: `${w} + 的 + Danh từ`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Khi làm định ngữ bổ nghĩa cho danh từ, tính từ 2 âm tiết thường thêm trợ từ “的”.`,
      }
    );
  } else if (posInfo.key === 'adv') {
    patterns.push(
      {
        formula: `Chủ ngữ + ${w} + Động từ / Tính từ`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `Phó từ “${w}” đứng TRƯỚC động từ hoặc tính từ để bổ sung sắc thái/mức độ.`,
      },
      {
        formula: `Ngữ cảnh câu thực tế với “${w}”`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Không đứng độc lập làm vị ngữ chính; luôn đi kèm thành phần vị ngữ phía sau.`,
      }
    );
  } else if (posInfo.key === 'mw') {
    patterns.push(
      {
        formula: `Số từ / Đại từ chỉ thị (这/那) + ${w} + Danh từ`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `Lượng từ “${w}” bắt buộc đứng giữa số từ (hoặc 这/那/哪/每) và danh từ.`,
      },
      {
        formula: `Động từ + 一 + ${w}`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Khi kết hợp trong cụm số lượng, chú ý biến điệu của chữ 一 (yī) theo thanh điệu của “${w}”.`,
      }
    );
  } else {
    patterns.push(
      {
        formula: `Chủ ngữ + Trạng ngữ + ${w} + Thành phần bổ sung`,
        example_cn: ex0.cn,
        example_py: ex0.py,
        example_vi: ex0.vi,
        note_vi: `Đặt “${w}” đúng vị trí ${posInfo.label.toLowerCase()} trong khung câu tiếng Trung chuẩn.`,
      },
      {
        formula: `Mẫu câu ứng dụng giao tiếp với “${w}”`,
        example_cn: ex1.cn,
        example_py: ex1.py,
        example_vi: ex1.vi,
        note_vi: `Luyện đọc to cả câu cùng Pinyin để nhớ ngữ điệu và ngữ cảnh dùng thực tế.`,
      }
    );
  }

  // Polyphone note
  const uniquePys = Array.from(new Set((wordObj.pys || [py]).filter(Boolean)));
  let polyphoneNote = `Từ “${w}” có một cách đọc tiêu chuẩn là “${py}” — chú ý giữ chuẩn thanh điệu khi ghép cụm.`;
  if (uniquePys.length > 1) {
    const diffSummary = (wordObj.diff || []).find((d) => d?.summary_vi || d?.explain_vi);
    polyphoneNote = diffSummary
      ? `Từ đa âm (多音字: ${uniquePys.join(' / ')}): ${diffSummary.summary_vi || diffSummary.explain_vi}`
      : `Từ đa âm (多音字): có ${uniquePys.length} cách đọc (${uniquePys.join(' / ')}). Cần xem ngữ cảnh và từ loại để đọc đúng thanh điệu.`;
  }

  // Radical mnemonic
  const breakdown = buildEffectiveBreakdown(wordObj);
  const radParts = breakdown.map((c) => {
    const rGloss = c.rad_vi || RADICAL_FALLBACK_GLOSS[c.rad]?.vi || '';
    const rHv = c.rad_hv || RADICAL_FALLBACK_GLOSS[c.rad]?.hv || '';
    const radDesc = c.rad
      ? `bộ ${c.rad}${rHv ? ` (${rHv}${rGloss ? ` — ${rGloss}` : ''})` : ''}`
      : 'chữ Hán độc thể';
    return `${c.ch}${c.hv ? ` [${c.hv}]` : ''}: ${radDesc}${c.decomp ? `, chiết tự ${c.decomp}` : ''}`;
  });
  const radicalMnemonic = radParts.length > 0
    ? `Mẹo nhớ mặt chữ qua bộ thủ — ${radParts.join('； ')}.`
    : `Liên tưởng âm Hán Việt “${wordObj.hv || w}” kết hợp nghĩa “${shortVi}” để nhớ sâu mặt chữ.`;

  // Collocation tips
  const collocationTips = [];
  if (Array.isArray(wordObj.cmp) && wordObj.cmp.length > 0) {
    const topCmp = wordObj.cmp.slice(0, 4).map((c) => `${c.w} (${shortMeaningVi(c.vi)})`).join(' · ');
    collocationTips.push(`Cụm từ ghép thực chiến hay dùng: ${topCmp}.`);
  }
  if (Array.isArray(wordObj.syn) && wordObj.syn.length > 0) {
    const topSyn = wordObj.syn.slice(0, 3).map((s) => `${s.w}${s.py ? ` (${s.py})` : ''}`).join(', ');
    collocationTips.push(`Từ cận nghĩa dễ mở rộng vốn từ: ${topSyn}.`);
  }
  if (Array.isArray(wordObj.diff) && wordObj.diff.length > 0) {
    const d0 = wordObj.diff[0];
    const dText = d0.summary_vi || d0.explain_vi || '';
    if (dText) collocationTips.push(`Lưu ý phân biệt: ${dText}`);
  }
  if (wordObj.cultural_note) {
    collocationTips.push(`Ngữ cảnh văn hóa / thực tế: ${wordObj.cultural_note}`);
  }
  if (collocationTips.length === 0) {
    collocationTips.push(`Hãy đặt thêm 1 câu riêng về công việc hoặc đời sống hằng ngày có chứa “${w}” để biến từ thành phản xạ chủ động.`);
  }

  return {
    pos_list: posInfo.posList,
    core_meaning_vi: coreVi,
    patterns: patterns.slice(0, 3),
    polyphone_note: polyphoneNote,
    radical_mnemonic: radicalMnemonic,
    collocation_tips: collocationTips,
  };
}

function buildEffectiveBreakdown(wordObj) {
  if (Array.isArray(wordObj.char_breakdown) && wordObj.char_breakdown.length > 0) {
    return wordObj.char_breakdown.map((c) => {
      const fbRad = RADICAL_FALLBACK_GLOSS[c.rad] || null;
      return {
        ch: c.ch,
        rad: c.rad || '',
        rad_hv: c.rad_hv || fbRad?.hv || '',
        rad_vi: c.rad_vi || fbRad?.vi || '',
        decomp: c.decomp || '',
        hv: c.hv || '',
        py: c.py || getSingleCharPinyin(c.ch) || COMMON_CHAR_PINYIN[c.ch] || '',
        vi: c.vi || '',
      };
    });
  }

  const chars = Array.from(wordObj.w || '').filter((ch) => HANZI_CHAR_RE.test(ch));
  const hvTokens = String(wordObj.hv || '').trim().split(/\s+/).filter(Boolean);
  return chars.map((ch, idx) => {
    const rad = idx === 0 ? wordObj.rad || '' : '';
    const fbRad = RADICAL_FALLBACK_GLOSS[rad] || null;
    return {
      ch,
      rad,
      rad_hv: fbRad?.hv || '',
      rad_vi: fbRad?.vi || '',
      decomp: '',
      hv: hvTokens[idx] || '',
      py: getSingleCharPinyin(ch) || COMMON_CHAR_PINYIN[ch] || '',
      vi: chars.length === 1 ? shortMeaningVi(wordObj.vi) : '',
    };
  });
}

function classifyVisualCategory(wordObj, breakdown) {
  const rads = new Set([wordObj.rad, ...breakdown.map((c) => c.rad)].filter(Boolean));
  const viLower = String(wordObj.vi || '').toLowerCase();
  const w = wordObj.w || '';

  if (
    /阿里巴巴|供应商|采购|报价|样品|发货|物流|清关|交易|品牌|经济|合同|工厂/.test(w) ||
    rads.has('贝') || rads.has('金') ||
    /(nhà cung cấp|báo giá|hàng mẫu|giao hàng|vận chuyển|logistics|thông quan|thương mại|thu mua|giao dịch|kinh tế|thương hiệu|alibaba|doanh nghiệp)/.test(viLower)
  ) {
    return {
      key: 'commerce_alibaba',
      category_vi: 'Thương mại & Logistics Alibaba',
      bg1: '#080D18',
      bg2: '#115E59',
      accent: '#F59E0B',
      accentSoft: '#FCD34D',
    };
  }

  if (
    rads.has('糸') || rads.has('衣') || rads.has('巾') ||
    /(may|khâu|vá|vải|quần áo|khe hở|đường may|thợ may|mối nối)/.test(viLower)
  ) {
    return {
      key: 'sewing_textile',
      category_vi: 'May mặc & Thủ công',
      bg1: '#080D18',
      bg2: '#134E4A',
      accent: '#14B8A6',
      accentSoft: '#99F6E4',
    };
  }

  if (
    rads.has('肉') || rads.has('疒') || rads.has('目') || rads.has('身') || rads.has('心') ||
    /(bụng|dạ dày|bao tử|mắt|bệnh|sức khỏe|cơ thể|tim|bắp chân|đau bụng)/.test(viLower)
  ) {
    return {
      key: 'body_health',
      category_vi: 'Cơ thể & Sức khỏe',
      bg1: '#080D18',
      bg2: '#0F766E',
      accent: '#14B8A6',
      accentSoft: '#99F6E4',
    };
  }

  if (
    rads.has('食') || rads.has('火') || rads.has('米') ||
    /(ăn|uống|trà|cơm|lẩu|ẩm thực|bánh|quán|nhà hàng|cà phê|khẩu vị)/.test(viLower)
  ) {
    return {
      key: 'food_tea',
      category_vi: 'Ẩm thực & Trà đạo',
      bg1: '#0F172A',
      bg2: '#78350F',
      accent: '#F59E0B',
      accentSoft: '#FDE68A',
    };
  }

  if (
    rads.has('文') || rads.has('言') || rads.has('子') || rads.has('竹') ||
    /(học tập|văn hóa|ngôn ngữ|sách|câu|viết|đọc|đại học|kinh nghiệm|nghiên cứu|truyền thống)/.test(viLower)
  ) {
    return {
      key: 'study_culture',
      category_vi: 'Học thuật & Văn hóa',
      bg1: '#080D18',
      bg2: '#0D9488',
      accent: '#F59E0B',
      accentSoft: '#FCD34D',
    };
  }

  if (
    rads.has('山') || rads.has('水') || rads.has('木') || rads.has('日') || rads.has('雨') || rads.has('辶') ||
    /(núi|sông|nước|cầu|môi trường|thời gian|du lịch|phong cảnh|ngày|trời)/.test(viLower)
  ) {
    return {
      key: 'nature_travel',
      category_vi: 'Thiên nhiên & Thời gian',
      bg1: '#080D18',
      bg2: '#115E59',
      accent: '#14B8A6',
      accentSoft: '#CCFBF1',
    };
  }

  return {
    key: 'universal_calligraphy',
    category_vi: 'Thư pháp & Ngữ nghĩa',
    bg1: '#080D18',
    bg2: '#0F766E',
    accent: '#0D9488',
    accentSoft: '#FCD34D',
  };
}

function renderCategorySceneSvg(catKey, accent, accentSoft) {
  if (catKey === 'commerce_alibaba') {
    return [
      `<g opacity="0.92" transform="translate(455, 58)">`,
      `<rect x="18" y="42" width="94" height="68" rx="10" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="2.5"/>`,
      `<path d="M18 62 L112 62 M65 42 L65 62" stroke="${accentSoft}" stroke-width="2"/>`,
      `<path d="M8 32 Q65 -8 122 26" fill="none" stroke="${accentSoft}" stroke-width="2.5" stroke-dasharray="6 4"/>`,
      `<circle cx="122" cy="26" r="5" fill="${accent}"/>`,
      `<circle cx="14" cy="34" r="4" fill="${accentSoft}"/>`,
      `<rect x="34" y="76" width="22" height="22" rx="4" fill="${accent}" fill-opacity="0.55"/>`,
      `<rect x="64" y="84" width="32" height="6" rx="3" fill="${accentSoft}" fill-opacity="0.8"/>`,
      `<rect x="64" y="94" width="22" height="5" rx="2.5" fill="${accentSoft}" fill-opacity="0.5"/>`,
      `</g>`,
    ].join('');
  }
  if (catKey === 'sewing_textile') {
    return [
      `<g opacity="0.92" transform="translate(450, 52)">`,
      `<rect x="14" y="24" width="114" height="94" rx="14" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="2" stroke-dasharray="8 5"/>`,
      `<path d="M24 72 Q52 44 72 72 T118 72" fill="none" stroke="${accentSoft}" stroke-width="3" stroke-linecap="round"/>`,
      `<line x1="94" y1="20" x2="128" y2="54" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>`,
      `<circle cx="124" cy="50" r="3" fill="${accent}"/>`,
      `<circle cx="48" cy="96" r="9" fill="none" stroke="${accentSoft}" stroke-width="2.5"/>`,
      `<circle cx="48" cy="96" r="2.5" fill="${accent}"/>`,
      `</g>`,
    ].join('');
  }
  if (catKey === 'body_health') {
    return [
      `<g opacity="0.92" transform="translate(455, 52)">`,
      `<circle cx="68" cy="68" r="54" fill="${accent}" fill-opacity="0.15" stroke="${accent}" stroke-width="2"/>`,
      `<path d="M24 72 L46 72 L56 44 L70 94 L82 60 L92 72 L112 72" fill="none" stroke="${accentSoft}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<path d="M68 38 C62 28 46 30 46 43 C46 53 68 62 68 62 C68 62 90 53 90 43 C90 30 74 28 68 38 Z" fill="${accent}" fill-opacity="0.32"/>`,
      `</g>`,
    ].join('');
  }
  if (catKey === 'food_tea') {
    return [
      `<g opacity="0.92" transform="translate(458, 56)">`,
      `<path d="M36 34 Q30 22 38 12 M62 30 Q56 18 64 8 M88 34 Q82 22 90 12" fill="none" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `<path d="M22 48 L104 48 L96 96 Q94 108 63 108 Q32 108 30 96 Z" fill="${accent}" fill-opacity="0.24" stroke="${accent}" stroke-width="2.5"/>`,
      `<path d="M102 58 Q122 58 122 74 Q122 88 99 88" fill="none" stroke="${accent}" stroke-width="3"/>`,
      `<ellipse cx="63" cy="112" rx="46" ry="6" fill="${accentSoft}" fill-opacity="0.35"/>`,
      `</g>`,
    ].join('');
  }
  if (catKey === 'study_culture') {
    return [
      `<g opacity="0.92" transform="translate(454, 54)">`,
      `<path d="M16 32 Q44 22 68 36 L68 106 Q44 92 16 102 Z" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="2.2"/>`,
      `<path d="M120 32 Q92 22 68 36 L68 106 Q92 92 120 102 Z" fill="${accent}" fill-opacity="0.28" stroke="${accent}" stroke-width="2.2"/>`,
      `<line x1="28" y1="54" x2="54" y2="58" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `<line x1="28" y1="70" x2="54" y2="74" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `<line x1="82" y1="58" x2="108" y2="54" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `<line x1="82" y1="74" x2="108" y2="70" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `</g>`,
    ].join('');
  }
  if (catKey === 'nature_travel') {
    return [
      `<g opacity="0.92" transform="translate(448, 52)">`,
      `<circle cx="96" cy="34" r="18" fill="${accent}" fill-opacity="0.35"/>`,
      `<path d="M12 104 L52 42 L84 82 L106 54 L138 104 Z" fill="${accent}" fill-opacity="0.22" stroke="${accentSoft}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="M10 116 Q42 106 74 116 T138 116" fill="none" stroke="${accentSoft}" stroke-width="2.5" stroke-linecap="round"/>`,
      `</g>`,
    ].join('');
  }
  // universal_calligraphy: Tianzige calligraphy square + HanCidian Amber Gold seal stamp
  return [
    `<g opacity="0.95" transform="translate(466, 52)">`,
    `<rect x="10" y="10" width="108" height="108" rx="14" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-width="2"/>`,
    `<line x1="64" y1="10" x2="64" y2="118" stroke="${accentSoft}" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.6"/>`,
    `<line x1="10" y1="64" x2="118" y2="64" stroke="${accentSoft}" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.6"/>`,
    `<rect x="86" y="82" width="24" height="24" rx="4" fill="#F59E0B" opacity="0.95"/>`,
    `<text x="98" y="99" text-anchor="middle" fill="#080D18" font-size="13" font-family="${SVG_FONT_FAMILY}" font-weight="700">汉</text>`,
    `</g>`,
  ].join('');
}

function renderBlindCategorySceneSvg(catKey, accent, accentSoft) {
  if (catKey !== 'universal_calligraphy') {
    return renderCategorySceneSvg(catKey, accent, accentSoft);
  }
  // Calligraphy grid with a purely geometric Amber Gold seal (ZERO Hanzi characters, prevents leaking '汉')
  return [
    `<g opacity="0.95" transform="translate(466, 52)">`,
    `<rect x="10" y="10" width="108" height="108" rx="14" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-width="2"/>`,
    `<line x1="64" y1="10" x2="64" y2="118" stroke="${accentSoft}" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.6"/>`,
    `<line x1="10" y1="64" x2="118" y2="64" stroke="${accentSoft}" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.6"/>`,
    `<circle cx="64" cy="64" r="22" fill="none" stroke="${accentSoft}" stroke-width="2" stroke-dasharray="4 3" opacity="0.75"/>`,
    `<rect x="86" y="82" width="24" height="24" rx="4" fill="#F59E0B" opacity="0.95"/>`,
    `<polygon points="98,87 104,94 98,101 92,94" fill="#080D18" opacity="0.92"/>`,
    `</g>`,
  ].join('');
}

function escapeRegExpStr(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scrubBlindClueText(text, forbiddenList) {
  let out = String(text || '')
    // Never allow any Hanzi character inside the blind clue SVG
    .replace(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]+/gu, ' ')
    .replace(/<[^>]+>/g, ' ');
  for (const token of forbiddenList) {
    const clean = String(token || '').trim();
    if (!clean) continue;
    const re = new RegExp(escapeRegExpStr(clean), 'gi');
    out = out.replace(re, ' ');
  }
  return out
    .replace(/[()（）\[\]{}]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:.·\-–—]+|[\s,;:.·\-–—]+$/g, '')
    .trim();
}

/**
 * Generates a leak-proof visual clue SVG card for the `image_guess` drill:
 * - Thematic gradient + semantic vector scene (0 Hanzi)
 * - Mystery `[?]` Tianzige tiles showing exact character length
 * - Vietnamese radical clue (meaning only, never the Hanzi radical char)
 * - Cleaned Vietnamese meaning hint
 * STRICT INVARIANT: NEVER leaks `wordObj.w`, Traditional `tr`, or `wordObj.py` inside the SVG!
 */
export function buildBlindVisualClueSvg(wordObj, breakdown) {
  const norm = normalizeWordInput(wordObj);
  const w = norm.w || '学习';
  const tr = toTraditional(w, norm.tr || '');
  const py = norm.py || synthesizePinyinForSentence(w, norm) || '';
  const hv = norm.hv || '';
  const effBreakdown = Array.isArray(breakdown) && breakdown.length > 0
    ? breakdown
    : buildEffectiveBreakdown(norm);

  const cat = classifyVisualCategory(norm, effBreakdown);
  const gradId = `blind_${hashString(`b:${w}:${cat.key}`).toString(36)}`;
  const hanziChars = Array.from(w).filter((ch) => HANZI_CHAR_RE.test(ch));
  const charCount = Math.max(1, hanziChars.length || Array.from(w).length);

  // Build strict forbidden-token list so w, tr, py, hv can never leak into SVG text
  const forbidden = [];
  if (w) forbidden.push(w);
  if (tr && tr !== w) forbidden.push(tr);
  if (py && py.length >= 2) {
    forbidden.push(py);
    const compactPy = py.replace(/\s+/g, '');
    if (compactPy && compactPy !== py && compactPy.length >= 2) forbidden.push(compactPy);
  }
  if (hv && hv.length >= 2) forbidden.push(hv);

  // Safe Vietnamese radical hint (meaning only, zero Hanzi)
  const radMeanings = [];
  const seenRadVi = new Set();
  for (const c of effBreakdown) {
    const rVi = c?.rad_vi || RADICAL_FALLBACK_GLOSS[c?.rad]?.vi || '';
    const safeRVi = scrubBlindClueText(rVi, forbidden);
    if (safeRVi && !seenRadVi.has(safeRVi.toLowerCase())) {
      seenRadVi.add(safeRVi.toLowerCase());
      radMeanings.push(safeRVi);
    }
    if (radMeanings.length >= 2) break;
  }
  const radicalClueLine = radMeanings.length > 0
    ? truncateText(`Gợi ý bộ thủ: ${radMeanings.join(' · ')}`, 44)
    : truncateText(`Nhóm chủ đề: ${cat.category_vi}`, 44);

  // Safe Vietnamese meaning clue
  const naturalVi = cleanDictGlossNatural(norm.vi) || cleanMeaningVi(norm.vi);
  const safeViClue = truncateText(
    scrubBlindClueText(naturalVi, forbidden) || 'Đoán từ tiếng Trung qua chủ đề & gợi ý',
    46,
  );
  const safeCategory = scrubBlindClueText(cat.category_vi, forbidden) || 'Từ vựng tiếng Trung';

  const catBadgeW = Math.round(Math.min(260, Math.max(120, safeCategory.length * 7.2 + 28)));
  const catBadgeCenterX = 178 + Math.round(catBadgeW / 2);

  // Draw mystery `[?]` Tianzige tiles matching exact character count (capped at 5 tiles + "+N")
  const tileCount = Math.min(5, charCount);
  const tileSize = tileCount <= 3 ? 52 : tileCount === 4 ? 46 : 40;
  const tileGap = 10;
  const tilesSvg = [];
  for (let i = 0; i < tileCount; i += 1) {
    const tx = 28 + i * (tileSize + tileGap);
    const ty = 64;
    const midX = tx + Math.round(tileSize / 2);
    const midY = ty + Math.round(tileSize / 2);
    tilesSvg.push(
      `<rect x="${tx}" y="${ty}" width="${tileSize}" height="${tileSize}" rx="10" fill="#080D18" fill-opacity="0.65" stroke="${cat.accent}" stroke-width="1.8"/>`,
      `<line x1="${midX}" y1="${ty}" x2="${midX}" y2="${ty + tileSize}" stroke="${cat.accentSoft}" stroke-opacity="0.35" stroke-dasharray="3 3"/>`,
      `<line x1="${tx}" y1="${midY}" x2="${tx + tileSize}" y2="${midY}" stroke="${cat.accentSoft}" stroke-opacity="0.35" stroke-dasharray="3 3"/>`,
      `<text x="${midX}" y="${midY + 9}" text-anchor="middle" fill="#ffffff" font-size="${tileCount <= 4 ? 26 : 22}" font-family="${SVG_FONT_FAMILY}" font-weight="700">?</text>`,
    );
  }
  const lenBadgeX = 28 + tileCount * (tileSize + tileGap) + 6;
  const lenLabel = `${charCount} ký tự`;

  let svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" width="100%" role="img" aria-label="Thẻ gợi ý trực quan đoán từ tiếng Trung">`,
    `<defs>`,
    `<linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${cat.bg1}"/>`,
    `<stop offset="100%" stop-color="${cat.bg2}"/>`,
    `</linearGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="640" height="240" rx="18" fill="url(#${gradId})"/>`,
    `<circle cx="540" cy="40" r="110" fill="${cat.accent}" fill-opacity="0.08"/>`,
    `<circle cx="80" cy="220" r="90" fill="${cat.accentSoft}" fill-opacity="0.06"/>`,
    // Top pills
    `<rect x="24" y="20" width="144" height="26" rx="13" fill="#0D9488" fill-opacity="0.32" stroke="#14B8A6" stroke-opacity="0.5"/>`,
    `<text x="96" y="37" text-anchor="middle" fill="#ffffff" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="700">Nhìn Hình Đoán Từ</text>`,
    `<rect x="178" y="20" width="${catBadgeW}" height="26" rx="13" fill="${cat.accent}" fill-opacity="0.24" stroke="${cat.accent}" stroke-opacity="0.5"/>`,
    `<text x="${catBadgeCenterX}" y="37" text-anchor="middle" fill="${cat.accentSoft}" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(safeCategory)}</text>`,
    // Mystery tiles + length badge
    tilesSvg.join(''),
    `<rect x="${Math.min(lenBadgeX, 326)}" y="77" width="90" height="26" rx="13" fill="#F59E0B" fill-opacity="0.2" stroke="#F59E0B" stroke-opacity="0.45"/>`,
    `<text x="${Math.min(lenBadgeX, 326) + 45}" y="94" text-anchor="middle" fill="${cat.accentSoft}" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="700">${escapeXml(lenLabel)}</text>`,
    // Radical clue line
    `<text x="28" y="146" fill="${cat.accentSoft}" font-size="14" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(radicalClueLine)}</text>`,
    // Meaning hint box
    `<rect x="28" y="164" width="388" height="48" rx="12" fill="#080D18" fill-opacity="0.45" stroke="#14B8A6" stroke-opacity="0.32"/>`,
    `<text x="42" y="193" fill="#f8fafc" font-size="15" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(safeViClue)}</text>`,
    // Semantic vector scene (zero Hanzi)
    renderBlindCategorySceneSvg(cat.key, cat.accent, cat.accentSoft),
    `</svg>`,
  ].join('');

  // Final fail-closed leak guard: scrub w, tr, and py (case-insensitive) inside all <text> nodes
  const leakPatterns = [];
  for (const leak of [w, tr, py]) {
    const cleanLeak = String(leak || '').trim();
    if (!cleanLeak) continue;
    const hasToneOrHanzi = HANZI_CHAR_RE.test(cleanLeak) || /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(cleanLeak);
    if (cleanLeak.length >= 2 || hasToneOrHanzi) {
      leakPatterns.push(new RegExp(escapeRegExpStr(cleanLeak), 'gi'));
      const escapedLeak = escapeXml(cleanLeak);
      if (escapedLeak !== cleanLeak) {
        leakPatterns.push(new RegExp(escapeRegExpStr(escapedLeak), 'gi'));
      }
    }
  }
  if (leakPatterns.length > 0) {
    svg = svg.replace(/(<text\b[^>]*>)([\s\S]*?)(<\/text>)/gi, (_, openTag, inner, closeTag) => {
      let safeInner = inner;
      for (let i = 0; i < leakPatterns.length; i += 1) {
        safeInner = safeInner.replace(leakPatterns[i], '•••');
      }
      return `${openTag}${safeInner}${closeTag}`;
    });
  }
  return svg;
}

export function buildVisualCard(wordObj, breakdown, existingBlindSvg = '') {
  const norm = wordObj && wordObj.w && Array.isArray(wordObj.char_breakdown) ? wordObj : normalizeWordInput(wordObj);
  const effBreakdown = Array.isArray(breakdown) && breakdown.length > 0
    ? breakdown
    : buildEffectiveBreakdown(norm);
  const w = norm.w || '学习';
  const py = norm.py || synthesizePinyinForSentence(w, norm);
  const hv = norm.hv || '';
  const shortVi = truncateText(cleanMeaningVi(norm.vi) || synthesizeStudioFallbackVi(w, hv), 48);
  const cat = classifyVisualCategory(norm, effBreakdown);
  const gradId = `g_${hashString(w).toString(36)}`;
  const heroFontSize = w.length <= 2 ? 56 : w.length === 3 ? 44 : 34;

  const catBadgeW = Math.round(Math.min(260, Math.max(110, cat.category_vi.length * 7.2 + 28)));
  const catBadgeCenterX = 170 + Math.round(catBadgeW / 2);

  // 1. Illustration SVG (640 x 240)
  const illustrationSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" width="100%" role="img" aria-label="${escapeXml(`Minh họa từ ${w}`)}">`,
    `<defs>`,
    `<linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${cat.bg1}"/>`,
    `<stop offset="100%" stop-color="${cat.bg2}"/>`,
    `</linearGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="640" height="240" rx="18" fill="url(#${gradId})"/>`,
    `<circle cx="540" cy="40" r="110" fill="${cat.accent}" fill-opacity="0.08"/>`,
    `<circle cx="80" cy="220" r="90" fill="${cat.accentSoft}" fill-opacity="0.06"/>`,
    // Top badges
    `<rect x="24" y="20" width="136" height="26" rx="13" fill="#0D9488" fill-opacity="0.32" stroke="#F59E0B" stroke-opacity="0.65"/>`,
    `<text x="92" y="37" text-anchor="middle" fill="#FCD34D" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="700">HanCidian 汉典</text>`,
    `<rect x="170" y="20" width="${catBadgeW}" height="26" rx="13" fill="${cat.accent}" fill-opacity="0.24" stroke="${cat.accent}" stroke-opacity="0.5"/>`,
    `<text x="${catBadgeCenterX}" y="37" text-anchor="middle" fill="${cat.accentSoft}" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(cat.category_vi)}</text>`,
    // Hero Hanzi + Pinyin + Hán Việt + Vietnamese gloss
    `<text x="28" y="114" fill="#ffffff" font-size="${heroFontSize}" font-family="${SVG_FONT_FAMILY}" font-weight="700">${escapeXml(w)}</text>`,
    `<text x="28" y="148" fill="${cat.accentSoft}" font-size="20" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(py)}${hv ? `  ·  ${escapeXml(hv)}` : ''}</text>`,
    `<rect x="28" y="166" width="388" height="48" rx="12" fill="#080D18" fill-opacity="0.45" stroke="#14B8A6" stroke-opacity="0.3"/>`,
    `<text x="42" y="195" fill="#f8fafc" font-size="15" font-family="${SVG_FONT_FAMILY}" font-weight="500">${escapeXml(shortVi)}</text>`,
    // Semantic vector scene on the right
    renderCategorySceneSvg(cat.key, cat.accent, cat.accentSoft),
    `</svg>`,
  ].join('');

  // 2. Structural Radical Decomposition SVG (640 x 240)
  const visibleChars = effBreakdown.slice(0, 4);
  const extraCount = Math.max(0, effBreakdown.length - 4);
  const cardCount = Math.max(1, visibleChars.length);
  const gap = 14;
  const sidePad = 24;
  const cardW = Math.floor((640 - sidePad * 2 - gap * (cardCount - 1)) / cardCount);

  const charCardsSvg = visibleChars.map((c, idx) => {
    const x = sidePad + idx * (cardW + gap);
    const y = 60;
    const h = 158;
    const idsSym = c.decomp ? Array.from(c.decomp)[0] : '';
    const idsLabel = IDS_MEANING_VI[idsSym]
      ? `${idsSym} ${IDS_MEANING_VI[idsSym]}`
      : (c.decomp || 'Độc thể / Hán tự');
    const radLabel = c.rad
      ? `Bộ ${c.rad}${c.rad_hv ? ` · ${c.rad_hv}` : ''}`
      : 'Bộ thủ chính';
    const glossLine = truncateText(
      [c.hv, c.vi].filter(Boolean).join(' · ') || c.py || 'Hán tự',
      Math.max(12, Math.floor(cardW / 8))
    );
    const cx = x + Math.floor(cardW / 2);

    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${cardW}" height="${h}" rx="14" fill="#0F172A" stroke="#23324D" stroke-width="1.5"/>`,
      // Mini Tianzige box
      `<rect x="${cx - 28}" y="${y + 12}" width="56" height="56" rx="10" fill="#080D18" stroke="#14B8A6" stroke-opacity="0.75" stroke-width="1.5"/>`,
      `<line x1="${cx}" y1="${y + 12}" x2="${cx}" y2="${y + 68}" stroke="#23324D" stroke-width="1" stroke-dasharray="3 3"/>`,
      `<line x1="${cx - 28}" y1="${y + 40}" x2="${cx + 28}" y2="${y + 40}" stroke="#23324D" stroke-width="1" stroke-dasharray="3 3"/>`,
      `<text x="${cx}" y="${y + 52}" text-anchor="middle" fill="#ffffff" font-size="34" font-family="${SVG_FONT_FAMILY}" font-weight="700">${escapeXml(c.ch)}</text>`,
      // Radical badge
      `<text x="${cx}" y="${y + 92}" text-anchor="middle" fill="#FCD34D" font-size="13" font-family="${SVG_FONT_FAMILY}" font-weight="700">${escapeXml(truncateText(radLabel, 18))}</text>`,
      // IDS decomposition
      `<text x="${cx}" y="${y + 114}" text-anchor="middle" fill="#cbd5e1" font-size="12" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(truncateText(c.decomp || idsLabel, 18))}</text>`,
      // Hán Việt + gloss
      `<text x="${cx}" y="${y + 140}" text-anchor="middle" fill="#94a3b8" font-size="11.5" font-family="${SVG_FONT_FAMILY}" font-weight="500">${escapeXml(glossLine)}</text>`,
      `</g>`,
    ].join('');
  }).join('');

  const decompSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240" width="100%" role="img" aria-label="${escapeXml(`Chiết tự bộ thủ cho ${w}`)}">`,
    `<rect x="0" y="0" width="640" height="240" rx="18" fill="#080D18"/>`,
    `<text x="24" y="34" fill="#f8fafc" font-size="16" font-family="${SVG_FONT_FAMILY}" font-weight="700">Chiết tự &amp; Bộ thủ: ${escapeXml(w)}${extraCount > 0 ? ` (+${extraCount} chữ)` : ''}</text>`,
    `<rect x="492" y="14" width="124" height="26" rx="13" fill="#0D9488" fill-opacity="0.28" stroke="#F59E0B" stroke-opacity="0.6"/>`,
    `<text x="554" y="31" text-anchor="middle" fill="#FCD34D" font-size="11.5" font-family="${SVG_FONT_FAMILY}" font-weight="700">HanCidian 汉典</text>`,
    charCardsSvg || `<text x="320" y="135" text-anchor="middle" fill="#cbd5e1" font-size="16" font-family="${SVG_FONT_FAMILY}" font-weight="600">${escapeXml(w)} (${escapeXml(py)})</text>`,
    `</svg>`,
  ].join('');

  return {
    category_vi: cat.category_vi,
    badge_text: 'HanCidian 汉典',
    illustration_svg: illustrationSvg,
    decomp_svg: decompSvg,
    blind_clue_svg: existingBlindSvg || buildBlindVisualClueSvg(norm, effBreakdown),
  };
}

function formatCommonMistakesVi(grammarGuide) {
  if (Array.isArray(grammarGuide?.common_mistakes_vi) && grammarGuide.common_mistakes_vi.length > 0) {
    return grammarGuide.common_mistakes_vi.slice();
  }
  const raw = Array.isArray(grammarGuide?.common_mistakes) ? grammarGuide.common_mistakes : [];
  return raw
    .map((m) => {
      if (!m) return '';
      if (typeof m === 'string') return m.trim();
      const parts = [];
      if (m.wrong) parts.push(`Sai: ${m.wrong}`);
      if (m.right) parts.push(`Đúng: ${m.right}`);
      if (m.why_vi) parts.push(m.why_vi);
      return parts.join(' — ').trim();
    })
    .filter(Boolean);
}

function selectMultiSenseExamples(allSenseExamples, fallbackExamples, targetCount = 10) {
  const bySense = new Map();
  for (let i = 0; i < allSenseExamples.length; i += 1) {
    const ex = allSenseExamples[i];
    const sid = Number.isFinite(ex?.sense_idx) ? ex.sense_idx : 0;
    let bucket = bySense.get(sid);
    if (!bucket) {
      bucket = [];
      bySense.set(sid, bucket);
    }
    bucket.push(ex);
  }

  const picked = [];
  const seenCn = new Set();
  const buckets = Array.from(bySense.values());
  let round = 0;
  while (picked.length < targetCount) {
    let progressed = false;
    for (let bi = 0; bi < buckets.length && picked.length < targetCount; bi += 1) {
      const ex = buckets[bi][round];
      if (!ex || !ex.cn || seenCn.has(ex.cn)) continue;
      seenCn.add(ex.cn);
      picked.push(ex);
      progressed = true;
    }
    if (!progressed) break;
    round += 1;
  }

  for (let i = 0; i < fallbackExamples.length && picked.length < targetCount; i += 1) {
    const ex = fallbackExamples[i];
    if (!ex || !ex.cn || seenCn.has(ex.cn)) continue;
    seenCn.add(ex.cn);
    picked.push(ex);
  }

  return picked;
}

function attachRealisticGrammar(wordObj, enrichedPosDefs, flatExamples, breakdown) {
  const guide = buildRealisticGrammarGuide(wordObj, enrichedPosDefs, flatExamples, { breakdown });
  const usage_notes = Array.isArray(guide?.usage_notes) ? guide.usage_notes.slice() : [];
  const common_mistakes = Array.isArray(guide?.common_mistakes) ? guide.common_mistakes.slice() : [];
  const common_mistakes_vi = formatCommonMistakesVi(guide);
  const enrichedGuide = {
    ...guide,
    usage_notes,
    common_mistakes,
    common_mistakes_vi,
  };
  return {
    grammar_guide: enrichedGuide,
    usage_notes,
    common_mistakes,
    common_mistakes_vi,
  };
}

/**
 * Builds a complete, deterministic 0ms A-Z study pack for ANY dictionary word.
 */
export function buildWordPracticePack(wordObj, options = {}) {
  const norm = normalizeWordInput(wordObj);
  const w = norm.w || '学习';
  const safeWord = { ...norm, w };
  if (!safeWord.py) {
    safeWord.py = synthesizePinyinForSentence(w, safeWord);
  }
  if (safeWord.pys.length === 0 && safeWord.py) {
    safeWord.pys = [safeWord.py];
  }

  const posInfo = detectPrimaryPos(safeWord);
  const breakdown = buildEffectiveBreakdown(safeWord);
  safeWord.char_breakdown = breakdown;

  const enrichedPosDefs = ensureTenExamplesPerSense(safeWord, safeWord.pos_defs);
  const allSenseExamples = getAllSenseExamplesFlat(enrichedPosDefs);
  const baseExamples = allSenseExamples.length < 10 ? buildExamplesForWord(safeWord, posInfo) : [];
  const examples = selectMultiSenseExamples(allSenseExamples, baseExamples, 10);

  const pool = Array.isArray(options?.samplePool) && options.samplePool.length > 0
    ? options.samplePool
    : getCombinedSamplePool();
  const mcQuizzes = buildMcQuizzesForWord(safeWord, examples, pool);
  const wordOrderPuzzles = buildWordOrderPuzzles(safeWord, examples);
  const translationDrills = buildTranslationDrills(safeWord, examples, posInfo);
  const grammarBundle = attachRealisticGrammar(
    safeWord,
    enrichedPosDefs,
    allSenseExamples.length > 0 ? allSenseExamples : examples,
    breakdown,
  );
  const visualCard = buildVisualCard(safeWord, breakdown);

  return {
    w: safeWord.w,
    py: safeWord.py,
    hv: safeWord.hv,
    vi: cleanMeaningVi(safeWord.vi) || synthesizeStudioFallbackVi(safeWord.w, safeWord.hv),
    hsk: safeWord.hsk,
    rad: safeWord.rad || breakdown[0]?.rad || '',
    pos_defs: enrichedPosDefs,
    all_sense_examples: allSenseExamples,
    examples,
    mc_quizzes: mcQuizzes,
    word_order_puzzles: wordOrderPuzzles,
    translation_drills: translationDrills,
    grammar_guide: grammarBundle.grammar_guide,
    usage_notes: grammarBundle.usage_notes,
    common_mistakes: grammarBundle.common_mistakes,
    common_mistakes_vi: grammarBundle.common_mistakes_vi,
    visual_card: visualCard,
  };
}

/**
 * v8.0.0-upgraded buildWordPracticePackV3:
 * Preserves 100% of v3/v7 procedural drills (10 MC, 10 translation, 4 word-order, 5 extra drills,
 * visual_card, related_chain) while enriching `pos_defs` (>= 10 examples per sense),
 * `all_sense_examples`, and bespoke `grammar_guide` (`usage_notes`, `common_mistakes`, `common_mistakes_vi`).
 */
export function buildWordPracticePackV3(wordObj, options = {}) {
  const basePack = _baseBuildWordPracticePackV3(wordObj, options);
  const norm = normalizeWordInput(wordObj);
  const w = basePack.w || norm.w || '学习';
  const safeWord = {
    ...norm,
    w,
    py: basePack.py || norm.py,
    pys: Array.isArray(basePack.pys) && basePack.pys.length > 0 ? basePack.pys : norm.pys,
    hv: basePack.hv || norm.hv,
    vi: basePack.vi || norm.vi,
    hsk: basePack.hsk || norm.hsk,
    rad: basePack.rad || norm.rad,
  };
  const breakdown = buildEffectiveBreakdown(safeWord);
  safeWord.char_breakdown = breakdown;

  const enrichedPosDefs = ensureTenExamplesPerSense(safeWord, safeWord.pos_defs);
  const allSenseExamples = getAllSenseExamplesFlat(enrichedPosDefs);
  const examples = Array.isArray(basePack.examples) && basePack.examples.length >= 10
    ? basePack.examples
    : selectMultiSenseExamples(allSenseExamples, basePack.examples || [], 10);

  const grammarBundle = attachRealisticGrammar(
    safeWord,
    enrichedPosDefs,
    allSenseExamples.length > 0 ? allSenseExamples : examples,
    breakdown,
  );

  return {
    ...basePack,
    pos_defs: enrichedPosDefs,
    all_sense_examples: allSenseExamples,
    examples,
    grammar_guide: grammarBundle.grammar_guide,
    usage_notes: grammarBundle.usage_notes,
    common_mistakes: grammarBundle.common_mistakes,
    common_mistakes_vi: grammarBundle.common_mistakes_vi,
  };
}

export const generateWordPracticePackV3 = buildWordPracticePackV3;

export {
  assertZeroSpoilerQuiz,
  generateRandomExerciseVariant,
  buildRelatedWordsPack,
  buildRandomCatalogDrill,
} from './procedural_exercise_engine.js';
