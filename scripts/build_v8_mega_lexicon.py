#!/usr/bin/env python3
"""
HanCidian v8.0.0 — Mega-Lexicon, Idioms & Corpus Example Index Builder
Pure Python 3.12 stdlib (zero pip dependencies, zero external runtime calls).

Reads real open-source caches already in tmp/dict_cache/ & data/dict/ & data/exams/:
  - tmp/dict_cache/CVDICT.u8
  - tmp/dict_cache/zhvi.js
  - tmp/dict_cache/complete.min.json
  - tmp/dict_cache/kVietnamese.json
  - tmp/dict_cache/sinoViet-overrides.json
  - data/dict/shards/00.json .. 1f.json (72,000 base headwords)
  - data/dict/curated_rich.json
  - data/exams/hsk123_listening_corpus.json
  - data/exams/hsk456_listening_corpus.json

Outputs (under data/dict_v8/, compact JSON):
  1. data/dict_v8/polysemy_deep.json   (<= 6.5 MB)
  2. data/dict_v8/idioms_dict.json     (<= 5.5 MB)
  3. data/dict_v8/corpus_ex_index.json (<= 4.5 MB)
"""

from __future__ import annotations

import glob
import json
import os
import re
import sys
import time
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT_DIR / "tmp" / "dict_cache"
SHARDS_DIR = ROOT_DIR / "data" / "dict" / "shards"
CURATED_RICH_PATH = ROOT_DIR / "data" / "dict" / "curated_rich.json"
EXAMS_DIR = ROOT_DIR / "data" / "exams"
OUT_DIR = ROOT_DIR / "data" / "dict_v8"

MAX_POLYSEMY_BYTES = 6_500_000
MAX_IDIOMS_BYTES = 5_500_000
MAX_CORPUS_BYTES = 4_500_000

POS_MAP_VI: dict[str, str] = {
    "n": "Danh từ",
    "nr": "Danh từ riêng",
    "ns": "Địa danh",
    "nt": "Tổ chức",
    "nz": "Danh từ chuyên ngành",
    "t": "Danh từ thời gian",
    "s": "Danh từ phương vị",
    "f": "Phương vị từ",
    "v": "Động từ",
    "vn": "Động từ / Danh từ",
    "vd": "Động từ",
    "a": "Tính từ",
    "ad": "Tính từ",
    "an": "Tính từ / Danh từ",
    "d": "Phó từ",
    "m": "Số từ",
    "q": "Lượng từ",
    "r": "Đại từ",
    "p": "Giới từ",
    "c": "Liên từ",
    "u": "Trợ từ",
    "e": "Thán từ",
    "y": "Trợ từ ngữ khí",
    "o": "Từ tượng thanh",
    "b": "Từ khu biệt",
    "z": "Trạng thái từ",
    "l": "Thành ngữ",
    "i": "Thành ngữ",
    "j": "Từ viết tắt",
}

TONE_MARKS: dict[str, list[str]] = {
    "a": ["a", "ā", "á", "ǎ", "à", "a"],
    "e": ["e", "ē", "é", "ě", "è", "e"],
    "i": ["i", "ī", "í", "ǐ", "ì", "i"],
    "o": ["o", "ō", "ó", "ǒ", "ò", "o"],
    "u": ["u", "ū", "ú", "ǔ", "ù", "u"],
    "ü": ["ü", "ǖ", "ǘ", "ǚ", "ǜ", "ü"],
    "A": ["A", "Ā", "Á", "Ǎ", "À", "A"],
    "E": ["E", "Ē", "É", "Ě", "È", "E"],
    "I": ["I", "Ī", "Í", "Ǐ", "Ì", "I"],
    "O": ["O", "Ō", "Ó", "Ǒ", "Ò", "O"],
    "U": ["U", "Ū", "Ú", "Ǔ", "Ù", "U"],
    "Ü": ["Ü", "Ǖ", "Ǘ", "Ǚ", "Ǜ", "Ü"],
}


def numeric_syllable_to_marked(syll: str) -> str:
    s = syll.strip().replace("u:", "ü").replace("U:", "Ü").replace("v", "ü").replace("V", "Ü")
    if not s:
        return ""
    m = re.match(r"^([A-Za-züÜ]+)([1-5])$", s)
    if not m:
        return s
    base, tone_str = m.group(1), m.group(2)
    tone = int(tone_str)
    if tone == 5:
        return base
    low = base.lower()
    idx = -1
    if "a" in low:
        idx = low.index("a")
    elif "e" in low:
        idx = low.index("e")
    elif "ou" in low:
        idx = low.index("o")
    else:
        for i in range(len(low) - 1, -1, -1):
            if low[i] in "aeiouü":
                idx = i
                break
    if idx == -1:
        return base
    ch = base[idx]
    rep = TONE_MARKS.get(ch, [ch] * 6)[tone]
    return base[:idx] + rep + base[idx + 1:]


def numeric_pinyin_to_marked(py: str) -> str:
    py = py.replace("\u200b", " ").strip()
    if not py:
        return ""
    parts = [p for p in re.split(r"\s+", py) if p and p not in ("-", "·")]
    out = []
    for p in parts:
        if p == ",":
            if out:
                out[-1] = out[-1] + ","
            continue
        out.append(numeric_syllable_to_marked(p))
    return " ".join(out)


def is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return (0x4E00 <= cp <= 0x9FFF) or (0x3400 <= cp <= 0x4DBF) or (0xF900 <= cp <= 0xFAFF)


def all_cjk_or_punct(s: str) -> bool:
    cjk_cnt = 0
    for ch in s:
        if is_cjk(ch):
            cjk_cnt += 1
        elif ch not in "，,、·—":
            return False
    return cjk_cnt >= 2


def has_vi_diacritics(s: str) -> bool:
    return any(c in s for c in "ăâđêôơưáàảãạéèẻẽẹíìỉĩịóòỏõọúùủũụýỳỷỹỵĂÂĐÊÔƠƯÁÀẢÃẠÉÈẺẼẸÍÌỈĨỊÓÒỎÕỌÚÙỦŨỤÝỲỶỸỴ")


def has_cjk(s: str) -> bool:
    return any(is_cjk(c) for c in s)


def norm_key(s: str) -> str:
    s = unicodedata.normalize("NFC", s.lower().strip())
    s = re.sub(r"\([^)]*\)", "", s)
    s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE)
    s = re.sub(r"\s+", " ", s).strip()
    return s


# ---------------------------------------------------------------------------
# CURATED_POLYSEMY_CORE: 150 Core Polysemous Chinese Words (5-14 senses each)
# Format: word -> (pys_list, [(pos, py, dom, vi, [(cn, vi), ...]), ...])
# ---------------------------------------------------------------------------
CURATED_POLYSEMY_CORE: dict[str, tuple[list[str], list[tuple[str, str, str, str, list[tuple[str, str]]]]]] = {
    # === GROUP 1 (1-36) ===
    "打": (["dǎ", "dá"], [
        ("Động từ", "dǎ", "Tác động vật lý", "đánh; đập; gõ; vỗ", [("打人", "đánh người"), ("打鼓", "đánh trống"), ("拍打", "vỗ, đập nhẹ")]),
        ("Động từ", "dǎ", "Phá vỡ", "làm vỡ; đập vỡ; đấm vỡ", [("打碎杯子", "làm vỡ cốc"), ("打破纪录", "phá vỡ kỷ lục"), ("打坏了", "làm hỏng rồi")]),
        ("Động từ", "dǎ", "Liên lạc", "gọi (điện thoại); gửi (điện báo, tín hiệu)", [("打电话", "gọi điện thoại"), ("打视频", "gọi video"), ("打招呼", "chào hỏi")]),
        ("Động từ", "dǎ", "Thể thao & Giải trí", "chơi (thể thao dùng tay, bài, mạt chược, game)", [("打篮球", "chơi bóng rổ"), ("打羽毛球", "đánh cầu lông"), ("打牌", "đánh bài")]),
        ("Động từ", "dǎ", "Chế tác & Xây dựng", "rèn; đan; dệt; xây; đào", [("打毛衣", "đan áo len"), ("打铁", "rèn sắt"), ("打井", "đào giếng")]),
        ("Động từ", "dǎ", "Mua sắm & Lấy chất lỏng", "mua; đong; múc (rượu, dầu, nước, cơm)", [("打水", "múc/lấy nước"), ("打饭", "lấy cơm (căng tin)"), ("打酱油", "mua nước tương")]),
        ("Động từ", "dǎ", "Cơ thể & Phản xạ", "ngáp; hắt hơi; ngáy; run; tiêm", [("打哈欠", "ngáp"), ("打喷嚏", "hắt hơi"), ("打针", "tiêm thuốc")]),
        ("Động từ", "dǎ", "Giao thông & Công việc", "bắt (taxi); làm thuê; làm việc thời vụ", [("打车", "bắt taxi"), ("打工", "đi làm thuê"), ("打杂", "làm việc lặt vặt")]),
        ("Động từ", "dǎ", "Văn phòng & Tính toán", "gõ (máy tính); in; tính toán; lập kế hoạch", [("打字", "gõ chữ, đánh máy"), ("打印", "in ấn"), ("打算", "dự định, tính toán")]),
        ("Động từ", "dǎ", "Thương mại & Giá cả", "giảm giá; chiết khấu; đánh dấu", [("打八折", "giảm 20% (còn 80%)"), ("打分", "chấm điểm"), ("打钩", "đánh dấu tích")]),
        ("Động từ", "dǎ", "Mở & Cầm giữ", "mở (ô, nắp); giương (cờ); bật (đèn)", [("打伞", "che ô"), ("打开门", "mở cửa"), ("打火机", "bật lửa")]),
        ("Động từ", "dǎ", "Vệ sinh & Sắp xếp", "quét dọn; thu dọn; đóng gói; thắt (cà vạt)", [("打扫房间", "dọn dẹp phòng"), ("打包", "đóng gói, gói mang về"), ("打领带", "thắt cà vạt")]),
        ("Giới từ", "dǎ", "Phương hướng & Thời gian", "từ; kể từ (khẩu ngữ, tương đương 从)", [("打这儿走", "đi từ hướng này"), ("打小就聪明", "thông minh từ bé"), ("打明天起", "kể từ ngày mai")]),
        ("Lượng từ", "dá", "Đơn vị đếm", "tá (12 chiếc, mượn từ tiếng Anh dozen)", [("一打铅笔", "một tá bút chì"), ("半打啤酒", "nửa tá bia (6 chai)"), ("两打鸡蛋", "hai tá trứng gà")]),
    ]),
    "来": (["lái"], [
        ("Động từ", "lái", "Di chuyển", "đến; tới (hướng về phía người nói)", [("你什么时候来？", "Khi nào bạn đến?"), ("来中国留学", "đến Trung Quốc du học"), ("请进来", "mời vào")]),
        ("Động từ", "lái", "Hành động thay thế", "làm; gọi món; chơi một ván (thay cho động từ cụ thể)", [("再来一杯", "cho thêm một ly nữa"), ("我来吧", "để tôi làm cho"), ("来一盘棋", "chơi một ván cờ")]),
        ("Động từ", "lái", "Xảy ra & Bắt đầu", "xảy đến; ập tới; nảy sinh", [("机会来了", "cơ hội đến rồi"), ("灵感来了", "cảm hứng ùa tới"), ("暴风雨要来了", "bão sắp kéo đến rồi")]),
        ("Bổ ngữ", "lái", "Phương hướng", "bổ ngữ xu hướng chỉ động tác tiến lại gần người nói", [("拿来", "mang lại đây"), ("回来", "quay về đây"), ("想起来", "nhớ ra rồi")]),
        ("Trợ từ", "lái", "Mục đích", "để; nhằm (nối hai hành động, biểu thị mục đích)", [("用中文来表达", "dùng tiếng Trung để diễn đạt"), ("通过努力来成功", "thành công nhờ nỗ lực"), ("拿什么来证明", "lấy gì để chứng minh")]),
        ("Số từ", "lái", "Ước lượng", "khoảng; chừng; hơn (đứng sau số tròn chục/trăm hoặc lượng từ)", [("二十来岁", "khoảng hơn hai mươi tuổi"), ("十来个人", "chừng hơn chục người"), ("两斤来肉", "khoảng hai cân thịt")]),
        ("Danh từ", "lái", "Thời gian", "kể từ… đến nay; trong khoảng thời gian gần đây", [("近年来", "những năm gần đây"), ("自古以来", "từ xưa đến nay"), ("三天来", "trong ba ngày qua")]),
        ("Động từ", "lái", "Liệt kê", "thứ nhất là, thứ hai là (trong 一来…二来…)", [("一来太远，二来没空", "một là quá xa, hai là không rảnh"), ("来来往往", "đi đi lại lại")]),
    ]),
    "上": (["shàng", "shǎng"], [
        ("Phương vị từ", "shàng", "Không gian", "trên; phía trên; bề mặt", [("桌子上", "trên mặt bàn"), ("楼上", "tầng trên"), ("天上", "trên trời")]),
        ("Động từ", "shàng", "Di chuyển", "lên; trèo lên; bước lên (xe, máy bay)", [("上楼", "lên lầu"), ("上车", "lên xe"), ("爬上山顶", "leo lên đỉnh núi")]),
        ("Động từ", "shàng", "Học tập & Công việc", "đi học; đi làm; lên lớp; tham gia", [("上课", "vào học, lên lớp"), ("上班", "đi làm"), ("上大学", "học đại học")]),
        ("Động từ", "shàng", "Cung ứng & Phục vụ", "dọn (món ăn); lên (đèn); đăng tải; lên mạng", [("上菜", "dọn món ăn lên"), ("上网", "lên mạng"), ("上市", "lên sàn / ra mắt thị trường")]),
        ("Động từ", "shàng", "Lắp đặt & Bôi phủ", "lắp vào; lên dây cót; bôi (thuốc, màu)", [("上锁", "khóa cửa lại"), ("上药", "bôi thuốc"), ("上发条", "lên dây cót")]),
        ("Động từ", "shàng", "Đạt mức", "đạt tới; lên đến (một số lượng, trình độ)", [("上百人", "hàng trăm người"), ("上年纪", "có tuổi, lớn tuổi"), ("上档次", "đẳng cấp, sang trọng")]),
        ("Tính từ", "shàng", "Thứ tự & Thời gian", "trước; vừa qua; thượng hạng; cấp trên", [("上周", "tuần trước"), ("上个月", "tháng trước"), ("上等茶叶", "trà thượng hạng")]),
        ("Bổ ngữ", "shàng", "Kết quả & Trạng thái", "đóng kín; đạt được; bắt đầu rơi vào trạng thái", [("关上门", "đóng cửa lại"), ("考上大学", "thi đỗ đại học"), ("爱上他", "yêu anh ấy")]),
        ("Phương vị từ", "shàng", "Phạm vi trừu tượng", "về mặt; trong lĩnh vực; xét về", [("在历史上", "trong lịch sử"), ("在学习上", "về mặt học tập"), ("本质上", "về bản chất")]),
        ("Danh từ", "shǎng", "Ngữ âm học", "thanh thượng (thanh 3 trong tiếng Hán)", [("上声", "thanh thượng / thanh ba"), ("平上去入", "bằng, thượng, khứ, nhập")]),
    ]),
    "下": (["xià"], [
        ("Phương vị từ", "xià", "Không gian", "dưới; phía dưới; bên dưới", [("桌子下", "dưới gầm bàn"), ("楼下", "tầng dưới"), ("树下", "dưới gốc cây")]),
        ("Động từ", "xià", "Di chuyển", "xuống; bước xuống; rời khỏi (xe, sân khấu)", [("下楼", "xuống lầu"), ("下车", "xuống xe"), ("下台", "rời sân khấu / từ chức")]),
        ("Động từ", "xià", "Thời tiết", "rơi; đổ (mưa, tuyết, sương, mưa đá)", [("下雨", "trời mưa"), ("下雪", "tuyết rơi"), ("下冰雹", "mưa đá")]),
        ("Động từ", "xià", "Kết thúc ca", "tan học; tan làm; rời ca trực", [("下课", "tan học"), ("下班", "tan làm"), ("下线", "ngoại tuyến / ngừng bán")]),
        ("Động từ", "xià", "Ban hành & Đặt cược", "ra (lệnh); hạ (quyết tâm); đặt (đơn hàng, cờ)", [("下单", "đặt đơn hàng"), ("下命令", "ra mệnh lệnh"), ("下棋", "đánh cờ")]),
        ("Động từ", "xià", "Sinh sản & Nấu ăn", "đẻ (trứng, con); thả (mì vào nồi)", [("下蛋", "đẻ trứng"), ("下面条", "trần/nấu mì"), ("下厨房", "vào bếp")]),
        ("Tính từ", "xià", "Thứ tự & Thời gian", "sau; kế tiếp; cấp dưới; hạng thấp", [("下周", "tuần sau"), ("下个月", "tháng sau"), ("下级", "cấp dưới")]),
        ("Bổ ngữ", "xià", "Chứa đựng & Cố định", "đủ chỗ chứa; giữ lại; tách ra", [("坐得下", "ngồi đủ chỗ"), ("记下来", "ghi chép lại"), ("脱下外套", "cởi áo khoác ra")]),
        ("Lượng từ", "xià", "Số lần hành động", "cái; lần; chút (hành động nhanh hoặc nhẹ nhàng)", [("敲了两下", "gõ hai cái"), ("看一下", "xem một chút"), ("等一下", "đợi một lát")]),
    ]),
    "开": (["kāi"], [
        ("Động từ", "kāi", "Mở rộng", "mở; mở ra (cửa, hộp, mắt, sách)", [("开门", "mở cửa"), ("打开书", "mở sách ra"), ("睁开眼", "mở mắt")]),
        ("Động từ", "kāi", "Khởi động & Vận hành", "bật (điện, máy); lái (xe, tàu, máy bay)", [("开灯", "bật đèn"), ("开车", "lái xe"), ("开空调", "bật điều hòa")]),
        ("Động từ", "kāi", "Tổ chức & Khai trương", "mở (cửa hàng, công ty); tổ chức (cuộc họp, tiệc)", [("开会", "họp, mở cuộc họp"), ("开店", "mở cửa hàng"), ("开业", "khai trương")]),
        ("Động từ", "kāi", "Tự nhiên & Trạng thái", "nở (hoa); sôi (nước); tan (băng)", [("花开了", "hoa nở rồi"), ("水开了", "nước sôi rồi"), ("冰化开了", "băng tan ra rồi")]),
        ("Động từ", "kāi", "Tài chính & Giấy tờ", "viết; kê (đơn thuốc); xuất (hóa đơn); phát (lương)", [("开药方", "kê đơn thuốc"), ("开发票", "xuất hóa đơn"), ("开工资", "trả lương")]),
        ("Động từ", "kāi", "Khởi hành", "chạy; rời bến (tàu, xe)", [("火车开了", "tàu hỏa chạy rồi"), ("几点开车？", "mấy giờ xe xuất phát?"), ("开往北京", "chạy hướng Bắc Kinh")]),
        ("Động từ", "kāi", "Cảm xúc & Lời nói", "vui vẻ; đùa giỡn; mở lời", [("开心", "vui vẻ"), ("开玩笑", "nói đùa"), ("开口说话", "mở lời nói")]),
        ("Bổ ngữ", "kāi", "Tách rời & Bắt đầu", "ra xa; tách ra; bắt đầu lan rộng", [("走开", "đi chỗ khác"), ("分开", "tách ra, chia tay"), ("传开", "lan truyền ra")]),
        ("Danh từ", "kāi", "Đơn vị đo", "cara (độ tinh khiết vàng, phiên âm karat); khổ giấy", [("18开金", "vàng 18K"), ("八开纸", "giấy khổ 8")]),
    ]),
    "走": (["zǒu"], [
        ("Động từ", "zǒu", "Di chuyển", "đi bộ; bước đi", [("走路", "đi bộ"), ("慢慢走", "đi thong thả"), ("走过去", "đi bộ sang đó")]),
        ("Động từ", "zǒu", "Rời đi", "rời khỏi; ra đi; khởi hành", [("我先走了", "tôi đi trước đây"), ("他走了三天了", "anh ấy đi được 3 ngày rồi"), ("送走客人", "tiễn khách đi")]),
        ("Động từ", "zǒu", "Vận hành & Chảy", "chạy (đồng hồ, xe); trôi qua; di chuyển theo tuyến", [("表走得很准", "đồng hồ chạy rất chuẩn"), ("走高速", "đi đường cao tốc"), ("走程序", "đi theo quy trình")]),
        ("Động từ", "zǒu", "Giao tiếp xã hội", "qua lại; thăm hỏi (họ hàng, bạn bè)", [("走亲戚", "đi thăm họ hàng"), ("走动", "qua lại thăm nom"), ("走后门", "đi cửa sau")]),
        ("Động từ", "zǒu", "Rò rỉ & Biến chất", "lộ (tin); bay (mùi); xì (hơi); lệch (âm)", [("走漏消息", "lộ tin tức"), ("走味儿", "mất mùi vị"), ("走调", "lạc điệu, sai tông")]),
        ("Động từ", "zǒu", "Uyển ngữ", "qua đời; mất (cách nói giảm nói tránh)", [("老人安详地走了", "cụ già ra đi thanh thản"), ("他走得很突然", "ông ấy mất đột ngột")]),
        ("Bổ ngữ", "zǒu", "Phương hướng", "mang đi; cuốn đi; đuổi đi", [("拿走", "lấy đi"), ("带走", "mang đi"), ("赶走", "đuổi đi")]),
    ]),
    "过": (["guò", "guo"], [
        ("Động từ", "guò", "Không gian", "qua; băng qua; vượt qua", [("过马路", "sang đường"), ("过桥", "qua cầu"), ("路过", "đi ngang qua")]),
        ("Động từ", "guò", "Thời gian & Lễ hội", "trôi qua; sống qua; ăn mừng (lễ, Tết, sinh nhật)", [("过年", "ăn Tết"), ("过生日", "tổ chức sinh nhật"), ("过日子", "sống qua ngày")]),
        ("Động từ", "guò", "Kiểm định & Giao nhận", "vượt qua (kỳ thi); chuyền tay; xem qua", [("考试通过了", "thi đỗ rồi"), ("过目", "xem qua"), ("过户", "sang tên đổi chủ")]),
        ("Tính từ", "guò", "Mức độ", "quá mức; quá độ", [("过分", "quá đáng"), ("过热", "quá nóng"), ("过期", "quá hạn")]),
        ("Danh từ", "guò", "Đạo đức & Lỗi lầm", "lỗi lầm; khuyết điểm; sai sót", [("过错", "lỗi lầm"), ("改过", "sửa lỗi"), ("功大于过", "công lớn hơn tội")]),
        ("Trợ từ", "guo", "Ngữ pháp (Thể kinh nghiệm)", "đã từng (đứng sau động từ biểu thị trải nghiệm)", [("我去过上海", "tôi từng đi Thượng Hải"), ("吃过北京烤鸭", "từng ăn vịt quay Bắc Kinh"), ("没见过他", "chưa từng gặp anh ấy")]),
        ("Bổ ngữ", "guò", "Kết quả & So sánh", "hơn hẳn; quay sang; vượt nổi", [("打不过他", "đánh không lại anh ta"), ("转过身", "quay người lại"), ("接过来", "nhận lấy")]),
    ]),
    "要": (["yào", "yāo"], [
        ("Động từ", "yào", "Mong muốn", "muốn; cần; đòi hỏi", [("我要一杯咖啡", "tôi muốn một ly cà phê"), ("你要什么？", "bạn cần gì?"), ("不要客气", "đừng khách sáo")]),
        ("Động từ", "yào", "Nghĩa vụ & Dự định", "phải; cần phải; định sẽ", [("明天要开会", "ngày mai phải họp"), ("要注意安全", "cần chú ý an toàn"), ("我要去北京", "tôi định đi Bắc Kinh")]),
        ("Động từ", "yào", "Tiêu tốn", "mất; tốn (thời gian, tiền bạc, công sức)", [("要半个小时", "mất nửa tiếng đồng hồ"), ("这件衣服要两百块", "chiếc áo này tốn 200 tệ")]),
        ("Phó từ", "yào", "Thời gian tương lai", "sắp; sắp sửa (thường đi với 了)", [("要下雨了", "trời sắp mưa rồi"), ("快要毕业了", "sắp tốt nghiệp rồi"), ("天要黑了", "trời sắp tối rồi")]),
        ("Liên từ", "yào", "Điều kiện", "nếu; giả sử (dùng trong 要是 / 要不然)", [("要是下雨就不去了", "nếu mưa thì không đi nữa"), ("要不然会迟到", "nếu không sẽ bị muộn")]),
        ("Tính từ", "yào", "Tầm quan trọng", "quan trọng; trọng yếu; cốt lõi", [("重要", "quan trọng"), ("要点", "điểm cốt lõi"), ("要紧", "khẩn cấp, quan trọng")]),
        ("Động từ", "yāo", "Yêu cầu & Mời mọc", "yêu cầu; đòi hỏi; mời; chặn lại", [("要求", "yêu cầu"), ("要挟", "uy hiếp, ép buộc")]),
    ]),
    "就": (["jiù"], [
        ("Phó từ", "jiù", "Thời gian (Nhanh/Sớm)", "đã; liền; ngay lập tức (biểu thị sớm hoặc nhanh)", [("他五点就起床了", "5 giờ anh ấy đã dậy rồi"), ("我马上就来", "tôi đến ngay đây"), ("一看就懂", "nhìn phát hiểu ngay")]),
        ("Phó từ", "jiù", "Nhấn mạnh & Khẳng định", "chính là; đúng là; cứ nhất quyết", [("他就是我老师", "ông ấy chính là thầy tôi"), ("我就不去", "tôi cứ không đi đấy"), ("这就对了", "thế này mới đúng chứ")]),
        ("Phó từ", "jiù", "Giới hạn số lượng", "chỉ; vẻn vẹn (tương đương 只)", [("我就买了一本书", "tôi chỉ mua một cuốn sách"), ("班里就他一个人会", "trong lớp chỉ mỗi mình anh ấy biết")]),
        ("Phó từ", "jiù", "Nối tiếp điều kiện", "thì; liền (trong 只要…就…, 如果…就…)", [("只要努力就能成功", "chỉ cần cố gắng thì sẽ thành công"), ("下了课就回家", "tan học liền về nhà")]),
        ("Giới từ", "jiù", "Chủ đề & Phạm vi", "về; nhân tiện; xét về phương diện", [("就这个问题讨论", "thảo luận về vấn đề này"), ("就目前来看", "xét tình hình hiện tại")]),
        ("Động từ", "jiù", "Tiếp cận & Hoàn thành", "tới gần; nhậm chức; ăn kèm; hoàn thành", [("就业", "có việc làm"), ("就座", "vào chỗ ngồi"), ("就着咸菜吃饭", "ăn cơm kèm dưa muối")]),
    ]),
    "才": (["cái"], [
        ("Phó từ", "cái", "Thời gian (Muộn/Chậm)", "mới (biểu thị sự việc xảy ra muộn hoặc chậm)", [("他十点才到", "10 giờ anh ấy mới đến"), ("等了半天才来", "đợi mãi nửa buổi mới tới")]),
        ("Phó từ", "cái", "Số lượng ít", "mới chỉ; chỉ có (nhấn mạnh số lượng ít hơn kỳ vọng)", [("他才二十岁", "anh ấy mới 20 tuổi"), ("总共才十块钱", "tổng cộng chỉ có 10 tệ")]),
        ("Phó từ", "cái", "Điều kiện cần", "mới (trong 只有…才…, kết quả chỉ xảy ra khi đủ điều kiện)", [("只有坚持才能胜利", "chỉ có kiên trì mới thắng lợi"), ("听完才明白", "nghe xong mới hiểu")]),
        ("Phó từ", "cái", "Nhấn mạnh ngữ khí", "thật sự mới là; nào có (nhấn mạnh khẳng định/phủ định)", [("这才叫生活", "thế này mới gọi là sống"), ("我才不信呢", "tôi chẳng tin đâu")]),
        ("Danh từ", "cái", "Năng lực & Nhân tài", "tài năng; tài hoa; người có tài", [("人才", "nhân tài"), ("才华", "tài hoa"), ("口才", "tài ăn nói")]),
    ]),
    "看": (["kàn", "kān"], [
        ("Động từ", "kàn", "Thị giác", "nhìn; xem; ngắm; đọc", [("看电影", "xem phim"), ("看书", "đọc sách"), ("看风景", "ngắm cảnh")]),
        ("Động từ", "kàn", "Thăm hỏi", "thăm; đi thăm (người thân, bệnh nhân)", [("看朋友", "thăm bạn"), ("看望老人", "thăm hỏi người già"), ("去看奶奶", "đi thăm bà nội")]),
        ("Động từ", "kàn", "Y tế", "khám bệnh; đi khám bác sĩ", [("看病", "đi khám bệnh"), ("看医生", "gặp bác sĩ khám"), ("看牙", "khám răng")]),
        ("Động từ", "kàn", "Đánh giá & Quan điểm", "cho rằng; nhìn nhận; đánh giá", [("我看这事可行", "theo tôi việc này khả thi"), ("看法", "cách nhìn, quan điểm"), ("高看他一眼", "đánh giá cao anh ấy")]),
        ("Động từ", "kàn", "Tùy thuộc", "xem xét; tùy vào (điều kiện, tình hình)", [("看情况再决定", "xem tình hình rồi quyết định"), ("看天气去不去", "tùy thời tiết xem có đi không")]),
        ("Động từ", "kàn", "Thử nghiệm", "thử xem (đặt sau động từ lặp lại hoặc 试试)", [("尝尝看", "nếm thử xem"), ("试试看", "làm thử xem"), ("问问看", "hỏi thử xem")]),
        ("Động từ", "kān", "Trông coi", "trông nom; canh giữ; chăm sóc", [("看门", "gác cổng"), ("看孩子", "trông trẻ"), ("看守", "canh giữ")]),
    ]),
    "想": (["xiǎng"], [
        ("Động từ", "xiǎng", "Tư duy", "nghĩ; suy nghĩ; suy tính", [("我想一想", "để tôi nghĩ một lát"), ("想办法", "nghĩ cách"), ("思想", "tư tưởng")]),
        ("Động từ", "xiǎng", "Mong muốn", "muốn; định; mong muốn", [("我想去旅游", "tôi muốn đi du lịch"), ("不想吃", "không muốn ăn"), ("真想休息", "thật muốn nghỉ ngơi")]),
        ("Động từ", "xiǎng", "Tình cảm", "nhớ; nhớ nhung (người, quê hương)", [("我想家了", "tôi nhớ nhà rồi"), ("非常想你", "rất nhớ bạn"), ("想念", "nhớ nhung")]),
        ("Động từ", "xiǎng", "Phỏng đoán", "cho rằng; đoán rằng; tưởng rằng", [("我想他不会迟到", "tôi đoán anh ấy sẽ không trễ đâu"), ("没想到这么快", "không ngờ lại nhanh thế")]),
        ("Động từ", "xiǎng", "Hồi tưởng", "nhớ lại; hồi tưởng", [("想起来了", "nhớ ra rồi"), ("回想往事", "nhớ lại chuyện xưa")]),
    ]),
    "做": (["zuò"], [
        ("Động từ", "zuò", "Hành động chung", "làm; thực hiện (công việc, bài tập)", [("做作业", "làm bài tập"), ("做事", "làm việc"), ("做决定", "đưa ra quyết định")]),
        ("Động từ", "zuò", "Chế tạo & Nấu nướng", "chế tạo; sản xuất; nấu (cơm, món ăn); may (quần áo)", [("做饭", "nấu cơm"), ("做衣服", "may quần áo"), ("做实验", "làm thí nghiệm")]),
        ("Động từ", "zuò", "Nghề nghiệp & Vai trò", "làm nghề; đảm nhiệm vai trò; đóng vai", [("做医生", "làm bác sĩ"), ("做老板", "làm ông chủ"), ("做主角", "đóng vai chính")]),
        ("Động từ", "zuò", "Sáng tác", "làm (thơ, văn); viết", [("做诗", "làm thơ"), ("做笔记", "ghi chép bài"), ("做报告", "làm báo cáo")]),
        ("Động từ", "zuò", "Quan hệ & Giao tiếp", "kết (bạn); làm (khách); giữ đạo làm người", [("做朋友", "làm bạn"), ("做客", "làm khách"), ("做人", "cách làm người, đối nhân xử thế")]),
        ("Động từ", "zuò", "Dùng làm", "dùng làm; coi như", [("拿这个做礼物", "lấy cái này làm quà"), ("做纪念", "làm kỷ niệm")]),
    ]),
    "出": (["chū"], [
        ("Động từ", "chū", "Di chuyển", "ra; đi ra; xuất phát (từ trong ra ngoài)", [("出门", "ra khỏi nhà"), ("出国", "ra nước ngoài"), ("出口", "lối ra / xuất khẩu")]),
        ("Động từ", "chū", "Sản xuất & Phát hành", "sản xuất; xuất bản; ra mắt; ra (đề thi)", [("出书", "xuất bản sách"), ("出新歌", "ra bài hát mới"), ("出题目", "ra đề thi")]),
        ("Động từ", "chū", "Xuất hiện & Xảy ra", "xảy ra (sự cố); nảy sinh; mọc (mặt trời, mồ hôi)", [("出事了", "xảy ra chuyện rồi"), ("出汗", "đổ mồ hôi"), ("出太阳", "mặt trời mọc")]),
        ("Động từ", "chū", "Chi trả & Đóng góp", "bỏ ra; chi trả (tiền, công sức, ý kiến)", [("出钱", "bỏ tiền"), ("出力", "góp sức"), ("出主意", "hiến kế, nêu ý kiến")]),
        ("Động từ", "chū", "Vượt trội", "vượt ra ngoài; nổi bật; xuất sắc", [("出色", "xuất sắc"), ("出名", "nổi tiếng"), ("出人意料", "vượt ngoài dự đoán")]),
        ("Bổ ngữ", "chū", "Kết quả", "lộ ra; nhận ra; tạo thành kết quả", [("看出来", "nhìn ra được"), ("想出办法", "nghĩ ra cách"), ("说出口", "nói ra miệng")]),
        ("Lượng từ", "chū", "Nghệ thuật", "vở (kịch, tuồng)", [("一出戏", "một vở kịch"), ("好戏连出", "nhiều vở kịch hay liên tiếp")]),
    ]),
    "起": (["qǐ"], [
        ("Động từ", "qǐ", "Chuyển động đi lên", "dậy; đứng dậy; nổi lên; nhổ lên", [("起床", "thức dậy"), ("请起立", "xin mời đứng dậy"), ("起飞", "cất cánh")]),
        ("Động từ", "qǐ", "Khởi đầu", "bắt đầu; khởi xướng; gây ra", [("起风了", "gió nổi lên rồi"), ("起作用", "phát huy tác dụng"), ("起点", "điểm xuất phát")]),
        ("Động từ", "qǐ", "Đặt tên & Thảo văn bản", "đặt (tên); soạn thảo", [("起名字", "đặt tên"), ("起草合同", "soạn thảo hợp đồng")]),
        ("Động từ", "qǐ", "Nổi trên bề mặt", "mọc (mụn, sương, rộp); xây (nhà)", [("起疹子", "nổi mẩn"), ("起雾", "có sương mù"), ("起泡", "phồng rộp")]),
        ("Bổ ngữ", "qǐ", "Khả năng & Hướng lên", "đủ khả năng chi trả/chịu đựng (买得起); bắt đầu (起来)", [("买得起", "đủ tiền mua"), ("对不起", "xin lỗi"), ("笑起来", "bật cười")]),
        ("Giới từ", "qǐ", "Mốc thời gian/vị trí", "từ; kể từ (đặt sau thời gian hoặc địa điểm)", [("从今天起", "kể từ hôm nay"), ("从零做起", "làm từ con số không")]),
        ("Lượng từ", "qǐ", "Sự vụ & Nhóm", "vụ (án, tai nạn); tốp; đợt", [("一起事故", "một vụ tai nạn"), ("两起案件", "hai vụ án")]),
    ]),
    "回": (["huí"], [
        ("Động từ", "huí", "Di chuyển", "về; trở về; quay lại", [("回家", "về nhà"), ("回国", "về nước"), ("回来", "quay về đây")]),
        ("Động từ", "huí", "Phản hồi", "trả lời; hồi đáp (tin nhắn, email, lời mời)", [("回电话", "gọi điện lại"), ("回微信", "trả lời WeChat"), ("回复", "hồi đáp")]),
        ("Động từ", "huí", "Quay đầu & Hồi tưởng", "ngoảnh lại; nhớ lại; xoay chuyển", [("回头看", "quay đầu nhìn"), ("回忆", "hồi ức, nhớ lại"), ("回心转意", "thay đổi ý định")]),
        ("Động từ", "huí", "Từ chối & Báo cáo", "từ chối (lời mời); bẩm báo", [("回绝", "từ chối thẳng"), ("回禀", "bẩm báo")]),
        ("Lượng từ", "huí", "Số lần & Văn học", "lần; lượt; chương/hồi (tiểu thuyết cổ điển)", [("去过两回", "đã đi hai lần"), ("这一回事", "chuyện này"), ("第一回", "hồi thứ nhất")]),
        ("Danh từ", "huí", "Dân tộc & Tôn giáo", "dân tộc Hồi; đạo Hồi", [("回族", "dân tộc Hồi"), ("回教", "Hồi giáo")]),
    ]),
    "发": (["fā", "fà"], [
        ("Động từ", "fā", "Gửi & Phân phát", "gửi (tin nhắn, hàng); phát (tiền, sách, phiếu)", [("发微信", "gửi tin nhắn WeChat"), ("发工资", "phát lương"), ("发货", "gửi hàng")]),
        ("Động từ", "fā", "Phát sinh & Biểu lộ", "phát ra (âm thanh, ánh sáng); nổi (cáu); bị (sốt)", [("发烧", "bị sốt"), ("发脾气", "nổi nóng"), ("发光", "phát sáng")]),
        ("Động từ", "fā", "Phát triển & Bùng nở", "mở rộng; nảy mầm; nở (bột); làm giàu", [("发展", "phát triển"), ("发芽", "nảy mầm"), ("发财", "phát tài")]),
        ("Động từ", "fā", "Bắn & Khởi hành", "bắn (đạn, tên); xuất phát (xe); phát bóng", [("发射火箭", "phóng tên lửa"), ("发球", "phát bóng"), ("出发", "xuất phát")]),
        ("Động từ", "fā", "Trạng thái cảm giác", "trở nên; cảm thấy (lạnh, run, ngẩn ngơ)", [("发抖", "run rẩy"), ("发呆", "ngẩn người"), ("发黄", "ngả vàng")]),
        ("Lượng từ", "fā", "Vũ khí", "viên; phát (đạn, pháo)", [("一发子弹", "một viên đạn"), ("十发炮弹", "mười quả đạn pháo")]),
        ("Danh từ", "fà", "Cơ thể", "tóc; mái tóc (phồn thể: 髮)", [("头发", "tóc"), ("理发", "cắt tóc"), ("白发", "tóc bạc")]),
    ]),
    "用": (["yòng"], [
        ("Động từ", "yòng", "Sử dụng", "dùng; sử dụng; vận dụng", [("用筷子", "dùng đũa"), ("用手机", "dùng điện thoại"), ("利用", "tận dụng")]),
        ("Động từ", "yòng", "Cần thiết", "cần; cần phải (thường dùng dạng phủ định 不用)", [("不用谢", "không cần cảm ơn"), ("用不着担心", "không cần lo lắng")]),
        ("Động từ", "yòng", "Tiêu dùng & Ăn uống", "dùng bữa (lịch sự); chi tiêu", [("用餐", "dùng bữa"), ("用茶", "mời dùng trà"), ("费用", "chi phí")]),
        ("Danh từ", "yòng", "Công dụng", "tác dụng; ích lợi; công dụng", [("有用", "có ích"), ("用途", "công dụng"), ("作用", "tác dụng")]),
        ("Giới từ", "yòng", "Công cụ & Phương tiện", "bằng (công cụ, chất liệu, ngôn ngữ)", [("用中文说", "nói bằng tiếng Trung"), ("用笔画", "vẽ bằng bút")]),
    ]),
    "叫": (["jiào"], [
        ("Động từ", "jiào", "Tên gọi", "tên là; gọi là", [("我叫小明", "tôi tên là Tiểu Minh"), ("这叫什么？", "cái này gọi là gì?")]),
        ("Động từ", "jiào", "Phát âm thanh", "kêu; la hét; hót (chim); sủa (chó)", [("大叫一声", "hét lên một tiếng"), ("小鸟在叫", "chim đang hót"), ("尖叫", "la thất thanh")]),
        ("Động từ", "jiào", "Gọi người & Đặt dịch vụ", "gọi ai tới; đặt (đồ ăn, taxi)", [("叫外卖", "gọi đồ ăn giao tận nơi"), ("叫出租车", "gọi taxi"), ("帮我叫他", "gọi anh ấy giúp tôi")]),
        ("Động từ", "jiào", "Sai khiến", "bảo; yêu cầu; khiến cho", [("老师叫我回答", "thầy bảo tôi trả lời"), ("叫人担心", "khiến người ta lo lắng")]),
        ("Giới từ", "jiào", "Bị động (Khẩu ngữ)", "bị; được (dùng như 被 trong khẩu ngữ)", [("钱包叫小偷偷走了", "ví tiền bị trộm lấy mất rồi"), ("他叫雨淋湿了", "anh ấy bị mưa làm ướt")]),
    ]),
    "放": (["fàng"], [
        ("Động từ", "fàng", "Đặt để", "đặt; để; cho vào (gia vị)", [("放在桌上", "đặt trên bàn"), ("放点儿盐", "cho thêm chút muối"), ("放进去", "bỏ vào trong")]),
        ("Động từ", "fàng", "Giải phóng", "thả; phóng thích; buông ra; thả (diều)", [("放手", "buông tay"), ("放风筝", "thả diều"), ("放生", "phóng sinh")]),
        ("Động từ", "fàng", "Nghỉ lễ", "nghỉ (học, làm, lễ)", [("放假", "nghỉ lễ, nghỉ hè"), ("放学", "tan học"), ("放一天假", "nghỉ một ngày")]),
        ("Động từ", "fàng", "Phát sóng & Đốt pháo", "chiếu (phim); mở (nhạc); bắn (pháo hoa)", [("放电影", "chiếu phim"), ("放音乐", "mở nhạc"), ("放烟花", "bắn pháo hoa")]),
        ("Động từ", "fàng", "Mở rộng & Nở", "phóng to; nới lỏng; nở rộ (hoa)", [("放大", "phóng to"), ("放松", "thư giãn"), ("百花齐放", "trăm hoa đua nở")]),
        ("Động từ", "fàng", "Chăn thả & Cho vay", "chăn (bò, cừu); cho vay (lãi)", [("放羊", "chăn cừu"), ("放贷款", "cho vay vốn")]),
    ]),
    "拿": (["ná"], [
        ("Động từ", "ná", "Cầm nắm", "cầm; nắm; lấy; mang bằng tay", [("拿书", "cầm sách"), ("拿行李", "xách hành lý"), ("拿快递", "lấy hàng chuyển phát")]),
        ("Động từ", "ná", "Đạt được", "giành được; nhận được (giải thưởng, bằng cấp, lương)", [("拿冠军", "giành chức vô địch"), ("拿工资", "lĩnh lương"), ("拿学位", "lấy bằng cấp")]),
        ("Động từ", "ná", "Nắm bắt & Khống chế", "bắt giữ; nắm chắc; xử lý gọn", [("拿稳", "nắm chắc"), ("拿捏", "kiểm soát, nắm thóp"), ("捉拿", "bắt giữ")]),
        ("Giới từ", "ná", "Đối tượng & Công cụ", "lấy; dùng; đem (tương đương 把 / 用 trong khẩu ngữ)", [("拿他没办法", "bó tay với anh ấy"), ("拿笔写字", "lấy bút viết chữ"), ("拿我开玩笑", "lấy tôi ra trêu đùa")]),
        ("Động từ", "ná", "Coi như", "coi như; xem là (trong 拿…当…)", [("拿这里当自己家", "coi đây như nhà mình"), ("别拿豆包不当干粮", "đừng coi thường việc nhỏ")]),
    ]),
    "带": (["dài"], [
        ("Động từ", "dài", "Mang theo", "mang theo; đem theo", [("带伞", "mang ô"), ("带护照", "mang hộ chiếu"), ("顺便带点水果", "tiện thể mang ít hoa quả")]),
        ("Động từ", "dài", "Dẫn dắt & Chăm sóc", "dẫn đường; dắt; trông nom (con cái); dẫn dắt (đội nhóm)", [("带路", "dẫn đường"), ("带孩子", "trông con"), ("带团队", "dẫn dắt đội ngũ")]),
        ("Động từ", "dài", "Kèm theo & Đem lại", "kèm theo; mang chút (sắc thái); đem lại", [("带着微笑", "nở nụ cười"), ("带来好运", "mang lại may mắn"), ("带有点酸味", "có hơi vị chua")]),
        ("Danh từ", "dài", "Vật dụng dạng dải", "dây; đai; băng; ruy băng", [("皮带", "thắt lưng da"), ("安全带", "dây an toàn"), ("丝带", "dải lụa")]),
        ("Danh từ", "dài", "Địa lý & Vùng miền", "vùng; khu vực; đới khí hậu", [("热带", "nhiệt đới"), ("这一带", "khu vực quanh đây"), ("经济带", "vành đai kinh tế")]),
        ("Danh từ", "dài", "Lốp xe & Băng đĩa", "lốp xe; băng ghi âm/ghi hình", [("车带", "lốp xe"), ("录像带", "băng video")]),
    ]),
    "给": (["gěi", "jǐ"], [
        ("Động từ", "gěi", "Trao tặng", "cho; đưa; tặng; trả", [("给你一本书", "tặng bạn một cuốn sách"), ("给钱", "trả tiền"), ("给机会", "cho cơ hội")]),
        ("Giới từ", "gěi", "Người tiếp nhận", "cho; hộ; giúp (ai làm gì)", [("给我打电话", "gọi điện cho tôi"), ("给你做饭", "nấu cơm cho bạn"), ("给老人让座", "nhường ghế cho người già")]),
        ("Giới từ", "gěi", "Bị động (Khẩu ngữ)", "bị; được (dùng trước động từ hoặc chủ thể)", [("杯子给摔碎了", "cốc bị rơi vỡ rồi"), ("信给他撕了", "bức thư bị anh ta xé rồi")]),
        ("Trợ từ", "gěi", "Nhấn mạnh động tác", "nhấn mạnh hành động hoàn thành (dùng trong khẩu ngữ)", [("把门给关上", "đóng cửa lại đi"), ("我把这事给忘了", "tôi quên béng chuyện này mất")]),
        ("Động từ", "jǐ", "Cung cấp (Văn viết)", "cung cấp; chu cấp; đầy đủ", [("供给", "cung cấp"), ("补给", "tiếp tế"), ("自给自足", "tự cung tự cấp")]),
    ]),
    "让": (["ràng"], [
        ("Động từ", "ràng", "Sai khiến & Cho phép", "để; bảo; khiến cho; cho phép", [("让我看看", "để tôi xem nào"), ("让人感动", "khiến người ta cảm động"), ("妈妈不让我晚睡", "mẹ không cho tôi ngủ muộn")]),
        ("Động từ", "ràng", "Nhường nhịn", "nhường; nhượng bộ; tránh đường", [("让座", "nhường ghế"), ("让步", "nhượng bộ"), ("请让一下", "xin nhường đường chút")]),
        ("Động từ", "ràng", "Mời mọc", "mời (khách vào, ngồi, uống trà)", [("把客人让进屋", "mời khách vào nhà"), ("让茶", "mời trà")]),
        ("Động từ", "ràng", "Chuyển nhượng", "nhượng lại; bán lại với giá rẻ", [("转让", "chuyển nhượng"), ("让价", "bớt giá")]),
        ("Giới từ", "ràng", "Bị động", "bị; do (ai làm gì, khẩu ngữ phổ biến)", [("手机让小偷偷了", "điện thoại bị kẻ trộm lấy mất"), ("计划让雨打乱了", "kế hoạch bị cơn mưa làm đảo lộn")]),
    ]),
    "把": (["bǎ", "bà"], [
        ("Giới từ", "bǎ", "Ngữ pháp (Câu chữ 把)", "đem; lấy (đưa tân ngữ lên trước động từ để nhấn mạnh sự xử lý)", [("把门关上", "đóng cửa lại"), ("把作业做完", "làm xong bài tập"), ("把话说清楚", "nói rõ mọi chuyện")]),
        ("Động từ", "bǎ", "Cầm giữ & Canh gác", "nắm giữ; canh giữ; kiểm soát; bắt (mạch)", [("把门", "canh cửa"), ("把关", "kiểm duyệt, kiểm soát khâu cuối"), ("把脉", "bắt mạch")]),
        ("Lượng từ", "bǎ", "Đồ vật có tay cầm", "cái; chiếc (ghế, dao, ô, chìa khóa); nắm (gạo, muối)", [("一把椅子", "một chiếc ghế"), ("一把伞", "một chiếc ô"), ("一把米", "một nắm gạo")]),
        ("Lượng từ", "bǎ", "Động tác tay & Trừu tượng", "lần (kéo, đẩy, giúp); chút (sức lực, tuổi tác)", [("拉他一把", "kéo giúp anh ấy một tay"), ("加把劲", "cố thêm chút sức"), ("一把年纪", "có tuổi rồi")]),
        ("Số từ", "bǎ", "Ước lượng", "khoảng; chừng (đặt sau 百, 千, 万 hoặc lượng từ)", [("百把人", "khoảng trăm người"), ("个把月", "chừng một tháng")]),
        ("Danh từ", "bà", "Bộ phận đồ vật", "cán; chuôi; tay cầm; cuống hoa/lá", [("刀把儿", "chuôi dao"), ("茶壶把儿", "quai ấm trà"), ("把柄", "nhược điểm, thóp")]),
    ]),
    "对": (["duì"], [
        ("Tính từ", "duì", "Đúng sai", "đúng; chính xác; hợp lý", [("你说得对", "bạn nói đúng"), ("对不对？", "có đúng không?"), ("对号入座", "ngồi đúng số ghế")]),
        ("Giới từ", "duì", "Đối tượng", "đối với; với; hướng về", [("对我很好", "rất tốt với tôi"), ("对音乐感兴趣", "có hứng thú với âm nhạc"), ("对大家说", "nói với mọi người")]),
        ("Động từ", "duì", "Đối chiếu & Điều chỉnh", "đối chiếu; so khớp; chỉnh (đồng hồ, tiêu cự); đối đáp", [("对答案", "dò đáp án"), ("对表", "chỉnh đồng hồ"), ("对对联", "đối câu đối")]),
        ("Động từ", "duì", "Hướng về & Đối mặt", "hướng vào; chĩa vào; đối mặt", [("面对困难", "đối mặt khó khăn"), ("镜头对着我", "ống kính chĩa vào tôi"), ("门口对着公园", "cửa hướng ra công viên")]),
        ("Động từ", "duì", "Pha trộn", "pha; hòa lẫn (nước nóng lạnh, rượu)", [("对点儿冷水", "pha thêm chút nước lạnh"), ("对水", "pha loãng với nước")]),
        ("Lượng từ", "duì", "Cặp đôi", "đôi; cặp (người, đồ vật đi thành cặp)", [("一对夫妻", "một đôi vợ chồng"), ("一对耳环", "một đôi hoa tai"), ("一对好朋友", "một cặp bạn thân")]),
        ("Tính từ", "duì", "Đối diện & Đối lập", "đối diện; đối phương; bình thường, ổn", [("对面", "đối diện"), ("对手", "đối thủ"), ("不对劲", "không ổn, có gì lạ")]),
    ]),
    "好": (["hǎo", "hào"], [
        ("Tính từ", "hǎo", "Chất lượng & Đánh giá", "tốt; hay; đẹp; ngon; giỏi", [("好人", "người tốt"), ("好天气", "thời tiết đẹp"), ("好吃", "ngon miệng")]),
        ("Tính từ", "hǎo", "Sức khỏe & Quan hệ", "khỏe mạnh; khỏi bệnh; thân thiết", [("病好了", "bệnh khỏi rồi"), ("你好", "xin chào"), ("关系很好", "quan hệ rất tốt")]),
        ("Bổ ngữ", "hǎo", "Hoàn thành", "xong; hoàn tất thỏa đáng", [("做好了", "làm xong rồi"), ("准备好了", "chuẩn bị xong rồi"), ("吃好饭", "ăn cơm xong")]),
        ("Phó từ", "hǎo", "Mức độ & Số lượng", "rất; quá; lắm; nhiều (cảm thán hoặc nhấn mạnh)", [("好漂亮啊", "đẹp quá đi mất"), ("好久不见", "lâu lắm không gặp"), ("好几个人", "khá nhiều người")]),
        ("Động từ", "hǎo", "Dễ dàng & Nên", "dễ (làm gì); thuận tiện để", [("好学", "dễ học"), ("好懂", "dễ hiểu"), ("早点去，好占座", "đi sớm chút để dễ giữ chỗ")]),
        ("Thán từ", "hǎo", "Đồng ý", "được; đồng ý; tốt rồi", [("好的，没问题", "vâng, không vấn đề gì"), ("好吧", "thôi được rồi")]),
        ("Động từ", "hào", "Sở thích", "thích; ham; hiếu (thường dùng trong từ ghép Hán-Việt)", [("爱好", "sở thích"), ("好奇", "tò mò"), ("好学", "hiếu học")]),
    ]),
    "老": (["lǎo"], [
        ("Tính từ", "lǎo", "Tuổi tác", "già; cao tuổi; lớn tuổi", [("老人", "người già"), ("老奶奶", "bà cụ"), ("人老心不老", "người già nhưng tâm hồn trẻ")]),
        ("Tính từ", "lǎo", "Thời gian & Kinh nghiệm", "cũ; lâu năm; giàu kinh nghiệm; thân thiết lâu ngày", [("老朋友", "bạn cũ, bạn lâu năm"), ("老房子", "ngôi nhà cũ"), ("老手", "người lão luyện")]),
        ("Tính từ", "lǎo", "Ẩm thực & Màu sắc", "già (rau); nấu kỹ/chín quá; sẫm màu", [("菜太老了", "rau già quá"), ("鸡蛋煮老了", "trứng luộc chín quá"), ("老绿色", "màu xanh lá đậm")]),
        ("Phó từ", "lǎo", "Tần suất", "luôn luôn; cứ mãi (khẩu ngữ)", [("老是迟到", "cứ hay đi muộn mãi"), ("他老爱笑", "anh ấy lúc nào cũng thích cười")]),
        ("Phó từ", "lǎo", "Mức độ", "rất; cực kỳ (thường trước 远, 早, 大)", [("老远就看见了", "nhìn thấy từ rất xa"), ("老早就来了", "đến từ rất sớm rồi")]),
        ("Tiền tố", "lǎo", "Xưng hô & Thứ bậc", "tiền tố xưng hô thân mật (họ, thứ tự, con vật)", [("老王", "anh/ông Vương"), ("老大", "anh cả / sếp lớn"), ("老虎", "con hổ")]),
    ]),
    "大": (["dà", "dài"], [
        ("Tính từ", "dà", "Kích thước & Quy mô", "to; lớn; rộng lớn; đông đảo", [("大房子", "nhà to"), ("大城市", "thành phố lớn"), ("声音很大", "giọng rất to")]),
        ("Tính từ", "dà", "Tuổi tác & Thứ bậc", "lớn tuổi hơn; trưởng; cả", [("大哥", "anh cả"), ("你多大了？", "bạn bao nhiêu tuổi?"), ("他比我大三岁", "anh ấy hơn tôi 3 tuổi")]),
        ("Tính từ", "dà", "Mức độ & Tầm quan trọng", "mạnh; nặng; lớn lao; quan trọng", [("大雨", "mưa to"), ("大事", "việc lớn"), ("大问题", "vấn đề nghiêm trọng")]),
        ("Phó từ", "dà", "Mức độ hành động", "mạnh mẽ; rộng khắp; hết sức; gần như", [("大吃一惊", "giật mình kinh ngạc"), ("大力支持", "hết lòng ủng hộ"), ("大不一样", "khác nhau một trời một vực")]),
        ("Danh từ", "dà", "Thời gian & Lễ tiết", "tháng đủ (31 ngày); dịp lớn; khoảng chừng", [("大年初一", "mùng 1 Tết"), ("大白天", "giữa ban ngày ban mặt"), ("大清早", "sáng sớm tinh mơ")]),
        ("Danh từ", "dài", "Y học & Danh xưng", "dùng trong 大夫 (bác sĩ, thầy thuốc) và 大王 (đại vương/vua)", [("大夫", "bác sĩ, thầy thuốc"), ("山大王", "chúa sơn lâm / thủ lĩnh")]),
    ]),
    "小": (["xiǎo"], [
        ("Tính từ", "xiǎo", "Kích thước & Quy mô", "nhỏ; bé; hẹp; ít", [("小狗", "chú chó nhỏ"), ("小雨", "mưa nhỏ"), ("声音太小", "âm thanh nhỏ quá")]),
        ("Tính từ", "xiǎo", "Tuổi tác", "trẻ; nhỏ tuổi; út", [("小孩", "trẻ em"), ("从小", "từ nhỏ"), ("小妹", "em gái út")]),
        ("Phó từ", "xiǎo", "Mức độ nhẹ", "hơi; một chút; tạm thời", [("小住几天", "ở chơi vài ngày"), ("小试牛刀", "thử tài đôi chút"), ("小有名气", "khá có tiếng tăm")]),
        ("Tiền tố", "xiǎo", "Xưng hô thân mật", "tiền tố gọi người nhỏ tuổi hơn hoặc thân mật", [("小李", "Tiểu Lý"), ("小张", "Tiểu Trương"), ("小姐", "cô, tiểu thư")]),
        ("Tính từ", "xiǎo", "Khiêm tốn", "nhỏ mọn; tầm thường; cách gọi khiêm nhường của mình", [("小事一桩", "chuyện nhỏ thôi"), ("小店", "cửa tiệm nhỏ của tôi"), ("小心眼", "hẹp hòi, nhỏ nhen")]),
    ]),
    "白": (["bái"], [
        ("Tính từ", "bái", "Màu sắc", "trắng; màu trắng", [("白云", "mây trắng"), ("白纸", "giấy trắng"), ("白衬衫", "áo sơ mi trắng")]),
        ("Tính từ", "bái", "Ánh sáng & Sự rõ ràng", "sáng rõ; minh bạch; rõ ràng", [("白天", "ban ngày"), ("明白", "hiểu rõ"), ("真相大白", "chân tướng phơi bày")]),
        ("Tính từ", "bái", "Trống rỗng & Thuần khiết", "trống không; tinh khiết; không pha tạp", [("白开水", "nước lọc đun sôi"), ("空白", "khoảng trống"), ("清白", "trong sạch")]),
        ("Phó từ", "bái", "Vô ích & Miễn phí", "uổng công; vô ích; không công; miễn phí", [("白跑一趟", "đi một chuyến công cốc"), ("白吃白喝", "ăn uống chùa miễn phí"), ("白费力气", "uổng phí sức lực")]),
        ("Tính từ", "bái", "Ngôn ngữ & Lỗi viết", "nôm na; bình dân; sai (chữ viết)", [("白话文", "văn bạch thoại"), ("写白字", "viết sai chữ (nhầm đồng âm)"), ("坦白", "thành thật khai báo")]),
        ("Động từ", "bái", "Ánh mắt & Lời thoại", "liếc mắt (lườm); lời thoại kịch", [("白了他一眼", "lườm anh ta một cái"), ("独白", "độc thoại"), ("旁白", "lời dẫn truyện")]),
    ]),
    "生": (["shēng"], [
        ("Động từ", "shēng", "Sinh sản & Ra đời", "sinh ra; đẻ ra; mọc lên; nảy sinh", [("出生", "ra đời"), ("生孩子", "sinh con"), ("生根发芽", "bén rễ nảy mầm")]),
        ("Động từ", "shēng", "Bệnh tật & Cảm xúc", "mắc (bệnh); nổi (giận); nhóm (lửa)", [("生病", "bị ốm"), ("生气", "tức giận"), ("生火", "nhóm lửa")]),
        ("Danh từ", "shēng", "Cuộc sống", "sự sống; cuộc đời; sinh mệnh", [("生活", "cuộc sống"), ("生命", "sinh mệnh"), ("一生", "cả đời")]),
        ("Tính từ", "shēng", "Ẩm thực & Tự nhiên", "sống (chưa chín); xanh (quả); thô (chưa tinh chế)", [("生肉", "thịt sống"), ("生水", "nước lã"), ("生瓜", "quả dưa còn xanh")]),
        ("Tính từ", "shēng", "Mức độ quen thuộc", "lạ; xa lạ; chưa thành thạo; cứng nhắc", [("陌生人", "người lạ"), ("生词", "từ mới"), ("生疏", "lạ lẫm, không thành thạo")]),
        ("Danh từ", "shēng", "Học tập & Nghề nghiệp", "học sinh; người học; vai nam (kinh kịch)", [("学生", "học sinh"), ("医生", "bác sĩ"), ("先生", "ông, ngài, thầy")]),
    ]),
    "熟": (["shú", "shóu"], [
        ("Tính từ", "shú", "Ẩm thực & Nông nghiệp", "chín (thức ăn, quả, lúa)", [("饭熟了", "cơm chín rồi"), ("苹果熟了", "táo chín rồi"), ("熟食", "đồ ăn chín")]),
        ("Tính từ", "shú", "Mối quan hệ", "quen; thân quen; quen thuộc", [("熟人", "người quen"), ("跟他很熟", "rất thân với anh ấy"), ("眼熟", "quen mặt")]),
        ("Tính từ", "shú", "Kỹ năng", "thành thạo; thuần thục; lão luyện", [("熟练", "thành thạo"), ("熟能生巧", "trăm hay không bằng tay quen"), ("熟悉业务", "thông thạo nghiệp vụ")]),
        ("Tính từ", "shú", "Mức độ sâu", "say (giấc ngủ); kỹ càng (suy nghĩ)", [("睡得很熟", "ngủ rất say"), ("深思熟虑", "suy nghĩ chín chắn kỹ lưỡng")]),
        ("Tính từ", "shú", "Vật liệu chế biến", "đã tinh luyện; đã thuộc (da, sắt, giấy)", [("熟铁", "sắt rèn"), ("熟皮子", "da đã thuộc"), ("熟宣纸", "giấy tuyên đã xử lý")]),
    ]),
    "行": (["xíng", "háng"], [
        ("Động từ", "xíng", "Di chuyển", "đi; bước đi; vận hành; lưu thông", [("步行", "đi bộ"), ("行人", "người đi bộ"), ("行驶", "chạy (xe, tàu)")]),
        ("Động từ", "xíng", "Thực thi", "làm; thực hiện; thi hành", [("行动", "hành động"), ("实行", "thực thi"), ("进行", "tiến hành")]),
        ("Tính từ", "xíng", "Khả năng & Đồng ý", "được; ổn; giỏi; có năng lực", [("行，没问题", "được, không vấn đề gì"), ("你真行！", "bạn giỏi thật đấy!"), ("这样不行", "làm thế không ổn đâu")]),
        ("Danh từ", "xíng", "Hành vi & Du lịch", "hành vi; chuyến đi; hành lý", [("行为", "hành vi"), ("旅行", "du lịch"), ("行李", "hành lý")]),
        ("Danh từ", "háng", "Sắp xếp & Tổ chức", "hàng; lối; dãy; thứ bậc trong gia đình", [("一行字", "một dòng chữ"), ("排队成行", "xếp thành hàng"), ("排行老二", "đứng thứ hai trong nhà")]),
        ("Danh từ", "háng", "Kinh tế & Nghề nghiệp", "ngành nghề; lĩnh vực; cửa hiệu; ngân hàng", [("行业", "ngành nghề"), ("银行", "ngân hàng"), ("内行", "người trong nghề, chuyên gia")]),
    ]),
    "重": (["zhòng", "chóng"], [
        ("Tính từ", "zhòng", "Trọng lượng", "nặng; có sức nặng", [("箱子很重", "va li rất nặng"), ("体重", "cân nặng"), ("举重", "cử tạ")]),
        ("Tính từ", "zhòng", "Mức độ nghiêm trọng", "nặng nề; nghiêm trọng; đậm (mùi, giọng)", [("病得很重", "ốm rất nặng"), ("任务很重", "nhiệm vụ nặng nề"), ("口音很重", "giọng địa phương rất nặng")]),
        ("Tính từ", "zhòng", "Giá trị", "quan trọng; trọng yếu; quý giá", [("重要", "quan trọng"), ("重点", "trọng điểm"), ("贵重物品", "đồ đạc quý giá")]),
        ("Động từ", "zhòng", "Thái độ", "coi trọng; chú trọng; tôn trọng", [("重视", "coi trọng"), ("尊重", "tôn trọng"), ("重感情", "trọng tình cảm")]),
        ("Phó từ", "chóng", "Lặp lại", "lại; lần nữa; trùng lặp", [("重新开始", "bắt đầu lại từ đầu"), ("重复", "lặp lại"), ("重逢", "gặp lại")]),
        ("Lượng từ", "chóng", "Tầng lớp", "tầng; lớp; vòng", [("双重标准", "tiêu chuẩn kép"), ("重重困难", "muôn trùng khó khăn"), ("九重天", "chín tầng mây")]),
    ]),
    "长": (["cháng", "zhǎng"], [
        ("Tính từ", "cháng", "Không gian & Thời gian", "dài; lâu dài (khoảng cách, thời gian)", [("头发很长", "tóc rất dài"), ("时间很长", "thời gian rất lâu"), ("长城", "Vạn Lý Trường Thành")]),
        ("Danh từ", "cháng", "Độ dài & Ưu điểm", "chiều dài; sở trường; điểm mạnh", [("长度", "chiều dài"), ("特长", "sở trường"), ("取长补短", "học điểm mạnh bù điểm yếu")]),
        ("Phó từ", "cháng", "Tần suất", "lâu dài; thường xuyên (dùng trong 长久, 长期)", [("长期合作", "hợp tác lâu dài"), ("长存", "tồn tại mãi mãi")]),
        ("Động từ", "zhǎng", "Sinh trưởng", "lớn lên; phát triển; mọc (răng, cây); tăng lên", [("长大", "lớn lên, trưởng thành"), ("长高了", "cao lên rồi"), ("长知识", "tăng thêm kiến thức")]),
        ("Động từ", "zhǎng", "Ngoại hình", "trông có vẻ; có diện mạo", [("长得很帅", "trông rất đẹp trai"), ("长得像妈妈", "trông giống mẹ")]),
        ("Danh từ", "zhǎng", "Thứ bậc & Chức vụ", "người đứng đầu; trưởng; bậc cha chú lớn tuổi", [("校长", "hiệu trưởng"), ("家长", "phụ huynh"), ("长辈", "bậc trưởng bối")]),
    ]),
    # === GROUP 2 (37-72) ===
    "乐": (["lè", "yuè"], [
        ("Tính từ", "lè", "Cảm xúc", "vui vẻ; hạnh phúc; khoái lạc", [("快乐", "vui vẻ"), ("乐观", "lạc quan"), ("乐意", "vui lòng, sẵn lòng")]),
        ("Động từ", "lè", "Biểu cảm", "cười; thích thú; lấy làm vui", [("乐得合不拢嘴", "cười không ngậm được miệng"), ("助人为乐", "lấy việc giúp người làm niềm vui"), ("乐呵呵", "cười tủm tỉm vui vẻ")]),
        ("Danh từ", "lè", "Niềm vui", "niềm vui; thú vui", [("乐趣", "niềm vui, thú vị"), ("娱乐", "giải trí")]),
        ("Danh từ", "yuè", "Âm nhạc", "âm nhạc; bản nhạc; nhạc cụ", [("音乐", "âm nhạc"), ("乐器", "nhạc cụ"), ("乐队", "ban nhạc")]),
        ("Danh từ", "yuè", "Họ người", "họ Nhạc (họ phổ biến ở Trung Quốc)", [("乐先生", "ông Nhạc")]),
    ]),
    "处": (["chǔ", "chù"], [
        ("Động từ", "chǔ", "Sống & Ở", "ở trong (hoàn cảnh, vị trí); cư trú", [("处于优势", "ở thế thượng phong"), ("处境", "hoàn cảnh"), ("设身处地", "đặt mình vào hoàn cảnh người khác")]),
        ("Động từ", "chǔ", "Giao tiếp", "sống chung; hòa hợp; tiếp xúc qua lại", [("相处融洽", "sống hòa thuận"), ("这个人很好处", "người này rất dễ chơi"), ("共处", "cùng chung sống")]),
        ("Động từ", "chǔ", "Giải quyết & Xử phạt", "xử lý; giải quyết; trừng phạt", [("处理问题", "xử lý vấn đề"), ("处分", "kỷ luật"), ("处罚", "xử phạt")]),
        ("Danh từ", "chù", "Địa điểm", "nơi; chỗ; chốn", [("到处", "khắp nơi"), ("住处", "chỗ ở"), ("深处", "nơi sâu thẳm")]),
        ("Danh từ", "chù", "Cơ quan", "phòng; ban; cục (đơn vị hành chính)", [("办事处", "văn phòng đại diện"), ("教务处", "phòng đào tạo"), ("售票处", "quầy bán vé")]),
        ("Danh từ", "chù", "Khía cạnh", "điểm; mặt; phần (ưu điểm, chỗ tốt)", [("好处", "lợi ích, chỗ tốt"), ("长处", "ưu điểm"), ("难处", "nỗi khó khăn")]),
    ]),
    "为": (["wèi", "wéi"], [
        ("Giới từ", "wèi", "Mục đích & Lợi ích", "vì; cho; thay cho", [("为你高兴", "vui mừng cho bạn"), ("为人民服务", "phục vụ nhân dân"), ("为了梦想", "vì ước mơ")]),
        ("Giới từ", "wèi", "Nguyên nhân", "bởi vì; tại vì", [("为什么？", "tại sao?"), ("为这件事发愁", "lo lắng vì chuyện này")]),
        ("Động từ", "wéi", "Làm & Hành động", "làm; thực hiện (văn viết)", [("作为", "hành động / với tư cách"), ("尽力而为", "cố gắng hết sức mà làm"), ("无所不为", "không việc gì không dám làm")]),
        ("Động từ", "wéi", "Biến hóa & Đóng vai", "trở thành; biến thành; làm thành", [("成为朋友", "trở thành bạn bè"), ("一分为二", "chia một thành hai"), ("化险为夷", "biến nguy thành an")]),
        ("Động từ", "wéi", "Đánh giá & Bị động", "coi là; cho là; bị (văn viết trong 为…所…)", [("认为", "cho rằng"), ("以此为荣", "lấy đó làm vinh dự"), ("为人所知", "được mọi người biết đến")]),
    ]),
    "分": (["fēn", "fèn"], [
        ("Động từ", "fēn", "Phân chia", "chia; phân chia; tách ra; chia tay", [("分蛋糕", "chia bánh ngọt"), ("分手", "chia tay"), ("分工", "phân công")]),
        ("Động từ", "fēn", "Phân biệt", "phân biệt; nhận định rõ", [("分清是非", "phân rõ đúng sai"), ("分辨", "phân biệt"), ("区分", "phân loại")]),
        ("Danh từ", "fēn", "Đơn vị đo & Điểm số", "phút (giờ); điểm (thi); xu (tiền); phân (chiều dài)", [("十分钟", "mười phút"), ("考了九十分", "thi được 90 điểm"), ("一分钱", "một xu")]),
        ("Danh từ", "fēn", "Tỷ lệ & Chi nhánh", "phần mười; phân số; chi nhánh", [("三分之一", "một phần ba"), ("分公司", "công ty chi nhánh"), ("百分百", "trăm phần trăm")]),
        ("Danh từ", "fèn", "Thành phần & Bổn phận", "thành phần; bổn phận; phần việc; mức độ", [("成分", "thành phần"), ("身份", "thân phận"), ("过分", "quá đáng, vượt giới hạn")]),
        ("Danh từ", "fèn", "Tình nghĩa", "tình cảm; duyên phận", [("缘分", "duyên phận"), ("情分", "tình nghĩa")]),
    ]),
    "通": (["tōng", "tòng"], [
        ("Động từ", "tōng", "Lưu thông", "thông; thông suốt; nối liền không tắc nghẽn", [("这条路通到机场", "con đường này thông ra sân bay"), ("通电", "có điện"), ("通风", "thông gió")]),
        ("Động từ", "tōng", "Giao tiếp & Liên lạc", "gửi tin; liên lạc; thông báo; thấu hiểu", [("通电话", "nói chuyện điện thoại"), ("通知", "thông báo"), ("沟通", "giao tiếp")]),
        ("Tính từ", "tōng", "Mạch lạc & Phổ biến", "thông thạo; trôi chảy; phổ thông; toàn bộ", [("精通中文", "thông thạo tiếng Trung"), ("这句话不通", "câu này không xuôi/không thông"), ("通宵", "thâu đêm suốt sáng")]),
        ("Danh từ", "tōng", "Chuyên gia", "người am hiểu sâu rộng một lĩnh vực", [("中国通", "chuyên gia am hiểu Trung Quốc"), ("百事通", "người biết tuốt")]),
        ("Lượng từ", "tòng", "Hành động kéo dài", "trận; hồi; cơn (mắng, đánh, nói)", [("说了一通", "nói một tràng"), ("骂了一通", "mắng một trận"), ("忙了一通", "bận rộn một hồi")]),
    ]),
    "道": (["dào"], [
        ("Danh từ", "dào", "Giao thông", "đường; con đường; lối đi; làn đường", [("道路", "đường sá"), ("人行道", "vỉa hè"), ("高速公路", "đường cao tốc")]),
        ("Danh từ", "dào", "Triết học & Quy luật", "đạo lý; quy luật tự nhiên; phương pháp; đạo giáo", [("道理", "đạo lý, lẽ phải"), ("道教", "Đạo giáo"), ("茶道", "trà đạo")]),
        ("Động từ", "dào", "Lời nói", "nói; bày tỏ (dùng trong văn viết hoặc cụm cố định)", [("道歉", "xin lỗi"), ("道谢", "cảm ơn"), ("头头是道", "nói năng rành mạch có lý")]),
        ("Động từ", "dào", "Phỏng đoán", "tưởng rằng; cho rằng (văn chương)", [("我只道他不来了", "tôi cứ tưởng anh ấy không đến"), ("谁知道", "ai mà biết được")]),
        ("Lượng từ", "dào", "Vật dài, món ăn, đề bài", "dòng (sông); tia (sáng); món (ăn); câu (đề thi); cánh (cửa); lần (thủ tục)", [("一道菜", "một món ăn"), ("一道数学题", "một bài toán"), ("一道闪电", "một tia chớp")]),
    ]),
    "理": (["lǐ"], [
        ("Danh từ", "lǐ", "Lý lẽ & Quy luật", "lý lẽ; lẽ phải; nguyên lý; khoa học tự nhiên", [("道理", "đạo lý"), ("有理", "có lý"), ("物理", "vật lý")]),
        ("Danh từ", "lǐ", "Cấu trúc bề mặt", "thớ (gỗ); vân (đá); kết cấu", [("纹理", "vân, thớ"), ("肌理", "kết cấu da/bề mặt")]),
        ("Động từ", "lǐ", "Sắp xếp & Quản lý", "sửa soạn; quản lý; xử lý; cắt (tóc)", [("整理", "dọn dẹp, sắp xếp"), ("管理", "quản lý"), ("理发", "cắt tóc")]),
        ("Động từ", "lǐ", "Thái độ giao tiếp", "đếm xỉa; để ý; trả lời; tiếp chuyện", [("不理他", "lơ đi không thèm để ý anh ta"), ("理睬", "đếm xỉa, trả lời"), ("爱理不理", "thờ ơ lạnh nhạt")]),
        ("Động từ", "lǐ", "Thấu hiểu", "hiểu; lý giải", [("理解", "hiểu, thấu hiểu"), ("理会", "lĩnh hội")]),
    ]),
    "气": (["qì"], [
        ("Danh từ", "qì", "Vật chất & Thiên nhiên", "không khí; hơi; khí ga; thời tiết", [("空气", "không khí"), ("天气", "thời tiết"), ("煤气", "khí đốt, ga")]),
        ("Danh từ", "qì", "Sinh lý & Hơi thở", "hơi thở; khí lực; sức sống", [("喘气", "thở hổn hển"), ("力气", "sức lực"), ("元气", "nguyên khí")]),
        ("Danh từ", "qì", "Mùi vị", "mùi; hơi bốc lên", [("香气", "mùi thơm"), ("臭气", "mùi hôi"), ("酒气", "mùi rượu")]),
        ("Danh từ", "qì", "Cảm xúc & Khí chất", "cơn giận; khí chất; phong cách; tác phong", [("生气", "tức giận"), ("气质", "khí chất"), ("客气", "khách sáo")]),
        ("Động từ", "qì", "Chọc tức", "tức giận; làm ai tức điên", [("气死我了", "tức chết tôi mất"), ("别气着自己", "đừng tự làm mình tức giận")]),
    ]),
    "心": (["xīn"], [
        ("Danh từ", "xīn", "Cơ thể", "trái tim (cơ quan tuần hoàn)", [("心脏", "trái tim"), ("心跳", "nhịp tim"), ("心电图", "điện tâm đồ")]),
        ("Danh từ", "xīn", "Tâm lý & Tình cảm", "tấm lòng; tâm trí; suy nghĩ; ý chí", [("开心", "vui vẻ"), ("担心", "lo lắng"), ("用心", "chú tâm, đặt cả tấm lòng")]),
        ("Danh từ", "xīn", "Tính cách", "tâm địa; bản tính; lương tâm", [("好心", "tốt bụng"), ("良心", "lương tâm"), ("耐心", "kiên nhẫn")]),
        ("Danh từ", "xīn", "Vị trí", "trung tâm; chính giữa; lõi; ruột (quả, rau)", [("市中心", "trung tâm thành phố"), ("白菜心", "lõi cải thảo"), ("手心", "lòng bàn tay")]),
        ("Danh từ", "xīn", "Ẩm thực", "điểm tâm; đồ ăn nhẹ", [("点心", "điểm tâm, bánh ngọt")]),
    ]),
    "手": (["shǒu"], [
        ("Danh từ", "shǒu", "Cơ thể", "bàn tay; cánh tay", [("洗手", "rửa tay"), ("握手", "bắt tay"), ("左手", "tay trái")]),
        ("Danh từ", "shǒu", "Con người & Kỹ năng", "người giỏi chuyên môn; tay nghề; nhân lực", [("歌手", "ca sĩ"), ("高手", "cao thủ"), ("人手不够", "không đủ nhân lực")]),
        ("Danh từ", "shǒu", "Cách thức & Biện pháp", "thủ đoạn; chiêu thức; kỹ thuật", [("手段", "biện pháp / thủ đoạn"), ("露一手", "trổ tài một chiêu"), ("手法", "thủ pháp, kỹ xảo")]),
        ("Tính từ", "shǒu", "Kích cỡ & Thủ công", "nhỏ gọn cầm tay; làm bằng tay", [("手机", "điện thoại di động"), ("手工", "thủ công"), ("手册", "sổ tay")]),
        ("Động từ", "shǒu", "Cầm giữ", "cầm trong tay; tự tay làm", [("人手一册", "mỗi người một quyển"), ("手写", "viết tay"), ("手绘", "vẽ tay")]),
        ("Lượng từ", "shǒu", "Kỹ năng", "món (nghề); ngón (chữ, bài)", [("写得一手好字", "viết chữ rất đẹp"), ("一手好菜", "nấu ăn rất ngon")]),
    ]),
    "头": (["tóu", "tou"], [
        ("Danh từ", "tóu", "Cơ thể", "cái đầu; mái tóc", [("头疼", "đau đầu"), ("洗头", "gội đầu"), ("点头", "gật đầu")]),
        ("Danh từ", "tóu", "Vị trí & Thứ tự", "đầu tiên; phần đầu; chóp; đỉnh", [("开头", "mở đầu"), ("山头", "đỉnh núi"), ("头一次", "lần đầu tiên")]),
        ("Danh từ", "tóu", "Lãnh đạo & Đầu mối", "người đứng đầu; thủ lĩnh; đầu mối; mẩu thừa", [("带头", "đi đầu"), ("工头", "cai thợ"), ("烟头", "đầu mẩu thuốc lá")]),
        ("Danh từ", "tóu", "Phương diện", "phía; bên; hướng", [("两头跑", "chạy đi chạy lại hai đầu"), ("那头", "đầu bên kia")]),
        ("Lượng từ", "tóu", "Động vật & Tỏi", "con (trâu, bò, lợn, voi); củ (tỏi); vụ (hôn sự)", [("一头牛", "một con bò"), ("一头大蒜", "một củ tỏi"), ("一头白发", "mái đầu bạc trắng")]),
        ("Hậu tố", "tou", "Cấu tạo từ", "hậu tố danh từ hoặc phương vị từ (đọc thanh nhẹ)", [("石头", "hòn đá"), ("木头", "khúc gỗ"), ("里头", "bên trong")]),
    ]),
    "口": (["kǒu"], [
        ("Danh từ", "kǒu", "Cơ thể", "miệng; mồm", [("张口", "há miệng"), ("可口", "ngon miệng"), ("口红", "son môi")]),
        ("Danh từ", "kǒu", "Ngôn ngữ", "lời nói; khẩu âm; giọng điệu", [("口语", "khẩu ngữ"), ("口音", "giọng địa phương"), ("借口", "cái cớ")]),
        ("Danh từ", "kǒu", "Lối đi & Bề mặt", "cửa; lối ra vào; vết rách; lưỡi dao", [("门口", "cổng, cửa ra vào"), ("路口", "ngã tư, giao lộ"), ("伤口", "vết thương")]),
        ("Lượng từ", "kǒu", "Người & Vật có miệng", "người (trong hộ gia đình); cái (nồi, giếng, chuông); con (lợn)", [("一家三口", "gia đình ba người"), ("一口锅", "một cái nồi"), ("一口井", "một cái giếng")]),
        ("Lượng từ", "kǒu", "Ăn uống & Ngôn ngữ", "ngụm; miếng; hơi; thứ tiếng", [("喝一口水", "uống một ngụm nước"), ("吃一口饭", "ăn một miếng cơm"), ("一口流利的中文", "một giọng tiếng Trung trôi chảy")]),
    ]),
    "面": (["miàn"], [
        ("Danh từ", "miàn", "Cơ thể & Thể diện", "khuôn mặt; thể diện; danh dự", [("面部", "vùng mặt"), ("面子", "thể diện"), ("见面", "gặp mặt")]),
        ("Danh từ", "miàn", "Bề mặt & Phương hướng", "bề mặt; phía; mặt phẳng", [("水面", "mặt nước"), ("前面", "phía trước"), ("全面", "toàn diện")]),
        ("Danh từ", "miàn", "Ẩm thực", "bột mì; mì sợi; dạng bột mịn", [("面条", "mì sợi"), ("面包", "bánh mì"), ("胡椒面", "bột tiêu")]),
        ("Động từ", "miàn", "Hướng về", "hướng mặt về; đối mặt trực tiếp", [("面对面", "mặt đối mặt"), ("面朝大海", "hướng mặt ra biển lớn"), ("面试", "phỏng vấn trực tiếp")]),
        ("Lượng từ", "miàn", "Đồ vật phẳng", "chiếc; tấm; bức (gương, cờ, tường, trống)", [("一面镜子", "một chiếc gương"), ("一面旗帜", "một lá cờ"), ("一面墙", "một bức tường")]),
    ]),
    "点": (["diǎn"], [
        ("Danh từ", "diǎn", "Hình học & Chi tiết", "chấm; đốm; giọt; điểm nhỏ", [("雨点", "giọt mưa"), ("重点", "trọng điểm"), ("优点", "ưu điểm")]),
        ("Danh từ", "diǎn", "Thời gian", "giờ (đồng hồ); thời điểm quy định", [("现在八点", "bây giờ là 8 giờ"), ("准点", "đúng giờ"), ("几点了？", "mấy giờ rồi?")]),
        ("Động từ", "diǎn", "Cử chỉ & Lựa chọn", "chấm; gật (đầu); chạm; gọi (món); điểm (danh); chọn", [("点菜", "gọi món"), ("点头", "gật đầu"), ("点名", "điểm danh")]),
        ("Động từ", "diǎn", "Ánh sáng & Lửa", "thắp; châm; đốt (đèn, nến, lửa)", [("点灯", "thắp đèn"), ("点火", "châm lửa"), ("点燃蜡烛", "thắp nến")]),
        ("Động từ", "diǎn", "Nhỏ giọt & Gợi ý", "nhỏ (thuốc mắt); điểm xuyết; gợi ý nhẹ", [("点眼药水", "nhỏ thuốc mắt"), ("指点", "chỉ bảo"), ("一语点破", "nói một câu vạch trần ngay")]),
        ("Lượng từ", "diǎn", "Số lượng ít & Điều khoản", "một chút; ít (一点儿); điều; mục", [("喝点水", "uống chút nước"), ("两点建议", "hai điểm góp ý"), ("有点累", "hơi mệt một chút")]),
        ("Danh từ", "diǎn", "Ẩm thực", "điểm tâm; đồ ăn nhẹ", [("早点", "điểm tâm sáng"), ("茶点", "bánh ăn kèm trà")]),
    ]),
    "张": (["zhāng"], [
        ("Động từ", "zhāng", "Mở rộng", "mở; há (miệng); giương (cánh, buồm, cung)", [("张嘴", "há miệng"), ("张开双臂", "dang rộng hai tay"), ("张灯结彩", "giăng đèn kết hoa")]),
        ("Động từ", "zhāng", "Khoe khoang & Nhìn ngó", "phóng đại; phô trương; ngó nhìn", [("夸张", "phóng đại"), ("东张西望", "ngó nghiêng đông tây"), ("主张", "chủ trương")]),
        ("Động từ", "zhāng", "Khai trương", "mở cửa buôn bán", [("新店开张", "cửa hàng mới khai trương")]),
        ("Lượng từ", "zhāng", "Đồ vật phẳng & Có mặt", "tờ; tấm; chiếc (giấy, vé, ảnh, bàn, giường, miệng)", [("一张纸", "một tờ giấy"), ("一张桌子", "một cái bàn"), ("两张电影票", "hai tấm vé xem phim")]),
        ("Danh từ", "zhāng", "Họ người", "họ Trương (một trong những họ lớn nhất Trung Quốc)", [("张老师", "thầy/cô Trương"), ("小张", "Tiểu Trương")]),
    ]),
    "条": (["tiáo"], [
        ("Danh từ", "tiáo", "Thực vật & Vật dài", "cành mềm; dải dài; thanh; mảnh giấy nhắn", [("柳条", "cành liễu"), ("薯条", "khoai tây chiên"), ("纸条", "mẩu giấy nhắn")]),
        ("Danh từ", "tiáo", "Quy tắc & Trật tự", "điều khoản; quy định; trật tự ngăn nắp", [("条件", "điều kiện"), ("条例", "điều lệ"), ("井井有条", "ngăn nắp có trật tự")]),
        ("Lượng từ", "tiáo", "Vật dài & Động vật", "con (đường, sông, cá, chó, rắn); chiếc (quần, khăn, dây)", [("一条河", "một con sông"), ("一条裤子", "một chiếc quần"), ("两条鱼", "hai con cá")]),
        ("Lượng từ", "tiáo", "Thông tin & Sinh mệnh", "mẩu (tin tức, tin nhắn); điều (kiến nghị); mạng (người)", [("一条消息", "một tin nhắn/tin tức"), ("三条建议", "ba lời khuyên"), ("一条命", "một mạng sống")]),
        ("Danh từ", "tiáo", "Đóng gói", "cây (thuốc lá gồm 10 bao)", [("一条烟", "một cây thuốc lá")]),
    ]),
    "场": (["chǎng", "cháng"], [
        ("Danh từ", "chǎng", "Không gian rộng", "sân; bãi; quảng trường; địa điểm tổ chức", [("广场", "quảng trường"), ("机场", "sân bay"), ("运动场", "sân vận động")]),
        ("Danh từ", "chǎng", "Nghệ thuật & Bối cảnh", "sân khấu; cảnh phim; tình huống; bầu không khí", [("上场", "lên sân khấu / ra sân"), ("现场", "hiện trường, trực tiếp"), ("立场", "lập trường")]),
        ("Lượng từ", "chǎng", "Sự kiện & Biểu diễn", "trận (đấu); buổi (biểu diễn, họp); suất (chiếu)", [("一场比赛", "một trận thi đấu"), ("一场电影", "một suất chiếu phim"), ("一场演出", "một buổi biểu diễn")]),
        ("Lượng từ", "cháng", "Thời tiết & Biến cố", "trận; cơn (mưa, tuyết, bệnh, ác mộng)", [("下了一场大雨", "mưa một trận lớn"), ("大病一场", "ốm một trận nặng"), ("一场梦", "một giấc mơ")]),
        ("Danh từ", "cháng", "Nông nghiệp", "sân phơi thóc; phiên chợ (phương ngữ)", [("打场", "đập lúa ở sân phơi"), ("赶场", "đi chợ phiên")]),
    ]),
    "会": (["huì", "kuài"], [
        ("Động từ", "huì", "Kỹ năng học được", "biết (làm gì qua học tập)", [("我会说中文", "tôi biết nói tiếng Trung"), ("会开车", "biết lái xe"), ("会游泳", "biết bơi")]),
        ("Động từ", "huì", "Phỏng đoán & Tương lai", "sẽ; có khả năng sẽ", [("明天会下雨", "ngày mai trời sẽ mưa"), ("他一定会成功", "anh ấy nhất định sẽ thành công")]),
        ("Động từ", "huì", "Gặp gỡ & Tụ họp", "gặp mặt; tụ họp; hiểu ý", [("约会", "hẹn hò"), ("会见", "hội kiến"), ("误会", "hiểu lầm")]),
        ("Danh từ", "huì", "Cuộc họp & Tổ chức", "cuộc họp; đại hội; hiệp hội; lễ hội", [("开会", "họp"), ("运动会", "đại hội thể thao"), ("学生会", "hội sinh viên")]),
        ("Danh từ", "huì", "Thời gian & Cơ hội", "chốc lát (一会儿); thời cơ; dịp", [("等一会儿", "đợi một lát"), ("机会", "cơ hội"), ("适逢其会", "đúng dịp")]),
        ("Động từ", "huì", "Thanh toán", "trả tiền; thanh toán (hóa đơn)", [("会钞", "trả tiền bữa ăn"), ("这顿饭我来会", "bữa này để tôi trả")]),
        ("Danh từ", "kuài", "Tài chính kế toán", "kế toán; tổng hợp sổ sách", [("会计", "kế toán"), ("财会", "tài chính kế toán")]),
    ]),
    "能": (["néng"], [
        ("Động từ", "néng", "Năng lực", "có thể; có năng lực (bẩm sinh hoặc đạt trình độ)", [("他能跑十公里", "anh ấy chạy được 10 km"), ("能吃辣", "ăn được cay"), ("能力", "năng lực")]),
        ("Động từ", "néng", "Điều kiện khách quan", "có thể (điều kiện cho phép)", [("这里能停车吗？", "ở đây có đỗ xe được không?"), ("今天能完成", "hôm nay có thể hoàn thành")]),
        ("Động từ", "néng", "Cho phép & Phỏng đoán", "được phép; liệu có thể (câu hỏi tu từ)", [("能进来吗？", "tôi vào được không?"), ("他怎么能这样？", "sao anh ta có thể làm thế?")]),
        ("Tính từ", "néng", "Tài giỏi", "có tài; giỏi giang; đảm đang", [("能干", "giỏi giang, tháo vát"), ("能人", "người tài giỏi")]),
        ("Danh từ", "néng", "Vật lý & Khoa học", "năng lượng; công năng", [("能源", "nguồn năng lượng"), ("太阳能", "năng lượng mặt trời"), ("电能", "điện năng")]),
    ]),
    "得": (["de", "dé", "děi"], [
        ("Trợ từ", "de", "Bổ ngữ trình độ/khả năng", "trợ từ kết cấu đứng sau động từ/tính từ nối bổ ngữ", [("跑得很快", "chạy rất nhanh"), ("说得很好", "nói rất hay"), ("听得懂", "nghe hiểu được")]),
        ("Động từ", "dé", "Thu nhận", "được; đạt được; giành được; nhận được", [("得第一名", "giành giải nhất"), ("得到支持", "nhận được sự ủng hộ"), ("得分", "ghi điểm")]),
        ("Động từ", "dé", "Bệnh tật & Kết quả tính toán", "mắc (bệnh); bằng (trong phép tính)", [("得感冒", "bị cảm cúm"), ("二加三得五", "hai cộng ba bằng năm")]),
        ("Tính từ", "dé", "Thỏa mãn & Phù hợp", "đắc ý; vừa vặn; xong rồi (khẩu ngữ)", [("得意", "đắc ý"), ("得体", "đứng đắn, hợp mực"), ("得了，别说了", "thôi được rồi, đừng nói nữa")]),
        ("Động từ", "děi", "Bắt buộc", "phải; cần phải (khẩu ngữ, tương đương 必须)", [("我得走了", "tôi phải đi rồi"), ("这事得好好想想", "việc này phải nghĩ cho kỹ")]),
        ("Động từ", "děi", "Cần tốn & Suy đoán", "cần tốn (thời gian, tiền); chắc hẳn là", [("修好得花两百块", "sửa xong chắc tốn 200 tệ"), ("照这样下去得迟到", "cứ thế này chắc sẽ trễ mất")]),
    ]),
    "地": (["de", "dì"], [
        ("Trợ từ", "de", "Ngữ pháp (Trạng ngữ)", "trợ từ kết cấu nối trạng ngữ với động từ", [("认真地学习", "học tập một cách chăm chỉ"), ("慢慢地走", "bước đi thong thả"), ("高兴地笑了", "cười một cách vui vẻ")]),
        ("Danh từ", "dì", "Thiên nhiên & Bề mặt", "đất; mặt đất; trái đất; nền nhà", [("地球", "trái đất"), ("地上", "trên mặt đất"), ("扫地", "quét nhà")]),
        ("Danh từ", "dì", "Địa lý & Hành chính", "nơi; vùng; địa phương; ruộng đất", [("地方", "địa phương, nơi chốn"), ("地图", "bản đồ"), ("种地", "trồng trọt, làm ruộng")]),
        ("Danh từ", "dì", "Địa vị & Hoàn cảnh", "địa vị; vị thế; cảnh ngộ; khoảng trống dư địa", [("地位", "địa vị"), ("余地", "đường lui, dư địa"), ("境地", "hoàn cảnh")]),
        ("Danh từ", "dì", "Lĩnh vực & Nền màu", "mảng; lĩnh vực; nền (vải, tranh)", [("心地善良", "tấm lòng lương thiện"), ("白底红字/白地", "nền trắng")]),
    ]),
    "的": (["de", "dí", "dì"], [
        ("Trợ từ", "de", "Sở hữu & Định ngữ", "của; trợ từ kết cấu nối định ngữ với danh từ", [("我的书", "sách của tôi"), ("漂亮的花", "bông hoa đẹp"), ("昨天买的手机", "chiếc điện thoại mua hôm qua")]),
        ("Trợ từ", "de", "Danh từ hóa", "cái…; người… (tạo cụm chữ 的 thay cho danh từ)", [("红的", "cái màu đỏ"), ("吃的东西/吃的", "đồ ăn"), ("开车的", "người lái xe")]),
        ("Trợ từ", "de", "Ngữ khí khẳng định", "nhấn mạnh khẳng định ở cuối câu (thường cùng 是…的)", [("我是昨天来的", "tôi đến từ hôm qua đấy"), ("一定会的", "nhất định sẽ thế mà")]),
        ("Phó từ", "dí", "Xác thực", "thật sự; đích thực", [("的确", "đích thực, quả thật"), ("的当", "xác đáng")]),
        ("Danh từ", "dì", "Mục tiêu", "bia bắn; đích ngắm; mục đích", [("目的", "mục đích"), ("有的放矢", "bắn tên có đích, làm việc có mục tiêu")]),
    ]),
    "了": (["le", "liǎo"], [
        ("Trợ từ", "le", "Hoàn thành động tác", "đã; rồi (đứng ngay sau động từ chỉ hành động đã xảy ra)", [("我买了一本书", "tôi đã mua một cuốn sách"), ("吃了饭再去", "ăn cơm xong rồi hãy đi")]),
        ("Trợ từ", "le", "Biến đổi trạng thái", "rồi (đứng cuối câu chỉ sự thay đổi tình huống mới)", [("下雨了", "trời mưa rồi"), ("春天来了", "mùa xuân đến rồi"), ("我懂了", "tôi hiểu rồi")]),
        ("Trợ từ", "le", "Thúc giục & Mức độ", "quá rồi; thôi nào (trong 太…了, 别…了)", [("太好了", "tuyệt quá rồi"), ("别哭了", "đừng khóc nữa"), ("该走了", "đến lúc phải đi rồi")]),
        ("Động từ", "liǎo", "Kết thúc", "kết thúc; giải quyết xong; hoàn tất", [("了结", "kết thúc, giải quyết xong"), ("没完没了", "không có hồi kết"), ("一目了然", "nhìn qua hiểu rõ ngay")]),
        ("Bổ ngữ", "liǎo", "Khả năng", "nổi; hết; được (trong 得/不了)", [("吃不了", "ăn không hết"), ("受不了", "chịu không nổi"), ("忘不了", "không thể quên được")]),
    ]),
    "着": (["zhe", "zháo", "zhuó", "zhāo"], [
        ("Trợ từ", "zhe", "Trạng thái tiếp diễn", "đang; giữ nguyên trạng thái (đứng sau động từ)", [("门开着", "cửa đang mở"), ("笑着说话", "vừa cười vừa nói"), ("拿着书", "đang cầm sách")]),
        ("Bổ ngữ", "zháo", "Đạt kết quả", "trúng; được; thấy (đạt được mục tiêu hành động)", [("找到了", "tìm thấy rồi"), ("睡着了", "ngủ thiếp đi rồi"), ("猜着了", "đoán trúng rồi")]),
        ("Động từ", "zháo", "Cháy & Cảm xúc", "bắt lửa; cháy; bị ảnh hưởng (lạnh, lo)", [("着火了", "cháy rồi"), ("着急", "sốt ruột, lo lắng"), ("着凉", "bị cảm lạnh")]),
        ("Động từ", "zhuó", "Mặc & Tiếp xúc (Văn viết)", "mặc (áo); chạm tới; bắt tay vào", [("穿着", "cách ăn mặc"), ("着陆", "hạ cánh"), ("着手准备", "bắt tay chuẩn bị")]),
        ("Danh từ", "zhāo", "Mưu kế & Nước cờ", "chiêu thức; nước cờ; cách giải quyết", [("高着儿", "cao chiêu"), ("没着儿了", "hết cách rồi"), ("失着", "sẩy chân, đi sai nước cờ")]),
    ]),
    "还": (["hái", "huán"], [
        ("Phó từ", "hái", "Tiếp diễn", "vẫn; vẫn còn (trạng thái tiếp tục không đổi)", [("他还在睡觉", "anh ấy vẫn đang ngủ"), ("雨还没停", "mưa vẫn chưa tạnh")]),
        ("Phó từ", "hái", "Bổ sung", "còn; thêm nữa; hơn nữa", [("我还要一杯茶", "tôi muốn thêm một ly trà nữa"), ("不仅聪明，还很努力", "không chỉ thông minh mà còn rất chăm chỉ")]),
        ("Phó từ", "hái", "Mức độ chấp nhận", "cũng; tạm được; khá (mức độ vừa phải)", [("味道还可以", "mùi vị cũng tạm ổn"), ("今天还算暖和", "hôm nay kể ra cũng khá ấm")]),
        ("Phó từ", "hái", "So sánh & Ngạc nhiên", "còn… hơn; thậm chí còn; lại còn", [("他比我还高", "anh ấy còn cao hơn cả tôi"), ("连小孩还知道", "ngay cả trẻ con còn biết")]),
        ("Động từ", "huán", "Hoàn trả", "trả lại; hoàn lại; đền đáp", [("还钱", "trả tiền"), ("还书", "trả sách"), ("还礼", "đáp lễ")]),
        ("Động từ", "huán", "Quay về (Văn viết)", "trở về; quay lại", [("还乡", "về quê"), ("往还", "đi lại, qua lại")]),
    ]),
    "都": (["dōu", "dū"], [
        ("Phó từ", "dōu", "Toàn thể", "đều; tất cả (bao quát toàn bộ đối tượng phía trước)", [("我们都是学生", "chúng tôi đều là sinh viên"), ("每天都锻炼", "ngày nào cũng tập thể dục")]),
        ("Phó từ", "dōu", "Nhấn mạnh cực điểm", "ngay cả… cũng (thường dùng trong 连…都…)", [("连他都不知道", "ngay cả anh ấy cũng không biết"), ("一天都没吃饭", "cả ngày trời chẳng ăn cơm")]),
        ("Phó từ", "dōu", "Thời gian (Đã rồi)", "đã… rồi (biểu thị thời gian muộn hoặc mức độ cao)", [("都十二点了", "đã 12 giờ rồi"), ("都秋天了还这么热", "đã sang thu rồi mà vẫn nóng thế")]),
        ("Danh từ", "dū", "Địa lý & Chính trị", "thủ đô; kinh đô; đô thị lớn", [("首都", "thủ đô"), ("都市", "đô thị"), ("古都", "cố đô")]),
        ("Danh từ", "dū", "Chức quan cổ", "tổng quản; đốc quân (trong 都督)", [("都督", "đô đốc")]),
    ]),
    "又": (["yòu"], [
        ("Phó từ", "yòu", "Lặp lại (Đã xảy ra)", "lại (biểu thị hành động lặp lại đã hoặc đang xảy ra)", [("他又迟到了", "anh ấy lại đến muộn nữa rồi"), ("冬天又来了", "mùa đông lại đến rồi")]),
        ("Phó từ", "yòu", "Song song cùng tồn tại", "vừa… vừa… (trong 又…又…)", [("又便宜又好吃", "vừa rẻ vừa ngon"), ("又高又帅", "vừa cao vừa đẹp trai")]),
        ("Phó từ", "yòu", "Bổ sung tăng tiến", "lại thêm; hơn nữa; cộng thêm", [("买了一件又一件", "mua hết cái này đến cái khác"), ("十天又过去了", "mười ngày nữa lại trôi qua")]),
        ("Phó từ", "yòu", "Chuyển ngoặt & Phản vấn", "nhưng lại; nào có (biểu thị mâu thuẫn hoặc nhấn mạnh)", [("想去又没时间", "muốn đi nhưng lại không có thời gian"), ("这又何必呢？", "việc gì phải thế chứ?")]),
        ("Phó từ", "yòu", "Thay phiên", "hết… lại…", [("说了又改", "nói rồi lại sửa"), ("雨停了又下", "mưa tạnh rồi lại rơi")]),
    ]),
    "再": (["zài"], [
        ("Phó từ", "zài", "Lặp lại (Chưa xảy ra)", "lại; lần nữa (dùng cho hành động sắp hoặc chưa diễn ra)", [("明天再来", "ngày mai lại đến nhé"), ("再说一遍", "nói lại một lần nữa"), ("再见", "hẹn gặp lại")]),
        ("Phó từ", "zài", "Mức độ tăng thêm", "thêm chút nữa; hơn nữa", [("再大声一点", "nói to thêm chút nữa"), ("再等五分钟", "đợi thêm 5 phút nữa")]),
        ("Phó từ", "zài", "Thứ tự hành động", "rồi mới; sau đó hãy (trong 先…再…)", [("先洗手再吃饭", "rửa tay trước rồi hãy ăn cơm"), ("考虑清楚再决定", "suy nghĩ kỹ rồi hãy quyết định")]),
        ("Phó từ", "zài", "Nhượng bộ cực điểm", "dù… đến mấy đi nữa (trong 再…也…)", [("再累也要坚持", "dù mệt đến mấy cũng phải kiên trì"), ("再难也不怕", "khó mấy cũng không sợ")]),
        ("Phó từ", "zài", "Tiếp diễn & Phủ định", "nữa (trong 不再 — không còn… nữa)", [("不再犯错", "không tái phạm nữa"), ("再也不去了", "không bao giờ đến nữa")]),
    ]),
    "真": (["zhēn"], [
        ("Tính từ", "zhēn", "Tính xác thực", "thật; thật sự; chính hãng (trái với 假)", [("真金", "vàng thật"), ("真话", "lời nói thật"), ("真实", "chân thực")]),
        ("Phó từ", "zhēn", "Cảm thán mức độ", "thật là; quả thật (biểu thị cảm xúc mạnh)", [("今天真冷！", "hôm nay lạnh thật đấy!"), ("你真聪明", "bạn thông minh quá"), ("真不好意思", "thật ngại quá")]),
        ("Tính từ", "zhēn", "Rõ ràng & Chân thành", "rõ nét; chân thành; tự nhiên", [("看得真切", "nhìn thấy rõ mồn một"), ("真诚", "chân thành"), ("天真", "ngây thơ, hồn nhiên")]),
        ("Danh từ", "zhēn", "Bản chất", "sự thật; chân lý; chân dung", [("求真", "tìm kiếm sự thật"), ("写真", "ảnh chân dung nghệ thuật")]),
        ("Danh từ", "zhēn", "Thư pháp", "chữ Khải (真书)", [("真草隶篆", "chữ Khải, Thảo, Lệ, Triện")]),
    ]),
    "太": (["tài"], [
        ("Phó từ", "tài", "Mức độ vượt ngưỡng", "quá; lắm (thường đi với 了, mang sắc thái quá mức hoặc cảm thán)", [("太贵了", "đắt quá rồi"), ("太感谢你了", "cảm ơn bạn nhiều lắm"), ("天气太热", "thời tiết nóng quá")]),
        ("Phó từ", "tài", "Phủ định giảm nhẹ", "không… lắm (trong 不太…)", [("不太明白", "không hiểu rõ lắm"), ("不太喜欢", "không thích lắm"), ("不太远", "không xa lắm")]),
        ("Tính từ", "tài", "Tối cao & Xa xưa", "tối cao; cực lớn; thái cổ", [("太空", "không gian vũ trụ"), ("太平洋", "Thái Bình Dương"), ("太阳", "mặt trời")]),
        ("Danh từ", "tài", "Xưng hô & Thứ bậc", "bà (vợ); bậc cao hơn một đời", [("太太", "bà xã, phu nhân"), ("老太太", "bà cụ"), ("太爷爷", "cụ cố")]),
        ("Danh từ", "tài", "Y học & Triết học", "thái cực; thái dương huyệt", [("太极拳", "Thái Cực Quyền"), ("太阳穴", "huyệt thái dương")]),
    ]),
    "别": (["bié", "biè"], [
        ("Phó từ", "bié", "Khuyên ngăn", "đừng; chớ (dùng trong câu mệnh lệnh)", [("别客气", "đừng khách sáo"), ("别忘了带伞", "đừng quên mang ô"), ("别紧张", "đừng căng thẳng")]),
        ("Đại từ", "bié", "Khác biệt", "khác; cái khác; người khác", [("别人", "người khác"), ("别的地方", "nơi khác"), ("别的事", "việc khác")]),
        ("Động từ", "bié", "Chia tay & Phân biệt", "từ biệt; chia tay; phân biệt", [("告别", "từ biệt"), ("离别", "chia ly"), ("区别", "phân biệt")]),
        ("Động từ", "bié", "Cài & Gắn", "cài (huy hiệu, kẹp tóc); giắt vào thắt lưng", [("别着徽章", "cài huy hiệu"), ("把头发别起来", "kẹp gọn tóc lên")]),
        ("Danh từ", "bié", "Loại hình", "loại; hạng; thể loại", [("性别", "giới tính"), ("级别", "cấp bậc"), ("类别", "chủng loại")]),
        ("Tính từ", "biè", "Tính cách & Cảm giác", "gượng gạo; ngang ngạnh; khó chịu (trong 别扭)", [("别扭", "ngượng nghịu, trái khoáy"), ("闹别扭", "giận dỗi, lục đục")]),
    ]),
    "跟": (["gēn"], [
        ("Động từ", "gēn", "Di chuyển", "theo; đi theo; đuổi theo", [("跟我来", "đi theo tôi"), ("跟着老师读", "đọc theo thầy/cô"), ("跟得上", "theo kịp")]),
        ("Giới từ", "gēn", "Đồng hành & Đối tượng", "với; cùng với (giới thiệu đối tượng tương tác)", [("我跟你一起去", "tôi đi cùng bạn"), ("跟朋友聊天", "trò chuyện với bạn bè"), ("跟你一样", "giống như bạn")]),
        ("Liên từ", "gēn", "Nối danh từ", "và (khẩu ngữ, tương đương 和)", [("爸爸跟妈妈", "bố và mẹ"), ("苹果跟香蕉", "táo và chuối")]),
        ("Danh từ", "gēn", "Cơ thể & Giày dép", "gót chân; gót giày", [("脚后跟", "gót chân"), ("高跟鞋", "giày cao gót")]),
        ("Động từ", "gēn", "Hôn nhân (Khẩu ngữ)", "lấy (chồng); theo ai", [("她跟了个好人", "cô ấy lấy được người chồng tốt")]),
    ]),
    "和": (["hé", "huò", "huó", "hè"], [
        ("Liên từ", "hé", "Kết nối", "và; cùng", [("我和你", "tôi và bạn"), ("书和笔", "sách và bút")]),
        ("Giới từ", "hé", "Đối tượng", "với; cùng với", [("和同事讨论", "thảo luận với đồng nghiệp"), ("和昨天不同", "khác với hôm qua")]),
        ("Tính từ", "hé", "Hòa bình & Dịu nhẹ", "hòa thuận; ôn hòa; ấm áp; hòa (tỷ số)", [("和平", "hòa bình"), ("暖和", "ấm áp"), ("和气", "hòa nhã")]),
        ("Danh từ", "hé", "Toán học & Tỷ số", "tổng số; kết quả hòa", [("总和", "tổng cộng"), ("打和", "hòa nhau")]),
        ("Động từ", "huó", "Nhào trộn (Bột)", "nhào; trộn (bột mì, vữa xi măng)", [("和面", "nhào bột làm mì"), ("和泥", "trộn bùn/vữa")]),
        ("Động từ", "huò", "Pha trộn (Chất lỏng)", "khuấy; pha lẫn; trộn đều", [("和稀泥", "dĩ hòa vi quý kiểu ba phải"), ("药里和点糖", "pha chút đường vào thuốc")]),
        ("Động từ", "hè", "Âm nhạc & Thơ ca", "họa lại (thơ); hát đệm theo", [("曲高和寡", "nhạc cao ít người họa theo"), ("附和", "hùa theo, tán đồng")]),
    ]),
    "向": (["xiàng"], [
        ("Giới từ", "xiàng", "Phương hướng", "về phía; hướng tới (địa điểm, đối tượng)", [("向前走", "đi về phía trước"), ("向东看", "nhìn về phía đông"), ("向你学习", "học hỏi từ bạn")]),
        ("Động từ", "xiàng", "Quay mặt & Thiên vị", "hướng về; quay mặt về; bênh vực", [("房间向阳", "phòng hướng nắng"), ("别老向着他", "đừng cứ bênh anh ta mãi")]),
        ("Danh từ", "xiàng", "Phương hướng", "hướng; chiều hướng; xu hướng", [("方向", "phương hướng"), ("风向", "hướng gió"), ("走向", "xu hướng phát triển")]),
        ("Phó từ", "xiàng", "Thời gian (Xưa nay)", "từ trước tới nay; vốn dĩ", [("向来", "xưa nay, vốn dĩ"), ("一向如此", "trước giờ vẫn thế")]),
        ("Động từ", "xiàng", "Tiến gần", "sắp sửa; gần tới", [("向晚", "về chiều, xế chiều")]),
    ]),
    "从": (["cóng"], [
        ("Giới từ", "cóng", "Điểm xuất phát", "từ (thời gian, địa điểm, điểm bắt đầu)", [("从北京来", "đến từ Bắc Kinh"), ("从明天开始", "bắt đầu từ ngày mai"), ("从小到大", "từ nhỏ đến lớn")]),
        ("Giới từ", "cóng", "Tuyến đường & Góc độ", "qua; đi theo; xét từ (góc độ)", [("从这条路走", "đi theo con đường này"), ("从本质上看", "xét từ bản chất")]),
        ("Động từ", "cóng", "Tuân theo & Theo đuổi", "nghe theo; tuân thủ; làm nghề", [("服从", "phục tùng"), ("从事教育", "làm nghề giáo dục"), ("从善如流", "tiếp thu điều hay nhanh như nước chảy")]),
        ("Phó từ", "cóng", "Tần suất (Phủ định)", "chưa từng; không bao giờ (trong 从来不 / 从未)", [("从来不迟到", "chưa bao giờ đi muộn"), ("从没见过", "chưa từng nhìn thấy")]),
        ("Tính từ", "cóng", "Phụ thuộc & Khoan thai", "phụ; đi kèm; thong dong (trong 从容)", [("从犯", "đồng phạm"), ("从容不迫", "ung dung bình tĩnh")]),
    ]),
    "到": (["dào"], [
        ("Động từ", "dào", "Đạt đích", "đến; tới (nơi chốn, thời điểm)", [("我到家了", "tôi về đến nhà rồi"), ("时间到了", "đến giờ rồi"), ("春天到了", "mùa xuân tới rồi")]),
        ("Động từ", "dào", "Đi tới", "đi đến (nơi nào đó để làm gì)", [("到北京出差", "đi công tác Bắc Kinh"), ("到学校上课", "đến trường học")]),
        ("Giới từ", "dào", "Điểm kết thúc", "đến; cho tới (thường kết hợp 从…到…)", [("从早到晚", "từ sáng đến tối"), ("从一到十", "từ một đến mười")]),
        ("Bổ ngữ", "dào", "Kết quả đạt được", "được; thấy; tới mức (biểu thị đạt mục đích)", [("买到了", "mua được rồi"), ("找到工作", "tìm được việc"), ("学到很多知识", "học được rất nhiều kiến thức")]),
        ("Tính từ", "dào", "Chu đáo", "chu đáo; trọn vẹn; đến nơi đến chốn", [("考虑很周到", "suy nghĩ rất chu đáo"), ("服务到位", "dịch vụ tận tâm chuẩn mực")]),
    ]),
    # === GROUP 3 (73-108) ===
    "在": (["zài"], [
        ("Động từ", "zài", "Tồn tại & Vị trí", "ở; có mặt; tồn tại; còn sống", [("他在教室里", "anh ấy ở trong lớp học"), ("父母健在", "cha mẹ vẫn còn khỏe mạnh"), ("不在家", "không có ở nhà")]),
        ("Động từ", "zài", "Phụ thuộc", "nằm ở; tùy thuộc vào", [("成功在于坚持", "thành công nằm ở sự kiên trì"), ("事在人为", "mọi việc đều do con người quyết định")]),
        ("Giới từ", "zài", "Nơi chốn & Thời điểm", "tại; ở; vào (thời gian, địa điểm, phạm vi)", [("在北京工作", "làm việc tại Bắc Kinh"), ("在2027年", "vào năm 2027"), ("在工作中", "trong công việc")]),
        ("Phó từ", "zài", "Thể tiếp diễn", "đang (biểu thị hành động đang diễn ra)", [("他在看书", "anh ấy đang đọc sách"), ("外面在下雨", "ngoài trời đang mưa")]),
        ("Động từ", "zài", "Gia nhập & Tham dự", "thuộc về; đang theo học/công tác tại", [("在职", "đang tại chức"), ("在校学生", "sinh viên đang theo học")]),
    ]),
    "有": (["yǒu", "yòu"], [
        ("Động từ", "yǒu", "Sở hữu", "có; sở hữu", [("我有一只猫", "tôi có một con mèo"), ("有钱", "có tiền"), ("有时间", "có thời gian")]),
        ("Động từ", "yǒu", "Tồn tại", "có (tồn tại ở một nơi hoặc thời điểm)", [("桌上有一本书", "trên bàn có một cuốn sách"), ("有人敲门", "có người gõ cửa")]),
        ("Động từ", "yǒu", "Xuất hiện & Đạt mức", "nảy sinh; giàu có; đạt tới mức độ (so sánh)", [("有了进步", "có tiến bộ rồi"), ("他有我这么高", "anh ấy cao bằng tầm tôi"), ("很有趣", "rất thú vị")]),
        ("Đại từ", "yǒu", "Phiếm chỉ", "có người; có cái; một số (trong 有的 / 有些)", [("有人喜欢，有人讨厌", "có người thích, có người ghét"), ("有时候", "có lúc, thỉnh thoảng")]),
        ("Số từ", "yòu", "Văn ngôn (Lẻ)", "lẻ; thêm (dùng giữa số nguyên và số lẻ trong văn cổ)", [("十有八九", "tám chín phần mười, gần như chắc chắn"), ("二十有五", "hai mươi lăm tuổi")]),
    ]),
    "是": (["shì"], [
        ("Động từ", "shì", "Phán đoán & Định nghĩa", "là (nối chủ ngữ và vị ngữ danh từ)", [("我是越南人", "tôi là người Việt Nam"), ("这是我的手机", "đây là điện thoại của tôi")]),
        ("Động từ", "shì", "Tồn tại & Khắp nơi", "đầy; toàn là", [("满地是落叶", "khắp mặt đất toàn lá rụng"), ("浑身是汗", "khắp người toàn mồ hôi")]),
        ("Động từ", "shì", "Nhượng bộ & Lựa chọn", "tuy là; hoặc là (trong 还是 / 不是…就是…)", [("贵是贵，但质量好", "đắt thì đắt thật, nhưng chất lượng tốt"), ("你喝茶还是咖啡？", "bạn uống trà hay cà phê?")]),
        ("Phó từ", "shì", "Nhấn mạnh & Đồng ý", "đúng là; vâng; nhấn mạnh (trong 是…的)", [("是的，我同意", "vâng, tôi đồng ý"), ("他确实很努力", "anh ấy quả thật rất chăm chỉ")]),
        ("Tính từ", "shì", "Đúng sai (Văn viết)", "đúng; phải (đối lập với 非)", [("是非", "đúng sai, thị phi"), ("实事求是", "thực sự cầu thị")]),
    ]),
    "成": (["chéng"], [
        ("Động từ", "chéng", "Hoàn thành", "xong; thành công; đạt được", [("大功告成", "đại công cáo thành"), ("这事成了", "chuyện này xong xuôi rồi"), ("完成", "hoàn thành")]),
        ("Động từ", "chéng", "Biến hóa", "trở thành; biến thành; tạo thành", [("变成现实", "biến thành hiện thực"), ("冰化成水", "băng tan thành nước"), ("成为", "trở thành")]),
        ("Tính từ", "chéng", "Chín muồi & Sẵn có", "trưởng thành; có sẵn; đồng ý (khẩu ngữ)", [("成熟", "chín chắn"), ("成品", "thành phẩm"), ("成，就这么办", "được, cứ làm thế đi")]),
        ("Danh từ", "chéng", "Tỷ lệ phần mười", "một phần mười (10%)", [("九成新", "mới 90%"), ("收成增了两成", "sản lượng tăng 20%")]),
        ("Bổ ngữ", "chéng", "Kết quả biến đổi", "thành (dịch thành, cắt thành, đổi thành)", [("翻译成越南语", "dịch sang tiếng Việt"), ("切成小块", "cắt thành miếng nhỏ")]),
    ]),
    "定": (["dìng"], [
        ("Tính từ", "dìng", "Trạng thái ổn định", "ổn định; bình tĩnh; cố định; không đổi", [("稳定", "ổn định"), ("镇定", "bình tĩnh"), ("固定", "cố định")]),
        ("Động từ", "dìng", "Quyết định & Lập ước", "quyết định; định ra; lập (kế hoạch, quy tắc)", [("决定", "quyết định"), ("制定计划", "lập kế hoạch"), ("定规矩", "đặt ra quy tắc")]),
        ("Động từ", "dìng", "Đặt trước", "đặt trước (vé, phòng, bàn — hay dùng chung với 订)", [("定机票", "đặt vé máy bay"), ("定酒店", "đặt khách sạn"), ("定婚", "đính hôn")]),
        ("Phó từ", "dìng", "Chắc chắn", "nhất định; chắc chắn", [("一定成功", "nhất định thành công"), ("定能做到", "chắc chắn làm được")]),
        ("Động từ", "dìng", "Làm yên & Đọng lại", "trấn an; định hình; ngưng đọng", [("定神", "định thần lại"), ("定型", "định hình")]),
    ]),
    "落": (["luò", "là", "lào"], [
        ("Động từ", "luò", "Chuyển động xuống", "rơi; rụng; lặn (mặt trời); hạ cánh", [("落叶", "lá rụng"), ("太阳落山", "mặt trời lặn xuống núi"), ("降落", "hạ cánh")]),
        ("Động từ", "luò", "Suy giảm & Tụt hậu", "giảm xuống; tụt lại phía sau; sa sút", [("落后", "lạc hậu, tụt hậu"), ("物价回落", "giá cả giảm xuống"), ("衰落", "suy tàn")]),
        ("Động từ", "luò", "Thuộc về & Ghi chép", "rơi vào tay ai; hạ (bút); dừng lại", [("落入陷阱", "rơi vào cái bẫy"), ("落笔", "hạ bút"), ("落实", "triển khai cụ thể")]),
        ("Danh từ", "luò", "Nơi ở", "thôn xóm; khu dân cư; chỗ dừng chân", [("村落", "thôn xóm"), ("部落", "bộ lạc"), ("下落", "tung tích")]),
        ("Động từ", "là", "Bỏ sót & Quên", "bỏ quên; bỏ sót; bị tụt lại phía sau", [("把钥匙落家里了", "để quên chìa khóa ở nhà rồi"), ("漏落", "bỏ sót"), ("落下一大截", "bị bỏ lại một đoạn xa")]),
        ("Động từ", "lào", "Khẩu ngữ (Đậu xuống / Mắc phải)", "đậu xuống; hạ xuống; rơi vào cảnh", [("落枕", "vẹo cổ do ngủ sai tư thế"), ("落不是", "chịu tiếng oan/bị trách"), ("鸟儿落树上了", "chim đậu lên cây rồi")]),
    ]),
    "合": (["hé", "gě"], [
        ("Động từ", "hé", "Đóng kín", "khép lại; nhắm (mắt); ngậm (miệng); gập (sách)", [("合上书", "gập sách lại"), ("合眼", "chợp mắt"), ("笑得合不拢嘴", "cười không ngậm được miệng")]),
        ("Động từ", "hé", "Gộp chung & Hợp tác", "hợp nhất; cộng lại; hợp tác cùng làm", [("合作", "hợp tác"), ("合并", "sáp nhập"), ("合影", "chụp ảnh chung")]),
        ("Động từ", "hé", "Phù hợp", "hợp với; phù hợp; đúng quy chuẩn", [("合适", "thích hợp"), ("合胃口", "hợp khẩu vị"), ("合法", "hợp pháp")]),
        ("Động từ", "hé", "Quy đổi & Tính ra", "tính ra; quy đổi thành (tiền, số lượng)", [("一共合多少钱？", "tổng cộng tính ra bao nhiêu tiền?"), ("一米合三尺", "một mét bằng ba thước")]),
        ("Tính từ", "hé", "Toàn thể", "cả; toàn bộ (gia đình, nhà)", [("合家欢乐", "cả nhà vui vẻ hạnh phúc"), ("合唱", "hợp xướng")]),
        ("Danh từ", "gě", "Đơn vị đo cổ", "cáp (đơn vị đong bằng 1/10 thăng)", [("一合米", "một cáp gạo")]),
    ]),
    "化": (["huà", "huā"], [
        ("Động từ", "huà", "Biến đổi", "biến hóa; thay đổi; chuyển thành", [("变化", "thay đổi"), ("转化", "chuyển hóa"), ("化敌为友", "biến thù thành bạn")]),
        ("Động từ", "huà", "Tan chảy", "tan; chảy (băng, tuyết, đường); tiêu hóa", [("雪化了", "tuyết tan rồi"), ("消化", "tiêu hóa"), ("融化", "tan chảy")]),
        ("Động từ", "huà", "Hóa giải & Giáo hóa", "xóa bỏ; hóa giải; cảm hóa; trang điểm", [("化解矛盾", "hóa giải mâu thuẫn"), ("化妆", "trang điểm"), ("文化", "văn hóa")]),
        ("Hậu tố", "huà", "Hậu tố (-hóa)", "biến thành tính chất/trạng thái nào đó", [("现代化", "hiện đại hóa"), ("数字化", "số hóa"), ("自动化", "tự động hóa")]),
        ("Danh từ", "huà", "Khoa học", "hóa học (viết tắt)", [("理化", "Lý - Hóa"), ("化工", "công nghiệp hóa chất")]),
        ("Động từ", "huā", "Khẩu ngữ (Chi tiêu)", "tiêu tiền (trong 叫化子 — ăn mày)", [("叫化子", "người ăn mày")]),
    ]),
    "机": (["jī"], [
        ("Danh từ", "jī", "Thiết bị & Công nghệ", "máy móc; thiết bị; máy bay; điện thoại", [("手机", "điện thoại di động"), ("飞机", "máy bay"), ("计算机", "máy tính")]),
        ("Danh từ", "jī", "Thời cơ", "cơ hội; thời cơ; bước ngoặt", [("机会", "cơ hội"), ("时机", "thời cơ"), ("危机", "khủng hoảng")]),
        ("Danh từ", "jī", "Mưu lược & Bí mật", "cơ mật; mưu kế; sự sống", [("机密", "tuyệt mật"), ("心机", "tâm cơ, mưu tính"), ("生机", "sức sống")]),
        ("Tính từ", "jī", "Linh hoạt", "nhanh nhạy; linh hoạt; cơ động", [("机灵", "lanh lợi"), ("随机应变", "tùy cơ ứng biến"), ("机动", "cơ động")]),
        ("Danh từ", "jī", "Cấu tạo & Nguyên lý", "cơ chế; cơ cấu", [("机制", "cơ chế"), ("有机食品", "thực phẩm hữu cơ")]),
    ]),
    "空": (["kōng", "kòng"], [
        ("Tính từ", "kōng", "Trống rỗng", "trống không; rỗng; không có gì bên trong", [("空房间", "phòng trống"), ("空手而来", "đến tay không"), ("空气", "không khí")]),
        ("Danh từ", "kōng", "Không gian", "bầu trời; không trung; vũ trụ", [("天空", "bầu trời"), ("航空", "hàng không"), ("太空", "vũ trụ")]),
        ("Phó từ", "kōng", "Vô ích", "uổng công; suông; không kết quả", [("空欢喜一场", "mừng hụt một phen"), ("空谈", "nói suông"), ("空想", "mơ tưởng hão huyền")]),
        ("Danh từ", "kòng", "Thời gian & Chỗ trống", "thời gian rảnh; chỗ trống; kẽ hở", [("有空吗？", "bạn có rảnh không?"), ("空格", "ô trống"), ("抽空", "tranh thủ lúc rảnh")]),
        ("Động từ", "kòng", "Chừa lại", "để trống; chừa chỗ ra", [("空出两行", "chừa trống hai dòng"), ("这里空着", "chỗ này đang để trống")]),
    ]),
    "明": (["míng"], [
        ("Tính từ", "míng", "Ánh sáng", "sáng; sáng sủa; rực rỡ", [("明亮", "sáng sủa"), ("光明", "quang minh, tươi sáng"), ("天明了", "trời sáng rồi")]),
        ("Tính từ", "míng", "Rõ ràng & Công khai", "rõ ràng; minh bạch; công khai", [("明白", "hiểu rõ"), ("明确", "rõ ràng, dứt khoát"), ("明说", "nói thẳng ra")]),
        ("Tính từ", "míng", "Trí tuệ & Thị lực", "sáng suốt; thông minh; tinh tường", [("聪明", "thông minh"), ("明智", "sáng suốt"), ("眼明手快", "nhanh mắt lẹ tay")]),
        ("Tính từ", "míng", "Thời gian kế tiếp", "sau; kế tiếp (ngày mai, năm sau)", [("明天", "ngày mai"), ("明年", "năm sau"), ("明晚", "tối mai")]),
        ("Danh từ", "míng", "Lịch sử", "triều Minh (Trung Quốc, 1368–1644)", [("明朝", "nhà Minh"), ("明清家具", "đồ gỗ thời Minh - Thanh")]),
    ]),
    "平": (["píng"], [
        ("Tính từ", "píng", "Bề mặt & Địa hình", "bằng phẳng; ngang bằng", [("路面很平", "mặt đường rất phẳng"), ("平原", "đồng bằng"), ("水平", "trình độ / mặt phẳng ngang")]),
        ("Tính từ", "píng", "Công bằng & Tỷ số", "bình đẳng; công bằng; ngang tài (hòa)", [("公平", "công bằng"), ("平等", "bình đẳng"), ("打平了", "hòa tỷ số rồi")]),
        ("Tính từ", "píng", "Bình yên & Bình thường", "bình tĩnh; yên ổn; bình thường; thường ngày", [("平静", "bình tĩnh, yên ả"), ("平安", "bình an"), ("平时", "ngày thường")]),
        ("Động từ", "píng", "San bằng & Dẹp yên", "san phẳng; dẹp yên; bình ổn", [("平息风波", "dẹp yên sóng gió"), ("平反", "minh oan")]),
        ("Danh từ", "píng", "Ngữ âm học", "thanh bằng (thanh 1 và thanh 2)", [("平声", "thanh bằng"), ("平仄", "bằng trắc")]),
    ]),
    "正": (["zhèng", "zhēng"], [
        ("Tính từ", "zhèng", "Hình học & Vị trí", "thẳng; ngay ngắn; chính giữa; mặt phải", [("站正", "đứng ngay ngắn"), ("正面", "mặt chính diện"), ("正中央", "ngay chính giữa")]),
        ("Tính từ", "zhèng", "Đạo đức & Quy chuẩn", "chính trực; chính thức; đúng đắn; chuẩn mực", [("正直", "chính trực"), ("正式", "chính thức"), ("正确", "chính xác")]),
        ("Tính từ", "zhèng", "Hương vị & Màu sắc", "nguyên bản; thuần túy; đúng vị", [("味道很正", "mùi vị rất chuẩn"), ("正红", "màu đỏ thuần")]),
        ("Tính từ", "zhèng", "Toán học & Điện học", "dương (lớn hơn 0, cực dương)", [("正数", "số dương"), ("正极", "cực dương"), ("正能量", "năng lượng tích cực")]),
        ("Phó từ", "zhèng", "Thời điểm & Trạng thái", "đúng lúc; đang; vừa vặn", [("我正在吃饭", "tôi đang ăn cơm"), ("正好", "vừa đúng lúc"), ("正是如此", "đúng là như vậy")]),
        ("Động từ", "zhèng", "Chỉnh sửa", "sửa cho thẳng; chấn chỉnh", [("纠正", "chỉnh sửa lỗi sai"), ("正一正领子", "chỉnh lại cổ áo")]),
        ("Danh từ", "zhēng", "Lịch âm", "tháng Giêng (tháng 1 âm lịch)", [("正月", "tháng Giêng"), ("正月十五", "Rằm tháng Giêng")]),
    ]),
    "实": (["shí"], [
        ("Tính từ", "shí", "Cấu trúc vật lý", "đặc; chắc; đầy đặn (trái với 虚/空)", [("实心木", "gỗ nguyên khối đặc"), ("结实", "chắc chắn, khỏe mạnh"), ("充实", "phong phú, đầy đủ")]),
        ("Tính từ", "shí", "Tính chân thực", "thật; thực tế; chân thật; thật thà", [("事实", "sự thật"), ("老实", "thật thà"), ("实用", "thiết thực")]),
        ("Phó từ", "shí", "Xác nhận", "thật sự; quả thực", [("实在太累了", "thật sự mệt quá rồi"), ("实话实说", "nói thật lòng")]),
        ("Danh từ", "shí", "Thực vật", "quả; trái; hạt (cây trồng)", [("果实", "trái cây, thành quả"), ("开花结果/结实", "kết trái")]),
        ("Động từ", "shí", "Triển khai", "thực hiện; làm đầy; chứng thực", [("实现", "thực hiện"), ("实施", "thi hành"), ("核实", "xác minh")]),
    ]),
    "死": (["sǐ"], [
        ("Động từ", "sǐ", "Sinh học", "chết; qua đời; héo úa; tắt ngấm", [("花死了", "hoa chết rồi"), ("生死", "sống chết"), ("死机", "treo máy")]),
        ("Tính từ", "sǐ", "Cứng nhắc & Không lối thoát", "cứng nhắc; bảo thủ; cố định; bế tắc", [("死板", "cứng nhắc, máy móc"), ("死胡同", "ngõ cụt"), ("死水", "nước tù đọng")]),
        ("Phó từ", "sǐ", "Quyết tâm & Cố chấp", "sống chết; quyết tâm đến cùng; ngoan cố", [("死记硬背", "học vẹt máy móc"), ("死守", "tử thủ"), ("死不承认", "nhất quyết không nhận")]),
        ("Bổ ngữ", "sǐ", "Cực độ (Khẩu ngữ)", "chết đi được; cực kỳ (biểu thị mức độ tột cùng)", [("累死了", "mệt chết đi được"), ("高兴死了", "vui muốn chết"), ("气死了", "tức điên lên được")]),
        ("Tính từ", "sǐ", "Đối địch", "không đội trời chung; kiên quyết", [("死对头", "kẻ thù không đội trời chung"), ("死党", "bạn thân chí cốt")]),
    ]),
    "活": (["huó"], [
        ("Động từ", "huó", "Sự sống", "sống; sinh tồn; cứu sống", [("活着", "đang sống"), ("生活", "cuộc sống"), ("活到老学到老", "sống đến già học đến già")]),
        ("Tính từ", "huó", "Linh hoạt & Sinh động", "sống động; linh hoạt; lưu động; không cố định", [("活泼", "hoạt bát"), ("灵活", "linh hoạt"), ("活水", "nước chảy lưu thông")]),
        ("Danh từ", "huó", "Lao động (Khẩu ngữ)", "công việc; việc chân tay; sản phẩm làm ra", [("干活", "làm việc, lao động"), ("细活", "việc đòi hỏi tỉ mỉ"), ("绝活", "tuyệt kỹ nghề nghiệp")]),
        ("Phó từ", "huó", "Nhấn mạnh giống hệt", "y hệt; giống hệt; thật sự", [("活像他爸爸", "giống hệt bố anh ấy"), ("活受罪", "thật là chịu khổ")]),
        ("Tính từ", "huó", "Vẫn đang hoạt động", "đang hoạt động (núi lửa, tài khoản)", [("活火山", "núi lửa đang hoạt động"), ("活期存款", "tiền gửi không kỳ hạn")]),
    ]),
    "新": (["xīn"], [
        ("Tính từ", "xīn", "Trạng thái ban đầu", "mới; chưa dùng qua; mới mẻ", [("新衣服", "quần áo mới"), ("新手机", "điện thoại mới"), ("创新", "đổi mới sáng tạo")]),
        ("Tính từ", "xīn", "Tươi ngon", "tươi (thực phẩm, không khí)", [("新鲜蔬菜", "rau củ tươi"), ("清新空气", "không khí trong lành")]),
        ("Tính từ", "xīn", "Hôn nhân", "mới cưới (cô dâu, chú rể)", [("新郎", "chú rể"), ("新娘", "cô dâu"), ("新婚", "tân hôn")]),
        ("Phó từ", "xīn", "Thời gian gần đây", "mới vừa; mới đây", [("新买的", "mới mua"), ("新来的同事", "đồng nghiệp mới đến")]),
        ("Danh từ", "xīn", "Tin tức & Cái mới", "tin mới; điều mới mẻ", [("新闻", "tin tức"), ("推陈出新", "bỏ cũ đón mới")]),
    ]),
    "旧": (["jiù"], [
        ("Tính từ", "jiù", "Thời gian & Sử dụng", "cũ; đã qua sử dụng; cũ kỹ", [("旧书", "sách cũ"), ("旧衣服", "quần áo cũ"), ("破旧", "cũ nát")]),
        ("Tính từ", "jiù", "Quá khứ", "xưa; trước đây; thuộc thời đại trước", [("旧社会", "xã hội cũ"), ("怀旧", "hoài cổ"), ("叙旧", "ôn lại chuyện xưa")]),
        ("Danh từ", "jiù", "Quan hệ xưa", "người quen cũ; bạn cũ", [("故旧", "bạn bè cố tri"), ("喜新厌旧", "có mới nới cũ")]),
        ("Phó từ", "jiù", "Trạng thái không đổi", "như cũ; vẫn như xưa (trong 依旧 / 照旧)", [("依旧", "vẫn như cũ"), ("照旧办理", "cứ làm theo lệ cũ")]),
        ("Tính từ", "jiù", "Y học & Vết tích", "cũ; tái phát (bệnh cũ, vết thương cũ)", [("旧伤", "vết thương cũ"), ("旧病复发", "bệnh cũ tái phát")]),
    ]),
    "高": (["gāo"], [
        ("Tính từ", "gāo", "Chiều cao", "cao (từ dưới lên trên, vóc dáng, địa hình)", [("高山", "núi cao"), ("个子很高", "vóc dáng rất cao"), ("高楼", "tòa nhà cao tầng")]),
        ("Tính từ", "gāo", "Mức độ & Trình độ", "cao; vượt trội (trình độ, giá cả, nhiệt độ, chất lượng)", [("高水平", "trình độ cao"), ("高烧", "sốt cao"), ("物价高", "giá cả đắt đỏ")]),
        ("Tính từ", "gāo", "Âm thanh", "cao; vang; lớn (tần số âm thanh)", [("高音", "âm cao"), ("高声朗读", "đọc to vang")]),
        ("Tính từ", "gāo", "Cấp bậc & Kính trọng", "cao cấp; kính trọng (kính ngữ)", [("高级", "cao cấp"), ("高见", "ý kiến cao minh"), ("高寿", "thượng thọ")]),
        ("Danh từ", "gāo", "Hình học & Họ người", "chiều cao; họ Cao", [("身高", "chiều cao cơ thể"), ("高先生", "ông Cao")]),
    ]),
    "低": (["dī"], [
        ("Tính từ", "dī", "Chiều cao", "thấp (gần mặt đất)", [("低矮", "thấp bé"), ("低空飞行", "bay tầm thấp")]),
        ("Tính từ", "dī", "Mức độ & Giá cả", "thấp; rẻ; kém (mức độ, nhiệt độ, trình độ)", [("低价", "giá thấp"), ("低温", "nhiệt độ thấp"), ("效率低", "hiệu suất thấp")]),
        ("Tính từ", "dī", "Âm thanh & Tâm trạng", "nhỏ; trầm; sa sút (tinh thần)", [("低声说话", "nói nhỏ nhẹ"), ("情绪低落", "tinh thần sa sút"), ("低音", "âm trầm")]),
        ("Động từ", "dī", "Cử chỉ", "cúi (đầu) xuống", [("低头看手机", "cúi đầu xem điện thoại"), ("低头认错", "cúi đầu nhận lỗi")]),
        ("Tính từ", "dī", "Cấp bậc", "sơ cấp; thấp kém; khiêm tốn", [("低级", "cấp thấp"), ("低调", "khiêm tốn, không phô trương")]),
    ]),
    "快": (["kuài"], [
        ("Tính từ", "kuài", "Tốc độ", "nhanh; mau lẹ", [("跑得很快", "chạy rất nhanh"), ("高铁很快", "tàu cao tốc rất nhanh"), ("快递", "chuyển phát nhanh")]),
        ("Phó từ", "kuài", "Thời gian sắp tới", "sắp; gần (thường đi với 要…了)", [("快下雨了", "trời sắp mưa rồi"), ("快到了", "sắp đến nơi rồi"), ("快点儿！", "nhanh lên nào!")]),
        ("Tính từ", "kuài", "Độ sắc bén", "sắc; bén (dao, kéo)", [("这把刀很快", "con dao này rất sắc"), ("快刀斩乱麻", "dao sắc chặt dây rối")]),
        ("Tính từ", "kuài", "Cảm xúc & Tính cách", "vui vẻ; sảng khoái; thẳng thắn", [("快乐", "vui vẻ"), ("痛快", "sảng khoái, thỏa thích"), ("心直口快", "ruột để ngoài da, thẳng tính")]),
        ("Tính từ", "kuài", "Phản ứng trí tuệ", "nhạy bén; lanh lợi", [("反应很快", "phản ứng rất nhanh"), ("眼疾手快", "nhanh mắt nhanh tay")]),
    ]),
    "慢": (["màn"], [
        ("Tính từ", "màn", "Tốc độ", "chậm; chậm chạp (trái với 快)", [("走得很慢", "đi rất chậm"), ("网速慢", "mạng chậm"), ("慢跑", "chạy bộ chậm")]),
        ("Động từ", "màn", "Trì hoãn", "khoan đã; chậm lại; đừng vội", [("且慢", "khoan đã"), ("慢走", "đi thong thả nhé (lời tiễn khách)")]),
        ("Tính từ", "màn", "Tính cách & Thái độ", "từ tốn; lạnh nhạt; kiêu ngạo", [("傲慢", "kiêu ngạo"), ("怠慢", "tiếp đãi sơ sài, lạnh nhạt"), ("慢性子", "tính cách chậm rãi")]),
        ("Tính từ", "màn", "Y học", "mạn tính (kéo dài, tiến triển chậm)", [("慢性病", "bệnh mạn tính"), ("慢热", "chậm bắt nhịp, lâu mới thân")]),
        ("Phó từ", "màn", "Ngữ khí nhẹ", "từ từ; thong thả", [("慢慢来", "cứ từ từ thôi"), ("慢慢吃", "ăn từ từ kẻo nghẹn")]),
    ]),
    "深": (["shēn"], [
        ("Tính từ", "shēn", "Không gian", "sâu; sâu thẳm (nước, hố, hang)", [("水很深", "nước rất sâu"), ("深海", "biển sâu"), ("深山", "núi sâu")]),
        ("Tính từ", "shēn", "Mức độ & Tư duy", "sâu sắc; thâm thúy; khó hiểu", [("印象很深", "ấn tượng rất sâu sắc"), ("深刻", "sâu sắc"), ("深奥", "thâm sâu, khó hiểu")]),
        ("Tính từ", "shēn", "Tình cảm", "sâu đậm; gắn bó mật thiết", [("感情很深", "tình cảm rất sâu đậm"), ("深情", "thâm tình"), ("深交", "bạn thâm giao")]),
        ("Tính từ", "shēn", "Màu sắc", "đậm; sẫm (màu)", [("深蓝色", "màu xanh lam đậm"), ("深红", "đỏ thẫm")]),
        ("Tính từ", "shēn", "Thời gian", "khuya; muộn; cuối mùa", [("深夜", "đêm khuya"), ("深秋", "cuối thu"), ("夜深了", "đêm đã khuya rồi")]),
    ]),
    "浅": (["qiǎn"], [
        ("Tính từ", "qiǎn", "Không gian", "nông; cạn (nước, hố)", [("河水很浅", "nước sông rất nông"), ("浅滩", "bãi cạn")]),
        ("Tính từ", "qiǎn", "Tư duy & Nội dung", "nông cạn; dễ hiểu; sơ sài", [("浅显易懂", "đơn giản dễ hiểu"), ("肤浅", "nông cạn, hời hợt"), ("浅谈", "bàn sơ lược")]),
        ("Tính từ", "qiǎn", "Màu sắc", "nhạt; sáng (màu)", [("浅绿色", "màu xanh lá nhạt"), ("浅灰", "xám nhạt")]),
        ("Tính từ", "qiǎn", "Tình cảm & Thời gian", "chưa sâu; mới quen; ngắn ngủi", [("交情尚浅", "giao tình chưa sâu"), ("认识时间浅", "quen biết chưa lâu")]),
        ("Động từ", "qiǎn", "Độ đậm nhạt", "nhạt bớt; giảm độ sâu", [("由浅入深", "đi từ dễ đến khó, từ nông đến sâu")]),
    ]),
    "厚": (["hòu"], [
        ("Tính từ", "hòu", "Kích thước", "dày (sách, áo, tường, tuyết)", [("厚衣服", "quần áo dày"), ("这本书很厚", "cuốn sách này rất dày"), ("厚雪", "tuyết dày")]),
        ("Tính từ", "hòu", "Tình cảm & Phẩm chất", "sâu đậm; đôn hậu; trung hậu; hào phóng", [("厚道", "đôn hậu, tử tế"), ("深情厚谊", "tình nghĩa sâu nặng"), ("厚礼", "quà tặng hậu hĩnh")]),
        ("Tính từ", "hòu", "Lợi nhuận & Hương vị", "lớn (lợi nhuận); đậm đà (hương vị)", [("利润丰厚", "lợi nhuận dồi dào"), ("醇厚", "đậm đà, êm dịu (rượu, trà)")]),
        ("Tính từ", "hòu", "Tâm lý (Khẩu ngữ)", "mặt dày; không biết xấu hổ", [("脸皮厚", "mặt dày"), ("厚颜无耻", "mặt dày vô sỉ")]),
        ("Động từ", "hòu", "Đối xử", "coi trọng; ưu ái", [("厚爱", "yêu mến sâu sắc"), ("厚此薄彼", "trọng người này khinh người kia")]),
    ]),
    "薄": (["báo", "bó", "bò"], [
        ("Tính từ", "báo", "Kích thước (Khẩu ngữ)", "mỏng (giấy, áo, bánh)", [("薄纸", "giấy mỏng"), ("穿得太薄", "mặc mỏng quá"), ("薄饼", "bánh kếp mỏng")]),
        ("Tính từ", "báo", "Hương vị & Đất đai", "nhạt (trà, rượu); bạc màu (đất)", [("酒味很薄", "vị rượu rất nhạt"), ("薄地", "đất bạc màu")]),
        ("Tính từ", "bó", "Văn viết (Ít ỏi & Bạc bẽo)", "ít ỏi; yếu ớt; lạnh nhạt; bạc tình", [("薄弱", "mỏng manh, yếu kém"), ("刻薄", "cay nghiệt"), ("微薄", "ít ỏi")]),
        ("Động từ", "bó", "Thái độ & Tiếp cận", "coi nhẹ; khinh thường; áp sát", [("鄙薄", "khinh thường"), ("日薄西山", "mặt trời gác núi tây")]),
        ("Danh từ", "bò", "Thực vật", "bạc hà (trong 薄荷)", [("薄荷", "cây bạc hà"), ("薄荷糖", "kẹo bạc hà")]),
    ]),
    "紧": (["jǐn"], [
        ("Tính từ", "jǐn", "Vật lý", "chặt; căng; bó sát (quần áo, dây)", [("系紧鞋带", "buộc chặt dây giày"), ("裤子太紧了", "quần chật quá"), ("抓紧", "nắm chặt")]),
        ("Tính từ", "jǐn", "Thời gian & Tình hình", "gấp; khẩn cấp; căng thẳng", [("时间很紧", "thời gian rất gấp"), ("紧急", "khẩn cấp"), ("紧张", "căng thẳng, hồi hộp")]),
        ("Tính từ", "jǐn", "Kinh tế", "eo hẹp; thiếu thốn (tiền bạc, nguồn hàng)", [("手头很紧", "túi tiền đang eo hẹp"), ("货源紧张", "nguồn hàng khan hiếm")]),
        ("Tính từ", "jǐn", "Cường độ & Khoảng cách", "dày đặc; sát nhau; dồn dập (mưa, tiếng súng)", [("雨下得很紧", "mưa rơi rất dày và nặng hạt"), ("紧挨着", "sát cạnh nhau")]),
        ("Tính từ", "jǐn", "Tầm quan trọng", "quan trọng; hệ trọng (trong 要紧)", [("不要紧", "không sao đâu"), ("最紧要的事", "việc cấp thiết nhất")]),
    ]),
    "松": (["sōng"], [
        ("Tính từ", "sōng", "Vật lý", "lỏng; rộng; xốp; mềm tơi", [("螺丝松了", "ốc vít bị lỏng rồi"), ("土很松软", "đất rất tơi xốp"), ("宽松", "rộng rãi thoải mái")]),
        ("Tính từ", "sōng", "Tâm lý & Quản lý", "thoải mái; thư giãn; nới lỏng", [("放松", "thư giãn"), ("轻松", "nhẹ nhàng, thoải mái"), ("松一口气", "thở phào nhẹ nhõm")]),
        ("Động từ", "sōng", "Hành động buông", "buông ra; nới lỏng; nhả ra", [("松手", "buông tay"), ("松绑", "cởi trói"), ("松口", "nhượng bộ, dịu giọng")]),
        ("Danh từ", "sōng", "Thực vật", "cây thông; tùng", [("松树", "cây thông"), ("松鼠", "con sóc"), ("松子", "hạt thông")]),
        ("Danh từ", "sōng", "Ẩm thực", "ruốc; chà bông (thịt sấy bông tơi)", [("肉松", "ruốc thịt, chà bông"), ("肉松面包", "bánh mì chà bông")]),
    ]),
    "干": (["gān", "gàn"], [
        ("Tính từ", "gān", "Độ ẩm", "khô; khô ráo; cạn kiệt", [("衣服干了", "quần áo khô rồi"), ("干燥", "khô hanh"), ("干杯", "cạn ly")]),
        ("Tính từ", "gān", "Thực phẩm & Quan hệ", "sấy khô; không có nước; nuôi (con nuôi, bố nuôi)", [("牛肉干", "thịt bò khô"), ("饼干", "bánh quy"), ("干妈", "mẹ nuôi")]),
        ("Phó từ", "gān", "Vô ích", "suông; trơ mắt; không công", [("干着急", "sốt ruột suông"), ("干瞪眼", "trơ mắt nhìn mà không làm gì được")]),
        ("Động từ", "gàn", "Lao động & Hành động", "làm; làm việc; chiến đấu (khẩu ngữ mạnh)", [("干活", "làm việc"), ("干什么？", "làm gì đấy?"), ("加油干", "cố gắng làm nhé")]),
        ("Danh từ", "gàn", "Cấu trúc & Năng lực", "thân (cây); phần chính; cán bộ nòng cốt; tài năng", [("树干", "thân cây"), ("骨干", "nòng cốt"), ("能干", "tài giỏi, tháo vát")]),
        ("Danh từ", "gān", "Lịch pháp & Vũ khí cổ", "Thiên Can (10 can); cái khiên; liên quan", [("天干地支", "Thiên Can Địa Chi"), ("干涉", "can thiệp"), ("不相干", "không liên quan")]),
    ]),
    "湿": (["shī"], [
        ("Tính từ", "shī", "Độ ẩm", "ướt; ẩm ướt; dính nước", [("衣服湿了", "quần áo bị ướt rồi"), ("潮湿", "ẩm ướt"), ("湿巾", "khăn ướt")]),
        ("Động từ", "shī", "Làm ướt", "làm ướt đẫm; thấm ướt", [("泪水打湿了眼眶", "nước mắt làm nhòe khóe mắt"), ("淋湿", "bị mưa làm ướt")]),
        ("Danh từ", "shī", "Đông y", "thấp khí; chứng ẩm thấp trong cơ thể", [("湿气重", "nhiều thấp khí trong người"), ("祛湿", "trừ thấp (Đông y)")]),
        ("Danh từ", "shī", "Sinh thái", "vùng đất ngập nước", [("湿地公园", "công viên đất ngập nước")]),
        ("Tính từ", "shī", "Trạng thái thời tiết", "nồm ẩm; mưa ẩm", [("湿冷", "lạnh ẩm"), ("湿热", "nóng ẩm")]),
    ]),
    "冷": (["lěng"], [
        ("Tính từ", "lěng", "Nhiệt độ", "lạnh; rét; nguội", [("今天很冷", "hôm nay rất lạnh"), ("冷水", "nước lạnh"), ("菜冷了", "thức ăn nguội rồi")]),
        ("Tính từ", "lěng", "Thái độ & Cảm xúc", "lạnh lùng; thờ ơ; bình tĩnh", [("冷淡", "lạnh nhạt"), ("冷静", "bình tĩnh"), ("冷笑", "cười lạnh")]),
        ("Tính từ", "lěng", "Mức độ vắng vẻ", "vắng vẻ; hiu quạnh; ít người quan tâm", [("冷清", "vắng vẻ hiu quạnh"), ("冷门专业", "ngành học ít người chọn"), ("冷场", "bầu không khí gượng gạo im ắng")]),
        ("Tính từ", "lěng", "Bất ngờ & Hài hước", "bất ngờ (từ bóng tối); hài nhạt/thâm thúy", [("冷笑话", "truyện cười nhạt"), ("冷不防", "bất thình lình"), ("放冷箭", "bắn tên lén")]),
        ("Động từ", "lěng", "Làm nguội", "làm lạnh; để nguội; bỏ mặc", [("冷藏", "bảo quản lạnh"), ("冷落", "lạnh nhạt, bỏ rơi")]),
    ]),
    "热": (["rè"], [
        ("Tính từ", "rè", "Nhiệt độ", "nóng; ấm nóng", [("天气很热", "thời tiết rất nóng"), ("热水", "nước nóng"), ("热茶", "trà nóng")]),
        ("Động từ", "rè", "Nấu nướng", "hâm nóng; làm nóng lại", [("热一下饭", "hâm nóng lại cơm"), ("热牛奶", "hâm sữa nóng")]),
        ("Tính từ", "rè", "Tình cảm & Thái độ", "nhiệt tình; nồng nhiệt; tha thiết", [("热情", "nhiệt tình"), ("热爱", "yêu thích nồng nhiệt"), ("热心", "nhiệt tâm, tốt bụng")]),
        ("Tính từ", "rè", "Xu hướng & Sôi động", "hot; thịnh hành; náo nhiệt; đắt khách", [("热门话题", "chủ đề nóng"), ("热闹", "náo nhiệt"), ("热搜", "từ khóa tìm kiếm thịnh hành")]),
        ("Danh từ", "rè", "Vật lý & Y học", "nhiệt lượng; cơn sốt; trào lưu", [("热量", "nhiệt lượng, calo"), ("发高热", "sốt cao"), ("旅游热", "cơn sốt du lịch")]),
    ]),
    "花": (["huā"], [
        ("Danh từ", "huā", "Thực vật", "hoa; bông hoa", [("鲜花", "hoa tươi"), ("玫瑰花", "hoa hồng"), ("开花", "nở hoa")]),
        ("Động từ", "huā", "Chi tiêu", "tiêu (tiền); tốn (thời gian, công sức)", [("花钱", "tiêu tiền"), ("花时间", "tốn thời gian"), ("花费", "chi phí")]),
        ("Tính từ", "huā", "Màu sắc & Thị lực", "sặc sỡ; hoa văn; hoa mắt (mờ mắt)", [("花裙子", "váy hoa"), ("眼睛看花了", "nhìn đến hoa cả mắt"), ("花白头发", "tóc muối tiêu")]),
        ("Danh từ", "huā", "Hình dạng giống hoa", "bông (tuyết); tia (lửa); pháo hoa; bọt sóng", [("雪花", "bông tuyết"), ("烟花", "pháo hoa"), ("浪花", "bọt sóng")]),
        ("Tính từ", "huā", "Tính cách & Lời nói", "hoa mỹ giả dối; trăng hoa; nhiều chiêu trò", [("花言巧语", "lời ngon tiếng ngọt"), ("花心", "đào hoa, lăng nhăng"), ("花样", "kiểu dáng / chiêu trò")]),
        ("Danh từ", "huā", "Tinh túy & Y học", "tinh hoa; cây bông; bệnh đậu mùa", [("棉花", "bông vải"), ("天花", "bệnh đậu mùa"), ("校花", "hoa khôi trường")]),
    ]),
    "水": (["shuǐ"], [
        ("Danh từ", "shuǐ", "Vật chất tự nhiên", "nước (H2O)", [("喝水", "uống nước"), ("矿泉水", "nước khoáng"), ("自来水", "nước máy")]),
        ("Danh từ", "shuǐ", "Địa lý", "sông; hồ; biển; vùng nước", [("山水", "non nước"), ("洪水", "lũ lụt"), ("水路", "đường thủy")]),
        ("Danh từ", "shuǐ", "Chất lỏng & Đồ uống", "chất lỏng; nước ép; nước hoa; mực", [("香水", "nước hoa"), ("墨水", "mực viết"), ("果汁/水果", "trái cây")]),
        ("Danh từ", "shuǐ", "Mức độ & Kinh tế", "trình độ; thu nhập thêm; phần trăm hoa hồng", [("水平", "trình độ"), ("薪水", "tiền lương"), ("抽水", "thu hoa hồng")]),
        ("Tính từ", "shuǐ", "Khẩu ngữ (Chất lượng kém)", "nhạt nhẽo; kém chất lượng; làm qua loa cho có", [("这篇文章太水了", "bài viết này nhạt/kém chất lượng quá"), ("水军", "đội ngũ seeding bình luận ảo")]),
    ]),
    "火": (["huǒ"], [
        ("Danh từ", "huǒ", "Vật lý & Tự nhiên", "lửa; ngọn lửa; hỏa hoạn", [("生火", "nhóm lửa"), ("火灾", "hỏa hoạn"), ("火车", "tàu hỏa")]),
        ("Danh từ", "huǒ", "Cảm xúc & Đông y", "cơn giận; nóng trong người (nội nhiệt)", [("发火", "nổi giận"), ("上火", "nóng trong người"), ("火气大", "tính nóng nảy")]),
        ("Tính từ", "huǒ", "Xu hướng & Sôi động", "rất hot; nổi tiếng rần rần; đông khách", [("这首歌很火", "bài hát này cực kỳ nổi tiếng"), ("生意红火", "buôn bán phát đạt")]),
        ("Tính từ", "huǒ", "Màu sắc & Khẩn cấp", "đỏ rực như lửa; gấp gáp", [("火红", "đỏ rực"), ("火速赶到", "chạy đến thần tốc")]),
        ("Danh từ", "huǒ", "Quân sự & Sinh hoạt", "hỏa lực; đạn dược; bếp ăn (đồng đội)", [("火力", "hỏa lực"), ("伙食/火头军", "bếp núc"), ("停火", "ngừng bắn")]),
    ]),
    "风": (["fēng"], [
        ("Danh từ", "fēng", "Thời tiết", "gió; luồng không khí di chuyển", [("刮风", "nổi gió"), ("大风", "gió lớn"), ("微风", "gió nhẹ")]),
        ("Danh từ", "fēng", "Phong cách & Tập quán", "phong cách; phong tục; trào lưu xã hội", [("风格", "phong cách"), ("风俗", "phong tục"), ("风气", "phong trào, nếp sống")]),
        ("Danh từ", "fēng", "Cảnh đẹp & Tin tức", "phong cảnh; tin đồn; dấu hiệu", [("风景", "phong cảnh"), ("风声", "tin đồn, động tĩnh"), ("走漏风声", "lộ tin tức")]),
        ("Danh từ", "fēng", "Y học & Sinh lý", "trúng gió; phong thấp; bệnh phong", [("中风", "đột quỵ, trúng gió"), ("风湿", "phong thấp"), ("伤风", "cảm gió")]),
        ("Động từ", "fēng", "Phơi & Chế biến", "phơi gió cho khô; hong gió", [("风干", "phơi khô tự nhiên bằng gió"), ("兜风", "đi hóng gió")]),
    ]),
    # === GROUP 4 (109-150) ===
    "天": (["tiān"], [
        ("Danh từ", "tiān", "Thiên nhiên", "bầu trời; không trung", [("蓝天", "bầu trời xanh"), ("天上", "trên trời"), ("天空", "không trung")]),
        ("Danh từ", "tiān", "Thời gian", "ngày (24 giờ); ban ngày", [("今天", "hôm nay"), ("明天", "ngày mai"), ("三天两夜", "ba ngày hai đêm")]),
        ("Danh từ", "tiān", "Thời tiết & Mùa", "thời tiết; mùa trong năm", [("天气", "thời tiết"), ("春天", "mùa xuân"), ("冬天", "mùa đông")]),
        ("Danh từ", "tiān", "Tự nhiên & Tín ngưỡng", "ông trời; tạo hóa; thiên nhiên; bẩm sinh", [("天生", "bẩm sinh"), ("天然", "tự nhiên"), ("天啊！", "trời ơi!")]),
        ("Danh từ", "tiān", "Vũ trụ & Nơi cực cao", "thiên đường; vũ trụ; thế giới", [("天下", "thiên hạ"), ("天堂", "thiên đường"), ("航天", "hàng không vũ trụ")]),
    ]),
    "日": (["rì"], [
        ("Danh từ", "rì", "Thiên văn", "mặt trời", [("日出", "bình minh, mặt trời mọc"), ("日落", "hoàng hôn"), ("日光", "ánh nắng mặt trời")]),
        ("Danh từ", "rì", "Thời gian", "ngày; ban ngày; ngày lễ; thời kỳ", [("日期", "ngày tháng"), ("节日", "ngày lễ"), ("生日", "sinh nhật")]),
        ("Danh từ", "rì", "Cuộc sống", "cuộc sống hằng ngày; tháng ngày", [("日子", "ngày tháng, cuộc sống"), ("日常", "thường nhật, hằng ngày")]),
        ("Phó từ", "rì", "Tốc độ biến đổi", "mỗi ngày một; ngày càng", [("日益增长", "ngày càng tăng trưởng"), ("日新月异", "đổi mới từng ngày")]),
        ("Danh từ", "rì", "Địa lý", "Nhật Bản (viết tắt)", [("日语", "tiếng Nhật"), ("中日关系", "quan hệ Trung - Nhật")]),
    ]),
    "月": (["yuè"], [
        ("Danh từ", "yuè", "Thiên văn", "mặt trăng; ánh trăng", [("月亮", "mặt trăng"), ("月光", "ánh trăng"), ("满月", "trăng tròn")]),
        ("Danh từ", "yuè", "Thời gian", "tháng (đơn vị lịch)", [("一月", "tháng Một"), ("上个月", "tháng trước"), ("月薪", "lương tháng")]),
        ("Danh từ", "yuè", "Hình dạng", "hình tròn hoặc hình lưỡi liềm giống trăng", [("月饼", "bánh trung thu"), ("新月形", "hình trăng khuyết")]),
        ("Danh từ", "yuè", "Sinh lý & Y học", "tháng ở cữ; chu kỳ kinh nguyệt", [("坐月子", "ở cữ sau sinh"), ("月经", "kinh nguyệt")]),
        ("Tính từ", "yuè", "Tần suất", "hằng tháng; định kỳ mỗi tháng", [("月刊", "tạp chí ra hằng tháng"), ("月考", "kỳ thi hằng tháng")]),
    ]),
    "光": (["guāng"], [
        ("Danh từ", "guāng", "Vật lý", "ánh sáng; tia sáng", [("阳光", "ánh nắng"), ("灯光", "ánh đèn"), ("激光", "tia la-de")]),
        ("Danh từ", "guāng", "Cảnh sắc & Thời gian", "phong cảnh; thời gian tươi đẹp", [("风光", "phong cảnh"), ("时光", "thời gian, năm tháng"), ("春光", "cảnh xuân")]),
        ("Danh từ", "guāng", "Danh dự", "vinh dự; vẻ vang; thể diện", [("光荣", "vinh quang"), ("争光", "làm rạng danh"), ("沾光", "được thơm lây, hưởng lợi")]),
        ("Tính từ", "guāng", "Bề mặt & Trạng thái", "nhẵn bóng; trơn tru; trần trụi; hết sạch", [("光滑", "nhẵn mịn"), ("光脚", "chân trần"), ("吃光了", "ăn sạch bách rồi")]),
        ("Phó từ", "guāng", "Giới hạn", "chỉ; riêng mỗi (khẩu ngữ, tương đương 只)", [("光说不做", "chỉ nói mà không làm"), ("光靠自己不行", "chỉ dựa vào bản thân thôi thì không được")]),
    ]),
    "声": (["shēng"], [
        ("Danh từ", "shēng", "Âm thanh", "tiếng; âm thanh; giọng nói", [("声音", "âm thanh"), ("笑声", "tiếng cười"), ("大声", "lớn tiếng")]),
        ("Danh từ", "shēng", "Ngữ âm học", "thanh điệu; phụ âm đầu (thanh mẫu)", [("声调", "thanh điệu"), ("四声", "bốn thanh điệu"), ("声母", "thanh mẫu")]),
        ("Danh từ", "shēng", "Danh tiếng", "tiếng tăm; danh tiếng; dư luận", [("名声", "danh tiếng"), ("声誉", "uy tín"), ("声望", "thanh vọng")]),
        ("Động từ", "shēng", "Phát biểu", "lên tiếng; tuyên bố; thông báo", [("声明", "tuyên bố"), ("声称", "tự xưng, tuyên bố"), ("不动声色", "giữ vẻ điềm nhiên không lộ cảm xúc")]),
        ("Lượng từ", "shēng", "Âm thanh", "tiếng; lần phát ra âm thanh", [("喊了一声", "hét lên một tiếng"), ("说一声谢谢", "nói một tiếng cảm ơn")]),
    ]),
    "色": (["sè", "shǎi"], [
        ("Danh từ", "sè", "Thị giác", "màu sắc; sắc màu", [("颜色", "màu sắc"), ("红色", "màu đỏ"), ("五颜六色", "đủ mọi màu sắc")]),
        ("Danh từ", "sè", "Biểu cảm", "sắc mặt; vẻ mặt; thần thái", [("脸色", "sắc mặt"), ("喜色", "vẻ vui mừng"), ("面不改色", "mặt không biến sắc")]),
        ("Danh từ", "sè", "Cảnh sắc & Chất lượng", "cảnh đẹp; chủng loại; độ tinh khiết (vàng, hàng)", [("景色", "cảnh sắc"), ("特色", "đặc sắc"), ("货色", "hàng hóa / hạng người")]),
        ("Danh từ", "sè", "Nhan sắc & Dục vọng", "nhan sắc; sắc đẹp; sắc dục", [("美色", "sắc đẹp"), ("好色", "háo sắc")]),
        ("Danh từ", "shǎi", "Khẩu ngữ (Màu & Xúc xắc)", "màu sắc (khẩu ngữ miền Bắc); con xúc xắc", [("掉色", "phai màu"), ("色子", "con xúc xắc")]),
    ]),
    "味": (["wèi"], [
        ("Danh từ", "wèi", "Vị giác", "vị; mùi vị (ngọt, chua, cay, mặn, đắng)", [("味道", "mùi vị"), ("口味", "khẩu vị"), ("美味", "món ngon")]),
        ("Danh từ", "wèi", "Khứu giác", "mùi; hương thơm; mùi hôi", [("香味", "mùi thơm"), ("气味", "mùi hương"), ("异味", "mùi lạ")]),
        ("Danh từ", "wèi", "Cảm thụ & Phong vị", "hứng thú; phong vị; sắc thái tình cảm", [("趣味", "thú vị"), ("人情味", "tình người ấm áp"), ("回味无穷", "dư vị khó quên")]),
        ("Động từ", "wèi", "Suy ngẫm", "nghiền ngẫm; cảm nhận sâu sắc", [("品味人生", "chiêm nghiệm cuộc sống"), ("体味", "cảm nhận sâu sắc")]),
        ("Lượng từ", "wèi", "Ẩm thực & Đông y", "vị (thuốc bắc); món (ăn)", [("一味中药", "một vị thuốc Đông y"), ("山珍海味", "sơn hào hải vị")]),
    ]),
    "情": (["qíng"], [
        ("Danh từ", "qíng", "Tâm lý", "tình cảm; cảm xúc; tâm trạng", [("心情", "tâm trạng"), ("感情", "tình cảm"), ("情绪", "cảm xúc")]),
        ("Danh từ", "qíng", "Tình yêu & Tình nghĩa", "tình yêu; ân tình; tình nghĩa", [("爱情", "tình yêu"), ("友情", "tình bạn"), ("人情", "tình người, ân tình")]),
        ("Danh từ", "qíng", "Tình hình thực tế", "tình hình; tình tiết; sự thật", [("情况", "tình hình"), ("事情", "sự việc"), ("剧情", "tình tiết phim")]),
        ("Danh từ", "qíng", "Hứng thú & Dục vọng", "tình thú; hứng thú; ước muốn", [("情趣", "tình thú"), ("热情", "nhiệt tình"), ("情愿", "tình nguyện")]),
        ("Danh từ", "qíng", "Lẽ đời", "tình lý; lý lẽ tự nhiên", [("合情合理", "hợp tình hợp lý"), ("通情达理", "thấu tình đạt lý")]),
    ]),
    "意": (["yì"], [
        ("Danh từ", "yì", "Ngôn ngữ & Ý nghĩa", "ý nghĩa; nội hàm", [("意思", "ý nghĩa"), ("意义", "ý nghĩa sâu xa"), ("词意", "nghĩa của từ")]),
        ("Danh từ", "yì", "Tư duy & Nguyện vọng", "ý nghĩ; ý định; ý kiến; nguyện vọng", [("意见", "ý kiến"), ("主意", "ý tưởng, chủ kiến"), ("愿意", "sẵn lòng, đồng ý")]),
        ("Danh từ", "yì", "Tình cảm", "tâm ý; tấm lòng; tình ý", [("心意", "tấm lòng"), ("谢意", "lòng biết ơn"), ("善意", "thiện ý")]),
        ("Động từ", "yì", "Dự đoán", "ngờ tới; dự liệu", [("意外", "bất ngờ, tai nạn"), ("出人意料", "nằm ngoài dự đoán")]),
        ("Danh từ", "yì", "Địa lý", "nước Ý (viết tắt của 意大利)", [("意语", "tiếng Ý"), ("中意合作", "hợp tác Trung - Ý")]),
    ]),
    "事": (["shì"], [
        ("Danh từ", "shì", "Sự việc chung", "việc; sự việc; chuyện", [("事情", "sự việc"), ("没事", "không có việc gì / không sao"), ("大事", "việc lớn")]),
        ("Danh từ", "shì", "Sự cố", "tai nạn; rắc rối; sự cố", [("出事了", "xảy ra sự cố rồi"), ("事故", "tai nạn"), ("闹事", "gây rối")]),
        ("Danh từ", "shì", "Nghề nghiệp", "công việc; sự nghiệp; chức vụ", [("事业", "sự nghiệp"), ("找事做", "tìm việc làm"), ("同事", "đồng nghiệp")]),
        ("Danh từ", "shì", "Trách nhiệm", "phận sự; trách nhiệm; chuyện liên quan", [("这不关我的事", "chuyện này không liên quan đến tôi"), ("本职工作/分内事", "việc thuộc bổn phận")]),
        ("Động từ", "shì", "Thực hành (Văn viết)", "làm; phụng sự; theo đuổi", [("从事", "làm nghề, theo đuổi"), ("无所事事", "nhàn rỗi chẳng làm gì")]),
    ]),
    "物": (["wù"], [
        ("Danh từ", "wù", "Vật thể", "đồ vật; vật phẩm; hàng hóa", [("物品", "vật phẩm"), ("购物", "mua sắm"), ("礼物", "quà tặng")]),
        ("Danh từ", "wù", "Sinh vật & Tự nhiên", "sinh vật; muôn loài; thế giới khách quan", [("动物", "động vật"), ("植物", "thực vật"), ("万物", "vạn vật")]),
        ("Danh từ", "wù", "Nội dung & Chất liệu", "vật chất; nội dung thực chất", [("物质", "vật chất"), ("食物", "thức ăn"), ("言之有物", "nói năng có nội dung sâu sắc")]),
        ("Danh từ", "wù", "Con người", "nhân vật; người ngoài (đối lập với mình)", [("人物", "nhân vật"), ("待人接物", "đối nhân xử thế")]),
        ("Danh từ", "wù", "Khoa học", "vật lý (trong 物理)", [("物理", "vật lý học"), ("生物", "sinh vật học")]),
    ]),
    "家": (["jiā", "jie"], [
        ("Danh từ", "jiā", "Gia đình & Chỗ ở", "nhà; gia đình; quê nhà", [("回家", "về nhà"), ("家人", "người nhà"), ("家乡", "quê hương")]),
        ("Danh từ", "jiā", "Chuyên gia & Học phái", "nhà chuyên môn; chuyên gia; trường phái", [("作家", "nhà văn"), ("科学家", "nhà khoa học"), ("儒家", "Nho gia")]),
        ("Danh từ", "jiā", "Doanh nghiệp & Đám đông", "cửa hiệu; mọi người (大家); người ta (人家)", [("大家", "mọi người"), ("商家", "người bán hàng"), ("厂家", "nhà sản xuất")]),
        ("Tính từ", "jiā", "Thuần hóa & Khiêm xưng", "nuôi trong nhà; cách gọi khiêm tốn người nhà mình", [("家禽", "gia cầm"), ("家常菜", "món ăn cơm nhà"), ("家父", "cha tôi (khiêm nhường)")]),
        ("Lượng từ", "jiā", "Tổ chức & Hộ gia đình", "nhà; hộ; công ty; cửa hàng; bệnh viện", [("一家公司", "một công ty"), ("两家餐厅", "hai nhà hàng"), ("三家医院", "ba bệnh viện")]),
        ("Hậu tố", "jie", "Khẩu ngữ (Hậu tố)", "hậu tố chỉ nhóm người (đọc thanh nhẹ)", [("姑娘家", "phận con gái"), ("孩子家", "đám trẻ con")]),
    ]),
    "人": (["rén"], [
        ("Danh từ", "rén", "Nhân loại", "người; con người; loài người", [("人类", "loài người"), ("中国人", "người Trung Quốc"), ("每个人", "mỗi người")]),
        ("Danh từ", "rén", "Ngôi thứ ba", "người khác; người ta", [("别人", "người khác"), ("助人为乐", "giúp người làm vui"), ("人人", "mọi người")]),
        ("Danh từ", "rén", "Nhân cách & Sức khỏe", "tính cách; phẩm chất; tinh thần, thể trạng", [("人品", "nhân phẩm"), ("他人很好", "anh ấy là người rất tốt"), ("这几天人不太舒服", "mấy hôm nay trong người không khỏe")]),
        ("Danh từ", "rén", "Lao động & Tài năng", "nhân lực; nhân tài; người làm nghề", [("人才", "nhân tài"), ("工人", "công nhân"), ("人手", "nhân sự")]),
        ("Danh từ", "rén", "Tuổi tác", "người trưởng thành", [("成年人", "người trưởng thành"), ("大人", "người lớn")]),
    ]),
    "身": (["shēn"], [
        ("Danh từ", "shēn", "Cơ thể", "thân thể; cơ thể; mình mẩy", [("身体", "cơ thể, sức khỏe"), ("全身", "toàn thân"), ("转身", "quay người lại")]),
        ("Danh từ", "shēn", "Sinh mệnh & Bản thân", "bản thân; cuộc đời; sinh mạng", [("自身", "bản thân mình"), ("终身", "suốt đời"), ("献身", "hiến thân")]),
        ("Danh từ", "shēn", "Thân phận & Phẩm hạnh", "thân phận; địa vị; đạo đức cá nhân", [("身份", "thân phận"), ("出身", "xuất thân"), ("修身", "tu thân")]),
        ("Danh từ", "shēn", "Phần chính của vật", "thân (máy bay, xe, cây, thuyền)", [("车身", "thân xe"), ("机身", "thân máy bay"), ("树身", "thân cây")]),
        ("Lượng từ", "shēn", "Trang phục & Trạng thái", "bộ (quần áo); đầy người (mồ hôi, bụi)", [("一身新衣服", "một bộ quần áo mới"), ("一身汗", "một thân đầy mồ hôi")]),
    ]),
    "眼": (["yǎn"], [
        ("Danh từ", "yǎn", "Cơ thể", "mắt; con mắt", [("眼睛", "đôi mắt"), ("眼神", "ánh mắt"), ("眼镜", "kính mắt")]),
        ("Danh từ", "yǎn", "Tầm nhìn & Góc nhìn", "tầm nhìn; nhãn quan; cách đánh giá", [("眼光", "con mắt nhìn nhận, gu thẩm mỹ"), ("眼界", "tầm mắt"), ("在别人眼里", "trong mắt người khác")]),
        ("Danh từ", "yǎn", "Lỗ nhỏ", "lỗ; khe hở; mắt (lưới, kim)", [("针眼", "lỗ kim"), ("泉眼", "mạch suối"), ("心眼儿", "tấm lòng, bụng dạ")]),
        ("Danh từ", "yǎn", "Thời điểm hiện tại", "trước mắt; ngay lúc này", [("眼前", "trước mắt"), ("眼下", "hiện tại, lúc này"), ("转眼之间", "trong chớp mắt")]),
        ("Lượng từ", "yǎn", "Ánh nhìn & Giếng", "cái nhìn; cái (giếng)", [("看了一眼", "liếc nhìn một cái"), ("一眼井", "một cái giếng")]),
    ]),
    "脚": (["jiǎo", "jué"], [
        ("Danh từ", "jiǎo", "Cơ thể", "bàn chân; chân (người, động vật)", [("洗脚", "rửa chân"), ("光脚", "chân trần"), ("脚步", "bước chân")]),
        ("Danh từ", "jiǎo", "Phần đáy & Chân vật", "chân (núi, tường, bàn, ghế)", [("山脚", "chân núi"), ("墙角/墙脚", "chân tường"), ("桌脚", "chân bàn")]),
        ("Danh từ", "jiǎo", "Cặn bã & Vận chuyển", "cặn lắng dưới đáy; công vận chuyển", [("茶脚", "cặn trà"), ("脚力", "tiền công khuân vác / sức đi bộ")]),
        ("Lượng từ", "jiǎo", "Hành động chân", "cú đá; bước chân", [("踢了一脚", "đá một phát"), ("踩了一脚", "giẫm lên một cái")]),
        ("Danh từ", "jué", "Sân khấu (Cổ/Thay 角色)", "vai diễn (cách viết cũ của 角)", [("脚色", "vai diễn, nhân vật")]),
    ]),
    "嘴": (["zuǐ"], [
        ("Danh từ", "zuǐ", "Cơ thể", "miệng; môi; mỏ (chim)", [("张嘴", "há miệng"), ("嘴唇", "đôi môi"), ("闭嘴", "im miệng")]),
        ("Danh từ", "zuǐ", "Lời nói & Khẩu tài", "cách ăn nói; lời nói", [("嘴甜", "ăn nói khéo léo ngọt ngào"), ("嘴硬", "cứng miệng, không chịu nhận sai"), ("顶嘴", "cãi lại")]),
        ("Danh từ", "zuǐ", "Vật có hình vòi", "vòi (ấm trà); đầu (chai, ống, kèn)", [("茶壶嘴", "vòi ấm trà"), ("瓶嘴", "miệng chai"), ("烟嘴", "đầu lọc thuốc lá")]),
        ("Danh từ", "zuǐ", "Khẩu vị", "cái miệng ăn uống (kén ăn, háu ăn)", [("嘴馋", "tham ăn, thèm ăn"), ("挑嘴", "kén ăn")]),
        ("Danh từ", "zuǐ", "Địa lý", "mũi đất nhô ra sông biển", [("陆家嘴", "Lục Gia Chủy (Thượng Hải)")]),
    ]),
    "边": (["biān"], [
        ("Danh từ", "biān", "Hình học & Rìa", "cạnh; mép; bờ; viền", [("河边", "bờ sông"), ("路边", "ven đường"), ("花边", "viền ren")]),
        ("Danh từ", "biān", "Phương vị", "bên; phía (trái, phải, trong, ngoài)", [("左边", "bên trái"), ("旁边", "bên cạnh"), ("这边", "phía bên này")]),
        ("Danh từ", "biān", "Biên giới", "biên giới; vùng biên ải; giới hạn", [("边境", "biên giới"), ("无边无际", "mênh mông vô tận")]),
        ("Phó từ", "biān", "Đồng thời", "vừa… vừa… (trong 边…边… / 一边…一边…)", [("边走边聊", "vừa đi vừa trò chuyện"), ("边听边记", "vừa nghe vừa ghi chép")]),
        ("Danh từ", "biān", "Đời sống & Xã hội", "lề; bên lề; phạm vi gần sát", [("沾边", "có liên quan chút ít"), ("靠边站", "đứng nép sang một bên")]),
    ]),
    "间": (["jiān", "jiàn"], [
        ("Danh từ", "jiān", "Không gian & Thời gian", "giữa; khoảng giữa; trong khoảng", [("房间", "căn phòng"), ("时间", "thời gian"), ("人与人之间", "giữa người với người")]),
        ("Danh từ", "jiān", "Phạm vi nhất định", "trong lòng; trong giới; trần gian", [("民间", "trong dân gian"), ("田间", "ngoài đồng ruộng"), ("人间", "nhân gian")]),
        ("Lượng từ", "jiān", "Kiến trúc", "gian; căn (phòng, nhà)", [("一间卧室", "một phòng ngủ"), ("三间教室", "ba phòng học")]),
        ("Danh từ", "jiàn", "Khe hở & Thời gian rảnh", "kẽ hở; khoảng trống; cơ hội", [("间距", "khoảng cách giữa hai vật"), ("乘间", "thừa cơ hội"), ("亲密无间", "thân thiết không chút khoảng cách")]),
        ("Động từ", "jiàn", "Xen kẽ & Chia rẽ", "cách quãng; xen kẽ; ly gián", [("间隔", "cách quãng"), ("黑白相间", "đen trắng xen kẽ"), ("离间", "chia rẽ, ly gián")]),
    ]),
    "里": (["lǐ"], [
        ("Phương vị từ", "lǐ", "Không gian", "trong; bên trong (phồn thể: 裡)", [("房间里", "trong phòng"), ("心里", "trong lòng"), ("水里", "dưới nước")]),
        ("Danh từ", "lǐ", "Trang phục", "lớp lót bên trong (áo, giày)", [("衣里", "lớp lót áo"), ("里外一致", "trong ngoài như một")]),
        ("Danh từ", "lǐ", "Đơn vị đo chiều dài", "dặm Trung Quốc (1 里 = 500 mét)", [("公里", "ki-lô-mét (1000m)"), ("十里路", "mười dặm đường"), ("万里长城", "Vạn Lý Trường Thành")]),
        ("Danh từ", "lǐ", "Nơi cư trú", "làng xóm; quê hương; khu phố", [("邻里", "hàng xóm láng giềng"), ("故里", "quê cũ"), ("里弄", "ngõ hẻm (Thượng Hải)")]),
        ("Phương vị từ", "lǐ", "Phạm vi thời gian/tập hợp", "trong (khoảng thời gian, nhóm người)", [("一年里", "trong một năm"), ("班里", "trong lớp")]),
    ]),
    "外": (["wài"], [
        ("Phương vị từ", "wài", "Không gian", "ngoài; bên ngoài", [("门外", "ngoài cửa"), ("外面", "bên ngoài"), ("海外", "hải ngoại, nước ngoài")]),
        ("Tính từ", "wài", "Quan hệ & Nguồn gốc", "nước ngoài; nơi khác; không phải người nhà", [("外国人", "người nước ngoài"), ("外地", "nơi khác, tỉnh khác"), ("外婆", "bà ngoại")]),
        ("Tính từ", "wài", "Bề ngoài & Không chính thức", "bề ngoài; thêm; phụ; không chuyên", [("外表", "vẻ bề ngoài"), ("外行", "người ngoại đạo, không chuyên"), ("额外", "thêm ngoài dự kiến")]),
        ("Phương vị từ", "wài", "Loại trừ & Mở rộng", "ngoài… ra (trong 除了…以外)", [("除了中文以外", "ngoài tiếng Trung ra"), ("意料之外", "nằm ngoài dự đoán")]),
        ("Danh từ", "wài", "Quan hệ xã hội", "người ngoài; khách sáo (trong 见外)", [("见外", "khách sáo, coi như người ngoài"), ("外交", "ngoại giao")]),
    ]),
    "前": (["qián"], [
        ("Phương vị từ", "qián", "Không gian", "trước; phía trước; mặt trước", [("前面", "phía trước"), ("门前", "trước cửa"), ("眼前", "trước mắt")]),
        ("Danh từ", "qián", "Thời gian (Quá khứ)", "trước đây; trước kia; sớm hơn", [("三天前", "ba ngày trước"), ("以前", "trước đây"), ("前天", "hôm kia")]),
        ("Danh từ", "qián", "Tương lai & Tiến bước", "phía trước (tương lai); tiến lên", [("前进", "tiến lên phía trước"), ("前途", "tiền đồ, tương lai"), ("前景", "triển vọng")]),
        ("Tính từ", "qián", "Thứ tự & Chức vụ cũ", "đứng đầu; hàng đầu; cựu (người tiền nhiệm)", [("前三名", "top 3 đứng đầu"), ("前任", "người tiền nhiệm / người yêu cũ"), ("前总统", "cựu tổng thống")]),
        ("Động từ", "qián", "Di chuyển", "tiến lên; đi tới", [("勇往直前", "dũng cảm tiến thẳng về phía trước"), ("止步不前", "dậm chân tại chỗ")]),
    ]),
    "后": (["hòu"], [
        ("Phương vị từ", "hòu", "Không gian", "sau; phía sau; đằng sau (phồn thể: 後)", [("后面", "phía sau"), ("背后", "sau lưng"), ("后门", "cửa sau")]),
        ("Danh từ", "hòu", "Thời gian (Tương lai)", "sau này; về sau; muộn hơn", [("以后", "sau này"), ("三天后", "ba ngày sau"), ("后天", "ngày kia")]),
        ("Danh từ", "hòu", "Thế hệ & Thứ tự", "đời sau; hậu duệ; phần cuối", [("后代", "hậu thế, đời sau"), ("后来", "về sau"), ("最后", "cuối cùng")]),
        ("Tính từ", "hòu", "Hậu cần", "hậu phương; hỗ trợ phía sau", [("后勤", "hậu cần"), ("后台", "hậu trường / chỗ chống lưng"), ("后果", "hậu quả")]),
        ("Danh từ", "hòu", "Hoàng gia", "hoàng hậu; vua cổ đại (phồn thể: 后)", [("皇后", "hoàng hậu"), ("太后", "thái hậu")]),
    ]),
    "吃": (["chī"], [
        ("Động từ", "chī", "Ẩm thực", "ăn; uống (thuốc); hút (thuốc - phương ngữ)", [("吃饭", "ăn cơm"), ("吃药", "uống thuốc"), ("吃水果", "ăn trái cây")]),
        ("Động từ", "chī", "Dựa vào sinh kế", "sống nhờ vào; ăn lương của", [("靠山吃山", "gần núi sống nhờ núi"), ("吃老本", "ăn bám vào vốn liếng/thành tích cũ")]),
        ("Động từ", "chī", "Chịu đựng & Hấp thụ", "chịu (khổ, thiệt); ngấm (nước); tốn (sức)", [("吃苦", "chịu khổ"), ("吃亏", "chịu thiệt"), ("吃惊", "giật mình kinh ngạc")]),
        ("Động từ", "chī", "Trò chơi & Quân sự", "ăn (quân cờ); tiêu diệt (địch)", [("吃掉对方的车", "ăn quân xe của đối phương"), ("吃透精神", "hiểu thấu đáo hoàn toàn")]),
        ("Động từ", "chī", "Cảm xúc & Nói năng", "ghen tuông (吃醋); nói lắp (口吃)", [("吃醋", "ghen tuông"), ("口吃", "nói lắp"), ("吃香", "được ưa chuộng, đắt giá")]),
    ]),
    "喝": (["hē", "hè"], [
        ("Động từ", "hē", "Ẩm thực", "uống (nước, trà, rượu, canh)", [("喝水", "uống nước"), ("喝茶", "uống trà"), ("喝汤", "húp/uống canh")]),
        ("Động từ", "hē", "Giao tế", "nhậu; uống rượu", [("喝酒", "uống rượu"), ("喝醉了", "uống say rồi")]),
        ("Động từ", "hè", "Âm thanh lớn", "quát lớn; hò reo cổ vũ", [("大喝一声", "quát lớn một tiếng"), ("喝彩", "vỗ tay reo hò cổ vũ"), ("喝倒彩", "la ó phản đối")]),
        ("Động từ", "hē", "Ẩn dụ khẩu ngữ", "hít (gió lạnh); ăn bám vô ích", [("喝西北风", "hít gió tây bắc (đói meo không có gì ăn)"), ("喝墨水", "đi học, có học thức")]),
        ("Danh từ", "hē", "Nhu cầu thiết yếu", "đồ uống (trong 吃喝)", [("吃喝玩乐", "ăn uống vui chơi")]),
    ]),
    "穿": (["chuān"], [
        ("Động từ", "chuān", "Trang phục", "mặc (quần áo); đi (giày, tất)", [("穿衣服", "mặc quần áo"), ("穿鞋", "đi giày"), ("穿着打扮", "cách ăn mặc")]),
        ("Động từ", "chuān", "Xuyên thấu", "đâm xuyên; xuyên qua; xỏ (kim, dây)", [("穿针引线", "xỏ kim luồn chỉ / làm cầu nối"), ("穿透", "xuyên thấu"), ("看穿", "nhìn thấu tim gan")]),
        ("Động từ", "chuān", "Di chuyển qua", "đi băng qua; luồn qua (đường, rừng, hầm)", [("穿过马路", "băng qua đường"), ("穿越时空", "xuyên không qua thời gian"), ("穿行", "đi xuyên qua")]),
        ("Động từ", "chuān", "Bị lộ", "lộ tẩy; rách thủng", [("穿帮", "lộ sạn phim / lộ tẩy"), ("鞋底磨穿了", "đế giày mòn thủng rồi")]),
        ("Động từ", "chuān", "Xâu chuỗi", "xâu thành chuỗi (thịt nướng, hạt ngọc)", [("穿糖葫芦", "xiên kẹo hồ lô"), ("穿珠子", "xâu hạt cườm")]),
    ]),
    "管": (["guǎn"], [
        ("Động từ", "guǎn", "Quản lý & Can thiệp", "quản lý; cai quản; chăm lo; can thiệp", [("管理", "quản lý"), ("不管", "mặc kệ / bất kể"), ("管孩子", "dạy dỗ trông nom con")]),
        ("Động từ", "guǎn", "Bảo đảm & Bao chi phí", "bao trọn (ăn ở); bảo đảm", [("管吃管住", "bao ăn bao ở"), ("管用", "có hiệu quả, hữu dụng"), ("管饱", "ăn no căng")]),
        ("Giới từ", "guǎn", "Xưng gọi (Khẩu ngữ)", "gọi… là… (trong 管…叫…)", [("我们管他叫老王", "chúng tôi gọi anh ấy là Lão Vương")]),
        ("Danh từ", "guǎn", "Vật hình trụ rỗng", "ống; đường ống; nhạc cụ hơi; chìa khóa", [("水管", "ống nước"), ("吸管", "ống hút"), ("血管", "mạch máu")]),
        ("Lượng từ", "guǎn", "Vật hình ống", "tuýp; ống; cây (kem đánh răng, sáo, bút)", [("一管牙膏", "một tuýp kem đánh răng"), ("一管毛笔", "một cây bút lông")]),
    ]),
    "收": (["shōu"], [
        ("Động từ", "shōu", "Tiếp nhận", "nhận; thu nhận (thư, tiền, quà, học trò)", [("收到消息", "nhận được tin nhắn"), ("收钱", "nhận tiền, thu tiền"), ("收快递", "nhận hàng giao tới")]),
        ("Động từ", "shōu", "Cất dọn & Thu gom", "thu gom; cất đi; thu dọn", [("收拾房间", "dọn dẹp phòng"), ("收衣服", "rút quần áo phơi"), ("收藏", "sưu tầm, lưu giữ")]),
        ("Động từ", "shōu", "Nông nghiệp", "thu hoạch (mùa màng)", [("秋收", "vụ thu hoạch mùa thu"), ("收割", "gặt hái"), ("收获", "thu hoạch, thành quả")]),
        ("Động từ", "shōu", "Kết thúc & Kiềm chế", "kết thúc; dừng lại; thu hẹp; kiềm chế", [("收工", "nghỉ tay tan ca"), ("收心", "tập trung tinh thần lại"), ("收缩", "co rút lại")]),
        ("Danh từ", "shōu", "Tài chính", "thu nhập; khoản thu", [("收入", "thu nhập"), ("税收", "thuế thu được")]),
    ]),
    "接": (["jiē"], [
        ("Động từ", "jiē", "Đón & Nhận", "đón (người); nhận (điện thoại, đồ, nhiệm vụ)", [("接电话", "nghe điện thoại"), ("去机场接朋友", "ra sân bay đón bạn"), ("接受", "chấp nhận")]),
        ("Động từ", "jiē", "Nối liền", "nối; ghép nối; tiếp xúc; nối tiếp", [("连接", "kết nối"), ("接触", "tiếp xúc"), ("直接", "trực tiếp")]),
        ("Động từ", "jiē", "Tiếp tục & Kế nhiệm", "tiếp tục (làm việc đang dở); tiếp quản; đỡ (bóng)", [("接着说", "nói tiếp đi"), ("接班", "tiếp ca / kế nhiệm"), ("接球", "đỡ bóng, bắt bóng")]),
        ("Động từ", "jiē", "Hội tụ & Gần kề", "tiếp giáp; gần sát", [("接近", "tiếp cận, gần giống"), ("交接", "bàn giao")]),
        ("Động từ", "jiē", "Nông nghiệp", "ghép cành cây", [("嫁接", "ghép cây")]),
    ]),
    "装": (["zhuāng"], [
        ("Động từ", "zhuāng", "Chứa đựng & Xếp hàng", "đựng; xếp vào; chất hàng lên xe", [("箱子里装满了书", "va li xếp đầy sách"), ("装行李", "xếp hành lý"), ("装货", "chất hàng")]),
        ("Động từ", "zhuāng", "Lắp đặt & Trang trí", "lắp đặt (máy móc, phần mềm); sửa sang nội thất", [("安装软件", "cài đặt phần mềm"), ("装修房子", "sửa sang trang trí nhà cửa"), ("装饰", "trang trí")]),
        ("Động từ", "zhuāng", "Giả vờ", "giả vờ; làm bộ; đóng giả", [("装睡", "giả vờ ngủ"), ("装傻", "giả ngốc"), ("假装不知道", "giả vờ không biết")]),
        ("Danh từ", "zhuāng", "Trang phục & Hành trang", "quần áo; trang phục; trang điểm; hành lý", [("服装", "trang phục"), ("西装", "bộ vest"), ("化妆", "trang điểm")]),
        ("Danh từ", "zhuāng", "Đóng gói & Đóng sách", "bao bì; kiểu đóng gáy sách", [("包装", "bao bì đóng gói"), ("精装本", "sách bìa cứng")]),
    ]),
    "转": (["zhuǎn", "zhuàn", "zhuǎi"], [
        ("Động từ", "zhuǎn", "Thay đổi hướng/trạng thái", "rẽ; quay sang; chuyển đổi (thời tiết, bệnh tình)", [("向左转", "rẽ trái"), ("转身", "quay người lại"), ("天气转凉", "thời tiết chuyển mát")]),
        ("Động từ", "zhuǎn", "Chuyển giao", "chuyển khoản; chuyển tiếp (tin nhắn); chuyển công tác", [("转账", "chuyển khoản"), ("转发文章", "chia sẻ/chuyển tiếp bài viết"), ("转学", "chuyển trường")]),
        ("Động từ", "zhuàn", "Xoay tròn", "quay tròn; xoay quanh trục", [("地球自转", "trái đất tự quay"), ("车轮飞转", "bánh xe quay tít"), ("旋转", "xoay tròn")]),
        ("Động từ", "zhuàn", "Đi dạo & Lạc đường", "đi dạo quanh; đi loanh quanh; bị lạc hướng", [("去公园转转", "ra công viên đi dạo chút"), ("逛街/转了一圈", "đi một vòng"), ("转向", "mất phương hướng")]),
        ("Lượng từ", "zhuàn", "Vòng quay", "vòng quay (cơ khí)", [("每分钟三千转", "3000 vòng mỗi phút")]),
        ("Động từ", "zhuǎi", "Khẩu ngữ (Nói kiểu văn hoa)", "nói chữ nghĩa văn hoa (trong 转文)", [("转文", "hay dùng chữ nghĩa văn vẻ")]),
    ]),
    "变": (["biàn"], [
        ("Động từ", "biàn", "Thay đổi tính chất", "thay đổi; biến đổi; chuyển thành", [("变化", "thay đổi"), ("变得更漂亮", "trở nên xinh đẹp hơn"), ("变天", "trở trời")]),
        ("Động từ", "biàn", "Biến hóa & Ảo thuật", "hóa phép; làm ảo thuật; đổi màu/giọng", [("变魔术", "làm ảo thuật"), ("变脸", "biến mặt / nghệ thuật đổi mặt Tứ Xuyên"), ("变色", "đổi màu")]),
        ("Động từ", "biàn", "Bán đổi lấy tiền", "bán tài sản lấy tiền mặt", [("变卖房产", "bán tài sản nhà đất"), ("变现", "quy đổi ra tiền mặt")]),
        ("Tính từ", "biàn", "Linh hoạt", "linh hoạt; tùy biến; biến động", [("应变能力", "khả năng ứng biến"), ("机变", "lanh trí ứng biến")]),
        ("Danh từ", "biàn", "Biến cố lịch sử", "biến cố; cuộc binh biến; cải cách lớn", [("政变", "đảo chính"), ("变法", "biến pháp, cải cách"), ("灾变", "tai biến")]),
    ]),
    "动": (["dòng"], [
        ("Động từ", "dòng", "Chuyển động vật lý", "di chuyển; cử động; lay động", [("别动！", "đứng yên đừng cử động!"), ("运动", "vận động, thể thao"), ("风吹草动", "gió thổi cỏ lay")]),
        ("Động từ", "dòng", "Khởi đầu & Thực hiện", "bắt đầu làm; động tay; sử dụng", [("动手", "bắt tay vào làm / đánh nhau"), ("动身", "lên đường"), ("动脑筋", "vận dụng trí óc")]),
        ("Động từ", "dòng", "Cảm xúc", "cảm động; lay động lòng người; nổi (giận, lòng)", [("感动", "cảm động"), ("心动", "rung động trái tim"), ("动怒", "nổi giận")]),
        ("Động từ", "dòng", "Chạm vào & Thay đổi", "đụng chạm; làm xáo trộn; thay đổi", [("别动我的东西", "đừng đụng vào đồ của tôi"), ("变动", "biến động, thay đổi")]),
        ("Phó từ", "dòng", "Tần suất (Văn viết)", "động một chút là; hơi tí là", [("动不动就生气", "hơi tí là giận dỗi"), ("动辄上万元", "động tí là lên tới hàng vạn tệ")]),
    ]),
    "停": (["tíng"], [
        ("Động từ", "tíng", "Ngừng lại", "dừng lại; ngừng; tạnh (mưa); mất (điện)", [("雨停了", "mưa tạnh rồi"), ("停电", "mất điện"), ("停止", "ngừng lại")]),
        ("Động từ", "tíng", "Đỗ xe & Dừng chân", "đỗ (xe); neo đậu (thuyền); dừng chân nghỉ lại", [("停车场", "bãi đỗ xe"), ("停靠", "cập bến, dừng đỗ"), ("停留", "nán lại")]),
        ("Tính từ", "tíng", "Thỏa đáng", "xong xuôi; ổn thỏa (trong 停当)", [("一切准备停当", "mọi thứ đã chuẩn bị xong xuôi")]),
        ("Danh từ", "tíng", "Tỷ lệ (Phần mười)", "một phần mười (văn cổ/phương ngữ)", [("十停去了七停", "mười phần đã đi bảy phần")]),
        ("Động từ", "tíng", "Gián đoạn tạm thời", "tạm ngưng; đình chỉ", [("停课", "tạm nghỉ học"), ("停产", "ngừng sản xuất"), ("暂停", "tạm dừng")]),
    ]),
    "留": (["liú"], [
        ("Động từ", "liú", "Ở lại", "ở lại; nán lại; lưu trú", [("留在北京", "ở lại Bắc Kinh"), ("留学", "du học"), ("挽留", "níu giữ ở lại")]),
        ("Động từ", "liú", "Giữ lại & Để dành", "giữ lại; để dành; để lại (ấn tượng, tin nhắn)", [("留电话号码", "để lại số điện thoại"), ("留个位置", "giữ giúp một chỗ"), ("留言", "để lại lời nhắn")]),
        ("Động từ", "liú", "Chú ý", "lưu tâm; để ý; cẩn thận", [("留心", "lưu tâm"), ("留意观察", "chú ý quan sát"), ("留神", "cẩn thận kẻo va/nhầm")]),
        ("Động từ", "liú", "Nuôi dài", "để dài (tóc, râu, móng tay)", [("留长发", "để tóc dài"), ("留胡子", "để râu")]),
        ("Động từ", "liú", "Truyền lại", "lưu truyền; để lại cho đời sau", [("留念", "làm kỷ niệm"), ("名留青史", "lưu danh sử sách")]),
    ]),
    # === 7 BONUS SUPER-POLYSEMOUS CORE WORDS (144-150) ===
    "中": (["zhōng", "zhòng"], [
        ("Phương vị từ", "zhōng", "Vị trí", "giữa; ở giữa; bên trong", [("中间", "chính giữa"), ("心中", "trong lòng"), ("水中", "trong nước")]),
        ("Danh từ", "zhōng", "Thời gian & Quá trình", "đang trong quá trình; giữa chừng", [("工作中", "đang làm việc"), ("中年", "tuổi trung niên"), ("中午", "buổi trưa")]),
        ("Tính từ", "zhōng", "Mức độ & Phẩm chất", "trung bình; vừa phải; phù hợp", [("中等", "trung bình"), ("中学", "trường trung học"), ("适中", "vừa phải")]),
        ("Danh từ", "zhōng", "Địa lý", "Trung Quốc (viết tắt)", [("中文", "tiếng Trung"), ("中国", "Trung Quốc"), ("中医", "Đông y Trung Quốc")]),
        ("Động từ", "zhòng", "Trúng đích", "trúng (thưởng, đạn, gió, độc); hợp ý", [("中奖", "trúng thưởng"), ("中毒", "ngộ độc"), ("打中目标", "bắn trúng mục tiêu")]),
    ]),
    "当": (["dāng", "dàng"], [
        ("Động từ", "dāng", "Nghề nghiệp & Vai trò", "làm; đảm nhiệm (chức vụ, nghề nghiệp)", [("当老师", "làm giáo viên"), ("当老板", "làm ông chủ"), ("当兵", "đi lính")]),
        ("Giới từ", "dāng", "Thời điểm & Nơi chốn", "đúng lúc; khi; ngay trước mặt", [("当他回来时", "khi anh ấy trở về"), ("当面说", "nói trực tiếp trước mặt"), ("当前", "hiện nay")]),
        ("Động từ", "dāng", "Đảm đương & Xứng đáng", "gánh vác; chịu trách nhiệm; nên; xứng đáng", [("担当", "đảm đương"), ("应当", "nên, phải"), ("理所当然", "lẽ đương nhiên")]),
        ("Động từ", "dàng", "Coi như", "coi như; xem là; tưởng nhầm là", [("当成朋友", "coi như bạn bè"), ("别当真", "đừng tin là thật"), ("上当", "bị mắc lừa")]),
        ("Tính từ", "dàng", "Thích hợp & Cầm cố", "thích đáng; ngay ngày đó; cầm đồ", [("适当", "thích hợp"), ("当天", "ngay trong ngày hôm đó"), ("当铺", "tiệm cầm đồ")]),
    ]),
    "倒": (["dǎo", "dào"], [
        ("Động từ", "dǎo", "Ngã & Sụp đổ", "ngã; đổ; sụp đổ; phá sản (công ty)", [("摔倒了", "bị té ngã rồi"), ("公司倒闭", "công ty phá sản"), ("累倒", "mệt đến ngã quỵ")]),
        ("Động từ", "dǎo", "Chuyển đổi & Đổi tuyến", "đổi (xe, chuyến); chuyển tay; buôn đi bán lại", [("倒车", "đổi tuyến xe / lùi xe"), ("倒班", "đổi ca làm việc"), ("倒卖", "đầu cơ bán lại")]),
        ("Động từ", "dào", "Đảo ngược", "lộn ngược; đảo ngược; lùi lại", [("倒立", "trồng cây chuối"), ("倒计时", "đếm ngược"), ("倒退", "thụt lùi")]),
        ("Động từ", "dào", "Rót & Đổ", "rót (trà, nước); đổ (rác)", [("倒茶", "rót trà"), ("倒垃圾", "đổ rác"), ("倒水", "rót nước")]),
        ("Phó từ", "dào", "Trái ngược dự đoán", "ngược lại; thế mà lại; tuy… nhưng cũng", [("价格倒不贵", "giá cả kể ra cũng không đắt"), ("他倒是很冷静", "anh ấy trái lại rất bình tĩnh")]),
    ]),
    "见": (["jiàn", "xiàn"], [
        ("Động từ", "jiàn", "Thị giác", "thấy; nhìn thấy", [("看见", "nhìn thấy"), ("听见", "nghe thấy"), ("眼见为实", "trăm nghe không bằng một thấy")]),
        ("Động từ", "jiàn", "Gặp gỡ", "gặp; gặp mặt; tiếp kiến", [("见面", "gặp mặt"), ("再见", "tạm biệt"), ("见客户", "gặp khách hàng")]),
        ("Danh từ", "jiàn", "Quan điểm", "ý kiến; cách nhìn; kiến giải", [("意见", "ý kiến"), ("见解", "kiến giải"), ("偏见", "thành kiến")]),
        ("Động từ", "jiàn", "Biểu lộ & Trải nghiệm", "tỏ ra; trở nên; trải qua; bị (văn viết)", [("见效", "thấy hiệu quả"), ("见谅", "xin lượng thứ"), ("见笑", "để chê cười")]),
        ("Động từ", "xiàn", "Xuất hiện (Cổ, thay 现)", "hiện ra; lộ ra (trong 图穷匕见)", [("图穷匕见", "bản đồ mở hết dao găm lộ ra (lộ rõ âm mưu)")]),
    ]),
    "说": (["shuō", "shuì"], [
        ("Động từ", "shuō", "Ngôn ngữ", "nói; kể; phát biểu", [("说话", "nói chuyện"), ("说中文", "nói tiếng Trung"), ("小说", "tiểu thuyết")]),
        ("Động từ", "shuō", "Giải thích", "giải thích; giảng giải; trình bày", [("说明", "giải thích rõ"), ("解说", "thuyết minh"), ("学说", "học thuyết")]),
        ("Động từ", "shuō", "Phê bình & Làm mai", "trách mắng; phê bình; nói giúp, mai mối", [("妈妈说了我一顿", "mẹ mắng tôi một trận"), ("说情", "nói đỡ, xin giúp"), ("说媒", "làm mai")]),
        ("Động từ", "shuō", "Chỉ về", "nói tới; chỉ (nghĩa là)", [("这话说的是谁？", "câu này là ám chỉ ai thế?"), ("也就是说", "nói cách khác là")]),
        ("Động từ", "shuì", "Thuyết phục (Văn viết)", "thuyết phục; du thuyết", [("游说", "vận động hành lang, du thuyết")]),
    ]),
    "找": (["zhǎo"], [
        ("Động từ", "zhǎo", "Tìm kiếm", "tìm; tìm kiếm", [("找工作", "tìm việc làm"), ("找钥匙", "tìm chìa khóa"), ("找到", "tìm thấy")]),
        ("Động từ", "zhǎo", "Liên hệ & Ghé gặp", "tìm gặp; liên hệ nhờ vả", [("有事找我", "có việc cứ tìm tôi"), ("找医生", "tìm bác sĩ")]),
        ("Động từ", "zhǎo", "Thanh toán", "thối lại; trả lại (tiền thừa)", [("找零", "thối tiền lẻ"), ("找您十块钱", "gửi lại anh/chị 10 tệ tiền thừa")]),
        ("Động từ", "zhǎo", "Gây sự & Cố tình", "kiếm chuyện; tự chuốc lấy", [("找茬", "kiếm cớ bắt bẻ"), ("找麻烦", "gây rắc rối"), ("找借口", "tìm cớ thoái thác")]),
        ("Động từ", "zhǎo", "Bù đắp", "bù phần thiếu cho đủ", [("找平", "làm cho cân bằng / san phẳng"), ("找齐", "bù cho đủ")]),
    ]),
    "教": (["jiāo", "jiào"], [
        ("Động từ", "jiāo", "Truyền thụ (Khẩu ngữ)", "dạy; truyền đạt (kiến thức, kỹ năng)", [("教中文", "dạy tiếng Trung"), ("教我开车", "dạy tôi lái xe"), ("手把手教", "cầm tay chỉ việc")]),
        ("Động từ", "jiào", "Giáo dục & Răn dạy", "giáo dục; dạy dỗ; chỉ bảo", [("教育", "giáo dục"), ("请教", "thỉnh giáo, xin chỉ dạy"), ("教训", "bài học / dạy dỗ")]),
        ("Danh từ", "jiào", "Tôn giáo", "tôn giáo; đạo", [("佛教", "Phật giáo"), ("基督教", "Cơ Đốc giáo"), ("教堂", "nhà thờ")]),
        ("Danh từ", "jiào", "Nghề nghiệp & Sư phạm", "ngành giáo dục; giảng dạy", [("教师", "giáo viên"), ("教材", "giáo trình"), ("教室", "phòng học")]),
        ("Động từ", "jiào", "Sai khiến (Văn viết)", "khiến cho; bảo (tương đương 叫/让)", [("但使龙城飞将在，不教胡马度阴山", "không để giặc vượt núi Âm Sơn")]),
    ]),
}

assert len(CURATED_POLYSEMY_CORE) >= 145, f"Expected >=145 curated polysemy cores, got {len(CURATED_POLYSEMY_CORE)}"
for _w, (_pys, _senses) in CURATED_POLYSEMY_CORE.items():
    assert 5 <= len(_senses) <= 14, f"{_w} has {len(_senses)} senses (expected 5..14)"


# ---------------------------------------------------------------------------
# CURATED_IDIOM_ORIGINS: 120+ Classic Idioms with authentic origin hints,
# accurate tone (praise|criticism|neutral), category, literal_vi, fig_vi.
# Format: w -> (tone, cat, origin_hint, literal_override, fig_override)
# ---------------------------------------------------------------------------
CURATED_IDIOM_META: dict[str, tuple[str, str, str, str, str]] = {
    "画蛇添足": ("criticism", "cong_viec", "Điển cố Chiến Quốc Sách (战国策): người thi vẽ rắn xong trước lại vẽ thêm chân nên mất phần thưởng bình rượu.", "vẽ rắn thêm chân", "làm hỏng việc hoặc gây phản tác dụng vì thêm thắt chi tiết thừa thãi"),
    "一举两得": ("praise", "cong_viec", "Xuất xứ Tấn Thư (晋书): một hành động mà thu về hai kết quả tốt đẹp cùng lúc.", "một hành động được hai lợi ích", "một công đôi việc; một mũi tên trúng hai đích"),
    "半途而废": ("criticism", "hoc_tap", "Xuất xứ Lễ Ký · Trung Dung (礼记·中庸): đi giữa đường thì dừng lại không đi tiếp.", "đi nửa đường thì bỏ dở", "làm việc thiếu kiên trì, bỏ cuộc giữa chừng không đi đến kết quả"),
    "守株待兔": ("criticism", "triet_ly", "Ngụ ngôn Hàn Phi Tử (韩非子): bác nông dân nước Tống bỏ cày ngồi chờ thỏ tự chạy đập đầu vào gốc cây.", "ôm gốc cây đợi thỏ", "ỷ lại vào vận may tình cờ, bảo thủ không chịu nỗ lực làm việc"),
    "井底之蛙": ("criticism", "triet_ly", "Ngụ ngôn Trang Tử · Thu Thủy (庄子·秋水): con ếch ngồi dưới đáy giếng cứ tưởng bầu trời chỉ to bằng miệng giếng.", "con ếch dưới đáy giếng", "ếch ngồi đáy giếng; người có tầm nhìn hạn hẹp nhưng tự mãn"),
    "狐假虎威": ("criticism", "tinh_cach", "Điển cố Chiến Quốc Sách (战国策): con cáo đi trước hổ khiến muôn thú sợ hãi tưởng cáo có quyền uy.", "cáo mượn oai hùm", "dựa hơi, mượn thế lực của kẻ mạnh để hù dọa, bắt nạt người khác"),
    "掩耳盗铃": ("criticism", "triet_ly", "Điển cố Lã Thị Xuân Thu (吕氏春秋): kẻ trộm chuông tự bịt tai mình vì tưởng làm thế người khác cũng không nghe thấy.", "bịt tai trộm chuông", "tự lừa dối bản thân, che giấu sự thật hiển nhiên một cách ngốc nghếch"),
    "亡羊补牢": ("praise", "cuoc_song", "Điển cố Chiến Quốc Sách (战国策): mất cừu rồi mới sửa chuồng vẫn còn kịp để không mất thêm.", "mất dê mới lo làm chuồng", "biết sửa sai kịp thời sau khi gặp tổn thất thì vẫn chưa muộn"),
    "刻舟求剑": ("criticism", "triet_ly", "Ngụ ngôn Lã Thị Xuân Thu (吕氏春秋): người nước Sở khắc dấu trên mạn thuyền đang chạy để tìm thanh kiếm rơi xuống sông.", "khắc dấu mạn thuyền tìm kiếm", "cứng nhắc, máy móc, không biết linh hoạt theo sự biến đổi của hoàn cảnh"),
    "拔苗助长": ("criticism", "cong_viec", "Ngụ ngôn Mạnh Tử (孟子): người nước Tống sốt ruột kéo mạ non lên cao làm lúa chết héo.", "nhổ mạ cho nhanh lớn", "nóng vội đốt cháy giai đoạn, làm trái quy luật tự nhiên dẫn đến hỏng việc"),
    "对牛弹琴": ("criticism", "cuoc_song", "Điển cố Hoằng Minh Tập: Công Minh Nghi gảy đàn hay trước con trâu nhưng trâu vẫn thản nhiên gặm cỏ.", "đàn gảy tai trâu", "nói lý lẽ sâu sắc với người không hiểu hoặc không màng tiếp thu"),
    "塞翁失马": ("neutral", "triet_ly", "Ngụ ngôn Hoài Nam Tử (淮南子): ông lão biên ải mất ngựa nhưng ngựa lại dẫn về đàn ngựa quý.", "tái ông mất ngựa", "trong họa có phúc, trong phúc có họa; họa phúc khôn lường"),
    "愚公移山": ("praise", "cong_viec", "Ngụ ngôn Liệt Tử (列子): ông lão Ngu Công quyết chí cùng con cháu đào san hai ngọn núi lớn trước nhà.", "Ngu Công dời núi", "ý chí kiên định bền bỉ, vượt qua mọi khó khăn tưởng chừng bất khả thi"),
    "破釜沉舟": ("praise", "lich_su", "Điển cố Sử Ký (史记): Hạng Vũ cho đập nồi dìm thuyền trước trận Cự Lộc để binh sĩ quyết tử chiến thắng.", "đập nồi dìm thuyền", "quyết tâm cao độ, cắt đứt mọi đường lui để dốc toàn lực giành thắng lợi"),
    "卧薪尝胆": ("praise", "lich_su", "Điển cố Sử Ký (史记): Việt Vương Câu Tiễn nằm gai nếm mật để không quên mối nhục, cuối cùng phục quốc thành công.", "nằm gai nếm mật", "nhẫn nhục chịu khổ, nuôi chí lớn rèn luyện để phục thù hoặc thành công"),
    "三顾茅庐": ("praise", "lich_su", "Điển cố Tam Quốc Chí (三国志): Lưu Bị ba lần đích thân đến lều tranh mời Gia Cát Lượng ra giúp nước.", "ba lần đến lều tranh", "thành tâm tha thiết mời gọi người tài đức"),
    "负荆请罪": ("praise", "lich_su", "Điển cố Sử Ký (史记): Liêm Pha cởi trần vác cành gai đến nhà Lạn Tương Như xin chịu phạt vì đã hiểu lầm.", "vác roi gai chịu tội", "thành khẩn nhận lỗi và sẵn sàng chịu phạt trước người mình từng đắc tội"),
    "完璧归赵": ("praise", "lich_su", "Điển cố Sử Ký (史记): Lạn Tương Như mưu trí mang ngọc Hòa Thị Bích nguyên vẹn từ nước Tần về nước Triệu.", "mang ngọc nguyên vẹn về Triệu", "hoàn trả nguyên vẹn vật quý đã mượn hoặc hoàn thành xuất sắc sứ mệnh"),
    "四面楚歌": ("criticism", "lich_su", "Điển cố Sử Ký (史记): Hạng Vũ bị quân Hán bao vây ở Cai Hạ, bốn phía vang tiếng hát nước Sở khiến quân sĩ rã rời.", "bốn bề tiếng hát nước Sở", "rơi vào thế bị cô lập tứ phía, tuyệt vọng không còn cứu viện"),
    "指鹿为马": ("criticism", "lich_su", "Điển cố Sử Ký (史记): Triệu Cao dâng con hươu lên Tần Nhị Thế nhưng cố tình gọi là con ngựa để thử lòng bá quan.", "chỉ hươu bảo ngựa", "cố tình đổi trắng thay đen, xuyên tạc sự thật trắng trợn"),
    "纸上谈兵": ("criticism", "hoc_tap", "Điển cố Sử Ký (史记): Triệu Quát chỉ giỏi bàn binh pháp trên giấy, khi ra trận thực tế đại bại ở Trường Bình.", "bàn việc binh trên giấy", "chỉ giỏi lý thuyết suông, thiếu kinh nghiệm thực tiễn"),
    "精卫填海": ("praise", "lich_su", "Thần thoại Sơn Hải Kinh (山海经): chim Tinh Vệ ngày ngày ngậm đá cành cây thả xuống lấp biển Đông.", "chim Tinh Vệ lấp biển", "ý chí kiên cường bền bỉ, dù mục tiêu khó khăn vẫn không bao giờ bỏ cuộc"),
    "夸父逐日": ("praise", "lich_su", "Thần thoại Sơn Hải Kinh (山海经): người khổng lồ Khoa Phụ chạy đuổi theo mặt trời đến kiệt sức.", "Khoa Phụ đuổi mặt trời", "khát vọng chinh phục thiên nhiên mãnh liệt hoặc làm việc quá sức"),
    "叶公好龙": ("criticism", "tinh_cach", "Điển cố Tân Tự (新序): Diệp Công thích vẽ rồng đầy nhà, nhưng khi rồng thật xuất hiện lại sợ hãi bỏ chạy.", "Diệp Công thích rồng", "ngoài miệng tỏ ra yêu thích thứ gì đó nhưng thực chất lại sợ hãi hoặc giả tạo"),
    "买椟还珠": ("criticism", "triet_ly", "Điển cố Hàn Phi Tử (韩非子): người nước Trịnh mua hộp đựng ngọc đẹp rồi trả lại viên ngọc quý cho người bán.", "mua hộp trả ngọc", "không biết phân biệt giá trị thật, bỏ cái cốt lõi quý giá để lấy cái vỏ hào nhoáng"),
    "自相矛盾": ("criticism", "triet_ly", "Ngụ ngôn Hàn Phi Tử (韩非子): người bán giáo khoe giáo đâm thủng mọi khiên và khiên đỡ được mọi giáo.", "tự mâu thuẫn với mình", "lời nói hoặc hành động trước sau mâu thuẫn, tự phủ định lẫn nhau"),
    "滥竽充数": ("criticism", "cong_viec", "Điển cố Hàn Phi Tử (韩非子): Nam Quách tiên sinh không biết thổi sáo nhưng trà trộn vào dàn nhạc 300 người lĩnh lương.", "trà trộn thổi sáo cho đủ số", "người bất tài trà trộn vào tập thể hoặc dùng hàng kém chất lượng cho đủ số lượng"),
    "杞人忧天": ("criticism", "tinh_cach", "Ngụ ngôn Liệt Tử (列子): người nước Kỷ ngày đêm lo sợ bầu trời sập xuống không ăn không ngủ.", "người nước Kỷ lo trời sập", "lo bò trắng răng; lo lắng viển vông cho những chuyện không đáng lo"),
    "盲人摸象": ("criticism", "triet_ly", "Kinh Phật Đại Bát Niết Bàn: các người mù mỗi người sờ một bộ phận con voi rồi tranh cãi hình dáng thật của voi.", "thầy bói xem voi", "nhìn nhận phiến diện một khía cạnh nhỏ rồi suy diễn cho toàn bộ sự việc"),
    "胸有成竹": ("praise", "cong_viec", "Điển cố đời Tống về họa sĩ Văn Đồng: trước khi vẽ trúc, hình dáng cây trúc đã hiện rõ trong lòng.", "trong lòng đã có sẵn hình cây trúc", "đã chuẩn bị kế hoạch kỹ lưỡng, nắm chắc phần thắng trước khi bắt tay vào làm"),
    "望梅止渴": ("neutral", "lich_su", "Điển cố Thế Thuyết Tân Ngữ: Tào Tháo nói phía trước có rừng mơ chua để binh sĩ tiết nước bọt đỡ khát.", "nhìn mơ đỡ khát", "dùng tưởng tượng hoặc hy vọng hão huyền để tự an ủi mình"),
    "闻鸡起舞": ("praise", "hoc_tap", "Điển cố Tấn Thư (晋书): Tổ Địch và Lưu Côn nghe tiếng gà gáy liền thức dậy luyện kiếm lập chí.", "nghe gà gáy dậy múa kiếm", "chăm chỉ rèn luyện từ sớm, có chí tiến thủ lớn lao"),
    "悬梁刺股": ("praise", "hoc_tap", "Điển cố Tôn Kính buộc tóc lên xà nhà và Tô Tần lấy dùi đâm vào đùi cho tỉnh ngủ để học bài.", "buộc tóc lên xà, lấy dùi đâm đùi", "học hành vô cùng gian khổ, quyết tâm miệt mài không ngừng nghỉ"),
    "凿壁偷光": ("praise", "hoc_tap", "Điển cố Tây Kinh Tạp Ký: Khuông Hành nhà nghèo đục lỗ nhỏ trên tường mượn ánh đèn hàng xóm đọc sách.", "đục tường mượn ánh sáng", "vượt qua hoàn cảnh nghèo khó để hiếu học thành tài"),
    "囊萤映雪": ("praise", "hoc_tap", "Điển cố Xa Dận bắt đom đóm bỏ vào túi lụa và Tôn Khang mượn ánh sáng tuyết trắng để đọc sách ban đêm.", "túi đom đóm, ánh tuyết trắng", "nghèo khó nhưng vẫn say mê học hành kiên cường"),
    "程门立雪": ("praise", "hoc_tap", "Điển cố Tống Sử: Dương Thời đứng đợi ngoài tuyết dày trước cửa thầy Trình Di để xin chỉ dạy.", "đứng trong tuyết trước cửa thầy Trình", "tôn sư trọng đạo, thành tâm cầu học"),
    "韦编三绝": ("praise", "hoc_tap", "Điển cố Sử Ký: Khổng Tử đọc Kinh Dịch nhiều lần đến mức dây da buộc thẻ tre đứt ba lần.", "dây da buộc sách đứt ba lần", "đọc sách nghiền ngẫm vô cùng chăm chỉ và kỹ lưỡng"),
    "洛阳纸贵": ("praise", "hoc_tap", "Điển cố Tấn Thư: bài Tam Đô Phú của Tả Tư hay đến mức ai cũng chép lại làm giấy ở Lạc Dương tăng giá vọt.", "giấy ở Lạc Dương đắt đỏ", "tác phẩm văn học cực kỳ xuất sắc, được công chúng đón nhận nồng nhiệt"),
    "铁杵磨针": ("praise", "hoc_tap", "Truyền thuyết về nhà thơ Lý Bạch thấy bà lão mài thanh sắt to thành cây kim khâu.", "mài chày sắt thành kim", "có công mài sắt có ngày nên kim; kiên trì ắt thành công"),
    "水滴石穿": ("praise", "cong_viec", "Xuất xứ Hán Thư: giọt nước nhỏ rơi mãi một chỗ cũng đục thủng được tảng đá cứng.", "nước chảy đá mòn", "kiên trì tích lũy từng chút một sẽ làm nên việc lớn"),
    "班门弄斧": ("criticism", "tinh_cach", "Xuất xứ thơ đời Đường: múa rìu trước cửa nhà ông tổ nghề mộc Lỗ Ban.", "múa rìu qua mắt thợ", "khoe khoang tài năng kém cỏi trước mặt bậc cao thủ, chuyên gia"),
    "东施效颦": ("criticism", "tinh_cach", "Ngụ ngôn Trang Tử: cô gái xấu Đông Thi bắt chước Tây Thi nhăn mặt lại càng trông kỳ quặc.", "Đông Thi bắt chước nhăn mặt", "bắt chước mù quáng người khác mà không xét đến điều kiện của mình nên phản tác dụng"),
    "邯郸学步": ("criticism", "hoc_tap", "Ngụ ngôn Trang Tử: chàng trai nước Yên đến Hàm Đan học dáng đi đẹp, học chưa xong đã quên cả cách đi cũ phải bò về.", "đến Hàm Đan học dáng đi", "bắt chước người khác một cách mù quáng đến mức đánh mất cả bản sắc sẵn có"),
    "朝三暮四": ("criticism", "tinh_cach", "Ngụ ngôn Trang Tử: người nuôi khỉ đổi cách cho ăn sáng 3 chiều 4 thành sáng 4 chiều 3 làm đàn khỉ vui mừng.", "sáng ba chiều bốn", "hay thay đổi thất thường, đứng núi này trông núi nọ; lừa gạt bằng mánh khóe"),
    "惊弓之鸟": ("criticism", "tinh_cach", "Điển cố Chiến Quốc Sách: con chim từng bị tên bắn bị thương nên chỉ nghe tiếng dây cung bật đã hoảng sợ rơi xuống.", "chim sợ cành cong", "người từng chịu tổn thương nên hễ gặp chút động tĩnh nhỏ là hoảng loạn"),
    "兔死狐悲": ("neutral", "tinh_cam", "Xuất xứ Nguyên Khúc: thỏ chết thì cáo cũng đau buồn vì thương cảm cho đồng loại.", "thỏ chết cáo buồn", "xót thương cho người đồng cảnh ngộ gặp tai họa"),
    "螳臂当车": ("criticism", "triet_ly", "Điển cố Trang Tử: con bọ ngựa giơ hai càng cản bánh xe đang lao tới.", "châu chấu đá xe", "không tự lượng sức mình, làm việc liều lĩnh chắc chắn thất bại"),
    "鹬蚌相争": ("criticism", "triet_ly", "Điển cố Chiến Quốc Sách: cò và trai kẹp nhau không chịu nhả, cuối cùng cả hai bị ngư ông bắt gọn.", "cò trai tranh nhau", "hai bên giằng co đối đầu nhau khiến bên thứ ba ngồi không hưởng lợi"),
    "唇亡齿寒": ("neutral", "triet_ly", "Điển cố Tả Truyện (左传): môi hở thì răng lạnh, hai nước láng giềng nương tựa lẫn nhau.", "môi mất răng lạnh", "mối quan hệ mật thiết gắn bó sống còn, một bên tổn hại bên kia khó tránh liên lụy"),
    "草船借箭": ("praise", "lich_su", "Điển cố Tam Quốc Diễn Nghĩa: Gia Cát Lượng dùng thuyền rơm trong sương mù mượn hơn 10 vạn mũi tên của Tào Tháo.", "thuyền cỏ mượn tên", "mưu trí linh hoạt, tận dụng sức lực của đối phương để phục vụ mục tiêu của mình"),
    "乐不思蜀": ("criticism", "lich_su", "Điển cố Tam Quốc Chí: Lưu Thiện mất nước sang nước Ngụy ăn chơi vui vẻ đến mức không nhớ quê cũ đất Thục.", "vui quên cả nước Thục", "mải mê hưởng lạc nơi đất khách đến mức quên cội nguồn, quên trách nhiệm"),
    "刮目相看": ("praise", "tinh_cam", "Điển cố Tam Quốc Chí: Lỗ Túc kinh ngạc trước sự tiến bộ vượt bậc của Lã Mông nên phải dụi mắt nhìn lại.", "dụi mắt nhìn lại", "phải nhìn nhận, đánh giá lại ai đó bằng con mắt hoàn toàn mới vì họ tiến bộ vượt bậc"),
    "鞠躬尽瘁": ("praise", "cong_viec", "Xuất xứ Hậu Xuất Sư Biểu của Gia Cát Lượng: cúi mình tận tụy dốc hết tâm sức cho đến lúc chết.", "tận tụy hết lòng hết sức", "cống hiến không mệt mỏi, tận tâm tận lực vì sự nghiệp chung"),
    "桃园结义": ("praise", "lich_su", "Điển cố Tam Quốc Diễn Nghĩa: Lưu Bị, Quan Vũ, Trương Phi kết nghĩa anh em sinh tử tại vườn đào.", "kết nghĩa vườn đào", "tình huynh đệ kết nghĩa keo sơn, đồng cam cộng khổ"),
    "东山再起": ("praise", "lich_su", "Điển cố Tấn Thư: Tạ An ẩn cư ở Đông Sơn sau lại tái xuất làm tể tướng lập công lớn.", "từ Đông Sơn trở lại", "gây dựng lại sự nghiệp, khôi phục vị thế sau khi từng thất bại hoặc ẩn dật"),
    "世外桃源": ("praise", "thien_nhien", "Xuất xứ Đào Hoa Nguyên Ký của Đào Uyên Minh: ngôi làng hoa đào thanh bình tách biệt hoàn toàn với chiến loạn.", "vườn đào ngoài thế tục", "chốn tiên cảnh thanh bình lý tưởng, tránh xa xô bồ thế sự"),
    "走马观花": ("criticism", "hoc_tap", "Xuất xứ thơ Mạnh Giao đời Đường: cưỡi ngựa phóng nhanh ngắm hoa dọc đường.", "cưỡi ngựa xem hoa", "xem xét, tìm hiểu sự việc một cách hời hợt, qua loa đại khái"),
    "破镜重圆": ("praise", "tinh_cam", "Điển cố đời Trần: Từ Đức Ngôn và công chúa Lạc Xương đập đôi chiếc gương làm tin, sau loạn lạc tìm lại được nhau.", "gương vỡ lại lành", "vợ chồng hoặc đôi lứa sau khi chia ly, rạn nứt lại sum họp hạnh phúc như xưa"),
    "青梅竹马": ("praise", "tinh_cam", "Xuất xứ thơ Trường Can Hành của Lý Bạch: hai đứa trẻ cùng chơi ngựa tre, ném quả mơ xanh từ thuở bé.", "thanh mai trúc mã", "tình cảm gắn bó hồn nhiên giữa đôi nam nữ quen biết từ thuở nhỏ"),
    "高山流水": ("praise", "tinh_cam", "Điển cố Bá Nha và Chung Tử Kỳ: tiếng đàn tả núi cao nước chảy chỉ có tri âm mới thấu hiểu.", "núi cao nước chảy", "tình bạn tri âm tri kỷ hiếm có hoặc âm nhạc tuyệt diệu"),
    "一诺千金": ("praise", "tinh_cach", "Điển cố Sử Ký về Quý Bố nước Sở: một lời hứa của ông đáng giá nghìn vàng.", "một lời hứa đáng nghìn vàng", "giữ chữ tín tuyệt đối, nói lời giữ lấy lời"),
    "退避三舍": ("neutral", "lich_su", "Điển cố Tả Truyện: Trùng Nhĩ giữ lời hứa rút quân ba xá (90 dặm) để tạ ơn vua Sở trước khi giao chiến.", "lùi lại ba xá", "chủ động nhượng bộ, lùi bước để tránh xung đột trực diện"),
    "孟母三迁": ("praise", "hoc_tap", "Điển cố Liệt Nữ Truyện: mẹ Mạnh Tử ba lần chuyển nhà để chọn môi trường giáo dục tốt nhất cho con.", "mẹ Mạnh Tử ba lần dời nhà", "tầm quan trọng của môi trường sống đối với sự trưởng thành và học hành của con cái"),
    "黄粱一梦": ("neutral", "triet_ly", "Truyền kỳ đời Đường: chàng thư sinh Lư Sinh mơ một đời vinh hoa phú quý, tỉnh dậy nồi kê vàng vẫn chưa chín.", "giấc mộng kê vàng", "mộng công danh phú quý ngắn ngủi, hư ảo thoáng qua"),
    "沧海桑田": ("neutral", "thien_nhien", "Điển cố Thần Tiên Truyện: biển xanh biến thành ruộng dâu, ruộng dâu lại thành biển cả.", "bãi bể nương dâu", "sự biến đổi to lớn, thăng trầm dữ dội của thời gian và cuộc đời"),
    "雪中送炭": ("praise", "tinh_cam", "Xuất xứ thơ Phạm Thành Đại đời Tống: tặng than sưởi ấm giữa trời tuyết lạnh.", "tặng than giữa trời tuyết", "giúp đỡ kịp thời và quý giá nhất ngay lúc người khác gặp hoạn nạn khó khăn"),
    "锦上添花": ("praise", "cuoc_song", "Xuất xứ thơ đời Tống: thêu thêm hoa đẹp lên tấm gấm vốn đã lộng lẫy.", "thêu hoa trên gấm", "tốt lại càng thêm tốt, đẹp lại càng rực rỡ hơn"),
    "井井有条": ("praise", "cong_viec", "Xuất xứ Tuân Tử (荀子): sắp xếp đâu ra đấy, mạch lạc rõ ràng.", "ngăn nắp như ô giếng", "công việc, đồ đạc được sắp xếp cực kỳ gọn gàng, ngăn nắp và khoa học"),
    "一丝不苟": ("praise", "cong_viec", "Xuất xứ Nho Lâm Ngoại Sử: làm việc cẩn trọng đến từng sợi tơ nhỏ nhất không hề cẩu thả.", "một sợi tơ cũng không cẩu thả", "làm việc cực kỳ tỉ mỉ, nghiêm túc và chuẩn xác trong từng chi tiết"),
    "持之以恒": ("praise", "hoc_tap", "Xuất xứ gia huấn Tăng Quốc Phiên đời Thanh: giữ vững nỗ lực bền bỉ không gián đoạn.", "kiên trì bền bỉ", "kiên trì theo đuổi mục tiêu lâu dài không bỏ cuộc"),
    "坚持不懈": ("praise", "cong_viec", "Xuất xứ Thanh Sử Cảo: giữ vững chí hướng không một phút buông lơi.", "kiên trì không lơi lỏng", "nỗ lực bền bỉ đến cùng, không chùn bước trước gian nan"),
    "锲而不舍": ("praise", "hoc_tap", "Xuất xứ Tuân Tử · Khuyến Học: kiên trì đục đẽo không ngừng thì ngay cả kim loại đá cứng cũng khắc được.", "chạm khắc không ngừng nghỉ", "bền chí kiên trì học tập và làm việc đến khi thành công"),
    "百折不挠": ("praise", "tinh_cach", "Xuất xứ Hán Bi: trải qua trăm lần gãy gập thất bại vẫn không chịu khuất phục.", "trăm lần vấp ngã không sờn lòng", "ý chí sắt đá, không lùi bước trước muôn vàn nghịch cảnh"),
    "脚踏实地": ("praise", "cong_viec", "Xuất xứ thơ Thiệu Ung đời Tống: bước chân đạp vững chắc trên mặt đất.", "chân chạm đất vững vàng", "làm việc thiết thực, nghiêm túc, chắc chắn từng bước không ảo tưởng"),
    "实事求是": ("praise", "cong_viec", "Xuất xứ Hán Thư (汉书): xuất phát từ sự thật khách quan để tìm ra chân lý quy luật.", "từ sự thật tìm chân lý", "làm việc khách quan, trung thực, tôn trọng thực tế"),
    "温故知新": ("praise", "hoc_tap", "Xuất xứ Luận Ngữ (论语): ôn tập lại kiến thức cũ để lĩnh hội hiểu biết mới.", "ôn cũ biết mới", "ôn luyện kiến thức cũ thường xuyên để rút ra nhận thức mới sâu sắc hơn"),
    "循循善诱": ("praise", "hoc_tap", "Xuất xứ Luận Ngữ (论语): Nhan Hồi khen Khổng Tử dẫn dắt học trò từng bước khéo léo.", "dẫn dắt khéo léo từng bước", "phương pháp giảng dạy, chỉ bảo bài bản và truyền cảm hứng"),
    "因材施教": ("praise", "hoc_tap", "Tư tưởng giáo dục của Khổng Tử: căn cứ vào năng lực và tính cách từng học trò để dạy phù hợp.", "tùy năng lực mà giảng dạy", "cá nhân hóa phương pháp giáo dục theo sở trường từng người"),
    "水落石出": ("neutral", "triet_ly", "Xuất xứ Túy Ông Đình Ký của Âu Dương Tu: mùa đông nước cạn để lộ những tảng đá dưới lòng suối.", "nước rút đá lộ", "chân tướng sự việc cuối cùng đã sáng tỏ hoàn toàn"),
    "名副其实": ("praise", "cuoc_song", "Xuất xứ Hán Thư: danh tiếng hoàn toàn xứng đáng với thực chất bên trong.", "danh xứng với thực", "đúng như danh tiếng đồn đại, không hề thổi phồng"),
    "实至名归": ("praise", "cong_viec", "Xuất xứ Lễ Ký: khi thực lực và thành tựu đủ lớn, danh tiếng tự khắc sẽ tìm đến.", "thực lực đến thì danh vọng về", "có tài năng và thành quả thực sự thì danh tiếng tự nhiên xứng đáng"),
    "一鸣惊人": ("praise", "lich_su", "Điển cố Sử Ký về Tề Uy Vương: chim ba năm không hót, hễ cất tiếng là làm chấn động thiên hạ.", "một tiếng hót làm kinh ngạc mọi người", "bình thường trầm lặng nhưng khi ra tay liền lập thành tích chấn động"),
    "杯弓蛇影": ("criticism", "tinh_cach", "Điển cố Phong Tục Thông: khách thấy bóng cây cung phản chiếu trong chén rượu tưởng là con rắn mà sinh bệnh.", "bóng cung trong chén tưởng rắn", "đa nghi quá mức, tự dọa mình bởi những điều tưởng tượng không có thật"),
    "一箭双雕": ("praise", "lich_su", "Điển cố Bắc Sử: danh tướng Trưởng Tôn Thịnh bắn một mũi tên xuyên trúng hai con chim điêu.", "một mũi tên hạ hai chim điêu", "một hành động đạt được hai mục tiêu lớn cùng lúc"),
    "马马虎虎": ("criticism", "cong_viec", "Giai thoại dân gian về họa sĩ vẽ đầu hổ thân ngựa qua loa đại khái.", "ngựa ngựa hổ hổ", "qua loa đại khái, cẩu thả không cẩn thận; cũng dùng nghĩa tạm tạm"),
    "入乡随俗": ("praise", "cuoc_song", "Xuất xứ Trang Tử: đến vùng đất nào thì tôn trọng và hòa nhập theo phong tục nơi đó.", "nhập gia tùy tục", "tôn trọng và thích nghi với văn hóa, thói quen của môi trường mới"),
    "自力更生": ("praise", "cong_viec", "Xuất xứ văn ngôn hiện đại: tự dựa vào sức lực bản thân để xây dựng và phát triển.", "tự lực cánh sinh", "tự chủ độc lập, không ỷ lại vào sự giúp đỡ bên ngoài"),
    "一帆风顺": ("praise", "cuoc_song", "Xuất xứ thơ đời Đường: cánh buồm gặp gió thuận lướt êm trên sóng.", "thuận buồm xuôi gió", "mọi việc diễn ra suôn sẻ, trôi chảy không gặp trở ngại"),
    "心想事成": ("praise", "cuoc_song", "Lời chúc cát tường truyền thống Trung Hoa: trong lòng ước gì thì sự việc thành tựu như ý.", "vạn sự như ý, cầu được ước thấy", "mọi ước nguyện đều trở thành hiện thực"),
    "不可思议": ("neutral", "triet_ly", "Xuất xứ kinh Phật Duy Ma Cật: huyền diệu vượt quá sức suy nghĩ và ngôn từ diễn tả.", "không thể nghĩ bàn", "kỳ diệu, khó tin hoặc khó lý giải nổi"),
    "莫名其妙": ("criticism", "cuoc_song", "Xuất xứ Thanh sử: không sao gọi tên hay hiểu nổi sự kỳ quặc của sự việc.", "không rõ nguyên do", "kỳ quặc, khó hiểu, vô lý không biết đâu mà lần"),
    "理所当然": ("neutral", "triet_ly", "Xuất xứ Chu Dịch chú giải: xét theo đạo lý thì đương nhiên phải như vậy.", "lẽ đương nhiên", "điều hiển nhiên hợp lẽ phải"),
    "无能为力": ("criticism", "cong_viec", "Xuất xứ Chiến Quốc Sách: không có đủ sức lực để xoay chuyển tình thế.", "lực bất tòng tâm", "bất lực, không thể giúp đỡ hay thay đổi được gì"),
    "一目了然": ("praise", "hoc_tap", "Xuất xứ Chu Tử Ngữ Loại: chỉ cần liếc mắt một cái là hiểu thấu toàn bộ.", "nhìn thoáng qua hiểu ngay", "rất rõ ràng, mạch lạc, dễ nhận biết ngay lập tức"),
    "脱颖而出": ("praise", "lich_su", "Điển cố Sử Ký về Mao Toại: chiếc dùi nhọn để trong túi vải chắc chắn sẽ đâm xuyên mũi nhọn lộ ra ngoài.", "mũi dùi xuyên thủng túi lộ ra", "tài năng xuất chúng nổi bật hẳn lên giữa đám đông"),
    "一举成名": ("praise", "hoc_tap", "Xuất xứ sử sách khoa cử: chỉ một kỳ thi hay một lần hành động đã nổi danh thiên hạ.", "một bước thành danh", "nhanh chóng nổi tiếng nhờ một thành công vang dội"),
    "得不偿失": ("criticism", "cong_viec", "Xuất xứ Tống sử: phần thu được không đủ bù đắp tổn thất phải bỏ ra.", "được chẳng bù mất", "lợi bất cập hại, cái mất lớn hơn cái được"),
    "事半功倍": ("praise", "cong_viec", "Xuất xứ Mạnh Tử: bỏ ra nửa công sức mà thu về hiệu quả gấp đôi.", "công một nửa, hiệu quả gấp đôi", "làm việc thông minh đúng phương pháp nên rất hiệu quả"),
    "事倍功半": ("criticism", "cong_viec", "Xuất xứ Lễ Ký: bỏ công sức gấp đôi nhưng hiệu quả chỉ được một nửa.", "công gấp đôi, hiệu quả một nửa", "tốn nhiều công sức nhưng phương pháp kém nên kết quả ít ỏi"),
    "迫不及待": ("neutral", "tinh_cam", "Xuất xứ tiểu thuyết Minh - Thanh: nôn nóng gấp gáp đến mức không thể chờ đợi thêm nữa.", "nóng lòng không đợi nổi", "háo hức, sốt ruột muốn làm ngay lập tức"),
    "情不自禁": ("neutral", "tinh_cam", "Xuất xứ Thế Thuyết Tân Ngữ: tình cảm dâng trào không sao kìm nén nổi.", "tình cảm khó kìm nén", "không thể kiềm chế được cảm xúc bộc phát tự nhiên"),
    "微不足道": ("neutral", "cuoc_song", "Xuất xứ văn ngôn cổ: nhỏ bé đến mức không đáng nhắc tới.", "nhỏ bé không đáng kể", "chuyện vặt vãnh, tầm thường không đáng bận tâm"),
    "雪上加霜": ("criticism", "cuoc_song", "Xuất xứ Ngũ Đăng Hội Nguyên: trên tuyết lại rơi thêm sương giá buốt.", "trên tuyết thêm sương", "họa vô đơn chí; đã khó khăn lại gặp thêm tai họa chồng chất"),
    "画龙点睛": ("praise", "lich_su", "Điển cố danh họa Trương Tăng Do đời Lương: chấm hai con ngươi vào mắt rồng vẽ trên tường thì rồng hóa thật bay lên trời.", "vẽ rồng điểm mắt", "thêm một chi tiết đắt giá ở điểm mấu chốt khiến cả tác phẩm hay bài nói trở nên sống động"),
    "狐疑不决": ("criticism", "tinh_cach", "Tương truyền loài cáo rất đa nghi khi qua sông băng.", "nghi ngờ chần chừ như cáo", "do dự, nghi ngại mãi không dám đưa ra quyết định"),
    "顺理成章": ("praise", "triet_ly", "Xuất xứ Chu Tử Ngữ Loại: viết văn hay làm việc thuận theo mạch lý tự nhiên thành bài.", "thuận lý thành chương", "diễn ra hợp tình hợp lý, tự nhiên như lẽ tất yếu"),
    "大公无私": ("praise", "tinh_cach", "Xuất xứ Hán sử: hoàn toàn vì lợi ích chung, không mảy may tư lợi cá nhân.", "chí công vô tư", "công minh chính trực, đặt lợi ích tập thể lên trên hết"),
    "见义勇为": ("praise", "tinh_cach", "Xuất xứ Luận Ngữ (论语): thấy việc nghĩa liền dũng cảm đứng ra làm.", "thấy việc nghĩa dũng cảm làm", "dũng cảm bảo vệ lẽ phải và cứu giúp người gặp nạn"),
    "全力以赴": ("praise", "cong_viec", "Xuất xứ Thanh sử: dồn toàn bộ sức lực tâm trí lao vào thực hiện.", "dốc toàn lực thực hiện", "cố gắng hết mình không giữ lại chút sức nào"),
    "一视同仁": ("praise", "tinh_cach", "Xuất xứ Nguyên Đạo của Hàn Dũ đời Đường: đối xử nhân ái bình đẳng với tất cả mọi người.", "nhìn nhận bình đẳng như nhau", "đối xử công bằng, không phân biệt thân sơ sang hèn"),
    "同甘共苦": ("praise", "tinh_cam", "Xuất xứ Chiến Quốc Sách: cùng hưởng ngọt bùi, cùng chia sẻ đắng cay.", "đồng cam cộng khổ", "gắn bó thủy chung trong cả lúc vinh hoa lẫn khi hoạn nạn"),
    "不屈不挠": ("praise", "tinh_cach", "Xuất xứ Hán Thư: kiên cường bất khuất, không chịu cong mình trước áp lực.", "bất khuất không khuất phục", "tinh thần kiên định, không đầu hàng trước thế lực hay gian khó"),
    "任劳任怨": ("praise", "cong_viec", "Xuất xứ Hán Thư: sẵn sàng gánh vác việc nặng nhọc mà không hề oán thán.", "chịu khó chịu khổ không oán trách", "tận tụy cống hiến, không ngại vất vả hay thiệt thòi"),
    "博大精深": ("praise", "hoc_tap", "Xuất xứ Minh sử: kiến thức hay nền văn hóa vừa rộng lớn bao la vừa sâu sắc tinh tế.", "rộng lớn và sâu sắc", "phong phú, uyên bác, mang chiều sâu tư tưởng lớn"),
    "精益求精": ("praise", "cong_viec", "Xuất xứ Luận Ngữ (论语): đã tinh xảo rồi vẫn tiếp tục mài giũa cho hoàn mỹ hơn nữa.", "đã giỏi còn cầu hoàn mỹ hơn", "không ngừng hoàn thiện chất lượng công việc và trình độ bản thân"),
    "高瞻远瞩": ("praise", "cong_viec", "Xuất xứ Hán Thư: đứng trên cao nhìn ra xa rộng.", "nhìn xa trông rộng", "có tầm nhìn chiến lược sâu rộng, dự đoán tốt tương lai"),
    "未雨绸缪": ("praise", "cong_viec", "Xuất xứ Kinh Thi (诗经): chim chằng chịt sửa tổ từ trước khi trời đổ mưa.", "lo sửa tổ trước khi trời mưa", "chủ động phòng ngừa và chuẩn bị kỹ lưỡng trước khi rủi ro xảy ra"),
    "居安思危": ("praise", "triet_ly", "Xuất xứ Tả Truyện (左传): sống trong cảnh thái bình vẫn luôn cảnh giác nghĩ đến lúc nguy nan.", "ở yên nghĩ tới lúc nguy", "luôn giữ tinh thần cảnh giác, không chủ quan khi mọi thứ đang thuận lợi"),
    "厚积薄发": ("praise", "hoc_tap", "Xuất xứ Tô Thức đời Tống: tích lũy kiến thức thật dày dặn rồi mới bộc lộ tinh hoa ra ngoài.", "tích lũy dày, phát tiết tinh gọn", "chuẩn bị nền tảng vững chắc lâu dài để đạt thành tựu chín muồi"),
    "抛砖引玉": ("praise", "cuoc_song", "Điển cố đời Đường: nhà thơ Thường Kiến viết câu thơ đơn giản để mời Triệu Hỗ viết tiếp bài thơ tuyệt tác.", "ném gạch nhử ngọc", "lời khiêm tốn: nêu ý kiến sơ sài của mình để khơi gợi những ý kiến hay hơn từ mọi người"),
    "笨鸟先飞": ("praise", "hoc_tap", "Xuất xứ Nguyên Khúc: con chim bay chậm biết tự cất cánh sớm hơn đàn để không bị tụt lại.", "chim chậm bay trước", "biết mình còn yếu nên chủ động cố gắng và bắt đầu sớm hơn người khác"),
    "熟能生巧": ("praise", "hoc_tap", "Xuất xứ Âu Dương Tu (Mại Du Ông): luyện tập thuần thục tự khắc sinh ra kỹ xảo điêu luyện.", "quen tay sinh khéo léo", "trăm hay không bằng tay quen; thực hành nhiều sẽ trở nên thành thạo"),
    "一尘不染": ("praise", "cuoc_song", "Xuất xứ kinh Phật & thơ đời Đường: sạch bóng không dính một hạt bụi trần.", "không dính một hạt bụi", "cực kỳ sạch sẽ tinh tươm; hoặc phẩm chất thanh liêm trong sạch"),
    "井然有序": ("praise", "cong_viec", "Xuất xứ văn ngôn cổ: sắp xếp gọn gàng theo đúng trình tự ngay ngắn.", "ngăn nắp có trật tự", "mọi thứ vận hành trật tự, quy củ, không hề lộn xộn"),
    "一举一动": ("neutral", "cuoc_song", "Xuất xứ văn ngôn cổ: từng hành động, từng cử chỉ nhỏ nhất.", "nhất cử nhất động", "mọi cử chỉ và hành vi của một người"),
    "一如既往": ("neutral", "cuoc_song", "Xuất xứ văn học hiện đại: hoàn toàn giống hệt như trước đây không thay đổi.", "vẫn như trước đây", "giữ nguyên thái độ, phong độ hoặc tình cảm như xưa"),
}


# ---------------------------------------------------------------------------
# Noise & Cleaning helpers for CVDICT + zhvi
# ---------------------------------------------------------------------------
NOISE_PATTERNS = [
    re.compile(r"^(biến thể|cách viết|dạng|từ)\s+(cũ\s+)?(của|thay thế|khác|viết tắt|đồng nghĩa)", re.I),
    re.compile(r"\bbiến thể (cũ )?của\b", re.I),
    re.compile(r"^(xem|tham khảo|cũng như|giống như|tương tự|cũng được viết|cũng viết là)\b", re.I),
    re.compile(r"^(CL|LT|lượng từ)\s*[:：]", re.I),
    re.compile(r"^dùng trong\s+", re.I),
    re.compile(r"^viết tắt của\s+", re.I),
    re.compile(r"^họ\s+[A-ZÀ-Ỹ]", re.U),
    re.compile(r"^họ$", re.I),
    re.compile(r"^tên (cũ |cổ )?của\s+", re.I),
]

POS_HINT_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\((động từ|ngoại động từ|nội động từ)\b", re.I), "Động từ"),
    (re.compile(r"\((danh từ|tên riêng)\b", re.I), "Danh từ"),
    (re.compile(r"\((tính từ)\b", re.I), "Tính từ"),
    (re.compile(r"\((phó từ)\b", re.I), "Phó từ"),
    (re.compile(r"\((giới từ)\b", re.I), "Giới từ"),
    (re.compile(r"\((liên từ)\b", re.I), "Liên từ"),
    (re.compile(r"\((trợ từ)\b", re.I), "Trợ từ"),
    (re.compile(r"\((lượng từ)\b", re.I), "Lượng từ"),
    (re.compile(r"\((đại từ)\b", re.I), "Đại từ"),
    (re.compile(r"\((bổ ngữ[^)]*)\)", re.I), "Bổ ngữ"),
    (re.compile(r"\((thán từ)\b", re.I), "Thán từ"),
    (re.compile(r"\((thành ngữ|tục ngữ|ngạn ngữ)\b", re.I), "Thành ngữ"),
    (re.compile(r"\((hậu tố|tiền tố)[^)]*\)", re.I), "Phụ tố"),
]


def is_noise_gloss(g: str) -> bool:
    s = g.strip()
    if not s or len(s) <= 1:
        return True
    for pat in NOISE_PATTERNS:
        if pat.search(s):
            return True
    # Pure Hanzi/pinyin reference with almost no Vietnamese
    if re.match(r"^[\u4e00-\u9fff|\[\]A-Za-z0-9\s,;()]+$", s) and not has_vi_diacritics(s) and len(s.split()) <= 2:
        if any(is_cjk(c) for c in s):
            return True
    return False


def clean_gloss(raw: str) -> tuple[str, str]:
    """Return (cleaned_gloss, extracted_pos_hint)."""
    s = raw.strip()
    if not s:
        return "", ""
    pos_hint = ""
    for pat, pos_label in POS_HINT_PATTERNS:
        if pat.search(s):
            pos_hint = pos_label
            break
    # Strip bracketed pinyin citations like [hui2 lai5]
    s = re.sub(r"\[[A-Za-z0-9üÜ:\s,'·-]+\]", "", s)
    # Simplify Traditional|Simplified inline pairs: 回來|回来 -> 回来
    s = re.sub(r"[\u4e00-\u9fff]+\|([\u4e00-\u9fff]+)", r"\1", s)
    # Strip redundant "(ngoại động từ hoặc nội động từ)" / "(hình thức kết hợp)" / "(tiếng Anh)"
    s = re.sub(r"\((ngoại động từ hoặc nội động từ|động từ|danh từ|tính từ|phó từ|giới từ|liên từ|trợ từ|lượng từ|đại từ|thán từ|hình thức kết hợp|từ mượn)\)", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" ;/,-:")
    if s.endswith(".") and not s.endswith("v.v."):
        s = s.rstrip(".")
    # Strip empty parens
    s = re.sub(r"\(\s*\)", "", s).strip(" ;/,-:")
    return s, pos_hint


def infer_pos_from_vi(vi: str, fallback: str = "") -> str:
    low = vi.lower().strip()
    if not low:
        return fallback
    if low.startswith(("sự ", "cái ", "chiếc ", "người ", "bệnh ", "cây ", "con ", "loài ", "nghề ", "môn ", "khu ", "nhà ", "nước ", "đồ ", "máy ", "thành phố", "tỉnh ")):
        return "Danh từ"
    if low.startswith(("làm ", "bị ", "được ", "đi ", "chạy ", "ăn ", "uống ", "nói ", "viết ", "đọc ", "xem ", "mua ", "bán ", "mở ", "đóng ", "gây ", "tạo ", "gửi ", "nhận ", "dùng ", "giúp ", "giữ ", "đưa ", "chuyển ", "thay ", "biến ", "phát ", "tăng ", "giảm ", "cắt ", "đánh ", "đập ", "bắt ", "lấy ", "đặt ", "mang ", "kéo ", "đẩy ", "trả ", "học ", "dạy ")):
        return "Động từ"
    if low.startswith(("rất ", "khá ", "dễ ", "khó ", "đẹp ", "xấu ", "lớn ", "nhỏ ", "cao ", "thấp ", "nhanh ", "chậm ", "mạnh ", "yếu ", "sạch ", "bẩn ", "giàu ", "nghèo ", "vui ", "buồn ", "nóng ", "lạnh ")):
        return "Tính từ"
    return fallback


def truncate_clean(s: str, max_len: int = 88) -> str:
    if len(s) <= max_len:
        return s
    cut = s[:max_len]
    for sep in (";", ",", " "):
        idx = cut.rfind(sep)
        if idx >= max_len // 2:
            return cut[:idx].strip(" ;,.")
    return cut.strip(" ;,.")


# ---------------------------------------------------------------------------
# Data Loading
# ---------------------------------------------------------------------------
def load_base_shards() -> dict[str, dict[str, Any]]:
    base: dict[str, dict[str, Any]] = {}
    for sp in sorted(SHARDS_DIR.glob("*.json")):
        with sp.open("r", encoding="utf-8") as f:
            d = json.load(f)
        for w, obj in d.items():
            pos0 = ""
            pdefs = obj.get("pos_defs") or []
            if pdefs and isinstance(pdefs[0], dict):
                pos0 = pdefs[0].get("pos", "")
            base[w] = {
                "rank": obj.get("rank", 999999),
                "hsk": obj.get("hsk", ""),
                "tr": obj.get("tr", w),
                "py": obj.get("py", ""),
                "pys": obj.get("pys") or ([obj.get("py", "")] if obj.get("py") else []),
                "hv": obj.get("hv", ""),
                "pos": pos0,
            }
    return base


def load_hsk_pos_map() -> dict[str, list[str]]:
    p = CACHE_DIR / "complete.min.json"
    out: dict[str, list[str]] = {}
    if not p.exists():
        return out
    with p.open("r", encoding="utf-8") as f:
        arr = json.load(f)
    for row in arr:
        w = row.get("s", "")
        pos_codes = row.get("p") or []
        if w and pos_codes:
            mapped = []
            for code in pos_codes:
                vi_p = POS_MAP_VI.get(code, "")
                if vi_p and vi_p not in mapped:
                    mapped.append(vi_p)
            if mapped:
                out[w] = mapped
    return out


def load_hv_maps(zv_rows: list[Any]) -> dict[str, str]:
    hv_char: dict[str, str] = {}
    # 1. kVietnamese.json
    kv_path = CACHE_DIR / "kVietnamese.json"
    if kv_path.exists():
        with kv_path.open("r", encoding="utf-8") as f:
            kv = json.load(f)
        for ch, vals in kv.items():
            if len(ch) == 1 and isinstance(vals, list) and vals:
                hv_char[ch] = vals[0].strip().upper()
    # 2. zhvi single-char Hán Việt (often cleaner standard Hán Việt than kVietnamese Nôm!)
    for r in zv_rows:
        simp = r[1]
        hv = r[4].strip() if len(r) > 4 and isinstance(r[4], str) else ""
        if len(simp) == 1 and hv:
            first = re.split(r"[、,;；/]+", hv)[0].strip()
            if first:
                hv_char[simp] = first.upper()
                if len(r[0]) == 1:
                    hv_char[r[0]] = first.upper()
    # 3. sinoViet-overrides.json (highest priority)
    ov_path = CACHE_DIR / "sinoViet-overrides.json"
    if ov_path.exists():
        with ov_path.open("r", encoding="utf-8") as f:
            ov = json.load(f)
        for ch, vals in ov.items():
            if isinstance(vals, list) and vals:
                hv_char[ch] = vals[0].strip().upper()
    return hv_char


def compose_hv(word: str, zv_hv: str, hv_char: dict[str, str]) -> str:
    if zv_hv:
        first = re.split(r"[、,;；/]+", zv_hv.strip())[0].strip()
        if first and len(first.split()) >= sum(1 for c in word if is_cjk(c)) - 1:
            return first.upper()
    parts = []
    for ch in word:
        if is_cjk(ch):
            v = hv_char.get(ch, "")
            if v:
                parts.append(v)
        elif ch in "，,":
            if parts:
                parts[-1] = parts[-1] + ","
    return " ".join(parts)


def parse_cvdict() -> tuple[dict[str, list[tuple[str, str, list[str]]]], list[tuple[str, str, str, list[str]]]]:
    by_simp: dict[str, list[tuple[str, str, list[str]]]] = defaultdict(list)
    idiom_rows: list[tuple[str, str, str, list[str]]] = []
    cv_path = CACHE_DIR / "CVDICT.u8"
    line_re = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/\s*$")
    with cv_path.open("r", encoding="utf-8") as f:
        for line in f:
            if not line or line[0] == "#":
                continue
            m = line_re.match(line.strip())
            if not m:
                continue
            tr, simp, py_num, defs_raw = m.groups()
            py_marked = numeric_pinyin_to_marked(py_num)
            defs = [d.strip() for d in defs_raw.split("/") if d.strip()]
            if not defs:
                continue
            by_simp[simp].append((tr, py_marked, defs))
            low = defs_raw.lower()
            if any(k in low for k in ("thành ngữ", "tục ngữ", "ngạn ngữ", "quán dụng ngữ")):
                idiom_rows.append((tr, simp, py_marked, defs))
    return by_simp, idiom_rows


def parse_zhvi() -> tuple[list[Any], dict[str, list[tuple[str, str, str, str, list[str] | None]]]]:
    zv_path = CACHE_DIR / "zhvi.js"
    with zv_path.open("r", encoding="utf-8") as f:
        raw = f.read()
    arr = json.loads(raw[raw.find("["):raw.rfind("]") + 1])
    by_simp: dict[str, list[tuple[str, str, str, str, list[str] | None]]] = defaultdict(list)
    for r in arr:
        if len(r) < 4:
            continue
        tr = r[0] or ""
        simp = r[1] or tr
        py = (r[2] or "").strip()
        vi = (r[3] or "").strip()
        hv = (r[4] or "").strip() if len(r) > 4 else ""
        ex = r[6] if len(r) > 6 and isinstance(r[6], list) and len(r[6]) == 2 and r[6][0] and r[6][1] else None
        by_simp[simp].append((tr, py, vi, hv, ex))
    return arr, by_simp


# ---------------------------------------------------------------------------
# BUILDER 1: data/dict_v8/polysemy_deep.json (<= 6.5 MB)
# ---------------------------------------------------------------------------
def build_polysemy_deep(
    base_words: dict[str, dict[str, Any]],
    cv_by_simp: dict[str, list[tuple[str, str, list[str]]]],
    zv_by_simp: dict[str, list[tuple[str, str, str, str, list[str] | None]]],
    hsk_pos_map: dict[str, list[str]],
) -> dict[str, Any]:
    entries: dict[str, Any] = {}
    curated_count = 0

    # 1. Insert ALL 150 CURATED_POLYSEMY_CORE entries first (highest fidelity!)
    for w, (pys, senses_spec) in CURATED_POLYSEMY_CORE.items():
        s_list = []
        for pos, py, dom, vi, phrases in senses_spec:
            s_list.append({
                "pos": pos,
                "py": py,
                "dom": dom,
                "vi": vi,
                "phrases": [[cn, pvi] for cn, pvi in phrases],
            })
        entries[w] = {
            "curated": True,
            "pys": pys,
            "senses": s_list,
        }
        curated_count += 1

    # 2. Extract ALL remaining base words (from 72,000 shards) with >= 3 distinct real senses
    mined_candidates: list[tuple[int, str, dict[str, Any]]] = []
    for w, binfo in base_words.items():
        if w in entries:
            continue

        # Collect all readings (polyphones) & raw senses with reading/POS association
        pys_seen: list[str] = []
        pys_lower: set[str] = set()

        def py_key(p: str) -> str:
            return re.sub(r"\s+", "", p.strip().lower())

        def add_py(p: str) -> str:
            p = re.sub(r"\s+", " ", p.strip())
            pk = py_key(p)
            if p and pk not in pys_lower:
                pys_lower.add(pk)
                pys_seen.append(p)
            return p

        if binfo["py"]:
            add_py(binfo["py"])
        for bp in binfo["pys"]:
            add_py(bp)

        raw_items: list[tuple[str, str, str]] = []  # (gloss_clean, pos_hint, py)
        noise_backup: list[tuple[str, str, str]] = []

        # CVDICT entries (richest sense granularity!)
        for _tr, py_m, defs in cv_by_simp.get(w, []):
            py_clean = add_py(py_m)
            for d in defs:
                # Split on ; or ； when multiple distinct glosses are packed into one /.../ segment
                subparts = re.split(r"[;；]", d)
                for sp in subparts:
                    cleaned, pos_h = clean_gloss(sp)
                    if not cleaned:
                        continue
                    if is_noise_gloss(cleaned):
                        noise_backup.append((cleaned, pos_h, py_clean))
                    else:
                        raw_items.append((cleaned, pos_h, py_clean))

        # zhvi entries (supplement additional clean Vietnamese senses!)
        for _tr, py_z, vi_z, _hv, _ex in zv_by_simp.get(w, []):
            py_clean = add_py(py_z)
            for sp in re.split(r"[;；]", vi_z):
                cleaned, pos_h = clean_gloss(sp)
                if not cleaned:
                    continue
                if is_noise_gloss(cleaned):
                    noise_backup.append((cleaned, pos_h, py_clean))
                else:
                    raw_items.append((cleaned, pos_h, py_clean))

        if len(raw_items) < 3:
            continue

        # Deduplicate cleanly (exact normalized key + high token-overlap suppression)
        hsk_pos_list = hsk_pos_map.get(w, [])
        default_pos = hsk_pos_list[0] if hsk_pos_list else binfo["pos"]

        deduped: list[dict[str, str]] = []
        seen_norms: list[tuple[str, set[str]]] = []

        for g_txt, pos_h, py_val in raw_items:
            g_txt = truncate_clean(g_txt, 82)
            nk = norm_key(g_txt)
            if not nk or len(nk) <= 1:
                continue
            toks = set(nk.split())
            dup = False
            for prev_nk, prev_toks in seen_norms:
                if nk == prev_nk:
                    dup = True
                    break
                # Suppress strict substring overlap when shorter/longer are near-synonyms
                if len(toks) >= 2 and len(prev_toks) >= 2:
                    inter = len(toks & prev_toks)
                    if inter / min(len(toks), len(prev_toks)) >= 0.85:
                        dup = True
                        break
            if dup:
                continue
            seen_norms.append((nk, toks))
            pos_final = pos_h or infer_pos_from_vi(g_txt, default_pos)
            item: dict[str, str] = {"vi": g_txt}
            if pos_final and pos_final != default_pos:
                item["pos"] = pos_final
            if py_val and pys_seen and py_key(py_val) != py_key(pys_seen[0]):
                item["py"] = py_val
            deduped.append(item)
            if len(deduped) >= 15:
                break

        if len(deduped) < 3:
            continue

        # Ensure high-frequency / HSK words keep up to 15 senses; very rare words cap smartly if needed
        entry_obj: dict[str, Any] = {
            "pys": pys_seen[:4] if pys_seen else ([binfo["py"]] if binfo["py"] else []),
            "senses": deduped,
        }
        if default_pos:
            entry_obj["pos"] = default_pos

        rank_key = binfo["rank"] if binfo["rank"] else 999999
        if binfo["hsk"]:
            rank_key = min(rank_key, 12000)
        mined_candidates.append((rank_key, w, entry_obj))

    # Sort candidates by frequency rank (highest frequency & HSK first)
    mined_candidates.sort(key=lambda x: (x[0], x[1]))

    # Check total serialized size and apply graceful cap on ultra-rare tail senses ONLY if > 6.42 MB
    for _rk, w, obj in mined_candidates:
        entries[w] = obj

    payload = {
        "version": "8.0.0",
        "schema": "polysemy_deep_v1",
        "meta": {
            "total_words": len(entries),
            "curated_count": curated_count,
            "mined_count": len(entries) - curated_count,
            "max_senses_per_word": 15,
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "entries": entries,
    }

    raw_bytes = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_POLYSEMY_BYTES - 50_000:
        # Phase 1 compacting: cap low-frequency (rank > 25000) words at 6 senses & shorten verbose glosses to 64 chars
        for rk, w, obj in mined_candidates:
            if rk > 25000:
                obj["senses"] = obj["senses"][:6]
                for s in obj["senses"]:
                    s["vi"] = truncate_clean(s["vi"], 64)
        raw_bytes = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_POLYSEMY_BYTES - 50_000:
        # Phase 2 compacting: cap rank > 15000 words at 5 senses & shorten glosses to 56 chars
        for rk, w, obj in mined_candidates:
            if rk > 15000:
                obj["senses"] = obj["senses"][:5]
                for s in obj["senses"]:
                    s["vi"] = truncate_clean(s["vi"], 56)
        raw_bytes = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_POLYSEMY_BYTES - 50_000:
        # Phase 3 compacting: keep all curated + highest-ranked words until strictly <= 6.42 MB
        trimmed_entries: dict[str, Any] = {w: entries[w] for w in CURATED_POLYSEMY_CORE}
        est = len(json.dumps(trimmed_entries, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) + 512
        budget = MAX_POLYSEMY_BYTES - 80_000
        for _rk, w, obj in mined_candidates:
            sz = len(json.dumps(w, ensure_ascii=False).encode("utf-8")) + len(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) + 2
            if est + sz > budget:
                break
            trimmed_entries[w] = obj
            est += sz
        payload["entries"] = trimmed_entries
        payload["meta"]["total_words"] = len(trimmed_entries)
        payload["meta"]["mined_count"] = len(trimmed_entries) - curated_count

    return payload


# ---------------------------------------------------------------------------
# BUILDER 2: data/dict_v8/idioms_dict.json (<= 5.5 MB)
# ---------------------------------------------------------------------------
PRAISE_KW = (
    "thành công", "xuất sắc", "kiên trì", "dũng cảm", "thông minh", "tài năng", "tài giỏi",
    "hòa thuận", "hạnh phúc", "tốt đẹp", "cao quý", "trung thực", "công bằng", "ngăn nắp",
    "vinh quang", "chiến thắng", "đồng lòng", "tận tụy", "tận tâm", "hiếu học", "chăm chỉ",
    "sáng suốt", "mưu trí", "một công đôi việc", "một mũi tên trúng hai đích", "thuận lợi",
    "tuyệt vời", "tuyệt đẹp", "rạng rỡ", "hoàn hảo", "vững vàng", "kiên cường", "anh dũng",
    "giữ chữ tín", "tri âm", "nhiệt tình", "tử tế", "lương thiện", "nhân hậu", "uyên bác",
    "sâu sắc", "nhanh nhạy", "lạc quan", "thịnh vượng", "phát đạt", "bình an", "như ý",
    "vui mừng", "mừng rỡ", "ngưỡng mộ", "khen ngợi", "tài trí", "tốt bụng", "xuất chúng",
    "giỏi giang", "hùng mạnh", "uy nghiêm", "nhân ái", "hiếu thảo", "kính trọng", "vô giá",
    "xuất thần", "tinh xảo", "đoàn kết", "đáng quý", "tuyệt diệu", "phong phú", "rộng lượng",
)

CRITICISM_KW = (
    "bỏ dở", "bỏ cuộc", "thất bại", "ngu ngốc", "ngốc nghếch", "tham lam", "kiêu ngạo",
    "lười biếng", "gian xảo", "giả dối", "lừa dối", "lừa gạt", "phản bội", "lãng phí",
    "thừa thãi", "làm hỏng", "làm quá", "ích kỷ", "hại người", "tàn nhẫn", "tàn bạo",
    "xấu xa", "tệ hại", "đều tệ", "hỗn loạn", "vô ích", "mù quáng", "nóng vội", "cẩu thả",
    "hời hợt", "qua loa", "nhỏ nhen", "hẹp hòi", "bảo thủ", "cứng nhắc", "mâu thuẫn",
    "cô lập", "tuyệt vọng", "hoảng loạn", "đa nghi", "chần chừ", "vô lý", "bất lực",
    "tai họa", "thảm hại", "kiệt quệ", "phá hoại", "lạc hậu", "trì trệ", "lỗ mãng",
    "bắt nạt", "hù dọa", "dựa hơi", "chỉ trích", "chê bai", "đồi bại", "tham nhũng",
    "độc ác", "xảo quyệt", "gian trá", "nói dối", "khoác lác", "tự phụ", "tự mãn",
    "lộn xộn", "vô nghĩa", "không biết xấu hổ", "mất mặt", "bất tài", "yếu kém",
    "hèn nhát", "hèn hạ", "tàn phá", "mắc bẫy", "vô ơn", "bội bạc", "khoe khoang",
    "nịnh bợ", "nịnh hót", "vô dụng", "bất hiếu", "bất nghĩa", "nham hiểm", "ác độc",
    "xấu hổ", "nhục nhã", "tệ bạc", "thối nát", "nguy hại", "bại hoại", "vô trách nhiệm",
)

CAT_RULES: list[tuple[str, tuple[str, ...], tuple[str, ...]]] = [
    ("hoc_tap", ("学", "书", "文", "诗", "笔", "墨", "读", "师", "教", "才", "智", "识", "思", "问", "艺", "画", "琴", "棋", "字", "词", "篇", "章"),
     ("học tập", "đọc sách", "kiến thức", "tri thức", "văn chương", "thư pháp", "nghệ thuật", "giáo dục", "thầy", "học trò", "thông minh", "tài hoa", "sáng tác", "ôn tập")),
    ("tinh_cam", ("爱", "情", "心", "友", "亲", "恋", "婚", "家", "母", "父", "兄", "弟", "泪", "愁", "思", "念", "欢", "喜", "悲", "怨", "恩", "义", "缘", "梦"),
     ("tình yêu", "tình cảm", "tình bạn", "gia đình", "vợ chồng", "cha mẹ", "nhớ nhung", "tri âm", "ân tình", "đau buồn", "xót thương", "hạnh phúc", "đoàn tụ", "chia ly", "hòa thuận")),
    ("thien_nhien", ("山", "水", "风", "雨", "雪", "花", "草", "树", "木", "日", "月", "星", "天", "海", "河", "江", "湖", "春", "夏", "秋", "冬", "云", "雾", "鸟", "鱼", "龙", "虎", "马", "羊", "蛇", "狼", "鹤", "梅", "竹", "松"),
     ("phong cảnh", "thiên nhiên", "núi non", "sông biển", "mùa xuân", "mùa thu", "tuyết", "mưa gió", "hoa nở", "bầu trời", "cảnh đẹp", "ánh trăng")),
    ("lich_su", ("兵", "战", "军", "将", "王", "帝", "国", "朝", "城", "剑", "弓", "箭", "马", "旗", "鼓", "敌", "阵", "楚", "秦", "汉", "赵", "魏", "齐", "燕", "吴", "越", "唐", "宋"),
     ("chiến tranh", "quân đội", "tướng quân", "triều đại", "nhà vua", "đánh trận", "binh pháp", "lịch sử", "điển cố", "phục quốc", "cứu nước", "thành trì")),
    ("cong_viec", ("功", "业", "事", "工", "力", "谋", "计", "策", "成", "败", "效", "勤", "劳", "干", "办", "治", "理", "财", "利", "商", "富", "贫", "官", "政", "权", "法"),
     ("công việc", "sự nghiệp", "kinh doanh", "thành công", "thất bại", "hiệu quả", "kế hoạch", "nỗ lực", "chức vụ", "quản lý", "lợi ích", "tài chính", "làm việc", "hoàn thành")),
    ("tinh_cach", ("德", "善", "恶", "忠", "奸", "诚", "信", "傲", "谦", "勇", "怯", "贪", "廉", "忍", "怒", "刚", "柔", "直", "曲", "仁", "礼", "孝", "贤", "愚", "懒", "勤", "俭", "奢"),
     ("tính cách", "phẩm chất", "đạo đức", "lương thiện", "kiêu ngạo", "khiêm tốn", "dũng cảm", "nhút nhát", "tham lam", "trung thực", "cứng đầu", "nóng nảy", "tự phụ", "giả tạo", "ích kỷ", "kiên cường")),
    ("triet_ly", ("道", "理", "命", "运", "福", "祸", "生", "死", "因", "果", "真", "假", "虚", "实", "有", "无", "阴", "阳", "本", "末", "始", "终", "变", "化", "时", "空", "物", "质"),
     ("triết lý", "đạo lý", "quy luật", "nhân quả", "họa phúc", "chân lý", "bản chất", "thực tế", "ảo tưởng", "mâu thuẫn", "sống chết", "vô thường", "biến đổi", "phiến diện")),
]

ORIGIN_RE = re.compile(
    r"(Luận Ngữ|Mạnh Tử|Trang Tử|Lão Tử|Đạo Đức Kinh|Chiến Quốc Sách|Sử Ký|Tả Truyện|Kinh Thi|Kinh Dịch|Lễ Ký|Hàn Phi Tử|Tôn Tử|Tam Quốc|Hồng Lâu Mộng|Tây Du Ký|Thủy Hử|Lã Thị Xuân Thu|Hoài Nam Tử|Hán Thư|Tấn Thư|Thế Thuyết Tân Ngữ|nhà Đường|nhà Tống|nhà Hán|nhà Minh|nhà Thanh|thời Xuân Thu|thời Chiến Quốc)",
    re.I,
)


def classify_idiom_tone(vi_text: str) -> str:
    low = vi_text.lower()
    p_score = sum(1 for k in PRAISE_KW if k in low)
    c_score = sum(1 for k in CRITICISM_KW if k in low)
    if c_score > p_score:
        return "criticism"
    if p_score > c_score:
        return "praise"
    return "neutral"


def classify_idiom_cat(w: str, vi_text: str) -> str:
    low = vi_text.lower()
    best_cat = "cuoc_song"
    best_score = 0
    for cat, cn_chars, vi_kws in CAT_RULES:
        sc = sum(2 for k in vi_kws if k in low) + sum(1 for ch in cn_chars if ch in w)
        if sc > best_score:
            best_score = sc
            best_cat = cat
    return best_cat


def parse_idiom_senses(defs: list[str], zv_vi: str) -> tuple[str, str, str, list[str], str]:
    """Return (summary_vi, literal_vi, fig_vi, distinct_items, auto_origin)."""
    literal_parts: list[str] = []
    fig_parts: list[str] = []
    other_parts: list[str] = []
    origin_hint = ""

    for d in defs:
        om = ORIGIN_RE.search(d)
        if om and not origin_hint:
            origin_hint = f"Liên quan điển tích {om.group(1)}."

        # Strip bracketed pinyin & trad|simp
        d_clean = re.sub(r"\[[A-Za-z0-9üÜ:\s,'·-]+\]", "", d)
        d_clean = re.sub(r"[\u4e00-\u9fff]+\|([\u4e00-\u9fff]+)", r"\1", d_clean)

        # Split by semicolon to catch "vẽ rắn thêm chân (thành ngữ); làm hỏng kết quả..."
        segs = [x.strip() for x in re.split(r"[;；]", d_clean) if x.strip()]
        for seg in segs:
            low = seg.lower()
            # Detect literal prefix
            m_lit = re.match(r"^(?:nghĩa đen|theo nghĩa đen)\s*[:：]\s*(.+)$", seg, re.I)
            m_fig = re.match(r"^(?:nghĩa bóng|nghĩa là|ý nói|ám chỉ|ví von)\s*[:：]\s*(.+)$", seg, re.I)
            if m_lit:
                txt = re.sub(r"\s*\((thành ngữ|tục ngữ|ngạn ngữ|quán dụng ngữ)\)", "", m_lit.group(1), flags=re.I).strip(" .;,-:")
                if txt:
                    literal_parts.append(txt)
            elif m_fig:
                txt = re.sub(r"\s*\((thành ngữ|tục ngữ|ngạn ngữ|quán dụng ngữ)\)", "", m_fig.group(1), flags=re.I).strip(" .;,-:")
                if txt:
                    fig_parts.append(txt)
            elif re.search(r"\((thành ngữ|tục ngữ|ngạn ngữ|quán dụng ngữ)\)", low):
                txt = re.sub(r"\s*\((thành ngữ|tục ngữ|ngạn ngữ|quán dụng ngữ)\)", "", seg, flags=re.I).strip(" .;,-:")
                if txt:
                    if not literal_parts and len(segs) >= 2 and seg == segs[0]:
                        literal_parts.append(txt)
                    else:
                        other_parts.append(txt)
            else:
                txt = seg.strip(" .;,-:")
                if txt and not is_noise_gloss(txt):
                    if literal_parts and not fig_parts:
                        fig_parts.append(txt)
                    else:
                        other_parts.append(txt)

    # Supplement from zhvi if helpful
    if zv_vi:
        for zseg in re.split(r"[;；]", zv_vi):
            zclean, _ = clean_gloss(zseg)
            if zclean and not is_noise_gloss(zclean):
                other_parts.append(zclean)

    # Deduplicate lists while preserving order
    def dedup_list(lst: list[str]) -> list[str]:
        out: list[str] = []
        seen: set[str] = set()
        for x in lst:
            k = norm_key(x)
            if not k or k in seen:
                continue
            seen.add(k)
            out.append(truncate_clean(x, 110))
        return out

    literal_parts = dedup_list(literal_parts)
    fig_parts = dedup_list(fig_parts)
    other_parts = dedup_list(other_parts)

    literal_vi = literal_parts[0] if literal_parts else ""
    fig_vi = fig_parts[0] if fig_parts else ""

    # Build distinct items list (avoiding duplicates between literal, fig, and other)
    items: list[str] = []
    seen_all: set[str] = set()

    def push_item(txt: str) -> None:
        k = norm_key(txt)
        if not k or k in seen_all:
            return
        seen_all.add(k)
        items.append(txt)

    if literal_vi:
        push_item(literal_vi)
    for fp in fig_parts[:3]:
        push_item(fp)
    for op in other_parts:
        if len(items) >= 5:
            break
        push_item(op)

    if not fig_vi and len(items) >= 2:
        fig_vi = items[1]
    elif not fig_vi and items:
        fig_vi = items[0]
    if not literal_vi and items:
        literal_vi = items[0]

    summary_vi = "; ".join(items[:2]) if items else ""
    return summary_vi, literal_vi, fig_vi, items[:5], origin_hint


def build_idioms_dict(
    cv_idiom_rows: list[tuple[str, str, str, list[str]]],
    zv_by_simp: dict[str, list[tuple[str, str, str, str, list[str] | None]]],
    hv_char: dict[str, str],
) -> dict[str, Any]:
    grouped_cv: dict[str, list[tuple[str, str, list[str]]]] = defaultdict(list)
    for tr, simp, py, defs in cv_idiom_rows:
        if not all_cjk_or_punct(simp):
            continue
        grouped_cv[simp].append((tr, py, defs))

    # Also add clean 4-char classical idioms from zhvi.js not already in CVDICT
    for simp, zrows in zv_by_simp.items():
        if simp in grouped_cv:
            continue
        if len(simp) != 4 or not all(is_cjk(c) for c in simp):
            continue
        tr, py, vi, hv, ex = zrows[0]
        low = vi.lower()
        if any(k in low for k in ("thành ngữ", "tục ngữ", "ngạn ngữ", "nghĩa bóng", "ví von")):
            grouped_cv[simp].append((tr, py, [vi]))

    entries: dict[str, Any] = {}
    cat_counts: dict[str, int] = defaultdict(int)
    tone_counts: dict[str, int] = defaultdict(int)

    for simp in sorted(grouped_cv.keys()):
        rows = grouped_cv[simp]
        tr = rows[0][0]
        py = rows[0][1]
        all_defs: list[str] = []
        raw_joined = ""
        for _t, _p, dlist in rows:
            all_defs.extend(dlist)
            raw_joined += " " + " ".join(dlist)

        zlist = zv_by_simp.get(simp, [])
        zv_vi = zlist[0][2] if zlist else ""
        zv_hv = zlist[0][3] if zlist else ""
        zv_ex = zlist[0][4] if zlist else None
        if not py and zlist and zlist[0][1]:
            py = zlist[0][1]

        hv = compose_hv(simp, zv_hv, hv_char)
        summary_vi, literal_vi, fig_vi, items, auto_origin = parse_idiom_senses(all_defs, zv_vi)
        if not items:
            continue

        # Apply curated overrides for classic famous idioms
        if simp in CURATED_IDIOM_META:
            tone, cat, origin_hint, lit_ov, fig_ov = CURATED_IDIOM_META[simp]
            literal_vi = lit_ov
            fig_vi = fig_ov
            summary_vi = f"{lit_ov}; {fig_ov}"
            # Ensure both literal & figurative are distinct senses in items
            new_items = [lit_ov, fig_ov]
            for it in items:
                if norm_key(it) not in (norm_key(lit_ov), norm_key(fig_ov)) and len(new_items) < 4:
                    new_items.append(it)
            items = new_items
        else:
            combined_vi = f"{summary_vi} {literal_vi} {fig_vi}"
            tone = classify_idiom_tone(combined_vi)
            cat = classify_idiom_cat(simp, combined_vi)
            origin_hint = auto_origin

        # Determine idiom subtype label
        low_all = raw_joined.lower()
        if "tục ngữ" in low_all and "thành ngữ" not in low_all:
            pos_label = "Tục ngữ (俗语)"
        elif "ngạn ngữ" in low_all and "thành ngữ" not in low_all:
            pos_label = "Ngạn ngữ (谚语)"
        else:
            pos_label = "Thành ngữ (成语)"

        pos_items: list[dict[str, Any]] = []
        for idx, it_vi in enumerate(items):
            obj_item: dict[str, Any] = {"vi": it_vi}
            if idx == 0 and zv_ex and isinstance(zv_ex, list) and len(zv_ex) == 2:
                obj_item["ex"] = [zv_ex[0].strip(), zv_ex[1].strip()]
            pos_items.append(obj_item)

        entry: dict[str, Any] = {
            "w": simp,
            "tr": tr,
            "py": py,
            "hv": hv,
            "vi": summary_vi,
            "literal_vi": literal_vi,
            "fig_vi": fig_vi,
            "tone": tone,
            "cat": cat,
            "pos_defs": [{"pos": pos_label, "items": pos_items}],
            "origin_hint": origin_hint,
        }
        entries[simp] = entry
        cat_counts[cat] += 1
        tone_counts[tone] += 1

    payload = {
        "version": "8.0.0",
        "schema": "idioms_dict_v1",
        "meta": {
            "total_idioms": len(entries),
            "curated_origins_count": sum(1 for k in entries if k in CURATED_IDIOM_META),
            "categories": dict(sorted(cat_counts.items())),
            "tones": dict(sorted(tone_counts.items())),
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "entries": entries,
    }

    # Verify size <= 5.5 MB (trim non-curated examples only if ever over budget)
    raw_bytes = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_IDIOMS_BYTES - 50_000:
        for w, obj in entries.items():
            if w not in CURATED_IDIOM_META:
                for pd in obj["pos_defs"]:
                    for it in pd["items"]:
                        it.pop("ex", None)
    return payload


# ---------------------------------------------------------------------------
# BUILDER 3: data/dict_v8/corpus_ex_index.json (<= 4.5 MB)
# Pool-indexed compact inverted index: {"pool": [[cn, vi], ...], "index": {w: [id, ...]}}
# ---------------------------------------------------------------------------
def is_clean_bilingual_pair(cn: str, vi: str) -> bool:
    cn = cn.strip()
    vi = vi.strip()
    if not cn or not vi:
        return False
    if len(cn) < 4 or len(cn) > 65 or len(vi) < 6 or len(vi) > 180:
        return False
    if not has_cjk(cn) or not has_vi_diacritics(vi):
        return False
    # Avoid quiz boilerplate or leaked Hanzi inside Vietnamese translation
    if has_cjk(vi) or "->" in vi or "Đúng (" in vi or "Sai (" in vi:
        return False
    return True


def mine_exam_corpora() -> list[tuple[str, str]]:
    """Extract clean bilingual pairs from hsk123 & hsk456 listening corpora (skipping noisy quiz-only lines)."""
    pairs: list[tuple[str, str]] = []
    for fn in ("hsk123_listening_corpus.json", "hsk456_listening_corpus.json"):
        p = EXAMS_DIR / fn
        if not p.exists():
            continue
        with p.open("r", encoding="utf-8") as f:
            data = json.load(f)
        s_pool = data.get("s") or []

        def resolve(val: Any) -> str:
            if isinstance(val, int) and 0 <= val < len(s_pool):
                return str(s_pool[val])
            return str(val) if isinstance(val, str) else ""

        for _lv, lv_obj in (data.get("levels") or {}).items():
            for sec_name in ("listening", "reading"):
                sec = lv_obj.get(sec_name) or {}
                if not isinstance(sec, dict):
                    continue
                for _sk, arr in sec.items():
                    if not isinstance(arr, list):
                        continue
                    for item in arr:
                        if not isinstance(item, dict):
                            continue
                        # Extract clean Chinese utterance + clean Vietnamese gloss if no raw Hanzi leaks
                        t_list = item.get("t")
                        cn = ""
                        if isinstance(t_list, list) and len(t_list) == 1 and isinstance(t_list[0], list) and len(t_list[0]) >= 2:
                            cn = resolve(t_list[0][1])
                        elif "q" in item:
                            cn = resolve(item["q"])
                        vi_raw = resolve(item.get("e", ""))
                        if not cn or not vi_raw:
                            continue
                        # Strip trailing "-> Đúng/Sai..."
                        vi_clean = re.sub(r"\s*->.*$", "", vi_raw).strip()
                        vi_clean = re.sub(r"^(Người nói cho biết|Đoạn văn nêu rõ|Câu hỏi về)\s+", "", vi_clean).strip()
                        if is_clean_bilingual_pair(cn, vi_clean):
                            pairs.append((cn.strip(), vi_clean))
    return pairs


def build_corpus_ex_index(
    base_words: dict[str, dict[str, Any]],
    zv_rows: list[Any],
    idiom_keys: set[str],
    polysemy_keys: set[str],
) -> dict[str, Any]:
    # 1. Select target vocabulary: top 12,000+ high-frequency + all HSK + all curated polysemous + all idioms
    target_rank: dict[str, int] = {}
    for w in CURATED_POLYSEMY_CORE:
        target_rank[w] = 1
    for w, info in base_words.items():
        rk = info["rank"] if info["rank"] else 999999
        if info["hsk"] or rk <= 14000 or w in idiom_keys or (w in polysemy_keys and rk <= 20000):
            target_rank[w] = min(target_rank.get(w, 999999), rk if not info["hsk"] else min(rk, 6000))
    for w in idiom_keys:
        target_rank.setdefault(w, 15000)

    target_set = set(target_rank.keys())

    # Build fast prefix/length lookup for Chinese sentence scanning (lengths 1..8)
    by_len: dict[int, set[str]] = defaultdict(set)
    for w in target_set:
        if 1 <= len(w) <= 8:
            by_len[len(w)].add(w)
    lengths_sorted = sorted(by_len.keys(), reverse=True)

    # 2. Collect candidate sentences from all 4 sources with priority tier
    # Priority: 0 = curated_rich, 1 = zhvi direct headword match, 2 = exam corpora
    # We'll store per-word selected (cn, vi) with diversity across surrounding context!
    word_examples: dict[str, list[tuple[str, str]]] = defaultdict(list)
    word_seen_cn: dict[str, set[str]] = defaultdict(set)
    word_seen_ctx: dict[str, set[str]] = defaultdict(set)

    def max_ex_for(w: str) -> int:
        if w in CURATED_POLYSEMY_CORE:
            return 8
        rk = target_rank.get(w, 999999)
        if rk <= 1500:
            return 5
        if rk <= 5000:
            return 3
        if rk <= 10000:
            return 2
        return 1

    def try_add_for_word(w: str, cn: str, vi: str, require_diverse: bool = True) -> bool:
        lim = max_ex_for(w)
        lst = word_examples[w]
        if len(lst) >= lim:
            return False
        if cn in word_seen_cn[w]:
            return False
        # Context diversity check for single-char polysemous words: prefer distinct 2-char collocations!
        if require_diverse and len(w) == 1 and len(lst) >= 1:
            pos = cn.find(w)
            if pos >= 0:
                bigram = cn[max(0, pos - 1):min(len(cn), pos + 2)]
                if bigram in word_seen_ctx[w] and len(lst) >= 2:
                    return False
                word_seen_ctx[w].add(bigram)
        word_seen_cn[w].add(cn)
        lst.append((cn, vi))
        return True

    # Source A: data/dict/curated_rich.json
    rich_count = 0
    if CURATED_RICH_PATH.exists():
        with CURATED_RICH_PATH.open("r", encoding="utf-8") as f:
            cr = json.load(f)
        for w, obj in cr.items():
            for pd in obj.get("pos_defs") or []:
                for it in pd.get("items") or []:
                    for ex in it.get("examples") or []:
                        cn = (ex.get("cn") or "").strip()
                        vi = (ex.get("vi") or "").strip()
                        if is_clean_bilingual_pair(cn, vi):
                            if w in target_set and try_add_for_word(w, cn, vi, require_diverse=False):
                                rich_count += 1

    # Source B: zhvi.js (109,964 real bilingual examples!)
    # Pass 1: Direct headword example assignment (guarantees every target word & idiom gets its exact primary sentence!)
    zv_clean_pairs: list[tuple[str, str, str]] = []  # (headword, cn, vi)
    for r in zv_rows:
        if len(r) <= 6 or not isinstance(r[6], list) or len(r[6]) != 2:
            continue
        hw = r[1] or r[0]
        cn = str(r[6][0]).strip()
        vi = str(r[6][1]).strip()
        if not is_clean_bilingual_pair(cn, vi):
            continue
        zv_clean_pairs.append((hw, cn, vi))
        if hw in target_set and hw in cn:
            try_add_for_word(hw, cn, vi, require_diverse=False)

    # Pass 2: Inverted scan over zhvi sentences (prioritize concise, natural sentences 8..36 chars)
    # Sort sentences by ideal pedagogical length (12..28 chars first!)
    zv_clean_pairs.sort(key=lambda x: (abs(len(x[1]) - 18), len(x[1])))
    for _hw, cn, vi in zv_clean_pairs:
        n = len(cn)
        matched_here: set[str] = set()
        for L in lengths_sorted:
            if L > n:
                continue
            wset = by_len[L]
            for i in range(n - L + 1):
                sub = cn[i:i + L]
                if sub in wset and sub not in matched_here:
                    matched_here.add(sub)
                    if len(word_examples[sub]) < max_ex_for(sub):
                        try_add_for_word(sub, cn, vi, require_diverse=True)

    # Source C: HSK listening/reading corpora
    exam_pairs = mine_exam_corpora()
    exam_used = 0
    for cn, vi in exam_pairs:
        n = len(cn)
        for L in lengths_sorted:
            if L > n:
                continue
            wset = by_len[L]
            for i in range(n - L + 1):
                sub = cn[i:i + L]
                if sub in wset and len(word_examples[sub]) < max_ex_for(sub):
                    if try_add_for_word(sub, cn, vi, require_diverse=True):
                        exam_used += 1

    # 3. Assemble deduplicated pool + compact inverted index under 4.5 MB!
    # Prioritize words by rank (curated core -> HSK -> high-freq -> idioms)
    ranked_words = sorted(word_examples.keys(), key=lambda w: (target_rank.get(w, 999999), w))

    pool: list[list[str]] = []
    sent_to_id: dict[tuple[str, str], int] = {}
    index: dict[str, list[int]] = {}

    budget_bytes = MAX_CORPUS_BYTES - 120_000
    est_bytes = 512

    for w in ranked_words:
        ex_list = word_examples[w]
        if not ex_list:
            continue
        ids: list[int] = []
        added_bytes = len(json.dumps(w, ensure_ascii=False).encode("utf-8")) + 6
        new_sents: list[tuple[tuple[str, str], int]] = []

        for cn, vi in ex_list:
            pair = (cn, vi)
            sid = sent_to_id.get(pair)
            if sid is None:
                sid = len(pool) + len(new_sents)
                s_bytes = len(json.dumps([cn, vi], ensure_ascii=False, separators=(",", ":")).encode("utf-8")) + 1
                if est_bytes + added_bytes + s_bytes > budget_bytes:
                    continue
                new_sents.append((pair, sid))
                added_bytes += s_bytes
            ids.append(sid)
            added_bytes += 7

        if not ids:
            continue
        if est_bytes + added_bytes > budget_bytes:
            break

        for pair, sid in new_sents:
            sent_to_id[pair] = sid
            pool.append([pair[0], pair[1]])
        index[w] = ids
        est_bytes += added_bytes

    indexed_idioms = sum(1 for w in index if w in idiom_keys)
    payload = {
        "version": "8.0.0",
        "format": "pool_inverted_index_v1",
        "meta": {
            "unique_sentences": len(pool),
            "indexed_words": len(index),
            "indexed_idioms": indexed_idioms,
            "curated_polysemy_covered": sum(1 for w in CURATED_POLYSEMY_CORE if w in index),
            "zhvi_clean_candidates": len(zv_clean_pairs),
            "curated_rich_used": rich_count,
            "exam_corpora_clean_pairs": len(exam_pairs),
            "exam_corpora_indexed_hits": exam_used,
            "sources": [
                "tmp/dict_cache/zhvi.js",
                "data/dict/curated_rich.json",
                "data/exams/hsk123_listening_corpus.json",
                "data/exams/hsk456_listening_corpus.json",
            ],
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "pool": pool,
        "index": index,
    }
    return payload


def write_compact_json(path: Path, data: Any, max_bytes: int) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(raw) > max_bytes:
        raise ValueError(f"{path.name} exceeded size budget: {len(raw):,} > {max_bytes:,} bytes")
    path.write_bytes(raw)
    return len(raw)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    t0 = time.time()
    print("[v8] Loading base 72,000 shards, HSK POS, CVDICT.u8, zhvi.js, Hán Việt maps...")
    base_words = load_base_shards()
    hsk_pos_map = load_hsk_pos_map()
    cv_by_simp, cv_idiom_rows = parse_cvdict()
    zv_rows, zv_by_simp = parse_zhvi()
    hv_char = load_hv_maps(zv_rows)
    print(f"  Base words: {len(base_words):,} | CVDICT: {len(cv_by_simp):,} | zhvi: {len(zv_rows):,} | Hán Việt chars: {len(hv_char):,}")

    # 1. polysemy_deep.json
    print("[v8] Building data/dict_v8/polysemy_deep.json ...")
    poly_payload = build_polysemy_deep(base_words, cv_by_simp, zv_by_simp, hsk_pos_map)
    poly_path = OUT_DIR / "polysemy_deep.json"
    poly_bytes = write_compact_json(poly_path, poly_payload, MAX_POLYSEMY_BYTES)
    print(f"  -> {poly_path.name}: {poly_payload['meta']['total_words']:,} words ({poly_payload['meta']['curated_count']} curated + {poly_payload['meta']['mined_count']:,} mined), {poly_bytes:,} bytes ({poly_bytes/1_000_000:.2f} MB)")

    # 2. idioms_dict.json
    print("[v8] Building data/dict_v8/idioms_dict.json ...")
    idioms_payload = build_idioms_dict(cv_idiom_rows, zv_by_simp, hv_char)
    idioms_path = OUT_DIR / "idioms_dict.json"
    idioms_bytes = write_compact_json(idioms_path, idioms_payload, MAX_IDIOMS_BYTES)
    print(f"  -> {idioms_path.name}: {idioms_payload['meta']['total_idioms']:,} idioms ({idioms_payload['meta']['curated_origins_count']} curated origins), {idioms_bytes:,} bytes ({idioms_bytes/1_000_000:.2f} MB)")
    print(f"     Categories: {idioms_payload['meta']['categories']}")
    print(f"     Tones:      {idioms_payload['meta']['tones']}")

    # 3. corpus_ex_index.json
    print("[v8] Building data/dict_v8/corpus_ex_index.json ...")
    corpus_payload = build_corpus_ex_index(
        base_words,
        zv_rows,
        set(idioms_payload["entries"].keys()),
        set(poly_payload["entries"].keys()),
    )
    corpus_path = OUT_DIR / "corpus_ex_index.json"
    corpus_bytes = write_compact_json(corpus_path, corpus_payload, MAX_CORPUS_BYTES)
    print(f"  -> {corpus_path.name}: {corpus_payload['meta']['indexed_words']:,} indexed words ({corpus_payload['meta']['indexed_idioms']:,} idioms), {corpus_payload['meta']['unique_sentences']:,} unique sentences, {corpus_bytes:,} bytes ({corpus_bytes/1_000_000:.2f} MB)")

    # 4. Reload & Verify JSON integrity + print required samples
    print("\n[v8] Verifying parsed JSON outputs & printing required samples...")
    p_chk = json.loads(poly_path.read_text(encoding="utf-8"))
    i_chk = json.loads(idioms_path.read_text(encoding="utf-8"))
    c_chk = json.loads(corpus_path.read_text(encoding="utf-8"))

    for w in ("打", "来", "上", "开"):
        ent = p_chk["entries"].get(w)
        ex_ids = c_chk["index"].get(w, [])
        ex_sample = [c_chk["pool"][i] for i in ex_ids[:2]]
        print(f"  POLYSEMY [{w}]: curated={ent.get('curated')} pys={ent['pys']} senses={len(ent['senses'])} corpus_ex={len(ex_ids)}")
        for idx, s in enumerate(ent["senses"][:3], 1):
            print(f"    {idx}. ({s.get('pos','')}, {s.get('py','')}, {s.get('dom','')}) {s['vi']} | phrases={s.get('phrases', [])[:2]}")
        print(f"    corpus sample: {ex_sample}")

    for w in ("画蛇添足", "一举两得", "半途而废"):
        ent = i_chk["entries"].get(w)
        ex_ids = c_chk["index"].get(w, [])
        ex_sample = [c_chk["pool"][i] for i in ex_ids[:1]]
        print(f"  IDIOM [{w}]: py={ent['py']} | hv={ent['hv']} | tone={ent['tone']} | cat={ent['cat']}")
        print(f"    lit={ent['literal_vi']} | fig={ent['fig_vi']}")
        print(f"    origin={ent['origin_hint']}")
        print(f"    pos_defs_items={len(ent['pos_defs'][0]['items'])} | corpus_ex={ex_sample}")

    print(f"\n[v8] Done cleanly in {time.time() - t0:.2f}s!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

