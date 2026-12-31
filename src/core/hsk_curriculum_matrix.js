/**
 * Tier 1 (0-Token) — HSK 3.0 Curriculum Matrix & 50 Core HSK 1-2 Radicals
 * Pure ES Module · 0 external dependencies · Browser & Node 20+ compatible.
 *
 * Defines authentic HSK 3.0 level-by-level exercise blueprints (HSK 1 -> 2 -> 3 -> 4 -> 5 -> 6 -> 7-9):
 *  - HSK 1 & 2: `forceShowPinyin: true`, tones & Pinyin, 50 simple high-frequency radicals,
 *    daily core meaning, short S+V+O fill-in-the-blank, 4-6 token Pinyin word order, daily short VI->ZH.
 *  - HSK 3 & 4: `forceShowPinyin: false`, 把/被 & complements, semantic measure words,
 *    conjunction pairs (虽然…但是…, 不但…而且…, 因为…所以…), logical A-B-C word order, workplace/daily complex VI->ZH.
 *  - HSK 5 & 6: `forceShowPinyin: false`, subtle near-synonyms, 4-char idioms (成语) in real context,
 *    authentic 病句 grammar correction, extended passage cloze, natural journalism/business VI->ZH.
 *  - HSK 7-9: `forceShowPinyin: false`, formal written Chinese (书面语), advanced semantic nuance & rhetoric,
 *    idioms & allusions, deep natural VI <-> ZH translation.
 */

export const SIMPLE_HSK12_RADICALS = Object.freeze([
  Object.freeze({
    id: 'rad_01', radical: '人', variants: ['亻'], display: '人 / 亻',
    pinyin: 'rén', han_viet: 'NHÂN',
    meaning_vi: 'con người, hành động của người',
    mnemonic_vi: 'Hai nét tựa đôi chân đang bước; ghép bên trái viết gọn thành bộ nhân đứng 亻.',
    examples: [
      { ch: '你', py: 'nǐ', vi: 'bạn' },
      { ch: '他', py: 'tā', vi: 'anh ấy' },
      { ch: '休', py: 'xiū', vi: 'nghỉ ngơi' },
    ],
  }),
  Object.freeze({
    id: 'rad_02', radical: '口', variants: [], display: '口',
    pinyin: 'kǒu', han_viet: 'KHẨU',
    meaning_vi: 'miệng, ăn uống, lời nói',
    mnemonic_vi: 'Hình vuông mở như khuôn miệng; chữ có bộ 口 thường liên quan tới ăn, uống hoặc nói.',
    examples: [
      { ch: '吃', py: 'chī', vi: 'ăn' },
      { ch: '喝', py: 'hē', vi: 'uống' },
      { ch: '叫', py: 'jiào', vi: 'gọi, tên là' },
    ],
  }),
  Object.freeze({
    id: 'rad_03', radical: '女', variants: [], display: '女',
    pinyin: 'nǚ', han_viet: 'NỮ',
    meaning_vi: 'phụ nữ, người thân nữ, tốt đẹp',
    mnemonic_vi: 'Dáng người phụ nữ duyên dáng; xuất hiện trong các chữ chỉ mẹ, chị, em gái và chữ 好 (tốt).',
    examples: [
      { ch: '妈', py: 'mā', vi: 'mẹ' },
      { ch: '姐', py: 'jiě', vi: 'chị gái' },
      { ch: '好', py: 'hǎo', vi: 'tốt, khỏe' },
    ],
  }),
  Object.freeze({
    id: 'rad_04', radical: '子', variants: [], display: '子',
    pinyin: 'zǐ', han_viet: 'TỬ',
    meaning_vi: 'trẻ nhỏ, con cái, học hỏi',
    mnemonic_vi: 'Hình em bé giơ hai tay; gắn với các chữ về con cái và việc học tập.',
    examples: [
      { ch: '学', py: 'xué', vi: 'học' },
      { ch: '字', py: 'zì', vi: 'chữ viết' },
      { ch: '孩', py: 'hái', vi: 'trẻ con' },
    ],
  }),
  Object.freeze({
    id: 'rad_05', radical: '水', variants: ['氵'], display: '水 / 氵',
    pinyin: 'shuǐ', han_viet: 'THỦY',
    meaning_vi: 'nước, sông hồ, chất lỏng',
    mnemonic_vi: 'Ba chấm thủy 氵 giống ba giọt nước bắn lên; hễ thấy 氵 là nghĩ ngay tới nước hoặc giặt rửa.',
    examples: [
      { ch: '河', py: 'hé', vi: 'dòng sông' },
      { ch: '洗', py: 'xǐ', vi: 'rửa, giặt' },
      { ch: '海', py: 'hǎi', vi: 'biển cả' },
    ],
  }),
  Object.freeze({
    id: 'rad_06', radical: '火', variants: ['灬'], display: '火 / 灬',
    pinyin: 'huǒ', han_viet: 'HỎA',
    meaning_vi: 'ngọn lửa, sức nóng, nấu nướng',
    mnemonic_vi: 'Hình ngọn lửa bập bùng; nằm dưới đáy chữ biến thành bốn chấm hỏa 灬 như bếp than hồng.',
    examples: [
      { ch: '热', py: 'rè', vi: 'nóng' },
      { ch: '灯', py: 'dēng', vi: 'ngọn đèn' },
      { ch: '烧', py: 'shāo', vi: 'đốt, nấu, sốt' },
    ],
  }),
  Object.freeze({
    id: 'rad_07', radical: '木', variants: [], display: '木',
    pinyin: 'mù', han_viet: 'MỘC',
    meaning_vi: 'cây cối, vật dụng bằng gỗ',
    mnemonic_vi: 'Thân cây thẳng với cành lá và rễ tỏa ra; dùng cho cây rừng, bàn ghế, hoa quả.',
    examples: [
      { ch: '树', py: 'shù', vi: 'cái cây' },
      { ch: '桌', py: 'zhuō', vi: 'cái bàn' },
      { ch: '杯', py: 'bēi', vi: 'cái cốc, ly' },
    ],
  }),
  Object.freeze({
    id: 'rad_08', radical: '日', variants: [], display: '日',
    pinyin: 'rì', han_viet: 'NHẬT',
    meaning_vi: 'mặt trời, ánh sáng, thời gian',
    mnemonic_vi: 'Ô cửa sáng đón nắng mặt trời; gặp trong các chữ chỉ ngày, buổi sáng, thời gian và thời tiết.',
    examples: [
      { ch: '明', py: 'míng', vi: 'sáng, ngày mai' },
      { ch: '时', py: 'shí', vi: 'thời gian, giờ' },
      { ch: '早', py: 'zǎo', vi: 'buổi sáng, sớm' },
    ],
  }),
  Object.freeze({
    id: 'rad_09', radical: '月', variants: ['⺼'], display: '月',
    pinyin: 'yuè', han_viet: 'NGUYỆT',
    meaning_vi: 'mặt trăng, tháng hoặc bộ phận cơ thể',
    mnemonic_vi: 'Hình trăng khuyết chỉ tháng/ánh sáng; khi ghép trong từ chỉ cơ thể là biến thể của bộ nhục (thịt).',
    examples: [
      { ch: '期', py: 'qī', vi: 'kỳ hạn, tuần' },
      { ch: '朋', py: 'péng', vi: 'bạn bè' },
      { ch: '肚', py: 'dù', vi: 'cái bụng' },
    ],
  }),
  Object.freeze({
    id: 'rad_10', radical: '山', variants: [], display: '山',
    pinyin: 'shān', han_viet: 'SƠN',
    meaning_vi: 'núi non, địa hình cao',
    mnemonic_vi: 'Ba đỉnh núi nhô cao rõ rệt, cực kỳ dễ nhận ra ở mọi vị trí trong chữ.',
    examples: [
      { ch: '岁', py: 'suì', vi: 'tuổi tác' },
      { ch: '岛', py: 'dǎo', vi: 'hòn đảo' },
      { ch: '峰', py: 'fēng', vi: 'đỉnh núi' },
    ],
  }),
  Object.freeze({
    id: 'rad_11', radical: '田', variants: [], display: '田',
    pinyin: 'tián', han_viet: 'ĐIỀN',
    meaning_vi: 'ruộng đồng, ô khoảnh đất',
    mnemonic_vi: 'Thửa ruộng chia thành bốn ô vuông ngay ngắn.',
    examples: [
      { ch: '男', py: 'nán', vi: 'nam giới (sức lực ngoài đồng)' },
      { ch: '画', py: 'huà', vi: 'vẽ tranh, bức tranh' },
      { ch: '思', py: 'sī', vi: 'suy nghĩ' },
    ],
  }),
  Object.freeze({
    id: 'rad_12', radical: '心', variants: ['忄'], display: '心 / 忄',
    pinyin: 'xīn', han_viet: 'TÂM',
    meaning_vi: 'trái tim, cảm xúc, suy nghĩ',
    mnemonic_vi: 'Nằm dưới là chữ 心, đứng bên trái rút gọn thành tâm đứng 忄; chữ nào có bộ này đều chỉ tâm trạng.',
    examples: [
      { ch: '想', py: 'xiǎng', vi: 'nhớ, nghĩ, muốn' },
      { ch: '忙', py: 'máng', vi: 'bận rộn' },
      { ch: '快', py: 'kuài', vi: 'nhanh, vui vẻ' },
    ],
  }),
  Object.freeze({
    id: 'rad_13', radical: '手', variants: ['扌'], display: '手 / 扌',
    pinyin: 'shǒu', han_viet: 'THỦ',
    meaning_vi: 'bàn tay, động tác cầm nắm',
    mnemonic_vi: 'Đứng bên trái biến thành bộ tài gẩy 扌; hầu hết động từ dùng tay đều mang bộ này.',
    examples: [
      { ch: '打', py: 'dǎ', vi: 'đánh, gọi điện' },
      { ch: '找', py: 'zhǎo', vi: 'tìm kiếm' },
      { ch: '拿', py: 'ná', vi: 'cầm, lấy' },
    ],
  }),
  Object.freeze({
    id: 'rad_14', radical: '言', variants: ['讠'], display: '言 / 讠',
    pinyin: 'yán', han_viet: 'NGÔN',
    meaning_vi: 'lời nói, ngôn ngữ, trao đổi',
    mnemonic_vi: 'Dạng giản thể bên trái viết gọn thành 讠; hễ thấy 讠 là liên quan tới nói, hỏi, đọc, cảm ơn.',
    examples: [
      { ch: '说', py: 'shuō', vi: 'nói' },
      { ch: '请', py: 'qǐng', vi: 'mời, xin vui lòng' },
      { ch: '谢', py: 'xiè', vi: 'cảm ơn' },
    ],
  }),
  Object.freeze({
    id: 'rad_15', radical: '足', variants: ['⻊'], display: '足 / ⻊',
    pinyin: 'zú', han_viet: 'TÚC',
    meaning_vi: 'bàn chân, bước đi, chạy nhảy',
    mnemonic_vi: 'Tượng hình bàn chân bước tới; xuất hiện trong các động tác chạy, nhảy, đá bóng, con đường.',
    examples: [
      { ch: '跑', py: 'pǎo', vi: 'chạy' },
      { ch: '路', py: 'lù', vi: 'con đường' },
      { ch: '跳', py: 'tiào', vi: 'nhảy' },
    ],
  }),
  Object.freeze({
    id: 'rad_16', radical: '目', variants: [], display: '目',
    pinyin: 'mù', han_viet: 'MỤC',
    meaning_vi: 'đôi mắt, nhìn ngắm, giấc ngủ',
    mnemonic_vi: 'Hình con mắt dựng đứng có hai vạch ngang bên trong; dễ phân biệt với 日 (chỉ có một vạch ngang).',
    examples: [
      { ch: '看', py: 'kàn', vi: 'nhìn, xem' },
      { ch: '眼', py: 'yǎn', vi: 'con mắt' },
      { ch: '睡', py: 'shuì', vi: 'ngủ' },
    ],
  }),
  Object.freeze({
    id: 'rad_17', radical: '耳', variants: [], display: '耳',
    pinyin: 'ěr', han_viet: 'NHĨ',
    meaning_vi: 'đôi tai, lắng nghe, thính giác',
    mnemonic_vi: 'Dáng vành tai người; xuất hiện trong các chữ chỉ nghe ngóng, thông minh, liên lạc.',
    examples: [
      { ch: '闻', py: 'wén', vi: 'nghe tin, ngửi' },
      { ch: '聪', py: 'cōng', vi: 'thông minh' },
      { ch: '联', py: 'lián', vi: 'liên hệ' },
    ],
  }),
  Object.freeze({
    id: 'rad_18', radical: '金', variants: ['钅'], display: '金 / 钅',
    pinyin: 'jīn', han_viet: 'KIM',
    meaning_vi: 'kim loại, tiền bạc, đồng hồ',
    mnemonic_vi: 'Ghép bên trái viết gọn thành 钅; liên quan đến tiền xu, chìa khóa, đồng hồ, ngân hàng.',
    examples: [
      { ch: '钱', py: 'qián', vi: 'tiền bạc' },
      { ch: '钟', py: 'zhōng', vi: 'đồng hồ, phút' },
      { ch: '银', py: 'yín', vi: 'bạc, ngân hàng' },
    ],
  }),
  Object.freeze({
    id: 'rad_19', radical: '食', variants: ['饣'], display: '食 / 饣',
    pinyin: 'shí', han_viet: 'THỰC',
    meaning_vi: 'thức ăn, bữa cơm, ăn uống',
    mnemonic_vi: 'Dạng giản thể bên trái là 饣; gặp ngay trong cơm, bánh bao, nhà hàng, đói bụng.',
    examples: [
      { ch: '饭', py: 'fàn', vi: 'cơm, bữa ăn' },
      { ch: '饿', py: 'è', vi: 'đói bụng' },
      { ch: '馆', py: 'guǎn', vi: 'quán ăn, nhà hàng' },
    ],
  }),
  Object.freeze({
    id: 'rad_20', radical: '辶', variants: ['辵'], display: '辶',
    pinyin: 'chuò', han_viet: 'SƯỚC',
    meaning_vi: 'bước đi, con đường, di chuyển',
    mnemonic_vi: 'Nét uốn lượn như chiếc thuyền chở chữ đi xa; gắn với chữ xa, gần, tiến vào, gửi tặng.',
    examples: [
      { ch: '近', py: 'jìn', vi: 'gần' },
      { ch: '远', py: 'yuǎn', vi: 'xa' },
      { ch: '送', py: 'sòng', vi: 'tặng, tiễn, giao' },
    ],
  }),
  Object.freeze({
    id: 'rad_21', radical: '门', variants: ['門'], display: '门',
    pinyin: 'mén', han_viet: 'MÔN',
    meaning_vi: 'cánh cửa, lối vào, không gian phòng',
    mnemonic_vi: 'Hình khung cửa hai cánh mở rộng; chữ bên trong 门 thường nói về hỏi han, căn phòng, khoảng trống.',
    examples: [
      { ch: '问', py: 'wèn', vi: 'hỏi thăm (miệng đặt ở cửa)' },
      { ch: '间', py: 'jiān', vi: 'căn phòng, khoảng giữa' },
      { ch: '闲', py: 'xián', vi: 'nhàn rỗi' },
    ],
  }),
  Object.freeze({
    id: 'rad_22', radical: '车', variants: ['車'], display: '车',
    pinyin: 'chē', han_viet: 'XA',
    meaning_vi: 'xe cộ, phương tiện lăn bánh',
    mnemonic_vi: 'Tượng hình chiếc xe có trục và bánh; gặp trong các chữ chỉ vận chuyển, nhẹ nhàng, xoay chuyển.',
    examples: [
      { ch: '轻', py: 'qīng', vi: 'nhẹ nhàng' },
      { ch: '辆', py: 'liàng', vi: 'lượng từ chiếc xe' },
      { ch: '转', py: 'zhuǎn', vi: 'rẽ, chuyển hướng' },
    ],
  }),
  Object.freeze({
    id: 'rad_23', radical: '马', variants: ['馬'], display: '马',
    pinyin: 'mǎ', han_viet: 'MÃ',
    meaning_vi: 'con ngựa, cưỡi xe, tốc độ',
    mnemonic_vi: 'Dáng chú ngựa đang phi; vừa mang nghĩa cưỡi/lái xe vừa hay làm thành phần mượn âm "ma".',
    examples: [
      { ch: '骑', py: 'qí', vi: 'cưỡi ngựa, đi xe đạp' },
      { ch: '验', py: 'yàn', vi: 'kiểm nghiệm, kinh nghiệm' },
      { ch: '驾', py: 'jià', vi: 'lái xe' },
    ],
  }),
  Object.freeze({
    id: 'rad_24', radical: '鱼', variants: ['魚'], display: '鱼',
    pinyin: 'yú', han_viet: 'NGƯ',
    meaning_vi: 'loài cá, thủy sản tươi sống',
    mnemonic_vi: 'Hình con cá có đầu, vảy thân và đuôi; gặp trong các chữ về hải sản và độ tươi ngon.',
    examples: [
      { ch: '鲜', py: 'xiān', vi: 'tươi ngon' },
      { ch: '鲤', py: 'lǐ', vi: 'cá chép' },
      { ch: '鲸', py: 'jīng', vi: 'cá voi' },
    ],
  }),
  Object.freeze({
    id: 'rad_25', radical: '鸟', variants: ['鳥'], display: '鸟',
    pinyin: 'niǎo', han_viet: 'ĐIỂU',
    meaning_vi: 'loài chim, gia cầm có cánh',
    mnemonic_vi: 'Chú chim nhỏ có chấm mắt ở trên; gặp ngay trong gà, vịt, chim sẻ.',
    examples: [
      { ch: '鸡', py: 'jī', vi: 'con gà' },
      { ch: '鸭', py: 'yā', vi: 'con vịt' },
      { ch: '鹅', py: 'é', vi: 'con ngỗng' },
    ],
  }),
  Object.freeze({
    id: 'rad_26', radical: '雨', variants: [], display: '雨',
    pinyin: 'yǔ', han_viet: 'VŨ',
    meaning_vi: 'mưa gió, tuyết sương, thời tiết',
    mnemonic_vi: 'Bốn giọt mưa rơi dưới đám mây; nằm trên đầu chữ chỉ tuyết, mây, sấm sét, số không.',
    examples: [
      { ch: '雪', py: 'xuě', vi: 'tuyết rơi' },
      { ch: '零', py: 'líng', vi: 'số không' },
      { ch: '雷', py: 'léi', vi: 'tiếng sấm' },
    ],
  }),
  Object.freeze({
    id: 'rad_27', radical: '艹', variants: ['草'], display: '艹',
    pinyin: 'cǎo', han_viet: 'THẢO',
    meaning_vi: 'cỏ cây, hoa lá, rau củ, thảo mộc',
    mnemonic_vi: 'Hai mầm cỏ vươn lên trên đầu chữ; hễ thấy 艹 là nghĩ ngay đến hoa, trà, rau củ hoặc thuốc.',
    examples: [
      { ch: '花', py: 'huā', vi: 'bông hoa, tiêu xài' },
      { ch: '茶', py: 'chá', vi: 'nước trà' },
      { ch: '菜', py: 'cài', vi: 'rau, món ăn' },
    ],
  }),
  Object.freeze({
    id: 'rad_28', radical: '宀', variants: [], display: '宀',
    pinyin: 'mián', han_viet: 'MIÊN',
    meaning_vi: 'mái nhà, gia đình, chốn bình yên',
    mnemonic_vi: 'Mái nhà che chở bên trên; chữ có bộ 宀 thường nói về gia đình, căn phòng, sự an tâm.',
    examples: [
      { ch: '家', py: 'jiā', vi: 'nhà, gia đình' },
      { ch: '安', py: 'ān', vi: 'bình an, an toàn' },
      { ch: '客', py: 'kè', vi: 'khách đến nhà' },
    ],
  }),
  Object.freeze({
    id: 'rad_29', radical: '广', variants: [], display: '广',
    pinyin: 'guǎng', han_viet: 'NGHIỄM',
    meaning_vi: 'mái hiên rộng, cửa tiệm, công trình',
    mnemonic_vi: 'Mái hiên nghiêng che mưa nắng; rất hay gặp trong cửa hàng, giường ngủ, chỗ ngồi.',
    examples: [
      { ch: '店', py: 'diàn', vi: 'cửa hàng, tiệm' },
      { ch: '床', py: 'chuáng', vi: 'cái giường' },
      { ch: '座', py: 'zuò', vi: 'chỗ ngồi, tòa' },
    ],
  }),
  Object.freeze({
    id: 'rad_30', radical: '疒', variants: [], display: '疒',
    pinyin: 'nè', han_viet: 'NẠCH',
    meaning_vi: 'bệnh tật, đau nhức, sức khỏe',
    mnemonic_vi: 'Người tựa trên giường bệnh; chữ mang bộ 疒 luôn liên quan đến ốm đau, mệt mỏi, gầy yếu.',
    examples: [
      { ch: '病', py: 'bìng', vi: 'bị bệnh, căn bệnh' },
      { ch: '疼', py: 'téng', vi: 'đau nhức' },
      { ch: '瘦', py: 'shòu', vi: 'gầy, mảnh mai' },
    ],
  }),
  Object.freeze({
    id: 'rad_31', radical: '土', variants: [], display: '土',
    pinyin: 'tǔ', han_viet: 'THỔ',
    meaning_vi: 'đất đai, nơi chốn, xây dựng',
    mnemonic_vi: 'Chồi cây mọc từ mặt đất; gặp trong các chữ chỉ địa điểm, ngồi xuống, thành phố, bức tường.',
    examples: [
      { ch: '地', py: 'dì', vi: 'mặt đất, nơi chốn' },
      { ch: '坐', py: 'zuò', vi: 'ngồi xuống' },
      { ch: '场', py: 'chǎng', vi: 'quảng trường, sân bãi' },
    ],
  }),
  Object.freeze({
    id: 'rad_32', radical: '王', variants: ['玉'], display: '王 / 玉',
    pinyin: 'yù', han_viet: 'NGỌC / VƯƠNG',
    meaning_vi: 'ngọc quý, đồ trang sức, quả bóng',
    mnemonic_vi: 'Khi đứng bên trái làm bộ thủ là bộ ngọc (bỏ dấu chấm của chữ 玉); gặp trong hiện tại, vui chơi, quả bóng.',
    examples: [
      { ch: '现', py: 'xiàn', vi: 'hiện tại, xuất hiện' },
      { ch: '玩', py: 'wán', vi: 'chơi đùa' },
      { ch: '球', py: 'qiú', vi: 'quả bóng, địa cầu' },
    ],
  }),
  Object.freeze({
    id: 'rad_33', radical: '衣', variants: ['衤'], display: '衣 / 衤',
    pinyin: 'yī', han_viet: 'Y',
    meaning_vi: 'quần áo, trang phục, vải vóc',
    mnemonic_vi: 'Bộ y bên trái có hai chấm nhỏ (衤), khác với bộ thị 礻 chỉ có một chấm.',
    examples: [
      { ch: '裤', py: 'kù', vi: 'cái quần' },
      { ch: '衬', py: 'chèn', vi: 'áo sơ mi' },
      { ch: '被', py: 'bèi', vi: 'cái chăn, bị/được' },
    ],
  }),
  Object.freeze({
    id: 'rad_34', radical: '糸', variants: ['纟'], display: '糸 / 纟',
    pinyin: 'mì', han_viet: 'MỊCH',
    meaning_vi: 'sợi chỉ, dệt may, màu sắc, kết nối',
    mnemonic_vi: 'Hình cuộn chỉ xoắn 纟; liên quan tới màu sắc vải vóc, giấy viết, luyện tập, trao tặng.',
    examples: [
      { ch: '红', py: 'hóng', vi: 'màu đỏ' },
      { ch: '纸', py: 'zhǐ', vi: 'tờ giấy' },
      { ch: '给', py: 'gěi', vi: 'cho, đưa cho' },
    ],
  }),
  Object.freeze({
    id: 'rad_35', radical: '竹', variants: ['⺮'], display: '竹 / ⺮',
    pinyin: 'zhú', han_viet: 'TRÚC',
    meaning_vi: 'tre trúc, văn phòng phẩm, đồ gia dụng',
    mnemonic_vi: 'Hai khóm lá tre ⺮ trên đầu chữ; xưa người ta làm bút, đũa, sáo, thẻ viết từ tre.',
    examples: [
      { ch: '笔', py: 'bǐ', vi: 'cây bút' },
      { ch: '笑', py: 'xiào', vi: 'cười' },
      { ch: '等', py: 'děng', vi: 'chờ đợi' },
    ],
  }),
  Object.freeze({
    id: 'rad_36', radical: '米', variants: [], display: '米',
    pinyin: 'mǐ', han_viet: 'MỄ',
    meaning_vi: 'hạt gạo, lương thực, tinh bột',
    mnemonic_vi: 'Những hạt gạo tỏa quanh thân bông lúa; gặp trong bánh kẹo, cháo, ngũ cốc.',
    examples: [
      { ch: '糖', py: 'táng', vi: 'đường, kẹo ngọt' },
      { ch: '糕', py: 'gāo', vi: 'bánh ngọt' },
      { ch: '粉', py: 'fěn', vi: 'bột, bún miến, màu hồng' },
    ],
  }),
  Object.freeze({
    id: 'rad_37', radical: '禾', variants: [], display: '禾',
    pinyin: 'hé', han_viet: 'HÒA',
    meaning_vi: 'cây lúa, mùa màng, nông nghiệp',
    mnemonic_vi: 'Giống chữ 木 (cây) nhưng thêm nét phẩy trên đầu như bông lúa trĩu hạt.',
    examples: [
      { ch: '和', py: 'hé', vi: 'và, hòa thuận' },
      { ch: '秋', py: 'qiū', vi: 'mùa thu' },
      { ch: '种', py: 'zhǒng', vi: 'chủng loại, gieo trồng' },
    ],
  }),
  Object.freeze({
    id: 'rad_38', radical: '石', variants: [], display: '石',
    pinyin: 'shí', han_viet: 'THẠCH',
    meaning_vi: 'đá tảng, chất cứng, vỡ nứt',
    mnemonic_vi: 'Tảng đá vuông nằm dưới vách núi; dùng cho các chữ nói về đá, bát sứ, nứt vỡ, nghiên cứu.',
    examples: [
      { ch: '碗', py: 'wǎn', vi: 'cái bát' },
      { ch: '破', py: 'pò', vi: 'vỡ, rách' },
      { ch: '研', py: 'yán', vi: 'nghiên cứu' },
    ],
  }),
  Object.freeze({
    id: 'rad_39', radical: '贝', variants: ['貝'], display: '贝',
    pinyin: 'bèi', han_viet: 'BỐI',
    meaning_vi: 'vỏ sò cổ, tiền bạc, mua bán',
    mnemonic_vi: 'Thời xưa dùng vỏ sò làm tiền tệ, nên chữ có bộ 贝 hầu hết đều liên quan tới giá cả và mua bán.',
    examples: [
      { ch: '贵', py: 'guì', vi: 'đắt đỏ, quý giá' },
      { ch: '买', py: 'mǎi', vi: 'mua' },
      { ch: '费', py: 'fèi', vi: 'chi phí, tốn kém' },
    ],
  }),
  Object.freeze({
    id: 'rad_40', radical: '力', variants: [], display: '力',
    pinyin: 'lì', han_viet: 'LỰC',
    meaning_vi: 'sức mạnh, nỗ lực, lao động',
    mnemonic_vi: 'Tượng hình cánh tay gồng cơ bắp hoặc lưỡi cày; gặp trong chữ giúp đỡ, chuyển động, cố gắng.',
    examples: [
      { ch: '动', py: 'dòng', vi: 'vận động, di chuyển' },
      { ch: '助', py: 'zhù', vi: 'giúp đỡ' },
      { ch: '办', py: 'bàn', vi: 'làm việc, giải quyết' },
    ],
  }),
  Object.freeze({
    id: 'rad_41', radical: '刀', variants: ['刂'], display: '刀 / 刂',
    pinyin: 'dāo', han_viet: 'ĐAO',
    meaning_vi: 'con dao, cắt gọt, phân chia',
    mnemonic_vi: 'Đứng bên phải rút gọn thành hai nét thẳng đứng 刂 (bộ đao đứng); gặp trong chia phần, đến nơi, khác biệt.',
    examples: [
      { ch: '分', py: 'fēn', vi: 'phút, chia ra' },
      { ch: '到', py: 'dào', vi: 'đến nơi' },
      { ch: '别', py: 'bié', vi: 'đừng, khác biệt' },
    ],
  }),
  Object.freeze({
    id: 'rad_42', radical: '犬', variants: ['犭'], display: '犬 / 犭',
    pinyin: 'quǎn', han_viet: 'KHUYỂN',
    meaning_vi: 'loài thú, chó mèo, động vật bốn chân',
    mnemonic_vi: 'Đứng bên trái viết thành 犭; nhìn thấy 犭 là nhận ra ngay nhóm thú nuôi như chó, mèo, khỉ.',
    examples: [
      { ch: '狗', py: 'gǒu', vi: 'con chó' },
      { ch: '猫', py: 'māo', vi: 'con mèo' },
      { ch: '猴', py: 'hóu', vi: 'con khỉ' },
    ],
  }),
  Object.freeze({
    id: 'rad_43', radical: '牛', variants: ['牜'], display: '牛 / 牜',
    pinyin: 'niú', han_viet: 'NGƯU',
    meaning_vi: 'trâu bò, đồ vật, đặc điểm nổi bật',
    mnemonic_vi: 'Đầu con bò có hai sừng cong; xuất hiện trong đồ vật, đặc biệt, sữa bò.',
    examples: [
      { ch: '物', py: 'wù', vi: 'đồ vật, sự vật' },
      { ch: '特', py: 'tè', vi: 'đặc biệt' },
      { ch: '奶', py: 'nǎi', vi: 'sữa (đi với 牛 thành 牛奶)' },
    ],
  }),
  Object.freeze({
    id: 'rad_44', radical: '羊', variants: ['⺶'], display: '羊',
    pinyin: 'yáng', han_viet: 'DƯƠNG',
    meaning_vi: 'con dê, vẻ đẹp, điều tốt lành',
    mnemonic_vi: 'Đầu dê hai sừng cân đối; người xưa xem dê là lễ vật quý nên chữ 美 (đẹp) có bộ 羊 ở trên.',
    examples: [
      { ch: '美', py: 'měi', vi: 'đẹp đẽ' },
      { ch: '样', py: 'yàng', vi: 'kiểu dáng, mẫu mã' },
      { ch: '群', py: 'qún', vi: 'đàn, nhóm' },
    ],
  }),
  Object.freeze({
    id: 'rad_45', radical: '虫', variants: [], display: '虫',
    pinyin: 'chóng', han_viet: 'TRÙNG',
    meaning_vi: 'côn trùng, sinh vật nhỏ',
    mnemonic_vi: 'Dáng con sâu uốn mình; gặp trong trứng, ong, bướm, tôm cua.',
    examples: [
      { ch: '蛋', py: 'dàn', vi: 'quả trứng' },
      { ch: '虾', py: 'xiā', vi: 'con tôm' },
      { ch: '蜂', py: 'fēng', vi: 'con ong' },
    ],
  }),
  Object.freeze({
    id: 'rad_46', radical: '风', variants: ['風'], display: '风',
    pinyin: 'fēng', han_viet: 'PHONG',
    meaning_vi: 'gió trời, thời tiết, phong thái',
    mnemonic_vi: 'Cánh buồm căng đón luồng gió thổi qua; gắn với phong cảnh, cơn bão, phong cách.',
    examples: [
      { ch: '风', py: 'fēng', vi: 'cơn gió' },
      { ch: '刮', py: 'guā', vi: 'gió thổi (刮风)' },
      { ch: '飘', py: 'piāo', vi: 'bay phấp phới' },
    ],
  }),
  Object.freeze({
    id: 'rad_47', radical: '见', variants: ['見'], display: '见',
    pinyin: 'jiàn', han_viet: 'KIẾN',
    meaning_vi: 'nhìn thấy, gặp gỡ, nhận thức',
    mnemonic_vi: 'Con mắt đặt trên đôi chân đang tiến tới để nhìn rõ; gặp trong gặp mặt, cảm giác, quan sát.',
    examples: [
      { ch: '见', py: 'jiàn', vi: 'gặp gỡ, thấy' },
      { ch: '觉', py: 'jué', vi: 'cảm thấy' },
      { ch: '观', py: 'guān', vi: 'tham quan, ngắm nhìn' },
    ],
  }),
  Object.freeze({
    id: 'rad_48', radical: '走', variants: [], display: '走',
    pinyin: 'zǒu', han_viet: 'TẨU',
    meaning_vi: 'đi bộ, bước nhanh, đứng dậy',
    mnemonic_vi: 'Người vung tay sải bước trên mặt đất; xuất hiện trong đứng dậy, chạy kịp, siêu thị.',
    examples: [
      { ch: '起', py: 'qǐ', vi: 'thức dậy, bắt đầu' },
      { ch: '赶', py: 'gǎn', vi: 'vội vã, kịp giờ' },
      { ch: '超', py: 'chāo', vi: 'vượt qua, siêu thị' },
    ],
  }),
  Object.freeze({
    id: 'rad_49', radical: '页', variants: ['頁'], display: '页',
    pinyin: 'yè', han_viet: 'HIỆT',
    meaning_vi: 'phần đầu, khuôn mặt, đề mục, trang giấy',
    mnemonic_vi: 'Dáng phần đầu người hoặc một trang sách; xuất hiện trong câu hỏi, màu sắc, thuận lợi.',
    examples: [
      { ch: '题', py: 'tí', vi: 'đề bài, câu hỏi' },
      { ch: '颜', py: 'yán', vi: 'màu sắc' },
      { ch: '顺', py: 'shùn', vi: 'thuận lợi' },
    ],
  }),
  Object.freeze({
    id: 'rad_50', radical: '大', variants: [], display: '大',
    pinyin: 'dà', han_viet: 'ĐẠI',
    meaning_vi: 'to lớn, dáng người dang rộng hai tay',
    mnemonic_vi: 'Hình người dang rộng hai tay và hai chân để tả sự rộng lớn.',
    examples: [
      { ch: '太', py: 'tài', vi: 'quá, lắm' },
      { ch: '天', py: 'tiān', vi: 'bầu trời, ngày' },
      { ch: '夫', py: 'fū', vi: 'người chồng, bác sĩ (大夫)' },
    ],
  }),
]);

const HSK12_EXERCISE_TYPES = Object.freeze([
  Object.freeze({
    id: 'pinyin_tone',
    label_vi: 'Thanh điệu & Pinyin',
    description_vi: 'Nhận diện chuẩn 4 thanh điệu và phiên âm Pinyin cho từ vựng cốt lõi.',
    priority: 1,
  }),
  Object.freeze({
    id: 'simple_radical',
    label_vi: 'Bộ thủ đơn giản dễ nhớ',
    description_vi: 'Làm quen 50 bộ thủ hình tượng thông dụng nhất (人/亻, 口, 水/氵, 木, 日, 心/忄...) gắn với chữ HSK 1-2.',
    priority: 2,
  }),
  Object.freeze({
    id: 'meaning',
    label_vi: 'Ghép nghĩa từ cốt lõi hằng ngày',
    description_vi: 'Nối mặt chữ Hán với nghĩa tiếng Việt tự nhiên trong sinh hoạt hằng ngày.',
    priority: 3,
  }),
  Object.freeze({
    id: 'fill_blank',
    label_vi: 'Điền từ vào câu ngắn S+V+O',
    description_vi: 'Hoàn thiện câu giao tiếp ngắn gọn cấu trúc Chủ ngữ + Động từ + Tân ngữ.',
    priority: 4,
  }),
  Object.freeze({
    id: 'word_order',
    label_vi: 'Sắp xếp câu ngắn 4–6 từ có Pinyin',
    description_vi: 'Ghép 4–6 cụm từ ngắn có kèm Pinyin thành câu hoàn chỉnh chuẩn trật tự tiếng Trung.',
    priority: 5,
  }),
  Object.freeze({
    id: 'vi_to_zh_task',
    label_vi: 'Dịch câu ngắn sinh hoạt tự nhiên',
    description_vi: 'Luyện phản xạ dịch các câu giao tiếp thường ngày từ tiếng Việt sang tiếng Trung.',
    priority: 6,
  }),
]);

const HSK34_EXERCISE_TYPES = Object.freeze([
  Object.freeze({
    id: 'ba_bei_complement',
    label_vi: 'Câu chữ 把 / 被 & Bổ ngữ',
    description_vi: 'Vận dụng thành thạo câu chữ 把, câu bị động 被 và bổ ngữ kết quả/xu hướng.',
    priority: 1,
  }),
  Object.freeze({
    id: 'measure_word',
    label_vi: 'Lượng từ chuẩn theo ngữ nghĩa',
    description_vi: 'Chọn đúng lượng từ tương thích ngữ nghĩa với người, đồ vật, tài liệu và khái niệm.',
    priority: 2,
  }),
  Object.freeze({
    id: 'conjunction_pair',
    label_vi: 'Cặp liên từ ghép vế',
    description_vi: 'Phối hợp chuẩn xác 虽然…但是…, 不但…而且…, 因为…所以…, 只要…就… trong câu phức.',
    priority: 3,
  }),
  Object.freeze({
    id: 'word_order',
    label_vi: 'Sắp xếp câu logic A-B-C',
    description_vi: 'Sắp xếp trật tự trạng ngữ, liên từ và bổ ngữ theo mạch nhân quả logic.',
    priority: 4,
  }),
  Object.freeze({
    id: 'vi_to_zh_task',
    label_vi: 'Dịch câu phức giao tiếp & công sở',
    description_vi: 'Dịch tự nhiên các tình huống trao đổi công việc, kế hoạch và đời sống thường nhật.',
    priority: 5,
  }),
]);

const HSK56_EXERCISE_TYPES = Object.freeze([
  Object.freeze({
    id: 'near_synonym',
    label_vi: 'Phân biệt từ cận nghĩa tinh tế',
    description_vi: 'Nhận diện sắc thái và kết hợp từ của các cặp dễ nhầm (适应/适合, 提高/增加, 反应/反映...).',
    priority: 1,
  }),
  Object.freeze({
    id: 'idiom_context',
    label_vi: 'Thành ngữ 4 chữ (成语) trong ngữ cảnh thật',
    description_vi: 'Đặt đúng thành ngữ thông dụng vào bài viết, giao tiếp công sở và đời sống.',
    priority: 2,
  }),
  Object.freeze({
    id: 'bingju_correction',
    label_vi: 'Sửa câu sai ngữ pháp (病句 chuẩn)',
    description_vi: 'Phát hiện và sửa lỗi thiếu chủ ngữ, lặp nghĩa, sai kết hợp động-tân ngữ chuẩn HSK 5-6.',
    priority: 3,
  }),
  Object.freeze({
    id: 'cloze_passage',
    label_vi: 'Điền từ đoạn văn dài',
    description_vi: 'Đọc mạch văn 2–3 câu liên kết và chọn từ chính xác theo ngữ cảnh toàn đoạn.',
    priority: 4,
  }),
  Object.freeze({
    id: 'vi_to_zh_task',
    label_vi: 'Dịch báo chí & kinh doanh tự nhiên',
    description_vi: 'Diễn đạt mượt mà tin tức kinh tế, đàm phán thương mại và báo cáo công việc.',
    priority: 5,
  }),
]);

const HSK79_EXERCISE_TYPES = Object.freeze([
  Object.freeze({
    id: 'shumianyu',
    label_vi: 'Văn viết & Thư diện ngữ (书面语)',
    description_vi: 'Làm chủ từ vựng trang trọng trong báo cáo, học thuật và văn bản chính thức (鉴于, 亟待, 予以...).',
    priority: 1,
  }),
  Object.freeze({
    id: 'nuance_rhetoric',
    label_vi: 'Sắc thái ngữ nghĩa & Tu từ cao cấp',
    description_vi: 'Phân biệt độ trang trọng, ẩn ý, lập luận và biện pháp tu từ trong diễn ngôn cao cấp.',
    priority: 2,
  }),
  Object.freeze({
    id: 'idiom_allusion',
    label_vi: 'Thành ngữ & Điển tích chuyên sâu',
    description_vi: 'Vận dụng sắc bén thành ngữ bốn chữ và điển tích văn hóa trong nghị luận chuyên sâu.',
    priority: 3,
  }),
  Object.freeze({
    id: 'vi_to_zh_task',
    label_vi: 'Dịch thuật chuyên sâu Việt ⇄ Trung',
    description_vi: 'Chuyển ngữ chuẩn xác, tự nhiên văn bản chuyên ngành kinh tế, chính sách và học thuật.',
    priority: 4,
  }),
]);

const HSK12_MC_ROTATIONS = Object.freeze([
  Object.freeze(['pinyin_tone', 'simple_radical', 'meaning', 'fill_blank', 'vi_to_zh']),
  Object.freeze(['simple_radical', 'meaning', 'pinyin_tone', 'vi_to_zh', 'fill_blank']),
  Object.freeze(['meaning', 'fill_blank', 'simple_radical', 'pinyin_tone', 'vi_to_zh']),
  Object.freeze(['vi_to_zh', 'pinyin_tone', 'fill_blank', 'simple_radical', 'meaning']),
  Object.freeze(['fill_blank', 'simple_radical', 'vi_to_zh', 'meaning', 'pinyin_tone']),
  Object.freeze(['pinyin_tone', 'vi_to_zh', 'meaning', 'simple_radical', 'fill_blank']),
]);

const HSK34_MC_ROTATIONS = Object.freeze([
  Object.freeze(['ba_bei_complement', 'measure_word', 'conjunction_pair', 'fill_blank', 'meaning']),
  Object.freeze(['measure_word', 'conjunction_pair', 'ba_bei_complement', 'vi_to_zh', 'fill_blank']),
  Object.freeze(['conjunction_pair', 'ba_bei_complement', 'meaning', 'measure_word', 'vi_to_zh']),
  Object.freeze(['fill_blank', 'ba_bei_complement', 'measure_word', 'conjunction_pair', 'vi_to_zh']),
  Object.freeze(['meaning', 'conjunction_pair', 'fill_blank', 'ba_bei_complement', 'measure_word']),
  Object.freeze(['vi_to_zh', 'measure_word', 'ba_bei_complement', 'conjunction_pair', 'meaning']),
]);

const HSK56_MC_ROTATIONS = Object.freeze([
  Object.freeze(['near_synonym', 'idiom_context', 'bingju_correction', 'cloze_passage', 'meaning']),
  Object.freeze(['idiom_context', 'bingju_correction', 'near_synonym', 'vi_to_zh', 'cloze_passage']),
  Object.freeze(['bingju_correction', 'cloze_passage', 'idiom_context', 'near_synonym', 'meaning']),
  Object.freeze(['cloze_passage', 'near_synonym', 'bingju_correction', 'idiom_context', 'vi_to_zh']),
  Object.freeze(['near_synonym', 'cloze_passage', 'meaning', 'bingju_correction', 'idiom_context']),
  Object.freeze(['idiom_context', 'near_synonym', 'cloze_passage', 'bingju_correction', 'vi_to_zh']),
]);

const HSK79_MC_ROTATIONS = Object.freeze([
  Object.freeze(['shumianyu', 'nuance_rhetoric', 'idiom_allusion', 'bingju_correction', 'meaning']),
  Object.freeze(['nuance_rhetoric', 'idiom_allusion', 'shumianyu', 'cloze_passage', 'vi_to_zh']),
  Object.freeze(['idiom_allusion', 'shumianyu', 'nuance_rhetoric', 'meaning', 'bingju_correction']),
  Object.freeze(['shumianyu', 'bingju_correction', 'nuance_rhetoric', 'idiom_allusion', 'vi_to_zh']),
  Object.freeze(['nuance_rhetoric', 'shumianyu', 'cloze_passage', 'idiom_allusion', 'meaning']),
  Object.freeze(['idiom_allusion', 'nuance_rhetoric', 'bingju_correction', 'shumianyu', 'vi_to_zh']),
]);

function makeCurriculumEntry({
  level_key,
  band,
  label,
  cefr_approx,
  vocab_target,
  stage_name_vi,
  forceShowPinyin,
  word_order_token_range,
  translation_style,
  recommended_exercise_types,
  mc_type_rotations,
  study_tips_vi,
}) {
  return Object.freeze({
    level_key,
    band,
    label,
    cefr_approx,
    vocab_target,
    stage_name_vi,
    forceShowPinyin,
    force_show_pinyin: forceShowPinyin,
    word_order_token_range: Object.freeze(word_order_token_range),
    translation_style,
    recommended_exercise_types,
    mc_type_rotations,
    study_tips_vi,
  });
}

export const HSK_CURRICULUM_MATRIX = Object.freeze({
  '1': makeCurriculumEntry({
    level_key: '1',
    band: 'hsk1-2',
    label: 'HSK 1',
    cefr_approx: 'A1',
    vocab_target: 500,
    stage_name_vi: 'Nhập môn — Thanh điệu, 50 bộ thủ dễ nhớ & Câu ngắn S+V+O',
    forceShowPinyin: true,
    word_order_token_range: [4, 6],
    translation_style: 'daily_short',
    recommended_exercise_types: HSK12_EXERCISE_TYPES,
    mc_type_rotations: HSK12_MC_ROTATIONS,
    study_tips_vi: 'Luôn đọc to kèm Pinyin để chắc 4 thanh điệu, nhớ mặt chữ qua 50 bộ thủ cơ bản và luyện câu ngắn 4–6 từ.',
  }),
  '2': makeCurriculumEntry({
    level_key: '2',
    band: 'hsk1-2',
    label: 'HSK 2',
    cefr_approx: 'A2',
    vocab_target: 1272,
    stage_name_vi: 'Sơ cấp — Giao tiếp sinh hoạt hằng ngày có Pinyin hỗ trợ',
    forceShowPinyin: true,
    word_order_token_range: [4, 6],
    translation_style: 'daily_short',
    recommended_exercise_types: HSK12_EXERCISE_TYPES,
    mc_type_rotations: HSK12_MC_ROTATIONS,
    study_tips_vi: 'Giữ Pinyin rõ trên đề bài để phản xạ nghe–đọc nhanh, mở rộng vốn từ sinh hoạt và sắp xếp câu ngắn chuẩn trật tự.',
  }),
  '1-2': makeCurriculumEntry({
    level_key: '1-2',
    band: 'hsk1-2',
    label: 'HSK 1-2',
    cefr_approx: 'A1–A2',
    vocab_target: 1272,
    stage_name_vi: 'Sơ cấp nền tảng — Thanh điệu, Bộ thủ cơ bản & Giao tiếp hằng ngày',
    forceShowPinyin: true,
    word_order_token_range: [4, 6],
    translation_style: 'daily_short',
    recommended_exercise_types: HSK12_EXERCISE_TYPES,
    mc_type_rotations: HSK12_MC_ROTATIONS,
    study_tips_vi: 'Bật sẵn Pinyin trên toàn bộ bài tập, tập trung phân biệt thanh điệu, 50 bộ thủ dễ nhớ và đặt câu ngắn S+V+O.',
  }),
  '3': makeCurriculumEntry({
    level_key: '3',
    band: 'hsk3-4',
    label: 'HSK 3',
    cefr_approx: 'B1-',
    vocab_target: 2245,
    stage_name_vi: 'Trung cấp khởi đầu — Thoát Pinyin, Câu 把/被 & Liên từ cơ bản',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'workplace_complex',
    recommended_exercise_types: HSK34_EXERCISE_TYPES,
    mc_type_rotations: HSK34_MC_ROTATIONS,
    study_tips_vi: 'Bắt đầu đọc trực tiếp chữ Hán không cần Pinyin, nắm chắc lượng từ ngữ nghĩa và câu chữ 把/被.',
  }),
  '4': makeCurriculumEntry({
    level_key: '4',
    band: 'hsk3-4',
    label: 'HSK 4',
    cefr_approx: 'B1–B2',
    vocab_target: 3245,
    stage_name_vi: 'Trung cấp vững vàng — Bổ ngữ, Cặp liên từ & Giao tiếp công sở',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'workplace_complex',
    recommended_exercise_types: HSK34_EXERCISE_TYPES,
    mc_type_rotations: HSK34_MC_ROTATIONS,
    study_tips_vi: 'Luyện kết nối hai vế câu bằng cặp liên từ logic, sắp xếp trật tự A-B-C và dịch tự nhiên ngữ cảnh công sở.',
  }),
  '3-4': makeCurriculumEntry({
    level_key: '3-4',
    band: 'hsk3-4',
    label: 'HSK 3-4',
    cefr_approx: 'B1–B2',
    vocab_target: 3245,
    stage_name_vi: 'Trung cấp — Câu 把/被, Lượng từ ngữ nghĩa, Liên từ & Câu phức',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'workplace_complex',
    recommended_exercise_types: HSK34_EXERCISE_TYPES,
    mc_type_rotations: HSK34_MC_ROTATIONS,
    study_tips_vi: 'Ưu tiên đọc mặt chữ Hán trực tiếp, tập trung chắc cấu trúc 把/被, bổ ngữ và cặp liên từ trong hội thoại thực tế.',
  }),
  '5': makeCurriculumEntry({
    level_key: '5',
    band: 'hsk5-6',
    label: 'HSK 5',
    cefr_approx: 'B2+',
    vocab_target: 4316,
    stage_name_vi: 'Trung cao cấp — Từ cận nghĩa, Thành ngữ 4 chữ & Đọc hiểu đoạn văn',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'news_business',
    recommended_exercise_types: HSK56_EXERCISE_TYPES,
    mc_type_rotations: HSK56_MC_ROTATIONS,
    study_tips_vi: 'Phân biệt kỹ sắc thái cặp từ cận nghĩa, dùng thành ngữ 4 chữ đúng hoàn cảnh và tập đọc nhanh đoạn văn dài.',
  }),
  '6': makeCurriculumEntry({
    level_key: '6',
    band: 'hsk5-6',
    label: 'HSK 6',
    cefr_approx: 'C1',
    vocab_target: 5456,
    stage_name_vi: 'Cao cấp — Sửa 病句 chuẩn, Thành ngữ & Dịch báo chí – kinh doanh',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'news_business',
    recommended_exercise_types: HSK56_EXERCISE_TYPES,
    mc_type_rotations: HSK56_MC_ROTATIONS,
    study_tips_vi: 'Rèn mắt bắt nhanh lỗi ngữ pháp 病句 (thiếu chủ ngữ, lặp ý, sai kết hợp từ) và dịch mượt văn phong báo chí – kinh doanh.',
  }),
  '5-6': makeCurriculumEntry({
    level_key: '5-6',
    band: 'hsk5-6',
    label: 'HSK 5-6',
    cefr_approx: 'B2+–C1',
    vocab_target: 5456,
    stage_name_vi: 'Cao cấp — Cận nghĩa tinh tế, Thành ngữ, 病句 & Báo chí – Kinh doanh',
    forceShowPinyin: false,
    word_order_token_range: [5, 7],
    translation_style: 'news_business',
    recommended_exercise_types: HSK56_EXERCISE_TYPES,
    mc_type_rotations: HSK56_MC_ROTATIONS,
    study_tips_vi: 'Kết hợp phân biệt từ cận nghĩa, sửa lỗi câu 病句 và luyện điền từ đoạn văn dài không dùng Pinyin.',
  }),
  '7-9': makeCurriculumEntry({
    level_key: '7-9',
    band: 'hsk7-9',
    label: 'HSK 7-9',
    cefr_approx: 'C2',
    vocab_target: 11092,
    stage_name_vi: 'Chuyên sâu — Văn viết 书面语, Tu từ, Điển tích & Dịch thuật cao cấp',
    forceShowPinyin: false,
    word_order_token_range: [5, 8],
    translation_style: 'formal_advanced',
    recommended_exercise_types: HSK79_EXERCISE_TYPES,
    mc_type_rotations: HSK79_MC_ROTATIONS,
    study_tips_vi: 'Tập trung trau chuốt từ ngữ văn viết 书面语, sắc thái tu từ và diễn đạt tự nhiên khi dịch tài liệu chuyên sâu.',
  }),
});

/**
 * Resolves any HSK level string (e.g., "1", "HSK 1", "HSK 2", "HSK 1-2", "HSK 3-4",
 * "HSK 5", "HSK 6", "HSK 7-9", "Kinh doanh & Công sở") into its HSK 3.0 curriculum spec.
 */
export function getCurriculumForLevel(levelStr = 'HSK 3-4') {
  const raw = String(levelStr ?? '').trim();
  if (!raw) return HSK_CURRICULUM_MATRIX['3-4'];

  const low = raw.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ');

  if (/kinh\s*doanh|công\s*sở|cong\s*so|thương\s*mại|thuong\s*mai|alibaba|b2b/.test(low)) {
    return HSK_CURRICULUM_MATRIX['5-6'];
  }

  const exactMatch = low.match(/^(?:hsk\s*)?(1-2|3-4|5-6|7-9|[1-6])$/);
  if (exactMatch && HSK_CURRICULUM_MATRIX[exactMatch[1]]) {
    return HSK_CURRICULUM_MATRIX[exactMatch[1]];
  }

  if (/\b(?:7|8|9|7-9)\b/.test(low)) return HSK_CURRICULUM_MATRIX['7-9'];
  if (/\b5-6\b/.test(low)) return HSK_CURRICULUM_MATRIX['5-6'];
  if (/\b6\b/.test(low)) return HSK_CURRICULUM_MATRIX['6'];
  if (/\b5\b/.test(low)) return HSK_CURRICULUM_MATRIX['5'];
  if (/\b3-4\b/.test(low)) return HSK_CURRICULUM_MATRIX['3-4'];
  if (/\b4\b/.test(low)) return HSK_CURRICULUM_MATRIX['4'];
  if (/\b3\b/.test(low)) return HSK_CURRICULUM_MATRIX['3'];
  if (/\b1-2\b/.test(low)) return HSK_CURRICULUM_MATRIX['1-2'];
  if (/\b2\b/.test(low)) return HSK_CURRICULUM_MATRIX['2'];
  if (/\b1\b/.test(low)) return HSK_CURRICULUM_MATRIX['1'];

  return HSK_CURRICULUM_MATRIX['3-4'];
}
