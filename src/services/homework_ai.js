/**
 * Tier 2 + Tier 3 — AI Homework Studio, Cultural Reading & 2-Way Tutor/Translator
 * Zero external npm packages; works cleanly in Browser ES Modules & Node 20+.
 *
 * Includes a 100% rich Tier-1 Offline Fallback (authentic cultural readings,
 * Vietnamese->Chinese translation exercises using user's `alibaba` vocab,
 * MC quizzes, and deterministic translation grading) when no Gemini API key is set.
 */

import { extractJsonFromAiText } from '../core/gemini_guard.js';
import {
  auditVietnameseNaturalness,
  naturalizeVietnameseText,
} from '../core/van_phong_tu_nhien.js';
import { searchBilingual, toSimplified } from './dict_engine.js';

const MODEL_FALLBACK_CHAIN = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const HANZI_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;
const HANZI_SEQ_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]+/g;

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
    label: 'Thương mại điện tử Alibaba & Hàng Châu',
    region: 'Hàng Châu · Nghĩa Ô',
    icon: '📦',
    description_vi: 'Thủ phủ TMĐT Hàng Châu, chợ sỉ Nghĩa Ô, đàm phán nhà cung cấp, báo giá, hàng mẫu & logistics.',
    sample_keywords: ['阿里巴巴', '供应商', '采购', '报价', '物流'],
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
  { hanzi: '阿里巴巴', pinyin: 'ālǐbābā', meaning_vi: 'Alibaba (sàn thương mại điện tử)' },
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
    title_cn: '杭州与阿里巴巴：从西湖边走向世界的电商之都',
    title_vi: 'Hàng Châu và Alibaba: Từ bờ Tây Hồ vươn ra thủ phủ TMĐT toàn cầu',
    region_tag: 'Hàng Châu · Chiết Giang',
    passage_cn:
      '提到中国的电子商务，大家第一个想到的城市就是杭州。这里不仅有风景如画的西湖，还是阿里巴巴集团的总部所在地。如今，来自世界各地的买家每天都在阿里巴巴平台上寻找靠谱的供应商，比较报价、查看样品、确认发货时间并跟踪国际物流。有趣的是，在杭州和附近的义乌，很多年轻的创业者通过手机直播向全球客户介绍产品，从下单到清关发货，速度比十年前快了好几倍，让跨国采购变得越来越方便。',
    passage_pinyin:
      'Tídào Zhōngguó de diànzǐ shāngwù, dàjiā dì yī gè xiǎngdào de chéngshì jiùshì Hángzhōu. Zhèlǐ bùjǐn yǒu fēngjǐng rúhuà de Xīhú, hái shì Ālǐbābā jítuán de zǒngbù suǒzàidì. Rújīn, láizì shìjiè gèdì de mǎijiā měitiān dōu zài Ālǐbābā píngtái shàng xúnzhǎo kàopǔ de gōngyìngshāng, bǐjiào bàojià, chákàn yàngpǐn, quèrèn fāhuò shíjiān bìng gēnzōng guójì wùliú. Yǒuqù de shì, zài Hángzhōu hé fùjìn de Yìwū, hěn duō niánqīng de chuàngyèzhě tōngguò shǒujī zhíbō xiàng quánqiú kèhù jièshào chǎnpǐn, cóng xiàdān dào qīngguān fāhuò, sùdù bǐ shí nián qián kuài le hǎo jǐ bèi, ràng kuàguó cǎigòu biànde yuèláiyuè fāngbiàn.',
    passage_vi:
      'Nhắc đến thương mại điện tử Trung Quốc, thành phố đầu tiên mọi người nghĩ đến chính là Hàng Châu. Nơi đây không chỉ có Tây Hồ đẹp như tranh mà còn là trụ sở tập đoàn Alibaba. Ngày nay, người mua từ khắp nơi trên thế giới mỗi ngày đều lên nền tảng Alibaba tìm nhà cung cấp uy tín, so sánh báo giá, xem hàng mẫu, chốt lịch giao hàng và theo dõi vận chuyển quốc tế. Điều thú vị là ở Hàng Châu và Nghĩa Ô lân cận, nhiều nhà khởi nghiệp trẻ livestream bằng điện thoại giới thiệu sản phẩm tới khách toàn cầu; từ lúc đặt đơn đến thông quan xuất hàng nhanh gấp nhiều lần so với 10 năm trước, giúp việc thu mua xuyên biên giới ngày càng thuận tiện.',
    highlighted_words: ['阿里巴巴', '供应商', '报价', '样品', '发货', '物流', '清关', '采购'],
    mc_questions: [
      {
        id: 'cr_mc_1',
        question_vi: 'Người mua toàn cầu thường làm những bước nào trên nền tảng Alibaba theo đoạn văn?',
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
      'Khi đặt hàng từ nhà cung cấp Trung Quốc trên Alibaba, bước nào bạn thấy quan trọng nhất (xem mẫu, chốt giá hay vận chuyển)? Viết 2–3 câu tiếng Trung nhé!',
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
        question_vi: 'Từ “打卡” (dǎkǎ) trong bài đọc được giới trẻ dùng với nghĩa nào?',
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
  const found = CULTURAL_TOPICS.find((t) => t.id === topicId || t.label === topicId);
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

function buildOfflineHomeworkPack({ wordList, topicObj, difficulty }) {
  const activeWords = wordList.length > 0 ? wordList : DEFAULT_FALLBACK_WORDS;
  const meaningsPool = activeWords.map((w) => w.meaning_vi || w.pinyin || w.hanzi).filter(Boolean);
  const backupDistractors = [
    'thời gian rảnh rỗi',
    'đặt lịch hẹn họp',
    'kiểm tra chất lượng',
    'phương thức thanh toán',
    'kinh nghiệm thực tế',
  ];

  // 1. 5 Multiple-Choice Quizzes (meaning, fill-in-blank, measure word, synonym/usage)
  const mcQuizzes = [];
  for (let i = 0; i < 5; i += 1) {
    const w = activeWords[i % activeWords.length];
    const correctMeaning = w.meaning_vi || w.pinyin || w.hanzi;

    if (i === 1) {
      // Fill-in-the-blank quiz
      const distractors = activeWords
        .filter((x) => x.hanzi !== w.hanzi)
        .map((x) => x.hanzi)
        .slice(0, 3);
      while (distractors.length < 3) {
        const fb = DEFAULT_FALLBACK_WORDS[distractors.length % DEFAULT_FALLBACK_WORDS.length].hanzi;
        if (fb !== w.hanzi && !distractors.includes(fb)) distractors.push(fb);
        else distractors.push(`词${distractors.length + 1}`);
      }
      const opts = distractors.slice();
      opts.splice(i % 4, 0, w.hanzi);
      const sentence = w.example_cn && w.example_cn.includes(w.hanzi)
        ? w.example_cn.replace(w.hanzi, '______')
        : `今天在工作中，我们经常用到“______”（${correctMeaning}）。`;
      mcQuizzes.push({
        id: `mc_${i + 1}`,
        type: 'fill_blank',
        target_hanzi: w.hanzi,
        question_vi: `Chọn từ tiếng Trung thích hợp điền vào chỗ trống (nghĩa: "${correctMeaning}"):`,
        sentence_cn: sentence,
        options: opts,
        answer: w.hanzi,
        explanation_vi: `Từ cần điền là ${w.hanzi}${w.pinyin ? ` (${w.pinyin})` : ''} — nghĩa là "${correctMeaning}".`,
      });
    } else if (i === 2) {
      // Measure word quiz
      mcQuizzes.push({
        id: `mc_${i + 1}`,
        type: 'measure_word',
        target_hanzi: w.hanzi,
        question_vi: 'Chọn lượng từ chuẩn nhất để điền vào câu: “我们收到了三___新样品。” (Chúng tôi đã nhận 3 lô/mẫu hàng mới)',
        sentence_cn: '我们收到了三___新样品。',
        options: ['批 (pī)', '条 (tiáo)', '张 (zhāng)', '杯 (bēi)'],
        answer: '批 (pī)',
        explanation_vi: 'Lượng từ “批 (pī)” dùng cho hàng hóa theo lô/đợt (一批样品, 一批货物), cực kỳ hay gặp khi nhập hàng Alibaba.',
      });
    } else if (i === 3) {
      // Synonym / distinction quiz
      mcQuizzes.push({
        id: `mc_${i + 1}`,
        type: 'synonym',
        target_hanzi: w.hanzi,
        question_vi: 'Trong thương mại & đời sống, cặp từ nào diễn đạt đúng “báo giá cho khách hàng”?',
        sentence_cn: '请尽快给客户___。',
        options: ['报价 (bàojià)', '肚子 (dùzi)', '轻轨 (qīngguǐ)', '喝茶 (hēchá)'],
        answer: '报价 (bàojià)',
        explanation_vi: '“报价 (bàojià)” nghĩa là báo giá; khi hỏi nhà cung cấp trên Alibaba ta hay nói: “请发给我最新的报价单”.',
      });
    } else {
      // Meaning quiz
      const distractors = [];
      for (let j = 0; j < meaningsPool.length && distractors.length < 3; j += 1) {
        const cand = meaningsPool[(i + j + 1) % meaningsPool.length];
        if (cand && cand !== correctMeaning && !distractors.includes(cand)) {
          distractors.push(cand);
        }
      }
      for (const fb of backupDistractors) {
        if (distractors.length >= 3) break;
        if (fb !== correctMeaning && !distractors.includes(fb)) distractors.push(fb);
      }
      const opts = distractors.slice(0, 3);
      opts.splice(i % 4, 0, correctMeaning);
      mcQuizzes.push({
        id: `mc_${i + 1}`,
        type: 'meaning',
        target_hanzi: w.hanzi,
        question_vi: `Từ “${w.hanzi}”${w.pinyin ? ` (${w.pinyin})` : ''} có nghĩa tiếng Việt là gì?`,
        sentence_cn: w.example_cn || `请你记住“${w.hanzi}”的用法。`,
        options: opts,
        answer: correctMeaning,
        explanation_vi: `${w.hanzi}${w.pinyin ? ` (${w.pinyin})` : ''} = ${correctMeaning}.`,
      });
    }
  }

  // 2. 4 Vietnamese -> Chinese Essay Translation Tasks using the user's alibaba words
  const w0 = activeWords[0] || DEFAULT_FALLBACK_WORDS[0];
  const w1 = activeWords[1 % activeWords.length] || DEFAULT_FALLBACK_WORDS[1];
  const w2 = activeWords[2 % activeWords.length] || DEFAULT_FALLBACK_WORDS[2];
  const w3 = activeWords[3 % activeWords.length] || DEFAULT_FALLBACK_WORDS[3];

  const viToZhTasks = [
    {
      id: 'tr_1',
      vietnamese_prompt: `Hôm nay tôi đang ôn tập và sử dụng từ "${w0.meaning_vi || w0.hanzi}" trong công việc hằng ngày.`,
      required_words: [w0.hanzi],
      hint_pinyin: `Jīntiān wǒ zài gōngzuò zhōng yòngdào le ${w0.pinyin || w0.hanzi}.`,
      reference_cn: w0.example_cn || `今天我在工作中使用了${w0.hanzi}。`,
      reference_pinyin: `Jīntiān wǒ zài gōngzuò zhōng shǐyòng le ${w0.pinyin || w0.hanzi}.`,
      grammar_note_vi: `Cấu trúc "在 + địa điểm/ngữ cảnh + động từ" (trong công việc...), nhớ đặt từ "${w0.hanzi}" đúng vị trí tân ngữ.`,
    },
    {
      id: 'tr_2',
      vietnamese_prompt: `Xin vui lòng gửi giúp tôi thông tin mới nhất về "${w1.meaning_vi || w1.hanzi}" trước thứ Sáu nhé.`,
      required_words: [w1.hanzi],
      hint_pinyin: `Qǐng zài xīngqīwǔ zhīqián fā gěi wǒ zuìxīn de ${w1.pinyin || w1.hanzi} xìnxī.`,
      reference_cn: `请在星期五之前发给我最新的${w1.hanzi}信息。`,
      reference_pinyin: `Qǐng zài xīngqīwǔ zhīqián fā gěi wǒ zuìxīn de ${w1.pinyin || w1.hanzi} xìnxī.`,
      grammar_note_vi: 'Cấu trúc thời gian "在 + mốc thời gian + 之前" (trước...) luôn đứng TRƯỚC động từ chính "发给我".',
    },
    {
      id: 'tr_3',
      vietnamese_prompt: `Trước khi quyết định, chúng ta nên kiểm tra kỹ "${w2.meaning_vi || w2.hanzi}" và trao đổi lại với nhau.`,
      required_words: [w2.hanzi],
      hint_pinyin: `Juédìng zhīqián, wǒmen yīnggāi zǐxì jiǎnchá ${w2.pinyin || w2.hanzi}.`,
      reference_cn: `决定之前，我们应该仔细检查${w2.hanzi}再沟通。`,
      reference_pinyin: `Juédìng zhīqián, wǒmen yīnggāi zǐxì jiǎnchá ${w2.pinyin || w2.hanzi} zài gōutōng.`,
      grammar_note_vi: 'Cấu trúc "先 / 应该... 再..." diễn tả trình tự làm việc A trước rồi mới làm việc B.',
    },
    {
      id: 'tr_4',
      vietnamese_prompt: `Nhờ tìm hiểu văn hóa Trung Quốc và luyện tập từ "${w3.meaning_vi || w3.hanzi}", tiếng Trung của tôi ngày càng tiến bộ!`,
      required_words: [w3.hanzi],
      hint_pinyin: `Tōngguò liǎojiě Zhōngguó wénhuà hé liànxí ${w3.pinyin || w3.hanzi}, wǒ de Zhōngwén yuèláiyuè hǎo le!`,
      reference_cn: `通过了解中国文化和练习“${w3.hanzi}”，我的中文越来越好了！`,
      reference_pinyin: `Tōngguò liǎojiě Zhōngguó wénhuà hé liànxí "${w3.pinyin || w3.hanzi}", wǒ de Zhōngwén yuèláiyuè hǎo le!`,
      grammar_note_vi: 'Mẫu câu "通过... (thông qua...) + 越来越 + Tính từ (ngày càng...)" cực tự nhiên trong bài viết HSK 4–5.',
    },
  ];

  // 3. Curated Cultural Reading — exact 1-to-1 match for all 7 cultural topics
  const readingKey = CURATED_OFFLINE_READINGS[topicObj.id]
    ? topicObj.id
    : 'alibaba_hangzhou';

  const baseReading = CURATED_OFFLINE_READINGS[readingKey] || CURATED_OFFLINE_READINGS.unique_china;
  // Combine passage highlighted words with any user words that appear in the passage
  const userHitsInPassage = activeWords
    .map((w) => w.hanzi)
    .filter((h) => baseReading.passage_cn.includes(h));
  const highlightedWords = Array.from(new Set([...userHitsInPassage, ...baseReading.highlighted_words]));

  const culturalReading = {
    ...baseReading,
    highlighted_words: highlightedWords,
  };

  // 4. Ready-to-play Sentence Ordering Puzzles (natural, grammatically valid Chinese phrase chunks)
  const wordOrderTemplates = [
    {
      word: w0,
      tokens: ['今天', '我在', '工作中', '使用了', w0.hanzi],
      target_cn: `今天我在工作中使用了${w0.hanzi}。`,
      target_py: viToZhTasks[0].reference_pinyin,
      meaning_vi: viToZhTasks[0].vietnamese_prompt,
    },
    {
      word: w1,
      tokens: ['请在', '星期五之前', '发给我', '最新的', w1.hanzi, '信息'],
      target_cn: `请在星期五之前发给我最新的${w1.hanzi}信息。`,
      target_py: viToZhTasks[1].reference_pinyin,
      meaning_vi: viToZhTasks[1].vietnamese_prompt,
    },
    {
      word: w2,
      tokens: ['决定之前，', '我们应该', '仔细检查', w2.hanzi, '再沟通'],
      target_cn: `决定之前，我们应该仔细检查${w2.hanzi}再沟通。`,
      target_py: viToZhTasks[2].reference_pinyin,
      meaning_vi: viToZhTasks[2].vietnamese_prompt,
    },
    {
      word: w3,
      tokens: ['通过了解', '中国文化和', '练习', w3.hanzi, '我的中文', '越来越好了'],
      target_cn: `通过了解中国文化和练习${w3.hanzi}，我的中文越来越好了！`,
      target_py: viToZhTasks[3].reference_pinyin,
      meaning_vi: viToZhTasks[3].vietnamese_prompt,
    },
  ];

  const wordOrderPuzzles = wordOrderTemplates.map((tpl, idx) => {
    const tokensAnswer = tpl.tokens.slice();
    return {
      id: `hw_wop_${idx + 1}`,
      target_hanzi: tpl.word.hanzi,
      target_cn: tpl.target_cn,
      target_py: tpl.target_py,
      meaning_vi: tpl.meaning_vi,
      tokens_answer: tokensAnswer,
      tokens_shuffled: shuffleWordOrderTokens(
        tokensAnswer,
        `hw_wop:${topicObj.id}:${idx}:${tpl.word.hanzi}`
      ),
    };
  });

  return {
    id: `hw_offline_${Date.now()}`,
    title: `Bộ Bài Tập Về Nhà — ${topicObj.label} (${difficulty})`,
    topic_label: topicObj.label,
    difficulty,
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
  topic = 'unique_china',
  difficulty = 'HSK 3-4',
} = {}) {
  const normalizedWords = (Array.isArray(words) ? words : [])
    .map(normalizeWordInput)
    .filter(Boolean)
    .slice(0, 12);

  const topicObj = resolveTopic(topic, '');
  const diffLabel = String(difficulty || 'HSK 3-4').trim();
  const prebuiltPack = buildOfflineHomeworkPack({
    wordList: normalizedWords,
    topicObj,
    difficulty: diffLabel,
  });

  return {
    source: 'prebuilt_ready',
    model: 'local-0-token',
    notice: `Bộ bài tập có sẵn chủ đề "${topicObj.label}" (${diffLabel}) đã sẵn sàng làm ngay 0ms!`,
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
  topic = 'unique_china',
  customTopic = '',
  difficulty = 'HSK 3-4',
  settings = {},
} = {}) {
  const normalizedWords = (Array.isArray(words) ? words : [])
    .map(normalizeWordInput)
    .filter(Boolean)
    .slice(0, 12);

  const topicObj = resolveTopic(topic, customTopic);
  const diffLabel = String(difficulty || 'HSK 3-4').trim();
  const offlinePack = buildOfflineHomeworkPack({
    wordList: normalizedWords,
    topicObj,
    difficulty: diffLabel,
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
      notice: 'Đang dùng Bộ Bài Tập Offline 0-Token chuẩn văn hóa (nhập Gemini API Key miễn phí trong ⚙️ Cài đặt để AI sáng tác đề mới vô hạn mỗi ngày).',
      ...offlinePack,
      pack: offlinePack,
    };
  }

  const vocabLines = (normalizedWords.length > 0 ? normalizedWords : DEFAULT_FALLBACK_WORDS)
    .map((w, i) => `${i + 1}. ${w.hanzi}${w.pinyin ? ` (${w.pinyin})` : ''} = ${w.meaning_vi || '?'}`)
    .join('\n');

  const prompt = [
    'Bạn là Giáo sư Tiếng Trung sáng tạo, đang soạn Bộ Bài Tập Về Nhà trọn gói cho học viên Việt Nam (chị Hướng).',
    `CHỦ ĐỀ VĂN HÓA: "${topicObj.label}" (${topicObj.region}) — ${topicObj.description_vi}`,
    `TRÌNH ĐỘ: ${diffLabel}`,
    'TỪ VỰNG SỔ TAY ALIBABA CẦN LỒNG GHÉP:',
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
    const feedback = 'Chị chưa nhập câu dịch tiếng Trung. Hãy thử viết hoặc bấm micro để nói nhé!';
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
    const feedback = 'Câu trả lời hiện chưa có chữ Hán. Chị hãy gõ chữ Hán (Giản thể hoặc Phồn thể, hoặc dùng bàn phím Pinyin / Micro nói tiếng Trung).';
    return {
      source: 'offline_tier1',
      score_10: 1,
      used_required_words: [],
      missing_required_words: reqList,
      natural_cn: rawRef || rawAnswer,
      natural_pinyin: '',
      grammar_feedback_vi: feedback,
      encouragement_vi: 'Thử lại bằng chữ Hán nhé chị Hướng, chị làm được mà!',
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
    feedbackParts.push('Đã tự động nhận diện và chấm chuẩn chữ Phồn thể chị nhập.');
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
      ? 'Xuất sắc quá chị Hướng ơi! Câu dịch rõ ý và đúng trọng tâm từ vựng!'
      : score10 >= 6
        ? 'Rất tốt! Chị đã nắm được khung câu, thử bổ sung thêm từ bắt buộc để đạt 9–10 điểm nhé!'
        : `Cố lên chị ơi! Câu gốc "${vietnamesePrompt || ''}" hơi dài một chút — chị xem câu mẫu bên trên rồi viết lại 1 lần là thuộc ngay!`;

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
 * Grades chị Hướng's Vietnamese->Chinese translation via Gemini with deterministic offline fallback.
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
    'Bạn là giáo viên tiếng Trung bản xứ chấm bài dịch Việt -> Trung cho học viên Việt Nam (chị Hướng). Chấp nhận cả chữ Giản thể lẫn chữ Phồn thể tương đương 100%.',
    `Đề tiếng Việt: "${vietnamesePrompt}"`,
    `Từ bắt buộc nên dùng: ${(requiredWords || []).join(', ') || '(không bắt buộc)'}`,
    `Câu tham khảo: "${normalizedRefCn || referenceCn}"`,
    `Bài dịch của chị Hướng: "${userAnswerCn}"${normalizedUserCn !== String(userAnswerCn || '').trim() ? ` (quy đổi Giản thể: "${normalizedUserCn}")` : ''}`,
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
        ? `Gia sư Offline tìm thấy ${offlineKeyWords.length} từ khóa liên quan trong từ điển/sổ tay alibaba. Hãy bấm vào từng thẻ từ bên dưới để xem chi tiết bộ thủ, lượng từ và ví dụ. Nhập Gemini API Key miễn phí trong ⚙️ Cài đặt để hỏi đáp ngữ pháp & sửa câu tự do!`
        : 'Để hỏi đáp Gia sư AI (giải thích ngữ pháp, phân biệt từ gần nghĩa, sửa bài viết), chị hãy dán Gemini API Key miễn phí trong mục ⚙️ Cài đặt nhé!';
    return {
      source: 'offline_tier1',
      mode: 'ask',
      answer_vi: answerVi,
      summary_cn: offlineKeyWords.map((k) => k.w).join('、'),
      summary_pinyin: offlineKeyWords.map((k) => k.py).filter(Boolean).join(', '),
      examples: [],
      key_words: offlineKeyWords,
      tips_vi: 'Mẹo: Chị có thể bấm trực tiếp vào bất kỳ thẻ từ khóa nào để tra từ điển Hanzii đầy đủ ngay lập tức.',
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
    'Bạn là Gia sư Tiếng Trung tận tâm, giải thích ngắn gọn, dễ hiểu cho học viên Việt Nam (chị Hướng).',
    vocabHint ? `Ngữ cảnh sổ tay alibaba: ${vocabHint}` : '',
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
