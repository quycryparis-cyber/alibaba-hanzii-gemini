#!/usr/bin/env python3
"""
HanCidian v8.3.0 — Full 78,633-Word Historical Script Evolution, Semantic Timeline
& Classical Allusion Builder.
Pure Python 3.12 stdlib (zero pip dependencies).

Inputs (from tmp/v83_build_cache/ populated by scripts/fetch_v83_sources.py + repo data):
  - tmp/v83_build_cache/raw/shuowen.json
  - tmp/v83_build_cache/raw/makemeahanzi.txt
  - tmp/v83_build_cache/raw/xinhua_idiom.json
  - tmp/v83_build_cache/raw/xinhua_word.json
  - tmp/v83_build_cache/raw/xinhua_ci.json
  - tmp/v83_build_cache/raw/CVDICT.u8
  - tmp/v83_build_cache/yigezi_meta.json
  - tmp/v83_build_cache/fetch_meta.json
  - tmp/v83_build_cache/fonts/Clerical-Reisho.ttf & WenKai-Regular.ttf
  - data/dict/* (READ-ONLY — NEVER modified!)
  - data/dict_v8/{polysemy_deep,idioms_dict,colloquial_2027,grammar_curated,corpus_ex_index}.json (READ-ONLY!)

Outputs (under data/dict_v8/, every file < 5 MB):
  1. data/dict_v8/heritage_supplement_300.json  (EXACT 300 new verified words -> union = 78,633)
  2. data/dict_v8/char_history/00.json .. 0f.json (16 FNV-1a shards covering 100% of Hanzi in 78,633 words)
  3. data/dict_v8/word_history/00.json .. 1f.json (32 FNV-1a shards covering 100% of 78,633 unique words)
  4. data/dict_v8/etymology_meta.json (coverage stats, Seal unicode-ranges, attribution notices)
"""

from __future__ import annotations

import json
import re
import struct
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DICT_DIR = ROOT_DIR / "data" / "dict"
V8_DIR = ROOT_DIR / "data" / "dict_v8"
CACHE_DIR = ROOT_DIR / "tmp" / "v83_build_cache"
RAW_DIR = CACHE_DIR / "raw"
FONTS_DIR = CACHE_DIR / "fonts"

CHAR_OUT_DIR = V8_DIR / "char_history"
WORD_OUT_DIR = V8_DIR / "word_history"

TARGET_SUPPLEMENT_COUNT = 300
TARGET_TOTAL_WORDS = 78633
HANZI_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")
BOOK_REF_RE = re.compile(r"《([^》]{1,36})》")

# ---------------------------------------------------------------------------
# Deterministic FNV-1a 32-bit hashes (MUST match JS `etymology_engine.js`)
# ---------------------------------------------------------------------------
def fnv1a_32(s: str) -> int:
    h = 0x811C9DC5
    for ch in s:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def shard16(s: str) -> str:
    return f"{fnv1a_32(s) & 15:02x}"


def shard32(s: str) -> str:
    return f"{fnv1a_32(s) & 31:02x}"


def shard64(s: str) -> str:
    return f"{fnv1a_32(s) & 63:02x}"


# ---------------------------------------------------------------------------
# TrueType / OpenType cmap parser (Pure Python struct) -> authentic glyph coverage
# ---------------------------------------------------------------------------
def parse_ttf_cmap_codepoints(ttf_path: Path) -> set[int]:
    """Read real Unicode codepoints supported by a TTF/OTF file from its `cmap` table."""
    data = ttf_path.read_bytes()
    if len(data) < 12:
        return set()
    sfnt, num_tables = struct.unpack_from(">IH", data, 0)
    cmap_offset = 0
    cmap_length = 0
    for i in range(num_tables):
        pos = 12 + i * 16
        tag = data[pos : pos + 4]
        offset, length = struct.unpack_from(">II", data, pos + 8)
        if tag == b"cmap":
            cmap_offset = offset
            cmap_length = length
            break
    if not cmap_offset or cmap_offset + 4 > len(data):
        return set()

    _ver, num_sub = struct.unpack_from(">HH", data, cmap_offset)
    subtables: list[tuple[int, int, int]] = []
    for i in range(num_sub):
        pos = cmap_offset + 4 + i * 8
        pid, eid, soff = struct.unpack_from(">HHI", data, pos)
        if pid in (0, 3):  # Unicode or Windows
            subtables.append((pid, eid, cmap_offset + soff))

    codepoints: set[int] = set()
    for _pid, _eid, abs_off in subtables:
        if abs_off + 4 > len(data):
            continue
        fmt = struct.unpack_from(">H", data, abs_off)[0]
        if fmt == 4:
            if abs_off + 14 > len(data):
                continue
            seg_count = struct.unpack_from(">H", data, abs_off + 6)[0] // 2
            end_pos = abs_off + 14
            start_pos = end_pos + 2 * seg_count + 2
            delta_pos = start_pos + 2 * seg_count
            range_pos = delta_pos + 2 * seg_count
            if range_pos + 2 * seg_count > len(data):
                continue
            for s in range(seg_count):
                end_c = struct.unpack_from(">H", data, end_pos + 2 * s)[0]
                start_c = struct.unpack_from(">H", data, start_pos + 2 * s)[0]
                id_delta = struct.unpack_from(">h", data, delta_pos + 2 * s)[0]
                id_roff = struct.unpack_from(">H", data, range_pos + 2 * s)[0]
                if start_c == 0xFFFF and end_c == 0xFFFF:
                    break
                if id_roff == 0:
                    for cp in range(start_c, end_c + 1):
                        if (cp + id_delta) & 0xFFFF != 0:
                            if 0x3400 <= cp <= 0x9FFF or 0xF900 <= cp <= 0xFAFF:
                                codepoints.add(cp)
                else:
                    roff_base = range_pos + 2 * s + id_roff
                    for cp in range(start_c, end_c + 1):
                        g_pos = roff_base + 2 * (cp - start_c)
                        if g_pos + 2 <= len(data):
                            gid = struct.unpack_from(">H", data, g_pos)[0]
                            if gid != 0 and ((gid + id_delta) & 0xFFFF) != 0:
                                if 0x3400 <= cp <= 0x9FFF or 0xF900 <= cp <= 0xFAFF:
                                    codepoints.add(cp)
        elif fmt == 12:
            if abs_off + 16 > len(data):
                continue
            num_groups = struct.unpack_from(">I", data, abs_off + 12)[0]
            g_base = abs_off + 16
            for g in range(num_groups):
                gp = g_base + g * 12
                if gp + 12 > len(data):
                    break
                start_c, end_c, _start_g = struct.unpack_from(">III", data, gp)
                if end_c < 0x3400 or start_c > 0x2FA1F:
                    continue
                lo = max(start_c, 0x3400)
                hi = min(end_c, 0xFAFF)
                for cp in range(lo, hi + 1):
                    if 0x3400 <= cp <= 0x4DBF or 0x4E00 <= cp <= 0x9FFF or 0xF900 <= cp <= 0xFAFF:
                        codepoints.add(cp)
    return codepoints


# ---------------------------------------------------------------------------
# Vietnamese Classical Translation Tables (Dynasties, Classics, Lục thư)
# ---------------------------------------------------------------------------
DYNASTY_VI_MAP: list[tuple[str, str]] = [
    ("先秦", "Tiên Tần (trước 221 TCN)"),
    ("商代", "Nhà Thương (TK XVI–XI TCN)"),
    ("西周", "Tây Chu (1046–771 TCN)"),
    ("东周", "Đông Chu (770–256 TCN)"),
    ("春秋", "Xuân Thu (770–476 TCN)"),
    ("战国", "Chiến Quốc (475–221 TCN)"),
    ("西汉", "Tây Hán (202 TCN – 8 SCN)"),
    ("东汉", "Đông Hán (25–220 SCN)"),
    ("两汉", "Lưỡng Hán (202 TCN – 220 SCN)"),
    ("三国", "Tam Quốc (220–280)"),
    ("魏晋", "Ngụy Tấn (220–420)"),
    ("西晋", "Tây Tấn (265–316)"),
    ("东晋", "Đông Tấn (317–420)"),
    ("南北朝", "Nam Bắc Triều (420–589)"),
    ("北魏", "Bắc Ngụy (386–534)"),
    ("南朝", "Nam Triều (420–589)"),
    ("隋唐", "Tùy Đường (581–907)"),
    ("五代", "Ngũ Đại (907–960)"),
    ("北宋", "Bắc Tống (960–1127)"),
    ("南宋", "Nam Tống (1127–1279)"),
    ("明清", "Minh Thanh (1368–1912)"),
    ("近代", "Cận đại (cuối TK XIX – đầu TK XX)"),
    ("现代", "Hiện đại"),
    ("秦", "Nhà Tần (221–206 TCN)"),
    ("汉", "Nhà Hán (202 TCN – 220 SCN)"),
    ("晋", "Nhà Tấn (265–420)"),
    ("唐", "Nhà Đường (618–907)"),
    ("宋", "Nhà Tống (960–1279)"),
    ("元", "Nhà Nguyên (1271–1368)"),
    ("明", "Nhà Minh (1368–1644)"),
    ("清", "Nhà Thanh (1644–1912)"),
    ("魏", "Tào Ngụy (220–265)"),
    ("蜀", "Thục Hán (221–263)"),
    ("吴", "Đông Ngô (222–280)"),
    ("隋", "Nhà Tùy (581–618)"),
    ("周", "Nhà Chu (1046–256 TCN)"),
    ("商", "Nhà Thương (TK XVI–XI TCN)"),
]

CLASSIC_BOOK_VI: dict[str, tuple[str, str]] = {
    "诗经": ("Kinh Thi (《诗经》)", "Tây Chu – Xuân Thu"),
    "诗": ("Kinh Thi (《诗经》)", "Tây Chu – Xuân Thu"),
    "尚书": ("Thượng Thư / Kinh Thư (《尚书》)", "Tiên Tần"),
    "书经": ("Kinh Thư (《尚书》)", "Tiên Tần"),
    "周易": ("Chu Dịch / Kinh Dịch (《周易》)", "Tây Chu – Chiến Quốc"),
    "易经": ("Kinh Dịch (《易经》)", "Tây Chu – Chiến Quốc"),
    "易": ("Chu Dịch (《周易》)", "Tây Chu – Chiến Quốc"),
    "礼记": ("Lễ Ký (《礼记》)", "Chiến Quốc – Tây Hán"),
    "周礼": ("Chu Lễ (《周礼》)", "Chiến Quốc"),
    "仪礼": ("Nghi Lễ (《仪礼》)", "Tiên Tần"),
    "左传": ("Tả truyện (《左传》)", "Chiến Quốc"),
    "春秋左传": ("Tả truyện (《春秋左传》)", "Chiến Quốc"),
    "公羊传": ("Công Dương truyện (《公羊传》)", "Tây Hán"),
    "谷梁传": ("Cốc Lương truyện (《谷梁传》)", "Tây Hán"),
    "论语": ("Luận Ngữ (《论语》)", "Xuân Thu – Chiến Quốc"),
    "孟子": ("Mạnh Tử (《孟子》)", "Chiến Quốc"),
    "大学": ("Đại Học (《大学》)", "Tiên Tần – Tây Hán"),
    "中庸": ("Trung Dung (《中庸》)", "Tiên Tần – Tây Hán"),
    "老子": ("Đạo Đức Kinh (《老子》)", "Xuân Thu – Chiến Quốc"),
    "道德经": ("Đạo Đức Kinh (《道德经》)", "Xuân Thu – Chiến Quốc"),
    "庄子": ("Trang Tử (《庄子》)", "Chiến Quốc"),
    "列子": ("Liệt Tử (《列子》)", "Chiến Quốc – Ngụy Tấn"),
    "荀子": ("Tuân Tử (《荀子》)", "Chiến Quốc"),
    "墨子": ("Mặc Tử (《墨子》)", "Chiến Quốc"),
    "韩非子": ("Hàn Phi Tử (《韩非子》)", "Chiến Quốc"),
    "管子": ("Quản Tử (《管子》)", "Xuân Thu – Chiến Quốc"),
    "孙子": ("Tôn Tử binh pháp (《孙子》)", "Xuân Thu"),
    "孙子兵法": ("Tôn Tử binh pháp (《孙子兵法》)", "Xuân Thu"),
    "战国策": ("Chiến Quốc Sách (《战国策》)", "Chiến Quốc – Tây Hán"),
    "国语": ("Quốc Ngữ (《国语》)", "Chiến Quốc"),
    "楚辞": ("Sở Từ (《楚辞》)", "Chiến Quốc – Tây Hán"),
    "离骚": ("Ly Tao (《离骚》)", "Chiến Quốc"),
    "吕氏春秋": ("Lữ Thị Xuân Thu (《吕氏春秋》)", "Cuối Chiến Quốc"),
    "山海经": ("Sơn Hải Kinh (《山海经》)", "Tiên Tần – Hán"),
    "尔雅": ("Nhĩ Nhã (《尔雅》)", "Tần – Hán"),
    "史记": ("Sử Ký Tư Mã Thiên (《史记》)", "Tây Hán (~91 TCN)"),
    "汉书": ("Hán Thư (《汉书》)", "Đông Hán"),
    "后汉书": ("Hậu Hán Thư (《后汉书》)", "Nam Triều Tống"),
    "三国志": ("Tam Quốc Chí (《三国志》)", "Tây Tấn"),
    "晋书": ("Tấn Thư (《晋书》)", "Nhà Đường"),
    "资治通鉴": ("Tư Trị Thông Giám (《资治通鉴》)", "Bắc Tống (1084)"),
    "淮南子": ("Hoài Nam Tử (《淮南子》)", "Tây Hán"),
    "说苑": ("Thuyết Uyển (《说苑》)", "Tây Hán"),
    "新序": ("Tân Tự (《新序》)", "Tây Hán"),
    "列女传": ("Liệt Nữ Truyện (《列女传》)", "Tây Hán"),
    "说文解字": ("Thuyết Văn Giải Tự (《说文解字》)", "Đông Hán (100 SCN)"),
    "说文": ("Thuyết Văn Giải Tự (《说文》)", "Đông Hán (100 SCN)"),
    "世说新语": ("Thế Thuyết Tân Ngữ (《世说新语》)", "Nam Triều Tống"),
    "搜神记": ("Sưu Thần Ký (《搜神记》)", "Đông Tấn"),
    "文心雕龙": ("Văn Tâm Điêu Long (《文心雕龙》)", "Nam Triều Lương"),
    "法华经": ("Kinh Pháp Hoa (《法华经》)", "Kinh điển Phật giáo (dịch thời Hán–Ngụy Tấn)"),
    "金刚经": ("Kinh Kim Cang (《金刚经》)", "Kinh điển Phật giáo"),
    "楞严经": ("Kinh Lăng Nghiêm (《楞严经》)", "Kinh điển Phật giáo"),
    "魏书": ("Ngụy Thư (《魏书》)", "Bắc Tề"),
    "宋书": ("Tống Thư (《宋书》)", "Nam Triều Lương"),
    "南史": ("Nam Sử (《南史》)", "Nhà Đường"),
    "北史": ("Bắc Sử (《北史》)", "Nhà Đường"),
    "旧唐书": ("Cựu Đường Thư (《旧唐书》)", "Ngũ Đại"),
    "新唐书": ("Tân Đường Thư (《新唐书》)", "Bắc Tống"),
    "宋史": ("Tống Sử (《宋史》)", "Nhà Nguyên"),
    "元史": ("Nguyên Sử (《元史》)", "Nhà Minh"),
    "明史": ("Minh Sử (《明史》)", "Nhà Thanh"),
    "全唐诗": ("Toàn Đường Thi (《全唐诗》)", "Nhà Đường – biên soạn thời Thanh"),
    "聊斋志异": ("Liêu Trai Chí Dị (《聊斋志异》)", "Nhà Thanh"),
    "红楼梦": ("Hồng Lâu Mộng (《红楼梦》)", "Nhà Thanh (TK XVIII)"),
    "水浒传": ("Thủy Hử (《水浒传》)", "Nhà Minh"),
    "三国演义": ("Tam Quốc Diễn Nghĩa (《三国演义》)", "Nhà Minh"),
    "西游记": ("Tây Du Ký (《西游记》)", "Nhà Minh"),
    "儒林外史": ("Nho Lâm Ngoại Sử (《儒林外史》)", "Nhà Thanh"),
    "梦溪笔谈": ("Mộng Khê Bút Đàm (《梦溪笔谈》)", "Bắc Tống"),
    "千字文": ("Thiên Tự Văn (《千字文》)", "Nam Triều Lương"),
    "三字经": ("Tam Tự Kinh (《三字经》)", "Nhà Tống"),
    "太平广记": ("Thái Bình Quảng Ký (《太平广记》)", "Bắc Tống"),
    "本草纲目": ("Bản Thảo Cương Mục (《本草纲目》)", "Nhà Minh"),
    "颜氏家训": ("Nhan Thị Gia Huấn (《颜氏家训》)", "Nam Bắc Triều"),
    "韩昌黎集": ("Hàn Xương Lê Tập (《韩昌黎集》)", "Nhà Đường"),
    "抱朴子": ("Bão Phác Tử (《抱朴子》)", "Đông Tấn"),
    "黄帝内经": ("Hoàng Đế Nội Kinh (《黄帝内经》)", "Chiến Quốc – Hán"),
    "素问": ("Tố Vấn — Hoàng Đế Nội Kinh (《素问》)", "Chiến Quốc – Hán"),
    "艺文类聚": ("Nghệ Văn Loại Tụ (《艺文类聚》)", "Nhà Đường"),
}

ETYM_TYPE_VI: dict[str, str] = {
    "pictographic": "Tượng hình (象形)",
    "ideographic": "Chỉ sự / Hội ý (指事·会意)",
    "pictophonetic": "Hình thanh (形声)",
}

# Curated rich Vietnamese stories for iconic characters, historical words, May Fourth Sino-Japanese re-imports & idioms
CURATED_WORD_HISTORY: dict[str, dict[str, Any]] = {
    "道": {
        "s": "char", "era": "Tây Chu – Xuân Thu",
        "anc": "Chữ 「道」 (Đạo) gồm bộ Sước (辶/辵 — đi đường) và chữ Thủ (首 — cái đầu, người đi đầu); nghĩa gốc là con đường đi lại, dẫn lối con người.",
        "evo": "Từ nghĩa cụ thể 'con đường' thời Tây Chu, sang Xuân Thu – Chiến Quốc mở rộng thành 'đạo lý, quy luật tự nhiên và chuẩn mực nhân sinh' (Đạo gia & Nho gia). Thời Hán – Đường thêm nghĩa 'nói, kể', 'phương pháp' và đơn vị hành chính ('đạo'); nay bao hàm cả con đường, đạo đức, cách thức và lượng từ.",
        "dt": {"has": 1, "dyn": "Xuân Thu (TK VI–V TCN)", "src": "Đạo Đức Kinh (《道德经》) & Luận Ngữ (《论语》)", "quote": "道可道，非常道。", "vi": "Lão Tử nâng chữ 'đạo' từ con đường vật lý thành bản nguyên tối hậu của vũ trụ ('Đạo khả đạo, phi thường đạo'), còn Khổng Tử dùng nó chỉ chính đạo trị nước và tu thân."}
    },
    "马": {
        "s": "char", "era": "Nhà Thương (Giáp cốt văn)",
        "anc": "Chữ tượng hình phác họa rõ đầu, bờm, thân, đuôi và bốn chân con ngựa trên mai rùa thời Thương (nhìn dọc).",
        "evo": "Qua Kim văn Chu, Tiểu triện Tần, Lệ thư Hán đến Chính khải 「馬」 giữ bốn chấm đại diện bốn chân/đuôi. Năm 1956 giản hóa thành 「马」 theo dáng thảo thư. Ngoài loài ngựa, mở rộng thành quân mã cờ tướng, chỉ 'lớn/đáng tin' (马大哈), họ người và tiền tố dịch âm ('马力' mã lực).",
        "dt": {"has": 1, "dyn": "Nhà Thương (TK XVI–XI TCN)", "src": "Giáp cốt văn Ân Khư & Thuyết Văn Giải Tự", "quote": "馬，怒也，武也。象馬頭髦尾四足之形。", "vi": "Trong thời Thương–Chu, ngựa gắn liền với chiến xa và tế lễ; 'ngựa' được khắc rất sinh động trên giáp cốt để bói việc đi săn và xuất chinh."}
    },
    "水": {
        "s": "char", "era": "Nhà Thương (Giáp cốt văn)",
        "anc": "Tượng hình dòng sông uốn lượn ở giữa cùng các chấm giọt nước bắn sang hai bên.",
        "evo": "Từ dòng nước chảy tự nhiên, mở rộng sang sông ngòi, chất lỏng, nước giải khát, tài sản/lợi nhuận ('外快/油水'), và thành bộ thủ Thủy (氵) đứng đầu hơn 1.000 chữ liên quan tới sông hồ, chất lỏng và động tác gội rửa.",
        "dt": {"has": 1, "dyn": "Xuân Thu (TK VI–V TCN)", "src": "Luận Ngữ (《论语·子罕》)", "quote": "子在川上曰：逝者如斯夫！不舍昼夜。", "vi": "Khổng Tử đứng bên bờ sông ví thời gian trôi không ngừng như dòng nước; hình tượng 'nước' từ đó gắn sâu với triết lý vô thường và sự uyển chuyển ('thượng thiện nhược thủy')."}
    },
    "学": {
        "s": "char", "era": "Nhà Thương – Tây Chu",
        "anc": "Phồn thể 「學」 khắc hai bàn tay (𦥑) đặt trên phép toán/thẻ tre dưới mái nhà (冖) dạy dỗ đứa trẻ (子) học hỏi.",
        "evo": "Nghĩa gốc là 'bắt chước, noi theo để hiểu' (giống chữ 'giáo' 教). Thời Tần–Hán mở rộng thành học vấn, trường học, học thuyết. Năm 1956 giản hóa phần trên thành 「学」 theo dáng hành/thảo thư để dễ viết.",
        "dt": {"has": 1, "dyn": "Xuân Thu (TK V TCN)", "src": "Luận Ngữ (《论语·学而》)", "quote": "学而时习之，不亦说乎？", "vi": "Câu mở đầu kinh điển của sách Luận Ngữ nhấn mạnh việc 'học' phải đi đôi với 'tập' (ôn luyện thực hành), định hình truyền thống hiếu học suốt hơn 2.500 năm ở Đông Á."}
    },
    "国": {
        "s": "char", "era": "Nhà Thương – Tây Chu",
        "anc": "Phồn thể 「國」 gồm bộ Vi (囗 — bờ cõi vây kín) bao quanh chữ Hoặc (或 — dùng vũ khí 戈 bảo vệ thành 囗 trên đất 一).",
        "evo": "Thời Tây Chu chỉ 'kinh thành, lãnh địa chư hầu có tường vây'. Từ Tần–Hán hợp nhất thành 'quốc gia, đất nước'. Dạng giản thể 「国」 (có ngọc quý 玉 trong bờ cõi 囗) vốn đã xuất hiện từ thời Đường–Tống trong viết tay dân gian và được chuẩn hóa năm 1956.",
        "dt": {"has": 1, "dyn": "Tiên Tần – Đông Hán", "src": "Thuyết Văn Giải Tự (《说文解字》)", "quote": "國，邦也。从囗从或。", "vi": "Thời cổ chữ 或 (vốn là đất có người cầm qua trấn giữ) được dùng trước, về sau thêm khung 囗 ngoài để nhấn mạnh biên cương quốc gia."}
    },
    "经济": {
        "s": "sino_mod", "era": "Đông Tấn – Cận đại (biến cố dịch thuật TK XIX)",
        "anc": "Trong cổ văn, 「经济」 là viết gọn của 「经世济民」 (kinh thế tế dân): trị nước an dân, điều hành thiên hạ giúp đời.",
        "evo": "Suốt từ Đông Tấn, Đường–Tống đến Minh–Thanh, từ này mang nghĩa chính trị – trị quốc. Cuối TK XIX, học giả Nhật Bản dùng lại chữ cổ 「経済」 để dịch khái niệm 'economy' phương Tây; đầu TK XX từ này quay ngược lại Trung Quốc (Ngũ Tứ) và mang nghĩa 'kinh tế học, tài chính, tiết kiệm' như ngày nay.",
        "dt": {"has": 1, "dyn": "Đông Tấn → Cận đại (TK XIX–XX)", "src": "Bão Phác Tử (《抱朴子》) & giao lưu Hán–Nhật cận đại", "quote": "经世济民。", "vi": "Đây là ví dụ tiêu biểu nhất của nhóm 'từ cổ hồi lưu' (和制汉语): cùng một cặp chữ cổ Trung Hoa nhưng nghĩa hiện đại được tái định hình qua làn sóng dịch thuật phương Tây tại Nhật Bản cuối TK XIX."}
    },
    "东西": {
        "s": "classic_cmp", "era": "Nhà Tống – Minh (chuyển nghĩa độc đáo)",
        "anc": "Hai chữ phương hướng 「东」 (đông — mặt trời mọc sau cây) và 「西」 (tây — chim về tổ lúc chiều).",
        "evo": "Thời Tống – Minh dần phát triển thành danh từ chỉ 'đồ vật, thứ, cái' (买东西 — mua đồ) và đôi khi chỉ người mang sắc thái thân mật hoặc chê trách ('这东西' — cái thứ này).",
        "dt": {"has": 1, "dyn": "Nhà Tống – Minh", "src": "Giai thoại Ngũ Hành Chu Hy & chợ Đông–Tây Trường An", "quote": "东市买骏马，西市买鞍鞯。", "vi": "Hai giả thuyết phổ biến trong dân gian & học thuật: (1) Thời Đường mua sắm ở chợ Đông và chợ Tây kinh đô Trường An; (2) Giải thích Ngũ hành gắn Đông (Mộc) và Tây (Kim) là những thứ đựng được vào giỏ, khác với Nam (Hỏa) và Bắc (Thủy)."}
    },
    "矛盾": {
        "s": "classic_cmp", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Ghép hai vũ khí cổ: 「矛」 (mâu — cây giáo đâm thủng) và 「盾」 (thuẫn — cái khiên đỡ).",
        "evo": "Từ chuyện ngụ ngôn về người bán vũ khí tự bác bỏ chính lời mình, 「矛盾」 chuyển thành tính từ/danh từ 'mâu thuẫn, trái ngược nhau', và nay còn là thuật ngữ triết học chỉ sự đối lập thống nhất.",
        "dt": {"has": 1, "dyn": "Chiến Quốc (TK III TCN)", "src": "Hàn Phi Tử (《韩非子·难一》)", "quote": "吾盾之坚，物莫能陷也……吾矛之利，于物无不陷也。", "vi": "Người nước Sở rao bán cả khiên lẫn giáo: khoe khiên cứng nhất đời không gì đâm thủng, lại khoe giáo bén nhất đời đâm thủng mọi thứ. Khách hỏi: 'Lấy giáo anh đâm khiên anh thì sao?' — ông ta cứng họng không đáp được."}
    },
    "推敲": {
        "s": "classic_cmp", "era": "Nhà Đường (TK IX)",
        "anc": "Hai động từ đơn: 「推」 (đẩy nhẹ cửa) và 「敲」 (gõ cửa).",
        "evo": "Từ điển cố cân nhắc chữ thơ của Giả Đảo, ngày nay 「推敲」 mang nghĩa 'cân nhắc, gọt giũa, suy đi tính lại cẩn trọng từng câu chữ hay chi tiết công việc'.",
        "dt": {"has": 1, "dyn": "Nhà Đường (TK IX)", "src": "Đường Thi Kỷ Sự (《唐诗纪事》)", "quote": "鸟宿池边树，僧敲月下门。", "vi": "Thi nhân Giả Đảo cưỡi lừa làm thơ, phân vân mãi giữa 'tăng thôi nguyệt hạ môn' (đẩy cửa) và 'tăng xao nguyệt hạ môn' (gõ cửa) đến mức va vào kiệu quan Hàn Dũ. Hàn Dũ khuyên dùng chữ 'xao' (gõ) vì tiếng gõ làm nổi bật sự tĩnh mịch dưới trăng."}
    },
    "科学": {
        "s": "sino_mod", "era": "Nhà Tống → Cận đại (TK XIX–XX)",
        "anc": "Trong cổ văn Tống, 「科学」 là viết tắt của 「科举之学」 (khoa cử chi học — việc học để thi khoa cử).",
        "evo": "Cuối TK XIX, Nishi Amane (Nhật Bản) dùng từ này dịch chữ 'science' (hệ thống tri thức chia theo ngành khoa). Đầu TK XX du nhập lại Trung Quốc, mang nghĩa 'khoa học, hợp quy luật, có căn cứ' như hiện đại.",
        "dt": {"has": 1, "dyn": "Cận đại (cuối TK XIX – đầu TK XX)", "src": "Giao lưu học thuật Hán–Nhật thời Minh Trị & Ngũ Tứ", "quote": "科举之学 → Science。", "vi": "Một trong những thuật ngữ then chốt thay đổi hoàn toàn diện mạo ngôn ngữ học thuật Trung Hoa đầu TK XX, thay thế cách gọi cũ là 'Cách trí học' (格致学)."}
    },
    "革命": {
        "s": "sino_mod", "era": "Tây Chu – Cận đại",
        "anc": "「革」 (thay đổi, lột bỏ) + 「命」 (thiên mệnh): trong Kinh Dịch nghĩa gốc là 'đổi thay thiên mệnh, thay triều đổi đại'.",
        "evo": "Suốt hàng nghìn năm chỉ việc triều đại mới thay thế triều đại cũ (như Thành Thang, Chu Vũ Vương). Cuối TK XIX được dùng dịch từ 'revolution' (cách mạng xã hội, công nghiệp, công nghệ).",
        "dt": {"has": 1, "dyn": "Tây Chu – Chiến Quốc", "src": "Chu Dịch (《周易·革卦》)", "quote": "汤武革命，顺乎天而应乎人。", "vi": "Quẻ Cách trong Kinh Dịch ghi nhận hành động lật đổ bạo chúa của Thành Thang và Chu Vũ Vương là thuận lòng trời, hợp lòng dân — nguồn gốc sâu xa của thuật ngữ hiện đại."}
    },
    "文化": {
        "s": "classic_cmp", "era": "Tây Hán → Cận đại",
        "anc": "Rút gọn từ 「以文教化」 (dùng văn đức, lễ nhạc để giáo hóa thiên hạ, đối lập với 'vũ lực').",
        "evo": "Thời cổ thiên về 'đức trị và giáo hóa văn minh'. Cuối TK XIX – đầu TK XX mở rộng theo nghĩa 'culture' phương Tây: toàn bộ giá trị tinh thần, vật chất, phong tục và tri thức của cộng đồng.",
        "dt": {"has": 1, "dyn": "Tây Hán (TK I TCN)", "src": "Thuyết Uyển (《说苑·指武》)", "quote": "凡武之兴，为不服也；文化不改，然后加诛。", "vi": "Lưu Hướng thời Tây Hán đặt chữ 'văn hóa' (lấy lễ nghĩa cảm hóa) đối ứng trực tiếp với 'vũ lực' (chinh phạt), định hình quan niệm coi trọng giáo dục và lễ nghi."}
    },
    "江湖": {
        "s": "classic_cmp", "era": "Chiến Quốc – Tống Minh",
        "anc": "「江」 (sông Trường Giang) và 「湖」 (hồ Động Đình/Ngũ Hồ) — vùng sông nước xa triều đình.",
        "evo": "Từ nghĩa địa lý sông hồ, mở rộng chỉ nơi ẩn sĩ lánh đời, rồi qua tiểu thuyết Đường–Tống–Minh chỉ thế giới giang hồ của nghĩa hiệp, thương khách bôn ba và xã hội bên ngoài chốn quan trường.",
        "dt": {"has": 1, "dyn": "Chiến Quốc → Bắc Tống", "src": "Trang Tử (《庄子·大宗师》) & Nhạc Dương Lâu Ký", "quote": "居庙堂之高则忧其民，处江湖之远则忧其君。", "vi": "Phạm Trọng Yêm đời Tống mượn hình ảnh 'giang hồ' (xa triều đình) đối với 'miếu đường' (chốn quan trường), tạo nên sắc thái văn hóa đặc trưng kéo dài đến cả tiểu thuyết võ hiệp hiện đại."}
    },
    "卧薪尝胆": {
        "s": "idiom", "era": "Xuân Thu (TK V TCN)",
        "anc": "Nằm trên củi gai, nếm mật đắng (nghĩa đen).",
        "evo": "Nghĩa bóng: âm thầm chịu gian khổ, nuôi chí lớn phục thù hay quyết tâm vươn lên sau thất bại.",
        "dt": {"has": 1, "dyn": "Xuân Thu (TK V TCN)", "src": "Sử Ký (《史记·越王勾践世家》) & Tô Thức", "quote": "坐卧即仰胆，饮食亦尝胆也。", "vi": "Sau khi thua vua Ngô Phù Sai, Việt Vương Câu Tiễn treo túi mật đắng ngay chỗ ngồi ăn, trước mỗi bữa đều nếm để không quên mối nhục vong quốc; về sau Tô Thức thêm hình ảnh nằm trên củi gai ('ngọa tân'). Nhờ bền bỉ 20 năm, nước Việt đã tiêu diệt nước Ngô."}
    },
    "破釜沉舟": {
        "s": "idiom", "era": "Cuối Tần – đầu Hán (207 TCN)",
        "anc": "Đập vỡ nồi nấu cơm, đánh chìm thuyền vượt sông.",
        "evo": "Nghĩa bóng: quyết tâm đến cùng, tự cắt đường lui để giành thắng lợi trong tình thế sinh tử.",
        "dt": {"has": 1, "dyn": "Cuối Nhà Tần (207 TCN)", "src": "Sử Ký (《史记·项羽本纪》)", "quote": "皆沉船，破釜甑，烧庐舍，持三日粮。", "vi": "Trong trận Cự Lộc chống quân Tần, Hạng Vũ hạ lệnh cho binh sĩ đập nồi, đục chìm thuyền, đốt doanh trại và chỉ mang 3 ngày lương. Không còn đường lùi, quân Sở đánh thắng 9 trận liên tiếp, giải vây thành Cự Lộc."}
    },
    "画蛇添足": {
        "s": "idiom", "era": "Chiến Quốc (TK IV–III TCN)",
        "anc": "Vẽ rắn lại thêm chân (nghĩa đen).",
        "evo": "Nghĩa bóng: làm thừa thãi những việc không cần thiết, phản tác dụng và tự làm hỏng thành quả vốn đã hoàn hảo.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Chiến Quốc Sách (《战国策·齐策二》)", "quote": "蛇固无足，子安能为之足？", "vi": "Một gia nhân nước Sở thi vẽ rắn giành bình rượu. Người vẽ xong trước thấy người khác chưa xong nên vẽ thêm chân cho rắn để khoe khéo; người kia giật bình rượu uống rồi nói: 'Rắn làm gì có chân, anh vẽ chân thì đâu phải rắn nữa!'"}
    },
    "指鹿为马": {
        "s": "idiom", "era": "Cuối Nhà Tần (207 TCN)",
        "anc": "Chỉ con hươu bảo là con ngựa.",
        "evo": "Nghĩa bóng: cố tình đảo lộn đen trắng, xuyên tạc sự thật nhằm thử lòng hay lừa dối mọi người.",
        "dt": {"has": 1, "dyn": "Cuối Nhà Tần (207 TCN)", "src": "Sử Ký (《史记·秦始皇本纪》)", "quote": "赵高欲为乱，恐群臣不听，乃先设验，持鹿献于二世，曰：‘马也。’", "vi": "Hoạn quan Triệu Cao dâng con hươu lên vua Tần Nhị Thế nhưng nói là ngựa để thăm dò triều thần. Người nịnh bợ hùa theo gọi là ngựa, còn người nói thật đó là hươu đều bị Triệu Cao ngầm hãm hại."}
    },
    "三顾茅庐": {
        "s": "idiom", "era": "Cuối Đông Hán (207 SCN)",
        "anc": "Ba lần tới thăm nhà tranh (lều cỏ).",
        "evo": "Nghĩa bóng: hết lòng thành kính, kiên trì chiêu mộ nhân tài hoặc mời người giỏi giúp việc lớn.",
        "dt": {"has": 1, "dyn": "Cuối Đông Hán (207 SCN)", "src": "Tam Quốc Chí (《三国志·蜀书·诸葛亮传》) & Xuất Sư Biểu", "quote": "三顾臣于草庐之中。", "vi": "Lưu Bị hai lần tới Long Trung mời Gia Cát Lượng nhưng đều không gặp; tới lần thứ ba kiên nhẫn đợi tỉnh giấc mới trò chuyện quốc sự. Gia Cát Lượng cảm động trước tấm lòng thành nên xuống núi phò tá lập nên nhà Thục Hán."}
    },
    "四面楚歌": {
        "s": "idiom", "era": "Cuối Tần – đầu Hán (202 TCN)",
        "anc": "Bốn bề đều vang tiếng hát nước Sở.",
        "evo": "Nghĩa bóng: rơi vào tình cảnh bị bao vây tứ phía, cô lập hoàn toàn, tinh thần suy sụp không lối thoát.",
        "dt": {"has": 1, "dyn": "Hán–Sở tranh hùng (202 TCN)", "src": "Sử Ký (《史记·项羽本纪》)", "quote": "夜闻汉军四面皆楚歌，项王乃大惊曰：‘汉皆已得楚乎？’", "vi": "Trong trận Cai Hạ, quân Hán bao vây và cho lính hát các điệu dân ca nước Sở suốt đêm. Hạng Vũ nghe bốn phía đều vang tiếng quê hương tưởng nước Sở đã mất sạch nên bi thương tuyệt vọng, dẫn đến cái chết bên sông Ô Giang."}
    },
    "完璧归赵": {
        "s": "idiom", "era": "Chiến Quốc (283 TCN)",
        "anc": "Mang nguyên vẹn ngọc bích Hòa Thị về lại nước Triệu.",
        "evo": "Nghĩa bóng: trả lại vật quý hoặc hoàn thành sứ mệnh ngoại giao nguyên vẹn không sứt mẻ gì.",
        "dt": {"has": 1, "dyn": "Chiến Quốc (283 TCN)", "src": "Sử Ký (《史记·廉颇蔺相如列传》)", "quote": "城入赵而璧留秦；城不入，臣请完璧归赵。", "vi": "Tần Chiêu Vương đòi đổi 15 thành lấy ngọc bích họ Hòa của nước Triệu nhưng định nuốt lời. Lạn Tương Như tay ôm ngọc dọa đập vỡ vào cột đá, khéo léo cầm chân vua Tần rồi sai người bí mật đưa ngọc nguyên vẹn về nước Triệu."}
    },
    "负荆请罪": {
        "s": "idiom", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Vác cành gai nhọn tới xin chịu tội.",
        "evo": "Nghĩa bóng: thật lòng nhận lỗi và cầu mong được tha thứ sau khi trót làm sai với người khác.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Sử Ký (《史记·廉颇蔺相如列传》)", "quote": "廉颇闻之，肉袒负荆，因宾客至蔺相如门谢罪。", "vi": "Lão tướng Liêm Pha từng ghen tức tìm cách sỉ nhục Lạn Tương Như, nhưng nghe Tương Như nhường nhịn vì đại cục nước Triệu thì vô cùng hối hận. Ông cởi trần vác roi gai đến tận cửa nhà Tương Như nhận lỗi, từ đó hai người thành đôi bạn sinh tử."}
    },
    "守株待兔": {
        "s": "idiom", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Canh giữ gốc cây chờ con thỏ tự đâm đầu vào.",
        "evo": "Nghĩa bóng: bảo thủ rập khuôn kinh nghiệm ngẫu nhiên, lười phấn đấu mà cứ ngồi chờ vận may lặp lại.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Hàn Phi Tử (《韩非子·五蠹》)", "quote": "兔走触株，折颈而死。因释其耒而守株，冀复得兔。", "vi": "Một nông dân nước Tống tình cờ nhặt được con thỏ chạy lao đầu vào gốc cây gãy cổ. Ông bỏ cày ngồi canh gốc cây mãi để chờ thỏ tiếp, rốt cuộc chẳng bắt thêm được con nào mà ruộng vườn bỏ hoang."}
    },
    "塞翁失马": {
        "s": "idiom", "era": "Tây Hán (TK II TCN)",
        "anc": "Ông lão ngoài ải biên thùy bị mất ngựa.",
        "evo": "Nghĩa bóng: trong rủi có may, trong họa có phúc — sự đời biến chuyển khó lường, không nên vội mừng hay vội buồn.",
        "dt": {"has": 1, "dyn": "Tây Hán", "src": "Hoài Nam Tử (《淮南子·人间训》)", "quote": "塞翁失马，焉知非福？", "vi": "Ngựa của ông lão biên ải sổng mất sang đất Hồ, hàng xóm chia buồn ông bảo 'biết đâu là phúc'. Vài tháng sau ngựa dắt theo tuấn mã về; con trai ông cưỡi bị ngã gãy chân, ông lại bảo 'biết đâu là phúc'. Quả nhiên khi chiến tranh nổ ra, con trai nhờ tật chân nên không phải ra trận tử vong."}
    },
    "刻舟求剑": {
        "s": "idiom", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Khắc dấu trên mạn thuyền để tìm kiếm thanh gươm rơi xuống nước.",
        "evo": "Nghĩa bóng: suy nghĩ cứng nhắc, không chịu thích ứng khi hoàn cảnh đã biến đổi.",
        "dt": {"has": 1, "dyn": "Cuối Chiến Quốc", "src": "Lữ Thị Xuân Thu (《吕氏春秋·察今》)", "quote": "舟已行矣，而剑不行，求剑若此，不亦惑乎！", "vi": "Người nước Sở ngồi đò qua sông đánh rơi gươm, bèn vội lấy dao khắc dấu vào mạn thuyền nơi gươm rơi. Khi thuyền cập bến, anh ta lặn ngay dưới dấu khắc tìm gươm mà quên rằng thuyền đã trôi đi còn gươm nằm yên dưới đáy sông."}
    },
    "望梅止渴": {
        "s": "idiom", "era": "Cuối Đông Hán (200 SCN)",
        "anc": "Nghĩ đến quả mơ chua để tạm đỡ cơn khát.",
        "evo": "Nghĩa bóng: dùng ảo tưởng hoặc lời hứa suông để tự an ủi, khích lệ tinh thần trước khó khăn.",
        "dt": {"has": 1, "dyn": "Cuối Đông Hán", "src": "Thế Thuyết Tân Ngữ (《世说新语·假谲》)", "quote": "前有大梅林，饶子，甘酸可以解渴。", "vi": "Quân Tào Tháo hành quân mùa hè khát cháy cổ, không tìm được nguồn nước. Tào Tháo liền chỉ tay phía trước bảo có rừng mơ sai quả chua ngọt — binh lính nghe nhắc đến mơ liền ứa nước bọt đỡ khát và đủ sức đi tới vùng có nước thật."}
    },
    "纸上谈兵": {
        "s": "idiom", "era": "Chiến Quốc (260 TCN)",
        "anc": "Bàn chuyện binh pháp giỏi trên giấy.",
        "evo": "Nghĩa bóng: lý thuyết suông, giáo điều sách vở mà thiếu hoàn toàn kinh nghiệm thực tế.",
        "dt": {"has": 1, "dyn": "Chiến Quốc (260 TCN)", "src": "Sử Ký (《史记·廉颇蔺相如列传》)", "quote": "括徒能读其父书传，不知合变也。", "vi": "Triệu Quát đọc làu làu binh thư của cha nhưng chưa từng thực chiến. Trong trận Trường Bình, ông cứng nhắc áp dụng lý thuyết suông khiến 40 vạn quân Triệu bị tướng Tần Bạch Khởi bao vây và tiêu diệt."}
    },
    "亡羊补牢": {
        "s": "idiom", "era": "Chiến Quốc",
        "anc": "Mất dê rồi mới sửa chuồng.",
        "evo": "Nghĩa bóng: mắc sai lầm rồi mới kịp thời khắc phục để tránh thiệt hại lớn hơn — muộn còn hơn không.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Chiến Quốc Sách (《战国策·楚策四》)", "quote": "亡羊而补牢，未为迟也。", "vi": "Trang Tân khuyên vua Sở Tương Vương sau khi mất đất rằng giống như mất dê thì phải sửa ngay chuồng bị thủng để không mất thêm nữa, bắt đầu sửa sai lúc này vẫn chưa muộn."}
    },
    "愚公移山": {
        "s": "idiom", "era": "Chiến Quốc (TK IV TCN)",
        "anc": "Ông lão ngu ngốc dời núi.",
        "evo": "Nghĩa bóng: ý chí kiên trì bền bỉ không chịu lùi bước trước khó khăn khổng lồ, đời này qua đời khác rồi cũng thành công.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Liệt Tử (《列子·汤问》)", "quote": "子子孙孙无穷匮也，而山不加增，何苦而不平？", "vi": "Ông lão Ngu Công gần 90 tuổi dẫn con cháu đào dời hai ngọn núi Thái Hành và Vương Ốc chắn trước nhà. Thần núi cảm phục trước tấm lòng kiên định truyền đời của ông nên báo lên Thiên Đế cho thần lực dời núi giúp."}
    },
    "画龙点睛": {
        "s": "idiom", "era": "Nam Bắc Triều (Nhà Lương)",
        "anc": "Vẽ rồng rồi chấm thêm con ngươi mắt.",
        "evo": "Nghĩa bóng: thêm một nét chốt hoặc câu nói tinh túy khiến toàn bộ tác phẩm, bài viết hay công việc trở nên sống động vượt trội.",
        "dt": {"has": 1, "dyn": "Nam Triều Lương (TK VI)", "src": "Lịch Đại Danh Họa Ký (《历代名画记》)", "quote": "张僧繇于金陵安乐寺画四龙于壁，不点睛……点二龙，须臾雷电破壁，二龙乘云腾去上天。", "vi": "Danh họa Trương Tăng Do vẽ 4 con rồng trên vách chùa An Lạc nhưng không chấm mắt. Mọi người thúc giục, ông chấm mắt cho 2 con — lập tức sấm sét nổi lên phá tường, 2 con rồng bay thẳng lên mây xanh."}
    },
    "掩耳盗铃": {
        "s": "idiom", "era": "Cuối Chiến Quốc (TK III TCN)",
        "anc": "Bịt tai mình mà đi trộm chuông.",
        "evo": "Nghĩa bóng: tự lừa dối chính mình, tưởng mình không thấy không nghe thì người khác cũng không biết.",
        "dt": {"has": 1, "dyn": "Cuối Chiến Quốc", "src": "Lữ Thị Xuân Thu (《吕氏春秋·自知》)", "quote": "恶人闻之，可也；恶己自闻之，悖矣。", "vi": "Một kẻ trộm chiếc chuông đồng nhà họ Phạm ở nước Tấn, chuông nặng không vác nổi nên đập vỡ ra định vác từng mảnh. Chuông kêu vang dội, hắn sợ người nghe thấy liền tự bịt chặt hai tai mình để tiếp tục đập."}
    },
    "背水一战": {
        "s": "idiom", "era": "Đầu Nhà Hán (204 TCN)",
        "anc": "Dựa lưng vào sông mà đánh một trận.",
        "evo": "Nghĩa bóng: dồn hết sức lực trong thế không còn đường lui để giành chiến thắng quyết định.",
        "dt": {"has": 1, "dyn": "Tây Hán (204 TCN)", "src": "Sử Ký (《史记·淮阴侯列传》)", "quote": "陷之死地而后生，置之亡地而后存。", "vi": "Danh tướng Hàn Tín bày trận quay lưng sát sông Miên Thủy đối đầu quân Triệu đông hơn nhiều. Vì không còn đường tháo chạy, binh sĩ Hán chiến đấu quyết tử và đại thắng, khiến cả giới binh pháp khâm phục."}
    },
    "叶公好龙": {
        "s": "idiom", "era": "Tây Hán (TK I TCN)",
        "anc": "Ông Diệp Công thích rồng.",
        "evo": "Nghĩa bóng: ngoài miệng tỏ ra hâm mộ say mê điều gì nhưng thực chất lại sợ hãi hoặc không hiểu bản chất thật khi nó xuất hiện.",
        "dt": {"has": 1, "dyn": "Tây Hán", "src": "Tân Tự (《新序·杂事》)", "quote": "叶公非好龙也，好夫似龙而非龙者也。", "vi": "Diệp Công khắp nhà đều vẽ, chạm hình rồng. Rồng thật cảm động bay xuống thò đầu vào cửa sổ ngắm ông, nào ngờ Diệp Công sợ hãi mặt cắt không còn giọt máu bỏ chạy mất."}
    },
    "高山流水": {
        "s": "idiom", "era": "Xuân Thu (TK VI TCN)",
        "anc": "Núi cao và dòng nước chảy.",
        "evo": "Nghĩa bóng: tình bạn tri âm tri kỷ thấu hiểu nhau sâu sắc, hoặc âm nhạc tao nhã tuyệt vời.",
        "dt": {"has": 1, "dyn": "Xuân Thu", "src": "Liệt Tử (《列子·汤问》)", "quote": "善哉，峨峨兮若泰山！……洋洋兮若江河！", "vi": "Danh cầm Bá Nha gảy đàn cổ cầm, hễ lòng nghĩ đến núi cao thì tiều phu Chung Tử Kỳ khen hay như Thái Sơn; nghĩ tới nước chảy thì Tử Kỳ khen mênh mông như sông biển. Khi Tử Kỳ qua đời, Bá Nha đập vỡ đàn vì không còn người tri âm."}
    },
    "朝三暮四": {
        "s": "idiom", "era": "Chiến Quốc (TK IV TCN)",
        "anc": "Buổi sáng 3 quả, buổi chiều 4 quả.",
        "evo": "Từ nghĩa gốc 'dùng thủ thuật thay đổi cách nói để lừa người', tiếng Trung hiện đại còn dùng để chỉ người 'thay đổi thất thường, đứng núi này trông núi nọ'.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Trang Tử (《庄子·齐物论》)", "quote": "朝三而暮四，众狙皆怒；曰：‘然则朝四而暮三。’众狙皆悦。", "vi": "Người nuôi khỉ bảo sáng cho 3 hạt dẻ chiều 4 hạt thì đàn khỉ nổi giận; ông đổi lại sáng 4 chiều 3 thì đàn khỉ mừng rỡ dù tổng số vẫn đúng 7 hạt."}
    },
    "草船借箭": {
        "s": "idiom", "era": "Tam Quốc (208 SCN)",
        "anc": "Dùng thuyền cỏ để mượn tên giặc.",
        "evo": "Nghĩa bóng: dùng trí tuệ mưu lược khéo léo tận dụng chính nguồn lực hoặc sự bất cẩn của đối phương để đạt mục đích.",
        "dt": {"has": 1, "dyn": "Tam Quốc (tiểu thuyết Minh)", "src": "Tam Quốc Diễn Nghĩa (《三国演义》)", "quote": "雾漫江上，以草船受箭十余万。", "vi": "Dựa trên nguyên mẫu tích Tôn Quyền trong Tam Quốc Chí, tiểu thuyết kể Gia Cát Lượng thừa đêm sương mù cho 20 thuyền đầy bù nhìn rơm tiến sát thủy trại Tào Tháo đánh trống reo hò, thu về hơn 10 vạn mũi tên mà không tốn một giọt máu."}
    },
    "精卫填海": {
        "s": "idiom", "era": "Tiên Tần",
        "anc": "Chim Tinh Vệ ngậm sỏi lấp biển Đông.",
        "evo": "Nghĩa bóng: quyết tâm phi thường, làm việc bền bỉ dù nhỏ bé trước mục tiêu vô cùng vĩ đại.",
        "dt": {"has": 1, "dyn": "Tiên Tần", "src": "Sơn Hải Kinh (《山海经·北山经》)", "quote": "常衔西山之木石，以堙于东海。", "vi": "Nàng Nữ Oa (con gái Viêm Đế) chết đuối ở biển Đông rồi hóa thành chim Tinh Vệ, ngày ngày ngậm đá sỏi và cành cây từ núi Tây thả xuống biển Đông để báo thù, không bao giờ bỏ cuộc."}
    },
    "乐不思蜀": {
        "s": "idiom", "era": "Tam Quốc – Tây Tấn (264 SCN)",
        "anc": "Vui quá đến nỗi không còn nhớ nước Thục.",
        "evo": "Nghĩa bóng: mải mê hưởng lạc ở nơi mới mà quên mất quê hương, trách nhiệm hay cội nguồn.",
        "dt": {"has": 1, "dyn": "Tây Tấn (264 SCN)", "src": "Tam Quốc Chí (《三国志·蜀书·后主传》)", "quote": "此间乐，不思蜀。", "vi": "Sau khi nước Thục mất, Lưu Thiện sống ở Lạc Dương dự tiệc cùng Tư Mã Chiêu. Khi được hỏi có nhớ nước Thục không, Lưu Thiện cười đáp: 'Ở đây vui lắm, chẳng nhớ Thục đâu!'"}
    },
    "对牛弹琴": {
        "s": "idiom", "era": "Đông Hán",
        "anc": "Gảy đàn cổ cầm cho con trâu nghe.",
        "evo": "Nghĩa bóng: giảng giải điều sâu sắc, tinh tế cho người không hiểu biết hoặc không đúng đối tượng — đàn gảy tai trâu.",
        "dt": {"has": 1, "dyn": "Đông Hán", "src": "Lý Hoặc Luận (《理惑论》)", "quote": "非牛不闻，不合其耳矣。", "vi": "Công Minh Nghi gảy khúc Thanh Giác tuyệt hay cho con trâu nghe, trâu vẫn cúi gặm cỏ làm ngơ; đến khi ông mô phỏng tiếng muỗi và nghé con kêu thì trâu lập tức vẫy tai ngước nhìn."}
    },
    "自相矛盾": {
        "s": "idiom", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Tự lấy giáo của mình đâm khiên của mình.",
        "evo": "Nghĩa bóng: lời nói hay hành động trước sau đá nhau, tự phủ nhận lẫn nhau.",
        "dt": {"has": 1, "dyn": "Chiến Quốc (TK III TCN)", "src": "Hàn Phi Tử (《韩非子·难一》)", "quote": "以子之矛陷子之盾，何如？其人弗能应也。", "vi": "Từ chuyện người nước Sở rao bán giáo bén vô địch lẫn khiên cứng vô địch; nay thành thành ngữ chuẩn chỉ mọi sự mâu thuẫn nội tại."}
    },
    "狐假虎威": {
        "s": "idiom", "era": "Chiến Quốc",
        "anc": "Cáo mượn oai hùm.",
        "evo": "Nghĩa bóng: dựa vào thế lực, quyền uy của kẻ mạnh để đi hù dọa, bắt nạt người khác.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Chiến Quốc Sách (《战国策·楚策一》)", "quote": "虎不知兽畏己而走也，以为畏狐也。", "vi": "Con cáo bị hổ bắt liền lừa hổ đi sau mình vào rừng. Muông thú thấy hổ đều khiếp đảm bỏ chạy, còn hổ ngờ nghệch tưởng chúng sợ cáo thật."}
    },
    "井底之蛙": {
        "s": "idiom", "era": "Chiến Quốc (TK IV TCN)",
        "anc": "Con ếch ngồi dưới đáy giếng.",
        "evo": "Nghĩa bóng: tầm nhìn hạn hẹp, kiến thức nông cạn nhưng lại tự mãn cho mình là nhất.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Trang Tử (《庄子·秋水》)", "quote": "井蛙不可以语于海者，拘于虚也。", "vi": "Ếch dưới giếng khoe khoang sự thoải mái trong lòng giếng hẹp với con rùa biển Đông. Nghe rùa kể về đại dương mênh mông vạn dặm, con ếch mới sững sờ nhận ra mình bé nhỏ nhường nào."}
    },
    "盲人摸象": {
        "s": "idiom", "era": "Nam Bắc Triều (dịch kinh Phật)",
        "anc": "Người mù sờ voi.",
        "evo": "Nghĩa bóng: nhìn nhận sự việc phiến diện theo một góc nhỏ rồi vội kết luận về toàn thể.",
        "dt": {"has": 1, "dyn": "Nam Bắc Triều", "src": "Kinh Đại Bát Niết Bàn (《大般涅槃经》)", "quote": "众盲各以手触象，言象如壁、如柱、如箕。", "vi": "Mấy người mù sờ con voi: người sờ chân bảo voi như cái cột, người sờ tai bảo như cái quạt, người sờ bụng bảo như bức tường — ai cũng giữ phần mình mà không thấy bức tranh toàn cảnh."}
    },
    "拔苗助长": {
        "s": "idiom", "era": "Chiến Quốc (TK IV TCN)",
        "anc": "Nhổ cây mạ lên cao để giúp lúa mau lớn.",
        "evo": "Nghĩa bóng: nóng vội, làm trái quy luật tự nhiên nên chẳng những không tiến nhanh mà còn hủy hoại kết quả.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Mạnh Tử (《孟子·公孙丑上》)", "quote": "助之长者，揠苗者也。", "vi": "Một nông phu nước Tống sốt ruột thấy mạ lớn chậm, liền ra đồng nhổ từng cây kéo cao lên rồi hớn hở khoe về nhà. Hôm sau con trai chạy ra xem thì cả ruộng lúa đã héo khô sạch."}
    },
    "程门立雪": {
        "s": "idiom", "era": "Bắc Tống (TK XI)",
        "anc": "Đứng giữa tuyết rơi ngoài cửa nhà thầy họ Trình.",
        "evo": "Nghĩa bóng: tấm lòng tôn sư trọng đạo sâu sắc, kiên nhẫn khiêm tốn cầu học.",
        "dt": {"has": 1, "dyn": "Bắc Tống", "src": "Tống Sử (《宋史·杨时传》)", "quote": "既觉，则门外雪深一尺矣。", "vi": "Hai học trò Dương Thời và Du Tộ đến hỏi học danh nho Trình Di đúng lúc thầy đang chợp mắt. Họ không nỡ đánh thức mà đứng nghiêm ngoài cửa chờ; khi thầy tỉnh dậy, tuyết đã ngập dày hơn một thước."}
    },
    "闻鸡起舞": {
        "s": "idiom", "era": "Đông Tấn (TK IV)",
        "anc": "Nghe tiếng gà gáy liền dậy múa kiếm luyện võ.",
        "evo": "Nghĩa bóng: siêng năng, ý chí phấn đấu rèn luyện không ngừng nghỉ từ sớm mai.",
        "dt": {"has": 1, "dyn": "Tây Tấn – Đông Tấn", "src": "Tấn Thư (《晋书·祖逖传》)", "quote": "中夜闻荒鸡鸣，蹴琨觉曰：‘此非恶声也。’因起舞。", "vi": "Tổ Địch và Lưu Côn cùng ôm chí lớn cứu nước. Nửa đêm nghe gà gáy, Tổ Địch đánh thức bạn dậy ra sân luyện kiếm bất kể giá rét, về sau cả hai đều trở thành danh tướng."}
    },
    "洛阳纸贵": {
        "s": "idiom", "era": "Tây Tấn (cuối TK III)",
        "anc": "Giấy ở kinh đô Lạc Dương bỗng tăng giá đắt đỏ.",
        "evo": "Nghĩa bóng: tác phẩm văn chương xuất sắc được công chúng tranh nhau chép, in và săn đón nồng nhiệt.",
        "dt": {"has": 1, "dyn": "Tây Tấn", "src": "Tấn Thư (《晋书·文苑·左思传》)", "quote": "豪贵之家竞相传写，洛阳为之纸贵。", "vi": "Tả Tư mất 10 năm viết tác phẩm 'Tam Đô Phú'. Bài phú hay đến nỗi giới quý tộc và học giả ở Lạc Dương tranh nhau chép tay truyền đọc, làm lượng giấy tiêu thụ tăng vọt đẩy giá giấy lên cao."}
    },
    "一字千金": {
        "s": "idiom", "era": "Cuối Chiến Quốc (~239 TCN)",
        "anc": "Một chữ trị giá nghìn vàng.",
        "evo": "Nghĩa bóng: lời văn cực kỳ tinh túy, giá trị hoặc vô cùng đắt giá.",
        "dt": {"has": 1, "dyn": "Cuối Chiến Quốc", "src": "Sử Ký (《史记·吕不韦列传》)", "quote": "布咸阳市门，悬千金其上，延诸侯游士宾客有能增损一字者予千金。", "vi": "Lã Bất Vi sau khi cho biên soạn 'Lữ Thị Xuân Thu' đã treo sách ở cổng chợ Hàm Dương cùng một nghìn lượng vàng, tuyên bố ai thêm hay bớt được dù chỉ một chữ xác đáng sẽ thưởng trọn số vàng đó."}
    },
    "悬壶济世": {
        "s": "idiom", "era": "Đông Hán",
        "anc": "Treo bầu hồ lô thuốc giúp đời cứu người.",
        "evo": "Nghĩa bóng: ngợi ca y đức và tài năng của thầy thuốc tận tụy cứu nhân độ thế.",
        "dt": {"has": 1, "dyn": "Đông Hán", "src": "Hậu Hán Thư (《后汉书·方术列传》)", "quote": "老翁卖药，悬一壶于肆头。", "vi": "Một đạo sĩ ẩn danh bán thuốc ngoài chợ thường treo bầu hồ lô trước sạp; chiều tối ông thu mình vào trong bầu nghỉ ngơi. Học trò Phí Trường Phòng học được y thuật từ ông, về sau biểu tượng 'huyền hồ' chỉ nghề y."}
    },
    "杏林": {
        "s": "classic_cmp", "era": "Tam Quốc (TK III)",
        "anc": "Rừng cây hạnh.",
        "evo": "Biểu tượng cao quý chỉ giới thầy thuốc lương y và nền y học cổ truyền.",
        "dt": {"has": 1, "dyn": "Tam Quốc", "src": "Thần Tiên Truyện (《神仙传》)", "quote": "重者种杏五株，轻者一株，数年计得十万余株。", "vi": "Danh y Đổng Phụng chữa bệnh không lấy tiền, chỉ nhờ người khỏi bệnh nặng trồng 5 cây hạnh, bệnh nhẹ trồng 1 cây quanh nhà. Vài năm sau mọc thành cả rừng hạnh ngát hương ('hạnh lâm xuân noãn')."}
    },
    "桃李": {
        "s": "classic_cmp", "era": "Tây Hán – Đường",
        "anc": "Cây đào và cây mận.",
        "evo": "Ẩn dụ kinh điển chỉ các thế hệ học trò do người thầy đào tạo trưởng thành ('đào lý mãn thiên hạ').",
        "dt": {"has": 1, "dyn": "Nhà Đường", "src": "Tư Trị Thông Giám (《资治通鉴》)", "quote": "天下桃李，悉在公门矣。", "vi": "Danh tướng Địch Nhân Kiệt tiến cử nhiều nhân tài cho nhà Đường; có người khen: 'Đào mận khắp thiên hạ đều do cửa nhà ngài mà ra!' Từ đó 'đào lý' chuyên chỉ học trò giỏi."}
    },
    "入木三分": {
        "s": "idiom", "era": "Đông Tấn (TK IV)",
        "anc": "Nét mực thấm sâu vào thớ gỗ ba phân.",
        "evo": "Nghĩa bóng: (1) nét chữ thư pháp cực kỳ có lực và thần thái; (2) lời bình luận, phân tích sâu sắc chạm tới bản chất vấn đề.",
        "dt": {"has": 1, "dyn": "Đông Tấn", "src": "Thư Đoạn (《书断》)", "quote": "工人削之，笔入木三分。", "vi": "Thư thánh Vương Hi Chi viết chữ trên tấm gỗ làm lễ tế; thợ khắc ván gọt lớp mặt thấy mực bút lông thấm sâu vào tận thớ gỗ ba phân, khiến hậu thế kinh ngạc trước bút lực siêu phàm."}
    },
    "青出于蓝": {
        "s": "idiom", "era": "Chiến Quốc (TK III TCN)",
        "anc": "Màu xanh chàm chiết từ cây lam nhưng xanh hơn cả cây lam.",
        "evo": "Nghĩa bóng: trò giỏi hơn thầy, thế hệ sau vượt trội thế hệ trước.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Tuân Tử (《荀子·劝学》)", "quote": "青，取之于蓝，而青于蓝。", "vi": "Tuân Tử dùng hình ảnh thuốc nhuộm màu xanh đậm chiết ra từ cây chàm nhạt hơn để khích lệ người học không ngừng tiến bộ vượt qua khuôn mẫu cũ."}
    },
    "名落孙山": {
        "s": "idiom", "era": "Bắc Tống",
        "anc": "Tên xếp sau cả người tên Tôn Sơn.",
        "evo": "Nghĩa bóng: thi rớt, không trúng tuyển.",
        "dt": {"has": 1, "dyn": "Bắc Tống", "src": "Quá Đình Lục (《过庭录》)", "quote": "解名尽处是孙山，贤郎更在孙山外。", "vi": "Sĩ tử Tôn Sơn đỗ cuối cùng trong bảng thi. Về quê, phụ huynh bạn cùng thi hỏi con mình có đỗ không; Tôn Sơn dí dỏm làm thơ đáp tên cậu ấy còn nằm ngoài cả Tôn Sơn — tức đã trượt."}
    },
    "老马识途": {
        "s": "idiom", "era": "Xuân Thu (TK VII TCN)",
        "anc": "Ngựa già quen thuộc đường về.",
        "evo": "Nghĩa bóng: người từng trải nhiều kinh nghiệm nắm rõ quy luật, biết cách dẫn dắt vượt qua khó khăn.",
        "dt": {"has": 1, "dyn": "Xuân Thu", "src": "Hàn Phi Tử (《韩非子·说林上》)", "quote": "老马之智可用也。乃放老马而随之，遂得道。", "vi": "Tề Hoàn Công đánh nước Cô Trúc về bị lạc đường giữa tuyết đông. Tể tướng Quản Trọng liền thả mấy con ngựa già đi trước, cả đoàn đi theo và thoát nạn về tới cố quốc."}
    },
    "一鸣惊人": {
        "s": "idiom", "era": "Chiến Quốc",
        "anc": "Cất tiếng hót một lần khiến mọi người kinh ngạc.",
        "evo": "Nghĩa bóng: bình thường kín tiếng ít thể hiện, nhưng khi ra tay làm một việc đã lập nên kỳ tích rực rỡ.",
        "dt": {"has": 1, "dyn": "Chiến Quốc", "src": "Sử Ký (《史记·滑稽列传》)", "quote": "此鸟不飞则已，一飞冲天；不鸣则已，一鸣惊人。", "vi": "Vua Sở Trang Vương 3 năm đầu không thiết triều. Khi quần thần lấy ẩn dụ con chim 3 năm không bay không hót ra nhắc, vua đáp: đã bay thì vút tận trời, đã hót thì khiến cả thiên hạ kinh ngạc — sau đó ông trở thành một trong Ngũ Bá Xuân Thu."}
    },
    "风流": {
        "s": "classic_cmp", "era": "Nhà Hán – Ngụy Tấn",
        "anc": "Gió thổi và nước chảy (di sản phong hóa của người xưa truyền lại).",
        "evo": "Thời Hán–Đường nghĩa chính là 'phong nhã, phóng khoáng, tài hoa xuất chúng' ('数风流人物'); về sau mở rộng thêm nghĩa tình ái lãng mạn/đào hoa.",
        "dt": {"has": 1, "dyn": "Ngụy Tấn – Nhà Tống", "src": "Thế Thuyết Tân Ngữ & Xích Bích Hoài Cổ", "quote": "大江东去，浪淘尽，千古风流人物。", "vi": "Trong thơ ca cổ điển (như Tô Thức), 'phong lưu' mang sắc thái rất cao đẹp: hào kiệt, tài hoa, phong độ vượt trội chứ không chỉ nghĩa đào hoa hiện đại."}
    },
    "知音": {
        "s": "classic_cmp", "era": "Xuân Thu (TK VI TCN)",
        "anc": "Người hiểu tiếng đàn.",
        "evo": "Mở rộng chỉ người bạn tâm giao, tri kỷ thấu hiểu sâu sắc lòng nhau dù không cần nhiều lời.",
        "dt": {"has": 1, "dyn": "Xuân Thu", "src": "Liệt Tử (《列子·汤问》)", "quote": "子期死，伯牙破琴绝弦，终身不复鼓琴。", "vi": "Cùng xuất xứ với 'Cao sơn lưu thủy': khi bạn nghe đàn Chung Tử Kỳ qua đời, Bá Nha bẻ đàn tuyệt huyền suốt đời không gảy nữa."}
    },
    "伯乐": {
        "s": "classic_cmp", "era": "Xuân Thu (TK VII TCN)",
        "anc": "Tên vị danh sư xem tướng ngựa tài giỏi thời Xuân Thu (Tôn Dương, tự Bá Lạc).",
        "evo": "Mở rộng chỉ người tinh mắt biết phát hiện, trân trọng và bồi dưỡng nhân tài tiềm ẩn.",
        "dt": {"has": 1, "dyn": "Xuân Thu → Nhà Đường", "src": "Chiến Quốc Sách & Mã Thuyết (Hàn Dũ)", "quote": "世有伯乐，然后有千里马。", "vi": "Hàn Dũ viết câu bất hủ 'Đời có Bá Lạc trước, sau mới có ngựa thiên lý' để nhấn mạnh vai trò của người phát hiện nhân tài."}
    },
}


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def translate_dynasty(text: str) -> str:
    for cn, vi in DYNASTY_VI_MAP:
        if cn in text:
            return vi
    return ""


def translate_book_ref(cn_book: str) -> tuple[str, str]:
    clean = cn_book.strip().split("·")[0].split("•")[0].strip()
    if clean in CLASSIC_BOOK_VI:
        return CLASSIC_BOOK_VI[clean]
    for k, val in CLASSIC_BOOK_VI.items():
        if k in cn_book:
            return val
    return (f"《{cn_book.strip()}》", "")


def translate_shuowen_struct(sw_text: str, rad_vi: str, char_vi: str) -> str:
    """Create a clear, honest Vietnamese explanation of a Shuowen Jiezi entry."""
    if not sw_text:
        return "Chữ hậu khởi xuất hiện sau thời Đông Hán (không thu lục trong Thuyết văn giải tự năm 100 SCN)."
    parts: list[str] = []
    # Main first sentence gloss
    s0 = re.split(r"[。；]", sw_text)[0].strip()
    m_xiang = re.search(r"象([^之]+之?形)", sw_text)
    m_cong_sheng = re.search(r"从([^，。；、]+?)(?:从[^，。；]+?)?([^\s，。；]+)聲", sw_text)
    m_cong_cong = re.search(r"从([^，。；、]+?)从([^，。；、]+)", sw_text)
    if m_xiang:
        parts.append(f"Hứa Thận giải thích là chữ tượng hình: phác họa dáng vẻ của sự vật ({m_xiang.group(1)})")
    elif m_cong_sheng:
        sem_p = m_cong_sheng.group(1).strip().replace("亦", "")
        pho_p = m_cong_sheng.group(2).strip().replace("省", "")
        if len(sem_p) <= 4 and len(pho_p) <= 4:
            parts.append(f"Chữ hình thanh theo Thuyết văn: lấy bộ nghĩa 「{sem_p}」 và phần gợi âm 「{pho_p}」")
    elif m_cong_cong:
        a, b = m_cong_cong.group(1).strip(), m_cong_cong.group(2).strip()
        if len(a) <= 3 and len(b) <= 3:
            parts.append(f"Chữ hội ý theo Thuyết văn: ghép ý nghĩa của 「{a}」 và 「{b}」")

    if s0 and char_vi:
        short_vi = char_vi.split(";")[0].strip()
        parts.append(f"nghĩa gốc liên hệ tới 「{short_vi}」" + (f" (thuộc bộ {rad_vi})" if rad_vi else ""))
    elif rad_vi:
        parts.append(f"thuộc bộ {rad_vi}")
    if "讀若" in sw_text or "读若" in sw_text:
        m_dr = re.search(r"[讀读]若([^。；，]+)", sw_text)
        if m_dr:
            parts.append(f"ghi chú cách đọc cổ tương cận 「{m_dr.group(1).strip()}」")
    if "一曰" in sw_text:
        parts.append("có thêm thuyết giải nghĩa mở rộng khác ('nhất viết')")

    if not parts:
        return f"Giải nghĩa gốc trong Thuyết văn giải tự (Đông Hán, 100 SCN): {char_vi or 'đang ghi nhận theo nguyên văn cổ'}."
    msg = "; ".join(parts)
    return msg[0].upper() + msg[1:] + "."


def translate_lucthu(ety: dict[str, Any] | None, char_vi: str, rad_vi: str, rad_char: str, hv: str) -> dict[str, str]:
    if not isinstance(ety, dict) or not ety.get("type"):
        return {
            "t": "Cấu tạo Hán tự truyền thống",
            "sem": rad_char,
            "phon": "",
            "vi": f"Thuộc bộ thủ 「{rad_char}」" + (f" ({rad_vi})" if rad_vi else "") + (f", âm Hán Việt {hv}" if hv else "") + ". Cần đối chiếu tự hình thời kỳ để nhận diện chi tiết.",
        }
    etype = str(ety.get("type", "")).strip()
    t_vi = ETYM_TYPE_VI.get(etype, "Lục thư cổ điển")
    sem = str(ety.get("semantic", "") or "").strip()
    phon = str(ety.get("phonetic", "") or "").strip()

    if etype == "pictophonetic":
        bits = []
        if sem:
            bits.append(f"phần biểu nghĩa 「{sem}」" + (f" ({rad_vi})" if sem == rad_char and rad_vi else ""))
        if phon:
            bits.append(f"phần biểu âm 「{phon}」")
        vi = "Chữ hình thanh kết hợp " + (" và ".join(bits) if bits else f"bộ 「{rad_char}」 cùng thành tố âm") + "."
    elif etype == "pictographic":
        vi = f"Chữ tượng hình vẽ mô phỏng dáng vẻ thực tế của sự vật" + (f" gắn với nghĩa 「{char_vi.split(';')[0].strip()}」" if char_vi else "") + "."
    elif etype == "ideographic":
        vi = f"Chữ chỉ sự / hội ý: kết hợp các nét ký hiệu hoặc bộ phận biểu nghĩa (bộ 「{rad_char}」" + (f": {rad_vi}" if rad_vi else "") + ") để gợi lên khái niệm."
    else:
        vi = f"Thuộc phép {t_vi}, bộ 「{rad_char}」" + (f" ({rad_vi})" if rad_vi else "") + "."
    return {"t": t_vi, "sem": sem, "phon": phon, "vi": vi}


def extract_word_classical_cites(raw_text: str) -> list[str]:
    if not raw_text:
        return []
    found = []
    seen = set()
    for m in re.finditer(r"([^。\n；]{4,60}--[^。\n；]{2,40}《[^》]{1,30}》)", raw_text):
        c = re.sub(r"\s+", " ", m.group(1)).strip()
        if c and c not in seen:
            seen.add(c)
            found.append(c)
            if len(found) >= 2:
                break
    if not found:
        for m in BOOK_REF_RE.finditer(raw_text):
            bk = m.group(1).strip()
            if bk and bk not in seen:
                seen.add(bk)
                found.append(f"《{bk}》")
                if len(found) >= 2:
                    break
    return found


def clean_cn_quote(q: str, max_len: int = 120) -> str:
    s = re.sub(r"\s+", " ", str(q or "")).strip()
    if s in ("无", "暂无", "None", "null"):
        return ""
    # Fix missing opening quotes occasionally seen in xinhua_idiom
    if len(s) > max_len:
        s = s[: max_len - 1].rstrip("，、；") + "…"
    return s


def parse_cvdict_vi(cvdict_path: Path) -> dict[str, dict[str, Any]]:
    """Parse CVDICT.u8 -> simplified -> {tr, py, vi}."""
    out: dict[str, dict[str, Any]] = {}
    if not cvdict_path.exists():
        return out
    tone_map = {
        "a": "aāáǎàa", "e": "eēéěèe", "i": "iīíǐìi",
        "o": "oōóǒòo", "u": "uūúǔùu", "ü": "üǖǘǚǜü",
        "A": "AĀÁǍÀA", "E": "EĒÉĚÈE", "I": "IĪÍǏÌI",
        "O": "OŌÓǑÒO", "U": "UŪÚǓÙU", "Ü": "ÜǕǗǙǛÜ",
    }

    def num_to_py(raw_py: str) -> str:
        toks = []
        for s in raw_py.split():
            s2 = s.replace("u:", "ü").replace("U:", "Ü").replace("v", "ü")
            m = re.match(r"^([A-Za-züÜ]+)([1-5])$", s2)
            if not m:
                toks.append(s2.lower())
                continue
            base, t = m.group(1), int(m.group(2))
            if t == 5:
                toks.append(base.lower())
                continue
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
            if idx >= 0 and base[idx] in tone_map:
                base = base[:idx] + tone_map[base[idx]][t] + base[idx + 1 :]
            toks.append(base.lower())
        return " ".join(toks)

    line_re = re.compile(r"^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+/(.+)/$")
    with cvdict_path.open("r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if not line or line.startswith("#"):
                continue
            m = line_re.match(line.strip())
            if not m:
                continue
            tr, simp, raw_py, gloss = m.groups()
            if simp in out:
                continue
            # Keep only concise Vietnamese meanings
            vi_parts = [g.strip() for g in gloss.split("/") if g.strip() and not g.strip().startswith("CL:")]
            vi_clean = "; ".join(vi_parts[:4])
            if not vi_clean:
                continue
            out[simp] = {
                "tr": tr,
                "py": num_to_py(raw_py),
                "vi": vi_clean[:220],
            }
    return out


def convert_str(s: str, cmap: dict[str, str]) -> str:
    return "".join(cmap.get(ch, ch) for ch in s)


def compute_hv_phrase(word: str, char_hv: dict[str, str]) -> str:
    vals = []
    for ch in word:
        if HANZI_RE.match(ch):
            hv = (char_hv.get(ch) or "").strip()
            if hv:
                vals.append(hv.split("/")[0].strip().upper())
    return " ".join(vals) if vals else "TỪ VỰNG"


def main() -> int:
    t0 = time.time()
    print("=== HanCidian v8.3.0 Etymology, Script Evolution & 78,633-Word Builder ===")

    # 1. Load READ-ONLY existing repo dictionaries
    radicals_obj = load_json(DICT_DIR / "radicals.json")
    rad_list = radicals_obj.get("radicals", [])
    rad_chars = radicals_obj.get("chars", {})
    rad_vi_map: dict[str, str] = {}
    rad_hv_map: dict[str, str] = {}
    for r in rad_list:
        rc = r.get("r", "")
        if rc:
            rad_vi_map[rc] = r.get("vi", "")
            rad_hv_map[rc] = r.get("hv", "")

    s2t_obj = load_json(DICT_DIR / "s2t_map.json")
    s2t_chars: dict[str, str] = s2t_obj.get("s2t_chars", {})
    t2s_chars: dict[str, str] = s2t_obj.get("t2s_chars", {})

    base_entries: dict[str, dict[str, Any]] = {}
    for i in range(32):
        shard_obj = load_json(DICT_DIR / "shards" / f"{i:02x}.json")
        for k, v in shard_obj.items():
            if k not in base_entries:
                base_entries[k] = v

    curated_rich = load_json(DICT_DIR / "curated_rich.json")
    poly_entries = load_json(V8_DIR / "polysemy_deep.json").get("entries", {})
    idiom_entries = load_json(V8_DIR / "idioms_dict.json").get("entries", {})
    colloq_obj = load_json(V8_DIR / "colloquial_2027.json")
    colloq_curated = colloq_obj.get("curated", {})
    colloq_mined = colloq_obj.get("mined_colloquial", {})

    existing_keys: set[str] = set()
    existing_keys.update(base_entries.keys())
    existing_keys.update(curated_rich.keys())
    existing_keys.update(idiom_entries.keys())
    existing_keys.update(colloq_curated.keys())
    existing_keys.update(colloq_mined.keys())
    existing_keys.update(poly_entries.keys())
    print(f"[1/7] Existing union words: {len(existing_keys)} (target after +300: {TARGET_TOTAL_WORDS})")
    if len(existing_keys) + TARGET_SUPPLEMENT_COUNT != TARGET_TOTAL_WORDS:
        print(f"ERROR: existing ({len(existing_keys)}) + {TARGET_SUPPLEMENT_COUNT} != {TARGET_TOTAL_WORDS}", file=sys.stderr)
        return 2

    # Build character Hán-Việt & Vietnamese gloss lookups from existing repo data
    char_hv: dict[str, str] = {}
    char_vi: dict[str, str] = {}
    char_py: dict[str, str] = {}
    char_rad: dict[str, str] = {}
    char_decomp: dict[str, str] = {}

    for ch, meta in rad_chars.items():
        if meta.get("hv"):
            char_hv[ch] = meta["hv"].strip().upper()
        if meta.get("vi"):
            char_vi[ch] = meta["vi"].strip()
        if meta.get("rad"):
            char_rad[ch] = meta["rad"].strip()
        if meta.get("decomp"):
            char_decomp[ch] = meta["decomp"].strip()

    for w, obj in base_entries.items():
        if len(w) == 1 and HANZI_RE.match(w):
            if obj.get("hv") and w not in char_hv:
                char_hv[w] = str(obj["hv"]).strip().upper()
            if obj.get("py") and w not in char_py:
                char_py[w] = str(obj["py"]).strip()
            if obj.get("rad") and w not in char_rad:
                char_rad[w] = str(obj["rad"]).strip()
            if obj.get("vi"):
                char_vi[w] = str(obj["vi"]).strip()

    # 2. Load downloaded open linguistic corpora & authentic font coverages
    print("[2/7] Loading Shuowen, MakeMeAHanzi, Xinhua (idiom/word/ci), CVDICT & font cmaps...")
    shuowen: dict[str, dict[str, Any]] = load_json(RAW_DIR / "shuowen.json")
    yigezi_meta = load_json(CACHE_DIR / "yigezi_meta.json")
    fetch_meta = load_json(CACHE_DIR / "fetch_meta.json")

    has_orac_font = set(yigezi_meta.get("has_orac", ""))
    has_seal_font = set(yigezi_meta.get("has_seal", ""))
    svg_bronze_set = set(fetch_meta.get("svg_chars_bronze", []))
    svg_oracle_set = set(fetch_meta.get("svg_chars_oracle", []))
    svg_clerical_set = set(fetch_meta.get("svg_chars_clerical", []))

    cler_cps = parse_ttf_cmap_codepoints(FONTS_DIR / "Clerical-Reisho.ttf")
    kai_cps = parse_ttf_cmap_codepoints(FONTS_DIR / "WenKai-Regular.ttf")
    has_cler_font = {chr(cp) for cp in cler_cps}
    has_kai_font = {chr(cp) for cp in kai_cps}
    print(
        f"  Authentic script coverage: orac_font={len(has_orac_font)}, orac_svg={len(svg_oracle_set)}, "
        f"bronze_svg={len(svg_bronze_set)}, seal_font={len(has_seal_font)}, "
        f"cler_font={len(has_cler_font)}, cler_svg={len(svg_clerical_set)}, kai_font={len(has_kai_font)}"
    )

    # MakeMeAHanzi
    mmh: dict[str, dict[str, Any]] = {}
    with (RAW_DIR / "makemeahanzi.txt").open("r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                ch = obj.get("character", "")
                if ch:
                    mmh[ch] = obj
            except Exception:
                pass

    # Xinhua corpora (indexed by simplified AND traditional if possible)
    xinhua_idiom_list = load_json(RAW_DIR / "xinhua_idiom.json")
    xinhua_idioms: dict[str, dict[str, Any]] = {}
    for row in xinhua_idiom_list:
        wd = str(row.get("word", "")).strip()
        if wd:
            xinhua_idioms[wd] = row
            swd = convert_str(wd, t2s_chars)
            if swd not in xinhua_idioms:
                xinhua_idioms[swd] = row

    xinhua_word_list = load_json(RAW_DIR / "xinhua_word.json")
    xinhua_words: dict[str, dict[str, Any]] = {}
    for row in xinhua_word_list:
        wd = str(row.get("word", "")).strip()
        if wd:
            xinhua_words[wd] = row
            ow = str(row.get("oldword", "")).strip()
            if ow and ow != wd and ow not in xinhua_words:
                xinhua_words[ow] = row

    xinhua_ci_list = load_json(RAW_DIR / "xinhua_ci.json")
    xinhua_ci: dict[str, str] = {}
    for row in xinhua_ci_list:
        cw = str(row.get("ci", "")).strip()
        ex = str(row.get("explanation", "")).strip()
        if cw and ex:
            xinhua_ci[cw] = ex
            scw = convert_str(cw, t2s_chars)
            if scw not in xinhua_ci:
                xinhua_ci[scw] = ex

    cvdict = parse_cvdict_vi(RAW_DIR / "CVDICT.u8")
    print(
        f"  Loaded: shuowen={len(shuowen)}, mmh={len(mmh)}, xinhua_idioms={len(xinhua_idioms)}, "
        f"xinhua_words={len(xinhua_words)}, xinhua_ci={len(xinhua_ci)}, cvdict={len(cvdict)}"
    )

    # 3. Build EXACT 300-entry heritage_supplement_300.json (0 overlap with existing_78333)
    print(f"[3/7] Building data/dict_v8/heritage_supplement_300.json (exact {TARGET_SUPPLEMENT_COUNT} new verified entries)...")
    supp_entries: dict[str, dict[str, Any]] = {}

    # Pass A: Classical idioms with verified derivation in xinhua_idiom + Vietnamese meaning in CVDICT
    candidates_idiom: list[tuple[int, str, dict[str, Any], dict[str, Any]]] = []
    for wd, xrow in xinhua_idioms.items():
        if wd in existing_keys or len(wd) < 3 or len(wd) > 8:
            continue
        if not all(HANZI_RE.match(c) for c in wd):
            continue
        cv = cvdict.get(wd)
        if not cv or not cv.get("vi"):
            continue
        deriv = str(xrow.get("derivation") or "").strip()
        if not deriv or deriv == "无":
            continue
        score = 0
        if "《" in deriv:
            score += 50
        for kw in ("史记", "论语", "战国策", "诗经", "左传", "庄子", "孟子", "汉书", "三国志", "世说新语", "礼记", "楚辞", "韩非子", "吕氏春秋", "淮南子"):
            if kw in deriv:
                score += 40
        if len(wd) == 4:
            score += 30
        if xrow.get("example") and xrow.get("example") != "无":
            score += 10
        candidates_idiom.append((-score, wd, xrow, cv))

    candidates_idiom.sort(key=lambda x: (x[0], x[1]))
    for _sc, wd, xrow, cv in candidates_idiom:
        if len(supp_entries) >= TARGET_SUPPLEMENT_COUNT:
            break
        if wd in supp_entries or wd in existing_keys:
            continue
        # Double-check all characters are common valid CJK
        tr = cv.get("tr") or convert_str(wd, s2t_chars)
        py = cv.get("py") or str(xrow.get("pinyin") or "").strip()
        hv = compute_hv_phrase(wd, char_hv)
        vi = cv["vi"]
        first_ch = wd[0]
        rad = char_rad.get(first_ch, "") or (rad_chars.get(first_ch, {}) or {}).get("rad", "")
        deriv = clean_cn_quote(str(xrow.get("derivation") or ""), 140)
        ex_cn = clean_cn_quote(str(xrow.get("example") or "").split("★")[0].replace("～", wd), 90)
        examples = []
        if ex_cn and wd in ex_cn:
            examples.append({"cn": ex_cn, "py": "", "vi": f"Ngữ cảnh kinh điển dùng thành ngữ {wd} ({vi.split(';')[0].strip()})."})
        supp_entries[wd] = {
            "w": wd,
            "tr": tr,
            "py": py,
            "pys": [py] if py else [],
            "hv": hv,
            "rad": rad,
            "hsk": "",
            "tocfl": "",
            "vi": vi,
            "cat": "lich_su",
            "tone": "neutral",
            "origin_hint": deriv[:80] if deriv else "",
            "pos_defs": [
                {
                    "pos": "Thành ngữ (成语)",
                    "items": [{"vi": vi.split(";")[0].strip(), "cn_gloss": clean_cn_quote(xrow.get("explanation", ""), 120), "examples": examples}],
                }
            ],
            "mw": [],
            "syn": [],
            "cmp": [],
            "source_tag": "heritage_supplement_v83",
        }

    # Pass B: Fill remainder (if < 300) from CVDICT words present in xinhua_ci with classical book references
    if len(supp_entries) < TARGET_SUPPLEMENT_COUNT:
        candidates_ci: list[tuple[int, str, dict[str, Any], str]] = []
        for wd, cv in cvdict.items():
            if wd in existing_keys or wd in supp_entries:
                continue
            if len(wd) < 2 or len(wd) > 4:
                continue
            if not all(HANZI_RE.match(c) for c in wd):
                continue
            ci_ex = xinhua_ci.get(wd, "")
            if not ci_ex:
                continue
            score = 0
            if "《" in ci_ex:
                score += 60
            if len(wd) == 2:
                score += 25
            elif len(wd) == 4:
                score += 20
            if len(cv["vi"]) >= 6:
                score += 10
            if score >= 30:
                candidates_ci.append((-score, wd, cv, ci_ex))
        candidates_ci.sort(key=lambda x: (x[0], x[1]))
        for _sc, wd, cv, ci_ex in candidates_ci:
            if len(supp_entries) >= TARGET_SUPPLEMENT_COUNT:
                break
            if wd in supp_entries or wd in existing_keys:
                continue
            tr = cv.get("tr") or convert_str(wd, s2t_chars)
            py = cv.get("py") or ""
            hv = compute_hv_phrase(wd, char_hv)
            vi = cv["vi"]
            rad = char_rad.get(wd[0], "")
            supp_entries[wd] = {
                "w": wd,
                "tr": tr,
                "py": py,
                "pys": [py] if py else [],
                "hv": hv,
                "rad": rad,
                "hsk": "",
                "tocfl": "",
                "vi": vi,
                "cat": "lich_su",
                "pos_defs": [
                    {
                        "pos": "Từ cổ – văn hóa",
                        "items": [{"vi": vi.split(";")[0].strip(), "cn_gloss": clean_cn_quote(ci_ex, 120), "examples": []}],
                    }
                ],
                "mw": [],
                "syn": [],
                "cmp": [],
                "source_tag": "heritage_supplement_v83",
            }

    if len(supp_entries) != TARGET_SUPPLEMENT_COUNT:
        print(f"ERROR: Could only assemble {len(supp_entries)} supplement entries (need {TARGET_SUPPLEMENT_COUNT})", file=sys.stderr)
        return 3

    supp_out = {
        "meta": {
            "version": "8.3.0",
            "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "count": len(supp_entries),
            "base_union_count": len(existing_keys),
            "total_catalog_words": len(existing_keys) + len(supp_entries),
            "sources": ["pwxcoo/chinese-xinhua (MIT)", "ph0ngp/CVDICT (CC BY-SA 4.0)"],
        },
        "entries": supp_entries,
    }
    (V8_DIR / "heritage_supplement_300.json").write_text(
        json.dumps(supp_out, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Full unified 78,633-word set!
    all_words = sorted(existing_keys | set(supp_entries.keys()))
    assert len(all_words) == TARGET_TOTAL_WORDS, f"Expected {TARGET_TOTAL_WORDS}, got {len(all_words)}"
    print(f"  Verified union count: {len(all_words)} (0 overlap with base 78,333).")

    # Helper to gather complete modern Vietnamese meanings for any word
    def get_full_word_meta(w: str) -> dict[str, Any]:
        b = base_entries.get(w) or curated_rich.get(w) or supp_entries.get(w)
        idm = idiom_entries.get(w)
        col = colloq_curated.get(w) or colloq_mined.get(w)
        pol = poly_entries.get(w)
        tr = ""
        py = ""
        hv = ""
        meanings: list[str] = []
        pos_names: list[str] = []
        seen_m: set[str] = set()

        def add_m(txt: Any) -> None:
            t = re.sub(r"\s+", " ", str(txt or "")).strip()
            if not t:
                return
            for part in re.split(r"[;｜|]", t):
                p = part.strip()
                if p and p.lower() not in seen_m:
                    seen_m.add(p.lower())
                    meanings.append(p)

        for src in (curated_rich.get(w), b, idm, col):
            if not src:
                continue
            if not tr and src.get("tr"):
                tr = str(src["tr"]).strip()
            if not py and src.get("py"):
                py = str(src["py"]).strip()
            if not hv and src.get("hv"):
                hv = str(src["hv"]).strip()
            add_m(src.get("vi"))
            if src.get("literal_vi"):
                add_m(f"Nghĩa đen: {src['literal_vi']}")
            if src.get("fig_vi"):
                add_m(f"Nghĩa bóng: {src['fig_vi']}")
            for pd in src.get("pos_defs") or []:
                pn = str(pd.get("pos") or "").strip()
                if pn and pn not in pos_names:
                    pos_names.append(pn)
                for it in pd.get("items") or []:
                    add_m(it.get("vi"))

        if pol:
            for s in pol.get("senses") or []:
                pn = str(s.get("pos") or "").strip()
                if pn and pn not in pos_names:
                    pos_names.append(pn)
                add_m(s.get("vi"))

        if not tr:
            tr = convert_str(w, s2t_chars)
        if not hv:
            hv = compute_hv_phrase(w, char_hv)

        return {
            "w": w,
            "tr": tr,
            "py": py,
            "hv": hv,
            "pos_names": pos_names[:5],
            "mod_vi": "; ".join(meanings[:14]) if meanings else (hv or w),
            "is_idiom": bool(idm) or (w in supp_entries and "Thành ngữ" in (supp_entries[w]["pos_defs"][0]["pos"])),
            "is_colloq": bool(col),
            "origin_hint": str((idm or {}).get("origin_hint") or (supp_entries.get(w) or {}).get("origin_hint") or "").strip(),
            "col_year": str((col or {}).get("era") or (col or {}).get("cat") or "").strip(),
            "hsk": str((b or {}).get("hsk") or "").strip(),
        }

    # 4. Collect 100% unique Hanzi chars across ALL 78,633 words (Simplified + Traditional)
    print("[4/7] Building 16 shards of character history (data/dict_v8/char_history/00..0f.json)...")
    unique_chars: set[str] = set()
    for w in all_words:
        for ch in w:
            if HANZI_RE.match(ch):
                unique_chars.add(ch)
                tr_c = s2t_chars.get(ch)
                if tr_c and HANZI_RE.match(tr_c):
                    unique_chars.add(tr_c)

    char_shards: dict[str, dict[str, Any]] = {f"{i:02x}": {} for i in range(16)}
    char_stats = Counter()
    char_summary_cache: dict[str, tuple[str, str, str]] = {}  # ch -> (hv, short_anc_vi, short_era)

    for ch in sorted(unique_chars):
        sim_c = t2s_chars.get(ch, ch) if ch in t2s_chars else ch
        tr_c = s2t_chars.get(ch, ch) if ch in s2t_chars else ch
        # Prefer lookup order: ch -> tr_c -> sim_c
        sw_key = ch if ch in shuowen else (tr_c if tr_c in shuowen else (sim_c if sim_c in shuowen else ""))
        sw_row = shuowen.get(sw_key) if sw_key else None
        mmh_row = mmh.get(ch) or mmh.get(sim_c) or mmh.get(tr_c)
        xw_row = xinhua_words.get(ch) or xinhua_words.get(sim_c) or xinhua_words.get(tr_c)

        hv = char_hv.get(ch) or char_hv.get(sim_c) or char_hv.get(tr_c) or ""
        py = char_py.get(ch) or char_py.get(sim_c) or char_py.get(tr_c) or (sw_row.get("p", "") if sw_row else "") or (xw_row.get("pinyin", "") if xw_row else "")
        rad = char_rad.get(ch) or char_rad.get(sim_c) or (mmh_row.get("radical", "") if mmh_row else "") or (sw_row.get("r", "") if sw_row else "") or (xw_row.get("radicals", "") if xw_row else "")
        rad_vi = rad_vi_map.get(rad, "") or rad_hv_map.get(rad, "")
        decomp = char_decomp.get(ch) or char_decomp.get(sim_c) or (mmh_row.get("decomposition", "") if mmh_row else "")
        c_vi = char_vi.get(ch) or char_vi.get(sim_c) or char_vi.get(tr_c) or (cvdict.get(sim_c, {}) or {}).get("vi", "") or (cvdict.get(ch, {}) or {}).get("vi", "")

        # Authentic 6-era script availability
        orac_ch = tr_c if tr_c in has_orac_font else (ch if ch in has_orac_font else (sim_c if sim_c in has_orac_font else ""))
        orac_svg_ch = tr_c if tr_c in svg_oracle_set else (ch if ch in svg_oracle_set else (sim_c if sim_c in svg_oracle_set else ""))
        bronze_ch = tr_c if tr_c in svg_bronze_set else (ch if ch in svg_bronze_set else (sim_c if sim_c in svg_bronze_set else ""))
        seal_ch = tr_c if tr_c in has_seal_font else (ch if ch in has_seal_font else (sim_c if sim_c in has_seal_font else ""))
        cler_ch = tr_c if tr_c in has_cler_font else (ch if ch in has_cler_font else (sim_c if sim_c in has_cler_font else ""))
        cler_svg_ch = tr_c if tr_c in svg_clerical_set else (ch if ch in svg_clerical_set else (sim_c if sim_c in svg_clerical_set else ""))
        kai_ch = tr_c if tr_c in has_kai_font else (ch if ch in has_kai_font else (sim_c if sim_c in has_kai_font else ""))

        mask = 0
        if orac_ch:
            mask |= 1
            char_stats["orac_font"] += 1
        if orac_svg_ch:
            mask |= 2
            char_stats["orac_svg"] += 1
        if bronze_ch:
            mask |= 4
            char_stats["bronze_svg"] += 1
        if seal_ch:
            mask |= 8
            char_stats["seal_font"] += 1
        if cler_ch:
            mask |= 16
            char_stats["cler_font"] += 1
        if cler_svg_ch:
            mask |= 32
            char_stats["cler_svg"] += 1
        if kai_ch:
            mask |= 64
            char_stats["kai_font"] += 1

        if tr_c and sim_c and tr_c != sim_c:
            simp_note = f"Giản thể chuẩn 「{sim_c}」 (1956–1964) rút gọn từ Phồn thể 「{tr_c}」 để thuận tiện viết và học."
        else:
            simp_note = f"Kế thừa nguyên vẹn tự hình Chính khải truyền thống 「{ch}」."

        sw_cn = str(sw_row.get("e", "")).strip() if sw_row else ""
        if sw_row:
            char_stats["shuowen"] += 1
        sw_obj = {
            "cn": sw_cn[:260],
            "vi": translate_shuowen_struct(sw_cn, rad_vi, c_vi),
            "r": str(sw_row.get("r", "")).strip() if sw_row else "",
            "v": str(sw_row.get("v", "")).strip() if sw_row else "",
        }
        ph_obj = {
            "oc": str(sw_row.get("oc", "")).strip() if sw_row else "",
            "mc": str(sw_row.get("mc", "")).strip() if sw_row else "",
            "fq": str(sw_row.get("f", "")).strip() if sw_row else "",
        }
        ls_obj = translate_lucthu((mmh_row or {}).get("etymology"), c_vi, rad_vi, rad, hv)

        raw_more = ((xw_row or {}).get("more") or "") + "\n" + ((xw_row or {}).get("explanation") or "")
        cites = extract_word_classical_cites(raw_more)
        short_vi = (c_vi.split(";")[0].strip()[:60] if c_vi else (hv or ch))

        if orac_ch or orac_svg_ch:
            first_era = "Nhà Thương (Giáp cốt văn)"
        elif bronze_ch:
            first_era = "Nhà Chu (Kim văn)"
        elif sw_row or seal_ch:
            first_era = "Nhà Tần – Hán (Tiểu triện / Thuyết văn)"
        else:
            first_era = "Hậu khởi (Đường – Tống – Hiện đại)"

        anc_vi = f"Nghĩa gốc cổ xưa gắn với 「{short_vi}」" + (f" ({ls_obj['t'].split('(')[0].strip()})" if ls_obj.get("t") else "") + ("." if not cites else f", ghi nhận trong tư liệu cổ {cites[0]}.")
        evo_vi = (
            f"Xuất hiện lần đầu trên hệ tư liệu {first_era}; "
            + ("biến đổi dáng nét qua Triện – Lệ – Khải sang dạng chuẩn hiện đại. " if (orac_ch or bronze_ch or seal_ch) else "ổn định ở dạng Chính khải và lưu hành trong văn bản Trung–Việt. ")
            + (f"Từ nghĩa gốc 「{short_vi}」 mở rộng thành nhiều nét nghĩa và tham gia cấu tạo từ ghép hiện đại." if c_vi else "")
        ).strip()

        char_shards[shard16(ch)][ch] = {
            "tr": tr_c,
            "sim": sim_c,
            "py": py,
            "hv": hv,
            "rad": rad,
            "rad_vi": rad_vi,
            "decomp": decomp,
            "ls": ls_obj,
            "sw": sw_obj,
            "ph": ph_obj,
            "eras": {
                "mask": mask,
                "orac": orac_ch or orac_svg_ch,
                "bronze": bronze_ch,
                "seal": seal_ch,
                "cler": cler_ch or cler_svg_ch,
                "kai": kai_ch or tr_c or ch,
                "mod": sim_c or ch,
                "simp_note": simp_note,
            },
            "sem": {
                "anc": anc_vi,
                "evo": evo_vi,
                "mod": c_vi[:260] if c_vi else (hv or ch),
                "cites": cites,
            },
        }
        char_summary_cache[ch] = (hv, short_vi, first_era)

    CHAR_OUT_DIR.mkdir(parents=True, exist_ok=True)
    char_total_bytes = 0
    for hex16, obj in char_shards.items():
        p = CHAR_OUT_DIR / f"{hex16}.json"
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        p.write_text(raw, encoding="utf-8")
        char_total_bytes += len(raw.encode("utf-8"))
    print(f"  Written 16 char_history shards: {len(unique_chars)} chars, {char_total_bytes/1024/1024:.2f} MB total")

    # 5. Build 32 shards covering 100% of 78,633 words (data/dict_v8/word_history/00..1f.json)
    print("[5/7] Building 32 shards of word history (data/dict_v8/word_history/00..1f.json) for ALL 78,633 words...")
    word_shards: dict[str, dict[str, Any]] = {f"{i:02x}": {} for i in range(32)}
    word_stats = Counter()

    def build_component_breakdown(w: str) -> str:
        seen = []
        for ch in w:
            if HANZI_RE.match(ch) and ch not in [x[0] for x in seen]:
                hv, svi, _era = char_summary_cache.get(ch, ("", "", ""))
                if not svi:
                    hv2, svi2, _e2 = char_summary_cache.get(s2t_chars.get(ch, ch), ("", "", ""))
                    hv, svi = hv or hv2, svi or svi2
                seen.append((ch, hv, svi))
                if len(seen) >= 5:
                    break
        parts = []
        for ch, hv, svi in seen:
            label = f"「{ch}」" + (f" ({hv}: {svi[:28]})" if hv and svi else f" ({hv or svi[:28]})" if (hv or svi) else "")
            parts.append(label)
        return " + ".join(parts)

    for w in all_words:
        wm = get_full_word_meta(w)
        mod_vi = wm["mod_vi"]
        cur = CURATED_WORD_HISTORY.get(w)
        h_chars = [c for c in w if HANZI_RE.match(c)]

        if cur:
            entry = {
                "s": cur["s"],
                "era": cur["era"],
                "anc": cur["anc"],
                "evo": cur["evo"],
                "mod": mod_vi,
                "dt": cur["dt"],
            }
            word_stats["curated"] += 1
            word_stats["has_allusion"] += 1
        elif len(h_chars) == 1 and len(w) == 1:
            ch = h_chars[0]
            tr_c = s2t_chars.get(ch, ch)
            cobj = char_shards[shard16(ch)].get(ch) or char_shards[shard16(tr_c)].get(tr_c) or {}
            csem = cobj.get("sem") or {}
            sw = cobj.get("sw") or {}
            cites = csem.get("cites") or []
            _hv, _svi, first_era = char_summary_cache.get(ch, ("", mod_vi[:30], "Cổ – Trung đại"))
            has_dt = 1 if (sw.get("cn") or cites) else 0
            if cites:
                bk_m = BOOK_REF_RE.search(cites[0])
                bk_vi, bk_dyn = translate_book_ref(bk_m.group(1)) if bk_m else (cites[0], "Cổ đại")
                dt_obj = {
                    "has": 1,
                    "dyn": bk_dyn or first_era,
                    "src": bk_vi,
                    "quote": clean_cn_quote(cites[0], 110),
                    "vi": f"Xuất hiện trong thư tịch cổ {bk_vi}. Nghĩa gốc thời cổ được ghi nhận trực tiếp theo văn hiến gốc.",
                }
            elif sw.get("cn"):
                dt_obj = {
                    "has": 1,
                    "dyn": "Đông Hán (100 SCN)",
                    "src": "Thuyết Văn Giải Tự (《说文解字》)",
                    "quote": clean_cn_quote(sw["cn"], 110),
                    "vi": sw["vi"],
                }
            else:
                dt_obj = {
                    "has": 0,
                    "vi": "Chữ đơn hậu khởi hoặc chuyên dụng — không gắn điển tích cổ riêng; tham khảo cấu tạo bộ thủ và diễn biến tự hình bên trên.",
                }
            entry = {
                "s": "char",
                "era": first_era,
                "anc": csem.get("anc") or f"Nghĩa gốc chữ 「{ch}」 liên hệ tới 「{mod_vi.split(';')[0][:50]}」.",
                "evo": csem.get("evo") or f"Phát triển từ tự hình gốc qua các thời kỳ sang hệ nghĩa hiện đại của 「{ch}」.",
                "mod": mod_vi,
                "dt": dt_obj,
            }
            word_stats["single_char"] += 1
            if has_dt:
                word_stats["has_allusion"] += 1
        elif wm["is_idiom"] or w in xinhua_idioms:
            xr = xinhua_idioms.get(w) or xinhua_idioms.get(wm["tr"]) or {}
            deriv = clean_cn_quote(xr.get("derivation", ""), 140)
            if not deriv and wm["origin_hint"]:
                deriv = clean_cn_quote(wm["origin_hint"], 140)
            bk_m = BOOK_REF_RE.search(deriv)
            dyn = translate_dynasty(deriv)
            if bk_m:
                bk_vi, bk_dyn = translate_book_ref(bk_m.group(1))
                dyn = dyn or bk_dyn or "Cổ đại"
                src_label = bk_vi
            else:
                src_label = "Thư tịch cổ & thành ngữ lưu truyền"
                dyn = dyn or "Cổ – Trung đại"

            comp_str = build_component_breakdown(w)
            short_m = mod_vi.split(";")[0].strip()
            has_dt = 1 if deriv else 0
            if deriv:
                dt_obj = {
                    "has": 1,
                    "dyn": dyn,
                    "src": src_label,
                    "quote": deriv,
                    "vi": f"Thành ngữ có xuất xứ từ {src_label} ({dyn}), dùng để diễn đạt ý 「{short_m}」.",
                }
            else:
                dt_obj = {
                    "has": 0,
                    "vi": "Thành ngữ / cụm cố định dân gian — chưa ghi nhận điển cố văn bản riêng trong kho Thư tịch cổ đối chiếu.",
                }
            entry = {
                "s": "idiom",
                "era": dyn if deriv else "Cổ – Trung đại (thành ngữ dân gian)",
                "anc": f"Ghép từ các chữ cổ: {comp_str}." if comp_str else f"Cụm thành ngữ cố định mang nghĩa đen gốc 「{short_m}」.",
                "evo": f"Từ ngữ cảnh cố định trong văn cổ/dân gian ({src_label if deriv else 'khẩu ngữ truyền thống'}), được cô đọng thành cấu trúc thành ngữ dùng theo nghĩa bóng/khái quát ngày nay.",
                "mod": mod_vi,
                "dt": dt_obj,
            }
            word_stats["idiom"] += 1
            if has_dt:
                word_stats["has_allusion"] += 1
        elif wm["is_colloq"]:
            comp_str = build_component_breakdown(w)
            short_m = mod_vi.split(";")[0].strip()
            entry = {
                "s": "colloq_2027",
                "era": "Khẩu ngữ hiện đại (2020–2027)",
                "anc": f"Cấu tạo từ các chữ Hán gốc: {comp_str}." if comp_str else f"Tổ hợp khẩu ngữ mới dùng trong giao tiếp tiếng Trung đương đại.",
                "evo": "Từ nghĩa gốc của từng chữ thành tố, kết hợp theo lối nói sinh động trên mạng xã hội, công sở và đời sống trẻ Trung Quốc giai đoạn 2020–2027 để chỉ nghĩa 「" + short_m[:60] + "」.",
                "mod": mod_vi,
                "dt": {
                    "has": 0,
                    "vi": "Từ khẩu ngữ hiện đại — không có điển tích cổ; sức sống đến từ ngữ cảnh giao tiếp đời thường và văn hóa số đương đại.",
                },
            }
            word_stats["colloq_2027"] += 1
        else:
            # Compound words: check xinhua_ci for authentic classical book citation!
            ci_ex = xinhua_ci.get(w) or xinhua_ci.get(wm["tr"]) or ""
            bk_m = BOOK_REF_RE.search(ci_ex)
            comp_str = build_component_breakdown(w)
            short_m = mod_vi.split(";")[0].strip()
            if bk_m:
                bk_vi, bk_dyn = translate_book_ref(bk_m.group(1))
                dyn = translate_dynasty(ci_ex) or bk_dyn or "Cổ – Trung đại"
                quote_c = ""
                qm = re.search(r"([^。\n]{4,70}《" + re.escape(bk_m.group(1)) + r"》[^。\n]{0,30})", ci_ex)
                if qm:
                    quote_c = clean_cn_quote(qm.group(1), 110)
                else:
                    quote_c = f"《{bk_m.group(1)}》"
                entry = {
                    "s": "classic_cmp",
                    "era": dyn,
                    "anc": f"Cấu tạo cổ từ {comp_str}; đã xuất hiện trong thư tịch {bk_vi}.",
                    "evo": f"Từ cách dùng trong văn bản cổ ({dyn}), nghĩa dần cố định hóa qua thời kỳ Minh–Thanh sang cận đại và ổn định thành hệ nghĩa hiện đại 「{short_m[:70]}」.",
                    "mod": mod_vi,
                    "dt": {
                        "has": 1,
                        "dyn": dyn,
                        "src": bk_vi,
                        "quote": quote_c,
                        "vi": f"Từ ghép có dấu tích văn hiến sớm trong {bk_vi} ({dyn}), nối liền văn ngôn cổ với tiếng Trung hiện đại.",
                    },
                }
                word_stats["classic_cmp"] += 1
                word_stats["has_allusion"] += 1
            else:
                earliest = "Trung đại – Hiện đại"
                for ch in h_chars:
                    _hv, _svi, ce = char_summary_cache.get(ch, ("", "", ""))
                    if "Thương" in ce:
                        earliest = "Ghép từ chữ có gốc Giáp cốt – Hiện đại"
                        break
                    elif "Chu" in ce and "Giáp cốt" not in earliest:
                        earliest = "Ghép từ chữ có gốc Kim văn – Hiện đại"
                pos_hint = f" ({'/'.join(wm['pos_names'][:2])})" if wm["pos_names"] else ""
                entry = {
                    "s": "modern_cmp",
                    "era": earliest,
                    "anc": f"Tạo thành từ gốc các chữ: {comp_str}." if comp_str else f"Từ ghép gồm {len(w)} chữ Hán.",
                    "evo": f"Nghĩa từ ghép kết hợp trực tiếp/mở rộng ẩn dụ từ nghĩa gốc từng chữ thành tố sang nghĩa chuyên biệt{pos_hint} 「{short_m[:70]}」 trong tiếng Trung chuẩn hiện đại.",
                    "mod": mod_vi,
                    "dt": {
                        "has": 0,
                        "vi": "Từ ghép phổ thông/hiện đại — không gắn điển tích lịch sử riêng; ý nghĩa hình thành tự nhiên từ quy luật ghép từ tiếng Hán.",
                    },
                }
                word_stats["modern_cmp"] += 1

        word_shards[shard32(w)][w] = entry

    WORD_OUT_DIR.mkdir(parents=True, exist_ok=True)
    word_total_bytes = 0
    max_word_shard_bytes = 0
    for hex32, obj in word_shards.items():
        p = WORD_OUT_DIR / f"{hex32}.json"
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        p.write_text(raw, encoding="utf-8")
        blen = len(raw.encode("utf-8"))
        word_total_bytes += blen
        max_word_shard_bytes = max(max_word_shard_bytes, blen)

    print(
        f"  Written 32 word_history shards: {len(all_words)} words, "
        f"{word_total_bytes/1024/1024:.2f} MB total (max shard {max_word_shard_bytes/1024/1024:.2f} MB)"
    )

    # 6. Write etymology_meta.json
    print("[6/7] Writing data/dict_v8/etymology_meta.json...")
    meta_out = {
        "version": "8.3.0",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_words": len(all_words),
        "base_union_words": len(existing_keys),
        "heritage_supplement_words": len(supp_entries),
        "total_chars": len(unique_chars),
        "word_shard_count": 32,
        "char_shard_count": 16,
        "svg_pack_count": 64,
        "word_history_bytes": word_total_bytes,
        "max_word_shard_bytes": max_word_shard_bytes,
        "char_history_bytes": char_total_bytes,
        "coverage": {
            "char_orac_font": char_stats["orac_font"],
            "char_orac_svg": char_stats["orac_svg"],
            "char_bronze_svg": char_stats["bronze_svg"],
            "char_seal_font": char_stats["seal_font"],
            "char_cler_font": char_stats["cler_font"],
            "char_cler_svg": char_stats["cler_svg"],
            "char_kai_font": char_stats["kai_font"],
            "char_shuowen": char_stats["shuowen"],
            "word_curated": word_stats["curated"],
            "word_single_char": word_stats["single_char"],
            "word_idiom": word_stats["idiom"],
            "word_classic_cmp": word_stats["classic_cmp"],
            "word_modern_cmp": word_stats["modern_cmp"],
            "word_colloq_2027": word_stats["colloq_2027"],
            "word_with_verified_allusion": word_stats["has_allusion"],
        },
        "seal_unicode_ranges": yigezi_meta.get("seal_unicode_ranges", {}),
        "attributions": [
            "Tiểu triện: Kaiyuan Small Seal (SIL OFL 1.1) & 數位發展部，CNS11643中文標準交換碼全字庫網站，https://www.cns11643.gov.tw (OGDL-Taiwan-1.0)",
            "Giáp cốt văn: Oracular 鏡原甲骨文 (SIL OFL 1.1), changweihua/hanzi-glyphs-svg (CC0 1.0) & Oracle Bone Glyphs Parametric Vector Dataset v0.3 (DOI 10.5281/zenodo.22467946, CC BY 4.0)",
            "Kim văn & Hán Lệ: changweihua/hanzi-glyphs-svg (CC0 1.0, zdic.net public-domain rubbings)",
            "Lệ thư: Aoyagi Kouzan Reisho (Public Domain) · Chính khải: LXGW WenKai (SIL OFL 1.1)",
            "Dữ liệu chữ & điển tích: Thuyết văn giải tự (shuowenjiezi/shuowen, Apache 2.0), MakeMeAHanzi, chinese-xinhua (MIT), PHONO-ML (CC BY 4.0), CVDICT (CC BY-SA 4.0)",
        ],
    }
    (V8_DIR / "etymology_meta.json").write_text(
        json.dumps(meta_out, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # 7. Write THIRD_PARTY_FONT_LICENSES.md in repo root
    print("[7/7] Writing THIRD_PARTY_FONT_LICENSES.md...")
    licenses_md = """# Third-Party Open-Source Font & Etymology Data Licenses (HanCidian v8.3.0)

HanCidian v8.3.0 strictly uses commercially permissible open-source & public-domain datasets (NO CC-BY-NC datasets such as EVOBC are included).

1. **Kaiyuan Small Seal Script (`Seal-00..15.woff2`)**
   - Source: `https://github.com/frankslin/kaiyuan-small-seal-font` (via `han-dh/yigezi`)
   - License: **SIL Open Font License 1.1**
   - Derivative font name restriction respected: served via CSS family alias `HanCidianSeal`.

2. **CNS11643 Small Seal Script supplement**
   - Mandatory OGDL-Taiwan-1.0 Attribution:
     > 數位發展部，CNS11643中文標準交換碼全字庫網站，https://www.cns11643.gov.tw
   - License: **Open Government Data License, Taiwan (OGDL-Taiwan-1.0)**

3. **Oracular Oracle Bone Script (`orac.woff2`)**
   - Source: `https://oracular.azurewebsites.net/` (Peichao Qin, via `han-dh/yigezi`)
   - License: **SIL Open Font License 1.1**

4. **Aoyagi Kouzan Reisho Clerical Script (`Clerical-Reisho.ttf`)**
   - Author: Kouzan Aoyagi (靑柳衡山)
   - License: **Public Domain**

5. **LXGW WenKai Regular Script (`WenKai-Regular.ttf`)**
   - Source: `https://github.com/lxgw/LxgwWenKai`
   - License: **SIL Open Font License 1.1**

6. **Ancient Chinese Script SVG Rubbings (`bronze`, `oracle`, `clerical`)**
   - Source: `https://github.com/changweihua/hanzi-glyphs-svg`
   - Licenses:
     - Bronze (`金文`), Clerical (`隶书`), and zdic Oracle Bone (`甲骨文`) SVG rubbings: **CC0 1.0 Universal**
     - *Oracle Bone Glyphs: Parametric Vector Dataset (v0.3)* subset (DOI `10.5281/zenodo.22467946`): **CC BY 4.0** (attribution + link preserved; SVGs normalized to `currentColor` and stripped of fixed width/height metadata for responsive display).

7. **Etymology & Classical Citation Corpora**
   - *Shuowen Jiezi* (`shuowenjiezi/shuowen` via `han-dh/yigezi`): **Apache License 2.0**
   - Middle/Old Chinese Phonology (`PHONO-ML` / Baxter-Sagart via `han-dh/yigezi`): **CC BY 4.0**
   - `skishore/makemeahanzi`: **Arphic Public License / LGPL** (decomposition & etymology JSON)
   - `pwxcoo/chinese-xinhua`: **MIT License**
   - `ph0ngp/CVDICT`: **CC BY-SA 4.0**
"""
    (ROOT_DIR / "THIRD_PARTY_FONT_LICENSES.md").write_text(licenses_md, encoding="utf-8")

    elapsed = round(time.time() - t0, 1)
    print(f"=== COMPLETE in {elapsed}s | total_words={len(all_words)} | total_chars={len(unique_chars)} | allusions={word_stats['has_allusion']} ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
