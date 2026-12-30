#!/usr/bin/env python3
"""
AlibabaHanziiGemini v2.0.0 — Chinese-Vietnamese Sharded Dictionary Builder
Pure Python 3.12 stdlib (zero pip dependencies, zero shell=True).

Downloads & merges REAL open-source Chinese-Vietnamese datasets:
  1. SiqYin/zhongviet-translate-web (zhvi.js — ~115k entries w/ VI, Hán Việt, bilingual examples)
  2. ph0ngp/CVDICT (CVDICT.u8 — ~122k entries CC BY-SA 4.0)
  3. drkameleon/complete-hsk-vocabulary (complete.min.json — ~11.4k HSK 2.0/3.0 w/ rank, POS, MW)
  4. skishore/makemeahanzi (dictionary.txt — ~9.5k chars w/ Kangxi radicals & IDS decomposition)
  5. phucbm/xue-hanzi (kVietnamese.json + sinoViet-overrides.json — supplemental Hán Việt)
  6. CC-CEDICT (cedict_1_0_ts_utf-8_mdbg.txt.gz — graceful fallback if needed)

Outputs frozen v2.0.0 schemas into data/dict/:
  - data/dict/meta.json
  - data/dict/search_index.json (<= 6 MB)
  - data/dict/radicals.json (214 Kangxi radicals + ~9,500 chars)
  - data/dict/curated_rich.json (30 Hanzii-grade rich entries)
  - data/dict/shards/00.json .. 1f.json (32 deterministic FNV-1a shards, total < 45 MB)
"""

from __future__ import annotations

import gzip
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "data" / "dict"
SHARDS_DIR = OUT_DIR / "shards"
CACHE_DIR = ROOT_DIR / "tmp" / "dict_cache"

USER_AGENT = "AlibabaHanziiGemini-DictBuilder/2.0.0"

# Size & corpus targets
TARGET_TOTAL_ENTRIES = 72000
SEARCH_INDEX_LIMIT = 48000
MAX_TOTAL_BYTES = 40_000_000        # Strictly under 40 MB decimal (< 38.2 MiB)
MAX_SINGLE_FILE_BYTES = 5_000_000   # Strictly under 5 MB decimal

SOURCES_CONFIG = {
    "zhvi": {
        "name": "SiqYin/zhongviet-translate-web (zhvi.js)",
        "url": "https://raw.githubusercontent.com/SiqYin/zhongviet-translate-web/main/zhvi.js",
        "cache": "zhvi.js",
    },
    "cvdict": {
        "name": "ph0ngp/CVDICT (CVDICT.u8, CC BY-SA 4.0)",
        "url": "https://raw.githubusercontent.com/ph0ngp/CVDICT/main/CVDICT.u8",
        "cache": "CVDICT.u8",
    },
    "hsk": {
        "name": "drkameleon/complete-hsk-vocabulary (complete.min.json)",
        "url": "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.min.json",
        "cache": "complete.min.json",
    },
    "makemeahanzi": {
        "name": "skishore/makemeahanzi (dictionary.txt)",
        "url": "https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt",
        "cache": "makemeahanzi.txt",
    },
    "kvietnamese": {
        "name": "phucbm/xue-hanzi (kVietnamese.json)",
        "url": "https://raw.githubusercontent.com/phucbm/xue-hanzi/main/src/data/kVietnamese.json",
        "cache": "kVietnamese.json",
    },
    "sv_overrides": {
        "name": "phucbm/xue-hanzi (sinoViet-overrides.json)",
        "url": "https://raw.githubusercontent.com/phucbm/xue-hanzi/main/src/data/sinoViet-overrides.json",
        "cache": "sinoViet-overrides.json",
    },
    "cedict": {
        "name": "MDBG CC-CEDICT (cedict_1_0_ts_utf-8_mdbg.txt.gz)",
        "url": "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
        "cache": "cedict.txt.gz",
    },
}


# ---------------------------------------------------------------------------
# Deterministic FNV-1a 32-bit Shard Function (MUST MATCH JS 100%)
# ---------------------------------------------------------------------------
def fnv1a_shard_hex(hanzi: str) -> str:
    h = 0x811C9DC5
    for ch in hanzi:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h & 31:02x}"


# ---------------------------------------------------------------------------
# Complete 214 Kangxi Radicals (r, py, hv, vi, strokes)
# ---------------------------------------------------------------------------
KANGXI_214: list[tuple[str, str, str, str, int]] = [
    # 1 stroke (1-6)
    ("一", "yī", "NHẤT", "một", 1),
    ("丨", "gǔn", "CỔN", "nét sổ", 1),
    ("丶", "zhǔ", "CHỦ", "nét chấm", 1),
    ("丿", "piě", "PHIỆT", "nét phẩy", 1),
    ("乙", "yǐ", "ẤT", "can Ất, cong", 1),
    ("亅", "jué", "QUYẾT", "nét sổ móc", 1),
    # 2 strokes (7-29)
    ("二", "èr", "NHỊ", "hai", 2),
    ("亠", "tóu", "ĐẦU", "nét đầu", 2),
    ("人", "rén", "NHÂN", "người", 2),
    ("儿", "ér", "NHI", "trẻ em, chân người", 2),
    ("入", "rù", "NHẬP", "vào", 2),
    ("八", "bā", "BÁT", "tám", 2),
    ("冂", "jiōng", "QUYNH", "vùng biên xa", 2),
    ("冖", "mì", "MỊCH", "trùm khăn", 2),
    ("冫", "bīng", "BĂNG", "nước đá", 2),
    ("几", "jī", "KỶ", "ghế nhỏ, bàn nhỏ", 2),
    ("凵", "qǔ", "KHẢM", "há miệng, hố", 2),
    ("刀", "dāo", "ĐAO", "con dao", 2),
    ("力", "lì", "LỰC", "sức lực", 2),
    ("勹", "bāo", "BAO", "bao bọc", 2),
    ("匕", "bǐ", "CHỦY", "cái thìa", 2),
    ("匚", "fāng", "PHƯƠNG", "tủ đựng", 2),
    ("匸", "xǐ", "HỆ", "che đậy, giấu", 2),
    ("十", "shí", "THẬP", "mười", 2),
    ("卜", "bǔ", "BỐC", "xem bói", 2),
    ("卩", "jié", "TIẾT", "đốt tre, ấn tín", 2),
    ("厂", "hǎn", "HÁN", "sườn núi, nhà xưởng", 2),
    ("厶", "sī", "KHƯ", "riêng tư", 2),
    ("又", "yòu", "HỰU", "lại nữa, bàn tay phải", 2),
    # 3 strokes (30-60)
    ("口", "kǒu", "KHẨU", "miệng", 3),
    ("囗", "wéi", "VI", "vây quanh", 3),
    ("土", "tǔ", "THỔ", "đất", 3),
    ("士", "shì", "SĨ", "kẻ sĩ, học giả", 3),
    ("夂", "zhǐ", "TRĨ", "đi chậm phía sau", 3),
    ("夊", "suī", "TUY", "đi chậm", 3),
    ("夕", "xī", "TỊCH", "buổi chiều tối", 3),
    ("大", "dà", "ĐẠI", "to lớn", 3),
    ("女", "nǚ", "NỮ", "phụ nữ, con gái", 3),
    ("子", "zǐ", "TỬ", "con cái, hạt", 3),
    ("宀", "mián", "MIÊN", "mái nhà", 3),
    ("寸", "cùn", "THỐN", "tấc (đơn vị đo)", 3),
    ("小", "xiǎo", "TIỂU", "nhỏ bé", 3),
    ("尢", "wāng", "UÔNG", "yếu đuối, què", 3),
    ("尸", "shī", "THI", "xác chết, thân người", 3),
    ("屮", "chè", "TRIỆT", "mầm non", 3),
    ("山", "shān", "SƠN", "núi", 3),
    ("巛", "chuān", "XUYÊN", "sông ngòi", 3),
    ("工", "gōng", "CÔNG", "công việc, thợ", 3),
    ("己", "jǐ", "KỶ", "bản thân mình", 3),
    ("巾", "jīn", "CÂN", "khăn vải", 3),
    ("干", "gān", "CAN", "thiên can, khô", 3),
    ("幺", "yāo", "YÊU", "nhỏ bé", 3),
    ("广", "yǎn", "NGHIỄM", "mái nhà rộng", 3),
    ("廴", "yǐn", "DẪN", "bước dài", 3),
    ("廾", "gǒng", "CỦNG", "chắp tay", 3),
    ("弋", "yì", "DỰC", "bắn tên", 3),
    ("弓", "gōng", "CUNG", "cái cung", 3),
    ("彐", "jì", "KỆ", "đầu con nhím", 3),
    ("彡", "shān", "SAM", "lông tóc dài", 3),
    ("彳", "chì", "XÍCH", "bước chân trái", 3),
    # 4 strokes (61-94)
    ("心", "xīn", "TÂM", "trái tim, tấm lòng", 4),
    ("戈", "gē", "QUA", "cây giáo, binh khí", 4),
    ("戶", "hù", "HỘ", "cửa một cánh, hộ gia đình", 4),
    ("手", "shǒu", "THỦ", "bàn tay", 4),
    ("支", "zhī", "CHI", "cành nhánh, chống đỡ", 4),
    ("攴", "pū", "PHỘC", "đánh khẽ", 4),
    ("文", "wén", "VĂN", "văn chương, chữ viết", 4),
    ("斗", "dǒu", "ĐẨU", "cái đấu đong thóc", 4),
    ("斤", "jīn", "CÂN", "cái rìu, đơn vị cân", 4),
    ("方", "fāng", "PHƯƠNG", "hình vuông, phương hướng", 4),
    ("无", "wú", "VÔ", "không có", 4),
    ("日", "rì", "NHẬT", "mặt trời, ngày", 4),
    ("曰", "yuē", "VIẾT", "nói rằng", 4),
    ("月", "yuè", "NGUYỆT", "mặt trăng, tháng", 4),
    ("木", "mù", "MỘC", "cây cối, gỗ", 4),
    ("欠", "qiàn", "KHIẾM", "thiếu thốn, ngáp", 4),
    ("止", "zhǐ", "CHỈ", "dừng lại, bàn chân", 4),
    ("歹", "dǎi", "ĐÃI", "xấu xa, xương tàn", 4),
    ("殳", "shū", "THÙ", "binh khí bằng gậy", 4),
    ("毋", "wú", "VÔ", "chớ, đừng", 4),
    ("比", "bǐ", "TỶ", "so sánh", 4),
    ("毛", "máo", "MAO", "lông, tóc", 4),
    ("氏", "shì", "THỊ", "họ, dòng tộc", 4),
    ("气", "qì", "KHÍ", "hơi, không khí", 4),
    ("水", "shuǐ", "THỦY", "nước", 4),
    ("火", "huǒ", "HỎA", "lửa", 4),
    ("爪", "zhǎo", "TRẢO", "móng vuốt", 4),
    ("父", "fù", "PHỤ", "cha", 4),
    ("爻", "yáo", "HÀO", "hào quẻ Kinh Dịch", 4),
    ("爿", "pán", "TƯỜNG", "mảnh gỗ, tấm ván", 4),
    ("片", "piàn", "PHIẾN", "mảnh, tấm mỏng", 4),
    ("牙", "yá", "NHA", "răng", 4),
    ("牛", "niú", "NGƯU", "con trâu, con bò", 4),
    ("犬", "quǎn", "KHUYỂN", "con chó", 4),
    # 5 strokes (95-117)
    ("玄", "xuán", "HUYỀN", "màu đen, huyền bí", 5),
    ("玉", "yù", "NGỌC", "đá ngọc", 5),
    ("瓜", "guā", "QUA", "quả dưa", 5),
    ("瓦", "wǎ", "NGÕA", "ngói lợp nhà", 5),
    ("甘", "gān", "CAM", "ngọt ngào", 5),
    ("生", "shēng", "SINH", "sinh sống, đẻ ra", 5),
    ("用", "yòng", "DỤNG", "sử dụng", 5),
    ("田", "tián", "ĐIỀN", "ruộng đồng", 5),
    ("疋", "pǐ", "SƠ", "tấm vải, đơn vị đo vải", 5),
    ("疒", "nè", "NẠCH", "bệnh tật", 5),
    ("癶", "bō", "BÁT", "gạt ra, hai bàn chân", 5),
    ("白", "bái", "BẠCH", "màu trắng", 5),
    ("皮", "pí", "BÌ", "da, vỏ", 5),
    ("皿", "mǐn", "MÃNH", "bát đĩa, đồ đựng", 5),
    ("目", "mù", "MỤC", "con mắt", 5),
    ("矛", "máo", "MÂU", "cây giáo mác", 5),
    ("矢", "shǐ", "THỈ", "mũi tên", 5),
    ("石", "shí", "THẠCH", "hòn đá", 5),
    ("示", "shì", "THỊ", "chỉ bảo, thần linh", 5),
    ("禸", "róu", "NHỰU", "vết chân thú", 5),
    ("禾", "hé", "HÒA", "cây lúa", 5),
    ("穴", "xué", "HUYỆT", "hang động, lỗ", 5),
    ("立", "lì", "LẬP", "đứng thẳng, thành lập", 5),
    # 6 strokes (118-146)
    ("竹", "zhú", "TRÚC", "cây tre, trúc", 6),
    ("米", "mǐ", "MỄ", "hạt gạo", 6),
    ("糸", "mì", "MỊCH", "sợi tơ nhỏ", 6),
    ("缶", "fǒu", "PHẪU", "vò sành, đồ gốm", 6),
    ("网", "wǎng", "VÕNG", "cái lưới", 6),
    ("羊", "yáng", "DƯƠNG", "con dê, cừu", 6),
    ("羽", "yǔ", "VŨ", "lông vũ, cánh chim", 6),
    ("老", "lǎo", "LÃO", "già cả", 6),
    ("而", "ér", "NHI", "mà, râu cằm", 6),
    ("耒", "lěi", "LỖI", "cái cày", 6),
    ("耳", "ěr", "NHĨ", "lỗ tai", 6),
    ("聿", "yù", "DUẬT", "cây bút lông", 6),
    ("肉", "ròu", "NHỤC", "thịt, cơ thể", 6),
    ("臣", "chén", "THẦN", "bề tôi, quan lại", 6),
    ("自", "zì", "TỰ", "tự mình, cái mũi", 6),
    ("至", "zhì", "CHÍ", "đến nơi, cực điểm", 6),
    ("臼", "jiù", "CỮU", "cái cối giã gạo", 6),
    ("舌", "shé", "THIỆT", "cái lưỡi", 6),
    ("舛", "chuǎn", "SUYỄN", "sai trái, đối nghịch", 6),
    ("舟", "zhōu", "CHU", "chiếc thuyền", 6),
    ("艮", "gèn", "CẤN", "dừng lại, quẻ Cấn", 6),
    ("色", "sè", "SẮC", "màu sắc, nhan sắc", 6),
    ("艸", "cǎo", "THẢO", "cỏ cây", 6),
    ("虍", "hū", "HÔ", "vằn con hổ", 6),
    ("虫", "chóng", "TRÙNG", "sâu bọ, côn trùng", 6),
    ("血", "xuè", "HUYẾT", "máu", 6),
    ("行", "xíng", "HÀNH", "đi lại, hàng lối", 6),
    ("衣", "yī", "Y", "áo quần", 6),
    ("襾", "yà", "Á", "che đậy, phía tây", 6),
    # 7 strokes (147-166)
    ("見", "jiàn", "KIẾN", "nhìn thấy", 7),
    ("角", "jiǎo", "GIÁC", "cái sừng, góc", 7),
    ("言", "yán", "NGÔN", "lời nói", 7),
    ("谷", "gǔ", "CỐC", "thung lũng, khe núi", 7),
    ("豆", "dòu", "ĐẬU", "hạt đậu, bát chân cao", 7),
    ("豕", "shǐ", "THỈ", "con lợn, heo", 7),
    ("豸", "zhì", "TRÃI", "loài thú không chân", 7),
    ("貝", "bèi", "BỐI", "vỏ sò, tiền bạc", 7),
    ("赤", "chì", "XÍCH", "màu đỏ thắm", 7),
    ("走", "zǒu", "TẨU", "đi, chạy", 7),
    ("足", "zú", "TÚC", "bàn chân, đầy đủ", 7),
    ("身", "shēn", "THÂN", "thân thể", 7),
    ("車", "chē", "XA", "xe cộ", 7),
    ("辛", "xīn", "TÂN", "cay đắng, vất vả", 7),
    ("辰", "chén", "THẦN", "chi Thìn, thời gian", 7),
    ("辵", "chuò", "SƯỚC", "bước đi nhanh", 7),
    ("邑", "yì", "ẤP", "vùng đất, đô thị", 7),
    ("酉", "yǒu", "DẬU", "chi Dậu, bình rượu", 7),
    ("釆", "biàn", "BIỆN", "phân biệt, hái chọn", 7),
    ("里", "lǐ", "LÝ", "làng xóm, dặm", 7),
    # 8 strokes (167-175)
    ("金", "jīn", "KIM", "kim loại, vàng", 8),
    ("長", "cháng", "TRƯỜNG", "dài, trưởng thành", 8),
    ("門", "mén", "MÔN", "cánh cửa", 8),
    ("阜", "fù", "PHỤ", "gò đống, đồi đất", 8),
    ("隶", "lì", "ĐÃI", "kịp đến, phụ thuộc", 8),
    ("隹", "zhuī", "CHUY", "chim đuôi ngắn", 8),
    ("雨", "yǔ", "VŨ", "cơn mưa", 8),
    ("青", "qīng", "THANH", "màu xanh", 8),
    ("非", "fēi", "PHI", "không phải, sai trái", 8),
    # 9 strokes (176-186)
    ("面", "miàn", "DIỆN", "khuôn mặt, bề mặt", 9),
    ("革", "gé", "CÁCH", "da thuộc, thay đổi", 9),
    ("韋", "wéi", "VI", "da đã thuộc mềm", 9),
    ("韭", "jiǔ", "CỬU", "rau hẹ", 9),
    ("音", "yīn", "ÂM", "âm thanh", 9),
    ("頁", "yè", "HIỆT", "đầu người, trang sách", 9),
    ("風", "fēng", "PHONG", "gió", 9),
    ("飛", "fēi", "PHI", "bay lên", 9),
    ("食", "shí", "THỰC", "ăn uống, thức ăn", 9),
    ("首", "shǒu", "THỦ", "cái đầu, đứng đầu", 9),
    ("香", "xiāng", "HƯƠNG", "mùi thơm", 9),
    # 10 strokes (187-194)
    ("馬", "mǎ", "MÃ", "con ngựa", 10),
    ("骨", "gǔ", "CỐT", "xương cốt", 10),
    ("高", "gāo", "CAO", "cao lớn", 10),
    ("髟", "biāo", "TIÊU", "tóc dài", 10),
    ("鬥", "dòu", "ĐẤU", "chiến đấu", 10),
    ("鬯", "chàng", "SƯỚNG", "rượu cúng", 10),
    ("鬲", "lì", "CÁCH", "cái đỉnh ba chân", 10),
    ("鬼", "guǐ", "QUỶ", "ma quỷ", 10),
    # 11 strokes (195-200)
    ("魚", "yú", "NGƯ", "con cá", 11),
    ("鳥", "niǎo", "ĐIỂU", "con chim", 11),
    ("鹵", "lǔ", "LỖ", "đất mặn, muối", 11),
    ("鹿", "lù", "LỘC", "con hươu, nai", 11),
    ("麥", "mài", "MẠCH", "lúa mạch", 11),
    ("麻", "má", "MA", "cây gai, tê", 11),
    # 12 strokes (201-204)
    ("黃", "huáng", "HOÀNG", "màu vàng", 12),
    ("黍", "shǔ", "THỬ", "cây kê nếp", 12),
    ("黑", "hēi", "HẮC", "màu đen", 12),
    ("黹", "zhǐ", "CHỈ", "thêu thùa may vá", 12),
    # 13 strokes (205-208)
    ("黽", "mǐn", "MẪN", "con ếch, cố gắng", 13),
    ("鼎", "dǐng", "ĐỈNH", "cái đỉnh đồng", 13),
    ("鼓", "gǔ", "CỔ", "cái trống", 13),
    ("鼠", "shǔ", "THỬ", "con chuột", 13),
    # 14 strokes (209-210)
    ("鼻", "bí", "TỴ", "cái mũi", 14),
    ("齊", "qí", "TỀ", "ngay ngắn, đồng đều", 14),
    # 15 strokes (211)
    ("齒", "chǐ", "XỈ", "răng", 15),
    # 16 strokes (212-213)
    ("龍", "lóng", "LONG", "con rồng", 16),
    ("龜", "guī", "QUY", "con rùa", 16),
    # 17 strokes (214)
    ("龠", "yuè", "DƯỢC", "ống sáo cổ", 17),
]
assert len(KANGXI_214) == 214, f"Expected 214 Kangxi radicals, got {len(KANGXI_214)}"

KANGXI_SET = {row[0] for row in KANGXI_214}

# Map simplified / positional radical variants back to canonical Kangxi radicals
RADICAL_VARIANT_MAP: dict[str, str] = {
    "亻": "人", "⺅": "人", "𠆢": "人",
    "刂": "刀", "⺈": "刀",
    "⺉": "刀",
    "⺋": "卩", "㔾": "卩",
    "⺎": "尢", "⺏": "尢", "⺐": "尢", "⺑": "尢",
    "川": "巛",
    "彑": "彐", "⺕": "彐",
    "忄": "心", "⺗": "心",
    "户": "戶", "戸": "戶",
    "扌": "手", "龵": "手",
    "攵": "攴",
    "无": "无", "旡": "无",
    "氵": "水", "氺": "水",
    "灬": "火",
    "爫": "爪", "⺤": "爪",
    "丬": "爿",
    "牜": "牛", "⺧": "牛",
    "犭": "犬",
    "王": "玉", "⺩": "玉",
    "⺪": "疋",
    "礻": "示",
    "⺬": "示",
    "⺮": "竹",
    "纟": "糸", "糹": "糸", "⺰": "糸",
    "罒": "网", "⺲": "网", "⺳": "网", "⺴": "网", "罓": "网",
    "⺶": "羊", "⺷": "羊",
    "耂": "老",
    "⺼": "肉", "⺝": "肉",
    "艹": "艸", "⺿": "艸", "⻀": "艸", "䒑": "艸",
    "衤": "衣",
    "西": "襾", "覀": "襾",
    "见": "見",
    "讠": "言", "訁": "言",
    "贝": "貝",
    "⻊": "足",
    "车": "車",
    "辶": "辵", "⻌": "辵", "⻍": "辵", "⻎": "辵",
    "阝": "阜", "⻏": "邑", "⻖": "阜",
    "钅": "金", "釒": "金",
    "长": "長", "镸": "長",
    "门": "門",
    "⻗": "雨",
    "靑": "青",
    "韦": "韋",
    "页": "頁",
    "风": "風",
    "飞": "飛",
    "饣": "食", "飠": "食", "⻞": "食",
    "马": "馬",
    "鱼": "魚",
    "鸟": "鳥",
    "卤": "鹵",
    "麦": "麥",
    "黄": "黃",
    "黾": "黽",
    "齐": "齊",
    "齿": "齒",
    "龙": "龍",
    "龟": "龜",
    "⺜": "日",
    "⺥": "爪",
    "⺫": "目",
    "母": "毋",
    "⺳": "网",
    "⺾": "艸",
    "⻁": "虍",
    "⻇": "角",
    "⻈": "言",
    "⻉": "貝",
    "⻋": "車",
    "⻐": "金",
    "⻑": "長",
    "⻒": "長",
    "⻓": "長",
    "⻔": "門",
    "⻘": "青",
    "⻙": "韋",
    "⻚": "頁",
    "⻛": "風",
    "⻜": "飛",
    "⻝": "食",
    "⻟": "食",
    "⻠": "食",
    "⻢": "馬",
    "⻥": "魚",
    "⻦": "鳥",
    "⻧": "鹵",
    "⻨": "麥",
    "⻩": "黃",
    "⻪": "黽",
    "⻫": "齊",
    "⻬": "齊",
    "⻭": "齒",
    "⻮": "齒",
    "⻯": "龍",
    "⻰": "龍",
    "⻲": "龜",
    "⻳": "龜",
}

# Characters with 月 on left/bottom that are actually 肉 (flesh) radical, not moon
FLESH_RADICAL_CHARS = set(
    "肚胃腹肌肺肝胆肾肠脑脸腰腿脚背肩胸臂膀膝股肛脾胰腺膜脂肥胖肿胀脉脖腋腔脱腐腥臊臊脏胳膊肘脆胶胸能育背肯胡胃脉"
)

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
    "l": "Thành ngữ / Cụm cố định",
    "i": "Thành ngữ",
    "j": "Từ viết tắt",
}

# ---------------------------------------------------------------------------
# Pinyin utilities (numeric -> tone-marked, tone-marked -> plain)
# ---------------------------------------------------------------------------
TONE_MARKS = {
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
    py = py.replace("\u200b", "").strip()
    if not py:
        return ""
    parts = re.split(r"\s+", py)
    return " ".join(numeric_syllable_to_marked(p) for p in parts if p)


def strip_pinyin_plain(py: str) -> str:
    s = py.replace("\u200b", " ").strip().lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"[^a-z0-9\s]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def clean_pinyin(py: str) -> str:
    return re.sub(r"\s+", " ", py.replace("\u200b", " ").strip())


def is_cjk_char(ch: str) -> bool:
    cp = ord(ch)
    return (
        (0x4E00 <= cp <= 0x9FFF)
        or (0x3400 <= cp <= 0x4DBF)
        or (0x20000 <= cp <= 0x2A6DF)
        or (0xF900 <= cp <= 0xFAFF)
    )


def has_cjk(s: str) -> bool:
    return any(is_cjk_char(ch) for ch in s)


def normalize_radical(rad: str, char: str = "") -> str:
    if char and char in FLESH_RADICAL_CHARS:
        return "肉"
    if not rad:
        return ""
    if rad in KANGXI_SET:
        return rad
    mapped = RADICAL_VARIANT_MAP.get(rad, "")
    if mapped in KANGXI_SET:
        return mapped
    return rad if rad in KANGXI_SET else ""


def clean_hv(hv_raw: str) -> str:
    if not hv_raw:
        return ""
    s = hv_raw.strip()
    # If multiple readings separated by 、 or , take first 1-2 clean ones
    parts = [p.strip() for p in re.split(r"[、,;；/]+", s) if p.strip()]
    if not parts:
        return ""
    primary = parts[0]
    return primary.upper()


def clean_short_vi(vi_raw: str, max_len: int = 90) -> str:
    if not vi_raw:
        return ""
    s = vi_raw.replace("；", "; ").replace("  ", " ").strip(" ;/,.")
    # Collapse excess spaces
    s = re.sub(r"\s+", " ", s)
    if len(s) <= max_len:
        return s
    # Truncate cleanly at semicolon or comma boundary
    cut = s[:max_len]
    for sep in (";", ","):
        pos = cut.rfind(sep)
        if pos >= max_len // 2:
            return cut[:pos].strip()
    return cut.rsplit(" ", 1)[0].strip() + "…"


# ---------------------------------------------------------------------------
# 30 Hand-Crafted Hanzii-Grade Rich Entries (curated_rich.json)
# ---------------------------------------------------------------------------
def build_curated_rich() -> dict[str, dict[str, Any]]:
    entries: list[dict[str, Any]] = [
        {
            "w": "肚子",
            "tr": "肚子",
            "py": "dùzi",
            "pys": ["dùzi", "dǔzi"],
            "hv": "ĐỖ TỬ",
            "rad": "肉",
            "hsk": "HSK 4",
            "tocfl": "TOCFL 1",
            "rank": 1423,
            "vi": "bụng; cái bụng; bắp; lòng, tâm",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "bụng; cái bụng",
                            "cn_gloss": "人或动物的腹部",
                            "examples": [
                                {"cn": "她的肚子有点疼。", "py": "tā de dùzi yǒudiǎn téng.", "vi": "Bụng của cô ấy hơi đau."},
                                {"cn": "我饿得肚子咕咕叫。", "py": "wǒ è de dùzi gūgū jiào.", "vi": "Tôi đói đến mức bụng kêu ùng ục."},
                                {"cn": "吃太多冷饮容易拉肚子。", "py": "chī tài duō lěngyǐn róngyì lā dùzi.", "vi": "Uống quá nhiều đồ lạnh rất dễ bị đau bụng tiêu chảy."},
                            ],
                        },
                        {
                            "vi": "bắp; bụng (vật có hình dáng giống cái bụng)",
                            "cn_gloss": "像肚子一样圆而鼓起的部分",
                            "examples": [
                                {"cn": "她的腿肚子有点抽筋。", "py": "tā de tuǐdùzi yǒudiǎn chōujīn.", "vi": "Bắp chân của cô ấy bị chuột rút nhẹ."},
                                {"cn": "这个花瓶的肚子圆圆的，很好看。", "py": "zhège huāpíng de dùzi yuányuán de, hěn hǎokàn.", "vi": "Phần bụng của chiếc bình hoa này tròn trịa, rất đẹp."},
                            ],
                        },
                        {
                            "vi": "bụng; lòng; tâm; tấm lòng",
                            "cn_gloss": "借指内心",
                            "examples": [
                                {"cn": "他肚子里的烦恼很多。", "py": "tā dùzi lǐ de fánnǎo hěnduō.", "vi": "Anh ta có nhiều phiền muộn trong lòng."},
                                {"cn": "他一肚子委屈，不知道跟谁说。", "py": "tā yí dùzi wěiqu, bù zhīdào gēn shéi shuō.", "vi": "Anh ấy đầy một bụng ấm ức, chẳng biết kể cùng ai."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个肚子", "phrase_py": "yí gè dùzi", "pattern": "số + lượng từ + danh từ"},
                {"w": "只", "py": "zhī", "hv": "CHỈ", "phrase_cn": "一只肚子", "phrase_py": "yì zhī dùzi", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "腹部", "py": "fùbù", "hv": "PHÚC BỘ", "vi": "phần bụng (văn viết, y học)"},
                {"w": "肚皮", "py": "dùpí", "hv": "ĐỖ BÌ", "vi": "da bụng; cái bụng"},
                {"w": "胃", "py": "wèi", "hv": "VỊ", "vi": "dạ dày"},
            ],
            "cmp": [
                {"w": "拉肚子", "py": "lā dùzi", "hv": "LẠP ĐỖ TỬ", "vi": "đau bụng đi ngoài, tiêu chảy"},
                {"w": "肚子痛", "py": "dùzi tòng", "hv": "ĐỖ TỬ THỐNG", "vi": "đau bụng"},
                {"w": "肚子疼", "py": "dùzi téng", "hv": "ĐỖ TỬ ĐÔNG", "vi": "đau bụng"},
                {"w": "腿肚子", "py": "tuǐdùzi", "hv": "THOÁI ĐỖ TỬ", "vi": "bắp chân"},
                {"w": "空肚子", "py": "kōng dùzi", "hv": "KHÔNG ĐỖ TỬ", "vi": "bụng rỗng, bụng đói"},
                {"w": "一肚子", "py": "yí dùzi", "hv": "NHẤT ĐỖ TỬ", "vi": "đầy một bụng (tâm sự, giận dữ)"},
            ],
            "diff": [
                {
                    "pair": ["胃", "肚子"],
                    "items": [
                        {"w": "胃", "note_vi": "Dùng trong văn viết và y học, chỉ riêng cơ quan dạ dày."},
                        {"w": "肚子", "note_vi": "Dùng trong khẩu ngữ, chỉ toàn bộ vùng bụng."},
                    ],
                    "summary_vi": "Nói đúng ra, trong 肚子 không chỉ có dạ dày (胃) mà còn có các cơ quan tiêu hóa và bài tiết khác nên hai từ này không phải là từ đồng nghĩa hoàn toàn.",
                }
            ],
        },
        {
            "w": "缝",
            "tr": "縫",
            "py": "fèng",
            "pys": ["fèng", "féng"],
            "hv": "PHÙNG",
            "rad": "糸",
            "hsk": "HSK 7-9",
            "tocfl": "TOCFL 4",
            "rank": 4279,
            "vi": "kẽ, kẽ hở, khe; mối ghép, đường may; may, khâu",
            "pos_defs": [
                {
                    "pos": "Danh từ (fèng)",
                    "items": [
                        {
                            "vi": "kẽ; kẽ hở; khe",
                            "cn_gloss": "缝隙",
                            "examples": [
                                {"cn": "墙上有一道裂缝。", "py": "qiáng shàng yǒu yí dào lièfèng.", "vi": "Tường có một vết nứt."},
                                {"cn": "把门拉开一条缝。", "py": "bǎ mén lākāi yì tiáo fèng.", "vi": "Kéo hé cửa ra một khe nhỏ."},
                            ],
                        },
                        {
                            "vi": "mối ghép; mối nối; đường may; đường khâu",
                            "cn_gloss": "接合的地方",
                            "examples": [
                                {"cn": "无缝钢管", "py": "wúfèng gāngguǎn", "vi": "Thép không mối nối"},
                                {"cn": "这件衣服的接缝非常整齐。", "py": "zhè jiàn yīfu de jiēfèng fēicháng zhěngqí.", "vi": "Đường may nối của chiếc áo này rất ngay ngắn."},
                            ],
                        },
                    ],
                },
                {
                    "pos": "Động từ (féng)",
                    "items": [
                        {
                            "vi": "may; khâu; vá",
                            "cn_gloss": "用针线连缀",
                            "examples": [
                                {"cn": "她帮孩子把扣子缝好了。", "py": "tā bāng háizi bǎ kòuzi féng hǎo le.", "vi": "Cô ấy đã giúp con khâu xong cúc áo."},
                                {"cn": "医生给他的伤口缝了五针。", "py": "yīshēng gěi tā de shāngkǒu féng le wǔ zhēn.", "vi": "Bác sĩ khâu năm mũi cho vết thương của anh ấy."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "道", "py": "dào", "hv": "ĐẠO", "phrase_cn": "一道缝", "phrase_py": "yí dào fèng", "pattern": "số + lượng từ + danh từ"},
                {"w": "条", "py": "tiáo", "hv": "ĐIỀU", "phrase_cn": "一条缝", "phrase_py": "yì tiáo fèng", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "缝隙", "py": "fèngxì", "hv": "PHÙNG KHÍCH", "vi": "khe hở, kẽ hở"},
                {"w": "裂缝", "py": "lièfèng", "hv": "LIỆT PHÙNG", "vi": "vết nứt"},
            ],
            "cmp": [
                {"w": "缝隙", "py": "fèngxì", "hv": "PHÙNG KHÍCH", "vi": "khe hở, kẽ hở"},
                {"w": "裂缝", "py": "lièfèng", "hv": "LIỆT PHÙNG", "vi": "vết nứt"},
                {"w": "无缝", "py": "wúfèng", "hv": "VÔ PHÙNG", "vi": "không mối nối, liền mạch"},
                {"w": "裁缝", "py": "cáifeng", "hv": "TÀI PHÙNG", "vi": "thợ may; cắt may"},
                {"w": "缝纫机", "py": "féngrènjī", "hv": "PHÙNG NHẪN CƠ", "vi": "máy may, máy khâu"},
                {"w": "缝合", "py": "fénghé", "hv": "PHÙNG HỢP", "vi": "khâu vết thương"},
            ],
            "diff": [
                {
                    "pair": ["缝 (fèng)", "缝 (féng)"],
                    "items": [
                        {"w": "缝 (fèng)", "note_vi": "Thanh 4, là Danh từ chỉ khe hở, vết nứt, mối nối (一道缝, 裂缝, 无缝)."},
                        {"w": "缝 (féng)", "note_vi": "Thanh 2, là Động từ chỉ hành động may, khâu (缝衣服, 缝针, 裁缝)."},
                    ],
                    "summary_vi": "Chữ 缝 là từ đa âm (多音字): đọc thanh 4 (fèng) khi chỉ khe/mối nối, đọc thanh 2 (féng) khi chỉ hành động khâu/may.",
                }
            ],
        },
        {
            "w": "胃",
            "tr": "胃",
            "py": "wèi",
            "pys": ["wèi"],
            "hv": "VỊ",
            "rad": "肉",
            "hsk": "HSK 5",
            "tocfl": "TOCFL 3",
            "rank": 3072,
            "vi": "dạ dày; bao tử",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "dạ dày; bao tử",
                            "cn_gloss": "消化器官的一部分",
                            "examples": [
                                {"cn": "他最近经常胃痛，得按时吃饭。", "py": "tā zuìjìn jīngcháng wèitòng, děi ànshí chīfàn.", "vi": "Gần đây anh ấy hay bị đau dạ dày, phải ăn cơm đúng giờ."},
                                {"cn": "空腹喝咖啡对胃不好。", "py": "kōngfù hē kāfēi duì wèi bù hǎo.", "vi": "Uống cà phê lúc bụng đói không tốt cho dạ dày."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个胃", "phrase_py": "yí gè wèi", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "肚子", "py": "dùzi", "hv": "ĐỖ TỬ", "vi": "bụng (khẩu ngữ)"},
                {"w": "胃口", "py": "wèikǒu", "hv": "VỊ KHẨU", "vi": "khẩu vị, sự ngon miệng"},
            ],
            "cmp": [
                {"w": "胃口", "py": "wèikǒu", "hv": "VỊ KHẨU", "vi": "khẩu vị, hứng thú ăn uống"},
                {"w": "胃病", "py": "wèibìng", "hv": "VỊ BỆNH", "vi": "bệnh dạ dày"},
                {"w": "胃痛", "py": "wèitòng", "hv": "VỊ THỐNG", "vi": "đau dạ dày"},
                {"w": "养胃", "py": "yǎng wèi", "hv": "DƯỠNG VỊ", "vi": "bồi bổ dạ dày"},
                {"w": "胃酸", "py": "wèisuān", "hv": "VỊ TOAN", "vi": "axit dạ dày"},
            ],
            "diff": [
                {
                    "pair": ["胃", "肚子"],
                    "items": [
                        {"w": "胃", "note_vi": "Chỉ chính xác cơ quan dạ dày trong hệ tiêu hóa."},
                        {"w": "肚子", "note_vi": "Chỉ chung vùng bụng bên ngoài lẫn khoang bụng."},
                    ],
                    "summary_vi": "Khi khám bệnh đau bao tử dùng 胃痛/胃不舒服; khi nói chung chung đau bụng hoặc đói bụng dùng 肚子疼/肚子饿.",
                }
            ],
        },
        {
            "w": "腹部",
            "tr": "腹部",
            "py": "fùbù",
            "pys": ["fùbù"],
            "hv": "PHÚC BỘ",
            "rad": "肉",
            "hsk": "HSK 7-9",
            "tocfl": "TOCFL 4",
            "rank": 6969,
            "vi": "phần bụng; vùng bụng (văn viết, y học)",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "vùng bụng; phần bụng (cơ thể người, động vật hoặc côn trùng)",
                            "cn_gloss": "人或动物躯干胸部以下的部分",
                            "examples": [
                                {"cn": "医生仔细检查了他的腹部。", "py": "yīshēng zǐxì jiǎnchá le tā de fùbù.", "vi": "Bác sĩ đã kiểm tra kỹ vùng bụng của anh ấy."},
                                {"cn": "每天坚持锻炼可以减少腹部脂肪。", "py": "měitiān jiānchí duànliàn kěyǐ jiǎnshǎo fùbù zhīfáng.", "vi": "Kiên trì tập luyện mỗi ngày có thể giảm mỡ vùng bụng."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个腹部区域", "phrase_py": "yí gè fùbù qūyù", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "肚子", "py": "dùzi", "hv": "ĐỖ TỬ", "vi": "bụng (khẩu ngữ)"},
                {"w": "小腹", "py": "xiǎofù", "hv": "TIỂU PHÚC", "vi": "bụng dưới"},
            ],
            "cmp": [
                {"w": "下腹部", "py": "xià fùbù", "hv": "HẠ PHÚC BỘ", "vi": "vùng bụng dưới"},
                {"w": "腹部肌肉", "py": "fùbù jīròu", "hv": "PHÚC BỘ CƠ NHỤC", "vi": "cơ bụng"},
                {"w": "腹痛", "py": "fùtòng", "hv": "PHÚC THỐNG", "vi": "đau bụng (y học)"},
                {"w": "腹泻", "py": "fùxiè", "hv": "PHÚC TẢ", "vi": "tiêu chảy"},
            ],
            "diff": [
                {
                    "pair": ["腹部", "肚子"],
                    "items": [
                        {"w": "腹部", "note_vi": "Sắc thái trang trọng, dùng trong văn viết, y khoa, thể hình."},
                        {"w": "肚子", "note_vi": "Sắc thái đời thường, giao tiếp hằng ngày."},
                    ],
                    "summary_vi": "腹部 và 肚子 cùng chỉ vùng bụng, nhưng 腹部 dùng trong báo cáo y tế/thể thao còn 肚子 dùng trong khẩu ngữ.",
                }
            ],
        },
        {
            "w": "裁缝",
            "tr": "裁縫",
            "py": "cáifeng",
            "pys": ["cáifeng"],
            "hv": "TÀI PHÙNG",
            "rad": "衣",
            "hsk": "HSK 6",
            "tocfl": "TOCFL 4",
            "rank": 8840,
            "vi": "thợ may; nghề cắt may",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "thợ may; nhà may",
                            "cn_gloss": "以裁剪和缝制衣服为职业的人",
                            "examples": [
                                {"cn": "街角那家老裁缝铺手艺特别好。", "py": "jiējiǎo nà jiā lǎo cáifengpù shǒuyì tèbié hǎo.", "vi": "Tiệm may lâu năm ở góc phố đó tay nghề đặc biệt khéo."},
                                {"cn": "我想找一位裁缝把裤脚改短一点。", "py": "wǒ xiǎng zhǎo yí wèi cáifeng bǎ kùjiǎo gǎi duǎn yìdiǎn.", "vi": "Tôi muốn tìm một thợ may lên gấu quần ngắn đi một chút."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "cắt may quần áo",
                            "cn_gloss": "裁剪缝制衣服",
                            "examples": [
                                {"cn": "这套西装是量身裁缝的。", "py": "zhè tào xīzhuāng shì liángshēn cáifeng de.", "vi": "Bộ vest này được cắt may theo số đo riêng."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "位", "py": "wèi", "hv": "VỊ", "phrase_cn": "一位裁缝", "phrase_py": "yí wèi cáifeng", "pattern": "số + lượng từ + danh từ"},
                {"w": "名", "py": "míng", "hv": "DANH", "phrase_cn": "一名裁缝", "phrase_py": "yì míng cáifeng", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "服装师", "py": "fúzhuāngshī", "hv": "PHỤC TRANG SƯ", "vi": "nhà tạo mẫu/thợ may trang phục"},
            ],
            "cmp": [
                {"w": "裁缝铺", "py": "cáifengpù", "hv": "TÀI PHÙNG PHỐ", "vi": "tiệm may, hiệu may"},
                {"w": "裁缝店", "py": "cáifengdiàn", "hv": "TÀI PHÙNG ĐIẾM", "vi": "cửa hàng may đo"},
                {"w": "裁剪", "py": "cáijiǎn", "hv": "TÀI TIỄN", "vi": "cắt vải, cắt xén"},
                {"w": "缝纫", "py": "féngrèn", "hv": "PHÙNG NHẪN", "vi": "may vá, khâu vá"},
            ],
            "diff": [],
        },
        {
            "w": "阿里巴巴",
            "tr": "阿里巴巴",
            "py": "Ālǐbābā",
            "pys": ["Ālǐbābā"],
            "hv": "A LÝ BA BA",
            "rad": "阜",
            "hsk": "Thương mại",
            "tocfl": "",
            "rank": 3200,
            "vi": "Alibaba (tập đoàn & sàn thương mại điện tử B2B hàng đầu Trung Quốc; nhân vật Nghìn lẻ một đêm)",
            "pos_defs": [
                {
                    "pos": "Danh từ riêng",
                    "items": [
                        {
                            "vi": "Tập đoàn Alibaba; sàn thương mại điện tử Alibaba (trụ sở tại Hàng Châu)",
                            "cn_gloss": "中国著名的电子商务和科技集团",
                            "examples": [
                                {"cn": "我们在阿里巴巴上找到了靠谱的工厂供应商。", "py": "wǒmen zài Ālǐbābā shàng zhǎodào le kàopǔ de gōngchǎng gōngyìngshāng.", "vi": "Chúng tôi đã tìm được nhà cung cấp nhà máy uy tín trên Alibaba."},
                                {"cn": "阿里巴巴总部位于中国杭州。", "py": "Ālǐbābā zǒngbù wèiyú Zhōngguó Hángzhōu.", "vi": "Trụ sở chính của Alibaba đặt tại Hàng Châu, Trung Quốc."},
                            ],
                        },
                        {
                            "vi": "Ali Baba (nhân vật trong truyện cổ tích Nghìn lẻ một đêm)",
                            "cn_gloss": "《一千零一夜》中的故事人物",
                            "examples": [
                                {"cn": "《阿里巴巴和四十大盗》是家喻户晓的故事。", "py": "《Ālǐbābā hé sìshí dàdào》 shì jiāyùhùxiǎo de gùshi.", "vi": "Alibaba và bốn mươi tên cướp là câu chuyện ai cũng biết."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "家", "py": "jiā", "hv": "GIA", "phrase_cn": "一家像阿里巴巴这样的企业", "phrase_py": "yì jiā xiàng Ālǐbābā zhèyàng de qǐyè", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "阿里", "py": "Ālǐ", "hv": "A LÝ", "vi": "Alibaba (gọi tắt)"},
                {"w": "1688", "py": "yāo liù bā bā", "hv": "1688", "vi": "sàn bán sỉ nội địa của Alibaba"},
            ],
            "cmp": [
                {"w": "阿里云", "py": "Ālǐyún", "hv": "A LÝ VÂN", "vi": "Alibaba Cloud"},
                {"w": "阿里巴巴国际站", "py": "Ālǐbābā Guójìzhàn", "hv": "A LÝ BA BA QUỐC TẾ TRẠM", "vi": "Alibaba.com (sàn quốc tế)"},
                {"w": "阿里旺旺", "py": "Ālǐ Wàngwàng", "hv": "A LÝ VƯỢNG VƯỢNG", "vi": "ứng dụng chat AliWangWang"},
            ],
            "diff": [],
        },
        {
            "w": "供应商",
            "tr": "供應商",
            "py": "gōngyìngshāng",
            "pys": ["gōngyìngshāng"],
            "hv": "CUNG ỨNG THƯƠNG",
            "rad": "人",
            "hsk": "HSK 6",
            "tocfl": "TOCFL 4",
            "rank": 3580,
            "vi": "nhà cung cấp; đơn vị cung ứng",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "nhà cung cấp (hàng hóa, nguyên vật liệu, dịch vụ)",
                            "cn_gloss": "向企业或客户供应商品、原材料或服务的单位",
                            "examples": [
                                {"cn": "我们正在对比三家供应商的报价和交期。", "py": "wǒmen zhèngzài duìbǐ sān jiā gōngyìngshāng de bàojià hé jiāoqī.", "vi": "Chúng tôi đang so sánh báo giá và thời gian giao hàng của ba nhà cung cấp."},
                                {"cn": "选择稳定的供应商对电商运营至关重要。", "py": "xuǎnzé wěndìng de gōngyìngshāng duì diànshāng yùnyíng zhìguān zhòngyào.", "vi": "Lựa chọn nhà cung cấp ổn định cực kỳ quan trọng đối với vận hành thương mại điện tử."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "家", "py": "jiā", "hv": "GIA", "phrase_cn": "一家供应商", "phrase_py": "yì jiā gōngyìngshāng", "pattern": "số + lượng từ + danh từ"},
                {"w": "位", "py": "wèi", "hv": "VỊ", "phrase_cn": "一位供应商代表", "phrase_py": "yí wèi gōngyìngshāng dàibiǎo", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "供货商", "py": "gōnghuòshāng", "hv": "CUNG HÓA THƯƠNG", "vi": "nhà cung cấp hàng hóa"},
                {"w": "厂家", "py": "chǎngjiā", "hv": "XƯỞNG GIA", "vi": "nhà sản xuất, xưởng"},
            ],
            "cmp": [
                {"w": "供应链", "py": "gōngyìngliàn", "hv": "CUNG ỨNG LIÊN", "vi": "chuỗi cung ứng"},
                {"w": "优质供应商", "py": "yōuzhì gōngyìngshāng", "hv": "ƯU CHẤT CUNG ỨNG THƯƠNG", "vi": "nhà cung cấp chất lượng cao"},
                {"w": "核心供应商", "py": "héxīn gōngyìngshāng", "hv": "HẠCH TÂM CUNG ỨNG THƯƠNG", "vi": "nhà cung cấp cốt lõi"},
                {"w": "供应商管理", "py": "gōngyìngshāng guǎnlǐ", "hv": "CUNG ỨNG THƯƠNG QUẢN LÝ", "vi": "quản trị nhà cung cấp"},
            ],
            "diff": [
                {
                    "pair": ["供应商", "厂家"],
                    "items": [
                        {"w": "供应商", "note_vi": "Bao gồm cả nhà máy lẫn công ty thương mại cung ứng hàng/dịch vụ."},
                        {"w": "厂家", "note_vi": "Chỉ trực tiếp nhà máy, xưởng sản xuất gốc."},
                    ],
                    "summary_vi": "Trên Alibaba, 供应商 có thể là công ty thương mại (贸易公司) hoặc nhà máy (厂家); khi hỏi nguồn gốc thường hỏi '你们是厂家吗?'.",
                }
            ],
        },
        {
            "w": "采购",
            "tr": "採購",
            "py": "cǎigòu",
            "pys": ["cǎigòu"],
            "hv": "THÁI CẤU",
            "rad": "手",
            "hsk": "HSK 5",
            "tocfl": "TOCFL 4",
            "rank": 4120,
            "vi": "thu mua; mua sắm số lượng lớn; đặt mua hàng",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "thu mua; mua hàng (thường cho doanh nghiệp, dự án, số lượng lớn)",
                            "cn_gloss": "大量选购商品或原材料",
                            "examples": [
                                {"cn": "公司决定从中国采购一批新设备。", "py": "gōngsī juédìng cóng Zhōngguó cǎigòu yì pī xīn shèbèi.", "vi": "Công ty quyết định thu mua một lô thiết bị mới từ Trung Quốc."},
                                {"cn": "采购前一定要先确认样品质量。", "py": "cǎigòu qián yídìng yào xiān quèrèn yàngpǐn zhìliàng.", "vi": "Trước khi thu mua nhất định phải xác nhận chất lượng hàng mẫu trước."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "bộ phận thu mua; nhân viên mua hàng",
                            "cn_gloss": "负责采购工作的人员或部门",
                            "examples": [
                                {"cn": "她是负责海外采购的经理。", "py": "tā shì fùzé hǎiwài cǎigòu de jīnglǐ.", "vi": "Cô ấy là trưởng phòng phụ trách thu mua nước ngoài."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "批", "py": "pī", "hv": "PHÊ", "phrase_cn": "一批采购订单", "phrase_py": "yì pī cǎigòu dìngdān", "pattern": "số + lượng từ + danh từ"},
                {"w": "次", "py": "cì", "hv": "THỨ", "phrase_cn": "一次采购", "phrase_py": "yí cì cǎigòu", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "购买", "py": "gòumǎi", "hv": "CẤU MÃI", "vi": "mua, mua sắm"},
                {"w": "进货", "py": "jìnhuò", "hv": "TIẾN HÓA", "vi": "nhập hàng"},
            ],
            "cmp": [
                {"w": "采购商", "py": "cǎigòushāng", "hv": "THÁI CẤU THƯƠNG", "vi": "nhà thu mua, bên mua"},
                {"w": "采购单", "py": "cǎigòudān", "hv": "THÁI CẤU ĐƠN", "vi": "đơn đặt mua hàng (PO)"},
                {"w": "采购成本", "py": "cǎigòu chéngběn", "hv": "THÁI CẤU THÀNH BỔN", "vi": "chi phí thu mua"},
                {"w": "批量采购", "py": "pīliàng cǎigòu", "hv": "PHÊ LƯỢNG THÁI CẤU", "vi": "mua hàng theo lô lớn"},
            ],
            "diff": [
                {
                    "pair": ["采购", "购买"],
                    "items": [
                        {"w": "采购", "note_vi": "Thu mua quy mô lớn, chuyên nghiệp, thường dùng trong doanh nghiệp và thương mại B2B."},
                        {"w": "购买", "note_vi": "Mua sắm nói chung, dùng cho cả cá nhân lẫn tổ chức."},
                    ],
                    "summary_vi": "Đi siêu thị mua đồ dùng 购买/买; doanh nghiệp nhập hàng từ nhà máy dùng 采购.",
                }
            ],
        },
        {
            "w": "报价",
            "tr": "報價",
            "py": "bàojià",
            "pys": ["bàojià"],
            "hv": "BÁO GIÁ",
            "rad": "手",
            "hsk": "HSK 6",
            "tocfl": "TOCFL 4",
            "rank": 5210,
            "vi": "báo giá; bảng báo giá; mức giá chào bán",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "báo giá; đưa ra mức giá giao dịch",
                            "cn_gloss": "卖方向买方说明商品的价格",
                            "examples": [
                                {"cn": "请按一万件的数量给我们重新报价。", "py": "qǐng àn yí wàn jiàn de shùliàng gěi wǒmen chóngxīn bàojià.", "vi": "Vui lòng báo giá lại cho chúng tôi theo số lượng 10.000 sản phẩm."},
                                {"cn": "这个报价包含运费和包装费吗？", "py": "zhège bàojià bāohán yùnfèi hé bāozhuāngfèi ma?", "vi": "Mức báo giá này đã bao gồm phí vận chuyển và đóng gói chưa?"},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "giá chào; bảng báo giá",
                            "cn_gloss": "报出的价格",
                            "examples": [
                                {"cn": "麻烦发一份最新的产品报价单。", "py": "máfan fā yí fèn zuìxīn de chǎnpǐn bàojiàdān.", "vi": "Phiền bạn gửi một bảng báo giá sản phẩm mới nhất."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "份", "py": "fèn", "hv": "PHẦN", "phrase_cn": "一份报价单", "phrase_py": "yí fèn bàojiàdān", "pattern": "số + lượng từ + danh từ"},
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个报价", "phrase_py": "yí gè bàojià", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "出价", "py": "chūjià", "hv": "XUẤT GIÁ", "vi": "ra giá, trả giá"},
                {"w": "开价", "py": "kāijià", "hv": "KHAI GIÁ", "vi": "hét giá, phát giá"},
            ],
            "cmp": [
                {"w": "报价单", "py": "bàojiàdān", "hv": "BÁO GIÁ ĐƠN", "vi": "bảng báo giá (Quotation)"},
                {"w": "含税报价", "py": "hánshuì bàojià", "hv": "HÀM THUẾ BÁO GIÁ", "vi": "báo giá đã bao gồm thuế"},
                {"w": "最低报价", "py": "zuìdī bàojià", "hv": "TỐI ĐÊ BÁO GIÁ", "vi": "mức báo giá thấp nhất"},
                {"w": "询价", "py": "xúnjià", "hv": "TUÂN GIÁ", "vi": "hỏi giá (RFQ)"},
            ],
            "diff": [],
        },
        {
            "w": "样品",
            "tr": "樣品",
            "py": "yàngpǐn",
            "pys": ["yàngpǐn"],
            "hv": "DẠNG PHẨM",
            "rad": "木",
            "hsk": "HSK 6",
            "tocfl": "TOCFL 4",
            "rank": 5490,
            "vi": "hàng mẫu; sản phẩm mẫu; vật mẫu",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "hàng mẫu; sản phẩm mẫu dùng để kiểm tra chất lượng",
                            "cn_gloss": "作为标准或供检验参考的物品",
                            "examples": [
                                {"cn": "我们可以先寄两件样品给您确认。", "py": "wǒmen kěyǐ xiān jì liǎng jiàn yàngpǐn gěi nín quèrèn.", "vi": "Chúng tôi có thể gửi trước hai chiếc hàng mẫu để anh/chị xác nhận."},
                                {"cn": "大货的质量必须与样品保持一致。", "py": "dàhuò de zhìliàng bìxū yǔ yàngpǐn bǎochí yízhì.", "vi": "Chất lượng hàng sản xuất đại trà phải đồng nhất với hàng mẫu."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "份", "py": "fèn", "hv": "PHẦN", "phrase_cn": "一份样品", "phrase_py": "yí fèn yàngpǐn", "pattern": "số + lượng từ + danh từ"},
                {"w": "件", "py": "jiàn", "hv": "KIỆN", "phrase_cn": "两件样品", "phrase_py": "liǎng jiàn yàngpǐn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "样本", "py": "yàngběn", "hv": "DẠNG BỔN", "vi": "mẫu thử, tập mẫu (catalogue)"},
                {"w": "样板", "py": "yàngbǎn", "hv": "DẠNG BẢN", "vi": "mẫu chuẩn, mô hình mẫu"},
            ],
            "cmp": [
                {"w": "样品费", "py": "yàngpǐnfèi", "hv": "DẠNG PHẨM PHÍ", "vi": "phí làm hàng mẫu"},
                {"w": "免费样品", "py": "miǎnfèi yàngpǐn", "hv": "MIỄN PHÍ DẠNG PHẨM", "vi": "hàng mẫu miễn phí"},
                {"w": "寄样品", "py": "jì yàngpǐn", "hv": "KÝ DẠNG PHẨM", "vi": "gửi hàng mẫu"},
                {"w": "产前样", "py": "chǎnqiányàng", "hv": "SẢN TIỀN DẠNG", "vi": "mẫu trước sản xuất"},
            ],
            "diff": [],
        },
        {
            "w": "发货",
            "tr": "發貨",
            "py": "fāhuò",
            "pys": ["fāhuò"],
            "hv": "PHÁT HÓA",
            "rad": "癶",
            "hsk": "HSK 5",
            "tocfl": "TOCFL 4",
            "rank": 4890,
            "vi": "giao hàng; xuất hàng; gửi hàng đi",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "xuất hàng; gửi hàng đi cho khách",
                            "cn_gloss": "把货物发出运送给买方",
                            "examples": [
                                {"cn": "付款后四十八小时内安排发货。", "py": "fùkuǎn hòu sìshíbā xiǎoshí nèi ānpái fāhuò.", "vi": "Sắp xếp gửi hàng trong vòng 48 giờ sau khi thanh toán."},
                                {"cn": "请确认一下这批货什么时候能发货。", "py": "qǐng quèrèn yíxià zhè pī huò shénme shíhou néng fāhuò.", "vi": "Vui lòng xác nhận giúp lô hàng này khi nào có thể xuất kho."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "批", "py": "pī", "hv": "PHÊ", "phrase_cn": "分批发货", "phrase_py": "fēnpī fāhuò", "pattern": "cụm động từ"},
            ],
            "syn": [
                {"w": "出货", "py": "chūhuò", "hv": "XUẤT HÓA", "vi": "xuất hàng"},
                {"w": "寄货", "py": "jìhuò", "hv": "KÝ HÓA", "vi": "gửi hàng"},
            ],
            "cmp": [
                {"w": "发货单", "py": "fāhuòdān", "hv": "PHÁT HÓA ĐƠN", "vi": "phiếu xuất hàng / giao hàng"},
                {"w": "发货时间", "py": "fāhuò shíjiān", "hv": "PHÁT HÓA THỜI GIAN", "vi": "thời gian gửi hàng"},
                {"w": "现货发货", "py": "xiànhuò fāhuò", "hv": "HIỆN HÓA PHÁT HÓA", "vi": "giao hàng có sẵn"},
                {"w": "延迟发货", "py": "yánchí fāhuò", "hv": "DIÊN TRÌ PHÁT HÓA", "vi": "giao hàng chậm trễ"},
            ],
            "diff": [],
        },
        {
            "w": "物流",
            "tr": "物流",
            "py": "wùliú",
            "pys": ["wùliú"],
            "hv": "VẬT LƯU",
            "rad": "牛",
            "hsk": "HSK 5",
            "tocfl": "TOCFL 4",
            "rank": 3760,
            "vi": "logistics; vận chuyển hàng hóa; kho vận",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "hệ thống vận chuyển, kho vận, logistics",
                            "cn_gloss": "物品从供应地向接收地的实体流动过程",
                            "examples": [
                                {"cn": "可以在手机上实时追踪物流信息。", "py": "kěyǐ zài shǒujī shàng shíshí zhuīzōng wùliú xìnxī.", "vi": "Có thể theo dõi thông tin vận đơn theo thời gian thực trên điện thoại."},
                                {"cn": "跨境物流的速度越来越快了。", "py": "kuàjìng wùliú de sùdù yuèláiyuè kuài le.", "vi": "Tốc độ logistics xuyên biên giới ngày càng nhanh hơn."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "家", "py": "jiā", "hv": "GIA", "phrase_cn": "一家物流公司", "phrase_py": "yì jiā wùliú gōngsī", "pattern": "số + lượng từ + danh từ"},
                {"w": "条", "py": "tiáo", "hv": "ĐIỀU", "phrase_cn": "一条物流专线", "phrase_py": "yì tiáo wùliú zhuānxiàn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "快递", "py": "kuàidì", "hv": "KHOÁI ĐỆ", "vi": "chuyển phát nhanh"},
                {"w": "货运", "py": "huòyùn", "hv": "HÓA VẬN", "vi": "vận tải hàng hóa"},
            ],
            "cmp": [
                {"w": "物流公司", "py": "wùliú gōngsī", "hv": "VẬT LƯU CÔNG TY", "vi": "công ty vận chuyển/logistics"},
                {"w": "物流单号", "py": "wùliú dānhào", "hv": "VẬT LƯU ĐƠN HIỆU", "vi": "mã vận đơn"},
                {"w": "跨境物流", "py": "kuàjìng wùliú", "hv": "KHÓA CẢNH VẬT LƯU", "vi": "logistics xuyên biên giới"},
                {"w": "冷链物流", "py": "lěngliàn wùliú", "hv": "LÃNH LIÊN VẬT LƯU", "vi": "logistics chuỗi lạnh"},
            ],
            "diff": [
                {
                    "pair": ["物流", "快递"],
                    "items": [
                        {"w": "物流", "note_vi": "Thường chỉ vận chuyển hàng lô lớn, cồng kềnh hoặc toàn bộ chuỗi kho vận."},
                        {"w": "快递", "note_vi": "Chuyển phát nhanh bưu kiện nhỏ lẻ đến tận tay."},
                    ],
                    "summary_vi": "Nhập hàng số lượng lớn đi đường bộ/biển dùng 物流; gửi hàng mẫu nhỏ lẻ dùng 快递.",
                }
            ],
        },
        {
            "w": "清关",
            "tr": "清關",
            "py": "qīngguān",
            "pys": ["qīngguān"],
            "hv": "THANH QUAN",
            "rad": "水",
            "hsk": "HSK 7-9",
            "tocfl": "TOCFL 5",
            "rank": 7820,
            "vi": "thông quan; làm thủ tục hải quan",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "thông quan; hoàn tất thủ tục hải quan xuất nhập khẩu",
                            "cn_gloss": "进出口货物办理海关申报、查验和放行手续",
                            "examples": [
                                {"cn": "这批货物已经顺利完成清关，明天就能派送。", "py": "zhè pī huòwù yǐjīng shùnlì wánchéng qīngguān, míngtiān jiù néng pàisòng.", "vi": "Lô hàng này đã thông quan suôn sẻ, ngày mai là có thể phát hàng."},
                                {"cn": "清关资料不齐全会导致货物在港口滞留。", "py": "qīngguān zīliào bù qíquán huì dǎozhì huòwù zài gǎngkǒu zhìliú.", "vi": "Chứng từ hải quan không đầy đủ sẽ khiến hàng bị kẹt lại ở cảng."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "次", "py": "cì", "hv": "THỨ", "phrase_cn": "一次清关手续", "phrase_py": "yí cì qīngguān shǒuxù", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "报关", "py": "bàoguān", "hv": "BÁO QUAN", "vi": "khai báo hải quan"},
                {"w": "通关", "py": "tōngguān", "hv": "THÔNG QUAN", "vi": "thông quan"},
            ],
            "cmp": [
                {"w": "清关费", "py": "qīngguānfèi", "hv": "THANH QUAN PHÍ", "vi": "phí thông quan"},
                {"w": "清关文件", "py": "qīngguān wénjiàn", "hv": "THANH QUAN VĂN KIỆN", "vi": "bộ chứng từ thông quan"},
                {"w": "双清包税", "py": "shuāngqīng bāoshuì", "hv": "SONG THANH BAO THUẾ", "vi": "thông quan 2 đầu trọn gói thuế (DDP)"},
                {"w": "海关", "py": "hǎiguān", "hv": "HẢI QUAN", "vi": "hải quan"},
            ],
            "diff": [
                {
                    "pair": ["清关", "报关"],
                    "items": [
                        {"w": "清关", "note_vi": "Toàn bộ quy trình từ khai báo, nộp thuế đến khi hải quan cho phép thông quan lấy hàng."},
                        {"w": "报关", "note_vi": "Bước khai báo chứng từ và tờ khai với cơ quan hải quan."},
                    ],
                    "summary_vi": "报关 là một công đoạn nằm trong quy trình 清关 (thông quan hoàn tất).",
                }
            ],
        },
        {
            "w": "学习",
            "tr": "學習",
            "py": "xuéxí",
            "pys": ["xuéxí"],
            "hv": "HỌC TẬP",
            "rad": "子",
            "hsk": "HSK 1",
            "tocfl": "TOCFL 1",
            "rank": 789,
            "vi": "học tập; học hỏi; nghiên cứu",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "học tập; tiếp thu kiến thức và kỹ năng",
                            "cn_gloss": "从阅读、听讲、研究、实践中获得知识或技能",
                            "examples": [
                                {"cn": "她每天坚持学习三十分钟汉语。", "py": "tā měitiān jiānchí xuéxí sānshí fēnzhōng Hànyǔ.", "vi": "Cô ấy kiên trì học tiếng Trung 30 phút mỗi ngày."},
                                {"cn": "你的工作态度很值得大家学习。", "py": "nǐ de gōngzuò tàidù hěn zhídé dàjiā xuéxí.", "vi": "Thái độ làm việc của bạn rất đáng để mọi người học hỏi."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "việc học; quá trình học tập",
                            "cn_gloss": "求学的过程或任务",
                            "examples": [
                                {"cn": "最近学习压力不大，效率也提高了。", "py": "zuìjìn xuéxí yālì bú dà, xiàolǜ yě tígāo le.", "vi": "Gần đây áp lực học tập không lớn, hiệu suất cũng tăng lên."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "次", "py": "cì", "hv": "THỨ", "phrase_cn": "一次学习机会", "phrase_py": "yí cì xuéxí jīhuì", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "学", "py": "xué", "hv": "HỌC", "vi": "học (khẩu ngữ)"},
                {"w": "进修", "py": "jìnxiū", "hv": "TIẾN TU", "vi": "tu nghiệp, học nâng cao"},
                {"w": "钻研", "py": "zuānyán", "hv": "TOẢN NGHIÊN", "vi": "nghiên cứu sâu"},
            ],
            "cmp": [
                {"w": "学习习惯", "py": "xuéxí xíguàn", "hv": "HỌC TẬP TẬP QUÁN", "vi": "thói quen học tập"},
                {"w": "学习计划", "py": "xuéxí jìhuà", "hv": "HỌC TẬP KẾ HOẠCH", "vi": "kế hoạch học tập"},
                {"w": "学习成绩", "py": "xuéxí chéngjì", "hv": "HỌC TẬP THÀNH TÍCH", "vi": "thành tích học tập"},
                {"w": "终身学习", "py": "zhōngshēn xuéxí", "hv": "CHUNG THÂN HỌC TẬP", "vi": "học tập suốt đời"},
            ],
            "diff": [],
        },
        {
            "w": "朋友",
            "tr": "朋友",
            "py": "péngyou",
            "pys": ["péngyou"],
            "hv": "BẰNG HỮU",
            "rad": "月",
            "hsk": "HSK 1",
            "tocfl": "TOCFL 1",
            "rank": 438,
            "vi": "bạn bè; người bạn",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "bạn bè; người có tình cảm thân thiết",
                            "cn_gloss": "彼此有交情的人",
                            "examples": [
                                {"cn": "周末我打算和几个老朋友一起喝茶。", "py": "zhōumò wǒ dǎsuàn hé jǐ gè lǎo péngyou yìqǐ hēchá.", "vi": "Cuối tuần tôi định đi uống trà cùng mấy người bạn cũ."},
                                {"cn": "在家靠父母，出门靠朋友。", "py": "zài jiā kào fùmǔ, chūmén kào péngyou.", "vi": "Ở nhà nhờ cha mẹ, ra ngoài nhờ bạn bè."},
                            ],
                        },
                        {
                            "vi": "bạn trai / bạn gái; người yêu (khẩu ngữ)",
                            "cn_gloss": "指恋爱对象",
                            "examples": [
                                {"cn": "她刚交了一个新男朋友。", "py": "tā gāng jiāo le yí gè xīn nánpéngyou.", "vi": "Cô ấy vừa quen một bạn trai mới."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个朋友", "phrase_py": "yí gè péngyou", "pattern": "số + lượng từ + danh từ"},
                {"w": "位", "py": "wèi", "hv": "VỊ", "phrase_cn": "一位好朋友", "phrase_py": "yí wèi hǎo péngyou", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "好友", "py": "hǎoyǒu", "hv": "HẢO HỮU", "vi": "bạn thân"},
                {"w": "伙伴", "py": "huǒbàn", "hv": "HỎA BẠN", "vi": "bạn đồng hành, đối tác"},
            ],
            "cmp": [
                {"w": "朋友圈", "py": "péngyouquān", "hv": "BẰNG HỮU KHUYÊN", "vi": "vòng bạn bè (WeChat Moments)"},
                {"w": "交朋友", "py": "jiāo péngyou", "hv": "GIAO BẰNG HỮU", "vi": "kết bạn"},
                {"w": "老朋友", "py": "lǎo péngyou", "hv": "LÃO BẰNG HỮU", "vi": "bạn cũ, bạn lâu năm"},
                {"w": "小朋友", "py": "xiǎopéngyou", "hv": "TIỂU BẰNG HỮU", "vi": "các em nhỏ, bạn nhỏ"},
            ],
            "diff": [],
        },
        {
            "w": "时间",
            "tr": "時間",
            "py": "shíjiān",
            "pys": ["shíjiān"],
            "hv": "THỜI GIAN",
            "rad": "日",
            "hsk": "HSK 2",
            "tocfl": "TOCFL 1",
            "rank": 152,
            "vi": "thời gian; thì giờ; khoảng thời gian",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "thời gian; khoảng thời gian có điểm đầu và cuối",
                            "cn_gloss": "有起点和终点的一段时间",
                            "examples": [
                                {"cn": "时间过得真快，转眼又到年底了。", "py": "shíjiān guò de zhēn kuài, zhuǎnyǎn yòu dào niándǐ le.", "vi": "Thời gian trôi nhanh thật, chớp mắt lại đến cuối năm rồi."},
                                {"cn": "你明天下午有时间开会吗？", "py": "nǐ míngtiān xiàwǔ yǒu shíjiān kāihuì ma?", "vi": "Chiều mai bạn có thời gian họp không?"},
                            ],
                        },
                        {
                            "vi": "thời điểm; giờ giấc",
                            "cn_gloss": "钟点；时刻",
                            "examples": [
                                {"cn": "请确认一下出发时间。", "py": "qǐng quèrèn yíxià chūfā shíjiān.", "vi": "Vui lòng xác nhận lại giờ khởi hành."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "段", "py": "duàn", "hv": "ĐOẠN", "phrase_cn": "一段时间", "phrase_py": "yí duàn shíjiān", "pattern": "số + lượng từ + danh từ"},
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个时间点", "phrase_py": "yí gè shíjiāndiǎn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "时候", "py": "shíhou", "hv": "THỜI HẬU", "vi": "lúc, khi"},
                {"w": "光阴", "py": "guāngyīn", "hv": "QUANG ÂM", "vi": "thời gian (văn chương)"},
            ],
            "cmp": [
                {"w": "时间表", "py": "shíjiānbiǎo", "hv": "THỜI GIAN BIỂU", "vi": "thời gian biểu, lịch trình"},
                {"w": "北京时间", "py": "Běijīng shíjiān", "hv": "BẮC KINH THỜI GIAN", "vi": "giờ Bắc Kinh"},
                {"w": "节约时间", "py": "jiéyuē shíjiān", "hv": "TIẾT ƯỚC THỜI GIAN", "vi": "tiết kiệm thời gian"},
                {"w": "第一时间", "py": "dì-yī shíjiān", "hv": "ĐỆ NHẤT THỜI GIAN", "vi": "ngay lập tức, trong thời gian sớm nhất"},
            ],
            "diff": [
                {
                    "pair": ["时间", "时候"],
                    "items": [
                        {"w": "时间", "note_vi": "Chỉ khái niệm thời gian nói chung hoặc độ dài thời gian (有时间, 一段时间)."},
                        {"w": "时候", "note_vi": "Chỉ một thời điểm cụ thể, thường đi với 的时候 (小时候, 吃饭的时候)."},
                    ],
                    "summary_vi": "Nói 'có rảnh không' dùng 有时间吗; nói 'lúc ăn cơm' dùng 吃饭的时候.",
                }
            ],
        },
        {
            "w": "工作",
            "tr": "工作",
            "py": "gōngzuò",
            "pys": ["gōngzuò"],
            "hv": "CÔNG TÁC",
            "rad": "工",
            "hsk": "HSK 1",
            "tocfl": "TOCFL 1",
            "rank": 111,
            "vi": "công việc; làm việc; vận hành (máy móc)",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "làm việc; công tác",
                            "cn_gloss": "从事体力或脑力劳动",
                            "examples": [
                                {"cn": "她在一家外贸公司工作了五年。", "py": "tā zài yì jiā wàimào gōngsī gōngzuò le wǔ nián.", "vi": "Cô ấy đã làm việc ở một công ty xuất nhập khẩu được năm năm."},
                            ],
                        },
                        {
                            "vi": "hoạt động; vận hành (máy móc, thiết bị)",
                            "cn_gloss": "机器运转",
                            "examples": [
                                {"cn": "这台打印机今天突然不工作了。", "py": "zhè tái dǎyìnjī jīntiān tūrán bù gōngzuò le.", "vi": "Chiếc máy in này hôm nay bỗng nhiên không chạy nữa."},
                            ],
                        },
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "công việc; nghề nghiệp; nhiệm vụ",
                            "cn_gloss": "职业；业务；任务",
                            "examples": [
                                {"cn": "祝你工作顺利，生活愉快！", "py": "zhù nǐ gōngzuò shùnlì, shēnghuó yúkuài!", "vi": "Chúc bạn công việc thuận lợi, cuộc sống vui vẻ!"},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "份", "py": "fèn", "hv": "PHẦN", "phrase_cn": "一份工作", "phrase_py": "yí fèn gōngzuò", "pattern": "số + lượng từ + danh từ"},
                {"w": "项", "py": "xiàng", "hv": "HẠNG", "phrase_cn": "一项工作", "phrase_py": "yí xiàng gōngzuò", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "职业", "py": "zhíyè", "hv": "CHỨC NGHIỆP", "vi": "nghề nghiệp"},
                {"w": "上班", "py": "shàngbān", "hv": "THƯỢNG BAN", "vi": "đi làm"},
            ],
            "cmp": [
                {"w": "工作人员", "py": "gōngzuò rényuán", "hv": "CÔNG TÁC NHÂN VIÊN", "vi": "nhân viên làm việc"},
                {"w": "工作效率", "py": "gōngzuò xiàolǜ", "hv": "CÔNG TÁC HIỆU SUẤT", "vi": "hiệu suất làm việc"},
                {"w": "找工作", "py": "zhǎo gōngzuò", "hv": "TRẢO CÔNG TÁC", "vi": "tìm việc làm"},
                {"w": "工作日", "py": "gōngzuòrì", "hv": "CÔNG TÁC NHẬT", "vi": "ngày làm việc"},
            ],
            "diff": [],
        },
        {
            "w": "文化",
            "tr": "文化",
            "py": "wénhuà",
            "pys": ["wénhuà"],
            "hv": "VĂN HÓA",
            "rad": "文",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 2",
            "rank": 546,
            "vi": "văn hóa; trình độ học vấn; nền văn minh",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "văn hóa (tổng hòa giá trị vật chất và tinh thần của xã hội)",
                            "cn_gloss": "人类在社会历史发展过程中创造的物质和精神财富",
                            "examples": [
                                {"cn": "中国的茶文化和饮食文化非常丰富。", "py": "Zhōngguó de chá wénhuà hé yǐnshí wénhuà fēicháng fēngfù.", "vi": "Văn hóa trà và văn hóa ẩm thực của Trung Quốc vô cùng phong phú."},
                                {"cn": "学习语言离不开了解当地的文化。", "py": "xuéxí yǔyán líbukāi liǎojiě dāngdì de wénhuà.", "vi": "Học ngoại ngữ không thể tách rời việc tìm hiểu văn hóa bản địa."},
                            ],
                        },
                        {
                            "vi": "trình độ văn hóa; học vấn",
                            "cn_gloss": "运用文字的能力及一般知识",
                            "examples": [
                                {"cn": "他虽然年纪大了，但很有文化。", "py": "tā suīrán niánjì dà le, dàn hěn yǒu wénhuà.", "vi": "Tuy ông ấy lớn tuổi rồi nhưng rất có học thức."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "种", "py": "zhǒng", "hv": "CHỦNG", "phrase_cn": "一种文化", "phrase_py": "yì zhǒng wénhuà", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "文明", "py": "wénmíng", "hv": "VĂN MINH", "vi": "văn minh"},
            ],
            "cmp": [
                {"w": "传统文化", "py": "chuántǒng wénhuà", "hv": "TRUYỀN THỐNG VĂN HÓA", "vi": "văn hóa truyền thống"},
                {"w": "文化交流", "py": "wénhuà jiāoliú", "hv": "VĂN HÓA GIAO LƯU", "vi": "giao lưu văn hóa"},
                {"w": "企业文化", "py": "qǐyè wénhuà", "hv": "XÍ NGHIỆP VĂN HÓA", "vi": "văn hóa doanh nghiệp"},
                {"w": "饮食文化", "py": "yǐnshí wénhuà", "hv": "ẨM THỰC VĂN HÓA", "vi": "văn hóa ẩm thực"},
            ],
            "diff": [],
        },
        {
            "w": "方便",
            "tr": "方便",
            "py": "fāngbiàn",
            "pys": ["fāngbiàn"],
            "hv": "PHƯƠNG TIỆN",
            "rad": "方",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 1",
            "rank": 1024,
            "vi": "thuận tiện, tiện lợi; dư dả; đi vệ sinh (nói tránh)",
            "pos_defs": [
                {
                    "pos": "Tính từ",
                    "items": [
                        {
                            "vi": "thuận tiện; tiện lợi",
                            "cn_gloss": "便利，不麻烦",
                            "examples": [
                                {"cn": "手机支付让日常生活变得非常方便。", "py": "shǒujī zhīfù ràng rìcháng shēnghuó biànde fēicháng fāngbiàn.", "vi": "Thanh toán bằng điện thoại khiến cuộc sống hằng ngày trở nên cực kỳ tiện lợi."},
                                {"cn": "你现在方便接电话吗？", "py": "nǐ xiànzài fāngbiàn jiē diànhuà ma?", "vi": "Bây giờ bạn có tiện nghe điện thoại không?"},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "tạo thuận lợi cho",
                            "cn_gloss": "使便利",
                            "examples": [
                                {"cn": "这项服务主要是为了方便海外客户。", "py": "zhè xiàng fúwù zhǔyào shì wèile fāngbiàn hǎiwài kèhù.", "vi": "Dịch vụ này chủ yếu để tạo thuận lợi cho khách hàng nước ngoài."},
                            ],
                        },
                        {
                            "vi": "đi vệ sinh (cách nói lịch sự)",
                            "cn_gloss": "委婉语，指上厕所",
                            "examples": [
                                {"cn": "不好意思，我去方便一下。", "py": "bù hǎoyìsi, wǒ qù fāngbiàn yíxià.", "vi": "Xin lỗi, tôi đi vệ sinh một chút."},
                            ],
                        },
                    ],
                },
            ],
            "mw": [],
            "syn": [
                {"w": "便利", "py": "biànlì", "hv": "TIỆN LỢI", "vi": "tiện lợi (văn viết)"},
                {"w": "便捷", "py": "biànjié", "hv": "TIỆN TIỆP", "vi": "nhanh chóng tiện lợi"},
            ],
            "cmp": [
                {"w": "方便面", "py": "fāngbiànmiàn", "hv": "PHƯƠNG TIỆN DIỆN", "vi": "mì ăn liền, mì gói"},
                {"w": "交通方便", "py": "jiāotōng fāngbiàn", "hv": "GIAO THÔNG PHƯƠNG TIỆN", "vi": "giao thông thuận tiện"},
                {"w": "不方便", "py": "bù fāngbiàn", "hv": "BẤT PHƯƠNG TIỆN", "vi": "bất tiện, không tiện"},
            ],
            "diff": [],
        },
        {
            "w": "喜欢",
            "tr": "喜歡",
            "py": "xǐhuan",
            "pys": ["xǐhuan"],
            "hv": "HỈ HOAN",
            "rad": "口",
            "hsk": "HSK 1",
            "tocfl": "TOCFL 1",
            "rank": 465,
            "vi": "thích; yêu thích; vui mừng",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "thích; có cảm tình hoặc hứng thú với",
                            "cn_gloss": "对人或事物有好感或感兴趣",
                            "examples": [
                                {"cn": "我特别喜欢听中文播客来练听力。", "py": "wǒ tèbié xǐhuan tīng Zhōngwén bōkè lái liàn tīnglì.", "vi": "Tôi đặc biệt thích nghe podcast tiếng Trung để luyện nghe."},
                                {"cn": "你喜欢喝乌龙茶还是绿茶？", "py": "nǐ xǐhuan hē wūlóngchá háishi lǜchá?", "vi": "Bạn thích uống trà ô long hay trà xanh?"},
                            ],
                        }
                    ],
                }
            ],
            "mw": [],
            "syn": [
                {"w": "喜爱", "py": "xǐ'ài", "hv": "HỈ ÁI", "vi": "yêu thích (văn viết)"},
                {"w": "爱好", "py": "àihào", "hv": "ÁI HIẾU", "vi": "sở thích"},
            ],
            "cmp": [
                {"w": "很喜欢", "py": "hěn xǐhuan", "hv": "NGẬN HỈ HOAN", "vi": "rất thích"},
                {"w": "喜欢上", "py": "xǐhuan shàng", "hv": "HỈ HOAN THƯỢNG", "vi": "bắt đầu thích"},
            ],
            "diff": [],
        },
        {
            "w": "解决",
            "tr": "解決",
            "py": "jiějué",
            "pys": ["jiějué"],
            "hv": "GIẢI QUYẾT",
            "rad": "角",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 2",
            "rank": 592,
            "vi": "giải quyết; xử lý xong vấn đề",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "giải quyết; xử lý thỏa đáng khó khăn, mâu thuẫn",
                            "cn_gloss": "处理问题使有结果",
                            "examples": [
                                {"cn": "只要双方好好沟通，问题很快就能解决。", "py": "zhǐyào shuāngfāng hǎohāo gōutōng, wèntí hěn kuài jiù néng jiějué.", "vi": "Chỉ cần hai bên trao đổi tử tế, vấn đề sẽ sớm được giải quyết."},
                                {"cn": "我们需要找到一个彻底的解决方案。", "py": "wǒmen xūyào zhǎodào yí gè chèdǐ de jiějué fāng'àn.", "vi": "Chúng ta cần tìm một phương án giải quyết triệt để."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个解决方案", "phrase_py": "yí gè jiějué fāng'àn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "处理", "py": "chǔlǐ", "hv": "XỬ LÝ", "vi": "xử lý"},
                {"w": "化解", "py": "huàjiě", "hv": "HÓA GIẢI", "vi": "hóa giải"},
            ],
            "cmp": [
                {"w": "解决问题", "py": "jiějué wèntí", "hv": "GIẢI QUYẾT VẤN ĐỀ", "vi": "giải quyết vấn đề"},
                {"w": "解决方案", "py": "jiějué fāng'àn", "hv": "GIẢI QUYẾT PHƯƠNG ÁN", "vi": "giải pháp"},
                {"w": "解决困难", "py": "jiějué kùnnan", "hv": "GIẢI QUYẾT KHỐN NAN", "vi": "giải quyết khó khăn"},
            ],
            "diff": [],
        },
        {
            "w": "经验",
            "tr": "經驗",
            "py": "jīngyàn",
            "pys": ["jīngyàn"],
            "hv": "KINH NGHIỆM",
            "rad": "糸",
            "hsk": "HSK 4",
            "tocfl": "TOCFL 2",
            "rank": 874,
            "vi": "kinh nghiệm; trải nghiệm thực tế",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "kinh nghiệm (kiến thức, kỹ năng tích lũy từ thực tiễn)",
                            "cn_gloss": "由实践得来的知识或技能",
                            "examples": [
                                {"cn": "她在跨境电商方面有非常丰富的经验。", "py": "tā zài kuàjìng diànshāng fāngmiàn yǒu fēicháng fēngfù de jīngyàn.", "vi": "Cô ấy có kinh nghiệm vô cùng phong phú về thương mại điện tử xuyên biên giới."},
                                {"cn": "总结失败的经验能帮助我们少走弯路。", "py": "zǒngjié shībài de jīngyàn néng bāngzhù wǒmen shǎo zǒu wānlù.", "vi": "Đúc kết kinh nghiệm từ thất bại giúp chúng ta đỡ đi đường vòng."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [
                {"w": "条", "py": "tiáo", "hv": "ĐIỀU", "phrase_cn": "一条宝贵的经验", "phrase_py": "yì tiáo bǎoguì de jīngyàn", "pattern": "số + lượng từ + danh từ"},
                {"w": "点", "py": "diǎn", "hv": "ĐIỂM", "phrase_cn": "一点经验", "phrase_py": "yìdiǎn jīngyàn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "经历", "py": "jīnglì", "hv": "KINH LỊCH", "vi": "trải nghiệm, từng trải"},
                {"w": "阅历", "py": "yuèlì", "hv": "DUYỆT LỊCH", "vi": "vốn sống"},
            ],
            "cmp": [
                {"w": "工作经验", "py": "gōngzuò jīngyàn", "hv": "CÔNG TÁC KINH NGHIỆM", "vi": "kinh nghiệm làm việc"},
                {"w": "经验丰富", "py": "jīngyàn fēngfù", "hv": "KINH NGHIỆM PHONG PHÚ", "vi": "giàu kinh nghiệm"},
                {"w": "总结经验", "py": "zǒngjié jīngyàn", "hv": "TỔNG KẾT KINH NGHIỆM", "vi": "đúc kết kinh nghiệm"},
            ],
            "diff": [
                {
                    "pair": ["经验", "经历"],
                    "items": [
                        {"w": "经验", "note_vi": "Chỉ kiến thức, kỹ năng rút ra sau khi làm việc (工作经验, 经验丰富)."},
                        {"w": "经历", "note_vi": "Chỉ những sự kiện bản thân đã đi qua, trải qua (人生经历, 亲身经历)."},
                    ],
                    "summary_vi": "经历 là quá trình trải qua, còn 经验 là bài học/kỹ năng tích lũy được từ quá trình đó.",
                }
            ],
        },
        {
            "w": "发展",
            "tr": "發展",
            "py": "fāzhǎn",
            "pys": ["fāzhǎn"],
            "hv": "PHÁT TRIỂN",
            "rad": "癶",
            "hsk": "HSK 4",
            "tocfl": "TOCFL 2",
            "rank": 182,
            "vi": "phát triển; mở rộng; tiến bộ",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "phát triển (từ nhỏ đến lớn, từ đơn giản đến phức tạp)",
                            "cn_gloss": "事物由小到大、由低级到高级的变化",
                            "examples": [
                                {"cn": "人工智能技术正在迅速发展。", "py": "réngōng zhìnéng jìshù zhèngzài xùnsù fāzhǎn.", "vi": "Công nghệ trí tuệ nhân tạo đang phát triển nhanh chóng."},
                                {"cn": "随着经济的发展，人们的生活水平不断提高。", "py": "suízhe jīngjì de fāzhǎn, rénmen de shēnghuó shuǐpíng búduàn tígāo.", "vi": "Cùng với sự phát triển của kinh tế, mức sống của người dân không ngừng được nâng cao."},
                            ],
                        },
                        {
                            "vi": "mở rộng; phát triển thêm (thành viên, thị trường)",
                            "cn_gloss": "扩大组织或业务规模",
                            "examples": [
                                {"cn": "今年公司计划重点发展东南亚市场。", "py": "jīnnián gōngsī jìhuà zhòngdiǎn fāzhǎn Dōngnányà shìchǎng.", "vi": "Năm nay công ty dự kiến tập trung mở rộng thị trường Đông Nam Á."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [],
            "syn": [
                {"w": "进步", "py": "jìnbù", "hv": "TIẾN BỘ", "vi": "tiến bộ"},
                {"w": "壮大", "py": "zhuàngdà", "hv": "TRÁNG ĐẠI", "vi": "lớn mạnh"},
            ],
            "cmp": [
                {"w": "发展中国家", "py": "fāzhǎnzhōng guójiā", "hv": "PHÁT TRIỂN TRUNG QUỐC GIA", "vi": "nước đang phát triển"},
                {"w": "可持续发展", "py": "kěchíxù fāzhǎn", "hv": "KHẢ TRÌ TỤC PHÁT TRIỂN", "vi": "phát triển bền vững"},
                {"w": "发展趋势", "py": "fāzhǎn qūshì", "hv": "PHÁT TRIỂN XU THẾ", "vi": "xu hướng phát triển"},
            ],
            "diff": [],
        },
        {
            "w": "经济",
            "tr": "經濟",
            "py": "jīngjì",
            "pys": ["jīngjì"],
            "hv": "KINH TẾ",
            "rad": "糸",
            "hsk": "HSK 4",
            "tocfl": "TOCFL 2",
            "rank": 402,
            "vi": "kinh tế; tài chính; tiết kiệm, hợp túi tiền",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "kinh tế; nền kinh tế; tình hình tài chính",
                            "cn_gloss": "社会物质生产和再生产的活动",
                            "examples": [
                                {"cn": "数字经济为中小企业带来了很多新机遇。", "py": "shùzì jīngjì wèi zhōngxiǎo qǐyè dàilái le hěnduō xīn jīyù.", "vi": "Kinh tế số đã mang lại rất nhiều cơ hội mới cho các doanh nghiệp vừa và nhỏ."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Tính từ",
                    "items": [
                        {
                            "vi": "kinh tế; tiết kiệm; phải chăng",
                            "cn_gloss": "花费较少而效果好",
                            "examples": [
                                {"cn": "坐高铁比坐飞机更经济实惠。", "py": "zuò gāotiě bǐ zuò fēijī gèng jīngjì shíhuì.", "vi": "Đi tàu cao tốc kinh tế và tiết kiệm hơn đi máy bay."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [],
            "syn": [
                {"w": "实惠", "py": "shíhuì", "hv": "THỰC HUỆ", "vi": "hợp lý, tiết kiệm"},
            ],
            "cmp": [
                {"w": "经济实惠", "py": "jīngjì shíhuì", "hv": "KINH TẾ THỰC HUỆ", "vi": "ngon bổ rẻ, hợp túi tiền"},
                {"w": "数字经济", "py": "shùzì jīngjì", "hv": "SỐ TỰ KINH TẾ", "vi": "kinh tế số"},
                {"w": "经济舱", "py": "jīngjìcāng", "hv": "KINH TẾ THƯƠNG", "vi": "hạng ghế phổ thông"},
                {"w": "经济发展", "py": "jīngjì fāzhǎn", "hv": "KINH TẾ PHÁT TRIỂN", "vi": "phát triển kinh tế"},
            ],
            "diff": [],
        },
        {
            "w": "环境",
            "tr": "環境",
            "py": "huánjìng",
            "pys": ["huánjìng"],
            "hv": "HOÀN CẢNH",
            "rad": "玉",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 2",
            "rank": 618,
            "vi": "môi trường; hoàn cảnh xung quanh",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "môi trường tự nhiên; không gian xung quanh",
                            "cn_gloss": "周围的自然条件",
                            "examples": [
                                {"cn": "保护环境是每个人应尽的责任。", "py": "bǎohù huánjìng shì měi gè rén yīng jìn de zérèn.", "vi": "Bảo vệ môi trường là trách nhiệm mà mỗi người nên làm."},
                            ],
                        },
                        {
                            "vi": "môi trường sống, học tập hoặc làm việc; hoàn cảnh",
                            "cn_gloss": "周围的社会情况和条件",
                            "examples": [
                                {"cn": "这家咖啡馆的环境很安静，适合学习。", "py": "zhè jiā kāfēiguǎn de huánjìng hěn ānjìng, shìhé xuéxí.", "vi": "Không gian quán cà phê này rất yên tĩnh, thích hợp để học bài."},
                            ],
                        },
                    ],
                }
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个良好的环境", "phrase_py": "yí gè liánghǎo de huánjìng", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "氛围", "py": "fēnwéi", "hv": "PHÂN VI", "vi": "bầu không khí"},
                {"w": "条件", "py": "tiáojiàn", "hv": "ĐIỀU KIỆN", "vi": "điều kiện"},
            ],
            "cmp": [
                {"w": "保护环境", "py": "bǎohù huánjìng", "hv": "BẢO HỘ HOÀN CẢNH", "vi": "bảo vệ môi trường"},
                {"w": "工作环境", "py": "gōngzuò huánjìng", "hv": "CÔNG TÁC HOÀN CẢNH", "vi": "môi trường làm việc"},
                {"w": "生态环境", "py": "shēngtài huánjìng", "hv": "SINH THÁI HOÀN CẢNH", "vi": "môi trường sinh thái"},
                {"w": "语言环境", "py": "yǔyán huánjìng", "hv": "NGỮ NGÔN HOÀN CẢNH", "vi": "môi trường ngôn ngữ"},
            ],
            "diff": [],
        },
        {
            "w": "影响",
            "tr": "影響",
            "py": "yǐngxiǎng",
            "pys": ["yǐngxiǎng"],
            "hv": "ẢNH HƯỞNG",
            "rad": "彡",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 2",
            "rank": 498,
            "vi": "ảnh hưởng; tác động; làm phiền",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "ảnh hưởng; tác động đến ai hoặc sự việc gì",
                            "cn_gloss": "对人或事物起作用",
                            "examples": [
                                {"cn": "昨晚没睡好，影响了今天的工作效率。", "py": "zuówǎn méi shuì hǎo, yǐngxiǎng le jīntiān de gōngzuò xiàolǜ.", "vi": "Tối qua ngủ không ngon giấc, làm ảnh hưởng đến hiệu suất công việc hôm nay."},
                                {"cn": "手机声音调小一点，别影响别人休息。", "py": "shǒujī shēngyīn tiáo xiǎo yìdiǎn, bié yǐngxiǎng biérén xiūxi.", "vi": "Vặn nhỏ tiếng điện thoại một chút, đừng làm ảnh hưởng người khác nghỉ ngơi."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "sự ảnh hưởng; sức tác động",
                            "cn_gloss": "所起的作用或后果",
                            "examples": [
                                {"cn": "这本书对她的成长产生了深远的影响。", "py": "zhè běn shū duì tā de chéngzhǎng chǎnshēng le shēnyuǎn de yǐngxiǎng.", "vi": "Cuốn sách này đã tạo ra ảnh hưởng sâu sắc đến sự trưởng thành của cô ấy."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "种", "py": "zhǒng", "hv": "CHỦNG", "phrase_cn": "一种积极的影响", "phrase_py": "yì zhǒng jījí de yǐngxiǎng", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "作用", "py": "zuòyòng", "hv": "TÁC DỤNG", "vi": "tác dụng, tác động"},
            ],
            "cmp": [
                {"w": "影响力", "py": "yǐngxiǎnglì", "hv": "ẢNH HƯỞNG LỰC", "vi": "sức ảnh hưởng"},
                {"w": "正面影响", "py": "zhèngmiàn yǐngxiǎng", "hv": "CHÍNH DIỆN ẢNH HƯỞNG", "vi": "ảnh hưởng tích cực"},
                {"w": "负面影响", "py": "fùmiàn yǐngxiǎng", "hv": "PHỤ DIỆN ẢNH HƯỞNG", "vi": "ảnh hưởng tiêu cực"},
            ],
            "diff": [],
        },
        {
            "w": "重要",
            "tr": "重要",
            "py": "zhòngyào",
            "pys": ["zhòngyào"],
            "hv": "TRỌNG YẾU",
            "rad": "里",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 1",
            "rank": 274,
            "vi": "quan trọng; trọng yếu",
            "pos_defs": [
                {
                    "pos": "Tính từ",
                    "items": [
                        {
                            "vi": "quan trọng; có ý nghĩa hoặc tác dụng lớn",
                            "cn_gloss": "具有重大的意义、作用和影响",
                            "examples": [
                                {"cn": "身体健康比什么都重要。", "py": "shēntǐ jiànkāng bǐ shénme dōu zhòngyào.", "vi": "Sức khỏe quan trọng hơn bất cứ thứ gì."},
                                {"cn": "下午三点有一个非常重要的客户会议。", "py": "xiàwǔ sān diǎn yǒu yí gè fēicháng zhòngyào de kèhù huìyì.", "vi": "3 giờ chiều có một cuộc họp khách hàng vô cùng quan trọng."},
                            ],
                        }
                    ],
                }
            ],
            "mw": [],
            "syn": [
                {"w": "关键", "py": "guānjiàn", "hv": "QUAN KIỆN", "vi": "then chốt"},
                {"w": "主要", "py": "zhǔyào", "hv": "CHỦ YẾU", "vi": "chủ yếu"},
            ],
            "cmp": [
                {"w": "重要性", "py": "zhòngyàoxìng", "hv": "TRỌNG YẾU TÍNH", "vi": "tầm quan trọng"},
                {"w": "重要人物", "py": "zhòngyào rénwù", "hv": "TRỌNG YẾU NHÂN VẬT", "vi": "nhân vật quan trọng"},
                {"w": "至关重要", "py": "zhìguān zhòngyào", "hv": "CHÍ QUAN TRỌNG YẾU", "vi": "vô cùng quan trọng"},
            ],
            "diff": [
                {
                    "pair": ["重要", "主要"],
                    "items": [
                        {"w": "重要", "note_vi": "Nhấn mạnh giá trị, ý nghĩa lớn (重要决定, 很重要)."},
                        {"w": "主要", "note_vi": "Nhấn mạnh phần chính, chiếm tỷ trọng chủ đạo trong nhiều yếu tố (主要原因, 主要市场)."},
                    ],
                    "summary_vi": "重要 có thể đứng sau 很 (很重要), còn 主要 thường đứng trước danh từ/động từ để chỉ yếu tố chính.",
                }
            ],
        },
        {
            "w": "需要",
            "tr": "需要",
            "py": "xūyào",
            "pys": ["xūyào"],
            "hv": "NHU YẾU",
            "rad": "雨",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 1",
            "rank": 195,
            "vi": "cần; cần phải; nhu cầu",
            "pos_defs": [
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "cần; đòi hỏi phải có",
                            "cn_gloss": "应该有或必须有",
                            "examples": [
                                {"cn": "这份合同需要双方签字盖章。", "py": "zhè fèn hétong xūyào shuāngfāng qiānzì gàizhāng.", "vi": "Bản hợp đồng này cần hai bên ký tên đóng dấu."},
                                {"cn": "如果你需要帮忙，随时告诉我。", "py": "rúguǒ nǐ xūyào bāngmáng, suíshí gàosu wǒ.", "vi": "Nếu bạn cần giúp đỡ, cứ nói với tôi bất cứ lúc nào."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "nhu cầu; sự cần thiết",
                            "cn_gloss": "对事物的欲望或要求",
                            "examples": [
                                {"cn": "产品设计要贴合用户的实际需要。", "py": "chǎnpǐn shèjì yào tiēhé yònghù de shíjì xūyào.", "vi": "Thiết kế sản phẩm phải sát với nhu cầu thực tế của người dùng."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [],
            "syn": [
                {"w": "需求", "py": "xūqiú", "hv": "NHU CẦU", "vi": "nhu cầu (thị trường)"},
                {"w": "必须", "py": "bìxū", "hv": "TẤT TU", "vi": "bắt buộc phải"},
            ],
            "cmp": [
                {"w": "实际需要", "py": "shíjì xūyào", "hv": "THỰC TẾ NHU YẾU", "vi": "nhu cầu thực tế"},
                {"w": "不需要", "py": "bù xūyào", "hv": "BẤT NHU YẾU", "vi": "không cần"},
            ],
            "diff": [],
        },
        {
            "w": "关系",
            "tr": "關係",
            "py": "guānxi",
            "pys": ["guānxi"],
            "hv": "QUAN HỆ",
            "rad": "八",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 1",
            "rank": 266,
            "vi": "quan hệ; mối quan hệ; liên quan",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "mối quan hệ; sự liên hệ giữa người với người hoặc sự vật",
                            "cn_gloss": "事物之间相互作用、相互影响的状态",
                            "examples": [
                                {"cn": "我们和那家工厂保持着长期的合作关系。", "py": "wǒmen hé nà jiā gōngchǎng bǎochí zhe chángqī de hézuò guānxi.", "vi": "Chúng tôi duy trì mối quan hệ hợp tác lâu dài với nhà máy đó."},
                                {"cn": "没关系，慢慢来，不要着急。", "py": "méi guānxi, mànmàn lái, búyào zháojí.", "vi": "Không sao đâu, cứ từ từ làm, đừng vội."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "liên quan mật thiết đến; quyết định đến",
                            "cn_gloss": "对有关事物产生重大影响",
                            "examples": [
                                {"cn": "产品品质直接关系到品牌的口碑。", "py": "chǎnpǐn pǐnzhì zhíjiē guānxi dào pǐnpái de kǒubēi.", "vi": "Chất lượng sản phẩm liên quan trực tiếp đến uy tín thương hiệu."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "种", "py": "zhǒng", "hv": "CHỦNG", "phrase_cn": "一种合作关系", "phrase_py": "yì zhǒng hézuò guānxi", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "联系", "py": "liánxì", "hv": "LIÊN HỆ", "vi": "liên hệ, kết nối"},
            ],
            "cmp": [
                {"w": "没关系", "py": "méi guānxi", "hv": "MỘT QUAN HỆ", "vi": "không sao đâu"},
                {"w": "合作关系", "py": "hézuò guānxi", "hv": "HỢP TÁC QUAN HỆ", "vi": "mối quan hệ hợp tác"},
                {"w": "人际关系", "py": "rénjì guānxi", "hv": "NHÂN TẾ QUAN HỆ", "vi": "quan hệ giao tiếp xã hội"},
                {"w": "有关系", "py": "yǒu guānxi", "hv": "HỮU QUAN HỆ", "vi": "có liên quan"},
            ],
            "diff": [],
        },
        {
            "w": "习惯",
            "tr": "習慣",
            "py": "xíguàn",
            "pys": ["xíguàn"],
            "hv": "TẬP QUÁN",
            "rad": "羽",
            "hsk": "HSK 3",
            "tocfl": "TOCFL 1",
            "rank": 1068,
            "vi": "thói quen; tập quán; quen với",
            "pos_defs": [
                {
                    "pos": "Danh từ",
                    "items": [
                        {
                            "vi": "thói quen; nếp sống hình thành lâu ngày",
                            "cn_gloss": "在长时期里逐渐养成的、一时不容易改变的行为倾向",
                            "examples": [
                                {"cn": "每天晚上复习生词是个非常好的习惯。", "py": "měitiān wǎnshang fùxí shēngcí shì gè fēicháng hǎo de xíguàn.", "vi": "Mỗi tối ôn lại từ mới là một thói quen rất tốt."},
                            ],
                        }
                    ],
                },
                {
                    "pos": "Động từ",
                    "items": [
                        {
                            "vi": "quen; thích nghi với",
                            "cn_gloss": "适应某种环境或情况",
                            "examples": [
                                {"cn": "刚到北京的时候，我不太习惯这里的冬天。", "py": "gāng dào Běijīng de shíhou, wǒ bú tài xíguàn zhèlǐ de dōngtiān.", "vi": "Lúc mới đến Bắc Kinh, tôi chưa quen lắm với mùa đông ở đây."},
                            ],
                        }
                    ],
                },
            ],
            "mw": [
                {"w": "个", "py": "gè", "hv": "CÁ", "phrase_cn": "一个好习惯", "phrase_py": "yí gè hǎo xíguàn", "pattern": "số + lượng từ + danh từ"},
                {"w": "种", "py": "zhǒng", "hv": "CHỦNG", "phrase_cn": "一种生活习惯", "phrase_py": "yì zhǒng shēnghuó xíguàn", "pattern": "số + lượng từ + danh từ"},
            ],
            "syn": [
                {"w": "风俗", "py": "fēngsú", "hv": "PHONG TỤC", "vi": "phong tục"},
                {"w": "适应", "py": "shìyìng", "hv": "THÍCH ỨNG", "vi": "thích ứng, quen dần"},
            ],
            "cmp": [
                {"w": "生活习惯", "py": "shēnghuó xíguàn", "hv": "SINH HOẠT TẬP QUÁN", "vi": "thói quen sinh hoạt"},
                {"w": "养成习惯", "py": "yǎngchéng xíguàn", "hv": "DƯỠNG THÀNH TẬP QUÁN", "vi": "hình thành thói quen"},
                {"w": "饮食习惯", "py": "yǐnshí xíguàn", "hv": "ẨM THỰC TẬP QUÁN", "vi": "thói quen ăn uống"},
                {"w": "不习惯", "py": "bù xíguàn", "hv": "BẤT TẬP QUÁN", "vi": "không quen"},
            ],
            "diff": [
                {
                    "pair": ["习惯", "适应"],
                    "items": [
                        {"w": "习惯", "note_vi": "Vừa là danh từ (thói quen) vừa là động từ (quen làm gì đó theo nếp)."},
                        {"w": "适应", "note_vi": "Chỉ là động từ, nhấn mạnh khả năng điều chỉnh thích nghi với môi trường/điều kiện mới."},
                    ],
                    "summary_vi": "Nói 'tạo thói quen tốt' chỉ dùng 养成好习惯; nói 'thích nghi với khí hậu mới' dùng 适应新气候 hoặc 习惯新气候.",
                }
            ],
        },
    ]
    return {e["w"]: e for e in entries}


# ---------------------------------------------------------------------------
# Download Helper with Local Cache + Graceful Fallback
# ---------------------------------------------------------------------------
def fetch_source(key: str, force_download: bool = False) -> bytes | None:
    cfg = SOURCES_CONFIG[key]
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / cfg["cache"]
    if not force_download and cache_path.exists() and cache_path.stat().st_size > 100:
        print(f"  [cache] {key}: {cache_path.name} ({cache_path.stat().st_size / 1e6:.2f} MB)")
        return cache_path.read_bytes()

    url = cfg["url"]
    print(f"  [fetch] {key}: {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
            cache_path.write_bytes(data)
            print(f"  [ok]    {key}: {len(data) / 1e6:.2f} MB")
            return data
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            print(f"  [warn]  {key} attempt {attempt + 1} failed: {exc}")
            time.sleep(1.5)
    return None


# ---------------------------------------------------------------------------
# Parsers for Each Real Open-Source Dataset
# ---------------------------------------------------------------------------
def parse_zhvi(raw_bytes: bytes | None) -> list[dict[str, Any]]:
    if not raw_bytes:
        return []
    txt = raw_bytes.decode("utf-8", "replace")
    m = re.search(r"window\.ZV\s*=\s*(\[.*\])", txt, re.S)
    if not m:
        return []
    arr = json.loads(m.group(1).rstrip("; \t\r\n"))
    out: list[dict[str, Any]] = []
    for row in arr:
        if not isinstance(row, list) or len(row) < 5:
            continue
        tr = str(row[0] or "").strip()
        simp = str(row[1] or "").strip()
        if not simp or not has_cjk(simp):
            continue
        py = clean_pinyin(str(row[2] or ""))
        vi = str(row[3] or "").strip()
        hv = str(row[4] or "").strip()
        ex = row[6] if len(row) > 6 else None
        ex_pair = None
        if isinstance(ex, list) and len(ex) >= 2 and ex[0] and ex[1]:
            ex_pair = (str(ex[0]).strip(), str(ex[1]).strip())
        out.append({"w": simp, "tr": tr or simp, "py": py, "vi": vi, "hv": hv, "ex": ex_pair})
    return out


CEDICT_LINE_RE = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/\s*$")


def parse_cedict_format(raw_bytes: bytes | None, is_gzip: bool = False) -> list[dict[str, Any]]:
    if not raw_bytes:
        return []
    if is_gzip:
        txt = gzip.decompress(raw_bytes).decode("utf-8", "replace")
    else:
        txt = raw_bytes.decode("utf-8", "replace")
    out: list[dict[str, Any]] = []
    for line in txt.splitlines():
        if not line or line.startswith("#"):
            continue
        m = CEDICT_LINE_RE.match(line)
        if not m:
            continue
        tr, simp, py_num, defs_raw = m.group(1), m.group(2), m.group(3), m.group(4)
        if not has_cjk(simp):
            continue
        py = numeric_pinyin_to_marked(py_num)
        defs = [d.strip() for d in defs_raw.split("/") if d.strip()]
        out.append({"w": simp, "tr": tr, "py": py, "defs": defs})
    return out


def parse_hsk(raw_bytes: bytes | None) -> dict[str, dict[str, Any]]:
    if not raw_bytes:
        return {}
    arr = json.loads(raw_bytes.decode("utf-8", "replace"))
    out: dict[str, dict[str, Any]] = {}
    for item in arr:
        w = str(item.get("s") or "").strip()
        if not w:
            continue
        levels = item.get("l") or []
        hsk_label = ""
        # Prefer new HSK 3.0 (n1..n7), fallback old HSK 2.0 (o1..o6)
        n_levels = sorted(int(lv[1:]) for lv in levels if isinstance(lv, str) and lv.startswith("n") and lv[1:].isdigit())
        o_levels = sorted(int(lv[1:]) for lv in levels if isinstance(lv, str) and lv.startswith("o") and lv[1:].isdigit())
        if n_levels:
            lv = n_levels[0]
            hsk_label = "HSK 7-9" if lv >= 7 else f"HSK {lv}"
        elif o_levels:
            hsk_label = f"HSK {o_levels[0]}"
        tocfl_levels = sorted(int(lv[1:]) for lv in levels if isinstance(lv, str) and lv.startswith("t") and lv[1:].isdigit())
        tocfl_label = f"TOCFL {min(tocfl_levels[0], 6)}" if tocfl_levels else ""
        if not tocfl_label and hsk_label:
            # Conservative rough alignment only when HSK 1-6 is known
            if hsk_label in ("HSK 1", "HSK 2"):
                tocfl_label = "TOCFL 1"
            elif hsk_label == "HSK 3":
                tocfl_label = "TOCFL 2"
            elif hsk_label == "HSK 4":
                tocfl_label = "TOCFL 3"
            elif hsk_label in ("HSK 5", "HSK 6"):
                tocfl_label = "TOCFL 4"

        forms = item.get("f") or []
        pys: list[str] = []
        tr = w
        classifiers: list[str] = []
        en_defs: list[str] = []
        for idx, f in enumerate(forms):
            if idx == 0 and f.get("t"):
                tr = str(f["t"])
            y = clean_pinyin(str((f.get("i") or {}).get("y") or ""))
            if y and y not in pys:
                pys.append(y)
            for c in f.get("c") or []:
                c_clean = str(c).strip()
                if c_clean and c_clean not in classifiers and has_cjk(c_clean):
                    classifiers.append(c_clean)
            for m_str in f.get("m") or []:
                en_defs.append(str(m_str).strip())

        pos_codes = [str(p) for p in (item.get("p") or []) if isinstance(p, str)]
        pos_vi = POS_MAP_VI.get(pos_codes[0], "") if pos_codes else ""
        rank = int(item.get("q") or 99999)
        rad = normalize_radical(str(item.get("r") or ""), w[0] if len(w) == 1 else "")

        out[w] = {
            "w": w,
            "tr": tr,
            "py": pys[0] if pys else "",
            "pys": pys,
            "rad": rad,
            "hsk": hsk_label,
            "tocfl": tocfl_label,
            "rank": rank,
            "pos_vi": pos_vi,
            "mw_chars": classifiers[:4],
            "en_defs": en_defs[:4],
        }
    return out


def parse_makemeahanzi(raw_bytes: bytes | None) -> dict[str, dict[str, Any]]:
    if not raw_bytes:
        return {}
    out: dict[str, dict[str, Any]] = {}
    for line in raw_bytes.decode("utf-8", "replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        ch = str(obj.get("character") or "").strip()
        if len(ch) != 1:
            continue
        rad = normalize_radical(str(obj.get("radical") or ""), ch)
        decomp = str(obj.get("decomposition") or "").strip()
        if decomp == "？":
            decomp = ""
        pys = [clean_pinyin(str(p)) for p in (obj.get("pinyin") or []) if p]
        defn = str(obj.get("definition") or "").strip()
        out[ch] = {
            "rad": rad,
            "decomp": decomp,
            "pys": pys,
            "en": defn,
        }
    return out


# ---------------------------------------------------------------------------
# Main Build Pipeline
# ---------------------------------------------------------------------------
def build_all() -> None:
    t0 = time.time()
    print("=== AlibabaHanziiGemini v2.0.0 Dictionary Corpus Builder ===")
    used_sources: list[str] = []

    raw_zhvi = fetch_source("zhvi")
    raw_cvdict = fetch_source("cvdict")
    raw_hsk = fetch_source("hsk")
    raw_mmh = fetch_source("makemeahanzi")
    raw_kv = fetch_source("kvietnamese")
    raw_sv_ov = fetch_source("sv_overrides")

    # Download CC-CEDICT only if both primary Vietnamese corpora failed OR for supplemental coverage
    raw_cedict = None
    if not raw_zhvi or not raw_cvdict:
        raw_cedict = fetch_source("cedict")

    print("\n[1/7] Parsing datasets...")
    zhvi_rows = parse_zhvi(raw_zhvi)
    if zhvi_rows:
        used_sources.append(SOURCES_CONFIG["zhvi"]["name"])
    cvdict_rows = parse_cedict_format(raw_cvdict, is_gzip=False)
    if cvdict_rows:
        used_sources.append(SOURCES_CONFIG["cvdict"]["name"])
    hsk_map = parse_hsk(raw_hsk)
    if hsk_map:
        used_sources.append(SOURCES_CONFIG["hsk"]["name"])
    mmh_map = parse_makemeahanzi(raw_mmh)
    if mmh_map:
        used_sources.append(SOURCES_CONFIG["makemeahanzi"]["name"])

    kv_map: dict[str, list[str]] = {}
    if raw_kv:
        kv_map = json.loads(raw_kv.decode("utf-8", "replace"))
        used_sources.append(SOURCES_CONFIG["kvietnamese"]["name"])
    sv_overrides: dict[str, list[str]] = {}
    if raw_sv_ov:
        sv_overrides = json.loads(raw_sv_ov.decode("utf-8", "replace"))
        used_sources.append(SOURCES_CONFIG["sv_overrides"]["name"])

    cedict_rows = parse_cedict_format(raw_cedict, is_gzip=True) if raw_cedict else []
    if cedict_rows:
        used_sources.append(SOURCES_CONFIG["cedict"]["name"])

    print(
        f"  Parsed: zhvi={len(zhvi_rows):,}, cvdict={len(cvdict_rows):,}, "
        f"hsk={len(hsk_map):,}, makemeahanzi={len(mmh_map):,}, kv={len(kv_map):,}"
    )

    # -----------------------------------------------------------------------
    # [2/7] Build single-character Hán Việt & Radical lookup tables
    # -----------------------------------------------------------------------
    print("[2/7] Building single-character Hán Việt & Kangxi radical tables...")
    char_hv: dict[str, str] = {}
    char_vi: dict[str, str] = {}
    trad_to_simp: dict[str, str] = {}
    simp_to_trad: dict[str, str] = {}

    # Seed from Kangxi 214 radicals
    for r, py, hv, vi, strokes in KANGXI_214:
        char_hv[r] = hv
        char_vi[r] = vi

    # Seed from zhvi single characters (highest quality Sino-Vietnamese!)
    for row in zhvi_rows:
        w, tr = row["w"], row["tr"]
        if len(w) == 1:
            if len(tr) == 1 and tr != w:
                trad_to_simp[tr] = w
                simp_to_trad[w] = tr
            hv_c = clean_hv(row["hv"])
            if hv_c:
                char_hv[w] = hv_c
                if len(tr) == 1:
                    char_hv.setdefault(tr, hv_c)
            if row["vi"]:
                char_vi[w] = clean_short_vi(row["vi"], 48)
                if len(tr) == 1:
                    char_vi.setdefault(tr, char_vi[w])

    # Apply explicit Sino-Vietnamese overrides
    for ch, vals in sv_overrides.items():
        if vals:
            char_hv[ch] = str(vals[0]).strip().upper()

    # Fill remaining from kVietnamese (via both direct and trad->simp bridge)
    for ch, vals in kv_map.items():
        if len(ch) == 1 and vals:
            hv_val = str(vals[0]).strip().upper()
            char_hv.setdefault(ch, hv_val)
            simp_ch = trad_to_simp.get(ch)
            if simp_ch:
                char_hv.setdefault(simp_ch, hv_val)

    # Also collect single-char vi from CVDICT if missing
    for row in cvdict_rows:
        w, tr = row["w"], row["tr"]
        if len(w) == 1:
            if len(tr) == 1 and tr != w:
                trad_to_simp.setdefault(tr, w)
                simp_to_trad.setdefault(w, tr)
            if w not in char_vi and row["defs"]:
                char_vi[w] = clean_short_vi("; ".join(row["defs"][:2]), 48)

    # Important common Hán Việt corrections
    for ch, hv_fix in {
        "肚": "ĐỖ", "子": "TỬ", "缝": "PHÙNG", "縫": "PHÙNG",
        "胃": "VỊ", "腹": "PHÚC", "部": "BỘ", "裁": "TÀI",
        "阿": "A", "里": "LÝ", "巴": "BA", "供": "CUNG", "应": "ỨNG",
        "商": "THƯƠNG", "采": "THÁI", "购": "CẤU", "报": "BÁO",
        "价": "GIÁ", "样": "DẠNG", "品": "PHẨM", "发": "PHÁT",
        "货": "HÓA", "物": "VẬT", "流": "LƯU", "清": "THANH",
        "关": "QUAN", "学": "HỌC", "习": "TẬP", "个": "CÁ",
        "道": "ĐẠO", "只": "CHỈ", "条": "ĐIỀU", "份": "PHẦN",
        "家": "GIA", "位": "VỊ", "件": "KIỆN", "批": "PHÊ",
        "次": "THỨ", "段": "ĐOẠN", "种": "CHỦNG", "项": "HẠNG",
    }.items():
        char_hv[ch] = hv_fix

    def compose_hv(word: str) -> str:
        parts = []
        for ch in word:
            if is_cjk_char(ch):
                hv = char_hv.get(ch)
                if not hv:
                    tr_ch = simp_to_trad.get(ch)
                    if tr_ch:
                        hv = char_hv.get(tr_ch)
                if hv:
                    parts.append(hv)
                else:
                    return ""
        return " ".join(parts)

    # -----------------------------------------------------------------------
    # [3/7] Merge All Real Words into Unified Corpus
    # -----------------------------------------------------------------------
    print("[3/7] Merging Chinese-Vietnamese corpus...")
    curated_rich = build_curated_rich()
    corpus: dict[str, dict[str, Any]] = {}

    def get_or_init(w: str, tr: str = "") -> dict[str, Any]:
        entry = corpus.get(w)
        if entry is None:
            entry = {
                "w": w,
                "tr": tr or w,
                "py": "",
                "pys": [],
                "hv": "",
                "rad": "",
                "hsk": "",
                "tocfl": "",
                "rank": 99999,
                "vi_defs": [],
                "en_defs": [],
                "examples": [],
                "pos": "",
                "mw_chars": [],
                "from_zhvi": False,
                "from_cvdict": False,
                "from_hsk": False,
            }
            corpus[w] = entry
        elif tr and entry["tr"] == entry["w"] and tr != w:
            entry["tr"] = tr
        return entry

    # 3a. Ingest zhvi.js (primary Chinese-Vietnamese + Hán Việt + examples)
    for row in zhvi_rows:
        w = row["w"]
        if len(w) > 12:
            continue
        e = get_or_init(w, row["tr"])
        e["from_zhvi"] = True
        py = row["py"]
        if py:
            if not e["py"]:
                e["py"] = py
            if py not in e["pys"]:
                e["pys"].append(py)
        hv_c = clean_hv(row["hv"])
        if hv_c and not e["hv"]:
            e["hv"] = hv_c
        if row["vi"]:
            for seg in re.split(r"[；;]+", row["vi"]):
                seg = seg.strip()
                if seg and seg not in e["vi_defs"]:
                    e["vi_defs"].append(seg)
        if row["ex"] and len(e["examples"]) < 2:
            cn_ex, vi_ex = row["ex"]
            if len(cn_ex) <= 65 and len(vi_ex) <= 130:
                e["examples"].append({"cn": cn_ex, "py": "", "vi": vi_ex})

    # 3b. Ingest CVDICT.u8 (merges polyphones, additional VI senses, extra words)
    for row in cvdict_rows:
        w = row["w"]
        if len(w) > 12:
            continue
        e = get_or_init(w, row["tr"])
        e["from_cvdict"] = True
        py = row["py"]
        if py:
            if not e["py"]:
                e["py"] = py
            if py not in e["pys"] and len(e["pys"]) < 5:
                e["pys"].append(py)
        for d in row["defs"]:
            # Skip cross-reference noise if we already have real Vietnamese definitions
            if len(e["vi_defs"]) >= 5:
                break
            d_clean = d.strip()
            if d_clean and d_clean not in e["vi_defs"]:
                if e["vi_defs"] and (d_clean.startswith("CL:") or d_clean.startswith("biến thể của")):
                    continue
                e["vi_defs"].append(d_clean)

    # 3c. Ingest HSK 2.0/3.0 metadata (ranks, HSK/TOCFL levels, POS, measure words, polyphones)
    for w, h in hsk_map.items():
        e = get_or_init(w, h["tr"])
        e["from_hsk"] = True
        if h["rank"] < e["rank"]:
            e["rank"] = h["rank"]
        if h["hsk"]:
            e["hsk"] = h["hsk"]
        if h["tocfl"]:
            e["tocfl"] = h["tocfl"]
        if h["rad"]:
            e["rad"] = h["rad"]
        if h["pos_vi"]:
            e["pos"] = h["pos_vi"]
        if h["py"] and not e["py"]:
            e["py"] = h["py"]
        for p in h["pys"]:
            if p not in e["pys"] and len(e["pys"]) < 5:
                e["pys"].append(p)
        for mc in h["mw_chars"]:
            if mc not in e["mw_chars"]:
                e["mw_chars"].append(mc)
        if not e["vi_defs"] and h["en_defs"]:
            e["en_defs"] = h["en_defs"]

    # 3d. Ensure all MakeMeAHanzi single characters with VI/HV exist
    for ch, m in mmh_map.items():
        if ch in corpus:
            if not corpus[ch]["rad"] and m["rad"]:
                corpus[ch]["rad"] = m["rad"]
            if not corpus[ch]["py"] and m["pys"]:
                corpus[ch]["py"] = m["pys"][0]
                corpus[ch]["pys"] = m["pys"][:4]
        elif ch in char_hv or ch in char_vi:
            e = get_or_init(ch, ch)
            e["rad"] = m["rad"]
            if m["pys"]:
                e["py"] = m["pys"][0]
                e["pys"] = m["pys"][:4]
            if ch in char_vi:
                e["vi_defs"].append(char_vi[ch])
            elif m["en"]:
                e["en_defs"].append(m["en"])

    # 3e. Supplemental CC-CEDICT if corpus is below 60,000 entries
    if len(corpus) < 60000 and cedict_rows:
        for row in cedict_rows:
            w = row["w"]
            if len(w) > 8 or w in corpus:
                continue
            e = get_or_init(w, row["tr"])
            e["py"] = row["py"]
            e["pys"] = [row["py"]] if row["py"] else []
            e["en_defs"] = row["defs"][:3]

    # 3f. Ensure all 30 curated rich words are in corpus
    for w, cr in curated_rich.items():
        e = get_or_init(w, cr["tr"])
        e["rank"] = cr["rank"]
        e["hsk"] = cr["hsk"]
        e["tocfl"] = cr["tocfl"]
        e["rad"] = cr["rad"]
        e["hv"] = cr["hv"]
        e["py"] = cr["py"]
        e["pys"] = list(cr["pys"])
        if not e["vi_defs"]:
            e["vi_defs"] = [cr["vi"]]

    print(f"  Raw merged unique words: {len(corpus):,}")

    # -----------------------------------------------------------------------
    # [4/7] Score, Filter & Rank Entries (Real Words Only, Maximize VI Quality)
    # -----------------------------------------------------------------------
    print("[4/7] Scoring & selecting highest-value Chinese-Vietnamese entries...")

    # Assign radical & composed Hán Việt & frequency rank to every candidate
    scored: list[tuple[tuple[int, int, int, int], str]] = []
    for w, e in corpus.items():
        # Filter out entries with neither Vietnamese nor English meaning or no pinyin
        has_vi = bool(e["vi_defs"])
        if not has_vi and not e["en_defs"] and w not in curated_rich:
            continue
        if not e["py"] and w not in curated_rich:
            continue
        # Must start with CJK or be curated (drop punctuation/digits like "2019冠状...")
        cjk_count = sum(1 for ch in w if is_cjk_char(ch))
        if cjk_count == 0:
            continue
        if cjk_count < len(w) and w not in curated_rich and not e["from_hsk"]:
            continue

        if not e["hv"]:
            e["hv"] = compose_hv(w)
        if not e["rad"]:
            first_cjk = next((ch for ch in w if is_cjk_char(ch)), "")
            if first_cjk:
                mm = mmh_map.get(first_cjk)
                if mm and mm["rad"]:
                    e["rad"] = mm["rad"]
                elif first_cjk in KANGXI_SET:
                    e["rad"] = first_cjk
        else:
            e["rad"] = normalize_radical(e["rad"], w[0] if len(w) == 1 else "")

        # Priority tuple (lower is better):
        # tier 0: curated rich 30
        # tier 1: HSK 1-9 words (all 11,470)
        # tier 2: single characters in makemeahanzi / zhvi (all ~9,500)
        # tier 3: 2-4 char words in BOTH zhvi & cvdict with examples
        # tier 4: 2-4 char words with VI meaning & HV
        # tier 5: longer real idioms / words with VI meaning
        if w in curated_rich:
            tier = 0
        elif e["from_hsk"]:
            tier = 1
        elif len(w) == 1 and has_vi:
            tier = 2
        elif 2 <= len(w) <= 4 and e["from_zhvi"] and e["from_cvdict"]:
            tier = 3
        elif 2 <= len(w) <= 4 and has_vi:
            tier = 4
        elif len(w) <= 6 and has_vi:
            tier = 5
        else:
            tier = 6

        # Estimate rank for non-HSK entries
        if e["rank"] >= 99999:
            base_r = 12000 + tier * 8000 + len(w) * 1500
            if e["examples"]:
                base_r -= 2500
            if e["from_zhvi"] and e["from_cvdict"]:
                base_r -= 2000
            e["rank"] = base_r

        sort_key = (tier, e["rank"], len(w), 0 if e["examples"] else 1)
        scored.append((sort_key, w))

    scored.sort(key=lambda x: x[0])

    # Keep top TARGET_TOTAL_ENTRIES (or all if fewer)
    selected_words = [w for _, w in scored[:TARGET_TOTAL_ENTRIES]]
    selected_set = set(selected_words)
    # Reassign clean sequential popularity rank for non-HSK entries without real rank
    for idx, w in enumerate(selected_words, start=1):
        e = corpus[w]
        if w not in curated_rich and not e["from_hsk"]:
            e["rank"] = max(11500, idx)

    print(f"  Selected entries: {len(selected_words):,} (from {len(scored):,} valid candidates)")

    # -----------------------------------------------------------------------
    # [5/7] Build Deterministic Compound Word Index (cmp)
    # -----------------------------------------------------------------------
    print("[5/7] Building deterministic compound word inverted index...")
    # Index multi-character words (2-4 chars preferred) by each CJK character they contain
    char_to_compounds: dict[str, list[str]] = defaultdict(list)
    word2_to_compounds: dict[str, list[str]] = defaultdict(list)

    # Iterate in popularity order so every posting list is ALREADY sorted by popularity!
    for w in selected_words:
        if 2 <= len(w) <= 4:
            seen_chars: set[str] = set()
            for ch in w:
                if is_cjk_char(ch) and ch not in seen_chars:
                    seen_chars.add(ch)
                    lst = char_to_compounds[ch]
                    if len(lst) < 18:
                        lst.append(w)
        if 3 <= len(w) <= 5:
            # Map 2-char substrings for 2-char headwords (e.g. 肚子 -> 拉肚子, 肚子痛)
            for i in range(len(w) - 1):
                sub = w[i : i + 2]
                if sub in selected_set and sub != w:
                    lst2 = word2_to_compounds[sub]
                    if len(lst2) < 12:
                        lst2.append(w)

    def build_cmp_list(w: str, max_cmp: int) -> list[dict[str, str]]:
        if max_cmp <= 0:
            return []
        candidates: list[str] = []
        seen: set[str] = {w}
        # First: direct super-compounds containing the whole word
        if len(w) == 2:
            for cw in word2_to_compounds.get(w, []):
                if cw not in seen:
                    seen.add(cw)
                    candidates.append(cw)
        # Second: compounds containing constituent characters
        for ch in w:
            if is_cjk_char(ch):
                for cw in char_to_compounds.get(ch, []):
                    if cw not in seen:
                        seen.add(cw)
                        candidates.append(cw)
                    if len(candidates) >= max_cmp * 2:
                        break
            if len(candidates) >= max_cmp * 2:
                break

        res: list[dict[str, str]] = []
        for cw in candidates[:max_cmp]:
            ce = corpus[cw]
            short_v = clean_short_vi("; ".join(ce["vi_defs"][:1]) if ce["vi_defs"] else "; ".join(ce["en_defs"][:1]), 34)
            res.append(
                {
                    "w": cw,
                    "py": ce["py"],
                    "hv": ce["hv"],
                    "vi": short_v,
                }
            )
        return res

    # Measure word helper for HSK entries with classifiers
    MW_PY_LOOKUP = {
        "个": "gè", "位": "wèi", "只": "zhī", "条": "tiáo", "张": "zhāng",
        "本": "běn", "件": "jiàn", "家": "jiā", "份": "fèn", "项": "xiàng",
        "道": "dào", "批": "pī", "次": "cì", "段": "duàn", "种": "zhǒng",
        "名": "míng", "台": "tái", "辆": "liàng", "把": "bǎ", "棵": "kē",
        "座": "zuò", "块": "kuài", "杯": "bēi", "瓶": "píng", "双": "shuāng",
        "套": "tào", "场": "chǎng", "股": "gǔ", "篇": "piān", "首": "shǒu",
        "封": "fēng", "门": "mén", "间": "jiān", "所": "suǒ", "群": "qún",
        "颗": "kē", "粒": "lì", "滴": "dī", "顿": "dùn", "阵": "zhèn",
        "根": "gēn", "支": "zhī", "枝": "zhī", "架": "jià", "艘": "sōu",
    }

    def build_mw_list(w: str, mw_chars: list[str], word_py: str) -> list[dict[str, str]]:
        out_mw: list[dict[str, str]] = []
        for mc in mw_chars[:3]:
            m_py = MW_PY_LOOKUP.get(mc) or (corpus[mc]["py"] if mc in corpus else "")
            m_hv = char_hv.get(mc, "")
            out_mw.append(
                {
                    "w": mc,
                    "py": m_py,
                    "hv": m_hv,
                    "phrase_cn": f"一{mc}{w}",
                    "phrase_py": f"yī {m_py} {word_py}".strip(),
                    "pattern": "số + lượng từ + danh từ",
                }
            )
        return out_mw

    # -----------------------------------------------------------------------
    # [6/7] Assemble Shards, Search Index, Radicals, Curated Rich
    # -----------------------------------------------------------------------
    print("[6/7] Assembling 32 shards, search_index.json, radicals.json, curated_rich.json...")
    SHARDS_DIR.mkdir(parents=True, exist_ok=True)
    shards: dict[str, dict[str, Any]] = {f"{i:02x}": {} for i in range(32)}
    search_index: list[list[Any]] = []
    vi_coverage_count = 0

    for rank_idx, w in enumerate(selected_words):
        shard_hex = fnv1a_shard_hex(w)
        e = corpus[w]

        if w in curated_rich:
            # Highest-fidelity Hanzii-grade curated entry goes directly into shard too!
            rec = dict(curated_rich[w])
            # Supplement cmp up to 10 if curated has fewer
            if len(rec.get("cmp", [])) < 8:
                existing_cmp = {c["w"] for c in rec.get("cmp", [])}
                extra = [c for c in build_cmp_list(w, 10) if c["w"] not in existing_cmp]
                rec["cmp"] = (rec.get("cmp", []) + extra)[:10]
            shards[shard_hex][w] = rec
            vi_coverage_count += 1
            if len(search_index) < SEARCH_INDEX_LIMIT:
                search_index.append(
                    [
                        w,
                        rec["py"],
                        strip_pinyin_plain(rec["py"]),
                        rec["hv"],
                        clean_short_vi(rec["vi"], 64),
                        rec["hsk"],
                        rec["rank"],
                    ]
                )
            continue

        # Standard real dictionary entry
        defs_list = e["vi_defs"] if e["vi_defs"] else e["en_defs"]
        if e["vi_defs"]:
            vi_coverage_count += 1
        short_vi = clean_short_vi("; ".join(defs_list[:3]), 78)

        # Adaptive richness so total stays strictly < 42 MB (every shard ~1 MB)
        if rank_idx < 14000:
            max_cmp = 4
            include_ex = True
            max_defs = 2
        elif rank_idx < 28000:
            max_cmp = 2
            include_ex = True
            max_defs = 1
        else:
            max_cmp = 1
            include_ex = False
            max_defs = 1

        items_list: list[dict[str, Any]] = []
        if max_defs == 1:
            item_obj: dict[str, Any] = {
                "vi": short_vi,
                "cn_gloss": "",
                "examples": e["examples"][:1] if (include_ex and e["examples"]) else [],
            }
            items_list.append(item_obj)
        else:
            for idx_d, d_txt in enumerate(defs_list[:max_defs]):
                item_obj = {
                    "vi": clean_short_vi(d_txt, 95),
                    "cn_gloss": "",
                    "examples": e["examples"][:1] if (idx_d == 0 and include_ex and e["examples"]) else [],
                }
                items_list.append(item_obj)

        pos_label = e["pos"] or ("Chữ Hán" if len(w) == 1 else "Từ vựng")
        pos_defs = [{"pos": pos_label, "items": items_list}] if items_list else []
        mw_list = build_mw_list(w, e["mw_chars"], e["py"]) if e["mw_chars"] else []
        cmp_list = build_cmp_list(w, max_cmp)

        rec = {
            "w": w,
            "tr": e["tr"],
            "py": e["py"],
            "pys": e["pys"][:4] if e["pys"] else [e["py"]],
            "hv": e["hv"],
            "rad": e["rad"],
            "hsk": e["hsk"],
            "tocfl": e["tocfl"],
            "rank": e["rank"],
            "vi": short_vi,
            "pos_defs": pos_defs,
            "mw": mw_list,
            "syn": [],
            "cmp": cmp_list,
        }
        shards[shard_hex][w] = rec

        if len(search_index) < SEARCH_INDEX_LIMIT:
            search_index.append(
                [
                    w,
                    e["py"],
                    strip_pinyin_plain(e["py"]),
                    e["hv"],
                    clean_short_vi(short_vi, 56),
                    e["hsk"],
                    e["rank"],
                ]
            )

    # Build radicals.json (214 Kangxi radicals + char decomposition map)
    radicals_list = [
        {"r": r, "py": py, "hv": hv, "vi": vi, "strokes": strokes}
        for r, py, hv, vi, strokes in KANGXI_214
    ]
    chars_obj: dict[str, dict[str, str]] = {}
    all_single_chars = set(mmh_map.keys()) | {w for w in selected_words if len(w) == 1}
    for ch in sorted(all_single_chars):
        if len(ch) != 1 or not is_cjk_char(ch):
            continue
        mm = mmh_map.get(ch, {})
        rad = normalize_radical(mm.get("rad") or (corpus[ch]["rad"] if ch in corpus else ""), ch)
        if not rad and ch in KANGXI_SET:
            rad = ch
        hv = char_hv.get(ch, "")
        decomp = mm.get("decomp", "")
        vi = char_vi.get(ch, "")
        if not vi and ch in corpus:
            vi = clean_short_vi("; ".join(corpus[ch]["vi_defs"][:2]), 42)
        if rad or hv or decomp or vi:
            chars_obj[ch] = {
                "rad": rad,
                "hv": hv,
                "decomp": decomp,
                "vi": vi,
            }

    radicals_payload = {"radicals": radicals_list, "chars": chars_obj}

    # -----------------------------------------------------------------------
    # [7/7] Write All JSON Files & Verify Size Budgets
    # -----------------------------------------------------------------------
    print("[7/7] Writing JSON files to data/dict/...")

    def write_compact_json(path: Path, obj: Any) -> int:
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        path.write_bytes(raw)
        return len(raw)

    total_bytes = 0
    max_file_bytes = 0
    max_file_name = ""

    def track(path: Path, size: int) -> None:
        nonlocal total_bytes, max_file_bytes, max_file_name
        total_bytes += size
        if size > max_file_bytes:
            max_file_bytes = size
            max_file_name = str(path.relative_to(ROOT_DIR))

    # Write curated_rich.json
    p_curated = OUT_DIR / "curated_rich.json"
    track(p_curated, write_compact_json(p_curated, curated_rich))

    # Write radicals.json
    p_radicals = OUT_DIR / "radicals.json"
    track(p_radicals, write_compact_json(p_radicals, radicals_payload))

    # Write search_index.json (auto-trim if > MAX_SINGLE_FILE_BYTES)
    p_search = OUT_DIR / "search_index.json"
    s_size = write_compact_json(p_search, search_index)
    while s_size > MAX_SINGLE_FILE_BYTES and len(search_index) > 40000:
        search_index = search_index[: int(len(search_index) * 0.9)]
        s_size = write_compact_json(p_search, search_index)
    track(p_search, s_size)

    # Write 32 shards
    shard_sizes: list[int] = []
    for sh_hex in sorted(shards.keys()):
        p_sh = SHARDS_DIR / f"{sh_hex}.json"
        sz = write_compact_json(p_sh, shards[sh_hex])
        shard_sizes.append(sz)
        track(p_sh, sz)

    # Safety check: if total_bytes exceeds MAX_TOTAL_BYTES, trim rare cmp/examples automatically
    if total_bytes > MAX_TOTAL_BYTES:
        print(f"  [budget] Total {total_bytes / 1e6:.2f} MB > {MAX_TOTAL_BYTES / 1e6:.2f} MB, trimming tail cmp...")
        total_bytes -= sum(shard_sizes)
        shard_sizes.clear()
        for sh_hex in sorted(shards.keys()):
            for w, rec in shards[sh_hex].items():
                if w not in curated_rich and rec["rank"] > 15000:
                    rec["cmp"] = rec["cmp"][:1]
                    if rec["rank"] > 28000 and rec["pos_defs"]:
                        for item in rec["pos_defs"][0]["items"]:
                            item["examples"] = []
            p_sh = SHARDS_DIR / f"{sh_hex}.json"
            sz = write_compact_json(p_sh, shards[sh_hex])
            shard_sizes.append(sz)
            total_bytes += sz
            if sz > max_file_bytes:
                max_file_bytes = sz
                max_file_name = str(p_sh.relative_to(ROOT_DIR))

    # Write meta.json
    p_meta = OUT_DIR / "meta.json"
    meta_obj = {
        "version": "2.0.0",
        "total_entries": len(selected_words),
        "vi_coverage_entries": vi_coverage_count,
        "search_index_entries": len(search_index),
        "curated_rich_entries": len(curated_rich),
        "radicals_count": len(radicals_list),
        "radical_chars_count": len(chars_obj),
        "shard_count": 32,
        "total_bytes": 0,  # populated below
        "sources": used_sources,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    meta_raw = json.dumps(meta_obj, ensure_ascii=False, indent=2).encode("utf-8")
    meta_obj["total_bytes"] = total_bytes + len(meta_raw) + 12
    meta_bytes = json.dumps(meta_obj, ensure_ascii=False, indent=2).encode("utf-8")
    # Exact self-consistent total_bytes
    meta_obj["total_bytes"] = total_bytes + len(meta_bytes)
    meta_bytes = json.dumps(meta_obj, ensure_ascii=False, indent=2).encode("utf-8")
    p_meta.write_bytes(meta_bytes)
    total_bytes += len(meta_bytes)

    elapsed = time.time() - t0
    print("\n=== BUILD COMPLETE ===")
    print(f"  Total entries       : {len(selected_words):,}")
    print(f"  Vietnamese coverage : {vi_coverage_count:,} ({100.0 * vi_coverage_count / max(1, len(selected_words)):.2f}%)")
    print(f"  Search index entries: {len(search_index):,} ({s_size / 1e6:.2f} MB)")
    print(f"  Curated rich entries: {len(curated_rich)} ({p_curated.stat().st_size / 1e3:.1f} KB)")
    print(f"  Radicals / Chars    : {len(radicals_list)} / {len(chars_obj):,} ({p_radicals.stat().st_size / 1e6:.2f} MB)")
    print(f"  Shards (32)         : min={min(shard_sizes)/1e6:.2f} MB, max={max(shard_sizes)/1e6:.2f} MB, sum={sum(shard_sizes)/1e6:.2f} MB")
    print(f"  Total data/dict/    : {total_bytes / 1e6:.2f} MB ({total_bytes / (1024*1024):.2f} MiB)")
    print(f"  Largest single file : {max_file_name} ({max_file_bytes / 1e6:.2f} MB)")
    print(f"  Elapsed             : {elapsed:.1f}s")

    if total_bytes >= 45_000_000:
        print("ERROR: Total size exceeded 45 MB budget!", file=sys.stderr)
        sys.exit(1)
    if max_file_bytes >= 10 * 1024 * 1024:
        print("ERROR: Single file exceeded 10 MB limit!", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    build_all()
