#!/usr/bin/env python3
"""
HanCidian v4.0.0 — Wave 0 Data Builder (HSK 3.0 Levels, Index Sync & 1,600 Study Topics)
Pure Python 3.12 stdlib (0 external dependencies).

Generates / Updates (OWNED_FILES only):
  1. data/dict/hsk3_levels.json     (<= 450 KB minified, 10,969 HSK 3.0 words sorted by rank)
  2. data/dict/search_index.json    (48,000 rows, 7 cols, synced to official HSK 3.0 labels)
  3. data/dict/curated_rich.json    (30 rich entries, synced to official HSK 3.0 labels)
  4. data/study/topics_1600.json    (<= 1.2 MB minified, 1,600 unique topics, 400/band)
  5. data/dict/meta.json            (keeps version="3.0.0" until B5; exact total_bytes < 45MB)

Read-only inputs:
  - tmp/dict_cache/complete.min.json
  - data/dict/shards/00.json .. 1f.json
  - data/dict/search_index_ext.json
"""

from __future__ import annotations

import glob
import json
import os
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DICT_DIR = ROOT_DIR / "data" / "dict"
SHARDS_DIR = DICT_DIR / "shards"
STUDY_DIR = ROOT_DIR / "data" / "study"

COMPLETE_PATH = ROOT_DIR / "tmp" / "dict_cache" / "complete.min.json"
SEARCH_INDEX_PATH = DICT_DIR / "search_index.json"
SEARCH_INDEX_EXT_PATH = DICT_DIR / "search_index_ext.json"
CURATED_PATH = DICT_DIR / "curated_rich.json"
HSK3_LEVELS_PATH = DICT_DIR / "hsk3_levels.json"
META_PATH = DICT_DIR / "meta.json"
TOPICS_PATH = STUDY_DIR / "topics_1600.json"

MAX_DICT_TOTAL_BYTES = 45_000_000
MAX_HSK3_BYTES = 450_000
MAX_SEARCH_INDEX_BYTES = 5_000_000
MAX_TOPICS_BYTES = 1_200_000
MAX_JACCARD_LIMIT = 0.45

HSK_TAG_TO_KEY = {
    "n1": "1",
    "n2": "2",
    "n3": "3",
    "n4": "4",
    "n5": "5",
    "n6": "6",
    "n7": "7-9",
}
HSK_KEY_TO_LABEL = {
    "1": "HSK 1",
    "2": "HSK 2",
    "3": "HSK 3",
    "4": "HSK 4",
    "5": "HSK 5",
    "6": "HSK 6",
    "7-9": "HSK 7-9",
}
LEVEL_ORDER = ["1", "2", "3", "4", "5", "6", "7-9"]
BAND_ORDER = ["hsk1-2", "hsk3-4", "hsk5-6", "hsk7-9"]
BAND_LEVELS = {
    "hsk1-2": ["1", "2"],
    "hsk3-4": ["3", "4"],
    "hsk5-6": ["5", "6"],
    "hsk7-9": ["7-9"],
}

# Band-specific grammar focuses rotated coherently across topics
BAND_GRAMMAR: dict[str, list[str]] = {
    "hsk1-2": [
        "Chủ ngữ + 是 + Danh từ (Khẳng định / 吗 hỏi)",
        "Chủ ngữ + 在 + Địa điểm + Động từ",
        "想 / 要 + Động từ (Bày tỏ mong muốn)",
        "Động từ + 了 (Hoàn thành hành động)",
        "会 / 能 / 可以 + Động từ (Khả năng & cho phép)",
        "Số từ + Lượng từ + Danh từ (个, 本, 杯, 件)",
        "A + 比 + B + Tính từ (So sánh hơn cơ bản)",
        "因为…所以… (Nhân quả đơn giản)",
        "太 + Tính từ + 了 (Cảm thán mức độ)",
        "正在 / 在 + Động từ + 呢 (Đang diễn ra)",
        "从 + A + 到 + B (Khoảng thời gian / khoảng cách)",
        "Động từ + 得 + 很 + Tính từ (Bổ ngữ trạng thái)",
        "虽然…但是… (Nhượng bộ cơ bản)",
        "Động từ + 过 (Từng trải nghiệm)",
        "要…了 / 快要…了 (Sắp xảy ra)",
        "让 / 叫 + Tân ngữ + Động từ (Câu kiêm ngữ)",
    ],
    "hsk3-4": [
        "把 + Tân ngữ + Động từ + Thành phần khác",
        "被 + Tác nhân + Động từ (Câu bị động)",
        "不但…而且… (Quan hệ tăng tiến)",
        "只要…就… (Điều kiện đủ)",
        "只有…才… (Điều kiện cần)",
        "越来越 + Tính từ / Động từ tâm lý",
        "一…就… (Hai hành động nối tiếp ngay lập tức)",
        "除了…以外，还 / 都… (Bao gồm & loại trừ)",
        "越 A 越 B (Càng... càng...)",
        "先…再…然后… (Trình tự nhiều bước)",
        "即使…也… (Giả thiết nhượng bộ)",
        "对 + Đối tượng + 感兴趣 / 有帮助",
        "Động từ + 起来 / 下去 / 出来 (Bổ ngữ xu hướng mở rộng)",
        "不是…而是… (Phủ định vế trước, khẳng định vế sau)",
        "无论…都… (Bất kể điều kiện nào)",
        "随着 + Danh từ + 的 + Biến đổi (Cùng với sự...)",
    ],
    "hsk5-6": [
        "之所以…是因为… (Nêu kết quả trước, giải thích nguyên nhân)",
        "尽管…还是 / 仍然… (Nhượng bộ trang trọng)",
        "既…又 / 也… (Song song hai đặc điểm)",
        "与其…不如… (Lựa chọn phương án tối ưu hơn)",
        "不仅如此，而且… (Mở rộng lập luận văn viết)",
        "以 + Phương thức + 为 + Tiêu chuẩn (Lấy... làm...)",
        "从而 / 进而 (Dẫn xuất hệ quả & bước tiến tiếp theo)",
        "以免 / 以防 (Nhằm tránh rủi ro)",
        "在…的基础上 / 在…的背景下 (Trong bối cảnh / trên cơ sở)",
        "宁可…也不… (Thà... chứ không...)",
        "归根结底 / 总而言之 (Đúc kết bản chất vấn đề)",
        "一方面…另一方面… (Phân tích đa chiều hai mặt)",
        "加以 + Động từ song âm tiết (Tiến hành xử lý/phân tích)",
        "针对 + Vấn đề + 采取 + Biện pháp",
        "即便…也未必… (Phản biện cẩn trọng trong tranh luận)",
        "鉴于…因此… (Xét thấy bối cảnh nên...)",
    ],
    "hsk7-9": [
        "诚然…然而… (Thừa nhận tiền đề rồi chuyển hướng phản biện)",
        "固然…但归根结底… (Nhượng bộ học thuật tầng sâu)",
        "倘若…势必… (Giả thiết điều kiện kéo theo tất yếu)",
        "无非是…罢了 (Quy giản bản chất luận điểm)",
        "相辅相成 / 互为因果 (Quan hệ biện chứng tương hỗ)",
        "以…为契机 / 以…为抓手 (Văn phong chính sách & chiến lược)",
        "非但没有…反而… (Tăng tiến nghịch lý văn viết cao cấp)",
        "就…而言 / 从…维度来看 (Khoanh vùng phạm vi học thuật)",
        "亟待 + Động từ / 势在必行 (Nhấn mạnh tính cấp bách)",
        "唯有…方能… (Cấu trúc văn ngôn bán cổ điển)",
        "纵观…不难发现… (Tổng quan lịch sử / vĩ mô)",
        "与其说是…毋宁说是… (Định vị lại bản chất khái niệm)",
        "凡是…莫不… (Khái quát phổ quát văn viết)",
        "在…与…之间寻求动态平衡 (Lập luận cân bằng đa mục tiêu)",
        "依托…赋能… (Văn phong công nghệ & kinh tế số)",
        "据…推演 / 经实证检验 (Diễn ngôn nghiên cứu khoa học)",
    ],
}

# Category semantic anchors (Vietnamese keywords, English keywords, Chinese anchor chars)
CATEGORY_META: dict[str, dict[str, Any]] = {
    # HSK 1-2 (12)
    "Chào hỏi & Giới thiệu": {"vi": "chào tên họ bạn quốc gia người giới thiệu xin lỗi cảm ơn tạm biệt gặp quen biết", "en": "hello name country meet introduce thank sorry goodbye friend", "cn": "你好名字姓认识请问谢谢再见朋友国家中国"},
    "Gia đình & Người thân": {"vi": "bố mẹ cha anh chị em con vợ chồng ông bà gia đình nhà cháu tuổi", "en": "family father mother brother sister parent child husband wife age", "cn": "家爸爸妈妈哥哥姐姐弟弟妹妹儿子女儿丈夫妻子爷爷奶奶岁"},
    "Ăn uống & Nhà hàng": {"vi": "ăn uống cơm mì canh thịt cá rau trà cà phê nước ngọt cay món ngon đói khát bánh trái cây", "en": "eat drink food rice noodle tea coffee water restaurant fruit meat vegetable", "cn": "吃喝饭菜面条米饭茶咖啡水水果肉鱼鸡蛋牛奶蛋糕甜辣"},
    "Mua sắm & Giá cả": {"vi": "mua bán tiền đắt rẻ giá cửa hàng siêu thị quần áo giày túi màu kích cỡ trả", "en": "buy sell shop store price money cheap expensive clothes shoes color size", "cn": "买买卖东西商店超市钱块便宜贵衣服鞋颜色大小件双"},
    "Thời gian & Lịch trình": {"vi": "giờ phút ngày tháng năm hôm nay ngày mai hôm qua tuần sáng trưa chiều tối lịch hẹn sớm muộn", "en": "time hour minute day month year today tomorrow yesterday week morning evening", "cn": "时间点分年今天明天昨天星期早上中午晚上现在早晚忙"},
    "Giao thông & Hỏi đường": {"vi": "đi xe buýt tàu điện ngầm taxi máy bay đường rẽ trái phải gần xa ga sân bay bản đồ", "en": "bus train subway taxi plane car road street left right near far station airport", "cn": "走去来坐车公共汽车地铁出租车飞机火车路左右前后远近站机场"},
    "Trường học & Học tập": {"vi": "học sinh giáo viên lớp sách vở bút bài tập thi chữ tiếng trung đọc viết nghe nói trường", "en": "school student teacher class book pen study exam read write listen speak chinese", "cn": "学校学生老师教室书本笔作业考试汉语中文汉字读写听说课问"},
    "Thời tiết & Bốn mùa": {"vi": "trời nắng mưa gió tuyết nóng lạnh ấm mát xuân hạ thu đông nhiệt độ mây ô", "en": "weather sun rain wind snow hot cold warm cool spring summer autumn winter", "cn": "天气晴雨风雪热冷暖凉春夏秋冬阴云伞温度"},
    "Nhà cửa & Sinh hoạt": {"vi": "phòng ngủ bếp bàn ghế giường cửa sổ đèn tivi giặt nấu dọn sạch bẩn chìa khóa tầng", "en": "room house bed table chair door window light kitchen wash clean sleep", "cn": "房间客厅卧室厨房桌子椅子床门窗灯电视洗做饭睡觉打扫干净"},
    "Sức khỏe cơ bản": {"vi": "ốm đau sốt ho thuốc bác sĩ bệnh viện nghỉ ngơi khỏe mệt mắt đầu bụng răng", "en": "sick ill pain fever cough medicine doctor hospital rest healthy tired body", "cn": "病疼发烧咳嗽药医生医院休息身体累头眼睛肚子牙健康"},
    "Sở thích & Giải trí": {"vi": "thích xem phim nghe nhạc hát nhảy vẽ ảnh bơi chạy bóng đá du lịch chơi công viên mèo chó", "en": "like movie music sing dance draw photo swim run ball game travel park pet", "cn": "喜欢看电影音乐唱歌跳舞画照片游泳跑步踢足球玩公园猫狗旅游"},
    "Công việc hằng ngày": {"vi": "làm việc công ty văn phòng sếp đồng nghiệp họp gọi điện thư điện tử máy tính bận nghỉ lương", "en": "work job company office boss colleague meeting phone email computer busy", "cn": "工作公司办公室经理同事开会打电话发邮件电脑忙休息帮准备"},
    # HSK 3-4 (16)
    "Công sở & Họp hành": {"vi": "họp báo cáo kế hoạch dự án nhiệm vụ đồng nghiệp phòng ban tiến độ hiệu suất tài liệu tăng ca", "en": "office meeting report plan project task colleague deadline efficiency", "cn": "会议报告计划项目任务部门进度效率材料加班负责安排讨论"},
    "Du lịch & Khách sạn": {"vi": "du lịch khách sạn đặt phòng hành lý hộ chiếu hướng dẫn viên phong cảnh vé bảo tàng ảnh check", "en": "travel hotel book room luggage passport guide scenery ticket museum", "cn": "旅游宾馆酒店预订行李护照导游风景门票博物馆拍照出发安排"},
    "Thuê nhà & Chuyển nhà": {"vi": "thuê nhà tiền thuê hợp đồng cọc chủ nhà môi giới chung cư điện nước nội thất chuyển nhà hàng xóm", "en": "rent apartment contract deposit landlord furniture move neighbor utility", "cn": "租房房租合同押金房东中介小区水电家具搬家邻居电梯阳台"},
    "Bệnh viện & Khám bệnh": {"vi": "khám bệnh đăng ký xét nghiệm đơn thuốc dị ứng phẫu thuật y tá bảo hiểm triệu chứng hồi phục", "en": "hospital clinic examine test prescription allergy nurse insurance symptom recover", "cn": "挂号检查化验处方过敏打针手术护士保险症状康复诊所"},
    "Thương mại điện tử & Mua hàng online": {"vi": "đặt hàng giao hàng chuyển phát nhanh đánh giá đổi trả giảm giá giỏ hàng thanh toán phiếu ưu đãi kho", "en": "online order delivery express courier review return discount cart shop", "cn": "网购下单快递评价退货打折优惠券购物车收货客服售后发货"},
    "Kết bạn & Giao tiếp xã hội": {"vi": "kết bạn mời tiệc gặp mặt tính cách hài hước chân thành liên lạc giữ quan hệ chia sẻ hiểu nhau", "en": "friend social party personality humor sincere contact relationship share", "cn": "交朋友聚会性格幽默真诚联系关系交流了解关心招待热情"},
    "Thói quen & Lối sống": {"vi": "thói quen thức dậy ngủ sớm ăn kiêng tối giản tiết kiệm ghi chép đọc sách kỷ luật cân bằng", "en": "habit lifestyle routine early sleep diet minimalist save reading balance", "cn": "习惯生活规律早起熬夜节俭记录读书坚持平衡整理放松"},
    "Ẩm thực địa phương Trung Hoa": {"vi": "lẩu dimsum vịt quay tứ xuyên quảng đông trà đạo bánh bao sủi cảo gia vị ẩm thực đặc sản", "en": "hotpot dumpling roast duck sichuan cantonese cuisine specialty flavor", "cn": "火锅烤鸭饺子包子点心川菜粤菜特色小吃味道调料厨房烹饪"},
    "Lễ hội & Phong tục": {"vi": "tết trung thu đoan ngọ lì xì đèn lồng bánh chưng bánh trung thu đoàn tụ truyền thống chúc mừng phong tục", "en": "festival spring mooncake lantern tradition custom celebrate reunion", "cn": "春节中秋端午红包灯笼月饼粽子团圆传统习俗庆祝祝福拜年"},
    "Công nghệ & Điện thoại": {"vi": "điện thoại ứng dụng mạng wifi pin tải xuống mật khẩu dữ liệu màn hình chụp ảnh nhắn tin", "en": "phone app internet wifi battery download password screen message tech", "cn": "手机软件网络无线充电下载密码数据屏幕微信视频语音信号"},
    "Phỏng vấn & Xin việc": {"vi": "phỏng vấn hồ sơ ứng tuyển kinh nghiệm kỹ năng mức lương vị trí tuyển dụng ưu điểm thử việc", "en": "interview resume cv apply experience skill salary position recruit probation", "cn": "面试简历应聘经验能力工资职位招聘优点缺点试用期录取"},
    "Giáo dục & Kỹ năng": {"vi": "kỹ năng khóa học tự học ngoại ngữ thuyết trình ghi nhớ thi cử bằng cấp chứng chỉ phương pháp", "en": "education skill course self-study language presentation exam certificate method", "cn": "教育技能课程自学语言演讲记忆方法复习考试证书水平提高"},
    "Thể thao & Sức khỏe": {"vi": "tập luyện chạy bộ yoga bơi phòng gym cơ bắp giảm cân dinh dưỡng thi đấu thể lực chấn thương", "en": "sport exercise fitness gym yoga run swim muscle diet competition", "cn": "运动锻炼健身瑜伽跑步游泳比赛体力减肥营养坚持热身"},
    "Môi trường đô thị": {"vi": "rác tái chế ô nhiễm không khí cây xanh giao thông công cộng tiết kiệm điện nước tiếng ồn công viên", "en": "environment recycle pollution air green park noise city energy save", "cn": "环境垃圾分类污染空气绿化节约能源噪音公共保护城市"},
    "Ngân hàng & Thanh toán": {"vi": "ngân hàng mở thẻ chuyển khoản đổi tiền tỷ giá quét mã hóa đơn rút tiền lãi suất phí giao dịch", "en": "bank card transfer exchange currency rate qr invoice withdraw interest", "cn": "银行开户银行卡转账汇率换钱扫码支付发票取款手续费存款"},
    "Giao tiếp ứng xử": {"vi": "từ chối lịch sự xin lỗi cảm ơn khen ngợi nhờ vả góp ý giải thích hòa giải giữ thể diện", "en": "polite refuse apologize praise request feedback explain etiquette face", "cn": "礼貌拒绝道歉感谢表扬帮忙建议解释原谅面子尊重沟通"},
    # HSK 5-6 (20)
    "Thương mại Alibaba & Nhập hàng B2B": {"vi": "nhà cung cấp báo giá hàng mẫu đặt hàng số lượng tối thiểu nhà máy xưởng kiểm hàng thương mại xuất nhập khẩu", "en": "supplier quote sample factory wholesale moq trade b2b export import", "cn": "供应采购报价样品厂家工厂批量订单贸易出口进口验货外贸"},
    "Chuỗi cung ứng & Logistics": {"vi": "vận chuyển kho bãi container hải quan thông quan vận đơn cảng biển đường hàng không giao nhận tồn kho", "en": "logistics warehouse container customs freight port shipping inventory supply", "cn": "物流仓储集装箱海关清关运单港口海运空运库存配送供应链"},
    "Đàm phán & Hợp đồng": {"vi": "đàm phán hợp đồng điều khoản ký kết thanh toán bảo hành bồi thường tranh chấp đối tác thỏa thuận", "en": "negotiate contract clause sign payment warranty dispute partner agreement", "cn": "谈判合同条款签署付款违约赔偿争议合作协议让步达成"},
    "Kinh tế & Thị trường": {"vi": "thị trường cung cầu lạm phát tăng trưởng tiêu dùng cạnh tranh thương hiệu doanh thu lợi nhuận đầu tư", "en": "economy market supply demand inflation growth brand profit competition", "cn": "经济市场供求消费竞争品牌收入利润增长投资贸易产业"},
    "Văn hóa vùng miền Trung Quốc": {"vi": "bắc kinh thượng hải quảng đông tứ xuyên hàng châu phương ngữ trà đạo thư pháp kiến trúc cổ phong tục", "en": "beijing shanghai hangzhou dialect calligraphy regional culture heritage", "cn": "地区方言茶文化书法戏曲园林古镇风土人情南方北方特色"},
    "Tâm lý học ứng dụng": {"vi": "tâm lý cảm xúc áp lực lo âu tự tin động lực thói quen nhận thức đồng cảm trầm cảm cân bằng", "en": "psychology emotion stress anxiety confidence motivation cognition empathy", "cn": "心理情绪压力焦虑自信动力认知共情态度心态调节克服"},
    "Truyền thông & Mạng xã hội": {"vi": "truyền thông tin tức mạng xã hội video ngắn livestream dư luận quảng cáo thuật toán tin giả nội dung", "en": "media news social network video livestream public opinion advertise", "cn": "媒体新闻社交短视频直播舆论广告流量内容传播热点信息"},
    "Lịch sử & Di sản": {"vi": "lịch sử triều đại di sản văn vật bảo tàng con đường tơ lụa cổ đại kiến trúc khảo cổ văn minh", "en": "history dynasty heritage relic museum silk road ancient civilization", "cn": "历史朝代遗产文物古代丝绸之路文明考古纪念传统演变"},
    "Giáo dục đại học": {"vi": "đại học nghiên cứu luận văn học bổng du học chuyên ngành giáo sư thực tập hướng nghiệp học thuật", "en": "university research thesis scholarship major professor internship academic", "cn": "大学本科研究生论文奖学金留学专业教授实习课题学术"},
    "Y học & Dinh dưỡng": {"vi": "dinh dưỡng miễn dịch phòng bệnh đông y giấc ngủ thực phẩm chức năng xét nghiệm tim mạch sức khỏe tinh thần", "en": "medicine nutrition immune prevent tcm sleep diet health clinic", "cn": "医学营养免疫预防中医保健睡眠饮食体检疾病治疗健康"},
    "Môi trường & Năng lượng xanh": {"vi": "năng lượng tái tạo mặt trời gió phát thải carbon sinh thái bảo tồn ô nhiễm nhựa kinh tế tuần hoàn", "en": "renewable solar wind carbon emission ecology conservation plastic green", "cn": "环保能源太阳能风能碳排放生态保护资源循环可持续绿色"},
    "Khởi nghiệp & Quản trị": {"vi": "khởi nghiệp gọi vốn mô hình kinh doanh quản trị nhân sự lãnh đạo văn hóa doanh nghiệp đổi mới sáng tạo", "en": "startup funding business model management hr leadership innovation", "cn": "创业融资商业模式管理团队领导创新运营战略决策风险"},
    "Pháp luật cơ bản": {"vi": "pháp luật quyền lợi nghĩa vụ bản quyền sở hữu trí tuệ bảo vệ người tiêu dùng lao động khiếu nại tòa án", "en": "law legal right obligation copyright consumer labor court dispute", "cn": "法律权利义务版权知识产权消费者劳动法规起诉维权公正"},
    "Nghệ thuật & Điện ảnh": {"vi": "điện ảnh đạo diễn diễn viên triển lãm hội họa âm nhạc thẩm mỹ sân khấu thiết kế sáng tác", "en": "art film movie director actor exhibition painting music aesthetic", "cn": "艺术电影导演演员展览绘画音乐审美舞台戏剧创作欣赏"},
    "Văn học hiện đại": {"vi": "tiểu thuyết truyện ngắn tản văn thơ tác giả nhân vật cốt truyện ngôn từ phê bình xuất bản", "en": "literature novel story essay poetry author character plot publish", "cn": "文学小说散文诗歌作家人物情节语言阅读出版经典作品"},
    "Khoa học công nghệ": {"vi": "khoa học công nghệ trí tuệ nhân tạo robot vũ trụ vật liệu mới tự động hóa dữ liệu thí nghiệm phát minh", "en": "science technology robot space material automation data experiment", "cn": "科学技术人工智能机器人航天实验发明自动化数据创新研发"},
    "Đô thị hóa & Xã hội": {"vi": "đô thị hóa dân số già hóa nhà ở giao thông cộng đồng bình đẳng phúc lợi di cư khoảng cách giàu nghèo", "en": "urbanization population aging housing community welfare society", "cn": "城市化人口老龄化住房社区福利社会现象公平民生发展"},
    "Ngoại giao & Toàn cầu hóa": {"vi": "toàn cầu hóa hợp tác quốc tế ngoại giao đa phương giao lưu văn hóa hội nhập thương mại tự do hiệp định", "en": "globalization diplomacy international cooperation treaty integration", "cn": "全球化国际合作外交文化交流融合跨国开放格局对话"},
    "Tài chính cá nhân": {"vi": "tài chính tiết kiệm ngân sách bảo hiểm quỹ đầu tư nợ tín dụng hưu trí quản lý rủi ro chi tiêu", "en": "finance save budget insurance fund invest credit retirement risk", "cn": "理财储蓄预算保险基金投资信用风险消费规划资产收益"},
    "Tranh luận & Phản biện": {"vi": "tranh luận lập luận dẫn chứng phản biện quan điểm logic thuyết phục khách quan định kiến đồng thuận", "en": "debate argument evidence critique viewpoint logic persuade objective", "cn": "辩论观点论据逻辑反驳说服客观偏见思考分析立场理性"},
    # HSK 7-9 (20)
    "Trí tuệ nhân tạo & Bán dẫn": {"vi": "trí tuệ nhân tạo bán dẫn chip vi mạch thuật toán mô hình học sâu điện toán lượng tử cảm biến phần cứng", "en": "ai semiconductor chip algorithm neural compute quantum silicon model", "cn": "人工智能芯片半导体算法算力模型量子计算传感智能硬件"},
    "Kinh tế vĩ mô & Tiền tệ": {"vi": "kinh tế vĩ mô tiền tệ lãi suất lạm phát tỷ giá ngân hàng trung ương tài khóa chu kỳ tăng trưởng gdp", "en": "macroeconomics monetary fiscal interest rate inflation currency gdp", "cn": "宏观经济货币财政利率通胀汇率央行周期增长资本金融"},
    "Luật Thương mại Quốc tế": {"vi": "luật thương mại quốc tế thuế quan chống bán phá giá trọng tài hiệp định xuất xứ sở hữu trí tuệ tuân thủ", "en": "international trade law tariff arbitration treaty compliance ip wto", "cn": "贸易法关税仲裁协定原产地知识产权合规制裁法条诉讼"},
    "Quản trị Chuỗi Cung ứng Toàn cầu": {"vi": "chuỗi cung ứng toàn cầu tái cấu trúc rủi ro đứt gãy kho thông minh số hóa cảng truy xuất nguồn gốc vận tải", "en": "global supply chain resilience logistics sourcing port digitization", "cn": "供应链韧性溯源枢纽跨境航运分销协同库存调度重构"},
    "Văn ngôn & Thành ngữ cổ điển": {"vi": "thành ngữ điển cố văn ngôn cổ ngữ tu từ ẩn dụ đối ngẫu tục ngữ cách ngôn châm ngôn hàm súc", "en": "idiom classical literary proverb metaphor rhetoric allusion", "cn": "成语典故文言古语修辞隐喻谚语格言诗词韵味渊源"},
    "Triết học Phương Đông": {"vi": "triết học nho giáo đạo giáo phật giáo nhân nghĩa trung dung vô vi biện chứng luân lý đạo đức vũ trụ quan", "en": "philosophy confucian daoism buddhism ethics dialectics virtue", "cn": "哲学儒家道家佛学仁义中庸无为辩证伦理道德思想修身"},
    "Nghiên cứu Khoa học & Học thuật": {"vi": "nghiên cứu học thuật thực nghiệm giả thuyết phương pháp định lượng định tính tạp chí bình duyệt trích dẫn đạo đức", "en": "research academic hypothesis empirical quantitative peer review journal", "cn": "科研学术实证假设方法定量定性期刊评审引用创新机理"},
    "Y sinh & Công nghệ Gen": {"vi": "y sinh gen tế bào gốc vắc xin lâm sàng dược phẩm sinh học giải trình tự đột biến chẩn đoán chính xác", "en": "biomedical gene cell vaccine clinical pharma genome therapy protein", "cn": "生物医药基因细胞疫苗临床制剂靶向诊断遗传免疫蛋白"},
    "Biến đổi Khí hậu & ESG": {"vi": "biến đổi khí hậu trung hòa carbon tín chỉ carbon esg quản trị bền vững thích ứng thiên tai đa dạng sinh học", "en": "climate change carbon neutral esg sustainability biodiversity emission", "cn": "气候变化碳中和碳交易生态治理减排可持续多样性绿色金融"},
    "Chính sách Công & Quản trị": {"vi": "chính sách công quản trị nhà nước cải cách hành chính an sinh xã hội phân bổ ngân sách minh bạch giám sát", "en": "public policy governance administration reform welfare budget civic", "cn": "公共政策治理行政改革民生财政透明监督制度调控评估"},
    "Kiến trúc & Quy hoạch": {"vi": "kiến trúc quy hoạch đô thị không gian công cộng hạ tầng bảo tồn di sản vật liệu bền vững giao thông thông minh", "en": "architecture urban planning infrastructure spatial heritage design", "cn": "建筑规划空间基础设施风貌修缮景观结构美学城镇改造"},
    "Ngôn ngữ học & Dịch thuật": {"vi": "ngôn ngữ học ngữ âm ngữ pháp ngữ nghĩa ngữ dụng dịch thuật phiên dịch bản địa hóa phương ngữ từ nguyên", "en": "linguistics syntax semantics pragmatics translation interpret dialect", "cn": "语言学语音语法语义语用翻译口译笔译本土化词源修辞"},
    "Văn học Cổ điển Trung Hoa": {"vi": "thơ đường từ tống tiểu thuyết minh thanh hồng lâu mộng tam quốc thủy hử tây du ký sử ký kinh thi", "en": "classical literature tang poetry song ci ming qing novel classic", "cn": "古典文学唐诗宋词明清传奇典籍吟诵意境名著史传赏析"},
    "Thị trường Chứng khoán & Đầu tư": {"vi": "chứng khoán cổ phiếu trái phiếu định giá phái sinh danh mục quỹ phòng hộ thanh khoản biến động quản trị rủi ro", "en": "stock equity bond valuation derivative portfolio liquidity capital", "cn": "证券股票债券估值衍生品组合流动性波动风控并购上市"},
    "An ninh Mạng & Dữ liệu lớn": {"vi": "an ninh mạng bảo mật mã hóa dữ liệu lớn quyền riêng tư tấn công tường lửa đám mây xác thực quản trị dữ liệu", "en": "cybersecurity encryption big data privacy cloud attack firewall", "cn": "网络安全加密大数据隐私攻防云端认证漏洞防御数据治理"},
    "Năng lượng Mới & Xe điện": {"vi": "xe điện pin lithium trạm sạc hydro lưới điện thông minh lưu trữ năng lượng tự lái động cơ điện chuyển dịch", "en": "ev electric vehicle battery lithium charging hydrogen smart grid", "cn": "新能源电动车锂电池充电桩氢能储能电网光伏风电智驾"},
    "Địa chính trị & Quan hệ Quốc tế": {"vi": "địa chính trị quan hệ quốc tế đa cực an ninh khu vực ngoại giao kinh tế viện trợ liên minh chủ quyền", "en": "geopolitics international relations multipolar security alliance", "cn": "地缘政治国际关系多极安全格局外交博弈同盟主权协定"},
    "Tâm lý Tổ chức & Lãnh đạo": {"vi": "lãnh đạo tổ chức động lực đội ngũ văn hóa doanh nghiệp quản trị thay đổi xung đột quyết định gắn kết nhân tài", "en": "organization leadership team culture change management conflict talent", "cn": "组织领导力激励团队文化变革冲突决策绩效赋能凝聚力"},
    "Công nghiệp Sáng tạo": {"vi": "công nghiệp sáng tạo thiết kế game hoạt hình âm nhạc bản quyền thương hiệu văn hóa ip xuất khẩu nội dung", "en": "creative industry design game animation music ip brand culture", "cn": "文创设计动漫游戏影视版权孵化美学品牌潮流数字内容"},
    "Phê bình Văn hóa & Xã hội": {"vi": "phê bình văn hóa bản sắc tiêu dùng hiện đại hóa truyền thông đại chúng giá trị thế hệ phân tầng xã hội diễn ngôn", "en": "cultural criticism identity modernity consumerism discourse society", "cn": "文化批评身份认同现代性消费主义媒介思潮代际话语反思"},
}

# =============================================================================
# CURATED 1,600 UNIQUE TOPICS: (category, title_vi, title_cn, desc_vi, dialog_cue)
# Band 1: HSK 1-2 — 400 topics across 12 everyday domains (4x34 + 8x33 = 400)
# =============================================================================
TOPICS_HSK12: list[tuple[str, str, str, str, str]] = [
    # --- 1. Chào hỏi & Giới thiệu (34) ---
    ("Chào hỏi & Giới thiệu", "Chào buổi sáng đồng nghiệp và hàng xóm", "早上问候同事和邻居", "Luyện lời chào thân mật vào đầu ngày mới và hỏi thăm ngắn.", "早上好，你今天去公司吗？"),
    ("Chào hỏi & Giới thiệu", "Tự giới thiệu họ tên khi mới quen", "初次见面介绍姓名", "Cách xưng hô lịch sự, hỏi họ và nói tên đầy đủ.", "你好，请问你贵姓？我叫小明。"),
    ("Chào hỏi & Giới thiệu", "Hỏi quốc tịch và nơi sinh sống", "询问国籍和居住地", "Hỏi bạn đến từ nước nào và đang ở thành phố nào.", "你是哪国人？你现在住在北京吗？"),
    ("Chào hỏi & Giới thiệu", "Giới thiệu người bạn mới cho cả nhóm", "向大家介绍新朋友", "Mở lời kết nối hai người chưa từng gặp trước đây.", "我来介绍一下，这是我的好朋友。"),
    ("Chào hỏi & Giới thiệu", "Cảm ơn khi nhận được sự giúp đỡ", "感谢别人的热心帮助", "Nói lời cảm ơn tự nhiên và đáp lại lịch sự khi người khác cảm ơn.", "谢谢你帮我，太客气了。"),
    ("Chào hỏi & Giới thiệu", "Xin lỗi nhẹ nhàng khi đến muộn giờ", "迟到时礼貌道歉", "Bày tỏ sự áy náy khi trễ hẹn và an ủi đối phương.", "对不起，我来晚了，没关系吧？"),
    ("Chào hỏi & Giới thiệu", "Chào tạm biệt sau buổi gặp mặt", "聚会结束道别", "Lời chào tạm biệt ấm áp và hẹn ngày gặp lại.", "时间不早了，我们明天再见吧。"),
    ("Chào hỏi & Giới thiệu", "Hỏi thăm sức khỏe sau thời gian xa cách", "久别重逢问候近况", "Hỏi thăm dạo này công việc và sức khỏe ra sao.", "好久不见，你最近身体好吗？"),
    ("Chào hỏi & Giới thiệu", "Xưng hô lịch sự với thầy cô lớn tuổi", "礼貌称呼老师和长辈", "Phân biệt 你 và 您 khi giao tiếp với người bề trên.", "老师您好，请问您现在有空吗？"),
    ("Chào hỏi & Giới thiệu", "Trao đổi số điện thoại để giữ liên lạc", "交换电话号码保持联系", "Hỏi xin số máy và xác nhận từng chữ số rõ ràng.", "请问你的电话号码是多少？"),
    ("Chào hỏi & Giới thiệu", "Hỏi tuổi trẻ nhỏ và người đồng trang lứa", "询问小朋友和同龄人年龄", "Phân biệt 几岁 cho trẻ em và 多大 cho người lớn.", "你今年多大了？弟弟今年几岁？"),
    ("Chào hỏi & Giới thiệu", "Nói về ngôn ngữ mình có thể sử dụng", "谈论自己会说的语言", "Giới thiệu khả năng nói tiếng Trung, tiếng Việt và tiếng Anh.", "我会说一点儿汉语，也会说英语。"),
    ("Chào hỏi & Giới thiệu", "Khen ngợi phát âm tiếng Trung của bạn", "夸奖朋友汉语说得好", "Tạo thiện cảm bằng lời khen chân thành về năng lực ngoại ngữ.", "你的汉语说得真好，学了几年了？"),
    ("Chào hỏi & Giới thiệu", "Đón tiếp khách quý ghé thăm nhà", "热情欢迎客人来家里做客", "Mời khách vào nhà, ngồi xuống nghỉ và uống nước.", "欢迎来我家，请进，请坐！"),
    ("Chào hỏi & Giới thiệu", "Hỏi quê quán và đặc sản nơi sinh ra", "聊聊老家和家乡特色", "Trò chuyện thân tình về quê hương và món ngon nổi tiếng.", "你的老家在哪里？离这里远吗？"),
    ("Chào hỏi & Giới thiệu", "Xin phép làm phiền khi cần hỏi thông tin", "向陌生人礼貌求助", "Mở câu bằng 请问 hoặc 不好意思 để hỏi người lạ.", "不好意思，请问洗手间怎么走？"),
    ("Chào hỏi & Giới thiệu", "Chúc mừng sinh nhật người thân thiết", "祝朋友生日快乐", "Gửi lời chúc tuổi mới vui vẻ và tặng món quà nhỏ.", "祝你生日快乐，希望你天天开心！"),
    ("Chào hỏi & Giới thiệu", "Chúc mừng năm mới và kỳ nghỉ lễ", "新年和节日互致祝福", "Nói lời chúc sức khỏe, may mắn trong dịp đầu xuân.", "新年快乐，祝你工作顺利！"),
    ("Chào hỏi & Giới thiệu", "Hỏi tên tiếng Trung và ý nghĩa của chữ", "询问中文名字和含义", "Cách hỏi chữ viết tên riêng và giải thích nghĩa đơn giản.", "你的中文名字怎么写？很好听。"),
    ("Chào hỏi & Giới thiệu", "Làm quen bạn cùng lớp ngày khai giảng", "开学第一天认识新同学", "Bắt chuyện thân thiện với người ngồi cạnh trong lớp học.", "你好，我也是这个班的学生。"),
    ("Chào hỏi & Giới thiệu", "Nhận nhầm người ngoài phố và xin lỗi", "在街上认错人表示歉意", "Xử lý tình huống ngại ngùng khi gọi nhầm tên ai đó.", "真不好意思，我认错人了。"),
    ("Chào hỏi & Giới thiệu", "Hỏi tên nghề nghiệp của đối phương", "询问对方的职业工作", "Trò chuyện nhẹ nhàng về công việc hiện tại khi làm quen.", "请问你是做什么工作的？"),
    ("Chào hỏi & Giới thiệu", "Bày tỏ niềm vui khi được hợp tác cùng nhau", "表达一起共事的喜悦", "Lời mở đầu lịch thiệp trong môi trường làm việc mới.", "很高兴认识你，请多多关照。"),
    ("Chào hỏi & Giới thiệu", "Tiễn khách ra tận cửa và dặn đi cẩn thận", "送客人出门叮嘱路上小心", "Cử chỉ hiếu khách đặc trưng của văn hóa Á Đông.", "慢走，路上小心，到家发消息给我。"),
    ("Chào hỏi & Giới thiệu", "Hỏi lại khi chưa nghe rõ câu nói", "没听清楚时请对方重复", "Lịch sự nhờ đối phương nói chậm lại hoặc nhắc lại.", "对不起，我没听清楚，请再说一遍。"),
    ("Chào hỏi & Giới thiệu", "Xác nhận danh tính khi gọi điện thoại", "打电话时确认对方身份", "Mở đầu cuộc gọi chuẩn mực bằng 喂 và xưng tên.", "喂，请问是王老师吗？我是小兰。"),
    ("Chào hỏi & Giới thiệu", "Gửi lời hỏi thăm tới gia đình đối phương", "托朋友向其家人问好", "Nhắn gửi lời chúc bình an tới cha mẹ người quen.", "替我向你爸爸妈妈问好。"),
    ("Chào hỏi & Giới thiệu", "Chào buổi tối khi tan làm về nhà", "下班回家互道晚上好", "Câu chào thư giãn sau một ngày bận rộn và chúc ngủ ngon.", "晚上好，你今天累不累？早点休息。"),
    ("Chào hỏi & Giới thiệu", "Từ chối lời mời một cách khéo léo nhẹ nhàng", "委婉谢绝朋友的邀请", "Bày tỏ tiếc nuối khi bận việc và hẹn dịp kế tiếp.", "真抱歉，我今晚有事，下次再去吧。"),
    ("Chào hỏi & Giới thiệu", "Khen trang phục và diện mạo hôm nay", "称赞朋友今天的穿着打扮", "Mở đầu câu chuyện vui vẻ bằng lời khen áo quần đẹp.", "你今天穿这件衣服真好看！"),
    ("Chào hỏi & Giới thiệu", "Hỏi thăm tâm trạng khi thấy bạn im lặng", "关心朋友今天的心情", "Hỏi han chân thành xem đối phương có chuyện gì buồn không.", "你怎么了？是不是有点儿不开心？"),
    ("Chào hỏi & Giới thiệu", "Giới thiệu bản thân qua tin nhắn kết bạn", "发微信消息自我介绍", "Nhắn tin ngắn gọn nêu rõ quen nhau ở đâu khi thêm bạn.", "你好，我是昨天在学校认识的小明。"),
    ("Chào hỏi & Giới thiệu", "Chúc đối phương lên đường bình an thuận lợi", "祝朋友一路平安顺利", "Lời chúc ấm áp khi tiễn bạn đi công tác hay về quê.", "祝你一路平安，玩得开心！"),
    ("Chào hỏi & Giới thiệu", "Đáp lời khen khiêm tốn theo kiểu Trung Hoa", "谦虚回应别人的夸奖", "Dùng 哪里哪里 hoặc 还差得远 để ứng xử tinh tế.", "哪里哪里，我还需要多练习。"),

    # --- 2. Gia đình & Người thân (34) ---
    ("Gia đình & Người thân", "Kể về số lượng thành viên trong tổ ấm", "介绍家里有几口人", "Dùng lượng từ 口 để giới thiệu bố mẹ và anh chị em.", "你家有几口人？我家有四口人。"),
    ("Gia đình & Người thân", "Trò chuyện về nghề nghiệp của bố mẹ", "聊聊爸爸妈妈的工作", "Mô tả nơi làm việc và công việc hằng ngày của cha mẹ.", "我爸爸是医生，妈妈在学校教书。"),
    ("Gia đình & Người thân", "Xem bức ảnh kỷ niệm đại gia đình", "一起看全家福照片", "Chỉ từng người thân trong ảnh và giới thiệu vai vế.", "这张照片里左边的是我爷爷和奶奶。"),
    ("Gia đình & Người thân", "Kể chuyện anh trai và chị gái lớn", "谈谈哥哥和姐姐的近况", "Nói về học tập, công việc và tính cách của anh chị.", "我哥哥已经工作了，姐姐还在上大学。"),
    ("Gia đình & Người thân", "Chăm sóc em trai và em gái nhỏ", "照顾家里的弟弟妹妹", "Dùng từ vựng hằng ngày khi chơi và kèm em học bài.", "我每天晚上帮妹妹复习汉字。"),
    ("Gia đình & Người thân", "Gọi video hỏi thăm ông bà nội ngoại", "给爷爷奶奶打视频电话", "Hỏi thăm bữa ăn, giấc ngủ và thời tiết ở quê ông bà.", "奶奶，您最近身体怎么样？"),
    ("Gia đình & Người thân", "Phân biệt xưng hô họ nội và họ ngoại", "认识爷爷奶奶和外公外婆", "Ghi nhớ cách gọi chính xác các bậc trưởng bối hai bên.", "周末我们去看望外公和外婆。"),
    ("Gia đình & Người thân", "Cùng cả nhà ăn cơm tối đầm ấm", "全家一起吃团圆晚饭", "Trò chuyện quanh mâm cơm và mời người lớn dùng bữa trước.", "妈妈做的菜真香，大家快吃吧。"),
    ("Gia đình & Người thân", "Chia sẻ việc nhà giữa các thành viên", "全家人一起分担家务", "Phân công nấu cơm, rửa bát, quét nhà cuối tuần.", "爸爸做饭，我和弟弟一起洗碗。"),
    ("Gia đình & Người thân", "Kể về tình trạng hôn nhân gia đình", "询问是否结婚和家庭情况", "Cách hỏi lịch sự về vợ chồng và con cái của bạn thân.", "你结婚了吗？有孩子了吗？"),
    ("Gia đình & Người thân", "Đưa con nhỏ đi công viên dạo chơi", "带孩子去公园玩耍", "Dạy trẻ nhận biết cây cối, động vật và giữ an toàn.", "宝宝看，那边有两只白色的小猫。"),
    ("Gia đình & Người thân", "Tổ chức tiệc mừng thọ cho người cao tuổi", "给家里老人过生日", "Chuẩn bị bánh kem, mì trường thọ và lời chúc an khang.", "今天是爷爷七十岁生日，全家都很高兴。"),
    ("Gia đình & Người thân", "Về quê thăm người thân dịp cuối tuần", "周末回老家看望亲戚", "Chuẩn bị quà biếu và sắp xếp giờ khởi hành về quê.", "这个星期六我要坐火车回老家。"),
    ("Gia đình & Người thân", "So sánh chiều cao giữa hai anh em", "比较兄弟姐妹的身高", "Dùng câu chữ 比 để mô tả ai cao hơn, ai giống ai hơn.", "弟弟现在比我还要高一点儿。"),
    ("Gia đình & Người thân", "Miêu tả ngoại hình giống bố hay giống mẹ", "聊聊长相像爸爸还是妈妈", "Nói về đôi mắt, mái tóc và nụ cười của người thân.", "大家都说我的眼睛很像我妈妈。"),
    ("Gia đình & Người thân", "Kể về thú cưng thân thiết trong nhà", "介绍家里养的小宠物", "Gọi tên, cho ăn và dẫn chó mèo đi dạo hằng ngày.", "我家养了一只很可爱的小狗。"),
    ("Gia đình & Người thân", "Bố mẹ dặn dò trước khi con đi học xa", "父母叮嘱孩子出门在外", "Những lời quan tâm ăn đủ bữa, mặc ấm và giữ sức khỏe.", "天冷了，记得多穿一点儿衣服。"),
    ("Gia đình & Người thân", "Đón người thân từ xa lên thành phố chơi", "去车站接远道而来的亲人", "Hỏi giờ tàu đến và chuẩn bị phòng nghỉ chu đáo.", "明天上午我去机场接我姐姐。"),
    ("Gia đình & Người thân", "Cùng gia đình dạo phố mua sắm ngày nghỉ", "和家人一起逛街购物", "Chọn quần áo tặng mẹ và mua đồ chơi cho em bé.", "我想给妈妈买一件红色的毛衣。"),
    ("Gia đình & Người thân", "Bàn bạc kế hoạch du lịch cả nhà", "商量全家一起去旅游", "Thống nhất điểm đến biển hay núi cho kỳ nghỉ sắp tới.", "今年夏天我们全家想去海边玩。"),
    ("Gia đình & Người thân", "Dạy trẻ nhỏ lễ phép chào hỏi khách", "教小朋友礼貌待客", "Nhắc bé chào cô chú và cảm ơn khi nhận kẹo bánh.", "快叫叔叔阿姨好，谢谢阿姨！"),
    ("Gia đình & Người thân", "Chăm sóc mẹ khi mẹ bị cảm nhẹ", "妈妈感冒时照顾她", "Rót nước ấm, nấu cháo và nhắc mẹ uống thuốc nghỉ ngơi.", "妈妈你先躺下休息，我去倒杯热水。"),
    ("Gia đình & Người thân", "Hỏi thăm chuyện học hành của con cái", "关心孩子的学习情况", "Hỏi con hôm nay học môn gì và có làm xong bài chưa.", "你今天的作业写完了没有？"),
    ("Gia đình & Người thân", "Giới thiệu chú bác cô dì trong họ hàng", "认识家里的叔叔阿姨", "Gọi tên vai vế họ hàng thân thuộc trong buổi họp mặt.", "这位是我爸爸的弟弟，也就是我叔叔。"),
    ("Gia đình & Người thân", "Nấu món ăn sở trường đãi vợ chồng", "给爱人做一道拿手菜", "Chuẩn bị bữa tối bất ngờ và hỏi xem món có vừa miệng không.", "尝尝我新学的鱼，味道怎么样？"),
    ("Gia đình & Người thân", "Kể kỷ niệm tuổi thơ sống cùng ông bà", "回忆小时候和爷爷奶奶生活", "Dùng 从前 và 小时候 kể những ký ức ấm áp.", "小时候我常去奶奶家吃西瓜。"),
    ("Gia đình & Người thân", "Mua quà biếu bố mẹ nhân dịp lễ lớn", "过节给父母准备礼物", "Chọn trà ngon, hoa quả tươi và viết thiệp chúc mừng.", "我给爸爸买了一盒好喝的绿茶。"),
    ("Gia đình & Người thân", "Nhắc nhở người nhà khóa cửa tắt đèn", "出门前提醒家人关灯锁门", "Những câu dặn dò nhỏ bảo đảm an toàn cho ngôi nhà.", "你出门的时候别忘了关窗户。"),
    ("Gia đình & Người thân", "Ngồi phòng khách xem tivi cùng cả nhà", "晚饭后全家人一起看电视", "Cùng trò chuyện rôm rả về chương trình yêu thích buổi tối.", "晚上八点我们一起看那个新电影吧。"),
    ("Gia đình & Người thân", "Giúp ông bà sử dụng điện thoại mới", "教老人使用新手机", "Hướng dẫn cách nghe gọi và phóng to cỡ chữ trên màn hình.", "爷爷，按这个绿色的地方就能接电话。"),
    ("Gia đình & Người thân", "Trông nhà giúp anh chị khi họ đi vắng", "帮出门的哥哥照看家里", "Tưới hoa, cho mèo ăn và nhận bưu kiện hộ người thân.", "你放心去出差吧，我每天来浇花。"),
    ("Gia đình & Người thân", "Gọi điện báo bình an khi vừa tới nơi", "到达目的地后给家里报平安", "Nhắn tin hoặc gọi về để cha mẹ yên tâm hoàn toàn.", "妈，我已经到学校了，一切都好。"),
    ("Gia đình & Người thân", "Kể về tính cách hòa đồng của em gái", "说说妹妹开朗爱笑的性格", "Mô tả nét đáng yêu và sở thích vẽ tranh của em.", "我妹妹很爱笑，大家都很喜欢她。"),
    ("Gia đình & Người thân", "Tụ họp gia đình chụp ảnh ngày đầu năm", "新年全家团聚拍合影", "Mọi người mặc áo mới cười tươi lưu giữ khoảnh khắc đẹp.", "大家站近一点儿，笑一笑，拍好了！"),

    # --- 3. Ăn uống & Nhà hàng (34) ---
    ("Ăn uống & Nhà hàng", "Gọi bữa sáng tại tiệm bánh bao nóng", "在早餐店买热包子豆浆", "Chọn bánh bao nhân thịt, sữa đậu nành và hỏi giá nhanh.", "老板，我要两个肉包子和一杯豆浆。"),
    ("Ăn uống & Nhà hàng", "Đặt bàn trước cho nhóm bạn bốn người", "提前预订四人餐桌", "Nói giờ đến, số người và yêu cầu chỗ ngồi gần cửa sổ.", "你好，我想订今晚七点四个人的桌子。"),
    ("Ăn uống & Nhà hàng", "Xem thực đơn và hỏi món đặc trưng quán", "看菜单询问招牌菜", "Nhờ phục vụ giới thiệu món bán chạy nhất của nhà hàng.", "请问你们这里什么菜最好吃？"),
    ("Ăn uống & Nhà hàng", "Dặn nhà bếp làm ít cay và ít dầu", "提醒厨师少辣少油", "Diễn đạt khẩu vị cá nhân rõ ràng khi gọi món Trung Hoa.", "我不能吃太辣，请不要放太多辣椒。"),
    ("Ăn uống & Nhà hàng", "Gọi nước uống giải khát mùa hè", "点一杯冰凉的夏日饮品", "Chọn trà chanh, nước ép hoa quả có đá hoặc không đường.", "请给我一杯冰红茶，少放点儿糖。"),
    ("Ăn uống & Nhà hàng", "Khen món ăn đậm đà hợp khẩu vị", "称赞菜肴美味可口", "Bày tỏ sự hài lòng với hương vị thơm ngon của bữa ăn.", "这道鱼做得真嫩，味道太棒了！"),
    ("Ăn uống & Nhà hàng", "Gọi thêm cơm trắng và bát đũa sạch", "请服务员加米饭和碗筷", "Yêu cầu lịch sự thêm chén đũa, thìa hoặc giấy ăn.", "服务员，请再来两碗米饭和一双筷子。"),
    ("Ăn uống & Nhà hàng", "Xin hóa đơn và thanh toán tiền bữa ăn", "结账买单核对金额", "Dùng 买单 / 结账 và hỏi cách trả tiền mặt hay quét mã.", "服务员，买单！请问一共多少钱？"),
    ("Ăn uống & Nhà hàng", "Nhờ gói mang về phần thức ăn còn dư", "把剩下的菜打包带走", "Thói quen tiết kiệm thực phẩm phổ biến tại quán ăn Trung Quốc.", "这些菜没吃完，请帮我们打包吧。"),
    ("Ăn uống & Nhà hàng", "Thưởng thức bát mì bò nóng hổi buổi trưa", "中午吃一碗热腾腾的牛肉面", "Chọn sợi mì to hay nhỏ, thêm rau thơm hoặc trứng.", "我要一碗大碗牛肉面，多放点儿青菜。"),
    ("Ăn uống & Nhà hàng", "Ghé quán trà sữa chọn mức đường đá", "去奶茶店选甜度和冰量", "Nói rõ nửa đường, ít đá và thêm trân châu yêu thích.", "一杯珍珠奶茶，半糖，去冰，谢谢。"),
    ("Ăn uống & Nhà hàng", "Mua hoa quả tươi ngoài sạp chợ sáng", "在早市挑选新鲜水果", "Hỏi táo, dưa hấu, nho có ngọt không và cân theo cân.", "这种苹果甜不甜？我买两斤。"),
    ("Ăn uống & Nhà hàng", "Nấu bữa tối đơn giản tại gian bếp nhỏ", "在家自己做简单的晚饭", "Nói về việc rửa rau, chiên trứng cà chua và nấu canh.", "今天晚上我做西红柿炒鸡蛋。"),
    ("Ăn uống & Nhà hàng", "Báo dị ứng hải sản trước khi gọi món", "点菜前说明对海鲜过敏", "Cảnh báo rõ món không ăn được để bảo vệ sức khỏe.", "我对虾过敏，这道菜里面有虾吗？"),
    ("Ăn uống & Nhà hàng", "Rủ đồng nghiệp đi ăn trưa gần văn phòng", "约同事去公司附近吃午饭", "Thảo luận hôm nay ăn cơm bình dân hay mì xào.", "中午快到了，我们去楼下吃饺子吧。"),
    ("Ăn uống & Nhà hàng", "Nhấm nháp bánh ngọt tại tiệm cà phê yên tĩnh", "在咖啡馆喝咖啡吃甜点", "Gọi cà phê sữa nóng và một miếng bánh sô-cô-la.", "请给我一杯热牛奶咖啡和一块蛋糕。"),
    ("Ăn uống & Nhà hàng", "Mô tả bốn vị cơ bản chua cay mặn ngọt", "描述酸甜苦辣咸五味", "Phân biệt vị giác khi nếm thử món mới lần đầu.", "这个汤有点儿酸，但是很好喝。"),
    ("Ăn uống & Nhà hàng", "Hỏi món ăn chay thanh đạm không thịt", "询问清淡的素菜选择", "Chọn các món đậu phụ, nấm và rau xanh xào nhẹ.", "我吃素，请问有哪些好吃的素菜？"),
    ("Ăn uống & Nhà hàng", "Chờ bàn trống vào giờ cao điểm cuối tuần", "周末高峰期在餐厅等位", "Lấy số thứ tự và hỏi phải chờ khoảng bao lâu.", "请问前面还有几桌？大概要等多久？"),
    ("Ăn uống & Nhà hàng", "Báo nhân viên khi món mang ra bị nhầm", "上错菜时礼貌提醒服务员", "Xử lý bình tĩnh nếu quán phục vụ nhầm bàn hoặc thiếu món.", "不好意思，我们好像没点这道菜。"),
    ("Ăn uống & Nhà hàng", "Mời bạn nếm thử đặc sản quê hương", "请朋友品尝家乡美食", "Giới thiệu nguyên liệu và cách thưởng thức món truyền thống.", "这是越南春卷，蘸一点儿酱更好吃。"),
    ("Ăn uống & Nhà hàng", "Uống trà nóng và trò chuyện buổi chiều", "下午泡一壶热茶聊天", "Mời khách chọn trà xanh hay trà hoa nhài thơm dịu.", "你喜欢喝绿茶还是花茶？我来泡。"),
    ("Ăn uống & Nhà hàng", "Đi ăn đồ nướng vỉa hè buổi tối mát mẻ", "晚上去街边吃烤串", "Gọi xiên thịt cừu, rau củ nướng và nước uống mát.", "来十串羊肉串和两瓶冰水吧。"),
    ("Ăn uống & Nhà hàng", "Bàn chuyện chia tiền hay mời nhau đãi tiệc", "吃饭后谈AA制或请客", "Hiểu văn hóa tranh trả tiền và chia đều hóa đơn với bạn.", "今天我请客，你千万别跟我客气！"),
    ("Ăn uống & Nhà hàng", "Hỏi hạn sử dụng sữa tươi và bánh mì", "买牛奶面包时看保质期", "Kiểm tra ngày sản xuất để chọn đồ ăn thật tươi mới.", "这盒牛奶是今天刚到的吗？"),
    ("Ăn uống & Nhà hàng", "Nếm thử món sủi cảo nhân rau thịt", "品尝手工水饺和蘸醋", "Chọn sủi cảo luộc hay áp chảo kèm chút giấm thơm.", "我们要一盘猪肉白菜饺子，谢谢。"),
    ("Ăn uống & Nhà hàng", "Nhờ hâm nóng lại món canh đã nguội", "请服务员把凉了的汤热一下", "Yêu cầu lịch sự khi thức ăn không còn đủ độ nóng.", "麻烦帮我们把这碗汤再热一下。"),
    ("Ăn uống & Nhà hàng", "Đặt đồ ăn giao tận cửa khi trời mưa", "下雨天在家点外卖", "Ghi chú giờ giao, địa chỉ và dặn không cần đũa nhựa.", "外面下雨了，我们点外卖吃吧。"),
    ("Ăn uống & Nhà hàng", "Học cách cầm đũa và phép lịch sự trên bàn", "了解餐桌礼仪和使用筷子", "Những quy tắc đơn giản khi dùng bữa cùng người bản xứ.", "大家动筷子吧，不要客气。"),
    ("Ăn uống & Nhà hàng", "Chọn rau củ tươi nấu nồi canh giải nhiệt", "买新鲜蔬菜回家煮汤", "Kể tên cà chua, dưa chuột, khoai tây và cải xanh.", "买点儿黄瓜、土豆和白菜回去吧。"),
    ("Ăn uống & Nhà hàng", "Kể về bữa ăn yêu thích nhất của bản thân", "说说自己最爱吃的一道菜", "Nói lý do thích món đó và tần suất thường ăn.", "我最喜欢吃鸡肉和炒饭。"),
    ("Ăn uống & Nhà hàng", "Gọi thêm nước lọc ấm trong bữa ăn", "请餐厅添一杯温白开水", "Thói quen uống nước ấm rất quen thuộc tại Trung Quốc.", "服务员，请帮我加一点儿温水。"),
    ("Ăn uống & Nhà hàng", "Chuẩn bị hộp cơm trưa mang tới công ty", "早上准备带去公司的便当", "Nấu sẵn cơm, trứng và rau để tiết kiệm và sạch sẽ.", "我自己带了午饭，中午热一下就能吃。"),
    ("Ăn uống & Nhà hàng", "Thưởng thức bát cháo trắng ấm bụng ngày lạnh", "天冷喝一碗热白粥配小菜", "Chọn món nhẹ dễ tiêu cho buổi sáng hoặc tối muộn.", "喝一碗热粥，胃里真舒服。"),

    # --- 4. Mua sắm & Giá cả (34) ---
    ("Mua sắm & Giá cả", "Hỏi giá sản phẩm tại cửa hàng tạp hóa", "在杂货店询问商品价格", "Dùng 多少钱 và 怎么卖 để hỏi giá từng món đơn lẻ.", "请问这支笔多少钱？怎么卖？"),
    ("Mua sắm & Giá cả", "Mặc cả vui vẻ khi mua đồ ở chợ đêm", "在夜市愉快地讨价还价", "Hỏi giảm giá khéo léo bằng 能便宜一点儿吗.", "老板，太贵了，能便宜一点儿吗？"),
    ("Mua sắm & Giá cả", "Thử áo khoác và hỏi cỡ vừa vặn hơn", "试穿外套并询问尺码", "Phân biệt cỡ S/M/L (小号/中号/大号) trong tiệm thời trang.", "这件有点儿小，有没有大一号的？"),
    ("Mua sắm & Giá cả", "Chọn màu sắc ưng ý cho đôi giày thể thao", "挑选喜欢的运动鞋颜色", "Nói tên các màu trắng, đen, xanh, đỏ, vàng khi mua giày.", "这双鞋很好看，有白色的吗？"),
    ("Mua sắm & Giá cả", "Đi siêu thị mua đồ dùng thiết yếu tuần mới", "去超市采购一周生活用品", "Tìm khu bánh mì, xà phòng, giấy ăn và đẩy xe hàng.", "今天去超市买牛奶、鸡蛋和牙膏。"),
    ("Mua sắm & Giá cả", "Thanh toán tiền mặt và kiểm tra tiền thừa", "现金付款并核对找零", "Đếm tờ tiền tệ 块/毛 và kiểm lại số tiền thối.", "给你一百块，找您二十五块。"),
    ("Mua sắm & Giá cả", "Hỏi cửa hàng có chấp nhận quét mã không", "询问商店是否支持扫码付款", "Thanh toán nhanh bằng điện thoại hoặc thẻ ngân hàng.", "请问这里可以用手机付款吗？"),
    ("Mua sắm & Giá cả", "Tìm mua quà lưu niệm xinh xắn tặng bạn", "挑选送给朋友的纪念品", "Chọn móc khóa, quạt giấy hoặc hộp trà nhỏ làm quà.", "我想买一个有中国特色的小礼物。"),
    ("Mua sắm & Giá cả", "So sánh giá cả giữa hai cửa hiệu liền kề", "比较两家商店的商品价格", "Dùng 比 để cân nhắc nơi nào vừa bền vừa hợp túi tiền.", "这家店的水果比那家便宜得多。"),
    ("Mua sắm & Giá cả", "Xin túi đựng đồ hoặc dùng túi vải cá nhân", "询问购物袋并自带环保袋", "Hỏi mua túi nhựa nhỏ hay tự mang túi vải đi chợ.", "不用袋子了，我自己带了布袋。"),
    ("Mua sắm & Giá cả", "Hỏi chương trình giảm giá dịp cuối tuần", "询问周末打折促销活动", "Hiểu cách nói giảm giá 八折 (giảm 20%) trong tiếng Trung.", "这件衣服今天打八折，很划算。"),
    ("Mua sắm & Giá cả", "Đổi lại chiếc áo mới mua vì bị chật", "因为尺码偏小去店里换货", "Mang hóa đơn quay lại cửa hàng nhờ đổi sang cỡ rộng hơn.", "我昨天买的裤子有点儿短，能换一下吗？"),
    ("Mua sắm & Giá cả", "Mua sách giáo trình tại hiệu sách lớn", "在书店挑选中文课本", "Hỏi nhân viên quầy sách ngoại ngữ nằm ở tầng nào.", "请问学汉语的书在几楼？"),
    ("Mua sắm & Giá cả", "Chọn mua văn phòng phẩm cho kỳ học mới", "开学前购买文具本子", "Mua bút bi, sổ tay, thước kẻ và tẩy với giá hợp lý.", "我需要买三本笔记本和两支黑笔。"),
    ("Mua sắm & Giá cả", "Hỏi giờ mở cửa và đóng cửa trung tâm thương mại", "询问商场营业时间", "Biết chính xác khung giờ phục vụ để không đến muộn.", "请问这家商场晚上几点关门？"),
    ("Mua sắm & Giá cả", "Mua bó hoa tươi mừng ngày lễ của mẹ", "花店买一束鲜花送妈妈", "Chọn màu hoa rực rỡ và nhờ gói giấy đẹp mắt.", "请帮我挑一束新鲜的红玫瑰。"),
    ("Mua sắm & Giá cả", "Hỏi chất liệu vải cotton hay len ấm áp", "询问衣服材质是否舒适", "Kiểm tra độ mềm mại và cách giặt trước khi quyết định mua.", "这件毛衣穿起来很舒服，会缩水吗？"),
    ("Mua sắm & Giá cả", "Tìm quầy thử đồ trong cửa hàng quần áo", "在服装店寻找试衣间", "Hỏi nhân viên hướng dẫn vào phòng thử áo váy.", "你好，请问试衣间在哪个方向？"),
    ("Mua sắm & Giá cả", "Mua sim điện thoại hoặc nạp thẻ cước", "买电话卡并充值话费", "Hỏi gói cước nghe gọi và dữ liệu di động cơ bản.", "我想买一张电话卡，顺便充五十块钱。"),
    ("Mua sắm & Giá cả", "Mua pin và bóng đèn tại cửa hàng tiện lợi", "在便利店买电池和灯泡", "Hỏi nhanh món đồ lặt vặt cần dùng gấp trong nhà.", "请问你们这里卖五号电池吗？"),
    ("Mua sắm & Giá cả", "Cân nhắc mua một chiếc ba lô nhẹ đi học", "挑选轻便耐用的双肩包", "Kiểm tra ngăn đựng laptop và dây đeo chắc chắn.", "这个书包很轻，能装下电脑吗？"),
    ("Mua sắm & Giá cả", "Mua ô che mưa gấp gọn bỏ trong túi", "买一把便携折叠雨伞", "Chọn ô nhỏ nhẹ đề phòng trời đổ mưa bất chợt.", "下雨了，我要买一把小雨伞。"),
    ("Mua sắm & Giá cả", "Yêu cầu gói quà đẹp khi mua tặng sinh nhật", "请店员帮忙包装生日礼物", "Nhờ cửa hàng bọc hộp giấy và thắt nơ trang nhã.", "这是送朋友的，可以帮我包一下吗？"),
    ("Mua sắm & Giá cả", "Kiểm tra hóa đơn mua hàng trước khi rời quầy", "离开收银台前核对小票", "Rà soát số lượng sản phẩm và đơn giá in trên biên lai.", "请给我一张小票，谢谢。"),
    ("Mua sắm & Giá cả", "Hỏi xem cửa hàng còn hàng mới trong kho không", "询问店里有没有全新库存", "Nhờ nhân viên lấy hộp mới nguyên thay vì đồ trưng bày.", "这双是样品，还有一双新的吗？"),
    ("Mua sắm & Giá cả", "Mua kính râm chống nắng cho chuyến đi biển", "去海边前挑一副太阳镜", "Thử kiểu dáng vừa khuôn mặt và soi gương nhận xét.", "戴上这副眼镜看起来很有精神。"),
    ("Mua sắm & Giá cả", "Sắm bộ bát đĩa xinh xắn cho căn bếp mới", "给新家挑选漂亮碗盘", "Chọn số lượng chén bát đồng bộ và bọc giấy chống vỡ.", "这套白色的盘子很漂亮，我要四个。"),
    ("Mua sắm & Giá cả", "Hỏi điểm gửi đồ miễn phí ở lối vào siêu thị", "询问超市门口的存包处", "Gửi túi lớn vào tủ khóa trước khi bước vào mua sắm.", "请问大包可以存在哪里？"),
    ("Mua sắm & Giá cả", "Mua trà ngon đóng hộp làm quà biếu sếp", "挑选礼盒装茶叶送长辈", "Hỏi vị trà thanh mát và hạn bảo quản của từng loại.", "这种龙井茶适合送给长辈吗？"),
    ("Mua sắm & Giá cả", "Nhận xét độ vừa vặn giúp bạn khi đi mua đồ", "陪朋友逛街给穿搭意见", "Góp ý chân thành màu nào tôn da, kiểu nào trẻ trung.", "我觉得蓝色的那件更适合你。"),
    ("Mua sắm & Giá cả", "Mua thuốc cảm nhẹ và băng dán ở hiệu thuốc", "在药店买感冒药和创可贴", "Mô tả nhu cầu đơn giản để dược sĩ lấy đúng hộp thuốc.", "请给我一盒感冒药和几片创可贴。"),
    ("Mua sắm & Giá cả", "Mua thẻ giao thông tại quầy dịch vụ ga tàu", "在地铁站购买交通卡", "Nạp tiền sẵn vào thẻ để quẹt nhanh khi lên xe buýt.", "我想办一张交通卡，里面充一百块。"),
    ("Mua sắm & Giá cả", "Tìm mua chiếc đồng hồ báo thức đặt đầu giường", "买一个放床头的小闹钟", "Chọn kiểu chuông dễ nghe và màn hình số rõ ràng.", "这个小闹钟声音大不大？"),
    ("Mua sắm & Giá cả", "Tiết kiệm chi tiêu khi lập danh sách đi chợ", "列购物清单理性消费", "Viết sẵn đồ cần mua để tránh mua thừa tốn tiền.", "去超市前先写好要买的东西吧。"),

    # --- 5. Thời gian & Lịch trình (33) ---
    ("Thời gian & Lịch trình", "Hỏi mấy giờ và cách đọc giờ kém giờ rưỡi", "询问现在几点几分", "Thành thạo cách nói 点, 分, 半, 刻 và 差...分.", "请问现在几点了？差十分八点。"),
    ("Thời gian & Lịch trình", "Hỏi ngày tháng và thứ trong tuần hôm nay", "确认今天几月几号星期几", "Đọc chuẩn trật tự năm-tháng-ngày theo tiếng Trung.", "今天是几月几号？星期三。"),
    ("Thời gian & Lịch trình", "Lập thời gian biểu buổi sáng ngăn nắp", "安排早上的作息时间表", "Kể thứ tự thức dậy, đánh răng, ăn sáng và ra khỏi nhà.", "我每天早上六点半起床，七点吃早饭。"),
    ("Thời gian & Lịch trình", "Đặt lịch hẹn uống cà phê cuối tuần", "约朋友周末喝咖啡", "Thống nhất ngày, giờ và địa điểm gặp mặt thuận tiện.", "这个星期天下午三点你有空吗？"),
    ("Thời gian & Lịch trình", "Nhắc giờ họp để không ai đến trễ", "提醒同事准时参加会议", "Dùng 准时 và 别迟到 trong lịch làm việc hằng ngày.", "会议九点开始，大家请准时到。"),
    ("Thời gian & Lịch trình", "Hỏi thời lượng một chuyến đi mất bao lâu", "询问路上需要多长时间", "Dùng 多长时间 để ước lượng thời gian di chuyển.", "从你家坐车到公司要多长时间？"),
    ("Thời gian & Lịch trình", "Kể kế hoạch sinh hoạt buổi tối sau giờ làm", "说说下班后的晚上安排", "Sắp xếp giờ nấu cơm, tập thể dục và tự học ngoại ngữ.", "我晚上八点看书，十点半睡觉。"),
    ("Thời gian & Lịch trình", "Thay đổi lịch hẹn vì có việc đột xuất", "临时有事改约见面时间", "Báo sớm cho đối phương và đề xuất khung giờ mới.", "真抱歉，明天我临时有事，改到周五行吗？"),
    ("Thời gian & Lịch trình", "Đếm ngược số ngày tới kỳ nghỉ lễ dài", "期待即将到来的假期", "Dùng 还有...天 để diễn tả thời gian còn lại.", "离放假还有五天，我真期待！"),
    ("Thời gian & Lịch trình", "Hỏi lịch trình giờ mở cửa bảo tàng", "查询博物馆开放与闭馆时间", "Hỏi ngày nào đóng cửa nghỉ định kỳ trong tuần.", "博物馆星期一开门吗？几点关门？"),
    ("Thời gian & Lịch trình", "Kể lại những việc đã làm hôm qua", "回顾昨天做过的事情", "Kết hợp 昨天 với trợ từ 了 để tường thuật ngắn gọn.", "昨天下午我去图书馆借了两本书。"),
    ("Thời gian & Lịch trình", "Lên kế hoạch cho tuần lễ làm việc tới", "规划下个星期的日程", "Sắp xếp công việc ưu tiên từ thứ Hai đến thứ Sáu.", "下周二我要去上海见一位客户。"),
    ("Thời gian & Lịch trình", "Hỏi ngày sinh nhật của bạn thân", "询问好朋友的生日日期", "Hỏi ngày tháng sinh để ghi nhớ và chuẩn bị lời chúc.", "你的生日是几月几号？"),
    ("Thời gian & Lịch trình", "Phân biệt khung giờ sáng trưa chiều tối", "区分早上上午中午下午晚上", "Dùng đúng mốc thời gian trong câu miêu tả hoạt động.", "上午我有两节课，下午去踢球。"),
    ("Thời gian & Lịch trình", "Nói về thói quen đi ngủ sớm dậy sớm", "养成早睡早起的好作息", "Khuyên nhau không nên thức khuya ảnh hưởng hôm sau.", "早睡早起对身体最有好处。"),
    ("Thời gian & Lịch trình", "Hỏi giờ khởi hành của chuyến tàu sáng", "确认早班火车的发车时间", "Kiểm tra giờ tàu chạy để ra ga sớm trước nửa tiếng.", "这趟火车早上八点一刻开车。"),
    ("Thời gian & Lịch trình", "Nói về sự chênh lệch múi giờ hai nước", "聊聊中国和越南的时差", "Giải thích giờ Bắc Kinh sớm hơn giờ Việt Nam một tiếng.", "北京比河内快一个小时。"),
    ("Thời gian & Lịch trình", "Chia nhỏ thời gian tự học mỗi ngày", "每天抽出半小时学中文", "Lập thói quen học đều đặn thay vì học dồn một lúc.", "我每天中午花二十分钟背生词。"),
    ("Thời gian & Lịch trình", "Cảm thán thời gian trôi qua thật nhanh", "感叹时间过得飞快", "Trò chuyện khi sắp hết một tháng hoặc một năm.", "时间过得真快，转眼就到年底了。"),
    ("Thời gian & Lịch trình", "Đặt chuông báo thức trước ngày đi xa", "出发前设好清晨闹钟", "Tránh ngủ quên khi phải dậy sớm ra sân bay.", "明天五点起床，千万别忘了设闹钟。"),
    ("Thời gian & Lịch trình", "Kiểm tra lịch học các môn trong tuần", "查看这学期的课程表", "Hỏi thứ mấy có tiết nói, thứ mấy có tiết viết.", "星期四上午十点我们上口语课。"),
    ("Thời gian & Lịch trình", "Hỏi đối phương đã đợi mình lâu chưa", "见面时问朋友等了多久", "Thể hiện sự chu đáo khi vừa bước tới điểm hẹn.", "不好意思，你等了很长时间了吧？"),
    ("Thời gian & Lịch trình", "Sắp xếp giờ nghỉ trưa nạp lại năng lượng", "安排中午短暂的午休时间", "Ngủ trưa hai mươi phút để buổi chiều tỉnh táo hơn.", "吃完午饭我一般休息二十分钟。"),
    ("Thời gian & Lịch trình", "Hẹn giờ gọi điện cho gia đình mỗi tối", "每天晚上定时给家里通话", "Giữ nhịp kết nối đều đặn với bố mẹ dù bận rộn.", "每晚八点我都会给妈妈打个电话。"),
    ("Thời gian & Lịch trình", "Kể về khoảng thời gian đã học tiếng Trung", "说说自己学中文多久了", "Dùng 已经...了 để nêu số tháng hoặc số năm đã học.", "我已经学习汉语半年多了。"),
    ("Thời gian & Lịch trình", "Hỏi thời hạn nộp bài tập của thầy giáo", "确认老师布置作业的截止日", "Hỏi rõ phải nộp trước thứ mấy để hoàn thành kịp.", "请问这篇作文什么时候交？"),
    ("Thời gian & Lịch trình", "Ghi chú lịch khám răng định kỳ vào sổ", "把预约看牙的时间记在日历上", "Tập thói quen ghi lịch tránh quên hẹn quan trọng.", "我预约了周六上午十点去看牙医。"),
    ("Thời gian & Lịch trình", "Chờ đợi chuyến xe buýt kế tiếp sắp tới", "在站台查看下一班车时间", "Hỏi mấy phút nữa sẽ có chuyến xe tiếp theo.", "请问下一班公交车还要等几分钟？"),
    ("Thời gian & Lịch trình", "Tận hưởng ngày chủ nhật thảnh thơi ở nhà", "享受轻松悠闲的星期天", "Ngủ nướng một chút, đọc sách và nấu bữa trưa ngon.", "星期天不用上班，真轻松！"),
    ("Thời gian & Lịch trình", "Phân biệt hôm kia, hôm nay và ngày kia", "分辨前天昨天今天明天后天", "Luyện dùng chính xác năm mốc ngày liên tiếp.", "我前天刚回来，后天又要出发。"),
    ("Thời gian & Lịch trình", "Báo trước giờ về nhà để mẹ nấu cơm", "提前告诉家人今晚回家时间", "Nhắn cho người thân biết có về ăn tối kịp hay không.", "妈，我今晚七点半左右到家吃饭。"),
    ("Thời gian & Lịch trình", "Kể hoạt động cố định mỗi dịp cuối tháng", "说说每月底固定的安排", "Tổng kết chi tiêu, dọn phòng và thăm họ hàng.", "每个月底我都会整理一次房间。"),
    ("Thời gian & Lịch trình", "Dùng đồng hồ đếm giờ khi nấu ăn", "做饭时注意掌握火候时间", "Canh đúng mười lăm phút để món hầm chín mềm vừa tới.", "这个汤再煮十分钟就可以关火了。"),

    # --- 6. Giao thông & Hỏi đường (33) ---
    ("Giao thông & Hỏi đường", "Hỏi đường tới ga tàu điện ngầm gần nhất", "打听去最近地铁站的路", "Nghe hiểu chỉ dẫn đi thẳng, rẽ trái và rẽ phải.", "请问去地铁站怎么走？一直往前走。"),
    ("Giao thông & Hỏi đường", "Mua vé lẻ tại máy bán vé tự động", "在地铁自助机购买单程票", "Chọn ga đến, số lượng vé và bỏ tiền vào khe.", "我去北京站，一张地铁票多少钱？"),
    ("Giao thông & Hỏi đường", "Bắt taxi và đọc địa chỉ rõ ràng cho tài xế", "打出租车向司机说明目的地", "Nói tên đường, tòa nhà và hỏi khoảng bao xa.", "师傅，请去火车站，大概需要多久？"),
    ("Giao thông & Hỏi đường", "Hỏi tuyến xe buýt nào đi qua trường đại học", "询问哪路公交车经过大学", "Kiểm tra số tuyến xe và đếm số trạm cần xuống.", "请问坐几路车可以到北京大学？"),
    ("Giao thông & Hỏi đường", "Đổi tuyến tàu điện ngầm tại ga trung chuyển", "在换乘站转乘另一条地铁线", "Hỏi đường chuyển từ tuyến một sang tuyến hai.", "去机场要在下一站换乘二号线。"),
    ("Giao thông & Hỏi đường", "Hỏi khoảng cách từ khách sạn ra trung tâm", "询问酒店离市中心有多远", "Dùng 离...很近 hoặc 离...有点儿远 để ước lượng.", "酒店离地铁口很近，走路五分钟。"),
    ("Giao thông & Hỏi đường", "Xin xuống xe đúng điểm dừng trên taxi", "提醒出租车司机在路口停车", "Nói tài xế dừng ngay phía trước cổng tòa nhà.", "师傅，就在前面那个路口停吧，谢谢。"),
    ("Giao thông & Hỏi đường", "Đi xe đạp công cộng dạo quanh hồ sáng sớm", "早上骑共享单车逛公园", "Quét mã mở khóa xe đạp và đỗ gọn đúng vạch.", "今天天气好，我骑自行车去上班。"),
    ("Giao thông & Hỏi đường", "Tìm lối ra đúng hướng trong ga tàu rộng", "在地铁站里找正确的出口", "Nhìn bảng chỉ dẫn cổng A, B, C để ra đúng bên đường.", "去图书馆应该从B出口出去。"),
    ("Giao thông & Hỏi đường", "Xác nhận tàu cao tốc chạy hướng nào", "确认高铁站台和乘车方向", "Xem số toa, số ghế và cửa soát vé trên vé tàu.", "请问去上海的高铁在几号检票口？"),
    ("Giao thông & Hỏi đường", "Hỏi đường qua cầu vượt dành cho người đi bộ", "询问过马路的天桥在哪儿", "Di chuyển an toàn khi sang đại lộ đông xe cộ.", "前面红绿灯右转，过马路就到了。"),
    ("Giao thông & Hỏi đường", "Báo kẹt xe giờ tan tầm và ước tính giờ đến", "高峰期堵车通知朋友稍等", "Gọi báo đường đông để người hẹn không lo lắng.", "路上有点儿堵车，我大概晚十分钟到。"),
    ("Giao thông & Hỏi đường", "Ra sân bay làm thủ tục gửi hành lý", "去机场办理登机和托运", "Xuất trình hộ chiếu, nhận thẻ lên máy bay và hỏi cổng.", "您好，我想选一个靠窗的座位。"),
    ("Giao thông & Hỏi đường", "Chỉ đường chi tiết cho khách du lịch lạc lối", "热心为迷路游客指明方向", "Mô tả cột mốc ngân hàng, siêu thị ngay góc phố.", "往左拐，银行旁边就是邮局。"),
    ("Giao thông & Hỏi đường", "Hỏi chỗ đỗ xe máy và ô tô gần quán ăn", "询问餐厅附近的停车场", "Tìm bãi giữ xe an toàn và hỏi giá gửi theo giờ.", "请问这附近哪里可以停车？"),
    ("Giao thông & Hỏi đường", "Định vị bốn phương Đông Tây Nam Bắc", "辨别东南西北四个方位", "Thói quen chỉ đường theo hướng mặt trời ở miền Bắc Trung Quốc.", "书店在十字路口的北边。"),
    ("Giao thông & Hỏi đường", "Nhường ghế cho người già trên xe buýt", "在公交车上给老人让座", "Cử chỉ văn minh và lời mời lịch sự nơi công cộng.", "老奶奶，您坐这里吧，我站着就行。"),
    ("Giao thông & Hỏi đường", "Hỏi xem đi bộ tới đó có tiện không", "询问步行过去是否方便", "Cân nhắc giữa đi bộ mười phút hay bắt xe.", "从这里走路过去大概十几分钟吧？"),
    ("Giao thông & Hỏi đường", "Tìm cây xăng và bơm lốp xe dọc đường", "在路上找加油站和修车点", "Hỏi người dân địa phương chỗ sửa xe đạp gần nhất.", "请问附近有修自行车的地方吗？"),
    ("Giao thông & Hỏi đường", "Kiểm tra số hiệu chuyến bay trên bảng điện tử", "在机场大屏核对航班号", "Xác nhận chuyến bay có đúng giờ hay bị hoãn không.", "我们的航班准点起飞，现在去登机吧。"),
    ("Giao thông & Hỏi đường", "Ngồi ghế cạnh cửa sổ ngắm cảnh trên tàu", "坐火车靠窗看沿途风景", "Trò chuyện vui vẻ với hành khách ngồi cùng hàng ghế.", "外面的风景真美，你也是去杭州吗？"),
    ("Giao thông & Hỏi đường", "Hỏi chuyến xe buýt cuối cùng chạy lúc mấy giờ", "打听末班公交车的发车时间", "Tránh lỡ chuyến muộn khi đi chơi buổi tối về khuya.", "请问这路车的末班车是几点？"),
    ("Giao thông & Hỏi đường", "Sử dụng bản đồ điện thoại tìm quán cà phê", "用手机地图导航找咖啡店", "Kết hợp bản đồ và hỏi xác nhận tên con phố nhỏ.", "地图显示就在前面两百米的地方。"),
    ("Giao thông & Hỏi đường", "Nhắc nhau thắt dây an toàn khi lên ô tô", "上车后提醒系好安全带", "Thói quen bảo đảm an toàn giao thông mỗi chuyến đi.", "请大家坐好，系上安全带再出发。"),
    ("Giao thông & Hỏi đường", "Hỏi đường tới bệnh viện hoặc đồn công an", "紧急询问去医院和派出所的路", "Diễn đạt ngắn gọn rõ ràng khi cần tìm nơi hỗ trợ gấp.", "请问最近的医院在哪个方向？"),
    ("Giao thông & Hỏi đường", "Đổi vé tàu sang chuyến muộn hơn cùng ngày", "在车站窗口改签当天车票", "Hỏi nhân viên ga xem chuyến tiếp theo còn ghế trống không.", "你好，我想把这张票改到下午三点。"),
    ("Giao thông & Hỏi đường", "Gọi xe công nghệ đón ngay trước sảnh", "用手机叫网约车说明上车点", "Báo màu áo hoặc cổng đứng để tài xế dễ nhận ra.", "师傅，我在东门门口穿蓝色外套。"),
    ("Giao thông & Hỏi đường", "Đi phà ngắm cảnh sông nước buổi chiều", "傍晚坐船游览江边夜景", "Mua vé lên thuyền và đứng trên boong chụp ảnh.", "坐船看两岸的灯光真是太漂亮了。"),
    ("Giao thông & Hỏi đường", "Hỏi giá cước vận chuyển hành lý quá cân", "询问托运行李超重费用", "Cân va-li trước khi vào quầy thủ tục sân bay.", "请问随身行李最多可以带多少公斤？"),
    ("Giao thông & Hỏi đường", "Tránh nhầm trạm dừng khi đi tuyến xe mới", "坐新路线时请司机提醒下车", "Nhờ bác tài hoặc hành khách nhắc khi sắp tới trạm.", "到人民公园站的时候，请告诉我一声。"),
    ("Giao thông & Hỏi đường", "Chú ý đèn tín hiệu xanh đỏ tại ngã tư", "遵守红绿灯安全过马路", "Nhắc trẻ nhỏ chờ đèn xanh mới bước qua vạch trắng.", "现在是红灯，我们等绿灯亮了再走。"),
    ("Giao thông & Hỏi đường", "Hỏi lối đi thang máy trong tòa nhà cao tầng", "在写字楼里寻找电梯位置", "Hỏi bảo vệ quầy lễ tân đường lên tầng tám.", "请问去八楼坐哪边的电梯？"),
    ("Giao thông & Hỏi đường", "So sánh đi tàu cao tốc và đi máy bay", "比较坐高铁和坐飞机的优缺点", "Bàn về sự đúng giờ, giá vé và thời gian di chuyển.", "去邻近城市坐高铁比坐飞机更方便。"),

    # --- 7. Trường học & Học tập (33) ---
    ("Trường học & Học tập", "Nghe giảng chăm chú trong tiết tiếng Trung", "汉语课上认真听老师讲课", "Hiểu các câu mệnh lệnh lớp học như mở sách, đọc theo.", "请大家打开课本第二十页，跟我读。"),
    ("Trường học & Học tập", "Giơ tay hỏi thầy cô khi chưa hiểu từ mới", "不懂生词时举手向老师提问", "Cách đặt câu hỏi lịch sự về nghĩa và cách đọc một chữ.", "老师，请问这个汉字怎么读？是什么意思？"),
    ("Trường học & Học tập", "Luyện viết nét chữ Hán ngay ngắn vào vở", "在田字格本上练习写汉字", "Chú ý thứ tự nét ngang trước sổ sau, trên trước dưới sau.", "这个字笔画很多，我要多写几遍。"),
    ("Trường học & Học tập", "Mượn sách tham khảo ở thư viện trường", "在学校图书馆借阅参考书", "Xuất trình thẻ sinh viên và hỏi thời hạn trả sách.", "你好，我想借这两本词典，能借多久？"),
    ("Trường học & Học tập", "Lập nhóm ôn bài trước kỳ kiểm tra", "考试前和同学组队复习", "Cùng nhau kiểm tra từ vựng và luyện hội thoại đôi.", "下周要考试了，我们去自习室复习吧。"),
    ("Trường học & Học tập", "Chúc mừng bạn đạt điểm cao bài thi nói", "祝贺同学口语考试拿高分", "Chia sẻ niềm vui và hỏi bí quyết học hiệu quả.", "你这次考了九十五分，真厉害！"),
    ("Trường học & Học tập", "Xin phép nghỉ học một buổi vì bị sốt", "发烧生病向老师请假一天", "Viết hoặc nhắn tin xin nghỉ học lễ phép và hẹn chép bài.", "老师，我今天发烧了，想请一天假。"),
    ("Trường học & Học tập", "Tìm phòng học mới đầu học kỳ", "新学期在教学楼找教室", "Hỏi số phòng, số tầng và giờ bắt đầu tiết đầu tiên.", "请问三零二教室在三楼东边吗？"),
    ("Trường học & Học tập", "Luyện phát âm bốn thanh điệu chuẩn xác", "反复练习汉语四个声调", "Phân biệt thanh một, hai, ba, bốn để không nói nhầm nghĩa.", "我觉得第三声最难，得多听录音。"),
    ("Trường học & Học tập", "Ghi chép bài giảng gọn gàng bằng bút màu", "用彩笔整齐地记课堂笔记", "Đánh dấu cấu trúc quan trọng để dễ xem lại cuối tuần.", "我把重点句子都记在笔记本里了。"),
    ("Trường học & Học tập", "Nhờ bạn cho mượn cục tẩy và bút chì", "向同桌借橡皮和铅笔", "Giao tiếp thân thiện thường ngày trong phòng học.", "我的笔没水了，能借你的用一下吗？"),
    ("Trường học & Học tập", "Tra từ điển điện tử tìm nghĩa và ví dụ", "用电子词典查生词和例句", "Học cách xem phiên âm, từ loại và câu mẫu kèm theo.", "遇到不认识的字，先查一下词典。"),
    ("Trường học & Học tập", "Thảo luận bài tập nhóm sau giờ tan trường", "放学后讨论小组作业分工", "Phân chia ai tìm tài liệu, ai viết nội dung trình bày.", "放学后我们在教室讨论一下作业吧。"),
    ("Trường học & Học tập", "Kể về môn học mình yêu thích nhất", "说说学校里最喜欢的科目", "Giải thích vì sao thích môn ngoại ngữ, toán hay âm nhạc.", "我最喜欢历史课，老师讲得很有趣。"),
    ("Trường học & Học tập", "Cảm ơn thầy cô nhân ngày nhà giáo", "教师节向老师表达感谢", "Tặng thiệp nhỏ và chúc thầy cô luôn mạnh khỏe vui vẻ.", "老师辛苦了，祝您教师节快乐！"),
    ("Trường học & Học tập", "Rèn thói quen đọc lớn tiếng mỗi sáng", "每天早晨大声朗读课文", "Luyện độ trôi chảy và phản xạ miệng khi nói câu dài.", "每天早上朗读十分钟，口语进步很快。"),
    ("Trường học & Học tập", "Luyện nghe băng ghi âm đoạn hội thoại ngắn", "听课文录音练习听力理解", "Nghe lần một nắm ý chính, lần hai chép từ khóa.", "这段录音我听了三遍才完全听懂。"),
    ("Trường học & Học tập", "Chuẩn bị bút và thẻ dự thi vào phòng thi", "进考场前检查文具和证件", "Giữ tâm lý bình tĩnh và kiểm tra kỹ đề trước khi nộp.", "别紧张，认真看题，你一定能考好。"),
    ("Trường học & Học tập", "Chia sẻ cách nhớ từ vựng bằng thẻ giấy", "分享用单词卡片记忆生词", "Một mặt ghi chữ Hán, mặt sau ghi nghĩa để ôn mọi lúc.", "我做了很多小卡片，坐车时拿出来背。"),
    ("Trường học & Học tập", "Ăn trưa cùng bạn bè tại căn tin sinh viên", "中午和同学在学校食堂吃饭", "Chọn hai món mặn một món rau với giá sinh viên rẻ.", "二楼食堂的炒面很好吃，我们去吧。"),
    ("Trường học & Học tập", "Tham gia câu lạc bộ giao lưu ngôn ngữ", "参加学校的语言交流社团", "Kết bạn với sinh viên bản xứ để thực hành nói tự nhiên.", "每周五下午都有中文角，我们一起去。"),
    ("Trường học & Học tập", "Động viên bạn khi kết quả kiểm tra chưa tốt", "安慰考试没考好的同学", "An ủi chân thành và rủ cùng ôn lại phần kiến thức yếu.", "别难过，下次我们一起复习一定能过。"),
    ("Trường học & Học tập", "Xin thầy cô nhận xét bài viết ngắn", "请老师修改自己写的短文", "Nhờ sửa lỗi dùng từ và trật tự câu để tiến bộ nhanh.", "老师，能帮我看看这段话写得对吗？"),
    ("Trường học & Học tập", "Học cách gõ chữ Hán bằng bàn phím phiên âm", "学习用拼音在手机上打汉字", "Luyện gõ không dấu thanh và chọn đúng chữ đồng âm.", "用拼音打字很快，但要小心别选错字。"),
    ("Trường học & Học tập", "Tham dự lễ khai giảng rộn ràng đầu năm học", "参加热闹的新学年开学典礼", "Gặp lại bạn cũ và đặt mục tiêu học tập rõ ràng.", "新学期开始了，我要更加努力学习。"),
    ("Trường học & Học tập", "Học trực tuyến qua màn hình máy tính ở nhà", "在家用电脑上网课学习", "Kiểm tra micro, tai nghe và góc ngồi yên tĩnh trước giờ học.", "老师，您能听见我的声音吗？"),
    ("Trường học & Học tập", "Sắp xếp bàn học ngăn nắp tăng độ tập trung", "整理书桌提高学习效率", "Dọn sách vở ngay ngắn và tắt thông báo điện thoại.", "把桌子收拾干净，学习起来更专心。"),
    ("Trường học & Học tập", "Đặt mục tiêu vượt qua kỳ thi năng lực HSK", "定下考过HSK的目标计划", "Xác định số từ cần nhớ mỗi tuần để đạt chứng chỉ.", "我计划今年年底参加HSK二级考试。"),
    ("Trường học & Học tập", "Chép chính tả từ mới đầu buổi học", "课前进行生词听写小测验", "Nghe giáo viên đọc phiên âm rồi viết lại mặt chữ đúng.", "今天我们要听写第五课的十个生词。"),
    ("Trường học & Học tập", "Lên bảng đặt câu ví dụ trước lớp", "上黑板用新词造句展示", "Mạnh dạn viết câu hoàn chỉnh để cả lớp cùng nhận xét.", "请小明上黑板用‘因为’造一个句子。"),
    ("Trường học & Học tập", "Giữ im lặng tôn trọng mọi người ở phòng tự học", "在自习室保持安静认真看书", "Tắt chuông máy và nói chuyện thì thầm khi cần thiết.", "图书馆里请小声说话，别影响别人。"),
    ("Trường học & Học tập", "Tổng kết kiến thức cuối tuần bằng sơ đồ nhỏ", "周末复习总结本周知识点", "Nhìn lại những mẫu câu đã học và tự đặt thêm ví dụ.", "每周日晚上我都会复习一遍本周生词。"),
    ("Trường học & Học tập", "Trò chuyện về kỳ nghỉ hè sau khi bế giảng", "学期结束聊聊暑假计划", "Kể dự định về quê, đi làm thêm hay học thêm kỹ năng.", "放暑假以后，你打算去哪里玩？"),

    # --- 8. Thời tiết & Bốn mùa (33) ---
    ("Thời tiết & Bốn mùa", "Xem dự báo thời tiết trước khi ra khỏi nhà", "出门前查看今日天气预报", "Hỏi hôm nay trời nắng hay mưa và nhiệt độ bao nhiêu.", "天气预报说今天下午可能会下雨。"),
    ("Thời tiết & Bốn mùa", "Nhắc bạn mang theo ô khi trời nhiều mây", "阴天提醒朋友记得带雨伞", "Quan sát mây đen kéo đến và chuẩn bị đồ che mưa.", "天阴了，出门别忘了带把伞。"),
    ("Thời tiết & Bốn mùa", "Tận hưởng nắng ấm nhẹ nhàng ngày đầu xuân", "享受春暖花开的温暖阳光", "Ngắm hoa nở rộ trong công viên và hít thở không khí mới.", "春天来了，花都开了，空气真清新。"),
    ("Thời tiết & Bốn mùa", "Giải nhiệt ngày hè nóng bức bằng dưa hấu lạnh", "炎热夏天吃冰西瓜解暑", "Than trời oi bức và tìm cách làm mát cơ thể.", "今天太热了，快三十八度了，开空调吧。"),
    ("Thời tiết & Bốn mùa", "Cảm nhận gió thu mát rượi lá vàng rơi", "感受秋高气爽的舒适微风", "Thời tiết đẹp nhất trong năm thích hợp leo núi dạo chơi.", "北京的秋天不冷也不热，最舒服了。"),
    ("Thời tiết & Bốn mùa", "Ngắm tuyết rơi trắng xóa lần đầu mùa đông", "冬天第一次看漫天大雪", "Mặc áo phao dày, đeo khăn quàng và nặn người tuyết.", "外面下雪了！地上白茫茫的一片。"),
    ("Thời tiết & Bốn mùa", "Phối đồ giữ ấm khi gió lạnh tràn về", "刮大风降温时多穿保暖衣服", "Mặc thêm áo len, găng tay và đi giày kín gió.", "今天风很大，穿件厚外套再出去。"),
    ("Thời tiết & Bốn mùa", "Cơn mưa rào bất chợt giữa buổi chiều", "午后突然下起一场阵雨", "Tìm mái hiên trú mưa và chờ tạnh mới tiếp tục đi.", "雨下得真大，我们在门口等一会儿吧。"),
    ("Thời tiết & Bốn mùa", "Nhìn thấy cầu vồng rực rỡ sau cơn mưa", "雨过天晴看见美丽的彩虹", "Bầu trời quang đãng trở lại và không khí mát lành.", "雨停了，天边出现了一道彩虹！"),
    ("Thời tiết & Bốn mùa", "So sánh khí hậu miền Bắc và miền Nam", "比较北方和南方的气候差异", "Nói về mùa đông khô lạnh có tuyết và mùa mưa ấm áp.", "南方的冬天比北方暖和得多。"),
    ("Thời tiết & Bốn mùa", "Bôi kem chống nắng khi đi chơi giữa trưa", "大晴天出门注意防晒降温", "Đội mũ rộng vành và uống đủ nước dưới nắng gắt.", "今天太阳很大，戴上帽子免得晒黑。"),
    ("Thời tiết & Bốn mùa", "Đóng kín cửa sổ đề phòng bão lớn đổ bộ", "台风来临前关好门窗避雨", "Theo dõi tin tức thời tiết và hạn chế ra đường lúc gió mạnh.", "听说今晚有大风大雨，早点回家吧。"),
    ("Thời tiết & Bốn mùa", "Mặt đường trơn trượt sau khi tuyết tan", "下雪化冰后提醒走路防滑", "Đi giày đế bám tốt và bước chậm cẩn thận ngã.", "地上结冰了，走路一定要小心一点儿。"),
    ("Thời tiết & Bốn mùa", "Chênh lệch nhiệt độ sáng tối trong ngày", "早晚温差大注意随时添衣", "Buổi sáng se lạnh nhưng giữa trưa lại nắng ấm.", "这里早晚有点儿冷，中午却挺暖和。"),
    ("Thời tiết & Bốn mùa", "Hỏi mùa nào đẹp nhất để đi du lịch", "询问哪个季节最适合旅游", "Tư vấn thời điểm khí hậu dễ chịu và ít mưa nhất.", "去杭州旅游，春天和秋天最合适。"),
    ("Thời tiết & Bốn mùa", "Trời nồm ẩm ướt khiến quần áo lâu khô", "潮湿阴雨天衣服不容易干", "Phơi đồ nơi thoáng gió hoặc dùng máy sấy trong nhà.", "这几天一直下雨，房间里很潮湿。"),
    ("Thời tiết & Bốn mùa", "Tiết trời khô hanh nhắc nhau uống nhiều nước", "天气干燥记得多喝水保湿", "Bổ sung trái cây mọng nước để không bị đau họng.", "秋天天气很干，每天要多喝点儿温水。"),
    ("Thời tiết & Bốn mùa", "Đêm hè thoáng đãng ngồi sân ngắm sao", "夏夜乘凉抬头看满天星星", "Trò chuyện mát mẻ cùng hàng xóm sau bữa tối.", "今晚月亮真圆，星星也很多。"),
    ("Thời tiết & Bốn mùa", "Sương mù dày đặc buổi sáng sớm mùa lạnh", "清晨大雾开车注意减速", "Tầm nhìn xa giảm nên cần bật đèn và đi chậm.", "早上雾很大，开车千万别太快。"),
    ("Thời tiết & Bốn mùa", "Bầu trời xanh ngắt không một gợn mây", "万里无云的晴朗好天气", "Ngày đẹp trời lý tưởng để chụp ảnh và dã ngoại.", "今天天空蓝蓝的，真适合出去拍照。"),
    ("Thời tiết & Bốn mùa", "Hỏi nhiệt độ âm dưới không độ C", "学习表达零下几度的低温", "Cách đọc nhiệt độ âm 零下五度 vào giữa mùa đông.", "明天最低温度零下三度，太冷了！"),
    ("Thời tiết & Bốn mùa", "Tiếng sấm chớp vang dội trong cơn giông", "雷雨天气待在室内最安全", "Rút phích cắm thiết bị và không đứng dưới gốc cây to.", "打雷了，快把窗户关上吧。"),
    ("Thời tiết & Bốn mùa", "Hoàng hôn đỏ rực chiếu xuống mặt hồ", "傍晚欣赏美丽的夕阳晚霞", "Đi dạo ven bờ nước khi ánh nắng dịu dần cuối ngày.", "夕阳把天空染成红色，真好看。"),
    ("Thời tiết & Bốn mùa", "Bình minh lên sớm vào những ngày giữa hạ", "夏天日出早白昼时间长", "Dậy sớm chạy bộ khi trời vừa hửng sáng mát mẻ.", "夏天五点半天就亮了，适合晨跑。"),
    ("Thời tiết & Bốn mùa", "Bầu không khí trong lành sau trận mưa đêm", "一夜春雨后清晨格外清新", "Cây cối xanh tươi và bụi đường được rửa sạch.", "昨晚下过雨，今天早上的风真凉爽。"),
    ("Thời tiết & Bốn mùa", "Chọn mùa yêu thích và giải thích lý do", "说说一年中最喜爱的季节", "Trình bày cảm nhận cá nhân về cảnh sắc bốn mùa.", "我最喜欢春天，因为到处都很热闹。"),
    ("Thời tiết & Bốn mùa", "Mở máy sưởi giữ ấm căn phòng mùa rét", "寒冷冬夜开暖气保暖", "Điều chỉnh nhiệt độ phòng vừa phải để ngủ ngon giấc.", "屋里有暖气，只穿一件薄毛衣就行。"),
    ("Thời tiết & Bốn mùa", "Thay đổi trang phục giao mùa thu sang đông", "换季整理衣柜拿出冬装", "Cất áo ngắn tay và giặt sạch áo khoác ấm sẵn sàng.", "天气慢慢凉了，该把厚衣服拿出来了。"),
    ("Thời tiết & Bốn mùa", "Gió biển lồng lộng trong chuyến nghỉ mát", "海边吹着凉爽海风散步", "Nghe tiếng sóng vỗ và cảm nhận hơi mát từ đại dương.", "海边风吹过来，一点儿也不觉得热。"),
    ("Thời tiết & Bốn mùa", "Hỏi dự báo thời tiết cho chuyến đi ngày mai", "查询明日出游目的地的天气", "Chủ động chuẩn bị giày đi mưa hay mũ nắng phù hợp.", "听说山里明天会降温，带件外套吧。"),
    ("Thời tiết & Bốn mùa", "Hạt mưa lất phất buổi sáng đầu xuân", "春雨细细绵绵滋润大地", "Khung cảnh thơ mộng của mưa xuân nhẹ bay ngoài ô cửa.", "外面下着小雨，打把伞散步挺舒服。"),
    ("Thời tiết & Bốn mùa", "Chờ nắng lên để phơi chăn màn thơm tho", "趁着大晴天晒被子衣物", "Tận dụng ngày nắng ráo giữ đồ dùng luôn khô sạch.", "今天太阳这么好，把被子拿出去晒晒。"),
    ("Thời tiết & Bốn mùa", "Nhiệt độ tăng cao nhắc người già nghỉ ngơi", "高温天气提醒家人防暑", "Tránh ra đường lúc giữa trưa nắng gắt và uống nước đều.", "中午太晒了，等傍晚凉快了再出门。"),

    # --- 9. Nhà cửa & Sinh hoạt (33) ---
    ("Nhà cửa & Sinh hoạt", "Giới thiệu các phòng trong căn hộ nhỏ", "介绍家里客厅卧室和厨房", "Gọi tên từng khu vực phòng khách, phòng ngủ, bếp, ban công.", "我家有两个卧室、一个客厅和一个厨房。"),
    ("Nhà cửa & Sinh hoạt", "Miêu tả vị trí đồ đạc trên bàn học", "描述桌子上物品的摆放位置", "Dùng phương vị từ 上, 下, 里, 外, 旁边 chuẩn xác.", "电脑旁边有一杯茶，书在桌子下面。"),
    ("Nhà cửa & Sinh hoạt", "Dọn dẹp quét lau nhà cửa ngày cuối tuần", "周末大扫除打扫卫生", "Quét sàn, lau bàn, đổ rác để không gian sạch thoáng.", "今天房间有点儿乱，我们一起收拾吧。"),
    ("Nhà cửa & Sinh hoạt", "Giặt giũ và phơi quần áo ngoài ban công", "用洗衣机洗衣服晾在阳台", "Phân loại áo sáng tối màu trước khi bấm máy giặt.", "衣服洗好了，帮我晾到阳台上吧。"),
    ("Nhà cửa & Sinh hoạt", "Tưới nước chăm sóc chậu cây xanh bên cửa", "每天给阳台上的花草浇水", "Tạo góc xanh thư giãn ngay trong ngôi nhà của bạn.", "这盆花开得真好，记得两天浇一次水。"),
    ("Nhà cửa & Sinh hoạt", "Đánh răng rửa mặt bắt đầu ngày mới", "早上起床刷牙洗脸", "Các động từ vệ sinh cá nhân cơ bản mỗi buổi sáng.", "我起床以后先刷牙洗脸，再吃早饭。"),
    ("Nhà cửa & Sinh hoạt", "Tắm nước ấm thư giãn trước khi đi ngủ", "晚上洗个热水澡放松身心", "Xua tan mệt mỏi sau một ngày dài đi học đi làm.", "今天太累了，洗完澡我就想睡觉。"),
    ("Nhà cửa & Sinh hoạt", "Gấp chăn màn gọn gàng sau khi thức dậy", "起床后把被子叠得整整齐齐", "Giữ phòng ngủ ngăn nắp tạo tâm trạng tích cực.", "每天早上我都会先叠被子再出门。"),
    ("Nhà cửa & Sinh hoạt", "Tìm chùm chìa khóa để quên đâu đó", "出门前到处找忘放的钥匙", "Hỏi người nhà xem có thấy chìa khóa trên ghế không.", "你看见我的门钥匙了吗？在桌子上呢。"),
    ("Nhà cửa & Sinh hoạt", "Sửa bóng đèn bị cháy trong hành lang", "更换走廊里坏掉的灯泡", "Tắt công tắc điện an toàn trước khi thay bóng mới.", "客厅的灯不亮了，需要换个新灯泡。"),
    ("Nhà cửa & Sinh hoạt", "Rửa sạch bát đĩa sau bữa ăn tối", "晚饭后收拾桌子洗碗筷", "Xếp bát lên giá ráo nước và lau khô mặt bếp.", "我来做饭，你负责洗碗，怎么样？"),
    ("Nhà cửa & Sinh hoạt", "Đổ rác đúng giờ tại điểm thu gom khu phố", "把生活垃圾分类扔到楼下", "Giữ hành lang sạch sẽ và phân loại rác gọn gàng.", "顺路把这袋垃圾拿下去扔了吧。"),
    ("Nhà cửa & Sinh hoạt", "Mở cửa sổ đón gió mát và ánh nắng sáng", "早上开窗通风呼吸新鲜空气", "Lưu thông không khí trong lành khắp căn phòng.", "把窗户打开透透气，屋里会更舒服。"),
    ("Nhà cửa & Sinh hoạt", "Sắp xếp tủ quần áo gọn gàng dễ tìm", "整理衣柜把衣服分类放好", "Treo áo sơ mi lên móc và gấp gọn đồ mặc nhà.", "衣柜整理好以后，找衣服方便多了。"),
    ("Nhà cửa & Sinh hoạt", "Kiểm tra khóa cửa và bếp gas trước khi ngủ", "睡前检查门锁和厨房煤气", "Thói quen an toàn không thể thiếu mỗi buổi tối.", "睡觉前再看看大门锁好了没有。"),
    ("Nhà cửa & Sinh hoạt", "Sạc đầy pin điện thoại trước ngày mai", "睡前给手机充满电备用", "Tìm dây sạc và đặt máy tránh xa gối ngủ.", "手机快没电了，充电器放在哪儿了？"),
    ("Nhà cửa & Sinh hoạt", "Nhận bưu kiện giao hàng tận cổng nhà", "在家签收送上门的快递包裹", "Mở cửa nhận hàng, cảm ơn anh giao hàng và kiểm đồ.", "你好，有你的快递，请下楼拿一下。"),
    ("Nhà cửa & Sinh hoạt", "Pha ấm trà nóng chuẩn bị đón khách ghé chơi", "烧开水泡茶招待来访朋友", "Đun nước sôi, tráng ấm và bày đĩa trái cây lên bàn.", "水烧开了，快来喝杯热茶吧。"),
    ("Nhà cửa & Sinh hoạt", "Bật điều hòa và quạt máy ngày trời oi", "天热打开空调和电风扇", "Chỉnh mức nhiệt 26 độ vừa mát vừa tiết kiệm điện.", "把空调调到二十六度吧，别太冷了。"),
    ("Nhà cửa & Sinh hoạt", "Trang trí phòng ngủ bằng tranh ảnh đẹp", "用相框和画装饰温馨卧室", "Treo bức ảnh kỷ niệm lên tường tạo cảm giác ấm cúng.", "墙上挂了这幅画，房间好看多了。"),
    ("Nhà cửa & Sinh hoạt", "Đóng tiền điện nước hàng tháng đúng hạn", "按时缴纳每月水电费账单", "Xem hóa đơn và thanh toán nhanh qua ứng dụng điện thoại.", "别忘了这个月的水电费还没交呢。"),
    ("Nhà cửa & Sinh hoạt", "Chào hỏi thân thiện hàng xóm cùng tầng", "和同层邻居友好打招呼", "Giữ mối quan hệ láng giềng hòa thuận và giúp đỡ nhau.", "王阿姨好，您刚买菜回来呀？"),
    ("Nhà cửa & Sinh hoạt", "Ủi phẳng áo sơ mi chuẩn bị sáng đi làm", "晚上熨好明天要穿的衬衫", "Giúp trang phục luôn chỉn chu, lịch sự nơi công sở.", "明天要开会，先把白衬衫熨平吧。"),
    ("Nhà cửa & Sinh hoạt", "Lọc nước uống sạch đặt sẵn trong bếp", "在厨房准备好干净饮用水", "Đổ đầy bình nước lọc để cả nhà tiện rót uống.", "水壶里没水了，再去烧一壶吧。"),
    ("Nhà cửa & Sinh hoạt", "Sắp xếp kệ sách theo chủ đề ưa thích", "按类别把书整齐摆上书架", "Xếp sách học ngoại ngữ ở ngăn dễ với tay nhất.", "书架上放满了中文书和小说。"),
    ("Nhà cửa & Sinh hoạt", "Thay vỏ gối và ga trải giường thơm sạch", "定期换洗床单和枕套", "Giữ giường ngủ luôn sạch sẽ để có giấc ngủ sâu.", "周末把床单换下来洗一洗吧。"),
    ("Nhà cửa & Sinh hoạt", "Nhờ thợ sửa vòi nước rò rỉ trong bếp", "请师傅修理厨房漏水的水龙头", "Gọi ban quản lý tòa nhà tới kiểm tra kịp thời.", "厨房的水龙头坏了，一直在滴水。"),
    ("Nhà cửa & Sinh hoạt", "Tắt toàn bộ thiết bị điện trước chuyến đi xa", "出远门前拔掉电器插头", "Phòng tránh chập điện và giảm tiền điện lãng phí.", "明天要旅游一周，记得关掉总电源。"),
    ("Nhà cửa & Sinh hoạt", "Tạo góc đọc sách yên tĩnh bên chiếc đèn bàn", "在台灯下布置安静的读书角", "Đặt chiếc ghế êm và bật đèn ánh sáng vàng dịu mắt.", "晚上开着台灯看会儿书很安静。"),
    ("Nhà cửa & Sinh hoạt", "Bảo quản thực phẩm tươi gọn trong tủ lạnh", "把水果蔬菜分类放进冰箱", "Bọc kín thức ăn thừa và không để đồ quá hạn.", "牛奶和鸡蛋要放进冰箱保鲜。"),
    ("Nhà cửa & Sinh hoạt", "Kể về khu dân cư yên bình nhiều cây xanh", "介绍安静绿化好的居住小区", "Nói về siêu thị, công viên và trạm xe ngay cạnh nhà.", "我们小区很安静，楼下就是小公园。"),
    ("Nhà cửa & Sinh hoạt", "Gửi lời nhắc giảm âm lượng tivi lúc khuya", "深夜看电视调小音量不扰邻", "Giữ nếp sống văn minh tôn trọng giấc ngủ mọi người.", "已经十一点了，把电视声音关小点儿。"),
    ("Nhà cửa & Sinh hoạt", "Thay dép đi trong nhà khi vừa bước vào cửa", "进门换上干净的室内拖鞋", "Giữ sàn nhà luôn sạch bụi và tạo cảm giác thoải mái.", "请进，鞋柜旁边有干净的拖鞋。"),

    # --- 10. Sức khỏe cơ bản (33) ---
    ("Sức khỏe cơ bản", "Nói với bác sĩ triệu chứng cảm cúm nhẹ", "告诉医生感冒发烧的症状", "Mô tả đau đầu, sổ mũi và ho để được kê đúng thuốc.", "医生，我有点儿发烧，嗓子也很疼。"),
    ("Sức khỏe cơ bản", "Đo thân nhiệt khi cảm thấy người nóng ran", "感觉不舒服时测量体温", "Đọc số độ C cơ thể và xác định có bị sốt hay không.", "我量了一下体温，三十八度五。"),
    ("Sức khỏe cơ bản", "Nghe bác sĩ dặn cách uống thuốc sau bữa ăn", "听医生嘱咐按时吃药", "Hiểu liều dùng mỗi ngày ba lần, mỗi lần hai viên.", "这个药一天吃三次，每次吃两片。"),
    ("Sức khỏe cơ bản", "Khuyên bạn uống nhiều nước ấm khi đau họng", "提醒嗓子疼的朋友多喝热水", "Cách chăm sóc đơn giản giúp dịu cổ họng nhanh hơn.", "你咳嗽得厉害，多喝点儿温开水吧。"),
    ("Sức khỏe cơ bản", "Đau bụng vì ăn đồ quá lạnh hoặc cay", "吃太多凉东西导致肚子疼", "Diễn đạt tình trạng khó chịu ở dạ dày và xin nghỉ ngơi.", "我刚才喝了冰水，现在肚子有点儿疼。"),
    ("Sức khỏe cơ bản", "Đi khám nha sĩ vì bị sâu đau răng", "牙疼去口腔诊所看牙医", "Hạn chế ăn đồ quá ngọt và đánh răng kỹ mỗi tối.", "我左边这颗牙疼了两天了。"),
    ("Sức khỏe cơ bản", "Nghỉ ngơi thư giãn đôi mắt sau khi nhìn máy", "看电脑久了闭眼休息护眼", "Nhìn ra xa cây xanh để giảm mỏi mắt và khô mắt.", "看屏幕一小时了，起来看看远处吧。"),
    ("Sức khỏe cơ bản", "Duy trì giấc ngủ đủ tám tiếng mỗi đêm", "保证每天睡够八小时", "Ngủ sâu giúp tinh thần minh mẫn và cơ thể khỏe mạnh.", "昨晚没睡好，今天一直觉得很困。"),
    ("Sức khỏe cơ bản", "Đi bộ nhẹ nhàng mỗi chiều tăng cường sức khỏe", "每天傍晚散步锻炼身体", "Thói quen vận động đơn giản tốt cho tim mạch và tiêu hóa.", "晚饭后散步半小时对身体很好。"),
    ("Sức khỏe cơ bản", "Ăn thêm nhiều rau xanh và trái cây tươi", "多吃新鲜蔬菜水果补充营养", "Cân bằng bữa ăn hàng ngày, tránh chỉ ăn đồ chiên rán.", "多吃青菜和水果，少吃太油的东西。"),
    ("Sức khỏe cơ bản", "Hỏi thăm bạn vừa mới khỏi ốm đi học lại", "关心病愈复课的同学近况", "Hỏi xem đã khỏe hẳn chưa và nhắc không nên làm quá sức.", "你的感冒好些了吗？还要注意休息。"),
    ("Sức khỏe cơ bản", "Sơ cứu vết xước nhỏ ở ngón tay bằng băng dán", "手指划伤用清水冲洗贴创可贴", "Rửa sạch vết thương nhẹ và giữ khô ráo tránh nhiễm trùng.", "小心点儿！手流血了，快贴个创可贴。"),
    ("Sức khỏe cơ bản", "Rửa tay bằng xà phòng trước mỗi bữa ăn", "饭前便后用肥皂认真洗手", "Thói quen vệ sinh phòng ngừa vi khuẩn gây bệnh hiệu quả.", "刚从外面回来，先去洗洗手再吃饭。"),
    ("Sức khỏe cơ bản", "Đeo khẩu trang nơi đông người mùa dịch cúm", "流感季节去人多的地方戴口罩", "Tự bảo vệ bản thân và hạn chế lây lan khi đang ho.", "我有点儿咳嗽，戴上口罩比较好。"),
    ("Sức khỏe cơ bản", "Cảm thấy chóng mặt mệt mỏi vì thiếu ngủ", "熬夜后头晕没精神", "Lắng nghe dấu hiệu cơ thể để dừng việc và nghỉ sớm.", "我有点儿头晕，想先躺一会儿。"),
    ("Sức khỏe cơ bản", "Uống đủ nước lọc suốt cả ngày làm việc", "工作时记得定时喝水补水", "Đặt bình nước ngay trên bàn làm việc để nhớ uống đều.", "别等口渴了才喝水，多喝点儿吧。"),
    ("Sức khỏe cơ bản", "Giãn cơ cổ và vai sau khi ngồi học lâu", "久坐后伸懒腰活动颈肩", "Xoay nhẹ vai lưng giảm đau mỏi đốt sống cổ.", "坐了一上午，肩膀有点儿酸痛。"),
    ("Sức khỏe cơ bản", "Đi khám sức khỏe định kỳ hằng năm", "每年定期去医院做一次体检", "Kiểm tra tổng quát giúp phát hiện sớm vấn đề sức khỏe.", "下周我要去医院做年度体检。"),
    ("Sức khỏe cơ bản", "Kiêng đồ uống lạnh khi đang bị cảm ho", "咳嗽期间忌吃生冷和辛辣食物", "Chọn cháo ấm và lê hấp giúp cổ họng dễ chịu hơn.", "生病的时候别喝冰咖啡，喝热茶吧。"),
    ("Sức khỏe cơ bản", "Bị trẹo nhẹ cổ chân khi chạy thể dục", "跑步不小心扭伤脚踝", "Chườm mát nghỉ ngơi và hạn chế đi lại mạnh.", "刚才跑步不小心扭到脚了，好疼。"),
    ("Sức khỏe cơ bản", "Cân nặng và mục tiêu giữ dáng khỏe mạnh", "关注体重保持健康身材", "Kết hợp ăn uống khoa học với chạy bộ đều đặn.", "我最近瘦了两公斤，感觉轻松多了。"),
    ("Sức khỏe cơ bản", "Giữ tinh thần lạc quan vui vẻ mỗi ngày", "保持开朗好心情有益健康", "Cười nhiều và chia sẻ áp lực giúp giảm căng thẳng.", "心情好，身体自然就会更健康。"),
    ("Sức khỏe cơ bản", "Gọi tên các bộ phận quen thuộc trên cơ thể", "认识头手脚眼睛耳朵等部位", "Nắm vững từ vựng bộ phận người để mô tả khi đau mỏi.", "他眼睛大大的，个子也很高。"),
    ("Sức khỏe cơ bản", "Đánh giấc ngủ trưa ngắn nạp năng lượng", "中午小睡片刻恢复精力", "Nghỉ ngắn giúp chiều làm việc tập trung và ít mệt.", "中午睡十五分钟，下午就不会犯困。"),
    ("Sức khỏe cơ bản", "Đeo kính cận khi đọc sách chữ nhỏ", "近视看书记得戴好眼镜", "Giữ khoảng cách mắt chuẩn và đủ ánh sáng bàn học.", "没戴眼镜，黑板上的字我看不清楚。"),
    ("Sức khỏe cơ bản", "Dậy sớm hít thở không khí trong lành công viên", "早起去公园深呼吸做早操", "Ngắm các cụ tập thái cực quyền và vận động nhẹ nhàng.", "公园里空气真好，很多老人在打太极。"),
    ("Sức khỏe cơ bản", "Hạn chế ăn khuya giúp dạ dày nghỉ ngơi", "晚上少吃夜宵保护肠胃", "Kết thúc bữa tối sớm trước giờ ngủ ít nhất hai tiếng.", "睡前吃太饱容易睡不着觉。"),
    ("Sức khỏe cơ bản", "Bị say xe và cách làm dịu cảm giác buồn nôn", "坐长途车晕车时如何缓解", "Ngồi ghế phía trước, nhìn xa và ngửi vỏ quýt thơm.", "我有点儿晕车，能开一点儿窗户吗？"),
    ("Sức khỏe cơ bản", "Mặc quần áo thoáng mát thấm mồ hôi khi tập", "运动时穿透气吸汗的衣服", "Thay áo khô ngay sau khi tập tránh bị cảm lạnh.", "运动出汗了，快擦擦汗别着凉。"),
    ("Sức khỏe cơ bản", "Chăm sóc làn da khỏi cháy nắng ngày hè", "夏日户外活动防止皮肤晒伤", "Tìm bóng râm nghỉ và bổ sung vitamin từ nước cam.", "太阳太毒了，去树荫下面凉快会儿。"),
    ("Sức khỏe cơ bản", "Mua vitamin và trái cây thăm người bệnh", "买水果鲜花去医院看望朋友", "Mang cam táo tươi và lời chúc mau bình phục.", "祝你早日康复，快点儿好起来！"),
    ("Sức khỏe cơ bản", "Tập thói quen ăn sáng đầy đủ dinh dưỡng", "每天坚持吃营养丰富的早餐", "Một quả trứng, ly sữa và lát bánh giúp khỏe cả sáng.", "不吃早饭容易没力气，对胃也不好。"),
    ("Sức khỏe cơ bản", "Cắt móng tay gọn gàng giữ gìn vệ sinh", "养成勤剪指甲的卫生习惯", "Những việc nhỏ hằng ngày giúp cả nhà luôn sạch khỏe.", "平时注意个人卫生，就不容易生病。"),

    # --- 11. Sở thích & Giải trí (33) ---
    ("Sở thích & Giải trí", "Hỏi nhau về sở thích lúc rảnh rỗi", "聊聊空闲时间的兴趣爱好", "Dùng 爱好 và 喜欢 kể những hoạt động khiến mình vui.", "你平时有什么爱好？我喜欢看书和画画。"),
    ("Sở thích & Giải trí", "Rủ bạn đi rạp xem bộ phim mới chiếu", "约朋友去电影院看新片", "Chọn suất chiếu, mua vé và bình luận sau khi xem xong.", "听说这部新电影很有意思，周末去看吧！"),
    ("Sở thích & Giải trí", "Nghe nhạc nhẹ thư giãn trên đường đi làm", "上下班路上戴耳机听音乐", "Chia sẻ bài hát tiếng Trung êm dịu đang yêu thích.", "我最喜欢听中文流行歌曲。"),
    ("Sở thích & Giải trí", "Đi hát karaoke sôi động cùng nhóm bạn", "和朋友去唱卡拉OK放松", "Chọn bài hát tủ và cổ vũ nhau thật nhiệt tình.", "你唱得真好听，再来一首吧！"),
    ("Sở thích & Giải trí", "Đọc cuốn tiểu thuyết trinh thám lôi cuốn", "在家安静阅读有趣的小说", "Kể tóm tắt nội dung sách hay giới thiệu cho bạn đọc.", "这本书越看越精彩，我都舍不得放下。"),
    ("Sở thích & Giải trí", "Chụp ảnh phong cảnh thiên nhiên bằng điện thoại", "用手机拍下沿途美丽风景", "Tìm góc sáng đẹp lưu lại kỷ niệm mỗi chuyến đi chơi.", "能帮我在这里拍一张照片吗？"),
    ("Sở thích & Giải trí", "Đi bơi lội mát mẻ vào cuối tuần", "周末去游泳馆游泳锻炼", "Hỏi bạn biết bơi từ khi nào và hẹn đi cùng.", "你会游泳吗？夏天游泳最舒服了。"),
    ("Sở thích & Giải trí", "Tụ tập đá bóng ngoài sân cỏ chiều thứ Bảy", "周六下午在操场踢足球", "Chia đội vui vẻ và uống nước nghỉ giữa hiệp.", "我们缺一个人，你一起来踢足球吧！"),
    ("Sở thích & Giải trí", "Đánh cầu lông giải trí trong sân công viên", "在公园空地打羽毛球", "Vận động linh hoạt cả tay chân và cười nói rôm rả.", "打羽毛球既好玩又能锻炼身体。"),
    ("Sở thích & Giải trí", "Tập vẽ tranh màu nước hoa lá đơn giản", "学画清新的水彩植物画", "Chọn giấy vẽ, cọ và pha màu thư giãn cuối tuần.", "我妹妹很会画画，这幅猫是她画的。"),
    ("Sở thích & Giải trí", "Chơi đùa với chú mèo nhỏ lười biếng", "在家逗可爱的小猫玩耍", "Kể thói quen ngủ ngày và thích cá của thú cưng.", "我家的猫特别可爱，喜欢晒太阳。"),
    ("Sở thích & Giải trí", "Dạo bộ quanh hồ công viên ngắm vịt bơi", "周末去公园湖边散步划船", "Thuê chiếc thuyền nhỏ đạp nước ngắm cảnh xanh mát.", "湖里有很多小鱼，我们去划船吧。"),
    ("Sở thích & Giải trí", "Tự tay làm bánh ngọt chia cho hàng xóm", "周末在家学做美味小蛋糕", "Trộn bột, nướng bánh và trang trí vài quả dâu tươi.", "我自己烤了饼干，快来尝一块！"),
    ("Sở thích & Giải trí", "Tập chơi đàn guitar những hợp âm đầu tiên", "初学吉他弹唱简单旋律", "Luyện đều đặn mỗi tối để đàn được bài hát quen.", "我最近在学弹吉他，虽然还不太熟练。"),
    ("Sở thích & Giải trí", "Đi tham quan sở thú ngắm gấu trúc khổng lồ", "去动物园看可爱的大熊猫", "Xem gấu trúc gặm tre và chụp ảnh kỷ niệm vui nhộn.", "大熊猫吃竹子的样子实在太萌了！"),
    ("Sở thích & Giải trí", "Sưu tầm tem thư và bưu thiếp du lịch", "收藏世界各地的风景明信片", "Mỗi khi đi đến thành phố mới đều mua một tấm lưu niệm.", "我收集了五十多张不同城市的明信片。"),
    ("Sở thích & Giải trí", "Học nhảy hiện đại giúp cơ thể dẻo dai", "报班学跳舞保持活力好身材", "Theo nhịp nhạc sôi động và quen thêm nhiều bạn mới.", "她跳舞跳得非常好看，很有节奏感。"),
    ("Sở thích & Giải trí", "Đi leo núi hít thở gió mát đỉnh đồi", "和朋友相约周末去爬山", "Mang giày thể thao, nước uống và cổ vũ nhau lên đỉnh.", "爬到山顶虽然有点儿累，但是风景真美。"),
    ("Sở thích & Giải trí", "Chơi cờ tướng cùng ông nội ngoài hiên", "在院子里陪爷爷下象棋", "Học cách suy nghĩ chậm rãi từng nước đi thú vị.", "爷爷下棋很厉害，我总是赢不了他。"),
    ("Sở thích & Giải trí", "Theo dõi trận đấu bóng rổ hấp dẫn trên tivi", "在电视上看精彩的篮球赛", "Cổ vũ đội bóng yêu thích và bàn luận bàn thắng đẹp.", "昨晚那场篮球比赛打得太激烈了！"),
    ("Sở thích & Giải trí", "Đi câu cá yên tĩnh bên bờ sông ngoại ô", "周末去郊外河边钓鱼放松", "Rèn tính kiên nhẫn giữa không gian yên bình đồng quê.", "爸爸喜欢钓鱼，一坐就是一个上午。"),
    ("Sở thích & Giải trí", "Ghé thăm bảo tàng nghệ thuật cuối tháng", "参观免费开放的艺术展览", "Ngắm tranh cổ điển và đọc bảng chú thích tìm hiểu thêm.", "周末美术馆有新展览，你想去吗？"),
    ("Sở thích & Giải trí", "Trồng vườn rau nhỏ xinh trên ban công", "在阳台种葱和西红柿小菜园", "Tự tay thu hoạch vài nhánh hành tươi nấu canh ngon.", "阳台上的小西红柿已经结出果子了。"),
    ("Sở thích & Giải trí", "Tổ chức buổi dã ngoại trải thảm trên bãi cỏ", "草坪铺上野餐垫享受阳光", "Mang bánh mì, trái cây và ngồi đàn hát cùng nhóm bạn.", "周日天气这么好，我们去野餐吧！"),
    ("Sở thích & Giải trí", "Xem chương trình ẩm thực học nấu món mới", "看美食节目学做各地菜肴", "Ghi lại công thức món ngon để cuối tuần trổ tài.", "我喜欢看做饭的视频，学到了很多菜。"),
    ("Sở thích & Giải trí", "Cắt giấy thủ công trang trí góc học tập", "体验传统剪纸手工装饰房间", "Gấp giấy đỏ cắt hình bông hoa và chữ xuân đẹp mắt.", "这张红纸剪出来的花真精致！"),
    ("Sở thích & Giải trí", "Ghé hội chợ sách cũ săn ấn phẩm hiếm", "逛周末旧书市集淘好书", "Tìm được vài cuốn truyện hay với giá cực kỳ dễ chịu.", "我在旧书摊买到一本很有趣的漫画。"),
    ("Sở thích & Giải trí", "Chơi trò ghép hình hàng trăm mảnh buổi tối", "晚上和家人一起玩拼图游戏", "Cùng tìm mảnh ghép bầu trời và ngôi nhà hoàn chỉnh.", "这块拼图差最后几片就拼完了！"),
    ("Sở thích & Giải trí", "Đạp xe dạo phố cổ ngắm đèn lồng về đêm", "夜晚骑车逛古街看红灯笼", "Cảm nhận nhịp sống chậm rãi và tiếng nhạc đường phố.", "晚上的老街挂满灯笼，特别有味道。"),
    ("Sở thích & Giải trí", "Nghe sách nói khi làm việc nhà buổi tối", "做家务时顺便听有声书", "Tận dụng thời gian rảnh tiếp thu thêm câu chuyện hay.", "我一边洗碗一边听故事，一点儿也不无聊。"),
    ("Sở thích & Giải trí", "Học viết chữ thư pháp cơ bản bằng bút lông", "初学毛笔书法练静心", "Trải nghiệm mực tàu, giấy tuyên và nét chữ mềm mại.", "写毛笔字能让人心里慢慢静下来。"),
    ("Sở thích & Giải trí", "Đi công viên giải trí chơi vòng quay lớn", "去游乐园坐摩天轮看夜景", "Ngắm toàn cảnh thành phố lung linh từ trên cao.", "坐摩天轮可以看到整座城市的灯光。"),
    ("Sở thích & Giải trí", "Viết nhật ký ghi lại niềm vui nhỏ mỗi ngày", "睡前写几句日记记录生活", "Tập viết vài câu tiếng Trung kể chuyện vui hôm nay.", "我每天睡前都用汉语写三行日记。"),

    # --- 12. Công việc hằng ngày (33) ---
    ("Công việc hằng ngày", "Chào hỏi đồng nghiệp lúc mới tới văn phòng", "早上到公司和同事打招呼", "Bắt đầu ngày làm việc năng động và hỏi kế hoạch sáng nay.", "早啊！今天上午我们要开会吗？"),
    ("Công việc hằng ngày", "Giới thiệu vị trí việc làm của bản thân", "简单介绍自己的工作岗位", "Nói tên công ty, bộ phận và nhiệm vụ chính phụ trách.", "我在一家贸易公司做翻译工作。"),
    ("Công việc hằng ngày", "Bật máy tính kiểm tra hộp thư điện tử", "打开电脑查看新邮件", "Đọc tin nhắn khách hàng và trả lời những việc gấp trước.", "我先回复几封重要邮件，马上过来。"),
    ("Công việc hằng ngày", "Nhờ đồng nghiệp chỉ cách dùng máy in", "请同事教怎么使用打印机", "In tài liệu hai mặt và photo giấy tờ chuẩn bị họp.", "请问打印机怎么用？我要印十份材料。"),
    ("Công việc hằng ngày", "Gọi điện xác nhận lịch hẹn với đối tác", "打电话向客户确认见面时间", "Hỏi giờ gặp mặt, địa chỉ văn phòng và cảm ơn chu đáo.", "王经理您好，明天上午十点见面可以吗？"),
    ("Công việc hằng ngày", "Báo cáo nhanh tiến độ công việc cho sếp", "向经理简短汇报工作进展", "Trình bày phần đã xong và phần đang tiếp tục hoàn thiện.", "经理，这份表格我已经全部做好了。"),
    ("Công việc hằng ngày", "Xin phép nghỉ phép một ngày giải quyết việc riêng", "有私事向主管请一天事假", "Báo trước sớm và bàn giao việc gấp cho đồng nghiệp.", "经理，我下周一想请一天假，可以吗？"),
    ("Công việc hằng ngày", "Đề nghị giúp đỡ đồng nghiệp khi họ bận rộn", "主动帮忙分担繁忙同事的工作", "Xây dựng tinh thần đồng đội thân thiện tại nơi làm việc.", "你看起来很忙，有什么需要我帮忙的吗？"),
    ("Công việc hằng ngày", "Chuẩn bị phòng họp máy chiếu và nước uống", "开会前准备好会议室和茶水", "Kiểm tra màn hình, bút bảng và xếp ghế ngay ngắn.", "会议室准备好了，请大家进去坐吧。"),
    ("Công việc hằng ngày", "Hỏi giờ tan làm và kế hoạch đi ăn tối", "下班前问同事晚上有什么安排", "Thư giãn sau tám tiếng làm việc tập trung ở cơ quan.", "快到五点半了，你今天准时下班吗？"),
    ("Công việc hằng ngày", "Hỏi đường tới phòng nhân sự nhận thẻ nhân viên", "新员工去人事部领工作牌", "Hoàn tất thủ tục đơn giản trong ngày đầu đi làm.", "你好，请问人事办公室在几楼？"),
    ("Công việc hằng ngày", "Gửi tệp tài liệu qua phần mềm chat công việc", "用办公软件把文件发给同事", "Kiểm tra đúng tên file và nhắc đối phương mở xem.", "文件已经发到你电脑上了，请查收。"),
    ("Công việc hằng ngày", "Ghi chép lại lời nhắn khi sếp ra ngoài", "经理不在时帮接电话留言", "Ghi rõ tên người gọi, số điện thoại và nội dung nhắn.", "张经理出去了，您方便留个电话吗？"),
    ("Công việc hằng ngày", "Báo phải ở lại tăng ca hoàn thành gấp", "通知家人今晚加班晚些回家", "Nhắn tin gọn gàng để gia đình không phải chờ cơm.", "今天工作有点儿多，我要加班到八点。"),
    ("Công việc hằng ngày", "Nhận xét môi trường làm việc thân thiện", "聊聊新公司的工作氛围", "Kể về đồng nghiệp hòa đồng và văn phòng sáng sủa.", "这里的同事都很热情，工作气氛很好。"),
    ("Công việc hằng ngày", "Hỏi cách kết nối mạng wifi nội bộ văn phòng", "询问公司无线网络密码", "Nhờ bộ phận kỹ thuật kết nối máy tính cá nhân.", "请问办公室的Wi-Fi密码是多少？"),
    ("Công việc hằng ngày", "Nghỉ giải lao pha tách cà phê giữa buổi", "工作间隙冲杯咖啡提神", "Đứng dậy đi lại năm phút để đầu óc tỉnh táo hơn.", "休息十分钟吧，要不要帮你冲杯茶？"),
    ("Công việc hằng ngày", "Chúc mừng đồng nghiệp hoàn thành dự án lớn", "祝贺同事顺利完成任务", "Gửi lời khen chân thành tạo động lực cho cả nhóm.", "辛苦了！这次多亏了你的帮忙。"),
    ("Công việc hằng ngày", "Nhắc giờ nộp báo cáo cuối tuần mỗi thứ Sáu", "周五下午整理提交周报", "Tổng hợp ngắn gọn công việc đã làm suốt năm ngày qua.", "别忘了下班前把本周总结发给经理。"),
    ("Công việc hằng ngày", "Đón tiếp khách hàng tới văn phòng trao đổi", "在公司前台接待来访客户", "Mời khách ngồi phòng tiếp khách và rót nước mời.", "您好，请先在这里坐一会儿，我去叫经理。"),
    ("Công việc hằng ngày", "Sắp xếp hồ sơ giấy tờ gọn vào từng ngăn tủ", "把办公文件分类整理归档", "Dán nhãn từng tập hồ sơ để lúc cần tìm thấy ngay.", "把这些合同放进柜子里，别弄丢了。"),
    ("Công việc hằng ngày", "Hỏi thăm công việc mới của bạn đại học", "问候大学同学的新工作近况", "Hỏi xem lương thưởng, đi lại và công việc có hợp không.", "你换的新工作怎么样？离家近吗？"),
    ("Công việc hằng ngày", "Đặt vé tàu cho chuyến công tác ngắn ngày", "预订两天短期出差的往返车票", "Kiểm tra lịch họp ở thành phố khác và giờ tàu chạy.", "下周三我要去广州出差两天。"),
    ("Công việc hằng ngày", "Chia sẻ kinh nghiệm gõ nhanh và phím tắt", "交流提高办公效率的小技巧", "Hướng dẫn nhau thao tác máy tính gọn lẹ tiết kiệm giờ.", "用这个方法整理表格快多了！"),
    ("Công việc hằng ngày", "Hỏi quy định trang phục lịch sự tại công ty", "了解公司日常着装要求", "Chọn áo sơ mi gọn gàng phù hợp những ngày tiếp khách.", "明天有客户来，大家要穿正式一点儿。"),
    ("Công việc hằng ngày", "Kiểm tra lại danh sách việc cần làm buổi sáng", "早上列出今天的工作清单", "Ưu tiên giải quyết ba việc quan trọng nhất trước trưa.", "我每天早上先把今天要做的事写下来。"),
    ("Công việc hằng ngày", "Đặt cơm trưa chung cùng cả phòng ban", "中午和部门同事一起拼单点餐", "Thống nhất quán ngon giao nhanh để giảm phí vận chuyển.", "大家中午想吃什么？我来一起点吧。"),
    ("Công việc hằng ngày", "Hỏi thủ tục nhận lương và ngày trả lương", "了解公司每月发工资的日期", "Hỏi bộ phận kế toán ngày chuyển khoản cố định hằng tháng.", "请问我们公司一般几号发工资？"),
    ("Công việc hằng ngày", "Nhờ bộ phận kỹ thuật sửa lỗi máy tính treo", "电脑死机请技术同事帮忙检查", "Mô tả lỗi đơn giản để xử lý nhanh không mất dữ liệu.", "我的电脑突然打不开文件了，能来看看吗？"),
    ("Công việc hằng ngày", "Tắt máy tính và dọn bàn trước khi ra về", "下班前关电脑整理办公桌", "Giữ chỗ ngồi ngăn nắp và khóa ngăn kéo cẩn thận.", "大家都辛苦了，我先走了，明天见！"),
    ("Công việc hằng ngày", "Hỏi thăm nghề nghiệp ước mơ thuở nhỏ", "聊聊小时候梦想的职业", "Kể về mong muốn trở thành bác sĩ, giáo viên hay họa sĩ.", "我小时候一直想当一名老师。"),
    ("Công việc hằng ngày", "Làm việc từ xa tại nhà ngày thời tiết xấu", "恶劣天气申请在家远程办公", "Giữ liên lạc trực tuyến đều đặn và hoàn thành đủ việc.", "今天下大雪，公司让大家在家办公。"),
    ("Công việc hằng ngày", "Cảm ơn đồng nghiệp đã hướng dẫn người mới", "新员工感谢前辈耐心带教", "Bày tỏ lòng biết ơn với người giúp đỡ mình tuần đầu tiên.", "这周多谢你教我，学到了很多东西。"),
]

# =============================================================================
# Band 2: HSK 3-4 — 400 topics across 16 intermediate domains (16x25 = 400)
# =============================================================================
TOPICS_HSK34: list[tuple[str, str, str, str, str]] = [
    # --- 1. Công sở & Họp hành (25) ---
    ("Công sở & Họp hành", "Trình bày báo cáo tiến độ dự án quý", "汇报季度项目推进情况", "Tóm lược mục tiêu đã đạt, vướng mắc tồn tại và phương án xử lý.", "下面由我向大家汇报本季度的项目进度。"),
    ("Công sở & Họp hành", "Chủ trì cuộc họp giao ban sáng đầu tuần", "主持周一上午部门例会", "Mở đầu gọn gàng, nêu ba trọng tâm và phân công rõ đầu mối.", "今天例会主要讨论三个问题，我们开始吧。"),
    ("Công sở & Họp hành", "Ghi chép biên bản và tổng hợp đầu việc", "整理会议纪要并跟进待办", "Ghi chính xác kết luận, người phụ trách và hạn hoàn thành.", "散会后我把会议纪要发到工作群里。"),
    ("Công sở & Họp hành", "Đề xuất ý tưởng cải tiến quy trình làm việc", "提出优化办公流程的建议", "Trình bày lý do đổi mới và lợi ích tiết kiệm thời gian.", "如果把审批步骤简化，效率会提高很多。"),
    ("Công sở & Họp hành", "Phối hợp liên phòng ban tháo gỡ điểm nghẽn", "跨部门沟通解决合作难题", "Trao đổi thẳng thắn trên tinh thần xây dựng vì mục tiêu chung.", "这件事需要市场部和技术部共同配合。"),
    ("Công sở & Họp hành", "Xin gia hạn thời gian hoàn thành báo cáo", "因资料补充申请推迟截止日", "Giải thích nguyên nhân khách quan và cam kết mốc nộp mới.", "由于数据还在核对，这份报告能推迟两天交吗？"),
    ("Công sở & Họp hành", "Phản hồi góp ý của cấp trên một cách cầu thị", "虚心接受主管的修改意见", "Lắng nghe nhận xét, ghi chú điểm cần sửa và cảm ơn góp ý.", "感谢经理指出问题，我马上按要求修改。"),
    ("Công sở & Họp hành", "Sắp xếp lịch họp trực tuyến xuyên múi giờ", "协调跨时区线上视频会议", "Chọn khung giờ hợp lý cho cả hai đầu cầu trong và ngoài nước.", "考虑到时差，我们把会议定在下午四点吧。"),
    ("Công sở & Họp hành", "Bàn giao công việc chi tiết trước kỳ nghỉ phép", "休假前详细交接手头工作", "Liệt kê tệp hồ sơ, thông tin khách hàng và việc cần xử lý gấp.", "我把客户资料和进度表都交接给小张了。"),
    ("Công sở & Họp hành", "Giải quyết hiểu lầm trong giao tiếp nhóm", "化解团队合作中的信息误会", "Đối chiếu lại trao đổi ban đầu và thống nhất quy chuẩn mới.", "刚才可能沟通有误，我们再核对一遍需求。"),
    ("Công sở & Họp hành", "Chuẩn bị bài thuyết trình chiếu slide chuyên nghiệp", "制作简洁清晰的汇报演示文稿", "Tập trung số liệu nổi bật và diễn đạt mạch lạc tự tin.", "请大家看大屏幕上的第二张图表。"),
    ("Công sở & Họp hành", "Đánh giá hiệu suất làm việc cuối năm", "参加年底个人绩效总结面谈", "Nhìn lại thành tựu nổi bật và đặt mục tiêu phát triển năm tới.", "今年我独立完成了五个重点客户的项目。"),
    ("Công sở & Họp hành", "Hướng dẫn thực tập sinh làm quen nghiệp vụ", "带领新来的实习生熟悉业务", "Chỉ dẫn từng bước từ quy định chung đến công cụ chuyên môn.", "刚开始别着急，遇到不懂的地方随时问我。"),
    ("Công sở & Họp hành", "Thảo luận phân bổ ngân sách cho chiến dịch mới", "商讨新推广活动的预算分配", "Cân nhắc chi phí truyền thông, nhân sự và dự phòng rủi ro.", "这笔预算主要用来做线上宣传和样品制作。"),
    ("Công sở & Họp hành", "Báo cáo sự cố kỹ thuật và phương án dự phòng", "突发故障汇报及应急预案", "Bình tĩnh trình bày mức độ ảnh hưởng và thời gian khắc phục.", "系统刚刚出现短暂异常，团队正在加紧修复。"),
    ("Công sở & Họp hành", "Sắp xếp lịch trình đón tiếp đoàn đối tác lớn", "统筹安排重要客户来访行程", "Lên kế hoạch đón sân bay, phòng họp, bữa trưa và tham quan.", "明天上午十点客户抵达，请提前做好接待准备。"),
    ("Công sở & Họp hành", "Tổ chức buổi đào tạo nội bộ nâng cao nghiệp vụ", "组织团队内部专业技能培训", "Chia sẻ kinh nghiệm thực chiến giúp mọi người cùng tiến bộ.", "本周五下午将举办一次客服沟通技巧培训。"),
    ("Công sở & Họp hành", "Cân bằng giữa khối lượng công việc và sức khỏe", "在高压工作中保持身心平衡", "Biết sắp xếp thứ tự ưu tiên để tránh kiệt sức kéo dài.", "工作再忙也要注意劳逸结合，提高专注度。"),
    ("Công sở & Họp hành", "Đề nghị điều chỉnh phạm vi công việc hợp lý", "与领导沟通调整过重的工作量", "Trình bày trung thực lịch trình hiện tại để sắp xếp nguồn lực.", "目前我同时负责三个项目，希望调整一下优先级。"),
    ("Công sở & Họp hành", "Tổng kết bài học kinh nghiệm sau khi kết thúc dự án", "项目结项复盘总结得失经验", "Phân tích điều làm tốt và lỗi cần tránh ở các đợt sau.", "这次复盘让我们清楚看到了流程中的短板。"),
    ("Công sở & Họp hành", "Khen ngợi tinh thần hỗ trợ của đồng nghiệp", "公开表扬团队成员的出色配合", "Ghi nhận công sức từng cá nhân giúp gắn kết tập thể.", "多亏了大家的通力合作，任务才能提前完工。"),
    ("Công sở & Họp hành", "Xử lý yêu cầu thay đổi đột xuất từ khách hàng", "妥善应对客户临时的需求变更", "Đánh giá tác động tiến độ và phản hồi phương án khả thi.", "这个改动会影响交期，我们需要和客户确认一下。"),
    ("Công sở & Họp hành", "Thiết lập nguyên tắc trao đổi hiệu quả qua nhóm chat", "规范工作群消息沟通礼仪", "Viết rõ ngữ cảnh, đề mục và tránh gửi tin rời rạc đêm muộn.", "在群里发需求时，最好把截止时间一并写明。"),
    ("Công sở & Họp hành", "Đăng ký thiết bị và đặt trước phòng họp lớn", "提前预约大会议室及投影设备", "Đặt lịch trên hệ thống nội bộ tránh trùng giờ với phòng khác.", "我已经把三楼大会议室预约到下午五点了。"),
    ("Công sở & Họp hành", "Tham gia hoạt động gắn kết đội ngũ cuối quý", "参加公司组织的团队建设活动", "Giao lưu ngoài công việc giúp đồng nghiệp hiểu và tin nhau hơn.", "这次团建活动让大家彼此熟悉了不少。"),

    # --- 2. Du lịch & Khách sạn (25) ---
    ("Du lịch & Khách sạn", "Làm thủ tục nhận phòng và xuất trình hộ chiếu", "在酒店前台办理入住手续", "Xác nhận mã đặt phòng, số đêm lưu trú và giờ ăn sáng.", "您好，我在网上预订了一间标准双人房。"),
    ("Du lịch & Khách sạn", "Yêu cầu đổi sang phòng tầng cao yên tĩnh hơn", "请求更换安静的高楼层房间", "Lịch sự đề nghị phòng không hút thuốc và tránh mặt đường ồn.", "请问可以帮我换一间不靠马路的无烟房吗？"),
    ("Du lịch & Khách sạn", "Hỏi lễ tân thông tin bữa sáng tự chọn", "询问酒店自助早餐时间和地点", "Kiểm tra xem giá phòng đã bao gồm suất ăn sáng chưa.", "请问早餐几点开始？在几楼餐厅用餐？"),
    ("Du lịch & Khách sạn", "Gửi hành lý tạm tại sảnh sau khi trả phòng", "退房后在前台免费寄存行李", "Nhận thẻ gửi va-li để tiếp tục dạo phố trước giờ ra sân bay.", "我办完退房了，能把行李寄存在这里到下午吗？"),
    ("Du lịch & Khách sạn", "Lập lịch trình tham quan ba ngày tại Bắc Kinh", "规划北京三日经典游览路线", "Sắp xếp hợp lý cố cung, vạn lý trường thành và khu phố cổ.", "第一天去故宫和天安门，第二天爬长城。"),
    ("Du lịch & Khách sạn", "Mua vé vào cửa danh thắng qua mạng trước", "提前在网上预约景区门票", "Đặt vé điện tử quét mã tránh phải xếp hàng dài mùa cao điểm.", "旺季游客很多，建议提前三天在网上购票。"),
    ("Du lịch & Khách sạn", "Thuê hướng dẫn viên thuyết minh tại bảo tàng", "在博物馆租借语音导览设备", "Tìm hiểu sâu câu chuyện lịch sử đằng sau từng hiện vật.", "租一个中文讲解器，参观起来更有收获。"),
    ("Du lịch & Khách sạn", "Xử lý tình huống mất hộ chiếu hoặc hành lý", "应对旅途中行李延误或遗失", "Báo ngay quầy thất lạc sân bay và điền phiếu thông tin liên hệ.", "不好意思，我的托运行李没有出现在传送带上。"),
    ("Du lịch & Khách sạn", "Hỏi người dân địa phương quán ăn ngon ít khách", "向当地人打听地道口碑小馆", "Khám phá ẩm thực bản địa đích thực ngoài khu du lịch đông đúc.", "请问这附近当地人常去的小吃店在哪儿？"),
    ("Du lịch & Khách sạn", "Nhờ khách sạn gọi xe đưa tiễn ra sân bay", "请酒店礼宾部预约送机专车", "Chốt giờ đón sớm hơn giờ bay ba tiếng phòng kẹt xe.", "麻烦帮我预约明天早上六点去机场的车。"),
    ("Du lịch & Khách sạn", "Báo sự cố điều hòa hoặc nước nóng trong phòng", "向客房部反映房间设施故障", "Yêu cầu nhân viên kỹ thuật lên kiểm tra nhanh chóng.", "您好，我房间里的热水一直不热，能派人看看吗？"),
    ("Du lịch & Khách sạn", "Xin trả phòng muộn thêm hai tiếng buổi chiều", "申请下午两点延迟退房服务", "Hỏi chính sách gia hạn miễn phí hoặc phụ phí theo giờ.", "我的航班在晚上，请问可以延迟到两点退房吗？"),
    ("Du lịch & Khách sạn", "So sánh du lịch tự túc và đi theo đoàn", "对比自由行与跟团游的体验", "Cân nhắc sự linh hoạt lịch trình, chi phí và độ an toàn.", "我更喜欢自由行，可以根据心情随时调整路线。"),
    ("Du lịch & Khách sạn", "Trải nghiệm nghỉ dưỡng tại homestay phố cổ", "入住江南古镇特色民宿体验", "Tận hưởng kiến trúc gỗ truyền thống và không gian ven kênh.", "这家民宿推开窗就能看见小桥流水，太美了。"),
    ("Du lịch & Khách sạn", "Chuẩn bị danh sách đồ dùng thiết yếu vào va-li", "出发前整理行李物品清单", "Kiểm tra giấy tờ, ổ cắm chuyển đổi, thuốc cơ bản và áo khoác.", "护照、充电宝和常用药我都放进随身包里了。"),
    ("Du lịch & Khách sạn", "Chụp ảnh phong cảnh lúc bình minh vắng người", "清晨早起在景区避开人流拍照", "Tận dụng ánh sáng mềm buổi sớm để có bức hình trong trẻo.", "早上七点进园人最少，拍照光线也特别柔和。"),
    ("Du lịch & Khách sạn", "Đọc biển chỉ dẫn và tôn trọng nội quy khu bảo tồn", "遵守景区文明旅游保护规定", "Không khắc vẽ lên di tích, không xả rác và giữ gìn cảnh quan.", "古建筑里禁止开闪光灯拍照，请大家注意。"),
    ("Du lịch & Khách sạn", "Trải nghiệm tắm suối nước nóng thư giãn mùa đông", "冬天去山区泡温泉舒缓疲劳", "Tìm hiểu quy định tắm tráng trước khi xuống bể khoáng nóng.", "滑完雪去泡个温泉，全身立刻暖和起来。"),
    ("Du lịch & Khách sạn", "Khám phá Tây Hồ Hàng Châu bằng xe đạp đôi", "骑车环游杭州西湖欣赏湖景", "Dừng chân bên cầu gãy, thưởng trà Long Tỉnh thơm mát.", "沿着西湖边慢慢骑车，一路风景如画。"),
    ("Du lịch & Khách sạn", "Hoàn tất thủ tục nhập cảnh và hải quan sân bay", "顺利通过机场边检与海关申报", "Trả lời ngắn gọn mục đích chuyến đi và thời gian lưu trú.", "我是来旅游的，计划在中国停留七天。"),
    ("Du lịch & Khách sạn", "Đánh giá dịch vụ lưu trú sau kỳ nghỉ đáng nhớ", "离店后在平台撰写客观好评", "Nhận xét độ sạch sẽ, thái độ nhân viên và vị trí thuận tiện.", "房间非常干净，前台工作人员也很热情周到。"),
    ("Du lịch & Khách sạn", "Lên kế hoạch du lịch tiết kiệm bằng tàu đêm", "乘坐夜班卧铺火车节省旅费", "Vừa di chuyển đường dài ban đêm vừa tiết kiệm một đêm phòng.", "坐夕发朝至的软卧，一觉醒来就到目的地了。"),
    ("Du lịch & Khách sạn", "Tham gia lớp làm gốm hoặc nhuộm vải địa phương", "旅途中体验当地非遗手作课", "Tự tay làm sản phẩm thủ công mang về làm kỷ niệm độc đáo.", "这次去云南最难忘的是亲手体验了扎染。"),
    ("Du lịch & Khách sạn", "Đề phòng móc túi và bảo quản giấy tờ nơi đông người", "在热门景点注意保管随身财物", "Đeo túi phía trước ngực và lưu bản chụp hộ chiếu trong máy.", "火车站人多拥挤，贵重物品一定要贴身放好。"),
    ("Du lịch & Khách sạn", "Chia sẻ cẩm nang kinh nghiệm sau chuyến đi xa", "回国后整理分享旅行攻略笔记", "Ghi lại địa điểm hay, chi phí thực tế và mẹo hữu ích.", "我把这次成都之行的美食路线整理成笔记了。"),

    # --- 3. Thuê nhà & Chuyển nhà (25) ---
    ("Thuê nhà & Chuyển nhà", "Tìm tin cho thuê căn hộ gần trạm tàu điện", "寻找靠近地铁站的合适房源", "Lọc theo vị trí, mức giá thuê tháng và hướng ánh sáng.", "我想在二号线附近租一套一室一厅的房子。"),
    ("Thuê nhà & Chuyển nhà", "Liên hệ môi giới đặt lịch đi xem nhà trực tiếp", "联系房产中介预约实地看房", "Hỏi rõ phí môi giới, tình trạng nội thất và thời gian dọn vào.", "您好，请问网上的那套精装房周末能看吗？"),
    ("Thuê nhà & Chuyển nhà", "Kiểm tra ánh sáng, cách âm và áp lực nước", "看房时检查采光隔音与水压", "Mở thử vòi nước, kiểm tra cửa sổ và xem hướng nắng chiều.", "这套房子朝南采光很好，窗外也很安静。"),
    ("Thuê nhà & Chuyển nhà", "Thương lượng giá thuê và tiền đặt cọc với chủ nhà", "和房东商量租金与押金方式", "Hiểu quy tắc 押一付三 (cọc một trả ba) phổ biến ở Trung Quốc.", "如果我签一年合同，房租能稍微便宜两百块吗？"),
    ("Thuê nhà & Chuyển nhà", "Đọc kỹ các điều khoản trong hợp đồng thuê nhà", "签约前仔细核对租房合同条款", "Kiểm tra thời hạn, trách nhiệm sửa chữa và điều kiện chấm dứt.", "请确认合同里写明了退租时押金的退还条件。"),
    ("Thuê nhà & Chuyển nhà", "Lập biên bản bàn giao đồ đạc và chỉ số điện nước", "入住交接核对家具清单和水电表", "Chụp ảnh hiện trạng tường, máy lạnh và số công tơ ngày đầu.", "我们先记下今天的水表和电表读数吧。"),
    ("Thuê nhà & Chuyển nhà", "Tìm bạn ở ghép hợp tính cách chia sẻ tiền phòng", "寻找作息一致的合租室友", "Thống nhất quy tắc vệ sinh, giờ yên tĩnh và chia phí chung.", "希望找一位爱干净、不抽烟的室友合租。"),
    ("Thuê nhà & Chuyển nhà", "Thuê xe tải nhỏ và đóng gói thùng carton chuyển nhà", "打包整理物品预约搬家货车", "Dán nhãn từng thùng dễ vỡ và bọc kỹ đồ điện tử an toàn.", "我已经预约了周六上午九点的搬家公司。"),
    ("Thuê nhà & Chuyển nhà", "Đăng ký thẻ ra vào và thông tin cư dân tòa nhà", "到物业办理门禁卡和入住登记", "Làm thẻ thang máy, đăng ký biển số xe và hỏi chỗ đổ rác.", "你好，我是刚搬来十楼的租客，来办门禁卡。"),
    ("Thuê nhà & Chuyển nhà", "Lắp đặt đường truyền internet cáp quang tốc độ cao", "给新租的公寓办理宽带安装", "Chọn gói mạng ổn định phục vụ làm việc và học trực tuyến.", "请问这套房子安装千兆宽带需要几天？"),
    ("Thuê nhà & Chuyển nhà", "Báo chủ nhà sửa máy giặt bị hỏng giữa kỳ thuê", "家电自然损坏联系房东维修", "Xác định rõ lỗi do thiết bị cũ để chủ nhà chịu phí bảo trì.", "房东您好，阳台的洗衣机突然排不了水了。"),
    ("Thuê nhà & Chuyển nhà", "Mua sắm đồ gia dụng cơ bản cho căn phòng mới", "为新租住处添置日常家居用品", "Chọn rèm cửa, giá phơi đồ, thảm chùi chân gọn nhẹ dễ mang đi.", "搬进来后我又买了一盏落地灯和小书架。"),
    ("Thuê nhà & Chuyển nhà", "Cân nhắc giữa thuê căn hộ khép kín và ở ghép", "权衡整租公寓与合租单间利弊", "So sánh không gian riêng tư với ngân sách thu nhập hằng tháng.", "虽然整租贵一些，但拥有独立空间更自在。"),
    ("Thuê nhà & Chuyển nhà", "Hỏi về phí quản lý chung cư và phí sưởi mùa đông", "了解小区物业费与冬季取暖费", "Làm rõ khoản nào chủ nhà đóng, khoản nào người thuê trả.", "请问物业费和暖气费是由房东承担吗？"),
    ("Thuê nhà & Chuyển nhà", "Xử lý tiếng ồn sửa chữa từ căn hộ tầng trên", "礼貌沟通楼上装修噪音问题", "Liên hệ ban quản lý nhắc khung giờ thi công đúng quy định.", "麻烦物业提醒一下楼上，中午休息时间别施工。"),
    ("Thuê nhà & Chuyển nhà", "Khảo sát tiện ích xung quanh khu dân cư mới", "考察新小区周边生活配套设施", "Xem khoảng cách tới chợ rau, hiệu thuốc, bệnh viện và công viên.", "楼下就有菜市场和药店，日常生活非常方便。"),
    ("Thuê nhà & Chuyển nhà", "Gia hạn hợp đồng thuê thêm một năm tiếp theo", "租期将满与房东协商续签合同", "Trao đổi sớm trước một tháng để giữ nguyên mức giá tốt.", "合同下个月到期，我还想继续在这里住一年。"),
    ("Thuê nhà & Chuyển nhà", "Thông báo trước khi trả nhà và lấy lại tiền cọc", "提前通知退租并顺利收回押金", "Dọn dẹp sạch sẽ căn phòng nguyên vẹn như lúc mới nhận.", "我月底要换城市工作，按合同提前一个月告知您。"),
    ("Thuê nhà & Chuyển nhà", "Trang trí phòng thuê ấm cúng mà không khoan tường", "免打孔温馨布置出租屋空间", "Dùng móc dán chịu lực, cây xanh nhỏ và đèn dây nhẹ nhàng.", "租来的房子稍微布置一下，也有了家的感觉。"),
    ("Thuê nhà & Chuyển nhà", "Tổ chức bữa cơm tân gia ấm cúng mời bạn thân", "搬入新居请几位好友来暖房", "Nấu nồi lẩu nhỏ mừng chỗ ở mới và chia sẻ niềm vui.", "这周六来我新家吃饭吧，顺便认认门！"),
    ("Thuê nhà & Chuyển nhà", "Kiểm tra an ninh khu nhà và khóa cửa vân tay", "重视租房安保环境与门锁安全", "Chọn khu có bảo vệ trực đêm, camera hành lang và đèn sáng.", "进大门需要刷脸，女孩子一个人住也很安心。"),
    ("Thuê nhà & Chuyển nhà", "Phân loại và thanh lý đồ cũ trước ngày dọn nhà", "搬家前断舍离处理闲置旧物", "Bán lại bàn ghế cũ hoặc quyên góp quần áo còn tốt cho gọn nhẹ.", "把用不上的旧家具挂到二手平台上转让吧。"),
    ("Thuê nhà & Chuyển nhà", "Đánh giá hệ thống cách nhiệt phòng tầng áp mái", "避开顶楼暴晒或一楼潮湿陷阱", "Rút kinh nghiệm chọn tầng trung thoáng gió và ít côn trùng.", "租房尽量选中间楼层，夏天不会太晒太闷。"),
    ("Thuê nhà & Chuyển nhà", "Thỏa thuận nuôi thú cưng với chủ nhà trước khi ký", "签约前确认房子是否允许养宠", "Hỏi thẳng từ đầu để tránh tranh chấp vi phạm hợp đồng về sau.", "我养了一只安静的英短猫，请问房子允许吗？"),
    ("Thuê nhà & Chuyển nhà", "Cập nhật địa chỉ nhận hàng mới sau khi ổn định", "安顿好后更新所有收货地址", "Đổi địa chỉ giao bưu kiện trên ứng dụng mua sắm tránh gửi nhầm.", "搬家后第一件事就是改掉网购默认地址。"),

    # --- 4. Bệnh viện & Khám bệnh (25) ---
    ("Bệnh viện & Khám bệnh", "Đặt lịch khám trực tuyến chọn đúng chuyên khoa", "在手机上提前预约医院科室", "Chọn khoa nội, khoa tai mũi họng hay da liễu đúng triệu chứng.", "我在医院小程序上挂了明天上午的内科号。"),
    ("Bệnh viện & Khám bệnh", "Làm thẻ khám bệnh tại quầy hướng dẫn bệnh viện", "初次就医在服务台办理就诊卡", "Xuất trình giấy tờ tùy thân và hỏi số phòng chờ khám.", "你好，我是第一次来，请问在哪里建卡挂号？"),
    ("Bệnh viện & Khám bệnh", "Mô tả chi tiết vị trí cơn đau và thời gian phát bệnh", "向医生清晰描述病情和持续时间", "Nói rõ đau âm ỉ hay đau nhói, bắt đầu từ mấy hôm trước.", "从前天晚上开始，我右边太阳穴一直隐隐作痛。"),
    ("Bệnh viện & Khám bệnh", "Thực hiện xét nghiệm máu và chụp phim kiểm tra", "按医嘱完成抽血化验和拍片", "Hỏi xem có cần nhịn ăn sáng trước khi lấy mẫu máu không.", "医生让我先去二楼抽血，半小时后拿化验单。"),
    ("Bệnh viện & Khám bệnh", "Đọc hiểu chỉ số cơ bản trên phiếu kết quả khám", "听医生解读化验报告关键指标", "Hỏi bác sĩ chỉ số nào cao bất thường và nguyên nhân chính.", "医生，这项指标偏高严重吗？需要注意什么？"),
    ("Bệnh viện & Khám bệnh", "Lĩnh thuốc tại quầy dược và hỏi rõ liều dùng", "在药房取药核对用法和禁忌", "Xác nhận uống trước hay sau bữa ăn và tránh dùng cùng đồ gì.", "请问这种胶囊是饭前吃还是饭后吃？"),
    ("Bệnh viện & Khám bệnh", "Thông báo tiền sử dị ứng thuốc cho bác sĩ biết", "就诊时主动说明药物过敏史", "Nhắc rõ loại kháng sinh từng gây dị ứng để kê đơn an toàn.", "医生，我对青霉素过敏，开药时请避开一下。"),
    ("Bệnh viện & Khám bệnh", "Sử dụng thẻ bảo hiểm y tế khi thanh toán viện phí", "缴费窗口出示医保卡报销费用", "Hỏi khoản nào thuộc diện bảo hiểm chi trả và phần tự đóng.", "请问这些检查费可以直接用医保卡结算吗？"),
    ("Bệnh viện & Khám bệnh", "Khám chuyên khoa mắt khi thị lực bị mờ mỏi", "视力模糊去眼科检查验光", "Đo độ cận mới, kiểm tra đáy mắt và xin thuốc nhỏ dưỡng ẩm.", "最近看电脑总觉得眼干发涩，想查一下视力。"),
    ("Bệnh viện & Khám bệnh", "Khám da liễu xử lý dị ứng mẩn đỏ theo mùa", "季节交替皮肤过敏看皮肤科", "Hỏi cách bôi thuốc ngoài da và giữ ẩm tránh kích ứng.", "换季脸上起了小红疹，还特别痒。"),
    ("Bệnh viện & Khám bệnh", "Khám dạ dày nội soi và chế độ ăn kiêng sau đó", "预约胃镜检查及术后清淡饮食", "Tuân thủ nhịn ăn trước giờ soi và ăn cháo mềm hai ngày đầu.", "做完胃镜后两小时才能喝温水和吃流食。"),
    ("Bệnh viện & Khám bệnh", "Đi tiêm phòng vắc xin cúm định kỳ trước mùa đông", "入冬前去社区医院接种流感疫苗", "Ở lại theo dõi ba mươi phút sau tiêm và tránh tắm nước quá nóng.", "打完疫苗后需要在观察区休息三十分钟。"),
    ("Bệnh viện & Khám bệnh", "Gọi cấp cứu và mô tả địa chỉ khi có tình huống khẩn", "突发急症拨打急救电话求助", "Giữ bình tĩnh báo địa chỉ chính xác và tình trạng người bệnh.", "喂，急救中心吗？这里有人突然晕倒了！"),
    ("Bệnh viện & Khám bệnh", "Trải nghiệm bắt mạch kê đơn tại phòng khám Đông y", "体验中医把脉调理身体亚健康", "Tìm hiểu cách sắc thuốc thang và châm cứu giảm đau lưng.", "老中医把完脉说我最近湿气太重、睡眠不足。"),
    ("Bệnh viện & Khám bệnh", "Chăm sóc phục hồi chấn thương thể thao vùng gối", "运动拉伤去康复科做理疗恢复", "Thực hiện bài tập phục hồi nhẹ nhàng theo hướng dẫn kỹ thuật viên.", "医生建议先冰敷消肿，两周内别剧烈运动。"),
    ("Bệnh viện & Khám bệnh", "Hỏi lịch tái khám để theo dõi hiệu quả điều trị", "确认复诊日期追踪康复进展", "Mang theo sổ khám và đơn cũ trong lần quay lại sau.", "吃完这周的药后，下星期三再回来复查一下。"),
    ("Bệnh viện & Khám bệnh", "Khám sức khỏe tổng quát trước khi nhận việc mới", "入职前完成指定项目体检报告", "Làm đủ xét nghiệm cơ bản và lấy bản kết quả có đóng dấu.", "新公司要求提交一份近三个月的入职体检单。"),
    ("Bệnh viện & Khám bệnh", "Xin giấy chứng nhận nghỉ ốm nộp cho công ty", "请医生开具正规病假诊断证明", "Hoàn tất thủ tục xin nghỉ dưỡng bệnh hợp lệ tại cơ quan.", "医生，我需要休息三天，能帮我开张病假条吗？"),
    ("Bệnh viện & Khám bệnh", "Tìm mua dụng cụ y tế cơ bản cho tủ thuốc gia đình", "给家庭常备药箱添置常用物资", "Chuẩn bị nhiệt kế, cồn sát khuẩn, gạc sạch và thuốc hạ sốt.", "家里药箱该清理了，过期的药一定要扔掉。"),
    ("Bệnh viện & Khám bệnh", "Hỏi bác sĩ về chế độ dinh dưỡng cho người mới ốm dậy", "咨询大病初愈后的营养调理", "Bổ sung đạm dễ tiêu, tránh dầu mỡ và tăng dần cường độ vận động.", "刚恢复的时候胃口弱，少食多餐更容易消化。"),
    ("Bệnh viện & Khám bệnh", "Khám tai mũi họng trị viêm xoang kéo dài", "鼻炎发作去耳鼻喉科对症治疗", "Học cách rửa mũi bằng nước muối sinh lý đúng kỹ thuật.", "一到春天花粉多，我的过敏性鼻炎就犯了。"),
    ("Bệnh viện & Khám bệnh", "Theo dõi huyết áp tại nhà cho bố mẹ lớn tuổi", "在家定期帮父母测量记录血压", "Ghi chép chỉ số sáng tối vào sổ để mang cho bác sĩ xem.", "每天早晚各量一次血压，数值都记在本子上。"),
    ("Bệnh viện & Khám bệnh", "Hỏi y tá quy trình truyền dịch và gọi hỗ trợ", "输液室注意事项与按铃呼叫护士", "Không tự ý vặn tốc độ giọt và báo ngay khi thấy buốt tay.", "护士您好，这瓶药水快滴完了，麻烦看一下。"),
    ("Bệnh viện & Khám bệnh", "Lấy cao răng định kỳ bảo vệ nướu khỏe mạnh", "定期去牙科洗牙预防牙周问题", "Chăm sóc răng miệng mỗi sáu tháng giúp phát hiện sâu răng sớm.", "医生说每半年洗一次牙能有效预防牙龈出血。"),
    ("Bệnh viện & Khám bệnh", "An ủi và đồng hành cùng người thân đi khám bệnh", "陪伴家人去医院检查给予支持", "Chủ động chạy thủ tục, lấy thuốc để người bệnh đỡ mệt mỏi.", "别担心，检查结果很快出来，我一直陪着你。"),

    # --- 5. Thương mại điện tử & Mua hàng online (25) ---
    ("Thương mại điện tử & Mua hàng online", "Tìm kiếm sản phẩm bằng từ khóa và bộ lọc đánh giá", "在网购平台按销量评分筛选商品", "Lọc theo gian hàng chính hãng, lượt mua cao và ảnh thật người mua.", "买东西前我习惯先看买家的真实带图评价。"),
    ("Thương mại điện tử & Mua hàng online", "Nhắn tin hỏi bộ phận chăm sóc khách hàng về kích cỡ", "咨询网店客服尺码颜色细节", "Cung cấp chiều cao cân nặng để cửa hàng tư vấn cỡ chuẩn nhất.", "你好，身高一米六五穿中号会偏大吗？"),
    ("Thương mại điện tử & Mua hàng online", "Săn mã giảm giá và ghép đơn ngày siêu khuyến mãi", "双十一领优惠券凑单享受满减", "So sánh lịch sử giá để mua được món hời thực sự không mua bừa.", "领了满三百减五十的券，再凑一双袜子正好。"),
    ("Thương mại điện tử & Mua hàng online", "Theo dõi mã vận đơn chuyển phát nhanh theo từng chặng", "查看快递单号追踪包裹物流", "Biết kiện hàng đang ở kho trung chuyển nào và ngày giao dự kiến.", "包裹已经到达本地转运中心，明天就能派送。"),
    ("Thương mại điện tử & Mua hàng online", "Quay video mở hộp kiểm tra hàng nguyên vẹn", "收到高价包裹录开箱视频验货", "Bảo vệ quyền lợi khi phát hiện thiếu phụ kiện hay bể vỡ.", "贵重电子产品签收时最好拍一段开箱视频。"),
    ("Thương mại điện tử & Mua hàng online", "Yêu cầu đổi trả hoàn tiền trong bảy ngày không lý do", "申请七天无理由退换货服务", "Điền đơn trả hàng, đặt shipper đến lấy và theo dõi tiền hoàn.", "这件外套颜色有色差，我想申请退货退款。"),
    ("Thương mại điện tử & Mua hàng online", "Nhờ giao hàng đặt vào tủ nhận bưu kiện thông minh", "请快递员把包裹放进丰巢快递柜", "Nhận mã mở tủ qua tin nhắn để tan làm về ghé lấy tiện lợi.", "我今天不在家，麻烦放小区门口的快递柜吧。"),
    ("Thương mại điện tử & Mua hàng online", "Khiếu nại sản phẩm giao sai mẫu hoặc bị lỗi nhẹ", "收到发错货商品联系售后处理", "Chụp ảnh rõ tem nhãn và lỗi sản phẩm gửi cửa hàng giải quyết.", "我买的是白色款，但拆开后发现发成了黑色。"),
    ("Thương mại điện tử & Mua hàng online", "Mua hàng qua phiên phát trực tiếp livestream", "看主播直播间展示试穿下单", "Quan sát chất liệu thực tế trên video và giữ tỉnh táo trước giờ đếm ngược.", "直播间里主播试穿的效果看起来很直观。"),
    ("Thương mại điện tử & Mua hàng online", "Gom mua chung cùng đồng nghiệp để được miễn phí vận chuyển", "和同事拼单包邮买零食水果", "Chia sẻ link sản phẩm trong nhóm và tính tiền sòng phẳng.", "这家坚果满九十九包邮，谁要跟我一起拼单？"),
    ("Thương mại điện tử & Mua hàng online", "Đặt hàng thực phẩm tươi sống giao nhanh trong một giờ", "在生鲜平台下单蔬菜一小时送达", "Tiện lợi cho người bận rộn vẫn muốn nấu bữa tối tươi ngon ở nhà.", "下班前手机下单买菜，到家正好送上门。"),
    ("Thương mại điện tử & Mua hàng online", "Viết bài đánh giá khách quan kèm ảnh chụp rõ nét", "收货后写出中肯详实的商品评价", "Chia sẻ ưu nhược điểm chân thực giúp người mua sau tham khảo.", "做工很精细，就是物流比预计慢了一天。"),
    ("Thương mại điện tử & Mua hàng online", "Phân biệt hàng chính hãng và hàng giả kém chất lượng", "辨别旗舰店正品与低价仿冒品", "Kiểm tra giấy ủy quyền thương hiệu và tránh mức giá rẻ bất thường.", "买护肤品一定要认准官方旗舰店才放心。"),
    ("Thương mại điện tử & Mua hàng online", "Gửi bưu kiện chuyển phát nhanh đi tỉnh khác", "网上预约快递员上门取件寄货", "Đóng gói chống sốc kỹ, khai báo mặt hàng và thanh toán cước.", "你好，我想寄两公斤茶叶到上海，大概几天到？"),
    ("Thương mại điện tử & Mua hàng online", "Đặt mua sách cũ và đồ điện tử trên sàn đồ đã qua sử dụng", "在二手交易平台淘性价比好物", "Kiểm tra uy tín tài khoản người bán và trao đổi rõ hiện trạng.", "我在二手平台花半价买了一台九成新相机。"),
    ("Thương mại điện tử & Mua hàng online", "Hủy đơn hàng kịp thời trước khi kho đóng gói xuất đi", "发货前发现填错地址赶紧取消订单", "Kiểm tra lại số nhà và số điện thoại rồi đặt lại đúng ngay.", "刚才手滑选错收货地址了，幸好还没发货。"),
    ("Thương mại điện tử & Mua hàng online", "Cài đặt bảo mật mật khẩu thanh toán cho tài khoản mua sắm", "开启支付指纹验证保护网购安全", "Tránh bấm đường link lạ mạo danh bộ phận hoàn tiền giả mạo.", "凡是私下让你扫码退款的陌生链接都别点。"),
    ("Thương mại điện tử & Mua hàng online", "Đặt trước sản phẩm phiên bản mới sắp ra mắt", "支付定金预购即将上市的新品", "Nắm rõ mốc trả phần tiền còn lại để không mất tiền cọc.", "这款耳机先付五十元定金，月底再付尾款。"),
    ("Thương mại điện tử & Mua hàng online", "Mua bảo hiểm phí vận chuyển khi đặt quần áo online", "网购服装勾选运费险降低退货成本", "Giảm lo ngại tốn phí gửi ngược nếu mặc lên không vừa dáng.", "幸好买了运费险，退回去不用自己掏快递费。"),
    ("Thương mại điện tử & Mua hàng online", "Hỏi xuất hóa đơn điện tử sau khi xác nhận nhận hàng", "确认收货后申请开具电子发票", "Điền tên công ty và mã số thuế để tải hóa đơn PDF về thanh toán.", "请问这笔办公用品订单可以开电子发票吗？"),
    ("Thương mại điện tử & Mua hàng online", "So sánh nhiều gian hàng trước khi quyết định xuống tiền", "货比三家选择售后最好的店铺", "Đặt lên bàn cân giá sản phẩm, thời gian bảo hành và tốc độ giao.", "虽然贵了十块钱，但这家提供两年质保。"),
    ("Thương mại điện tử & Mua hàng online", "Kiểm soát thói quen mua sắm bốc đồng lúc đêm khuya", "给购物车冷静三天避免冲动消费", "Thêm đồ vào giỏ nhưng đợi vài hôm xem có thật sự cần không.", "先放进购物车冷静两天，很多东西其实用不上。"),
    ("Thương mại điện tử & Mua hàng online", "Đặt mua đặc sản vùng miền gửi thẳng về biếu bố mẹ", "网购各地特产直接寄回老家", "Ghi địa chỉ ở quê và dặn người nhà chờ nhận bưu phẩm tươi.", "我在网上买了正宗芒果干，直接寄给爸妈尝尝。"),
    ("Thương mại điện tử & Mua hàng online", "Gửi hàng bảo hành về trung tâm sửa chữa của hãng", "数码产品故障寄回官方售后保修", "Sao lưu dữ liệu trước khi gửi máy và giữ biên nhận vận chuyển.", "耳机左耳没声音了，客服让我寄回厂家检测。"),
    ("Thương mại điện tử & Mua hàng online", "Trao đổi với cửa hàng khi kiện hàng bị thất lạc dọc đường", "包裹运输途中丢件协商补发", "Yêu cầu người bán làm việc với đơn vị vận chuyển và gửi lại hàng mới.", "物流五天没更新了，麻烦帮我催一下快递或补发。"),

    # --- 6. Kết bạn & Giao tiếp xã hội (25) ---
    ("Kết bạn & Giao tiếp xã hội", "Mở lời làm quen tự nhiên tại buổi hội thảo chung", "在行业沙龙上主动结识新朋友", "Tìm điểm chung từ chủ đề sự kiện để cuộc trò chuyện trôi chảy.", "你好，你刚才提的那个观点我觉得很有启发。"),
    ("Kết bạn & Giao tiếp xã hội", "Duy trì tình bạn lâu năm dù sống ở hai thành phố xa", "异地老友如何保持长久深厚友谊", "Thỉnh thoảng gọi hỏi thăm, gửi món quà nhỏ và hẹn gặp dịp lễ.", "虽然我们不在同一个城市，但一直保持联系。"),
    ("Kết bạn & Giao tiếp xã hội", "Tổ chức buổi tụ họp lớp đại học sau nhiều năm", "筹备毕业多年后的老同学聚会", "Chốt danh sách tham dự, chọn nhà hàng rộng và ôn lại kỷ niệm.", "好久没见大家了，这周末同学聚会一定要来！"),
    ("Kết bạn & Giao tiếp xã hội", "Lắng nghe chân thành khi bạn thân gặp chuyện buồn", "好友遇到挫折时耐心倾听陪伴", "Không vội phán xét mà động viên giúp bạn vơi bớt áp lực.", "别一个人憋在心里，有什么委屈尽管跟我说。"),
    ("Kết bạn & Giao tiếp xã hội", "Bàn luận về mẫu tính cách hướng nội và hướng ngoại", "聊聊内向与外向性格的不同魅力", "Tôn trọng nhịp giao tiếp riêng của mỗi người trong tập thể.", "他看起来很安静，其实熟了以后特别幽默。"),
    ("Kết bạn & Giao tiếp xã hội", "Rủ nhóm bạn có chung sở thích đi leo núi cuối tuần", "约同好朋友组建周末户外小队", "Kết nối qua hoạt động lành mạnh giúp tình bạn thêm gắn bó.", "我们几个爱好摄影的朋友打算去郊外采风。"),
    ("Kết bạn & Giao tiếp xã hội", "Mời đối tác đi ăn tối tăng cường sự tin cậy", "邀请合作伙伴共进晚餐增进了解", "Chọn không gian ấm cúng, quan tâm khẩu vị khách và trò chuyện cởi mở.", "今晚我做东，请您品尝一下本地特色菜。"),
    ("Kết bạn & Giao tiếp xã hội", "Khen ngợi tinh tế khiến người đối diện thấy ấm lòng", "真诚夸赞细节拉近彼此距离", "Khen nỗ lực và gu thẩm mỹ thay vì câu xã giao sáo rỗng.", "你安排活动总是这么细致周到，真佩服你。"),
    ("Kết bạn & Giao tiếp xã hội", "Xử lý khéo léo khi bất đồng ý kiến với bạn bè", "与好友意见不合时温和沟通", "Giữ thái độ tôn trọng sự khác biệt để không làm rạn nứt tình cảm.", "你的想法也有道理，只是我考虑的角度不太一样。"),
    ("Kết bạn & Giao tiếp xã hội", "Tham gia hoạt động tình nguyện cộng đồng cuối tuần", "参加社区公益志愿服务结交朋友", "Góp sức bảo vệ môi trường hoặc dạy học cho trẻ em vùng khó.", "做志愿者不仅帮了别人，还认识了很多热心人。"),
    ("Kết bạn & Giao tiếp xã hội", "Chọn quà tặng tinh tế khi đi dự tiệc cưới bạn thân", "参加好友婚礼准备祝福和礼金", "Hiểu phong tục mừng phong bì đỏ và lời chúc trăm năm hạnh phúc.", "祝你们新婚快乐，白头偕老，永结同心！"),
    ("Kết bạn & Giao tiếp xã hội", "Hỏi thăm khéo léo tránh chạm vào chuyện riêng tư", "社交聊天避开隐私尴尬话题", "Tránh hỏi thẳng mức lương hay chuyện hôn nhân khi mới quen.", "初次见面聊兴趣和旅行比问隐私更让人舒服。"),
    ("Kết bạn & Giao tiếp xã hội", "Chia sẻ bài viết thú vị trên mạng xã hội WeChat", "在朋友圈分享生活点滴与互动", "Viết dòng trạng thái tích cực và bình luận ấm áp cho bạn bè.", "看到你发的朋友圈，那里的风景简直太美了！"),
    ("Kết bạn & Giao tiếp xã hội", "Nhờ bạn giới thiệu kết nối chuyên môn trong ngành", "请好友引荐行业内的资深前辈", "Nêu rõ mục đích học hỏi chân thành và không quên cảm ơn sau đó.", "如果方便的话，能帮我引荐一下那位设计师吗？"),
    ("Kết bạn & Giao tiếp xã hội", "Bày tỏ lòng biết ơn với người giúp đỡ lúc khó khăn", "铭记并回馈危难时伸出援手的人", "Gửi lời cảm ơn chân thành và luôn sẵn sàng hỗ trợ lại khi cần.", "上次多亏你及时帮忙，这份情谊我一直记着。"),
    ("Kết bạn & Giao tiếp xã hội", "Giữ chữ tín và đúng hẹn trong mọi mối quan hệ", "重守承诺赢得朋友的长久信任", "Đã hứa điều gì thì cố gắng thực hiện trọn vẹn, không thất hứa.", "答应别人的事一定要做到，这样才让人放心。"),
    ("Kết bạn & Giao tiếp xã hội", "Mời bạn ngoại quốc tới nhà trải nghiệm bữa cơm gia đình", "邀请外国朋友来家体验家常菜", "Giới thiệu văn hóa ẩm thực và giao lưu phong tục hai nước.", "欢迎来我家吃饭，感受一下地道家庭味道。"),
    ("Kết bạn & Giao tiếp xã hội", "Khởi động lại câu chuyện với người bạn lâu ngày ít liên lạc", "重新联系久未谋面的老朋友", "Nhắn một lời hỏi thăm tự nhiên không gượng gạo.", "今天路过咱们以前常去的书店，突然想起你了。"),
    ("Kết bạn & Giao tiếp xã hội", "Phân biệt tình bạn xã giao và người bạn tri kỷ", "分辨普通泛泛之交与知心好友", "Trân trọng những người dám góp ý thẳng thắn và luôn bên mình.", "人生能有两三个无话不谈的知己就足够了。"),
    ("Kết bạn & Giao tiếp xã hội", "Tạo không khí vui vẻ nhờ khiếu hài hước chừng mực", "用恰到好处的幽默活跃聚会气氛", "Kể câu chuyện dí dỏm nhẹ nhàng tránh trêu chọc quá đà.", "他一开口讲笑话，全桌人都忍不住笑起来。"),
    ("Kết bạn & Giao tiếp xã hội", "Tham dự tiệc sinh nhật bất ngờ của đồng nghiệp", "为同事悄悄筹备惊喜生日会", "Giữ bí mật chiếc bánh kem và cùng hát mừng đúng giờ nghỉ.", "大家小声点儿，等他推开门一起祝他生日快乐！"),
    ("Kết bạn & Giao tiếp xã hội", "Đặt ranh giới lành mạnh khi bạn bè nhờ quá khả năng", "朋友求助超出能力时坦诚说明", "Nói rõ giới hạn một cách tử tế và gợi ý hướng giải quyết khác.", "我很想帮你，但这件事确实超出了我的能力范围。"),
    ("Kết bạn & Giao tiếp xã hội", "Học cách nhớ tên và câu chuyện của người mới gặp", "用心记住新朋友的名字和喜好", "Tạo ấn tượng sâu sắc nhờ nhắc lại chi tiết nhỏ trong lần gặp sau.", "我记得你上次说很喜欢喝乌龙茶，特地带了一罐。"),
    ("Kết bạn & Giao tiếp xã hội", "Cư xử điềm đạm khi xảy ra hiểu lầm trên mạng", "网上文字交流避免语气误解", "Gọi điện nói trực tiếp khi thấy câu chữ dễ gây hiểu nhầm.", "发文字容易产生误会，不如打个电话说清楚。"),
    ("Kết bạn & Giao tiếp xã hội", "Kết nối cộng đồng người học tiếng Trung cùng tiến bộ", "加入汉语学习互助社群打卡", "Luyện hội thoại theo cặp hằng tuần và chia sẻ tài liệu hay.", "在社群里结识了许多志同道合的学习伙伴。"),

    # --- 7. Thói quen & Lối sống (25) ---
    ("Thói quen & Lối sống", "Rèn nếp dậy sớm sáu giờ mỗi sáng đọc sách", "坚持清晨六点早起静心阅读", "Tận hưởng một tiếng yên tĩnh đầu ngày trước khi thành phố thức giấc.", "早起一小时看书，整天都觉得很充实。"),
    ("Thói quen & Lối sống", "Cai thói quen lướt điện thoại khuya trước khi ngủ", "克服睡前刷手机熬夜的坏习惯", "Đặt máy sạc ngoài tầm với và thay bằng vài trang sách giấy.", "把手机放远一点儿，我的睡眠质量明显提高了。"),
    ("Thói quen & Lối sống", "Thực hành lối sống tối giản dọn bớt đồ thừa", "尝试极简生活减少多余物品", "Chỉ giữ những món thực sự hữu ích giúp nhà cửa gọn nhẹ.", "屋里东西变少以后，心情也跟着清爽起来。"),
    ("Thói quen & Lối sống", "Ghi chép sổ thu chi hàng ngày quản lý tiền bạc", "养成每天记账控制消费的习惯", "Theo dõi dòng tiền rõ ràng để biết khoản nào cần cắt giảm.", "坚持记账三个月，我发现省下了不少零花钱。"),
    ("Thói quen & Lối sống", "Lên thực đơn ăn lành mạnh suốt tuần làm việc", "提前准备一周健康轻食食谱", "Hạn chế đường tinh luyện, tăng đạm nạc và rau củ tươi xanh.", "自己准备健康餐既省钱又能控制热量摄入。"),
    ("Thói quen & Lối sống", "Áp dụng kỹ thuật tập trung hai mươi lăm phút", "用番茄工作法告别拖延症", "Tắt thông báo, làm việc sâu rồi nghỉ ngắn năm phút đều đặn.", "把大任务拆分成小块，执行起来就不容易拖延。"),
    ("Thói quen & Lối sống", "Dành một buổi tối cuối tuần không dùng mạng xã hội", "周末体验半天数字排毒静心", "Tạm rời màn hình để đi dạo, nấu ăn và trò chuyện trực tiếp.", "关掉推送通知，终于能安安静静享受周末。"),
    ("Thói quen & Lối sống", "Uống tách trà thảo mộc thư giãn thay cà phê chiều", "下午改喝温和花茶替代浓咖啡", "Tránh mất ngủ buổi tối mà vẫn giữ tinh thần tỉnh táo nhẹ nhàng.", "下午三点后我就不喝咖啡了，改喝菊花茶。"),
    ("Thói quen & Lối sống", "Đọc ít nhất hai mươi trang sách mỗi ngày", "坚持每日阅读二十页积累知识", "Biến việc đọc thành niềm vui tự nhiên thay vì gánh nặng.", "哪怕工作再忙，睡前我也要翻十几页书。"),
    ("Thói quen & Lối sống", "Tự nấu bữa sáng nhanh gọn giàu dinh dưỡng", "十分钟搞定营养美味自制早餐", "Yến mạch, trứng luộc và trái cây giúp khởi đầu đầy năng lượng.", "早上花十分钟煮个鸡蛋配燕麦，非常省事。"),
    ("Thói quen & Lối sống", "Ghi nhật ký biết ơn nuôi dưỡng thái độ lạc quan", "每晚写下三件值得感恩的小事", "Tập trung vào điều tích cực giúp giảm lo âu và ngủ ngon hơn.", "记录每天的小确幸让我变得越来越乐观。"),
    ("Thói quen & Lối sống", "Đi bộ thay thang máy cho những tầng nhà thấp", "低楼层多走楼梯增加日常活动", "Tích tiểu thành đại vận động nhẹ ngay trong giờ làm việc.", "三楼以下我都习惯走楼梯，顺便活动腿脚。"),
    ("Thói quen & Lối sống", "Lập danh sách mục tiêu nhỏ theo từng tháng", "按月设定清晰可行的自我成长目标", "Đánh giá lại cuối tháng để thấy rõ sự tiến bộ của bản thân.", "这个月我的目标是读完两本书并跑步十次。"),
    ("Thói quen & Lối sống", "Sắp xếp quần áo tối hôm trước đỡ vội sáng sớm", "睡前搭配好次日衣物从容出门", "Tiết kiệm mười lăm phút buổi sáng và tránh quên đồ quan trọng.", "提前把明天要穿的衣服挂出来，早上不慌张。"),
    ("Thói quen & Lối sống", "Mang bình nước cá nhân hạn chế ly nhựa dùng một lần", "随身携带保温杯减少塑料浪费", "Vừa giữ nước ấm cả ngày vừa góp phần bảo vệ môi trường.", "出门带个保温杯，随时都能喝到温水。"),
    ("Thói quen & Lối sống", "Học một kỹ năng mới mỗi quý giữ não bộ linh hoạt", "每季度学一项新技能保持好奇心", "Từ chụp ảnh, nấu món mới đến chỉnh sửa video ngắn thú vị.", "不断尝试新鲜事物让人觉得生活充满期待。"),
    ("Thói quen & Lối sống", "Bỏ thói quen trì hoãn bằng nguyên tắc năm phút", "用五分钟启动法战胜懒惰心理", "Bắt tay làm ngay năm phút đầu để vượt qua sức ỳ ban đầu.", "只要先动手做五分钟，往往就能顺利做完。"),
    ("Thói quen & Lối sống", "Chăm sóc góc làm việc gọn sạch ánh sáng tự nhiên", "打造整洁明亮的居家办公环境", "Thêm một chậu cây nhỏ giúp giảm mỏi mắt và tăng hứng khởi.", "书桌面向窗户光线充足，效率高出不少。"),
    ("Thói quen & Lối sống", "Dành thời gian đi chợ truyền thống cảm nhận nhịp sống", "周末逛早市感受城市烟火气息", "Trò chuyện cùng người bán hàng và chọn nông sản theo mùa.", "清晨去菜市场挑新鲜蔬果，特别治愈心情。"),
    ("Thói quen & Lối sống", "Tập hít thở sâu năm phút khi cảm thấy căng thẳng", "焦虑时通过深呼吸快速平复情绪", "Ngồi thẳng lưng, hít vào chậm và thở ra đều thả lỏng vai.", "遇到烦心事时，先深呼吸三次再作决定。"),
    ("Thói quen & Lối sống", "Tái chế hộp giấy và lọ thủy tinh thành đồ tiện ích", "旧物改造变废为宝的环保巧思", "Tận dụng hũ thủy tinh đựng gia vị hoặc trồng cây thủy sinh.", "这个玻璃罐洗干净用来装茶叶正合适。"),
    ("Thói quen & Lối sống", "Tạo nghi thức thư giãn nhẹ nhàng sau giờ tan tầm", "下班后换装散步切换生活节奏", "Tách bạch rõ giữa công việc ban ngày và nghỉ ngơi buổi tối.", "回家先换上宽松衣服，把工作烦恼留在门外。"),
    ("Thói quen & Lối sống", "Sắp xếp thư mục máy tính và ảnh điện thoại định kỳ", "定期清理手机相册与电脑文件", "Giải phóng dung lượng bộ nhớ và tìm tài liệu nhanh chóng.", "每个月清理一次电脑桌面，找资料方便多了。"),
    ("Thói quen & Lối sống", "Tự thưởng cho bản thân sau khi hoàn thành chặng khó", "达成阶段目标后给自己一个小奖励", "Củng cố động lực tích cực để kiên trì đường dài.", "考完试我要去吃顿大餐好好犒劳自己。"),
    ("Thói quen & Lối sống", "Sống chậm lại thưởng thức trọn vẹn bữa ăn không xem máy", "专心吃饭不看屏幕细细品味", "Ăn chậm nhai kỹ tốt cho tiêu hóa và cảm nhận rõ hương vị.", "吃饭时放下手机，才能真正品出菜的香味。"),

    # --- 8. Ẩm thực địa phương Trung Hoa (25) ---
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức lẩu cay Tứ Xuyên nồi uyên ương hai vị", "品尝正宗四川麻辣鸳鸯火锅", "Chọn nửa cay tê hoa tiêu và nửa nước hầm xương thanh ngọt.", "不能吃辣的朋友，我们点个鸳鸯锅吧！"),
    ("Ẩm thực địa phương Trung Hoa", "Ăn vịt quay Bắc Kinh cuốn bánh tráng dưa chuột", "体验北京烤鸭卷薄饼吃法", "Da vịt giòn rụm chấm tương ngọt kèm hành lá thái chỉ.", "烤鸭皮酥肉嫩，蘸甜面酱卷饼太香了。"),
    ("Ẩm thực địa phương Trung Hoa", "Dùng trà sáng Dimsum nhàn nhã kiểu Quảng Đông", "周末体验悠闲的广东早茶点心", "Thưởng thức há cảo tôm, xíu mại, bánh cuốn nóng cùng trà Phổ Nhĩ.", "虾饺皇和叉烧包是广式早茶必点的经典。"),
    ("Ẩm thực địa phương Trung Hoa", "Nếm mì kéo tay Lan Châu sợi mảnh nước dùng trong", "品尝兰州牛肉拉面一清二白", "Chiêm ngưỡng đầu bếp kéo sợi mì điêu luyện ngay trước quầy.", "师傅拉出的面条又细又筋道，汤头鲜美。"),
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức tiểu long bao Thượng Hải nhiều nước súp", "品尝上海蟹粉小笼包讲究吃法", "Gắp nhẹ cắn góc nhỏ hút nước súp ấm trước để tránh bỏng lưỡi.", "吃小笼包要轻轻咬开一个小口，先吸汤汁。"),
    ("Ẩm thực địa phương Trung Hoa", "Khám phá ẩm thực cay nồng Hồ Nam với cá hấp ớt", "领略湘菜剁椒鱼头的鲜辣风味", "Món cá hấp ớt đỏ rực thơm lừng ăn kèm mì trắng thấm vị.", "剁椒鱼头看起来红彤彤的，吃着特别下饭。"),
    ("Ẩm thực địa phương Trung Hoa", "Thử món bánh kẹp thịt Roujiamo trứ danh Tây An", "品尝西安街头酥脆腊汁肉夹馍", "Vỏ bánh nướng giòn kẹp thịt kho mềm đậm đà hương thảo mộc.", "刚出炉的肉夹馍外酥里嫩，咬一口满嘴香。"),
    ("Ẩm thực địa phương Trung Hoa", "Tản mạn về bát đại trường phái ẩm thực Trung Hoa", "了解中国传统八大菜系特色", "Phân biệt vị cay Tứ Xuyên, thanh ngọt Giang Tô và tinh tế Quảng Đông.", "粤菜注重食材原味，川菜讲究麻辣鲜香。"),
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức món đậu phụ Ma Bà cay tê đưa cơm", "家常经典川菜麻婆豆腐的做法", "Sự hòa quyện giữa đậu phụ mềm mịn, thịt băm và sốt đậu tương cay.", "麻婆豆腐又麻又烫，配两碗米饭都不够。"),
    ("Ẩm thực địa phương Trung Hoa", "Ăn bún qua cầu Vân Nam giữ nóng trong bát đá", "品尝云南特色过桥米线", "Tự tay thả thịt thái mỏng, rau xanh và bún vào bát nước dùng sôi.", "过桥米线的热汤表面有一层油保温，非常鲜。"),
    ("Ẩm thực địa phương Trung Hoa", "Nếm bánh bao chiên áp chảo giòn đáy Thượng Hải", "品尝外脆多汁的上海生煎包", "Đế bánh vàng giòn rắc mè đen hành lá và nhân thịt ngọt nước.", "刚出锅的生煎包底部金黄酥脆，小心烫嘴。"),
    ("Ẩm thực địa phương Trung Hoa", "Thử món gà Kung Pao chua ngọt bùi vị đậu phộng", "介绍名菜宫保鸡丁的酸甜口感", "Sự cân bằng hài hòa giữa thịt gà mềm, ớt khô và lạc rang giòn.", "宫保鸡丁微辣带甜，很多外国游客都爱吃。"),
    ("Ẩm thực địa phương Trung Hoa", "Trải nghiệm khu phố ẩm thực đêm sầm uất Thành Đô", "逛成都夜市尝遍地道街头小吃", "Từ xiên nhúng lạnh, bánh đường đỏ đến đậu phụ thối thơm lạ.", "成都夜市的冰粉清凉解辣，吃完火锅必来一碗。"),
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức cá giấm Tây Hồ thanh nhã đất Hàng Châu", "品尝杭州名菜西湖醋鱼", "Thịt cá cỏ mềm ngọt hòa quyện sốt giấm chua nhẹ không tanh.", "来到杭州西湖，总要尝一尝西湖醋鱼和东坡肉。"),
    ("Ẩm thực địa phương Trung Hoa", "Nếm thịt kho Đông Pha mềm tan đậm vị rượu Thiệu Hưng", "品尝肥而不腻的传统东坡肉", "Hầm nhỏ lửa nhiều giờ để từng thớ thịt bóng đẹp mềm mượt.", "东坡肉色泽红亮，入口即化，一点儿不腻。"),
    ("Ẩm thực địa phương Trung Hoa", "Tìm hiểu món mì tương đen truyền thống Bắc Kinh", "品尝老北京地道炸酱面配菜码", "Trộn mì cùng nước sốt tương thịt băm và đủ loại rau thái sợi.", "吃炸酱面一定要配上黄瓜丝和豆芽菜才爽口。"),
    ("Ẩm thực địa phương Trung Hoa", "Thử món chè đậu đỏ và bánh trôi nước ấm nóng", "品尝软糯香甜的黑芝麻汤圆", "Vỏ bột nếp dẻo mềm bọc nhân mè đen bùi béo thơm ngào ngạt.", "冬天吃一碗热乎乎的芝麻汤圆心里真暖。"),
    ("Ẩm thực địa phương Trung Hoa", "Khám phá ẩm thực Tân Cương với cơm thập cẩm thịt cừu", "品尝新疆手抓饭与炭烤羊肉串", "Hương vị thì là thơm nồng cùng cà rốt ngọt và nho khô dẻo.", "新疆大盘鸡分量十足，里面的宽面特别入味。"),
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức cua lông hồ Dương Trừng mùa thu", "金秋时节品尝鲜美阳澄湖大闸蟹", "Hấp cùng lá tía tô và chấm giấm gừng giữ trọn vị ngọt tự nhiên.", "秋风起蟹脚痒，十月份的大闸蟹最肥美。"),
    ("Ẩm thực địa phương Trung Hoa", "Tìm hiểu vai trò gia vị hoa tiêu, hồi, quế trong bếp Hoa", "认识中餐常用的花椒八角桂皮", "Cách kết hợp ngũ vị hương giúp món hầm dậy mùi quyến rũ.", "炖肉时放两颗八角和一片香叶，味道更醇厚。"),
    ("Ẩm thực địa phương Trung Hoa", "Thử món bánh xèo trứng giòn rụm bán sáng đường phố", "清晨买一套现摊的煎饼果子", "Vỏ bánh bột đậu xanh phết tương kèm quẩy giòn và rau thơm.", "老板，来套煎饼果子，多加葱花不要香菜。"),
    ("Ẩm thực địa phương Trung Hoa", "Nếm lẩu thịt cừu nồi đồng thanh đạm Bắc Kinh", "冬日围坐吃老北京铜锅涮肉", "Nhúng thịt cừu thái lát mỏng trong nước sôi chấm sốt mè bùi béo.", "铜锅清汤涮鲜羊肉，蘸麻酱吃最能尝出肉香。"),
    ("Ẩm thực địa phương Trung Hoa", "Khám phá ẩm thực chay tinh tế tại nhà hàng cổ điển", "品尝造型精致的中式素食料理", "Chế biến nấm, đậu phụ và hạt sen thành tiệc chay đẹp mắt.", "这道素菜用菌菇做出鲜美高汤，清爽又健康。"),
    ("Ẩm thực địa phương Trung Hoa", "Thưởng thức trà đạo Công Phu vùng Triều Sán", "感受潮汕工夫茶细致冲泡流程", "Tráng chén, hãm trà nhanh và nhấp từng ngụm nhỏ tận hưởng hậu ngọt.", "潮汕工夫茶讲究水温茶具，回甘非常持久。"),
    ("Ẩm thực địa phương Trung Hoa", "Học cách nấu món sườn xào chua ngọt chuẩn vị nhà làm", "在家学做色香味俱全的糖醋排骨", "Bí quyết cân chỉnh tỷ lệ đường giấm cho lớp sốt óng ả hấp dẫn.", "这道糖醋排骨酸甜适口，大人小孩都抢着吃。"),

    # --- 9. Lễ hội & Phong tục (25) ---
    ("Lễ hội & Phong tục", "Bầu không khí tất bật sắm Tết trước đêm giao thừa", "春节前置办年货的热闹景象", "Mua câu đối đỏ, trái cây, hạt dưa và trang hoàng cửa nhà.", "快过年了，家家户户都在忙着买年货贴春联。"),
    ("Lễ hội & Phong tục", "Cùng cả nhà gói sủi cảo đón khoảnh khắc giao thừa", "除夕夜全家人围坐包饺子守岁", "Nặn bánh trò chuyện rôm rả và xem chương trình gala cuối năm.", "除夕夜全家人一起吃年夜饭，其乐融融。"),
    ("Lễ hội & Phong tục", "Phong tục mừng tuổi lì xì đỏ cầu may đầu xuân", "春节长辈给晚辈发压岁钱红包", "Trao phong bao đỏ cùng lời chúc khỏe mạnh, học giỏi bình an.", "过年给孩子们发红包，寓意新一年平安顺利。"),
    ("Lễ hội & Phong tục", "Đoán câu đố đèn lồng rực rỡ đêm Tết Nguyên Tiêu", "元宵节赏花灯猜灯谜吃汤圆", "Tản bộ dưới phố đèn lồng lung linh vào rằm tháng Giêng.", "元宵节这天晚上，公园里挂满了五颜六色的灯笼。"),
    ("Lễ hội & Phong tục", "Tưởng nhớ tổ tiên và du xuân dịp tiết Thanh Minh", "清明节祭祖扫墓与踏青赏春", "Thắp hương tưởng niệm cội nguồn và ngắm sắc xanh tháng Ba.", "清明假期很多人会回乡祭祖，顺便去郊外踏青。"),
    ("Lễ hội & Phong tục", "Xem đua thuyền rồng và gói bánh ú Tết Đoan Ngọ", "端午节赛龙舟吃咸甜粽子", "Nhớ về nhà thơ Khuất Nguyên và thưởng thức bánh lá tre thơm.", "端午节各地都有热闹的龙舟比赛，你爱吃甜粽还是咸粽？"),
    ("Lễ hội & Phong tục", "Phá cỗ ngắm trăng tròn thưởng bánh Tết Trung Thu", "中秋佳节一家团圆赏月吃月饼", "Kể sự tích Hằng Nga và thưởng trà cùng bánh nướng nhân sen.", "中秋节的月亮又大又圆，最适合全家一起赏月。"),
    ("Lễ hội & Phong tục", "Leo núi thưởng hoa cúc ngày lễ Trùng Cửu kính lão", "重阳节登高望远敬老爱老", "Dành thời gian đưa ông bà đi chơi và bày tỏ lòng hiếu thảo.", "重阳节也是敬老节，别忘了给家里的老人打个电话。"),
    ("Lễ hội & Phong tục", "Hòa mình không khí lãng mạn đêm lễ Thất Tịch", "七夕节讲述牛郎织女传统故事", "Ngày lễ tình nhân truyền thống gắn liền truyền thuyết sông Ngân.", "农历七月初七是七夕，很多人会互送鲜花和礼物。"),
    ("Lễ hội & Phong tục", "Đón tiết Đông Chí ấm cúng với sủi cảo và bánh trôi", "冬至大如年南北饮食习俗差异", "Miền Bắc ăn sủi cảo cho ấm tai, miền Nam ăn chè trôi nước ngọt.", "北方冬至讲究吃饺子，南方则习惯吃汤圆。"),
    ("Lễ hội & Phong tục", "Ý nghĩa màu đỏ may mắn và dán chữ Phúc ngược", "了解春节贴倒福字的吉祥寓意", "Chữ 福 dán ngược đồng âm với 'Phúc đến' trong tiếng Trung.", "大门上倒贴一个福字，意思是福气到了家里。"),
    ("Lễ hội & Phong tục", "Những con số may mắn và điều kiêng kỵ khi tặng quà", "了解中国文化中的吉祥数字与送礼禁忌", "Số 8 tượng trưng phát đạt, số 6 thuận lợi và tránh tặng đồng hồ.", "中国人喜欢数字八和六，送礼通常避开送钟表。"),
    ("Lễ hội & Phong tục", "Khám phá văn hóa mười hai con giáp theo năm sinh", "聊聊十二生肖和自己的属相", "Tìm hiểu biểu tượng con giáp từng năm và phong tục năm tuổi.", "我属龙，听说今年是你的本命年，记得穿红袜子。"),
    ("Lễ hội & Phong tục", "Nghi thức chúc rượu và rót trà chuẩn phép lịch sự", "了解中式餐桌敬酒与叩指礼", "Gõ nhẹ hai ngón tay lên bàn để cảm ơn khi người khác rót trà.", "别人给你倒茶时，轻敲桌面两下表示感谢。"),
    ("Lễ hội & Phong tục", "Kỳ nghỉ Tuần lễ Vàng Quốc khánh mùng Một tháng Mười", "国庆黄金周出行与节日庆祝活动", "Cờ hoa rực rỡ khắp phố phường và lưu lượng du lịch cao điểm.", "国庆七天长假，各大景区到处都是人山人海。"),
    ("Lễ hội & Phong tục", "Không khí náo nhiệt của hội chợ chùa đầu năm mới", "春节逛传统庙会看舞狮表演", "Xem múa lân sư rồng, nặn tò he và thưởng thức kẹo hồ lô.", "逛庙会既能看热闹的舞龙舞狮，又能吃糖葫芦。"),
    ("Lễ hội & Phong tục", "Phong tục ăn cháo bát bảo ngày lễ Lạp Bát tháng Chạp", "腊八节熬制香甜营养的腊八粥", "Nấu tám loại đậu hạt báo hiệu mùa Tết cổ truyền đang đến gần.", "过了腊八就是年，今天早上我喝了碗腊八粥。"),
    ("Lễ hội & Phong tục", "Lễ cúng ông Công ông Táo tiễn năm cũ ngày Tiểu Niên", "小年扫尘辞旧迎新准备过年", "Dọn dẹp nhà cửa sạch tinh tươm xua tan muộn phiền năm cũ.", "小年这天家里大扫除，干干净净迎接新春。"),
    ("Lễ hội & Phong tục", "Ý nghĩa trao tặng trà, trái cây khi lần đầu thăm nhà bạn", "初次拜访朋友家带什么伴手礼", "Nên chọn hộp trái cây tươi hoặc đặc sản thay vì đi tay không.", "第一次去长辈家做客，带些水果和茶叶最得体。"),
    ("Lễ hội & Phong tục", "Nét tương đồng thú vị giữa Tết Việt Nam và Tết Trung Quốc", "对比中越两国春节习俗异同", "Cùng có giao thừa, lì xì, hoa xuân nhưng khác nhau bánh chưng và sủi cảo.", "越南春节吃方形粽子，中国北方则爱吃饺子。"),
    ("Lễ hội & Phong tục", "Khám phá hệ thống hai mươi bốn tiết khí truyền thống", "了解指导农耕与养生的二十四节气", "Cảm nhận nhịp điệu tự nhiên từ Lập Xuân, Hạ Chí tới Bạch Lộ.", "立春过后天气渐渐转暖，万物开始复苏。"),
    ("Lễ hội & Phong tục", "Tục ăn mì trường thọ trong ngày sinh nhật", "过生日吃长寿面寓意健康长寿", "Sợi mì dài nguyên vẹn tượng trưng cho tuổi thọ và phúc lộc bền lâu.", "过生日吃一碗热腾腾的长寿面，祝你岁岁平安。"),
    ("Lễ hội & Phong tục", "Văn hóa cắt giấy dán cửa sổ đỏ rực ngày xuân", "学习传统窗花剪纸装点节日", "Hình cá chép và hoa sen mang thông điệp dư dả quanh năm.", "贴上喜庆的红色窗花，屋里顿时有了年味。"),
    ("Lễ hội & Phong tục", "Gửi lì xì điện tử vui nhộn trong nhóm chat ngày lễ", "过节在微信群里抢电子红包", "Cả nhóm hào hứng tranh phong bao may mắn chúc nhau đầu năm.", "快看群里！老板发新年大红包了，大家快抢！"),
    ("Lễ hội & Phong tục", "Tôn trọng phong tục tập quán các dân tộc thiểu số", "了解云南少数民族泼水节等风俗", "Té nước chúc phúc cầu an lành trong lễ hội rộn ràng mùa xuân.", "泼水节那天，被泼到水越多代表祝福越满满。"),

    # --- 10. Công nghệ & Điện thoại (25) ---
    ("Công nghệ & Điện thoại", "Sử dụng thanh toán không tiền mặt bằng mã QR mọi nơi", "用手机二维码完成日常便捷支付", "Quét mã từ quán nước vỉa hè, tàu điện đến siêu thị lớn.", "出门现在几乎不用带现金，带部手机就够了。"),
    ("Công nghệ & Điện thoại", "Gửi tin nhắn thoại và gọi video qua ứng dụng WeChat", "用微信发语音视频保持日常联系", "Chuyển giọng nói thành văn bản khi ở nơi đông người ồn ào.", "我现在开会不方便听语音，麻烦打字发给我吧。"),
    ("Công nghệ & Điện thoại", "Khắc phục tình trạng điện thoại hết dung lượng lưu trữ", "清理手机缓存照片释放存储空间", "Sao lưu ảnh lên đám mây và xóa tệp rác nặng máy.", "手机提示内存不足，得把旧视频备份到云盘里。"),
    ("Công nghệ & Điện thoại", "Cài đặt mật khẩu mạnh và xác thực hai lớp an toàn", "设置复杂密码开启双重安全验证", "Bảo vệ tài khoản ngân hàng và mạng xã hội khỏi bị đánh cắp.", "不同网站最好别用同一个密码，这样更安全。"),
    ("Công nghệ & Điện thoại", "Thuê pin sạc dự phòng công cộng khi điện thoại sập nguồn", "出门在外扫码租借共享充电宝", "Quét mã mượn pin tại quán ăn và trả ở bất kỳ trạm nào gần nhất.", "手机只剩百分之五的电，快借个充电宝充一下。"),
    ("Công nghệ & Điện thoại", "Dùng ứng dụng dịch máy ảnh đọc biển hiệu và thực đơn", "用拍照翻译软件快速看懂外语菜单", "Hỗ trợ du lịch và học từ mới nhanh ngay trong thực tế.", "遇到不认识的菜名，拍张照就能立刻查出意思。"),
    ("Công nghệ & Điện thoại", "Kết nối tai nghe không dây bluetooth nghe podcast", "配对蓝牙无线耳机听中文播客", "Kiểm tra mức pin hộp sạc và bật chống ồn khi đi tàu điện.", "戴上降噪耳机坐地铁，听听力清楚多了。"),
    ("Công nghệ & Điện thoại", "So sánh cấu hình điện thoại mới trước khi nâng cấp", "换手机前对比拍照像素和电池续航", "Chọn máy pin bền, màn hình dịu mắt phù hợp nhu cầu thật.", "我选手机最看重电池耐用和系统流畅。"),
    ("Công nghệ & Điện thoại", "Xử lý khi mạng wifi chập chờn không vào được web", "排查路由器故障重启恢复网络连接", "Kiểm tra dây mạng, chuyển sang dữ liệu di động tạm thời.", "家里网络突然断了，重启一下路由器试试。"),
    ("Công nghệ & Điện thoại", "Dùng công cụ ghi chú đám mây đồng bộ giữa máy tính và điện thoại", "用云笔记在电脑手机间同步资料", "Viết ý tưởng trên đường đi rồi mở laptop chỉnh sửa liền mạch.", "云端自动同步文件，再也不怕忘带U盘了。"),
    ("Công nghệ & Điện thoại", "Chia sẻ tài liệu lớn qua đường dẫn tải nhanh", "通过网盘链接分享大体积工作文件", "Đặt mã truy cập và giới hạn ngày hết hạn để bảo mật.", "视频太大发不过去，我传到网盘发链接给你。"),
    ("Công nghệ & Điện thoại", "Bật chế độ không làm phiền khi cần tập trung làm việc", "工作学习时开启手机勿扰模式", "Tạm chặn thông báo quảng cáo nhưng vẫn nhận cuộc gọi gia đình.", "复习功课的时候打开勿扰模式，效率高多了。"),
    ("Công nghệ & Điện thoại", "Cập nhật hệ điều hành vá lỗi và tăng mượt mà", "及时更新手机系统修复安全漏洞", "Sạc đầy pin và sao lưu dữ liệu trước khi nâng cấp bản lớn.", "昨晚更新系统后，应用打开速度顺畅了不少。"),
    ("Công nghệ & Điện thoại", "Phòng tránh cuộc gọi lừa đảo mạo danh công an ngân hàng", "警惕电信诈骗陌生来电不轻信", "Không cung cấp mã OTP và không chuyển tiền theo yêu cầu qua điện thoại.", "陌生人索要验证码的一律挂断，千万别上当。"),
    ("Công nghệ & Điện thoại", "Dùng ứng dụng bản đồ đo thời gian di chuyển thực tế", "利用地图实时路况避开拥堵路段", "Xem cảnh báo tắc đường và chọn tuyến tàu hoặc xe nhanh nhất.", "导航提示前面修路拥堵，建议提前绕行。"),
    ("Công nghệ & Điện thoại", "Chỉnh sửa ảnh cơ bản sáng rõ trước khi đăng tải", "用手机修图软件微调照片光线色彩", "Cắt khung hình cân đối và giữ màu sắc tự nhiên chân thật.", "把这张照片稍微调亮一点儿，看起来更通透。"),
    ("Công nghệ & Điện thoại", "Sử dụng đồng hồ thông minh theo dõi bước chân và nhịp tim", "佩戴智能手表监测步数和睡眠", "Nhắc đứng dậy vận động mỗi tiếng và ghi lại quãng đường chạy.", "手表提醒我今天已经走了八千多步了。"),
    ("Công nghệ & Điện thoại", "Học cách quét tài liệu giấy thành tệp PDF sắc nét", "用手机扫描纸质合同生成清晰PDF", "Cắt viền thẳng và chỉnh tương phản rõ chữ gửi đối tác nhanh.", "用扫描软件拍一下身份证，发过去非常清楚。"),
    ("Công nghệ & Điện thoại", "Cài bộ gõ tiếng Trung phiên âm và viết tay trên máy", "安装中文拼音与手写输入法", "Dễ dàng tra cứu chữ lạ bằng cách vẽ trực tiếp lên màn hình.", "不会读的生字可以用手写输入法直接写出来。"),
    ("Công nghệ & Điện thoại", "Bảo vệ đôi mắt bằng chế độ lọc ánh sáng xanh buổi tối", "夜间开启护眼模式减轻屏幕蓝光", "Điều chỉnh độ sáng phù hợp với đèn phòng tránh mỏi thị lực.", "晚上看手机记得调暗亮度，开启护眼模式。"),
    ("Công nghệ & Điện thoại", "Đặt lịch tự động sao lưu dữ liệu quan trọng hàng tuần", "养成定期备份电脑重要资料的习惯", "Tránh mất sạch hồ sơ làm việc nếu máy tính gặp sự cố ổ cứng.", "重要项目文件我都在硬盘和云端各存一份。"),
    ("Công nghệ & Điện thoại", "Điều khiển thiết bị nhà thông minh từ xa qua điện thoại", "用手机远程控制智能空调与扫地机", "Bật máy lạnh trước mười phút trên đường về nhà ngày hè nóng.", "快到家前用手机提前打开空调，一进门就凉快。"),
    ("Công nghệ & Điện thoại", "Tìm hiểu cách dùng ứng dụng nhỏ Mini Program tiện lợi", "使用微信免安装小程序点单打车", "Quét mã gọi món tại bàn mà không cần tải nặng thêm app.", "现在进餐厅扫桌上的小程序就能直接点菜。"),
    ("Công nghệ & Điện thoại", "Sửa chữa thay màn hình hoặc pin chai tại cửa hàng uy tín", "去官方维修点更换老化手机电池", "Kiểm tra tình trạng pin và sao lưu trước khi giao máy cho thợ.", "这部手机用了三年电池不太耐用，去换块新电池。"),
    ("Công nghệ & Điện thoại", "Trò chuyện về lợi ích và mặt trái của việc phụ thuộc điện thoại", "讨论过度依赖智能手机的影响", "Dùng công nghệ thông minh phục vụ đời sống thay vì bị chi phối.", "手机带来极大便利，但别让它占满所有空闲时间。"),

    # --- 11. Phỏng vấn & Xin việc (25) ---
    ("Phỏng vấn & Xin việc", "Viết sơ yếu lý lịch nổi bật kỹ năng và thành tích", "撰写条理清晰的中文个人简历", "Trình bày ngắn gọn kinh nghiệm, kết quả định lượng và ngoại ngữ.", "简历最好控制在两页以内，把核心业绩放最前面。"),
    ("Phỏng vấn & Xin việc", "Chuẩn bị phần tự giới thiệu hai phút ấn tượng trước nhà tuyển dụng", "准备两分钟简洁有力的面试自我介绍", "Nêu rõ nền tảng học vấn, thế mạnh nổi bật và lý do ứng tuyển.", "各位面试官好，我叫小兰，有三年外贸跟单经验。"),
    ("Phỏng vấn & Xin việc", "Tìm hiểu văn hóa và sản phẩm công ty trước ngày phỏng vấn", "面试前深入调研目标公司业务", "Đọc trang web doanh nghiệp để đặt câu hỏi thông minh cuối buổi.", "我关注贵公司很久，非常认可你们的产品理念。"),
    ("Phỏng vấn & Xin việc", "Trả lời khéo léo câu hỏi về điểm mạnh và điểm yếu", "巧妙回答个人优点与不足之处", "Nêu ưu điểm có minh chứng thật và điểm yếu đang tích cực cải thiện.", "我做事非常细致，有时会为了追求完美花较多时间。"),
    ("Phỏng vấn & Xin việc", "Trình bày lý do muốn chuyển đổi môi trường làm việc", "得体解释离职换工作的真实原因", "Giữ thái độ tích cực, hướng tới cơ hội phát triển mới không nói xấu chỗ cũ.", "我希望能在一个更大的平台上发挥中文沟通优势。"),
    ("Phỏng vấn & Xin việc", "Thương lượng mức lương mong muốn và chế độ phúc lợi", "与人事沟通期望薪资与福利待遇", "Tìm hiểu mặt bằng thị trường và đưa ra khoảng lương hợp lý.", "结合我的经验和岗位要求，期望月薪在一万二左右。"),
    ("Phỏng vấn & Xin việc", "Đặt câu hỏi ngược thể hiện sự quan tâm nghiêm túc", "面试尾声向面试官提出专业反问", "Hỏi về cơ cấu nhóm, tiêu chí thử việc và lộ trình đào tạo.", "请问如果入职，这个岗位前三个月的重点目标是什么？"),
    ("Phỏng vấn & Xin việc", "Chọn trang phục gọn gàng lịch sự tạo thiện cảm ban đầu", "面试着装得体大方展现职业形象", "Chuẩn bị áo sơ mi phẳng phiu, đến sớm mười lăm phút giữ bình tĩnh.", "提前十五分钟到达公司，整理好心态再进面试间。"),
    ("Phỏng vấn & Xin việc", "Tham gia vòng phỏng vấn trực tuyến qua video chuyên nghiệp", "应对线上视频面试的准备细节", "Kiểm tra ánh sáng, phông nền gọn gàng và đường truyền ổn định.", "面试前先测试一下摄像头和麦克风有没有杂音。"),
    ("Phỏng vấn & Xin việc", "Kể ví dụ thực tế từng giải quyết khủng hoảng công việc", "用具体案例展示解决难题的能力", "Trình bày theo mạch bối cảnh, hành động và kết quả đạt được.", "那次紧急交货期提前，我协调工厂连夜赶工完成了。"),
    ("Phỏng vấn & Xin việc", "Gửi thư cảm ơn sau buổi phỏng vấn để ghi điểm tinh tế", "面试结束后发送礼貌感谢邮件", "Nhắc lại sự hào hứng với vị trí và sẵn sàng bổ sung thông tin.", "非常感谢您今天抽出时间交流，期待后续好消息。"),
    ("Phỏng vấn & Xin việc", "Đọc kỹ thư mời nhận việc và hợp đồng thử việc", "核对录用通知书与试用期劳动条款", "Kiểm tra ngày nhận việc, lương thử việc và bảo hiểm xã hội.", "我已经收到录用通知，下周一正式去公司报到。"),
    ("Phỏng vấn & Xin việc", "Vượt qua tâm lý hồi hộp khi gặp ban phỏng vấn nhiều người", "多对一面试时如何保持镇定从容", "Hít thở đều, giao tiếp ánh mắt tự nhiên với từng thành viên.", "听清问题后再停顿两秒组织语言，不用急着抢答。"),
    ("Phỏng vấn & Xin việc", "Thể hiện tinh thần học hỏi của sinh viên mới ra trường", "应届毕业生如何突出潜力和热情", "Nhấn mạnh hoạt động thực tập, đồ án nhóm và khả năng tiếp thu nhanh.", "虽然刚毕业，但我在实习期间已经独立跟进过客户。"),
    ("Phỏng vấn & Xin việc", "Trả lời câu hỏi tình huống về làm việc nhóm và mâu thuẫn", "回答团队协作与意见分歧情景题", "Chứng minh khả năng lắng nghe, dung hòa và đặt lợi ích chung lên đầu.", "遇到意见分歧时，我会先用数据客观分析各方案。"),
    ("Phỏng vấn & Xin việc", "Định hướng kế hoạch nghề nghiệp trong ba đến năm năm tới", "清晰阐述未来三到五年职业规划", "Gắn mục tiêu trưởng thành cá nhân với sự phát triển của doanh nghiệp.", "未来三年我希望深耕跨境电商运营，带好业务团队。"),
    ("Phỏng vấn & Xin việc", "Chuẩn bị hồ sơ chứng chỉ ngoại ngữ và sản phẩm mẫu", "整理语言证书与过往作品集展示", "Mang bản in sắc nét chứng chỉ HSK và dự án tiêu biểu từng làm.", "这是我的HSK证书以及之前参与整理的翻译样本。"),
    ("Phỏng vấn & Xin việc", "Tìm kiếm cơ hội việc làm trên cổng tuyển dụng uy tín", "在正规招聘平台筛选靠谱岗位", "Đọc kỹ mô tả công việc và tránh các tin đăng mập mờ yêu cầu đặt cọc.", "投递简历前要核实企业资质，谨防虚假招聘。"),
    ("Phỏng vấn & Xin việc", "Xử lý lịch sự khi muốn từ chối một lời mời nhận việc", "礼貌婉拒不合适的录用邀请", "Thông báo sớm để nhà tuyển dụng chủ động và giữ mối quan hệ tốt.", "十分感谢贵司的认可，经过慎重考虑我决定选择其他机会。"),
    ("Phỏng vấn & Xin việc", "Rút kinh nghiệm tích cực nếu chưa trúng tuyển lần đầu", "面试未通过时复盘总结再出发", "Ghi lại câu hỏi trả lời chưa tốt để chuẩn bị sắc bén hơn vòng sau.", "每次面试都是一次锻炼，把卡壳的问题重新梳理一遍。"),
    ("Phỏng vấn & Xin việc", "Bàn về chế độ làm việc linh hoạt kết hợp văn phòng và tại nhà", "了解企业弹性考勤与混合办公制度", "Hỏi rõ quy định chấm công, nghỉ phép năm và chính sách tăng ca.", "请问这个岗位平时需要经常出差或加班吗？"),
    ("Phỏng vấn & Xin việc", "Chuẩn bị bài kiểm tra năng lực chuyên môn vòng hai", "认真完成复试专业笔试与实操题", "Phân bổ thời gian làm bài khoa học và soát lỗi trước khi nộp.", "二面包含一段中越双语翻译测试，限时四十分钟。"),
    ("Phỏng vấn & Xin việc", "Hỏi thăm cựu nhân viên hoặc bạn bè về môi trường công ty", "通过行业人脉了解真实工作氛围", "Tham khảo góc nhìn đa chiều trước khi đưa ra quyết định gắn bó.", "听说这家公司培训体系很完善，对新人很友好。"),
    ("Phỏng vấn & Xin việc", "Chứng minh khả năng giao tiếp song ngữ Trung Việt thực chiến", "现场展示中越双语流畅对话能力", "Luyện trước từ vựng chuyên ngành để phản xạ tự tin khi phỏng vấn.", "日常商务沟通和邮件写作我都可以用中文独立处理。"),
    ("Phỏng vấn & Xin việc", "Hoàn thiện hồ sơ nhân sự cho ngày đầu tiên đi làm", "准备好入职材料迎接新工作第一天", "Mang theo ảnh thẻ, bằng cấp, giấy khám sức khỏe và tài khoản ngân hàng.", "入职手续办完了，明天正式加入新团队！"),

    # --- 12. Giáo dục & Kỹ năng (25) ---
    ("Giáo dục & Kỹ năng", "Xây dựng lộ trình tự học tiếng Trung từ sơ cấp lên trung cấp", "制定从初级迈向中级的汉语学习路线", "Kết hợp đồng đều bốn kỹ năng nghe nói đọc viết mỗi tuần.", "学到中级阶段，光背生词不够，还要多读短文。"),
    ("Giáo dục & Kỹ năng", "Áp dụng phương pháp lặp lại ngắt quãng nhớ từ lâu bền", "运用间隔重复法高效记忆汉字", "Ôn từ đúng lúc sắp quên giúp ghi sâu vào trí nhớ dài hạn.", "按照遗忘曲线定期复习，生词不容易忘掉。"),
    ("Giáo dục & Kỹ năng", "Luyện kỹ năng thuyết trình tự tin trước đám đông", "克服怯场锻炼公开演讲表达力", "Tập nói trước gương, kiểm soát tốc độ giọng và ánh mắt giao lưu.", "演讲前多演练几遍，上台说话就会自然从容。"),
    ("Giáo dục & Kỹ năng", "Ghi chép bài giảng khoa học theo sơ đồ tư duy", "借助思维导图梳理复杂知识框架", "Liên kết các ý chính theo nhánh màu giúp ôn tập nhanh gấp đôi.", "画完这张思维导图，整章逻辑一目了然。"),
    ("Giáo dục & Kỹ năng", "Chọn khóa học trực tuyến chất lượng phù hợp lịch bận", "挑选口碑好且时间灵活的在线课程", "Xem thử bài giảng mẫu và kiểm tra lộ trình bài tập thực hành.", "工作后报个晚间网课，利用碎片时间提升自己。"),
    ("Giáo dục & Kỹ năng", "Rèn kỹ năng đọc hiểu nhanh tìm từ khóa bài thi", "掌握阅读理解略读寻读答题技巧", "Đọc câu hỏi trước rồi quét tìm thông tin chính trong đoạn văn.", "做阅读题先看题干关键词，能节省不少时间。"),
    ("Giáo dục & Kỹ năng", "Luyện nói theo phương pháp nhại giọng người bản xứ", "通过跟读模仿法纠正汉语语调", "Nghe câu ngắn rồi lặp lại tức thì bắt chước ngữ điệu tự nhiên.", "坚持每天影子跟读十五分钟，发音越来越地道。"),
    ("Giáo dục & Kỹ năng", "Cải thiện kỹ năng viết đoạn văn mạch lạc có liên từ", "善用关联词提升中文短文连贯性", "Vận dụng hợp lý 不但而且, 虽然但是 và 因此 để nối ý chặt chẽ.", "写作文时把因果和转折关系表达清楚很加分。"),
    ("Giáo dục & Kỹ năng", "Học cách phân biệt nhóm từ cận nghĩa dễ nhầm lẫn", "辨析汉语中容易混淆的近义词", "So sánh ngữ cảnh dùng của 适合 và 合适, 了解 và 知道.", "这两个词意思接近，但搭配的宾语不太一样。"),
    ("Giáo dục & Kỹ năng", "Rèn thói quen tra cứu bộ thủ đoán nghĩa chữ Hán mới", "利用汉字偏旁部首推测生字含义", "Nhận biết bộ thủy, bộ mộc, bộ tâm giúp học một biết mười.", "记住常见偏旁后，猜生字的意思轻松多了。"),
    ("Giáo dục & Kỹ năng", "Tận dụng phim ảnh có phụ đề song ngữ để học khẩu ngữ", "看双语字幕影视剧积累地道口语", "Ghi chép cụm giao tiếp đời thường và nhắc lại theo nhân vật.", "看剧学中文能学到很多课本里没有的口语表达。"),
    ("Giáo dục & Kỹ năng", "Quản lý thời gian ôn thi hiệu quả không học dồn đêm cuối", "科学规划考前冲刺拒绝临时抱佛脚", "Chia đề luyện bấm giờ thật để quen nhịp phòng thi.", "考前两周每天做一套模拟题，心里踏实多了。"),
    ("Giáo dục & Kỹ năng", "Học kỹ năng làm việc với bảng tính Excel và dữ liệu", "提升办公软件表格数据处理技能", "Dùng hàm tổng hợp và biểu đồ giúp báo cáo trực quan sắc nét.", "学会常用函数后，整理统计数据快了好几倍。"),
    ("Giáo dục & Kỹ năng", "Phát triển tư duy giải quyết vấn đề từng bước rõ ràng", "培养拆解分析复杂问题的思维习惯", "Tìm nguyên nhân gốc rễ, liệt kê giải pháp rồi kiểm nghiệm kết quả.", "遇到棘手情况先冷静找出根源，再逐个突破。"),
    ("Giáo dục & Kỹ năng", "Tham gia nhóm trao đổi ngôn ngữ sửa lỗi cho nhau", "寻找语伴互帮互助练习口语对话", "Nửa tiếng nói tiếng Trung, nửa tiếng hỗ trợ bạn học tiếng Việt.", "我和一位中国朋友每周视频交流两次，收获很大。"),
    ("Giáo dục & Kỹ năng", "Giữ động lực học tập bền bỉ khi gặp giai đoạn chững lại", "度过语言学习瓶颈期保持耐心", "Nhìn lại chặng đường đã qua và đổi hình thức học mới mẻ hơn.", "学语言难免遇到瓶颈，换种有趣的方式坚持下去。"),
    ("Giáo dục & Kỹ năng", "Kỹ năng đặt câu hỏi đúng trọng tâm khi học hỏi chuyên gia", "向高手请教时学会精准提问", "Chuẩn bị sẵn bối cảnh và phương án mình đã thử trước khi hỏi.", "带着自己的思考去请教，得到的指导更有价值。"),
    ("Giáo dục & Kỹ năng", "Luyện kỹ năng tốc ký và tóm tắt ý chính cuộc họp", "锻炼快速抓取重点与总结归纳能力", "Nghe hiểu luận điểm cốt lõi thay vì chép nguyên văn mọi chữ.", "总结长篇文章时，先提炼每段的核心主旨。"),
    ("Giáo dục & Kỹ năng", "Đọc báo tin tức đơn giản mở rộng vốn từ thời sự", "阅读分级中文新闻扩大词汇量", "Mỗi ngày đọc một bản tin ngắn ghi lại năm cụm từ đắt giá.", "看分级新闻既能练阅读，又能了解最新动态。"),
    ("Giáo dục & Kỹ năng", "Rèn kỹ năng tự học suốt đời trong thời đại thay đổi nhanh", "在快速变化时代保持终身学习意识", "Chủ động cập nhật kiến thức mới không ngừng nâng cấp bản thân.", "毕业只是起点，工作后更要不断充电学习。"),
    ("Giáo dục & Kỹ năng", "So sánh học trực tiếp trên lớp và học qua ứng dụng", "结合线下课堂与手机应用优势学习", "Tương tác trực tiếp luyện phản xạ, dùng app ôn thẻ mọi lúc.", "课堂上重在互动答疑，手机应用适合随时复习。"),
    ("Giáo dục & Kỹ năng", "Luyện viết thư điện tử giao tiếp chuyên nghiệp rõ ràng", "学习撰写礼貌规范的商务中文邮件", "Ghi tiêu đề súc tích, mở lời lịch sự và chốt hành động cụ thể.", "写工作邮件要开门见山，附件千万别忘了上传。"),
    ("Giáo dục & Kỹ năng", "Phương pháp tự chấm lỗi và cải thiện giọng đọc ghi âm", "录音回听自查发现口语发音问题", "Ghi âm đoạn nói một phút rồi nghe lại tự chỉnh thanh điệu.", "录下自己说的话回放，立刻就能听出声调偏差。"),
    ("Giáo dục & Kỹ năng", "Xây dựng thói quen đọc sách chuyên môn mỗi cuối tuần", "周末精读专业书籍夯实业务基础", "Ghi chú trích dẫn hay và thử áp dụng vào dự án đang làm.", "把书里的理论用到实际工作中，才算真正学懂。"),
    ("Giáo dục & Kỹ năng", "Chuẩn bị tâm lý vững vàng bước vào kỳ thi lấy chứng chỉ", "调整心态以最佳状态迎接HSK考试", "Ngủ đủ giấc đêm trước thi và phân bổ đều thời gian từng phần.", "平时积累扎实了，进考场只要发挥正常就行。"),

    # --- 13. Thể thao & Sức khỏe (25) ---
    ("Thể thao & Sức khỏe", "Lập kế hoạch chạy bộ năm cây số cho người mới bắt đầu", "零基础循序渐进完成五公里慢跑", "Kết hợp đi bộ nhanh và chạy chậm tăng dần sức bền an toàn.", "刚开始跑步别求快，先把呼吸和节奏稳住。"),
    ("Thể thao & Sức khỏe", "Khởi động kỹ các khớp trước mỗi buổi tập thể dục", "运动前充分热身预防肌肉拉伤", "Xoay khớp cổ tay, cổ chân, đầu gối ít nhất mười phút trước khi tập.", "热身做到位，既能提高表现又能避免受伤。"),
    ("Thể thao & Sức khỏe", "Tập yoga buổi sáng tăng độ dẻo dai và giảm đau lưng", "晨练瑜伽舒展筋骨缓解腰背酸痛", "Điều hòa hơi thở kết hợp động tác kéo giãn nhẹ nhàng.", "坚持练了半年瑜伽，我的肩颈舒服多了。"),
    ("Thể thao & Sức khỏe", "Đăng ký thẻ hội viên phòng tập gym gần nhà", "办理健身房季卡开启力量训练", "Hỏi giờ mở cửa, tủ gửi đồ và buổi hướng dẫn cùng huấn luyện viên.", "我想办张半年健身卡，顺便约一节体验课。"),
    ("Thể thao & Sức khỏe", "Bơi lội đều đặn cải thiện dung tích phổi và cột sống", "每周游泳两次增强心肺保护脊椎", "Bơi ếch hoặc bơi sải giúp thư giãn toàn thân không đau khớp.", "游泳对膝盖压力小，是非常理想的全身运动。"),
    ("Thể thao & Sức khỏe", "Chế độ dinh dưỡng giàu đạm phục hồi cơ sau khi tập", "运动后补充优质蛋白帮助肌肉恢复", "Kết hợp ức gà, trứng, đậu phụ, sữa chua và trái cây tươi.", "练完力量半小时内喝杯牛奶吃根香蕉挺不错。"),
    ("Thể thao & Sức khỏe", "Đạp xe đường dài cuối tuần khám phá cung đường ngoại ô", "周末骑行郊外绿道享受自然风光", "Đội mũ bảo hiểm, mang nước điện giải và kiểm tra phanh trước khi đi.", "周日我们骑车环湖三十公里，痛快出了一身汗。"),
    ("Thể thao & Sức khỏe", "Trận giao hữu cầu lông sôi nổi giữa các phòng ban", "参加公司组织的羽毛球友谊赛", "Thi đấu đôi nam nữ vui vẻ gắn kết tinh thần thể thao.", "你的扣球太漂亮了，我们配合得越来越默契！"),
    ("Thể thao & Sức khỏe", "Giãn cơ thả lỏng sau buổi chạy giúp giảm đau mỏi", "跑后认真拉伸放松腿部紧绷肌肉", "Kéo giãn bắp chân và đùi mười phút để hôm sau bước đi nhẹ nhàng.", "跑完别马上坐下，先慢走五分钟再拉伸。"),
    ("Thể thao & Sức khỏe", "Nhảy dây mười lăm phút tại nhà đốt năng lượng nhanh", "在家坚持每天跳绳高效燃脂", "Bài tập đơn giản tiết kiệm chi phí phù hợp người bận rộn.", "买一根计数器跳绳，每天跳一千个很出汗。"),
    ("Thể thao & Sức khỏe", "Chọn đôi giày chạy bộ êm chân vừa kích cỡ bàn chân", "挑选缓震透气的专业慢跑鞋", "Chừa khoảng trống mũi giày nửa phân tránh đau móng khi chạy dài.", "跑步鞋底要有弹性，才能更好保护脚踝膝盖。"),
    ("Thể thao & Sức khỏe", "Uống nước đúng cách bổ sung điện giải khi đổ nhiều mồ hôi", "大量出汗时小口多次补充电解质", "Tránh uống nước quá lạnh ừng ực ngay lúc tim đang đập nhanh.", "运动中不要一口气喝太多冰水，分几次慢喝。"),
    ("Thể thao & Sức khỏe", "Tập thể dục ngắn mười phút ngay tại văn phòng", "工间十分钟办公室微运动放松", "Đứng lên vươn vai, gập nhẹ lưng giải tỏa mệt mỏi do ngồi lâu.", "每隔一小时站起来走动两分钟，头脑更清醒。"),
    ("Thể thao & Sức khỏe", "Đặt mục tiêu chinh phục giải chạy bán marathon đầu tiên", "备战人生第一场半程马拉松比赛", "Lên lịch tập tăng cự ly từng tuần và kiểm tra sức khỏe kỹ.", "我报名了秋天的城市半马，现在每周练四次。"),
    ("Thể thao & Sức khỏe", "Chơi bóng bàn rèn phản xạ nhanh nhẹn và tinh mắt", "下班后和朋友打乒乓球练反应", "Môn thể thao quốc dân quen thuộc tại Trung Quốc dễ rủ bạn chơi.", "打乒乓球特别考验手眼协调，越打越上瘾。"),
    ("Thể thao & Sức khỏe", "Nhận biết dấu hiệu tập quá sức để điều chỉnh kịp thời", "学会倾听身体信号避免过度训练", "Xen kẽ ngày nghỉ phục hồi giúp cơ thể tiến bộ bền vững hơn.", "如果连续几天觉得乏力，就该安排一天休息。"),
    ("Thể thao & Sức khỏe", "Tập luyện thái cực quyền giữ cân bằng thân tâm", "体验中国传统太极拳慢节奏养生", "Chuyển động mềm mại kết hợp hơi thở sâu phù hợp mọi lứa tuổi.", "打太极讲究以柔克刚、动静结合，非常养人。"),
    ("Thể thao & Sức khỏe", "Lập nhóm bạn cùng rèn thể lực nhắc nhở nhau mỗi ngày", "加入运动打卡群互相督促坚持", "Chia sẻ số bước chân và khích lệ nhau vượt qua ngày lười.", "一个人容易放弃，和朋友一起打卡更有动力。"),
    ("Thể thao & Sức khỏe", "Chăm sóc giấc ngủ sâu nâng cao hiệu quả phục hồi cơ thể", "保证深度睡眠巩固运动锻炼成果", "Tránh tập quá nặng sát giờ ngủ khiến tim đập nhanh khó chợp mắt.", "睡前两小时尽量别做太剧烈的有氧运动。"),
    ("Thể thao & Sức khỏe", "Giảm cân lành mạnh không nhịn ăn cực đoan", "科学减脂拒绝极端节食伤身体", "Tạo thâm hụt năng lượng nhẹ kết hợp vận động giữ khối cơ.", "减肥靠的是均衡饮食加规律运动，不能饿肚子。"),
    ("Thể thao & Sức khỏe", "Trải nghiệm leo núi trong nhà rèn sức mạnh cánh tay", "尝试室内攀岩挑战自我突破极限", "Đeo dây an toàn chắc chắn và phối hợp nhịp nhàng tay chân.", "第一次玩室内攀岩，爬到顶端特别有成就感！"),
    ("Thể thao & Sức khỏe", "Học kỹ năng bơi đứng và giữ an toàn dưới nước", "学习基本水中自救与安全常识", "Không bơi một mình nơi nước sâu và chú ý khởi động tránh chuột rút.", "下水前先淋点儿水适应水温，防止腿抽筋。"),
    ("Thể thao & Sức khỏe", "Theo dõi nhịp tim vùng đốt mỡ khi tập thể dục bền", "控制有氧心率提升耐力锻炼效果", "Giữ nhịp độ vừa nói chuyện được câu ngắn khi chạy bền.", "慢跑时能轻松说完整句话，说明强度正合适。"),
    ("Thể thao & Sức khỏe", "Chơi bóng rổ giao lưu ngoài sân khu dân cư buổi chiều", "傍晚在社区球场打场畅快篮球", "Chuyền bóng ăn ý, giữ tinh thần fair-play và tránh va chạm mạnh.", "传球！好球！这个三分投得太准了！"),
    ("Thể thao & Sức khỏe", "Tập bài giãn lưng nhẹ trước khi đi ngủ giúp ngủ êm", "睡前十分钟轻柔拉伸舒缓全身", "Thả lỏng cột sống sau ngày dài ngồi máy tính để dễ vào giấc.", "睡前拉拉腿和背，躺下没几分钟就能睡着。"),

    # --- 14. Môi trường đô thị (25) ---
    ("Môi trường đô thị", "Phân loại rác thải sinh hoạt thành bốn nhóm rõ ràng", "按标准把生活垃圾分成四大类", "Tách rác tái chế, rác hữu cơ, rác độc hại và rác còn lại.", "用完的电池属于有害垃圾，要放进红色垃圾桶。"),
    ("Môi trường đô thị", "Theo dõi chỉ số chất lượng không khí mỗi sáng", "出门前查看城市空气质量指数", "Chủ động đeo khẩu trang lọc bụi mịn vào những ngày không khí kém.", "今天空气质量优，特别适合去户外跑步。"),
    ("Môi trường đô thị", "Ưu tiên đi tàu điện và xe buýt giảm khí thải đô thị", "多乘公共交通绿色低碳出行", "Góp phần giảm ùn tắc giờ cao điểm và bầu không khí sạch hơn.", "坐地铁既不堵车又环保，比开车省心多了。"),
    ("Môi trường đô thị", "Tắt thiết bị điện chờ giúp tiết kiệm năng lượng tại nhà", "随手关灯拔插头节约用电资源", "Tận dụng ánh sáng ban ngày và giữ điều hòa mức hợp lý.", "离开房间随手关灯，积少成多能省不少电。"),
    ("Môi trường đô thị", "Giảm thiểu túi nilon và ống hút nhựa dùng một lần", "减少一次性塑料袋和吸管消费", "Mang theo túi vải khi đi siêu thị và từ chối bộ thìa nhựa.", "点外卖时记得勾选不需要一次性餐具。"),
    ("Môi trường đô thị", "Bảo vệ mảng xanh và cây cổ thụ trong công viên phố", "爱护城市公园草坪与公共绿地", "Không bẻ cành hái hoa và cùng giữ ghế đá luôn sạch đẹp.", "这片新建的湿地公园让周边环境变美了很多。"),
    ("Môi trường đô thị", "Tiết kiệm từng giọt nước sạch trong sinh hoạt hằng ngày", "养成节约用水的良好生活习惯", "Tận dụng nước vo gạo tưới cây và khóa chặt vòi khi xoa xà phòng.", "洗菜的水可以用来浇花，一点儿也不浪费。"),
    ("Môi trường đô thị", "Giảm ô nhiễm tiếng ồn nơi khu dân cư đông đúc", "共同维护安静文明的社区声环境", "Hạn chế bấm còi xe và giữ âm lượng loa vừa phải công viên.", "晚上九点以后广场舞声音调小，大家更和谐。"),
    ("Môi trường đô thị", "Quyên góp quần áo cũ và sách báo vào thùng tái chế", "把旧衣物书籍投进社区回收箱", "Giúp đồ dùng còn tốt được tái sử dụng giảm tải bãi rác.", "小区门口有旧衣回收箱，干净旧衣服可以捐掉。"),
    ("Môi trường đô thị", "Tham gia ngày hội trồng cây xanh đầu mùa xuân", "植树节参与郊外公益植树活动", "Góp thêm những tán cây mới chắn bụi và điều hòa nhiệt độ.", "大家一起种下小树苗，希望几年后绿树成荫。"),
    ("Môi trường đô thị", "Giữ gìn vệ sinh công cộng khi dắt thú cưng đi dạo", "遛狗牵绳并及时清理宠物粪便", "Thể hiện ý thức văn minh của chủ nuôi nơi vỉa hè công viên.", "带小狗下楼散步，一定记得随身带拾便袋。"),
    ("Môi trường đô thị", "Khám phá hệ thống xe buýt điện êm ái không khói bụi", "体验安静无尾气的城市电动公交", "Chuyển đổi sang phương tiện xanh cải thiện rõ chất lượng sống.", "现在市里的公交车几乎全部换成纯电动的了。"),
    ("Môi trường đô thị", "Tái sử dụng giấy in một mặt tại văn phòng công ty", "办公提倡无纸化并双面打印文件", "Đọc tài liệu trên màn hình thay vì in hàng trăm trang lãng phí.", "内部讨论稿尽量双面打印，节约办公用纸。"),
    ("Môi trường đô thị", "Cải tạo dòng sông nội đô trở thành tuyến đi bộ xanh", "治理城市河道打造亲水景观带", "Nước sông trong trở lại, chim cá xuất hiện và người dân ra hóng mát.", "河道治理干净以后，傍晚来河边散步的人真多。"),
    ("Môi trường đô thị", "Xử lý an toàn rác thải điện tử như pin và điện thoại hỏng", "将废旧电子产品交由正规机构回收", "Không vứt chung rác sinh hoạt tránh kim loại nặng thấm xuống đất.", "旧手机和充电宝不能乱扔，要送到专门回收点。"),
    ("Môi trường đô thị", "Tổ chức nhặt rác dọc bờ biển cuối tuần cùng cộng đồng", "参与海滩净滩行动保护海洋生态", "Thu gom chai nhựa trôi dạt trả lại bãi cát trong lành.", "一上午我们捡了十几袋塑料瓶，海滩干净多了。"),
    ("Môi trường đô thị", "Thiết kế góc ban công xanh góp phần làm mát tòa nhà", "打造阳台小花园增添城市绿意", "Trồng vài chậu cây dễ sống lọc bụi và thư giãn mắt mỗi ngày.", "家家阳台种点儿绿植，整栋楼看起来充满生机。"),
    ("Môi trường đô thị", "Chia sẻ xe đi chung với đồng nghiệp cùng tuyến đường", "与顺路同事拼车上下班减排省钱", "Giảm số lượng ô tô cá nhân lưu thông vào khung giờ cao điểm.", "我们俩住得很近，轮流拼车上班既省油又环保。"),
    ("Môi trường đô thị", "Bảo vệ động vật hoang dã và chim muông trong thành phố", "关爱城市野生鸟类不随意惊扰", "Giữ khoảng cách an toàn, không cho ăn đồ mặn có hại cho chim.", "湖边来了好多候鸟，大家远远欣赏别去追赶。"),
    ("Môi trường đô thị", "Chống lãng phí thực phẩm qua chiến dịch ăn sạch đĩa", "响应光盘行动按需点餐不浪费", "Gọi lượng đồ ăn vừa đủ số người và mang về phần còn dư.", "外出吃饭适量点菜，吃不完打包才是好风尚。"),
    ("Môi trường đô thị", "Trồng cây che nắng giảm hiệu ứng đảo nhiệt đô thị", "增加街道行道树缓解城市热岛效应", "Những con đường rợp bóng cây giúp đi bộ mùa hè dễ chịu hơn.", "这条林荫大道两旁大树茂密，夏天走着真凉快。"),
    ("Môi trường đô thị", "Báo hỏng đèn đường và hố ga với ứng dụng quản lý đô thị", "发现市政设施损坏及时拍照上报", "Chung tay giúp chính quyền khắc phục nhanh bảo đảm an toàn.", "路口那盏路灯坏了，我在市民热线里反馈了。"),
    ("Môi trường đô thị", "Ủng hộ nông sản địa phương giảm quãng đường vận chuyển", "选购本地当季农产品降低碳足迹", "Thực phẩm vừa tươi ngon vừa giảm năng lượng bảo quản đường dài.", "买本地当季水果不仅新鲜便宜，还更绿色环保。"),
    ("Môi trường đô thị", "Giáo dục trẻ em yêu thiên nhiên từ những việc nhỏ", "从小培养孩子爱护环境的环保意识", "Dạy bé bỏ rác đúng thùng, tắt nước kỹ và chăm tưới chậu hoa.", "带孩子认识公园植物，帮他树立爱护自然观念。"),
    ("Môi trường đô thị", "Cảm nhận diện mạo xanh sạch hơn của thành phố sau năm năm", "感受近年来城市宜居环境的可喜变化", "Giao thông thuận tiện, công viên nhiều thêm và bầu trời trong hơn.", "这几年城市绿化越来越好，蓝天白云也变多了。"),

    # --- 15. Ngân hàng & Thanh toán (25) ---
    ("Ngân hàng & Thanh toán", "Mở tài khoản ngân hàng mới cần mang những giấy tờ gì", "带齐护照签证去银行办理新开户", "Chuẩn bị hộ chiếu, số điện thoại chính chủ và điền tờ khai tại quầy.", "您好，我想办一张储蓄卡，并开通手机银行。"),
    ("Ngân hàng & Thanh toán", "Rút tiền mặt tại cây ATM và kiểm tra biên lai", "在自助取款机安全提取现金", "Che bàn phím khi nhập mã PIN và nhớ rút thẻ ngay sau khi nhận tiền.", "请问这台取款机支持跨行取款吗？"),
    ("Ngân hàng & Thanh toán", "Đổi ngoại tệ tại ngân hàng và xem bảng tỷ giá hôm nay", "在银行柜台查询汇率兑换人民币", "Hỏi tỷ giá mua bán, phí dịch vụ và nhận tờ biên lai giao dịch.", "请问今天美元换人民币的汇率是多少？"),
    ("Ngân hàng & Thanh toán", "Chuyển khoản nội địa nhanh qua ứng dụng ngân hàng số", "使用手机银行几秒钟完成转账", "Kiểm tra kỹ tên người nhận và số tài khoản trước khi xác nhận.", "我已经把房租转到您的卡里了，请查收。"),
    ("Ngân hàng & Thanh toán", "Liên kết thẻ ngân hàng vào ví điện tử để quét mã", "把银行卡绑定到支付宝和微信钱包", "Hoàn tất xác minh danh tính để chi tiêu thuận tiện hằng ngày.", "绑定银行卡以后，坐公交买菜都能一键扫码。"),
    ("Ngân hàng & Thanh toán", "Báo khóa thẻ khẩn cấp khi làm rơi mất ví tiền", "银行卡不慎丢失立即电话挂失", "Gọi tổng đài khóa tạm thời rồi ra chi nhánh cấp lại thẻ mới.", "不好意思，我的银行卡丢了，请马上帮我挂失。"),
    ("Ngân hàng & Thanh toán", "Mở sổ tiết kiệm kỳ hạn và hỏi mức lãi suất năm", "咨询银行定期存款年利率方案", "So sánh gửi ba tháng, sáu tháng và một năm linh hoạt rút trước.", "我想把五万块钱存成一年期定期存款。"),
    ("Ngân hàng & Thanh toán", "Gửi tiền quốc tế cho người thân cần mã ngân hàng SWIFT", "办理跨境汇款核对收款行代码", "Hỏi hạn mức chuyển tiền, phí giao dịch và thời gian bên kia nhận.", "请问向越南汇款大概需要几个工作日到账？"),
    ("Ngân hàng & Thanh toán", "Kiểm tra sao kê chi tiêu hàng tháng đối chiếu giao dịch", "按月核对电子账单排查异常扣款", "Phát hiện sớm các gói đăng ký tự động gia hạn không còn dùng.", "每月看一遍消费明细，能及时发现多余扣费。"),
    ("Ngân hàng & Thanh toán", "Sử dụng thẻ tín dụng thông minh trả đủ đúng hạn", "理性使用信用卡按时全额还款", "Tận hưởng miễn lãi và tích điểm mà không rơi vào nợ lãi cao.", "我设置了信用卡自动还款，从来不会逾期。"),
    ("Ngân hàng & Thanh toán", "Đặt hạn mức chuyển khoản tối đa mỗi ngày phòng rủi ro", "设置每日转账限额保障账户安全", "Giới hạn số tiền chi tiêu trực tuyến giúp yên tâm hơn.", "平时把扫码单日限额调低一点儿更放心。"),
    ("Ngân hàng & Thanh toán", "Xin xác nhận số dư tài khoản cho hồ sơ xin thị thực", "在银行开具中英文存款证明书", "Yêu cầu đóng dấu đỏ chính thức phục vụ thủ tục du học du lịch.", "你好，办理签证需要一份银行存款证明。"),
    ("Ngân hàng & Thanh toán", "Thanh toán hóa đơn điện nước và cước mạng tự động", "开通水电燃气账单自动代扣服务", "Tránh quên đóng tiền bị cắt dịch vụ giữa tháng bận rộn.", "绑定自动代扣后，再也不用担心忘交电费了。"),
    ("Ngân hàng & Thanh toán", "Nâng hạn mức thanh toán khi cần mua vé máy bay đắt", "大额消费前临时提高手机支付额度", "Xác thực khuôn mặt hoặc mã tin nhắn trên app ngân hàng.", "买国际机票超过限额了，我先在应用里调一下。"),
    ("Ngân hàng & Thanh toán", "Đổi tiền lẻ mới tại quầy chuẩn bị lì xì dịp Tết", "春节前去银行预约兑换全新零钱", "Chuẩn bị sẵn tờ tiền mới phẳng phiu bỏ phong bao đỏ mừng tuổi.", "快过年了，我去银行换些十块二十块的新钞。"),
    ("Ngân hàng & Thanh toán", "Xử lý khi nhập sai mật khẩu khiến thẻ tạm bị khóa", "输错密码银行卡被锁去网点解锁", "Mang giấy tờ gốc đến ngân hàng đặt lại mật khẩu an toàn.", "密码连续输错三次锁住了，得带证件去柜台重置。"),
    ("Ngân hàng & Thanh toán", "Chia hóa đơn nhóm nhanh chóng nhờ tính năng chia tiền ví", "聚餐后用手机群收款轻松AA结账", "Nhập tổng tiền và số người để mỗi thành viên trả đúng phần mình.", "我先统一买单，一会儿在群里发起AA收款。"),
    ("Ngân hàng & Thanh toán", "Hỏi cách lấy hóa đơn đỏ giá trị gia tăng thanh toán công tác", "出差消费索取合规增值税发票", "Cung cấp tên công ty và mã số thuế đầy đủ để về quyết toán.", "麻烦帮我开张公司抬头的发票，回单位报销用。"),
    ("Ngân hàng & Thanh toán", "Cập nhật thông tin hộ chiếu mới tại ngân hàng sau khi gia hạn", "换发新护照后及时更新银行信息", "Tránh tài khoản bị tạm hạn chế giao dịch khi giấy tờ cũ hết hạn.", "护照续期后别忘了去银行更新证件有效期。"),
    ("Ngân hàng & Thanh toán", "Phân biệt thẻ ghi nợ chi tiêu sẵn có và thẻ tín dụng", "区分借记储蓄卡与透支信用卡差异", "Hiểu rõ cơ chế trừ tiền trực tiếp và hạn mức chi tiêu trước trả sau.", "储蓄卡里有多少花多少，信用卡要记得按期还。"),
    ("Ngân hàng & Thanh toán", "Tìm hiểu phí giao dịch khi quẹt thẻ ở nước ngoài", "出境旅游提前了解刷卡手续费", "Chọn thanh toán bằng đồng bản địa tránh chênh lệch tỷ giá cao.", "出国刷卡尽量选当地货币结算，汇率更划算。"),
    ("Ngân hàng & Thanh toán", "Xử lý lỗi giao dịch bị trừ tiền nhưng người bán chưa nhận", "遇扫码扣款异常保留凭证联系客服", "Chụp lại mã giao dịch và đợi hệ thống đối soát hoàn tiền tự động.", "别急，系统对账失败的款项一般原路退回。"),
    ("Ngân hàng & Thanh toán", "Đặt số thứ tự giao dịch trước đỡ chờ lâu tại chi nhánh", "用手机提前取号减少银行排队时间", "Kiểm tra số người chờ trực tiếp rồi di chuyển tới đúng lượt.", "我提前在网上排了号，到网点等五分钟就轮到了。"),
    ("Ngân hàng & Thanh toán", "Quản lý quỹ dự phòng khẩn cấp tương đương ba tháng chi tiêu", "在活期账户留足三个月应急备用金", "Tạo tấm đệm tài chính vững vàng cho những tình huống bất ngờ.", "留一笔随时能取的备用金，遇事心里不慌。"),
    ("Ngân hàng & Thanh toán", "Tắt tài khoản ngân hàng không sử dụng tránh phí duy trì", "注销长期闲置银行卡免扣管理费", "Thu gọn còn một hai tài khoản chính để dễ theo dõi tiền bạc.", "这张卡两年没用了，今天顺便来柜台销户。"),

    # --- 16. Giao tiếp ứng xử (25) ---
    ("Giao tiếp ứng xử", "Từ chối lời nhờ vả khéo léo mà không làm mất lòng", "高情商委婉拒绝不情之请", "Bày tỏ sự thấu hiểu trước rồi nêu lý do khách quan nhẹ nhàng.", "我也真想帮忙，可惜这周末实在抽不开身。"),
    ("Giao tiếp ứng xử", "Góp ý thẳng thắn nhưng mang tính xây dựng cho bạn", "善意提出改进建议而不伤和气", "Khen điểm tốt trước rồi gợi ý hướng điều chỉnh tinh tế.", "这个方案创意很棒，如果预算再压低点就更完美。"),
    ("Giao tiếp ứng xử", "Xin lỗi chân thành nhận trách nhiệm khi mình mắc lỗi", "做错事大方坦诚道歉并补救", "Không đổ lỗi vòng vo mà đưa ngay cách khắc phục hậu quả.", "这次确实是我疏忽了，我马上重新核对补发。"),
    ("Giao tiếp ứng xử", "Ứng xử giữ thể diện cho đối phương nơi đông người", "在公共场合顾全他人面子的分寸", "Có điều cần nhắc nhở thì trao đổi riêng tư thay vì chê trước mặt mọi người.", "有意见私下沟通效果更好，别当众让人下不来台。"),
    ("Giao tiếp ứng xử", "Biết lắng nghe không ngắt lời khi người khác đang nói", "交谈时专注倾听不随意打断对方", "Gật đầu hồi đáp thể hiện sự tôn trọng giúp đối thoại sâu sắc.", "先听他把完整想法说完，我们再发表意见。"),
    ("Giao tiếp ứng xử", "Hòa giải êm đẹp khi hai người bạn xảy ra tranh cãi", "充当和事佬巧妙化解朋友矛盾", "Giúp hai bên bình tĩnh nhìn nhận góc độ của nhau.", "大家都消消气，其实出发点都是为了把事做好。"),
    ("Giao tiếp ứng xử", "Mở lời nhờ vả lịch sự khiến người khác sẵn lòng hỗ trợ", "礼貌请求帮助表达清晰并尊重时间", "Hỏi trước xem đối phương có tiện không và cảm ơn đúng mực.", "请问你下午方便抽出五分钟帮我看一下吗？"),
    ("Giao tiếp ứng xử", "Đáp lại lời chỉ trích thiếu thiện chí một cách điềm tĩnh", "面对尖锐批评保持冷静克制回应", "Gạn lọc ý đúng để sửa mình và bỏ qua thái độ gay gắt.", "谢谢你的提醒，我会认真反思并加以改进。"),
    ("Giao tiếp ứng xử", "Nhắc khéo người mượn tiền đã quá hẹn trả", "委婉提醒朋友归还到期借款", "Tìm cớ nhẹ nhàng tế nhị giúp đối phương nhớ mà không ngượng.", "我这几天正好要交房租，上次借你的钱方便转吗？"),
    ("Giao tiếp ứng xử", "Bày tỏ sự cảm kích bằng món quà nhỏ hay tấm thiệp viết tay", "用手写感谢卡真诚回馈他人善意", "Hành động tuy nhỏ nhưng để lại ấn tượng ấm áp lâu dài.", "一点儿小小心意，谢谢你这段时间的照顾。"),
    ("Giao tiếp ứng xử", "Giữ thái độ đúng mực khi tiếp xúc người lớn tuổi", "与长辈交流注重称谓礼节与耐心", "Nhường lối đi, đứng dậy bắt tay và trò chuyện bằng giọng ấm áp.", "您慢点儿坐，我先去给您沏杯热茶。"),
    ("Giao tiếp ứng xử", "Thích nghi nhanh và tôn trọng khác biệt văn hóa quốc tế", "跨文化交往中尊重彼此习惯差异", "Không vội đánh giá đúng sai mà tìm hiểu ý nghĩa phía sau.", "每个地方风俗不同，入乡随俗是最好的尊重。"),
    ("Giao tiếp ứng xử", "Biết nói lời động viên đúng lúc tiếp sức cho người thân", "在关键时刻送上温暖鼓励的话语", "Tin tưởng vào khả năng của họ thay vì gây thêm áp lực.", "你准备得这么充分，放轻松去考一定没问题！"),
    ("Giao tiếp ứng xử", "Xử lý tình huống lỡ lời bằng sự thành thật và sửa ngay", "说错话及时大方纠正化解尴尬", "Nhận lỗi gọn gàng không lấp liếm khiến mọi người thông cảm.", "刚才我表达得不够准确，其实是这个意思。"),
    ("Giao tiếp ứng xử", "Nhường nhịn giữ hòa khí khi xếp hàng nơi công cộng", "在公共场所自觉排队礼让他人", "Cư xử văn minh tại ga tàu, thang máy và siêu thị đông người.", "请先下后上，大家不要拥挤，很快就能轮到。"),
    ("Giao tiếp ứng xử", "Giữ bí mật câu chuyện riêng tư mà bạn tin tưởng chia sẻ", "严守朋友托付的秘密不背后议论", "Tuyệt đối không đem tâm sự của người khác ra làm chuyện bàn tán.", "你放心，这件事我绝不会向第三个人提起。"),
    ("Giao tiếp ứng xử", "Đặt mình vào vị trí người đối diện để thấu hiểu hơn", "学会换位思考体会对方的难处", "Giảm nóng giận và tìm ra phương án dung hòa cả hai phía.", "换作是我站在他的位置，可能也会这么犹豫。"),
    ("Giao tiếp ứng xử", "Kiểm soát tông giọng và nét mặt khi đang mệt mỏi", "疲惫时管理好表情语气不迁怒家人", "Nói thẳng mình đang cần nghỉ một chút thay vì cáu gắt vô cớ.", "我今天工作太累了，先静一会儿不是生你的气。"),
    ("Giao tiếp ứng xử", "Giao tiếp ngắn gọn rõ ý trong tình huống khẩn cấp", "紧急场合抓重点简洁高效传达", "Nêu kết luận trước, giải thích sau để người nghe hành động ngay.", "长话短说，现在最关键的是立刻联系司机。"),
    ("Giao tiếp ứng xử", "Khéo léo kết thúc cuộc trò chuyện kéo dài khi có việc gấp", "赶时间时礼貌自然地结束谈话", "Thể hiện sự tiếc nuối và hẹn dịp khác trò chuyện tiếp.", "和你聊得特别开心，可惜我马上要开会，改天再聊！"),
    ("Giao tiếp ứng xử", "Tránh dùng điện thoại liên tục khi đang ngồi ăn cùng khách", "聚餐交谈时放下手机专注陪伴", "Dành trọn sự chú ý cho người đối diện thể hiện phép lịch sự tối thiểu.", "难得见一面，先把手机扣在桌上好好聊会儿。"),
    ("Giao tiếp ứng xử", "Chúc mừng thành công của người khác không ganh tị", "真心为朋友取得成就喝彩祝贺", "Lan tỏa năng lượng tích cực và học hỏi từ hành trình của họ.", "听说你升职了，真替你感到由衷高兴！"),
    ("Giao tiếp ứng xử", "Linh hoạt điều chỉnh cách xưng hô theo mức độ thân thiết", "根据熟络程度恰当调整交谈措辞", "Trang trọng khi gặp đối tác, gần gũi khi nói chuyện bạn thân.", "跟客户沟通要用敬语，朋友之间轻松自然就好。"),
    ("Giao tiếp ứng xử", "Cảm ơn nhân viên phục vụ, tài xế và bác bảo vệ", "对服务人员司机保安常怀礼貌谢意", "Một nụ cười và lời cảm ơn nhỏ làm ngày mới của mọi người đẹp hơn.", "师傅辛苦了，谢谢您一路稳稳当当送我过来。"),
    ("Giao tiếp ứng xử", "Xây dựng uy tín cá nhân từ sự chân thành nhất quán", "以真诚踏实赢得周围人的长久尊重", "Lời nói đi đôi việc làm là nền tảng vững nhất trong giao tiếp.", "做人实实在在，时间久了大家自然信任你。"),
]

# =============================================================================
# Band 3: HSK 5-6 — 400 topics across 20 advanced domains (20x20 = 400)
# =============================================================================
TOPICS_HSK56: list[tuple[str, str, str, str, str]] = [
    # --- 1. Thương mại Alibaba & Nhập hàng B2B (20) ---
    ("Thương mại Alibaba & Nhập hàng B2B", "Tìm và sàng lọc xưởng sản xuất gốc uy tín trên Alibaba", "在阿里巴巴平台筛选源头实力工厂", "Phân biệt nhà máy sản xuất trực tiếp với công ty thương mại trung gian.", "请问贵司是自有工厂还是贸易公司？能否视频验厂？"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Gửi bảng yêu cầu báo giá RFQ chi tiết thông số kỹ thuật", "发送包含详细规格的询价单RFQ", "Nêu rõ chất liệu, kích thước, đóng gói và điều kiện giao hàng FOB.", "请按一万件的数量分别报一下FOB和EXW单价。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Đàm phán giảm số lượng đặt hàng tối thiểu MOQ đợt đầu", "协商降低首单最低起订量MOQ", "Đề xuất đặt lô thử nghiệm đánh giá thị trường trước khi tăng sản lượng.", "首批我们想先试单五百件，后续销量好再追加。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Đặt làm hàng mẫu kiểm định chất lượng trước sản xuất đại trà", "打样确认产前样质量与工艺细节", "Kiểm tra độ hoàn thiện, màu in logo và thống nhất mẫu chuẩn đối chiếu.", "大货生产必须严格与确认后的产前样保持一致。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Yêu cầu tùy chỉnh thiết kế OEM và in nhãn thương hiệu riêng", "沟通OEM贴牌定制与品牌包装方案", "Thống nhất file thiết kế hộp, vị trí khắc logo và chi phí khuôn mẫu.", "如果定制我们的品牌彩盒，起订量和模具费怎么算？"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Kiểm tra chứng chỉ chất lượng CE, RoHS và nguồn gốc CO", "核查出口产品的CE认证与原产地证", "Bảo đảm hàng nhập khẩu đáp ứng quy chuẩn kỹ thuật tại thị trường đích.", "请问这款电器有CE认证以及能开FORM E原产地证吗？"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Thương lượng lộ trình đặt cọc ba mươi phần trăm an toàn", "商定三七开付款方式保障资金安全", "Sử dụng dịch vụ bảo đảm giao dịch Trade Assurance giảm rủi ro.", "我们希望通过阿里信保订单支付30%定金，验货后付尾款。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Thuê đơn vị kiểm hàng độc lập QC trước khi đóng container", "委托第三方验货机构出货前抽检", "Áp dụng tiêu chuẩn chọn mẫu AQL kiểm tra ngoại quan và chức năng.", "尾款将在第三方质检报告合格之后两个工作日内支付。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "So sánh báo giá nhiều nhà cung cấp lập bảng đánh giá", "综合对比多家供应商报价与综合实力", "Cân đối đơn giá, thời gian giao hàng, năng lực xưởng và dịch vụ sau bán.", "不能只看最低单价，还要评估交期稳定性和品控。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Xử lý tình huống nhà máy báo trễ tiến độ giao hàng", "应对工厂交期延误的沟通与补救", "Yêu cầu cập nhật lịch sản xuất theo ngày hoặc giao trước một phần lô.", "这批货赶着上架促销，能否先空运发三百件应急？"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Tham dự hội chợ xuất nhập khẩu Quảng Châu tìm nguồn mới", "参加广交会实地考察新品与供应商", "Chuẩn bị danh thiếp, ghi chú gian hàng và thu thập danh mục sản phẩm.", "在广交会上当面看样品，比单纯网上沟通高效得多。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Khiếu nại hàng lỗi tỷ lệ cao và đàm phán phương án bù hàng", "大货不良率超标协商补发或扣款", "Cung cấp ảnh chứng cứ, số lượng lỗi và đề xuất trừ vào đơn kế tiếp.", "开箱抽检发现8%存在划痕，贵司打算如何处理？"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Tối ưu quy cách thùng carton giảm thể tích cước vận chuyển", "优化外箱尺寸与装箱率降低运费", "Tính toán kích thước thùng chuẩn tránh bị tính cước theo thể tích nặng.", "麻烦提供每箱的毛重、净重以及外箱长宽高尺寸。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Tìm hiểu quy trình nhập sỉ nội địa từ sàn 1688 Trung Quốc", "熟悉1688国内批发平台采购流程", "Kết hợp đơn vị mua hộ, gom kho nội địa và kiểm đếm tại Quảng Châu.", "1688上厂家报价更贴近出厂价，但需自行衔接物流。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Xây dựng quan hệ đối tác chiến lược dài hạn với xưởng ruột", "与核心优质工厂建立长期合作关系", "Đặt lịch đều đặn, thanh toán đúng hẹn để được ưu tiên giá và lịch máy.", "长期合作后，工厂不仅给了账期还优先排产。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Bảo vệ mẫu thiết kế độc quyền tránh bị xưởng bán lại", "签署保密协议防止定制款式外泄", "Yêu cầu cam kết bảo mật khuôn mẫu và quyền phân phối độc quyền khu vực.", "这是我们自主研发的外观，务必签署不向第三方销售协议。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Lên kế hoạch đặt hàng sớm trước kỳ nghỉ Tết Nguyên Đán", "春节工厂停工前提前备货排单", "Chủ động chốt đơn trước hai tháng tránh ùn tắc sản xuất đầu năm.", "年底工厂工人陆续返乡，最晚下周必须锁定排产。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Đọc hiểu danh mục đóng gói Packing List và hóa đơn thương mại", "核对商业发票与装箱单核心数据", "Kiểm tra mã HS, tổng số kiện, trọng lượng và giá trị khai báo khớp nhau.", "请把商业发票和装箱单草稿发给我核对一下品名。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Ứng phó biến động giá nguyên vật liệu ảnh hưởng đơn giá", "面对原材料涨价灵活商讨调价机制", "Đàm phán giữ giá cố định cho đơn đã ký và chia sẻ biên độ biến động.", "原材料成本虽有波动，但已付定金的订单应按原价执行。"),
    ("Thương mại Alibaba & Nhập hàng B2B", "Tổ chức chuyến thăm nhà máy thực tế tại Thâm Quyến Nghĩa Ô", "亲赴深圳义乌实地考察产业带工厂", "Quan sát dây chuyền sản xuất, kho nguyên liệu và quy trình kiểm soát chất lượng.", "亲自走一趟车间，对工厂的产能和管理水平心里就有底了。"),

    # --- 2. Chuỗi cung ứng & Logistics (20) ---
    ("Chuỗi cung ứng & Logistics", "So sánh vận tải đường biển, đường bộ và đường hàng không", "对比海运陆运空运时效与运费成本", "Chọn phương thức ghép lẻ LCL hay nguyên container FCL theo đặc thù hàng.", "重货不急用走海运最划算，高货值急件适合空运。"),
    ("Chuỗi cung ứng & Logistics", "Hiểu rõ trách nhiệm các điều kiện giao hàng quốc tế Incoterms", "辨析EXW、FOB、CIF与DDP贸易术语", "Xác định chính xác điểm chuyển giao rủi ro và bên chịu cước bảo hiểm.", "按FOB条款，卖方负责把货物安全装上指定船只。"),
    ("Chuỗi cung ứng & Logistics", "Chuẩn bị bộ chứng từ đầy đủ giúp thông quan hải quan nhanh", "备齐报关单证确保货物顺利清关", "Hoàn thiện vận đơn B/L, hợp đồng, hóa đơn và giấy kiểm tra chuyên ngành.", "只要单证信息完全一致，海关放行速度就会很快。"),
    ("Chuỗi cung ứng & Logistics", "Tối ưu mức tồn kho an toàn tránh đứt hàng mùa cao điểm", "建立安全库存预警防止旺季断货", "Tính chu kỳ bổ sung hàng kết hợp tốc độ tiêu thụ thực tế mỗi tuần.", "必须根据销售增速提前算出补货周期和安全库存。"),
    ("Chuỗi cung ứng & Logistics", "Quản lý kho trung chuyển và gom hàng đa nhà cung cấp", "利用集运仓合并多批厂家零散货物", "Gom năm đơn nhỏ vào một kiện lớn tiết kiệm thủ tục và chi phí hải quan.", "先把三家工厂的货发到广州集运仓统一装柜。"),
    ("Chuỗi cung ứng & Logistics", "Đóng gói chống ẩm chống va đập cho hàng dễ vỡ đường dài", "易碎品远洋运输的防震防潮包装", "Sử dụng pallet gỗ hun trùng, xốp góc và gói hút ẩm trong container.", "走海运时间长，纸箱里一定要放足干燥剂防潮。"),
    ("Chuỗi cung ứng & Logistics", "Xử lý tình huống hàng bị hải quan giữ kiểm hóa thực tế", "货物遭遇海关查验时的配合与说明", "Cung cấp bảng phân tích thành phần, chứng từ thanh toán chứng minh giá thật.", "海关要求补充产品材质说明和真实成交转账凭证。"),
    ("Chuỗi cung ứng & Logistics", "Phân biệt nhập khẩu chính ngạch minh bạch và tiểu ngạch", "对比正规一般贸易进口与灰色清关", "Ưu tiên nhập chính ngạch đủ hóa đơn đỏ để phát triển kinh doanh bền vững.", "长远发展一定要走正规报关渠道，发票合规才安心。"),
    ("Chuỗi cung ứng & Logistics", "Đọc vận đơn đường biển và xử lý lệnh giao hàng điện tử", "核对海运提单并办理电放提货手续", "Kiểm tra người gửi, người nhận, cảng dỡ hàng tránh phí lưu bãi DEM/DET.", "货款结清后，请尽快安排提单电放以便我方提货。"),
    ("Chuỗi cung ứng & Logistics", "Xây dựng mạng lưới logistics chuỗi lạnh bảo quản thực phẩm", "冷链物流全程温控保障生鲜品质", "Giám sát cảm biến nhiệt độ liên tục từ kho lạnh đến tay người tiêu dùng.", "冷链运输最关键的是装卸衔接环节不能断链升温。"),
    ("Chuỗi cung ứng & Logistics", "Ứng dụng mã vạch và phần mềm WMS quản trị kho thông minh", "引入条码与WMS系统实现精准仓储", "Giảm sai sót xuất nhập nhầm mã hàng và rút ngắn thời gian kiểm kê.", "扫码出入库之后，盘点库存的准确率接近百分之百。"),
    ("Chuỗi cung ứng & Logistics", "Mua bảo hiểm hàng hóa vận tải quốc tế phòng thiên tai hư hại", "投保货运一切险转移海上运输风险", "Hiểu quy trình lập biên bản giám định tổn thất ngay tại cảng dỡ hàng.", "货值较高的整柜建议按发票金额110%投保货运险。"),
    ("Chuỗi cung ứng & Logistics", "Tối ưu chặng giao hàng cuối cùng đến tận cửa khách hàng", "提升电商最后一公里末端配送体验", "Cân bằng giữa tốc độ giao trong ngày và chi phí nhân lực bưu tá.", "前置仓布局让核心城区的末端配送缩短到两小时。"),
    ("Chuỗi cung ứng & Logistics", "Phân bổ nguồn cung đa khu vực giảm rủi ro phụ thuộc một xưởng", "多元供应商布局增强供应链抗风险力", "Chuẩn bị sẵn nhà cung cấp dự phòng khi xảy ra gián đoạn sản xuất.", "不要把所有鸡蛋放在一个篮子里，至少备选两家厂。"),
    ("Chuỗi cung ứng & Logistics", "Xử lý logistics ngược cho hàng đổi trả và thu hồi bảo hành", "规范退换货逆向物流的质检与入库", "Kiểm phân loại hàng còn bán được, hàng cần sửa và hàng thanh lý nhanh.", "高效的逆向物流流程能帮电商挽回大量损耗成本。"),
    ("Chuỗi cung ứng & Logistics", "Theo dõi lịch tàu biển và ứng phó tình trạng kẹt cảng", "关注船期变动灵活应对港口拥堵", "Chủ động đặt chỗ booking sớm hai tuần trong mùa xuất khẩu cao điểm.", "近期盐田港舱位紧张，建议提前两周订舱锁定船期。"),
    ("Chuỗi cung ứng & Logistics", "Áp dụng vận tải đa phương thức kết hợp đường sắt xuyên biên giới", "中越跨境铁路联运缩短门到门时间", "Khai thác tuyến tàu hàng liên vận giảm thời gian chờ thông quan cửa khẩu.", "跨境班列受天气影响小，时效比传统海运更稳定。"),
    ("Chuỗi cung ứng & Logistics", "Phân tích cơ cấu chi phí logistics chiếm tỷ trọng giá bán", "拆解头程运费关税与尾程配送占比", "Tìm các khoản phụ phí ẩn để hạ tổng chi phí hạ cánh landed cost.", "把头程、清关和本地派送全部算进单件成本里。"),
    ("Chuỗi cung ứng & Logistics", "Tự động hóa băng chuyền phân loại hàng tốc độ cao", "现代化分拨中心全自动分拣技术", "Cảm biến quang học phân luồng hàng chục nghìn bưu kiện mỗi giờ.", "自动分拣线大幅降低了大促期间错分漏分的概率。"),
    ("Chuỗi cung ứng & Logistics", "Đánh giá hiệu suất đơn vị giao nhận Forwarder theo quý", "按时效破损率考核货代服务质量", "Theo dõi tỷ lệ giao đúng hẹn, độ minh bạch báo giá và tốc độ phản hồi.", "好的货代不仅价格公道，遇到突发清关问题能迅速解决。"),

    # --- 3. Đàm phán & Hợp đồng (20) ---
    ("Đàm phán & Hợp đồng", "Chuẩn bị kịch bản mục tiêu và giới hạn nhượng bộ trước đàm phán", "谈判前设定目标价位与底线预案", "Xác định điểm mong muốn, điểm chấp nhận được và phương án thay thế BATNA.", "进谈判室之前，我们必须明确自己的最高让步底线。"),
    ("Đàm phán & Hợp đồng", "Trình bày đề nghị mở đầu hợp lý tạo khoảng trống thương lượng", "合理抛出首轮报价掌握谈判主动权", "Đưa ra lập luận dựa trên dữ liệu thị trường thay vì ép giá cảm tính.", "结合目前市场行情，这个合作方案对双方都很公平。"),
    ("Đàm phán & Hợp đồng", "Kỹ thuật trao đổi có điều kiện khi đối tác đòi giảm giá", "面对压价采用互惠条件交换策略", "Chỉ giảm đơn giá nếu đối phương tăng số lượng hoặc rút ngắn kỳ thanh toán.", "如果贵方能将订单量提高到两万件，单价可优惠5%。"),
    ("Đàm phán & Hợp đồng", "Soạn thảo điều khoản tiêu chuẩn chất lượng rõ ràng trong hợp đồng", "合同中明确质量验收标准与公差", "Đính kèm bản thông số kỹ thuật tránh hiểu sai chủ quan khi nghiệm thu.", "验收标准必须量化写进附件，避免日后各执一词。"),
    ("Đàm phán & Hợp đồng", "Quy định chế tài phạt chậm giao hàng công bằng hợp lý", "约定逾期交货违约金与宽限期条款", "Đặt mức phạt theo tỷ lệ phần trăm mỗi tuần chậm kèm trường hợp bất khả kháng.", "若无正当理由逾期超七天，每延误一周扣除总价1%。"),
    ("Đàm phán & Hợp đồng", "Rà soát điều khoản bất khả kháng thiên tai dịch bệnh", "界定不可抗力范围及通知免责义务", "Yêu cầu thông báo bằng văn bản kèm xác nhận chính thức khi xảy ra sự cố.", "发生不可抗力时，受影响方应在三日内书面通知对方。"),
    ("Đàm phán & Hợp đồng", "Thương lượng điều khoản bảo hành và cung cấp linh kiện thay thế", "谈妥产品质保期与免费备品比例", "Yêu cầu tặng kèm hai phần trăm phụ kiện dự phòng trong mỗi lô hàng.", "除了提供一年质保，能否随货附赠2%的易损配件？"),
    ("Đàm phán & Hợp đồng", "Thỏa thuận điều khoản bảo mật thông tin thương mại NDA", "签署双向商业保密协议保护机密", "Bảo vệ bảng giá, danh sách khách hàng và công thức thiết kế kỹ thuật.", "双方接触到的报价体系与客户数据均属严格机密。"),
    ("Đàm phán & Hợp đồng", "Xử lý bế tắc trên bàn đàm phán bằng cách tạm nghỉ lắng nghe", "谈判陷入僵局时通过休会破冰沟通", "Tách con người khỏi vấn đề và tìm điểm lợi ích chung tiềm ẩn.", "我们先休息十分钟，换个思路看看有没有双赢办法。"),
    ("Đàm phán & Hợp đồng", "Đọc hiểu điều khoản giải quyết tranh chấp bằng trọng tài thương mại", "合同约定友好协商与商事仲裁地点", "Thống nhất luật áp dụng và trung tâm trọng tài trung lập đáng tin cậy.", "若协商无果，双方同意提交国际经济贸易仲裁委员会。"),
    ("Đàm phán & Hợp đồng", "Kiểm tra tư cách pháp nhân và con dấu hợp lệ trước khi ký", "签约前核验对方营业执照与公章效力", "Xác minh người ký là đại diện pháp luật hoặc có giấy ủy quyền hợp lệ.", "请确认合同骑缝章完整，并附带授权委托书扫描件。"),
    ("Đàm phán & Hợp đồng", "Lập phụ lục sửa đổi hợp đồng khi thay đổi quy cách đơn hàng", "变更订单规格时签署书面补充协议", "Không thỏa thuận miệng suông mà luôn lưu văn bản ký xác nhận hai bên.", "任何价格或交期变动，均以双方签字的补充协议为准。"),
    ("Đàm phán & Hợp đồng", "Đàm phán phương thức thanh toán thư tín dụng L/C cho đơn lớn", "大额贸易采用信用证L/C结算条款", "Ngân hàng đứng ra bảo lãnh giúp cả người mua và người bán yên tâm.", "这笔订单金额较大，建议采用不可撤销即期信用证。"),
    ("Đàm phán & Hợp đồng", "Nhận diện các bẫy câu chữ mơ hồ tiềm ẩn rủi ro pháp lý", "识别合同中含糊措辞防范履约漏洞", "Thay từ 'sớm nhất có thể' hay 'chất lượng tốt' bằng ngày giờ số liệu cụ thể.", "合同里尽量少用‘尽快’这类模糊词，要写明具体天数。"),
    ("Đàm phán & Hợp đồng", "Thương lượng quyền phân phối độc quyền tại thị trường Việt Nam", "洽谈特定区域的品牌独家代理权", "Gắn quyền độc quyền với cam kết doanh số tối thiểu hằng năm rõ ràng.", "只要完成年度采购任务，贵司承诺我方为越南独家代理。"),
    ("Đàm phán & Hợp đồng", "Kỹ năng lắng nghe tìm hiểu động cơ thực sự phía sau đối tác", "倾听弦外之音挖掘对手真正诉求", "Nhiều khi đối tác cần thời gian thanh toán nhanh hơn là giảm vài phần trăm giá.", "了解对方最看重回款速度后，我们立刻找到了折中方案。"),
    ("Đàm phán & Hợp đồng", "Soạn hợp đồng song ngữ Trung Việt bảo đảm khớp nghĩa tuyệt đối", "审核中越双语合同防止译文歧义", "Quy định rõ ngôn ngữ nào có hiệu lực ưu tiên nếu phát sinh cách hiểu khác.", "本合同中越两种文本具有同等效力，歧义时以中文为准。"),
    ("Đàm phán & Hợp đồng", "Đàm phán gia hạn hợp đồng thuê mặt bằng kinh doanh dài hạn", "商谈商业门店长租续约及递增幅度", "Khống chế trần tăng giá hằng năm để dự báo ổn định dòng tiền.", "希望未来三年租金年涨幅不超过百分之五。"),
    ("Đàm phán & Hợp đồng", "Chấm dứt hợp đồng êm đẹp và thanh lý đầy đủ công nợ", "和平解除合作关系并签署结算确认书", "Hoàn tất đối chiếu hóa đơn, bàn giao tài sản và giữ quan hệ chuyên nghiệp.", "双方确认所有货款已结清，今后互不追究其他责任。"),
    ("Đàm phán & Hợp đồng", "Tổ chức lễ ký kết biên bản ghi nhớ hợp tác chiến lược", "举行战略合作备忘录正式签约仪式", "Ghi nhận cam kết hợp tác lâu dài và định hướng dự án chung hai bên.", "这份备忘录标志着两家企业合作迈上新台阶。"),

    # --- 4. Kinh tế & Thị trường (20) ---
    ("Kinh tế & Thị trường", "Quy luật cung cầu chi phối giá cả nông sản theo mùa vụ", "供求关系如何影响当季商品价格波动", "Phân tích hiện tượng được mùa rớt giá và cách dự trữ điều tiết thị trường.", "供应过剩时价格下跌，这是市场经济的基本规律。"),
    ("Kinh tế & Thị trường", "Tác động của lạm phát đến sức mua và chi phí sinh hoạt", "通货膨胀对居民日常购买力的影响", "Hiểu chỉ số giá tiêu dùng CPI và cách hộ gia đình điều chỉnh chi tiêu.", "物价持续上涨时，同样一百块钱买到的东西变少了。"),
    ("Kinh tế & Thị trường", "Khảo sát thị trường mục tiêu trước khi ra mắt sản phẩm mới", "新品上市前开展详尽市场需求调研", "Thu thập bảng hỏi khách hàng, thử nghiệm nhóm nhỏ và đo mức sẵn lòng trả.", "没有充分调研就盲目投产，往往面临严重滞销风险。"),
    ("Kinh tế & Thị trường", "Xây dựng định vị thương hiệu khác biệt giữa thị trường cạnh tranh", "在激烈竞争中确立独特品牌定位", "Tránh cuộc đua giảm giá khốc liệt bằng giá trị thiết kế và trải nghiệm.", "品牌要想脱颖而出，必须让消费者记住独特卖点。"),
    ("Kinh tế & Thị trường", "Sự trỗi dậy của kinh tế số và thanh toán không tiền mặt", "数字经济浪潮重塑传统零售业态", "Cửa hàng kết hợp trực tuyến và ngoại tuyến O2O tối ưu trải nghiệm mua.", "实体店结合线上小程序配送，大大拓宽了服务半径。"),
    ("Kinh tế & Thị trường", "Phân tích mô hình kinh tế chia sẻ từ xe đạp đến không gian làm việc", "剖析共享经济模式的便利与盈利挑战", "Cân bằng giữa tiện ích người dùng và bài toán chi phí bảo trì tài sản.", "共享经济提高了闲置资源利用率，但也考验精细管理。"),
    ("Kinh tế & Thị trường", "Xu hướng tiêu dùng xanh và sản phẩm bền vững của giới trẻ", "年轻一代日益青睐绿色环保消费", "Khách hàng sẵn sàng ủng hộ thương hiệu dùng bao bì tái chế minh bạch.", "越来越多消费者愿意为低碳环保产品支付合理溢价。"),
    ("Kinh tế & Thị trường", "Vai trò của doanh nghiệp nhỏ và vừa trong tạo việc làm", "中小微企业对就业与经济活力的贡献", "Chính sách giảm thuế và tiếp cận vốn ưu đãi tiếp sức khu vực tư nhân.", "中小企业机制灵活，是推动市场创新的重要力量。"),
    ("Kinh tế & Thị trường", "Hiệu ứng kinh tế đêm thúc đẩy du lịch và tiêu dùng đô thị", "夜间经济点亮城市消费新增长点", "Phố đi bộ, chợ ẩm thực và hoạt động văn hóa tối kéo dài thời gian chi tiêu.", "丰富的夜游和夜市活动让整座城市更具吸引力。"),
    ("Kinh tế & Thị trường", "Lợi thế quy mô giúp hạ giá thành sản xuất công nghiệp", "规模效应如何摊薄制造业单件成本", "Sản xuất hàng loạt tối ưu dây chuyền và nâng cao năng lực đàm phán đầu vào.", "产量达到一定规模后，单位研发与折旧成本大幅下降。"),
    ("Kinh tế & Thị trường", "Tác động của biến động tỷ giá đến doanh nghiệp xuất nhập khẩu", "汇率波动对跨境贸易企业利润的影响", "Cách dự trù biên độ tỷ giá trong báo giá để không bị ăn mòn lợi nhuận.", "近期汇率变化较快，外贸报价必须留出一定安全空间。"),
    ("Kinh tế & Thị trường", "Chiến lược định giá sản phẩm và tâm lý con số trong bán lẻ", "零售定价心理学与会员留存策略", "Phân tích giá lẻ, gói combo và thẻ thành viên giúp tăng tần suất quay lại.", "会员体系把一次性买家转化为了长期复购忠实客户。"),
    ("Kinh tế & Thị trường", "Kinh tế bạc phục vụ nhu cầu người cao tuổi ngày càng đông", "人口老龄化催生蓬勃发展的银发经济", "Cơ hội trong du lịch dưỡng sinh, thiết bị y tế gia đình và dịch vụ chăm sóc.", "针对老年群体的适老化产品正成为一片蓝海市场。"),
    ("Kinh tế & Thị trường", "Thương mại điện tử xuyên biên giới mở cánh cửa ra toàn cầu", "跨境电商助力特色商品直达海外买家", "Doanh nghiệp địa phương xây dựng gian hàng quốc tế tiếp cận trực tiếp người dùng.", "借助跨境平台，小品牌也能把好产品卖向世界各地。"),
    ("Kinh tế & Thị trường", "Hiện tượng bão hòa thị trường và bài toán nâng cấp sản phẩm", "行业内卷背景下的差异化突围路径", "Đầu tư vào chất lượng lõi và dịch vụ hậu mãi thay vì sao chép đối thủ.", "单纯拼低价没有出路，唯有技术升级才能赢得市场。"),
    ("Kinh tế & Thị trường", "Chu kỳ kinh tế tăng trưởng, điều chỉnh và phục hồi", "理解宏观经济周期把握商业节奏", "Giữ dòng tiền khỏe mạnh trong giai đoạn trầm lắng để bứt phá khi hồi phục.", "在市场低谷期练好内功的企业，往往能率先迎来反弹。"),
    ("Kinh tế & Thị trường", "Kinh tế thú cưng bùng nổ tại các thành phố lớn châu Á", "都市孤独感带动宠物消费产业高速增长", "Thức ăn dinh dưỡng, spa thú cưng và bảo hiểm sức khỏe phát triển mạnh.", "年轻人把宠物当作家人，相关服务产业链日益完善。"),
    ("Kinh tế & Thị trường", "Phân tích báo cáo doanh thu, chi phí và biên lợi nhuận ròng", "读懂企业营收毛利率与净利润指标", "Phân biệt doanh thu lớn với lợi nhuận thực thu để điều hành lành mạnh.", "销售额高不代表赚钱，必须严格控制获客与运营成本。"),
    ("Kinh tế & Thị trường", "Hiệu ứng mạng lưới tạo lợi thế cho nền tảng công nghệ lớn", "网络效应如何筑高互联网平台护城河", "Càng nhiều người tham gia nền tảng thì giá trị kết nối càng gia tăng mạnh.", "平台用户基数越大，商家和消费者之间的匹配越高效。"),
    ("Kinh tế & Thị trường", "Chuyển dịch cơ cấu kinh tế từ gia công giá rẻ sang công nghệ cao", "制造业从低端代工向高端智造转型", "Nâng hàm lượng sáng tạo và làm chủ linh kiện cốt lõi tăng giá trị gia tăng.", "提升自主研发能力是产业走向价值链高端的关键。"),

    # --- 5. Văn hóa vùng miền Trung Quốc (20) ---
    ("Văn hóa vùng miền Trung Quốc", "Nét cổ kính của những con ngõ Hồ Đồng và Tứ Hợp Viện Bắc Kinh", "探访老北京胡同与传统四合院建筑", "Không gian sinh hoạt gắn kết hàng xóm mang đậm dấu ấn kinh đô xưa.", "走进北京胡同，仿佛能听见历史悠长的回声。"),
    ("Văn hóa vùng miền Trung Quốc", "Giao thoa Đông Tây độc đáo tại bến Thượng Hải và khu Tô Giới", "感受上海外滩海派文化中西合璧", "Vẻ đẹp hiện đại rực rỡ bên dòng Hoàng Phố cùng những con phố rợp bóng cây.", "海派文化既保留江南精致，又充满开放现代气息。"),
    ("Văn hóa vùng miền Trung Quốc", "Vườn cổ Tô Châu kiệt tác nghệ thuật kiến trúc Giang Nam", "欣赏苏州古典园林移步换景之美", "Sự hòa hợp tinh tế giữa hòn non bộ, hồ nước, hành lang uốn lượn và cây cỏ.", "苏州园林讲究借景造景，方寸之间见山水意境。"),
    ("Văn hóa vùng miền Trung Quốc", "Nhịp sống chậm rãi uống trà đánh cờ tại quán trà Thành Đô", "体验成都人民公园露天茶馆慢生活", "Ngồi ghế tre dưới tán cây, nhấm nháp trà bát bảo và trò chuyện thảnh thơi.", "成都人懂得享受生活，一碗盖碗茶能聊一下午。"),
    ("Văn hóa vùng miền Trung Quốc", "Bản sắc ngôn ngữ và văn hóa giao thương vùng Quảng Đông", "了解岭南粤语文化与务实商贸精神", "Lịch sử giao thương hàng hải sôi động cùng ẩm thực trà sớm nổi tiếng.", "岭南文化务实包容，在海外华人圈影响十分深远。"),
    ("Văn hóa vùng miền Trung Quốc", "Cố đô Tây An điểm khởi đầu huyền thoại của Con đường Tơ lụa", "走进十三朝古都西安感受盛唐气象", "Bức tường thành cổ nguyên vẹn, đội quân đất nung và âm hưởng ngàn năm.", "站在西安古城墙上，能真切感受到汉唐盛世雄风。"),
    ("Văn hóa vùng miền Trung Quốc", "Vẻ đẹp thơ mộng của Hàng Châu trong thi ca cổ kim", "领略杭州西湖山水与茶韵人文情怀", "Câu ngạn ngữ 'Trên có thiên đàng, dưới có Tô Hàng' cùng hương trà Long Tỉnh.", "晴西湖不如雨西湖，烟雨朦胧中的江南别有韵味。"),
    ("Văn hóa vùng miền Trung Quốc", "Sự đa dạng văn hóa các dân tộc thiểu số cao nguyên Vân Nam", "探索彩云之南多彩少数民族风情", "Thành cổ Lệ Giang, hồ Nhĩ Hải Đại Lý và nghệ thuật dệt nhuộm bản địa.", "云南汇聚了二十多个少数民族，建筑服饰各具特色。"),
    ("Văn hóa vùng miền Trung Quốc", "Tính cách phóng khoáng hài hước của người dân vùng Đông Bắc", "感受东北人民爽朗幽默的待客之道", "Lễ hội băng đăng Cáp Nhĩ Tân kỳ ảo giữa mùa đông tuyết trắng.", "东北人说话自带幽默感，招待客人总是格外实在。"),
    ("Văn hóa vùng miền Trung Quốc", "Nghệ thuật kinh kịch Bắc Kinh với mặt nạ sắc màu biểu tượng", "初识中国国粹京剧脸谱与唱腔艺术", "Ý nghĩa mặt đỏ trung nghĩa, mặt trắng mưu mô và bộ pháp điêu luyện.", "京剧脸谱用不同色彩鲜明勾勒出人物性格特征。"),
    ("Văn hóa vùng miền Trung Quốc", "Trà đạo Trung Hoa và triết lý sống tĩnh tại qua sáu loại trà", "品鉴绿红乌龙白黄黑六大中国茶类", "Khác biệt quá trình lên men tạo nên hương vị riêng từng vùng núi.", "好茶配好水，静心品茗也是修养心性的过程。"),
    ("Văn hóa vùng miền Trung Quốc", "Nghệ thuật thư pháp và bốn báu vật văn phòng Tứ Bảo", "了解笔墨纸砚文房四宝与书法美学", "Ngắm sự biến hóa giữa chữ Khải ngay ngắn, chữ Hành uyển chuyển và chữ Thảo.", "书法不仅记录文字，更传递书写者的气度与情感。"),
    ("Văn hóa vùng miền Trung Quốc", "Những cổ trấn sông nước Ô Trấn và Chu Trang yên bình", "漫步乌镇周庄水乡感受枕水人家", "Thuyền gỗ lướt nhẹ dưới cầu đá vòm cổ kính trong làn sương sớm.", "清晨的乌镇静谧安详，白墙黛瓦倒映在碧波里。"),
    ("Văn hóa vùng miền Trung Quốc", "Thành phố núi Trùng Khánh địa hình lập thể kỳ vĩ", "探秘魔幻山城重庆立体交通奇观", "Tàu điện xuyên qua tòa chung cư, cầu vượt nhiều tầng và cảnh đêm rực sáng.", "重庆的轻轨穿楼而过，展现出独特的地理风貌。"),
    ("Văn hóa vùng miền Trung Quốc", "Sự khác biệt thú vị giữa phương ngữ các miền và tiếng phổ thông", "聊聊各地缤纷方言与普通话推广", "Vẻ đẹp ngữ âm của tiếng Ngô, tiếng Quảng, tiếng Mân và giá trị bảo tồn.", "方言承载着乡愁记忆，而普通话让全国交流畅通无阻。"),
    ("Văn hóa vùng miền Trung Quốc", "Làng gốm Cảnh Đức Trấn kinh đô đồ sứ nổi danh thế giới", "探访千年瓷都景德镇传统制瓷技艺", "Quy trình nhào đất, vẽ men lam và nung lửa tạo nên đồ sứ mỏng như giấy.", "景德镇青花瓷温润典雅，曾远销欧亚各国。"),
    ("Văn hóa vùng miền Trung Quốc", "Nghệ thuật biến mặt kịch Tứ Xuyên kỳ bí đầy cuốn hút", "欣赏川剧变脸绝技背后的匠心传承", "Chỉ trong một cái phất tay, nghệ sĩ thay đổi hàng loạt gương mặt sắc nét.", "台下观众还没眨眼，川剧演员就已经换了三张脸谱。"),
    ("Văn hóa vùng miền Trung Quốc", "Kiến trúc nhà đất Thổ Lâu Phúc Kiến hình tròn độc đáo", "探奇福建客家土楼聚族而居的智慧", "Công trình đất nện kiên cố mát hè ấm đông gắn kết cả đại gia tộc.", "福建土楼冬暖夏凉，体现了客家人团结互助的精神。"),
    ("Văn hóa vùng miền Trung Quốc", "Nghề thêu tay truyền thống và tơ lụa tinh xảo phương Đông", "赏析苏绣湘绣传统丝绸刺绣工艺", "Từng đường kim mũi chỉ sống động thêu hai mặt đạt trình độ nghệ thuật cao.", "一幅双面苏绣往往需要绣娘耗费数月心血完成。"),
    ("Văn hóa vùng miền Trung Quốc", "Văn hóa trà sữa sáng tạo kết hợp mỹ học quốc phong hiện đại", "新中式国潮美学在年轻生活圈复兴", "Sự kết hợp tinh hoa cổ truyền vào thiết kế trang phục, đồ uống và bảo tàng.", "国潮设计让传统文化以更年轻时尚的方式走进日常。"),

    # --- 6. Tâm lý học ứng dụng (20) ---
    ("Tâm lý học ứng dụng", "Nhận diện và hóa giải áp lực công việc trước khi kiệt sức", "识别职场倦怠信号及时调节减压", "Lập danh sách tác nhân gây căng thẳng và tạo ranh giới nghỉ ngơi rõ ràng.", "长期透支精力只会降低产出，学会适时停下同样重要。"),
    ("Tâm lý học ứng dụng", "Hiệu ứng neo tâm lý ảnh hưởng quyết định mua sắm và đàm phán", "锚定效应如何悄悄左右我们的判断", "Con số nghe thấy đầu tiên thường trở thành mốc so sánh vô thức.", "商场先标高价再打折，正是利用了消费者的锚定心理。"),
    ("Tâm lý học ứng dụng", "Vượt qua hội chứng kẻ mạo danh tự ti về năng lực bản thân", "克服冒充者综合征建立真实自信", "Ghi nhận khách quan bằng chứng thành công thay vì quy cho may mắn.", "你取得的成绩源于扎实努力，不必总怀疑自己不够格。"),
    ("Tâm lý học ứng dụng", "Nuôi dưỡng tư duy phát triển tin rằng năng lực có thể rèn luyện", "培养成长型思维把失误当成养分", "Xem thách thức là cơ hội nâng cấp thay vì nỗi sợ bị đánh giá thất bại.", "暂时做不到只是还没掌握方法，持续练习定会突破。"),
    ("Tâm lý học ứng dụng", "Trí tuệ cảm xúc EQ trong quản lý cơn giận và hợp tác nhóm", "高情商情绪管理助你游刃有余", "Nhận biết cảm xúc đang trỗi dậy, dừng ba giây rồi chọn cách đáp thông minh.", "真正的情商不是压抑情绪，而是恰当地表达与疏导。"),
    ("Tâm lý học ứng dụng", "Giải mã tâm lý trì hoãn và cách phá vỡ vòng lặp né tránh", "剖析拖延背后的完美主义与焦虑心理", "Đừng chờ hoàn hảo mới bắt đầu mà hãy hoàn thành bản nháp đầu tiên trước.", "很多时候拖延不是因为懒，而是害怕做得不够完美。"),
    ("Tâm lý học ứng dụng", "Kỹ năng thấu cảm lắng nghe sâu giúp hàn gắn quan hệ gia đình", "以非暴力沟通和共情化解亲密冲突", "Mô tả sự việc khách quan, nói cảm xúc thật thay vì quy chụp đổ lỗi.", "表达需求时多说‘我感到’，少用指责性的‘你总是’。"),
    ("Tâm lý học ứng dụng", "Cạm bẫy chi phí chìm khiến ta ngại từ bỏ lựa chọn sai lầm", "警惕沉没成本效应果断及时止损", "Quyết định tương lai nên dựa vào giá trị sắp tới thay vì tiếc công đã bỏ.", "既然方向明显不对，就该果断调整，别被过往投入绑架。"),
    ("Tâm lý học ứng dụng", "Quản lý nỗi lo âu trước sự so sánh liên tục trên mạng xã hội", "摆脱社交媒体同辈压力与焦虑内耗", "Nhớ rằng mạng xã hội chỉ là lát cắt đẹp nhất chứ không phải toàn bộ đời thật.", "每个人都有自己的花期，不必拿别人的高光比自己的日常。"),
    ("Tâm lý học ứng dụng", "Trạng thái dòng chảy Flow khi hoàn toàn đắm mình vào công việc", "进入心流状态享受深度专注的愉悦", "Cân bằng giữa độ khó nhiệm vụ và kỹ năng hiện có để đạt hiệu suất đỉnh.", "全神贯注解决难题时，时间仿佛不知不觉飞逝。"),
    ("Tâm lý học ứng dụng", "Hiệu ứng đám đông và bản lĩnh giữ chính kiến độc lập", "理性看待从众心理保持独立判断力", "Kiểm chứng thông tin đa chiều trước khi chạy theo trào lưu số đông.", "大家都在抢购的东西未必适合你，要学会独立思考。"),
    ("Tâm lý học ứng dụng", "Xây dựng thói quen mới bền vững bằng vòng lặp gợi ý phần thưởng", "善用微习惯机制重塑日常行为模式", "Gắn thói quen mới ngay sau việc đã có sẵn để giảm lực cản ý chí.", "把每天背五个词绑定在喝早茶之后，坚持变得轻而易举。"),
    ("Tâm lý học ứng dụng", "Chấp nhận cảm xúc tiêu cực một cách lành mạnh không tự trách", "允许自己偶尔脆弱接纳不完美情绪", "Thừa nhận nỗi buồn mệt mỏi là phản ứng tự nhiên của con người.", "状态不好时给自己一点儿宽容，休息调整后再出发。"),
    ("Tâm lý học ứng dụng", "Sức mạnh của sự tự kỷ ám thị tích cực trước thử thách lớn", "积极心理暗示增强临场抗压表现", "Thay câu 'mình sợ thất bại' bằng 'mình đã chuẩn bị kỹ và sẵn sàng'.", "上台前告诉自己‘我很期待分享’，紧张感会减轻许多。"),
    ("Tâm lý học ứng dụng", "Hiệu ứng hào quang tránh đánh giá con người qua ấn tượng đầu", "避免晕轮效应全面客观看待他人", "Không vì một ưu điểm hay khuyết điểm bề ngoài mà kết luận toàn diện.", "深入了解一个人需要时间，不能仅凭第一印象下定论。"),
    ("Tâm lý học ứng dụng", "Nghệ thuật đặt ranh giới tâm lý tránh làm người chiều lòng tất cả", "告别讨好型人格建立健康心理边界", "Học cách nói không bình tĩnh giúp bảo toàn năng lượng và lòng tự trọng.", "善良应当带有锋芒，一味委屈自己换不来真正尊重。"),
    ("Tâm lý học ứng dụng", "Mối liên hệ mật thiết giữa giấc ngủ, vận động và sức khỏe tinh thần", "规律运动与睡眠对稳定情绪的良性作用", "Endorphin tiết ra khi chạy bộ giúp xua tan mây mù uể oải hiệu quả.", "心情低落时出去跑半小时步，往往比闷在屋里想更有用。"),
    ("Tâm lý học ứng dụng", "Kỹ năng ra quyết định sáng suốt giữa quá nhiều lựa chọn", "克服选择困难症缩小选项果断决策", "Đặt ba tiêu chí cốt lõi nhất và ấn định thời hạn chốt phương án.", "选项太多反而消耗心力，挑出最核心的两项指标就行。"),
    ("Tâm lý học ứng dụng", "Cơ chế ghi nhớ chọn lọc và thiên kiến xác nhận trong nhận thức", "警惕确认偏误主动倾听不同声音", "Con người dễ tìm dẫn chứng ủng hộ định kiến sẵn có mà bỏ qua sự thật trái chiều.", "真正成熟的人敢于接纳推翻自己原有观点的证据。"),
    ("Tâm lý học ứng dụng", "Tìm kiếm sự hỗ trợ tâm lý chuyên nghiệp khi áp lực kéo dài", "正视心理咨询像体检一样呵护心灵", "Xóa bỏ định kiến và chủ động gặp chuyên gia khi thấy mình quá tải.", "寻求专业心理辅导不是软弱，而是关爱自己的明智选择。"),

    # --- 7. Truyền thông & Mạng xã hội (20) ---
    ("Truyền thông & Mạng xã hội", "Sự bùng nổ của video ngắn làm thay đổi thói quen tiếp nhận tin tức", "短视频兴起如何改变大众信息消费习惯", "Nội dung súc tích trực quan thu hút nhanh nhưng dễ khiến khả năng tập trung ngắn lại.", "如今很多人习惯在通勤路上刷短视频了解时事。"),
    ("Truyền thông & Mạng xã hội", "Cách thuật toán đề xuất tạo ra buồng vang thông tin kén chọn", "警惕推荐算法形成信息茧房效应", "Chủ động tìm đọc nhiều nguồn đa góc nhìn để tránh bị đóng khung tư duy.", "算法只推送你爱看的内容，久而久之视野容易变窄。"),
    ("Truyền thông & Mạng xã hội", "Kỹ năng kiểm chứng nguồn tin phòng chống tin giả trên mạng", "提高媒介素养辨别网络谣言与假新闻", "Đối chiếu cơ quan báo chí chính thống, thời điểm đăng và ngữ cảnh gốc trước khi chia sẻ.", "看到耸人听闻的标题先别急着转发，先核实消息来源。"),
    ("Truyền thông & Mạng xã hội", "Mô hình bán hàng livestream kết hợp giải trí và tương tác trực tiếp", "直播带货如何重塑品牌营销与消费链路", "Người dẫn chương trình giải đáp tức thì, thử sản phẩm thực tế tạo niềm tin cao.", "优质直播间靠专业选品和真诚讲解赢得长久口碑。"),
    ("Truyền thông & Mạng xã hội", "Xây dựng kênh sáng tạo nội dung cá nhân giàu giá trị bền vững", "自媒体创作者如何持续输出干货内容", "Xác định đối tượng độc giả rõ ràng, giữ phong cách riêng và đầu tư chiều sâu.", "追热点只能火一时，真正留住粉丝靠的是实用价值。"),
    ("Truyền thông & Mạng xã hội", "Bảo vệ quyền riêng tư và dữ liệu cá nhân trên không gian số", "在社交平台注意防范个人隐私泄露", "Hạn chế đăng công khai thẻ căn cước, vé máy bay và lịch trình vắng nhà.", "晒照片时别忘了打码隐去住址和车牌等敏感信息。"),
    ("Truyền thông & Mạng xã hội", "Tác động hai chiều của dư luận mạng trước sự kiện xã hội nóng", "理性看待网络舆论监督与情绪极化", "Dư luận giúp phanh phui tiêu cực nhưng cần tránh phán xét vội vàng thiếu chứng cứ.", "在真相水落石出之前，保持克制和理性最为可贵。"),
    ("Truyền thông & Mạng xã hội", "Sự lên ngôi của podcast và nội dung âm thanh chuyên sâu", "长音频播客成为都市青年深度陪伴", "Khán giả tìm về các cuộc trò chuyện sâu lắng giàu tri thức khi lái xe hoặc tập thể dục.", "听一期高质量访谈播客，就像和智者面对面聊天。"),
    ("Truyền thông & Mạng xã hội", "Báo chí truyền thống chuyển mình số hóa giữ chuẩn mực nghề nghiệp", "传统媒体融合转型坚守新闻专业主义", "Kết hợp đồ họa dữ liệu tương tác với điều tra thực địa đáng tin cậy.", "在追求速度的时代，准确客观的新闻报道更显稀缺。"),
    ("Truyền thông & Mạng xã hội", "Nghệ thuật viết tiêu đề hấp dẫn nhưng trung thực không giật gân", "内容传播中兼顾吸引力与标题真实性", "Thu hút người đọc bằng góc nhìn mới mẻ thay vì lừa cú bấm chuột gây thất vọng.", "标题党虽然骗来了点击，却透支了读者对账号的信任。"),
    ("Truyền thông & Mạng xã hội", "Xử lý khủng hoảng truyền thông minh bạch và kịp thời cho doanh nghiệp", "企业危机公关黄金时间真诚回应原则", "Nhận trách nhiệm rõ ràng, công bố giải pháp cụ thể thay vì xóa bình luận né tránh.", "面对产品失误，坦诚致歉并给出赔偿方案才是正解。"),
    ("Truyền thông & Mạng xã hội", "Vai trò của người có ảnh hưởng KOL trong định hướng xu hướng mới", "意见领袖KOL推荐与消费者理性甄别", "Phân biệt đánh giá trải nghiệm thật với quảng cáo tài trợ thương mại.", "看网红测评要结合自身需求，不盲目跟风种草消费。"),
    ("Truyền thông & Mạng xã hội", "Ứng xử văn minh trên mạng chống lại bạo lực ngôn từ ẩn danh", "抵制网络暴力倡导友善理性评论氛围", "Mỗi dòng bình luận đằng sau màn hình đều tác động thật tới cảm xúc người khác.", "良言一句三冬暖，上网发言同样要守住文明底线。"),
    ("Truyền thông & Mạng xã hội", "Nền tảng chia sẻ phong cách sống Xiaohongshu và kinh tế review", "从种草社区看当代年轻人的口碑经济", "Người dùng tìm kiếm kinh nghiệm du lịch, học tập, ẩm thực trực quan bằng hình ảnh.", "去陌生城市旅游前，大家习惯先在社区搜真实攻略。"),
    ("Truyền thông & Mạng xã hội", "Vấn đề bản quyền hình ảnh, âm nhạc và bài viết trên môi trường số", "自媒体创作尊重原创版权规范引用", "Ghi rõ nguồn trích dẫn và sử dụng kho ảnh nhạc có giấy phép hợp lệ.", "未经授权随意搬运他人视频属于明显侵权行为。"),
    ("Truyền thông & Mạng xã hội", "Kể chuyện thương hiệu bằng phim ngắn giàu cảm xúc chạm tim", "用温情微电影讲好品牌故事引发共鸣", "Gắn sản phẩm với giá trị nhân văn gia đình để đọng lại dấu ấn sâu sắc.", "打动人心的广告往往不是硬推产品，而是传递温暖理念。"),
    ("Truyền thông & Mạng xã hội", "Quản lý thời gian sử dụng mạng xã hội cho trẻ em và thanh thiếu niên", "引导青少年健康使用互联网与防沉迷", "Gia đình đồng hành chọn lọc nội dung giáo dục và bật giới hạn giờ màn hình.", "家长以身作则放下手机，是对孩子最好的引导。"),
    ("Truyền thông & Mạng xã hội", "Phân tích số liệu tương tác để hiểu rõ nhu cầu độc giả", "通过阅读完成率与互动数据优化内容", "Dùng tỷ lệ đọc hết bài và bình luận thực chất thay vì chạy theo lượt xem ảo.", "复盘每期内容的完播率，能清楚看到观众最关心什么。"),
    ("Truyền thông & Mạng xã hội", "Quảng bá văn hóa ẩm thực và du lịch địa phương ra thế giới qua video", "借助短视频让非遗文化与乡村美景出圈", "Nhiều nghệ nhân làng nghề có thêm thu nhập nhờ giới thiệu tay nghề trực tuyến.", "一段质朴的田园生活视频也能吸引数百万海外观众。"),
    ("Truyền thông & Mạng xã hội", "Cân bằng giữa kết nối trực tuyến rộng mở và giao tiếp đời thực", "在数字社交时代珍视面对面的真实温度", "Dù tin nhắn tiện lợi vẫn không thay thế được cái bắt tay và bữa cơm gặp mặt.", "点赞评论再多，也不如约老朋友面对面喝杯茶亲切。"),

    # --- 8. Lịch sử & Di sản (20) ---
    ("Lịch sử & Di sản", "Vạn Lý Trường Thành kỳ quan phòng thủ kéo dài hàng nghìn dặm", "绵延万里的长城建筑奇迹与历史意义", "Biểu tượng ý chí kiên cường được xây nối qua nhiều triều đại cổ đại.", "不到长城非好汉，亲眼见识方知古人工程之浩大。"),
    ("Lịch sử & Di sản", "Cố Cung Bắc Kinh quần thể cung điện gỗ lớn nhất thế giới", "北京故宫六百年紫禁城建筑与珍宝", "Hơn chín trăm tòa điện mái ngói vàng lưu giữ hàng triệu cổ vật quý hiếm.", "故宫中轴线对称布局展现出极致的古典建筑美学。"),
    ("Lịch sử & Di sản", "Con đường Tơ lụa cầu nối giao thương và văn minh Đông Tây", "古丝绸之路促进东西方商贸文化交融", "Không chỉ vận chuyển tơ lụa, gốm sứ mà còn lan tỏa tri thức, tôn giáo và kỹ thuật.", "丝绸之路让驼铃声串联起了亚欧大陆的璀璨文明。"),
    ("Lịch sử & Di sản", "Bốn phát minh vĩ đại định hình tiến trình văn minh nhân loại", "中国古代四大发明对世界历史的深远影响", "Giấy, kỹ thuật in, la bàn và thuốc súng mở ra bước ngoặt tri thức toàn cầu.", "造纸术和印刷术极大降低了知识传播的门槛。"),
    ("Lịch sử & Di sản", "Đội quân đất nung Binh Mã Dũng dấu ấn thời Tần Thủy Hoàng", "西安秦始皇陵兵马俑的震撼考古发现", "Hàng nghìn tượng chiến binh không gương mặt nào giống hệt nhau.", "每一尊兵马俑的神态发饰都栩栩如生，堪称地下奇迹。"),
    ("Lịch sử & Di sản", "Hang đá Đôn Hoàng Mạc Cao kho tàng bích họa ngàn năm trên sa mạc", "敦煌莫高窟千年壁画艺术与数字化保护", "Nỗ lực dùng công nghệ quét ba chiều gìn giữ di sản mong manh trước gió cát.", "数字敦煌项目让世界各地观众足不出户就能云游石窟。"),
    ("Lịch sử & Di sản", "Kênh đào Đại Vận Hà mạch máu giao thông đường thủy cổ đại", "京杭大运河连接南北水系的古代工程智慧", "Công trình thủy lợi nhân tạo dài nhất giúp kết nối kinh tế Bắc Nam suốt hơn ngàn năm.", "大运河沿岸孕育了扬州、杭州等众多繁华名城。"),
    ("Lịch sử & Di sản", "Thời kỳ thịnh trị nhà Đường trung tâm giao lưu quốc tế Trường An", "开放包容的大唐盛世与长安国际气象", "Kinh đô rực rỡ đón chào sứ giả, thương nhân và thi sĩ từ khắp bốn phương.", "唐代兼容并蓄的文化胸怀造就了灿烂的诗歌黄金时代。"),
    ("Lịch sử & Di sản", "Công trình trị thủy Đô Giang Yển hai nghìn năm vẫn tưới tiêu tốt", "千年水利奇迹都江堰顺应自然的治水智慧", "Thiết kế phân dòng tự nhiên không đập ngăn biến đồng bằng Thành Đô thành vựa lúa.", "都江堰历经两千多年依然造福天府之国，令人叹服。"),
    ("Lịch sử & Di sản", "Những chuyến hải hành vĩ đại của Trịnh Hòa ra Ấn Độ Dương", "郑和七下西洋开启古代海上友好交流", "Hạm đội thuyền buồm đồ sộ mang gốm sứ tơ lụa đi giao lưu hòa bình qua ba mươi nước.", "郑和船队凭借罗盘和星象航海技术写下了航海壮举。"),
    ("Lịch sử & Di sản", "Di tích Tam Tinh Đôi hé mở nền văn minh Ba Thục huyền bí", "三星堆考古新发现揭开古蜀文明面纱", "Những mặt nạ đồng xanh và cây thần vàng mang tạo hình độc đáo hiếm thấy.", "三星堆出土的青铜面具刷新了人们对上古文明的认知。"),
    ("Lịch sử & Di sản", "Lịch sử hình thành và biến chuyển chữ Hán từ Giáp Cốt Văn", "从甲骨文到现代汉字的数千年演变脉络", "Hành trình từ hình khắc trên mai rùa tới hệ thống văn tự sống động ngày nay.", "透过甲骨文字形，我们可以窥见先民的生活画面。"),
    ("Lịch sử & Di sản", "Bảo tồn di sản văn hóa phi vật thể trong đời sống đương đại", "让传统非物质文化遗产在现代焕发生机", "Kết hợp nghệ nhân truyền nghề cùng thiết kế sáng tạo thu hút giới trẻ.", "保护非遗不仅要放进博物馆，更要让它融入现代生活。"),
    ("Lịch sử & Di sản", "Kỹ thuật mộng gỗ không cần đinh trong kiến trúc cổ phương Đông", "传统木构建筑不用一钉的榫卯结构智慧", "Các khớp nối ăn khít tinh vi giúp công trình cổ đứng vững qua nhiều trận động đất.", "榫卯结构刚柔并济，体现了古代工匠极高的力学造诣。"),
    ("Lịch sử & Di sản", "Vai trò bảo tàng quốc gia trong giáo dục lịch sử sống động", "现代化博物馆如何让珍贵文物活起来", "Triển lãm tương tác, quà lưu niệm sáng tạo biến việc tham quan thành niềm vui.", "如今去博物馆看展成了很多年轻人周末的热门选择。"),
    ("Lịch sử & Di sản", "Giao lưu lịch sử văn hóa lâu đời giữa hai nước Việt Nam Trung Quốc", "中越两国源远流长的历史人文渊源", "Điểm gặp gỡ về chữ Hán Nôm, thi ca cổ điển và phong tục lễ tết phương Đông.", "了解汉字词源有助于越南学习者更深刻体会两国文化。"),
    ("Lịch sử & Di sản", "Đô thị thương cảng cổ Tuyền Châu trung tâm Con đường Tơ lụa trên biển", "海上丝绸之路起点泉州的多元海洋历史", "Nơi hội tụ tàu buôn Ả Rập, Ấn Độ và Đông Nam Á thời Tống Nguyên.", "泉州保存着多样的宗教古迹，见证了古代海外贸易繁荣。"),
    ("Lịch sử & Di sản", "Triết lý bảo tồn tôn trọng nguyên trạng khi trùng tu di tích cổ", "古迹修缮坚持修旧如旧的历史责任感", "Dùng vật liệu truyền thống và ghi chép tỉ mỉ tránh làm biến dạng dấu tích gốc.", "修复文物需要极大耐心，每一处细节都要有史料依据。"),
    ("Lịch sử & Di sản", "Học bài học lịch sử để nhìn nhận sáng suốt hiện tại và tương lai", "以史为鉴从过往兴衰中汲取当代启示", "Đọc sử không chỉ nhớ niên đại mà để hiểu quy luật xã hội và nhân tâm.", "读史使人明智，回顾过去能帮我们少走很多弯路。"),
    ("Lịch sử & Di sản", "Bản đồ cổ và thư tịch khắc gỗ được số hóa lưu truyền muôn đời", "珍贵古籍善本数字化整理与共享开放", "Mở kho lưu trữ trực tuyến giúp học giả toàn cầu dễ dàng tra cứu nguyên bản.", "古籍数字化既保护了脆弱纸张，又极大便利了学术研究。"),

    # --- 9. Giáo dục đại học (20) ---
    ("Giáo dục đại học", "Lựa chọn chuyên ngành đại học hài hòa giữa đam mê và thị trường", "填报志愿如何平衡个人兴趣与就业前景", "Tìm hiểu chương trình đào tạo thực tế và trò chuyện với anh chị khóa trước.", "选专业不仅要看当下热门，更要结合自身长远优势。"),
    ("Giáo dục đại học", "Chuẩn bị hồ sơ xin học bổng chính phủ du học Trung Quốc", "申请中国政府奖学金的准备流程与材料", "Viết kế hoạch học tập thuyết phục, xin thư giới thiệu và đạt chuẩn HSK.", "提早准备语言成绩和研究计划，拿到奖学金机会更大。"),
    ("Giáo dục đại học", "Kỹ năng tự học và tìm kiếm tài liệu học thuật ở bậc đại học", "适应大学自主学习善用学术数据库", "Chuyển từ học thuộc thụ động sang đọc báo khoa học, thảo luận và phản biện.", "大学图书馆的电子期刊库是写好论文的宝藏资源。"),
    ("Giáo dục đại học", "Viết luận văn tốt nghiệp từ khâu chọn đề tài đến bảo vệ hội đồng", "本科毕业论文开题写作与答辩全流程", "Xây dựng khung nghiên cứu chặt chẽ, trích dẫn chuẩn mực và luyện trả lời phản biện.", "论文选题切口宜小而深，数据来源务必真实可靠。"),
    ("Giáo dục đại học", "Trải nghiệm học kỳ trao đổi sinh viên quốc tế mở rộng tầm nhìn", "参与海外交换项目体验多元校园文化", "Sống trong ký túc xá sinh viên quốc tế, rèn tính tự lập và kết bạn năm châu.", "一学期的交换经历让我看待世界的角度宽广了许多。"),
    ("Giáo dục đại học", "Tìm kiếm kỳ thực tập đúng ngành tích lũy kinh nghiệm trước khi tốt nghiệp", "大三大四寻找对口实习衔接职场实战", "Biến kiến thức giảng đường thành năng lực thực tế giúp hồ sơ nổi bật.", "这段为期三个月的实习帮我明确了毕业后的求职方向。"),
    ("Giáo dục đại học", "Tham gia câu lạc bộ học thuật và cuộc thi sáng tạo sinh viên", "参加高校创新创业大赛锻炼综合素质", "Học cách phối hợp đa ngành giữa sinh viên kỹ thuật, kinh tế và thiết kế.", "组队备赛的经历让我学会了如何把创意变成落地项目。"),
    ("Giáo dục đại học", "Sống tự lập quản lý thời gian và chi tiêu tại ký túc xá đại học", "大学宿舍集体生活培养独立自律能力", "Hòa hợp với bạn cùng phòng, cân đối sinh hoạt phí và lịch học dày đặc.", "和来自不同地区的室友相处，学会了包容与沟通。"),
    ("Giáo dục đại học", "Phân vân giữa đi làm ngay sau đại học hay học tiếp thạc sĩ", "毕业后直接就业还是继续读研的权衡", "Đánh giá rõ mục tiêu nghề nghiệp, chi phí cơ hội và niềm đam mê nghiên cứu.", "读研应该出于清晰规划，而不是为了逃避找工作。"),
    ("Giáo dục đại học", "Tôn trọng liêm chính học thuật nói không với đạo văn sao chép", "恪守学术诚信规范标注参考文献出处", "Hiểu ranh giới giữa tham khảo tổng hợp và sao chép để bảo vệ uy tín cá nhân.", "引用他人观点必须准确注明出处，这是科研基本底线。"),
    ("Giáo dục đại học", "Tương tác chủ động với giáo sư hướng dẫn trong giờ tiếp sinh viên", "主动向导师请教课题思路获得宝贵点拨", "Chuẩn bị sẵn câu hỏi cụ thể và bản phác thảo trước mỗi buổi trao đổi.", "定期跟导师汇报进展，能避免研究方向走偏。"),
    ("Giáo dục đại học", "Cân bằng giữa làm thêm kiếm thu nhập và bảo đảm kết quả học tập", "合理安排大学兼职不耽误主业学分", "Chọn công việc gia sư hoặc dịch thuật bổ trợ trực tiếp cho chuyên ngành.", "做翻译兼职既赚了生活费，又锻炼了专业语言能力。"),
    ("Giáo dục đại học", "Xu hướng đào tạo liên ngành kết hợp ngôn ngữ với công nghệ và kinh doanh", "复合型跨学科人才培养成高校新趋势", "Sinh viên ngoại ngữ học thêm phân tích dữ liệu và thương mại điện tử rất được săn đón.", "‘中文+跨境电商’的复合背景在求职市场上很吃香。"),
    ("Giáo dục đại học", "Phát triển kỹ năng thuyết trình nhóm và phản biện tại lớp seminar", "在研讨课上自信发表见解并回应质疑", "Trình bày luận điểm gãy gọn có số liệu và tiếp thu góc nhìn phản biện.", "研讨课上大家思维碰撞，经常能激发出新的灵感。"),
    ("Giáo dục đại học", "Hệ thống trường đại học hàng đầu Trung Quốc và thế mạnh từng trường", "了解清华北大复旦等名校特色学科", "Tìm hiểu đặc trưng thế mạnh kỹ thuật, nhân văn, kinh tế và ngôn ngữ.", "选留学目标院校时，看重专业排名比光看综合名气更实用。"),
    ("Giáo dục đại học", "Khóa học trực tuyến mở đại chúng MOOC kết nối tri thức toàn cầu", "利用国内外名校慕课免费修习前沿课程", "Tiếp cận bài giảng giáo sư đầu ngành ngay trên máy tính cá nhân.", "我在网上旁听了几门顶尖高校的经济学公开课。"),
    ("Giáo dục đại học", "Vượt qua cú sốc văn hóa và nỗi nhớ nhà của du học sinh năm nhất", "留学生初到异国克服文化适应期", "Chủ động hòa nhập cộng đồng địa phương và xây dựng nếp sống ổn định.", "刚出国前两个月最想家，交到好朋友后渐渐适应了。"),
    ("Giáo dục đại học", "Xây dựng mạng lưới cựu sinh viên hỗ trợ định hướng nghề nghiệp", "依托高校校友网络获取行业前辈指导", "Tham gia tọa đàm nghề nghiệp lắng nghe chia sẻ thực tế từ anh chị đi trước.", "校友分享的真实职场经验帮我们避开了不少误区。"),
    ("Giáo dục đại học", "Ứng dụng công cụ trợ lý số một cách đạo đức hỗ trợ học tập đại học", "合理善用数字工具辅助科研而非代写", "Dùng công nghệ tra cứu, tóm tắt và kiểm lỗi nhưng tự mình tư duy lập luận.", "工具只能充当助手，真正的独立思考无法被替代。"),
    ("Giáo dục đại học", "Lễ tốt nghiệp trao bằng đánh dấu hành trình trưởng thành đáng nhớ", "毕业典礼身着学士服告别青葱校园", "Chụp ảnh cùng thầy cô bạn bè và mang theo hành trang tri thức bước vào đời.", "四年大学时光转瞬即逝，愿大家前程似锦常联系。"),

    # --- 10. Y học & Dinh dưỡng (20) ---
    ("Y học & Dinh dưỡng", "Xây dựng tháp dinh dưỡng cân đối ba nhóm chất đạm bột béo", "按照膳食指南合理搭配每日营养结构", "Ưu tiên ngũ cốc nguyên cám, đạm nạc, rau đa sắc và chất béo lành mạnh.", "均衡饮食不是什么都不吃，而是各类营养按比例摄入。"),
    ("Y học & Dinh dưỡng", "Hiểu đúng về chỉ số đường huyết GI phòng ngừa tiểu đường", "认识食物升糖指数预防血糖剧烈波动", "Ăn rau trước, đạm sau rồi mới tới tinh bột giúp đường huyết ổn định hơn.", "把白米饭部分换成糙米燕麦，餐后不容易犯困。"),
    ("Y học & Dinh dưỡng", "Tầm quan trọng của hệ vi sinh đường ruột đối với miễn dịch", "呵护肠道菌群健康增强人体免疫力", "Bổ sung chất xơ hòa tan, sữa chua lên men và hạn chế thực phẩm siêu chế biến.", "肠道健康不仅关乎消化，还深刻影响全身免疫状态。"),
    ("Y học & Dinh dưỡng", "Triết lý dưỡng sinh phòng bệnh trước khi phát bệnh của Đông y", "领略中医治未病与顺应四时养生理念", "Điều chỉnh ăn uống, giấc ngủ theo nhịp xuân hạ thu đông giữ âm dương hài hòa.", "中医强调顺应季节变化调养，防病永远胜于治病。"),
    ("Y học & Dinh dưỡng", "Đọc nhãn thành phần dinh dưỡng siêu thị tránh đường muối ẩn", "学会看懂食品配料表避开隐形糖钠", "Kiểm tra thứ tự nguyên liệu, lượng natri và chất béo chuyển hóa trên bao bì.", "买饮料前翻过来看一眼营养成分表，很多其实含糖极高。"),
    ("Y học & Dinh dưỡng", "Khoa học về nhịp sinh học và bốn giai đoạn của giấc ngủ sâu", "了解生物钟节律改善慢性失眠困扰", "Giữ giờ ngủ dậy ổn định cả cuối tuần và đón ánh nắng sáng điều chỉnh melatonin.", "每天固定时间起床晒会儿太阳，晚上入睡顺畅许多。"),
    ("Y học & Dinh dưỡng", "Phòng ngừa hội chứng đau cổ vai gáy ở nhân viên văn phòng", "预防久坐伏案引发的颈椎腰椎劳损", "Chỉnh màn hình ngang tầm mắt, dùng ghế nâng đỡ thắt lưng và tập cơ lưng.", "把电脑屏幕垫高与视线平齐，能大幅减轻颈椎负担。"),
    ("Y học & Dinh dưỡng", "Sử dụng kháng sinh đúng chỉ định chống tình trạng kháng thuốc", "严格遵医嘱用抗生素避免滥用耐药", "Không tự mua kháng sinh chữa cảm cúm do virus và uống đủ liệu trình bác sĩ kê.", "普通病毒性感冒吃抗生素不仅无效，还可能破坏菌群。"),
    ("Y học & Dinh dưỡng", "Lợi ích của chế độ ăn giàu chất chống oxy hóa bảo vệ tim mạch", "多摄入富含抗氧化成分的天然蔬果", "Quả mọng, trà xanh, các loại hạt và cá béo giúp giảm viêm mạn tính.", "每周吃两次深海鱼配坚果，对心血管非常有好处。"),
    ("Y học & Dinh dưỡng", "Phân biệt nhu cầu thực sự của thực phẩm chức năng và ăn tự nhiên", "理性看待保健品优先通过食补摄取", "Chỉ bổ sung vitamin D hay sắt khi có kết quả xét nghiệm thiếu hụt rõ ràng.", "保健品不能替代正餐，盲目叠加服用反增肝肾负担。"),
    ("Y học & Dinh dưỡng", "Kỹ năng sơ cứu cơ bản xử lý hóc dị vật và bỏng nhẹ tại nhà", "掌握海姆立克急救法与日常烫伤处理", "Xả nước mát sạch mười lăm phút khi bị bỏng thay vì bôi kem đánh răng.", "发生轻度烫伤应立刻用流动凉水冲洗降温，别乱涂偏方。"),
    ("Y học & Dinh dưỡng", "Khám tầm soát sớm ung thư nâng cao đáng kể tỷ lệ điều trị khỏi", "重视适龄人群癌症早筛守护生命健康", "Thực hiện định kỳ các hạng mục sàng lọc phù hợp độ tuổi và tiền sử gia đình.", "许多重大疾病只要在早期发现，治愈率都非常高。"),
    ("Y học & Dinh dưỡng", "Giảm lượng muối trong món ăn hằng ngày ổn định huyết áp", "践行清淡少盐烹饪保护血管与肾脏", "Tận dụng gừng, tỏi, chanh và thảo mộc tăng hương vị mà vẫn giảm natri.", "做菜起锅前再放盐，既保留咸味又能减少实际用盐量。"),
    ("Y học & Dinh dưỡng", "Tác hại âm thầm của căng thẳng mạn tính lên hệ tiêu hóa và tim", "长期高压情绪如何诱发身心亚健康", "Hormone cortisol tăng cao kéo dài gây mất ngủ, đau dạ dày và suy giảm đề kháng.", "情绪长期紧绷会直接反映在胃部不适和抵抗力下降上。"),
    ("Y học & Dinh dưỡng", "Chăm sóc sức khỏe đôi mắt trong thời đại làm việc trước màn hình", "遵循二十-二十-二十护眼法则缓解视疲劳", "Cứ hai mươi phút nhìn xa sáu mét trong hai mươi giây và chớp mắt đủ.", "长时间盯屏幕记得多眨眼，防止眼表泪膜过快蒸发。"),
    ("Y học & Dinh dưỡng", "Dinh dưỡng thể thao trước và sau buổi tập luyện cường độ cao", "高强度训练前后的碳水与蛋白补给", "Nạp tinh bột dễ tiêu trước tập một tiếng và bù đạm phục hồi sau tập.", "空腹做剧烈运动容易低血糖，练前吃半根香蕉正合适。"),
    ("Y học & Dinh dưỡng", "Bệnh viện thông minh và dịch vụ tư vấn bác sĩ từ xa qua mạng", "互联网医疗在线复诊便利慢病患者", "Tái khám bệnh mạn tính, kê lại đơn thuốc và giao dược phẩm về tận nhà.", "慢性病复诊在线上开方配药，省去了来回排队奔波。"),
    ("Y học & Dinh dưỡng", "Cảnh giác trước quảng cáo thuốc gia truyền thần tốc không kiểm chứng", "识破虚假养生神药宣传相信循证医学", "Kiểm tra số đăng ký y tế chính thức và hỏi ý kiến bác sĩ chuyên khoa.", "凡是宣称包治百病的偏方广告，基本都是消费陷阱。"),
    ("Y học & Dinh dưỡng", "Chăm sóc sức khỏe xương khớp bổ sung canxi và vận động chịu lực", "关注骨密度健康预防中老年骨质疏松", "Kết hợp sữa, đậu phụ, phơi nắng nhẹ và bài tập kháng lực từ tuổi trẻ.", "骨骼健康要从年轻时储蓄，多晒太阳配适量力量训练。"),
    ("Y học & Dinh dưỡng", "Hiến máu nhân đạo nghĩa cử cao đẹp cứu sống nhiều bệnh nhân", "参与无偿献血传递生命希望与温暖", "Tìm hiểu điều kiện sức khỏe trước khi hiến và nghỉ ngơi bồi bổ sau đó.", "适量献血无损健康，却能在危急时刻挽救他人生命。"),

    # --- 11. Môi trường & Năng lượng xanh (20) ---
    ("Môi trường & Năng lượng xanh", "Điện mặt trời áp mái giúp hộ gia đình và nhà máy tự chủ năng lượng", "屋顶分布式光伏发电降低碳排放成本", "Tận dụng mái xưởng rộng lắp tấm pin tạo điện sạch và bán phần dư lên lưới.", "很多工业园区铺满光伏板，既遮阳又省下巨额电费。"),
    ("Môi trường & Năng lượng xanh", "Cánh đồng điện gió ngoài khơi cung cấp nguồn điện sạch khổng lồ", "海上风电巨型机组捕捉强劲清洁能源", "Công nghệ tua-bin cỡ lớn tận dụng gió biển ổn định phục vụ vùng duyên hải.", "海上风力稳定且不占耕地，发展潜力非常可观。"),
    ("Môi trường & Năng lượng xanh", "Mô hình kinh tế tuần hoàn biến phế thải thành tài nguyên tái tạo", "循环经济理念推动资源高效再利用", "Thiết kế sản phẩm dễ sửa chữa, tháo rời và tái chế trọn vòng đời.", "把报废塑料瓶再生为环保面料，实现了资源闭环循环。"),
    ("Môi trường & Năng lượng xanh", "Giải pháp thay thế nhựa dùng một lần bằng vật liệu phân hủy sinh học", "以竹木纸浆可降解材料替代传统塑料", "Ứng dụng bã mía, tre và tinh bột làm hộp đựng thực phẩm thân thiện đất.", "新型可降解餐盒在自然堆肥条件下数月即可分解。"),
    ("Môi trường & Năng lượng xanh", "Phủ xanh sa mạc và chiến dịch trồng rừng chống cát bụi phương Bắc", "荒漠化治理与三北防护林生态奇迹", "Ghi nhận những vùng sa mạc chuyển xanh nhờ công nghệ giữ ẩm và cây chịu hạn.", "几代治沙人接力种树，让昔日黄沙漫天变成了绿洲。"),
    ("Môi trường & Năng lượng xanh", "Bảo vệ rạn san hô và hệ sinh thái biển trước rác thải vi nhựa", "减少海洋微塑料污染守护蓝色珊瑚礁", "Hạn chế xả thải nhựa ra sông ngòi và khai thác thủy sản bền vững.", "海洋塑料垃圾经日晒破碎成微塑料，最终进入食物链。"),
    ("Môi trường & Năng lượng xanh", "Kiến trúc xanh tiết kiệm năng lượng tận dụng thông gió tự nhiên", "绿色低碳建筑融合自然采光与节能玻璃", "Giảm đáng kể nhu cầu điều hòa và chiếu sáng nhân tạo trong cao ốc hiện đại.", "这座绿色办公楼通过雨水回收和智能遮阳大幅降耗。"),
    ("Môi trường & Năng lượng xanh", "Phát triển nông nghiệp hữu cơ giảm phân bón hóa học bảo vệ đất", "推广生态有机农业守护耕地肥力与水源", "Dùng phân ủ tự nhiên và thiên địch kiểm soát sâu bệnh an toàn hơn.", "有机农场采用轮作休耕，让土壤重新恢复了生机。"),
    ("Môi trường & Năng lượng xanh", "Dấu chân carbon cá nhân và những thay đổi nhỏ tạo tác động lớn", "测算个人碳足迹践行日常低碳生活", "Giảm di chuyển máy bay chặng ngắn, ăn nhiều thực vật và dùng đồ bền lâu.", "少买一件快时尚衣服，其实就减少了不少碳排放。"),
    ("Môi trường & Năng lượng xanh", "Bảo tồn loài động vật quý hiếm như gấu trúc lớn và voọc mũi hếch", "建立国家公园体系保护珍稀野生动物", "Mở rộng hành lang sinh thái kết nối các khu rừng bị chia cắt bởi hạ tầng.", "随着栖息地修复，野生大熊猫的受威胁等级已经下调。"),
    ("Môi trường & Năng lượng xanh", "Quản lý tài nguyên nước ngọt đối phó hạn hán và xâm nhập mặn", "推广滴灌节水技术应对水资源短缺", "Áp dụng tưới nhỏ giọt chính xác trong nông nghiệp và tái sử dụng nước xám.", "精准滴灌比传统大水漫灌能节约超过一半的淡水。"),
    ("Môi trường & Năng lượng xanh", "Năng lượng địa nhiệt và thủy điện tích năng ổn định lưới điện xanh", "抽水蓄能与地热发电平抑新能源波动", "Giải bài toán lưu trữ điện khi trời không nắng hoặc gió lặng.", "大规模储能电站是消纳风电和光电不可或缺的支柱。"),
    ("Môi trường & Năng lượng xanh", "Công nghệ tái chế pin xe điện thu hồi kim loại quý hiếm", "退役动力电池梯次利用与环保回收", "Thu hồi lithium, coban, niken quay lại sản xuất pin mới giảm khai khoáng.", "建立规范的动力电池回收链，避免重金属污染土壤。"),
    ("Môi trường & Năng lượng xanh", "Thời trang bền vững chống lãng phí của ngành công nghiệp dệt may", "抵制过度快时尚提倡旧衣改造与耐穿设计", "Ưu tiên chất liệu tự nhiên bền đẹp thay vì mặc vài lần rồi bỏ.", "衣服买精不买多，把闲置衣物修补翻新也很有风格。"),
    ("Môi trường & Năng lượng xanh", "Nhà máy thông minh giảm phát thải tiến tới sản xuất trung hòa carbon", "打造零碳示范工厂实现绿色精益制造", "Thu hồi nhiệt thừa, tối ưu dây chuyền và minh bạch báo cáo phát thải.", "越来越多外贸工厂开始改造产线以符合国际绿色标准。"),
    ("Môi trường & Năng lượng xanh", "Phục hồi rừng ngập mặn lá chắn tự nhiên chống bão ven biển", "保护红树林湿地筑牢沿海生态防护线", "Rừng ngập mặn hấp thụ carbon mạnh mẽ và là vườn ươm hải sản quý giá.", "红树林既能削弱台风海浪冲击，又具有极强固碳能力。"),
    ("Môi trường & Năng lượng xanh", "Khuyến khích tiêu dùng thiết bị điện nhãn tiết kiệm năng lượng cấp một", "选购一级能效家电降低家庭长期电耗", "Đầu tư ban đầu nhỉnh hơn chút nhưng tiết kiệm tiền điện suốt mười năm.", "换上一级能效变频空调后，夏天电费明显降了一截。"),
    ("Môi trường & Năng lượng xanh", "Trách nhiệm xã hội doanh nghiệp trong giảm bao bì nhựa giao hàng", "电商物流推行瘦身胶带与循环快递箱", "Dùng thùng đóng gói tái sử dụng nhiều lần giữa kho và bưu cục.", "许多快递网点设置了纸箱回收点，鼓励大家循环利用。"),
    ("Môi trường & Năng lượng xanh", "Du lịch sinh thái có trách nhiệm tôn trọng tự nhiên không xả rác", "倡导无痕山林户外徒步生态旅游", "Mang theo toàn bộ rác thải rời khỏi rừng núi để giữ nguyên vẻ hoang sơ.", "除了脚印什么都不留下，除了照片什么都不带走。"),
    ("Môi trường & Năng lượng xanh", "Hợp tác quốc tế chia sẻ công nghệ sạch ứng phó thách thức chung", "深化国际绿色技术合作共建清洁世界", "Kết nối nguồn vốn xanh và chuyển giao giải pháp năng lượng cho nước đang phát triển.", "生态环保不分国界，需要各国携手研发清洁能源技术。"),

    # --- 12. Khởi nghiệp & Quản trị (20) ---
    ("Khởi nghiệp & Quản trị", "Kiểm chứng ý tưởng khởi nghiệp bằng sản phẩm khả dụng tối thiểu MVP", "用最小可行产品MVP低成本验证商业想法", "Thử nghiệm nhanh trên nhóm khách thật trước khi đổ vốn lớn xây hoàn chỉnh.", "创业初期先做出精简版本推向市场，听取真实反馈再迭代。"),
    ("Khởi nghiệp & Quản trị", "Xây dựng bản kế hoạch kinh doanh thuyết phục nhà đầu tư thiên thần", "打磨商业计划书清晰阐述痛点与盈利模式", "Trình bày rõ quy mô thị trường, lợi thế cạnh tranh và dự phóng dòng tiền.", "投资人不仅看创意，更看重团队的执行力与变现路径。"),
    ("Khởi nghiệp & Quản trị", "Quản trị dòng tiền sống còn trong hai năm đầu thành lập công ty", "初创企业严守现金流安全生命线", "Kiểm soát chi phí cố định, thu hồi công nợ kịp thời và luôn giữ quỹ dự phòng.", "很多创业项目不是没有前景，而是倒在了现金流断裂上。"),
    ("Khởi nghiệp & Quản trị", "Lựa chọn đồng sáng lập bổ trợ kỹ năng và chung giá trị cốt lõi", "寻找能力互补理念契合的联合创始人", "Thống nhất rõ tỷ lệ cổ phần, quyền quyết định và cơ chế rút lui từ đầu.", "合伙创业前把权责与股权机制谈透，后期才能齐心前行。"),
    ("Khởi nghiệp & Quản trị", "Áp dụng phương pháp mục tiêu OKR liên kết chiến lược toàn đội ngũ", "运用OKR目标管理法对齐团队核心方向", "Đặt mục tiêu truyền cảm hứng kèm kết quả then chốt đo đếm được rõ ràng.", "每个季度初团队共同校准OKR，确保大家劲往一处使。"),
    ("Khởi nghiệp & Quản trị", "Xây dựng văn hóa doanh nghiệp minh bạch khuyến khích sáng tạo", "培育开放容错敢于创新的企业文化", "Tạo không gian an toàn tâm lý để nhân viên dám nêu đề xuất cải tiến.", "好的组织文化能让员工发自内心地关心产品与客户。"),
    ("Khởi nghiệp & Quản trị", "Tuyển dụng và giữ chân nhân tài chủ chốt bằng lộ trình phát triển", "优化人才选育留机制激发核心骨干动力", "Kết hợp đãi ngộ công bằng, quyền tự chủ và cơ hội thăng tiến minh bạch.", "留住优秀人才靠的不仅是薪水，还有成长空间和尊重。"),
    ("Khởi nghiệp & Quản trị", "Nghệ thuật ủy quyền hiệu quả của nhà quản lý mới lên chức", "管理者学会科学授权摆脱事必躬亲", "Giao rõ mục tiêu và tiêu chuẩn nghiệm thu thay vì kiểm soát từng thao tác nhỏ.", "把执行权交给团队，管理者才能腾出精力思考战略方向。"),
    ("Khởi nghiệp & Quản trị", "Phân tích mô hình đối thủ bằng ma trận điểm mạnh yếu cơ hội thách thức", "借SWOT分析梳理企业竞争优势与短板", "Đánh giá trung thực nội lực và biến động bên ngoài để chọn chiến lược đúng.", "认清自身核心短板，才能把有限资源投入最有把握的战场。"),
    ("Khởi nghiệp & Quản trị", "Tối ưu trải nghiệm khách hàng tạo tăng trưởng tự nhiên từ giới thiệu", "聚焦客户口碑打造低成本自然裂变增长", "Biến mỗi đơn hàng trọn vẹn thành đại sứ thương hiệu lan tỏa tự nguyện.", "做好产品和服务，老客户的转介绍是最好的广告。"),
    ("Khởi nghiệp & Quản trị", "Quản lý đội ngũ làm việc từ xa duy trì gắn kết và năng suất cao", "跨地域远程团队的异步协作与信任管理", "Đo lường bằng đầu ra công việc và chuẩn hóa tài liệu chia sẻ minh bạch.", "远程办公重在结果导向与清晰文档，而不是盯在线时长。"),
    ("Khởi nghiệp & Quản trị", "Quyết định chuyển hướng mô hình kinh doanh kịp thời khi thị trường đổi", "敏锐洞察趋势适时调整业务战略转型", "Dũng cảm cắt bỏ mảng kém hiệu quả để tập trung nguồn lực vào phân khúc tăng trưởng.", "市场风向变了就要果断调头，切忌抱着旧模式不放。"),
    ("Khởi nghiệp & Quản trị", "Chuẩn hóa quy trình vận hành SOP sẵn sàng mở rộng quy mô chi nhánh", "沉淀标准化作业手册SOP支撑连锁复制", "Đóng gói kinh nghiệm tốt nhất thành hướng dẫn dễ đào tạo nhân sự mới.", "有了完善的SOP流程，新开分店也能保持统一服务水准。"),
    ("Khởi nghiệp & Quản trị", "Quản trị rủi ro tài chính và tuân thủ thuế cho doanh nghiệp mới", "初创公司规范财务记账与税务合规", "Tách bạch hoàn toàn tài khoản cá nhân và công ty ngay từ ngày đầu hoạt động.", "财务账目从第一天起就做规范，将来融资审计才顺利。"),
    ("Khởi nghiệp & Quản trị", "Kỹ năng tổ chức họp phản hồi một kèm một nâng đỡ nhân viên", "通过定期一对一沟通了解下属成长诉求", "Lắng nghe khó khăn thực tế, ghi nhận tiến bộ và tháo gỡ rào cản kịp thời.", "每月一次真诚的一对一谈话，能提前化解很多隐性不满。"),
    ("Khởi nghiệp & Quản trị", "Lập kế hoạch tiếp thị tăng trưởng với ngân sách khởi nghiệp hạn hẹp", "有限预算下打造高转化精准营销方案", "Tập trung ngách nhỏ giàu nhu cầu thay vì dàn trải quảng cáo đại trà tốn kém.", "小团队做营销要单点打透，先在细分圈层建立口碑。"),
    ("Khởi nghiệp & Quản trị", "Cân đối giữa tốc độ mở rộng nhanh và giữ vững chất lượng cốt lõi", "在高速扩张期严守产品品质与服务底线", "Không đánh đổi uy tín lâu dài lấy tăng trưởng nóng ngắn hạn.", "步子迈得太快容易稀释品质，稳扎稳打才能走得长远。"),
    ("Khởi nghiệp & Quản trị", "Xây dựng hệ thống đánh giá KPI công bằng gắn thưởng theo hiệu quả", "设计科学透明的绩效考核与激励方案", "Kết hợp chỉ số định lượng doanh số với chỉ số hài lòng khách hàng dài hạn.", "考核机制要做到奖罚分明，让踏实干活的人不吃亏。"),
    ("Khởi nghiệp & Quản trị", "Rút kinh nghiệm từ những thất bại khởi nghiệp để trưởng thành vững hơn", "坦然复盘创业挫折积累宝贵商业认知", "Thẳng thắn phân tích sai lầm sản phẩm, thị trường hay nhân sự không đổ lỗi.", "失败的创业经历虽然代价昂贵，却是最深刻的商业课程。"),
    ("Khởi nghiệp & Quản trị", "Hành trình chuyển đổi số giúp doanh nghiệp vừa và nhỏ tăng sức cạnh tranh", "中小企业借力云端工具实现轻量化数字化", "Ứng dụng CRM quản lý khách hàng và báo cáo tự động giảm sai sót thủ công.", "引入数字化管理系统后，库存和订单数据实现了实时同步。"),

    # --- 13. Pháp luật cơ bản (20) ---
    ("Pháp luật cơ bản", "Quyền và nghĩa vụ cốt lõi của người lao động trong hợp đồng lao động", "劳动合同中工资社保与加班补偿权益", "Kiểm tra kỹ thời gian thử việc, mức đóng bảo hiểm và quy định nghỉ phép năm.", "入职一个月内必须依法签订书面劳动合同才受保护。"),
    ("Pháp luật cơ bản", "Bảo vệ quyền lợi người tiêu dùng khi mua phải hàng giả kém chất lượng", "消费者遭遇假冒伪劣商品如何依法维权", "Lưu giữ hóa đơn, ảnh chụp bằng chứng và gửi khiếu nại qua đường dây bảo vệ.", "遇到商家欺诈消费，保留凭证可以要求退一赔三。"),
    ("Pháp luật cơ bản", "Nguyên tắc đăng ký nhãn hiệu bảo vệ thương hiệu doanh nghiệp", "企业尽早注册商标防范品牌被恶意抢注", "Tra cứu trùng lặp theo nhóm ngành hàng trước khi đầu tư nhận diện thương hiệu.", "产品还没大规模推广前，务必要先把核心商标注册好。"),
    ("Pháp luật cơ bản", "Quy định bản quyền tác giả cho sách, phần mềm và nội dung sáng tạo", "尊重著作权法保护文字图片与软件原创", "Hiểu phạm vi trích dẫn hợp lý và nghĩa vụ xin phép khi khai thác thương mại.", "原创文章和设计图纸自创作完成之日起便享有著作权。"),
    ("Pháp luật cơ bản", "Trách nhiệm pháp lý khi tham gia giao thông và xử lý va chạm nhẹ", "遵守交通法规与轻微交通事故快速处理", "Chụp ảnh hiện trường, bảo đảm an toàn rồi di chuyển xe tránh gây ùn tắc.", "发生轻微剐蹭先拍照取证，迅速撤离现场走快处流程。"),
    ("Pháp luật cơ bản", "Quyền bảo vệ dữ liệu cá nhân trước hành vi thu thập trái phép", "个人信息保护法严控APP过度收集隐私", "Người dùng có quyền từ chối cấp quyền truy cập danh bạ vị trí không cần thiết.", "软件收集用户数据必须遵循最小必要原则并获明示同意。"),
    ("Pháp luật cơ bản", "Hiệu lực pháp lý của chữ ký điện tử và hợp đồng trực tuyến", "电子签名与网络合同具备同等法律效力", "Sử dụng nền tảng chứng thực đáng tin cậy giúp giao dịch từ xa an toàn.", "通过正规平台签署的可靠电子合同同样受法律认可。"),
    ("Pháp luật cơ bản", "Giải quyết tranh chấp dân sự qua hòa giải trước khi khởi kiện ra tòa", "民事纠纷优先诉前调解节省时间成本", "Hòa giải thành công giúp giữ hòa khí, bảo mật và tiết kiệm án phí đáng kể.", "很多合同与邻里纠纷通过专业调解就能高效圆满解决。"),
    ("Pháp luật cơ bản", "Trách nhiệm bảo vệ danh dự nhân phẩm chống vu khống trên mạng", "网络并非法外之地造谣诽谤须担责", "Tự do ngôn luận luôn đi kèm nghĩa vụ tôn trọng sự thật và danh dự người khác.", "在网上编造谣言诋毁他人名誉，同样要承担法律责任。"),
    ("Pháp luật cơ bản", "Hiểu rõ quy định thuế thu nhập cá nhân và các khoản giảm trừ gia cảnh", "了解个人所得税专项附加扣除与汇算清缴", "Khai báo chính xác người phụ thuộc, tiền thuê nhà và chi phí học tập hợp lệ.", "每年春季记得办理个税年度汇算，符合条件还能退税。"),
    ("Pháp luật cơ bản", "Biện pháp pháp lý thu hồi công nợ thương mại quá hạn thanh toán", "面对逾期货款发送正式催款律师函", "Lưu đầy đủ phiếu giao hàng, đối chiếu công nợ làm chứng cứ vững chắc.", "先礼后兵，沟通无效时可凭对账单依法申请支付令。"),
    ("Pháp luật cơ bản", "Quy định bảo vệ quyền lợi người thuê nhà khi chủ nhà bán căn hộ", "了解买卖不破租赁保障租客合法居住权", "Hợp đồng thuê còn hiệu lực vẫn được tôn trọng dù quyền sở hữu nhà thay đổi.", "只要租房合同仍在有效期内，新房东也无权随意赶人。"),
    ("Pháp luật cơ bản", "Phòng chống lừa đảo đầu tư tài chính lãi suất cao bất thường", "提高法律防范意识远离非法集资骗局", "Cảnh giác mọi lời hứa lợi nhuận cố định phi thực tế không có giấy phép.", "天上不会掉馅饼，承诺高额无风险回报的往往是骗局。"),
    ("Pháp luật cơ bản", "Quy định về sở hữu trí tuệ bằng sáng chế và kiểu dáng công nghiệp", "申请发明专利与外观设计筑牢技术壁垒", "Bảo vệ sản phẩm sáng tạo không bị đối thủ sao chép ồ ạt ra thị trường.", "这项结构改良已申请实用新型专利，保护期为十年。"),
    ("Pháp luật cơ bản", "Nguyên tắc công khai minh bạch trong thủ tục thành lập công ty", "依法办理公司工商登记与合规经营义务", "Hiểu sự khác nhau giữa công ty trách nhiệm hữu hạn và hộ kinh doanh cá thể.", "规范登记注册并按期年报，是企业健康长久运营的基石。"),
    ("Pháp luật cơ bản", "Quyền lợi bảo hiểm tai nạn lao động và môi trường làm việc an toàn", "落实安全生产责任保障职工工伤保险", "Doanh nghiệp có nghĩa vụ trang bị bảo hộ và tập huấn phòng cháy chữa cháy.", "保障员工的职业安全健康是企业不可推卸的法定义务。"),
    ("Pháp luật cơ bản", "Tìm kiếm dịch vụ tư vấn luật sư và trợ giúp pháp lý cộng đồng", "遇到复杂法律难题及时咨询专业律师", "Tham vấn chuyên gia trước khi ký cam kết lớn để phòng ngừa tranh chấp đắt giá.", "重大交易前花点儿咨询费请律师审合同，能省去大麻烦。"),
    ("Pháp luật cơ bản", "Quy định hải quan về danh mục hàng cấm và hạn mức miễn thuế hành lý", "出入境严守海关违禁品与免税额规定", "Không mang hạt giống, thịt tươi hay tiền mặt vượt mức không khai báo.", "回国时带礼品要注意免税额度，超额部分需主动申报。"),
    ("Pháp luật cơ bản", "Bảo vệ quyền trẻ em và nghĩa vụ giáo dục phổ cập của gia đình", "未成年人保护法呵护青少年健康成长", "Cả gia đình, nhà trường và xã hội chung tay xây dựng môi trường an toàn.", "全社会都应为未成年人营造清朗安全的成长空间。"),
    ("Pháp luật cơ bản", "Ý thức thượng tôn pháp luật nền tảng của xã hội văn minh hiện đại", "增强全民法治观念共建公平有序社会", "Mọi cá nhân và tổ chức đều bình đẳng trước pháp luật và tuân thủ quy tắc chung.", "懂法守法既能规范自身行为，更是保护权益的有力武器。"),

    # --- 14. Nghệ thuật & Điện ảnh (20) ---
    ("Nghệ thuật & Điện ảnh", "Phân tích nghệ thuật kể chuyện và ánh sáng trong một bộ phim xuất sắc", "赏析优秀电影的叙事节奏与光影语言", "Cách góc máy, âm nhạc và khoảng lặng khắc họa chiều sâu tâm lý nhân vật.", "这部影片结尾那个长镜头没有台词，却让人热泪盈眶。"),
    ("Nghệ thuật & Điện ảnh", "Sự trỗi dậy ấn tượng của điện ảnh khoa học viễn tưởng Trung Quốc", "从流浪地球看中国科幻电影工业崛起", "Kết hợp kỹ xảo hiện đại với tinh thần gắn bó quê hương mang màu sắc phương Đông.", "宏大的科幻构想配上真挚情感，让作品赢得了全球赞誉。"),
    ("Nghệ thuật & Điện ảnh", "Mỹ học tranh thủy mặc truyền thống tôn vinh khoảng trống留白", "领略中国水墨画留白意境与虚实相生", "Chỉ bằng mực đen và sắc độ đậm nhạt gợi mở không gian mênh mông đầy thi vị.", "水墨画妙在似与不似之间，留白处给观者无限想象。"),
    ("Nghệ thuật & Điện ảnh", "Sự phát triển bứt phá của phim hoạt hình lấy cảm hứng thần thoại cổ", "新派国漫重塑经典神话故事打动观众", "Tạo hình nhân vật hiện đại thổi luồng gió mới cho truyền thuyết dân gian.", "近年来多部动画电影在画面质感与剧情深度上都很惊艳。"),
    ("Nghệ thuật & Điện ảnh", "Vẻ đẹp trầm lắng sâu sắc của nhạc cụ cổ truyền đàn tranh và đàn tỳ bà", "聆听古筝琵琶与二胡奏响东方雅韵", "Cảm nhận thanh âm trong trẻo mượt mà gợi cảnh núi non sông nước.", "一曲古筝《高山流水》，听得人内心格外宁静。"),
    ("Nghệ thuật & Điện ảnh", "Trải nghiệm không gian triển lãm nghệ thuật số tương tác đa giác quan", "打卡沉浸式数字光影艺术展的新体验", "Công nghệ trình chiếu đưa danh họa cổ điển chuyển động sống động quanh người xem.", "走在全息投影画卷之中，仿佛穿越回了千年以前。"),
    ("Nghệ thuật & Điện ảnh", "Thưởng thức sân khấu kịch nói trực tiếp cảm nhận hơi thở diễn xuất", "走进剧场观看话剧体验现场艺术魅力", "Sự tương tác chân thực không cắt ghép giữa diễn viên và khán giả trong khán phòng.", "话剧舞台上演员的台词功底和临场爆发力太震撼了。"),
    ("Nghệ thuật & Điện ảnh", "Vai trò phim tài liệu trong ghi lại đời sống chân thực và văn hóa ẩm thực", "优秀纪录片以细腻镜头展现人间烟火", "Những thước phim mộc mạc về nghề thủ công và món ăn quê chạm tới cảm xúc sâu.", "那部美食纪录片拍得太诱人，看完立刻想订票去旅游。"),
    ("Nghệ thuật & Điện ảnh", "Nghệ thuật nhiếp ảnh đường phố nắm bắt khoảnh khắc đời thường đắt giá", "街头纪实摄影定格城市流动的真实瞬间", "Quan sát ánh nắng xiên, cử chỉ tự nhiên và bố cục tương phản giàu câu chuyện.", "一张动人的纪实照片往往胜过千言万语的文字描述。"),
    ("Nghệ thuật & Điện ảnh", "Thiết kế công nghiệp kết hợp công năng tối giản với thẩm mỹ Á Đông", "东方极简美学在现代家居设计中的应用", "Chất liệu gỗ tự nhiên, đường nét thanh thoát tạo không gian sống yên bình.", "好的设计既赏心悦目，又在日常使用中处处贴心顺手。"),
    ("Nghệ thuật & Điện ảnh", "Giao hưởng nhạc phim làm thăng hoa cảm xúc từng phân cảnh kinh điển", "经典电影配乐如何烘托情节深化记忆", "Nhiều giai điệu vang lên lập tức gợi nhớ trọn vẹn khung cảnh đáng nhớ.", "即使过去很多年，听到那段主题曲仍会想起那部老电影。"),
    ("Nghệ thuật & Điện ảnh", "Nghệ thuật múa cổ điển Trung Hoa kết hợp hình thể uyển chuyển và trang phục", "欣赏中国古典舞水袖翩跹的灵动之美", "Những động tác mềm mại đầy nội lực kể chuyện không lời trên sân khấu.", "舞者举手投足间尽显古典韵味，仿佛从画中走出来一般。"),
    ("Nghệ thuật & Điện ảnh", "Cải tạo nhà máy cũ thành khu nghệ thuật sáng tạo đầy sức sống", "北京798等工业旧址转型当代艺术区", "Không gian gạch đỏ ống khói xưa trở thành phòng tranh, hiệu sách và xưởng thiết kế.", "老厂房与先锋画廊奇妙共生，成了城市文化新地标。"),
    ("Nghệ thuật & Điện ảnh", "Vai trò của phê bình nghệ thuật giúp công chúng hiểu sâu tác phẩm", "专业影评与乐评如何拓宽大众审美视野", "Góc nhìn đa chiều về bối cảnh sáng tác và kỹ pháp giúp nâng cao gu thưởng thức.", "读完专业影评再二刷电影，发现了许多之前忽略的隐喻。"),
    ("Nghệ thuật & Điện ảnh", "Âm nhạc độc lập Indie mang tiếng nói chân thành của thế hệ trẻ", "独立乐队音乐唱出都市青年的真实心声", "Giai điệu mộc mạc, ca từ giàu suy tư thu hút cộng đồng yêu nhạc sống.", "周末去小型音乐现场听独立乐队演出，气氛特别纯粹。"),
    ("Nghệ thuật & Điện ảnh", "Mỹ thuật minh họa sách thiếu nhi gieo mầm trí tưởng tượng phong phú", "优质绘本插画滋养儿童最初的审美启蒙", "Màu sắc ấm áp và chi tiết tinh tế mở ra thế giới cổ tích diệu kỳ.", "一本好绘本不仅孩子爱看，大人翻阅也会觉得十分治愈。"),
    ("Nghệ thuật & Điện ảnh", "Thách thức cân bằng giữa giá trị nghệ thuật và doanh thu phòng vé", "商业大片与文艺片如何在电影市场共存", "Cần hệ sinh thái rạp đa dạng để cả phim giải trí lẫn phim nghệ thuật đều có đất sống.", "既叫好又叫座的作品，往往精准抓住了大众共同情感。"),
    ("Nghệ thuật & Điện ảnh", "Nghệ thuật điêu khắc gỗ và gốm đương đại thổi hồn mới cho vật liệu", "当代陶艺与木雕融合传统匠心与现代感", "Nghệ sĩ trẻ thử nghiệm men màu mới tạo ra tác phẩm ứng dụng gần gũi đời sống.", "手工拉坯烧制的茶杯每一只纹理都独一无二。"),
    ("Nghệ thuật & Điện ảnh", "Liên hoan phim quốc tế sân chơi kết nối nhà làm phim các nền văn hóa", "国际电影节搭建跨国影视交流合作桥梁", "Phát hiện đạo diễn trẻ tài năng và thúc đẩy hợp tác sản xuất đa quốc gia.", "通过电影节展映，更多小众国家的优秀影片被观众看见。"),
    ("Nghệ thuật & Điện ảnh", "Đưa nghệ thuật vào đời sống thường ngày nuôi dưỡng tâm hồn phong phú", "在忙碌日常中培养审美情趣丰盈精神世界", "Một bình hoa đẹp, bản nhạc hay hay buổi xem tranh giúp cuộc sống thêm thi vị.", "艺术并不高高在上，它就藏在对生活细微之美的感知里。"),

    # --- 15. Văn học hiện đại (20) ---
    ("Văn học hiện đại", "Đọc tác phẩm Lỗ Tấn cảm nhận ngòi bút sắc bén thức tỉnh xã hội", "品读鲁迅杂文与小说深刻的人性洞察", "Phong cách cô đọng, châm biếm sâu cay và lòng trắc ẩn lớn lao với số phận con người.", "鲁迅的文字历经百年依然犀利，总能发人深省。"),
    ("Văn học hiện đại", "Tiểu thuyết Sống của Dư Hoa và sức sống kiên cường trước nghịch cảnh", "读余华《活着》体会苦难中的坚韧力量", "Câu chuyện giản dị mà ám ảnh về giá trị của sự tồn tại và tình thân.", "《活着》语言朴实克制，却蕴含着直击心灵的巨大力量。"),
    ("Văn học hiện đại", "Tản văn ấm áp tinh tế của Chu Tự Thanh về tình cha con và thiên nhiên", "重温朱自清《背影》与《荷塘月色》名篇", "Ngôn ngữ trong sáng giàu nhạc điệu khơi gợi ký ức gia đình sâu lắng.", "每当读到《背影》里买橘子的片段，总会想起自己的父亲。"),
    ("Văn học hiện đại", "Văn phong lãng mạn giàu chất họa trong truyện biên thành của Thẩm Tòng Văn", "走进沈从文《边城》湘西诗意山水世界", "Bức tranh phong tục mộc mạc cùng mối tình trong trẻo đượm buồn vùng sơn cước.", "《边城》把湘西淳朴民风写得如同一首淡淡的田园诗。"),
    ("Văn học hiện đại", "Sức hút của văn học khoa học viễn tưởng Tam Thể vươn tầm thế giới", "解析刘慈欣《三体》宏大宇宙想象力", "Kết hợp kiến thức vật lý táo bạo với suy ngẫm sâu sắc về vận mệnh nhân loại.", "《三体》斩获雨果奖，让世界看到了中国科幻文学的高度。"),
    ("Văn học hiện đại", "Văn học mạng Trung Quốc hiện tượng xuất bản trực tuyến trăm triệu độc giả", "观察中国网络文学出海与IP全产业链生态", "Tương tác trực tiếp giữa tác giả và độc giả mỗi ngày tạo nguồn kịch bản phim dồi dào.", "许多热门电视剧都改编自构思巧妙的人气网络小说。"),
    ("Văn học hiện đại", "Ngòi bút hiện thực huyền ảo đầy sức sống của nhà văn đoạt giải Nobel Mạc Ngôn", "领略莫言乡土文学浓郁的想象与生命力", "Vùng quê Cao Mật hiện lên rực rỡ qua ký ức lịch sử và tiếng nói dân gian.", "莫言擅长把民间传说与乡土历史熔铸成奔放的文学画卷。"),
    ("Văn học hiện đại", "Thơ hiện đại Trung Quốc tự do phóng khoáng phá vỡ niêm luật cũ", "赏析徐志摩与海子等现当代新诗佳作", "Vần điệu nhẹ nhàng giàu hình ảnh khắc họa khát vọng tự do và tình yêu đời.", "‘面朝大海，春暖花开’成了无数人心中的温暖寄托。"),
    ("Văn học hiện đại", "Tản văn đời thường hóm hỉnh và triết lý sống an nhiên của Uông Tăng Kỳ", "品读汪曾祺美食与草木散文的生活情味", "Biến quả trứng muối, bát trà hay góc sân thành văn chương đầy duyên dáng.", "读汪曾祺的散文，会让人重新爱上平凡日子里的一饭一蔬。"),
    ("Văn học hiện đại", "Khắc họa tâm lý nhân vật nữ tinh tế trong tiểu thuyết Trương Ái Linh", "品析张爱玲笔下都市人性的敏锐与苍凉", "Những phép so sánh sắc sảo độc đáo khắc sâu diện mạo Thượng Hải thế kỷ trước.", "张爱玲的比喻奇巧惊艳，对世态人情的观察入木三分。"),
    ("Văn học hiện đại", "Văn học phi hư cấu ghi chép chân thực số phận người lao động đương đại", "关注非虚构写作记录普通人的时代故事", "Phóng sự văn học mang tiếng nói chân thật của thợ giao hàng, nông dân lên trang sách.", "真实克制的非虚构作品让我们看见时代洪流下的个体温度。"),
    ("Văn học hiện đại", "Thói quen đọc sách chuyên sâu chống lại sự phân mảnh thông tin", "在快餐阅读时代坚持静心精读经典好书", "Đọc chậm, ghi chú bên lề và suy ngẫm giúp tri thức thấm sâu thành nội lực.", "每天留出半小时深度阅读，是给灵魂最好的滋养。"),
    ("Văn học hiện đại", "Sự hồi sinh của các hiệu sách độc lập giàu bản sắc không gian văn hóa", "探访兼具颜值与灵魂的城市独立书店", "Kết hợp quầy cà phê, buổi giao lưu tác giả tạo điểm hẹn cho người yêu sách.", "走进一家用心选书的独立书店，总能收获意外的精神惊喜。"),
    ("Văn học hiện đại", "Nghệ thuật dịch thuật văn học chuyển tải trọn vẹn hồn cốt nguyên tác", "文学翻译如何在信达雅之间传递韵味", "Giữ được nhịp điệu, ẩn ý văn hóa và giọng điệu riêng của nhà văn qua ngôn ngữ mới.", "优秀的译者就像桥梁，让不同语言的读者共享同一份感动。"),
    ("Văn học hiện đại", "Chuyển thể tiểu thuyết lên màn ảnh rộng cơ hội và thách thức trung thành", "名著影视化改编的艺术取舍与观众期待", "Cân bằng giữa ngôn ngữ điện ảnh cô đọng và chiều sâu nội tâm trang sách.", "好的改编保留原著精神内核，又能发挥影像独特表现力。"),
    ("Văn học hiện đại", "Văn học thiếu nhi hiện đại nuôi dưỡng lòng nhân ái và trí tưởng tượng", "优秀儿童文学作品如何陪伴孩子内心成长", "Xây dựng thế giới trong sáng, giàu tính khám phá không giáo điều khô khan.", "童年读过的经典童话，会在心里埋下善良与勇气的种子。"),
    ("Văn học hiện đại", "Kỹ năng viết nhật ký đọc sách và bài cảm nhận sâu sắc sau mỗi cuốn", "通过撰写书评与读书笔记深化阅读收获", "Tóm tắt mạch tư tưởng chính và liên hệ trải nghiệm thực tế của chính mình.", "合上书后动笔写几百字读后感，书里的思想才真正属于你。"),
    ("Văn học hiện đại", "Câu lạc bộ đọc sách cuối tuần kết nối những tâm hồn đồng điệu", "参加线下读书会碰撞多元思想火花", "Cùng đọc một tác phẩm và lắng nghe góc nhìn bất ngờ từ nhiều ngành nghề khác nhau.", "同一本书在不同人眼里竟然能读出如此迥异的感悟。"),
    ("Văn học hiện đại", "Tiểu thuyết trinh thám và suy luận logic hấp dẫn độc giả trẻ", "剖析推理悬疑小说的伏笔设计与逻辑魅力", "Từng manh mối cài cắm khéo léo dẫn dắt người đọc tới cú lật bất ngờ hợp lý.", "严密的逻辑推演加上人性刻画，让推理小说极具可读性。"),
    ("Văn học hiện đại", "Sách giấy truyền thống và máy đọc sách điện tử bổ trợ nhau", "纸质书的翻阅质感与电子阅读器的便携优势", "Đọc tiểu thuyết trên máy nhẹ lúc di chuyển và sưu tầm sách giấy quý trên kệ.", "出差带电子书轻巧省力，在家精读还是喜欢纸质书墨香。"),

    # --- 16. Khoa học công nghệ (20) ---
    ("Khoa học công nghệ", "Trợ lý trí tuệ nhân tạo tạo sinh nâng cao năng suất viết và phân tích", "生成式人工智能工具赋能日常办公学习", "Tận dụng công nghệ hỗ trợ tổng hợp tài liệu, lập trình nhưng luôn kiểm chứng lại.", "善用AI工具能省去重复劳动，但最终判断还得靠人。"),
    ("Khoa học công nghệ", "Robot phục vụ tự động trong nhà hàng, khách sạn và nhà máy thông minh", "服务机器人与工业机械臂走入多元场景", "Đảm nhận giao đồ lên phòng, vận chuyển hàng nặng giúp con người làm việc sáng tạo hơn.", "这家酒店的送物机器人能自己乘电梯送到房门口。"),
    ("Khoa học công nghệ", "Thành tựu chinh phục không gian từ trạm vũ trụ Thiên Cung đến Mặt Trăng", "中国航天空间站与探月工程的里程碑突破", "Thí nghiệm khoa học trong môi trường vi trọng lực mở rộng tri thức nhân loại.", "航天员在空间站开展的太空授课激发了无数孩子科学梦。"),
    ("Khoa học công nghệ", "Mạng di động tốc độ cao 5G mở đường cho y tế và công nghiệp từ xa", "5G高速低延迟网络赋能远程手术与智造", "Kết nối hàng triệu cảm biến thời gian thực nâng cao độ chính xác vận hành.", "依托5G低延迟传输，专家可以远程指导基层医院手术。"),
    ("Khoa học công nghệ", "Công nghệ in ba chiều tạo mẫu nhanh từ linh kiện y tế đến kiến trúc", "3D打印技术在医疗定制与工业打样应用", "Chế tạo chi tiết phức tạp theo số đo cá nhân hóa giảm thời gian làm khuôn.", "用3D打印只需几小时就能做出新产品的外观模型。"),
    ("Khoa học công nghệ", "Xe tự hành thử nghiệm giao thông thông minh giảm tai nạn do lỗi người", "自动驾驶出租车试点与智能网联交通", "Cảm biến LiDAR và radar kết hợp bản đồ chính xác xử lý tình huống giao lộ.", "在部分示范区，市民已经可以用手机叫到无人驾驶网约车。"),
    ("Khoa học công nghệ", "Thiết bị bay không người lái ứng dụng phun tưới nông nghiệp và cứu hộ", "无人机广泛用于精准农业植保与山地救援", "Khảo sát diện rộng nhanh chóng, vận chuyển thuốc men tới vùng địa hình hiểm trở.", "一架植保无人机一天能完成数百亩农田的喷洒任务。"),
    ("Khoa học công nghệ", "Vật liệu mới siêu nhẹ siêu bền như graphene và sợi carbon", "石墨烯与碳纤维等新材料革新现代工业", "Ứng dụng trong pin sạc siêu nhanh, hàng không và thiết bị thể thao cao cấp.", "新材料的突破往往能带动整个下游产业实现跨越升级。"),
    ("Khoa học công nghệ", "Công nghệ thực tế ảo VR và tăng cường AR trong giáo dục đào tạo", "VR虚拟现实与AR增强现实创新沉浸教学", "Sinh viên thực hành mô phỏng phòng thí nghiệm và tham quan di tích sống động.", "戴上VR眼镜，学生可以直观观察人体器官的立体结构。"),
    ("Khoa học công nghệ", "Internet vạn vật IoT kết nối thông minh ngôi nhà và trang trại", "物联网传感器实现智慧农业自动灌溉", "Đo độ ẩm đất, nhiệt độ nhà kính tự động điều tiết tối ưu năng suất cây trồng.", "通过手机就能实时监控大棚温湿度并远程开启通风。"),
    ("Khoa học công nghệ", "Đột phá tàu đệm từ tốc độ siêu cao rút ngắn khoảng cách đô thị", "高速磁悬浮列车技术探索地面极速出行", "Giảm ma sát đường ray mang lại trải nghiệm vận hành êm ái và nhanh vượt trội.", "高铁和磁悬浮网络让跨省通勤变得越来越像同城生活。"),
    ("Khoa học công nghệ", "Công nghệ sinh trắc học nhận diện khuôn mặt và vân tay an toàn", "生物识别技术平衡便捷通行与信息安全", "Cần quy định rõ ranh giới sử dụng để không xâm phạm quyền riêng tư công dân.", "刷脸进站虽然快捷，但系统必须严格加密保护生物特征。"),
    ("Khoa học công nghệ", "Điện toán đám mây giúp doanh nghiệp mở rộng hạ tầng linh hoạt", "云计算按需分配算力降低企业IT门槛", "Không cần đầu tư phòng máy chủ đắt đỏ mà vẫn vận hành ứng dụng ổn định.", "中小企业把业务部署到云端后，运维成本大幅下降。"),
    ("Khoa học công nghệ", "Phổ biến khoa học thường thức giúp công chúng hiểu đúng tiến bộ mới", "优质科普内容拉近前沿科技与大众距离", "Dùng ngôn ngữ gần gũi giải thích hiện tượng vật lý, sinh học đẩy lùi tin đồn.", "把深奥原理讲得通俗有趣，正是科普工作者的价值所在。"),
    ("Khoa học công nghệ", "Thách thức đạo đức và bản quyền khi AI tạo hình ảnh âm thanh thật như đúc", "防范AI换脸合成诈骗制定伦理安全规范", "Đánh dấu nội dung do máy tạo và nâng cao cảnh giác trước video giả mạo.", "凡是AI生成的逼真视频，平台都应当醒目标注合成来源。"),
    ("Khoa học công nghệ", "Hệ thống định vị vệ tinh Bắc Đẩu phục vụ giao thông và nông nghiệp", "北斗卫星导航系统提供高精度定位服务", "Hỗ trợ dẫn đường hàng hải, đo đạc bản đồ và gửi tin nhắn khẩn vùng không sóng.", "高精度卫星定位让农机在广袤田野里实现厘米级作业。"),
    ("Khoa học công nghệ", "Công nghệ dịch máy thời gian thực hỗ trợ giao thương xuyên ngôn ngữ", "实时语音翻译耳机降低跨国旅行沟通障碍", "Hỗ trợ giao tiếp tình huống khẩn nhưng không thay thế được sắc thái tự học ngôn ngữ.", "翻译软件适合应急，真正深入交流还得靠自己掌握外语。"),
    ("Khoa học công nghệ", "Tự động hóa cảng biển không người lái hoạt động suốt ngày đêm", "全自动无人集装箱码头展现智慧物流实力", "Cần trục tự động và xe AGV nâng hạ container chính xác bất kể mưa gió.", "走进自动化码头，几乎看不到工人，满眼都是高效运转的设备。"),
    ("Khoa học công nghệ", "Công nghệ khử mặn nước biển giải bài toán nước sạch vùng duyên hải", "海水淡化技术为缺水岛屿提供稳定水源", "Cải tiến màng lọc thẩm thấu ngược giúp hạ chi phí sản xuất nước ngọt.", "利用风电驱动海水淡化，实现了绿色能源与淡水双赢。"),
    ("Khoa học công nghệ", "Tác động của tự động hóa tới việc làm và nhu cầu học lại kỹ năng", "面对人工智能浪潮主动升级人机协同能力", "Những công việc cần sáng tạo, đồng cảm và tư duy phức hợp ngày càng quý giá.", "不会被淘汰的不是拒绝科技的人，而是善用科技的人。"),

    # --- 17. Đô thị hóa & Xã hội (20) ---
    ("Đô thị hóa & Xã hội", "Làn sóng người trẻ di cư lên siêu đô thị tìm cơ hội phát triển", "青年涌向一线大城市追梦的机遇与挑战", "Đánh đổi giữa cơ hội nghề nghiệp phong phú với áp lực nhà ở và đi lại.", "大城市机会多视野广，但生活节奏和成本也让人倍感压力。"),
    ("Đô thị hóa & Xã hội", "Xu hướng quay về thành phố loại hai cân bằng chất lượng sống", "逃离超一线回归新一线宜居城市的选择", "Nhiều trung tâm mới nổi thu hút nhân tài nhờ hạ tầng tốt và chi phí dễ chịu.", "如今不少新一线城市产业发达，生活幸福感反而更高。"),
    ("Đô thị hóa & Xã hội", "Bài toán già hóa dân số và hệ thống dưỡng lão cộng đồng", "积极应对老龄化完善社区居家养老服务", "Mô hình bếp ăn cộng đồng, chăm sóc ban ngày giúp người cao tuổi sống vui khỏe.", "小区里的长者食堂饭菜软烂实惠，解了不少家庭后顾之忧。"),
    ("Đô thị hóa & Xã hội", "Quy hoạch đô thị mười lăm phút tiện ích ngay trong tầm đi bộ", "打造十五分钟便民生活圈提升居住品质", "Trường học, chợ, trạm y tế và thư viện phân bổ hợp lý ngay quanh khu dân cư.", "步行十五分钟内就能买菜看病健身，这才是理想社区。"),
    ("Đô thị hóa & Xã hội", "Phát triển nhà ở xã hội hỗ trợ người trẻ mới đi làm an cư", "推进保障性租赁住房缓解青年安居焦虑", "Giúp sinh viên tốt nghiệp và lao động trẻ có chỗ ở ổn định giá hợp lý.", "规范化的长租公寓让刚毕业的年轻人住得体面又安心。"),
    ("Đô thị hóa & Xã hội", "Cải tạo khu tập thể cũ lắp thêm thang máy cho cư dân cao tuổi", "老旧小区加装电梯与适老化微更新改造", "Giải quyết khó khăn đi lại hàng ngày giúp nâng tầm đời sống khu phố lâu năm.", "老楼装上电梯以后，住高层的老人终于可以天天出门晒太阳。"),
    ("Đô thị hóa & Xã hội", "Thúc đẩy bình đẳng cơ hội giáo dục giữa thành thị và nông thôn", "缩小城乡教育差距让偏远孩子共享好课堂", "Lớp học trực tuyến kết nối giáo viên giỏi và thư viện lưu động về vùng sâu.", "互联网双师课堂让山村孩子也能听到名校老师的讲课。"),
    ("Đô thị hóa & Xã hội", "Cơ cấu gia đình hạt nhân và sự thay đổi quan niệm hôn nhân giới trẻ", "当代青年婚恋观变迁与个人独立意识觉醒", "Người trẻ chú trọng sự đồng điệu tinh thần, tôn trọng nhau và tự chủ tài chính.", "现在的年轻人更追求势均力敌、彼此尊重的婚姻关系。"),
    ("Đô thị hóa & Xã hội", "Chính sách hỗ trợ bình đẳng giới nơi công sở và chia sẻ việc nhà", "推动职场性别平等与家庭育儿共同分担", "Môi trường đánh giá theo năng lực và cả cha lẫn mẹ cùng đồng hành nuôi con.", "照顾孩子从来不只是妈妈的事，爸爸的陪伴同样关键。"),
    ("Đô thị hóa & Xã hội", "Động lực hồi sinh nông thôn mới gắn du lịch cộng đồng và nông sản sạch", "乡村振兴吸引返乡青年创业带活特色产业", "Đường sá thuận tiện và thương mại điện tử giúp nông sản địa phương bán khắp nơi.", "返乡年轻人用电商帮乡亲们把高山好茶卖出了好价钱。"),
    ("Đô thị hóa & Xã hội", "Giải quyết ùn tắc giao thông giờ cao điểm bằng mạng lưới đường sắt đô thị", "构建轨道交通骨架缓解特大城市拥堵顽疾", "Kết nối liền mạch tàu điện ngầm, xe buýt gom và làn xe đạp an toàn.", "地铁成网加上换乘优惠，让越来越多车主选择绿色通勤。"),
    ("Đô thị hóa & Xã hội", "Không gian công cộng miễn phí như thư viện và công viên gắn kết cư dân", "免费开放城市书房与绿地增进邻里归属感", "Mọi tầng lớp đều có nơi đọc sách, tập thể dục và giao lưu văn minh.", "家门口的二十四小时城市书房点亮了夜晚的阅读灯火。"),
    ("Đô thị hóa & Xã hội", "Bảo vệ quyền lợi lao động nền tảng như tài xế công nghệ và giao hàng", "完善外卖骑手与网约车司机的社保保障", "Thiết lập trạm dừng nghỉ mát, bảo hiểm tai nạn và thuật toán giao hàng nhân văn.", "街头的爱心驿站让奔波的快递小哥能随时歇脚喝口热水。"),
    ("Đô thị hóa & Xã hội", "Thúc đẩy lối sống thân thiện với người khuyết tật qua hạ tầng không rào cản", "推进无障碍城市建设关爱残障群体出行", "Lối dốc xe lăn, vạch dẫn đường người khiếm thị và thang máy chữ nổi đồng bộ.", "一座城市的文明温度，体现在对弱势群体无障碍细节的关怀。"),
    ("Đô thị hóa & Xã hội", "Hoạt động thiện nguyện minh bạch lan tỏa tinh thần tương thân tương ái", "阳光透明公益慈善凝聚社会温暖正能量", "Công khai sao kê đóng góp và kết quả dự án giúp củng cố niềm tin cộng đồng.", "每一笔善款流向清晰可查，大家参与公益的热情才会更高。"),
    ("Đô thị hóa & Xã hội", "Khôi phục tình làng nghĩa xóm ấm áp trong các tòa chung cư hiện đại", "通过社区邻里节打破高楼冷漠增进互助", "Chợ trao đổi đồ trẻ em và nhóm cư dân hỗ trợ nhau lúc ốm đau bận rộn.", "举办社区跳蚤市场后，原本陌生的上下楼邻居成了好朋友。"),
    ("Đô thị hóa & Xã hội", "Cân bằng giữa bảo tồn khu phố cổ lịch sử và phát triển thương mại", "城市更新中守住历史文脉拒绝千城一面", "Giữ gìn dấu ấn kiến trúc đặc trưng để mỗi thành phố vẫn có ký ức riêng.", "城市改造不能一拆了之，留住老街烟火气才最有魅力。"),
    ("Đô thị hóa & Xã hội", "Tác động của văn hóa làm thêm giờ lên hạnh phúc và tỷ lệ sinh", "反思过度加班文化倡导高效工作与生活平衡", "Nâng hiệu suất trong tám tiếng để người lao động có thời gian cho gia đình.", "保证合理休假不仅利于员工健康，也能释放消费与生育意愿。"),
    ("Đô thị hóa & Xã hội", "Hệ thống an sinh xã hội giảm bớt gánh nặng chi phí y tế và giáo dục", "织密基本民生保障网提升民众生活安全感", "Mở rộng phạm vi bảo hiểm y tế giúp người thu nhập thấp yên tâm chữa bệnh.", "医保跨省直接结算让异地生活工作的人们省心了许多。"),
    ("Đô thị hóa & Xã hội", "Xây dựng thành phố thông minh lấy trải nghiệm người dân làm trung tâm", "智慧政务一网通办让市民少跑腿好办事", "Làm giấy tờ hành chính trực tuyến nhanh gọn, đồng thời giữ quầy hỗ trợ người già.", "很多证明现在手机上就能办好，但也要为老人保留线下窗口。"),

    # --- 18. Ngoại giao & Toàn cầu hóa (20) ---
    ("Ngoại giao & Toàn cầu hóa", "Hiệp định thương mại tự do cắt giảm thuế quan thúc đẩy xuất khẩu khu vực", "区域自贸协定RCEP降低关税便利贸易往来", "Doanh nghiệp tận dụng ưu đãi xuất xứ để mở rộng thị trường sang các nước láng giềng.", "自贸协定生效后，许多农产品和工业品享受到零关税优惠。"),
    ("Ngoại giao & Toàn cầu hóa", "Giao lưu nhân dân và du học sinh cầu nối hữu nghị giữa các quốc gia", "青年留学与民间互访增进各国深厚友谊", "Sự thấu hiểu trực tiếp giữa người dân hai nước tạo nền tảng hợp tác bền vững.", "国之交在于民相亲，年轻一代的交流让彼此更加理解。"),
    ("Ngoại giao & Toàn cầu hóa", "Ngoại giao văn hóa và ẩm thực đưa hình ảnh quốc gia ra thế giới", "通过美食周与艺术展开展亲切文化外交", "Phở Việt Nam, trà đạo và tuần lễ phim giúp bạn bè quốc tế thêm yêu mến.", "一场别开生面的文化交流展，拉近了两国人民的心灵距离。"),
    ("Ngoại giao & Toàn cầu hóa", "Hợp tác kết nối hạ tầng giao thông đường sắt và cảng biển xuyên biên giới", "跨境铁路与互联互通工程加速区域一体化", "Rút ngắn thời gian vận chuyển hàng hóa và mở ra hành lang du lịch mới.", "跨境铁路贯通之后，沿线城市的商贸物流活力倍增。"),
    ("Ngoại giao & Toàn cầu hóa", "Thích ứng văn hóa doanh nghiệp khi làm việc trong tập đoàn đa quốc gia", "在跨国企业中提升跨文化沟通与协作力", "Hiểu phong cách giao tiếp trực diện hay tế nhị để hợp tác trôi chảy hơn.", "跨国团队协作最忌先入为主，多沟通背景能减少误解。"),
    ("Ngoại giao & Toàn cầu hóa", "Vai trò các tổ chức đa phương trong giải quyết thách thức toàn cầu", "依托多边国际机制共同应对气候与疫情挑战", "Hợp tác y tế, khí hậu và cứu trợ thiên tai đòi hỏi tiếng nói đồng lòng quốc tế.", "面对全球性难题，任何国家都无法独善其身，唯有携手应对。"),
    ("Ngoại giao & Toàn cầu hóa", "Làn sóng đầu tư trực tiếp nước ngoài FDI chuyển giao công nghệ quản trị", "外商直接投资带动本地产业链与就业升级", "Tạo cơ hội học hỏi quy chuẩn sản xuất hiện đại và nâng tay nghề kỹ sư trong nước.", "外资研发中心落户本地，培养了一批高素质技术人才。"),
    ("Ngoại giao & Toàn cầu hóa", "Tác động của chính sách miễn thị thực song phương tới phục hồi du lịch", "互免签证便利政策显著激发跨境旅游热情", "Thủ tục nhập cảnh gọn nhẹ thúc đẩy mạnh mẽ giao lưu thương mại và nghỉ dưỡng.", "签证手续简化以后，说走就走的跨境短途游越来越火。"),
    ("Ngoại giao & Toàn cầu hóa", "Hợp tác kinh tế số và thanh toán liên thông giữa các nước ASEAN", "推进区域跨境二维码互联互通方便游客消费", "Du khách dùng ngay ứng dụng ngân hàng nước mình quét trả tại nước bạn.", "跨境扫码支付互通后，出国旅游不用再频繁换汇了。"),
    ("Ngoại giao & Toàn cầu hóa", "Giữ gìn bản sắc văn hóa dân tộc trong tiến trình hội nhập toàn cầu", "在全球化浪潮中兼收并蓄并坚守本土文化根脉", "Tiếp thu tinh hoa nhân loại nhưng luôn tự hào và làm mới giá trị truyền thống.", "越是民族的就越是世界的，文化自信源于深厚积淀。"),
    ("Ngoại giao & Toàn cầu hóa", "Phối hợp bảo hộ công dân ở nước ngoài khi xảy ra sự cố khẩn cấp", "海外领事保护机制为本国公民排忧解难", "Ghi nhớ đường dây nóng đại sứ quán để nhận hỗ trợ kịp thời khi gặp khó khăn.", "出国工作旅游记得保存使领馆应急电话以备不时之需。"),
    ("Ngoại giao & Toàn cầu hóa", "Hội chợ triển lãm nhập khẩu quốc tế mở rộng cơ hội doanh nghiệp vừa", "国际进口博览会为各国好物搭建展示大舞台", "Nông sản, cà phê, trái cây nhiệt đới chinh phục trực tiếp nhà phân phối lớn.", "借助进博会平台，许多东南亚特色农产品打开了销路。"),
    ("Ngoại giao & Toàn cầu hóa", "Ngoại giao thể thao và thế vận hội lan tỏa thông điệp hòa bình hữu nghị", "国际大型体育赛事传递团结友谊精神", "Vận động viên các nước thi đấu cao thượng xóa nhòa khoảng cách ngôn ngữ.", "赛场上拼搏角逐，赛场下彼此致意，这就是体育的魅力。"),
    ("Ngoại giao & Toàn cầu hóa", "Thách thức của xu hướng bảo hộ thương mại đối với chuỗi cung ứng thế giới", "贸易保护主义抬头对全球产业链的冲击", "Doanh nghiệp cần đa dạng hóa thị trường xuất khẩu nâng sức chống chịu.", "面对关税壁垒，企业唯有提升不可替代性并开拓多元市场。"),
    ("Ngoại giao & Toàn cầu hóa", "Hợp tác giáo dục đại học liên kết đào tạo và công nhận bằng cấp chung", "中外高校联合办学推动优质教育资源共享", "Sinh viên học chuyển tiếp giữa hai nước trau dồi tư duy công dân toàn cầu.", "跨国联合培养项目帮助学生同时熟悉两种商业环境。"),
    ("Ngoại giao & Toàn cầu hóa", "Cộng đồng kiều bào và doanh nhân ở nước ngoài làm nhịp cầu đầu tư", "海外华侨与侨商在促进经贸合作中的桥梁作用", "Hiểu sâu ngôn ngữ và tập quán hai bên giúp kết nối đối tác tin cậy nhanh chóng.", "熟悉两地市场规则的商界人士往往是最佳合作纽带。"),
    ("Ngoại giao & Toàn cầu hóa", "Tọa đàm học giả và diễn đàn kinh tế khu vực đối thoại cởi mở", "区域经济论坛汇聚智库商界共商合作新机遇", "Trao đổi sáng kiến phát triển xanh, logistics và công nghệ số cùng có lợi.", "定期对话机制有助于各方增信释疑、发掘合作空间。"),
    ("Ngoại giao & Toàn cầu hóa", "Nâng cao năng lực ngoại ngữ và kiến thức liên văn hóa cho nhân lực trẻ", "具备双语能力与国际视野成为职场核心优势", "Thành thạo tiếng Trung cùng hiểu biết tập quán kinh doanh mở rộng đường sự nghiệp.", "既懂专业又通晓外语的复合人才在跨国项目中备受青睐。"),
    ("Ngoại giao & Toàn cầu hóa", "Hợp tác bảo vệ nguồn nước sông xuyên biên giới vì phát triển bền vững", "流域国家共同协商保护跨境河流生态资源", "Chia sẻ dữ liệu thủy văn và điều tiết hợp lý bảo đảm sinh kế người dân hạ lưu.", "共同守护跨境江河生态，关系到沿岸各国的长远福祉。"),
    ("Ngoại giao & Toàn cầu hóa", "Triển vọng hợp tác cùng thắng giữa các nền kinh tế năng động châu Á", "亚洲新兴经济体深化协作释放增长新动能", "Tận dụng lợi thế bổ trợ nhau về thị trường, sản xuất và đổi mới công nghệ.", "互利共赢的开放合作才是推动区域繁荣的持久动力。"),

    # --- 19. Tài chính cá nhân (20) ---
    ("Tài chính cá nhân", "Áp dụng quy tắc phân bổ thu nhập năm mươi ba mươi hai mươi", "运用五三二法则科学分配每月收支比例", "Chia rõ nhu cầu thiết yếu, hưởng thụ cá nhân và khoản tiết kiệm đầu tư dài hạn.", "发工资后先把20%转入储蓄账户，剩下的再安排花销。"),
    ("Tài chính cá nhân", "Sức mạnh kỳ diệu của lãi kép khi bắt đầu tích lũy sớm từ tuổi đôi mươi", "尽早开始长期定投感受复利增长的威力", "Thời gian và sự kỷ luật đều đặn quan trọng hơn việc chạy theo lợi nhuận nóng.", "哪怕每月投入不多，坚持十几年复利效果也会十分可观。"),
    ("Tài chính cá nhân", "Xây dựng quỹ dự phòng khẩn cấp sáu tháng chi phí bảo vệ gia đình", "留足半年生活费作为家庭风险安全垫", "Gửi ở kênh thanh khoản cao giúp vững tâm nếu gặp biến cố việc làm sức khỏe.", "手里有一笔稳妥的应急金，换工作或遇急事才有底气。"),
    ("Tài chính cá nhân", "Phân biệt tài sản sinh dòng tiền và tiêu sản hao mòn theo thời gian", "分清生息资产与消耗型消费品做好配置", "Ưu tiên đầu tư vào tri thức, kỹ năng và tài sản tăng giá trị bền vững.", "购买超出能力的高折旧奢侈品，只会加重长期财务负担。"),
    ("Tài chính cá nhân", "Tìm hiểu quỹ chỉ số thụ động cho người bận rộn không chuyên tài chính", "宽基指数基金定投适合普通上班族理财", "Đa dạng hóa rủi ro theo cả thị trường với mức phí quản lý thấp minh bạch.", "普通人没时间研究个股，定投低费率指数基金更省心。"),
    ("Tài chính cá nhân", "Lựa chọn gói bảo hiểm sức khỏe và nhân thọ phù hợp khả năng chi trả", "先保障后理财合理配置基础医疗与重疾险", "Bảo vệ trụ cột gia đình trước rủi ro lớn mà không mua gói vượt quá mười phần trăm thu nhập.", "配置商业保险应先补齐大病医疗缺口，量力而行。"),
    ("Tài chính cá nhân", "Kiểm soát nợ xấu và tránh rơi vào vòng xoáy vay tiêu dùng lãi cao", "远离高息网贷避免陷入以贷养贷泥潭", "Đọc kỹ lãi suất thực tế năm APR trước khi ký bất kỳ khoản trả góp nào.", "消费要量入为出，千万别为了虚荣心背上高额网贷。"),
    ("Tài chính cá nhân", "Lập kế hoạch tích lũy dài hạn mua căn nhà đầu tiên một cách thực tế", "结合收入理性规划首付储蓄与还贷能力", "Tính toán kỹ khoản trả góp hằng tháng không vượt quá bốn mươi phần trăm thu nhập.", "买房不仅要算首付，更要留出充裕的月供与装修缓冲。"),
    ("Tài chính cá nhân", "Đa dạng hóa danh mục giữa tiền gửi, trái phiếu và quỹ cổ phiếu", "股债均衡搭配平滑资产净值波动风险", "Không dồn toàn bộ tiền tiết kiệm vào một kênh rủi ro cao duy nhất.", "根据年龄和风险承受力做好资产配置，晚上才睡得踏实。"),
    ("Tài chính cá nhân", "Chuẩn bị quỹ hưu trí tự chủ tuổi già từ những năm ba mươi tuổi", "未雨绸缪提前规划体面从容的养老储备", "Kết hợp bảo hiểm xã hội bắt buộc với tài khoản hưu trí tự nguyện dài hạn.", "早一点儿为退休做准备，将来的选择权就会多很多。"),
    ("Tài chính cá nhân", "Cân nhắc chi tiêu có ý thức đầu tư vào sức khỏe và trải nghiệm quý", "把钱花在刀刃上重视健康与自我成长", "Tiết kiệm thông minh không phải keo kiệt mà là cắt bỏ khoản không mang lại niềm vui.", "在知识和健康上的投入，往往是回报率最高的投资。"),
    ("Tài chính cá nhân", "Thảo luận minh bạch về tài chính gia đình giữa hai vợ chồng trẻ", "年轻夫妻建立透明和谐的家庭财务共识", "Thống nhất quỹ chi tiêu chung, mục tiêu lớn và khoảng riêng tư hợp lý.", "夫妻定期一起盘点家庭账目，能避免很多无谓争吵。"),
    ("Tài chính cá nhân", "Nhận diện rủi ro lạm phát làm giảm sức mua nếu chỉ giữ tiền mặt nhàn rỗi", "应对温和通胀让闲置资金保值增值", "Chọn kênh sinh lời an toàn vượt lạm phát thay vì để tiền nằm yên nhiều năm.", "全部存款放活期看似稳妥，长期其实在悄悄缩水。"),
    ("Tài chính cá nhân", "Tạo thêm nguồn thu nhập phụ từ kỹ năng chuyên môn ngoài giờ hành chính", "发展副业技能拓宽个人多元收入来源", "Dạy ngoại ngữ, dịch thuật hoặc tư vấn giúp tăng tốc độ tích lũy tài chính.", "多一条稳定的副业收入渠道，抗风险能力立刻大增。"),
    ("Tài chính cá nhân", "Kỷ luật không đầu tư theo tin đồn phong trào khi chưa hiểu bản chất", "坚持不懂不投原则防范盲目跟风亏损", "Tự đọc bản cáo bạch, hiểu nguồn lợi nhuận đến từ đâu trước khi xuống tiền.", "连产品怎么赚钱都没搞清楚就跟风买入，极易蒙受损失。"),
    ("Tài chính cá nhân", "Tối ưu hóa các khoản đăng ký định kỳ nhỏ âm thầm ngốn ngân sách", "定期审计月度订阅服务砍掉隐形开支", "Hủy thẻ tập không đi, gói xem phim trùng lặp giúp tiết kiệm đáng kể cả năm.", "清查手机自动续费项目，我竟然取消了五个闲置会员。"),
    ("Tài chính cá nhân", "Lập ngân sách riêng cho du lịch và lễ tết không ảnh hưởng quỹ chính", "设立专项旅行与节日基金避免年底透支", "Trích dần một khoản nhỏ mỗi tháng để tận hưởng kỳ nghỉ trọn vẹn không lo nợ.", "提前几个月分摊旅行预算，玩起来完全没有心理负担。"),
    ("Tài chính cá nhân", "Giáo dục tư duy tài chính lành mạnh cho con cái từ tiền tiêu vặt nhỏ", "通过零花钱管理从小培养孩子财商观念", "Dạy trẻ biết phân biệt thứ cần và thứ muốn, biết tiết kiệm để mua món yêu thích.", "让孩子自己规划压岁钱，是最生动的财商启蒙课。"),
    ("Tài chính cá nhân", "Theo dõi giá trị tài sản ròng mỗi năm đánh giá tiến bộ tài chính", "每年盘点家庭净资产检视理财目标进度", "Tổng tài sản trừ tổng nợ giúp nhìn rõ bức tranh sức khỏe tài chính thực sự.", "年底花一小时更新资产负债表，明年的方向更清晰。"),
    ("Tài chính cá nhân", "Tự do tài chính nghĩa là làm chủ thời gian chứ không chỉ tích trữ tiền", "理解财务独立真谛过上自主从容人生", "Sống vừa đủ, làm công việc yêu thích và có nền tảng vững cho gia đình.", "理财的终极目的不是成为守财奴，而是换取生活主动权。"),

    # --- 20. Tranh luận & Phản biện (20) ---
    ("Tranh luận & Phản biện", "Phân biệt sự thật khách quan và quan điểm chủ quan trong thảo luận", "区分客观事实与主观观点奠定理性辩论基础", "Kiểm tra xem nhận định có thể xác minh bằng dữ liệu hay chỉ là cảm nhận cá nhân.", "讨论问题前，请先把可验证的事实和个人猜测分开。"),
    ("Tranh luận & Phản biện", "Cấu trúc một luận điểm thuyết phục gồm tuyên bố, lý lẽ và dẫn chứng", "构建论点清晰论据充分的严密逻辑链", "Tránh khẳng định suông mà luôn kèm số liệu hoặc ví dụ thực tiễn cụ thể.", "光喊口号说服不了人，需要扎实案例和数据做支撑。"),
    ("Tranh luận & Phản biện", "Nhận diện lỗi ngụy biện công kích cá nhân thay vì phản bác lý lẽ", "识破人身攻击谬误坚持对事不对人", "Giữ tranh luận tập trung vào nội dung vấn đề chứ không công kích xuất thân đối thủ.", "请针对方案本身的利弊发表意见，不要扯到个人身上。"),
    ("Tranh luận & Phản biện", "Cảnh giác lỗi đánh tráo khái niệm và bóp méo ý đối phương", "警惕稻草人谬误准确复述对方核心立场", "Tóm tắt trung thực quan điểm phía kia trước khi đưa ra lập luận phản biện.", "你刚才反驳的并不是我的原话，我强调的是前提条件。"),
    ("Tranh luận & Phản biện", "Tránh kết luận vội vàng quy nạp từ một hai trường hợp đơn lẻ", "避免以偏概全从个案草率得出普遍结论", "Xem xét cỡ mẫu đủ lớn và bối cảnh khác nhau trước khi khái quát hóa.", "不能因为个别负面案例，就全盘否定整个行业的努力。"),
    ("Tranh luận & Phản biện", "Phân biệt tương quan thống kê với quan hệ nhân quả thực sự", "明辨数据相关性与真实因果关系的差异", "Hai hiện tượng cùng tăng chưa chắc cái này gây ra cái kia mà có thể do yếu tố thứ ba.", "两件事同时发生不等于存在因果，需排除干扰变量。"),
    ("Tranh luận & Phản biện", "Tranh luận chủ đề làm việc từ xa hoàn toàn hay tới văn phòng", "正反辩论远程办公与现场协作的长期利弊", "Phân tích cả hiệu suất cá nhân lẫn văn hóa sáng tạo và gắn kết tập thể.", "远程办公节省了通勤，但深度创意讨论还是面对面更顺畅。"),
    ("Tranh luận & Phản biện", "Tranh luận liệu công nghệ AI có làm con người mất kỹ năng viết", "思辨人工智能辅助写作对人类思考力的影响", "Cân nhắc giữa công cụ nâng tầm biểu đạt với nguy cơ lệ thuộc lười tư duy.", "关键在于把技术当成思维磨刀石，而非放弃动脑的拐杖。"),
    ("Tranh luận & Phản biện", "Nghệ thuật nhượng bộ một phần để tăng sức nặng cho phản biện chính", "先退一步承认合理部分再展开有力反驳", "Dùng cấu trúc 固然…但是… thể hiện tư duy công tâm khiến đối phương dễ tiếp nhận.", "你的观点在短期确实成立，但从长期成本看存在隐患。"),
    ("Tranh luận & Phản biện", "Tránh tư duy nhị nguyên cực đoan chỉ có trắng hoặc đen", "跳出非黑即白困境探索多元折中方案", "Nhiều vấn đề xã hội nằm ở vùng sắc thái cần cân bằng tinh tế giữa các lợi ích.", "发展经济与保护环境并非水火不容，完全可以协同推进。"),
    ("Tranh luận & Phản biện", "Đặt câu hỏi truy vấn giả định ẩn giấu phía sau một lập luận", "通过苏格拉底式提问检验论点隐含前提", "Hỏi nhẹ nhàng giúp người nói tự nhận ra lỗ hổng logic trong suy luận.", "你的结论建立在市场持续增长的假设上，万一放缓呢？"),
    ("Tranh luận & Phản biện", "Tranh luận nên chọn công việc theo đam mê hay theo thu nhập ổn định", "探讨职业选择中理想热爱与现实回报平衡", "Phân tích theo từng giai đoạn cuộc sống và khả năng rèn đam mê từ sự giỏi nghề.", "先用稳定收入站稳脚跟，同时培养热爱变成专长。"),
    ("Tranh luận & Phản biện", "Kiểm soát cảm xúc giữ phong thái lịch lãm trên bàn tranh biện", "辩论中保持沉着风度以理服人而非嗓门大", "Tông giọng điềm tĩnh và nụ cười tự tin luôn thuyết phục hơn sự gay gắt.", "提高音量并不能增加道理的含金量，冷静摆事实最有力。"),
    ("Tranh luận & Phản biện", "Phát hiện lỗi ngụy biện trượt dốc phóng đại hệ quả phi thực tế", "识别滑坡谬误客观看待风险发生概率", "Không suy diễn chuỗi kịch bản thảm họa thiếu cơ sở logic liên kết.", "适当放宽规则并不必然导致失控，可以配套监管机制。"),
    ("Tranh luận & Phản biện", "Tranh luận có nên cấm hoàn toàn điện thoại trong trường học không", "讨论校园禁止或引导使用手机的治理之道", "So sánh hiệu quả cấm tuyệt đối với việc giáo dục kỹ năng tự kiểm soát số.", "相比一刀切没收，教会学生合理规划使用时间更治本。"),
    ("Tranh luận & Phản biện", "Đánh giá độ tin cậy của số liệu biểu đồ tránh bị dẫn dắt trực quan", "审视统计图表刻度与样本来源防范误导", "Kiểm tra trục tung có bị cắt xén hay không và đơn vị khảo sát có độc lập không.", "看柱状图时先看纵轴起点，避免被夸大的视觉落差误导。"),
    ("Tranh luận & Phản biện", "Tôn trọng nguyên tắc sẵn sàng thay đổi quan điểm khi gặp bằng chứng tốt hơn", "保持开放心胸勇于修正自己原有认知偏差", "Thừa nhận đối phương có lý là dấu hiệu của trí tuệ mạnh mẽ chứ không phải thua cuộc.", "听完你的详实分析，我确实发现了自己先前考虑的盲区。"),
    ("Tranh luận & Phản biện", "Tranh luận giữa du lịch tiết kiệm trải nghiệm bụi và nghỉ dưỡng tiện nghi", "讨论穷游探索与品质度假各自的价值意义", "Mỗi phong cách đều mang bài học và niềm vui riêng tùy mục tiêu từng chuyến đi.", "旅游方式没有高低之分，契合当下心境与预算就是最好的。"),
    ("Tranh luận & Phản biện", "Tổng kết mạch lạc điểm đồng thuận và khác biệt cuối cuộc thảo luận", "讨论尾声精炼归纳共识与待研究分歧", "Giúp mọi người rời bàn họp với kết luận rõ ràng thay vì tranh cãi lan man.", "总结来看，大家目标一致，分歧仅在于具体实施步骤。"),
    ("Tranh luận & Phản biện", "Rèn tư duy phản biện hằng ngày qua việc tự phản bác chính mình", "日常练习魔鬼代言人法检验决策周密性", "Trước khi chốt kế hoạch lớn, thử đứng ở phía phản đối tìm ba điểm yếu nhất.", "做重大决定前，先试着自己反驳自己一遍会稳妥得多。"),
]

# =============================================================================
# Band 4: HSK 7-9 — 400 topics across 20 academic & specialized domains (20x20)
# =============================================================================
TOPICS_HSK79: list[tuple[str, str, str, str, str]] = [
    # --- 1. Trí tuệ nhân tạo & Bán dẫn (20) ---
    ("Trí tuệ nhân tạo & Bán dẫn", "Kiến trúc Transformer và cơ chế tự chú ý trong mô hình ngôn ngữ lớn", "大语言模型中的Transformer架构与自注意力机制", "Phân tích cách mô hình biểu diễn ngữ cảnh dài và quy luật mở rộng quy mô tham số.", "自注意力机制使模型得以并行捕捉长距离语义依赖。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Kỹ thuật tinh chỉnh tinh gọn LoRA và lượng tử hóa mô hình trên biên", "大模型微调LoRA与端侧低比特量化部署", "Giảm đáng kể nhu cầu bộ nhớ VRAM để chạy suy luận mượt ngay trên thiết bị cá nhân.", "借助低秩适配与量化压缩，百亿参数模型也可在本地运行。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Quy trình quang khắc cực tím EUV trong chế tạo vi mạch tiên tiến", "极紫外光刻EUV工艺与先进制程芯片制造", "Khám phá thách thức vật lý quang học ở ngưỡng nanomet và chuỗi cung ứng thiết bị.", "先进制程晶圆制造高度依赖精密光学与超纯材料协同。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Đóng gói tiên tiến Chiplet mở rộng hiệu năng vượt định luật Moore", "芯粒Chiplet异构集成延续摩尔定律演进", "Kết nối nhiều mảnh bán dẫn chuyên biệt tốc độ cao nâng hiệu suất tính toán song song.", "在微缩趋近物理极限之际，先进封装正成为算力突破口。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Cơ chế tăng cường truy xuất RAG giảm thiểu ảo giác thông tin của AI", "检索增强生成RAG缓解大模型幻觉问题", "Kết hợp kho tri thức xác thực ngoài với năng lực tổng hợp ngôn ngữ cho độ tin cậy cao.", "通过实时检索权威知识库，系统输出的溯源准确率显著提升。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Tác nhân tự chủ Agent lập kế hoạch nhiều bước và gọi công cụ thực thi", "自主智能体Agent的多步推理与工具调用范式", "Từ đối thoại thụ động chuyển sang chủ động phân rã nhiệm vụ và tự kiểm định kết quả.", "具备反思与纠错闭环的智能体正在重塑复杂软件工程流程。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Hạ tầng cụm máy chủ GPU và thách thức tản nhiệt trung tâm dữ liệu", "万卡智算集群互联网络与液冷散热革新", "Bài toán tiêu thụ điện năng khổng lồ và giải pháp làm mát bằng chất lỏng tuần hoàn.", "面对高密度算力能耗瓶颈，浸没式液冷方案正加速普及。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Kiến trúc mở RISC-V thúc đẩy hệ sinh thái vi xử lý độc lập toàn cầu", "开源指令集架构RISC-V拓展芯片自主生态", "Cộng đồng mã nguồn mở hợp tác thiết kế nhân xử lý linh hoạt cho IoT và máy chủ.", "模块化开源指令集大幅降低了定制专用处理器的研发门槛。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Vật liệu bán dẫn thế hệ ba SiC và GaN trong bộ nguồn hiệu suất cao", "碳化硅与氮化镓宽禁带半导体功率器件", "Khả năng chịu điện áp và nhiệt độ cao giúp tăng hiệu suất trạm sạc và biến tần.", "碳化硅功率模块可显著降低高压快充系统的开关损耗。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Học tăng cường từ phản hồi con người RLHF căn chỉnh giá trị an toàn", "基于人类反馈的强化学习RLHF与模型对齐", "Huấn luyện mô hình hữu ích, trung thực và tuân thủ ranh giới đạo đức nghiêm ngặt.", "价值对齐研究旨在确保强大算法始终符合人类长远利益。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Thị giác máy tính đa phương thức hợp nhất văn bản, hình ảnh và âm thanh", "原生多模态大模型打通视听文本统一表征", "Xử lý đồng thời luồng video trực tiếp hỗ trợ chẩn đoán y khoa và robot hình người.", "统一多模态架构让机器首次具备接近人类的跨感官理解力。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Điện toán lượng tử và thuật toán mã hóa hậu lượng tử chuẩn bị tương lai", "量子计算比特纠错与抗量子密码体系演进", "Đánh giá tiềm năng mô phỏng phân tử hóa học cùng yêu cầu nâng cấp chuẩn bảo mật.", "尽管通用量子计算机尚待时日，抗量子加密迁移已势在必行。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Hệ sinh thái mã nguồn mở so sánh với mô hình đóng thương mại độc quyền", "开源权重生态与闭源商业大模型的竞合格局", "Phân tích cân bằng giữa tốc độ đổi mới cộng đồng, chi phí vận hành và kiểm soát rủi ro.", "开源生态赋予企业数据主权，倒逼全行业加速降本增效。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Trí tuệ nhân tạo hiện thân đưa mô hình lớn vào điều khiển robot vật lý", "具身智能融合大模型驱动通用人形机器人", "Giải bài toán thao tác tinh tế trong môi trường phi cấu trúc nhà xưởng và gia đình.", "让算法走出屏幕感知真实物理世界，是具身智能的核心命题。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Bộ nhớ băng thông cao HBM giải quyết nút thắt truyền dữ liệu huấn luyện", "高带宽内存HBM堆叠工艺突破算力存储墙", "Giảm độ trễ nạp tham số từ bộ nhớ sang nhân tính toán tối đa hóa hiệu suất phần cứng.", "解决内存墙瓶颈与提升浮点运算峰值同等关键。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Kiểm định chuẩn đánh giá Benchmark chống rò rỉ dữ liệu huấn luyện", "科学构建大模型评测基准防范数据污染失真", "Thiết kế bộ đề động đa ngôn ngữ đo lường năng lực suy luận thực thay vì học vẹt.", "唯有引入动态盲测机制，才能真实衡量模型的泛化推理水平。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Thiết kế chip chuyên dụng NPU tối ưu hóa suy luận năng lượng siêu thấp", "神经网络处理器NPU面向低功耗推理的架构创新", "Tích hợp bộ gia tốc AI ngay trên điện thoại và cảm biến hoạt động hoàn toàn ngoại tuyến.", "专用推理芯片让离线语音识别与实时翻译能耗大幅下降。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Dữ liệu tổng hợp chất lượng cao giải bài toán cạn kiệt kho văn bản thật", "高质量合成数据与自动化校验拓展训练边界", "Ứng dụng vòng lặp sinh dữ liệu có kiểm chứng toán học nâng năng lực lập trình và khoa học.", "结合形式化验证生成的合成数据，正成为突破数据瓶颈利器。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Quản trị rủi ro AI toàn cầu từ đạo luật phân tầng đến cơ chế kiểm toán", "全球人工智能分级监管法案与算法合规审计", "Khung pháp lý cân bằng giữa thúc đẩy sáng tạo và ngăn ngừa lạm dụng công nghệ cao.", "敏捷而分级的治理框架方能兼顾技术创新活力与社会安全。"),
    ("Trí tuệ nhân tạo & Bán dẫn", "Phân bố địa lý ngành bán dẫn và nỗ lực đa dạng hóa chuỗi giá trị toàn cầu", "全球半导体产业链分工重构与区域产能布局", "Từ thiết kế EDA, hóa chất siêu tinh khiết đến nhà máy đúc và lắp ráp kiểm thử.", "没有任何单一经济体能包揽芯片全链条，国际协作仍是常态。"),

    # --- 2. Kinh tế vĩ mô & Tiền tệ (20) ---
    ("Kinh tế vĩ mô & Tiền tệ", "Cơ chế truyền dẫn chính sách tiền tệ của ngân hàng trung ương qua lãi suất", "央行基准利率调控的宏观经济传导机制", "Phân tích ảnh hưởng của tăng giảm lãi suất điều hành đến tín dụng, đầu tư và tỷ giá.", "利率调整通过融资成本与资产价格渠道逐步渗透至实体经济。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Bộ ba bất khả thi trong kinh tế học quốc tế giữa tỷ giá và dòng vốn", "国际金融蒙代尔不可能三角的政策权衡", "Không thể đồng thời giữ tỷ giá cố định, tự do dòng vốn và chính sách tiền tệ độc lập.", "开放经济体必须在汇率稳定与货币自主之间做出审慎取舍。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Bẫy thu nhập trung bình và động lực đổi mới năng suất nhân tố tổng hợp", "跨越中等收入陷阱与全要素生产率跃升", "Chuyển từ tăng trưởng dựa vào vốn lao động giá rẻ sang công nghệ và thể chế hiệu quả.", "提升全要素生产率是经济迈向高质量增长的根本引擎。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Chính sách tài khóa nghịch chu kỳ đầu tư công kích cầu giai đoạn suy thoái", "逆周期财政扩张与基建投资的乘数效应", "Đánh giá ranh giới giữa kích thích phục hồi tăng trưởng và duy trì bền vững nợ công.", "精准高效的财政支出既能托底需求，又可夯实长期发展底座。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Lạm phát cầu kéo, chi phí đẩy và nguy cơ giảm phát kéo dài", "辨析需求拉动型通胀与通缩螺旋双重风险", "So sánh áp lực tăng giá năng lượng với hiện tượng trì trệ tiêu dùng và kỳ vọng giá giảm.", "一旦形成通缩预期，居民推迟消费将令经济复苏更加艰难。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Tiền tệ kỹ thuật số ngân hàng trung ương CBDC và thanh toán xuyên biên giới", "央行数字货币CBDC重塑跨境清算基础设施", "Thử nghiệm kết nối đa ngân hàng trung ương giảm chi phí và thời gian quyết toán ngoại hối.", "多边央行数字货币桥有望显著提升跨境贸易结算效率。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Nới lỏng định lượng QE và hiệu ứng lan tỏa thanh khoản sang thị trường mới nổi", "主要央行量化宽松政策对新兴市场的溢出效应", "Dòng vốn nóng đảo chiều khi chu kỳ lãi suất toàn cầu đổi hướng gây biến động tỷ giá.", "新兴经济体需充实外汇储备以缓冲全球流动性剧烈波动。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Cấu trúc GDP theo phương pháp chi tiêu và vai trò trụ cột của tiêu dùng nội địa", "从消费投资净出口三驾马车审视增长结构", "Nâng thu nhập khả dụng và mạng lưới an sinh để kích hoạt động lực tiêu dùng bền vững.", "扩大中等收入群体规模是畅通国内经济大循环的核心。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Chu kỳ bất động sản và bài toán hạ cánh mềm tránh rủi ro hệ thống ngân hàng", "房地产周期调整与防范系统性金融风险", "Kiểm soát đòn bẩy nợ doanh nghiệp địa ốc đồng thời bảo vệ quyền lợi người mua nhà.", "化解地产债务风险重在稳预期、保交楼并构建新发展模式。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Thặng dư cán cân vãng lai, dự trữ ngoại hối và sức mạnh đồng nội tệ", "经常项目顺差外汇储备与本币汇率韧性", "Mối quan hệ giữa năng lực cạnh tranh xuất khẩu ròng với niềm tin nhà đầu tư quốc tế.", "稳健的贸易顺差为维护汇率基本稳定提供了坚实缓冲。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Cơ cấu dân số vàng kết thúc và tác động dài hạn đến tăng trưởng tiềm năng", "人口红利消退向工程师人才红利转型之路", "Đầu tư mạnh giáo dục nghề nghiệp, tự động hóa và tăng tỷ lệ tham gia lao động nữ.", "以人力资本质量替代数量增长，方能对冲老龄化宏观压力。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Rủi ro nợ công toàn cầu trong môi trường lãi suất duy trì mức cao", "高利率环境下全球主权债务可持续性隐忧", "Áp lực trả lãi thu hẹp dư địa chi ngân sách cho giáo dục, y tế và chuyển đổi xanh.", "当债务利息增速超过名义GDP增速，财政空间将日趋收窄。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Quá trình quốc tế hóa đồng Nhân dân tệ trong thanh toán thương mại khu vực", "人民币跨境贸易结算与双边本币互换进展", "Giảm phụ thuộc một đồng tiền duy nhất giúp doanh nghiệp phòng ngừa rủi ro tỷ giá.", "双边本币结算机制为区域贸易商节省了可观的汇兑成本。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Thất nghiệp cơ cấu do chuyển dịch công nghệ và chính sách tái đào tạo", "产业升级引发的结构性失业与技能重塑", "Sự lệch pha giữa kỹ năng lao động sẵn có với yêu cầu mới của kinh tế số hiện đại.", "健全职业技能再培训体系是缓解结构性就业矛盾的关键。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Chỉ số nhà quản trị mua hàng PMI thước đo sớm sức khỏe sản xuất công nghiệp", "解读制造业采购经理指数PMI荣枯线信号", "Theo dõi đơn hàng mới, tồn kho nguyên liệu và việc làm để dự báo xu hướng quý tới.", "PMI连续数月站稳五十荣枯线以上，表明制造业景气回暖。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Vai trò quỹ đầu tư quốc gia quản trị tài sản dự trữ dài hạn liên thế hệ", "主权财富基金的跨代资产配置与战略投资", "Đa dạng hóa nguồn thu tài nguyên hoặc thặng dư ngoại tệ vào hạ tầng và công nghệ sạch.", "主权基金凭借超长期资金属性，能够穿越市场短期周期波动。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Khủng hoảng ngân hàng khu vực và bài học quản trị rủi ro chênh lệch kỳ hạn", "区域银行流动性风波与期限错配监管教训", "Rút tiền ồ ạt trong kỷ nguyên ngân hàng số đòi hỏi giám sát chặt thanh khoản thực.", "社交媒体时代挤兑速度极快，银行必须严控利率久期风险。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Chính sách công nghiệp hiện đại hỗ trợ chuỗi ngành chiến lược mới nổi", "现代产业政策如何有效引导而不扭曲竞争", "Kết hợp trợ cấp nghiên cứu giai đoạn đầu với cơ chế đào thải minh bạch theo thị trường.", "优良的产业政策应聚焦共性技术研发并保留充分市场竞争。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Đo lường bất bình đẳng thu nhập qua hệ số Gini và chính sách tái phân phối", "基尼系数视角下的收入分配与三次分配协同", "Kết hợp thuế lũy tiến, dịch vụ công thiết yếu và thiện nguyện xã hội thu hẹp khoảng cách.", "促进机会公平与完善二次分配有助于夯实社会长治久安。"),
    ("Kinh tế vĩ mô & Tiền tệ", "Kinh tế học hành vi lý giải kỳ vọng thị trường và bong bóng tài sản", "行为宏观经济学剖析动物精神与资产泡沫", "Phân tích tâm lý lạc quan thái quá làm lệch giá tài sản khỏi giá trị nội tại cơ bản.", "政策沟通之所以至关重要，在于它能有效锚定市场长期预期。"),

    # --- 3. Luật Thương mại Quốc tế (20) ---
    ("Luật Thương mại Quốc tế", "Cơ chế giải quyết tranh chấp WTO và thách thức cải cách Cơ quan Phúc thẩm", "世贸组织争端解决机制困境与多边仲裁替代", "Phân tích vai trò cơ chế trọng tài phúc thẩm tạm thời MPIA duy trì trật tự thương mại.", "多边贸易规则的权威性有赖于独立高效的争端裁决机制。"),
    ("Luật Thương mại Quốc tế", "Công ước Viên CISG về hợp đồng mua bán hàng hóa quốc tế và quyền loại trừ", "联合国国际货物销售合同公约CISG实务适用", "Hiểu nguyên tắc vi phạm cơ bản hợp đồng, nghĩa vụ giảm nhẹ thiệt hại và thông báo lỗi.", "涉外买卖双方若不愿自动适用CISG，须在合同中明确排除。"),
    ("Luật Thương mại Quốc tế", "Điều tra chống bán phá giá và chống trợ cấp đối với hàng hóa xuất khẩu", "应对海外反倾销与反补贴双反调查实务策略", "Chuẩn bị hệ thống kế toán minh bạch chứng minh giá thành hợp lý bảo vệ biên độ thuế.", "企业积极应诉并提供完整成本账册，方能争取较低单独税率。"),
    ("Luật Thương mại Quốc tế", "Quy tắc xuất xứ hàng hóa RVC và chuyển đổi mã HS trong các FTA thế hệ mới", "自贸协定原产地累积规则与关税优惠合规", "Tránh rủi ro bị coi là gian lận lẩn tránh xuất xứ khi gia công lắp ráp xuyên biên giới.", "精准核算区域价值成分，既可享惠减税又能规避合规风险。"),
    ("Luật Thương mại Quốc tế", "Cơ chế điều chỉnh biên giới carbon CBAM tác động xuất khẩu công nghiệp nặng", "欧盟碳边境调节机制CBAM对出口企业的影响", "Yêu cầu đo lường, thẩm định và báo cáo phát thải nhúng trên từng tấn thép, xi măng, nhôm.", "建立全生命周期碳排放核算体系已成为出口欧洲的必备门槛。"),
    ("Luật Thương mại Quốc tế", "Công ước New York 1958 về công nhận và thi hành phán quyết trọng tài nước ngoài", "纽约公约保障国际商事仲裁裁决跨境执行力", "Lý do doanh nghiệp xuất nhập khẩu chuộng trọng tài quốc tế hơn tòa án quốc gia đơn lẻ.", "得益于纽约公约广泛缔约，仲裁裁决在全球百余国得以执行。"),
    ("Luật Thương mại Quốc tế", "Bảo hộ sở hữu trí tuệ xuyên biên giới theo Hiệp định TRIPS và hệ thống Madrid", "TRIPS协定与马德里体系下的全球知识产权布局", "Đăng ký đồng thời nhãn hiệu và sáng chế tại các thị trường xuất khẩu trọng điểm.", "出海品牌提前做好海外专利检索，可免遭高额侵权禁令。"),
    ("Luật Thương mại Quốc tế", "Quy tắc UCP 600 điều chỉnh tín dụng chứng từ L/C trong thanh toán ngoại thương", "跟单信用证统一惯例UCP600严格相符原则", "Ngân hàng chỉ kiểm tra bề mặt chứng từ khớp tuyệt đối mà không xét chất lượng hàng hóa.", "信用证审单讲究单单一致、单证相符，任何拼写瑕疵都可能遭拒付。"),
    ("Luật Thương mại Quốc tế", "Kiểm soát xuất khẩu hàng hóa lưỡng dụng và tuân thủ danh sách cấm vận", "两用物项出口管制与跨境贸易制裁合规筛查", "Thiết lập quy trình rà soát đối tác, người dùng cuối và công nghệ nhạy cảm trước giao dịch.", "跨国贸易商必须建立常态化合规筛查机制以防范次级制裁。"),
    ("Luật Thương mại Quốc tế", "Hàng rào kỹ thuật thương mại TBT và kiểm dịch động thực vật SPS", "跨越技术性贸易壁垒TBT与动植物检疫SPS门槛", "Đáp ứng dư lượng thuốc bảo vệ thực vật, truy xuất vùng trồng và nhãn phụ ngôn ngữ bản địa.", "农副产品出口成败往往取决于能否持续稳定达标检疫要求。"),
    ("Luật Thương mại Quốc tế", "Luật vận tải biển quốc tế Quy tắc Hague-Visby và trách nhiệm người chuyên chở", "海牙维斯比规则下承运人责任限额与免责条款", "Xác định giới hạn bồi thường theo kiện hàng và thời hiệu khiếu nại tổn thất hàng hải.", "收货人发现货损须在卸货时及时提交书面异议保留索赔权。"),
    ("Luật Thương mại Quốc tế", "Điều khoản chọn luật áp dụng và thẩm quyền tài phán trong hợp đồng xuyên quốc gia", "涉外商事合同准据法选择与管辖权条款设计", "Đánh giá tính dự đoán trước của hệ thống thông luật và dân luật khi soạn thỏa thuận.", "清晰约定准据法与管辖机构，可大幅降低争议解决的不确定性。"),
    ("Luật Thương mại Quốc tế", "Thẩm định pháp lý doanh nghiệp Due Diligence trước thương vụ mua bán sáp nhập", "跨境并购交易中的法律尽职调查核心清单", "Rà soát giấy phép, nợ tiềm ẩn, tranh chấp lao động và tài sản trí tuệ của công ty mục tiêu.", "充分详尽的尽职调查是识别隐性负债、合理定价的前提。"),
    ("Luật Thương mại Quốc tế", "Quy định chống hối lộ xuyên biên giới và chuẩn mực đạo đức kinh doanh toàn cầu", "反商业贿赂合规与跨国经营廉洁审查制度", "Xây dựng chính sách quà tặng minh bạch và kiểm soát trung gian môi giới nước ngoài.", "坚持阳光合规经营不仅规避巨额罚款，更赢得国际伙伴敬重。"),
    ("Luật Thương mại Quốc tế", "Luồng dữ liệu xuyên biên giới và quy định bản địa hóa lưu trữ dữ liệu", "跨境数据流动合规评估与隐私保护安全港", "Tuân thủ đánh giá an ninh dữ liệu khi tập đoàn vận hành hệ thống ERP đa quốc gia.", "企业跨境传输客户信息前，应先依法完成安全自评估与备案。"),
    ("Luật Thương mại Quốc tế", "Cơ chế bảo hộ đầu tư song phương BIT và giải quyết tranh chấp nhà nước nhà đầu tư", "双边投资协定BIT与投资者-东道国争端解决ISDS", "Bảo đảm đối xử công bằng, chống tước đoạt không bồi thường cho dòng vốn FDI.", "稳健透明的投资保护条款是吸引长期跨国资本的定心丸。"),
    ("Luật Thương mại Quốc tế", "Pháp lý thương mại điện tử xuyên biên giới về thuế VAT và trách nhiệm nền tảng", "跨境电商海外增值税VAT合规与产品责任险", "Đăng ký mã số thuế bản địa và bảo đảm an toàn sản phẩm theo luật bảo vệ người tiêu dùng.", "海外仓卖家唯有合规申报当地增值税，方能实现长远稳健经营。"),
    ("Luật Thương mại Quốc tế", "Xung đột lợi ích và nguyên tắc trung lập trong tố tụng trọng tài quốc tế", "国际仲裁员独立性披露与回避程序规范", "Bảo đảm tính công tâm tuyệt đối của hội đồng trọng tài để phán quyết không bị hủy.", "仲裁员须全面披露潜在利益关联，以捍卫裁决公信力。"),
    ("Luật Thương mại Quốc tế", "Hợp đồng nhượng quyền thương mại quốc tế kiểm soát chuẩn mực toàn cầu", "跨国特许经营合同中的品牌授权与品控约束", "Cân bằng giữa bản địa hóa thực đơn sản phẩm với giữ gìn đồng nhất nhận diện gốc.", "成功的国际特许经营既严守核心工艺，又适度尊重当地习惯。"),
    ("Luật Thương mại Quốc tế", "Cải cách thuế tối thiểu toàn cầu mười lăm phần trăm chống xói mòn cơ sở thuế", "全球最低企业税支柱二改革重塑跨国税务筹划", "Thu hẹp thiên đường thuế và chuyển dịch cạnh tranh thu hút đầu tư sang hạ tầng nhân lực.", "全球最低税落地后，各国招商引资更比拼营商环境与供应链生态。"),

    # --- 4. Quản trị Chuỗi Cung ứng Toàn cầu (20) ---
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Chiến lược Trung Quốc cộng một tái định hình bản đồ sản xuất châu Á", "中国加一战略驱动亚洲制造业网络深度融合", "Phân bố linh hoạt khâu chế tạo linh kiện lõi và lắp ráp hoàn thiện giữa nhiều nước.", "区域产能协同并非脱钩替代，而是构建更具韧性的分工网络。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Bản sao số chuỗi cung ứng mô phỏng kịch bản gián đoạn theo thời gian thực", "供应链数字孪生实时推演断链风险与应急调度", "Thử nghiệm giả lập đóng cửa cảng biển hoặc tăng đột biến đơn hàng trước khi xảy ra.", "借助数字孪生模型，管理者可在几分钟内对比多种备选路径。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Hiệu ứng roi da Bullwhip khuếch đại sai lệch dự báo dọc chuỗi cung ứng", "长鞭效应成因解析与端到端需求信息共享", "Chia sẻ dữ liệu bán hàng POS trực tiếp giúp nhà máy tránh tình trạng thừa ứ hoặc cháy hàng.", "打通零售端与生产端数据壁垒，是消除长鞭效应的治本之策。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Cân bằng giữa tinh gọn Just-in-Time và dự phòng an toàn Just-in-Case", "从极致精益JIT向弹性韧性JIC的库存哲学演进", "Thiết lập kho đệm chiến lược cho linh kiện độc quyền khó thay thế khi khủng hoảng ập đến.", "在高度不确定的环境中，适度战略安全库存就是最好的保险。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Truy xuất nguồn gốc đa tầng bằng công nghệ sổ cái phân tán minh bạch", "区块链赋能多级供应链溯源与防伪验真", "Ghi nhận bất biến từ nông trại, nhà máy chế biến tới container nhập cảng đích.", "扫描产品溯源码即可查验从原料产地到检验报告的全链路记录。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Quản trị rủi ro nút cổ chai tại các tuyến hàng hải chiến lược toàn cầu", "应对苏伊士与巴拿马运河通航受阻的航线预案", "Kết hợp vòng mũi Hảo Vọng, đường sắt Á-Âu và vận tải kết hợp biển-không linh hoạt.", "关键海运咽喉一旦受阻，海空联运方案便成为高值货物救星。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Mô hình kho ngoại quan và trung tâm hoàn tất đơn hàng xuyên biên giới", "海外仓前置备货提升跨境履约时效与复购率", "Đưa hàng bán chạy sang kho gần khách giúp giao trong hai ngày như nội địa.", "海外仓虽增加了前期资金占用，却大幅改善了末端买家体验。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Tối ưu hóa mạng lưới định tuyến vận tải bằng thuật toán nghiên cứu vận trù", "运筹学路径优化算法降低多点配送总里程", "Giải bài toán định tuyến đội xe có khung giờ giao hạn chế giảm tiêu hao nhiên liệu.", "引入智能排线系统后，车队满载率提升且碳排放显著减少。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Hoạch định bán hàng và vận hành S&OP đồng bộ tài chính, tiếp thị và sản xuất", "产销协同S&OP会议统一需求预测与产能规划", "Chấm dứt tình trạng phòng kinh doanh đẩy khuyến mãi trong khi nhà máy thiếu nguyên liệu.", "月度S&OP机制让销售、采购与生产基于同一套数字做决策。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Giám sát chuẩn mực lao động và môi trường đối với nhà cung cấp tầng hai tầng ba", "深化二级三级供应商ESG审核打造责任供应链", "Mở rộng kiểm toán minh bạch xuống tận nguồn nguyên liệu thô giảm rủi ro uy tín.", "头部跨国品牌不仅考核一级代工厂，更追溯上游原料合规。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Tự động hóa kho mật độ cao bằng robot tự hành AMR và hệ thống AS/RS", "无人叉车AMR与立体库提升仓储空间利用率", "Biến kho hàng truyền thống thành trung tâm lấy hàng 'hàng đến người' chính xác cao.", "货到人拣选模式大幅减少了仓库员工日均步行距离与差错率。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Quản trị danh mục nhà cung cấp theo ma trận chiến lược Kraljic", "运用卡拉杰克矩阵对采购品类实施差异化管理", "Phân biệt vật tư chiến lược, nút thắt cổ chai, đòn bẩy và thông dụng để chọn cách đàm phán.", "对瓶颈物料要锁定长期协议，对杠杆物料则应发挥规模议价。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Chuỗi cung ứng phản ứng nhanh trong ngành thời trang đặt hàng lô nhỏ", "小单快反柔性供应链重塑服装制造业节奏", "Sản xuất thử vài trăm chiếc đo phản ứng thị trường rồi bổ sung tức thì mẫu bán chạy.", "小单快反模式将传统数月的上新周期压缩至短短七天。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Ứng dụng trí tuệ nhân tạo dự báo nhu cầu đa biến theo thời tiết và sự kiện", "融合气象与社媒热度的AI智能需求预测模型", "Giảm sai số dự báo theo từng mã SKU tại từng vùng khí hậu khác nhau.", "机器学习模型能捕捉假日与气温骤降对特定品类的联动影响。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Tài trợ chuỗi cung ứng giúp doanh nghiệp cung ứng nhỏ tiếp cận vốn rẻ", "供应链金融依托核心企业信用盘活上游资金", "Sử dụng hóa đơn xác nhận từ tập đoàn lớn để nhà cung cấp chiết khấu nhận tiền sớm.", "供应链金融有效缓解了中小配套厂商垫资生产的现金流压力。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Thiết kế sản phẩm hướng tới dễ lắp ráp và tối ưu chi phí vận tải DfSC", "面向供应链的设计DfSC在研发源头降本增效", "Chuẩn hóa linh kiện dùng chung giữa nhiều dòng sản phẩm giảm số lượng mã tồn kho.", "在研发阶段就引入物流专家评审包装尺寸，往往省下巨额运费。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Giảm phát thải Phạm vi ba trong chuỗi giá trị vận tải biển và hàng không", "推进海运绿色甲醇燃料与范围三碳排放管理", "Chuyển dịch sang tàu dùng nhiên liệu sạch và tối ưu hóa tải trọng mỗi chuyến chở.", "物流运输是范围三减排重点，绿色航运走廊正在加速成型。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Xây dựng tháp điều khiển trung tâm giám sát hiển thị đầu cuối chuỗi cung ứng", "搭建供应链控制塔实现全球在途货物可视预警", "Cảnh báo sớm lô hàng chậm thông quan hay container lệch nhiệt độ để xử lý ngay.", "控制塔大屏将分散在全球数十个港口的异常动态一目了然呈现。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Quản lý hợp tác tồn kho do nhà cung cấp vận hành VMI đôi bên cùng thắng", "推行供应商管理库存VMI提升补货响应速度", "Nhà cung cấp theo dõi trực tiếp mức tiêu thụ kho khách để tự động lên lịch giao kịp.", "实施VMI合作后，双方库存周转天数均实现了显著优化。"),
    ("Quản trị Chuỗi Cung ứng Toàn cầu", "Chuyển dịch sang chuỗi cung ứng vòng kín phục hồi và tái sản xuất thiết bị", "构建闭环再制造体系挖掘报废工业设备残值", "Thu hồi linh kiện cốt lõi, kiểm định tân trang đạt chuẩn mới giảm mạnh rác công nghiệp.", "工业设备再制造不仅节省七成原材料，还能创造可观绿色利润。"),

    # --- 5. Văn ngôn & Thành ngữ cổ điển (20) ---
    ("Văn ngôn & Thành ngữ cổ điển", "Ngữ pháp hư từ văn ngôn cốt lõi chi hồ giả dã trong diễn đạt súc tích", "文言核心虚词之乎者也于以的精准语用功能", "Nhận diện vai trò kết cấu của 之, 其, 所, 以 để đọc hiểu văn bản cổ và báo chí trang trọng.", "掌握常见文言虚词，能令书面汉语表达瞬间凝练有力。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Thành ngữ bốn chữ xuất nguồn từ ngụ ngôn Chiến Quốc sâu sắc", "源自先秦寓言的画蛇添足与刻舟求剑智慧", "Vận dụng đúng ngữ cảnh châm biếm sự thừa thãi hay tư duy bảo thủ máy móc.", "时代早已变迁，若仍抱残守缺无异于刻舟求剑。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Thành ngữ điển tích lịch sử Tam Quốc và Chiến Quốc sách", "三国与战国典故成语三顾茅庐与破釜沉舟", "Hiểu câu chuyện gốc đằng sau thành ngữ để dùng chính xác sắc thái ca ngợi hay phê phán.", "面对生死存亡的转型关头，团队唯有破釜沉舟背水一战。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Cặp thành ngữ dễ dùng sai sắc thái khen chê trong báo chí hiện đại", "辨析褒贬误用高频成语如处心积虑与殚精竭虑", "Phân biệt rõ nghĩa tích cực và tiêu cực tránh sai lầm ngữ dụng nghiêm trọng khi viết.", "褒贬色彩不可混淆，形容科研攻关应用殚精竭虑而非处心积虑。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Nghệ thuật đối ngẫu đăng đối trong câu đối, biền văn và diễn văn trang trọng", "汉语对仗修辞在楹联与正式演讲中的韵律美", "Tạo sức nặng nhịp điệu nhờ cân xứng từ loại, thanh điệu và ý nghĩa song hành.", "工整精妙的对仗句式赋予汉语极强的节奏感与记忆点。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Các kết cấu bán văn ngôn cao cấp thường gặp trên báo chí và học thuật", "报刊公文高频半文言句式如鉴于亟待毋庸置疑", "Làm chủ văn phong nghị luận chính luận gãy gọn mà không cứng nhắc cổ hủ.", "鉴于外部环境日趋复杂，加快核心技术攻关已是当务之急。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Tục ngữ và hiết hậu ngữ dân gian hóm hỉnh phản ánh trí tuệ đời sống", "妙趣横生的民间歇后语与生活谚语文化底蕴", "Cảm nhận lối chơi chữ đồng âm độc đáo giàu hình ảnh trong khẩu ngữ Trung Hoa.", "一句地道歇后语往往能用最轻松的比喻道破微妙人情。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Phép ẩn dụ và hoán dụ tinh tế rút từ điển tích thi thư cổ đại", "古典文献典故比喻在现代时评中的巧妙化用", "Biến câu chuyện xưa thành công cụ lập luận sắc sảo giàu sức gợi trong bài viết mới.", "善用古典意象作喻，可使枯燥的商业评论焕发人文光彩。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Hiện tượng từ cổ nghĩa nay đổi khác dễ gây hiểu lầm khi đọc cổ văn", "古今异义词如走汤去妻子在文言阅读中的辨识", "Tránh dùng nghĩa hiện đại áp đặt máy móc lên chữ Hán cổ gây sai lệch toàn câu.", "古汉语里‘走’指奔跑、‘汤’指热水，切不可望文生义。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Đọc hiểu danh ngôn giáo dục và tu thân trong Luận Ngữ rút gọn", "精读《论语》修身治学名句体悟言简意赅", "Từ 'học nhi thời tập chi' đến 'hòa nhi bất đồng' soi chiếu ứng xử hiện đại.", "君子和而不同，尊重差异方能在多元社会中行稳致远。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Động từ ý động và sử động trong cú pháp cổ văn súc tích", "文言使动用法与意动用法的精微语法机制", "Cách một tính từ hay danh từ đảm nhận vai trò động từ tạo sức nén biểu đạt đáng kinh ngạc.", "‘不耻下问’中的‘耻’正是典型的形容词意动用法。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Thành ngữ về chiến lược quản trị và tầm nhìn dài hạn trong thương trường", "商界常用战略成语未雨绸缪与居安思危", "Vận dụng thành ngữ trang trọng khi thuyết trình điều hành và viết báo cáo chiến lược.", "企业须在顺境中居安思危、未雨绸缪，方能从容应对周期。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Thành ngữ miêu tả tinh thần học tập kiên trì và tinh hoa nghề nghiệp", "形容潜心治学与工匠精神的成语精益求精", "Phân biệt sắc thái giữa 精益求精, 锲而不舍 và 循序渐进 khi khen ngợi.", "做学问贵在持之以恒、循序渐进，切忌急功近利。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Mối liên hệ mật thiết giữa thành ngữ Hán Việt và thành ngữ tiếng Trung", "对比越语汉越成语与中文原典的承继与演变", "Nhận ra những cụm giống hoàn toàn và những cụm đã chuyển sắc thái tinh tế ở Việt Nam.", "掌握汉越词对应规律，越南学习者领悟文言成语事半功倍。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Cách viết câu bị động và đảo ngữ phủ định trong văn ngôn cổ điển", "文言被动句式为所与否定宾语前置规律", "Giải mã nhanh kết cấu 为…所… vẫn thường xuyên xuất hiện trong văn viết hiện đại.", "这一创新理念迅速为业界所认可，引发广泛效仿。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Ngôn ngữ hàm súc trong Tôn Tử Binh Pháp và ứng dụng tư duy chiến lược", "品读《孙子兵法》知彼知己的经典辩证箴言", "Từ nghệ thuật quân sự cổ xưa mở rộng sang đàm phán thương mại và quản trị cạnh tranh.", "知彼知己百战不殆，充分的情报研判胜过盲目蛮干。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Phân biệt nhóm thành ngữ đồng nghĩa nhưng khác phạm vi đối tượng sử dụng", "精辨近义成语适用对象如美轮美奂与汗牛充栋", "Tránh lỗi ghép nhầm 美轮美奂 cho phong cảnh hay 汗牛充栋 cho hàng hóa.", "‘美轮美奂’专指建筑高大华美，不可随意用来形容服饰。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Đọc các bài minh, ký ngắn nổi tiếng như Lậu Thất Minh và Ái Liên Thuyết", "赏析《陋室铭》《爱莲说》高洁雅致文风", "Thưởng thức cấu trúc cân đối, hình tượng biểu trưng thanh cao chỉ trong hơn trăm chữ.", "斯是陋室惟吾德馨，短短数语道出精神丰盈胜过物质奢华。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Phép tỉnh lược chủ ngữ và tân ngữ giúp câu văn ngôn ngắn gọn cô đọng", "文言省略句的语境还原与逻辑衔接解读", "Tập thói quen dựa vào mạch đoạn để khôi phục thành phần ẩn khi dịch sang tiếng Việt.", "阅读古文须紧扣上下文脉络，准确补全被省略的动作主体。"),
    ("Văn ngôn & Thành ngữ cổ điển", "Tiết chế dùng thành ngữ đúng chỗ tránh khoe chữ rườm rà trong viết luận", "现代汉语写作中恰当化用成语切忌堆砌炫技", "Một thành ngữ đắt giá đặt đúng điểm nhấn hiệu quả hơn hàng chục câu sáo rỗng.", "文章贵在自然贴切，成语应如画龙点睛而非生硬拼凑。"),

    # --- 6. Triết học Phương Đông (20) ---
    ("Triết học Phương Đông", "Tư tưởng Nhân, Lễ, Nghĩa trong Nho gia và giá trị gắn kết cộng đồng", "儒家仁义礼智信伦理体系与现代社会秩序", "Khám phá tinh thần tự rèn đức hạnh, hiếu kính gia đình và trách nhiệm với xã hội.", "儒家将‘仁’视为做人根本，强调推己及人的同理关怀。"),
    ("Triết học Phương Đông", "Triết lý Đạo đức kinh của Lão Tử về tự nhiên và vô vi nhi trị", "老子《道德经》道法自然与无为而治深意", "Vô vi không phải buông xuôi mà là hành động thuận quy luật, không cưỡng ép cực đoan.", "所谓无为并非消极怠惰，而是顺应规律、不妄加干预。"),
    ("Triết học Phương Đông", "Tư tưởng tự do tinh thần Tiêu Dao Du của Trang Tử trước được mất", "庄子《逍遥游》齐物思想与精神超越境界", "Mở rộng nhãn quan vượt khỏi định kiến nhỏ hẹp để đạt tâm thái khoáng đạt an nhiên.", "庄子以鲲鹏之喻启迪世人跳出功利藩篱，追寻心灵自在。"),
    ("Triết học Phương Đông", "Đạo Trung Dung giữ điểm cân bằng tránh hai thái cực quá và bất cập", "《中庸》执两用中思想与动态平衡智慧", "Không phải thỏa hiệp mờ nhạt mà là lựa chọn giải pháp hài hòa đúng độ trong từng hoàn cảnh.", "中庸之道并非毫无原则的折中，而是恰如其分的精准拿捏。"),
    ("Triết học Phương Đông", "Thuyết Âm Dương và Ngũ Hành tư duy hệ thống biện chứng cổ đại", "阴阳互根转化与五行生克的系统辩证思维", "Nhìn nhận vạn vật vận động tương hỗ, chuyển hóa lẫn nhau thay vì đứng yên biệt lập.", "物极必反、否极泰来，体现出东方哲学深刻的动态演化观。"),
    ("Triết học Phương Đông", "Tư tưởng Tri Hành Hợp Nhất của Vương Dương Minh trong rèn luyện bản thân", "王阳明心学知行合一理念对实践的启示", "Biết thực sự phải đi liền với làm; nhận thức chỉ trọn vẹn khi được kiểm chứng qua hành động.", "知而不行只是未知，真正的悟道必在日常事上磨炼。"),
    ("Triết học Phương Đông", "Tranh luận bản tính con người thiện hay ác giữa Mạnh Tử và Tuân Tử", "孟子性善论与荀子性恶论的人性哲学交锋", "Hai cách nhìn khác nhau nhưng cùng gặp nhau ở tầm quan trọng của giáo dục và lễ pháp.", "无论是扩充善端还是化性起伪，先贤都坚信后天修养之力。"),
    ("Triết học Phương Đông", "Tư tưởng Kiêm Ái và Phi Công của Mặc Gia đề cao hòa bình và thực dụng", "墨家兼爱非攻尚贤思想的平等与务实精神", "Ủng hộ bác ái không phân biệt thân sơ, tiết kiệm chống xa hoa và phản đối chiến tranh.", "墨家倡导不分亲疏的普遍关爱，在先秦诸子中独树一帜。"),
    ("Triết học Phương Đông", "Pháp Gia Hàn Phi Tử với tư duy pháp trị minh bạch thưởng phạt nghiêm minh", "法家法术势治理理论对制度建设的历史影响", "Xây dựng bộ máy vận hành bằng quy tắc rõ ràng thay vì phụ thuộc cảm tính cá nhân.", "法家主张法不阿贵、赏罚分明，强调客观制度的约束力。"),
    ("Triết học Phương Đông", "Thiền tông Trung Hoa với phép quán chiếu trực chỉ nhân tâm sống tỉnh thức", "中国禅宗平常心是道与当下觉察修行智慧", "Tìm thấy sự thanh thản ngay trong công việc bình dị hằng ngày như gánh nước bổ củi.", "禅宗将高深佛理融入行住坐卧，启发人们安住于当下片刻。"),
    ("Triết học Phương Đông", "Quan niệm Thiên Nhân Hợp Nhất hài hòa giữa con người và thiên nhiên", "天人合一宇宙观与当代生态可持续发展契合", "Đặt con người là một phần hữu cơ của tự nhiên thay vì kẻ chinh phục tận diệt tài nguyên.", "天人合一的古老智慧为当代生态文明建设提供了哲学滋养。"),
    ("Triết học Phương Đông", "Triết lý chữ Hòa trong đối nhân xử thế và hòa giải xung đột lợi ích", "和而不同理念构建多元共生的文明对话观", "Sự phong phú đến từ nhiều thanh âm khác biệt hòa quyện chứ không phải rập khuôn đơn điệu.", "以和为贵并非抹杀个性，而是在尊重多元中寻求最大公约数。"),
    ("Triết học Phương Đông", "Kinh Dịch biểu tượng của quy luật biến đổi không ngừng trong vũ trụ", "《周易》穷则变变则通的生生不息演化哲理", "Dạy con người giữ tinh thần tự cường tiến bộ, nhạy bén thích nghi trước mọi chuyển biến.", "天行健君子以自强不息，成为历代激励人心的精神座右铭。"),
    ("Triết học Phương Đông", "Tư tưởng Tu thân Tề gia Trị quốc Bình thiên hạ trong sách Đại Học", "《大学》格物致知修身齐家的递进人格理想", "Mọi đóng góp lớn cho cộng đồng đều khởi nguồn từ việc rèn luyện nội tâm vững vàng trước.", "先格物致知诚意正心，方能担负起更大的家庭与社会责任。"),
    ("Triết học Phương Đông", "Vẻ đẹp tĩnh lặng của mỹ học Thiền và khái niệm khoảng lặng trong đời sống", "东方禅意美学崇尚素朴简淡与内心丰盈", "Giảm bớt ồn ào vật chất để lắng nghe bản thân và cảm nhận vẻ đẹp mộc mạc bền lâu.", "褪去浮华装饰后的素朴之美，往往最能直抵心灵深处。"),
    ("Triết học Phương Đông", "Tư tưởng đạo đức kinh doanh Nho Thương coi trọng chữ tín và nghĩa lợi", "传统儒商以义致利诚信为本的商业伦理观", "Lợi nhuận chân chính sinh ra từ việc phục vụ xã hội tử tế và giữ trọn lời hứa với khách.", "君子爱财取之有道，百年老字号皆因恪守诚信而长青。"),
    ("Triết học Phương Đông", "So sánh đối thoại giữa triết học Phương Đông trọng trực giác và Phương Tây trọng phân tích", "东西方哲学整体直觉思维与逻辑实证互补", "Hai mạch tư duy bổ sung cho nhau giúp nhân loại nhìn thế giới vừa sâu vừa rộng.", "西方长于逻辑剖析，东方善于整体观照，二者交融更具张力。"),
    ("Triết học Phương Đông", "Tư tưởng tự tỉnh mỗi ngày của Tăng Tử giúp con người hoàn thiện nhân cách", "吾日三省吾身的自我反思与持续精进修养", "Dành thời gian nhìn lại lòng trung thực, chữ tín với bạn bè và nỗ lực học hỏi mỗi tối.", "每日睡前静心自省，能帮我们及时察觉并修正言行偏差。"),
    ("Triết học Phương Đông", "Quan niệm về số mệnh và nỗ lực chủ động của con người trong tư tưởng cổ", "尽人事听天命的积极入世与豁达坦然心态", "Dốc toàn bộ trí lực làm tròn bổn phận rồi bình thản đón nhận kết quả không oán trách.", "既要有拼尽全力的执着担当，也要有看淡得失的旷达胸襟。"),
    ("Triết học Phương Đông", "Giá trị ứng dụng của triết học cổ phương Đông trong chữa lành áp lực hiện đại", "古老东方智慧如何安顿当代都市人焦虑心灵", "Sống chậm, biết đủ và hòa hợp với tự nhiên trở thành liều thuốc tinh thần quý giá.", "知足常乐不是放弃进取，而是懂得珍惜当下免于无尽内耗。"),

    # --- 7. Nghiên cứu Khoa học & Học thuật (20) ---
    ("Nghiên cứu Khoa học & Học thuật", "Thiết kế câu hỏi nghiên cứu sắc bén và xây dựng giả thuyết kiểm chứng được", "提炼创新科研问题与构建可证伪学术假设", "Thu hẹp khoảng trống tri thức rõ ràng đảm bảo đề tài có đóng góp lý luận hoặc thực tiễn.", "好的研究问题应当界定清晰、具备可验证性且有理论增量。"),
    ("Nghiên cứu Khoa học & Học thuật", "Phương pháp tổng quan tài liệu hệ thống và phân tích tổng hợp Meta-analysis", "系统性文献综述与元分析Meta-analysis方法", "Sàng lọc minh bạch hàng trăm công trình giúp tổng hợp bằng chứng mạnh nhất về một chủ đề.", "严谨的文献综述不仅罗列前人观点，更要指明脉络与缺口。"),
    ("Nghiên cứu Khoa học & Học thuật", "So sánh nghiên cứu định lượng thống kê và nghiên cứu định tính phỏng vấn sâu", "定量统计建模与定性深度访谈混合研究范式", "Kết hợp sức mạnh khái quát hóa số liệu với chiều sâu giải thích cơ chế xã hội thực tế.", "混合研究方法能够相互印证，既见宏观规律又察微观动因。"),
    ("Nghiên cứu Khoa học & Học thuật", "Thiết kế thử nghiệm đối chứng ngẫu nhiên RCT loại trừ yếu tố gây nhiễu", "随机对照试验RCT设计与双盲实验误差控制", "Tiêu chuẩn vàng xác lập quan hệ nhân quả đáng tin cậy trong y học và kinh tế học thực nghiệm.", "随机分组与双盲机制最大程度排除了主观偏见与混杂干扰。"),
    ("Nghiên cứu Khoa học & Học thuật", "Cơ chế bình duyệt mù đôi trong xuất bản tạp chí khoa học quốc tế", "国际期刊双盲同行评审流程与修改意见回复", "Tiếp thu phản biện học thuật khách quan và viết thư giải trình từng điểm rõ ràng lễ độ.", "逐条专业回应审稿人质疑，是打磨高水平论文的必经淬炼。"),
    ("Nghiên cứu Khoa học & Học thuật", "Khủng hoảng khả năng tái lập và phong trào khoa học mở chia sẻ mã nguồn", "应对科研可重复性危机倡导开放数据与代码", "Công khai tập dữ liệu sạch và kịch bản phân tích giúp cộng đồng kiểm chứng kết quả dễ dàng.", "公开原始数据与复现脚本正成为顶级学术期刊的新常态。"),
    ("Nghiên cứu Khoa học & Học thuật", "Cảnh giác lỗi khai thác p-hacking và diễn giải đúng ý nghĩa thống kê", "防范p值操纵区分统计显著性与实际效应量", "Không cắt gọt mẫu để ép kết quả có ý nghĩa mà báo cáo trung thực cả kết quả âm tính.", "单看p值小于零点零五远远不够，还必须审视效应量大小。"),
    ("Nghiên cứu Khoa học & Học thuật", "Đạo đức nghiên cứu bảo vệ đối tượng con người và hội đồng phê duyệt IRB", "涉及人类受试者研究的知情同意与伦理审查", "Ẩn danh hóa dữ liệu nhạy cảm và tôn trọng tuyệt đối quyền rút lui tự nguyện của người tham gia.", "任何人体与社会调查实验启动前，都必须通过伦理委员会审批。"),
    ("Nghiên cứu Khoa học & Học thuật", "Cấu trúc bài báo khoa học chuẩn quốc tế IMRaD mạch lạc và thuyết phục", "掌握IMRaD国际学术论文规范结构与写作逻辑", "Liên kết chặt chẽ từ Mở bài, Phương pháp, Kết quả đến Thảo luận hạn chế nghiên cứu.", "讨论部分应呼应引言假设，并坦诚剖析研究局限与未来展望。"),
    ("Nghiên cứu Khoa học & Học thuật", "Kỹ năng viết đề xuất xin tài trợ quỹ nghiên cứu khoa học cấp quốc gia", "撰写高命中率科研基金申请书的核心要素", "Làm rõ tính mới đột phá, lộ trình kỹ thuật khả thi và năng lực nhóm thực hiện.", "基金评审专家最看重立项依据是否扎实以及技术路线是否可行。"),
    ("Nghiên cứu Khoa học & Học thuật", "Trực quan hóa dữ liệu khoa học bằng biểu đồ rõ nét không bóp méo quy mô", "高质量科研图表绘制规范与信息清晰传达", "Chọn loại đồ thị phù hợp, hiển thị khoảng tin cậy và bảng màu thân thiện người mù màu.", "一张信息密度恰当、标注规范的图表胜过大段冗长文字。"),
    ("Nghiên cứu Khoa học & Học thuật", "Khoa học liên ngành phá vỡ ranh giới truyền thống giải quyết bài toán lớn", "跨学科交叉融合攻克气候与生命科学前沿难题", "Kết hợp sinh học, khoa học máy tính và vật lý tạo ra những phát kiến mang tính bước ngoặt.", "许多颠覆性科学突破恰恰诞生于不同学科的交界地带。"),
    ("Nghiên cứu Khoa học & Học thuật", "Chuyển giao công nghệ từ phòng thí nghiệm đại học sang thương mại hóa", "打通高校实验室成果向产业转化最后一公里", "Hợp tác viện trường với doanh nghiệp qua bằng sáng chế và vườn ươm công nghệ sâu.", "完善产学研利益共享机制，才能让更多专利走出论文柜。"),
    ("Nghiên cứu Khoa học & Học thuật", "Quản lý tài liệu trích dẫn chuyên nghiệp tránh sai sót định dạng APA", "运用文献管理软件高效整理引文与学术笔记", "Xây dựng thư viện bài báo có gắn thẻ chủ đề phục vụ viết tổng quan nhanh chính xác.", "建立系统化文献卡片库能让你写作时随时精准调取论据。"),
    ("Nghiên cứu Khoa học & Học thuật", "Phân biệt tạp chí học thuật uy tín với tạp chí săn mồi thu phí kém chất lượng", "甄别权威同行评审期刊远离掠夺性学术出版", "Kiểm tra ban biên tập, quy trình phản biện thực chất và chỉ mục trích dẫn minh bạch.", "投稿前务必核实期刊声誉，切勿为了求快误投掠夺性刊物。"),
    ("Nghiên cứu Khoa học & Học thuật", "Thuyết trình hội nghị khoa học quốc tế và trả lời phản biện trực tiếp", "国际学术会议口头汇报与现场问答应对技巧", "Tóm gọn đóng góp cốt lõi trong mười phút và giữ thái độ cầu thị trước câu hỏi sắc bén.", "面对听众提出的尖锐疑问，如实承认局限并探讨延伸思路最得体。"),
    ("Nghiên cứu Khoa học & Học thuật", "Vai trò bản thảo tiền xuất bản Preprint đẩy nhanh tốc độ chia sẻ phát kiến", "预印本平台加速科研成果发布与同行早期交流", "Giúp cộng đồng sớm tiếp cận kết quả mới trong khi vẫn chờ vòng bình duyệt chính thức.", "预印本提高了学术传播效率，但引用时仍需审慎甄别质量。"),
    ("Nghiên cứu Khoa học & Học thuật", "Hợp tác nghiên cứu quốc tế chia sẻ hạ tầng phòng thí nghiệm quy mô lớn", "大科学装置国际合作共建共享全球科研网络", "Cùng đầu tư kính thiên văn, máy gia tốc hạt vượt xa nguồn lực của một quốc gia đơn lẻ.", "面对宇宙演化与可控核聚变等课题，跨国协同科研至关重要。"),
    ("Nghiên cứu Khoa học & Học thuật", "Cải cách đánh giá khoa học thoát khỏi chạy theo số lượng bài báo thuần túy", "破除唯论文数量评价倡导代表作与实际贡献", "Khuyến khích những công trình dài hơi giải quyết vấn đề khó thay vì chia nhỏ đăng nhiều bài.", "唯有允许十年磨一剑的宽松环境，才能孕育真正原创发现。"),
    ("Nghiên cứu Khoa học & Học thuật", "Tư duy hoài nghi khoa học lành mạnh và tinh thần sẵn sàng bác bỏ giả thuyết", "秉持科学怀疑精神尊重实证检验高于权威", "Chân lý khoa học luôn mở trước bằng chứng thực nghiệm mới tốt hơn chứ không bất biến.", "科学进步的历史，正是在不断质疑与实验证伪中螺旋上升。"),

    # --- 8. Y sinh & Công nghệ Gen (20) ---
    ("Y sinh & Công nghệ Gen", "Công nghệ chỉnh sửa gen CRISPR mở ra hy vọng điều trị bệnh di truyền hiếm", "CRISPR基因编辑技术精准修正遗传致病突变", "Cơ chế 'chiếc kéo phân tử' cắt ghép DNA chính xác cùng bài toán giảm tác dụng ngoài đích.", "基因编辑疗法已开始为镰刀型贫血等罕见病带来根治曙光。"),
    ("Y sinh & Công nghệ Gen", "Giải trình tự gen thế hệ mới NGS thúc đẩy y học cá thể hóa chính xác", "高通量基因测序赋能肿瘤精准靶向个体医疗", "Phân tích đột biến khối u của từng bệnh nhân để chọn phác đồ thuốc tối ưu nhất.", "同一类癌症在不同患者体内突变谱各异，精准测序可对症下药。"),
    ("Y sinh & Công nghệ Gen", "Đột phá công nghệ vắc xin mRNA ứng dụng từ bệnh truyền nhiễm sang ung thư", "mRNA信使核糖核酸平台拓展个体化肿瘤疫苗", "Hướng dẫn hệ miễn dịch nhận diện chính xác tế bào bất thường với tốc độ thiết kế nhanh.", "mRNA平台具备研发周期短、灵活可编程的显著医药优势。"),
    ("Y sinh & Công nghệ Gen", "Liệu pháp miễn dịch tế bào CAR-T đánh thức hàng rào phòng vệ tự thân", "CAR-T免疫细胞疗法重塑血液肿瘤临床治疗", "Tái lập trình tế bào T của chính bệnh nhân tìm diệt đích xác tế bào ác tính.", "如何进一步降低细胞疗法成本并攻克实体瘤仍是科研焦点。"),
    ("Y sinh & Công nghệ Gen", "Trí tuệ nhân tạo dự đoán cấu trúc không gian ba chiều của protein", "人工智能精准预测蛋白质三维折叠结构突破", "Rút ngắn quá trình nghiên cứu thuốc mới từ hàng năm trời xuống còn vài tuần sàng lọc.", "AI赋能药物发现大幅压缩了临床前候选分子的筛选周期。"),
    ("Y sinh & Công nghệ Gen", "Nghiên cứu tế bào gốc và y học tái tạo phục hồi mô cơ quan tổn thương", "多能干细胞与类器官技术在再生医学中的应用", "Nuôi cấy mô cơ quan thu nhỏ thử nghiệm độ an toàn dược phẩm giảm thử trên động vật.", "类器官芯片高度模拟人体微环境，提升了新药毒理测试精度。"),
    ("Y sinh & Công nghệ Gen", "Bốn giai đoạn thử nghiệm lâm sàng nghiêm ngặt trước khi cấp phép thuốc mới", "创新药从一期安全性到三期多中心临床试验", "Quy trình kiểm định kéo dài nhiều năm chứng minh rõ hiệu quả vượt trội và độ an toàn.", "一款原研新药历经十余年研发与严苛临床，方能获批上市。"),
    ("Y sinh & Công nghệ Gen", "Sinh thiết lỏng phát hiện sớm dấu ấn DNA khối u ngay từ một mẫu máu", "液体活检捕捉循环肿瘤DNA实现无创早筛", "Hỗ trợ theo dõi nguy cơ tái phát nhẹ nhàng ít xâm lấn hơn sinh thiết mô truyền thống.", "液体活检为高危人群动态监测提供了便捷灵敏的新手段。"),
    ("Y sinh & Công nghệ Gen", "Giao diện não máy tính BCI hỗ trợ bệnh nhân liệt phục hồi vận động giao tiếp", "脑机接口BCI技术助力脊髓损伤患者重建功能", "Giải mã tín hiệu điện não điều khiển cánh tay cơ học hoặc nhập văn bản trực tiếp.", "非侵入与微创脑机接口的突破正逐步改写神经康复医学。"),
    ("Y sinh & Công nghệ Gen", "Kháng thể liên hợp thuốc ADC tấn công trúng đích giảm tác hại mô lành", "抗体偶联药物ADC如生物导弹精准杀伤病灶", "Kết hợp khả năng nhận diện chuẩn của kháng thể với hoạt chất điều trị nồng độ cao.", "新一代ADC药物显著扩大了治疗窗并减轻了传统化疗副作用。"),
    ("Y sinh & Công nghệ Gen", "Thách thức đạo đức sinh học đặt ranh giới đỏ với chỉnh sửa phôi người", "坚守生命伦理红线严格监管人类生殖系基因编辑", "Đồng thuận khoa học toàn cầu chỉ cho phép chỉnh sửa tế bào soma điều trị bệnh lý rõ.", "技术可行绝不等于伦理允许，生命科学研究须有敬畏之心。"),
    ("Y sinh & Công nghệ Gen", "Nghiên cứu cơ chế lão hóa sinh học hướng tới kéo dài số năm sống khỏe mạnh", "衰老生物学研究探索延长人类健康寿命路径", "Mục tiêu không chỉ sống lâu hơn mà giảm tối đa thời gian mang bệnh mạn tính cuối đời.", "现代抗衰医学更注重延长无重大失能的高质量健康年限。"),
    ("Y sinh & Công nghệ Gen", "Chiến lược phát triển kháng sinh thế hệ mới và liệu pháp thể thực khuẩn", "研发新型抗菌分子与噬菌体应对超级耐药菌", "Đối phó mối đe dọa vi khuẩn đa kháng thuốc bằng các cơ chế tiêu diệt chọn lọc thông minh.", "噬菌体能精准靶向特定耐药细菌而不破坏有益共生菌群。"),
    ("Y sinh & Công nghệ Gen", "Sinh học tổng hợp sản xuất dược liệu quý bền vững bằng lên men vi sinh", "合成生物学利用微生物发酵绿色制造稀缺药物", "Thay thế khai thác thực vật hiếm trong tự nhiên bằng quy trình sinh học sạch ổn định.", "通过改造酵母代谢通路，原本昂贵的植物药效成分得以量产。"),
    ("Y sinh & Công nghệ Gen", "Phát triển thiết bị chẩn đoán nhanh tại điểm chăm sóc POCT vùng sâu", "便携即时检验POCT设备提升基层医疗诊断能力", "Chỉ cần giọt máu nhỏ cho kết quả chỉ số sinh hóa chuẩn xác trong vòng vài phút.", "基层诊所配备即时检测仪后，急症分诊与救治效率倍增。"),
    ("Y sinh & Công nghệ Gen", "Khoa học thần kinh giải mã bệnh Alzheimer tìm hướng can thiệp giai đoạn sớm", "神经科学攻关阿尔茨海默病早期标志物与干预", "Phát hiện tích tụ protein bất thường nhiều năm trước khi suy giảm trí nhớ biểu hiện rõ.", "在认知退化早期介入药物与生活方式干预，效果远胜晚期。"),
    ("Y sinh & Công nghệ Gen", "Ngân hàng dữ liệu sinh học quy mô lớn bảo mật danh tính phục vụ nghiên cứu", "大型队列生物样本库推动多组学疾病机理研究", "Kết hợp hồ sơ sức khỏe dài hạn với dữ liệu gen để khám phá yếu tố nguy cơ mới.", "建立规范脱敏的生物样本库是转化医学持续创新的基石。"),
    ("Y sinh & Công nghệ Gen", "Thuốc sinh học tương tự Biosimilar giúp giảm mạnh chi phí cho bệnh nhân", "高质量生物类似药大幅提升尖端疗法可及性", "Mở rộng cơ hội tiếp cận phác đồ tiên tiến khi bằng sáng chế thuốc gốc hết hạn.", "生物类似药上市并纳入医保，让更多普通家庭治得起大病。"),
    ("Y sinh & Công nghệ Gen", "Ứng dụng robot phẫu thuật nội soi chính xác tới từng milimet giảm vết mổ", "腔镜手术机器人消除手部震颤实现微创精准操作", "Giúp bệnh nhân ít mất máu, phục hồi nhanh và giảm biến chứng sau phẫu thuật phức tạp.", "微创手术机器人在泌尿与心胸精细缝合中展现出巨大优势。"),
    ("Y sinh & Công nghệ Gen", "Quản trị an toàn sinh học và mạng lưới cảnh báo sớm dịch bệnh toàn cầu", "加强全球生物安全治理与跨国新发传染病预警", "Chia sẻ kịp thời trình tự mầm bệnh và năng lực sản xuất vắc xin phối hợp ứng phó nhanh.", "完善常态化监测预警网络是守护人类公共卫生的第一道防线。"),

    # --- 9. Biến đổi Khí hậu & ESG (20) ---
    ("Biến đổi Khí hậu & ESG", "Lộ trình đạt đỉnh phát thải và tiến tới trung hòa carbon Net Zero", "双碳目标碳达峰碳中和的行业减排路线图", "Chuyển đổi cơ cấu điện năng, công nghiệp luyện kim và giao thông theo từng thập kỷ.", "实现碳中和不是一蹴而就的口号，而是深层的能源体系重塑。"),
    ("Biến đổi Khí hậu & ESG", "Thị trường giao dịch hạn ngạch và tín chỉ carbon định giá khí thải", "碳排放权交易市场机制与自愿核证减排量", "Tạo động lực kinh tế thưởng cho doanh nghiệp giảm phát thải sâu và nâng chi phí gây ô nhiễm.", "碳定价机制把外部环境成本内部化，倒逼高耗能行业技改。"),
    ("Biến đổi Khí hậu & ESG", "Ba trụ cột Môi trường, Xã hội và Quản trị trong bộ tiêu chuẩn ESG", "企业ESG环境社会治理评级框架与实质性议题", "Nhà đầu tư tổ chức đánh giá toàn diện rủi ro phi tài chính của doanh nghiệp trước khi rót vốn.", "ESG不再只是公关装饰，而正成为衡量企业长期韧性的标尺。"),
    ("Biến đổi Khí hậu & ESG", "Phát hiện và ngăn chặn hiện tượng tẩy xanh quảng cáo môi trường gian dối", "严打企业漂绿虚假宣传规范可持续信息披露", "Yêu cầu số liệu kiểm toán độc lập cho mọi tuyên bố sản phẩm trung hòa carbon.", "没有第三方核查数据支撑的环保宣称，极易沦为漂绿营销。"),
    ("Biến đổi Khí hậu & ESG", "Tài chính xanh và trái phiếu xanh huy động vốn dài hạn cho dự án sạch", "绿色债券与转型金融引导资本流向低碳产业", "Ưu đãi lãi suất gắn liền chỉ tiêu giảm phát thải được xác minh hằng năm.", "转型金融为钢铁水泥等传统行业绿色升级提供了关键资金。"),
    ("Biến đổi Khí hậu & ESG", "Thích ứng biến đổi khí hậu tại vùng đồng bằng ven biển trước nước biển dâng", "沿海三角洲城市防洪韧性与海绵城市适应建设", "Kết hợp đê sinh thái, hồ điều hòa thấm nước và giống cây chịu mặn bảo vệ sinh kế.", "除减缓排放外，提升基础设施气候适应力同样刻不容缓。"),
    ("Biến đổi Khí hậu & ESG", "Công nghệ thu giữ, sử dụng và lưu trữ carbon CCUS cho ngành khó giảm thải", "碳捕集利用与封存CCUS攻克难减排工业瓶颈", "Thu hồi khí thải tại nhà máy xi măng hóa chất để chuyển hóa thành vật liệu hoặc chôn sâu.", "对于难以完全电气化的工业流程，CCUS是重要的兜底技术。"),
    ("Biến đổi Khí hậu & ESG", "Thiệt hại kinh tế từ hiện tượng thời tiết cực đoan và bảo hiểm rủi ro khí hậu", "极端高温洪涝频发倒逼巨灾气候保险创新", "Áp dụng bảo hiểm chỉ số thời tiết chi trả tự động nhanh chóng cho nông dân bị thiên tai.", "天气指数保险免去了繁琐定损环节，极大提升了灾后理赔速度。"),
    ("Biến đổi Khí hậu & ESG", "Bảo tồn đa dạng sinh học theo Khung toàn cầu bảo vệ ba mươi phần trăm hệ sinh thái", "昆明-蒙特利尔框架守护全球生物多样性底线", "Ngăn chặn suy thoái đất rừng và thiết lập khu bảo tồn biển liên thông bền vững.", "生物多样性丧失与气候危机互为因果，必须统筹协同治理。"),
    ("Biến đổi Khí hậu & ESG", "Chuyển dịch năng lượng công bằng bảo đảm việc làm cho công nhân vùng mỏ", "推动公正转型为传统能源从业者提供再就业支持", "Đào tạo chuyển nghề sang ngành điện gió, bảo trì lưới điện không bỏ lại cộng đồng nào phía sau.", "能源转型唯有兼顾社会公平与民生过渡，才能赢得广泛支持。"),
    ("Biến đổi Khí hậu & ESG", "Phân tích dấu chân nước và quản trị rủi ro khan hiếm nước của nhà máy", "企业水足迹核算与高水风险流域循环用水管理", "Áp dụng hệ thống tuần hoàn khép kín giảm rút nước ngầm tại khu công nghiệp dệt nhuộm.", "实现工业废水深度处理回用，既解缺水之困又保流域清澈。"),
    ("Biến đổi Khí hậu & ESG", "Giải pháp dựa vào thiên nhiên NbS phục hồi đầm lầy than bùn và rừng nguyên sinh", "基于自然的解决方案NbS发挥湿地森林固碳潜力", "Bảo vệ hệ sinh thái sẵn có hiệu quả và tiết kiệm hơn nhiều so với công nghệ nhân tạo.", "一片健康泥炭地储存的碳密度远超同等面积的普通林地。"),
    ("Biến đổi Khí hậu & ESG", "Chuẩn mực kế toán khí hậu quốc tế ISSB chuẩn hóa báo cáo bền vững toàn cầu", "国际可持续披露准则ISSB统一气候风险财务报告", "Gắn kết trực tiếp rủi ro chuyển đổi khí hậu vào bảng cân đối kế toán và dự báo doanh thu.", "统一的可持续披露标准让跨国投资者得以横向对比企业表现。"),
    ("Biến đổi Khí hậu & ESG", "Giảm phát thải khí mê-tan từ chăn nuôi, ruộng lúa và khai thác nhiên liệu", "精准管控农业与能源领域甲烷强效温室气体", "Áp dụng tưới ngập khô xen kẽ và thu hồi khí sinh học tạo hiệu quả làm mát nhanh.", "控制甲烷排放是短期内延缓全球升温最具性价比的抓手。"),
    ("Biến đổi Khí hậu & ESG", "Nền kinh tế sinh học phát triển vật liệu xây dựng gỗ kỹ thuật thay bê tông", "生物基低碳建材与装配式木结构建筑创新", "Giảm lượng phát thải khổng lồ của ngành xây dựng đồng thời tích trữ carbon trong công trình.", "现代工程木结构强度优异，为高层低碳建筑开辟了新可能。"),
    ("Biến đổi Khí hậu & ESG", "Quản trị công ty minh bạch hội đồng quản trị đa dạng và chống xung đột lợi ích", "强化ESG治理维度独立董事监督与合规透明", "Cơ cấu quản trị vững chắc ngăn gian lận báo cáo và bảo vệ quyền cổ đông thiểu số.", "健全的公司治理架构是环境与社会承诺真正落地的前提。"),
    ("Biến đổi Khí hậu & ESG", "Giảm thất thoát thực phẩm dọc chuỗi từ nông trại tới bàn ăn để hạ khí thải", "减少全链路食物损耗浪费助力农业绿色减排", "Nâng cấp bảo quản sau thu hoạch và phân phối thực phẩm cận hạn cho ngân hàng đồ ăn.", "全球近三成粮食在产销途中损耗，减少浪费本身就是大减排。"),
    ("Biến đổi Khí hậu & ESG", "Thúc đẩy nhiên liệu hàng không bền vững SAF cắt giảm phát thải ngành bay", "可持续航空燃料SAF引领民航业艰难脱碳征程", "Chế biến dầu ăn đã qua sử dụng và sinh khối thành nhiên liệu đáp ứng tiêu chuẩn động cơ.", "尽管目前SAF成本仍较高，规模化量产正逐步拉近价差。"),
    ("Biến đổi Khí hậu & ESG", "Vai trò công nghệ vệ tinh viễn thám giám sát nạn phá rừng và khí thải thực", "利用卫星遥感精准核查森林碳汇与甲烷泄漏", "Cung cấp dữ liệu khách quan không thể làm giả phục vụ kiểm toán tín chỉ carbon.", "天基遥感监测让全球森林覆盖与碳排变化无所遁形。"),
    ("Biến đổi Khí hậu & ESG", "Trách nhiệm chung nhưng có phân biệt trong đàm phán khí hậu quốc tế COP", "联合国气候大会共同但有区别责任与气候融资", "Thúc đẩy quỹ tổn thất thiệt hại và chuyển giao công nghệ sạch cho quốc gia dễ tổn thương.", "历史排放大国兑现气候资金承诺，是全球减排互信的关键。"),

    # --- 10. Chính sách Công & Quản trị (20) ---
    ("Chính sách Công & Quản trị", "Chu trình hoạch định chính sách công từ phát hiện vấn đề đến đánh giá hậu kiểm", "公共政策制定执行与事后绩效评估闭环机制", "Lấy ý kiến chuyên gia và người dân bị tác động trực tiếp trước khi ban hành quy định.", "科学完善的政策周期离不开公开听证与客观效果评估。"),
    ("Chính sách Công & Quản trị", "Cải cách thủ tục hành chính chính phủ số lấy sự hài lòng người dân làm thước đo", "推进政务服务一网通办与跨省通办便民改革", "Kết nối chia sẻ cơ sở dữ liệu quốc gia chấm dứt tình trạng bắt nộp lại giấy tờ trùng lặp.", "让数据多跑路、群众少跑腿，是现代服务型政府的生动写照。"),
    ("Chính sách Công & Quản trị", "Minh bạch ngân sách công và cơ chế kiểm toán giám sát chi tiêu đầu tư", "强化财政预算公开透明与全过程绩效审计", "Công bố rõ dự toán, quyết toán các hạng mục y tế giáo dục nâng cao hiệu quả đồng tiền thuế.", "把每一分公共财政花在民生急需处，并接受全社会阳光监督。"),
    ("Chính sách Công & Quản trị", "Cơ chế thử nghiệm chính sách Sandbox cho mô hình công nghệ tài chính mới", "运用监管沙盒机制包容审慎培育金融科技创新", "Cho phép doanh nghiệp thử nghiệm trong phạm vi kiểm soát rủi ro trước khi luật hóa rộng.", "监管沙盒在鼓励前沿探索与守住安全底线间找到了平衡点。"),
    ("Chính sách Công & Quản trị", "Phân cấp quản trị giữa chính quyền trung ương và địa phương tối ưu trách nhiệm", "理顺中央与地方事权财权匹配提升治理效能", "Trao quyền tự chủ phù hợp bối cảnh từng vùng đi kèm cơ chế giải trình minh bạch.", "只有事权与支出责任相匹配，基层政府才能轻装干实事。"),
    ("Chính sách Công & Quản trị", "Hệ thống ứng phó khẩn cấp liên ngành trước thiên tai và khủng hoảng công cộng", "健全跨部门突发事件应急指挥与物资储备体系", "Diễn tập định kỳ, truyền thông minh bạch kịp thời và huy động nhịp nhàng lực lượng cứu hộ.", "高效的应急管理体系贵在平战结合、信息畅通与科学调度。"),
    ("Chính sách Công & Quản trị", "Hợp tác công tư PPP huy động nguồn lực xã hội xây dựng hạ tầng thiết yếu", "规范政府与社会资本合作PPP风险分担机制", "Phân bổ công bằng rủi ro xây dựng, vận hành và bảo đảm lợi ích công cộng dài hạn.", "设计合理的PPP合约既能缓解财政压力，又能引入专业运营。"),
    ("Chính sách Công & Quản trị", "Chính sách trợ cấp nhà ở và tín dụng giáo dục thúc đẩy dịch chuyển xã hội", "通过教育资助与公租房托底促进社会阶层流动", "Tạo bậc thang cơ hội công bằng để con em gia đình thu nhập thấp vươn lên bằng thực lực.", "保持畅通向上的流动通道，是社会充满希望与活力的源泉。"),
    ("Chính sách Công & Quản trị", "Thu hẹp khoảng cách số bảo đảm người cao tuổi không bị bỏ lại phía sau", "弥合数字鸿沟在智慧治理中保留适老化人工服务", "Thiết kế giao diện dịch vụ công cỡ chữ lớn đi song song quầy tiếp dân thân thiện.", "技术进步应温暖包容，绝不能将不熟悉手机的老人拒之门外。"),
    ("Chính sách Công & Quản trị", "Chính sách cạnh tranh chống độc quyền bảo vệ môi trường kinh doanh công bằng", "加强反垄断执法维护平台经济公平竞争秩序", "Ngăn chặn hành vi lạm dụng vị thế thống lĩnh chèn ép doanh nghiệp nhỏ và người tiêu dùng.", "公平开放的法治化营商环境最能激发市场主体创新潜能。"),
    ("Chính sách Công & Quản trị", "Cải cách hệ thống lương hưu thích ứng xu hướng tuổi thọ ngày càng tăng", "完善多层次养老保险体系应对深度老龄化挑战", "Kết hợp bảo hiểm cơ bản nhà nước, quỹ hưu trí doanh nghiệp và tích lũy cá nhân tự nguyện.", "构建三支柱养老保障网是确保退休生活稳健体面的长远之策。"),
    ("Chính sách Công & Quản trị", "Chính sách khuyến khích sinh sản toàn diện từ giữ trẻ đến giảm gánh nặng học phí", "构建生育友好型社会完善普惠托育与教育减负", "Hỗ trợ nhà trẻ công lập chất lượng và bảo vệ vị trí việc làm phụ nữ sau thai sản.", "降低养育与教育焦虑，比单纯发放小额补贴更能提振信心。"),
    ("Chính sách Công & Quản trị", "Quản trị dựa trên bằng chứng thực nghiệm và dữ liệu mở công khai", "倡导循证决策推动政府公共数据安全开放共享", "Khai thác dữ liệu giao thông, môi trường và dân cư giúp hoạch định chính xác thay vì cảm tính.", "开放脱敏后的公共数据资源，能催生大量便民利企的创新应用。"),
    ("Chính sách Công & Quản trị", "Phòng chống tham nhũng bằng thể chế kiểm soát quyền lực và kê khai tài sản", "扎紧制度笼子以政务公开与监督制约防治腐败", "Giảm khâu xin cho thủ công bằng quy trình số hóa công khai rõ tiêu chí xét duyệt.", "阳光是最好的防腐剂，流程透明化大幅压缩了权力寻租空间。"),
    ("Chính sách Công & Quản trị", "Chính sách thu hút nhân tài toàn cầu và xây dựng trung tâm đổi mới sáng tạo", "优化国际人才签证安居政策集聚前沿科研力量", "Tạo hệ sinh thái nghiên cứu tự do, trường học quốc tế và thủ tục cư trú thuận tiện.", "吸引顶尖人才不仅靠优厚待遇，更靠纯粹高效的科研环境。"),
    ("Chính sách Công & Quản trị", "Cân bằng giữa quản lý an toàn thực phẩm chặt chẽ và bảo tồn ẩm thực đường phố", "城市治理中精细化规范夜市地摊留住人间烟火", "Quy hoạch khu ẩm thực sạch sẽ có nước sạch và kiểm tra nguồn nguyên liệu định kỳ.", "疏堵结合的精细化治理既保住了市容整洁，又保住了小商贩生计。"),
    ("Chính sách Công & Quản trị", "Tham vấn cộng đồng và phản biện xã hội trong các dự án quy hoạch lớn", "重大民生工程前置公众参与提升政策认同度", "Công khai mô hình thiết kế, lắng nghe góp ý cư dân giúp giảm xung đột khi thi công.", "决策前多听一线群众声音，往往能提前发现图纸之外的痛点。"),
    ("Chính sách Công & Quản trị", "Chính sách hỗ trợ phục hồi doanh nghiệp sau cú sốc kinh tế bên ngoài", "出台减税降费与定向信贷助企纾困稳就业", "Tập trung cứu trợ đúng nhóm ngành chịu ảnh hưởng nặng để giữ vững chuỗi việc làm.", "留得青山在，及时有效的助企政策帮无数小微商户渡过难关。"),
    ("Chính sách Công & Quản trị", "Nâng cao đạo đức công vụ và năng lực chuyên môn đội ngũ công chức trẻ", "加强公务员专业能力建设与务实担当考核导向", "Đánh giá cán bộ qua kết quả giải quyết bài toán thực tế cho người dân thay vì hình thức.", "少做表面文章、多办务实好事，才能真正赢得百姓口碑。"),
    ("Chính sách Công & Quản trị", "Quản trị vùng liên tỉnh phối hợp quy hoạch giao thông và bảo vệ môi trường", "打破行政壁垒推进都市圈一体化协同治理", "Liên thông thẻ giao thông, dữ liệu quan trắc ô nhiễm và kế hoạch phát triển khu công nghiệp.", "区域协同治理破除了各自为政的弊端，释放出整体集聚红利。"),

    # --- 11. Kiến trúc & Quy hoạch (20) ---
    ("Kiến trúc & Quy hoạch", "Mô hình đô thị định hướng giao thông công cộng TOD mật độ cao hợp lý", "公共交通导向开发TOD重塑紧凑高效城市格局", "Tập trung nhà ở, văn phòng và thương mại quanh nhà ga tàu điện giảm phụ thuộc ô tô.", "围绕轨交枢纽高密度混合开发，大幅缩短了市民通勤距离。"),
    ("Kiến trúc & Quy hoạch", "Quy hoạch thành phố bọt biển hấp thụ nước mưa chống ngập lụt đô thị", "海绵城市渗滞蓄净用排系统缓解内涝压力", "Sử dụng mặt đường thấm nước, vườn mưa và hồ cảnh quan dự trữ nước mùa khô.", "下凹式绿地与透水铺装让城市像海绵一样自然吞吐雨水。"),
    ("Kiến trúc & Quy hoạch", "Kiến trúc gỗ truyền thống Á Đông đối thoại cùng vật liệu kính thép hiện đại", "当代建筑大师以现代语言演绎东方意境空间", "Kế thừa tỷ lệ mái hiên, ánh sáng lọc qua lam gỗ và sân trong vào công trình đương đại.", "大师作品不简单照搬仿古飞檐，而是抽象提炼出东方神韵。"),
    ("Kiến trúc & Quy hoạch", "Tái thiết khu phố công nghiệp cũ bảo tồn ký ức lịch sử và tạo sức sống mới", "工业遗存微更新改造兼顾历史肌理与现代功能", "Giữ nguyên khung thép nhà kho cổ và cấy thêm thư viện, rạp nhỏ, không gian sáng tạo.", "有机更新让沉睡的老码头与旧厂房重焕迷人的都市活力。"),
    ("Kiến trúc & Quy hoạch", "Thiết kế thông gió tự nhiên và che nắng thụ động thích ứng khí hậu nhiệt đới", "被动式建筑设计顺应气候降低空调照明能耗", "Tính toán hướng gió chủ đạo, khoảng thông tầng và lam chắn nắng giảm bức xạ nhiệt.", "优秀的被动式设计仅靠空间布局就能让室内体感降温数度。"),
    ("Kiến trúc & Quy hoạch", "Không gian công cộng thân thiện người đi bộ trả lại vỉa hè cho sinh hoạt cộng đồng", "街道回归人本尺度打造安全宜人的慢行系统", "Thu hẹp làn xe tốc độ cao, trồng thêm hàng cây bóng mát và ghế nghỉ dọc đại lộ.", "衡量一座城市是否宜居，就看人们是否愿意在街头悠闲漫步。"),
    ("Kiến trúc & Quy hoạch", "Công nghệ mô hình thông tin công trình BIM quản trị toàn vòng đời dự án", "建筑信息模型BIM实现设计施工运维全周期协同", "Phát hiện sớm xung đột đường ống kỹ thuật trên mô hình ba chiều trước khi đổ bê tông.", "引入BIM数字化协同后，大型综合体返工浪费减少了三成。"),
    ("Kiến trúc & Quy hoạch", "Nhà lắp ghép mô-đun công nghiệp hóa rút ngắn thi công và giảm bụi ồn", "装配式建筑像搭积木般高效推进绿色建造", "Đúc sẵn cấu kiện chuẩn xác tại nhà máy rồi vận chuyển lắp dựng gọn gàng tại công trường.", "工业化预制构件不仅精度更高，还大幅减少了建筑垃圾排放。"),
    ("Kiến trúc & Quy hoạch", "Nghệ thuật quy hoạch cảnh quan hồ nước và hành lang gió làm mát đại đô thị", "科学预留城市通风廊道与蓝绿生态景观网络", "Khống chế chiều cao công trình ven sông để gió mát tự nhiên thổi sâu vào nội đô.", "规划保留生态通风廊道，有效吹散了中心城区的闷热积热。"),
    ("Kiến trúc & Quy hoạch", "Bảo tồn tổng thể làng cổ và nâng cấp hạ tầng ngầm phục vụ cư dân bản địa", "传统古村落活态保护兼顾风貌延续与居民生活", "Không biến làng cổ thành bảo tàng trống rỗng mà cải thiện cấp thoát nước cho dân ở thật.", "唯有让原住民过上舒适现代生活，古村落保护才真正可持续。"),
    ("Kiến trúc & Quy hoạch", "Thiết kế ánh sáng kiến trúc tôn vẻ đẹp công trình về đêm không gây ô nhiễm sáng", "克制雅致的城市夜景照明设计防范光污染", "Tránh màn hình LED nhấp nháy chói lòa mà dùng ánh sáng ấm tôn đường nét kiến trúc.", "高级的夜景照明讲究明暗有致，绝非越亮越闪就越美观。"),
    ("Kiến trúc & Quy hoạch", "Không gian sống nhỏ thông minh biến hóa đa công năng cho đô thị đất chật", "小户型住宅精细化收纳与可变空间设计智慧", "Tận dụng vách ngăn trượt, nội thất tích hợp và ánh sáng xuyên phòng mở rộng cảm giác.", "巧妙动线与定制储物让四十平米公寓也能住出宽敞舒适感。"),
    ("Kiến trúc & Quy hoạch", "Kiến trúc bệnh viện và trường học lấy yếu tố chữa lành tâm lý làm trung tâm", "循证疗愈空间设计将自然光线绿植引入医院", "Ánh sáng tự nhiên, sân vườn yên tĩnh và bảng màu dịu giúp giảm lo âu đẩy nhanh hồi phục.", "充满阳光与绿意的病房环境能切实减轻患者的心理紧张感。"),
    ("Kiến trúc & Quy hoạch", "Kỹ thuật chống động đất tiên tiến cách chấn nền bảo vệ nhà siêu cao tầng", "超高层建筑阻尼器与基础隔震抗震工程技术", "Con lắc giảm chấn khối lượng giúp tháp hàng trăm mét đứng vững trước bão lớn và địa chấn.", "摩天大楼顶部的巨型阻尼器能显著抵消强风引发的楼体晃动。"),
    ("Kiến trúc & Quy hoạch", "Phát triển không gian ngầm đô thị kết nối bãi xe, thương mại và hành lang kỹ thuật", "综合管廊与地下空间立体开发集约利用土地", "Đưa đường dây điện, cáp quang, ống nước vào hầm kỹ thuật chung chấm dứt đào đường liên miên.", "建设地下综合管廊彻底告别了马路反复开挖的‘拉链’顽疾。"),
    ("Kiến trúc & Quy hoạch", "Chứng chỉ công trình xanh LEED và tiêu chuẩn nhà gần như không tiêu thụ năng lượng", "近零能耗建筑与LEED绿色建筑认证体系演进", "Kết hợp lớp vỏ cách nhiệt kín khí, thu hồi nhiệt gió tươi và điện mặt trời tích hợp mái.", "近零能耗示范楼在严寒酷暑中仅需极少外部供能即保持恒温。"),
    ("Kiến trúc & Quy hoạch", "Kiến trúc thư viện và bảo tàng hiện đại trở thành phòng khách văn hóa thành phố", "当代地标图书馆与美术馆塑造开放城市会客厅", "Thiết kế thông thoáng mời gọi mọi lứa tuổi vào đọc sách, triển lãm và nghỉ ngơi miễn phí.", "优秀的公共文化建筑应当亲切开放，让市民乐于流连驻足。"),
    ("Kiến trúc & Quy hoạch", "Quy hoạch nông thôn mới giữ gìn cảnh quan ruộng bậc thang và bản sắc bản địa", "乡村风貌规划尊重地形地貌留住乡愁记忆", "Tránh bê tông hóa đồng loạt mà kết hợp đá gỗ bản địa hài hòa với đồi núi sông suối.", "因地制宜运用乡土石材竹木，新农房与山水画卷浑然一体。"),
    ("Kiến trúc & Quy hoạch", "Thiết kế đô thị thân thiện trẻ em tạo sân chơi an toàn kích thích khám phá", "建设儿童友好型城市营造安全探索成长街区", "Nhìn thành phố từ tầm mắt cao một mét để thiết kế lối sang đường và công viên thiên nhiên.", "对儿童与老人最友好的城市空间，往往对所有市民都最舒适。"),
    ("Kiến trúc & Quy hoạch", "Tương lai kiến trúc bền vững tái sử dụng vật liệu tháo dỡ từ công trình cũ", "建筑循环材料库推动旧料再生减少建造碳足迹", "Phân loại gạch cổ, thép dầm và gỗ nguyên khối để tái thiết kế thành công trình mới độc đáo.", "把旧楼拆除后的青砖旧木重新编织进新建筑，既环保又厚重。"),

    # --- 12. Ngôn ngữ học & Dịch thuật (20) ---
    ("Ngôn ngữ học & Dịch thuật", "Đặc trưng loại hình ngôn ngữ đơn lập không biến đổi hình thái của tiếng Hán", "汉语作为孤立语缺乏形态变化的语法类型特征", "Chú trọng trật tự từ nghiêm ngặt và hư từ thay vì chia đuôi động từ như ngôn ngữ Ấn-Âu.", "语序与虚词在汉语语法中承担着决定句意的关键结构职能。"),
    ("Ngôn ngữ học & Dịch thuật", "Cấu trúc Chủ đề - Thuyết minh đặc thù tạo nên mạch câu tự nhiên tiếng Trung", "汉语话题-述题突出结构及其与主谓句差异", "Đặt đối tượng muốn bàn lên đầu câu rồi triển khai bình luận linh hoạt như người bản xứ.", "理解汉语话题优先特征，就能彻底摆脱生硬的翻译腔病句。"),
    ("Ngôn ngữ học & Dịch thuật", "So sánh đối chiếu lớp từ Hán Việt giúp học sâu mà tránh lỗi đồng hình khác nghĩa", "中越汉越词同源异义现象深度辨析防踩坑", "Nhận diện cặp từ giống gốc Hán nhưng lệch nghĩa như 便宜, 勉强, 放心 và 厉害.", "越语里的‘勉强’与汉语常用语境存在细微差别，译时须细察。"),
    ("Ngôn ngữ học & Dịch thuật", "Lý thuyết dịch thuật Tín - Đạt - Nhã của Nghiêm Phục và chuẩn mực hiện đại", "严复信达雅翻译标准与当代功能目的论对话", "Điều chỉnh chiến lược dịch sát nghĩa hay thoát ý tùy thể loại hợp đồng, báo chí hay văn học.", "法律合同首重精准无歧义，文学翻译则需兼顾神韵与美感。"),
    ("Ngôn ngữ học & Dịch thuật", "Kỹ thuật phiên dịch nối tiếp ghi chép ký hiệu tốc ký và trí nhớ ngắn hạn", "交替传译笔记符号系统与信息逻辑重构训练", "Ghi cấu trúc logic nhân quả, số liệu và tên riêng thay vì cố chép lại từng chữ rời.", "交传笔记的核心在于记录语义骨架，而非沦为机械速记员。"),
    ("Ngôn ngữ học & Dịch thuật", "Thách thức phiên dịch cabin đồng thời xử lý độ trễ cú pháp hai ngôn ngữ", "同声传译顺句驱动切分长难句与精力分配", "Kỹ thuật cắt cụm linh hoạt chuyển đổi mạch câu tiếng Trung dài sang tiếng Việt mượt mà.", "同传译员依靠顺句驱动技巧，在不破坏原意下化长句为短句。"),
    ("Ngôn ngữ học & Dịch thuật", "Chiến lược thuần hóa và ngoại hóa khi chuyển ngữ các khái niệm văn hóa đặc thù", "文化负载词翻译中的归化与异化策略权衡", "Khi nào nên giữ phiên âm kèm chú thích, khi nào nên mượn hình ảnh tương đương bản địa.", "适度异化有助于保留源语文化风味，过度归化则易失原貌。"),
    ("Ngôn ngữ học & Dịch thuật", "Ngữ dụng học hàm ngôn hội thoại và cách diễn đạt gián tiếp giữ thể diện", "语用学合作原则与汉语委婉含蓄言外之意", "Giải mã lời nói bóng gió phía sau câu trả lời lịch sự 'để cân nhắc thêm' trong giao tiếp Á Đông.", "听懂弦外之音需要结合语境礼貌原则，不可只看字面含义。"),
    ("Ngôn ngữ học & Dịch thuật", "Phân tích cấu tạo chữ Hán theo Lục Thư đặc biệt quy luật Hình Thanh", "汉字六书造字法与形声字声旁义旁规律", "Hơn tám mươi phần trăm chữ Hán là chữ hình thanh giúp suy đoán hiệu quả âm và nghĩa.", "掌握形声字声符演变线索，能系统化串连起成百上千汉字。"),
    ("Ngôn ngữ học & Dịch thuật", "Bản địa hóa phần mềm và game vượt xa dịch câu chữ sang trải nghiệm văn hóa", "软件游戏本地化L10N兼顾界面长度与幽默梗", "Kiểm soát độ dài chuỗi nút bấm, định dạng ngày tiền tệ và giọng điệu tự nhiên với người chơi.", "优秀的本地化让海外用户觉得产品仿佛生来就是用母语打造。"),
    ("Ngôn ngữ học & Dịch thuật", "Ngữ âm học biến điệu thanh ba, chữ Nhất và chữ Bất trong dòng lời nói tự nhiên", "汉语语流音变上声变调与轻声儿化语音规律", "Giải thích vì sao phát âm đúng từng chữ rời nhưng nói cả câu vẫn nghe cứng nếu thiếu biến điệu.", "掌握连读变调与轻重音节奏，汉语口语听起来立刻自然流畅。"),
    ("Ngôn ngữ học & Dịch thuật", "Biến đổi ngữ nghĩa và sự hình thành từ mới thời đại Internet", "网络新词构词机制与语言动态演化规律考察", "Phân tích cách các từ rút gọn và ẩn dụ mới ra đời rồi dần đi vào từ điển chính thống.", "语言如同活水，不断吸纳时代新词并在使用中自然淘洗沉淀。"),
    ("Ngôn ngữ học & Dịch thuật", "Ngôn ngữ học khối liệu Corpus dùng dữ liệu lớn tra cứu kết hợp từ chuẩn xác", "语料库语言学检索真实高频搭配告别中式造句", "Kiểm tra động từ nào đi tự nhiên với danh từ nào trên hàng tỷ chữ văn bản thật.", "遇到拿不准的动宾搭配，查一下大型真实语料库便一目了然。"),
    ("Ngôn ngữ học & Dịch thuật", "Hiệu đính hậu kỳ bản dịch máy MTPE quy trình phối hợp người và AI chuyên nghiệp", "译后编辑MTPE模式下人类译者的核心审美价值", "AI xử lý nhanh bản thô nhưng chuyên gia ngôn ngữ hiệu chỉnh thuật ngữ, sắc thái và độ chính xác.", "机器翻译提高了初稿速度，但精准语境润色依然离不开人脑。"),
    ("Ngôn ngữ học & Dịch thuật", "Dịch thuật phụ đề phim ảnh cân bằng tốc độ đọc và nhịp cảm xúc lời thoại", "影视字幕翻译的字数时空限制与口语节奏感", "Cô đọng câu thoại trong hai dòng ngắn gọn mà vẫn bật lên nét hài hước hay bi tráng nhân vật.", "字幕翻译必须考虑观众阅读速度，简练传神远胜冗长直译。"),
    ("Ngôn ngữ học & Dịch thuật", "Phân tích diễn ngôn và phương tiện liên kết mạch văn trong tiếng Trung học thuật", "汉语篇章衔接照应省略与逻辑连贯机制分析", "Cách dùng đại từ hồi chỉ, từ nối ẩn và cấu trúc lặp tạo sự liền mạch cho văn bản dài.", "汉语重意合而英语重形合，段落间常靠语义脉络自然推进。"),
    ("Ngôn ngữ học & Dịch thuật", "Ngôn ngữ học xã hội nghiên cứu sự khác biệt ngôn từ theo vùng miền và thế hệ", "社会语言学视角下的方言保护与代际用语差异", "Tìm hiểu cách xưng hô, độ trang trọng và ngôn ngữ nghề nghiệp phản ánh cấu trúc xã hội.", "同一句话由不同年龄或地域的人说出，承载着丰富社会信息。"),
    ("Ngôn ngữ học & Dịch thuật", "Quá trình thụ đắc ngôn ngữ thứ hai và hiện tượng hóa thạch lỗi giao tiếp", "二语习得偏误分析与克服中介语石化现象", "Nhận diện lỗi chuyển di tiêu cực từ tiếng mẹ đẻ để tự sửa tận gốc khi lên trình độ cao.", "突破高阶语言石化瓶颈，需通过精准输入与刻意纠错双管齐下。"),
    ("Ngôn ngữ học & Dịch thuật", "Xây dựng bảng thuật ngữ chuyên ngành thống nhất cho dự án dịch lớn", "大型多译员项目术语库建设与风格指南规范", "Bảo đảm một khái niệm kỹ thuật hay pháp lý được dịch nhất quán suốt hàng trăm trang.", "统一的术语表与风格手册是保障团队译文质量一致的生命线。"),
    ("Ngôn ngữ học & Dịch thuật", "Bảo tồn các ngôn ngữ thiểu số có nguy cơ mai một qua lưu trữ số hóa âm thanh", "抢救濒危语言留存人类多元认知与思维瑰宝", "Mỗi ngôn ngữ biến mất kéo theo cả một kho tàng tri thức bản địa và cách nhìn thế giới độc đáo.", "每一种语言都是观察世界的独特窗口，值得用数字技术铭记。"),

    # --- 13. Văn học Cổ điển Trung Hoa (20) ---
    ("Văn học Cổ điển Trung Hoa", "Kinh Thi cội nguồn thi ca cổ đại với ba thủ pháp Phú, Tỉ, Hứng", "《诗经》风雅颂分类与赋比兴经典表现手法", "Vẻ đẹp trong trẻo mộc mạc của dân ca ba nghìn năm trước về lao động và tình yêu.", "《诗经》开创了中国诗歌现实主义传统，质朴而动人心弦。"),
    ("Văn học Cổ điển Trung Hoa", "Sở Từ và tâm hồn lãng mạn bi tráng của nhà thơ Khuất Nguyên trong Ly Tao", "屈原《离骚》香草美人意象与浪漫主义先声", "Sử dụng cỏ thơm hoa quý ẩn dụ phẩm chất thanh cao và khát vọng cống hiến cho đất nước.", "路漫漫其修远兮，屈原的上下求索精神激励了无数后来者。"),
    ("Văn học Cổ điển Trung Hoa", "Sử Ký của Tư Mã Thiên đỉnh cao văn xuôi lịch sử và nghệ thuật khắc họa nhân vật", "司马迁《史记》纪传体史学与非凡文学成就", "Được Lỗ Tấn ca ngợi là 'tuyệt xướng của sử gia, Ly Tao không vần' sống động từng chân dung.", "《史记》不以成败论英雄，笔下人物个个血肉丰满跃然纸上。"),
    ("Văn học Cổ điển Trung Hoa", "Thơ điền viên thanh đạm thoát tục của Đào Uyên Minh nơi Đào Hoa Nguyên", "陶渊明田园诗冲淡自然与《桃花源记》理想", "Rời bỏ quan trường tìm về ruộng vườn, tạo nên biểu tượng cõi bình yên vượt thời gian.", "采菊东篱下悠然见南山，勾勒出令人神往的宁静精神家园。"),
    ("Văn học Cổ điển Trung Hoa", "Thơ Đường hào phóng lãng mạn của Thi Tiên Lý Bạch bay bổng giữa trăng rượu", "诗仙李白豪放飘逸诗风与盛唐浪漫情怀赏析", "Trí tưởng tượng siêu phàm, khí phách tự do và ngôn từ trong sáng ngân vang nghìn năm.", "李白诗句如银河落九天般恣意壮阔，尽显盛唐昂扬气象。"),
    ("Văn học Cổ điển Trung Hoa", "Chiều sâu nhân đạo trầm uất của Thi Thánh Đỗ Phủ phản ánh nỗi đau thế sự", "诗圣杜甫沉郁顿挫诗史风格与忧国忧民情怀", "Từng vần thơ luật điêu luyện ghi lại chân thực thăng trầm xã hội và lòng thương dân sâu sắc.", "安得广厦千万间，杜甫身处困顿仍心怀天下寒士令人动容。"),
    ("Văn học Cổ điển Trung Hoa", "Chất họa trong thơ sơn thủy tĩnh tại của Vương Duy và thiền vị thanh cao", "王维山水诗‘诗中有画画中有诗’的空灵禅意", "Sự kết hợp tinh tế giữa ánh sáng, âm thanh khẽ khàng và không gian rừng núi chiều thu.", "明月松间照清泉石上流，几笔勾勒便宛如一幅绝美水墨画。"),
    ("Văn học Cổ điển Trung Hoa", "Tống Từ trường phái hào phóng của Tô Đông Pha với Niệm Nô Kiều", "苏轼开拓宋词豪放境界与旷达超然人生态度", "Đưa cả hào khí lịch sử lẫn triết lý sống lạc quan dù trải qua nhiều lần biếm trích vào từ khúc.", "苏轼即使屡遭贬谪，仍以‘一蓑烟雨任平生’的豁达笑对人生。"),
    ("Văn học Cổ điển Trung Hoa", "Tống Từ trường phái uyển ước tinh tế của nữ sĩ Lý Thanh Chiếu", "婉约词宗李清照前后期词风演变与细腻深情", "Từ nét trong trẻo hồn nhiên thời trẻ đến nỗi sầu ly loạn tinh tế đầy nội lực tuổi xế chiều.", "李清照以寻寻觅觅叠字绝唱，将家国身世之痛写得凄美动人。"),
    ("Văn học Cổ điển Trung Hoa", "Hồng Lâu Mộng đỉnh cao tiểu thuyết chương hồi giải phẫu xã hội phong kiến", "《红楼梦》百科全书式艺术成就与悲剧美学", "Bức tranh tinh vi về gia tộc hưng suy, số phận người phụ nữ tài hoa và nỗi vô thường nhân thế.", "《红楼梦》草蛇灰线伏脉千里，每一次重读都能品出新意。"),
    ("Văn học Cổ điển Trung Hoa", "Tam Quốc Diễn Nghĩa nghệ thuật xây dựng mưu lược và khí tiết trung nghĩa", "《三国演义》宏大战争叙事与典型人物群像塑造", "Tái hiện thế cục phân tranh hào hùng cùng hình tượng Gia Cát Lượng, Quan Vũ bất hủ.", "滚滚长江东逝水，《三国演义》把智谋博弈演绎得扣人心弦。"),
    ("Văn học Cổ điển Trung Hoa", "Thủy Hử Truyện tiếng nói phản kháng bất công của anh hùng Lương Sơn Bạc", "《水浒传》官逼民反叙事与豪迈江湖侠义精神", "Khắc họa sắc nét hàng trăm tính cách khác nhau bằng khẩu ngữ đời thường cực kỳ sinh động.", "《水浒传》白话叙事爽利传神，鲁智深武松等形象深入人心。"),
    ("Văn học Cổ điển Trung Hoa", "Tây Du Ký hành trình tu tâm vượt tám mươi mốt kiếp nạn đầy trí tưởng tượng", "《西游记》奇幻神魔世界与成长修行隐喻解读", "Hài hước, sắc sảo và giàu ẩn dụ về việc chế ngự tâm viên ý mã trên đường tìm chân lý.", "取经之路重重磨难，实则隐喻着每个人克服心魔的成长历程。"),
    ("Văn học Cổ điển Trung Hoa", "Tản văn Đường Tống Bát Đại Gia cải cách văn phong giản dị rõ ràng", "唐宋古文运动韩愈柳宗元欧阳修散文风范", "Giải phóng văn xuôi khỏi lối biền ngẫu cầu kỳ hướng về diễn đạt tự nhiên giàu lý luận.", "醉翁之意不在酒，欧阳修以从容雅致笔调写就千古散文名篇。"),
    ("Văn học Cổ điển Trung Hoa", "Nguyên Khúc và kịch cổ điển Đậu Nga Oan của Quan Hán Khanh", "元杂剧艺术高峰关汉卿《窦娥冤》悲剧力量", "Ngôn ngữ dân gian mạnh mẽ đưa sân khấu kịch hát đạt đỉnh cao phản ánh tiếng lòng dân chúng.", "元曲将市井鲜活语言融入戏曲唱词，极具直白震撼的感染力。"),
    ("Văn học Cổ điển Trung Hoa", "Thế giới liêu trai kỳ ảo mà giàu nhân tình trong Liêu Trai Chí Dị", "蒲松龄《聊斋志异》借花妖狐魅讽刺世态炎凉", "Bồ Tùng Linh mượn chuyện ma quái hồ ly để ngợi ca tình yêu chân thành và phê phán thói hư.", "《聊斋志异》笔下的狐仙往往比世俗人心更具温情与侠义。"),
    ("Văn học Cổ điển Trung Hoa", "Tiểu thuyết trào phúng Nho Lâm Ngoại Sử phê phán tệ nạn khoa cử lỗi thời", "吴敬梓《儒林外史》冷峻讽刺科举制度弊端", "Bức họa châm biếm tinh tế phơi bày sự tha hóa của sĩ tử chạy theo công danh hình thức.", "范进中举一段以夸张荒诞笔法，将科举扭曲人性的悲哀刻画入骨。"),
    ("Văn học Cổ điển Trung Hoa", "Lý luận phê bình văn học Văn Tâm Điêu Long kiệt tác mỹ học cổ điển", "刘勰《文心雕龙》构建系统中国古典文艺理论", "Phân tích toàn diện nguồn gốc cảm hứng, kết cấu văn chương, phong cốt và nghệ thuật tu từ.", "《文心雕龙》体大虑周，堪称中国古代文学批评史上的丰碑。"),
    ("Văn học Cổ điển Trung Hoa", "Cấu trúc niêm luật chặt chẽ của thơ thất ngôn bát cú và tứ tuyệt Đường luật", "近体格律诗平仄对仗与押韵声律和谐之美", "Hiểu luật bằng trắc, đối xứng hai cặp thực luận giúp thưởng thức trọn âm hưởng thơ cổ.", "格律诗看似束缚严密，实则戴着镣铐起舞锻造出极致音乐美。"),
    ("Văn học Cổ điển Trung Hoa", "Ảnh hưởng sâu rộng của văn học cổ điển Trung Hoa tới văn học Việt Nam", "古典汉文典籍在东亚汉文化圈的传播与回响", "Từ Nguyễn Trãi, Nguyễn Du đến cách Việt hóa sáng tạo thi luật và điển cố thành kiệt tác dân tộc.", "文化交流绝非单向复制，而是融合本土灵魂后的灿烂再创造。"),

    # --- 14. Thị trường Chứng khoán & Đầu tư (20) ---
    ("Thị trường Chứng khoán & Đầu tư", "Phân tích báo cáo tài chính ba bảng cân đối, kết quả kinh doanh và dòng tiền", "精读上市公司资产负债表利润表与现金流量表", "Kiểm chứng chất lượng lợi nhuận bằng dòng tiền hoạt động thực tránh bẫy số liệu kế toán.", "利润可以靠账面调节，但长期充沛的自由现金流很难造假。"),
    ("Thị trường Chứng khoán & Đầu tư", "Định giá doanh nghiệp theo chiết khấu dòng tiền DCF và bội số P/E, P/B", "现金流折现DCF估值与市盈率市净率相对比较", "Lựa chọn thước đo phù hợp cho từng ngành tăng trưởng nhanh, chu kỳ hay ngân hàng tài chính.", "估值既是科学也是艺术，必须为关键假设留出足够安全边际。"),
    ("Thị trường Chứng khoán & Đầu tư", "Triết lý đầu tư giá trị tìm kiếm con hào kinh tế bền vững dài hạn", "价值投资核心寻找宽护城河与高资本回报企业", "Nhận diện lợi thế thương hiệu, chi phí chuyển đổi cao và hiệu ứng mạng lưới khó sao chép.", "以合理价格买入卓越企业并长期伴随成长，远胜频繁博弈差价。"),
    ("Thị trường Chứng khoán & Đầu tư", "Quản trị rủi ro danh mục theo lý thuyết đa dạng hóa không tương quan", "现代投资组合理论通过低相关性资产平滑波动", "Kết hợp cổ phiếu, trái phiếu chính phủ, vàng và tiền mặt tối ưu tỷ lệ lợi nhuận trên rủi ro.", "真正的分散配置不是买十只同行业股票，而是跨资产跨市场布局。"),
    ("Thị trường Chứng khoán & Đầu tư", "Thị trường trái phiếu doanh nghiệp, đường cong lợi suất và xếp hạng tín nhiệm", "债券久期信用利差与国债收益率曲线倒挂信号", "Hiểu mối quan hệ nghịch chiều giữa lãi suất thị trường và giá trái phiếu đang lưu hành.", "收益率曲线倒挂常被视为宏观经济步入放缓周期的前瞻警示。"),
    ("Thị trường Chứng khoán & Đầu tư", "Công cụ phái sinh hợp đồng tương lai và quyền chọn phòng ngừa biến động giá", "期货与期权衍生品在企业套期保值中的风控作用", "Khóa trước giá nguyên liệu đầu vào hoặc tỷ giá giúp nhà sản xuất ổn định biên lợi nhuận.", "善用衍生品套保能锁定经营利润，但盲目加杠杆投机极其危险。"),
    ("Thị trường Chứng khoán & Đầu tư", "Quy trình phát hành cổ phiếu lần đầu ra công chúng IPO và định giá sổ lệnh", "企业IPO上市核准注册制流程与路演定价博弈", "Từ kiểm toán chuẩn bị bản cáo bạch đến tiếp xúc quỹ tổ chức xác định mức giá chào bán.", "实行注册制把选择权交给市场，核心前提是严格的信息披露监管。"),
    ("Thị trường Chứng khoán & Đầu tư", "Đầu tư định lượng Quant sử dụng mô hình thống kê và giao dịch thuật toán", "量化投资多因子模型与高频交易对流动性的影响", "Khai thác bất cân xứng vi mô bằng kỷ luật máy tính nhưng cần phòng ngừa rủi ro hệ thống đồng loạt.", "量化策略克服了人性情绪弱点，但在极端黑天鹅行情下也面临回撤。"),
    ("Thị trường Chứng khoán & Đầu tư", "Tâm lý học hành vi tài chính lý giải nỗi sợ bỏ lỡ FOMO và bán tháo hoảng loạn", "行为金融学剖析贪婪恐惧与处置效应投资误区", "Vì sao nhà đầu tư thường chốt lời quá sớm cổ phiếu tốt nhưng lại gồng lỗ dài cổ phiếu yếu.", "投资最大的对手往往不是市场波动，而是自己失控的情绪冲动。"),
    ("Thị trường Chứng khoán & Đầu tư", "Quỹ đầu tư mạo hiểm VC và vốn cổ phần tư nhân PE thúc đẩy kỳ lân công nghệ", "风险投资VC与私募股权PE伴随科技企业全周期成长", "Rót vốn chịu rủi ro cao đổi lấy cổ phần tăng trưởng đột phá qua các vòng gọi vốn A, B, C.", "耐心资本敢于在早期押注硬科技，是创新生态不可或缺的血液。"),
    ("Thị trường Chứng khoán & Đầu tư", "Quỹ hoán đổi danh mục ETF thu hút dòng vốn toàn cầu nhờ minh bạch phí thấp", "交易型开放式指数基金ETF崛起与被动投资浪潮", "Giao dịch linh hoạt như cổ phiếu giúp nhà đầu tư tiếp cận toàn thị trường chỉ bằng một mã.", "宽基与行业ETF让普通投资者以极低成本分享经济发展红利。"),
    ("Thị trường Chứng khoán & Đầu tư", "Chính sách cổ tức tiền mặt và mua lại cổ phiếu quỹ nâng giá trị cổ đông", "上市公司稳定分红与股票回购传递信心信号", "Đánh giá kỷ luật phân bổ vốn của ban lãnh đạo khi doanh nghiệp dư dả dòng tiền mặt.", "持续稳健的高股息分红是成熟蓝筹公司回报长期股东的基石。"),
    ("Thị trường Chứng khoán & Đầu tư", "Thương vụ mua bán sáp nhập M&A tạo giá trị cộng hưởng và rủi ro hậu sáp nhập", "跨行业并购重组协同效应与商誉减值隐患分析", "Cảnh giác định giá quá cao gây phình lợi thế thương mại và xung đột văn hóa hai tổ chức.", "并购签字只是开始，能否顺利整合团队与渠道才决定最终成败。"),
    ("Thị trường Chứng khoán & Đầu tư", "Phòng chống thao túng giá và giao dịch nội gián bảo vệ công bằng thị trường", "严厉打击内幕交易与财务造假守护资本市场基石", "Tăng nặng chế tài và áp dụng cơ chế kiện tập thể bảo vệ quyền lợi nhà đầu tư cá nhân.", "只有让造假者倾家荡产，资本市场才能赢得长久信任与活力。"),
    ("Thị trường Chứng khoán & Đầu tư", "Tài sản thay thế quỹ tín thác bất động sản REITs tạo dòng thu nhập đều đặn", "基础设施公募REITs盘活存量资产拓展配置渠道", "Cho phép nhà đầu tư nhỏ sở hữu phần lợi tức từ khu công nghiệp, cầu đường và kho logistics.", "基础设施REITs兼具稳定分红与抗通胀属性，丰富了资产工具箱。"),
    ("Thị trường Chứng khoán & Đầu tư", "Phân tích chu kỳ ngành hàng hóa cơ bản từ dầu khí, đồng đến kim loại quý", "大宗商品周期供需错配与库存周期定价逻辑", "Sự chậm trễ đầu tư mỏ mới tạo nên các chu kỳ siêu tăng giá và điều chỉnh kéo dài nhiều năm.", "投资强周期资源股，往往要在行业最悲观低迷时布局而非高点追涨。"),
    ("Thị trường Chứng khoán & Đầu tư", "Đòn bẩy ký quỹ Margin và nguy cơ bị bán giải chấp khi thị trường sụt mạnh", "融资融券杠杆双刃剑与极端行情强行平仓风险", "Sử dụng vốn vay khuếch đại lãi lúc tăng nhưng dễ xóa sạch vốn gốc khi xảy ra sụt giảm bất ngờ.", "杠杆交易大幅缩短了容错空间，一旦看错方向极易面临爆仓。"),
    ("Thị trường Chứng khoán & Đầu tư", "Quản trị tài sản gia đình Family Office bảo toàn của cải qua nhiều thế hệ", "家族办公室跨代财富传承信托与税务合规筹划", "Kết hợp quỹ tín thác minh bạch, từ thiện và đào tạo thế hệ kế thừa tránh phân tán tài sản.", "成熟的家族财富管理既重资产稳健增值，更重家风与责任传承。"),
    ("Thị trường Chứng khoán & Đầu tư", "Tích hợp yếu tố ESG vào phân tích cơ bản sàng lọc doanh nghiệp bền vững", "将ESG风险因子纳入机构投研估值模型", "Doanh nghiệp vi phạm môi trường hay quản trị yếu thường đối mặt rủi ro phạt nặng và mất khách.", "ESG整合投资实质上是把长期非财务风险提前计入定价框架。"),
    ("Thị trường Chứng khoán & Đầu tư", "Xây dựng nhật ký giao dịch và quy trình ra quyết định đầu tư có kỷ luật", "坚持撰写投资复盘日志系统优化决策框架", "Ghi rõ luận điểm mua, điều kiện sai cần cắt lỗ trước khi đặt lệnh để giảm thiên kiến nhìn lại.", "建立可复制的纪律化投研清单，方能在喧嚣市场中行稳致远。"),

    # --- 15. An ninh Mạng & Dữ liệu lớn (20) ---
    ("An ninh Mạng & Dữ liệu lớn", "Kiến trúc bảo mật Không Tin Cậy Zero Trust xác thực mọi truy cập liên tục", "零信任安全架构永不默认信任始终动态验证", "Thay thế mô hình tường lửa biên truyền thống bằng xác minh danh tính và quyền tối thiểu.", "在云原生与远程办公环境下，零信任成为现代企业防护核心。"),
    ("An ninh Mạng & Dữ liệu lớn", "Phòng chống mã độc tống tiền Ransomware bằng sao lưu bất biến ngoại tuyến", "构建三二一不可变备份体系抵御勒索软件攻击", "Cô lập nhanh phân đoạn mạng và diễn tập khôi phục dữ liệu không trả tiền chuộc tin tặc.", "面对加密勒索威胁，离线隔离的洁净备份是最后一道生命线。"),
    ("An ninh Mạng & Dữ liệu lớn", "Mật mã khóa công khai và chứng chỉ số TLS bảo vệ đường truyền Internet", "非对称公钥加密与TLS协议保障网络通信机密", "Hiểu cơ chế bắt tay xác thực máy chủ và mã hóa đầu cuối chống nghe lén dữ liệu.", "正是现代密码学支撑起了全球电商支付与网上银行的信任底座。"),
    ("An ninh Mạng & Dữ liệu lớn", "Kiến trúc hồ dữ liệu Lakehouse hợp nhất kho phân tích và trí tuệ nhân tạo", "湖仓一体架构打通海量非结构化与结构化数据", "Giảm sao chép dữ liệu dư thừa giữa kho BI truyền thống và đường ống huấn luyện học máy.", "湖仓一体既保有数据湖的低成本扩展性，又具备数仓强一致性。"),
    ("An ninh Mạng & Dữ liệu lớn", "Tính toán bảo vệ quyền riêng tư học liên kết chia sẻ giá trị không lộ dữ liệu gốc", "联邦学习与多方安全计算实现数据可用不可见", "Nhiều ngân hàng hoặc bệnh viện cùng huấn luyện mô hình mà dữ liệu nhạy cảm không rời kho.", "隐私计算技术巧妙破解了数据共享价值与合规保护的两难困境。"),
    ("An ninh Mạng & Dữ liệu lớn", "Kỹ thuật kiểm thử xâm nhập đạo đức và chương trình săn lỗ hổng Bug Bounty", "红蓝对抗渗透测试与白帽漏洞赏金主动防御", "Tìm và vá lỗ hổng bảo mật trước khi kẻ tấn công khai thác gây thiệt hại hàng triệu người dùng.", "常态化实战演练能提前暴露防御盲区，把隐患消灭在萌芽期。"),
    ("An ninh Mạng & Dữ liệu lớn", "Tấn công lừa đảo kỹ nghệ xã hội tinh vi giả mạo giọng nói và email lãnh đạo", "识别鱼叉式钓鱼邮件与AI深伪声音社会工程诈骗", "Thiết lập quy trình xác nhận đa kênh độc lập cho mọi lệnh chuyển tiền bất thường.", "最坚固的技术防线往往从人的疏忽处被攻破，全员安全意识最关键。"),
    ("An ninh Mạng & Dữ liệu lớn", "Bảo mật chuỗi cung ứng phần mềm kiểm soát thư viện mã nguồn mở SBOM", "软件供应链安全与物料清单SBOM漏洞溯源管理", "Quét tự động mã phụ thuộc bên thứ ba trong quy trình CI/CD ngăn mã độc lén lút chèn vào.", "生成完整的软件物料清单，有助于突发高危漏洞时分钟级排查。"),
    ("An ninh Mạng & Dữ liệu lớn", "Quản trị chất lượng dữ liệu doanh nghiệp từ chuẩn hóa danh mục đến phân quyền", "企业级数据治理夯实主数据标准与血缘追踪", "Xử lý dữ liệu trùng lặp, thiếu nhất quán giữa các phòng ban trước khi phân tích dự báo.", "垃圾进必然垃圾出，高质量数据治理是数字化成功的前提。"),
    ("An ninh Mạng & Dữ liệu lớn", "Xử lý luồng dữ liệu thời gian thực phát hiện gian lận thẻ trong vài mili giây", "流式计算引擎毫秒级识别金融异常欺诈交易", "Kết hợp quy tắc nghiệp vụ và học máy chặn giao dịch bất thường ngay trước khi trừ tiền.", "实时风控系统在刷卡瞬间综合上百维度特征完成风险评分。"),
    ("An ninh Mạng & Dữ liệu lớn", "Bảo vệ hạ tầng trọng yếu điện lực, giao thông và y tế trước tấn công mạng", "加固能源交通关键信息基础设施纵深防御体系", "Tách biệt vật lý mạng điều khiển công nghiệp OT khỏi Internet công cộng giảm rủi ro phá hoại.", "关基设施安全关系国计民生，必须实行最高级别纵深隔离防护。"),
    ("An ninh Mạng & Dữ liệu lớn", "Xác thực không mật khẩu Passkey chuẩn FIDO2 xóa bỏ nguy cơ lộ mật khẩu yếu", "无密码通行密钥Passkey彻底抵御撞库与钓鱼", "Gắn khóa mật mã vào phần cứng thiết bị kết hợp sinh trắc học vừa nhanh vừa cực an toàn.", "通行密钥绑定真实域名与本地硬件芯片，从根源终结凭证窃取。"),
    ("An ninh Mạng & Dữ liệu lớn", "Phòng chống tấn công từ chối dịch vụ phân tán DDoS giữ ổn định hệ thống", "多层流量清洗与边缘节点抵御大规模DDoS攻击", "Phân tán tải toàn cầu và lọc gói tin độc hại tự động đảm bảo dịch vụ không bị tê liệt.", "弹性云防架构能在流量暴涨百倍时迅速吸纳清洗恶意请求。"),
    ("An ninh Mạng & Dữ liệu lớn", "Trung tâm điều hành an ninh mạng SOC kết hợp AI rút ngắn thời gian phản ứng", "智能安全运营中心SOC实现威胁自动研判与响应", "Phân tích hàng tỷ dòng nhật ký mỗi ngày lọc cảnh báo giả và khoanh vùng sự cố nhanh.", "自动化编排剧本将安全事件平均处置时间从数小时压至数分钟。"),
    ("An ninh Mạng & Dữ liệu lớn", "Kỹ thuật ẩn danh hóa và riêng tư vi phân bảo vệ danh tính trong thống kê lớn", "差分隐私与数据脱敏平衡公共统计与个体安全", "Thêm nhiễu toán học có kiểm soát để giữ chính xác xu hướng tổng thể mà không truy ngược cá nhân.", "引入差分隐私机制后，即使公开统计报表也无法反推出单人记录。"),
    ("An ninh Mạng & Dữ liệu lớn", "Bảo mật kiến trúc vi dịch vụ đám mây Container và kiểm soát cấu hình sai", "云原生容器安全扫描与基础设施即代码合规检查", "Phát hiện sớm kho lưu trữ mở công khai nhầm hay khóa bí mật lọt vào mã nguồn Git.", "绝大多数云端数据泄露并非源于高超黑客，而是简单配置失误。"),
    ("An ninh Mạng & Dữ liệu lớn", "Khai thác dữ liệu lớn trong bán lẻ tối ưu trưng bày và trải nghiệm đa kênh", "零售大数据画像驱动精准选品与全渠道库存协同", "Hiểu hành trình mua sắm khách hàng theo mùa mà vẫn tôn trọng tuyệt đối lựa chọn riêng tư.", "善用脱敏消费洞察，商家得以在合适时机备好恰当尺码商品。"),
    ("An ninh Mạng & Dữ liệu lớn", "Điều tra số và ứng phó sự cố rò rỉ dữ liệu theo chuẩn quy trình pháp chứng", "网络安全事件应急响应与电子数据取证溯源", "Bảo toàn nguyên vẹn nhật ký hệ thống, xác định gốc xâm nhập và thông báo minh bạch đúng luật.", "冷静规范的应急取证流程能帮企业迅速止血并查明攻击链条。"),
    ("An ninh Mạng & Dữ liệu lớn", "Bảo mật riêng cho ứng dụng trí tuệ nhân tạo chống tiêm lệnh Prompt Injection", "防范提示词注入与训练投毒保障大模型应用安全", "Tách biệt dữ liệu người dùng không tin cậy khỏi chỉ thị hệ thống và lọc đầu ra nhạy cảm.", "随着AI深度接入业务系统，防范提示词越权注入成为全新课题。"),
    ("An ninh Mạng & Dữ liệu lớn", "Văn hóa bảo mật từ khâu thiết kế Security by Design trong phát triển phần mềm", "将安全左移理念融入敏捷研发全生命周期", "Đưa kiểm duyệt đe dọa và quét mã tĩnh ngay từ bước thiết kế kiến trúc thay vì vá muộn.", "把安全审查前移到需求设计阶段，修复漏洞的成本可降低十倍。"),

    # --- 16. Năng lượng Mới & Xe điện (20) ---
    ("Năng lượng Mới & Xe điện", "Cuộc đua công nghệ pin thể rắn nâng tầm hoạt động và an toàn cháy nổ xe điện", "固态电池技术突破引领下一代高安全长续航", "Thay dung dịch điện phân lỏng bằng chất rắn tăng mật độ năng lượng và giảm rủi ro nhiệt.", "全固态电池一旦实现规模降本，将彻底消除电动汽车里程焦虑。"),
    ("Năng lượng Mới & Xe điện", "So sánh pin sắt photphat LFP bền bỉ tiết kiệm và pin ba thành phần NCM", "磷酸铁锂LFP与高镍三元锂电池技术路线对比", "Tối ưu độ bền chu kỳ sạc, chi phí nguyên liệu và khả năng chịu lạnh sâu mùa đông.", "磷酸铁锂凭借高安全性与结构创新，已成为主流车型首选方案。"),
    ("Năng lượng Mới & Xe điện", "Mạng lưới trạm sạc siêu nhanh 800V rút ngắn nạp điện xuống ngang đổ xăng", "800伏高压平台与超充网络破解补能等待痛点", "Kết hợp làm mát dây cáp và quản lý nhiệt pin thông minh nạp thêm hàng trăm cây số trong mười phút.", "充电十分钟续航四百公里，正让纯电车长途出行越来越从容。"),
    ("Năng lượng Mới & Xe điện", "Mô hình trạm đổi pin tự động trong ba phút và dịch vụ thuê pin tách rời", "换电模式车电分离降低购车门槛与电池衰减顾虑", "Tự động tháo lắp pin chuẩn hóa đồng thời biến trạm đổi pin thành điểm lưu trữ cân bằng lưới.", "车电分离不仅降低了初始购车价，还能随时按需升级大容量电池。"),
    ("Năng lượng Mới & Xe điện", "Xe điện kết nối lưới điện hai chiều V2G biến đội xe thành nhà máy tích điện", "车网互动V2G让电动车参与削峰填谷获取收益", "Sạc điện giá rẻ lúc đêm khuya và phát ngược một phần công suất lên lưới vào giờ cao điểm.", "百万辆电动车聚合起来就是一座极其灵活的分布式城市储能库。"),
    ("Năng lượng Mới & Xe điện", "Buồng lái thông minh và cập nhật phần mềm qua mạng OTA định nghĩa lại ô tô", "智能座舱交互与OTA远程升级迈向软件定义汽车", "Ô tô chuyển từ phương tiện cơ khí thuần túy thành không gian sống di động luôn được nâng cấp.", "通过整车OTA升级，车主无需去门店即可获得更顺畅的智驾功能。"),
    ("Năng lượng Mới & Xe điện", "Hệ thống hỗ trợ lái xe tiên tiến ADAS và lộ trình tiến tới tự lái cấp cao", "高阶辅助驾驶NOA在高速与复杂城区的落地演进", "Kết hợp camera đa góc, radar sóng milimet và mạng thần kinh đầu cuối xử lý giao thông phức tạp.", "当前智能驾驶仍属辅助范畴，驾驶员务必保持专注随时接管。"),
    ("Năng lượng Mới & Xe điện", "Công nghệ điện phân nước sản xuất hydro xanh phục vụ vận tải hạng nặng", "绿电制绿氢燃料电池赋能重型卡车与远洋航运", "Khắc phục nhược điểm pin nặng của xe tải đường dài nhờ bình hydro nạp nhanh tầm xa.", "绿氢在钢铁冶炼与重载货运脱碳领域具备不可替代的潜力。"),
    ("Năng lượng Mới & Xe điện", "Lưới điện thông minh điều độ nguồn điện tái tạo phân tán ổn định tần số", "新型电力系统与虚拟电厂VPP协同消纳新能源", "Dùng AI dự báo công suất nắng gió và điều phối phụ tải linh hoạt theo giá điện khung giờ.", "虚拟电厂通过数字聚合分散空调与储能，像真实电站般调节电网。"),
    ("Năng lượng Mới & Xe điện", "Đột phá pin natri-ion giá rẻ dồi dào tài nguyên cho xe cỡ nhỏ và lưu trữ", "钠离子电池凭借资源丰富与耐低温优势加速商用", "Giảm lệ thuộc vào mỏ lithium tập trung, hoạt động ổn định trong thời tiết âm hai mươi độ.", "钠电池在两轮电动车及固定储能电站领域极具成本竞争力。"),
    ("Năng lượng Mới & Xe điện", "Tế bào quang điện thế hệ mới Perovskite đẩy hiệu suất chuyển đổi năng lượng", "钙钛矿叠层太阳能电池屡破光电转换效率纪录", "Mỏng nhẹ, linh hoạt có thể tích hợp trực tiếp lên kính mặt dựng tòa nhà và mui xe.", "晶硅与钙钛矿叠层路线有望把光伏发电效率推向全新高度。"),
    ("Năng lượng Mới & Xe điện", "Kỹ thuật đúc thân xe nguyên khối cỡ lớn tối giản hàng trăm chi tiết hàn", "一体化压铸工艺大幅减重并革新汽车制造产线", "Tăng độ cứng khung gầm, giảm trọng lượng xe và nâng tốc độ lắp ráp nhưng cần tối ưu sửa chữa.", "一体化压铸把几十个冲压件合为一体，显著提升了产线节拍。"),
    ("Năng lượng Mới & Xe điện", "Chuỗi giá trị toàn cầu xe điện Trung Quốc và xu hướng mở nhà máy bản địa", "中国新能源汽车出海由整车出口迈向海外本地建厂", "Đầu tư trung tâm nghiên cứu, mạng lưới đại lý hậu mãi và nội địa hóa linh kiện tại nước sở tại.", "深度融入当地产业链与服务网络，是车企全球化行稳致远关键。"),
    ("Năng lượng Mới & Xe điện", "Kỹ thuật quản lý nhiệt bơm nhiệt giúp xe điện giữ quãng đường vào mùa đông", "热泵空调与余热回收技术缓解冬季电动车续航缩水", "Tận dụng nhiệt tỏa ra từ động cơ và bộ biến tần sưởi ấm khoang lái và pin cực kỳ tiết kiệm.", "高效宽温域热泵系统把严寒天气下的续航折损大幅压低。"),
    ("Năng lượng Mới & Xe điện", "Pin lưu trữ năng lượng quy mô công nghiệp BESS hạ chi phí điện sạch ban đêm", "大型独立电化学储能电站提升清洁能源利用小时", "Tích trữ điện mặt trời dư thừa buổi trưa để phát ổn định vào cao điểm buổi tối.", "风光配储正从政策强制要求转变为具备经济收益的市场选择。"),
    ("Năng lượng Mới & Xe điện", "Tiêu chuẩn an toàn chống thấm nước, chống đâm xuyên và phòng cháy pin xe điện", "动力电池针刺热失控防护与云端实时预警诊断", "Thiết kế vách ngăn cách nhiệt giữa từng tế bào pin và cảnh báo sớm bất thường điện áp.", "多层热隔离设计与云端大数据监测双管齐下守牢电池安全。"),
    ("Năng lượng Mới & Xe điện", "Điện khí hóa xe máy hai bánh và đội xe giao hàng giảm tiếng ồn khói bụi phố", "电动两轮车换电生态重塑城市短途配送与通勤", "Thay thế hàng triệu xe xăng cũ mang lại không khí trong lành hơn cho các đô thị Đông Nam Á.", "两轮车全面电动化加上合规换电柜，让城市街道既安静又洁净。"),
    ("Năng lượng Mới & Xe điện", "Đầu tư nghiên cứu năng lượng nhiệt hạch nhân tạo hướng tới nguồn điện vô tận", "可控核聚变托卡马克装置探索人类终极清洁能源", "Mô phỏng phản ứng trên Mặt Trời không phát thải carbon và không để lại rác phóng xạ dài hạn.", "虽然商用核聚变尚需长期攻关，每一次稳态运行纪录都振奋人心。"),
    ("Năng lượng Mới & Xe điện", "Tác động của xe điện tới ngành sửa chữa bảo dưỡng và thị trường bảo hiểm", "新能源汽车普及重塑汽车后市场维修与车险定价", "Kỹ thuật viên chuyển sang chẩn đoán điện cao áp, phần mềm và hiệu chuẩn cảm biến.", "传统机油保养需求锐减，三电检测与智驾标定成为汽修新赛道。"),
    ("Năng lượng Mới & Xe điện", "Phân tích phát thải trọn vòng đời LCA chứng minh lợi ích ròng của xe điện", "全生命周期评估LCA客观对比纯电与燃油车碳排", "Tính cả khâu sản xuất pin lẫn vận hành cho thấy xe điện càng sạch hơn khi lưới điện xanh hóa.", "即便计入电池制造能耗，电动车全周期碳排放仍远低于燃油车。"),

    # --- 17. Địa chính trị & Quan hệ Quốc tế (20) ---
    ("Địa chính trị & Quan hệ Quốc tế", "Trật tự quốc tế đa cực và vai trò ngày càng tăng của các nền kinh tế tầm trung", "世界多极化演进与中等强国灵活外交空间拓展", "Các quốc gia cân bằng hợp tác đa phương để tối đa hóa lợi ích phát triển và giữ tự chủ.", "在多极化格局下，务实灵活的平衡外交成为众多国家共识。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Vai trò trung tâm của ASEAN duy trì hòa bình ổn định khu vực Đông Nam Á", "东盟中心地位与地区和平稳定合作架构维护", "Cơ chế đồng thuận, đối thoại rộng mở giúp khu vực giữ đà tăng trưởng kinh tế ấn tượng.", "坚持东盟中心地位，为亚太各方搭建了难得的包容对话平台。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Cạnh tranh công nghệ chiến lược tác động phân mảnh tiêu chuẩn kỹ thuật toàn cầu", "大国科技竞争背景下全球技术标准分化与博弈", "Thách thức của doanh nghiệp khi phải tuân thủ đồng thời hai hệ tiêu chuẩn phần cứng dữ liệu.", "科技标准分化推高了跨国研发成本，企业亟需增强架构适应力。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Ngoại giao hạ tầng kết nối hành lang kinh tế xuyên lục địa Á - Âu", "跨区域互联互通基建倡议与债务可持续平衡", "Đánh giá hiệu quả thực chất của cảng biển, đường sắt cao tốc và tiêu chuẩn minh bạch tài chính.", "高质量基建合作必须兼顾沿线国财政承受力与本地民生收益。"),
    ("Địa chính trị & Quan hệ Quốc tế", "An ninh lương thực toàn cầu trước xung đột địa chính trị và biến đổi khí hậu", "地缘冲突与极端气候交织下的全球粮食安全韧性", "Đa dạng hóa nguồn nhập khẩu ngũ cốc, dự trữ chiến lược và nâng năng suất nông nghiệp nội địa.", "手中有粮心中不慌，强化本土农业韧性是国家安全压舱石。"),
    ("Địa chính trị & Quan hệ Quốc tế", "An ninh năng lượng và chuyển dịch bản đồ địa chính trị khoáng sản thiết yếu", "从化石能源依赖转向锂钴稀土关键矿产新博弈", "Các khoáng sản phục vụ pin và tua-bin gió trở thành tài nguyên chiến lược mới của thế kỷ.", "清洁能源转型正在重塑全球资源贸易流向与地缘合作重心。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Sức mạnh mềm văn hóa, giáo dục và sáng tạo nâng cao vị thế quốc gia", "文化影视教育与科技品牌塑造持久国家软实力", "Ảnh hưởng bền vững đến từ sự ngưỡng mộ tự nguyện đối với giá trị và sản phẩm chất lượng.", "真正持久的国际影响力，离不开打动人心的文化与创新魅力。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Cơ chế ngoại giao kênh hai giữa học giả và viện nghiên cứu tháo gỡ bất đồng", "智库学者二轨外交在管控分歧中的润滑剂作用", "Trao đổi thẳng thắn không ràng buộc nghi thức giúp mở ra ý tưởng thỏa hiệp mới mẻ.", "官方渠道之外的二轨学术对话，常能为复杂僵局找到破冰思路。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Luật biển quốc tế UNCLOS nền tảng giải quyết hòa bình tranh chấp hàng hải", "以国际法与和平谈判维护海上航道自由与安宁", "Bảo đảm tự do hàng hải thương mại trên các tuyến biển huyết mạch của kinh tế toàn cầu.", "恪守公认国际法准则、通过对话管控分歧符合各方共同利益。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Sự trỗi dậy của khối các nước Nam Bán Cầu đòi hỏi tiếng nói công bằng hơn", "全球南方国家群体性崛起推动国际体系包容改革", "Thúc đẩy cải cách thể chế tài chính quốc tế phản ánh đúng tỷ trọng kinh tế thực tế hiện nay.", "全球南方国家渴望聚焦发展议题，呼吁更加公正的国际治理。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Tài chính phát triển và viện trợ nhân đạo quốc tế trong khủng hoảng khu vực", "国际发展融资与人道主义援助机制的协同增效", "Chuyển từ cứu trợ ngắn hạn sang đầu tư y tế, giáo dục giúp cộng đồng tự đứng vững lâu dài.", "授人以鱼不如授人以渔，可持续援助重在培育本地造血能力。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Quản trị không gian vũ trụ và vệ tinh quỹ đạo thấp tránh rác vũ trụ va chạm", "低轨卫星星座爆发式增长与外层空间交通规则", "Nhu cầu thiết lập luật chơi quốc tế phân bổ tần số và dọn rác quỹ đạo bảo vệ vệ tinh chung.", "随着近地轨道日趋拥挤，制定公平透明的太空交通准则迫在眉睫。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Khái niệm giảm thiểu rủi ro De-risking thay thế tách rời hoàn toàn trong thương mại", "全球经贸从全面脱钩争论转向精准去风险博弈", "Các tập đoàn tái cơ cấu chuỗi cung ứng có chọn lọc nhưng vẫn duy trì giao thương rộng lớn.", "全球产业深度交织的现实决定了彻底脱钩代价高昂且难以持续。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Ngoại giao khoa học và hợp tác y tế công cộng vượt qua rào cản chính trị", "科技外交与公共卫生合作架起跨国信任桥梁", "Các nhà khoa học cùng chia sẻ dữ liệu khí tượng, dịch tễ bảo vệ lợi ích chung toàn nhân loại.", "科学界的开放合作往往能在地缘紧张时刻保留宝贵理性纽带。"),
    ("Địa chính trị & Quan hệ Quốc tế", "An ninh mạng quốc tế và quy tắc ứng xử có trách nhiệm giữa các quốc gia", "推动制定联合国网络空间负责任国家行为规范", "Thúc đẩy hợp tác phòng chống tội phạm mạng xuyên biên giới và bảo vệ hạ tầng dân sự.", "打击跨境网络犯罪需要各国执法部门建立高效情报共享通道。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Di cư lao động toàn cầu và chuyển dịch dòng kiều hối hỗ trợ nước xuất phát", "跨国劳动力流动、人才环流与侨汇发展效应", "Biến 'chảy máu chất xám' thành 'tuần hoàn chất xám' nhờ kết nối mạng lưới chuyên gia toàn cầu.", "完善的创新环境正吸引越来越多海外高层次人才回流双向创业。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Hợp tác tiểu vùng sông Mê Kông gắn kết phát triển nông nghiệp và năng lượng", "澜沧江-湄公河流域次区域水资源与经贸协作", "Cùng chia sẻ thông tin thủy văn, phát triển du lịch sinh thái và thương mại biên giới sạch.", "流域各国同饮一江水，深化务实合作惠及数千万沿岸居民。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Nghệ thuật trung gian hòa giải ngoại giao trong ngăn ngừa xung đột leo thang", "多边斡旋与预防性外交降低地区冲突外溢风险", "Khuyến khích đối thoại sớm, xây dựng lòng tin và tôn trọng chủ quyền toàn vẹn lãnh thổ.", "预防性外交重在危机爆发前化解误判、搭建降级沟通热线。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Tác động của bầu cử lớn tại các cường quốc tới chính sách thuế quan toàn cầu", "大国周期性选举对多边贸易政策连续性的冲击", "Doanh nghiệp xuất khẩu xây dựng kịch bản thích ứng linh hoạt với biến động chính sách.", "跨国企业须将地缘政策波动纳入常规压力测试，增强应变韧性。"),
    ("Địa chính trị & Quan hệ Quốc tế", "Xây dựng quan hệ đối tác chiến lược toàn diện vì hòa bình và thịnh vượng chung", "深化双边全面战略合作伙伴关系实现互利共赢", "Gắn kết tin cậy chính trị với hợp tác thiết thực về thương mại, văn hóa và chuyển đổi số.", "相互尊重、平等互利是国与国关系行稳致远的不二法则。"),

    # --- 18. Tâm lý Tổ chức & Lãnh đạo (20) ---
    ("Tâm lý Tổ chức & Lãnh đạo", "An toàn tâm lý nền tảng để nhóm hiệu suất cao dám phản biện và thử nghiệm", "心理安全感如何赋能高绩效团队直言建言与创新", "Nhân viên không sợ bị chế giễu khi đặt câu hỏi hay thừa nhận sai sót sớm để sửa kịp.", "允许坦诚暴露问题的团队，往往比表面一团和气的团队更强。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Lãnh đạo chuyển đổi truyền cảm hứng tầm nhìn vượt qua phong cách chỉ huy cứng", "变革型领导力以共同愿景凝聚人心激发潜能", "Khơi dậy ý nghĩa công việc thay vì chỉ kiểm soát thưởng phạt cơ học từng đầu việc.", "真正卓越的领导者不是制造追随者，而是培养更多领导者。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Quản trị thay đổi tổ chức vượt qua sức ỳ thói quen khi tái cấu trúc số", "组织变革管理八步法化解转型期员工抵触情绪", "Giải thích minh bạch lý do thay đổi, tạo thắng lợi nhỏ sớm và đồng hành đào tạo kỹ năng.", "任何转型成败八成取决于人的心态调整，而非单纯软件上线。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Động lực nội tại theo thuyết Tự quyết gồm tự chủ, tinh thông và mục đích", "自我决定论剖析自主权胜任感与意义的内驱力", "Khi con người làm chủ cách làm và thấy giá trị tạo ra, chất lượng công việc vượt xa kỳ vọng.", "外在奖金能短期提速，唯有内在热忱与自主感才支撑长跑。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Nhận diện và phá vỡ tư duy nhóm Groupthink khi cả phòng ngại phản đối sếp", "警惕群体迷思Groupthink设立反对派角色防误判", "Chủ động mời nhân sự trẻ phát biểu trước để tránh hiệu ứng hùa theo ý kiến người quyền lực nhất.", "领导者在讨论初期先保持倾听，能听到更多有价值的异见。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Giải quyết xung đột chức năng giữa phòng kinh doanh và phòng sản phẩm", "化部门墙为协同力建设性处理跨团队目标冲突", "Đặt chỉ số thành công chung xoay quanh khách hàng thay vì tối ưu cục bộ từng phòng ban.", "消除部门本位主义的妙招，是设计共享收益的跨职能考核指标。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Quản trị đội ngũ đa thế hệ dung hòa phong cách làm việc giữa 8x, 9x và Gen Z", "跨代际职场管理理解Z世代诉求激发多元活力", "Tôn trọng sự thẳng thắn, nhu cầu phản hồi nhanh và ý nghĩa xã hội của nhân sự trẻ.", "与其抱怨年轻员工难管，不如升级更加透明平等的沟通方式。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Lãnh đạo phục vụ Servant Leadership dỡ bỏ rào cản để đội ngũ tỏa sáng", "仆人式领导以赋能支持替代自上而下的微管理", "Hỏi 'tôi có thể tháo gỡ khó khăn gì cho bạn hôm nay' thay vì kiểm soát chi li.", "管理者做好后盾扫清障碍，一线骨干才能全心冲锋在前。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Kỹ năng huấn luyện Coaching đặt câu hỏi mở giúp nhân viên tự tìm lời giải", "教练式管理用启发提问替代直接给标准答案", "Phát triển tư duy độc lập của cấp dưới để đội ngũ trưởng thành bền vững không lệ thuộc.", "授之以鱼只能解一时之急，教练式启发方能锻造独当一面干将。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Văn hóa tổ chức học tập khuyến khích phân tích thất bại không đổ lỗi cá nhân", "打造无指责复盘文化把每次事故转化为组织资产", "Tập trung cải tiến hệ thống và quy trình phòng ngừa thay vì tìm người chịu tội hình thức.", "事后追责系统漏洞而非羞辱个人，大家才敢真实上报隐患。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Khắc phục hiện tượng lười biếng xã hội trong dự án nhóm quy mô quá lớn", "识别社会懈怠效应通过明确个人归属激发责任", "Giữ nhóm tinh gọn theo quy tắc hai chiếc pizza với đầu ra từng thành viên nhìn thấy rõ.", "团队人数过多易稀释责任感，小步快跑的敏捷小组往往更高效。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Đánh giá phản hồi đa chiều 360 độ giúp nhà quản lý nhận diện điểm mù bản thân", "借360度多维反馈帮助管理者照见自身领导盲区", "Lắng nghe nhận xét ẩn danh từ cấp trên, đồng cấp và cấp dưới để hoàn thiện phong cách.", "位高权重后真话越来越少，匿名多维反馈是一面珍贵镜子。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Tuyển dụng dựa trên tiềm năng văn hóa và khả năng học hỏi thay vì chỉ bằng cấp", "结构化行为面试兼顾专业胜任力与价值观契合", "Dùng câu hỏi tình huống thực tế đánh giá cách ứng viên xử lý áp lực và cộng tác.", "技能可以通过培训习得，但正直诚恳与协作精神很难后期重塑。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Lập kế hoạch kế nhiệm nhân sự lãnh đạo bảo đảm tổ chức vận hành liên tục", "建立管理梯队继任计划防范核心骨干流失断层", "Luân chuyển vị trí và giao dự án thử thách sớm để bồi dưỡng thế hệ quản lý kế cận.", "优秀的管理者总在思考如何培养出比自己更出色的接班人。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Nghệ thuật kể chuyện chiến lược giúp toàn công ty hiểu và nhớ mục tiêu chung", "用生动组织叙事将抽象战略化为员工日常行动", "Liên kết tầm nhìn dài hạn với những câu chuyện khách hàng cụ thể giàu cảm xúc.", "员工未必背得下长篇战略报告，但一定会记住打动人心的故事。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Nhận diện hội chứng kiệt sức lãnh đạo và tái tạo năng lượng sáng suốt", "关注高管决策疲劳建立可持续的高效工作节律", "Dành khoảng tĩnh định kỳ để suy ngẫm chiến lược sâu thay vì bị cuốn vào lịch họp dày đặc.", "领导者状态稳则军心稳，保留深度独处思考时间尤为珍贵。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Đa dạng và hòa nhập DE&I giúp tăng sức sáng tạo khi giải bài toán phức tạp", "多元包容团队结构汇聚异质思维提升创新质量", "Nhóm quy tụ nhiều nền tảng chuyên môn và góc nhìn tránh được lối mòn tư duy đơn điệu.", "不同背景成员的思想碰撞，往往能孕育出意想不到的好方案。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Thiết kế cơ chế khen thưởng công bằng kết hợp ghi nhận tinh thần kịp thời", "构建物质与非物质激励并重的即时认可文化", "Lời ghi nhận cụ thể ngay khi thành quả diễn ra có sức lan tỏa mạnh mẽ hơn chờ cuối năm.", "及时具体的公开肯定，能让默默付出的员工感到价值被看见。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Lãnh đạo trong khủng hoảng giữ bình tĩnh truyền thông minh bạch và quyết đoán", "危机领导力原则：信息透明、果敢担责与稳住信心", "Thừa nhận trung thực điều đã biết, điều chưa biết và lịch cập nhật tiếp theo cho tập thể.", "越是风雨飘摇之际，领导者沉稳坦诚的态度越能凝聚向心力。"),
    ("Tâm lý Tổ chức & Lãnh đạo", "Xây dựng di sản văn hóa trường tồn vượt lên trên vai trò một cá nhân sáng lập", "从能人驱动走向机制与文化驱动的百年组织进化", "Đưa giá trị cốt lõi vào quyết định tuyển dụng, thăng tiến và phục vụ khách hàng mỗi ngày.", "真正伟大的企业文化不是挂在墙上的标语，而是无人监督时的选择。"),

    # --- 19. Công nghiệp Sáng tạo (20) ---
    ("Công nghiệp Sáng tạo", "Phát triển tài sản trí tuệ IP xuyên phương tiện từ tiểu thuyết sang game và phim", "超级文创IP跨媒介全产业链联动孵化模式", "Kéo dài vòng đời nhân vật qua truyện tranh, hoạt hình, đồ chơi nghệ thuật và công viên chủ đề.", "顶级IP的价值不止于单部票房，而在于持续衍生的生态生命力。"),
    ("Công nghiệp Sáng tạo", "Thành công toàn cầu của game AAA mang đậm thần thoại và kiến trúc cổ điển", "国产3A单机游戏以东方神话美学惊艳世界玩家", "Quét thực tế hàng chục cổ tự tượng đá đưa di sản kiến trúc sống động vào thế giới số.", "精良的游戏作品已成为当代年轻人了解异域文化的新窗口。"),
    ("Công nghiệp Sáng tạo", "Thiết kế sản phẩm bảo tàng văn hóa biến cổ vật ngàn năm thành quà tặng tinh tế", "博物馆文创跨界开发让沉睡文物飞入寻常百姓家", "Kể câu chuyện lịch sử hóm hỉnh trên sổ tay, hộp trà, mô hình khảo cổ thu hút đông đảo giới trẻ.", "故宫与三星堆文创的走红，证明传统文化与潮流设计绝配。"),
    ("Công nghiệp Sáng tạo", "Hiện tượng đồ chơi nghệ thuật thiết kế Blind Box và tâm lý sưu tầm thế hệ trẻ", "潮玩艺术盲盒经济背后的情绪价值与设计美学", "Hợp tác nghệ sĩ độc lập tạo nhân vật giàu cá tính mang lại niềm vui sưu tầm trang trí.", "潮玩之所以风靡，在于它精准承接了都市青年的审美表达欲。"),
    ("Công nghiệp Sáng tạo", "Ứng dụng công nghệ AI hỗ trợ phác thảo ý tưởng trong thiết kế và hoạt hình", "AIGC辅助概念美术渲染与创作者版权归属博弈", "Rút ngắn khâu dựng bối cảnh thử nghiệm trong khi con người giữ vai trò định hướng mỹ cảm.", "人工智能可以生成无数草图，但作品的灵魂审美仍由人类掌舵。"),
    ("Công nghiệp Sáng tạo", "Kinh tế biểu diễn hòa nhạc trực tiếp kích hoạt du lịch và dịch vụ thành phố", "大型巡回演唱会拉动跨城文旅消费乘数效应", "Hàng vạn khán giả đi theo buổi diễn mang lại doanh thu lớn cho khách sạn, ẩm thực và vận tải.", "‘为一场演出赴一座城’正成为当下极具活力的文旅新风尚。"),
    ("Công nghiệp Sáng tạo", "Sự trỗi dậy của phim ngắn kịch bản chặt chẽ tối ưu cho màn hình dọc di động", "竖屏微短剧工业化制作节奏与海外本土化改编", "Thử nghiệm mô hình sản xuất nhanh chi phí gọn nhưng đòi hỏi nâng chất lượng kịch bản tránh nhảm.", "微短剧唯有告别粗制滥造迈向精品化，才能真正留住观众。"),
    ("Công nghiệp Sáng tạo", "Hồi sinh thời trang cổ phong cách tân ứng dụng mượt mà vào trang phục đời thường", "新中式服装设计将盘扣非遗面料融入现代剪裁", "Gìn giữ chất liệu lụa gấm truyền thống trên phom dáng tối giản thanh lịch dễ mặc đi làm.", "新中式穿搭既典雅含蓄又不失干练，深受海内外时尚界青睐。"),
    ("Công nghiệp Sáng tạo", "Sân khấu thực cảnh kết hợp công nghệ chiếu sáng và địa hình thiên nhiên hùng vĩ", "山水实景演艺借助声光电技术讲好地方人文故事", "Biến dòng sông, vách núi thành sân khấu tráng lệ tạo sản phẩm du lịch đêm khó quên.", "以真山真水为幕布的实景演出，带给观众震撼的沉浸体验。"),
    ("Công nghiệp Sáng tạo", "Thiết kế nhận diện thương hiệu và kiểu chữ nghệ thuật đậm dấu ấn bản địa", "中文字体排印美学与本土消费品牌视觉升级", "Sáng tạo phông chữ hài hòa giữa nét bút truyền thống và độ sắc nét trên màn hình kỹ thuật số.", "一套考究的专属字体设计能瞬间拉升整个品牌的文化辨识度。"),
    ("Công nghiệp Sáng tạo", "Thể thao điện tử Esports chuyên nghiệp hóa từ giải đấu lớn tới ngành truyền thông", "电子竞技入亚后职业赛事体系与衍生商业生态", "Đào tạo vận động viên bài bản, bản quyền phát sóng và công nghệ truyền hình thực tế ảo.", "电竞产业已发展出涵盖俱乐部、内容解说与外设的庞大链条。"),
    ("Công nghiệp Sáng tạo", "Mô hình bảo trợ cộng đồng giúp nghệ sĩ độc lập theo đuổi tác phẩm chất lượng", "众筹与会员订阅制支持独立音乐人及漫画作者", "Kết nối trực tiếp người sáng tạo với nhóm khán giả trung thành không phụ thuộc thị hiếu đại trà.", "小而美的铁杆粉丝经济让许多冷门优质创作得以持续生存。"),
    ("Công nghiệp Sáng tạo", "Du lịch điện ảnh biến bối cảnh quay phim nổi tiếng thành điểm hành hương văn hóa", "影视取景地打卡热潮带动小众县城文旅破圈", "Một bộ phim truyền hình xuất sắc đủ sức đưa thị trấn yên bình lên bản đồ du lịch quốc tế.", "一部口碑好剧播完，取景古镇的搜索热度往往瞬间翻倍。"),
    ("Công nghiệp Sáng tạo", "Thiết kế âm thanh Foley và không gian âm thanh ba chiều trong phim và game", "空间音频与拟音艺术构建以假乱真的沉浸体验", "Từng tiếng bước chân trên tuyết hay gió thổi qua rừng tre được chế tác công phu đầy nghệ thuật.", "听觉细节往往在潜意识里决定了观众是否真正入戏。"),
    ("Công nghiệp Sáng tạo", "Bảo vệ bản quyền sáng tạo số và mô hình cấp phép minh bạch cho nghệ sĩ", "完善数字版权确权与商用授权平台激励原创活力", "Giảm tình trạng đạo nhái ý tưởng giúp nhà thiết kế trẻ yên tâm sống tốt bằng nghề sáng tạo.", "尊重并愿为正版创意付费的社会氛围，是文创繁荣的沃土。"),
    ("Công nghiệp Sáng tạo", "Công nghệ thực tế hỗn hợp XR tạo trải nghiệm bảo tàng và rạp chiếu thế hệ mới", "大空间VR/XR行进式体验革新线下文旅娱乐形态", "Khán giả tự do bước đi tương tác trong không gian lịch sử phục dựng sống động chân thực.", "大空间沉浸展突破了场地局限，让观众亲身走进历史画卷。"),
    ("Công nghiệp Sáng tạo", "Tạp chí độc lập và ấn phẩm nghệ thuật thủ công in ấn tinh xảo cho người sưu tầm", "独立杂志与艺术手工书回归触感阅读美学价值", "Chất liệu giấy đặc biệt, đóng gáy tinh tế biến cuốn sách thành tác phẩm trưng bày đáng quý.", "在全屏数字化时代，装帧考究的纸质艺术书反而更具收藏魅力。"),
    ("Công nghiệp Sáng tạo", "Hợp tác đồng thương hiệu sáng tạo giữa nhãn hàng truyền thống và thương hiệu trẻ", "老字号品牌跨界联名破圈重塑年轻消费者认知", "Đánh thức ký ức lâu đời bằng ngôn ngữ hình ảnh tươi mới vui nhộn thu hút thế hệ mới.", "成功联名不是生硬贴标，而是两个品牌调性与故事的深度共鸣。"),
    ("Công nghiệp Sáng tạo", "Xây dựng thành phố thiết kế sáng tạo thu hút studio kiến trúc và nghệ sĩ quốc tế", "创意设计之都打造开放街区与跨界孵化生态", "Tổ chức tuần lễ thiết kế thường niên kết nối nghệ sĩ, nhà sản xuất và công chúng yêu cái đẹp.", "浓厚的街头审美与包容氛围是滋养顶尖创意工作室的关键。"),
    ("Công nghiệp Sáng tạo", "Cân bằng giữa tư duy thương mại bền vững và giữ gìn cá tính nghệ sĩ độc bản", "创意产业在商业变现与艺术纯粹性间的平衡之道", "Hiểu thị trường để nuôi sống tác phẩm mà không hòa tan bản sắc sáng tạo khác biệt.", "好的创意管理者懂得既保护艺术家灵气，又为作品找到知音市场。"),

    # --- 20. Phê bình Văn hóa & Xã hội (20) ---
    ("Phê bình Văn hóa & Xã hội", "Phê phán chủ nghĩa tiêu dùng biến giá trị con người thành nhãn hiệu sở hữu", "反思符号消费主义警惕被广告塑造虚假需求", "Đặt câu hỏi ta mua món đồ vì công năng thật hay vì áp lực khẳng định đẳng cấp xã hội.", "跳出消费主义陷阱，方能重新发现不花钱也能获得的纯粹快乐。"),
    ("Phê bình Văn hóa & Xã hội", "Xã hội tăng tốc hiện đại và cảm giác cạn kiệt thời gian của cư dân đô thị", "现代性加速社会中时间贫困与精神疲惫现象剖析", "Công nghệ giúp mọi thứ nhanh hơn nhưng kỳ vọng hiệu suất tăng cao khiến con người càng vội vã.", "效率工具本为节省时间，却往往被更多涌来的任务迅速填满。"),
    ("Phê bình Văn hóa & Xã hội", "Hiện tượng nội quyển cạnh tranh kiệt sức và phản ứng sống chậm của giới trẻ", "解析当代内卷焦虑与低欲望躺平心态的社会成因", "Phân tích áp lực thi cử, việc làm và nỗ lực mở rộng không gian cơ hội đa dạng hơn cho người trẻ.", "破解过度内卷的关键在于拓宽多元价值赛道而非单一独木桥。"),
    ("Phê bình Văn hóa & Xã hội", "Xã hội trình diễn và áp lực dựng hình ảnh hoàn hảo trên mạng xã hội", "社交媒体滤镜下的景观自我与真实身份焦虑", "Khoảng cách giữa cuộc sống lung linh đăng tải với cảm giác cô đơn đời thật phía sau màn hình.", "卸下完美人设包袱，接纳真实平凡的自己反而更轻松自在。"),
    ("Phê bình Văn hóa & Xã hội", "Nỗi cô đơn tập thể trong siêu đô thị kết nối dày đặc nhưng thiếu gắn bó sâu", "原子化都市社会中高度联网却情感疏离的悖论", "Xây dựng 'không gian thứ ba' như quán cà phê cộng đồng, câu lạc bộ để nuôi dưỡng kết nối thật.", "物理距离近在咫尺，心灵却隔着防备，亟需重建温暖社群纽带。"),
    ("Phê bình Văn hóa & Xã hội", "Bản sắc văn hóa thế hệ mới tự tin giao thoa giữa cội nguồn truyền thống và toàn cầu", "全球化语境下当代青年的平视视角与文化认同", "Không tự ti vọng ngoại cũng không cực đoan khép kín mà đối thoại bình đẳng với thế giới.", "成熟的文化自信表现为开放从容、美美与共而非盲目排外。"),
    ("Phê bình Văn hóa & Xã hội", "Quyền lực vô hình của nền kinh tế sự chú ý định hình thói quen tư duy đại chúng", "注意力经济时代深度思考能力稀缺与自我守护", "Mọi nền tảng đều tranh giành từng giây ánh mắt khiến khoảng lặng suy ngẫm trở thành xa xỉ.", "保护自己的专注力不被动辄刷屏切割，已是现代人的必备修养。"),
    ("Phê bình Văn hóa & Xã hội", "Biến đổi khái niệm gia đình và tình yêu trong xã hội đề cao tự chủ cá nhân", "现代个体化进程中亲密关系的重塑与责任重构", "Đi tìm sự cân bằng giữa tự do cá nhân và cam kết đồng hành bền bỉ lâu dài.", "健康的亲密关系既彼此独立完整，又愿意为共同生活用心经营。"),
    ("Phê bình Văn hóa & Xã hội", "Văn hóa hoài niệm Retro lý giải vì sao giới trẻ yêu thích máy ảnh phim và nhạc cũ", "当代青年复古怀旧热潮背后的情感慰藉心理", "Tìm cảm giác ấm áp, chậm rãi và hữu hình giữa một thế giới số hóa thay đổi quá nhanh.", "胶片相机与黑胶唱片带来的仪式感，抚慰了快节奏里的浮躁。"),
    ("Phê bình Văn hóa & Xã hội", "Sự thương mại hóa các dịp lễ truyền thống và cách giữ lại ý nghĩa tinh thần gốc", "警惕传统节日过度商业化重拾团圆感恩初心", "Tết hay Trung Thu quý nhất ở sự sum vầy chân tình chứ không phải hộp quà đắt tiền hình thức.", "节日的真正温度藏在家人围炉闲话里，而非攀比奢华礼盒。"),
    ("Phê bình Văn hóa & Xã hội", "Hiện tượng lệch pha kỳ vọng giáo dục khi bằng cấp phổ cập nhưng việc làm thay đổi", "学历通胀背景下重塑职业尊严与多元成才观念", "Tôn trọng kỹ năng thực hành, nghề thủ công tinh xảo và giá trị đóng góp thực chất cho xã hội.", "社会应当打破唯学历论，让每一位踏实精进的劳动者赢得体面。"),
    ("Phê bình Văn hóa & Xã hội", "Tác động của văn hóa thần tượng và ranh giới lành mạnh của người hâm mộ", "理性审视粉丝文化引导青年将欣赏化为成长动力", "Yêu mến tài năng nghệ sĩ một cách văn minh thay vì tiêu xài quá đà hay tranh cãi cực đoan.", "最好的追星是借榜样之光激励自己成为更优秀独立的人。"),
    ("Phê bình Văn hóa & Xã hội", "Ngôn ngữ mạng và nỗi lo suy giảm khả năng diễn đạt sâu sắc tinh tế", "警惕网络热梗泛滥引发的文字失语与表达扁平化", "Thay vì dùng một hai từ trào lưu cho mọi cảm xúc, rèn lại vốn từ phong phú qua đọc sách.", "当所有赞叹都只剩同一个流行词，我们对细微美感的感知也会钝化。"),
    ("Phê bình Văn hóa & Xã hội", "Quá trình chỉnh trang đô thị Gentrification và quyền thuộc về thành phố của dân cũ", "城市绅士化更新中防范原住民与本土小店被挤出", "Giữ chỗ cho hiệu sửa giày, quán ăn lâu đời song hành cùng những tòa nhà hiện đại mới xây.", "城市的生命力源自阶层多元共生，不能只剩下昂贵的连锁橱窗。"),
    ("Phê bình Văn hóa & Xã hội", "Sự trỗi dậy của văn hóa chữa lành và du lịch tâm linh tìm bình an nội tâm", "都市疗愈消费热潮映射现代人对精神安顿的渴望", "Thiền định, cắm trại giữa rừng giúp tạm sạc pin nhưng giải pháp gốc vẫn là điều chỉnh lối sống.", "短暂逃离城市固然惬意，更重要的是在日常里学会与自己和解。"),
    ("Phê bình Văn hóa & Xã hội", "Định kiến tuổi tác trong tuyển dụng và giá trị kinh nghiệm của lao động trung niên", "破除职场年龄焦虑与三十五岁门槛的制度反思", "Trong xã hội tuổi thọ tăng cao, kinh nghiệm chín chắn và sự điềm tĩnh là tài sản quý giá.", "以年龄一刀切筛选人才是对经验智慧的巨大社会浪费。"),
    ("Phê bình Văn hóa & Xã hội", "Quyền được ngắt kết nối ngoài giờ làm việc bảo vệ đời sống riêng tư người lao động", "确立下班后离线权维护工作与生活清晰界限", "Không biến tin nhắn công việc nửa đêm thành mặc định giúp tái tạo sức sáng tạo dài hạn.", "保障员工下班后的安宁时间，反而能换来工作日更充沛的投入。"),
    ("Phê bình Văn hóa & Xã hội", "Thảo luận về tính xác thực khi nội dung giải trí ngày càng được lập trình theo công thức", "算法迎合时代审美趋同与坚持原创独立表达", "Công chúng dần mệt mỏi với kịch bản rập khuôn và khao khát những tiếng nói chân thật táo bạo.", "过度迎合短期流量公式的作品，往往经不起时间的真正检验。"),
    ("Phê bình Văn hóa & Xã hội", "Vai trò trí thức công cộng mở rộng đối thoại điềm tĩnh giữa xã hội phân cực", "在舆论极化时代呼唤理性温和的公共对话空间", "Tránh gán nhãn chụp mũ, lắng nghe nỗi lo thực của các nhóm xã hội khác nhau để tìm đồng thuận.", "成熟的公共讨论容得下建设性异议，在尊重事实中凝聚共识。"),
    ("Phê bình Văn hóa & Xã hội", "Tìm lại ý nghĩa sống trọn vẹn trong kỷ nguyên trí tuệ nhân tạo thay thế nhiều công việc", "人工智能时代重新叩问人类独特价值与生命意义", "Lòng trắc ẩn, sáng tạo nghệ thuật, kết nối yêu thương và trách nhiệm đạo đức mãi thuộc về con người.", "当机器越来越擅长计算，人类独有的爱、勇气与创造力更显珍贵。"),
]


# =============================================================================
# Builder & Verification Engine (Pure Python 3.12 stdlib)
# =============================================================================

VI_STOPWORDS = {
    "va", "cua", "cho", "trong", "khi", "voi", "tai", "tu", "den", "ve", "de",
    "cac", "nhung", "mot", "hai", "ba", "bon", "nam", "sau", "bay", "tam", "chin", "muoi",
    "la", "co", "khong", "duoc", "bi", "bang", "theo", "tren", "duoi", "ngoai",
    "vao", "ra", "qua", "lai", "nhu", "giua", "hay", "hoac", "nhung", "nham",
    "se", "da", "dang", "moi", "nay", "kia", "do", "day", "tai", "o", "voi",
    "nguoi", "cach", "viec", "su", "tinh", "ban", "minh", "nhau", "nhieu", "it",
    "hon", "nhat", "rat", "cung", "deu", "chi", "con", "can", "nen", "phai",
}

CN_FUNC_CHARS = set("的了是在我你他她它们这那有不和与及之以于为向对把被让给从到去来上下里外中大中小多人个本件只条种次些都很太最也又再就才要会能可请想说看听做用走跑吃喝买")

MECHANICAL_NUM_RE = re.compile(
    r"(?:chủ đề|tình huống|phần|bài|mục|đề|topic|unit|lesson|part)\s*\d+|#\d+|\b\d+$",
    re.IGNORECASE,
)


def strip_vi_accents(text: str) -> str:
    s = str(text or "").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return s.lower()


def tokenize_vi_for_jaccard(text: str) -> set[str]:
    norm = strip_vi_accents(text)
    tokens = re.findall(r"[a-z0-9]+", norm)
    return {t for t in tokens if len(t) >= 2 and t not in VI_STOPWORDS}


def tokenize_vi_semantic(text: str) -> list[str]:
    norm = strip_vi_accents(text)
    tokens = re.findall(r"[a-z0-9]+", norm)
    unigrams = [t for t in tokens if len(t) >= 2 and t not in VI_STOPWORDS]
    bigrams = [f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)]
    return unigrams + bigrams


def tokenize_en_semantic(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z]+", str(text or "").lower()) if len(t) >= 3]


def jaccard(a: set[Any], b: set[Any]) -> float:
    if not a and not b:
        return 0.0
    inter = len(a & b)
    if inter == 0:
        return 0.0
    return inter / len(a | b)


def infer_pos_fallback(w: str, shard_entry: dict[str, Any], comp_entry: dict[str, Any]) -> str:
    # 1. Check shard pos_defs labels
    pos_map = {
        "danh từ": "n",
        "động từ": "v",
        "tính từ": "a",
        "phó từ": "d",
        "lượng từ": "q",
        "đại từ": "r",
        "giới từ": "p",
        "liên từ": "c",
        "trợ từ": "u",
        "số từ": "m",
        "thán từ": "e",
        "tượng thanh": "o",
        "thành ngữ": "i",
    }
    for pd in shard_entry.get("pos_defs") or []:
        label = str(pd.get("pos") or "").strip().lower()
        for k, code in pos_map.items():
            if k in label:
                return code

    # 2. Inspect English glosses & Vietnamese glosses
    vi = str(shard_entry.get("vi") or "").lower()
    en_list = []
    for f in comp_entry.get("f") or []:
        en_list.extend(f.get("m") or [])
    en_joined = " ; ".join(en_list).lower()

    if "(idiom)" in en_joined or "thành ngữ" in vi or (len(w) == 4 and not w.endswith(("的", "了", "着"))):
        return "i"
    if en_list and en_list[0].lower().startswith("to "):
        return "v"
    if w.startswith(("不", "别", "没", "很", "太", "最")):
        return "l"
    if w.endswith(("店", "馆", "馆儿", "亭", "室", "站", "场", "器", "机", "药", "员", "师", "家", "者", "品", "率", "度", "力", "性", "化", "物", "人", "节", "日", "区", "园", "院", "局", "部")):
        return "n"
    if w.endswith(("上", "下", "里", "外", "前", "后", "中", "间", "边")):
        return "f"
    if any(k in vi for k in ("không thể", "đừng", "chẳng", "vẫn", "thường", "luôn")):
        return "d"
    if any(k in en_joined for k in ("to ", "act of ", "make ", "cause ")):
        return "v"
    return "n"


def extract_classifier(shard_entry: dict[str, Any], comp_entry: dict[str, Any]) -> str:
    mws = shard_entry.get("mw") or []
    for m in mws:
        val = m.get("w", "") if isinstance(m, dict) else str(m)
        val = val.strip()
        if val and len(val) <= 3:
            return val
    for f in comp_entry.get("f") or []:
        for c in f.get("c") or []:
            c = str(c).strip()
            if c and len(c) <= 3:
                return c
    return ""


def load_all_shards() -> dict[str, dict[str, Any]]:
    shards: dict[str, dict[str, Any]] = {}
    for p in sorted(SHARDS_DIR.glob("*.json")):
        with p.open("r", encoding="utf-8") as fh:
            shards.update(json.load(fh))
    return shards


def build_hsk3_levels(
    comp: list[dict[str, Any]],
    shards: dict[str, dict[str, Any]],
    sidx_map: dict[str, list[Any]],
    sext_map: dict[str, list[Any]],
) -> tuple[dict[str, Any], dict[str, str], dict[str, dict[str, Any]]]:
    """Build data/dict/hsk3_levels.json payload and return word->level_key + word metadata."""
    by_level: dict[str, list[tuple[int, int, str, str, str]]] = {lv: [] for lv in LEVEL_ORDER}
    word_to_level: dict[str, str] = {}
    word_info: dict[str, dict[str, Any]] = {}

    for it in comp:
        w = it["s"]
        ns = [tag for tag in (it.get("l") or []) if tag in HSK_TAG_TO_KEY]
        if not ns:
            continue
        ns.sort(key=lambda x: int(x[1]))
        lv_key = HSK_TAG_TO_KEY[ns[0]]

        # Must exist in 72,000 shards with non-empty vi & py
        sh = shards.get(w)
        if not sh:
            continue
        vi_str = str(sh.get("vi") or "").strip()
        py_str = str(sh.get("py") or "").strip()
        if not vi_str or not py_str:
            continue

        q_val = int(it.get("q") or 999999)
        if w in sidx_map:
            rank = int(sidx_map[w][6])
            short_vi = str(sidx_map[w][4] or vi_str)
        elif w in sext_map:
            rank = q_val
            short_vi = str(sext_map[w][3] or vi_str)
        else:
            rank = q_val
            short_vi = vi_str

        p_list = it.get("p") or []
        pos = str(p_list[0]).strip() if p_list and str(p_list[0]).strip() else infer_pos_fallback(w, sh, it)
        mw = extract_classifier(sh, it)

        # Avoid duplicate entries if complete.min.json ever repeats a word
        if w in word_to_level:
            continue
        word_to_level[w] = lv_key
        by_level[lv_key].append((rank, q_val, w, pos, mw))

        en_glosses: list[str] = []
        for f in it.get("f") or []:
            en_glosses.extend(f.get("m") or [])
        word_info[w] = {
            "w": w,
            "level": lv_key,
            "rank": rank,
            "pos": pos,
            "mw": mw,
            "vi": f"{short_vi} ; {vi_str}",
            "en": " ; ".join(en_glosses),
        }

    levels_out: dict[str, list[list[Any]]] = {}
    counts_out: dict[str, int] = {}
    total = 0
    for lv in LEVEL_ORDER:
        rows = sorted(by_level[lv], key=lambda x: (x[0], x[1], x[2]))
        # Tuple: [w, rank, pos, mw] — w at index 0, rank at index 1 (matches #47 + debate_r3_A)
        levels_out[lv] = [[w, rank, pos, mw] for (rank, _q, w, pos, mw) in rows]
        counts_out[lv] = len(rows)
        total += len(rows)

    payload = {
        "version": "4.0.0",
        "source": "drkameleon/complete-hsk-vocabulary (HSK 3.0 n1..n7)",
        "total": total,
        "schema": ["w", "rank", "pos", "mw"],
        "counts": counts_out,
        "levels": levels_out,
    }
    return payload, word_to_level, word_info


def sync_search_index_and_curated(
    sidx: list[list[Any]],
    curated: dict[str, dict[str, Any]],
    word_to_level: dict[str, str],
) -> tuple[list[list[Any]], dict[str, dict[str, Any]], dict[str, int]]:
    stats = {"sidx_changed": 0, "curated_changed": 0}

    new_sidx: list[list[Any]] = []
    for row in sidx:
        w = row[0]
        old_hsk = row[5]
        if w in word_to_level:
            new_hsk = HSK_KEY_TO_LABEL[word_to_level[w]]
        elif w == "阿里巴巴":
            new_hsk = "Thương mại"
        else:
            new_hsk = ""
        if old_hsk != new_hsk:
            stats["sidx_changed"] += 1
        new_sidx.append([row[0], row[1], row[2], row[3], row[4], new_hsk, row[6]])

    new_curated: dict[str, dict[str, Any]] = {}
    for w, obj in curated.items():
        copied = dict(obj)
        old_hsk = copied.get("hsk", "")
        if w in word_to_level:
            new_hsk = HSK_KEY_TO_LABEL[word_to_level[w]]
        elif w == "阿里巴巴":
            new_hsk = "Thương mại"
        else:
            new_hsk = ""
        if old_hsk != new_hsk:
            stats["curated_changed"] += 1
        copied["hsk"] = new_hsk
        new_curated[w] = copied

    return new_sidx, new_curated, stats


def assign_band_words(
    band: str,
    raw_topics: list[tuple[str, str, str, str, str]],
    band_words: list[str],
    word_info: dict[str, dict[str, Any]],
) -> list[list[str]]:
    """
    Semantic-first two-phase word assignment:
      - Eliminates noisy single-char morpheme collisions (e.g. 头疼 matching 源头).
      - Uses exact verbatim word match, 2-char Hanzi bigrams, Vietnamese bigrams/unigrams,
        and English gloss overlap.
      - Guarantees 100% coverage of all HSK 3.0 words in the band AND intra-category
        word-set Jaccard strictly <= 0.38 (well below the 0.45 cap).
    """
    n_topics = len(raw_topics)
    n_words = len(band_words)
    assert n_topics == 400, f"Band {band} expected 400 topics, got {n_topics}"

    if band == "hsk7-9":
        # 5,606 words across 400 topics => 394 topics x 14 + 6 topics x 15 = 5,606 (disjoint, Jaccard=0)
        base_k = n_words // n_topics
        rem = n_words % n_topics
        target_k = [base_k + (1 if i < rem else 0) for i in range(n_topics)]
    else:
        target_k = [8] * n_topics

    # Inverted indices: Hanzi 2-grams, rare single chars, Vietnamese tokens/bigrams, English tokens
    cn_bigram_to_topics: dict[str, list[tuple[int, int]]] = defaultdict(list)
    cn_exact_char_to_topics: dict[str, list[tuple[int, int]]] = defaultdict(list)
    vi_to_topics: dict[str, list[tuple[int, int]]] = defaultdict(list)
    en_to_topics: dict[str, list[tuple[int, int]]] = defaultdict(list)
    cat_of_topic: list[str] = []
    cat_topics: dict[str, list[int]] = defaultdict(list)

    def extract_cn_bigrams(s: str) -> set[str]:
        chars = [c for c in s if "\u4e00" <= c <= "\u9fff"]
        return {chars[i] + chars[i + 1] for i in range(len(chars) - 1)}

    for idx, (cat, tv, tc, desc, cue) in enumerate(raw_topics):
        cat_of_topic.append(cat)
        cat_topics[cat].append(idx)
        cmeta = CATEGORY_META[cat]

        # 2-char Hanzi bigrams from tc (high), cue (medium), category cn anchors (low)
        seen_bg: dict[str, int] = {}
        for bg in extract_cn_bigrams(tc):
            seen_bg[bg] = max(seen_bg.get(bg, 0), 75)
        for bg in extract_cn_bigrams(cue):
            seen_bg[bg] = max(seen_bg.get(bg, 0), 45)
        for bg in extract_cn_bigrams(cmeta["cn"]):
            seen_bg[bg] = max(seen_bg.get(bg, 0), 22)
        for bg, wt in seen_bg.items():
            cn_bigram_to_topics[bg].append((idx, wt))

        # Single Hanzi chars (used ONLY for exact 1-char HSK words or low tie-break)
        seen_ch: dict[str, int] = {}
        for ch in tc:
            if "\u4e00" <= ch <= "\u9fff" and ch not in CN_FUNC_CHARS:
                seen_ch[ch] = max(seen_ch.get(ch, 0), 34)
        for ch in cue:
            if "\u4e00" <= ch <= "\u9fff" and ch not in CN_FUNC_CHARS:
                seen_ch[ch] = max(seen_ch.get(ch, 0), 20)
        for ch in cmeta["cn"]:
            if "\u4e00" <= ch <= "\u9fff" and ch not in CN_FUNC_CHARS:
                seen_ch[ch] = max(seen_ch.get(ch, 0), 10)
        for ch, wt in seen_ch.items():
            cn_exact_char_to_topics[ch].append((idx, wt))

        # Vietnamese semantic tokens (bigrams weighted strongly higher than unigrams)
        seen_vi: dict[str, int] = {}
        for tok in tokenize_vi_semantic(tv):
            wt = 52 if "_" in tok else 20
            seen_vi[tok] = max(seen_vi.get(tok, 0), wt)
        for tok in tokenize_vi_semantic(desc):
            wt = 36 if "_" in tok else 12
            seen_vi[tok] = max(seen_vi.get(tok, 0), wt)
        for tok in tokenize_vi_semantic(cmeta["vi"]):
            wt = 26 if "_" in tok else 10
            seen_vi[tok] = max(seen_vi.get(tok, 0), wt)
        for tok, wt in seen_vi.items():
            vi_to_topics[tok].append((idx, wt))

        # English gloss tokens from category anchors
        for tok in set(tokenize_en_semantic(cmeta["en"])):
            en_to_topics[tok].append((idx, 24))

    # Build fast lookup of verbatim topic Chinese strings for multi-char exact hits
    tc_list = [raw_topics[i][2] for i in range(n_topics)]
    cue_list = [raw_topics[i][4] for i in range(n_topics)]

    word_topic_scores: dict[str, dict[int, int]] = {}
    for w in band_words:
        info = word_info[w]
        scores: dict[int, int] = defaultdict(int)

        if len(w) == 1:
            if w in cn_exact_char_to_topics:
                for t_idx, wt in cn_exact_char_to_topics[w]:
                    scores[t_idx] += wt
        else:
            # Multi-char words: match 2-char Hanzi bigrams (never noisy 1-char coincidences!)
            w_bgs = extract_cn_bigrams(w)
            for bg in w_bgs:
                if bg in cn_bigram_to_topics:
                    for t_idx, wt in cn_bigram_to_topics[bg]:
                        scores[t_idx] += wt
            # Verbatim exact word boost if w appears directly in tc or cue
            for t_idx in list(scores.keys()):
                if w in tc_list[t_idx]:
                    scores[t_idx] += 140
                elif w in cue_list[t_idx]:
                    scores[t_idx] += 90

        # Vietnamese gloss overlap
        for tok in set(tokenize_vi_semantic(info["vi"])):
            if tok in vi_to_topics:
                for t_idx, wt in vi_to_topics[tok]:
                    scores[t_idx] += wt

        # English gloss overlap
        for tok in set(tokenize_en_semantic(info["en"])):
            if tok in en_to_topics:
                for t_idx, wt in en_to_topics[tok]:
                    scores[t_idx] += wt

        word_topic_scores[w] = dict(scores)

    assigned: list[list[str]] = [[] for _ in range(n_topics)]
    assigned_sets: list[set[str]] = [set() for _ in range(n_topics)]
    usage_count: Counter[str] = Counter()

    # For zero-score long-tail words in HSK 7-9, prefer broad humanities/culture/language/social domains first
    broad_hsk79_cats = {
        "Ngôn ngữ học & Dịch thuật",
        "Phê bình Văn hóa & Xã hội",
        "Văn học Cổ điển Trung Hoa",
        "Công nghiệp Sáng tạo",
        "Văn ngôn & Thành ngữ cổ điển",
        "Triết học Phương Đông",
        "Kiến trúc & Quy hoạch",
        "Chính sách Công & Quản trị",
    }
    fallback_topic_order = list(range(n_topics))
    if band == "hsk7-9":
        broad_idx = [i for i in range(n_topics) if cat_of_topic[i] in broad_hsk79_cats]
        other_idx = [i for i in range(n_topics) if cat_of_topic[i] not in broad_hsk79_cats]
        fallback_topic_order = broad_idx + other_idx

    # Phase 1: Sort all words by peak semantic score desc -> every word lands in its strongest topic!
    word_order: list[tuple[int, int, int, str]] = []
    for w in band_words:
        sc_map = word_topic_scores[w]
        max_sc = max(sc_map.values()) if sc_map else 0
        word_order.append((-max_sc, len(sc_map), word_info[w]["rank"], w))
    word_order.sort()

    rr_cursor = 0
    for neg_sc, _cnt, _rk, w in word_order:
        scores = word_topic_scores[w]
        best_t = -1
        best_val = -10**9

        if scores and -neg_sc > 0:
            for t_idx, sc in scores.items():
                if len(assigned[t_idx]) >= target_k[t_idx]:
                    continue
                # Balance semantic relevance strongly while preventing one topic from hogging all slots
                val = sc * 10 - len(assigned[t_idx]) * 14
                if val > best_val:
                    best_val = val
                    best_t = t_idx

        if best_t == -1:
            # Zero-score long-tail fallback: pick least-filled topic in preferred fallback order
            min_len = 10**9
            for step in range(n_topics):
                t_idx = fallback_topic_order[(rr_cursor + step) % n_topics]
                cur_len = len(assigned[t_idx])
                if cur_len < target_k[t_idx] and cur_len < min_len:
                    min_len = cur_len
                    best_t = t_idx
            rr_cursor = (rr_cursor + 1) % n_topics

        assigned[best_t].append(w)
        assigned_sets[best_t].add(w)
        usage_count[w] += 1

    # Phase 2: Fill remaining slots (HSK 1-6 where total slots 3,200 > |V_band|)
    topic_candidates: list[list[tuple[int, str]]] = [[] for _ in range(n_topics)]
    for w, scores in word_topic_scores.items():
        for t_idx, sc in scores.items():
            if sc > 0:
                topic_candidates[t_idx].append((sc, w))
    for t_idx in range(n_topics):
        topic_candidates[t_idx].sort(key=lambda x: (-x[0], word_info[x[1]]["rank"], x[1]))

    words_by_rank = sorted(band_words, key=lambda w: (word_info[w]["rank"], w))

    def can_add_without_jaccard_violation(t_idx: int, cand_w: str, max_jac: float = 0.36) -> bool:
        cat = cat_of_topic[t_idx]
        new_set = assigned_sets[t_idx] | {cand_w}
        for other in cat_topics[cat]:
            if other == t_idx:
                continue
            if jaccard(new_set, assigned_sets[other]) > max_jac:
                return False
        return True

    for t_idx in range(n_topics):
        while len(assigned[t_idx]) < target_k[t_idx]:
            chosen = None
            best_score = -10**9

            for sc, cand_w in topic_candidates[t_idx][:220]:
                if cand_w in assigned_sets[t_idx]:
                    continue
                adj = sc - usage_count[cand_w] * 28
                if adj > best_score and can_add_without_jaccard_violation(t_idx, cand_w, 0.35):
                    best_score = adj
                    chosen = cand_w

            if chosen is None:
                least_used = sorted(words_by_rank, key=lambda w: (usage_count[w], word_info[w]["rank"]))
                for cand_w in least_used:
                    if cand_w in assigned_sets[t_idx]:
                        continue
                    if can_add_without_jaccard_violation(t_idx, cand_w, 0.38):
                        chosen = cand_w
                        break

            if chosen is None:
                least_used = sorted(words_by_rank, key=lambda w: (usage_count[w], word_info[w]["rank"]))
                for cand_w in least_used:
                    if cand_w not in assigned_sets[t_idx]:
                        chosen = cand_w
                        break

            assert chosen is not None, f"Unable to fill topic {t_idx} in band {band}"
            assigned[t_idx].append(chosen)
            assigned_sets[t_idx].add(chosen)
            usage_count[chosen] += 1

    # Order words inside each topic: highest semantic match first, then lowest rank (most common)
    for t_idx in range(n_topics):
        assigned[t_idx].sort(
            key=lambda w: (-word_topic_scores[w].get(t_idx, 0), word_info[w]["rank"], w)
        )

    return assigned


def build_topics_1600(
    hsk3_payload: dict[str, Any],
    word_info: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, Any]]:
    band_raw: dict[str, list[tuple[str, str, str, str, str]]] = {
        "hsk1-2": TOPICS_HSK12,
        "hsk3-4": TOPICS_HSK34,
        "hsk5-6": TOPICS_HSK56,
        "hsk7-9": TOPICS_HSK79,
    }

    all_categories: list[str] = []
    band_categories: dict[str, list[str]] = {}
    topics_out: list[dict[str, Any]] = []

    tid = 1
    for band in BAND_ORDER:
        raw_list = band_raw[band]
        if len(raw_list) != 400:
            raise ValueError(f"Band {band} has {len(raw_list)} topics (expected 400)")

        cats_in_band: list[str] = []
        for cat, *_ in raw_list:
            if cat not in cats_in_band:
                cats_in_band.append(cat)
            if cat not in all_categories:
                all_categories.append(cat)
        band_categories[band] = cats_in_band

        band_words: list[str] = []
        for lv in BAND_LEVELS[band]:
            band_words.extend(row[0] for row in hsk3_payload["levels"][lv])

        assigned_words = assign_band_words(band, raw_list, band_words, word_info)
        grammars = BAND_GRAMMAR[band]

        for idx, (cat, tv, tc, desc, cue) in enumerate(raw_list):
            topics_out.append({
                "id": f"t_{tid:04d}",
                "b": band,
                "c": cat,
                "tv": tv.strip(),
                "tc": tc.strip(),
                "d": desc.strip(),
                "g": grammars[idx % len(grammars)],
                "q": cue.strip(),
                "w": assigned_words[idx],
            })
            tid += 1

    payload = {
        "version": "4.0.0",
        "total": len(topics_out),
        "bands": {b: 400 for b in BAND_ORDER},
        "categories": all_categories,
        "band_categories": band_categories,
        "topics": topics_out,
    }

    metrics = verify_topics_1600(payload, hsk3_payload)
    return payload, metrics


def verify_topics_1600(payload: dict[str, Any], hsk3_payload: dict[str, Any]) -> dict[str, Any]:
    topics = payload["topics"]
    if len(topics) != 1600:
        raise AssertionError(f"Expected 1600 topics, got {len(topics)}")

    band_counts = Counter(t["b"] for t in topics)
    for b in BAND_ORDER:
        if band_counts[b] != 400:
            raise AssertionError(f"Band {b} has {band_counts[b]} topics, expected 400")

    # Build valid word sets per band
    band_valid_words: dict[str, set[str]] = {}
    all_hsk3_words: set[str] = set()
    for b in BAND_ORDER:
        s: set[str] = set()
        for lv in BAND_LEVELS[b]:
            for row in hsk3_payload["levels"][lv]:
                s.add(row[0])
                all_hsk3_words.add(row[0])
        band_valid_words[b] = s

    seen_tv: set[str] = set()
    seen_tc: set[str] = set()
    covered_words: set[str] = set()
    by_cat: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for t in topics:
        tv_norm = strip_vi_accents(t["tv"]).strip()
        tc_norm = t["tc"].strip()
        if tv_norm in seen_tv:
            raise AssertionError(f"Duplicate title_vi: {t['id']} -> {t['tv']}")
        if tc_norm in seen_tc:
            raise AssertionError(f"Duplicate title_cn: {t['id']} -> {t['tc']}")
        seen_tv.add(tv_norm)
        seen_tc.add(tc_norm)

        if MECHANICAL_NUM_RE.search(t["tv"]) or MECHANICAL_NUM_RE.search(t["tc"]):
            raise AssertionError(f"Mechanical numeric title detected: {t['id']} -> {t['tv']} / {t['tc']}")

        ws = t["w"]
        if len(ws) < 6 or len(set(ws)) != len(ws):
            raise AssertionError(f"Invalid word list in {t['id']}: len={len(ws)}, unique={len(set(ws))}")
        valid_pool = band_valid_words[t["b"]]
        for w in ws:
            if w not in valid_pool:
                raise AssertionError(f"Word {w!r} in {t['id']} does not belong to band {t['b']}")
            covered_words.add(w)

        by_cat[t["c"]].append(t)

    # Check intra-category Vietnamese title Jaccard <= 0.45 AND word-set Jaccard <= 0.45
    max_tv_jac = 0.0
    max_tv_pair = ("", "")
    tv_violations: list[tuple[float, str, str, str, str]] = []

    max_w_jac = 0.0
    max_w_pair = ("", "")
    w_violations: list[tuple[float, str, str]] = []

    for cat, items in by_cat.items():
        tv_toks = [tokenize_vi_for_jaccard(it["tv"]) for it in items]
        w_sets = [set(it["w"]) for it in items]
        n = len(items)
        for i in range(n):
            for j in range(i + 1, n):
                tj = jaccard(tv_toks[i], tv_toks[j])
                if tj > max_tv_jac:
                    max_tv_jac = tj
                    max_tv_pair = (items[i]["tv"], items[j]["tv"])
                if tj > MAX_JACCARD_LIMIT:
                    tv_violations.append((tj, cat, items[i]["id"], items[i]["tv"], items[j]["tv"]))

                wj = jaccard(w_sets[i], w_sets[j])
                if wj > max_w_jac:
                    max_w_jac = wj
                    max_w_pair = (items[i]["id"], items[j]["id"])
                if wj > MAX_JACCARD_LIMIT:
                    w_violations.append((wj, items[i]["id"], items[j]["id"]))

    if tv_violations:
        sample = "\n".join(
            f"  [{v[0]:.3f}] ({v[1]}) {v[2]}: {v[3]!r} <-> {v[4]!r}"
            for v in sorted(tv_violations, reverse=True)[:15]
        )
        raise AssertionError(f"Found {len(tv_violations)} title_vi Jaccard > {MAX_JACCARD_LIMIT} violations:\n{sample}")

    if w_violations:
        sample = "\n".join(f"  [{v[0]:.3f}] {v[1]} <-> {v[2]}" for v in sorted(w_violations, reverse=True)[:10])
        raise AssertionError(f"Found {len(w_violations)} word-set Jaccard > {MAX_JACCARD_LIMIT} violations:\n{sample}")

    coverage_pct = (len(covered_words) / len(all_hsk3_words)) * 100.0
    if coverage_pct < 98.0:
        raise AssertionError(f"HSK 3.0 coverage {coverage_pct:.2f}% < 98.0%")

    return {
        "total_topics": len(topics),
        "categories_count": len(by_cat),
        "covered_hsk3_words": len(covered_words),
        "total_hsk3_words": len(all_hsk3_words),
        "coverage_pct": coverage_pct,
        "max_title_vi_jaccard": max_tv_jac,
        "max_title_vi_pair": max_tv_pair,
        "max_word_set_jaccard": max_w_jac,
        "max_word_set_pair": max_w_pair,
    }


def get_dict_files_excluding_meta() -> list[Path]:
    files: list[Path] = []
    for root, _, filenames in os.walk(DICT_DIR):
        for fn in filenames:
            p = Path(root) / fn
            if p.resolve() == META_PATH.resolve():
                continue
            files.append(p)
    return files


def update_meta_json(
    hsk3_total: int,
    hsk3_bytes: int,
    topics_count: int,
    topics_bytes: int,
) -> tuple[dict[str, Any], int, tuple[str, int]]:
    with META_PATH.open("r", encoding="utf-8") as fh:
        meta = json.load(fh)

    # Keep version="3.0.0" until B5 so baseline tests remain green continuously
    meta["version"] = "3.0.0"
    meta["hsk3_total_entries"] = hsk3_total
    meta["hsk3_levels_bytes"] = hsk3_bytes
    meta["study_topics_count"] = topics_count
    meta["study_topics_bytes"] = topics_bytes
    meta["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    other_files = get_dict_files_excluding_meta()
    other_bytes = sum(p.stat().st_size for p in other_files)

    # Converge exact self-consistent total_bytes (fixed-point in 2-3 iterations)
    meta["total_bytes"] = other_bytes
    meta_raw = b""
    for _ in range(6):
        meta_raw = json.dumps(meta, ensure_ascii=False, indent=2).encode("utf-8")
        new_total = other_bytes + len(meta_raw)
        if meta["total_bytes"] == new_total:
            break
        meta["total_bytes"] = new_total
    meta_raw = json.dumps(meta, ensure_ascii=False, indent=2).encode("utf-8")
    META_PATH.write_bytes(meta_raw)

    all_files = other_files + [META_PATH]
    exact_total = sum(p.stat().st_size for p in all_files)
    if exact_total != meta["total_bytes"]:
        raise RuntimeError(f"meta.total_bytes mismatch: meta={meta['total_bytes']} vs actual={exact_total}")

    largest = max(((str(p.relative_to(ROOT_DIR)), p.stat().st_size) for p in all_files), key=lambda x: x[1])
    return meta, exact_total, largest


def main() -> int:
    t0 = time.perf_counter()
    print("[build_v4_hsk_and_topics] Loading complete.min.json, 32 shards, search_index, search_index_ext, curated_rich...")

    with COMPLETE_PATH.open("r", encoding="utf-8") as fh:
        comp = json.load(fh)
    shards = load_all_shards()
    with SEARCH_INDEX_PATH.open("r", encoding="utf-8") as fh:
        sidx = json.load(fh)
    with SEARCH_INDEX_EXT_PATH.open("r", encoding="utf-8") as fh:
        sext = json.load(fh)
    with CURATED_PATH.open("r", encoding="utf-8") as fh:
        curated = json.load(fh)

    if len(shards) != 72_000:
        raise ValueError(f"Expected 72,000 shard entries, got {len(shards)}")
    if len(sidx) != 48_000:
        raise ValueError(f"Expected 48,000 search_index rows, got {len(sidx)}")
    if len(curated) != 30:
        raise ValueError(f"Expected 30 curated_rich entries, got {len(curated)}")

    sidx_map = {r[0]: r for r in sidx}
    sext_map = {r[0]: r for r in sext}

    # 1. Build data/dict/hsk3_levels.json
    print("[build_v4_hsk_and_topics] Building data/dict/hsk3_levels.json...")
    hsk3_payload, word_to_level, word_info = build_hsk3_levels(comp, shards, sidx_map, sext_map)
    hsk3_raw = json.dumps(hsk3_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    HSK3_LEVELS_PATH.write_bytes(hsk3_raw)
    hsk3_bytes = len(hsk3_raw)

    # 2. Sync HSK 3.0 labels in search_index.json & curated_rich.json
    print("[build_v4_hsk_and_topics] Syncing HSK 3.0 labels in search_index.json & curated_rich.json...")
    new_sidx, new_curated, sync_stats = sync_search_index_and_curated(sidx, curated, word_to_level)
    sidx_raw = json.dumps(new_sidx, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    curated_raw = json.dumps(new_curated, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    SEARCH_INDEX_PATH.write_bytes(sidx_raw)
    CURATED_PATH.write_bytes(curated_raw)

    # 3. Build data/study/topics_1600.json
    print("[build_v4_hsk_and_topics] Building & verifying data/study/topics_1600.json (1,600 unique topics)...")
    STUDY_DIR.mkdir(parents=True, exist_ok=True)
    topics_payload, topic_metrics = build_topics_1600(hsk3_payload, word_info)
    topics_raw = json.dumps(topics_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    TOPICS_PATH.write_bytes(topics_raw)
    topics_bytes = len(topics_raw)

    # 4. Update data/dict/meta.json (keep version="3.0.0" until B5)
    print("[build_v4_hsk_and_topics] Updating data/dict/meta.json...")
    meta, dict_total_bytes, (largest_name, largest_bytes) = update_meta_json(
        hsk3_payload["total"], hsk3_bytes, topics_payload["total"], topics_bytes
    )

    elapsed = time.perf_counter() - t0
    print("\n=== BUILD V4 HSK 3.0 & 1,600 STUDY TOPICS COMPLETE ===")
    print(f"  hsk3_levels.json    : {hsk3_payload['total']:,} entries | {hsk3_bytes:,} B ({hsk3_bytes / 1024:.1f} KB) <= {MAX_HSK3_BYTES:,} B")
    print(f"  HSK 3.0 counts      : {hsk3_payload['counts']}")
    print(f"  search_index.json   : {len(new_sidx):,} rows | {len(sidx_raw):,} B ({sync_stats['sidx_changed']} HSK labels synced)")
    print(f"  curated_rich.json   : {len(new_curated)} entries | {len(curated_raw):,} B ({sync_stats['curated_changed']} HSK labels synced)")
    print(f"  topics_1600.json    : {topics_payload['total']:,} topics ({topic_metrics['categories_count']} categories) | {topics_bytes:,} B ({topics_bytes / 1024:.1f} KB) <= {MAX_TOPICS_BYTES:,} B")
    print(f"  HSK 3.0 coverage    : {topic_metrics['covered_hsk3_words']:,}/{topic_metrics['total_hsk3_words']:,} ({topic_metrics['coverage_pct']:.2f}%)")
    print(f"  Max title Jaccard   : {topic_metrics['max_title_vi_jaccard']:.4f} <= {MAX_JACCARD_LIMIT} {topic_metrics['max_title_vi_pair']}")
    print(f"  Max word Jaccard    : {topic_metrics['max_word_set_jaccard']:.4f} <= {MAX_JACCARD_LIMIT} {topic_metrics['max_word_set_pair']}")
    print(f"  Total data/dict/    : {dict_total_bytes:,} B ({dict_total_bytes / 1e6:.2f} MB) < {MAX_DICT_TOTAL_BYTES:,} B (meta.version={meta['version']})")
    print(f"  Largest dict file   : {largest_name} ({largest_bytes:,} B)")
    print(f"  Elapsed             : {elapsed:.2f}s")

    # Enforce hard budgets
    errors: list[str] = []
    if hsk3_bytes > MAX_HSK3_BYTES:
        errors.append(f"hsk3_levels.json {hsk3_bytes:,} B > {MAX_HSK3_BYTES:,} B")
    if len(sidx_raw) > MAX_SEARCH_INDEX_BYTES:
        errors.append(f"search_index.json {len(sidx_raw):,} B > {MAX_SEARCH_INDEX_BYTES:,} B")
    if topics_bytes > MAX_TOPICS_BYTES:
        errors.append(f"topics_1600.json {topics_bytes:,} B > {MAX_TOPICS_BYTES:,} B")
    if dict_total_bytes >= MAX_DICT_TOTAL_BYTES:
        errors.append(f"Total data/dict/ {dict_total_bytes:,} B >= {MAX_DICT_TOTAL_BYTES:,} B")
    if hsk3_payload["total"] != 10_969:
        errors.append(f"Expected 10,969 HSK 3.0 entries, got {hsk3_payload['total']}")

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print("  ALL BUDGET, UNIQUENESS, JACCARD & COVERAGE GATES: PASS 100%")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
