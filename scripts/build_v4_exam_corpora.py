#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build HanCidian v4.0.0 HSK 3.0 Exam Corpora (Levels 4, 5, 6).

Generates deterministic, audited, Reading & Writing-only JSON corpora:
  - data/exams/hsk4_order_corpus.json   (>= 120 3-sentence A-B-C ordering items, balanced 6 permutations)
  - data/exams/hsk5_corpus.json         (Cloze + Gist + Deep Reading + Writing-80 + Writing-Order)
  - data/exams/hsk6_corpus.json         (Bingju 8 families + Clean + Phrase Cloze + 5-Gap + Deep Reading + Suoxie)

Pure Python 3.12 stdlib (0 external pip dependencies).
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXAMS_DIR = ROOT / "data" / "exams"
PERMS_6 = ("ABC", "ACB", "BAC", "BCA", "CAB", "CBA")
BINGJU_FAMILIES = (
    "搭配不当",
    "语序不当",
    "成分残缺",
    "成分赘余",
    "结构混乱",
    "表意不明",
    "不合逻辑",
    "关联词误用",
)
RAW_PINYIN_RE = re.compile(r"\(([a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ\s]{1,24})\)", re.IGNORECASE)
HANZI_RE = re.compile(r"[\u4e00-\u9fff]")

# --- Embedded: part_hsk4_order_a.py ---
# HSK 4 Ordering Corpus Part A: 65 items (H4O-001 .. H4O-065)
# Format: (id, topic, A, B, C, answer, explanation_vi)

HSK4_ORDER_A = [
    ("H4O-001", "Học tập",
     "不过，只要每天坚持练习半小时，几个月后就会看到明显进步。",
     "很多刚开始学汉语的人，常常觉得声调和汉字很难记住。",
     "因此，学外语最重要的是耐心，而不是一时的热情。",
     "BAC",
     "Câu B nêu thực trạng của người mới học; câu A dùng '不过' chuyển hướng đưa giải pháp; câu C dùng '因此' đúc kết bài học."),
    ("H4O-002", "Sức khỏe",
     "长期熬夜不仅会让白天精神变差，还会降低身体的抵抗力。",
     "医生建议成年人每晚尽量在十一点之前入睡。",
     "为了保持健康，我们应该养成规律作息的好习惯。",
     "ABC",
     "Câu A nêu tác hại của thức khuya; câu B dẫn lời khuyên của bác sĩ; câu C tổng kết lời khuyên giữ thói quen sinh hoạt điều độ."),
    ("H4O-003", "Du lịch",
     "所以我们提前两周就在网上订好了车票和旅馆。",
     "今年国庆节假期，我和几位大学同学打算去桂林看山水。",
     "听说那里的风景非常迷人，节假日游客总是特别多。",
     "BCA",
     "Câu B giới thiệu kế hoạch đi Quế Lâm; câu C giải thích lý do đông khách; câu A dùng '所以' nêu hành động đặt vé sớm."),
    ("H4O-004", "Công sở",
     "最后，大家一致同意把新产品的发布时间推迟到下个月。",
     "今天的项目讨论会持续了整整两个小时。",
     "会上，市场部和技术部就用户反馈进行了深入交流。",
     "BCA",
     "Câu B mở đầu bằng bối cảnh cuộc họp; câu C mô tả nội dung trao đổi trong họp ('会上'); câu A dùng '最后' chốt kết quả."),
    ("H4O-005", "Thói quen đọc sách",
     "哪怕工作再忙，她每天睡前也要翻看十几页散文。",
     "久而久之，她的写作能力和表达水平都有了很大提高。",
     "小李从小就非常喜欢阅读各类文学作品。",
     "CAB",
     "Câu C giới thiệu sở thích đọc sách từ nhỏ của Tiểu Lý; câu A cụ thể hóa thói quen hằng ngày; câu B dùng '久而久之' nêu kết quả lâu dài."),
    ("H4O-006", "Ẩm thực",
     "其实，只要掌握好火候和调味比例，在家也能做出地道味道。",
     "很多人以为川菜做起来步骤繁琐，只适合在饭店里点。",
     "周末有空时，不妨买些新鲜食材自己动手试一试。",
     "BAC",
     "Câu B nêu suy nghĩ phổ biến sai lầm về món Tứ Xuyên; câu A dùng '其实' phản bác; câu C gợi ý tự nấu cuối tuần."),
    ("H4O-007", "Giao thông",
     "相比之下，乘坐地铁既准时又环保，越来越受上班族欢迎。",
     "现在不少大城市早晚高峰期路面交通都非常拥堵。",
     "开车上下班不仅费时间，找停车位也是一件麻烦事。",
     "BCA",
     "Câu B nêu thực trạng tắc đường giờ cao điểm; câu C phân tích bất tiện khi lái ô tô; câu A dùng '相比之下' so sánh ưu điểm tàu điện ngầm."),
    ("H4O-008", "Tình bạn",
     "真正的朋友不是每天说好听话的人，而是在你困难时伸出援手的人。",
     "虽然平时各自工作忙碌，联系不如从前频繁。",
     "但只要一方遇到麻烦，另一方总会第一时间赶来帮忙。",
     "ABC",
     "Câu A nêu định nghĩa tình bạn thực sự; câu B và C dùng cặp '虽然…但…' diễn giải biểu hiện cụ thể."),
    ("H4O-009", "Mua sắm",
     "结果买回来放了半年，一次也没穿过。",
     "去年双十一打折时，我一时冲动买了一件很贵的风衣。",
     "从那以后，我网购前都会先问自己是不是真的需要。",
     "BAC",
     "Câu B kể sự việc mua áo theo cảm hứng; câu A dùng '结果' nêu hậu quả bỏ xó; câu C dùng '从那以后' rút ra thay đổi."),
    ("H4O-010", "Môi trường",
     "只要每个家庭都少用一次性塑料袋，就能减少大量垃圾。",
     "保护环境其实并不遥远，它就藏在我们的日常小事中。",
     "出门买菜时随手带一个布袋，既方便又实用。",
     "BAC",
     "Câu B nêu luận điểm chung về bảo vệ môi trường từ việc nhỏ; câu A đưa ví dụ giảm túi nhựa; câu C gợi ý hành động mang túi vải."),
    ("H4O-011", "Thời tiết",
     "出门前最好随身带把雨伞，顺便多穿一件薄外套。",
     "天气预报说，今天下午局部地区可能会有雷阵雨。",
     "而且傍晚气温会明显下降，比中午凉快好几度。",
     "BCA",
     "Câu B dẫn dự báo thời tiết có mưa dông; câu C dùng '而且' bổ sung nhiệt độ giảm; câu A đưa lời khuyên mang ô và áo khoác."),
    ("H4O-012", "Quản lý thời gian",
     "先把最重要、最紧急的任务列出来，按顺序逐一完成。",
     "面对一堆待办事项时，许多人往往不知道该从哪里下手。",
     "这样不仅能提高办事效率，还能大大减轻心理压力。",
     "BAC",
     "Câu B nêu vấn đề lúng túng khi nhiều việc; câu A đưa phương pháp sắp xếp ưu tiên; câu C dùng '这样' chỉ hiệu quả của phương pháp đó."),
    ("H4O-013", "Thể thao",
     "起初我跑完一公里就气喘吁吁，差点想放弃。",
     "半年前，为了增强体质，我开始每天早晨绕着公园慢跑。",
     "现在我已经能轻松跑完五公里，整个人精神多了。",
     "BAC",
     "Câu B nêu thời điểm bắt đầu chạy bộ nửa năm trước; câu A dùng '起初' kể khó khăn ban đầu; câu C dùng '现在' nêu thành quả hiện tại."),
    ("H4O-014", "Công nghệ",
     "然而，过度依赖手机导航也让不少人逐渐失去了看地图认路的能力。",
     "智能手机里的地图软件确实给我们的出行带来了极大便利。",
     "偶尔放下手机，靠路标自己辨认方向也挺有意思。",
     "BAC",
     "Câu B khẳng định tiện ích của ứng dụng bản đồ; câu A dùng '然而' chuyển sang mặt trái; câu C đưa đề xuất cân bằng."),
    ("H4O-015", "Gia đình",
     "哪怕只是通个十分钟的电话，聊聊家常，他们也会非常开心。",
     "父母年纪大了，最在乎的往往不是儿女买多贵的礼物。",
     "他们真正盼望的，其实是孩子们常回家看看或常联系。",
     "BCA",
     "Câu B nêu điều cha mẹ không quá đặt nặng; câu C nối tiếp bằng điều họ thực sự mong đợi; câu A cụ thể hóa bằng cuộc gọi ngắn."),
    ("H4O-016", "Giáo dục",
     "比起一味批评错误，适当的鼓励更能激发孩子的学习兴趣。",
     "每个孩子的性格和接受能力都不尽相同。",
     "因此，家长和老师在辅导功课时要学会因材施教。",
     "BCA",
     "Câu B nêu tiền đề mỗi trẻ có đặc điểm riêng; câu C dùng '因此' suy ra cần dạy phù hợp từng em; câu A bổ sung nguyên tắc khích lệ."),
    ("H4O-017", "Văn hóa trà",
     "喝茶不仅能解渴提神，还能让人在忙碌中静下心来。",
     "在中国，茶文化有着几千年的悠久历史。",
     "招待客人时，主人通常会先沏上一壶热茶表示欢迎。",
     "BCA",
     "Câu B giới thiệu khái quát lịch sử văn hóa trà; câu C nêu phong tục pha trà đãi khách; câu A tổng kết lợi ích tinh thần của uống trà."),
    ("H4O-018", "Phỏng vấn",
     "另外，提前了解应聘公司的业务和发展方向也十分必要。",
     "参加面试时，除了准备好简历和自我介绍，穿着得体同样重要。",
     "做好这些准备，你在面试官面前自然会更加自信从容。",
     "BAC",
     "Câu B nêu các yếu tố cơ bản khi phỏng vấn; câu A dùng '另外' bổ sung việc tìm hiểu công ty; câu C dùng '这些准备' gom cả hai ý."),
    ("H4O-019", "Âm nhạc",
     "轻柔的旋律往往能帮助紧绷的神经慢慢放松下来。",
     "每当工作压力太大或者心情烦躁时，我都会戴上耳机听会儿钢琴曲。",
     "听完几首曲子再重新投入工作，思路常常会清晰许多。",
     "BAC",
     "Câu B nêu thói quen nghe nhạc piano khi căng thẳng; câu A giải thích tác dụng của giai điệu; câu C nêu hiệu quả sau khi nghe xong."),
    ("H4O-020", "Kinh nghiệm sống",
     "其实，每一次失败都是一次宝贵的经验积累。",
     "生活中很少有人能一帆风顺，遇到挫折是非常正常的事。",
     "只要认真总结原因，下次就能少走很多弯路。",
     "BAC",
     "Câu B nêu quy luật cuộc sống ai cũng gặp trắc trở; câu A dùng '其实' nhìn nhận tích cực về thất bại; câu C nêu cách rút kinh nghiệm."),
    ("H4O-021", "Thuê nhà",
     "虽然房租稍微高了一点，但每天上班能省下近一个小时。",
     "小王刚换了新工作，决定在公司附近的地铁站旁租一套小公寓。",
     "算下来，用这点差价换取充足的休息时间还是很划算的。",
     "BAC",
     "Câu B nêu quyết định thuê căn hộ gần công ty; câu A dùng '虽然…但…' cân nhắc tiền thuê và thời gian; câu C chốt lại là rất đáng."),
    ("H4O-022", "Nấu ăn",
     "切菜之前一定要把砧板和刀具冲洗干净。",
     "做饭时讲究卫生，既是对自己负责，也是对家人健康负责。",
     "生熟食物最好分开处理，避免产生交叉污染。",
     "BAC",
     "Câu B nêu nguyên tắc chung về vệ sinh bếp núc; câu A nêu bước cụ thể trước khi thái; câu C bổ sung lưu ý tách đồ sống chín."),
    ("H4O-023", "Kỳ thi",
     "考试前一天晚上不要临时熬夜刷题，那样反而容易影响发挥。",
     "复习备考应该把功夫花在平时，每天稳扎稳打。",
     "保持头脑清醒和心态平稳，才能在考场上发挥出真实水平。",
     "BAC",
     "Câu B nêu nguyên tắc ôn thi đều đặn hằng ngày; câu A khuyên tránh thức khuya sát ngày thi; câu C chốt điều kiện để làm bài tốt."),
    ("H4O-024", "Giao tiếp",
     "如果只顾着自己滔滔不绝，很容易让对方觉得不被尊重。",
     "良好的沟通不仅需要清楚地表达观点，更需要学会耐心倾听。",
     "先听懂别人的意思，再给出真诚回应，谈话气氛自然融洽。",
     "BAC",
     "Câu B nêu hai mặt của giao tiếp tốt; câu A giả định phản diện nếu chỉ biết nói; câu C chốt cách lắng nghe và phản hồi đúng."),
    ("H4O-025", "Đọc báo",
     "但是，网上信息真假难辨，有些标题纯粹是为了吸引眼球。",
     "如今通过手机阅读新闻，几秒钟就能了解世界各地的大事。",
     "我们在转发消息之前，最好先核实一下来源是否可靠。",
     "BAC",
     "Câu B nêu sự tiện lợi của tin tức trên điện thoại; câu A dùng '但是' cảnh báo tin giả; câu C nêu hành động kiểm chứng trước khi chia sẻ."),
    ("H4O-026", "Thú cưng",
     "它每天都要外出散步，生病了还得带去宠物医院看病。",
     "养一只小狗虽然能给生活增添许多乐趣，但也意味着一份责任。",
     "决定领养之前，一定要先确认自己有足够的时间和精力。",
     "BAC",
     "Câu B nêu niềm vui đi kèm trách nhiệm khi nuôi chó; câu A liệt kê việc chăm sóc cụ thể; câu C khuyên cân nhắc trước khi nhận nuôi."),
    ("H4O-027", "Tiết kiệm",
     "养成每月记账的习惯，能帮你清楚地看到钱都花在了哪里。",
     "不少年轻人明明工资不低，到了月底却总是所剩无几。",
     "找出那些不必要的开支后，存钱自然就变得容易多了。",
     "BAC",
     "Câu B nêu thực trạng cuối tháng hết tiền; câu A đề xuất thói quen ghi chép chi tiêu; câu C nêu kết quả sau khi lọc khoản chi thừa."),
    ("H4O-028", "Bảo tàng",
     "站在那些历经沧桑的文物面前，仿佛能听见古人的故事。",
     "每次去一座陌生的城市旅行，我最喜欢逛的地方就是当地博物馆。",
     "短短两三个小时，就能对这座城市的历史脉络有大致了解。",
     "BAC",
     "Câu B nêu sở thích thăm bảo tàng khi đến thành phố mới; câu A miêu tả cảm xúc trước cổ vật; câu C tóm lược lợi ích nắm bắt lịch sử."),
    ("H4O-029", "Làm việc nhóm",
     "大家分工明确，有人负责收集资料，有人负责整理数据和做图表。",
     "这次年度报告篇幅很长，靠一个人根本无法按时完成。",
     "多亏全组齐心协力，我们比预定日期提前两天交了稿。",
     "BAC",
     "Câu B nêu khối lượng báo cáo quá lớn cho 1 người; câu A mô tả phân công rõ ràng; câu C dùng '多亏' nêu kết quả hoàn thành sớm."),
    ("H4O-030", "Cà phê & Trà",
     "不过下午四点以后我就不敢喝了，免得晚上翻来覆去睡不着。",
     "每天早晨到办公室，泡一杯热咖啡是我开启工作的固定仪式。",
     "到了傍晚，改喝一杯温和的菊花茶会更舒服。",
     "BAC",
     "Câu B kể thói quen uống cà phê buổi sáng; câu A dùng '不过' giới hạn giờ uống chiều; câu C chuyển sang uống trà hoa cúc buổi tối."),
    ("H4O-031", "Học nấu bánh",
     "第一次烤出来的饼干边缘有点焦，味道也偏甜。",
     "上周末，我照着食谱在家学做黄油曲奇。",
     "后来我调低了烤箱温度并减少糖量，第二炉终于香脆可口。",
     "BAC",
     "Câu B mở đầu chuyện học làm bánh quy cuối tuần; câu A kể thất bại mẻ đầu; câu C dùng '后来' kể điều chỉnh thành công mẻ hai."),
    ("H4O-032", "Ngôn ngữ địa phương",
     "同一句话，在北方和南方的读音甚至用词都可能大不相同。",
     "中国地域辽阔，各地形成了丰富多彩的方言。",
     "好在如今普通话非常普及，无论走到哪里交流都很顺畅。",
     "BAC",
     "Câu B nêu nguyên nhân địa lý tạo ra nhiều phương ngữ; câu A ví dụ sự khác biệt Bắc-Nam; câu C dùng '好在' chuyển sang vai trò tiếng phổ thông."),
    ("H4O-033", "Thư viện",
     "周围的人都在专注看书或写笔记，谁也不好意思低头玩手机。",
     "比起在宿舍复习，我更喜欢去学校的图书馆自习。",
     "那种安静而浓厚的学习氛围，总能让我很快静下心来。",
     "BAC",
     "Câu B nêu lựa chọn thích học ở thư viện hơn ký túc xá; câu A mô tả cảnh mọi người tập trung; câu C dùng '那种…氛围' giải thích lý do."),
    ("H4O-034", "Mùa xuân",
     "公园里的樱花和桃花竞相开放，吸引了很多市民前来拍照。",
     "进入三月以后，天气渐渐暖和起来，春天的脚步越来越近了。",
     "周末约上三五好友去郊外踏青，真是一大乐事。",
     "BAC",
     "Câu B mở đầu bằng tiết trời tháng Ba ấm dần; câu A miêu tả hoa nở trong công viên; câu C gợi ý đi dã ngoại cuối tuần."),
    ("H4O-035", "Chuyển phát nhanh",
     "只要在手机上输进单号，就能实时查看包裹已经到了哪一站。",
     "如今的快递服务不仅速度越来越快，物流信息也十分透明。",
     "哪怕买的是外省特产，通常两三天就能送到家门口。",
     "BAC",
     "Câu B nêu hai ưu điểm tốc độ và minh bạch của chuyển phát; câu A giải thích tính minh bạch; câu C minh họa tốc độ giao hàng nhanh."),
    ("H4O-036", "Thái độ sống",
     "心态积极的人，即使身处逆境也能看到希望的微光。",
     "同样的半杯水，悲观的人看到的是空了一半，乐观的人看到的却是满了一半。",
     "很多时候，决定我们幸福感的不是事情本身，而是看待事情的角度。",
     "BAC",
     "Câu B nêu phép ẩn dụ nửa cốc nước; câu A mở rộng sang người lạc quan trong nghịch cảnh; câu C đúc kết triết lý về góc nhìn."),
    ("H4O-037", "Bảo vệ mắt",
     "每隔四十分钟就应该离开座位，向窗外远处眺望几分钟。",
     "现代人每天盯着电脑和手机屏幕的时间实在太长了。",
     "平时也可以多做做眼保健操，缓解眼睛干涩和疲劳。",
     "BAC",
     "Câu B nêu thực trạng nhìn màn hình quá lâu; câu A đưa biện pháp nhìn xa mỗi 40 phút; câu C dùng '也' bổ sung bài tập mắt."),
    ("H4O-038", "Chụp ảnh",
     "翻看多年前的老照片，当时的欢声笑语仿佛就在昨天。",
     "拍照最大的意义，并不在于构图有多专业、器材有多昂贵。",
     "而在于替我们把转瞬即逝的美好瞬间长久地珍藏下来。",
     "BCA",
     "Câu B và C dùng cặp '并不在于…而在于…' định nghĩa ý nghĩa chụp ảnh; câu A minh họa cảm xúc khi xem lại ảnh cũ."),
    ("H4O-039", "Cân bằng công việc",
     "工作固然重要，但绝不应该成为生活的全部。",
     "如果长期连轴转不懂得休息，人的创造力反而会越来越低。",
     "学会在下班后彻底放松，第二天才能以更好的状态迎接挑战。",
     "ABC",
     "Câu A nêu quan điểm cốt lõi; câu B phân tích tác hại khi làm việc liên tục không nghỉ; câu C chốt lợi ích của nghỉ ngơi hợp lý."),
    ("H4O-040", "Tình nguyện viên",
     "虽然一整天站下来双腿发酸，但看到游客满意的笑容，我觉得特别充实。",
     "上个月，我报名参加了国际马拉松比赛的志愿服务工作。",
     "我的主要任务是在补给站为参赛选手递水和指引路线。",
     "BCA",
     "Câu B giới thiệu việc đăng ký làm tình nguyện viên; câu C mô tả nhiệm vụ cụ thể; câu A dùng '虽然…但…' nêu cảm nhận cuối ngày."),
    ("H4O-041", "Học lái xe",
     "教练反复叮嘱我们，上路开车安全第一，千万不能图快。",
     "这个暑假我终于拿到了盼望已久的驾驶证。",
     "拿到本以后，我打算先请有经验的朋友陪我在车少的路段多练练。",
     "BAC",
     "Câu B báo tin mới lấy được bằng lái; câu A dẫn lời nhắc an toàn của thầy dạy; câu C nêu kế hoạch tập lái thực tế an toàn."),
    ("H4O-042", "Di sản văn hóa",
     "许多年轻设计师开始把刺绣、剪纸等传统元素融入现代服饰中。",
     "传统手工艺要想焕发新的生命力，不能只停留在博物馆的展柜里。",
     "这种古今结合的创新做法，让越来越多年轻人爱上了传统文化。",
     "BAC",
     "Câu B nêu yêu cầu đổi mới để thủ công truyền thống sống tiếp; câu A đưa ví dụ nhà thiết kế trẻ; câu C dùng '这种' tổng kết hiệu quả."),
    ("H4O-043", "Phòng bệnh cảm",
     "早晚温差特别大，稍不注意就容易受凉感冒。",
     "春秋换季的时候，往往是医院门诊最忙碌的季节。",
     "大家平时要勤洗手、多通风，根据气温变化及时增减衣物。",
     "BAC",
     "Câu B nêu hiện tượng phòng khám đông mùa giao mùa; câu A giải thích nguyên nhân chênh lệch nhiệt độ; câu C đưa lời khuyên phòng tránh."),
    ("H4O-044", "Khởi nghiệp",
     "但在真正投入资金之前，必须做好充分的市场调研。",
     "如今不少大学生毕业后不再只盯着大企业，而是选择自主创业。",
     "只有摸清消费者的真实需求，创业项目才更有可能站稳脚跟。",
     "BAC",
     "Câu B nêu xu hướng sinh viên tự khởi nghiệp; câu A dùng '但' nhấn mạnh cần khảo sát thị trường; câu C dùng '只有…才…' giải thích tầm quan trọng."),
    ("H4O-045", "Đồ ăn sáng",
     "时间长了，不仅上午容易注意力不集中，还可能引发胃病。",
     "有些上班族为了早上多睡十分钟，常常干脆不吃早饭。",
     "哪怕只喝一杯牛奶、吃两个包子，也比空着肚子出门强得多。",
     "BAC",
     "Câu B nêu thói quen xấu bỏ bữa sáng; câu A phân tích tác hại về lâu dài; câu C đưa gợi ý bữa sáng đơn giản."),
    ("H4O-046", "Viết nhật ký",
     "它不需要华丽的词藻，只要真实记下当天的所见所感就够了。",
     "写日记是一种非常好的自我对话方式。",
     "几年后再翻开本子，你会惊喜地发现自己成长了这么多。",
     "BAC",
     "Câu B giới thiệu viết nhật ký là cách tự đối thoại; câu A giải thích cách viết đơn giản ('它'); câu C nêu niềm vui khi đọc lại sau vài năm."),
    ("H4O-047", "Thuê xe đạp công cộng",
     "用手机扫一下车上的二维码，几秒钟就能解锁骑走。",
     "现在街头随处可见的共享单车，很好地解决了最后一公里的出行难题。",
     "到达目的地后，记得把车规范地停在指定区域内。",
     "BAC",
     "Câu B giới thiệu lợi ích của xe đạp công cộng; câu A mô tả cách quét mã mở khóa; câu C nhắc nhở đỗ xe đúng quy định khi tới nơi."),
    ("H4O-048", "Nói lời cảm ơn",
     "一句真诚的谢谢，往往能让对方的辛勤付出瞬间变得值得。",
     "在日常生活中，我们常常对陌生人很客气，却忽略了对亲近的人表达感谢。",
     "其实，家人和朋友同样需要听到我们的认可与感激。",
     "BCA",
     "Câu B nêu nghịch lý thường quên cảm ơn người thân; câu C dùng '其实' khẳng định người thân cũng cần lời cảm ơn; câu A nêu giá trị của lời cảm ơn."),
    ("H4O-049", "Học qua phim",
     "既能听到最地道的日常口语，又能直观了解当地人的生活习惯。",
     "看原声电影是练习外语听力的一个绝佳途径。",
     "刚开始看的时候可以打开双语字幕，熟悉后再试着只看外文字幕。",
     "BAC",
     "Câu B nêu ưu điểm xem phim gốc học nghe; câu A dùng '既…又…' phân tích lợi ích; câu C hướng dẫn cách bật phụ đề theo giai đoạn."),
    ("H4O-050", "Mua nhà cũ cải tạo",
     "原本昏暗狭小的客厅，重新刷漆并打通阳台后显得宽敞明亮多了。",
     "小张买下一套二十年房龄的老房子，花了不少心思进行翻新。",
     "朋友来参观时，几乎不敢相信这居然是同一套房。",
     "BAC",
     "Câu B mở đầu chuyện Tiểu Trương mua và cải tạo nhà cũ; câu A mô tả sự thay đổi phòng khách; câu C kể phản ứng kinh ngạc của bạn bè."),
    ("H4O-051", "Chợ đêm",
     "各种风味小吃香气扑鼻，摊主热情的吆喝声此起彼伏。",
     "如果你想感受一座城市最真实的人间烟火气，一定要去逛逛当地夜市。",
     "一边品尝特色美食，一边和朋友闲聊，一天的疲惫很快一扫而空。",
     "BAC",
     "Câu B gợi ý đi chợ đêm để cảm nhận nhịp sống địa phương; câu A miêu tả cảnh sắc âm thanh mùi vị; câu C nêu trải nghiệm thư giãn."),
    ("H4O-052", "Học hỏi đồng nghiệp",
     "每人身上都有值得我们借鉴的闪光点。",
     "初入职场的新人，切忌自以为是，应当保持虚心学习的态度。",
     "多观察前辈处理问题的方式，能帮你少犯很多低级错误。",
     "BAC",
     "Câu B đưa lời khuyên cho người mới vào nghề; câu A giải thích ai cũng có điểm đáng học; câu C cụ thể hóa bằng việc quan sát đàn anh."),
    ("H4O-053", "Tắm nắng mùa đông",
     "尤其是冬季，适当晒晒太阳还能促进钙的吸收，改善情绪。",
     "很多整天待在写字楼里的人，很少有机会接触自然阳光。",
     "趁着午休去楼下院子里走十分钟，对身心健康大有裨益。",
     "BAC",
     "Câu B nêu thực trạng dân văn phòng ít tiếp xúc nắng; câu A nhấn mạnh lợi ích phơi nắng mùa đông; câu C gợi ý đi dạo giờ nghỉ trưa."),
    ("H4O-054", "Kỹ năng thuyết trình",
     "首先要把核心观点提炼成三四条简短清晰的要点。",
     "做公开演讲最忌讳把整段文字照搬到幻灯片上照着念。",
     "演讲时多与台下听众眼神交流，效果才会真正打动人心。",
     "BAC",
     "Câu B nêu điều tối kỵ khi thuyết trình; câu A dùng '首先' nêu bước đầu tóm tắt ý chính; câu C bổ sung kỹ thuật giao tiếp ánh mắt."),
    ("H4O-055", "Trồng cây trong nhà",
     "每天下班回家浇浇水、修剪枯叶，心情会莫名平静下来。",
     "在书桌或阳台上摆几盆绿植，不仅能美化居住环境。",
     "对于工作节奏紧张的都市人来说，这也是一种极好的减压方式。",
     "BCA",
     "Câu B và C nối mạch '不仅能…这也是…' nêu hai lợi ích của cây xanh; câu A minh họa cảm giác thư thái khi chăm cây mỗi tối."),
    ("H4O-056", "Đặt vé máy bay",
     "此外，选择周二或周三这类工作日出行，价格往往比周末便宜不少。",
     "如果你想买到性价比高的机票，最好避开节假日提前一个月关注价格。",
     "合理安排行程，就能省下一大笔旅费。",
     "BAC",
     "Câu B nêu mẹo mua vé rẻ tránh lễ và đặt sớm; câu A dùng '此外' bổ sung mẹo chọn ngày giữa tuần; câu C tổng kết lợi ích tiết kiệm."),
    ("H4O-057", "Tập viết thư pháp",
     "下笔前必须屏气凝神，心一浮躁字就容易写歪。",
     "退休后，爷爷报了个老年大学的书法班，每天坚持临帖。",
     "他说练毛笔字不仅修身养性，还能锻炼手腕和大脑的协调性。",
     "BAC",
     "Câu B kể chuyện ông nội nghỉ hưu đi học thư pháp; câu A mô tả yêu cầu tập trung khi hạ bút; câu C dẫn lời ông nói về lợi ích."),
    ("H4O-058", "Bữa cơm sum họp",
     "平日里大家各奔东西，只有过年时才能凑齐整整一桌人。",
     "在中国人心中，除夕夜的年夜饭有着不可替代的分量。",
     "桌上摆满热腾腾的佳肴，一家人举杯互道祝福，温暖又幸福。",
     "BAC",
     "Câu B khẳng định vị trí đặc biệt của bữa cơm tất niên; câu A giải thích vì sao quý giá (ngày thường xa nhau); câu C miêu tả khung cảnh sum vầy."),
    ("H4O-059", "Tránh trì hoãn",
     "只要先花五分钟迈出第一步，后面的进度通常会顺利得多。",
     "拖延症最常见的原因，是把任务想象得过于庞大而产生畏难情绪。",
     "把大目标拆解成一个个轻松可执行的小步骤，行动起来就不再困难。",
     "BCA",
     "Câu B chỉ rõ nguyên nhân gốc của bệnh trì hoãn; câu C đưa giải pháp chia nhỏ mục tiêu; câu A chốt hiệu ứng bước đầu 5 phút."),
    ("H4O-060", "Kinh doanh chữ tín",
     "一旦因为贪图眼前小利而欺骗顾客，辛苦建立的口碑就会瞬间崩塌。",
     "做生意最重要的无形资产，莫过于客户的信任。",
     "唯有坚持诚实守信、保证品质，企业才能走得更长远。",
     "BAC",
     "Câu B nêu tài sản vô hình quan trọng nhất là lòng tin; câu A cảnh báo hậu quả gian dối; câu C dùng '唯有…才能…' đúc kết nguyên tắc bền vững."),
    ("H4O-061", "Nghe sách nói",
     "无论是挤公交还是做家务，戴上耳机就能随时随地吸收新知识。",
     "近年来，有声读物在忙碌的上班族中越来越受欢迎。",
     "这种把碎片时间利用起来的阅读方式，确实方便又高效。",
     "BAC",
     "Câu B nêu xu hướng sách nói được ưa chuộng; câu A minh họa các tình huống tiện lợi; câu C dùng '这种' đánh giá tổng quát."),
    ("H4O-062", "Đi khám sức khỏe định kỳ",
     "很多慢性病在早期并没有明显症状，单凭自我感觉很难察觉。",
     "不要等到身体发出严重警报时才想到去医院。",
     "每年坚持做一次全面体检，才能真正做到早发现、早治疗。",
     "BAC",
     "Câu B khuyên không chờ bệnh nặng mới đi viện; câu A giải thích bệnh mạn tính giai đoạn đầu ít triệu chứng; câu C chốt lợi ích khám định kỳ."),
    ("H4O-063", "Học nhạc cụ",
     "单调的指法练习往往需要反复坚持好几个月。",
     "许多人羡慕别人在台上流畅地弹奏吉他或钢琴，却很少看到背后的汗水。",
     "唯有熬过枯燥的基础阶段，才能真正享受到音乐带来的自由与快乐。",
     "BAC",
     "Câu B nêu sự tương phản giữa hào quang sân khấu và công sức đằng sau; câu A minh họa tập ngón tay vất vả; câu C chốt thành quả sau khi vượt khó."),
    ("H4O-064", "Quà tặng ý nghĩa",
     "相比价格昂贵的奢侈品，一份亲手制作的小礼物反而更显心意。",
     "送礼的关键并不在于花了多少钱，而在于是否花心思了解对方喜好。",
     "收到这样用心准备的礼物，任何人都会感到格外温暖。",
     "BAC",
     "Câu B nêu tiêu chí chọn quà nằm ở tấm lòng; câu A so sánh quà tự làm với đồ đắt tiền; câu C dùng '这样' nêu cảm xúc người nhận."),
    ("H4O-065", "Đi leo núi",
     "一路上山路陡峭，好几次我都累得想中途折返。",
     "上个星期天，我和登山协会的朋友一起挑战了郊区最高的一座山峰。",
     "但当我们终于登上山顶俯瞰云海时，所有疲惫都化成了满满的成就感。",
     "BAC",
     "Câu B giới thiệu chuyến leo núi Chủ nhật; câu A kể đoạn đường dốc mệt mỏi; câu C dùng '但' chuyển sang cảm giác mãn nguyện trên đỉnh núi."),
]

# --- Embedded: part_hsk4_order_b.py ---
# HSK 4 Ordering Corpus Part B: 65 items (H4O-066 .. H4O-130)
# Balanced across ABC, ACB, BAC, BCA, CAB, CBA

HSK4_ORDER_B = [
    ("H4O-066", "Du học",
     "这不仅能锻炼独立生活能力，还能开阔国际视野。",
     "当然，在适应异国文化和语言的过程中，难免会经历一段孤独期。",
     "越来越多的学生希望在大学期间申请出国交换学习。",
     "CAB",
     "Câu C nêu xu hướng sinh viên đi trao đổi nước ngoài; câu A dùng '这' chỉ lợi ích của việc đó; câu B dùng '当然' bổ sung thử thách đi kèm."),
    ("H4O-067", "Thói quen uống nước",
     "千万别等到口干舌燥了才想起喝水，那时身体其实已经轻度缺水了。",
     "白开水虽然平淡无味，却是最健康、最解渴的饮品。",
     "每天分多次小口慢饮，比一次性猛灌一大杯吸收效果好得多。",
     "BAC",
     "Câu B khẳng định nước lọc là thức uống tốt nhất; câu A cảnh báo không chờ khát mới uống; câu C hướng dẫn cách uống khoa học."),
    ("H4O-068", "Trò chơi trí tuệ",
     "每走一步棋，棋手都要提前推演对手接下来的几种应对方案。",
     "下围棋不仅是一项古老的竞技娱乐，更是一场极佳的思维体操。",
     "长期坚持练习，能有效培养人的大局观和冷静判断力。",
     "BAC",
     "Câu B giới thiệu cờ vây là bài tập tư duy; câu A giải thích cách tính nước đi; câu C tổng kết lợi ích rèn luyện lâu dài."),
    ("H4O-069", "Tái chế sách cũ",
     "与其让它们在书架角落落满灰尘，不如捐赠给偏远地区的学校。",
     "家里看完的旧书和杂志越积越多，占用了不少空间。",
     "这样既腾出了地方，又让好书在更多孩子手中继续传递价值。",
     "BAC",
     "Câu B nêu vấn đề sách cũ chiếm chỗ; câu A dùng '与其…不如…' đề xuất quyên góp ('它们' thay cho sách cũ); câu C tổng kết lợi ích kép."),
    ("H4O-070", "Phim tài liệu",
     "它以真实镜头记录自然奇观与普通人的百态人生，极具感染力。",
     "近年来，制作精良的国产纪录片在年轻观众中收获了极高口碑。",
     "很多观众看完后感叹，原来真实世界的故事比虚构剧情还要精彩。",
     "BAC",
     "Câu B nêu sự lên ngôi của phim tài liệu; câu A dùng '它' giải thích sức hút của thể loại này; câu C dẫn cảm nhận khán giả sau khi xem."),
    ("H4O-071", "Học ngoại ngữ qua thẻ nhớ",
     "利用每天坐地铁的零碎时间复习二十张单词卡，负担一点也不重。",
     "死记硬背一整本词汇书往往枯燥乏味，背完后面就忘了前面。",
     "根据记忆曲线定期回顾，单词自然就能记得又牢又准。",
     "BAC",
     "Câu B nêu hạn chế của học thuộc lòng cả cuốn từ vựng; câu A đưa phương pháp thẻ từ thời gian vụn; câu C nhấn mạnh ôn theo đường cong trí nhớ."),
    ("H4O-072", "Thương mại điện tử",
     "直播带货让消费者能够直观看到商品的细节和使用效果。",
     "但主播热情推销的气氛也容易让人失去理性判断。",
     "下单前多对比几家评价和退换政策，才不容易踩坑。",
     "ABC",
     "Câu A nêu ưu điểm mua hàng qua livestream; câu B dùng '但' chỉ ra rủi ro mua theo cảm xúc; câu C đưa lời khuyên kiểm tra đánh giá."),
    ("H4O-073", "Lịch sự nơi công cộng",
     "在车厢里尽量把手机调成静音，看视频时请主动戴上耳机。",
     "公共交通工具是大家共同使用的空间，需要每位乘客自觉维护秩序。",
     "多替身边的人着想一分，旅途就会多一分安静与舒适。",
     "BAC",
     "Câu B nêu nguyên tắc chung giữ trật tự phương tiện công cộng; câu A nêu hành động cụ thể với điện thoại; câu C tổng kết lợi ích."),
    ("H4O-074", "Tình hàng xóm",
     "去年我家出差忘关阳台窗，正好下大雨，多亏对门阿姨帮忙联系物业。",
     "俗话说远亲不如近邻，和睦的邻里关系在关键时刻格外暖心。",
     "平时见面笑着打个招呼，偶尔分享点家乡特产，感情自然越来越亲近。",
     "BAC",
     "Câu B mở đầu bằng câu tục ngữ về tình hàng xóm; câu A kể ví dụ thực tế minh chứng; câu C gợi ý cách vun đắp hằng ngày."),
    ("H4O-075", "Sắp xếp bàn làm việc",
     "桌面乱糟糟的，不仅找文件费劲，还会悄悄分散人的注意力。",
     "每天下班前花三分钟把物品归位，养成物归原处的好习惯。",
     "第二天早晨推门看见整洁的办公桌，工作干劲都会足很多。",
     "ABC",
     "Câu A nêu tác hại bàn làm việc bừa bộn; câu B đề xuất 3 phút dọn dẹp cuối ngày; câu C mô tả cảm hứng tích cực sáng hôm sau."),
    ("H4O-076", "Đồ ăn địa phương",
     "有的地方偏爱麻辣鲜香，有的地方则讲究清淡原味。",
     "中国各地气候和物产不同，造就了风格迥异的八大菜系。",
     "去外地旅游时，品尝街头巷尾的传统早点往往是最难忘的体验。",
     "BAC",
     "Câu B nêu nguyên nhân hình thành tám trường phái ẩm thực; câu A minh họa sự khác biệt khẩu vị; câu C gợi ý trải nghiệm ẩm thực khi du lịch."),
    ("H4O-077", "Chọn giày chạy bộ",
     "如果鞋底过硬或者尺码不合脚，跑久了很容易伤到膝盖和脚踝。",
     "挑选跑步鞋时，舒适度和缓震性能远比外观样式重要。",
     "建议大家在傍晚脚部略微充血时去实体店试穿，选出的尺码最合适。",
     "BAC",
     "Câu B nêu tiêu chí hàng đầu khi chọn giày chạy; câu A giải thích rủi ro nếu chọn sai; câu C đưa mẹo thử giày vào buổi chiều tối."),
    ("H4O-078", "Kỷ niệm tuổi thơ",
     "夏夜里摇着蒲扇在院子里听老人讲故事，如今想起来仍觉得无比甜蜜。",
     "那时候没有智能手机，也没有琳琅满目的电子游戏。",
     "但几个小伙伴聚在一起跳绳、捉迷藏，就能笑上一整个下午。",
     "BCA",
     "Câu B và C dùng '那时候没有…但…' hồi tưởng tuổi thơ giản dị; câu A bổ sung hình ảnh đêm hè nghe kể chuyện đầy hoài niệm."),
    ("H4O-079", "Bảo mật mật khẩu",
     "一旦其中一个网站发生信息泄露，其他账号也会跟着面临风险。",
     "不少人图省事，喜欢给所有网络账号设置同一个简单密码。",
     "定期更换包含字母和数字的复杂密码，是保护个人隐私的基本防线。",
     "BAC",
     "Câu B nêu thói quen nguy hiểm dùng chung mật khẩu; câu A phân tích rủi ro dây chuyền ('其中'); câu C đưa biện pháp bảo mật."),
    ("H4O-080", "Thưởng tranh",
     "留白并非什么都不画，而是给观者留下无限想象的余地。",
     "欣赏中国传统水墨画，不仅要看画中浓淡相宜的笔墨，还要体会留白的意境。",
     "这种含蓄深远的艺术美学，正是东方文化独特的魅力所在。",
     "BAC",
     "Câu B giới thiệu hai yếu tố thưởng tranh thủy mặc; câu A giải thích khái niệm '留白'; câu C dùng '这种' khái quát vẻ đẹp văn hóa phương Đông."),
    ("H4O-081", "Ngủ trưa",
     "但午睡时间最好控制在二十分钟左右，睡得太沉醒来反而昏昏沉沉。",
     "中午小憩片刻，能有效恢复精力，让下午的工作效率倍增。",
     "设个轻柔的闹钟，醒后喝杯温水伸个懒腰，整个人立刻焕然一新。",
     "BAC",
     "Câu B nêu lợi ích ngủ trưa ngắn; câu A dùng '但' lưu ý giới hạn 20 phút; câu C hướng dẫn cách thức dậy tỉnh táo."),
    ("H4O-082", "Đặt mục tiêu năm mới",
     "许多人年初信心满满地列了十几条计划，到了年底却几乎一条没完成。",
     "问题往往出在目标定得太贪心，缺乏具体可行的执行步骤。",
     "今年不如只专注两三件最想做成的事，踏踏实实把它们做好。",
     "ABC",
     "Câu A nêu thực trạng đặt quá nhiều mục tiêu rồi bỏ dở; câu B phân tích nguyên nhân gốc; câu C đề xuất tập trung 2-3 mục tiêu thiết thực."),
    ("H4O-083", "Học cách từ chối",
     "结果把自己弄得筋疲力尽，连本职工作都差点耽误了。",
     "面对别人的请求，如果超出自己的能力范围，就要学会礼貌地拒绝。",
     "以前我总是不好意思说不，不管多忙都硬着头皮答应下来。",
     "CAB",
     "Câu C kể thói quen cả nể trước đây; câu A dùng '结果' nêu hậu quả kiệt sức; câu B rút ra bài học cần biết từ chối lịch sự."),
    ("H4O-084", "Chăm sóc da mùa đông",
     "除了涂抹保湿霜，在室内放一台加湿器也能明显缓解皮肤紧绷。",
     "北方冬季气候干燥，再加上室内暖气充足，空气湿度很低。",
     "同时还要注意多吃富含维生素的新鲜蔬果，由内而外补充水分。",
     "BAC",
     "Câu B nêu nguyên nhân không khí mùa đông hanh khô; câu A nêu biện pháp cấp ẩm bên ngoài; câu C dùng '同时' bổ sung dinh dưỡng bên trong."),
    ("H4O-085", "Đặt bàn nhà hàng",
     "尤其是周末晚上，不提前预约经常得在门口排队等上一个多小时。",
     "那家老字号烤鸭店在本地名气极大，每天食客络绎不绝。",
     "如果打算带外地来的朋友去尝鲜，建议提前两天打电话订位。",
     "BAC",
     "Câu B giới thiệu quán vịt quay nổi tiếng đông khách; câu A dùng '尤其是' nhấn mạnh cuối tuần phải xếp hàng; câu C khuyên gọi đặt bàn sớm."),
    ("H4O-086", "Học bơi",
     "不仅能把全身肌肉都活动开，还几乎不会给关节带来冲击。",
     "游泳被医学界公认为最适合各个年龄段的全身有氧运动。",
     "哪怕是从零学起的成年人，找专业教练指导几节课也很快能掌握要领。",
     "BAC",
     "Câu B nêu nhận định y học về bơi lội; câu A dùng '不仅…还…' giải thích ưu điểm; câu C khuyến khích người lớn mới bắt đầu."),
    ("H4O-087", "Sửa lỗi sai",
     "相反，坦诚面对失误并迅速补救，反而更容易赢得同事的信任。",
     "在工作中犯了错误并不可怕，最怕的是为了面子极力掩盖。",
     "把每次踩过的坑记录下来，你的职业判断力就会越来越成熟。",
     "BAC",
     "Câu B nêu thái độ sai lầm là che giấu lỗi; câu A dùng '相反' nêu thái độ đúng thẳng thắn khắc phục; câu C khuyên ghi nhớ bài học."),
    ("H4O-088", "Ghé thăm hiệu sách độc lập",
     "店主不仅精心挑选每一本上架书籍，还会手写几句真诚的推荐语。",
     "尽管网购图书便宜快捷，实体独立书店依然拥有大批忠实读者。",
     "周末午后点一杯拿铁，在安静的角落翻书，是网购无法替代的惬意。",
     "BAC",
     "Câu B nêu sức sống của hiệu sách độc lập trước mua sắm online; câu A mô tả sự chăm chút của chủ tiệm; câu C nêu trải nghiệm đọc tại chỗ."),
    ("H4O-089", "Chuẩn bị hành lý",
     "把衣物卷成圆筒状收纳，既能节省行李箱空间，又不容易起皱。",
     "长途出差或旅行前，打包行李也是一门讲究技巧的学问。",
     "证件、充电器和常用药品最好放进随身背包，过安检时取用更方便。",
     "BAC",
     "Câu B mở đầu việc đóng hành lý là một kỹ năng; câu A nêu mẹo cuộn quần áo; câu C bổ sung cách sắp xếp giấy tờ và thuốc men."),
    ("H4O-090", "Thưởng trăng Trung thu",
     "远在他乡工作的人，抬头望见同一轮明月，心里总会涌起淡淡乡愁。",
     "农历八月十五的中秋节，自古以来就是中国人象征团圆的传统佳节。",
     "无论离家多远，人们总盼着能和亲人围坐赏月、分食月饼。",
     "BCA",
     "Câu B giới thiệu ý nghĩa đoàn viên của Tết Trung thu; câu C nêu mong ước quây quần bên gia đình; câu A mở rộng cảm xúc người xa quê."),
    ("H4O-091", "Dùng AI hỗ trợ học tập",
     "但如果连思考都完全交给工具，自己的分析能力就会停滞不前。",
     "人工智能软件可以快速整理笔记、批改语法，是很好的学习助手。",
     "把它当成启发灵感的伙伴，而不是代替自己动脑的捷径，才能真正受益。",
     "BAC",
     "Câu B khẳng định lợi ích công cụ AI hỗ trợ học; câu A dùng '但如果' cảnh báo lệ thuộc; câu C chốt cách dùng đúng làm bạn đồng hành."),
    ("H4O-092", "Đạp xe ngoại ô",
     "沿途微风拂面，绿树成荫，空气里满是青草和泥土的清香。",
     "比起待在闷热的健身房里挥汗如雨，我更喜欢周末去河边绿道骑行。",
     "骑完二十公里出了一身透汗，晚上睡得格外香甜。",
     "BAC",
     "Câu B nêu sở thích đạp xe ngoài trời hơn phòng gym; câu A miêu tả cảnh sắc dọc đường; câu C nêu cảm giác sảng khoái sau chặng đi."),
    ("H4O-093", "Đọc hướng dẫn sử dụng",
     "结果折腾了半个多小时，反而把几个卡扣给弄松了。",
     "前几天我买了一把人体工学椅，自信满满地没看说明书就直接组装。",
     "最后只好老老实实翻开图纸从头来过，不到十分钟就装稳了。",
     "BAC",
     "Câu B kể chuyện tự lắp ghế không xem hướng dẫn; câu A dùng '结果' nêu sự cố lỏng khớp; câu C dùng '最后' kể làm theo hướng dẫn rất nhanh."),
    ("H4O-094", "Giữ bình tĩnh khi tranh luận",
     "声音越大并不代表道理越充分，反而容易把讨论变成无意义的争吵。",
     "与同事产生意见分歧时，先深呼吸几秒钟让情绪冷静下来。",
     "把注意力集中在解决问题本身，而不是争辩谁赢谁输。",
     "BAC",
     "Câu B đưa lời khuyên hít thở giữ bình tĩnh khi bất đồng; câu A phân tích tác hại to tiếng; câu C định hướng tập trung giải quyết vấn đề."),
    ("H4O-095", "Ghi chép cuộc họp",
     "会后第一时间整理出行动清单，标明每项任务的负责人和截止日期。",
     "一场高效的会议，离不开清晰准确的会议纪要。",
     "这样大家回到岗位后就能迅速推进，不会出现互相推诿的情况。",
     "BAC",
     "Câu B nêu vai trò biên bản cuộc họp; câu A hướng dẫn lập danh sách hành động ngay sau họp; câu C dùng '这样' chỉ kết quả phối hợp suôn sẻ."),
    ("H4O-096", "Cảnh đẹp mùa thu",
     "银杏叶一片片变成金黄色，在阳光照耀下像铺了一层闪亮的地毯。",
     "每到十月下旬，北方许多城市便迎来了最迷人的深秋时节。",
     "趁着秋高气爽，不少市民都会带着家人去公园漫步赏景。",
     "BAC",
     "Câu B giới thiệu thời điểm cuối tháng Mười vào thu; câu A tả sắc lá ngân hạnh vàng rực; câu C kể hoạt động ngắm cảnh của người dân."),
    ("H4O-097", "Chữa bệnh sợ đám đông",
     "其实，几乎每位优秀的演说家在第一次上台时都曾紧张得手心冒汗。",
     "很多人一想到要在众人面前发言，心里就忍不住打退堂鼓。",
     "只要多创造上台练习的机会，那种紧张感就会一次比一次减弱。",
     "BAC",
     "Câu B nêu nỗi sợ nói trước đám đông; câu A dùng '其实' trấn an bằng kinh nghiệm các diễn giả; câu C đưa giải pháp luyện tập nhiều lần."),
    ("H4O-098", "Tiết kiệm điện nước",
     "离开房间顺手关灯、洗完手及时拧紧水龙头，都是举手之劳。",
     "节约资源并不是小气，而是一种尊重自然的生活素养。",
     "全社会每个人都养成这份自觉，就能为子孙后代留下更多绿水青山。",
     "BAC",
     "Câu B định nghĩa đúng về tiết kiệm tài nguyên; câu A liệt kê hành động dễ làm; câu C mở rộng ý nghĩa xã hội và thế hệ tương lai."),
    ("H4O-099", "Chọn quà cho người lớn tuổi",
     "像按摩仪、防滑运动鞋或低糖营养品，既贴心又用得上。",
     "给家中长辈挑礼物，实用和安全往往比花哨更讨喜。",
     "买之前不妨侧面打听一下他们最近正缺什么，就能送到心坎里。",
     "BAC",
     "Câu B nêu tiêu chí chọn quà cho người lớn tuổi; câu A ví dụ các món thiết thực; câu C đưa mẹo dò hỏi nhu cầu trước khi mua."),
    ("H4O-100", "Trải nghiệm tàu cao tốc",
     "车厢里宽敞平稳，连放在小桌板上的水杯都几乎纹丝不动。",
     "这几年中国的高铁网络越来越发达，城市之间的往来方便极了。",
     "原本需要坐一整夜火车的路程，现在短短三四个小时就能轻松抵达。",
     "BCA",
     "Câu B giới thiệu mạng lưới tàu cao tốc phát triển; câu C so sánh rút ngắn thời gian đi lại; câu A miêu tả độ êm ái bên trong toa tàu."),
    ("H4O-101", "Học cách lắng nghe phản hồi",
     "忠言虽然有时听起来刺耳，却能帮我们及时发现自身盲点。",
     "人人都爱听表扬，面对批评时却难免心里不舒服。",
     "能虚心接纳善意建议的人，成长速度往往比别人快得多。",
     "BAC",
     "Câu B nêu tâm lý thường tình thích khen ngại chê; câu A nêu giá trị của lời góp ý thẳng; câu C đúc kết lợi thế người cầu thị."),
    ("H4O-102", "Chợ nông sản cuối tuần",
     "刚摘下来的青菜还带着露珠，价格也比市中心超市实惠。",
     "每周六一大早，奶奶最喜欢拉着小推车去附近的早市买菜。",
     "她总说逛早市热热闹闹的，看着新鲜食材心情都跟着亮堂。",
     "BAC",
     "Câu B kể thói quen đi chợ sáng thứ Bảy của bà nội; câu A tả rau tươi giá rẻ; câu C dẫn lời bà về niềm vui đi chợ."),
    ("H4O-103", "Tự học kỹ năng mới",
     "如今网络上的公开课琳琅满目，只要愿意花时间就能随时入门。",
     "走出校园并不意味着学习的结束，职场竞争更要求我们不断更新知识。",
     "每年坚持掌握一项实用新技能，你的核心竞争力就会稳步提升。",
     "BAC",
     "Câu B khẳng định cần học suốt đời sau khi ra trường; câu A nêu thuận lợi của khóa học trực tuyến; câu C chốt hiệu quả nâng cao năng lực."),
    ("H4O-104", "Chuyến đi biển",
     "踩在细软的沙滩上，听着海浪有节奏地拍打岸边，烦恼瞬间消散。",
     "炎热的夏天，还有什么比去海边吹吹海风更令人向往的呢？",
     "如果赶上天气晴朗，一定别错过清晨海面上的壮丽日出。",
     "BAC",
     "Câu B mở đầu bằng câu hỏi tu từ gợi sức hút của biển mùa hè; câu A miêu tả cảm giác đi dạo trên cát; câu C gợi ý ngắm bình minh."),
    ("H4O-105", "Giữ chữ tín trong hẹn gặp",
     "万一遇到堵车等突发状况，也应当提前发消息告知对方预计到达时间。",
     "准时赴约是对他人时间最起码的尊重。",
     "经常无故迟到的人，哪怕能力再强，也会在无形中丢掉不少合作机会。",
     "BAC",
     "Câu B nêu nguyên tắc đúng giờ; câu A xử lý tình huống bất khả kháng; câu C cảnh báo hệ quả mất uy tín nếu hay đến trễ."),
    ("H4O-106", "Dạy con làm việc nhà",
     "从整理书包、帮忙摆碗筷做起，孩子会慢慢体会到家人的辛苦。",
     "过分包办代替看似疼爱孩子，其实剥夺了他们锻炼自理能力的机会。",
     "从小参与力所能及的家务，有助于培养孩子的家庭责任感。",
     "BAC",
     "Câu B phê phán việc làm thay mọi thứ cho con; câu A gợi ý việc nhà vừa sức; câu C chốt tác dụng rèn tinh thần trách nhiệm."),
    ("H4O-107", "Thiết kế nhà tối giản",
     "把几年没碰过的杂物果断清理掉，整个房间立刻变得通透宽敞。",
     "近几年，崇尚少即是多的极简家居风格受到许多年轻家庭的青睐。",
     "生活空间清爽了，打扫卫生省时省力，人的思绪也跟着明朗起来。",
     "BAC",
     "Câu B giới thiệu phong cách sống tối giản được ưa chuộng; câu A nêu hành động dọn đồ thừa; câu C tổng kết lợi ích không gian thoáng đãng."),
    ("H4O-108", "Tình yêu thiên nhiên",
     "抬头看看飘过的白云，或者留意路边悄悄绽放的小花。",
     "生活在钢筋水泥的现代都市里，我们常常脚步匆忙，无暇顾及身边的风景。",
     "偶尔放慢节奏亲近自然，能帮疲惫的心灵重新充满电量。",
     "BAC",
     "Câu B nêu nhịp sống hối hả nơi đô thị; câu A gợi ý những khoảnh khắc ngắm mây hoa đơn giản; câu C kết luận tác dụng hồi phục tinh thần."),
    ("H4O-109", "Thói quen ăn chậm nhai kỹ",
     "狼吞虎咽不仅容易加重肠胃负担，还常在不知不觉中吃得过饱。",
     "吃饭时细嚼慢咽，既能充分品尝食物的本味，又有利于消化吸收。",
     "每顿饭多留出十分钟从容享用，对控制体重也有意想不到的帮助。",
     "BAC",
     "Câu B khẳng định lợi ích ăn chậm nhai kỹ; câu A phân tích mặt hại của ăn vội; câu C bổ sung lợi ích kiểm soát cân nặng."),
    ("H4O-110", "Đọc tiểu sử danh nhân",
     "你会发现他们同样经历过迷茫、质疑和低谷，并非生来就无所不能。",
     "读一本优秀的人物传记，就像与一位智慧长者进行深度对话。",
     "看到前人如何咬牙走出困境，我们面对眼前的难题时也会多一份勇气。",
     "BAC",
     "Câu B ví việc đọc tiểu sử như trò chuyện cùng bậc tiền bối; câu A dùng '他们' phân tích trải nghiệm gian nan; câu C nêu nguồn động lực rút ra."),
    ("H4O-111", "Sưu tập tem thư",
     "每一枚小小的邮票背后，都浓缩着一个时代的文化记忆或历史事件。",
     "虽然现在大家几乎不再寄纸质信件，集邮却依然是一门高雅的爱好。",
     "翻看集邮册时，就像在指尖展开了一部丰富生动的百科全书。",
     "BAC",
     "Câu B nêu sức hấp dẫn còn mãi của thú chơi tem; câu A giải thích giá trị văn hóa lịch sử trên từng con tem; câu C ví cuốn sổ tem như bách khoa thư."),
    ("H4O-112", "Tổ chức dã ngoại công ty",
     "平时不同部门的同事很少交流，借着户外游戏很快打成了一片。",
     "为了让团队在繁忙季度后放松身心，公司安排了一次郊外露营团建。",
     "回到工作岗位后，跨部门协作明显比以前默契高效了不少。",
     "BAC",
     "Câu B nêu mục đích chuyến cắm trại công ty; câu A kể sự gắn kết giữa các phòng ban; câu C nêu hiệu quả phối hợp sau chuyến đi."),
    ("H4O-113", "Chọn sách cho trẻ nhỏ",
     "色彩柔和的图画配上简短押韵的文字，最能吸引学龄前儿童的注意力。",
     "给小朋友挑选启蒙绘本时，不能单凭大人的审美眼光来做决定。",
     "每天晚上陪孩子一起翻看绘本讲故事，既能增长见识，又能增进亲子感情。",
     "BAC",
     "Câu B nêu lưu ý chọn sách tranh theo góc nhìn trẻ em; câu A mô tả đặc điểm sách phù hợp; câu C nêu lợi ích đọc cùng con mỗi tối."),
    ("H4O-114", "Cải thiện giấc ngủ",
     "睡前一小时尽量远离电子屏幕，避免蓝光刺激大脑保持兴奋。",
     "拥有高质量的深度睡眠，是第二天精力充沛的关键保障。",
     "用热水泡泡脚或者做几组舒缓拉伸，能让你更快进入梦乡。",
     "BAC",
     "Câu B khẳng định vai trò giấc ngủ sâu; câu A khuyên tránh màn hình trước ngủ 1 giờ; câu C gợi ý ngâm chân hoặc giãn cơ nhẹ."),
    ("H4O-115", "Kỹ năng đàm phán giá",
     "先礼貌肯定对方的产品品质，再客观说明自己的预算和长期合作意向。",
     "商务谈判并不是针锋相对的争吵，而是寻找双方共赢的平衡点。",
     "用诚意和专业数据说话，往往比一味强硬压价更容易谈成好条件。",
     "BAC",
     "Câu B định nghĩa bản chất đàm phán đôi bên cùng lợi; câu A hướng dẫn trình tự trao đổi khéo léo; câu C tổng kết sức mạnh của thiện chí và dữ liệu."),
    ("H4O-116", "Học qua dạy lại",
     "当你试图把一个复杂概念用通俗语言讲给别人听时，自己哪里没懂立刻就会暴露出来。",
     "教育学里有一种广受推崇的学习方法，叫做以教促学。",
     "把卡壳的地方重新查资料理顺，这个知识点就真正印在脑子里了。",
     "BAC",
     "Câu B giới thiệu phương pháp học bằng cách giảng lại; câu A giải thích cơ chế phát hiện lỗ hổng kiến thức; câu C chốt cách củng cố triệt để."),
    ("H4O-117", "Thư giãn ngày mưa",
     "窗外雨滴轻轻敲打着玻璃，屋里飘着淡淡的红茶香气。",
     "以前我总嫌下雨天出门湿漉漉的不方便，现在却渐渐爱上了雨天的宁静。",
     "窝在沙发里安安静静看完一部老电影，难得享受片刻慢生活。",
     "BAC",
     "Câu B nêu sự thay đổi cảm nhận về ngày mưa; câu A tả khung cảnh mưa và mùi trà; câu C kể thú vui xem phim thư giãn trong nhà."),
    ("H4O-118", "Khám phá kiến trúc cổ",
     "飞檐翘角、青砖灰瓦，每一处细节都凝聚着古代工匠的巧思。",
     "走进江南水乡的古镇，最先映入眼帘的便是错落有致的传统民居。",
     "漫步在石板小巷中，时间仿佛一下子慢了下来。",
     "BAC",
     "Câu B mở đầu cảnh bước vào cổ trấn Giang Nam; câu A miêu tả chi tiết kiến trúc mái ngói gạch xanh; câu C nêu cảm nhận yên bình khi dạo phố."),
    ("H4O-119", "Kế hoạch chi tiêu du lịch",
     "把交通、住宿、餐饮和门票的大致开销提前列一张表格。",
     "出门旅行前做好预算规划，可以避免玩到一半发现预算超支的尴尬。",
     "顺便再预留一成左右的机动资金，遇到心仪的特色纪念品也能从容买下。",
     "BAC",
     "Câu B nêu lợi ích lập ngân sách du lịch; câu A hướng dẫn liệt kê các khoản chi chính; câu C dùng '顺便再' bổ sung quỹ dự phòng 10%."),
    ("H4O-120", "Tinh thần đồng đội",
     "哪怕场上有明星球员个人技术再出色，单打独斗也很难赢得整场胜利。",
     "足球和篮球都是高度讲究配合的集体项目。",
     "只有全队彼此信任、默契传球，才能发挥出超越个人之和的强大威力。",
     "BAC",
     "Câu B nêu tính chất tập thể của bóng đá bóng rổ; câu A phản chứng nếu chơi cá nhân; câu C dùng '只有…才能…' khẳng định sức mạnh phối hợp."),
    ("H4O-121", "Kỹ năng kiểm soát cảm xúc",
     "冲动之下说出的狠话，就像钉进木板里的钉子，拔出来也会留下痕迹。",
     "人在愤怒时往往容易失去理智，做出事后后悔的决定。",
     "学会在发火前默数到十，很多原本会升级的矛盾都能化解于无形。",
     "BAC",
     "Câu B nêu nguy cơ mất kiểm soát khi tức giận; câu A ví lời nói lúc nóng giận như đinh đóng gỗ; câu C đưa mẹo đếm đến 10 để hạ hỏa."),
    ("H4O-122", "Gìn giữ sức khỏe cột sống",
     "长时间低头刷手机，颈椎承受的压力甚至相当于挂了一袋重米。",
     "如今不仅中老年人，越来越多年轻白领也早早出现了颈肩酸痛的问题。",
     "工作时记得把电脑屏幕垫高到平视位置，平时多做抬头扩胸运动。",
     "BAC",
     "Câu B nêu thực trạng dân văn phòng trẻ bị đau vai gáy; câu A chỉ nguyên nhân cúi đầu dùng điện thoại; câu C đưa cách điều chỉnh tư thế."),
    ("H4O-123", "Kinh nghiệm phỏng vấn nhóm",
     "既不能全程沉默毫无存在感，也切忌为了抢风头频繁打断别人发言。",
     "无领导小组讨论考察的，主要是应聘者的逻辑思维和协作意识。",
     "在恰当时机总结大家的共识并推进讨论进程，往往最容易获得考官青睐。",
     "BAC",
     "Câu B nêu mục đích đánh giá của thảo luận nhóm không thủ lĩnh; câu A cảnh báo hai thái cực cần tránh; câu C chốt bí quyết ghi điểm."),
    ("H4O-124", "Dịch thuật chuẩn xác",
     "如果只按字面意思生硬直译，常常会让目标语言的读者一头雾水。",
     "做好跨语言翻译，不仅要精通双语词汇，还要深入了解背后的文化语境。",
     "先准确吃透原文想传达的深意，再用自然流畅的表达重新呈现出来。",
     "BAC",
     "Câu B nêu yêu cầu cốt lõi của dịch thuật; câu A phân tích lỗi dịch sát chữ máy móc; câu C tổng kết quy trình dịch tự nhiên."),
    ("H4O-125", "Bồi dưỡng thói quen tốt",
     "起初可能需要靠闹钟和清单提醒，坚持几周后就会变成自然而然的日常。",
     "想改变一个习惯并不需要惊天动地的决心，关键在于降低行动门槛。",
     "比如想养成阅读习惯，可以从每天只读五页书开始，绝不给自己太大压力。",
     "BCA",
     "Câu B nêu bí quyết tạo thói quen là hạ thấp rào cản; câu C đưa ví dụ bắt đầu từ 5 trang sách; câu A mô tả quá trình từ nhắc nhở đến tự nhiên."),
    ("H4O-126", "Phát triển năng lượng sạch",
     "风能和太阳能取之不尽，而且发电过程几乎不产生污染物。",
     "面对气候变化的严峻挑战，各国正加快向清洁能源转型的步伐。",
     "随着储能技术不断突破，绿色电力将走进越来越多普通家庭。",
     "BAC",
     "Câu B nêu bối cảnh toàn cầu chuyển dịch năng lượng sạch; câu A nêu ưu điểm điện gió và mặt trời; câu C dự báo triển vọng tương lai."),
    ("H4O-127", "Chia sẻ kinh nghiệm du lịch",
     "从避开人流高峰的冷门路线，到藏在巷子里的地道小吃，一应俱全。",
     "出发前上网看看其他驴友写的真实攻略，能省去不少摸索的麻烦。",
     "不过别人的体验仅供参考，留一点随性探索的空间，旅途往往更有惊喜。",
     "BAC",
     "Câu B nêu ích lợi đọc kinh nghiệm du lịch trực tuyến; câu A liệt kê thông tin hữu ích; câu C dùng '不过' khuyên giữ nét tự do khám phá."),
    ("H4O-128", "Thói quen dọn dẹp điện thoại",
     "相册里攒了几千张模糊的废片，加上许久不用的软件，拖慢了系统运行速度。",
     "每隔一两个月给手机做一次大扫除，其实很有必要。",
     "清理完缓存并备份重要资料后，手机用起来又像刚买时一样流畅。",
     "BAC",
     "Câu B khẳng định cần dọn dẹp điện thoại định kỳ; câu A chỉ rõ nguyên nhân làm chậm máy; câu C nêu kết quả máy mượt như mới."),
    ("H4O-129", "Giá trị của sự kiên trì",
     "水滴的力量看似微不足道，长年累月却能在坚硬的石头上滴出小坑。",
     "许多看起来遥不可及的大目标，其实都离不开日复一日的微小积累。",
     "别小看自己今天多背的十个词或多迈出的一小步，时间会给你最好的回报。",
     "BAC",
     "Câu B nêu luận điểm về tích lũy nhỏ tạo thành quả lớn; câu A đưa hình ảnh nước chảy đá mòn minh họa; câu C khích lệ hành động mỗi ngày."),
    ("H4O-130", "Giao lưu văn hóa ẩm thực",
     "一道精心烹制的菜肴，往往比千言万语更能迅速拉近陌生人之间的距离。",
     "美食是全世界人类共通的语言，不受国界和语种的限制。",
     "在国际交流活动中，邀请远道而来的客人品尝家乡风味总是最受欢迎的环节。",
     "BAC",
     "Câu B khẳng định ẩm thực là ngôn ngữ chung toàn cầu; câu A nhấn mạnh sức mạnh kết nối của món ăn; câu C ứng dụng vào hoạt động giao lưu quốc tế."),
]

# --- Embedded: part_hsk5_cloze_a.py ---
# HSK 5 Cloze Passages Part A: 28 passages (H5C-001 .. H5C-028), 3 blanks each
# Format: dict with id, topic, text (with （1）（2）（3）), blanks: [{idx, options[4], answer, explanation_vi}]

HSK5_CLOZE_A = [
    {
        "id": "H5C-001", "topic": "Nhịp sống chậm",
        "text": "在快节奏的现代都市里，人们习惯了争分夺秒，连吃饭和走路都匆匆忙忙。然而，长期处于高度紧张的状态，很容易让人（1）对生活细节的感受力。其实，偶尔放慢脚步并不是浪费时间，而是为了更好地调整身心。周末花一个下午静静喝杯茶、读几页书，你会（2）发现，原本觉得棘手的烦恼，在平静的心态下其实并没有那么难以（3）。",
        "blanks": [
            {"idx": 1, "options": ["失去", "放弃", "取消", "缺乏"], "answer": "失去", "explanation_vi": "'失去感受力' (mất đi khả năng cảm nhận) là cụm kết hợp tự nhiên nhất; '缺乏' không mang nghĩa biến đổi dần do trạng thái kéo dài."},
            {"idx": 2, "options": ["惊讶地", "热烈地", "严格地", "顺利地"], "answer": "惊讶地", "explanation_vi": "'惊讶地发现' (ngạc nhiên phát hiện) diễn tả sự bất ngờ tích cực khi thay đổi nhịp sống."},
            {"idx": 3, "options": ["解决", "决定", "解释", "结合"], "answer": "解决", "explanation_vi": "'解决烦恼/问题' (giải quyết phiền não/vấn đề) đúng chuẩn kết hợp động–tân ngữ HSK 5."}
        ]
    },
    {
        "id": "H5C-002", "topic": "Trí tuệ loài ong",
        "text": "蜜蜂虽然体型微小，却是自然界中令人赞叹的建筑大师。它们修建的蜂巢由无数个规则的六边形组成，这种结构不仅极其稳固，还能用最少的蜂蜡（1）最大的储存空间。科学家们从中获得灵感，将类似原理（2）到了航空航天材料和现代建筑设计中，大大减轻了产品重量，同时也显著（3）了抗压能力。",
        "blanks": [
            {"idx": 1, "options": ["获得", "赢得", "收获", "取得"], "answer": "获得", "explanation_vi": "'获得最大的储存空间' (đạt được không gian lưu trữ tối đa) là cụm kỹ thuật chuẩn; '赢得' thường đi với cuộc thi/lòng tin."},
            {"idx": 2, "options": ["应用", "适应", "供应", "响应"], "answer": "应用", "explanation_vi": "'将原理应用到…中' (ứng dụng nguyên lý vào…) khớp hoàn toàn về nghĩa và ngữ pháp."},
            {"idx": 3, "options": ["增强", "增加", "增长", "增添"], "answer": "增强", "explanation_vi": "'增强能力' (tăng cường năng lực chịu áp lực) là kết hợp cố định; '增加' đi với số lượng."}
        ]
    },
    {
        "id": "H5C-003", "topic": "Bí quyết ghi nhớ",
        "text": "许多学生在背诵外语单词时，喜欢一口气重复朗读几十遍，可过不了几天就忘得一干二净。心理学研究表明，大脑更擅长记住那些带有画面感或情感（1）的信息。与其机械地死记硬背，不如把生词放进具体的生活场景里，试着用它造几个与自己有关的句子。这样一来，词汇就不再是孤立的符号，而会在你的记忆网络中深深（2），日后使用时也能迅速（3）出来。",
        "blanks": [
            {"idx": 1, "options": ["色彩", "光彩", "精彩", "丰富"], "answer": "色彩", "explanation_vi": "'情感色彩' (sắc thái tình cảm) là thuật ngữ kết hợp cố định trong tiếng Trung."},
            {"idx": 2, "options": ["扎根", "停留", "存在", "固定"], "answer": "扎根", "explanation_vi": "'深深扎根' (bám rễ sâu vào mạng lưới trí nhớ) mang sắc thái ẩn dụ rất tự nhiên ở HSK 5."},
            {"idx": 3, "options": ["提取", "选取", "录取", "争取"], "answer": "提取", "explanation_vi": "'提取信息/记忆' (truy xuất/gọi ra từ trí nhớ) là thuật ngữ tâm lý học nhận thức chuẩn."}
        ]
    },
    {
        "id": "H5C-004", "topic": "Tái sử dụng đồ cũ",
        "text": "过去，家电或家具一旦出现小故障，人们首先想到的是找师傅修一修继续用；而如今商品价格相对便宜，不少人干脆直接换新。这种做法虽然省心，却在无形中造成了严重的资源（1）。近年来，社区里悄然兴起了一批环保维修公益站，志愿者们免费帮邻居修理小电器，既（2）了物品的使用寿命，也重新（3）了人们勤俭节约的环保意识。",
        "blanks": [
            {"idx": 1, "options": ["浪费", "消费", "费用", "花费"], "answer": "浪费", "explanation_vi": "'造成资源浪费' (gây lãng phí tài nguyên) là cụm cố định HSK 5."},
            {"idx": 2, "options": ["延长", "推迟", "扩展", "拉近"], "answer": "延长", "explanation_vi": "'延长使用寿命' (kéo dài tuổi thọ sử dụng) là kết hợp chuẩn; '推迟' đi với thời gian sự kiện."},
            {"idx": 3, "options": ["唤醒", "提醒", "叫醒", "清醒"], "answer": "唤醒", "explanation_vi": "'唤醒意识' (đánh thức ý thức) là kết hợp văn viết đặc trưng HSK 5."}
        ]
    },
    {
        "id": "H5C-005", "topic": "Giao tiếp nơi công sở",
        "text": "在职场合作中，最消耗团队精力的往往不是任务本身的难度，而是信息传递不畅引发的（1）。布置工作时，如果只说“尽快做好”，每个人对“尽快”的理解可能截然不同。因此，清晰的沟通应当明确具体标准与截止时间，并在必要时以文字形式加以（2）。这样做看似多花了几分钟，实际上却能避免后续大量重复返工，让合作变得更加（3）。",
        "blanks": [
            {"idx": 1, "options": ["误会", "错误", "缺点", "损失"], "answer": "误会", "explanation_vi": "'信息传递不畅引发的误会' (hiểu lầm do truyền đạt thông tin không thông suốt) sát ngữ cảnh nhất."},
            {"idx": 2, "options": ["确认", "承认", "认识", "认为"], "answer": "确认", "explanation_vi": "'以文字形式加以确认' (xác nhận lại bằng văn bản) là cấu trúc công sở tiêu chuẩn."},
            {"idx": 3, "options": ["顺畅", "流利", "痛快", "舒服"], "answer": "顺畅", "explanation_vi": "'合作顺畅' (hợp tác suôn sẻ, trôi chảy); '流利' chỉ dùng cho ngôn ngữ nói."}
        ]
    },
    {
        "id": "H5C-006", "topic": "Bữa cơm gia đình",
        "text": "随着外卖平台高度普及，点开手机就能在半小时内吃到天南海北的菜肴，自己下厨的人似乎越来越少。然而，餐馆里的菜再精致，也很难（1）家里饭菜那种熟悉的味道。一家人围着餐桌一边分享热腾腾的家常菜，一边聊聊白天的趣事，这种面对面的情感（2），正是维系亲情不可或缺的纽带。无论工作多忙，周末留出一顿饭的时间给家人，都显得格外（3）。",
        "blanks": [
            {"idx": 1, "options": ["替代", "交换", "改变", "代表"], "answer": "替代", "explanation_vi": "'很难替代…的味道' (khó thay thế hương vị cơm nhà) chuẩn nghĩa và ngữ pháp."},
            {"idx": 2, "options": ["交流", "交通", "交际", "交换"], "answer": "交流", "explanation_vi": "'情感交流' (giao lưu tình cảm) là cụm cố định; '交际' chỉ xã giao xã hội."},
            {"idx": 3, "options": ["珍贵", "昂贵", "高贵", "宝贵"], "answer": "珍贵", "explanation_vi": "'显得格外珍贵' (trở nên đặc biệt quý giá) tự nhiên khi nói về khoảnh khắc tình cảm."}
        ]
    },
    {
        "id": "H5C-007", "topic": "Lòng kiên nhẫn của nghệ nhân",
        "text": "老林在古镇经营着一家手工木雕铺子，一干就是四十多年。如今机器雕刻几分钟就能批量生产出外形相似的摆件，他却始终（1）一刀一刻纯手工制作。在他看来，机器作品虽然规整，却少了木头温润的呼吸感与匠人的温度。正因为这份近乎执着的坚守，他的作品在收藏界（2）极高，许多外地爱好者甚至愿意排队等上大半年，只为（3）一件心仪的木雕。",
        "blanks": [
            {"idx": 1, "options": ["坚持", "保持", "维持", "支持"], "answer": "坚持", "explanation_vi": "'坚持纯手工制作' (kiên trì làm thủ công hoàn toàn) đi trực tiếp với động từ hành động."},
            {"idx": 2, "options": ["口碑", "名片", "印象", "招牌"], "answer": "口碑", "explanation_vi": "'在收藏界口碑极高' (danh tiếng/uy tín truyền miệng cực cao trong giới sưu tầm)."},
            {"idx": 3, "options": ["定制", "规定", "制定", "决定"], "answer": "定制", "explanation_vi": "'定制一件木雕' (đặt làm riêng một tác phẩm điêu khắc gỗ) khớp hoàn toàn ngữ cảnh."}
        ]
    },
    {
        "id": "H5C-008", "topic": "Khí hậu và trang phục",
        "text": "去高原地区旅游时，很多人只关注白天的阳光明媚，却忽视了当地剧烈的昼夜温差。正午时分穿着短袖还觉得暖和，太阳一下山，寒风立刻扑面而来。如果不提前做好防寒（1），非常容易在旅途中着凉甚至诱发高原反应。经验丰富的领队通常建议游客采用“洋葱式”穿衣法，根据体温变化随时（2）衣物，既轻便灵活，又能有效（3）寒气侵袭。",
        "blanks": [
            {"idx": 1, "options": ["措施", "方法", "手段", "步骤"], "answer": "措施", "explanation_vi": "'做好防寒措施' (làm tốt biện pháp chống lạnh) là cụm kết hợp cố định."},
            {"idx": 2, "options": ["增减", "变化", "调整", "替换"], "answer": "增减", "explanation_vi": "'随时增减衣物' (thêm bớt quần áo bất cứ lúc nào) là cụm cố định tiếng Trung."},
            {"idx": 3, "options": ["抵御", "反对", "拒绝", "防止"], "answer": "抵御", "explanation_vi": "'抵御寒气侵袭' (chống chọi sự xâm nhập của khí lạnh) hợp với tân ngữ trừu tượng '寒气侵袭'."}
        ]
    },
    {
        "id": "H5C-009", "topic": "Lựa chọn nghề nghiệp",
        "text": "每年毕业季，面对众多招聘岗位，不少年轻人都会陷入深深的迷茫。其实，选工作不必追求一步到位，更重要的是看这份职业能否为你提供持续成长的（1）。薪资待遇固然是现实考量，但如果只盯着眼前的几百块差价，却忽略了行业前景与能力积累，长远来看未必划算。趁着年轻多尝试、多反思，才能逐渐（2）真正适合自己的发展（3）。",
        "blanks": [
            {"idx": 1, "options": ["空间", "面积", "地方", "场合"], "answer": "空间", "explanation_vi": "'成长的空间' (không gian phát triển) là kết hợp cố định phổ biến trong nghề nghiệp."},
            {"idx": 2, "options": ["明确", "明白", "确定", "证明"], "answer": "明确", "explanation_vi": "'明确发展方向' (xác định rõ định hướng phát triển) là cụm động-tân ngữ chuẩn HSK 5."},
            {"idx": 3, "options": ["方向", "方面", "方式", "方案"], "answer": "方向", "explanation_vi": "'发展方向' (phương hướng phát triển) ghép chuẩn với động từ '明确'."}
        ]
    },
    {
        "id": "H5C-010", "topic": "Sức mạnh của lời khen",
        "text": "心理学中有一个著名现象：当你真诚地肯定别人的某项优点时，对方往往会朝着你期待的方向变得更加优秀。不过，赞美也是一门学问，空洞敷衍的夸奖反而会让人觉得虚伪。真正打动人心的表扬应当落在具体（1）上，比如称赞同事“你这份数据图表的配色非常清晰”，远比笼统地说“你真棒”更有（2）。学会发掘他人身上的闪光点，不仅能温暖别人，也能让自己在人际交往中（3）更多善意。",
        "blanks": [
            {"idx": 1, "options": ["细节", "部分", "环节", "内容"], "answer": "细节", "explanation_vi": "'落在具体细节上' (đặt vào chi tiết cụ thể) đối lập trực tiếp với '笼统' (chung chung)."},
            {"idx": 2, "options": ["说服力", "吸引力", "竞争力", "影响力"], "answer": "说服力", "explanation_vi": "'更有说服力' (có sức thuyết phục hơn) phù hợp khi khen kèm dẫn chứng cụ thể."},
            {"idx": 3, "options": ["收获", "得到", "收集", "接受"], "answer": "收获", "explanation_vi": "'收获善意' (gặt hái thiện ý) mang sắc thái văn viết tự nhiên và giàu cảm xúc."}
        ]
    },
    {
        "id": "H5C-011", "topic": "Thư viện cộng đồng",
        "text": "近年来，许多城市在居民区和公园角落建起了一座座精致的“城市书房”。它们面积虽不大，却全天候刷卡开放，灯光柔和、藏书丰富，彻底（1）了传统图书馆距离远、开放时间受限的局限。下班路过时顺道进去借两本书，或者周末带孩子在窗边静静阅读，已成为不少市民喜爱的休闲（2）。这些遍布街头的阅读空间，正悄然（3）着整座城市的文化气质。",
        "blanks": [
            {"idx": 1, "options": ["打破", "打断", "打败", "打击"], "answer": "打破", "explanation_vi": "'打破局限' (phá vỡ giới hạn) là cụm kết hợp cố định HSK 5."},
            {"idx": 2, "options": ["方式", "方法", "形式", "模式"], "answer": "方式", "explanation_vi": "'休闲方式' (hình thức/cách thức thư giãn) là cụm từ tự nhiên nhất."},
            {"idx": 3, "options": ["滋养", "培养", "营养", "保养"], "answer": "滋养", "explanation_vi": "'滋养文化气质' (nuôi dưỡng khí chất văn hóa) là lối diễn đạt văn viết rất chuẩn."}
        ]
    },
    {
        "id": "H5C-012", "topic": "Thói quen vận động",
        "text": "许多人办了健身卡之后，头两个星期热情高涨，几乎天天去报到，可一个月后就再也见不到人影。究其原因，大多是一开始给自己定下的训练强度过大，导致肌肉酸痛难忍，心里渐渐产生（1）情绪。想要让运动变成长期习惯，最重要的是循序渐进，选择自己真正感兴趣的项目。只要把运动当成释放压力的享受，而不是苦差事，坚持下去就不再需要苦苦（2）意志力，身体也会回馈给你充沛的（3）。",
        "blanks": [
            {"idx": 1, "options": ["抵触", "反对", "拒绝", "冲突"], "answer": "抵触", "explanation_vi": "'产生抵触情绪' (nảy sinh tâm lý bài xích/ngại ngần) là cụm kết hợp cố định."},
            {"idx": 2, "options": ["消耗", "消费", "浪费", "减少"], "answer": "消耗", "explanation_vi": "'消耗意志力' (tiêu hao ý chí) là cụm tâm lý học hành vi rất phổ biến."},
            {"idx": 3, "options": ["精力", "力气", "能力", "实力"], "answer": "精力", "explanation_vi": "'充沛的精力' (tinh lực dồi dào) là kết hợp định ngữ–trung tâm ngữ cố định."}
        ]
    },
    {
        "id": "H5C-013", "topic": "Du lịch sinh thái",
        "text": "如今，走马观花式的打卡旅游正逐渐失宠，越来越多游客倾向于深入乡村田野，体验慢节奏的生态之旅。住进依山傍水的民宿，跟着当地农户采摘时令蔬果、学做传统小吃，让人仿佛重新与土地建立了（1）。这种旅游模式不仅满足了都市人亲近自然的（2），也为偏远乡村带来了稳定的经济收入，实现了生态保护与农民增收的双重（3）。",
        "blanks": [
            {"idx": 1, "options": ["联系", "关系", "结合", "接触"], "answer": "联系", "explanation_vi": "'与土地建立联系' (thiết lập sự gắn kết với đất đai) là cụm diễn đạt tự nhiên nhất."},
            {"idx": 2, "options": ["渴望", "希望", "期望", "愿望"], "answer": "渴望", "explanation_vi": "'满足…的渴望' (đáp ứng niềm khao khát gần gũi thiên nhiên) phù hợp cấu trúc danh từ."},
            {"idx": 3, "options": ["效益", "效果", "效率", "利益"], "answer": "效益", "explanation_vi": "'双重效益' (lợi ích kép về sinh thái và kinh tế) chuẩn văn phong báo chí HSK 5."}
        ]
    },
    {
        "id": "H5C-014", "topic": "Thất bại và trưởng thành",
        "text": "没有任何一项伟大的发明是一蹴而就的。翻开科学史，绝大多数突破都是在无数次实验受挫之后才最终（1）的。当实验数据与预期不符时，急于否定自己毫无用处，冷静排查每一个环节的偏差，往往能意外揭开隐藏的规律。正因如此，成熟的科研人员从不把失败视为终点，而是将其看作通向真理的必经（2）。保持这份豁达与韧性，人生道路上的风浪便难以将你（3）。",
        "blanks": [
            {"idx": 1, "options": ["诞生", "出生", "发生", "生产"], "answer": "诞生", "explanation_vi": "'突破/发明诞生' (sự đột phá/phát minh ra đời) là cách dùng trang trọng đúng văn viết."},
            {"idx": 2, "options": ["阶段", "时期", "时代", "段落"], "answer": "阶段", "explanation_vi": "'必经阶段' (giai đoạn tất yếu phải trải qua) là cụm cố định."},
            {"idx": 3, "options": ["击倒", "打倒", "推倒", "摔倒"], "answer": "击倒", "explanation_vi": "'将你击倒' (đánh gục bạn bởi sóng gió) là cách dùng ẩn dụ chuẩn xác nhất."}
        ]
    },
    {
        "id": "H5C-015", "topic": "Bảo vệ ngôn ngữ mẹ đẻ",
        "text": "在互联网时代，各种简短搞笑的网络流行语层出不穷，它们用起来轻松风趣，很快便在年轻人中间广为（1）。然而，如果无论什么场合都习惯用几个固定热词来代替丰富的书面表达，久而久之，人们的语言组织能力可能会变得越来越（2）。网络语言可以作为日常聊天的调味剂，但我们依然应当多读经典著作，用心（3）母语本身的优美与深邃。",
        "blanks": [
            {"idx": 1, "options": ["流传", "流动", "流行", "传染"], "answer": "流传", "explanation_vi": "'广为流传' (được lan truyền rộng rãi) là cụm cố định 4 chữ trang trọng."},
            {"idx": 2, "options": ["贫乏", "贫困", "缺乏", "稀少"], "answer": "贫乏", "explanation_vi": "'语言贫乏' (ngôn ngữ nghèo nàn) đi đúng với năng lực diễn đạt; '贫困' chỉ kinh tế."},
            {"idx": 3, "options": ["体会", "体验", "领会", "了解"], "answer": "体会", "explanation_vi": "'用心体会…的优美与深邃' (cảm nhận bằng cả tấm lòng vẻ đẹp sâu sắc của tiếng mẹ đẻ)."}
        ]
    },
    {
        "id": "H5C-016", "topic": "Khoa học giấc ngủ",
        "text": "很多人习惯在周末一口气睡到中午，试图把工作日欠下的睡眠时间全部（1）回来。可奇怪的是，补觉结束后反而觉得头昏脑胀、浑身乏力。睡眠专家解释说，人体内部有一套精密的生物钟，周末突然打乱起床时间，就像经历了一次小型“倒时差”，会直接（2）正常的节律。想要真正缓解疲劳，与其周末过度赖床，不如工作日尽量固定入睡时间，并辅以短暂的午间（3）。",
        "blanks": [
            {"idx": 1, "options": ["补", "还", "找", "收"], "answer": "补", "explanation_vi": "'把睡眠时间补回来' (bù lại thời gian ngủ bị thiếu) ăn khớp với cụm '补觉' ở câu sau."},
            {"idx": 2, "options": ["干扰", "打扰", "妨碍", "阻挡"], "answer": "干扰", "explanation_vi": "'干扰正常节律' (làm nhiễu nhịp sinh học bình thường) là thuật ngữ khoa học chuẩn."},
            {"idx": 3, "options": ["小憩", "休息", "睡眠", "安静"], "answer": "小憩", "explanation_vi": "'短暂的午间小憩' (giấc nghỉ trưa ngắn) rất khớp văn phong viết HSK 5."}
        ]
    },
    {
        "id": "H5C-017", "topic": "Kỹ năng lắng nghe",
        "text": "当朋友向你倾诉烦心事时，你通常会怎么做？很多人出于好心，还没等对方把话说完，就急着分析对错并给出各种（1）。其实，处于情绪低谷的人，当下最需要的往往不是冷冰冰的道理，而是被理解、被接纳的安全感。静静地坐在旁边，专注地听对方把委屈倾吐出来，偶尔点头表示（2），有时比长篇大论的劝解更能带来（3）。",
        "blanks": [
            {"idx": 1, "options": ["建议", "主张", "命令", "条件"], "answer": "建议", "explanation_vi": "'给出各种建议' (đưa ra đủ loại lời khuyên) phù hợp ngữ cảnh bạn bè tâm sự."},
            {"idx": 2, "options": ["赞同", "认可", "共鸣", "理解"], "answer": "理解", "explanation_vi": "'表示理解' (tỏ ý thấu hiểu) gắn trực tiếp với câu trước '最需要的是被理解'."},
            {"idx": 3, "options": ["安慰", "安稳", "安全", "平静"], "answer": "安慰", "explanation_vi": "'带来安慰' (mang lại sự an ủi) là cụm kết hợp tự nhiên nhất."}
        ]
    },
    {
        "id": "H5C-018", "topic": "Cây xanh đô thị",
        "text": "走在绿树成荫的大道上，不仅视觉上赏心悦目，夏天的体感温度也明显比光秃秃的柏油路低好几度。城市绿化远远不只是“种几棵树好看”那么简单，茂密的植物能吸收空气中的粉尘、降低交通噪音，还在调节局部气候方面（1）着重要作用。因此，现代城市规划越来越重视打造口袋公园和屋顶花园，努力让居民推窗见绿、出门入园，切实（2）城市生活的（3）。",
        "blanks": [
            {"idx": 1, "options": ["发挥", "发表", "发展", "发扬"], "answer": "发挥", "explanation_vi": "'发挥着重要作用' (phát huy vai trò quan trọng) là cụm kết hợp bất di bất dịch."},
            {"idx": 2, "options": ["提升", "提高", "上升", "增长"], "answer": "提升", "explanation_vi": "'提升…的幸福感/品质' (nâng cao chất lượng/cảm giác hạnh phúc) chuẩn văn phong HSK 5."},
            {"idx": 3, "options": ["品质", "质量", "品格", "性质"], "answer": "品质", "explanation_vi": "'生活品质' (chất lượng/phẩm chất cuộc sống) đi chuẩn với động từ '提升'."}
        ]
    },
    {
        "id": "H5C-019", "topic": "Đọc sách giấy và sách điện tử",
        "text": "电子阅读器轻巧便携，一台机器就能装下几千本书，出差旅行时随身携带极为方便；而纸质书则拥有独特的墨香与翻页手感，更便于读者在页边随时批注、反复（1）。其实，两者之间并没有谁必须取代谁的（2）。精读需要深度思考的学术著作时，可以选择纸质版慢慢品味；而在通勤路上浏览轻松读物时，电子书无疑更具（3）。",
        "blanks": [
            {"idx": 1, "options": ["翻阅", "参观", "观察", "欣赏"], "answer": "翻阅", "explanation_vi": "'反复翻阅' (lật giở đọc đi đọc lại) là động từ chuyên dụng cho sách vở."},
            {"idx": 2, "options": ["冲突", "矛盾", "对立", "争论"], "answer": "冲突", "explanation_vi": "'没有…冲突' (không có sự xung đột loại trừ nhau) tự nhiên nhất."},
            {"idx": 3, "options": ["优势", "优点", "优秀", "优先"], "answer": "优势", "explanation_vi": "'更具优势' (có ưu thế hơn hẳn) là kết hợp cố định HSK 5."}
        ]
    },
    {
        "id": "H5C-020", "topic": "Tinh thần học hỏi suốt đời",
        "text": "科技迭代的速度之快，让许多十年前热门的技能如今已逐渐过时。如果一个人满足于大学时代学到的知识，拒绝接触新事物，很快就会发现自己难以（1）行业的变化。相反，那些始终保持好奇心、乐于向年轻同事请教的人，无论年纪多大都能在职场中（2）活力。说到底，年龄从来不是限制进步的理由，停止思考才是真正的（3）。",
        "blanks": [
            {"idx": 1, "options": ["适应", "适合", "合适", "顺应"], "answer": "适应", "explanation_vi": "'难以适应行业的变化' (khó thích nghi với biến đổi ngành nghề) chuẩn động-tân ngữ."},
            {"idx": 2, "options": ["保持", "坚持", "维持", "保留"], "answer": "保持", "explanation_vi": "'保持活力' (duy trì sức sống/nhiệt huyết) là cụm cố định."},
            {"idx": 3, "options": ["障碍", "故障", "困难", "缺点"], "answer": "障碍", "explanation_vi": "'真正的障碍' (rào cản thực sự) đối ứng chuẩn với '限制进步的理由'."}
        ]
    },
    {
        "id": "H5C-021", "topic": "Văn hóa trà chiều",
        "text": "下午三四点钟，往往是一天中人体精力最容易下滑的时段。此时若强行盯着屏幕硬撑，不仅效率低下，还容易频频出错。许多企业开始鼓励员工在午后停下来休息一刻钟，喝杯热茶、吃点坚果，和邻座同事轻松聊几句。这看似短暂的（1），却能帮助大脑迅速清除倦意，重新（2）专注力。工作如拉弓，懂得适时放松，才能把箭射得更远更（3）。",
        "blanks": [
            {"idx": 1, "options": ["停顿", "停止", "暂停", "停留"], "answer": "停顿", "explanation_vi": "'短暂的停顿' (khoảng dừng ngắn) mang nghĩa tạm nghỉ giữa nhịp làm việc."},
            {"idx": 2, "options": ["恢复", "反复", "答复", "康复"], "answer": "恢复", "explanation_vi": "'恢复专注力' (khôi phục sự tập trung); '康复' chỉ dùng cho hồi phục sức khỏe sau bệnh."},
            {"idx": 3, "options": ["稳", "快", "高", "强"], "answer": "稳", "explanation_vi": "'射得更远更稳' (bắn xa và chuẩn vững hơn) khớp phép ẩn dụ kéo cung."}
        ]
    },
    {
        "id": "H5C-022", "topic": "Hợp tác thương mại",
        "text": "在跨境采购贸易中，买卖双方相隔万里，建立互信往往需要经历漫长的过程。初次合作时，买方通常先下小批量试单，借此全面（1）工厂的品控水平与交货周期。如果供应商能够严格按照样品标准生产，并在遇到物流突发延误时主动如实沟通，而不是一味隐瞒推脱，双方就能很快（2）稳固的伙伴关系。事实证明，透明与诚信永远是外贸长青的（3）。",
        "blanks": [
            {"idx": 1, "options": ["考察", "考试", "考虑", "观察"], "answer": "考察", "explanation_vi": "'考察工厂的品控水平' (khảo sát đánh giá trình độ kiểm soát chất lượng nhà máy)."},
            {"idx": 2, "options": ["建立", "成立", "设立", "建设"], "answer": "建立", "explanation_vi": "'建立伙伴关系' (thiết lập quan hệ đối tác) là kết hợp cố định."},
            {"idx": 3, "options": ["基石", "基础", "原则", "条件"], "answer": "基石", "explanation_vi": "'长青的基石' (hòn đá tảng cho sự trường tồn) rất tự nhiên trong văn phong kinh doanh."}
        ]
    },
    {
        "id": "H5C-023", "topic": "Âm thanh của thiên nhiên",
        "text": "久居繁华闹市，人们的耳朵每天都被汽车鸣笛、工地施工和手机提示音填满。许多失眠者在试过各种方法无果后，意外发现播放雨声、海浪声或林间风声能帮助自己安然入睡。声音学研究指出，这类频率均匀、没有突发刺激的自然白噪音，能够柔和地（1）周围突兀的杂音，让高度戒备的大脑逐渐（2）警惕。或许在人类基因深处，大自然的声音一直是最令人安心的（3）。",
        "blanks": [
            {"idx": 1, "options": ["遮盖", "隐藏", "消除", "覆盖"], "answer": "遮盖", "explanation_vi": "'遮盖周围突兀的杂音' (che lấp tạp âm đột ngột xung quanh) chuẩn thuật ngữ âm thanh học (masking)."},
            {"idx": 2, "options": ["放松", "放下", "放弃", "放开"], "answer": "放松", "explanation_vi": "'放松警惕' (nới lỏng sự cảnh giác) là cụm động-tân ngữ cố định."},
            {"idx": 3, "options": ["信号", "声音", "消息", "符号"], "answer": "信号", "explanation_vi": "'令人安心的信号' (tín hiệu mang lại cảm giác an tâm cho não bộ) tránh lặp từ '声音'."}
        ]
    },
    {
        "id": "H5C-024", "topic": "Giữ lời hứa",
        "text": "生活中有两种人截然不同：一种人喜欢在聚会时拍着胸脯满口答应各种事情，事后却常常推三阻四；另一种人平时说话格外谨慎，从不轻易许诺，可一旦答应下来就必定想方设法（1）。时间久了，人们自然更愿意把重要任务（2）给后者。信用就像一张存折，每一次守信都是在往里面存钱，而一次轻率的失约，就可能让多年积攒的信任（3）大半。",
        "blanks": [
            {"idx": 1, "options": ["兑现", "实现", "表现", "呈现"], "answer": "兑现", "explanation_vi": "'兑现承诺' (thực hiện đúng lời hứa) là cụm kết hợp đặc trưng HSK 5."},
            {"idx": 2, "options": ["托付", "交付", "支付", "应付"], "answer": "托付", "explanation_vi": "'把重要任务托付给…' (gửi gắm/giao phó nhiệm vụ quan trọng cho ai)."},
            {"idx": 3, "options": ["缩水", "减少", "降低", "消失"], "answer": "缩水", "explanation_vi": "'让多年积攒的信任缩水大半' (làm niềm tin tích lũy nhiều năm hao hụt quá nửa) khớp hình ảnh sổ tiết kiệm."}
        ]
    },
    {
        "id": "H5C-025", "topic": "Tâm lý so sánh",
        "text": "刷社交媒体时，我们总能看到别人升职加薪、环游世界的精彩瞬间，不知不觉间就容易产生焦虑和自卑。其实，绝大多数人在网上展示的只是经过精心挑选的高光片段，背后的疲惫与辛酸很少会被（1）出来。拿别人的“精选集”去对比自己琐碎的日常生活，本身就是一场极不公平的（2）。把目光收回到自身，只要今天的自己比昨天多懂了一点、更稳了一步，就值得为自己（3）。",
        "blanks": [
            {"idx": 1, "options": ["呈现", "出现", "发现", "体现"], "answer": "呈现", "explanation_vi": "'被呈现出来' (được trưng bày/thể hiện ra trên mạng xã hội)."},
            {"idx": 2, "options": ["较量", "比赛", "比较", "竞争"], "answer": "比较", "explanation_vi": "'一场极不公平的比较' (một sự so sánh cực kỳ bất công) ăn khớp trực tiếp với '对比'."},
            {"idx": 3, "options": ["喝彩", "庆祝", "欢呼", "鼓掌"], "answer": "喝彩", "explanation_vi": "'为自己喝彩' (tự cổ vũ/tán thưởng bản thân) là cách diễn đạt giàu sắc thái văn viết."}
        ]
    },
    {
        "id": "H5C-026", "topic": "Bảo tồn cổ tích",
        "text": "一座城市如果没有古街和老建筑，纵然高楼林立，也难免显得千篇一律。老街巷承载着几代人的集体记忆，青石板、老茶馆和斑驳的砖墙，都是无法用钢筋水泥轻易（1）的历史印记。好在近年来城市更新理念日趋成熟，越来越多地方放弃了大拆大建的粗放做法，转而采取“微改造”方式，在改善居民居住条件的同时，最大限度地（2）了历史街区的原有（3）。",
        "blanks": [
            {"idx": 1, "options": ["复制", "模仿", "重复", "翻版"], "answer": "复制", "explanation_vi": "'无法轻易复制的历史印记' (dấu ấn lịch sử không thể dễ dàng sao chép)."},
            {"idx": 2, "options": ["保留", "保护", "保存", "留念"], "answer": "保留", "explanation_vi": "'最大限度地保留原有风貌' (giữ lại tối đa diện mạo vốn có) là cụm cố định trong bảo tồn đô thị."},
            {"idx": 3, "options": ["风貌", "风景", "外貌", "面貌"], "answer": "风貌", "explanation_vi": "'历史街区的原有风貌' (diện mạo phong vị vốn có của khu phố lịch sử)."}
        ]
    },
    {
        "id": "H5C-027", "topic": "Bí quyết làm việc tập trung",
        "text": "明明在书桌前坐了整整一上午，真正写出来的文字却寥寥无几——这种低效体验许多人都深有同感。仔细回想，每隔十分钟弹出的聊天提醒和新闻推送，把原本连贯的思考（1）得支离破碎。心理学证实，大脑每次被打断后，重新进入深度专注平均需要二十多分钟。因此，处理重要任务时，不妨干脆开启手机免打扰模式，为自己划出一段不受外界（2）的“黄金时间”，效率往往能（3）翻倍。",
        "blanks": [
            {"idx": 1, "options": ["切割", "分开", "打破", "撕碎"], "answer": "切割", "explanation_vi": "'把连贯的思考切割得支离破碎' (chia cắt dòng tư duy liền mạch thành vụn vỡ)."},
            {"idx": 2, "options": ["打扰", "影响", "破坏", "阻止"], "answer": "打扰", "explanation_vi": "'不受外界打扰' (không bị ngoại cảnh quấy rầy) đối ứng trực tiếp với '免打扰模式'."},
            {"idx": 3, "options": ["轻松", "轻易", "随便", "简单"], "answer": "轻松", "explanation_vi": "'效率往往能轻松翻倍' (hiệu suất thường dễ dàng tăng gấp đôi) mang sắc thái tích cực tự nhiên."}
        ]
    },
    {
        "id": "H5C-028", "topic": "Tình nguyện cứu hộ động vật",
        "text": "去年冬天，小区花园里出现了一只受了伤的流浪猫，躲在灌木丛里瑟瑟发抖。热心的王阿姨发现后，立刻联系几位邻居合力将它送去动物医院治疗。在大家的细心（1）下，小猫的腿伤很快痊愈，毛发也变得光亮柔顺。后来，一位刚搬来的年轻姑娘主动提出收养它，给了它一个温暖安稳的家。这场小小的爱心接力，不仅（2）了一条鲜活的小生命，也让平日里少有往来的邻里之间多了几分（3）。",
        "blanks": [
            {"idx": 1, "options": ["照料", "照顾", "看管", "管理"], "answer": "照料", "explanation_vi": "'在大家的细心照料下' (dưới sự chăm sóc chu đáo của mọi người) văn viết chuẩn hơn cho động vật/người bệnh."},
            {"idx": 2, "options": ["挽救", "救助", "抢救", "拯救"], "answer": "挽救", "explanation_vi": "'挽救了一条小生命' (cứu vãn một sinh mệnh bé nhỏ) là cụm cố định HSK 5."},
            {"idx": 3, "options": ["温情", "热情", "感情", "心情"], "answer": "温情", "explanation_vi": "'多了几分温情' (thêm phần ấm áp tình người giữa hàng xóm)."}
        ]
    },
]

# --- Embedded: part_hsk5_cloze_b.py ---
# HSK 5 Cloze Passages Part B: 27 passages (H5C-029 .. H5C-055), 3 blanks each

HSK5_CLOZE_B = [
    {
        "id": "H5C-029", "topic": "Học nấu ăn từ mẹ",
        "text": "离家上大学之前，我连番茄炒蛋都不会做，总觉得厨房里油烟重又麻烦。独自在外工作后，吃了大半年外卖，心里越发想念家里清淡可口的家常菜。于是我趁假期跟着妈妈学做几道拿手菜，从选菜、切丝到掌握（1），一步步记在手机里。如今回到出租屋，下班后系上围裙给自己炖一锅热汤，不仅吃得健康实惠，连漂泊在外的孤独感也随之（2）了许多。原来好好做一顿饭，也是认真（3）生活的方式。",
        "blanks": [
            {"idx": 1, "options": ["火候", "温度", "气候", "热度"], "answer": "火候", "explanation_vi": "'掌握火候' (nắm vững độ lửa/thời gian đun nấu) là cụm chuyên dụng nấu ăn."},
            {"idx": 2, "options": ["消散", "消灭", "消失", "消耗"], "answer": "消散", "explanation_vi": "'孤独感消散了许多' (cảm giác cô đơn tan biến đi nhiều) hợp với cảm xúc trừu tượng."},
            {"idx": 3, "options": ["对待", "处理", "面对", "迎接"], "answer": "对待", "explanation_vi": "'认真对待生活' (đối đãi nghiêm túc với cuộc sống) là cụm kết hợp cố định."}
        ]
    },
    {
        "id": "H5C-030", "topic": "Tác dụng của tiếng cười",
        "text": "古人常说“笑一笑，十年少”，这并非毫无根据的夸张。现代医学观察表明，发自内心的开怀大笑能够促使大脑分泌令人愉悦的物质，有效降低压力激素水平，同时还能带动面部和腹部的数十块肌肉一起（1）。在紧张的工作间隙，和同事分享一则幽默小故事，往往能瞬间（2）办公室沉闷的气氛。遇到顺境时微笑分享，身处逆境时也能保持一份（3）自嘲，人生路会走得更从容。",
        "blanks": [
            {"idx": 1, "options": ["舒展", "发展", "展开", "延伸"], "answer": "舒展", "explanation_vi": "'带动肌肉舒展' (giúp các nhóm cơ giãn nở thư giãn) tự nhiên nhất."},
            {"idx": 2, "options": ["缓和", "温暖", "平静", "柔和"], "answer": "缓和", "explanation_vi": "'缓和沉闷的气氛' (làm dịu bầu không khí trầm lắng) chuẩn động-tân ngữ."},
            {"idx": 3, "options": ["幽默", "乐观", "轻松", "滑稽"], "answer": "幽默", "explanation_vi": "'幽默自嘲' (tự trào một cách hài hước) mang sắc thái tích cực; '滑稽' mang nghĩa lố bịch."}
        ]
    },
    {
        "id": "H5C-031", "topic": "Thói quen đọc nhãn thực phẩm",
        "text": "逛超市买零食时，很多人只看包装上的宣传标语，看见“低脂”“无蔗糖”几个大字就放心放进购物车。殊不知，有些标榜低脂的产品为了保证口感，反而添加了大量糖分或食品添加剂。营养师提醒消费者，选购包装食品时务必养成翻看背面配料表和营养成分表的习惯。配料表通常按含量从高到低（1），排在前三位的成分往往（2）了这款食品的真实营养价值。多花十秒钟辨别，就能为全家饮食把好健康（3）。",
        "blanks": [
            {"idx": 1, "options": ["排列", "排队", "安排", "列举"], "answer": "排列", "explanation_vi": "'按含量从高到低排列' (sắp xếp theo thứ tự hàm lượng từ cao xuống thấp)."},
            {"idx": 2, "options": ["决定", "规定", "确定", "制定"], "answer": "决定", "explanation_vi": "'决定了真实营养价值' (quyết định giá trị dinh dưỡng thực sự)."},
            {"idx": 3, "options": ["关口", "门口", "路口", "出口"], "answer": "关口", "explanation_vi": "'把好健康关口' (gác chặt chốt chặn sức khỏe) là cụm cố định báo chí."}
        ]
    },
    {
        "id": "H5C-032", "topic": "Sức hấp dẫn của kịch nói",
        "text": "与经过后期剪辑和特效包装的电影不同，话剧舞台上的一切都发生在观众眼前的真实时空里，没有任何重拍的机会。演员的每一句台词、每一个细微眼神，都会直接（1）到台下观众的情感深处，而观众的笑声、掌声乃至屏息凝神，也会实时反过来激励演员的表演。正是这种独一无二的现场（2），让话剧在短视频盛行的今天依然拥有不可替代的艺术（3）。",
        "blanks": [
            {"idx": 1, "options": ["触动", "感动", "推动", "震动"], "answer": "触动", "explanation_vi": "'触动到情感深处' (chạm tới sâu thẳm cảm xúc) đi chuẩn với bổ ngữ xu hướng '到'."},
            {"idx": 2, "options": ["互动", "活动", "运动", "行动"], "answer": "互动", "explanation_vi": "'现场互动' (tương tác trực tiếp hai chiều tại sân khấu giữa diễn viên và khán giả)."},
            {"idx": 3, "options": ["魅力", "能力", "动力", "实力"], "answer": "魅力", "explanation_vi": "'不可替代的艺术魅力' (sức hấp dẫn nghệ thuật không thể thay thế)."}
        ]
    },
    {
        "id": "H5C-033", "topic": "Văn hóa xếp hàng",
        "text": "在车站、景区或网红餐馆门前，人们常常需要排起长长的队伍。过去偶尔还能见到有人试图插队，引发旁人的不满甚至争执；而如今，自觉排队、保持适当间距已成为绝大多数人的日常习惯。守秩序表面上看似乎多等了几分钟，实际上却大大（1）了争抢带来的混乱与耗时，让每个人都能以更公平、更体面的方式（2）服务。一个社会的文明程度，往往就（3）在这些不起眼的公共细节里。",
        "blanks": [
            {"idx": 1, "options": ["减少", "缩短", "降低", "消除"], "answer": "减少", "explanation_vi": "'减少争抢带来的混乱与耗时' (giảm thiểu sự hỗn loạn và tốn thời gian)."},
            {"idx": 2, "options": ["享受", "接受", "感受", "忍受"], "answer": "享受", "explanation_vi": "'享受服务' (tận hưởng dịch vụ) là cụm kết hợp tự nhiên nhất."},
            {"idx": 3, "options": ["体现", "表现", "发现", "出现"], "answer": "体现", "explanation_vi": "'文明程度体现在细节里' (trình độ văn minh thể hiện trong các chi tiết)."}
        ]
    },
    {
        "id": "H5C-034", "topic": "Lập kế hoạch tài chính",
        "text": "很多刚踏入社会的年轻人觉得自己薪水不高，根本谈不上理财，于是习惯了“月光”消费。其实，理财的核心并不在于本金有多雄厚，而在于尽早建立科学的收支（1）。把每月收入按比例分为日常开销、应急储备和长期投资三部分，哪怕初期每月只能存下几百元，日积月累也会形成一笔可观的（2）。手里有了应急资金，面对职业变动或突发状况时，心里才会更有（3）。",
        "blanks": [
            {"idx": 1, "options": ["观念", "观点", "想法", "意见"], "answer": "观念", "explanation_vi": "'建立科学的收支观念' (hình thành quan niệm thu chi khoa học)."},
            {"idx": 2, "options": ["积蓄", "积累", "收藏", "储藏"], "answer": "积蓄", "explanation_vi": "'一笔可观的积蓄' (một khoản tiền tích góp đáng kể) đi đúng với lượng từ '一笔'."},
            {"idx": 3, "options": ["底气", "勇气", "力气", "运气"], "answer": "底气", "explanation_vi": "'心里更有底气' (trong lòng vững dạ/tự tin hơn hẳn vì có chỗ dựa tài chính)."}
        ]
    },
    {
        "id": "H5C-035", "topic": "Cây cầu nối thế hệ",
        "text": "智能手机让年轻人的生活无比便利，但对于不少银发老人来说，扫码点餐、网上挂号却成了令人头疼的“数字鸿沟”。最近，社区志愿者每周六都会在活动中心开办免费培训班，手把手教老人使用微信视频、线上缴费和防范电信诈骗。老人们戴着老花镜认真记笔记的模样，让人格外动容。科技发展的终极目的，应当是让不同年龄层的人都能平等（1）便利，而不是把走得慢的人（2）在时代之外。多一份耐心陪伴，就能帮长辈轻松（3）这道障碍。",
        "blanks": [
            {"idx": 1, "options": ["共享", "共同", "分享", "享用"], "answer": "共享", "explanation_vi": "'平等共享便利' (cùng hưởng lợi ích công nghệ một cách bình đẳng)."},
            {"idx": 2, "options": ["抛弃", "丢弃", "放弃", "遗忘"], "answer": "抛弃", "explanation_vi": "'抛弃在时代之外' (bỏ rơi bên ngoài dòng chảy thời đại) là cụm văn viết chuẩn."},
            {"idx": 3, "options": ["跨越", "越过", "通过", "经过"], "answer": "跨越", "explanation_vi": "'跨越障碍/鸿沟' (vượt qua rào cản/khoảng cách số) là kết hợp cố định."}
        ]
    },
    {
        "id": "H5C-036", "topic": "Mùa thu hoạch nông sản",
        "text": "金秋十月，果园里的苹果和梨挂满枝头，空气中弥漫着诱人的果香。过去交通闭塞，丰收时节果农最担心的不是果子不好吃，而是鲜果运不出去、卖不上好价钱。如今，冷链物流直接开到了村口，村里的年轻人还搭起了助农直播间，把现摘的优质水果直接送到全国各地消费者的餐桌上。电商与现代物流的结合，彻底（1）了优质农产品的销售（2），让辛勤劳作一整年的果农脸上绽放出灿烂的（3）。",
        "blanks": [
            {"idx": 1, "options": ["拓宽", "扩大", "展开", "放宽"], "answer": "拓宽", "explanation_vi": "'拓宽销售渠道' (mở rộng kênh tiêu thụ) là kết hợp cố định HSK 5."},
            {"idx": 2, "options": ["渠道", "道路", "路线", "方向"], "answer": "渠道", "explanation_vi": "'销售渠道' (kênh bán hàng/tiêu thụ) là thuật ngữ thương mại chuẩn."},
            {"idx": 3, "options": ["笑容", "笑话", "笑声", "微笑"], "answer": "笑容", "explanation_vi": "'脸上绽放出灿烂的笑容' (trên gương mặt nở nụ cười rạng rỡ)."}
        ]
    },
    {
        "id": "H5C-037", "topic": "Kiến trúc chống nóng cổ đại",
        "text": "在没有空调和电风扇的古代，人们是怎么度过炎炎夏日的？走进南方传统的徽派老宅，你就会惊叹于古人的环保智慧。高高的马头墙能有效遮挡烈日直射，宅院中央精巧的“天井”则形成自然空气对流，将室外清凉的风引入室内，同时把闷热空气（1）出去。这些顺应自然规律的建筑设计，既节约能源又冬暖夏凉，至今仍为现代绿色建筑提供着宝贵的（2），令人由衷（3）。",
        "blanks": [
            {"idx": 1, "options": ["排出", "发出", "推出", "取出"], "answer": "排出", "explanation_vi": "'把闷热空气排出去' (đẩy/thoát không khí oi bức ra ngoài) chuẩn ngữ cảnh thông gió."},
            {"idx": 2, "options": ["借鉴", "参考", "模仿", "例子"], "answer": "借鉴", "explanation_vi": "'提供宝贵的借鉴' (cung cấp bài học tham khảo quý báu) rất trang trọng."},
            {"idx": 3, "options": ["佩服", "羡慕", "满意", "尊重"], "answer": "佩服", "explanation_vi": "'令人由衷佩服' (khiến người ta khâm phục từ tận đáy lòng) là cụm cố định."}
        ]
    },
    {
        "id": "H5C-038", "topic": "Giá trị của sự im lặng",
        "text": "在社交场合中，许多人害怕冷场，总觉得必须不停找话题才能显得热情大方。但实际上，过度的客套和闲聊有时反而让人疲惫不堪。真正默契的关系，往往经得起安静的（1）——两个人并肩坐着，各自看书或发呆，即便一言不发也不会觉得尴尬。学会在合适的时候保持沉默，给彼此留出呼吸和思考的余地，是一种难得的社交（2），也能让重要的话语在开口时更有（3）。",
        "blanks": [
            {"idx": 1, "options": ["考验", "考试", "检查", "试验"], "answer": "考验", "explanation_vi": "'经得起考验' (chịu đựng được thử thách của sự im lặng) là cụm cố định."},
            {"idx": 2, "options": ["智慧", "聪明", "智力", "知识"], "answer": "智慧", "explanation_vi": "'社交智慧' (trí tuệ ứng xử xã hội); '聪明' là tính từ không đứng sau '社交' làm danh từ."},
            {"idx": 3, "options": ["分量", "重量", "数量", "质量"], "answer": "分量", "explanation_vi": "'话语更有分量' (lời nói có sức nặng hơn) là cách dùng ẩn dụ chuẩn HSK 5."}
        ]
    },
    {
        "id": "H5C-039", "topic": "Phân loại rác thải",
        "text": "推行垃圾分类初期，不少居民觉得要把厨余垃圾、可回收物和其他垃圾逐一分开实在太繁琐。为了帮大家顺利过渡，社区在每个投放点安排了引导员耐心讲解，并印制了图文并茂的分类指南贴在电梯口。短短几个月下来，大家从最初的“嫌麻烦”变成了如今的“随手分”，小区环境明显变得更加整洁，连夏天的异味也大大（1）。实践证明，只要引导得法，好习惯完全可以在潜移默化中（2），惠及每一位（3）。",
        "blanks": [
            {"idx": 1, "options": ["减轻", "减少", "缩小", "减慢"], "answer": "减轻", "explanation_vi": "'异味大大减轻' (mùi hôi giảm nhẹ rõ rệt) là kết hợp chuẩn cho mùi/triệu chứng/gánh nặng."},
            {"idx": 2, "options": ["养成", "形成", "造成", "构成"], "answer": "养成", "explanation_vi": "'养成好习惯' (hình thành/rèn luyện thói quen tốt) là cụm động-tân ngữ cố định."},
            {"idx": 3, "options": ["居民", "公民", "人民", "民众"], "answer": "居民", "explanation_vi": "'惠及每一位居民' (mang lại lợi ích cho mọi cư dân) khớp bối cảnh '小区/社区'."}
        ]
    },
    {
        "id": "H5C-040", "topic": "Sức mạnh của câu chuyện",
        "text": "同样一个道理，如果只用生硬的条文反复说教，听众往往左耳进右耳出；可要是把它编织进一个跌宕起伏的真实故事里，人们不仅听得津津有味，多年后还能清晰记得。这是因为人类大脑天生擅长通过人物遭遇来（1）情感共鸣。无论是在课堂教学、产品推广还是跨文化交流中，学会用生动具体的故事替代枯燥说教，都能让信息传递事半功倍，在听众心里留下深刻（2），从而更有效地（3）共识。",
        "blanks": [
            {"idx": 1, "options": ["产生", "发生", "生产", "出生"], "answer": "产生", "explanation_vi": "'产生情感共鸣' (nảy sinh sự đồng cảm) là cụm cố định."},
            {"idx": 2, "options": ["烙印", "印章", "痕迹", "回忆"], "answer": "烙印", "explanation_vi": "'在心里留下深刻烙印' (để lại dấu ấn sâu đậm trong lòng)."},
            {"idx": 3, "options": ["达成", "完成", "形成", "造成"], "answer": "达成", "explanation_vi": "'达成共识' (đạt được đồng thuận) là cụm kết hợp bất di bất dịch HSK 5."}
        ]
    },
    {
        "id": "H5C-041", "topic": "Nghệ thuật gói quà",
        "text": "在日本和中国的传统礼仪中，包装礼物本身就蕴含着深厚的敬意。精致素雅的纸盒、打得工整美观的丝带，都在无声地传达着送礼人的诚意。不过，近些年市场上也出现了不少“过度包装”的乱象：几块小小的月饼，外面却套着三四层金属盒与泡沫衬垫，价格翻倍不说，拆完后还制造了一大堆难以回收的垃圾。如今，简约环保的礼盒重新受到（1），人们越来越清醒地认识到，礼品的价值核心在于内在（2），而非华而不实的（3）。",
        "blanks": [
            {"idx": 1, "options": ["追捧", "欢迎", "支持", "表扬"], "answer": "追捧", "explanation_vi": "'受到追捧' (được săn đón/ưa chuộng mạnh) phù hợp xu hướng tiêu dùng hiện đại."},
            {"idx": 2, "options": ["品质", "素质", "本质", "性质"], "answer": "品质", "explanation_vi": "'内在品质' (chất lượng bên trong của sản phẩm) đối ứng với bao bì bên ngoài."},
            {"idx": 3, "options": ["外表", "表面", "外观", "封面"], "answer": "外表", "explanation_vi": "'华而不实的外表' (vẻ ngoài hào nhoáng nhưng rỗng tuếch) là cụm rất chuẩn."}
        ]
    },
    {
        "id": "H5C-042", "topic": "Quản lý căng thẳng",
        "text": "适度的压力其实并非坏事，它能促使我们在截止日期前集中精力、挖掘潜能。真正危害健康的，是那种长期得不到（1）的慢性焦虑。当你觉得思绪混乱、喘不过气时，不妨先拿出一张白纸，把所有让你担忧的事情逐条写下来，再区分哪些是自己能控制的，哪些是无法掌控的。把精力集中到可控事项上并立即行动，无力的焦虑感就会迅速（2）为踏实的（3）。",
        "blanks": [
            {"idx": 1, "options": ["释放", "解放", "开放", "排放"], "answer": "释放", "explanation_vi": "'压力/焦虑得到释放' (áp lực/lo âu được giải tỏa) là cụm cố định tâm lý học."},
            {"idx": 2, "options": ["转化", "变化", "交换", "改换"], "answer": "转化", "explanation_vi": "'转化为…' (chuyển hóa từ trạng thái này sang trạng thái khác)."},
            {"idx": 3, "options": ["掌控感", "幸福感", "自豪感", "荣誉感"], "answer": "掌控感", "explanation_vi": "'踏实的掌控感' (cảm giác làm chủ vững vàng) tương ứng trực tiếp với '可控事项'."}
        ]
    },
    {
        "id": "H5C-043", "topic": "Vườn bách thảo mùa hè",
        "text": "周末清晨，植物园里游人尚少，空气中飘散着松柏与泥土混合的清香。沿着蜿蜒的木栈道漫步，既能看见高大挺拔的古树，也能在温室里欣赏到来自热带雨林的奇花异草。每株植物旁都立着精致的科普铭牌，扫码还能收听语音讲解，让人在放松游览的同时轻松（1）植物知识。对于长期困在写字楼里的都市人而言，这里就像一座触手可及的“天然氧吧”，每次走一圈都觉得身心彻底（2），充满新的（3）。",
        "blanks": [
            {"idx": 1, "options": ["汲取", "吸收", "获取", "学习"], "answer": "汲取", "explanation_vi": "'汲取知识' (tiếp thu/hấp thụ tri thức) giàu sắc thái văn viết HSK 5."},
            {"idx": 2, "options": ["焕然一新", "一帆风顺", "不可思议", "理所当然"], "answer": "焕然一新", "explanation_vi": "'身心焕然一新' (thân tâm tươi mới hoàn toàn) khớp ngữ cảnh thư giãn thiên nhiên."},
            {"idx": 3, "options": ["生机", "机会", "生命", "生活"], "answer": "生机", "explanation_vi": "'充满新的生机' (tràn đầy sức sống mới) hài hòa với chủ đề vườn thực vật."}
        ]
    },
    {
        "id": "H5C-044", "topic": "Thủ công gốm sứ",
        "text": "景德镇的陶瓷之所以享誉世界，不仅因为当地盛产优质高岭土，更离不开一代代匠人精益求精的工艺（1）。一块普通的泥巴要经过拉坯、利坯、施釉、烧制等七十二道工序，稍有疏忽就可能在高温窑火中变形开裂。如今，不少美院毕业的年轻人扎根于此，将现代极简审美与传统青花技艺巧妙（2），创作出既具收藏价值又适合日常使用的茶具，让千年瓷都焕发出崭新的（3）。",
        "blanks": [
            {"idx": 1, "options": ["传承", "传递", "传达", "传播"], "answer": "传承", "explanation_vi": "'工艺传承' (sự kế thừa và truyền nối nghề thủ công qua nhiều thế hệ)."},
            {"idx": 2, "options": ["融合", "混合", "联合", "配合"], "answer": "融合", "explanation_vi": "'将现代审美与传统技艺巧妙融合' (dung hòa khéo léo hai yếu tố nghệ thuật)."},
            {"idx": 3, "options": ["光彩", "光线", "光明", "阳光"], "answer": "光彩", "explanation_vi": "'焕发出崭新的光彩' (tỏa sáng diện mạo rực rỡ mới mẻ) là cụm cố định."}
        ]
    },
    {
        "id": "H5C-045", "topic": "Học ngoại ngữ ở tuổi trung niên",
        "text": "不少人以为过了三十岁记忆力衰退，就再也学不好一门新语言了。其实，语言学家发现，成年人虽然在模仿纯正口音方面不如幼童敏锐，但在逻辑归纳、语法理解和自我规划上却拥有显著（1）。五十二岁的张阿姨为了出国探望女儿，坚持每天早起跟着音频跟读二十分钟，两年后已经能独自在当地超市购物、问路，甚至和邻居愉快聊天。她的经历充分（2），只要方法得当、持之以恒，学习从来没有太晚的（3）。",
        "blanks": [
            {"idx": 1, "options": ["长处", "好处", "强项", "优势"], "answer": "优势", "explanation_vi": "'拥有显著优势' (sở hữu ưu thế rõ rệt) chuẩn kết hợp văn viết."},
            {"idx": 2, "options": ["证明", "说明", "表明", "显示"], "answer": "证明", "explanation_vi": "'她的经历充分证明' (trải nghiệm của cô chứng minh đầy đủ một chân lý)."},
            {"idx": 3, "options": ["时候", "阶段", "时期", "机会"], "answer": "时候", "explanation_vi": "'从来没有太晚的时候' (không bao giờ có lúc nào là quá muộn) tự nhiên nhất."}
        ]
    },
    {
        "id": "H5C-046", "topic": "Kinh tế chia sẻ tri thức",
        "text": "过去，想请教某个细分领域的行业专家往往门槛极高；而今天，借助线上课程、播客和专业问答社区，普通人只需花一顿饭钱，就能听到资深从业者分享多年实战心得。这种便捷的知识获取渠道，大大（1）了信息壁垒，让许多有志之士获得了弯道超车的机遇。不过，面对铺天盖地的付费课程，学习者也应保持理性，按需选择，切忌盲目囤课却从不（2）实践，否则再好的干货也只是手机里沉睡的（3）。",
        "blanks": [
            {"idx": 1, "options": ["打破", "消除", "克服", "拆掉"], "answer": "打破", "explanation_vi": "'打破信息壁垒' (phá vỡ rào cản thông tin) là cụm kinh tế-xã hội chuẩn."},
            {"idx": 2, "options": ["付诸", "投入", "进行", "实施"], "answer": "付诸", "explanation_vi": "'付诸实践' (đưa vào thực tiễn) là cụm văn viết cố định HSK 5–6."},
            {"idx": 3, "options": ["摆设", "装饰", "纪念", "收藏"], "answer": "摆设", "explanation_vi": "'沉睡的摆设' (đồ trưng bày vô dụng không mang lại giá trị thực tế)."}
        ]
    },
    {
        "id": "H5C-047", "topic": "Lòng biết ơn trong đời sống",
        "text": "心理学实验曾邀请两组志愿者连续记录日常日记：一组记录每天遇到的小烦恼，另一组则写下三件令自己心怀感激的小事，哪怕只是公交车刚好到站或者午饭合胃口。两个月后，第二组参与者的睡眠质量和主观幸福感都出现了明显（1）。原来，感恩并不是对困难视而不见，而是训练大脑主动（2）生活中被忽略的美好。当你习惯带着欣赏的眼光看待世界，平凡的日子也会泛起温暖的（3）。",
        "blanks": [
            {"idx": 1, "options": ["改善", "改变", "修改", "转变"], "answer": "改善", "explanation_vi": "'睡眠质量和幸福感明显改善' (cải thiện rõ rệt theo chiều hướng tốt)."},
            {"idx": 2, "options": ["捕捉", "抓住", "寻找", "收集"], "answer": "捕捉", "explanation_vi": "'捕捉生活中被忽略的美好' (nắm bắt những nét đẹp nhỏ bé dễ bị bỏ qua)."},
            {"idx": 3, "options": ["光泽", "光芒", "光亮", "光线"], "answer": "光泽", "explanation_vi": "'平凡的日子泛起温暖的光泽' (những ngày bình dị ánh lên vẻ sáng ấm áp) rất tinh tế."}
        ]
    },
    {
        "id": "H5C-048", "topic": "Thể thao cộng đồng",
        "text": "每逢傍晚，城市里的滨江步道和社区球场便热闹起来：有人结伴夜跑，有人挥拍打羽毛球，还有老人跟着音乐打太极拳。过去人们总把健身当成专业运动员的专利，如今“全民健身”的理念早已深入人心。为了满足市民日益高涨的锻炼需求，许多老旧厂房被巧妙（1）成了现代化体育馆，学校操场也在周末向周边居民有序开放。运动不仅强健了体魄，更成为现代都市人结交同好、增进邻里情谊的崭新（2），为城市注入源源不断的（3）。",
        "blanks": [
            {"idx": 1, "options": ["改造", "改变", "修改", "建造"], "answer": "改造", "explanation_vi": "'把老旧厂房改造成体育馆' (cải tạo nhà xưởng cũ thành nhà thi đấu)."},
            {"idx": 2, "options": ["纽带", "桥梁", "平台", "场合"], "answer": "纽带", "explanation_vi": "'增进情谊的纽带' (sợi dây gắn kết tình cảm) khớp động từ '增进'."},
            {"idx": 3, "options": ["活力", "动力", "能力", "实力"], "answer": "活力", "explanation_vi": "'为城市注入源源不断的活力' (tiếp thêm sức sống dồi dào cho thành phố)."}
        ]
    },
    {
        "id": "H5C-049", "topic": "Thái độ với sai lầm của trẻ",
        "text": "孩子端汤时不小心打翻了碗，父母的第一反应往往决定了孩子看待错误的方式。如果家长立刻大声责骂，孩子出于恐惧，下次犯错时很可能会选择撒谎隐瞒；相反，如果父母先关切地问一句“有没有烫着”，再带着孩子一起拿抹布把地面清理干净，孩子就会明白：犯错并不可怕，重要的是勇于承担并想办法（1）。这种温和而坚定的教育方式，既保护了孩子的自尊心，又在无声中教会了他们直面问题的（2），为未来独立成长打下坚实（3）。",
        "blanks": [
            {"idx": 1, "options": ["弥补", "补充", "修理", "恢复"], "answer": "弥补", "explanation_vi": "'弥补错误/过失' (bù đắp/khắc phục sai sót) là cụm cố định HSK 5."},
            {"idx": 2, "options": ["担当", "责任", "义务", "任务"], "answer": "担当", "explanation_vi": "'直面问题的担当' (bản lĩnh dám gánh vác đối mặt vấn đề)."},
            {"idx": 3, "options": ["基础", "地基", "根本", "条件"], "answer": "基础", "explanation_vi": "'打下坚实基础' (đặt nền tảng vững chắc) là cụm cố định bất biến."}
        ]
    },
    {
        "id": "H5C-050", "topic": "Công nghệ bảo quản nông sản",
        "text": "草莓、荔枝这类娇嫩水果采摘后极易变质，古人为了运送新鲜荔枝甚至不惜快马加鞭、耗费巨资。如今，随着气调保鲜库与智能冷链车的广泛普及，水果从枝头摘下几小时内就能迅速预冷锁鲜，跨越数千公里依然保持刚采摘时的脆甜口感。保鲜技术的进步，不仅极大（1）了农产品在流通环节的损耗，也让身处北方寒冬的消费者能轻松（2）到南方时令鲜果，大大丰富了老百姓的（3）。",
        "blanks": [
            {"idx": 1, "options": ["降低", "减少", "减轻", "缩小"], "answer": "降低", "explanation_vi": "'降低流通环节的损耗' (giảm tỷ lệ hao hụt trong khâu lưu thông)."},
            {"idx": 2, "options": ["品尝", "品味", "尝试", "食用"], "answer": "品尝", "explanation_vi": "'品尝到时令鲜果' (thưởng thức trái cây tươi theo mùa)."},
            {"idx": 3, "options": ["果篮子", "菜市场", "冰箱", "商店"], "answer": "果篮子", "explanation_vi": "'丰富老百姓的果篮子/菜篮子' là cách nói báo chí kinh tế rất quen thuộc ở Trung Quốc."}
        ]
    },
    {
        "id": "H5C-051", "topic": "Đi bộ mỗi ngày",
        "text": "在众多健身方式中，步行或许是最朴素、最容易被忽视的一项。它不需要昂贵器材，也不受场地限制，只要换上一双合脚的运动鞋，随时随地都能迈开脚步。研究显示，每天坚持快走三十分钟，不仅有助于促进血液循环、控制血糖，还能在有节奏的摆臂与呼吸中让烦躁的情绪慢慢（1）。如果工作太忙抽不出整块时间，不妨试着提前一站下公交车走回家，把锻炼自然（2）进日常通勤中，用最温和的方式（3）健康。",
        "blanks": [
            {"idx": 1, "options": ["平复", "平静", "停止", "恢复"], "answer": "平复", "explanation_vi": "'让烦躁的情绪慢慢平复' (làm cảm xúc bứt rứt dần lắng dịu lại)."},
            {"idx": 2, "options": ["融入", "加入", "进入", "投入"], "answer": "融入", "explanation_vi": "'把锻炼融入日常通勤中' (lồng ghép/hòa quyện việc tập thể dục vào lịch đi lại)."},
            {"idx": 3, "options": ["守护", "保护", "防守", "维持"], "answer": "守护", "explanation_vi": "'守护健康' (gìn giữ sức khỏe) giàu sắc thái văn viết HSK 5."}
        ]
    },
    {
        "id": "H5C-052", "topic": "Trí tuệ từ sách cũ",
        "text": "在信息爆炸的今天，新书和热文每天数以万计，可真正能经受住时间淘洗的经典著作却屈指可数。许多读者感叹，读完铺天盖地的网络短评后，心里反而更加浮躁空虚；而沉下心重读一本流传百年的名著，却常能在字里行间找到回应现实困惑的（1）。经典之所以成为经典，是因为它们触及了人性与社会最恒久的命题。与其追逐转瞬即逝的热点，不如静心与先贤对话，从经典中（2）穿越迷雾的（3）。",
        "blanks": [
            {"idx": 1, "options": ["启示", "启发", "提示", "指示"], "answer": "启示", "explanation_vi": "'找到回应困惑的启示' (tìm thấy sự khai sáng/gợi mở sâu sắc)."},
            {"idx": 2, "options": ["获取", "取得", "争取", "提取"], "answer": "获取", "explanation_vi": "'从经典中获取力量' (tiếp nhận sức mạnh từ tác phẩm kinh điển)."},
            {"idx": 3, "options": ["力量", "能力", "精力", "能量"], "answer": "力量", "explanation_vi": "'穿越迷雾的力量' (sức mạnh tinh thần vượt qua màn sương mù mịt)."}
        ]
    },
    {
        "id": "H5C-053", "topic": "Thói quen chuẩn bị trước",
        "text": "同样面临一场重要汇报，有人前一晚手忙脚乱地通宵修改文稿，上台时语无伦次；有人却能从容不迫、娓娓道来。差距往往并不在于天赋高低，而在于是否养成了未雨绸缪的习惯。提前两天完成初稿，留出充足时间反复演练并预想可能遇到的提问，即便现场突发设备故障，也能稳住阵脚灵活（1）。正所谓“凡事预则立”，把功夫下在前面，看似笨拙，实则是最高效的（2），能让你在关键时刻稳稳（3）机会。",
        "blanks": [
            {"idx": 1, "options": ["应对", "应付", "面对", "对待"], "answer": "应对", "explanation_vi": "'灵活应对突发故障' (ứng phó linh hoạt với sự cố); '应付' mang nghĩa đối phó qua loa."},
            {"idx": 2, "options": ["捷径", "道路", "方向", "方式"], "answer": "捷径", "explanation_vi": "'看似笨拙，实则是最高效的捷径' (tưởng chậm mà lại là con đường tắt hiệu quả nhất)."},
            {"idx": 3, "options": ["把握", "掌握", "控制", "抓住"], "answer": "把握", "explanation_vi": "'稳稳把握机会' (nắm chắc cơ hội) là kết hợp trang trọng HSK 5."}
        ]
    },
    {
        "id": "H5C-054", "topic": "Du lịch bằng tàu hỏa chậm",
        "text": "高铁把城市间的距离压缩到了极致，但也有一批旅行者偏爱坐上晃晃悠悠的绿皮慢火车，沿着山谷与溪流缓缓前行。车速慢了下来，窗外的田野、村落与远山不再一闪而过，而是像一幅徐徐展开的风景画。车厢里，素不相识的乘客泡上热茶、分享家乡特产，聊起各自的旅途见闻，气氛格外（1）。这种不赶时间的出行体验，让人重新领悟到：旅行的意义不止在于抵达终点，更在于用心（2）沿途的每一处（3）。",
        "blanks": [
            {"idx": 1, "options": ["融洽", "合适", "配合", "和谐"], "answer": "融洽", "explanation_vi": "'气氛格外融洽' (bầu không khí giao tiếp cực kỳ hòa hợp thân mật)."},
            {"idx": 2, "options": ["感受", "感觉", "享受", "观察"], "answer": "感受", "explanation_vi": "'用心感受沿途风景' (cảm nhận bằng cả tâm hồn cảnh đẹp dọc đường)."},
            {"idx": 3, "options": ["风景", "风光", "景色", "画面"], "answer": "风景", "explanation_vi": "'沿途的每一处风景' (mỗi khung cảnh dọc hành trình) là cụm tự nhiên nhất."}
        ]
    },
    {
        "id": "H5C-055", "topic": "Bền bỉ trong nghiên cứu",
        "text": "在某植物研究所的试验田里，科研团队花了整整十二年，才培育出一种既耐盐碱又高产的新稻种。这十二年间，他们每年顶着烈日下田记录几千株秧苗的生长数据，也曾因为一场突如其来的台风痛失整季成果。面对外界关于“周期太长、回报太慢”的质疑，团队负责人始终淡定自若。他深知，真正关乎民生的科研工作容不得半点（1），唯有沉下心来耐住寂寞，才能结出经得起检验的硕果，最终让亿万百姓从中（2），这正是科研工作者最大的（3）。",
        "blanks": [
            {"idx": 1, "options": ["浮躁", "急躁", "暴躁", "焦躁"], "answer": "浮躁", "explanation_vi": "'容不得半点浮躁' (không cho phép chút nóng vội hời hợt nào trong nghiên cứu)."},
            {"idx": 2, "options": ["受益", "利益", "好处", "收获"], "answer": "受益", "explanation_vi": "'让亿万百姓从中受益' (giúp hàng trăm triệu người dân hưởng lợi) là cụm cố định."},
            {"idx": 3, "options": ["慰藉", "安慰", "满意", "开心"], "answer": "慰藉", "explanation_vi": "'最大的慰藉' (niềm an ủi tinh thần lớn nhất) chuẩn văn phong cao cấp HSK 5."}
        ]
    },
]

# --- Embedded: part_hsk5_gist_a.py ---
# HSK 5 Gist Short-Reading Part A: 55 items (H5G-001 .. H5G-055)
# Format: (id, topic, passage, options[4], answer_idx, explanation_vi)

HSK5_GIST_A = [
    ("H5G-001", "Lựa chọn",
     "心理学中有一个“选择过载”现象：当超市货架上只摆着六种果酱时，顾客试吃后购买的比例高达三成；而当货架上摆满二十四种果酱时，虽然驻足观看的人更多，最终掏钱购买的却不到百分之五。选择太多，反而让人难以拿定主意。",
     ["种类越多销量越高", "过多选择会降低购买意愿", "顾客不喜欢试吃果酱", "超市应取消果酱促销"],
     1, "Đoạn văn dùng thí nghiệm mứt hoa quả chứng minh hiệu ứng quá tải lựa chọn (选择过载): quá nhiều lựa chọn làm giảm mạnh tỷ lệ mua hàng."),
    ("H5G-002", "Trà và sức khỏe",
     "喝茶讲究因时制宜、因人而异。绿茶未经发酵，保留了大量天然清香，性偏寒凉，适合夏季或容易上火的人群饮用；而红茶属于全发酵茶，茶性温和，秋冬季节喝上一杯，既能暖胃又不伤脾。",
     ["绿茶比红茶更有营养", "喝茶应根据季节和体质选择", "红茶属于未经发酵的茶", "冬天只适合喝绿茶"],
     1, "Câu mở đầu '喝茶讲究因时制宜、因人而异' nêu rõ nguyên tắc uống trà theo mùa và thể trạng."),
    ("H5G-003", "Hiệu ứng cửa sổ vỡ",
     "如果一栋大楼有一扇玻璃破了却迟迟没人修理，很快就会有更多窗户被人砸碎。这种现象提醒管理者，微小的秩序漏洞一旦被纵容，就会迅速演变成难以收拾的混乱，及时修补小问题至关重要。",
     ["大楼玻璃质量普遍较差", "应及时处理细小的管理漏洞", "修理窗户的成本非常高昂", "小问题可以留到年底统一解决"],
     1, "Đoạn văn giải thích hiệu ứng cửa sổ vỡ: cần kịp thời khắc phục những lỗ hổng nhỏ trước khi chúng lan rộng thành hỗn loạn."),
    ("H5G-004", "Bữa sáng dinh dưỡng",
     "很多人认为早上随便啃个面包就算吃过早饭了，其实单一的精制碳水消化太快，不到十点就容易犯困饥饿。理想的早餐应当兼顾主食、优质蛋白质和少量蔬果，这样才能为一整个上午提供稳定持久的能量。",
     ["面包不适合作为早餐食物", "均衡搭配的早餐更能持久供能", "早上十点以后不宜吃水果", "吃早饭容易导致上午犯困"],
     1, "Đoạn nhấn mạnh bữa sáng lý tưởng cần cân bằng tinh bột, đạm và rau củ quả để cung cấp năng lượng bền bỉ suốt buổi sáng."),
    ("H5G-005", "Khả năng lắng nghe",
     "一次商务拜访中，年轻的业务员全程滔滔不绝地背诵产品参数，客户却始终面无表情。临走前，老经理只问了客户两个关于仓储痛点的问题，客户立刻打开话匣子并签下了试用单。真正高明的销售往往更善于倾听。",
     ["业务员没有背熟产品参数", "善于倾听需求比一味推销更有效", "客户对产品价格十分不满", "老经理没有介绍任何产品"],
     1, "Câu chuyện đối chiếu giữa nhân viên nói liên hồi và trưởng phòng biết hỏi và lắng nghe nỗi đau của khách để chốt đơn."),
    ("H5G-006", "Thiên nhiên chữa lành",
     "一项针对办公族的追踪调查发现，即便只是每天午休在绿树成荫的小径上散步二十分钟，受试者的心率和皮质醇水平也会显著下降，下午处理复杂报表时的出错率比留在工位刷手机的人低近四成。",
     ["午休刷手机能提高工作效率", "接触自然环境有助于减压并提效", "办公族每天必须运动两小时", "散步会让人下午精力不足"],
     1, "Kết quả khảo sát cho thấy đi dạo 20 phút nơi nhiều cây xanh giúp giảm nhịp tim/stress và giảm gần 40% tỷ lệ sai sót buổi chiều."),
    ("H5G-007", "Nhật ký sai lầm",
     "不少高考状元在分享学习经验时，都提到自己有一个随身携带的“错题本”。他们并不是简单把错题抄一遍了事，而是用红笔标出当时卡壳的思维误区，并在考前集中重做，从而避免在同一处反复摔跤。",
     ["抄写错题次数越多成绩越好", "分析错因并定期复盘能避免重犯", "高考状元平时几乎不做错题", "错题本只适用于数学科目"],
     1, "Trọng tâm là ghi chú lỗi tư duy và làm lại trước kỳ thi để tránh vấp ngã lặp lại cùng một chỗ."),
    ("H5G-008", "Gốm sứ và lửa",
     "在瓷器烧制过程中，窑内温度哪怕只差几十度，釉面呈现出的色泽就可能天差地别。许多传世珍品最初其实是窑火细微变化催生的意外之美，这便是陶瓷界常说的“入窑一色，出窑万彩”。",
     ["烧制温度对瓷器色泽影响极大", "现代窑炉无法控制烧制温度", "传世瓷器都是刻意设计的结果", "瓷器釉面颜色出窑后完全一致"],
     0, "Đoạn văn nêu nhiệt độ trong lò chỉ lệch vài chục độ đã khiến màu men khác hẳn — nguồn gốc câu 'vào lò một sắc, ra lò vạn màu'."),
    ("H5G-009", "Sức mạnh mục tiêu nhỏ",
     "曾有一位马拉松选手透露，自己跑完全程的秘诀从不是盯着四十二公里外的终点，而是把沿途每隔两公里的路标或加油站设为一个小目标。每顺利抵达一个标记点，内心就多一分成就感，不知不觉便跑完了全程。",
     ["马拉松选手赛前不了解赛程长度", "拆解阶段性小目标有助于完成长远任务", "跑马拉松不需要查看沿途路标", "中途加油站会拖慢奔跑速度"],
     1, "Bí quyết của vận động viên là chia nhỏ quãng đường dài thành từng mốc nhỏ 2 km để tạo động lực liên tục."),
    ("H5G-010", "Đọc sách chuyên sâu",
     "碎片化阅读让我们每天都能浏览上百条资讯，看似知道了不少新鲜事，却很少真正留出时间去消化和质疑。长此以往，大脑会习惯浅尝辄止，遇到篇幅较长、逻辑严密的专业文献便感到头疼乏力。",
     ["碎片化阅读能显著增强逻辑思维", "过度碎片化阅读会削弱深度思考力", "专业文献的内容通常过于陈旧", "每天浏览上百条资讯效率最高"],
     1, "Đọc vụn vặt khiến não quen tiếp nhận hời hợt, lâu dần suy giảm khả năng đọc sâu và tư duy logic chặt chẽ."),
    ("H5G-011", "Tập thể dục buổi tối",
     "有些上班族习惯在晚上十点以后进行高强度夜跑，觉得累极了更容易入睡。运动医学医生指出，剧烈运动会让体温升高、交感神经兴奋，反而推迟入睡时间，睡前两小时内更适合做轻柔的拉伸或散步。",
     ["晚上十点剧烈运动最利于助眠", "睡前两小时内不宜进行高强度运动", "上班族不应该在晚上散步", "拉伸运动会使交感神经高度兴奋"],
     1, "Bác sĩ y học thể thao khuyến cáo vận động mạnh làm tăng thân nhiệt và hưng phấn thần kinh; trong 2 giờ trước ngủ chỉ nên giãn cơ nhẹ hoặc đi bộ."),
    ("H5G-012", "Kiến trúc gỗ truyền thống",
     "中国古代许多大型宫殿和古塔历经数百年地震仍屹立不倒，奥秘在于精妙的榫卯结构。工匠们不用一颗铁钉，仅靠木材之间凹凸咬合，既牢固紧密，又在地震来袭时保有一定弹性，巧妙吸收了晃动能量。",
     ["古代工匠不知道如何制造铁钉", "榫卯结构兼具稳固性与抗震弹性", "古代木建筑无法抵御强烈地震", "榫卯结构只能用于修建民居"],
     1, "Cấu trúc mộng gỗ không dùng đinh sắt vừa chắc chắn vừa có độ đàn hồi giúp hấp thụ chấn động khi động đất."),
    ("H5G-013", "Tiết kiệm nước sinh hoạt",
     "一个没有拧紧、每秒滴一滴水的水龙头，看似微不足道，一年下来竟能白白流掉超过十吨自来水，足够一个三口之家使用整整一个月。养成随手检查阀门和循环利用淘米水的习惯，节水效果相当可观。",
     ["水龙头滴水一年只会浪费几升水", "微小的漏水积少成多会造成巨大浪费", "淘米水不能用于浇花或清洁", "三口之家每月用水量超过百吨"],
     1, "Đoạn dùng con số cụ thể (>10 tấn nước/năm từ vòi nhỏ giọt) để nhấn mạnh lãng phí nhỏ tích tiểu thành đại."),
    ("H5G-014", "Ngôn ngữ cơ thể",
     "人际沟通专家研究发现，面对面交流时，对方接收到的印象并不仅来自我们说出口的字句，眼神是否真诚、坐姿是否舒展以及语气温和与否，往往传递出比语言本身更丰富的情感信息。",
     ["语言内容是沟通中唯一的决定因素", "非语言表达在面对面交流中分量很重", "交流时坐姿和眼神不会影响对方判断", "线上文字聊天比面对面沟通更真诚"],
     1, "Ánh mắt, tư thế, ngữ điệu (giao tiếp phi ngôn ngữ) truyền tải lượng thông tin cảm xúc rất lớn bên cạnh lời nói."),
    ("H5G-015", "Bảo quản cà phê",
     "咖啡豆烘焙完成后，最怕受潮、光照和高温氧化。如果买回大包装咖啡豆拆封后直接敞口放在阳台边，不出两周，迷人的坚果与花果香气就会散失殆尽。少量多次购买并用避光密封罐保存，才能喝到最佳风味。",
     ["咖啡豆放在阳台上晒太阳更香", "咖啡豆应避光密封且宜少量购买", "烘焙好的咖啡豆存放越久越醇厚", "大包装咖啡豆开封后能保鲜半年"],
     1, "Hạt cà phê sợ ẩm, ánh sáng và nhiệt độ cao nên cần mua lượng nhỏ và bảo quản kín, tránh sáng."),
    ("H5G-016", "Cơ chế ghi nhớ khi ngủ",
     "许多同学喜欢熬通宵背诵考纲，其实这是事倍功半的做法。神经科学研究证实，大脑在深度睡眠期间会自动对白天学到的零散记忆进行整理、加固并转入长期存储，睡个好觉本身就是复习的重要一环。",
     ["熬通宵背书能大幅提升记忆留存率", "深度睡眠有助于大脑巩固所学知识", "白天学习的信息不需要经过整理", "睡眠时间越少大脑运转越快"],
     1, "Khoa học thần kinh chứng minh giấc ngủ sâu giúp não sắp xếp và củng cố kiến thức học ban ngày vào trí nhớ dài hạn."),
    ("H5G-017", "Thủ công làm giấy Tuyên",
     "被誉为“纸寿千年”的宣纸，原料取自青檀树皮与沙田稻草，需经浸泡、蒸煮、自然漂白、捞纸等一百多道工序，耗时近一年方能成纸。它质地柔韧、吸墨均匀且不易虫蛀，是历代书画名家梦寐以求的珍品。",
     ["宣纸制作工艺简单周期很短", "宣纸工序繁复且具备优良保存特性", "宣纸只能用竹子作为唯一原料", "宣纸容易受潮发霉难以长期保存"],
     1, "Giấy Tuyên trải qua hơn 100 công đoạn kéo dài gần 1 năm, nổi tiếng bền dẻo, thấm mực đều và giữ được nghìn năm."),
    ("H5G-018", "Giao hàng bằng máy bay không người lái",
     "在一些地形崎岖的山区村落，传统货车翻山越岭送一趟紧急药品往往耗时两个多小时。如今引入物流无人机后，直线飞行只需十几分钟就能精准投递到村卫生室门口，极大改善了偏远地区的应急保障水平。",
     ["山区村落已经完全不再需要公路", "无人机物流显著提升了山区配送效率", "无人机目前只能运送大型家具", "货车在山区的配送速度比无人机快"],
     1, "Drone bay đường thẳng rút ngắn thời gian giao thuốc khẩn cấp vùng núi từ hơn 2 giờ xuống hơn 10 phút."),
    ("H5G-019", "Thói quen viết tay",
     "尽管电脑打字速度飞快，但教育心理学家对比发现，课堂上用手写笔记的学生，对复杂概念的理解深度往往超过照单全收敲键盘的学生。原因在于手写速度较慢，迫使大脑在记录前先进行筛选和提炼。",
     ["电脑打字比手写更能加深理解", "手写笔记倒逼大脑提炼从而加深理解", "手写速度太慢不利于记住任何信息", "课堂上应该完全禁止使用笔记本电脑"],
     1, "Tốc độ viết tay chậm hơn buộc não phải chọn lọc và cô đọng thông tin trước khi ghi, nhờ đó hiểu sâu hơn."),
    ("H5G-020", "Phân biệt mật ong",
     "不少人挑选蜂蜜时，以为出现白色结晶就是掺了白糖的假货。其实，葡萄糖含量较高的天然纯蜂蜜在低温环境下非常容易自然结晶，口感反而更加绵密香醇；反倒是一些经过高温破坏营养的劣质糖浆常年呈透明稀液状。",
     ["出现结晶的蜂蜜一定是假货", "天然纯蜂蜜在低温下结晶属于正常现象", "透明稀液状的蜂蜜品质一定最好", "蜂蜜结晶后营养价值完全流失"],
     1, "Mật ong nguyên chất giàu glucose dễ kết tinh tự nhiên ở nhiệt độ thấp; đây là hiện tượng bình thường không phải mật giả."),
    ("H5G-021", "Kỹ năng đặt câu hỏi",
     "爱因斯坦曾说过，提出一个好问题往往比解决一个问题更重要。在团队头脑风暴中，与其急着否定别人的提案，不如多问一句“如果预算减半，我们还可以保留哪项核心体验”，常常能激发出意想不到的创意方案。",
     ["团队讨论时应直接否定不完善的提案", "善于提出启发性问题能激发团队创意", "预算充足是产生好创意的唯一前提", "解决问题不需要提前提出任何疑问"],
     1, "Đặt câu hỏi mở giàu tính gợi mở giúp đội nhóm khai phá giải pháp sáng tạo thay vì bác bỏ sớm."),
    ("H5G-022", "Bệnh viện thông minh",
     "以前去大医院看病，挂号、缴费、取化验单每一步都要排长队，看一次病常常耗去大半天。如今通过手机提前预约分时段就诊，检查结果也会第一时间推送到小程序上，患者的候诊时间普遍缩短了一半以上。",
     ["手机预约使患者候诊时间大幅减少", "大医院目前取消了所有线下门诊", "化验单只能到医院窗口排队领取", "分时段就诊增加了患者的排队时间"],
     0, "Đặt lịch theo khung giờ và nhận kết quả qua điện thoại giúp rút ngắn hơn nửa thời gian chờ khám."),
    ("H5G-023", "Âm thanh và vị giác",
     "有趣的是，飞机客舱里餐食常常显得不如地面上可口，并非厨师偷工减料，而是高空低气压加上发动机的持续轰鸣声，会显著削弱人类舌头对甜味和咸味的敏感度，却几乎不影响对鲜味的感知。",
     ["飞机餐难吃主要是因为厨师水平差", "高空环境和噪音会改变人的味觉感知", "飞机客舱里人对甜味会变得更加敏感", "高空低气压会完全消除鲜味感受"],
     1, "Áp suất thấp và tiếng ồn động cơ trên máy bay làm giảm độ nhạy cảm vị giác với vị ngọt và mặn."),
    ("H5G-024", "Sức mạnh của sự kiên định",
     "一位知名插画师在成名前，曾把作品集寄给二十多家出版社，收到的几乎全是婉拒信。但他没有就此改行，而是根据编辑零星的修改意见反复打磨画风，三年后终于凭借一部原创绘本斩获国际大奖。",
     ["插画师第一次投稿就获得了大奖", "坚持打磨作品并吸取建议终获成功", "出版社编辑从不给新人提供修改意见", "插画师因为被拒而彻底放弃了绘画"],
     1, "Dù bị từ chối hơn 20 lần, họa sĩ vẫn kiên trì chỉnh sửa phong cách theo góp ý và giành giải thưởng quốc tế sau 3 năm."),
    ("H5G-025", "Đọc hiểu hợp đồng thuê nhà",
     "年轻人初次租房时，往往被装修精美的样板间吸引，匆匆签下合同。等退租时才发现，合同角落里藏着关于维修责任、提前解约扣款和物业费分摊的模糊条款。签字前逐条核对并拍照留存房屋原貌，能避免绝大多数纠纷。",
     ["装修精美的房子不需要签订合同", "租房签约前细读条款并留证可防纠纷", "租房纠纷通常发生在看房第一天", "物业费一律由租客口头协商决定"],
     1, "Kiểm tra kỹ điều khoản hợp đồng và chụp ảnh hiện trạng nhà trước khi ký giúp tránh phần lớn tranh chấp lúc trả phòng."),
    ("H5G-026", "Văn hóa trà đạo và tĩnh tâm",
     "快冲速溶茶包固然省事，却少了那份循序渐进的仪式感。从温杯、投茶、注水到观汤色变化，短短几分钟的泡茶过程，其实是在提醒忙碌的现代人暂时关掉脑海里的杂念，把注意力拉回当下这一刻。",
     ["速溶茶包完全没有茶叶香气", "泡茶过程有助于现代人静心专注当下", "只有专业茶艺师才能体会泡茶乐趣", "现代人工作太忙不适合喝热茶"],
     1, "Quy trình pha trà từng bước mang lại sự lắng tâm, kéo sự chú ý trở về hiện tại giữa nhịp sống vội vã."),
    ("H5G-027", "Năng lượng mặt trời trên mái nhà",
     "如今在不少新农村，家家户户的屋顶都铺上了深蓝色的光伏发电板。晴天发出的电量不仅够全家照明、做饭和开空调，用不完的余电还能并入国家电网卖给电力公司，每年为每户额外增加几千元的稳定收入。",
     ["屋顶光伏板发的电只能供自家使用", "农村屋顶光伏既满足自用又能创收", "阴雨天光伏板会倒扣村民电费", "光伏发电板只适合安装在城市高楼"],
     1, "Điện mặt trời áp mái vừa đáp ứng nhu cầu sinh hoạt gia đình vừa bán phần dư lên lưới điện tạo thêm thu nhập ổn định."),
    ("H5G-028", "Bảo vệ thính giác",
     "许多年轻人喜欢在嘈杂的地铁车厢里把降噪不足的耳机音量调到最大来听音乐。耳科专家警告，长期处于八十五分贝以上的音量环境中，内耳毛细胞会受到不可逆的损伤，建议遵循“音量不超六成、每次不超六十分钟”原则。",
     ["在地铁调大音量听歌能保护听力", "高音量久戴耳机易致不可逆听力损伤", "内耳毛细胞受损后可在一周内自愈", "专家建议每次听歌至少超过一小时"],
     1, "Nghe nhạc âm lượng quá lớn trong thời gian dài gây tổn thương tế bào lông tai trong không hồi phục; cần tuân nguyên tắc 60-60."),
    ("H5G-029", "Kinh tế đêm đô thị",
     "夜幕降临后，城市的精彩并未落幕。博物馆推出“奇妙夜”专场，文创市集点亮霓虹，河畔书店延长营业至午夜。丰富多元的夜间消费场景不仅释放了市民下班后的文化需求，也成为拉动城市服务业增长的新引擎。",
     ["博物馆晚上全部闭馆不接待游客", "多元夜间消费带动了城市文化与经济活力", "夜间经济只包括路边烧烤和小吃摊", "市民下班后普遍不愿参与夜间活动"],
     1, "Các mô hình đêm đa dạng (bảo tàng, chợ sáng tạo, hiệu sách) vừa đáp ứng nhu cầu văn hóa vừa thúc đẩy tăng trưởng dịch vụ."),
    ("H5G-030", "Giá trị của những khoảng trống",
     "无论是写文章、做设计还是排日程，把每一寸空间都塞得满满当当往往适得其反。日程表里预留百分之二十的弹性时间，遇到突发状况时才不会手忙脚乱；正如画作中的留白，恰当的空隙反而让整体更有呼吸感。",
     ["日程安排得越满办事效率越高", "在日程与创作中适度留白更具弹性与美感", "弹性时间会降低整天的工作产出", "设计作品应该尽量填满所有空白区域"],
     1, "Đoạn ví khoảng thời gian dự phòng 20% trong lịch trình như khoảng 'lưu bạch' trong hội họa: tạo sự linh hoạt và thoáng đãng."),
    ("H5G-031", "Mối quan hệ giữa đọc và viết",
     "不少学生苦恼于写作文时无话可说、干巴巴的，却忽略了输入与输出之间的因果关系。阅读就像往水库里蓄水，只有平时广泛涉猎优质文章、积累鲜活语料，动笔时思想与词句才能如泉水般自然流淌出来。",
     ["写不出好文章是因为缺乏天赋", "广泛的优质阅读积累是写好文章的前提", "只要多写日记就不需要阅读任何书籍", "阅读过多会限制个人写作创意"],
     1, "Đọc là tích nước vào hồ chứa; tích lũy đầu vào phong phú là điều kiện để khi viết ý tứ và ngôn từ tuôn chảy tự nhiên."),
    ("H5G-032", "Tái chế quần áo cũ",
     "快时尚让换季添置新衣变得极为便宜，却也导致全球每年有数千万吨尚可穿着的旧衣物被直接填埋或焚烧。如今越来越多品牌推出旧衣回收计划，将棉麻纤维重新纺纱织布，让闲置衣物在循环经济中重获新生。",
     ["旧衣物只能通过焚烧方式进行处理", "旧衣回收再造有助于推动环保循环经济", "快时尚显著减少了全球纺织垃圾", "棉麻纤维无法进行回收再利用"],
     1, "Thu gom và tái dệt sợi từ quần áo cũ giúp giảm rác thải thời trang nhanh và thúc đẩy kinh tế tuần hoàn."),
    ("H5G-033", "Tư duy phản biện",
     "看到网络上流传的惊人数据时，先别急着情绪激动地转发，不妨多问三个问题：数据是谁统计的？样本量有多大？有没有忽略其他重要变量？养成独立核查的习惯，就能在信息洪流中保持清醒头脑。",
     ["网络上流传的数据大多绝对准确", "面对网络信息应保持质疑和核查习惯", "看到惊人消息应第一时间转发给亲友", "普通人无法判断数据来源是否可靠"],
     1, "Ba câu hỏi kiểm chứng nguồn, cỡ mẫu và biến số bị bỏ sót giúp giữ tư duy tỉnh táo giữa biển thông tin."),
    ("H5G-034", "Kỹ năng giải quyết xung đột",
     "家庭成员之间产生分歧时，最伤感情的句式莫过于“你总是这样”或“你从来不关心我”。这种以偏概全的指责会立刻激起对方的防御心理；换成“我今天感觉有点累，希望你能帮我分担一下”，对方往往更乐意配合。",
     ["使用绝对化指责能促使家人迅速认错", "温和表达自身感受比指责更利于化解分歧", "家庭成员之间不应该表达疲惫情绪", "产生分歧时保持冷战是最好的办法"],
     1, "Thay lời trách móc quy chụp ('luôn luôn/chưa bao giờ') bằng cách bày tỏ cảm xúc cá nhân giúp người thân dễ hợp tác hơn."),
    ("H5G-035", "Công nghệ phục chế cổ thư",
     "许多流传数百年的古籍因为纸张酸化发脆，轻轻一翻就可能碎成粉末。如今，修复师借助高分辨率扫描仪和人工智能图像补全技术，先为古籍建立精准的数字档案，既实现了珍贵文献的永续保存，又让全球学者得以在线研读。",
     ["古籍纸张发脆后完全无法再保存内容", "数字技术助力古籍保护与学术共享", "人工智能已经完全取代了古籍修复师", "数字化古籍禁止国外学者在线查阅"],
     1, "Công nghệ quét phân giải cao và AI giúp số hóa lưu giữ lâu dài cổ thư dễ vỡ và mở quyền nghiên cứu trực tuyến."),
    ("H5G-036", "Chứng sợ bỏ lỡ",
     "一离开手机就浑身不自在，每隔五分钟就要刷新一次朋友圈，生怕错过某个热点话题——这种心理被称为“错失恐惧症”。试着在周末安排半天“数字断联”，你会发现世界并没有因此漏掉你，内心反而久违地踏实安静。",
     ["经常刷新朋友圈能彻底消除焦虑", "适度远离手机有助于缓解错失恐惧", "周末不看手机会错过重要工作通知", "错失恐惧症只发生在老年人身上"],
     1, "Thử ngắt kết nối kỹ thuật số nửa ngày cuối tuần giúp nhận ra mình không bỏ lỡ điều gì và tìm lại sự bình yên."),
    ("H5G-037", "Nuôi dưỡng lòng tự tin",
     "真正的自信并非盲目觉得自己无所不能，而是清楚自己的优势与短板后，依然接纳不完美的自己。哪怕某项技能目前还不熟练，也相信通过持续学习能够一步步改善，这种踏实感远比虚张声势更长久。",
     ["自信的人认为自己没有任何缺点", "接纳不完美并相信能成长才是真自信", "虚张声势能帮人迅速获得长久自信", "能力不熟练的人不可能拥有自信"],
     1, "Tự tin đích thực là hiểu rõ điểm mạnh yếu, chấp nhận bản thân chưa hoàn hảo và tin vào khả năng tiến bộ qua học hỏi."),
    ("H5G-038", "Tác động của ánh sáng tự nhiên",
     "建筑师在设计现代学校和办公室时，越来越注重最大限度引入自然采光。多项实证研究显示，长期在采光充足环境中学习和工作的人，白天的专注度更高，傍晚分泌的褪黑素节律也更规律，夜间睡眠明显更安稳。",
     ["室内灯光完全可以替代自然采光", "充足的自然采光有益于专注力与睡眠", "自然采光充足会打乱夜间褪黑素分泌", "现代办公室设计已不再重视窗户朝向"],
     1, "Ánh sáng tự nhiên đầy đủ giúp nâng cao độ tập trung ban ngày và ổn định nhịp melatonin giúp ngủ ngon ban đêm."),
    ("H5G-039", "Văn hóa quán trà cũ",
     "在成都的老巷子里，竹椅、矮桌、盖碗茶构成了当地人最惬意的日常图景。在这里，花上十来块钱就能坐上一整天，老人们下棋聊天，年轻人带着电脑办公，不同年代的人在同一片茶香里各得其乐，慢得自在而从容。",
     ["成都老茶馆消费高昂且限时入座", "老茶馆承载了成都包容惬意的慢生活", "只有退休老人才会光顾成都老茶馆", "茶馆里禁止顾客使用笔记本电脑"],
     1, "Quán trà cổ Thành Đô giá bình dân, nơi cả người già lẫn người trẻ cùng tận hưởng nhịp sống chậm rãi dễ chịu."),
    ("H5G-040", "Bảo vệ đa dạng sinh học",
     "城市湿地公园绝不只是供市民散步打卡的景观区，更是候鸟迁徙途中至关重要的“补给站”与城市天然的“海绵”。雨季时湿地能蓄水防涝，平时又能净化水质、庇护上百种动植物，生态价值不可估量。",
     ["湿地公园唯一的功能是供游客拍照", "城市湿地兼具防涝净化与生态庇护功能", "候鸟迁徙不需要在城市湿地停留", "修建湿地公园会增加城市内涝风险"],
     1, "Công viên đất ngập nước đô thị đóng vai trò trạm dừng chim di cư, bọt biển trữ nước chống ngập và lọc nước tự nhiên."),
    ("H5G-041", "Học cách đặt giới hạn",
     "职场中有一种“老好人”现象：不管同事递来什么份外杂活，他们都笑脸相迎全部揽下。短期看似乎人缘不错，可久而久之，不仅本职核心业绩受拖累，别人还会把你的帮忙当成理所当然。清晰礼貌地划定职责边界，才是成熟合作的基础。",
     ["在职场中包揽所有杂活最容易晋升", "礼貌明确职责边界有助于健康协作", "拒绝份外请求一定会破坏同事关系", "老好人通常能把核心业绩做到最好"],
     1, "Ôm đồm việc ngoài phận sự làm ảnh hưởng công việc chính; vạch rõ ranh giới trách nhiệm một cách lịch sự mới là hợp tác trưởng thành."),
    ("H5G-042", "Di sản đường tơ lụa",
     "两千多年前开辟的丝绸之路，并不仅仅是一条贩运丝绸、瓷器和香料的商贸通道。沿着驼铃回响的古道，造纸术、天文历法、音乐舞蹈与建筑艺术也在东西方文明之间双向奔赴，深刻塑造了人类共同的文化图景。",
     ["丝绸之路只进行过丝绸和香料贸易", "丝绸之路同时推动了东西方文明深度互鉴", "造纸术并未通过丝绸之路向外传播", "丝绸之路开通至今不到五百年历史"],
     1, "Con đường tơ lụa không chỉ là tuyến thương mại mà còn là cầu nối giao lưu khoa học, nghệ thuật và văn minh Đông–Tây hai chiều."),
    ("H5G-043", "Kỹ năng trình bày dữ liệu",
     "在商业汇报中，把几百个密密麻麻的数字直接堆砌在表格里，听众很难一眼抓到重点。高明的分析者会先把数据转化为简洁的折线图或对比柱状图，并用一句话在标题栏点明核心趋势，让决策者在十秒内看懂全局。",
     ["表格里数字越密集汇报显得越专业", "可视化图表配合核心结论能让汇报更高效", "商业汇报不需要在标题栏总结趋势", "决策者更喜欢逐行核对原始数据表"],
     1, "Chuyển số liệu dày đặc thành biểu đồ trực quan kèm tiêu đề chốt xu hướng giúp lãnh đạo nắm bắt toàn cục trong 10 giây."),
    ("H5G-044", "Thói quen vận động nhẹ giữa giờ",
     "久坐不动已被世界卫生组织列为现代人健康的隐形杀手之一。即便你下班后会去健身房锻炼一小时，如果白天连续七八个小时纹丝不动地粘在椅子上，代谢风险依然偏高。每小时起身接杯水、活动三分钟，效果远超想象。",
     ["只要下班健身一小时白天久坐就无害", "每隔一小时起身短时活动对健康大有益处", "世界卫生组织认为久坐不会影响代谢", "白天每小时必须离开工位锻炼半小时"],
     1, "Dù tối có đi gym, ngồi lì 7-8 tiếng ban ngày vẫn rủi ro cao; đứng dậy vận động 3 phút mỗi giờ mang lại hiệu quả bất ngờ."),
    ("H5G-045", "Học qua trải nghiệm thực tế",
     "纸上得来终觉浅，绝知此事要躬行。在农业大学的一门实践课上，教授不再只让学生背诵作物病虫害图谱，而是承包了十亩试验田，让同学们亲手育苗、施肥、观察虫情并记录产量。一学期下来，大家对专业知识的理解脱胎换骨。",
     ["农业大学取消了所有课堂理论教学", "亲身参与田间实践极大深化了专业理解", "背诵病虫害图谱比下田实践更有效", "学生们不愿意参加繁重的农田实验"],
     1, "Trực tiếp gieo mầm, bón phân, theo dõi sâu bệnh trên ruộng thí nghiệm giúp sinh viên hiểu sâu vượt bậc kiến thức chuyên ngành."),
    ("H5G-046", "Sức mạnh của lời xin lỗi chân thành",
     "一家老字号餐馆因外卖包装疏忽导致汤汁洒漏，店长没有找借口推给骑手，而是第一时间致电顾客诚恳致歉，全额退款并重新免费补送一份热汤。顾客不仅没有给差评，反而在社交平台发文夸赞这家店有担当，为其带来大批新客。",
     ["店长把汤洒漏的责任全部推给了骑手", "真诚致歉并果断补救反而赢得了口碑", "顾客收到退款后依然给出了恶意差评", "老字号餐馆从此停止提供外卖服务"],
     1, "Nhận lỗi thẳng thắn, hoàn tiền và gửi bù giúp biến sự cố giao hàng thành lời khen ngợi và thu hút thêm khách hàng."),
    ("H5G-047", "Thời trang bền vững",
     "越来越多年轻消费者在选购衣物时，开始告别“穿一季就扔”的廉价冲动，转而关注面料是否天然耐穿、剪裁是否经典百搭。买得少一些，但每一件都质地精良、能穿三五年，算下来既省钱省心，也大大减轻了地球的环保负担。",
     ["年轻消费者只追求最低价格的服装", "少而精的耐穿消费既划算又利于环保", "经典百搭款式的衣服通常不耐穿", "购买廉价冲动衣物更能节省长期开支"],
     1, "Xu hướng mua ít nhưng chất lượng, bền đẹp mặc nhiều năm vừa tiết kiệm vừa giảm gánh nặng rác thải môi trường."),
    ("H5G-048", "Nông nghiệp thẳng đứng",
     "在土地资源寸土寸金的大都市里，一种利用多层立体种植架和人工光谱的“植物工厂”悄然兴起。它不需要农药，用水量仅为传统农田的十分之一，蔬菜收割后两小时就能端上周边超市货架，新鲜度与安全性都令人放心。",
     ["植物工厂比传统农田消耗更多水资源", "立体植物工厂节水安全且供应快捷", "植物工厂种植蔬菜必须大量喷洒农药", "植物工厂只适合建在偏远农村地区"],
     1, "Nhà máy thực vật trồng nhiều tầng không thuốc trừ sâu, chỉ tốn 1/10 lượng nước và giao rau tới siêu thị trong 2 giờ."),
    ("H5G-049", "Sự đồng cảm trong thiết kế",
     "某家电企业在研发新款洗衣机前，没有闭门画图纸，而是请设计师戴上模拟老人视力模糊和关节僵硬的特制装备亲自操作旧款机型。亲身体验过弯腰吃力、按键字体太小的烦恼后，团队迅速设计出了斜口大滚筒和大字体语音面板，上市后大获好评。",
     ["设计师仅凭想象完成了新款洗衣机设计", "换位体验真实痛点造就了贴心好产品", "新款洗衣机缩小了按键字体以显美观", "老年人对语音面板功能并不感兴趣"],
     1, "Trực tiếp đeo thiết bị mô phỏng khó khăn của người cao tuổi giúp nhóm thiết kế tạo ra máy giặt thân thiện và bán chạy."),
    ("H5G-050", "Bí quyết giữ lửa tình bạn lâu dài",
     "毕业十年后，许多昔日同窗渐渐断了联系，而小陈和几位老友却始终亲密如初。他们的秘诀并不复杂：无需每天寒暄，但约定每年春秋各聚一次，平时看到适合对方的好书或招聘信息便随手转发。真正长久的友情，贵在细水长流的惦记。",
     ["保持友情必须每天发消息寒暄问候", "定期相聚与细水长流的关怀维系长久友情", "毕业十年后同窗之间不可能维持友谊", "转发好书和招聘信息会让朋友觉得打扰"],
     1, "Tình bạn bền chặt không cần xã giao mỗi ngày mà nằm ở những cuộc hẹn định kỳ và sự quan tâm chân thành đều đặn."),
    ("H5G-051", "Tầm quan trọng của nhiệt độ nước pha trà",
     "泡茶时水温的高低直接影响茶汤口感。鲜嫩的明前龙井如果直接用刚烧开的沸水猛冲，嫩芽瞬间被烫熟，茶汤不仅发黄，还会溢出苦涩味；等沸水稍晾至八十五度左右再沿杯壁缓注，茶香清雅、滋味鲜爽，令人回味无穷。",
     ["所有茶叶都必须用一百度沸水冲泡", "绿茶嫩芽宜用约八十五度温水冲泡", "用沸水冲泡龙井能让茶汤更加清甜", "水温高低对茶汤颜色没有任何影响"],
     1, "Trà Long Tỉnh búp non cần hãm ở khoảng 85°C để tránh làm chín búp gây vàng nước và vị đắng chát."),
    ("H5G-052", "Học cách nghỉ ngơi chủ động",
     "不少人周末一动不动地躺在床上刷一整天短视频，到了周日晚上却觉得比上班还累。心理咨询师指出，被动接收海量刺激其实一直在透支大脑精力；真正让人恢复元气的是“主动休息”，比如做顿美食、打场球或出门看场画展。",
     ["躺在床上刷短视频是最好的恢复方式", "参与充实愉悦的主动休息更能恢复精力", "周末看画展和打球会让人比上班更累", "大脑在刷短视频时处于完全休眠状态"],
     1, "Lướt video ngắn thụ động vẫn làm hao kiệt năng lượng não; nghỉ ngơi chủ động qua hoạt động thú vị mới giúp hồi phục thật sự."),
    ("H5G-053", "Tác dụng của âm nhạc trong thể thao",
     "体育科学研究显示，跑步或骑行时聆听节奏感明快、每分钟约一百二十拍的音乐，能够转移大脑对肌肉疲劳的注意力，让运动者的耐力平均提升约一成，步频也更加均匀稳定。不过户外路跑时仍应留心周围交通，切忌完全隔绝环境声。",
     ["运动时听音乐会显著削弱跑步耐力", "合适节奏的音乐有助提升运动耐力但需注意安全", "户外跑步时耳机降噪开得越强越安全", "慢节奏催眠曲最适合提升跑步步频"],
     1, "Nhạc tiết tấu ~120 BPM giúp tăng sức bền ~10% và giữ nhịp chạy đều, nhưng chạy ngoài trời cần chú ý âm thanh giao thông."),
    ("H5G-054", "Kỹ năng ghi nhớ tên người mới quen",
     "社交场合中，刚听完对方自我介绍转眼就忘了名字，是一件颇为尴尬的事。记忆专家建议，听到对方姓名时先在对话中自然重复一遍，再在脑海里把名字与对方某个显著特征或熟人建立联想，记住率立刻就能提高三倍以上。",
     ["记不住陌生人名字说明记忆力严重衰退", "及时重复并建立特征联想有助于记住人名", "在对话中重复对方名字会显得十分失礼", "记名字最好的办法是沉默不语地盯住对方"],
     1, "Lặp lại tên đối phương một cách tự nhiên và gắn liên tưởng đặc điểm giúp tăng tỷ lệ ghi nhớ hơn ba lần."),
    ("H5G-055", "Ý nghĩa của việc viết thư tay",
     "在微信消息秒回的年代，一封贴着邮票、字迹工整的手写信件显得尤为稀缺。提笔写信时，人会不自觉地放慢语速、斟酌词句，把平时羞于当面说出口的牵挂与谢意认真落于纸上，收信人往往会把这样的信珍藏一辈子。",
     ["即时通讯软件完全取代了书信的情感价值", "手写信件承载的用心与真情格外值得珍藏", "现代人已经不再寄送任何纸质信件", "写手写信比发微信消息更加快捷省时"],
     1, "Thư tay hiếm quý trong thời đại nhắn tin tức thì vì người viết chậm rãi gửi gắm tình cảm chân thành đáng trân trọng cả đời."),
]

# --- Embedded: part_hsk5_gist_b.py ---
# HSK 5 Gist Short-Reading Part B: 55 items (H5G-056 .. H5G-110)

HSK5_GIST_B = [
    ("H5G-056", "Cơ chế hình thành thói quen",
     "行为科学家发现，单纯靠咬牙坚持很难让新习惯长久存在，更聪明的做法是把新习惯“绑定”在已有的日常动作上。比如想养成每天背单词的习惯，可以规定自己每天早晨煮完咖啡后立刻看十分钟词卡，利用旧习惯的惯性带动新行为。",
     ["养成新习惯只能靠强大的意志力硬撑", "将新行为绑定到旧习惯上更容易坚持", "喝咖啡会降低早晨背单词的记忆效果", "每天背十分钟单词没有任何实际作用"],
     1, "Gắn thói quen mới ngay sau một thói quen cũ cố định (habit stacking) giúp duy trì tự nhiên mà không cần gồng ý chí."),
    ("H5G-057", "Bản đồ ẩm thực địa phương",
     "每座城市的早点摊都是一扇微缩的文化窗口：武汉人清晨端着热干面边走边拌，广州茶楼里一盅两件慢悠悠叹早茶，北京胡同口则是刚出锅的焦圈配豆汁。尝遍各地早餐，便能直观感受到南北方截然不同的生活节拍。",
     ["中国南北方的传统早餐口味完全一致", "各地特色早餐折射出多元的地域生活节奏", "广州人吃早茶习惯边走边吃", "武汉最著名的传统早点是豆汁焦圈"],
     1, "Điểm tâm đặc trưng của Vũ Hán, Quảng Châu và Bắc Kinh phản ánh sinh động văn hóa và nhịp sống khác biệt giữa các vùng miền."),
    ("H5G-058", "Khả năng thích ứng của tre",
     "狂风袭来时，许多树干粗硬的乔木反而容易拦腰折断，而看似纤细修长的竹子却能顺着风势大幅弯曲，待暴风过去又迅速挺直身姿。竹子中空有节、刚柔并济的特性，自古以来便被中国人视作君子品格的象征。",
     ["竹子因树干纤细最容易被大风吹断", "竹子刚柔并济的特性使其极具韧性", "粗硬的乔木在狂风中绝对不会折断", "中国人把竹子视作软弱退缩的象征"],
     1, "Tre rỗng ruột có đốt, biết uốn theo gió mạnh rồi bật thẳng trở lại — biểu tượng cho sự dẻo dai vừa cứng cỏi vừa linh hoạt."),
    ("H5G-059", "Du lịch mùa thấp điểm",
     "相比国庆或春节长假人山人海、机酒价格翻倍的拥挤体验，越来越多灵活安排年假的上班族爱上了“错峰出游”。淡季出行不仅花销省下近一半，景区里也能静下心欣赏风景、与当地居民闲话家常，旅行质感截然不同。",
     ["错峰出游既节省开支又能提升旅行体验", "旅游淡季的机票和酒店价格通常更高", "所有上班族都只能在春节期间请年假", "淡季景区由于游客太少往往全天关闭"],
     0, "Đi du lịch trái mùa giúp tiết kiệm gần nửa chi phí và tận hưởng không gian yên tĩnh, chất lượng trải nghiệm cao hơn hẳn."),
    ("H5G-060", "Lợi ích của việc nấu ăn cùng con",
     "周末让孩子走进厨房帮忙择菜、洗水果或揉面团，看似会弄脏灶台、拖慢做饭进度，其实藏着极好的生活教育。孩子不仅在动手过程中认识了食材来源、锻炼了协调能力，还因为参与了劳动而不再轻易挑食浪费。",
     ["不应该让孩子进入厨房以免弄脏灶台", "亲子共同下厨有助培养劳动意识与饮食习惯", "孩子参与做饭会变得更加挑食", "只有中学以上的孩子才能帮忙择菜"],
     1, "Cho con cùng vào bếp rèn sự khéo léo, hiểu nguồn gốc thực phẩm và giảm hẳn thói quen kén ăn lãng phí."),
    ("H5G-061", "Bảo tồn nghề đan tre",
     "随着塑料制品普及，一度家家必备的竹篮、竹筛逐渐淡出日常生活。为了让老手艺活下去，几位返乡青年将传统竹编工艺与现代极简设计结合，创作出轻盈雅致的竹编吊灯、茶盘与手提包，不仅畅销国内，还远销欧洲设计展。",
     ["塑料制品普及让竹编工艺彻底绝迹", "融入现代设计让传统竹编焕发市场新机", "竹编吊灯在欧洲设计展上无人问津", "返乡青年只制作传统农用竹篮竹筛"],
     1, "Kết hợp kỹ thuật đan tre truyền thống với thiết kế tối giản hiện đại giúp sản phẩm mở rộng thị trường trong và ngoài nước."),
    ("H5G-062", "Kỹ năng thuyết phục bằng ví dụ",
     "向非专业人士解释深奥的技术概念时，堆砌满口行业术语只会让人听得云里雾里。如果能打个贴近日常生活的比方，比如把电脑内存比作书桌桌面、把硬盘比作书架，听众几秒钟就能恍然大悟，沟通效率立竿见影。",
     ["解释技术概念时使用越多术语越清晰", "用生活类比解释专业概念更易于理解", "电脑硬盘和内存的功能完全相同", "非专业人士无法理解任何科技原理"],
     1, "Dùng phép ví von gần gũi (RAM như mặt bàn, ổ cứng như giá sách) giúp người nghe không chuyên hiểu ngay khái niệm kỹ thuật."),
    ("H5G-063", "Chăm sóc giấc ngủ trẻ nhỏ",
     "儿科医生指出，学龄儿童正处于生长激素分泌旺盛的阶段，而这种激素主要在夜间深睡时大量释放。如果孩子长期因为写作业或玩平板电脑拖到深夜才睡，不仅影响次日课堂注意力，还可能对身高发育造成不利影响。",
     ["生长激素主要在白天剧烈运动时分泌", "充足规律的夜间睡眠对儿童发育极为重要", "睡前玩平板电脑能帮助儿童更快入睡", "熬夜写作业对学龄儿童身高没有影响"],
     1, "Hormone tăng trưởng tiết mạnh nhất khi ngủ sâu ban đêm; thức khuya vừa giảm tập trung học vừa ảnh hưởng phát triển chiều cao."),
    ("H5G-064", "Quản lý cảm xúc khi đầu tư",
     "在金融市场中，真正导致普通投资者亏损的，往往不是缺乏复杂的分析模型，而是难以克制内心的贪婪与恐惧。行情大涨时盲目追高，稍有回调又恐慌割肉；懂得制定纪律并坚持长期分散配置，才能穿越市场周期波动。",
     ["复杂的分析模型能保证投资稳赚不赔", "克服情绪冲动并严守纪律是稳健投资的关键", "行情大涨时全仓追高最容易获得收益", "普通投资者不需要考虑分散配置"],
     1, "Lòng tham và nỗi sợ khiến nhà đầu tư mua đỉnh bán đáy; kỷ luật và phân bổ dài hạn mới giúp vượt qua biến động."),
    ("H5G-065", "Sức sống của thư viện lưu động",
     "在偏远牧区和山乡，固定图书馆往往距离村落几十公里，借书极不方便。近年来，一辆辆满载绘本、农技手册和文学名著的“流动图书车”定期开进村口，不仅免费借阅，还组织露天读书会，把书香送到了群众家门口。",
     ["偏远山乡已经建满大型固定图书馆", "流动图书车有效打通了基层阅读服务", "流动图书车只向村民出售高价书籍", "山乡群众对农技手册和名著毫无兴趣"],
     1, "Xe thư viện lưu động đưa sách miễn phí và sinh hoạt đọc sách đến tận thôn bản, khắc phục khoảng cách địa lý."),
    ("H5G-066", "Văn hóa trà sữa ít đường",
     "前些年，高糖高脂的甜饮风靡街头，但随着健康意识觉醒，如今年轻人在点奶茶时纷纷勾选“三分糖”甚至“无糖”，配料也更偏好鲜奶、原叶茶和天然水果。消费需求的变化正倒逼饮品行业朝着更透明、更轻负担的方向升级。",
     ["年轻消费者如今更偏爱极高糖分饮品", "健康消费趋势正推动茶饮行业向低糖天然升级", "饮品行业拒绝调整配料比例", "无糖鲜奶茶在市场上几乎没有销量"],
     1, "Người trẻ chuyển sang chọn ít/không đường và nguyên liệu tự nhiên, thúc đẩy ngành đồ uống nâng cấp theo hướng lành mạnh."),
    ("H5G-067", "Tác dụng của nhật ký cảm xúc",
     "当我们陷入莫名烦躁或沮丧时，脑海里的情绪往往像一团纠缠的毛线。心理学研究发现，花十分钟把此刻的真实感受和诱因诚实地写进本子里，将抽象的情绪转化为具体文字，大脑负责焦虑的区域活跃度便会明显下降。",
     ["把烦恼写下来会让人的焦虑感加倍", "用文字梳理情绪有助于缓解烦躁与焦虑", "心理学家认为不应当记录负面感受", "写情绪日记每天必须超过两小时"],
     1, "Ghi lại cảm xúc và nguyên nhân thành câu chữ cụ thể giúp giảm rõ rệt hoạt động của vùng não gây lo âu."),
    ("H5G-068", "Trải nghiệm bảo tàng tương tác",
     "过去参观博物馆大多只能隔着玻璃柜看静态展品和枯燥铭牌，孩子们往往走马观花不到半小时就喊无聊。如今许多新馆引入全息投影、触摸屏和古代工艺体验区，让观众亲手拓印碑文、拼装古建筑模型，逛一整天仍意犹未尽。",
     ["互动体验让博物馆参观变得生动有趣", "现代博物馆已经全面取消了实物展品", "孩子们依然觉得互动博物馆枯燥无聊", "全息投影技术不适合用于历史展览"],
     0, "Công nghệ chiếu 3D và khu trải nghiệm thực hành giúp khách tham quan, nhất là trẻ em, say mê khám phá bảo tàng."),
    ("H5G-069", "Tôn trọng sự khác biệt tính cách",
     "团队里既有善于活跃气氛、点子频出的外向型成员，也有话语不多但心思缜密、执行稳健的内向型成员。优秀的管理者从不强求把所有人都改造成同一副模样，而是根据性格特点合理分工，让不同优势彼此互补。",
     ["外向型成员在所有岗位上都优于内向者", "管理者应善用不同性格优势实现团队互补", "内向型员工不适合参与团队协作项目", "团队成员性格完全相同才能提高效率"],
     1, "Người quản lý giỏi phân công theo thế mạnh hướng nội/hướng ngoại để các thành viên bổ trợ lẫn nhau."),
    ("H5G-070", "Khám phá ẩm thực theo mùa",
     "中国传统饮食十分讲究“不时不食”，意思是顺应节气吃当季自然成熟的食材。春季采鲜嫩春笋，夏季食清甜西瓜，秋日品肥美大闸蟹，冬夜炖温补萝卜羊肉汤。应季食材不仅价格实惠、风味最佳，也最契合人体随季节变化的营养需求。",
     ["“不时不食”意思是不要按时吃饭", "顺应季节吃应季食材既美味又契合养生", "反季节大棚蔬菜比应季蔬果更便宜鲜美", "冬天最适合大量食用寒凉的西瓜"],
     1, "'Bất thời bất thực' khuyên ăn thực phẩm đúng mùa vụ: vừa ngon, rẻ vừa hợp nhu cầu dinh dưỡng cơ thể theo tiết khí."),
    ("H5G-071", "Sức mạnh của lời hứa nhỏ",
     "许多人把信誉看成大事上才需要兑现的品德，却对迟到十分钟、答应帮人发文件却忘在脑后等小事不以为意。殊不知，别人判断你是否靠谱，恰恰是从这些日常小节开始积累的，小事次次有回音，大事别人才敢放心托付。",
     ["日常小事上的爽约不会影响个人信誉", "在日常小事上守信才能赢得他人的深度信任", "只有签了正式合同才需要遵守承诺", "偶尔忘记回复文件能显得工作忙碌"],
     1, "Uy tín được tích lũy từ việc giữ chữ tín trong từng chi tiết nhỏ hằng ngày; việc nhỏ đáng tin thì việc lớn mới được giao phó."),
    ("H5G-072", "Lợi ích của việc học thêm kỹ năng ngoài ngành",
     "一位主攻软件开发的工程师业余时间自学了心理学和平面排版，原本只是出于兴趣，没想到在后来负责用户界面改版时，这些跨界知识帮他精准洞察了用户习惯，大幅提升了产品满意度。跨界学习常能带来意想不到的复利效应。",
     ["学习本专业以外的知识纯粹是浪费精力", "跨界学习积累的知识常能在工作中产生协同优势", "工程师不需要了解用户心理和界面美观", "只有辞职转行后业余爱好才有价值"],
     1, "Kiến thức liên ngành (tâm lý học, bố cục đồ họa) giúp kỹ sư phần mềm tạo đột phá khi cải tiến giao diện người dùng."),
    ("H5G-073", "An toàn khi đạp xe ban đêm",
     "夏夜凉爽，越来越多市民选择晚饭后沿河道骑行锻炼。但夜间光线昏暗，汽车司机很难及时察觉穿着深色衣服的无灯自行车。交警提醒夜骑爱好者务必佩戴安全头盔，安装前后警示车灯并穿着带反光条的服装，确保自身醒目可见。",
     ["夏夜骑行穿着深色衣服更加凉爽安全", "夜间骑行应配备头盔车灯和反光装备", "河道周边光线昏暗所以禁止夜间骑车", "安装车灯会分散骑行者的注意力"],
     1, "Đạp xe ban đêm cần đội mũ bảo hiểm, lắp đèn trước sau và mặc đồ có dải phản quang để các phương tiện dễ nhận diện."),
    ("H5G-074", "Chăm sóc cây cảnh mùa hè",
     "盛夏酷暑，不少人看见阳台上盆栽的叶子发蔫，便赶紧在正午烈日下浇一大瓢冰凉的自来水。园艺师指出，此时土壤温度极高，突然浇冷水容易刺激植物根系受损，正确做法是选择清晨或傍晚凉爽时段用常温水慢慢浇透。",
     ["正午烈日下浇冰水最能帮盆栽降温", "夏季给盆栽浇水宜选早晚并用常温水", "盆栽叶子发蔫说明必须立刻施肥", "夏天应该把所有绿植搬进冰箱冷藏"],
     1, "Tưới nước lạnh giữa trưa nắng làm sốc rễ khi đất đang nóng; cần tưới nước thường vào sáng sớm hoặc chiều mát."),
    ("H5G-075", "Bí quyết đọc bản đồ tàu điện ngầm",
     "初到一座拥有十几条地铁线的特大城市，密密麻麻的换乘图常让游客眼花缭乱。其实只需先锁定终点站所在的线路颜色和方向终点名称，再找出与当前线路相交的换乘枢纽，顺着站内清晰的地标指示走，几分钟就能轻松上手。",
     ["特大城市的地铁换乘图普通人根本看不懂", "抓住线路颜色方向与换乘站就能轻松坐地铁", "坐地铁不需要确认列车的行进终点方向", "换乘地铁时最好忽略站内的地面指引"],
     1, "Chỉ cần nắm màu tuyến, ga cuối hướng đi và ga trung chuyển giao cắt là có thể đi tàu điện ngầm thành thạo nhanh chóng."),
    ("H5G-076", "Quản lý kho lưu trữ ảnh số",
     "智能手机拍照零成本，很多人几年下来相册里存了上万张照片，可真正想找某次旅行的合影时却要翻找半天。如果养成每次旅行结束后及时删除模糊废片、按“年份加地点”归入相册文件夹的习惯，回忆既清爽又触手可及。",
     ["手机拍照成本低所以不需要清理废片", "定期整理分类电子照片便于日后查找回忆", "把上万张照片混在一起最方便检索", "旅行结束后应当把所有照片全部删除"],
     1, "Xóa ảnh hỏng và phân loại theo 'năm + địa điểm' ngay sau mỗi chuyến đi giúp tìm lại kỷ niệm nhanh chóng gọn gàng."),
    ("H5G-077", "Lợi ích của việc ăn cùng gia đình",
     "多项追踪调查显示，每周至少有四五次全家人围坐共进晚餐的青少年，不仅饮食结构更均衡、少吃垃圾食品，而且在面对学业压力时情绪更稳定，与父母沟通的意愿也明显高于独自吃饭的同龄人。",
     ["青少年独自吃快餐更有益于学业专注", "定期全家共进晚餐有益于青少年身心健康", "餐桌沟通会增加青少年的学业压力", "饮食均衡与是否和家人吃饭毫无关联"],
     1, "Ăn tối cùng gia đình thường xuyên giúp thanh thiếu niên ăn uống cân bằng hơn, tâm lý ổn định và cởi mở chia sẻ với cha mẹ."),
    ("H5G-078", "Kinh nghiệm xử lý hàng lỗi trong thương mại",
     "做跨境外贸时，偶发的运输磕碰或批次瑕疵在所难免，关键在于售后响应速度与态度。如果工厂在核实图片后迅速给出折价补偿或随下批货免费补发配件的方案，绝大多数海外买家不仅不会终止合作，反而会认为这是一家值得信赖的长期伙伴。",
     ["外贸出现运输瑕疵必然导致客户永久流失", "迅速坦诚的售后补救能巩固海外客户信任", "工厂遇到货物瑕疵应尽量拖延回复时间", "海外买家只关心单价不在乎售后服务"],
     1, "Phản hồi nhanh và chủ động bù đắp khi có lỗi hàng hóa giúp giữ chân và tăng niềm tin lâu dài từ đối tác nước ngoài."),
    ("H5G-079", "Học cách quan sát khi đi du lịch",
     "同样的古镇，有的人只顾着低头找网红打卡点拍照修图，回去后连古镇的历史渊源都说不上来；有的人则放慢脚步，观察屋檐雕花、听船夫唱几句小调，短短一天便收获了满载温度的独特记忆。旅行的收获深浅，取决于观看世界的心境。",
     ["去古镇旅游必须按网红清单全部拍照", "放慢脚步细心观察才能收获深层旅行体验", "古镇的历史文化只能靠看宣传册了解", "拍照修图是感受当地文化的最佳方式"],
     1, "Chậm lại quan sát chi tiết kiến trúc và đời sống bản địa mang lại ký ức sâu sắc hơn nhiều so với chỉ chạy theo điểm check-in."),
    ("H5G-080", "Phòng tránh mỏi mắt khi lái xe đường dài",
     "高速公路视野单调、路面平直，连续驾驶超过两小时后，司机极易陷入“公路催眠”状态，反应速度明显变慢。安全规范建议每行驶两小时务必驶入服务区休息十五分钟，下车舒展四肢、喝口水提神，千万不可为了赶路疲劳硬撑。",
     ["高速公路路面平直不容易让人产生困意", "长途驾车每两小时进服务区休整可保障安全", "连续驾驶四小时不休息能提高赶路效率", "感到疲劳时只要开大空调就能彻底消除隐患"],
     1, "Lái xe liên tục trên cao tốc dễ gây trạng thái thôi miên đường dài; cần nghỉ 15 phút mỗi 2 giờ tại trạm dừng chân."),
    ("H5G-081", "Giữ lửa đam mê nghề nghiệp",
     "任何一份工作干上三五年，新鲜感退去后都难免出现职业倦怠期。此时未必非要仓促辞职，试着在现有岗位上主动申请一项跨部门新项目，或者把积累的经验整理成内部分享课程，往往能在新的挑战中重新找回成就感。",
     ["出现职业倦怠时必须立刻辞职换行业", "通过承担新挑战与经验分享可缓解职业倦怠", "工作三五年后不可能再获得任何成就感", "整理内部分享课程会加剧职场疲惫"],
     1, "Chủ động nhận dự án mới hoặc chia sẻ kinh nghiệm nội bộ giúp tìm lại hứng khởi thay vì vội vàng nghỉ việc khi chán nản."),
    ("H5G-082", "Giá trị của những câu hỏi ngây thơ",
     "在一次面向青少年的科普讲座后，一名小学生举手提问：“既然太阳一直在燃烧，为什么太空里没有氧气它却不会熄灭？”这个看似天真的问题赢得了天文学家的热烈掌声，因为它恰好触及了核聚变与普通化学燃烧的本质区别。",
     ["小学生提出的问题毫无科学价值", "看似天真的提问往往能直击科学原理核心", "太阳之所以发光是因为太空中充满氧气", "天文学家拒绝回答小学生的现场提问"],
     1, "Câu hỏi hồn nhiên của học sinh tiểu học chạm đúng bản chất khác biệt giữa phản ứng nhiệt hạch và sự cháy thông thường."),
    ("H5G-083", "Chọn màu sắc cho không gian học tập",
     "色彩心理学指出，居住与学习环境的色调会潜移默化地影响人的专注度。过于刺眼的大红或荧光黄容易让人心浮气躁，而柔和的米白、浅灰搭配适度冷调青绿，则能舒缓视觉疲劳，帮助人在书桌前保持持久的冷静与专注。",
     ["荧光黄和大红色最适合用来粉刷书房墙壁", "柔和清雅的色调更利于学习时保持专注", "环境颜色对人的心理状态没有任何作用", "书房里应该完全漆成纯黑色以防分心"],
     1, "Gam màu dịu nhẹ như trắng kem, xám nhạt, xanh ngọc dịu giúp giảm mỏi mắt và duy trì sự tập trung lâu dài."),
    ("H5G-084", "Tầm quan trọng của sao lưu dữ liệu",
     "小周花了三个月整理的毕业论文资料和实验图表，全存在一台旧笔记本电脑里，从未做过备份。答辩前一周硬盘突然损坏，几乎所有心血险些付诸东流。业内通行的“三二一备份原则”——三份拷贝、两种介质、一份异地或云端保存——平时看着麻烦，关键时刻能救命。",
     ["毕业论文资料只存在一台电脑里非常安全", "养成多介质与云端备份习惯能防范数据灾难", "电脑硬盘损坏后数据都能免费无损找回", "“三二一备份原则”只适用于大型银行"],
     1, "Sự cố hỏng ổ cứng của Tiểu Châu nhấn mạnh tầm quan trọng của nguyên tắc sao lưu 3-2-1 đa thiết bị và đám mây."),
    ("H5G-085", "Sức mạnh của sự kiên trì trong học nhạc",
     "钢琴老师常对初学儿童的家长说，与其周末突击练琴三个小时，不如每天晚饭后专注练习二十分钟。肌肉记忆和听觉敏锐度的形成需要高频次、短间隔的反复巩固，细水长流的日课远比偶尔一次的疲劳突击见效快。",
     ["周末突击练琴三小时进步速度最快", "每天短时高频练习比偶尔突击更有效", "学习钢琴不需要培养手指肌肉记忆", "儿童每天晚饭后绝对不能练习乐器"],
     1, "Trí nhớ cơ bắp và cảm âm cần củng cố đều đặn mỗi ngày 20 phút thay vì dồn ép 3 tiếng vào cuối tuần."),
    ("H5G-086", "Học cách đọc bản tin thời tiết chuẩn",
     "看到天气预报写着“降水概率百分之七十”，不少人误以为是“一天里有七成时间在下雨”。气象专家解释，这个数字实际上是指在相似大气条件下，该区域出现降雨的可能性高达七成，与降雨持续时长或雨量大小并无直接对应。",
     ["降水概率七成代表全天七成时间都在下雨", "降水概率反映的是该区域出现降雨的可能性", "降水概率越高说明降雨量一定达到暴雨级别", "气象专家认为降水概率数据没有参考意义"],
     1, "Xác suất mưa 70% biểu thị khả năng có mưa trong khu vực ở điều kiện khí quyển tương tự, không phải thời lượng hay lượng mưa."),
    ("H5G-087", "Văn hóa chia sẻ bữa ăn",
     "许多外国游客初到中国餐馆聚餐时，对大家围着圆桌共享十来道菜的合餐制感到新奇。随着健康理念升级，如今使用公筷公勺已成为餐桌新风尚——既保留了中国人围坐共享、热热闹闹的团圆氛围，又兼顾了现代饮食卫生。",
     ["中国餐馆如今已全部取消圆桌合餐传统", "使用公筷公勺兼顾了团圆氛围与饮食卫生", "外国游客普遍反感围桌分享菜肴", "使用公筷会让聚餐气氛变得十分冷淡"],
     1, "Dùng đũa muỗng chung vừa giữ nét ấm cúng quây quần của văn hóa mâm cơm tròn vừa đảm bảo vệ sinh hiện đại."),
    ("H5G-088", "Nghệ thuật kể chuyện trong quảng cáo",
     "过去不少商业广告习惯把商品卖点大声重复三遍，观众往往一看到就顺手点“跳过”。如今真正刷屏的优质短片，常常先讲一个贴近普通人亲情或奋斗的暖心故事，直到结尾才自然带出品牌理念，润物细无声地赢得了观众好感。",
     ["反复大声喊出卖点的广告最受观众喜爱", "以真情故事传递理念的广告更易打动观众", "优质广告短片结尾绝对不能出现品牌信息", "观众看到任何广告短片都会立刻跳过"],
     1, "Quảng cáo kể câu chuyện cảm động gần gũi rồi lồng ghép tinh tế giá trị thương hiệu dễ chinh phục thiện cảm người xem hơn."),
    ("H5G-089", "Thay đổi góc nhìn khi gặp kẹt xe",
     "早高峰堵在环路上寸步难行时，按喇叭和焦躁抱怨既无法让前车凭空消失，只会让自己血压飙升、破坏一整天的好心情。把这段被迫停滞的二十分钟用来听一期外语播客或有声书，堵车反而成了难得的个人充电时光。",
     ["堵车时频繁按喇叭可以加快路面通行", "善用堵车时间听书学习能变烦躁为收获", "早高峰堵车必然会毁掉一整天的心情", "开车途中绝对不能收听任何音频节目"],
     1, "Chuyển thời gian kẹt xe thành dịp nghe podcast/sách nói giúp giữ bình tĩnh và tận dụng thời gian hữu ích."),
    ("H5G-090", "Ý nghĩa của không gian xanh trên ban công",
     "住在高层公寓里没有院子，并不妨碍亲近自然。利用几平方米的小阳台种上薄荷、迷迭香和小番茄，每天清晨推开窗闻着草木清香，亲手摘几片新鲜香草泡茶或入菜，小小的“空中菜园”能为都市生活注入无限生机。",
     ["高层公寓居民完全没有条件种植植物", "利用阳台种花草蔬果也能增添都市生活乐趣", "薄荷和迷迭香只能种植在大型农场里", "阳台种植香草会严重影响室内采光"],
     1, "Tận dụng ban công nhỏ trồng thảo mộc và cà chua bi mang lại niềm vui và sức sống thiên nhiên cho cư dân chung cư."),
    ("H5G-091", "Sự khác biệt giữa bận rộn và hiệu quả",
     "办公室里总有些人从早到晚忙得脚不沾地，回复无数琐碎消息，可季度复盘时却拿不出一项核心成果。真正的专业人士懂得区分“忙碌”与“高效”，每天先把最能创造价值的两件大事做透，其余琐事集中时段批量处理。",
     ["每天回复消息越多说明工作产出越高", "聚焦高价值核心任务才是真正的高效工作", "专业人士从不处理任何日常琐碎事务", "工作时间越长季度核心成果一定越突出"],
     1, "Bận rộn việc vặt khác với hiệu quả; ưu tiên làm trọn vẹn những việc tạo giá trị cốt lõi mới tạo ra thành quả thật."),
    ("H5G-092", "Cách bảo vệ sách giấy bền đẹp",
     "喜爱藏书的人都知道，纸质书最怕潮湿发霉和阳光暴晒。把书架摆放在避光通风的墙面，避免用圆珠笔在书页上涂抹，翻阅厚重精装书时先从前后向中间轻轻压平书脊，一本好书便能历经数十年依然平整如新。",
     ["纸质书放在阳光直射的窗台最能防潮", "避光防潮和正确翻阅能让纸质书历久弥新", "精装厚书应该直接用力对折方便阅读", "用圆珠笔在书页上涂画有助于保护纸张"],
     1, "Tránh ẩm mốc, tránh nắng gắt và mở gáy sách đúng cách giúp sách giấy bền đẹp suốt nhiều thập kỷ."),
    ("H5G-093", "Sức hấp dẫn của du lịch đường sắt xuyên cảnh",
     "近年来，多条穿越雪山、草原与花海的观光旅游专列备受追捧。列车不仅配备全景大车窗和地方风味餐车，还采取“夜行日游”模式，乘客在舒适卧铺上一觉醒来便置身下一座风景名城，免去了频繁换酒店搬行李的奔波之苦。",
     ["观光旅游专列因为速度慢而无人问津", "夜行日游观光专列兼顾了赏景与省心舒适", "乘坐旅游专列必须每天更换不同酒店", "观光专列不提供餐车和卧铺服务"],
     1, "Đoàn tàu du lịch 'đi đêm chơi ngày' có cửa kính toàn cảnh, ẩm thực địa phương và giường nằm êm ái giúp du khách đỡ mệt mỏi."),
    ("H5G-094", "Giáo dục tài chính từ nhỏ",
     "与其等孩子成年后再去面对信用卡透支的风险，不如从小借助零花钱进行财商启蒙。让孩子把零花钱分成“日常消费”“储蓄梦想”和“爱心分享”三个小罐子，亲身体验延迟满足后买到心爱玩具的喜悦，比口头说教管用百倍。",
     ["孩子成年之前不应该接触任何零花钱", "用零花钱分类管理可有效启蒙孩子财商", "口头反复说教比亲身实践更能教会理财", "给孩子零花钱必然导致日后乱花钱"],
     1, "Chia tiền tiêu vặt vào 3 lọ (tiêu dùng, tiết kiệm, sẻ chia) giúp trẻ học quản lý tài chính và biết trì hoãn hưởng thụ từ sớm."),
    ("H5G-095", "Độ tin cậy của đánh giá mua sắm trực tuyến",
     "网购挑选商品时，光看首页清一色的五星好评往往容易踩雷。经验丰富的买家通常会专门点开“追评”和“带图差评”仔细翻看：追评能反映物品使用一两个月后的真实耐用度，而差评则能帮你判断那些缺点是否在自己可接受范围内。",
     ["网购只要看到五星好评就可以放心下单", "查看追评与带图差评更有助看清商品真实品质", "商品差评全部是竞争对手恶意伪造的", "追评只反映商品刚拆封时的第一印象"],
     1, "Đánh giá bổ sung sau thời gian sử dụng và đánh giá chê kèm ảnh thật giúp người mua nhìn rõ độ bền và nhược điểm thực tế."),
    ("H5G-096", "Tác động tích cực của việc học ngoại ngữ lên não bộ",
     "神经影像学研究表明，长期熟练使用两门及以上语言的人，大脑在切换不同语系时会频繁锻炼前额叶的执行控制功能。这种日常“脑力健身”不仅提升多任务处理能力，还能在一定程度上延缓中老年时期的认知功能退化。",
     ["学习多种语言会导致大脑记忆空间不足", "长期使用双语有助锻炼大脑并延缓认知退化", "只有儿童学外语才会对大脑产生益处", "切换语言会削弱大脑的执行控制功能"],
     1, "Sử dụng thành thạo hai ngôn ngữ trở lên kích thích vùng vỏ não trước trán và giúp làm chậm quá trình suy giảm nhận thức tuổi già."),
    ("H5G-097", "Văn hóa sửa chữa đồ da thủ công",
     "老城街角那间不起眼的修鞋补包铺开了三十年，老板周师傅手艺精湛，一双鞋底磨偏的皮鞋或拉链崩开的公文包，经他一双巧手修补上油后便焕然一新。许多老顾客宁愿多走两站路来找他，不仅为了省钱，更舍不得扔掉陪伴多年的旧物记忆。",
     ["修鞋铺因没有顾客已经停业多年", "精湛修补手艺既延续物品寿命又留住情感记忆", "老顾客找周师傅纯粹是因为买不起新鞋", "周师傅只负责出售全新品牌公文包"],
     1, "Tay nghề sửa đồ da tinh xảo của chú Chu vừa giúp tiết kiệm vừa giữ gìn kỷ niệm gắn bó với những món đồ cũ."),
    ("H5G-098", "Học cách khen quá trình thay vì khen thông minh",
     "发展心理学实验发现，总被夸奖“你真聪明”的孩子，面对更难的题目时往往选择退缩，害怕做错了显得自己不聪明；而被夸奖“你刚才换了三种思路坚持算出来，真有韧劲”的孩子，反而更敢于迎难而上。表扬努力与策略，才能养出抗挫力。",
     ["经常夸孩子聪明最能激发他们挑战难题", "肯定努力与方法比单纯夸聪明更能培养抗挫力", "面对难题退缩的孩子通常智商较低", "家长在任何情况下都不应当表扬孩子"],
     1, "Khen ngợi sự nỗ lực và chiến lược tư duy giúp trẻ dám đối mặt thử thách hơn là chỉ khen 'thông minh'."),
    ("H5G-099", "Tầm quan trọng của nhiệt độ phòng ngủ",
     "不少人冬天喜欢把卧室暖气开得像夏天一样燥热，结果半夜频频口渴醒来、睡眠质量大打折扣。睡眠研究显示，人体入睡时核心体温需要略微下降，卧室保持在十八至二十二摄氏度并适度保湿，最有利于进入深层甜睡。",
     ["卧室温度越高冬天睡得越香沉", "略微凉爽且湿度适宜的卧室最助于深睡", "人体入睡时核心体温需要大幅升高", "冬天开暖气不需要注意室内空气湿度"],
     1, "Nhiệt độ phòng ngủ khoảng 18–22°C cùng độ ẩm phù hợp hỗ trợ cơ thể hạ thân nhiệt lõi nhẹ để ngủ sâu."),
    ("H5G-100", "Sức mạnh của cộng đồng chạy bộ",
     "一个人清晨起床跑步，遇到阴雨天或稍感疲惫就很容易在被窝里妥协；可加入小区跑团后，看到群里队友准时打卡、互相鼓励配速，那份被同伴期待的仪式感常常推着你换上跑鞋走出家门。良性的社群氛围，是战胜惰性的好帮手。",
     ["加入跑团会打乱个人的自由锻炼节奏", "积极的社群氛围能互相督促克服惰性", "只有阴雨天才适合和跑团一起跑步", "独自跑步比加入跑团更容易长期坚持"],
     1, "Tham gia nhóm chạy bộ tạo động lực tinh thần tích cực từ bạn đồng hành, giúp dễ dàng thắng sự lười biếng."),
    ("H5G-101", "Lợi ích của việc nấu ăn ít muối",
     "中国居民膳食指南建议成年人每天食盐摄入量不超过五克，但许多重口味外卖单单一份菜的含盐量就已超标。长期高盐饮食是诱发高血压的重要推手。在家做饭时用葱姜蒜、柠檬汁和天然香料提鲜，既能大幅减盐，又不失美味层次。",
     ["成年人每天至少应摄入十克以上食盐", "用天然香料提鲜可有效控盐并守护健康", "减少放盐会让所有家常菜变得难以下咽", "高盐饮食与高血压之间没有任何关系"],
     1, "Dùng hành gừng tỏi, chanh và gia vị tự nhiên giúp món ăn đậm đà mà vẫn giảm muối theo khuyến nghị <=5g/ngày."),
    ("H5G-102", "Kỹ năng tổ chức hội thảo trực tuyến",
     "线上视频会议省去了跨城差旅成本，却常因为缺乏眼神交流而容易让参会者分神。经验丰富的会议主持人通常会在开场明确三项议程，每十五分钟发起一次简短投票或点名互动，并在四十五分钟内准时收尾，让线上沟通同样紧凑高效。",
     ["线上会议时间越长讨论效果越充分", "清晰议程配合高频互动可提升线上会议效率", "视频会议因为省去差旅所以不需要准备议程", "线上会议绝对不能进行投票或点名提问"],
     1, "Chốt rõ 3 nội dung đầu giờ, tương tác mỗi 15 phút và gói gọn trong 45 phút giúp họp trực tuyến tập trung hiệu quả."),
    ("H5G-103", "Tư duy dài hạn trong trồng rừng",
     "在风沙肆虐的荒漠边缘植树造林，头三五年几乎看不到成片绿荫，树苗成活率也常因干旱起伏不定。但一代代治沙人没有急功近利，而是先铺设草方格固沙，再耐心地逐年补种耐旱灌木，二十年后终于筑起了一道抵御沙尘暴的绿色长城。",
     ["荒漠植树一年内就能形成茂密森林", "遵循生态规律并长期坚持终能变荒漠为绿洲", "草方格固沙对提高树苗成活率毫无帮助", "干旱地区完全不可能成活任何植物"],
     1, "Chống sa mạc hóa đòi hỏi kiên trì nhiều năm theo đúng quy luật tự nhiên: cố định cát bằng ô cỏ rồi trồng cây chịu hạn."),
    ("H5G-104", "Giá trị của những cuộc trò chuyện với người cao tuổi",
     "周末回乡下看望外公外婆，陪他们翻看泛黄的家庭相册，听老人娓娓道来几十年前的邻里趣事与创业艰辛，你会惊讶地发现，那些书本上抽象的时代变迁瞬间变得有血有肉。多陪长辈聊聊天，既排解了他们的孤单，也丰盈了自己的生命厚度。",
     ["听老人讲过去的故事陈旧乏味毫无意义", "倾听长辈回忆既温暖老人又让自己收获感悟", "年轻一代无法从泛黄相册中了解时代变迁", "探望外公外婆只需寄送礼物不必聊天"],
     1, "Trò chuyện cùng ông bà qua tập ảnh cũ vừa giúp người già đỡ cô đơn vừa giúp người trẻ cảm nhận sinh động chiều sâu lịch sử gia đình."),
    ("H5G-105", "Tối ưu hóa không gian làm việc tại nhà",
     "远程办公让很多人省去了通勤烦恼，却也容易造成工作与生活界限模糊，甚至躺在床上回邮件。效率专家建议，即便居住空间有限，也应划分出一张专属书桌只在工作时使用，下班后合上电脑离开书桌，用明确的物理仪式感告诉大脑进入休息状态。",
     ["远程办公时躺在床上处理工作最放松高效", "划分专属工作区域有助于明确工作与生活界限", "居住空间小就完全无法实现高效远程办公", "下班后保持电脑常亮更能帮助大脑放松"],
     1, "Tách bạch góc bàn làm việc riêng và đóng máy khi hết giờ tạo tín hiệu rõ ràng phân định công việc và nghỉ ngơi."),
    ("H5G-106", "Sự kỳ diệu của thiên văn nghiệp dư",
     "很多人以为观测星空必须依靠科研机构的巨型射电望远镜，其实在远离城市光污染的郊外晴夜，只需一副入门级双筒望远镜和一款星图软件，就能清晰望见月球表面的环形山、木星的四颗卫星以及银河淡淡的星云光带。",
     ["普通人没有巨型望远镜就无法观测星空", "借助简易器材在暗夜郊外也能领略星空奇观", "城市中心光污染越强越容易看清银河", "双筒望远镜看不到月球表面的任何特征"],
     1, "Ở ngoại ô ít ô nhiễm ánh sáng, chỉ cần ống nhòm phổ thông và ứng dụng bản đồ sao là quan sát được miệng hố Mặt Trăng và vệ tinh Sao Mộc."),
    ("H5G-107", "Kỹ năng đọc hợp đồng bảo hiểm",
     "购买商业健康保险时，许多人只听业务员强调“最高保额高达数百万”，却忽略了条款里的免赔额、等待期以及既往症免责范围。投保前花半小时逐项弄清赔付条件与除外责任，才能真正买到关键时刻用得上的安心保障。",
     ["买保险只需关注最高保额数字越高越好", "投保前弄清免赔额与免责条款才能避免理赔落空", "所有健康保险签约当天就能立刻全额赔付", "保险合同条款太长普通人没有必要阅读"],
     1, "Hiểu rõ mức miễn thường, thời gian chờ và điều khoản loại trừ trước khi ký hợp đồng giúp đảm bảo quyền lợi bồi thường thực tế."),
    ("H5G-108", "Nghệ thuật lắng nghe trong dịch vụ khách hàng",
     "当顾客怒气冲冲地打来投诉电话时，客服人员如果立刻打断并急于辩解“这不符合公司规定”，火药味只会瞬间升级。优秀的客服懂得先让顾客把委屈说完，用平和语气复述并认可对方的困扰，待对方情绪平复后再商讨解决方案，化解率能提高一倍。",
     ["面对投诉时立刻打断顾客辩解最能维护公司形象", "先耐心倾听共情再沟通方案更利于化解客诉", "生气打来投诉的顾客不可能接受任何解决方案", "客服人员不必理会顾客的负面情绪"],
     1, "Lắng nghe hết bức xúc và thể hiện sự thấu hiểu trước khi đề xuất giải pháp giúp hạ nhiệt và tăng gấp đôi tỷ lệ xử lý thành công."),
    ("H5G-109", "Thói quen tự đánh giá cuối tuần",
     "每周日晚上花十五分钟回顾过去七天：完成了哪三件最有价值的事？哪里耗费了过多无效时间？下周最想推进的目标是什么？坚持这个小小的周复盘习惯，能让你从被动应付日程，逐渐变成主动掌舵人生的船长。",
     ["每周复盘需要耗费一整天时间过于繁琐", "简短规律的周复盘有助提升自我掌控力", "只要每天努力加班就不需要回顾过去一周", "周复盘只关注失误不记录已完成的成绩"],
     1, "Chỉ 15 phút tổng kết cuối tuần mỗi Chủ nhật giúp rút kinh nghiệm, loại bỏ lãng phí và chủ động định hướng tuần mới."),
    ("H5G-110", "Vẻ đẹp của chữ viết tay Trung Hoa",
     "汉字不仅是记录语言的符号，更凝聚着数千年中华先民观察自然与生活的造字智慧。比如“休”字是人靠在树旁乘凉，“明”字由日与月相映成辉。在键盘输入主导的时代，偶尔提笔一横一竖地写几个汉字，仍能让人真切触摸到传统文化的温度。",
     ["汉字的结构完全没有表意规律可循", "汉字蕴含造字智慧且手写能让人感受文化底蕴", "键盘输入时代已经不再需要认识汉字结构", "“休”字由太阳和月亮两部分组成"],
     1, "Chữ Hán kết tinh trí tuệ tạo tự của cổ nhân (như 休, 明); thỉnh thoảng viết tay giúp cảm nhận sâu sắc chiều sâu văn hóa truyền thống."),
]

# --- Embedded: part_hsk5_read_a.py ---
# HSK 5 Deep Reading Passages Part A: 19 passages (H5R-001 .. H5R-019)
# Target: 240-360 chars each + 4 distinct A-D questions

HSK5_READ_A = [
    {
        "id": "H5R-001", "topic": "Trạm sửa đồ miễn phí",
        "title_cn": "巷子里的免费修理铺",
        "passage": "在苏州一条老巷子的转角处，每周六上午都会支起一张折叠木桌，上面摆满螺丝刀、电烙铁和各类零件。七十二岁的退休电工陈师傅准时坐在桌后，免费帮附近居民修理电风扇、电水壶和收音机。十年前刚退休时，陈师傅发现小区垃圾桶旁经常堆着不少只坏了一个小开关的家电，觉得既可惜又浪费，便萌生了免费维修的念头。起初只有几位熟识的老邻居拿东西来试，没想到陈师傅手艺精湛、收费分文不取，消息很快传遍了整个街道。如今，还有三位在电子厂工作的年轻人利用周末前来当学徒帮忙。陈师傅常笑着说，修好一件旧电器省下的不止是几十块钱，更是让年轻人明白东西坏了可以修补，珍惜资源的生活态度才最值钱。",
        "questions": [
            {"q_cn": "陈师傅最初为什么想开免费修理铺？", "options": ["想赚取一笔退休外快", "觉得扔掉小故障家电太浪费", "受社区居委会强制指派", "为了给年轻人提供实习基地"], "answer": "觉得扔掉小故障家电太浪费", "explanation_vi": "Đoạn văn nêu thầy Trần thấy nhiều đồ gia dụng chỉ hỏng công tắc nhỏ đã bị vứt cạnh thùng rác, thấy tiếc và lãng phí nên nảy ý định sửa miễn phí."},
            {"q_cn": "关于这个周末修理摊，下列哪项正确？", "options": ["每天下午在公园门口营业", "只负责修理新款智能手机", "有电子厂年轻人周末来帮忙", "需要提前在网上预约付费"], "answer": "有电子厂年轻人周末来帮忙", "explanation_vi": "Đoạn nêu rõ hiện có 3 bạn trẻ làm ở nhà máy điện tử tranh thủ cuối tuần đến học nghề và phụ giúp."},
            {"q_cn": "陈师傅认为免费修旧电器最有价值的是什么？", "options": ["帮居民省下高额维修费", "让自己成为街道里的名人", "传递修补与珍惜资源的态度", "收集大量可用的旧电线零件"], "answer": "传递修补与珍惜资源的态度", "explanation_vi": "Câu cuối trích lời thầy Trần: thái độ sống biết sửa chữa và trân trọng tài nguyên mới là điều đáng giá nhất."},
            {"q_cn": "最适合做这段文字标题的是：", "options": ["老巷子里的修补时光", "如何挑选耐用的电水壶", "苏州古街的旅游攻略", "现代电子厂的发展历程"], "answer": "老巷子里的修补时光", "explanation_vi": "Tiêu đề khái quát chính xác không gian con ngõ nhỏ và câu chuyện sửa đồ miễn phí cuối tuần của thầy Trần."}
        ]
    },
    {
        "id": "H5R-002", "topic": "Hiệu ứng bóng râm đô thị",
        "title_cn": "城市里的“微气候调节器”",
        "passage": "盛夏正午，站在毫无遮挡的商业广场上，地面温度常常飙升至五十摄氏度以上，热浪扑面而来；而仅仅相隔一条马路，走进绿树成荫、设有喷泉水景的林荫步道，体感温度立刻能下降五到八度。城市气象研究人员将这种小范围内的降温现象称为“绿岛效应”。树木不仅通过茂密枝叶直接阻挡强烈日照，叶片水分在阳光下不断蒸腾，还会大量吸收周围空气中的热量，其降温能力相当于同时开启了多台大型空调。更难得的是，宽阔的绿地和透水砖还能在暴雨季节迅速吸收雨水，减轻排水管网压力。近年来，许多城市在改造老旧街区时，特意把零散边角地建成“口袋公园”，用星罗棋布的绿意悄悄改变着城市的微气候，让居民在酷暑中也能找到一片清凉去处。",
        "questions": [
            {"q_cn": "林荫步道比无遮挡广场体感温度低的主要原因不包括：", "options": ["树木枝叶直接遮挡了阳光", "植物叶片蒸腾水分吸收热量", "步道周围喷泉水景辅助降温", "地下安装了大型中央空调管道"], "answer": "地下安装了大型中央空调管道", "explanation_vi": "Bài chỉ ví von khả năng làm mát của cây tương đương điều hòa chứ không hề lắp ống điều hòa dưới đất."},
            {"q_cn": "根据文章，绿地和透水砖在暴雨天有什么作用？", "options": ["阻止行人进入商业广场", "吸收雨水缓解排水管网压力", "反射阳光提高地面温度", "收集雨水用于冲洗汽车"], "answer": "吸收雨水缓解排水管网压力", "explanation_vi": "Đoạn nêu rõ thảm xanh và gạch thấm nước hấp thụ nhanh nước mưa, giảm áp lực cho hệ thống thoát nước."},
            {"q_cn": "文中提到的“口袋公园”通常建在哪里？", "options": ["远离市区的高山顶峰", "老旧街区的零散边角地", "新建成的地下地铁站内", "大型工厂的生产车间旁"], "answer": "老旧街区的零散边角地", "explanation_vi": "Bài ghi rõ nhiều thành phố tận dụng các mảnh đất thừa rải rác ở khu phố cũ để xây công viên bỏ túi."},
            {"q_cn": "这段文字主要介绍了什么？", "options": ["商业广场的建筑防晒材料", "城市绿化对微气候与防涝的积极作用", "夏季如何避免中暑的医疗知识", "空调能耗对全球变暖的影响"], "answer": "城市绿化对微气候与防涝的积极作用", "explanation_vi": "Toàn bài tập trung vào vai trò điều hòa vi khí hậu hạ nhiệt và thấm nước chống ngập của mảng xanh đô thị."}
        ]
    },
    {
        "id": "H5R-003", "topic": "Học cách đặt mục tiêu đọc sách",
        "title_cn": "把读书计划从一百本减到十二本",
        "passage": "前几年，每逢元旦我都会雄心勃勃地在笔记本首页写下“今年读完一百本书”的年度计划。为了赶进度，我买来大量畅销书单，每天像完成生产指标一样飞快翻页，甚至在地铁上连序言和注释都一概跳过。可到了年底复盘时，不仅实际只读了三十多本，更尴尬的是，当朋友问起某本书的核心观点时，我竟然脑海一片空白，连作者名字都记不大清。今年我彻底改变了策略，把目标缩减为每月精读一本好书，全年只要读透十二本。每读完一章，我都强迫自己合上书，用自己的话在空白页写下三百字读书笔记，并与书友在线交流感受。半年过去，虽然书单短了一大半，但每一本书里的智慧都真正沉淀成了我的思考养分，我才终于体会到读书贵精不贵多的真谛。",
        "questions": [
            {"q_cn": "作者前几年制定“读完一百本书”计划时出现了什么问题？", "options": ["买不到心仪的畅销书", "为了赶进度囫囵吞枣记不住内容", "每天通勤时间太短没空翻书", "朋友总向他借书导致书不够看"], "answer": "为了赶进度囫囵吞枣记不住内容", "explanation_vi": "Tác giả lật trang vội vã để chạy chỉ tiêu, cuối năm quên sạch cả luận điểm cốt lõi lẫn tên tác giả."},
            {"q_cn": "作者今年采取了什么新的阅读做法？", "options": ["每天只看十分钟网络书评", "每月精读一本并写笔记交流", "把纸质书全部换成有声读物", "完全放弃制定任何阅读目标"], "answer": "每月精读一本并写笔记交流", "explanation_vi": "Tác giả giảm mục tiêu còn 1 cuốn/tháng, gấp sách tự tóm tắt 300 chữ mỗi chương và trao đổi cùng bạn đọc."},
            {"q_cn": "半年之后，新策略给作者带来了怎样的变化？", "options": ["阅读速度比过去快了一倍", "书中的智慧真正融入了自己的思考", "觉得读书变得越来越枯燥乏味", "年底前顺利读完了一百本书"], "answer": "书中的智慧真正融入了自己的思考", "explanation_vi": "Dù danh sách ngắn hơn nhiều, trí tuệ từng cuốn sách thực sự lắng đọng thành dưỡng chất cho tư duy của tác giả."},
            {"q_cn": "作者通过自身经历最想告诉我们什么道理？", "options": ["制定年度计划时数字越大越励志", "深度消化好书远胜于盲目追求数量", "在地铁上根本不适合阅读任何书籍", "写读书笔记会严重拖慢阅读节奏"], "answer": "深度消化好书远胜于盲目追求数量", "explanation_vi": "Câu chốt nhấn mạnh chân lý 'đọc sách quý ở tinh sâu chứ không quý ở số lượng nhiều' (贵精不贵多)."}
        ]
    },
    {
        "id": "H5R-004", "topic": "Trí tuệ loài kiến",
        "title_cn": "微小身躯里的交通大师",
        "passage": "在人类为城市早晚高峰堵车绞尽脑汁时，生物学家却在不起眼的蚂蚁队列里发现了令人惊叹的交通智慧。一条通往食物源的蚁道上，数以万计的工蚁密密麻麻地双向往返，却极少出现停滞拥堵，更不会发生互相踩踏。经过高速摄像机长时间追踪分析，科学家发现蚂蚁遵循一套极其高效的“三车道法则”：中间车道专门供满载食物的返程蚂蚁直线快速通行，两侧车道则留给空手出行的蚂蚁；当迎面相遇的个体过多时，它们会通过触角轻碰传递信息素，主动调整行进速率，保持整个队伍节奏一致，从不为了抢先一秒而胡乱变道超车。这项有趣的研究正被交通工程师借鉴，用于优化未来自动驾驶车队的协同调度算法，小小的自然生灵再次成了人类的老师。",
        "questions": [
            {"q_cn": "蚂蚁队列的“三车道法则”是如何分工的？", "options": ["三条车道全部只允许单向通行", "中间给负重返程者，两侧给空手出行者", "体型大的蚂蚁走中间，小的走两侧", "随机分配车道，全靠运气避让"], "answer": "中间给负重返程者，两侧给空手出行者", "explanation_vi": "Đoạn nêu rõ làn giữa dành cho kiến mang thức ăn về tổ đi nhanh, hai làn bên cho kiến tay không đi ra."},
            {"q_cn": "当蚁道上迎面相遇的蚂蚁增多时，它们如何避免拥堵？", "options": ["立刻调头返回蚁巢放弃觅食", "不断加速变道抢先超越同伴", "用触角传信息素并统一协调速率", "等待下雨冲散拥挤的队伍"], "answer": "用触角传信息素并统一协调速率", "explanation_vi": "Kiến chạm râu truyền pheromone, chủ động điều chỉnh tốc độ đồng đều, không lấn làn vượt ẩu."},
            {"q_cn": "关于蚂蚁交通研究的应用价值，文章提到了什么？", "options": ["用来训练野生动物避开公路", "启发自动驾驶车队的协同调度算法", "帮助农民彻底清除农田害虫", "用于修建更宽阔的城市人行道"], "answer": "启发自动驾驶车队的协同调度算法", "explanation_vi": "Các kỹ sư giao thông đang tham khảo cơ chế này để tối ưu thuật toán điều phối đội xe tự lái."},
            {"q_cn": "文中“小小的自然生灵再次成了人类的老师”意在强调：", "options": ["人类的科研水平不如动物聪明", "自然界的精密机制能为现代科技提供启示", "蚂蚁拥有比人类更发达的大脑", "城市交通问题只能靠生物学家解决"], "answer": "自然界的精密机制能为现代科技提供启示", "explanation_vi": "Câu kết ca ngợi thiên nhiên là nguồn cảm hứng quý giá cho khoa học công nghệ hiện đại."}
        ]
    },
    {
        "id": "H5R-005", "topic": "Hiệu sách đêm yên tĩnh",
        "title_cn": "午夜亮着暖灯的角落",
        "passage": "在繁华商圈的一条僻静支路上，有一家坚持二十四小时营业的独立书店。每到深夜十一点，街对面的商场陆续熄灯打烊，这家书店的落地窗却依然透出温和的橘黄色灯光。推门进去，你会遇到形形色色的夜归人：有刚下夜班来读半小时诗集缓解疲惫的护士，有在赶写毕业论文的大学生，也有结束应酬后想独自静一静的职场人。店长林女士曾算过一笔账，深夜时段的图书销售额其实很难覆盖水电和人工成本，但她依然借助白天的文创茶饮收益来贴补夜间运营。她坦言，一座快节奏的大城市不能只有灯红酒绿的娱乐场所，也该为晚归或失眠的灵魂留一处免费栖息的温柔港湾。正因如此，这家书店成了无数异乡人心目中最暖的城市地标。",
        "questions": [
            {"q_cn": "深夜来到这家书店的客人主要有哪些特点？", "options": ["全部是附近通宵复习的大学生", "来自不同职业、寻求安静片刻的夜归人", "主要是来购买昂贵古籍的收藏家", "都是店长林女士邀请来的亲友"], "answer": "来自不同职业、寻求安静片刻的夜归人", "explanation_vi": "Bài liệt kê y tá tan ca đêm, sinh viên viết luận văn, người đi làm sau tiệc tiếp khách muốn yên tĩnh."},
            {"q_cn": "这家书店如何维持深夜时段的运营开销？", "options": ["深夜进店每人收取高额入场费", "用白天的文创茶饮收入补贴夜间成本", "夜晚关闭全部灯光只留手机照明", "依靠银行长期无息贷款维持"], "answer": "用白天的文创茶饮收入补贴夜间成本", "explanation_vi": "Cô Lâm dùng doanh thu đồ sáng tạo và trà uống ban ngày để bù đắp chi phí điện nước nhân công ban đêm."},
            {"q_cn": "林女士坚持二十四小时开店的核心理念是什么？", "options": ["抢占商业区深夜购物的垄断地位", "为晚归或疲惫的都市人留一处精神港湾", "完成出版社下达的年度销量指标", "吸引网红凌晨来书店拍摄短视频"], "answer": "为晚归或疲惫的都市人留一处精神港湾", "explanation_vi": "Cô muốn thành phố bận rộn có một bến đỗ ấm áp miễn phí cho những tâm hồn về muộn hoặc mất ngủ."},
            {"q_cn": "从文章可以看出，林女士是一个怎样的人？", "options": ["精明逐利、斤斤计较", "富有情怀且充满人文关怀", "不善经营、完全不懂成本核算", "喜欢热闹、偏爱通宵娱乐"], "answer": "富有情怀且充满人文关怀", "explanation_vi": "Cô tính toán rất rõ chi phí nhưng vẫn sẵn lòng lấy lãi ban ngày bù đêm vì tấm lòng nhân văn với cư dân thành phố."}
        ]
    },
    {
        "id": "H5R-006", "topic": "Trà Phổ Nhĩ và thời gian",
        "title_cn": "越陈越香的时光艺术",
        "passage": "绝大多数茶叶都讲究一个“鲜”字，放过一年香气便大打折扣，唯独云南普洱茶打破了这项常规，素有“越陈越香”的美誉。优质普洱选用大叶种晒青毛茶压制成饼，在透气干燥且无异味的自然环境中存放。随着岁月流逝，茶叶内部的微生物与多酚类物质发生极其缓慢的后发酵转化，原本略带青涩霸道的茶汤，历经五年、十年甚至更长时间的沉淀，会渐渐转为如琥珀般透亮的红褐色，口感变得绵柔醇厚，还散发出独特的木香与枣香。不过，茶艺师也特别提醒，并非所有普洱放久了都能升值变好喝：如果原料本身粗劣，或者储存在潮湿闷热的地下室导致发霉变质，再长的时间也无法化腐朽为神奇。好原料配好仓储，方能成就一杯岁月的馈赠。",
        "questions": [
            {"q_cn": "普洱茶与大多数普通茶叶最大的不同之处在于：", "options": ["必须采摘后一周内全部喝完", "在合适条件下长期存放后风味更醇厚", "只能用冰水浸泡不能使用热水", "颜色越放越翠绿清淡"], "answer": "在合适条件下长期存放后风味更醇厚", "explanation_vi": "Phần lớn trà cần tươi mới, riêng Phổ Nhĩ trải qua quá trình hậu lên men tự nhiên càng để lâu đúng cách càng dịu thơm."},
            {"q_cn": "优质普洱茶在多年陈化过程中会发生什么变化？", "options": ["茶汤颜色变红亮，口感由青涩转为醇厚", "茶叶里的所有微生物都会立刻死亡", "茶汤味道变得越来越苦涩刺喉", "茶饼重量会比刚压制时增加一倍"], "answer": "茶汤颜色变红亮，口感由青涩转为醇厚", "explanation_vi": "Nước trà chuyển nâu đỏ hổ phách trong sáng, vị từ chát gắt thành mềm dịu đậm đà kèm hương gỗ và táo tàu."},
            {"q_cn": "茶艺师提醒消费者注意什么误区？", "options": ["普洱茶应该放进潮湿地下室加速发酵", "只要存放年份够长劣质茶也能变珍品", "大叶种毛茶绝对不能用来压制茶饼", "优质普洱茶只能用来收藏不能饮用"], "answer": "只要存放年份够长劣质茶也能变珍品", "explanation_vi": "Nghệ nhân nhắc không phải cứ để lâu là ngon: nguyên liệu kém hoặc kho ẩm mốc thì thời gian không thể cứu vãn."},
            {"q_cn": "文中“化腐朽为神奇”在语境中的意思是：", "options": ["把发霉坏掉的茶变成珍贵好茶", "把普通木头雕刻成精美茶桌", "用现代机器缩短茶叶采摘时间", "用香料掩盖陈年茶叶的异味"], "answer": "把发霉坏掉的茶变成珍贵好茶", "explanation_vi": "Thành ngữ dùng theo nghĩa phủ định: nếu nguyên liệu xấu hay ẩm mốc thì thời gian dài mấy cũng không biến hỏng thành quý được."}
        ]
    },
    {
        "id": "H5R-007", "topic": "Hiệu ứng không gian làm việc",
        "title_cn": "为什么咖啡馆里更容易出灵感",
        "passage": "许多自由职业者和作家都有过类似体验：坐在死寂无声的卧室里盯着空白文档，半天挤不出一句话；可抱着电脑来到轻音乐流淌、杯盘轻碰的咖啡馆，思路却像开了闸一样顺畅。消费心理学家对此进行了对照实验，测试不同音量背景声对创造性思维的影响。结果显示，在完全安静或超过八十五分贝的嘈杂工地环境下，受试者的发散思维得分都偏低；而在约七十分贝——恰巧相当于普通咖啡馆的柔和人声与机器运转声——环境下，大脑表现出最高的创意活跃度。科学家推测，这种轻度且不具指向性的环境噪声，会给大脑制造微小的处理阻力，迫使思维跳出习惯性线性轨道，从而产生更丰富的跨界联想。当然，如果处理的是需要精密核对数字的财务报表，安静无干扰的办公室依然是更明智的选择。",
        "questions": [
            {"q_cn": "心理学家发现什么分贝的环境最有利于激发创造性思维？", "options": ["零分贝完全寂静的环境", "约七十分贝的柔和背景声", "超过八十五分贝的喧闹工地", "一百二十分贝的摇滚现场"], "answer": "约七十分贝的柔和背景声", "explanation_vi": "Thí nghiệm cho thấy mức ~70 dB tương đương tiếng nền dịu nhẹ ở quán cà phê kích hoạt sáng tạo tốt nhất."},
            {"q_cn": "科学家推测咖啡馆背景音为何能促进创意联想？", "options": ["因为咖啡店里的桌椅高度更舒适", "轻微处理阻力促使思维跳出固有轨道", "咖啡馆里的陌生人会帮忙出主意", "柔和噪声能让大脑进入浅度睡眠"], "answer": "轻微处理阻力促使思维跳出固有轨道", "explanation_vi": "Tiếng ồn nền nhẹ không định hướng tạo lực cản xử lý nhỏ, đẩy tư duy thoát khỏi lối mòn tuyến tính."},
            {"q_cn": "根据文章结尾，哪种工作更适合留在安静办公室完成？", "options": ["构思小说大纲与广告创意", "精密核对数字的财务报表", "与陌生朋友轻松聊天社交", "手绘色彩奔放的抽象插画"], "answer": "精密核对数字的财务报表", "explanation_vi": "Câu cuối nêu rõ công việc cần đối chiếu số liệu chính xác như báo cáo tài chính vẫn hợp văn phòng yên tĩnh hơn."},
            {"q_cn": "这篇短文主要想解答什么问题？", "options": ["为什么咖啡馆里的饮品售价偏高", "为何适度环境音常比绝对安静更能激发创意", "自由职业者应如何选择办公电脑", "如何通过饮用咖啡提高记忆力"], "answer": "为何适度环境音常比绝对安静更能激发创意", "explanation_vi": "Toàn bài giải mã cơ sở khoa học lý giải vì sao âm thanh nền vừa phải ở quán cà phê lại khơi nguồn cảm hứng tốt."}
        ]
    },
    {
        "id": "H5R-008", "topic": "Lớp học nghệ thuật cho người lớn",
        "title_cn": "下班后的“夜校”热潮",
        "passage": "曾几何时，提起“夜校”二字，人们脑海里浮现的是上世纪七八十年代工人补习文化的黑白画面。令人意想不到的是，近两年在各大城市的文化馆和社区中心，面向年轻上班族的市民艺术夜校突然一位难求，许多热门课程甚至需要定闹钟抢名额。课程清单五花八门，既有传统篆刻、古琴、茶艺和油画，也有手冲咖啡、手机摄影和中医推拿，十二节课的学费往往只需几百元，性价比极高。白天在写字楼里对着报表和会议奔波的年轻人，晚上走进明亮的教室，放下手机拿起画笔或刻刀，在一群毫无职场利益纠葛的新同学中间找回了久违的纯粹快乐。这股夜校热潮不仅点亮了都市青年的业余生活，也折射出大家对自我滋养和真实线下社交的强烈渴望。",
        "questions": [
            {"q_cn": "如今城市市民艺术夜校的火爆程度体现在哪里？", "options": ["学费高达数万元却无人报名", "热门课程一位难求需定闹钟抢名额", "只允许退休老年人免费参加", "所有课程全部改为凌晨线上直播"], "answer": "热门课程一位难求需定闹钟抢名额", "explanation_vi": "Đoạn nêu rõ các lớp nghệ thuật buổi tối cháy chỗ, nhiều lớp hot phải đặt báo thức canh đăng ký."},
            {"q_cn": "年轻人热衷上夜校的原因不包括：", "options": ["课程种类丰富且学费实惠", "可以暂时远离职场压力放松身心", "能够结识纯粹友善的线下同好", "必须拿到夜校文凭才能升职加薪"], "answer": "必须拿到夜校文凭才能升职加薪", "explanation_vi": "Bài không hề nói cần bằng lớp tối để thăng chức tăng lương; người trẻ đi học để thư giãn, nuôi dưỡng bản thân và kết bạn."},
            {"q_cn": "文中提到夜校课程的共同特点是什么？", "options": ["只教授枯燥的职业考证科目", "兼顾传统文化艺术与现代实用趣味", "全部由国际明星亲自上门授课", "每节课时间长达五个小时"], "answer": "兼顾传统文化艺术与现代实用趣味", "explanation_vi": "Danh mục khóa học kết hợp cả nghệ thuật truyền thống (triện khắc, cổ cầm, trà đạo) lẫn kỹ năng hiện đại (cà phê thủ công, nhiếp ảnh)."},
            {"q_cn": "作者认为“夜校热潮”反映了当下年轻人的什么心态？", "options": ["对线下社交的排斥与逃避", "对自我成长与纯粹精神滋养的渴望", "对白天本职工作的彻底放弃", "热衷攀比高价奢侈品消费"], "answer": "对自我成长与纯粹精神滋养的渴望", "explanation_vi": "Câu kết chỉ rõ trào lưu này phản ánh khát khao nuôi dưỡng tinh thần bản thân và kết nối trực tiếp chân thành."}
        ]
    },
    {
        "id": "H5R-009", "topic": "Trồng cây trên sa mạc",
        "title_cn": "库布其沙漠的治沙密码",
        "passage": "三十多年前，内蒙古库布其沙漠被称为“死亡之海”，狂风一起黄沙漫天，周边牧民连修一条通往县城的沙土路都步履维艰。早期的治沙尝试常常以失败告终：刚栽下的树苗没过几天就被流沙连根掩埋，或者因严重缺水迅速枯死。后来，当地治沙团队经过多年摸索，发明了巧妙的“水冲植树法”——利用高压水枪在沙地上冲出一个细长深洞，把耐旱的沙柳苗垂直插进湿润的深层沙土中，十几秒就能种好一棵，成活率从不到两成跃升至近九成。更有远见的是，他们没有只靠单一公益捐款，而是引导牧民在树林下种植甘草、肉苁蓉等高价值耐旱药材，并用沙漠充足的日照建起“板上发电、板下种草”的光伏生态园。如今，这片曾经的不毛之地披上了大面积绿装，不仅生态巨变，还让数万农牧民走上了绿色致富路。",
        "questions": [
            {"q_cn": "早期在库布其沙漠植树容易失败的主要原因是什么？", "options": ["当地牧民不愿意参与植树", "树苗常被流沙掩埋或严重缺水枯死", "沙漠昼夜温度常年低于零下五十度", "树苗价格太贵买不起足够数量"], "answer": "树苗常被流沙掩埋或严重缺水枯死", "explanation_vi": "Đoạn nêu rõ giai đoạn đầu cây non vừa trồng đã bị cát di động vùi lấp hoặc chết khô vì thiếu nước trầm trọng."},
            {"q_cn": "“水冲植树法”带来了什么显著突破？", "options": ["完全不再需要任何水资源", "大幅提高栽种速度并将成活率提至近九成", "让沙漠在一周内长出热带雨林", "彻底消除了内蒙古的冬季寒风"], "answer": "大幅提高栽种速度并将成活率提至近九成", "explanation_vi": "Dùng vòi nước áp suất cao tạo lỗ sâu cắm cây sa liễu mất hơn 10 giây, tỷ lệ sống vọt từ dưới 20% lên gần 90%."},
            {"q_cn": "当地是如何把治沙变成可持续产业的？", "options": ["林下种植耐旱药材并结合光伏发电种草", "把沙漠沙子全部打包卖给外国建筑商", "单纯依靠社会公益捐款给牧民发工资", "迁走全部牧民并将沙漠完全封闭"], "answer": "林下种植耐旱药材并结合光伏发电种草", "explanation_vi": "Trồng dược liệu chịu hạn (cam thảo, nhục thung dung) dưới tán cây và kết hợp điện mặt trời phía trên, trồng cỏ phía dưới."},
            {"q_cn": "这篇文章最突出的主题是：", "options": ["科技与产业结合让沙漠治理实现生态经济双赢", "内蒙古地区的传统美食与旅游路线", "沙柳树苗在世界各地的分布情况", "气候变化导致沙漠面积不断扩大"], "answer": "科技与产业结合让沙漠治理实现生态经济双赢", "explanation_vi": "Toàn bài làm nổi bật việc kết hợp công nghệ trồng cây và mô hình kinh tế xanh giúp cải tạo sa mạc bền vững."}
        ]
    },
    {
        "id": "H5R-010", "topic": "Kỹ năng giữ bình tĩnh",
        "title_cn": "那封没有寄出的愤怒邮件",
        "passage": "周三下午，项目经理老赵收到合作方发来的一封措辞尖锐的邮件，对方把交货延迟的责任全盘推到己方头上，字里行间充满指责。老赵气得脸色通红，立刻打开回复框，噼里啪啦敲下八百多字据理力争的反驳，甚至用加粗红字列出了对方之前拖延确认样品的全部证据。就在手指即将按下“发送”键的一刹那，他想起了老上司曾经教过的一条铁律：“人在气头上写的信，必须放进草稿箱冷静一晚。”他深吸一口气关掉电脑下班回家。次日清晨重新打开草稿箱，老赵自己都惊出一身冷汗——那封邮件如果发出去，虽然图了一时口舌之快，却必然彻底激怒客户、毁掉合作两年的大单。他删掉所有情绪化反击，改用平和客观的语气摆出时间线并提出加急补救方案。当天下午，合作方不仅主动致歉，还追加了下一季度的订单。",
        "questions": [
            {"q_cn": "老赵周三下午为什么非常生气？", "options": ["自己的电脑突然死机丢失了文件", "合作方发邮件把交货延迟责任全推给他", "老上司当众批评了他的工作态度", "工厂工人未经批准擅自停工放假"], "answer": "合作方发邮件把交货延迟责任全推给他", "explanation_vi": "Đối tác gửi email gay gắt đổ toàn bộ trách nhiệm giao hàng chậm lên phía ông Triệu."},
            {"q_cn": "是什么阻止了老赵立刻发出那封愤怒的邮件？", "options": ["办公室突然断网无法连接服务器", "想起了老上司“气头上写的信先存草稿”的忠告", "同事抢过键盘帮他删除了邮件内容", "合作方提前打电话过来诚恳道歉"], "answer": "想起了老上司“气头上写的信先存草稿”的忠告", "explanation_vi": "Đúng lúc sắp bấm gửi, ông nhớ lời dặn của sếp cũ phải lưu vào thư nháp để nguôi giận qua một đêm."},
            {"q_cn": "第二天老赵修改邮件后带来了什么结果？", "options": ["客户依然非常愤怒并终止了合同", "双方闹上法庭通过诉讼解决纠纷", "合作方主动致歉并追加了新订单", "老赵主动辞职离开了这家公司"], "answer": "合作方主动致歉并追加了新订单", "explanation_vi": "Cách trình bày bình tĩnh khách quan kèm phương án khắc phục giúp đối tác xin lỗi và đặt thêm đơn hàng quý sau."},
            {"q_cn": "这个故事给了职场人怎样的启示？", "options": ["收到指责邮件时应该立刻强硬回击", "遇事保持冷静延迟回应往往能化险为夷", "合作方犯错时应当默默忍气吞声", "重要商务沟通绝对不能使用电子邮件"], "answer": "遇事保持冷静延迟回应往往能化险为夷", "explanation_vi": "Bài học cốt lõi là trì hoãn phản ứng lúc nóng giận để xử lý lý trí giúp giữ gìn quan hệ hợp tác."}
        ]
    },
    {
        "id": "H5R-011", "topic": "Sức sống của di sản múa rối bóng",
        "title_cn": "光影里的千年皮影戏",
        "passage": "一盏明灯、一块白布，配上一把二胡和响亮的锣鼓，幕后艺人灵活操纵着三根细竹签，驴皮雕成的精美人物瞬间在幕布上翻腾跳跃、眉目传神——这就是流传两千多年的中国皮影戏。在没有电影电视的古代，皮影戏是老百姓最喜爱的夜间娱乐，被称为“最早的动画电影”。然而随着影视媒体兴起，愿意耗时数年苦练雕刻与操纵技艺的年轻人越来越少，这项古老艺术一度面临失传危机。近年来，一群年轻非遗传承人开始大胆探索破圈之路：他们把经典神话与现代环保、科幻故事改编成新剧目，还与热门动漫、游戏和音乐会展开跨界合作，甚至推出精致的DIY皮影礼盒走进中小学课堂。当古老光影遇上当代创意，皮影戏重新赢得了大批年轻观众的由衷喝彩。",
        "questions": [
            {"q_cn": "为什么皮影戏常被称为“最早的动画电影”？", "options": ["它使用电脑软件制作三维特效", "通过灯光幕布和竹签操纵让雕刻人物活灵活现", "它是从西方电影院传回中国的剧种", "每场皮影戏都需要拍摄胶片录像"], "answer": "通过灯光幕布和竹签操纵让雕刻人物活灵活现", "explanation_vi": "Đèn chiếu, màn vải trắng và bàn tay nghệ nhân điều khiển que tre giúp nhân vật da lừa chuyển động sống động như phim hoạt hình cổ xưa."},
            {"q_cn": "皮影戏曾经面临的主要困境是什么？", "options": ["制作所需的白布和灯光价格过高", "影视兴起后愿意潜心学艺的年轻人减少", "观众认为传统锣鼓声音太小听不清", "各地政府禁止在夜间演出皮影戏"], "answer": "影视兴起后愿意潜心学艺的年轻人减少", "explanation_vi": "Do phim ảnh phát triển, ít người trẻ chịu bỏ nhiều năm học nghề chạm khắc và điều khiển nên nghệ thuật từng có nguy cơ thất truyền."},
            {"q_cn": "年轻传承人没有采取以下哪项创新举措？", "options": ["创编融合环保和科幻题材的新剧目", "与动漫游戏和音乐会开展跨界合作", "推出DIY皮影礼盒走进中小学课堂", "彻底放弃手工雕刻改用塑料批量冲压"], "answer": "彻底放弃手工雕刻改用塑料批量冲压", "explanation_vi": "Bài không hề nhắc việc bỏ chạm khắc thủ công để dập nhựa hàng loạt; cả 3 phương án kia đều được nêu rõ."},
            {"q_cn": "作者对皮影戏的未来持怎样的态度？", "options": ["悲观失望", "乐观赞赏", "漠不关心", "怀疑批判"], "answer": "乐观赞赏", "explanation_vi": "Câu cuối 're-won heartfelt applause from young audiences' thể hiện thái độ lạc quan và tán thưởng rõ nét."}
        ]
    },
    {
        "id": "H5R-012", "topic": "Quy luật 20 phút công viên",
        "title_cn": "席卷年轻人的“公园二十分钟效应”",
        "passage": "前阵子，“公园二十分钟效应”在各大社交平台意外走红，无数职场青年趁着午休或周末，揣一杯咖啡走进家附近的街心公园，什么也不做，只是坐在长椅上发发呆、看看云朵和飞鸟。这个看似玄妙的说法其实源自一篇严谨的环境心理学期刊论文：研究团队监测了数十位都市受试者在不同环境下的压力激素变化，结果发现，哪怕完全不进行任何跑步或健身运动，只要在户外自然绿地中静待二十分钟左右，人体压力荷尔蒙皮质醇就会出现显著回落，心情愉悦度大幅上升。专家解释，现代都市人日常面对的屏幕信息、红绿灯和邮件提醒都在持续消耗大脑的“主动注意力”；而在自然界中，树叶摇曳、光影斑驳属于温和的“软魅力”刺激，能帮疲惫的大脑关掉警报，完成一次零成本的精神重启。",
        "questions": [
            {"q_cn": "“公园二十分钟效应”的核心科学发现是什么？", "options": ["在公园剧烈跑步二十分钟才能减肥", "在自然绿地静待约二十分钟即可显著降压", "每天必须在公园里喝一杯冰咖啡", "只有在森林深处露营才能改善心情"], "answer": "在自然绿地静待约二十分钟即可显著降压", "explanation_vi": "Nghiên cứu cho thấy ngay cả khi không tập thể dục, chỉ ngồi yên ~20 phút ở không gian xanh tự nhiên cũng hạ rõ hormone căng thẳng cortisol."},
            {"q_cn": "文中专家认为自然风光为什么能帮大脑“重启”？", "options": ["因为公园里完全没有手机信号", "温和的自然刺激能缓解主动注意力的过度消耗", "户外强烈的紫外线能直接刺激记忆中枢", "公园长椅比办公室人体工学椅更舒服"], "answer": "温和的自然刺激能缓解主动注意力的过度消耗", "explanation_vi": "Cảnh lá lay, nắng loang tạo kích thích dịu nhẹ giúp não tắt báo động và phục hồi khỏi tình trạng tiêu hao sự chú ý chủ động."},
            {"q_cn": "年轻人践行“公园二十分钟效应”时的典型做法是：", "options": ["约上同事在公园长椅上开视频会议", "带着工作报表在草坪上加班赶进度", "放下任务坐在公园看云发呆放松片刻", "每天凌晨四点起床去公园拔草浇花"], "answer": "放下任务坐在公园看云发呆放松片刻", "explanation_vi": "Đoạn đầu mô tả người trẻ tranh thủ nghỉ trưa hay cuối tuần cầm ly cà phê ra ghế công viên thả lỏng ngắm mây chim."},
            {"q_cn": "这段文字的写作风格属于：", "options": ["轻松科普说明文", "严肃法律条文", "幽默科幻小说", "悲伤抒情散文"], "answer": "轻松科普说明文", "explanation_vi": "Bài dẫn xu hướng mạng xã hội rồi giải thích bằng kết quả nghiên cứu tâm lý học môi trường theo lối phổ biến khoa học gần gũi."}
        ]
    },
    {
        "id": "H5R-013", "topic": "Chiếc ô chia sẻ tại ga tàu",
        "title_cn": "地铁口里的信任接力",
        "passage": "梅雨季节的江南城市，常常上午还晴空万里，傍晚下班时就倾盆大雨。许多忘带雨具的乘客被困在地铁出口处焦急张望。两年前，当地地铁公司联合一家公益组织在三十个主要站点推出了“爱心诚信伞”服务：无需交押金，也不需要扫码绑定银行卡，乘客只需在雨伞架旁的登记本上随手写下姓名和日期，就能免费借走一把醒目的黄色晴雨伞，待天气放晴后再顺路还到任意一个地铁站点即可。项目上线初期，不少人担心雨伞会被借走不还，不出一个月就会颗粒无收。然而半年后的统计数据让所有人倍感欣喜：不仅归还率高达百分之九十二，还有不少受助乘客主动把家里多余的完好雨伞放进架子，附上一张写着“传递温暖”的小纸条。小小的一把伞，撑起的是一座城市的彼此信任。",
        "questions": [
            {"q_cn": "乘客借用“爱心诚信伞”需要办理什么手续？", "options": ["缴纳一百元现金押金并押身份证", "扫码开通免密支付按小时计费", "在登记本上写下姓名和日期即可免费借走", "必须成为地铁年度会员才能申请"], "answer": "在登记本上写下姓名和日期即可免费借走", "explanation_vi": "Không cần đặt cọc hay quét thẻ ngân hàng, hành khách chỉ cần ghi tên và ngày vào sổ là mượn miễn phí."},
            {"q_cn": "项目推出初期，外界最担心的问题是什么？", "options": ["黄色雨伞颜色太亮不够美观", "乘客借走雨伞后可能不再归还", "地铁站空间太小摆不下雨伞架", "江南地区梅雨季节很少下大雨"], "answer": "乘客借走雨伞后可能不再归还", "explanation_vi": "Ban đầu nhiều người lo ô mượn đi sẽ không trả lại, chưa đầy một tháng sẽ hết sạch."},
            {"q_cn": "半年后的实际运行结果如何？", "options": ["归还率不到三成项目被迫取消", "归还率超九成且有市民主动捐赠余伞", "所有黄色雨伞都被改成了收费租赁", "只有最初的五个站点还在坚持运营"], "answer": "归还率超九成且有市民主动捐赠余伞", "explanation_vi": "Tỷ lệ trả đạt tới 92% và nhiều người từng được giúp còn chủ động góp thêm ô dư kèm mẩu giấy nhắn ấm áp."},
            {"q_cn": "文章结尾“撑起的是一座城市的彼此信任”表达了作者怎样的情感？", "options": ["对城市善意循环与公民诚信的赞美", "对江南多雨气候的无奈抱怨", "对地铁公司营销手段的质疑", "对共享经济盈利模式的担忧"], "answer": "对城市善意循环与公民诚信的赞美", "explanation_vi": "Câu kết ca ngợi vòng tuần hoàn thiện ý và lòng tin lẫn nhau giữa người dân trong thành phố."}
        ]
    },
    {
        "id": "H5R-014", "topic": "Bí mật mùi đất sau mưa",
        "title_cn": "为什么雨后的泥土格外清香",
        "passage": "炎热的夏日午后，一场久违的阵雨落下，推开窗户深吸一口气，一股清新舒爽的泥土芬芳便扑面而来，令人神清气爽。很多人以为那是雨水本身的香气，其实纯水无色无味，这种迷人的气味背后藏着精妙的生物与物理化学机制。科学家早在上世纪六十年代便发现，土壤中广泛生活着一种无害的放线菌，在干旱时期它们会分泌一种名为“土臭素”的有机分子；此外，部分植物在缺水时也会在叶片和土壤表面释放少量植物油脂。当密集的雨滴击打在干燥松软的土壤颗粒上时，冲击力会在接触瞬间激起无数肉眼看不见的微小气泡，这些气泡向上破裂，像微型喷雾器一样把土臭素和植物油脂迅速带入空气中。有趣的是，人类鼻子对土臭素极其敏感，甚至在万亿分之五的极低浓度下就能清晰察觉，有学者认为这或许源自远古祖先寻找水源与肥沃土地的生存本能。",
        "questions": [
            {"q_cn": "雨后泥土清香的主要化学来源是什么？", "options": ["雨水自带的天然花香成分", "土壤放线菌分泌的土臭素及植物油脂", "高空云层闪电制造的大量氧气", "城市道路沥青受热融化的气味"], "answer": "土壤放线菌分泌的土臭素及植物油脂", "explanation_vi": "Mùi thơm bắt nguồn từ phân tử geosmin (土臭素) do xạ khuẩn đất tiết ra cùng dầu thực vật tích tụ khi khô hạn."},
            {"q_cn": "雨滴是如何把泥土气味扩散到空气中的？", "options": ["雨滴落土激起微小气泡破裂如喷雾般释放", "大雨直接冲走泥土露出地下泉水", "雨水与阳光混合产生剧烈沸腾", "大风将树冠上的花瓣吹入泥土"], "answer": "雨滴落土激起微小气泡破裂如喷雾般释放", "explanation_vi": "Giọt mưa rơi xuống đất khô tạo vô số bọt khí siêu nhỏ vỡ ra như bình xịt đưa phân tử mùi lên không trung."},
            {"q_cn": "学者如何解释人类对土臭素极度敏感这一现象？", "options": ["因为现代人每天都使用含土臭素的香水", "可能源于远古祖先寻找水源与沃土的生存本能", "只有住在农村的人才会对这种气味敏感", "说明人类嗅觉比所有动物都更加敏锐"], "answer": "可能源于远古祖先寻找水源与沃土的生存本能", "explanation_vi": "Các học giả suy đoán độ nhạy cảm cực cao này bắt nguồn từ bản năng tìm nguồn nước và đất màu mỡ của tổ tiên."},
            {"q_cn": "根据文章，下列哪项说法与原文不符？", "options": ["纯净的雨水本身并没有气味", "土壤中的放线菌对人类通常无害", "人类只有在浓度极高时才能闻到土臭素", "干旱后的阵雨更容易激起这种清香"], "answer": "人类只有在浓度极高时才能闻到土臭素", "explanation_vi": "Bài nêu ngược lại: mũi người phát hiện được geosmin ngay cả ở nồng độ cực thấp 5 phần nghìn tỷ."}
        ]
    },
    {
        "id": "H5R-015", "topic": "Lớp dạy nấu ăn cho sinh viên",
        "title_cn": "大学里的“烟火气”必修课",
        "passage": "过去，高校的选修课大多集中在文学、艺术或计算机领域，可最近几年，越来越多大学开设的“烹饪与营养实践课”成了校园里最难抢的“网红课”。每周三下午，教学楼改建的宽敞实训厨房里灶火升腾、香气四溢，专业大厨手把手教同学们挑选新鲜蔬菜、练习安全刀工，从最基础的番茄炒蛋、青椒肉丝一路学到煲汤与凉拌菜。不少大一新生坦言，自己以前在家衣来伸手、饭来张口，刚上大学时顿顿靠点外卖凑合，不仅花销大，还常常胃部不适。上了这门劳动课后，大家不仅掌握了照顾自己胃口的实用本领，更在洗菜切菜、刷锅洗碗的琐碎步骤中真切体会到了父母操持一日三餐的辛劳。有教授评价说，学会认真给自己做一顿热饭，是年轻人走向独立生活最重要的一课。",
        "questions": [
            {"q_cn": "为什么“烹饪与营养实践课”在大学里大受欢迎？", "options": ["学完这门课可以直接获得五星级厨师证", "实用接地气，帮学生摆脱外卖并学会照顾自己", "上这门课不需要参加任何实践操作就能拿满分", "学校规定毕业前必须会做一百道名菜"], "answer": "实用接地气，帮学生摆脱外卖并学会照顾自己", "explanation_vi": "Sinh viên trước đây ăn đồ giao sẵn tốn kém và hại dạ dày; môn học thiết thực giúp tự nấu ăn lành mạnh."},
            {"q_cn": "学生在这门课上除了学会做菜，还有什么意外收获？", "options": ["学会了如何经营大型连锁餐馆", "切身体会到父母操持一日三餐的辛苦", "靠卖自己做的菜赚取了全部学费", "彻底戒掉了吃任何肉类的习惯"], "answer": "切身体会到父母操持一日三餐的辛苦", "explanation_vi": "Qua các bước nhặt rau, thái nấu, rửa bát, sinh viên cảm nhận chân thực sự vất vả của cha mẹ."},
            {"q_cn": "文中大一新生过去的饮食习惯存在什么问题？", "options": ["每天必须自己早起做三顿饭太累", "顿顿依赖外卖导致花销大且胃部不适", "学校食堂距离宿舍太远从不营业", "因为太挑食每天只喝白开水"], "answer": "顿顿依赖外卖导致花销大且胃部不适", "explanation_vi": "Bài nêu rõ nhiều tân sinh viên bữa nào cũng gọi đồ ăn ngoài, vừa tốn tiền vừa hay đau khó chịu dạ dày."},
            {"q_cn": "文章引用教授的评价主要是为了强调：", "options": ["大学应该减少专业理论课的比例", "具备独立照料生活的能力是成长的必修课", "外卖行业即将被大学校园彻底淘汰", "只有烹饪课才能培养学生的动手能力"], "answer": "具备独立照料生活的能力是成长的必修课", "explanation_vi": "Lời giáo sư khẳng định biết tự nấu bữa cơm nóng là bài học quan trọng nhất giúp người trẻ bước vào cuộc sống tự lập."}
        ]
    },
    {
        "id": "H5R-016", "topic": "Học cách sửa đổi thói quen tiêu dùng",
        "title_cn": "“三十天冷静清单”治好了我的冲动消费",
        "passage": "两年前，我的快递柜几乎天天爆满：看到博主推荐的新款咖啡机、限时五折的运动外套或造型可爱的桌面摆件，我总忍不住立刻下单，结果拆完快递新鲜劲一过，大半物品都在储物柜里落了灰。年底整理账单时，看着花掉的数万元冤枉钱，我决定给自己定一条铁规矩——建立一份“三十天冷静清单”。此后，除了米面蔬菜等生活必需品外，凡是价格超过两百元的非必需心仪好物，我都先记进手机备忘录并标明日期，强迫自己等满三十天再决定买不买。奇妙的事情发生了：一个月后重新翻看清单，有近八成当初觉得“不买不行”的东西，此时竟然觉得索然无味、毫无必要；而剩下两成历经时间考验依然心动的物品，买回来后几乎天天都在用。这项简单的小规则不仅帮我存下了一笔旅游基金，更让我看清了“真实需求”与“一时欲望”的界限。",
        "questions": [
            {"q_cn": "作者两年前的消费习惯造成了什么后果？", "options": ["经常买到质量不合格的假冒商品", "花了不少冤枉钱且大量物品闲置积灰", "因为忘记取快递被收取高额保管费", "家里的储物柜因为太旧突然倒塌"], "answer": "花了不少冤枉钱且大量物品闲置积灰", "explanation_vi": "Mua theo cảm hứng làm hóa đơn tốn hàng vạn tệ mà quá nửa đồ cất xó bám bụi."},
            {"q_cn": "“三十天冷静清单”的具体规则是什么？", "options": ["连续三十天不买包括食物在内的任何东西", "超过两百元的非必需品先记录并等待三十天再决定", "每天必须把购物车里的商品全部清空", "只允许在每月的三十号统一上网购物"], "answer": "超过两百元的非必需品先记录并等待三十天再决定", "explanation_vi": "Ngoài nhu yếu phẩm, mọi món không thiết yếu trên 200 tệ đều ghi vào ghi chú chờ đủ 30 ngày mới quyết định."},
            {"q_cn": "坚持使用清单后，清单上大约有多少物品最终被放弃购买？", "options": ["不到一成", "大约两成", "刚好一半", "接近八成"], "answer": "接近八成", "explanation_vi": "Bài nêu rõ sau một tháng xem lại, gần 80% ('近八成') món từng nghĩ nhất định phải mua nay thấy không cần thiết nữa."},
            {"q_cn": "作者使用这个方法最大的收获是：", "options": ["彻底戒掉了网上购物的所有习惯", "学会了区分真实需求与短暂的消费冲动", "成了社交平台上知名的理财博主", "拿到了电商平台的最高级会员折扣"], "answer": "学会了区分真实需求与短暂的消费冲动", "explanation_vi": "Câu cuối khẳng định quy tắc giúp tác giả phân định rõ ràng giữa nhu cầu thật và ham muốn nhất thời."}
        ]
    },
    {
        "id": "H5R-017", "topic": "Trạm quan sát chim di cư",
        "title_cn": "为候鸟让路的盐碱滩涂",
        "passage": "每年秋末冬初，成千上万只丹顶鹤、天鹅和黑脸琵鹭都会从遥远的西伯利亚启程，历经数千公里艰难飞行，抵达中国东部沿海的湿地滩涂越冬。这里曾是一片荒凉的盐碱地，前些年一度有人提议将其全部填海开发成临港工业区。但在生态专家和当地环保志愿者的反复呼吁下，地方政府最终放弃了短期土地收益，转而划定核心保护区，退渔还湿、清理外来入侵植物，并为候鸟修建了远离人类干扰的浅水栖息岛。更令人欣喜的是，保护区外围建起了低碳生态观鸟栈道与自然教育中心，吸引了来自全国各地的摄影爱好者和研学家庭，周边村民顺势开起农家乐与生态民宿，收入反而比以前更加稳定可观。事实证明，尊重自然并不是阻碍发展，守住绿水青山同样能换来长久的金山银山。",
        "questions": [
            {"q_cn": "这片沿海湿地最初曾经面临怎样的开发提议？", "options": ["改建成大型海上主题游乐园", "全部填海开发为临港工业区", "开垦成连片高产水稻农田", "修建连接外岛的跨海铁路桥"], "answer": "全部填海开发为临港工业区", "explanation_vi": "Đoạn nêu từng có đề xuất lấp biển toàn bộ khu bãi bồi này làm khu công nghiệp cảng."},
            {"q_cn": "地方政府最终采取了哪些措施保护候鸟？", "options": ["划定保护区、退渔还湿并建浅水栖息岛", "把所有候鸟捕捉起来放进室内动物园", "向全国游客免费发放鱼饵喂食天鹅", "搬迁沿海十公里内的全部城镇居民"], "answer": "划定保护区、退渔还湿并建浅水栖息岛", "explanation_vi": "Chính quyền khoanh vùng lõi bảo tồn, trả ao nuôi về đầm lầy, diệt loài xâm hại và đắp đảo nước nông ít bị quấy rầy."},
            {"q_cn": "保护区建立后，周边村民的生活发生了什么变化？", "options": ["因为禁止捕鱼导致收入大幅锐减", "全部离开家乡去大城市工厂打工", "借观鸟旅游开办民宿农家乐实现稳定增收", "改行成为专业野生动物摄影记者"], "answer": "借观鸟旅游开办民宿农家乐实现稳定增收", "explanation_vi": "Nhờ tuyến tham quan ngắm chim sinh thái ở vành ngoài, dân mở homestay và nhà hàng nông gia thu nhập ổn định hơn trước."},
            {"q_cn": "这篇短文最想传达的核心观点是什么？", "options": ["发展经济必然要以牺牲自然生态为代价", "生态保护与地方经济可持续发展可以相辅相成", "候鸟迁徙路线不会受到人类活动影响", "沿海盐碱地完全不具备任何商业价值"], "answer": "生态保护与地方经济可持续发展可以相辅相成", "explanation_vi": "Câu chốt khẳng định tôn trọng tự nhiên không cản trở phát triển mà tạo ra nguồn lợi bền vững song hành."}
        ]
    },
    {
        "id": "H5R-018", "topic": "Hội chợ trao đổi đồ cũ sinh viên",
        "title_cn": "毕业季里的“跳蚤市场”",
        "passage": "每年六月毕业季，大学校园里的林荫大道总会迎来一年中最热闹的风景——毕业生跳蚤市场。行道树下铺开一块块色彩斑斓的野餐垫，上面整齐码放着即将离校的学长学姐带不走的“家当”：划满考研重点的专业教材、九成新的台灯、吉他、山地自行车，还有装满回忆的手绘明信片。与其说这是一场买卖交易，不如说是一次充满温情的青春传承。很多时候，学长只象征性地收几块钱，甚至干脆把厚厚的复习笔记免费送给投缘的学弟学妹，顺便叮嘱几句哪位老师的选修课最精彩、图书馆几楼冬天最暖和。对买家而言，花极少预算淘到了实用好物；对卖家而言，陪伴四年的物品没有被草率丢进废品站，而是在校园里继续发光发热。这种绿色循环的校园传统，让离别的伤感里多了几分温暖与释然。",
        "questions": [
            {"q_cn": "毕业生跳蚤市场通常在什么时间举办？", "options": ["每年九月新生开学第一周", "每年六月学生毕业离校前", "每年春节寒假放假期间", "每学期期末考试前一天"], "answer": "每年六月学生毕业离校前", "explanation_vi": "Câu đầu nêu rõ chợ đồ cũ sinh viên diễn ra vào mùa tốt nghiệp tháng Sáu hằng năm."},
            {"q_cn": "作者为什么说这更像是一次“充满温情的青春传承”？", "options": ["因为每件二手物品都要拍卖出高价", "学长常低价甚至免费赠予笔记并传授校园经验", "学校强制要求所有毕业生必须摆摊三天", "市场上只允许交换照片不能收取现金"], "answer": "学长常低价甚至免费赠予笔记并传授校园经验", "explanation_vi": "Anh chị khóa trên chỉ lấy vài tệ tượng trưng hoặc tặng luôn vở ôn thi kèm lời dặn dò kinh nghiệm học hành."},
            {"q_cn": "毕业生把旧物在跳蚤市场转手有什么心理慰藉？", "options": ["赚回了大学四年的全部学费开销", "陪伴多年的物品没有被当废品丢弃而继续发挥价值", "不用再自己动手收拾毕业行李", "借机向学弟学妹推销校外租房信息"], "answer": "陪伴多年的物品没有被当废品丢弃而继续发挥价值", "explanation_vi": "Những đồ vật gắn bó 4 năm không bị vứt bỏ phũ phàng mà tiếp tục hữu ích trong khuôn viên trường."},
            {"q_cn": "最适合概括跳蚤市场意义的词语是：", "options": ["绿色循环与校园温情", "商业竞争与利润至上", "浪费资源与形式主义", "紧张激烈与优胜劣汰"], "answer": "绿色循环与校园温情", "explanation_vi": "Chợ đồ cũ tốt nghiệp hội tụ cả giá trị tái sử dụng xanh lẫn tình cảm ấm áp truyền nối giữa các khóa sinh viên."}
        ]
    },
    {
        "id": "H5R-019", "topic": "Lịch sử chữ viết trên thẻ tre",
        "title_cn": "纸张发明前的“竹简图书”",
        "passage": "在东汉蔡伦改进造纸术之前，中国古人书写记录的重要载体之一便是竹简。工匠先将新鲜青竹截成等长细条，经过刮皮、火烤去油等防虫防潮工序，再用毛笔蘸墨在上面竖排写字，最后用坚韧的丝绳或麻绳像编竹帘一样把一根根竹简串联成册。由于竹简本身分量沉重且体积庞大，古代学者出门游学若想带上几十篇著作，往往需要雇一辆马车装运，这便是成语“学富五车”的真实由来。不仅如此，古人如果写错了字，不像今天可以用橡皮擦掉，而是随身携带一把精致的小铜刀把错字轻轻刮去重写，由此衍生出了“删改”和“刀笔吏”等延续至今的词汇。了解竹简的故事，能帮我们更直观地触摸到中华典籍薪火相传的艰辛与珍贵。",
        "questions": [
            {"q_cn": "制作书写用竹简时，火烤去油这道工序的目的是什么？", "options": ["让竹简颜色变得漆黑发亮", "防虫防潮以利于文字长久保存", "减轻竹简重量方便装进口袋", "让毛笔字写上去后容易擦除"], "answer": "防虫防潮以利于文字长久保存", "explanation_vi": "Đoạn nêu rõ cạo vỏ và hơ lửa khử dầu là công đoạn chống mọt và chống ẩm cho thẻ tre."},
            {"q_cn": "成语“学富五车”最初与竹简的哪项特点直接相关？", "options": ["竹简价格极其昂贵只有富人买得起", "竹简沉重占空间，携带大量著作需用马车拉运", "古人喜欢坐在马车上一边旅行一边刻竹简", "每卷竹简都必须由五位工匠共同编制"], "answer": "竹简沉重占空间，携带大量著作需用马车拉运", "explanation_vi": "Vì thẻ tre nặng và cồng kềnh, mang vài chục thiên sách phải chất lên xe ngựa — nguồn gốc thành ngữ 'học phú ngũ xa'."},
            {"q_cn": "古人在竹简上写错字时是怎么处理的？", "options": ["直接烧掉整捆竹简重新抄写", "用特制的小铜刀刮去错字后重写", "用白色石灰涂抹覆盖错字表面", "在错字旁边画圆圈标注不再修改"], "answer": "用特制的小铜刀刮去错字后重写", "explanation_vi": "Cổ nhân mang theo dao đồng nhỏ gọt bỏ chữ sai rồi viết lại, sinh ra từ 'san cải' (删改)."},
            {"q_cn": "这篇文章主要向读者科普了什么内容？", "options": ["蔡伦改进造纸术的详细配方", "古代竹简的制作使用方式及其文化词汇渊源", "现代毛笔书法的入门握笔技巧", "中国古代马车制造业的发展历史"], "answer": "古代竹简的制作使用方式及其文化词汇渊源", "explanation_vi": "Bài giới thiệu quy trình làm thẻ tre, cách dùng và nguồn gốc thành ngữ/từ vựng liên quan như 学富五车, 删改."}
        ]
    },
]

# --- Embedded: part_hsk5_read_b.py ---
# HSK 5 Deep Reading Passages Part B: 18 passages (H5R-020 .. H5R-037)

HSK5_READ_B = [
    {
        "id": "H5R-020", "topic": "Hiệu ứng màu sắc trong nhà hàng",
        "title_cn": "餐馆装修里的色彩心理学",
        "passage": "你有没有留意过，街头快餐店的招牌和座椅大多偏爱明亮的红色与明黄色，而主打慢节奏的高档西餐厅或中式茶楼却常采用柔和的米色、原木色或深绿？这并非设计师心血来潮，而是经过长期验证的色彩心理学应用。研究表明，高饱和度的红黄暖色调会轻微刺激交感神经，一方面迅速唤起人的食欲，另一方面又在潜意识里给人带来轻微的紧迫感，促使顾客快速点餐、吃完即走，从而大幅提高快餐店的翻台率。相反，低饱和度的浅木色、暖白和淡青色能让人心跳趋缓、肌肉放松，顾客自然乐意放慢进食节奏，多点几道甜品或加一壶茶，沉浸在悠闲的社交氛围中。下次走进一家餐厅，不妨抬头观察一下它的配色，你很快就能读懂老板藏在视觉里的经营心思。",
        "questions": [
            {"q_cn": "快餐店偏爱使用红色和黄色装修的主要目的是什么？", "options": ["这两种颜色的油漆采购成本最低", "激发食欲并加快顾客就餐离店速度以提高翻台率", "让顾客在店里坐得越久越不想离开", "降低室内照明灯具的日常电费开销"], "answer": "激发食欲并加快顾客就餐离店速度以提高翻台率", "explanation_vi": "Màu đỏ vàng bão hòa cao vừa kích thích thèm ăn vừa tạo cảm giác khẩn trương nhẹ để khách ăn nhanh, tăng vòng quay bàn."},
            {"q_cn": "高档餐厅或茶楼选用原木色和柔和绿调有什么效果？", "options": ["让顾客迅速产生饥饿感并狼吞虎咽", "帮助顾客放松心情、放慢节奏并延长停留消费", "方便服务员快速打扫地面卫生", "掩盖厨房飘出来的油烟味道"], "answer": "帮助顾客放松心情、放慢节奏并延长停留消费", "explanation_vi": "Tông màu dịu nhẹ làm chậm nhịp tim, giúp khách thư giãn, ăn chậm và gọi thêm tráng miệng hoặc trà."},
            {"q_cn": "文中“翻台率”一词最可能指什么意思？", "options": ["服务员每天擦拭餐桌的次数", "餐桌在一定时间内接待顾客轮换的频率", "顾客打翻餐盘和茶杯的比例", "餐厅更换新桌椅的周期长短"], "answer": "餐桌在一定时间内接待顾客轮换的频率", "explanation_vi": "Ngữ cảnh khách ăn nhanh rồi đi ngay chỉ tần suất quay vòng lượt khách trên mỗi bàn ăn."},
            {"q_cn": "这篇短文最核心的主旨是：", "options": ["快餐店的食物不如高档餐厅健康", "不同餐饮业态如何利用色彩心理引导顾客行为", "室内设计师必须拥有心理学博士学位", "颜色鲜艳的装修容易导致顾客消化不良"], "answer": "不同餐饮业态如何利用色彩心理引导顾客行为", "explanation_vi": "Bài phân tích cách các mô hình nhà hàng khác nhau ứng dụng tâm lý học màu sắc để định hướng trải nghiệm khách hàng."}
        ]
    },
    {
        "id": "H5R-021", "topic": "Kỹ năng đặt câu hỏi phỏng vấn ngược",
        "title_cn": "面试结尾，你该怎么反问面试官",
        "passage": "许多求职者在面试进行到最后，听到面试官礼貌询问“你还有什么问题想问我们吗”时，往往如释重负地回答“没有了，谢谢”。资深人力资源总监指出，这其实白白浪费了整场面试中极佳的加分机会。反问环节不仅能帮你判断这家公司是否真正适合自己，更能向对方展示你的专业深度与主动思考能力。当然，提问也要讲究分寸：像官网首页就能查到的基础信息，或者一上来就追问“平时加班多不多、请假容不容易”，都会让印象分大打折扣。更聪明的做法，是围绕岗位成长与团队目标切入，比如询问“如果我有幸加入团队，前三个月最核心的工作指标是什么？”或“这个岗位上最出色的员工通常具备哪些特质？”。这类有质量的问题既显露了你的求职诚意，也能帮你提前摸清真实工作节奏。",
        "questions": [
            {"q_cn": "面试最后回答“没有问题”为什么被认为是一种遗憾？", "options": ["面试官会认为你没有听清他的话", "错失了展示专业思考与深入了解公司的加分良机", "公司规定不提问的候选人一律淘汰", "会导致整场面试时间提前结束显得无礼"], "answer": "错失了展示专业思考与深入了解公司的加分良机", "explanation_vi": "Phần hỏi ngược là cơ hội ghi điểm rất tốt để chứng minh chiều sâu chuyên môn và hiểu rõ môi trường làm việc."},
            {"q_cn": "作者认为在反问环节应当避免哪类提问？", "options": ["询问入职前三个月的核心目标", "询问优秀员工通常具备哪些特质", "询问官网首页已写明的基础常识", "询问团队近期重点推进的业务方向"], "answer": "询问官网首页已写明的基础常识", "explanation_vi": "Bài khuyên tránh hỏi thông tin cơ bản có sẵn trên trang chủ hoặc hỏi thẳng chuyện tăng ca/xin nghỉ ngay lập tức."},
            {"q_cn": "询问“前三个月最核心的工作指标是什么”有什么好处？", "options": ["可以迫使公司提前提高起薪标准", "既展现求职诚意与目标感，又摸清真实节奏", "能直接打探出其他竞争对手的弱点", "让面试官无话可说从而尽快录用自己"], "answer": "既展现求职诚意与目标感，又摸清真实节奏", "explanation_vi": "Câu hỏi xoay quanh mục tiêu 3 tháng đầu thể hiện thiện chí, tư duy hướng kết quả và giúp ứng viên nắm nhịp làm việc thật."},
            {"q_cn": "这段文字最适合推荐给哪类读者阅读？", "options": ["准备退休的资深管理者", "即将求职面试的毕业生和职场人", "正在挑选大学专业的高中生", "负责设计公司官网的程序员"], "answer": "即将求职面试的毕业生和职场人", "explanation_vi": "Nội dung là lời khuyên thực chiến dành trực tiếp cho người đi phỏng vấn xin việc."}
        ]
    },
    {
        "id": "H5R-022", "topic": "Âm thanh trong thư viện tự nhiên",
        "title_cn": "森林里的“声音采集师”",
        "passage": "清晨四点半，天色尚未微亮，声音采集师阿远已经背着二十多公斤重的录音设备和防风话筒，深一脚浅一脚地走进云南西双版纳的热带雨林。他的工作不是拍摄珍禽异兽，而是把大自然的原声忠实记录下来：清晨第一声长臂猿的啼鸣、暴雨敲打芭蕉叶的清脆节奏、山涧溪水绕过鹅卵石的潺潺低语。为了录到一段纯粹无杂音的三分钟鸟鸣，他常常要在潮湿闷热的灌木丛里一动不动地蹲守一整天，连呼吸都要刻意放轻。随着城市化进程加快，许多原生态自然声景正在悄然消失。阿远与科研机构合作，将这些珍贵音频整理成开放的“中国自然声音档案库”，不仅供生态学家追踪濒危物种分布，也被做成了助眠和自然科普音频免费分享给公众。他说，闭上眼睛听见山林呼吸的那一刻，人们才会更加发自内心地想守护大自然。",
        "questions": [
            {"q_cn": "声音采集师阿远进入热带雨林的主要任务是什么？", "options": ["拍摄濒危动物的高清纪录片", "忠实录制并保存大自然的原始声音", "寻找罕见的野生中草药样本", "在雨林里架设手机通讯基站"], "answer": "忠实录制并保存大自然的原始声音", "explanation_vi": "Công việc của A Viễn là ghi lại trung thực âm thanh nguyên bản của thiên nhiên như tiếng vượn, mưa rơi lá chuối, suối chảy."},
            {"q_cn": "录制纯净自然声音最大的困难体现在哪里？", "options": ["录音设备操作复杂经常死机", "需要在闷热野外长时间静默蹲守避开杂音", "热带雨林里几乎听不到任何动物声音", "当地村民不允许外人携带话筒进山"], "answer": "需要在闷热野外长时间静默蹲守避开杂音", "explanation_vi": "Để thu được 3 phút tiếng chim thuần khiết, anh thường phải ngồi bất động cả ngày trong bụi ẩm nóng, nhẹ cả hơi thở."},
            {"q_cn": "阿远建立的“自然声音档案库”目前有哪些用途？", "options": ["仅限科研人员付费下载研究", "助力生态物种追踪及公众助眠自然科普", "全部出售给电影公司制作恐怖音效", "用来驱赶农田周围的野生鸟类"], "answer": "助力生态物种追踪及公众助眠自然科普", "explanation_vi": "Kho âm thanh mở vừa phục vụ nhà sinh thái theo dõi loài quý hiếm vừa chia sẻ miễn phí giúp ngủ ngon và giáo dục thiên nhiên."},
            {"q_cn": "阿远从事这项工作背后的深层愿望是什么？", "options": ["成为社交网络上的户外探险明星", "让人们通过聆听自然之声萌生守护生态之心", "证明声音记录比摄影画面更有艺术价值", "收集足够素材后彻底搬回大城市定居"], "answer": "让人们通过聆听自然之声萌生守护生态之心", "explanation_vi": "Câu cuối nêu niềm tin của anh: khi nhắm mắt nghe hơi thở núi rừng, con người mới thật lòng muốn bảo vệ thiên nhiên."}
        ]
    },
    {
        "id": "H5R-023", "topic": "Hiệu ứng giải thích lại cho người khác",
        "title_cn": "最检验真懂的方法：讲给外行听",
        "passage": "诺贝尔物理学奖得主费曼生前流传着一套闻名世界的学习法。许多学生在复习备考时，反复用荧光笔在课本上画满重点，看着熟悉的概念自以为已经彻底掌握，可一上考场遇到变式题便立刻束手无策。费曼提出，检验自己是否真正弄懂一个复杂知识点的最好办法，就是拿出一张白纸，假设面前坐着一位十岁的小学生，试着用最朴素平实的日常语言把原理解释清楚，绝不允许照搬晦涩术语蒙混过关。在这个讲述过程中，凡是你突然卡壳、语焉不详或者不得不绕回专业名词敷衍的地方，恰恰就是你理解最薄弱的盲区。接着立刻回到教材重新攻克这些卡点，反复打磨直到能流利讲透为止。这种“以输出倒逼输入”的主动学习法，远比被动重读十遍课本更加深刻高效。",
        "questions": [
            {"q_cn": "学生用荧光笔反复画重点为什么常常收效甚微？", "options": ["荧光笔颜色太浅看不清文字", "容易产生“看着眼熟就以为懂了”的假象", "课本上的概念大多已经过时", "画重点会弄脏书页影响借阅"], "answer": "容易产生“看着眼熟就以为懂了”的假象", "explanation_vi": "Tô bút dạ lặp lại dễ tạo ảo giác quen mắt là đã hiểu, đến khi gặp bài biến tấu liền bó tay."},
            {"q_cn": "按照费曼学习法，向“十岁小学生”讲解时有什么严格要求？", "options": ["必须背诵原版外文学术定义", "用朴素日常语言讲透，不能靠晦涩术语敷衍", "每次讲解时间不得少于两小时", "必须配齐十张以上的专业实验图表"], "answer": "用朴素日常语言讲透，不能靠晦涩术语敷衍", "explanation_vi": "Yêu cầu cốt lõi là diễn giải bằng ngôn ngữ đời thường giản dị nhất, cấm chép nguyên thuật ngữ khó hiểu để lấp liếm."},
            {"q_cn": "在尝试口头讲解的过程中，突然卡壳说明了什么？", "options": ["说明自己天生缺乏口才和表达天赋", "精准暴露了自己尚未彻底理解的知识盲区", "说明这个知识点本身存在逻辑错误", "说明面前听讲的人年纪太小听不懂"], "answer": "精准暴露了自己尚未彻底理解的知识盲区", "explanation_vi": "Chỗ bị khựng lại hoặc nói mơ hồ chính là điểm mù kiến thức yếu nhất cần quay lại sách xử lý ngay."},
            {"q_cn": "这篇文章最适合用来概括费曼学习法核心的一句话是：", "options": ["好记性不如烂笔头", "以教促学，化繁为简", "书山有路勤为径", "一分耕耘一分收获"], "answer": "以教促学，化繁为简", "explanation_vi": "Phương pháp Feynman bản chất là dùng giảng giải đơn giản hóa (output) để thúc đẩy học hiểu sâu (input)."}
        ]
    },
    {
        "id": "H5R-024", "topic": "Trạm đọc sách trên đảo nhỏ",
        "title_cn": "海岛渔村的蓝白书屋",
        "passage": "在福建一座常住人口不足八百人的离岛渔村上，一栋由废弃老石屋改造而成的蓝白色海景书屋格外引人注目。三年前，回乡探亲的建筑师小吴发现，村里留守的孩子们放学后除了对着电视发呆，几乎没有课外读物和活动空间。于是他自掏腰包并发动大学校友众筹了三千多册绘本与科普书，请村里的老石匠保留了粗犷结实的花岗岩外墙，只在面海一侧开出一整扇宽大的落地窗。如今，每天下午四点半一放学，海岛孩子们就背着书包欢呼着跑进书屋，迎着海风读童话、画帆船；周末还有许多慕名乘船而来的游客，在书屋点一杯海盐咖啡、留下几本自己喜爱的旧书带走新的故事。老石屋不仅改变了渔村孩子的童年视野，也让偏远小岛多了一张动人的文化名片。",
        "questions": [
            {"q_cn": "建筑师小吴为什么萌生了在渔村建书屋的想法？", "options": ["想把渔村改造成大型商业度假村", "看到村里留守孩子缺乏课外读物和活动空间", "受海岛旅游局邀请设计收费咖啡馆", "打算把父母居住的老房子高价出租"], "answer": "看到村里留守孩子缺乏课外读物和活动空间", "explanation_vi": "Về thăm quê, anh Ngô thấy trẻ em ở làng chài tan học chỉ xem TV, thiếu sách đọc và không gian sinh hoạt."},
            {"q_cn": "改造这栋废弃老石屋时有什么建筑巧思？", "options": ["彻底拆除石墙改建玻璃摩天楼", "保留花岗岩老墙并在面海处开大落地窗", "把书屋建在渔船甲板上随海漂流", "完全封闭窗户以防海风吹坏图书"], "answer": "保留花岗岩老墙并在面海处开大落地窗", "explanation_vi": "Giữ nguyên tường đá hoa cương cổ mộc mạc của thợ địa phương và mở cửa kính lớn hướng ra biển."},
            {"q_cn": "游客来到海景书屋后通常会参与什么有趣的互动？", "options": ["免费出海帮渔民打捞海鲜", "品尝咖啡并留下旧书交换阅读故事", "亲自搬运花岗岩扩建二楼书架", "参加由村长组织的海上帆船竞赛"], "answer": "品尝咖啡并留下旧书交换阅读故事", "explanation_vi": "Du khách thưởng thức cà phê muối biển, để lại sách cũ mình thích và mang đi những câu chuyện mới."},
            {"q_cn": "海景书屋给小岛带来了哪两方面的积极影响？", "options": ["拓宽了孩子视野并提升了小岛文化吸引力", "取代了渔业成为全村唯一经济来源", "让小岛常住人口一年内翻了十倍", "解决了全岛冬季供暖和饮水难题"], "answer": "拓宽了孩子视野并提升了小岛文化吸引力", "explanation_vi": "Câu kết nêu rõ hiệu quả kép: mở rộng tầm nhìn tuổi thơ cho trẻ em và tạo tấm danh thiếp văn hóa cho hòn đảo."}
        ]
    },
    {
        "id": "H5R-025", "topic": "Lịch sử quả cà chua",
        "title_cn": "从“观赏毒果”到餐桌明星",
        "passage": "如今家家户户餐桌上最常见的番茄炒蛋和罗宋汤，几乎离不开鲜红多汁的西红柿。可谁能想到，几百年前西红柿刚从南美洲传入欧洲和中国时，竟一度被人们视为剧毒之物，只敢种在庭院里当观赏花卉，称作“狼桃”。由于它颜色过于鲜艳，加上同属茄科的某些野生植物确实含有毒素，欧洲贵族们整整观望了近两百年都不敢贸然品尝。直到十八世纪，有胆大的画家和厨师当众吃下熟透的红果却安然无恙，人们才惊喜地发现这种果蔬不仅毫无毒性，酸甜可口，还富含维生素和番茄红素。传入中国清末民初后，西红柿迅速融入各地菜系，与鸡蛋、牛腩碰撞出无数经典美味。这段奇妙的“逆袭史”提醒我们，许多看似确凿的偏见，往往只是源于对未知事物的缺乏了解。",
        "questions": [
            {"q_cn": "西红柿最初传入欧洲时为什么没人敢吃？", "options": ["因为它的果皮太硬根本咬不动", "因颜色艳丽且与有毒植物同科被误认为毒果", "因为当时欧洲法律禁止种植外来植物", "因为西红柿味道太苦令人难以下咽"], "answer": "因颜色艳丽且与有毒植物同科被误认为毒果", "explanation_vi": "Màu đỏ sặc sỡ và cùng họ Cà với một số cây hoang có độc khiến giới quý tộc châu Âu tưởng nhầm là quả độc suốt gần 200 năm."},
            {"q_cn": "人们是什么时候才打破对西红柿的恐惧？", "options": ["刚从南美洲运回欧洲的第一周", "十八世纪有人当众试吃后安然无恙", "二十世纪末实验室化验出维生素之后", "中国古代明朝皇帝下旨推广种植之时"], "answer": "十八世纪有人当众试吃后安然无恙", "explanation_vi": "Đến thế kỷ 18, họa sĩ và đầu bếp táo bạo ăn thử công khai mà không hề hấn gì mới xóa bỏ định kiến."},
            {"q_cn": "关于西红柿的营养与烹饪，文章提到了什么？", "options": ["富含维生素和番茄红素，与鸡蛋牛腩很搭", "只能生吃绝对不能高温翻炒烹煮", "目前只在中国南方少数地区种植", "至今仍主要用作庭院观赏花卉"], "answer": "富含维生素和番茄红素，与鸡蛋牛腩很搭", "explanation_vi": "Đoạn nêu cà chua giàu vitamin, lycopene và kết hợp kinh điển với trứng, thịt bò nạm."},
            {"q_cn": "作者借西红柿的“逆袭史”想说明什么道理？", "options": ["鲜艳的植物果实全部都可以放心食用", "固执的偏见常常源于对陌生事物的不了解", "画家比科学家更懂得辨别食物毒性", "饮食习惯一旦形成就永远不会改变"], "answer": "固执的偏见常常源于对陌生事物的不了解", "explanation_vi": "Câu cuối đúc kết nhiều định kiến tưởng như chắc chắn thực chất chỉ xuất phát từ việc thiếu hiểu biết về điều mới mẻ."}
        ]
    },
    {
        "id": "H5R-026", "topic": "Hiệu quả của khoảng nghỉ ngắn",
        "title_cn": "番茄工作法背后的注意力奥秘",
        "passage": "面对一项耗时一整天的复杂任务，许多人习惯咬着牙连续干上三四个小时不离开座位，以为这样最节省时间。然而认知科学测验表明，人类大脑的高强度专注通常在二十五到四十分钟后就会开始悄然滑坡，强行硬撑的结果往往是错误百出、事倍功半。上世纪八十年代，意大利大学生弗朗西斯科发明了风靡全球的“番茄工作法”：把厨房里的番茄形状计时器拧到二十五分钟，其间屏蔽一切消息提醒、全神贯注只做一件事；铃声一响立刻停手，起身喝水、眺望远方休息五分钟，每完成四个循环再享受一次十五至三十分钟的大休息。这种“张弛有度”的节拍之所以神奇，在于明确的倒计时给了大脑紧迫感，而可预期的短休息又消除了面对庞大任务的畏难心理，让拖延症患者也能轻松迈出专注第一步。",
        "questions": [
            {"q_cn": "为什么连续工作三四个小时不休息往往效率不高？", "options": ["电脑屏幕长时间开启容易过热卡顿", "大脑高度专注约半小时后会自然下滑易出错", "长时间坐着会导致完全失去打字能力", "同事每隔十分钟就会打断谈话"], "answer": "大脑高度专注约半小时后会自然下滑易出错", "explanation_vi": "Khoa học nhận thức chỉ ra mức tập trung cao độ thường bắt đầu suy giảm sau 25–40 phút, cố ép dễ sai sót."},
            {"q_cn": "标准的“番茄工作法”一个完整小周期是如何安排的？", "options": ["专注四十五分钟后休息十五分钟", "专注二十五分钟后起身休息五分钟", "专注一小时后小睡二十分钟", "专注十分钟后刷五分钟手机消息"], "answer": "专注二十五分钟后起身休息五分钟", "explanation_vi": "Một chu kỳ Pomodoro chuẩn gồm 25 phút tập trung tuyệt đối nối tiếp 5 phút đứng dậy nghỉ ngơi."},
            {"q_cn": "番茄工作法对拖延症患者特别有帮助的原因是什么？", "options": ["计时器的可爱造型让人爱上做饭", "可预期的短暂专注减轻了面对大任务的畏难感", "只需要每天工作二十五分钟就能下班", "可以一边计时一边和朋友聊天放松"], "answer": "可预期的短暂专注减轻了面对大任务的畏难感", "explanation_vi": "Đếm ngược rõ ràng tạo động lực còn khoảng nghỉ ngắn dự báo trước giúp xóa tâm lý ngại việc lớn."},
            {"q_cn": "根据文章，休息的五分钟里最建议做什么？", "options": ["争分夺秒多回复几十条工作邮件", "继续盯着屏幕整理下一小时表格", "离开座位喝水眺望远方让大脑放松", "立刻出门进行高强度五公里冲刺跑"], "answer": "离开座位喝水眺望远方让大脑放松", "explanation_vi": "Bài hướng dẫn chuông reo là dừng ngay, đứng dậy uống nước, nhìn ra xa nghỉ 5 phút."}
        ]
    },
    {
        "id": "H5R-027", "topic": "Âm nhạc chữa lành vùng núi",
        "title_cn": "大山里的童声合唱团",
        "passage": "在贵州群山环抱的一所乡镇寄宿小学里，过去课余时间操场上总是冷冷清清，不少留守儿童性格内向腼腆，连在课堂上回答问题都不敢抬头看老师。五年前，刚毕业的音乐老师小周主动申请来这里支教，发现虽然校舍简陋、连一架像样的钢琴都没有，但孩子们清澈嘹亮的嗓音像山泉一样动人。她借来一台旧电子琴，利用放学后的半小时组建了全校第一支童声合唱团，把苗族古歌与现代励志儿歌改编成多声部作品。起初许多孩子害羞得不敢张嘴，在小周一遍遍温柔鼓励下，大家渐渐在和声里听见了同伴的呼吸，学会了彼此托举。去年夏天，这支山村合唱团受邀登上省城大剧院的舞台，孩子们自信昂扬的歌声令台下观众热泪盈眶。音乐或许不能立刻改变山区的地理环境，却悄悄在孩子们心中种下了发光的自信种子。",
        "questions": [
            {"q_cn": "小周老师刚到这所山区小学时，发现孩子们的什么特点？", "options": ["家家户户都配备了昂贵的钢琴", "性格普遍内向腼腆，但嗓音清澈动人", "对传统苗族古歌感到十分排斥", "课余时间都沉迷于打电子游戏"], "answer": "性格普遍内向腼腆，但嗓音清澈动人", "explanation_vi": "Trẻ em vùng núi ban đầu rụt rè không dám ngẩng nhìn cô, nhưng sở hữu giọng hát trong trẻo vang vọng như suối nguồn."},
            {"q_cn": "小周老师在没有钢琴的情况下是如何教合唱的？", "options": ["让孩子们每天只默读乐谱不发声", "借来旧电子琴并利用放学后半小时排练", "花光学校全部经费购买进口管风琴", "只通过播放手机录音让孩子自行模仿"], "answer": "借来旧电子琴并利用放学后半小时排练", "explanation_vi": "Cô mượn cây đàn organ điện tử cũ và tranh thủ nửa giờ sau tan học tập hát nhiều bè."},
            {"q_cn": "加入合唱团后，孩子们发生了哪些可喜变化？", "options": ["学会了互相配合并在大舞台上自信放歌", "全部决定放弃学业去省城当职业歌手", "变得调皮好动不再认真上文化课", "只愿意唱流行歌不再唱家乡古歌"], "answer": "学会了互相配合并在大舞台上自信放歌", "explanation_vi": "Các em học được cách hòa giọng nâng đỡ nhau và tự tin biểu diễn trên sân khấu nhà hát lớn tỉnh lỵ."},
            {"q_cn": "文章结尾“种下了发光的自信种子”说明音乐起到了什么作用？", "options": ["彻底修通了山区通往省城的高速公路", "从内心深处点亮了孩子们的自信与希望", "让山区小学立刻变成了全国重点名校", "替学校赚取了高额商业演出门票收入"], "answer": "从内心深处点亮了孩子们的自信与希望", "explanation_vi": "Âm nhạc nuôi dưỡng sự tự tin tỏa sáng từ bên trong tâm hồn trẻ thơ miền núi."}
        ]
    },
    {
        "id": "H5R-028", "topic": "Trí tuệ thời tiết cổ truyền",
        "title_cn": "藏在二十四节气里的农耕密码",
        "passage": "早在两千多年前的秦汉时期，中国先民就通过长期观测太阳周年运动轨迹与物候变化，总结出了精密的“二十四节气”历法体系。从立春万物复苏、惊蛰春雷乍动，到芒种抢收夏粮、白露秋意渐浓，每一个节气都精准对应着气温、降水和动植物生长的微妙转折，被农耕社会奉为安排播种、灌溉与收获的行动指南。难能可贵的是，即便进入高度工业化的现代社会，二十四节气依然深深融入了中国人的日常美学与生活哲学：冬至全家人围坐吃一盘热气腾腾的饺子，清明踏青祭祖缅怀先人，处暑过后饮一盏润燥梨汤。联合国教科文组织将其列入人类非物质文化遗产名录，赞誉它是中国人顺应天时、与自然和谐共生的诗意智慧结晶。",
        "questions": [
            {"q_cn": "古代先民是依据什么规律总结出二十四节气的？", "options": ["仅仅依靠占卜和神话传说推测", "长期观测太阳周年运动与自然物候变化", "从古代罗马历法直接翻译改写而来", "根据每年的科举考试日期人为划定"], "answer": "长期观测太阳周年运动与自然物候变化", "explanation_vi": "Câu đầu nêu rõ cổ nhân quan sát lâu dài quỹ đạo chuyển động hàng năm của Mặt Trời và biến đổi vật hậu."},
            {"q_cn": "在古代农耕社会，二十四节气最直接的实用功能是什么？", "options": ["指导农民科学安排播种灌溉与农作物收获", "用来计算全国各地驿站之间的距离", "规定每个城市集市的商品售卖价格", "决定不同朝代官服的颜色样式"], "answer": "指导农民科学安排播种灌溉与农作物收获", "explanation_vi": "24 tiết khí là kim chỉ nam chính xác cho việc gieo trồng, tưới tiêu và thu hoạch mùa vụ."},
            {"q_cn": "进入现代工业社会后，二十四节气为何依然充满生命力？", "options": ["因为现代工厂全部按节气放假停工", "因为它早已融入中国人的饮食养生与节俗美学", "因为现代气象台不再使用温度计预报天气", "因为法律强制要求所有家庭背诵节气歌"], "answer": "因为它早已融入中国人的饮食养生与节俗美学", "explanation_vi": "Tiết khí gắn chặt với mỹ học đời sống, ẩm thực dưỡng sinh và phong tục như ăn sủi cảo Đông chí, du xuân Thanh minh."},
            {"q_cn": "联合国教科文组织为何高度赞誉二十四节气？", "options": ["它是最早记录现代工业污染的文献", "它凝聚了人类顺应天时、与自然和谐共生的智慧", "它是世界上字数最多的一部百科全书", "它能百分之百精准预测次日暴雨时间"], "answer": "它凝聚了人类顺应天时、与自然和谐共生的智慧", "explanation_vi": "UNESCO ghi nhận đây là kết tinh trí tuệ thuận theo thiên thời, chung sống hài hòa cùng tự nhiên."}
        ]
    },
    {
        "id": "H5R-029", "topic": "Trí tuệ sửa sai trong khoa học",
        "title_cn": "那张贴错的便利贴如何风靡世界",
        "passage": "现代办公桌上随手一贴、揭下不留胶痕的黄色便利贴，其实源自一场意外的“研发失败”。上世纪六十年代末，一家化工公司的科研人员原本打算研制一种粘性超强的工业胶水，却阴差阳错地合成出一种微弱粘合剂——它轻轻一压就能贴住纸张，但稍一用力又可以完好无损地揭下来重复粘贴。项目负责人起初觉得这种“粘不牢的胶水”毫无商业价值，把它束之高阁了好几年。直到另一位同事在教堂唱诗班练歌时，苦恼于夹在歌本里的书签老是滑落，猛然想起那款微弱粘合剂，于是涂在纸片边缘做成可以反复揭贴的书签，立刻在同事间引起轰动。公司敏锐捕捉到商机，正式推出便利贴产品，很快风靡全球办公室。这个故事告诉我们，许多所谓的“失败品”，只是还没找到真正适合它的应用场景。",
        "questions": [
            {"q_cn": "便利贴使用的微弱粘合剂最初的研发目标是什么？", "options": ["专门用来制作可重复粘贴的书签", "研制一种粘性超强的工业用胶水", "开发一种遇水立刻溶解的环保浆糊", "替代针线用于快速修补破损衣物"], "answer": "研制一种粘性超强的工业用胶水", "explanation_vi": "Mục tiêu ban đầu của nhà nghiên cứu là tạo keo công nghiệp siêu dính, nhưng vô tình ra loại keo dính nhẹ bóc không rách giấy."},
            {"q_cn": "这种粘合剂后来是怎样找到用武之地的？", "options": ["同事为防止歌本书签滑落而灵机一动试用", "一位画家买去用来固定户外大型油画布", "项目负责人通过降价九成强行推销出去", "竞争对手高价买断了这项废弃技术"], "answer": "同事为防止歌本书签滑落而灵机一动试用", "explanation_vi": "Một đồng nghiệp bực mình vì thẻ đánh dấu sách hát cứ rơi tuột nên nảy ý phết keo nhẹ lên mép giấy làm giấy nhớ."},
            {"q_cn": "文中“束之高阁”的意思最接近：", "options": ["放进博物馆展览", "搁置一旁不予使用", "放在高楼顶层晾晒", "立即投入大规模量产"], "answer": "搁置一旁不予使用", "explanation_vi": "Ban đầu trưởng dự án thấy vô giá trị nên xếp xó không dùng suốt nhiều năm."},
            {"q_cn": "这则发明故事最核心的启示是什么？", "options": ["做科研实验完全不需要制定前期目标", "换个视角和应用场景，“缺陷”也能化为巨大创新", "化工公司应当放弃研发强力工业胶水", "所有畅销办公用品都是靠纯粹运气得来的"], "answer": "换个视角和应用场景，“缺陷”也能化为巨大创新", "explanation_vi": "Câu kết rút ra bài học: nhiều thứ tưởng là thất bại thực ra chỉ chưa gặp đúng bối cảnh ứng dụng phù hợp."}
        ]
    },
    {
        "id": "H5R-030", "topic": "Trạm giao lưu ngoại ngữ cộng đồng",
        "title_cn": "咖啡桌旁的“语言交换角”",
        "passage": "每周四晚上七点，市中心一家社区文化空间的角落里总会响起此起彼伏的欢笑声，来自十几个国家的年轻人围坐在一起，开展为期两小时的“语言交换角”活动。规则十分简单公平：前一小时全员只说汉语，由母语为中国人的伙伴耐心帮外国朋友纠正声调、聊中国美食和流行词汇；后一小时则切换成英语、越南语或法语小组，轮到中国学习者开口练口语。参加活动已经一年的越南留学生阿明告诉记者，刚来中国时他虽然笔试成绩很高，却因为怕说错丢面子，在超市结账都只敢低头扫码。来到语言角后，他发现大家都是互相体谅的学习者，说错了只会善意相视一笑，短短三个月他的汉语口语就流利得判若两人。比起单向枯燥的课堂灌输，这种平等互助的真实对话，让学习外语变成了一场结交世界好友的愉悦派对。",
        "questions": [
            {"q_cn": "“语言交换角”的时间安排有什么特点？", "options": ["两小时全程只能使用英语交流", "前一小时练汉语，后一小时切换其他外语小组", "每次活动需要提前背诵十篇课文", "只有专业翻译官才有资格报名参加"], "answer": "前一小时练汉语，后一小时切换其他外语小组", "explanation_vi": "Quy tắc công bằng: giờ đầu cả nhóm nói tiếng Trung, giờ sau chuyển sang các nhóm tiếng Anh, Việt, Pháp."},
            {"q_cn": "越南留学生阿明刚来中国时面临什么困扰？", "options": ["完全看不懂汉字也考不好笔试", "笔试不错但害怕说错而不敢开口讲汉语", "在学校宿舍里没有办法连接互联网", "找不到出售家乡风味食材的超市"], "answer": "笔试不错但害怕说错而不敢开口讲汉语", "explanation_vi": "A Minh thi viết cao nhưng sợ nói sai mất mặt nên đi siêu thị chỉ cúi đầu quét mã."},
            {"q_cn": "为什么阿明在语言角里口语进步如此神速？", "options": ["老师每天对他进行严格的语法闭卷考试", "包容互助的真实对话环境消除了开口恐惧", "活动组织者给说得快的人发放现金奖金", "因为参加活动的全部都是越南同乡"], "answer": "包容互助的真实对话环境消除了开口恐惧", "explanation_vi": "Mọi người đều là người học thông cảm cho nhau, nói sai chỉ cười thiện chí nên anh vượt qua nỗi sợ và nói trôi chảy nhanh chóng."},
            {"q_cn": "作者对“语言交换角”这种学习形式的评价是：", "options": ["过于随意缺乏效率", "平等互助且富有趣味与实效", "只适合零基础儿童参加", "收费太高普通学生负担不起"], "answer": "平等互助且富有趣味与实效", "explanation_vi": "Câu kết ca ngợi giao tiếp bình đẳng tương trợ biến việc học ngoại ngữ thành buổi gặp gỡ kết bạn vui vẻ hiệu quả."}
        ]
    },
    {
        "id": "H5R-031", "topic": "Kiến trúc chợ dân sinh mới",
        "title_cn": "菜市场变身社区“美学客厅”",
        "passage": "在不少人的旧印象里，传统菜市场总是地面湿滑、气味混杂、光线昏暗，年轻上班族宁愿在手机生鲜软件上下单也不愿踏足一步。近两年，上海、杭州、成都等城市的许多老菜场经历了一场令人眼前一亮的“颜值升级”。设计师在保留摊位烟火气与实惠价格的前提下，重新规划了防滑排水系统和新风除味设备，换上明亮柔和的暖色吊灯，还请插画师为蔬菜区、水产区和熟食区手绘了趣味十足的标识牌。部分市场二楼甚至融入了手冲咖啡吧、旧书漂流角和代客加工小厨房——买完新鲜河虾，花十几块手工费就能当场吃上热腾腾的清炒虾仁。焕然一新的菜市场既留住了老街坊每日必逛的人情味，也重新把大批年轻人拉回了热气腾腾的线下市井生活。",
        "questions": [
            {"q_cn": "过去许多年轻上班族不愿逛传统菜市场的主要原因是什么？", "options": ["菜市场里的蔬菜比生鲜软件贵一倍", "环境湿滑昏暗、气味混杂体验不佳", "传统菜市场只接受现金不能手机支付", "菜市场全部建在远离市区的农村"], "answer": "环境湿滑昏暗、气味混杂体验不佳", "explanation_vi": "Ấn tượng cũ là nền trơn ướt, mùi lẫn lộn, ánh sáng tối khiến người trẻ ngại ghé."},
            {"q_cn": "老菜场改造升级过程中坚持了哪项重要前提？", "options": ["把菜价提高三倍以匹配高端装修", "保留市井烟火气与亲民实惠的价格", "取消所有生鲜蔬菜摊位改卖奢侈品", "禁止六十岁以上的老街坊入内逛街"], "answer": "保留市井烟火气与亲民实惠的价格", "explanation_vi": "Kiến trúc sư nâng cấp thẩm mỹ, thoát nước và thông gió trên tiền đề giữ nguyên hơi thở đời thường và giá bình dân."},
            {"q_cn": "文中提到的“代客加工小厨房”为顾客提供了什么便利？", "options": ["免费把顾客的旧厨具回收翻新", "买完新鲜食材花少量加工费即可现场享美食", "教顾客如何在线开设生鲜网店", "专门替周边大型酒店配送冷冻半成品"], "answer": "买完新鲜食材花少量加工费即可现场享美食", "explanation_vi": "Mua tôm tươi xong trả phí chế biến hơn chục tệ là được thưởng thức ngay món tôm xào nóng hổi tại chỗ."},
            {"q_cn": "老菜场转型成功的最大亮点在于：", "options": ["兼顾了环境美学与人间烟火气，吸引老少两代人", "彻底用高档西餐厅取代了本地小吃", "让所有手机生鲜软件失去了市场", "大幅减少了菜市场内的摊贩数量"], "answer": "兼顾了环境美学与人间烟火气，吸引老少两代人", "explanation_vi": "Cải tạo thành công nhờ vừa sạch đẹp thẩm mỹ vừa giữ tình người xóm giềng, hút cả người già lẫn giới trẻ."}
        ]
    },
    {
        "id": "H5R-032", "topic": "Tác hại của chủ nghĩa hoàn hảo",
        "title_cn": "先完成，再完美",
        "passage": "小陈是个对自己要求极高的完美主义者。去年他打算业余写一本关于职场沟通的电子书，从构思大纲的第一天起就力求字字珠玑，光是第一章的开头就反复推翻重写了七次，每次觉得不够惊艳就彻底删掉。结果整整一年过去，他的电脑文件夹里依然只有半章草稿。与之相反，他的同学小周文笔起初并不出众，却定下“每周无论好坏先写完两千字初稿”的死规矩，写完后发给读者群收集反馈，再逐轮打磨删改。一年后，小周不仅如期出版了自己的第一本书，写作功力也在高频迭代中突飞猛进。心理学家指出，过度追求一次到位的完美主义，本质上是对批评和失败的深层恐惧，它常常成为拖延和半途而废的帮凶。很多时候，勇敢交出一份七十分的初稿，远比脑海里永远停在幻想中的一百分更有力量。",
        "questions": [
            {"q_cn": "小陈一年过去只写出半章草稿的根本原因是什么？", "options": ["平日工作加班太多根本没空打开电脑", "过度追求开篇完美导致不断推翻删改停滞不前", "他对职场沟通这个主题完全没有积累", "中途电脑故障导致已写好的十章全部丢失"], "answer": "过度追求开篇完美导致不断推翻删改停滞不前", "explanation_vi": "Tiểu Trần cầu toàn quá mức, viết đi xóa lại phần mở đầu 7 lần nên cả năm vẫn kẹt ở nửa chương."},
            {"q_cn": "小周能够顺利完稿并快速提升文笔的秘诀在于：", "options": ["请专业代笔团队帮自己完成全部初稿", "坚持先按期写出初稿再根据反馈反复修改", "花一整年时间反复修改书名和封面设计", "只抄录畅销书里的现成案例拼凑成册"], "answer": "坚持先按期写出初稿再根据反馈反复修改", "explanation_vi": "Tiểu Chu đặt kỷ luật viết xong bản nháp 2000 chữ/tuần rồi nhận góp ý độc giả để gọt giũa dần."},
            {"q_cn": "心理学家如何剖析过度完美主义的本质？", "options": ["源于对批评和失败的深层恐惧，易诱发拖延", "说明一个人天生拥有极高的艺术审美天赋", "能够帮人避免工作中的一切失误", "只存在于初次写书的年轻作家身上"], "answer": "源于对批评和失败的深层恐惧，易诱发拖延", "explanation_vi": "Nhà tâm lý chỉ rõ cầu toàn một phát ăn ngay thực chất là nỗi sợ thất bại và bị chê, trở thành đồng lõa của trì hoãn."},
            {"q_cn": "文章标题“先完成，再完美”意在鼓励人们：", "options": ["工作只要敷衍了事交差就行不必修改", "先行动落地出初稿，再在迭代中不断优化", "永远不要给自己设定高标准的质量目标", "把所有精力都花在最初的构思幻想阶段"], "answer": "先行动落地出初稿，再在迭代中不断优化", "explanation_vi": "Thông điệp cốt lõi là mạnh dạn hoàn thành bản nháp 70 điểm để có cơ sở liên tục chỉnh sửa tiến tới hoàn thiện."}
        ]
    },
    {
        "id": "H5R-033", "topic": "Trí tuệ tiết kiệm năng lượng của kiến trúc đất",
        "title_cn": "会“呼吸”的福建土楼",
        "passage": "群山叠翠的福建永定山区，散落着一座座气势恢宏的圆形和方形大型夯土建筑——福建土楼。这些由生土、砂石、糯米浆与竹片混合夯筑而成的巨型民居，墙体厚度往往超过一米，历经数百年风雨侵蚀甚至强震考验仍稳如磐石。更令人拍案叫绝的是它们卓越的生态节能性能：厚重的生土墙就像一道天然“恒温屏障”，白天烈日炙烤时阻隔热量渗入室内，夜晚又能缓慢释放蓄存的余温，使得楼内常年冬暖夏凉，即便酷暑时节不开空调也倍感清凉；土墙本身还具备微孔吸湿排湿功能，梅雨季吸收多余潮气，干燥季又向外释放水分，仿佛一座会呼吸的生命体。此外，数百位同宗族人共居一楼，公共天井晒谷议事、孩童嬉戏，既守望相助，又凝聚了浓厚的家族归属感。",
        "questions": [
            {"q_cn": "福建土楼坚固耐震、历经百年不倒得益于什么建筑材料？", "options": ["现代高强度钢筋与进口水泥", "生土砂石混合糯米浆与竹片夯筑的厚墙", "整块天然大理石切割拼装而成", "轻质铝合金板材拼接而成的框架"], "answer": "生土砂石混合糯米浆与竹片夯筑的厚墙", "explanation_vi": "Tường dày hơn 1 mét được đầm từ đất sống, cát sỏi, hồ gạo nếp và nan tre rất bền chắc."},
            {"q_cn": "为什么文章称福建土楼是“会呼吸”的建筑？", "options": ["楼顶装有大型机械换气风扇", "厚土墙既能恒温隔热又能自动吸湿调湿", "土楼四面墙壁完全敞开没有门窗", "居民每天在天井点燃大量熏香"], "answer": "厚土墙既能恒温隔热又能自动吸湿调湿", "explanation_vi": "Tường đất dày vừa cách nhiệt giữ ấm đông mát hè vừa có lỗ vi mô hút ẩm mùa mưa, nhả ẩm mùa khô."},
            {"q_cn": "土楼中央的公共天井在族人生活中扮演什么角色？", "options": ["完全封闭禁止孩童靠近的禁区", "晒粮议事、孩童玩耍及增进亲情的公共空间", "专门用来停放大型货车的停车场", "租给外来商家举办演唱会的主舞台"], "answer": "晒粮议事、孩童玩耍及增进亲情的公共空间", "explanation_vi": "Sân giếng trời trung tâm là nơi phơi thóc, bàn việc họ, trẻ nhỏ vui đùa, gắn kết dòng tộc."},
            {"q_cn": "这篇文章主要从哪两个维度介绍了福建土楼的魅力？", "options": ["高昂的房地产价格与现代装修风格", "巧妙的生态节能构造与守望相助的聚居文化", "复杂的购票流程与周边交通路线", "当地特产茶叶与传统烹饪技艺"], "answer": "巧妙的生态节能构造与守望相助的聚居文化", "explanation_vi": "Bài ca ngợi cả kỹ thuật xây dựng sinh thái điều hòa khí hậu lẫn văn hóa cộng đồng dòng tộc ấm áp."}
        ]
    },
    {
        "id": "H5R-034", "topic": "Lợi ích của việc đi lạc nhẹ khi du lịch",
        "title_cn": "行程表之外的意外风景",
        "passage": "以前出门旅游，我总习惯把每天的行程精确到半小时：八点半到景点甲拍照，十点整乘车去网红餐厅乙排队，仿佛按清单打卡完所有地标才算不虚此行。可每次旅行归来，脑子里留下的只有赶路的疲惫和千篇一律的游客照。直到去年在京都旅行时，一场突如其来的暴雨彻底打乱了原定计划。我临时躲进一条不知名的幽静小巷，误打误撞推开了一间连招牌都很不起眼的百年点心铺。热情的老人现烤出香气四溢的红豆烧，还拿出手绘地图，给我推荐了雨后雾气缭绕的社区小神社。那天下午我干脆收起攻略随性漫步，却收获了整趟旅程最动人的回忆。从那以后，我每次做旅行计划都会刻意留出一整天“空白日”，不查评分也不设闹钟——原来最美的风景，常常藏在计划表之外的偶然拐角里。",
        "questions": [
            {"q_cn": "作者以前按照精确行程表旅游后有什么感受？", "options": ["每次都觉得轻松惬意回味无穷", "只留下赶路的疲惫和千篇一律的照片", "总是因为起晚错过所有景点开门时间", "觉得网红餐厅的菜品价格太便宜"], "answer": "只留下赶路的疲惫和千篇一律的照片", "explanation_vi": "Lịch trình dày đặc từng nửa giờ khiến tác giả chỉ thấy mệt mỏi chạy sô và ảnh chụp rập khuôn."},
            {"q_cn": "是什么契机改变了作者的旅行方式？", "options": ["手机丢失无法查看电子旅行攻略", "在京都遇上暴雨被迫躲进无名小巷收获惊喜", "朋友强烈推荐了一家豪华度假酒店", "旅行社导游临时取消了全部景点行程"], "answer": "在京都遇上暴雨被迫躲进无名小巷收获惊喜", "explanation_vi": "Cơn mưa bất chợt ở Kyoto làm vỡ kế hoạch, đưa tác giả vào tiệm bánh trăm năm và ngôi đền nhỏ yên bình đầy bất ngờ."},
            {"q_cn": "从那以后，作者制定旅行计划时多了一项什么习惯？", "options": ["彻底不再提前预订机票和酒店", "刻意预留一整天不做安排的“空白日”", "只选择晴天绝不在雨季出门旅游", "每天必须步行探索十条以上无名小巷"], "answer": "刻意预留一整天不做安排的“空白日”", "explanation_vi": "Tác giả chủ động chừa hẳn một 'ngày trống' không tra đánh giá, không đặt báo thức để dạo chơi tự do."},
            {"q_cn": "这篇散文最想表达的旅行感悟是什么？", "options": ["出门旅游千万不能提前看天气预报", "适度放慢节奏拥抱偶然往往能遇见最美风景", "百年老点心铺的美食一定比网红店便宜", "制定任何旅行计划都是毫无意义的多此一举"], "answer": "适度放慢节奏拥抱偶然往往能遇见最美风景", "explanation_vi": "Câu chốt nhấn mạnh vẻ đẹp ấn tượng nhất thường nằm ở những khúc quanh tình cờ ngoài lịch trình định sẵn."}
        ]
    },
    {
        "id": "H5R-035", "topic": "Khoa học về sự lãng quên",
        "title_cn": "为什么“忘记”对大脑同样重要",
        "passage": "每次考试前对着背了又忘的单词和公式抓狂时，人们总忍不住埋怨大脑记忆力太差，甚至幻想能拥有“过目不忘”的超能力。然而现代神经科学却给出了一个出人意料的结论：适度遗忘并非大脑的故障，而是亿万年进化赋予人类的宝贵保护机制。如果大脑把一生中看过的每一张陌生面孔、每一条无关紧要的广告和每一次细微失落都丝毫不差地永久保存，海量冗余信息很快就会塞满神经回路，导致提取关键知识变得无比迟缓，人也会被陈年负面情绪反复折磨。主动清理过时细节，恰恰是为了给真正重要的新知识与核心判断腾出高效运转的空间。当然，针对需要长期掌握的外语和专业技能，我们依然可以通过间隔复习反复向大脑发送“这条信息很重要”的信号，与自然遗忘规律巧妙合作，而不是盲目焦虑对抗。",
        "questions": [
            {"q_cn": "现代神经科学如何看待人类的遗忘现象？", "options": ["是人类大脑发育不完善的严重缺陷", "是大脑清理冗余、保护高效运转的进化机制", "只有平时不爱学习的人才会频繁遗忘", "说明大脑已经完全丧失了存储新信息的能力"], "answer": "是大脑清理冗余、保护高效运转的进化机制", "explanation_vi": "Khoa học thần kinh khẳng định sự quên ở mức độ hợp lý là cơ chế bảo vệ tiến hóa giúp lọc nhiễu."},
            {"q_cn": "如果一个人真的把所有日常细节永久记住，可能会带来什么负面后果？", "options": ["提取关键信息变慢且易受陈年负面情绪困扰", "每天睡眠时间会缩短到不到一小时", "视力和听力在一年内急剧下降", "再也无法听懂别人说出的日常语言"], "answer": "提取关键信息变慢且易受陈年负面情绪困扰", "explanation_vi": "Thông tin thừa làm nghẽn mạch thần kinh khiến truy xuất kiến thức cốt lõi chậm chạp và bị cảm xúc tiêu cực cũ dày vò."},
            {"q_cn": "对于需要长期记住的外语知识，作者建议怎么做？", "options": ["放弃复习顺其自然让大脑自己决定", "通过间隔复习反复向大脑传递重要性信号", "每天通宵默写直到产生过目不忘能力", "只记高频词不再学习任何语法规则"], "answer": "通过间隔复习反复向大脑传递重要性信号", "explanation_vi": "Ôn tập ngắt quãng lặp lại gửi tín hiệu 'thông tin quan trọng' giúp hợp tác khéo léo với quy luật trí nhớ."},
            {"q_cn": "本文的行文结构特点是：", "options": ["先打破常见误解，再科学解释并给出实用建议", "按时间顺序回忆作者自己的求学经历", "通过激烈辩论批评传统学校的考试制度", "单纯列举各国神经科学家的生平事迹"], "answer": "先打破常见误解，再科学解释并给出实用建议", "explanation_vi": "Bố cục chặt chẽ: nêu quan niệm cũ về việc quên → giải thích cơ chế khoa học → gợi ý ôn tập ngắt quãng."}
        ]
    },
    {
        "id": "H5R-036", "topic": "Xe buýt đặt chỗ theo nhu cầu",
        "title_cn": "随叫随到的“微循环定制公交”",
        "passage": "家住城市远郊大型社区的上班族，过去每天早晨都要经历一场通勤煎熬：小区门口离最近的地铁站足有三公里，普通公交车班次少、绕路远，早高峰打网约车又常面临加价排队。最近一年，多地公交集团推出了“微循环定制公交”彻底改变了这一局面。居民只需在小程序上输入起终点和出发时段，系统就会通过算法自动汇总周边顺路乘客的实时需求，派出小巧灵活的纯电动中巴，采取“站点直达、少停少绕”模式，十来分钟就能把大家平稳送到地铁口或写字楼下，票价仅比常规公交贵一两元，而且保证一人一座。灵活高效的定制线路不仅极大缓解了早高峰接驳难题，还吸引不少原本开私家车上班的居民转乘绿色公交，为城市治堵和减排贡献了实实在在的力量。",
        "questions": [
            {"q_cn": "远郊社区居民过去早高峰出行面临哪些痛点？", "options": ["小区周边完全没有修建柏油马路", "离地铁远、常规公交绕路少班次、网约车难打", "地铁早高峰禁止远郊居民刷卡进站", "所有居民都没有购买私家车和电动车"], "answer": "离地铁远、常规公交绕路少班次、网约车难打", "explanation_vi": "Cách ga tàu điện 3 km, xe buýt thường ít chuyến đi vòng, còn gọi xe công nghệ giờ cao điểm hay tăng giá phải chờ."},
            {"q_cn": "“微循环定制公交”是如何规划线路和派车的？", "options": ["全凭司机个人经验在小区门口随机拉客", "通过小程序算法汇总顺路需求并派电动中巴直达", "每条线路必须提前半年向市政府申请固定不变", "只有满五十名乘客同时付款才会发车"], "answer": "通过小程序算法汇总顺路需求并派电动中巴直达", "explanation_vi": "Hệ thống mini-app dùng thuật toán gom nhu cầu cùng tuyến rồi điều xe buýt điện cỡ vừa chạy thẳng ít dừng."},
            {"q_cn": "关于定制公交的乘坐体验，文章没有提到以下哪一点？", "options": ["保证每位乘客一人一座", "票价实惠仅比常规公交略高一两元", "十来分钟直达地铁口或写字楼", "车厢内免费提供热早餐和咖啡"], "answer": "车厢内免费提供热早餐和咖啡", "explanation_vi": "Bài không hề nói xe buýt cung cấp bữa sáng hay cà phê miễn phí; cả 3 ưu điểm kia đều có trong bài."},
            {"q_cn": "定制公交普及对整座城市带来了什么额外益处？", "options": ["促使私家车价格大幅上涨", "吸引车主转乘公交，助力城市治堵与减排", "彻底取代了城市地下铁道交通网", "让远郊地区的房价在一夜之间翻倍"], "answer": "吸引车主转乘公交，助力城市治堵与减排", "explanation_vi": "Thu hút nhiều người bỏ xe cá nhân chuyển sang xe buýt xanh, góp phần giảm ùn tắc và khí thải."}
        ]
    },
    {
        "id": "H5R-037", "topic": "Lòng hiếu khách của quán mì đêm",
        "title_cn": "那碗永远热气腾腾的“暗号面”",
        "passage": "在西安老城区一条不起眼的背街里，老马夫妇经营着一家面积不足二十平米的小面馆。除了门前挂着价目表，玻璃门右下角还贴着一张手写的小红纸：“如果您出门在外遇到难处，只需轻声说一句‘来一碗A套餐’，吃完直接走就行，不用付钱，等以后有能力了记得帮帮身边人。”起初有人担心会有爱占便宜的人白吃白喝，可三年多过去，店里不仅没有因此亏本，反倒生意越发红火。老马笑着回忆，真正轻声点“A套餐”的大多是刚来求职钱包被偷的毕业生、或是独自来城里陪护病人的农村大叔，他们吃完后有的悄悄把桌子擦得一尘不染，有的几个月后找到工作特意专程回来，一口气预付了十碗“A套餐”的钱留给下一个需要的人。一句温和体面的暗号，既填饱了饥肠辘辘的胃，更牢牢护住了身处低谷者的自尊。",
        "questions": [
            {"q_cn": "老马面馆设计“A套餐”这个暗号的初衷是什么？", "options": ["推广店里最昂贵的新款特色牛肉面", "帮遇到困难的人免费吃上热饭同时顾全其尊严", "测试附近居民是否认真阅读门上的告示", "吸引美食博主来店内免费打卡拍视频"], "answer": "帮遇到困难的人免费吃上热饭同时顾全其尊严", "explanation_vi": "Mật hiệu 'Suất A' giúp người gặp khó ăn miễn phí một cách nhẹ nhàng, giữ trọn lòng tự trọng."},
            {"q_cn": "受助者吃完“A套餐”后的哪些举动最打动老马？", "options": ["临走前把店里的菜单全部抄写带走", "有的擦净餐桌，有的日后回来预付多碗传递善意", "介绍亲戚朋友全都来免费吃“A套餐”", "主动提出免费在店里当一年服务员"], "answer": "有的擦净餐桌，有的日后回来预付多碗传递善意", "explanation_vi": "Người thì lặng lẽ lau sạch bàn, người sau khi có việc làm quay lại trả trước 10 suất cho người khó khăn tiếp theo."},
            {"q_cn": "外界起初担心的“被人白吃亏本”的情况发生了吗？", "options": ["发生了，面馆开业半年后被迫停业", "没有，面馆不仅没亏本反而生意越来越红火", "发生了，老马只好把“A套餐”改为半价收费", "文章没有提到面馆后来的经营状况"], "answer": "没有，面馆不仅没亏本反而生意越来越红火", "explanation_vi": "Hơn ba năm qua quán không hề thua lỗ mà còn ngày càng đông khách hơn."},
            {"q_cn": "最适合作为这篇文章核心关键词的一组词是：", "options": ["善意、尊严与爱心接力", "秘方、竞争与网红营销", "美食、旅游与历史古都", "节约、环保与拒绝浪费"], "answer": "善意、尊严与爱心接力", "explanation_vi": "Câu chuyện xoay quanh lòng thiện lương, cách bảo vệ tự trọng người khó khăn và sự tiếp nối lan tỏa tình người."}
        ]
    },
]

# --- Embedded: part_hsk5_read_c.py ---
# HSK 5 Deep Reading Passages Part C: 18 passages (H5R-038 .. H5R-055)

HSK5_READ_C = [
    {
        "id": "H5R-038", "topic": "Thiết kế chữ nổi cho người khiếm thị",
        "title_cn": "指尖上的无障碍城市",
        "passage": "对视力健全的人而言，独自坐地铁换乘、去药店买盒感冒药或是在公园看懂导览图，都是再普通不过的小事；但对视障人士来说，每一步却可能充满未知障碍。近年来，越来越多城市开始邀请视障代表亲身参与公共设施的验收与改进。在不少新建地铁站，盲道不再被共享单车或电线杆莫名截断，扶手栏杆起止处精细刻上了标明出口方向的盲文铭牌；一些制药企业也开始在外包装盒上印制凸起盲文和可扫码朗读的语音标签，方便视障患者独立辨认药名与服用剂量。一位常年独居的盲人按摩师动情地说，以前出门总怕麻烦别人，如今顺着连贯的盲道和清晰语音提示，自己也能从容去图书馆听书、去超市采购。一座城市真正的温度与现代感，不仅看摩天大楼有多高，更看它是否用心照亮了少数群体的出行之路。",
        "questions": [
            {"q_cn": "为了让无障碍设施更实用，许多城市采取了什么明智做法？", "options": ["完全照搬国外几十年前的设计图纸", "邀请视障人士亲身参与设施验收与改进", "在所有马路上铺设高亮度的彩色霓虹灯", "要求公交司机全程背负视障乘客上下车"], "answer": "邀请视障人士亲身参与设施验收与改进", "explanation_vi": "Mời chính đại diện người khiếm thị trực tiếp trải nghiệm nghiệm thu và góp ý cải tiến công trình công cộng."},
            {"q_cn": "制药企业为方便视障患者安全用药做了哪些贴心改动？", "options": ["把所有药片全部改成甜味水果糖", "在药盒上印制凸起盲文并加配扫码语音标签", "派药店员工每天免费送药上门并喂服", "把药品说明书字体缩小节省纸张"], "answer": "在药盒上印制凸起盲文并加配扫码语音标签", "explanation_vi": "Doanh nghiệp dược in chữ nổi Braille và nhãn mã QR đọc thành tiếng giúp bệnh nhân tự nhận diện tên thuốc và liều dùng."},
            {"q_cn": "无障碍环境改善给那位盲人按摩师带来了什么变化？", "options": ["他可以独立从容地坐车去听书和采购", "他的视力在治疗后完全恢复了正常", "他转行成为了地铁站的专业设计师", "他决定搬到人烟稀少的乡村居住"], "answer": "他可以独立从容地坐车去听书和采购", "explanation_vi": "Nhờ vạch dẫn đường liền mạch và chỉ dẫn giọng nói, anh tự tin một mình ra thư viện nghe sách và đi siêu thị."},
            {"q_cn": "作者在文章结尾想表达怎样的城市发展观？", "options": ["修建更多摩天大楼是衡量城市现代化的唯一标准", "真正有温度的现代城市应当细致关照少数群体需求", "视障人士应当尽量减少外出以保证安全", "语音标签技术只适用于大型医院内部"], "answer": "真正有温度的现代城市应当细致关照少数群体需求", "explanation_vi": "Câu chốt khẳng định thước đo văn minh đô thị nằm ở việc chăm chút chiếu sáng con đường cho nhóm yếu thế."}
        ]
    },
    {
        "id": "H5R-039", "topic": "Trồng cây bằng hạt ở trường học",
        "title_cn": "从一粒种子开始的生命课",
        "passage": "许多生长在大城市的孩子，顿顿吃着香喷喷的白米饭和新鲜番茄，却从未见过稻穗低垂的模样，甚至以为花生是长在树梢上的果实。为了弥补这份与自然脱节的遗憾，南方某小学把原本闲置的楼顶天台改造成了“空中农场”，按班级划分出三十块责任田。每到春天，同学们在科学老师和退休老农的指导下，自己翻土、播种、浇水、搭架子，每天课间趴在田埂旁认真观察嫩芽长高了几厘米，并把虫害与天气变化画进观察日记。秋天收获季节，孩子们亲手拔出沾满泥土的红薯和萝卜，交给学校食堂做成全班共享的丰收宴。校长说，当孩子亲自陪伴一粒种子熬过风吹日晒结出果实，他们不仅记住了植物生长规律，更懂得了粮食来之不易，餐盘里的剩饭剩菜自然少了一大半。",
        "questions": [
            {"q_cn": "这所小学改造楼顶“空中农场”是为了解决什么问题？", "options": ["学校食堂买不到足够的新鲜蔬菜", "弥补城市孩子缺乏自然认知与农耕体验的遗憾", "利用天台种植名贵花卉对外售卖创收", "让高年级学生代替保洁阿姨打扫楼顶"], "answer": "弥补城市孩子缺乏自然认知与农耕体验的遗憾", "explanation_vi": "Trẻ thành phố tách rời thiên nhiên, không biết cây lúa hay củ lạc mọc ra sao nên trường mở nông trại sân thượng."},
            {"q_cn": "同学们在“空中农场”里需要完成哪些实践活动？", "options": ["每天只负责站在阳台远远拍照打卡", "参与翻土播种浇水并记录植物生长观察日记", "使用大型拖拉机在楼顶收割小麦", "把种出的红薯全部运到校外农贸市场售卖"], "answer": "参与翻土播种浇水并记录植物生长观察日记", "explanation_vi": "Học sinh tự xới đất, gieo hạt, tưới nước, làm giàn và ghi nhật ký quan sát từng bước lớn lên của cây."},
            {"q_cn": "亲手种出庄稼后，学校食堂里出现了什么可喜现象？", "options": ["食堂从此不再需要采购任何荤菜", "孩子们体会到粮食不易，剩饭剩菜大幅减少", "所有孩子都只吃红薯不再吃米饭", "食堂把每顿午餐的价格提高了一倍"], "answer": "孩子们体会到粮食不易，剩饭剩菜大幅减少", "explanation_vi": "Trải qua công chăm bón mới thấy hạt lương thực quý giá, nhờ đó lượng cơm thừa canh cặn giảm hơn nửa."},
            {"q_cn": "最适合作为这篇短文标题的是：", "options": ["城市天台的丰收生命课", "如何在阳台上种植花生", "南方小学食堂的新菜单", "退休老农的晚年创业史"], "answer": "城市天台的丰收生命课", "explanation_vi": "Tiêu đề khái quát trọn vẹn không gian sân thượng, hoạt động gieo trồng và bài học về sự sống trân quý lương thực."}
        ]
    },
    {
        "id": "H5R-040", "topic": "Học cách làm chủ nhịp nói",
        "title_cn": "好演说家都懂得善用“停顿”",
        "passage": "许多人在公开汇报或面试发言时，因为内心紧张，语速会不自觉地越来越快，生怕中间哪怕冷场两秒钟就显得自己没准备好，结果一整段话说得密不透风，听众根本来不及消化重点。其实，真正富有感染力的演说家都非常擅长掌控“停顿的艺术”。当你刚刚抛出一组令人惊讶的数据，或者准备转折提出核心建议前，刻意停顿两到三秒，目光温和地扫视全场，奇妙的效果便会发生：原本略微走神的听众会立刻因为突然的安静抬起头来，期待你接下来的重磅内容。与此同时，这短短两秒的空白也给了演讲者从容换气、整理下句思路的缓冲，彻底替代了令人尴尬的“那个”“嗯”等口头禅。说话如同谱曲，有休止符衬托，主旋律才显得格外清晰动听。",
        "questions": [
            {"q_cn": "紧张的发言者容易陷入什么常见误区？", "options": ["每说三个字就停下来喝一口水", "语速过快密不透风，害怕出现短暂沉默", "声音太小导致前排听众完全听不见", "只顾着看天花板不看手里的讲稿"], "answer": "语速过快密不透风，害怕出现短暂沉默", "explanation_vi": "Do hồi hộp sợ im lặng, người nói thường nói dồn dập không nghỉ khiến khán giả không kịp tiếp thu."},
            {"q_cn": "在抛出关键数据后刻意停顿两三秒会产生什么效果？", "options": ["让台下听众以为演讲者忘记了台词", "吸引走神听众重新抬头聚焦即将到来的重点", "导致整场会议严重超时无法收尾", "让演讲者的紧张情绪成倍加剧"], "answer": "吸引走神听众重新抬头聚焦即将到来的重点", "explanation_vi": "Khoảng lặng đột ngột 2–3 giây kéo người nghe đang lơ đễnh ngẩng lên chờ đợi thông điệp quan trọng kế tiếp."},
            {"q_cn": "适当停顿对演讲者自身还有什么帮助？", "options": ["可以趁机拿出手机查看聊天消息", "帮助从容换气、理顺思路并减少多余口头禅", "让准备不足的讲稿看起来字数更多", "免去了赛前反复排练的麻烦"], "answer": "帮助从容换气、理顺思路并减少多余口头禅", "explanation_vi": "Khoảng trống ngắn giúp lấy hơi, sắp xếp câu sau và loại bỏ thói quen đệm từ thừa như 'ừm', 'cái đó'."},
            {"q_cn": "作者把演讲中的停顿比作音乐中的什么元素？", "options": ["响亮的鼓点", "恰到好处的休止符", "快速拨动的琴弦", "高亢的副歌高潮"], "answer": "恰到好处的休止符", "explanation_vi": "Câu cuối ví khoảng ngừng như dấu lặng trong bản nhạc làm giai điệu chính trở nên rõ nét và cuốn hút hơn."}
        ]
    },
    {
        "id": "H5R-041", "topic": "Sức mạnh của bản đồ thủ công",
        "title_cn": "手绘老街地图的年轻画师",
        "passage": "手机导航软件精准到每一米，可来重庆旅游的许多年轻人，却偏偏喜欢在文创店里花二十块钱买一张纸质手绘地图。绘制这批地图的是九零后本地插画师阿川。两年前，为了画出不同于冰冷电子屏幕的“有温度的城市指南”，他背着速写本走遍了山城一百多条爬坡上坎的老巷子，和修表匠、豆花摊老板、老茶客逐一攀谈，把连导航软件都标不出来的隐藏宝藏画进了图里：哪家巷尾小面的海椒最香、哪处石梯转角最适合傍晚拍落日江景、哪棵百年黄桷树下夏天最凉快。鲜活的水彩笔触配上手写趣味批注，不仅让外地游客按图索骥玩出了本地人的地道滋味，许多土生土长的市民买回家挂在墙上后，也感叹自己重新爱上了这座朝夕相处的家乡。科技给了我们最快的捷径，而人的用心却为城市留下了最动人的注脚。",
        "questions": [
            {"q_cn": "阿川绘制的手绘地图与手机导航软件相比独特之处在哪里？", "options": ["可以实时显示每条道路的汽车拥堵情况", "收录了充满市井人情味的隐秘小店与赏景角落", "纸张防水防火且可以免费无限领取", "覆盖了全中国所有城市的干线高速公路"], "answer": "收录了充满市井人情味的隐秘小店与赏景角落", "explanation_vi": "Bản đồ vẽ tay chứa những quán mì hẻm nhỏ, góc ngắm hoàng hôn và cây đa trăm tuổi mà phần mềm chỉ đường không thể ghi lại."},
            {"q_cn": "阿川为了完成这批手绘地图付出了怎样的努力？", "options": ["直接从网上下载航拍卫星图临摹加工", "亲自走遍百余条老巷并与当地老居民深入攀谈", "花高价请旅游局提供了全部内部文字稿", "坐在咖啡馆里凭童年模糊记忆画完"], "answer": "亲自走遍百余条老巷并与当地老居民深入攀谈", "explanation_vi": "Anh tự vác sổ ký họa đi khắp hơn 100 con hẻm dốc và trò chuyện cùng thợ sửa đồng hồ, chủ quán đậu hoa, khách trà."},
            {"q_cn": "本地市民看到阿川的手绘地图后有什么反应？", "options": ["认为他泄露了本地人的秘密很不高兴", "挂在家里欣赏并感叹重新爱上了熟悉的家乡", "指出地图上标注的方位全部都是错误的", "觉得价格太贵不值得花钱购买"], "answer": "挂在家里欣赏并感叹重新爱上了熟悉的家乡", "explanation_vi": "Nhiều người dân bản địa mua về treo tường và cảm thấy yêu thêm quê hương vốn quen thuộc hằng ngày."},
            {"q_cn": "文中“按图索骥”在语境中的意思是：", "options": ["照着地图上的线索顺利寻找心仪的好去处", "按照图纸修理老巷子里的旧房子", "死板地照搬规定不懂变通", "为了寻找一匹好马跑遍整个山区"], "answer": "照着地图上的线索顺利寻找心仪的好去处", "explanation_vi": "Trong ngữ cảnh bài, thành ngữ mang nghĩa tích cực là lần theo chỉ dẫn trên bản đồ vẽ tay để khám phá đúng chất địa phương."}
        ]
    },
    {
        "id": "H5R-042", "topic": "Chăm sóc sức khỏe lưng vai",
        "title_cn": "别让“低头族”姿势拖垮你的颈椎",
        "passage": "无论是拥挤的地铁车厢，还是下班回家的沙发上，随处可见低头紧盯手机屏幕的“低头族”。康复科医生用一组直观的力学数据为我们敲响了警钟：一个成年人的头部重量大约五公斤，当颈部保持直立平视时，颈椎只需轻松承受这五公斤负荷；可一旦向前低头达到四十五度角，颈椎肌肉与椎间盘承受的杠杆压力就会骤增至约二十二公斤，几乎相当于脖子上时刻挂着一袋沉重的大米。日复一日保持这种不良姿态，难怪越来越多二十多岁的年轻人早早出现肩颈僵硬、手指发麻甚至头晕耳鸣。保护颈椎其实不需要昂贵仪器，关键在于改变微习惯：看手机时有意识把手臂抬高到接近视线水平，电脑显示器下方垫高到与眼睛平齐，每隔四十五分钟起身做两组缓慢的后仰扩胸拉伸，把健康主动权重新握回自己手中。",
        "questions": [
            {"q_cn": "根据康复科医生的数据，低头四十五度时颈椎承受多大压力？", "options": ["大约五公斤", "大约十公斤", "大约二十二公斤", "超过五十公斤"], "answer": "大约二十二公斤", "explanation_vi": "Khi cúi đầu 45 độ, áp lực đòn bẩy lên đốt sống cổ tăng vọt lên khoảng 22 kg, ngang đeo bao gạo nặng trên cổ."},
            {"q_cn": "长期保持“低头族”姿势可能引发哪些健康问题？", "options": ["肩颈僵硬、手指发麻与头晕耳鸣", "味觉完全丧失且体重急剧增加", "脚踝扭伤与膝关节积水", "听力比同龄人变得更加敏锐"], "answer": "肩颈僵硬、手指发麻与头晕耳鸣", "explanation_vi": "Đoạn nêu rõ nhiều người trẻ ngoài 20 tuổi đã sớm bị cứng vai gáy, tê tay thậm chí chóng mặt ù tai."},
            {"q_cn": "关于保护颈椎的日常建议，以下哪项符合原文？", "options": ["必须每天花费数千元去专业医院做理疗", "抬高手机和电脑屏幕高度并定时起身拉伸", "从此彻底告别电脑改回手写所有工作报告", "睡觉时垫上三四个厚枕头把头部架高"], "answer": "抬高手机和电脑屏幕高度并定时起身拉伸", "explanation_vi": "Bài khuyên nâng tầm điện thoại/màn hình ngang mắt và đứng dậy ngửa cổ giãn ngực mỗi 45 phút."},
            {"q_cn": "作者在文章中使用“相当于脖子上挂着一袋重米”的比喻是为了：", "options": ["教大家如何用肩膀搬运大米更省力", "让读者直观感受到低头姿势给颈椎带来的沉重负荷", "说明买大米时应该选择小包装更轻便", "夸大低头看手机的危害吓唬年轻人"], "answer": "让读者直观感受到低头姿势给颈椎带来的沉重负荷", "explanation_vi": "Hình ảnh so sánh cụ thể giúp người đọc dễ hình dung áp lực nặng nề mà tư thế cúi đầu gây ra cho cổ."}
        ]
    },
    {
        "id": "H5R-043", "topic": "Trí tuệ giao thương chữ tín",
        "title_cn": "两分钱差价背后的百年老店",
        "passage": "清末江南有一家主营丝绸布匹的商号，掌柜姓沈，以童叟无欺闻名十里八乡。一年深秋，一名外地客商急着采购两百匹湖丝运往港口装船，付款匆忙间多算了二两银子。等账房先生傍晚核对总账发现这笔差错时，客商所乘的货船早已扬帆离岸。按理说区区二两银子在整笔大单中微不足道，账房先生劝掌柜不必折腾，等下次见面再抵扣便是。可沈掌柜当即摇头说：“万一客商日后不再来，或是路上查账误以为我店存心克扣，这块经营三十年的招牌就蒙尘了。”他连夜派伙计骑快马追出四十多里，赶在货船停泊水驿过夜前，亲手把多收的银子和一封诚恳致歉信交到客商手里。客商感动不已，不仅回程后将自家全部丝绸采购交给沈记，还把这段佳话传遍商会。一笔看似吃亏的连夜奔波，最终为老店换来了绵延百年的金字口碑。",
        "questions": [
            {"q_cn": "账房先生晚上对账时发现了什么问题？", "options": ["库房里的两百匹湖丝被雨水淋湿发霉", "外地客商付款匆忙时多给了二两银子", "伙计私自拿走了店里当日的全部营业款", "客商少付了货款却已经乘船逃跑"], "answer": "外地客商付款匆忙时多给了二两银子", "explanation_vi": "Kế toán đối chiếu sổ buổi tối phát hiện thương khách vội vàng đã trả dư 2 lạng bạc."},
            {"q_cn": "沈掌柜为什么不采纳账房先生“等下次再抵扣”的建议？", "options": ["怕账房先生自己忘记这笔账目", "担心客商不再回头或误以为商号故意克扣毁掉口碑", "因为二两银子刚好够买一匹新快马", "想要借机去四十里外的水驿考察新店址"], "answer": "担心客商不再回头或误以为商号故意克扣毁掉口碑", "explanation_vi": "Ông chủ Thẩm sợ khách không quay lại hoặc kiểm sổ tưởng tiệm cố tình bớt xén, làm hoen ố bảng hiệu 30 năm."},
            {"q_cn": "沈掌柜派人连夜退还银子带来了怎样的长远回报？", "options": ["客商把全部采购订单交给沈记并在商会传扬美名", "客商觉得多此一举从此不再与沈记合作", "水驿官府奖励给沈记免税十年的特权", "伙计因为连夜骑马累病导致商号停业"], "answer": "客商把全部采购订单交给沈记并在商会传扬美名", "explanation_vi": "Thương khách cảm động giao toàn bộ đơn lụa cho tiệm Thẩm và lan truyền câu chuyện khắp thương hội."},
            {"q_cn": "这则历史商业故事最核心的启示是什么？", "options": ["做生意必须时刻派人骑马跟踪客户", "在微小利益上坚守诚信往往能赢得长久大商机", "古代账房先生的算术水平普遍不高", "经营丝绸生意只要价格最低就能称霸市场"], "answer": "在微小利益上坚守诚信往往能赢得长久大商机", "explanation_vi": "Giữ chữ tín ngay từ khoản lợi nhỏ nhất tạo dựng uy tín vàng bền vững trăm năm."}
        ]
    },
    {
        "id": "H5R-044", "topic": "Hiệu ứng khu vườn cộng đồng",
        "title_cn": "钢筋水泥间的“共享菜园”",
        "passage": "住在大型高层小区里，许多邻居同乘一部电梯好几年却依然互不相识，回到家关上防盗门便是各自孤岛。为了打破这份城市冷漠，上海某社区把物业角落一块长满杂草的三百平米荒地清理出来，改造成居民共同打理的“一米共享菜园”。物业只负责接通水源和划出木框田块，具体种什么菜、怎么轮流浇水除草，全部由报名认领的家庭自发商议。令人欣喜的是，小小的菜园很快成了全小区最有粘性的社交枢纽：退休的张伯伯成了技术顾问，手把手教年轻白领辨认番茄侧芽；周末孩子们凑在一起给向日葵授粉、追蝴蝶；成熟季节，大家把亲手种出的小青菜、紫茄子分装送给楼里的独居老人。一铲土、一瓢水，不仅让荒地结出了鲜嫩蔬果，更在现代社区里重新种出了久违的邻里温情。",
        "questions": [
            {"q_cn": "这个小区修建“一米共享菜园”的初衷是什么？", "options": ["为了给物业公司增加额外的停车收费", "打破高层住宅邻里冷漠、增进居民互动温情", "解决小区周边没有生鲜超市的购物难题", "满足开发商美化售楼处外观的广告要求"], "answer": "打破高层住宅邻里冷漠、增进居民互动温情", "explanation_vi": "Khu chung cư biến bãi đất hoang thành vườn rau chung để xóa sự lạnh nhạt giữa hàng xóm tầng cao."},
            {"q_cn": "在这片共享菜园的日常维护中，物业和居民是如何分工的？", "options": ["物业包办种植采摘，居民只需花钱买菜", "物业负责水源与划地，居民家庭自发协商打理", "居民出钱聘请专业农场公司全权托管", "只允许退休老人下地干活，年轻人负责拍照"], "answer": "物业负责水源与划地，居民家庭自发协商打理", "explanation_vi": "Ban quản lý chỉ kéo nước và chia ô gỗ, còn việc chọn giống và chăm tưới do các gia đình tự bàn bạc phân công."},
            {"q_cn": "菜园成熟收获后，居民们做了一件什么暖心事？", "options": ["把所有蔬菜高价卖给小区门口的餐馆", "将亲手种出的新鲜蔬果分享给楼里的独居老人", "举行比赛评选谁种出的蔬菜最重", "用收获的青菜在物业大厅摆成装饰墙"], "answer": "将亲手种出的新鲜蔬果分享给楼里的独居老人", "explanation_vi": "Mùa thu hoạch, cư dân chia rau cải cà tím tươi mang biếu các cụ già sống một mình trong tòa nhà."},
            {"q_cn": "作者在结尾用“重新种出了久违的邻里温情”表达了什么？", "options": ["菜园最大的收获是重塑了温暖紧密的社区人际联结", "城市里只有种菜才能买到放心的有机蔬菜", "高层小区应该把所有草坪全部挖掉改种庄稼", "年轻白领的种菜技术已经远远超过了老农"], "answer": "菜园最大的收获是重塑了温暖紧密的社区人际联结", "explanation_vi": "Giá trị lớn nhất không chỉ là rau quả mà là sự kết nối xóm giềng ấm áp giữa đô thị bê tông."}
        ]
    },
    {
        "id": "H5R-045", "topic": "Lý do không nên đa nhiệm cùng lúc",
        "title_cn": "“一心多用”其实是效率陷阱",
        "passage": "现代办公环境中，不少人引以为傲的一项本领是“多线程操作”：一边开着线上会议，一边在后台回复微信群消息，顺手还改着一份财务演示稿。乍一看似乎单位时间内同时推进了三件事，可认知神经科学家的实验却彻底戳破了这个错觉。人类大脑的前额叶并不能真正像电脑多核处理器那样并行处理两项复杂思考，所谓的“一心多用”，本质上是大脑在几个任务间高速频繁地来回切换。每一次切换都会产生不可忽视的“注意力残留”，大脑需要耗费额外能量重新找回刚才的思路上下文。数据显示，频繁切屏处理多任务的人，完成同样工作量所花的总时间反而比逐项专注完成多出近四成，出错率更是翻了一番。放下贪多求快的执念，一次只专注做好眼前一件事，看似慢半拍，实则是通向高质量产出的最快路径。",
        "questions": [
            {"q_cn": "认知科学家认为所谓的“一心多用”在大脑中究竟是如何运作的？", "options": ["大脑像多核电脑一样真正同步并行运算", "大脑在不同任务之间高速频繁切换并产生切换损耗", "左脑和右脑各自独立负责互不干扰的工作", "只要经过两周训练就能彻底消除切换消耗"], "answer": "大脑在不同任务之间高速频繁切换并产生切换损耗", "explanation_vi": "Vỏ não trước trán không xử lý song song thực sự mà chuyển đổi liên tục giữa các tác vụ, sinh ra 'dư lượng chú ý'."},
            {"q_cn": "根据实验数据，频繁多任务切换会导致什么实际后果？", "options": ["总耗时减少一半且创意得分飙升", "总耗时增加近四成，同时出错率翻倍", "工作速度变快但字体美观度下降", "几乎与单任务专注没有任何效率差别"], "answer": "总耗时增加近四成，同时出错率翻倍", "explanation_vi": "Số liệu thực nghiệm chỉ rõ đa nhiệm làm tổng thời gian tăng gần 40% và tỷ lệ sai sót tăng gấp đôi."},
            {"q_cn": "文中“注意力残留”最可能指的是什么现象？", "options": ["下班后依然忘不掉白天的美味午餐", "切到新任务时，大脑思绪仍部分滞留在前一项任务上", "过度专注导致完全听不见同事的呼喊", "连续开会八小时后眼睛里留下的残影"], "answer": "切到新任务时，大脑思绪仍部分滞留在前一项任务上", "explanation_vi": "Khi chuyển việc, một phần tâm trí vẫn còn vướng lại ở việc cũ khiến não tốn sức nạp lại ngữ cảnh."},
            {"q_cn": "作者在结尾给出的高效工作建议是：", "options": ["同时打开十个聊天窗口确保秒回消息", "克制贪多冲动，一次只专注完成眼前一件事", "彻底拒绝参加任何线上视频会议", "每隔两分钟切换一次任务保持新鲜感"], "answer": "克制贪多冲动，一次只专注完成眼前一件事", "explanation_vi": "Làm trọn từng việc một tưởng chậm mà lại là con đường nhanh nhất đạt chất lượng cao."}
        ]
    },
    {
        "id": "H5R-046", "topic": "Trạm sửa xe đạp cho người giao hàng",
        "title_cn": "街角亮起“骑士驿站”",
        "passage": "盛夏正午烈日当头，或者寒冬细雨刺骨，穿梭在大街小巷的外卖骑手和快递员依然步履不停，为千家万户送去热饭与包裹。过去，他们在订单间隙想找个地方歇歇脚、给手机充会儿电或者喝口热水，往往只能蹲在商场门口的台阶上凑合。近两年，越来越多城市依托银行网点、社区党群中心和连锁便利店，在街头巷尾建起了数以万计的“爱心骑士驿站”。推开贴着醒目标识的玻璃门，空调、微波炉、免费饮水机、应急医药箱和电动车简易充气打气筒一应俱全。一位跑了四年外卖的王师傅笑着说，以前午高峰忙完常吃凉透的盒饭，如今花十分钟进驿站把饭热一热、吹会儿空调充格电，感觉自己被这座城市真正放在了心上。小小的十几平米空间，传递出对每一位平凡劳动者最实在的尊重与善意。",
        "questions": [
            {"q_cn": "过去外卖骑手和快递员在工作间隙主要面临什么不便？", "options": ["找不到地方停放大型货运卡车", "缺乏能遮风挡雨、喝热水充电和休息的场所", "手机流量费用太高经常无法接单", "城市里几乎没有二十四小时便利店"], "answer": "缺乏能遮风挡雨、喝热水充电和休息的场所", "explanation_vi": "Trước đây giữa các đơn hàng họ thường phải ngồi tạm bậc thềm, thiếu chỗ tránh nắng mưa, sạc pin hay uống nước nóng."},
            {"q_cn": "“爱心骑士驿站”通常是依托哪些现有场所建立起来的？", "options": ["市郊大型工业仓库和物流机场", "银行网点、社区中心和连锁便利店", "高校图书馆和博物馆展览大厅", "高档星级酒店的顶层贵宾休息室"], "answer": "银行网点、社区中心和连锁便利店", "explanation_vi": "Các trạm nghỉ tận dụng ngay phòng giao dịch ngân hàng, trung tâm cộng đồng và cửa hàng tiện lợi sẵn có."},
            {"q_cn": "王师傅在驿站里最暖心的日常体验是什么？", "options": ["可以用微波炉热饭、吹空调并给手机充电", "每天能免费领取一份高档海鲜午餐", "可以在驿站里免费办理低息购房贷款", "驿站工作人员会帮他代送下午的订单"], "answer": "可以用微波炉热饭、吹空调并给手机充电", "explanation_vi": "Chú Vương không còn phải ăn cơm nguội mà có thể hâm nóng cơm, ngồi điều hòa và sạc pin 10 phút."},
            {"q_cn": "这篇文章最核心的情感基调是：", "options": ["对城市关爱平凡劳动者的温暖赞美", "对外卖行业送餐速度过慢的批评", "对便利店经营成本上升的担忧", "对现代城市极端天气频发的恐惧"], "answer": "对城市关爱平凡劳动者的温暖赞美", "explanation_vi": "Toàn bài toát lên sự ấm áp tôn trọng dành cho những người lao động bình dị giữa thành phố."}
        ]
    },
    {
        "id": "H5R-047", "topic": "Trí tuệ chọn quả ngon",
        "title_cn": "果农教你识破水果挑选误区",
        "passage": "在超市水果区挑苹果、橙子和西瓜时，许多人习惯凭直觉遵循“越大越红就越甜”的标准，可买回家切开一尝，却常常发现个头硕大的果子反而水分寡淡、毫无香气。在山东种了二十多年果园的赵师傅笑着揭秘：不少品种的水果其实中等个头风味最浓郁，过大往往是后期雨水偏多或过度催熟导致果肉纤维变粗、糖分被稀释。挑选苹果时，与其盯着通体漆红的着色，不如轻闻果蒂处是否有自然清香、看表皮是否带有细密条纹；挑柑橘则要选果皮油胞细腻、掂在手里沉甸甸的；至于西瓜，瓜蒂略微干枯卷曲、敲起来声音沉闷浑厚如拍胸口，通常才是熟度刚好的沙瓤好瓜。掌握这些源自田间地头的实用经验，不仅能让你每次都能挑到清甜多汁的时令佳果，更能读懂大自然孕育美味的真实规律。",
        "questions": [
            {"q_cn": "赵师傅认为为什么过大的水果有时反而吃起来不甜？", "options": ["果皮太厚挡住了太阳照射", "可能因后期雨水多或过度催熟导致糖分被稀释", "大个头水果通常采摘得比小水果晚半年", "超市冷库把大水果里的糖分冻没了"], "answer": "可能因后期雨水多或过度催熟导致糖分被稀释", "explanation_vi": "Quả quá to thường do cuối vụ mưa nhiều hoặc ép chín làm thớ thịt thô và độ ngọt bị pha loãng."},
            {"q_cn": "根据赵师傅的经验，挑选美味柑橘应该注意什么？", "options": ["果皮越粗糙厚重越好", "果皮油胞细腻且拿在手里沉甸甸的", "颜色完全发青未成熟的最甜", "体积越大分量越轻的品质越佳"], "answer": "果皮油胞细腻且拿在手里沉甸甸的", "explanation_vi": "Chọn cam quýt có tuyến dầu trên vỏ mịn màng và cầm chắc nặng tay."},
            {"q_cn": "熟度刚好的西瓜敲起来通常是什么声音？", "options": ["清脆尖锐像敲击玻璃杯", "沉闷浑厚类似轻拍胸口的声音", "完全听不到任何回响声", "像摇晃沙瓶一样沙沙作响"], "answer": "沉闷浑厚类似轻拍胸口的声音", "explanation_vi": "Dưa hấu chín ngon cuống hơi khô xoăn, gõ nghe trầm đục như vỗ ngực."},
            {"q_cn": "这篇短文属于什么类型的文章？", "options": ["生活实用科普短文", "水果电商广告软文", "农业经济统计年报", "童话寓言故事"], "answer": "生活实用科普短文", "explanation_vi": "Bài cung cấp kiến thức chọn trái cây thực tế từ kinh nghiệm nhà vườn rất hữu ích cho đời sống."}
        ]
    },
    {
        "id": "H5R-048", "topic": "Trào lưu học lại chữ Hán viết tay",
        "title_cn": "提笔忘字时代的“练字热”",
        "passage": "前阵子填一份纸质入职登记表，白领小周写到“尴尬”和“打喷嚏”几个常用词时，握着钢笔愣在原地半天，脑子里明明知道怎么读，手却怎么也想不起具体笔画，最后只好尴尬地掏出手机用拼音打出来照着抄。这种“提笔忘字”的窘境，几乎成了键盘与触屏时代许多年轻人的共同写照。有趣的是，正因为日常书写机会越来越稀缺，近两年网上晒手写钢笔字、打卡每日临摹十分钟的社群却意外火了起来。许多上班族下班后铺开一张方格纸，伴着轻音乐一笔一画练上两页硬笔字，不仅为了找回久违的汉字书写流畅感，更发现专注控笔的十几分钟能奇迹般地抚平一天的焦虑浮躁。写一手干净端正的字，既是对千年汉字文化的温柔致敬，也是快时代里留给自己的片刻精神按摩。",
        "questions": [
            {"q_cn": "小周在填写纸质登记表时遇到了什么尴尬情况？", "options": ["忘记带黑色签字笔只好向陌生人借", "对日常常用汉字突然提笔忘字，得查手机照抄", "把自己的出生日期和家庭住址写反了", "表格纸张太薄不小心被钢笔尖划破"], "answer": "对日常常用汉字突然提笔忘字，得查手机照抄", "explanation_vi": "Tiểu Chu nhớ cách đọc nhưng quên nét viết các từ quen thuộc nên phải mở điện thoại gõ phiên âm chép theo."},
            {"q_cn": "年轻人下班后热衷在社群里打卡练字的原因不包括：", "options": ["改善提笔忘字现象找回书写流畅感", "专注控笔的过程能抚平白天的浮躁焦虑", "对传统汉字文化怀有亲切感与敬意", "公司规定必须通过书法十级才能加薪"], "answer": "公司规定必须通过书法十级才能加薪", "explanation_vi": "Công ty không hề yêu cầu chứng chỉ thư pháp để tăng lương; người trẻ luyện chữ để đỡ quên chữ và thư giãn tâm trí."},
            {"q_cn": "作者为什么把每天练字十几分钟称作“精神按摩”？", "options": ["因为练字时必须同时请按摩师按揉肩膀", "专注书写能舒缓焦虑让紧绷的神经安静放松", "因为社群打卡每天会赠送免费按摩券", "写硬笔字主要锻炼的是腿部和腰部肌肉"], "answer": "专注书写能舒缓焦虑让紧绷的神经安静放松", "explanation_vi": "Sự tập trung điều khiển nét bút giúp xoa dịu lo âu nôn nóng sau ngày làm việc căng thẳng."},
            {"q_cn": "这篇文章主要反映了什么社会文化现象？", "options": ["纸质表格即将完全取代电子输入法", "数字化时代中年轻人通过手写练字寻回文化连接与宁静", "现代汉字笔画过于复杂应当全部简化", "钢笔制造业因销量暴跌已全面停产"], "answer": "数字化时代中年轻人通过手写练字寻回文化连接与宁静", "explanation_vi": "Bài phản ánh nghịch lý thú vị: giữa thời gõ phím quên chữ, phong trào luyện viết tay lại nở rộ như liệu pháp tinh thần."}
        ]
    },
    {
        "id": "H5R-049", "topic": "Hiệu ứng giải tỏa nhờ nói ra lo lắng",
        "title_cn": "把担忧说出口，阴影就小了一半",
        "passage": "人在面对重大考试、重要汇报或者未知变动时，心里常常像压了一块沉甸甸的大石头，越是独自在夜里反复琢磨“万一搞砸了怎么办”，那股恐惧就越像滚雪球一样膨胀。心理咨询领域常采用一种名为“最坏情境具象化”的减压练习：与其任由模糊的焦虑在脑海里胡乱蔓延，不如找一位信赖的朋友聊一聊，或者拿笔把最害怕发生的后果坦诚写下来，并顺手列出对应的补救措施。你会惊讶地发现，许多把你吓得彻夜难眠的“灾难”，一旦被白纸黑字清晰摊开在阳光下，其实并没有想象中那样不可挽回——即便真的出现失误，也完全有第二步、第三步的弥补空间。模糊与沉默是恐惧最好的温床，而诚实面对、理性拆解，正是驱散心理阴影最有效的阳光。",
        "questions": [
            {"q_cn": "独自反复琢磨“万一搞砸了怎么办”通常会带来什么结果？", "options": ["能立刻找到十全十美的应急预案", "让模糊的恐惧像滚雪球一样越变越大", "有助于在深夜快速进入深度睡眠", "让原本困难的任务瞬间变得轻松简单"], "answer": "让模糊的恐惧像滚雪球一样越变越大", "explanation_vi": "Suy diễn một mình trong im lặng khiến nỗi sợ mơ hồ phình to như quả cầu tuyết."},
            {"q_cn": "“最坏情境具象化”练习的具体步骤是什么？", "options": ["强迫自己绝对不去想任何失败的可能", "把最怕的后果说或写出来并列出对应补救方案", "干脆提前放弃任务以彻底避免失败", "把所有烦恼藏在心里绝不告诉任何朋友"], "answer": "把最怕的后果说或写出来并列出对应补救方案", "explanation_vi": "Nói ra với bạn tin cậy hoặc viết rõ hậu quả xấu nhất kèm biện pháp khắc phục tương ứng."},
            {"q_cn": "把担忧摊开写下来后，人为什么通常会感到轻松许多？", "options": ["因为写完之后朋友会替你完成这项任务", "发现所谓“灾难”其实并非不可挽回且有退路可补救", "写字本身需要消耗大量体力让人很快犯困", "纸上的字迹会神奇地自动消失"], "answer": "发现所谓“灾难”其实并非不可挽回且有退路可补救", "explanation_vi": "Khi phơi bày rõ ràng, ta nhận ra hậu quả thực tế không đến mức không cứu vãn được và luôn có phương án dự phòng."},
            {"q_cn": "文章最后一句话最核心的观点是：", "options": ["遇到压力时应保持沉默独自承受", "直面问题并理性拆解能有效化解内心恐惧", "阳光照射时间长短直接决定考试成败", "情绪焦虑的人不适合参加重要工作汇报"], "answer": "直面问题并理性拆解能有效化解内心恐惧", "explanation_vi": "Sự mơ hồ im lặng nuôi dưỡng nỗi sợ; đối diện trung thực và phân rã lý trí mới xua tan bóng tối tâm lý."}
        ]
    },
    {
        "id": "H5R-050", "topic": "Trạm sửa đồng hồ cơ cổ điển",
        "title_cn": "放大镜下的精密世界",
        "passage": "在电子表和智能手表只需轻轻一抬腕就能同步卫星时间的今天，闹市老商场二楼拐角那间只有六平米的手工修表店显得有些格格不入。六十五岁的钟表匠林伯每天戴着单眼放大镜，在台灯下用比绣花针还细的镊子，小心翼翼地拆解、清洗并校准一枚枚停摆的机械老表。机芯里藏着上百个如米粒般微小的齿轮和游丝，哪怕沾上一粒肉眼难辨的灰尘，走时就会出现偏差。林伯常说，现在送来修老表的人，十有八九不是为了看时间——那是父亲结婚时戴过的上海牌旧表，或是外公留给孙女的毕业纪念物。每当那根沉睡多年的秒针重新发出清脆规律的“滴答”声，顾客眼眶泛红的瞬间，林伯就觉得自己修复的绝不仅是一台冰冷机器，而是一段跨越几代人的珍贵时光。",
        "questions": [
            {"q_cn": "为什么修理机械老表需要极高的专注度与精细手艺？", "options": ["因为店面空间只有六平米转身非常困难", "机芯零件微小精密，一粒微尘都可能影响走时", "老表的电池早已停产需要手工重新焊接", "顾客要求必须在十分钟内全部修好交货"], "answer": "机芯零件微小精密，一粒微尘都可能影响走时", "explanation_vi": "Bộ máy cơ gồm hàng trăm bánh răng và dây tóc nhỏ như hạt gạo, dính một hạt bụi cũng lệch giờ."},
            {"q_cn": "如今顾客把停摆老表送到林伯这里修理的主要原因是什么？", "options": ["机械老表比智能手表走时更加精准", "老表承载着长辈留下的珍贵家族情感记忆", "修一块老表的费用比买电子表便宜得多", "想把修好的老表立刻高价转卖给古董商"], "answer": "老表承载着长辈留下的珍贵家族情感记忆", "explanation_vi": "Phần lớn khách sửa không phải để xem giờ mà vì đó là kỷ vật đám cưới của cha hay quà tốt nghiệp ông ngoại để lại."},
            {"q_cn": "林伯工作中最有成就感的时刻是什么？", "options": ["店里每天排起长队收入翻倍", "老表重响“滴答”声、顾客感动眼眶泛红之时", "收到智能手表厂商发来的高薪聘请函", "用现代机器彻底取代了手工拆解步骤"], "answer": "老表重响“滴答”声、顾客感动眼眶泛红之时", "explanation_vi": "Khoảnh khắc kim giây chạy lại đều đặn khiến khách xúc động làm bác Lâm thấy mình đang phục hồi ký ức thời gian."},
            {"q_cn": "从文章可以看出，林伯是一位怎样的手艺人？", "options": ["古板保守、排斥任何新科技", "技艺精湛、细心专注且珍视人情温度", "为了赚钱只接昂贵名表的维修订单", "因为年纪太大已经准备立刻关店退休"], "answer": "技艺精湛、细心专注且珍视人情温度", "explanation_vi": "Bác Lâm vừa có tay nghề tinh xảo tỉ mỉ vừa trân trọng giá trị tình cảm gửi gắm trong từng chiếc đồng hồ cũ."}
        ]
    },
    {
        "id": "H5R-051", "topic": "Âm thanh của sách giáo khoa tương tác",
        "title_cn": "让博物馆文物“开口讲故事”",
        "passage": "过去走进历史博物馆，很多观众对着展柜里庄严静默的青铜鼎和唐三彩，看一眼简短的年代铭牌便匆匆走向下一站，走完一圈下来除了觉得“东西很老、很贵重”，真正记住的历史知识寥寥无几。为了拉近文物与大众的心理距离，近年来国内多家知名博物馆纷纷推出创意十足的数字互动导览：戴上轻便的增强现实眼镜，静止的古代画卷立刻在眼前动了起来，画中船夫划桨吆喝、集市商贩热情招徕，仿佛一步跨回千年前的繁华街景；扫描展品旁的二维码，还能听见配音演员以文物第一人称视角娓娓道来它的前世今生，语气幽默风趣。数据统计显示，引入趣味互动体验后，观众在每件重点文物前的平均驻足时间比过去延长了近三倍，历史不再是课本上枯燥的背诵考点，而成了可看、可听、可共情的鲜活记忆。",
        "questions": [
            {"q_cn": "过去观众参观博物馆容易走马观花的原因是什么？", "options": ["博物馆每天开放时间不足两小时", "静默展品配合简短铭牌难以引发深度共鸣", "展厅内严禁任何游客靠近展柜观看", "博物馆展品全部都是现代复制品"], "answer": "静默展品配合简短铭牌难以引发深度共鸣", "explanation_vi": "Hiện vật tĩnh lặng cùng biển chú thích niên đại ngắn ngủi khiến khách xem lướt qua và khó nhớ sâu."},
            {"q_cn": "增强现实眼镜为参观古代画卷带来了什么奇妙体验？", "options": ["自动把画卷翻译成二十种外国语言", "让静止画中人物与繁华市井景象活灵活现动起来", "直接测量出画作在拍卖市场上的价格", "替观众自动拍摄并精修高颜值人像照片"], "answer": "让静止画中人物与繁华市井景象活灵活现动起来", "explanation_vi": "Kính AR làm bức họa cổ chuyển động sống động như người lái đò chèo thuyền, phố chợ xưa rao hàng."},
            {"q_cn": "扫码收听的语音导览有什么创新特点？", "options": ["用第一人称幽默视角由文物“自己”讲述身世", "由博物馆馆长朗读枯燥的考古学术论文", "每段语音长达两个小时内容极其深奥", "必须答对十道历史题才能解锁下一段"], "answer": "用第一人称幽默视角由文物“自己”讲述身世", "explanation_vi": "Diễn viên lồng tiếng nhập vai ngôi thứ nhất của chính hiện vật kể chuyện đời mình bằng giọng hóm hỉnh."},
            {"q_cn": "数字互动体验取得了什么可量化的显著成效？", "options": ["博物馆门票价格上涨了三倍", "观众在重点文物前的平均停留时间延长近三倍", "博物馆彻底裁撤了全部人工讲解员", "每天接待的游客数量减少了一半"], "answer": "观众在重点文物前的平均停留时间延长近三倍", "explanation_vi": "Thống kê cho thấy thời gian khách dừng chân trước mỗi bảo vật trọng điểm tăng gần gấp ba lần."}
        ]
    },
    {
        "id": "H5R-052", "topic": "Lợi ích của việc viết nhật ký biết ơn",
        "title_cn": "睡前五分钟的“好事日记”",
        "passage": "人类的大脑在漫长进化过程中形成了一种“负面偏好”——为了躲避猛兽和危机，我们对危险、失败和批评的记忆往往比对赞美和顺境深刻得多。放到现代和平社会里，这种本能却常让我们在一天结束时，只记得被客户否决的方案或错过的一班地铁，却忘了清晨灿烂的阳光和同事分享的那杯热奶茶。为了给大脑做一次温和的“情绪纠偏”，心理学者推荐坚持写“好事日记”：每晚睡前花五分钟，在床头本子里写下当天发生的任意三件开心小事，并简短写一句为什么会发生这件事。别小看这个简单的动作，持续写上一个月后，许多人会发现自己白天的观察力悄悄变了——为了晚上有素材可写，大脑会主动在平淡日常里搜寻闪光细节。生活或许并没有突然变得十全十美，但学会发现光亮的人，总能把日子过得更有滋味。",
        "questions": [
            {"q_cn": "文中提到的“负面偏好”最初是怎么形成的？", "options": ["现代社交软件算法故意推送坏消息", "远古人类为躲避危险与猛兽演化出的生存本能", "学校老师平时批评多于表扬造成的", "工作压力大导致大脑记忆区彻底损坏"], "answer": "远古人类为躲避危险与猛兽演化出的生存本能", "explanation_vi": "Thiên kiến tiêu cực vốn hình thành trong quá trình tiến hóa để tổ tiên cảnh giác thú dữ và hiểm nguy."},
            {"q_cn": "坚持写“好事日记”的具体做法是什么？", "options": ["每晚花两小时详细分析白天的所有工作失误", "睡前花五分钟记录当天三件开心小事及原因", "只在升职加薪或中大奖时才动笔记录", "把所有烦恼写下来然后撕掉扔进垃圾桶"], "answer": "睡前花五分钟记录当天三件开心小事及原因", "explanation_vi": "Mỗi tối trước khi ngủ dành 5 phút ghi 3 chuyện vui nhỏ trong ngày kèm lý do ngắn gọn."},
            {"q_cn": "坚持写一个月后，大脑会发生什么微妙的积极转变？", "options": ["彻底忘记工作中的任何难题和截止日期", "白天会主动留心并捕捉日常生活中闪光的小美好", "夜间不再需要睡眠就能保持精力充沛", "看问题变得盲目乐观从不考虑潜在风险"], "answer": "白天会主动留心并捕捉日常生活中闪光的小美好", "explanation_vi": "Để tối có chất liệu viết, ban ngày não chủ động quan sát và tìm kiếm những chi tiết tích cực bình dị."},
            {"q_cn": "这篇短文最核心的主旨是：", "options": ["人类天生悲观无法通过练习改善情绪", "通过记录日常小确幸可训练大脑感知生活美好", "晚上喝热奶茶比写日记更能改善睡眠", "工作顺利是获得幸福感的唯一途径"], "answer": "通过记录日常小确幸可训练大脑感知生活美好", "explanation_vi": "Nhật ký điều tốt lành là phương pháp nhẹ nhàng rèn luyện não bộ cân bằng lại thiên kiến tiêu cực và cảm nhận niềm vui sống."}
        ]
    },
    {
        "id": "H5R-053", "topic": "Thiết kế sản phẩm cho người thuận tay trái",
        "title_cn": "被忽略的“左手世界”",
        "passage": "在人类群体中，大约有十分之一是天生习惯用左手的左撇子。可环顾我们的日常生活，几乎所有物品都默认按照右手使用习惯设计：普通剪刀用左手握持时刀刃会微微撑开，怎么剪都歪歪扭扭；带倾倒口的汤勺和量杯刻度全朝向右侧；连笔记本电脑的常用接口和阶梯教室的折叠写字板，也大多固执地装在右边。许多左撇子从小为了适应这个“右手世界”，不得不别扭地扭转手腕，甚至被长辈硬生生纠正改用右手，吃过不少隐形苦头。令人欣慰的是，随着人性化设计理念日益普及，如今越来越多文具厂和厨具品牌开始推出对称双面汤勺、左手专用剪刀和可自由切换左右手布局的软件界面。关注这十分之一群体的细微体验，体现的不仅是商业市场的细分眼光，更是一个包容社会对个体差异的温柔体贴。",
        "questions": [
            {"q_cn": "根据文章，左撇子在日常生活中使用普通物品时面临哪些困扰？", "options": ["剪刀剪不齐、汤勺倒口朝右、教室写字板装在右边", "完全无法学会骑自行车和游泳", "阅读中文书籍时看不懂从左往右的排版", "手机屏幕无法感应左手手指的触控"], "answer": "剪刀剪不齐、汤勺倒口朝右、教室写字板装在右边", "explanation_vi": "Kéo thường cắt bị lệch, muôi canh và vạch cốc đong quay sang phải, bàn gấp giảng đường gắn bên phải."},
            {"q_cn": "大约有多大比例的人群天生习惯使用左手？", "options": ["不到百分之一", "大约十分之一", "接近一半", "超过百分之七十"], "answer": "大约十分之一", "explanation_vi": "Câu đầu nêu rõ khoảng 1/10 dân số thuận tay trái bẩm sinh."},
            {"q_cn": "近年来产品设计领域出现了哪些贴心改进？", "options": ["要求所有左撇子儿童上学前必须改用右手", "推出对称汤勺、左手专用剪刀和可切换界面布局", "全面停产右手剪刀改由左手剪刀垄断", "把所有阶梯教室的桌椅全部拆除"], "answer": "推出对称汤勺、左手专用剪刀和可切换界面布局", "explanation_vi": "Các hãng văn phòng phẩm, đồ bếp và phần mềm tung ra thiết kế đối xứng, kéo tay trái và giao diện tùy chỉnh trái-phải."},
            {"q_cn": "作者认为关注左撇子群体的使用体验有什么深层意义？", "options": ["只是一种短期博眼球的促销噱头", "既具市场眼光更彰显社会对个体差异的包容体贴", "证明左撇子比右撇子拥有更高的智商", "意味着今后所有商品成本都将大幅上升"], "answer": "既具市场眼光更彰显社会对个体差异的包容体贴", "explanation_vi": "Câu cuối khẳng định đây vừa là tầm nhìn thị trường vừa là sự bao dung tinh tế trước khác biệt cá nhân."}
        ]
    },
    {
        "id": "H5R-054", "topic": "Trạm giao lưu sách cũ qua bưu điện",
        "title_cn": "随书漂流的陌生人书签",
        "passage": "前年搬家整理书房时，我决定把书架上读过的二十多本散文和推理小说挂到二手书流转平台上转让。起初我只是想腾出空间、顺便回收一点买新书的预算，没想到随后收到的一条买家留言让我爱上了二手书独特的浪漫——那位远在哈尔滨的读者告诉我，她在书页间发现了一张我多年前夹在里面的银杏叶书签，以及几行淡淡的铅笔批注，感觉就像和素未谋面的同好隔空进行了一场跨城对话。受到启发后，后来我每次从平台买回二手书，都会先满怀期待地翻一翻扉页：有的书里留着前任主人盖下的精致藏书章，有的附着一张写有“祝下一位读者旅途愉快”的便利贴。电子书固然干净统一，但纸质二手书承载着时间痕迹与陌生人的善意接力，让一本好书在流转中生长出了双倍的生命力。",
        "questions": [
            {"q_cn": "作者最初把旧书挂到二手书平台的目的是什么？", "options": ["收集全国各地陌生人的精美书签", "搬家腾出书房空间并回收一点购书预算", "开办一家盈利丰厚的连锁二手书店", "结交哈尔滨当地的推理小说作家"], "answer": "搬家腾出书房空间并回收一点购书预算", "explanation_vi": "Ban đầu khi chuyển nhà tác giả chỉ muốn dọn chỗ trống và thu hồi chút tiền mua sách mới."},
            {"q_cn": "哈尔滨那位买家的什么留言触动了作者？", "options": ["抱怨书页里有铅笔批注要求全额退款", "发现了银杏叶书签与批注，仿佛与同好隔空对话", "表示自己恰好住在作者以前的小区楼下", "提出愿意出十倍高价收购作者其余藏书"], "answer": "发现了银杏叶书签与批注，仿佛与同好隔空对话", "explanation_vi": "Người mua ở Cáp Nhĩ Tân tìm thấy chiếc lá ngân hạnh ép khô và ghi chú bút chì, thấy như trò chuyện cùng tri kỷ từ xa."},
            {"q_cn": "与电子书相比，作者认为纸质二手书特有的魅力在于：", "options": ["价格永远免费且绝不会占家里空间", "承载着时间印记与陌生读者之间的温暖接力", "字体可以随意放大缩小保护视力", "一本书可以同时让一万个人在线阅读"], "answer": "承载着时间印记与陌生读者之间的温暖接力", "explanation_vi": "Sách giấy cũ mang dấu vết thời gian, con dấu tàng thư và lời chúc thiện ý truyền tay giữa những người xa lạ."},
            {"q_cn": "这段文字最恰当的感情色彩是：", "options": ["温暖细腻且充满书香诗意", "犀利批判二手平台管理混乱", "悲伤惋惜纸质书即将灭绝", "客观冰冷的行业数据报告"], "answer": "温暖细腻且充满书香诗意", "explanation_vi": "Giọng văn ấm áp, tinh tế và giàu chất thơ về sự lưu chuyển của sách giấy cũ."}
        ]
    },
    {
        "id": "H5R-055", "topic": "Tinh thần đồng hành khi học chạy",
        "title_cn": "跑得最慢的人，也要一起冲线",
        "passage": "去年秋天，公司工会组织员工报名参加城市十公里健康跑。平时酷爱健身的设计部主管老林轻松就能在四十五分钟内完赛，可在赛前热身时，他注意到刚入职不久、体型微胖的实习生小方站在一旁紧张得直搓手——这是小方人生第一次跑十公里，生怕自己中途跑不动落在最后丢人。发令枪响后，老林出乎所有人意料地没有冲在第一梯队，而是放慢步子稳稳跟在小方身旁，一路帮他调整呼吸节奏、在补给站提前递上温水，每到陡坡就讲个冷笑话帮他分散疲劳。第七公里处小方双腿发软几乎想退赛，老林指着前方拐角说：“咱不看终点，先一起跑到那棵大梧桐树就行。”最终，两人并肩在关门时间前十多分钟顺利冲过终点。老林赛后笑着说，个人刷新纪录固然痛快，但陪一位新手战胜自我、共同抵达终点的成就感，远比一块奖牌珍贵得多。",
        "questions": [
            {"q_cn": "实习生小方在赛前为什么显得格外紧张？", "options": ["忘记穿运动鞋直接穿着皮鞋来参赛", "第一次挑战十公里担心体力不支落在最后丢人", "主办方规定跑最后一名要扣发当月实习工资", "老林要求他必须在四十五分钟内跑完全程"], "answer": "第一次挑战十公里担心体力不支落在最后丢人", "explanation_vi": "Tiểu Phương lần đầu chạy 10 km nên lo mình hụt hơi bị tụt lại cuối cùng gây xấu hổ."},
            {"q_cn": "比赛开始后，老林做出了什么令人意外的举动？", "options": ["因为赛前扭伤脚踝直接宣布退赛", "放弃冲刺成绩，全程放慢步子陪伴鼓励小方", "借了一辆自行车在赛道旁给全公司拍照", "独自冲刺拿了全场第一名后立刻回家"], "answer": "放弃冲刺成绩，全程放慢步子陪伴鼓励小方", "explanation_vi": "Dù đủ sức chạy dưới 45 phút, anh Lâm vẫn chủ động chậm lại chạy cùng, điều chỉnh nhịp thở và tiếp nước động viên Tiểu Phương."},
            {"q_cn": "第七公里小方快坚持不住时，老林用了什么方法帮他撑过去？", "options": ["严厉批评他缺乏职场抗压能力", "把遥远终点拆解为跑到前方梧桐树的小目标", "直接替他背着号码布代跑最后三公里", "建议他立刻坐收容车回起点休息"], "answer": "把遥远终点拆解为跑到前方梧桐树的小目标", "explanation_vi": "Anh chỉ cây ngô đồng ngay khúc quanh phía trước, chia nhỏ mục tiêu để Tiểu Phương không nản chí."},
            {"q_cn": "老林赛后的感慨最能体现他怎样的品质？", "options": ["只在乎个人排名和比赛奖牌", "乐于成全他人、极具团队温度与领导魅力", "其实平时根本不擅长长距离跑步", "对公司工会组织跑步活动非常不满"], "answer": "乐于成全他人、极具团队温度与领导魅力", "explanation_vi": "Anh trân trọng niềm vui đồng hành giúp đàn em vượt qua chính mình hơn cả thành tích cá nhân hay huy chương."}
        ]
    },
]

# --- Embedded: part_hsk5_write80.py ---
# HSK 5 Writing Part 2 Corpus: 50 prompts (25 keywords_5 + 25 topic_prompt)
# Each sample_essay is 80-108 Hanzi naturally incorporating all keywords / rubric points.

HSK5_WRITE80 = [
    # --- 25 prompts: mode = keywords_5 (H5W-001 .. H5W-025) ---
    {
        "id": "H5W-001", "mode": "keywords_5",
        "keywords_5": ["经验", "挑战", "坚持", "收获", "自信"],
        "required_keywords": ["经验", "挑战", "坚持", "收获", "自信"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "刚参加工作时，因为缺乏经验，面对复杂的项目任务我感到压力很大。但我把每一次挑战都当成学习的机会，遇到不懂的地方就虚心请教前辈。经过半年的坚持与努力，我不仅顺利完成了任务，还收获了宝贵的成长，如今在职场中越来越自信了。",
        "rubric_points": [
            {"label_vi": "Dùng đúng từ 经验 trong câu hoàn chỉnh", "must_any_cn": ["经验"]},
            {"label_vi": "Dùng đúng từ 挑战 trong câu hoàn chỉnh", "must_any_cn": ["挑战"]},
            {"label_vi": "Dùng đúng từ 坚持 trong câu hoàn chỉnh", "must_any_cn": ["坚持"]},
            {"label_vi": "Dùng đúng từ 收获 trong câu hoàn chỉnh", "must_any_cn": ["收获"]},
            {"label_vi": "Dùng đúng từ 自信 trong câu hoàn chỉnh", "must_any_cn": ["自信"]}
        ]
    },
    {
        "id": "H5W-002", "mode": "keywords_5",
        "keywords_5": ["环保", "节约", "习惯", "影响", "未来"],
        "required_keywords": ["环保", "节约", "习惯", "影响", "未来"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "环保其实离我们并不遥远，它就藏在日常生活的细节里。出门自带购物袋、离开房间随手关灯，这些节约资源的小习惯虽然简单，却能对地球产生深远的积极影响。只要每个人都行动起来，我们就能共同守护一个更加洁净美好的未来。",
        "rubric_points": [
            {"label_vi": "Dùng từ 环保", "must_any_cn": ["环保"]},
            {"label_vi": "Dùng từ 节约", "must_any_cn": ["节约"]},
            {"label_vi": "Dùng từ 习惯", "must_any_cn": ["习惯"]},
            {"label_vi": "Dùng từ 影响", "must_any_cn": ["影响"]},
            {"label_vi": "Dùng từ 未来", "must_any_cn": ["未来"]}
        ]
    },
    {
        "id": "H5W-003", "mode": "keywords_5",
        "keywords_5": ["旅行", "风景", "感受", "文化", "难忘"],
        "required_keywords": ["旅行", "风景", "感受", "文化", "难忘"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "去年秋天，我独自去云南进行了一次为期一周的旅行。那里不仅有雪山和湖泊等迷人的自然风景，还有许多古朴宁静的少数民族村落。在当地人家里品茶聊天，让我深刻感受到了多彩的地域文化，这段旅程至今令人十分难忘。",
        "rubric_points": [
            {"label_vi": "Dùng từ 旅行", "must_any_cn": ["旅行"]},
            {"label_vi": "Dùng từ 风景", "must_any_cn": ["风景"]},
            {"label_vi": "Dùng từ 感受", "must_any_cn": ["感受"]},
            {"label_vi": "Dùng từ 文化", "must_any_cn": ["文化"]},
            {"label_vi": "Dùng từ 难忘", "must_any_cn": ["难忘"]}
        ]
    },
    {
        "id": "H5W-004", "mode": "keywords_5",
        "keywords_5": ["沟通", "误会", "耐心", "解决", "信任"],
        "required_keywords": ["沟通", "误会", "耐心", "解决", "信任"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "前几天，因为信息沟通不够及时，我和同事小李在方案细节上产生了一点误会。幸好我们都没有急着争吵，而是坐下来耐心倾听彼此的想法，很快就找出了症结并顺利解决了问题。经过这件事，我们之间的合作信任反而更加牢固了。",
        "rubric_points": [
            {"label_vi": "Dùng từ 沟通", "must_any_cn": ["沟通"]},
            {"label_vi": "Dùng từ 误会", "must_any_cn": ["误会"]},
            {"label_vi": "Dùng từ 耐心", "must_any_cn": ["耐心"]},
            {"label_vi": "Dùng từ 解决", "must_any_cn": ["解决"]},
            {"label_vi": "Dùng từ 信任", "must_any_cn": ["信任"]}
        ]
    },
    {
        "id": "H5W-005", "mode": "keywords_5",
        "keywords_5": ["阅读", "思考", "安静", "丰富", "视野"],
        "required_keywords": ["阅读", "思考", "安静", "丰富", "视野"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "工作再忙碌，我每天晚上都会抽出半小时安静地阅读。书本就像一扇通往广阔世界的窗户，一边读书一边深入思考，不仅能极大地丰富我的精神世界，还能开阔看问题的视野。多年来，阅读早已成为我生活中最忠实的良师益友。",
        "rubric_points": [
            {"label_vi": "Dùng từ 阅读", "must_any_cn": ["阅读"]},
            {"label_vi": "Dùng từ 思考", "must_any_cn": ["思考"]},
            {"label_vi": "Dùng từ 安静", "must_any_cn": ["安静"]},
            {"label_vi": "Dùng từ 丰富", "must_any_cn": ["丰富"]},
            {"label_vi": "Dùng từ 视野", "must_any_cn": ["视野"]}
        ]
    },
    {
        "id": "H5W-006", "mode": "keywords_5",
        "keywords_5": ["健康", "压力", "锻炼", "放松", "效率"],
        "required_keywords": ["健康", "压力", "锻炼", "放松", "效率"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "现代人工作节奏快，如果长期承受压力却不注意身体健康，很快就会感到身心俱疲。最近我开始坚持每周三次去公园跑步锻炼，出一身汗后紧绷的神经彻底放松下来。身体状态变好以后，我白天上班的专注度和效率也明显提高了。",
        "rubric_points": [
            {"label_vi": "Dùng từ 健康", "must_any_cn": ["健康"]},
            {"label_vi": "Dùng từ 压力", "must_any_cn": ["压力"]},
            {"label_vi": "Dùng từ 锻炼", "must_any_cn": ["锻炼"]},
            {"label_vi": "Dùng từ 放松", "must_any_cn": ["放松"]},
            {"label_vi": "Dùng từ 效率", "must_any_cn": ["效率"]}
        ]
    },
    {
        "id": "H5W-007", "mode": "keywords_5",
        "keywords_5": ["机会", "准备", "认真", "表现", "成功"],
        "required_keywords": ["机会", "准备", "认真", "表现", "成功"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "人们常说，机会总是留给有准备的人。上个月公司选拔海外项目负责人时，我提前两周认真整理了市场资料并反复模拟演讲。面试当天，我凭借冷静清晰的表现赢得了评委一致认可，最终成功拿下了这个梦寐以求的岗位。",
        "rubric_points": [
            {"label_vi": "Dùng từ 机会", "must_any_cn": ["机会"]},
            {"label_vi": "Dùng từ 准备", "must_any_cn": ["准备"]},
            {"label_vi": "Dùng từ 认真", "must_any_cn": ["认真"]},
            {"label_vi": "Dùng từ 表现", "must_any_cn": ["表现"]},
            {"label_vi": "Dùng từ 成功", "must_any_cn": ["成功"]}
        ]
    },
    {
        "id": "H5W-008", "mode": "keywords_5",
        "keywords_5": ["科技", "便利", "依赖", "平衡", "生活"],
        "required_keywords": ["科技", "便利", "依赖", "平衡", "生活"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "智能手机和人工智能等现代科技为日常出行与购物带来了极大便利。然而，如果我们过度依赖电子屏幕，反而容易忽略身边亲友的真实陪伴。因此，学会在数字世界与现实生活之间找到平衡，才能让科技真正为我们带来幸福感。",
        "rubric_points": [
            {"label_vi": "Dùng từ 科技", "must_any_cn": ["科技"]},
            {"label_vi": "Dùng từ 便利", "must_any_cn": ["便利"]},
            {"label_vi": "Dùng từ 依赖", "must_any_cn": ["依赖"]},
            {"label_vi": "Dùng từ 平衡", "must_any_cn": ["平衡"]},
            {"label_vi": "Dùng từ 生活", "must_any_cn": ["生活"]}
        ]
    },
    {
        "id": "H5W-009", "mode": "keywords_5",
        "keywords_5": ["梦想", "克服", "鼓励", "进步", "值得"],
        "required_keywords": ["梦想", "克服", "鼓励", "进步", "值得"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "从小我的梦想就是成为一名优秀的建筑设计师。备考研究生那一年，我遇到过许多专业瓶颈，多亏老师和朋友不断给我鼓励，我才一步步克服了畏难情绪。如今看到自己画出的作品不断进步，我觉得过去付出的所有汗水都非常值得。",
        "rubric_points": [
            {"label_vi": "Dùng từ 梦想", "must_any_cn": ["梦想"]},
            {"label_vi": "Dùng từ 克服", "must_any_cn": ["克服"]},
            {"label_vi": "Dùng từ 鼓励", "must_any_cn": ["鼓励"]},
            {"label_vi": "Dùng từ 进步", "must_any_cn": ["进步"]},
            {"label_vi": "Dùng từ 值得", "must_any_cn": ["值得"]}
        ]
    },
    {
        "id": "H5W-010", "mode": "keywords_5",
        "keywords_5": ["热情", "传统", "特色", "招待", "印象"],
        "required_keywords": ["热情", "传统", "特色", "招待", "印象"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "今年春节我受邀去中国朋友的家乡做客，一进门就感受到了全家人满满的热情。阿姨特意按当地传统习俗包了手工饺子，还做了几道地道的家乡特色菜招待我。饭桌上欢声笑语不断，这次温暖的团圆饭给我留下了极其深刻的印象。",
        "rubric_points": [
            {"label_vi": "Dùng từ 热情", "must_any_cn": ["热情"]},
            {"label_vi": "Dùng từ 传统", "must_any_cn": ["传统"]},
            {"label_vi": "Dùng từ 特色", "must_any_cn": ["特色"]},
            {"label_vi": "Dùng từ 招待", "must_any_cn": ["招待"]},
            {"label_vi": "Dùng từ 印象", "must_any_cn": ["印象"]}
        ]
    },
    {
        "id": "H5W-011", "mode": "keywords_5",
        "keywords_5": ["合作", "分工", "意见", "顺利", "成果"],
        "required_keywords": ["合作", "分工", "意见", "顺利", "成果"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "这次校园创业大赛需要四名同学紧密合作完成商业计划书。开会时大家虽然提出过不少不同意见，但经过理性讨论后很快达成共识并明确分工。随后两周大家各司其职、互相补位，最终项目答辩推进得十分顺利，取得了二等奖的好成果。",
        "rubric_points": [
            {"label_vi": "Dùng từ 合作", "must_any_cn": ["合作"]},
            {"label_vi": "Dùng từ 分工", "must_any_cn": ["分工"]},
            {"label_vi": "Dùng từ 意见", "must_any_cn": ["意见"]},
            {"label_vi": "Dùng từ 顺利", "must_any_cn": ["顺利"]},
            {"label_vi": "Dùng từ 成果", "must_any_cn": ["成果"]}
        ]
    },
    {
        "id": "H5W-012", "mode": "keywords_5",
        "keywords_5": ["消费", "理性", "质量", "对比", "满意"],
        "required_keywords": ["消费", "理性", "质量", "对比", "满意"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "以前看到商场打折促销，我总会冲动买下一堆用不上的东西。现在我的消费观念变得越来越理性，每次买大件商品前都会提前上网多做对比，重点查看材质说明和用户对质量的长期评价。精挑细选买回来的物品，用起来自然格外满意。",
        "rubric_points": [
            {"label_vi": "Dùng từ 消费", "must_any_cn": ["消费"]},
            {"label_vi": "Dùng từ 理性", "must_any_cn": ["理性"]},
            {"label_vi": "Dùng từ 质量", "must_any_cn": ["质量"]},
            {"label_vi": "Dùng từ 对比", "must_any_cn": ["对比"]},
            {"label_vi": "Dùng từ 满意", "must_any_cn": ["满意"]}
        ]
    },
    {
        "id": "H5W-013", "mode": "keywords_5",
        "keywords_5": ["志愿", "社区", "帮助", "温暖", "意义"],
        "required_keywords": ["志愿", "社区", "帮助", "温暖", "意义"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "上个周末，我报名参加了社区组织的志愿服务活动，主要负责帮独居老人整理房间和教他们使用手机挂号。虽然忙了一整天有些疲惫，但看到老人们脸上露出温暖的笑容，我觉得能尽微薄之力帮助他人，是一件特别有意义的事。",
        "rubric_points": [
            {"label_vi": "Dùng từ 志愿", "must_any_cn": ["志愿"]},
            {"label_vi": "Dùng từ 社区", "must_any_cn": ["社区"]},
            {"label_vi": "Dùng từ 帮助", "must_any_cn": ["帮助"]},
            {"label_vi": "Dùng từ 温暖", "must_any_cn": ["温暖"]},
            {"label_vi": "Dùng từ 意义", "must_any_cn": ["意义"]}
        ]
    },
    {
        "id": "H5W-014", "mode": "keywords_5",
        "keywords_5": ["失败", "总结", "调整", "勇气", "成长"],
        "required_keywords": ["失败", "总结", "调整", "勇气", "成长"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "人生路上难免遭遇失败，关键在于跌倒后如何面对。去年我首次参加演讲比赛时因紧张忘词而被淘汰，难过之后我认真总结了失误原因，及时调整了备稿方法，并鼓起勇气再次报名。事实证明，敢于直面挫折才能迎来真正的成长。",
        "rubric_points": [
            {"label_vi": "Dùng từ 失败", "must_any_cn": ["失败"]},
            {"label_vi": "Dùng từ 总结", "must_any_cn": ["总结"]},
            {"label_vi": "Dùng từ 调整", "must_any_cn": ["调整"]},
            {"label_vi": "Dùng từ 勇气", "must_any_cn": ["勇气"]},
            {"label_vi": "Dùng từ 成长", "must_any_cn": ["成长"]}
        ]
    },
    {
        "id": "H5W-015", "mode": "keywords_5",
        "keywords_5": ["城市", "变化", "交通", "环境", "舒适"],
        "required_keywords": ["城市", "变化", "交通", "环境", "舒适"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "阔别五年再回到故乡，我几乎不敢相信这座城市的变化如此之大。新开通的三条地铁线路让跨区交通变得快捷又准时，河岸两旁也建起了绿意盎然的生态公园。如今的居住环境整洁宜人，家乡人民的日子越过越舒适了。",
        "rubric_points": [
            {"label_vi": "Dùng từ 城市", "must_any_cn": ["城市"]},
            {"label_vi": "Dùng từ 变化", "must_any_cn": ["变化"]},
            {"label_vi": "Dùng từ 交通", "must_any_cn": ["交通"]},
            {"label_vi": "Dùng từ 环境", "must_any_cn": ["环境"]},
            {"label_vi": "Dùng từ 舒适", "must_any_cn": ["舒适"]}
        ]
    },
    {
        "id": "H5W-016", "mode": "keywords_5",
        "keywords_5": ["兴趣", "业余", "专注", "乐趣", "坚持"],
        "required_keywords": ["兴趣", "业余", "专注", "乐趣", "坚持"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "培养一项纯粹出于兴趣的业余爱好，能让平凡日子闪闪发光。两年前我开始在周末学习水彩画，每当拿起画笔专注地调色构图时，工作中的烦恼就会暂时退到一旁。只要从中体会到真切的乐趣，长期坚持下去便一点也不难。",
        "rubric_points": [
            {"label_vi": "Dùng từ 兴趣", "must_any_cn": ["兴趣"]},
            {"label_vi": "Dùng từ 业余", "must_any_cn": ["业余"]},
            {"label_vi": "Dùng từ 专注", "must_any_cn": ["专注"]},
            {"label_vi": "Dùng từ 乐趣", "must_any_cn": ["乐趣"]},
            {"label_vi": "Dùng từ 坚持", "must_any_cn": ["坚持"]}
        ]
    },
    {
        "id": "H5W-017", "mode": "keywords_5",
        "keywords_5": ["诚实", "守信", "原则", "赢得", "尊重"],
        "required_keywords": ["诚实", "守信", "原则", "赢得", "尊重"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "无论在商业谈判还是日常交友中，诚实守信都是不可动摇的基本原则。一旦答应了别人的事情，就应当按时保质完成；即便遇到突发困难，也要第一时间如实说明。唯有始终言出必行的人，才能长久赢得他人的认可与尊重。",
        "rubric_points": [
            {"label_vi": "Dùng từ 诚实", "must_any_cn": ["诚实"]},
            {"label_vi": "Dùng từ 守信", "must_any_cn": ["守信"]},
            {"label_vi": "Dùng từ 原则", "must_any_cn": ["原则"]},
            {"label_vi": "Dùng từ 赢得", "must_any_cn": ["赢得"]},
            {"label_vi": "Dùng từ 尊重", "must_any_cn": ["尊重"]}
        ]
    },
    {
        "id": "H5W-018", "mode": "keywords_5",
        "keywords_5": ["语言", "交流", "了解", "桥梁", "友谊"],
        "required_keywords": ["语言", "交流", "了解", "桥梁", "友谊"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "学习一门外语绝不只是为了应付考试，更是为了打开与世界直接交流的大门。自从熟练掌握汉语后，我不仅更深入地了解了中国的历史故事与风土人情，还结识了许多志同道合的中国伙伴。语言如同一座温暖的桥梁，连起了跨国友谊。",
        "rubric_points": [
            {"label_vi": "Dùng từ 语言", "must_any_cn": ["语言"]},
            {"label_vi": "Dùng từ 交流", "must_any_cn": ["交流"]},
            {"label_vi": "Dùng từ 了解", "must_any_cn": ["了解"]},
            {"label_vi": "Dùng từ 桥梁", "must_any_cn": ["桥梁"]},
            {"label_vi": "Dùng từ 友谊", "must_any_cn": ["友谊"]}
        ]
    },
    {
        "id": "H5W-019", "mode": "keywords_5",
        "keywords_5": ["时间", "计划", "拖延", "完成", "轻松"],
        "required_keywords": ["时间", "计划", "拖延", "完成", "轻松"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "以前我总爱把论文拖到截止前夜才熬夜赶工，结果越急越容易出错。后来我学会了合理管理时间，每月初先列出清晰的阶段计划，每天按部就班推进一点，彻底改掉了拖延毛病。提前完成任务之后，整个人心里别提多轻松了。",
        "rubric_points": [
            {"label_vi": "Dùng từ 时间", "must_any_cn": ["时间"]},
            {"label_vi": "Dùng từ 计划", "must_any_cn": ["计划"]},
            {"label_vi": "Dùng từ 拖延", "must_any_cn": ["拖延"]},
            {"label_vi": "Dùng từ 完成", "must_any_cn": ["完成"]},
            {"label_vi": "Dùng từ 轻松", "must_any_cn": ["轻松"]}
        ]
    },
    {
        "id": "H5W-020", "mode": "keywords_5",
        "keywords_5": ["父母", "陪伴", "忙碌", "珍惜", "幸福"],
        "required_keywords": ["父母", "陪伴", "忙碌", "珍惜", "幸福"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "长大后在外地工作，平日里总是被各种事务占满，回家的次数屈指可数。上次休假回家，突然发现父母鬓角添了不少白发，心里既愧疚又感动。今后无论生活多么忙碌，我都要多抽出时间陪伴他们，好好珍惜眼前平淡而踏实的幸福。",
        "rubric_points": [
            {"label_vi": "Dùng từ 父母", "must_any_cn": ["父母"]},
            {"label_vi": "Dùng từ 陪伴", "must_any_cn": ["陪伴"]},
            {"label_vi": "Dùng từ 忙碌", "must_any_cn": ["忙碌"]},
            {"label_vi": "Dùng từ 珍惜", "must_any_cn": ["珍惜"]},
            {"label_vi": "Dùng từ 幸福", "must_any_cn": ["幸福"]}
        ]
    },
    {
        "id": "H5W-021", "mode": "keywords_5",
        "keywords_5": ["美食", "新鲜", "尝试", "味道", "分享"],
        "required_keywords": ["美食", "新鲜", "尝试", "味道", "分享"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "周末上午我去早市买回不少新鲜食材，打算照着食谱尝试做一道地道的糖醋排骨。经过一个小时的精心焖煮，出锅时色泽红亮、酸甜适口，味道居然不输给餐馆里的招牌美食。我立刻拍照并盛了一盘送给对门邻居，好滋味就该一起分享。",
        "rubric_points": [
            {"label_vi": "Dùng từ 美食", "must_any_cn": ["美食"]},
            {"label_vi": "Dùng từ 新鲜", "must_any_cn": ["新鲜"]},
            {"label_vi": "Dùng từ 尝试", "must_any_cn": ["尝试"]},
            {"label_vi": "Dùng từ 味道", "must_any_cn": ["味道"]},
            {"label_vi": "Dùng từ 分享", "must_any_cn": ["分享"]}
        ]
    },
    {
        "id": "H5W-022", "mode": "keywords_5",
        "keywords_5": ["创新", "市场", "需求", "发展", "竞争"],
        "required_keywords": ["创新", "市场", "需求", "发展", "竞争"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "如今各行各业的市场竞争日趋激烈，如果企业只停留在模仿旧产品的阶段，很快就会被时代淘汰。只有深入调研消费者的真实需求，坚持在技术和设计上不断创新，公司才能打造出独特优势，在变幻莫测的商业环境中实现长远发展。",
        "rubric_points": [
            {"label_vi": "Dùng từ 创新", "must_any_cn": ["创新"]},
            {"label_vi": "Dùng từ 市场", "must_any_cn": ["市场"]},
            {"label_vi": "Dùng từ 需求", "must_any_cn": ["需求"]},
            {"label_vi": "Dùng từ 发展", "must_any_cn": ["发展"]},
            {"label_vi": "Dùng từ 竞争", "must_any_cn": ["竞争"]}
        ]
    },
    {
        "id": "H5W-023", "mode": "keywords_5",
        "keywords_5": ["礼貌", "细节", "尊重", "气氛", "融洽"],
        "required_keywords": ["礼貌", "细节", "尊重", "气氛", "融洽"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "一个人的修养往往体现在最细微的日常细节里。帮身后的人扶一下电梯门、接过名片时双手轻托，这些看似不起眼的礼貌举动，传递的却是对他人发自内心的尊重。大家彼此多一分体贴，无论是办公还是聚会，气氛都会格外融洽。",
        "rubric_points": [
            {"label_vi": "Dùng từ 礼貌", "must_any_cn": ["礼貌"]},
            {"label_vi": "Dùng từ 细节", "must_any_cn": ["细节"]},
            {"label_vi": "Dùng từ 尊重", "must_any_cn": ["尊重"]},
            {"label_vi": "Dùng từ 气氛", "must_any_cn": ["气氛"]},
            {"label_vi": "Dùng từ 融洽", "must_any_cn": ["融洽"]}
        ]
    },
    {
        "id": "H5W-024", "mode": "keywords_5",
        "keywords_5": ["音乐", "心情", "缓解", "记忆", "美好"],
        "required_keywords": ["音乐", "心情", "缓解", "记忆", "美好"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "对我而言，音乐就像一位懂事的老朋友。每当遇到烦心事心情低落时，戴上耳机听几首舒缓的纯音乐，焦躁的情绪便能很快得到缓解。有时街头偶然响起一首老歌，还会瞬间唤醒学生时代的美好记忆，让人忍不住嘴角上扬。",
        "rubric_points": [
            {"label_vi": "Dùng từ 音乐", "must_any_cn": ["音乐"]},
            {"label_vi": "Dùng từ 心情", "must_any_cn": ["心情"]},
            {"label_vi": "Dùng từ 缓解", "must_any_cn": ["缓解"]},
            {"label_vi": "Dùng từ 记忆", "must_any_cn": ["记忆"]},
            {"label_vi": "Dùng từ 美好", "must_any_cn": ["美好"]}
        ]
    },
    {
        "id": "H5W-025", "mode": "keywords_5",
        "keywords_5": ["独立", "适应", "锻炼", "朋友", "收获"],
        "required_keywords": ["独立", "适应", "锻炼", "朋友", "收获"],
        "prompt_vi": "Hãy dùng đủ 5 từ khóa sau viết một đoạn văn mạch lạc khoảng 80 chữ Hán.",
        "prompt_cn": "请结合下列词语（要全部使用，顺序不分先后），写一篇80字左右的短文。",
        "sample_essay": "大二那年我独自前往陌生城市交流学习一学期。刚到时饮食和方言都不太适应，什么事都得靠自己独立处理。后来我主动参加社团活动，结识了几位热心的本地朋友。这段经历不仅极大锻炼了我的自理能力，更让我收获了珍贵的成长。",
        "rubric_points": [
            {"label_vi": "Dùng từ 独立", "must_any_cn": ["独立"]},
            {"label_vi": "Dùng từ 适应", "must_any_cn": ["适应"]},
            {"label_vi": "Dùng từ 锻炼", "must_any_cn": ["锻炼"]},
            {"label_vi": "Dùng từ 朋友", "must_any_cn": ["朋友"]},
            {"label_vi": "Dùng từ 收获", "must_any_cn": ["收获"]}
        ]
    },
    # --- 25 prompts: mode = topic_prompt (H5W-026 .. H5W-050) ---
    {
        "id": "H5W-026", "mode": "topic_prompt",
        "required_keywords": ["图书馆", "学习", "氛围", "安静", "收获"],
        "prompt_vi": "Miêu tả tình huống: Khung cảnh học tập yên tĩnh trong thư viện vào buổi chiều cuối tuần và cảm nhận của bạn (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：周末下午，阳光洒进宽敞明亮的图书馆，许多人安静地坐在书桌前看书或做笔记。",
        "sample_essay": "周末下午，温暖的阳光透过落地窗洒进宽敞安静的图书馆。长桌旁坐满了专注阅读的读者，有的在认真做笔记，有的在轻声翻阅资料，偶尔只能听见纸页翻动的沙沙声。置身这样浓厚的学习氛围里，我也迅速静下心来完成了复习计划，收获满满。",
        "rubric_points": [
            {"label_vi": "Tả không gian/ánh sáng thư viện", "must_any_cn": ["图书馆", "阳光", "安静", "宽敞", "明亮"]},
            {"label_vi": "Tả hoạt động đọc sách/ghi chép", "must_any_cn": ["看书", "阅读", "笔记", "翻阅", "复习"]},
            {"label_vi": "Nêu bầu không khí học tập", "must_any_cn": ["氛围", "专注", "安静", "认真"]},
            {"label_vi": "Cảm nhận hoặc thu hoạch bản thân", "must_any_cn": ["静下心", "收获", "效率", "喜欢", "计划"]}
        ]
    },
    {
        "id": "H5W-027", "mode": "topic_prompt",
        "required_keywords": ["老人", "公园", "太极", "健康", "活力"],
        "prompt_vi": "Miêu tả tình huống: Buổi sáng trong công viên có các cụ cao tuổi tập Thái cực quyền, người trẻ chạy bộ (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：清晨的公园绿树成荫，几位老人正在湖边缓缓打太极拳，旁边的跑道上有年轻人慢跑。",
        "sample_essay": "清晨的公园空气格外清新，微风吹过绿树成荫的湖畔。广场上，几位精神矍铄的老人正伴着轻柔音乐缓缓打着太极拳，动作行云流水；一旁的塑胶跑道上，年轻人们迈着轻快步伐晨跑。这幅生机勃勃的画面，让人真切感受到全民运动带来的健康与活力。",
        "rubric_points": [
            {"label_vi": "Bối cảnh buổi sáng công viên", "must_any_cn": ["清晨", "早上", "公园", "空气", "湖"]},
            {"label_vi": "Hình ảnh người cao tuổi tập luyện", "must_any_cn": ["老人", "太极", "广场", "动作"]},
            {"label_vi": "Hình ảnh người trẻ vận động", "must_any_cn": ["年轻", "跑步", "慢跑", "晨跑", "跑道"]},
            {"label_vi": "Cảm nhận sức khỏe và sức sống", "must_any_cn": ["健康", "活力", "生机", "运动", "锻炼"]}
        ]
    },
    {
        "id": "H5W-028", "mode": "topic_prompt",
        "required_keywords": ["家庭", "厨房", "做饭", "合作", "温馨"],
        "prompt_vi": "Miêu tả tình huống: Cả nhà cùng nhau vào bếp gói sủi cảo tối cuối tuần (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：周末晚上，父母和孩子围在厨房餐桌前一起擀皮、包饺子，脸上洋溢着笑容。",
        "sample_essay": "周六傍晚，家里厨房飘出阵阵香味，一家人正热热闹闹地围着餐桌包饺子。爸爸负责熟练地擀饺子皮，妈妈调好鲜美的肉馅，小朋友学着大人的样子捏出圆滚滚的小饺子。虽然形状各不相同，但全家人一边合作一边说笑，这顿晚餐显得格外温馨幸福。",
        "rubric_points": [
            {"label_vi": "Bối cảnh gia đình cuối tuần", "must_any_cn": ["周末", "晚上", "傍晚", "厨房", "餐桌", "一家人"]},
            {"label_vi": "Hành động gói sủi cảo cùng nhau", "must_any_cn": ["包饺子", "饺子", "擀皮", "肉馅"]},
            {"label_vi": "Sự phối hợp giữa các thành viên", "must_any_cn": ["爸爸", "妈妈", "父母", "孩子", "合作", "一起"]},
            {"label_vi": "Cảm xúc ấm cúng hạnh phúc", "must_any_cn": ["温馨", "幸福", "笑容", "开心", "热闹"]}
        ]
    },
    {
        "id": "H5W-029", "mode": "topic_prompt",
        "required_keywords": ["团队", "讨论", "合作", "方案", "效率"],
        "prompt_vi": "Miêu tả tình huống: Nhóm đồng nghiệp trẻ đang thảo luận sôi nổi quanh chiếc bảng trắng tại văn phòng (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：会议室里，几位年轻同事围在白板前热烈讨论新项目方案，桌上摆着笔记本和咖啡。",
        "sample_essay": "明亮的会议室里，项目组的四位同事正围着写满思路的白板热烈讨论。桌上摆着打开的笔记本电脑和热咖啡，大家轮流提出创意，并针对市场预算细致分析可行性。尽管观点偶有碰撞，但每个人都在用心倾听，最终集思广益敲定了高效的新方案。",
        "rubric_points": [
            {"label_vi": "Bối cảnh phòng họp/văn phòng", "must_any_cn": ["会议室", "办公室", "白板", "同事", "团队"]},
            {"label_vi": "Hoạt động thảo luận dự án", "must_any_cn": ["讨论", "项目", "方案", "创意", "观点"]},
            {"label_vi": "Tinh thần lắng nghe hợp tác", "must_any_cn": ["合作", "倾听", "交流", "分析", "集思广益"]},
            {"label_vi": "Kết quả tích cực", "must_any_cn": ["高效", "效率", "敲定", "满意", "成功", "确定"]}
        ]
    },
    {
        "id": "H5W-030", "mode": "topic_prompt",
        "required_keywords": ["网购", "方便", "理性", "评价", "需要"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán nêu quan điểm của bạn về mua sắm trực tuyến: tiện lợi nhưng cần tiêu dùng lý trí.",
        "prompt_cn": "请围绕“网络购物的利与弊”写一篇80字左右的短文，谈谈你的看法。",
        "sample_essay": "网络购物极大改变了人们的生活方式，足不出户就能货比三家，而且快递几天内就能送货上门，确实省时又方便。但与此同时，各种直播促销也容易诱发冲动消费。因此，网购时应当保持理性，仔细查看商品评价，只买真正需要的东西。",
        "rubric_points": [
            {"label_vi": "Nêu ưu điểm mua sắm online", "must_any_cn": ["方便", "快捷", "省时", "快递", "便宜", "网购"]},
            {"label_vi": "Nêu hạn chế/rủi ro", "must_any_cn": ["冲动", "缺点", "质量", "退货", "促销", "弊"]},
            {"label_vi": "Đưa quan điểm tiêu dùng lý trí", "must_any_cn": ["理性", "需要", "评价", "对比", "谨慎"]}
        ]
    },
    {
        "id": "H5W-031", "mode": "topic_prompt",
        "required_keywords": ["学习", "外语", "坚持", "口语", "方法"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán chia sẻ phương pháp học ngoại ngữ hiệu quả nhất của bạn.",
        "prompt_cn": "请以“我最有效的外语学习方法”为题，写一篇80字左右的短文。",
        "sample_essay": "学好一门外语光靠死记硬背远远不够，最重要的是在真实语境中多听多说。我每天早晨都会利用二十分钟跟读新闻音频，模仿地道发音；晚上再把学到的新词用来写几句生活日记。只要找对方法并日复一日坚持，外语口语和阅读能力自然稳步提高。",
        "rubric_points": [
            {"label_vi": "Nêu nguyên tắc học ngoại ngữ", "must_any_cn": ["外语", "汉语", "语言", "语境", "方法"]},
            {"label_vi": "Nêu hoạt động luyện tập cụ thể", "must_any_cn": ["跟读", "听", "说", "口语", "日记", "单词", "练习"]},
            {"label_vi": "Nhấn mạnh kiên trì và kết quả", "must_any_cn": ["坚持", "提高", "进步", "有效"]}
        ]
    },
    {
        "id": "H5W-032", "mode": "topic_prompt",
        "required_keywords": ["骑行", "低碳", "环保", "健康", "出行"],
        "prompt_vi": "Miêu tả tình huống: Cuối tuần nhiều bạn trẻ đạp xe dọc đường xanh ven sông và nêu lợi ích của di chuyển xanh (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：阳光明媚的周末，几位年轻人沿着河边绿道骑自行车，享受微风与自然风光。",
        "sample_essay": "周末阳光明媚，我和几位朋友沿着河边绿道骑行。沿途微风拂面，两岸绿草如茵，比起整天待在室内刷手机，走出家门感受自然实在惬意得多。骑自行车不仅能锻炼心肺、增强体质，还是一种低碳环保的绿色出行方式，越来越受现代人喜爱。",
        "rubric_points": [
            {"label_vi": "Khung cảnh đạp xe ven sông", "must_any_cn": ["骑行", "自行车", "河边", "绿道", "周末", "微风"]},
            {"label_vi": "Lợi ích sức khỏe", "must_any_cn": ["锻炼", "健康", "体质", "放松", "自然"]},
            {"label_vi": "Ý nghĩa giao thông xanh", "must_any_cn": ["环保", "低碳", "绿色", "出行"]}
        ]
    },
    {
        "id": "H5W-033", "mode": "topic_prompt",
        "required_keywords": ["手机", "专注", "时间", "休息", "生活"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán về cách kiểm soát thời gian dùng điện thoại để bảo vệ sức khỏe và hiệu suất.",
        "prompt_cn": "请谈谈在日常生活和学习中，你如何避免过度使用智能手机（80字左右）。",
        "sample_essay": "智能手机虽然功能强大，但无节制地刷短视频不仅伤害视力，还会悄悄偷走大量宝贵时间。为了保持专注，我在工作和学习时会把手机调成静音放在书桌远处，并规定每晚睡前一小时绝不看屏幕。减少对手机的依赖后，我的睡眠质量和生活充实感都提高了不少。",
        "rubric_points": [
            {"label_vi": "Tác hại dùng điện thoại quá mức", "must_any_cn": ["手机", "短视频", "视力", "时间", "依赖", "分心"]},
            {"label_vi": "Biện pháp kiểm soát cụ thể", "must_any_cn": ["静音", "远离", "规定", "睡前", "控制", "减少"]},
            {"label_vi": "Hiệu quả tích cực đạt được", "must_any_cn": ["专注", "睡眠", "休息", "效率", "生活"]}
        ]
    },
    {
        "id": "H5W-034", "mode": "topic_prompt",
        "required_keywords": ["垃圾", "分类", "习惯", "环保", "整洁"],
        "prompt_vi": "Miêu tả tình huống: Cư dân khu chung cư tự giác phân loại rác vào các thùng màu khác nhau (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：小区楼下摆放着蓝、绿、红、灰四种颜色的分类垃圾桶，居民们自觉把不同垃圾投入对应桶内。",
        "sample_essay": "清晨小区楼下，四色分类垃圾桶摆放得整整齐齐。居民们提着提前在家分好的厨余垃圾和可回收纸箱，熟练地投入对应桶中，就连小朋友也知道把废电池放进红色有害垃圾桶。垃圾分类看似举手之劳，坚持养成好习惯后，整个社区环境变得更加整洁优美。",
        "rubric_points": [
            {"label_vi": "Bối cảnh phân loại rác tại khu dân cư", "must_any_cn": ["小区", "社区", "垃圾桶", "分类", "颜色"]},
            {"label_vi": "Hành động tự giác của cư dân", "must_any_cn": ["居民", "自觉", "厨余", "回收", "投放", "习惯"]},
            {"label_vi": "Ý nghĩa môi trường sạch đẹp", "must_any_cn": ["整洁", "环保", "环境", "干净", "优美"]}
        ]
    },
    {
        "id": "H5W-035", "mode": "topic_prompt",
        "required_keywords": ["朋友", "帮助", "困难", "珍惜", "感动"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán kể lại một lần bạn nhận được sự giúp đỡ ấm áp từ người bạn thân.",
        "prompt_cn": "请写一篇80字左右的短文，记叙一次朋友在你遇到困难时热心帮助你的经历。",
        "sample_essay": "去年冬天我刚搬到新城市，不幸发高烧卧床不起，身边又没有亲人照应。好朋友小陈得知后，顶着寒风坐了一个小时地铁赶来，不仅帮我买药熬粥，还细心照顾我直到退烧。患难见真情，这份雪中送炭的温暖让我无比感动，也让我更加珍惜这段珍贵友谊。",
        "rubric_points": [
            {"label_vi": "Nêu hoàn cảnh gặp khó khăn", "must_any_cn": ["困难", "生病", "发烧", "高烧", "麻烦", "无助", "孤单"]},
            {"label_vi": "Hành động giúp đỡ của bạn", "must_any_cn": ["朋友", "帮助", "照顾", "赶来", "支持", "陪伴"]},
            {"label_vi": "Cảm xúc trân trọng biết ơn", "must_any_cn": ["感动", "温暖", "珍惜", "感谢", "友谊", "真情"]}
        ]
    },
    {
        "id": "H5W-036", "mode": "topic_prompt",
        "required_keywords": ["高铁", "速度", "方便", "旅行", "发展"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán chia sẻ trải nghiệm đi tàu cao tốc hoặc phương tiện công cộng hiện đại.",
        "prompt_cn": "请写一篇80字左右的短文，谈谈现代高铁或公共交通给人们出行带来的改变。",
        "sample_essay": "上个月出差，我第一次坐时速三百多公里的高铁。车厢宽敞平稳，窗外风景飞速掠过，原本要跑一整夜的路程如今不到四小时就轻松抵达。现代交通的飞速发展拉近了城市距离，让商务出行与周末旅行变得格外方便惬意。",
        "rubric_points": [
            {"label_vi": "Nhắc đến phương tiện hiện đại", "must_any_cn": ["高铁", "地铁", "交通", "列车", "车厢"]},
            {"label_vi": "Tả ưu điểm nhanh/êm/tiện lợi", "must_any_cn": ["速度", "快", "平稳", "宽敞", "方便", "准时"]},
            {"label_vi": "Ý nghĩa thay đổi đời sống/du lịch", "must_any_cn": ["距离", "旅行", "出行", "发展", "改变"]}
        ]
    },
    {
        "id": "H5W-037", "mode": "topic_prompt",
        "required_keywords": ["茶", "传统", "朋友", "放松", "文化"],
        "prompt_vi": "Miêu tả tình huống: Hai người bạn ngồi trong quán trà cổ trò chuyện, thưởng trà giữa ngày mưa (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：细雨绵绵的下午，两位好友坐在古色古香的茶馆里一边品茶一边聊天。",
        "sample_essay": "绵绵细雨的午后，我和老友相约来到老街一间古色古香的茶馆。窗外雨声滴答，屋内茶香袅袅，清亮的茶汤入口回甘。我们放下手机，一边细品好茶一边聊起近年的生活感悟。在快节奏的都市里，这样借茶会友、享受片刻宁静的传统雅趣，让人身心彻底放松。",
        "rubric_points": [
            {"label_vi": "Khung cảnh quán trà ngày mưa", "must_any_cn": ["雨", "茶馆", "茶香", "茶", "午后", "下午"]},
            {"label_vi": "Hoạt động thưởng trà trò chuyện", "must_any_cn": ["朋友", "老友", "品茶", "喝茶", "聊天"]},
            {"label_vi": "Cảm nhận thư thái và nét văn hóa", "must_any_cn": ["放松", "宁静", "传统", "文化", "惬意"]}
        ]
    },
    {
        "id": "H5W-038", "mode": "topic_prompt",
        "required_keywords": ["早睡", "熬夜", "精神", "健康", "习惯"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán nói về tác hại của thức khuya và cách bạn rèn thói quen ngủ sớm.",
        "prompt_cn": "请以“告别熬夜，规律作息”为主题，写一篇80字左右的短文。",
        "sample_essay": "过去我总爱半夜追剧刷手机，次日头昏脑胀、效率极低，抵抗力也明显下降。意识到熬夜的危害后，我每晚十一点准时关灯早睡，睡前改看几页纸质书助眠。坚持规律作息一个月，清晨醒来精神饱满，更懂好习惯对健康的珍贵价值。",
        "rubric_points": [
            {"label_vi": "Tác hại của thức khuya", "must_any_cn": ["熬夜", "危害", "疲惫", "精神", "抵抗力", "效率"]},
            {"label_vi": "Hành động thay đổi ngủ sớm", "must_any_cn": ["早睡", "作息", "规律", "关灯", "休息", "坚持"]},
            {"label_vi": "Kết quả khỏe mạnh tỉnh táo", "must_any_cn": ["健康", "精神", "习惯", "饱满", "精力"]}
        ]
    },
    {
        "id": "H5W-039", "mode": "topic_prompt",
        "required_keywords": ["博物馆", "历史", "文物", "文化", "收获"],
        "prompt_vi": "Miêu tả tình huống: Một nhóm học sinh đang chăm chú nghe hướng dẫn viên thuyết minh trước tủ trưng bày cổ vật trong bảo tàng (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：博物馆展厅内，讲解员指着精美的青铜器文物耐心介绍，一群学生围在旁边认真倾听。",
        "sample_essay": "博物馆宽敞的展厅里，柔和灯光照在千年青铜器上。讲解员生动讲述其背后的历史故事，围在四周的学生聚精会神倾听，不时低头记笔记。比起死背课本，亲眼走近文物让历史瞬间鲜活起来，每个人都收获了深厚的文化自豪感。",
        "rubric_points": [
            {"label_vi": "Bối cảnh bảo tàng và cổ vật", "must_any_cn": ["博物馆", "文物", "展厅", "青铜器", "历史"]},
            {"label_vi": "Hoạt động thuyết minh và lắng nghe", "must_any_cn": ["讲解", "学生", "倾听", "笔记", "故事"]},
            {"label_vi": "Ý nghĩa học lịch sử và văn hóa", "must_any_cn": ["文化", "收获", "鲜活", "知识", "自豪"]}
        ]
    },
    {
        "id": "H5W-040", "mode": "topic_prompt",
        "required_keywords": ["宠物", "陪伴", "责任", "照顾", "快乐"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán nêu suy nghĩ của bạn về việc nuôi thú cưng trong thành phố.",
        "prompt_cn": "请谈谈你对在城市里养宠物的看法（80字左右）。",
        "sample_essay": "在快节奏的城市生活里，养一只温顺小猫或小狗能带来温暖陪伴，下班回家见它们迎接，疲惫顿时消散。不过，养宠物绝非一时快乐，更意味着十余年照顾责任。领养前应评估时间精力，外出遛狗自觉牵绳，做文明负责的主人。",
        "rubric_points": [
            {"label_vi": "Niềm vui bầu bạn từ thú cưng", "must_any_cn": ["宠物", "猫", "狗", "陪伴", "快乐", "温暖"]},
            {"label_vi": "Trách nhiệm chăm sóc lâu dài", "must_any_cn": ["责任", "照顾", "时间", "精力", "负责"]},
            {"label_vi": "Ý thức văn minh nơi đô thị", "must_any_cn": ["城市", "文明", "牵绳", "环境", "决定"]}
        ]
    },
    {
        "id": "H5W-041", "mode": "topic_prompt",
        "required_keywords": ["面试", "准备", "自信", "礼貌", "机会"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán chia sẻ 2–3 lời khuyên thiết thực cho sinh viên mới ra trường khi đi phỏng vấn.",
        "prompt_cn": "请给即将参加求职面试的大学毕业生写一段80字左右的实用建议。",
        "sample_essay": "求职面试前充分准备是赢得机会的第一步。应提前了解公司业务与岗位要求，把项目经历整理成简洁案例。面试当天穿着得体，答题时保持眼神交流、礼貌真诚，遇到陌生问题也坦然说明思路，这份从容自信最能打动面试官。",
        "rubric_points": [
            {"label_vi": "Chuẩn bị trước phỏng vấn", "must_any_cn": ["面试", "准备", "公司", "岗位", "经历", "简历"]},
            {"label_vi": "Tác phong lễ phép tự tin", "must_any_cn": ["自信", "礼貌", "从容", "得体", "真诚", "交流"]},
            {"label_vi": "Mục tiêu chinh phục cơ hội", "must_any_cn": ["机会", "面试官", "成功", "认可", "打动"]}
        ]
    },
    {
        "id": "H5W-042", "mode": "topic_prompt",
        "required_keywords": ["书店", "阅读", "周末", "平静", "喜欢"],
        "prompt_vi": "Miêu tả tình huống: Một hiệu sách nhỏ ấm cúng trên con phố cũ, bạn thích ghé vào đọc sách mỗi chiều cuối tuần (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：老街拐角有一家木质装修的独立小书店，柔和的灯光下摆放着整齐的书架和几张阅读桌。",
        "sample_essay": "老街拐角藏着一家我最喜欢的独立小书店。推开木门，淡淡的纸香与咖啡香扑面而来，柔和灯光下书架整齐排列，店主还在每本推荐书旁贴上了手写短评。每逢周末午后，我总爱点一杯热茶坐在窗边静静翻书，远离街头喧嚣，享受这份难得的平静与充实。",
        "rubric_points": [
            {"label_vi": "Tả không gian hiệu sách", "must_any_cn": ["书店", "书架", "灯光", "木", "咖啡", "老街"]},
            {"label_vi": "Hoạt động đọc sách cuối tuần", "must_any_cn": ["周末", "阅读", "翻书", "看书", "热茶"]},
            {"label_vi": "Cảm giác bình yên yêu thích", "must_any_cn": ["平静", "安静", "喜欢", "充实", "享受"]}
        ]
    },
    {
        "id": "H5W-043", "mode": "topic_prompt",
        "required_keywords": ["传统", "节日", "团圆", "美食", "意义"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán giới thiệu một ngày lễ truyền thống bạn yêu thích nhất và ý nghĩa của nó.",
        "prompt_cn": "请介绍一个你最喜欢的传统节日及其文化意义（80字左右）。",
        "sample_essay": "在众多传统节日中，我最爱农历八月十五中秋节。这天秋高气爽、圆月高悬，无论平时多忙，一家人都会尽量赶回家吃团圆饭。饭后大家赏月品茶、分吃香甜月饼，畅聊近况。中秋节不仅传承民俗，更寄托了亲情团圆的美好祈愿。",
        "rubric_points": [
            {"label_vi": "Nêu tên lễ hội truyền thống", "must_any_cn": ["春节", "中秋", "端午", "传统", "节日"]},
            {"label_vi": "Hoạt động và ẩm thực đặc trưng", "must_any_cn": ["月饼", "饺子", "粽子", "团圆饭", "赏月", "美食", "习俗"]},
            {"label_vi": "Ý nghĩa đoàn viên văn hóa", "must_any_cn": ["团圆", "意义", "亲情", "祈愿", "传承", "幸福"]}
        ]
    },
    {
        "id": "H5W-044", "mode": "topic_prompt",
        "required_keywords": ["老师", "耐心", "鼓励", "感激", "影响"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán về một người thầy hoặc người đi trước đã truyền cảm hứng sâu sắc cho bạn.",
        "prompt_cn": "请写一篇80字左右的短文，回忆一位对你影响深远的老师或前辈。",
        "sample_essay": "大学教我汉语写作的林老师，是我最感激的良师。刚入学时我写文章逻辑混乱、缺乏信心，但林老师从不苛责，总在作文本上认真写满红笔批注，耐心梳理思路并鼓励我多读散文。正是她的悉心教导，让我爱上写作并受益至今。",
        "rubric_points": [
            {"label_vi": "Giới thiệu người thầy/người đi trước", "must_any_cn": ["老师", "教授", "前辈", "良师"]},
            {"label_vi": "Sự kiên nhẫn khích lệ giúp đỡ", "must_any_cn": ["耐心", "鼓励", "帮助", "指导", "教导", "批注"]},
            {"label_vi": "Lòng biết ơn và ảnh hưởng sâu sắc", "must_any_cn": ["感激", "感谢", "影响", "成长", "信心"]}
        ]
    },
    {
        "id": "H5W-045", "mode": "topic_prompt",
        "required_keywords": ["存钱", "计划", "消费", "理性", "安全感"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán nêu quan điểm của bạn về tầm quan trọng của việc lập kế hoạch tiết kiệm từ trẻ.",
        "prompt_cn": "请围绕“年轻人是否应该尽早养成储蓄习惯”写一篇80字左右的短文。",
        "sample_essay": "年轻人越早养成合理储蓄习惯越好。刚工作收入有限，但若坚持每月记账，先存下固定比例工资作为应急备用金，再理性规划日常消费，就能避免盲目透支。踏实的积蓄既能抵御突发风险，也为我们追求理想提供了安全感与底气。",
        "rubric_points": [
            {"label_vi": "Nêu quan điểm ủng hộ tiết kiệm sớm", "must_any_cn": ["储蓄", "存钱", "习惯", "年轻人", "尽早"]},
            {"label_vi": "Cách thực hiện cụ thể", "must_any_cn": ["记账", "计划", "比例", "消费", "理性", "预算"]},
            {"label_vi": "Lợi ích an tâm và chủ động", "must_any_cn": ["风险", "应急", "安全感", "底气", "积蓄"]}
        ]
    },
    {
        "id": "H5W-046", "mode": "topic_prompt",
        "required_keywords": ["运动", "坚持", "比赛", "团结", "快乐"],
        "prompt_vi": "Miêu tả tình huống: Trận bóng rổ hoặc cầu lông giao hữu giữa các đồng nghiệp sau giờ làm (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：下班后的体育馆里，两支由公司同事组成的篮球队正在展开一场充满欢笑的友谊赛。",
        "sample_essay": "周五下班后的体育馆热闹非凡，公司各部门同事组成的两支篮球队正展开友谊赛。场上队员默契传球、积极防守，场边加油声此起彼伏。大家并不在意输赢，在挥洒汗水中释放了工作疲惫，也在团结配合里收获了运动与满满快乐。",
        "rubric_points": [
            {"label_vi": "Bối cảnh trận đấu sau giờ làm", "must_any_cn": ["体育馆", "篮球", "羽毛球", "比赛", "同事", "下班"]},
            {"label_vi": "Tinh thần đồng đội phối hợp", "must_any_cn": ["传球", "配合", "团结", "加油", "汗水"]},
            {"label_vi": "Ý nghĩa giải tỏa mệt mỏi niềm vui", "must_any_cn": ["疲惫", "压力", "快乐", "运动", "健康"]}
        ]
    },
    {
        "id": "H5W-047", "mode": "topic_prompt",
        "required_keywords": ["人工智能", "工具", "思考", "学习", "未来"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán bàn về cách sử dụng AI thông minh trong học tập và công việc.",
        "prompt_cn": "请以“善用人工智能助手”为题，写一篇80字左右的短文。",
        "sample_essay": "人工智能助手已成为学习和工作的得力工具，能快速翻译文献、整理数据并启发灵感，大大提升效率。然而工具再先进也无法替代人类独立思考与判断。我们要善用人工智能伙伴，同时坚持锻炼核心技能，才能稳步迈向未来。",
        "rubric_points": [
            {"label_vi": "Vai trò hỗ trợ của AI", "must_any_cn": ["人工智能", "AI", "工具", "效率", "翻译", "助手"]},
            {"label_vi": "Cảnh báo không lệ thuộc tư duy", "must_any_cn": ["思考", "独立", "替代", "判断", "依赖"]},
            {"label_vi": "Định hướng sử dụng đúng đắn", "must_any_cn": ["伙伴", "技能", "学习", "未来", "能力"]}
        ]
    },
    {
        "id": "H5W-048", "mode": "topic_prompt",
        "required_keywords": ["海边", "日出", "旅行", "风景", "难忘"],
        "prompt_vi": "Miêu tả tình huống: Ngắm bình minh trên bãi biển cùng bạn bè trong chuyến du lịch mùa hè (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：盛夏清晨五点，你和朋友赤脚站在细软的沙滩上，静静等待海平面升起一轮红日。",
        "sample_essay": "盛夏清晨五点，我和好友迎着海风赤脚站在沙滩上。起初天边泛起鱼肚白，不久一轮红日缓缓跃出海面，金色光芒铺满波浪。海鸥掠过天空，众人忍不住齐声赞叹。壮丽风景令人心胸开阔，这场海边日出成为我今夏最难忘的记忆。",
        "rubric_points": [
            {"label_vi": "Bối cảnh sáng sớm trên bãi biển", "must_any_cn": ["海边", "沙滩", "清晨", "海风", "海面"]},
            {"label_vi": "Cảnh mặt trời mọc rực rỡ", "must_any_cn": ["日出", "太阳", "光芒", "波浪", "金色"]},
            {"label_vi": "Cảm xúc ấn tượng khó quên", "must_any_cn": ["风景", "赞叹", "难忘", "记忆", "开心"]}
        ]
    },
    {
        "id": "H5W-049", "mode": "topic_prompt",
        "required_keywords": ["手工艺", "坚持", "传统", "文化", "传承"],
        "prompt_vi": "Miêu tả tình huống: Người nghệ nhân già kiên nhẫn làm đồ gốm hoặc cắt giấy thủ công trong xưởng nhỏ ở cổ trấn (khoảng 80 chữ Hán).",
        "prompt_cn": "请根据情景写一篇80字左右的短文：古镇老屋里，一位白发老匠人正戴着老花镜，专心致志地拉坯制作手工陶器，几位游客站在窗外欣赏。",
        "sample_essay": "走进古镇老屋，一位白发老匠人正戴着老花镜，双手随转盘旋转把陶泥塑造成优雅茶壶。尽管机器量产快捷便宜，他仍坚守祖传手艺五十余年。窗外游客无不为这份匠心所打动，正是这份执着坚持，让优秀传统文化生生不息传承下去。",
        "rubric_points": [
            {"label_vi": "Hình ảnh nghệ nhân miệt mài làm việc", "must_any_cn": ["匠人", "手艺", "手工", "陶器", "专心", "古镇"]},
            {"label_vi": "Sự kiên trì giữ nghề truyền thống", "must_any_cn": ["坚持", "坚守", "传统", "匠心"]},
            {"label_vi": "Ý nghĩa kế thừa văn hóa", "must_any_cn": ["文化", "传承", "打动", "欣赏"]}
        ]
    },
    {
        "id": "H5W-050", "mode": "topic_prompt",
        "required_keywords": ["感恩", "小事", "幸福", "生活", "积极"],
        "prompt_vi": "Viết đoạn văn khoảng 80 chữ Hán chia sẻ cảm nhận về việc biết ơn những điều giản dị hằng ngày.",
        "prompt_cn": "请以“发现平凡生活中的小确幸”为题，写一篇80字左右的短文。",
        "sample_essay": "很多人以为升职加薪或环游世界才算幸福，其实幸福常藏在平凡生活的小事里。清晨恰好赶上公交、雨天同事递来一把伞、晚归桌上留着一碗热汤，这些平常瞬间都值得心怀感恩。用积极温暖的眼光看待日子，每天都能收获快乐。",
        "rubric_points": [
            {"label_vi": "Quan điểm hạnh phúc đến từ việc nhỏ", "must_any_cn": ["幸福", "小事", "平凡", "日常", "细节"]},
            {"label_vi": "Ví dụ khoảnh khắc giản dị", "must_any_cn": ["公交", "雨", "伞", "热汤", "咖啡", "阳光", "微笑"]},
            {"label_vi": "Thái độ biết ơn sống tích cực", "must_any_cn": ["感恩", "感谢", "积极", "快乐", "生活"]}
        ]
    },
]

# --- Embedded: part_hsk5_order.py ---
# HSK 5 Writing Part 1 (连词成句): 110 authentic sentences (H5WO-001 .. H5WO-110)
# Format: (id, tokens_answer, grammar_point_vi, explanation_vi)

HSK5_WRITE_ORDER = [
    ("H5WO-001", ["这项", "研究", "取得了", "突破性的", "进展"], "Định ngữ + 的 + Trung tâm ngữ", "Trật tự chuẩn: Chủ ngữ (这项研究) + Động từ (取得了) + Định ngữ (突破性的) + Tân ngữ (进展)."),
    ("H5WO-002", ["他", "把", "会议资料", "仔细地", "整理好了"], "Câu chữ 把", "Câu chữ 把: Chủ ngữ + 把 + Tân ngữ (会议资料) + Trạng ngữ (仔细地) + Động từ + Bổ ngữ kết quả (整理好了)."),
    ("H5WO-003", ["随着", "经济的", "发展", "人们的生活水平", "越来越高"], "Cấu trúc 随着…", "Cụm giới từ 随着经济的发展 đứng đầu câu làm bối cảnh, theo sau là chủ ngữ và vị ngữ 越来越高."),
    ("H5WO-004", ["那座", "古老的", "石桥", "已经被", "完整地保存下来了"], "Câu bị động chữ 被", "Câu chữ 被: Chủ ngữ (那座古老的石桥) + 已经被 + Trạng ngữ + Động từ + Bổ ngữ xu hướng (保存下来了)."),
    ("H5WO-005", ["无论", "遇到什么困难", "我们都", "不能轻言", "放弃"], "Liên từ 无论…都…", "Cấu trúc điều kiện vô điều kiện: 无论 + 遇到什么困难 + 我们都 + 不能轻言放弃."),
    ("H5WO-006", ["这次", "跨部门合作", "大大提高了", "团队的", "办事效率"], "Động từ + 了 + Tân ngữ", "Chủ ngữ (这次跨部门合作) + Trạng ngữ (大大) + Động từ (提高了) + Tân ngữ (团队的办事效率)."),
    ("H5WO-007", ["她", "对", "中国传统茶文化", "产生了", "浓厚的兴趣"], "Cấu trúc 对…产生兴趣", "Cụm giới từ 对中国传统茶文化 đặt trước động từ 产生了 + Tân ngữ 浓厚的兴趣."),
    ("H5WO-008", ["与其", "在这里", "焦虑等待", "不如", "马上采取行动"], "Cấu trúc 与其…不如…", "So sánh lựa chọn: 与其 + phương án kém hơn (在这里焦虑等待) + 不如 + phương án tốt hơn (马上采取行动)."),
    ("H5WO-009", ["博物馆里", "陈列着", "许多", "珍贵的", "古代陶瓷文物"], "Câu tồn hiện (V + 着)", "Địa điểm (博物馆里) + Động từ tồn hiện (陈列着) + Số lượng/định ngữ + Danh từ (许多珍贵的古代陶瓷文物)."),
    ("H5WO-010", ["只有", "深入调研市场", "企业才能", "制定出", "合理的策略"], "Cấu trúc 只有…才…", "Điều kiện cần: 只有 + vế điều kiện + Chủ ngữ (企业) + 才能 + 制定出合理的策略."),
    ("H5WO-011", ["这场", "突如其来的", "暴雨", "打乱了", "大家的出行计划"], "Định ngữ thành ngữ + Động từ", "Chủ ngữ (这场突如其来的暴雨) + Động từ (打乱了) + Tân ngữ (大家的出行计划)."),
    ("H5WO-012", ["老师", "耐心地", "向同学们", "解释了", "这个复杂的概念"], "Giới từ 向 + Động từ", "Trạng ngữ cách thức (耐心地) + Cụm giới từ hướng đối tượng (向同学们) + 解释了 + Tân ngữ."),
    ("H5WO-013", ["长期", "缺乏睡眠", "会对", "记忆力", "造成负面影响"], "Cấu trúc 对…造成影响", "Chủ ngữ (长期缺乏睡眠) + 会对 + Đối tượng (记忆力) + 造成负面影响."),
    ("H5WO-014", ["这家", "老字号餐厅", "凭借", "地道的风味", "赢得了良好口碑"], "Giới từ 凭借 (nhờ vào)", "Chủ ngữ + 凭借 + phương tiện/ưu thế (地道的风味) + Động từ (赢得了良好口碑)."),
    ("H5WO-015", ["尽管", "路途十分遥远", "志愿者们", "依然按时", "赶到了现场"], "Cấu trúc 尽管…依然…", "Nhượng bộ: 尽管 + 路途十分遥远 + Chủ ngữ (志愿者们) + 依然按时 + 赶到了现场."),
    ("H5WO-016", ["大家", "一致同意", "将活动时间", "推迟到", "下周六上午"], "Giới từ 将 (văn viết của 把)", "Chủ ngữ + 一致同意 + 将 + Tân ngữ (活动时间) + 推迟到 + Thời điểm (下周六上午)."),
    ("H5WO-017", ["这本", "通俗易懂的", "科普书", "深受", "青少年读者的喜爱"], "Cấu trúc 深受…的喜爱", "Chủ ngữ (这本通俗易懂的科普书) + 深受 + 青少年读者的喜爱."),
    ("H5WO-018", ["保护", "生态环境", "需要", "全社会成员的", "共同努力"], "Cụm động từ làm chủ ngữ", "Chủ ngữ (保护生态环境) + Động từ (需要) + Tân ngữ (全社会成员的共同努力)."),
    ("H5WO-019", ["他", "之所以成功", "是因为", "始终保持着", "谦虚好学的态度"], "Cấu trúc 之所以…是因为…", "Nêu kết quả trước (之所以成功), giải thích nguyên nhân sau (是因为始终保持着谦虚好学的态度)."),
    ("H5WO-020", ["在", "导师的悉心指导下", "小王顺利完成了", "硕士毕业", "论文"], "Cấu trúc 在…的指导下", "Trạng ngữ bối cảnh 在导师的悉心指导下 đứng đầu câu, theo sau là chủ-vị chính."),
    ("H5WO-021", ["这种", "新型环保材料", "既轻便耐用", "又能够", "循环再利用"], "Cấu trúc 既…又…", "Chủ ngữ (这种新型环保材料) + 既 + Đặc điểm 1 (轻便耐用) + 又 + Đặc điểm 2 (能够循环再利用)."),
    ("H5WO-022", ["为了", "缓解交通压力", "市政府", "修建了", "多条地铁新线路"], "Cấu trúc mục đích 为了…", "Mục đích 为了缓解交通压力 đứng đầu câu, nối với chủ ngữ 市政府 + vị ngữ 修建了多条地铁新线路."),
    ("H5WO-023", ["经过", "反复试验", "研发团队", "终于克服了", "关键技术难题"], "Giới từ 经过 + Phó từ 终于", "经过反复试验 làm trạng ngữ thời gian/quá trình, theo sau là 研发团队终于克服了关键技术难题."),
    ("H5WO-024", ["养成", "每天记账的习惯", "有助于", "我们合理规划", "个人开支"], "Động từ 有助于 (giúp ích cho)", "Chủ ngữ động từ hóa (养成每天记账的习惯) + 有助于 + Tân ngữ (我们合理规划个人开支)."),
    ("H5WO-025", ["那位", "经验丰富的医生", "仔细询问了", "病人的", "日常饮食情况"], "Định ngữ + Động từ + Tân ngữ", "Chủ ngữ (那位经验丰富的医生) + Trạng ngữ + Động từ (仔细询问了) + Tân ngữ (病人的日常饮食情况)."),
    ("H5WO-026", ["除了", "专业技能以外", "良好的沟通能力", "在职场中", "同样重要"], "Cấu trúc 除了…以外…同样…", "Ngoài kỹ năng chuyên môn (除了专业技能以外), năng lực giao tiếp tốt cũng quan trọng không kém."),
    ("H5WO-027", ["人工智能", "正在", "深刻改变着", "现代人的", "工作与生活方式"], "Tiếp diễn 正在 + V + 着", "Chủ ngữ (人工智能) + 正在 + Trạng ngữ + Động từ (深刻改变着) + Tân ngữ."),
    ("H5WO-028", ["这个", "感人至深的", "真实故事", "在观众心中", "留下了深刻印象"], "Cấu trúc 在…留下印象", "Chủ ngữ + Địa điểm (在观众心中) + 留下了深刻印象."),
    ("H5WO-029", ["我们", "应当尊重", "不同地区的", "风俗习惯与", "文化传统"], "Động từ 应当 + Tân ngữ đẳng lập", "Chủ ngữ (我们) + 应当尊重 + Cụm danh từ song song (不同地区的风俗习惯与文化传统)."),
    ("H5WO-030", ["由于", "航班临时延误", "代表团", "不得不调整了", "原定的考察行程"], "Nhân quả 由于 + 不得不", "Nguyên nhân 由于航班临时延误 đứng đầu, kết quả 代表团不得不调整了原定的考察行程."),
    ("H5WO-031", ["他", "把", "多年积累的", "外贸实战经验", "毫无保留地分享了出来"], "Câu chữ 把 + Bổ ngữ xu hướng", "Chủ ngữ + 把 + Tân ngữ + Trạng ngữ (毫无保留地) + Động từ + Bổ ngữ (分享了出来)."),
    ("H5WO-032", ["越来越多的", "年轻消费者", "开始关注", "商品的环保属性", "与耐用度"], "Xu hướng 越来越多的…", "Chủ ngữ (越来越多的年轻消费者) + 开始关注 + Tân ngữ (商品的环保属性与耐用度)."),
    ("H5WO-033", ["只要", "方法得当并持之以恒", "任何人都能", "学好", "一门新语言"], "Cấu trúc 只要…就/都能…", "Điều kiện đủ: 只要 + 方法得当并持之以恒 + 任何人都能学好一门新语言."),
    ("H5WO-034", ["这座", "历史悠久的古镇", "完整保留了", "明清时期的", "传统建筑风貌"], "Định ngữ + Động từ + Tân ngữ", "Chủ ngữ (这座历史悠久的古镇) + 完整保留了 + Tân ngữ (明清时期的传统建筑风貌)."),
    ("H5WO-035", ["面对", "突发状况时", "保持冷静的头脑", "比慌乱抱怨", "更加有效"], "So sánh chữ 比", "Bối cảnh 面对突发状况时 + A (保持冷静的头脑) + 比 + B (慌乱抱怨) + 更加有效."),
    ("H5WO-036", ["公司", "决定为新员工", "提供为期两周的", "系统岗前", "业务培训"], "Cấu trúc 为…提供…", "Chủ ngữ (公司) + 决定为新员工 + 提供 + Định ngữ + Tân ngữ (为期两周的系统岗前业务培训)."),
    ("H5WO-037", ["这份", "详尽的调查报告", "客观反映了", "当前市场的", "真实需求变化"], "Trạng ngữ 客观 + Động từ", "Chủ ngữ (这份详尽的调查报告) + 客观反映了 + Tân ngữ (当前市场的真实需求变化)."),
    ("H5WO-038", ["即使", "工作任务再繁重", "也要每天抽出", "半小时来", "锻炼身体"], "Cấu trúc 即使…也…", "Giả thiết nhượng bộ: 即使 + 工作任务再繁重 + 也要 + 每天抽出半小时来锻炼身体."),
    ("H5WO-039", ["父母的", "言传身教", "往往比", "单纯的口头说教", "更有说服力"], "So sánh chữ 比 + 更有…", "A (父母的言传身教) + 往往比 + B (单纯的口头说教) + 更有说服力."),
    ("H5WO-040", ["通过", "这次公益活动", "居民们之间的", "邻里感情", "变得更加融洽了"], "Giới từ 通过 + 变得…", "Phương thức 通过这次公益活动 đứng đầu, theo sau là chủ ngữ 居民们之间的邻里感情 + vị ngữ 变得更加融洽了."),
    ("H5WO-041", ["小李", "不仅擅长", "数据分析", "而且具备出色的", "演讲表达能力"], "Cấu trúc 不仅…而且…", "Quan hệ tăng tiến: Chủ ngữ + 不仅擅长数据分析 + 而且具备出色的演讲表达能力."),
    ("H5WO-042", ["那幅", "色彩柔和的水墨画", "充分展现了", "江南水乡的", "宁静意境"], "Phó từ 充分 + Động từ", "Chủ ngữ (那幅色彩柔和的水墨画) + 充分展现了 + Tân ngữ (江南水乡的宁静意境)."),
    ("H5WO-043", ["合理安排", "午间小憩", "能有效缓解", "下午工作时的", "困倦疲劳"], "Động từ 能有效…", "Chủ ngữ (合理安排午间小憩) + 能有效缓解 + Tân ngữ (下午工作时的困倦疲劳)."),
    ("H5WO-044", ["在", "签署正式合同之前", "双方必须逐条", "核对所有", "付款与交货条款"], "Trạng ngữ thời gian 在…之前", "在签署正式合同之前 đặt đầu câu, theo sau là 双方必须逐条核对所有付款与交货条款."),
    ("H5WO-045", ["图书馆", "新开辟的", "电子阅览区", "受到了全校师生的", "热烈欢迎"], "Cấu trúc 受到…的欢迎", "Chủ ngữ (图书馆新开辟的电子阅览区) + 受到了全校师生的热烈欢迎."),
    ("H5WO-046", ["她", "总是善于从", "平凡的日常小事中", "捕捉令人温暖的", "创作灵感"], "Cấu trúc 从…中捕捉…", "Chủ ngữ + 总是善于 + 从平凡的日常小事中 + 捕捉令人温暖的创作灵感."),
    ("H5WO-047", ["这项", "便民政策实施以来", "市民办理证件的", "排队时间", "缩短了一半以上"], "Mốc thời gian …以来", "这项便民政策实施以来 nêu mốc thời gian, sau đó là kết quả 市民办理证件的排队时间缩短了一半以上."),
    ("H5WO-048", ["相比", "盲目追求数量", "我们更应该把精力", "集中在提升", "作品的内在质量上"], "So sánh 相比…更…", "相比盲目追求数量 mở đầu so sánh, vế chính dùng 把精力集中在…上."),
    ("H5WO-049", ["经过", "几个月的精心筹备", "国际非遗展览会", "终于如期", "拉开帷幕"], "Thành ngữ 拉开帷幕", "经过几个月的精心筹备 làm trạng ngữ, chủ ngữ 国际非遗展览会 + 终于如期拉开帷幕."),
    ("H5WO-050", ["良好的", "倾听习惯", "不仅体现个人修养", "还能显著减少", "沟通中的误会"], "Cấu trúc 不仅…还能…", "Chủ ngữ (良好的倾听习惯) + 不仅体现个人修养 + 还能显著减少沟通中的误会."),
    ("H5WO-051", ["冷链物流技术的", "广泛普及", "让北方居民冬天也能", "品尝到新鲜的", "热带水果"], "Câu kiêm ngữ 让", "Chủ ngữ (冷链物流技术的广泛普及) + 让 + Tân ngữ (北方居民) + 冬天也能品尝到新鲜的热带水果."),
    ("H5WO-052", ["他", "把", "自己多年来收集的", "几百枚珍贵邮票", "全部捐赠给了博物馆"], "Câu chữ 把 + 捐赠给", "Chủ ngữ + 把 + Tân ngữ dài (自己多年来收集的几百枚珍贵邮票) + 全部捐赠给了博物馆."),
    ("H5WO-053", ["如果", "只顾着低头赶路", "我们很可能会", "错过沿途", "最迷人的风景"], "Điều kiện 如果…", "Vế giả thiết 如果只顾着低头赶路 đứng trước, vế kết quả 我们很可能会错过沿途最迷人的风景 đứng sau."),
    ("H5WO-054", ["专家建议", "大家每天坚持", "摄入足量的", "新鲜蔬菜", "和优质蛋白"], "Động từ 建议 + Tân ngữ vị ngữ", "专家建议 + 大家每天坚持摄入足量的新鲜蔬菜和优质蛋白."),
    ("H5WO-055", ["这部", "制作精良的纪录片", "以真实镜头", "记录了普通匠人的", "坚守与初心"], "Cấu trúc 以…记录…", "Chủ ngữ + Phương thức (以真实镜头) + 记录了 + Tân ngữ (普通匠人的坚守与初心)."),
    ("H5WO-056", ["为了", "避免数据意外丢失", "重要工作文件", "最好定期同步到", "云端硬盘中"], "Mục đích 为了避免…", "为了避免数据意外丢失 đặt đầu câu, theo sau là chủ ngữ 重要工作文件 + 最好定期同步到云端硬盘中."),
    ("H5WO-057", ["随着", "季节交替气温骤降", "大家外出时", "务必注意及时", "增添保暖衣物"], "Cấu trúc 随着…", "Bối cảnh 随着季节交替气温骤降 dẫn dắt lời nhắc 大家外出时务必注意及时增添保暖衣物."),
    ("H5WO-058", ["真正的自信", "并不是", "盲目自大", "而是清醒认识自己后的", "坦然与笃定"], "Cấu trúc 并不是…而是…", "Chủ ngữ (真正的自信) + 并不是盲目自大 + 而是清醒认识自己后的坦然与笃定."),
    ("H5WO-059", ["社区", "免费开办的", "智能手机培训班", "帮助许多老人跨越了", "数字鸿沟"], "Câu kiêm ngữ 帮助…跨越…", "Chủ ngữ (社区免费开办的智能手机培训班) + 帮助许多老人跨越了数字鸿沟."),
    ("H5WO-060", ["在", "陌生城市独自生活", "极大地锻炼了", "她独立解决问题的", "综合能力"], "Chủ ngữ động từ hóa", "在陌生城市独自生活 làm chủ ngữ + 极大地锻炼了 + Tân ngữ (她独立解决问题的综合能力)."),
    ("H5WO-061", ["这份", "手工制作的礼物", "虽然价格并不昂贵", "却凝聚着朋友", "满满的心意"], "Nhượng bộ 虽然…却…", "Chủ ngữ + 虽然价格并不昂贵 + 却凝聚着朋友满满的心意."),
    ("H5WO-062", ["科研人员", "历经十余年", "反复试验", "终于培育出了高产", "耐盐碱新稻种"], "Quá trình 历经…终于…", "Chủ ngữ (科研人员) + 历经十余年反复试验 + 终于培育出了高产耐盐碱新稻种."),
    ("H5WO-063", ["与其", "把旧书堆在角落", "落满灰尘", "不如整理出来捐给", "山区学校"], "Cấu trúc 与其…不如…", "与其把旧书堆在角落落满灰尘 + 不如整理出来捐给山区学校."),
    ("H5WO-064", ["阅读", "经典文学名著", "能够潜移默化地", "提升我们的审美修养", "与语言表达力"], "Thành ngữ 潜移默化地", "Chủ ngữ (阅读经典文学名著) + 能够潜移默化地 + 提升我们的审美修养与语言表达力."),
    ("H5WO-065", ["因为", "提前做好了应急预案", "面对突发的物流延误", "团队才得以", "从容应对"], "Nhân quả 因为…才得以…", "因为提前做好了应急预案 + 面对突发的物流延误 + 团队才得以从容应对."),
    ("H5WO-066", ["城市里", "随处可见的口袋公园", "为忙碌的市民", "提供了触手可及的", "绿色休闲空间"], "Cấu trúc 为…提供…", "Chủ ngữ (城市里随处可见的口袋公园) + 为忙碌的市民 + 提供了触手可及的绿色休闲空间."),
    ("H5WO-067", ["她", "一边细心记录", "实验数据的变化", "一边在笔记本上", "勾画出分析图表"], "Cấu trúc 一边…一边…", "Chủ ngữ (她) + 一边细心记录实验数据的变化 + 一边在笔记本上勾画出分析图表."),
    ("H5WO-068", ["过度包装", "不仅推高了", "商品的销售成本", "而且造成了严重的", "包装垃圾污染"], "Cấu trúc 不仅…而且…", "Chủ ngữ (过度包装) + 不仅推高了商品的销售成本 + 而且造成了严重的包装垃圾污染."),
    ("H5WO-069", ["想要", "在竞争中脱颖而出", "就必须持续更新", "自身的专业知识", "与实践技能"], "Cấu trúc 想要…就必须…", "Mục tiêu 想要在竞争中脱颖而出 + 条件 tất yếu 就必须持续更新自身的专业知识与实践技能."),
    ("H5WO-070", ["那场", "精彩纷呈的话剧演出", "凭借真挚的情感", "赢得了全场观众", "经久不息的掌声"], "Giới từ 凭借 + Động từ 赢得", "Chủ ngữ + 凭借真挚的情感 + 赢得了全场观众经久不息的掌声."),
    ("H5WO-071", ["父母", "应当鼓励孩子", "从小参与力所能及的", "日常家务", "劳动"], "Kiêm ngữ 鼓励…参与…", "Chủ ngữ (父母) + 应当鼓励孩子 + 从小参与力所能及的日常家务劳动."),
    ("H5WO-072", ["这条", "蜿蜒在山谷间的公路", "把沿途散落的", "几个传统村落", "紧密串联了起来"], "Câu chữ 把 + Bổ ngữ 起来", "Chủ ngữ + 把沿途散落的几个传统村落 + 紧密串联了起来."),
    ("H5WO-073", ["在", "高压快节奏的工作中", "学会适时停下来休息", "其实是一种", "难得的智慧"], "Bối cảnh 在…中 + Phán đoán 是", "在高压快节奏的工作中 + Chủ ngữ (学会适时停下来休息) + 其实是一种难得的智慧."),
    ("H5WO-074", ["这次", "跨国文化交流活动", "让各国青年有机会", "面对面分享彼此的", "艺术与美食"], "Kiêm ngữ 让…有机会…", "Chủ ngữ + 让各国青年有机会 + 面对面分享彼此的艺术与美食."),
    ("H5WO-075", ["无论是", "纸质书籍还是电子书", "只要内容优质", "都能给读者带来", "丰厚的精神滋养"], "Cấu trúc 无论是…还是…都…", "无论是纸质书籍还是电子书 + 只要内容优质 + 都能给读者带来丰厚的精神滋养."),
    ("H5WO-076", ["老林", "花费了整整三个月", "才把这件结构精巧的", "手工木雕作品", "打磨成型"], "Phó từ 才 nhấn mạnh thời gian dài", "Chủ ngữ (老林) + 花费了整整三个月 + 才把这件结构精巧的手工木雕作品打磨成型."),
    ("H5WO-077", ["购买", "包装食品之前", "翻看背面的配料表", "能帮你避开许多", "高糖高盐陷阱"], "Trạng ngữ 之前 + Kiêm ngữ 帮", "购买包装食品之前 + Chủ ngữ (翻看背面的配料表) + 能帮你避开许多高糖高盐陷阱."),
    ("H5WO-078", ["他的", "坦诚致歉与迅速补救", "不仅平息了客户的不满", "反而让双方的合作", "更加稳固"], "Cấu trúc 不仅…反而…", "Chủ ngữ + 不仅平息了客户的不满 + 反而让双方的合作更加稳固."),
    ("H5WO-079", ["每到深秋", "公园大道两旁的银杏树", "就会换上灿烂的", "金黄色", "盛装"], "Thời điểm 每到…就会…", "每到深秋 + Chủ ngữ (公园大道两旁的银杏树) + 就会换上灿烂的金黄色盛装."),
    ("H5WO-080", ["科学家们", "从蜂巢的六边形结构中", "获得了宝贵灵感", "设计出了更轻便的", "航空材料"], "Giới từ 从…中获得…", "Chủ ngữ (科学家们) + 从蜂巢的六边形结构中获得了宝贵灵感 + 设计出了更轻便的航空材料."),
    ("H5WO-081", ["只要", "把宏大目标拆解成", "清晰可执行的小步骤", "拖延症就能", "得到明显改善"], "Cấu trúc 只要…就…", "只要把宏大目标拆解成清晰可执行的小步骤 + 拖延症就能得到明显改善."),
    ("H5WO-082", ["那家", "坚持手工现做的点心铺", "每天早晨门前都", "排起了长长的", "等候队伍"], "Trạng ngữ thời gian + Câu tồn hiện", "Chủ ngữ + 每天早晨门前都 + 排起了长长的等候队伍."),
    ("H5WO-083", ["在", "信息纷繁复杂的网络时代", "具备独立辨别真伪的", "思考能力", "显得尤为关键"], "Cấu trúc 显得尤为…", "在信息纷繁复杂的网络时代 + Chủ ngữ (具备独立辨别真伪的思考能力) + 显得尤为关键."),
    ("H5WO-084", ["多亏", "对门阿姨及时联系物业", "暴雨那天我家阳台的", "窗户才没有", "进水受损"], "Cấu trúc 多亏…才…", "多亏对门阿姨及时联系物业 + 暴雨那天我家阳台的窗户才没有进水受损."),
    ("H5WO-085", ["音乐会", "结束以后", "观众们依然沉浸在", "悠扬动人的", "交响乐旋律之中"], "Cấu trúc 沉浸在…之中", "音乐会结束以后 + 观众们依然沉浸在悠扬动人的交响乐旋律之中."),
    ("H5WO-086", ["这批", "严格按照样品标准生产的", "优质服装", "已经顺利通过了", "全部质量检验"], "Định ngữ dài + 顺利通过", "Chủ ngữ (这批严格按照样品标准生产的优质服装) + 已经顺利通过了全部质量检验."),
    ("H5WO-087", ["相比", "昂贵的进口保健品", "均衡饮食与规律运动", "才是守护健康的", "根本之道"], "Cấu trúc 相比…才是…", "相比昂贵的进口保健品 + 均衡饮食与规律运动才是守护健康的根本之道."),
    ("H5WO-088", ["他", "利用通勤路上的碎片时间", "坚持收听外语播客", "半年内听力水平", "进步神速"], "Liên động 利用…坚持…", "Chủ ngữ (他) + 利用通勤路上的碎片时间坚持收听外语播客 + 半年内听力水平进步神速."),
    ("H5WO-089", ["古代工匠", "巧妙利用榫卯结构", "使得宏伟的木建筑", "能够历经数百年", "屹立不倒"], "Cấu trúc 使得…", "Chủ ngữ + 巧妙利用榫卯结构 + 使得宏伟的木建筑能够历经数百年屹立不倒."),
    ("H5WO-090", ["只有", "设身处地倾听用户痛点", "设计师才能打造出", "真正贴心实用的", "好产品"], "Cấu trúc 只有…才能…", "只有设身处地倾听用户痛点 + 设计师才能打造出真正贴心实用的好产品."),
    ("H5WO-091", ["近年来", "不少老旧工业厂房", "被成功改造为", "充满创意气息的", "艺术文创园区"], "Câu bị động 被改造为", "近年来 + 不少老旧工业厂房 + 被成功改造为充满创意气息的艺术文创园区."),
    ("H5WO-092", ["周末", "约上几位知心好友", "去郊外徒步看山景", "是缓解工作压力的", "绝佳方式"], "Cụm liên động làm chủ ngữ", "周末约上几位知心好友去郊外徒步看山景 + 是缓解工作压力的绝佳方式."),
    ("H5WO-093", ["那段", "在山区支教的难忘岁月", "不仅改变了孩子们的命运", "也重塑了她对", "人生价值的理解"], "Cấu trúc 不仅…也…", "Chủ ngữ + 不仅改变了孩子们的命运 + 也重塑了她对人生价值的理解."),
    ("H5WO-094", ["如果", "只看到别人在网上的光鲜瞬间", "而忽略背后的付出", "人就很容易", "陷入盲目焦虑"], "Giả thiết 如果…而…就…", "如果只看到别人在网上的光鲜瞬间而忽略背后的付出 + 人就很容易陷入盲目焦虑."),
    ("H5WO-095", ["为了", "让传统文化走进年轻人生活", "博物馆推出了许多", "既美观又实用的", "文创周边产品"], "Mục đích 为了让…", "为了让传统文化走进年轻人生活 + 博物馆推出了许多既美观又实用的文创周边产品."),
    ("H5WO-096", ["养成", "睡前远离电子屏幕的习惯", "能够显著提升", "我们的深度睡眠", "质量"], "Động từ làm chủ ngữ + 显著提升", "养成睡前远离电子屏幕的习惯 + 能够显著提升我们的深度睡眠质量."),
    ("H5WO-097", ["虽然", "初到陌生环境难免感到孤单", "但只要主动敞开心扉", "很快就能结识", "志同道合的朋友"], "Nhượng bộ 虽然…但只要…就…", "虽然初到陌生环境难免感到孤单 + 但只要主动敞开心扉 + 很快就能结识志同道合的朋友."),
    ("H5WO-098", ["这台", "采用节能技术的新空调", "运行起来几乎没有噪音", "而且耗电量比旧款", "降低了三成"], "Cấu trúc 而且…比…降低了", "Chủ ngữ + 运行起来几乎没有噪音 + 而且耗电量比旧款降低了三成."),
    ("H5WO-099", ["经过", "两轮耐心细致的友好谈判", "双方代表终于就", "长期供货价格", "达成了一致协议"], "Cấu trúc 就…达成协议", "经过两轮耐心细致的友好谈判 + 双方代表终于就长期供货价格达成了一致协议."),
    ("H5WO-100", ["面对", "同事善意的改进建议", "虚心接纳并及时修正", "远比固执己见", "更容易获得成长"], "So sánh 远比…更容易…", "面对同事善意的改进建议 + 虚心接纳并及时修正远比固执己见更容易获得成长."),
    ("H5WO-101", ["自然界中的", "每一处巧妙设计", "都为人类科技发明", "提供了源源不断的", "启发与灵感"], "Cấu trúc 为…提供…", "Chủ ngữ (自然界中的每一处巧妙设计) + 都为人类科技发明 + 提供了源源不断的启发与灵感."),
    ("H5WO-102", ["定期", "给手机相册清理冗余文件", "不仅能释放存储空间", "还能让珍贵回忆", "更加清晰有序"], "Cấu trúc 不仅能…还能…", "定期给手机相册清理冗余文件 + 不仅能释放存储空间 + 还能让珍贵回忆更加清晰有序."),
    ("H5WO-103", ["随着", "农村电商与物流网络完善", "越来越多优质土特产", "直接走上了全国消费者的", "日常餐桌"], "Cấu trúc 随着…", "随着农村电商与物流网络完善 + 越来越多优质土特产直接走上了全国消费者的日常餐桌."),
    ("H5WO-104", ["把", "复杂晦涩的科学原理", "讲得通俗生动", "考验的是学者真正的", "功底与表达能力"], "Câu chữ 把 làm chủ ngữ", "把复杂晦涩的科学原理讲得通俗生动 + 考验的是学者真正的功底与表达能力."),
    ("H5WO-105", ["无论", "科技发展到何种高度", "人与人之间真诚的", "情感温度始终是", "无可替代的"], "Cấu trúc 无论…始终…", "无论科技发展到何种高度 + 人与人之间真诚的情感温度始终是无可替代的."),
    ("H5WO-106", ["他", "每天坚持用十五分钟", "复盘当天的工作得失", "决策判断力因此", "变得越来越敏锐"], "Nhân quả …因此…", "Chủ ngữ (他) + 每天坚持用十五分钟复盘当天的工作得失 + 决策判断力因此变得越来越敏锐."),
    ("H5WO-107", ["那条", "贯通南北的生态绿道", "把公园、湿地和古村", "有机串联成了一幅", "流动的风景画"], "Câu chữ 把 + 串联成", "Chủ ngữ + 把公园、湿地和古村 + 有机串联成了一幅流动的风景画."),
    ("H5WO-108", ["与其", "事后因为仓促失误而懊悔", "不如在动手之前", "多花十分钟认真", "核对每一个细节"], "Cấu trúc 与其…不如…", "与其事后因为仓促失误而懊悔 + 不如在动手之前多花十分钟认真核对每一个细节."),
    ("H5WO-109", ["借助", "高清扫描与智能修复技术", "许多濒临损毁的古籍", "得以以数字形式", "长久保存下来"], "Giới từ 借助 + 得以", "借助高清扫描与智能修复技术 + 许多濒临损毁的古籍得以以数字形式长久保存下来."),
    ("H5WO-110", ["只要", "怀着一颗感恩与好奇的心", "我们就能在平淡日常中", "不断发现生活隐藏的", "温暖与美好"], "Cấu trúc 只要…就…", "只要怀着一颗感恩与好奇的心 + 我们就能在平淡日常中不断发现生活隐藏的温暖与美好."),
]

# --- Embedded: part_hsk6_bingju_faulty.py ---
# HSK 6 Bingju Faulty Corpus: 130 sentences across 8 official HSK 6 families (17+17+16*6 = 130)
# Format: (id, family, sentence, correction, explanation_vi)

HSK6_BINGJU_FAULTY = [
    # === 1. 搭配不当 (17) ===
    ("BJF-001", "搭配不当",
     "通过这次社会实践，同学们大大提高了学习态度。",
     "通过这次社会实践，同学们大大端正了学习态度。",
     "Lỗi kết hợp động–tân ngữ (搭配不当): '提高' không đi với '态度' (thái độ); phải dùng '端正学习态度'."),
    ("BJF-002", "搭配不当",
     "这部纪录片在国内外观众中发挥了极其深远的影响。",
     "这部纪录片在国内外观众中产生了极其深远的影响。",
     "Lỗi kết hợp (搭配不当): '发挥' đi với '作用/优势', không đi với '影响'; phải sửa thành '产生…影响' hoặc '扩大…影响'."),
    ("BJF-003", "搭配不当",
     "走进百年老茶馆，我们立刻看到了悠扬的古琴声。",
     "走进百年老茶馆，我们立刻听到了悠扬的古琴声。",
     "Lỗi kết hợp (搭配不当): '看到' (nhìn thấy) không thể kết hợp với '古琴声' (tiếng đàn); phải sửa thành '听到'."),
    ("BJF-004", "搭配不当",
     "新出台的政策显著改善了市民的消费水平。",
     "新出台的政策显著提高了市民的消费水平。",
     "Lỗi kết hợp (搭配不当): '改善' đi với '条件/环境/生活', còn '水平' (trình độ/mức) phải đi với '提高' hoặc '提升'."),
    ("BJF-005", "搭配不当",
     "全厂员工齐心协力，大大加快了产品质量和生产速度。",
     "全厂员工齐心协力，大大提高了产品质量，加快了生产速度。",
     "Lỗi một động từ ghép sai một trong hai tân ngữ (搭配不当): '加快' hợp với '速度' nhưng không đi được với '质量'."),
    ("BJF-006", "搭配不当",
     "这位资深教授多年来一直保持着严谨治学的优良作风和工作经验。",
     "这位资深教授多年来一直保持着严谨治学的优良作风，并积累了丰富的工作经验。",
     "Lỗi kết hợp (搭配不当): '保持' đi với '优良作风' nhưng không đi với '工作经验' (kinh nghiệm phải dùng '积累')."),
    ("BJF-007", "搭配不当",
     "社区志愿者们积极为独居老人营造了健康卫生的生活习惯。",
     "社区志愿者们积极帮助独居老人养成了健康卫生的生活习惯。",
     "Lỗi kết hợp (搭配不当): '营造' đi với '氛围/环境', còn '习惯' phải kết hợp với '养成'."),
    ("BJF-008", "搭配不当",
     "随着新能源汽车普及，我国汽车出口量不断完善。",
     "随着新能源汽车普及，我国汽车出口量不断增长。",
     "Lỗi kết hợp chủ–vị (搭配不当): '出口量' (sản lượng xuất khẩu) không thể '完善' (hoàn thiện); phải dùng '增长/扩大'."),
    ("BJF-009", "搭配不当",
     "这家百年老字号始终坚定地履行着工匠精神。",
     "这家百年老字号始终坚定地弘扬着工匠精神。",
     "Lỗi kết hợp (搭配不当): '履行' đi với '职责/义务/合同', còn '精神' phải đi với '弘扬/发扬'."),
    ("BJF-010", "搭配不当",
     "深秋的香山漫山红叶，真是一个游人如织的好季节。",
     "深秋的香山漫山红叶，真是一个游人如织的好地方。",
     "Lỗi kết hợp chủ ngữ và tân ngữ phán đoán (搭配不当): '香山' là địa điểm, không thể nói là '好季节' (mùa đẹp); phải đổi thành '好地方'."),
    ("BJF-011", "搭配不当",
     "他用坚定的目光和洪亮的声音，赢得了评委们的高度认可和目光。",
     "他用坚定的眼神和洪亮的声音，赢得了评委们的高度认可与赞赏。",
     "Lỗi kết hợp (搭配不当): '赢得' không đi với '目光' (ánh mắt), đồng thời lặp từ '目光'."),
    ("BJF-012", "搭配不当",
     "为了防范金融风险，监管部门进一步健全了信息发布速度。",
     "为了防范金融风险，监管部门进一步加快了信息发布速度。",
     "Lỗi kết hợp (搭配不当): '健全' đi với '制度/机制', không kết hợp với '速度'; phải dùng '加快' hoặc '提高'."),
    ("BJF-013", "搭配不当",
     "这首经典交响乐的旋律优美动听，给我们留下了极为美好的香味。",
     "这首经典交响乐的旋律优美动听，给我们留下了极为美好的印象。",
     "Lỗi kết hợp (搭配不当): Giai điệu âm nhạc không thể để lại '香味' (mùi hương); phải sửa thành '印象/回忆'."),
    ("BJF-014", "搭配不当",
     "经过三年刻苦钻研，研究小组终于解决了困扰行业多年的技术瓶颈和成本。",
     "经过三年刻苦钻研，研究小组终于突破了困扰行业多年的技术瓶颈，并降低了成本。",
     "Lỗi kết hợp (搭配不当): '解决' không đi được với '成本' (chi phí phải dùng '降低')."),
    ("BJF-015", "搭配不当",
     "这家科技企业推出了多项措施，有效缓解了员工的工作热情。",
     "这家科技企业推出了多项措施，有效激发了员工的工作热情。",
     "Lỗi kết hợp sai hướng nghĩa (搭配不当): '缓解' (làm dịu/giảm bớt) đi với '压力/疲劳', không đi với '热情'; phải dùng '激发'."),
    ("BJF-016", "搭配不当",
     "他从小就培养了热爱阅读和坚持晨跑的良好体质。",
     "他从小就养成了热爱阅读和坚持晨跑的良好习惯。",
     "Lỗi kết hợp (搭配不当): '热爱阅读' không tạo ra '体质' (thể chất); phải đổi thành '良好习惯' và dùng động từ '养成'."),
    ("BJF-017", "搭配不当",
     "在国际学术论坛上，各位专家就人工智能伦理问题发表了热烈讨论。",
     "在国际学术论坛上，各位专家就人工智能伦理问题展开了热烈讨论。",
     "Lỗi kết hợp (搭配不当): '发表' đi với '意见/演讲/论文', không đi với '讨论'; phải sửa thành '展开/进行了热烈讨论'."),

    # === 2. 语序不当 (17) ===
    ("BJF-018", "语序不当",
     "会议上，代表们热烈讨论并提出了这份年度改革方案。",
     "会议上，代表们提出并热烈讨论了这份年度改革方案。",
     "Lỗi đảo trật tự logic hành động (语序不当): Phải '提出' (đề xuất) phương án trước rồi mới '讨论' (thảo luận)."),
    ("BJF-019", "语序不当",
     "博物馆展出了两千多年前新出土的一批珍贵青铜礼器。",
     "博物馆展出了新出土的一批两千多年前的珍贵青铜礼器。",
     "Lỗi trật tự nhiều định ngữ (语序不当): '两千多年前' bổ nghĩa cho '青铜礼器' chứ không phải '新出土' (mới khai quật gần đây)."),
    ("BJF-020", "语序不当",
     "不仅他精通多国语言，而且对古代东方历史也有深入研究。",
     "他不仅精通多国语言，而且对古代东方历史也有深入研究。",
     "Lỗi vị trí chủ ngữ với liên từ (语序不当): Hai vế cùng chủ ngữ '他', nên '他' bắt buộc đứng TRƯỚC '不仅'."),
    ("BJF-021", "语序不当",
     "如果趁现在不抓紧检修设备，到了生产旺季就来不及了。",
     "如果不趁现在抓紧检修设备，到了生产旺季就来不及了。",
     "Lỗi vị trí phó từ phủ định (语序不当): '不' phải đứng trước cụm giới từ '趁现在' thành '如果不趁现在抓紧检修'."),
    ("BJF-022", "语序不当",
     "我们必须认真克服并随时发现日常管理中存在的漏洞。",
     "我们必须随时发现并认真克服日常管理中存在的漏洞。",
     "Lỗi đảo trật tự logic (语序不当): Phải '发现' (phát hiện) lỗ hổng trước rồi mới '克服' (khắc phục)."),
    ("BJF-023", "语序不当",
     "一位优秀的城市里来的青年建筑师主动参与了古村修缮。",
     "一位来自城市的优秀青年建筑师主动参与了古村修缮。",
     "Lỗi trật tự định ngữ (语序不当): Định ngữ chỉ xuất xứ ('来自城市的') phải đứng trước tính từ miêu tả ('优秀青年')."),
    ("BJF-024", "语序不当",
     "那篇报告文学广泛引起了社会各界人士的强烈关注。",
     "那篇报告文学引起了社会各界人士的广泛关注。",
     "Lỗi sai vị trí trạng ngữ/định ngữ (语序不当): '广泛' phải bổ nghĩa cho '关注' ('广泛关注'), không đặt làm trạng ngữ trước '引起'."),
    ("BJF-025", "语序不当",
     "因为昨天他没带雨伞，所以在回家的路上被淋成了落汤鸡。",
     "因为他昨天没带雨伞，所以在回家的路上被淋成了落汤鸡。",
     "Lỗi trật tự trạng ngữ thời gian và chủ ngữ trong câu cùng chủ ngữ (语序不当): '昨天' nên đặt sau chủ ngữ '他' hoặc '他因为昨天没带雨伞，所以在…'."),
    ("BJF-026", "语序不当",
     "专家团队全面评估、采集并整理了该流域的水质样本数据。",
     "专家团队采集、整理并全面评估了该流域的水质样本数据。",
     "Lỗi đảo trật tự quy trình khoa học (语序不当): Phải thu thập ('采集') → sắp xếp ('整理') → rồi mới đánh giá toàn diện ('全面评估')."),
    ("BJF-027", "语序不当",
     "把这项惠民政策不折不扣地没有落实到位，是导致群众不满的主因。",
     "没有把这项惠民政策不折不扣地落实到位，是导致群众不满的主因。",
     "Lỗi vị trí từ phủ định trong câu chữ 把 (语序不当): Phó từ phủ định '没有' bắt buộc đứng TRƯỚC chữ '把'."),
    ("BJF-028", "语序不当",
     "他在总结会上深刻反省了自己过去一年的工作失误，并受到了大家的肯定，得到了及时改正。",
     "他在总结会上深刻反省并及时改正了自己过去一年的工作失误，受到了大家的肯定。",
     "Lỗi đảo trật tự nhân quả giữa các vế câu (语序不当): Phải tự kiểm điểm và sửa sai trước rồi mới nhận được sự ghi nhận của mọi người."),
    ("BJF-029", "语序不当",
     "这是一本深入浅出的关于量子计算原理的畅销的科普读物。",
     "这是一本关于量子计算原理的深入浅出的畅销科普读物。",
     "Lỗi trật tự đa định ngữ (语序不当): Cụm giới từ chỉ chủ đề '关于量子计算原理的' phải đứng trước cụm miêu tả '深入浅出的'."),
    ("BJF-030", "语序不当",
     "许多外地游客在西湖边赞叹不止，流连忘返，并纷纷买票进入景区。",
     "许多外地游客纷纷买票进入景区，在西湖边赞叹不止，流连忘返。",
     "Lỗi đảo trình tự thời gian (语序不当): Phải mua vé vào khu danh thắng trước rồi mới ngắm cảnh tấm tắc lưu luyến."),
    ("BJF-031", "语序不当",
     "与会学者纷纷交换了各自的看法，在分组讨论开始之前就达成了最终共识并进行了激烈辩论。",
     "与会学者在分组讨论中交换了各自看法，经过激烈辩论后终于达成了最终共识。",
     "Lỗi trật tự logic sự kiện (语序不当): Không thể đạt đồng thuận cuối cùng trước khi bắt đầu thảo luận rồi mới tranh luận gay gắt."),
    ("BJF-032", "语序不当",
     "对于这种不良倾向，我们切忌不能掉以轻心，更应当从制度上加以防范和识别。",
     "对于这种不良倾向，我们绝不能掉以轻心，更应当从制度上加以识别和防范。",
     "Lỗi trật tự hành động (语序不当) kết hợp phủ định: Phải '识别' (nhận diện) trước rồi mới '防范' (phòng ngừa), đồng thời tránh '切忌不能'."),
    ("BJF-033", "语序不当",
     "新修的湿地公园成为周边居民早晚散步的一处不可多得的优雅的免费去处。",
     "新修的湿地公园成为周边居民早晚散步的一处不可多得的免费优雅去处。",
     "Lỗi trật tự định ngữ (语序不当): Thuộc tính phân loại '免费' thường đứng sát danh từ hoặc theo mạch chuẩn '一处优雅的免费好去处'; ở đây chồng 3 cụm '的' rối rắm và sai thứ tự ưu tiên."),
    ("BJF-034", "语序不当",
     "虽然天气异常寒冷，但是坚持每天早起晨跑的他仍然按时来到了操场，先做完冲刺再开始热身。",
     "虽然天气异常寒冷，但是坚持每天早起晨跑的他仍然按时来到操场，先热身再开始冲刺。",
     "Lỗi đảo trình tự vận động (语序不当): Phải khởi động ('热身') trước rồi mới chạy nước rút ('冲刺')."),

    # === 3. 成分残缺 (16) ===
    ("BJF-035", "成分残缺",
     "通过这次深入基层的调研活动，使年轻干部们更加了解了群众的实际需求。",
     "这次深入基层的调研活动，使年轻干部们更加了解了群众的实际需求。",
     "Lỗi thiếu chủ ngữ kinh điển (成分残缺): Dùng đồng thời '通过…' và '使…' làm câu mất chủ ngữ; cần bỏ '通过' hoặc bỏ '使'."),
    ("BJF-036", "成分残缺",
     "由于连日暴雨冲毁了山区公路，导致救灾物资运输车队不得不绕道前行。",
     "连日暴雨冲毁了山区公路，导致救灾物资运输车队不得不绕道前行。",
     "Lỗi thiếu chủ ngữ (成分残缺): Cặp '由于…导致…' khiến cả câu không có chủ ngữ; cần bỏ '由于' hoặc bỏ '导致'."),
    ("BJF-037", "成分残缺",
     "经过全校师生的共同努力，终于建成了这座功能齐全的现代体育中心。",
     "经过全校师生的共同努力，学校终于建成了这座功能齐全的现代体育中心。",
     "Lỗi thiếu chủ ngữ (成分残缺): '经过…' là cụm giới từ, vế sau thiếu chủ ngữ thực hiện hành động '建成' (cần thêm '学校' hoặc '我们')."),
    ("BJF-038", "成分残缺",
     "这项新型生物降解技术具有成本低、周期短、无二次污染。",
     "这项新型生物降解技术具有成本低、周期短、无二次污染的特点。",
     "Lỗi thiếu trung tâm ngữ của tân ngữ (成分残缺): Động từ '具有' đòi hỏi danh từ tân ngữ ở cuối như '的特点' hoặc '的优势'."),
    ("BJF-039", "成分残缺",
     "为了缓解早晚高峰交通拥堵，市政府近日推出了倡导市民绿色出行。",
     "为了缓解早晚高峰交通拥堵，市政府近日推出了倡导市民绿色出行的新举措。",
     "Lỗi thiếu tân ngữ của động từ '推出' (成分残缺): Phải bổ sung danh từ trung tâm như '的新举措' hoặc '的方案' ở cuối câu."),
    ("BJF-040", "成分残缺",
     "随着城市轨道交通网络的日益完善，为上班族的日常通勤带来了极大便利。",
     "城市轨道交通网络的日益完善，为上班族的日常通勤带来了极大便利。",
     "Lỗi thiếu chủ ngữ (成分残缺): Dùng giới từ '随着…' kết hợp '为…带来' làm mất chủ ngữ; cần bỏ '随着'."),
    ("BJF-041", "成分残缺",
     "在老师耐心细致的辅导下，让原本害怕写作文的小林逐渐找回了信心。",
     "在老师耐心细致的辅导下，原本害怕写作文的小林逐渐找回了信心。",
     "Lỗi thiếu chủ ngữ (成分残缺): Cấu trúc '在…下，让…' triệt tiêu chủ ngữ câu; cần xóa chữ '让'."),
    ("BJF-042", "成分残缺",
     "这家新开业的社区书店致力于为周边居民营造安静优雅的阅读。",
     "这家新开业的社区书店致力于为周边居民营造安静优雅的阅读环境。",
     "Lỗi thiếu trung tâm ngữ của tân ngữ (成分残缺): Động từ '营造' phải đi kèm danh từ '环境' hoặc '氛围' sau '阅读'."),
    ("BJF-043", "成分残缺",
     "针对当前老年人遭遇电信诈骗频发的现象，警方近期开展了专项宣传。",
     "针对当前老年人遭遇电信诈骗频发的现象，警方近期开展了专项宣传活动。",
     "Lỗi thiếu tân ngữ trung tâm sau '开展' (成分残缺): Động từ '开展' cần kết hợp với danh từ sự kiện như '活动/工作/行动'."),
    ("BJF-044", "成分残缺",
     "看了这部反映航天人默默奉献的影片，使全场观众无不为之动容。",
     "看了这部反映航天人默默奉献的影片，全场观众无不为之动容。",
     "Lỗi thiếu chủ ngữ (成分残缺): Vế đầu là cụm động từ '看了…' ghép với '使…' làm thiếu chủ ngữ; cần bỏ '使'."),
    ("BJF-045", "成分残缺",
     "这部新修订的法规明确了网络平台在保护未成年人隐私方面的义务和必须承担。",
     "这部新修订的法规明确了网络平台在保护未成年人隐私方面必须承担的责任和义务。",
     "Lỗi thiếu tân ngữ sau '承担' (成分残缺): Cụm '必须承担' bị cụt tân ngữ '责任' ở cuối câu."),
    ("BJF-046", "成分残缺",
     "当他们历经千辛万苦登上珠峰大本营时，被眼前壮丽的雪山日落震撼得说不出话来。",
     "他们历经千辛万苦登上珠峰大本营时，被眼前壮丽的雪山日落震撼得说不出话来。",
     "Lỗi thiếu chủ ngữ mệnh đề chính (成分残缺): Chủ ngữ '他们' bị nhốt trong trạng ngữ thời gian '当…时' khiến vế chính khuyết chủ ngữ."),
    ("BJF-047", "成分残缺",
     "博物馆此次特展不仅展出了珍贵书画，还专门设置了适合儿童参与的互动体验。",
     "博物馆此次特展不仅展出了珍贵书画，还专门设置了适合儿童参与的互动体验区。",
     "Lỗi thiếu danh từ trung tâm sau '设置' (成分残缺): '设置' phải đi với nơi chốn/hạng mục như '互动体验区' hoặc '互动体验项目'."),
    ("BJF-048", "成分残缺",
     "从大量临床病例的跟踪数据中，充分证明了规律运动对预防慢性病的显著价值。",
     "大量临床病例的跟踪数据，充分证明了规律运动对预防慢性病的显著价值。",
     "Lỗi thiếu chủ ngữ (成分残缺): Cụm giới từ '从…中' bọc mất chủ ngữ của động từ '证明'; cần bỏ '从…中'."),
    ("BJF-049", "成分残缺",
     "这款国产大型客机在研发过程中始终坚持自主创新、安全可靠、节能环保。",
     "这款国产大型客机在研发过程中始终坚持自主创新、安全可靠、节能环保的设计理念。",
     "Lỗi thiếu tân ngữ danh từ cho '坚持' (成分残缺): Phải bổ sung '的设计理念/原则' ở cuối câu."),
    ("BJF-050", "成分残缺",
     "经过严格筛选和专业培训，这批青年志愿者已经完全具备了服务国际大型赛事。",
     "经过严格筛选和专业培训，这批青年志愿者已经完全具备了服务国际大型赛事的能力。",
     "Lỗi thiếu tân ngữ của động từ '具备' (成分残缺): '具备' đòi hỏi danh từ '的能力/素质/条件' ở cuối câu."),

    # === 4. 成分赘余 (16) ===
    ("BJF-051", "成分赘余",
     "据统计，这座新建的跨海大桥全长大约三十六公里左右。",
     "据统计，这座新建的跨海大桥全长约三十六公里。",
     "Lỗi thừa từ lặp nghĩa (成分赘余): '大约' và '左右' đều chỉ ước lượng, không được dùng đồng thời trong một cụm."),
    ("BJF-052", "成分赘余",
     "听到这个幽默的故事，全场观众都忍不住忍俊不禁地笑了起来。",
     "听到这个幽默的故事，全场观众都忍俊不禁。",
     "Lỗi chồng nghĩa thành ngữ (成分赘余): Bản thân '忍俊不禁' đã mang nghĩa 'không nhịn được cười', dùng thêm '忍不住…地笑了起来' bị thừa nặng."),
    ("BJF-053", "成分赘余",
     "在野外登山徒步时，大家切忌不要随意采食不认识的野果。",
     "在野外登山徒步时，大家切忌随意采食不认识的野果。",
     "Lỗi thừa từ phủ định (成分赘余): '切忌' đã nghĩa là 'tuyệt đối tránh/đừng', thêm '不要' vừa thừa vừa dễ đảo ngược ý."),
    ("BJF-054", "成分赘余",
     "这两家企业的技术实力和市场份额悬殊很大，短期内难以抗衡。",
     "这两家企业的技术实力和市场份额悬殊，短期内难以抗衡。",
     "Lỗi lặp nghĩa với từ Hán cổ (成分赘余): '悬殊' vốn nghĩa là 'chênh lệch rất lớn', không dùng kèm '很大'."),
    ("BJF-055", "成分赘余",
     "夺冠后的女排姑娘们凯旋归来，受到了机场群众的热烈欢迎。",
     "夺冠后的女排姑娘们凯旋，受到了机场群众的热烈欢迎。",
     "Lỗi lặp nghĩa (成分赘余): '凯旋' đã có nghĩa là 'chiến thắng trở về', dùng thêm '归来' là trùng lặp."),
    ("BJF-056", "成分赘余",
     "面对突如其来的市场变化，当务之急是目前尽快调整产品结构。",
     "面对突如其来的市场变化，当务之急是尽快调整产品结构。",
     "Lỗi thừa từ chỉ thời gian (成分赘余): '当务之急' đã bao hàm nghĩa 'việc cấp bách hiện tại', thêm '目前' bị trùng lặp."),
    ("BJF-057", "成分赘余",
     "春日里的山谷漫山遍野到处都是盛开的映山红，美不胜收。",
     "春日里的山谷漫山遍野都是盛开的映山红，美不胜收。",
     "Lỗi trùng nghĩa (成分赘余): '漫山遍野' đã có nghĩa là 'khắp núi khắp đồng', thêm '到处' là thừa."),
    ("BJF-058", "成分赘余",
     "这座历经六百年风雨的木塔，其抗震设计可以堪称古代建筑史上的奇迹。",
     "这座历经六百年风雨的木塔，其抗震设计堪称古代建筑史上的奇迹。",
     "Lỗi thừa trợ động từ (成分赘余): '堪称' nghĩa là 'có thể xứng đáng gọi là', dùng thêm '可以' bị lặp nghĩa."),
    ("BJF-059", "成分赘余",
     "由于双方事前缺乏充分沟通，导致这次合作最终不欢而散，白白虚度了宝贵的半年时间。",
     "双方事前缺乏充分沟通，导致合作最终不欢而散，虚度了宝贵的半年时间。",
     "Lỗi trùng nghĩa (成分赘余): '虚度' đã mang nghĩa 'trải qua một cách uổng phí', thêm '白白' là thừa (ngoài ra cần bỏ '由于')."),
    ("BJF-060", "成分赘余",
     "他平时一贯总是严格要求自己，从不因为一点小成绩就骄傲自满。",
     "他平时一贯严格要求自己，从不因为一点小成绩就骄傲自满。",
     "Lỗi lặp phó từ (成分赘余): '一贯' và '总是' cùng nghĩa 'luôn luôn/trước sau như một', chỉ giữ lại một từ."),
    ("BJF-061", "成分赘余",
     "这部经典小说自出版以来，至今一直广受海内外读者的一致公认好评。",
     "这部经典小说自出版以来，一直广受海内外读者好评。",
     "Lỗi chồng nghĩa (成分赘余): '一致' và '公认' lặp nghĩa thừa với '广受…好评'."),
    ("BJF-062", "成分赘余",
     "为了给女儿过生日，爸爸特意亲手自己做了一桌精致的拿手菜。",
     "为了给女儿过生日，爸爸特意亲手做了一桌精致的拿手菜。",
     "Lỗi trùng đại từ/phó từ (成分赘余): '亲手' đã nghĩa là 'tự tay mình làm', thêm '自己' bị thừa."),
    ("BJF-063", "成分赘余",
     "这位老画家一生创作颇丰，但生前从未对外公开透露过自己的私下个人隐私。",
     "这位老画家一生创作颇丰，但生前从未对外公开透露过个人隐私。",
     "Lỗi lặp nghĩa nặng (成分赘余): '私下' và '个人' trùng nghĩa với '隐私' (bí mật riêng tư)."),
    ("BJF-064", "成分赘余",
     "进入腊月以后，超市里选购年货的顾客人山人海，显得非常十分热闹。",
     "进入腊月以后，超市里选购年货的顾客络绎不绝，显得十分热闹。",
     "Lỗi lặp phó từ mức độ (成分赘余): '非常' và '十分' không được đặt liền nhau trước cùng một tính từ."),
    ("BJF-065", "成分赘余",
     "这场意外断电事故造成全厂停工整整三个多小时以上。",
     "这场意外断电事故造成全厂停工三个多小时。",
     "Lỗi lặp từ ước lượng (成分赘余): '整整' mâu thuẫn với '多/以上', và '多' lại lặp nghĩa với '以上'."),
    ("BJF-066", "成分赘余",
     "老同学阔别二十年后在机场偶遇，大家不禁互相彼此寒暄了许久。",
     "老同学阔别二十年后在机场偶遇，大家彼此寒暄了许久。",
     "Lỗi lặp từ tương hỗ (成分赘余): '互相' và '彼此' đồng nghĩa, không dùng kề nhau."),

    # === 5. 结构混乱 (16) ===
    ("BJF-067", "结构混乱",
     "这次大型系统崩溃的根本原因，是由服务器长时间超负荷运转造成的。",
     "这次大型系统崩溃，是由服务器长时间超负荷运转造成的。",
     "Lỗi pha trộn cấu trúc câu (结构混乱/句式杂糅): Trộn giữa '原因是…' và '是由…造成的'."),
    ("BJF-068", "结构混乱",
     "本着为消费者健康负责为原则，公司决定主动召回全部瑕疵批次商品。",
     "本着为消费者健康负责的原则，公司决定主动召回全部瑕疵批次商品。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '本着…的原则' với '以…为原则'."),
    ("BJF-069", "结构混乱",
     "这部热播剧之所以能赢得如此高的收视率，是因为贴近百姓真实生活的原因。",
     "这部热播剧之所以能赢得如此高的收视率，是因为它贴近百姓真实生活。",
     "Lỗi pha trộn cấu trúc (结构混乱): Đã dùng '之所以…是因为…' thì không được thêm '的原因' ở cuối."),
    ("BJF-070", "结构混乱",
     "对于如何推进农村垃圾分类的问题上，与会专家提出了许多切实可行的建议。",
     "在如何推进农村垃圾分类的问题上，与会专家提出了许多切实可行的建议。",
     "Lỗi pha trộn khung giới từ (结构混乱): Trộn '对于…的问题' với '在…问题上'."),
    ("BJF-071", "结构混乱",
     "这家初创企业之所以能迅速打开海外市场，靠的是过硬的产品品质取得的。",
     "这家初创企业能迅速打开海外市场，靠的是过硬的产品品质。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '靠的是…' với '是通过…取得的'."),
    ("BJF-072", "结构混乱",
     "新编城市规划纲要围绕以建设绿色宜居街区为中心，统筹布局了公园和绿道。",
     "新编城市规划纲要以建设绿色宜居街区为中心，统筹布局了公园和绿道。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '围绕…展开' với '以…为中心'."),
    ("BJF-073", "结构混乱",
     "根据国家气象局最新发布的监测数据显示，今年夏季全国平均气温较常年偏高。",
     "国家气象局最新发布的监测数据显示，今年夏季全国平均气温较常年偏高。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '根据…（，）…' với '…显示…'; cần bỏ '根据' hoặc bỏ '显示'."),
    ("BJF-074", "结构混乱",
     "当听到救援队成功打通生命通道的消息后，令焦急守候的家属们喜极而泣。",
     "听到救援队成功打通生命通道的消息后，焦急守候的家属们喜极而泣。",
     "Lỗi pha trộn cấu trúc (结构混乱): Vừa mở đầu bằng trạng ngữ '当…后' vừa dùng cấu trúc khiến động '令…' làm đứt chủ ngữ."),
    ("BJF-075", "结构混乱",
     "这份行业白皮书的撰写工作，是由五家科研院所的三十余位专家共同参与编写而成的。",
     "这份行业白皮书是由五家科研院所的三十余位专家共同编写而成的。",
     "Lỗi chập chủ ngữ–vị ngữ (结构混乱): Chủ ngữ '撰写工作' không thể '编写而成'; phải bỏ '的撰写工作'."),
    ("BJF-076", "结构混乱",
     "经过广泛听取并采纳了社区居民的意见下，物业最终重新规划了非机动车停放区。",
     "在广泛听取并采纳社区居民的意见后，物业最终重新规划了非机动车停放区。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '经过…' với '在…下'."),
    ("BJF-077", "结构混乱",
     "这款便携净水器的主要成分是由食品级活性炭和超滤中空纤维膜配制而成。",
     "这款便携净水器的滤芯主要由食品级活性炭和超滤中空纤维膜制成。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '主要成分是…' với '由…制成'."),
    ("BJF-078", "结构混乱",
     "许多家长之所以对孩子沉迷网络游戏感到焦虑，其主要症结在于缺乏有效亲子陪伴所致。",
     "许多家长对孩子沉迷网络游戏感到焦虑，其主要症结在于缺乏有效亲子陪伴。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '症结在于…' với '是由…所致'."),
    ("BJF-079", "结构混乱",
     "此次非遗文化节旨在以弘扬传统手工艺为目的，吸引了上百位年轻设计师参展。",
     "此次非遗文化节旨在弘扬传统手工艺，吸引了上百位年轻设计师参展。",
     "Lỗi pha trộn cấu trúc (结构混乱): '旨在…' vốn đã mang nghĩa 'nhằm mục đích…', không được trộn với '以…为目的'."),
    ("BJF-080", "结构混乱",
     "高速铁路之所以具备准点率极高的优势，离不开精准调度系统的保障是分不开的。",
     "高速铁路之所以具备准点率极高的优势，是与精准调度系统的保障分不开的。",
     "Lỗi pha trộn cấu trúc (结构混乱): Trộn '离不开…' với '与…是分不开的'."),
    ("BJF-081", "结构混乱",
     "由于全球气候变暖加快了冰川消融速度，据环保组织估计，海平面上升恐将威胁沿海城市面临被淹风险。",
     "环保组织估计，全球气候变暖加快冰川消融，海平面上升恐将使沿海城市面临被淹风险。",
     "Lỗi chập cấu trúc (结构混乱/中途易辙): Trộn '威胁沿海城市' với '使沿海城市面临…风险'."),
    ("BJF-082", "结构混乱",
     "读者对这本历史随笔集给予了极高评价，认为它堪称一部融学术性与趣味性为一体的佳作所赞叹。",
     "读者对这本历史随笔集给予了极高评价，称赞它堪称一部融学术性与趣味性为一体的佳作。",
     "Lỗi pha trộn cấu trúc (结构混乱): Nửa đầu chủ động '认为它堪称…' nhưng cuối câu lại ghép đuôi bị động '所赞叹'."),

    # === 6. 表意不明 (16) ===
    ("BJF-083", "表意不明",
     "今天上午，几个学校的领导一起来到新建的实验楼参观调研。",
     "今天上午，几所学校的领导一起来到新建的实验楼参观调研。",
     "Lỗi mơ hồ nghĩa định ngữ (表意不明): '几个学校的领导' có thể hiểu là 'vài lãnh đạo của một trường' hoặc 'lãnh đạo của vài ngôi trường'."),
    ("BJF-084", "表意不明",
     "张明和他的大学室友周末一起去看望了他的中学语文老师。",
     "张明和他的大学室友周末一起去看望了张明的中学语文老师。",
     "Lỗi đại từ chỉ định mơ hồ (表意不明): Chữ '他' thứ hai không rõ chỉ Trương Minh hay chỉ người bạn cùng phòng đại học."),
    ("BJF-085", "表意不明",
     "昨晚深山里突发意外，那只咬死了猎人的狗迅速钻进密林消失不见了。",
     "昨晚深山里突发意外，那只把猎人的狗咬死的野兽迅速钻进密林消失不见了。",
     "Lỗi cấu trúc mơ hồ kinh điển (表意不明): '咬死了猎人的狗' có 2 cách hiểu trái ngược: (1) con chó cắn chết người thợ săn; (2) con vật nào đó cắn chết con chó của người thợ săn."),
    ("BJF-086", "表意不明",
     "小王上个月借小李五千块钱，至今还没有还清。",
     "小王上个月向小李借了五千块钱，至今还没有还清。",
     "Lỗi động từ hai chiều mơ hồ (表意不明): '小王借小李五千块钱' không rõ Tiểu Vương vay của Tiểu Lý hay cho Tiểu Lý vay."),
    ("BJF-087", "表意不明",
     "两个报社的资深记者在发布会现场就数据来源进行了深入追问。",
     "两家报社的资深记者在发布会现场就数据来源进行了深入追问。",
     "Lỗi mơ hồ phạm vi số lượng (表意不明): '两个报社的记者' có thể hiểu là '2 phóng viên của một tòa soạn' hoặc 'phóng viên của 2 tòa soạn'."),
    ("BJF-088", "表意不明",
     "会议通知写明，请所有部门负责人于周五下午四点前去财务室报销。",
     "会议通知写明，请所有部门负责人于周五下午四点以前到财务室报销。",
     "Lỗi tách cụm từ mơ hồ (表意不明): '四点前去' có thể đọc là 'trước 4 giờ đi' (四点前/去) hoặc 'đúng 4 giờ tới' (四点/前去)."),
    ("BJF-089", "表意不明",
     "在昨天的友谊赛中，红队大败蓝队，赢得了全场观众的热烈欢呼。",
     "在昨天的友谊赛中，红队大胜蓝队，赢得了全场观众的热烈欢呼。",
     "Lỗi từ gây hiểu nhầm (表意不明): '大败' có thể hiểu là 'thắng đậm' lẫn 'thua đậm' trong khẩu ngữ hiện đại; dùng '大胜' hoặc '击败' mới rõ ràng."),
    ("BJF-090", "表意不明",
     "县里派来的两位农技专家一到村口，就受到了村长和许多村民的热情接待，他连水都顾不上喝便下田查看苗情。",
     "县里派来的两位农技专家一到村口，就受到热情接待，他们连水都顾不上喝便下田查看苗情。",
     "Lỗi đại từ số ít mơ hồ (表意不明): Trước đó nhắc đến '两位专家' và '村长', chữ '他' ở vế sau không rõ chỉ ai."),
    ("BJF-091", "表意不明",
     "那家老店新推出的特色点心，连挑剔的美食评论家都说做不好吃。",
     "那家老店新推出的特色点心，连挑剔的美食评论家都说做得不好吃。",
     "Lỗi đa nghĩa do thiếu trợ từ (表意不明): '说做不好吃' có thể hiểu 'làm không ngon' hoặc 'nếu làm không khéo sẽ ăn không ngon'."),
    ("BJF-092", "表意不明",
     "三个工厂的技术骨干聚集在实验室里，反复测试新研发的环保涂料。",
     "三家工厂的技术骨干聚集在实验室里，反复测试新研发的环保涂料。",
     "Lỗi mơ hồ phạm vi số từ (表意不明): '三个工厂的技术骨干' không rõ là '3 kỹ sư nòng cốt của một nhà máy' hay 'kỹ sư của 3 nhà máy'."),
    ("BJF-093", "表意不明",
     "这批刚刚运抵港口的进口精密仪器，海关工作人员发现其中一部分没有按规定贴上中文标签，必须立即退回。",
     "这批刚刚运抵港口的进口精密仪器中，有一部分未按规定贴上中文标签，海关要求立即将该部分退回。",
     "Lỗi phạm vi đối tượng mơ hồ (表意不明): '必须立即退回' không rõ phải trả lại toàn bộ lô thiết bị hay chỉ trả lại phần thiếu nhãn."),
    ("BJF-094", "表意不明",
     "妹妹兴冲冲地跑进客厅说，她看见爸爸和叔叔在楼下修他那辆旧自行车。",
     "妹妹兴冲冲地跑进客厅说，她看见爸爸和叔叔在楼下修叔叔那辆旧自行车。",
     "Lỗi đại từ chỉ định mơ hồ (表意不明): '他那辆旧自行车' không rõ là xe đạp của bố hay của chú."),
    ("BJF-095", "表意不明",
     "这次社区公益演出由街道办和文化馆联合主办，除了邀请专业乐团，还安排了本地小学和中学的部分学生合唱。",
     "这次社区公益演出由街道办和文化馆联合主办，还安排了本地部分小学生和部分中学生共同合唱。",
     "Lỗi phạm vi định ngữ mơ hồ (表意不明): '本地小学和中学的部分学生' không rõ '部分' chỉ học sinh cấp hai hay cả cấp một lẫn cấp hai."),
    ("BJF-096", "表意不明",
     "老林走出车站时，一眼就认出了站在出站口焦急张望的哥哥的朋友。",
     "老林走出车站时，一眼就认出了站在出站口焦急张望的那位哥哥的好友。",
     "Lỗi mơ hồ người đang ngóng chờ (表意不明): '站在出站口焦急张望的哥哥的朋友' dễ gây rối ai đang đứng ngóng ở cổng ga — anh trai hay bạn của anh trai."),
    ("BJF-097", "表意不明",
     "新上任的部门主管宣布，今年年底将根据考核结果奖励优秀员工和实习生两千元。",
     "新上任的部门主管宣布，今年年底将根据考核结果向每位优秀员工和优秀实习生分别奖励两千元。",
     "Lỗi mơ hồ phạm vi thưởng (表意不明): Không rõ '两千元' là mức thưởng cho mỗi người hay tổng quỹ chia chung, và '优秀' có áp dụng cho cả thực tập sinh không."),
    ("BJF-098", "表意不明",
     "据目击者回忆，那辆失控的白色货车在十字路口撞伤了骑电动车的行人并逃离了现场，后来警方很快找到了他。",
     "据目击者回忆，那辆失控的白色货车撞伤骑车行人后逃离现场，警方很快抓获了肇事司机。",
     "Lỗi đại từ mơ hồ (表意不明): Cuối câu '找到了他' không rõ tìm thấy tài xế bỏ trốn hay người đi bộ bị thương."),

    # === 7. 不合逻辑 (16) ===
    ("BJF-099", "不合逻辑",
     "能否保持严谨细致的工作作风，是顺利完成这项重大科研任务的关键。",
     "保持严谨细致的工作作风，是顺利完成这项重大科研任务的关键。",
     "Lỗi bất đối xứng hai mặt – một mặt (不合逻辑/两面对一面): '能否' có hai mặt (có thể/không thể), vế sau '顺利完成' chỉ có một mặt tích cực."),
    ("BJF-100", "不合逻辑",
     "为了防止类似校园安全事故不再发生，学校全面升级了门禁管理系统。",
     "为了防止类似校园安全事故再次发生，学校全面升级了门禁管理系统。",
     "Lỗi phủ định kép đảo ngược nghĩa (不合逻辑): '防止…不再发生' nghĩa là 'ngăn không cho nó hết xảy ra' (tức mong nó xảy ra nữa); phải sửa '不再' thành '再次'."),
    ("BJF-101", "不合逻辑",
     "经过技术革新，这家工厂今年的生产能耗比去年足足降低了一倍。",
     "经过技术革新，这家工厂今年的生产能耗比去年足足降低了一半。",
     "Lỗi logic toán học (不合逻辑): Tăng có thể dùng '一倍' (gấp đôi), nhưng giảm ('降低/减少') KHÔNG BAO GIỜ dùng số lần '一倍' (giảm 100% là về 0); phải dùng phần trăm hoặc phân số '一半'."),
    ("BJF-102", "不合逻辑",
     "超市生鲜区整齐地摆放着各种新鲜水果、绿色蔬菜、苹果和西红柿。",
     "超市生鲜区整齐地摆放着苹果、西红柿等各种新鲜蔬果。",
     "Lỗi liệt kê bao hàm chéo (不合逻辑): '苹果' thuộc '水果' và '西红柿' thuộc '蔬菜', không được đặt ngang hàng liệt kê cùng cấp."),
    ("BJF-103", "不合逻辑",
     "班主任反复叮嘱同学们，切莫不要因为一次模拟考失利就丧失信心。",
     "班主任反复叮嘱同学们，切莫因为一次模拟考失利就丧失信心。",
     "Lỗi phủ định lặp làm lệch nghĩa (不合逻辑): '切莫' đã là 'tuyệt đối đừng', thêm '不要' thành phủ định hai lần sai logic."),
    ("BJF-104", "不合逻辑",
     "是否拥有充足的睡眠和均衡的营养，直接决定了青少年的健康成长。",
     "是否拥有充足的睡眠和均衡的营养，直接决定了青少年能否健康成长。",
     "Lỗi hai mặt – một mặt (不合逻辑): Vế đầu dùng '是否' (hai mặt), vế sau phải tương ứng '能否健康成长'."),
    ("BJF-105", "不合逻辑",
     "这家新开的图书馆藏书极为丰富，几乎所有古典文学名著全部都收录其中。",
     "这家新开的图书馆藏书极为丰富，绝大多数古典文学名著都收录其中。",
     "Lỗi tự mâu thuẫn phạm vi (不合逻辑): '几乎' (gần như) và '全部' (toàn bộ 100%) mâu thuẫn trực tiếp với nhau."),
    ("BJF-106", "不合逻辑",
     "夜深人静，整个住宅小区一片漆黑，只有三号楼顶层的几扇窗户还透出微弱灯光。",
     "夜深人静，住宅小区大多已熄灯入睡，只有三号楼顶层的几扇窗户还透出微弱灯光。",
     "Lỗi tự mâu thuẫn trước sau (不合逻辑): Trước đã khẳng định tuyệt đối '整个小区一片漆黑' (tối đen hoàn toàn), sau lại nói có vài cửa sổ sáng đèn."),
    ("BJF-107", "不合逻辑",
     "谁也不能否认，优秀的家庭教育对孩子性格养成难道不是至关重要的吗？",
     "谁也不能否认，优秀的家庭教育对孩子性格养成是至关重要的。",
     "Lỗi ba lớp phủ định đảo ngược chân lý (不合逻辑): '谁也不能否认' (phủ định kép = khẳng định) ghép thêm câu hỏi tu từ phủ định '难道不是…吗' làm ý câu bị lộn ngược."),
    ("BJF-108", "不合逻辑",
     "今年暑期档国产动画电影票房突破五十亿元，创下了近十年来前所未有的历史最高纪录。",
     "今年暑期档国产动画电影票房突破五十亿元，创下了近十年来的最高纪录。",
     "Lỗi mâu thuẫn thời gian (不合逻辑): '近十年来' (10 năm gần đây) mâu thuẫn trực tiếp với '前所未有' (chưa từng có trong suốt lịch sử)."),
    ("BJF-109", "不合逻辑",
     "经过半年的科学训练，小李的百米短跑成绩从十二秒五提高到了十三秒二。",
     "经过半年的科学训练，小李的百米短跑成绩从十三秒二提高到了十二秒五。",
     "Lỗi ngược logic thành tích chạy (不合逻辑): Chạy 100m thành tích tăng tiến nghĩa là thời gian phải NGẮN ĐI (13,2s → 12,5s), không thể lâu hơn."),
    ("BJF-110", "不合逻辑",
     "这次国际图书博览会吸引了来自亚洲、欧洲、美洲以及日本和法国的出版商参展。",
     "这次国际图书博览会吸引了来自亚洲、欧洲和美洲多个国家的出版商参展。",
     "Lỗi bao hàm chéo địa lý (不合逻辑): Nhật Bản nằm trong châu Á, Pháp nằm trong châu Âu, không thể liệt kê ngang hàng với các châu lục."),
    ("BJF-111", "不合逻辑",
     "在极端高温天气下，市民出门应尽量避免不要长时间在烈日下暴晒。",
     "在极端高温天气下，市民出门应尽量避免长时间在烈日下暴晒。",
     "Lỗi phủ định sai hướng (不合逻辑): '避免' đã mang nghĩa phủ định 'tránh', thêm '不要' làm đảo ngược thành 'tránh không phơi nắng'."),
    ("BJF-112", "不合逻辑",
     "由于新生产线采用了全自动智能机械臂，单件产品的制造工时缩短了三倍。",
     "由于新生产线采用了全自动智能机械臂，单件产品的制造工时缩短了三分之二。",
     "Lỗi toán học với '缩短' (不合逻辑): Giảm/rút ngắn ('缩短') không dùng số lần ('三倍'), phải dùng phân số hoặc phần trăm."),
    ("BJF-113", "不合逻辑",
     "据统计，该市今年上半年新能源汽车销量与去年同期相比，增长速度提高了约百分之二十左右。",
     "据统计，该市今年上半年新能源汽车销量与去年同期相比，增长了约百分之二十。",
     "Lỗi logic cụm '增长速度提高' kèm ước lượng trùng (不合逻辑/成分赘余): '约…左右' trùng lặp và mức tăng phải nói rõ '增长了约百分之二十' hoặc '增速提高了二十个百分点'."),
    ("BJF-114", "不合逻辑",
     "这份关于保护濒危野生动物的倡议书发出后，得到了全校师生的一致响应，只有少数同学持保留意见。",
     "这份关于保护濒危野生动物的倡议书发出后，得到了全校绝大多数师生的积极响应，只有少数同学持保留意见。",
     "Lỗi tự mâu thuẫn (不合逻辑): Đã nói '一致响应' (đồng lòng 100%) thì không thể có '少数同学持保留意见'."),

    # === 8. 关联词误用 (16) ===
    ("BJF-115", "关联词误用",
     "只要全队成员平时坚持刻苦训练，才能在决赛场上发挥出最佳水平。",
     "只有全队成员平时坚持刻苦训练，才能在决赛场上发挥出最佳水平。",
     "Lỗi ghép sai cặp liên từ (关联词误用): '只要' phải đi với '就' (điều kiện đủ); còn '才' (điều kiện cần) bắt buộc đi với '只有'."),
    ("BJF-116", "关联词误用",
     "只有把理论知识灵活运用到生产实践中，就能显著提升解决问题的能力。",
     "只要把理论知识灵活运用到生产实践中，就能显著提升解决问题的能力。",
     "Lỗi ghép sai cặp liên từ (关联词误用): '只有' phải đi với '才', còn '就' phải đi với '只要'."),
    ("BJF-117", "关联词误用",
     "不管外界环境多么复杂多变，尽管资金一度紧张，研发团队依然按期交出了满意答卷。",
     "尽管外界环境复杂多变，资金也一度紧张，但研发团队依然按期交出了满意答卷。",
     "Lỗi dùng lẫn '不管' và '尽管' (关联词误用): '不管' dùng cho điều kiện chưa xác định (đi với '都'), còn sự thật đã xảy ra phải dùng '尽管…但/依然…'."),
    ("BJF-118", "关联词误用",
     "虽然这篇散文篇幅不长，而且字里行间却饱含着对故乡的深切眷恋。",
     "虽然这篇散文篇幅不长，但是字里行间却饱含着对故乡的深切眷恋。",
     "Lỗi sai quan hệ chuyển ngoặt (关联词误用): '虽然' báo hiệu chuyển ngoặt phải đi với '但是/可是', không dùng liên từ tăng tiến '而且'."),
    ("BJF-119", "关联词误用",
     "与其在失败后一味抱怨运气不好，宁可静下心来认真查找自身的不足。",
     "与其在失败后一味抱怨运气不好，不如静下心来认真查找自身的不足。",
     "Lỗi ghép sai cặp liên từ lựa chọn (关联词误用): '与其' bắt buộc đi với '不如' (không đi với '宁可')."),
    ("BJF-120", "关联词误用",
     "既然你已经制定了详细的复习计划，即使每天只抽出一小时，也要认真执行。",
     "既然你已经制定了详细的复习计划，就应该每天坚持认真执行。",
     "Lỗi ghép sai vế hệ quả của '既然' (关联词误用): '既然' (đã… thì) đòi hỏi vế sau dùng '就/也应该' nối trực tiếp kết luận."),
    ("BJF-121", "关联词误用",
     "因为他从小在海边长大，因此游泳技术虽然比不过专业选手，但耐力极佳。",
     "他从小在海边长大，虽然游泳技术比不过专业选手，但耐力极佳。",
     "Lỗi lạm dụng và chồng chéo liên từ (关联词误用): '因为' thường đi với '所以' và ở đây vế sau không phải kết quả trực tiếp của '从小在海边长大' về việc 'kém vận động viên'."),
    ("BJF-122", "关联词误用",
     "即使今年天气异常干旱，可是山区的水库蓄水量依然保持在安全线以上。",
     "尽管今年天气异常干旱，可是山区的水库蓄水量依然保持在安全线以上。",
     "Lỗi nhầm liên từ giả thiết với thực tế (关联词误用): '即使' dùng cho giả thiết chưa xảy ra (đi với '也'); sự thật đã xảy ra ('今年异常干旱') phải dùng '尽管/虽然…可是…'."),
    ("BJF-123", "关联词误用",
     "无论遇到多大的挫折与质疑，他却始终没有动摇投身乡村教育的初心。",
     "无论遇到多大的挫折与质疑，他都始终没有动摇投身乡村教育的初心。",
     "Lỗi sai cặp liên từ (关联词误用): '无论' phải đi cùng '都/也', không kết hợp với phó từ chuyển ngoặt '却'."),
    ("BJF-124", "关联词误用",
     "这家百年书店不但坚持出售精选纸质书，而是定期举办面向社区的免费读书沙龙。",
     "这家百年书店不但坚持出售精选纸质书，而且定期举办面向社区的免费读书沙龙。",
     "Lỗi sai cặp liên từ tăng tiến (关联词误用): '不但' phải đi với '而且', không thể ghép với liên từ lựa chọn phủ định '而是'."),
    ("BJF-125", "关联词误用",
     "哪怕这座古桥历经数百年洪水冲刷，但它的石拱结构依然坚固如初。",
     "虽然这座古桥历经数百年洪水冲刷，但它的石拱结构依然坚固如初。",
     "Lỗi dùng '哪怕' (giả thiết) cho sự thật đã xảy ra và ghép sai '但' (关联词误用): Sự thật lịch sử phải dùng '虽然/尽管…但…'."),
    ("BJF-126", "关联词误用",
     "不是因为这道数学题本身过于偏僻难解，而是因为我们平时练习得还不够扎实，所以才没考好，况且题目很简单。",
     "这次没考好，不是因为题目过于偏僻，而是因为我们平时基础练习得不够扎实。",
     "Lỗi chồng chéo và mâu thuẫn liên từ '况且' (关联词误用): '况且' dùng bổ sung lý do tăng tiến cùng chiều, đặt sau cụm '不是…而是…' gây rối mạch lập luận."),
    ("BJF-127", "关联词误用",
     "宁可多花两天时间把每个数据反复核实清楚，不如仓促交稿后再被客户退回返工。",
     "宁可多花两天时间把每个数据反复核实清楚，也不愿仓促交稿后再被客户退回返工。",
     "Lỗi ghép sai cặp lựa chọn (关联词误用): '宁可' phải đi với '也不', không được ghép với '不如'."),
    ("BJF-128", "关联词误用",
     "既然明天下大雨，我们就要把原定的户外徒步活动改在室内体育馆举行。",
     "如果明天下大雨，我们就要把原定的户外徒步活动改在室内体育馆举行。",
     "Lỗi nhầm điều kiện giả thiết tương lai với sự thật đã định (关联词误用): '明天下大雨' là giả thiết chưa xảy ra, phải dùng '如果/要是' chứ không dùng '既然'."),
    ("BJF-129", "关联词误用",
     "由于新能源电池能量密度大幅提升，反而电动汽车的续航里程轻松突破了六百公里。",
     "由于新能源电池能量密度大幅提升，因此电动汽车的续航里程轻松突破了六百公里。",
     "Lỗi sai liên từ quan hệ nhân quả (关联词误用): Hai vế thuận chiều nhân–quả phải dùng '因此/所以', không thể dùng từ ngược chiều '反而'."),
    ("BJF-130", "关联词误用",
     "尽管你工作再忙、应酬再多，也要记得按时吃早饭、保护好肠胃。",
     "不管你工作再忙、应酬再多，都要记得按时吃早饭、保护好肠胃。",
     "Lỗi dùng '尽管' với câu điều kiện vô điều kiện có '再…再…' (关联词误用): Phải dùng '不管/无论…都/也…'."),
]

# --- Embedded: part_hsk6_bingju_clean.py ---
# HSK 6 Bingju Clean Corpus: 168 100%-grammatically-flawless academic/journalistic sentences
# STRICT ZERO-ERROR AUDIT: No missing subjects, no pleonasms, no two-sided/one-sided traps,
# no ambiguities, complete punctuation, formal modern Chinese.

HSK6_BINGJU_CLEAN = [
    "随着高速铁路网络日益完善，沿线城市之间的经贸往来与文化交流变得更加紧密高效。",
    "这项历时五年的气候观测研究，为科学家预测极端降水事件提供了翔实可靠的数据支撑。",
    "古代工匠在修建木结构建筑时巧妙运用榫卯工艺，使殿堂兼具稳固性与良好的抗震弹性。",
    "近年来，许多城市利用街区边角空地建起口袋公园，让居民推窗见绿、出门入园成为现实。",
    "面对复杂多变的国际市场环境，外贸企业唯有坚持技术创新与品质把控，方能行稳致远。",
    "数字高清扫描技术不仅延长了濒危古籍的保存期限，还为全球学者提供了便捷的检索渠道。",
    "心理学家指出，每天在自然绿地中安静散步二十分钟，有助于降低人体压力激素水平。",
    "这家老字号茶庄始终严把原料关，凭借清雅醇厚的品质在海内外茶客中赢得了良好口碑。",
    "为了缓解早晚高峰期的路面交通压力，多座大城市相继优化了地铁与社区微循环公交接驳。",
    "阅读经典文学作品能够拓宽人的精神视野，使我们在浮躁的时代里依然保有独立思考的能力。",
    "新型农业合作社将冷链物流直接引入田间地头，大幅降低了时令鲜果在长途运输中的损耗。",
    "科研团队经过数百次反复试验，终于攻克了新型固态电池在低温环境下衰减过快的难题。",
    "博物馆借助增强现实导览系统，让原本静置在展柜中的古代画卷以生动立体的形式呈现在观众面前。",
    "良好的团队协作不仅需要成员各司其职，更离不开坦诚及时的信息沟通与相互信任。",
    "自垃圾分类政策在全市推行以来，社区居民的环保意识显著增强，生活环境日趋整洁优美。",
    "二十四节气凝结了中华先民长期观察天文与物候的智慧，至今仍在影响人们的日常饮食与养生。",
    "在签署跨国贸易合同之前，法务人员仔细核对了交货周期、付款方式以及违约赔偿等核心条款。",
    "现代建筑设计师越来越注重引入自然采光与通风，以期在提升居住舒适度的同时降低建筑能耗。",
    "这所偏远山区小学组建的童声合唱团，不仅丰富了孩子们的课余生活，也点燃了他们内心的自信。",
    "营养学专家建议，日常膳食应当做到粗细搭配、荤素均衡，并尽量控制食盐与精制糖的摄入量。",
    "人工智能辅助诊断系统能够快速筛查海量医学影像，为临床医生制定精准治疗方案节省了宝贵时间。",
    "深秋时节，北方公园大道两旁的银杏树披上金黄外衣，吸引大批市民趁着周末前来漫步赏景。",
    "城市更新改造放弃了过去大拆大建的粗放模式，转而通过精细化微改造留住历史街区的原有风貌。",
    "与碎片化浏览短视频相比，沉下心来系统精读专业著作更能锻炼人的深度逻辑思维能力。",
    "为帮助老年群体顺利跨越数字鸿沟，社区志愿服务队定期在活动中心开设免费的智能手机应用课堂。",
    "这批远渡重洋的珍贵瓷器展品在恒温恒湿展厅内悉心陈列，向观众讲述着古代海上丝绸之路的繁华。",
    "职场沟通中，先耐心倾听对方诉求再提出建设性方案，往往比急于辩解更容易达成合作共识。",
    "沙漠治理团队结合滴灌技术与耐旱药材种植，成功探索出一条生态修复与农牧民增收并举的新路。",
    "睡眠医学研究表明，保持相对固定的入睡与起床时间，比周末长时间补觉更有利于维持生物钟稳定。",
    "这家独立书店虽面积不大，却因选书眼光独到、灯光柔和舒适而成为附近年轻人的精神栖息地。",
    "在全球能源转型的大背景下，风能、太阳能等可再生能源的装机规模近年来保持了稳健增长势头。",
    "那位年逾七旬的古籍修复师手持竹镊，以近乎苛刻的耐心将残破发脆的明代刻本一页页补缀完整。",
    "合理规划个人财务的第一步，是区分真实的生活需求与受促销气氛诱发的短暂消费冲动。",
    "新落成的沿海生态湿地保护区为南迁候鸟提供了安全的越冬栖息地，也带动了周边乡村生态旅游。",
    "高水平的学术讨论鼓励不同观点平等交锋，在严谨求证与理性回应中不断逼近客观真理。",
    "在国际物流通道畅通的今天，跨境电商让中小企业的特色手工艺品得以直接触达全球消费者。",
    "园艺爱好者发现，利用高层住宅的几平方米阳台种植薄荷和番茄，同样能够体验收获的喜悦。",
    "交响乐团走进高校举办公益普及音乐会，通过边演奏边讲解的方式拉近了古典音乐与青年的距离。",
    "长期坚持规律的有氧运动不仅能够增强心肺功能，还能有效改善睡眠质量、缓解焦虑情绪。",
    "经过多轮友好磋商，合作双方最终就新一代绿色包装材料的联合研发与推广应用达成了一致协议。",
    "在信息高度发达的网络时代，养成核实消息来源与多角度求证的习惯显得尤为可贵。",
    "江南水乡的传统民居依河而建，白墙黛瓦倒映在碧波之中，构成了独具韵味的东方建筑画卷。",
    "这份面向公众发布的年度体检白皮书，用客观详实的统计图表揭示了都市白领常见的健康隐患。",
    "真正成熟的职场人士懂得在繁忙工作中合理安排间歇休息，从而保持长期稳定的创造力。",
    "非物质文化遗产唯有融入当代人的生活审美与实用场景，才能在新时代焕发出持久的生命力。",
    "气象卫星与超级计算机的协同运作，使我国对台风路径和强降雨落区的提前预警更加精准。",
    "家庭教育中，父母以身作则的日常言行往往比反复的口头说教更能潜移默化地影响孩子成长。",
    "那座由废弃老工业厂房改造而成的文化创意园区，如今汇聚了设计工作室、剧场和特色书屋。",
    "语言学家通过田野调查抢救性记录了数十种濒危方言，为研究中华语言演变留下了珍贵语音档案。",
    "每逢春节前夕，全国各地的火车站与机场客流如织，无数游子怀着喜悦心情踏上返乡团圆之路。",
    "现代企业愈发重视供应链韧性建设，通过多元化布局与数字化预警来从容应对突发外部波动。",
    "这款全新设计的无障碍阅读软件支持语音播报与高对比度切换，极大便利了视障用户的日常学习。",
    "植物学家在横断山区考察时新发现了一种耐寒高山杜鹃，丰富了我国珍稀植物种质资源库。",
    "在商务谈判陷入僵局时，适时休会并重新梳理双方共同利益点，常常能为破局打开新的思路。",
    "各地中小学陆续将劳动实践纳入日常课程体系，引导学生在种植、烹饪和手工制作中体会劳动价值。",
    "优质普洱茶在通风干燥的仓储条件下历经岁月陈化，其茶汤色泽愈发红亮，滋味也越发醇厚绵柔。",
    "天文学家利用大型射电望远镜捕捉到了来自遥远星系的脉冲信号，为探索宇宙起源增添了重要线索。",
    "相比一味追求昂贵奢华的过度包装，简约雅致且可循环利用的环保礼盒正赢得越来越多消费者青睐。",
    "这位青年导演耗时三年深入西北高原采风，用质朴克制的镜头语言拍出了一部感人至深的佳作。",
    "海洋生态监测数据显示，全面休渔制度的严格落实使近海多种经济鱼类的种群数量得到明显恢复。",
    "面对学习过程中的阶段性瓶颈，保持平和心态并及时复盘方法，往往比盲目加倍熬夜更有成效。",
    "如今在许多大城市的街头巷尾，遍布着可供户外劳动者免费歇脚、饮水和热饭的暖心驿站。",
    "中国传统水墨画讲究虚实相生与恰到好处的留白，给观画者留下了广阔而深远的想象空间。",
    "随着远程办公模式逐渐普及，如何科学划定工作与个人生活的清晰界限成为职场人关注的新课题。",
    "农业科研人员培育出的节水抗旱小麦新品种，在降水稀少的半干旱地区依然取得了令人欣喜的高产。",
    "公共图书馆推出的全天候自助借还服务打破了时间限制，让热爱读书的市民随时都能畅游书海。",
    "在跨文化交流活动中，尊重彼此风俗礼仪并以开放包容的心态对话，是增进互信的重要前提。",
    "医学影像技术的不断革新，使许多早期微小病灶得以被及时检出，显著提高了患者的长期生存率。",
    "周末约上三五知己沿着城市滨江绿道骑行，既锻炼了体魄，又能在微风与阳光中彻底放松身心。",
    "这家制造业龙头企业通过引入工业机器人与智能质检系统，在提升良品率的同时减轻了工人负荷。",
    "考古工作者在长江下游一处史前遗址发掘出大量碳化稻谷，进一步印证了中国悠久的稻作文明史。",
    "养成睡前一小时远离电子屏幕的良好习惯，能够减少蓝光对褪黑素分泌的干扰，助力深度睡眠。",
    "在团队决策过程中，管理者主动倾听一线员工的真实反馈，有助于避免方案脱离实际落地场景。",
    "随着冷链仓储与航空快运网络日益密集，云南鲜花从采摘到摆上北方家庭花瓶往往只需一天左右。",
    "历史传记作品不仅还原了时代风云的波澜壮阔，也让我们看到先贤在逆境中坚守信念的精神力量。",
    "针对城市夏季热岛效应，规划部门通过打造通风廊道与立体屋顶绿化，有效改善了中心城区微气候。",
    "许多高校推出的线上公开课免费向社会开放，让渴望自我提升的终身学习者共享优质教育资源。",
    "在日常生活中践行低碳理念，可以从自带水杯、优先乘坐公共交通以及减少一次性餐具使用做起。",
    "那位经验丰富的老钟表匠在台灯下借助放大镜精细校对齿轮，让尘封数十年的旧怀表重焕生机。",
    "消费调研报告表明，当代年轻人在选购家居用品时更加看重实用耐用度、环保材质与简约美感。",
    "为了确保大型国际赛事顺利举行，数千名经过系统培训的高校志愿者在各个岗位上提供了周到服务。",
    "心理学研究显示，用文字诚实记录当下的焦虑情绪与应对措施，能够有效平复大脑的紧张反应。",
    "青藏高原上的野生动物迁徙通道设计充分考虑了藏羚羊的习性，实现了交通建设与生态保护的和谐共存。",
    "写好一篇议论文不仅需要鲜明准确的中心论点，更要依托严密的逻辑推理与翔实有力的事实论据。",
    "这家百年绸庄坚持童叟无欺的经营理念，哪怕遇到微小账目差错也主动追寻客户如数退还。",
    "我国自主研发的深海载人潜水器多次成功下潜至万米海沟，带回了珍贵的海底地质与生物样本。",
    "许多传统菜市场经过卫生环境整治与视觉美学改造后，既保留了亲民烟火气，又吸引了大批年轻顾客。",
    "学习一门新外语时，把生词放入真实对话情境中反复运用，比孤立地抄写单词表记忆效果好得多。",
    "在突发公共卫生或自然灾害面前，透明及时的权威信息发布是安定社会人心、凝聚抗灾合力的关键。",
    "福建永定的传统夯土楼不仅结构稳固抗震，其厚重墙体还具备冬暖夏凉和自动调节湿度的生态优势。",
    "随着人工智能大模型步入各行各业，具备跨学科视野与复杂问题解决能力的复合型人才愈发抢手。",
    "每逢秋分前后，稻浪翻金、瓜果飘香，神州大地处处洋溢着农民庆贺丰收的喜悦气息。",
    "在公开演讲中恰当运用两三秒的短暂停顿，既能给听众留出消化重点的空间，又能增强表达节奏感。",
    "城市地铁站加装盲文方向铭牌并保持盲道畅通无阻，细微之处彰显了一座现代化都市的人文关怀。",
    "长期低头伏案工作容易使颈椎承受过大压力，每隔一小时起身活动肩颈并远眺窗外大有裨益。",
    "这本由多位资深科普作家联手编著的天文入门指南，用浅显生动的插图解答了青少年的无数好奇。",
    "在推动乡村振兴的实践中，各地立足自身自然禀赋发展特色民宿与生态农业，避免了千村一面的同质化。",
    "一项跨国双语认知追踪研究指出，长期熟练使用两门以上语言有助于锻炼大脑执行功能、延缓认知衰老。",
    "经过半年多的协同攻关，工程师们成功将该款新能源商用车的电池快充时间压缩至三十分钟以内。",
    "走进苏州古典园林，移步换景的曲径回廊与借景入园的精巧布局，令人由衷赞叹古代造园艺术之高超。",
    "消费者在网购耐用家电时仔细翻看长期追评与售后服务细则，能够大大降低冲动下单后的退换纠纷。",
    "为了激发小学生的科学探索兴趣，科技馆专门开辟了可亲手操作声光电实验的趣味互动展区。",
    "在快节奏的生活中偶尔放慢脚步，给自己留出一个不设闹钟的闲适周末，有助于重拾内在平和。",
    "全球海洋塑料污染治理需要各国政府、生产企业与普通公民共同发力，从源头减量到末端回收形成闭环。",
    "这部改编自真实基层故事的话剧在巡演中场场爆满，演员真挚细腻的表演令现场观众频频落泪。",
    "数据可视化技术的成熟，使决策者能够通过简洁直观的动态图表迅速洞察复杂业务背后的增长趋势。",
    "在寒冷干燥的北方冬季，室内合理使用加湿器并多摄入富含维生素的新鲜蔬果，有助于保护呼吸道健康。",
    "从活字印刷术的发明到现代数字出版的兴起，知识传播载体的每一次革新都极大推动了人类文明进步。",
    "这位返乡创业的年轻设计师将传统竹编工艺融入现代家居灯具创作，使古老手艺成功走向国际设计展。",
    "面对激烈竞争，优秀的服务品牌始终将顾客体验放在首位，用真诚迅速的售后补救将危机转化为信任。",
    "定期为电脑和手机中的重要工作资料做好本地与云端双重备份，是防范意外硬件故障的明智之举。",
    "在草原生态保护区实行季节性轮牧休牧制度以来，曾经退化的天然草场重新恢复了生机勃勃的绿色。",
    "读一本优秀的人物传记犹如与智者促膝长谈，前人穿越低谷的坚韧品格总能赋予我们前行的勇气。",
    "随着国产大型邮轮和绿色电动船舶相继交付运营，我国高端船舶制造业的国际竞争力迈上了新台阶。",
    "社区居民自发认领并共同打理楼下荒地改建的共享菜园，让昔日素不相识的邻里结下了深厚情谊。",
    "语言翻译绝非简单的逐字对应替换，译者唯有准确把握原文文化语境，才能传达出自然传神的意韵。",
    "为了保护长江流域珍稀水生生物，沿江省市持续加强岸线生态修复，江豚逐浪的动人景象频频重现。",
    "科学合理的午间小憩控制在二十分钟左右为宜，既能迅速驱散困意，又不会因陷入深睡而醒后昏沉。",
    "高校图书馆与地方档案馆联合开展民国报刊数字化整理工程，让大批沉睡库房的史料重见天日。",
    "在选购包装食品时养成查看背面配料表和营养成分表的习惯，能帮家庭轻松避开隐形高糖高钠陷阱。",
    "许多青年插画师走街串巷绘制城市手绘地图，把隐藏在老巷深处的地道小吃与温暖人情定格在画纸上。",
    "面对陌生领域的专业挑战，敢于承认知识盲区并向行家虚心请教，是一个人持续精进的重要标志。",
    "夜间文化消费场景的不断丰富，不仅满足了市民下班后的精神休闲需求，也为城市服务业注入了新动能。",
    "古丝绸之路不仅是商队驼铃往来的贸易通途，更是东西方科技发明、艺术美学与农作物互鉴交融的桥梁。",
    "儿童在父母陪伴下参与择菜、洗米等力所能及的日常家务，既锻炼了动手能力，也养成了爱惜粮食的品德。",
    "随着北斗卫星导航系统在农业领域深入应用，装有自动导航的无人播种机实现了厘米级精准作业。",
    "一份条理清晰的会议纪要应当简明列出核心决议、责任分工与完成节点，以便会后各项工作高效推进。",
    "在喧嚣的都市中，越来越多上班族利用下班时间走进市民艺术夜校，在书画、古琴与陶艺中滋养心灵。",
    "植物工厂借助多层立体种植架和精准光谱调控，在大幅节约水土资源的同时保障了城市蔬菜的新鲜供应。",
    "心理辅导专家提醒家长，表扬孩子克服困难的努力过程与思考策略，比单纯夸奖聪明更能培养抗挫力。",
    "近年来国产科幻文学与影视作品屡获国际奖项，展现出中国创作者丰沛的科学想象力与人文情怀。",
    "在长途自驾出行前全面检查轮胎气压、刹车系统与雨刮器状态，是保障全家旅途平安的基础防线。",
    "传统宣纸历经百余道纯手工工序方得成型，凭借吸墨润泽、柔韧耐藏的特质被历代书画名家奉为至宝。",
    "在团队头脑风暴阶段鼓励大胆设想、暂缓过早否定，有助于打破思维定势并碰撞出意想不到的创意火花。",
    "城市滨水空间的开放改造拆除了阻隔视线的围墙，把开阔优美的江河岸线重新还给了广大市民。",
    "通过将大目标拆解为一个个门槛低、易执行的阶段性小任务，拖延症患者也能逐步建立起行动惯性。",
    "这部聚焦乡村教师数十年坚守讲台的纪实作品没有刻意煽情，却以真实细腻的日常片段打动了无数观众。",
    "在选购商业健康保险前逐条理清等待期、免赔额与理赔范围，才能确保关键时刻真正获得可靠保障。",
    "近年来流行的观光旅游专列采用夜行日游模式，让游客在舒适行程中一次领略高原雪山与草原风光。",
    "声音采集师背负专业录音器材深入原始雨林，为后人留存下许多珍贵且正在逐渐消逝的大自然原声。",
    "合理运用费曼学习法向他人用通俗语言复述复杂原理，可以迅速暴露自身理解薄弱的环节并加以巩固。",
    "面对客户投诉时，客服人员先保持平和态度耐心倾听并表达共情，往往能让原本剑拔弩张的局面迅速缓和。",
    "在设计面向老年人和左撇子群体的日常用品时，细微的人性化考量体现出一个社会真正的包容与温度。",
    "利用每周日晚上十五分钟复盘过去七天的得失与重点，能让人在忙碌生活中始终牢牢把握成长方向。",
    "许多大学开设的烹饪与营养实践选修课座无虚席，年轻学子在烟火气中学会了独立照料自己的一日三餐。",
    "随着环保循环理念深入人心，旧衣回收再造和二手书籍漂流平台正成为都市青年践行绿色生活的新风尚。",
    "在海拔数千米的高原地区旅行，采取分层穿衣法并放缓活动节奏，能够有效预防着凉和急性高原反应。",
    "优质纪录片以克制真诚的叙事镜头展现山河壮美与人间百态，成为当代观众拓展认知边界的重要窗口。",
    "现代物流无人机在地形陡峭的偏远山区大显身手，将紧急药品的配送耗时从数小时缩短至短短十几分钟。",
    "每逢端午佳节，各地江河上龙舟竞渡、鼓声震天，这项延续两千多年的民俗活动生动诠释了团结拼搏精神。",
    "科学家从蚂蚁高效通行的三车道法则中汲取灵感，正着力优化未来智慧城市自动驾驶车队的协同算法。",
    "学会在愤怒情绪爆发前刻意延迟回复并冷静沉淀一晚，常常能帮职场人保住来之不易的合作信任。",
    "在信息过载的时代，定期清理冗余软件通知、为深度工作划定免打扰时段，是守护个人专注力的有效策略。",
    "越来越多的博物馆开发出兼具历史底蕴与生活实用性的文创产品，让传统文化以轻盈活泼的姿态走进日常。",
    "定期邀请视障和听障群体参与公共空间与数字应用的无障碍测试，能让城市服务真正做到普惠每一个人。",
    "尽管电子支付快捷便利，但从小通过分类储蓄罐引导孩子管理零花钱，依然是极具实效的家庭财商启蒙。",
    "在气候干燥的秋冬季节，泡上一壶温润柔和的全发酵红茶，既能暖胃生津，又能舒缓整日工作的疲惫。",
    "当年轻人勇敢接纳自身不完美并相信能力可通过学习持续成长时，内心便会生发出踏实而持久的自信。",
    "古老的皮影艺术通过与现代动漫和校园手工课跨界融合，在当代青少年群体中重新焕发出勃勃生机。",
    "毕业季校园里的二手跳蚤市场不仅促成了闲置物品的绿色循环，更寄托了学长学姐对学弟学妹的温暖祝福。",
    "每晚睡前花五分钟记录当天三件令人欣喜的小事，有助于温和纠偏大脑的负面偏好并提升日常幸福感。",
    "在野外登山或林间露营结束后自觉带走全部垃圾，是每一位户外运动爱好者理应坚守的基本生态伦理。",
    "随着中欧班列开行频次稳步加密，亚欧大陆腹地的贸易往来更加高效畅通，为沿线经济注入了强劲活力。",
    "一份出色的求职面试表现，既来自对过往项目成果的清晰提炼，也体现在结尾反问环节所展现的真诚思考。",
    "那些历经数百年风雨依然巍然屹立的古代石拱桥，无声诉说着中国古代桥梁工程技术的卓越成就。",
    "在快餐与慢食并存的现代餐饮格局中，餐厅设计师巧妙运用不同饱和度的色彩来引导顾客的消费节奏。",
    "当科研人员把论文写在广袤田野大地上时，实验室里的前沿育种成果便化作了千家万户餐桌上的丰盛口粮。",
    "无论人工智能技术发展到何种高度，人类独有的共情能力、审美直觉与道德担当始终具有不可替代的价值。",
]

# --- Embedded: part_hsk6_cloze_phrases_a.py ---
# HSK 6 Phrase Cloze Part A: 21 passages (H6CP-001 .. H6CP-021)
# H6CP-001..014 have 4 blanks each (Group 0 -> 4 blanks/exam); H6CP-015..021 have 3 blanks each (Group 1 start)

HSK6_CLOZE_A = [
    {
        "id": "H6CP-001", "topic": "Bảo tồn cổ thư",
        "text": "古籍是中华文明绵延数千年的珍贵载体，然而历经战乱、虫蛀与纸张自然酸化，许多传世善本已处于（1）的危急境地。面对浩如烟海的受损文献，传统手工修复虽然精妙绝伦，但培养一名合格修复师周期漫长，效率终究（2）。近年来，各大图书馆积极引入人工智能多光谱成像与高精数字化建档技术，不仅将残卷上的褪色字迹清晰还原，更让昔日深藏密室的孤本得以化身“云端典籍”，面向全球研究者免费开放。科技与人文的深度携手，既为脆弱古籍筑起一道坚固防线，也让沉睡千年的先贤智慧在当代社会重新（3），真正实现了文化血脉的（4）。",
        "blanks": [
            {"idx": 1, "options": ["岌岌可危", "摇摇欲坠", "危言耸听", "居安思危"], "answer": "岌岌可危", "explanation_vi": "'岌岌可危' (nguy cấp treo sợi tóc) chuyên dùng cho tình cảnh hiểm nghèo cần cứu gấp; '摇摇欲坠' thường tả công trình/chính quyền."},
            {"idx": 2, "options": ["杯水车薪", "微不足道", "力不从心", "寥寥无几"], "answer": "杯水车薪", "explanation_vi": "'杯水车薪' (một chén nước dập xe củi cháy) diễn tả sức người thủ công quá nhỏ bé trước biển cổ thư hư hại."},
            {"idx": 3, "options": ["焕发生机", "重见天日", "脱颖而出", "欣欣向荣"], "answer": "焕发生机", "explanation_vi": "'重新焕发生机' (bừng lại sức sống mới) là cụm văn viết cố định HSK 6."},
            {"idx": 4, "options": ["薪火相传", "一脉相承", "源远流长", "推陈出新"], "answer": "薪火相传", "explanation_vi": "'薪火相传' (ngọn lửa nối truyền qua các thế hệ) khớp hoàn toàn với '文化血脉'."}
        ]
    },
    {
        "id": "H6CP-002", "topic": "Trí tuệ quản trị đô thị",
        "text": "超大型城市的精细化治理，从来不是一道可以靠简单行政命令解决的单选题，而是一场考验远见与耐心的系统工程。过去某些地区在城市建设中盲目追求宏大奇观，大拆大建的粗放做法不仅耗资巨大，更让原本独具韵味的街区变得（1）。如今，城市规划理念正发生深刻转向：“微更新”与“绣花功夫”成为共识。从打通断头路、增设口袋公园，到为老旧小区加装电梯，每一项看似不起眼的举措都在精准回应市民的（2）。实践证明，唯有把“以人为本”的尺度落到实处，让效率与温度（3），现代化都市才能真正成为居民安居乐业、心有所归的（4）。",
        "blanks": [
            {"idx": 1, "options": ["千篇一律", "大同小异", "如出一辙", "一成不变"], "answer": "千篇一律", "explanation_vi": "'千篇一律' (rập khuôn một kiểu giống hệt nhau) chuẩn xác khi phê bình kiến trúc đô thị mất bản sắc."},
            {"idx": 2, "options": ["急难愁盼", "迫在眉睫", "燃眉之急", "当务之急"], "answer": "急难愁盼", "explanation_vi": "'回应市民的急难愁盼' (đáp ứng những bức xúc khó khăn mong mỏi thiết thân của người dân) là cụm danh từ báo chí chuẩn."},
            {"idx": 3, "options": ["相得益彰", "并行不悖", "相辅相成", "齐头并进"], "answer": "相得益彰", "explanation_vi": "'效率与温度相得益彰' (hiệu suất và sự ấm áp bổ trợ tôn vinh lẫn nhau)."},
            {"idx": 4, "options": ["理想家园", "世外桃源", "安身立命", "人间天堂"], "answer": "理想家园", "explanation_vi": "'心有所归的理想家园' (mái ấm lý tưởng để lòng hướng về) khớp ngữ pháp danh ngữ trung tâm."}
        ]
    },
    {
        "id": "H6CP-003", "topic": "Tinh thần khoa học",
        "text": "重大基础科学突破往往需要漫长的蛰伏期，绝非一朝一夕之功。然而在浮躁的考核风气影响下，部分研究者急于求成，热衷于追逐短平快的热门议题，对需要十年磨一剑的冷门根基课题却（1）。回顾人类科技史，从青霉素的偶然发现到引力波的最终证实，无一不是科学家在质疑与冷遇中（2）、甘坐冷板凳换来的硕果。近年来，我国科研评价体系正大刀阔斧地破除“唯论文数量论”，为潜心攻关的青年学者提供长期稳定的经费支持，鼓励他们敢于挑战“无人区”、包容探索过程中的合理失误。唯有营造宽容失败、崇尚真知的学术生态，原始创新能力才能真正（3），为长远发展提供源源不断的（4）。",
        "blanks": [
            {"idx": 1, "options": ["敬而远之", "望而却步", "避之不及", "视而不见"], "answer": "望而却步", "explanation_vi": "'对冷门根基课题望而却步' (chùn bước ngại khó trước đề tài nền tảng lâu năm)."},
            {"idx": 2, "options": ["矢志不渝", "一意孤行", "固执己见", "锲而不舍"], "answer": "矢志不渝", "explanation_vi": "'矢志不渝' (kiên định chí hướng không đổi) mang sắc thái ca ngợi cao quý hợp với khoa học gia."},
            {"idx": 3, "options": ["厚积薄发", "突飞猛进", "势如破竹", "脱胎换骨"], "answer": "厚积薄发", "explanation_vi": "'厚积薄发' (tích lũy dày dặn rồi bùng phát mạnh mẽ) đối ứng hoàn hảo với '漫长的蛰伏期'."},
            {"idx": 4, "options": ["内生动力", "强劲引擎", "核心要素", "不竭源泉"], "answer": "内生动力", "explanation_vi": "'源源不断的内生动力' (động lực nội sinh không ngừng) là thuật ngữ kinh tế–khoa học chuẩn HSK 6."}
        ]
    },
    {
        "id": "H6CP-004", "topic": "Giao thương bền vững",
        "text": "随着全球产业链加速重构，单纯依靠低廉人力成本赢得国际订单的时代已（1）。一批敏锐的中国外贸制造企业主动跳出价格战的恶性泥潭，转而在材料研发、工业设计与绿色低碳工艺上苦练内功。面对欧美市场日趋严苛的碳足迹核查标准，他们没有消极抱怨，而是率先引进屋顶光伏与全流程溯源系统，将环保合规从沉重负担转化为差异化的市场（2）。事实证明，在瞬息万变的国际商海中，唯有主动（3）、以质取胜的企业，才能穿越经济周期的惊涛骇浪，在全球价值链中稳步迈向（4）。",
        "blanks": [
            {"idx": 1, "options": ["一去不复返", "烟消云散", "成为过去", "销声匿迹"], "answer": "一去不复返", "explanation_vi": "'时代已一去不复返' (thời đại đã một đi không trở lại) là cấu trúc trang trọng cực chuẩn."},
            {"idx": 2, "options": ["竞争壁垒", "核心优势", "敲门砖", "护城河"], "answer": "竞争壁垒", "explanation_vi": "'转化为差异化的市场竞争壁垒' (biến thành rào cản cạnh tranh khác biệt khó bị sao chép)."},
            {"idx": 3, "options": ["求新求变", "顺水推舟", "见风使舵", "随机应变"], "answer": "求新求变", "explanation_vi": "'主动求新求变' (chủ động đổi mới và biến chuyển) mang nghĩa tích cực; '见风使舵' mang nghĩa tiêu cực."},
            {"idx": 4, "options": ["中高端", "制高点", "新台阶", "最前沿"], "answer": "中高端", "explanation_vi": "'在全球价值链中迈向中高端' (tiến lên phân khúc trung-cao cấp trong chuỗi giá trị toàn cầu) là cụm cố định."}
        ]
    },
    {
        "id": "H6CP-005", "topic": "Nghệ thuật kiến trúc gỗ cổ",
        "text": "屹立于山西应县的辽代释迦塔，高达六十余米，通体由数万根木构件严丝合缝地咬合搭建而成，全塔竟然未用一颗铁钉。近千年来，它历经数十次强烈地震和战火洗礼，虽略有倾斜却始终（1），堪称世界木构建筑史上的奇迹。现代结构工程师通过三维激光扫描揭示了其千年不倒的奥秘：层层叠叠的斗拱宛如精密的弹簧减震器，在剧烈晃动时通过构件间的微小错动与摩擦，巧妙将地震释放的巨大破坏力（2）。这种顺应力学规律、刚柔相济的营造智慧，不仅令当代建筑界（3），也为现代高层抗震设计提供了跨越千年的（4）。",
        "blanks": [
            {"idx": 1, "options": ["巍然屹立", "安然无恙", "稳如泰山", "坚不可摧"], "answer": "巍然屹立", "explanation_vi": "'巍然屹立' (sừng sững hiên ngang) chuyên dùng miêu tả tháp cổ, tượng đài, công trình cao lớn."},
            {"idx": 2, "options": ["化解于无形", "一扫而空", "消磨殆尽", "化险为夷"], "answer": "化解于无形", "explanation_vi": "'将破坏力化解于无形' (hóa giải lực phá hủy một cách vô hình nhờ cơ chế giảm chấn)."},
            {"idx": 3, "options": ["叹为观止", "拍手称快", "赞不绝口", "大开眼界"], "answer": "叹为观止", "explanation_vi": "'令当代建筑界叹为观止' (khiến giới kiến trúc đương đại thán phục tột bậc)."},
            {"idx": 4, "options": ["灵感启迪", "操作蓝图", "直接范本", "理论公式"], "answer": "灵感启迪", "explanation_vi": "'跨越千年的灵感启迪' (nguồn cảm hứng khai mở vượt thời gian) phù hợp vai trò tham khảo của kiến trúc cổ."}
        ]
    },
    {
        "id": "H6CP-006", "topic": "Phản tư thời đại số",
        "text": "推荐算法的精准投喂，让人们打开手机就能立刻看到最合胃口的新闻、视频与商品，极大降低了信息获取成本。但硬币的另一面同样不容忽视：当我们长期沉浸在算法精心编织的“舒适区”里，视线所及全是对自身固有观点的不断印证，不同立场的声音被悄然过滤，不知不觉间便陷入了狭隘的（1）。长此以往，公共讨论极易滑向非黑即白的极端对立，社会共识的达成变得愈发（2）。破除这种隐形束缚，既需要平台优化机制、主动引入多元视角，更需要每位网民保持清醒的媒介素养，有意识地跳出习惯圈层，去倾听那些略显刺耳却发人深省的（3），让理性与包容重新成为网络空间的（4）。",
        "blanks": [
            {"idx": 1, "options": ["信息茧房", "井底之蛙", "画地为牢", "一叶障目"], "answer": "信息茧房", "explanation_vi": "'陷入狭隘的信息茧房' (rơi vào buồng vang/kén thông tin hẹp hòi) là thuật ngữ truyền thông học chuẩn."},
            {"idx": 2, "options": ["举步维艰", "难上加难", "遥不可及", "步履蹒跚"], "answer": "举步维艰", "explanation_vi": "'达成共识变得举步维艰' (việc đạt đồng thuận trở nên hết sức gian nan)."},
            {"idx": 3, "options": ["异质声音", "反对意见", "批评言论", "逆耳忠言"], "answer": "异质声音", "explanation_vi": "'异质声音' (những tiếng nói đa chiều/khác biệt) đối ứng chuẩn xác với thuật ngữ '信息茧房'."},
            {"idx": 4, "options": ["底色", "主流", "基调", "核心"], "answer": "底色", "explanation_vi": "'成为网络空间的底色' (trở thành gam màu nền bản chất của không gian mạng) rất giàu văn phong HSK 6."}
        ]
    },
    {
        "id": "H6CP-007", "topic": "Bảo vệ dòng sông mẹ",
        "text": "长江流域养育了中国近三分之一的人口，但过去数十年间，由于沿江工业废水偷排、过度捕捞与湿地围垦，江中鱼类资源急剧衰退，曾经随处可见的长江江豚一度沦为比大熊猫还要稀少的极危物种。面对日益严峻的生态警钟，沿江各省市痛定思痛，果断按下过度开发的暂停键，全面实施长江十年禁渔，并铁腕整治排污口、推进岸线复绿。短短几年过去，一幅令人振奋的生态画卷正徐徐展开：江水清澈度大幅提升，许多销声匿迹多年的珍稀鱼种重新现身，成群江豚在碧波间（1）的动人画面屡屡刷屏网络。这场声势浩大的大保护实践再次（2）：生态环境一旦遭到破坏，修复之路往往（3）；唯有常怀敬畏之心、坚持绿色发展，人与自然才能长久（4）。",
        "blanks": [
            {"idx": 1, "options": ["逐浪嬉戏", "生龙活虎", "自由自在", "欢呼雀跃"], "answer": "逐浪嬉戏", "explanation_vi": "'成群江豚在碧波间逐浪嬉戏' (đàn cá heo sông nô đùa đuổi sóng trên làn nước biếc) tả cảnh chuẩn xác sinh động."},
            {"idx": 2, "options": ["昭示", "显示", "宣布", "披露"], "answer": "昭示", "explanation_vi": "'大保护实践再次昭示' (thực tiễn bảo vệ lớn một lần nữa minh chứng rõ ràng chân lý) rất trang trọng."},
            {"idx": 3, "options": ["任重道远", "漫长曲折", "道阻且长", "事倍功半"], "answer": "道阻且长", "explanation_vi": "'修复之路往往道阻且长' (con đường phục hồi thường đầy trắc trở và dài đằng đẵng)."},
            {"idx": 4, "options": ["和谐共生", "相安无事", "互利共赢", "携手同行"], "answer": "和谐共生", "explanation_vi": "'人与自然和谐共生' (con người và thiên nhiên chung sống hài hòa) là cụm cố định sinh thái học."}
        ]
    },
    {
        "id": "H6CP-008", "topic": "Sức sống của thủ công sơn mài",
        "text": "大漆又称生漆，是从漆树割取的天然树脂，耐酸碱、防潮防腐，中国人使用大漆的历史可追溯至八千年前。制作一件传统漆器需要经过髹涂、阴干、打磨、推光等数十道繁琐工序，动辄耗时数月甚至数年，且生漆极易引发过敏，因此愿意（1）潜心学艺的年轻人曾一度寥寥无几。可喜的是，近年来一批兼具传统功底与现代设计思维的青年漆艺师，正尝试打破漆器仅限于博物馆陈列或高价摆件的（2）。他们将温润深邃的大漆工艺巧妙运用于保温杯、钢笔、耳机外壳和首饰设计中，使这门古老技艺以轻盈时尚的姿态回归百姓日常。当千年非遗与当代美学（3），曾经高冷的传统手艺便焕发出（4）的蓬勃生命力。",
        "blanks": [
            {"idx": 1, "options": ["沉下心来", "按部就班", "全神贯注", "一如既往"], "answer": "沉下心来", "explanation_vi": "'愿意沉下心来潜心学艺' (sẵn lòng tĩnh tâm miệt mài học nghề thủ công tốn nhiều năm)."},
            {"idx": 2, "options": ["刻板印象", "固有藩篱", "传统框架", "陈旧观念"], "answer": "固有藩篱", "explanation_vi": "'打破…的固有藩篱' (phá vỡ hàng rào cố hữu giới hạn sơn mài trong tủ trưng bày)."},
            {"idx": 3, "options": ["双向奔赴", "不期而遇", "水乳交融", "珠联璧合"], "answer": "水乳交融", "explanation_vi": "'千年非遗与当代美学水乳交融' (hòa quyện như nước với sữa, không còn tách rời)."},
            {"idx": 4, "options": ["历久弥新", "生生不息", "前所未有", "日新月异"], "answer": "历久弥新", "explanation_vi": "'历久弥新' (càng trải qua thời gian dài càng trở nên tươi mới) cực hợp với di sản 8.000 năm."}
        ]
    },
    {
        "id": "H6CP-009", "topic": "Tư duy phản biện và tranh luận",
        "text": "在信息瞬息万变的公共舆论场上，一则未经核实的耸人听闻消息往往只需十几分钟便能引发全网沸腾，无数人在情绪裹挟下匆忙站队、口诛笔伐；待几天后权威调查公布真相，发现事实与传言（1）时，最初的喧嚣却早已转往下一个热点。这种“情绪先行、事实滞后”的传播乱象，不仅严重伤害当事人的合法权益，也在无形中不断（2）着社会的公共信任成本。养成“让子弹飞一会儿”的审慎习惯，面对极端言论多问几个“证据何在、逻辑是否自洽”，并非冷漠旁观，而是现代公民应有的理性（3）。唯有让独立思考跑赢情绪宣泄，舆论空间才能少些盲从戾气，多些冷静客观的（4）。",
        "blanks": [
            {"idx": 1, "options": ["大相径庭", "截然不同", "南辕北辙", "相差无几"], "answer": "大相径庭", "explanation_vi": "'事实与传言大相径庭' (sự thật khác xa hoàn toàn so với tin đồn) là thành ngữ báo chí kinh điển."},
            {"idx": 2, "options": ["透支", "消耗", "增加", "浪费"], "answer": "透支", "explanation_vi": "'透支社会的公共信任' (rút cạn/làm cạn kiệt niềm tin công cộng) mang sắc thái cảnh báo sắc nét."},
            {"idx": 3, "options": ["定力", "素养", "担当", "克制"], "answer": "定力", "explanation_vi": "'理性定力' (bản lĩnh điềm tĩnh lý trí trước làn sóng cảm xúc mạng)."},
            {"idx": 4, "options": ["真知灼见", "一家之言", "金玉良言", "肺腑之言"], "answer": "真知灼见", "explanation_vi": "'冷静客观的真知灼见' (những nhận định sâu sắc sáng suốt) đối lập với '盲从戾气'."}
        ]
    },
    {
        "id": "H6CP-010", "topic": "Nông nghiệp công nghệ cao",
        "text": "提到传统农耕，人们脑海里浮现的往往是“面朝黄土背朝天”的辛劳与“看天吃饭”的无奈。然而走进今天山东寿光的现代化智慧蔬菜温室，眼前的景象却令人（1）：无土栽培槽里生菜青翠欲滴，遍布棚顶的传感器实时监测着温湿度、光照强度与二氧化碳浓度，一旦某项指标偏离最佳区间，系统便自动开启遮阳帘或滴灌水肥，精准度丝毫不亚于精密实验室。昔日依靠老农口耳相传的模糊经验，如今转化为可量化、可复制的数字模型，不仅节水节肥过半，更使亩均产值成倍跃升。科技赋能让农业彻底告别粗放（2），也让越来越多懂技术、善经营的“新农人”怀揣梦想回到广袤田野，在希望的土地上（3）属于新时代的（4）。",
        "blanks": [
            {"idx": 1, "options": ["耳目一新", "目瞪口呆", "叹为观止", "恍然大悟"], "answer": "耳目一新", "explanation_vi": "'眼前的景象令人耳目一新' (cảnh tượng mới mẻ hoàn toàn khác ấn tượng cũ)."},
            {"idx": 2, "options": ["低效", "落后", "传统", "原始"], "answer": "低效", "explanation_vi": "'告别粗放低效' (chia tay phương thức quảng canh hiệu suất thấp) là cặp khái niệm kinh tế chuẩn."},
            {"idx": 3, "options": ["书写", "描绘", "创造", "谱写"], "answer": "书写", "explanation_vi": "'书写属于新时代的精彩篇章' là cụm văn viết trang trọng phổ biến."},
            {"idx": 4, "options": ["精彩篇章", "丰收画卷", "辉煌历史", "创业传奇"], "answer": "精彩篇章", "explanation_vi": "'书写…精彩篇章' (viết nên trang mới rực rỡ) ăn khớp trực tiếp với động từ '书写'."}
        ]
    },
    {
        "id": "H6CP-011", "topic": "Đạo đức nghề y và giao tiếp",
        "text": "随着基因测序、靶向药物与微创机器人等尖端技术日新月异，现代医学攻克疑难杂症的能力达到了前所未有的高度。然而，临床一线却时常出现另一种令人深思的反差：某些检查手段无比精密、化验单厚达几十页，患者走出诊室时心里却依然忐忑不安，只因医生全程盯着电脑屏幕开单，几乎没有抬头看自己一眼，更未用通俗语言解释病情。医学泰斗曾留下一句发人深省的箴言：“有时去治愈，常常去帮助，总是去安慰。”冰冷的仪器能够定位病灶，却无法替代医生温和眼神和耐心倾听所传递的人文（1）。唯有让精湛医术与仁爱之心（2），在诊室里多一分换位思考的（3），医患之间才能建立起牢不可破的信任（4）。",
        "blanks": [
            {"idx": 1, "options": ["温度", "关怀", "力量", "光芒"], "answer": "温度", "explanation_vi": "'人文温度' (hơi ấm nhân văn) đối ứng hoàn hảo với '冰冷的仪器' (thiết bị lạnh lẽo) ở vế trước."},
            {"idx": 2, "options": ["并驾齐驱", "相得益彰", "同频共振", "水乳交融"], "answer": "并驾齐驱", "explanation_vi": "'精湛医术与仁爱之心并驾齐驱' (y thuật tinh thông và y đức song hành ngang tầm nhau)."},
            {"idx": 3, "options": ["体恤", "同情", "怜悯", "理解"], "answer": "体恤", "explanation_vi": "'换位思考的体恤' (sự thấu cảm chăm chút từ góc nhìn bệnh nhân) trang trọng và sâu sắc hơn '同情'."},
            {"idx": 4, "options": ["纽带", "防线", "基石", "桥梁"], "answer": "纽带", "explanation_vi": "'建立起牢不可破的信任纽带' (xây dựng sợi dây niềm tin bền chặt không thể phá vỡ)."}
        ]
    },
    {
        "id": "H6CP-012", "topic": "Kinh tế học về sự khan hiếm chú ý",
        "text": "经济学家赫伯特·西蒙早在半个世纪前便敏锐预言：信息的极大丰富必然导致注意力的极度贫乏。置身今天的智能手机生态，这一预言已化作每个人每日切身经历的现实——红点提醒、弹窗促销、十五秒反转短剧轮番轰炸，无数商业产品都在使出浑身解数（1）用户的碎片时间。如果我们对这套刺激机制毫无察觉，任由手指在屏幕上漫无目的地滑动，最宝贵的深度专注力就会在不知不觉中被（2）。重夺注意力主权，并非要退回与世隔绝的原始生活，而是学会主动筛选信息源、克制即时满足冲动，将有限的心智资源（3）在真正能带来长期成长与内心丰盈的事业上，拒绝沦为算法洪流中的（4）。",
        "blanks": [
            {"idx": 1, "options": ["争夺", "抢占", "瓜分", "收割"], "answer": "争夺", "explanation_vi": "'使出浑身解数争夺用户的碎片时间' (dốc hết chiêu trò tranh giành thời gian vụn của người dùng)."},
            {"idx": 2, "options": ["蚕食殆尽", "消耗一空", "支离破碎", "荡然无存"], "answer": "蚕食殆尽", "explanation_vi": "'在不知不觉中被蚕食殆尽' (bị gặm nhấm sạch sành sanh từng chút một trong vô thức) khớp mạnh với '不知不觉'."},
            {"idx": 3, "options": ["倾注", "投入", "集中", "配置"], "answer": "倾注", "explanation_vi": "'将有限的心智资源倾注在…事业上' (dồn trọn tâm trí vào sự nghiệp) giàu sắc thái văn viết HSK 6."},
            {"idx": 4, "options": ["被动看客", "无名过客", "盲目追随者", "数据孤岛"], "answer": "被动看客", "explanation_vi": "'拒绝沦为算法洪流中的被动看客' (từ chối trở thành kẻ xem thụ động giữa dòng lũ thuật toán)."}
        ]
    },
    {
        "id": "H6CP-013", "topic": "Kiến tạo không gian văn hóa đường sắt cũ",
        "text": "随着现代高速铁路穿山越岭，许多始建于上世纪中叶、穿城而过的老旧货运铁路专用线陆续退出历史舞台。面对这些锈迹斑斑的闲置铁轨和杂草丛生的站台，如果简单一拆了之、夷为平地，固然能迅速腾出商业开发用地，却也让城市永远失去了一段珍贵的工业记忆。近来，不少城市采取了极具巧思的“微改造”策略：保留斑驳的铁轨、红砖水塔和信号灯，沿线补种观赏草花、铺设慢行木栈道，并将老车厢改造成铁路主题咖啡馆与社区绘本馆。昔日割裂城市南北的“灰色伤疤”，摇身一变成了贯穿街区的“线性活力公园”。这种对工业遗产（1）的创意活化，不仅低成本改善了人居环境，更让历史脉络与现代生活（2），成为城市记忆中一道（3）的动人风景，也为同类旧城更新提供了极具价值的（4）。",
        "blanks": [
            {"idx": 1, "options": ["化腐朽为神奇", "旧貌换新颜", "推陈出新", "因地制宜"], "answer": "化腐朽为神奇", "explanation_vi": "'化腐朽为神奇' (biến thứ cũ nát thành kỳ diệu) ăn khớp hình ảnh '灰色伤疤 → 活力公园'."},
            {"idx": 2, "options": ["无缝衔接", "交相辉映", "合二为一", "相映成趣"], "answer": "交相辉映", "explanation_vi": "'历史脉络与现代生活交相辉映' (mạch lịch sử và đời sống hiện đại cùng tỏa sáng tôn vinh nhau)."},
            {"idx": 3, "options": ["别具一格", "独一无二", "引人入胜", "流连忘返"], "answer": "别具一格", "explanation_vi": "'一道别具一格的动人风景' (một khung cảnh đẹp mang phong cách riêng độc đáo)."},
            {"idx": 4, "options": ["示范样本", "固定模式", "标准答案", "理论依据"], "answer": "示范样本", "explanation_vi": "'极具价值的示范样本' (hình mẫu tiêu biểu giàu giá trị tham khảo cho các đô thị khác)."}
        ]
    },
    {
        "id": "H6CP-014", "topic": "Trách nhiệm của người dịch thuật",
        "text": "机器翻译软件的突飞猛进，让人们出国点餐或浏览外文网页几乎不再有语言障碍，甚至有人断言职业译员即将被彻底取代。然而真正深耕文学与外交翻译的行家深知，算法虽擅长处理常规句型与固定术语，但面对一首含蓄隽永的古典诗词、一段暗藏机锋的商务谈判措辞，或是承载特定历史记忆的俚语双关，机器往往会（1），译出令人啼笑皆非的生硬文字。优秀的译者绝非机械的字典搬运工，而是站在两种文明交汇处的（2）：他们既要吃透原文藏于字面之下的微妙语气与文化隐喻，又要精准调动母语的表达张力，做到既忠实原意又不失文采。正因如此，在人工智能时代，高端翻译工作并没有（3），反而对译者的跨文化洞察力与审美修养提出了更高（4）。",
        "blanks": [
            {"idx": 1, "options": ["捉襟见肘", "力不从心", "束手无策", "望尘莫及"], "answer": "捉襟见肘", "explanation_vi": "'捉襟见肘' (lúng túng thiếu trước hụt sau, bộc lộ hạn chế) rất chuẩn khi máy dịch gặp ẩn dụ sâu xa."},
            {"idx": 2, "options": ["文化摆渡人", "语言传播者", "信息中介人", "文明记录者"], "answer": "文化摆渡人", "explanation_vi": "'站在两种文明交汇处的文化摆渡人' (người chèo đò văn hóa nối hai bờ văn minh) hình ảnh cực kỳ tinh tế."},
            {"idx": 3, "options": ["黯然退场", "销声匿迹", "戛然而止", "烟消云散"], "answer": "黯然退场", "explanation_vi": "'并没有黯然退场' (không hề lặng lẽ rút lui khỏi vũ đài lịch sử) ăn khớp với '即将被彻底取代'."},
            {"idx": 4, "options": ["期许", "门槛", "标准", "诉求"], "answer": "期许", "explanation_vi": "'提出更高期许' (đặt ra kỳ vọng cao hơn đối với năng lực thấu hiểu liên văn hóa)."}
        ]
    },
    # --- Group 1 start: H6CP-015 .. H6CP-021 (3 blanks each) ---
    {
        "id": "H6CP-015", "topic": "Học cách đối diện sự bất định",
        "text": "人类天性渴望确定性，总希望人生像一份精确排好时刻表的列车运行图，每一步努力都能按时兑换成预期回报。然而现实世界充满了黑天鹅事件与非线性转折，过度执着于掌控一切，往往会在计划被打乱的瞬间陷入极度焦虑与（1）。心理学研究表明，真正具备高心理韧性的人，并非从未遭遇过变故，而是学会了与不确定性和平共处——在顺境中未雨绸缪保留安全边际，在逆境中迅速接纳现实并（2）寻找新契机。人生与其说是按部就班的铁轨，不如说是需要随时根据风向调整帆面的航行，练就这份从容（3）的心态，便能无惧前路风雨。",
        "blanks": [
            {"idx": 1, "options": ["手足无措", "心灰意冷", "一筹莫展", "无所适从"], "answer": "手足无措", "explanation_vi": "'陷入极度焦虑与手足无措' (rơi vào lo âu tột độ và luống cuống không biết xoay xở)."},
            {"idx": 2, "options": ["因势利导", "随机应变", "审时度势", "顺水推舟"], "answer": "审时度势", "explanation_vi": "'审时度势寻找新契机' (xét thời thế tình hình để tìm cơ hội mới)."},
            {"idx": 3, "options": ["笃定", "淡泊", "豁达", "坚毅"], "answer": "笃定", "explanation_vi": "'从容笃定的心态' (tâm thế bình tĩnh vững vàng không dao động)."}
        ]
    },
    {
        "id": "H6CP-016", "topic": "Công nghiệp vũ trụ thương mại",
        "text": "在过去长达半个多世纪的航天史中，运载火箭研发与卫星发射几乎完全由国家级航天机构主导，高昂的造价让普通企业（1）。近十年来，随着可重复使用火箭回收技术趋于成熟、微小型卫星制造成本断崖式下降，商业航天迎来了蓬勃发展的黄金窗口期。低轨卫星互联网为偏远海洋和荒漠带去高速通信信号，高精度遥感影像则为农业估产、森林防火和金融保险提供实时数据支撑。可以预见，当航天技术褪去神秘高冷的外衣、加速融入国民经济千行百业，浩瀚星辰大海正从遥远梦想变为（2）的创新蓝海，激发出前所未有的产业（3）。",
        "blanks": [
            {"idx": 1, "options": ["望尘莫及", "望而却步", "高不可攀", "望洋兴叹"], "answer": "望而却步", "explanation_vi": "'高昂的造价让普通企业望而却步' (chi phí đắt đỏ khiến doanh nghiệp thường chùn bước)."},
            {"idx": 2, "options": ["触手可及", "近在咫尺", "指日可待", "唾手可得"], "answer": "触手可及", "explanation_vi": "'从遥远梦想变为触手可及的创新蓝海' (từ giấc mơ xa vời thành đại dương xanh ngay trong tầm tay)."},
            {"idx": 3, "options": ["潜能", "活力", "效益", "格局"], "answer": "潜能", "explanation_vi": "'激发出前所未有的产业潜能' (khơi dậy tiềm năng công nghiệp chưa từng có)."}
        ]
    },
    {
        "id": "H6CP-017", "topic": "Văn hóa trà đạo và tĩnh lặng",
        "text": "现代都市生活节奏令人目不暇接，人们在高频社交与信息轰炸中奔忙不息，内心却时常感到莫名空虚。越来越多年轻人开始爱上传统中式茶席，并非附庸风雅，而是渴望在喧嚣世界里为自己开辟一方（1）的精神自留地。烧水、温壶、醒茶、出汤，每一个舒缓克制的动作都在温和地拉长当下的时间感；看着叶片在清水中缓缓舒展沉浮，烦躁思绪也随之（2）。三五好友围炉煮茶，不谈业绩指标，只聊读书见闻与生活微光，在清淡回甘的茶韵里，疲惫的现代人得以重新找回内心的（3）。",
        "blanks": [
            {"idx": 1, "options": ["清净幽雅", "闹中取静", "宁静致远", "曲径通幽"], "answer": "闹中取静", "explanation_vi": "'开辟一方闹中取静的精神自留地' (mở ra khoảng lặng tinh thần giữa chốn ồn ào đô thị)."},
            {"idx": 2, "options": ["沉淀下来", "烟消云散", "冰释前嫌", "平息下来"], "answer": "沉淀下来", "explanation_vi": "'烦躁思绪也随之沉淀下来' (tâm trí xao động dần lắng đọng lại như lá trà chìm trong ấm)."},
            {"idx": 3, "options": ["秩序与安宁", "平衡与丰盈", "松弛与平静", "自由与欢愉"], "answer": "松弛与平静", "explanation_vi": "'找回内心的松弛与平静' (tìm lại sự thư thái và bình yên nội tâm) đối ứng với '疲惫、奔忙'."}
        ]
    },
    {
        "id": "H6CP-018", "topic": "Cải cách giáo dục đại học",
        "text": "面对人工智能重塑知识生产方式的浪潮，传统以死记硬背标准答案为核心的应试教学模式正面临前所未有的挑战。当检索事实与编写常规代码只需几秒钟便能由算法代劳，高等教育的核心使命必须从“知识灌输”加速转向“思维启迪”。越来越多一流高校正在打破院系壁垒，推行跨学科项目制学习：工程系学生与社会学、艺术设计专业同学组队，共同围绕老龄化社区改造或低碳出行等真实社会命题展开田野调研与原型研发。这种立足现实的探索不仅锤炼了学生的系统分析与协作能力，更培养出他们面对未知难题时敢于（1）的批判精神、直面复杂性的全局视野，以及用科技向善服务社会的价值（2），为未来世界输送真正不可替代的（3）。",
        "blanks": [
            {"idx": 1, "options": ["另辟蹊径", "标新立异", "推陈出新", "独树一帜"], "answer": "另辟蹊径", "explanation_vi": "'面对未知难题敢于另辟蹊径' (dám mở lối đi mới trước bài toán chưa có lời giải)."},
            {"idx": 2, "options": ["自觉", "取向", "情怀", "坚守"], "answer": "自觉", "explanation_vi": "'用科技向善服务社会的价值自觉' (ý thức giá trị tự giác hướng thiện phục vụ xã hội)."},
            {"idx": 3, "options": ["栋梁之材", "拔尖人才", "创新主力", "领军力量"], "answer": "栋梁之材", "explanation_vi": "'输送真正不可替代的栋梁之材' (đào tạo nhân tài trụ cột không thể thay thế)."}
        ]
    },
    {
        "id": "H6CP-019", "topic": "Lịch sử con đường trà ngựa",
        "text": "在崇山峻岭连绵起伏的横断山脉深处，曾蜿蜒着一条比丝绸之路更为险峻的古代商贸通道——茶马古道。千百年来，云南与四川的砖茶凭借马帮徒步翻越雪山峡谷、渡过湍急江河，源源不断运往雪域高原，换回当地急需的良马、药材与皮毛。行走在仅容一匹骡马侧身通过的悬崖栈道上，风雪严寒、山石滑坡随时可能吞噬生命，但一代代赶马人凭借惊人的坚韧与互助精神，硬是在绝壁间踏出了维系多民族生存与情谊的（1）。如今现代公路与高铁早已取代了叮当作响的铜铃马队，但那段镌刻在青石板深槽里的艰辛岁月，依然是西南各族人民守望相助、命运与共的历史（2），激励着后人在新时代续写团结奋进的（3）。",
        "blanks": [
            {"idx": 1, "options": ["生命线", "分水岭", "里程碑", "风向标"], "answer": "生命线", "explanation_vi": "'维系多民族生存与情谊的生命线' (tuyến đường huyết mạch duy trì sinh tồn và tình gắn kết các dân tộc)."},
            {"idx": 2, "options": ["见证", "缩影", "注脚", "烙印"], "answer": "见证", "explanation_vi": "'命运与共的历史见证' (chứng nhân lịch sử của sự gắn bó đồng hành)."},
            {"idx": 3, "options": ["壮丽诗篇", "动人画卷", "时代华章", "光辉传奇"], "answer": "时代华章", "explanation_vi": "'续写团结奋进的时代华章' (viết tiếp chương rực rỡ của thời đại) là cụm văn viết chuẩn."}
        ]
    },
    {
        "id": "H6CP-020", "topic": "Quản lý thời gian sáng tạo",
        "text": "许多创意工作者和学者都曾有过这样的困惑：明明排满了每天十小时的紧凑日程，结果却像陀螺一样忙于应付各种突发杂事，真正需要沉思熟虑的核心创作却一拖再拖。时间管理研究指出，将知识工作者的时间等同于流水线工人的机械工时，是一个极具迷惑性的（1）。高价值创造活动依赖连续不受打断的“深度时间块”，哪怕每天只有上午两小时彻底屏蔽会议和聊天群，全情投入攻坚，产出质量也远胜于被切得七零八落的八小时。学会像保护珍贵资产一样守护自己的黄金时段，敢于对低价值事务说不，才能从疲于奔命的忙碌陷阱中（2），收获真正令自己引以为傲的（3）。",
        "blanks": [
            {"idx": 1, "options": ["认知误区", "逻辑悖论", "思维盲点", "观念偏差"], "answer": "认知误区", "explanation_vi": "'极具迷惑性的认知误区' (ngộ nhận nhận thức rất dễ đánh lừa)."},
            {"idx": 2, "options": ["抽身而出", "脱颖而出", "一跃而起", "全身而退"], "answer": "抽身而出", "explanation_vi": "'从忙碌陷阱中抽身而出' (thoát thân khỏi cái bẫy bận rộn vô nghĩa)."},
            {"idx": 3, "options": ["标志性成果", "阶段性胜利", "突破性进展", "实质性收益"], "answer": "标志性成果", "explanation_vi": "'引以为傲的标志性成果' (thành quả dấu ấn đáng tự hào từ thời gian tập trung sâu)."}
        ]
    },
    {
        "id": "H6CP-021", "topic": "Kinh tế tuần hoàn đồ điện tử",
        "text": "智能手机、笔记本电脑和平板设备的迭代周期越来越短，全球每年淘汰的废旧电子产品高达数千万吨。若随意填埋或交由非法小作坊酸洗拆解，其中的铅、汞等重金属会严重污染土壤与地下水；反之，如果进入规范的“城市矿山”循环体系，一吨废旧手机中提炼出的黄金含量甚至远超优质原生金矿。如今，越来越多头部电子厂商正探索模块化易维修设计与官方以旧换新翻新计划，既延长了设备生命周期，又让稀缺金属得以高效（1）。发展规范透明的电子废弃物循环产业，绝非可有可无的环保点缀，而是化解资源紧缺与生态污染双重压力的（2），需要政策监管、企业担当与消费者绿色习惯的（3）。",
        "blanks": [
            {"idx": 1, "options": ["再生利用", "变废为宝", "物尽其用", "循环往复"], "answer": "再生利用", "explanation_vi": "'稀缺金属得以高效再生利用' (kim loại quý hiếm được tái sinh sử dụng hiệu quả) chuẩn thuật ngữ kinh tế tuần hoàn."},
            {"idx": 2, "options": ["必由之路", "权宜之计", "当务之急", "治本之策"], "answer": "必由之路", "explanation_vi": "'化解双重压力的必由之路' (con đường tất yếu phải đi) đối lập rõ với '可有可无'."},
            {"idx": 3, "options": ["同向发力", "齐心协力", "众志成城", "携手并进"], "answer": "同向发力", "explanation_vi": "'政策、企业与消费者的同向发力' (cùng hợp lực theo một hướng) cực chuẩn văn phong chính sách HSK 6."}
        ]
    },
]

# --- Embedded: part_hsk6_cloze_phrases_b.py ---
# HSK 6 Phrase Cloze Part B: 21 passages (H6CP-022 .. H6CP-042), 3 blanks each

HSK6_CLOZE_B = [
    {
        "id": "H6CP-022", "topic": "Âm nhạc dân gian thời đại mới",
        "text": "在许多年轻观众的固有印象中，唢呐、琵琶、古筝和二胡似乎只属于戏曲舞台或春节晚会的传统伴奏。然而近几年，一批学院派青年民乐演奏家大胆打破边界，将千年民族乐器与交响乐、电子节奏乃至科幻影视配乐巧妙结合，创作出大批燃爆网络的国风新曲。原本高亢嘹亮的唢呐融入摇滚旋律后竟展现出惊人的现代张力，令无数海内外听众（1）。传统艺术要想跨越代际鸿沟，既不能（2）、拒绝任何形式创新，也不能丢掉民族音乐独特的韵味魂魄。正是在守正与创新的微妙平衡中，古老民乐才得以穿越时光隧道，在当代年轻人的耳机里重新（3）。",
        "blanks": [
            {"idx": 1, "options": ["拍案叫绝", "喜出望外", "如梦初醒", "欣喜若狂"], "answer": "拍案叫绝", "explanation_vi": "'令无数听众拍案叫绝' (khiến vô số thính giả vỗ bàn tán thưởng vì sáng tạo quá ấn tượng)."},
            {"idx": 2, "options": ["固步自封", "墨守成规", "因循守旧", "画地为牢"], "answer": "固步自封", "explanation_vi": "'固步自封' (tự đóng khung trì trệ không chịu tiến bước) đối lập trực tiếp với '打破边界'."},
            {"idx": 3, "options": ["圈粉无数", "大放异彩", "深入人心", "声名鹊起"], "answer": "大放异彩", "explanation_vi": "'在当代年轻人的耳机里重新大放异彩' (tỏa sáng rực rỡ trở lại)."}
        ]
    },
    {
        "id": "H6CP-023", "topic": "Thiết kế đô thị thân thiện trẻ em",
        "text": "衡量一座城市的文明高度，有一个极具启发性的“一米高度视角”——蹲下身子，从学龄前儿童的视线去审视街道、公园与图书馆。过去的城市建设往往默认以健康成年人的效率为唯一标尺，人行道过窄、绿灯时间过短、商场卫生间缺少儿童洗手台等问题司空见惯。如今，“儿童友好型城市”理念正加速从纸面走向现实：学校周边施划醒目的彩色慢行安全区，社区公园增设融合自然沙水与攀爬设施的无动力乐园，博物馆也专门降低了部分展柜高度并配有通俗绘本说明。当一座城市愿意俯下身倾听孩子的心声，在细枝末节处倾注温柔与耐心，收获的不仅是更安全快乐的童年，更是整座城市面向未来的蓬勃（1）与长久（2），因为对弱小者的善待，恰恰是一切社会温情的（3）。",
        "blanks": [
            {"idx": 1, "options": ["朝气", "希望", "生机", "活力"], "answer": "朝气", "explanation_vi": "'面向未来的蓬勃朝气' (khí thế trẻ trung tràn đầy hướng tới tương lai)."},
            {"idx": 2, "options": ["凝聚力", "吸引力", "向心力", "竞争力"], "answer": "向心力", "explanation_vi": "'长久向心力' (sức gắn kết hướng tâm lâu dài của cư dân với thành phố)."},
            {"idx": 3, "options": ["试金石", "度量衡", "晴雨表", "风向标"], "answer": "试金石", "explanation_vi": "'社会温情的试金石' (hòn đá thử vàng đo lường lòng ấm áp văn minh xã hội)."}
        ]
    },
    {
        "id": "H6CP-024", "topic": "Chăm sóc sức khỏe tinh thần",
        "text": "长期以来，人们习惯把发烧感冒看作理所当然需要就医诊治的疾病，却对持续的情绪低落、失眠焦虑乃至职业倦怠讳莫如深，甚至将其简单归咎于“想太多”或“不够坚强”。事实上，大脑如同身体其他器官一样，在长期高压超负荷运转下同样可能亮起红灯。可喜的是，近年来社会对心理健康的认知正日趋科学理性，越来越多高校与企业引入了保密专业的心理咨询支持，主动寻求心理疏导不再被贴上异样标签，而是像定期做身体体检一样被视作关爱自我的（1）。直面内心脆弱并不可耻，懂得在情绪滑坡初期及时求助、科学调适，才是真正成熟且富有（2）的生命态度，也能帮助我们在漫长人生旅途中始终保持稳健的（3）。",
        "blanks": [
            {"idx": 1, "options": ["明智之举", "常规操作", "理所当然", "必要环节"], "answer": "明智之举", "explanation_vi": "'被视作关爱自我的明智之举' (được xem là lựa chọn sáng suốt biết chăm lo cho bản thân)."},
            {"idx": 2, "options": ["智慧", "韧性", "勇气", "远见"], "answer": "智慧", "explanation_vi": "'成熟且富有智慧的生命态度' (thái độ sống trưởng thành và giàu trí tuệ)."},
            {"idx": 3, "options": ["心理底盘", "精神内核", "情绪稳态", "内在节拍"], "answer": "内在节拍", "explanation_vi": "'保持稳健的内在节拍' (giữ nhịp điệu nội tâm ổn định vững vàng giữa chặng đường đời)."}
        ]
    },
    {
        "id": "H6CP-025", "topic": "Tương lai thư viện công cộng",
        "text": "互联网搜索引擎让查询一条资料只需零点一秒，一度有人悲观预测实体公共图书馆终将沦为无人问津的藏书仓库。但近年来的真实客流数据却给出了截然相反的答案：每逢周末和节假日，各大省市图书馆几乎座无虚席，自习区甚至需要提前线上预约。究其深层原因，现代图书馆早已完成了从“以书为中心”向“以人为中心”的华丽蜕变——这里不仅提供免费高速网络、安静舒适的沉浸式阅读环境，还高频举办作家对谈、亲子绘本剧场、非遗手工体验和数字技能讲座，成为打破阶层与年龄壁垒的“城市公共客厅”。在高度商业化的现代都市中，这样一座不设消费门槛、向所有人平等敞开怀抱的知识殿堂，其社会价值显得愈发（1），任何虚拟网页都难以（2），它所守护的正是城市最动人的（3）。",
        "blanks": [
            {"idx": 1, "options": ["不可估量", "弥足珍贵", "举足轻重", "无与伦比"], "answer": "弥足珍贵", "explanation_vi": "'其社会价值显得愈发弥足珍贵' (giá trị xã hội trở nên ngày càng trân quý gấp bội)."},
            {"idx": 2, "options": ["取而代之", "望其项背", "相提并论", "等量齐观"], "answer": "取而代之", "explanation_vi": "'任何虚拟网页都难以取而代之' (không trang mạng ảo nào thay thế nổi)."},
            {"idx": 3, "options": ["精神灯塔", "文化基因", "书香气质", "人文底蕴"], "answer": "精神灯塔", "explanation_vi": "'城市最动人的精神灯塔' (ngọn hải đăng tinh thần đẹp đẽ nhất của đô thị)."}
        ]
    },
    {
        "id": "H6CP-026", "topic": "Sức mạnh hợp tác liên ngành",
        "text": "人类今天所面临的重大挑战——从应对全球气候变化到攻克神经退行性疾病——几乎全都盘根错节，远非单一学科能够独立破解。然而长期以来，高校和科研院所内部学科壁垒森严，物理学家与生物学家话语体系迥异，工程师与人文伦理学者更少有交集，导致许多极富潜力的交叉地带被白白搁置。近年来，跨学科联合实验室如雨后春笋般涌现：计算机专家协助考古队用三维算法拼接数万片破碎陶片，材料科学家则与口腔医生携手研制出仿生修复骨材。事实一再表明，重大原创往往诞生于不同知识板块的（1）之处。唯有打破门户之见、鼓励多领域人才（2），才能激发出“一加一大于二”的协同效应，为人类文明解锁更多（3）。",
        "blanks": [
            {"idx": 1, "options": ["碰撞交融", "风云际会", "水乳交融", "无缝衔接"], "answer": "碰撞交融", "explanation_vi": "'诞生于不同知识板块的碰撞交融之处' (nảy sinh nơi giao thoa va chạm giữa các mảng tri thức khác nhau)."},
            {"idx": 2, "options": ["深度协同", "取长补短", "优势互补", "通力协作"], "answer": "深度协同", "explanation_vi": "'鼓励多领域人才深度协同' (khuyến khích nhân tài đa lĩnh vực hiệp đồng sâu sắc)."},
            {"idx": 3, "options": ["崭新可能", "未知领域", "发展机遇", "前沿密码"], "answer": "崭新可能", "explanation_vi": "'为人类文明解锁更多崭新可能' (mở khóa thêm nhiều khả năng mới mẻ)."}
        ]
    },
    {
        "id": "H6CP-027", "topic": "Du lịch di sản và giới hạn sức chứa",
        "text": "莫高窟的千年彩塑壁画、故宫的红墙黄瓦和九寨沟的澄澈海子，既是中华民族引以为傲的文化自然瑰宝，也是极为脆弱、不可再生的稀缺遗产。每逢黄金周，汹涌而至的客流往往让景区不堪重负：洞窟内人数过多导致二氧化碳浓度与湿度骤升，悄悄加速壁画起甲褪色；过度拥挤也令游客疲于排队，根本无暇静心感受遗产之美。为了破解保护与开放的两难困局，许多世界遗产地果断实行全网实名分时预约与每日承载量刚性上限，并同步推出高精数字球幕影院与云端全景漫游，有效分流核心脆弱区压力。唯有始终把“保护第一”置于短期门票收益之上，做到科学（1）、有序开放，才能让这些跨越千年的瑰宝免遭（2），完好无损地留给子孙后代（3）。",
        "blanks": [
            {"idx": 1, "options": ["限流疏导", "统筹兼顾", "精打细算", "量力而行"], "answer": "限流疏导", "explanation_vi": "'科学限流疏导' (phân luồng điều tiết lượng khách khoa học) khớp trực tiếp với '承载量上限' và '分流'."},
            {"idx": 2, "options": ["不可逆损毁", "无端破坏", "自然风化", "人为践踏"], "answer": "不可逆损毁", "explanation_vi": "'免遭不可逆损毁' (tránh bị tổn hại không thể phục hồi) phù hợp tính chất '不可再生'."},
            {"idx": 3, "options": ["永续瞻仰", "代代相传", "细细品味", "永久珍藏"], "answer": "永续瞻仰", "explanation_vi": "'留给子孙后代永续瞻仰' (để lại cho muôn đời sau chiêm ngưỡng bền vững)."}
        ]
    },
    {
        "id": "H6CP-028", "topic": "Nghệ thuật diễn đạt giản lược",
        "text": "不少职场人在撰写汇报材料或学术摘要时，总有一种隐秘的心理误区：似乎篇幅越长、堆砌的华丽辞藻和专业术语越密集，就越能显得自己工作饱满、学识渊博。可实际效果却恰恰相反——层层叠叠的空话套话不仅把真正有价值的洞见掩埋得（1），还极大消耗了读者与决策者的耐心。法国作家圣埃克苏佩里曾说，完美不是无以复加，而是无可删减。真正高明的文字功底，在于透彻消化复杂事实之后，能用最精准克制的语言直击核心，做到（2）、删繁就简。养成写完初稿后主动删掉三成冗余词句的习惯，你会发现文章不仅篇幅更紧凑，观点锋芒反而变得格外（3）。",
        "blanks": [
            {"idx": 1, "options": ["无影无踪", "黯然失色", "支离破碎", "面目全非"], "answer": "黯然失色", "explanation_vi": "'把有价值的洞见掩埋得黯然失色' (làm lu mờ hoàn toàn những nhận định giá trị)."},
            {"idx": 2, "options": ["言简意赅", "一针见血", "简明扼要", "字字珠玑"], "answer": "言简意赅", "explanation_vi": "'言简意赅、删繁就简' (lời ngắn ý đủ, bỏ rườm giữ gọn) là cặp cụm từ viết lách kinh điển."},
            {"idx": 3, "options": ["犀利鲜明", "引人入胜", "一目了然", "掷地有声"], "answer": "犀利鲜明", "explanation_vi": "'观点锋芒变得格外犀利鲜明' (sắc bén rõ nét hơn hẳn) khớp danh từ '锋芒'."}
        ]
    },
    {
        "id": "H6CP-029", "topic": "Biến đổi của nghề thủ công truyền thống",
        "text": "手工苏绣讲究“平、齐、和、光、顺、匀”，一根比头发丝还细的蚕丝往往要劈成十六分之一甚至三十二分之一细丝，方可绣出猫眼灵动的光泽与花瓣细腻的渐变。在机械电脑绣花几分钟就能复制千件图案的今天，有人质疑纯手工刺绣耗时太长、定价太高，迟早会被市场淘汰。然而高端艺术收藏与定制礼服市场的持续升温证明，机器或许能无限逼近规则图形的精准，却永远无法复刻绣娘指尖随心境与光影流转而赋予丝线的微妙（1）。与此同时，年轻一代绣娘不再局限于传统花鸟山水，而是大胆将现代油画笔触、几何构图与环保棉麻材质引入刺绣创作，让千年针法在国际时尚秀场上（2），赢得了超越国界的尊重与（3）。",
        "blanks": [
            {"idx": 1, "options": ["灵韵", "光泽", "质感", "纹路"], "answer": "灵韵", "explanation_vi": "'赋予丝线的微妙灵韵' (cái thần thái tinh tế có hồn mà máy thêu không sao sao chép được)."},
            {"idx": 2, "options": ["惊艳亮相", "独领风骚", "脱颖而出", "一鸣惊人"], "answer": "惊艳亮相", "explanation_vi": "'在国际时尚秀场上惊艳亮相' (xuất hiện đầy kinh ngạc rực rỡ trên sàn diễn thời trang quốc tế)."},
            {"idx": 3, "options": ["喝彩", "赞誉", "青睐", "敬仰"], "answer": "赞誉", "explanation_vi": "'赢得超越国界的尊重与赞誉' (giành được sự tôn trọng và ca ngợi vượt biên giới)."}
        ]
    },
    {
        "id": "H6CP-030", "topic": "Chuỗi cung ứng lạnh và nông thôn mới",
        "text": "我国是果蔬与水产生产大国，但过去由于产地预冷设施薄弱、冷链运输断链严重，大量鲜活农产品还未走出省界便在途中腐烂变质，采后损耗率居高不下，既造成惊人的粮食与水土资源浪费，也让辛勤耕作的农户增产却难以增收。近年来，随着产地田头预冷库、新能源冷藏车与智能温控云平台加快织密成网，“最先一公里”的冷链短板正被迅速（1）。如今，清晨在云南高原采摘的蓝莓、中午在沿海码头上岸的梭子蟹，全程处于精准恒温守护之下，次日便能以近乎原产地的鲜度直抵内陆城市餐桌。冷链体系的升级不仅稳稳托起了亿万家庭舌尖上的幸福，更让偏远产区的特色农产品拥有了走向全国乃至海外市场的（2），为乡村产业振兴注入了持久而强劲的（3）。",
        "blanks": [
            {"idx": 1, "options": ["补齐", "填满", "消除", "克服"], "answer": "补齐", "explanation_vi": "'冷链短板正被迅速补齐' (điểm yếu/mảnh khuyết chuỗi lạnh đang nhanh chóng được lấp đầy) là cụm cố định."},
            {"idx": 2, "options": ["硬实力", "通行证", "助推器", "定心丸"], "answer": "通行证", "explanation_vi": "'走向全国乃至海外市场的通行证' (tấm giấy thông hành vươn ra thị trường toàn quốc và quốc tế)."},
            {"idx": 3, "options": ["动能", "资本", "保障", "后劲"], "answer": "动能", "explanation_vi": "'注入持久而强劲的动能' (bơm thêm động năng mạnh mẽ bền bỉ) chuẩn văn phong kinh tế."}
        ]
    },
    {
        "id": "H6CP-031", "topic": "Cân bằng giữa bảo mật và tiện ích",
        "text": "刷脸进门、指纹支付、一键授权登录——生物识别与大数据技术的普及，将过去繁琐的身份核验压缩至短短一瞬，给现代生活带来了无与伦比的丝滑体验。然而，与可以随时修改重置的数字密码不同，人脸特征、虹膜与指纹具有终身唯一且不可更改的特殊属性，一旦在某个管理松懈的商业环节发生泄露，给个人财产与隐私安全带来的潜在威胁便几乎（1）。因此，技术便利绝不能以牺牲公民基本隐私权利为代价。近年来，个人信息保护法规不断细化“最小必要”采集原则，明确禁止商家在非必要场景下强制要求刷脸，并严厉打击倒卖公民数据的黑色产业链。唯有在鼓励技术创新与筑牢法律底线之间保持审慎（2），才能让数字红利真正成为民众放心享用的（3）。",
        "blanks": [
            {"idx": 1, "options": ["难以挽回", "防不胜防", "后患无穷", "不堪设想"], "answer": "难以挽回", "explanation_vi": "'一旦泄露潜在威胁便几乎难以挽回' (một khi rò rỉ dữ liệu sinh trắc bất biến thì gần như không thể vãn hồi)."},
            {"idx": 2, "options": ["平衡", "尺度", "界限", "克制"], "answer": "平衡", "explanation_vi": "'在鼓励创新与筑牢底线之间保持审慎平衡' (giữ thế cân bằng thận trọng giữa đổi mới và pháp lý)."},
            {"idx": 3, "options": ["安心果实", "科技福祉", "时代礼遇", "普惠红利"], "answer": "科技福祉", "explanation_vi": "'民众放心享用的科技福祉' (phúc lợi công nghệ để người dân an tâm thụ hưởng)."}
        ]
    },
    {
        "id": "H6CP-032", "topic": "Nghệ thuật lắng nghe trong lãnh đạo",
        "text": "人们提到优秀领导者，往往首先想到运筹帷幄的决断力与慷慨激昂的演讲口才，却常常低估了“深度倾听”在组织管理中的巨大分量。当一位管理者在会议上习惯率先亮明结论、不断打断下属汇报时，团队成员很快就会学会察言观色、只报喜不报忧，真正致命的隐患反而被掩盖在表面和谐的赞美声中，直至危机爆发才（1）。相反，真正自信且高明的领航者懂得克制表达欲，主动把话筒递给离一线业务和客户最近的人，并鼓励提出尖锐的不同意见。只有当员工确信说真话不仅安全而且会被认真采纳，组织内部才会涌动起源源不断的集体智慧，决策失误率大幅下降，团队凝聚力也将随之（2），在风云变幻的市场角逐中始终保持敏锐的（3）。",
        "blanks": [
            {"idx": 1, "options": ["追悔莫及", "措手不及", "恍然大悟", "大吃一惊"], "answer": "措手不及", "explanation_vi": "'直至危机爆发才措手不及' (đến khi khủng hoảng nổ ra mới trở tay không kịp)."},
            {"idx": 2, "options": ["水涨船高", "蒸蒸日上", "与日俱增", "突飞猛进"], "answer": "水涨船高", "explanation_vi": "'团队凝聚力也将随之水涨船高' (sự gắn kết đội nhóm theo đó tự nhiên dâng cao)."},
            {"idx": 3, "options": ["洞察力", "执行力", "战斗力", "应变力"], "answer": "洞察力", "explanation_vi": "'保持敏锐的洞察力' (giữ năng lực thấu thị nhạy bén trước biến động thị trường) hợp với từ '敏锐'."}
        ]
    },
    {
        "id": "H6CP-033", "topic": "Tái sinh không gian nông thôn bằng thiết kế",
        "text": "随着城镇化高歌猛进，许多地理位置偏远的传统村落曾面临青壮年外流、老宅空置破败的严峻困境。近些年，一股“乡建设计”清风吹进了青山绿水间：一群怀揣情怀的建筑师、策展人与手艺人走进古村，没有生硬照搬城市商场的玻璃幕墙，而是就地取材利用老石板、夯土墙和旧梁木，将荒废的粮仓改造成村史艺术馆，将破旧的祠堂修缮成自然研学课堂，同时为村民提供民宿运营与品牌包装培训。点石成金的柔性改造不仅让沉寂多年的山村重现欢声笑语，还吸引大批在外务工的年轻人选择返乡就业创业，实现了人才回流与乡愁留存的（1）。事实表明，乡村从来不是等待被城市同化的落后注脚，找准自身文化基因并善用创意赋能，广袤乡土完全能够走出一条（2）的现代振兴之路，焕发出令都市人也心驰神往的（3）。",
        "blanks": [
            {"idx": 1, "options": ["良性循环", "一举两得", "双赢局面", "相得益彰"], "answer": "良性循环", "explanation_vi": "'实现人才回流与乡愁留存的良性循环' (tạo vòng tuần hoàn tích cực bền vững)."},
            {"idx": 2, "options": ["各美其美", "独具特色", "与众不同", "标新立异"], "answer": "各美其美", "explanation_vi": "'走出一条各美其美的现代振兴之路' (mỗi làng quê phát huy vẻ đẹp riêng, tránh đồng hóa đô thị)."},
            {"idx": 3, "options": ["田园魅力", "时代风采", "独特韵味", "勃勃生机"], "answer": "独特韵味", "explanation_vi": "'焕发出令都市人也心驰神往的独特韵味' (tỏa ra dư vị độc đáo khiến người thành phố say mê)."}
        ]
    },
    {
        "id": "H6CP-034", "topic": "Khoa học đại dương sâu",
        "text": "蔚蓝浩瀚的海洋覆盖了地球七成以上的表面积，然而人类对数千米深海海底的认知，甚至远远不如对月球表面的了解。那里终年不见阳光，水压高达海平面的数百倍，长期以来被科学界视作荒凉死寂的“生命禁区”。直到载人深潜器潜入漆黑的海底热液喷口附近，镜头传回的画面瞬间（1）了人们的传统认知：在滚烫且富含硫化氢的极端环境中，管状蠕虫、盲虾和白色海葵竟然繁衍生息，构筑起一套完全不依赖太阳光合作用、而是依靠化学合成维系的奇异生态系统。这一颠覆性发现不仅极大拓展了人类对生命极限的想象边界，更为寻找地外宜居星球提供了宝贵的（2），提醒我们在浩瀚宇宙与自然法则面前永远应当保持谦卑与（3）。",
        "blanks": [
            {"idx": 1, "options": ["颠覆", "改写", "打破", "冲击"], "answer": "颠覆", "explanation_vi": "'瞬间颠覆了人们的传统认知' (lập tức đảo lộn hoàn toàn nhận thức cũ) ăn khớp với '颠覆性发现' ở câu sau."},
            {"idx": 2, "options": ["参照系", "突破口", "指南针", "试验田"], "answer": "参照系", "explanation_vi": "'为寻找地外宜居星球提供宝贵参照系' (cung cấp hệ quy chiếu quý giá cho thiên văn sinh học)."},
            {"idx": 3, "options": ["敬畏", "好奇", "审慎", "理性"], "answer": "敬畏", "explanation_vi": "'保持谦卑与敬畏' (giữ lòng khiêm tốn và kính sợ trước tự nhiên) là cặp từ văn viết cố định."}
        ]
    },
    {
        "id": "H6CP-035", "topic": "Thói quen đọc sâu của giới trẻ",
        "text": "面对短视频和即时信息流的强势包围，社会上不时响起“年轻人已经不再读大部头名著”的忧虑声音。但细心观察各大图书榜单与线上读书播客便会发现，一股沉静而坚定的“深阅读回潮”正在青年群体中悄然兴起。许多大学生与职场新人自发组建线上共读小组，用三个月时间逐章精读《史记》《红楼梦》或哲学社会学经典，每周撰写长篇笔记并在语音房里展开热烈思辨。之所以会出现这种耐人寻味的反差，恰恰是因为在经历了数年浅表娱乐轰炸之后，年轻人敏锐察觉到碎片爽感转瞬即逝，唯有在体系严密的经典著作中才能获得真正对抗精神焦虑的（1）。阅读方式或许随技术载体几经变迁，但人类借由深度思考安顿心灵的内在渴望从未（2），这也让我们对书香社会的长远未来充满（3）。",
        "blanks": [
            {"idx": 1, "options": ["思想锚点", "精神慰藉", "力量源泉", "定海神针"], "answer": "思想锚点", "explanation_vi": "'对抗精神焦虑的思想锚点' (mỏ neo tư tưởng vững chãi chống lại lo âu tinh thần)."},
            {"idx": 2, "options": ["泯灭", "改变", "褪色", "动摇"], "answer": "褪色", "explanation_vi": "'内在渴望从未褪色' (khát khao nội tại chưa từng phai nhạt theo thời gian) rất tinh tế."},
            {"idx": 3, "options": ["笃定信心", "无限遐想", "热切期盼", "乐观预期"], "answer": "笃定信心", "explanation_vi": "'对书香社会的长远未来充满笃定信心' (tràn đầy niềm tin vững chắc)."}
        ]
    },
    {
        "id": "H6CP-036", "topic": "Quản lý khủng hoảng truyền thông",
        "text": "在人人皆是自媒体的全媒体时代，一家企业辛辛苦苦耕耘十几年建立起来的品牌美誉度，可能因为一次品控疏漏或一句傲慢回应而在短短数小时内遭遇重创。复盘近年来众多反转或翻车的公关案例，成败分水岭往往并不在于是否从未犯错，而在于危机降临后的黄金几小时内如何应对。试图删帖捂嘴、玩弄文字游戏甩锅推责的做法，无异于火上浇油，只会彻底激怒公众、让品牌信誉（1）；反之，第一时间坦诚致歉、公布详尽溯源调查、拿出诚意十足的赔偿与整改时间表，反而能迅速止损并赢得消费者的谅解与二次信任。说到底，最高明的公关话术从来不是圆滑（2），而是把消费者权益真正放在心上的敬畏与（3）。",
        "blanks": [
            {"idx": 1, "options": ["扫地以尽", "一落千丈", "荡然无存", "付诸东流"], "answer": "扫地以尽", "explanation_vi": "'让品牌信誉扫地以尽' (khiến uy tín thương hiệu rơi xuống bùn đen sạch sành sanh)."},
            {"idx": 2, "options": ["辞令", "诡辩", "敷衍", "公关"], "answer": "辞令", "explanation_vi": "'圆滑辞令' (lời lẽ khéo léo trơn tru) đối ứng với '话术'."},
            {"idx": 3, "options": ["坦荡担当", "务实行动", "真诚沟通", "专业精神"], "answer": "坦荡担当", "explanation_vi": "'敬畏与坦荡担当' (lòng kính trọng và bản lĩnh dám chịu trách nhiệm quang minh)."}
        ]
    },
    {
        "id": "H6CP-037", "topic": "Đa dạng ngôn ngữ và bản sắc",
        "text": "全球化进程和通用语的普及极大地促进了跨地区经贸协作与教育公平，但也让世界范围内许多使用人口较少的本土语言与地方方言面临迅速萎缩的危机。联合国教科文组织统计显示，平均每隔两周就有一种人类语言在地球上悄然消逝。语言绝不仅仅是用来传递日常信息的工具代码，每一种方言俗语背后都铭刻着一个族群数百年观察山川气候、体悟人情冷暖的独特认知方式，一旦失传，便意味着人类文化基因库永久丢失了一块无法复制的（1）。值得欣慰的是，如今越来越多地方在推广普通话的同时，通过乡土读本、方言有声地图和戏曲进校园等多元举措守护母语根脉，让通用语的广阔格局与方言的温情底色（2），共同守护人类文明百花园的（3）。",
        "blanks": [
            {"idx": 1, "options": ["拼图", "瑰宝", "密码", "化石"], "answer": "拼图", "explanation_vi": "'永久丢失了一块无法复制的拼图' (mất vĩnh viễn một mảnh ghép không thể sao chép của kho gen văn hóa)."},
            {"idx": 2, "options": ["并行不悖", "相得益彰", "和谐共处", "交相辉映"], "answer": "并行不悖", "explanation_vi": "'通用语与方言并行不悖' (cùng song hành phát triển không hề bài trừ nhau)."},
            {"idx": 3, "options": ["斑斓多姿", "生机勃勃", "欣欣向荣", "千姿百态"], "answer": "斑斓多姿", "explanation_vi": "'文明百花园的斑斓多姿' (vẻ rực rỡ đa sắc màu của vườn hoa văn minh nhân loại)."}
        ]
    },
    {
        "id": "H6CP-038", "topic": "Công nghệ y sinh và tuổi thọ khỏe mạnh",
        "text": "随着公共卫生体系完善与医疗科技进步，人类平均预期寿命在过去一百年间实现了惊人跨越。然而，现代老年医学关注的焦点已不再局限于单纯拉长生命的数字长度，而是更加重视延长无重大失能困扰的“健康预期寿命”。若晚年最后十余年只能长期卧床、依靠复杂药物勉强维系，对个人尊严与家庭照护体系而言都是沉重负担。因此，前沿医疗理念正从“生病后被动抢救”全面转向“全生命周期主动预防”：依托穿戴设备动态监测代谢指标、推行科学抗阻训练延缓肌肉流失、加强社区阿尔茨海默病早期筛查与认知干预。当精准医学与健康生活方式（1），老去便不再是令人焦虑的（2），而能成为从容优雅、依然享有生活自主权的金色（3）。",
        "blanks": [
            {"idx": 1, "options": ["珠联璧合", "双管齐下", "协同发力", "紧密结合"], "answer": "双管齐下", "explanation_vi": "'精准医学与健康生活方式双管齐下' (y học chính xác và lối sống lành mạnh tiến hành song song đồng thời)."},
            {"idx": 2, "options": ["漫长下行", "沉重枷锁", "无奈宿命", "灰暗终点"], "answer": "无奈宿命", "explanation_vi": "'老去不再是令人焦虑的无奈宿命' (tuổi già không còn là số phận bất lực gây lo âu)."},
            {"idx": 3, "options": ["篇章", "晚景", "年华", "岁月"], "answer": "年华", "explanation_vi": "'享有生活自主权的金色年华' (những năm tháng vàng son tự chủ tao nhã)."}
        ]
    },
    {
        "id": "H6CP-039", "topic": "Sức mạnh của tính kiên trì thầm lặng",
        "text": "这是一个崇尚速成与爆款的时代，社交平台上随处可见“七天精通外语”“三个月实现财富自由”的夸张标语，仿佛只要掌握某个神奇秘籍便能瞬间跨越所有积累过程。然而稍具生活阅历的人都明白，凡是经得起时间检验的真本领，背后无一不是漫长而枯燥的重复打磨。正如竹子在破土而出前的整整四年里，地面上仅仅长高三厘米，地底下的根系却早已悄无声息地向四周延伸出数百平方米；一旦时机成熟，第五年便能以每天三十厘米的速度（1）。急功近利者往往在看不到立竿见影回报的第三年便（2），唯有甘于寂寞、扎实深耕的人，方能在厚积之后迎来水到渠成的（3）。",
        "blanks": [
            {"idx": 1, "options": ["拔节生长", "突飞猛进", "扶摇直上", "势如破竹"], "answer": "拔节生长", "explanation_vi": "'竹子以每天三十厘米的速度拔节生长' (tre vươn lóng phát triển thần tốc) chuẩn xác tuyệt đối với hình ảnh cây tre."},
            {"idx": 2, "options": ["半途而废", "功亏一篑", "知难而退", "浅尝辄止"], "answer": "半途而废", "explanation_vi": "'看不到回报便半途而废' (bỏ dở nửa chừng ngay trước lúc thành công)."},
            {"idx": 3, "options": ["灿烂绽放", "豁然开朗", "华丽蜕变", "破土腾飞"], "answer": "华丽蜕变", "explanation_vi": "'迎来水到渠成的华丽蜕变' (đón nhận màn lột xác rực rỡ tất yếu sau tích lũy dày dặn)."}
        ]
    },
    {
        "id": "H6CP-040", "topic": "Đạo đức thiết kế thuật toán",
        "text": "今天，算法已深度介入外卖派单、信贷审核、求职简历初筛乃至新闻分发等社会运转的关键毛细血管。许多人误以为由冰冷数学公式驱动的算法天然绝对客观，但近年来的多起争议事件却敲响了警钟：如果训练数据本身暗含历史偏见，或者考核目标一味追求压榨极端配送时效，看似中立的代码就会将不公以更高效率无限放大，让身处其中的劳动者或普通用户（1）。技术本身没有善恶，赋予技术价值方向的是设计规则的人。正因如此，“算法向善”与算法透明化治理正成为全球科技伦理的核心议题：要求平台在追求效率的同时预留人性化容错空间，接受独立第三方公平审计，避免冷酷效率逻辑（2）人的尊严与安全，使人工智能真正成为增进社会福祉的（3）。",
        "blanks": [
            {"idx": 1, "options": ["苦不堪言", "防不胜防", "无所适从", "进退两难"], "answer": "苦不堪言", "explanation_vi": "'让劳动者或普通用户苦不堪言' (khiến người lao động khổ không kể xiết khi bị thuật toán ép thời gian cực đoan)."},
            {"idx": 2, "options": ["凌驾于", "取代了", "超越了", "忽视了"], "answer": "凌驾于", "explanation_vi": "'避免冷酷效率逻辑凌驾于人的尊严之上' (tránh để logic hiệu suất lạnh lùng đứng trên phẩm giá con người)."},
            {"idx": 3, "options": ["温暖利器", "可靠帮手", "强劲引擎", "坚强后盾"], "answer": "温暖利器", "explanation_vi": "'增进社会福祉的温暖利器' (công cụ sắc bén mà ấm áp nâng cao phúc lợi xã hội)."}
        ]
    },
    {
        "id": "H6CP-041", "topic": "Bảo tồn thiên văn bầu trời đêm",
        "text": "曾几何时，夏夜纳凉仰望繁星满天、辨认北斗七星与浩瀚银河，是几代人共同的童年记忆。然而随着城市霓虹灯饰与玻璃幕墙高楼不断扩张，过度照明制造的“光污染”在都市夜空织起了一张亮蒙蒙的巨网，不仅让现代孩子几乎无缘亲眼目睹灿烂星空，还严重干扰了夜行鸟类的迁徙导航与人类正常的褪黑素分泌节律。为了留住珍贵的纯粹夜色，全球已建立起上百个国际暗夜保护区，我国多地也在高原湿地和林海深处划定暗夜公园，通过改造向下照明防眩路灯、限制非必要景观泛光，将璀璨星河重新归还大地。保护暗夜并非反对现代照明，而是倡导恰如其分的科学用光，守护人类仰望星空的（1）与地球生灵休养生息的（2），这正是现代生态文明走向成熟的重要（3）。",
        "blanks": [
            {"idx": 1, "options": ["诗意权利", "浪漫情怀", "探索本能", "童年梦想"], "answer": "诗意权利", "explanation_vi": "'守护人类仰望星空的诗意权利' (gìn giữ quyền thi vị được ngước nhìn bầu trời sao của nhân loại)."},
            {"idx": 2, "options": ["自然节律", "生存家园", "宁静空间", "生态底线"], "answer": "自然节律", "explanation_vi": "'生灵休养生息的自然节律' (nhịp sinh học tự nhiên ăn khớp với '迁徙导航与褪黑素分泌节律')."},
            {"idx": 3, "options": ["标尺", "注脚", "缩影", "里程碑"], "answer": "标尺", "explanation_vi": "'生态文明走向成熟的重要标尺' (thước đo quan trọng cho sự trưởng thành của văn minh sinh thái)."}
        ]
    },
    {
        "id": "H6CP-042", "topic": "Văn hóa đọc chậm và bản dịch văn học",
        "text": "走进任何一家大型书店的外国文学专柜，往往能看到同一部世界名著陈列着七八种不同译本，封面装帧各异、营销推荐语更是令人眼花缭乱。许多读者在挑选时难免疑惑：既然原文完全一致，不同译本之间究竟差别何在？其实，文学翻译宛如钢琴家演奏同一首贝多芬奏鸣曲，尽管乐谱丝毫不差，但每位译者的母语修养、人生阅历与节奏把控各异，呈现出的艺术质感便会（1）。草率粗糙的机翻拼凑虽能勉强交代情节梗概，却把原作精妙的潜台词与韵律美感消磨得（2）；而经由名家字斟句酌打磨出的经典译本，本身就是一件独立发光的汉语艺术品。花一点时间对比试读几页译文，挑选真正令自己心折的译者之笔，是对伟大原著最起码的尊重，也是提升自身阅读审美（3）的绝佳途径。",
        "blanks": [
            {"idx": 1, "options": ["大异其趣", "截然不同", "各有千秋", "天壤之别"], "answer": "大异其趣", "explanation_vi": "'艺术质感大异其趣' (cảm xúc nghệ thuật mang sắc thái thú vị khác hẳn nhau) giàu văn phong phê bình văn học."},
            {"idx": 2, "options": ["荡然无存", "支离破碎", "所剩无几", "一干二净"], "answer": "荡然无存", "explanation_vi": "'把韵律美感消磨得荡然无存' (bào mòn sạch trơn vẻ đẹp âm điệu nguyên tác)."},
            {"idx": 3, "options": ["鉴赏力", "洞察力", "判断力", "感受力"], "answer": "鉴赏力", "explanation_vi": "'提升阅读审美鉴赏力' (nâng cao năng lực thưởng thức thẩm mỹ văn học) là kết hợp cố định."}
        ]
    },
]

# --- Embedded: part_hsk6_gap_a.py ---
# HSK 6 Gap-Sentence Insertion Part A: 20 passages (H6GS-001 .. H6GS-020), 5 gaps A-E each

HSK6_GAP_A = [
    {
        "id": "H6GS-001", "topic": "Trí tuệ xây cầu đá Triệu Châu",
        "passage": "位于河北赵县的赵州桥，由隋代著名工匠李春主持修建，距今已有一千四百多年历史。（1），它依然稳稳横跨在洨河之上，成为世界上现存最早、保存最完整的敞肩石拱桥。与传统实肩拱桥相比，赵州桥在主拱两肩各巧妙增设了两个小拱。（2）：一方面大幅减轻了桥身自重，减少了对河岸地基的压力；另一方面在山洪暴发时，（3），显著降低了洪水对桥体的冲击力。此外，为了防止漫长岁月中石块错位松动，（4），并用铁拉杆牢牢加固。这座凝结着古代工程力学巅峰智慧的石桥，（5），至今仍令中外桥梁专家赞叹不已。",
        "pool": {
            "A": "四个小拱还能起到极佳的分流泄洪作用",
            "B": "尽管历经十余次大地震与无数次洪峰冲刷",
            "C": "不仅开创了世界桥梁建筑史上的先河",
            "D": "这种独创的敞肩设计蕴含着双重力学巧思",
            "E": "工匠还在二十八道独立拱券之间嵌入腰铁"
        },
        "answers": ["B", "D", "A", "E", "C"],
        "explanations_vi": [
            "Vế sau có '依然稳稳横跨' đòi hỏi vế nhượng bộ mở đầu '尽管历经…' (B).",
            "Vế sau dùng dấu hai chấm giải thích '一方面…另一方面…', khớp với câu tổng quát '双重力学巧思' (D).",
            "Tiếp mạch '在山洪暴发时' nói về tác dụng thoát lũ của 4 vòm nhỏ (A).",
            "Sau '为了防止石块错位松动' nêu giải pháp kỹ thuật dùng thanh sắt giằng '腰铁' (E).",
            "Câu kết dùng '不仅…至今仍…' tổng kết giá trị mở đường lịch sử của cầu Triệu Châu (C)."
        ]
    },
    {
        "id": "H6GS-002", "topic": "Bí mật giấc ngủ của cá heo",
        "passage": "陆地哺乳动物睡觉时往往双目紧闭、全身放松，可生活在辽阔海洋中的海豚却绝不能如此彻底昏睡。（1），海豚是用肺呼吸的温血动物，每隔几分钟就必须浮出水面换气；同时，（2）。为了破解这一生死难题，海豚演化出了神奇的“单半球慢波睡眠”机制。（3），另一半大脑则始终保持高度警觉，负责控制游泳姿势、定时上浮呼吸并警惕天敌。有趣的是，（4），与保持清醒的那个大脑半球相连的眼睛依然睁开观察周围，而休息那侧的眼睛则微微闭合。几个小时后，两个大脑半球无缝交接班，（5）。",
        "pool": {
            "A": "当左脑或右脑进入深度休眠状态时",
            "B": "它还需要时刻提防鲨鱼等海洋掠食者的突袭",
            "C": "这样海豚就能在永不停歇的游动中完成充足睡眠",
            "D": "原因在于海洋环境对它们提出了严苛挑战",
            "E": "这种分工在海豚双眼上也有直观体现"
        },
        "answers": ["D", "B", "A", "E", "C"],
        "explanations_vi": [
            "Câu (1) mở đầu giải thích lý do cá heo không thể ngủ say hoàn toàn (D).",
            "Sau '同时' bổ sung nguy cơ thứ hai ngoài hô hấp là đề phòng cá mập (B).",
            "Giải thích cơ chế ngủ một bán cầu: khi nửa này ngủ (A) thì nửa kia tỉnh táo.",
            "Dẫn sang biểu hiện ở hai mắt cá heo ('一睁一闭') qua câu chuyển ý (E).",
            "Câu kết đúc kết tác dụng của cơ chế đổi ca giúp cá heo vừa bơi vừa ngủ đủ (C)."
        ]
    },
    {
        "id": "H6GS-003", "topic": "Sự phát triển của bản đồ cổ",
        "passage": "人类绘制地图的历史几乎与文明本身一样古老。早在数千年前，古巴比伦人便在泥板上刻下城邦与河流的大致方位，中国先秦时期也出现了以实地丈量为基础的木版与帛画地图。（1），古代制图受限于观测工具与交通条件，地图上常常混杂着传说中的神兽与想象中的未知大陆。（2）。直到大航海时代来临，指南针、六分仪与精确经纬度测量技术相继普及，（3），世界各大洲的海岸线轮廓才逐渐清晰准确起来。进入二十一世纪后，遥感卫星与激光雷达将测绘精度推进至厘米级，（4）。如今打开手机屏幕，人们不仅能即时规划避开拥堵的通勤路线，（5）。",
        "pool": {
            "A": "地理探索的客观需求倒逼测绘科学飞速跃进",
            "B": "更能透过动态图层实时感知整座城市的呼吸脉动",
            "C": "然而在相当漫长的历史阶段里",
            "D": "地图也从静态纸本彻底演化为实时更新的数字镜像",
            "E": "航海家们才得以彻底摆脱凭经验盲目摸索的困境"
        },
        "answers": ["C", "A", "E", "D", "B"],
        "explanations_vi": [
            "Chuyển ngoặt từ thành tựu cổ đại sang hạn chế kỹ thuật thời kỳ dài trước đây (C).",
            "Nối sang nguyên nhân thời đại hàng hải thúc đẩy khoa học đo vẽ tiến vọt (A).",
            "Tiếp vế '直到…普及' nêu kết quả các nhà hàng hải thoát khỏi dò dẫm mù quáng (E).",
            "Sau vệ tinh viễn thám thế kỷ 21, bản đồ biến đổi từ giấy tĩnh sang bản sao số cập nhật thực (D).",
            "Cặp '不仅能…更能…' ở câu cuối mô tả trải nghiệm ứng dụng bản đồ thông minh (B)."
        ]
    },
    {
        "id": "H6GS-004", "topic": "Nghệ thuật pha chế hương liệu tự nhiên",
        "passage": "从清晨咖啡的醇厚焦香，到雨后松林的凛冽草木味，气味总能在毫秒之间绕过理性思考，直接叩响人类记忆深处的大门。（1），嗅觉信号是唯一不经丘脑中转、直达大脑边缘系统与海马体的感官通道，而这两个区域恰恰掌管着情绪与长期记忆。（2），这便是心理学中著名的“普鲁斯特效应”。利用这一奇妙特性，现代商业空间与博物馆开始广泛引入“气味叙事”设计。（3），在宋代文人雅集特展厅里，策展团队特意弥漫起淡淡的沉香与古墨幽香，（4）。当视觉、听觉与嗅觉在展厅内和谐共鸣，（5）。",
        "pool": {
            "A": "因此某缕熟悉香气往往能瞬间唤起尘封几十年的往事画面",
            "B": "神经解剖学为我们揭开了其中奥秘",
            "C": "例如近期某历史博物馆推出的主题展览",
            "D": "历史便不再是玻璃柜里冰冷的展品，而成了身临其境的鲜活记忆",
            "E": "让观众步入展厅的一刻便仿佛穿越回千年前的江南书斋"
        },
        "answers": ["B", "A", "C", "E", "D"],
        "explanations_vi": [
            "Câu (1) mở đầu phần giải mã khoa học bằng giải phẫu thần kinh (B).",
            "Từ cơ chế trực tiếp tới vùng cảm xúc–trí nhớ suy ra kết quả '因此…' của hiệu ứng Proust (A).",
            "Sau khi giới thiệu thiết kế kể chuyện bằng mùi hương, đưa ví dụ bảo tàng lịch sử (C).",
            "Miêu tả hiệu ứng mùi trầm và mực cổ đưa khách như xuyên không về thư phòng nhà Tống (E).",
            "Câu kết tổng hợp sự cộng hưởng ba giác quan làm lịch sử sống động (D)."
        ]
    },
    {
        "id": "H6GS-005", "topic": "Chống sa mạc hóa bằng năng lượng mặt trời",
        "passage": "一望无际的荒漠日照强烈、蒸发量大，历来被视作难以利用的不毛之地，却恰恰拥有得天独厚的太阳能资源。（1），科学家与工程师在西北戈壁探索出了一种兼具发电与治沙双重价值的“光伏生态”新模式。大片深蓝色光伏电池板整齐排列在沙丘之上，不仅源源不断将炽烈阳光转化为清洁绿电，（2）。研究数据表明，电池板下方地表温度比露天沙地低五至八度，土壤水分蒸发量大幅减少约三成。（3），原本寸草不生的流沙上竟然长出了茂密的耐旱牧草与药用植物。为了避免杂草过高遮挡电池板影响发电效率，（4），既免费清理了杂草，又为当地牧民带来了丰厚的畜牧收入。（5），科技与生态智慧正让大漠戈壁焕发前所未有的绿色生机。",
        "pool": {
            "A": "更如同一排排巨型遮阳伞为脆弱沙地挡风遮阴",
            "B": "当地农户巧妙引入绵羊群在板下轮流放牧",
            "C": "正是立足这一独特的自然禀赋",
            "D": "在加上定期清洗面板流下的清水自然灌溉",
            "E": "从昔日风沙肆虐到如今绿电牧草共生共赢"
        },
        "answers": ["C", "A", "D", "B", "E"],
        "explanations_vi": [
            "Tiếp câu mở đầu nói về tài nguyên nắng trời ban, dùng '正是立足这一独特的自然禀赋' dẫn ra mô hình điện mặt trời sinh thái (C).",
            "Khớp cặp '不仅…更…' miêu tả tác dụng che nắng chắn gió của tấm pin (A).",
            "Nối tiếp độ ẩm đất cải thiện thêm nước rửa pin tự nhiên tưới giúp cỏ mọc lên (D).",
            "Giải pháp độc đáo để cỏ không che tấm pin: thả đàn cừu gặm cỏ dưới gầm pin (B).",
            "Câu kết đối chiếu quá khứ bão cát và hiện tại cộng sinh xanh (E)."
        ]
    },
    {
        "id": "H6GS-006", "topic": "Hiệu ứng neo giá trong tiêu dùng",
        "passage": "逛商场或浏览购物网站时，我们常常会在原价两千元、现价仅售七百九十九元的商品前怦然心动，觉得捡了个天大的便宜。（1），决定你心跳加速的往往不是商品本身值不值七百九十九元，而是旁边那道被划掉的“两千元”原价标签。行为经济学将这种隐蔽的心理机制称为“锚定效应”：人类在做价值判断时，极易受最先接触到的参考数字左右，（2）。商家深谙此道，常常故意在菜单最显眼处摆放一道价格高昂的招牌菜，（3），而是为了衬托出其他中等价位菜品显得格外实惠。认清锚定效应的运作规律，并非要求我们从此排斥一切促销活动，（4），在下单前先问自己一句：“即便没有任何原价对比，（5）？”",
        "pool": {
            "A": "这道菜的真正使命往往不是创造高销量",
            "B": "我依然愿意掏这么多钱买下它吗",
            "C": "可事实上，行为实验一再揭示了一个有趣真相",
            "D": "而是提醒自己在面对夸张折扣时多一分独立清醒",
            "E": "即便这个初始数字本身毫无合理依据"
        },
        "answers": ["C", "E", "A", "D", "B"],
        "explanations_vi": [
            "Chuyển ý bóc tách sự thật tâm lý đằng sau cảm giác 'mua được món hời' (C).",
            "Bổ sung sức mạnh của con số mỏ neo ngay cả khi nó chẳng có căn cứ hợp lý (E).",
            "Ghép hoàn hảo với vế sau '而是为了衬托…' qua cấu trúc '不是…而是…' (A).",
            "Ghép chuẩn với '并非要求…' qua cấu trúc '并非…而是…' (D).",
            "Hoàn thiện câu hỏi tự vấn có dấu chấm hỏi ở cuối bài (B)."
        ]
    },
    {
        "id": "H6GS-007", "topic": "Đường sắt cao tốc và du lịch cuối tuần",
        "passage": "十余年前，居住在一线城市的上班族若想利用周末去五百公里外的邻省看山看海，往往因为漫长的路途耗时而望而却步。（1），高速铁路网的织密成网彻底改写了国人的时空坐标。如今，从北京到济南、从上海到南京、从广州到桂林，只需一两小时便能平稳直达，（2）。受此带动，“周五下班出发、周日晚间归来”的跨城微度假迅速蔚然成风。人们不再执着于在长假里扎堆奔赴遥远网红景区，（3），去扬州吃一顿精致早茶、到洛阳逛一座专题博物馆，或是去莫干山民宿静静听一夜竹涛。这种轻量化、高频次的出行新风尚，（4），也让众多深藏交通沿线的中小历史名城迎来了文旅振兴的黄金契机，（5）。",
        "pool": {
            "A": "而是更乐意挑一座文化气息浓厚的小城度过惬意双休日",
            "B": "让原本遥远的跨省旅程变得如同乘坐同城地铁般轻松便捷",
            "C": "不仅极大舒缓了现代都市人的工作倦怠",
            "D": "为区域经济协调发展注入了源源不断的鲜活动力",
            "E": "然而短短十年间随着基础设施跨越式升级"
        },
        "answers": ["E", "B", "A", "C", "D"],
        "explanations_vi": [
            "Chuyển ngoặt từ thực trạng hơn 10 năm trước sang sự thay đổi đột phá của hạ tầng (E).",
            "Diễn tả hệ quả đi 1–2 giờ dễ như đi tàu điện nội đô (B).",
            "Ghép cặp '不再执着于…而是更乐意…' miêu tả xu hướng chọn thành phố nhỏ giàu văn hóa (A).",
            "Ghép cặp '不仅…也让…' nêu tác động tích cực đầu tiên giảm mệt mỏi công việc (C).",
            "Câu kết mở rộng ý nghĩa thúc đẩy kinh tế vùng đồng bộ (D)."
        ]
    },
    {
        "id": "H6GS-008", "topic": "Tiếng vọng của ngôn ngữ cơ thể trong đàm phán",
        "passage": "在高压商务谈判桌上，双方代表往往在措辞上字斟句酌，生怕不经意间泄露底牌。（1），即便语言被包装得滴水不漏，下意识流露的微表情与肢体动作仍可能悄悄暴露内心的真实盘算。谈判心理学观察发现，当一方对报价条件感到满意或产生共鸣时，身体会自然微微前倾，双掌放松摊开；（2），如双臂紧抱胸前、频繁看表或脚尖不自觉转向门口，则往往暗示着防备、焦虑或急于结束会谈。当然，经验丰富的谈判高手绝不会凭借单一动作草率下结论。（3），因为有人双臂交叉或许只是因为会议室空调温度过低。高明的观察者懂得结合整体语境、基准习惯与前后变化进行综合研判，（4），从而在微妙僵局中敏锐捕捉推进合作的突破口，（5）。",
        "pool": {
            "A": "而一旦出现防御性姿态",
            "B": "这种断章取义的解读极易导致严重误判",
            "C": "并在对方感到压力时通过舒展温和的体态传递善意",
            "D": "然而资深谈判专家却深知一个公开秘密",
            "E": "最终把剑拔弩张的博弈引向互利共赢的轨道"
        },
        "answers": ["D", "A", "B", "C", "E"],
        "explanations_vi": [
            "Chuyển ngoặt dẫn ra bí mật ngôn ngữ cơ thể phía sau lời lẽ kín kẽ (D).",
            "Đối lập với tư thế cởi mở khi hài lòng bằng '而一旦出现防御性姿态' (A).",
            "Giải thích lý do không nên vội kết luận từ một cử chỉ đơn lẻ vì dễ ngộ nhận (B).",
            "Tiếp mạch người quan sát tinh tế biết chủ động gửi tín hiệu thiện chí bằng tư thế ôn hòa (C).",
            "Câu kết đưa cuộc đàm phán tới hợp tác đôi bên cùng thắng (E)."
        ]
    },
    {
        "id": "H6GS-009", "topic": "Khám phá hệ rễ giao tiếp của rừng cây",
        "passage": "漫步在幽静古老的森林里，人们通常认为每一棵大树都是独自扎根泥土、彼此激烈争夺阳光与水分的孤立竞争者。（1）。近三十年来，林学与生态学家通过同位素追踪实验惊讶地发现，在幽暗的地表之下，隐藏着一张由数以亿计真菌菌丝织就的庞大“森林互联网”。真菌细丝紧密包裹并连接着不同树木的根系，形成了精妙的互利共生关系：（2），而树木则通过光合作用把富余的碳水化合物输送给真菌作为报酬。更令人叹为观止的是，（3）。当一棵高大母树遭遇病虫害侵袭或即将枯老时，它会借助地下菌丝网络向周边的幼苗发出化学警报信号，甚至把体内储存的大量养分定向输送给生长在林荫暗处的后代幼树。（4），正是这种超越个体利益的精妙协作网络，（5）。",
        "pool": {
            "A": "真菌帮助树木高效吸收土壤中难以获取的氮磷矿物质与水分",
            "B": "然而现代森林生态研究却彻底颠覆了这一传统印象",
            "C": "树木之间竟能通过这张地下网络彼此传递养分与预警信息",
            "D": "让整片森林展现出远超单棵树木之和的惊人生态韧性",
            "E": "大自然并非只有冷酷无情的弱肉强食"
        },
        "answers": ["B", "A", "C", "E", "D"],
        "explanations_vi": [
            "Đảo ngược quan niệm cũ rằng cây cối chỉ cạnh tranh đơn độc (B).",
            "Nối sau dấu hai chấm giải thích quan hệ cộng sinh hai chiều nấm giúp cây – cây nuôi nấm (A).",
            "Mở đầu chi tiết kỳ diệu hơn: cây truyền chất dinh dưỡng và tín hiệu cảnh báo cho nhau (C).",
            "Bình luận nâng tầm triết lý thiên nhiên không chỉ có cạnh tranh khốc liệt (E).",
            "Kết luận mạng lưới cộng tác tạo nên sức chống chịu sinh thái vượt trội cho cả khu rừng (D)."
        ]
    },
    {
        "id": "H6GS-010", "topic": "Hồi sinh nghề làm giấy thủ công cổ",
        "passage": "在贵州黔东南的青山深处，有一种沿袭了上千年的古老花草纸制作工艺。工匠以当地野生的构树皮为原料，经过采剥、蒸煮、漂洗、捣浆等多道纯手工工序，再在抄纸帘上巧妙铺撒新鲜采摘的野菊花、蕨类叶片与彩蝶花瓣，晾干后便成了一张张散发着山野清香的艺术纸张。（1），工业机制纸物美价廉，这项耗时费力的传统古法一度陷入后继无人的窘境。（2），一群热爱非遗的年轻设计师走进大山，与坚守老作坊的村民展开深度共创。他们保留了古法造纸天然柔韧的独特肌理，（3），先后开发出灯罩、立体笔记本、定制请柬与家居挂画等数十款高附加值文创产品。（4），不仅在国内外设计展会上屡获殊荣，更让村里二十多户留守妇女在家门口实现了稳定就业。（5），真正实现了让老手艺在现代生活中活态传承。",
        "pool": {
            "A": "然而在现代工业浪潮的猛烈冲击下",
            "B": "这些融汇了山野诗意与现代巧思的作品一经面世便供不应求",
            "C": "古老的非遗技艺由此彻底摆脱了只能靠补贴维系的被动局面",
            "D": "转机出现在五年前的一个春天",
            "E": "同时将传统大张宣纸尺寸灵活调整以适配现代生活场景"
        },
        "answers": ["A", "D", "E", "B", "C"],
        "explanations_vi": [
            "Chuyển sang giai đoạn khó khăn trước làn sóng giấy công nghiệp (A).",
            "Mở bước ngoặt 5 năm trước khi nhóm nhà thiết kế trẻ vào núi (D).",
            "Song hành cùng việc giữ kết cấu tự nhiên là điều chỉnh kích thước linh hoạt cho đời sống hiện đại (E).",
            "Tác phẩm ra mắt đắt hàng, thắng giải và tạo việc làm cho phụ nữ nông thôn (B).",
            "Chốt lại nghề di sản thoát cảnh trông chờ trợ cấp và sống khỏe trong đời sống hiện đại (C)."
        ]
    },
    {
        "id": "H6GS-011", "topic": "Khoa học về sự sáng tạo khi đi bộ",
        "passage": "历史上许多伟大的作家、哲学家和科学家都有一个共同癖好——每日长时间散步。贝多芬习惯午饭后带着乐谱本在维也纳郊外林间漫步，达尔文则在庄园的“沉思小径”上日复一日地踱步推演进化论。（1）？斯坦福大学行为研究团队曾设计过一组严谨对比实验，测试受试者在室内静坐与自由步行两种状态下的发散思维表现。（2）：无论在户外林荫道还是室内跑步机上，受试者步行时的创意产出量平均比静坐时高出整整六成，而且这种思维活跃状态在坐下后仍会持续一段时间。研究者分析指出，（3），使大脑的注意力过滤器暂时放松，原本被理性审查挡在门外的奇思妙想便得以自由浮现。不过实验同时发现，（4），因为单一正确答案的推理更依赖高度集中的分析力。（5），当你苦思冥想却陷入死胡同时，不妨立刻站起身走上十五分钟。",
        "pool": {
            "A": "步行并不能明显提升解决封闭式逻辑难题的准确率",
            "B": "实验结果令科研人员大感振奋",
            "C": "行走与灵光乍现之间究竟隐藏着怎样的生理关联",
            "D": "因此下次面对需要创意破局的棘手任务",
            "E": "步行这种低耗能且富有节律的身体运动改善了大脑供血"
        },
        "answers": ["C", "B", "E", "A", "D"],
        "explanations_vi": [
            "Khớp dấu chấm hỏi '？' đặt vấn đề liên hệ sinh lý giữa đi bộ và sáng tạo (C).",
            "Nối trước dấu hai chấm báo hiệu kết quả thí nghiệm đầy phấn khích (B).",
            "Giải thích cơ chế sinh học: đi bộ nhịp nhàng giúp lưu thông máu não và thả lỏng bộ lọc chú ý (E).",
            "Sau '不过实验同时发现' nêu giới hạn với bài toán logic đóng có một đáp án duy nhất (A).",
            "Câu kết dùng '因此' khuyên đứng dậy đi bộ 15 phút khi bí ý tưởng sáng tạo (D)."
        ]
    },
    {
        "id": "H6GS-012", "topic": "Trí tuệ thiết kế vườn cổ Tô Châu",
        "passage": "在江南寸土寸金的古城街巷之间，苏州古典园林面积往往只有寥寥数亩，踏入其中却总让人产生“咫尺之内再造乾坤”的深邃开阔之感。（1），正是古代造园大师出神入化的空间障景与借景艺术。一进园门，迎面而来的往往不是一览无余的宏大广场，而是一座玲珑叠石假山或粉墙花窗，（2），促使游人沿着曲折回廊徐徐前行，体验“山重水复疑无路，柳暗花明又一村”的惊喜层次。更有巧思的是“借景”手法：（3），比如拙政园巧妙利用水面与亭台视角的构图，将数里之外高耸入云的北寺塔自然纳入园中画框，使有限的私家宅院瞬间拥有了无限延伸的天际线。（4），苏州园林之所以被誉为东方美学典范，（5）。",
        "pool": {
            "A": "园主并不局限于高墙以内的方寸天地，而是把园外远山宝塔化为己有",
            "B": "制造出这种小中见大视觉魔力的核心密码",
            "C": "正因为它把自然山水的灵秀意境凝练进了步移景异的日常居所",
            "D": "以此刻意遮挡视线、拉长游览动线",
            "E": "一墙一窗皆藏诗意，一石一水尽显匠心"
        },
        "answers": ["B", "D", "A", "E", "C"],
        "explanations_vi": [
            "Câu (1) nối trực tiếp phép ảo thuật không gian 'nhỏ mà rộng' sang nguyên lý thiết kế (B).",
            "Giải thích mục đích đặt hòn non bộ hay vách hoa ngay cửa để che tầm nhìn kéo dài tuyến dạo (D).",
            "Diễn giải thủ pháp '借景' (mượn cảnh) đưa núi xa và tháp cổ ngoài tường vào khung ngắm (A).",
            "Câu chuyển kết giàu chất thơ tổng quát mọi chi tiết vườn đều ẩn chứa tâm huyết (E).",
            "Khớp cấu trúc '之所以…正因为它…' chốt lý do vườn Tô Châu là mẫu mực mỹ học phương Đông (C)."
        ]
    },
    {
        "id": "H6GS-013", "topic": "Vai trò của thất bại có kiểm soát trong kỹ thuật",
        "passage": "在航天发射、高铁桥梁与大型软件工程领域，工程师们既追求万无一失的极致可靠，又从不幻想靠一次设计便完美无瑕。（1），在正式交付使用之前主动制造并暴露缺陷，恰恰是通向高可靠性的核心秘诀。互联网架构界流行一种被称为“混沌工程”的测试方法：（2），工程师会有计划地在可控环境中随机切断某台服务器电源、模拟网络延迟甚至制造数据库故障，以检验整套系统能否在突发冲击下自动切换备份、平稳渡过危机。（3），如果平时一味逃避压力测试，隐藏在代码深处的脆弱环节就会在客流高峰的某一天集中爆发，酿成难以挽回的重大事故。这一工程哲学对个人成长同样富有启发：（4），勇敢走出绝对舒适区迎接适度挑战，（5）。",
        "pool": {
            "A": "在日常低风险情境下主动暴露短板并及时修补",
            "B": "与其等到灾难不期而至时束手无策",
            "C": "恰恰相反，现代可靠性工程信奉一条铁律",
            "D": "远比在真实系统上线后被动救火要明智得多",
            "E": "方能在真正的人生大考面前从容应对、稳操胜券"
        },
        "answers": ["C", "B", "D", "A", "E"],
        "explanations_vi": [
            "Chuyển ý ngược bằng '恰恰相反' dẫn ra nguyên tắc cốt lõi của kỹ thuật độ tin cậy (C).",
            "Đặt giả thiết đối chiếu '与其等到灾难…' mở ra phương pháp kỹ thuật hỗn loạn (Chaos Engineering) (B).",
            "Đánh giá tính khôn ngoan của chủ động kiểm thử trước khi vận hành thật (D).",
            "Mở rộng triết lý kỹ thuật sang phát triển bản thân: chủ động lộ điểm yếu trong môi trường rủi ro thấp để sửa (A).",
            "Câu kết '方能…' nêu kết quả vững vàng trước thử thách lớn của cuộc đời (E)."
        ]
    },
    {
        "id": "H6GS-014", "topic": "Sự hồi sinh của chợ sách cũ cuối tuần",
        "passage": "每逢周日清晨，老城护城河畔的梧桐树荫下便会陆续支起上百个蓝白相间的帆布摊位，迎来一周一度的旧书集市。（1），摊主们细心地把泛黄的连环画、绝版艺术画册、上世纪八十年代的文学期刊按类别码放整齐，空气中弥漫着淡淡的旧纸墨香。前来赶集的读者年龄跨度极大：（2），也有背着帆布包专程来寻觅绝版设计图录的年轻插画师。比起一键下单次日送达的电商平台，旧书市集最迷人的地方在于“不可预期的偶遇”。（3），你可能原本只想找一本词典，却在角落的纸箱里意外翻到一本夹着老电车票的绝版诗集。摊主与书友之间常常因为同一位作家聊得投机，干脆就地泡上一杯清茶促膝畅谈。（4），它不仅让蒙尘好书重遇知音，（5）。",
        "pool": {
            "A": "既有戴着老花镜耐心淘选地方史志的退休教授",
            "B": "更在算法精准推送的年代里保留了珍贵的人际温度与邂逅惊喜",
            "C": "天刚蒙蒙亮，这里便已透出浓浓的书卷气息",
            "D": "你永远不知道下一秒会从书堆里淘出怎样的宝藏",
            "E": "这种兼具淘书雅趣与市井温情的文化市集正重获城市青睐"
        },
        "answers": ["C", "A", "D", "E", "B"],
        "explanations_vi": [
            "Miêu tả khung cảnh tờ mờ sáng chợ sách bắt đầu nhộn nhịp (C).",
            "Khớp cặp '既有…也有…' khắc họa độ tuổi độc giả đa dạng (A).",
            "Triển khai khái niệm '不可预期的偶遇' bằng câu 'không bao giờ biết sẽ tìm thấy báu vật gì tiếp theo' (D).",
            "Câu tổng kết chuyển sang đánh giá giá trị của phiên chợ văn hóa (E).",
            "Khớp cặp '不仅…更…' chốt giá trị giữ gìn hơi ấm giao tiếp giữa thời đại thuật toán (B)."
        ]
    },
    {
        "id": "H6GS-015", "topic": "Âm hưởng của kiến trúc nhà hát giao hưởng",
        "passage": "走进一座世界顶级的交响音乐厅，细心的观众常会发现一个耐人寻味的现象：无论舞台上的小提琴轻声独奏还是铜管乐器齐鸣，几乎看不到任何现代扩音喇叭，坐在最后一排的听众却依然能清晰听见每一丝细腻颤音。（1），奥秘全在于建筑声学设计师对空间几何形态与材质的极致雕琢。为了避免声波在平行硬墙之间来回反射造成刺耳回声，（2），将侧墙设计成锯齿状或波浪形扩散板，让声音均匀柔和地包裹住大厅的每一个角落。同时，天花板上方往往悬挂着多块角度可精密调节的声学反射云板，（3）。就连观众席座椅的面料选择也大有讲究：（4），确保排练空场与座无虚席时的混响时间几乎保持一致。（5），堪称建筑艺术与物理科学完美融合的典范。",
        "pool": {
            "A": "让高空声能恰到好处地折返到乐手与观众耳畔",
            "B": "即便没有电子扩音设备加持，声音竟能如此饱满澄澈",
            "C": "设计师彻底摒弃了普通礼堂方方正正的呆板布局",
            "D": "一座顶级音乐厅本身就是一件巨大而精密的乐器",
            "E": "其吸音系数经过严密测算，尽可能接近人体穿着衣物时的吸音效果"
        },
        "answers": ["B", "C", "A", "E", "D"],
        "explanations_vi": [
            "Nhấn mạnh sự kỳ diệu khi không cần loa điện tử mà âm thanh vẫn rõ trong để dẫn ra bí mật âm học (B).",
            "Nêu biện pháp bỏ bố cục vuông vức cứng nhắc để thiết kế tường khuếch tán răng cưa (C).",
            "Giải thích chức năng các tấm phản xạ treo trần hướng năng lượng âm về tai nhạc công và khán giả (A).",
            "Giải thích lý do chọn chất liệu ghế có hệ số hút âm gần tương đương người ngồi (E).",
            "Câu kết ví cả nhà hát như một nhạc cụ khổng lồ tinh xảo kết hợp nghệ thuật và vật lý (D)."
        ]
    },
    {
        "id": "H6GS-016", "topic": "Chu trình phát triển của thành phố bọt biển",
        "passage": "过去几十年城市快速扩张中，大量自然河塘被填平，泥土路面被不透水的水泥与沥青大面积覆盖，城市地面宛如穿上了一层厚厚的硬壳。（1）：一遇短时强降雨，雨水无法顺畅渗入地下，瞬间汇聚低洼路段形成严重内涝；可雨过天晴进入旱季，整座城市又往往面临地下水枯竭与绿化缺水的双重尴尬。为了扭转这种“逢雨必涝、雨停即旱”的困境，“海绵城市”建设理念应运而生。（2），而是通过下沉式绿地、透水铺装、雨水花园与人工湿地等绿色基础设施，像一块弹性十足的天然海绵一样，（3）。经由植被土壤自然净化的雨水被储存在地下调蓄池中，（4），用于道路冲洗、公园浇灌与景观补水。如今，越来越多试点城区告别了“看海”窘境，（5）。",
        "pool": {
            "A": "它不再单纯依赖不断加粗地下排水管道“快排硬扛”",
            "B": "在降雨时就地吸纳、蓄存与缓释多余径流",
            "C": "这种硬化地表带来的生态弊端很快显现出来",
            "D": "在干旱季节又可按需重新释放利用",
            "E": "朝着水城共融、生态韧性的宜居图景稳步迈进"
        },
        "answers": ["C", "A", "B", "D", "E"],
        "explanations_vi": [
            "Dẫn trước dấu hai chấm mở ra hai mặt hại 'mưa là ngập, tạnh là hạn' do bê tông hóa (C).",
            "Ghép hoàn hảo với vế sau '而是通过…' theo khung '不再单纯…而是…' (A).",
            "Giải thích cơ chế bọt biển thấm hút trữ nước khi trời mưa (B).",
            "Đối ứng với '在降雨时' nêu công dụng xả tái sử dụng vào mùa khô (D).",
            "Câu kết khẳng định bước tiến hướng tới đô thị sinh thái hòa hợp với nước (E)."
        ]
    },
    {
        "id": "H6GS-017", "topic": "Trí tuệ chữ viết trong bảo tàng giáp cốt văn",
        "passage": "一百二十多年前，金石学者王懿荣因病抓药时，偶然在中药“龙骨”碎片上发现了一些刀法奇古的刻画符号，由此揭开了三千多年前商代甲骨文的神秘面纱。（1），作为目前已知中国最早的成熟文字体系，甲骨文不仅实证了文献记载的商王朝信史，更完整保存了汉字造字的初始密码。然而，目前已发现的约四千五百个甲骨单字中，得到学界公认破译的尚不足三分之一，剩余大量冷僻字仍如同沉睡千年的谜题。（2），过去全凭学者耗费数十年翻检拓片、人工缀合残片，进度极为缓慢。（3），人工智能图像识别与大语言模型正成为古文字学家的得力助手：算法能够毫秒级比对数万张残片边缘纹路实现自动缀合，并结合字形演变规律辅助推测未知字义。更令人惊喜的是，（4），通过趣味表情包、文创盲盒与校园互动字谜走进公众视野，（5）。",
        "pool": {
            "A": "沉寂三千年的古老刻符正以青春活泼的姿态破圈传播",
            "B": "如今随着多学科交叉技术介入",
            "C": "这项惊世发现瞬间震动了整个史学界与考古界",
            "D": "甲骨文也正褪去高冷艰深的学术外衣",
            "E": "释读与拼合残缺甲骨的难度超乎常人想象"
        },
        "answers": ["C", "E", "B", "D", "A"],
        "explanations_vi": [
            "Tiếp câu phát hiện giáp cốt văn bằng '这项惊世发现瞬间震动…' (C).",
            "Giải thích độ khó khổng lồ của việc giải mã và ghép mảnh thủ công trước đây (E).",
            "Chuyển sang hiện tại nhờ công nghệ liên ngành và AI hỗ trợ (B).",
            "Mở ý phổ biến đại chúng: giáp cốt văn trút bỏ vẻ hàn lâm khó gần (D).",
            "Câu kết nhấn mạnh chữ khắc ba nghìn năm đang lan tỏa trẻ trung sinh động (A)."
        ]
    },
    {
        "id": "H6GS-018", "topic": "Lý do không nên tin tuyệt đối vào trực giác đầu tiên",
        "passage": "生活中，人们常常推崇“第一印象”和“第六感”，认为瞬间的直觉判断最真实准确。（1），诺贝尔经济学奖得主丹尼尔·卡尼曼在其著作中将人类思维划分为两套系统：系统一运行飞快、依赖直觉与经验捷径，系统二则缓慢审慎、负责深度逻辑演算。日常过马路、辨认熟人表情时，系统一确实高效省力；（2），一旦面对陌生复杂的财务决策、医学数据或陌生人品格评判，系统一的草率捷径就极易触发“以偏概全”“幸存者偏差”等认知陷阱。（3），比如仅凭某位面试者穿着名牌、口才流利便下意识认定其业务能力出众，却忽略了核查其过往项目的真实业绩。因此，面对关乎长远利益的重大抉择时，（4），有意识地唤起系统二介入复核，列出正反两面证据清单，（5）。",
        "pool": {
            "A": "光环效应便是日常生活里最常见的直觉误判之一",
            "B": "我们需要刻意给飞速运转的直觉踩下一脚刹车",
            "C": "但这套高效机制并非在任何场合都可靠无误",
            "D": "方能避开情绪与偏见陷阱，做出经得起时间检验的理性判断",
            "E": "然而现代认知心理学却对盲目迷信直觉提出了理性警示"
        },
        "answers": ["E", "C", "A", "B", "D"],
        "explanations_vi": [
            "Chuyển ý cảnh báo việc tin mù quáng vào trực giác, dẫn vào học thuyết Kahneman (E).",
            "Sau khen hiệu suất Hệ thống 1 trong việc thường ngày, chuyển sang giới hạn của nó (C).",
            "Nối trước ví dụ về ứng viên ăn mặc sang nói khéo — điển hình hiệu ứng hào quang (A).",
            "Đưa khuyến nghị chủ động 'đạp phanh' trực giác để gọi Hệ thống 2 kiểm chứng (B).",
            "Chốt kết quả đưa ra phán đoán lý trí vượt qua cạm bẫy thiên kiến (D)."
        ]
    },
    {
        "id": "H6GS-019", "topic": "Hành trình bảo tồn động vật hoang dã cao nguyên",
        "passage": "海拔四千多米的可可西里无人区，空气稀薄、风雪凛冽，却孕育着高原精灵——藏羚羊。每年五六月间，数以万计的待产母藏羚羊会沿着延续千百年的古老迁徙路线，长途跋涉数百公里前往腹地卓乃湖产仔。（1），上世纪八九十年代疯狂的非法盗猎曾让藏羚羊种群数量断崖式锐减至不足两万只，物种几近灭绝边缘。（2），几代野生动物保护巡山队员顶风冒雪驻守在生命禁区，用青春乃至生命筑起了反盗猎钢铁防线。更令人动容的是，修建青藏铁路与公路时，工程团队不惜大幅增加造价，专门在藏羚羊必经之地架设了三十三处高架迁徙通道，（3）。每逢迁徙高峰，护路工作人员还会主动实施临时交通管制，静静等候羊群从容穿过公路。（4），如今藏羚羊种群已稳步恢复至七万多只，濒危等级成功下调。（5）。",
        "pool": {
            "A": "在长达三十余年的不懈守护与法治严打下",
            "B": "确保现代化钢铁动脉不会阻断高原生灵的生命之旅",
            "C": "这场跨越数十年的人与自然双向奔赴，写就了世界野生动物保护史上的动人奇迹",
            "D": "然而令人痛心的是",
            "E": "面对这场迫在眉睫的生态浩劫"
        },
        "answers": ["D", "E", "B", "A", "C"],
        "explanations_vi": [
            "Chuyển sang ký ức đau lòng về nạn săn trộm thập niên 80–90 (D).",
            "Mở đầu hành động kiên cường của đội tuần tra trước thảm họa sinh thái cấp bách (E).",
            "Giải thích ý nghĩa 33 cầu vượt cho linh dương di cư không bị tuyến đường sắt chia cắt (B).",
            "Tổng kết sau hơn 30 năm kiên trì bảo vệ, quần thể phục hồi lên hơn 70.000 cá thể (A).",
            "Câu kết ca ngợi kỳ tích bảo tồn động vật hoang dã đầy xúc động (C)."
        ]
    },
    {
        "id": "H6GS-020", "topic": "Sức mạnh của văn hóa đọc gia đình",
        "passage": "许多家长苦恼于孩子一放学就抱着平板电脑刷视频，买回一整书架世界名著却被束之高阁，无论怎么催促唠叨都收效甚微。（1），教育学者在长期家庭追踪调研中发现，决定孩子是否发自内心爱上阅读的最强变量，既不是家庭藏书数量，也不是报了多少写作培训班，而是父母自身在家的日常行为习惯。（2），如果父母每天下班后自己就窝在沙发里紧盯手机屏幕，却板着脸命令孩子“赶紧回屋看书去”，孩子潜意识里自然会把阅读视作枯燥的惩罚，把刷手机当成诱人的奖励。（3）。相反，那些每晚固定熄灭电视半小时、全家各自捧书静读并顺口聊聊书中有趣片段的家庭，无需任何强迫，孩子从小便把翻书当成了像吃饭喝水一样自然愉悦的日常。（4），与其费尽口舌反复说教，（5）。",
        "pool": {
            "A": "言传永远抵不过身教的力量",
            "B": "不如父母自己先放下手机，在温暖台灯下安静翻开一本书",
            "C": "为什么同样的藏书环境在不同家庭会产生天壤之别呢",
            "D": "榜样的力量往往在无声之中塑造着孩子的价值偏好",
            "E": "这种言行不一的示范效应恰恰起到了适得其反的作用"
        },
        "answers": ["C", "D", "E", "A", "B"],
        "explanations_vi": [
            "Đặt câu hỏi chuyển tiếp lý giải sự khác biệt giữa các gia đình cùng mua nhiều sách (C).",
            "Mở đầu phân tích sức mạnh làm gương âm thầm định hình sở thích trẻ (D).",
            "Đánh giá hậu quả phản tác dụng của kiểu cha mẹ nói một đằng làm một nẻo (E).",
            "Đúc kết quy luật 'lời dạy không thắng nổi tấm gương hành động' (A).",
            "Khớp cặp '与其…不如…' chốt lời khuyên cha mẹ hãy tự mở sách trước (B)."
        ]
    },
]

# --- Embedded: part_hsk6_gap_b.py ---
# HSK 6 Gap-Sentence Insertion Part B: 20 passages (H6GS-021 .. H6GS-040), 5 gaps A-E each

HSK6_GAP_B = [
    {
        "id": "H6GS-021", "topic": "Lịch sử chữ viết và nghề in chữ rời",
        "passage": "在雕版印刷盛行的唐宋之交，印制一部长篇典籍往往需要刻工耗费数年雕刻数千块木板，既耗材费工，一旦刻错一字便可能整版作废。（1）。北宋平民发明家毕昇凭借敏锐观察，创造性地用胶泥刻制单个反体字模，经窑火烧硬后排入敷有松脂蜡的铁框中加热固定，印完一版再烤化拆散，字模可反复拼排使用。（2），这项活字印刷术将书籍印制效率成倍放大，彻底打破了典籍长期被少数贵族垄断的局面。（3），后来又衍生出木活字、铜活字等多种精进工艺，并沿着丝绸之路远播朝鲜、日本与欧洲大陆，直接助推了世界范围内的知识普及与思想启蒙。（4），印刷载体虽已迭代为无纸化电子屏幕与激光排印，（5）。",
        "pool": {
            "A": "尽管千年之后的今天",
            "B": "正是为了破解这一制约文化传播的效率瓶颈",
            "C": "但毕昇当年“模块化重组”的伟大智慧依然闪耀在现代信息科技的核心底层",
            "D": "极大地降低了普通读书人获取知识的成本门槛",
            "E": "此后数百年间，这项技术不断演化升级"
        },
        "answers": ["B", "D", "E", "A", "C"],
        "explanations_vi": [
            "Mở đầu giải thích động lực phát minh chữ rời để tháo nút thắt in khắc bản gỗ (B).",
            "Nêu tác động giảm mạnh chi phí tiếp cận tri thức cho người đọc bình dân (D).",
            "Nối sang quá trình cải tiến thành chữ gỗ, chữ đồng và lan truyền ra thế giới (E).",
            "Mở vế nhượng bộ '尽管…' đối chiếu thời đại màn hình điện tử ngày nay (A).",
            "Khớp với '尽管' bằng '但…' khẳng định trí tuệ mô-đun của Tất Thăng vẫn sống mãi (C)."
        ]
    },
    {
        "id": "H6GS-022", "topic": "Khoa học về sự đồng cảm trong âm nhạc",
        "passage": "为什么一首没有一句歌词的纯器乐大提琴曲，仅仅响起几个低沉音符，就能让素未谋面的不同国家听众同时眼眶湿润？（1），人类大脑对声音频谱与节奏起伏的解码机制高度共通，远早于具体语言文字的形成。音乐神经科学研究表明，大提琴与人声中音区的频率高度重合，（2），从而直接触发大脑中负责共情与情感共振的镜像神经元网络。不仅如此，当一场音乐会现场数百名观众同步聆听同一段渐强乐章时，（3），连呼吸频率与心率波动都会出现奇妙的趋同现象。（4），人类祖先或许正是依靠集体哼唱与击节歌舞凝聚部落共识、抵御恐惧。（5），音乐始终是跨越族群与国界最温柔也最强大的通用语言。",
        "pool": {
            "A": "其如泣如诉的音色极易被大脑直觉识别为亲近之人的情绪倾诉",
            "B": "演化人类学家甚至据此推测",
            "C": "跨文化心理声学实验给出了迷人答案",
            "D": "从远古篝火旁到现代音乐厅",
            "E": "彼此之间的神经活动竟会产生隐秘的同步共振"
        },
        "answers": ["C", "A", "E", "B", "D"],
        "explanations_vi": [
            "Trả lời câu hỏi mở đầu bằng kết quả thí nghiệm tâm lý âm học xuyên văn hóa (C).",
            "Giải thích vì tần số cello trùng giọng người nên não nhận diện như lời tâm sự giàu cảm xúc (A).",
            "Nêu hiện tượng đồng bộ hóa sóng não, nhịp thở và nhịp tim trong khán phòng (E).",
            "Dẫn giả thuyết của các nhà nhân loại học tiến hóa về nguồn gốc ca hát tập thể (B).",
            "Câu kết nối dòng thời gian từ lửa trại viễn cổ đến nhà hát hiện đại (D)."
        ]
    },
    {
        "id": "H6GS-023", "topic": "Cải tạo hành lang sông đô thị",
        "passage": "许多依水而建的工业城市在二十世纪中后期，曾把宝贵的滨江岸线密密麻麻地让给了货运码头、化工厂与封闭仓库，市民明明生活在江边，却常年面临“临江不见江、亲水难近水”的遗憾。（1），随着产业转型升级与生态文明理念深入人心，各大沿江城市陆续启动了声势浩大的滨水空间“还岸于民”工程。老码头和污染厂区有序搬迁腾退后，规划师并没有用千篇一律的水泥护坡取而代之，（2），保留原生芦苇滩涂与历史工业塔吊遗存，串联起连续贯通的跑步道、骑行道与亲水漫步道。（3），黄昏时分，白发老人摇扇纳凉、年轻父母推着婴儿车赏落日、乐队在露天广场即兴弹唱，昔日灰暗封闭的生产岸线彻底蜕变为生机勃勃的生活秀带。（4），它不仅显著提升了城市防洪韧性与生物多样性，（5）。",
        "pool": {
            "A": "更让每位普通市民免费共享了城市最稀缺的风景资源",
            "B": "如今漫步在绵延数十公里的生态滨江岸线",
            "C": "而是采用柔和生态护岸与工业记忆留白相结合的手法",
            "D": "这场从工业岸线到生活秀带的华丽转身",
            "E": "近十年来，这一历史格局迎来了根本性逆转"
        },
        "answers": ["E", "C", "B", "D", "A"],
        "explanations_vi": [
            "Mở đầu bước ngoặt đảo ngược cục diện 10 năm gần đây (E).",
            "Khớp cặp '并没有…而是…' tả kỹ thuật bờ kè sinh thái mềm kết hợp lưu giữ ký ức công nghiệp (C).",
            "Chuyển sang khung cảnh sống động hiện tại dọc tuyến bờ sông hàng chục km (B).",
            "Tổng kết ý nghĩa của cuộc chuyển mình từ bờ công nghiệp sang dải sinh hoạt cộng đồng (D).",
            "Khớp cặp '不仅…更…' nhấn mạnh mọi người dân đều được hưởng miễn phí cảnh quan quý giá (A)."
        ]
    },
    {
        "id": "H6GS-024", "topic": "Trí tuệ chọn lọc thông tin của nhà báo điều tra",
        "passage": "在人人手持智能手机皆可瞬间发布现场图文的新媒体时代，新闻速度被压缩到了以秒计算，但信息失真与情绪反转的频率也随之飙升。（1），深度调查记者的存在价值不仅没有减弱，反而显得前所未有的珍贵。面对一桩扑朔迷离的公共热点事件，专业调查记者绝不会仅凭几段剪辑片段或单方爆料便仓促定论。（2），他们必须奔赴事发一线，交叉比对多方当事人的独立证词，查验工商财务档案与权威检测报告，确保稿件中每一个时间、数字和因果链条都经得起最严苛的事实核查。（3），有时耗时数月打磨出的一篇深度报道，点击量或许不及几秒钟博眼球的娱乐八卦，但它所厘清的真相与推动的制度完善却意义深远。（4），快速流传的是喧嚣与情绪，（5）。",
        "pool": {
            "A": "正是在这样泥沙俱下的信息洪流之中",
            "B": "尽管这种笨功夫耗时费力且常常面临重重阻力",
            "C": "而真正能够沉淀下来守护社会公正的，永远是扎实克制的专业调查",
            "D": "相反，遵循“孤证不立”的新闻铁律",
            "E": "事实一再向公众证明"
        },
        "answers": ["A", "D", "B", "E", "C"],
        "explanations_vi": [
            "Nối bối cảnh tin giả tràn lan để tôn vinh giá trị phóng viên điều tra (A).",
            "Đối lập với việc vội kết luận bằng nguyên tắc nghề nghiệp 'một chứng cứ đơn lẻ chưa đủ lập luận' (D).",
            "Nhượng bộ thừa nhận công sức tốn kém, khó khăn nhưng tạo ra giá trị cải cách sâu xa (B).",
            "Câu dẫn đúc kết quy luật từ thực tế (E).",
            "Khớp vế đối xứng với '快速流传的是…' bằng '而真正能够沉淀下来…' (C)."
        ]
    },
    {
        "id": "H6GS-025", "topic": "Bí ẩn kiến trúc thông gió tự nhiên của tổ mối",
        "passage": "非洲津巴布韦的干热草原上，白天气温常飙升至四十摄氏度以上，夜晚又骤降至几度，但矗立在草丛中高达数米的非洲白蚁丘内部，却常年奇迹般地稳定保持在三十摄氏度左右。（1），白蚁并非自己啃食干木为生，而是在蚁丘深处培育真菌农场，这些娇嫩真菌对温湿度波动极为敏感，稍有偏差便会全军覆没。为了守护赖以生存的“地下粮仓”，白蚁在泥土堆砌的高塔内外构筑了极为精密的通风管道网：（2），白天通过无数微小气孔把炙热空气经湿润地下通道冷却后再送入核心区，夜间则利用热空气上升原理将内部积聚的废气与热量顺着顶部烟囱排出。（3），建筑师米克·皮尔斯从中汲取灵感，在哈拉雷设计建造了一座震惊世界的“东门中心”商业办公楼。（4），整栋大楼没有安装传统耗电巨大的中央空调，能耗却仅为同等规模现代写字楼的十分之一。（5）。",
        "pool": {
            "A": "仿生学正是这样一次次将自然界的生存绝技转化为人类的绿色科技",
            "B": "如此严苛的恒温需求究竟源自何处呢",
            "C": "这一巧夺天工的自然恒温机制很快吸引了现代建筑界的目光",
            "D": "它通过巧妙调控不同时段的气孔开合",
            "E": "该建筑全面模拟了白蚁丘的烟囱效应与混凝土蓄热调温结构"
        },
        "answers": ["B", "D", "C", "E", "A"],
        "explanations_vi": [
            "Đặt câu hỏi chuyển tiếp giải thích vì sao gò mối cần giữ nhiệt độ chuẩn 30°C (B).",
            "Nối sau dấu hai chấm mô tả cơ chế đóng mở lỗ khí theo thời điểm ngày đêm (D).",
            "Chuyển từ tự nhiên sang kiến trúc sư Mick Pearce lấy cảm hứng thiết kế tòa nhà Eastgate (C).",
            "Giải thích cách tòa nhà mô phỏng hiệu ứng ống khói và giữ nhiệt bê tông không cần điều hòa (E).",
            "Câu kết ca ngợi khoa học phỏng sinh học biến tuyệt kỹ tự nhiên thành công nghệ xanh (A)."
        ]
    },
    {
        "id": "H6GS-026", "topic": "Hiệu ứng của việc đặt mục tiêu hệ thống thay vì kết quả",
        "passage": "每年年初，无数人热衷于在备忘录里写下“瘦下十公斤”“通过最高级语言考试”或“攒够十万元”等宏伟目标，可到了年中回顾时，绝大多数人却已悄然放弃。（1），畅销书作家与行为专家提出了一个发人深省的观点：决定成败的往往不是目标本身定得多么诱人，而是你日常运转的“行为系统”。（2），在任何一场马拉松比赛中，冲过终点的冠军与半途退赛的选手最初设定的目标其实完全相同，真正拉开差距的，是日复一日的配速训练、饮食管理和伤病恢复流程。过度紧盯遥远结果还暗藏另一重隐忧：（3），在达到终点前的漫长日子里持续处于“尚未成功”的焦虑中，一旦达成目标后又容易立刻失去动力反弹回原点。（4），把注意力从“我要得到什么分数”转向“我每天如何享受二十分钟高质量练习”，（5）。",
        "pool": {
            "A": "它容易让人把幸福感无限期推迟到未来",
            "B": "与其反复焦虑地修改目标清单，不如踏实搭建一套轻松可持续的日常系统",
            "C": "为什么仅仅设定清晰目标并不足以保证成功呢",
            "D": "成长自然会在不知不觉间水到渠成地到来",
            "E": "只要观察竞技赛场便不难发现"
        },
        "answers": ["C", "E", "A", "B", "D"],
        "explanations_vi": [
            "Đặt câu hỏi chuyển tiếp lý giải vì sao chỉ đặt mục tiêu vẫn hay bỏ cuộc (C).",
            "Dẫn ví dụ trực quan từ đường đua marathon cho thấy mục tiêu ai cũng giống nhau (E).",
            "Giải thích mối lo thứ hai: trì hoãn hạnh phúc đến tương lai và dễ chán sau khi đạt đích (A).",
            "Đưa lời khuyên chuyển từ sửa danh sách mục tiêu sang xây dựng hệ thống hằng ngày bền vững (B).",
            "Câu kết khẳng định trưởng thành sẽ tự nhiên đến như nước chảy thành sông (D)."
        ]
    },
    {
        "id": "H6GS-027", "topic": "Trí tuệ bảo quản nông sản cổ đại bằng hầm băng",
        "passage": "在冰箱与制冷压缩机尚未诞生的漫长古代，盛夏酷暑里如何享用冰镇瓜果、保存易腐鱼肉，曾是古人施展智慧的绝佳舞台。（1），早在三千年前的周代，中国就已经设立专门负责采冰储冰的官职“凌人”，并形成了一套成熟完备的天然冰窖保鲜体系。每年寒冬三九天，工匠们在封冻的江河湖面上切割出厚实晶莹的大块坚冰，迅速运入深挖地下的双层砖石冰窖之中。（2），四周填充厚厚的稻壳、谷糠与木屑作为天然隔热层，顶部覆土植草并留设排水暗沟，即便外界骄阳似火，窖内温度依然能常年维持在零度附近。（3），到了炎夏，冰窖不仅为王公贵族供应清凉冰饮，明清时期江南沿海的渔民还广泛建起民间土冰窖，用冬储碎冰层层覆盖刚捕捞上岸的新鲜海鱼运往内陆城市。（4），古人顺应寒暑节律、借冬寒以解夏暑的生态智慧，（5）。",
        "pool": {
            "A": "为了最大限度减缓坚冰融化",
            "B": "即便放在今天看来依然充满令人赞叹的低碳巧思",
            "C": "考古文献与传世典籍为我们还原了令人惊叹的历史图景",
            "D": "这在很大程度上推动了古代跨区域生鲜贸易的繁荣",
            "E": "这种零耗电的自然冷链智慧延续了整整两千余年"
        },
        "answers": ["C", "A", "D", "E", "B"],
        "explanations_vi": [
            "Dẫn vào tư liệu khảo cổ và điển tịch thời Chu về chức quan 'Lăng nhân' (C).",
            "Nêu mục đích chèn trấu, mùn cưa và rãnh thoát nước để giảm tối đa tan băng (A).",
            "Nêu tác động của hầm băng dân gian giúp phát triển thương mại thủy sản tươi sống liên vùng (D).",
            "Đánh giá tổng quát chuỗi lạnh tự nhiên không tốn điện kéo dài suốt hai nghìn năm (E).",
            "Câu kết ngợi ca trí tuệ phát thải thấp đáng kinh ngạc ngay cả ở thời hiện đại (B)."
        ]
    },
    {
        "id": "H6GS-028", "topic": "Tương lai vật liệu sinh học thay thế nhựa",
        "passage": "自二十世纪中叶以来，轻便廉价的石油基塑料彻底重塑了现代包装与制造业，却也因为极难在自然环境中降解而演变为棘手的全球生态难题。（1），全球材料科学家正把目光投向广袤自然界，加速研发源自海藻、蘑菇菌丝、玉米淀粉与竹纤维的新一代全生物基可降解材料。以菌丝体包装材料为例，工程师只需将农业废弃秸秆粉碎消毒后接入特定真菌菌种，短短一周内白色菌丝便会沿着模具长成轻盈坚韧的缓冲护角。（2），用完丢弃在花园泥土中不到两个月即可完全分解化作有机养分，绝不残留任何微塑料。当然，新型环保材料要想真正走进寻常百姓家，（3）：目前其规模化生产成本仍高于传统塑料，且耐水耐高温性能尚需持续优化。（4），随着工艺迭代与各国限塑政策协同发力，（5）。",
        "pool": {
            "A": "仍需跨越成本与性能两道现实门槛",
            "B": "为了从源头上破解这场白色污染困局",
            "C": "其抗震保护能力丝毫不逊于泡沫塑料",
            "D": "绿色生物材料全面替代一次性塑料的愿景正加速照进现实",
            "E": "尽管前进路上仍有诸多技术细节待解"
        },
        "answers": ["B", "C", "A", "E", "D"],
        "explanations_vi": [
            "Mở đầu mục đích nghiên cứu vật liệu sinh học nhằm giải bài toán ô nhiễm trắng tận gốc (B).",
            "Bổ sung khả năng chống sốc của bao bì sợi nấm không kém xốp nhựa trước khi nói về phân hủy nhanh (C).",
            "Nối trước dấu hai chấm chỉ ra hai rào cản thực tế là chi phí và độ bền chịu nước/nhiệt (A).",
            "Mở vế nhượng bộ thừa nhận còn chi tiết kỹ thuật cần giải quyết (E).",
            "Chốt triển vọng lạc quan vật liệu xanh sớm thay thế nhựa dùng một lần (D)."
        ]
    },
    {
        "id": "H6GS-029", "topic": "Trí tuệ giao tiếp đa văn hóa",
        "passage": "在跨国项目协作日益频繁的今天，许多业务能力出众的专业人士却常常在国际邮件或视频会议中莫名陷入沟通尴尬。（1），不同文化背景对“直接表达”与“委婉含蓄”的尺度认知往往大相径庭。文化人类学家将世界沟通风格大致划分为高语境文化与低语境文化：东亚等高语境文化习惯照顾彼此颜面，一句“这个方案可能还需要再斟酌一下”，言外之意往往已经是委婉否决；（2），习惯低语境直白沟通的欧美伙伴听到后，却可能误以为对方基本同意、只需微调细节，结果继续沿着原方向投入大量工时。反过来，当低语境同事在会上直截了当地指出数据错误时，（3）。化解这类文化错位的钥匙并不复杂：（4），提前在团队内部约定清晰透明的沟通规则，既懂得体察含蓄表达背后的弦外之音，（5）。",
        "pool": {
            "A": "高语境团队成员又可能感到自尊受损、气氛紧张",
            "B": "也学会用客观平和、对事不对人的方式直陈核心分歧",
            "C": "归根结底，问题往往并非出在英语词汇量不够大",
            "D": "关键在于培养敏锐的跨文化共情意识",
            "E": "然而在缺乏共同语境默契的跨国团队里"
        },
        "answers": ["C", "E", "A", "D", "B"],
        "explanations_vi": [
            "Chỉ ra nguyên nhân gốc không nằm ở vốn từ vựng mà ở khác biệt phong cách văn hóa (C).",
            "Chuyển ý tương phản sang cách hiểu của đối tác văn hóa ngữ cảnh thấp Âu Mỹ (E).",
            "Nêu phản ứng ngược lại khi thành viên văn hóa ngữ cảnh cao nghe góp ý trực diện (A).",
            "Nêu chìa khóa hóa giải là rèn ý thức thấu cảm liên văn hóa (D).",
            "Khớp cặp '既懂得…也学会…' cân bằng giữa đọc hiểu ẩn ý và góp ý thẳng thắn ôn hòa (B)."
        ]
    },
    {
        "id": "H6GS-030", "topic": "Lịch sử con đường gốm sứ trên biển",
        "passage": "比起驼铃回响、深入内陆戈壁的陆上丝绸之路，穿行于惊涛骇浪之间的“海上丝绸之路”同样是一部波澜壮阔的文明交融史诗。（1），由于海船载重量远超骆驼商队，且海运平稳不易颠簸破碎，洁白如玉、色彩绚丽的中国青花瓷与青瓷迅速取代丝绸，成为这条蔚蓝航线上最具代表性的大宗外销商品，因此后世学者也常亲切地称之为“陶瓷之路”。从泉州、广州、明州等繁华古港扬帆起航，满载景德镇、龙泉窑与德化窑精品瓷器的商船乘着季风驶往东南亚、印度洋沿岸、阿拉伯半岛乃至东非与欧洲。（2），海外王室贵族不仅把中国瓷器视作彰显身份的珍宝，更纷纷发来手绘纹样订单定制专属餐具。（3），瓷器贸易绝非单向商品输出：来自波斯的苏麻离青钴料经海路传入景德镇，催生出了明代光耀千古的顶级青花釉色。（4），静静沉睡在海底古沉船中的万千瓷片，（5）。",
        "pool": {
            "A": "值得细品的是，这场跨越重洋的文明相遇是双向奔赴的",
            "B": "如今正通过水下考古重见天日，向世界诉说着和平互利的海洋传奇",
            "C": "自唐宋时期造船与罗盘导航技术日臻成熟以来",
            "D": "一时间，中国瓷器在亚非欧各大商埠掀起经久不衰的东方风尚",
            "E": "这种你中有我、我中有你的技艺交融成就了世界艺术史的璀璨华章"
        },
        "answers": ["C", "D", "A", "E", "B"],
        "explanations_vi": [
            "Mở bối cảnh thời Đường–Tống kỹ thuật đóng tàu và la bàn chín muồi thúc đẩy tuyến hàng hải (C).",
            "Diễn tả cơn sốt đồ sứ Trung Hoa tại các thương cảng Á–Phi–Âu (D).",
            "Chuyển ý nhấn mạnh giao lưu hai chiều (chất màu coban Ba Tư vào Cảnh Đức Trấn) (A).",
            "Tổng kết sự giao thoa kỹ thuật tạo nên chương rực rỡ của lịch sử nghệ thuật (E).",
            "Câu kết mô tả khảo cổ dưới nước đưa mảnh sứ tàu đắm kể lại huyền thoại hòa bình (B)."
        ]
    },
    {
        "id": "H6GS-031", "topic": "Học cách nghỉ ngơi trong thời đại luôn kết nối",
        "passage": "智能手机与云端办公软件让工作突破了物理工位的限制，可不知从何时起，“随时在线、秒回消息”却悄然演变成一道无形的隐形加班锁链。（1），即使身体已经躺在周末的沙发上，大脑却因为担心错过工作群里的突发通知而始终处于紧绷待命状态。劳动心理学研究指出，这种缺乏真正抽离感的“伪休息”，不仅无法帮员工恢复消耗殆尽的认知能量，（2），最终同时损害个人健康与企业长期创新效率。意识到这一隐形损耗后，国内外越来越多现代企业开始推行明确的“离线权”文化：（3），除紧急突发故障外，倡导非工作时段减少群聊打扰，邮件设定次日清晨定时发送。（4），把休息时间完整还给睡眠、家人、运动与发呆，（5）。",
        "pool": {
            "A": "反而会加速慢性职业倦怠与创造力枯竭",
            "B": "当员工真正享受到毫无愧疚感的深度休整",
            "C": "许多职场人切身感受到一种挥之不去的疲惫",
            "D": "清晰界定工作响应边界与休假免打扰原则",
            "E": "回到工位时反而能迸发出更充沛的专注力与工作热情"
        },
        "answers": ["C", "A", "D", "B", "E"],
        "explanations_vi": [
            "Nêu cảm nhận mệt mỏi thường trực của người đi làm do luôn trong trạng thái trực tuyến (C).",
            "Khớp cặp '不仅无法…反而会…' phân tích tác hại kiệt sức sáng tạo của 'nghỉ giả' (A).",
            "Nối sau dấu hai chấm cụ thể hóa quy tắc văn hóa 'quyền ngắt kết nối' (D).",
            "Mở điều kiện khi nhân viên được nghỉ sâu trọn vẹn không áy náy (B).",
            "Chốt kết quả trở lại bàn làm việc với năng lượng tập trung dồi dào hơn hẳn (E)."
        ]
    },
    {
        "id": "H6GS-032", "topic": "Tác động của đọc diễn cảm lên trẻ em",
        "passage": "在电子早教机和智能故事音箱普及的今天，只需轻按开关，机器就能用字正腔圆的播音腔给孩子讲上几百个童话。（1），儿科发育与儿童语言学研究却反复提醒年轻父母：无论录音设备音质多么清脆标准，都远远无法替代爸爸妈妈亲自捧着绘本为孩子大声朗读的温暖时光。原因在于，亲子共读绝非单向的声音播放，（2）：朗读时父母会根据孩子的眼神惊喜放慢语速，指着图画里藏着的小松鼠轻声提问，在孩子发出天真联想时给予微笑拥抱与即兴互动。脑科学扫描实验证实，（3），经常与父母开展互动朗读的幼儿，大脑负责语言理解与想象力整合的区域活跃度显著高于单纯听录音的同龄儿童。（4），短短十五分钟的睡前共读，播下的不仅是词汇与语感的种子，（5）。",
        "pool": {
            "A": "而是一场充满眼神呼应、情绪共振与思维往来的深度双向对话",
            "B": "更是伴随孩子一生的心理安全感与亲密记忆",
            "C": "许多忙碌的家长因此觉得自己终于可以松一口气了",
            "D": "这种实时情感回应能够强力刺激婴幼儿神经突触连接",
            "E": "由此可见，再智能的机器也只是辅助工具"
        },
        "answers": ["C", "A", "D", "E", "B"],
        "explanations_vi": [
            "Chuyển ý nhiều phụ huynh bận rộn tưởng có thể thở phào nhờ máy đọc tự động (C).",
            "Khớp cặp '绝非…而是…' chỉ bản chất tương tác hai chiều của việc cùng đọc sách (A).",
            "Giải thích cơ chế khoa học não bộ: phản hồi cảm xúc tức thì kích thích kết nối thần kinh (D).",
            "Kết luận máy móc thông minh chỉ là công cụ phụ trợ (E).",
            "Khớp cặp '不仅是…更是…' khẳng định giá trị tạo cảm giác an toàn suốt đời (B)."
        ]
    },
    {
        "id": "H6GS-033", "topic": "Sức hấp dẫn của du lịch khảo cổ cộng đồng",
        "passage": "过去，考古发掘现场大多围着高高的蓝色围挡，普通民众只能多年后在博物馆展柜里看到擦拭一新的成品文物，对田野考古的真实日常既好奇又陌生。（1），近些年，随着公众考古理念蓬勃发展，全国多处重大遗址公园陆续向社会开放了“考古发掘实时观摩区”与公众研学体验营。隔着安全栈道，游客可以亲眼看见考古队员顶着烈日用小手铲一点点刮面辨土层、用毛刷轻拂刚露头的彩陶纹饰，甚至还能听现场领队实时讲解刚刚出土的遗迹故事。（2），一些遗址公园还专门开辟了模拟探方，让青少年亲手体验测量绘图、陶片拼对与泥土筛洗的严谨步骤。（3），这种“把遗址变成露天课堂”的开放姿态，彻底打破了考古学神秘遥远的刻板印象。（4），当普通人亲手触摸到泥土里沉淀千年的文明印记，（5）。",
        "pool": {
            "A": "为了让参观者获得更深层的参与感",
            "B": "如今这层神秘面纱正被一点点温柔揭开",
            "C": "守护文化遗产的责任感便会在心底油然而生",
            "D": "不仅让冷门艰苦的考古工作赢得了全社会的理解与尊重",
            "E": "更在无数年轻心灵中点燃了探索历史真相的热情火花"
        },
        "answers": ["B", "A", "D", "E", "C"],
        "explanations_vi": [
            "Mở chuyển biến tấm màn bí ẩn của khảo cổ đang dần được hé mở với công chúng (B).",
            "Nối sang hoạt động hố đào mô phỏng giúp tăng mức độ tham gia trải nghiệm (A).",
            "Mở vế đầu cặp '不仅…更…' nêu tác động tạo sự thấu hiểu tôn trọng nghề khảo cổ (D).",
            "Nối vế hai '更…' thắp lửa đam mê khám phá lịch sử trong giới trẻ (E).",
            "Câu kết khẳng định khi tự tay chạm dấu tích văn minh, ý thức bảo vệ di sản tự nhiên nảy nở (C)."
        ]
    },
    {
        "id": "H6GS-034", "topic": "Kỹ thuật chống ồn yên tĩnh của tàu cao tốc",
        "passage": "时速高达三百五十公里的复兴号高速列车呼啸驰骋在广袤大地上，可置身车厢内部的乘客轻声交谈却丝毫不觉吵闹，甚至能清晰听见邻座翻动书页的细微沙沙声。（1），列车高速划破空气会产生剧烈的气动噪声，钢轨与车轮高速滚动也会引发持续震动，要在如此极端工况下打造如图书馆般的静谧空间，背后凝聚着声学与空气动力学团队的无数心血。（2），工程师经过上千次风洞仿真模拟，将车头打造成流线极为顺滑的“飞龙”“金凤”仿生轮廓，极大削弱了气流分离涡流带来的呼啸声。与此同时，（3），双层中空隔音车窗、地板阻尼减震层与吸音内饰墙板层层设防，把外部轰鸣牢牢阻隔在车厢之外。（4），就连车厢连接处的风挡与受电弓导流罩都经历了毫米级降噪优化。（5），才让中国高铁既跑出了惊艳世界的“中国速度”，又赢得了细致入微的“中国舒适”。",
        "pool": {
            "A": "车体本身也穿上了一整套精密的复合降噪“防护服”",
            "B": "首先是从源头上驯服桀骜不驯的气流",
            "C": "正是一处处常人看不见的极致工程打磨",
            "D": "这看似寻常的安静体验其实来之不易",
            "E": "细节之处更见科研人员的匠心执着"
        },
        "answers": ["D", "B", "A", "E", "C"],
        "explanations_vi": [
            "Nhận xét sự yên tĩnh tưởng chừng bình thường ấy thực ra rất khó đạt được (D).",
            "Nêu giải pháp đầu tiên từ nguồn khí động học qua thiết kế đầu tàu mượt mà (B).",
            "Mở rộng sang lớp giáp cách âm thân toa xe gồm kính hai lớp, sàn giảm chấn (A).",
            "Chuyển ý sang các chi tiết nhỏ khớp nối toa và chụp dẫn gió tinh chỉnh từng milimet (E).",
            "Câu kết '正是…才让…' khẳng định sự tỉ mỉ vô hình tạo nên cả tốc độ lẫn êm ái (C)."
        ]
    },
    {
        "id": "H6GS-035", "topic": "Tâm lý học về lời cảm ơn cụ thể",
        "passage": "在团队协作与家庭生活中，许多人自认为并不吝啬表达谢意，嘴边经常挂着客气礼貌的“辛苦了”“谢谢大家”。（1），组织行为学研究却发现，过于笼统泛化的致谢往往收效甚微，有时甚至会被听者当成例行公事的客套话左耳进右耳出。真正能瞬间点亮对方眼眸、大幅提升长期合作意愿的，是带有三个要素的“精准感恩”。（2），即清晰点出对方具体做了哪件用心的小事，而不仅仅是抽象夸赞人好；（3），坦诚告诉对方这件事为你节省了多少时间或化解了什么燃眉之急；最后则是表达真挚的个人情绪感受。试想一下，一句“非常感谢你昨晚特意帮我核对了第三页的汇率公式，避免我在今早客户会上出大岔子，我心里踏实多了”，（4）。学会把模糊客套升级为具体真诚的认可，（5）。",
        "pool": {
            "A": "首先在于锚定真实细节",
            "B": "远比冷冰冰的一句“谢谢帮忙”更具穿透人心的温暖魔力",
            "C": "其次在于说明行为带来的具体价值",
            "D": "无需花费一分钱成本，却能为任何一段人际关系注入源源不断的正向能量",
            "E": "然而你有没有想过，为什么有些感谢让人如沐春风，有些却毫无波澜"
        },
        "answers": ["E", "A", "C", "B", "D"],
        "explanations_vi": [
            "Đặt câu hỏi chuyển tiếp tạo sự tò mò vì sao có lời cảm ơn chạm lòng còn có lời trôi tuột (E).",
            "Yếu tố thứ nhất '首先' của lời cảm ơn chính xác là nêu chi tiết cụ thể (A).",
            "Yếu tố thứ hai '其次' là nói rõ giá trị thực tế hành động mang lại (C).",
            "So sánh sức lan tỏa ấm áp của câu cảm ơn cụ thể so với câu khách sáo chung chung (B).",
            "Câu kết khẳng định giá trị không tốn chi phí nhưng nuôi dưỡng năng lượng tích cực bền lâu (D)."
        ]
    },
    {
        "id": "H6GS-036", "topic": "Trí tuệ sử dụng thuốc thảo dược và khoa học hiện đại",
        "passage": "中医药作为中华民族数千年同疾病作斗争积累下来的医学瑰宝，强调整体观念与辨证施治，在慢性病调理与疾病预防方面独具优势。（1），由于传统方剂成分极其复杂、炮制火候依赖老药工口传心授，长期以来在质量标准化与药理机制阐释上面临严峻挑战，也制约了其走向国际主流医学界的步伐。（2），现代分子生物学、人工智能筛选与精密质谱分析技术正为古老本草插上腾飞的翅膀。科研人员不再停留于经验推测，而是深入解析经典名方中数十种活性成分如何在人体内多靶点协同起效，（3），确保每一批次中成药的药效稳定均一、安全可控。屠呦呦团队从东晋葛洪古籍中汲取灵感并运用低温乙醚提取技术成功发现青蒿素，正是这一路径的巅峰典范。（4），守住中医整体辨证的思想精髓，同时大方拥抱现代循证科学工具，（5）。",
        "pool": {
            "A": "并建立起从药材道地种植到智能提取的全链条数字化品控体系",
            "B": "如今，一场传统医学与前沿科技的深度对话正在加速展开",
            "C": "中医药定能在守护全人类健康的舞台上绽放出更加璀璨的时代光芒",
            "D": "然而步入现代科学语境之后",
            "E": "实践一再雄辩地证明"
        },
        "answers": ["D", "B", "A", "E", "C"],
        "explanations_vi": [
            "Chuyển ý nêu thách thức chuẩn hóa khi bước vào bối cảnh khoa học hiện đại (D).",
            "Mở chuyển biến đối thoại sâu rộng giữa y học cổ truyền và công nghệ mũi nhọn (B).",
            "Nối tiếp việc phân tích hoạt chất là xây dựng chuỗi kiểm soát chất lượng số hóa đồng nhất (A).",
            "Dẫn câu chốt khái quát từ điển hình thanh hao tố của Đồ U U (E).",
            "Kết luận Đông y kết hợp tinh hoa biện chứng và khoa học thực chứng sẽ tỏa sáng phục vụ nhân loại (C)."
        ]
    },
    {
        "id": "H6GS-037", "topic": "Khoa học về độ bền của tơ nhện",
        "passage": "在晨露微凉的灌木丛间，一根细若游丝、几乎肉眼难辨的蜘蛛丝，却能稳稳拦住迎面高速撞来的大型飞虫而安然无损。（1），科学家经过精密力学测定后大吃一惊：同等粗细下，蜘蛛牵引丝的抗拉强度竟然是优质合金钢的五倍以上，同时还具备惊人的延展弹性，吸收冲击能量的本领远超目前最先进的防弹纤维凯夫拉。（2），如果能把这种既轻盈强韧又完全可生物降解的神奇蛋白纤维应用于防弹衣、手术缝合线与航空降落伞，必将引发材料学革命。然而，为什么人类至今无法像养蚕缫丝那样大规模饲养蜘蛛来取丝呢？（3），蜘蛛天性孤僻且具有极强的领地攻击性，密集群养往往会互相残杀导致产量极低。（4），生物工程学家转而另辟蹊径，将蜘蛛丝蛋白基因导入微生物甚至家蚕体内进行人工生物合成，目前已在实验室成功纺出性能逼近天然蛛丝的新型纤维。（5）。",
        "pool": {
            "A": "面对这一令人头疼的生物学瓶颈",
            "B": "看似脆弱纤细的蛛丝究竟隐藏着怎样的超级性能",
            "C": "答案藏在蜘蛛独特的习性里",
            "D": "这一发现立刻点燃了全球材料界与医学界的无限遐想",
            "E": "或许不久的将来，这项仿生奇迹就将真正走出实验室改变人类生活"
        },
        "answers": ["B", "D", "C", "A", "E"],
        "explanations_vi": [
            "Đặt câu hỏi chuyển tiếp sang đo đạc tính năng siêu việt của tơ nhện (B).",
            "Nối kết quả độ bền gấp 5 lần thép sang tiềm năng ứng dụng y học và hàng không (D).",
            "Trả lời câu hỏi vì sao không nuôi nhện quy mô công nghiệp như nuôi tằm (C).",
            "Nêu hướng rẽ kỹ thuật sinh học vượt nút thắt bằng chuyển gen sang vi sinh vật/tằm (A).",
            "Câu kết dự báo tương lai vật liệu phỏng sinh học bước ra khỏi phòng thí nghiệm (E)."
        ]
    },
    {
        "id": "H6GS-038", "topic": "Học cách nhìn nhận lại sự nhàm chán",
        "passage": "现代人似乎越来越难以忍受哪怕三十秒的空白无聊：等电梯、排队结账甚至等红绿灯的十几秒钟，手指都会条件反射般滑开手机屏幕刷几条短视频填满空隙。（1），神经科学家却提出了一个颇具颠覆性的忠告——把生活里每一丝无聊彻底消灭，或许正在悄悄扼杀我们最宝贵的创造力与自我觉察。脑成像研究发现，当人停止接收外部密集信息、陷入看似发呆放空的无聊状态时，大脑并未停工休眠，（2）。这个神秘网络专门负责梳理过往记忆碎片、整合潜意识线索、推演未来规划并进行跨领域自由联想。（3），难怪许多作家与科学家都坦言，最绝妙的构思往往不是枯坐在电脑前绞尽脑汁逼出来的，而是在淋浴、散步或望着窗外发呆时突然跃入脑海的。（4），不妨每天刻意给自己留出二十分钟不碰任何屏幕的“留白发呆时间”，（5）。",
        "pool": {
            "A": "反而会自动切换并激活著名的“默认模式网络”",
            "B": "正是在这种看似漫无目的的思维漫游之中，创造性灵感最易悄然萌芽",
            "C": "因此下次感到些许清闲无聊时，先别急着用手机填满它",
            "D": "在看似无所事事的片刻宁静里，你的大脑或许正在酝酿下一个绝妙点子",
            "E": "人们本能地把无聊视作必须立刻驱逐的敌人"
        },
        "answers": ["E", "A", "B", "C", "D"],
        "explanations_vi": [
            "Khái quát tâm lý coi sự nhàm chán là kẻ thù cần xua đuổi để tạo tương phản với lời khuyên khoa học (E).",
            "Khớp cặp '并未停工休眠，反而会自动切换…' giới thiệu mạng chế độ mặc định (DMN) của não (A).",
            "Giải thích quá trình lang thang tâm trí là mảnh đất ươm mầm ý tưởng sáng tạo (B).",
            "Đưa lời khuyên thực tế không vội mở điện thoại lấp đầy 20 phút rảnh rỗi (C).",
            "Câu kết giàu gợi mở: giữa khoảnh khắc tĩnh lặng não có thể đang ấp ủ ý tưởng tuyệt vời (D)."
        ]
    },
    {
        "id": "H6GS-039", "topic": "Xây dựng lòng tin trong kinh tế chia sẻ",
        "passage": "把私家车空闲座位分享给顺路陌生人、将空置度假屋租给远道而来的旅人、把家里闲置的微单相机转租给摄影爱好者——共享经济在过去十年里以惊人速度渗透进了大众衣食住行的方方面面。（1），共享经济之所以能够跨越熟人圈层实现大规模运转，最核心的底层基石并非手机应用软件本身，而是看不见却重若千钧的“陌生人信任机制”。（2），在传统社会中，人们只敢把贵重财物出借给知根知底的亲友邻里，因为熟人舆论与长期往来构成了天然约束。而在互联网共享平台上，双向实名认证、公开透明的信用评分体系、第三方担保支付与快捷理赔保险共同编织起了一张可靠的数字化信任网。（3），任何试图投机取巧、破坏规则的失信行为都会立刻被信用记录精准识别并付出高昂代价。（4），当诚实守约成为每个人最划算的理性选择，闲置资源得以高效流转减少浪费，（5）。",
        "pool": {
            "A": "这套奖优罚劣的透明机制极大降低了陌生人协作的心理顾虑",
            "B": "回望人类社会漫长的交易演进史便会发现",
            "C": "透过热闹的商业模式表象深入剖析",
            "D": "社会整体运行效率与人与人之间的善意联结也随之跃上新台阶",
            "E": "与此同时，平台也必须持续完善隐私保护与纠纷公正裁决"
        },
        "answers": ["C", "B", "A", "E", "D"],
        "explanations_vi": [
            "Đào sâu qua vẻ bề ngoài mô hình kinh doanh để chỉ ra nền tảng cốt lõi là niềm tin người lạ (C).",
            "Ngoái nhìn lịch sử giao dịch xã hội truyền thống chỉ tin tưởng người quen (B).",
            "Đánh giá cơ chế minh bạch thưởng phạt rõ ràng giúp giảm mạnh lo ngại khi chia sẻ (A).",
            "Bổ sung yêu cầu nền tảng cần liên tục hoàn thiện bảo vệ riêng tư và phân xử công bằng (E).",
            "Câu kết khẳng định hiệu quả vận hành xã hội và thiện ý giữa con người cùng thăng hoa (D)."
        ]
    },
    {
        "id": "H6GS-040", "topic": "Di sản nông nghiệp ruộng bậc thang",
        "passage": "沿着云南红河南岸的哀牢山脉层层攀升，数千级依山就势开凿而成的哈尼梯田如天梯般直插云霄，晨雾缭绕时水光潋滟，宛如大地镌刻出的宏伟雕塑。（1），这片延续了一千三百多年的古老农耕奇观，绝不仅仅是摄影家镜头下的绝美风景，更是一座运转精妙、至今仍生机勃勃的“四素同构”生态水利系统。在海拔最高的山顶，世代哈尼人严禁砍伐茂密的原始森林，将其奉为蓄水保土的神圣“绿色水库”；（2），森林涵养的清冽山泉顺着纵横交错的沟渠流入山腰的传统村寨，满足村民日常饮用与生活所需；接着，富含养分的村寨流水顺坡而下，自动漫灌层层叠叠的千亩稻田，免去了沉重的人工挑水之苦；（3），多余的水分汇聚到山谷底部的闷热河谷，在强烈日照下蒸发升腾化作漫天云雾，随山风回升至山顶森林再度凝结成雨露降落。（4），森林、村寨、梯田与水系环环相扣、周而复始，无需消耗一度现代电力便实现了千百年永续耕作。（5）。",
        "pool": {
            "A": "如此巧夺天工的自然水循环构成了生生不息的闭环",
            "B": "它向现代人类雄辩地展示了何为敬畏自然、因势利导的最高生态智慧",
            "C": "令人由衷惊叹的是",
            "D": "这片郁郁葱葱的山顶林海像巨型海绵般常年锁住丰沛降水",
            "E": "水流滋养出稻鱼鸭共生的丰饶农田后继续向下奔涌"
        },
        "answers": ["C", "D", "E", "A", "B"],
        "explanations_vi": [
            "Chuyển từ vẻ đẹp bề ngoài sang giá trị hệ thống thủy lợi sinh thái bốn yếu tố đáng kinh ngạc (C).",
            "Giải thích chức năng giữ nước như bọt biển khổng lồ của cánh rừng đỉnh núi (D).",
            "Tiếp mạch dòng nước sau khi tưới ruộng bậc thang nuôi cá vịt lại đổ tiếp xuống thung lũng (E).",
            "Khái quát vòng tuần hoàn nước tự nhiên khép kín bốn mắt xích không tốn điện năng (A).",
            "Câu kết ngợi ca trí tuệ sinh thái tối cao thuận theo tự nhiên của người Hà Nhì (B)."
        ]
    },
]

# --- Embedded: part_hsk6_read_a.py ---
# HSK 6 Deep Reading Passages Part A: 17 passages (H6R-001 .. H6R-017)
# Target: 420-520 chars each (both Hanzi & total length strictly within 400-550) + 4 distinct A-D questions

HSK6_READ_A = [
    {
        "id": "H6R-001", "topic": "Kinh tế học về năng suất ngủ",
        "title_cn": "被低估的生产力密码：科学睡眠",
        "passage": "在崇尚拼搏与高速运转的现代职场文化里，熬夜加班常常被潜意识地视作敬业与进取的勋章，不少管理者甚至以每天只睡五小时引以为傲。然而，近二十年来的睡眠神经科学与组织经济学追踪调查却无情戳破了这一迷思。研究团队对数千名金融分析师、外科医生与软件工程师进行长期监测发现，当成年人连续五天每晚睡眠不足六小时，大脑前额叶负责复杂决策、风险评估与情绪克制的区域活跃度会骤降三成以上，其认知判断受损程度甚至相当于轻度醉酒状态。更隐蔽的危险在于，处于慢性睡眠剥夺状态下的人往往严重高估自己的清醒度，浑然不觉工作效率已经断崖式滑坡，直到在关键报表或安全操作中酿成大错才追悔莫及。值得关注的是，多项企业试点表明，与其靠无休止延长工时透支员工精力，不如严格落实作息边界并增设午休静音舱。结果显示，保证充足睡眠的团队不仅季度核心项目差错率下降近半，创新提案采纳率与员工留存率也双双大幅攀升。看来，把高质量睡眠从“可有可无的懒惰消遣”重新定义为“高价值的脑力投资”，或许是数字时代最划算的一笔效率账。",
        "questions": [
            {"q_cn": "根据科研监测，成年人连续五天睡眠不足六小时会产生什么后果？", "options": ["大脑记忆区变得比平时更加敏捷活跃", "前额叶决策与情绪控制功能骤降如轻度醉酒", "工作效率在第五天达到全周最高峰值", "能够迅速适应短睡节奏不再感到疲惫"], "answer": "前额叶决策与情绪控制功能骤降如轻度醉酒", "explanation_vi": "Nghiên cứu chỉ rõ thiếu ngủ <6 giờ suốt 5 ngày làm vùng vỏ não trước trán giảm hơn 30% hoạt động, tương đương trạng thái say nhẹ."},
            {"q_cn": "作者认为慢性睡眠不足最隐蔽的危险在于什么？", "options": ["会导致所有员工集体要求提高加班费", "当事人往往盲目高估自身清醒度而忽视效率滑坡", "让人白天完全无法正常操作电脑键盘", "会让企业午休静音舱出现严重的排队拥堵"], "answer": "当事人往往盲目高估自身清醒度而忽视效率滑坡", "explanation_vi": "Điểm nguy hiểm nhất là người thiếu ngủ mạn tính thường đánh giá quá cao độ tỉnh táo của mình cho đến khi mắc sai lầm nghiêm trọng."},
            {"q_cn": "企业落实作息边界并增设午休静音舱后取得了哪些成效？", "options": ["项目差错率降近半且创新采纳率与留存率均攀升", "虽然出错变少但季度核心业务产出缩水一半", "员工虽然休息充分却纷纷跳槽离开公司", "只在外科医生群体有效对软件工程师毫无作用"], "answer": "项目差错率降近半且创新采纳率与留存率均攀升", "explanation_vi": "Các đội nhóm ngủ đủ giảm gần nửa tỷ lệ lỗi, đồng thời tăng mạnh tỷ lệ duyệt sáng kiến và giữ chân nhân sự."},
            {"q_cn": "这篇短文最核心的主旨是：", "options": ["现代职场应当彻底取消所有加班制度", "充足高质量睡眠是极具回报的脑力与效率投资", "金融分析师和外科医生是最容易失眠的职业", "每天只睡五小时是职场成功人士的必备素质"], "answer": "充足高质量睡眠是极具回报的脑力与效率投资", "explanation_vi": "Toàn bài bác bỏ huyền thoại thức khuya chăm chỉ, khẳng định giấc ngủ chất lượng là khoản đầu tư hiệu suất sinh lời cao nhất."}
        ]
    },
    {
        "id": "H6R-002", "topic": "Lịch sử đo lường và đồng hồ hàng hải",
        "title_cn": "一枚怀表如何改写大航海命运",
        "passage": "在十八世纪以前，远洋航行堪称人类最凶险的赌博。水手们凭借观测太阳与北极星高度，早已能相对准确地测出船只所处的南北纬度，可一旦驶入茫茫大洋深处，却始终无法精准测定东西方向的经度。哪怕经度推算偏差短短几度，货船就可能在暗夜大雾中偏离航线数百海里，触礁沉没或因淡水耗尽全员遇难。面对这一制约海上贸易的世界级难题，英国议会于一七一四年颁布《经度法案》，悬赏巨额奖金征集能在海上精确测定经度的方法。当时几乎所有顶尖天文学家都坚信唯一出路在于编制更繁复的月球星历表，唯独来自乡间的自学木匠兼钟表师约翰·哈里森另辟蹊径：地球每小时自转十五度，只要船上拥有一台在剧烈颠簸、温湿度剧变下依然走时分秒不差的精密航海钟，把船上正午时间与出发港标准时间一比对，经度便可瞬间算出。历经整整三十余年四代样机反复打磨，哈里森克服了金属热胀冷缩与船体摇晃干扰，终于造出如怀表般精巧的四号航海钟，在横渡大西洋的严苛海试中误差竟不足五秒。这项伟大发明彻底终结了航海盲航时代，也让人类深刻体会到：颠覆性突破有时并不诞生于高踞殿堂的权威共识，而源于草根匠人跨界破局的非凡定力。",
        "questions": [
            {"q_cn": "十八世纪以前远洋航行屡屡遭遇触礁迷航的症结是什么？", "options": ["水手完全不懂如何测定船只所处的南北纬度", "船体木质结构无法承受大西洋的普通海浪", "缺乏能在颠簸海面上精准测定东西经度的手段", "各国议会禁止商船在夜间和起雾天气航行"], "answer": "缺乏能在颠簸海面上精准测定东西经度的手段", "explanation_vi": "Thủy thủ đo được vĩ độ từ sớm nhưng chưa có cách xác định chính xác kinh độ đông-tây ngoài đại dương."},
            {"q_cn": "约翰·哈里森解决经度难题的核心思路与当时天文学家有何不同？", "options": ["他认为应当绘制更加详尽的月球运行星历表", "他另辟蹊径借助不受颠簸温差影响的精密航海钟测算时差", "他主张改用大型铁甲蒸汽船缩短横渡大洋天数", "他建议沿着陆地海岸线航行彻底避开深海远洋"], "answer": "他另辟蹊径借助不受颠簸温差影响的精密航海钟测算时差", "explanation_vi": "Khác giới thiên văn chỉ tìm lời giải trên bảng lịch Mặt Trăng, Harrison dựa vào chênh lệch giờ chuẩn qua đồng hồ hàng hải chính xác."},
            {"q_cn": "关于哈里森研制的四号航海钟，下列哪项符合原文描述？", "options": ["体积庞大重达数吨，需要十名水手搬运", "在横渡大西洋严苛海试中走时误差不到五秒", "只耗时三个月便轻松一次研制成功", "虽然准确但无法抵抗金属热胀冷缩的影响"], "answer": "在横渡大西洋严苛海试中走时误差不到五秒", "explanation_vi": "Sau hơn 30 năm với 4 đời máy, chiếc H4 gọn như đồng hồ bỏ túi chỉ sai dưới 5 giây khi vượt Đại Tây Dương."},
            {"q_cn": "作者在文章结尾借哈里森的事迹表达了怎样的历史感慨？", "options": ["木匠转行研究天文学通常更容易拿到巨额奖金", "颠覆性科学突破有时源自非权威者的跨界坚持与定力", "天文学家在历史上从未对航海事业做出任何贡献", "精密机械制造远比理论物理学更具学术价值"], "answer": "颠覆性科学突破有时源自非权威者的跨界坚持与定力", "explanation_vi": "Câu kết nhấn mạnh bước đột phá đôi khi không đến từ đồng thuận hàn lâm mà từ bản lĩnh vượt lối mòn của người thợ thủ công."}
        ]
    },
    {
        "id": "H6R-003", "topic": "Tâm lý học hành vi và thói quen chọn mặc định",
        "title_cn": "看不见的“默认选项”如何左右人生选择",
        "passage": "现代人总喜欢坚信自己拥有完全独立的理性意志，每一次消费、储蓄或签约都是深思熟虑的结果。然而行为经济学的一项跨国对比研究却揭示了令人咋舌的真相：在文化背景与医疗水平高度相近的两个欧洲邻国，公民志愿捐献器官的登记率竟然相差近八十个百分点。科学家起初猜测两国在宗教信仰或道德宣传力度上存在鸿沟，深入核查后却发现，真正的分水岭竟然只是一张驾照申请表上的小小勾选框——登记率极低的国家采用“默认不捐献，愿意者需手动打钩”，而登记率超九成的国家则采用“默认同意捐献，不愿者需手动勾选退出”。面对需要额外动脑权衡的复杂决定，人类大脑天生存在显著的“现状偏见”与惰性，往往倾向于原封不动地接受设计者预先设定好的默认路径。这一发现迅速被广泛应用于公共政策与健康助推：许多企业将养老金储蓄计划改为新员工自动加入、允许随时退出后，参保率立刻从四成跃升至近九成；外卖软件把“默认不提供一次性餐具”设为初始项，一年便为社会省下数亿套塑料消耗。看清默认选项的隐蔽魔力，既能帮助政策制定者以温和不强制的方式增进公共福祉，也提醒普通人在面对金融理财与软件隐私协议时务必停下来仔细审视，切莫稀里糊涂交出自己的选择主权。",
        "questions": [
            {"q_cn": "那两个欧洲邻国器官捐献登记率悬殊近八十个百分点的真正原因是什么？", "options": ["两国的宗教传统与医院技术水平截然不同", "驾照申请表中“默认同意”与“默认不同意”的选项设定不同", "高登记率国家给每位登记公民发放高额现金奖励", "低登记率国家从未开展过任何公益健康宣传"], "answer": "驾照申请表中“默认同意”与“默认不同意”的选项设定不同", "explanation_vi": "Khác biệt khổng lồ xuất phát từ thiết kế ô mặc định (opt-in vs opt-out) trên mẫu đơn đăng ký bằng lái."},
            {"q_cn": "人类为什么容易顺从预设好的“默认选项”？", "options": ["因为法律明文禁止修改表格里的初始勾选框", "大脑面对复杂权衡时存在现状偏见与认知惰性", "绝大多数人根本看不懂申请表上的文字说明", "默认选项在所有商业合同中永远是对用户最有利的"], "answer": "大脑面对复杂权衡时存在现状偏见与认知惰性", "explanation_vi": "Não người vốn có thiên kiến giữ nguyên hiện trạng (status quo bias) và sức ỳ khi gặp quyết định phức tạp."},
            {"q_cn": "文中举外卖软件调整一次性餐具默认选项的例子是为了说明：", "options": ["外卖平台为了节省成本强制剥夺顾客餐具", "善用默认机制能够温和有效地助推绿色环保与公共福祉", "消费者点外卖时从不关心餐具是否环保卫生", "软件工程师比经济学家更擅长制定环保法规"], "answer": "善用默认机制能够温和有效地助推绿色环保与公共福祉", "explanation_vi": "Ví dụ đặt mặc định không kèm đũa thìa dùng một lần minh họa chính sách 'cú hích' (nudge) nhẹ nhàng mà hiệu quả lớn."},
            {"q_cn": "作者在结尾对普通消费者提出了什么忠告？", "options": ["遇到软件协议和理财合同时应仔细核查默认勾选项", "只要看到默认勾选框就应该无条件全部取消", "尽量不要参加企业的任何养老金储蓄计划", "默认选项只会出现在政府表格中不会出现在商业领域"], "answer": "遇到软件协议和理财合同时应仔细核查默认勾选项", "explanation_vi": "Bài nhắc người dùng thận trọng rà soát các thiết lập mặc định khi ký hợp đồng tài chính hay chấp nhận quyền riêng tư."}
        ]
    },
    {
        "id": "H6R-004", "topic": "Di sản kênh đào Đại Vận Hà",
        "title_cn": "流淌两千五百年的活态水利史诗",
        "passage": "蜿蜒三千多公里、纵贯中国南北五大水系的京杭大运河，是人类历史上开凿最早、规模最宏大的活态人工运河工程。在古代陆路马车运力有限、海上航行风险莫测的年代，一条稳稳贯通江南富庶鱼米之乡与北方政治军事中心的南北大动脉，维系着王朝的粮食命脉与国家统一。大运河并非简单挖一条平直水沟便大功告成，沿线地势起伏剧烈、黄河泥沙频繁改道，古代水利工程师施展了令现代学者赞叹的非凡智慧：在山东南旺这一全线海拔最高的“水脊”地带，明代水利专家白英历时数月实地勘察，筑起戴村坝拦截汶水，引水至南旺后巧妙实现“七分朝天子、三分下江南”的南北分流奇迹，彻底攻克了高地缺水断航的千古难题。更难能可贵的是，大运河至今依然不是沉睡在教科书里的静态遗迹——苏北与浙江段至今昼夜货轮穿梭，年货运量相当于多条重载铁路总和；同时，它还承担着南水北调东线调水主通道的现代使命，并滋养出扬州园林、淮扬美食与两岸星罗棋布的非遗古镇。一条古河道跨越两千五百年依然奔流不息，生动诠释了中国先民敬畏水势、善用自然的永恒智慧。",
        "questions": [
            {"q_cn": "在古代社会，京杭大运河最核心的战略经济价值是什么？", "options": ["供各地皇室成员在夏季乘画舫避暑观光", "贯通江南粮仓与北方中心，维系漕运命脉与国家统一", "作为抵御北方游牧骑兵南下的唯一军事护城河", "将南方多余的工业煤炭源源不断运往西北沙漠"], "answer": "贯通江南粮仓与北方中心，维系漕运命脉与国家统一", "explanation_vi": "Khi vận tải bộ hạn chế và đường biển hiểm trở, Đại Vận Hà nối vùng lúa Giang Nam với trung tâm chính trị phương Bắc."},
            {"q_cn": "明代水利专家白英在山东南旺攻克了怎样的技术难关？", "options": ["修建长达千里的混凝土堤坝阻挡海水倒灌", "筑戴村坝引汶水在全线最高点实现南北分流解决缺水断航", "发明蒸汽抽水机把黄河水直接抽到山顶水库", "首次使用钢筋水泥加固运河沿岸所有石拱桥"], "answer": "筑戴村坝引汶水在全线最高点实现南北分流解决缺水断航", "explanation_vi": "Tại đỉnh địa hình Nam Vượng, Bạch Anh đắp đập Đái Thôn dẫn nước sông Vấn chia dòng 7 phần lên Bắc, 3 phần xuống Nam."},
            {"q_cn": "为什么作者称京杭大运河是“活态”文化遗产？", "options": ["因为运河两岸每年都会定期举办大型水上演唱会", "因为它至今仍在发挥黄金水运与南水北调东线等现实功能", "因为河水流速比长江三峡瀑布还要湍急", "因为运河路线每隔十年就会由政府重新改道一次"], "answer": "因为它至今仍在发挥黄金水运与南水北调东线等现实功能", "explanation_vi": "Đại Vận Hà không phải phế tích chết mà đến nay vẫn tấp nập tàu hàng và là trục chuyển nước Nam–Bắc tuyến Đông."},
            {"q_cn": "以下哪项未在文中提及与大运河的关联？", "options": ["扬州古典园林与淮扬美食文化", "苏北浙江段巨大的现代货运吞吐量", "沿岸星罗棋布的历史非遗古镇", "青藏高原冰川融水的直接补给工程"], "answer": "青藏高原冰川融水的直接补给工程", "explanation_vi": "Bài không hề nhắc đến nước băng tan cao nguyên Thanh Tạng; cả 3 yếu tố kia đều được nêu rõ."}
        ]
    },
    {
        "id": "H6R-005", "topic": "Khoa học về màu sắc thực phẩm và vị giác",
        "title_cn": "眼睛是如何替舌头“品尝”味道的",
        "passage": "人们常以为品尝一道佳肴是否美味，全凭舌尖上密布的味蕾与鼻腔中的嗅觉细胞说了算，殊不知，早在筷子触及食物之前，你的眼睛就已经悄悄改写了大脑对味道的最终评分。牛津大学实验心理学家查尔斯·斯宾塞曾做过一系列趣味十足的跨感官实验：他给受试者端上配方、糖度完全相同的草莓慕斯，唯一差别是一份盛在纯白圆盘中，另一份盛在炭黑方盘里。结果受试者普遍评价白盘里的甜点甜度高出一成、风味更浓郁愉悦。另一项针对品酒师的测试更令人捧腹：研究者悄悄往一杯上等白葡萄酒中滴入无色无味的食用红曲色素，竟有超过半数经验老到的专业品酒师在盲测笔记里一本正经地写出了“黑樱桃、树莓与橡木单宁”等红葡萄酒专属风味描述。科学家解释，人类大脑中负责视觉处理的皮层占比远超味觉区，进化赋予我们通过食物色泽迅速预判成熟度、糖分高低与腐败风险的生存本能；一旦眼睛给出了强烈预期，大脑便会自动“脑补”并放大吻合预期的味觉信号。这一发现不仅启发顶级厨师通过器皿色彩与摆盘几何提升风味体验，也为健康减糖饮食开辟了新巧思——利用粉色或浅色温润餐具衬托天然果甜，无需额外多放白糖也能吃出同样满足的甜美口感。",
        "questions": [
            {"q_cn": "牛津大学的草莓慕斯实验证明了什么现象？", "options": ["炭黑方盘会与草莓发生化学反应降低甜度", "餐具的颜色与形状会影响人对食物甜度与风味的感知", "白盘子盛放的甜点实际上被多放了一成白糖", "受试者根本无法分辨草莓与巧克力的味道区别"], "answer": "餐具的颜色与形状会影响人对食物甜度与风味的感知", "explanation_vi": "Cùng một công thức mousse dâu nhưng đĩa tròn trắng khiến người thử cảm thấy ngọt hơn 10% và đậm đà hơn đĩa vuông đen."},
            {"q_cn": "为什么许多专业品酒师在盲测染色白葡萄酒时写出了红酒风味？", "options": ["因为加入的红曲色素带有浓郁的樱桃香味", "强烈的红色视觉预期主导并“脑补”了大脑的味觉判断", "参与测试的品酒师当时全都患上了重感冒", "白葡萄酒和红葡萄酒原本就是用同一种工艺酿造的"], "answer": "强烈的红色视觉预期主导并“脑补”了大脑的味觉判断", "explanation_vi": "Màu đỏ không mùi tạo kỳ vọng thị giác quá mạnh khiến não tự 'điền thêm' hương vị vang đỏ."},
            {"q_cn": "人类视觉为何会对味觉产生如此强大的引导作用？", "options": ["视觉皮层占比极大且进化中需靠颜色预判食物成熟与安全", "人类舌头上的味蕾数量在成年后会减少九成", "眼睛和舌头共用同一条完全相同的神经通道", "现代人从小看太多美食广告导致味觉退化"], "answer": "视觉皮层占比极大且进化中需靠颜色预判食物成熟与安全", "explanation_vi": "Vỏ não thị giác chiếm tỷ trọng lớn và bản năng tiến hóa dựa vào màu sắc để nhận biết quả chín hay thức ăn hỏng."},
            {"q_cn": "根据文章结尾，这项跨感官研究在健康饮食领域有什么巧妙应用？", "options": ["用深黑色重金属餐具彻底抑制人的进食欲望", "借浅色或粉色餐具衬托天然甜感，从而减少额外白糖添加", "往所有白开水里滴入食用色素假装成甜饮料", "在完全漆黑的房间里吃饭以大幅降低热量摄入"], "answer": "借浅色或粉色餐具衬托天然甜感，从而减少额外白糖添加", "explanation_vi": "Tận dụng bát đĩa màu hồng hoặc sáng màu tôn vị ngọt tự nhiên giúp giảm lượng đường tinh luyện mà vẫn thấy ngon miệng."}
        ]
    },
    {
        "id": "H6R-006", "topic": "Kinh tế tuần hoàn trong ngành xây dựng",
        "title_cn": "给城市建筑装上“可拆卸积木”基因",
        "passage": "漫步在日新月异的大都市，一栋栋旧写字楼和老厂房被轰鸣的推土机拆除、化作漫天尘土与堆积如山的混凝土碎块，是人们习以为常的城市更新画面。然而全球环境署数据显示，建筑垃圾已占城市固体废弃物总量的三成以上，而水泥和钢铁的全新冶炼更是全球碳排放的头号大户之一。为了从根源上扭转“建造—拆除—填埋”的线性消耗模式，国际建筑前沿正大力兴起一种名为“可逆向装配设计”的新浪潮。与传统现浇钢筋水泥一旦凝固便只能暴力爆破不同，新一代循环建筑在图纸设计之初就为每根钢梁、每块木质楼板和幕墙玻璃赋予了唯一数字编码，如同给整栋大楼建立了一本可供终身查询追溯的“材料护照”。构件之间不再用不可分离的强力化学胶水粘死，而是采用标准化高强度螺栓与精密卡扣干法连接。数十年后当建筑功能改变或面临拆迁时，工程队只需像拆卸大型乐高积木一样有序拆解，九成以上的完好钢材、木材和保温板材都能直接运往下一处工地二次组装，不仅极大削减了建筑垃圾与碳足迹，还让整栋建筑真正变成了一座可循环增值的“城市材料银行”。",
        "questions": [
            {"q_cn": "传统“建造—拆除—填埋”建筑模式引发了哪两重严峻生态问题？", "options": ["城市绿地过度扩张与地下水结冰", "巨量建筑垃圾堆积以及水泥钢铁冶炼的高额碳排放", "居民住宅面积过小与建筑寿命超过五百年", "建筑工人短缺与传统砖瓦颜色过于单调"], "answer": "巨量建筑垃圾堆积以及水泥钢铁冶炼的高额碳排放", "explanation_vi": "Rác thải xây dựng chiếm hơn 30% chất thải rắn đô thị còn sản xuất xi măng sắt thép mới phát thải carbon hàng đầu."},
            {"q_cn": "文中提到的“材料护照”具体指的是什么？", "options": ["建筑工人进入施工工地必须佩戴的身份通行证", "在设计阶段为大楼每个构件赋予唯一数字编码以利未来拆解复用", "进口环保木材通关时海关签发的检疫证明文件", "房屋买卖过户时在房产局登记的产权证书"], "answer": "在设计阶段为大楼每个构件赋予唯一数字编码以利未来拆解复用", "explanation_vi": "'Hộ chiếu vật liệu' gán mã số định danh cho từng dầm thép, tấm sàn, kính mặt dựng ngay từ bản vẽ để tiện tháo tái sử dụng."},
            {"q_cn": "“可逆向装配设计”在构件连接工艺上有什么关键革新？", "options": ["改用粘性更强的特制化工胶水永久封死", "弃用强力粘胶，改用标准化螺栓与精密卡扣干法连接", "全部用生土和稻草替代钢铁与玻璃构件", "取消大楼内部所有承重墙和楼板隔断"], "answer": "弃用强力粘胶，改用标准化螺栓与精密卡扣干法连接", "explanation_vi": "Bỏ keo hóa học không thể tách, dùng bu-lông tiêu chuẩn và ngàm khóa lắp khô giúp tháo rời như lắp ghép Lego."},
            {"q_cn": "作者把采用循环设计的大楼比作“城市材料银行”意在突出：", "options": ["新建写字楼底楼必须全部租给商业银行营业", "大楼的优质构件日后可完整拆解流转、实现循环保值增值", "建造这种大楼必须向国际环保银行申请全额贷款", "循环建筑的造价高得像金库一样普通城市建不起"], "answer": "大楼的优质构件日后可完整拆解流转、实现循环保值增值", "explanation_vi": "Hơn 90% vật liệu nguyên vẹn có thể tháo chuyển sang công trình mới tái lắp, biến tòa nhà thành ngân hàng vật liệu tuần hoàn."}
        ]
    },
    {
        "id": "H6R-007", "topic": "Trí tuệ ngôn ngữ của tục ngữ và ẩn dụ",
        "title_cn": "隐喻：人类理解抽象世界的脚手架",
        "passage": "在中学语文课上，老师常常把“比喻”仅仅当作润色散文辞藻的修辞手法来讲解。然而二十世纪八十年代以来，认知语言学界掀起了一场颠覆性的理论革命：学者乔治·莱考夫等人指出，隐喻绝不只是诗人笔下的华丽装饰，而是深深嵌入人类日常思维底层的核心认知机制。我们的大脑擅长感知冷暖、高低、前后、容器与旅程等具象身体经验，却很难凭空抓握时间、情绪、经济与辩论这类看不见摸不着的抽象概念，于是语言本能地借助具体经验作为脚手架去映射抽象领域。翻看汉语和英语的日常表达，这一规律俯拾皆是：我们常说“浪费时间”“节省半小时”“把时间投资在读书上”，背后隐含着“时间就是金钱”的概念隐喻；我们形容心情好坏为“情绪高涨”或“跌入低谷”，源于“快乐向上、悲伤向下”的空间体认；谈论思想交锋时脱口而出的“攻破对方防线”“捍卫自己立场”，则不自觉地套用了“辩论即战争”的思维框架。有意思的是，不同的隐喻框架会悄然左右我们的行动选择——倘若把一场团队意见分歧视作“拼个你死我活的战争”，讨论便极易滑向对抗消耗；而若将其重新框定为“合力拼图的共创舞蹈”，双方就更愿意放下戒备倾听彼此。觉察语言深处的隐喻，其实就是在审视自己看待世界的隐形眼镜。",
        "questions": [
            {"q_cn": "认知语言学对“隐喻”的重新定位与传统语文修辞观有何本质区别？", "options": ["认为隐喻只存在于古代诗歌中现代口语里已经消失", "指出隐喻不仅是文字装饰，更是支撑人类抽象思考的底层认知机制", "认为在严肃的科学和经济论文里应当彻底禁止任何隐喻", "证明只有英语和汉语中才存在空间与时间隐喻"], "answer": "指出隐喻不仅是文字装饰，更是支撑人类抽象思考的底层认知机制", "explanation_vi": "Ngôn ngữ học tri nhận khẳng định ẩn dụ không chỉ để làm đẹp câu chữ mà là cơ chế tư duy nền tảng giúp hiểu khái niệm trừu tượng."},
            {"q_cn": "文中举“情绪高涨”“跌入低谷”的例子是为了印证哪种概念隐喻？", "options": ["时间就是金钱", "辩论即战争", "快乐向上、悲伤向下的空间体认", "人生是一场漫长航行"], "answer": "快乐向上、悲伤向下的空间体认", "explanation_vi": "Hai cụm từ này minh họa cách não dùng trải nghiệm không gian cao–thấp để biểu đạt cảm xúc vui–buồn."},
            {"q_cn": "根据文章，为什么团队把意见分歧视作“战争”可能带来不良后果？", "options": ["因为隐喻框架会潜移默化诱导双方陷入对抗消耗而非合作", "因为用军事词汇讨论工作会违反公司内部保密制度", "因为这样会让讨论节奏变得太慢无法按时散会", "因为大多数同事对古代战争历史缺乏基本常识"], "answer": "因为隐喻框架会潜移默化诱导双方陷入对抗消耗而非合作", "explanation_vi": "Khung ẩn dụ định hướng hành động: coi tranh luận là chiến tranh sẽ đẩy hai bên vào đối đầu tiêu hao thay vì hợp tác."},
            {"q_cn": "文章结尾“觉察语言深处的隐喻，其实就是在审视自己看待世界的隐形眼镜”意在说明：", "options": ["长期阅读比喻过多的文学作品容易造成视力模糊", "反思日常惯用的隐喻有助于打破固有思维盲区、拓宽认知视角", "外语学习者必须先配好眼镜才能准确翻译隐喻句", "隐喻是扭曲客观事实的有害语言陷阱应当彻底摒弃"], "answer": "反思日常惯用的隐喻有助于打破固有思维盲区、拓宽认知视角", "explanation_vi": "Nhận diện ẩn dụ ẩn sâu trong ngôn từ giúp ta tự soi chiếu và điều chỉnh lăng kính tư duy về thế giới."}
        ]
    },
    {
        "id": "H6R-008", "topic": "Khoa học về độ trễ khi ra quyết định tập thể",
        "title_cn": "破解会议室里的“群体迷思”",
        "passage": "俗话说“三个臭皮匠，顶个诸葛亮”，人们往往理所当然地认为，把一群聪明绝顶的专家聚在会议室里集体拍板，决策质量一定远胜于个人独断。可回望现代商业史与公共政策史，许多代价惨重的昏招恰恰是由高智商精英团队全票一致通过的。社会心理学家欧文·贾尼斯将这一诡异现象命名为“群体迷思”：当一个高度凝聚的团队过分看重表面和谐与步调一致时，成员们对异议的容忍度会急剧下降。一旦权威领导率先表露出对某项方案的偏爱，持怀疑态度的成员便会担心自己被贴上“不合群”“唱反调”的标签而选择自我审查、保持沉默，最终所有人陷入虚幻的“全员共识”假象，对显而易见的风险视而不见。为了给集体决策装上可靠的防错刹车，不少顶尖机构设计了极具巧思的制度化纠偏流程：有的要求领导在讨论前半小时严禁表态，先由资历最浅的成员匿名写下独立判断；有的则专门在重要评审会上轮流指派一名“合法反对者”，其唯一职责就是千方百计挑刺质疑方案漏洞。事实证明，真正强大的团队从不害怕会议室里的理性交锋，因为提前暴露的一句逆耳忠言，往往能挽救项目于崩盘之前。",
        "questions": [
            {"q_cn": "导致高智商精英团队陷入“群体迷思”的核心心理诱因是什么？", "options": ["团队成员之间彼此仇视拒绝任何交流", "过度看重表面和谐一致，迫使怀疑者因怕不合群而沉默", "会议室通风条件太差导致大家集体犯困", "参与决策的专家缺乏本领域的基础专业知识"], "answer": "过度看重表面和谐一致，迫使怀疑者因怕不合群而沉默", "explanation_vi": "Tư duy bầy đàn (groupthink) xảy ra khi tập thể quá đề cao sự hòa thuận bề mặt khiến người phản biện tự kiểm duyệt giữ im lặng."},
            {"q_cn": "当领导在会议一开始就率先表露出方案偏好时，容易引发什么负面连锁反应？", "options": ["会议迅速结束但立刻找到最佳完美方案", "下属倾向顺从迎合，营造虚假共识并掩盖潜在风险", "资历最浅的员工会立刻拍案而起激烈反驳领导", "团队凝聚力会瞬间瓦解导致全员辞职"], "answer": "下属倾向顺从迎合，营造虚假共识并掩盖潜在风险", "explanation_vi": "Lãnh đạo bày tỏ thiên vị quá sớm làm cấp dưới ngại trái ý, tạo ảo giác đồng thuận tuyệt đối và bỏ qua rủi ro rõ rệt."},
            {"q_cn": "文中提到的“合法反对者”制度在评审会上扮演什么角色？", "options": ["负责记录会议纪要并监督发言时间", "受制度指派专门挑刺质疑漏洞以打破虚假共识", "代表外部竞争对手来会议室窃取商业机密", "拥有一票否决权直接废除领导的所有提议"], "answer": "受制度指派专门挑刺质疑漏洞以打破虚假共识", "explanation_vi": "Người phản biện được chỉ định chính thức (devil's advocate) có nhiệm vụ chuyên tìm kẽ hở để phơi bày rủi ro trước khi quyết định."},
            {"q_cn": "这篇文章对“三个臭皮匠，顶个诸葛亮”的传统说法持怎样的态度？", "options": ["全盘否定，认为集体决策永远不如个人独断", "理性辨析，指出唯有配以包容异议的机制集体智慧才能真正发挥", "无条件赞同，认为只要人多全票通过就绝不会出错", "认为这句话只适用于古代农业不适用于现代商业"], "answer": "理性辨析，指出唯有配以包容异议的机制集体智慧才能真正发挥", "explanation_vi": "Bài không phủ nhận trí tuệ tập thể mà chỉ rõ nó chỉ phát huy khi có cơ chế thể chế bảo vệ tiếng nói phản biện."}
        ]
    },
    {
        "id": "H6R-009", "topic": "Âm nhạc cổ và phục dựng nhạc cụ thất truyền",
        "title_cn": "唤醒敦煌壁画里的千年丝竹",
        "passage": "漫步在敦煌莫高窟幽静幽深的洞窟之中，举头望向斑驳绚丽的盛唐壁画，数千件形态各异的古代乐器跃然壁上：优雅修长的凤首箜篌、曲颈反弹的五弦琵琶、精巧玲珑的莲花阮，仿佛随时会流淌出千年前大唐长安的恢弘仙乐。然而令人扼腕的是，历经朝代更迭与战火变迁，画中绝大多数精美乐器早已在现实生活中失传数百年，只剩下平面图像供后人遐想。近十年来，一批痴迷古乐的乐器制作大师、敦煌学研究员与声学物理学者携手启动了一项跨越时空的“壁画乐器复原工程”。把二维线条变成真正能登台演奏的立体乐器，绝非照猫画虎木工雕刻那么简单：壁画往往只展现乐器正面外观，其内部音梁结构、共鸣箱厚度与琴弦张力毫无文字图纸可循。团队成员不仅逐一考证吐鲁番与正仓院留存的同代残件，还反复测试桐木、紫檀与蚕丝弦的声学共振曲线，单是一把凤首箜篌的共鸣腔比例就报废了十几具试验琴体。当第一台复原成功的仿唐古乐器在沙漠星空音乐会上拨响琴弦，清越空灵的古韵瞬间穿透夜空，令在场观众屏息凝神。尘封壁画化作流动清音，让中华礼乐文明的听觉基因在当代重新跳动起来。",
        "questions": [
            {"q_cn": "复原敦煌壁画中的失传古乐器最大的技术难点在于什么？", "options": ["现代已经找不到任何懂得木工雕刻的手艺人", "壁画仅有二维正面外观，缺乏内部音梁、箱厚与弦张力图纸", "敦煌莫高窟完全禁止研究者查阅壁画历史资料", "古代乐器全部使用已经灭绝的未知外星金属制成"], "answer": "壁画仅有二维正面外观，缺乏内部音梁、箱厚与弦张力图纸", "explanation_vi": "Bích họa chỉ vẽ mặt ngoài 2D, không có bản vẽ kết cấu thanh âm, độ dày hộp cộng hưởng hay lực căng dây bên trong."},
            {"q_cn": "为了突破复原难题，跨学科团队采取了哪些严谨方法？", "options": ["完全凭现代吉他结构套上仿古外壳草草完工", "考证同期出土与传世残件，并反复测试材质与声学共振曲线", "用电脑合成电子音效冒充古乐器现场演奏", "直接借用国外博物馆的现成乐器涂改颜色"], "answer": "考证同期出土与传世残件，并反复测试材质与声学共振曲线", "explanation_vi": "Nhóm đối chiếu hiện vật cùng thời ở Thổ Lỗ Phiên, Chính Thương Viện và thử nghiệm hàng chục thân đàn đo cộng hưởng âm học."},
            {"q_cn": "文中提到“单是一把凤首箜篌的共鸣腔比例就报废了十几具试验琴体”意在强调：", "options": ["制琴团队缺乏规划造成了严重的木材浪费", "复原过程极其严谨艰辛，凝聚了匠人的执着打磨", "凤首箜篌结构太脆弱根本不适合登台演奏", "桐木和紫檀不适合用来制作中国传统乐器"], "answer": "复原过程极其严谨艰辛，凝聚了匠人的执着打磨", "explanation_vi": "Chi tiết làm hỏng hơn chục thân đàn thử nghiệm khắc họa công phu và sự cầu toàn khoa học của đội ngũ phục dựng."},
            {"q_cn": "这项“壁画乐器复原工程”最深远的文化意义是什么？", "options": ["彻底取代了现代交响乐团在音乐厅的演出", "把静态视觉遗产转化为可聆听的活态乐韵，延续礼乐听觉基因", "大幅降低了普通家庭购买传统乐器的价格", "证明盛唐时期的音乐水平远远落后于现代"], "answer": "把静态视觉遗产转化为可聆听的活态乐韵，延续礼乐听觉基因", "explanation_vi": "Đưa di sản tĩnh trên vách hang thành thanh âm sống động, nối lại mạch gen thính giác của nền lễ nhạc nghìn năm."}
        ]
    },
    {
        "id": "H6R-010", "topic": "Kinh tế học về sự bảo trì và sửa chữa",
        "title_cn": "从“用完即弃”到“维修权”觉醒",
        "passage": "如果你二十年前买过一台名牌电风扇或机械相机，多半还能记得随盒附带的一张电路原理图与几颗备用螺丝，机器哪儿松了，街口老师傅花十块钱就能修好再战十年。可反观今天的许多消费电子产品，情况却悄然发生了耐人寻味的逆转：手机电池被高强度胶水死死封死、笔记本内存焊接在主板上无法升级、专用异形螺丝拒绝普通工具拆解，甚至换一块小小屏幕的官方报价高得接近购入一台全新机型。这种被业内学者批评为“计划性报废”的商业逻辑，虽然在短期内拉高了厂商的新机置换销量，却在无形中制造了触目惊心的电子垃圾山，也加重了普通家庭的重复消费负担。近年来，一场声势渐盛的“消费者维修权”运动正在全球兴起。多国陆续出台法规要求电子厂商在售出后若干年内公开维修手册、平价供应原厂核心备件，并严禁通过软件序列号锁死第三方合规替换零件；与此同时，越来越多重视长期口碑的科技企业也开始主动推出模块化易拆结构与官方自助维修套件。从鼓励盲目换新回归崇尚耐修耐用，不仅是消费权益的一场胜利，更是人类社会摆脱资源透支、迈向循环文明的关键转折。",
        "questions": [
            {"q_cn": "文中批评的“计划性报废”在现代电子产品中具体有哪些表现？", "options": ["包装盒里免费赠送大量备用螺丝与维修手册", "用强胶封死电池、焊接不可升级零件以及高昂官方维修费", "电子产品质保期延长到二十年导致无法卖新品", "强制要求所有消费者必须自己学习焊接主板"], "answer": "用强胶封死电池、焊接不可升级零件以及高昂官方维修费", "explanation_vi": "Dán chết pin bằng keo, hàn chết RAM, dùng ốc vít dị dạng và báo giá sửa gần bằng máy mới để thúc ép mua mới."},
            {"q_cn": "“计划性报废”商业模式虽然短期刺激了销量，却带来了什么严重弊端？", "options": ["引发惊人电子垃圾山并加重家庭重复消费负担", "导致全球金属矿产资源价格暴跌至零", "使街头修理铺数量过多造成商业过剩", "让智能手机的电池续航时间延长了五倍"], "answer": "引发惊人电子垃圾山并加重家庭重复消费负担", "explanation_vi": "Mô hình này tạo núi rác thải điện tử khổng lồ và khiến các hộ gia đình tốn kém mua đi mua lại."},
            {"q_cn": "全球兴起的“消费者维修权”法规通常对厂商提出了哪些核心要求？", "options": ["所有电子产品出现故障后必须终身免费换新机", "公开维修手册、平价提供备件且不得软件锁死合规第三方配件", "禁止科技企业每年研发并发布任何新款智能手机", "要求每家厂商在每个社区免费开设十家修理铺"], "answer": "公开维修手册、平价提供备件且不得软件锁死合规第三方配件", "explanation_vi": "Luật Quyền được sửa chữa yêu cầu minh bạch tài liệu sửa, cung cấp linh kiện giá hợp lý và cấm khóa phần mềm linh kiện thay thế."},
            {"q_cn": "作者认为社会重新重视产品耐修耐用具有怎样更宏大的意义？", "options": ["说明现代工业设计水平退回到了二十年前", "是摆脱资源透支、走向绿色循环文明的关键转折", "将导致全球所有科技公司面临彻底破产", "只对动手能力极强的专业电工有实际好处"], "answer": "是摆脱资源透支、走向绿色循环文明的关键转折", "explanation_vi": "Câu cuối nâng tầm xu hướng bền–dễ sửa thành bước ngoặt thoát khỏi khai thác kiệt quệ tài nguyên để hướng tới văn minh tuần hoàn."}
        ]
    },
    {
        "id": "H6R-011", "topic": "Lịch sử khoa học bản đồ sao cổ",
        "title_cn": "刻在苏州青石上的千年星河",
        "passage": "在苏州碑刻博物馆幽静的展厅中央，矗立着一块高逾两米、刻于南宋淳祐七年的青石巨碑——《天文图》碑。虽然历经近八百年岁月风霜，细细端详碑面上半部那个直径近一米的圆形全天星图，仍能清晰辨认出太阳运行轨道黄道、赤道、银河界线以及密密麻麻刻画的一千四百三十四颗恒星，这是目前世界上现存最古老、星数最详尽的石刻全天星图。令人惊叹的是，如此精深宏大的科学杰作，最初竟是一位儒臣呈给年轻皇子的“天文教科书”。南宋名臣黄裳在担任皇子侍讲期间，深感治理天下者应当通晓天时历法、敬畏自然规律，便汇总当时官方天文台连续百余年的精密实测星表，耗时数年绘制成图文并茂的纸本《天文图》，下方更附有长达两千余字的科普总论，以平实晓畅之笔深入浅出地阐述天地运行与日月食成因。数十年后，苏州知府王致远担忧珍贵纸图难以流传久远，特意请江南名匠将其精雕于坚硬青石之上，以期垂范千秋。如今将宋代星图与现代天文学星表逐一核对，其中绝大部分亮星位置与银河走向精准得令人啧啧称奇，无声印证了中国古代实证天文学曾达到的辉煌高度。",
        "questions": [
            {"q_cn": "苏州《天文图》碑在世界天文学史上占有怎样的独特地位？", "options": ["是人类最早使用光学望远镜拍摄的月球地图", "是现存最古老且标注恒星最详尽的石刻全天星图", "是唯一记录了太阳系全部八大行星卫星的古碑", "是由古代欧洲传教士带入中国雕刻的石碑"], "answer": "是现存最古老且标注恒星最详尽的石刻全天星图", "explanation_vi": "Bia đá khắc năm 1247 thời Nam Tống ghi rõ 1.434 định tinh, là bản đồ bầu trời khắc đá cổ nhất và chi tiết nhất thế giới còn tồn tại."},
            {"q_cn": "南宋名臣黄裳最初绘制《天文图》的初衷是什么？", "options": ["为远洋海商绘制穿越印度洋的航海指南", "作为皇子教材，希望未来治国者通晓天时敬畏自然", "为了参加朝廷举办的全国石碑书法篆刻大赛", "单纯记录自己退休后在苏州隐居观赏星空的日记"], "answer": "作为皇子教材，希望未来治国者通晓天时敬畏自然", "explanation_vi": "Hoàng Thường vẽ bản đồ sao kèm bài luận phổ thông dâng hoàng tử học thiên văn lịch pháp và biết kính sợ quy luật tự nhiên."},
            {"q_cn": "纸本《天文图》后来为何被精雕于青石之上？", "options": ["因为南宋时期江南地区爆发严重纸荒买不到宣纸", "苏州知府王致远担心纸本易损难久存，特请名匠刻石传世", "黄裳本人擅长石雕希望亲手留下一件艺术纪念品", "朝廷下旨要求全国所有教材都必须改用青石雕刻"], "answer": "苏州知府王致远担心纸本易损难久存，特请名匠刻石传世", "explanation_vi": "Vài chục năm sau, tri phủ Tô Châu Vương Trí Viễn lo bản giấy khó bền lâu nên thuê nghệ nhân khắc lên bia đá xanh truyền hậu thế."},
            {"q_cn": "用现代天文学星表核对南宋《天文图》后得出了什么结论？", "options": ["古人仅凭肉眼想象绘制，星位误差极大毫无规律", "绝大部分亮星位置与银河走向高度精准，印证古代实证成就", "碑面上只刻有十二个星座，遗漏了银河界线", "证明南宋天文台已经秘密发明了大型射电望远镜"], "answer": "绝大部分亮星位置与银河走向高度精准，印证古代实证成就", "explanation_vi": "Đối chiếu bản đồ sao hiện đại cho thấy vị trí sao sáng và dải Ngân Hà chính xác đáng kinh ngạc, chứng minh trình độ thực chứng cao."}
        ]
    },
    {
        "id": "H6R-012", "topic": "Sức mạnh của sự kiên nhẫn trong giáo dục nghệ thuật",
        "title_cn": "别让考级证书夺走了孩子爱音乐的初心",
        "passage": "每逢寒暑假，各地音乐考级点外总是排起浩浩荡荡的长队，手里紧攥着小提琴盒或古筝谱的孩子们神色紧张，陪同家长则比考生还要焦虑。近年来，少儿艺术启蒙在城市家庭中几乎成了标配，但一个令人深思的怪现象也随之浮现：许多孩子苦苦练琴七八年，好不容易在小学毕业前拿到了梦寐以求的十级证书，可拿到证的第二天就把琴盖狠狠合上，发誓这辈子再也不碰琴键。把一门原本用来滋养心灵、表达喜怒哀乐的艺术，硬生生练成了咬牙忍受的痛苦任务，症结究竟出在哪里？多位资深音乐教育家一针见血地指出，功利化的“速成考级思维”正是罪魁祸首。为了尽快跳过基础阶段直奔高等级证书，不少机构整年只让孩子反复机械死磕那三首考级指定曲目，剥夺了他们广泛涉猎儿歌、电影配乐与即兴合奏的乐趣；家长在旁陪练时的严厉催促与横向攀比，更把音乐与责骂焦虑牢牢绑定在了一起。其实，绝大多数孩子学琴并非为了成为登上金色大厅的职业演奏家，音乐教育最珍贵的馈赠，是赋予普通人一生随时能够安抚孤独、感受美与自由表达的精神伴侣。放下对一纸证书的执念，把选择曲目的快乐还给孩子，琴声才能重新流淌出动人的温度。",
        "questions": [
            {"q_cn": "文章开头描述了一个怎样的少儿学琴“怪现象”？", "options": ["考级报名费逐年降低导致考场无人问津", "许多孩子苦练多年拿到十级证书后立刻彻底厌恶弃琴", "家长们对孩子是否通过考级完全漠不关心", "小学阶段的孩子普遍比大学生更容易通过十级考试"], "answer": "许多孩子苦练多年拿到十级证书后立刻彻底厌恶弃琴", "explanation_vi": "Nhiều em học đàn 7–8 năm, vừa cầm bằng cấp 10 liền sập nắp đàn thề cả đời không đụng tới nữa."},
            {"q_cn": "音乐教育家认为造成孩子厌恶学琴的罪魁祸首是什么？", "options": ["乐器本身的指法规则过于陈旧落后", "功利速成的考级思维只机械死磕考级曲并伴随严厉攀比", "现代电影配乐和儿歌的旋律不够高雅", "音乐考级点大多设在交通不便的远郊"], "answer": "功利速成的考级思维只机械死磕考级曲并伴随严厉攀比", "explanation_vi": "Tư duy luyện thi cấp tốc chỉ cày máy móc 3 bài thi cả năm cùng sự thúc ép so bì khiến âm nhạc gắn liền với lo âu bị mắng."},
            {"q_cn": "作者认为对于绝大多数普通孩子而言，音乐教育最珍贵的意义在于：", "options": ["确保将来一定能考入顶尖音乐学院成为演奏家", "在升学简历上增加一项极具含金量的加分奖项", "收获一位能陪伴一生安抚心灵、感知美好的精神挚友", "通过参加商业演出帮家庭赚回购买钢琴的开销"], "answer": "收获一位能陪伴一生安抚心灵、感知美好的精神挚友", "explanation_vi": "Món quà quý nhất là có người bạn tinh thần suốt đời giúp vỗ về nỗi cô đơn, cảm nhận cái đẹp và tự do biểu đạt."},
            {"q_cn": "作者在这篇文章中对家长的呼吁是：", "options": ["彻底停止让孩子接触任何乐器培训", "放下对考级证书的功利执念，守护孩子热爱音乐的纯粹乐趣", "从幼儿园起就把每天练琴时间增加到六小时", "只选择不需要参加考级的冷门西洋乐器"], "answer": "放下对考级证书的功利执念，守护孩子热爱音乐的纯粹乐趣", "explanation_vi": "Bài kêu gọi cha mẹ buông ám ảnh bằng cấp, trả lại niềm vui chọn bản nhạc yêu thích cho trẻ."}
        ]
    },
    {
        "id": "H6R-013", "topic": "Kỹ thuật canh tác lúa rươi / lúa cá sinh thái",
        "title_cn": "稻田里的立体共生交响曲",
        "passage": "在浙江青田连绵起伏的浙南山区，当地农民延续了一千两百多年的一种独特农耕智慧，被联合国粮农组织首批列入全球重要农业文化遗产名录——那便是闻名遐迩的“稻鱼共生系统”。初夏插秧不久，农户就会在蓄满清水的稻田里放养体色红艳的田鱼苗。在这个看似朴素的小型田园生态圈中，水稻与田鱼构成了精妙绝伦的互利伙伴：茂密高挺的稻株在烈日下为水里的田鱼撑起清凉遮阳伞，掉落水面的稻花与害虫则是田鱼天然肥美的佳肴；而游弋穿梭的田鱼不仅通过捕食害虫和杂草极大减少了农田病虫害，其不断游动搅动泥水还能为稻根增氧松土，排泄物更化作源源不断的优质天然有机肥。生态学家对比检测发现，与常规单一种植稻田相比，稻鱼共生田的化肥与化学农药施用量双双下降了六成以上，同时甲烷等温室气体排放显著减少，一亩地既收绿色优质稻谷，又获鲜嫩肥美的田鱼，综合亩产值翻了不止一番。更令人欣喜的是，这一千年古法并未止步于传统农耕，如今当地合作社结合物联网水质监测与生态民宿体验，让古老稻田焕发出生态保护、粮食安全与乡村文旅共赢的崭新生命力。",
        "questions": [
            {"q_cn": "在青田“稻鱼共生系统”中，田鱼为水稻生长提供了哪些帮助？", "options": ["捕食害虫杂草、游动松土增氧并提供天然有机肥", "在干旱季节帮农民从山谷河道挑水灌溉稻田", "替水稻遮挡夏季强烈的紫外线直射", "将水稻根系啃断以促使稻穗结得更大"], "answer": "捕食害虫杂草、游动松土增氧并提供天然有机肥", "explanation_vi": "Cá ruộng ăn sâu hại cỏ dại, bơi khuấy bùn tăng oxy thoáng rễ và thải phân hữu cơ tự nhiên nuôi lúa."},
            {"q_cn": "根据生态学家的对比检测，稻鱼共生田相比传统单一稻田有什么环保优势？", "options": ["完全不再需要任何田间水源灌溉", "化肥农药用量均降六成以上且温室气体排放显著减少", "水稻生长期从四个月缩短至短短两周", "彻底杜绝了山区夏季强降雨引发的山洪"], "answer": "化肥农药用量均降六成以上且温室气体排放显著减少", "explanation_vi": "Lượng phân bón và thuốc trừ sâu hóa học đều giảm hơn 60%, đồng thời giảm rõ khí nhà kính metan."},
            {"q_cn": "关于这一古老系统的现代发展，文章提到了哪些新探索？", "options": ["彻底改建为大型封闭式室内工厂化养鱼池", "结合物联网水质监测并融合乡村生态民宿体验", "把所有稻田铲平改建为高速公路服务区", "禁止外地游客参观以绝对封锁养殖秘方"], "answer": "结合物联网水质监测并融合乡村生态民宿体验", "explanation_vi": "Hợp tác xã kết hợp cảm biến IoT giám sát nước với homestay sinh thái tạo giá trị đa tầng."},
            {"q_cn": "最能概括青田“稻鱼共生系统”精髓的一句话是：", "options": ["以自然共生之道实现生态友好与丰产增收双赢", "山区农田因面积狭小只能依靠养鱼勉强维持生计", "只有依靠大量化学农药才能保障高山水稻高产", "传统农业遗产只有放进博物馆才能得到妥善保存"], "answer": "以自然共生之道实现生态友好与丰产增收双赢", "explanation_vi": "Mô hình cộng sinh lúa–cá hơn 1.200 năm chứng minh nương theo quy luật sinh thái vừa bảo vệ môi trường vừa tăng gấp đôi giá trị thu nhập."}
        ]
    },
    {
        "id": "H6R-014", "topic": "Tác động của văn hóa đánh giá công khai",
        "title_cn": "评分系统下的“四点九分焦虑”",
        "passage": "无论是打网约车、点外卖、住民宿还是挑餐馆，当代消费者早已习惯在消费前先扫一眼屏幕上的星级评分——仿佛那串精确到小数点后一位的数字就是衡量品质的绝对真理。然而，当一切服务都被装进“满分五分制”的单一算法标尺里，一种微妙而沉重的“评分通胀”与“四点九分焦虑”却悄然席卷了整个服务业。在许多平台的流量分配规则下，一家餐馆或一位网约车司机的评分一旦从四点九跌落至四点六，哪怕四点六在常识里已经代表九成以上的好评，其在搜索列表中的曝光权重却可能断崖式暴跌。为了保住那零点一分的生命线，商家不得不绞尽脑汁讨好评分：外卖袋里塞满“五星好评返现三元”的小卡片，民宿老板甚至在退房后小心翼翼发长信恳求手下留情。久而久之，原本用来帮助消费者筛选真假优劣的评价体系，反而因为充斥着人情好评与刷单水分而逐渐失真——真正用心打磨菜品却不愿花钱刷评的老店被埋没，精于营销包装的网红店却高居榜首。走出“唯高分论”的异化困局，既需要平台改革一刀切的极端扣权算法、赋予客观中评合理生存空间，也有赖于消费者回归独立体验判断，敢于给出真实公允的反馈，让评价系统重新成为诚信经营者的护航者而非沉重枷锁。",
        "questions": [
            {"q_cn": "文章中所谓的“四点九分焦虑”是如何产生的？", "options": ["消费者要求所有商品价格都必须尾数为九", "平台严苛的流量权重规则导致评分微降便会曝光暴跌", "评分低于四点九分的商家会被立刻吊销营业执照", "服务业从业者普遍对数字六和七存在心理恐惧"], "answer": "平台严苛的流量权重规则导致评分微降便会曝光暴跌", "explanation_vi": "Thuật toán phân bổ hiển thị quá khắc nghiệt khiến điểm rơi nhẹ từ 4.9 xuống 4.6 đã tụt mạnh lượng tiếp cận."},
            {"q_cn": "商家为了保住高分纷纷采用“好评返现”等手段，最终带来了什么荒诞后果？", "options": ["消费者再也不需要花钱就能免费吃遍所有网红店", "评分充斥水分失真，踏实做品质的老店反被善包装的店淹没", "所有餐馆的菜品口味都在一夜之间变得无可挑剔", "平台因此取消了全部线上评价与留言功能"], "answer": "评分充斥水分失真，踏实做品质的老店反被善包装的店淹没", "explanation_vi": "Đánh giá đầy ưu đãi mua sao trở nên méo mó, quán làm thật không chi tiền mua điểm bị chìm nghỉm."},
            {"q_cn": "作者认为破解评分系统异化困局需要哪两方面共同努力？", "options": ["平台优化极端扣权算法，同时消费者坚持独立真实的公允评价", "全面关闭网约车和外卖软件回归纯线下电话预订", "把五分制改为一百分制并将所有商家统一设为满分", "由政府派人每天到每家餐馆匿名打分取代公众点评"], "answer": "平台优化极端扣权算法，同时消费者坚持独立真实的公允评价", "explanation_vi": "Cần cả nền tảng cải cách thuật toán cực đoan lẫn người tiêu dùng đánh giá độc lập trung thực."},
            {"q_cn": "作者对当前平台“唯高分论”流向规则的态度是：", "options": ["热烈赞扬其绝对精准公平", "冷静剖析其异化弊端并提出理性纠偏建议", "认为消费者完全不需要任何参考评价", "主张对给中差评的用户实施严厉罚款"], "answer": "冷静剖析其异化弊端并提出理性纠偏建议", "explanation_vi": "Bài phân tích sắc bén hệ lụy lạm phát điểm sao và đề xuất hướng điều chỉnh từ cả nền tảng lẫn người dùng."}
        ]
    },
    {
        "id": "H6R-015", "topic": "Trí tuệ giao tiếp qua chữ viết thời xưa",
        "title_cn": "为什么古人写信总爱“见字如面”",
        "passage": "在微信语音和高清视频通话随手可拨的今天，跨越山海联系亲友早已不过是指尖一瞬的事。可每当我们翻开《傅雷家书》《曾国藩家书》或是博物馆展柜里那些泛黄的民国尺牍，字里行间那份沉甸甸的情感浓度，却依然令现代读者动容不已。古代车马极慢、邮路险阻，一封家书从江南寄到塞北往往耗时数月甚至半年。正因为传递成本如此高昂，寄信人提笔之前便自然带着一份郑重的仪式感：先细心挑选素雅信笺、研好清墨，再在夜深人静时把数月来积攒的思念、叮嘱与人生感悟反复斟酌，化作凝练隽永的篇章，末了慎重钤印封缄。同样，收信人拆开远方来信的那一刻，也绝非像今天扫一眼群消息那样匆匆划过，而是反复品读、珍藏匣中，甚至在几十年后依然清晰记得亲人那熟悉挺拔的笔迹。这便是“见字如面”的深意——纸页上留存的不仅是信息本身，更是书写者停顿时的呼吸、下笔时的情绪起伏与跨越时空郑重交付的专注时间。即时通讯极大地提高了联络效率，却也在无形中稀释了表达的审慎与重量。偶尔在重要节庆或人生节点，关掉手机提笔给最珍视的人手写一页长信，或许正是对抗速食社交最深情的方式。",
        "questions": [
            {"q_cn": "古代书信之所以常常蕴含极高的情感浓度与文学魅力，一个重要客观原因是什么？", "options": ["古人天生比现代人拥有高得多的文学天赋", "车马慢邮路远、传递成本高促使写信人格外郑重斟酌字句", "古代法律规定每封家书都必须请专业文人代笔修改", "古代没有口头交流只能全部依靠纸质写信沟通"], "answer": "车马慢邮路远、传递成本高促使写信人格外郑重斟酌字句", "explanation_vi": "Vì đường thư xa xôi mất nhiều tháng, chi phí trao gửi cao tạo nên sự trang trọng, suy tư kỹ lưỡng trên từng dòng chữ."},
            {"q_cn": "文中对“见字如面”一词深层含义的诠释不包括：", "options": ["字迹承载着书写者下笔时的停顿与情绪起伏", "手写信件凝结了跨越时空郑重交付的专注时间", "看到亲人熟悉的笔迹仿佛对方就坐在自己面前", "信封上必须粘贴寄信人最新的彩色肖像照片"], "answer": "信封上必须粘贴寄信人最新的彩色肖像照片", "explanation_vi": "'Thấy chữ như thấy người' nằm ở nét bút, nhịp cảm xúc và thời gian chăm chút gửi gắm, không liên quan ảnh chân dung."},
            {"q_cn": "作者认为即时通讯工具在提高效率的同时带来了什么隐性遗憾？", "options": ["彻底摧毁了所有家庭亲人之间的感情纽带", "在无形中稀释了人们表达时的审慎与情感重量", "让现代人再也看不懂任何古籍和历史档案", "导致全球造纸工厂和笔类制造业全面倒闭"], "answer": "在无形中稀释了人们表达时的审慎与情感重量", "explanation_vi": "Nhắn tin tức thì tiện lợi nhưng vô hình trung làm loãng sự cẩn trọng và sức nặng cảm xúc trong lời trao gửi."},
            {"q_cn": "文章结尾给现代读者的建议是什么？", "options": ["彻底卸载即时通讯软件恢复古代驿站送信", "在重要节点偶尔关掉手机为珍视的人手写一页长信", "把《傅雷家书》全文背诵下来作为日常聊天模板", "只和居住在同一座城市的亲友保持书信往来"], "answer": "在重要节点偶尔关掉手机为珍视的人手写一页长信", "explanation_vi": "Tác giả gợi ý thi thoảng vào dịp đặc biệt hãy tắt điện thoại viết thư tay gửi người trân quý để giữ chiều sâu tình cảm."}
        ]
    },
    {
        "id": "H6R-016", "topic": "Khoa học về trí nhớ không gian của tài xế",
        "title_cn": "伦敦出租车司机大脑里的“活地图”",
        "passage": "在卫星导航尚未普及的年代，想成为一名持有正式执照的伦敦黑色出租车司机，必须通过世界上最严苛的地理记忆考试——“大知识”。考生需在三到四年内，将伦敦市中心半径十公里范围内多达两万五千条错综复杂的街道、单行线以及两万多处医院、剧院、雕像和小巷烂熟于心，考试时考官随机报出任意两点，考生必须不看任何地图立刻流利说出最短合法行车路线。上世纪末，英国神经科学家敏锐抓住这批罕见的“超级空间记忆者”，利用高精磁共振扫描仪追踪观察他们在备考前后的大脑结构变化。扫描结果令整个脑科学界轰动一时：与同龄普通对照者相比，通过考试的资深出租车司机大脑中负责空间导航的“后海马体”灰质体积显著增大，且驾龄越长增幅越明显；而在那些中途放弃备考的落榜者大脑里，却几乎未观察到类似变化。这项里程碑式研究彻底打破了过去“成年人大脑结构定型不可改变”的陈旧定论，有力证明了人类大脑终生具备惊人的“神经可塑性”。只要持续投入高强度的深度思考与新技能学习，无论身处人生哪个阶段，我们的大脑依然能够像锻炼肌肉一样重塑连接、不断生长。",
        "questions": [
            {"q_cn": "伦敦出租车司机的“大知识”考试难在哪里？", "options": ["考生必须在零下二十度雪地中连续驾驶一周", "需耗时数年熟记数万条复杂街道地标并盲答最短合法路线", "必须精通十二种外语并与外国游客探讨英国文学", "考官要求考生自己亲手组装一台黑色出租车引擎"], "answer": "需耗时数年熟记数万条复杂街道地标并盲答最短合法路线", "explanation_vi": "Thí sinh mất 3–4 năm ghi nhớ 25.000 tuyến phố và hơn 20.000 địa danh để trả lời trôi chảy lộ trình ngắn nhất không cần bản đồ."},
            {"q_cn": "脑部磁共振扫描在伦敦出租车司机大脑中发现了什么轰动现象？", "options": ["通过考试的司机后海马体灰质体积显著增大且随驾龄增加", "长期开出租车会导致大脑视觉区域急剧萎缩", "所有参加备考的人无论是否通过大脑都完全一模一样", "资深司机的大脑重量是普通成年人的两倍以上"], "answer": "通过考试的司机后海马体灰质体积显著增大且随驾龄增加", "explanation_vi": "Phần hồi hải mã sau (phụ trách định hướng không gian) dày lên rõ rệt ở tài xế đỗ kỳ thi và tỷ lệ thuận với thâm niên."},
            {"q_cn": "这项研究打破了神经科学界过去的哪项陈旧定论？", "options": ["人类在睡眠时大脑完全停止工作", "成年人大脑结构一旦发育成熟就彻底定型无法改变", "只有儿童时期学习音乐才会影响大脑发育", "经常使用卫星导航能大幅增大海马体体积"], "answer": "成年人大脑结构一旦发育成熟就彻底定型无法改变", "explanation_vi": "Nghiên cứu chứng minh tính mềm dẻo thần kinh (neuroplasticity) tồn tại suốt đời chứ không đóng cứng ở tuổi trưởng thành."},
            {"q_cn": "这篇文章带给普通终身学习者最大的鼓舞是什么？", "options": ["人人都应该去考一张伦敦出租车执照来锻炼记忆", "无论处于何种年龄，持续深度练习都能重塑并强化大脑能力", "现代人应该彻底销毁手机里的电子地图软件", "空间记忆力完全由先天基因决定后天无法培养"], "answer": "无论处于何种年龄，持续深度练习都能重塑并强化大脑能力", "explanation_vi": "Não bộ có thể tự tái cấu trúc kết nối như rèn luyện cơ bắp ở mọi độ tuổi nếu liên tục học sâu kỹ năng mới."}
        ]
    },
    {
        "id": "H6R-017", "topic": "Trí tuệ giao thương từ chợ trà cổ",
        "title_cn": "藏在万里茶道上的“信用票号”",
        "passage": "十七世纪末至二十世纪初，一条南起福建武夷山、北穿草原戈壁直抵俄罗斯恰克图与圣彼得堡的“万里茶道”，曾书写了长达两百余年的亚欧跨国贸易传奇。在这条绵延万里的商路上，晋商茶帮不仅以严苛的焙茶工艺和耐寒紧压砖茶征服了欧亚消费者，更因一次迫在眉睫的运输困境，意外催生了中国近代金融史的伟大创举——票号汇兑。当时茶叶大宗交易全靠白银结算，商队跨越数省运送数十万两现银，不仅骡马镖局运费高昂，沿途更时刻面临山贼劫掠与风雪损耗。平遥商人雷履泰敏锐洞察到各大商埠间资金往来的互补需求，于清道光年间创立“日昇昌”票号，推行凭密押汇票异地存取白银的新制度：茶商在汉口或武夷山交存现银拿到一纸特制防伪汇票，抵达北方口岸后凭暗语密押即可如数兑付，彻底免去了千里运银的凶险与损耗。这套高度成熟的信用体系依托严密的掌柜选拔、号规惩戒与极致的契约口碑，迅速将分号铺遍全国各大商埠乃至海外港口，真正做到了“汇通天下”。回望这段商海往事，真正让商业版图穿越万里关山的，从来不只是坚固的马车与丰厚的货源，更是令陌生人敢于托付巨额身家的制度信用。",
        "questions": [
            {"q_cn": "清代晋商最初创立“日昇昌”票号汇兑制度是为了解决什么现实痛点？", "options": ["武夷山茶叶产量过低满足不了市场需求", "长途押运大宗现银运费高昂且屡遭劫掠损耗", "草原地区不接受中国砖茶只愿意交换丝绸", "朝廷禁止任何民间商队在夜间跨省行走"], "answer": "长途押运大宗现银运费高昂且屡遭劫掠损耗", "explanation_vi": "Vận chuyển hàng chục vạn lạng bạc thật xuyên nhiều tỉnh vừa tốn phí tiêu cục vừa nguy cơ cướp bóc thất thoát."},
            {"q_cn": "茶商使用“日昇昌”票号进行异地资金结算的具体方式是什么？", "options": ["把白银熔化成茶砖藏在茶叶箱底偷偷运送", "在出发地存银领取防伪汇票，到达异地凭密押如数兑付", "由票号派出武装士兵骑快马亲自把现银护送到俄国", "完全取消白银改用贝壳和盐块进行以物易物"], "answer": "在出发地存银领取防伪汇票，到达异地凭密押如数兑付", "explanation_vi": "Nộp bạc tại Hán Khẩu/Vũ Di Sơn lấy hối phiếu chống giả, tới cửa khẩu phương Bắc đối chiếu mật mã lĩnh đủ bạc."},
            {"q_cn": "“日昇昌”票号能够实现“汇通天下”的关键支撑是什么？", "options": ["垄断了当时全中国所有的茶叶种植山头", "严密的人才选拔、铁律号规与极致的契约信用口碑", "获得了外国银行无偿赠送的现代电报系统", "靠大幅压低茶叶收购价格获取暴利"], "answer": "严密的人才选拔、铁律号规与极致的契约信用口碑", "explanation_vi": "Hệ thống hối đoái vươn khắp nơi nhờ tuyển chưởng quầy chặt chẽ, quy chế kỷ luật sắt và uy tín khế ước tuyệt đối."},
            {"q_cn": "作者在文章结尾通过万里茶道与票号的故事得出什么深刻启示？", "options": ["古代物流基础设施落后根本无法开展跨国贸易", "稳固透明的制度信用是商业版图行稳致远的核心基石", "茶叶贸易的利润率远远高于现代金融服务业", "只有拥有庞大武装镖局的企业才能在商战中胜出"], "answer": "稳固透明的制度信用是商业版图行稳致远的核心基石", "explanation_vi": "Câu chốt khẳng định niềm tin thể chế mới là sức mạnh thực sự đưa thương mại vượt vạn dặm sơn khê."}
        ]
    },
]

# --- Embedded: part_hsk6_read_b.py ---
# HSK 6 Deep Reading Passages Part B: 16 passages (H6R-018 .. H6R-033)

HSK6_READ_B = [
    {
        "id": "H6R-018", "topic": "Kỹ thuật chế tác nhạc cụ tre",
        "title_cn": "会唱千年山歌的苗族芦笙",
        "passage": "在贵州苗岭山脉绵延起伏的村寨里，但凡遇上丰收庆典或迎宾盛会，最先响彻山谷的总是一阵清亮浑厚、宛如群鸟齐鸣的和声乐韵——那便是被视作苗族文化灵魂的传统簧管乐器“芦笙”。一把精良的传统芦笙通常由六根长短不一的苦竹管并排插入一根实木笙斗中制成，每根竹管底部嵌有一片薄如蝉翼的手工锻打响铜簧片，吹奏时无论吸气还是呼气皆可发声，既能奏出激昂奔放的欢庆舞曲，又能流淌出婉转缠绵的山间恋歌。令人惊叹的是，老一辈芦笙制作匠人从未依赖现代电子调音器，单凭一双被山风与乐音磨砺数十年的耳朵，用小刻刀轻轻刮削铜片厚薄，便能将六管音准校准得丝毫不差。在漫长没有文字记载的历史岁月里，芦笙的曲调不仅承载着娱乐消遣，更宛如一部口耳相传的“无字史诗”，记录着先民迁徙跋涉、开荒耕种与礼赞自然的集体记忆。近年来，面对老艺人年事渐高与年轻一代外出务工的现实挑战，当地不仅将芦笙制作与吹奏纳入中小学特色乡土课程，还建起了数字化非遗音库，并支持青年乐手把多声部芦笙交响搬上了国际音乐节舞台。古老的竹管与铜簧正跨越重重群山，向更辽阔的世界吹响生生不息的民族回音。",
        "questions": [
            {"q_cn": "传统苗族芦笙在发声结构上有什么独特之处？", "options": ["需要接通电池借助扬声器放大音量", "竹管底嵌手工铜簧片，吹气吸气皆可发声", "仅由一根极长的实心木管雕刻而成", "必须配合西洋钢琴伴奏才能发出声响"], "answer": "竹管底嵌手工铜簧片，吹气吸气皆可发声", "explanation_vi": "Đáy 6 ống trúc gắn lưỡi gà đồng rèn thủ công giúp thổi ra hay hít vào đều phát ra thanh âm."},
            {"q_cn": "老一辈芦笙匠人是如何精准校准六根竹管音准的？", "options": ["完全依赖进口高精度电子调音软件", "凭敏锐听觉用小刻刀细致刮削铜簧片厚薄校准", "把竹管全部截成完全相同的长度与粗细", "将整把芦笙浸泡在山泉水中等待自然变音"], "answer": "凭敏锐听觉用小刻刀细致刮削铜簧片厚薄校准", "explanation_vi": "Nghệ nhân không dùng máy chỉnh âm điện tử mà nghe bằng đôi tai dày dạn rồi dùng dao nhỏ gọt mỏng dày lưỡi đồng."},
            {"q_cn": "为什么作者称芦笙曲调在历史上宛如一部“无字史诗”？", "options": ["因为乐谱印在昂贵的丝绸上从不外借", "在缺乏文字的岁月中，它以乐音承载了先民迁徙与耕作的集体记忆", "因为吹奏芦笙时严禁配合任何歌词与舞蹈", "因为它只记录古代帝王将相的战争年代"], "answer": "在缺乏文字的岁月中，它以乐音承载了先民迁徙与耕作的集体记忆", "explanation_vi": "Giai điệu khèn bè lưu giữ ký ức tập thể về thiên di, khai hoang và ngợi ca thiên nhiên khi chưa có văn tự."},
            {"q_cn": "当地为了传承发展芦笙艺术采取了以下哪项组合举措？", "options": ["进校园开特色课、建数字音库并助力登上国际舞台", "禁止村民外出务工要求每人必须制作芦笙", "把竹管全部替换为塑料管以降低售价", "取消传统节庆表演只保留博物馆静态陈列"], "answer": "进校园开特色课、建数字音库并助力登上国际舞台", "explanation_vi": "Địa phương đưa vào trường học, số hóa kho âm thanh di sản và hỗ trợ nghệ sĩ trẻ biểu diễn ở liên hoan quốc tế."}
        ]
    },
    {
        "id": "H6R-019", "topic": "Kinh tế học về sự tối giản lựa chọn",
        "title_cn": "为何顶尖创意者偏爱减少日常琐碎决策",
        "passage": "许多观察者曾好奇地发现，不少工作负荷极重的科学家、建筑师与科技企业创始人，在日常穿着和早餐选择上竟然显得惊人地“单调”——衣柜里常年挂着十件同款素色衬衫，早餐几乎天天固定燕麦配黑咖啡。这绝非缺乏审美情趣，背后蕴含着神经经济学中一个极具实战价值的规律：决策疲劳。研究表明，人类大脑每天能够高质量运转的意志力与判断带宽并非取之不尽的蓄水池，而更像一块容量有限的电池。从早晨睁眼决定穿哪双袜子、午饭点哪家外卖、先回哪条群消息，到下午审批百万预算与权衡战略路线，无论事情大小，每一次权衡取舍都会消耗宝贵的认知电量。司法系统曾做过一项轰动学界的统计：同一批经验丰富的法官，在早晨精力饱满或午休刚结束时，对复杂案件审理得格外耐心细致；可到了临近饭点、连续处理了数十宗案卷之后，大脑便倾向于采取最省力的保守裁决。明白决策疲劳的运作逻辑，普通职场人同样能为自己减负：把穿衣、三餐、锻炼时间等高频低价值琐事固化为无需动脑的轻松惯例，把清晨最充沛的认知电量毫不吝啬地留给真正决定长期命运的深度思考与关键抉择。",
        "questions": [
            {"q_cn": "一些工作负荷极重的科学家和创始人日常衣食偏爱固定单一，真正原因是什么？", "options": ["他们完全不懂色彩搭配也不在意生活品质", "为了省下日常琐碎选择消耗的认知电量，对抗决策疲劳", "因为所在城市的服装店只出售素色衬衫", "医生出于健康原因禁止他们更换食谱"], "answer": "为了省下日常琐碎选择消耗的认知电量，对抗决策疲劳", "explanation_vi": "Cố định các việc nhỏ hằng ngày giúp tiết kiệm năng lượng nhận thức (chống mệt mỏi ra quyết định) cho việc lớn."},
            {"q_cn": "文中提到的司法系统统计结果说明了什么现象？", "options": ["法官在饥饿疲惫、连续决断后更倾向选择省力的保守裁决", "法官下午审理案件的准确度总是高于早晨", "所有复杂案件都应该留到下班前十分钟快速裁决", "法官个人的专业素养与作息精力毫无关系"], "answer": "法官在饥饿疲惫、连续决断后更倾向选择省力的保守裁决", "explanation_vi": "Sau khi xử lý liên tiếp nhiều hồ sơ gần giờ ăn, năng lượng cạn khiến não chọn phương án bảo thủ tốn ít sức nhất."},
            {"q_cn": "作者把人类每天的决策判断带宽比作什么？", "options": ["永不枯竭的山泉", "容量有限的电池", "无限扩容的硬盘", "坚不可摧的钢铁"], "answer": "容量有限的电池", "explanation_vi": "Đoạn văn ví năng lực phán đoán như cục pin dung lượng hữu hạn, mỗi quyết định lớn nhỏ đều tiêu hao năng lượng."},
            {"q_cn": "根据文章建议，普通职场人应如何科学分配每日认知精力？", "options": ["把所有重要战略决策推迟到深夜精力耗尽时处理", "将高频低价值琐事固化为惯例，把黄金精力留给核心抉择", "每天花两小时反复搭配不同风格的通勤服装", "拒绝在白天做任何决定把事务全交给同事代办"], "answer": "将高频低价值琐事固化为惯例，把黄金精力留给核心抉择", "explanation_vi": "Tạo thói quen tự động cho việc vặt tần suất cao để dồn nguồn năng lượng sáng suốt nhất vào quyết định trọng yếu."}
        ]
    },
    {
        "id": "H6R-020", "topic": "Khoa học bảo tồn san hô nhân tạo",
        "title_cn": "海底“种珊瑚”的蓝色守护者",
        "passage": "珊瑚礁虽然仅占全球海洋总面积不到千分之二，却庇护着超过四分之一的海洋鱼类与无脊椎生物，因而被海洋学家誉为“海底热带雨林”。然而近几十年来，随着海水异常升温引发的大规模白化事件，叠加近海污染与不当渔业活动，全球多处瑰丽的珊瑚礁生态系统急剧退化，昔日五彩斑斓的水下花园沦为惨白寂静的荒漠。面对危局，海南南海沿岸的一群海洋科研人员与潜水志愿者没有坐视不理，而是穿起沉重潜水装备潜入十余米深的海底，当起了特殊的“海底农夫”。他们在海底搭建起透光稳固的生态苗圃架，细心收集台风打断的野生珊瑚断枝，用环保专用固定夹逐一绑在苗床上细心培育，同时定期下潜刷除覆盖在珊瑚表面的竞争藻类。待珊瑚断枝在苗圃中茁壮长成健康株体后，团队再挑选水流与光照适宜的退化礁区，将其如移栽树苗般稳稳固定回天然海底礁盘。经过近十年的接力坚守，这片海域已累计“种下”数十万株人工培育珊瑚，成活率超过七成，原本绝迹多年的蝴蝶鱼、小丑鱼和海龟纷纷重返家园。每一株重新绽放的珊瑚都在无声诉说：人类固然曾给海洋留下创伤，但凭借科学智慧与持久善意，我们同样有能力成为蓝色星球最温柔的修复者。",
        "questions": [
            {"q_cn": "海洋学家为什么把珊瑚礁称作“海底热带雨林”？", "options": ["因为珊瑚礁全部生长在热带陆地的雨水池塘里", "面积占比极小却庇护着超过四分之一的海洋生物多样性", "珊瑚礁内部长满高大的热带阔叶乔木", "珊瑚礁每天能够向大气释放全球一半的降雨量"], "answer": "面积占比极小却庇护着超过四分之一的海洋生物多样性", "explanation_vi": "Dù chiếm chưa tới 0,2% diện tích đại dương, rạn san hô là mái nhà của hơn 25% loài sinh vật biển."},
            {"q_cn": "“海底农夫”培育珊瑚幼苗的原料主要从哪里获得？", "options": ["用化学塑料通过三维打印直接仿造", "潜入海底收集被台风自然打断的野生珊瑚断枝", "从其他国家的健康礁区强行切割大块活珊瑚", "在陆地淡水鱼缸里用普通植物种子催芽"], "answer": "潜入海底收集被台风自然打断的野生珊瑚断枝", "explanation_vi": "Họ lặn xuống thu gom các nhánh san hô hoang dã bị bão đánh gãy rồi buộc lên giàn ươm sinh thái."},
            {"q_cn": "在海底苗圃养护期间，潜水员需要定期完成哪项细致维护工作？", "options": ["向海水里大量投放化学除草剂", "定期潜下水刷除覆盖在珊瑚表面的竞争藻类", "把珊瑚苗圃搬上渔船放在甲板上晒太阳", "用渔网把靠近苗圃的所有小鱼全部赶走"], "answer": "定期潜下水刷除覆盖在珊瑚表面的竞争藻类", "explanation_vi": "Thợ lặn định kỳ xuống cọ sạch rong tảo cạnh tranh bám trên bề mặt san hô non."},
            {"q_cn": "近十年人工种植珊瑚取得了怎样的生态成效？", "options": ["虽然种下很多但成活率不到一成几乎全灭", "数十万株珊瑚成活超七成，吸引多种鱼类和海龟回归", "彻底阻止了全球海平面上升和海水升温", "人工珊瑚迅速取代了全部海底天然礁盘"], "answer": "数十万株珊瑚成活超七成，吸引多种鱼类和海龟回归", "explanation_vi": "Hàng trăm nghìn nhánh san hô trồng đạt tỷ lệ sống >70%, kéo cá bướm, cá hề và rùa biển quay trở lại."}
        ]
    },
    {
        "id": "H6R-021", "topic": "Trí tuệ học hỏi qua sai lầm trong hàng không",
        "title_cn": "为什么航空业成为全球最安全的交通体系",
        "passage": "如果把每亿公里旅客事故率拿来横向比较，现代民用航空是人类迄今为止打造的安全性最高的远途交通方式。许多人以为，航空业极低事故率全靠飞机引擎造得永不损坏、飞行员天生绝不犯错，可真正推动民航在过去半个世纪里将事故率压低数十倍的，其实是一种极具勇气的制度文化——“非惩罚性透明复盘机制”。在许多传统行业中，一旦发生操作失误，管理层往往习惯迅速追责处分个人，结果导致基层员工人人自危，遇到小隐患千方百计捂盖子隐瞒，直到多重隐患叠加酿成灾难。而民用航空界恰恰反其道而行之：每架客机都装有能耐受高温重压的黑匣子记录全部参数与通话，无论出现多微小的险情，独立调查组关注的焦点绝非“抓谁当替罪羊”，而是抽丝剥茧查明“仪表界面设计、检查清单顺序或机组沟通流程是否存在系统漏洞”，并迅速把血泪教训写成强制通告共享给全世界每一家航空公司。更值得称道的是，民航鼓励飞行员与机务人员主动匿名上报自身操作失误，只要不涉及故意违规，上报者一律免予处罚。把每一次险情都转化为全行业共同进化的宝贵疫苗，这种胸襟与机制，正是各行各业防范重大风险最值得借鉴的黄金法则。",
        "questions": [
            {"q_cn": "作者认为过去半个世纪民航安全性大幅跃升的最深层制度动力是什么？", "options": ["飞机所有机械零件如今已经永远不会磨损故障", "建立了公开透明、重在查系统漏洞而非盲目惩人的复盘文化", "航空公司只录用一辈子从未犯过小错的天才飞行员", "民航客机全部取消了人工驾驶完全交由地面遥控"], "answer": "建立了公开透明、重在查系统漏洞而非盲目惩人的复盘文化", "explanation_vi": "Cốt lõi là văn hóa mổ xẻ minh bạch phi trừng phạt, tập trung vá lỗ hổng hệ thống thay vì tìm người đổ lỗi."},
            {"q_cn": "在传统“重追责轻系统”的组织里，员工面对细小操作隐患时常会怎么做？", "options": ["第一时间高调公开向全行业分享教训", "因为害怕挨罚而极力隐瞒掩盖，直至隐患叠加酿灾", "主动要求停产整顿三个月全面更换设备", "立刻辞职离开该行业转行开飞机"], "answer": "因为害怕挨罚而极力隐瞒掩盖，直至隐患叠加酿灾", "explanation_vi": "Khi chỉ chăm chăm phạt cá nhân, nhân viên sợ hãi che giấu sai sót nhỏ cho tới khi tích tụ thành thảm họa."},
            {"q_cn": "民航匿名主动上报失误制度的一项关键保障条款是什么？", "options": ["只要不涉及故意违规，主动上报失误者一律免予处罚", "主动上报失误的飞行员必须扣发全年奖金", "失误报告只能在公司内部保密严禁同行知晓", "只有发生机毁人亡的大事故才允许提交报告"], "answer": "只要不涉及故意违规，主动上报失误者一律免予处罚", "explanation_vi": "Miễn là không cố tình vi phạm quy định, người tự giác báo cáo sai sót được miễn phạt để toàn ngành sớm rút kinh nghiệm."},
            {"q_cn": "文中把航空业复盘险情比作“全行业共同进化的宝贵疫苗”，意在说明：", "options": ["飞行员起飞前必须定期注射各种传染病疫苗", "公开共享险情教训能提前修补同类漏洞，让整个行业获得安全免疫力", "航空业每年都会定期人为制造小型故障测试乘客反应", "黑匣子外壳涂有能够杀灭病毒的特殊医疗材料"], "answer": "公开共享险情教训能提前修补同类漏洞，让整个行业获得安全免疫力", "explanation_vi": "Chia sẻ bài học sự cố toàn cầu giúp mọi hãng bay tự vá lỗi hệ thống giống như tiêm vắc-xin phòng ngừa tai nạn."}
        ]
    },
    {
        "id": "H6R-022", "topic": "Di sản văn hóa chợ nổi và kiến trúc sông nước",
        "title_cn": "枕河而居：江南古镇的治水智慧",
        "passage": "提起江南水乡古镇，大多数游客脑海里浮现的都是小桥流水、乌篷摇橹与白墙黛瓦的诗意画卷。然而，当我们剥开这份浪漫滤镜，用城市规划与水利工程的眼光重新审视周庄、同里与乌镇时，便会惊叹于古代先民“顺水势、借水力”的惊人营城智慧。太湖流域地势低平、河网密布，历史上极易发生汛期洪涝。古人既没有把河流填平造地，也没有修筑高墙把水系生硬挡在城外，而是顺应天然水脉开凿出“井”字形或“丰”字形纵横交错的街河格局，让每一条河道都成为城市的天然蓄水库与物流高速路。走近临水而建的老宅，你会发现许多奇妙细节：房屋地基普遍抬高并用耐水青条石砌筑防潮层，门口紧贴水面修建石砌河埠头，既方便晨起汲水淘米，又能停靠运粮货船；纵横街巷的青石板下还暗藏着坡度精准的排水明沟暗渠，大雨倾盆时雨水顺着屋檐滴入天井，再经暗沟迅速排入外河，绝不积水成灾。更妙的是，四通八达的水网在盛夏还能带走热量，配合穿堂风形成天然微气候空调。原来，令今人陶醉不已的水乡诗意，从来不是刻意雕琢的景观装饰，而是数百年实用治水智慧沉淀出的自然结晶。",
        "questions": [
            {"q_cn": "面对太湖流域地势低平易涝的自然条件，江南古镇先民采取了怎样的建城方略？", "options": ["把所有天然河塘全部填平抬高地面造城", "顺应水脉开凿纵横河网，兼顾行洪蓄水与水路运输", "在城镇四周筑起三十米高的钢铁防水大坝", "放弃在平原定居全部搬迁到高山顶峰建房"], "answer": "顺应水脉开凿纵横河网，兼顾行洪蓄水与水路运输", "explanation_vi": "Cổ nhân không lấp sông mà đào mạng kênh hình chữ 井/丰 theo mạch nước tự nhiên để vừa thoát lũ tích nước vừa vận chuyển."},
            {"q_cn": "关于江南水乡临水老宅的实用建筑细节，文章没有提到哪一项？", "options": ["用耐水青条石抬高砌筑防潮地基", "紧贴水面修建兼具汲水与停船功能的石河埠头", "在青石板街巷下埋设精准坡度的排水暗渠", "在屋顶安装大型太阳能热水器与风力发电机"], "answer": "在屋顶安装大型太阳能热水器与风力发电机", "explanation_vi": "Bài không hề nhắc đến năng lượng mặt trời hay điện gió trên mái nhà cổ; cả 3 chi tiết kiến trúc xưa đều có trong bài."},
            {"q_cn": "发达的水网在炎热夏季还为江南古镇带来了什么额外生态益处？", "options": ["配合穿堂风带走暑热，形成凉爽的天然微气候", "彻底杜绝了蚊虫在夏季的繁殖生长", "让河水温度在盛夏自动降到零度结冰", "把古镇每年的降雨量减少了一半以上"], "answer": "配合穿堂风带走暑热，形成凉爽的天然微气候", "explanation_vi": "Mạng lưới sông rạch kết hợp gió lùa giúp tản nhiệt, tạo hệ thống điều hòa vi khí hậu tự nhiên mùa hè."},
            {"q_cn": "作者在文章结尾想传达的核心建筑美学观点是：", "options": ["江南古镇的美纯粹是为了迎合现代游客拍照而刻意打造的", "最动人的传统风貌诗意往往源自实用生存智慧的长期沉淀", "现代城市应该彻底放弃公路改回全部使用木船出行", "青石板路面因为造价太高已经没有任何研究价值"], "answer": "最动人的传统风貌诗意往往源自实用生存智慧的长期沉淀", "explanation_vi": "Vẻ đẹp thơ mộng của cổ trấn không phải trang trí giả tạo mà là kết tinh tự nhiên của hàng trăm năm trí tuệ trị thủy thực dụng."}
        ]
    },
    {
        "id": "H6R-023", "topic": "Tâm lý học về hiệu ứng IKEA",
        "title_cn": "为什么自己亲手组装的书架格外顺眼",
        "passage": "逛家居商场时，人们经常能看到一个耐人寻味的现象：同样一款造型简洁的木质书架，商家如果卖的是成品，顾客可能挑三拣四嫌定价太高；可如果装进扁平纸箱、附上一份图纸和一把小扳手，让顾客运回家满头大汗地自己拧螺丝拼装两小时，装好之后尽管边角可能还略微有点歪斜，主人却往往爱不释手，甚至觉得它比展厅里的成品还要结实好看。哈佛商学院行为学者通过一系列折纸、拼积木与组装收纳盒的对照实验证实了这一普遍心理现象，并形象地将其命名为“宜家效应”——只要人们在某件物品的创造或完成过程中投入了真实的个人劳动，大脑就会不自觉地给这件作品赋予远超其客观市场价值的额外情感溢价。有趣的是，这种效应存在一个微妙边界：如果组装过程过于晦涩繁琐、导致参与者最终失败，或者拼好后立刻被要求拆掉重来，那份珍爱之情便会瞬间荡然无存；唯有体验到“适度挑战且成功完成”的掌控感，劳动投入才会转化为强烈的价值认同。这一规律在教育、企业管理与产品设计中极具启发意义：与其替孩子包办一切或给团队直接下发僵化指令，不如留出恰到好处的共创参与空间，让每个人亲手拧上属于自己的那几颗螺丝，凝聚力与成就感自会油然而生。",
        "questions": [
            {"q_cn": "文中提到的“宜家效应”核心含义是指什么？", "options": ["扁平纸箱包装的家具运输成本比成品家具更低", "人们会因亲身投入劳动完成某物而对其赋予更高的主观价值", "木质家具只要价格足够便宜就能吸引大批顾客抢购", "所有消费者都天生擅长看懂复杂的英文装配图纸"], "answer": "人们会因亲身投入劳动完成某物而对其赋予更高的主观价值", "explanation_vi": "Hiệu ứng IKEA chỉ việc con người tự đánh giá cao và yêu quý vượt mức vật phẩm do chính tay mình bỏ công sức hoàn thiện."},
            {"q_cn": "根据实验发现，“宜家效应”得以成立必须满足什么关键前提？", "options": ["组装工具必须是纯金打造的昂贵专业设备", "参与者需经历适度挑战并最终成功完成获得掌控感", "组装时间必须超过十个小时且越痛苦越有效", "物品拼装完成后必须立刻拆散重新再拼一遍"], "answer": "参与者需经历适度挑战并最终成功完成获得掌控感", "explanation_vi": "Nếu quá khó gây thất bại hoặc lắp xong bị tháo bỏ ngay, hiệu ứng sẽ biến mất; cần có thử thách vừa phải và thành công trọn vẹn."},
            {"q_cn": "“宜家效应”对团队管理者有哪些直接启示？", "options": ["让员工自己动手组装办公室的所有电脑和桌椅", "在制定项目方案时预留团队共创参与空间以增强认同感", "给团队直接下发精确到每句话的僵化执行指令", "故意给下属布置根本不可能完成的超难任务"], "answer": "在制定项目方案时预留团队共创参与空间以增强认同感", "explanation_vi": "Thay vì áp đặt mệnh lệnh cứng nhắc, lãnh đạo nên chừa không gian đồng sáng tạo để thành viên tự tay đóng góp và gắn bó."},
            {"q_cn": "文中“让每个人亲手拧上属于自己的那几颗螺丝”在语境中比喻什么？", "options": ["要求所有团队成员都必须掌握基础机械维修手艺", "让参与者真正融入共创环节并留下个人贡献印记", "把团队工作拆解成枯燥重复的工厂流水线操作", "提醒大家平时定期检查办公家具的螺丝是否松动"], "answer": "让参与者真正融入共创环节并留下个人贡献印记", "explanation_vi": "Hình ảnh ẩn dụ chỉ việc để mỗi người có cơ hội tham gia đóng góp thực chất vào thành quả chung."}
        ]
    },
    {
        "id": "H6R-024", "topic": "Khoa học về độ mặn và vòng tuần hoàn biển",
        "title_cn": "深海“大传送带”如何调节全球气候",
        "passage": "提起影响全球气候的幕后推手，人们最常想到的是大气环流与二氧化碳排放，却很少意识到在幽暗广袤的大洋深处，正昼夜不息地奔涌着一条水量相当于全球所有河流总和数十倍的巨型洋流系统——海洋学界称之为“温盐环流”，形象地说便是地球的“全球热量大传送带”。驱动这条海底巨龙持续运转的引擎，是海水温度与盐度微小差异所引发的密度变化。在阳光炽热的赤道与低纬度海区，温暖的表层海水一路向北流向北大西洋高纬度海域，沿途向欧洲西北部大气源源不断释放巨额热量，这也是为何纬度与加拿大寒区相当的伦敦与挪威沿海冬季依然温和少冰的重要原因。当这股暖流抵达格陵兰岛附近寒冷海域时，表层海水剧烈降温，加之海水结冰时析出盐分使周围海水盐度骤升，又冷又咸的高密度海水便像重石般垂直沉入数千米深的漆黑海底，沿着大西洋底一路南下，途经印度洋与太平洋缓缓回升变暖，历经长达约一千年的漫长旅途最终重返出发海域。然而最新海洋监测向人类发出了不容忽视的预警：随着北极格陵兰冰盖加速融化，巨量低密度淡水不断涌入北大西洋表层，正在稀释海水盐度、削弱高纬海水的下沉动力。一旦这条维系地球能量平衡的深海传送带明显减速，欧亚与北美或将面临更加极端剧烈的冷暖震荡。读懂深海的隐秘脉搏，让我们更加清醒地意识到：地球生态牵一发而动全身，气候减排刻不容缓。",
        "questions": [
            {"q_cn": "驱动全球海洋“温盐环流”持续运转的核心物理动力是什么？", "options": ["海底火山频繁喷发产生的巨大推力", "海水温度与盐度差异引起的密度变化与沉浮运动", "全球所有河流汇入大海时形成的冲击水流", "远洋巨型货轮螺旋桨昼夜不停搅动海水"], "answer": "海水温度与盐度差异引起的密度变化与沉浮运动", "explanation_vi": "Động cơ vận hành hải lưu nhiệt muối (thermohaline circulation) là sự khác biệt mật độ do nhiệt độ và độ mặn nước biển."},
            {"q_cn": "为什么纬度与加拿大寒区相近的欧洲西北部冬季却相对温和？", "options": ["因为欧洲西北部地底下蕴藏着丰富的天然温泉", "低纬流向北大西洋的温暖表层洋流沿途释放了大量热量", "欧洲西北部全年几乎没有任何冬季寒流经过", "格陵兰岛高耸的山脉彻底挡住了来自北极的冷空气"], "answer": "低纬流向北大西洋的温暖表层洋流沿途释放了大量热量", "explanation_vi": "Dòng hải lưu ấm từ xích đạo chảy lên Bắc Đại Tây Dương tỏa nhiệt sưởi ấm khí quyển Tây Bắc Âu."},
            {"q_cn": "格陵兰冰盖加速融化为什么可能威胁“深海传送带”的稳定运转？", "options": ["大量淡水涌入稀释表层盐度，削弱了冷咸海水的下沉动力", "融化的冰块会直接把北大西洋航道彻底堵死", "冰盖融化会导致赤道海域水温瞬间降至冰点", "淡水流入会使海洋鱼类全部游往南极海域"], "answer": "大量淡水涌入稀释表层盐度，削弱了冷咸海水的下沉动力", "explanation_vi": "Lượng nước ngọt khổng lồ làm loãng độ mặn nước biển Bắc Đại Tây Dương, làm yếu động lực chìm xuống đáy sâu."},
            {"q_cn": "这篇科普文章结尾最想向公众传递的警示是：", "options": ["人类应该停止在北大西洋开展一切科学观测活动", "地球气候系统环环相扣牵一发而动全身，节能减排刻不容缓", "海洋环流周期长达一千年所以完全不必担心短期变化", "只要欧洲冬季变冷就能自动解决全球变暖难题"], "answer": "地球气候系统环环相扣牵一发而动全身，节能减排刻不容缓", "explanation_vi": "Hệ sinh thái khí hậu toàn cầu liên kết chặt chẽ, một mắt xích biến đổi sẽ tác động dây chuyền nên cắt giảm phát thải hết sức cấp bách."}
        ]
    },
    {
        "id": "H6R-025", "topic": "Lịch sử bản đồ ẩm thực gia vị thế giới",
        "title_cn": "小小辣椒如何重塑中国人的味觉版图",
        "passage": "在今天提起中国美食，热辣滚烫的四川火锅、鲜辣开胃的湖南剁椒鱼头、红油飘香的陕西油泼面早已享誉全球，以至于不少年轻人误以为中国人自汉唐起便嗜辣如命。可翻检严谨的农史与地方志典籍却会发现一个颠覆常识的事实：辣椒其实是个不折不扣的“外来移民”，直到明朝末年才经由海上丝绸之路从遥远的美洲辗转传入浙江沿海。最初的半个多世纪里，文人雅士只在庭院花盆里种几株“番椒”欣赏其艳红小果，压根无人敢将其端上餐桌。真正让辣椒在中华大地掀起味觉革命的，是清代康熙至乾隆年间物资匮乏、盐价高昂的贵州、湖南与四川山地百姓。在食盐稀缺的深山里，一勺辛辣刺激的辣椒既能瞬间赋予清淡杂粮充沛风味，实现“以辣代盐”的生存智慧，又恰好契合西南盆地潮湿多雾气候下驱寒祛湿的养生需求。短短两三百年间，这种易于种植、产量高且适应贫瘠山坡的作物迅速沿着长江水系与移民迁徙路线开枝散叶，与本土花椒、豆瓣酱和发酵技艺深度碰撞，孕育出麻辣、酸辣、糟辣、煳辣等数十种层次丰富的复合辣味。一颗小小的美洲果实，就这样在中国人的灶台与烟火气中完成了华丽本土化，成为中华饮食开放包容、海纳百川的绝佳见证。",
        "questions": [
            {"q_cn": "关于辣椒传入中国的历史事实，下列哪项与原文完全相符？", "options": ["早在汉唐时期辣椒就已经是四川火锅的核心调料", "明朝末年经海路自美洲传入，最初数十年仅作观赏植物", "辣椒原产于贵州深山后经丝绸之路传往欧洲美洲", "清代乾隆皇帝下令严禁普通百姓在农田种植辣椒"], "answer": "明朝末年经海路自美洲传入，最初数十年仅作观赏植物", "explanation_vi": "Ớt có nguồn gốc châu Mỹ, cuối đời Minh mới theo đường biển vào Chiết Giang và nửa thế kỷ đầu chỉ trồng làm cảnh."},
            {"q_cn": "清代西南山区百姓率先将辣椒大规模引入日常饮食的两大现实动因是什么？", "options": ["当时盐价高昂借辣椒佐味，同时顺应潮湿气候驱寒祛湿", "当地盛产丰富海盐且气候常年极其干热少雨", "贵族阶层热衷攀比高价进口香料带动民间模仿", "辣椒生长周期长达十年被视为极其稀有的补品"], "answer": "当时盐价高昂借辣椒佐味，同时顺应潮湿气候驱寒祛湿", "explanation_vi": "Vùng núi Quý Châu, Hồ Nam, Tứ Xuyên xưa khan hiếm muối nên dùng ớt tạo vị thay muối và hợp khí hậu ẩm ướt cần trừ hàn."},
            {"q_cn": "辣椒传入西南地区后为何能演化出“麻辣、酸辣、糟辣”等丰富味型？", "options": ["中国厨师将辣椒与本土花椒、豆瓣酱及发酵工艺深度融合", "美洲原产辣椒本身就天然长出花椒和豆瓣的味道", "现代食品化工厂向天然辣椒中加入了人工香精", "因为西南地区土壤盐碱化改变了辣椒基因"], "answer": "中国厨师将辣椒与本土花椒、豆瓣酱及发酵工艺深度融合", "explanation_vi": "Sự kết hợp sáng tạo giữa ớt với hoa tiêu, tương đậu và kỹ nghệ lên men bản địa tạo ra hàng chục tầng vị cay độc đáo."},
            {"q_cn": "作者借辣椒在中国餐桌上的“本土化”历程旨在赞美中华饮食文化的什么特质？", "options": ["墨守成规绝不接纳外来食材", "开放包容、善于融会贯通并再创造的生命力", "只偏爱重油重辣忽视清淡原味", "过度依赖进口农作物缺乏本土物产"], "answer": "开放包容、善于融会贯通并再创造的生命力", "explanation_vi": "Câu kết ca ngợi tinh thần cởi mở bao dung, tiếp nhận và sáng tạo bản địa hóa đầy sức sống của ẩm thực Trung Hoa."}
        ]
    },
    {
        "id": "H6R-026", "topic": "Tương lai y học cá thể hóa và hệ vi sinh đường ruột",
        "title_cn": "藏在肠道里的“第二大脑”",
        "passage": "过去一提到胃肠道，人们脑海里想到的不过是一条负责切碎食物、吸收营养和排出残渣的机械消化管道。然而近二十年来，随着高通量基因测序技术的突飞猛进，生命科学界把目光投向寄居在人体肠道内的数十万亿个细菌、真菌与病毒，惊讶地揭开了一个令人震撼的微观宇宙——肠道菌群。这些微小生灵的总细胞数甚至不亚于人体自身细胞，它们绝不是白吃白住的“房客”，而是与宿主深度协同进化的“健康合伙人”。研究证实，肠道菌群不仅负责合成人体必需的部分维生素并训练超过七成的免疫细胞识别敌我，还通过纵横交错的迷走神经、免疫信号与代谢产物，与遥远的大脑进行着全天候双向对话，科学家因此亲切地将肠道神经与菌群系统称为人体的“第二大脑”。更加出人意料的是，人体超过九成的血清素——一种直接调节愉悦感与睡眠节律的关键神经递质——竟然是在肠道中合成的。当长期高糖高脂饮食、滥用抗生素或剧烈熬夜导致肠道菌群失衡时，人不仅容易出现腹胀与代谢紊乱，焦虑与情绪低落的风险也会同步上升。好在肠道菌群拥有极强的可塑性：多摄入富含膳食纤维的全谷物、豆类与多彩蔬果，适量食用酸奶、泡菜等天然发酵食品，并保持规律运动，就能在短短数周内让有益菌群重新欣欣向荣。照顾好肠胃，其实也是在温柔滋养自己的大脑与情绪。",
        "questions": [
            {"q_cn": "科学家为什么将人体肠道系统形象地称为“第二大脑”？", "options": ["因为肠道和大脑的外形重量完全一模一样", "肠道神经与菌群能通过迷走神经及代谢物与大脑双向对话并参与调节情绪", "人类思考复杂数学题时主要依靠肠道细胞运算", "大脑受伤后肠道可以完全替代大脑控制四肢行走"], "answer": "肠道神经与菌群能通过迷走神经及代谢物与大脑双向对话并参与调节情绪", "explanation_vi": "Hệ thần kinh và vi sinh đường ruột liên lạc hai chiều liên tục với não qua dây thần kinh phế vị và chất chuyển hóa, ảnh hưởng trực tiếp tâm trạng."},
            {"q_cn": "文中提到的关键神经递质“血清素”具有什么惊人特点？", "options": ["全部由人体肺部呼吸空气直接产生", "人体超过九成的血清素是在肠道中合成的", "只在剧烈发怒和高度紧张时才会大量分泌", "只能依靠每天服用昂贵进口胶囊才能获取"], "answer": "人体超过九成的血清素是在肠道中合成的", "explanation_vi": "Hơn 90% serotonin — chất dẫn truyền điều hòa cảm giác vui vẻ và giấc ngủ — được tổng hợp tại đường ruột."},
            {"q_cn": "哪些不良现代生活习惯容易破坏肠道菌群的生态平衡？", "options": ["规律运动与食用富含膳食纤维的全谷物", "长期高糖高脂饮食、滥用抗生素与剧烈熬夜", "适量食用酸奶和天然发酵泡菜", "多吃颜色丰富的新鲜时令蔬菜与豆类"], "answer": "长期高糖高脂饮食、滥用抗生素与剧烈熬夜", "explanation_vi": "Chế độ nhiều đường béo, lạm dụng kháng sinh và thức khuya làm rối loạn cân bằng hệ vi sinh đường ruột."},
            {"q_cn": "这篇文章为读者日常养护“第二大脑”给出了什么务实建议？", "options": ["每周进行一次彻底清空肠道的极端断食", "均衡摄入膳食纤维、天然发酵食品并坚持规律运动", "每天服用广谱抗生素消灭肠道内全部细菌", "完全戒断所有碳水化合物与植物纤维"], "answer": "均衡摄入膳食纤维、天然发酵食品并坚持规律运动", "explanation_vi": "Hệ vi sinh có tính mềm dẻo cao, ăn ngũ cốc nguyên hạt, rau đậu, thực phẩm lên men tự nhiên và vận động đều đặn giúp phục hồi nhanh."}
        ]
    },
    {
        "id": "H6R-027", "topic": "Kinh tế học về hiệu ứng thương hiệu di sản",
        "title_cn": "百年老字号如何跨过“中年危机”",
        "passage": "漫步在全国各大历史商业街区，许多创立于百余年前、牌匾金光闪闪的老字号商铺曾是一代又一代人心目中品质与乡愁的代名词。然而进入消费渠道高度碎片化、年轻世代成为购买主力的今天，不少声名赫赫的老字号却遭遇了尴尬的“中年危机”：有的倚老卖老、几十年抱着一款高糖高油的老配方一成不变，被注重轻盈健康的九零后和零零后嫌弃过于甜腻老气；有的则盲目追逐短期流量，随意把金字招牌授权给贴牌代工厂，导致产品品控滑坡、透支了几代人积攒的口碑。与之形成鲜明对比的是，一批头脑清醒的老字号正凭借“守正不守旧、尊古不复古”的务实转型成功破圈。比如某百年中药老铺保留了古法炮制的严苛品控内核，同时敏锐洞察都市青年熬夜护肝与轻养生的痛点，跨界推出低糖草本气泡水与便携枸杞拿铁，瞬间成为社交平台热议爆款；某老牌糕点厂则将传统重油月饼改良为迷你低糖茶味礼盒，并联合博物馆打造东方美学包装。商海沉浮百年无情，历史厚度既可以是品牌最坚实的护城河，也可能沦为拖累步履的沉重包袱——真正决定老字号能否再续百年的，归根结底在于它能否永远真诚倾听这一代年轻消费者的真实生活需求。",
        "questions": [
            {"q_cn": "当前部分老字号陷入“中年危机”的两大典型误区是什么？", "options": ["定价过低缺乏利润以及门店数量扩张过快", "固步自封拒绝改良老配方，或盲目授权贴牌导致品控滑坡", "投入过多资金做研发导致没有钱做广告", "只面向年轻消费者销售彻底忽略了老年老顾客"], "answer": "固步自封拒绝改良老配方，或盲目授权贴牌导致品控滑坡", "explanation_vi": "Hai sai lầm là bảo thủ giữ nguyên công thức cũ quá ngọt béo hoặc bán thương hiệu cho xưởng gia công làm tụt chất lượng."},
            {"q_cn": "文中提到的百年中药老铺是如何成功吸引年轻消费者的？", "options": ["把所有传统中药材全部降价九成亏本甩卖", "坚守严苛品控内核，顺应轻养生需求推出低糖草本饮品与拿铁", "彻底放弃中药业务转型开发手机网络游戏", "在包装上印满晦涩难懂的古代医书原文"], "answer": "坚守严苛品控内核，顺应轻养生需求推出低糖草本饮品与拿铁", "explanation_vi": "Giữ lõi kiểm soát chất lượng cổ truyền nhưng nắm bắt nhu cầu dưỡng sinh nhẹ của giới trẻ bằng nước thảo mộc ít đường và latte kỷ tử."},
            {"q_cn": "作者为什么说“历史厚度既可以是护城河，也可能沦为沉重包袱”？", "options": ["因为百年老店的木质招牌重量太大容易压塌屋檐", "善用口碑信誉并持续创新就能形成优势，反之固守陈规就会被时代抛弃", "历史超过一百年的企业按照规定必须缴纳双倍税费", "年轻消费者天生讨厌所有拥有悠久历史的文化品牌"], "answer": "善用口碑信誉并持续创新就能形成优势，反之固守陈规就会被时代抛弃", "explanation_vi": "Bề dày lịch sử chỉ là hào bảo vệ khi kết hợp đổi mới, còn nếu ỷ lại bảo thủ sẽ trở thành gánh nặng kìm chân."},
            {"q_cn": "这篇商业评论最核心的结论是什么？", "options": ["百年老字号应当彻底抛弃传统手艺全盘西化", "坚守品质初心并真诚回应新一代消费需求是老字号长青之道", "只要换上漂亮的博物馆联名包装就无需关心食品口感", "老字号天生只适合在旅游景区向老年游客兜售纪念品"], "answer": "坚守品质初心并真诚回应新一代消费需求是老字号长青之道", "explanation_vi": "Chìa khóa trường tồn nằm ở nguyên tắc 'giữ cốt lõi chất lượng nhưng không bảo thủ' và lắng nghe nhu cầu thật của thế hệ mới."}
        ]
    },
    {
        "id": "H6R-028", "topic": "Khoa học khí tượng và trí tuệ nhân tạo",
        "title_cn": "AI气象大模型如何改写天气预报",
        "passage": "数十年来，人类预测未来晴雨风雪的黄金标准一直是“数值天气预报”：科学家将大气流体与热力学方程编入程序，依托耗电惊人的超级计算机迭代运算数小时，方能生成未来七到十天的气象推演。这套经典体系凝聚无数物理学家心血，却长期受制于高昂算力消耗与复杂微小湍流难以完全方程化的瓶颈。近两年，气象科学迎来历史性分水岭——深度学习AI气象大模型横空出世。与传统模型逐层求解方程截然不同，AI大模型直接吞吐过去四十余年全球卫星、雷达与地面实测再分析数据，自主习得大气演变、台风生成与寒潮南下的非线性规律。实测表现令国际气象学界震撼：在台风路径、气压场与中短期气温预报上，新一代AI模型不仅准确率追平甚至超越顶级传统数值中心，而且过去需超级计算机满载运算数小时的全球预报任务，如今在单张商用显卡上几十秒即可闪电完成，能耗骤降上万倍。当然，严谨学者并未宣称AI将彻底取代物理科学：面对百年一遇、史无前例的极端气候新场景，纯数据驱动的AI仍可能出现外推偏差。未来最令人期待的方向，是将物理守恒定律嵌入神经网络的“物理—AI融合预报”，让防灾减灾跑得更早、更准、更稳。",
        "questions": [
            {"q_cn": "传统的“数值天气预报”面临哪两大现实瓶颈？", "options": ["缺乏卫星与地面气象站提供的观测数据", "超级计算机算力能耗巨大，且复杂微小湍流难完全方程化", "只能预测过去的历史天气无法推演未来走势", "受法律限制每天最多只能发布一次天气预报"], "answer": "超级计算机算力能耗巨大，且复杂微小湍流难完全方程化", "explanation_vi": "Mô hình vật lý truyền thống ngốn siêu máy tính hàng giờ và khó lập phương trình đầy đủ cho các dòng nhiễu loạn phức tạp."},
            {"q_cn": "与传统数值模型相比，新一代AI气象大模型在运算效率上取得了怎样的突破？", "options": ["需要比传统超级计算机多消耗十倍的电力", "在单张商用显卡上几十秒即可完成全球预报，能耗骤降万倍", "必须依靠全球一万名气象专家同时手工计算", "运算速度虽然略慢但完全不需要任何历史数据"], "answer": "在单张商用显卡上几十秒即可完成全球预报，能耗骤降万倍", "explanation_vi": "Tác vụ dự báo toàn cầu trước tốn siêu máy tính nhiều giờ nay chạy trên 1 card đồ họa trong vài chục giây, tiết kiệm năng lượng hàng vạn lần."},
            {"q_cn": "严谨的气象学家认为纯数据驱动的AI模型目前存在什么明显短板？", "options": ["完全无法预测普通台风的移动路径", "遇到历史上从未出现过的百年一遇极端新场景易生外推偏差", "只能预测温度变化无法预测气压与风速", "训练完成后不到一周就会彻底忘记所有规律"], "answer": "遇到历史上从未出现过的百年一遇极端新场景易生外推偏差", "explanation_vi": "Vì học từ dữ liệu quá khứ, AI thuần dữ liệu dễ bị lệch khi gặp hiện tượng cực đoan trăm năm chưa từng có tiền lệ."},
            {"q_cn": "文章指出的未来气象预报最理想的发展方向是什么？", "options": ["彻底淘汰超级计算机与物理大气科学学科", "将严谨物理守恒定律嵌入AI神经网络的“物理—AI融合预报”", "回归古代单纯依靠观察云彩形状和动物行为预测天气", "取消中短期天气预报只做百年尺度的气候推测"], "answer": "将严谨物理守恒定律嵌入AI神经网络的“物理—AI融合预报”", "explanation_vi": "Hướng đi tối ưu là kết hợp định luật bảo toàn vật lý với mạng nơ-ron AI để dự báo vừa nhanh vừa chính xác trước thiên tai."}
        ]
    },
    {
        "id": "H6R-029", "topic": "Lịch sử nghệ thuật bản khắc gỗ Tết",
        "title_cn": "套色木版年画里的祈福美学",
        "passage": "在尚未出现现代彩色胶印机与电子屏幕的数百年里，每逢腊月年关，天津杨柳青、苏州桃花坞、山东潍坊杨家埠与四川绵竹的乡间作坊便彻夜灯火通明，浓郁的松烟墨与矿物颜料香气弥漫街头——匠人们正加班加点赶印寄托着百姓美好期盼的传统木版年画。一幅色彩斑斓、线条飘逸的套色年画绝非一挥而就，而是凝聚了画师、刻工与印工三道匠心的精妙协奏：先由画师在薄纸上勾勒寓意吉祥的门神、胖娃娃抱鲤鱼或丰收农耕图稿；随后交由技艺高超的刻工反贴在质地细密的梨木板上，运刀如笔雕出精细如发丝的墨线主版以及红、黄、蓝、绿等七八块分色套版；最后由印工逐版蘸色套印，每叠印一色都须精准对准毫厘不差，稍有偏移便成废品。更耐人寻味的是，传统年画不仅是装点农家土墙的节庆装饰，更是古代基层百姓鲜活的“生活教科书”与视觉百科——戏曲典故、忠孝节义、二十四节气农谚乃至市井风俗，皆借由夸张饱满的构图与谐音象征代代相传，如以“蝙蝠”喻“福”、以“莲花鲤鱼”喻“连年有余”。今天，随着印刷工业迭代，贴传统年画的家庭虽大为减少，但年轻设计师正把年画大胆明快的视觉语言转化为潮玩手办、地铁壁画与动态数字贺卡，让这份流淌在华夏血脉里的喜庆美学在新时代继续温暖人心。",
        "questions": [
            {"q_cn": "传统套色木版年画的诞生需要哪三类匠人的精密配合？", "options": ["木匠、铁匠与泥瓦匠", "画师绘稿、刻工雕分色木板与印工逐色精准套印", "诗人题诗、商人定价与船夫运送", "染工织布、裁缝缝边与装裱师装框"], "answer": "画师绘稿、刻工雕分色木板与印工逐色精准套印", "explanation_vi": "Quy trình kết hợp ba công đoạn: họa sĩ vẽ phác, thợ khắc bản nét và các bản màu gỗ lê, thợ in chồng từng màu chuẩn xác từng ly."},
            {"q_cn": "为什么作者称传统年画在古代堪称百姓的“生活教科书”？", "options": ["因为古代官府强制要求私塾用年画替代四书五经", "它借生动画面与谐音象征承载了戏曲典故、农谚与伦理民俗", "每张年画背面都密密麻麻印着算术乘法口诀", "只有考中科举的秀才才有资格在家门口张贴年画"], "answer": "它借生动画面与谐音象征承载了戏曲典故、农谚与伦理民俗", "explanation_vi": "Tranh Tết truyền tải điển tích tuồng chèo, đạo lý, nông lịch 24 tiết khí và tục ngữ qua hình ảnh hài âm (dơi = phúc, sen cá = dư dả)."},
            {"q_cn": "套色年画印制环节中哪一步最考验印工的精湛手艺？", "options": ["把梨木板劈成柴火烘干潮湿的纸张", "逐一叠印多块分色木板时必须精准对位毫厘不差", "用现代电脑打印机自动校准屏幕色差", "把颜料全部混在一个大桶里一次性涂满整张纸"], "answer": "逐一叠印多块分色木板时必须精准对位毫厘不差", "explanation_vi": "Khi in chồng lần lượt 7–8 bản màu khác nhau, chỉ cần lệch chút xíu là hỏng toàn bộ bức tranh."},
            {"q_cn": "在当代社会，年轻设计师是如何让古老木版年画重焕活力的？", "options": ["将其明快视觉语言转化为潮玩、地铁壁画与数字贺卡", "要求所有新建高楼必须在每扇防盗门上粘贴纸质年画", "完全抛弃吉祥寓意改画冰冷的几何抽象线条", "把所有年画老作坊拆除改建为大型现代印刷厂"], "answer": "将其明快视觉语言转化为潮玩、地铁壁画与数字贺卡", "explanation_vi": "Chuyển hóa ngôn ngữ thị giác rực rỡ của tranh Tết sang đồ chơi nghệ thuật, tranh tường tàu điện và thiệp số động."}
        ]
    },
    {
        "id": "H6R-030", "topic": "Khoa học về sự thích nghi của thực vật sa mạc",
        "title_cn": "荒漠植物令人称奇的“生存经济学”",
        "passage": "置身年降水量不足五十毫米、夏季地表温度堪比铁板的极端荒漠，常人往往觉得除了漫天黄沙便只剩死寂。然而植物生态学家俯身细察却惊叹不已：能在如此严酷绝境中世代繁衍的荒漠植物，个个都是把水分预算精打细算到极致的“生存经济学家”。为了解决“既要吸收二氧化碳进行光合作用，又要竭力防止珍贵水分从叶片蒸腾流失”这一致命矛盾，不同荒漠植物演化出了各具奇招的节能方案。仙人掌干脆将宽大叶片彻底退化为锐利针刺，把光合重任交给表面覆满厚厚蜡质的肥厚肉质茎，并且打破常规植物白天打开气孔的习惯——它们选择在凉爽湿润的深夜悄然开启气孔吸收并储存二氧化碳，到了酷热正午紧闭气孔，仅靠夜间囤好的原料在光照下合成养分，将水分损耗压低至普通植物的十分之一。而生活在西北戈壁的梭梭树与胡杨则采取“深挖广储”路线：地面上看似只有一人多高的矮小灌木，地下根系却能惊人地向下扎进十余米深的潜水面，堪称大自然自带的深井抽水机。还有一类聪明的短命植物干脆选择“时间躲避”：平时以休眠种子形态静静潜伏沙下数年，一旦一场罕见春雨润湿沙土，便在短短三四周内闪电完成发芽、开花、授粉与结籽全部生命周期，赶在酷暑回归前将希望再次封存进种子。生命在绝境中迸发出的极简高效智慧，永远令人肃然起敬。",
        "questions": [
            {"q_cn": "仙人掌为了极大减少水分蒸发，在气孔开合时间上采取了什么反常规策略？", "options": ["全天候二十四小时彻底封死所有气孔", "夜间凉爽时开气孔吸碳储存，正午酷热时紧闭气孔完成光合", "只在正午烈日最强时大面积张开气孔散热", "每逢下雨立刻把茎干里的全部水分排出体外"], "answer": "夜间凉爽时开气孔吸碳储存，正午酷热时紧闭气孔完成光合", "explanation_vi": "Xương rồng mở khí khổng hấp thu CO2 vào đêm mát và đóng chặt giữa trưa nắng gắt, giảm hao nước xuống 1/10 cây thường."},
            {"q_cn": "文中提到西北戈壁的梭梭树与胡杨被称为“深井抽水机”是因为什么？", "options": ["它们的树干内部中空可以像水泵一样发出鸣响", "地上植株虽显矮小，地下根系却能深扎十余米汲取地下水", "当地牧民常用它们的树枝在沙漠里人工钻井", "它们能把空气中的沙尘直接转化成清澈泉水"], "answer": "地上植株虽显矮小，地下根系却能深扎十余米汲取地下水", "explanation_vi": "Cây sa tùng và hồ dương đâm rễ sâu hơn mười mét chạm tầng nước ngầm để sinh tồn giữa sa mạc khô cằn."},
            {"q_cn": "荒漠中的“短命植物”是怎样凭借“时间躲避”策略延续种族的？", "options": ["在冬季长出厚厚的毛皮抵御严寒风沙", "干旱时以种子休眠多年，借一场春雨在三四周内极速开花结籽", "依靠动物迁徙把整株植物连根带去湿润森林", "在酷暑来临前把根系收缩成坚硬的石头"], "answer": "干旱时以种子休眠多年，借一场春雨在三四周内极速开花结籽", "explanation_vi": "Hạt ngủ yên nhiều năm dưới cát, vừa gặp mưa xuân liền nảy mầm, nở hoa kết hạt siêu tốc trong 3–4 tuần trước nắng nóng."},
            {"q_cn": "这篇文章最突出的写作特点是什么？", "options": ["运用生动类比与三种典型实例深入浅出阐释科学机制", "通过激烈反问批判人类在沙漠地区过度旅游开发", "按朝代顺序梳理了中国古代本草典籍的编纂历史", "通篇使用枯燥晦涩的拉丁学名与化学方程式"], "answer": "运用生动类比与三种典型实例深入浅出阐释科学机制", "explanation_vi": "Bài dùng ẩn dụ 'nhà kinh tế học sinh tồn', 'máy bơm giếng sâu' cùng 3 ví dụ tiêu biểu (xương rồng, hồ dương, cây đoản mệnh) dễ hiểu mà sâu sắc."}
        ]
    },
    {
        "id": "H6R-031", "topic": "Trí tuệ giao tiếp trong xử lý bất đồng gia đình",
        "title_cn": "跨越代际温差：两代人的“沟通译码器”",
        "passage": "每逢春节国庆回乡探亲，许多满怀思念归家的年轻人，往往不到三天就与父母因催婚、穿衣、作息或消费观念擦枪走火，不欢而散。看似鸡毛蒜皮的小事，何以在至亲间频频演变成情绪拉锯战？家庭社会学者指出，中国过去四十年经历了罕见的极速现代化转型，父母辈成长于物质相对匮乏、依赖熟人互助的年代，潜意识把“安稳、未雨绸缪、少走弯路”视作人生头等保障；而九零后与零零后成长于互联网开放多元的个体化时代，更看重自我探索、精神边界与多样生活。两代人站在截然不同的历史坐标系里，却都误以为对方用着同一套语境字典——父母脱口而出的“天冷多穿秋裤”“这份工作不如考稳妥岗位”，在他们心里是沉甸甸的关爱与担忧，传进年轻人耳中却被解码成“控制我、否定我的选择”。化解代际摩擦，既不可能要求长辈一夜改写半生世界观，也不必让年轻人妥协放弃独立人格。高情商的家庭沟通之道，在于彼此装上一台温柔的“译码器”：年轻人试着先接住唠叨背后的关切心意，用平和事实替代顶嘴分享自己的规划；长辈也学会适度松手，把命令换成信任的祝福。当两代人听懂彼此表达爱意的“不同方言”，家便重归安心避风港。",
        "questions": [
            {"q_cn": "家庭社会学者认为造成两代人频频爆发观念冲突的深层时代背景是什么？", "options": ["两代人分别成长于物质匮乏集体年代与互联网多元个体时代", "现代交通过于便利导致年轻人回家探亲过于频繁", "父母辈普遍不识字根本听不懂年轻人的现代词汇", "年轻一代天生缺乏对长辈最起码的礼貌与尊重"], "answer": "两代人分别成长于物质匮乏集体年代与互联网多元个体时代", "explanation_vi": "40 năm hiện đại hóa thần tốc khiến hai thế hệ mang hai hệ quy chiếu giá trị hoàn toàn khác nhau: an ổn phòng xa vs khám phá cá nhân."},
            {"q_cn": "文中把两代人的沟通错位形容为“表达爱意的不同方言”，具体指的是：", "options": ["父母只会讲家乡方言而子女只愿意说英语", "父母出于关爱的叮嘱常被子女误解码为控制与否定", "两代人每天打电话的时间加起来不超过三分钟", "子女给父母买礼物时总是忘记询问准确尺码"], "answer": "父母出于关爱的叮嘱常被子女误解码为控制与否定", "explanation_vi": "Lời dặn xuất phát từ tình thương lo lắng của cha mẹ lại bị con cái giải mã thành sự kiểm soát và phủ nhận lựa chọn cá nhân."},
            {"q_cn": "作者认为化解代际沟通矛盾最务实的做法是什么？", "options": ["强行要求年迈父母迅速彻底抛弃半生世界观", "年轻人完全顺从父母安排放弃一切个人理想", "年轻人听懂关切并以平和事实沟通，长辈则学会适度松手信任", "逢年过节尽量不回家见面以彻底避免语言摩擦"], "answer": "年轻人听懂关切并以平和事实沟通，长辈则学会适度松手信任", "explanation_vi": "Cả hai cùng lắp 'bộ giải mã': con đón nhận thiện ý rồi chia sẻ kế hoạch bình tĩnh, cha mẹ học cách tin tưởng buông tay vừa đủ."},
            {"q_cn": "整篇文章的论述立场和语气特点是：", "options": ["偏袒年轻人严厉指责父母固执保守", "客观体恤两代人处境，温和理性地提出破局之道", "强烈呼吁年轻人把所有人生大事交给父母拍板", "认为代际矛盾天生无解根本不必花费心思调和"], "answer": "客观体恤两代人处境，温和理性地提出破局之道", "explanation_vi": "Tác giả thấu cảm sâu sắc cho cả hai thế hệ và đề xuất giải pháp đối thoại ấm áp, cân bằng."}
        ]
    },
    {
        "id": "H6R-032", "topic": "Khoa học về màu xanh trong nghệ thuật cổ",
        "title_cn": "比黄金还珍贵的千年石青与青金石",
        "passage": "如果你曾伫立在故宫武英殿的展柜前，凝望北宋少年天才画家王希孟十八岁时绘就的鸿篇巨制《千里江山图》，最先震撼你双眸的，必定是历经九百余年沧桑依然浓艳如新、熠熠生辉的青绿色山峦。普通植物染料画在绢帛上往往不出百年便氧化暗淡，为何《千里江山图》与敦煌莫高窟壁画里的蓝绿色彩却能穿越千年时空而惊艳不褪？秘密就藏在古代宫廷画师不惜重金研制的天然矿物颜料之中。画中苍翠欲滴的绿源自天然孔雀石，而那抹深邃沉静的蓝，则取自产于数千里外阿富汗高原、沿着古丝绸之路跋涉而来的稀世宝石——青金石，以及珍贵的蓝铜矿石青。当时一两上等青金石提纯出的颜料，市场价格竟远超同等重量的黄金。研磨矿物颜料本身也是一门极耗心血的绝活：匠人需先剔除杂质，在石臼中反复碾碎，再历经数十次水漂沉淀，按颗粒粗细分离出头青、二青、三青等不同色阶——颗粒越粗色调越浓郁厚重，颗粒越细色泽越清透柔和。绘制时还必须调入比例精准的天然动物胶，分多遍薄薄罩染，方能保证千年不脱落、不发黑。正是这种不计成本的匠心研磨与跨越大漠的丝路通商，才让我们今天依然能与九百年前的大宋青绿江山深情对望。",
        "questions": [
            {"q_cn": "《千里江山图》历经九百余年依然色彩浓艳不褪的物质奥秘是什么？", "options": ["现代博物馆每年都会派画师用化学丙烯重新补色", "采用孔雀石、蓝铜矿及青金石等极稳定的天然矿物颜料", "画作被永久封存在真空金属罐中从未见过光线", "北宋时期已经发明了永不褪色的现代合成塑料漆"], "answer": "采用孔雀石、蓝铜矿及青金石等极稳定的天然矿物颜料", "explanation_vi": "Khác màu thực vật dễ phai, bức tranh dùng khoáng chất tự nhiên siêu bền như đá khổng tước, đá thanh kim (lapis lazuli) và đồng xanh."},
            {"q_cn": "画中那抹深邃昂贵的青金石蓝颜料在当时来自哪里？", "options": ["苏州太湖湖底盛产的普通青色鹅卵石", "沿古丝绸之路自遥远阿富汗高原远道而来的珍稀宝石", "景德镇瓷窑烧制青花瓷剩下的蓝色废渣", "江南农户院子里广泛种植的蓝草树叶"], "answer": "沿古丝绸之路自遥远阿富汗高原远道而来的珍稀宝石", "explanation_vi": "Đá thanh kim khai thác từ cao nguyên Afghanistan, vận chuyển hàng nghìn dặm qua Con đường tơ lụa, đắt hơn cả vàng."},
            {"q_cn": "古代匠人通过反复“水漂沉淀”将矿物颜料分为头青、二青、三青的依据是什么？", "options": ["颜料产地距离京城的路程远近", "研磨后矿物颗粒的粗细所对应的浓淡色阶差异", "购买颜料所花费白银数量的多寡", "画师绘制山石时使用毛笔笔杆的材质不同"], "answer": "研磨后矿物颗粒的粗细所对应的浓淡色阶差异", "explanation_vi": "Lọc lắng bằng nước tách hạt theo độ mịn: hạt càng thô màu càng trầm đậm, hạt càng mịn sắc càng trong nhẹ."},
            {"q_cn": "这篇文章除了科普古代矿物颜料工艺，还从侧面印证了哪段历史图景？", "options": ["宋代对外交通闭塞完全没有任何跨国贸易往来", "古代丝绸之路的商贸畅通与宫廷艺术极致匠心的交汇", "王希孟因买不起青金石被迫中途放弃绘画", "植物染料在中国古代绘画史上从未被使用过"], "answer": "古代丝绸之路的商贸畅通与宫廷艺术极致匠心的交汇", "explanation_vi": "Câu kết tôn vinh sự giao thoa giữa thông thương xuyên sa mạc Con đường tơ lụa và tay nghề chế tác cực phẩm thời Tống."}
        ]
    },
    {
        "id": "H6R-033", "topic": "Kỹ thuật năng lượng địa nhiệt xanh",
        "title_cn": "向地球深处借暖：静悄悄的地热革命",
        "passage": "谈及清洁能源转型，公众最耳熟能详的莫过于迎风旋转的巨型白色风车和漫山遍野的蓝色光伏板。不过，风能与太阳能都有一个绕不开的天然软肋——它们高度依赖老天爷的脸色，无风无光的阴雨长夜往往导致发电骤降，必须耗费巨资配套庞大的储能电池。相比之下，一种潜伏在我们脚下数千米深处、全年三百六十五天永不停歇的清洁能源，正悄然走进全球能源战略的核心视野，那就是地热能。地球内核蕴藏着高达数千摄氏度的炽热熔岩，持续向地壳表层传递着几乎取之不尽的庞大热流。过去受限于钻井成本与地质勘探精度，人类大多只能在冰岛、西藏羊八井等天然温泉火山带开发浅层地热；然而近年来，从深层油气开采技术跨界迁移而来的定向超深钻井与封闭循环换热系统彻底打开了新天地。工程师在普通城市地下两三千米处钻出双井循环回路，把地表冷水注入高温岩层加热后再抽回地面，既能直接为整片社区提供零燃煤、零排放的冬季集中供暖，还能驱动涡轮机稳定输出全天候电力，更做到了“取热不取水”、百分之百回灌地下水层，丝毫不引发地面沉降。随着多座城市试点“无烟供暖示范区”大获成功，这份源自地球深处的沉稳暖意，正成为保障能源安全与碳中和目标最可靠的基荷压舱石。",
        "questions": [
            {"q_cn": "与风能和太阳能相比，地热能最突出的核心优势是什么？", "options": ["不受阴雨天气和昼夜交替限制，能全年稳定持续输出", "在任何农田表层挖一米深就能立刻直接发电", "完全不需要任何钻井设备和工程前期投入", "只在夏季高温天气才能发挥发电与制冷作用"], "answer": "不受阴雨天气和昼夜交替限制，能全年稳定持续输出", "explanation_vi": "Khác điện gió và mặt trời phụ thuộc thời tiết ngày đêm, địa nhiệt cung cấp năng lượng nền ổn định 365 ngày/năm."},
            {"q_cn": "过去地热能难以在全球广泛普及的主要制约因素是什么？", "options": ["地球内部热量每隔十年就会彻底冷却消失", "受钻井成本与勘探精度限制，多局限于天然火山温泉带", "地热供暖会产生比燃煤更严重的黑烟污染", "各国政府明令禁止开采地下超过十米的热源"], "answer": "受钻井成本与勘探精度限制，多局限于天然火山温泉带", "explanation_vi": "Trước đây bị giới hạn chi phí khoan và khảo sát nên chỉ khai thác ở vùng suối nóng núi lửa tự nhiên như Iceland hay Dương Bát Tỉnh."},
            {"q_cn": "现代城市开发深层地热时采用的“取热不取水”工艺有什么环保意义？", "options": ["直接抽取全部地下水用于洗车和园林灌溉", "循环水经换热后百分百回灌地下，避免水资源枯竭与地面沉降", "把城市生活污水直接排入三千米深的岩层中", "完全不用水改用大量石油作为传热媒介"], "answer": "循环水经换热后百分百回灌地下，避免水资源枯竭与地面沉降", "explanation_vi": "Bơm hoàn trả 100% nước vào tầng ngầm chỉ lấy nhiệt, ngăn cạn kiệt mạch nước ngầm và sụt lún mặt đất."},
            {"q_cn": "文中将地热能比作能源转型中的“基荷压舱石”，意在强调其：", "options": ["质量极其沉重难以运输到外省使用", "在波动频繁的新能源电网中扮演稳定兜底的核心角色", "价格高昂只能用作极少数豪华酒店的装饰", "将在三年内彻底取代风电和光伏发电"], "answer": "在波动频繁的新能源电网中扮演稳定兜底的核心角色", "explanation_vi": "'Đá dằn tàu' (壓艙石) chỉ vai trò giữ ổn định phụ tải nền cực kỳ đáng tin cậy trong hệ thống năng lượng sạch."}
        ]
    },
]

# --- Embedded: part_hsk6_read_c.py ---
# HSK 6 Deep Reading Passages Part C: 16 passages (H6R-034 .. H6R-049)

HSK6_READ_C = [
    {
        "id": "H6R-034", "topic": "Khoa học về trí thông minh cảm xúc trong y tế",
        "title_cn": "听诊器之外的“叙事医学”",
        "passage": "在高度分工的现代大型综合医院里，一名资深专科医生一个上午往往要接诊四五十位患者，平均分摊到每个人头上的问诊时间不足五分钟。迅速核对CT影像、查看生化指标、开出精准处方，整套流程高效如精密钟表，却也常在无形中把活生生的人简化成了一串冰冷的“五号床高血压病例”。二十一世纪初，哥伦比亚大学医学教授丽塔·卡伦率先提出“叙事医学”理念，在国际医学教育界激起了深远回响。所谓叙事医学，并非要求医生放弃循证检测数据，而是训练医者在看懂化验单的同时，具备倾听、理解并回应患者病痛故事的能力。许多临床实例表明，当一位被顽固失眠与慢性胃痛折磨数年的患者，终于遇到一位愿意多花三分钟听她讲述家庭变故与照护压力的医生时，往往能瞬间找到常规检查难以察觉的真实诱因，患者对治疗方案的长期依从性也随之成倍提高。更意想不到的是，践行叙事医学、定期书写“平行病历”记录诊室真情片段的医护人员，自身的职业倦怠率竟也显著下降——因为重新触摸到了最初选择学医时救死扶伤的滚烫初心。科技越是精准冰冷，医疗就越需要人文叙事的温柔托底，让每一次诊疗既治愈躯体的病变，也抚慰灵魂的不安。",
        "questions": [
            {"q_cn": "现代大医院高度分工的高效问诊流程容易产生什么隐性缺憾？", "options": ["医生普遍看不懂最新的CT影像和生化报告", "接诊匆忙易将鲜活患者简化为冰冷病例数字，忽视心理处境", "平均每位患者的问诊时间长达两小时导致医院亏损", "医院不再为慢性病患者开具任何正规处方药物"], "answer": "接诊匆忙易将鲜活患者简化为冰冷病例数字，忽视心理处境", "explanation_vi": "Khám mỗi người chưa đầy 5 phút khiến quy trình trơn tru như đồng hồ nhưng dễ biến con người thành con số bệnh án lạnh lẽo."},
            {"q_cn": "关于丽塔·卡伦提出的“叙事医学”核心内涵，下列理解最准确的是：", "options": ["完全抛弃现代检验仪器只靠听病人聊天治病", "在严谨循证诊疗基础上，培养医者倾听理解患者生命故事的能力", "要求所有患者在入院前必须出版一本个人自传小说", "只适用于精神心理科，与内科外科毫无关系"], "answer": "在严谨循证诊疗基础上，培养医者倾听理解患者生命故事的能力", "explanation_vi": "Y học tự sự kết hợp dữ liệu cận lâm sàng chính xác với năng lực lắng nghe và thấu hiểu câu chuyện đau ốm của người bệnh."},
            {"q_cn": "定期书写“平行病历”给医护人员自身带来了什么意外益处？", "options": ["大幅缩短了每天查房和写处方的打字时间", "重新连接学医初心，反而显著降低了自身的职业倦怠率", "能够直接免除每年参加医学职称晋升考试", "让医护人员从此不再需要加班值夜班"], "answer": "重新连接学医初心，反而显著降低了自身的职业倦怠率", "explanation_vi": "Ghi lại những khoảnh khắc chân thực nơi phòng khám giúp y bác sĩ chạm lại nhiệt huyết ban đầu và giảm kiệt sức nghề nghiệp."},
            {"q_cn": "文章结尾“让每一次诊疗既治愈躯体的病变，也抚慰灵魂的不安”重在强调：", "options": ["尖端医疗科技与温暖人文关怀应当携手并重", "心理安慰完全可以取代外科手术和精准药物", "医院应当把一半病房改建成免费心理阅览室", "现代医学科技发展速度太快对患者弊大于利"], "answer": "尖端医疗科技与温暖人文关怀应当携手并重", "explanation_vi": "Công nghệ càng hiện đại sắc lạnh thì y học càng cần tấm lòng nhân văn nâng đỡ cả thể xác lẫn tâm hồn."}
        ]
    },
    {
        "id": "H6R-035", "topic": "Lịch sử khoa học bản đồ khí hậu cây cổ thụ",
        "title_cn": "年轮里封存的千年气候日记",
        "passage": "现代气象台建立规范的仪器测温与降雨记录，满打满算也不过一百多年的历史。那么，气候学家究竟是如何精确还原一千年前某个朝代是否爆发过持续十年的特大干旱，或是某年盛夏曾突遭罕见火山寒冬的呢？答案就静静沉睡在高山林海与古建筑梁柱的木头横截面里——那便是树木年复一年刻下的“年轮密码”。温带与高原树木的生长节奏对水热条件极其敏感：风调雨顺、温暖湿润的年份，树木形成层细胞分裂旺盛，留下的年轮就格外宽厚疏松；一旦遭遇酷旱、严寒或虫灾，生长被迫停滞，当年留下的年轮便狭窄致密。树木年轮学家使用空心生长锥，在不伤害活树生命的前提下取出仅如铅笔芯般细长的木芯样本，再用高倍显微镜测量每一道年轮精确到百分之一毫米的宽度序列。更加巧妙的是“交叉定年法”：科学家把活体千年古柏的年轮宽窄波纹，与古寺庙木梁、考古出土棺木的年轮序列像拼接条形码一样逐段首尾对接，竟然成功构筑起长达数千年甚至上万年的连续高精气候年表。利用这份大自然的“无字天气档案”，科研人员不仅解开了历史上多个古代文明因气候剧变而衰落的千古之谜，也为校准当今全球变暖模型提供了无可替代的历史标尺。",
        "questions": [
            {"q_cn": "树木年轮的宽窄变化是如何忠实记录当年气候状况的？", "options": ["温暖湿润年份年轮宽厚疏松，干旱严寒年份年轮狭窄致密", "气候越严寒干旱树木长出的年轮就越宽大", "树皮颜色深浅直接代表当年的降雪量大小", "每一道年轮固定代表十年而不是一年的气候平均值"], "answer": "温暖湿润年份年轮宽厚疏松，干旱严寒年份年轮狭窄致密", "explanation_vi": "Năm mưa thuận gió hòa tế bào phát triển mạnh tạo vòng gỗ rộng thưa; năm hạn rét sinh trưởng ngưng trệ tạo vòng hẹp đặc."},
            {"q_cn": "科学家在不砍伐破坏活体古树的前提下如何采集年轮样本？", "options": ["只等古树自然枯死倒塌后才去锯下整段树干", "用空心生长锥取出如铅笔芯般细小的木芯样本", "依靠高空卫星直接透视树干内部拍摄年轮照片", "剥下整圈树皮带回实验室浸泡化学药水分析"], "answer": "用空心生长锥取出如铅笔芯般细小的木芯样本", "explanation_vi": "Nhà khoa học dùng mũi khoan rỗng lấy lõi gỗ mảnh như ruột bút chì mà không ảnh hưởng sức sống cây cổ thụ."},
            {"q_cn": "文中提到的“交叉定年法”能将气候记录延伸到数千年前的原理是什么？", "options": ["把活树年轮与古建木梁、考古木器的宽窄波纹逐段比对拼接", "根据古树所在山峰的海拔高度直接推算准确年代", "查阅古代地方志把文字记载强行画成树木年轮图", "通过测量木头重量每百年减轻一克的规律倒推时间"], "answer": "把活树年轮与古建木梁、考古木器的宽窄波纹逐段比对拼接", "explanation_vi": "Phương pháp đối chiếu chéo ghép nối chuỗi vòng rộng–hẹp giữa cây sống, xà đình cổ và gỗ khảo cổ như ghép mã vạch."},
            {"q_cn": "构建长达数千年的树木年轮气候年表具有哪两重重大科学价值？", "options": ["解开古代文明兴衰气候之谜，并校准当今全球变暖模型", "用来精确预测明年夏天每个城市的台风登陆日期", "帮助木材商人鉴别昂贵红木家具的产地真伪", "彻底替代现代气象卫星和地面气温观测站"], "answer": "解开古代文明兴衰气候之谜，并校准当今全球变暖模型", "explanation_vi": "Bảng niên đại khí hậu từ vòng gỗ vừa giải mã sự suy vong cổ đại vừa làm thước chuẩn hiệu chỉnh mô hình biến đổi khí hậu."}
        ]
    },
    {
        "id": "H6R-036", "topic": "Kinh tế học về sức mạnh mạng lưới yếu",
        "title_cn": "为什么人生转机常来自“不太熟的朋友”",
        "passage": "在求职跳槽、创业寻找合伙人或打探行业前沿动态时，大多数人本能地首先向最亲密的家人、发小或朝夕相处的同部门挚友求助。然而，美国社会学家马克·格兰诺维特在上世纪七十年代对数百名职场成功换岗者进行深度访谈后，却得出了一个令大众大跌眼镜的经典结论：真正帮求职者拿到理想新机会的关键引荐人，绝大多数并非天天见面的“强关系”铁哥们，而是平时一年才聊上两三次、点头之交式的“弱关系”旧相识。这一被学界奉为圭臬的“弱关系力量”理论背后，其实藏着极为朴素的信息网络逻辑：与你朝夕相伴的亲密挚友往往生活在同一座城市、从事相近行业、刷着相似资讯，彼此掌握的信息高度重叠冗余；相比之下，那位偶尔在行业沙龙交换过名片的跨领域熟人，或是毕业后去了陌生城市打拼的普通同窗，恰恰扮演着连接两个完全不同信息圈层的“桥梁”。他们随口提起的一个冷门岗位或跨界合作线索，对你而言往往是全新而稀缺的破局入口。当然，强调弱关系的桥梁价值绝不意味着轻视挚友亲情——强关系在我们遭遇挫折、陷入低谷时提供无可替代的情感托底与信任支持，而温和真诚地维护适度弱关系网，则能为人生不断打开意想不到的新窗口。兼顾深情挚友与广阔善缘，社交格局方能既稳固又充满惊喜。",
        "questions": [
            {"q_cn": "社会学家格兰诺维特针对职场跳槽的访谈发现了什么反常识现象？", "options": ["绝大多数理想工作机会来自平时联系并不频繁的“弱关系”引荐", "每天聚餐的铁哥们提供的求职信息总是比陌生人多十倍", "参加行业沙龙交换名片对职业发展没有任何实际帮助", "性格内向的人在现代职场中不可能成功完成换岗"], "answer": "绝大多数理想工作机会来自平时联系并不频繁的“弱关系”引荐", "explanation_vi": "Thuyết 'Sức mạnh của mối liên kết yếu' chỉ ra cơ hội bước ngoặt thường đến từ người quen xã giao chứ không phải bạn thân gặp hằng ngày."},
            {"q_cn": "“弱关系”为何比亲密“强关系”更容易带来崭新的机会线索？", "options": ["因为弱关系朋友更愿意为你承担巨额财务担保风险", "强关系圈层信息高度重叠，而弱关系能桥接不同领域的新鲜信息", "亲密挚友出于嫉妒通常会刻意隐瞒好的招聘信息", "弱关系熟人全都担任着大型跨国公司的董事长职务"], "answer": "强关系圈层信息高度重叠，而弱关系能桥接不同领域的新鲜信息", "explanation_vi": "Bạn thân sống cùng vòng thông tin trùng lặp; người quen ít gặp lại là cầu nối sang mạng lưới ngành nghề và thông tin mới."},
            {"q_cn": "作者如何看待“强关系”与“弱关系”在人生中的各自角色？", "options": ["强关系已经过时，成年人应当把精力全部花在结交泛泛之交上", "强关系在低谷时提供情感托底，弱关系为视野与机遇打开新窗口", "两者水火不容，维护了弱关系就必然会疏远家人和发小", "只有在求职失业那一周才需要临时想起维护弱关系"], "answer": "强关系在低谷时提供情感托底，弱关系为视野与机遇打开新窗口", "explanation_vi": "Cả hai bổ sung nhau: liên kết mạnh nâng đỡ cảm xúc khi khó khăn, liên kết yếu mở cánh cửa cơ hội bất ngờ."},
            {"q_cn": "这篇短文最适合用于以下哪个职场讲座的主题素材？", "options": ["如何在一小时内写出一份完美英文简历", "读懂社交网络结构：兼顾挚友深情与跨界桥梁", "为什么应该彻底关闭所有线上社交软件", "职场谈判中如何识破对手的微表情破绽"], "answer": "读懂社交网络结构：兼顾挚友深情与跨界桥梁", "explanation_vi": "Nội dung bài xoay quanh cấu trúc mạng xã hội, cân bằng giữa bạn thân sâu sắc và mạng lưới cầu nối liên ngành."}
        ]
    },
    {
        "id": "H6R-037", "topic": "Di sản kỹ thuật làm muối biển cổ",
        "title_cn": "阳光与海风酿出的千年古法海盐",
        "passage": "食盐是维系人类生命运转不可或缺的日常必需品，如今在超市货架上花两块钱就能轻松买到洁白细腻的工业精制盐。但在福建莆田、海南儋州与山西运城等地，至今仍完整保留着沿袭千年的古老日晒制盐技艺。走进海南洋浦那片连绵起伏的千年古盐田，映入眼帘的并非普通泥土地，而是七千多个由天然黑色火山玄武岩人工凿磨而成的浅口石盐槽，如棋盘般错落铺展在碧海蓝天之间。当地老盐工恪守一套完全零耗煤、零污染的自然法则：先在滩涂上把含盐细沙反复浇淋海水、暴晒过滤，萃取出浓度极高的纯净卤水；随后在烈日炎炎的晴朗上午，将澄澈卤水均匀泼洒在被阳光晒得滚烫的黑石盐槽里。得益于玄武岩极强的吸热蓄热本领，短短七八个小时，海风拂过、水分蒸发殆尽，石槽底部便奇迹般地凝结出一层晶莹剔透、颗粒蓬松的雪白盐花。由于未经高温化学漂白与过度精炼，这种古法日晒海盐完整保留了海洋中天然蕴含的镁、钾、钙等多种微量矿物质，尝起来咸中带有一丝柔和回甘，深受各地高端厨师与美食家推崇。今天，古老盐田不再只是单一的原盐产地，当地结合盐田景观开发出非遗研学体验与海盐文创，让这门凝结着先民顺应日照风向智慧的活化石工艺，在当代海风中继续闪耀晶莹光芒。",
        "questions": [
            {"q_cn": "海南洋浦千年古盐田最引人注目的独特晒盐设施是什么？", "options": ["全自动不锈钢太阳能蒸汽烘干塔", "七千多个由天然黑色火山玄武岩凿磨而成的浅口石盐槽", "用塑料薄膜临时围起来的大型海边盐水池", "深挖在地下十米处恒温运转的石砌地窖"], "answer": "七千多个由天然黑色火山玄武岩凿磨而成的浅口石盐槽", "explanation_vi": "Ruộng muối cổ Dương Phố có hơn 7.000 máng đá bazan núi lửa màu đen đục thủ công trải dài như bàn cờ."},
            {"q_cn": "使用黑色火山玄武岩石槽晒盐具有什么突出的物理优势？", "options": ["石槽吸热蓄热本领极强，仅七八小时即可结晶成盐花", "黑色石头能自动过滤掉海水中的所有泥沙杂质", "玄武岩可以释放天然香料让海盐自带花香", "下雨天石槽依然能够依靠自身发热继续晒盐"], "answer": "石槽吸热蓄热本领极强，仅七八小时即可结晶成盐花", "explanation_vi": "Đá bazan đen hấp thu và giữ nhiệt mặt trời cực tốt giúp nước muối bốc hơi kết tinh thành hoa muối chỉ trong 7–8 giờ."},
            {"q_cn": "为什么许多高端厨师格外青睐古法日晒海盐的风味？", "options": ["因为它的售价比普通精制盐便宜十倍", "未经化学漂白过度精炼，保留了天然矿物质且咸中回甘", "它完全不含氯化钠适合高血压患者无限量食用", "因为古法海盐颗粒坚硬如石可以反复冲洗使用"], "answer": "未经化学漂白过度精炼，保留了天然矿物质且咸中回甘", "explanation_vi": "Không qua tẩy hóa chất hay tinh luyện quá mức, muối giữ nguyên khoáng chất tự nhiên magie, kali, canxi và vị mặn dịu hậu ngọt."},
            {"q_cn": "关于千年古盐田在当代的活化发展，文章提到了什么？", "options": ["全面拆除石槽改建大型化工制盐厂", "结合盐田风貌发展非遗研学体验与海盐文创", "永久封闭景区禁止任何外地游客靠近拍照", "将所有古盐槽拆运到国外博物馆拍卖"], "answer": "结合盐田风貌发展非遗研学体验与海盐文创", "explanation_vi": "Địa phương kết hợp cảnh quan ruộng muối phát triển du lịch trải nghiệm di sản và sản phẩm sáng tạo văn hóa."}
        ]
    },
    {
        "id": "H6R-038", "topic": "Tư duy phản biện với thống kê tỷ lệ trung bình",
        "title_cn": "警惕被“平均数”掩盖的真实世界",
        "passage": "在新闻报道、财经分析与商业宣传中，“平均值”无疑是最常登场的数据明星：某城市居民平均年收入增长八个百分点、某款保健品受试者平均睡眠延长二十分钟、某景区黄金周游客人均消费突破一千元。这些简洁利落的数字看似客观权威，可稍有统计学素养的人都深知，单凭一个孤零零的算术平均数去判断复杂现实，往往极易掉进误导陷阱。统计学界流传着一则著名的黑色幽默：当一名普通工薪族与一位身家百亿的富豪同时走进一间咖啡馆，馆内顾客的“平均身家”瞬间飙升至五十亿元，可这个光鲜数字既不能代表富豪，更与那名工薪族的真实处境风马牛不相及。现实生活中，收入分配、房价走势与阅读时长大多呈现显著的“偏态分布”，少数极端高值会像强力磁铁一样把平均数拉得高高飘起，从而遮蔽绝大多数普通人的真实感受。同样，如果一条平均水深仅一米二的河流，靠近河岸浅处只有三十厘米、河心深潭却高达三米，一位身高一米七却不会游泳的旅人若轻信“平均水深不到腰”而贸然涉水，必将遭遇灭顶之灾。因此，在阅读任何统计报告时，除了扫一眼平均数，务必养成多追问两项关键指标的习惯——一是剔除极端值干扰、更能反映中间大多数真实水平的“中位数”，二是揭示数据离散波动幅度的“分布区间”。唯有穿透单一平均数的平滑表象，我们才能真正看清数字背后立体而鲜活的现实真相。",
        "questions": [
            {"q_cn": "文中举“工薪族与百亿富豪同进咖啡馆”的幽默例子是为了揭示平均数的什么缺陷？", "options": ["算术平均数计算过程过于繁琐经常算错", "在偏态分布中，少数极端高值会严重拉高并扭曲平均数", "富豪和普通工薪族很少去同一家咖啡馆喝咖啡", "统计人员总是故意编造虚假的咖啡馆消费记录"], "answer": "在偏态分布中，少数极端高值会严重拉高并扭曲平均数", "explanation_vi": "Trong phân bố lệch, một vài giá trị ngoại lai cực lớn kéo vọt số trung bình cộng, không phản ánh thực tế của số đông."},
            {"q_cn": "“平均水深一米二的河流”这一比喻警告人们忽视什么数据可能酿成大祸？", "options": ["河水的流动速度与水温高低", "数据内部高低悬殊的离散分布区间与极端值风险", "河流两岸是否修建了护栏与警示标语", "旅人是否携带了防水手机和指南针"], "answer": "数据内部高低悬殊的离散分布区间与极端值风险", "explanation_vi": "Chỉ nhìn độ sâu trung bình 1,2m mà quên biên độ phân tán (giữa sông sâu 3m) sẽ dẫn tới quyết định nguy hiểm."},
            {"q_cn": "作者建议阅读统计报告时应当同时重点追问哪两项补充指标？", "options": ["中位数与数据分布区间", "最大值与发布报告机构的总人数", "过去一百年的平均值与海外同类数据", "统计图表的配色方案与字体大小"], "answer": "中位数与数据分布区间", "explanation_vi": "Cần hỏi thêm số trung vị (median) ít bị kéo lệch bởi ngoại lai và khoảng phân tán dữ liệu."},
            {"q_cn": "这篇文章旨在培养读者哪一项现代核心素养？", "options": ["精通高等微积分公式的手工推导", "理性批判地审视统计数据，穿透表象看清客观全貌", "从此拒绝相信任何媒体发布的数据报道", "学会利用平均数技巧包装商业宣传文案"], "answer": "理性批判地审视统计数据，穿透表象看清客观全貌", "explanation_vi": "Bài rèn tư duy phản biện dữ liệu: không tin mù quáng một con số trung bình đơn lẻ mà nhìn bức tranh toàn diện."}
        ]
    },
    {
        "id": "H6R-039", "topic": "Khoa học về trí nhớ âm thanh và ngoại ngữ",
        "title_cn": "为什么“影子跟读法”能快速突破外语瓶颈",
        "passage": "许多外语学习者都有过类似的苦恼：单词背了上万个，阅读长篇英文或中文报刊也基本无碍，可一旦置身真实的母语者快语速对话，或者自己张口表达时，大脑却像突然卡壳一样一片空白，说出来的句子不仅磕磕绊绊，语调更是生硬干瘪。语言习得学者指出，这是典型的“视觉输入过剩、听觉与发音肌肉回路脱节”现象——长期依靠默读做题，大脑习惯了先看文字、再翻译成母语的慢速中转路径，根本来不及跟上真实交际的毫秒级节奏。为了打通听觉感知与口腔发声之间的高速通道，同声传译训练营广为推崇一项极其硬核却高效的练习法：影子跟读法。具体操作并不复杂：挑选一段一至两分钟、语速自然且难度略低于自身阅读水平的母语音频，戴上耳机后不看文字稿，在原声响起大约半秒至一秒之后，像紧随其后的影子一样同步轻声复述出听到的每一个音节，极力模仿说话人的连读、轻重音与抑扬顿挫。初期尝试时几乎所有人都会手忙脚乱、漏掉半句，但这恰恰说明大脑正在高强度重塑全新的神经直连通道。每天只需专注坚持十五分钟，连续练习六到八周后，学习者便会惊喜地察觉自己不再需要在脑子里逐词默译，听到外语能直接领会语意，开口语调也自然流畅了许多。突破外语哑巴魔咒的秘诀，往往不在于再买十本新语法书，而在于让耳朵与舌头真正同步动起来。",
        "questions": [
            {"q_cn": "文章认为许多学习者“读写不错却张口卡壳”的根本症结是什么？", "options": ["背诵的单词数量还远远不够一万个", "长期默读导致视觉输入过剩，听觉与发声肌肉回路严重脱节", "外语母语者平时说话太快故意不让外国人听懂", "成年人声带定型已经完全无法发出准确的外语音节"], "answer": "长期默读导致视觉输入过剩，听觉与发声肌肉回路严重脱节", "explanation_vi": "Quen đọc thầm dịch qua tiếng mẹ đẻ khiến kênh thị giác thừa còn đường nối trực tiếp giữa tai nghe và cơ phát âm bị đứt gãy."},
            {"q_cn": "练习“影子跟读法”时，挑选音频素材的正确标准是什么？", "options": ["长度半小时以上、越晦涩越陌生的专业演讲", "一至两分钟、语速自然且难度略低于自身阅读水平的音频", "由机器合成、一字一顿极其缓慢的单词朗读录音", "全程必须一边紧紧盯着双语对照字幕一边大声背诵"], "answer": "一至两分钟、语速自然且难度略低于自身阅读水平的音频", "explanation_vi": "Chọn đoạn âm thanh tự nhiên 1–2 phút, độ khó thấp hơn nhẹ trình độ đọc để tập trung bắt nhịp âm điệu không nhìn chữ."},
            {"q_cn": "初期练习影子跟读时出现手忙脚乱、漏词跟不上的情况说明了什么？", "options": ["说明这种训练方法完全不适合普通自学者", "正是大脑打破旧翻译习惯、重塑听辨与发声直连通道的正常信号", "说明学习者的听力系统出现了器质性损伤", "应当立刻把音频播放速度调慢到零点五倍"], "answer": "正是大脑打破旧翻译习惯、重塑听辨与发声直连通道的正常信号", "explanation_vi": "Lúng túng giai đoạn đầu là dấu hiệu tích cực cho thấy não đang tái lập đường kết nối thần kinh trực tiếp mới."},
            {"q_cn": "坚持六到八周影子跟读后，学习者通常会收获什么明显改变？", "options": ["彻底告别脑内逐词默译，听力直觉与口语语调均大幅自然流畅", "再也不需要学习任何外语新词汇和文化背景知识", "能够在三天内通过所有语种的同声传译资格考证", "阅读速度会因为只练听力而倒退一半"], "answer": "彻底告别脑内逐词默译，听力直觉与口语语调均大幅自然流畅", "explanation_vi": "Sau 6–8 tuần luyện 15 phút/ngày, người học bỏ thói quen dịch thầm từng chữ, hiểu trực giác và nói tự nhiên mượt mà hơn."}
        ]
    },
    {
        "id": "H6R-040", "topic": "Trí tuệ giao thông thành phố không kẹt xe",
        "title_cn": "拓宽马路为什么反而可能越修越堵",
        "passage": "每当一座大城市陷入早晚高峰寸步难行的交通困境时，最直观、也最常被提起的解决办法似乎就是把四车道拓宽成八车道，或者再修两条穿城高架桥。可放眼全球多个特大城市过去半个世纪的交通演进史，规划专家却屡屡观测到一个令公众百思不得其解的怪圈：斥巨资新建宽阔高架路通车后，路面通常只畅通了短短几个月，不出两年便再度恢复往日的水泄不通，甚至拥堵时间比拓宽前还要漫长。交通经济学界将这一反直觉规律称为“诱发需求定律”：道路空间并非静态固定的水池，而像一块极具吸引力的海绵。当某条主干道大幅拓宽、通行时间暂时缩短后，许多原本选择乘坐地铁公交、错峰出行、甚至因嫌堵车而放弃买车的市民，会立刻被短暂的顺畅吸引回私家车方向盘前；新释放出的车流如潮水般迅速填满每一寸新增沥青路面，直至道路重新达到让人难以忍受的“拥堵平衡点”。正因如此，现代智慧交通治理早已摒弃了单纯靠摊大饼修宽马路的旧思路，转而推行“以公共交通为导向”的综合方略：加密地铁微循环接驳、开辟全天候公交专用道、打造连续阴凉的慢行骑行网络，并结合人工智能动态优化路口红绿灯配时。说到底，城市交通规划的终极目标不是移动尽可能多的钢铁汽车，而是让每一位市民安全、体面、高效地抵达目的地。",
        "questions": [
            {"q_cn": "交通经济学中的“诱发需求定律”揭示了什么反直觉现象？", "options": ["拓宽道路会永久彻底根治城市早晚高峰拥堵", "新增道路引发的短暂顺畅会吸引更多潜在车流涌入，最终再度陷入拥堵", "修建高架桥会导致所有市民集体放弃购买私家车", "城市人口越少道路越容易发生严重堵车"], "answer": "新增道路引发的短暂顺畅会吸引更多潜在车流涌入，最终再度陷入拥堵", "explanation_vi": "Định luật nhu cầu cảm ứng (induced demand): đường rộng thoáng tạm thời hút thêm người chuyển sang lái xe riêng lấp kín đường trở lại."},
            {"q_cn": "当主干道拓宽暂时变畅通后，新增车流主要来自哪些原本不走这条路的群体？", "options": ["外省长途货运火车全部改走城市高架桥", "原本坐地铁公交、错峰出行或因怕堵未买车的市民转开私家车", "周边农村拖拉机集体涌入市中心观光", "出租车公司把全市车辆数量一夜增加十倍"], "answer": "原本坐地铁公交、错峰出行或因怕堵未买车的市民转开私家车", "explanation_vi": "Người vốn đi tàu điện/xe buýt, đi lệch giờ hay ngại tắc chưa mua xe sẽ bị sức hút thông thoáng kéo lên đường."},
            {"q_cn": "现代智慧交通治理取代单纯修宽马路的综合方案包括以下哪项？", "options": ["加密地铁接驳、设公交专用道、建慢行骑行网与AI动态控灯", "在市中心全面拆除所有地铁站改为地面露天停车场", "限制所有汽车每天只能按车牌颜色行驶一小时", "彻底取消城市红绿灯全部交由司机自主礼让"], "answer": "加密地铁接驳、设公交专用道、建慢行骑行网与AI动态控灯", "explanation_vi": "Giải pháp định hướng giao thông công cộng (TOD) kết hợp làn xe buýt riêng, mạng đạp xe và đèn tín hiệu AI."},
            {"q_cn": "文章最后一句话点明了现代城市交通规划应当坚守的核心价值观是：", "options": ["以“高效安全移动人”而非“无限容纳钢铁汽车”为本", "汽车工业销量增长比市民通勤体验更重要", "大城市应当全面禁止居民拥有任何私人交通工具", "修筑高架桥在任何情况下都是毫无意义的浪费"], "answer": "以“高效安全移动人”而非“无限容纳钢铁汽车”为本", "explanation_vi": "Mục tiêu tối hậu của quy hoạch giao thông là di chuyển con người an toàn hiệu quả chứ không phải chứa thêm thật nhiều xe sắt."}
        ]
    },
    {
        "id": "H6R-041", "topic": "Lịch sử khoa học bản đồ và kinh tuyến gốc",
        "title_cn": "全球时区是如何从“各报各时”走向统一的",
        "passage": "今天我们乘飞机跨国旅行，只需在落地时把手表拨快或拨慢几个整数小时，便能轻松与当地节奏同频。可若时光倒流回一百六十年前的十九世纪中叶，一场跨城火车旅行的时间换算足以让人抓狂。那时全球还没有“标准时区”的概念，几乎每座城镇都以本地太阳正午影长最短的瞬间作为十二点，结果相距不过百余公里的两座邻城，钟表时间竟然相差七八分钟。在马车慢悠悠前行的农业时代，这几分钟误差无伤大雅；可一旦蒸汽火车沿着铁轨昼夜飞驰，混乱的“地方太阳时”立刻演变成灾难——单是北美大陆就有超过三百个互不统一的本地时间，铁路公司不得不印制厚达数十页的复杂换算表，稍有疏忽便可能引发两列火车迎头相撞的惨剧。面对迫在眉睫的秩序需求，加拿大铁路工程师桑福德·弗莱明率先提出了极具远见的构想：把地球三百六十度经线均匀划分为二十四个标准时区，每个时区跨度十五度、相邻恰好相差整整一小时。一八八四年，二十多个国家的代表齐聚华盛顿召开国际子午线会议，正式确立穿过英国格林尼治天文台的经线为零度本初子午线，全球协调一致的二十四时区体系由此诞生。从万邦各自为政的太阳时到井然有序的全球标准时间，这段历史生动表明：技术加速往往倒逼人类跨越狭隘边界，在共同规则中构建起紧密互联的现代世界。",
        "questions": [
            {"q_cn": "十九世纪中叶促使全球迫切统一时间标准的直接历史推手是什么？", "options": ["智能手机需要自动同步全球网络时钟", "蒸汽铁路高速跨城运行与混乱的地方太阳时剧烈冲突并危及安全", "各国天文学家争论太阳究竟是否从东方升起", "航海家在太平洋里丢失了所有传统机械沙漏"], "answer": "蒸汽铁路高速跨城运行与混乱的地方太阳时剧烈冲突并危及安全", "explanation_vi": "Sự ra đời của đường sắt tốc độ cao xung đột dữ dội với hơn 300 giờ mặt trời địa phương rời rạc, dễ gây tai nạn đâm tàu."},
            {"q_cn": "是谁率先提出了将地球均匀划分为二十四个标准时区的创想？", "options": ["英国格林尼治天文台的古代首席观测员", "加拿大铁路工程师桑福德·弗莱明", "发明蒸汽机车的英国工业革命企业家", "主持华盛顿国际子午线会议的美国总统"], "answer": "加拿大铁路工程师桑福德·弗莱明", "explanation_vi": "Kỹ sư đường sắt Canada Sandford Fleming đề xuất chia Trái Đất thành 24 múi giờ chuẩn, mỗi múi 15 độ kinh tuyến."},
            {"q_cn": "一八八四年国际子午线会议正式确立的全球零度经线穿过哪里？", "options": ["美国华盛顿国家地理学会总部", "英国格林尼治天文台", "加拿大太平洋铁路起点车站", "法国巴黎卢浮宫正门广场"], "answer": "英国格林尼治天文台", "explanation_vi": "Hội nghị Kinh tuyến Quốc tế 1884 chọn đường kinh tuyến đi qua Đài thiên văn Greenwich (Anh) làm kinh tuyến gốc 0°."},
            {"q_cn": "作者借全球标准时区诞生的历史旨在阐明什么社会演进规律？", "options": ["农业时代的人们完全不懂得观测太阳判断时间", "技术加速常倒逼人类打破局部壁垒，经由共同规则走向互联协作", "二十四时区划分已经落伍，未来应当全世界只用同一个时间", "铁路运输的安全性完全取决于火车司机的个人算术水平"], "answer": "技术加速常倒逼人类打破局部壁垒，经由共同规则走向互联协作", "explanation_vi": "Tốc độ công nghệ thúc ép nhân loại vượt ranh giới cục bộ để xây dựng quy tắc chuẩn chung cho thế giới hiện đại."}
        ]
    },
    {
        "id": "H6R-042", "topic": "Sức mạnh của nghệ thuật kịch câm và giao tiếp",
        "title_cn": "无声胜有声：古典默剧的身体诗学",
        "passage": "在视效炸裂、环绕立体声震耳欲聋的当代影院时代，一场不配一句台词、舞台上甚至没有一件实物道具的默剧演出，竟然依然能让满场跨越国界与年龄的观众时而捧腹大笑、时而热泪盈眶。默剧演员身穿素净黑白服，面对空荡荡的舞台，仅凭肌肉极致的收放控制与眼神流转，就能在空气中“摸”出一堵坚不可摧的隐形玻璃墙、“提”起一只沉甸甸的虚拟行李箱，或是“顶”着狂风暴雨步履维艰地逆风前行。这种化无形为有形的舞台魔力究竟是如何炼成的？资深默剧艺术家揭示，高明的默剧绝非胡乱夸张的搞笑扮鬼脸，而是建立在对真实物理重力与人类微表情的严苛观察之上——当手掌触碰“隐形墙”的一瞬，指尖必须先于手腕骤停并呈现微微受压的反弹质感；提起“重箱”时，肩颈绷紧而手部在空间里的坐标必须纹丝不动，靠身体重心倾斜来欺骗观众的大脑皮层。正是因为剥离了语言的喧嚣与具象道具的束缚，观众不再是被动的画面接收者，而是被迫调动自己的生活经验与想象力，与舞台上的演员共同填补出看不见的布景与潜台词。某种意义上，默剧就像中国水墨画里的极致留白——少到无可再少的形式，反而打开了宽广无垠的审美共鸣空间，也提醒着整日被过载声画包围的现代人，重新学会倾听沉默与细节的力量。",
        "questions": [
            {"q_cn": "默剧演员在空舞台上让观众真切“看见”隐形玻璃墙和沉重行李箱的秘诀是什么？", "options": ["在舞台幕后隐藏了透明钢化玻璃与吊威亚钢丝", "基于对真实物理重力与微表情的严苛观察及极致肌肉控制", "演出前向每位观众发放带有特效滤镜的立体眼镜", "用极具感染力的旁白解说向观众详细介绍看不见的道具"], "answer": "基于对真实物理重力与微表情的严苛观察及极致肌肉控制", "explanation_vi": "Diễn viên kịch câm quan sát khắt khe trọng lực vật lý và kiểm soát cơ bắp cực độ để đánh lừa cảm nhận thị giác của khán giả."},
            {"q_cn": "文中认为剥离台词与实物道具后，观众的观演角色发生了什么微妙变化？", "options": ["观众因缺乏声音刺激很容易在剧场里睡着", "观众从被动接收者转变为主动调动想象力参与共创的合作者", "只有学过戏剧表演的专业人士才能看懂默剧剧情", "观众必须亲自走上舞台替演员搬运虚拟行李箱"], "answer": "观众从被动接收者转变为主动调动想象力参与共创的合作者", "explanation_vi": "Loại bỏ lời thoại và đạo cụ thật buộc khán giả huy động trải nghiệm và trí tưởng tượng cùng diễn viên dựng nên bối cảnh."},
            {"q_cn": "作者将古典默剧比作中国传统水墨画中的哪项美学手法？", "options": ["浓墨重彩的宫廷工笔描金", "以少胜多的极致“留白”艺术", "严格遵循焦点透视的西洋油画", "色彩鲜艳的民间套色木版年画"], "answer": "以少胜多的极致“留白”艺术", "explanation_vi": "Bài ví kịch câm như kỹ thuật 'lưu bạch' (chừa khoảng trống) trong tranh thủy mặc: tối giản hình thức để mở rộng vô hạn sự cộng hưởng."},
            {"q_cn": "这篇文艺随笔在结尾给当代现代人带来了怎样的生活启示？", "options": ["电影院应当全面停止放映有声特效商业大片", "在声画信息过载的时代，应重新学会体会沉默与细微之处的力量", "每个人都应该报名学习默剧代替日常口语交流", "没有道具的戏剧演出因为省钱终将淘汰所有话剧"], "answer": "在声画信息过载的时代，应重新学会体会沉默与细微之处的力量", "explanation_vi": "Giữa thời đại ngập tràn âm thanh hình ảnh, kịch câm nhắc con người biết lắng nghe sức mạnh của sự tĩnh lặng và chi tiết tinh tế."}
        ]
    },
    {
        "id": "H6R-043", "topic": "Khoa học về công nghệ khử mặn năng lượng mặt trời",
        "title_cn": "向蔚蓝大海“借淡水”的绿色新解",
        "passage": "地球表面七成以上被广袤海洋覆盖，然而其中超过百分之九十七都是含盐量极高的咸水，人类真正可直接取用的淡水资源寥寥无几，全球仍有数十亿人口常年面临不同程度的季节性缺水威胁。传统大型海水淡化厂虽然在沿海干旱地区发挥了关键保供作用，却长期背负着两大沉重包袱：一是反渗透高压膜技术耗电量惊人，间接推高了化石能源碳排放；二是浓缩后的高盐废水直接排回近海，容易破坏局部海底生态平衡。近年来，材料化学与新能源领域的交叉突破为“向海要水”带来了极具想象力的绿色解法——界面太阳能光热蒸发技术。与过去试图把整池冰凉海水加热煮沸的粗放做法截然不同，科研人员受红树林树叶泌盐机制启发，研制出漂浮在海面上的多孔仿生光热薄膜。它仅对最表层几微米厚的水膜精准聚集太阳热量，能量转化效率高达九成以上，同时借助巧妙设计的离子扩散微通道将析出的盐分自动回送至下方海水中，彻底攻克了盐晶结垢堵塞蒸发器的世界级难题。更令人振奋的是，这种轻巧免插电的分布式淡化装置既适合装在远洋渔船和偏远海岛上即取即饮，也有望与沿海绿色制盐产业耦合，实现淡化取水与副产海盐的资源闭环。把取之不尽的阳光与大海温和连接，科技正为干旱地球点亮清冽的希望之光。",
        "questions": [
            {"q_cn": "传统大型反渗透海水淡化厂长期面临哪两大现实难题？", "options": ["淡化出的淡水依然带有浓重苦涩海盐味", "耗电量惊人推高碳排放，且高盐浓缩废水易影响近海生态", "只能在大西洋运行，在太平洋海水中完全失效", "设备无法承受海水浸泡每隔两天就必须彻底报废"], "answer": "耗电量惊人推高碳排放，且高盐浓缩废水易影响近海生态", "explanation_vi": "Nhà máy thẩm thấu ngược truyền thống tốn điện khổng lồ tăng phát thải carbon và xả nước muối đặc gây hại hệ sinh thái ven bờ."},
            {"q_cn": "新一代“界面太阳能光热蒸发技术”为何能将能量转化效率提升至九成以上？", "options": ["用核反应堆把整片近海海域加热到沸腾", "依靠多孔仿生薄膜只对最表层几微米水膜精准聚热蒸发", "在海面铺设十米厚的黑色沥青吸收地热", "完全不需要阳光只需依靠海浪拍打自动产水"], "answer": "依靠多孔仿生薄膜只对最表层几微米水膜精准聚热蒸发", "explanation_vi": "Màng quang nhiệt phỏng sinh học nổi trên mặt biển chỉ hội tụ nhiệt làm bốc hơi lớp nước siêu mỏng vài micromet bề mặt."},
            {"q_cn": "科研人员是如何破解蒸发器容易被盐晶结垢堵塞这一棘手难题的？", "options": ["每天安排工人用铁锤手工敲掉薄膜上的盐块", "受红树林启发设计离子微通道将析出盐分自动回送至下方海水", "往海水中大量倒入化学溶盐剂阻止盐分结晶", "只抽取淡水河入海口的无盐江水进行过滤"], "answer": "受红树林启发设计离子微通道将析出盐分自动回送至下方海水", "explanation_vi": "Học cơ chế thải muối của rừng ngập mặn, màng có vi kênh khuếch tán ion đưa muối kết tinh quay lại nước biển bên dưới."},
            {"q_cn": "关于这种新型分布式淡化装置的应用前景，文章认为它：", "options": ["仅适用于实验室展示，毫无实际民用价值", "轻巧免插电，既利好海岛渔船自给又能耦合制盐实现资源闭环", "造价极其昂贵只能用于太空飞船水循环系统", "将导致全球所有内陆淡水河流彻底干涸"], "answer": "轻巧免插电，既利好海岛渔船自给又能耦合制盐实现资源闭环", "explanation_vi": "Thiết bị gọn nhẹ không cần điện lưới rất hợp cho đảo xa, tàu cá và kết hợp sản xuất muối biển tạo vòng tuần hoàn tài nguyên."}
        ]
    },
    {
        "id": "H6R-044", "topic": "Trí tuệ học hỏi từ đối thủ trong thương mại",
        "title_cn": "高手过招：为何健康竞争能催生伟大企业",
        "passage": "在零和博弈的狭隘视角下，许多企业主总把同行竞争对手视作必欲除之而后快的宿敌，梦想着有朝一日彻底垄断市场、从此高枕无忧。然而纵观近百年全球商业演进史，一个极具讽刺意味的规律却反复上演：那些曾一度实现绝对垄断、丧失外部强敌的昔日商业帝国，往往在短短十几年内便因官僚臃肿、傲慢懈怠与创新停滞而轰然倒塌；反倒是那些常年身处激烈竞争赛场、身边时刻紧跟着一位旗鼓相当的强悍对手的企业，总能保持如履薄冰的警觉，不断突破技术天花板、进化出令世人惊叹的卓越产品。这正如海洋捕捞业著名的“鲶鱼效应”——运输沙丁鱼的船舱里若全是温顺的沙丁鱼，途中大多会因缺氧呆滞而死；放入几条生性好动的鲶鱼后，沙丁鱼为了躲避追逐不停游动，抵达港口时反而个个鲜活健壮。优秀的竞争对手其实是免费且最苛刻的“外部体检师”：对方每一次推出更丝滑的用户体验、更高效的供应链响应或更具诚意的售后保障，都在第一时间精准暴露出你自身的短板与盲区，倒逼团队跳出舒适圈加速自我革新。当然，前提必须是坚守法治与商业伦理的良性竞争——靠恶意造谣、低价倾销破坏行业底线的恶性内卷只会两败俱伤；唯有在技术实力、品质匠心与客户价值上堂堂正正地展开赛跑，竞争才能把整张行业蛋糕越做越大，最终让企业、行业与亿万消费者三方共同受益。",
        "questions": [
            {"q_cn": "回顾近百年商业史，失去外部竞争对手的绝对垄断企业常常面临什么命运？", "options": ["从此永远保持行业第一名且创新速度越来越快", "容易滋生傲慢懈怠与官僚臃肿，最终因停滞而被时代淘汰", "会自动把一半利润免费捐献给普通消费者", "员工的工作热情和研发效率会成倍增长"], "answer": "容易滋生傲慢懈怠与官僚臃肿，最终因停滞而被时代淘汰", "explanation_vi": "Độc quyền tuyệt đối không có đối thủ dễ sinh quan liêu kiêu ngạo, ngừng đổi mới rồi sụp đổ chỉ sau hơn chục năm."},
            {"q_cn": "作者为什么把旗鼓相当的优秀同行比作“免费且最苛刻的外部体检师”？", "options": ["因为同行会主动派财务人员免费帮竞争公司审计账目", "对手的每次产品与服务升级都在精准暴露己方短板并倒逼革新", "竞争对手经常联合起来免费为全行业员工提供年度体检", "竞争对手会直接把自家核心专利图纸无偿分享出来"], "answer": "对手的每次产品与服务升级都在精准暴露己方短板并倒逼革新", "explanation_vi": "Mỗi bước tiến của đối thủ lập tức soi chiếu điểm yếu và thúc ép doanh nghiệp thoát vùng an toàn để cải tiến."},
            {"q_cn": "文章对“良性竞争”与“恶性内卷”作出了怎样的清晰界定？", "options": ["恶性内卷靠造谣和低价倾销两败俱伤，良性竞争比拼技术品质与客户价值", "凡是同行之间存在市场竞争一律属于毫无意义的恶性内卷", "只有政府直接定价禁止企业促销才算良性竞争", "低价倾销是企业打垮对手并长久获利的最佳捷径"], "answer": "恶性内卷靠造谣和低价倾销两败俱伤，良性竞争比拼技术品质与客户价值", "explanation_vi": "Cạnh tranh xấu dùng tin đồn và bán phá giá khiến đôi bên cùng thiệt; cạnh tranh lành mạnh thi đấu bằng công nghệ, chất lượng và giá trị khách hàng."},
            {"q_cn": "文中引用“鲶鱼效应”的修辞作用是什么？", "options": ["介绍现代远洋渔业冷链保鲜沙丁鱼的最新方法", "形象阐释适度外部竞争压力能够激发组织持久活力的道理", "说明沙丁鱼与鲶鱼天生具有互利共生的生态关系", "批评企业管理者在公司内部制造紧张压抑气氛"], "answer": "形象阐释适度外部竞争压力能够激发组织持久活力的道理", "explanation_vi": "'Hiệu ứng cá trê' minh họa sinh động quy luật sức ép cạnh tranh vừa phải giúp tổ chức năng động và bền bỉ."}
        ]
    },
    {
        "id": "H6R-045", "topic": "Lịch sử khoa học bản đồ di sản âm thanh cổ",
        "title_cn": "曾侯乙编钟：两千四百年前的音乐奇迹",
        "passage": "一九七八年夏天，在湖北随州擂鼓墩一座战国早期诸侯墓葬的发掘现场，当浑浊的积水被缓缓抽干，一座气势恢宏的青铜乐器矩阵震撼地呈现在世界面前——六十五件大小递减、纹饰繁复的青铜编钟整齐悬挂在三层铜木钟架之上，总重超过两千五百公斤，这便是举世闻名的国宝重器曾侯乙编钟。尽管在幽暗潮湿的地下整整沉睡了两千四百多年，当音乐考古学家小心翼翼地用木槌轻敲钟身时，雄浑清越的古音瞬间回荡展厅，其音律之精准几乎与现代钢琴十二平均律严丝合缝，令国际音乐史学界瞠目结舌。更令人叹为观止的是潜藏在每口编钟内部的双重声学奇迹——“一钟双音”。与西方教堂常见的圆形吊钟敲击任何部位只发单一音高不同，曾侯乙编钟巧妙采用了独具匠心的“合瓦形”扁圆截面：轻敲编钟正面中央的“隧部”发出一个基音，敲击侧面边缘的“鼓部”竟能发出另一个截然不同、彼此毫不干扰的三度音高！现代激光全息振动测试证实，战国铸造大师不仅精通铜锡铅精密合金配比，更掌握了在钟壁内侧精细锉磨调音槽的高超力学秘技。整套编钟音域宽广达五个半八度，十二个半音齐备，既能奏响庄严雄壮的先秦雅乐，也能流畅演绎贝多芬的交响名曲。它以无可辩驳的实物见证，将世界音乐声学与精密青铜冶铸的辉煌高峰足足向前推进了上千年。",
        "questions": [
            {"q_cn": "曾侯乙编钟最令国际声学界叹为观止的独特发声绝技是什么？", "options": ["只需迎风悬挂无需敲击就能自动发出交响乐声", "独特的“合瓦形”截面实现敲击正面与侧面发出两个清晰不同音高", "每口青铜钟的重量完全相同却能发出六十种不同声音", "它使用现代不锈钢合金浇筑所以两千多年绝不生锈"], "answer": "独特的“合瓦形”截面实现敲击正面与侧面发出两个清晰不同音高", "explanation_vi": "Thiết kế tiết diện dẹt hình ngói úp cho phép một quả chuông phát hai cao độ cách nhau quãng ba độc lập ('một chuông hai âm')."},
            {"q_cn": "与西方教堂常见的圆形吊钟相比，曾侯乙编钟在构造上有什么关键区别？", "options": ["西方圆形吊钟通常只能发出单一音高，而编钟呈扁圆合瓦形可发双音", "曾侯乙编钟体型比西方大教堂铜钟高出十倍以上", "西方吊钟是用木头雕刻的，编钟是用青铜铸造的", "曾侯乙编钟只能用来报时不能演奏复杂旋律"], "answer": "西方圆形吊钟通常只能发出单一音高，而编钟呈扁圆合瓦形可发双音", "explanation_vi": "Chuông tròn nhà thờ phương Tây gõ đâu cũng chỉ ra một âm, khác với biên chung hình ngói úp phát hai âm riêng biệt."},
            {"q_cn": "战国工匠除了掌控精密合金配比，还通过哪项精细工艺实现精准调音？", "options": ["在钟体表面涂抹厚厚一层天然松脂蜡", "在青铜钟壁内侧精细锉磨调音槽控制振动频率", "把铸好的编钟放进冰冷河水里浸泡十年", "在每口钟的顶部加装可旋转调节的金属螺丝"], "answer": "在青铜钟壁内侧精细锉磨调音槽控制振动频率", "explanation_vi": "Kiểm tra dao động laser cho thấy nghệ nhân thời Chiến Quốc mài rãnh chỉnh âm cực kỳ tinh vi ở mặt trong thành chuông."},
            {"q_cn": "文章说这套编钟“也能流畅演绎贝多芬的交响名曲”意在突出什么？", "options": ["贝多芬创作交响乐时曾亲自到湖北参观过编钟", "编钟音域宽广、十二半音齐备，具备极高超的现代音乐表现力", "先秦古人已经发明了现代五线谱与钢琴键盘", "音乐考古学家更喜欢用编钟演奏西方音乐而不爱演古曲"], "answer": "编钟音域宽广、十二半音齐备，具备极高超的现代音乐表现力", "explanation_vi": "Biên chung có âm vực rộng 5,5 quãng tám và đủ 12 bán âm, chứng minh trình độ âm học siêu việt của cổ nhân."}
        ]
    },
    {
        "id": "H6R-046", "topic": "Tâm lý học về hiệu ứng hào quang ngôn từ",
        "title_cn": "警惕语言包装里的“概念陷阱”",
        "passage": "在当代商业广告、职场汇报乃至公共讨论中，越来越多晦涩玄妙的新造术语和宏大抽象名词正铺天盖地涌入人们的视野——诸如“底层赋能”“生态闭环”“高维认知降维打击”“全链路颗粒度对齐”。乍听上去，这些词汇仿佛自带一种高深莫测的权威光环，令人肃然起敬；可若真停下来追问一句“这句话换成大白话，具体第一步该做什么、拿什么衡量成败”，不少侃侃而谈的演说者却瞬间支支吾吾、答非所问。语言哲学家乔治·奥威尔早在数十年前便犀利警示过这种现象：浮夸空洞的官僚腔与伪专业术语，往往不是为了更精确地传递思想，恰恰相反，它们常常被用来掩盖逻辑贫乏、回避责任边界，甚至制造一种拒外行于千里之外的虚假专业壁垒。真正的专业术语本应是提升同行沟通效率的精密压缩包——像医学里的“心肌梗死”或物理学的“熵增”，背后对应着严密可验证的客观定义；而充斥着空壳大词的“伪黑话”，本质上不过是给最朴素的常识强行套上一件华而不实的皇帝新衣。在团队协作与个人写作中，保持语言清澈诚实是一项极其稀缺的修养：敢于用平实准确的动词说清事实，敢于向听众坦言“我还不确定”而不是靠堆砌时髦概念虚张声势。因为唯有思维真正透彻明晰的人，才写得出干净有力、人人能懂的朴素好文字。",
        "questions": [
            {"q_cn": "乔治·奥威尔认为浮夸空洞的伪专业术语在现实中常被用来干什么？", "options": ["帮助普通大众在十秒内轻松理解深奥科学原理", "掩盖逻辑贫乏、回避责任并制造虚假的专业壁垒", "大幅提升跨部门团队之间的项目落地执行效率", "丰富现代汉语和英语的文学诗歌修辞宝库"], "answer": "掩盖逻辑贫乏、回避责任并制造虚假的专业壁垒", "explanation_vi": "Orwell cảnh báo thuật ngữ rỗng tuếch thường dùng để che giấu sự nghèo nàn logic, né trách nhiệm và tạo rào cản chuyên môn giả tạo."},
            {"q_cn": "作者如何区分“真正的专业术语”与空壳的“伪黑话”？", "options": ["字数越长、听起来越生僻的就一定是真专业术语", "真术语有严密可验证的客观定义能提效，伪黑话则是给常识穿空壳新衣", "真术语只出现在医学和物理课本中，商业领域全都是伪黑话", "只要被职场大多数人频繁挂在嘴边就自然变成了真术语"], "answer": "真术语有严密可验证的客观定义能提效，伪黑话则是给常识穿空壳新衣", "explanation_vi": "Thuật ngữ thật có định nghĩa khách quan chặt chẽ giúp tăng hiệu suất, còn 'lóng giả' chỉ khoác áo rỗng lên điều bình thường."},
            {"q_cn": "检测一段满口宏大概念的发言是否空洞的有效方法是什么？", "options": ["数一数整段发言里一共用了多少个四字成语", "追问换成大白话具体第一步做什么以及如何衡量成败", "观察发言者是否穿着正装站在大型投影屏幕前", "看台下听众是否因为听不懂而纷纷频频点头"], "answer": "追问换成大白话具体第一步做什么以及如何衡量成败", "explanation_vi": "Hỏi thẳng quy về lời bình dân bước 1 làm gì và đo kết quả ra sao sẽ lập tức bóc trần người nói sáo rỗng."},
            {"q_cn": "文章结尾赞赏的“语言清澈诚实”指的是怎样一种表达境界？", "options": ["用平实准确的语言直陈事实，不靠堆砌时髦概念虚张声势", "说话时永远只使用小学一年级学过的基础单音节词", "在正式商业汇报中刻意使用大量幽默网络段子", "为了显得谦虚在汇报时全程沉默拒绝发表任何看法"], "answer": "用平实准确的语言直陈事实，不靠堆砌时髦概念虚张声势", "explanation_vi": "Chỉ người tư duy thực sự thông suốt mới viết và nói được ngôn từ trong trẻo, chân thực, ai nghe cũng hiểu."}
        ]
    },
    {
        "id": "H6R-047", "topic": "Khoa học về công nghệ tái chế pin xe điện",
        "title_cn": "退役动力电池的“第二人生”",
        "passage": "随着全球新能源汽车产销量连续多年井喷式跃升，马路上飞驰的绿色牌照电动车已成寻常街景。然而，一块新能源车用锂电池在历经五至八年高频充放电后，当其最大储电容量衰减至初始值的八成左右，便不再适合满足高速行驶与长续航需求，必须从车上“退役”。面对即将迎来的百万吨级退役电池浪潮，倘若处置不当随意拆解丢弃，重金属与电解液不仅会造成严重土壤水体污染，还会白白浪费稀缺的锂、钴、镍战略金属。如何优雅安顿这些退役电池，正成为绿色出行产业链闭环的压轴考题。如今，产业界已经摸索出“先梯次利用、后再生拆解”的科学双阶段路径。首先，刚从汽车上退下来的电池远非彻底报废的废铁——它们依然保有约八成的完好储电能力！工程师通过智能检测算法精准筛查健康电芯并重新编组，将其降级应用于对体积重量不敏感的通信基站备用电源、风光电站储能集装箱以及低速园区物流车中，轻松开启长达五到十年的“第二人生”。待这批电池最终彻底耗尽使用寿命后，再送入高度自动化的物理分选与湿法冶金再生工厂，将锂、钴、镍等核心金属以超过九成五的高回收率提纯再生，重新锻造成崭新的车用电池正极材料。唯有打通从制造、服役到回收再生的绿色全生命周期，新能源汽车才能真正兑现对蓝天与大地的低碳承诺。",
        "questions": [
            {"q_cn": "新能源汽车动力电池一般衰减到什么程度时需要从车上“退役”？", "options": ["彻底充不进任何一度电完全报废之时", "最大储电容量衰减至初始值的八成左右时", "仅仅使用满一年无论容量多少必须强制更换", "电池外壳出现轻微划痕或灰尘污渍之时"], "answer": "最大储电容量衰减至初始值的八成左右时", "explanation_vi": "Sau 5–8 năm, khi dung lượng pin còn khoảng 80% ban đầu sẽ không đủ yêu cầu tốc độ/quãng đường xe điện nên cần 'nghỉ hưu'."},
            {"q_cn": "所谓“梯次利用”让退役动力电池开启“第二人生”的具体做法是什么？", "options": ["把旧电池重新贴上新标签继续装回豪华新车出售", "筛查重组完好电芯，转用于通信基站备电、电站储能与低速物流车", "直接将退役电池熔化成普通铁块用于修筑桥梁", "发给社区居民当作普通五号干电池装进电视遥控器"], "answer": "筛查重组完好电芯，转用于通信基站备电、电站储能与低速物流车", "explanation_vi": "Pin vẫn còn ~80% dung lượng nên được phân loại ghép lại làm nguồn dự phòng trạm viễn thông, kho lưu điện và xe tốc độ thấp."},
            {"q_cn": "在电池彻底耗尽寿命进入“再生拆解”阶段后，先进冶金工厂能达到怎样的回收效果？", "options": ["仅能勉强回收不到两成的塑料外壳", "能以超过九成五的高回收率提纯锂钴镍重制新电池材料", "只能填埋在深海海底等待数百年自然分解", "回收成本比直接开采原矿高出五十倍毫无商业可能"], "answer": "能以超过九成五的高回收率提纯锂钴镍重制新电池材料", "explanation_vi": "Nhà máy tái chế tự động và thủy luyện thu hồi >95% kim loại quý liti, coban, niken làm vật liệu cực dương pin mới."},
            {"q_cn": "作者认为打通动力电池全生命周期绿色回收体系的关键意义在于：", "options": ["避免生态污染与战略金属浪费，真正兑现绿色出行的低碳承诺", "让所有燃油汽车在明年立刻全部退出全球公路", "大幅缩短电动汽车每次快速充电所需的时间", "使电动汽车的零售价格比自行车还要便宜"], "answer": "避免生态污染与战略金属浪费，真正兑现绿色出行的低碳承诺", "explanation_vi": "Khép kín vòng đời pin vừa ngăn ô nhiễm và lãng phí kim loại hiếm vừa hiện thực hóa trọn vẹn cam kết giao thông xanh."}
        ]
    },
    {
        "id": "H6R-048", "topic": "Văn hóa kiến trúc cầu mái che truyền thống",
        "title_cn": "深山溪流上的“避风雨客厅”：廊桥",
        "passage": "在浙南闽北与湘黔桂交界的崇山峻岭之间，湍急清澈的山溪之上常能见到一种造型古朴优雅、极具东方韵味的传统木构建筑——风雨廊桥。与普通露天石桥不同，廊桥在稳固的拱形木架桥身之上，加盖了飞檐翘角、青瓦覆顶的木质长廊，两侧设有木质长凳与避雨挡板。远望过去，整座桥梁宛如一条凌空飞架的雅致长亭，将实用工程与山水诗意完美融为一体。古人为何要在偏远山区耗费巨资与工时为桥梁加盖屋顶呢？首先是精妙绝伦的力学与防腐考量：山区潮湿多雨，沉重瓦顶既如一把巨大的保护伞，遮挡了烈日暴晒与雨水直淋，让易朽的木拱桁架历经数百年依然坚韧如初；同时屋顶恰到好处的配重还能把木拱构件压得更加紧密咬合，大大增强了桥梁抵御山洪冲击的整体稳定性。更富有人情味的是，廊桥早已超越了单纯“过河通道”的物理功能，演变成了山区村落不可或缺的公共社交枢纽：烈日炎炎的农忙午后，挑担赶集的乡民在桥廊长凳上纳凉喝免费凉茶；突降暴雨时，过往行商在此避雨歇脚、互通远方见闻；每逢佳节，乡亲们更在宽敞桥亭里摆起长桌宴、唱起地方戏。一座桥既渡江河，也安顿人心，正是传统乡土建筑最动人的温度所在。",
        "questions": [
            {"q_cn": "在木拱廊桥上方加盖青瓦屋顶具有哪两重精妙的工程防护作用？", "options": ["方便鸟类在屋檐下筑巢并供游人登顶远眺", "遮风挡雨防腐延寿，同时以适当自重压紧木拱增强抗洪稳定性", "用来收集屋顶雨水直接向桥下农田自动灌溉", "为了遮挡河面反光防止过桥马匹受惊奔跑"], "answer": "遮风挡雨防腐延寿，同时以适当自重压紧木拱增强抗洪稳定性", "explanation_vi": "Mái ngói vừa che nắng mưa chống mục khung gỗ vừa tạo tải trọng nén ép giúp kết cấu vòm gỗ khít chặt chống lũ."},
            {"q_cn": "文中为什么把山区廊桥形象地称作“避风雨客厅”？", "options": ["因为当地富商把自家客厅的红木家具搬进了桥上", "它超越通行功能，成为乡民纳凉、避雨、议事宴饮与唱戏的公共客厅", "每座廊桥都装有封闭防盗门仅供本族长老居住", "因为廊桥内部被隔成了十几个收费住宿的客房"], "answer": "它超越通行功能，成为乡民纳凉、避雨、议事宴饮与唱戏的公共客厅", "explanation_vi": "Cầu có mái che là không gian sinh hoạt chung nơi dân làng nghỉ mát, uống trà, tránh mưa, mở tiệc lễ hội và hát tuồng."},
            {"q_cn": "文章提到风雨廊桥主要集中分布在我国哪些地理区域？", "options": ["干旱少雨的西北大漠戈壁地带", "浙南闽北与湘黔桂交界的崇山峻岭溪流之上", "一望无际的东北冰雪平原大江之上", "青藏高原海拔五千米以上的永久冰川区"], "answer": "浙南闽北与湘黔桂交界的崇山峻岭溪流之上", "explanation_vi": "Câu đầu nêu rõ phân bố tại vùng núi sông suối Nam Chiết Giang, Bắc Phúc Kiến và giáp ranh Hồ Nam–Quý Châu–Quảng Tây."},
            {"q_cn": "作者在结尾用“一座桥既渡江河，也安顿人心”赞美了什么？", "options": ["传统乡土建筑兼顾工程智慧与公共人情温度的双重魅力", "现代钢筋混凝土大桥在跨度上远远不如古代木拱桥", "山区村民过于依赖廊桥而不愿修建现代化高速公路", "古代工匠修建廊桥时只看重华丽装饰不计较实用性"], "answer": "传统乡土建筑兼顾工程智慧与公共人情温度的双重魅力", "explanation_vi": "Câu chốt ngợi ca kiến trúc dân gian truyền thống hài hòa tuyệt mỹ giữa kỹ thuật bền bỉ và hơi ấm tình người cộng đồng."}
        ]
    },
    {
        "id": "H6R-049", "topic": "Khoa học về độ chính xác của đồng hồ nguyên tử",
        "title_cn": "三百亿年不差一秒的“时间标尺”",
        "passage": "人类计量时间的脚步，始终与文明跃迁同频共振。从远古先民仰观日晷投影、倾听铜壶滴漏，到工业时代依靠摆轮游丝滴答运转的精密机械钟，再到石英晶体每秒振动三万多次的电子表，人类一步步把时间的误差从几十分钟压缩到了每年几秒。然而进入卫星导航、深空探测与高频金融交易的现代信息社会，哪怕百万分之一秒的微小偏差，就足以让卫星定位偏出整整三百米，导致飞机偏离跑道或自动驾驶系统失灵。为了打造终极精准的“时间标尺”，物理学家把目光投向了微观世界的永恒节拍——原子钟。与容易受温度、湿度、重力变化和机械磨损影响的摆钟不同，同一种元素原子在不同能级之间跃迁时所吸收或释放的电磁波频率，是由宇宙基本物理常数严格锁定的，无论身处地球两极还是遥远外太空都恒定不变。如今，人类已从第一代微波铯原子钟跨越至更前沿的光学晶格原子钟，后者每秒钟的振荡节拍高达数百万亿次，精度达到惊人的“运行三百亿年误差不足一秒”——比整个宇宙诞生至今的年龄还要长出一倍多！这些静静运转在国家授时中心与北斗导航卫星内部的微观心脏，正为全社会的电网同步、通信基站、射电天文联网乃至检验爱因斯坦广义相对论提供着看不见却片刻不可或缺的精准节拍。",
        "questions": [
            {"q_cn": "在现代卫星导航系统中，百万分之一秒的时间误差会造成多大程度的后果？", "options": ["几乎没有任何察觉得到的影响", "足以导致卫星定位偏离三百米，危及航行与自动驾驶安全", "只会让手机屏幕上的时钟显示慢一分钟", "会导致人造卫星立刻脱离轨道坠落地球"], "answer": "足以导致卫星定位偏离三百米，危及航行与自动驾驶安全", "explanation_vi": "Sai số chỉ một phần triệu giây đã làm định vị vệ tinh lệch tới 300 mét, gây mất an toàn hàng không và xe tự lái."},
            {"q_cn": "原子钟为何能彻底摆脱温度、机械磨损带来的走时误差？", "options": ["因为原子钟外壳涂有永不导热的太空陶瓷层", "它依托宇宙物理常数锁定的原子能级跃迁频率作为永恒节拍", "它每天会自动连接互联网校对太阳升起的时间", "原子钟内部没有电磁波只依靠纯手工打磨的齿轮"], "answer": "它依托宇宙物理常数锁定的原子能级跃迁频率作为永恒节拍", "explanation_vi": "Tần số dịch chuyển mức năng lượng nguyên tử được khóa cứng bởi hằng số vật lý vũ trụ, bất biến dù ở đâu."},
            {"q_cn": "新一代光学晶格原子钟目前的计时精度达到了怎样惊人的水平？", "options": ["连续运行一百年误差不超过一分钟", "连续运行三百亿年误差不足一秒，超过宇宙现有年龄两倍", "连续运行一万年误差刚好等于十秒", "只能精准保持一天次日必须人工重新校准"], "answer": "连续运行三百亿年误差不足一秒，超过宇宙现有年龄两倍", "explanation_vi": "Đồng hồ nguyên tử mạng quang đạt độ chính xác vận hành 30 tỷ năm mới sai chưa đầy 1 giây."},
            {"q_cn": "以下哪项应用未在文章中被列为原子钟服务的现代领域？", "options": ["北斗卫星导航与通信基站同步", "电网精准同步与射电天文联网", "在实验室检验爱因斯坦广义相对论", "直接控制古代日晷的影子长短变化"], "answer": "直接控制古代日晷的影子长短变化", "explanation_vi": "Bài liệt kê vệ tinh Bắc Đẩu, trạm viễn thông, lưới điện, thiên văn vô tuyến và kiểm chứng thuyết tương đối, không hề kiểm soát đồng hồ mặt trời."}
        ]
    },
]

# --- Embedded: part_hsk6_read_d.py ---
# HSK 6 Deep Reading Passages Part D: 16 passages (H6R-050 .. H6R-065)

HSK6_READ_D = [
    {
        "id": "H6R-050", "topic": "Tâm lý học về nghệ thuật đặt câu hỏi mở",
        "title_cn": "好问题如何推开深度对话的大门",
        "passage": "在日常社交、课堂教学乃至跨部门协作中，很多人把“会说话”简单等同于口若悬河、金句频出，却往往忽略了另一种更安静却更具穿透力的沟通素养——提出高质量的开放式问题。心理学观察发现，大多数对话之所以迅速陷入干巴巴的冷场，常常是因为发问者习惯连珠炮似地抛出只需回答“是”或“不是”的封闭式问题，比如“你喜欢这份工作吗？”“周末玩得开心吗？”，对方礼貌回复一个字后，谈话便立刻走到尽头。高明的提问者则擅长将封死的句号变成引人探索的问号：把“工作还顺心吗”换成“最近手头项目里哪一块让你觉得最有挑战也最过瘾？”，把“这趟旅行好玩吗”换成“路上有没有遇到什么超出攻略预料的意外惊喜？”。这种开放式提问传递出两层微妙的善意信号：第一，我并非例行公事地敷衍寒暄，而是真正对你的独特视角充满好奇；第二，我把对话的主导权温和交给了你。更神奇的是，大脑在回答深度开放问题时，会启动检索故事与提炼观点的神经奖赏回路，对方不仅乐于侃侃而谈，事后往往还会对那位几乎没怎么夸耀自己的提问者留下极佳印象——因为人人内心深处都渴望被真正看见与听懂。与其绞尽脑汁展示自己有多博学，不如怀着赤诚的好奇心，问出一个值得对方停下来微笑沉思的好问题。",
        "questions": [
            {"q_cn": "根据文章，为什么很多日常聊天容易迅速陷入干巴巴的冷场？", "options": ["发问者频繁抛出只需回“是/否”的封闭式问题切断了展开空间", "说话者没有在对话中引用足够多的古代名人名言", "现代年轻人普遍患有严重的社交恐惧症拒绝开口", "话题涉及太多深奥的学术理论导致对方听不懂"], "answer": "发问者频繁抛出只需回“是/否”的封闭式问题切断了展开空间", "explanation_vi": "Câu hỏi đóng dạng có/không khiến đối phương trả lời ngắn một từ rồi câu chuyện rơi vào bế tắc."},
            {"q_cn": "将“这趟旅行好玩吗”改成询问“超出攻略预料的意外惊喜”有什么妙处？", "options": ["可以趁机打听对方这次旅行一共花了多少钱", "激发对方讲述独特故事并传递出真诚倾听的好奇心", "能迅速检验对方出门前有没有认真做旅行攻略", "让对方觉得不知如何回答从而尽早结束尴尬聊天"], "answer": "激发对方讲述独特故事并传递出真诚倾听的好奇心", "explanation_vi": "Câu hỏi mở khơi gợi kể câu chuyện thú vị và thể hiện sự tò mò chân thành, trao quyền chủ động cho người nghe."},
            {"q_cn": "为什么善于提出好问题的人即便自己说话不多，也常给对方留下极佳印象？", "options": ["因为对方回答开放问题时获得被真正看见和听懂的愉悦感", "因为说话少的人看起来格外神秘且地位很高", "因为回答问题消耗体力会让对方忘记评价发问者", "因为心理学证明人们只喜欢沉默不语的倾听机器"], "answer": "因为对方回答开放问题时获得被真正看见和听懂的愉悦感", "explanation_vi": "Trả lời câu hỏi mở kích hoạt mạch phần thưởng thần kinh và đáp ứng khao khát sâu xa được lắng nghe thấu hiểu."},
            {"q_cn": "这篇短文最核心的主旨是：", "options": ["社交场合应当尽量展示自己的渊博学识压倒对方", "怀揣真诚好奇提出开放式好问题是建立深度联结的金钥匙", "封闭式问题在任何生活工作场景下都应该被彻底禁用", "口才不好的人永远无法成为受人欢迎的沟通高手"], "answer": "怀揣真诚好奇提出开放式好问题是建立深度联结的金钥匙", "explanation_vi": "Đặt câu hỏi mở chân thành tạo nên đối thoại sâu sắc và thiện cảm mạnh hơn hẳn việc cố phô trương kiến thức."}
        ]
    },
    {
        "id": "H6R-051", "topic": "Khoa học về công nghệ bảo tồn hạt giống toàn cầu",
        "title_cn": "深埋北极冻土下的“人类种子银行”",
        "passage": "在距离北极点仅约一千三百公里的挪威斯瓦尔巴群岛上，冰川覆盖的砂岩山腹深处隐藏着一座外形极具科幻感的建筑——全球种子库，世人常敬畏地称它为人类粮食安全的“诺亚方舟”。走进深入山体一百二十多米的坚固隧道，库内常年保持在零下十八摄氏度的极寒环境，一排排高耸的金属货架上整整齐齐存放着来自世界各地的超过一百万份农作物种子样本，涵盖了数以万计的水稻、小麦、玉米、高粱与珍稀地方豆类品种。全球已有上千座国家与地方级种质资源库，为何还要不远万里在极地修建这样一座终极备份库呢？答案写满在沉重的历史教训里：一场突如其来的区域战乱、一次摧毁电力设施的强震海啸，甚至是一次经费断裂导致的冷库停电，都可能让某个地区历经数千年选育出的独特抗旱或抗病农作物基因瞬间永久灭绝。而斯瓦尔巴群岛远离地震带、地势高出海平面一百多米无惧冰川融水淹没，即便未来遭遇极端断电故障，包裹山体的千年永久冻土也能宛如天然超级冰柜般继续守护种子安然沉睡数十年。事实上，这座备份库并非只在假想末日才派上用场——几年前中东某农业研究中心的种子库因战火受损，正是依靠从斯瓦尔巴提取回当年备份的耐旱小麦与大麦种子，才得以在异地迅速重启育种研究。保护农业生物多样性，守住的不只是田野里的几粒种子，更是人类应对未来气候突变与粮食危机的最后一道生命防线。",
        "questions": [
            {"q_cn": "人类在世界各地已有上千座种质库的情况下，为何仍要修建斯瓦尔巴全球种子库？", "options": ["因为各国地方种质库只保存花卉种子不保存粮食作物", "作为终极异地灾难备份，防范战乱、天灾或断电致珍稀基因永绝", "为了垄断全世界所有农民每年春耕购买种子的市场", "因为北极冻土里种出的水稻产量比热带高出十倍"], "answer": "作为终极异地灾难备份，防范战乱、天灾或断电致珍稀基因永绝", "explanation_vi": "Kho hạt giống toàn cầu đóng vai trò bản sao lưu cuối cùng phòng chiến tranh, động đất, sóng thần hay mất điện hủy diệt nguồn gen quý."},
            {"q_cn": "选址在挪威斯瓦尔巴群岛山腹深处具备哪些得天独厚的自然安全优势？", "options": ["远离地震带、海拔高防淹没，且永久冻土能在断电时持续保冷", "当地常年温暖如春且紧邻全球最繁忙的国际航空枢纽", "群岛上拥有丰富的石油资源可免费供应无限电力", "山体内部天然充满能够让种子永不发芽的特殊气体"], "answer": "远离地震带、海拔高防淹没，且永久冻土能在断电时持续保冷", "explanation_vi": "Xa vành đai động đất, cao trên mực nước biển hơn 100m tránh ngập và băng vĩnh cửu giữ lạnh tự nhiên nhiều thập kỷ ngay cả khi mất điện."},
            {"q_cn": "文中举中东某农业研究中心提取备份种子的真实案例是为了说明：", "options": ["斯瓦尔巴种子库只在中东地区才允许免费提取使用", "这座种子库在现实灾祸中已切实发挥出挽救育种血脉的关键作用", "所有农作物种子存入北极冷库后都会失去发芽能力", "耐旱小麦和大麦是目前全球仅存的两种粮食作物"], "answer": "这座种子库在现实灾祸中已切实发挥出挽救育种血脉的关键作用", "explanation_vi": "Không chỉ cho kịch bản tận thế giả định, kho hạt đã thực sự cứu sống chương trình lai tạo lúa mì chịu hạn sau chiến sự Trung Đông."},
            {"q_cn": "文章结尾强调保护农作物种子多样性的终极意义是什么？", "options": ["让超市货架上的面包品牌看起来更加琳琅满目", "为人类抵御未来气候剧变与粮食危机筑牢最后一道生命防线", "把现代高产杂交作物全部替换回产量低下的远古野生草籽", "证明北极地区比赤道地区更适合大规模发展农业"], "answer": "为人类抵御未来气候剧变与粮食危机筑牢最后一道生命防线", "explanation_vi": "Bảo vệ đa dạng gen cây trồng là tuyến phòng thủ sinh tồn tối hậu của nhân loại trước biến đổi khí hậu và khủng hoảng lương thực."}
        ]
    },
    {
        "id": "H6R-052", "topic": "Kỹ nghệ chế tác giấy dó và phục chế tranh cổ",
        "title_cn": "揭裱之间：书画装裱师的指尖功夫",
        "passage": "书画界素有“三分画，七分裱”的行话，一幅历代传世的水墨名作之所以能历经数百年卷舒展阅而纸张平整、墨韵宛然，背后离不开古书画装裱修复师隐于幕后的绝妙手艺。走进故宫或省博物馆幽静的修画室，你会发现这门看似文雅的技艺，实则处处考验着近乎严苛的专注力与毫厘微操。面对一幅霉斑遍布、虫蛀如网、薄如蝉翼的明清旧画，修复的第一道险关便是“洗画与揭命纸”——修复师先用温水轻柔润湿画心，清除百年积尘与酸性黄渍，随后用指腹蘸着微弱水汽，把紧贴在画芯背面已经发脆老化的旧托纸一丝丝搓揭下来。这一步堪称“走钢丝”：力道稍重半分，画作背面的纸纤维便可能被搓穿伤及正面珍贵墨迹；力道太轻又无法剥离隐患。紧接着是堪称“微创外科手术”的“全色与接笔”：修复师必须亲手挑选年代、帘纹和纤维质感与原画极度近似的古旧手工皮纸补全破洞，再调配天然矿物植物颜料，顺着原画家的笔势气息把残缺的线条轻轻补齐。现代文物修复界严守“修旧如旧、最小干预与可逆性”三大铁律——修复师绝不追求把一幅古画刷得像刚出炉的新画一样刺眼，更绝不允许喧宾夺主篡改原作者意境，所用天然小麦淀粉浆糊甚至要保证一百年后后人仍可轻松用水揭下重修。把一生光阴悄悄隐匿在名家落款背后，这份甘为人梯的敬畏与沉静，恰是中华匠人精神最动人的注脚。",
        "questions": [
            {"q_cn": "在古书画修复流程中，为什么“揭命纸”这一步骤被形容为“走钢丝”？", "options": ["修复师需要站在高高的脚手架上悬空操作", "必须凭指腹精准控制力道剥离老化旧托纸，稍重即会搓穿伤及正面墨迹", "需要使用锋利的高速电锯切开装裱木框", "必须在零下十度的低温冷库里完成清洗"], "answer": "必须凭指腹精准控制力道剥离老化旧托纸，稍重即会搓穿伤及正面墨迹", "explanation_vi": "Lột giấy lót cũ mục ngay sát mặt sau tranh mỏng như cánh ve đòi hỏi lực đầu ngón tay chuẩn xác từng chút để không làm thủng nét mực."},
            {"q_cn": "现代古书画文物修复必须严格遵循哪三大职业铁律？", "options": ["越亮越新、大面积重画与永久胶水封死", "修旧如旧、最小干预与可逆性原则", "机器批量处理、统一尺幅与彻底漂白纸面", "自由发挥创意、增添色彩与重题落款"], "answer": "修旧如旧、最小干预与可逆性原则", "explanation_vi": "Ba nguyên tắc vàng: phục chế giữ nét cổ, can thiệp tối thiểu và có thể đảo ngược (dùng hồ bột mì tự nhiên trăm năm sau vẫn gỡ được)."},
            {"q_cn": "修复师使用天然小麦淀粉浆糊而非强力现代化学胶水的深意是什么？", "options": ["因为博物馆买不起价格昂贵的现代化工胶水", "确保修复过程温和无酸且具备可逆性，百年后仍可无损揭下重修", "小麦浆糊干燥后会散发出浓烈的花香气味", "强力化学胶水在常温下完全无法粘住纸张"], "answer": "确保修复过程温和无酸且具备可逆性，百年后仍可无损揭下重修", "explanation_vi": "Hồ tinh bột lúa mì tự nhiên đảm bảo tính khả nghịch, giúp thế hệ trăm năm sau vẫn dễ dàng thấm nước tháo tu bổ lại."},
            {"q_cn": "文章结尾赞颂古书画修复师具有怎样可贵的精神品质？", "options": ["渴望名利双收、急于在古画上留下个人大名", "甘隐幕后、敬畏原作且沉静执着的匠人情怀", "墨守成规拒绝了解任何现代科学检测手段", "认为装裱技艺的价值完全凌驾于画家创作之上"], "answer": "甘隐幕后、敬畏原作且沉静执着的匠人情怀", "explanation_vi": "Lặng lẽ dành cả đời đứng sau tên tuổi danh họa với lòng kính cẩn và trầm tĩnh là điểm sáng của tinh thần nghệ nhân."}
        ]
    },
    {
        "id": "H6R-053", "topic": "Kinh tế học về du lịch chậm đường thủy",
        "title_cn": "重拾“慢渡时光”：内河邮轮与水上微旅行",
        "passage": "曾几何时，人们提起邮轮旅行，脑海里立刻浮现出高达十几层甲板、载客数千人的海上巨无霸。然而近几年，一种体量小巧优雅、沿着长江三峡、京杭运河与珠江水系徐徐航行的“内河精品文化游轮”正悄然成为资深旅行者的新宠。与在茫茫外海航行多日、满眼唯有海天一色的大邮轮不同，内河游轮由于船体吃水浅、航道平缓，几乎毫无颠簸晕船之忧，更能直接驶入历史名城的核心古码头。白天，游客在轻柔水声中醒来，推开阳台门便是两岸连绵翠峰或粉墙黛瓦的千年古镇，上岸跟随文史学者深入探访非遗作坊、石窟造像与茶山果园；傍晚回到船上，不必疲于奔命地反复打包行李换酒店，只需手捧清茶坐在甲板迎着江风看落日熔金，夜间还可欣赏本地戏曲名家带来的小型沙龙演出。更值得称道的是，新一代国产内河游轮正全面迈向绿色低碳转型，多艘纯电动零排放游船相继投入运营，彻底告别了昔日柴油发动机的轰鸣黑烟，实现了“人在画中游，船在水上静”的诗意体验。当旅游消费从匆忙赶场式“到此一游”升级为沉浸舒缓的文化深呼吸，蜿蜒千里的中华内河正重新焕发出迷人的当代生活魅力。",
        "questions": [
            {"q_cn": "与传统远洋巨型海轮相比，内河精品文化游轮最突出的航行体验优势是什么？", "options": ["载客人数超过一万人且娱乐赌场规模更大", "航道平缓不易晕船，能直抵名城古码头且沿岸风景不断变幻", "航行速度比高速铁路和民航客机还要快", "全年二十四小时只在茫茫深海行驶绝不靠岸"], "answer": "航道平缓不易晕船，能直抵名城古码头且沿岸风景不断变幻", "explanation_vi": "Du thuyền sông nước êm ít say sóng, cập thẳng bến cổ trung tâm thành phố lịch sử và mở cửa là thấy núi non cổ trấn."},
            {"q_cn": "内河游轮为深度文化游客省去了哪一项传统跟团游常见的劳累烦恼？", "options": ["不用再花钱购买任何沿途景区门票", "无需每天清晨匆忙打包行李并频繁更换酒店", "彻底免除了上岸步行的所有户外活动", "不需要提前办理身份证或车船票预约"], "answer": "无需每天清晨匆忙打包行李并频繁更换酒店", "explanation_vi": "Khách trở về tàu mỗi tối như khách sạn di động nên không phải đóng gói hành lý và đổi khách sạn liên tục."},
            {"q_cn": "新一代国产内河游轮在环保技术升级方面取得了什么亮眼进展？", "options": ["全面采用传统高硫重油以增强轮船动力", "多艘纯电动零排放游船投入运营，告别噪音与黑烟", "取消所有船用动力改回完全依靠人工划桨前行", "把船体全部改用轻质泡沫塑料制造"], "answer": "多艘纯电动零排放游船投入运营，告别噪音与黑烟", "explanation_vi": "Nhiều du thuyền chạy điện hoàn toàn không phát thải đưa vào vận hành, xóa bỏ tiếng ồn và khói đen động cơ diesel."},
            {"q_cn": "作者认为内河精品游轮走红背后折射出怎样的旅游消费趋势？", "options": ["大众旅游正从走马观花式打卡转向沉浸舒缓的深度文化体验", "越来越多的游客因为恐高彻底拒绝乘坐飞机和高铁", "传统海滨度假和远洋邮轮已经全面退出旅游市场", "内河游轮因为票价极低只面向退休老年群体"], "answer": "大众旅游正从走马观花式打卡转向沉浸舒缓的深度文化体验", "explanation_vi": "Xu hướng du lịch đang chuyển dịch từ chạy sô check-in sang trải nghiệm văn hóa chậm rãi, sâu lắng."}
        ]
    },
    {
        "id": "H6R-054", "topic": "Khoa học về sự đồng bộ ngôn ngữ cơ thể",
        "title_cn": "微小的“变色龙效应”如何拉近陌生人距离",
        "passage": "坐在咖啡馆里留心观察邻桌两三位聊得投机的好友，你会发现一个极为有趣却鲜少被当事人察觉的现象：当其中一人托起下巴微微前倾时，不到几秒钟，对面那人也会不自觉地摆出相似的倾听姿态；一人端起茶杯轻抿一口，另一人很快也跟着拿起水杯。社会心理学家坦尼娅·查特朗与约翰·巴格通过精密的隐藏镜头行为实验证实，人类天生具有一种无意识模仿互动对象姿势、语速与手势节奏的本能，他们将其形象地命名为“变色龙效应”。实验结果更加令人惊奇：当受试者在不知情的情况下，与一位被安排自然轻度模仿自己坐姿与语调的陌生伙伴合作完成拼图任务后，受试者对这位伙伴的好感度、信任感与顺畅评分竟然显著高于对照组，甚至更愿意在实验结束后主动帮忙捡起对方掉落的笔或参与公益捐助。演化心理学认为，这种细腻的非语言同步机制是人类祖先在群居协作中形成的情感黏合剂——它在潜意识里温柔地向对方传递“我们节奏一致、彼此安全友好”的信号。不过专家也幽默地提醒切忌东施效颦：如果刻意僵硬、毫无延迟地像照镜子一样机械重复对方的每一个小动作，一旦被对方识破，不仅毫无亲和力可言，反而会立刻引发强烈反感与戒备。真正高超的亲和力并非拙劣的演技技巧，而是源于发自内心的专注投入——当你真心实意地沉浸在倾听之中时，身体的自然共振便会水到渠成地发生。",
        "questions": [
            {"q_cn": "心理学中的“变色龙效应”具体指的是哪一种人际互动现象？", "options": ["人们在不同场合会自动更换不同颜色的衣服", "人在融洽互动中会无意识地自然模仿对方的姿势、语速与手势", "善于伪装的骗子能迅速模仿任何陌生人的签名字迹", "人类眼睛会随咖啡馆灯光强弱自动改变瞳孔色彩"], "answer": "人在融洽互动中会无意识地自然模仿对方的姿势、语速与手势", "explanation_vi": "Hiệu ứng tắc kè hoa chỉ bản năng vô thức bắt chước nhẹ nhàng tư thế, nhịp nói và cử chỉ của người đối thoại ăn ý."},
            {"q_cn": "实验表明适度的自然同步模仿会带来怎样的正面社交效应？", "options": ["显著提升互动对象的好感度、信任感乃至利他助人意愿", "能促使陌生人在五分钟内把全部银行卡密码告诉你", "能够大幅加快双方共同完成复杂数学试卷的速度", "会降低双方的语言交流频率让房间彻底安静"], "answer": "显著提升互动对象的好感度、信任感乃至利他助人意愿", "explanation_vi": "Đối phương tăng thiện cảm, tin tưởng và thậm chí sẵn lòng giúp đỡ hành động thiện ý sau buổi tương tác."},
            {"q_cn": "心理专家为什么提醒人们在社交中切忌“刻意僵硬地机械模仿”？", "options": ["因为模仿他人坐姿容易导致严重的腰椎和颈椎拉伤", "一旦被对方识破显得做作虚假，反而会招致强烈反感与戒备", "机械模仿会违反心理学实验的隐私保护条款", "刻意模仿只对亲密家人有效对陌生人完全无效"], "answer": "一旦被对方识破显得做作虚假，反而会招致强烈反感与戒备", "explanation_vi": "Nếu bắt chước cứng nhắc như soi gương bị phát hiện sẽ phản tác dụng, gây khó chịu và đề phòng."},
            {"q_cn": "作者在结尾指出建立自然和谐身体共振的真正源泉是什么？", "options": ["对着镜子每天苦练两小时标准微笑和手势角度", "发自内心地专注倾听与真诚投入交流本身", "在见面之前提前背诵一百条社交心理学操作秘籍", "刻意模仿电影明星的走路姿态与说话嗓音"], "answer": "发自内心地专注倾听与真诚投入交流本身", "explanation_vi": "Sự đồng điệu tự nhiên không đến từ diễn xuất gượng ép mà tự chảy ra khi ta lắng nghe chân thành."}
        ]
    },
    {
        "id": "H6R-055", "topic": "Khoa học bảo vệ nguồn nước bằng thực vật thủy sinh",
        "title_cn": "用一片芦苇荡净化一座城的废水",
        "passage": "在常规认知里，治理城市生活污水和工业尾水必然离不开高耸的钢筋水泥沉淀池、轰鸣耗电的曝气风机以及源源不断投入的化学絮凝药剂。然而，走在许多生态示范新城的河畔，你会惊讶地发现一座座水清岸绿、白鹭翩跹的开放式湿地公园，竟同时承担着深度净化城市尾水的硬核环保重任——这便是环境工程界大力推崇的“人工湿地生态净水系统”。与传统污水处理厂高度依赖电力与化学药剂不同，人工湿地巧妙复制并强化了大自然亿万年演化出的自净流水线。工程人员先在浅池底部按精密级配铺设鹅卵石、沸石与火山岩填料层，再在表层密植芦苇、香蒲、美人蕉与沉水苦草等本土耐污植物。当经过初步处理的城市尾水缓缓漫过这片生机盎然的植物根系迷宫时，物理、化学与生物三重净化魔法便同步启动：多孔石料如细密滤网截留悬浮颗粒并吸附磷元素；发达的水生植物根系不断向泥土输送氧气，为数以亿计附着生长的硝化与反硝化微生物群落提供理想栖息地，由微生物把引发水华的氮磷营养盐彻底分解转化；而植物本身也会高效吸收养分茁壮生长，定期收割的芦苇秆还能加工成环保纸浆或生物质燃料。经过人工湿地温柔洗礼的清流，水质常能跃升至地表景观水甚至农灌优等标准，且日常运维能耗仅为传统深度处理工艺的三分之一。以自然之道养自然，让治污工程化作市民触手可及的诗意公园，正是当代生态工程最高级的浪漫。",
        "questions": [
            {"q_cn": "人工湿地生态净水系统与传统化学污水处理厂相比最突出的优势是什么？", "options": ["完全无需铺设任何地下进出水管网", "低能耗少药剂、依托自然生态自净且兼具城市公园景观价值", "只需十平方米面积就能处理一千万人口城市的全部工业废液", "能够在一秒钟内把剧毒化工废料直接变成瓶装矿泉水"], "answer": "低能耗少药剂、依托自然生态自净且兼具城市公园景观价值", "explanation_vi": "Đất ngập nước nhân tạo tốn chỉ 1/3 năng lượng vận hành, ít hóa chất và vừa lọc nước vừa là công viên sinh thái đẹp."},
            {"q_cn": "在人工湿地的三重净化机制中，附着在植物根系上的庞大微生物群落起什么核心作用？", "options": ["直接吃掉水面上漂浮的大型塑料饮料瓶", "分解转化容易引发水华污染的氮磷营养盐", "负责每天把湿地里的鹅卵石搬运清洗一遍", "把水中的氧气全部抽干以阻止水草过度繁殖"], "answer": "分解转化容易引发水华污染的氮磷营养盐", "explanation_vi": "Hệ vi sinh vật nitrat hóa bám quanh rễ cây phân giải triệt để muối nitơ, phốt pho gây tảo nở hoa."},
            {"q_cn": "关于人工湿地里茁壮成长的芦苇等水生植物，定期收割后如何处理？", "options": ["全部就地焚烧制造草木灰撒回河道", "可加工转化为环保纸浆或生物质燃料实现资源循环", "必须作为剧毒危险废物运往沙漠深埋", "任其腐烂在水底堆积以增加湿地泥土厚度"], "answer": "可加工转化为环保纸浆或生物质燃料实现资源循环", "explanation_vi": "Cây sậy thu hoạch định kỳ được chế biến thành bột giấy xanh hoặc nhiên liệu sinh khối khép kín tài nguyên."},
            {"q_cn": "最适合作为这篇科普说明文主旨的一句话是：", "options": ["人工湿地以自然自净之力实现低耗治污与城市美学双赢", "传统污水处理厂因污染严重应当在明天全部拆除关闭", "只有南方多雨城市才能种植芦苇和美人蕉等水生植物", "种植观赏花卉比治理城市生活污水更加紧迫重要"], "answer": "人工湿地以自然自净之力实现低耗治污与城市美学双赢", "explanation_vi": "Bài ca ngợi nghệ thuật kỹ thuật sinh thái lấy sức tự nhiên để xử lý nước thải chi phí thấp đồng thời kiến tạo cảnh quan đô thị."}
        ]
    },
    {
        "id": "H6R-056", "topic": "Lịch sử khoa học mật mã và ngôn ngữ",
        "title_cn": "频率分析：从一篇诗歌看穿加密信件的秘密",
        "passage": "在两千余年的古典密码史上，流传最广的加密方法莫过于“单表替换密码”——如古罗马凯撒大帝惯用的移位加密，把字母表里的每个字母固定后移三位，让清晰军情变成外人眼中的天书乱码。漫长岁月里，人们一度深信只要把二十六个字母随机彻底打乱重新配对，密文便拥有天文数字般的组合可能，绝难被敌方强行破解。然而公元九世纪，阿拉伯杰出的百科全书式学者阿尔·金迪仅凭对日常语言的敏锐统计观察，一举击穿了这座看似牢不可破的密码堡垒。他研读大量文献时发现，任何自然语言中，各个字母或汉字的出现概率从来不是平均分配的——英文文本里字母E出现频次高达近百分之十三，其次是T、A、O，而Q、X、Z极为稀少；汉语文献里，“的、一、是、了、在”等常用虚词也稳居词频榜首。只要截获的密文篇幅足够长，破译者无需盲目穷举密钥，只需耐心统计密文中各符号出现次数排序，再对照该语言的天然字母频率表逐一比对，最高频符号多半对应高频字母，结合双字母组合与常见冠词顺藤摸瓜，整封密信很快水落石出。这项开创性的“频率分析法”不仅奠定了现代密码分析学与数理统计的基石，也揭示了深邃的语言学真相：看似自由灵动的人类表达背后，始终潜藏着极其稳固的统计规律。",
        "questions": [
            {"q_cn": "在公元九世纪以前，人们为何一度坚信随机打乱字母表的替换密码难以破解？", "options": ["因为当时纸张珍贵密信写完后立刻就被烧毁", "觉得二十六个字母随机重排组合数如天文数字无法穷举", "因为古代学者普遍缺乏基本的算术加减乘除能力", "因为单表替换密码必须依靠大型蒸汽机才能加密"], "answer": "觉得二十六个字母随机重排组合数如天文数字无法穷举", "explanation_vi": "Hoán vị ngẫu nhiên 26 chữ cái tạo ra số tổ hợp khổng lồ khiến người xưa tưởng không thể dò ra nổi."},
            {"q_cn": "阿拉伯学者阿尔·金迪发明“频率分析法”所依赖的核心语言规律是什么？", "options": ["所有人类语言里每个字母的出现次数都绝对完全相等", "任何自然语言中字母或高频虚词的出现概率分布极度不均且高度稳定", "密信开头第一句话永远是固定的问候语", "不同国家的人写军情密信时字迹大小各不相同"], "answer": "任何自然语言中字母或高频虚词的出现概率分布极度不均且高度稳定", "explanation_vi": "Phân bố xác suất chữ cái (như E, T, A, O trong tiếng Anh hay 的, 一, 是 trong tiếng Trung) cực kỳ không đều và ổn định."},
            {"q_cn": "要顺利运用频率分析法破译一封单表替换密信，文章提到一项必要条件是什么？", "options": ["必须提前知道发信人的真实姓名和年龄", "截获的密文篇幅需要足够长以便统计出稳定的频率分布", "密信必须是用古罗马拉丁语而非阿拉伯语书写的", "必须使用现代超级计算机连续运算十年"], "answer": "截获的密文篇幅需要足够长以便统计出稳定的频率分布", "explanation_vi": "Bản mã thu được phải đủ dài để phân bố tần suất ký hiệu khớp sát với bảng tần suất tự nhiên của ngôn ngữ."},
            {"q_cn": "这篇科学史短文在结尾点出的深邃语言学洞察是什么？", "options": ["人类语言表达应当刻意把每个字用得一样频繁以防泄密", "看似自由灵动的自然语言深处潜藏着极其稳固的统计规律", "现代电子加密技术至今依然无法抵御九世纪的频率分析法", "数理统计学对现代语言学研究没有任何参考价值"], "answer": "看似自由灵动的自然语言深处潜藏着极其稳固的统计规律", "explanation_vi": "Đằng sau sự tự do sinh động của ngôn ngữ loài người luôn ẩn chứa những quy luật thống kê vô cùng bền vững."}
        ]
    },
    {
        "id": "H6R-057", "topic": "Kỹ năng tư duy thiết kế ngược giải quyết vấn đề",
        "title_cn": "逆向思维：把问题“倒过来想”的破局威力",
        "passage": "面对棘手的工作瓶颈或复杂的人生规划，绝大多数人的习惯性思考路径都是正向推进：我想怎样把这场产品发布会办得轰动全场？我该如何才能在五年内实现事业飞跃？顺着目标正面攻坚固然重要，可当各方条件交织、让人陷入思维死结时，十九世纪伟大数学家雅可比留下的一句箴言常能带来醍醐灌顶的顿悟：“反过来想，总是反过来想。”这便是享誉管理学与工程界的“逆向思维法”。与其绞尽脑汁幻想如何做到一百分的完美成功，不如先把纸翻过来，认真列一张清单：“如果我存心想把这场发布会彻底搞砸，有哪些办法一定能确保它沦为灾难？”于是，音响没提前试音、主讲人超时拖堂、入场签到拥堵、核心卖点含糊不清等致命隐患瞬间纤毫毕现，接下来只需逐一为这些“必败雷区”布下防线，一场稳健出色的发布会就已经成功了八成。投资大师查理·芒格正是逆向思维的终生践行者，他常打趣说：“如果我知道自己将来会死在哪里，我就一辈子不去那个地方。”在复杂多变的现实世界中，追求出奇制胜的绝妙神招往往可遇不可求，但通过倒推避开那些显而易见的愚蠢错误与致命风险，却是每个人经过刻意练习就能掌握的硬核本领。学会正反双向推演，既仰望星辰绘蓝图，又低头排雷护底线，人生与事业方能行稳致远。",
        "questions": [
            {"q_cn": "文中引用的数学家雅可比箴言旨在倡导哪一种解决问题的思维方式？", "options": ["遇到难题时干脆全部推给别人去思考", "在正向攻坚受阻时尝试把问题倒过来审视的逆向思维", "只相信严谨的数学公式拒绝一切生活经验直觉", "把工作计划严格按照从早到晚的时间顺序列出来"], "answer": "在正向攻坚受阻时尝试把问题倒过来审视的逆向思维", "explanation_vi": "Câu châm ngôn 'luôn nghĩ ngược lại' của Jacobi khuyến khích dùng tư duy đảo ngược để tháo nút thắt."},
            {"q_cn": "运用逆向思维筹备一场大型产品发布会时，具体可以怎么入手？", "options": ["只盯着顶级竞争对手最昂贵的舞台灯光照搬模仿", "先列出一定会导致发布会搞砸的致命隐患，再逐一排雷设防", "彻底取消前期彩排追求现场即兴发挥的新鲜感", "只邀请绝对不会提出任何批评意见的内部员工参会"], "answer": "先列出一定会导致发布会搞砸的致命隐患，再逐一排雷设防", "explanation_vi": "Liệt kê đủ các lỗi chắc chắn làm hỏng buổi ra mắt (âm thanh, quá giờ, tắc đón khách...) rồi bịt kín từng lỗ hổng."},
            {"q_cn": "查理·芒格“知道死在哪里就一辈子不去”这句幽默名言表达了什么深意？", "options": ["出门旅游前必须请占卜师提前预测凶吉方位", "相比可遇不可求的神来之笔，主动识别并避开致命蠢错更可靠", "人生应当永远躲在家里绝不参与任何风险投资", "只要避开所有困难就一定能在一年内成为亿万富翁"], "answer": "相比可遇不可求的神来之笔，主动识别并避开致命蠢错更可靠", "explanation_vi": "Chiêu thắng ngoạn mục hiếm gặp, nhưng né tránh những sai lầm chí mạng dễ nhận thấy lại là bản lĩnh thực chiến bền vững nhất."},
            {"q_cn": "作者在结尾认为高明决策者应当如何平衡正向思考与逆向思考？", "options": ["彻底放弃正向制定目标，人生只做逆向挑错清单", "正反双向结合：既描绘宏伟目标蓝图，又靠逆向排雷守牢底线", "年轻时只用正向思维，退休后再开始练习逆向思维", "逆向思维只适合数学家和金融投资大师使用"], "answer": "正反双向结合：既描绘宏伟目标蓝图，又靠逆向排雷守牢底线", "explanation_vi": "Kết hợp cả hai chiều: ngước nhìn sao vẽ kế hoạch mục tiêu, cúi xuống rà mìn giữ vững giới hạn an toàn."}
        ]
    },
    {
        "id": "H6R-058", "topic": "Di sản kỹ thuật làm thuyền buồm cổ Trung Hoa",
        "title_cn": "水密隔舱：深藏古船底部的安全神技",
        "passage": "在明代郑和七下西洋的宏伟航程中，庞大宝船队穿越惊涛骇浪的南海与印度洋，远抵东非沿岸，展现出了令同时代世界望尘莫及的远洋航海实力。撑起古代中国数百年海上远航自信的，除了指南针与牵星过洋术，更有一项被联合国教科文组织列入急需保护非遗名录的造船绝技——水密隔舱福船制造技艺。早在唐宋时期，福建沿海的造船工匠便敏锐发现：如果整艘海船内部只是一个贯通的大空舱，一旦船底在陌生海域不小心撞上暗礁破开一个窟窿，汹涌海水就会在几分钟内灌满全船，导致船毁人亡。为了化解这场灭顶之灾，工匠们创造性地用厚实紧密的杉木隔板与特制桐油灰麻丝腻子，将宽阔的船舱横向分隔成十几个彼此独立密封的小隔间。如此一来，即便某两个舱室不幸触礁进水，坚固的水密隔板也能把海水死死锁在受损区间内，其余完好舱室依然提供充足浮力支撑整艘海船安全驶入港口抢修。不仅如此，林立的横向隔舱壁如同坚实的肋骨，极大增强了远洋大船抵御怒涛扭曲的整体结构刚度，同时还方便海商按丝绸、瓷器、茶叶等不同货物分舱防潮码放。十三世纪马可·波罗在游记中盛赞这一中国独创构造，数百年后该理念被引入西方近现代造船工业，至今仍是全球每一艘万吨巨轮与远洋邮轮不可违背的国际安全铁律。",
        "questions": [
            {"q_cn": "唐宋福建造船工匠发明“水密隔舱”技艺最直接的救命作用是什么？", "options": ["能让木船在无风海域自动加速航行", "当局部船舱触礁破损进水时把海水锁在受损隔间，防止整船沉没", "把船舱改造成可以种植淡水蔬菜的海上温室", "方便水手在暴风雨夜躲进底舱躲避巨浪摇晃"], "answer": "当局部船舱触礁破损进水时把海水锁在受损隔间，防止整船沉没", "explanation_vi": "Chia thân tàu thành hàng chục khoang kín nước độc lập để khi thủng 1–2 khoang thì các khoang còn lại vẫn giữ tàu nổi về cảng sửa."},
            {"q_cn": "除了遇险防沉之外，水密隔舱还为远洋海船带来了哪两项重要实用益处？", "options": ["减少一半木材消耗并彻底省去风帆与船舵", "大幅增强船体抗浪结构刚度，且便于不同贵重货物分舱防潮存放", "使船身能够潜入海底躲避海上台风袭击", "大幅减轻船体重量让海船可以顺着小溪驶入内陆高山"], "answer": "大幅增强船体抗浪结构刚度，且便于不同贵重货物分舱防潮存放", "explanation_vi": "Các vách ngăn ngang tăng độ cứng khung thân chống sóng vặn và giúp phân khoang chống ẩm cho lụa, sứ, trà."},
            {"q_cn": "关于水密隔舱技术的历史影响，文章提到了什么确凿事实？", "options": ["这项技术因过于保密在宋代之后便彻底失传国外无人知晓", "经马可·波罗赞誉并引入近现代造船业，至今仍是国际巨轮安全铁律", "只有中国福建沿海的小型渔船才使用水密隔舱构造", "随着钢铁造船普及，现代邮轮已经不再需要水密隔舱设计"], "answer": "经马可·波罗赞誉并引入近现代造船业，至今仍是国际巨轮安全铁律", "explanation_vi": "Marco Polo từng ca ngợi kỹ thuật này và hàng trăm năm sau nó trở thành quy chuẩn an toàn quốc tế cho mọi tàu biển hiện đại."},
            {"q_cn": "古代工匠用来密封隔舱接缝防止渗水的传统材料是：", "options": ["现代工业合成橡胶与强力防水硅胶", "特制桐油灰与麻丝调和而成的天然腻子", "烧化的生铁水直接浇灌在木板缝隙间", "海边晒干的普通细沙混合稻草泥巴"], "answer": "特制桐油灰与麻丝调和而成的天然腻子", "explanation_vi": "Thợ đóng thuyền xưa dùng vôi dầu trẩu trộn sợi đay để trét kín khe hở giữa các vách gỗ sam."}
        ]
    },
    {
        "id": "H6R-059", "topic": "Khoa học về trí tuệ loài chim di cư",
        "title_cn": "不带罗盘的万里飞翔：候鸟的“量子导航仪”",
        "passage": "每年秋风起时，体重往往不过几十克的北极燕鸥、斑尾塍鹬与欧亚鸲便告别北半球繁殖地，义无反顾地飞越崇山峻岭与浩瀚大洋，精准抵达数千甚至数万公里外的南方越冬家园，来年春天又分毫不差地回到去年筑巢的那棵老树枝头。人类直到近现代才靠卫星和精密陀螺仪实现的洲际导航，小小的候鸟究竟是如何仅凭一颗豆粒大的大脑完成的？长达半个多世纪的动物行为学研究揭开了这套多重备份的“生物综合导航仪”之谜。白天晴朗时，候鸟以太阳方位角结合体内精准生物钟校正方向；夜晚繁星满天，它们则早在幼鸟阶段便牢记了围绕北极星缓慢旋转的星空穹顶几何中心。然而最让物理学家拍案叫绝的，是在浓雾弥漫、日月星辰皆不可见的阴雨之夜，候鸟依然绝不迷航——它们竟然能直接“看见”地球微弱的磁场！前沿量子生物学实验证实，候鸟视网膜内含有一类名为“隐花色素”的特殊光敏蛋白，当蓝光光子击中蛋白分子时会瞬间产生一对量子纠缠的自由基电子对，地球磁场倾角极其微小的变化会改变这对电子的自旋化学反应速率，从而在候鸟眼前叠加出一幅明暗分明的“地磁指引滤镜”。遗憾的是，现代都市密集的无线电电磁噪声与刺眼夜间光污染，正悄然干扰这套演化了数千万年的精密生物罗盘。守护迁徙通道上的洁净夜空，便是守护大自然最壮丽的生命远征。",
        "questions": [
            {"q_cn": "根据文章，候鸟在漫长迁徙途中并非依靠单一方式，而是组合运用了哪几种导航线索？", "options": ["全凭成年领头鸟记住地面每一条高速公路的路标", "白天靠太阳与生物钟，夜间观北极星穹顶，阴雨雾夜靠地磁感知", "依靠沿着地球赤道吹拂的恒定季节性大风随波逐流", "单纯凭借极度敏锐的嗅觉一路闻着南方花香飞行"], "answer": "白天靠太阳与生物钟，夜间观北极星穹顶，阴雨雾夜靠地磁感知", "explanation_vi": "Chim di cư sở hữu hệ thống đa tầng: ban ngày dựa Mặt Trời + đồng hồ sinh học, đêm sao nhìn sao Bắc Đẩu, trời mù dựa từ trường Trái Đất."},
            {"q_cn": "量子生物学实验认为候鸟能够“看见”地球磁场的微观核心机制位于哪里？", "options": ["候鸟翅膀羽毛尖端生长的天然微型磁铁矿石", "候鸟视网膜内的隐花色素蛋白受蓝光激发产生量子纠缠电子对", "候鸟脚掌皮肤能直接感应海洋深处洋流的温度变化", "候鸟喙部内置了类似人类电子罗盘的金属针结构"], "answer": "候鸟视网膜内的隐花色素蛋白受蓝光激发产生量子纠缠电子对", "explanation_vi": "Protein cryptochrome trong võng mạc chim phản ứng với ánh sáng xanh tạo cặp gốc tự do vướng víu lượng tử nhạy cảm góc nghiêng từ trường."},
            {"q_cn": "现代人类活动中的哪两种环境因素正悄然威胁候鸟精密的导航能力？", "options": ["密集的无线电电磁噪声与刺眼的都市夜间光污染", "跨海大桥的建成与农田里种植的绿色庄稼", "全球商业航班的巡航高度过高", "人类在郊区公园里修建的人工湖泊"], "answer": "密集的无线电电磁噪声与刺眼的都市夜间光污染", "explanation_vi": "Nhiễu sóng điện từ dày đặc và ô nhiễm ánh sáng ban đêm ở đô thị làm rối loạn chiếc la bàn sinh học cổ xưa này."},
            {"q_cn": "文章中“这套演化了数千万年的精密生物罗盘”体现了作者怎样的情感态度？", "options": ["对大自然生命演化奇迹的由衷惊叹与保护生态的深切呼吁", "认为动物导航能力远远落后于人类手机地图软件", "对量子生物学实验结果的真实性表示强烈怀疑", "主张捕捉候鸟进行人工驯化以彻底取代迁徙本能"], "answer": "对大自然生命演化奇迹的由衷惊叹与保护生态的深切呼吁", "explanation_vi": "Giọng văn tràn đầy thán phục trước kỳ quan tiến hóa và kêu gọi gìn giữ bầu trời đêm trong sạch cho đường bay chim di cư."}
        ]
    },
    {
        "id": "H6R-060", "topic": "Kinh tế học về sự tối giản không gian bán lẻ",
        "title_cn": "实体书店与零售空间为何流行起“策展思维”",
        "passage": "在电商平台几乎能够以最低价格、次日送达任何一款标准化商品的时代，传统百货商场与常规书店那种“货架密密麻麻排满整层、按品类冷冰冰码货”的陈列逻辑正迅速失去魔力——既然手机三秒就能搜遍全网比价下单，消费者又何必大老远专程驱车逛一家毫无惊喜的大仓库？面对线上流量的强劲分流，一批率先突围的先锋书店、买手集合店与城市美学生活馆，正在用博物馆式的“策展思维”彻底重写线下空间的价值定义。走进这些焕然一新的空间，你不会看到拥挤局促的高大货架，取而代之的是宽敞通透的留白动线与每隔两个月更新一次的主题展陈：比如围绕“京都雨季美学”或“山野露营哲学”，策展人把相关主题的精装图书、手作陶器、植物香氛与地方咖啡巧妙串联成一个完整的感官故事场景，并附上真诚克制的背景卡片，甚至周末邀请作者与手艺人亲临现场开办工作坊。商品不再是孤立等待打折清仓的标价物料，而化作了激发向往生活方式的灵感切片。这种从“卖货场”向“体验场与文化社区”的转型，虽然减少了单位面积的陈列商品总数，却极大延长了顾客的停留时长，显著提升了口碑传播力与复购粘性。商业的终点从来不是冰冷的交易达成，能为都市人提供情绪共鸣、审美启发与面对面真实温度的线下空间，永远拥有电商屏幕无法替代的独特生命力。",
        "questions": [
            {"q_cn": "在电商高效普及的背景下，传统密集码货型实体零售店为何逐渐失去吸引力？", "options": ["传统实体店完全买不到任何标准化工业商品", "标准化比价购买在线上几秒即可完成，线下大仓库模式缺乏独特体验", "消费者因为环保原因不再购买任何实体生活用品", "实体店的营业时间普遍缩短到每天只有一小时"], "answer": "标准化比价购买在线上几秒即可完成，线下大仓库模式缺乏独特体验", "explanation_vi": "Khi mua hàng tiêu chuẩn và so giá trên mạng chỉ mất vài giây, cửa hàng bày dày đặc như nhà kho mất sạch sức hút."},
            {"q_cn": "零售空间引入“策展思维”后在陈列方式上发生了什么显著变化？", "options": ["把天花板和墙壁全部涂黑模仿恐怖密室风格", "减少拥挤货架，以定期更换的主题故事串联跨品类好物并办线下沙龙", "每件商品旁边都必须配备三名推销员轮流大声叫卖", "停止售卖任何商品改收高额博物馆观光门票"], "answer": "减少拥挤货架，以定期更换的主题故事串联跨品类好物并办线下沙龙", "explanation_vi": "Mở rộng khoảng thoáng, luân phiên chủ đề câu chuyện kết nối sách, gốm, hương thơm, cà phê cùng workshop nghệ nhân."},
            {"q_cn": "虽然策展型空间减少了单位面积的商品陈列数量，却收获了哪些宝贵商业回报？", "options": ["顾客停留时间大幅延长，口碑传播力与复购粘性明显增强", "店铺租金成本立刻下降了九成以上", "彻底告别了人工服务实现全自动无人售货", "让线上电商平台被迫宣布停止次日达配送服务"], "answer": "顾客停留时间大幅延长，口碑传播力与复购粘性明显增强", "explanation_vi": "Bớt số món bày bán trên mỗi mét vuông nhưng giữ chân khách lâu hơn, tăng lan truyền tự nhiên và độ trung thành."},
            {"q_cn": "作者认为线下实体空间面对电商冲击永远保有的核心护城河是什么？", "options": ["永远比全网最低价还要便宜五成的极端价格战", "能给予都市人的情绪共鸣、审美启发与面对面真实温度", "只有实体店才允许消费者使用纸质现金结账", "宽阔免费的大型地下汽车停放空间"], "answer": "能给予都市人的情绪共鸣、审美启发与面对面真实温度", "explanation_vi": "Giá trị không thể thay thế của không gian vật lý nằm ở cảm hứng thẩm mỹ, sự cộng hưởng cảm xúc và hơi ấm giao tiếp trực tiếp."}
        ]
    },
    {
        "id": "H6R-061", "topic": "Khoa học về nguồn gốc của sự sáng tạo qua giấc ngủ mơ",
        "title_cn": "灵感为何常在“晨醒半梦间”悄悄叩门",
        "passage": "科学史与艺术史上流传着许多令人津津乐道的“梦境灵感”传奇：化学家凯库勒在炉火旁打盹梦见衔尾蛇，由此豁然悟出苯分子的六边形环状结构；元素周期表之父门捷列夫连日苦思无果后伏案沉睡，竟在梦中看见所有化学元素按原子量顺序自动落入整齐表格；披头士名曲《昨日》的动人旋律，更是麦卡特尼醒来在床边钢琴随手弹出的。这些佳话究竟是后人浪漫化的巧合传说，还是大脑确实在睡眠中暗中为我们破解白天难题？近年来，神经睡眠实验室通过精密的脑电监测实验揭开了谜底。人类睡眠并非整块均匀停机，而是由深度慢波睡眠与快速眼动睡眠交替构成。深度睡眠阶段重点巩固白天记住的零散事实；而清晨临近、快速眼动睡眠占比大幅拉长时，大脑负责严苛逻辑审查的前额叶暂时处于放松低耗状态，主管远距离记忆关联与情绪意象的脑区却高度活跃。正是在理性守门人“打盹”的奇妙窗口期里，大脑敢于把白天看似无关的跨领域记忆碎片大胆重组，碰撞出清醒时被思维定势拦住的绝妙新解。心理学家因此建议：遇到苦攻数小时仍无头绪的复杂创意难题，与其熬夜硬扛，不如睡前理清核心问题后安心入睡，在床头备好纸笔——清晨半醒的那短短三分钟，或许正藏着大脑为你送上的惊喜礼物。",
        "questions": [
            {"q_cn": "文章开头列举凯库勒、门捷列夫与麦卡特尼的经典故事是为了引出什么科学问题？", "options": ["天才科学家和音乐家每天睡眠时间是否都超过十二小时", "睡眠尤其是梦境是否真的具备辅助大脑破解难题、激发灵感的机制", "历史上最伟大的化学发现是否全部是在客厅壁炉旁完成的", "学习化学和音乐之前是否必须先研究心理学解梦理论"], "answer": "睡眠尤其是梦境是否真的具备辅助大脑破解难题、激发灵感的机制", "explanation_vi": "Ba điển tích nổi tiếng dẫn dắt vào câu hỏi khoa học: liệu não bộ có thực sự giải bài toán sáng tạo trong giấc ngủ mơ hay không."},
            {"q_cn": "根据脑电监测实验，为何快速眼动睡眠阶段特别容易诞生跨界创意？", "options": ["此时大脑全部神经元完全停止一切电信号活动", "负责严苛逻辑审查的前额叶放松，记忆关联区得以大胆重组远距离碎片", "此时人体体温飙升促使大脑运转速度加快十倍", "快速眼动睡眠期间外界声音会直接替大脑说出标准答案"], "answer": "负责严苛逻辑审查的前额叶放松，记忆关联区得以大胆重组远距离碎片", "explanation_vi": "Trong giấc ngủ REM gần sáng, 'người gác cổng logic' trước trán thả lỏng giúp vùng liên kết ký ức táo bạo ghép mảnh ý tưởng xa nhau."},
            {"q_cn": "深度慢波睡眠与快速眼动睡眠在大脑信息处理上各有何侧重？", "options": ["深度睡眠巩固零散事实记忆，快速眼动睡眠擅长跨界联想重组", "深度睡眠只处理数学公式，快速眼动睡眠只处理外语词汇", "两种睡眠阶段在大脑中发挥的作用完全相同毫无区别", "深度睡眠负责遗忘当天记忆，快速眼动睡眠负责恢复肌肉体力"], "answer": "深度睡眠巩固零散事实记忆，快速眼动睡眠擅长跨界联想重组", "explanation_vi": "Ngủ sâu sóng chậm củng cố dữ kiện rời rạc ban ngày, còn ngủ REM kết nối sáng tạo các mảnh trí nhớ khác miền."},
            {"q_cn": "心理学家为何建议在床头放一支笔和一个小本子？", "options": ["半夜失眠睡不着时可以爬起来继续抄写工作报表", "便于在清晨半醒的短短几分钟内迅速记下转瞬即逝的梦境灵感", "用来每天记录自己前一天晚上喝了几杯水", "防止自己早上赖床忘记按时关掉手机闹钟"], "answer": "便于在清晨半醒的短短几分钟内迅速记下转瞬即逝的梦境灵感", "explanation_vi": "Ghi chép ngay trong 3 phút mới mở mắt khi ý thức chưa tỉnh hẳn giúp giữ lại ý tưởng bất ngờ não vừa ghép nối trong đêm."}
        ]
    },
    {
        "id": "H6R-062", "topic": "Trí tuệ giao thương và tiêu chuẩn chất lượng trà cổ",
        "title_cn": "武夷岩茶里的“岩骨花香”与风土密码",
        "passage": "在中国浩如烟海的名茶谱系中，产自福建武夷山丹霞奇峰峡谷间的武夷岩茶，以一种独树一帜、难以仿效的醇厚韵味令无数茶客魂牵梦萦，茶界称之为“岩骨花香”。所谓“岩骨”，指的是入口时茶汤醇厚饱满、喉间泛起清冽甘爽的矿物质质感，喝罢数小时仍齿颊留香；所谓“花香”，则是绝非人工窨制添加、而是经由精湛做青与炭焙工艺自然激发出兰花、水蜜桃乃至桂皮的馥郁芬芳。同样品种的茶树苗，一旦移栽出武夷山核心景区“三坑两涧”的独特微环境，即便请同一位制茶宗师采用完全相同的工艺焙制，成茶却总少了那抹令人拍案叫绝的深邃“岩韵”。地质与农学专家深入勘测后，终于解开了这道玄妙的“风土密码”：武夷山核心山场由数千万年前风化的火山砾岩与丹霞砂砾构成，土壤疏松透气且富含钾、锰、锌等多种微量矿物质；陡峭峡谷遮挡了烈日直射，形成了“上午不见日、下午短日照、终年山泉润雾缭绕”的漫射光小气候，使茶叶氨基酸与芳香物质积累得格外丰厚。然而，大自然赐予的绝佳禀赋只是第一步，真正点石成金的是传承数百年的炭焙绝技——老茶师守在炽热木炭焙笼旁，不靠温度计而凭掌心感知火温，历经数十小时文火慢焙、退火静置，方能把山场野性转化为温润绵长的传世佳茗。好风土遇上慢匠心，一杯岩茶里品出的，其实是山川地质与人文技艺跨越百年的深情和鸣。",
        "questions": [
            {"q_cn": "文中茶界所称的武夷岩茶“岩骨花香”中的“花香”是如何形成的？", "options": ["在干茶成品里拌入大量晒干的茉莉花和桂花花瓣", "通过精湛做青与炭焙工艺自然激发出的天然兰桂果香", "在茶树根部定期浇灌提炼好的玫瑰花精油", "因为茶园周围全部种满了水蜜桃树吸附了果香"], "answer": "通过精湛做青与炭焙工艺自然激发出的天然兰桂果香", "explanation_vi": "Hương hoa quả hoàn toàn không ướp nhân tạo mà tự bung tỏa nhờ kỹ nghệ làm héo lên men bán phần và sao than củi."},
            {"q_cn": "同样的茶树苗移栽出武夷山核心“三坑两涧”后为何难以复刻地道“岩韵”？", "options": ["当地制茶宗师拒绝去外地传授炭焙手艺", "核心峡谷独有的富含矿物质砂砾土与短日照多雾漫射光微气候无法复制", "外地的水质全部含有过多泥沙无法用来泡茶", "茶树苗在运输途中因为颠簸彻底改变了基因品种"], "answer": "核心峡谷独有的富含矿物质砂砾土与短日照多雾漫射光微气候无法复制", "explanation_vi": "Thổ nhưỡng đá núi lửa phong hóa giàu khoáng chất cùng vi khí hậu hẻm núi sương mù ánh sáng khuếch tán tạo nên 'nham vận' độc nhất."},
            {"q_cn": "武夷山老茶师在传统炭焙工序中展现出的精湛匠心体现在哪里？", "options": ["将炭火烧至一千度猛火十分钟快速烘干茶叶", "凭掌心感温守候数十小时文火慢焙并静置退火", "完全交由全自动流水线电烤箱按固定程序批量烘焙", "采摘鲜叶后直接暴晒三天不做任何烘焙处理"], "answer": "凭掌心感温守候数十小时文火慢焙并静置退火", "explanation_vi": "Nghệ nhân canh bếp than củi hàng chục giờ cảm nhận nhiệt bằng lòng bàn tay, sao lửa nhỏ rồi ủ dịu để biến vị hoang dã thành tròn đầy."},
            {"q_cn": "文章结尾“山川地质与人文技艺跨越百年的深情和鸣”总结了优质岩茶诞生的两大缺一不可的要素是：", "options": ["高昂拍卖价格与华丽包装礼盒", "得天独厚的自然风土与精益求精的传统慢匠心", "大规模机械化种植与高强度化学肥料催生", "网红直播宣传与便捷的跨省冷链配送"], "answer": "得天独厚的自然风土与精益求精的传统慢匠心", "explanation_vi": "Trà đỉnh cao kết tinh từ hai vế không thể thiếu: thiên nhiên thổ nhưỡng hiếm có và bàn tay nghề thủ công chậm rãi tinh tế."}
        ]
    },
    {
        "id": "H6R-063", "topic": "Khoa học về độ bền của ngôn ngữ ký hiệu",
        "title_cn": "指尖跃动的完整语言：走近手语世界",
        "passage": "在许多听人朋友的朴素印象里，手语似乎只是把普通话口语逐字机械翻译成比划动作的“手势密码”，或者只是一套靠临场发挥比手画脚的简单哑剧。然而，现代语言学长达六十余年的深入研究彻底推翻了这一普遍误解：手语绝非口语的附属简写，而是与汉语、英语一样，拥有严密独立语法体系、丰富词法变化与高度表达精度的人类自然语言。不同国家乃至不同地区的手语并不完全相通——中国手语、美国手语与日本手语各自拥有独特的词汇根源与句法规则，彼此相遇时同样需要学习或翻译。更有意思的是，如果说有声语言是在一维时间线上把词句依次线性展开，那么视觉手语则巧妙运用了三维立体空间作为语法舞台：手势的形状、掌心朝向、运动轨迹与停留位置共同构成基本“音素”，而眉毛挑起、嘴型微变与身体倾角等非手控面部表情更是承担着类似口语声调、疑问语气与定语从句的核心语法功能！脑科学成像扫描发现，天生使用手语的听障人士在交流时，大脑激活的竟然与听人说话时完全相同——皆为左脑布罗卡区与韦尼克区等经典语言中枢，而非单纯的运动画图区域。随着国家通用手语词典推广普及以及手语AI数字人走进政务大厅、医院窗口与新闻直播间，越来越多的沟通壁垒正在被温柔拆除。真正读懂手语作为独立语言的尊严与精妙，是整个社会迈向深度无障碍文明的重要一步。",
        "questions": [
            {"q_cn": "现代语言学彻底推翻了公众对手语的哪项常见误解？", "options": ["误以为手语只适用于书写而无法用于日常面对面聊天", "误以为手语只是口语的机械比划简写，其实它是拥有独立严密语法的自然语言", "误以为手语是由现代人工智能在二十世纪末刚刚发明的新代码", "误以为只有接受过十年专业舞蹈训练的人才能学会打手语"], "answer": "误以为手语只是口语的机械比划简写，其实它是拥有独立严密语法的自然语言", "explanation_vi": "Ngôn ngữ học khẳng định ngôn ngữ ký hiệu không phải bản chép tay thô sơ của lời nói mà là ngôn ngữ tự nhiên có ngữ pháp độc lập."},
            {"q_cn": "与线性展开的有声语言相比，视觉手语在表达语法结构上有什么精妙特点？", "options": ["在三维立体空间中融合手势轨迹、位置及眉眼表情共同承担语法功能", "全世界所有国家的手语词汇与语法都百分之百完全相同", "手语交流时必须面无表情以防分散对方的视觉注意力", "手语只能表达具体物体名称无法表达抽象的哲学与科学概念"], "answer": "在三维立体空间中融合手势轨迹、位置及眉眼表情共同承担语法功能", "explanation_vi": "Ngôn ngữ ký hiệu tận dụng không gian 3D kết hợp hình bàn tay, quỹ đạo, vị trí cùng nét mặt để biểu đạt ngữ pháp và ngữ điệu."},
            {"q_cn": "脑科学成像扫描在先天手语使用者大脑中观察到了什么关键证据？", "options": ["他们交流时激活的是与听人说话完全一致的左脑经典语言中枢", "他们交流时只激活了大脑后部处理静止风景画的视觉区域", "他们的大脑语言区体积比听人小了一半以上", "学习手语会导致大脑无法理解任何书面文字阅读"], "answer": "他们交流时激活的是与听人说话完全一致的左脑经典语言中枢", "explanation_vi": "Chụp não cho thấy người dùng ngôn ngữ ký hiệu kích hoạt đúng vùng Broca và Wernicke như người nói ngôn ngữ âm thanh."},
            {"q_cn": "文章提到手语AI数字人走进政务大厅与医院窗口，主要展现了什么积极趋势？", "options": ["人工智能已经彻底取代了人类手语翻译员的全部工作", "科技赋能与社会尊重正共同拆除听障群体的日常信息沟通壁垒", "医院今后将禁止使用纸质病历全部改为手语视频记录", "普通健全人今后不再需要学习任何基础无障碍沟通礼仪"], "answer": "科技赋能与社会尊重正共同拆除听障群体的日常信息沟通壁垒", "explanation_vi": "Công nghệ AI kết hợp phổ cập từ điển ký hiệu chuẩn đang tháo bỏ rào cản thông tin cho cộng đồng khiếm thính."}
        ]
    },
    {
        "id": "H6R-064", "topic": "Kinh tế học về sức mạnh của biên độ an toàn",
        "title_cn": "工程师的“安全系数”与人生容错率",
        "passage": "设计一座横跨大江的公路悬索桥时，倘若工程师测算出未来五十年内同时驶上桥面的重载货车总重极限为一万吨，他们在绘制施工图纸时绝不会把桥梁承重上限刚好卡死在一万吨，而是往往按照三万吨甚至五万吨的抗拉强度来选用钢缆与桥墩——这在工程学里被称为“安全系数”。平时车流稀疏、风和日丽的日子里，多出来的那几倍冗余钢材看上去似乎笨重又浪费成本；可一旦遭遇百年一遇的超强台风叠加特大洪水，恰恰是那道平时看似“多余”的冗余防线，稳稳托住了整座大桥与千百条鲜活生命。然而反观现代人的个人日程、企业现金流乃至全球供应链管理，许多人却患上了狂热的“极致效率洁癖”：每天日程精确塞满到每一分钟、企业为了压榨库存成本采用零备货极限运转、家庭积蓄全部投入高波动投资不留半点现金储备。顺风顺水时，这套绷到极限的精密发条看起来光鲜高效；可只要一场突如其来的疾病、一次上游港口封航或是一次行业寒冬袭来，缺乏缓冲垫的系统便会在瞬间产生多米诺骨牌式的脆性崩盘。真正深谙长远之道的智者，都懂得主动给自己的人生与事业预留一份看似“不经济”的冗余安全边际：钱包里留一笔能支撑半年日常开销的应急存款，项目截止日前预留两成机动缓冲天数，甚至在情绪能量见底前主动喊停充电。看似慢了一步的留白与冗余，实则是穿越未知风浪最昂贵的护身符。",
        "questions": [
            {"q_cn": "桥梁工程中特意按远超极限荷载数倍的标准选用钢缆，其背后原理叫什么？", "options": ["追求极致奢华的视觉审美原则", "为抵御百年一遇极端风险而预留冗余的“安全系数”", "因为建筑钢材便宜到必须尽量多用以免库存积压", "工程师无法准确测算货车重量只好盲目加倍"], "answer": "为抵御百年一遇极端风险而预留冗余的“安全系数”", "explanation_vi": "Hệ số an toàn (safety factor) dự phòng sức chịu tải gấp nhiều lần để chống chọi bão lũ trăm năm mới gặp một lần."},
            {"q_cn": "文章批判的现代人“极致效率洁癖”在生活与企业经营中暗藏什么致命风险？", "options": ["导致工作效率太低根本无法按时完成常规工作", "系统绷紧毫无缓冲垫，一旦遇突发意外极易引发连锁脆性崩盘", "会让人因为平时太闲而产生严重的无聊情绪", "必然导致家庭存款金额过多难以合理消费"], "answer": "系统绷紧毫无缓冲垫，一旦遇突发意外极易引发连锁脆性崩盘", "explanation_vi": "Lịch kín từng phút, tồn kho bằng 0, không quỹ dự phòng nhìn mượt lúc thuận lợi nhưng sụp đổ dây chuyền ngay khi gặp biến cố."},
            {"q_cn": "作者认为为个人生活预留“冗余安全边际”可以具体落实在哪些方面？", "options": ["留足半年应急现金存款、项目预留缓冲天数并及时为情绪充电", "每天只工作一小时其余时间全部躺在床上休养", "彻底放弃所有长期职业规划与财务理财目标", "把家里所有积蓄全部用来购买实体建筑钢材囤积"], "answer": "留足半年应急现金存款、项目预留缓冲天数并及时为情绪充电", "explanation_vi": "Cụ thể hóa dự phòng: quỹ khẩn cấp 6 tháng sinh hoạt, 20% thời gian đệm tiến độ và chủ động nghỉ sạc năng lượng."},
            {"q_cn": "这篇哲理散文最核心的辩证观点是什么？", "options": ["追求效率与注重质量天生完全对立不可调和", "平时看似“浪费不经济”的适度冗余，恰恰是抵御黑天鹅风险的长远智慧", "只有建筑工程师才能掌握平衡风险与收益的方法", "企业应当永远保持大量滞销商品堆满所有仓库"], "answer": "平时看似“浪费不经济”的适度冗余，恰恰是抵御黑天鹅风险的长远智慧", "explanation_vi": "Khoảng dư thừa tưởng như 'kém tối ưu' ngày thường chính là tấm bùa hộ mệnh quý giá nhất trước sóng gió bất ngờ."}
        ]
    },
    {
        "id": "H6R-065", "topic": "Di sản văn học và sức sống của từ điển học",
        "title_cn": "一部词典的诞生：守望词语流变的时代档案",
        "passage": "在手指轻点屏幕零点一秒就能查出释义的数字化时代，许多人早已把厚重沉甸的纸质词典遗忘在了书柜角落，甚至觉得编纂辞书不过是把旧书里的现成解释原封不动搬进数据库的枯燥抄写。然而真正走进国家级辞书编纂室，你才会震撼地发现：一部权威大词典的诞生与持续修订，简直就是对一个民族百年语言脉搏与社会变迁的精密考古。语言从来不是静止凝固的化石，而是随时代奔涌不息的活水——每十年便有一批像“高铁”“扫码”“碳中和”“非遗”这样承载新生活的词汇破土而出，也有不少古老词条在当代语境下生发出意想不到的引申新义。为了确保每一个词条的收选、读音与义项划分既不失学术严谨，又贴近百姓真实语感，辞书编纂者必须依托数以亿字计的真实报刊、文学与口语语料库，逐词追踪它在不同历史时期的语义流变，为一条看似简单的常用虚词往往要召开数场专家论证会、翻检上百部典籍例证。从东汉许慎耗时二十二年倾尽毕生心血编成《说文解字》，到清代集众智修成《康熙字典》，再到今天融汇古今音韵、简繁对照与海量双语例句的现代智慧词典，形态虽然从简帛雕版蜕变为云端算法，但辞书人那份“于一字一义间见天下、为文明留存准确坐标”的庄严使命从未更改。翻开一部好词典，我们读到的绝非冷冰冰的字词清单，而是一整部鲜活跳动的民族思想史与生活史。",
        "questions": [
            {"q_cn": "关于现代词典编纂与修订工作，作者首先纠正了大众的哪项刻板误解？", "options": ["误以为编词典是把旧释义机械搬进数据库的枯燥抄写", "误以为所有词典都是由外国人最早编写出版的", "误以为电子词典查询速度远远慢于翻查纸质词典", "误以为现代词典只收录古代文言文不收录任何现代新词"], "answer": "误以为编词典是把旧释义机械搬进数据库的枯燥抄写", "explanation_vi": "Biên soạn và hiệu đính từ điển không phải chép máy móc sách cũ mà là khảo cổ tinh vi mạch sống ngôn ngữ và xã hội."},
            {"q_cn": "当代辞书编纂者如何确保新词收录与多义项划分既科学严谨又贴合真实语感？", "options": ["全凭主编个人日常聊天的主观喜好随意拍板", "依托数亿字真实多领域语料库追踪词义流变并反复论证典籍例证", "直接把网络社交平台上一夜爆红的所有错别字全盘照录", "严格规定每过一百年才允许修订增加十个新词条"], "answer": "依托数亿字真实多领域语料库追踪词义流变并反复论证典籍例证", "explanation_vi": "Dựa vào kho ngữ liệu hàng trăm triệu chữ thật từ báo chí, văn học, khẩu ngữ kết hợp hội đồng học giả thẩm định kỹ lưỡng."},
            {"q_cn": "文中回顾《说文解字》《康熙字典》直至现代智慧词典的演进，意在凸显什么？", "options": ["纸质辞书的学术价值早已彻底被人工智能取代", "载体虽经千年变迁，辞书人为文明守望准确语言坐标的使命一脉相承", "古代辞书因为没有电脑辅助所以释义全部充满错误", "只有耗时二十年以上编成的词典才配称作权威好词典"], "answer": "载体虽经千年变迁，辞书人为文明守望准确语言坐标的使命一脉相承", "explanation_vi": "Dù chuyển từ thẻ tre khắc gỗ sang thuật toán đám mây, sứ mệnh giữ gìn tọa độ ngôn ngữ chuẩn xác cho văn minh không đổi."},
            {"q_cn": "文章结尾“翻开一部好词典，读到的是一整部鲜活跳动的民族思想史与生活史”重在赞美：", "options": ["词典厚重精美的装帧纸张与印刷字体", "词汇流变背后深刻折射出的时代精神、历史印记与人间百态", "词典能够替代所有历史课本和文学名著的功能", "背诵整本词典是了解一个民族文化的唯一快捷途径"], "answer": "词汇流变背后深刻折射出的时代精神、历史印记与人间百态", "explanation_vi": "Mỗi từ vựng và sự biến chuyển nghĩa của nó đều lưu giữ dấu ấn thời đại, tư tưởng và đời sống sinh động của cả dân tộc."}
        ]
    },
]

# --- Embedded: part_hsk6_suoxie_1.py ---
# HSK 6 Suoxie Essays Part 1: SX-001 .. SX-010
# Each source_text: ~780-860 Hanzi (total ~840-930 chars); sample_summary: ~365-395 Hanzi (paraphrased, copy8Ratio <= 0.40)

HSK6_SUOXIE_1 = [
    {
        "id": "SX-001", "title_cn": "那把修不好的旧折扇", "title_vi": "Chiếc quạt giấy cũ không thể sửa",
        "source_text": "在扬州一条青石板铺就的幽静老巷深处，藏着一间仅有十余平方米的手工制扇铺。店主周老先生年逾七十，自十六岁拜师学艺起，整整五十余年与竹骨宣纸相伴。他削制的棕竹扇骨柔韧光滑，开合之间清风徐来，常有外地藏家慕名前来定制。去年深秋的一个阴雨下午，一位风尘仆仆的中年女子推开木门，小心翼翼地从丝绸锦袋里取出一把残破不堪的旧纸扇。扇面早已泛黄撕裂，两根边骨也断成了几截，看起来实在没有多少修复价值。女子眼圈微红地说明来意：这把扇子是外公生前最心爱的物件，上面还留着外公亲笔题写的一首小诗。前阵子搬家时不慎被重物压坏，她跑遍了城里好几家古玩修复铺，师傅们看了一眼便纷纷摇头婉拒，劝她不如干脆买把新的留作纪念。周老先生戴上老花镜，借着窗边微弱的天光仔细端详许久，轻轻叹了口气，却没有像同行那样回绝，而是平静地收下扇子，约定一个月后来取。其实，连周老先生的徒弟都觉得师父这次接了个吃力不讨好的苦差事——修这样一把彻底散架的旧扇，比重新制作三把崭新精品还要费时费神，工钱却根本收不上来。接下来的三十个日夜里，周老先生几乎推掉了所有利润丰厚的新订单。他先在库房里翻遍数十年攒下的陈年老竹，好不容易找到两根色泽、纹理与原扇几乎一致的旧竹料，手工削磨钻孔替换断骨；随后又调配极淡的天然米浆，用细若游丝的毛笔一点点将碎裂的泛黄扇面揭下、展平、补缀，连外公题字边缘那几处残缺的墨痕都顺着原本的笔锋气息小心翼翼地接续完整。到了约定那天，中年女子再度推开店门。当周老先生把修好的折扇轻轻展开递到她手中时，折扇开合流畅自如，泛黄的宣纸平整温润，外公的题诗仿佛从未遭受过劫难，既保留了岁月的旧痕，又重焕新生。女子捧着扇子久久说不出话，掏出远超原定工钱的厚厚红包执意塞给老人。周老先生笑着推了回去，只按最初说好的平价收了材料费和薄酬。送走感动落泪的客人后，徒弟忍不住问师父为何肯下这么大笨功夫。周老先生慢慢擦拭着刻刀回答，做手艺的人如果只盯着哪笔买卖挣钱多，手里做出来的就永远只是商品；只有愿意弯腰修补别人舍不得丢掉的念想，老手艺才算真正留住了魂。",
        "key_points": [
            {"id": "kp1", "label_vi": "Giới thiệu nghệ nhân làm quạt 70 tuổi họ Chu ở Dương Châu", "must_any_cn": ["周老先生", "制扇", "扬州", "老巷"]},
            {"id": "kp2", "label_vi": "Người phụ nữ mang chiếc quạt hỏng kỷ vật ông ngoại bị nhiều nơi từ chối", "must_any_cn": ["中年女子", "外公", "题诗", "残破", "婉拒", "拒绝"]},
            {"id": "kp3", "label_vi": "Ông Chu nhận sửa hẹn 1 tháng dù đồ đệ thấy tốn công ít lời", "must_any_cn": ["一个月", "徒弟", "吃力不讨好", "收下"]},
            {"id": "kp4", "label_vi": "Ông gác đơn mới, tìm tre cũ cùng vân và tỉ mỉ phục chế mặt quạt nét chữ", "must_any_cn": ["陈年老竹", "老竹", "米浆", "补缀", "接续", "推掉"]},
            {"id": "kp5", "label_vi": "Ngày hẹn quạt lành như xưa, khách cảm động đưa thêm tiền nhưng ông từ chối", "must_any_cn": ["平整", "红包", "推了回去", "平价", "材料费"]},
            {"id": "kp6", "label_vi": "Triết lý nghề: giữ hồn thủ công là biết sửa chữa nỗi nhớ không nỡ bỏ", "must_any_cn": ["商品", "念想", "手艺", "留住了魂"]}
        ],
        "sample_summary": "那把修不好的旧折扇\n扬州老巷里有位年过七旬的制扇名匠周老先生，自十六岁学艺起与竹骨宣纸相伴五十余载，手艺远近闻名。去年深秋雨后，一位中年女子捧来一把外公生前珍爱的破旧纸扇求修。此扇扇骨折断、宣纸撕裂，虽留有外公手书小诗，却因损毁太重被城中多家古玩修复铺婉拒。周老先生戴镜细看后毅然接单，约好一月后交付。徒弟暗自嘀咕修这把散架旧扇费时耗神却赚不到钱，实在吃力不讨好。可老人随即推掉所有利润丰厚的新定制，整整三十昼夜专心埋首修扇。他翻遍库房积攒多年的陈年老竹，寻得纹理相近的旧料手工削磨替换断骨，又调配极淡米浆用细笔展平补缀泛黄扇面，顺着原本笔锋将残缺字迹小心接续完整。一月期满，女子接过开合顺畅、旧韵犹存的折扇热泪盈眶，执意塞来丰厚红包，老人笑着推了回去，只按原约收取微薄材料费与平价工钱。事后徒弟疑惑发问，周老先生淡然道出初心：匠人若唯利是图，造出的不过是冰冷商品；唯有甘愿弯腰替人修补珍贵念想，传统老手艺方能真正留住灵魂。"
    },
    {
        "id": "SX-002", "title_cn": "半夜敲门送药的邮递员", "title_vi": "Người đưa thư gõ cửa giao thuốc nửa đêm",
        "source_text": "川西高原边缘有一座被雪山环抱的小镇，下辖十几个散落在陡峭山谷间的偏远村寨。四十出头的乡邮员老马已经在这条全长八十余公里的盘山邮路上骑行了整整十八年。那条山路一侧是随时可能滚落碎石的绝壁，另一侧是深不见底的湍急峡谷，每逢冬季大雪封山，汽车根本无法通行，唯有老马骑着绑满防滑铁链的旧摩托车，每天雷打不动地把报纸、高考录取通知书、汇款单和村民网购的日用品送到家家户户，也成了留守老人与远方儿女之间最可靠的传信桥梁。去年腊月二十六傍晚，漫天鹅毛大雪突降，山风呼啸得几乎让人睁不开眼。刚跑完一趟干线回到邮局烤火的老马，正准备收工回家吃晚饭，分拣台却送来一件刚从省城发来的加急特快包裹。包裹单上的收件人是海拔最高处云坪村的独居老人张奶奶，寄件人正是她在外地打工的儿子，外包装上还用粗红笔写着醒目的六个大字：“心脏救命药，急！”老马立刻拨通张奶奶儿子的电话核实，得知老人家里的常规降压护心药刚好在当天中午吃完了，儿子的返乡列车又因暴雪晚点，全家急得团团转。站长看窗外天色已黑透、积雪没过脚踝，极力劝阻老马明早天亮雪停再送，太冒险了。老马沉默几秒，想起张奶奶平时独居身体本就虚弱，万一今夜断药出了闪失，自己一辈子都不会安心。他二话没说，往车灯上抹了防雾油，紧了紧厚羊皮袄，把药盒贴身揣进怀里防冻，独自骑车扎进了漆黑的风雪夜。平时一个半小时的山路，那天老马整整顶风骑了近四个钟头，中途摩托车两次在暗冰处打滑侧翻，他左膝磕得鲜血直流，硬是咬着牙扶起车继续一步步往上挪。深夜十一点多，当云坪村口终于亮起微弱的手电光，老马敲响张奶奶家木门、从怀里掏出还带着体温的药盒时，老人捧着药盒泪如雨下，连声念叨着让他赶紧进屋喝碗姜汤暖身。老马婉拒了留宿好意，确认老人按时服下药片、气色平稳后，便趁着雪势略小连夜骑车安全下山。后来，镇里想为他申报先进事迹宣传，老马却腼腆摆手说，自己不过干了一名乡邮员分内的本分事，既然乡亲们把信任装进了邮袋，那条风雪山路再难走，也绝不能耽误了救命的时辰。",
        "key_points": [
            {"id": "kp1", "label_vi": "Người đưa thư vùng cao Tứ Xuyên lão Mã chạy tuyến đường núi hiểm trở 18 năm", "must_any_cn": ["老马", "乡邮员", "十八年", "山路", "川西"]},
            {"id": "kp2", "label_vi": "Chiều 26 tháng Chạp tuyết lớn xuất hiện bưu kiện thuốc tim khẩn cấp cho bà Trương ở thôn cao nhất", "must_any_cn": ["大雪", "腊月", "张奶奶", "救命药", "心脏", "云坪村"]},
            {"id": "kp3", "label_vi": "Trưởng trạm khuyên sáng hôm sau mới đi nhưng lão Mã lo bà cụ đứt thuốc nên quyết đi trong đêm", "must_any_cn": ["站长", "劝阻", "明早", "断药", "怀里", "风雪"]},
            {"id": "kp4", "label_vi": "Đường trơn ngã xe chảy máu đầu gối mất gần 4 tiếng mới lên tới nơi", "must_any_cn": ["四个", "打滑", "侧翻", "膝", "摔"]},
            {"id": "kp5", "label_vi": "Hơn 11 giờ đêm giao tận tay hộp thuốc còn ấm, xác nhận bà uống thuốc ổn rồi mới về", "must_any_cn": ["十一点", "体温", "服下", "喝", "下山"]},
            {"id": "kp6", "label_vi": "Từ chối tuyên dương, coi đó là bổn phận giữ trọn niềm tin của bà con", "must_any_cn": ["本分", "信任", "邮袋", "先进", "宣传"]}
        ],
        "sample_summary": "半夜敲门送药的邮递员\n川西高原乡邮员老马在八十多公里的险峻盘山邮路上奔波了整整十八年。那条山路一边绝壁一边深谷，大雪封山时汽车寸步难行，唯有老马骑着绑铁链的旧摩托，风雨无阻地为留守乡亲递送信件与日用品。\n去年腊月二十六傍晚暴雪突降，刚收工的老马在分拣台发现一件寄给高海拔云坪村独居老人张奶奶的急件，外包装用红笔醒目标注着心脏救命药。经致电其子核实，老人当日中午已断药，儿子却因暴雪晚点滞留途中。站长顾虑夜黑积雪深劝他明早再送，老马却担心老人夜间发生闪失，往车灯涂好防雾油，将药盒贴身捂在怀中防冻，毅然骑车顶风冒雪上山。平时一个多小时的路程，他艰难跋涉了近四小时，途中两度在暗冰打滑侧翻，左膝磕破流血仍咬牙前行。\n深夜十一点多，老马敲开张奶奶木门递上尚带体温的药盒，老人捧盒泪流满面并请他喝姜汤留宿。他婉拒好意，确认老人服药平稳后便连夜下山。事后镇上欲申报先进宣传，老马腼腆推辞，只说乡亲把信任托付邮袋，自己绝不能耽误救命的份内本分。"
    },
    {
        "id": "SX-003", "title_cn": "迟到二十年的道歉信", "title_vi": "Bức thư xin lỗi đến muộn hai mươi năm",
        "source_text": "临近退休的中学语文教师陈老师，在清理办公室旧铁皮文件柜时，意外在抽屉最底层的角落里摸出一只泛黄发脆的牛皮纸信封。信封没有署名，邮戳早已模糊，里面装着一张用圆珠笔工整抄写了两页的信纸和一张皱巴巴的百元旧钞。看着信纸开头那句“尊敬的陈老师，请原谅一个懦弱了二十年的学生”，陈老师瞬间愣在原地，久远的记忆如潮水般涌上心头。原来，写信人是他二十年前带过的一届初三毕业生小梁。当年小梁家境清寒，父亲常年卧病在床，母亲每天天未亮便出摊卖早点，靠微薄收入艰难拉扯一家老小。初三下学期班里组织统一收缴复习资料费，每人二十元，可小梁家里那周连父亲的药费都凑不齐。那天中午教室空无一人，极度自卑又实在拿不出钱的小梁一时鬼迷心窍，偷偷从讲台抽屉里拿走了陈老师刚收齐准备交给教务处的一百元公款。下午发现钱款短缺后，全班气氛瞬间剑拔弩张，几位性急的同学提议锁上教室门逐个搜查书包，要把拿钱的人揪出来。当时陈老师敏锐察觉到坐在后排角落的小梁脸色惨白、额头冒汗、双手死死攥着洗得发白的衣角，心里已经隐隐猜到了七八分。可这位平时温和的老师却立刻制止了搜书包的提议，笑着拍拍自己口袋对全班说：“瞧我这记性，午休前已经把钱装进外套内袋忘拿出来了，虚惊一场，大家安心上课吧。”说完他自掏腰包补齐了那一百元缺口，此后直到中考毕业，竟再也没有在任何人面前提过这件事半句，依然像往常一样耐心批改小梁的每一篇作文。小梁在信里坦白，那次老师用善意谎言保住他的尊严，成了他一生最沉重也最温暖的警钟。毕业后他发誓绝不再走半步歪路，凭着勤奋踏实一步步打拼，如今已成长为一家物流企业的部门主管，却一直羞愧得不敢当面认错。前些天路过母校门口，他鼓起勇气托门卫把这封迟到二十年的道歉信连同当年那笔钱悄悄转交。读完信，陈老师摘下眼镜轻轻擦去眼角湿润，把那张旧钞仔细折好放进钱包，提笔给门卫留下的地址回了一封简短书信：“当年那点小插曲老师早就放下了，看到你如今踏实正直、事业有成，便是对我这辈子教书育人最好的回报。”",
        "key_points": [
            {"id": "kp1", "label_vi": "Thầy Trần sắp nghỉ hưu nhận được lá thư xin lỗi kèm tờ 100 tệ của học trò cũ 20 năm trước", "must_any_cn": ["陈老师", "退休", "道歉信", "二十年", "百元", "旧钞"]},
            {"id": "kp2", "label_vi": "Tiểu Lương nhà nghèo nên lén lấy 100 tệ tiền tài liệu trên bục giảng", "must_any_cn": ["小梁", "家境", "资料费", "偷", "拿走", "一百元"]},
            {"id": "kp3", "label_vi": "Khi lớp đòi lục cặp, thầy Trần nhận ra Tiểu Lương hoảng sợ nhưng chọn nói dối để che chở danh dự em", "must_any_cn": ["搜书包", "搜查", "惨白", "尊严", "谎言", "外套", "内袋"]},
            {"id": "kp4", "label_vi": "Thầy tự bỏ tiền túi bù và suốt thời gian còn lại không hề nhắc lại", "must_any_cn": ["自掏腰包", "补齐", "没提", "再也没有"]},
            {"id": "kp5", "label_vi": "Sự bao dung đó làm Tiểu Lương sống ngay thẳng, thành đạt và gửi thư tạ lỗi hoàn tiền", "must_any_cn": ["警钟", "歪路", "主管", "门卫", "转交"]},
            {"id": "kp6", "label_vi": "Thầy Trần xúc động hồi âm: thấy học trò trưởng thành chính trực là phần thưởng lớn nhất", "must_any_cn": ["放下", "正直", "回报", "回信", "回了一封"]}
        ],
        "sample_summary": "迟到二十年的道歉信\n即将退休的中学语文教师陈老师清理办公室文件柜时，意外翻出一只无署名的泛黄信封，内有一封两页道歉信与一张旧百元钞，寄信人竟是二十年前教过的初三学生小梁。\n当年小梁家境贫寒，父病母劳，无力缴纳复习资料费，一时自卑糊涂，趁午休教室无人偷拿了讲台抽屉里的一百元公款。下午班里发现少钱，气氛紧张，有同学主张锁门逐个搜查书包。陈老师瞥见后排脸色惨白、紧攥衣角的小梁，心中已有七八分猜测，却当即拦下搜查，笑着谎称自己早把钱误装进外套内袋。随后他默默自掏腰包补齐缺口，直至毕业始终只字未提，照旧悉心教导小梁。\n小梁在信中倾诉，老师当年用善意谎言保全他的尊严，成了鞭策自己一生绝不走歪路的温暖警钟。如今他已凭踏实努力成为物流企业部门主管，却因羞愧迟迟不敢当面认错，日前路过母校才鼓起勇气托门卫悄悄转交书信与旧钞。陈老师读罢拭去泪水，珍藏旧钞并提笔回信宽慰：往事早已放下，见他成长为正直有为之人，便是此生教书最珍贵的回报。"
    },
    {
        "id": "SX-004", "title_cn": "被错当废品的专利图纸", "title_vi": "Bản vẽ sáng chế suýt bị vứt nhầm làm giấy vụn",
        "source_text": "三十五岁的机械工程师林枫辞去国企稳定岗位，倾尽全部积蓄在城郊租下一间简陋厂房，专心研发一种能大幅降低小型农机油耗的新型喷油嘴。前两年堪称他人生最灰暗的低谷：连续报废了二十多批实验样品，合作加工厂嫌订单太小频频涨价，银行卡余额日渐见底，连最亲近的亲戚都劝他趁早认输回去上班。就在第三年春天，经过无数次凌晨调整微孔倾角，林枫终于在台架试验中测出了惊人数据——油耗足足下降了百分之十八，稳定性也完全达标。兴奋不已的他连夜用绘图笔把最终定型的核心结构图和三百多页试验参数手册整理成厚厚一叠，装进一只普通旧纸箱暂放在工作台下，打算周末一早去专利事务所递交申请，然后因连日熬夜太累直接趴在折叠床上沉沉睡去。偏巧第二天一大早，新聘来负责厂房保洁的刘阿姨趁他还在熟睡，轻手轻脚收拾车间。见工作台下堆着一只开口旧纸箱，里面全是画满铅笔线条的旧图纸和写满涂改数字的草稿本，刘阿姨误以为是工程师淘汰不要的废纸，顺手连同边角废纸板一起卖给了路过的废品回收三轮车。等林枫上午十点醒来发现纸箱凭空消失，整个人如遭雷击、魂飞魄散——电脑硬盘上周刚因电压不稳送修，许多最关键的现场手写微调参数全都在那叠纸稿里！得知真相的刘阿姨吓得脸色煞白、连声哭泣自责。林枫强压住慌乱没有发火，先轻声安慰阿姨别急，随后立即根据三轮车离开的方向，骑着电动车挨个跑遍了城郊七家大型废品收购站。在闷热刺鼻、堆积如山的废纸堆里，他和随后赶来帮忙的刘阿姨顾不上汗流浃背与蚊虫叮咬，整整徒手翻找了四个多小时。就在夕阳西下、几乎绝望之际，刘阿姨突然在一捆即将送进打包压缩机的废纸中央喊出了声——那只印着红蓝标线的熟悉牛皮纸箱赫然在目，所有手稿一张未少！后来，这项节油喷油嘴顺利拿下国家发明专利并获得农机大厂重金投产。林枫不仅没有辞退刘阿姨，反倒因为那次患难中见识了她的诚实尽责，邀请她升任车间物料库管员，两人成了创业路上最默契的搭档。",
        "key_points": [
            {"id": "kp1", "label_vi": "Kỹ sư Lâm Phong bỏ việc nhà nước tự nghiên cứu kim phun tiết kiệm nhiên liệu 3 năm chịu nhiều gian nan", "must_any_cn": ["林枫", "工程师", "喷油嘴", "油耗", "厂房"]},
            {"id": "kp2", "label_vi": "Nghiên cứu thành công giảm 18% nhiên liệu, anh xếp bản vẽ và sổ thông số viết tay vào thùng giấy cũ rồi ngủ thiếp", "must_any_cn": ["百分之十八", "结构图", "旧纸箱", "手写", "专利"]},
            {"id": "kp3", "label_vi": "Cô tạp vụ Lưu mới nhận việc tưởng giấy loại nên bán nhầm cho xe đồng nát", "must_any_cn": ["刘阿姨", "保洁", "废纸", "废品", "三轮车"]},
            {"id": "kp4", "label_vi": "Lâm Phong bình tĩnh không nổi nóng, an ủi cô Lưu rồi đi tìm khắp 7 bãi phế liệu", "must_any_cn": ["没有发火", "安慰", "七家", "废品收购站", "翻找"]},
            {"id": "kp5", "label_vi": "Sau hơn 4 giờ bới rác, cô Lưu tìm lại nguyên vẹn ngay trước khi bị đưa vào máy ép", "must_any_cn": ["四个", "打包", "压缩机", "一张未少", "完好"]},
            {"id": "kp6", "label_vi": "Sáng chế được cấp bằng và sản xuất lớn; anh không đuổi mà cất nhắc cô Lưu làm thủ kho", "must_any_cn": ["发明专利", "投产", "辞退", "库管员", "诚实"]}
        ],
        "sample_summary": "被错当废品的专利图纸\n三十五岁的机械工程师林枫辞去国企稳定工作，耗尽积蓄在城郊租厂房研发节油农机喷油嘴。前两年他屡遭挫折，报废二十多批样品，亲友纷纷劝其放弃。苦熬至第三年春天，他终于取得重大突破，将油耗成功降低百分之十八。欣喜若狂的他连夜整理好定型核心结构图与三百多页手写试验参数，装入旧纸箱放在桌下，打算周末申报专利，随后疲惫昏睡。因电脑硬盘正巧送修，这些手稿成了绝无仅有的孤本。\n次日清晨，新来的保洁员刘阿姨见箱内尽是涂改草稿，误作废纸卖给了过路回收三轮车。林枫醒后发现资料消失顿时魂飞魄散，得知实情的刘阿姨更是自责痛哭。林枫强忍焦虑，没有发火责骂，反而轻声安慰阿姨，随即骑车顺线追查城郊七家废品收购站。两人在闷热刺鼻的废纸山中挥汗翻寻四个多小时，终在傍晚废纸送进打包压缩机前夕完好找回全部手稿，一张未少。\n后来该喷油嘴顺利拿下国家发明专利并获大厂投产。林枫感念刘阿姨患难时的诚实尽责，不仅未予辞退，还提拔她担任物料库管员，二人成为创业路上的默契伙伴。"
    },
    {
        "id": "SX-005", "title_cn": "高山气象站的守望者", "title_vi": "Người canh gác trạm khí tượng đỉnh núi cao",
        "source_text": "在华北一座海拔两千八百多米的孤峰绝顶，建有一座始于上世纪五十年代的国家基准高山气象站。这里全年无霜期不足两个月，冬季最低气温常跌破零下三十五摄氏度，狂风常年肆虐，连耐寒的松树都只能贴地匍匐生长，蔬菜和饮用水全靠山下每隔半个月靠骡马队运送上来。三十年前，刚从气象中专毕业、年仅十九岁的李建国被分配到这座孤岛般的山顶站。报到第一周，连绵大雾锁山，四周白茫茫不见人烟，收音机满是杂音，连通信信号都断断续续，年轻的小李每天夜里躲在被窝里默默想家，好几次写好了调岗申请书却终究没好意思递交。真正让他下定决心留下来的，是入职第一年冬天的一次罕见暴雪夜。当晚气压表指针骤然剧烈下坠，老站长凭经验敏锐判断强寒潮将提前六小时横扫华北平原，可偏偏此时自动观测仪器的风速传感器被厚冰彻底冻死，传回省台的数据变成了一串空白乱码。老站长二话不说腰系安全绳，带着小李顶着十级狂风爬上结满冰棱的十米观测塔，寒风像刀子一样割在脸上，两人轮流用热水壶一点点化开冰壳，冻僵的手指几乎握不住铅笔，仍坚持每隔半小时用人工百叶箱和手持风速仪冒寒记录一次实测值，再通过无线电报准点发往山下预报中心。正是凭着这组用体温守出来的珍贵山顶数据，山下气象局及时发布暴雪红色预警，避免了数万亩大棚蔬菜冻毁和高速公路连环事故。那一夜，李建国真切读懂了这份枯燥守望背后的千钧重量，悄悄撕掉了抽屉里的调岗申请。转眼三十年弹指而过，当年的青涩少年熬白了双鬓，接过了老站长的接力棒。如今山顶早已用上了光纤宽带和全自动高精度传感器，生活条件改善了许多，可每逢极端雨雪冰冻天气，老李依然坚持亲自披上棉大衣走向观测场人工复核每一组数据。去年儿子大学毕业劝他申请提前调回县城安享清福，老李指着脚下翻涌的云海笑道，山顶的风吹了三十年早就吹习惯了，多守一天精准数据，山下千家万户就多一分踏实平安。",
        "key_points": [
            {"id": "kp1", "label_vi": "Lý Kiến Quốc 19 tuổi lên công tác tại trạm khí tượng đỉnh núi cao khắc nghiệt, ban đầu nhớ nhà muốn chuyển đi", "must_any_cn": ["李建国", "十九岁", "两千八百", "气象站", "调岗", "想家"]},
            {"id": "kp2", "label_vi": "Mùa đông năm đầu bão tuyết lớn làm cảm biến tốc độ gió đóng băng mất tín hiệu", "must_any_cn": ["暴雪", "寒潮", "传感器", "冻死", "冰"]},
            {"id": "kp3", "label_vi": "Trạm trưởng dẫn anh leo tháp 10m giữa gió cấp 10 phá băng đo tay báo điện đài mỗi nửa giờ", "must_any_cn": ["老站长", "安全绳", "观测塔", "人工", "风速", "无线电"]},
            {"id": "kp4", "label_vi": "Nhờ số liệu đó, đài tỉnh cảnh báo sớm cứu hàng vạn mẫu rau nhà kính và tránh tai nạn cao tốc", "must_any_cn": ["预警", "大棚", "蔬菜", "高速公路", "避免"]},
            {"id": "kp5", "label_vi": "Anh thấu hiểu giá trị công việc và gắn bó suốt 30 năm đến bạc đầu", "must_any_cn": ["三十年", "白了", "接力棒", "接过", "千钧"]},
            {"id": "kp6", "label_vi": "Nay dù có thiết bị tự động hiện đại và con trai khuyên về huyện, anh vẫn bám trụ kiểm tra thủ công khi thời tiết cực đoan", "must_any_cn": ["自动", "光纤", "人工复核", "儿子", "县城", "平安"]}
        ],
        "sample_summary": "高山气象站的守望者\n三十年前，十九岁的李建国刚从中专毕业，便被派往华北一座海拔两千八百米的高山气象站。山顶终年严寒酷风、人烟稀少，补给全靠骡马运送。初来乍到的他每日大雾锁山、倍感孤独，好几次写好调岗申请准备离开。\n彻底改变他心境的，是入职首年寒冬的一场特大暴雪。当晚气压骤降、强寒潮提前逼近，自动风速传感器却被厚冰冻僵失效。危急之际，老站长系牢安全绳，带着他顶着十级烈风攀上十米结冰观测塔，轮流浇热水除冰，坚持每半小时手工实测风速并经无线电报传回省台。正是依靠这组冒寒换来的一手数据，山下及时发布红色预警，保全数万亩大棚蔬菜并避免了高速公路连环惨剧。那一夜，小李深切悟出平凡坚守的千钧价值，默默撕毁调岗信。\n三十年转瞬即逝，青涩少年两鬓染霜，接过站长接力棒。如今山顶已接通光纤并配齐先进自动仪器，但每逢极端雨雪冰冻，老李仍亲赴观测场人工复核。面对儿子劝其调回县城享福，他望着脚下云海笑言，多守一天精准数据，山下千家万户便多一份踏实平安。"
    },
    {
        "id": "SX-006", "title_cn": "一场没有掌声的钢琴独奏会", "title_vi": "Buổi độc tấu piano không có tiếng vỗ tay",
        "source_text": "青年钢琴家许宁二十六岁便在欧洲多项国际大赛中摘得桂冠，回国后巡演场场爆满，每场谢幕时如雷贯耳的掌声与鲜花早已习以为常。然而去年冬天，他却婉拒了一家商业机构的昂贵跨年商演邀约，转而带着一台租来的三角钢琴，驱车两百多公里前往南方一所偏远特殊教育学校，为三十多名听障儿童举办了一场极为特殊的公益独奏会。演出前夕，身边的经纪人和资深乐迷都颇感疑惑：这些孩子几乎听不见声音，弹得再出神入化他们也分辨不出音符高低，这场演奏会岂不是对牛弹琴、白费工夫？许宁没有过多争辩，而是提前两周专门向声学物理专家和特教老师虚心请教，精心挑选出低音雄浑、节奏对比鲜明的经典曲目，并彻底改写了传统音乐厅的演出编排。音乐会当天，礼堂里没有摆放一排排冰冷的固定观众席，取而代之的是一块铺在木地板上的大型共鸣软垫；所有孩子脱下鞋子，有的赤脚轻踩在木地板上，有的将小手贴在三角钢琴温热的共鸣箱侧壁，还有人怀里抱着几只充满氦气的轻薄气球，一双双清澈眼眸里满是好奇与期待。当许宁指尖落下，奏响节奏明快、低音浑厚的《土耳其进行曲》与肖邦前奏曲时，奇迹在静谧礼堂里悄然发生——琴弦震动透过木地板和气球薄膜化作清晰的物理波形，源源不断涌入孩子们的脚底与掌心！原本略显拘谨的孩子们先是瞪大眼睛面露惊奇，紧接着随着旋律强弱快慢的震动节拍，情不自禁地晃动肩膀、挥舞小手，甚至有几个小姑娘伴着脚下的震颤翩翩起舞，礼堂里绽放出比任何音乐厅都要纯净灿烂的笑容。整场演出历时一小时，结束时礼堂里没有响起惯常的雷鸣掌声，因为孩子们正按照手语老师的引领，纷纷高高举起双手在空中快速翻转摇动——那是听障世界里最热烈、最真挚的“无声掌声”。谢幕那一刻，身经百战的许宁久久俯身致敬，泪水模糊了双眼。事后他在采访中深情坦言，过去他以为音乐是专属于耳朵的艺术，直到那天看见满屋跃动的笑脸与摇曳的双手，他才真正领悟，音乐本质上是穿越一切感官壁垒的心灵震动。",
        "key_points": [
            {"id": "kp1", "label_vi": "Nghệ sĩ piano trẻ Hứa Ninh từ chối sô thương mại giá cao để biểu diễn từ thiện cho trẻ khiếm thính", "must_any_cn": ["许宁", "钢琴", "商演", "特殊教育", "听障"]},
            {"id": "kp2", "label_vi": "Người quản lý và fan nghi ngờ trẻ không nghe được thì diễn vô ích", "must_any_cn": ["经纪人", "疑惑", "听不见", "白费"]},
            {"id": "kp3", "label_vi": "Anh hỏi chuyên gia âm học, bố trí thảm cộng hưởng, để trẻ đi chân trần, áp tay vào thùng đàn và ôm bóng bay", "must_any_cn": ["声学", "木地板", "赤脚", "共鸣箱", "气球"]},
            {"id": "kp4", "label_vi": "Khi anh đánh nhạc tiết tấu rõ, rung động truyền qua sàn gỗ và bóng bay khiến các em thích thú nhảy múa", "must_any_cn": ["震动", "节拍", "起舞", "跳舞", "笑容"]},
            {"id": "kp5", "label_vi": "Cuối buổi không có tiếng vỗ tay nhưng các em giơ hai tay vẫy lắc gửi 'tràng pháo tay không tiếng'", "must_any_cn": ["手语", "举起双手", "摇动", "无声掌声"]},
            {"id": "kp6", "label_vi": "Hứa Ninh rơi lệ ngộ ra âm nhạc là sự rung động tâm hồn vượt qua mọi rào cản giác quan", "must_any_cn": ["泪水", "眼眶", "心灵震动", "感官", "壁垒"]}
        ],
        "sample_summary": "一场没有掌声的钢琴独奏会\n屡获欧洲国际大奖的青年钢琴家许宁推掉高薪跨年商演，带着租来的三角钢琴驱车远赴南方一所特殊教育学校，为三十余名听障儿童举办免费公益独奏会。起初经纪人与乐迷皆感疑惑，认为孩子听不见琴声，费心弹奏纯属白费工夫。\n许宁并不争辩，提前两周虚心请教声学与特教专家，专为孩子挑选低音浑厚、节奏明快的曲目，并彻底革新场地布置：礼堂撤去冰冷固定座椅，改铺共鸣软垫；孩子们脱鞋赤脚踏在木地板上，有的将掌心贴近钢琴共鸣箱，有的怀抱轻薄氦气球。当琴声响起，琴弦震动化作鲜明物理波动传至脚底与掌心，拘谨的孩子们瞬间绽放惊奇笑容，情不自禁随节拍摇晃双肩、翩翩起舞。\n一小时的演奏落幕，安静礼堂没有响起惯常喝彩，孩子们却在手语老师带领下齐齐高举双手在空中翻转摇动，献上听障世界最炽热的“无声掌声”。面对满屋跃动的小手，许宁深深鞠躬、泪水模糊了双眼。事后他感慨，过去总以为音乐仅属听觉，那天方才领悟其本质是穿越一切感官壁垒的心灵震动。"
    },
    {
        "id": "SX-007", "title_cn": "错印地图引发的创业转折", "title_vi": "Bước ngoặt khởi nghiệp từ tấm bản đồ in nhầm",
        "source_text": "二十八岁的平面设计师阿杰与两位大学同学凑了三十万元，在家乡创办了一家小型文创工作室，主打城市特色明信片与手绘帆布包。创业第一年恰逢国庆旅游旺季，团队倾注两个月心血接下了当地一家大型连锁书店的两万套城市手绘地图明信片大单，指望借这笔大生意打响名气并赚回启动资金。然而就在货物全部印制完毕、即将装车发货的前一天晚上，阿杰抽检成品时突然僵在原地——其中最核心的一张古城水系图上，负责拼版的同事因为通宵疲劳，不小心把东门外一座百年石桥的位置画偏了整整两条街，连旁边的小巷名称也标错了一个字！合伙人小周急得直跺脚，算了笔账：如果全部作废重印，不仅要白白损失八万元印刷费，还肯定赶不上国庆节前交货，甚至要赔付书店一笔不菲的违约金；小周低声提议，外地游客大多不熟悉本地小桥的具体方位，不如心存侥幸蒙混交货，等过完节再悄悄改版。那一夜，工作室里气氛凝重得几乎能拧出水来。阿杰盯着桌上的瑕疵品反复权衡了整整两小时，最终果断拍板：绝不能把错版地图送到游客手里，信誉一旦砸了，公司就再也翻不了身。第二天清晨，他亲自抱着样片赶到连锁书店采购总监办公室，毫不掩饰地坦陈失误并主动提出承担违约责任，同时拿出了连夜赶制的加急补救方案——先分批空运先印出来的三千套正确版救急，剩余部分七天内全额自费重印补齐，并主动折让一成货款致歉。令人意想不到的是，采购总监听完后非但没有暴怒索赔，反而对这个年轻团队的坦诚与担当刮目相看，当场决定免除违约金并同意分批交货。更让阿杰惊喜的是，为了减少纸张浪费，他们把那批印错位置的旧地图重新加盖了一枚创意红色印章——“寻找隐藏彩蛋：你能发现图中两处错误吗？”，免费放在书店门口作为趣味互动宣传单，竟然意外引发无数游客兴致勃勃地对照实景打卡寻错，让工作室一夜之间火遍本地社交网络，带动明信片与帆布包销量屡创新高。这场险些摧毁初创公司的危机，因守住诚信底线与巧妙创意而化险为夷，半年后书店更主动签下了全年独家合作大单。",
        "key_points": [
            {"id": "kp1", "label_vi": "A Kiệt và 2 bạn khởi nghiệp xưởng sáng tạo văn hóa, nhận đơn lớn 20.000 bộ bưu thiếp bản đồ dịp Quốc khánh", "must_any_cn": ["阿杰", "文创", "两万套", "明信片", "书店", "地图"]},
            {"id": "kp2", "label_vi": "Đêm trước giao hàng phát hiện in lệch vị trí cây cầu cổ và sai tên ngõ do mệt mỏi", "must_any_cn": ["石桥", "画偏", "错", "小巷", "发货"]},
            {"id": "kp3", "label_vi": "Đối tác Tiểu Chu ngại lỗ 8 vạn và phạt hợp đồng nên khuyên giao lơ đi nhưng A Kiệt kiên quyết từ chối", "must_any_cn": ["小周", "八万", "违约金", "蒙混", "信誉", "诚信"]},
            {"id": "kp4", "label_vi": "A Kiệt chủ động gặp giám đốc mua hàng thú nhận lỗi, tự bỏ tiền in gấp giao từng đợt và giảm giá xin lỗi", "must_any_cn": ["采购总监", "坦陈", "坦诚", "自费重印", "分批", "折让"]},
            {"id": "kp5", "label_vi": "Giám đốc nể phục miễn tiền phạt; nhóm đóng dấu 'trò chơi tìm 2 lỗi sai' lên bản cũ phát miễn phí lại gây sốt mạng", "must_any_cn": ["免除", "刮目相看", "彩蛋", "印章", "寻错", "互动"]},
            {"id": "kp6", "label_vi": "Khủng hoảng hóa thành cơ hội, nửa năm sau nhà sách ký hợp đồng độc quyền cả năm", "must_any_cn": ["化险为夷", "全年", "独家", "合作", "大单"]}
        ],
        "sample_summary": "错印地图引发的创业转折\n二十八岁的设计师阿杰与两位同学筹资创办文创工作室，国庆前夕接到连锁书店两万套城市手绘地图明信片大单，盼借此打响名气。不料装车发货前夜抽检时，阿杰惊觉核心古城图因同事疲惫拼版，将百年石桥画偏两条街且标错巷名。若全数作废重印，不仅白亏八万元印刷费，还会耽误交期面临高额违约金。合伙人小周心存侥幸主张蒙混交货，阿杰深思两小时后断然拒绝，坚信口碑信誉绝不可丢。\n次日清晨，他抱着样片直奔书店采购总监办公室坦诚认错，自愿承担违约责任，并提出先发三千套正确版救急、余量七日内自费重印补齐及折让一成货款的补救方案。总监对年轻团队的担当刮目相看，当场免除违约金并允诺分批交货。为避免浪费纸张，团队灵机一动在错版图上加盖“寻错彩蛋”红章，作为互动传单在店口免费派发，竟吸引大批游客对照实景打卡寻错，工作室迅速火遍本地网络。\n守住诚信底线叠加巧妙创意，让灭顶危机成功化险为夷，半年后书店更与他们签下了全年独家合作大单。"
    },
    {
        "id": "SX-008", "title_cn": "种在屋顶上的外婆菜园", "title_vi": "Vườn rau sân thượng của bà ngoại",
        "source_text": "七十四岁的外婆在江南水乡的小村子里种了一辈子地，院前屋后四季青菜不断，谁家串门走时总要拎上一大把刚摘的鲜蔬。去年冬天因为膝盖关节炎加重，她被舅舅和妈妈硬从乡下接进了省城二十八层的高楼小区养老。原本以为住进窗明几净、有暖气有电梯的新房后，外婆终于能告别风吹日晒享享清福了，可才过了不到两个月，全家人却明显察觉老人不对劲：外婆整天闷闷不乐地守在落地窗前望着楼下车流发呆，饭量减了一大半，夜里也翻来覆去睡不踏实，嘴里总念叨着“城里哪儿都好，就是脚踩不到泥巴，浑身使不上劲，觉得自己成了只会吃饭的废人”。妈妈看在眼里急在心里，周末特意带老人去公园跳广场舞、逛商场买新衣、看戏曲演出，外婆却都提不起半点兴致，一回家依然蔫蔫地叹气。转机发生在开春之后。细心的外孙小宇偶然在业主群里发现，小区物业正好把楼顶闲置的一片阳光露台划成生态种植体验区，面向住户开放申请防漏种植箱。小宇立刻替外婆登记了紧邻水源的四个大木箱，周末拉着一袋袋有机营养土、育苗盘和丝瓜、小番茄、四季豆种子兴冲冲地送给外婆。看见黑油油、散发着草木清香的泥土那一刻，外婆黯淡许久的眼睛瞬间亮起了光！从此，二十八楼的顶层露台成了外婆每天最期盼的“新责任田”。清晨六点天刚亮，老人便戴上草帽提着小水壶上去查看幼苗发芽，给爬藤的丝瓜细心搭起竹架子，动作虽然缓慢，神情却格外专注神采奕奕。短短两个月后，绿油油的藤蔓爬满木架，红彤彤的小番茄挂满枝头。更有意思的是，露台上还吸引了好几位同样从乡下随子女进城的退休老人，外婆凭着半辈子过硬的农活经验，很快成了大家的“技术总指导”，每天热热闹闹地交流施肥防虫窍门，收获的青菜还分给同楼层的年轻邻居尝鲜。老人不仅胃口大开、膝痛在温和活动下缓解不少，脸上更重新挂满了久违的自信笑容。妈妈由衷感叹，老年人真正害怕的从不是劳累，而是觉得自己不再被需要；给长辈留出一片能发光发热的小天地，远比买再多昂贵保健品更能滋养晚年幸福。",
        "key_points": [
            {"id": "kp1", "label_vi": "Bà ngoại 74 tuổi quen làm ruộng ở quê, bị đau khớp nên con cái đón lên chung cư tầng 28", "must_any_cn": ["外婆", "七十四", "膝盖", "关节炎", "二十八", "高楼"]},
            {"id": "kp2", "label_vi": "Lên phố sống sung sướng nhưng bà buồn chán, ăn ít, cảm thấy mình vô dụng không chạm được đất", "must_any_cn": ["闷闷不乐", "发呆", "泥巴", "废人", "饭量"]},
            {"id": "kp3", "label_vi": "Cháu ngoại Tiểu Vũ đăng ký 4 hộp trồng cây ở sân thượng chung cư và mua đất hạt giống tặng bà", "must_any_cn": ["小宇", "露台", "木箱", "种植箱", "营养土", "种子"]},
            {"id": "kp4", "label_vi": "Bà phấn chấn trở lại, mỗi sáng chăm tưới dựng giàn, hai tháng sau rau quả sum suê", "must_any_cn": ["眼睛", "草帽", "丝瓜", "番茄", "竹架"]},
            {"id": "kp5", "label_vi": "Bà trở thành cố vấn trồng trọt cho các cụ cùng khu, chia rau cho hàng xóm và vui khỏe hẳn lên", "must_any_cn": ["技术", "指导", "退休老人", "邻居", "胃口", "笑容"]},
            {"id": "kp6", "label_vi": "Người mẹ ngộ ra người già không sợ vất vả mà sợ cảm giác không còn được cần đến", "must_any_cn": ["被需要", "保健品", "小天地", "晚年"]}
        ],
        "sample_summary": "种在屋顶上的外婆菜园\n七十四岁的外婆在江南乡村种了一辈子地，去年因膝盖关节炎加重被接进省城二十八层高楼安享晚年。本以为舒适生活能让老人享福，不料不到两月外婆便整日郁郁寡欢、守窗发呆、饭量骤减，叹息脚踩不到泥巴，感觉自己成了只会吃饭的废人。妈妈带她逛街跳舞皆无济于事。\n开春后，细心的外孙小宇得知小区把楼顶露台改建为生态种植区，立刻替外婆申请了四个紧邻水源的防漏大木箱，并买齐营养土与丝瓜、小番茄及豆角种子。重见黑土的外婆顿时眼睛发亮，自此每天清晨戴着草帽上楼浇水照料，给爬藤的丝瓜仔细搭起竹架，精神焕发。短短两月，露台绿藤缠绕、番茄满枝。\n这方小菜园还吸引了几位同城进楼的退休老人，外婆凭过硬农艺成了大家的技术总指导，每日热闹交流防虫窍门，并将鲜菜分送年轻邻居。渐渐地，老人胃口大开、膝痛大减，脸上重展自信笑容。妈妈由此深悟：长辈最怕的不是劳累，而是觉得不再被需要；留出一片发光发热的小天地，远胜无数昂贵保健品。"
    },
    {
        "id": "SX-009", "title_cn": "图书馆里的“盲盒书单”", "title_vi": "Danh sách sách 'hộp mù' trong thư viện thị trấn",
        "source_text": "北方一座人口不足十万的小县城图书馆，前些年冷清得几乎门可罗雀。除了暑假期间偶尔有几名中学生过来吹空调写作业，三层楼的书库里常年积满灰尘，每日借出图书甚至凑不满十本，许多优秀的社科、科普和文学藏书摆在架上整整五年竟然一次都未曾被借阅过。新调任的年轻副馆长宋明上任后没有急着花钱装修或采购新书，而是连续半个月坐在大厅角落观察进馆读者的行为，发现了一个极易被忽视的心理症结：并非小城居民完全不爱读书，而是面对几万册密密麻麻的陌生书脊，普通读者常常陷入无从下手的“选书畏难症”，在书架间漫无目的地转两圈却不知该挑哪本，最后干脆不好意思地空手离开。受到当下年轻人热衷的“文创盲盒”启发，宋明带领馆员发起了一项零预算创意尝试——“书海盲盒计划”。他们从冷门优质书架上精心挑选了三百本口碑极佳的好书，用素雅牛皮纸把书封彻底严密包起来，既不露书名也不露作者，只在封面上由馆员手写三行吊足胃口的“关键词线索”和一句书中最打动人心的摘抄，比如“关键词：大漠、考古、跨越千年的友情——‘原来时间带走的只是城墙，带不走人的心跳’”，再按“治愈”“烧脑”“历史”“奇遇”四个情绪标签分类，摆放在一楼大厅最显眼的原木展架上。意想不到的化学反应在推出第一周便轰然爆发：路过的市民、放学的高中生乃至买菜路过的中年阿姨，全被神秘的手写卡片勾起了强烈好奇心，三百个图书盲盒短短三天就被一抢而空！更妙的是，宋明还在每个盲盒里夹了一张空白读书留言卡，鼓励读者还书时写下自己的阅读短评留给下一位有缘人，让陌生人在纸页间展开隔空对话。短短半年时间，这座昔日沉寂的县城图书馆日均借阅量竟奇迹般暴增了四倍多，周末甚至出现了排队等待新上架盲盒的热闹场面，许多原本只逛超市的居民借此真正爱上了翻书的滋味。面对外地同行的取经请教，宋明谦逊地说，好书从不缺少读者，缺少的只是帮书与人打破初次见面的那层冰冷隔膜。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thư viện huyện nhỏ vắng tanh, nhiều sách hay 5 năm không ai mượn", "must_any_cn": ["县城", "图书馆", "冷清", "五年", "借阅"]},
            {"id": "kp2", "label_vi": "Phó giám đốc trẻ Tống Minh phát hiện độc giả mắc tâm lý ngại chọn giữa hàng vạn đầu sách", "must_any_cn": ["宋明", "副馆长", "选书", "畏难", "无从下手"]},
            {"id": "kp3", "label_vi": "Lấy cảm hứng hộp mù, anh bọc giấy kraft che tên 300 cuốn sách hay, chỉ viết tay 3 dòng gợi ý và trích dẫn", "must_any_cn": ["盲盒", "三百本", "牛皮纸", "线索", "摘抄", "情绪"]},
            {"id": "kp4", "label_vi": "Ra mắt lập tức gây sốt, 300 cuốn được mượn sạch chỉ trong 3 ngày", "must_any_cn": ["三天", "一抢而空", "好奇"]},
            {"id": "kp5", "label_vi": "Kèm thêm thẻ nhắn gửi giữa các độc giả; sau nửa năm lượt mượn tăng hơn 4 lần", "must_any_cn": ["留言卡", "半年", "四倍", "暴增", "排队"]},
            {"id": "kp6", "label_vi": "Triết lý: sách hay không thiếu độc giả, chỉ cần phá bỏ lớp ngăn cách lần đầu gặp gỡ", "must_any_cn": ["隔膜", "打破", "初次见面", "不缺少"]}
        ],
        "sample_summary": "图书馆里的“盲盒书单”\n北方某小县城图书馆过去长期冷清，许多优质社科与文学藏书在架上积灰五年无人借阅。新调任的年轻副馆长宋明没有急于花钱翻修，而是连续半月细心观察进馆人群，发现居民并非排斥读书，只是面对数万册陌生书脊极易陷入“选书畏难症”，逛两圈无从下手只好空手离去。\n受年轻人喜爱的文创盲盒启发，他带领馆员推出零预算“书海盲盒计划”：从冷门书架精选三百本佳作，用牛皮纸严密包裹隐去书名作者，仅在封面手写三行关键词线索与动人摘抄，并按“治愈”“历史”等情绪标签摆放在大厅醒目处。神秘的卡片瞬间激起市民、学生与买菜阿姨的浓厚好奇，三百个盲盒短短三天便被一抢而空。馆方还在书中夹放空白留言卡，邀读者归还时写下感悟留给下一位有缘人。\n半年后，该馆日均借阅量奇迹暴增四倍有余，周末甚至排起候书长队，许多居民由此重拾阅读乐趣。宋明向同行坦言：佳作从不缺少读者，缺的只是帮书与人打破初次见面的冰冷隔膜。"
    },
    {
        "id": "SX-010", "title_cn": "山村小学的最后一场运动会", "title_vi": "Hội thao cuối cùng của ngôi trường tiểu học miền núi",
        "source_text": "湘西大山深处的青溪村小学建在半山腰上，斑驳的红砖教室曾回荡过几代山里娃琅琅的读书声。由于近年来青壮年村民陆续进城务工，全校学生从巅峰时期的两百多人逐渐减少到只剩最后七名低年级孩子，按照县教育局的整合规划，今年暑假过后这所办了五十多年的村小将正式并入镇中心小学，孩子们将搬进设施齐全的寄宿制新校园。五十八岁的老校长王守山在这里教了整整三十六年书，从黑发青年熬成了满头银丝，想到这是青溪村小学最后一个学期，他暗下决心：哪怕全校只有七个娃，也要在散学前办一场像模像样、热热闹闹的春季运动会，绝不让孩子们带着冷清遗憾告别母校。可现实困难摆在眼前：全校加上他自己只有两位老师，连操场跑道都是坑洼不平的泥土地，更凑不齐接力赛和拔河的人数。王校长并没有泄气，他先拎着铁锹和年轻支教老师花了三个傍晚把操场碎石清理干净，用石灰粉一笔一画拉出四条笔直洁白的跑道线，又亲手剪出几十面彩色纸旗；接着挨家挨户敲开全村农户家门，热情邀请留守在家的爷爷奶奶、姑姑大伯们组队当“特邀运动员”和啦啦队。运动会那天清晨，红彤彤的彩旗在山风中迎风招展，全村六十多位老少乡亲早早涌进校园，安静许久的半山腰一下子沸腾起来！七个孩子戴着王校长手写的号码布，认真参加了五十米短跑、跳绳和投掷沙包；随后的“祖孙二人三足”和“全村老少大拔河”更是把气氛推向高潮，白发苍苍的奶奶挽着孙女步履蹒跚却笑得合不拢嘴，呐喊助威声顺着山谷传出好几里远。颁奖环节没有昂贵奖杯，王校长自费买来七套崭新彩笔和印着“青溪村小骄傲”的定制笔记本，郑重颁给每一位全力拼搏的孩子。夕阳西下散场时，小姑娘阿兰抱着奖品紧紧拉住王校长的衣角说：“校长爷爷，以后我去了镇上新学校，永远都不会忘记今天的跑道！”站在微风吹拂的空操场上，王守山望着褪色的国旗缓缓露出了欣慰的笑容——校舍终将完成历史使命，但那份被整个村庄温柔托举的温暖记忆，必将伴随七棵小树苗走向更辽阔的远方。",
        "key_points": [
            {"id": "kp1", "label_vi": "Trường tiểu học Thanh Khê vùng núi chỉ còn 7 học sinh và sắp sáp nhập về thị trấn sau kỳ hè", "must_any_cn": ["青溪村", "七名", "七个", "并入", "中心小学", "五十"]},
            {"id": "kp2", "label_vi": "Thầy hiệu trưởng Vương Thủ Sơn dạy 36 năm quyết tổ chức một hội thao mùa xuân đàng hoàng cuối cùng", "must_any_cn": ["王守山", "王校长", "三十六年", "运动会", "最后"]},
            {"id": "kp3", "label_vi": "Thầy cùng giáo viên trẻ tự san phẳng sân đất kẻ vạch vôi và mời cả dân làng tham gia", "must_any_cn": ["操场", "石灰", "跑道", "邀请", "乡亲", "爷爷奶奶"]},
            {"id": "kp4", "label_vi": "Hơn 60 người dân tới dự, thi chạy 50m, nhảy dây, hai người ba chân ông cháu và kéo co tưng bừng", "must_any_cn": ["六十", "短跑", "二人三足", "拔河", "沸腾"]},
            {"id": "kp5", "label_vi": "Thầy tự mua bộ bút màu và sổ tay trao thưởng cho cả 7 em nhỏ", "must_any_cn": ["自费", "彩笔", "笔记本", "颁奖", "奖品"]},
            {"id": "kp6", "label_vi": "Em nhỏ xúc động hứa không bao giờ quên; ký ức ấm áp sẽ theo các em đi tới tương lai xa rộng", "must_any_cn": ["阿兰", "不会忘记", "温暖记忆", "历史使命", "远方"]}
        ],
        "sample_summary": "山村小学的最后一场运动会\n湘西大山里的青溪村小学创办已有五十余载，因村民陆续进城务工，学生从两百余人锐减至仅剩七名孩子，暑假后将正式撤并至镇中心小学。在此执教三十六年的老校长王守山不愿让母校在冷清遗憾中闭幕，暗下决心在散学前办一场像模像样的春季运动会。\n面对全校仅有两名教师、操场坑洼且人手不足的难题，他毫无退缩，利用三个傍晚与年轻支教老师清理碎石、用石灰拉出四条笔直跑道，又逐户敲门邀请村中留守长辈与乡亲组成特邀参赛队和啦啦队。运动会当天彩旗飘扬，六十多位老少村民涌入校园，沉寂已久的山腰瞬间沸腾。七个娃戴着手写号码布奋力比拼短跑、跳绳和投沙包，随后的“祖孙二人三足”与全村大拔河更是笑声震彻山谷。颁奖时，王校长将自费购置的彩笔与定制笔记本郑重授予每个拼搏的孩子。\n散场夕阳下，小女孩阿兰抱着奖品动情承诺永不忘记这片跑道。王校长欣慰目送人群远去，深知校舍虽已完成历史使命，全村托举的温暖记忆定会伴随孩子们奔向辽阔远方。"
    },
]

# --- Embedded: part_hsk6_suoxie_2.py ---
# HSK 6 Suoxie Essays Part 2: SX-011 .. SX-020

HSK6_SUOXIE_2 = [
    {
        "id": "SX-011", "title_cn": "不会游泳的救生艇修理工", "title_vi": "Người thợ sửa xuồng cứu sinh không biết bơi",
        "source_text": "在渤海湾一座风大浪急的渔港码头旁，有一间终年弥漫着松木屑与桐油气味的旧修船铺。五十六岁的修船匠老沈在此干了三十多年，凡是港里渔船的木质龙骨开裂、船板漏水或者救生艇外壳磕破，渔民们第一个找的准是他。让人意想不到的是，这位在海边生活了半辈子的修船大师竟然是个地地道道的“旱鸭子”——年轻时一次意外呛水阴影让他始终没学会游泳，平时别说下海，连站在栈桥边往下看深水都忍不住发怵。可就是这样一位怕水的老人，修起救生艇和船舱水密缝隙却比港里任何人都挑剔严苛，经他补过的船从未在海上出过渗漏事故。去年夏末，一场罕见的超强台风擦过渤海湾前夕，一艘远海渔船的年轻船长阿海匆匆拖来一条底部裂了一道细缝的救生艇，想着台风警报只是虚惊一场，明天一早还要抢在休渔期前出海捕最后两网，便催促老沈随便用快干胶水糊上一层凑合能用就行，工钱照付双倍。老沈俯身用手电照了照那条隐蔽裂纹，立刻板起脸拒绝了：“糊一层胶水看着平整，真遇上大浪一拍就碎成两截！这船我今天绝不能草草放行。”阿海急得直跳脚，抱怨老沈死脑筋耽误自己挣钱，甚至一度赌气要把艇拖走去别处修。老沈死死按住船舷，耐心把这艘救生艇内部隐性暗裂的风险逐一指给他看，承诺自己通宵不睡也要用老办法嵌麻丝、涂桐油灰加双层玻璃钢彻底修牢，而且绝不加收一分加急费，只求船长多等一夜。阿海拗不过老人固执的脾气，只好勉强同意推迟半天出海。谁料两天后，那股原本预报转向的台风竟突然回马枪突袭外海，阿海的渔船主机在三米巨浪中突发故障进水倾斜，危急关头全船六名渔民正是靠着放下那条严丝合缝、滴水不漏的救生艇，在惊涛骇浪里硬生生撑了五个小时，最终全部被搜救直升机平安救起！死里逃生的阿海回到码头，顾不上换下湿透的棉袄，径直冲进修船铺深深鞠了一躬。面对连声道谢的渔民，老沈擦去额头汗珠朴实地说：“正因为我不会游泳、最懂大水的可怕，才更明白每一条船缝里封着的都不是木头和桐油，而是海上人家全家的命啊。”",
        "key_points": [
            {"id": "kp1", "label_vi": "Thợ sửa tàu lão Thẩm 56 tuổi ở cảng cá Bột Hải làm nghề hơn 30 năm nhưng không biết bơi và rất sợ nước", "must_any_cn": ["老沈", "修船", "不会游泳", "旱鸭子", "怕水"]},
            {"id": "kp2", "label_vi": "Trước bão lớn, thuyền trưởng trẻ A Hải muốn dán keo nhanh xuồng cứu sinh để kịp ra khơi trả gấp đôi tiền", "must_any_cn": ["台风", "阿海", "救生艇", "快干胶", "双倍"]},
            {"id": "kp3", "label_vi": "Lão Thẩm kiên quyết từ chối làm ẩu, cam kết thức trắng đêm sửa chắc chắn không lấy thêm phí", "must_any_cn": ["拒绝", "通宵", "桐油", "不加收", "延迟", "推迟"]},
            {"id": "kp4", "label_vi": "Hai ngày sau bão quay lại bất ngờ, tàu cá hỏng máy ngập nước", "must_any_cn": ["回马枪", "故障", "进水", "巨浪"]},
            {"id": "kp5", "label_vi": "Cả 6 ngư dân nhờ chiếc xuồng kín nước cầm cự 5 giờ và được trực thăng cứu sống an toàn", "must_any_cn": ["六名", "五个小时", "直升机", "平安", "救起"]},
            {"id": "kp6", "label_vi": "A Hải quay lại cúi đầu cảm ơn; lão Thẩm nói vì sợ nước nên hiểu mỗi khe tàu là sinh mạng cả gia đình", "must_any_cn": ["鞠了一躬", "鞠躬", "大水", "全家的命", "命"]}
        ],
        "sample_summary": "不会游泳的救生艇修理工\n渤海湾渔港有位从业三十余年的修船名匠老沈，因年轻时呛水留有阴影，至今不会游泳、见了深水便发怵，修补船舱与救生艇却比谁都挑剔严苛。\n去年夏末台风临近前，年轻船长阿海拖来一条底板微裂的救生艇，自以为警报虚惊一场、急着抢在休渔前捕最后两网，愿出双倍工钱催老人用快干胶水糊一层应付。老沈借电筒查明内部隐蔽暗裂，立刻严词拒绝，并拉住赌气欲走的阿海细讲大浪碎艇的凶险，承诺自己通宵不睡免费加急，按老法嵌麻丝、涂桐油灰并加双层加固彻底修牢，只求船长推迟半天出海。\n不料两日后原本转向的台风突杀回马枪，渔船主机在三米巨浪中突发故障进水倾斜。生死关头，全船六名渔民正是依靠这条滴水不漏的救生艇苦撑五个小时，最终全员被搜救直升机平安救起。劫后余生的阿海未及换衣便直奔船铺深深鞠躬致谢。老沈憨厚回应：恰因自己不会游泳、深知大水可怕，才明白船缝里封着的绝非木头桐油，而是海上人全家的命。"
    },
    {
        "id": "SX-012", "title_cn": "被拒三十次的小镇动画师", "title_vi": "Họa sĩ hoạt hình thị trấn nhỏ bị từ chối 30 lần",
        "source_text": "二十五岁的农村青年陈默从小酷爱画画，没有条件考入名牌美术学院，大专毕业后在南方一座小县城的广告打印店当起排版员，每天帮街边商铺设计开业海报与传单。可一到夜深人静，他便躲在狭小出租屋里，对着那台卡顿发热的二手电脑，用免费开源软件一帧一帧地摸索着创作独立动画短片，常常画到凌晨两三点才揉着酸涩的双眼趴下睡去。他取材于童年家乡夏夜抓萤火虫与听爷爷讲山神传说的温暖记忆，耗费整整两年业余时间，硬是独自完成了全长八分钟的水墨风动画《山谷微光》。成片渲染导出那一刻，陈默满怀憧憬地把作品投递给各大动漫节、视频平台与知名制作公司。然而现实的冷水接踵而至——整整三个月里，他先后收到了三十封措辞客气却冰冷的婉拒邮件，有的评委嫌他的三维建模略显粗糙，有的投资方直言纯水墨乡土题材缺乏商业爆款基因。身边好心朋友劝他别再做不切实际的明星梦，踏踏实实守着打印店攒钱结婚才实在。最灰心丧气的那晚，陈默甚至把鼠标悬在了“彻底删除工程文件”的按钮上。犹豫之际，他重新逐字翻看了三十封拒信，惊讶地发现其中两位资深导演虽然没有录用作品，却在邮件末尾认真写下了长达五百字的诚恳建议：“分镜节奏偏拖沓，但你镜头里对乡土光影和祖孙情感的细腻捕捉极其罕见，千万别丢掉这份灵气，试着把前两分钟剪短提速再重新配乐。”这几句陌生人的真诚点拨宛如黑夜里的一束明灯！陈默彻底打消了放弃念头，重新打起精神花了四个月大刀阔斧修改剧本、精简冗长过渡镜头，又在网上结识了一位同样怀揣梦想的业余民乐编曲学生免费合作配乐。次年春天，脱胎换骨的《山谷微光》上传至视频社区短短一周便引爆全网，收获上千万播放量，不仅斩获国际独立动画短片最佳美术奖，更让陈默收到多家一线动画工作室的联合导演邀约。如今已组建起自己小团队的他常把那三十封拒信打印出来贴在工作室墙上——正是当年每一次看似残酷的否定，帮他一点点雕琢掉了浮躁与瑕疵，才换来微光绽放的那一天。",
        "key_points": [
            {"id": "kp1", "label_vi": "Trần Mặc tốt nghiệp cao đẳng làm thiết kế tờ rơi nhưng đêm tự học làm phim hoạt hình thủy mặc suốt 2 năm", "must_any_cn": ["陈默", "打印店", "二手电脑", "两年", "山谷微光", "动画"]},
            {"id": "kp2", "label_vi": "Gửi dự thi bị từ chối liên tiếp 30 lần vì mô hình thô và đề tài quê hương khó bán", "must_any_cn": ["三十封", "婉拒", "粗糙", "商业"]},
            {"id": "kp3", "label_vi": "Lúc suýt xóa file bỏ cuộc, anh đọc kỹ lại thư từ chối thấy 2 đạo diễn khen nét tình cảm và góp ý cắt gọn nhịp phim", "must_any_cn": ["删除", "导演", "建议", "灵气", "剪短", "配乐"]},
            {"id": "kp4", "label_vi": "Anh dành 4 tháng sửa lớn và hợp tác miễn phí với sinh viên phối nhạc dân tộc", "must_any_cn": ["四个月", "修改", "民乐", "配乐"]},
            {"id": "kp5", "label_vi": "Bản mới gây bão mạng chục triệu view, đoạt giải mỹ thuật quốc tế và nhận lời mời đạo diễn", "must_any_cn": ["千万", "国际", "最佳美术", "邀约"]},
            {"id": "kp6", "label_vi": "Anh dán 30 lá thư từ chối lên tường nhắc nhớ chính phản hồi khắt khe giúp mài giũa tác phẩm", "must_any_cn": ["墙上", "拒信", "否定", "瑕疵", "雕琢"]}
        ],
        "sample_summary": "被拒三十次的小镇动画师\n二十五岁的陈默在南方小县城广告打印店做排版员，虽无缘名校美院，却热爱绘画。每逢深夜，他对着卡顿的二手电脑借助开源软件逐帧自学，取材童年夏夜与爷爷讲故事的回忆，苦耗两年业余时间独立完成了八分钟水墨动画《山谷微光》。\n满怀期待投递各大赛事与平台后，他却在三个月内接连收到三十封婉拒邮件，不是被嫌建模粗糙，便是被判乡土题材缺乏商业基因。身边好友也纷纷劝他认清现实。绝望之夜他险些一键删除工程文件，犹豫间重读全部拒信，意外在两封回函末尾发现资深导演写下的五百字诚恳建议：虽节奏拖沓，但乡土光影与祖孙情感极富灵气，劝他剪短开头提速并重做配乐。\n重燃希望的陈默又埋头修改四个月，精简镜头并与一位业余民乐学生免费合作配乐。次年新版短片上线一周播放破千万，一举斩获国际独立动画最佳美术奖，陈默也收获多家一线团队的导演邀约。如今已组建工作室的他特意将三十封拒信贴满墙上，铭记每一次犀利否定皆是雕琢瑕疵、助推微光绽放的宝贵磨砺。"
    },
    {
        "id": "SX-013", "title_cn": "候车室里的免费素描肖像", "title_vi": "Những bức chân dung ký họa miễn phí ở phòng chờ ga tàu",
        "source_text": "春节前一周的火车站候车大厅人潮汹涌、广播声此起彼伏，每个拖着沉重行李箱的旅客脸上都写满归心似箭的焦灼与奔波一年的疲惫。就在检票口角落的一排蓝色塑料长椅旁，二十二岁的美术学院大四学生林夏却安静地支起一只轻便小画板，铺开素描纸和炭笔，面前立着一块手写小纸牌：“返乡公益速写——免费为您画张像，祝一路平安。”原来她原本打算假期留校准备毕业画展，却觉得画室里对着静物石膏总少了点人间气息，便临时决定走进春运车站记录最鲜活的普通面孔。起初，赶车的人们步履匆匆，大多带着警惕远远扫一眼便快步走开，生怕画完之后被强行索要高价费用。冷场了整整半小时，终于有一位刚结束工地活计、手里提着两只大编织袋的老木工憨笑着坐了下来，半信半疑地问：“闺女，真不要钱呀？”林夏笑着点头，拿起炭笔飞快游走，不到十分钟便在素描纸上勾勒出大叔满是风霜却眼角含笑的沧桑面庞，还细心画上了他肩头那只印着“平安”字样的旧帆布包。接过沉甸甸的画作，大叔像得了宝贝似的端详半天，激动地掏出手机拍照发给老家的小孙子，嘴里直夸比照相馆拍得还精神！这一幕瞬间融化了大厅里的陌生防备，很快长椅前排起了一支温暖的小队：有怀抱熟睡婴儿的年轻妈妈、相互依偎的老年夫妻、还有背着吉他的寒假大学生。整整五天春运高峰，林夏每天清晨八点准时到车站报到，画到傍晚手指磨起水泡、胳膊酸得抬不起来，累计免费送出了一百三十多幅返乡速写。让她意想不到的是，自己本以为是单向付出善意，收获的温暖却比送出的还要多得多——买不到座位票的果农大婶硬塞给她两个香甜红富士苹果，路过的乘务员悄悄递来一杯热奶茶，还有一位平时羞于表达的父亲看完画中自己紧握女儿小手的模样，红着眼眶拍拍女儿肩膀第一次说出“闺女一年辛苦了”。返校整理速写本翻拍留底时，林夏由衷写下一行感悟：艺术最打动人心的展厅未必是高冷华丽的美术馆，当画笔真实映照出普通人奔赴团圆的喜怒哀乐，每一张素描便都成了闪闪发光的珍品。",
        "key_points": [
            {"id": "kp1", "label_vi": "Sinh viên mỹ thuật Lâm Hạ ngồi phòng chờ ga tàu dịp cao điểm Tết vẽ chân dung miễn phí chúc bình an", "must_any_cn": ["林夏", "美术学院", "候车", "免费", "速写", "春运"]},
            {"id": "kp2", "label_vi": "Ban đầu khách cảnh giác sợ bị vòi tiền, đến khi bác thợ mộc mạnh dạn ngồi làm mẫu mới phá băng", "must_any_cn": ["警惕", "老木工", "不要钱", "编织袋", "孙子"]},
            {"id": "kp3", "label_vi": "Mọi người xếp hàng vui vẻ chờ vẽ từ mẹ trẻ, cặp vợ chồng già tới sinh viên", "must_any_cn": ["排队", "小队", "妈妈", "夫妻", "大学生"]},
            {"id": "kp4", "label_vi": "Suốt 5 ngày cao điểm Tết cô vẽ từ sáng tới chiều tay phồng rộp, tặng miễn phí hơn 130 bức", "must_any_cn": ["五天", "水泡", "一百三十", "免费送出", "赠出"]},
            {"id": "kp5", "label_vi": "Cô nhận lại nhiều tấm lòng ấm áp từ hành khách (táo, trà sữa) và chứng kiến tình thân cảm động", "must_any_cn": ["苹果", "奶茶", "父亲", "女儿", "红着眼眶"]},
            {"id": "kp6", "label_vi": "Cô ngộ ra phòng triển lãm đẹp nhất của nghệ thuật là phản chiếu chân thực cảm xúc người bình thường", "must_any_cn": ["美术馆", "普通人", "团圆", "珍品", "展厅"]}
        ],
        "sample_summary": "候车室里的免费素描肖像\n春节前夕，二十二岁的美术学院大四学生林夏觉得画室石膏静物缺少人间气息，便带着炭笔画板走进喧闹的火车站候车厅，立起“免费为返乡旅客画速写，祝一路平安”的纸牌。\n起初归心似箭的旅客大多警惕观望，生怕落入高价收费套路，长椅前冷场半小时。直到一位拎着大编织袋的老木工半信半疑坐下，林夏仅用不到十分钟便传神勾勒出他沧桑欢喜的面容与肩头旧包。大叔如获至宝地拍照传给孙子，瞬间消融了周遭防备。很快，抱婴儿的年轻妈妈、相依的老年夫妻与寒假大学生陆续排起暖心小队。连续五天春运高峰，林夏从早画到晚，手指磨出水泡，累计免费赠出一百三十多幅返乡肖像。\n出乎意料的是，她收获的温情远胜付出：果农大婶塞来红苹果，乘务员递上热奶茶，一位不善言辞的父亲看着画中自己紧握女儿小手的模样，更是红着眼眶首次道出心疼。返校整理画稿时，林夏由衷感悟：艺术最动人的展厅未必是华丽美术馆，当画笔映照普通人奔赴团圆的喜怒哀乐，每张素描皆成闪光珍品。"
    },
    {
        "id": "SX-014", "title_cn": "迟开十年的银杏果园", "title_vi": "Vườn cây ngân hạnh mười năm mới kết trái",
        "source_text": "十五年前，北方丘陵地区的石泉村因土壤贫瘠、缺乏灌溉水源，种常规玉米小麦收成微薄，村里大半青壮年外出打工，连片山坡常年荒草丛生。外出做过园林绿化的返乡退伍军人老周，实地检测土质并咨询林科院专家后，提出了一个在当时看来近乎疯狂的建议：利用山坡耐旱砂土改种经济价值高、寿数绵长的银杏树，既能卖银杏叶做药企原料，将来树大成林还能卖白果并吸引游客赏秋。可老乡们一听银杏有个外号叫“公孙树”——意为爷爷种树、孙子才能吃上果子，至少得苦熬八到十年才见大收益，瞬间全都直摇头。连老周的妻子也忧心忡忡地拦着他说，人家种蔬菜半年见钱，咱家攒的几万块棺材本投进漫长无期的树苗里，这十年吃什么喝什么？老周性子倔，认准了这片荒坡唯有长远生态林才能彻底断穷根。他先独自承包了村东三十亩最贫瘠的碎石坡，拿自家全部积蓄买来嫁接改良苗，同时动脑筋在幼林宽敞的行距间套种耐旱花生与中药材丹参，靠林下短平快作物撑起头几年的家庭开销与人工水肥。最初五年艰难无比：第二年遭遇罕见春旱，老周雇不起水车，硬是和妻子推着独轮车从三里外山沟一桶桶挑水上坡保苗；第四年市场药材跌价，林下套种险些亏本，旁人冷嘲热讽说他迟早放弃。老周却像沉默的岩松一样咬牙挺了过来，年年细心修枝防虫。奇迹终于在第八年秋天如约降临——三十亩银杏林枝繁叶茂、满树挂果，金黄叶片在阳光下铺满山岗，引来省城摄影团络绎不绝打卡拍照；与药厂签订的银杏叶收购合同加上白果与生态旅游分红，老周一年的纯收入竟然超过了过去种庄稼十年的总和！看到实实在在的金山银山，当初观望的村民纷纷上门拜师取经。老周毫不藏私，带头成立合作社免费传授嫁接修剪技术，如今石泉村四周连片两千亩荒山早已披上金色霓裳，成了远近闻名的富裕生态示范村。村民们都打心眼里佩服老周当年那句朴素远见：急着摘明天的青果子永远吃不饱，沉住气养好十年大树，好日子才能细水长流。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thôn Thạch Tuyền đất cằn, cựu binh lão Chu đề xuất trồng cây ngân hạnh nhưng dân và vợ phản đối vì mất 8-10 năm mới thu hoạch", "must_any_cn": ["石泉村", "老周", "银杏", "公孙树", "十年", "妻子"]},
            {"id": "kp2", "label_vi": "Ông tự nhận 30 mẫu đồi đá cằn và trồng xen lạc, đan sâm dưới tán cây để lấy ngắn nuôi dài", "must_any_cn": ["三十亩", "套种", "花生", "丹参", "开销"]},
            {"id": "kp3", "label_vi": "5 năm đầu gian nan, hạn hán phải đẩy xe cút kít gánh nước 3 dặm và dược liệu rớt giá vẫn kiên trì", "must_any_cn": ["春旱", "独轮车", "挑水", "跌价", "咬牙"]},
            {"id": "kp4", "label_vi": "Năm thứ 8 rừng ngân hạnh sai quả vàng rực, bán lá cho hãng dược, bán quả và đón khách du lịch thu nhập vượt trội", "must_any_cn": ["第八年", "满树挂果", "药厂", "摄影", "纯收入"]},
            {"id": "kp5", "label_vi": "Ông lập hợp tác xã truyền nghề miễn phí giúp phủ xanh 2.000 mẫu đồi trọc làm giàu cả làng", "must_any_cn": ["合作社", "免费", "两千亩", "示范村"]},
            {"id": "kp6", "label_vi": "Triết lý tầm nhìn dài hạn: đừng vội hái quả xanh ngày mai, kiên nhẫn trồng cây lớn phúc lợi mới bền lâu", "must_any_cn": ["青果子", "远见", "细水长流", "沉住气"]}
        ],
        "sample_summary": "迟开十年的银杏果园\n北方山村石泉村土地贫瘠缺水，种传统庄稼收成微薄，大量青壮年外出谋生。退伍军人老周返乡勘测后，提议利用耐旱砂土改种经济价值高的银杏林，既售药用银杏叶又可兼顾白果与赏秋。因银杏素称“公孙树”，需苦熬近十年方见回报，乡亲与妻子嫌周期太长一致反对。\n老周坚信唯有长远生态林才能斩断穷根，毅然拿出全部积蓄独自承包三十亩碎石荒坡栽下改良苗，并巧妙在幼林行间套种耐旱花生与中药丹参，以短养长支撑日常开销。头五年困难重重：次年逢特大春旱，夫妇俩推独轮车从三里外挑水上山救苗；第四年药材跌价险些亏本，旁人冷眼旁观，老周仍咬牙挺过。\n第八年深秋终于满树挂果、金叶漫山，药厂收购叶片叠加白果和摄影旅游分红，令老周年纯收入远超往年十年庄稼之和。村民纷纷登门取经，老周无私成立合作社免费传授技术，带动全村两千亩荒山蜕变为金色生态示范村。他用坚守印证了朴素远见：急摘明日青果难图温饱，沉住气养好十年大树，好日子方能细水长流。"
    },
    {
        "id": "SX-015", "title_cn": "不会说中文的社区志愿者", "title_vi": "Tình nguyện viên cộng đồng ban đầu không biết tiếng Trung",
        "source_text": "五年前，六十二岁的澳大利亚退休园艺师马克随在杭州大学任教的女儿定居中国。初来乍到时，马克除了“你好”“谢谢”外几乎一句汉语也不会说，看着小区布告栏里密密麻麻的方块字一头雾水，连去楼下超市买袋食盐都得掏出手机反复拍照查翻译。白天女儿去学校上班后，他在空荡荡的公寓里孤单得像一只迷路的老猫，一度甚至偷偷订好了飞回悉尼的机票。转变始于一个春雨绵绵的清晨。马克散步时看见小区绿化带里几株名贵月季因长期积水烂根、叶片长满黑斑，物业保洁大叔正扛着铁锹无奈地准备把它们连根挖掉改铺草皮。爱花如命的马克瞬间心疼不已，顾不上语言不通，连比划带画图急忙拦住了大叔，又跑回家抱来自己从澳洲珍藏带回的修枝剪和生根粉，蹲在湿漉漉的泥地里一干就是整整三小时——他利落地修去病枝、在花坛边缘挖出浅浅的排水暗沟，并铺上一层透气的松树皮。半个月后，那几株原本濒死的月季竟然奇迹般抽出了嫩红新芽，五月间开出了满枝娇艳芬芳的大花！物业经理和居民们惊叹不已，纷纷竖起大拇指叫他“洋花神”，马克也在那晚悄悄退掉了回国机票。从那以后，马克彻底成了小区里最忙碌也最受欢迎的免费义务园丁。每到周六上午，他都准时推着小推车在院子里给月季修剪、给银杏松土，还把家里淘汰的塑料桶改造成精致的厨余堆肥箱。语言障碍不仅没有挡住邻里的热情，反倒成了一场充满欢笑的双向课堂：热心的退休阿姨们边递上刚蒸好的绿豆糕，边一字一句教马克说“剪刀”“浇水”“阳光”；马克则用生涩可爱的中文夹杂手势，把自己在澳洲积累了四十年的有机种花秘诀倾囊相授。五年时光转瞬即逝，如今马克不仅能用流利的杭州腔普通话跟大爷大妈唠家常、下象棋，他亲手打理的“百花睦邻角”更被评为全市最美社区微花园。面对本地电视台采访，马克笑着摸了摸晒黑的脸庞说，语言从来不是连接心灵的唯一桥梁，只要你真心爱护脚下这片土地、愿为身边人种下一朵花，异国他乡自然就成了温暖的故乡。",
        "key_points": [
            {"id": "kp1", "label_vi": "Ông Mark 62 tuổi người Úc nghỉ hưu theo con gái sang Hàng Châu, không biết tiếng Trung nên ban đầu cô đơn", "must_any_cn": ["马克", "澳大利亚", "杭州", "孤单", "汉语", "园艺"]},
            {"id": "kp2", "label_vi": "Thấy bảo vệ sắp nhổ mấy khóm hoa hồng úng bệnh, ông ra hiệu ngăn lại rồi tự sửa đất thoát nước cứu hoa", "must_any_cn": ["月季", "积水", "烂根", "比划", "排水", "修枝"]},
            {"id": "kp3", "label_vi": "Nửa tháng sau hoa hồi sinh nở rực rỡ, cư dân gọi ông là 'thần hoa ngoại quốc'", "must_any_cn": ["新芽", "开花", "洋花神", "大拇指"]},
            {"id": "kp4", "label_vi": "Mỗi sáng thứ Bảy ông tình nguyện chăm vườn, làm thùng ủ phân và trở thành lớp học song phương vui vẻ với hàng xóm", "must_any_cn": ["周六", "堆肥", "阿姨", "教", "秘诀"]},
            {"id": "kp5", "label_vi": "Sau 5 năm ông nói tiếng Trung trôi chảy, góc vườn do ông chăm đạt giải đẹp nhất thành phố", "must_any_cn": ["五年", "流利", "象棋", "最美", "微花园"]},
            {"id": "kp6", "label_vi": "Thông điệp: ngôn ngữ không phải cầu nối duy nhất, yêu thương và cống hiến biến đất khách thành quê hương", "must_any_cn": ["桥梁", "故乡", "异国他乡", "真心"]}
        ],
        "sample_summary": "不会说中文的社区志愿者\n五年前，六十二岁的澳大利亚退休园艺师马克随在杭州任教的女儿移居中国。因几乎不懂汉语，连买日用品都举步维艰，白天独自待在公寓倍感孤单，甚至一度打算购票返澳。\n某个雨晨散步时，他发现小区绿化带几株名贵月季因积水烂根、病斑累累，物业大叔正欲将其挖掉换草皮。爱花的马克顾不上语言不通，连比划带画图急忙拦阻，取来珍藏剪刀与生根粉蹲在泥地苦干三小时，修去病枝、挖出排水暗沟并铺透气树皮。半月后月季奇迹抽出嫩红新芽，五月繁花满枝，居民纷纷竖起大拇指称赞他为“洋花神”，马克遂打消回国念头。\n此后每逢周六，他皆义务修剪花木并巧改塑料桶制成堆肥箱。语言隔阂反倒促成融洽的双向课堂：热心阿姨端来绿豆糕耐心教他中文词汇，他则倾囊分享四十年有机种花秘诀。五年过去，马克已能操着流利中文与街坊畅聊下象棋，打造的社区微花园亦获评全市最美。他动情坦言，语言并非沟通心灵的唯一桥梁，只要真心爱护脚下土地、愿为邻里栽花，异国他乡自会成为温暖故乡。"
    },
    {
        "id": "SX-016", "title_cn": "半张借条与三代人的约定", "title_vi": "Nửa tờ giấy vay nợ và lời hẹn ba thế hệ",
        "source_text": "前年夏天，在深圳经营一家小型电子厂的老板赵明，趁假期回湘南老家翻修祖宅老屋时，无意间在阁楼一只斑驳的红木樟箱夹层里，发现了一张用毛笔写在泛黄棉纸上的旧借条。借条落款日期竟然是一九五六年寒冬，上面清清楚楚写着：当年村里遭遇特大灾荒，赵明的爷爷一家断粮揭不开锅，多亏邻村开小杂货铺的陈姓老汉伸出援手，不仅借给赵家三百斤救命稻谷，还塞给爷爷二十块救济银钱渡过难关，借条末尾按着爷爷鲜红的指印。由于随后几十年世事变迁、赵明父母早年外出谋生，陈家老汉早已不知去向，这笔救命恩债一直没来得及清还，而爷爷临终前神志模糊时反复攥着父亲的手念叨过“欠陈家的谷子一定要还”。看着这张历经近七十年风雨的泛黄纸片，赵明当即决定：无论花多大工夫，一定要替爷爷找到恩人后人、了却三代人心愿！然而半个多世纪过去，老村地名早已几经合并更改，陈家老汉也没有留下确切全名。赵明先是挨个登门拜访镇上几位八九十岁的高龄老人，顺着模糊记忆查到了陈老汉当年商号的旧称；接着又去县档案馆耗费整整四天翻检上世纪五十年代的户籍与工商底册，终于在一册发脆的账本里查明了陈老汉的真实姓名与迁居去向——原来陈家后人早在三十年前便迁去了邻省一座矿区小城。赵明顾不上公司繁忙，立刻驱车四百多公里辗转寻访，在当地社区居委会的热心协助下，终于在一栋老旧职工宿舍楼里找到了年近古稀的陈家独子陈大爷。当赵明双手捧着装裱整齐的旧借条，并将核算当时物价后特意准备的十万元诚意谢款递到陈大爷面前时，陈大爷又惊又喜，却执意死活不肯收钱：“我爹当年帮人从来没指望图回报，连这借条我们晚辈听都没听说过！您能隔了七十年找上门来记着这份情，我爹在天有灵就已经笑开花了。”赵明诚恳劝说无果，灵机一动提议把这十万元以“赵陈两家助学金”的名义共同捐给两村共有的乡镇中学，专门资助家庭困难的品学兼优学子。陈大爷听罢连声叫好，两位素未谋面的后辈紧紧握住了双手。那半张泛黄的旧纸片，不仅兑现了跨越三代人的诚信承诺，更让七十年前的一场雪中送炭化作了滋养后代的无尽春风。",
        "key_points": [
            {"id": "kp1", "label_vi": "Chủ xưởng Triệu Minh sửa nhà cũ phát hiện giấy vay 300 cân thóc và 20 tệ từ năm 1956 của ông nội với ông Trần", "must_any_cn": ["赵明", "借条", "1956", "一九五六", "三百斤", "稻谷", "陈"]},
            {"id": "kp2", "label_vi": "Nhớ di nguyện ông nội trước lúc mất, anh quyết tìm bằng được hậu nhân ân nhân sau gần 70 năm", "must_any_cn": ["爷爷", "临终", "七十年", "后人", "心愿"]},
            {"id": "kp3", "label_vi": "Do địa danh đổi và thiếu tên đầy đủ, anh hỏi các cụ cao niên và tra hồ sơ lưu trữ huyện suốt 4 ngày mới tìm ra tung tích ở tỉnh bạn", "must_any_cn": ["档案馆", "四天", "户籍", "邻省", "四百"]},
            {"id": "kp4", "label_vi": "Lái xe hơn 400km tìm gặp con trai ông Trần gửi 10 vạn tệ tạ ơn nhưng cụ nhất quyết từ chối nhận tiền", "must_any_cn": ["陈大爷", "十万", "不肯收", "拒绝", "图回报"]},
            {"id": "kp5", "label_vi": "Triệu Minh đề xuất lập học bổng chung mang tên hai dòng họ tặng trường trung học quê hương, cụ Trần tán thành", "must_any_cn": ["助学金", "乡镇中学", "捐", "两家"]},
            {"id": "kp6", "label_vi": "Tờ giấy cũ thực hiện trọn chữ tín 3 đời và lan tỏa thiện ý nuôi dưỡng thế hệ sau", "must_any_cn": ["诚信", "承诺", "三代", "雪中送炭", "春风"]}
        ],
        "sample_summary": "半张借条与三代人的约定\n前年夏天，深圳电子厂主赵明返乡翻修祖宅，无意在旧木箱夹层中寻得一张一九五六年的泛黄借条：当年灾荒断粮，邻村开杂货铺的陈姓老汉雪中送炭，借给爷爷三百斤稻谷与二十元救命钱。因几十年世事变迁恩人失联，爷爷临终仍攥着父亲的手嘱咐一定要归还谷债。\n赵明决意跨越近七十年替三代人了却夙愿。面对地名几度更迭、信息不全的困境，他先逐一拜访镇上高龄老人探得商号旧称，又在县档案馆耗时四天翻阅旧户籍账册，终于查实陈家后人早已迁往邻省矿区小城。赵明随即驱车四百余公里辗转寻访，在社区协助下找到古稀之年的陈家独子陈大爷，双手奉上装裱整齐的旧借条与折算物价备好的十万元诚意谢款。\n陈大爷惊叹动容却坚决不肯收钱，称父辈施援从不图报，隔七十年仍铭记恩情已令先父含笑九泉。赵明灵机一动，提议以赵陈两家名义将十万元捐给两村共有的乡镇中学设立助学金，资助寒门佳子，陈大爷连声称赞。半张旧纸既兑现了跨越三代人的诚信承诺，也让昔日善意化作绵延春风。"
    },
    {
        "id": "SX-017", "title_cn": "错失金牌后的暖心举动", "title_vi": "Nghĩa cử ấm lòng sau khi lỡ hẹn huy chương vàng",
        "source_text": "去年秋天的一场全国青年山地越野长跑锦标赛上，二十一岁的省队主力选手林浩状态神勇，前二十八公里始终稳居全场第一，领先紧随其后的竞争对手整整两百多米，距离终点拱门仅剩最后两公里下坡路，这块沉甸甸的个人首枚全国金牌几乎已成囊中之物，场边教练与队友早已开始提前为他欢呼准备庆祝。就在林浩穿过一片落叶覆盖的林间急弯准备最后冲刺时，脚下突然传来一声压抑的痛呼——他急忙回头一看，只见落后自己百余米的强劲对手、来自西北队的小周不慎踩中一块隐蔽碎石重重摔倒在路边沟坎里，右脚踝瞬间肿起老高，正咬着牙挣扎着想爬起来却根本无法站立。荒僻林道两侧当时正好处于两个医疗补给点的盲区，四周既没有志愿者也没有救援人员，而后面大部队选手仍在数百米外。林浩心里猛地咯噔一下：只要自己假装没听见继续迈腿冲线，十分钟后就能站上最高领奖台、拿到梦寐以求的保送资格和丰厚奖金；可一旦停下救人，苦练了整整四年的金牌梦必将瞬间化为泡影。电光火石之间，林浩几乎没有犹豫超过三秒，果断调头折返跑回弯道，单膝跪地小心检查小周的伤势，用随身携带的弹性绷带替对方做好简易固定，又把小周沉重的胳膊架在自己肩头，一步一步吃力地搀扶着这位曾经针锋相对的竞争对手，缓慢挪向五百米外的下一处山道医疗站。其间，四五名原本遥遥落后的选手接连从身旁飞奔超越，有人还大声提醒他“林浩快跑，金牌要被抢走了”。林浩喘着粗气摇摇头，直到亲手将小周安全交到随队医生担架上，确认伤情无大碍后，才独自重新起步跑完剩余赛程，最终仅仅名列第八，遗憾无缘领奖台。然而出乎所有人意料的是，赛后颁奖典礼现场响起了整届赛事最持久雷鸣般的掌声——组委会查明实情后，特意向林浩颁发了本届大赛唯一的“最高体育风尚特别奖”，而坐着轮椅前来的小周更当众紧紧拥抱了他。面对镜头追问是否后悔丢掉唾手可得的金牌，林浩抹去满脸泥灰坦然一笑：“金牌明年努力训练还能再争回来，可如果为了拿一块奖牌把受伤的同道丢在荒山里，那块金牌戴在脖子上，我一辈子都不会觉得光彩。”",
        "key_points": [
            {"id": "kp1", "label_vi": "VĐV trẻ Lâm Hạo dẫn đầu cuộc đua việt dã chỉ còn 2 km nữa là chắc chắn giành HCV toàn quốc", "must_any_cn": ["林浩", "越野", "第一", "两公里", "金牌"]},
            {"id": "kp2", "label_vi": "Tại khúc cua vắng không có nhân viên y tế, đối thủ mạnh Tiểu Chu trượt ngã sưng nặng mắt cá chân", "must_any_cn": ["小周", "对手", "摔倒", "脚踝", "盲区", "救援"]},
            {"id": "kp3", "label_vi": "Giữa cơ hội HCV 4 năm khổ luyện và cứu người, Lâm Hạo lập tức quay lại băng bó dìu đối thủ 500m tới trạm y tế", "must_any_cn": ["折返", "绷带", "搀扶", "医疗站", "五百米"]},
            {"id": "kp4", "label_vi": "Nhiều VĐV khác vượt qua, anh chỉ về thứ 8 sau khi bàn giao an toàn đối thủ cho bác sĩ", "must_any_cn": ["超越", "医生", "第八", "无缘", "领奖台"]},
            {"id": "kp5", "label_vi": "Ban tổ chức trao giải thưởng phong cách thể thao cao nhất duy nhất, Tiểu Chu ngồi xe lăn ôm cảm ơn", "must_any_cn": ["掌声", "组委会", "体育风尚", "特别奖", "轮椅"]},
            {"id": "kp6", "label_vi": "Lâm Hạo nói HCV năm sau có thể tranh lại, còn bỏ mặc đồng đội bị thương thì huy chương không hề vẻ vang", "must_any_cn": ["后悔", "再争", "光彩", "丢在"]}
        ],
        "sample_summary": "错失金牌后的暖心举动\n去年秋天的全国青年山地越野赛上，二十一岁的省队主力林浩始终领跑全场，距终点仅剩最后两公里下坡路，个人首枚全国金牌几成囊中之物。途经落叶急弯准备冲刺时，他听见痛呼回头，惊见落后百米的劲敌小周踩中碎石重摔沟坎，右脚踝剧烈肿痛无法起身，而四周正处救援盲区，无人施援。\n明知停步救人会让四年苦练的夺冠梦与保送奖金化为泡影，林浩却不足三秒便果断折返，跪地用随身绷带替对手简易固定，随后吃力地架起小周胳膊，一步步搀扶挪往五百米外的山道医疗站。其间四五名落后选手接连超越并大声提醒，他却始终不肯松手，直至把小周稳妥交到医生担架上才重返赛道，最终仅列第八，无缘领奖台。\n赛后颁奖礼上掌声经久不息，组委会特向他颁发全场唯一的最高体育风尚特别奖，坐着轮椅的小周当众与他紧拥致谢。面对镜头追问是否后悔，林浩拭去泥灰坦然笑道：金牌来年苦练尚可再争，若为奖牌把受伤同道丢在荒山，那块金牌戴着一辈子也不光彩。"
    },
    {
        "id": "SX-018", "title_cn": "不会识字却养出博士的挑山工母亲", "title_vi": "Người mẹ gánh hàng thuê không biết chữ nuôi con thành tiến sĩ",
        "source_text": "在某知名理工大学的博士学位授予典礼上，当身着红黑学位服的青年学者周远走下主席台，没有第一时间去和导师合影，而是径直走向观众席角落，将沉甸甸的博士帽端端正正戴在了一位身材瘦小、满手老茧的白发妇人头上，随后俯下身给了母亲一个长达半分钟的紧紧拥抱，令在场数百名师生热泪盈眶。周远的母亲陈秀兰一辈子没进过学堂大门，连自己的名字都写得歪歪扭扭。二十年前丈夫因矿难离世后，为了供养年幼的周远和妹妹读书，身材单薄的陈秀兰在著名风景区干起了最累人的挑山工活计——每天凌晨五点天色未亮，她便肩挑上百斤重的矿泉水、大米和建材，一步一个石阶爬上陡峭湿滑的六千级山道，一天往返两趟，挣下几十元血汗工钱。山道上烈日炙烤、雨水湿滑难行，她不知磨穿了多少双解放胶鞋，双肩更是磨出了厚厚发亮的紫褐色茧子，遇上阴雨天膝盖疼得整夜睡不好却从不喊苦。更令周远刻骨铭心的是，尽管母亲大字不识一个，却对孩子的学习立下过最朴素也最铁硬的规矩：哪怕家里穷得揭不开锅，也绝不准孩子辍学打工；每晚无论自己挑山累得腰直不起来，陈秀兰总会准时坐在煤油灯旁纳着鞋底静静陪儿子写作业，见儿子犯困走神，从不打骂，只笑着端来一碗热腾腾的姜糖水说：“妈没文化，只能靠肩膀把石头扛上山；你手里握着笔，将来要靠脑袋把路走到山外面去。”上高中住校时，周远曾因为买不起名牌球鞋心里自卑，甚至偷偷躲在宿舍里不想让穿着沾泥工服的母亲来学校送棉被。细心的母亲觉察了儿子的敏感，下次送东西时特意花十块钱在镇上裁缝铺借了件干净蓝布衫，把装满腌菜和煮鸡蛋的布袋放在传达室门口便默默转身下山，还托门卫带话“怕耽误你晚自习”。得知真相那一刻，周远躲在操场树后痛哭了一场，从此彻底褪去虚荣，把全部心血倾注在实验室里，一路保送直博并发表多篇顶级论文。站在人生闪耀的毕业典礼现场，周远举起话筒向全场深情宣告：今天这顶博士帽的一大半份量，属于母亲那双走过万级石阶的铁脚板与从未弯折的脊梁。",
        "key_points": [
            {"id": "kp1", "label_vi": "Lễ trao bằng tiến sĩ, Chu Viễn đội mũ tiến sĩ lên đầu mẹ và ôm mẹ xúc động", "must_any_cn": ["周远", "博士", "博士帽", "拥抱", "母亲"]},
            {"id": "kp2", "label_vi": "Mẹ Trần Tú Lan không biết chữ, chồng mất sớm nên làm phu gánh hàng 6.000 bậc núi nuôi hai con", "must_any_cn": ["陈秀兰", "不识字", "挑山工", "六千级", "上百斤", "茧"]},
            {"id": "kp3", "label_vi": "Dù mệt mỏi mẹ vẫn thức khuya khâu giày bầu bạn con học, khuyên con dùng ngòi bút bước ra khỏi núi", "must_any_cn": ["鞋底", "陪", "作业", "姜糖水", "山外面"]},
            {"id": "kp4", "label_vi": "Lên cấp ba Chu Viễn từng tự ti ngại mẹ mặc áo dính bùn tới trường; mẹ tinh tế mượn áo sạch để quà ở phòng bảo vệ rồi lặng lẽ về", "must_any_cn": ["自卑", "传达室", "蓝布衫", "棉被", "门卫"]},
            {"id": "kp5", "label_vi": "Chu Viễn khóc ân hận, rũ bỏ phù phiếm tập trung nghiên cứu đạt học vị tiến sĩ xuất sắc", "must_any_cn": ["痛哭", "虚荣", "实验室", "论文"]},
            {"id": "kp6", "label_vi": "Anh tuyên bố hơn nửa sức nặng chiếc mũ tiến sĩ thuộc về đôi chân và tấm lưng kiên cường của mẹ", "must_any_cn": ["一半", "份量", "石阶", "脊梁"]}
        ],
        "sample_summary": "不会识字却养出博士的挑山工母亲\n在知名理工大学的博士授予典礼上，青年学者周远领证后没有急着与导师合影，而是径直走向观众席角落，将博士帽端正戴在满手老茧的白发母亲头上并紧拥半分钟，令全场数百师生潸然泪下。\n母亲陈秀兰大字不识，二十年前丧夫后，为供儿女求学在景区当起挑山工，每日凌晨五点肩扛上百斤重物攀爬六千级陡滑石阶，磨穿无数胶鞋，双肩结满厚茧。纵然劳累，她严守绝不辍学的铁规，每晚坐在灯下纳鞋底静静陪读，端来姜糖水鼓励儿子凭笔杆走向山外面。周远高中住校时曾一度虚荣自卑，躲避穿沾泥工服前来送棉被的母亲。敏感察觉的母亲下次特意花十元借穿干净蓝布衫，把腌菜鸡蛋悄悄留给传达室门卫便转身下山，还托言怕耽误晚自习。\n得知实情的周远在操场痛哭悔悟，彻底戒掉虚荣潜心实验室，终获直博并发表多篇顶级论文。荣耀时刻他深情致敬：这顶博士帽的大半份量，属于母亲踏过万级石阶的双脚与从未弯折的脊梁。"
    },
    {
        "id": "SX-019", "title_cn": "一场暴雨冲出的古城排水网", "title_vi": "Hệ thống thoát nước thành cổ lộ diện sau trận mưa lớn",
        "source_text": "去年七月，我国南方一座历史悠久的江畔古城遭遇了百年一遇的特大暴雨，短短十二小时降雨量便突破三百毫米。城外现代新区的几条宽阔柏油主干道因雨势过猛瞬间积水成河，地下车库倒灌严重，不少熄火汽车漂浮在立交桥下，沿街商铺纷纷堆起沙袋自救，市民出行一度全面瘫痪。然而令人百思不得其解的奇迹却发生在紧邻新区、地势反而更为低洼的千年老城核心区——整场特大暴雨倾盆而下，老城里纵横交错的石板街巷竟始终不见漫过脚踝的深积水，街边商铺安然无恙，老居民甚至还能打着雨伞照常去巷口买菜，暴雨停歇不到一小时，地面便干爽通畅如常。这个神奇反差迅速引爆本地热议，市政府特意派出由现代给排水专家与文物考古学者组成的联合勘查队一探究竟。打开老城十字街口几块刻着莲花纹路的厚重青石井盖，勘查队员打着手电沿着幽深拱顶通道缓缓步入地下，瞬间被眼前宏伟精密的景象震撼得说不出话来——原来在老城青石板路面之下，静静隐藏着一套始建于北宋年间、全长十余公里的“福寿沟”砖石暗渠系统，历经九百多年依然砖缝严密、水流畅通！专家现场测绘发现，宋代水利能臣当年因地制宜利用老城天然坡度，精心打造出“水窗”自动防倒灌装置：外江水位低于城内时，城里暴雨汇入暗渠轻松顶开单向木闸门迅速排入大江；一旦江水暴涨高于城区，汹涌外江水压便会反向将水窗木门死死顶紧，滴水不漏地阻止江水倒灌！不仅如此，暗渠还串联起城内数十口星罗棋布的池塘与荷花池，暴雨峰值时池塘化身天然滞洪海绵，平时则养鱼种莲、涵养城内凉爽气候。令人欣慰的是，借着此次暴雨“体检”，当地彻底放弃了原本准备在老城地下铺设现代水泥管的改造计划，转而拨出专款对百年古砖暗渠进行了精细清淤加固，并在城郊新建智慧生态社区时原汁原味借鉴了宋代“水窗防倒灌加池塘调蓄”的系统思路。一场险些成灾的暴雨，就这样意外揭开了一堂跨越千年的海绵城市公开课，让今人对古人的长远格局肃然起敬。",
        "key_points": [
            {"id": "kp1", "label_vi": "Trận mưa trăm năm >300mm khiến khu đô thị mới ngập nặng, còn khu phố cổ thấp trũng hơn lại hầu như không ngập", "must_any_cn": ["暴雨", "三百毫米", "新区", "老城", "低洼", "积水"]},
            {"id": "kp2", "label_vi": "Đoàn khảo sát phát hiện hệ thống cống ngầm bằng gạch 'Phúc Thọ Câu' từ thời Bắc Tống dài hơn 10km", "must_any_cn": ["勘查", "北宋", "福寿沟", "暗渠", "十余公里"]},
            {"id": "kp3", "label_vi": "Thiết kế 'cửa nước' (水窗) thông minh một chiều: sông thấp tự mở thoát nước, sông dâng tự ép chặt chống chảy ngược", "must_any_cn": ["水窗", "防倒灌", "木门", "单向", "江水"]},
            {"id": "kp4", "label_vi": "Cống còn nối hàng chục ao hồ trong thành vừa chứa lũ tạm thời vừa nuôi cá trồng sen điều hòa khí hậu", "must_any_cn": ["池塘", "海绵", "滞洪", "养鱼"]},
            {"id": "kp5", "label_vi": "Chính quyền hủy kế hoạch thay bằng ống xi măng, nạo vét gia cố cống cổ và áp dụng nguyên lý này cho khu mới", "must_any_cn": ["水泥管", "清淤", "加固", "借鉴", "新建"]},
            {"id": "kp6", "label_vi": "Trận mưa mở ra bài học nghìn năm về đô thị bọt biển đáng kính nể", "must_any_cn": ["海绵城市", "公开课", "千年", "肃然起敬"]}
        ],
        "sample_summary": "一场暴雨冲出的古城排水网\n去年七月，南方一座江畔古城突降百年特大暴雨，十二小时降雨突破三百毫米。城外宽阔的现代新区主干道顿时积水成河、交通瘫痪，地势更为低洼的千年老城街巷却未见深涝，雨停不到一小时便恢复干爽通畅。\n神奇反差引发全城热议，市政府派出给排水专家与考古学者组成联合勘查队揭开青石井盖下探，赫然发现一套始建于北宋、全长十余公里的“福寿沟”砖石暗渠系统。测绘显示，宋代能臣巧借自然坡度打造了单向“水窗”防倒灌装置：外江水位较低时，城内雨水顶开木门疾速排江；江水暴涨高于城区时，水压反向将木门死死顶紧，彻底杜绝倒灌。同时暗渠连通城中数十口池塘，汛期化身天然滞洪海绵，平时则养鱼植莲调节气候。\n借此次暴雨体检，市政府果断取消了原定铺设现代水泥管的改造计划，拨专款对古砖暗渠精细清淤加固，并在城郊新建生态社区时直接借鉴宋代治水思路。一场暴雨意外呈现了跨越千年的海绵城市公开课，令今人肃然起敬。"
    },
    {
        "id": "SX-020", "title_cn": "卖不出去的“丑苹果”如何翻身", "title_vi": "Những quả táo xấu mã ế ẩm lật ngược tình thế ra sao",
        "source_text": "秋分刚过，西北黄土高原上的红坡村又迎来苹果大丰收。由于海拔高、昼夜温差大且日照充足，这里种出的富士苹果脆甜多汁、切开后满是晶莹剔透的冰糖心，往年还没下树便被外地客商抢订一空。然而那年七月，一场罕见的冰雹突然袭击了村里近五百亩果园，足足下了二十分钟的冰粒虽然没有把果树打死，但正值膨大期的苹果表皮却几乎全被砸出了一个个芝麻大小的褐色疤痕。到了十月采摘季，满山果子甜度丝毫未减，可前来收购的外地大客商看了一眼满脸麻点的果皮，立刻齐刷刷摇起头来——城里精品超市只认表皮光滑通红的“颜值果”，这些“丑苹果”连两块钱一斤都没人肯收。眼看几十万斤辛苦一年的收成就要烂在仓库里，全村果农急得吃不下饭，几位老人蹲在果园边抹起了眼泪。就在大家一筹莫展时，刚返乡创业的大学生小陈冒出了一个大胆念头：“既然大客商嫌弃咱果子丑，咱们干脆别遮掩，直接坦坦荡荡把这份‘冰雹印记’讲给全国消费者听！”她架起手机走进漫山果园开启直播，没有加任何美颜滤镜，直接把布满冰雹疤痕的苹果举到镜头前，诚恳还原了七月那场天灾与乡亲们坚持不打催熟剂、自然挂果的实情，随后当场一刀切开——饱满金黄的冰糖心与溅出来的清甜果汁瞬间惊艳了直播间网友。小陈还顺手给这批水果起了个幽默又真挚的名字：“被老天爷亲吻过的丑苹果，外表沧桑，内心超甜”，并以实惠的产地直发价推出尝鲜装，承诺不好吃全额赔付，同时发动村里青壮年连夜分级装箱、严把每颗果子的坏果剔除关。真诚永远是最能打动人心的力量！短短一晚，这场素颜助农直播吸引了数十万网友涌入点赞下单，第一批收到货的买家尝过清甜脆爽的口感后，更是纷纷自发晒图安利。不到十天，全村原本滞销的三十多万斤冰雹果全部抢购一空，果农不仅保住了本钱，每斤均价还比往年卖给中间商高出近一块钱。这场化丑为美的助农奇迹让乡亲们彻底开了窍：市场上固然有人追捧光鲜外表，但只要品质过硬、敞开心扉用诚实打动消费者，好东西终究不会被埋没。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thôn Hồng Pha cao nguyên Hoàng Thổ có táo lõi đường cực ngon nhưng tháng 7 bị mưa đá đập sẹo vỏ", "must_any_cn": ["红坡村", "冰糖心", "冰雹", "疤痕", "五百亩"]},
            {"id": "kp2", "label_vi": "Mùa thu hoạch táo vẫn ngọt nhưng vỏ xấu nên thương lái từ chối mua, hàng chục vạn cân sắp thối", "must_any_cn": ["客商", "丑苹果", "滞销", "两块", "烂"]},
            {"id": "kp3", "label_vi": "Sinh viên khởi nghiệp Tiểu Trần mở livestream không bộ lọc, thẳng thắn kể trận mưa đá và bổ táo khoe lõi đường", "must_any_cn": ["小陈", "直播", "滤镜", "切开", "果汁", "诚恳"]},
            {"id": "kp4", "label_vi": "Đặt tên hài hước 'táo xấu bị trời hôn, ngoài sẹo trong siêu ngọt', bán giá vườn cam kết hoàn tiền", "must_any_cn": ["外表", "内心超甜", "产地", "赔付", "实惠"]},
            {"id": "kp5", "label_vi": "Cư dân mạng ủng hộ mạnh, người mua ăn ngon tự truyền miệng, chưa tới 10 ngày bán sạch 30 vạn cân được giá cao", "must_any_cn": ["十天", "三十", "抢购一空", "晒图", "高出"]},
            {"id": "kp6", "label_vi": "Bài học: phẩm chất thật và sự trung thực chân thành luôn chinh phục được người tiêu dùng", "must_any_cn": ["品质", "诚实", "真诚", "埋没"]}
        ],
        "sample_summary": "卖不出去的“丑苹果”如何翻身\n西北高原红坡村因日照充足盛产脆甜冰糖心苹果，不料七月一场突降冰雹将五百亩果园的苹果表皮砸满褐色疤痕。十月秋收时果肉甜度丝毫未减，前来收购的外地客商却嫌品相带麻点不符精品超市标准，连两块钱一斤都不肯收，数十万斤收成眼看烂在仓库，乡亲愁苦落泪。\n返乡创业大学生小陈决意坦诚破局：她架起手机走进果园无滤镜直播，大方展示果皮伤疤，如实讲述灾情与不打催熟剂的自然种植过程，并当场切开露出晶莹冰糖心与丰沛果汁。她幽默命名其为“外表沧桑、内心超甜的丑苹果”，按实惠产地直发价推出尝鲜装且承诺不好吃全额赔付，又严格分拣剔除坏果。\n这份质朴真诚瞬间引爆直播间，数十万网友涌入支持，首批买家尝鲜后纷纷自发晒图推荐。不到十天，全村三十多万斤滞销果被抢购一空，均价反比往年卖给中间商高出近一元。乡亲们由此悟出商道：只要品质过硬并以诚实打动人心，好物绝不会被光鲜偏见埋没。"
    },
]

# --- Embedded: part_hsk6_suoxie_3.py ---
# HSK 6 Suoxie Essays Part 3: SX-021 .. SX-030

HSK6_SUOXIE_3 = [
    {
        "id": "SX-021", "title_cn": "一间只收“旧故事”的修鞋铺", "title_vi": "Tiệm sửa giày chỉ nhận 'chuyện cũ' làm kỷ niệm",
        "source_text": "在南京一条被高大法国梧桐遮蔽的老街拐角，六十八岁的老鞋匠孙师傅守着一间窄小却整洁的修鞋铺已有四十余年。店内一排排擦得发亮的木鞋楦、老式脚踏补鞋机与整齐悬挂的麻线锥子，无声诉说着半生光阴。如今网购一双新运动鞋不过百来块钱，穿旧了随手换新成为常态，愿意拿磨破底的旧鞋花十几块修补的年轻人越来越少，老街上的裁缝铺、修伞摊与钟表店接连关张，孙师傅的铺子却始终生意平稳，甚至每周都有不少人专程坐地铁跨城找他。除了钉掌补底手艺堪称一绝、针脚细密结实耐穿外，更吸引人的是他柜台后墙上那面贴满手写卡片的“旧鞋故事墙”。原来五年前，一位白领姑娘哭红着眼提来一双鞋跟摔断、皮面早已脱胶的普通红皮鞋，求孙师傅无论如何帮忙救活，因为那是已故母亲攒了三个月工资送给她的大学毕业礼物，她想穿着它走进下个月的婚礼礼堂，仿佛妈妈依然陪在身边。孙师傅听罢眼圈微微发热，二话不说连熬两夜，四处寻来质地相近的柔韧羊皮精心换面加固，连鞋内衬垫都替她换上柔软新皮，收工时只象征性收了二十元成本费，并笑着请姑娘在白卡片上写下一句话留念。从那天起，老鞋匠忽然发现，许多顾客执意修补一双早该淘汰的旧鞋，背后都藏着一段不愿割舍的岁月深情。于是他在店里备下彩纸和钢笔，凡是送修陪伴五年以上旧鞋的老客，只要愿意在卡片上留下一小段与鞋有关的回忆，就能享受半价优惠甚至免费保养。几年积累下来，泛黄墙壁上密密麻麻贴了三百多张暖心纸条：有陪建筑工程师走过十二座高原桥梁的磨白登山靴，有见证退休教师站满三十载三尺讲台的旧黑布鞋，也有记录异地恋人周末奔波相见里程的帆布鞋。每逢周末，不少年轻人特意走进小店，一边修补心爱旧物，一边静静读墙上的滚烫文字。孙师傅笑着摸了摸身旁磨损发亮的铁鞋楦说，时代走得太快，新鞋总能随时买到，可沾着脚印和记忆的旧鞋丢了就再也没有了；能帮人把旧时光稳稳缝牢，这门老行当就永远不会过时。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thợ sửa giày 68 tuổi họ Tôn ở Nam Kinh giữ tiệm hơn 40 năm dù nghề sửa đồ cũ dần mai một", "must_any_cn": ["孙师傅", "修鞋", "南京", "四十", "老街"]},
            {"id": "kp2", "label_vi": "5 năm trước một cô gái nhờ cứu đôi giày đỏ quà tốt nghiệp của người mẹ đã khuất để mặc trong lễ cưới", "must_any_cn": ["五年前", "红皮鞋", "母亲", "毕业", "婚礼"]},
            {"id": "kp3", "label_vi": "Ông thức 2 đêm sửa chu đáo chỉ lấy 20 tệ và xin cô viết một câu lưu niệm", "must_any_cn": ["两夜", "二十元", "卡片", "留念"]},
            {"id": "kp4", "label_vi": "Từ đó ông lập 'bức tường chuyện giày cũ': khách viết kỷ niệm giày dùng trên 5 năm được giảm nửa giá hoặc bảo dưỡng miễn phí", "must_any_cn": ["故事墙", "五年以上", "半价", "保养", "三百"]},
            {"id": "kp5", "label_vi": "Tường đầy kỷ niệm của kỹ sư, giáo viên, cặp đôi; giới trẻ cuối tuần tìm tới vừa sửa đồ vừa đọc chuyện", "must_any_cn": ["登山靴", "教师", "年轻人", "布鞋"]},
            {"id": "kp6", "label_vi": "Ông Tôn nói giày mới dễ mua nhưng ký ức không thể thay thế; khâu giữ thời gian cũ nên nghề không bao giờ lỗi thời", "must_any_cn": ["新鞋", "旧时光", "记忆", "过时"]}
        ],
        "sample_summary": "一间只收“旧故事”的修鞋铺\n在南京老街拐角，六十八岁的孙师傅守着一间整洁的小修鞋铺已有四十余年。如今网购新鞋廉价便捷，老街上的裁缝铺与修伞摊接连关门，唯独他的小店常年生意平稳，每周更有不少人坐地铁跨城光顾。除了精湛耐穿的补底手艺，最迷人的是柜台后那面“旧鞋故事墙”。\n缘起五年前，一位白领姑娘含泪送来一双跟断脱胶的旧红皮鞋求修，原来这是已故母亲赠予的大学毕业礼物，她期盼穿着它踏入婚礼礼堂。孙师傅深受触动，连熬两夜寻来相近羊皮细心换面加固，仅收二十元工本费，并请姑娘在卡片上写下一句话留念。老人由此洞察人们执意修旧鞋皆因珍藏岁月深情，遂备好纸笔立下规矩：凡送修陪伴五年以上旧鞋者，愿在卡片写下回忆即可享半价优惠或免费保养。\n数年下来，墙上贴满三百多张动人纸条，记录着陪工程师走过高原桥梁的登山靴、伴老教师站满讲台的黑布鞋以及异地恋人的帆布鞋，引来众多年轻人周末读故事。孙师傅抚着老鞋楦笑言：新鞋随时能买，带记忆的旧时光却难重来，替人把深情稳稳缝牢，老行当便永不过时。"
    },
    {
        "id": "SX-022", "title_cn": "一次被迫改道的沙漠考察", "title_vi": "Chuyến khảo sát sa mạc bất ngờ đổi hướng",
        "source_text": "二十世纪九十年代初，地质勘探队长陈志远带领六名队员深入塔克拉玛干沙漠腹地，执行为期两个月的常规水文与岩层测绘任务。出发前团队依照详尽卫星图划定了笔直高效的既定路线，一切物资、柴油与饮用水都按天数严密计算，几乎没有多留富裕余量，只求抢在酷暑来临前顺利撤出荒漠。就在进入沙漠第三周的傍晚，一场罕见的春季黑风暴骤然席卷而来，天色瞬息漆黑如夜，狂风夹杂着漫天砂砾将能见度压缩到不足三米，队伍的两辆越野车被迫紧靠背风坡扎营避险整整两天两夜。风沙停歇后，大家惊恐地发现，原定前方二十公里处的干河床通道已被高达十几米的流动新沙丘彻底吞没封死，如果硬着头皮强行翻越，极有可能陷车耗尽全部柴油。副队长急得主张干脆立刻原路撤回基地，虽然白跑三周，至少保住人员安全；而陈志远摊开等高线地图仔细核对风向与地形后，发现向东南偏离十五公里绕行一片从未勘测过的雅丹地貌低谷，不仅地势坚硬平坦便于通行，还可能找到古河道残留的浅层地下水。经过全员慎重表决，车队决定冒险绕行。令人意想不到的是，就在改道后的第二天正午，车队驶入一片寂静荒凉的红柳盐碱洼地时，年轻队员小吴突然叫停车辆——只见风蚀残丘脚下竟然隐约露出几排排列极其整齐的古老胡杨木桩与散落的汉唐风格彩陶碎片！随行具备考古常识的陈志远顿时心跳加速，立即用测绘仪精确记录了经纬度坐标、拍摄了上百张现场地质影像，并严令全员绝不私自翻动带走任何一片陶片。一周后车队顺利完成水文测绘平安返城，陈志远第一时间将那份意外坐标与照片移交给省文物考古研究所。经权威专家组奔赴现场发掘证实，那处因沙暴改道偶遇的荒僻洼地，竟是一座在史书上失踪逾千年的丝路重要驿站遗址，填补了西域交通史的关键空白！面对媒体采访时，陈志远笑着感慨：人生和科考一样，最宝贵的宝藏常常并不藏在笔直顺遂的计划表里，而是在遭遇风沙被迫拐弯时，你依然保持着抬头观察世界的警觉与敬畏。",
        "key_points": [
            {"id": "kp1", "label_vi": "Đội trưởng địa chất Trần Chí Viễn dẫn 6 người khảo sát sa mạc Taklamakan theo lộ trình định sẵn", "must_any_cn": ["陈志远", "塔克拉玛干", "地质", "勘探", "路线"]},
            {"id": "kp2", "label_vi": "Tuần thứ 3 gặp bão cát đen 2 ngày đêm, đụn cát mới chặn kín lối đi dự kiến", "must_any_cn": ["黑风暴", "沙丘", "吞没", "封死", "柴油"]},
            {"id": "kp3", "label_vi": "Phó đội trưởng muốn rút lui nhưng Trần Chí Viễn đề xuất vòng hướng Đông Nam qua thung lũng Yardang đất cứng", "must_any_cn": ["副队长", "撤回", "东南", "绕行", "雅丹"]},
            {"id": "kp4", "label_vi": "Ngày thứ hai đổi hướng tình cờ phát hiện cọc gỗ hồ dương và mảnh gốm thời Hán Đường", "must_any_cn": ["胡杨木", "陶片", "汉唐", "小吴", "坐标"]},
            {"id": "kp5", "label_vi": "Đội ghi tọa độ chụp ảnh, cấm lấy hiện vật rồi báo viện khảo cổ — xác nhận di chỉ dịch trạm Con đường tơ lụa thất lạc nghìn năm", "must_any_cn": ["考古", "丝路", "驿站", "遗址", "千年"]},
            {"id": "kp6", "label_vi": "Cảm nhận: kho báu quý nhất thường ẩn ở khúc rẽ bất ngờ khi ta giữ sự tỉnh táo quan sát", "must_any_cn": ["计划表", "拐弯", "观察", "宝藏", "风沙"]}
        ],
        "sample_summary": "一次被迫改道的沙漠考察\n上世纪九十年代初，地质勘探队长陈志远率六名队员深入塔克拉玛干沙漠腹地开展水文与岩层测绘。因油水补给精打细算，团队原拟沿着笔直既定路线高效完成任务。不料进入沙漠第三周突遇罕见春季黑风暴，车队被迫避险整整两昼夜。风止后众人惊觉前方干河床已被十余米高的新沙丘彻底封死，硬闯极易陷车耗尽柴油。\n副队长担忧安危主张原路撤回，陈志远却详查等高线地图，提议向东南绕行地势坚硬的雅丹低谷，既便通行又有望寻得浅层水源，终获全员表决通过。改道次日驶入盐碱洼地时，队员小吴意外在风蚀丘脚下发现成排古胡杨木桩与汉唐彩陶碎片。陈志远敏锐识出价值，即刻精确测录坐标并拍摄上百张影像，严令全员不得私动遗物。\n返城后他火速将资料移交省考古研究所，专家实地发掘证实此处竟是史书失踪千年的丝路重要驿站遗址，填补了西域交通史空白。面对采访陈志远笑言：人生最珍贵的宝藏未必藏在笔直计划表里，而在遭遇风沙被迫拐弯时，仍怀警觉与敬畏抬头观察未知世界。"
    },
    {
        "id": "SX-023", "title_cn": "不会说话的“静音理发店”", "title_vi": "Tiệm cắt tóc yên lặng không cần trò chuyện",
        "source_text": "三十岁的理发师阿强在大城市高端连锁美发沙龙做了八年发型总监，剪发技术口碑极佳，可他却一直干得身心疲惫。按照连锁店严苛的销售考核要求，发型师在剪发过程中必须不停找话题与顾客热络寒暄，顺势推销几千元的充值办卡与高价护发套餐，倘若月底业绩垫底，不仅绩效奖金扣光，还要在早会上当众检讨。阿强天生性格内向寡言，每次硬着头皮打断顾客闭目养神强行推销，自己心里都别扭得像吞了块石头，还眼睁睁看着不少怕吵的客人剪完一次便再也不回头。三年前，阿强攒够本钱毅然辞职，在居民区一条幽静林荫道旁租下一间极简原木风的小门面，亲自刷好素白墙面、摆上两盆翠绿龟背竹，贴出一张令过路人忍俊不禁的告示：“静音理发室——不办卡、不推销、不尬聊；剪发前沟通好发型需求后，全程静默，您可安心闭眼小睡或戴耳机听书。”开业第一周，同行们都在背后看笑话，觉得哪有做服务业不开口招揽充值的，肯定撑不过三个月就得关门大吉，连好心的房东也替他捏把汗。谁料短短一个月后，这家反其道而行之的“静音小店”竟在周边写字楼白领和高校师生中间口耳相传彻底火了！平时在职场里每天开不完会、回不完消息的社恐年轻人和疲惫上班族，推门进来只需花两分钟指着参考图敲定长短与层次，随后便能彻底卸下社交伪装，伴着轻柔的剪刀“咔嚓”声与窗外树影放空大脑四十分钟，连空气里都流淌着久违的松弛感。因为省去了无休止的口舌推销，阿强得以把百分之百的专注力倾注在每一缕发丝的线条修剪上，不仅成品发型自然好打理、返修率极低，口碑复购率更稳居全区第一。如今小店预约常常排到两周以后，甚至吸引了一位同样热爱专注手艺的听障年轻理发师加入搭档，两人通过平板图卡沟通细节，默契十足。阿强感慨地说，过去总以为把话说满才叫热情周到，直到顺从本心开起这间安静小店才明白，真正的优质服务不是强行打扰，而是精准读懂现代人最稀缺的那份清净与边界感。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thợ cắt tóc A Cường làm chuỗi lớn 8 năm nhưng mệt mỏi vì bị ép trò chuyện bán thẻ nạp tiền", "must_any_cn": ["阿强", "八年", "推销", "办卡", "内向"]},
            {"id": "kp2", "label_vi": "Anh nghỉ việc mở tiệm nhỏ 'cắt tóc im lặng': không bán thẻ, không tán gẫu, chỉ trao đổi 2 phút đầu", "must_any_cn": ["静音", "不办卡", "不推销", "不尬聊", "闭眼"]},
            {"id": "kp3", "label_vi": "Đồng nghiệp chê cười bảo 3 tháng sập tiệm, nhưng chỉ 1 tháng sau dân văn phòng và sinh viên truyền tai kéo đến đông nghịt", "must_any_cn": ["同行", "三个月", "一个月", "白领", "社恐"]},
            {"id": "kp4", "label_vi": "Không phân tâm mời chào nên anh dồn 100% tập trung vào tay nghề, tỷ lệ khách quay lại đứng đầu khu vực", "must_any_cn": ["专注", "复购", "两周", "预约"]},
            {"id": "kp5", "label_vi": "Anh còn hợp tác cùng một thợ trẻ khiếm thính giao tiếp qua thẻ hình máy tính bảng cực ăn ý", "must_any_cn": ["听障", "平板", "搭档", "默契"]},
            {"id": "kp6", "label_vi": "Rút ra triết lý dịch vụ: thấu hiểu nhu cầu yên tĩnh và ranh giới riêng tư mới là phục vụ đỉnh cao", "must_any_cn": ["服务", "边界感", "清净", "打扰"]}
        ],
        "sample_summary": "不会说话的“静音理发店”\n三十岁的理发师阿强在大城市高端连锁沙龙做了八年总监，剪发手艺出众却始终身心俱疲。连锁店严苛的销售考核迫使发型师不停寒暄并推销高价充值办卡，性格内向的阿强每次打断顾客休息硬推套餐都倍感煎熬，还眼看不少怕吵的客源流失。\n三年前，他攒够本钱辞职，在幽静居民区开了间别出心裁的“静音理发室”，明示不办卡、不推销、不尬聊，剪前两分钟看图敲定发型需求后全程静默，任顾客闭眼小睡或戴耳机放松。同行皆嘲笑其不懂经营撑不过三个月，不料仅一个月便在疲惫的白领与高校社恐年轻人间口耳相传彻底走红。\n省去口舌周旋后，阿强将全部专注倾注于修剪线条，成品自然易打理，复购率稳居全区首位，预约常排至两周后。小店还迎来一位听障年轻理发师加入搭档，两人借助平板图卡沟通细节默契十足。阿强由此感叹：真正高明的服务绝非强行打扰，而是读懂现代人最渴求的清净与边界感。"
    },
    {
        "id": "SX-024", "title_cn": "一张泛黄船票与失散半生的姐妹", "title_vi": "Tấm vé tàu ố vàng và hai chị em thất lạc nửa đời người",
        "source_text": "七十岁的退休中学音乐老师方阿姨，一辈子有个藏在心底的遗憾——她书柜深处珍藏着一张一九六八年从武汉开往重庆的江轮三等舱旧船票，票根背面用蓝墨水歪歪扭扭写着一行地址和名字“四川涪陵江畔小学，林小梅”。那是她十八岁随父母支援三线建设、乘船西行途中结识的同龄姑娘。当年两人在拥挤闷热的船舱里恰巧相邻铺位，三天两夜的逆水航程中，初次离家躲在被窝里哭鼻子的小方被爽朗乐观的小梅逗得破涕为笑，小梅不仅把随身带的一包炒花生全分给了她，下船前还郑重摘下家传的一枚银质小蝴蝶胸针塞进她手心，约定安顿好后立刻通信，有朝一日还要一起去爬山看雪。可阴差阳错，方阿姨刚到山区厂区不久便赶上两次单位搬迁，寄往江畔小学的三封信全被邮局盖着“查无此人”的红章原路退了回来，从此两位少女彻底断了音讯。一晃五十五年转瞬即逝，前年秋天，放假回家的孙女听奶奶又捧着那张旧船票轻声叹气，决定借助互联网帮奶奶圆梦。孙女把船票照片和那枚保存完好的银蝴蝶胸针拍成短视频发到地方寻亲公益板块，并没有抱太大指望。没想到短短两天内，这条满载岁月温情的帖子被重庆和涪陵本地网友接力转发了上万次，评论区满是素不相识的暖心祝福！第三天晚上，一名叫林浩的年轻医生激动地打来电话——他七十多岁的姑妈就叫林小梅，年轻时确实在江畔小学当过代课老师，后来因水库蓄水老校搬迁改了名，可姑妈这辈子念念不忘的，正是当年长江船上送出去的那枚银蝴蝶和那位爱唱歌的武汉姑娘！两周后，在两家儿孙的陪伴下，两位早已满头霜雪的七旬老人终于在重庆朝天门江边紧紧相拥。尽管岁月在彼此眼角刻满深纹，开口第一句却仍是五十多年前那声亲昵的“小方”“小梅”，两人手拉着手一起哼起了当年在甲板上合唱过的老歌，围观路人无不动容鼓掌。方阿姨笑着说，人生漫长难免走散，可只要心里那份善意和挂念没丢，时间终究会把美好的重逢悄悄还回来。",
        "key_points": [
            {"id": "kp1", "label_vi": "Cô Phương 70 tuổi giữ tấm vé tàu sông năm 1968 và chiếc trâm bướm bạc kỷ vật của cô bạn Lâm Tiểu Mai quen trên tàu", "must_any_cn": ["方阿姨", "船票", "1968", "一九六八", "林小梅", "银蝴蝶", "胸针"]},
            {"id": "kp2", "label_vi": "Hai cô gái 18 tuổi thân thiết suốt 3 ngày 2 đêm nhưng do chuyển chỗ và đổi tên trường nên mất liên lạc 55 năm", "must_any_cn": ["三天两夜", "查无此人", "五十五年", "搬迁", "音讯"]},
            {"id": "kp3", "label_vi": "Cháu gái đăng video tấm vé và trâm bạc lên mạng tìm người thân, dân mạng Trùng Khánh chia sẻ hơn vạn lần", "must_any_cn": ["孙女", "短视频", "转发", "上万", "寻亲"]},
            {"id": "kp4", "label_vi": "Đêm thứ 3 bác sĩ trẻ Lâm Hạo gọi tới xác nhận cô ruột mình chính là Lâm Tiểu Mai vẫn luôn nhớ bạn xưa", "must_any_cn": ["第三天", "林浩", "医生", "姑妈", "水库"]},
            {"id": "kp5", "label_vi": "Hai tuần sau hai bà cụ tóc bạc ôm nhau đoàn tụ bên bờ sông Trùng Khánh, cùng hát lại bài hát cũ năm xưa", "must_any_cn": ["朝天门", "相拥", "老歌", "合唱", "重逢"]},
            {"id": "kp6", "label_vi": "Cảm ngộ: đời người khó tránh thất lạc nhưng chỉ cần còn thiện ý và nỗi nhớ thì thời gian sẽ trả lại cuộc hội ngộ", "must_any_cn": ["走散", "挂念", "善意", "重逢"]}
        ],
        "sample_summary": "一张泛黄船票与失散半生的姐妹\n七十岁的退休音乐教师方阿姨珍藏着一张一九六八年从武汉赴重庆的旧船票与一枚银蝴蝶胸针。十八岁随父母西行时，她在拥挤江轮上与邻铺同龄姑娘林小梅共度三天两夜，临别获赠家传胸针并互留地址相约通信。岂料后来厂区两次搬迁、老校易名，寄出的三封信皆盖上“查无此人”退回，两人就此彻底断了音讯，一晃失散五十五年。\n前年孙女心疼奶奶对着旧票叹气，将船票与胸针拍成短视频发到地方寻亲公益板块，未料两日内获重庆与涪陵网友接力转发上万次。第三天夜里，年轻医生林浩激动致电，证实其七旬姑妈正是因水库蓄水迁校而失联、却念叨银蝴蝶半生的林小梅。\n两周后，在双方晚辈陪同下，两位满头霜雪的老人终于在重庆朝天门江边紧紧相拥，亲昵互唤小名并携手合唱甲板老歌，令路人鼓掌动容。方阿姨欣慰笑叹：人生漫长难免走散，只要心底那份善意与挂念未丢，时光终会把美好重逢悄悄送回。"
    },
    {
        "id": "SX-025", "title_cn": "把错误留在墙上的陶瓷博物馆", "title_vi": "Bảo tàng gốm sứ treo đầy những sản phẩm hỏng lên tường",
        "source_text": "在景德镇一座备受年轻设计师喜爱的现代陶瓷艺术馆里，一楼最宽敞气派的主展厅并没有陈列价值连城的传世完美官窑珍品，而是用整整三十米长的洁白展墙，密密麻麻挂满了一千多件开裂变形、釉色流淌斑驳甚至烧成黑炭块的“失败废瓷”，暖黄射灯光线柔和地打在每一道残缺裂纹与气泡上，展厅入口处醒目地写着五个大字——“失败标本馆”。创办这座独特展馆的，是陶瓷艺术大师林青。十年前他回乡筹建个人艺术馆时，助手和策展人一致建议把历年来最光鲜昂贵的获奖代表作摆在核心位置，至于仓库角落那十几大箱烧废的残次品，干脆趁早拉去填路省得占地方，以免有损大师在藏家心中的完美声誉。林青却果断叫停了清理卡车，亲自从尘土里把那些歪歪扭扭的残瓷一件件捧出来清洗归档，并在每件废品下方附上一张详尽的“诊断卡片”，客观记录当年的泥料配比、窑温曲线失控原因以及开裂的物理教训，字迹工整坦率得像一份医学病历。例如一件胎体严重塌陷的青瓷大瓶旁边写着：“二零一四年冬，因贪快缩短阴干周期两天，入窑升温至一千两百度时水汽爆裂，损失耗时三月；从此严守自然阴干七日铁律。”展馆开放后，竟然出乎意料地成了全国美院学生和创业青年最爱驻足沉思的“网红打卡地”。许多习惯了在社交媒体上只看到别人光鲜成功瞬间的年轻人，站在那面令人震撼的残瓷墙前长久伫立，有人甚至在留言簿上动情写下：“原来大师也不是天生一烧就成，看到这一千次跌倒的诚实记录，我面对实验失败时突然不那么害怕了。”更意想不到的是，几位青年陶艺家在细细端详几件釉面因窑温失控而意外流淌出奇异星云纹路的“废瓶”后，竟从中悟出了全新的窑变釉色配方，一举斩获国际工艺设计金奖。林青笑着说，世上所有博物馆都在歌颂终点处的鲜花与掌声，总该有一间屋子诚实地向漫长路途中的汗水与试错致敬——因为没有那一千件勇敢的失败品垫脚，就绝不会诞生第一件惊艳世人的完美佳作。",
        "key_points": [
            {"id": "kp1", "label_vi": "Nghệ sĩ gốm Lâm Thanh ở Cảnh Đức Trấn lập 'phòng trưng bày mẫu thất bại' treo hơn 1.000 bình gốm hỏng nứt trên tường chính", "must_any_cn": ["景德镇", "林青", "失败标本馆", "一千", "废瓷", "残次品"]},
            {"id": "kp2", "label_vi": "Trợ lý từng khuyên vứt đồ hỏng lấy chỗ trưng bày tác phẩm đoạt giải, nhưng ông ngăn lại", "must_any_cn": ["助手", "获奖", "叫停", "清", "填路"]},
            {"id": "kp3", "label_vi": "Ông gắn thẻ 'chẩn đoán' ghi rõ nguyên nhân phối đất, nhiệt lò và bài học từng sản phẩm hỏng", "must_any_cn": ["诊断卡片", "诊断卡", "泥料", "窑温", "教训", "阴干"]},
            {"id": "kp4", "label_vi": "Phòng trưng bày hút đông sinh viên mỹ thuật và người trẻ khởi nghiệp, giúp họ vơi nỗi sợ thất bại", "must_any_cn": ["美院", "留言簿", "跌倒", "害怕", "打卡"]},
            {"id": "kp5", "label_vi": "Vài nghệ sĩ trẻ còn nảy sáng tạo từ hoa văn men chảy lỗi trên bình hỏng và giành giải vàng thiết kế quốc tế", "must_any_cn": ["窑变", "星云", "配方", "金奖", "国际"]},
            {"id": "kp6", "label_vi": "Triết lý: không có nghìn lần thử sai dũng cảm lót đường sẽ không thể có tuyệt tác hoàn mỹ", "must_any_cn": ["试错", "垫脚", "完美", "致敬", "掌声"]}
        ],
        "sample_summary": "把错误留在墙上的陶瓷博物馆\n在景德镇一座备受年轻人喜爱的现代陶瓷艺术馆内，最气派的一楼主展厅并未陈列完美珍品，而是建成了别具一格的“失败标本馆”——三十米白墙上挂满了一千多件开裂、变形甚至烧黑的废瓷。\n十年前，陶瓷大师林青回乡建馆，助手与策展人皆力主将历年获奖名作摆在核心，把仓库十几箱残次品拉去填路。林青却断然叫停卡车，亲手将歪扭残瓷洗净归档，并为每件废品附上客观“诊断卡片”，详记当年泥料配比、窑温失控原因及如“贪快缩短阴干期致爆裂”等教训。\n开馆后，这面坦诚的残瓷墙竟成为全国美院学子与创业青年热衷打卡沉思之地。看惯网络光鲜成功的年轻人留言感慨，目睹大师千次跌倒的诚实记录后，面对挫败不再害怕。更有青年陶艺家从窑温失控造就的奇异星云釉纹中受启，研出全新窑变配方并摘得国际工艺设计金奖。林青笑言：世间展馆皆歌颂终点掌声，总需一屋向汗水试错致敬，唯有千件失败品垫脚，方能托起完美佳作。"
    },
    {
        "id": "SX-026", "title_cn": "风雪高速上的免费热粥摊", "title_vi": "Quầy cháo nóng miễn phí bên cao tốc trong bão tuyết",
        "source_text": "前年春运返乡高峰期，一场罕见的冻雨叠加暴雪突袭中部某省，导致穿境而过的南北高速公路大面积结冰封路，绵延十几公里的上千辆返乡客车与私家车被困在荒郊路段进退两难。夜幕降临后气温骤降至零下八度，不少毫无防备的车主油箱告急不敢长时间开暖风，车上带的干粮和矿泉水也早已消耗殆尽，老人和孩子蜷缩在冰冷车厢里又饥又寒，焦急万分。高速护栏外不到五百米处，便是世代务农的青石村。当晚八点，村里经营小农家乐的老板老李站在自家二楼阳台，望着高速路上一眼望不到头的红色刹车尾灯，心里顿时揪成一团。他立刻在村民微信群里发了条语音：“高速上困了上千号赶回家过年的外乡人，天这么冷肯定饿坏了，咱凑点米面熬锅热粥送上去吧！”响应之快超乎想象——短短二十分钟，几十户村民纷纷扛着自家的大米、红薯、挂面、鸡蛋和崭新保温桶汇集到老李院子里，大铁锅一口气架起了六口，柴火烧得噼啪作响，院里热气腾腾驱散了刺骨寒意。凌晨零点，老李带着二十多名身强力壮的青壮年村民，深一脚浅一脚踩着齐膝深雪，用扁担和农用三轮车把滚烫的八宝粥、煮鸡蛋和开水壶沿着护栏边的小道送到了高速路肩上。当被困了近十个小时的司机们推开车门，看见风雪中冒着白气的大铁桶，听见乡亲们扯着嗓子大喊“免费喝热粥，老人孩子先来，千万别客气”时，许多精疲力竭的大汉瞬间红了眼眶。有几位感动不已的车主硬要扫码转账给钱，被村民们连连摆手挡了回去：“出门在外谁没个难处，大过年的图个平安顺遂，给钱可就见外了！”那场冻雨整整持续了两夜一天，青石村村民也自发轮班守在路边送了整整四顿热饭，直到除夕前一天上午道路抢通、车流缓缓启动。临别时，绵延数公里的车队齐刷刷鸣响清脆而绵长的喇叭致谢，回荡在银装素裹的山野之间。后来，许多受助车主默默记下了青石村的名字，开春后纷纷自发网购村里的滞销干香菇和蜂蜜，甚至假期带着全家特意来村里游玩消费。雪夜里端出的一碗朴素热粥，不仅暖透了无数异乡游子的胃，更把一份跨越山海的善意深深写进了彼此心间。",
        "key_points": [
            {"id": "kp1", "label_vi": "Đợt cao điểm về quê ăn Tết, mưa băng bão tuyết làm kẹt hơn nghìn xe trên cao tốc, hành khách đói rét", "must_any_cn": ["冻雨", "暴雪", "高速", "上千辆", "零下八度", "被困"]},
            {"id": "kp2", "label_vi": "Chủ quán nông gia lão Lý ở thôn Thanh Thạch cạnh cao tốc kêu gọi dân làng góp gạo trứng nấu 6 nồi cháo lớn", "must_any_cn": ["青石村", "老李", "微信群", "大米", "铁锅", "热粥"]},
            {"id": "kp3", "label_vi": "Nửa đêm hơn 20 thanh niên lội tuyết gánh cháo nóng, trứng luộc, nước sôi ra cao tốc phát miễn phí ưu tiên người già trẻ nhỏ", "must_any_cn": ["凌晨", "深雪", "免费", "鸡蛋", "老人孩子"]},
            {"id": "kp4", "label_vi": "Tài xế cảm động muốn trả tiền nhưng dân làng từ chối, kiên trì nấu 4 bữa suốt hai đêm một ngày tới lúc thông đường", "must_any_cn": ["转账", "拒", "摆手", "四顿", "抢通"]},
            {"id": "kp5", "label_vi": "Lúc xe lăn bánh cả đoàn dài bấm còi cảm ơn vang vọng núi đồi", "must_any_cn": ["鸣响", "喇叭", "致谢"]},
            {"id": "kp6", "label_vi": "Ra xuân nhiều chủ xe từng được giúp chủ động mua nấm mật ong ủng hộ và đưa gia đình về thôn du lịch", "must_any_cn": ["香菇", "蜂蜜", "游玩", "善意"]}
        ],
        "sample_summary": "风雪高速上的免费热粥摊\n前年春运返乡高峰，中部某省突遭冻雨叠加暴雪，高速公路结冰封路，绵延十几公里的上千辆车被困荒郊。入夜气温骤降至零下八度，油粮耗尽的旅客与老幼在冰冷车厢里又饥又寒。\n护栏外五百米便是青石村。当晚农家乐老板老李望见高速路漫长尾灯于心不忍，立刻在村微信群号召乡亲熬粥救急。仅二十分钟，几十户村民扛来大米、红薯与鸡蛋，一口气支起六口大铁锅连夜生火。凌晨零点，老李带领二十多名青壮年踩着深雪，用扁担与三轮车把滚烫八宝粥、煮鸡蛋和开水挑到高速路肩，高喊免费供应、优先照顾老人孩子。被困近十小时的司乘纷纷红了眼眶，欲扫码转账付钱却遭村民连连摆手谢绝。\n冻雨持续两夜一天，村民轮班送出整整四顿热饭，直至道路抢通。车队缓缓启动之际，绵延数公里的车辆齐刷刷鸣响长喇叭深情致谢。开春后，众多受助车主铭记青石村，自发网购村中滞销香菇与蜂蜜，还携全家重返游玩。雪夜一碗无私热粥，不仅暖透游子归途，更播下跨越山海的双向善意。"
    },
    {
        "id": "SX-027", "title_cn": "坚持手写菜谱的百年面馆", "title_vi": "Quán mì trăm năm kiên trì thực đơn viết tay theo mùa",
        "source_text": "苏州古城区一条临河老街上，坐落着一家传了四代人的百年面馆“松鹤楼面坊”，青砖门头下终日飘荡着醇厚高汤香气。在如今满街餐馆全都换上彩色灯箱大图菜单与桌面扫码点单的数字化浪潮下，这家老店却始终保留着一项近乎固执的传统：每天早晨六点开门前，现年五十岁的第四代传人陆师傅都会端坐木案前研墨铺纸，用工整秀丽的小楷毛笔字，在木框宣纸水牌上亲手写下当日仅供应的六款时令浇头面。不少初次光顾的外地年轻游客见没有手机扫码菜单，不禁好奇地问：常年印一张塑封菜单贴在墙上多省事，何必每天清早费力重写一遍？陆师傅笑着擦拭案板解释道：“老苏州吃面讲究‘不时不食’。今天清晨太湖渔船刚送来一筐活蹦乱跳的肥嫩河虾，水牌上才敢写‘三虾面’；明天若遇阴雨发大水虾不鲜了，咱宁可从纸上划掉绝不拿冷冻货糊弄人！每天手写这六行字，就是逼着厨师天亮前必须先亲眼验货，摸清每味食材的真实成色才敢落笔。”这看似笨拙的日课背后，藏着对食材极致的敬畏与透明。更让食客津津乐道的是，每逢深秋蟹肥、冬至羊肉飘香或清明春笋破土，陆师傅不仅在菜牌旁细心附上一两句清雅的节气小诗，还总能一眼记住老街坊的细微忌口——张大爷面条要烂些免青蒜，李阿姨汤头要清淡少放油，从不用冰冷机器备注便端得恰如其分。近两年，曾有外地大型餐饮资本看中老店金字招牌，开出数百万加盟费想把面坊改造成中央厨房统一配送料理包的全国连锁品牌。陆师傅客气送客，毫不犹豫地拒绝了这笔诱人巨款。他对儿子语重心长地说：“一旦用冷冻料理包代替每天清晨的手写水牌，挣的钱或许翻十倍，可老祖宗留下的鲜味与人情味就彻底死了。”如今，儿子大学毕业后没有去大厂卷职场，反而主动回到河畔老屋拜父学艺，既在案头练起毛笔小楷，又巧用短视频记录每天清晨寻觅时令鲜货的匠心日常，让这间手写水牌的百年老面馆，在数字时代依然飘散着最纯粹动人的江南烟火香。",
        "key_points": [
            {"id": "kp1", "label_vi": "Quán mì 4 đời ở Tô Châu không dùng mã QR mà mỗi 6 giờ sáng chủ quán Lục tự viết bút lông 6 món theo mùa lên bảng giấy", "must_any_cn": ["陆师傅", "苏州", "手写", "水牌", "小楷", "六款"]},
            {"id": "kp2", "label_vi": "Lý do: giữ nguyên tắc 'bất thời bất thực', buộc đầu bếp tự kiểm hàng tươi mỗi sáng, không dùng đồ đông lạnh lấp liếm", "must_any_cn": ["不时不食", "冷冻", "验货", "三虾面", "鲜"]},
            {"id": "kp3", "label_vi": "Ông còn đề thơ tiết khí cạnh thực đơn và thuộc lòng khẩu vị kiêng kỵ của từng vị khách quen xóm giềng", "must_any_cn": ["节气", "小诗", "忌口", "老街坊"]},
            {"id": "kp4", "label_vi": "Tập đoàn lớn trả hàng triệu tệ mời nhượng quyền dùng bếp trung tâm gói sẵn nhưng ông Lục kiên quyết từ chối", "must_any_cn": ["资本", "数百万", "中央厨房", "料理包", "拒绝"]},
            {"id": "kp5", "label_vi": "Ông nói dùng đồ gói sẵn kiếm gấp mười nhưng đánh mất hương vị tươi và tình người tổ tiên để lại", "must_any_cn": ["鲜味", "人情味", "老祖宗"]},
            {"id": "kp6", "label_vi": "Con trai tốt nghiệp đại học tự nguyện về nối nghề, vừa tập chữ tiểu khải vừa quay video lan tỏa tinh hoa quán cũ", "must_any_cn": ["儿子", "拜父学艺", "短视频", "烟火"]}
        ],
        "sample_summary": "坚持手写菜谱的百年面馆\n苏州临河老街的百年面馆“松鹤楼面坊”至今拒绝桌面扫码点单。每天清晨六点开门前，五十岁的第四代传人陆师傅必先研墨铺纸，用清秀毛笔小楷在宣纸水牌上亲手写下当日仅售的六款时令浇头面。\n面对年轻游客好奇为何不印一张塑封菜单省事，陆师傅笑着阐明老苏州“不时不食”的传统：太湖渔船刚送来鲜活河虾才敢卖三虾面，若遇阴雨货不鲜宁可停售，绝不拿冷冻品敷衍食客。每日手写六行菜牌，实则是倒逼自己天亮亲眼验货。除了在牌旁雅题节气小诗，他还熟记老街坊的细微忌口，不靠电子备注便端得恰如其分。\n近年有大型餐饮资本愿掷数百万买断招牌，将其改为中央厨房配送料理包的全国连锁店，陆师傅毫不犹豫拒绝，坦言若用料理包取代清晨手写水牌，赚钱翻倍却会葬送老祖宗留下的鲜味与人情味。可喜的是，大学毕业的儿子主动返乡拜父学艺，既苦练小楷又借短视频记录清晨寻鲜日常，令老店在数字时代依旧烟火飘香。"
    },
    {
        "id": "SX-028", "title_cn": "那台陪全村过冬的旧放映机", "title_vi": "Chiếc máy chiếu phim cũ bầu bạn cùng cả làng qua mùa đông",
        "source_text": "上世纪八十年代初，地处偏远丘陵的榆树沟村还没有通上有线电视，天一黑全村便陷入沉寂。当时二十四岁的退伍青年老杨，用全部复员费从县城旧货市场淘回了一台十六毫米老式胶片电影放映机和十几盘经典老电影拷贝，从此成了方圆三十里乡亲们翘首以盼的“露天放映员”。每逢农闲夏夜或腊月寒冬，只要村口打谷场竖起两根竹竿绷上大白布，周围三五个村子的老老少少便搬着小马扎、揣着烤红薯蜂拥而至。老杨摇动片盘，光束划破夜空，银幕上英雄豪情与人间喜剧轮番上演，欢笑声与惊叹声让清苦的乡村日子瞬间熠熠生辉。为了不让穷山村的孩子看不起电影，老杨几十年来从未收过一分门票，全靠白天在镇上修收音机挣的微薄手艺钱贴补灯泡和胶片磨损费，每次收场后都要仔仔细细给镜头擦拭上油。随着时代飞跃，彩电、智能手机和县城巨幕影院相继普及，年轻人们不再围在寒风里看模糊的黑白胶片，打谷场渐渐冷清下来。很多人以为老杨那台锈迹斑斑的旧机器终于该送进废品站了，可去年寒冬的一场意外停电，却让尘封十年的老放映机再度惊艳了全村。那天傍晚大雪压断山外高压线，全村停电断网整整两晚，手机电量耗尽、电视黑屏，原本各自闷在屋里刷手机的村民一时手足无措。年逾六旬的老杨立刻从防潮木箱里请出保养得锃亮的老放映机，接上村委会的小型柴油发电机，在村礼堂挂起白布，重新放起了《地道战》和《小兵张嘎》。当熟悉的胶片转动沙沙声与雄壮配乐再度响起，全村老少挤在暖烘烘的礼堂里，头发花白的老人兴奋地给孙辈讲述当年记忆，平时只顾着低头打游戏的少年竟也看得全神贯注、掌声不断。那个没有网络信号的大雪之夜，成了全村人近十年来聊得最热乎、靠得最近的一个团圆晚会。此后，村里年轻干部专门在文化礼堂开辟了“老杨怀旧胶片角”，每逢重大节日依然请老杨放上一场老电影。光影流转四十余载，旧机器放映的早已不止是斑驳画面，更是把整座村庄的心紧紧聚在一起的共同记忆。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thập niên 80, cựu binh trẻ lão Dương mua máy chiếu phim nhựa 16mm chiếu miễn phí cho cả vùng suốt nhiều thập kỷ", "must_any_cn": ["老杨", "十六毫米", "放映机", "免费", "打谷场", "白布"]},
            {"id": "kp2", "label_vi": "Khi TV, điện thoại và rạp hiện đại phổ biến, sân chiếu dần vắng lặng, máy cũ cất vào rương", "must_any_cn": ["彩电", "智能手机", "冷清", "尘封"]},
            {"id": "kp3", "label_vi": "Mùa đông năm ngoái tuyết làm đứt điện mất mạng cả làng suốt 2 đêm, mọi người lúng túng", "must_any_cn": ["大雪", "停电", "断网", "手足无措"]},
            {"id": "kp4", "label_vi": "Lão Dương ngoài 60 tuổi mang máy cũ chạy máy phát điện chiếu phim kinh điển tại hội trường thôn", "must_any_cn": ["发电机", "礼堂", "地道战", "张嘎", "沙沙"]},
            {"id": "kp5", "label_vi": "Người già kể chuyện xưa cho cháu, thanh thiếu niên thích thú tạo nên đêm sum vầy ấm cúng nhất 10 năm", "must_any_cn": ["全神贯注", "掌声", "团圆", "十年"]},
            {"id": "kp6", "label_vi": "Cán bộ trẻ lập 'góc phim nhựa hoài niệm lão Dương', tiếp tục gắn kết ký ức chung cả làng mỗi dịp lễ", "must_any_cn": ["胶片角", "节日", "共同记忆", "聚在一起"]}
        ],
        "sample_summary": "那台陪全村过冬的旧放映机\n上世纪八十年代初，偏远山村榆树沟尚未通电视，二十四岁的退伍青年老杨花光复员费淘回一台十六毫米老式胶片放映机，从此在村口打谷场挂起白布，数十年如一日为方圆几十里乡亲免费放映露天电影，全凭白天修收音机的手艺钱贴补耗材，照亮了清苦乡村的夜晚。\n随着彩电、智能手机与巨幕影院普及，露天打谷场日渐冷清，旧放映机也在防潮箱中尘封十年。谁料去年寒冬大雪压断山外高压线，全村停电断网整整两晚，手机耗尽、电视黑屏，惯于各自独处的村民顿时手足无措。\n年过六旬的老杨迅速请出保养锃亮的旧机器，接上村委会小型柴油发电机，在暖融融的礼堂重放《地道战》与《小兵张嘎》。伴随熟悉沙沙声，白发老人兴致勃勃向孙辈追忆往昔，向来沉迷游戏的少年亦看得全神贯注、掌声不断，造就了十年来全村最热乎的团圆晚会。此后村干部专设“老杨怀旧胶片角”，每逢佳节重温经典，用流转光影把整座村庄的共同记忆紧紧凝聚。"
    },
    {
        "id": "SX-029", "title_cn": "半途折返的登顶之路", "title_vi": "Bước ngoặt quay đầu ngay sát đỉnh tuyết sơn",
        "source_text": "热爱高海拔登山的业余登山领队老郑，用了整整三年时间系统拉练体能、钻研冰雪技术，就是为了圆自己登顶西南一座海拔六千一百米雪山的终极梦想。去年十月，他带领四名经验丰富的队友整装出发，一路克服严重高原反应与陡峭碎石坡，在第五天清晨终于推进至海拔五千七百米的冲顶前锋营地，所有人都难掩即将圆梦的激动。按计划，当天中午十二点前必须登顶下撤，以避开午后高原多变的强风降雪。冲顶那日凌晨三点，五人结组踩着冰爪迎着刺骨寒风艰难攀登，离洁白耀眼的顶峰雪脊只剩下最后不到两百米垂直高度时，队伍末尾体能相对较弱的队友小刘突然呼吸急促、脚步踉跄，出现明显的嘴唇发紫与意识恍惚——这是极其致命的急性高原肺水肿前兆！偏巧就在此时，远处山谷涌起大片灰黑色厚云，气压骤降，暴风雪眼看提前来袭。老郑看着抬头几乎触手可及的雪山顶峰，内心剧烈天人交战：三年汗水、数万元装备开销与近在咫尺的荣耀就在眼前，队伍里甚至有人焦急建议让另一名体格强壮的队友先护送小刘慢撤，剩下三人一鼓作气冲上顶峰拍张合影，来回不过多花四十分钟。经验老到的老郑抬头望了一眼迅速扑来的乌云，深知暴雪一旦封山，分兵两路不仅小刘命悬一线，冲顶者同样可能全军覆没。他深吸一口稀薄冷空气，斩钉截铁下达全队撤退命令：“山永远立在这里不会跑，命只有一条！现在全员放弃登顶，立刻护送小刘下撤到低海拔安全区！”全队四人齐心协力轮流搀扶保护小刘，冒着渐起的风雪一路紧急下降了整整一千二百米海拔。傍晚抵达大本营吸上氧气并送医救治后，医生后怕地告诉他们：“再晚下撤两小时，小刘极可能有生命危险！”就在他们刚进大本营半小时后，山顶果然爆发了狂暴白毛风，能见度归零。虽然遗憾错失了筹备三年的登顶合影，小刘康复后泪流满面地紧握老郑的手致谢，全队也无不对领队的果敢敬佩不已。老郑望着云雾散去后重现圣洁的雪峰淡然一笑：真正的登山强者，从不以征服自然炫耀，而是懂得在最接近虚荣的最后一刻，勇敢战胜内心的贪念，把每一位同行者平安带回家。",
        "key_points": [
            {"id": "kp1", "label_vi": "Trưởng đoàn leo núi lão Trịnh chuẩn bị 3 năm dẫn 4 đồng đội chinh phục đỉnh tuyết cao 6.100m", "must_any_cn": ["老郑", "三年", "六千一百", "雪山", "队友"]},
            {"id": "kp2", "label_vi": "Chỉ còn chưa đầy 200m tới đỉnh thì đồng đội Tiểu Lưu có dấu hiệu phù phổi cấp nguy hiểm và bão tuyết ập tới sớm", "must_any_cn": ["两百米", "小刘", "肺水肿", "嘴唇发紫", "暴风雪", "乌云"]},
            {"id": "kp3", "label_vi": "Có người khuyên tách nhóm để 3 người lên đỉnh chụp ảnh, nhưng lão Trịnh kiên quyết ra lệnh toàn đội bỏ đỉnh rút lui cứu người", "must_any_cn": ["分兵", "合影", "放弃登顶", "撤退", "山永远"]},
            {"id": "kp4", "label_vi": "Cả nhóm dìu Tiểu Lưu hạ nhanh 1.200m về trại chính cấp cứu; bác sĩ nói chậm 2 giờ sẽ mất mạng", "must_any_cn": ["一千二百", "大本营", "医生", "两小时", "生命危险"]},
            {"id": "kp5", "label_vi": "Nửa giờ sau trên đỉnh thực sự nổ ra bão tuyết mù mịt, cả đội càng khâm phục quyết định đúng đắn", "must_any_cn": ["半小时", "白毛风", "敬佩", "康复"]},
            {"id": "kp6", "label_vi": "Triết lý leo núi: bản lĩnh thật sự là chiến thắng lòng tham sát đỉnh để đưa mọi đồng đội bình an trở về", "must_any_cn": ["征服", "贪念", "平安", "带回家"]}
        ],
        "sample_summary": "半途折返的登顶之路\n登山领队老郑苦练体能三年，去年十月率四名队友挑战西南海拔六千一百米雪山。冲顶当日凌晨出发，历尽艰辛攀至距顶峰不足两百米雪脊时，队尾小刘突然呼吸急促、嘴唇发紫且神志恍惚，显露致命急性高原肺水肿前兆，偏巧山谷乌云翻涌、暴风雪提前逼近。\n面对三年心血与近在咫尺的顶峰，有人焦急提议分兵两人护送小刘慢撤，其余三人抓紧冲顶合影。经验丰富的老郑望见乌云，深知暴雪封山之际兵分两路极易酿成险情，当即喝令“山永远不会跑，命只有一条”，果断命令全队放弃登顶，轮流搀扶小刘冒雪急降海拔一千二百米直奔大本营吸氧送医。\n傍晚获救后医生直言若晚两小时恐有生命危险，而他们抵营半小时后山顶果真爆发白毛风，能见度归零。虽遗憾错失登顶合影，康复的小刘含泪致谢，全队对领队敬佩不已。老郑望着圣洁雪峰淡然感悟：真正强者从不炫耀征服自然，而是在最接近虚荣时克制贪念，将每位伙伴平安带回家。"
    },
    {
        "id": "SX-030", "title_cn": "被一只流浪狗改变的小镇书吧", "title_vi": "Hiệu sách thị trấn nhỏ đổi đời nhờ một chú chó lang thang",
        "source_text": "南方某旅游古镇外围一条偏僻小巷里，青年文创人阿远怀揣开一家安静独立书店的理想，倾尽积蓄租下一间清代老院落开起了一间清雅书吧，院中栽满翠竹，屋内陈列着他苦心淘来的地方文史典籍。可惜因为巷子位置实在太偏、远离热闹主街缺乏自然曝光，开业半年多每天进店客人屈指可数，有时整整三天连一杯咖啡都卖不出去。眼看房租水电节节透支、存款几乎见底，阿远满怀挫败，连关门转行的转让告示都悄悄写好了草稿。转折来自一个凄风苦雨的冬夜。打烊前，一只左耳缺了一小块、瘦骨嶙峋的黄色流浪土狗瑟瑟发抖地蜷缩在门廊屋檐下躲雨，眼神怯生生却透着渴望。阿远动了恻隐之心，赶紧拿干毛巾帮它擦干雨水，又把晚饭剩下的肉汤和温热米饭盛进旧碗递了过去。没想到这只极通人性的小狗吃完饭并不乱跑，第二天竟早早端坐在青石门墩旁，每逢有迷路游客走进幽静小巷东张西望时，它便摇着尾巴乖巧地上前轻轻引路，把客人稳稳领到书吧木门前，自己则规矩地趴在门垫上绝不乱吠打扰看书。阿远给它取名“阿福”，带它打齐疫苗洗得干干净净，还在脖子上系了条写着“首席迎宾员”的红丝巾。奇妙的事情发生了：第一位在巷口迷路被阿福一路带进书吧的旅行摄影博主惊喜万分，拍下了这位热情又懂礼貌的“导游小狗”和静谧雅致的院落书屋发到网上，短短三天竟收获数十万点赞！无数专程来古镇寻找阿福的游客循着巷子慕名而来，推门后惊喜地发现这里不仅有乖巧迎客的阿福，更有精选的江南地方史志、现磨手冲咖啡与窗外婆娑竹影。冷清半年的书吧瞬间扭亏为盈，阿远不仅保住了梦想小院，还特意在书吧一角设立了“流浪动物公益义卖架”，将每卖出一杯“阿福特调拿铁”的利润捐出两元，联合镇上热心居民帮助周边二十多只流浪猫狗完成了绝育与领养安置。每逢晴朗午后，阿福懒洋洋地趴在洒满阳光的门槛边打盹，阿远笑着感叹：原本以为是自己收留救济了一只落魄小狗，到头来，其实是它用纯粹的忠诚与善意，救活了这间差点消失的温暖书屋。",
        "key_points": [
            {"id": "kp1", "label_vi": "A Viễn mở quán sách trong ngõ vắng cổ trấn ế ẩm nửa năm, suýt phải sang nhượng đóng cửa", "must_any_cn": ["阿远", "书吧", "偏僻", "半年", "关门", "转行"]},
            {"id": "kp2", "label_vi": "Đêm mưa rét anh thương cảm lau khô và cho chú chó vàng hoang gầy gò ăn cơm nóng", "must_any_cn": ["冬夜", "流浪", "土狗", "毛巾", "米饭", "肉汤"]},
            {"id": "kp3", "label_vi": "Chú chó thông minh tự ngồi cổng dẫn khách lạc vào quán, anh đặt tên A Phúc tiêm phòng đeo khăn 'lễ tân trưởng'", "must_any_cn": ["阿福", "引路", "迎宾", "疫苗", "丝巾"]},
            {"id": "kp4", "label_vi": "Blogger du lịch quay video A Phúc dẫn đường gây sốt hàng trăm nghìn lượt thích, khách ùn ùn kéo tới", "must_any_cn": ["博主", "点赞", "慕名而来", "扭亏为盈"]},
            {"id": "kp5", "label_vi": "Quán hồi sinh, anh lập kệ gây quỹ trích 2 tệ mỗi ly cà phê giúp triệt sản và tìm chủ cho hơn 20 chó mèo hoang", "must_any_cn": ["公益", "两元", "绝育", "领养", "二十多只"]},
            {"id": "kp6", "label_vi": "A Viễn xúc động nhận ra tưởng mình cưu mang chú chó, hóa ra lòng trung thành của nó cứu sống hiệu sách", "must_any_cn": ["收留", "忠诚", "救活", "善意"]}
        ],
        "sample_summary": "被一只流浪狗改变的小镇书吧\n青年阿远在古镇偏僻小巷租下清代老院创办清雅书吧，却因远离主街缺乏客流，开业半年门可罗雀，资不抵债之下已悄悄拟好关门转行告示。\n转机源于一个凄风苦雨的冬夜。打烊前阿远看见门廊下瑟瑟发抖的瘦弱黄色流浪土狗，心生怜悯，拿毛巾替它擦干雨水，并盛来热肉汤与米饭喂食。颇通人性的小狗次日起竟端坐门墩旁，遇迷路游客进巷便摇尾乖巧引路至书吧门前，自己安静伏卧不扰读者。阿远为它起名“阿福”，带去打齐疫苗并系上“首席迎宾员”红丝巾。\n不久，一位旅行摄影博主巧遇阿福引路，将其与雅致院落拍成视频发上网，三日获数十万点赞。无数游客慕名循巷寻访，惊喜于佳作咖啡与静美环境，书吧迅速扭亏为盈。阿远遂在店内设立公益义卖架，每卖一杯特调拿铁捐出两元，助力二十多只流浪猫狗完成绝育与领养。望着暖阳下打盹的阿福，他笑叹：原以为是自己收留了它，实则是它的忠诚与善意救活了这间书屋。"
    },
]

# --- Embedded: part_hsk6_suoxie_4.py ---
# HSK 6 Suoxie Essays Part 4: SX-031 .. SX-040

HSK6_SUOXIE_4 = [
    {
        "id": "SX-031", "title_cn": "不会弹琴的校园调音师", "title_vi": "Người chỉnh dây đàn trường học không biết chơi piano",
        "source_text": "在某省会城市一所音乐附中的琴房大楼里，两百多台日夜被琴童敲击的立式钢琴和三角钢琴，全靠五十九岁的校工老胡一个人保养调音。有意思的是，老胡虽然整天跟价值几十万元的名贵乐器打交道，他自己却连一首最简单的流行曲也弹不连贯，每次试音也只是用右手食指单音缓缓轻敲。原来三十年前，老胡只是这所学校的一名普通木工，专门负责修理课桌和门窗，却因一场意外工伤导致左手无名指关节僵硬无法灵活弯曲，彻底失去了做精细木活的能力。正当他以为只能提前病退回家消沉度日、连家计都陷入愁云时，当年一位惜才的老院长留意到老胡耳朵极其灵敏——隔着走廊他甚至能听出哪间琴房的琴锤呢毡松了、哪根琴弦跑了半个音分。在老院长资助下，老胡咬牙北上乐器厂拜师苦学了整整两年钢琴调律与击弦机维修，记满了八大本密密麻麻的调音笔记。回校之后，他成了全校最晚离开琴房的人。每天傍晚学生们结束练琴、喧闹散去后，老胡便提着装满音叉、调音扳手和止音呢的工具箱，一间一间推开琴房门：拧紧松动的弦轴、打磨起槽的琴槌、细致校对每一台钢琴两百多根琴弦的微小张力，常常一直忙到深夜十一点。去年春天，学校高三尖子生小苏在备战全国顶级音乐学院艺考前夜，突然发现考场指定的那台老三角钢琴高音区一个琴键回弹迟滞，紧张得险些崩溃落泪。夜里十点半接到求助电话的老胡，顾不上发着低烧立刻裹上棉袄打车赶回学校，拆开重达几十公斤的击弦机，借着台灯用细砂纸与润轴粉反复调试了整整两小时，终于在凌晨一点前让琴键恢复如丝般顺滑灵敏。第二天小苏超常发挥顺利夺得专业第一名，放榜那天她第一时间跑到地下工具间，把一束向日葵送给了满手石墨灰的老胡。面对学生们的敬意，老胡总是憨厚地摆摆手说：人这辈子不一定非要站在聚光灯下弹奏华丽乐章，能把幕后每一根琴弦校得清亮准直，让台上的孩子们放心弹出好声音，我这双不灵便的手同样活得无比有价值。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thợ chỉnh đàn 59 tuổi lão Hồ chăm hơn 200 cây piano của trường nhạc dù không đàn trọn nổi một bài", "must_any_cn": ["老胡", "调音", "钢琴", "两百", "音乐附中"]},
            {"id": "kp2", "label_vi": "30 năm trước ông là thợ mộc bị thương ngón áp út trái, hiệu trưởng nhận ra đôi tai siêu nhạy nên tài trợ đi học chỉnh đàn 2 năm", "must_any_cn": ["木工", "工伤", "无名指", "老院长", "灵敏", "两年"]},
            {"id": "kp3", "label_vi": "Mỗi tối sau khi học sinh về, ông ở lại tới khuya chỉnh từng phím búa và dây đàn cho các phòng tập", "must_any_cn": ["工具箱", "深夜", "琴弦", "琴房"]},
            {"id": "kp4", "label_vi": "Đêm trước kỳ thi nghệ thuật, cây đại dương cầm của thí sinh Tiểu Tô bị kẹt phím; lão Hồ đang sốt vẫn quay lại sửa tới 1 giờ sáng", "must_any_cn": ["小苏", "艺考", "回弹", "低烧", "凌晨"]},
            {"id": "kp5", "label_vi": "Tiểu Tô đỗ thủ khoa liền mang hoa hướng dương xuống hầm dụng cụ cảm ơn ông", "must_any_cn": ["第一名", "向日葵", "工具间"]},
            {"id": "kp6", "label_vi": "Ông Hồ nói không nhất thiết đứng dưới ánh đèn biểu diễn, giữ từng dây đàn chuẩn âm nơi hậu trường cũng vô cùng giá trị", "must_any_cn": ["聚光灯", "幕后", "价值", "好声音"]}
        ],
        "sample_summary": "不会弹琴的校园调音师\n某音乐附中琴房大楼的两百多台钢琴全由五十九岁的老胡独自调音保养，可他自己竟连一首简单曲子都弹不连贯。三十年前，原为校木工的老胡因意外工伤致左手无名指僵硬，痛失精细木活能力，几近病退消沉。老院长敏锐察觉他听觉极其灵敏，便资助其北上乐器厂苦学两年钢琴调律与维修。\n学成返校后，老胡成了最晚离开琴房的人。每晚学生散尽，他便拎着工具箱逐间检修琴槌、细致校准每台琴两百余根琴弦的张力，常常忙到深夜十一点。去年艺考前夜，高三尖子生小苏所用的老三角钢琴突发高音键回弹迟滞，紧张欲哭。正在发低烧的老胡十点半闻讯立刻裹衣打车赶回，拆解沉重击弦机借灯光反复打磨调试两小时，直至凌晨一点让琴键恢复顺滑灵敏。\n次日小苏超常发挥夺得专业第一名，放榜便手捧向日葵奔赴地下工具间致谢。老胡憨厚笑言：人生未必非要站在聚光灯下奏乐，能在幕后校好每根琴弦让孩子弹出好声音，这双不灵便的手同样极具价值。"
    },
    {
        "id": "SX-032", "title_cn": "迟到了三年的婚礼摄影集", "title_vi": "Cuốn album ảnh cưới đến muộn ba năm",
        "source_text": "三十四岁的婚礼摄影师阿文在业内以抓拍真情实感闻名，可三年前秋天的一场意外失误，曾几乎让他愧疚得想彻底摔掉相机改行。那年十月，他在邻市为一对在山村支教结缘的年轻教师夫妇拍摄简约质朴的乡村婚礼。婚礼当天阳光温柔、乡亲们笑语盈盈，阿文灵感迸发，一口气拍下了一千多张饱含泪水与欢笑的珍贵画面，包括新娘行动不便的八旬奶奶坐在院里老槐树下含泪为孙女梳理红头绳的动人瞬间。谁料当晚返程途中遭遇暴雨车祸，虽然人无大碍，但随身摄影包遭重物挤压进水，存着全部婚礼原始照片的两张高速存储卡彻底短路黑屏！阿文疯了似的连夜把卡送遍了全省最顶尖的三家数据恢复实验室，工程师用电子显微镜检测后全部遗憾宣判：闪存主控芯片已烧毁击穿，数据毫无挽回可能。怀着万分沉痛与自责，阿文亲自登门向新婚夫妇如实坦白了这场灾难，双倍退还了全部摄影费用并恳请谅解。宽厚善良的教师夫妇看着浑身擦伤、满眼血丝的摄影师，不仅没有苛责半句，反而轻声宽慰他说“人平安就是万幸，照片没了，回忆还在我们心里呢”。然而就在一年后，阿文从朋友圈得知新娘最敬爱的老奶奶因病安详离世，心里那份无法弥补的亏欠感瞬间如山般压了下来——那场婚礼上，他本是唯一拍下奶奶最后灿烂笑容的人啊！不甘心就此留下终身遗憾的阿文，没有丢弃那两张被判“死刑”的坏存储卡，而是将其密封防潮妥善珍藏在书桌抽屉里，此后整整三年始终密切关注着国内外存储芯片底层的显微修复新技术。终于在去年冬天，他在专业论坛上联系到一位攻克了超微飞线读片难题的深圳硬件极客工程师。抱着最后一丝微弱希望寄去旧卡后，经过长达两周的显微镜下微米级焊接读取，奇迹真的降临了——有四百多张高清原始照片成功重见天日，老奶奶在老槐树下含泪微笑的画面更是完好无损！阿文连夜精修调色、自费定制了一本高档手工布面精装相册，趁周末驱车三百公里悄悄送到夫妻俩任教的山村小学门口。当新娘颤抖着翻开相册第一页、再度与慈祥奶奶的笑容隔空重逢时，夫妻俩瞬间泪流满面。那本迟到了整整三年的相册，不仅圆满修复了一段险些永久湮灭的家族记忆，也让阿文彻底明白了专业承诺真正的份量：有些责任，只要你心里不曾轻言放弃，时间终会给你一次圆满补救的机会。",
        "key_points": [
            {"id": "kp1", "label_vi": "Nhiếp ảnh gia A Văn chụp đám cưới giản dị cho cặp giáo viên vùng núi, ghi lại khoảnh khắc quý của bà nội 80 tuổi", "must_any_cn": ["阿文", "摄影师", "支教", "婚礼", "奶奶", "老槐树"]},
            {"id": "kp2", "label_vi": "Đêm về gặp tai nạn mưa lớn làm 2 thẻ nhớ chập hỏng; 3 phòng lab đầu ngành đều tuyên bố không thể cứu dữ liệu", "must_any_cn": ["车祸", "存储卡", "进水", "恢复", "烧毁", "无望", "挽回"]},
            {"id": "kp3", "label_vi": "Anh trung thực tạ lỗi hoàn tiền gấp đôi, cặp đôi nhân hậu an ủi người bình an là may mắn nhất", "must_any_cn": ["双倍", "退还", "坦白", "宽慰", "平安"]},
            {"id": "kp4", "label_vi": "1 năm sau bà nội qua đời làm anh càng áy náy; anh giữ kỹ thẻ hỏng suốt 3 năm theo dõi công nghệ mới", "must_any_cn": ["离世", "亏欠", "三年", "抽屉", "珍藏"]},
            {"id": "kp5", "label_vi": "Mùa đông năm ngoái tìm được kỹ sư Thâm Quyến hàn vi mạch dưới kính hiển vi cứu sống hơn 400 ảnh gồm ảnh bà nội", "must_any_cn": ["深圳", "极客", "工程师", "显微镜", "四百", "重见天日"]},
            {"id": "kp6", "label_vi": "Anh tự in album cao cấp lái xe 300km trao tận tay khiến cô dâu bật khóc; rút ra bài học không bỏ cuộc với lời hứa", "must_any_cn": ["相册", "三百公里", "泪流满面", "承诺", "放弃"]}
        ],
        "sample_summary": "迟到了三年的婚礼摄影集\n三年前秋天，摄影师阿文为一对在山村支教结缘的年轻教师拍摄质朴婚礼，记录了新娘八旬奶奶在老槐树下含泪梳头绳等千余张珍贵瞬间。岂料当晚返程突遇暴雨车祸，摄影包挤压进水致两张存储卡彻底短路黑屏，全省三家顶尖数据恢复实验室检测后均宣判芯片烧毁、数据毫无挽回可能。\n阿文满怀沉痛登门如实坦白，双倍退还摄影费恳请谅解，宽厚的教师夫妇反倒轻声宽慰他平安就好。可一年后得知奶奶安详离世，阿文深感弄丢老人最后笑颜的愧疚如山压顶。不甘留憾的他并未丢弃坏卡，而是密封珍藏在抽屉里，此后三年一直紧盯芯片显微修复新技术。\n去年冬天，他联系到深圳一位攻克微米飞线读片难题的硬件极客工程师，历经两周显微镜焊接读取，竟奇迹救回四百余张原始照片，老奶奶在槐树下的笑颜完好无损。阿文精修并自费定制布面精装相册，驱车三百公里送至山村小学，令新娘泪流满面。迟到三年的相册印证：只要心怀承诺不轻言放弃，时光终会赐予圆满补救。"
    },
    {
        "id": "SX-033", "title_cn": "藏在校园里的“解忧早餐摊”", "title_vi": "Quầy ăn sáng 'giải âu lo' trước cổng đại học",
        "source_text": "在北方一所大学南门外的小吃街口，四十八岁的王大姐推着一辆收拾得一尘不染的不锈钢小餐车卖手工杂粮煎饼已有十一个年头。清晨六点半天色微亮，香脆的葱花煎饼香气便准时飘散在微凉的空气中，排队买早饭的学生常常绕出十几米远。与其他生意红火的摊位不同，王大姐的小餐车挡风玻璃右下角始终贴着一行暖心提示：“复习太苦、失恋难过或找工作受挫的同学，买煎饼时多加一句‘多放点葱花’，大姐免费加一颗煎蛋，不收钱，也不多问。”这个温和可爱的秘密暗号，源于七年前一个寒风凛冽的考研冬晨。那天清晨，一名戴眼镜的瘦高男生低着头默默排在队尾，付完六块钱接过煎饼时，一滴滚烫的眼泪毫无征兆地砸在了包装纸上——后来才知道，他复习一年的目标院校模拟成绩大滑坡，偏巧前晚又刚和家人吵了一架。当时不太会讲大道理的王大姐心里一酸，连忙转身又往锅里磕了一颗金黄流心荷包蛋卷进煎饼里塞回男生手里，憨厚地笑着说：“娃，天冷吃饱了肚子才有力气扛事，大姐多送你个蛋补补劲！”男生咬着热乎乎的煎饼站在晨光里默默擦干眼泪，那年春天竟然真的金榜题名考上了理想研究生。从那以后，王大姐便把这份善意固化成了餐车上不成文的“葱花暗号”。七年间，每天清晨都有两三个神色疲惫或眼眶泛红的年轻学子，轻声说出那句“大姐，多放点葱花”。王大姐从不多嘴打听隐私，只默契地笑笑，利落地磕上一颗圆润煎蛋，再多撒一把脆爽薄脆，递过去时附上一句干脆朴实的“趁热吃，今天会顺顺当当的”。有人好奇算过一笔账，七年下来她白送出去的鸡蛋怕是不下五千颗，难道不怕赔本吗？王大姐乐呵呵地系紧围裙算了自己的账：“一颗鸡蛋不过几毛钱成本，可学生们吃着心里暖和，一届带一届全成了我的铁杆老客，我这小摊十一年从没愁过没生意！再说了，谁年轻时没在异乡扛过几场想哭的早晨呢？”如今不少早已毕业成家立业的校友，每次回母校看望导师，依然要特意绕到南门买一份煎饼，眼里闪着感激的光芒，笑着告诉王大姐：“大姐，今天不要多放葱花啦，我现在过得特别好！”",
        "key_points": [
            {"id": "kp1", "label_vi": "Chị Vương bán bánh kếp ngũ cốc trước cổng đại học 11 năm, dán mật hiệu 'thêm hành lá' tặng trứng miễn phí cho sinh viên gặp chuyện buồn", "must_any_cn": ["王大姐", "煎饼", "十一年", "多放点葱花", "煎蛋", "免费"]},
            {"id": "kp2", "label_vi": "Nguồn gốc 7 năm trước: một nam sinh ôn cao học sa sút rơi lệ trên tờ giấy gói bánh, chị liền tặng thêm quả trứng an ủi", "must_any_cn": ["七年前", "考研", "眼泪", "荷包蛋", "吃饱"]},
            {"id": "kp3", "label_vi": "Nam sinh đó đỗ cao học, từ đó chị duy trì mật hiệu tặng trứng không hỏi chuyện riêng tư", "must_any_cn": ["考上", "隐私", "暗号", "默契"]},
            {"id": "kp4", "label_vi": "Mỗi sáng suốt 7 năm đều có vài bạn trẻ mệt mỏi nói mật hiệu, nhận bánh kèm lời chúc mộc mạc", "must_any_cn": ["两三个", "疲惫", "顺顺当当", "祝福", "薄脆"]},
            {"id": "kp5", "label_vi": "7 năm qua chị tặng hơn 5.000 quả trứng nhưng không hề lỗ vì sinh viên quý mến thành khách ruột qua nhiều khóa", "must_any_cn": ["五千颗", "赔本", "几毛钱", "老客", "生意"]},
            {"id": "kp6", "label_vi": "Cựu sinh viên thành đạt quay về thăm trường vẫn ghé mua bánh báo tin vui 'hôm nay không cần thêm hành nữa'", "must_any_cn": ["校友", "毕业", "不要多放葱花", "特别好"]}
        ],
        "sample_summary": "藏在校园里的“解忧早餐摊”\n在北方一所大学南门外，四十八岁的王大姐摆摊卖手工杂粮煎饼已有十一年。她的小餐车玻璃上贴着一条暖心提示：凡遇复习辛苦、失恋或求职受挫的同学，只要说一句“多放点葱花”，便免费加一颗煎蛋且绝不多问隐私。\n这个温柔暗号源于七年前的考研冬晨。一名模拟考失利又与家人争吵的瘦高男生买饼时突然落泪，不善讲大道理的王大姐心里一酸，连忙再磕一颗荷包蛋卷进饼里，朴实劝慰他天冷吃饱才有力气扛事。后来男生如愿考上研究生，这份善意也成了餐车七年不变的默契约定。每天清晨都有两三个疲惫低落的学子轻念暗号，接过热乎加蛋煎饼、脆爽薄脆和一句“今天会顺顺当当的”暖心祝福。\n有人替她算账称七年白送逾五千颗鸡蛋恐会赔本，王大姐却笑言成本不过几毛钱，学生感念温暖一届带一届成为铁杆老客，小摊十一年生意始终红火。如今许多毕业成家的校友返校看望导师时，仍专程绕来买饼，笑着报喜：“今天不要多放葱花啦，我现在过得特别好！”"
    },
    {
        "id": "SX-034", "title_cn": "一次“慢下来”的考古发掘", "title_vi": "Cuộc khai quật khảo cổ chủ động 'chậm lại'",
        "source_text": "前年夏天，考古领队唐教授率领年轻团队在长江中游一处商周时期古墓群展开抢救性发掘。随着探方逐层下挖，队员们在一座保存异常完好的大型木椁墓底部，意外发现了一团浸润在青灰色淤泥里的暗褐色丝绸残迹——初步显微观察显示，这极可能是三千多年前极其罕见的带有精细几何提花暗纹的商代丝织品！消息刚一传出，现场几位年轻队员顿时兴奋不已，摩拳擦掌准备立刻趁着晴好天气搭建棚架、加紧用小竹签把丝绸完整剥离出土，生怕拖延几天遇上雨季塌方，也能尽快向外界公布这项足以轰动学界的重大发现。然而，一向果断雷厉风行的唐教授趴在泥泞的探方边足足凝视了半个多小时，却突然做出了一个令全场愕然的决定：立刻暂停对该墓室底部的现场提取，用保湿无菌覆膜和惰性气体保护箱将整个泥块原封不动地整体套箱打包，暂停对外宣发，原地静候专业实验室环境就绪！年轻博士生小陆满腹不解，忍不住当场追问：“老师，其他几个探方都在赶工期出成果，这件稀世丝绸要是立刻提取出来，绝对能上今年全国十大考古新发现，咱们为什么偏偏要按兵不动呀？”唐教授缓缓直起腰，神色凝重地指着淤泥中薄如蝉翼的褐色丝线说：“这批丝绸在缺氧恒湿的地下饱水环境里沉睡了三千年才勉强保住纤维骨架，一旦今天在烈日干风下草率暴露空气两小时，纤维水分瞬间蒸发就会像灰烬一样化为齑粉！当前咱们野外工地根本没有恒温恒湿微环境提取设备，硬挖出来的不是国宝，而是一把永远无法复原的残渣。”听罢这番语重心长的剖析，全场瞬间鸦雀无声。随后团队遵循唐教授方案，采用最稳妥的“整箱冷冻套取法”，将重达两吨的完整墓底土块小心吊装运入具备恒温控湿与生物分子检测能力的室内专业保护实验室。整整耗时一年半，文物保护专家先借助无损红外光谱摸清每一层丝绸走向，再一点点滴加特制纳米加固剂徐徐揭展，最终竟然完整复原出一件长逾一米、菱形雷纹清晰绝伦的商代丝绸华服，其精细织造密度改写了中国古代纺织史认知！庆功会上，小陆由衷向导师敬茶致歉。唐教授笑着叮嘱道：考古和世间一切严肃学问一样，最怕为了追逐眼前掌声而急功近利；懂得在条件尚未成熟时勇敢按下暂停键，把宝贵遗产留给更科学稳妥的明天，才是对历史真正负责的最高智慧。",
        "key_points": [
            {"id": "kp1", "label_vi": "Giáo sư Đường cùng đội khảo cổ phát hiện dấu vết vải lụa hoa văn thời Thương hơn 3.000 năm dưới bùn mộ cổ", "must_any_cn": ["唐教授", "商周", "商代", "丝绸", "淤泥", "三千"]},
            {"id": "kp2", "label_vi": "Các thành viên trẻ phấn khích muốn đào nhanh công bố chấn động học giới", "must_any_cn": ["年轻", "小陆", "兴奋", "十大考古", "剥离"]},
            {"id": "kp3", "label_vi": "Giáo sư Đường bất ngờ lệnh dừng đào ngay lập tức, bọc hộp kín toàn khối bùn đợi phòng lab đủ chuẩn", "must_any_cn": ["暂停", "套箱", "实验室", "按兵不动"]},
            {"id": "kp4", "label_vi": "Ông giải thích lụa ngậm nước 3.000 năm nếu phơi gió nắng 2 giờ sẽ hóa tro bụi không thể cứu vãn", "must_any_cn": ["缺氧", "干风", "空气", "齑粉", "残渣"]},
            {"id": "kp5", "label_vi": "Đội cẩu nguyên khối bùn nặng 2 tấn về phòng lab ổn định ẩm, mất 1,5 năm phục nguyên trọn vẹn bộ lụa dài hơn 1 mét viết lại lịch sử dệt", "must_any_cn": ["两吨", "一年半", "红外", "纳米", "一米", "纺织史"]},
            {"id": "kp6", "label_vi": "Bài học: không vội chạy theo tiếng vỗ tay trước mắt, biết tạm dừng chờ kỹ thuật chín muồi mới là trách nhiệm cao nhất với lịch sử", "must_any_cn": ["急功近利", "暂停键", "负责", "掌声"]}
        ],
        "sample_summary": "一次“慢下来”的考古发掘\n前年夏天，考古领队唐教授率年轻团队在长江中游抢救发掘一处商周古墓群，意外于大型木椁墓底淤泥中发现三千多年前极其罕见的商代提花丝绸残迹。现场年轻队员兴奋不已，准备趁晴好天气尽快剥离出土，以期早日公布成果冲击全国十大考古新发现。\n一向果断的唐教授凝视探方半小时后，却骤然下令暂停现场提取，改用保湿无菌覆膜和保护箱将整块泥土原封套箱打包，同时暂缓对外宣发。面对博士生小陆满腹不解的追问，他神色凝重剖析道：这批丝绸全靠地下缺氧恒湿环境才勉强保留纤维骨架，野外毫无控温控湿装备，贸然暴露干风烈日下两小时便会瞬化齑粉，硬挖只会毁掉国宝变成残渣。\n全场听罢肃然起敬，随即采纳稳妥的整箱冷冻吊装方案，将重达两吨的墓底土块运入室内专业保护实验室。历时一年半，专家借助无损红外光谱摸清走向并滴加纳米加固剂徐徐揭展，终获长逾一米、纹饰绝伦的商代丝绸华服，改写了古代纺织史。庆功会上唐教授叮嘱弟子：严肃治学切忌追逐掌声急功近利，条件未熟时勇敢按下暂停键，才是对历史负责的最高智慧。"
    },
    {
        "id": "SX-035", "title_cn": "那间只收学生半价的社区洗衣房", "title_vi": "Tiệm giặt là cộng đồng lấy nửa giá cho sinh viên và người giao hàng",
        "source_text": "在某省城城中村边缘一栋老居民楼一楼，四十五岁的下岗女工陈敏三年前拿出全部积蓄，买了六台大容量的商用滚筒洗衣机和烘干机，开起了一家干干净净的自助社区洗衣房。周边住着大批刚毕业的合租青年、备考研究生的租客以及早出晚归的外卖小哥，许多老旧单间里既没有独立阳台晒衣服，也放不下洗衣机，每逢连绵阴雨天，湿漉漉的衣服晾在屋里好几天散发着难闻霉味。陈敏的洗衣房价格原本就十分亲民，洗烘一套只需十块钱。然而开业半年后，细心的她注意到一名住在楼上的考研姑娘经常在深夜十一点多趁没人时，偷偷抱着浸湿的厚羽绒服在门口徘徊，犹豫半天只花三块钱投币用单脱水功能，舍不得多花几块钱烘干。又过几天，一个浑身淋透的年轻快递小哥蹲在门口屋檐下抖雨衣，问完洗烘价格后摸了摸口袋腼腆地笑了笑转身走了。那一晚，曾经也在生活谷底吃过苦头的陈敏躺在床上翻来覆去怎么也睡不着。第二天清晨，她在玻璃门正中央亲手贴出了一张粉红色纸条：“凌晨零点至早六点设为‘追梦半价时段’，凡在校学生、备考青年及环卫外卖户外劳动者，洗烘一律五元，免费提供洗衣液、热水与充电桌椅。”起初，丈夫极力反对，担忧本来利润就薄如刀片，这么一降价连电费机器折旧都赚不回来。没想到半年运行下来，结局却让丈夫彻底服气——不仅深夜档原本白白空转闲置的六台机器全部高效利用起来、摊薄了固定房租成本，这群心怀感恩的年轻人更成了小店最热心的免费义务宣传员！白天上班的白领与周边家庭听说这位善良大姐的故事后，纷纷把家里的窗帘、羽绒被和大衣专程送到她店里清洗，甚至有不少热心老客故意在扫码付款时多付十元，留言备注“请帮下一位淋雨的骑手免单”。三年过去，陈敏的小洗衣房不仅丝毫没亏钱，还扩租了隔壁门面增设了免费读书角与免费饮水台。面对街坊邻居夸她心善又有经营头脑，陈敏笑着擦净烘干机玻璃门说：“我哪懂什么深奥商业理论，只是懂得人在外面打拼有多难——能帮淋湿的人烘干一件衣服，对方心里暖和了，这份善意自然就会带着好运转回到你身边。”",
        "key_points": [
            {"id": "kp1", "label_vi": "Chị Trần Mẫn mở tiệm giặt sấy tự động bình dân gần khu trọ sinh viên và shipper vùng ven", "must_any_cn": ["陈敏", "洗衣房", "烘干", "城中村", "合租"]},
            {"id": "kp2", "label_vi": "Chị thấy nữ sinh ôn thi tiếc tiền chỉ vắt không sấy và shipper ướt mưa hỏi giá rồi ngại ngần bỏ đi", "must_any_cn": ["考研", "羽绒服", "脱水", "快递", "淋透"]},
            {"id": "kp3", "label_vi": "Chị lập khung giờ nửa giá 0h–6h chỉ 5 tệ kèm nước giặt miễn phí cho sinh viên, người ôn thi và lao động ngoài trời", "must_any_cn": ["半价", "五元", "凌晨", "免费", "户外劳动者"]},
            {"id": "kp4", "label_vi": "Chồng ban đầu phản đối sợ lỗ, nhưng máy ban đêm hết bỏ trống còn khách trẻ truyền miệng kéo khách ban ngày đông nghịt", "must_any_cn": ["丈夫", "反对", "闲置", "宣传员", "窗帘", "羽绒被"]},
            {"id": "kp5", "label_vi": "Nhiều khách tốt bụng còn trả dư tiền để 'trả trước cho shipper ướt mưa tiếp theo'", "must_any_cn": ["多付", "免单", "骑手"]},
            {"id": "kp6", "label_vi": "Sau 3 năm tiệm mở rộng thêm góc đọc sách, chị nói giúp người ướt mưa sấy khô áo thì thiện ý sẽ quay lại", "must_any_cn": ["三年", "读书角", "烘干", "善意"]}
        ],
        "sample_summary": "那间只收学生半价的社区洗衣房\n三年前，四十五岁的下岗女工陈敏倾尽积蓄，在城中村老楼一楼置办六台大容量洗烘机，开起平价社区自助洗衣房，服务周边大批合租青年、考研租客与外卖小哥。开业半年后，细心的她目睹楼上一名考研姑娘深夜舍不得多花钱烘干湿透的羽绒服、只投币单脱水，几天后又见浑身淋透的快递小哥问完价格腼腆转身离去，深感心疼。\n次日清晨，陈敏在玻璃门正中贴出粉红告示：每日凌晨零点至早六点设为“追梦半价时段”，在校学生、备考青年及环卫外卖等户外劳动者洗烘一律仅收五元，并免费供应洗衣液、热水与充电桌椅。丈夫最初极力反对，担忧薄利难抵电费与折旧。不料半年运行下来，原本夜间空转闲置的机器全被高效盘活摊薄房租，心怀感恩的年轻人更成为义务宣传员。周边白领与家庭闻讯纷纷送来窗帘、羽绒被光顾，更有老客刻意多付十元留言替下位淋雨骑手免单。\n三年过去，小店红火且扩租隔壁增设免费读书角。陈敏笑道，自己不懂商业理论，只明白帮淋湿的人烘干衣裳、暖热人心，善意自会携好运循环归来。"
    },
    {
        "id": "SX-036", "title_cn": "一次推迟发布的“不完美芯片”", "title_vi": "Quyết định hoãn ra mắt con chip chưa đạt chuẩn hoàn hảo",
        "source_text": "国内一家主攻工业物联网芯片的创业公司，在历经三十个月烧光近亿元融资后，终于迎来决定生死存亡的关键时刻——首款自主架构低功耗主控芯片完成流片回厂，距离核心大客户约定的年度发布会及首批十万片供货合同仅剩最后三周。测试实验室里气氛紧张而亢奋：常规室温与高温高湿环境下的上千项性能测试一路绿灯，各项功耗与算力数据甚至全面超越了国际老牌竞争对手！管理层已经订好五星级酒店发布厅与精美宣传册，准备大张旗鼓宣布成功。然而就在距离发布会仅剩十天的深夜，首席验证工程师老谭却拿着一份令人背脊发凉的极端低温测试报告冲进了董事长周远办公室——原来在零下四十摄氏度连续重启极限测试中，这批芯片竟然出现了千分之二的偶发死机概率！会议室里顿时炸开了锅。销售副总满头大汗地力劝周远按期发布：“千分之二的极寒偶发率，咱们的客户九成五都在室内温和工厂里用，根本遇不到零下四十度！要是现在临时推迟三个月重新改版流片，不仅赔付大客户违约金、发布厅定金打水漂，更致命的是账上现金流根本撑不到下次流片，全公司一百多号人就全完了！”那一晚，会议室寂静无声，所有人目光都死死盯在周远身上。周远拿着放大镜端详那份极寒曲线图沉默半小时，缓缓起身作出震动全场的决定：“立即取消下周发布会，全面暂停发货！今天我们如果为了救急把已知的千分之二漏洞悄悄藏进出厂芯片，哪怕今年活下来了，将来一旦客户装进北方风电监测站或寒区电网设备，那千分之二就是百分百的重大安全灾难！”次日清晨，周远亲飞大客户总部，将极寒缺陷报告原原本本摊在对方总工程师桌上，诚恳致歉愿赔违约金，只请求给予一百天攻克底层时钟漂移问题。令所有高管意想不到的是，对方总工细看严谨测试曲线后拍桌赞叹：“市面上吹嘘百分百完美的厂商见多了，敢在生死关头自己揭短、把工业安全看得比命还重的团队，才是我们敢托付未来十年核心供应链的真伙伴！”大客户当即豁免违约金，甚至预付三成货款助其渡过资金难关。三个月后，根除极寒缺陷的新版芯片零故障通过严苛验收完美交付，这家险些倒闭的小公司凭借那次“自断财路”的诚实坚守，一举敲开了全球顶级工业制造巨头的采购大门。",
        "key_points": [
            {"id": "kp1", "label_vi": "Công ty startup chip IoT của Chu Viễn dồn 30 tháng và gần trăm triệu tệ sắp ra mắt lô 100.000 chip đầu tiên", "must_any_cn": ["周远", "芯片", "三十个月", "发布会", "十万片"]},
            {"id": "kp2", "label_vi": "10 ngày trước ra mắt, kỹ sư trưởng lão Đàm phát hiện tỷ lệ treo 2/1.000 khi khởi động liên tục ở nhiệt độ cực lạnh -40°C", "must_any_cn": ["老谭", "零下四十", "千分之二", "死机", "极寒"]},
            {"id": "kp3", "label_vi": "Phó tổng kinh doanh lo cạn dòng tiền và phạt hợp đồng khuyên cứ bán vì ít khách gặp -40°C", "must_any_cn": ["销售副总", "现金流", "违约金", "室内", "按期"]},
            {"id": "kp4", "label_vi": "Chu Viễn kiên quyết hủy lễ ra mắt ngừng giao hàng để tránh thảm họa an toàn ở lưới điện và điện gió miền Bắc", "must_any_cn": ["取消", "暂停发货", "风电", "电网", "灾难"]},
            {"id": "kp5", "label_vi": "Anh bay tới trụ sở khách lớn thành thật trình báo cáo lỗi xin 100 ngày sửa; tổng kỹ sư khách hàng nể phục miễn phạt còn ứng trước 30% tiền hàng", "must_any_cn": ["总工程师", "一百天", "豁免", "预付", "三成"]},
            {"id": "kp6", "label_vi": "3 tháng sau chip mới đạt chuẩn 0 lỗi, giúp công ty nhờ giữ chữ tín bước vào chuỗi cung ứng toàn cầu", "must_any_cn": ["三个月", "零故障", "诚实", "供应链"]}
        ],
        "sample_summary": "一次推迟发布的“不完美芯片”\n周远创办的工业物联网芯片公司苦干三十个月、耗资近亿，首款自主芯片常规性能全面超越对手，距离大客户盛大发布会及首批十万片供货合同仅剩十天。不料首席工程师老谭在零下四十度极寒重启测试中，检出芯片存在千分之二的偶发死机隐患。\n销售副总焦虑力劝按期交付，称绝大多数客户身处室内工厂，若推迟流片不仅面临违约金，公司现金流更将彻底断裂。周远沉默权衡半小时后斩钉截铁下令取消发布会并暂停发货，警示一旦漏洞流入北方风电或寒区电网，微末概率便是百分百的安全灾难。次日他亲赴大客户总部如实呈上极寒缺陷报告，主动愿赔违约金并恳请给予一百天彻底攻关。\n对方总工程师细看数据后拍案赞叹，视其为生死关头仍敬畏安全的罕见伙伴，当即豁免违约金并预付三成货款缓解资金压力。三个月后无瑕新版芯片零故障通过严苛验收，小公司凭借诚实坚守成功打入全球顶级制造巨头供应链。"
    },
    {
        "id": "SX-037", "title_cn": "一条修给盲人邻居的花香小径", "title_vi": "Con đường ngập hương hoa trồng riêng cho người hàng xóm khiếm thị",
        "source_text": "南方某老旧小区的三号楼二单元，住着一位独居的盲人老教师郑奶奶。由于年轻时一场高烧导致双目完全失明，但老人性格极为要强独立，不愿给外地工作的儿子添麻烦，每天买菜、去公园听评弹全靠一根磨得发亮的铝制盲杖摸索前行。可惜这座建于上世纪九十年代的老小区路面窄小、转弯极多，从单元楼门口走到小区大门虽然只有短短一百八十米，沿途却要绕过三处凸起树根、两道台阶拐角和一个容易堆放杂物的垃圾分类点，郑奶奶每次独自出门都走得小心翼翼，好几次差点绊倒擦伤。新搬来一楼带小院的年轻园林设计师小唐看在眼里，暗暗动了心思。小唐发现，老旧小区通道窄得根本没法大动干戈重新铺设宽阔的专业金属盲道，可既然眼睛看不见路标，何不借用老人极其敏锐的嗅觉，种出一条独一无二的“花香导航路径”呢？趁着周末，小唐先买来无毒无刺的常绿植物，征得物业和全楼邻居一致同意后，在从三号楼通往小区大门口的一百八十米小径沿途几个关键转折点，精心栽种了花期错开、气味辨识度极高的天然芳香植物：单元门台阶前种了两丛清凉醒脑的薄荷，提醒老人脚下有三级石阶；前方三十米左转急弯处种了四季飘香的迷迭香，闻见浓郁松木草香便知该向左拐；再往前六十米临近车行道交叉口，特意栽下一排浓烈醇甜的四季桂与栀子花，提醒此处需停步倾听来车声音；而到了大门保安亭旁，则是温柔淡雅的茉莉花。花草刚种好那天，小唐牵着郑奶奶的手慢慢走了一整遍，让老人边用手轻触叶片形状、边牢牢记住每一处转弯的专属花香坐标。短短一周后，郑奶奶惊喜地发现自己完全不用再低头紧张数步子，顺着一阵清凉薄荷、一缕迷迭清香与一团桂花甜韵，走起路来既稳当又满心欢喜！更暖心的是，同单元几位原本只顾着各自忙活的邻居得知小唐的巧思后，主动加入了护花小队——大爷每天提水浇灌，小学生自觉清理枝叶间的落纸，绝不允许任何人乱停电动车挡住香草丛。一年四季过去，那条不到两百米的老旧小巷成了全街道最芬芳动人的风景线。郑奶奶逢人便笑着夸赞，自己虽然看不见满院春色，却天天走在全城最美、最暖心的一条花路上。",
        "key_points": [
            {"id": "kp1", "label_vi": "Bà Trịnh giáo viên về hưu khiếm thị sống một mình trong khu chung cư cũ nhiều bậc thang và khúc cua dễ vấp ngã", "must_any_cn": ["郑奶奶", "盲人", "盲杖", "一百八十米", "拐角", "绊倒"]},
            {"id": "kp2", "label_vi": "Nhà thiết kế cảnh quan trẻ Tiểu Đường mới chuyển tới nảy ý trồng 'lối đi dẫn đường bằng hương hoa' vì ngõ hẹp khó lát vạch nổi", "must_any_cn": ["小唐", "园林设计师", "嗅觉", "花香", "导航"]},
            {"id": "kp3", "label_vi": "Anh trồng các loại cây mùi rõ không gai tại từng điểm rẽ: bạc hà ở bậc thềm, hương thảo khúc cua, quế/dành dành giao lộ xe, hoa nhài cổng chính", "must_any_cn": ["薄荷", "迷迭香", "桂", "栀子", "茉莉"]},
            {"id": "kp4", "label_vi": "Anh dắt bà đi làm quen mùi và hình lá; chỉ một tuần bà đi lại vững vàng vui vẻ không còn căng thẳng đếm bước", "must_any_cn": ["轻触", "一周", "步子", "稳当"]},
            {"id": "kp5", "label_vi": "Cư dân cả tòa nhà cảm động tự lập đội tưới cây dọn rác và giữ không cho xe máy chắn bụi thảo mộc", "must_any_cn": ["邻居", "护花", "浇灌", "电动车"]},
            {"id": "kp6", "label_vi": "Bà Trịnh xúc động nói tuy không thấy mùa xuân nhưng mỗi ngày được bước trên con đường hoa ấm áp nhất thành phố", "must_any_cn": ["看不见", "春色", "花路", "暖心"]}
        ],
        "sample_summary": "一条修给盲人邻居的花香小径\n南方某老旧小区独居着双目失明却独立要强的退休教师郑奶奶。从单元门到大门虽仅一百八十米，但老路面窄小曲折、暗藏凸起树根与台阶拐角，老人每日拄盲杖出行如履薄冰，险些多次绊倒擦伤。\n新搬入一楼的年轻园林设计师小唐见通道狭窄难铺金属盲道，便巧思依托老人灵敏嗅觉打造一条“花香导航小径”。经物业和全楼同意后，他在沿途关键节点栽下花期错开、无刺易辨的芳香植物：台阶前种清凉薄荷提示三级石阶，左转急弯栽迷迭香指引拐弯，临近车行道口植浓香四季桂与栀子提醒停步听车，大门保安亭旁则种下淡雅茉莉。种妥后，小唐牵着郑奶奶逐一轻触叶片、熟记每处专属花香坐标。短短一周后，老人无需紧张数步子，循香漫步稳当又开心。\n得知小唐巧思后，同楼邻居纷纷加入护花小队，大爷每日提水浇灌，孩子清理落纸，更严禁电动车乱停挡道。郑奶奶逢人便欣喜夸赞：自己虽看不见春色，却天天走在全城最美、最暖心的花路上。"
    },
    {
        "id": "SX-038", "title_cn": "被大海归还的漂流瓶", "title_vi": "Chiếc chai trôi dạt được đại dương gửi trả lại sau hai thập kỷ",
        "source_text": "二十二年前的盛夏，十二岁的海边少年阿涛在浙江舟山一座小渔岛的沙滩上，把一封用铅笔工工整整写满心愿的信纸卷成细筒，塞进一只厚实的绿色旧玻璃汽水瓶，拧紧木塞并用融化的蜡烛油死死封口，用力抛进了退潮的大海。那年阿涛的父亲刚因一场海难落下终身腿疾，家境陡然陷入困境，小小年纪的他一边在信里稚气地写下“希望将来当一名造出永不沉没大船的轮船设计师，保护所有出海的爸爸”，一边忐忑地画了一艘歪歪扭扭的巨轮，并在纸尾留下了岛上老宅的地址。抛完瓶子后，阿涛渐渐长大，奔波于求学与生计之间。虽然高考时因差了十二分遗憾错失了船舶工程专业，改学了普通机械制造，如今年逾三十的他已在一家港口起重机设备厂当上了技术科长，当年那个海边漂流瓶早已彻底沉睡在童年记忆深处。然而前年秋天，一封漂洋过海来自日本冲绳一个小渔村的挂号航空信，竟然准确无误地寄到了阿涛年迈父母居住的舟山老屋！拆开厚厚的国际信封，里面躺着一张微微泛黄却字迹清晰如初的熟悉信纸，以及一封由当地退休海洋小学教师高桥老先生手写的中文回信。原来，那只密封极严的绿色汽水瓶乘着黑潮暖流在大洋里整整漂泊了二十二年，奇迹般地避开了无数暗礁碰撞，最终在一场秋台风过后被冲上了冲绳海滩，恰好被清晨净滩捡垃圾的高桥老师拾获。高桥老师被纸条里十二岁少年的赤诚梦想深深打动，特意找懂中文的留学生朋友核对清楚旧地址，不仅亲手把当年那封跨越沧海的原信珍重寄还，还附上了一张自己在海滩拾瓶处的风景照和几句真挚祝福：“亲爱的中国朋友，不知你如今是否如愿造出了心中的大船？即便人生航线有所偏离，愿大海送回的这份初心，依然能照亮你接下来的航程。”捧着这张二十二年前自己亲手画下的歪扭大船，早已习惯埋头处理日常琐事的阿涛百感交集、彻夜难眠。他当即提笔给高桥老师写了一封热情洋溢的回信，并寄去了一艘自己亲手组装的港口巨型吊机精密模型；更重要的是，那份失而复得的童心点燃了他尘封多年的热忱——次年他主动申请加入公司新成立的绿色电动沿海救援艇研发项目组，终于以另一种方式圆了自己儿时守护海员平安的誓言。",
        "key_points": [
            {"id": "kp1", "label_vi": "22 năm trước, cậu bé A Đào 12 tuổi ở Chu Sơn thả chai thủy tinh chứa ước mơ thiết kế tàu không chìm sau khi cha gặp nạn biển", "must_any_cn": ["阿涛", "十二岁", "舟山", "漂流瓶", "不沉", "船"]},
            {"id": "kp2", "label_vi": "Lớn lên anh thi trượt ngành đóng tàu, chuyển học cơ khí làm trưởng phòng kỹ thuật thiết bị cảng và quên bẵng chai thư", "must_any_cn": ["机械", "起重机", "科长", "十二分", "错失"]},
            {"id": "kp3", "label_vi": "22 năm sau, thầy giáo hưu trí Takahashi nhặt được chiếc chai trôi tới bãi biển Okinawa Nhật Bản khi dọn rác", "must_any_cn": ["二十二年", "冲绳", "高桥", "黑潮", "拾获", "海滩"]},
            {"id": "kp4", "label_vi": "Thầy cảm động gửi trả thư gốc theo địa chỉ cũ kèm lời chúc sơ tâm soi sáng chặng đường tới", "must_any_cn": ["挂号", "寄还", "祝福", "初心", "航程"]},
            {"id": "kp5", "label_vi": "A Đào xúc động hồi âm tặng mô hình cẩu cảng tự lắp ráp", "must_any_cn": ["回信", "模型", "吊机", "感慨"]},
            {"id": "kp6", "label_vi": "Niềm đam mê cũ bùng cháy, năm sau anh xin vào nhóm nghiên cứu xuồng cứu hộ điện xanh hoàn thành lời thề tuổi thơ", "must_any_cn": ["救援艇", "研发", "誓言", "守护"]}
        ],
        "sample_summary": "被大海归还的漂流瓶\n二十二年前，浙江舟山十二岁少年阿涛因父亲遭遇海难落下腿疾，将写满立志设计永不沉没大船心愿的铅笔信与手绘巨轮蜡封进绿玻璃汽水瓶，留下老宅地址抛入大海。长大后他因高考相差十二分遗憾错失船舶专业，改学机械成为港口起重机厂技术科长，童年漂流瓶早已尘封心底。\n前年秋天，一封来自日本冲绳小渔村的挂号航空信意外寄抵舟山老屋，内附完好如初的旧信纸及当地退休教师高桥的手写中文回函。原来汽水瓶随黑潮暖流在大洋漂泊二十二载，台风后冲上冲绳海滩，被清晨净滩的高桥老师拾获。老人深受少年赤诚打动，核对旧址将原信寄还并诚挚祝福：即便航线偏离，愿大海送回的初心仍照亮前路。\n重捧儿时稚嫩画作，阿涛感慨万千，连夜回信并赠去亲手组装的精密吊机模型。更动人的是，失而复得的童心重燃热忱，次年他主动申请加入公司绿色沿海救援艇研发组，终以另一种方式兑现守护海员平安的儿时誓言。"
    },
    {
        "id": "SX-039", "title_cn": "半小时不看手机的周末家规", "title_vi": "Gia quy cuối tuần 'cả nhà rời xa điện thoại'",
        "source_text": "三十八岁的软件架构师老陈工作体面、收入丰厚，自认给了妻子和上小学五年级的儿子优越的物质条件。可去年秋天的一次家长会后，班主任悄悄递给他一篇儿子写的半命题作文《我的家》，读完短短三百字，老陈如坐针毡、满面羞愧。儿子在作文里没有写家里宽敞的新房和丰盛的饭菜，而是天真又落寞地写道：“我家客厅里有三块永远发亮的电子屏幕——爸爸下班捧着手机回复工作群，妈妈洗完碗靠在沙发上刷直播购物，我写完作业只能自己抱着平板打游戏。我们三个人坐在一张沙发上，隔得却像住在三个不同的星球。”那一晚，老陈把这篇作文递给妻子看，夫妻俩看完后久久沉默无语。其实两人平时并非不爱孩子，只是习惯了被手机消息牵着鼻子走，总以为人在同一个屋檐下就算陪伴。第二天吃早饭时，老陈郑重召开了家庭会议，提议全员立下一条平等互守的“无屏家庭公约”：从每周六下午三点到晚上九点，以及平日每晚晚饭后的一小时，全家三人的手机与平板全部统一放进客厅玄关那只木质收纳盒里静音锁好，谁也不准拿工作紧急当借口破例——若谁忍不住偷看，就负责包揽全家下周的洗碗和倒垃圾！最初的第一个周末，三个人都像丢了魂一样手足无措：老陈每隔五分钟就下意识摸空荡荡的裤兜，妻子总惦记着直播间秒杀，儿子则抱着双臂嘀咕太无聊。为了打破僵局，老陈翻出积灰多年的飞行棋和旧扑克，提议来场家庭桌游赛，随后全家人一起系上围裙照着菜谱包起了韭菜鸡蛋锅贴，厨房里顿时飘满欢声笑语。没想到仅仅坚持了一个月，这只神奇的“玄关手机盒”竟彻底改写了全家的生活温度：没有了随时响起的提示音打断，儿子兴奋地讲起了学校里许多父母从没听过的趣事，夫妻俩重新找回了恋爱时边散步边聊天的松弛默契，连老陈自己也惊讶地发现，少回那两小时非紧急微信，公司业务照样运转顺畅，而自己周一上班的精神反而充沛了许多。期末考试前，儿子又写了一篇小作文，这回结尾笑着写道：“玄关那只安静的小木盒里关住了三块发亮的屏幕，却放出了我们全家人最响亮的笑声。”",
        "key_points": [
            {"id": "kp1", "label_vi": "Lão Trần đọc bài văn 'Nhà của em' của con trai lớp 5 kể cả ba người ngồi chung sofa nhưng ôm 3 màn hình như ở 3 hành tinh", "must_any_cn": ["老陈", "作文", "我的家", "屏幕", "星球", "沙发"]},
            {"id": "kp2", "label_vi": "Vợ chồng xấu hổ nhận ra ở chung mái nhà chưa phải là đồng hành thật sự", "must_any_cn": ["羞愧", "沉默", "陪伴", "妻子"]},
            {"id": "kp3", "label_vi": "Cả nhà lập 'quy ước không màn hình': khóa hết điện thoại vào hộp gỗ ở cửa vào cuối tuần và 1 giờ mỗi tối, ai vi phạm rửa bát cả tuần", "must_any_cn": ["公约", "收纳盒", "玄关", "静音", "洗碗"]},
            {"id": "kp4", "label_vi": "Tuần đầu ai cũng bồn chồn khó chịu, lão Trần bày cờ cá ngựa và rủ cả nhà vào bếp làm bánh chẻo chiên phá băng", "must_any_cn": ["手足无措", "飞行棋", "桌游", "锅贴"]},
            {"id": "kp5", "label_vi": "Sau 1 tháng gia đình gắn kết rộn tiếng cười, con cởi mở kể chuyện trường lớp, công việc vẫn trơn tru mà tinh thần sảng khoái", "must_any_cn": ["一个月", "趣事", "默契", "运转顺畅", "充沛"]},
            {"id": "kp6", "label_vi": "Cuối kỳ con viết bài văn mới: chiếc hộp gỗ nhốt 3 màn hình sáng nhưng thả ra tiếng cười vang nhất của cả nhà", "must_any_cn": ["木盒", "关住", "笑声"]}
        ],
        "sample_summary": "半小时不看手机的周末家规\n三十八岁的软件架构师老陈在家长会后读到五年级儿子的作文《我的家》，顿时满面羞愧：儿子落寞写道，全家三人虽坐在同一张沙发上，却各自盯着手机与平板，疏离得宛如住在三个不同星球。当晚老陈将文章交给妻子，夫妻俩久久沉默，深感身处同一屋檐下绝不等于真正陪伴。\n次日早餐，老陈召开家庭会议立下“无屏家庭公约”：平日晚饭后一小时及周六下午至晚间，三人手机平板统一静音锁进客厅玄关木质收纳盒，任何人不得破例，违者包揽下周洗碗倒垃圾。首个周末大家皆手足无措、浑身不自在，老陈便翻出积灰飞行棋开展家庭桌游赛，随后带妻儿系上围裙合包韭菜锅贴打破僵局。\n坚持仅一个月，全家温度焕然一新：儿子兴冲冲分享校园趣事，夫妻重拾散步畅聊默契，老陈也惊喜发现暂离群聊毫不影响业务运转顺畅，精神反而更加充沛。期末儿子的作文欢喜写下：玄关小木盒关住了三块发亮屏幕，却放出全家人最响亮的笑声。"
    },
    {
        "id": "SX-040", "title_cn": "改写孤村命运的悬崖水渠", "title_vi": "Con mương treo vách đá đổi thay số phận ngôi làng cô lập",
        "source_text": "西南喀斯特地貌深处的大石村坐落在海拔一千五百米的绝壁山台上，四周峰峦叠嶂却奇缺水源——山谷下几百米奔腾着充沛清泉，可石灰岩山体漏水严重，村里存不住一滴雨水。祖祖辈辈以来，村民们每天天未亮就要背着木桶沿着羊肠小道往返两小时下谷挑水，庄稼全靠老天赏脸，一遇大旱颗粒无收，全村几乎成了远近闻名的穷困孤岛。一九九一年深秋，刚被推选为村支书的壮年汉子黄大发站在绝壁边，望着十公里外邻乡山腰那股常年不断的清冽泉眼，立下了一句在众人听来无异于痴人说梦的誓言：“等靠要永远等不来水！就算拿钢钎一锤一锤把绝壁凿穿，我也要把十公里外的山泉引到咱们村头！”面对需要横跨三座险峻悬崖、绕行九道深沟的浩大工程，起初许多村民摇头泄气，觉得既没资金又没大型工程机械，靠几把铁锤和土炸药根本是白费力气。黄大发没有空喊口号，先自己掏钱去县水电局借来水平仪，跟着水利技术员在山里住了两个月从零学会放线测量，随后带头腰系麻绳悬在百米悬崖半空抡起了第一锤。看到支书身先士卒、双手震得鲜血淋漓仍不肯下山，全村两百多名壮劳力彻底被点燃了斗志，纷纷自带干粮扛起钢钎加入开山队伍！那是一段外人难以想象的艰苦岁月：寒冬腊月里，山崖结满薄冰，大家系着草绳在仅容半只脚落脚的窄岩壁上凿孔清渣；一次修到最险峻的擦耳岩段时，因缺乏水泥导致渠壁渗漏，刚引进来的试水流了一半就白白渗进岩缝，许多汉子蹲在沟边绝望痛哭。黄大发咬牙卖掉自家两头肥猪凑出路费，奔赴省城水利设计院虚心求教防渗配方，回来带着全村人重修防渗槽、补砌石板。整整历时六年零四个月，一道长达九千四百米、宛如玉带般紧紧贴附在绝壁之上的“生命天渠”终于全线贯通！清澈甘甜的泉水哗啦啦涌进干涸百年田垄的那一刻，全村老少扑到渠边捧水痛饮，鞭炮声震彻山谷。有了源源不断的活水，大石村不仅旱地改成了高产水田、家家户户吃上了白米饭，后来还发展起高山冷水鱼养殖与生态茶园，彻底甩掉了世代贫困的帽子。回望峭壁上这道用血汗刻出的水渠，白发苍苍的黄大发常对后辈说，世上确实有许多看着高不可攀的绝壁，可只要认准了利民的笨路子、一代人接力一锤一锤不松劲，再硬的石头也终究会被真诚的意志凿通。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thôn Đại Thạch vùng núi đá vôi khát nước bao đời, dân phải đi 2 giờ gánh nước và mất mùa mỗi khi hạn", "must_any_cn": ["大石村", "缺水", "挑水", "两小时", "喀斯特", "绝壁"]},
            {"id": "kp2", "label_vi": "Năm 1991 bí thư thôn Hoàng Đại Phát thề đục vách núi dẫn suối cách 10km về làng dù dân ban đầu e ngại", "must_any_cn": ["黄大发", "十公里", "钢钎", "引", "山泉"]},
            {"id": "kp3", "label_vi": "Ông tự học đo đạc 2 tháng rồi buộc dây thừng treo mình giữa vách đá trăm mét giáng nhát búa đầu tiên khơi dậy hơn 200 thanh niên cùng làm", "must_any_cn": ["测量", "麻绳", "两百", "鲜血", "悬崖"]},
            {"id": "kp4", "label_vi": "Gặp sự cố rò nước tại đoạn hiểm trở, ông bán lợn lấy tiền lên tỉnh học công thức chống thấm về làm lại", "must_any_cn": ["渗漏", "肥猪", "防渗", "水利"]},
            {"id": "kp5", "label_vi": "Sau 6 năm 4 tháng, con mương dài 9.400m hoàn thành dẫn nước ngọt về ruộng, dân trồng lúa nuôi cá nước lạnh trồng trà thoát nghèo", "must_any_cn": ["六年", "九千四百", "水田", "冷水鱼", "脱贫", "贫困"]},
            {"id": "kp6", "label_vi": "Ông nhắn hậu thế: đá cứng mấy chỉ cần bền chí từng nhát búa không bỏ cuộc rồi cũng sẽ thông", "must_any_cn": ["绝壁", "意志", "凿通", "不松劲"]}
        ],
        "sample_summary": "改写孤村命运的悬崖水渠\n西南喀斯特绝壁山台上的大石村终年极度缺水，村民世代每日往返两小时下谷挑水，逢旱颗粒无收，沦为贫瘠孤岛。一九九一年，新任村支书黄大发誓言不靠等要，立志拿钢钎凿穿绝壁，引十公里外邻乡山泉入村。\n面对无资金无机械的绝境，起初不少村民摇头泄气。黄大发先自费借水平仪随技术员驻山两月学会放线测量，随即腰系麻绳悬于百米悬崖率先抡锤，双手鲜血淋漓仍不肯退缩，瞬间点燃全村两百多名壮劳力的开山斗志。寒冬修至险峻擦耳岩时，渠壁严重渗漏让试水白流，汉子们绝望痛哭。他咬牙卖掉自家肥猪筹路费，赴省城水利院求取防渗良方返乡重砌石板。\n历时六年零四个月，全长九千四百米的绝壁“生命天渠”终获贯通！甘泉涌入旱田化作丰产水田，全村相继发展高山冷水鱼与生态茶园彻底脱贫。白发黄大发寄语后辈：认准利民正道一锤一锤不松劲，再硬绝壁终将被顽强意志凿通。"
    },
]

# --- Embedded: part_hsk6_suoxie_5.py ---
# HSK 6 Suoxie Essays Part 5: SX-041 .. SX-050

HSK6_SUOXIE_5 = [
    {
        "id": "SX-041", "title_cn": "一堂走出教室的“声音地理课”", "title_vi": "Tiết học 'Địa lý âm thanh' bước ra ngoài lớp học",
        "source_text": "在沿海某重点中学执教十五年的地理老师周老师，发现一个让同行们普遍头疼的怪现象：高一新生虽然能把课本里“季风环流”“潮汐落差”“喀斯特侵蚀”等名词背得滚瓜烂熟，可一旦让他们合上试卷说说自己每天上下学路过的那条城市河道流向哪里、本地夏季主导风从哪侧窗户吹进教室，大半个班竟面面相觑答不上来。周老师敏锐意识到，如果地理学习只停留在冷冰冰的经纬线和标准填空题上，学生就永远只是生活空间的“陌生过客”。新学期伊始，他向教务处申请了一项颇具新意的周末选修实践课——“城市声音地理地图”。没有发放厚重的习题册，周老师只把全班四十名同学分成八个小组，每人发了一支简易录音笔和一份空白城区底图，布置了一项充满趣味的任务：利用四个周末实地走访老渔港码头、湿地芦苇荡、老城菜市场、跨海大桥桥底与山顶气象观测点，不仅要测量记录沿途的地形坡度、风向温度与植被变化，还要采集最具地域特色的三分钟自然与人文原声，最终合力拼出一幅能够“用耳朵听见家乡”的互动地理声景地图。起初，有几位紧盯升学排名的家长私下担忧这门课耽误刷题时间。可短短两周过去，家长群里竟然炸开了欢喜的赞美潮——平时在家沉默寡言、一有空就闷头玩手机的孩子们，周末天刚亮便兴致勃勃地扛着三脚架查潮汐表、追着老船长请教季风变化对渔获的影响，甚至为了搞懂湿地白鹭为何只在傍晚齐鸣，自发跑去图书馆翻阅了整整三大本生态志！期末成果展示会上，同学们点击亲手搭建的网页地图，海港低沉的汽笛、退潮时滩涂螃蟹细碎的吐泡声、老城早市清脆的方言吆喝声依次流淌而出，配着精准翔实的气候地质分析报告，赢得观摩评委与家长们经久不息的喝彩。更令人欣喜的是，那个学期结束统考时，周老师所带班级不仅没有因为“花时间跑野外”而拉低分数，反而凭借对地理原理透彻鲜活的理解，综合应用大题得分率跃居全年级第一。周老师在教学随笔中欣慰写道：最好的课堂从不局限于四面墙壁之间，当知识重新与脚下真实的山川风物相连，孩子眼里的好奇之光便再也挡不住了。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thầy địa lý Chu phát hiện học sinh thuộc làu lý thuyết thi cử nhưng mù tịt sông ngòi gió mùa ngay tại quê nhà", "must_any_cn": ["周老师", "地理", "背", "河道", "风", "陌生过客"]},
            {"id": "kp2", "label_vi": "Thầy mở lớp thực hành cuối tuần 'Bản đồ địa lý âm thanh đô thị', chia nhóm dùng máy ghi âm khảo sát thực địa 4 tuần", "must_any_cn": ["声音地理", "录音笔", "底图", "八个小组", "四个周末"]},
            {"id": "kp3", "label_vi": "Một số phụ huynh lo mất thời gian luyện đề, nhưng học sinh hào hứng quên điện thoại, tự tra sách hỏi ngư dân về thủy triều sinh thái", "must_any_cn": ["家长", "刷题", "潮汐", "船长", "图书馆"]},
            {"id": "kp4", "label_vi": "Buổi báo cáo cuối kỳ bản đồ âm thanh tương tác kèm phân tích địa chất khí hậu gây xúc động và tán thưởng lớn", "must_any_cn": ["网页地图", "汽笛", "吆喝", "喝彩", "分析报告"]},
            {"id": "kp5", "label_vi": "Cuối kỳ lớp không tụt điểm mà câu vận dụng tổng hợp còn dẫn đầu toàn khối nhờ hiểu thấu bản chất", "must_any_cn": ["统考", "第一", "应用", "理解"]},
            {"id": "kp6", "label_vi": "Bài học: lớp học tốt nhất không bó hẹp trong 4 bức tường mà gắn tri thức với núi sông thực tế", "must_any_cn": ["四面墙壁", "山川", "好奇", "课堂"]}
        ],
        "sample_summary": "一堂走出教室的“声音地理课”\n在沿海重点中学执教十五年的地理老师周老师发现，高一新生虽能熟背季风环流、潮汐落差等术语，合上试卷却答不出身边河道流向与本地夏季风向，沦为生活空间的“陌生过客”。为此他开设周末实践课“城市声音地理地图”，把四十名学生分为八个小组，发放录音笔与空白底图。\n同学们利用四个周末实地走访老渔港、湿地芦苇荡、老街菜市与山顶观测点，既测绘地形气候，又采集地域自然人文原声，合绘可听见家乡的互动地图。起初少数家长担忧耽误刷题，可仅两周孩子便彻底放下手机，兴致勃勃查潮汐表、请教老船长并自发钻进图书馆翻阅生态志。期末展示会上，伴随汽笛、滩涂蟹鸣与早市方言吆喝的网页地图配以严谨分析报告，赢得满堂喝彩。\n更可喜的是，期末统考该班综合应用题得分率反倒跃居年级第一。周老师欣慰感叹：最好课堂不局限于四面墙壁，当知识扎根真实山川风物，少年的好奇之光便无人可挡。"
    },
    {
        "id": "SX-042", "title_cn": "错拿行李箱结下的跨城缘分", "title_vi": "Cơ duyên xuyên thành phố từ chiếc vali cầm nhầm",
        "source_text": "去年端午节前夕，在上海做建筑设计的年轻白领小安结束出差，拖着一只极为常见的银灰色二十寸登机箱匆匆赶回浦东机场。由于连日熬夜改图实在困倦不堪，他在行李转盘边刚瞥见那只外观一模一样的银灰箱子，连行李牌都没仔细核对，一把拎起便打车赶回市区公寓。直到晚上十点准备洗漱拿换洗衣物时，小安输入密码却连续三次报错弹不开锁，这才惊觉拉链旁系着一枚陌生的淡蓝色毛线挂坠——天哪，拿错箱子了！小安顿时睡意全无，急忙查看箱子侧面贴着的模糊托运条码，发现失主姓林，所乘的是同一架从成都飞来的航班。焦急的小安立刻联系航空公司失物招领处报备，可客服表示需等次日核实双方信息才能对接。就在他坐立难安之际，手机突然响起陌生来电——原来是航空公司值班经理恰好先接到了焦急万分的失主林先生的报失电话，经双方同意立刻牵线接通。电话那头，年过五旬的林先生声音透着掩不住的焦虑：箱子里不仅有他明天一早参加重要学术答辩必须穿的正装和手写讲义，更装着老伴特意装进保温袋、准备带给刚生完宝宝的女儿补身子的两罐家乡土鸡汤原料与手工缝制的婴儿虎头鞋！偏巧小安自己的箱子里，也装着他明早九点向海外甲方汇报必须展示的实体微缩建筑模型。两人都急得火烧眉毛，更巧的是，两人住处相隔整整四十公里，一在浦东一在虹桥，夜深人静快递同城急送早因端午高峰难以接单。小安看了眼墙上十一点的挂钟，二话不说拎起箱子说：“林叔您年纪大还刚下飞机，别折腾了，咱找两头正中间的地铁口碰头，我现在就打车赶过去！”四十分钟后，午夜十二点零五分，灯火阑珊的市中心广场路灯下，两只一模一样的银灰箱子终于顺利物归原主。交接完箱子，林先生满心过意不去，硬要塞给小安两百元打车费，小安连连摆手谢绝，还顺手送给林叔一盒自己刚从成都买回的竹叶青茶叶祝贺他喜得外孙。林先生被这个爽朗热心的年轻人深深打动，临别特意互加了微信。没想到端午假期刚过，正巧林先生女儿家购置的旧学区房准备整体翻新改造，林先生第一时间就把靠谱诚恳的小安引荐给了女婿，促成了一桩令双方都极为满意的住宅设计合作；而小安也在林叔家里吃上了林阿姨亲手做的地道四川豆瓣鱼，孤身沪漂多年的小伙子从此在异乡多了一对如同亲人般的温暖长辈。一次险些误事的糊涂乌龙，因两份急人之所急的善意与体谅，竟神奇地酿出了一段历久弥香的跨代忘年交。",
        "key_points": [
            {"id": "kp1", "label_vi": "Tiểu An mệt mỏi sau chuyến công tác cầm nhầm chiếc vali màu bạc giống hệt của hành khách họ Lâm trên chuyến bay Thành Đô – Thượng Hải", "must_any_cn": ["小安", "银灰", "登机箱", "拿错", "林先生", "成都"]},
            {"id": "kp2", "label_vi": "Hai bên đều rất gấp: vali ông Lâm có bài thuyết trình, quà mẹ vợ làm cho con gái mới sinh; vali Tiểu An có mô hình kiến trúc báo cáo sáng hôm sau", "must_any_cn": ["答辩", "讲义", "虎头鞋", "建筑模型", "汇报"]},
            {"id": "kp3", "label_vi": "Hai nhà cách 40km lúc nửa đêm không gọi được ship, Tiểu An chủ động thương ông lớn tuổi nên gọi xe hẹn gặp ở điểm giữa", "must_any_cn": ["四十公里", "十一点", "中间", "打车", "午夜"]},
            {"id": "kp4", "label_vi": "Hơn 12 giờ đêm trao trả trọn vẹn, Tiểu An từ chối tiền xe còn tặng hộp trà chúc mừng ông có cháu ngoại", "must_any_cn": ["物归原主", "打车费", "茶叶", "外孙", "微信"]},
            {"id": "kp5", "label_vi": "Sau lễ, ông Lâm giới thiệu Tiểu An thiết kế cải tạo nhà cho con gái, gia đình ông quý mến coi cậu như người thân", "must_any_cn": ["翻新", "设计", "合作", "豆瓣鱼", "亲人"]},
            {"id": "kp6", "label_vi": "Sự cố nhầm lẫn nhờ thiện chí và cảm thông hóa thành tình bạn vong niên ấm áp nơi đất khách", "must_any_cn": ["乌龙", "善意", "体谅", "忘年交"]}
        ],
        "sample_summary": "错拿行李箱结下的跨城缘分\n端午节前夕，在上海做建筑设计的年轻人小安出差疲惫归来，在浦东机场误拎了一只与自己外观相同的银灰登机箱。当晚十点输密屡错才察觉拿错，遂急联航空公司，恰与焦急报失的同航班五旬成都旅客林先生取得联系。\n双方皆火烧眉毛：林先生箱内装着明早学术答辩必备的正装讲义，以及带给产后女儿的手工虎头鞋与补汤原料；小安箱里则放着次日汇报急需的实体建筑模型。两家远隔四十公里，深夜又叫不到急送快递。小安看了眼十一点的挂钟，体谅老人旅途劳顿，主动提议打车奔赴市区正中地铁口交接。午夜十二点零五分，两只箱子在路灯下顺利物归原主。小安连连婉拒两百元打车费，反赠一盒成都名茶祝贺对方喜得外孙，两人互留微信。\n节后林先生特意引荐靠谱的小安负责女儿旧学区房翻新设计，并邀独身沪漂的小安常来品尝地道四川豆瓣鱼，如亲人般温暖。一场拿错箱子的糊涂乌龙，因两份体谅与善意，意外酿成历久弥香的跨代忘年交。"
    },
    {
        "id": "SX-043", "title_cn": "守护中华白海豚的渔民队长", "title_vi": "Đội trưởng ngư dân bảo vệ cá heo trắng Trung Hoa",
        "source_text": "在广西钦州三娘湾蔚蓝开阔的海面上，五十二岁的老渔民阿昌曾是远近闻名的捕鱼好手。从十几岁跟着父辈出海起，他凭借摸透潮汐与鱼群规律的本事，养活了一大家子人，也常常在驾船返航途中，看见成群洁白如玉或泛着淡淡粉色的中华白海豚在船头跃出水面追逐浪花，当地渔民历来亲切地称它们为保佑航行平安的“妈祖鱼”。然而进入新世纪头十年，随着周边沿海大型化工业开发、高速快艇频繁穿梭以及部分外地渔船违规使用密眼绝户网捕捞，三娘湾近海的饵料鱼群急剧减少，甚至接连发生白海豚被高速船螺旋桨划伤尾鳍、或被废弃尼龙渔网死死缠住呼吸孔的惨剧。有一天清晨，阿昌出海时亲眼目睹一头母白海豚用吻部一遍又一遍焦急地把已经失去生命体征的幼豚顶出水面，凄厉的悲鸣声在寂静海面上回荡了整整半个小时。那一幕宛如重锤狠狠击碎了阿昌的心，他回到码头彻夜难眠，次日竟作出了一个震惊全村的决定——卖掉自己祖传的密眼拖网，正式告别传统重捕捞，改行组建三娘湾第一支由本土渔民构成的“白海豚海上志愿护卫队”！起初，村里不少老伙计指着他脊梁骨骂他傻透了：“靠海不打鱼难道喝西北风去？保护海豚能当饭吃吗？”面对质疑和头一年家庭收入腰斩的巨大压力，阿昌没有退缩，反而积极联系进驻海湾的北京大学白海豚科研团队，一边跟着专家学习用长焦相机拍摄背鳍特征辨认每一头海豚的个体编号、清理海底幽灵废网，一边摸索出了一条兼顾生计与保护的新路——引导周边渔民淘汰非法网具，转而开展严格遵守安全距离与限速规范的“生态文明观豚游”与海产品生态品牌直销。他给全队定下铁律：观豚游船距离海豚群必须保持百米以外并立刻熄火慢漂，绝不允许追逐围堵或乱扔垃圾。十余年寒来暑往，阿昌的笔记本里密密麻麻记下了两百多头白海豚的家族谱系与成长轨迹，三娘湾的中华白海豚种群非但没有消亡，反而逆势稳步繁衍至三百余头，成了全国最负盛名的海洋生态奇迹。如今，当年嘲笑他的渔民大多都成了生态护卫队和文明观豚合作社的骨干，腰包比过去乱捕滥捞时还要鼓实。站在阳光粼粼的船头，望着几头粉白海豚悠然跃过船舷，阿昌爽朗大笑道：“以前总以为从海里抢回来的鱼越多才算本事，如今才懂得，把大海里的生灵护好了，大海回馈给人类的福气才真正无穷无尽。”",
        "key_points": [
            {"id": "kp1", "label_vi": "Ngư dân kỳ cựu A Xương ở vịnh Tam Nương Quảng Tây chứng kiến cá heo trắng bị chân vịt chém và lưới vướng chết thảm", "must_any_cn": ["阿昌", "三娘湾", "白海豚", "螺旋桨", "渔网"]},
            {"id": "kp2", "label_vi": "Cảnh cá heo mẹ đẩy xác con lên mặt nước kêu thảm suốt nửa giờ làm ông chấn động quyết bán lưới lập đội bảo vệ", "must_any_cn": ["幼豚", "顶出水面", "悲鸣", "卖掉", "护卫队"]},
            {"id": "kp3", "label_vi": "Bị dân làng chê cười và thu nhập giảm nửa năm đầu, ông vẫn hợp tác nhóm nghiên cứu đại học Bắc Kinh ghi hồ sơ từng cá thể và dọn lưới ma", "must_any_cn": ["质疑", "腰斩", "北京大学", "背鳍", "废网"]},
            {"id": "kp4", "label_vi": "Ông dẫn dắt ngư dân bỏ đánh bắt hủy diệt sang du lịch ngắm cá heo văn minh (giữ khoảng cách 100m, tắt máy) và bán hải sản sinh thái", "must_any_cn": ["观豚", "百米", "熄火", "生态"]},
            {"id": "kp5", "label_vi": "Hơn 10 năm sau đàn cá heo tăng lên hơn 300 con, ngư dân tham gia hợp tác xã có thu nhập cao hơn xưa", "must_any_cn": ["十余年", "三百", "合作社", "鼓实"]},
            {"id": "kp6", "label_vi": "Bài học: không phải cướp từ biển càng nhiều càng giỏi, bảo vệ sinh linh biển thì biển sẽ ban phúc vô tận", "must_any_cn": ["护好", "回馈", "福气", "抢回来"]}
        ],
        "sample_summary": "守护中华白海豚的渔民队长\n广西钦州三娘湾五十二岁的老渔民阿昌曾是捕鱼好手，常在归航途中偶见亲切的中华白海豚。然而新世纪初周边开发加速，快艇穿梭叠加非法密眼渔网泛滥，白海豚屡遭螺旋桨划伤或废网缠窒。某晨他目睹母海豚凄厉悲鸣半小时、反复用吻部将死去幼豚顶出水面，心如重锤击碎，次日便毅然变卖祖传拖网，改组本土渔民“白海豚海上志愿护卫队”。\n面对老伙计质疑嘲讽与首年家庭收入腰斩的重压，阿昌毫不退缩，主动联系北京大学科研团队，学习辨识背鳍编号记录两百余头海豚谱系，并清理海底幽灵废网。同时他带头淘汰违规网具，探索出严守“百米外熄火慢漂”铁律的生态观豚游与直营品牌渔产，兼顾护海与增收。\n十余年坚守结出硕果：三娘湾白海豚种群逆势壮大至三百余头，昔日嘲笑他的渔民纷纷加入合作社，腰包比过去乱捕时更鼓实。站在船头望着跃浪白豚，阿昌爽朗领悟：从海里抢回越多不算本事，把海洋生灵护好，大海回馈人类的福气才真正无穷无尽。"
    },
    {
        "id": "SX-044", "title_cn": "半个世纪未曾缺席的“板凳课堂”", "title_vi": "Lớp học ghép trên chiếc ghế đẩu không vắng mặt nửa thế kỷ",
        "source_text": "在太行山深处交通闭塞的青崖村，七十四岁的退休乡村教师老刘家里珍藏着一只边缘早已磨得光滑发亮的旧榆木长板凳。全村三代人提起这只貌不惊人的老木凳，无不怀着深深的敬意——它曾是改变无数山村残障与病弱孩子命运的“流动书桌”。四十八年前，刚回村任教不久的刘老师发现，村西头九岁的小女孩小芳因先天腿疾无法行走，家离山坡上的小学足有四里泥路，父母又常年下地劳作分身乏术，眼看小芳到了学龄却只能天天坐在门槛上羡慕地望着同龄伙伴背书包跑过。刘老师看在眼里疼在心里，第二天放学后便夹着课本和一只便携小黑板，扛着这只榆木长板凳走了四里山路敲开小芳家门：把长板凳横在院里当课桌，自己搬块石头蹲在旁边，开始了每周三次雷打不动的免费“送教上门”。寒来暑往整整六年，无论三伏酷暑还是大雪封山，刘老师从未爽约过哪怕一次，硬是把小学全部语文、算术课程一字一句教给了小芳。后来小芳凭着扎实功底学会了会计记账和手工编织，如今在镇上经营着一家颇具规模的手工合作社，不仅彻底实现了经济独立，还带动了十几名农村妇女就业。从那以后，“板凳课堂”成了刘老师坚持近半个世纪的特殊坚守。只要附近几个行政村里有因先天残疾、意外摔伤或重病休学无法进教室的孩子，刘老师总会在放学后或周末背起装满课本与作业本的帆布袋，翻山越岭把课堂直接搬到孩子床头和灶台边。哪怕十年前年满六十四岁办理了正式退休手续，只要听说哪户人家有行动不便的学龄童，这只老榆木板凳依然会准时出现在农家小院里。四十八年间，刘老师累计走坏了六十多双胶鞋，独自上门辅导过二十七名特殊困难孩子，其中有六人后来奇迹般考上了大学与职业学院。去年重阳节，早已散落各地的二十多位昔日“板凳学生”悄悄相约回到青崖村为恩师庆生，大家合资为村小学建起了一间崭新的无障碍阅览室。白发斑驳的刘老师摩挲着那只发亮的老木凳动情地说：大山里的每个孩子都是一颗渴望见阳光的种子，既然他们走不进教室的门，那做老师的就该迈开腿，把教室的光一路背到他们身边去。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thầy giáo làng lão Lưu ở vùng núi Thái Hành giữ chiếc ghế gỗ du cũ từng làm 'bàn học di động' suốt 48 năm", "must_any_cn": ["刘老师", "板凳", "太行山", "青崖村", "四十八年"]},
            {"id": "kp2", "label_vi": "Khởi nguồn từ cô bé Tiểu Phương 9 tuổi khuyết tật chân không tới trường được, thầy đi bộ 4 dặm dạy miễn phí 3 buổi/tuần suốt 6 năm", "must_any_cn": ["小芳", "腿疾", "四里", "送教上门", "六年"]},
            {"id": "kp3", "label_vi": "Tiểu Phương học giỏi kế toán đan lát mở hợp tác xã tạo việc cho hơn chục phụ nữ nông thôn", "must_any_cn": ["会计", "编织", "合作社", "独立"]},
            {"id": "kp4", "label_vi": "Thầy duy trì dạy tận nhà cho trẻ khuyết tật ốm đau kể cả sau khi nghỉ hưu; suốt 48 năm kèm 27 em, 6 em vào đại học/cao đẳng", "must_any_cn": ["退休", "二十七名", "六人", "大学", "胶鞋"]},
            {"id": "kp5", "label_vi": "Tết Trùng Dương hơn 20 học trò cũ trở về chúc thọ góp tiền xây phòng đọc không rào cản tặng trường", "must_any_cn": ["重阳节", "庆生", "无障碍", "阅览室"]},
            {"id": "kp6", "label_vi": "Thầy nói mỗi trẻ đều là hạt mầm khao khát ánh nắng, các em không bước tới lớp được thì thầy mang ánh sáng lớp học tới bên các em", "must_any_cn": ["种子", "阳光", "背到", "教室的光"]}
        ],
        "sample_summary": "半个世纪未曾缺席的“板凳课堂”\n太行山深处青崖村七十四岁的退休教师刘老师家中珍藏着一只磨得发亮的老榆木板凳，全村三代人皆敬称它为残障病弱孩童的“流动书桌”。四十八年前，刚任教的他发现九岁女孩小芳因先天腿疾走不了四里山路被迫失学，次日便扛起长板凳当课桌、每周三次翻山免费送教上门。寒暑六年从未爽约，助小芳扎实掌握小学文化；如今她靠会计记账与手工编织办起合作社，实现经济独立并带动乡邻就业。\n自此“板凳课堂”成为刘老师近半世纪的无悔坚守。只要周边村庄有因残障或重病休学的孩子，哪怕十年前退休以后，他仍背起书袋翻山把课堂搬到病床与灶台边。四十八年间他走坏六十余双胶鞋，累计辅导二十七名特殊困难孩童，其中六人考入大学或职院。\n去年重阳节，二十余位“板凳学生”悄悄回村为恩师庆生，合力捐建了崭新无障碍阅览室。白发刘老师轻抚旧凳深情说道：每个孩子都是渴望阳光的种子，既然走不进教室大门，师者就该迈开腿把教室的光背到他们身旁。"
    },
    {
        "id": "SX-045", "title_cn": "一次推倒重来的桥梁设计方案", "title_vi": "Bản thiết kế cây cầu chấp nhận đập bỏ làm lại vì đàn chim cổ",
        "source_text": "华东某沿海城市为打通南北两岸交通瓶颈，筹划修建一座全长四公里的现代化跨海湾大桥。总设计师林工带领三十人团队整整封闭攻关了八个月，终于拿出一份造价最省、跨度最利落、工期最短的“直线最优方案”。就在图纸即将进入最终施工招标的关键前夕，一位常年在海湾湿地做鸟类观测的高校生态学者却拿着厚厚一摞红外相机追踪记录找上门来：原来，大桥规划直线必经的那片浅水红树林滩涂，恰恰是全球濒危候鸟黑脸琵鹭每年春季北迁途中唯一的夜间停歇觅食核心区！一旦打桩机轰鸣施工、桥墩阴影与夜间车灯长期笼罩这片浅滩，极其胆小的黑脸琵鹭极可能彻底弃巢改道，失去这处至关重要的能量补给站。消息传到项目指挥部，立刻引发了激烈交锋。财务与施工方代表焦急地算了一笔沉重账单：如果想避开红树林核心区，整座大桥就必须向南绕行划出一道优雅的大弧线，不仅全桥加长五百余米、原本八个月的精密力学图纸全部作废重画，还将直接增加近一点二亿元的工程造价与半年工期！有人劝林工说，按现行法规直线方案其实已经勉强擦边通过环评门槛，不如照旧动工省心省力。那一夜，林工独自驱车来到海湾湿地木栈道边，迎着微凉海风用望远镜静静望见了暮色里数十只洁白修长的黑脸琵鹭正低头用勺状长喙在浅水中优雅觅食，心里瞬间有了无比坚定的答案。在次日的市政府最终评审会上，林工没有替省钱辩护，反而主动展示出那批珍贵的候鸟栖息影像，恳切提议彻底推倒原有直线方案，改用向南舒展绕行的“生态S形弯桥”新构想，同时在临近湿地一侧全部加装低位防眩光声屏障与桥面雨水收集处理系统，防止汽车尾气油污直排入海。他的远见与担当最终赢得了评审专家与决策层的高度赞赏与全票通过！为了追回推倒重来耽误的进度，林工带着团队连续奋战三个月通宵达旦重算每一根斜拉索受力，终于赶在次年顺利动工。三年后，这座造型宛如银色飘带般温柔绕开红树林的跨海大桥正式通车，不仅彻底解决了两岸百万市民的通勤拥堵，更成为全国首座因主动礼让候鸟而闻名遐迩的网红生态地标。通车后的第一个春天，生态监测站传来喜讯——飞抵这片滩涂越冬歇脚的黑脸琵鹭不仅一只未少，数量反而比建桥前增加了近两成！站在桥畔观景台上望着车流与白鸟和谐同框，林工欣慰笑道：多绕出这五百米弧线，看似花钱又费劲，实则是人类现代工程向大自然写下的一封最优雅的情书。",
        "key_points": [
            {"id": "kp1", "label_vi": "Tổng kỹ sư Lâm dành 8 tháng thiết kế cầu vượt vịnh đường thẳng tiết kiệm nhất sắp đấu thầu", "must_any_cn": ["林工", "八个月", "直线", "跨海湾", "大桥"]},
            {"id": "kp2", "label_vi": "Nhà sinh thái cảnh báo tuyến thẳng đi qua rừng ngập mặn nơi nghỉ chân duy nhất của cò thìa mặt đen quý hiếm", "must_any_cn": ["生态学者", "红树林", "黑脸琵鹭", "觅食", "濒危"]},
            {"id": "kp3", "label_vi": "Muốn tránh phải uốn cong thêm 500m, hủy bản vẽ cũ, tốn thêm 120 triệu tệ và nửa năm; nhiều người khuyên cứ làm thẳng", "must_any_cn": ["五百", "一点二亿", "作废", "半年", "环评"]},
            {"id": "kp4", "label_vi": "Đêm đó kỹ sư Lâm ra đầm ngắm đàn cò rồi quyết tâm đề xuất bỏ phương án cũ, đổi sang cầu chữ S kèm vách chắn ồn ánh sáng và gom nước mưa", "must_any_cn": ["望远镜", "S形", "弯桥", "声屏障", "雨水"]},
            {"id": "kp5", "label_vi": "Đề xuất được duyệt toàn phiếu; 3 năm sau cầu khánh thành vừa thông xe thuận tiện vừa thu hút đàn cò tăng thêm gần 20%", "must_any_cn": ["全票", "三年", "地标", "两成"]},
            {"id": "kp6", "label_vi": "Ông Lâm ví đường cong 500m như bức thư tình thanh lịch công trình hiện đại gửi thiên nhiên", "must_any_cn": ["弧线", "情书", "大自然", "和谐"]}
        ],
        "sample_summary": "一次推倒重来的桥梁设计方案\n华东沿海某市筹建四公里跨海湾大桥，总设计师林工率队攻关八个月拿出造价最省、工期最短的直线方案。招标前夕，一位生态学者紧急预警：直线必经的红树林浅滩竟是濒危候鸟黑脸琵鹭北迁途中唯一的夜间核心觅食区，施工与车灯恐致鸟群弃巢改道。\n若向南绕行避开湿地，全桥须加长五百余米、八个月图纸全部作废重画，并平添一点二亿元造价与半年工期。有人以直线勉强通过环评为由劝其照旧，林工当晚却驱车赴湿地用望远镜凝望暮色中优雅觅食的白鸟，毅然立定决心。次日评审会上他主动推翻旧案，力推温柔绕开红树林的“生态S形弯桥”，并加装低位防眩声屏障及桥面雨水收集处理系统，终获全票赞同。\n团队通宵重算追回进度，三年后银色飘带般的跨海大桥正式通车，既疏通两岸百万市民拥堵，又晋身网红生态地标，次年返栖黑脸琵鹭数量反增近两成。林工望见车流与白鸟和谐同框欣慰笑道：多绕的五百米弧线，实则是现代工程向大自然写下的最优雅情书。"
    },
    {
        "id": "SX-046", "title_cn": "不会推销的古董书修复师", "title_vi": "Người phục chế sách cổ không biết bán hàng nhưng cứu sống cả cửa hiệu",
        "source_text": "北京琉璃厂文化街深处有一间低调素朴的旧书修复工作室，三十三岁的青年古籍修复师阿远从名校历史系硕士毕业后，没有进高薪金融或互联网大厂，反而一头扎进了与糨糊、竹起子、补纸和残卷为伴的安静世界。创业头两年，工作室经营得步履维艰：阿远生性腼腆，既不会在直播间里热情吆喝制造焦虑，也不愿为了迎合快消市场去草率翻修高价假古董，光靠零星藏家送来修补的家谱与线装旧书，连维持古街高昂房租都勉强吃紧。合伙人曾不止一次劝他学学别人搞网红包装、卖高价速成体验课赚快钱，可阿远总淡淡摇头说，修书就像给老人治病，心一急手就会重，宁可少接单也不能敷衍砸了招牌。转机发生在一个闷热的夏日午后。一位头发花白、衣着极为朴素的退休老工人走进店里，从旧帆布包里捧出一册纸页碎裂如枯叶、字迹几乎被水渍泡糊的民国旧家谱与几封发脆的抗战老家书，小声询问修补需要多少钱。阿远仔细检查完虫洞与酸化程度，算出纯手工托裱至少要耗费整整十天工时，常规市场报价得五六千元；可见老人反复摩挲布袋、听到大概估价时眼中瞬间闪过一丝失落准备收起旧书，阿远心头一软，立刻改口说：“大爷，这几封家书史料珍贵，刚好我最近在研究这类民国竹纸的脱酸工艺，您就只给五百块材料费当帮我做回科研样本吧！”接下来的半个月，阿远比接万元大单还要上心，一页页脱酸清洗、丝网加固、重装传统四眼线装，连一处残缺的旧邮票都完美复原。老人取书那天激动得双手直抖，执意把这件暖心事讲给了自己在市档案馆当研究员的老同学听。没想到这位研究员专程登门参观后，被阿远手中毫无商业浮躁气的顶级传统工艺彻底震撼——当时市档案馆和两所重点大学图书馆正苦于找不到手艺过硬、耐得住寂寞的民间修复团队来承接一批珍贵清末民国地方志的抢救修复项目！经过严格试修盲审考核，阿远的工作室凭借精湛细腻的“修旧如旧”功力在十几家大型竞标机构中以全场最高分一举胜出，顺利签下了长达五年的长期文献保护合作协议，彻底告别了房租焦虑。如今工作室已扩招到六名志同道合的青年修复师，阿远依然不会口若悬河地做营销，他只是温和地对新徒弟说：这世上最厉害的广告从来不在喧嚣喇叭里，当你把每一件托付到手里的小事都当成传世作品去对待，懂行的知音自会踏破门槛找上门来。",
        "key_points": [
            {"id": "kp1", "label_vi": "Thạc sĩ lịch sử A Viễn mở xưởng phục chế sách cổ ở Lưu Ly Xưởng, 2 năm đầu chật vật vì ngại tiếp thị và không chịu làm ẩu", "must_any_cn": ["阿远", "琉璃厂", "古籍修复", "腼腆", "房租"]},
            {"id": "kp2", "label_vi": "Một công nhân về hưu nghèo mang gia phả và thư thời kháng chiến hỏng nặng tới sửa, ngại giá 5-6 nghìn tệ định mang về", "must_any_cn": ["老工人", "家谱", "家书", "五六千", "失落"]},
            {"id": "kp3", "label_vi": "A Viễn mềm lòng viện cớ làm mẫu nghiên cứu khử axit chỉ lấy 500 tệ tiền vật liệu và chăm chút làm nửa tháng hoàn hảo", "must_any_cn": ["五百", "材料费", "脱酸", "半个月", "科研样本"]},
            {"id": "kp4", "label_vi": "Cụ già cảm động kể với bạn học là nghiên cứu viên tại Viện Lưu trữ Thành phố", "must_any_cn": ["档案馆", "研究员", "老同学", "震撼"]},
            {"id": "kp5", "label_vi": "Xưởng tham gia thi thẩm định mù giành điểm cao nhất, ký hợp đồng bảo tồn 5 năm với Viện Lưu trữ và 2 đại học lớn", "must_any_cn": ["盲审", "最高分", "五年", "地方志", "合作协议"]},
            {"id": "kp6", "label_vi": "Bài học: quảng cáo mạnh nhất không ở loa ồn ào, làm từng việc nhỏ như kiệt tác thì tri kỷ hiểu nghề sẽ tự tìm đến", "must_any_cn": ["广告", "传世", "知音", "小事"]}
        ],
        "sample_summary": "不会推销的古董书修复师\n名校历史系硕士阿远在北京琉璃厂开了一间古籍修复工作室。因性情腼腆既不会直播营销，又拒绝迎合快消市场开速成班或敷衍修假古董，创业头两年连高昂房租都勉强支撑，合伙人多次劝其转型均遭婉拒。\n某个闷热夏日，一位衣着朴素的退休老工人捧来碎裂浸水的民国旧家谱与抗战老家书求修。阿远估算纯手工精修需耗十天、市价五六千元，却见老人闻言满眼失落准备收包，心头一软立刻借口自己正缺竹纸脱酸科研样本，只收五百元材料费，随后耗费半个月倾尽心血脱酸加固重装，令残卷与旧邮票完好复原。激动不已的老人将此事讲给在市档案馆当研究员的老同学听。\n研究员专程探访后被阿远毫无浮躁气的传统绝技彻底震撼，当即举荐其角逐市档案馆与两所高校的清末民国地方志抢救修复项目。盲审考核中，阿远团队凭过硬“修旧如旧”功力勇夺全场最高分，顺利签下五年长期合作协议走出困境。他寄语新徒弟：最好广告不在喧嚣喇叭，把每件小事当作传世之作对待，懂行知音自会登门。"
    },
    {
        "id": "SX-047", "title_cn": "一次“多管闲事”救下的整栋楼", "title_vi": "Lần 'bao đồng' cứu nguy cho cả tòa chung cư",
        "source_text": "住在老式六层砖混居民楼三楼的退休燃气检修工老吴，在邻居眼里一直是个有点“爱操心”的怪老头。平时路过楼道看见谁家电动车电池拎上楼充电、或者公共消防栓前堆满废纸箱，老吴总会忍不住敲门苦口婆心劝半天，久而久之，楼里个别嫌他啰嗦的年轻租客私下悄悄给他起了个外号叫“吴警长”，见面甚至刻意躲着走。去年深秋一个周五深夜十一点半，刚陪老伴散完步准备关灯休息的老吴，站在阳台关窗时，鼻尖突然极微弱地捕捉到了一缕夹杂在秋风里、常人几乎根本察觉不到的臭鸡蛋味——凭借在燃气公司干了三十七年练出的职业本能，老吴浑身汗毛瞬间竖了起来：那是管道天然气泄漏时特意添加的警示加臭剂气味！他立刻冲出防盗门，沿着阴暗楼道从六楼逐层往下俯身细闻，最终敏锐锁定气味正源源不断从二楼东户门缝里渗出！偏巧那户人家住着一对刚来城里打工的年轻夫妻，这周回老家办酒席去了，屋里根本没人应门。此时楼道里的刺鼻气味已经越来越浓，一旦楼里哪位夜归邻居随手按亮走廊声控电灯开关或者点起打火机，瞬间产生的微小电火花就足以引爆整栋住了二十四户人家的老旧砖楼！千钧一发之际，老吴瞬间展现出了惊人的冷静与专业素养：他先飞奔下楼一口气拧断了单元总进气阀门并第一时间拨打燃气抢险和消防电话，接着坚决不按电梯也不碰任何楼道电源开关，顺着楼梯一口气从一楼跑到六楼，挨家挨户轻轻拍打木门压低声音提醒：“千万别开灯！别动打火机和手机开关！立刻捂住口鼻撤到楼下空地！”短短六分钟内，全单元二十多户熟睡中的老人孩子全部被他平安疏散到院中开阔草坪上。随后赶到的专业抢险队强行破窗通风检测后倒吸一口凉气——二楼厨房因鼠咬老化胶管发生严重泄漏，室内天然气浓度已经逼近爆炸临界线，若晚发现十分钟且有人开灯，后果简直不堪设想！危机彻底解除后，凌晨两点寒风里的院子里响起了经久不息的掌声，平时最嫌老吴爱管闲事的五楼年轻小伙主动脱下羽绒服披在累得气喘吁吁的老人肩头，红着脸诚恳道歉说：“吴叔，以前是我们不懂事嫌您啰嗦，今晚您真是救了咱全楼几十口人的命啊！”老吴摆手笑了笑，顺口还不忘叮嘱一句：“没事没事，明天大家记得全都把厨房旧胶管换成防鼠咬的不锈钢波纹管啊！”引得满院子邻居在劫后余生中会心大笑起来。",
        "key_points": [
            {"id": "kp1", "label_vi": "Cựu công nhân sửa ống gas lão Ngô hay nhắc nhở an toàn cháy nổ nên bị vài người thuê trẻ chê lắm chuyện gọi là 'cảnh sát trưởng Ngô'", "must_any_cn": ["老吴", "燃气", "吴警长", "啰嗦", "消防"]},
            {"id": "kp2", "label_vi": "11h30 khuya ông ngửi thấy mùi trứng thối rất nhẹ từ gió, nhận ra ngay khí gas rò rỉ từ căn hộ tầng 2 đang đi vắng", "must_any_cn": ["十一点半", "臭鸡蛋", "泄漏", "二楼", "没人"]},
            {"id": "kp3", "label_vi": "Nguy cơ nổ cả tòa nhà 24 hộ nếu ai bật công tắc đèn hay bật lửa", "must_any_cn": ["电火花", "二十四户", "引爆", "爆炸"]},
            {"id": "kp4", "label_vi": "Ông lập tức khóa van tổng, gọi cứu hộ, tuyệt đối không bấm đèn hay thang máy mà chạy gõ cửa từng nhà sơ tán cả 20 hộ trong 6 phút", "must_any_cn": ["总", "阀门", "别开灯", "六分钟", "疏散"]},
            {"id": "kp5", "label_vi": "Đội cứu hộ xác nhận ống cao su bị chuột cắn, nồng độ gas sát ngưỡng nổ, chậm 10 phút sẽ thành thảm họa", "must_any_cn": ["鼠咬", "胶管", "临界", "十分钟"]},
            {"id": "kp6", "label_vi": "Cả khu vỗ tay cảm tạ, thanh niên tầng 5 từng ngại ông vội khoác áo xin lỗi; ông cười dặn mọi người đổi ống inox chống chuột", "must_any_cn": ["羽绒服", "道歉", "救了", "不锈钢", "波纹管"]}
        ],
        "sample_summary": "一次“多管闲事”救下的整栋楼\n退休燃气检修工老吴平时常劝阻楼道堆杂物、电瓶上楼充电等消防隐患，反被个别嫌啰嗦的年轻租客戏称“吴警长”刻意躲避。去年深秋深夜十一点半，老吴关窗时凭三十七年职业本能嗅到一丝微弱臭鸡蛋味，立刻警觉是天然气泄漏，俯身逐层排查锁定气味正从无人居住的二楼东户门缝渗出。\n楼道气味愈发刺鼻，深知一旦夜归邻居随手开灯产生电火花便会引爆整栋二十四户老楼，老吴临危沉着处置：先飞奔拧断单元总进气阀门并紧急报险，接着严守规程不碰电梯和任何电源开关，徒步从一楼跑到六楼轻拍木门压低嗓音提醒千万别开灯，仅六分钟便将二十多户老少平安疏散到院中草坪。抢险队破窗测出二楼老化胶管被鼠咬破，浓度直逼爆炸临界线，若晚发现十分钟后果不堪设想。\n凌晨脱险后院内掌声经久不息，平时最嫌他多事的五楼小伙红着脸披上羽绒服诚恳道歉致谢。老吴笑着摆手，还不忘顺口叮嘱大家早日更换防鼠咬不锈钢波纹管，满院顿时爆发出劫后余生的会心欢笑。"
    },
    {
        "id": "SX-048", "title_cn": "被一张手绘名片改变的求职路", "title_vi": "Con đường xin việc đổi hướng từ tấm danh thiếp vẽ tay",
        "source_text": "二十三岁的农林大学风景园林系毕业生林小雨，毕业季怀揣一叠印制精美的简历，连续跑了六场大型城市招聘会，却接连碰壁。眼看身边来自顶尖建筑名校的竞争对手们手持厚厚的海外交流证书与大型商业综合体实习履历，只来自普通地方院校、履历单薄的林小雨连初面机会都寥寥无几，眼眶发酸地坐在求职大厅的长椅上几近崩溃。那天傍晚离开招聘会前，她路过一家颇负盛名的本土生态景观设计院展台，见招聘主管正低头收拾最后几份简历准备撤场，犹豫片刻还是鼓起勇气走了过去。可惜展台桌面早已堆满上百份雷同的黑白打印简历，主管礼貌而疲惫地接过她的简历随手压在最底层，说了句“回去等消息吧”。林小雨没有立刻转身离开，她忽然想起前几天自己特意实地踏勘过这家设计院去年在城北落成的河畔湿地公园，当时一边逛一边发现了三处极具改善潜力的细微痛点——西侧亲水栈道下午暴晒缺乏遮荫乔木、儿童沙池旁缺少洗手池排水坡度偏缓、以及冬季枯水期岸线景观略显单调。她深吸一口气，从帆布包里掏出自己随身携带的速写本，撕下昨晚画好的三页精致手绘改进草图，背面工整写着自己的联系方式和一句朴实的话：“您好，我没有名校光环，但我真的走遍了贵院的作品，这三页纸是我送给北河公园的小建议，无论录用与否都希望能派上一点用场。”说完鞠了一躬便转身消失在夕阳里。原本只打算把简历带回公司交给实习生统一筛查的设计总监，整理箱子时一眼被夹在冰冷A4打印纸中那三张色彩清新的手绘水彩草图吸引住了！他停下动作细细品读完每一条切中要害的实地痛点分析与低成本改良植物清单，惊喜得拍案叫绝——这三处细节竟然连院里多位资深设计师回访时都未曾留意到！次日上午九点，林小雨意外接到了总监亲自打来的复试邀请电话。最终面试中，面对五位考官提出的复杂社区更新命题，林小雨凭借脚踏实地的观察习惯与温和克制的设计温度脱颖而出，一举拿下了当年该院唯一一个非名校本科破格录用名额。入职半年后，她那三页手绘草图上的遮荫方案真的被院里采纳落地到了北河公园二期改造中。回望那段险些被海量简历淹没的迷茫求职季，林小雨真切领悟到：当你缺乏耀眼外在标签时，切忌跟着人群盲目递送千篇一律的模板，唯有拿出超越旁人的真诚用心与解决真实问题的行动证明，才能在拥挤人海中瞬间闪耀出无人可以忽视的光芒。",
        "key_points": [
            {"id": "kp1", "label_vi": "Lâm Tiểu Vũ tốt nghiệp trường thường gửi hồ sơ 6 hội chợ việc làm liên tục bị loại trước ứng viên trường top", "must_any_cn": ["林小雨", "招聘会", "名校", "碰壁", "简历"]},
            {"id": "kp2", "label_vi": "Trước khi viện thiết kế cảnh quan dọn quầy, hồ sơ cô bị xếp dưới cùng chồng giấy dày", "must_any_cn": ["设计院", "撤场", "最底层", "等消息"]},
            {"id": "kp3", "label_vi": "Nhớ lần tự khảo sát công viên viện vừa làm, cô xé 3 trang phác họa màu nước vẽ tay chỉ ra 3 điểm bất tiện và cách cải thiện gửi lại", "must_any_cn": ["湿地公园", "速写本", "三页", "手绘", "痛点", "遮荫"]},
            {"id": "kp4", "label_vi": "Giám đốc thiết kế ấn tượng sâu sắc trước 3 bản vẽ đánh trúng chi tiết ngay cả kiến trúc sư lâu năm bỏ sót nên gọi phỏng vấn ngay sáng hôm sau", "must_any_cn": ["总监", "拍案叫绝", "次日", "复试", "九点"]},
            {"id": "kp5", "label_vi": "Cô vượt qua vòng cuối giành suất tuyển đặc cách duy nhất và đề xuất của cô được áp dụng ở giai đoạn 2 công viên", "must_any_cn": ["破格录用", "唯一", "采纳", "二期"]},
            {"id": "kp6", "label_vi": "Bài học: khi không có nhãn mác hào nhoáng, sự tận tâm và hành động giải quyết vấn đề thật sẽ giúp bạn tỏa sáng", "must_any_cn": ["标签", "模板", "用心", "真实问题", "光芒"]}
        ],
        "sample_summary": "被一张手绘名片改变的求职路\n二十三岁的普通地方院校园林系毕业生林小雨连跑六场大型招聘会屡屡碰壁，面对名校对手的海外履历毫无优势，连初面机会都寥寥无几。某日傍晚撤场前，她鼓起勇气向心仪的本土生态景观设计院递交简历，疲惫主管却将其随手压在厚厚黑白纸堆最底层，只淡道回去等消息。\n林小雨并未径直离去，想起前日自己实地踏勘该院去年建成的北河湿地公园时发现的三处隐蔽痛点——西侧栈道午后暴晒缺荫、沙池旁排水坡度偏缓及冬季岸线单调，便从随身速写本撕下精心绘就的三页水彩手绘改进图，背面工整附上联系方式与朴实心意后鞠躬离开。设计总监清理箱子时一眼被这三张清新草图吸引，赞叹她竟洞察到连资深设计师回访都未留意的细节，拍案叫绝，次日九点便亲致复试邀约。\n终面中，林小雨凭借脚踏实地的观察习惯赢得唯一非名校本科破格录用名额，半年后其遮荫方案更成功落地公园二期改造。她由此顿悟：缺乏耀眼标签时切忌套用模板，唯有真诚用心与直面真实问题的行动，方能在人海绽放光芒。"
    },
    {
        "id": "SX-049", "title_cn": "坚持二十年记录物候的退休老人", "title_vi": "Cụ già về hưu hai mươi năm kiên trì ghi chép biến đổi thiên nhiên",
        "source_text": "二十年前，六十一岁的中学退休生物教师郑大爷搬进了市郊紧邻湿地河岸的养老社区。许多退休老伙计每天结伴下棋打牌、外出跟团旅游，郑大爷却迷上了一件外人看来枯燥乏味到极点的“怪事”：无论刮风下雨还是严寒酷暑，他每天早晨六点半准时背着双筒望远镜、挂着温湿度计和一支黑色钢笔，沿着社区后门长达三公里的河岸慢步道巡走一圈，把当天第一朵迎春花绽放的日期、第一群家燕飞抵屋檐的时刻、柳树抽芽高度、蝉鸣初起与银杏叶落尽的精准气象记录，一笔一画工整抄录在泛黄的横格硬皮笔记本上。头几年，连老伴都忍不住打趣他说：“又不是气象局发工资，天天记几朵花几只鸟有什么用，攒一柜子旧本子将来还不全当废纸卖？”郑大爷总笑呵呵地推推老花镜答道：“草木虫鸟是最诚实的自然温度计，我闲着也是闲着，替咱们这片河岸留份诚实的日子账，心里踏实。”这一记，竟然春夏秋冬寒暑不辍地坚持了整整二十年！书柜最上层不知不觉码起了整整四十本字迹清秀、附带铅笔手绘叶片草图的“河岸物候日记”。转折发生在前年春天。省生态气候研究院的一支博士科研团队为了评估近二十年快速城市化进程对局部微气候与植物花期节律的实际影响，跑遍全市寻找连续稳定的民间一手地面物候数据，却屡屡碰壁——官方气象站只有冰冷的气温降水数字，根本没有长达二十年、同一点位逐日跟踪的百余种植物开花与候鸟迁徙精细记录！偶然间，一名来社区探亲的青年学者听说了“爱记花鸟日记的郑大爷”，抱着半信半疑的心态上门拜访。当郑大爷搬出那整整四十本按年月日严密索引、甚至精准记录了每日晨温湿度与风力的手写日记时，几位生态学博士瞬间激动得热泪盈眶，连声赞叹这简直是千金难买的无价科学宝藏！依托郑大爷二十年如一日的精准实测档案，研究团队迅速发现该城区春季樱花与迎春平均初花期较二十年前整整提前了九天，而部分依赖特定昆虫授粉的本土植物出现了微妙的生态错位，据此发表的高水平论文直接推动市政府优化了城市绿地本土树种配置方案。论文刊发时，研究团队特意郑重将八十一岁的郑大爷列为共同致谢贡献者，并邀请老人走进大学礼堂做科普分享。面对全场大学生雷鸣般的敬意掌声，郑大爷谦和笑道：自己一辈子没做过惊天动地的大科研，只是相信把一件微小纯粹的热爱坚持二十年，时间本身就会赋予它超越想象的厚重价值。",
        "key_points": [
            {"id": "kp1", "label_vi": "Cựu giáo viên sinh học Trịnh về hưu suốt 20 năm ngày nào cũng đi bộ 3km bờ sông ghi chép ngày hoa nở, chim én về, nhiệt độ thời tiết", "must_any_cn": ["郑大爷", "退休", "二十年", "物候", "迎春花", "燕", "笔记本"]},
            {"id": "kp2", "label_vi": "Bà vợ từng trêu bảo không có lương ghi chép làm gì, nhưng ông thích ghi 'sổ ngày tháng trung thực cho thiên nhiên' tích góp 40 cuốn", "must_any_cn": ["老伴", "废纸", "温度计", "四十本", "手绘"]},
            {"id": "kp3", "label_vi": "Nhóm tiến sĩ khí hậu sinh thái cần dữ liệu thực địa liên tục 20 năm mà trạm khí tượng chính thức không có nên tìm gặp ông", "must_any_cn": ["科研团队", "博士", "气象站", "城市化", "一手"]},
            {"id": "kp4", "label_vi": "40 cuốn nhật ký ghi chi tiết từng ngày trở thành kho báu khoa học vô giá, giúp phát hiện hoa nở sớm hơn 9 ngày và lệch nhịp thụ phấn", "must_any_cn": ["宝藏", "提前", "九天", "授粉", "生态错位"]},
            {"id": "kp5", "label_vi": "Công trình nghiên cứu giúp thành phố tối ưu cây xanh bản địa; nhóm trân trọng ghi công và mời cụ 81 tuổi diễn thuyết ở đại học", "must_any_cn": ["论文", "绿地", "树种", "八十一岁", "礼堂"]},
            {"id": "kp6", "label_vi": "Cụ nói kiên trì một niềm đam mê nhỏ bé thuần khiết suốt 20 năm, chính thời gian sẽ tạo ra giá trị vượt tưởng tượng", "must_any_cn": ["微小", "热爱", "坚持", "时间", "价值"]}
        ],
        "sample_summary": "坚持二十年记录物候的退休老人\n二十年前，六十一岁的退休生物教师郑大爷搬入市郊湿地河岸社区，迷上了一项外人眼中枯燥的日课：无论寒暑风雨，每早六点半准时背望远镜、挂温湿度计沿河岸巡走三公里，将迎春花初绽、家燕归来、柳树抽芽与银杏落叶等变化工整抄入硬皮笔记本。老伴曾打趣攒满一柜将来全卖废纸，老人却笑称草木虫鸟是最诚实温度计，坚持不辍二十年，攒下四十本附带手绘叶片草图的河岸物候日记。\n前年春天，省生态气候研究院博士科研团队急需连续二十年同点位动植物一手实测数据，以评估快速城市化对微气候的影响，却苦于官方气象站仅有冰冷温雨数字。一名青年学者探亲偶闻此事登门拜访，捧见这四十本严密索引的日记大受震撼，赞为无价科学宝藏。\n依托这份详实档案，团队迅速发现城区春季初花期较二十年前整整提前九天并引发部分植物授粉生态错位，论文发表后直接推动市政府优化城市绿地树种配置。团队郑重致谢八十一岁的郑大爷并邀其赴高校礼堂分享。老人谦和笑道：将微小纯粹的热爱坚持二十年，时间自会赋予它超乎想象的厚重价值。"
    },
    {
        "id": "SX-050", "title_cn": "那间用声音点亮黑夜的“盲人影院”", "title_vi": "Rạp phim cho người khiếm thị thắp sáng màn đêm bằng âm thanh",
        "source_text": "对视力健全的人而言，周末买张电影票沉浸在两小时光影世界里是再普通不过的休闲消遣；可对于双目失明的视障人士来说，走进漆黑影院面对长达几分钟只有环境音乐却毫无台词的空镜头与动作戏时，往往只能茫然枯坐、一头雾水。十二年前，刚从播音主持专业毕业的电视台年轻编辑小林，在一次公益志愿活动中听一位盲人朋友轻声叹道：“我也好想和大家一起‘看’一场院线大片，知道为什么全场观众刚才突然笑得那么开心。”这句朴素的愿望深深刺痛了小林的心。从那个周六起，小林租借了文化馆一间免费小放映室，联合几位热心的电台同事创办了城市第一家公益“无障碍声画影院”——每周六上午免费为视障观众放映最新经典院线佳片，而由志愿者坐在幕旁，在影片人物对话的短暂间隙里，用精准克制、极富画面感的现场解说，实时“画”出镜头里的光线流转、人物微表情与服装色彩。起初小林以为给电影配口述解说轻而易举，可真正上手才发现门道极深：解说词既绝不能盖过演员原声台词和经典配乐，又要避免强行塞进解说员的主观剧透或廉价煽情，必须字字凝练、卡点精准到零点五秒！为了讲好一部两小时的佳片，小林每次都要把电影反反复复拉片观看七八遍，逐秒撰写近两万字的精细口述脚本，反复掐表彩排直到烂熟于心。有一回放映一部描绘青藏高原藏羚羊迁徙的纪录片，当小林用轻柔而充满张力的语调缓缓描绘出“朝阳跃出雪山之巅，万道金光瞬间铺洒在奔腾羊群毛茸茸的脊背上，激起漫天晶莹冰雾”时，台下前排一位先天失明、从未见过太阳颜色的年轻姑娘竟然微微仰起脸庞、泪流满面地感叹：“原来金色阳光照在雪地上，是这么滚烫又自由的感觉呀！”那一刻，小林觉得所有的熬夜写稿都值了。十二年寒来暑往，这间起初仅有十来位听众的小放映室不断壮大，如今已吸引全市超过三百名来自播音员、教师、高校学生与退休干部的爱心讲述者轮班接力，累计为视障朋友公益“讲述”了六百多部精彩电影，甚至还把专业无障碍口述音轨同步上传云端，让全国偏远地区的盲人戴上耳机也能同步“观影”。面对大家赠予的“光明使者”美誉，小林温和地摇摇头说：其实不是我们在施舍光明，而是在用声音一遍遍细致描摹世界的过程中，盲人朋友教会了我们重新发现生活里那些被健全眼睛匆匆忽略的温柔微光。",
        "key_points": [
            {"id": "kp1", "label_vi": "Biên tập viên trẻ Tiểu Lâm nghe bạn khiếm thị ước mơ được cùng xem phim chiếu rạp nên 12 năm trước mở 'Rạp phim âm thanh không rào cản' miễn phí", "must_any_cn": ["小林", "十二年前", "盲人", "无障碍", "影院", "免费"]},
            {"id": "kp2", "label_vi": "Tình nguyện viên thuyết minh trực tiếp khoảng lặng giữa thoại để 'vẽ' ánh sáng, biểu cảm, màu sắc bằng lời", "must_any_cn": ["间隙", "解说", "画面感", "表情", "色彩"]},
            {"id": "kp3", "label_vi": "Công việc rất công phu: không đè thoại gốc hay áp đặt cảm xúc, mỗi phim phải xem 7-8 lần viết kịch bản gần 2 vạn chữ khớp từng nửa giây", "must_any_cn": ["七八遍", "两万字", "脚本", "零点五秒", "盖过"]},
            {"id": "kp4", "label_vi": "Một cô gái mù bẩm sinh nghe tả ánh nắng vàng trên tuyết phim cao nguyên bật khóc cảm nhận sự tự do ấm áp", "must_any_cn": ["纪录片", "先天失明", "金色", "阳光", "泪流满面"]},
            {"id": "kp5", "label_vi": "Sau 12 năm quy tụ hơn 300 tình nguyện viên kể hơn 600 phim và đưa âm thanh lên mạng cho người mù toàn quốc nghe", "must_any_cn": ["三百名", "六百", "云端", "耳机"]},
            {"id": "kp6", "label_vi": "Tiểu Lâm nói không phải ban phát ánh sáng mà chính người bạn khiếm thị dạy họ nhận ra nét đẹp tinh tế đời thường", "must_any_cn": ["光明使者", "施舍", "忽略", "微光"]}
        ],
        "sample_summary": "那间用声音点亮黑夜的“盲人影院”\n十二年前，刚毕业的电视台年轻编辑小林在公益活动中听盲人朋友感叹渴望和常人一同“看”懂院线大片，深感触动。自那个周六起，他租用文化馆免费小放映室，联合电台同事创办全市首家公益“无障碍声画影院”，每周六免费放佳片，由志愿者在人物对白间隙实时现场解说，用克制富画面感的语言描摹光线、表情与色彩。\n真正实践才知门道极深：口述解说绝不可盖过原声台词和配乐，更忌主观剧透煽情，卡点须精确至零点五秒。为了讲好一部两小时电影，小林总要反复拉片七八遍，撰写近两万字精细脚本并掐表排练。一次放映青藏高原纪录片时，他轻柔描摹朝阳金色光芒洒满奔腾羊群，前排一位先天失明的姑娘竟仰脸泪流满面，惊叹头回体会到阳光的滚烫与自由。\n十二载寒暑接力，小放映室已汇聚三百余名各界爱心志愿者，累计公益讲述六百多部佳片，并将无障碍音轨上传云端供偏远盲人戴耳机同步观影。面对“光明使者”美誉，小林谦和坦言：并非自己在施舍光明，而是在用声音描摹世界时，盲人伙伴教会我们重拾被眼睛忽略的生活微光。"
    },
]



def _hanzi_only(text: str) -> str:
    return "".join(HANZI_RE.findall(text or ""))


def _hanzi_count(text: str) -> int:
    return len(HANZI_RE.findall(text or ""))


def _copy8_ratio(source_text: str, summary_text: str) -> float:
    src = _hanzi_only(source_text)
    summ = _hanzi_only(summary_text)
    if len(summ) < 8:
        return 0.0
    src_grams = {src[i : i + 8] for i in range(len(src) - 7)}
    summ_grams = [summ[i : i + 8] for i in range(len(summ) - 7)]
    hits = sum(1 for g in summ_grams if g in src_grams)
    return hits / len(summ_grams)


def _unique4_ratio(text: str) -> float:
    h = _hanzi_only(text)
    if len(h) < 4:
        return 1.0
    grams = [h[i : i + 4] for i in range(len(h) - 3)]
    return len(set(grams)) / len(grams)


def _assert_no_raw_pinyin(obj, path: str = "root") -> None:
    if isinstance(obj, str):
        for m in RAW_PINYIN_RE.finditer(obj):
            inner = m.group(1)
            # Only flag true Pinyin diacritics (macron/caron/umlaut never appear in Vietnamese)
            if re.search(r"[āǎēěīǐōǒūǔǖǘǚǜü]", inner):
                raise ValueError(f"Raw Pinyin leak outside {{py:...}} at {path}: {m.group(0)}")
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            _assert_no_raw_pinyin(item, f"{path}[{idx}]")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            _assert_no_raw_pinyin(v, f"{path}.{k}")


def _remap_abc_explanation(exp: str, mapping: dict[str, str]) -> str:
    """Remap standalone sentence labels A/B/C in Vietnamese explanation using placeholder pass."""
    if mapping == {"A": "A", "B": "B", "C": "C"}:
        return exp
    # Two-pass substitution prevents chaining collisions (e.g. A->B then B->C)
    token_map = {"A": "__LBL_A__", "B": "__LBL_B__", "C": "__LBL_C__"}
    rev_map = {token_map[old]: new for old, new in mapping.items()}

    def _sub_pass1(match: re.Match[str]) -> str:
        return token_map[match.group(1)]

    # Match standalone A/B/C (including inside 3-letter orders like BAC or A-B-C)
    # First handle 3-letter answer strings like "BAC" -> mapped sequence
    def _sub_triple(match: re.Match[str]) -> str:
        s = match.group(0)
        return "".join(token_map[ch] for ch in s)

    out = re.sub(r"(?<![A-Za-zÀ-ỹ])[ABC]{3}(?![A-Za-zÀ-ỹ])", _sub_triple, exp)
    out = re.sub(r"(?<![A-Za-zÀ-ỹ])([ABC])(?![A-Za-zÀ-ỹ])", _sub_pass1, out)
    for tok, new_lbl in rev_map.items():
        out = out.replace(tok, new_lbl)
    return out


def build_hsk4_order_corpus() -> dict:
    raw = HSK4_ORDER_A + HSK4_ORDER_B
    items = []
    seen_ids = set()
    seen_sigs = set()
    perm_counts: Counter[str] = Counter()

    for idx, row in enumerate(raw):
        item_id, topic, s_a, s_b, s_c, orig_ans, exp_vi = row
        assert item_id not in seen_ids, f"Duplicate HSK4 id: {item_id}"
        assert sorted(orig_ans) == ["A", "B", "C"], f"Invalid answer {orig_ans} in {item_id}"
        old_sents = {"A": s_a.strip(), "B": s_b.strip(), "C": s_c.strip()}
        logical_seq = [old_sents[ch] for ch in orig_ans]
        sig = "|".join(logical_seq)
        assert sig not in seen_sigs, f"Duplicate HSK4 item content: {item_id}"
        seen_ids.add(item_id)
        seen_sigs.add(sig)

        target_ans = PERMS_6[idx % 6]
        old_to_new = {orig_ans[i]: target_ans[i] for i in range(3)}
        new_sents = {old_to_new[k]: v for k, v in old_sents.items()}
        # Double-check logical sequence is preserved identically
        assert [new_sents[ch] for ch in target_ans] == logical_seq
        new_exp = _remap_abc_explanation(exp_vi.strip(), old_to_new)
        perm_counts[target_ans] += 1

        items.append(
            {
                "id": item_id,
                "topic": topic.strip(),
                "sentences": {"A": new_sents["A"], "B": new_sents["B"], "C": new_sents["C"]},
                "answer": target_ans,
                "explanation_vi": new_exp,
            }
        )

    assert len(items) >= 120, f"HSK4 order count too low: {len(items)}"
    for p in PERMS_6:
        assert perm_counts[p] >= 20, f"HSK4 permutation {p} unbalanced: {perm_counts}"

    corpus = {
        "schema_version": "4.0.0",
        "level": 4,
        "section": "reading_order_abc",
        "count": len(items),
        "permutation_distribution": dict(sorted(perm_counts.items())),
        "items": items,
    }
    _assert_no_raw_pinyin(corpus, "hsk4_order")
    return corpus


def build_hsk5_corpus() -> dict:
    cloze_raw = HSK5_CLOZE_A + HSK5_CLOZE_B
    gist_raw = HSK5_GIST_A + HSK5_GIST_B
    read_raw = HSK5_READ_A + HSK5_READ_B + HSK5_READ_C
    write80_raw = HSK5_WRITE80
    order_raw = HSK5_WRITE_ORDER

    # Validate & normalize Cloze
    cloze_ids = set()
    cloze_list = []
    for item in cloze_raw:
        cid = item["id"]
        assert cid not in cloze_ids, f"Duplicate HSK5 cloze id: {cid}"
        cloze_ids.add(cid)
        assert 3 <= len(item["blanks"]) <= 4, f"HSK5 cloze blanks count invalid: {cid}"
        for b in item["blanks"]:
            opts = b["options"]
            assert len(opts) == 4 and len(set(opts)) == 4, f"HSK5 cloze opts invalid: {cid}"
            assert b["answer"] in opts, f"HSK5 cloze answer missing: {cid}"
            assert f"（{b['idx']}）" in item["text"], f"Missing blank marker in {cid}"
        cloze_list.append(item)
    assert len(cloze_list) >= 40

    # Validate & normalize Gist
    gist_ids = set()
    gist_list = []
    for row in gist_raw:
        gid, topic, passage, options, ans_idx, exp_vi = row
        assert gid not in gist_ids, f"Duplicate HSK5 gist id: {gid}"
        gist_ids.add(gid)
        assert len(options) == 4 and len(set(options)) == 4, f"HSK5 gist opts invalid: {gid}"
        assert 0 <= ans_idx < 4, f"HSK5 gist answer_idx invalid: {gid}"
        gist_list.append(
            {
                "id": gid,
                "topic": topic.strip(),
                "passage": passage.strip(),
                "options": [o.strip() for o in options],
                "answer": options[ans_idx].strip(),
                "explanation_vi": exp_vi.strip(),
            }
        )
    assert len(gist_list) >= 60

    # Validate & normalize Deep Reading
    read_ids = set()
    read_list = []
    for item in read_raw:
        rid = item["id"]
        assert rid not in read_ids, f"Duplicate HSK5 read id: {rid}"
        read_ids.add(rid)
        plen = len(item["passage"])
        assert 220 <= plen <= 380, f"HSK5 read passage length {plen} out of [220,380]: {rid}"
        assert len(item["questions"]) == 4, f"HSK5 read needs 4 Qs: {rid}"
        for q in item["questions"]:
            opts = q["options"]
            assert len(opts) == 4 and len(set(opts)) == 4, f"HSK5 read opts invalid: {rid}"
            assert q["answer"] in opts, f"HSK5 read answer missing: {rid}"
        read_list.append(item)
    assert len(read_list) >= 50

    # Validate & normalize Writing 80
    w80_ids = set()
    mode_counts: Counter[str] = Counter()
    w80_list = []
    for item in write80_raw:
        wid = item["id"]
        assert wid not in w80_ids, f"Duplicate HSK5 write80 id: {wid}"
        w80_ids.add(wid)
        mode_counts[item["mode"]] += 1
        hz = _hanzi_count(item["sample_essay"])
        assert 70 <= hz <= 110, f"HSK5 write80 sample_essay hanzi {hz} outside [70,110]: {wid}"
        if item["mode"] == "keywords_5":
            assert len(item.get("keywords_5", [])) == 5
            for kw in item["keywords_5"]:
                assert kw in item["sample_essay"], f"Missing kw {kw} in {wid}"
        for rp in item["rubric_points"]:
            assert any(k in item["sample_essay"] for k in rp["must_any_cn"]), f"Missed rubric in {wid}"
        w80_list.append(item)
    assert len(w80_list) >= 50
    assert mode_counts["keywords_5"] >= 25 and mode_counts["topic_prompt"] >= 25

    # Validate & normalize Writing Part 1 (sentence ordering)
    wo_ids = set()
    wo_list = []
    for row in order_raw:
        woid, tokens, grammar_vi, exp_vi = row
        assert woid not in wo_ids, f"Duplicate HSK5 write_order id: {woid}"
        wo_ids.add(woid)
        assert 4 <= len(tokens) <= 7, f"HSK5 write_order token count invalid: {woid}"
        answer_cn = "".join(tokens) + "。"
        wo_list.append(
            {
                "id": woid,
                "tokens": list(tokens),
                "answer_cn": answer_cn,
                "grammar_point_vi": grammar_vi.strip(),
                "explanation_vi": exp_vi.strip(),
            }
        )
    assert len(wo_list) >= 80

    corpus = {
        "schema_version": "4.0.0",
        "level": 5,
        "counts": {
            "cloze": len(cloze_list),
            "gist": len(gist_list),
            "deep_reading": len(read_list),
            "writing_80": len(w80_list),
            "writing_order": len(wo_list),
        },
        "cloze": cloze_list,
        "gist": gist_list,
        "deep_reading": read_list,
        "writing_80": w80_list,
        "writing_order": wo_list,
    }
    _assert_no_raw_pinyin(corpus, "hsk5")
    return corpus


def build_hsk6_corpus() -> dict:
    # 1. Bingju faulty
    bjf_ids = set()
    bjf_sents = set()
    fam_counts: Counter[str] = Counter()
    bjf_list = []
    for row in HSK6_BINGJU_FAULTY:
        bid, fam, sent, corr, exp_vi = row
        assert bid not in bjf_ids, f"Duplicate BJF id: {bid}"
        assert fam in BINGJU_FAMILIES, f"Unknown family {fam} in {bid}"
        assert sent not in bjf_sents, f"Duplicate BJF sentence: {bid}"
        assert sent.strip() != corr.strip(), f"Correction equals faulty sentence: {bid}"
        bjf_ids.add(bid)
        bjf_sents.add(sent)
        fam_counts[fam] += 1
        bjf_list.append(
            {
                "id": bid,
                "family": fam,
                "sentence": sent.strip(),
                "correction": corr.strip(),
                "explanation_vi": exp_vi.strip(),
            }
        )
    assert len(bjf_list) >= 120
    for fam in BINGJU_FAMILIES:
        assert fam_counts[fam] >= 15, f"Family {fam} has only {fam_counts[fam]} (<15)"

    # 2. Bingju clean
    bjc_set = set()
    bjc_list = []
    for idx, sent in enumerate(HSK6_BINGJU_CLEAN, 1):
        s = sent.strip()
        assert s not in bjc_set, f"Duplicate clean sentence at {idx}"
        assert s not in bjf_sents, f"Clean sentence overlaps faulty at {idx}"
        assert s.endswith(("。", "！", "？")), f"Clean sentence lacks terminal punctuation: {s}"
        bjc_set.add(s)
        bjc_list.append(s)
    assert len(bjc_list) >= 160

    # 3. Phrase cloze
    cp_raw = HSK6_CLOZE_A + HSK6_CLOZE_B
    cp_ids = set()
    cp_list = []
    for item in cp_raw:
        cid = item["id"]
        assert cid not in cp_ids, f"Duplicate HSK6 cloze id: {cid}"
        cp_ids.add(cid)
        assert 3 <= len(item["blanks"]) <= 5, f"HSK6 cloze blanks count invalid: {cid}"
        for b in item["blanks"]:
            opts = b["options"]
            assert len(opts) == 4 and len(set(opts)) == 4, f"HSK6 cloze opts invalid: {cid}"
            assert b["answer"] in opts, f"HSK6 cloze answer missing: {cid}"
            assert f"（{b['idx']}）" in item["text"], f"Missing marker in {cid}"
        cp_list.append(item)
    assert len(cp_list) >= 40

    # 4. Gap sentences (5-gap A-E)
    gap_raw = HSK6_GAP_A + HSK6_GAP_B
    gap_ids = set()
    gap_list = []
    for item in gap_raw:
        gid = item["id"]
        assert gid not in gap_ids, f"Duplicate HSK6 gap id: {gid}"
        gap_ids.add(gid)
        assert set(item["pool"].keys()) == {"A", "B", "C", "D", "E"}, f"Invalid pool keys: {gid}"
        assert len(set(item["pool"].values())) == 5, f"Duplicate pool sentences: {gid}"
        assert sorted(item["answers"]) == ["A", "B", "C", "D", "E"], f"Invalid answers: {gid}"
        assert len(item["explanations_vi"]) == 5, f"Need 5 explanations: {gid}"
        for n in range(1, 6):
            assert f"（{n}）" in item["passage"], f"Missing gap ({n}) in {gid}"
        gap_list.append(item)
    assert len(gap_list) >= 40

    # 5. Deep reading long passages
    lr_raw = HSK6_READ_A + HSK6_READ_B + HSK6_READ_C + HSK6_READ_D
    lr_ids = set()
    lr_list = []
    for item in lr_raw:
        rid = item["id"]
        assert rid not in lr_ids, f"Duplicate HSK6 read id: {rid}"
        lr_ids.add(rid)
        hz = _hanzi_count(item["passage"])
        tot = len(item["passage"])
        assert 400 <= hz <= 550 and 400 <= tot <= 550, f"HSK6 read length hz={hz} tot={tot} out of [400,550]: {rid}"
        assert len(item["questions"]) == 4, f"HSK6 read needs 4 Qs: {rid}"
        for q in item["questions"]:
            opts = q["options"]
            assert len(opts) == 4 and len(set(opts)) == 4, f"HSK6 read opts invalid: {rid}"
            assert q["answer"] in opts, f"HSK6 read answer missing: {rid}"
        lr_list.append(item)
    assert len(lr_list) >= 50

    # 6. Suoxie summary essays
    sx_raw = HSK6_SUOXIE_1 + HSK6_SUOXIE_2 + HSK6_SUOXIE_3 + HSK6_SUOXIE_4 + HSK6_SUOXIE_5
    sx_ids = set()
    sx_list = []
    for item in sx_raw:
        sid = item["id"]
        assert sid not in sx_ids, f"Duplicate Suoxie id: {sid}"
        sx_ids.add(sid)
        src_tot = len(item["source_text"])
        assert 750 <= src_tot <= 950, f"Suoxie source_text len {src_tot} outside [750,950]: {sid}"
        sum_hz = _hanzi_count(item["sample_summary"])
        assert 320 <= sum_hz <= 430, f"Suoxie sample_summary hanzi {sum_hz} outside [320,430]: {sid}"
        kps = item["key_points"]
        assert 6 <= len(kps) <= 8, f"Suoxie key_points len {len(kps)} outside [6,8]: {sid}"
        for kp in kps:
            assert any(kw in item["sample_summary"] for kw in kp["must_any_cn"]), (
                f"Suoxie {sid} sample_summary missed kp {kp['id']}"
            )
        c8 = _copy8_ratio(item["source_text"], item["sample_summary"])
        u4 = _unique4_ratio(item["sample_summary"])
        assert c8 <= 0.35, f"Suoxie {sid} copy8Ratio too high: {c8:.3f}"
        assert u4 >= 0.90, f"Suoxie {sid} unique4GramRatio too low: {u4:.3f}"
        sx_list.append(item)
    assert len(sx_list) >= 50

    corpus = {
        "schema_version": "4.0.0",
        "level": 6,
        "counts": {
            "bingju_faulty": len(bjf_list),
            "bingju_clean": len(bjc_list),
            "cloze_phrases": len(cp_list),
            "gap_sentences": len(gap_list),
            "long_passages": len(lr_list),
            "suoxie_essays": len(sx_list),
        },
        "bingju_family_distribution": dict(sorted(fam_counts.items())),
        "bingju_faulty": bjf_list,
        "bingju_clean": bjc_list,
        "cloze_phrases": cp_list,
        "gap_sentences": gap_list,
        "long_passages": lr_list,
        "suoxie_essays": sx_list,
    }
    _assert_no_raw_pinyin(corpus, "hsk6")
    return corpus


def _write_json(path: Path, payload: dict) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return path.stat().st_size


def main() -> int:
    EXAMS_DIR.mkdir(parents=True, exist_ok=True)

    c4 = build_hsk4_order_corpus()
    s4 = _write_json(EXAMS_DIR / "hsk4_order_corpus.json", c4)

    c5 = build_hsk5_corpus()
    s5 = _write_json(EXAMS_DIR / "hsk5_corpus.json", c5)

    c6 = build_hsk6_corpus()
    s6 = _write_json(EXAMS_DIR / "hsk6_corpus.json", c6)

    print(
        f"[OK] hsk4_order_corpus.json: {s4/1024:.1f} KB "
        f"(count={c4['count']}, perms={c4['permutation_distribution']})"
    )
    print(f"[OK] hsk5_corpus.json:       {s5/1024:.1f} KB (counts={c5['counts']})")
    print(
        f"[OK] hsk6_corpus.json:       {s6/1024:.1f} KB "
        f"(counts={c6['counts']}, families={c6['bingju_family_distribution']})"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
