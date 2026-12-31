/**
 * Tier 1 (0-Token) — Procedural Exercise Engine (720,000+ Base Exercises & Infinite 0-AI Variants)
 * Pure ES Module · 0 external dependencies · Browser & Node 20+ compatible · < 2 ms/word target.
 *
 * Powers HanCidian Procedural Exercise Engine v5.0.0:
 *  - Deterministic Mulberry32 PRNG seeded per word + variant seed (`SEED #XXXX`)
 *  - 10-profile Level-2 POS Classifier covering all 72,000 dictionary entries
 *  - >= 44 combinatorial context frames x 12 Subject/Time/Place/Tone slots
 *  - Exact 10 examples + 10 distinct MC quizzes + 10 translation drills + 4 word-order puzzles
 *    + 5 new 0-AI extra drill families (true_false, matching_4x4 Jaccard<0.35, spot_error,
 *      audio_quiz, image_guess with leak-proof blind_clue_svg)
 *  - Related-word practice chain (`buildRelatedWordsPack`) & Tab 3 Random 720k Catalog Drill (`buildRandomCatalogDrill`)
 */

import {
  V3_SCHEMA_VERSION,
  POS_PROFILES,
  POS_PROFILE_META,
  PRACTICE_V3_DEFAULTS,
  QUESTIONS_PER_WORD_V7,
  TOTAL_PROCEDURAL_QUESTIONS,
  normalizeScriptMode,
} from '../core/v3_contracts.js';

export { QUESTIONS_PER_WORD_V7, TOTAL_PROCEDURAL_QUESTIONS };
import {
  cleanDictGlossNatural,
  polishExerciseSentenceVi,
} from '../core/van_phong_tu_nhien.js';
import {
  getDictionarySamplePool,
  getHsk3LevelPool,
  getIndexEntrySync,
  getRelatedWordsForWord,
  getSingleCharPinyin,
  getSingleCharsByFreqBands,
  getWordRank,
  hasDictWord,
  toSimplified,
  toTraditional,
} from './dict_engine.js';
import {
  buildBlindVisualClueSvg,
  buildVisualCard,
  generateToneDistractors,
} from './word_studio_engine.js';
import {
  ensureTenExamplesPerSense,
  getAllSenseExamplesFlat,
} from './sense_example_engine.js';
import {
  buildRealisticGrammarGuide,
} from './grammar_realism_engine.js';

const HANZI_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const CJK_EXT_A_RE = /[\u3400-\u4DBF]/;
const PUNCT_STRIP_RE = /[，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,\.!?;:'"\s]/g;
const CLAUSE_SPLIT_RE = /[，。！？、；：""''「」『』《》〈〉（）()【】\[\]—…·,\.!?;:'"]+/;
const LT_TAG_RE = /\b(?:LT|CL)\s*:[^;,.()]+/gi;
const ARCHAIC_RE = /^(?:biến thể|chữ cũ|dị thể|cách viết(?:\s+cũ|\s+khác)?|viết tắt|xem(?:\s+thêm)?|tham khảo|cũng viết là)/i;
const SURNAME_RE = /(?:(?<!\p{L})(?:họ người|tên họ|họ Trung Quốc)(?!\p{L})|^họ\s*(?:\(|[A-ZÀ-Ỹ]))/u;
const GEO_EXCLUDE_RE = /(?<!\p{L})(?:lừa đảo|lảo đảo|đảo ngược|đảo lộn|đảo chiều)(?!\p{L})/iu;
const GEO_VI_RE = /(?:(?<!\p{L})(?:tỉnh|thành phố|huyện|quận|kinh đô|thủ đô|khu tự trị|địa danh|bán đảo|eo biển|châu lục|quốc gia|vùng đất|tập đoàn|thương hiệu)(?!\p{L})|^(?:Alibaba|Trung Quốc|Bắc Kinh|Thượng Hải|Hàng Châu|Quảng Châu|Thâm Quyến|Đài Loan|Hồng Kông)(?!\p{L}))/iu;
const GEO_CHAR_SUFFIX_RE = /[省市县区江河湖海山岛洲国京州港湾镇村]$/;
const FUNCTION_VI_RE = /^(?:nhưng|tuy nhiên|bởi vì|vì vậy|cho nên|nếu|mặc dù|dù|càng|đã|đang|sẽ|vẫn|đều|rất|quá|không|chưa|chỉ|bị|được|của|ở|tại|từ|đến|cho|với|và|hoặc|này|kia|đó|nào|ai|gì|sao|thế nào|bên trong|bên ngoài|trên|dưới|trước|sau|lấy|dĩ)(?!\p{L})/iu;
const VERB_VI_RE = /^(?:làm|đi|đến|nói|viết|đọc|nghe|nhìn|xem|mua|bán|giao|gửi|nhận|thu mua|báo giá|đặt|may|khâu|học|dạy|ăn|uống|chạy|bay|mở|đóng|tìm|chọn|kiểm tra|xác nhận|giải quyết|phát triển|sử dụng|thực hiện|tạo|xây|chuyển|đổi|mang|đưa|lấy|giữ|bắt|nối|giúp|hỗ trợ|yêu|thích|nghĩ|biết|hiểu|nhớ|quên|hỏi|trả lời|thông quan|vận chuyển|chào|cảm ơn|xin|mời|chờ|đợi|ngồi|đứng|nằm|ngủ|chơi|tập|luyện|rửa|nấu|cắt|dán|đánh|đẩy|kéo|ném|bấm|nhấn|tải|lưu|xóa|sửa|cập nhật|tăng|giảm|so sánh|phân tích|đánh giá|lừa|lắc|rung|quay|xoay|trượt|rơi|đổ|vỡ|gãy|phải|nên|nợ|trở thành|bắt đầu|kết thúc|tiếp tục|hoàn thành|chuẩn bị|tham gia|tổ chức|quản lý|bảo vệ|chia sẻ|giới thiệu|giải thích)(?!\p{L})/iu;
const ADJ_VI_RE = /^(?:đẹp|xấu|tốt|tệ|lớn|to|nhỏ|bé|cao|thấp|dài|ngắn|nhanh|chậm|nóng|lạnh|ấm|mát|mới|cũ|già|trẻ|sáng|tối|rộng|hẹp|sâu|nông|nặng|nhẹ|cứng|mềm|khô|ướt|sạch|bẩn|rẻ|đắt|giàu|nghèo|khó|dễ|quan trọng|thuận tiện|tiện lợi|an toàn|nguy hiểm|vui|buồn|giận|sợ|mệt|khỏe|yếu|mạnh|đúng|sai|thật|giả|rõ ràng|đơn giản|phức tạp|tự nhiên|chính xác|hiệu quả|bền|chắc|ngon|dở|ngọt|đắng|cay|mặn|chua|thơm|hôi|trắng|đen|đỏ|xanh|vàng|hồng|tím|xám|nâu|yên tĩnh|ồn ào|bận|rảnh|đông|vắng|đầy|rỗng|sẵn sàng|thân thiện|lịch sự|nghiêm túc|cẩn thận|thông minh|chăm chỉ|lười|kiên nhẫn|tự tin|lo lắng|hài lòng|thất vọng|ngạc nhiên|quen thuộc|lạ|đặc biệt|bình thường|phổ biến|hiếm|quý|ven biển|giáp biển|cổ điển|hiện đại|chuyên nghiệp)(?!\p{L})/iu;
const PLACEHOLDER_VI_RE = /^(?:từ\s+vựng\s+tiếng\s+trung|từ\s+tiếng\s+trung|từ\s+vựng|từ\s+mới)$/i;
const ABSTRACT_VI_RE = /(?<!\p{L})(?:ảnh hưởng|tác động|thái độ|quan hệ|mối quan hệ|kinh nghiệm|văn hóa|thói quen|môi trường|kế hoạch|chất lượng|giá cả|hiệu suất|trách nhiệm|ấn tượng|chi tiết|thời gian|vấn đề|phương pháp|ý kiến|cơ hội|áp lực|mục đích|lý do|nguyên tắc|xu hướng|tiêu chuẩn|rủi ro|uy tín|thương hiệu|chiến lược|đồng thuận|lợi nhuận|chi phí|năng lực|tinh thần|cảm xúc|tình cảm|suy nghĩ|quy luật|cơ chế|cục diện|kiến thức|thông tin|dịch vụ|quy trình|ý nghĩa|nội dung|tình hình|trạng thái|kết quả|nguyên nhân|điều kiện|tiêu chí|phong cách|tín nhiệm|niềm tin|sự nghiệp|tương lai|quá khứ|hiện tại|khái niệm|lý thuyết|học thuật|giá trị|vai trò|chức năng|mục tiêu|kỷ luật|quy định|chính sách|pháp luật)(?!\p{L})/iu;
const PERSON_ROLE_VI_RE = /(?<!\p{L})(?:sinh viên|học sinh|giáo viên|thầy giáo|cô giáo|thầy cô|giảng viên|bác sĩ|y tá|nhân viên|quản lý|giám đốc|nhà cung cấp|khách hàng|người bạn|bạn bè|bạn học|đồng nghiệp|kỹ sư|tài xế|du khách|thợ may|thợ|chủ tiệm|ông chủ|bà chủ|người trẻ|giới trẻ|đối tác|lãnh đạo|chuyên gia|tác giả|diễn viên|ca sĩ|vận động viên|luật sư|kế toán|phiên dịch|cư dân|người dân|nhà văn|nhà khoa học|bố|mẹ|cha|anh trai|chị gái|em trai|em gái|ông nội|bà nội|con trai|con gái|trẻ em|em bé|người lớn|người già|phụ nữ|đàn ông|thanh niên|thiếu niên|phóng viên|đầu bếp|nông dân|công nhân|cảnh sát|học viên|ứng viên)(?!\p{L})/iu;
const PLACE_ORG_VI_RE = /(?<!\p{L})(?:thư viện|bệnh viện|trường học|đại học|công ty|nhà máy|công xưởng|nhà xưởng|cửa hàng|cửa tiệm|nhà hàng|quán ăn|quán trà|quán cà phê|sân bay|khách sạn|căn phòng|phòng họp|phòng học|văn phòng|ngân hàng|siêu thị|công viên|thành phố|thị trấn|cổ trấn|lớp học|nhà ga|bến xe|bảo tàng|rạp chiếu phim|khu chợ|chợ|tòa nhà|chung cư|cây cầu|con đường|khu phố|vườn hoa|nhà kho|kho hàng|hiệu sách|tiệm thuốc|trạm|sân vận động|quảng trường|ký túc xá|phòng khám)(?!\p{L})/iu;
const FOOD_DRINK_VI_RE = /(?<!\p{L})(?:quả táo|trái cây|hoa quả|cơm|phở|bún|mì|bánh|cà phê|sữa|trà sữa|nước trà|trà|lẩu|món ăn|ẩm thực|điểm tâm|dimsum|dầu mè|hoa tiêu|bánh trôi|bia|rượu|nước ngọt|nước ép|thịt|cá biển|tôm|trứng|rau|củ|đậu phụ|súp|canh|cháo|kẹo|đường|muối|giấm|tương|món ngon|đồ uống|thức uống|đồ ăn|thức ăn|trái cam|quả chuối|dưa hấu|nho)(?!\p{L})/iu;
const BODY_HEALTH_VI_RE = /(?<!\p{L})(?:bụng|dạ dày|đôi mắt|con mắt|cơ thể|sức khỏe|bàn tay|bàn chân|ngón tay|cánh tay|cái đầu|khuôn mặt|trái tim|lá phổi|làn da|hàm răng|mái tóc|đôi tai|cái mũi|cái miệng|đôi môi|bờ vai|tấm lưng|cổ họng|xương khớp|máu)(?!\p{L})/iu;
const GOODS_OBJECT_VI_RE = /(?<!\p{L})(?:hàng mẫu|mẫu thử|sản phẩm|lô hàng|kiện hàng|hàng hóa|máy tính|điện thoại|quần áo|áo khoác|váy|giày|mũ|túi xách|đồng hồ|tờ báo|quyển sách|cuốn sách|từ điển|sổ tay|vali|hành lý|hộ chiếu|bản đồ|hóa đơn|bảng báo giá|báo giá|hợp đồng|đơn hàng|danh thiếp|quà tặng|đèn lồng|bao bì|hồ sơ|tài liệu|chiếc bàn|cái ghế|giường|tủ|xe đạp|xe buýt|ô tô|xe tải|tàu điện|máy bay|cây bút|tờ giấy|cái cốc|cái bát|cái hộp|thùng hàng|thiết bị|dụng cụ|máy móc|vải vóc|chìa khóa|kính mắt|chiếc ô|cái đèn)(?!\p{L})/iu;
const CONCRETE_VI_RE = /(?<!\p{L})(?:người|bạn|thầy|cô|bác sĩ|sinh viên|học sinh|nhà cung cấp|khách hàng|công ty|nhà máy|cửa hàng|bụng|tay|chân|đầu|mắt|tim|áo|quần|giày|mũ|bàn|ghế|giường|nhà|phòng|cửa|xe|tàu|máy bay|điện thoại|máy tính|sách|bút|giấy|hàng|mẫu|sản phẩm|bảng báo giá|trà|cà phê|cơm|phở|bánh|nước|cây|hoa|quả|cá|thịt|chó|mèo|chim|núi|sông|biển|đường|cầu|tiền|học phí|kẽ hở|đường may|túi|hộp|thùng|vải|da|gỗ|đá|sắt|vàng|bạc|thuốc|món ăn|đồ uống|dụng cụ|thiết bị|tài liệu|hồ sơ|hợp đồng|hóa đơn|kiện hàng|lô hàng|thư viện|trường học|bệnh viện)(?!\p{L})/iu;
const VERB_RADICALS = new Set(['手', '扌', '辶', '走', '足', '言', '讠', '欠', '攵', '彳', '力', '刀', '刂', '打']);
const CONCRETE_RADICALS = new Set([
  '木', '水', '火', '土', '金', '石', '山', '肉', '月', '目', '耳', '身', '衣', '糸', '食', '米',
  '鱼', '鸟', '马', '牛', '犬', '虫', '草', '艹', '竹', '车', '舟', '门', '户', '广', '宀', '瓦',
  '皿', '玉', '贝', '革', '骨', '羽', '角', '雨', '日', '风', '巾', '禾', '瓜', '豆', '麦', '齿',
]);
const CONCRETE_MW_SET = new Set([
  '个', '位', '条', '张', '件', '本', '座', '只', '辆', '架', '艘', '棵', '朵', '把', '杯', '碗',
  '盘', '瓶', '箱', '袋', '双', '套', '台', '部', '家', '间', '栋', '匹', '头', '尾', '颗', '粒',
  '块', '片', '根', '支', '枝', '道', '批', '份',
]);

const VI_STOPWORDS = new Set([
  'của', 'và', 'hoặc', 'là', 'một', 'cái', 'sự', 'việc', 'có', 'được', 'bị', 'cho', 'trong', 'với', 'để', 'từ', 'khi', 'rất',
]);

const SENTENCE_PARTICLE_PINYIN = {
  '的': 'de', '了': 'le', '着': 'zhe', '吗': 'ma', '呢': 'ne',
  '吧': 'ba', '们': 'men', '啊': 'a', '呀': 'ya', '过': 'guò',
  '和': 'hé', '还': 'hái', '都': 'dōu',
};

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

const COMMON_MEASURE_WORDS = [
  { w: '个', py: 'gè' }, { w: '位', py: 'wèi' }, { w: '条', py: 'tiáo' }, { w: '张', py: 'zhāng' },
  { w: '件', py: 'jiàn' }, { w: '份', py: 'fèn' }, { w: '批', py: 'pī' }, { w: '家', py: 'jiā' },
  { w: '种', py: 'zhǒng' }, { w: '本', py: 'běn' }, { w: '座', py: 'zuò' }, { w: '道', py: 'dào' },
  { w: '段', py: 'duàn' }, { w: '只', py: 'zhī' }, { w: '次', py: 'cì' }, { w: '杯', py: 'bēi' },
];

// Comprehensive Kangxi Semantic Radical Table (51+ core semantic radicals + Traditional/variant aliases)
const KANGXI_RADICAL_SEMANTICS = Object.freeze({
  '鱼': 'thủy sản, loài cá',
  '鸟': 'loài chim, gia cầm',
  '虫': 'côn trùng, sinh vật nhỏ',
  '木': 'cây cối, vật liệu gỗ',
  '水': 'nước, sông hồ, chất lỏng',
  '火': 'lửa, nhiệt độ, đun nấu',
  '土': 'đất đai, địa hình, xây dựng',
  '金': 'kim loại, khí cụ sắc nhọn',
  '心': 'tâm lý, cảm xúc, suy nghĩ',
  '手': 'động tác tay, thao tác',
  '口': 'miệng, phát âm, giao tiếp',
  '言': 'ngôn ngữ, lời nói, văn tự',
  '足': 'bàn chân, bước chạy, vận động',
  '目': 'đôi mắt, thị giác, quan sát',
  '月': 'mặt trăng, thời gian, ánh sáng',
  '肉': 'cơ thể, bộ phận sinh học',
  '日': 'mặt trời, ngày giờ, ánh nắng',
  '草': 'thực vật, cỏ cây, hoa lá',
  '竹': 'tre nứa, đồ đan lát, văn cụ',
  '丝': 'sợi tơ, dệt may, liên kết',
  '衣': 'trang phục, vải vóc, may mặc',
  '食': 'ẩm thực, lương thực, ăn uống',
  '车': 'xe cộ, phương tiện lăn bánh',
  '马': 'loài ngựa, di chuyển nhanh',
  '门': 'cửa nẻo, lối vào, đóng mở',
  '雨': 'thời tiết, mưa sương, khí tượng',
  '石': 'đá tảng, khoáng vật cứng',
  '山': 'núi non, địa hình cao',
  '女': 'phụ nữ, quan hệ gia tộc',
  '人': 'con người, nhân vật, hành vi',
  '广': 'mái che, công trình, nhà xưởng',
  '病': 'bệnh lý, triệu chứng, y tế',
  '玉': 'ngọc quý, châu báu, đá quý',
  '贝': 'tiền bạc, tài sản, giao dịch',
  '页': 'phần đầu, khuôn mặt, trang giấy',
  '走': 'bước đi nhanh, di chuyển',
  '辶': 'hành trình, đường đi, chuyển dịch',
  '禾': 'lúa má, ngũ cốc, nông nghiệp',
  '米': 'hạt gạo, lương thực tinh bột',
  '犬': 'loài thú, động vật bốn chân',
  '牛': 'gia súc lớn, trâu bò',
  '羊': 'dê cừu, điềm lành',
  '舟': 'thuyền bè, đường thủy',
  '刀': 'dao kéo, cắt gọt, chia tách',
  '力': 'sức mạnh, nỗ lực, lao động',
  '示': 'lễ nghi, tín ngưỡng, phúc lành',
  '皿': 'chén bát, đồ đựng gia dụng',
  '羽': 'lông cánh, bay lượn',
  '革': 'da thuộc, chế tác, đổi mới',
  '鬼': 'thần bí, linh hồn, siêu nhiên',
  '骨': 'xương cốt, khung thể chất',
  '角': 'sừng thú, góc cạnh',
  '耳': 'đôi tai, thính giác',
  '身': 'thân thể, dáng vóc',
  '齿': 'hàm răng, tuổi tác',
  '风': 'gió trời, phong thái',
  '见': 'nhìn ngắm, gặp gỡ, nhận thức',
  '田': 'ruộng đồng, canh tác',
  '穴': 'hang động, không gian rỗng',
  '宀': 'mái nhà, nơi cư trú',
  '巾': 'khăn vải, dải lụa',
  '弓': 'cung tên, lực kéo căng',
  '酉': 'rượu ủ, bình chum, lên men',
  '阜': 'gò đất, sườn dốc, địa thế',
});

const KANGXI_RADICAL_KEYS = Object.freeze(Object.keys(KANGXI_RADICAL_SEMANTICS));

const RADICAL_ALIAS_MAP = Object.freeze({
  '魚': '鱼', '鳥': '鸟', '氵': '水', '灬': '火', '钅': '金', '忄': '心', '扌': '手',
  '讠': '言', '艹': '草', '艸': '草', '糸': '丝', '纟': '丝', '衤': '衣', '饣': '食',
  '車': '车', '馬': '马', '門': '门', '亻': '人', '疒': '病', '王': '玉', '貝': '贝',
  '頁': '页', '辵': '辶', '犭': '犬', '刂': '刀', '礻': '示', '⺼': '肉', '齒': '齿',
  '風': '风', '見': '见', '阝': '阜',
});

// High-purity Unicode Kangxi radical ranges inside U+4E00..U+9FFF (fallback when wordObj.rad is omitted)
const UNICODE_RADICAL_RANGES = Object.freeze([
  [0x4EBA, 0x513E, '人'], [0x5200, 0x529A, '刀'], [0x529B, 0x52F9, '力'],
  [0x53E3, 0x56D6, '口'], [0x571F, 0x58EA, '土'], [0x5973, 0x5B4F, '女'],
  [0x5B80, 0x5BF7, '宀'], [0x5C71, 0x5DD9, '山'], [0x5DFE, 0x5E71, '巾'],
  [0x5E7F, 0x5EF3, '广'], [0x5F13, 0x5F4F, '弓'], [0x5FC3, 0x6207, '心'],
  [0x624B, 0x652E, '手'], [0x65E5, 0x66EF, '日'], [0x6708, 0x6727, '月'],
  [0x6728, 0x6B1F, '木'], [0x6C34, 0x706A, '水'], [0x706B, 0x7229, '火'],
  [0x725B, 0x72AB, '牛'], [0x72AC, 0x7383, '犬'], [0x7389, 0x74DB, '玉'],
  [0x7530, 0x758A, '田'], [0x7592, 0x7675, '病'], [0x76BF, 0x76ED, '皿'],
  [0x76EE, 0x77DA, '目'], [0x77F3, 0x7939, '石'], [0x793A, 0x79B7, '示'],
  [0x79BE, 0x7A73, '禾'], [0x7A74, 0x7ACA, '穴'], [0x7AF9, 0x7C72, '竹'],
  [0x7C73, 0x7CF7, '米'], [0x7CF8, 0x7F35, '丝'], [0x7F8A, 0x7FBC, '羊'],
  [0x7FBD, 0x7FF9, '羽'], [0x8033, 0x807E, '耳'], [0x8089, 0x81E2, '肉'],
  [0x821F, 0x826D, '舟'], [0x8278, 0x864C, '草'], [0x866B, 0x883F, '虫'],
  [0x8863, 0x897E, '衣'], [0x898B, 0x89D1, '见'], [0x89D2, 0x89FF, '角'],
  [0x8A00, 0x8C36, '言'], [0x8C9D, 0x8D63, '贝'], [0x8D70, 0x8DB2, '走'],
  [0x8DB3, 0x8EAA, '足'], [0x8EAB, 0x8EC3, '身'], [0x8ECA, 0x8F9B, '车'],
  [0x8FB5, 0x9090, '辶'], [0x9149, 0x91C5, '酉'], [0x91D1, 0x9576, '金'],
  [0x9580, 0x961B, '门'], [0x961C, 0x96B8, '阜'], [0x96E8, 0x9750, '雨'],
  [0x9769, 0x97C6, '革'], [0x9801, 0x98A7, '页'], [0x98A8, 0x98DA, '风'],
  [0x98DF, 0x9995, '食'], [0x99AC, 0x9AA7, '马'], [0x9AA8, 0x9AD7, '骨'],
  [0x9B3C, 0x9B59, '鬼'], [0x9B5A, 0x9CE4, '鱼'], [0x9CE5, 0x9E74, '鸟'],
  [0x9F52, 0x9F8C, '齿'],
]);

const POS_CONTEXT_ROLE_DESCRIPTIONS = Object.freeze({
  [POS_PROFILES.NOUN_CONCRETE]: 'Làm chủ ngữ hoặc tân ngữ chỉ sự vật cụ thể, thường đi sau cụm số từ và lượng từ',
  [POS_PROFILES.NOUN_ABSTRACT]: 'Làm chủ ngữ hoặc tân ngữ chỉ khái niệm, vấn đề hoặc phạm trù trừu tượng trong câu',
  [POS_PROFILES.VERB_ACTION]: 'Làm vị ngữ biểu thị hành động hoặc quá trình, có thể mang bổ ngữ kết quả và tân ngữ',
  [POS_PROFILES.ADJ_STATE]: 'Làm vị ngữ hoặc định ngữ miêu tả tính chất, thường đứng sau phó từ chỉ mức độ',
  [POS_PROFILES.MEASURE_WORD]: 'Đứng giữa số từ hoặc đại từ chỉ thị và danh từ để xác định đơn vị đếm',
  [POS_PROFILES.IDIOM_4CHAR]: 'Cụm cố định bốn chữ dùng trọn vẹn như một khối ngữ nghĩa để khái quát tình huống',
  [POS_PROFILES.FUNCTION_WORD]: 'Từ chức năng dùng để liên kết vế câu, điều chỉnh sắc thái hoặc quan hệ ngữ pháp',
  [POS_PROFILES.PROPER_SURNAME]: 'Danh từ riêng chỉ dòng họ, thường đặt ngay trước danh xưng nghề nghiệp hoặc xưng hô',
  [POS_PROFILES.PROPER_GEO_NAME]: 'Danh từ riêng chỉ địa danh, tổ chức hoặc thương hiệu, thường đi sau giới từ nơi chốn',
  [POS_PROFILES.SEE_ALSO_ARCHAIC]: 'Chữ dị thể hoặc chữ cổ dùng đối chiếu văn bản xưa, hiếm gặp trong văn nói hiện đại',
});

const FALLBACK_SINGLE_CHARS = Object.freeze(
  Array.from('山水木火土金日月星风云雨石田禾米竹草花茶书车马门船桥灯雪衣食手口目心足耳发头年时分点人友师客商价货品事意情理法度道学问听读写作走跑开关进出高低长短快慢新老轻重冷暖早晚'),
);

const MAX_COMPOUND_DISTRACTOR_ATTEMPTS = 24;

function wrapPy(py, withParens = false) {
  const s = String(py || '').trim();
  if (!s) return '';
  return withParens ? `{{py:(${s})}}` : `{{py:${s}}}`;
}

function normalizeCanonicalRadical(rad) {
  const r = String(rad || '').trim();
  if (!r) return '';
  const canonical = RADICAL_ALIAS_MAP[r] || r;
  return KANGXI_RADICAL_SEMANTICS[canonical] ? canonical : '';
}

function lookupUnicodeRadical(ch) {
  if (!ch) return '';
  const cp = ch.codePointAt(0);
  if (!cp || cp < 0x4EBA || cp > 0x9F8C) return '';
  let lo = 0;
  let hi = UNICODE_RADICAL_RANGES.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end, rad] = UNICODE_RADICAL_RANGES[mid];
    if (cp < start) hi = mid - 1;
    else if (cp > end) lo = mid + 1;
    else return rad;
  }
  return '';
}

function resolveSemanticRadical(wordObj) {
  const direct = normalizeCanonicalRadical(wordObj?.rad);
  if (direct) return direct;
  const fromBreakdown = normalizeCanonicalRadical(wordObj?.char_breakdown?.[0]?.rad);
  if (fromBreakdown) return fromBreakdown;
  const chars = Array.from(String(wordObj?.w || '')).filter((c) => HANZI_CHAR_RE.test(c));
  if (chars.length === 1) {
    return lookupUnicodeRadical(chars[0]);
  }
  return '';
}

function redactTargetInHint(text, w, tr) {
  let out = String(text || '');
  if (w && out.includes(w)) {
    out = out.split(w).join('___');
  }
  if (tr && tr !== w && out.includes(tr)) {
    out = out.split(tr).join('___');
  }
  return out;
}

const ORTHOGONAL_MATCH_BACKUPS = [
  { w: '山', py: 'shān', hv: 'SƠN', vi: 'ngọn núi' },
  { w: '茶', py: 'chá', hv: 'TRÀ', vi: 'nước trà xanh' },
  { w: '桥', py: 'qiáo', hv: 'KIỀU', vi: 'cây cầu bắc sông' },
  { w: '书', py: 'shū', hv: 'THƯ', vi: 'quyển sách giấy' },
  { w: '雨', py: 'yǔ', hv: 'VŨ', vi: 'cơn mưa rào' },
  { w: '船', py: 'chuán', hv: 'THUYỀN', vi: 'con thuyền gỗ' },
  { w: '灯', py: 'dēng', hv: 'ĐĂNG', vi: 'ngọn đèn chiếu sáng' },
  { w: '雪', py: 'xuě', hv: 'TUYẾT', vi: 'bông tuyết trắng' },
  { w: '鱼', py: 'yú', hv: 'NGƯ', vi: 'con cá dưới hồ' },
  { w: '花', py: 'huā', hv: 'HOA', vi: 'bông hoa tươi' },
  { w: '钟', py: 'zhōng', hv: 'CHUNG', vi: 'chiếc đồng hồ treo tường' },
  { w: '车', py: 'chē', hv: 'XA', vi: 'chiếc xe chạy đường bộ' },
];

const BUILTIN_FALLBACK_POOL = [
  { w: '时间', py: 'shíjiān', hv: 'THỜI GIAN', vi: 'thời gian, thì giờ' },
  { w: '朋友', py: 'péngyou', hv: 'BẰNG HỮU', vi: 'bạn bè, người bạn' },
  { w: '学习', py: 'xuéxí', hv: 'HỌC TẬP', vi: 'học tập, nghiên cứu' },
  { w: '文化', py: 'wénhuà', hv: 'VĂN HÓA', vi: 'văn hóa, văn minh' },
  { w: '工作', py: 'gōngzuò', hv: 'CÔNG TÁC', vi: 'công việc, làm việc' },
  { w: '方便', py: 'fāngbiàn', hv: 'PHƯƠNG TIỆN', vi: 'thuận tiện, tiện lợi' },
  { w: '喜欢', py: 'xǐhuan', hv: 'HỈ HOAN', vi: 'yêu thích, quý mến' },
  { w: '习惯', py: 'xíguàn', hv: 'TẬP QUÁN', vi: 'thói quen, tập quán' },
  { w: '采购', py: 'cǎigòu', hv: 'THÁI CẤU', vi: 'thu mua hàng sỉ' },
  { w: '报价', py: 'bàojià', hv: 'BÁO GIÁ', vi: 'báo giá, mức giá chào' },
  { w: '样品', py: 'yàngpǐn', hv: 'DẠNG PHẨM', vi: 'hàng mẫu kiểm tra' },
  { w: '发货', py: 'fāhuò', hv: 'PHÁT HÓA', vi: 'xuất kho giao hàng' },
  { w: '物流', py: 'wùliú', hv: 'VẬT LƯU', vi: 'vận chuyển, kho vận' },
  { w: '清关', py: 'qīngguān', hv: 'THANH QUAN', vi: 'thủ tục thông quan' },
  { w: '环境', py: 'huánjìng', hv: 'HOÀN CẢNH', vi: 'môi trường sống' },
  { w: '经验', py: 'jīngyàn', hv: 'KINH NGHIỆM', vi: 'kinh nghiệm thực tế' },
  { w: '影响', py: 'yǐngxiǎng', hv: 'ẢNH HƯỞNG', vi: 'ảnh hưởng, tác động' },
  { w: '解决', py: 'jiějué', hv: 'GIẢI QUYẾT', vi: 'giải quyết vấn đề' },
  { w: '供应商', py: 'gōngyìngshāng', hv: 'CUNG ỨNG THƯƠNG', vi: 'nhà cung cấp hàng hóa' },
  { w: '图书馆', py: 'túshūguǎn', hv: 'ĐỒ THƯ QUÁN', vi: 'thư viện đọc sách' },
  { w: '咖啡馆', py: 'kāfēiguǎn', hv: 'CA PHÊ QUÁN', vi: 'quán cà phê' },
  { w: '大学生', py: 'dàxuéshēng', hv: 'ĐẠI HỌC SINH', vi: 'sinh viên đại học' },
  { w: '跨境电商', py: 'kuàjìng diànshāng', hv: 'KHÓA CẢNH ĐIỆN THƯƠNG', vi: 'thương mại điện tử xuyên biên giới' },
  { w: '电子商务', py: 'diànzǐ shāngwù', hv: 'ĐIỆN TỬ THƯƠNG VỤ', vi: 'thương mại điện tử' },
  ...ORTHOGONAL_MATCH_BACKUPS,
];

const COMMON_UNIT_SET = new Set([
  '越来越', '没办法', '没关系', '为什么', '怎么样', '不知道', '差不多', '一次性', '供应商', '办公室', '图书馆', '阿里巴巴',
  '我们', '你们', '他们', '她们', '大家', '自己', '这个', '那个', '这些', '那些', '什么', '怎么', '今天', '明天', '昨天',
  '现在', '最近', '每天', '以后', '以前', '之前', '之后', '时候', '时间', '已经', '正在', '经常', '常常', '非常', '特别',
  '有点', '一点', '一起', '一直', '一定', '可以', '能够', '应该', '必须', '需要', '希望', '觉得', '知道', '认为', '喜欢',
  '帮助', '准备', '开始', '完成', '继续', '因为', '所以', '虽然', '但是', '如果', '只要', '不仅', '而且', '或者', '还有',
  '很多', '许多', '容易', '重要', '方便', '问题', '工作', '生活', '学习', '朋友', '老师', '医生', '公司', '中国', '汉语',
  '中文', '日常', '交流', '质量', '产品', '价格', '客户', '手机', '电脑', '衣服', '地方', '方面', '一下', '东西', '起来',
  '出来', '进去', '过来', '过去', '关于', '通过', '按照', '为了', '认真', '仔细', '顺利', '计划', '安排', '确认', '检查',
  '决定', '发现', '了解', '记住', '使用', '提到', '形容', '运用', '适合', '擅长', '佩服', '同意', '放心', '好看', '实用',
  '坚持', '影响', '发展', '保护', '养成', '保持', '对比', '选择', '减少', '增加', '同事', '团队', '经理', '会议', '课堂',
  '市场', '工厂', '网络', '上午', '下午', '晚上', '周末', '刚才', '马上', '终于', '突然', '慢慢', '及时', '提前', '详细',
  '清晰', '满意', '不错', '合理', '成语', '量词', '姓氏', '资料', '地图', '古籍', '写法', '现代', '口语', '书面', '表达',
  '句子', '词语', '意思', '语境', '例句', '复习', '练习', '笔记', '生词', '货源', '订单', '合作', '报价', '发货', '清关',
]);

// 12 Subject / Time / Place combinatorial slots
const SUBJECT_SLOTS = [
  { cn: '我', py: 'wǒ', vi: 'tôi' },
  { cn: '我们', py: 'wǒmen', vi: 'chúng tôi' },
  { cn: '你', py: 'nǐ', vi: 'bạn' },
  { cn: '他', py: 'tā', vi: 'anh ấy' },
  { cn: '她', py: 'tā', vi: 'cô ấy' },
  { cn: '大家', py: 'dàjiā', vi: 'mọi người' },
  { cn: '老师', py: 'lǎoshī', vi: 'thầy giáo' },
  { cn: '同事', py: 'tóngshì', vi: 'đồng nghiệp' },
  { cn: '客户', py: 'kèhù', vi: 'khách hàng' },
  { cn: '团队', py: 'tuánduì', vi: 'nhóm chúng tôi' },
  { cn: '朋友', py: 'péngyou', vi: 'bạn tôi' },
  { cn: '经理', py: 'jīnglǐ', vi: 'quản lý' },
];

// Tense-safe Time Slots & Idiomatic Place/Context Slots (0 tense clash, 0 unnatural "在工作里")
const PAST_TIME_SLOTS = [
  { cn: '昨天', py: 'zuótiān', vi: 'hôm qua' },
  { cn: '刚才', py: 'gāngcái', vi: 'vừa nãy' },
  { cn: '今天上午', py: 'jīntiān shàngwǔ', vi: 'sáng nay' },
  { cn: '前天', py: 'qiántiān', vi: 'hôm kia' },
  { cn: '上周', py: 'shàngzhōu', vi: 'tuần trước' },
  { cn: '昨天下午', py: 'zuótiān xiàwǔ', vi: 'chiều hôm qua' },
];

const HABIT_TIME_SLOTS = [
  { cn: '平时', py: 'píngshí', vi: 'bình thường' },
  { cn: '每天', py: 'měitiān', vi: 'mỗi ngày' },
  { cn: '最近', py: 'zuìjìn', vi: 'gần đây' },
  { cn: '这周', py: 'zhè zhōu', vi: 'tuần này' },
  { cn: '周末', py: 'zhōumò', vi: 'cuối tuần' },
  { cn: '现在', py: 'xiànzài', vi: 'hiện tại' },
];

const FUTURE_TIME_SLOTS = [
  { cn: '明天', py: 'míngtiān', vi: 'ngày mai' },
  { cn: '明天下午', py: 'míngtiān xiàwǔ', vi: 'chiều mai' },
  { cn: '下周', py: 'xiàzhōu', vi: 'tuần tới' },
  { cn: '这个周末', py: 'zhège zhōumò', vi: 'cuối tuần này' },
  { cn: '今天下午', py: 'jīntiān xiàwǔ', vi: 'chiều nay' },
  { cn: '下个月', py: 'xià gè yuè', vi: 'tháng tới' },
];

const TIME_SLOTS = [
  ...PAST_TIME_SLOTS,
  ...HABIT_TIME_SLOTS,
];

const PHYSICAL_PLACE_SLOTS = [
  { cn: '在公司', py: 'zài gōngsī', vi: 'ở công ty' },
  { cn: '在办公室', py: 'zài bàngōngshì', vi: 'trong văn phòng' },
  { cn: '在教室里', py: 'zài jiàoshì lǐ', vi: 'trong lớp học' },
  { cn: '在图书馆', py: 'zài túshūguǎn', vi: 'ở thư viện' },
  { cn: '在家里', py: 'zài jiā lǐ', vi: 'ở nhà' },
  { cn: '在会议室', py: 'zài huìyìshì', vi: 'trong phòng họp' },
  { cn: '在学校里', py: 'zài xuéxiào lǐ', vi: 'ở trường' },
  { cn: '在工厂里', py: 'zài gōngchǎng lǐ', vi: 'tại nhà máy' },
];

const CONTEXT_PLACE_SLOTS = [
  { cn: '在工作中', py: 'zài gōngzuò zhōng', vi: 'trong công việc' },
  { cn: '在课堂上', py: 'zài kètáng shàng', vi: 'trên lớp' },
  { cn: '在会议上', py: 'zài huìyì shàng', vi: 'trong cuộc họp' },
  { cn: '在日常生活中', py: 'zài rìcháng shēnghuó zhōng', vi: 'trong đời sống hằng ngày' },
  { cn: '在日常交流中', py: 'zài rìcháng jiāoliú zhōng', vi: 'trong giao tiếp hằng ngày' },
  { cn: '在网上', py: 'zài wǎngshàng', vi: 'trên mạng' },
  { cn: '在市场上', py: 'zài shìchǎng shàng', vi: 'trên thị trường' },
  { cn: '在学习中', py: 'zài xuéxí zhōng', vi: 'trong lúc học' },
];

const PLACE_SLOTS = CONTEXT_PLACE_SLOTS;

// ============================================================================
// 1. Deterministic Mulberry32 PRNG & Seed Utilities
// ============================================================================

function fnv1a32(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function normalizeSeed(word, seedInput = 0) {
  if (seedInput === undefined || seedInput === null || seedInput === '') return 0;
  if (typeof seedInput === 'number') {
    if (!Number.isFinite(seedInput)) return 0;
    return Math.abs(Math.trunc(seedInput)) >>> 0;
  }
  const raw = String(seedInput).trim();
  if (!raw) return 0;
  const hexMatch = raw.match(/#([0-9a-f]{1,8})$/i);
  if (hexMatch) {
    return parseInt(hexMatch[1], 16) >>> 0;
  }
  if (/^\d+$/.test(raw)) {
    return (Number.parseInt(raw, 10) >>> 0);
  }
  return fnv1a32(`${String(word || '')}:${raw}`);
}

export function seedToCode(seedNum = 0) {
  const s = normalizeSeed('', seedNum);
  const hex = ((s & 0xffff) >>> 0).toString(16).toUpperCase().padStart(4, '0');
  return `SEED #${hex}`;
}

function seedToLabel(seedNum = 0) {
  const s = normalizeSeed('', seedNum);
  if (s === 0) return 'Chuẩn #0000';
  return `Đề #${String(s % 10000).padStart(4, '0')}`;
}

/**
 * Mulberry32 deterministic PRNG returning float in [0, 1).
 */
export function createPrng(seedNum = 0) {
  let a = (Number(seedNum) >>> 0) || 0x6d2b79f5;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mixWordSeed(word, seedNum, salt = 0) {
  const base = fnv1a32(String(word || ''));
  const mixed = (base ^ Math.imul((seedNum >>> 0) + 0x9e3779b9 + salt, 0x85ebca6b)) >>> 0;
  return mixed || 0x13579bdf;
}

function randInt(prng, max) {
  if (max <= 1) return 0;
  return Math.floor(prng() * max);
}

function pickOne(prng, arr) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  return arr[randInt(prng, arr.length)];
}

function shuffleWithPrng(arr, prng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(prng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// ============================================================================
// 2. Gloss Normalization, Pinyin Synthesis & Pre-Tokenized Pool Cache
// ============================================================================

function capFirst(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function truncateClean(str, maxLen = 46) {
  const s = String(str || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 1)).trim()}…`;
}

function cleanGlossV3(rawVi) {
  const pre = String(rawVi ?? '').replace(LT_TAG_RE, ' ').trim();
  if (!pre || PLACEHOLDER_VI_RE.test(pre)) return '';
  const cleaned = cleanDictGlossNatural(pre);
  const out = (cleaned || pre.replace(/\[[^\]]*\]/g, '').trim()).trim();
  if (!out || PLACEHOLDER_VI_RE.test(out)) return '';
  return out;
}

function shortGlossFromCleaned(cleaned, maxLen = 40) {
  const raw = String(cleaned || '').trim();
  if (!raw || PLACEHOLDER_VI_RE.test(raw)) return '';
  const first = raw.split(/[;；(（]/)[0].trim();
  let chosen = first || raw;
  if (chosen.includes(',')) {
    const parts = chosen.split(',').map((p) => p.trim()).filter(Boolean);
    chosen = parts.length >= 2 && (parts[0].length + parts[1].length + 2) <= maxLen
      ? `${parts[0]}, ${parts[1]}`
      : (parts[0] || chosen);
  }
  chosen = chosen.replace(/[:：,\-–—\s]+$/, '').trim();
  if (!chosen || PLACEHOLDER_VI_RE.test(chosen)) return '';
  return truncateClean(chosen, maxLen);
}

function shortGlossV3(rawVi, maxLen = 40) {
  const s = String(rawVi ?? '').trim();
  if (!s || PLACEHOLDER_VI_RE.test(s)) return '';
  // Fast path: skip heavy regex cleaner when gloss has no dict metadata markers
  if (!s.includes('[') && !s.includes('<') && !s.includes('CL:') && !s.includes('LT:') && !ARCHAIC_RE.test(s)) {
    return shortGlossFromCleaned(s, maxLen);
  }
  return shortGlossFromCleaned(cleanGlossV3(s), maxLen);
}

function extractPosDefsVi(posDefs) {
  if (!Array.isArray(posDefs)) return '';
  for (let i = 0; i < posDefs.length; i += 1) {
    const items = posDefs[i]?.items;
    if (!Array.isArray(items)) continue;
    for (let j = 0; j < items.length; j += 1) {
      const candidate = cleanGlossV3(items[j]?.vi || '');
      if (candidate) return candidate;
    }
  }
  return '';
}

function synthesizeFallbackViFromChars(w, hv) {
  const chars = Array.from(String(w || '')).filter((c) => HANZI_CHAR_RE.test(c));
  if (chars.length >= 1 && chars.length <= 4) {
    const parts = [];
    for (let i = 0; i < chars.length; i += 1) {
      const ce = getIndexEntrySync(chars[i]);
      const cVi = shortGlossV3(ce?.vi || '', 18);
      if (cVi) parts.push(cVi);
    }
    if (parts.length > 0) {
      return truncateClean(Array.from(new Set(parts)).join(', '), 38);
    }
  }
  if (hv) return `nghĩa gốc Hán Việt: ${hv.toLowerCase()}`;
  return 'khái niệm cần ghi nhớ';
}

const DIRTY_VI_HINT_RE = /\[[^\]]*\]|CL:|LT:|được sử dụng để|nhằm mục đích|rất là|\s{2,}/i;

function fastPolishVi(text, wordHint = '') {
  const s = String(text ?? '').trim();
  if (!s) return '';
  if (DIRTY_VI_HINT_RE.test(s)) {
    return polishExerciseSentenceVi(s, wordHint);
  }
  const first = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?。！？:)"”»]$/.test(first) ? first : `${first}.`;
}

function tokenizeViForJaccard(str) {
  const words = String(str || '').toLowerCase().match(/\p{L}+/gu) || [];
  const filtered = words.filter((w) => w.length >= 2 && !VI_STOPWORDS.has(w));
  const use = filtered.length > 0 ? filtered : words;
  return new Set(use);
}

function jaccardSimilarity(setA, setB) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const tok of small) {
    if (large.has(tok)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function synthesizePinyinFast(cn, wordObj) {
  const text = String(cn || '').trim();
  if (!text) return '';
  const targetW = wordObj?.w || '';
  const targetPy = wordObj?.py || '';
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (targetW && targetPy && text.startsWith(targetW, i)) {
      out.push(targetPy);
      i += targetW.length;
      continue;
    }
    const ch = text[i];
    if (HANZI_CHAR_RE.test(ch)) {
      out.push(SENTENCE_PARTICLE_PINYIN[ch] || getSingleCharPinyin(ch) || COMMON_CHAR_PINYIN[ch] || ch);
    } else if (ch === '，' || ch === '、') {
      if (out.length) out[out.length - 1] += ',';
    } else if (ch === '。') {
      if (out.length) out[out.length - 1] += '.';
    } else if (ch === '？') {
      if (out.length) out[out.length - 1] += '?';
    } else if (ch === '！') {
      if (out.length) out[out.length - 1] += '!';
    } else if (ch === '：') {
      if (out.length) out[out.length - 1] += ':';
    } else if (ch === '；') {
      if (out.length) out[out.length - 1] += ';';
    } else if (ch === '“' || ch === '”' || ch === '「' || ch === '」') {
      out.push('"');
    } else if (!/\s/.test(ch)) {
      out.push(ch);
    }
    i += 1;
  }
  return capFirst(out.join(' ').replace(/"\s+/g, '"').replace(/\s+"/g, ' "').replace(/\s+([,.?!;:])/g, '$1').trim());
}

const preparedPoolCache = new WeakMap();
let cachedDefaultPoolRef = null;
let cachedDefaultPrepared = null;

function preparePoolEntry(raw) {
  if (!raw || !raw.w) return null;
  const w = String(raw.w).trim();
  if (!w) return null;
  const rawViInput = String(raw.vi || raw.meaning_vi || '').trim();
  const idx = (!rawViInput || PLACEHOLDER_VI_RE.test(rawViInput) || !raw.py) ? getIndexEntrySync(w) : null;
  const effectiveRawVi = (!rawViInput || PLACEHOLDER_VI_RE.test(rawViInput))
    ? (extractPosDefsVi(raw.pos_defs) || String(idx?.vi || '').trim())
    : rawViInput;
  const shortVi = shortGlossV3(effectiveRawVi, 38);
  const py = String(raw.py || idx?.py || '').trim() || synthesizePinyinFast(w, raw);
  const tr = toTraditional(w, raw.tr || idx?.tr || '');
  const hv = String(raw.hv || idx?.hv || '').trim().toUpperCase();
  const isCleanVi = Boolean(effectiveRawVi && !ARCHAIC_RE.test(effectiveRawVi) && shortVi.length >= 2);
  return {
    w,
    tr,
    py,
    hv,
    shortVi,
    viLower: shortVi.toLowerCase(),
    tokenSet: tokenizeViForJaccard(shortVi),
    len: Array.from(w).length,
    isCleanVi,
  };
}

function getPreparedPool(customPool) {
  if (Array.isArray(customPool) && customPool.length > 0) {
    let cached = preparedPoolCache.get(customPool);
    if (!cached) {
      cached = [];
      const seen = new Set();
      for (let i = 0; i < customPool.length; i += 1) {
        const item = preparePoolEntry(customPool[i]);
        if (item && !seen.has(item.w)) {
          seen.add(item.w);
          cached.push(item);
        }
      }
      for (let i = 0; i < BUILTIN_FALLBACK_POOL.length && cached.length < 40; i += 1) {
        const item = preparePoolEntry(BUILTIN_FALLBACK_POOL[i]);
        if (item && !seen.has(item.w)) {
          seen.add(item.w);
          cached.push(item);
        }
      }
      preparedPoolCache.set(customPool, cached);
    }
    return cached;
  }

  const dynPool = getDictionarySamplePool(240);
  if (cachedDefaultPoolRef === dynPool && cachedDefaultPrepared) {
    return cachedDefaultPrepared;
  }
  const combined = [];
  const seen = new Set();
  for (let i = 0; i < dynPool.length; i += 1) {
    const item = preparePoolEntry(dynPool[i]);
    if (item && !seen.has(item.w)) {
      seen.add(item.w);
      combined.push(item);
    }
  }
  for (let i = 0; i < BUILTIN_FALLBACK_POOL.length; i += 1) {
    const item = preparePoolEntry(BUILTIN_FALLBACK_POOL[i]);
    if (item && !seen.has(item.w)) {
      seen.add(item.w);
      combined.push(item);
    }
  }
  // Pre-build length buckets on the prepared pool array for O(1) same-length sampling
  const byLen = new Map();
  for (let i = 0; i < combined.length; i += 1) {
    const it = combined[i];
    let bucket = byLen.get(it.len);
    if (!bucket) {
      bucket = [];
      byLen.set(it.len, bucket);
    }
    bucket.push(it);
  }
  combined._byLen = byLen;
  cachedDefaultPoolRef = dynPool;
  cachedDefaultPrepared = combined;
  return combined;
}

/**
 * O(1)-amortized strided sampler over the prepared pool (avoids cloning/shuffling 240 items per word).
 */
function samplePoolWhere(pool, count, prng, predicate, maxProbesCap = 48) {
  const n = pool.length;
  if (n === 0 || count <= 0) return [];
  const out = [];
  const seen = new Set();
  const start = randInt(prng, n);
  const strides = [1, 3, 5, 7, 11, 13, 17, 19, 23, 29];
  const step = strides[randInt(prng, strides.length)];
  const maxProbes = Math.min(n, maxProbesCap);
  for (let k = 0; k < maxProbes && out.length < count; k += 1) {
    const item = pool[(start + k * step) % n];
    if (!item || seen.has(item.w)) continue;
    if (!predicate || predicate(item)) {
      seen.add(item.w);
      out.push(item);
    }
  }
  if (out.length < count && maxProbes < n) {
    for (let k = 0; k < n && out.length < count; k += 1) {
      const item = pool[(start + k) % n];
      if (!item || seen.has(item.w)) continue;
      if (!predicate || predicate(item)) {
        seen.add(item.w);
        out.push(item);
      }
    }
  }
  return out;
}

function normalizeWordObj(wordObj) {
  if (typeof wordObj === 'string') {
    const rawW = wordObj.trim() || '学习';
    const w = HANZI_CHAR_RE.test(rawW) ? toSimplified(rawW) : rawW;
    const idx = getIndexEntrySync(w);
    const hv = String(idx?.hv || '').trim().toUpperCase();
    const rawVi = String(idx?.vi || '').trim();
    const cleanVi = cleanGlossV3(rawVi) || synthesizeFallbackViFromChars(w, hv);
    const py = String(idx?.py || '').trim() || synthesizePinyinFast(w, { w });
    return {
      _v3_norm: true,
      w,
      tr: toTraditional(w, idx?.tr || ''),
      py,
      pys: py ? [py] : [],
      hv,
      vi: cleanVi,
      raw_vi: rawVi,
      short_vi: shortGlossFromCleaned(cleanVi, 38) || cleanVi,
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
  const rawW = String(src.w || src.hanzi || src.hanzi_key || '').trim() || '学习';
  const w = HANZI_CHAR_RE.test(rawW) ? toSimplified(rawW) : rawW;
  const directVi = String(src.vi || src.meaning_vi || '').trim();
  const hasRealDirectVi = Boolean(directVi && !PLACEHOLDER_VI_RE.test(directVi));
  const needsIdx = !hasRealDirectVi || !src.py || !src.hv || !src.hsk;
  const idx = needsIdx ? getIndexEntrySync(w) : null;
  const tr = toTraditional(w, src.tr || src.traditional || idx?.tr || '');
  const rawVi = hasRealDirectVi
    ? directVi
    : (extractPosDefsVi(src.pos_defs) || String(idx?.vi || '').trim());
  const hv = String(src.hv || src.sino_vi || idx?.hv || '').trim().toUpperCase();
  const cleanVi = cleanGlossV3(rawVi) || synthesizeFallbackViFromChars(w, hv);
  const py = String(src.py || src.pinyin || (Array.isArray(src.pys) ? src.pys[0] : '') || idx?.py || '').trim()
    || synthesizePinyinFast(w, { w });
  const pys = Array.isArray(src.pys) && src.pys.length > 0
    ? Array.from(new Set(src.pys.map((p) => String(p || '').trim()).filter(Boolean)))
    : (py ? [py] : []);
  return {
    ...src,
    _v3_norm: true,
    w,
    tr,
    py,
    pys,
    hv,
    raw_vi: rawVi,
    vi: cleanVi,
    short_vi: shortGlossFromCleaned(cleanVi, 38) || cleanVi,
    hsk: String(src.hsk || idx?.hsk || '').trim(),
    rad: String(src.rad || src.char_breakdown?.[0]?.rad || idx?.rad || '').trim(),
    pos_defs: Array.isArray(src.pos_defs) ? src.pos_defs : [],
    mw: Array.isArray(src.mw) ? src.mw : [],
    syn: Array.isArray(src.syn) ? src.syn : [],
    cmp: Array.isArray(src.cmp) ? src.cmp : [],
    diff: Array.isArray(src.diff) ? src.diff : [],
    char_breakdown: Array.isArray(src.char_breakdown) ? src.char_breakdown : [],
  };
}

function getFirstMeasureWord(wordObj) {
  if (!Array.isArray(wordObj.mw) || wordObj.mw.length === 0) return null;
  for (let i = 0; i < wordObj.mw.length; i += 1) {
    const m = wordObj.mw[i];
    const ch = String(m?.w || m?.mw || '').trim();
    if (!ch) continue;
    return {
      w: ch,
      py: String(m?.py || getSingleCharPinyin(ch) || COMMON_CHAR_PINYIN[ch] || '').trim(),
      phrase_cn: String(m?.phrase_cn || `一${ch}${wordObj.w}`).trim(),
      phrase_py: String(m?.phrase_py || '').trim(),
    };
  }
  return null;
}

// ============================================================================
// 3. 10-Profile Level-2 POS Classifier (100% of 72,000 Dictionary Entries)
// ============================================================================

/**
 * Classifies any word (including the 60,935 generic-POS entries) into one of the
 * 10 locked `POS_PROFILES` in `src/core/v3_contracts.js`.
 */
export function classifyPosProfile(wordObj) {
  const norm = wordObj && wordObj._v3_norm ? wordObj : normalizeWordObj(wordObj);
  const w = norm.w;
  const rawVi = norm.raw_vi || norm.vi || '';
  const cleanVi = norm.vi || '';
  const charLen = Array.from(w).filter((ch) => HANZI_CHAR_RE.test(ch)).length || Array.from(w).length;
  const posJoined = (norm.pos_defs || [])
    .map((g) => String(g?.pos || '').trim().toLowerCase())
    .join(' | ');

  // 1. Archaic / See-also / Variant character references
  if (ARCHAIC_RE.test(rawVi) || (CJK_EXT_A_RE.test(w) && !cleanVi)) {
    return POS_PROFILES.SEE_ALSO_ARCHAIC;
  }

  // 2. Proper surname
  if (posJoined.includes('họ') || SURNAME_RE.test(rawVi)) {
    return POS_PROFILES.PROPER_SURNAME;
  }

  // 3. Proper geographic / brand / organization name
  if (
    posJoined.includes('danh từ riêng') ||
    posJoined.includes('địa danh') ||
    (!GEO_EXCLUDE_RE.test(rawVi) && GEO_VI_RE.test(rawVi)) ||
    (charLen >= 2 && charLen <= 4 && GEO_CHAR_SUFFIX_RE.test(w) && /^[A-ZÀ-Ỹ]/.test(cleanVi))
  ) {
    return POS_PROFILES.PROPER_GEO_NAME;
  }

  // 4. 4-character Idiom (Thành ngữ)
  if (posJoined.includes('thành ngữ') || posJoined.includes('cụm cố định')) {
    return POS_PROFILES.IDIOM_4CHAR;
  }

  // 5. Measure Word (Lượng từ)
  if (posJoined.includes('lượng từ') || /^(?:lượng từ|đơn vị đếm)(?!\p{L})/iu.test(cleanVi)) {
    return POS_PROFILES.MEASURE_WORD;
  }

  // 6. Function Word (Giới từ, Liên từ, Trợ từ, Phó từ, Đại từ, Thán từ, Số từ, Phương vị từ)
  if (
    /(?:giới từ|liên từ|trợ từ|phó từ|đại từ|thán từ|số từ|phương vị|từ khu biệt)/.test(posJoined) ||
    FUNCTION_VI_RE.test(cleanVi)
  ) {
    return POS_PROFILES.FUNCTION_WORD;
  }

  // 7. 4-char default Idiom if not explicitly noun/verb/adj
  if (charLen === 4 && !posJoined.includes('danh từ') && !posJoined.includes('động từ')) {
    return POS_PROFILES.IDIOM_4CHAR;
  }

  // 8. Explicit POS checks (Verb / Adj / Noun)
  if (posJoined.includes('động từ') && !posJoined.includes('danh từ')) {
    return POS_PROFILES.VERB_ACTION;
  }
  if (posJoined.includes('tính từ') || posJoined.includes('trạng thái')) {
    return POS_PROFILES.ADJ_STATE;
  }

  // 9. Level-2 Semantic / Radical / MW Inference for Generic POS ("Từ vựng" / "Chữ Hán")
  if (VERB_VI_RE.test(cleanVi)) {
    return POS_PROFILES.VERB_ACTION;
  }
  if (ADJ_VI_RE.test(cleanVi)) {
    return POS_PROFILES.ADJ_STATE;
  }

  // Abstract nouns must NOT be misclassified as concrete objects just because of a generic MW/radical
  if (
    ABSTRACT_VI_RE.test(cleanVi) &&
    !PERSON_ROLE_VI_RE.test(cleanVi) &&
    !PLACE_ORG_VI_RE.test(cleanVi) &&
    !FOOD_DRINK_VI_RE.test(cleanVi) &&
    !BODY_HEALTH_VI_RE.test(cleanVi) &&
    !GOODS_OBJECT_VI_RE.test(cleanVi)
  ) {
    return POS_PROFILES.NOUN_ABSTRACT;
  }

  const firstMw = getFirstMeasureWord(norm);
  if (
    (firstMw && CONCRETE_MW_SET.has(firstMw.w) && !ABSTRACT_VI_RE.test(cleanVi)) ||
    CONCRETE_VI_RE.test(cleanVi) ||
    (norm.rad && CONCRETE_RADICALS.has(norm.rad) && !VERB_RADICALS.has(norm.rad) && !ABSTRACT_VI_RE.test(cleanVi))
  ) {
    return POS_PROFILES.NOUN_CONCRETE;
  }

  if (posJoined.includes('động từ') || (norm.rad && VERB_RADICALS.has(norm.rad) && norm.mw.length === 0)) {
    return POS_PROFILES.VERB_ACTION;
  }

  return POS_PROFILES.NOUN_ABSTRACT;
}

function classifyConcreteSubtype(wordObj) {
  const vi = String(wordObj?.vi || wordObj?.short_vi || '').trim();
  const w = String(wordObj?.w || '').trim();
  if (PERSON_ROLE_VI_RE.test(vi)) return 'person_role';
  if (PLACE_ORG_VI_RE.test(vi)) return 'place_org';
  if (FOOD_DRINK_VI_RE.test(vi)) return 'food_drink';
  if (BODY_HEALTH_VI_RE.test(vi)) return 'body_health';
  if (GOODS_OBJECT_VI_RE.test(vi)) return 'goods_object';
  if (w.length >= 2 && /[馆院店校厂场室厅站楼桥园街村镇]$/.test(w)) return 'place_org';
  return 'general_concrete';
}

// ============================================================================
// 4. Combinatorial Bilingual Sentence Bank (>= 44 Frames x 12x6x8 Slots)
// ============================================================================

function buildProfileFrames(profile, ctx) {
  const { w, py, shortVi, mw, s1, s2, tmPast, tmHabit, tmFuture, plPhys, plCtx, concreteSubtype } = ctx;
  const tm = tmHabit;
  const pl = plCtx;
  const mwW = mw ? mw.w : (POS_PROFILE_META[profile]?.default_mw || '个');
  const mwPy = mw ? (mw.py || getSingleCharPinyin(mw.w) || 'gè') : (getSingleCharPinyin(mwW) || 'gè');

  switch (profile) {
    case POS_PROFILES.NOUN_CONCRETE: {
      if (concreteSubtype === 'person_role') {
        return [
          {
            tag: 'giao_tiep', fam: 'nc_p1',
            cn: `${tmPast.cn}${s1.cn}${plPhys.cn}认识了一位热情的${w}。`,
            py: `${capFirst(tmPast.py)} ${s1.py} ${plPhys.py} rènshi le yí wèi rèqíng de ${py}.`,
            vi: `${capFirst(tmPast.vi)}, ${s1.vi} quen một ${shortVi} rất nhiệt tình ${plPhys.vi}.`,
          },
          {
            tag: 'giao_tiep', fam: 'nc_p2',
            cn: `这位${w}做事非常细心，大家都愿意和他配合。`,
            py: `Zhè wèi ${py} zuòshì fēicháng xìxīn, dàjiā dōu yuànyì hé tā pèihé.`,
            vi: `${capFirst(shortVi)} này làm việc rất chu đáo, ai cũng thích phối hợp cùng.`,
          },
          {
            tag: 'nghi_van', fam: 'nc_p3',
            cn: `${s2.cn}以前见过那位新来的${w}吗？`,
            py: `${capFirst(s2.py)} yǐqián jiànguò nà wèi xīnlái de ${py} ma?`,
            vi: `${capFirst(s2.vi)} đã gặp ${shortVi} mới đến kia bao giờ chưa?`,
          },
          {
            tag: 'phu_dinh', fam: 'nc_p4',
            cn: `那位${w}今天不在办公室，${s1.cn}先留个口信。`,
            py: `Nà wèi ${py} jīntiān búzài bàngōngshì, ${s1.py} xiān liú gè kǒuxìn.`,
            vi: `Hôm nay ${shortVi} đó không có ở văn phòng nên ${s1.vi} nhắn lại lời nhắn trước.`,
          },
          {
            tag: 'so_sanh', fam: 'nc_p5',
            cn: `相比去年，今年主动来交流的${w}明显多了不少。`,
            py: `Xiāngbǐ qùnián, jīnnián zhǔdòng lái jiāoliú de ${py} míngxiǎn duō le bùshǎo.`,
            vi: `So với năm ngoái, năm nay số ${shortVi} chủ động trao đổi tăng lên rõ rệt.`,
          },
          {
            tag: 'dieu_kien', fam: 'nc_p6',
            cn: `如果遇到难题，${s1.cn}可以先向有经验的${w}请教。`,
            py: `Rúguǒ yùdào nántí, ${s1.py} kěyǐ xiān xiàng yǒu jīngyàn de ${py} qǐngjiào.`,
            vi: `Nếu gặp việc khó, ${s1.vi} có thể hỏi kinh nghiệm từ những ${shortVi} lâu năm trước.`,
          },
          {
            tag: 'qua_khu', fam: 'nc_p7',
            cn: `${tmPast.cn}${s1.cn}和那位${w}聊了半个多小时，收获很大。`,
            py: `${capFirst(tmPast.py)} ${s1.py} hé nà wèi ${py} liáo le bàn gè duō xiǎoshí, shōuhuò hěn dà.`,
            vi: `${capFirst(tmPast.vi)}, ${s1.vi} trò chuyện với ${shortVi} ấy hơn nửa tiếng, học được rất nhiều điều.`,
          },
          {
            tag: 'tuong_lai', fam: 'nc_p8',
            cn: `${tmFuture.cn}${s1.cn}打算约几位${w}一起吃顿饭。`,
            py: `${capFirst(tmFuture.py)} ${s1.py} dǎsuàn yuē jǐ wèi ${py} yìqǐ chī dùn fàn.`,
            vi: `${capFirst(tmFuture.vi)}, ${s1.vi} định hẹn vài ${shortVi} đi ăn cùng nhau.`,
          },
          {
            tag: 'doi_thoai', fam: 'nc_p9',
            cn: `A：刚才打电话的是谁？B：是上次帮过我们的那位${w}。`,
            py: `A: Gāngcái dǎ diànhuà de shì shéi? B: Shì shàngcì bāngguò wǒmen de nà wèi ${py}.`,
            vi: `A: Vừa nãy ai gọi điện thế? B: Là ${shortVi} lần trước từng giúp chúng ta đấy.`,
          },
          {
            tag: 'hoc_thuat', fam: 'nc_p10',
            cn: `在活动现场，很多${w}都在认真做记录。`,
            py: `Zài huódòng xiànchǎng, hěn duō ${py} dōu zài rènzhēn zuò jìlù.`,
            vi: `Tại buổi giao lưu, rất nhiều ${shortVi} đang chăm chú ghi chép.`,
          },
          {
            tag: 'khuyen_nhu', fam: 'nc_p11',
            cn: `和${w}沟通时语气真诚一点，双方都会更舒服。`,
            py: `Hé ${py} gōutōng shí yǔqì zhēnchéng yìdiǎn, shuāngfāng dōu huì gèng shūfu.`,
            vi: `Khi trò chuyện với ${shortVi}, giữ giọng điệu chân thành thì đôi bên đều thấy dễ chịu hơn.`,
          },
          {
            tag: 'giao_tiep', fam: 'nc_p12',
            cn: `${s2.cn}特意把那位靠谱的${w}介绍给了${s1.cn}。`,
            py: `${capFirst(s2.py)} tèyì bǎ nà wèi kàopǔ de ${py} jièshào gěi le ${s1.py}.`,
            vi: `${capFirst(s2.vi)} đã cố ý giới thiệu ${shortVi} rất đáng tin cậy kia cho ${s1.vi}.`,
          },
        ];
      }

      if (concreteSubtype === 'place_org') {
        return [
          {
            tag: 'giao_tiep', fam: 'nc_l1',
            cn: `附近那个${w}环境很整洁，交通也非常方便。`,
            py: `Fùjìn nàge ${py} huánjìng hěn zhěngjié, jiāotōng yě fēicháng fāngbiàn.`,
            vi: `${capFirst(shortVi)} ở gần đây không gian sạch sẽ mà đi lại cũng rất tiện.`,
          },
          {
            tag: 'tuong_lai', fam: 'nc_l2',
            cn: `${tmFuture.cn}${s1.cn}打算顺路去${w}办点事。`,
            py: `${capFirst(tmFuture.py)} ${s1.py} dǎsuàn shùnlù qù ${py} bàn diǎn shì.`,
            vi: `${capFirst(tmFuture.vi)}, ${s1.vi} định tiện đường ghé qua ${shortVi} giải quyết chút việc.`,
          },
          {
            tag: 'nghi_van', fam: 'nc_l3',
            cn: `请问从地铁口走到那个${w}大概需要几分钟？`,
            py: `Qǐngwèn cóng dìtiěkǒu zǒudào nàge ${py} dàgài xūyào jǐ fēnzhōng?`,
            vi: `Cho hỏi đi bộ từ cửa tàu điện ngầm tới ${shortVi} kia mất khoảng mấy phút ạ?`,
          },
          {
            tag: 'phu_dinh', fam: 'nc_l4',
            cn: `今天那个${w}提前关门了，${s1.cn}只好改天再去。`,
            py: `Jīntiān nàge ${py} tíqián guānmén le, ${s1.py} zhǐhǎo gǎitiān zài qù.`,
            vi: `Hôm nay ${shortVi} đó đóng cửa sớm nên ${s1.vi} đành để hôm khác quay lại.`,
          },
          {
            tag: 'so_sanh', fam: 'nc_l5',
            cn: `新开的${w}比老城区那边宽敞明亮得多。`,
            py: `Xīn kāi de ${py} bǐ lǎo chéngqū nàbiān kuānchang míngliàng de duō.`,
            vi: `${capFirst(shortVi)} mới mở rộng rãi và sáng sủa hơn hẳn khu phố cũ.`,
          },
          {
            tag: 'dieu_kien', fam: 'nc_l6',
            cn: `如果路过那个${w}，记得顺便拍几张照片发给${s1.cn}。`,
            py: `Rúguǒ lùguò nàge ${py}, jìde shùnbiàn pāi jǐ zhāng zhàopiàn fāgěi ${s1.py}.`,
            vi: `Nếu đi ngang qua ${shortVi} đó, nhớ chụp mấy tấm ảnh gửi cho ${s1.vi} xem với nhé.`,
          },
          {
            tag: 'qua_khu', fam: 'nc_l7',
            cn: `${tmPast.cn}${s1.cn}和${s2.cn}一起去参观了那个${w}。`,
            py: `${capFirst(tmPast.py)} ${s1.py} hé ${s2.py} yìqǐ qù cānguān le nàge ${py}.`,
            vi: `${capFirst(tmPast.vi)}, ${s1.vi} cùng ${s2.vi} đã ghé thăm ${shortVi} đó.`,
          },
          {
            tag: 'doi_thoai', fam: 'nc_l8',
            cn: `A：我们一会儿在哪儿碰面？B：就在${w}门口见吧。`,
            py: `A: Wǒmen yíhuìr zài nǎr pèngmiàn? B: Jiù zài ${py} ménkǒu jiàn ba.`,
            vi: `A: Lát nữa mình gặp nhau ở đâu? B: Gặp ngay trước cổng ${shortVi} nhé.`,
          },
          {
            tag: 'giao_tiep', fam: 'nc_l9',
            cn: `${tmHabit.cn}周末来这个${w}的人特别多，建议早点出发。`,
            py: `${capFirst(tmHabit.py)} zhōumò lái zhège ${py} de rén tèbié duō, jiànyì zǎodiǎn chūfā.`,
            vi: `Cuối tuần khách đến ${shortVi} này rất đông, nên xuất phát sớm một chút.`,
          },
          {
            tag: 'hoc_thuat', fam: 'nc_l10',
            cn: `地图上把前往${w}的公交路线标得很清楚。`,
            py: `Dìtú shàng bǎ qiánwǎng ${py} de gōngjiāo lùxiàn biāo de hěn qīngchu.`,
            vi: `Trên bản đồ ghi rất rõ tuyến xe buýt đi tới ${shortVi}.`,
          },
        ];
      }

      if (concreteSubtype === 'food_drink') {
        return [
          {
            tag: 'giao_tiep', fam: 'nc_f1',
            cn: `这家小店的${w}味道很地道，${s2.cn}吃过一次就赞不绝口。`,
            py: `Zhè jiā xiǎodiàn de ${py} wèidao hěn dìdào, ${s2.py} chīguò yí cì jiù zànbùjuékǒu.`,
            vi: `${capFirst(shortVi)} ở quán nhỏ này rất chuẩn vị, ${s2.vi} thử một lần là khen nức nở.`,
          },
          {
            tag: 'qua_khu', fam: 'nc_f2',
            cn: `${tmPast.cn}${s1.cn}顺路买了一些新鲜的${w}带回家。`,
            py: `${capFirst(tmPast.py)} ${s1.py} shùnlù mǎi le yìxiē xīnxiān de ${py} dài huíjiā.`,
            vi: `${capFirst(tmPast.vi)}, ${s1.vi} tiện đường mua ít ${shortVi} tươi mang về nhà.`,
          },
          {
            tag: 'nghi_van', fam: 'nc_f3',
            cn: `${s2.cn}${tmHabit.cn}喜欢${w}吗？`,
            py: `${capFirst(s2.py)} ${tmHabit.py} xǐhuan ${py} ma?`,
            vi: `${capFirst(tmHabit.vi)} ${s2.vi} có hay dùng ${shortVi} không?`,
          },
          {
            tag: 'phu_dinh', fam: 'nc_f4',
            cn: `桌上的${w}已经凉了，先别急着动筷子。`,
            py: `Zhuō shàng de ${py} yǐjīng liáng le, xiān bié jízhe dòng kuàizi.`,
            vi: `${capFirst(shortVi)} trên bàn nguội mất rồi, khoan ăn vội nhé.`,
          },
          {
            tag: 'so_sanh', fam: 'nc_f5',
            cn: `自己在家准备的${w}比外面的更清淡健康。`,
            py: `Zìjǐ zài jiā zhǔnbèi de ${py} bǐ wàimiàn de gèng qīngdàn jiànkāng.`,
            vi: `${capFirst(shortVi)} tự làm ở nhà thanh đạm và tốt cho sức khỏe hơn ngoài hàng.`,
          },
          {
            tag: 'dieu_kien', fam: 'nc_f6',
            cn: `如果超市里还有新鲜${w}，${s1.cn}就多拿一点。`,
            py: `Rúguǒ chāoshì lǐ hái yǒu xīnxiān ${py}, ${s1.py} jiù duō ná yìdiǎn.`,
            vi: `Nếu siêu thị vẫn còn ${shortVi} tươi thì ${s1.vi} lấy thêm một chút.`,
          },
          {
            tag: 'tuong_lai', fam: 'nc_f7',
            cn: `${tmFuture.cn}聚餐的时候，${s1.cn}想尝尝这里的特色${w}。`,
            py: `${capFirst(tmFuture.py)} jùcān de shíhou, ${s1.py} xiǎng chángchang zhèlǐ de tèsè ${py}.`,
            vi: `Buổi liên hoan ${tmFuture.vi}, ${s1.vi} muốn nếm thử món ${shortVi} đặc trưng ở đây.`,
          },
          {
            tag: 'doi_thoai', fam: 'nc_f8',
            cn: `A：今天想来点什么？B：先给我们来一份${w}吧。`,
            py: `A: Jīntiān xiǎng lái diǎn shénme? B: Xiān gěi wǒmen lái yí fèn ${py} ba.`,
            vi: `A: Hôm nay bạn muốn gọi gì? B: Cho tụi mình một phần ${shortVi} trước nhé.`,
          },
          {
            tag: 'khuyen_nhu', fam: 'nc_f9',
            cn: `${w}虽然好吃，但也要适量，别一次贪多。`,
            py: `${capFirst(py)} suīrán hǎochī, dàn yě yào shìliàng, bié yícì tānduō.`,
            vi: `${capFirst(shortVi)} ngon thật nhưng cũng nên dùng vừa phải thôi nhé.`,
          },
          {
            tag: 'giao_tiep', fam: 'nc_f10',
            cn: `${s2.cn}招待客人时总是端上热腾腾的${w}。`,
            py: `${capFirst(s2.py)} zhāodài kèrén shí zǒngshì duānshàng rèténgténg de ${py}.`,
            vi: `Mỗi lần tiếp khách, ${s2.vi} luôn chuẩn bị ${shortVi} nóng hổi mời mọi người.`,
          },
        ];
      }

      if (concreteSubtype === 'body_health') {
        return [
          {
            tag: 'khuyen_nhu', fam: 'nc_b1',
            cn: `工作再忙也要按时休息，好好保护自己的${w}。`,
            py: `Gōngzuò zài máng yě yào ànshí xiūxi, hǎohǎo bǎohù zìjǐ de ${py}.`,
            vi: `Công việc bận đến đâu cũng nhớ nghỉ ngơi đúng giờ, giữ gìn ${shortVi} thật tốt.`,
          },
          {
            tag: 'qua_khu', fam: 'nc_b2',
            cn: `${tmPast.cn}受了点凉，${s1.cn}感觉${w}不太舒服。`,
            py: `${capFirst(tmPast.py)} shòu le diǎn liáng, ${s1.py} gǎnjué ${py} bú tài shūfu.`,
            vi: `${capFirst(tmPast.vi)} bị nhiễm lạnh nên ${s1.vi} thấy ${shortVi} hơi khó chịu.`,
          },
          {
            tag: 'nghi_van', fam: 'nc_b3',
            cn: `休息了一晚上，${s2.cn}的${w}好一点了吗？`,
            py: `Xiūxi le yì wǎnshang, ${s2.py} de ${py} hǎo yìdiǎn le ma?`,
            vi: `Nghỉ ngơi một đêm rồi, ${shortVi} của ${s2.vi} đã đỡ hơn chút nào chưa?`,
          },
          {
            tag: 'phu_dinh', fam: 'nc_b4',
            cn: `别总熬夜玩手机，这样对${w}一点好处都没有。`,
            py: `Bié zǒng áoyè wán shǒujī, zhèyàng duì ${py} yìdiǎn hǎochù dōu méiyǒu.`,
            vi: `Đừng thức khuya bấm điện thoại mãi, hại ${shortVi} lắm đấy.`,
          },
          {
            tag: 'so_sanh', fam: 'nc_b5',
            cn: `坚持运动三个月后，${s1.cn}的${w}比以前有活力多了。`,
            py: `Jiānchí yùndòng sān gè yuè hòu, ${s1.py} de ${py} bǐ yǐqián yǒu huólì duō le.`,
            vi: `Sau ba tháng kiên trì tập luyện, ${shortVi} của ${s1.vi} khỏe khoắn hơn trước nhiều.`,
          },
          {
            tag: 'dieu_kien', fam: 'nc_b6',
            cn: `如果${w}一直觉得发酸，最好早点去医院看看。`,
            py: `Rúguǒ ${py} yìzhí juéde fāsuān, zuìhǎo zǎodiǎn qù yīyuàn kànkan.`,
            vi: `Nếu thấy ${shortVi} cứ mỏi kéo dài thì tốt nhất nên đi khám sớm.`,
          },
          {
            tag: 'doi_thoai', fam: 'nc_b7',
            cn: `A：你怎么脸色不太好？B：刚才吹了冷风，${w}有点不舒服。`,
            py: `A: Nǐ zěnme liǎnsè bú tài hǎo? B: Gāngcái chuī le lěngfēng, ${py} yǒudiǎn bù shūfu.`,
            vi: `A: Sao sắc mặt bạn trông hơi mệt thế? B: Vừa trúng gió lạnh nên ${shortVi} hơi khó chịu.`,
          },
          {
            tag: 'hoc_thuat', fam: 'nc_b8',
            cn: `医生在健康讲座上提醒大家平时多留意${w}的信号。`,
            py: `Yīshēng zài jiànkāng jiǎngzuò shàng tíxǐng dàjiā píngshí duō liúyì ${py} de xìnhào.`,
            vi: `Trong buổi chia sẻ sức khỏe, bác sĩ dặn mọi người nên chú ý các dấu hiệu từ ${shortVi}.`,
          },
          {
            tag: 'tuong_lai', fam: 'nc_b9',
            cn: `从这周起，${s1.cn}每天早睡半小时，让${w}充分放松。`,
            py: `Cóng zhè zhōu qǐ, ${s1.py} měitiān zǎoshuì bàn xiǎoshí, ràng ${py} chōngfèn fàngsōng.`,
            vi: `Từ tuần này ${s1.vi} sẽ ngủ sớm hơn nửa tiếng mỗi tối để ${shortVi} được thả lỏng hoàn toàn.`,
          },
          {
            tag: 'giao_tiep', fam: 'nc_b10',
            cn: `冬天出门记得多穿一件外套，别让${w}着凉了。`,
            py: `Dōngtiān chūmén jìde duō chuān yí jiàn wàitào, bié ràng ${py} zháoliáng le.`,
            vi: `Mùa đông ra ngoài nhớ khoác thêm áo ấm, đừng để lạnh ${shortVi} nhé.`,
          },
        ];
      }

      if (concreteSubtype === 'goods_object') {
        return [
          {
            tag: 'giao_tiep', fam: 'nc_g1',
            cn: `请帮${s1.cn}准备一${mwW}${w}，下午开会要用。`,
            py: `Qǐng bāng ${s1.py} zhǔnbèi yī ${mwPy} ${py}, xiàwǔ kāihuì yào yòng.`,
            vi: `Nhờ bạn chuẩn bị giúp ${s1.vi} một ${shortVi}, chiều nay họp cần dùng tới.`,
          },
          {
            tag: 'thuong_mai', fam: 'nc_g2',
            cn: `${tmPast.cn}${s1.cn}${plPhys.cn}认真核对了这批${w}的细节。`,
            py: `${capFirst(tmPast.py)} ${s1.py} ${plPhys.py} rènzhēn héduì le zhè pī ${py} de xìjié.`,
            vi: `${capFirst(tmPast.vi)}, ${s1.vi} đã đối chiếu kỹ từng chi tiết của ${shortVi} này ${plPhys.vi}.`,
          },
          {
            tag: 'nghi_van', fam: 'nc_g3',
            cn: `${s2.cn}${plPhys.cn}用过这种新的${w}吗？`,
            py: `${capFirst(s2.py)} ${plPhys.py} yòngguò zhè zhǒng xīn de ${py} ma?`,
            vi: `${capFirst(s2.vi)} đã dùng thử loại ${shortVi} mới này ${plPhys.vi} chưa?`,
          },
          {
            tag: 'phu_dinh', fam: 'nc_g4',
            cn: `桌上暂时没有多余的${w}，${s1.cn}去储物柜里拿一${mwW}。`,
            py: `Zhuō shàng zànshí méiyǒu duōyú de ${py}, ${s1.py} qù chǔwùguì lǐ ná yī ${mwPy}.`,
            vi: `Trên bàn tạm hết ${shortVi} dự phòng rồi, để ${s1.vi} ra tủ lấy thêm một ${shortVi}.`,
          },
          {
            tag: 'so_sanh', fam: 'nc_g5',
            cn: `新换的${w}比原来那个更顺手，价格也公道。`,
            py: `Xīn huàn de ${py} bǐ yuánlái nàge gèng shùnshǒu, jiàgé yě gōngdao.`,
            vi: `${capFirst(shortVi)} mới đổi dùng vừa tay hơn hẳn cái cũ mà giá cũng phải chăng.`,
          },
          {
            tag: 'dieu_kien', fam: 'nc_g6',
            cn: `如果客户还需要确认${w}，${s1.cn}马上拍照发过去。`,
            py: `Rúguǒ kèhù hái xūyào quèrèn ${py}, ${s1.py} mǎshàng pāizhào fā guòqù.`,
            vi: `Nếu khách hàng cần kiểm tra thêm ${shortVi}, ${s1.vi} chụp ảnh gửi sang ngay.`,
          },
          {
            tag: 'qua_khu', fam: 'nc_g7',
            cn: `${tmPast.cn}${s2.cn}特意给${s1.cn}带了一${mwW}实用的${w}。`,
            py: `${capFirst(tmPast.py)} ${s2.py} tèyì gěi ${s1.py} dài le yī ${mwPy} shíyòng de ${py}.`,
            vi: `${capFirst(tmPast.vi)}, ${s2.vi} có mang tặng ${s1.vi} một ${shortVi} rất tiện dụng.`,
          },
          {
            tag: 'tuong_lai', fam: 'nc_g8',
            cn: `${tmFuture.cn}${s1.cn}打算去店里挑一${mwW}更耐用的${w}。`,
            py: `${capFirst(tmFuture.py)} ${s1.py} dǎsuàn qù diàn lǐ tiāo yī ${mwPy} gèng nàiyòng de ${py}.`,
            vi: `${capFirst(tmFuture.vi)}, ${s1.vi} định ghé tiệm chọn một ${shortVi} bền hơn.`,
          },
          {
            tag: 'doi_thoai', fam: 'nc_g9',
            cn: `A：${w}整理好了吗？B：都放${plPhys.cn}了。`,
            py: `A: ${capFirst(py)} zhěnglǐ hǎo le ma? B: Dōu fàng ${plPhys.py} le.`,
            vi: `A: Sắp xếp ${shortVi} xong chưa? B: Để gọn ${plPhys.vi} hết rồi.`,
          },
          {
            tag: 'khuyen_nhu', fam: 'nc_g10',
            cn: `用完${w}记得放回原位，下次找起来才省事。`,
            py: `Yòngwán ${py} jìde fànghuí yuánwèi, xiàcì zhǎo qǐlái cái shěngshì.`,
            vi: `Dùng xong ${shortVi} nhớ đặt lại chỗ cũ để lần sau đỡ mất công tìm.`,
          },
        ];
      }

      // General concrete noun (animals, nature, materials, everyday physical things) — 100% semantically safe
      return [
        {
          tag: 'giao_tiep', fam: 'nc_1',
          cn: `${tmPast.cn}${s1.cn}在户外亲眼见到了“${w}”。`,
          py: `${capFirst(tmPast.py)} ${s1.py} zài hùwài qīnyǎn jiàndào le "${py}".`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} tận mắt nhìn thấy ${shortVi} ngoài trời.`,
        },
        {
          tag: 'hoc_thuat', fam: 'nc_2',
          cn: `这本图鉴把关于“${w}”的特点介绍得很生动。`,
          py: `Zhè běn tújiàn bǎ guānyú "${py}" de tèdiǎn jièshào de hěn shēngdòng.`,
          vi: `Cuốn sách ảnh này mô tả đặc điểm của ${shortVi} rất sinh động.`,
        },
        {
          tag: 'nghi_van', fam: 'nc_3',
          cn: `${s2.cn}平时在生活里注意过“${w}”吗？`,
          py: `${capFirst(s2.py)} píngshí zài shēnghuó lǐ zhùyì guò "${py}" ma?`,
          vi: `Thường ngày ${s2.vi} có để ý tới ${shortVi} không?`,
        },
        {
          tag: 'phu_dinh', fam: 'nc_4',
          cn: `这一带很少能看到“${w}”，所以大家都觉得挺新鲜。`,
          py: `Zhè yídài hěn shǎo néng kàndào "${py}", suǒyǐ dàjiā dōu juéde tǐng xīnxiān.`,
          vi: `Khu vực này hiếm khi thấy ${shortVi} nên ai cũng thấy lạ mắt.`,
        },
        {
          tag: 'so_sanh', fam: 'nc_5',
          cn: `照片里拍到的“${w}”比书上的插图清楚多了。`,
          py: `Zhàopiàn lǐ pāidào de "${py}" bǐ shū shàng de chātú qīngchu duō le.`,
          vi: `Hình chụp ${shortVi} ngoài đời rõ nét hơn tranh minh họa trong sách nhiều.`,
        },
        {
          tag: 'dieu_kien', fam: 'nc_6',
          cn: `如果路过时碰见“${w}”，记得拍张照片留作纪念。`,
          py: `Rúguǒ lùguò shí pèngjiàn "${py}", jìde pāi zhāng zhàopiàn liúzuò jìniàn.`,
          vi: `Nếu đi ngang mà bắt gặp ${shortVi}, nhớ chụp tấm ảnh làm kỷ niệm nhé.`,
        },
        {
          tag: 'qua_khu', fam: 'nc_7',
          cn: `${tmPast.cn}${s1.cn}${plCtx.cn}跟${s2.cn}聊起了“${w}”。`,
          py: `${capFirst(tmPast.py)} ${s1.py} ${plCtx.py} gēn ${s2.py} liáoqǐ le "${py}".`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} có trò chuyện với ${s2.vi} về ${shortVi} ${plCtx.vi}.`,
        },
        {
          tag: 'tuong_lai', fam: 'nc_8',
          cn: `${tmFuture.cn}${s1.cn}想去博物馆看看关于“${w}”的展览。`,
          py: `${capFirst(tmFuture.py)} ${s1.py} xiǎng qù bówùguǎn kànkan guānyú "${py}" de zhǎnlǎn.`,
          vi: `${capFirst(tmFuture.vi)}, ${s1.vi} muốn ghé bảo tàng xem triển lãm về ${shortVi}.`,
        },
        {
          tag: 'doi_thoai', fam: 'nc_9',
          cn: `A：图片里画的是什么？B：那是“${w}”，特征很明显。`,
          py: `A: Túpiàn lǐ huà de shì shénme? B: Nà shì "${py}", tèzhēng hěn míngxiǎn.`,
          vi: `A: Trong tranh vẽ gì thế? B: Là ${shortVi} đấy, đặc điểm dễ nhận ra lắm.`,
        },
        {
          tag: 'giao_tiep', fam: 'nc_10',
          cn: `孩子们看到关于“${w}”的纪录片时特别入迷。`,
          py: `Háizimen kàndào guānyú "${py}" de jìlùpiàn shí tèbié rùmí.`,
          vi: `Mấy đứa nhỏ xem phim tài liệu về ${shortVi} say mê hẳn.`,
        },
      ];
    }

    case POS_PROFILES.NOUN_ABSTRACT:
      return [
        {
          tag: 'giao_tiep', fam: 'na_1',
          cn: `${pl.cn}，${w}对整个团队都很重要。`,
          py: `${capFirst(pl.py)}, ${py} duì zhěnggè tuánduì dōu hěn zhòngyào.`,
          vi: `${capFirst(pl.vi)}, ${shortVi} rất quan trọng với cả nhóm.`,
        },
        {
          tag: 'thuong_mai', fam: 'na_2',
          cn: `在长期合作里，${w}直接关系到双方的信任。`,
          py: `Zài chángqī hézuò lǐ, ${py} zhíjiē guānxì dào shuāngfāng de xìnrèn.`,
          vi: `Trong hợp tác lâu dài, ${shortVi} gắn liền với niềm tin giữa hai bên.`,
        },
        {
          tag: 'nghi_van', fam: 'na_3',
          cn: `关于${w}，${s2.cn}还有哪些新的看法吗？`,
          py: `Guānyú ${py}, ${s2.py} hái yǒu nǎxiē xīn de kànfǎ ma?`,
          vi: `Về mặt ${shortVi}, ${s2.vi} còn góc nhìn nào mới không?`,
        },
        {
          tag: 'phu_dinh', fam: 'na_4',
          cn: `如果忽视了${w}，很多计划就很难顺利推进。`,
          py: `Rúguǒ hūshì le ${py}, hěn duō jìhuà jiù hěn nán shùnlì tuījìn.`,
          vi: `Nếu xem nhẹ ${shortVi} thì nhiều kế hoạch sẽ rất khó trôi chảy.`,
        },
        {
          tag: 'so_sanh', fam: 'na_5',
          cn: `比起去年，大家今年对${w}的关注明显多了不少。`,
          py: `Bǐqǐ qùnián, dàjiā jīnnián duì ${py} de guānzhù míngxiǎn duō le bùshǎo.`,
          vi: `So với năm ngoái, năm nay mọi người quan tâm tới ${shortVi} nhiều hơn hẳn.`,
        },
        {
          tag: 'dieu_kien', fam: 'na_6',
          cn: `只要重视${w}，${s1.cn}就能少走很多弯路。`,
          py: `Zhǐyào zhòngshì ${py}, ${s1.py} jiù néng shǎo zǒu hěn duō wānlù.`,
          vi: `Chỉ cần coi trọng ${shortVi}, ${s1.vi} sẽ tránh được khối đường vòng.`,
        },
        {
          tag: 'qua_khu', fam: 'na_7',
          cn: `${tmPast.cn}${s1.cn}${pl.cn}重点讨论了${w}。`,
          py: `${capFirst(tmPast.py)} ${s1.py} ${pl.py} zhòngdiǎn tǎolùn le ${py}.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} đã tập trung bàn về ${shortVi} ${pl.vi}.`,
        },
        {
          tag: 'tuong_lai', fam: 'na_8',
          cn: `下个季度，${s1.cn}会继续围绕${w}优化方案。`,
          py: `Xià gè jìdù, ${s1.py} huì jìxù wéirào ${py} yōuhuà fāng'àn.`,
          vi: `Quý tới, ${s1.vi} sẽ tiếp tục hoàn thiện phương án xoay quanh ${shortVi}.`,
        },
        {
          tag: 'doi_thoai', fam: 'na_9',
          cn: `A：这次最关键的是什么？B：还是${w}。`,
          py: `A: Zhè cì zuì guānjiàn de shì shénme? B: Háishì ${py}.`,
          vi: `A: Đợt này điều cốt lõi nhất là gì? B: Vẫn là ${shortVi} thôi.`,
        },
        {
          tag: 'hoc_thuat', fam: 'na_10',
          cn: `这篇文章深入分析了${w}带来的变化。`,
          py: `Zhè piān wénzhāng shēnrù fēnxī le ${py} dàilái de biànhuà.`,
          vi: `Bài viết này phân tích khá sâu những thay đổi do ${shortVi} mang lại.`,
        },
        {
          tag: 'khuyen_nhu', fam: 'na_11',
          cn: `做决定前多考虑${w}，结果往往更稳妥。`,
          py: `Zuò juédìng qián duō kǎolǜ ${py}, jiéguǒ wǎngwǎng gèng wěntuǒ.`,
          vi: `Trước khi chốt quyết định mà cân nhắc kỹ ${shortVi} thì kết quả sẽ chắc chắn hơn.`,
        },
        {
          tag: 'giao_tiep', fam: 'na_12',
          cn: `${s1.cn}从${s2.cn}那里学到了不少关于${w}的经验。`,
          py: `${capFirst(s1.py)} cóng ${s2.py} nàlǐ xuédào le bùshǎo guānyú ${py} de jīngyàn.`,
          vi: `${capFirst(s1.vi)} học hỏi được rất nhiều kinh nghiệm về ${shortVi} từ ${s2.vi}.`,
        },
      ];

    case POS_PROFILES.VERB_ACTION:
      return [
        {
          tag: 'giao_tiep', fam: 'va_1',
          cn: `${tmFuture.cn}${s1.cn}计划${pl.cn}认真${w}一下。`,
          py: `${capFirst(tmFuture.py)} ${s1.py} jìhuà ${pl.py} rènzhēn ${py} yíxià.`,
          vi: `${capFirst(tmFuture.vi)}, ${s1.vi} dự định dành chút thời gian ${shortVi} thật kỹ ${pl.vi}.`,
        },
        {
          tag: 'thuong_mai', fam: 'va_2',
          cn: `跟合作伙伴对接时，最好提前${w}清楚。`,
          py: `Gēn hézuò huǒbàn duìjiē shí, zuìhǎo tíqián ${py} qīngchu.`,
          vi: `Khi làm việc với đối tác, tốt nhất nên ${shortVi} rõ ràng từ sớm.`,
        },
        {
          tag: 'nghi_van', fam: 'va_3',
          cn: `${s2.cn}${tmFuture.cn}有空一起${w}吗？`,
          py: `${capFirst(s2.py)} ${tmFuture.py} yǒukòng yìqǐ ${py} ma?`,
          vi: `${capFirst(tmFuture.vi)}, ${s2.vi} có rảnh cùng nhau ${shortVi} không?`,
        },
        {
          tag: 'phu_dinh', fam: 'va_4',
          cn: `情况还没核实好，先不要急着${w}。`,
          py: `Qíngkuàng hái méi héshí hǎo, xiān búyào jízhe ${py}.`,
          vi: `Chưa kiểm chứng xong tình hình thì khoan vội ${shortVi} nhé.`,
        },
        {
          tag: 'so_sanh', fam: 'va_5',
          cn: `${s1.cn}现在${w}得比以前熟练多了。`,
          py: `${capFirst(s1.py)} xiànzài ${py} de bǐ yǐqián shúliàn duō le.`,
          vi: `Bây giờ ${s1.vi} ${shortVi} thành thạo hơn trước nhiều rồi.`,
        },
        {
          tag: 'dieu_kien', fam: 'va_6',
          cn: `如果能及时${w}，就能省下不少时间和精力。`,
          py: `Rúguǒ néng jíshí ${py}, jiù néng shěngxià bùshǎo shíjiān hé jīnglì.`,
          vi: `Nếu kịp thời ${shortVi}, chúng ta sẽ đỡ tốn khối thời gian và công sức.`,
        },
        {
          tag: 'qua_khu', fam: 'va_7',
          cn: `${tmPast.cn}${s1.cn}已经顺利${w}完了，请放心。`,
          py: `${capFirst(tmPast.py)} ${s1.py} yǐjīng shùnlì ${py} wán le, qǐng fàngxīn.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} đã ${shortVi} xong xuôi rồi, cứ yên tâm nhé.`,
        },
        {
          tag: 'tuong_lai', fam: 'va_8',
          cn: `明天一早，${s1.cn}和${s2.cn}就开始${w}。`,
          py: `Míngtiān yìzǎo, ${s1.py} hé ${s2.py} jiù kāishǐ ${py}.`,
          vi: `Sáng mai sớm, ${s1.vi} cùng ${s2.vi} sẽ bắt đầu ${shortVi}.`,
        },
        {
          tag: 'doi_thoai', fam: 'va_9',
          cn: `A：这件事谁负责${w}？B：交给${s1.cn}来处理吧。`,
          py: `A: Zhè jiàn shì shéi fùzé ${py}? B: Jiāogěi ${s1.py} lái chǔlǐ ba.`,
          vi: `A: Việc này ai phụ trách ${shortVi}? B: Cứ để ${s1.vi} lo cho.`,
        },
        {
          tag: 'khuyen_nhu', fam: 'va_10',
          cn: `${pl.cn}一定要按步骤慢慢${w}，别漏掉关键点。`,
          py: `${capFirst(pl.py)} yídìng yào àn bùzhòu mànmàn ${py}, bié lòudiào guānjiàndiǎn.`,
          vi: `${capFirst(pl.vi)}, cứ ${shortVi} lần lượt từng bước để khỏi bỏ sót chi tiết quan trọng.`,
        },
        {
          tag: 'hoc_thuat', fam: 'va_11',
          cn: `${s2.cn}非常擅长${w}，大家都愿意向他请教。`,
          py: `${capFirst(s2.py)} fēicháng shàncháng ${py}, dàjiā dōu yuànyì xiàng tā qǐngjiào.`,
          vi: `${capFirst(s2.vi)} rất giỏi ${shortVi}, ai cũng hay hỏi kinh nghiệm.`,
        },
        {
          tag: 'giao_tiep', fam: 'va_12',
          cn: `正在${w}的时候，突然收到了一条新消息。`,
          py: `Zhèngzài ${py} de shíhou, tūrán shōudào le yì tiáo xīn xiāoxi.`,
          vi: `Đang lúc ${shortVi} thì bất ngờ nhận được tin nhắn mới.`,
        },
      ];

    case POS_PROFILES.ADJ_STATE:
      return [
        {
          tag: 'giao_tiep', fam: 'aj_1',
          cn: `${s1.cn}觉得这个方案非常${w}，大家都挺认可。`,
          py: `${capFirst(s1.py)} juéde zhège fāng'àn fēicháng ${py}, dàjiā dōu tǐng rènkě.`,
          vi: `${capFirst(s1.vi)} thấy phương án này rất ${shortVi}, mọi người đều đồng tình.`,
        },
        {
          tag: 'thuong_mai', fam: 'aj_2',
          cn: `这次整体的细节处理得特别${w}，客户很满意。`,
          py: `Zhè cì zhěngtǐ de xìjié chǔlǐ de tèbié ${py}, kèhù hěn mǎnyì.`,
          vi: `Đợt này các chi tiết được xử lý rất ${shortVi}, khách hàng cực kỳ ưng ý.`,
        },
        {
          tag: 'nghi_van', fam: 'aj_3',
          cn: `${s2.cn}觉得${tmFuture.cn}的安排够${w}了吗？`,
          py: `${capFirst(s2.py)} juéde ${tmFuture.py} de ānpái gòu ${py} le ma?`,
          vi: `${capFirst(s2.vi)} thấy lịch trình ${tmFuture.vi} đã đủ ${shortVi} chưa?`,
        },
        {
          tag: 'phu_dinh', fam: 'aj_4',
          cn: `目前的做法还不够${w}，需要再调整一下。`,
          py: `Mùqián de zuòfǎ hái búgòu ${py}, xūyào zài tiáozhěng yíxià.`,
          vi: `Cách làm hiện tại vẫn chưa đủ ${shortVi}, cần chỉnh lại thêm chút nữa.`,
        },
        {
          tag: 'so_sanh', fam: 'aj_5',
          cn: `改进以后，整体效果比之前更${w}了。`,
          py: `Gǎijìn yǐhòu, zhěngtǐ xiàoguǒ bǐ zhīqián gèng ${py} le.`,
          vi: `Sau khi cải thiện, kết quả chung trông ${shortVi} hơn trước hẳn.`,
        },
        {
          tag: 'dieu_kien', fam: 'aj_6',
          cn: `如果条件能再${w}一点，合作成功率会更高。`,
          py: `Rúguǒ tiáojiàn néng zài ${py} yìdiǎn, hézuò chénggōnglǜ huì gèng gāo.`,
          vi: `Nếu điều kiện ${shortVi} hơn chút nữa thì khả năng chốt hợp tác sẽ cao hơn nhiều.`,
        },
        {
          tag: 'qua_khu', fam: 'aj_7',
          cn: `${tmPast.cn}${plPhys.cn}的气氛一直很${w}。`,
          py: `${capFirst(tmPast.py)} ${plPhys.py} de qìfēn yìzhí hěn ${py}.`,
          vi: `${capFirst(tmPast.vi)}, bầu không khí ${plPhys.vi} lúc nào cũng rất ${shortVi}.`,
        },
        {
          tag: 'tuong_lai', fam: 'aj_8',
          cn: `相信过一段时间，情况会越来越${w}。`,
          py: `Xiāngxìn guò yí duàn shíjiān, qíngkuàng huì yuèláiyuè ${py}.`,
          vi: `Tin rằng thêm một thời gian nữa, tình hình sẽ ngày càng ${shortVi}.`,
        },
        {
          tag: 'doi_thoai', fam: 'aj_9',
          cn: `A：你对新版本满意吗？B：挺满意的，看起来很${w}。`,
          py: `A: Nǐ duì xīn bǎnběn mǎnyì ma? B: Tǐng mǎnyì de, kàn qǐlái hěn ${py}.`,
          vi: `A: Bạn ưng bản mới không? B: Khá hài lòng, trông rất ${shortVi}.`,
        },
        {
          tag: 'giao_tiep', fam: 'aj_10',
          cn: `这个设计既实用又${w}，非常适合日常使用。`,
          py: `Zhège shèjì jì shíyòng yòu ${py}, fēicháng shìhé rìcháng shǐyòng.`,
          vi: `Thiết kế này vừa thực dụng vừa ${shortVi}, rất hợp dùng mỗi ngày.`,
        },
        {
          tag: 'khuyen_nhu', fam: 'aj_11',
          cn: `处理重要事情时，整体节奏尽量保持${w}。`,
          py: `Chǔlǐ zhòngyào shìqing shí, zhěngtǐ jiézòu jǐnliàng bǎochí ${py}.`,
          vi: `Khi giải quyết việc quan trọng, nên giữ nhịp độ luôn ${shortVi}.`,
        },
        {
          tag: 'hoc_thuat', fam: 'aj_12',
          cn: `用“很${w}”来描述这种状态，听起来特别贴切。`,
          py: `Yòng "hěn ${py}" lái miáoshù zhè zhǒng zhuàngtài, tīng qǐlái tèbié tiēqiè.`,
          vi: `Dùng cụm "rất ${shortVi}" để tả trạng thái này nghe rất sát nghĩa.`,
        },
      ];

    case POS_PROFILES.MEASURE_WORD:
      return [
        {
          tag: 'giao_tiep', fam: 'mw_1',
          cn: `请给${s1.cn}一${w}，谢谢你的热心帮忙。`,
          py: `Qǐng gěi ${s1.py} yī ${py}, xièxie nǐ de rèxīn bāngmáng.`,
          vi: `Làm ơn đưa giúp ${s1.vi} một ${shortVi}, cảm ơn bạn đã nhiệt tình hỗ trợ.`,
        },
        {
          tag: 'thuong_mai', fam: 'mw_2',
          cn: `这三${w}整理好的资料已经发给同事了。`,
          py: `Zhè sān ${py} zhěnglǐ hǎo de zīliào yǐjīng fāgěi tóngshì le.`,
          vi: `Ba ${shortVi} tài liệu soạn sẵn này đã được gửi sang cho đồng nghiệp rồi.`,
        },
        {
          tag: 'nghi_van', fam: 'mw_3',
          cn: `${tmFuture.cn}我们一共需要准备几${w}？`,
          py: `${capFirst(tmFuture.py)} wǒmen yígòng xūyào zhǔnbèi jǐ ${py}?`,
          vi: `${capFirst(tmFuture.vi)} chúng ta cần chuẩn bị tổng cộng mấy ${shortVi}?`,
        },
        {
          tag: 'phu_dinh', fam: 'mw_4',
          cn: `这里连一${w}多余的都没有剩下。`,
          py: `Zhèlǐ lián yī ${py} duōyú de dōu méiyǒu shèngxià.`,
          vi: `Ở đây chẳng còn thừa lại lấy một ${shortVi} nào cả.`,
        },
        {
          tag: 'so_sanh', fam: 'mw_5',
          cn: `这一${w}比那一${w}更适合新项目。`,
          py: `Zhè yī ${py} bǐ nà yī ${py} gèng shìhé xīn xiàngmù.`,
          vi: `${capFirst(shortVi)} này hợp với dự án mới hơn ${shortVi} kia.`,
        },
        {
          tag: 'qua_khu', fam: 'mw_6',
          cn: `${tmPast.cn}${s1.cn}刚清点了两${w}新到的物品。`,
          py: `${capFirst(tmPast.py)} ${s1.py} gāng qīngdiǎn le liǎng ${py} xīn dào de wùpǐn.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} vừa kiểm đếm xong hai ${shortVi} hàng mới về.`,
        },
        {
          tag: 'doi_thoai', fam: 'mw_7',
          cn: `A：你要哪一${w}？B：就选左边那一${w}吧。`,
          py: `A: Nǐ yào nǎ yī ${py}? B: Jiù xuǎn zuǒbiān nà yī ${py} ba.`,
          vi: `A: Bạn lấy ${shortVi} nào? B: Chọn ${shortVi} bên trái đi.`,
        },
        {
          tag: 'hoc_thuat', fam: 'mw_8',
          cn: `量词“${w}”常放在数词后面，组成“一${w}”的常用结构。`,
          py: `Liàngcí "${py}" cháng fàng zài shùcí hòumiàn, zǔchéng "yī ${py}" de chángyòng jiégòu.`,
          vi: `Lượng từ "${w}" (${shortVi}) đứng sau số từ, tạo thành cụm quen thuộc "一${w}".`,
        },
        {
          tag: 'dieu_kien', fam: 'mw_9',
          cn: `如果每一${w}都核对仔细，后面就不容易出错。`,
          py: `Rúguǒ měi yī ${py} dōu héduì zǐxì, hòumiàn jiù bù róngyì chūcuò.`,
          vi: `Nếu đối chiếu cẩn thận từng ${shortVi} một thì về sau rất ít khi nhầm lẫn.`,
        },
        {
          tag: 'tuong_lai', fam: 'mw_10',
          cn: `下周${s1.cn}会再补充五${w}备用。`,
          py: `Xiàzhōu ${s1.py} huì zài bǔchōng wǔ ${py} bèiyòng.`,
          vi: `Tuần sau ${s1.vi} sẽ bổ sung thêm năm ${shortVi} dự phòng.`,
        },
      ];

    case POS_PROFILES.IDIOM_4CHAR:
      return [
        {
          tag: 'giao_tiep', fam: 'id_1',
          cn: `${s2.cn}用“${w}”来形容这次难忘的经历。`,
          py: `${capFirst(s2.py)} yòng "${py}" lái xíngróng zhè cì nánwàng de jīnglì.`,
          vi: `${capFirst(s2.vi)} dùng thành ngữ "${w}" (${shortVi}) để tả trải nghiệm khó quên lần này.`,
        },
        {
          tag: 'hoc_thuat', fam: 'id_2',
          cn: `在作文里恰当运用“${w}”，句子会更有表现力。`,
          py: `Zài zuòwén lǐ qiàdàng yùnyòng "${py}", jùzi huì gèng yǒu biǎoxiànlì.`,
          vi: `Lồng khéo thành ngữ "${w}" (${shortVi}) vào bài viết sẽ giúp câu văn giàu sức gợi hơn hẳn.`,
        },
        {
          tag: 'doi_thoai', fam: 'id_3',
          cn: `A：这种情况怎么形容最贴切？B：正好可以用“${w}”。`,
          py: `A: Zhè zhǒng qíngkuàng zěnme xíngróng zuì tiēqiè? B: Zhènghǎo kěyǐ yòng "${py}".`,
          vi: `A: Tình huống này tả thế nào cho sát nhất? B: Dùng đúng thành ngữ "${w}" (${shortVi}) là chuẩn nhất.`,
        },
        {
          tag: 'thuong_mai', fam: 'id_4',
          cn: `做项目讲究踏实，千万别忘了“${w}”背后的道理。`,
          py: `Zuò xiàngmù jiǎngjiu tāshi, qiānwàn bié wàng le "${py}" bèihòu de dàolǐ.`,
          vi: `Làm dự án cần sự chắc chắn, rất nên nhớ bài học đằng sau thành ngữ "${w}" (${shortVi}).`,
        },
        {
          tag: 'nghi_van', fam: 'id_5',
          cn: `你知道成语“${w}”最初是怎么来的吗？`,
          py: `Nǐ zhīdào chéngyǔ "${py}" zuìchū shì zěnme lái de ma?`,
          vi: `Bạn có biết nguồn gốc ban đầu của thành ngữ "${w}" (${shortVi}) không?`,
        },
        {
          tag: 'phu_dinh', fam: 'id_6',
          cn: `如果不懂“${w}”的典故，很容易用错场合。`,
          py: `Rúguǒ bù dǒng "${py}" de diǎngù, hěn róngyì yòngcuò chǎnghé.`,
          vi: `Nếu chưa hiểu điển tích của "${w}" (${shortVi}) thì rất dễ dùng sai hoàn cảnh.`,
        },
        {
          tag: 'so_sanh', fam: 'id_7',
          cn: `比起大段解释，直接说一句“${w}”更简练有力。`,
          py: `Bǐqǐ dàduàn jiěshì, zhíjiē shuō yí jù "${py}" gèng jiǎnliàn yǒulì.`,
          vi: `So với giải thích dài dòng, nói gọn một câu "${w}" (${shortVi}) súc tích hơn nhiều.`,
        },
        {
          tag: 'qua_khu', fam: 'id_8',
          cn: `${tmPast.cn}${s1.cn}${plPhys.cn}刚学完四字成语“${w}”。`,
          py: `${capFirst(tmPast.py)} ${s1.py} ${plPhys.py} gāng xuéwán sìzì chéngyǔ "${py}".`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} vừa học xong thành ngữ bốn chữ "${w}" (${shortVi}) ${plPhys.vi}.`,
        },
        {
          tag: 'dieu_kien', fam: 'id_9',
          cn: `如果演讲时顺手引用“${w}”，听众会印象深刻。`,
          py: `Rúguǒ yǎnjiǎng shí shùnshǒu yǐnyòng "${py}", tīngzhòng huì yìnxiàng shēnkè.`,
          vi: `Nếu lúc thuyết trình biết dẫn khéo "${w}" (${shortVi}), người nghe sẽ nhớ rất lâu.`,
        },
        {
          tag: 'tuong_lai', fam: 'id_10',
          cn: `下次写总结报告时，${s1.cn}也想用上“${w}”。`,
          py: `Xiàcì xiě zǒngjié bàogào shí, ${s1.py} yě xiǎng yòngshàng "${py}".`,
          vi: `Lần tới viết báo cáo tổng kết, ${s1.vi} cũng muốn vận dụng "${w}" (${shortVi}).`,
        },
      ];

    case POS_PROFILES.PROPER_SURNAME:
      return [
        {
          tag: 'giao_tiep', fam: 'ps_1',
          cn: `那位姓“${w}”的经理在行业里经验非常丰富。`,
          py: `Nà wèi xìng "${py}" de jīnglǐ zài hángyè lǐ jīngyàn fēicháng fēngfù.`,
          vi: `Vị quản lý mang họ "${w}" (${shortVi}) có rất nhiều kinh nghiệm trong ngành.`,
        },
        {
          tag: 'doi_thoai', fam: 'ps_2',
          cn: `A：请问您贵姓？B：免贵姓${w}，很高兴认识您。`,
          py: `A: Qǐngwèn nín guìxìng? B: Miǎnguì xìng ${py}, hěn gāoxìng rènshi nín.`,
          vi: `A: Xin hỏi quý danh của anh/chị? B: Tôi họ ${w}, rất vui được làm quen.`,
        },
        {
          tag: 'thuong_mai', fam: 'ps_3',
          cn: `${tmPast.cn}${w}先生已经把新的资料发到邮箱里了。`,
          py: `${capFirst(tmPast.py)} ${py} xiānsheng yǐjīng bǎ xīn de zīliào fādào yóuxiāng lǐ le.`,
          vi: `${capFirst(tmPast.vi)}, anh ${w} đã gửi tài liệu mới vào hộp thư rồi.`,
        },
        {
          tag: 'nghi_van', fam: 'ps_4',
          cn: `在你的朋友里，有人姓“${w}”吗？`,
          py: `Zài nǐ de péngyou lǐ, yǒurén xìng "${py}" ma?`,
          vi: `Trong nhóm bạn của bạn có ai mang họ "${w}" không?`,
        },
        {
          tag: 'hoc_thuat', fam: 'ps_5',
          cn: `在中文姓氏文化里，“${w}”是一个值得认识的姓。`,
          py: `Zài Zhōngwén xìngshì wénhuà lǐ, "${py}" shì yí gè zhíde rènshi de xìng.`,
          vi: `Trong văn hóa họ tên Trung Hoa, "${w}" là một dòng họ đáng biết.`,
        },
        {
          tag: 'qua_khu', fam: 'ps_6',
          cn: `${tmPast.cn}${s1.cn}${plPhys.cn}认识了一位热情的${w}老师。`,
          py: `${capFirst(tmPast.py)} ${s1.py} ${plPhys.py} rènshi le yí wèi rèqíng de ${py} lǎoshī.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} quen một thầy giáo họ ${w} rất nhiệt tình ${plPhys.vi}.`,
        },
        {
          tag: 'tuong_lai', fam: 'ps_7',
          cn: `明天下午${w}女士会来公司洽谈合作细节。`,
          py: `Míngtiān xiàwǔ ${py} nǚshì huì lái gōngsī qiàtán hézuò xìjié.`,
          vi: `Chiều mai chị ${w} sẽ qua công ty bàn chi tiết hợp tác.`,
        },
        {
          tag: 'phu_dinh', fam: 'ps_8',
          cn: `不要把姓氏“${w}”的声调读错，称呼对方才显礼貌。`,
          py: `Búyào bǎ xìngshì "${py}" de shēngdiào dúcuò, chēnghu duìfāng cái xiǎn lǐmào.`,
          vi: `Đừng đọc nhầm thanh điệu của họ "${w}" để xưng hô thật lịch sự.`,
        },
      ];

    case POS_PROFILES.PROPER_GEO_NAME:
      return [
        {
          tag: 'giao_tiep', fam: 'pg_1',
          cn: `很多朋友都听说过“${w}”，还想去那里看看。`,
          py: `Hěn duō péngyou dōu tīngshuō guò "${py}", hái xiǎng qù nàlǐ kànkan.`,
          vi: `Rất nhiều bạn bè đều biết đến "${w}" (${shortVi}) và muốn ghé thăm một lần.`,
        },
        {
          tag: 'thuong_mai', fam: 'pg_2',
          cn: `我们有不少合作伙伴和优质货源都来自“${w}”。`,
          py: `Wǒmen yǒu bùshǎo hézuò huǒbàn hé yōuzhì huòyuán dōu láizì "${py}".`,
          vi: `Chúng tôi có khá nhiều đối tác và nguồn hàng tốt đến từ "${w}" (${shortVi}).`,
        },
        {
          tag: 'nghi_van', fam: 'pg_3',
          cn: `${s2.cn}以前去过或者查过关于“${w}”的资料吗？`,
          py: `${capFirst(s2.py)} yǐqián qùguò huòzhě cháguò guānyú "${py}" de zīliào ma?`,
          vi: `${capFirst(s2.vi)} từng đến hoặc tìm hiểu thông tin về "${w}" (${shortVi}) chưa?`,
        },
        {
          tag: 'qua_khu', fam: 'pg_4',
          cn: `${tmPast.cn}${s1.cn}在网上看了一篇介绍“${w}”的文章。`,
          py: `${capFirst(tmPast.py)} ${s1.py} zài wǎngshàng kàn le yì piān jièshào "${py}" de wénzhāng.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} đọc được một bài giới thiệu khá hay về "${w}" (${shortVi}) trên mạng.`,
        },
        {
          tag: 'doi_thoai', fam: 'pg_5',
          cn: `A：你对“${w}”印象怎么样？B：非常有名，发展很快。`,
          py: `A: Nǐ duì "${py}" yìnxiàng zěnmeyàng? B: Fēicháng yǒumíng, fāzhǎn hěn kuài.`,
          vi: `A: Bạn thấy "${w}" (${shortVi}) thế nào? B: Rất nổi tiếng và phát triển cực nhanh.`,
        },
        {
          tag: 'tuong_lai', fam: 'pg_6',
          cn: `有机会的话，${s1.cn}想去“${w}”实地考察一趟。`,
          py: `Yǒu jīhuì de huà, ${s1.py} xiǎng qù "${py}" shídì kǎochá yí tàng.`,
          vi: `Nếu có dịp, ${s1.vi} muốn tới "${w}" (${shortVi}) khảo sát thực tế một chuyến.`,
        },
        {
          tag: 'so_sanh', fam: 'pg_7',
          cn: `现在的“${w}”比十年前热闹多了。`,
          py: `Xiànzài de "${py}" bǐ shí nián qián rènao duō le.`,
          vi: `"${w}" (${shortVi}) bây giờ nhộn nhịp hơn mười năm trước rất nhiều.`,
        },
        {
          tag: 'hoc_thuat', fam: 'pg_8',
          cn: `在地图和新闻里，经常能看到专有名词“${w}”。`,
          py: `Zài dìtú hé xīnwén lǐ, jīngcháng néng kàndào zhuānyǒu míngcí "${py}".`,
          vi: `Trên bản đồ và tin tức rất hay bắt gặp tên riêng "${w}" (${shortVi}).`,
        },
      ];

    case POS_PROFILES.FUNCTION_WORD:
      return [
        {
          tag: 'hoc_thuat', fam: 'fw_1',
          cn: `在日常口语里，虚词“${w}”能让整句话衔接得更自然。`,
          py: `Zài rìcháng kǒuyǔ lǐ, xūcí "${py}" néng ràng zhěng jù huà xiánjiē de gèng zìrán.`,
          vi: `Trong khẩu ngữ hằng ngày, hư từ "${w}" (${shortVi}) giúp câu nối ý tự nhiên hơn.`,
        },
        {
          tag: 'giao_tiep', fam: 'fw_2',
          cn: `说话时准确用上“${w}”，对方一下子就能听懂重点。`,
          py: `Shuōhuà shí zhǔnquè yòngshàng "${py}", duìfāng yíxiàzi jiù néng tīngdǒng zhòngdiǎn.`,
          vi: `Khi nói mà dùng chuẩn "${w}" (${shortVi}), người nghe sẽ nắm ngay trọng tâm.`,
        },
        {
          tag: 'thuong_mai', fam: 'fw_3',
          cn: `写商务邮件时，“${w}”常用来理顺句子的逻辑关系。`,
          py: `Xiě shāngwù yóujiàn shí, "${py}" cháng yònglái lǐshùn jùzi de luójí guānxì.`,
          vi: `Khi viết email công việc, "${w}" (${shortVi}) thường dùng để làm rõ mạch logic của câu.`,
        },
        {
          tag: 'nghi_van', fam: 'fw_4',
          cn: `你知道“${w}”在句子里通常放在什么位置吗？`,
          py: `Nǐ zhīdào "${py}" zài jùzi lǐ tōngcháng fàng zài shénme wèizhi ma?`,
          vi: `Bạn có biết "${w}" (${shortVi}) thường đứng ở vị trí nào trong câu không?`,
        },
        {
          tag: 'phu_dinh', fam: 'fw_5',
          cn: `用“${w}”时别放错位置，不然语气会有点别扭。`,
          py: `Yòng "${py}" shí bié fàngcuò wèizhi, bùrán yǔqì huì yǒudiǎn bièniu.`,
          vi: `Dùng "${w}" (${shortVi}) nhớ đặt đúng vị trí, kẻo nghe sắc thái hơi gượng.`,
        },
        {
          tag: 'doi_thoai', fam: 'fw_6',
          cn: `A：“${w}”一般怎么用？B：多看几个完整例句就明白了。`,
          py: `A: "${py}" yìbān zěnme yòng? B: Duō kàn jǐ gè wánzhěng lìjù jiù míngbai le.`,
          vi: `A: Từ "${w}" (${shortVi}) thường dùng ra sao? B: Xem vài câu ví dụ trọn vẹn là hiểu ngay.`,
        },
        {
          tag: 'so_sanh', fam: 'fw_7',
          cn: `加上“${w}”之后，这句话比原来更有条理。`,
          py: `Jiāshàng "${py}" zhīhòu, zhè jù huà bǐ yuánlái gèng yǒu tiáolǐ.`,
          vi: `Thêm "${w}" (${shortVi}) vào rồi, câu này mạch lạc hơn bản gốc rõ rệt.`,
        },
        {
          tag: 'qua_khu', fam: 'fw_8',
          cn: `${tmPast.cn}${s1.cn}专门练习了“${w}”的常见搭配。`,
          py: `${capFirst(tmPast.py)} ${s1.py} zhuānmén liànxí le "${py}" de chángjiàn dāpèi.`,
          vi: `${capFirst(tmPast.vi)}, ${s1.vi} đã luyện riêng các cách kết hợp quen thuộc của "${w}" (${shortVi}).`,
        },
      ];

    case POS_PROFILES.SEE_ALSO_ARCHAIC:
    default:
      return [
        {
          tag: 'hoc_thuat', fam: 'sa_1',
          cn: `在古籍或字典里偶尔能看到异体字“${w}”。`,
          py: `Zài gǔjí huò zìdiǎn lǐ ǒu'ěr néng kàndào yìtǐzì "${py}".`,
          vi: `Trong sách cổ hoặc từ điển đôi khi sẽ gặp chữ dị thể "${w}" (${shortVi}).`,
        },
        {
          tag: 'so_sanh', fam: 'sa_2',
          cn: `了解“${w}”与现代常用字的对应关系，阅读老文献更轻松。`,
          py: `Liǎojiě "${py}" yǔ xiàndài chángyòngzì de duìyìng guānxì, yuèdú lǎo wénxiàn gèng qīngsōng.`,
          vi: `Hiểu mối tương ứng giữa "${w}" (${shortVi}) với chữ hiện đại giúp đọc tài liệu cổ nhẹ nhàng hơn.`,
        },
        {
          tag: 'giao_tiep', fam: 'sa_3',
          cn: `${s1.cn}${plPhys.cn}查词典时顺便认识了“${w}”。`,
          py: `${capFirst(s1.py)} ${plPhys.py} chá cídiǎn shí shùnbiàn rènshi le "${py}".`,
          vi: `${capFirst(s1.vi)} tình cờ biết thêm chữ "${w}" (${shortVi}) lúc tra từ điển ${plPhys.vi}.`,
        },
        {
          tag: 'nghi_van', fam: 'sa_4',
          cn: `你在书法作品里见过“${w}”这种写法吗？`,
          py: `Nǐ zài shūfǎ zuòpǐn lǐ jiànguò "${py}" zhè zhǒng xiěfǎ ma?`,
          vi: `Bạn đã từng bắt gặp cách viết "${w}" (${shortVi}) trong tác phẩm thư pháp chưa?`,
        },
        {
          tag: 'phu_dinh', fam: 'sa_5',
          cn: `现代日常打字通常不用“${w}”，但认得它很有帮助。`,
          py: `Xiàndài rìcháng dǎzì tōngcháng búyòng "${py}", dàn rènde tā hěn yǒu bāngzhù.`,
          vi: `Gõ chữ hằng ngày ít khi dùng "${w}" (${shortVi}), nhưng nhận mặt chữ vẫn rất có ích.`,
        },
        {
          tag: 'doi_thoai', fam: 'sa_6',
          cn: `A：“${w}”这个字怎么读？B：读作 ${py}，常见于词典对照。`,
          py: `A: "${py}" zhège zì zěnme dú? B: Dúzuò ${py}, chángjiàn yú cídiǎn duìzhào.`,
          vi: `A: Chữ "${w}" đọc thế nào? B: Đọc là ${py}, hay gặp khi tra cứu đối chiếu từ điển.`,
        },
      ];
  }
}

// Lazy per-template factory tables so each word invokes ONLY the 10 chosen frames (~15x fewer allocations!)
const UNIVERSAL_FRAME_FNS = [
  ({ w, py, shortVi, s1, tmPast, plCtx }) => ({
    tag: 'giao_tiep', fam: 'u_comm_1',
    cn: `${tmPast.cn}${s1.cn}${plCtx.cn}提到了“${w}”。`,
    py: `${capFirst(tmPast.py)} ${s1.py} ${plCtx.py} tídào le "${py}".`,
    vi: `${capFirst(tmPast.vi)}, ${s1.vi} có nhắc tới "${shortVi}" ${plCtx.vi}.`,
  }),
  ({ w, py, shortVi, s1 }) => ({
    tag: 'giao_tiep', fam: 'u_b2b_1',
    cn: `在日常表达和书面总结里，${s1.cn}经常会用到“${w}”。`,
    py: `Zài rìcháng biǎodá hé shūmiàn zǒngjié lǐ, ${s1.py} jīngcháng huì yòngdào "${py}".`,
    vi: `Khi nói chuyện hay viết tóm tắt, ${s1.vi} rất hay dùng đến từ "${shortVi}".`,
  }),
  ({ w, py, shortVi, s1 }) => ({
    tag: 'phu_dinh', fam: 'u_neg_1',
    cn: `${s1.cn}以前不太熟悉“${w}”，现在终于记牢了。`,
    py: `${capFirst(s1.py)} yǐqián bú tài shúxī "${py}", xiànzài zhōngyú jìláo le.`,
    vi: `Trước đây ${s1.vi} chưa quen dùng "${shortVi}", giờ thì nhớ chắc rồi.`,
  }),
  ({ w, py, shortVi, s2, plCtx }) => ({
    tag: 'nghi_van', fam: 'u_q_1',
    cn: `请问${s2.cn}${plCtx.cn}听说过“${w}”吗？`,
    py: `Qǐngwèn ${s2.py} ${plCtx.py} tīngshuō guò "${py}" ma?`,
    vi: `Xin hỏi ${s2.vi} từng nghe nhắc đến "${shortVi}" ${plCtx.vi} chưa?`,
  }),
  ({ w, py, shortVi, s1 }) => ({
    tag: 'so_sanh', fam: 'u_cmp_1',
    cn: `${s1.cn}觉得这个例句里的“${w}”比教材里更自然。`,
    py: `${capFirst(s1.py)} juéde zhège lìjù lǐ de "${py}" bǐ jiàocái lǐ gèng zìrán.`,
    vi: `${capFirst(s1.vi)} thấy cách dùng "${shortVi}" trong câu này tự nhiên hơn trong sách giáo khoa.`,
  }),
  ({ w, py, shortVi, s1 }) => ({
    tag: 'dieu_kien', fam: 'u_cond_1',
    cn: `如果${s1.cn}每天复习“${w}”，口语表达就会更地道。`,
    py: `Rúguǒ ${s1.py} měitiān fùxí "${py}", kǒuyǔ biǎodá jiù huì gèng dìdào.`,
    vi: `Nếu ${s1.vi} ôn từ "${shortVi}" mỗi ngày thì cách nói tiếng Trung sẽ tự nhiên hơn hẳn.`,
  }),
  ({ w, py, shortVi, s1, tmPast, plCtx }) => ({
    tag: 'qua_khu', fam: 'u_past_1',
    cn: `${tmPast.cn}${s1.cn}${plCtx.cn}专门整理了“${w}”的例句。`,
    py: `${capFirst(tmPast.py)} ${s1.py} ${plCtx.py} zhuānmén zhěnglǐ le "${py}" de lìjù.`,
    vi: `${capFirst(tmPast.vi)}, ${s1.vi} đã hệ thống lại các ví dụ về "${shortVi}" ${plCtx.vi}.`,
  }),
  ({ w, py, shortVi, s1 }) => ({
    tag: 'tuong_lai', fam: 'u_fut_1',
    cn: `接下来${s1.cn}打算把“${w}”用到实际对话中。`,
    py: `Jiēxiàlái ${s1.py} dǎsuàn bǎ "${py}" yòngdào shíjì duìhuà zhōng.`,
    vi: `Sắp tới ${s1.vi} dự định áp dụng "${shortVi}" vào hội thoại thực tế.`,
  }),
  ({ w, py, shortVi }) => ({
    tag: 'doi_thoai', fam: 'u_dial_1',
    cn: `A：“${w}”是什么意思？B：就是“${w}”，平时交流很常用。`,
    py: `A: "${py}" shì shénme yìsi? B: Jiùshì "${py}", píngshí jiāoliú hěn chángyòng.`,
    vi: `A: Từ "${w}" nghĩa là gì vậy? B: Nghĩa là "${shortVi}", giao tiếp hằng ngày dùng rất nhiều.`,
  }),
  ({ w, py, shortVi, s1, tmFuture }) => ({
    tag: 'hoc_thuat', fam: 'u_study_1',
    cn: `${s1.cn}把“${w}”放进了生词本，${tmFuture.cn}再巩固一遍。`,
    py: `${capFirst(s1.py)} bǎ "${py}" fàng jìn le shēngcíběn, ${tmFuture.py} zài gǒnggù yí biàn.`,
    vi: `${capFirst(s1.vi)} đã lưu "${shortVi}" vào sổ từ vựng, ${tmFuture.vi} ôn lại thêm một lượt.`,
  }),
  ({ w, py, shortVi }) => ({
    tag: 'khuyen_nhu', fam: 'u_adv_1',
    cn: `遇到“${w}”的时候，先结合上下文理解意思。`,
    py: `Yùdào "${py}" de shíhou, xiān jiéhé shàngxiàwén lǐjiě yìsi.`,
    vi: `Khi gặp "${shortVi}", hãy dựa vào ngữ cảnh trước sau để hiểu đúng sắc thái.`,
  }),
  ({ w, py, shortVi, s2 }) => ({
    tag: 'hoc_thuat', fam: 'u_b2b_2',
    cn: `${s2.cn}发来的学习笔记里清楚标出了“${w}”。`,
    py: `${capFirst(s2.py)} fālái de xuéxí bǐjì lǐ qīngchu biāochū le "${py}".`,
    vi: `Trong ghi chú học tập ${s2.vi} gửi sang có đánh dấu rất rõ từ "${shortVi}".`,
  }),
  ({ w, py, shortVi }) => ({
    tag: 'doi_thoai', fam: 'u_dial_2',
    cn: `A：这个句子能用“${w}”吗？B：可以，这样说很顺口。`,
    py: `A: Zhège jùzi néng yòng "${py}" ma? B: Kěyǐ, zhèyàng shuō hěn shùnkǒu.`,
    vi: `A: Câu này có dùng "${shortVi}" được không? B: Được chứ, nói như vậy rất xuôi tai.`,
  }),
  ({ w, py, shortVi }) => ({
    tag: 'nghi_van', fam: 'u_q_2',
    cn: `你能不能用“${w}”造一个简单又实用的句子？`,
    py: `Nǐ néng bù néng yòng "${py}" zào yí gè jiǎndān yòu shíyòng de jùzi?`,
    vi: `Bạn có thể đặt một câu ngắn gọn, thực tế với "${shortVi}" không?`,
  }),
  ({ w, py, shortVi }) => ({
    tag: 'phu_dinh', fam: 'u_neg_2',
    cn: `如果不注意语境，“${w}”就容易被误解。`,
    py: `Rúguǒ bù zhùyì yǔjìng, "${py}" jiù róngyì bèi wùjiě.`,
    vi: `Nếu không để ý ngữ cảnh thì "${shortVi}" rất dễ bị hiểu nhầm.`,
  }),
  ({ w, py, shortVi, s1, s2, tmPast }) => ({
    tag: 'giao_tiep', fam: 'u_comm_2',
    cn: `${tmPast.cn}${s1.cn}和${s2.cn}讨论了“${w}”的实际例子。`,
    py: `${capFirst(tmPast.py)} ${s1.py} hé ${s2.py} tǎolùn le "${py}" de shíjì lìzi.`,
    vi: `${capFirst(tmPast.vi)}, ${s1.vi} cùng ${s2.vi} trao đổi thêm vài ví dụ thực tế về "${shortVi}".`,
  }),
];

function buildTenExamplesV3(wordObj, profile, seed, prng, relatedWords) {
  const w = wordObj.w;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const mw = getFirstMeasureWord(wordObj);
  const cmp = (wordObj.cmp || []).find((c) => c && c.w && c.w !== w)
    || relatedWords.find((r) => r.relation === 'compound' && r.w !== w)
    || null;
  const syn = (wordObj.syn || []).find((s) => s && s.w && s.w !== w)
    || relatedWords.find((r) => r.relation === 'synonym' && r.w !== w)
    || null;

  const collected = [];
  const seenCn = new Set();

  const pushExample = (cnRaw, pyRaw, viRaw, contextTag, source, templateFamily, needsPolish = false) => {
    const cn = String(cnRaw || '').trim();
    if (!cn || seenCn.has(cn) || cn.includes(SYNTHETIC_YONGFA_STR)) return false;
    seenCn.add(cn);
    const finalPy = String(pyRaw || '').trim() || synthesizePinyinFast(cn, wordObj);
    const finalVi = needsPolish
      ? polishExerciseSentenceVi(viRaw || `Ví dụ minh họa cách dùng từ "${w}" (${shortVi}).`, w)
      : String(viRaw || `Ví dụ minh họa cách dùng từ "${w}" (${shortVi}).`).trim();
    collected.push({
      id: `ex_${fnv1a32(`${w}:${seed}:${collected.length}`).toString(36)}`,
      cn,
      tr: toTraditional(cn),
      py: finalPy,
      vi: finalVi,
      context_tag: contextTag || 'giao_tiep',
      source: source || 'procedural',
      template_family: templateFamily || 'procedural',
    });
    return true;
  };

  // 1. Authentic dictionary/curated examples (seed=0 keeps up to 3; seed>0 keeps <= 1 for >=80% divergence)
  const maxDictKeep = seed === 0 ? 3 : (seed % 4 === 0 ? 1 : 0);
  if (maxDictKeep > 0) {
    const rawDictExs = [];
    for (const group of wordObj.pos_defs || []) {
      for (const item of group?.items || []) {
        for (const ex of item?.examples || []) {
          if (ex?.cn && !String(ex.cn).includes(SYNTHETIC_YONGFA_STR)) {
            rawDictExs.push({ ...ex, src: ex.py ? 'curated' : 'dictionary' });
          }
        }
      }
    }
    if (Array.isArray(wordObj.examples)) {
      for (const ex of wordObj.examples) {
        if (ex?.cn && !String(ex.cn).includes(SYNTHETIC_YONGFA_STR)) {
          rawDictExs.push({ ...ex, src: ex.source || 'dictionary' });
        }
      }
    }
    const orderedDict = seed === 0 ? rawDictExs : shuffleWithPrng(rawDictExs, prng);
    for (let i = 0; i < orderedDict.length && collected.length < maxDictKeep; i += 1) {
      const ex = orderedDict[i];
      pushExample(ex.cn, ex.py, ex.vi, 'tu_dien', ex.src, 'dict_native', true);
    }
  }

  // 2. Single-pass combinatorial generation: pick 2 distinct slot packs for profile frames + lazy universal fns!
  const concreteSubtype = profile === POS_PROFILES.NOUN_CONCRETE ? classifyConcreteSubtype(wordObj) : '';
  const makeCtx = () => {
    const i1 = randInt(prng, SUBJECT_SLOTS.length);
    const i2 = (i1 + 1 + randInt(prng, SUBJECT_SLOTS.length - 1)) % SUBJECT_SLOTS.length;
    return {
      w, py, shortVi, mw, cmp, syn, concreteSubtype,
      s1: SUBJECT_SLOTS[i1],
      s2: SUBJECT_SLOTS[i2],
      tmPast: PAST_TIME_SLOTS[randInt(prng, PAST_TIME_SLOTS.length)],
      tmHabit: HABIT_TIME_SLOTS[randInt(prng, HABIT_TIME_SLOTS.length)],
      tmFuture: FUTURE_TIME_SLOTS[randInt(prng, FUTURE_TIME_SLOTS.length)],
      plPhys: PHYSICAL_PLACE_SLOTS[randInt(prng, PHYSICAL_PLACE_SLOTS.length)],
      plCtx: CONTEXT_PLACE_SLOTS[randInt(prng, CONTEXT_PLACE_SLOTS.length)],
    };
  };

  // Build profile frames ONCE with slot pack A and ONCE with slot pack B (only 2 calls instead of 10!)
  const profA = buildProfileFrames(profile, makeCtx());
  const profB = buildProfileFrames(profile, makeCtx());
  const profIndices = shuffleWithPrng(profA.map((_, idx) => idx), prng);
  const univIndices = shuffleWithPrng(UNIVERSAL_FRAME_FNS.map((_, idx) => idx), prng);

  // Add compound/synonym bonus slots if available
  const extraDynamic = [];
  if (cmp) {
    const cmpVi = shortGlossV3(cmp.vi, 30);
    const cmpPy = cmp.py || synthesizePinyinFast(cmp.w, cmp);
    const cCtx = makeCtx();
    extraDynamic.push({
      tag: 'tu_ghep', fam: 'u_cmp_word_1', src: 'compound',
      cn: `记住“${w}”以后，很快就能掌握常用词“${cmp.w}”。`,
      py: `Jìzhù "${py}" yǐhòu, hěn kuài jiù néng zhǎngwò chángyòngcí "${cmpPy}".`,
      vi: `Nhớ được "${shortVi}" rồi, bạn sẽ nắm rất nhanh từ ghép "${cmp.w}"${cmpVi ? ` — ${cmpVi}` : ''}.`,
    });
    extraDynamic.push({
      tag: 'tu_ghep', fam: 'u_cmp_word_2', src: 'compound',
      cn: `${cCtx.s1.cn}${cCtx.plCtx.cn}常把“${w}”和“${cmp.w}”放在一起复习。`,
      py: `${capFirst(cCtx.s1.py)} ${cCtx.plCtx.py} cháng bǎ "${py}" hé "${cmpPy}" fàng zài yìqǐ fùxí.`,
      vi: `${capFirst(cCtx.s1.vi)} thường ôn ghép "${shortVi}" cùng từ mở rộng "${cmp.w}"${cmpVi ? ` — ${cmpVi}` : ''} ${cCtx.plCtx.vi}.`,
    });
  }
  if (syn) {
    const synVi = shortGlossV3(syn.vi, 30);
    const synPy = syn.py || synthesizePinyinFast(syn.w, syn);
    extraDynamic.push({
      tag: 'so_sanh', fam: 'u_syn_1', src: 'procedural',
      cn: `对比“${w}”和“${syn.w}”，能更快分清两者的语气差别。`,
      py: `Duìbǐ "${py}" hé "${synPy}", néng gèng kuài fēnqīng liǎngzhě de yǔqì chābié.`,
      vi: `So sánh "${shortVi}" với từ cận nghĩa "${syn.w}"${synVi ? ` — ${synVi}` : ''} giúp phân biệt sắc thái nhanh hơn.`,
    });
  }

  let pPtr = 0;
  let uPtr = 0;
  let ePtr = 0;
  let step = 0;
  while (collected.length < 10 && step < 40) {
    step += 1;
    if (ePtr < extraDynamic.length && collected.length >= 7) {
      const ex = extraDynamic[ePtr++];
      pushExample(ex.cn, ex.py, ex.vi, ex.tag, ex.src, ex.fam, false);
    } else if (pPtr < profIndices.length && (collected.length < 6 || uPtr >= univIndices.length || (step % 2 === 1))) {
      const idx = profIndices[pPtr++];
      const tpl = (pPtr % 2 === 0 ? profA : profB)[idx];
      if (tpl) pushExample(tpl.cn, tpl.py, tpl.vi, tpl.tag, 'procedural', tpl.fam, false);
    } else if (uPtr < univIndices.length) {
      const fn = UNIVERSAL_FRAME_FNS[univIndices[uPtr++]];
      const tpl = fn(makeCtx());
      if (tpl) pushExample(tpl.cn, tpl.py, tpl.vi, tpl.tag, 'procedural', tpl.fam, false);
    }
  }

  let emIdx = 1;
  while (collected.length < 10) {
    const s = SUBJECT_SLOTS[emIdx % SUBJECT_SLOTS.length];
    const t = PAST_TIME_SLOTS[(emIdx * 3) % PAST_TIME_SLOTS.length];
    pushExample(
      `${t.cn}${s.cn}反复练习了第${emIdx}组包含“${w}”的句子。`,
      `${capFirst(t.py)} ${s.py} fǎnfù liànxí le dì ${emIdx} zǔ bāohán "${py}" de jùzi.`,
      `${capFirst(t.vi)}, ${s.vi} luyện lại nhóm câu số ${emIdx} có từ "${shortVi}".`,
      'hoc_thuat',
      'procedural',
      `em_${emIdx}`,
      false,
    );
    emIdx += 1;
  }

  // Final pass: polish any Vietnamese sentence that might contain raw gloss artifacts
  for (let i = 0; i < collected.length; i += 1) {
    const vi = collected[i].vi;
    if (vi.includes('  ') || vi.includes('..') || !/[.!?]$/.test(vi)) {
      collected[i].vi = polishExerciseSentenceVi(vi, w);
    }
  }

  return collected.slice(0, 10);
}

// ============================================================================
// 5. Exactly 10 Distinct MC Quizzes (10 Angles, 4 Unique Options Each)
// ============================================================================

function ensureFourUniqueOptions(answer, candidates, fallbacks, prng) {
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
  let pad = 1;
  while (list.length < 4) {
    const cand = `${ans} (phương án ${pad})`;
    if (!seen.has(cand)) {
      seen.add(cand);
      list.push(cand);
    }
    pad += 1;
  }
  return shuffleWithPrng(list, prng);
}

function buildRealisticGrammarErrorDistractors(wordObj, profile, correctUsage, prng) {
  const w = wordObj.w;
  const concreteSubtype = profile === POS_PROFILES.NOUN_CONCRETE ? classifyConcreteSubtype(wordObj) : '';
  const candidates = [];

  if (profile === POS_PROFILES.VERB_ACTION) {
    candidates.push(
      `他昨天不${w}这件事了。`,
      `我们准备一起${w}在会议室明天。`,
      `现在他已经把任务不${w}就回去了。`,
      `她${w}得比以前很熟练得多。`,
      `昨天我${w}了以后在办公室休息。`,
    );
  } else if (profile === POS_PROFILES.ADJ_STATE) {
    candidates.push(
      `新方案比旧方案很${w}得多。`,
      `这件事非常${w}了很多同事和朋友。`,
      `昨天会议室的气氛不太很${w}了。`,
      `大家觉得这个安排比以前太很${w}。`,
      `他把报告写得不${w}在昨天。`,
    );
  } else if (profile === POS_PROFILES.MEASURE_WORD) {
    candidates.push(
      `请给我${w}三份刚整理好的材料。`,
      `我们昨天不准备了两${w}新物品了。`,
      `他买了二${w}新工具在商店昨天。`,
      `这一${w}比那一${w}很实用得多。`,
      `我把那两${w}资料不整理就走了。`,
    );
  } else if (profile === POS_PROFILES.PROPER_SURNAME) {
    candidates.push(
      `那位先生姓${w}在会议室昨天。`,
      `昨天我不认识老师${w}了。`,
      `经理${w}比同事很准时得多。`,
      `我们把${w}先生不通知就开会了。`,
      `明天下午会来公司女士${w}。`,
    );
  } else if (profile === POS_PROFILES.PROPER_GEO_NAME) {
    candidates.push(
      `我去年不去了“${w}”旅游。`,
      `他计划去“${w}”出差在下个月。`,
      `现在的“${w}”比十年前很热闹得多。`,
      `很多朋友都想去看看在“${w}”。`,
      `昨天我不查过关于“${w}”的资料了。`,
    );
  } else if (profile === POS_PROFILES.IDIOM_4CHAR) {
    candidates.push(
      `昨天我不学过成语“${w}”了。`,
      `他用“${w}”写文章在图书馆昨天。`,
      `这个句子用“${w}”比以前很自然得多。`,
      `老师把成语“${w}”不解释就下课了。`,
      `我们正在很“${w}”地讨论明天的计划。`,
    );
  } else if (profile === POS_PROFILES.FUNCTION_WORD) {
    candidates.push(
      `昨天我不练习过“${w}”的常见例句了。`,
      `他把虚词“${w}”不放对位置在句子里。`,
      `加上“${w}”以后，这句话比原来很通顺得多。`,
      `我们在课堂上学习了“${w}”昨天。`,
      `学生们正在很“${w}”地写作业。`,
    );
  } else if (profile === POS_PROFILES.NOUN_CONCRETE) {
    if (concreteSubtype === 'person_role') {
      candidates.push(
        `我昨天认识了一位${w}在学校里。`,
        `昨天我不见到那位${w}了。`,
        `这位${w}比以前很认真得多。`,
        `我们聊了很久和那位${w}昨天。`,
        `他把那位${w}不介绍给大家就走了。`,
      );
    } else if (concreteSubtype === 'place_org') {
      candidates.push(
        `我昨天不去了那个${w}办事。`,
        `她打算去那个${w}在明天下午。`,
        `新开的${w}比老的那家很宽敞得多。`,
        `我们在门口见面了那个${w}昨天。`,
        `昨天他没去在那个${w}附近。`,
      );
    } else if (concreteSubtype === 'food_drink') {
      candidates.push(
        `昨天我不尝过这家店的${w}了。`,
        `这家店的${w}比那家很香得多。`,
        `她买了新鲜的${w}在超市昨天。`,
        `我们把热腾腾的${w}不吃就出门了。`,
        `他每天吃在餐厅里${w}。`,
      );
    } else if (concreteSubtype === 'body_health') {
      candidates.push(
        `昨天我不注意保护${w}了。`,
        `最近他的${w}比以前很舒服得多。`,
        `医生提醒我好好照顾${w}在平时。`,
        `她把${w}不休息好就继续加班。`,
        `运动以后我感觉很${w}舒服了。`,
      );
    } else if (concreteSubtype === 'goods_object') {
      candidates.push(
        `我昨天检查了这个${w}在办公室。`,
        `昨天我不收到这批${w}了。`,
        `新到的${w}比上次买的很耐用得多。`,
        `他已经把${w}不收好就下班了。`,
        `我们准备好了${w}在会议室昨天。`,
      );
    } else {
      candidates.push(
        `我昨天看到了“${w}”在公园里。`,
        `昨天我不了解关于“${w}”的特点了。`,
        `这张关于“${w}”的照片比那张很清楚得多。`,
        `他把关于“${w}”的笔记不保存就关机了。`,
        `大家聊起了“${w}”在课堂上昨天。`,
      );
    }
  } else {
    // NOUN_ABSTRACT & SEE_ALSO_ARCHAIC: 100% semantically coherent grammar mistakes (NO "看了三本影响"!)
    candidates.push(
      `昨天我不了解关于“${w}”的情况了。`,
      `大家讨论了关于“${w}”的问题在会议室昨天。`,
      `现在的“${w}”比去年很明显得多。`,
      `他把关于“${w}”的笔记不整理就交上去了。`,
      `我们正在很“${w}”地安排下周的工作。`,
    );
  }

  const filtered = [];
  const seen = new Set([String(correctUsage || '').trim()]);
  for (const c of shuffleWithPrng(candidates, prng)) {
    if (!seen.has(c)) {
      seen.add(c);
      filtered.push(c);
    }
  }
  return filtered;
}

function pickCompoundSingleCharDistractors(targetW, missingChar, isPrefix, existingCompounds, prng) {
  const bands = getSingleCharsByFreqBands();
  const rank = getWordRank(missingChar);
  const primaryBand = rank <= 2500
    ? (bands?.band0 || [])
    : rank <= 8000
      ? (bands?.band1 || [])
      : (bands?.band2 || []);

  const poolsToTry = [
    primaryBand,
    bands?.band0 || [],
    bands?.band1 || [],
    bands?.band2 || [],
    FALLBACK_SINGLE_CHARS,
  ];

  const picked = [];
  const seen = new Set([missingChar, targetW]);
  const cmpSet = existingCompounds instanceof Set ? existingCompounds : new Set();

  for (let pIdx = 0; pIdx < poolsToTry.length && picked.length < 3; pIdx += 1) {
    const arr = poolsToTry[pIdx];
    const n = arr.length;
    if (n === 0) continue;
    const start = randInt(prng, n);
    const strides = [1, 3, 5, 7, 11, 13, 17, 19, 23];
    const step = strides[randInt(prng, strides.length)];
    const maxAttempts = Math.min(n, MAX_COMPOUND_DISTRACTOR_ATTEMPTS);

    for (let attempt = 0; attempt < maxAttempts && picked.length < 3; attempt += 1) {
      const ch = arr[(start + attempt * step) % n];
      if (!ch || seen.has(ch) || Array.from(ch).length !== 1 || !HANZI_CHAR_RE.test(ch)) continue;
      const candWord = isPrefix ? `${targetW}${ch}` : `${ch}${targetW}`;
      if (cmpSet.has(candWord) || hasDictWord(candWord)) continue;
      seen.add(ch);
      picked.push(ch);
    }
  }

  for (let i = 0; i < FALLBACK_SINGLE_CHARS.length && picked.length < 3; i += 1) {
    const ch = FALLBACK_SINGLE_CHARS[i];
    if (seen.has(ch)) continue;
    const candWord = isPrefix ? `${targetW}${ch}` : `${ch}${targetW}`;
    if (cmpSet.has(candWord) || hasDictWord(candWord)) continue;
    seen.add(ch);
    picked.push(ch);
  }

  return picked.slice(0, 3);
}

const SYNTHETIC_YONGFA_STR = '\u7684\u7528\u6cd5';

function buildZeroSpoilerQ9(wordObj, profile, pool, relatedWords, seed, prng, idPrefix) {
  const w = wordObj.w;
  const tr = wordObj.tr;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const shortViLow = shortVi.toLowerCase();
  const wChars = Array.from(w);
  const wLen = wChars.length;
  const wCharSet = new Set(wChars);

  // Collect real synonyms (Tier 1a)
  const rawSyns = [
    ...(Array.isArray(wordObj.syn) ? wordObj.syn : []),
    ...(Array.isArray(relatedWords) ? relatedWords.filter((r) => r && r.relation === 'synonym') : []),
  ];
  const validSyns = [];
  const seenSyn = new Set([w]);
  for (let i = 0; i < rawSyns.length; i += 1) {
    const s = rawSyns[i];
    const sw = String(s?.w || '').trim();
    if (!sw || seenSyn.has(sw) || !HANZI_CHAR_RE.test(sw)) continue;
    if (sw.includes(w) || w.includes(sw) || sw.includes(SYNTHETIC_YONGFA_STR)) continue;
    if (shortViLow.length >= 2 && sw.toLowerCase().includes(shortViLow)) continue;
    seenSyn.add(sw);
    const sharesChar = Array.from(sw).some((ch) => wCharSet.has(ch));
    validSyns.push({ ...s, w: sw, sharesChar });
  }
  // Prefer synonyms with zero character overlap first for stronger zero-spoiler quality
  validSyns.sort((a, b) => Number(a.sharesChar) - Number(b.sharesChar));

  // Collect real 1-char completion compounds (Tier 1b)
  const rawCmps = [
    ...(Array.isArray(wordObj.cmp) ? wordObj.cmp : []),
    ...(Array.isArray(relatedWords) ? relatedWords.filter((r) => r && r.relation === 'compound') : []),
  ];
  const existingCmpSet = new Set();
  const validCmps = [];
  for (let i = 0; i < rawCmps.length; i += 1) {
    const c = rawCmps[i];
    const cw = String(c?.w || '').trim();
    if (!cw || cw === w || cw.includes(SYNTHETIC_YONGFA_STR)) continue;
    existingCmpSet.add(cw);
    const cChars = Array.from(cw);
    if (cChars.length !== wLen + 1 || !cChars.every((ch) => HANZI_CHAR_RE.test(ch))) continue;
    if (cw.startsWith(w)) {
      const missingChar = cChars[cChars.length - 1];
      if (missingChar && missingChar !== w && !missingChar.includes(w)) {
        validCmps.push({ ...c, w: cw, missingChar, isPrefix: true });
      }
    } else if (cw.endsWith(w)) {
      const missingChar = cChars[0];
      if (missingChar && missingChar !== w && !missingChar.includes(w)) {
        validCmps.push({ ...c, w: cw, missingChar, isPrefix: false });
      }
    }
  }

  // Check semantic radical availability (Tier 2)
  const semanticRad = resolveSemanticRadical(wordObj);
  const radGroupVi = semanticRad ? KANGXI_RADICAL_SEMANTICS[semanticRad] : '';
  const canUseRadical = Boolean(
    semanticRad &&
    radGroupVi &&
    semanticRad !== w &&
    !semanticRad.includes(w) &&
    !(shortViLow.length >= 2 && (radGroupVi.toLowerCase().includes(shortViLow) || shortViLow.includes(radGroupVi.toLowerCase()))),
  );

  // Tier 1a: True Synonym (no Vietnamese spoiler attached to options)
  if (validSyns.length > 0 && !(canUseRadical && seed % 3 === 2)) {
    const chosenSyn = validSyns[randInt(prng, Math.min(validSyns.length, 3))];
    const synLen = Array.from(chosenSyn.w).length;
    const excludeSet = new Set([w, chosenSyn.w, ...validSyns.map((x) => x.w), ...existingCmpSet]);
    const targetTokens = tokenizeViForJaccard(shortVi);
    const sameLenHits = samplePoolWhere(
      pool,
      4,
      prng,
      (c) =>
        !excludeSet.has(c.w) &&
        !c.w.includes(w) &&
        c.len === synLen &&
        HANZI_CHAR_RE.test(c.w) &&
        jaccardSimilarity(targetTokens, c.tokenSet) < 0.25,
      36,
    );
    const moreHits = sameLenHits.length < 3
      ? samplePoolWhere(pool, 3 - sameLenHits.length, prng, (c) => !excludeSet.has(c.w) && !c.w.includes(w) && HANZI_CHAR_RE.test(c.w), 36)
      : [];
    const synDists = [...sameLenHits, ...moreHits].map((c) => c.w);
    const synPy = chosenSyn.py || synthesizePinyinFast(chosenSyn.w, chosenSyn);
    const synVi = chosenSyn.vi ? shortGlossV3(chosenSyn.vi, 30) : '';
    return {
      id: `${idPrefix}_9`,
      type: 'compound_synonym',
      subtype: 'syn',
      target_hanzi: w,
      question_vi: `Chọn từ đồng nghĩa hoặc cận nghĩa sát nhất với “${w}” ${wrapPy(py, true)}:`,
      sentence_cn: `${w} ≈ ?`,
      sentence_tr: `${tr} ≈ ?`,
      options: ensureFourUniqueOptions(chosenSyn.w, synDists, ['环境', '时间', '图书馆', '咖啡馆'], prng),
      answer: chosenSyn.w,
      explanation_vi: fastPolishVi(
        `“${chosenSyn.w}”${synPy ? ` ${wrapPy(synPy, true)}` : ''}${synVi ? ` (${synVi})` : ''} là từ đồng nghĩa/cận nghĩa trực tiếp với “${w}” ${wrapPy(py, true)}.`,
      ),
      no_hide_vi: false,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // Tier 1b: 1-Char Compound Completion (X + __ or __ + X) with 3 verified non-forming single chars
  if (validCmps.length > 0 && !(canUseRadical && wLen === 1 && seed % 2 === 1)) {
    const chosenCmp = validCmps[randInt(prng, Math.min(validCmps.length, 4))];
    const { missingChar, isPrefix } = chosenCmp;
    const distChars = pickCompoundSingleCharDistractors(w, missingChar, isPrefix, existingCmpSet, prng);
    const patternHint = isPrefix ? `${w} + __` : `__ + ${w}`;
    const blankDisplay = isPrefix ? `${w}__` : `__${w}`;
    const blankDisplayTr = isPrefix ? `${tr}__` : `__${tr}`;
    const cmpPy = chosenCmp.py || synthesizePinyinFast(chosenCmp.w, chosenCmp);
    const cmpVi = chosenCmp.vi ? shortGlossV3(chosenCmp.vi, 32) : '';
    return {
      id: `${idPrefix}_9`,
      type: 'compound_synonym',
      subtype: 'cmp_complete',
      target_hanzi: w,
      question_vi: `Điền 1 chữ Hán thích hợp để ghép cùng “${w}” ${wrapPy(py, true)} thành từ ghép có nghĩa thật (${patternHint}):`,
      sentence_cn: blankDisplay,
      sentence_tr: blankDisplayTr,
      options: ensureFourUniqueOptions(missingChar, distChars, ['山', '石', '雪', '桥'], prng),
      answer: missingChar,
      explanation_vi: fastPolishVi(
        `Ghép “${missingChar}” tạo thành từ ghép có thật “${chosenCmp.w}”${cmpPy ? ` ${wrapPy(cmpPy, true)}` : ''}${cmpVi ? ` — nghĩa là: ${cmpVi}` : ''}.`,
      ),
      no_hide_vi: false,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // Tier 2: Semantic Kangxi Radical (perfect for single characters like 鳝 -> Bộ 鱼, 鹥 -> Bộ 鸟)
  if (canUseRadical) {
    const ansLabel = `Bộ ${semanticRad} — ${radGroupVi}`;
    const distRads = shuffleWithPrng(
      KANGXI_RADICAL_KEYS.filter((r) => {
        if (r === semanticRad || r === w || r.includes(w)) return false;
        const g = KANGXI_RADICAL_SEMANTICS[r].toLowerCase();
        if (shortViLow.length >= 2 && (g.includes(shortViLow) || shortViLow.includes(g))) return false;
        return true;
      }),
      prng,
    )
      .slice(0, 3)
      .map((r) => `Bộ ${r} — ${KANGXI_RADICAL_SEMANTICS[r]}`);
    const focusChar = wChars[0] || w;
    return {
      id: `${idPrefix}_9`,
      type: 'compound_synonym',
      subtype: 'radical_semantic',
      target_hanzi: w,
      question_vi: wLen === 1
        ? `Chữ “${w}” ${wrapPy(py, true)} mang bộ thủ ngữ nghĩa nào (gợi ý nhóm nghĩa cốt lõi)?`
        : `Chữ đầu “${focusChar}” trong từ “${w}” ${wrapPy(py, true)} mang bộ thủ ngữ nghĩa nào?`,
      sentence_cn: `${focusChar} · Bộ thủ ngữ nghĩa`,
      sentence_tr: `${toTraditional(focusChar)} · Bộ thủ ngữ nghĩa`,
      options: ensureFourUniqueOptions(
        ansLabel,
        distRads,
        [
          'Bộ 木 — cây cối, vật liệu gỗ',
          'Bộ 水 — nước, sông hồ, chất lỏng',
          'Bộ 火 — lửa, nhiệt độ, đun nấu',
          'Bộ 石 — đá tảng, khoáng vật cứng',
        ],
        prng,
      ),
      answer: ansLabel,
      explanation_vi: fastPolishVi(
        `Chữ “${focusChar}” thuộc bộ ${semanticRad} (nhóm nghĩa: ${radGroupVi}), giúp liên tưởng nhanh nghĩa “${shortVi}”.`,
      ),
      no_hide_vi: true,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // Tier 3: Grammatical Role / Context Fit (0-spoiler symmetric Vietnamese role options)
  const ansRole = POS_CONTEXT_ROLE_DESCRIPTIONS[profile] || POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.NOUN_ABSTRACT];
  const otherRoles = shuffleWithPrng(
    Object.values(POS_CONTEXT_ROLE_DESCRIPTIONS).filter((desc) => {
      if (desc === ansRole) return false;
      if (shortViLow.length >= 2 && desc.toLowerCase().includes(shortViLow)) return false;
      return true;
    }),
    prng,
  ).slice(0, 3);
  const posMetaLabel = POS_PROFILE_META[profile]?.label_vi || 'Từ vựng tiếng Trung';

  return {
    id: `${idPrefix}_9`,
    type: 'compound_synonym',
    subtype: 'pos_context_fit',
    target_hanzi: w,
    question_vi: `Trong câu tiếng Trung, từ “${w}” ${wrapPy(py, true)} đảm nhiệm vai trò ngữ pháp nào sau đây?`,
    sentence_cn: `${w} · Vai trò ngữ pháp`,
    sentence_tr: `${tr} · Vai trò ngữ pháp`,
    options: ensureFourUniqueOptions(
      ansRole,
      otherRoles,
      [
        POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.NOUN_CONCRETE],
        POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.VERB_ACTION],
        POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.ADJ_STATE],
        POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.MEASURE_WORD],
      ],
      prng,
    ),
    answer: ansRole,
    explanation_vi: fastPolishVi(
      `Từ “${w}” ${wrapPy(py, true)} thuộc nhóm ${posMetaLabel}: ${ansRole.charAt(0).toLowerCase()}${ansRole.slice(1)}.`,
    ),
    no_hide_vi: true,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };
}

// Mandarin-only tone diacritics (never appear in Vietnamese) + strict Pinyin syllable detector for Fail-Closed gate
const MANDARIN_ONLY_TONE_RE = /[āǎēěīǐōǒūǔǖǘǚǜĀǍĒĚĪǏŌǑŪǓǕǗǙǛ]/;
const ANY_PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ]/;
const VI_ONLY_LETTER_RE = /[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳýỷỹỵẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲÝỶỸỴ]/;
const STRICT_PINYIN_SYLLABLE_RE = /^(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|uang|iong|iao|ian|uai|uan|ang|eng|ing|ong|ai|ei|ao|ou|an|en|in|un|ia|ie|iu|ua|uo|ui|ue|ve|er|[aoeiuv])r?$/;
const MANDARIN_HINT_RE = /^(?:zh|ch|sh|[jqxzw])|[āǎēěīǐōǒūǔǖǘǚǜü]/i;

function stripToneMarksForSyllableCheck(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[āáǎà]/g, 'a')
    .replace(/[ēéěè]/g, 'e')
    .replace(/[īíǐì]/g, 'i')
    .replace(/[ōóǒò]/g, 'o')
    .replace(/[ūúǔù]/g, 'u')
    .replace(/[ǖǘǚǜü]/g, 'v');
}

function isStrictMandarinPinyinPhrase(inner) {
  if (!inner || VI_ONLY_LETTER_RE.test(inner) || !ANY_PINYIN_TONE_RE.test(inner)) return false;
  if (!/^[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛüÜ\s'·/-]+$/.test(inner)) return false;
  const tokens = inner.split(/[\s'·/-]+/).filter(Boolean);
  if (tokens.length === 0) return false;
  if (MANDARIN_ONLY_TONE_RE.test(inner)) return true;

  // For ambiguous tone-2/tone-4-only strings, require every token to decompose cleanly into valid Mandarin Pinyin syllables
  // and contain at least one distinctively Mandarin feature (zh/ch/sh/j/q/x/z/w or fused multi-syllable pinyin).
  let hasDistinctive = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const base = stripToneMarksForSyllableCheck(tok);
    if (MANDARIN_HINT_RE.test(tok)) hasDistinctive = true;
    if (STRICT_PINYIN_SYLLABLE_RE.test(base)) continue;
    // Check joined 2-3 syllable pinyin token like "shàn" / "bàojià" / "gōngyìngshāng"
    const joinedOk = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|uang|iong|iao|ian|uai|uan|ang|eng|ing|ong|ai|ei|ao|ou|an|en|in|un|ia|ie|iu|ua|uo|ui|ue|ve|er|[aoeiuv]))+$/.test(base);
    if (!joinedOk) return false;
    if (base.length >= 5) hasDistinctive = true;
  }
  return hasDistinctive;
}

function containsWholePhraseVi(haystack, phrase) {
  const p = String(phrase || '').trim();
  if (!p) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'iu');
  return re.test(String(haystack || ''));
}

function extractParenSubstrings(text) {
  const out = [];
  const s = String(text || '');
  const re = /[（(]([^()（）]{1,40})[)）]/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const inner = m[1].trim();
    if (inner) out.push(inner);
  }
  return out;
}

function findRawParenthesizedPinyin(text, knownPys = [], allowedViNotes = []) {
  const s = String(text || '');
  if (!s) return '';
  // Remove all properly wrapped {{py:...}} tokens first
  const stripped = s.replace(/\{\{py:[^}]*\}\}/g, '');

  const allowedSet = new Set(
    (Array.isArray(allowedViNotes) ? allowedViNotes : [])
      .map((x) => String(x || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const knownPySet = new Set(
    (Array.isArray(knownPys) ? knownPys : [])
      .map((x) => String(x || '').trim().toLowerCase())
      .filter(Boolean)
  );

  // Scan all (...) blocks: allow genuine Vietnamese glosses in allowedSet (even if homographic like (à)/(la)/(Bì)),
  // otherwise flag any known word Pinyin or tone-marked Mandarin Pinyin phrase.
  const parenRe = /[（(]([^()（）]{1,40})[)）]/g;
  let m;
  while ((m = parenRe.exec(stripped)) !== null) {
    const inner = m[1].trim();
    const low = inner.toLowerCase();
    if (allowedSet.has(low)) continue;
    if (knownPySet.has(low) || isStrictMandarinPinyinPhrase(inner)) {
      return m[0];
    }
  }
  return '';
}

/**
 * Fail-Closed Quality Gate verifying 5 Zero-Spoiler invariants across any quiz list:
 *  1. NO_SYNTHETIC_YONGFA: zero synthetic "de yongfa" suffix anywhere in prompt/options/explanation
 *  2. NO_ANSWER_VI_LEAK: answer must not exclusively leak `shortVi` when prompt already reveals `shortVi`
 *  3. NO_TARGET_HANZI_EXCLUSIVE_LEAK: if prompt names `w`, answer must not be the ONLY option containing `w`
 *  4. DISTINCT_OPTIONS_WITH_VALID_ANSWER: exact 4 distinct non-empty options containing `answer`
 *  5. NO_RAW_PINYIN_LEAK: outside `pinyin_tone` (`pinyinRequired`), no raw `(pinyin)` outside `{{py:...}}`
 *
 * @param {Array<object>} quizList
 * @param {object|string} wordObj
 * @returns {{ ok: boolean, violations: Array<{ id: string, type: string, code: string, detail: string }> }}
 */
export function assertZeroSpoilerQuiz(quizList, wordObj = {}) {
  const list = Array.isArray(quizList) ? quizList : (quizList ? [quizList] : []);
  const norm = wordObj && wordObj._v3_norm ? wordObj : normalizeWordObj(wordObj);
  const w = String(norm?.w || '').trim();
  const shortVi = String(norm?.short_vi || shortGlossV3(norm?.vi || '') || '').trim();
  const shortViLow = shortVi.toLowerCase();
  const knownPys = Array.from(new Set([norm?.py, ...(Array.isArray(norm?.pys) ? norm.pys : [])].filter(Boolean)));

  const violations = [];
  const DIRECT_VI_MEANING_TYPES = new Set(['meaning', 'hanzi_to_vi', 'cloze_vi', 'context_comprehension']);

  for (let i = 0; i < list.length; i += 1) {
    const q = list[i];
    if (!q || typeof q !== 'object') continue;
    const id = String(q.id || `q_${i + 1}`);
    const type = String(q.type || 'unknown');
    const isPinyinRequired = type === 'pinyin_tone' || q.pinyinRequired === true;

    const promptFields = [q.prompt, q.question, q.question_vi, q.stem, q.sentence, q.sentence_cn]
      .filter((x) => typeof x === 'string' && x.trim().length > 0);
    const explanationFields = [q.explanation, q.explanation_vi, q.hint]
      .filter((x) => typeof x === 'string' && x.trim().length > 0);
    const promptText = promptFields.join(' ');
    const fullText = [...promptFields, ...explanationFields].join(' ');

    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const options = rawOpts.map((o) => (typeof o === 'string' ? o : String(o?.cn || o?.text || o?.label || '')));
    const answerStr = typeof q.answer === 'string' ? q.answer : String(q.answer_cn || q.answer || '');

    // 1. NO_SYNTHETIC_YONGFA
    if (fullText.includes(SYNTHETIC_YONGFA_STR) || options.some((o) => o.includes(SYNTHETIC_YONGFA_STR))) {
      violations.push({
        id,
        type,
        code: 'NO_SYNTHETIC_YONGFA',
        detail: 'Detected forbidden synthetic de-yongfa pattern in quiz prompt, options, or explanation.',
      });
    }

    // 2. NO_ANSWER_VI_LEAK (whole-word boundary matching on non-Pinyin prompt text; skip Pinyin/HV-answer types & UI boilerplate collisions)
    const UI_BOILERPLATE_WORDS = new Set(['câu', 'từ', 'nào', 'trong', 'sau', 'chọn', 'đúng', 'nhất', 'với', 'nghĩa', 'chữ', 'hán', 'bộ', 'dưới', 'đây']);
    if (shortViLow.length >= 2 && !isPinyinRequired && type !== 'measure_or_hv') {
      const promptNoPy = promptText.replace(/\{\{py:[^}]*\}\}/g, '');
      if (containsWholePhraseVi(promptNoPy, shortVi) && containsWholePhraseVi(answerStr, shortVi)) {
        const distractorsWithVi = options.filter((o) => o !== answerStr && containsWholePhraseVi(o, shortVi)).length;
        const explicitParenExposure =
          promptNoPy.toLowerCase().includes(`(${shortViLow})`) ||
          promptNoPy.toLowerCase().includes(`（${shortViLow}）`);
        const isBoilerplateCollision = UI_BOILERPLATE_WORDS.has(shortViLow) && !explicitParenExposure;
        if ((!DIRECT_VI_MEANING_TYPES.has(type) && !isBoilerplateCollision) || explicitParenExposure) {
          if (distractorsWithVi === 0) {
            violations.push({
              id,
              type,
              code: 'NO_ANSWER_VI_LEAK',
              detail: `Answer "${answerStr}" leaks shortVi "${shortVi}" already exposed in prompt.`,
            });
          }
        }
      }
    }

    // 3. NO_TARGET_HANZI_EXCLUSIVE_LEAK
    if (w && HANZI_CHAR_RE.test(w) && promptText.includes(w)) {
      const answerHasW = answerStr.includes(w);
      const distractorsWithW = options.filter((o) => o !== answerStr && o.includes(w)).length;
      if (answerHasW && distractorsWithW === 0) {
        violations.push({
          id,
          type,
          code: 'NO_TARGET_HANZI_EXCLUSIVE_LEAK',
          detail: `Prompt names "${w}" and only answer "${answerStr}" contains "${w}" while 0 distractors do.`,
        });
      }
    }

    // 4. DISTINCT_OPTIONS_WITH_VALID_ANSWER
    const cleanUniqueOpts = new Set(options.map((o) => o.trim()).filter(Boolean));
    if (options.length !== 4 || cleanUniqueOpts.size !== 4 || !options.includes(answerStr)) {
      violations.push({
        id,
        type,
        code: 'DISTINCT_OPTIONS_WITH_VALID_ANSWER',
        detail: `Invalid options (${options.length} total, ${cleanUniqueOpts.size} unique) or answer missing from options.`,
      });
    }

    // 5. NO_RAW_PINYIN_LEAK
    if (!isPinyinRequired) {
      const allowedViNotes = [
        shortVi,
        norm?.vi,
        norm?.raw_vi,
        redactTargetInHint(shortVi, w, norm?.tr),
        ...extractParenSubstrings(norm?.vi),
        ...extractParenSubstrings(norm?.raw_vi),
      ].filter(Boolean);
      const rawPromptLeak = findRawParenthesizedPinyin(promptText, knownPys, allowedViNotes);
      const rawExpLeak = findRawParenthesizedPinyin(explanationFields.join(' '), knownPys, allowedViNotes);
      const rawOptLeak = options.map((o) => findRawParenthesizedPinyin(o, knownPys, allowedViNotes)).find(Boolean) || '';
      const leaked = rawPromptLeak || rawExpLeak || rawOptLeak;
      if (leaked) {
        violations.push({
          id,
          type,
          code: 'NO_RAW_PINYIN_LEAK',
          detail: `Found unwrapped Pinyin "${leaked}" outside {{py:...}} token.`,
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

function buildTenMcQuizzesV3(wordObj, profile, examples, pool, relatedWords, seed, prng) {
  const w = wordObj.w;
  const tr = wordObj.tr;
  const py = wordObj.py;
  const hv = wordObj.hv;
  const cleanVi = wordObj.vi || shortGlossV3(wordObj.raw_vi);
  const shortVi = wordObj.short_vi || shortGlossV3(cleanVi);
  const safeShortVi = redactTargetInHint(shortVi, w, tr);
  const targetTokens = tokenizeViForJaccard(shortVi);
  const wLen = Array.from(w).length;
  const idPrefix = `mc3_${fnv1a32(`${w}:${seed}`).toString(36)}`;

  const exWithWord = examples.filter((e) => e.cn.includes(w));
  const primaryEx = exWithWord[0] || examples[0];
  const secondEx = exWithWord[1] || examples[1] || primaryEx;
  const thirdEx = exWithWord[2] || examples[2] || primaryEx;
  const fourthEx = exWithWord[3] || examples[3] || secondEx;

  // Helper: pick distinct pool distractors
  const pickMeaningDistractors = (excludeSet = new Set()) => {
    const hits = samplePoolWhere(
      pool,
      6,
      prng,
      (c) =>
        c.w !== w &&
        c.isCleanVi &&
        !excludeSet.has(c.viLower) &&
        c.viLower !== shortVi.toLowerCase() &&
        c.viLower !== cleanVi.toLowerCase() &&
        jaccardSimilarity(targetTokens, c.tokenSet) < 0.35,
    );
    return hits.map((h) => h.shortVi);
  };

  const pickHanziDistractors = (preferSameLen = true, excludeWs = new Set()) => {
    const lenBucket = preferSameLen && pool._byLen ? pool._byLen.get(wLen) : null;
    const sameLen = preferSameLen
      ? samplePoolWhere(lenBucket || pool, 3, prng, (c) => c.w !== w && c.tr !== tr && !excludeWs.has(c.w) && c.len === wLen, 24)
      : [];
    const seen = new Set([w, ...excludeWs, ...sameLen.map((x) => x.w)]);
    const more = sameLen.length < 3
      ? samplePoolWhere(pool, 3 - sameLen.length, prng, (c) => !seen.has(c.w) && c.tr !== tr, 24)
      : [];
    return [...sameLen, ...more];
  };

  // --- 1. meaning: Nghĩa tiếng Việt cốt lõi ---
  const m1Ans = redactTargetInHint(shortVi, w, tr) || shortVi;
  const m1Dist = pickMeaningDistractors();
  const q1Prompts = [
    `Từ “${w}” ${wrapPy(py, true)} có nghĩa tiếng Việt sát nhất là gì?`,
    `Trong tiếng Trung, “${w}” ${wrapPy(py, true)} mang nghĩa nào dưới đây?`,
    `Chọn nghĩa tiếng Việt chuẩn nhất cho từ “${w}” ${wrapPy(py, true)}:`,
  ];
  const q1 = {
    id: `${idPrefix}_1`,
    type: 'meaning',
    target_hanzi: w,
    question_vi: pickOne(prng, q1Prompts),
    sentence_cn: primaryEx.cn,
    sentence_tr: primaryEx.tr,
    options: ensureFourUniqueOptions(m1Ans, m1Dist, ['kế hoạch du lịch', 'thủ tục hải quan', 'kinh nghiệm sống', 'phương tiện công cộng'], prng),
    answer: m1Ans,
    explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)}${hv ? ` [Hán Việt: ${hv}]` : ''} có nghĩa là: ${cleanVi}.`),
    no_hide_vi: true,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  // --- 2. pinyin_tone: Pinyin & biến thể thanh điệu ---
  const toneDists = generateToneDistractors(py);
  const q2Prompts = [
    `Chọn phiên âm Pinyin và thanh điệu chuẩn của từ “${w}”:`,
    `Từ “${w}” (nghĩa: ${safeShortVi}) đọc đúng Pinyin là phương án nào?`,
    `Cách đọc chuẩn thanh điệu của chữ “${w}” là gì?`,
  ];
  const q2 = {
    id: `${idPrefix}_2`,
    type: 'pinyin_tone',
    target_hanzi: w,
    question_vi: pickOne(prng, q2Prompts),
    sentence_cn: `${w}${hv ? ` · ${hv}` : ''}`,
    sentence_tr: `${tr}${hv ? ` · ${hv}` : ''}`,
    options: ensureFourUniqueOptions(py, toneDists, ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'], prng),
    answer: py,
    explanation_vi: fastPolishVi(`Phiên âm chuẩn của “${w}” là ${wrapPy(py)}. Chú ý rõ dấu thanh điệu để không nhầm nghĩa.`),
    no_hide_vi: false,
    no_hide_pinyin: true,
    pinyinRequired: true,
  };

  // --- 3. fill_blank_a: Điền từ vào chỗ trống câu bối cảnh 1 ---
  const blankA = primaryEx.cn.includes(w)
    ? primaryEx.cn.split(w).join('______')
    : `我们在这次交流中提到了______。`;
  const blankATr = primaryEx.tr.includes(tr)
    ? primaryEx.tr.split(tr).join('______')
    : toTraditional(blankA);
  const fbADist = pickHanziDistractors(true).map((x) => x.w);
  const primaryHintVi = redactTargetInHint(primaryEx.vi, w, tr);
  const q3 = {
    id: `${idPrefix}_3`,
    type: 'fill_blank_a',
    target_hanzi: w,
    question_vi: `Chọn từ thích hợp điền vào chỗ trống (nghĩa câu: “${primaryHintVi}”):`,
    sentence_cn: blankA,
    sentence_tr: blankATr,
    options: ensureFourUniqueOptions(w, fbADist, ['学习', '工作', '朋友', '时间'], prng),
    answer: w,
    explanation_vi: fastPolishVi(`Đáp án đúng là “${w}” ${wrapPy(py, true)}. Câu hoàn chỉnh: ${primaryEx.cn}`),
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  // --- 4. measure_or_hv: Lượng từ chuẩn hoặc Âm Hán Việt ---
  const firstMw = getFirstMeasureWord(wordObj);
  let q4;
  if (firstMw && firstMw.w !== w) {
    const mwPyStr = firstMw.py || 'gè';
    const ans4 = `${firstMw.w} ${wrapPy(mwPyStr, true)}`;
    const mwDists = shuffleWithPrng(
      COMMON_MEASURE_WORDS.filter((m) => m.w !== firstMw.w && m.w !== w),
      prng,
    ).slice(0, 3).map((m) => `${m.w} ${wrapPy(m.py, true)}`);
    q4 = {
      id: `${idPrefix}_4`,
      type: 'measure_or_hv',
      target_hanzi: w,
      question_vi: `Chọn lượng từ chuẩn nhất điền vào cụm “一___${w}”:`,
      sentence_cn: `一___${w}`,
      sentence_tr: `一___${tr}`,
      options: ensureFourUniqueOptions(
        ans4,
        mwDists,
        ['个 {{py:(gè)}}', '条 {{py:(tiáo)}}', '件 {{py:(jiàn)}}', '种 {{py:(zhǒng)}}'],
        prng,
      ),
      answer: ans4,
      explanation_vi: fastPolishVi(`Lượng từ chuẩn dùng với “${w}” là “${firstMw.w}” ${wrapPy(mwPyStr, true)}, ví dụ: ${firstMw.phrase_cn}.`),
      no_hide_vi: false,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  } else if (hv) {
    const hvWordCount = hv.split(/\s+/).filter(Boolean).length;
    const hvHits = samplePoolWhere(
      pool,
      4,
      prng,
      (c) => c.hv && c.hv !== hv && c.hv.split(/\s+/).filter(Boolean).length === hvWordCount,
    );
    const hvMore = hvHits.length < 3
      ? samplePoolWhere(pool, 3 - hvHits.length, prng, (c) => c.hv && c.hv !== hv)
      : [];
    const hvDists = [...hvHits, ...hvMore].map((c) => c.hv);
    q4 = {
      id: `${idPrefix}_4`,
      type: 'measure_or_hv',
      target_hanzi: w,
      question_vi: `Âm Hán Việt chuẩn của từ “${w}” ${wrapPy(py, true)} là phương án nào?`,
      sentence_cn: `${w} ${wrapPy(py, true)}`,
      sentence_tr: `${tr} ${wrapPy(py, true)}`,
      options: ensureFourUniqueOptions(hv, hvDists, ['HỌC TẬP', 'VĂN HÓA', 'THỜI GIAN', 'PHƯƠNG TIỆN'], prng),
      answer: hv,
      explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)} đọc âm Hán Việt là ${hv}, liên hệ trực tiếp với nghĩa "${shortVi}".`),
      no_hide_vi: true,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  } else {
    const posLabel = POS_PROFILE_META[profile]?.label_vi || 'Từ vựng thông dụng';
    const otherLabels = Object.values(POS_PROFILE_META)
      .map((m) => m.label_vi)
      .filter((l) => l !== posLabel);
    q4 = {
      id: `${idPrefix}_4`,
      type: 'measure_or_hv',
      target_hanzi: w,
      question_vi: `Từ “${w}” ${wrapPy(py, true)} thuộc nhóm từ loại / chức năng nào dưới đây?`,
      sentence_cn: `${w} ${wrapPy(py, true)}`,
      sentence_tr: `${tr} ${wrapPy(py, true)}`,
      options: ensureFourUniqueOptions(posLabel, shuffleWithPrng(otherLabels, prng), ['Danh từ cụ thể', 'Động từ hành động', 'Tính từ / Trạng thái', 'Lượng từ'], prng),
      answer: posLabel,
      explanation_vi: fastPolishVi(`Trong ngữ cảnh chuẩn, “${w}” ${wrapPy(py, true)} thuộc nhóm ${posLabel}.`),
      no_hide_vi: true,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // --- 5. script_trad_simp: Nhận diện Phồn thể ⇄ Giản thể ---
  let q5;
  const scriptDists = pickHanziDistractors(true);
  if (tr && tr !== w && !tr.includes(w) && !w.includes(tr)) {
    const askTradToSimp = (seed % 2 === 1);
    if (askTradToSimp) {
      const distSimp = scriptDists.map((d) => d.w).filter((x) => x !== w && x !== tr);
      q5 = {
        id: `${idPrefix}_5`,
        type: 'script_trad_simp',
        target_hanzi: w,
        question_vi: `Chữ Phồn thể “${tr}” tương ứng với dạng Giản thể nào?`,
        sentence_cn: `${tr} ⇄ ?`,
        sentence_tr: `${tr} ⇄ ?`,
        options: ensureFourUniqueOptions(w, distSimp, ['学习', '采购', '报价', '物流'], prng),
        answer: w,
        explanation_vi: fastPolishVi(`Phồn thể “${tr}” viết sang Giản thể chuẩn là “${w}” ${wrapPy(py, true)} — ${shortVi}.`),
        no_hide_vi: false,
        no_hide_pinyin: false,
        pinyinRequired: false,
      };
    } else {
      const distTrad = scriptDists.map((d) => d.tr || d.w).filter((x) => x !== tr && x !== w);
      q5 = {
        id: `${idPrefix}_5`,
        type: 'script_trad_simp',
        target_hanzi: w,
        question_vi: `Dạng chữ Phồn thể chuẩn của từ Giản thể “${w}” là phương án nào?`,
        sentence_cn: `${w} ⇄ ?`,
        sentence_tr: `${w} ⇄ ?`,
        options: ensureFourUniqueOptions(tr, distTrad, ['學習', '採購', '報價', '供應商'], prng),
        answer: tr,
        explanation_vi: fastPolishVi(`Giản thể “${w}” chuyển sang Phồn thể chuẩn là “${tr}” ${wrapPy(py, true)} — ${shortVi}.`),
        no_hide_vi: false,
        no_hide_pinyin: false,
        pinyinRequired: false,
      };
    }
  } else {
    // Giản = Phồn: test character recognition among same-length visual distractors
    const distSame = scriptDists.map((d) => d.w);
    q5 = {
      id: `${idPrefix}_5`,
      type: 'script_trad_simp',
      target_hanzi: w,
      question_vi: `Từ mang nghĩa “${safeShortVi}” ${wrapPy(py, true)} giữ nguyên mặt chữ ở cả Giản thể lẫn Phồn thể. Hãy chọn đúng mặt chữ:`,
      sentence_cn: `${safeShortVi} · ${wrapPy(py)}`,
      sentence_tr: `${safeShortVi} · ${wrapPy(py)}`,
      options: ensureFourUniqueOptions(w, distSame, ['山', '水', '文化', '朋友'], prng),
      answer: w,
      explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)} có mặt chữ Giản thể và Phồn thể giống hệt nhau.`),
      no_hide_vi: true,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // --- 6. fill_blank_b: Điền từ vào chỗ trống câu bối cảnh 2 (KHÁC câu 3!) ---
  const altEx = secondEx.cn !== primaryEx.cn ? secondEx : thirdEx;
  const blankB = altEx.cn.includes(w)
    ? altEx.cn.split(w).join('______')
    : `在工作和日常交流里，我们经常会用到______。`;
  const blankBTr = altEx.tr.includes(tr)
    ? altEx.tr.split(tr).join('______')
    : toTraditional(blankB);
  const fbBDist = pickHanziDistractors(true, new Set(fbADist)).map((x) => x.w);
  const altHintVi = redactTargetInHint(altEx.vi, w, tr);
  const q6 = {
    id: `${idPrefix}_6`,
    type: 'fill_blank_b',
    target_hanzi: w,
    question_vi: `Hoàn thiện câu bối cảnh thứ 2 bằng từ đúng (nghĩa: “${altHintVi}”):`,
    sentence_cn: blankB,
    sentence_tr: blankBTr,
    options: ensureFourUniqueOptions(w, fbBDist, ['环境', '经验', '发货', '报价'], prng),
    answer: w,
    explanation_vi: fastPolishVi(`Điền “${w}” ${wrapPy(py, true)} tạo câu đúng ngữ cảnh: ${altEx.cn}`),
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  // --- 7. usage_collocation: Chọn câu đúng ngữ pháp (nhiễu lỗi ngữ pháp thực chiến) ---
  const correctUsage = thirdEx.cn;
  const wrongUsageCandidates = buildRealisticGrammarErrorDistractors(wordObj, profile, correctUsage, prng);
  const q7 = {
    id: `${idPrefix}_7`,
    type: 'usage_collocation',
    target_hanzi: w,
    question_vi: `Câu nào dưới đây sử dụng từ “${w}” tự nhiên và đúng ngữ pháp tiếng Trung nhất?`,
    sentence_cn: `Từ khóa: ${w} ${wrapPy(py, true)}`,
    sentence_tr: `Từ khóa: ${tr} ${wrapPy(py, true)}`,
    options: ensureFourUniqueOptions(
      correctUsage,
      wrongUsageCandidates.slice(0, 3),
      wrongUsageCandidates,
      prng,
    ),
    answer: correctUsage,
    explanation_vi: fastPolishVi(
      `Câu chuẩn ngữ pháp là: “${correctUsage}” — nghĩa: ${thirdEx.vi} Các lựa chọn còn lại mắc lỗi trật tự từ, phủ định 不/没 hoặc cấu trúc 把/比.`,
    ),
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  // --- 8. vi_to_zh: Nghĩa ngược Tiếng Việt → Chọn đúng chữ Hán ---
  const v2zDists = pickHanziDistractors(false).map((d) => d.w);
  const q8Prompts = [
    `Chữ Hán nào dưới đây mang nghĩa “${safeShortVi}”?`,
    `Muốn diễn đạt ý “${safeShortVi}” bằng tiếng Trung, bạn chọn từ nào?`,
    `Đổi từ tiếng Việt “${safeShortVi}” sang chữ Hán chính xác:`,
  ];
  const q8 = {
    id: `${idPrefix}_8`,
    type: 'vi_to_zh',
    target_hanzi: w,
    question_vi: pickOne(prng, q8Prompts),
    sentence_cn: safeShortVi,
    sentence_tr: safeShortVi,
    options: ensureFourUniqueOptions(w, v2zDists, ['采购', '样品', '朋友', '文化'], prng),
    answer: w,
    explanation_vi: fastPolishVi(`Nghĩa “${shortVi}” tương ứng với chữ Hán “${w}” ${wrapPy(py, true)}.`),
    no_hide_vi: true,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  // --- 9. compound_synonym: Thang Fallback 3 Bậc chống lộ đáp án (0-Spoiler) ---
  const q9 = buildZeroSpoilerQ9(wordObj, profile, pool, relatedWords, seed, prng, idPrefix);

  // --- 10. context_comprehension: Đọc hiểu nhanh tình huống thực tế ---
  const compEx = examples.find((e) => e.cn.includes(w) && !e.vi.includes(w) && (!tr || !e.vi.includes(tr))) || fourthEx;
  let compAns = compEx.vi;
  if ((w && compAns.includes(w)) || (tr && tr !== w && compAns.includes(tr))) {
    const cleanReplacement = safeShortVi && !safeShortVi.includes(w) ? safeShortVi : 'từ khóa này';
    compAns = compAns.split(w).join(cleanReplacement);
    if (tr && tr !== w) compAns = compAns.split(tr).join(cleanReplacement);
  }
  const compDistPool = samplePoolWhere(
    pool,
    5,
    prng,
    (c) => c.w !== w && c.isCleanVi && jaccardSimilarity(targetTokens, c.tokenSet) < 0.3,
  );
  const compDists = compDistPool.slice(0, 3).map((d, idx) => {
    const templates = [
      `Hôm nay mọi người đang bàn về chuyện ${d.shortVi} ở ngoài phố.`,
      `Khách hàng vừa hỏi xem có thể đổi sang ${d.shortVi} vào cuối tuần không.`,
      `Trong tài liệu mới chỉ nhắc đến ${d.shortVi} chứ không nói chuyện khác.`,
    ];
    return templates[idx % templates.length];
  });
  const q10 = {
    id: `${idPrefix}_10`,
    type: 'context_comprehension',
    target_hanzi: w,
    question_vi: `Đọc nhanh câu tình huống sau và chọn cách hiểu tiếng Việt chính xác nhất:`,
    sentence_cn: compEx.cn,
    sentence_tr: compEx.tr,
    options: ensureFourUniqueOptions(
      compAns,
      compDists,
      [
        'Hôm qua thời tiết rất lạnh nên ai cũng ở trong nhà nghỉ ngơi.',
        'Cửa hàng thông báo cuối tuần này sẽ tạm đóng cửa để kiểm kê.',
        'Nhóm thiết kế đang chuẩn bị một chuyến du lịch ngắn ngày.',
      ],
      prng,
    ),
    answer: compAns,
    explanation_vi: fastPolishVi(`Câu “${compEx.cn}” ${wrapPy(compEx.py, true)} mang nghĩa: ${compEx.vi}`),
    no_hide_vi: true,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  return [q1, q2, q3, q4, q5, q6, q7, q8, q9, q10];
}

// ============================================================================
// 6. Translation Drills (10) & Word-Order Puzzles (4)
// ============================================================================

function inferGrammarNote(cn, wordObj, profile) {
  const w = wordObj.w;
  if (cn.includes('把')) return `Câu chữ 把: "Chủ ngữ + 把 + Tân ngữ + Động từ + Thành phần bổ sung", giữ nguyên "${w}".`;
  if (cn.includes('越来越')) return `Mẫu "越来越 + Tính từ/Động từ" diễn tả mức độ tăng dần với "${w}".`;
  if (cn.includes('如果')) return `Cấu trúc điều kiện "如果……，就……" (nếu… thì…), lồng đúng vị trí của "${w}".`;
  if (cn.includes('比')) return `Câu so sánh hơn "A 比 B + Tính từ/Động từ", không thêm "很" trước tính từ.`;
  if (cn.includes('在') && (cn.includes('里') || cn.includes('上') || cn.includes('中'))) {
    return `Trạng ngữ địa điểm/phạm vi "在 + nơi chốn + 里/上/中" đứng trước động từ chính.`;
  }
  const label = POS_PROFILE_META[profile]?.label_vi || 'từ vựng';
  return `Từ "${w}" thuộc nhóm ${label}; giữ trật tự câu chuẩn: Thời gian → Chủ ngữ → Trạng ngữ → Vị ngữ.`;
}

function buildTenTranslationDrillsV3(wordObj, profile, examples, seed, prng) {
  const w = wordObj.w;
  const idPrefix = `tr3_${fnv1a32(`${w}:${seed}`).toString(36)}`;
  const ordered = seed === 0 ? examples.slice(0, 10) : shuffleWithPrng(examples, prng).slice(0, 10);

  return ordered.map((ex, idx) => ({
    id: `${idPrefix}_${idx + 1}`,
    vietnamese_prompt: ex.vi,
    required_words: [w],
    hint_pinyin: ex.py,
    reference_cn: ex.cn,
    reference_tr: ex.tr,
    reference_pinyin: ex.py,
    grammar_note_vi: inferGrammarNote(ex.cn, wordObj, profile),
    level: idx < 4 ? 'cơ bản' : idx < 7 ? 'trung cấp' : 'ứng dụng',
  }));
}

function segmentPlainChinese(piece) {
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

function splitSentenceKeepWord(sentence, targetWord) {
  const raw = String(sentence || '').trim();
  const cleanTarget = String(targetWord || '').trim();
  const clauses = raw.split(CLAUSE_SPLIT_RE).map((c) => c.trim()).filter(Boolean);
  const chunks = [];
  let locked = false;

  for (const clause of clauses) {
    if (!locked && cleanTarget && clause.includes(cleanTarget)) {
      const idx = clause.indexOf(cleanTarget);
      for (const p of segmentPlainChinese(clause.slice(0, idx))) chunks.push({ text: p, locked: false });
      chunks.push({ text: cleanTarget, locked: true });
      locked = true;
      for (const p of segmentPlainChinese(clause.slice(idx + cleanTarget.length))) chunks.push({ text: p, locked: false });
    } else {
      for (const p of segmentPlainChinese(clause)) chunks.push({ text: p, locked: false });
    }
  }

  while (chunks.length > 7) {
    let bestIdx = -1;
    let bestLen = Infinity;
    for (let i = 0; i < chunks.length - 1; i += 1) {
      if (chunks[i].locked || chunks[i + 1].locked) continue;
      const comb = chunks[i].text.length + chunks[i + 1].text.length;
      if (comb < bestLen) {
        bestLen = comb;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    chunks.splice(bestIdx, 2, { text: chunks[bestIdx].text + chunks[bestIdx + 1].text, locked: false });
  }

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
    chunks.splice(bestIdx, 1, { text: txt.slice(0, mid), locked: false }, { text: txt.slice(mid), locked: false });
  }

  return chunks.map((c) => c.text).filter(Boolean);
}

function shuffleDistinctOrder(tokens, prng) {
  if (tokens.length <= 1) return tokens.slice();
  const orig = tokens.join('');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const cand = shuffleWithPrng(tokens, prng);
    if (cand.join('') !== orig) return cand;
  }
  const rotated = tokens.slice(1).concat(tokens[0]);
  if (rotated.join('') !== orig) return rotated;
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

function buildFourWordOrderPuzzlesV3(wordObj, examples, seed, prng) {
  const w = wordObj.w;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const idPrefix = `wop3_${fnv1a32(`${w}:${seed}`).toString(36)}`;

  const eligible = examples.filter(
    (ex) => !ex.cn.startsWith('A：') && ex.cn.includes(w) && ex.cn.replace(PUNCT_STRIP_RE, '').length >= w.length + 4,
  );
  const chosen = [];
  const usedCn = new Set();

  for (const ex of eligible) {
    if (chosen.length >= 4) break;
    if (usedCn.has(ex.cn)) continue;
    const tokens = splitSentenceKeepWord(ex.cn, w);
    if (tokens.length >= 4 && tokens.length <= 7 && tokens.includes(w)) {
      usedCn.add(ex.cn);
      chosen.push({ ex, tokens });
    }
  }

  const fallbacks = [
    { cn: `我们今天在公司认真学习了${w}。`, py: `Wǒmen jīntiān zài gōngsī rènzhēn xuéxí le ${py}.`, vi: `Hôm nay chúng tôi học kỹ "${shortVi}" ở công ty.` },
    { cn: `请在日常交流里经常练习${w}。`, py: `Qǐng zài rìcháng jiāoliú lǐ jīngcháng liànxí ${py}.`, vi: `Hãy thường xuyên luyện "${shortVi}" trong giao tiếp hằng ngày.` },
    { cn: `同事刚才在会议上提到了${w}。`, py: `Tóngshì gāngcái zài huìyì shàng tídào le ${py}.`, vi: `Đồng nghiệp vừa nhắc đến "${shortVi}" trong cuộc họp.` },
    { cn: `大家把新学的${w}记在笔记里。`, py: `Dàjiā bǎ xīnxué de ${py} jì zài bǐjì lǐ.`, vi: `Mọi người ghi từ mới "${shortVi}" vào sổ tay.` },
  ];

  for (const fb of fallbacks) {
    if (chosen.length >= 4) break;
    if (usedCn.has(fb.cn)) continue;
    const tokens = splitSentenceKeepWord(fb.cn, w);
    if (tokens.length >= 4 && tokens.includes(w)) {
      usedCn.add(fb.cn);
      chosen.push({
        ex: { cn: fb.cn, tr: toTraditional(fb.cn), py: fb.py, vi: polishExerciseSentenceVi(fb.vi) },
        tokens,
      });
    }
  }

  return chosen.slice(0, 4).map(({ ex, tokens }, idx) => ({
    id: `${idPrefix}_${idx + 1}`,
    target_hanzi: w,
    target_cn: ex.cn,
    target_tr: ex.tr || toTraditional(ex.cn),
    target_py: ex.py,
    meaning_vi: ex.vi,
    tokens_answer: tokens,
    tokens_shuffled: shuffleDistinctOrder(tokens, prng),
  }));
}

// ============================================================================
// 7. Five New 0-AI Extra Drill Families (variants + extra_drills)
// ============================================================================

function buildMatching4x4(wordObj, pool, seed, prng, customSeeds = []) {
  const w = wordObj.w;
  const tr = wordObj.tr;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const selected = [
    {
      id: 'm0',
      cn: w,
      tr,
      py,
      vi: shortVi,
      tokenSet: tokenizeViForJaccard(shortVi),
      viLower: shortVi.toLowerCase(),
    },
  ];
  const usedCn = new Set([w]);

  const fitsOrthogonal = (cand) => {
    if (!cand || !cand.w || usedCn.has(cand.w) || !cand.shortVi) return false;
    const cLow = cand.viLower || cand.shortVi.toLowerCase();
    const cTok = cand.tokenSet || tokenizeViForJaccard(cand.shortVi);
    for (let i = 0; i < selected.length; i += 1) {
      const s = selected[i];
      if (s.viLower === cLow || s.viLower.includes(cLow) || cLow.includes(s.viLower)) return false;
      if (jaccardSimilarity(s.tokenSet, cTok) >= 0.35) return false;
    }
    return true;
  };

  // Optional priority candidates (e.g. from related words or selected catalog words)
  for (let i = 0; i < customSeeds.length && selected.length < 4; i += 1) {
    const prep = preparePoolEntry(customSeeds[i]);
    if (prep && prep.isCleanVi && fitsOrthogonal(prep)) {
      usedCn.add(prep.w);
      selected.push({ id: `m${selected.length}`, cn: prep.w, tr: prep.tr, py: prep.py, vi: prep.shortVi, tokenSet: prep.tokenSet, viLower: prep.viLower });
    }
  }

  // Sample from prepared pool with strict Jaccard < 0.35
  if (selected.length < 4) {
    const poolHits = samplePoolWhere(pool, 16, prng, (c) => c.isCleanVi && !usedCn.has(c.w));
    for (let i = 0; i < poolHits.length && selected.length < 4; i += 1) {
      const c = poolHits[i];
      if (fitsOrthogonal(c)) {
        usedCn.add(c.w);
        selected.push({ id: `m${selected.length}`, cn: c.w, tr: c.tr, py: c.py, vi: c.shortVi, tokenSet: c.tokenSet, viLower: c.viLower });
      }
    }
  }

  // Orthogonal hard backup guarantees 4 clean pairs with Jaccard < 0.35
  for (let i = 0; i < ORTHOGONAL_MATCH_BACKUPS.length && selected.length < 4; i += 1) {
    const prep = preparePoolEntry(ORTHOGONAL_MATCH_BACKUPS[i]);
    if (prep && fitsOrthogonal(prep)) {
      usedCn.add(prep.w);
      selected.push({ id: `m${selected.length}`, cn: prep.w, tr: prep.tr, py: prep.py, vi: prep.shortVi, tokenSet: prep.tokenSet, viLower: prep.viLower });
    }
  }

  const pairs = selected.slice(0, 4).map(({ id, cn, tr: pTr, py: pPy, vi }) => ({ id, cn, tr: pTr, py: pPy, vi }));
  const shuffledCn = shuffleWithPrng(pairs.map(({ id, cn, tr: pTr, py: pPy }) => ({ id, cn, tr: pTr, py: pPy })), prng);
  const shuffledVi = shuffleWithPrng(pairs.map(({ id, vi }) => ({ id, vi })), prng);

  return {
    id: `m4_${fnv1a32(`${w}:${seed}`).toString(36)}`,
    type: 'matching_4x4',
    pairs,
    shuffled_cn: shuffledCn,
    shuffled_vi: shuffledVi,
  };
}

function buildFiveExtraDrillsV3(wordObj, profile, examples, pool, breakdown, seed, prng) {
  const w = wordObj.w;
  const tr = wordObj.tr;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const targetTokens = tokenizeViForJaccard(shortVi);
  const idBase = fnv1a32(`${w}:${seed}`).toString(36);

  const ex0 = examples.find((e) => e.cn.includes(w)) || examples[0];
  const ex1 = examples.find((e) => e.cn !== ex0.cn && e.cn.includes(w)) || examples[1] || ex0;

  // 1. true_false (2..3 items)
  const fakeMeaningHit = samplePoolWhere(
    pool,
    1,
    prng,
    (c) => c.w !== w && c.isCleanVi && jaccardSimilarity(targetTokens, c.tokenSet) < 0.25,
  )[0] || { w: '茶', shortVi: 'nước trà xanh' };

  const toneDists = generateToneDistractors(py);
  const tfTrue = {
    id: `tf_${idBase}_1`,
    type: 'true_false',
    sentence_cn: ex0.cn,
    statement_cn: ex0.cn,
    sentence_tr: ex0.tr,
    statement_py: ex0.py,
    statement_vi: `Trong câu này, từ “${w}” được dùng với nghĩa “${shortVi}”.`,
    claim_vi: `Trong câu này, từ “${w}” được dùng với nghĩa “${shortVi}”.`,
    is_true: true,
    explanation_vi: fastPolishVi(`Đúng! “${w}” ${wrapPy(py, true)} mang nghĩa "${shortVi}", khớp hoàn toàn với ngữ cảnh: ${ex0.vi}`),
  };
  const tfFalse = {
    id: `tf_${idBase}_2`,
    type: 'true_false',
    sentence_cn: ex1.cn,
    statement_cn: ex1.cn,
    sentence_tr: ex1.tr,
    statement_py: ex1.py,
    statement_vi: `Từ “${w}” trong câu trên mang nghĩa là “${fakeMeaningHit.shortVi}”.`,
    claim_vi: `Từ “${w}” trong câu trên mang nghĩa là “${fakeMeaningHit.shortVi}”.`,
    is_true: false,
    explanation_vi: fastPolishVi(`Sai! “${w}” mang nghĩa "${shortVi}", còn "${fakeMeaningHit.shortVi}" là nghĩa của từ khác (${fakeMeaningHit.w}).`),
  };
  const tfItems = seed % 2 === 0 ? [tfTrue, tfFalse] : [
    tfFalse,
    tfTrue,
    {
      id: `tf_${idBase}_3`,
      type: 'true_false',
      pinyinRequired: true,
      sentence_cn: `${w} ${wrapPy(toneDists[0], true)}`,
      statement_cn: `${w} ${wrapPy(toneDists[0], true)}`,
      sentence_tr: `${tr} ${wrapPy(toneDists[0], true)}`,
      statement_py: toneDists[0],
      statement_vi: `Phiên âm chuẩn của từ “${w}” là “${toneDists[0]}”.`,
      claim_vi: `Phiên âm chuẩn của từ “${w}” là “${toneDists[0]}”.`,
      is_true: false,
      explanation_vi: `Sai thanh điệu! Cách đọc chuẩn của “${w}” là ${wrapPy(py)}, không phải ${wrapPy(toneDists[0])}.`,
    },
  ];

  // 2. matching_4x4 (1 set, Jaccard < 0.35)
  const matching4x4 = buildMatching4x4(wordObj, pool, seed, prng);

  // 3. spot_error (2 items)
  const wrongTone = toneDists[randInt(prng, toneDists.length)] || toneDists[0];
  const spot1 = {
    id: `se_${idBase}_1`,
    type: 'spot_error',
    mutation_type: 'tone_mismatch',
    pinyinRequired: true,
    prompt_vi: `Tìm và sửa lỗi thanh điệu bị viết sai trong câu sau (từ trọng tâm “${w}”):`,
    question_vi: `Tìm và sửa lỗi thanh điệu bị viết sai trong câu sau (từ trọng tâm “${w}”):`,
    sentence_display: `${w} → [${wrongTone}] (nghĩa: ${shortVi})`,
    options: ensureFourUniqueOptions(py, toneDists, ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'], prng),
    answer: py,
    corrected_cn: `${w} ${wrapPy(py, true)}`,
    corrected_tr: `${tr} ${wrapPy(py, true)}`,
    explanation_vi: `Lỗi sai nằm ở dấu thanh [${wrongTone}]; phiên âm đúng của “${w}” là ${wrapPy(py)}.`,
  };

  const firstMw = getFirstMeasureWord(wordObj);
  let spot2;
  if (firstMw && firstMw.w !== w) {
    const wrongMw = COMMON_MEASURE_WORDS.find((m) => m.w !== firstMw.w) || { w: '条', py: 'tiáo' };
    const correctPhrase = `一${firstMw.w}${w}`;
    const wrongPhrases = shuffleWithPrng(
      COMMON_MEASURE_WORDS.filter((m) => m.w !== firstMw.w),
      prng,
    ).slice(0, 3).map((m) => `一${m.w}${w}`);
    spot2 = {
      id: `se_${idBase}_2`,
      type: 'spot_error',
      mutation_type: 'wrong_mw',
      prompt_vi: `Cụm lượng từ “一[${wrongMw.w}]${w}” đang dùng sai lượng từ. Chọn bản sửa chuẩn:`,
      question_vi: `Cụm lượng từ “一[${wrongMw.w}]${w}” đang dùng sai lượng từ. Chọn bản sửa chuẩn:`,
      sentence_display: `请给我一[${wrongMw.w}]${w}。`,
      options: ensureFourUniqueOptions(correctPhrase, wrongPhrases, [`一个个${w}`, `一条${w}`, `一件${w}`], prng),
      answer: correctPhrase,
      corrected_cn: `请给我${correctPhrase}。`,
      corrected_tr: toTraditional(`请给我${correctPhrase}。`),
      explanation_vi: `Lượng từ chuẩn đi với “${w}” là “${firstMw.w}” ${wrapPy(firstMw.py || 'gè', true)} → ${correctPhrase}.`,
    };
  } else {
    const wrongWordCand = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi);
    const badWord = wrongWordCand[0]?.w || '山';
    const flawedSentence = ex0.cn.includes(w)
      ? ex0.cn.split(w).join(`[${badWord}]`)
      : `今天我们在例句里重点复习了[${badWord}]这个词。`;
    const correctSentence = ex0.cn.includes(w) ? ex0.cn : `今天我们在例句里重点复习了${w}这个词。`;
    const spotHintVi = redactTargetInHint(ex0.vi, w, tr);
    spot2 = {
      id: `se_${idBase}_2`,
      type: 'spot_error',
      mutation_type: 'homophone_typo',
      prompt_vi: `Từ trong ngoặc [${badWord}] bị dùng sai nghĩa (ý đúng: “${spotHintVi}”). Chọn từ thay thế chính xác:`,
      question_vi: `Từ trong ngoặc [${badWord}] bị dùng sai nghĩa (ý đúng: “${spotHintVi}”). Chọn từ thay thế chính xác:`,
      sentence_display: flawedSentence,
      options: ensureFourUniqueOptions(w, wrongWordCand.map((c) => c.w), ['山', '茶', '桥', '雨'], prng),
      answer: w,
      corrected_cn: correctSentence,
      corrected_tr: ex0.cn.includes(w) ? ex0.tr : toTraditional(correctSentence),
      explanation_vi: `Thay [${badWord}] bằng “${w}” ${wrapPy(py, true)} để câu đúng ngữ nghĩa: ${correctSentence}`,
    };
  }
  const spotErrorItems = [spot1, spot2];

  // 4. audio_quiz (2 items)
  const audioDists1 = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi);
  const audioOpts1 = shuffleWithPrng(
    [
      { cn: w, tr, py, vi: shortVi },
      ...audioDists1.map((d) => ({ cn: d.w, tr: d.tr, py: d.py, vi: d.shortVi })),
    ],
    prng,
  );
  const audioDists2 = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi && !audioDists1.some((a) => a.w === c.w));
  const audioOpts2 = shuffleWithPrng(
    [
      { cn: w, tr, py, vi: shortVi },
      ...(audioDists2.length >= 3 ? audioDists2 : audioDists1).slice(0, 3).map((d) => ({ cn: d.w, tr: d.tr, py: d.py, vi: d.shortVi })),
    ],
    prng,
  );
  const audioQuizItems = [
    {
      id: `aq_${idBase}_1`,
      type: 'audio_quiz',
      audio_text_cn: w,
      audio_text_tr: tr,
      hint_py: py,
      question_vi: `Bấm nghe phát âm và chọn đúng chữ Hán + nghĩa tương ứng:`,
      options: audioOpts1,
      answer_cn: w,
      answer: w,
      explanation_vi: `Âm vừa đọc là “${w}” ${wrapPy(py, true)} — nghĩa: ${shortVi}.`,
    },
    {
      id: `aq_${idBase}_2`,
      type: 'audio_quiz',
      audio_text_cn: ex0.cn,
      audio_text_tr: ex0.tr,
      hint_py: ex0.py,
      question_vi: `Nghe câu ngắn sau và chọn từ khóa trọng tâm xuất hiện trong câu:`,
      options: audioOpts2,
      answer_cn: w,
      answer: w,
      explanation_vi: `Câu vừa nghe: “${ex0.cn}” ${wrapPy(ex0.py, true)} — từ khóa là “${w}” (${shortVi}).`,
    },
  ];

  // 5. image_guess (1 item with leak-proof blind_clue_svg)
  const blindSvg = buildBlindVisualClueSvg(wordObj, breakdown);
  const imgDists = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi);
  const imgOpts = shuffleWithPrng(
    [
      { cn: w, tr, py, vi: shortVi },
      ...imgDists.map((d) => ({ cn: d.w, tr: d.tr, py: d.py, vi: d.shortVi })),
    ],
    prng,
  );
  const profileMeta = POS_PROFILE_META[profile] || POS_PROFILE_META[POS_PROFILES.NOUN_ABSTRACT];
  const imageGuess = {
    id: `ig_${idBase}_1`,
    type: 'image_guess',
    target_hanzi: w,
    should_try_web_image: Boolean(profileMeta.supports_web_image),
    blind_clue_svg: blindSvg,
    category_vi: profileMeta.label_vi,
    clue_vi: `Gợi ý nghĩa: ${redactTargetInHint(shortVi, w, tr)} (${Array.from(w).length} ký tự).`,
    options: imgOpts,
    answer_cn: w,
    answer: w,
    explanation_vi: `Đáp án là “${w}” ${wrapPy(py, true)} — ${shortVi}.`,
  };

  const variants = {
    true_false_context: tfItems,
    true_false: tfItems,
    matching_4x4: matching4x4,
    error_spotting: spotErrorItems,
    spot_error: spotErrorItems,
    listening_choice: audioQuizItems,
    audio_quiz: audioQuizItems,
    image_guess: imageGuess,
  };

  const extra_drills = [
    ...tfItems,
    matching4x4,
    ...spotErrorItems,
    ...audioQuizItems,
    imageGuess,
  ];

  return { variants, extra_drills, blindSvg };
}

// ============================================================================
// 8. Related Chain & Main V3 Pack Builder
// ============================================================================

function buildRelatedChainItems(wordObj, pool, limit, prng) {
  const rawRel = getRelatedWordsForWord(wordObj, Math.max(limit, 6));
  const items = [];
  const seen = new Set([wordObj.w]);
  // Single pool slice shared across mini-quizzes (avoids 8 separate pool scans)
  const sharedDists = samplePoolWhere(pool, 16, prng, (c) => c.w !== wordObj.w && c.isCleanVi, 32);
  let distCursor = 0;

  const addRel = (r, relType) => {
    if (items.length >= limit || !r || !r.w || seen.has(r.w)) return;
    seen.add(r.w);
    const rw = toSimplified(String(r.w).trim());
    const rtr = toTraditional(rw, r.tr || '');
    const rIdx = (!r.py || !r.vi) ? getIndexEntrySync(rw) : null;
    const rpy = String(r.py || rIdx?.py || '').trim() || synthesizePinyinFast(rw, r);
    const rvi = shortGlossV3(r.vi || rIdx?.vi || '', 36);
    if (!rvi || rvi.length < 2) return;
    const dists = [];
    for (let k = 0; k < sharedDists.length && dists.length < 3; k += 1) {
      const c = sharedDists[(distCursor + k) % sharedDists.length];
      if (c && c.w !== rw && c.shortVi !== rvi) dists.push(c.shortVi);
    }
    distCursor = (distCursor + 3) % Math.max(1, sharedDists.length);
    items.push({
      w: rw,
      tr: rtr,
      py: rpy,
      hv: String(r.hv || '').trim().toUpperCase(),
      vi: rvi,
      hsk: String(r.hsk || '').trim(),
      relation: r.relation || relType || 'related',
      mini_quiz: {
        question_vi: `Từ liên quan “${rw}” ${wrapPy(rpy, true)} có nghĩa là gì?`,
        options: ensureFourUniqueOptions(rvi, dists, ['kế hoạch học tập', 'thời gian rảnh', 'người bạn thân', 'sản phẩm mới'], prng),
        answer: rvi,
      },
    });
  };

  for (const r of rawRel) addRel(r, r.relation);
  if (items.length < limit) {
    for (const c of wordObj.cmp || []) addRel(c, 'compound');
    for (const s of wordObj.syn || []) addRel(s, 'synonym');
  }
  return items;
}

function buildUsageNotesAndMistakes(wordObj, profile, examples) {
  const w = wordObj.w;
  const py = wordObj.py;
  const shortVi = wordObj.short_vi || shortGlossV3(wordObj.vi);
  const firstMw = getFirstMeasureWord(wordObj);
  const meta = POS_PROFILE_META[profile] || POS_PROFILE_META[POS_PROFILES.NOUN_ABSTRACT];
  const semanticRad = resolveSemanticRadical(wordObj);
  const idxEntry = getIndexEntrySync(w);
  const hskTag = wordObj.hsk || idxEntry?.hsk || '';

  const usageNotes = [];
  if (firstMw && firstMw.w !== w) {
    usageNotes.push(
      `Kết hợp lượng từ chuẩn: dùng “一${firstMw.w}${w}” (Số từ/这/那 + ${firstMw.w} + ${w}) khi đếm hoặc chỉ định “${shortVi}”.`,
    );
  }

  switch (profile) {
    case POS_PROFILES.NOUN_CONCRETE:
      usageNotes.push(
        `Vị trí câu: “${w}” là danh từ cụ thể, đứng làm chủ ngữ hoặc tân ngữ sau các động từ như 看, 买, 准备, 检查.`,
        `Mở rộng định ngữ: đặt tính từ hoặc cụm mô tả trước “的 + ${w}” (vd: 新的${w}, 靠谱的${w}).`,
      );
      break;
    case POS_PROFILES.NOUN_ABSTRACT:
      usageNotes.push(
        `Vị trí câu: “${w}” biểu thị khái niệm trừu tượng, thường đi cùng động từ 重视, 讨论, 提高, 了解 hoặc giới từ 关于.`,
        `Sắc thái diễn đạt: rất hợp trong giao tiếp công sở, viết email và bài luận${hskTag ? ` trình độ ${hskTag}` : ''}.`,
      );
      break;
    case POS_PROFILES.VERB_ACTION:
      usageNotes.push(
        `Cấu trúc hành động: “${w}” đứng làm vị ngữ chính, có thể kết hợp với trợ từ động thái 了 (hoàn thành), 正在 (đang diễn ra) hoặc 一下 (nhẹ nhàng).`,
        `Kết hợp năng nguyện: đặt sau 想, 要, 可以, 应该 để diễn đạt ý định hoặc đề nghị lịch sự.`,
      );
      break;
    case POS_PROFILES.ADJ_STATE:
      usageNotes.push(
        `Phó từ mức độ: khi làm vị ngữ, “${w}” thường đi cùng 很, 非常, 特别 hoặc 越来越 thay vì đứng trơ một mình.`,
        `Làm định ngữ: dùng mẫu “${w} + 的 + Danh từ” để mô tả đặc điểm sự vật.`,
      );
      break;
    case POS_PROFILES.MEASURE_WORD:
      usageNotes.push(
        `Khung chuẩn lượng từ: “Số từ (一/两/三) hoặc 这/那/每 + ${w} + Danh từ”; tránh lược bỏ lượng từ khi đếm.`,
        `Lưu ý biến điệu: chữ 一 (yī) đứng trước “${w}” sẽ biến điệu theo thanh điệu của “${w}”.`,
      );
      break;
    case POS_PROFILES.IDIOM_4CHAR:
      usageNotes.push(
        `Khối cố định: giữ nguyên 4 chữ “${w}”, không tách lẻ hoặc đảo trật tự chữ bên trong thành ngữ.`,
        `Ngữ cảnh dùng: có thể làm vị ngữ, định ngữ hoặc bổ ngữ giúp câu văn súc tích, giàu sức gợi.`,
      );
      break;
    case POS_PROFILES.FUNCTION_WORD:
      usageNotes.push(
        `Chức năng liên kết: “${w}” là hư từ giúp nối mạch logic giữa các vế câu hoặc điều chỉnh ngữ khí.`,
        `Vị trí bắt buộc: học thuộc theo cả cụm câu trọn vẹn thay vì dịch từng chữ rời sang tiếng Việt.`,
      );
      break;
    case POS_PROFILES.PROPER_SURNAME:
      usageNotes.push(
        `Cách xưng hô chuẩn: ghép “${w} + chức danh/danh xưng” (vd: ${w}老师, ${w}经理, ${w}先生, ${w}女士) chứ không đảo ngược như tiếng Việt.`,
        `Giới thiệu lịch sự: dùng mẫu “免贵姓${w}” khi trả lời câu hỏi “您贵姓？”.`,
      );
      break;
    case POS_PROFILES.PROPER_GEO_NAME:
      usageNotes.push(
        `Kết hợp giới từ: “${w}” thường đi sau 在 (ở), 从 (từ), 去 (đến), 来自 (đến từ) để nêu địa điểm hoặc tổ chức.`,
        `Mở rộng cụm danh từ: đặt “${w}” làm định ngữ trước danh từ chính (vd: ${w}的供应商, ${w}的文化).`,
      );
      break;
    default:
      usageNotes.push(
        `Ngữ cảnh sử dụng: “${w}” thuộc nhóm ${meta.label_vi.toLowerCase()}, nên ghi nhớ gắn với câu ví dụ đầy đủ để nắm đúng sắc thái.`,
      );
      break;
  }

  if (wordObj.cmp.length > 0) {
    const topCmp = wordObj.cmp
      .slice(0, 3)
      .map((c) => {
        const cVi = shortGlossV3(c.vi || getIndexEntrySync(c.w)?.vi || '', 20);
        return cVi ? `${c.w} (${cVi})` : c.w;
      })
      .join(', ');
    usageNotes.push(`Từ ghép mở rộng thực chiến: ${topCmp}.`);
  } else if (semanticRad && KANGXI_RADICAL_SEMANTICS[semanticRad]) {
    usageNotes.push(`Gợi ý bộ thủ: chữ gắn với bộ ${semanticRad} (${KANGXI_RADICAL_SEMANTICS[semanticRad]}), giúp liên tưởng nhanh nghĩa “${shortVi}”.`);
  }

  // Common mistakes tailored for Vietnamese learners
  const commonMistakes = [];
  if (profile === POS_PROFILES.ADJ_STATE) {
    commonMistakes.push(
      `Quên phó từ mức độ: nói “这个${w}” dễ mang sắc thái so sánh ngầm; giao tiếp tự nhiên nên nói “这个很${w}”.`,
      `Lỗi câu chữ 比: không ghép “A 比 B 很${w}”, mà phải đổi thành “A 比 B 更${w}” hoặc “A 比 B ${w}得多”.`,
    );
  } else if (profile === POS_PROFILES.VERB_ACTION) {
    commonMistakes.push(
      `Nhầm phủ định 不 và 没: phủ định việc đã xảy ra trong quá khứ phải dùng “没${w}” (không dùng “昨天不${w}了”).`,
      `Sai trật tự trạng ngữ: trong tiếng Trung, thời gian và nơi chốn (今天 / 在公司) luôn đứng TRƯỚC động từ “${w}”, không đặt cuối câu như tiếng Việt.`,
    );
  } else if (profile === POS_PROFILES.PROPER_SURNAME) {
    commonMistakes.push(
      `Đảo ngược trật tự xưng hô: người Việt hay nói nhầm “老师${w}”; tiếng Trung bắt buộc đặt họ lên trước thành “${w}老师”.`,
    );
  } else if (profile === POS_PROFILES.MEASURE_WORD) {
    commonMistakes.push(
      `Dùng “二” thay vì “两”: khi đếm số lượng 2 trước lượng từ “${w}”, phải nói “两${w}” chứ không nói “二${w}”.`,
    );
  } else {
    commonMistakes.push(
      `Dịch sát trật tự tiếng Việt: đặt định ngữ bổ nghĩa TRƯỚC “${w}” (vd: “重要的${w}”), không đặt sau danh từ như tiếng Việt.`,
      `Nhầm phủ định 不 và 没: với hành động đã diễn ra cùng “${w}” trong quá khứ, dùng “没” thay cho “不”.`,
    );
  }

  if (Array.isArray(wordObj.pys) && wordObj.pys.length > 1) {
    commonMistakes.push(
      `Đọc nhầm từ đa âm (${wordObj.pys.join(' / ')}): chú ý thanh điệu chuẩn ${py} ứng với nghĩa “${shortVi}”.`,
    );
  } else if (Array.isArray(wordObj.diff) && wordObj.diff.length > 0) {
    const d0 = wordObj.diff[0];
    const diffMsg = d0?.summary_vi || d0?.explain_vi || '';
    if (diffMsg) commonMistakes.push(`Dễ nhầm từ cận nghĩa: ${diffMsg}`);
  } else if (examples[0]?.cn) {
    commonMistakes.push(
      `Đọc sai thanh điệu: luyện phát âm rõ dấu thanh “${py}” trong câu trọn vẹn “${examples[0].cn}” để tránh hiểu nhầm nghĩa.`,
    );
  }

  return {
    usage_notes: usageNotes.slice(0, 4),
    common_mistakes_vi: commonMistakes.slice(0, 3),
  };
}

function buildCompactGrammarGuide(wordObj, profile, examples) {
  const w = wordObj.w;
  const py = wordObj.py;
  const cleanVi = wordObj.vi || shortGlossV3(wordObj.raw_vi);
  const shortVi = wordObj.short_vi || shortGlossV3(cleanVi);
  const firstMw = getFirstMeasureWord(wordObj);
  const meta = POS_PROFILE_META[profile] || POS_PROFILE_META[POS_PROFILES.NOUN_ABSTRACT];
  const posList = (wordObj.pos_defs || []).map((g) => String(g?.pos || '').trim()).filter(Boolean);
  const ex0 = examples[0];
  const ex1 = examples[1] || ex0;

  const patterns = [];
  if (firstMw) {
    patterns.push({
      formula: `Số từ (一/两/这/那) + ${firstMw.w} (${firstMw.py}) + ${w}`,
      example_cn: firstMw.phrase_cn,
      example_py: firstMw.phrase_py || `yī ${firstMw.py} ${py}`,
      example_vi: `một ${shortVi}`,
      note_vi: `Lượng từ chuẩn nhất cho "${w}" là "${firstMw.w}".`,
    });
  }
  patterns.push(
    {
      formula: `Mẫu câu chuẩn (${meta.label_vi}): Chủ ngữ + Trạng ngữ + ${w}`,
      example_cn: ex0.cn,
      example_py: ex0.py,
      example_vi: ex0.vi,
      note_vi: `Đặt "${w}" đúng vai trò ${meta.label_vi.toLowerCase()} trong câu.`,
    },
    {
      formula: `Ứng dụng mở rộng với "${w}"`,
      example_cn: ex1.cn,
      example_py: ex1.py,
      example_vi: ex1.vi,
      note_vi: `Luyện đọc cả câu theo ngữ điệu tự nhiên để nhớ lâu hơn.`,
    },
  );

  const uniquePys = Array.from(new Set((wordObj.pys || [py]).filter(Boolean)));
  const polyphoneNote = uniquePys.length > 1
    ? `Từ đa âm (${uniquePys.join(' / ')}): chú ý ngữ cảnh và từ loại để đọc đúng thanh điệu.`
    : `Từ "${w}" đọc chuẩn là "${py}" — giữ rõ thanh điệu khi nói nhanh.`;

  const radNote = wordObj.rad
    ? `Chữ có bộ thủ chính "${wordObj.rad}"${wordObj.hv ? `, âm Hán Việt ${wordObj.hv}` : ''}, gắn với nghĩa "${shortVi}".`
    : `Ghi nhớ "${w}" qua âm Hán Việt "${wordObj.hv || py}" kết hợp nghĩa "${shortVi}".`;

  const collocationTips = [];
  if (wordObj.cmp.length > 0) {
    const top = wordObj.cmp
      .slice(0, 4)
      .map((c) => {
        const cVi = shortGlossV3(c.vi || getIndexEntrySync(c.w)?.vi || '', 22);
        return cVi ? `${c.w} (${cVi})` : c.w;
      })
      .join(' · ');
    collocationTips.push(`Cụm từ ghép hay gặp: ${top}.`);
  }
  if (wordObj.syn.length > 0) {
    const topSyn = wordObj.syn.slice(0, 3).map((s) => `${s.w}${s.py ? ` (${s.py})` : ''}`).join(', ');
    collocationTips.push(`Từ cận nghĩa nên đối chiếu: ${topSyn}.`);
  }
  if (collocationTips.length === 0) {
    collocationTips.push(`Tự đặt thêm 1 câu gắn với công việc hằng ngày có từ "${w}" để biến thành phản xạ.`);
  }

  const { usage_notes, common_mistakes_vi } = buildUsageNotesAndMistakes(wordObj, profile, examples);

  return {
    pos_list: posList.length > 0 ? posList : [meta.label_vi],
    core_meaning_vi: cleanVi,
    patterns: patterns.slice(0, 3),
    polyphone_note: polyphoneNote,
    radical_mnemonic: radNote,
    collocation_tips: collocationTips,
    usage_notes,
    common_mistakes_vi,
  };
}

/**
 * Main v3.0.0/v4.0.0 Procedural Practice Pack Builder (< 2 ms/word, 100% coverage across 72,000 words).
 */
export function buildWordPracticePackV3(wordObj, options = {}) {
  const norm = normalizeWordObj(wordObj);
  const w = norm.w;
  const seed = normalizeSeed(w, options?.seed ?? PRACTICE_V3_DEFAULTS.seed);
  const scriptMode = normalizeScriptMode(options?.scriptMode, 'simplified');
  const includeRelatedChain = options?.includeRelatedChain !== false;
  const includeVisualCard = options?.includeVisualCard !== false;
  const relatedLimit = Math.max(1, Math.min(12, Number(options?.relatedChainLimit) || 8));

  const prng = createPrng(mixWordSeed(w, seed, 17));
  const pool = getPreparedPool(options?.samplePool);
  const profile = classifyPosProfile(norm);

  const relatedWords = includeRelatedChain
    ? buildRelatedChainItems(norm, pool, relatedLimit, prng)
    : [];

  const examples = buildTenExamplesV3(norm, profile, seed, prng, relatedWords);
  const mcQuizzes = buildTenMcQuizzesV3(norm, profile, examples, pool, relatedWords, seed, prng);
  const translationDrills = buildTenTranslationDrillsV3(norm, profile, examples, seed, prng);
  const wordOrderPuzzles = buildFourWordOrderPuzzlesV3(norm, examples, seed, prng);
  const { variants, extra_drills, blindSvg } = buildFiveExtraDrillsV3(
    norm,
    profile,
    examples,
    pool,
    norm.char_breakdown,
    seed,
    prng,
  );
  const enrichedPosDefs = ensureTenExamplesPerSense(wordObj || norm, wordObj?.pos_defs || norm.pos_defs);
  const allSenseExamples = getAllSenseExamplesFlat(enrichedPosDefs);
  const realisticGuide = buildRealisticGrammarGuide(
    wordObj || norm,
    enrichedPosDefs,
    allSenseExamples.length > 0 ? allSenseExamples : examples,
    { breakdown: norm.char_breakdown },
  );
  const commonMistakesStrings = Array.isArray(realisticGuide.common_mistakes)
    ? realisticGuide.common_mistakes.map((m) =>
        m && typeof m === 'object'
          ? `Sai: ${m.wrong} -> Đúng: ${m.right}${m.why_vi ? ` (${m.why_vi})` : ''}`
          : String(m || '')
      ).filter(Boolean)
    : [];
  const grammarGuide = {
    ...realisticGuide,
    usage_notes: Array.isArray(realisticGuide.usage_notes) && realisticGuide.usage_notes.length > 0
      ? realisticGuide.usage_notes
      : buildCompactGrammarGuide(norm, profile, examples).usage_notes,
    common_mistakes_vi: commonMistakesStrings.length > 0
      ? commonMistakesStrings
      : buildCompactGrammarGuide(norm, profile, examples).common_mistakes_vi,
  };

  let visualCard;
  if (includeVisualCard) {
    visualCard = buildVisualCard(norm, norm.char_breakdown, blindSvg);
  } else {
    visualCard = {
      category_vi: POS_PROFILE_META[profile]?.label_vi || 'Từ vựng tiếng Trung',
      badge_text: 'HanCidian 汉典',
      blind_clue_svg: blindSvg,
    };
  }

  return {
    version: V3_SCHEMA_VERSION,
    schema_version: V3_SCHEMA_VERSION,
    seed,
    seed_code: seedToCode(seed),
    seed_label: seedToLabel(seed),
    profile,
    pos_profile: profile,
    profile_meta: POS_PROFILE_META[profile] || POS_PROFILE_META[POS_PROFILES.NOUN_ABSTRACT],
    script_mode: scriptMode,
    w: norm.w,
    tr: norm.tr,
    py: norm.py,
    pys: norm.pys,
    hv: norm.hv,
    vi: norm.vi,
    short_vi: norm.short_vi,
    hsk: norm.hsk,
    rad: norm.rad,
    pos_defs: enrichedPosDefs,
    all_sense_examples: allSenseExamples,
    examples,
    mc_quizzes: mcQuizzes,
    translation_drills: translationDrills,
    word_order_puzzles: wordOrderPuzzles,
    variants,
    extra_drills,
    related_chain: relatedWords,
    grammar_guide: grammarGuide,
    usage_notes: grammarGuide.usage_notes,
    common_mistakes: grammarGuide.common_mistakes || [],
    common_mistakes_vi: grammarGuide.common_mistakes_vi,
    visual_card: visualCard,
    stats: {
      base_catalog_words: 72000,
      base_catalog_exercises: TOTAL_PROCEDURAL_QUESTIONS,
      questions_per_word: QUESTIONS_PER_WORD_V7,
      mc_count: mcQuizzes.length,
      translation_count: translationDrills.length,
      example_count: examples.length,
      word_order_count: wordOrderPuzzles.length,
      extra_drill_types: 5,
    },
  };
}

export const generateWordPracticePackV3 = buildWordPracticePackV3;

// ============================================================================
// 9. Infinite 0-AI Variant Generator, Related Words Pack & Tab 3 720k Drill
// ============================================================================

/**
 * Generates a brand-new 0-AI exercise variant by switching to `nextSeed`
 * (guarantees >= 80% fresh examples, questions, distractors, and ordering vs previous seed).
 */
export function generateRandomExerciseVariant(wordObj, nextSeed, options = {}) {
  const norm = normalizeWordObj(wordObj);
  const prevSeed = options?.prevSeed !== undefined ? normalizeSeed(norm.w, options.prevSeed) : null;
  let resolvedSeed;
  if (nextSeed === undefined || nextSeed === null || nextSeed === '') {
    resolvedSeed = ((Date.now() & 0xffff) ^ ((Math.random() * 0xffff) | 0)) >>> 0;
    if (resolvedSeed === 0) resolvedSeed = 1337;
  } else {
    resolvedSeed = normalizeSeed(norm.w, nextSeed);
  }
  if (prevSeed !== null && resolvedSeed === prevSeed) {
    resolvedSeed = ((resolvedSeed + 7919) & 0xffff) || 7919;
  }
  return buildWordPracticePackV3(norm, { ...options, seed: resolvedSeed });
}

/**
 * Builds a focused chain-practice pack combining 1 root word + its related compounds/synonyms.
 */
export function buildRelatedWordsPack(wordObj, relatedWords = [], options = {}) {
  const root = normalizeWordObj(wordObj);
  const seed = normalizeSeed(root.w, options?.seed ?? 0);
  const scriptMode = normalizeScriptMode(options?.scriptMode, 'simplified');
  const prng = createPrng(mixWordSeed(root.w, seed, 91));
  const pool = getPreparedPool(options?.samplePool);

  const sourceRelated = Array.isArray(relatedWords) && relatedWords.length > 0
    ? relatedWords
    : getRelatedWordsForWord(root, 8);

  const normalizedRelated = [];
  const seen = new Set([root.w]);
  for (let i = 0; i < sourceRelated.length && normalizedRelated.length < 8; i += 1) {
    const r = normalizeWordObj(sourceRelated[i]);
    if (!r.w || seen.has(r.w)) continue;
    seen.add(r.w);
    normalizedRelated.push(r);
  }

  const allNodes = [root, ...normalizedRelated];
  const chainMc = [];
  const chainTranslations = [];

  for (let i = 0; i < allNodes.length && chainMc.length < 10; i += 1) {
    const node = allNodes[i];
    const pack = buildWordPracticePackV3(node, {
      seed: (seed + i * 31) >>> 0,
      samplePool: options?.samplePool || pool,
      scriptMode,
      includeRelatedChain: false,
      includeVisualCard: false,
    });
    // Pick 1-2 varied MC questions + 1 translation per node in the chain
    const pickIdx = i % pack.mc_quizzes.length;
    chainMc.push(pack.mc_quizzes[pickIdx]);
    if (chainMc.length < 10 && i < 2) {
      chainMc.push(pack.mc_quizzes[(pickIdx + 3) % pack.mc_quizzes.length]);
    }
    if (chainTranslations.length < 6) {
      chainTranslations.push(pack.translation_drills[0]);
    }
  }

  const chainMatching = buildMatching4x4(root, pool, seed, prng, normalizedRelated);

  return {
    version: V3_SCHEMA_VERSION,
    seed,
    seed_code: seedToCode(seed),
    script_mode: scriptMode,
    root_word: {
      w: root.w,
      tr: root.tr,
      py: root.py,
      hv: root.hv,
      vi: root.vi,
      short_vi: root.short_vi,
    },
    related_words: normalizedRelated.map((r) => ({
      w: r.w,
      tr: r.tr,
      py: r.py,
      hv: r.hv,
      vi: r.vi,
      short_vi: r.short_vi,
      hsk: r.hsk,
    })),
    chain_mc_quizzes: chainMc,
    chain_matching_4x4: chainMatching,
    chain_translation_drills: chainTranslations,
    stats: {
      node_count: allNodes.length,
      mc_count: chainMc.length,
      translation_count: chainTranslations.length,
    },
  };
}

/**
 * Tab 3 Random Catalog Drill Builder (< 15 ms): draws random words from user notebook,
 * search subset, or the full 72,000-word catalog and assembles a mixed drill set across
 * MC, Translation, Word Order, True/False, Matching 4x4, Spot Error, Audio Quiz & Image Guess.
 */
export function buildRandomCatalogDrill({
  words = [],
  seed,
  mode = 'mixed',
  count = 8,
  samplePool,
  scriptMode = 'simplified',
  hskLevel = '',
} = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const resolvedSeed = seed !== undefined && seed !== null && seed !== ''
    ? normalizeSeed('catalog', seed)
    : (((Date.now() & 0xffff) ^ ((Math.random() * 0xffff) | 0)) >>> 0) || 2026;
  const prng = createPrng(mixWordSeed('catalog_720k', resolvedSeed, 53));
  const resolvedScript = normalizeScriptMode(scriptMode, 'simplified');
  const targetCount = Math.max(4, Math.min(20, Number(count) || 8));
  const pool = getPreparedPool(samplePool);

  // Optional HSK 3.0 level filter ('1'..'6', '7-9', '1-2', '3-4', '5-6', 'all')
  const rawHskLevel = String(hskLevel ?? '').trim();
  const hskFilterPool = rawHskLevel ? getHsk3LevelPool(rawHskLevel) : [];

  // Build candidate source list: HSK 3.0 level pool when requested, else caller words, else prepared 72k pool
  let sourceList;
  if (rawHskLevel && hskFilterPool.length > 0) {
    if (Array.isArray(words) && words.length > 0 && rawHskLevel.toLowerCase() !== 'all') {
      const hskSet = new Set(hskFilterPool.map((item) => item.w));
      const matchedCaller = words
        .map((item) => normalizeWordObj(item))
        .filter((x) => x.w && hskSet.has(x.w));
      sourceList = matchedCaller.length >= targetCount ? matchedCaller : [...matchedCaller, ...hskFilterPool];
    } else {
      sourceList = hskFilterPool;
    }
  } else if (Array.isArray(words) && words.length > 0) {
    sourceList = words.map((item) => normalizeWordObj(item)).filter((x) => x.w);
  } else {
    sourceList = pool;
  }

  const picked = [];
  const seenW = new Set();
  const sourceLen = sourceList.length;
  if (sourceLen > 0) {
    const start = randInt(prng, sourceLen);
    const step = [1, 3, 5, 7, 11, 13][randInt(prng, 6)];
    for (let k = 0; k < sourceLen * 2 && picked.length < targetCount; k += 1) {
      const item = sourceList[(start + k * step) % sourceLen];
      if (!item || !item.w || seenW.has(item.w)) continue;
      seenW.add(item.w);
      picked.push(normalizeWordObj(item));
    }
  }
  while (picked.length < Math.min(4, pool.length)) {
    const item = pool[picked.length];
    if (item && !seenW.has(item.w)) {
      seenW.add(item.w);
      picked.push(normalizeWordObj(item));
    } else {
      break;
    }
  }

  const mcQuizzes = [];
  const translationDrills = [];
  const wordOrderPuzzles = [];
  const trueFalse = [];
  const spotError = [];
  const audioQuiz = [];
  const sampledSlots = [];
  let imageGuess = null;

  for (let i = 0; i < picked.length; i += 1) {
    const word = picked[i];
    const subSeed = ((resolvedSeed + i * 97 + 13) >>> 0);
    const slotBase = (resolvedSeed + i * 37) % QUESTIONS_PER_WORD_V7;

    // Sample across all 100 slots (T0..T9) for full 7,200,000-question coverage
    const mcTrackSlot = ((slotBase % 5) * 10) + ((resolvedSeed + i * 7) % 10); // T0..T4 (00..49)
    const mcPick = buildWordQuestionSlot(word, mcTrackSlot, {
      seed: subSeed,
      samplePool: samplePool || pool,
      scriptMode: resolvedScript,
    });
    mcQuizzes.push(mcPick);
    sampledSlots.push({ w: word.w, slotIndex: mcTrackSlot, track: mcPick.track });

    if (translationDrills.length < Math.max(4, Math.ceil(targetCount / 2))) {
      // Sample VI->ZH (60..64) so translation drills remain directly gradable in Chinese
      const trSlot = 60 + ((resolvedSeed + i * 3) % 5);
      translationDrills.push(
        buildWordQuestionSlot(word, trSlot, {
          seed: subSeed,
          samplePool: samplePool || pool,
          scriptMode: resolvedScript,
        }),
      );
      sampledSlots.push({ w: word.w, slotIndex: trSlot, track: 6 });
    }
    if (wordOrderPuzzles.length < 3) {
      const woSlot = 70 + ((resolvedSeed + i * 3) % 10);
      wordOrderPuzzles.push(
        buildWordQuestionSlot(word, woSlot, {
          seed: subSeed,
          samplePool: samplePool || pool,
          scriptMode: resolvedScript,
        }),
      );
      sampledSlots.push({ w: word.w, slotIndex: woSlot, track: 7 });
    }
    if (trueFalse.length < 3) {
      const tfSlot = 80 + ((resolvedSeed + i * 3) % 10);
      trueFalse.push(
        buildWordQuestionSlot(word, tfSlot, {
          seed: subSeed,
          samplePool: samplePool || pool,
          scriptMode: resolvedScript,
        }),
      );
      sampledSlots.push({ w: word.w, slotIndex: tfSlot, track: 8 });
    }
    if (spotError.length < 2) {
      const seSlot = 50 + ((resolvedSeed + i * 3) % 10);
      spotError.push(
        buildWordQuestionSlot(word, seSlot, {
          seed: subSeed,
          samplePool: samplePool || pool,
          scriptMode: resolvedScript,
        }),
      );
      sampledSlots.push({ w: word.w, slotIndex: seSlot, track: 5 });
    }
    if (audioQuiz.length < 2) {
      const aqSlot = 90 + ((resolvedSeed + i) % 4);
      audioQuiz.push(
        buildWordQuestionSlot(word, aqSlot, {
          seed: subSeed,
          samplePool: samplePool || pool,
          scriptMode: resolvedScript,
        }),
      );
      sampledSlots.push({ w: word.w, slotIndex: aqSlot, track: 9 });
    }
    if (!imageGuess) {
      imageGuess = buildWordQuestionSlot(word, 99, {
        seed: subSeed,
        samplePool: samplePool || pool,
        scriptMode: resolvedScript,
      });
      sampledSlots.push({ w: word.w, slotIndex: 99, track: 9 });
    }
  }

  const matching4x4 = picked.length > 0
    ? buildMatching4x4(picked[0], pool, resolvedSeed, prng, picked.slice(1))
    : null;

  // Assemble unified playable items queue filtered by `mode`
  const items = [];
  const pushWithKind = (kind, arr) => {
    for (const entry of arr) {
      if (entry) items.push({ ...entry, kind });
    }
  };
  if (mode === 'mc') {
    pushWithKind('mc', mcQuizzes);
  } else if (mode === 'translation') {
    pushWithKind('translation', translationDrills);
  } else if (mode === 'word_order') {
    pushWithKind('word_order', wordOrderPuzzles);
  } else if (mode === 'true_false') {
    pushWithKind('true_false', trueFalse);
  } else if (mode === 'matching') {
    if (matching4x4) items.push({ ...matching4x4, kind: 'matching_4x4' });
  } else if (mode === 'spot_error') {
    pushWithKind('spot_error', spotError);
  } else if (mode === 'audio') {
    pushWithKind('audio_quiz', audioQuiz);
  } else if (mode === 'image_guess') {
    if (imageGuess) items.push({ ...imageGuess, kind: 'image_guess' });
  } else {
    pushWithKind('mc', mcQuizzes.slice(0, 4));
    pushWithKind('true_false', trueFalse.slice(0, 2));
    if (matching4x4) items.push({ ...matching4x4, kind: 'matching_4x4' });
    pushWithKind('spot_error', spotError.slice(0, 2));
    pushWithKind('audio_quiz', audioQuiz.slice(0, 2));
    if (imageGuess) items.push({ ...imageGuess, kind: 'image_guess' });
    pushWithKind('word_order', wordOrderPuzzles.slice(0, 2));
    pushWithKind('translation', translationDrills.slice(0, 3));
  }

  const elapsedMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));

  return {
    version: V3_SCHEMA_VERSION,
    seed: resolvedSeed,
    seed_code: seedToCode(resolvedSeed),
    seed_label: seedToLabel(resolvedSeed),
    mode,
    hsk_level: rawHskLevel || 'all',
    script_mode: resolvedScript,
    source_word_count: sourceList.length,
    selected_words: picked.map((p) => ({
      w: p.w,
      tr: p.tr,
      py: p.py,
      hv: p.hv,
      vi: p.short_vi,
      hsk: p.hsk,
    })),
    sampled_slots: sampledSlots,
    mc_quizzes: mcQuizzes,
    translation_drills: translationDrills,
    word_order_puzzles: wordOrderPuzzles,
    true_false: trueFalse,
    matching_4x4: matching4x4,
    spot_error: spotError,
    audio_quiz: audioQuiz,
    image_guess: imageGuess,
    items,
    stats: {
      base_catalog_words: 72000,
      base_catalog_exercises: TOTAL_PROCEDURAL_QUESTIONS,
      questions_per_word: QUESTIONS_PER_WORD_V7,
      total_items: items.length,
      elapsed_ms: elapsedMs,
    },
  };
}

// ============================================================================
// 10. 7,200,000-Question O(1) Lazy Address Space (72,000 Words x 100 Slots)
//     G in [0 .. 7,199,999] -> wordIdx = floor(G / 100), slotIndex = G % 100
//     track = floor(slotIndex / 10) in [0..9], variant = slotIndex % 10 in [0..9]
// ============================================================================

export const SKILL_TRACKS_V7 = Object.freeze([
  Object.freeze({ id: 0, code: 'T0', label_vi: 'Nghĩa & Sắc thái ngữ cảnh' }),
  Object.freeze({ id: 1, code: 'T1', label_vi: 'Pinyin, Thanh điệu & Biến âm' }),
  Object.freeze({ id: 2, code: 'T2', label_vi: 'Điền khuyết ngữ cảnh' }),
  Object.freeze({ id: 3, code: 'T3', label_vi: 'Ngữ pháp, Lượng từ, Bộ thủ & Hán Việt' }),
  Object.freeze({ id: 4, code: 'T4', label_vi: 'Chữ viết Giản ⇄ Phồn & Tự dạng' }),
  Object.freeze({ id: 5, code: 'T5', label_vi: 'Tìm lỗi sai & Bắt bệnh ngữ pháp' }),
  Object.freeze({ id: 6, code: 'T6', label_vi: 'Dịch 2 chiều Trung ⇄ Việt' }),
  Object.freeze({ id: 7, code: 'T7', label_vi: 'Sắp xếp câu chuẩn ngữ pháp' }),
  Object.freeze({ id: 8, code: 'T8', label_vi: 'Phán đoán Đúng / Sai ngữ cảnh' }),
  Object.freeze({ id: 9, code: 'T9', label_vi: 'Nghe hiểu, Ghép cặp 4×4 & Đuổi hình' }),
]);

const T0_PRAGMATIC_DOMAINS = Object.freeze([
  { id: 'doi_song', label: 'Đời sống hằng ngày', cnLead: '在日常生活中，', pyLead: 'Zài rìcháng shēnghuó zhōng, ', viLead: 'Trong đời sống hằng ngày, ', qFmt: 'Trong ngữ cảnh Đời sống hằng ngày, từ “{w}” {py} mang nghĩa tiếng Việt sát nhất là gì?' },
  { id: 'cong_so', label: 'Công sở & Hội họp', cnLead: '在办公室开会时，', pyLead: 'Zài bàngōngshì kāihuì shí, ', viLead: 'Khi họp ở văn phòng, ', qFmt: 'Trong môi trường Công sở & Hội họp, từ “{w}” {py} diễn đạt ý nào sau đây?' },
  { id: 'du_lich', label: 'Du lịch & Khám phá', cnLead: '出门旅游的时候，', pyLead: 'Chūmén lǚyóu de shíhou, ', viLead: 'Khi đi du lịch xa, ', qFmt: 'Khi giao tiếp Du lịch & Khám phá, nghe thấy từ “{w}” {py} bạn hiểu là gì?' },
  { id: 'hoc_duong', label: 'Học đường & Tự học', cnLead: '在课堂讨论中，', pyLead: 'Zài kètáng tǎolùn zhōng, ', viLead: 'Trong buổi thảo luận trên lớp, ', qFmt: 'Trong bối cảnh Học đường & Tự học, chọn nghĩa chuẩn nhất của từ “{w}” {py}:' },
  { id: 'thuong_mai', label: 'Thương mại & Đối tác', cnLead: '跟客户沟通时，', pyLead: 'Gēn kèhù gōutōng shí, ', viLead: 'Khi trao đổi với khách hàng, ', qFmt: 'Trong giao dịch Thương mại & Đối tác, từ “{w}” {py} mang sắc thái nghĩa nào?' },
  { id: 'gia_dinh', label: 'Gia đình & Người thân', cnLead: '晚上在家里聊天时，', pyLead: 'Wǎnshang zài jiā lǐ liáotiān shí, ', viLead: 'Buổi tối trò chuyện ở nhà, ', qFmt: 'Trong hội thoại Gia đình & Người thân, người nói dùng “{w}” {py} với nghĩa nào?' },
  { id: 'am_thuc', label: 'Ẩm thực & Gặp gỡ', cnLead: '周末和朋友聚餐时，', pyLead: 'Zhōumò hé péngyou jùcān shí, ', viLead: 'Cuối tuần đi ăn cùng bạn bè, ', qFmt: 'Khi trò chuyện về Ẩm thực & Gặp gỡ, từ “{w}” {py} tương ứng với nghĩa Việt nào?' },
  { id: 'suc_khoe', label: 'Sức khỏe & Sinh hoạt', cnLead: '平时注意生活节奏时，', pyLead: 'Píngshí zhùyì shēnghuó jiézòu shí, ', viLead: 'Khi giữ nhịp sống lành mạnh, ', qFmt: 'Trong chủ đề Sức khỏe & Sinh hoạt, từ “{w}” {py} chỉ điều gì dưới đây?' },
  { id: 'cong_nghe', label: 'Công nghệ & Trực tuyến', cnLead: '在网上查阅资料时，', pyLead: 'Zài wǎngshàng cháyuè zīliào shí, ', viLead: 'Khi tra cứu tài liệu trực tuyến, ', qFmt: 'Khi đọc nội dung Công nghệ & Trực tuyến, từ “{w}” {py} có nghĩa chính xác là gì?' },
  { id: 'trang_trong', label: 'Văn phong trang trọng', cnLead: '在正式书面报告里，', pyLead: 'Zài zhèngshì shūmiàn bàogào lǐ, ', viLead: 'Trong báo cáo chính thức, ', qFmt: 'Ở sắc thái Văn phong trang trọng, chọn giải nghĩa chuẩn cho từ “{w}” {py}:' },
]);

const TONE_LABELS_VI = Object.freeze({
  1: 'Thanh 1 (ngang cao)',
  2: 'Thanh 2 (đi lên)',
  3: 'Thanh 3 (xuống rồi lên)',
  4: 'Thanh 4 (dứt khoát xuống)',
  5: 'Thanh nhẹ (khinh thanh)',
});

const INITIAL_CONTRAST_PAIRS = Object.freeze([
  ['zh', 'z'], ['z', 'zh'],
  ['ch', 'c'], ['c', 'ch'],
  ['sh', 's'], ['s', 'sh'],
  ['n', 'l'], ['l', 'n'],
  ['f', 'h'], ['h', 'f'],
  ['j', 'q'], ['q', 'x'], ['x', 's'],
  ['b', 'p'], ['p', 'b'],
  ['d', 't'], ['t', 'd'],
  ['g', 'k'], ['k', 'g'],
  ['r', 'l'],
]);

const FINAL_CONTRAST_PAIRS = Object.freeze([
  ['īng', 'īn'], ['íng', 'ín'], ['ǐng', 'ǐn'], ['ìng', 'ìn'], ['ing', 'in'],
  ['īn', 'īng'], ['ín', 'íng'], ['ǐn', 'ǐng'], ['ìn', 'ìng'], ['in', 'ing'],
  ['ēng', 'ēn'], ['éng', 'én'], ['ěng', 'ěn'], ['èng', 'èn'], ['eng', 'en'],
  ['ēn', 'ēng'], ['én', 'éng'], ['ěn', 'ěng'], ['èn', 'èng'], ['en', 'eng'],
  ['āng', 'ān'], ['áng', 'án'], ['ǎng', 'ǎn'], ['àng', 'àn'], ['ang', 'an'],
  ['ān', 'āng'], ['án', 'áng'], ['ǎn', 'ǎng'], ['àn', 'àng'], ['an', 'ang'],
  ['ōng', 'ēng'], ['óng', 'éng'], ['ǒng', 'ěng'], ['òng', 'èng'],
  ['āo', 'ōu'], ['áo', 'óu'], ['ǎo', 'ǒu'], ['ào', 'òu'],
  ['ōu', 'āo'], ['óu', 'áo'], ['ǒu', 'ǎo'], ['òu', 'ào'],
  ['āi', 'ēi'], ['ái', 'éi'], ['ǎi', 'ěi'], ['ài', 'èi'],
  ['ēi', 'āi'], ['éi', 'ái'], ['ěi', 'ǎi'], ['èi', 'ài'],
  ['ǖ', 'ū'], ['ǘ', 'ú'], ['ǚ', 'ǔ'], ['ǜ', 'ù'],
]);

const PINYIN_SYLLABLE_EXTRACT_RE = /(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:[iīíǐì][aāáǎà]ng|[uūúǔù][aāáǎà]ng|[iīíǐì][oōóǒò]ng|[iīíǐì][aāáǎà]o|[iīíǐì][aāáǎà]n|[uūúǔù][aāáǎà]i|[uūúǔù][aāáǎà]n|[aāáǎà]ng|[eēéěè]ng|[iīíǐì]ng|[oōóǒò]ng|[aāáǎà]i|[eēéěè]i|[aāáǎà]o|[oōóǒò]u|[aāáǎà]n|[eēéěè]n|[iīíǐì]n|[uūúǔù]n|[iīíǐì][aāáǎà]|[iīíǐì][eēéěè]|[iīíǐì][uūúǔù]|[uūúǔù][aāáǎà]|[uūúǔù][oōóǒò]|[uūúǔù][iīíǐì]|[uūúǔùüǖǘǚǜ][eēéěè]|[eēéěè]r|[aāáǎàeēéěèiīíǐìoōóǒòuūúǔùüǖǘǚǜ])r?/gi;

function extractPinyinSyllables(py) {
  const clean = String(py || '').trim().toLowerCase();
  if (!clean) return [];
  const pieces = clean.split(/[\s'·/-]+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < pieces.length; i += 1) {
    const matches = pieces[i].match(PINYIN_SYLLABLE_EXTRACT_RE);
    if (matches && matches.length > 0) {
      for (let j = 0; j < matches.length; j += 1) out.push(matches[j]);
    } else {
      out.push(pieces[i]);
    }
  }
  return out;
}

function detectSyllableTone(syl) {
  const s = String(syl || '');
  if (/[āēīōūǖĀĒĪŌŪǕ]/.test(s)) return 1;
  if (/[áéíóúǘÁÉÍÓÚǗ]/.test(s)) return 2;
  if (/[ǎěǐǒǔǚǍĚǏǑǓǙ]/.test(s)) return 3;
  if (/[àèìòùǜÀÈÌÒÙǛ]/.test(s)) return 4;
  return 5;
}

function buildInitialContrastDistractors(py) {
  const src = String(py || '').trim();
  const out = [];
  const seen = new Set([src.toLowerCase()]);
  for (let i = 0; i < INITIAL_CONTRAST_PAIRS.length && out.length < 3; i += 1) {
    const [from, to] = INITIAL_CONTRAST_PAIRS[i];
    const re = new RegExp(`(^|[\\s'·])${from}`, 'i');
    if (re.test(src)) {
      const mut = src.replace(re, `$1${to}`);
      if (mut && !seen.has(mut.toLowerCase())) {
        seen.add(mut.toLowerCase());
        out.push(mut);
      }
    }
  }
  if (out.length < 3) {
    for (const d of generateToneDistractors(src)) {
      if (out.length >= 3) break;
      if (!seen.has(d.toLowerCase())) {
        seen.add(d.toLowerCase());
        out.push(d);
      }
    }
  }
  return out;
}

function buildFinalContrastDistractors(py) {
  const src = String(py || '').trim();
  const out = [];
  const seen = new Set([src.toLowerCase()]);
  for (let i = 0; i < FINAL_CONTRAST_PAIRS.length && out.length < 3; i += 1) {
    const [from, to] = FINAL_CONTRAST_PAIRS[i];
    if (src.includes(from)) {
      const mut = src.replace(from, to);
      if (mut && !seen.has(mut.toLowerCase())) {
        seen.add(mut.toLowerCase());
        out.push(mut);
      }
    }
  }
  if (out.length < 3) {
    for (const d of generateToneDistractors(src)) {
      if (out.length >= 3) break;
      if (!seen.has(d.toLowerCase())) {
        seen.add(d.toLowerCase());
        out.push(d);
      }
    }
  }
  return out;
}

/**
 * O(1) single-sentence generator for a specific variant (0..9), POS-validated with 0 tense clashes.
 */
function buildSingleSlotSentence(norm, profile, variant, prng) {
  const w = norm.w;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const mw = getFirstMeasureWord(norm);
  const v = ((variant % 10) + 10) % 10;

  const s1 = SUBJECT_SLOTS[(v * 3 + randInt(prng, 2)) % SUBJECT_SLOTS.length];
  const s2 = SUBJECT_SLOTS[(v * 3 + 5 + randInt(prng, 2)) % SUBJECT_SLOTS.length];
  const tmPast = PAST_TIME_SLOTS[v % PAST_TIME_SLOTS.length];
  const tmHabit = HABIT_TIME_SLOTS[v % HABIT_TIME_SLOTS.length];
  const tmFuture = FUTURE_TIME_SLOTS[v % FUTURE_TIME_SLOTS.length];
  const plPhys = PHYSICAL_PLACE_SLOTS[v % PHYSICAL_PLACE_SLOTS.length];
  const plCtx = CONTEXT_PLACE_SLOTS[v % CONTEXT_PLACE_SLOTS.length];
  const concreteSubtype = profile === POS_PROFILES.NOUN_CONCRETE ? classifyConcreteSubtype(norm) : '';

  const ctx = { w, py, shortVi, mw, s1, s2, tmPast, tmHabit, tmFuture, plPhys, plCtx, concreteSubtype };
  const profFrames = buildProfileFrames(profile, ctx);
  let chosen;
  if (v < profFrames.length) {
    chosen = profFrames[v];
  } else {
    const fn = UNIVERSAL_FRAME_FNS[(v - profFrames.length) % UNIVERSAL_FRAME_FNS.length];
    chosen = fn(ctx);
  }
  return {
    cn: chosen.cn,
    tr: toTraditional(chosen.cn),
    py: chosen.py || synthesizePinyinFast(chosen.cn, norm),
    vi: fastPolishVi(chosen.vi, w),
    tag: chosen.tag || 'giao_tiep',
  };
}

function buildDomainContextSentence(norm, profile, domain, prng) {
  const w = norm.w;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const s1 = SUBJECT_SLOTS[randInt(prng, SUBJECT_SLOTS.length)];
  const mw = getFirstMeasureWord(norm);
  const mwW = mw ? mw.w : (POS_PROFILE_META[profile]?.default_mw || '个');
  const mwPy = mw ? (mw.py || getSingleCharPinyin(mw.w) || 'gè') : (getSingleCharPinyin(mwW) || 'gè');

  let bodyCn;
  let bodyPy;
  let bodyVi;
  if (profile === POS_PROFILES.VERB_ACTION) {
    bodyCn = `${s1.cn}经常会认真${w}。`;
    bodyPy = `${s1.py} jīngcháng huì rènzhēn ${py}.`;
    bodyVi = `${s1.vi} thường xuyên nghiêm túc ${shortVi}.`;
  } else if (profile === POS_PROFILES.ADJ_STATE) {
    bodyCn = `${s1.cn}觉得整体安排非常${w}。`;
    bodyPy = `${s1.py} juéde zhěngtǐ ānpái fēicháng ${py}.`;
    bodyVi = `${s1.vi} thấy cách sắp xếp chung rất ${shortVi}.`;
  } else if (profile === POS_PROFILES.MEASURE_WORD) {
    bodyCn = `${s1.cn}顺手准备了两${w}常用物品。`;
    bodyPy = `${s1.py} shùnshǒu zhǔnbèi le liǎng ${py} chángyòng wùpǐn.`;
    bodyVi = `${s1.vi} tiện tay chuẩn bị hai ${shortVi} vật dụng quen thuộc.`;
  } else if (profile === POS_PROFILES.PROPER_SURNAME) {
    bodyCn = `${s1.cn}经常和那位${w}老师交流意见。`;
    bodyPy = `${s1.py} jīngcháng hé nà wèi ${py} lǎoshī jiāoliú yìjiàn.`;
    bodyVi = `${s1.vi} hay trao đổi ý kiến với thầy giáo họ ${w}.`;
  } else if (profile === POS_PROFILES.NOUN_CONCRETE) {
    const sub = classifyConcreteSubtype(norm);
    if (sub === 'person_role') {
      bodyCn = `${s1.cn}遇到了一位热情的${w}。`;
      bodyPy = `${s1.py} yùdào le yí wèi rèqíng de ${py}.`;
      bodyVi = `${s1.vi} gặp một ${shortVi} rất nhiệt tình.`;
    } else if (sub === 'place_org') {
      bodyCn = `${s1.cn}顺路去了附近那个${w}。`;
      bodyPy = `${s1.py} shùnlù qù le fùjìn nàge ${py}.`;
      bodyVi = `${s1.vi} tiện đường ghé qua ${shortVi} gần đó.`;
    } else if (sub === 'goods_object') {
      bodyCn = `${s1.cn}仔细核对了一${mwW}${w}。`;
      bodyPy = `${s1.py} zǐxì héduì le yī ${mwPy} ${py}.`;
      bodyVi = `${s1.vi} kiểm tra kỹ một ${shortVi}.`;
    } else {
      bodyCn = `${s1.cn}主动聊起了“${w}”。`;
      bodyPy = `${s1.py} zhǔdòng liáoqǐ le "${py}".`;
      bodyVi = `${s1.vi} chủ động nhắc đến ${shortVi}.`;
    }
  } else if (profile === POS_PROFILES.NOUN_ABSTRACT) {
    bodyCn = `${s1.cn}特别重视${w}带来的变化。`;
    bodyPy = `${s1.py} tèbié zhòngshì ${py} dàilái de biànhuà.`;
    bodyVi = `${s1.vi} đặc biệt coi trọng thay đổi từ ${shortVi}.`;
  } else {
    bodyCn = `${s1.cn}经常会用到“${w}”这个表达。`;
    bodyPy = `${s1.py} jīngcháng huì yòngdào "${py}" zhège biǎodá.`;
    bodyVi = `${s1.vi} rất hay dùng cách diễn đạt “${shortVi}”.`;
  }

  const cn = `${domain.cnLead}${bodyCn}`;
  return {
    cn,
    tr: toTraditional(cn),
    py: `${domain.pyLead}${bodyPy}`,
    vi: fastPolishVi(`${domain.viLead}${bodyVi}`, w),
  };
}

function buildTrack0Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const py = norm.py;
  const cleanVi = norm.vi || shortGlossV3(norm.raw_vi);
  const shortVi = norm.short_vi || shortGlossV3(cleanVi);
  const mAns = redactTargetInHint(shortVi, w, norm.tr) || shortVi;
  const targetTokens = tokenizeViForJaccard(shortVi);
  const domain = T0_PRAGMATIC_DOMAINS[variant];
  const ex = buildDomainContextSentence(norm, profile, domain, prng);

  const dists = samplePoolWhere(
    pool,
    6,
    prng,
    (c) =>
      c.w !== w &&
      c.isCleanVi &&
      c.viLower !== shortVi.toLowerCase() &&
      c.viLower !== cleanVi.toLowerCase() &&
      jaccardSimilarity(targetTokens, c.tokenSet) < 0.35,
    36,
  ).map((h) => h.shortVi);

  const qText = domain.qFmt
    .replace('{w}', w)
    .replace('{py}', wrapPy(py, true));

  return {
    id: `${idBase}_t0_${variant}`,
    kind: 'mc',
    type: 'meaning',
    subtype: `domain_${domain.id}`,
    domain_vi: domain.label,
    target_hanzi: w,
    question_vi: qText,
    sentence_cn: ex.cn,
    sentence_tr: ex.tr,
    options: ensureFourUniqueOptions(
      mAns,
      dists,
      ['kế hoạch du lịch', 'thủ tục hải quan', 'kinh nghiệm sống', 'phương tiện công cộng'],
      prng,
    ),
    answer: mAns,
    explanation_vi: fastPolishVi(
      `[${domain.label}] “${w}” ${wrapPy(py, true)} có nghĩa là “${cleanVi}”. Ví dụ: ${ex.cn} — ${ex.vi}`,
    ),
    no_hide_vi: true,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };
}

function buildTrack1Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const hv = norm.hv;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const safeShortVi = redactTargetInHint(shortVi, w, tr);
  const toneDists = generateToneDistractors(py);
  const syllables = extractPinyinSyllables(py);
  const tones = syllables.map(detectSyllableTone);
  const firstTone = tones[0] || 1;
  const baseMeta = {
    id: `${idBase}_t1_${variant}`,
    kind: 'mc',
    type: 'pinyin_tone',
    target_hanzi: w,
    no_hide_vi: false,
    no_hide_pinyin: true,
    pinyinRequired: true,
  };

  if (variant === 0) {
    return {
      ...baseMeta,
      subtype: 'tone_swap',
      question_vi: `Chọn phiên âm Pinyin và dấu thanh chuẩn của từ “${w}”:`,
      sentence_cn: `${w}${hv ? ` · ${hv}` : ''}`,
      sentence_tr: `${tr}${hv ? ` · ${hv}` : ''}`,
      options: ensureFourUniqueOptions(py, toneDists, ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'], prng),
      answer: py,
      explanation_vi: fastPolishVi(`Phiên âm chuẩn của “${w}” là ${wrapPy(py)}.`),
    };
  }

  if (variant === 1) {
    const initDists = buildInitialContrastDistractors(py);
    return {
      ...baseMeta,
      subtype: 'initial_contrast',
      question_vi: `Phân biệt âm đầu (zh/z, ch/c, sh/s, n/l...): chọn cách đọc đúng của “${w}”:`,
      sentence_cn: `${w} · Phân biệt phụ âm đầu`,
      sentence_tr: `${tr} · Phân biệt phụ âm đầu`,
      options: ensureFourUniqueOptions(py, initDists, toneDists, prng),
      answer: py,
      explanation_vi: fastPolishVi(`Âm đầu chuẩn của “${w}” đọc là ${wrapPy(py)}, tránh nhầm giữa âm uốn lưỡi và âm đầu lưỡi.`),
    };
  }

  if (variant === 2) {
    const finalDists = buildFinalContrastDistractors(py);
    return {
      ...baseMeta,
      subtype: 'final_contrast',
      question_vi: `Phân biệt vận mẫu (in/ing, en/eng, an/ang...): chọn phiên âm chuẩn cho “${w}”:`,
      sentence_cn: `${w} · Phân biệt vần mũi & nguyên âm`,
      sentence_tr: `${tr} · Phân biệt vần mũi & nguyên âm`,
      options: ensureFourUniqueOptions(py, finalDists, toneDists, prng),
      answer: py,
      explanation_vi: fastPolishVi(`Vận mẫu chuẩn của “${w}” ghi là ${wrapPy(py)}.`),
    };
  }

  if (variant === 3) {
    // Biến điệu 一 / 不 / Thanh 3
    let phraseCn;
    let ansSandhi;
    let distSandhi;
    let ruleVi;
    if (firstTone === 4) {
      phraseCn = `不${w}`;
      ansSandhi = `bú ${py}`;
      distSandhi = [`bù ${py}`, `bǔ ${py}`, `bū ${py}`];
      ruleVi = `Chữ 不 (bù) đứng trước âm tiết Thanh 4 (${py}) biến điệu thành Thanh 2: bú ${py}.`;
    } else if (firstTone === 3) {
      phraseCn = `很${w}`;
      ansSandhi = `hén ${py}`;
      distSandhi = [`hěn ${py}`, `hèn ${py}`, `hēn ${py}`];
      ruleVi = `Hai âm tiết Thanh 3 đi liền nhau (很 + ${w}): âm tiết đầu biến sang Thanh 2 thành hén ${py}.`;
    } else {
      phraseCn = `一${w}`;
      ansSandhi = `yì ${py}`;
      distSandhi = [`yī ${py}`, `yí ${py}`, `yǐ ${py}`];
      ruleVi = `Chữ 一 (yī) đứng trước âm tiết Thanh ${firstTone} (${py}) đọc biến điệu thành Thanh 4: yì ${py}.`;
    }
    return {
      ...baseMeta,
      subtype: 'tone_sandhi',
      question_vi: `Áp dụng quy tắc biến điệu (一 / 不 / Thanh 3), cụm “${phraseCn}” đọc thực tế như thế nào?`,
      sentence_cn: phraseCn,
      sentence_tr: toTraditional(phraseCn),
      options: ensureFourUniqueOptions(ansSandhi, distSandhi, [`yì ${py}`, `bú ${py}`, `hén ${py}`], prng),
      answer: ansSandhi,
      explanation_vi: fastPolishVi(ruleVi),
    };
  }

  if (variant === 4) {
    // Reverse syllable -> Hanzi (prompt does NOT reveal w)
    const wLen = Array.from(w).length;
    const hDists = samplePoolWhere(pool, 6, prng, (c) => c.w !== w && c.tr !== tr && c.len === wLen, 24)
      .concat(samplePoolWhere(pool, 4, prng, (c) => c.w !== w && c.tr !== tr, 24))
      .map((c) => c.w);
    return {
      ...baseMeta,
      subtype: 'reverse_py_to_hanzi',
      question_vi: `Ngược âm tiết → chữ Hán: phiên âm “${py}” (nghĩa: ${safeShortVi}) tương ứng với chữ Hán nào?`,
      sentence_cn: `${py} → ?`,
      sentence_tr: `${py} → ?`,
      options: ensureFourUniqueOptions(w, hDists, ['学习', '朋友', '时间', '文化'], prng),
      answer: w,
      explanation_vi: fastPolishVi(`Phiên âm ${wrapPy(py)} ứng với chữ Hán “${w}” (${safeShortVi}).`),
    };
  }

  if (variant === 5) {
    // Tone-pattern match
    const patternStr = tones.map((t) => (t === 5 ? 'Nhẹ' : `T${t}`)).join(' + ');
    const fakePatterns = [];
    const seenPat = new Set([patternStr]);
    const poolTones = [1, 2, 3, 4];
    for (let k = 0; k < 12 && fakePatterns.length < 3; k += 1) {
      const alt = tones.map((t, idx) => {
        const shifted = poolTones[(t + k + idx) % 4];
        return `T${shifted}`;
      }).join(' + ');
      if (!seenPat.has(alt)) {
        seenPat.add(alt);
        fakePatterns.push(alt);
      }
    }
    return {
      ...baseMeta,
      subtype: 'tone_pattern',
      question_vi: `Xác định tổ hợp thanh điệu chuẩn của từ “${w}” (${syllables.length} âm tiết):`,
      sentence_cn: `${w} · Mẫu thanh điệu`,
      sentence_tr: `${tr} · Mẫu thanh điệu`,
      options: ensureFourUniqueOptions(patternStr, fakePatterns, ['T1 + T4', 'T2 + T3', 'T4 + T1', 'T3 + T2'], prng),
      answer: patternStr,
      explanation_vi: fastPolishVi(`“${w}” đọc là ${wrapPy(py)}, có tổ hợp thanh điệu ${patternStr}.`),
    };
  }

  if (variant === 6) {
    // First-syllable tone identification
    const ansToneLabel = TONE_LABELS_VI[firstTone] || TONE_LABELS_VI[1];
    const otherLabels = [1, 2, 3, 4].filter((t) => t !== firstTone).map((t) => TONE_LABELS_VI[t]);
    return {
      ...baseMeta,
      subtype: 'first_syllable_tone',
      question_vi: `Âm tiết đầu tiên của từ “${w}” mang thanh điệu nào trong tiếng Phổ thông?`,
      sentence_cn: `${Array.from(w)[0] || w} (trong ${w})`,
      sentence_tr: `${Array.from(tr)[0] || tr} (trong ${tr})`,
      options: ensureFourUniqueOptions(ansToneLabel, otherLabels, Object.values(TONE_LABELS_VI), prng),
      answer: ansToneLabel,
      explanation_vi: fastPolishVi(`Âm tiết đầu “${syllables[0] || py}” của “${w}” mang ${ansToneLabel}.`),
    };
  }

  if (variant === 7) {
    // Hanzi + Pinyin exact pair (all 4 options contain w -> 0 exclusive leak)
    const ansPair = `${w} — ${py}`;
    const distPairs = toneDists.map((d) => `${w} — ${d}`);
    return {
      ...baseMeta,
      subtype: 'hanzi_pinyin_pair',
      question_vi: `Chọn cặp “Chữ Hán — Pinyin” khớp chuẩn xác nhất cho từ “${w}”:`,
      sentence_cn: `${w} · Đối chiếu âm đọc`,
      sentence_tr: `${tr} · Đối chiếu âm đọc`,
      options: ensureFourUniqueOptions(ansPair, distPairs, [`${w} — shēngcí`, `${w} — cíhuì`, `${w} — yǔfǎ`], prng),
      answer: ansPair,
      explanation_vi: fastPolishVi(`Cặp chuẩn là ${w} — ${py}.`),
    };
  }

  if (variant === 8) {
    // Final/last syllable tone or full phrase pronunciation
    const lastTone = tones[tones.length - 1] || firstTone;
    const targetPhrase = `${w}的`;
    const ansPhrasePy = `${py} de`;
    const distPhrasePy = toneDists.map((d) => `${d} de`);
    return {
      ...baseMeta,
      subtype: 'neutral_particle_combo',
      question_vi: `Khi ghép cùng trợ từ thanh nhẹ “的 (de)”, cụm “${targetPhrase}” đọc chuẩn Pinyin là phương án nào?`,
      sentence_cn: targetPhrase,
      sentence_tr: toTraditional(targetPhrase),
      options: ensureFourUniqueOptions(ansPhrasePy, distPhrasePy, [`${py} dè`, `${py} dé`, `${py} dē`], prng),
      answer: ansPhrasePy,
      explanation_vi: fastPolishVi(`Trợ từ “的” đọc thanh nhẹ (de), kết hợp cùng âm tiết cuối Thanh ${lastTone === 5 ? 'nhẹ' : lastTone} của “${w}” thành ${ansPhrasePy}.`),
    };
  }

  // variant === 9: Contextual sentence reading check
  const ex = buildSingleSlotSentence(norm, profile, 9, prng);
  const combinedDists = [...buildInitialContrastDistractors(py).slice(0, 1), ...buildFinalContrastDistractors(py).slice(0, 1), ...toneDists];
  return {
    ...baseMeta,
    subtype: 'context_pinyin_read',
    question_vi: `Đọc câu sau và chọn phiên âm chuẩn của từ khóa “${w}” xuất hiện trong câu:`,
    sentence_cn: ex.cn,
    sentence_tr: ex.tr,
    options: ensureFourUniqueOptions(py, combinedDists, ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'], prng),
    answer: py,
    explanation_vi: fastPolishVi(`Trong câu “${ex.cn}”, từ “${w}” đọc chuẩn là ${wrapPy(py)}.`),
  };
}

function buildTrack2Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const wLen = Array.from(w).length;
  const ex = buildSingleSlotSentence(norm, profile, variant, prng);
  const blankCn = ex.cn.includes(w) ? ex.cn.split(w).join('______') : `在这个句子里，我们用到了______。`;
  const blankTr = ex.tr.includes(tr) ? ex.tr.split(tr).join('______') : toTraditional(blankCn);
  const hintVi = redactTargetInHint(ex.vi, w, tr);

  const lenBucket = pool._byLen ? pool._byLen.get(wLen) : null;
  const sameLen = samplePoolWhere(lenBucket || pool, 3, prng, (c) => c.w !== w && c.tr !== tr && c.len === wLen, 24);
  const seen = new Set([w, ...sameLen.map((x) => x.w)]);
  const more = sameLen.length < 3
    ? samplePoolWhere(pool, 3 - sameLen.length, prng, (c) => !seen.has(c.w) && c.tr !== tr, 24)
    : [];
  const dists = [...sameLen, ...more].map((x) => x.w);

  const clozeHeaders = [
    'Điền từ vào chỗ trống (Ngữ cảnh 1 — Hội thoại hằng ngày)',
    'Chọn từ khóa khuyết thiếu (Ngữ cảnh 2 — Thực tế giao tiếp)',
    'Hoàn thiện câu nghi vấn sau (Ngữ cảnh 3 — Đặt câu hỏi)',
    'Chọn từ thích hợp cho câu phủ định (Ngữ cảnh 4 — Phủ định)',
    'Điền từ hoàn chỉnh câu so sánh (Ngữ cảnh 5 — Đối chiếu)',
    'Hoàn thành câu điều kiện sau (Ngữ cảnh 6 — Giả định)',
    'Chọn từ khớp mạch quá khứ (Ngữ cảnh 7 — Sự việc đã qua)',
    'Hoàn thiện kế hoạch tương lai (Ngữ cảnh 8 — Dự định)',
    'Điền từ chuẩn trong đối thoại A/B (Ngữ cảnh 9 — Phản xạ)',
    'Chọn từ đúng sắc thái học thuật (Ngữ cảnh 10 — Tổng hợp)',
  ];

  return {
    id: `${idBase}_t2_${variant}`,
    kind: 'mc',
    type: 'fill_blank',
    subtype: `cloze_${variant}`,
    target_hanzi: w,
    question_vi: `${clozeHeaders[variant]} — nghĩa câu: “${hintVi}”:`,
    sentence_cn: blankCn,
    sentence_tr: blankTr,
    options: ensureFourUniqueOptions(w, dists, ['学习', '工作', '朋友', '时间'], prng),
    answer: w,
    explanation_vi: fastPolishVi(`Điền “${w}” ${wrapPy(py, true)} để câu hoàn chỉnh: ${ex.cn}`),
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };
}

function buildTrack3Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const hv = norm.hv;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const shortViLow = shortVi.toLowerCase();
  const base = {
    id: `${idBase}_t3_${variant}`,
    kind: 'mc',
    type: 'measure_or_hv',
    target_hanzi: w,
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  if (variant === 0) {
    // Measure word
    const firstMw = getFirstMeasureWord(norm);
    const mwW = firstMw && firstMw.w !== w ? firstMw.w : (POS_PROFILE_META[profile]?.default_mw || '个');
    const mwPy = firstMw ? (firstMw.py || getSingleCharPinyin(mwW) || 'gè') : (getSingleCharPinyin(mwW) || 'gè');
    const ans = `${mwW} ${wrapPy(mwPy, true)}`;
    const dists = shuffleWithPrng(
      COMMON_MEASURE_WORDS.filter((m) => m.w !== mwW && m.w !== w),
      prng,
    ).slice(0, 3).map((m) => `${m.w} ${wrapPy(m.py, true)}`);
    return {
      ...base,
      subtype: 'measure_word',
      question_vi: `Chọn lượng từ chuẩn nhất đi kèm trong cụm “一___${w}”:`,
      sentence_cn: `一___${w}`,
      sentence_tr: `一___${tr}`,
      options: ensureFourUniqueOptions(ans, dists, ['个 {{py:(gè)}}', '条 {{py:(tiáo)}}', '件 {{py:(jiàn)}}', '种 {{py:(zhǒng)}}'], prng),
      answer: ans,
      explanation_vi: fastPolishVi(`Lượng từ chuẩn ghép với “${w}” là “${mwW}” ${wrapPy(mwPy, true)} → 一${mwW}${w}.`),
    };
  }

  if (variant === 1) {
    // Hán Việt
    if (hv) {
      const hvCnt = hv.split(/\s+/).filter(Boolean).length;
      const hvHits = samplePoolWhere(pool, 4, prng, (c) => c.hv && c.hv !== hv && c.hv.split(/\s+/).filter(Boolean).length === hvCnt, 32);
      const hvMore = hvHits.length < 3 ? samplePoolWhere(pool, 3 - hvHits.length, prng, (c) => c.hv && c.hv !== hv, 32) : [];
      return {
        ...base,
        subtype: 'han_viet',
        no_hide_vi: true,
        question_vi: `Âm Hán Việt chuẩn của từ “${w}” ${wrapPy(py, true)} là phương án nào?`,
        sentence_cn: `${w} ${wrapPy(py, true)}`,
        sentence_tr: `${tr} ${wrapPy(py, true)}`,
        options: ensureFourUniqueOptions(hv, [...hvHits, ...hvMore].map((c) => c.hv), ['HỌC TẬP', 'VĂN HÓA', 'THỜI GIAN', 'PHƯƠNG TIỆN'], prng),
        answer: hv,
        explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)} đọc âm Hán Việt là ${hv}.`),
      };
    }
    const posLabel = POS_PROFILE_META[profile]?.label_vi || 'Từ vựng thông dụng';
    const others = Object.values(POS_PROFILE_META).map((m) => m.label_vi).filter((l) => l !== posLabel);
    return {
      ...base,
      subtype: 'pos_category',
      no_hide_vi: true,
      question_vi: `Từ “${w}” ${wrapPy(py, true)} được xếp vào nhóm từ loại chuẩn nào?`,
      sentence_cn: `${w} ${wrapPy(py, true)}`,
      sentence_tr: `${tr} ${wrapPy(py, true)}`,
      options: ensureFourUniqueOptions(posLabel, shuffleWithPrng(others, prng), ['Danh từ cụ thể', 'Động từ hành động', 'Tính từ / Trạng thái', 'Lượng từ'], prng),
      answer: posLabel,
      explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)} thuộc nhóm ${posLabel}.`),
    };
  }

  if (variant === 2) {
    // Kangxi radical meaning
    const semanticRad = resolveSemanticRadical(norm);
    const radGroupVi = semanticRad ? KANGXI_RADICAL_SEMANTICS[semanticRad] : '';
    const focusChar = Array.from(w)[0] || w;
    if (semanticRad && radGroupVi && semanticRad !== w && !semanticRad.includes(w)) {
      const ansRad = `Bộ ${semanticRad} — ${radGroupVi}`;
      const distRads = shuffleWithPrng(
        KANGXI_RADICAL_KEYS.filter((r) => r !== semanticRad && r !== w && !r.includes(w)),
        prng,
      ).slice(0, 3).map((r) => `Bộ ${r} — ${KANGXI_RADICAL_SEMANTICS[r]}`);
      return {
        ...base,
        subtype: 'kangxi_radical',
        no_hide_vi: true,
        question_vi: `Chữ “${focusChar}” trong từ “${w}” ${wrapPy(py, true)} mang bộ thủ Khang Hy nào?`,
        sentence_cn: `${focusChar} · Bộ thủ Khang Hy`,
        sentence_tr: `${toTraditional(focusChar)} · Bộ thủ Khang Hy`,
        options: ensureFourUniqueOptions(ansRad, distRads, ['Bộ 木 — cây cối, vật liệu gỗ', 'Bộ 水 — nước, sông hồ, chất lỏng', 'Bộ 火 — lửa, nhiệt độ, đun nấu'], prng),
        answer: ansRad,
        explanation_vi: fastPolishVi(`Chữ “${focusChar}” thuộc bộ ${semanticRad} (${radGroupVi}).`),
      };
    }
    const charCnt = Array.from(w).length;
    const structAns = charCnt === 1 ? 'Chữ đơn 1 âm tiết độc lập' : charCnt === 2 ? 'Từ ghép 2 chữ phổ biến trong tiếng Trung hiện đại' : charCnt === 4 ? 'Cụm 4 chữ / Thành ngữ cố định' : `Cụm danh/động từ ${charCnt} chữ`;
    return {
      ...base,
      subtype: 'word_structure',
      no_hide_vi: true,
      question_vi: `Về cấu tạo hình thái, mục từ “${w}” ${wrapPy(py, true)} thuộc loại cấu trúc nào?`,
      sentence_cn: `${w} · Phân tích cấu tạo`,
      sentence_tr: `${tr} · Phân tích cấu tạo`,
      options: ensureFourUniqueOptions(
        structAns,
        ['Chữ đơn 1 âm tiết độc lập', 'Từ ghép 2 chữ phổ biến trong tiếng Trung hiện đại', 'Cụm 4 chữ / Thành ngữ cố định', 'Cụm danh/động từ 3 chữ'].filter((x) => x !== structAns),
        ['Trợ từ ngữ khí cuối câu', 'Từ tượng thanh mô phỏng âm thanh'],
        prng,
      ),
      answer: structAns,
      explanation_vi: fastPolishVi(`“${w}” gồm ${charCnt} chữ Hán → ${structAns}.`),
    };
  }

  if (variant === 3) {
    // Syntactic POS role
    const ansRole = POS_CONTEXT_ROLE_DESCRIPTIONS[profile] || POS_CONTEXT_ROLE_DESCRIPTIONS[POS_PROFILES.NOUN_ABSTRACT];
    const otherRoles = shuffleWithPrng(
      Object.values(POS_CONTEXT_ROLE_DESCRIPTIONS).filter((d) => d !== ansRole && !(shortViLow.length >= 2 && d.toLowerCase().includes(shortViLow))),
      prng,
    ).slice(0, 3);
    return {
      ...base,
      subtype: 'syntactic_pos_role',
      no_hide_vi: true,
      question_vi: `Trong câu tiếng Trung chuẩn, từ “${w}” ${wrapPy(py, true)} đảm nhiệm chức năng ngữ pháp nào?`,
      sentence_cn: `${w} · Chức năng cú pháp`,
      sentence_tr: `${tr} · Chức năng cú pháp`,
      options: ensureFourUniqueOptions(ansRole, otherRoles, Object.values(POS_CONTEXT_ROLE_DESCRIPTIONS), prng),
      answer: ansRole,
      explanation_vi: fastPolishVi(`“${w}” thuộc nhóm ${POS_PROFILE_META[profile]?.label_vi || 'từ vựng'}: ${ansRole}.`),
    };
  }

  if (variant === 4) {
    // Negation 不 vs 没 (all 4 options contain w)
    const correctNeg = profile === POS_PROFILES.VERB_ACTION
      ? `昨天我没来得及${w}，今天再补上。`
      : profile === POS_PROFILES.ADJ_STATE
        ? `目前的方案还不够${w}，需要微调。`
        : `昨天他没在会议上提到“${w}”。`;
    const wrongNegs = profile === POS_PROFILES.VERB_ACTION
      ? [`昨天我不${w}这件事了。`, `他已经不${w}完了。`, `我昨天没不${w}。`]
      : profile === POS_PROFILES.ADJ_STATE
        ? [`昨天这里没很${w}了。`, `这个办法不很${w}得多。`, `方案没不够${w}了。`]
        : [`昨天他不在会议上提到“${w}”了。`, `大家已经不了解“${w}”了昨天。`, `刚才我不看见“${w}”了。`];
    return {
      ...base,
      type: 'usage_collocation',
      subtype: 'negation_bu_mei',
      question_vi: `Phân biệt phủ định 不 và 没: câu nào dùng đúng ngữ pháp với “${w}” ${wrapPy(py, true)}?`,
      sentence_cn: `不 / 没 + ${w}`,
      sentence_tr: `不 / 没 + ${tr}`,
      options: ensureFourUniqueOptions(correctNeg, wrongNegs, wrongNegs, prng),
      answer: correctNeg,
      explanation_vi: fastPolishVi(`Phủ định sự việc trong quá khứ dùng 没 (không kèm 了 cuối câu); phủ định tính chất hiện tại dùng 不. Câu đúng: ${correctNeg}`),
    };
  }

  if (variant === 5) {
    // Aspect 了 / 着 / 过 (all 4 options contain w)
    const correctAsp = profile === POS_PROFILES.VERB_ACTION
      ? `他以前${w}过，所以这次很熟练。`
      : `大家以前都听说过关于“${w}”的例子。`;
    const wrongAsps = profile === POS_PROFILES.VERB_ACTION
      ? [`他明天${w}过了两次。`, `我们正在${w}了这件事。`, `他昨天没${w}着完了。`]
      : [`大家明天听说过了“${w}”。`, `我们正在听说着了“${w}”。`, `昨天他没看过了“${w}”。`];
    return {
      ...base,
      type: 'usage_collocation',
      subtype: 'aspect_le_zhe_guo',
      question_vi: `Chọn câu dùng chuẩn trợ từ động thái 了 / 着 / 过 với từ “${w}” ${wrapPy(py, true)}:`,
      sentence_cn: `了 / 着 / 过 · ${w}`,
      sentence_tr: `了 / 着 / 过 · ${tr}`,
      options: ensureFourUniqueOptions(correctAsp, wrongAsps, wrongAsps, prng),
      answer: correctAsp,
      explanation_vi: fastPolishVi(`Trợ từ 过 diễn tả trải nghiệm đã từng qua, không đi cùng trạng ngữ tương lai 明天 hoặc xung đột với 正在.`),
    };
  }

  if (variant === 6) {
    // Degree adverb 很 / 非常 / 更 (all 4 options contain w)
    const correctDeg = profile === POS_PROFILES.ADJ_STATE
      ? `改进以后，整体效果比之前更${w}了。`
      : `大家对“${w}”的细节一直非常重视。`;
    const wrongDegs = profile === POS_PROFILES.ADJ_STATE
      ? [`改进以后，效果比之前很${w}得多。`, `这个安排太非常${w}了。`, `方案很不够太${w}。`]
      : [`大家很“${w}”了这件事。`, `他非常很“${w}”在昨天。`, `我们对“${w}”比以前很重视得多。`];
    return {
      ...base,
      type: 'usage_collocation',
      subtype: 'degree_adverb',
      question_vi: `Chọn câu kết hợp phó từ mức độ (很 / 非常 / 更) chuẩn ngữ pháp cùng “${w}” ${wrapPy(py, true)}:`,
      sentence_cn: `很 / 非常 / 更 · ${w}`,
      sentence_tr: `很 / 非常 / 更 · ${tr}`,
      options: ensureFourUniqueOptions(correctDeg, wrongDegs, wrongDegs, prng),
      answer: correctDeg,
      explanation_vi: fastPolishVi(`Trong câu so sánh 比 không ghép 很 trước vị ngữ, và tránh chồng chéo hai phó từ mức độ cùng lúc.`),
    };
  }

  if (variant === 7) {
    // 把 / 比 structure (all 4 options contain w)
    const correctBaBi = profile === POS_PROFILES.ADJ_STATE
      ? `这次的新版本比原来的${w}多了。`
      : `我已经把关于“${w}”的重点整理好了。`;
    const wrongBaBis = profile === POS_PROFILES.ADJ_STATE
      ? [`这次的新版本比原来的很${w}。`, `新版本把旧版本很${w}了。`, `旧版本比新版本非常${w}得多。`]
      : [`我已经把关于“${w}”的重点不整理就走了。`, `我把“${w}”看在昨天了。`, `关于“${w}”把我已经整理。`];
    return {
      ...base,
      type: 'usage_collocation',
      subtype: 'ba_bi_structure',
      question_vi: `Kiểm tra cấu trúc câu chữ 把 / 比: phương án nào diễn đạt chuẩn với “${w}” ${wrapPy(py, true)}?`,
      sentence_cn: `把 / 比 · ${w}`,
      sentence_tr: `把 / 比 · ${tr}`,
      options: ensureFourUniqueOptions(correctBaBi, wrongBaBis, wrongBaBis, prng),
      answer: correctBaBi,
      explanation_vi: fastPolishVi(`Câu chữ 把 đặt phủ định 没/不 trước 把 và luôn có thành phần kết quả sau động từ; câu 比 không đi với 很.`),
    };
  }

  if (variant === 8) {
    // 两 vs 二 (all 4 options contain w)
    const firstMw = getFirstMeasureWord(norm);
    const mwW = firstMw && firstMw.w !== w ? firstMw.w : (POS_PROFILE_META[profile]?.default_mw || '个');
    const correctLiang = profile === POS_PROFILES.MEASURE_WORD
      ? `我们刚才一共准备了两${w}备用材料。`
      : `我们在笔记里整理了两个关于“${w}”的实用例句。`;
    const wrongLiangs = profile === POS_PROFILES.MEASURE_WORD
      ? [`我们刚才一共准备了二${w}备用材料。`, `请给我${w}两份新资料。`, `他买了两二${w}。`]
      : [`我们在笔记里整理了二个关于“${w}”的实用例句。`, `这里有二${mwW}关于“${w}”的卡片。`, `他写了关于“${w}”的二个例句在昨天。`];
    return {
      ...base,
      type: 'usage_collocation',
      subtype: 'liang_vs_er',
      question_vi: `Phân biệt số lượng 两 và 二: câu nào dùng đúng chuẩn tiếng Trung với “${w}” ${wrapPy(py, true)}?`,
      sentence_cn: `两 vs 二 · ${w}`,
      sentence_tr: `兩 vs 二 · ${tr}`,
      options: ensureFourUniqueOptions(correctLiang, wrongLiangs, wrongLiangs, prng),
      answer: correctLiang,
      explanation_vi: fastPolishVi(`Khi đếm số lượng 2 đứng trực tiếp trước lượng từ, tiếng Trung bắt buộc dùng 两 ${wrapPy('liǎng', true)}, không dùng 二 ${wrapPy('èr', true)}.`),
    };
  }

  // variant === 9: L1-Vietnamese word-order transfer trap (all 4 options contain w)
  const correctL1 = `我们今天上午在办公室认真复习了“${w}”。`;
  const wrongL1s = [
    `我们复习了“${w}”在办公室今天上午。`,
    `今天上午复习了我们“${w}”在办公室。`,
    `我们认真了“${w}”在办公室昨天不。`,
  ];
  return {
    ...base,
    type: 'usage_collocation',
    subtype: 'l1_vietnamese_trap',
    question_vi: `Tránh bẫy dịch ngược trật tự tiếng Việt: câu nào sắp xếp trạng ngữ thời gian & nơi chốn đúng chuẩn với “${w}” ${wrapPy(py, true)}?`,
    sentence_cn: `Trật tự chuẩn · ${w}`,
    sentence_tr: `Trật tự chuẩn · ${tr}`,
    options: ensureFourUniqueOptions(correctL1, wrongL1s, wrongL1s, prng),
    answer: correctL1,
    explanation_vi: fastPolishVi(`Khác với tiếng Việt, tiếng Trung đặt Thời gian → Nơi chốn (在...) TRƯỚC động từ chính: ${correctL1}`),
  };
}

function buildTrack4Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const safeShortVi = redactTargetInHint(shortVi, w, tr);
  const wChars = Array.from(w);
  const wLen = wChars.length;
  const hasDistinctTrad = Boolean(tr && tr !== w && !tr.includes(w) && !w.includes(tr));

  const lenBucket = pool._byLen ? pool._byLen.get(wLen) : null;
  const distEntries = samplePoolWhere(lenBucket || pool, 5, prng, (c) => c.w !== w && c.tr !== tr && c.len === wLen, 24)
    .concat(samplePoolWhere(pool, 4, prng, (c) => c.w !== w && c.tr !== tr, 24));
  const base = {
    id: `${idBase}_t4_${variant}`,
    kind: 'mc',
    type: 'script_trad_simp',
    target_hanzi: w,
    no_hide_vi: false,
    no_hide_pinyin: false,
    pinyinRequired: false,
  };

  if (variant === 0) {
    // Simp -> Trad
    if (hasDistinctTrad) {
      return {
        ...base,
        subtype: 'simp_to_trad',
        question_vi: `Chuyển từ Giản thể “${w}” ${wrapPy(py, true)} sang dạng Phồn thể chuẩn:`,
        sentence_cn: `${w} → ?`,
        sentence_tr: `${w} → ?`,
        options: ensureFourUniqueOptions(tr, distEntries.map((d) => d.tr || d.w).filter((x) => x !== w && x !== tr), ['學習', '採購', '報價', '供應商'], prng),
        answer: tr,
        explanation_vi: fastPolishVi(`Giản thể “${w}” chuyển sang Phồn thể là “${tr}” ${wrapPy(py, true)}.`),
      };
    }
    return {
      ...base,
      subtype: 'same_script_recognize',
      no_hide_vi: true,
      question_vi: `Từ mang nghĩa “${safeShortVi}” ${wrapPy(py, true)} viết giống nhau ở cả Giản thể và Phồn thể. Chọn đúng mặt chữ:`,
      sentence_cn: `${safeShortVi} · ${wrapPy(py)}`,
      sentence_tr: `${safeShortVi} · ${wrapPy(py)}`,
      options: ensureFourUniqueOptions(w, distEntries.map((d) => d.w), ['山', '水', '文化', '朋友'], prng),
      answer: w,
      explanation_vi: fastPolishVi(`“${w}” ${wrapPy(py, true)} giữ nguyên mặt chữ ở cả hai hệ Giản – Phồn.`),
    };
  }

  if (variant === 1) {
    // Trad -> Simp
    if (hasDistinctTrad) {
      return {
        ...base,
        subtype: 'trad_to_simp',
        question_vi: `Chuyển chữ Phồn thể “${tr}” ${wrapPy(py, true)} về dạng Giản thể hiện đại:`,
        sentence_cn: `${tr} → ?`,
        sentence_tr: `${tr} → ?`,
        options: ensureFourUniqueOptions(w, distEntries.map((d) => d.w).filter((x) => x !== w && x !== tr), ['学习', '采购', '报价', '物流'], prng),
        answer: w,
        explanation_vi: fastPolishVi(`Phồn thể “${tr}” viết sang Giản thể là “${w}” ${wrapPy(py, true)}.`),
      };
    }
    const ansEq = 'Giản thể và Phồn thể hoàn toàn giống nhau';
    return {
      ...base,
      subtype: 'script_invariance_check',
      no_hide_vi: true,
      question_vi: `Nhận xét nào đúng về đối chiếu Giản thể – Phồn thể của từ “${w}” ${wrapPy(py, true)}?`,
      sentence_cn: `${w} ⇄ ${tr}`,
      sentence_tr: `${w} ⇄ ${tr}`,
      options: ensureFourUniqueOptions(
        ansEq,
        [
          'Phồn thể đổi toàn bộ bộ thủ sang nét phồn phức',
          'Chỉ tồn tại trong văn bản cổ, không dùng ở Giản thể',
          'Bắt buộc thêm ký tự phụ khi viết sang Phồn thể',
        ],
        ['Thay đổi số lượng ký tự khi chuyển hệ chữ'],
        prng,
      ),
      answer: ansEq,
      explanation_vi: fastPolishVi(`“${w}” có dạng Giản thể và Phồn thể trùng khớp hoàn toàn (${w} = ${tr}).`),
    };
  }

  if (variant === 2) {
    // Sentence swap Simp -> Trad
    const simpSent = `我们认真学习了“${w}”。`;
    const tradSent = toTraditional(simpSent);
    const fake1 = `我們認真學習了“${distEntries[0]?.tr || '時間'}”。`;
    const fake2 = `我們認真學習了“${distEntries[1]?.tr || '文化'}”。`;
    const fake3 = `我們認真學習了“${distEntries[2]?.tr || '朋友'}”。`;
    if (hasDistinctTrad) {
      return {
        ...base,
        subtype: 'sentence_simp_to_trad',
        question_vi: `Chọn bản chuyển đổi sang chữ Phồn thể chuẩn cho câu: “${simpSent}”`,
        sentence_cn: simpSent,
        sentence_tr: simpSent,
        options: ensureFourUniqueOptions(tradSent, [fake1, fake2, fake3], ['我們正在工作。', '這是常用詞。'], prng),
        answer: tradSent,
        explanation_vi: fastPolishVi(`Bản Phồn thể chuẩn là: ${tradSent}`),
      };
    }
    // When tr === w, all 4 options contain w so there is 0 exclusive leak!
    const sameFake1 = `我们认真学习了“${w}”。`;
    const sameFake2 = `們我認真學習了“${w}”。`;
    const sameFake3 = `我們認真習學了“${w}”。`;
    return {
      ...base,
      subtype: 'sentence_simp_to_trad',
      question_vi: `Chọn bản viết Phồn thể chuẩn xác cho cả câu chứa từ “${w}”:`,
      sentence_cn: simpSent,
      sentence_tr: simpSent,
      options: ensureFourUniqueOptions(tradSent, [sameFake1, sameFake2, sameFake3], [`我們認眞学了“${w}”。`], prng),
      answer: tradSent,
      explanation_vi: fastPolishVi(`Các chữ 们/认/真/学/习 chuyển thành 們/認/真/學/習, còn “${w}” giữ nguyên → ${tradSent}`),
    };
  }

  if (variant === 3) {
    // Sentence swap Trad -> Simp
    const simpSent = `大家经常讨论“${w}”。`;
    const tradSent = toTraditional(simpSent);
    if (hasDistinctTrad) {
      const f1 = `大家经常讨论“${distEntries[0]?.w || '时间'}”。`;
      const f2 = `大家经常讨论“${distEntries[1]?.w || '文化'}”。`;
      const f3 = `大家经常讨论“${distEntries[2]?.w || '环境'}”。`;
      return {
        ...base,
        subtype: 'sentence_trad_to_simp',
        question_vi: `Chuyển câu Phồn thể sau sang chữ Giản thể chuẩn: “${tradSent}”`,
        sentence_cn: tradSent,
        sentence_tr: tradSent,
        options: ensureFourUniqueOptions(simpSent, [f1, f2, f3], ['大家喜欢学习。', '我们一起工作。'], prng),
        answer: simpSent,
        explanation_vi: fastPolishVi(`Bản Giản thể chuẩn là: ${simpSent}`),
      };
    }
    const sf1 = `大家經常討論“${w}”。`;
    const sf2 = `大家常经讨論“${w}”。`;
    const sf3 = `家大经常讨论“${w}”。`;
    return {
      ...base,
      subtype: 'sentence_trad_to_simp',
      question_vi: `Chuyển câu Phồn thể sau về dạng Giản thể hoàn chỉnh (từ “${w}” giữ nguyên):`,
      sentence_cn: tradSent,
      sentence_tr: tradSent,
      options: ensureFourUniqueOptions(simpSent, [sf1, sf2, sf3], [`大家经常論讨“${w}”。`], prng),
      answer: simpSent,
      explanation_vi: fastPolishVi(`Các chữ 經/討/論 giản hóa thành 经/讨/论 → ${simpSent}`),
    };
  }

  if (variant === 4) {
    // Character count & orthographic class
    const ansLen = `${wLen} chữ Hán (${wLen === 1 ? 'đơn tự' : wLen === 2 ? 'song âm tiết' : wLen === 4 ? 'khối 4 chữ' : `đa âm tiết ${wLen} chữ`})`;
    const fakeLens = [1, 2, 3, 4].filter((n) => n !== wLen).map((n) => `${n} chữ Hán (${n === 1 ? 'đơn tự' : n === 2 ? 'song âm tiết' : n === 4 ? 'khối 4 chữ' : `đa âm tiết ${n} chữ`})`);
    return {
      ...base,
      subtype: 'orthography_length',
      no_hide_vi: true,
      question_vi: `Mục từ “${w}” ${wrapPy(py, true)} gồm bao nhiêu chữ Hán?`,
      sentence_cn: `${w} · Đếm số chữ`,
      sentence_tr: `${tr} · Đếm số chữ`,
      options: ensureFourUniqueOptions(ansLen, fakeLens, ['5 chữ Hán (cụm dài)'], prng),
      answer: ansLen,
      explanation_vi: fastPolishVi(`“${w}” gồm đúng ${wLen} chữ Hán: ${wChars.join(' + ')}.`),
    };
  }

  if (variant === 5) {
    // Radical / structure ID of head char
    const rad = resolveSemanticRadical(norm);
    const focusChar = wChars[0] || w;
    if (rad && KANGXI_RADICAL_SEMANTICS[rad] && rad !== w && !rad.includes(w)) {
      const ans = `Bộ ${rad} (${KANGXI_RADICAL_SEMANTICS[rad]})`;
      const dists = shuffleWithPrng(KANGXI_RADICAL_KEYS.filter((r) => r !== rad && r !== w && !r.includes(w)), prng)
        .slice(0, 3)
        .map((r) => `Bộ ${r} (${KANGXI_RADICAL_SEMANTICS[r]})`);
      return {
        ...base,
        subtype: 'radical_id',
        no_hide_vi: true,
        question_vi: `Nhận diện bộ thủ cấu tạo của chữ “${focusChar}” trong mục từ “${w}” ${wrapPy(py, true)}:`,
        sentence_cn: `${focusChar} ← ${w}`,
        sentence_tr: `${toTraditional(focusChar)} ← ${tr}`,
        options: ensureFourUniqueOptions(ans, dists, ['Bộ 木 (cây cối)', 'Bộ 水 (nước)', 'Bộ 火 (lửa)'], prng),
        answer: ans,
        explanation_vi: fastPolishVi(`Chữ “${focusChar}” có bộ thủ ${rad} — liên quan tới ${KANGXI_RADICAL_SEMANTICS[rad]}.`),
      };
    }
    const diffCount = wChars.filter((ch, i) => Array.from(tr)[i] !== ch).length;
    const ansDiff = diffCount === 0
      ? '0 chữ thay đổi nét khi chuyển Phồn thể'
      : `${diffCount} chữ thay đổi nét khi chuyển sang Phồn thể`;
    const fakeDiffs = [0, 1, 2, 3].filter((n) => n !== diffCount).map((n) => (n === 0 ? '0 chữ thay đổi nét khi chuyển Phồn thể' : `${n} chữ thay đổi nét khi chuyển sang Phồn thể`));
    return {
      ...base,
      subtype: 'script_diff_count',
      no_hide_vi: true,
      question_vi: `Khi chuyển “${w}” ${wrapPy(py, true)} từ Giản thể sang Phồn thể, có mấy chữ thay đổi nét viết?`,
      sentence_cn: `${w} → ?`,
      sentence_tr: `${w} → ?`,
      options: ensureFourUniqueOptions(ansDiff, fakeDiffs, ['4 chữ thay đổi nét khi chuyển sang Phồn thể'], prng),
      answer: ansDiff,
      explanation_vi: fastPolishVi(`Giản thể “${w}” → Phồn thể “${tr}” có ${diffCount} chữ khác nét.`),
    };
  }

  if (variant === 6) {
    // Compound completion via zero-spoiler Q9 logic
    const rel = getRelatedWordsForWord(norm, 6);
    const q9 = buildZeroSpoilerQ9(norm, profile, pool, rel, variant, prng, `${idBase}_t4c`);
    return {
      ...q9,
      id: `${idBase}_t4_${variant}`,
      kind: 'mc',
    };
  }

  if (variant === 7) {
    // Visual lookalike / same-length selection (prompt does NOT expose w)
    return {
      ...base,
      subtype: 'visual_distinction',
      no_hide_vi: true,
      question_vi: `Phân biệt mặt chữ cùng độ dài (${wLen} chữ): chọn chữ Hán mang nghĩa “${safeShortVi}” ${wrapPy(py, true)}:`,
      sentence_cn: `${safeShortVi} · ${wrapPy(py)}`,
      sentence_tr: `${safeShortVi} · ${wrapPy(py)}`,
      options: ensureFourUniqueOptions(w, distEntries.map((d) => d.w), ['时间', '朋友', '学习', '文化'], prng),
      answer: w,
      explanation_vi: fastPolishVi(`Chữ Hán đúng là “${w}” ${wrapPy(py, true)} (${safeShortVi}).`),
    };
  }

  if (variant === 8) {
    // Missing-character slot inside word (for multi-char) or context blank (for 1-char)
    if (wLen >= 2) {
      const missingIdx = wLen - 1;
      const missingCh = wChars[missingIdx];
      const prefixStr = wChars.slice(0, missingIdx).join('');
      const singleDists = pickCompoundSingleCharDistractors(prefixStr, missingCh, true, new Set([w]), prng);
      return {
        ...base,
        subtype: 'internal_char_complete',
        question_vi: `Hoàn thiện chữ còn thiếu của từ có nghĩa “${safeShortVi}” ${wrapPy(py, true)}: “${prefixStr}__”`,
        sentence_cn: `${prefixStr}__`,
        sentence_tr: `${toTraditional(prefixStr)}__`,
        options: ensureFourUniqueOptions(missingCh, singleDists, ['山', '水', '火', '石'], prng),
        answer: missingCh,
        explanation_vi: fastPolishVi(`Điền “${missingCh}” tạo thành từ hoàn chỉnh “${w}” ${wrapPy(py, true)}.`),
      };
    }
    return {
      ...base,
      subtype: 'single_char_blank',
      question_vi: `Chọn đúng 1 chữ Hán tương ứng với âm ${wrapPy(py)} và nghĩa “${safeShortVi}”:`,
      sentence_cn: `__ · ${wrapPy(py)}`,
      sentence_tr: `__ · ${wrapPy(py)}`,
      options: ensureFourUniqueOptions(w, distEntries.map((d) => d.w), ['山', '茶', '桥', '雨'], prng),
      answer: w,
      explanation_vi: fastPolishVi(`Đáp án chính xác là “${w}” ${wrapPy(py, true)}.`),
    };
  }

  // variant === 9: Paired Simp / Trad verification (all 4 options contain w -> 0 exclusive leak)
  const ansPair = `Giản: ${w} · Phồn: ${tr}`;
  const wrongPairs = distEntries.slice(0, 3).map((d) => `Giản: ${w} · Phồn: ${d.tr || d.w}`);
  return {
    ...base,
    subtype: 'paired_script_match',
    question_vi: `Đối chiếu cặp Giản thể · Phồn thể chuẩn xác nhất của từ “${w}” ${wrapPy(py, true)}:`,
    sentence_cn: `${w} · Đối chiếu song thể`,
    sentence_tr: `${tr} · Đối chiếu song thể`,
    options: ensureFourUniqueOptions(
      ansPair,
      wrongPairs,
      [`Giản: ${w} · Phồn: 學習`, `Giản: ${w} · Phồn: 採購`, `Giản: ${w} · Phồn: 時間`],
      prng,
    ),
    answer: ansPair,
    explanation_vi: fastPolishVi(`Cặp chuẩn là Giản thể “${w}” — Phồn thể “${tr}”.`),
  };
}

function buildTrack5Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const firstMw = getFirstMeasureWord(norm);
  const mwW = firstMw && firstMw.w !== w ? firstMw.w : (POS_PROFILE_META[profile]?.default_mw || '个');
  const toneDists = generateToneDistractors(py);

  const errorSpecs = [
    // 0: Word-order place adverbial at end
    () => ({
      mutation_type: 'word_order_place',
      prompt_vi: `Bắt bệnh trật tự trạng ngữ nơi chốn (đặt 在... sai cuối câu) với từ “${w}”:`,
      sentence_display: `我昨天学习了“${w}”[在图书馆]。`,
      answer: `我昨天在图书馆学习了“${w}”。`,
      distractors: [
        `我学习了“${w}”在图书馆昨天。`,
        `昨天学习了我“${w}”在图书馆。`,
        `在图书馆我“${w}”学习了昨天。`,
      ],
      explanation_vi: `Trạng ngữ nơi chốn “在图书馆” phải đứng TRƯỚC động từ chính “学习”.`,
    }),
    // 1: Wrong past negation 不 + 了
    () => ({
      mutation_type: 'wrong_negation_past',
      prompt_vi: `Bắt bệnh phủ định quá khứ (nhầm 不 thành 没) trong câu chứa “${w}”:`,
      sentence_display: `昨天他[不]在会上提到“${w}”[了]。`,
      answer: `昨天他没在会上提到“${w}”。`,
      distractors: [
        `昨天他不在会上提到“${w}”了。`,
        `昨天他没在会上提到了“${w}”。`,
        `他不昨天在会上提到“${w}”。`,
      ],
      explanation_vi: `Phủ định hành động trong quá khứ dùng “没” và không thêm “了” sau động từ.`,
    }),
    // 2: Missing / wrong measure word
    () => {
      const wrongMw = COMMON_MEASURE_WORDS.find((m) => m.w !== mwW && m.w !== w)?.w || '条';
      return {
        mutation_type: 'wrong_measure_word',
        prompt_vi: `Sửa lỗi thiếu hoặc dùng sai lượng từ cho từ “${w}”:`,
        sentence_display: `我们整理了[一${wrongMw}]关于“${w}”的例句。`,
        answer: `我们整理了一个关于“${w}”的例句。`,
        distractors: [
          `我们整理了一关于“${w}”的例句。`,
          `我们整理了二个关于“${w}”的例句。`,
          `我们整理了个一关于“${w}”的例句。`,
        ],
        explanation_vi: `Trước danh từ “例句” dùng lượng từ chuẩn “个”, không lược bỏ lượng từ và không dùng “二个”.`,
      };
    },
    // 3: Tense clash (明天 + 了)
    () => ({
      mutation_type: 'tense_clash',
      prompt_vi: `Bắt bệnh xung đột thời gian (tương lai 明天 đi cùng 了 hoàn thành) với “${w}”:`,
      sentence_display: `明天上午我们复习[了]“${w}”。`,
      answer: `明天上午我们要复习“${w}”。`,
      distractors: [
        `明天上午我们复习过了“${w}”。`,
        `昨天上午我们将要复习“${w}”。`,
        `明天上午我们正在复习了“${w}”。`,
      ],
      explanation_vi: `Mốc thời gian tương lai “明天上午” đi cùng “要/打算/会”, không ghép trực tiếp trợ từ quá khứ “过/了”.`,
    }),
    // 4: Preposition error (跟/对/在)
    () => ({
      mutation_type: 'preposition_error',
      prompt_vi: `Bắt bệnh dùng sai giới từ (对 / 跟 / 在) trong câu chứa “${w}”:`,
      sentence_display: `大家[在]“${w}”非常感兴趣。`,
      answer: `大家对“${w}”非常感兴趣。`,
      distractors: [
        `大家在“${w}”非常感兴趣。`,
        `大家从“${w}”非常感兴趣。`,
        `大家把“${w}”非常感兴趣。`,
      ],
      explanation_vi: `Cụm cố định là “对 + đối tượng + 感兴趣” (quan tâm/hứng thú với…), không dùng 在 hoặc 从.`,
    }),
    // 5: Adjective/comparative misuse (比...很...)
    () => ({
      mutation_type: 'comparative_hen_error',
      prompt_vi: `Bắt bệnh dùng thừa “很” trong câu so sánh 比 có từ “${w}”:`,
      sentence_display: `今天学的“${w}”比昨天的[很]实用。`,
      answer: `今天学的“${w}”比昨天的更实用。`,
      distractors: [
        `今天学的“${w}”比昨天的很实用。`,
        `今天学的“${w}”比昨天的非常实用。`,
        `今天学的“${w}”很比昨天实用。`,
      ],
      explanation_vi: `Trong câu chữ 比 chỉ dùng 更 / 还 hoặc bổ ngữ 得多 / 一点儿, tuyệt đối không dùng 很 / 非常.`,
    }),
    // 6: Duplicate subject / misplaced time
    () => ({
      mutation_type: 'duplicate_subject',
      prompt_vi: `Bắt bệnh lặp chủ ngữ và đặt sai vị trí thời gian trong câu có “${w}”:`,
      sentence_display: `[我]昨天[我]认真记住了“${w}”。`,
      answer: `我昨天认真记住了“${w}”。`,
      distractors: [
        `我昨天我认真记住了“${w}”。`,
        `我认真记住了“${w}”昨天我。`,
        `昨天记住了我认真“${w}”。`,
      ],
      explanation_vi: `Giữ 1 chủ ngữ duy nhất và đặt trạng ngữ thời gian ngay sau chủ ngữ hoặc đầu câu.`,
    }),
    // 7: 把-sentence negation order
    () => ({
      mutation_type: 'ba_negation_order',
      prompt_vi: `Bắt bệnh đặt sai vị trí phủ định trong câu chữ 把 chứa từ “${w}”:`,
      sentence_display: `他把“${w}”的笔记[没]带过来。`,
      answer: `他没把“${w}”的笔记带过来。`,
      distractors: [
        `他把“${w}”的笔记没带过来。`,
        `他把“${w}”的笔记不带过来了。`,
        `他把没“${w}”的笔记带过来。`,
      ],
      explanation_vi: `Trong câu chữ 把, từ phủ định “没 / 不 / 别” bắt buộc đặt TRƯỚC chữ “把”.`,
    }),
    // 8: Tone mismatch (pinyinRequired: true)
    () => {
      const wrongTone = toneDists[0] || 'shēngcí';
      return {
        mutation_type: 'tone_mismatch',
        pinyinRequired: true,
        prompt_vi: `Tìm và sửa lỗi thanh điệu bị ghi sai của từ “${w}”:`,
        sentence_display: `${w} → [${wrongTone}] (nghĩa: ${redactTargetInHint(shortVi, w, tr)})`,
        answer: py,
        distractors: toneDists,
        corrected_cn: `${w} ${wrapPy(py, true)}`,
        explanation_vi: `Lỗi sai nằm ở dấu thanh [${wrongTone}]; cách đọc đúng là ${wrapPy(py)}.`,
      };
    },
    // 9: Semantic/homophone wrong word in sentence (prompt masks with [badWord], does NOT expose w)
    () => {
      const ex = buildSingleSlotSentence(norm, profile, 0, prng);
      const wrongCands = samplePoolWhere(pool, 4, prng, (c) => c.w !== w && c.isCleanVi, 24);
      const badW = wrongCands[0]?.w || '山';
      const flawed = ex.cn.includes(w) ? ex.cn.split(w).join(`[${badW}]`) : `今天大家一起复习了[${badW}]。`;
      const fixed = ex.cn.includes(w) ? ex.cn : `今天大家一起复习了${w}。`;
      const hintVi = redactTargetInHint(ex.vi, w, tr);
      return {
        mutation_type: 'semantic_word_error',
        prompt_vi: `Từ trong ngoặc [${badW}] bị dùng sai nghĩa (ý câu: “${hintVi}”). Chọn từ thay thế chuẩn:`,
        sentence_display: flawed,
        answer: w,
        distractors: wrongCands.map((c) => c.w),
        corrected_cn: fixed,
        explanation_vi: `Thay [${badW}] bằng “${w}” ${wrapPy(py, true)} để câu đúng nghĩa: ${fixed}`,
      };
    },
  ];

  const spec = errorSpecs[variant]();
  const correctedCn = spec.corrected_cn || spec.answer;
  return {
    id: `${idBase}_t5_${variant}`,
    kind: 'spot_error',
    type: 'spot_error',
    mutation_type: spec.mutation_type,
    target_hanzi: w,
    pinyinRequired: Boolean(spec.pinyinRequired),
    prompt_vi: spec.prompt_vi,
    question_vi: spec.prompt_vi,
    sentence_display: spec.sentence_display,
    options: ensureFourUniqueOptions(
      spec.answer,
      spec.distractors,
      spec.pinyinRequired ? ['shēngcí', 'cíhuì', 'yǔfǎ', 'biǎodá'] : [`我学习了“${w}”。`, `大家复习了“${w}”。`, `请记住“${w}”。`],
      prng,
    ),
    answer: spec.answer,
    corrected_cn: correctedCn,
    corrected_tr: toTraditional(correctedCn),
    explanation_vi: fastPolishVi(spec.explanation_vi),
  };
}

function buildTrack6Slot(norm, profile, variant, prng, idBase) {
  const w = norm.w;
  const ex = buildSingleSlotSentence(norm, profile, variant, prng);
  const isViToZh = variant < 5;
  if (isViToZh) {
    return {
      id: `${idBase}_t6_${variant}`,
      kind: 'translation',
      type: 'translation_vi_to_zh',
      direction: 'vi_to_zh',
      target_hanzi: w,
      question_vi: `Dịch Việt → Trung (Khung ${variant + 1}/5): ${ex.vi}`,
      vietnamese_prompt: ex.vi,
      required_words: [w],
      hint_pinyin: ex.py,
      reference_cn: ex.cn,
      reference_tr: ex.tr,
      reference_pinyin: ex.py,
      grammar_note_vi: inferGrammarNote(ex.cn, norm, profile),
      level: variant < 2 ? 'cơ bản' : variant < 4 ? 'trung cấp' : 'ứng dụng',
    };
  }
  return {
    id: `${idBase}_t6_${variant}`,
    kind: 'translation',
    type: 'translation_zh_to_vi',
    direction: 'zh_to_vi',
    target_hanzi: w,
    question_vi: `Dịch Trung → Việt (Khung ${variant - 4}/5): ${ex.cn}`,
    chinese_prompt: ex.cn,
    chinese_tr: ex.tr,
    vietnamese_prompt: `Dịch sang tiếng Việt tự nhiên: ${ex.cn}`,
    required_words: [w],
    hint_pinyin: ex.py,
    reference_cn: ex.cn,
    reference_tr: ex.tr,
    reference_vi: ex.vi,
    reference_pinyin: ex.py,
    grammar_note_vi: `Nghĩa chuẩn tiếng Việt: ${ex.vi}`,
    level: variant < 7 ? 'cơ bản' : variant < 9 ? 'trung cấp' : 'ứng dụng',
  };
}

function buildTrack7Slot(norm, profile, variant, prng, idBase) {
  const w = norm.w;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const s1 = SUBJECT_SLOTS[variant % SUBJECT_SLOTS.length];
  const s2 = SUBJECT_SLOTS[(variant + 4) % SUBJECT_SLOTS.length];
  const pl = PHYSICAL_PLACE_SLOTS[variant % PHYSICAL_PLACE_SLOTS.length];

  const patterns = [
    { label: 'Câu trần thuật khẳng định', cn: `${s1.cn}今天认真学习了${w}。`, py: `${capFirst(s1.py)} jīntiān rènzhēn xuéxí le ${py}.`, vi: `Hôm nay ${s1.vi} học rất kỹ "${shortVi}".` },
    { label: 'Câu phủ định chuẩn 不/没', cn: `${s1.cn}以前没有用过${w}。`, py: `${capFirst(s1.py)} yǐqián méiyǒu yòngguò ${py}.`, vi: `Trước đây ${s1.vi} chưa từng dùng "${shortVi}".` },
    { label: 'Câu nghi vấn 吗', cn: `${s2.cn}平时经常提到${w}吗？`, py: `${capFirst(s2.py)} píngshí jīngcháng tídào ${py} ma?`, vi: `Thường ngày ${s2.vi} có hay nhắc đến "${shortVi}" không?` },
    { label: 'Câu trạng ngữ nơi chốn 在', cn: `${s1.cn}${pl.cn}仔细整理了${w}。`, py: `${capFirst(s1.py)} ${pl.py} zǐxì zhěnglǐ le ${py}.`, vi: `${capFirst(s1.vi)} sắp xếp kỹ "${shortVi}" ${pl.vi}.` },
    { label: 'Câu trạng ngữ thời gian', cn: `昨天下午${s1.cn}复习了${w}。`, py: `Zuótiān xiàwǔ ${s1.py} fùxí le ${py}.`, vi: `Chiều hôm qua ${s1.vi} đã ôn lại "${shortVi}".` },
    { label: 'Câu điều kiện 如果……就……', cn: `如果每天练习${w}就会记住。`, py: `Rúguǒ měitiān liànxí ${py} jiù huì jìzhù.`, vi: `Nếu mỗi ngày luyện "${shortVi}" thì sẽ nhớ ngay.` },
    { label: 'Câu tiếp diễn 正在……', cn: `${s1.cn}现在正在仔细查${w}。`, py: `${capFirst(s1.py)} xiànzài zhèngzài zǐxì chá ${py}.`, vi: `Lúc này ${s1.vi} đang tra kỹ "${shortVi}".` },
    { label: 'Câu so sánh 比', cn: `今天记${w}比昨天更快。`, py: `Jīntiān jì ${py} bǐ zuótiān gèng kuài.`, vi: `Hôm nay nhớ "${shortVi}" nhanh hơn hôm qua.` },
    { label: 'Câu đề nghị lịch sự 请……', cn: `请你在本子上写下${w}。`, py: `Qǐng nǐ zài běnzi shàng xiěxià ${py}.`, vi: `Phiền bạn ghi "${shortVi}" vào sổ tay nhé.` },
    { label: 'Câu ghép nguyên nhân 因为……所以……', cn: `因为常用${w}所以要记牢。`, py: `Yīnwèi chángyòng ${py} suǒyǐ yào jìláo.`, vi: `Vì hay dùng "${shortVi}" nên cần nhớ thật chắc.` },
  ];

  const chosen = patterns[variant];
  let tokens = splitSentenceKeepWord(chosen.cn, w);
  if (tokens.length < 4 || !tokens.includes(w)) {
    tokens = [s1.cn, '今天', '认真', '学习了', w];
  }

  return {
    id: `${idBase}_t7_${variant}`,
    kind: 'word_order',
    type: 'word_order',
    pattern_label_vi: chosen.label,
    target_hanzi: w,
    question_vi: `Sắp xếp các thẻ từ thành câu đúng (${chosen.label}): ${fastPolishVi(chosen.vi, w)}`,
    target_cn: chosen.cn,
    target_tr: toTraditional(chosen.cn),
    target_py: chosen.py,
    meaning_vi: fastPolishVi(chosen.vi, w),
    tokens_answer: tokens,
    tokens_shuffled: shuffleDistinctOrder(tokens, prng),
  };
}

function buildTrack8Slot(norm, profile, variant, pool, prng, idBase) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);
  const targetTokens = tokenizeViForJaccard(shortVi);
  const posLabel = POS_PROFILE_META[profile]?.label_vi || 'Từ vựng tiếng Trung';

  if (variant < 5) {
    // 5 Authentic TRUE statements
    const ex = buildSingleSlotSentence(norm, profile, variant, prng);
    if (variant === 0) {
      return {
        id: `${idBase}_t8_${variant}`,
        kind: 'true_false',
        type: 'true_false',
        target_hanzi: w,
        sentence_cn: ex.cn,
        statement_cn: ex.cn,
        sentence_tr: ex.tr,
        statement_py: ex.py,
        question_vi: `Nhận định Đúng/Sai #1 (Nghĩa cốt lõi): Trong câu trên, “${w}” mang nghĩa “${shortVi}”.`,
        statement_vi: `Trong câu này, từ “${w}” được dùng với nghĩa “${shortVi}”.`,
        claim_vi: `Trong câu này, từ “${w}” được dùng với nghĩa “${shortVi}”.`,
        is_true: true,
        explanation_vi: fastPolishVi(`Đúng! “${w}” ${wrapPy(py, true)} có nghĩa là "${shortVi}".`),
      };
    }
    if (variant === 1) {
      return {
        id: `${idBase}_t8_${variant}`,
        kind: 'true_false',
        type: 'true_false',
        target_hanzi: w,
        sentence_cn: ex.cn,
        statement_cn: ex.cn,
        sentence_tr: ex.tr,
        statement_py: ex.py,
        question_vi: `Nhận định Đúng/Sai #2 (Ngữ cảnh giao tiếp): Câu trên sử dụng “${w}” đúng trật tự ngữ pháp tiếng Trung.`,
        statement_vi: `Câu trên đặt từ “${w}” đúng trật tự ngữ pháp tiếng Trung hiện đại.`,
        claim_vi: `Câu trên đặt từ “${w}” đúng trật tự ngữ pháp tiếng Trung hiện đại.`,
        is_true: true,
        explanation_vi: fastPolishVi(`Đúng! Câu “${ex.cn}” hoàn toàn chuẩn ngữ pháp (${ex.vi}).`),
      };
    }
    if (variant === 2) {
      return {
        id: `${idBase}_t8_${variant}`,
        kind: 'true_false',
        type: 'true_false',
        target_hanzi: w,
        sentence_cn: ex.cn,
        statement_cn: ex.cn,
        sentence_tr: ex.tr,
        statement_py: ex.py,
        question_vi: `Nhận định Đúng/Sai #3 (Dịch nghĩa tình huống): Ý câu trên khớp với “${ex.vi}”.`,
        statement_vi: `Ý nghĩa tiếng Việt của câu trên là: “${ex.vi}”.`,
        claim_vi: `Ý nghĩa tiếng Việt của câu trên là: “${ex.vi}”.`,
        is_true: true,
        explanation_vi: fastPolishVi(`Đúng! Câu “${ex.cn}” dịch sát nghĩa là: ${ex.vi}`),
      };
    }
    if (variant === 3) {
      return {
        id: `${idBase}_t8_${variant}`,
        kind: 'true_false',
        type: 'true_false',
        target_hanzi: w,
        sentence_cn: `${w} ⇄ ${tr}`,
        statement_cn: `${w} ⇄ ${tr}`,
        sentence_tr: `${w} ⇄ ${tr}`,
        statement_py: py,
        question_vi: `Nhận định Đúng/Sai #4 (Giản – Phồn): Dạng Phồn thể tương ứng của “${w}” là “${tr}”.`,
        statement_vi: `Dạng chữ Phồn thể tương ứng chuẩn của “${w}” là “${tr}”.`,
        claim_vi: `Dạng chữ Phồn thể tương ứng chuẩn của “${w}” là “${tr}”.`,
        is_true: true,
        explanation_vi: fastPolishVi(`Đúng! Giản thể “${w}” tương ứng Phồn thể “${tr}”.`),
      };
    }
    return {
      id: `${idBase}_t8_${variant}`,
      kind: 'true_false',
      type: 'true_false',
      target_hanzi: w,
      sentence_cn: `${w} ${wrapPy(py, true)}`,
      statement_cn: `${w} ${wrapPy(py, true)}`,
      sentence_tr: `${tr} ${wrapPy(py, true)}`,
      statement_py: py,
      question_vi: `Nhận định Đúng/Sai #5 (Từ loại): Từ “${w}” thuộc nhóm ${posLabel}.`,
      statement_vi: `Trong phân loại ngữ pháp, “${w}” thuộc nhóm ${posLabel}.`,
      claim_vi: `Trong phân loại ngữ pháp, “${w}” thuộc nhóm ${posLabel}.`,
      is_true: true,
      explanation_vi: fastPolishVi(`Đúng! “${w}” được phân loại chuẩn vào nhóm ${posLabel}.`),
    };
  }

  // 5 Distinct FALSE mutations (variant 5..9)
  const fakeHits = samplePoolWhere(
    pool,
    3,
    prng,
    (c) => c.w !== w && c.isCleanVi && jaccardSimilarity(targetTokens, c.tokenSet) < 0.25,
    32,
  );
  const fake0 = fakeHits[0] || { w: '茶', shortVi: 'nước trà xanh' };
  const fake1 = fakeHits[1] || { w: '桥', shortVi: 'cây cầu bắc sông' };

  if (variant === 5) {
    const ex = buildSingleSlotSentence(norm, profile, 5, prng);
    return {
      id: `${idBase}_t8_${variant}`,
      kind: 'true_false',
      type: 'true_false',
      target_hanzi: w,
      sentence_cn: ex.cn,
      statement_cn: ex.cn,
      sentence_tr: ex.tr,
      statement_py: ex.py,
      question_vi: `Nhận định Đúng/Sai #6 (Đánh tráo nghĩa): Từ “${w}” trong câu trên mang nghĩa “${fake0.shortVi}”.`,
      statement_vi: `Từ “${w}” trong câu trên mang nghĩa là “${fake0.shortVi}”.`,
      claim_vi: `Từ “${w}” trong câu trên mang nghĩa là “${fake0.shortVi}”.`,
      is_true: false,
      explanation_vi: fastPolishVi(`Sai! “${w}” nghĩa là "${shortVi}", còn "${fake0.shortVi}" là nghĩa của “${fake0.w}”.`),
    };
  }
  if (variant === 6) {
    const wrongTone = generateToneDistractors(py)[0] || 'shēngcí';
    return {
      id: `${idBase}_t8_${variant}`,
      kind: 'true_false',
      type: 'true_false',
      pinyinRequired: true,
      target_hanzi: w,
      sentence_cn: `${w} ${wrapPy(wrongTone, true)}`,
      statement_cn: `${w} ${wrapPy(wrongTone, true)}`,
      sentence_tr: `${tr} ${wrapPy(wrongTone, true)}`,
      statement_py: wrongTone,
      question_vi: `Nhận định Đúng/Sai #7 (Thanh điệu): Phiên âm chuẩn của “${w}” là “${wrongTone}”.`,
      statement_vi: `Phiên âm chuẩn của từ “${w}” là “${wrongTone}”.`,
      claim_vi: `Phiên âm chuẩn của từ “${w}” là “${wrongTone}”.`,
      is_true: false,
      explanation_vi: fastPolishVi(`Sai thanh điệu! Cách đọc đúng của “${w}” là ${wrapPy(py)}, không phải ${wrapPy(wrongTone)}.`),
    };
  }
  if (variant === 7) {
    const wrongPos = Object.values(POS_PROFILE_META).find((m) => m.label_vi !== posLabel)?.label_vi || 'Lượng từ';
    return {
      id: `${idBase}_t8_${variant}`,
      kind: 'true_false',
      type: 'true_false',
      target_hanzi: w,
      sentence_cn: `${w} · Phân loại từ loại`,
      statement_cn: `${w} · Phân loại từ loại`,
      sentence_tr: `${tr} · Phân loại từ loại`,
      statement_py: py,
      question_vi: `Nhận định Đúng/Sai #8 (Sai từ loại): Từ “${w}” thuộc nhóm ${wrongPos}.`,
      statement_vi: `Từ “${w}” thuộc nhóm từ loại ${wrongPos}.`,
      claim_vi: `Từ “${w}” thuộc nhóm từ loại ${wrongPos}.`,
      is_true: false,
      explanation_vi: fastPolishVi(`Sai! “${w}” thuộc nhóm ${posLabel}, không phải ${wrongPos}.`),
    };
  }
  if (variant === 8) {
    const badSent = `昨天我不学习了“${w}”在教室里。`;
    return {
      id: `${idBase}_t8_${variant}`,
      kind: 'true_false',
      type: 'true_false',
      target_hanzi: w,
      sentence_cn: badSent,
      statement_cn: badSent,
      sentence_tr: toTraditional(badSent),
      statement_py: synthesizePinyinFast(badSent, norm),
      question_vi: `Nhận định Đúng/Sai #9 (Lỗi ngữ pháp): Câu “${badSent}” viết hoàn toàn chuẩn ngữ pháp.`,
      statement_vi: `Câu trên viết đúng hoàn toàn về phủ định quá khứ và vị trí trạng ngữ nơi chốn.`,
      claim_vi: `Câu trên viết đúng hoàn toàn về phủ định quá khứ và vị trí trạng ngữ nơi chốn.`,
      is_true: false,
      explanation_vi: fastPolishVi(`Sai! Phủ định quá khứ dùng 没 (bỏ 了) và trạng ngữ 在教室里 phải đặt trước động từ.`),
    };
  }
  const ex9 = buildSingleSlotSentence(norm, profile, 9, prng);
  return {
    id: `${idBase}_t8_${variant}`,
    kind: 'true_false',
    type: 'true_false',
    target_hanzi: w,
    sentence_cn: ex9.cn,
    statement_cn: ex9.cn,
    sentence_tr: ex9.tr,
    statement_py: ex9.py,
    question_vi: `Nhận định Đúng/Sai #10 (Hiểu nhầm ngữ cảnh): Câu trên đang nói về “${fake1.shortVi}”.`,
    statement_vi: `Nội dung chính của câu trên đang bàn về “${fake1.shortVi}”.`,
    claim_vi: `Nội dung chính của câu trên đang bàn về “${fake1.shortVi}”.`,
    is_true: false,
    explanation_vi: fastPolishVi(`Sai! Câu trên xoay quanh “${shortVi}” (${ex9.vi}), không liên quan tới "${fake1.shortVi}".`),
  };
}

function buildTrack9Slot(norm, profile, variant, pool, prng, idBase, seed) {
  const w = norm.w;
  const tr = norm.tr;
  const py = norm.py;
  const shortVi = norm.short_vi || shortGlossV3(norm.vi);

  // 0..3: 4 Audio drills
  if (variant <= 3) {
    const dists = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi, 24);
    const opts = shuffleWithPrng(
      [{ cn: w, tr, py, vi: shortVi }, ...dists.map((d) => ({ cn: d.w, tr: d.tr, py: d.py, vi: d.shortVi }))],
      prng,
    );
    if (variant === 0) {
      return {
        id: `${idBase}_t9_${variant}`,
        kind: 'audio_quiz',
        type: 'audio_quiz',
        subtype: 'audio_single_word',
        target_hanzi: w,
        audio_text_cn: w,
        audio_text_tr: tr,
        hint_py: py,
        question_vi: `Nghe hiểu 1/4 — Bấm nghe phát âm từ đơn và chọn đúng chữ Hán tương ứng:`,
        options: opts,
        answer_cn: w,
        answer: w,
        explanation_vi: fastPolishVi(`Âm vừa nghe là “${w}” ${wrapPy(py, true)} — nghĩa: ${shortVi}.`),
      };
    }
    const ex = buildSingleSlotSentence(norm, profile, variant, prng);
    const audioPrompts = [
      '',
      `Nghe hiểu 2/4 — Nghe câu giao tiếp ngắn và chọn từ khóa trọng tâm xuất hiện trong câu:`,
      `Nghe hiểu 3/4 — Nghe câu bối cảnh thực tế và nhận diện đúng từ vừa đọc:`,
      `Nghe hiểu 4/4 — Nghe tốc độ tự nhiên và chọn từ khóa chính xác trong hội thoại:`,
    ];
    return {
      id: `${idBase}_t9_${variant}`,
      kind: 'audio_quiz',
      type: 'audio_quiz',
      subtype: `audio_sentence_${variant}`,
      target_hanzi: w,
      audio_text_cn: ex.cn,
      audio_text_tr: ex.tr,
      hint_py: ex.py,
      question_vi: audioPrompts[variant],
      options: opts,
      answer_cn: w,
      answer: w,
      explanation_vi: fastPolishVi(`Câu vừa nghe: “${ex.cn}” ${wrapPy(ex.py, true)} — từ khóa là “${w}” (${shortVi}).`),
    };
  }

  // 4..6: 3 Orthogonal 4x4 Matching Boards
  if (variant <= 6) {
    const boardIdx = variant - 3; // 1..3
    const boardSeed = ((seed + variant * 131 + 7) >>> 0);
    const boardPrng = createPrng(mixWordSeed(w, boardSeed, 211 + variant));
    const board = buildMatching4x4(norm, pool, boardSeed, boardPrng);
    const boardTitles = [
      'Ghép cặp 4×4 (Bảng 1/3 — Nền tảng đời sống)',
      'Ghép cặp 4×4 (Bảng 2/3 — Mở rộng từ vựng)',
      'Ghép cặp 4×4 (Bảng 3/3 — Phản xạ tốc độ)',
    ];
    return {
      ...board,
      id: `${idBase}_t9_${variant}`,
      kind: 'matching_4x4',
      target_hanzi: w,
      question_vi: `${boardTitles[boardIdx - 1]}: nối 4 chữ Hán với 4 nghĩa tiếng Việt tương ứng.`,
    };
  }

  // 7..8: 2 Related-word chain drills
  if (variant <= 8) {
    const rawRel = getRelatedWordsForWord(norm, 6);
    const validRel = rawRel
      .map((r) => preparePoolEntry(r))
      .filter((r) => r && r.w !== w && r.isCleanVi);
    const fallbackRel = samplePoolWhere(pool, 4, prng, (c) => c.w !== w && c.isCleanVi, 24);
    const pickRel = validRel[variant - 7] || fallbackRel[variant - 7] || { w: '学习', tr: '學習', py: 'xuéxí', shortVi: 'học tập' };
    if (variant === 7) {
      const dists = samplePoolWhere(pool, 4, prng, (c) => c.w !== pickRel.w && c.w !== w && c.isCleanVi && c.viLower !== pickRel.viLower, 24)
        .map((c) => c.shortVi);
      return {
        id: `${idBase}_t9_${variant}`,
        kind: 'mc',
        type: 'meaning',
        subtype: 'related_chain_meaning',
        target_hanzi: pickRel.w,
        question_vi: `Chuỗi từ liên quan 1/2: Từ mở rộng “${pickRel.w}” ${wrapPy(pickRel.py, true)} (cùng mạng từ với “${w}”) mang nghĩa nào dưới đây?`,
        sentence_cn: `${w} → ${pickRel.w}`,
        sentence_tr: `${tr} → ${pickRel.tr}`,
        options: ensureFourUniqueOptions(pickRel.shortVi, dists, ['kế hoạch làm việc', 'thời gian rảnh', 'người bạn thân', 'văn hóa truyền thống'], prng),
        answer: pickRel.shortVi,
        explanation_vi: fastPolishVi(`Từ liên quan “${pickRel.w}” ${wrapPy(pickRel.py, true)} mang nghĩa “${pickRel.shortVi}”.`),
        no_hide_vi: true,
        no_hide_pinyin: false,
        pinyinRequired: false,
      };
    }
    const hDists = samplePoolWhere(pool, 4, prng, (c) => c.w !== pickRel.w && c.w !== w && c.isCleanVi, 24).map((c) => c.w);
    return {
      id: `${idBase}_t9_${variant}`,
      kind: 'mc',
      type: 'vi_to_zh',
      subtype: 'related_chain_hanzi',
      target_hanzi: pickRel.w,
      question_vi: `Chuỗi từ liên quan 2/2: Chọn chữ Hán liên kết gần với chủ đề này có nghĩa “${pickRel.shortVi}”:`,
      sentence_cn: `${pickRel.shortVi} → ?`,
      sentence_tr: `${pickRel.shortVi} → ?`,
      options: ensureFourUniqueOptions(pickRel.w, hDists, ['时间', '朋友', '文化', '环境'], prng),
      answer: pickRel.w,
      explanation_vi: fastPolishVi(`Nghĩa “${pickRel.shortVi}” tương ứng với từ liên quan “${pickRel.w}” ${wrapPy(pickRel.py, true)}.`),
      no_hide_vi: true,
      no_hide_pinyin: false,
      pinyinRequired: false,
    };
  }

  // variant === 9: Blind Visual Clue Image Guess (0-spoiler, leak-proof SVG)
  const blindSvg = buildBlindVisualClueSvg(norm, norm.char_breakdown);
  const imgDists = samplePoolWhere(pool, 3, prng, (c) => c.w !== w && c.isCleanVi, 24);
  const imgOpts = shuffleWithPrng(
    [{ cn: w, tr, py, vi: shortVi }, ...imgDists.map((d) => ({ cn: d.w, tr: d.tr, py: d.py, vi: d.shortVi }))],
    prng,
  );
  const profileMeta = POS_PROFILE_META[profile] || POS_PROFILE_META[POS_PROFILES.NOUN_ABSTRACT];
  return {
    id: `${idBase}_t9_${variant}`,
    kind: 'image_guess',
    type: 'image_guess',
    target_hanzi: w,
    should_try_web_image: Boolean(profileMeta.supports_web_image),
    blind_clue_svg: blindSvg,
    category_vi: profileMeta.label_vi,
    question_vi: `Đuổi hình bắt chữ (Blind Clue 0-Spoiler): Quan sát thẻ gợi ý trực quan và chọn đúng chữ Hán (${Array.from(w).length} ký tự):`,
    clue_vi: `Gợi ý nghĩa: ${redactTargetInHint(shortVi, w, tr)} (${Array.from(w).length} ký tự).`,
    options: imgOpts,
    answer_cn: w,
    answer: w,
    explanation_vi: fastPolishVi(`Đáp án chính xác là “${w}” ${wrapPy(py, true)} — ${shortVi}.`),
  };
}

/**
 * O(1) Lazy Single-Slot Question Builder (< 0.2 ms/slot, deterministic per (w, slotIndex, seed)).
 * Maps `slotIndex ∈ [0..99]` -> `track = floor(slotIndex / 10) ∈ [0..9]`, `variant = slotIndex % 10 ∈ [0..9]`.
 */
export function buildWordQuestionSlot(wordObj, slotIndex = 0, opts = {}) {
  const norm = wordObj && wordObj._v3_norm ? wordObj : normalizeWordObj(wordObj);
  const slot = ((Math.trunc(Number(slotIndex) || 0) % QUESTIONS_PER_WORD_V7) + QUESTIONS_PER_WORD_V7) % QUESTIONS_PER_WORD_V7;
  const track = Math.floor(slot / 10);
  const variant = slot % 10;
  const seed = normalizeSeed(norm.w, opts?.seed ?? 0);
  const scriptMode = normalizeScriptMode(opts?.scriptMode, 'simplified');
  const pool = getPreparedPool(opts?.samplePool);
  const profile = classifyPosProfile(norm);
  const prng = createPrng(mixWordSeed(`${norm.w}#s${slot}`, seed, 313 + slot * 17));
  const idBase = `v7_${fnv1a32(`${norm.w}:${seed}:${slot}`).toString(36)}`;

  let item;
  switch (track) {
    case 0:
      item = buildTrack0Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 1:
      item = buildTrack1Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 2:
      item = buildTrack2Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 3:
      item = buildTrack3Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 4:
      item = buildTrack4Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 5:
      item = buildTrack5Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 6:
      item = buildTrack6Slot(norm, profile, variant, prng, idBase);
      break;
    case 7:
      item = buildTrack7Slot(norm, profile, variant, prng, idBase);
      break;
    case 8:
      item = buildTrack8Slot(norm, profile, variant, pool, prng, idBase);
      break;
    case 9:
    default:
      item = buildTrack9Slot(norm, profile, variant, pool, prng, idBase, seed);
      break;
  }

  const trackMeta = SKILL_TRACKS_V7[track] || SKILL_TRACKS_V7[0];
  return {
    ...item,
    slotIndex: slot,
    slot_index: slot,
    track,
    trackCode: trackMeta.code,
    trackLabel: trackMeta.label_vi,
    variant,
    word: norm.w,
    word_tr: norm.tr,
    word_py: norm.py,
    script_mode: scriptMode,
    seed,
  };
}

function normalizeTrackFilter(track) {
  if (track === undefined || track === null || track === '' || track === 'all') return 'all';
  if (typeof track === 'number' && Number.isInteger(track) && track >= 0 && track <= 9) return track;
  const s = String(track).trim().toUpperCase();
  if (s === 'ALL') return 'all';
  const m = s.match(/^T?([0-9])$/);
  if (m) return Number.parseInt(m[1], 10);
  return 'all';
}

/**
 * O(pageSize) Lazy Paginated Reader over a word's 100 deterministic slots (`T0..T9`).
 */
export function buildWordQuestionPage(
  wordObj,
  { page = 1, pageSize = 10, track = 'all', seed = 0, scriptMode = 'simplified', samplePool } = {},
) {
  const norm = wordObj && wordObj._v3_norm ? wordObj : normalizeWordObj(wordObj);
  const normTrack = normalizeTrackFilter(track);
  const size = Math.max(1, Math.min(QUESTIONS_PER_WORD_V7, Math.trunc(Number(pageSize) || 10)));

  const slotList = [];
  if (normTrack === 'all') {
    for (let s = 0; s < QUESTIONS_PER_WORD_V7; s += 1) slotList.push(s);
  } else {
    const start = normTrack * 10;
    for (let v = 0; v < 10; v += 1) slotList.push(start + v);
  }

  const totalPages = Math.max(1, Math.ceil(slotList.length / size));
  const safePage = Math.max(1, Math.min(totalPages, Math.trunc(Number(page) || 1)));
  const offset = (safePage - 1) * size;
  const slice = slotList.slice(offset, offset + size);
  const pool = getPreparedPool(samplePool);

  const items = slice.map((slotIdx) =>
    buildWordQuestionSlot(norm, slotIdx, { seed, scriptMode, samplePool: pool }),
  );

  return {
    word: norm.w,
    page: safePage,
    pageSize: size,
    totalPages,
    totalQuestions: QUESTIONS_PER_WORD_V7,
    filteredTotal: slotList.length,
    track: normTrack,
    tracks: SKILL_TRACKS_V7,
    items,
  };
}

function resolveWordFromLookup(wordIdx, dictIndexOrLookup) {
  const convertRaw = (raw) => {
    if (!raw) return null;
    if (Array.isArray(raw)) {
      return { w: raw[0], py: raw[1] || '', hv: raw[2] || '', vi: raw[3] || '', hsk: raw[4] || '' };
    }
    return raw;
  };

  if (typeof dictIndexOrLookup === 'function') {
    return convertRaw(dictIndexOrLookup(wordIdx));
  }
  if (Array.isArray(dictIndexOrLookup) && dictIndexOrLookup.length > 0) {
    const idx = wordIdx < dictIndexOrLookup.length ? wordIdx : (wordIdx % dictIndexOrLookup.length);
    return convertRaw(dictIndexOrLookup[idx]);
  }
  if (dictIndexOrLookup && typeof dictIndexOrLookup === 'object') {
    if (typeof dictIndexOrLookup.getByIndex === 'function') {
      return convertRaw(dictIndexOrLookup.getByIndex(wordIdx));
    }
    const base = Array.isArray(dictIndexOrLookup.searchIndex) ? dictIndexOrLookup.searchIndex : null;
    const ext = Array.isArray(dictIndexOrLookup.searchIndexExt) ? dictIndexOrLookup.searchIndexExt : null;
    if (base || ext) {
      const bLen = base ? base.length : 0;
      const eLen = ext ? ext.length : 0;
      const total = bLen + eLen;
      if (total > 0) {
        const clamped = wordIdx < total ? wordIdx : (wordIdx % total);
        return convertRaw(clamped < bLen ? base[clamped] : ext[clamped - bLen]);
      }
    }
    if (Array.isArray(dictIndexOrLookup.entries) && dictIndexOrLookup.entries.length > 0) {
      const arr = dictIndexOrLookup.entries;
      return convertRaw(arr[wordIdx < arr.length ? wordIdx : (wordIdx % arr.length)]);
    }
  }
  const fallbackPool = getPreparedPool();
  return fallbackPool.length > 0 ? fallbackPool[wordIdx % fallbackPool.length] : { w: '学习' };
}

/**
 * Exact Global Mathematical Addressing: `G ∈ [0 .. 7,199,999]` -> O(1) lazy question object.
 */
export function getQuestionByGlobalId(globalId, dictIndexOrLookup, opts = {}) {
  const G = Math.trunc(Number(globalId));
  if (!Number.isFinite(G) || G < 0 || G >= TOTAL_PROCEDURAL_QUESTIONS) {
    return null;
  }
  const wordIdx = Math.floor(G / QUESTIONS_PER_WORD_V7);
  const slotIndex = G % QUESTIONS_PER_WORD_V7;
  const wordObj = resolveWordFromLookup(wordIdx, dictIndexOrLookup);
  if (!wordObj) return null;
  const q = buildWordQuestionSlot(wordObj, slotIndex, opts);
  return {
    ...q,
    globalId: G,
    wordIndex: wordIdx,
    slotIndex,
  };
}
