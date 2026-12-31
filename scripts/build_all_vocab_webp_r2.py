#!/usr/bin/env python3
"""
HanCidian v8.0.0 — Cloudflare R2 100% WebP Vocabulary Vault Builder & Uploader
==============================================================================
Generates a crisp, semantic, artistic 320x200 WebP illustration card for EVERY
unique Chinese vocabulary entry across:
  1. All 32 base shards (`data/dict/shards/00.json .. 1f.json`)
  2. All idioms (`data/dict_v8/idioms_dict.json` -> `entries`)
  3. All 2027 colloquialisms (`data/dict_v8/colloquial_2027.json` -> `curated` + `mined_colloquial`)

Packs all WebP bytes deterministically into 256 FNV-1a binary packs:
  - `tmp/r2_webp_packs/packs/00.bin .. ff.bin`
  - `tmp/r2_webp_packs/idx/00.json .. ff.json` (`{ "<hanzi>": [offset, length] }`)
  - `tmp/r2_webp_packs/manifest.json`

Uploads all 513 files to Cloudflare R2 bucket `hancidian-images` in parallel
with resumable state tracking (`tmp/r2_webp_packs/upload_state.json`) and
automatic retries.

Usage:
  python scripts/build_all_vocab_webp_r2.py --build-only
  python scripts/build_all_vocab_webp_r2.py --upload-only
  python scripts/build_all_vocab_webp_r2.py
"""

from __future__ import annotations

import argparse
import concurrent.futures
import glob
import hashlib
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = REPO_ROOT / "tmp" / "r2_webp_packs"
PACKS_DIR = OUT_ROOT / "packs"
IDX_DIR = OUT_ROOT / "idx"
MANIFEST_PATH = OUT_ROOT / "manifest.json"
UPLOAD_STATE_PATH = OUT_ROOT / "upload_state.json"
DEFAULT_BUCKET = "hancidian-images"

IMG_W = 320
IMG_H = 200
WEBP_QUALITY = 74
WEBP_METHOD = 4

FONT_CJK_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_CJK_FALLBACK = r"C:\Windows\Fonts\simhei.ttf"
FONT_CJK_EXTB = r"C:\Windows\Fonts\simsunb.ttf"
FONT_ARIAL = r"C:\Windows\Fonts\arial.ttf"
FONT_ARIAL_BOLD = r"C:\Windows\Fonts\arialbd.ttf"

# =============================================================================
# Bit-Exact 32-bit FNV-1a Pack Shard Function (MUST match cloudflare/worker.js)
# =============================================================================
def fnv1a_pack_hex(hanzi: str) -> str:
    h = 0x811C9DC5
    for ch in hanzi:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h & 255:02x}"


def fnv1a_u32(text: str) -> int:
    h = 0x811C9DC5
    for ch in text:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


# =============================================================================
# TrueType / TTC cmap Reader (0 External Deps — Guarantees 0 Missing Glyph Boxes)
# =============================================================================
def read_ttf_cmap(font_path: str, font_idx: int = 0) -> Set[int]:
    try:
        data = Path(font_path).read_bytes()
    except OSError:
        return set()
    offset = 0
    if data[:4] == b"ttcf":
        offset = struct.unpack(">I", data[12 + 4 * font_idx : 16 + 4 * font_idx])[0]
    num_tables = struct.unpack(">H", data[offset + 4 : offset + 6])[0]
    cmap_off = None
    for i in range(num_tables):
        t = offset + 12 + i * 16
        if data[t : t + 4] == b"cmap":
            cmap_off = struct.unpack(">I", data[t + 8 : t + 12])[0]
            break
    if cmap_off is None:
        return set()
    num_sub = struct.unpack(">H", data[cmap_off + 2 : cmap_off + 4])[0]
    cps: Set[int] = set()
    for i in range(num_sub):
        st = cmap_off + 4 + i * 8
        _, _, sub_off = struct.unpack(">HHI", data[st : st + 8])
        off = cmap_off + sub_off
        fmt = struct.unpack(">H", data[off : off + 2])[0]
        if fmt == 4:
            seg2 = struct.unpack(">H", data[off + 6 : off + 8])[0]
            segs = seg2 // 2
            ends = struct.unpack(f">{segs}H", data[off + 14 : off + 14 + seg2])
            starts = struct.unpack(f">{segs}H", data[off + 16 + seg2 : off + 16 + 2 * seg2])
            for s, e in zip(starts, ends):
                if s != 0xFFFF:
                    cps.update(range(s, e + 1))
        elif fmt == 12:
            ngroups = struct.unpack(">I", data[off + 12 : off + 16])[0]
            for g in range(ngroups):
                s, e, _ = struct.unpack(">III", data[off + 16 + g * 12 : off + 28 + g * 12])
                cps.update(range(s, e + 1))
    return cps


# =============================================================================
# 16 Distinct Semantic Visual Themes
# =============================================================================
THEMES: Dict[str, Dict[str, Any]] = {
    "idiom_scroll": {
        "label": "Thành ngữ",
        "bg_top": (45, 22, 18),
        "bg_bot": (92, 39, 26),
        "accent": (236, 179, 82),
        "accent2": (214, 77, 54),
        "badge_bg": (196, 62, 42),
        "badge_fg": (255, 246, 224),
        "title_fg": (255, 248, 231),
        "py_fg": (248, 212, 134),
        "vi_fg": (241, 228, 212),
        "frame_fg": (236, 179, 82),
    },
    "colloquial_2027": {
        "label": "Khẩu ngữ 2027",
        "bg_top": (30, 18, 62),
        "bg_bot": (84, 29, 108),
        "accent": (244, 114, 182),
        "accent2": (56, 189, 248),
        "badge_bg": (219, 39, 119),
        "badge_fg": (255, 245, 252),
        "title_fg": (255, 255, 255),
        "py_fg": (165, 243, 252),
        "vi_fg": (238, 226, 250),
        "frame_fg": (244, 114, 182),
    },
    "tech_ai_2027": {
        "label": "Công nghệ · AI",
        "bg_top": (11, 24, 46),
        "bg_bot": (15, 62, 86),
        "accent": (45, 212, 191),
        "accent2": (96, 165, 250),
        "badge_bg": (13, 148, 136),
        "badge_fg": (240, 253, 250),
        "title_fg": (248, 253, 255),
        "py_fg": (103, 232, 249),
        "vi_fg": (214, 236, 248),
        "frame_fg": (45, 212, 191),
    },
    "commerce_alibaba": {
        "label": "Thương mại",
        "bg_top": (54, 25, 11),
        "bg_bot": (122, 54, 16),
        "accent": (251, 146, 60),
        "accent2": (253, 224, 71),
        "badge_bg": (234, 88, 12),
        "badge_fg": (255, 250, 240),
        "title_fg": (255, 251, 244),
        "py_fg": (254, 215, 130),
        "vi_fg": (248, 232, 216),
        "frame_fg": (251, 146, 60),
    },
    "food_tea": {
        "label": "Ẩm thực · Trà",
        "bg_top": (36, 44, 26),
        "bg_bot": (78, 84, 40),
        "accent": (234, 179, 80),
        "accent2": (163, 212, 118),
        "badge_bg": (146, 104, 34),
        "badge_fg": (255, 250, 235),
        "title_fg": (255, 252, 242),
        "py_fg": (222, 240, 166),
        "vi_fg": (238, 242, 224),
        "frame_fg": (210, 180, 96),
    },
    "nature_landscape": {
        "label": "Thiên nhiên",
        "bg_top": (14, 48, 44),
        "bg_bot": (26, 94, 76),
        "accent": (110, 231, 183),
        "accent2": (252, 211, 77),
        "badge_bg": (16, 126, 94),
        "badge_fg": (238, 255, 247),
        "title_fg": (246, 255, 250),
        "py_fg": (167, 243, 208),
        "vi_fg": (220, 244, 234),
        "frame_fg": (110, 231, 183),
    },
    "body_health": {
        "label": "Cơ thể · Sức khỏe",
        "bg_top": (58, 20, 36),
        "bg_bot": (114, 34, 58),
        "accent": (251, 113, 133),
        "accent2": (110, 231, 183),
        "badge_bg": (190, 24, 93),
        "badge_fg": (255, 243, 247),
        "title_fg": (255, 248, 250),
        "py_fg": (253, 186, 202),
        "vi_fg": (246, 225, 233),
        "frame_fg": (251, 113, 133),
    },
    "people_emotion": {
        "label": "Con người · Cảm xúc",
        "bg_top": (48, 24, 58),
        "bg_bot": (112, 46, 78),
        "accent": (253, 164, 175),
        "accent2": (251, 191, 36),
        "badge_bg": (157, 48, 102),
        "badge_fg": (255, 245, 248),
        "title_fg": (255, 250, 252),
        "py_fg": (254, 205, 211),
        "vi_fg": (244, 228, 238),
        "frame_fg": (253, 164, 175),
    },
    "study_culture": {
        "label": "Học tập · Văn hóa",
        "bg_top": (22, 32, 58),
        "bg_bot": (44, 62, 104),
        "accent": (234, 192, 104),
        "accent2": (147, 197, 253),
        "badge_bg": (45, 85, 165),
        "badge_fg": (242, 248, 255),
        "title_fg": (250, 252, 255),
        "py_fg": (191, 219, 254),
        "vi_fg": (224, 234, 248),
        "frame_fg": (234, 192, 104),
    },
    "travel_city": {
        "label": "Du lịch · Đô thị",
        "bg_top": (16, 39, 68),
        "bg_bot": (28, 86, 128),
        "accent": (96, 205, 255),
        "accent2": (253, 224, 71),
        "badge_bg": (2, 118, 174),
        "badge_fg": (240, 250, 255),
        "title_fg": (248, 252, 255),
        "py_fg": (165, 230, 255),
        "vi_fg": (220, 238, 248),
        "frame_fg": (96, 205, 255),
    },
    "home_daily": {
        "label": "Đời sống · Gia đình",
        "bg_top": (48, 38, 28),
        "bg_bot": (92, 72, 48),
        "accent": (245, 194, 107),
        "accent2": (167, 214, 168),
        "badge_bg": (152, 104, 46),
        "badge_fg": (255, 250, 240),
        "title_fg": (255, 251, 244),
        "py_fg": (250, 220, 158),
        "vi_fg": (242, 234, 220),
        "frame_fg": (235, 186, 102),
    },
    "animal_bio": {
        "label": "Động vật · Sinh học",
        "bg_top": (26, 46, 24),
        "bg_bot": (54, 88, 38),
        "accent": (163, 230, 96),
        "accent2": (250, 204, 21),
        "badge_bg": (77, 134, 34),
        "badge_fg": (244, 255, 232),
        "title_fg": (250, 255, 244),
        "py_fg": (198, 244, 146),
        "vi_fg": (228, 244, 218),
        "frame_fg": (163, 230, 96),
    },
    "time_weather": {
        "label": "Thời gian · Thời tiết",
        "bg_top": (24, 28, 60),
        "bg_bot": (58, 64, 114),
        "accent": (253, 211, 98),
        "accent2": (147, 197, 253),
        "badge_bg": (79, 70, 168),
        "badge_fg": (245, 245, 255),
        "title_fg": (252, 252, 255),
        "py_fg": (254, 226, 146),
        "vi_fg": (230, 234, 250),
        "frame_fg": (253, 211, 98),
    },
    "action_sport": {
        "label": "Hành động · Thể thao",
        "bg_top": (54, 20, 26),
        "bg_bot": (118, 38, 34),
        "accent": (251, 146, 60),
        "accent2": (254, 202, 102),
        "badge_bg": (194, 48, 38),
        "badge_fg": (255, 246, 240),
        "title_fg": (255, 250, 246),
        "py_fg": (253, 194, 130),
        "vi_fg": (246, 228, 222),
        "frame_fg": (251, 146, 60),
    },
    "art_color": {
        "label": "Nghệ thuật · Sắc màu",
        "bg_top": (42, 22, 54),
        "bg_bot": (66, 46, 98),
        "accent": (216, 148, 255),
        "accent2": (94, 234, 212),
        "badge_bg": (126, 58, 178),
        "badge_fg": (250, 242, 255),
        "title_fg": (254, 250, 255),
        "py_fg": (228, 186, 255),
        "vi_fg": (236, 228, 248),
        "frame_fg": (216, 148, 255),
    },
    "calligraphy_classic": {
        "label": "Hán ngữ",
        "bg_top": (28, 32, 38),
        "bg_bot": (54, 60, 70),
        "accent": (226, 184, 108),
        "accent2": (208, 72, 62),
        "badge_bg": (168, 52, 44),
        "badge_fg": (255, 248, 238),
        "title_fg": (252, 250, 245),
        "py_fg": (236, 206, 148),
        "vi_fg": (228, 230, 235),
        "frame_fg": (216, 180, 112),
    },
}

THEME_NAMES = list(THEMES.keys())

# Kangxi radical sets for fast semantic classification
RAD_FOOD = set("食饣米麦麥酉豆瓜韭肉魚鱼")
RAD_NATURE = set("水氵木艸艹山石土火灬风風雨川谷田竹禾")
RAD_BODY = set("肉月目耳口心忄手扌足骨血身页頁舌齿齒鼻皮毛疒")
RAD_PEOPLE = set("人亻女儿子子父氏母心忄")
RAD_STUDY = set("言讠文竹书書笔筆学學示礻玉")
RAD_TRAVEL = set("车車舟辶辵行马馬门門阝邑阜")
RAD_HOME = set("宀广戶户门門瓦皿衣衤糸纟巾木")
RAD_ANIMAL = set("犬犭牛牜羊马馬鸟鳥虫蟲鱼魚虎鹿龙龍鼠龟龜羽")
RAD_TIME = set("日夕月辰雨云雲气氣风風")
RAD_ACTION = set("手扌足力戈弓矢刀刂走彳殳击")
RAD_ART = set("音色青黄黃黑赤白玄彡鼓乐樂")
RAD_COMMERCE = set("贝貝金钅币幣商")

# Keyword patterns on Vietnamese gloss (precompiled regexes)
KW_TECH = re.compile(
    r"\b(ai|trí tuệ nhân tạo|mô hình|thuật toán|máy tính|phần mềm|phần cứng|dữ liệu|mạng|internet|kỹ thuật|công nghệ|robot|điện tử|chip|số hóa|lập trình|ứng dụng|điện thoại|máy chủ|đám mây|tự động hóa|vi mạch|bán dẫn)\b",
    re.I,
)
KW_COMMERCE = re.compile(
    r"\b(thương mại|mua bán|kinh doanh|giá cả|tiền|ngân hàng|thuế|lợi nhuận|doanh thu|khách hàng|đơn hàng|vận chuyển|giao hàng|alibaba|sàn|công ty|doanh nghiệp|tài chính|đầu tư|cổ phiếu|thị trường|bán lẻ|bán buôn|thanh toán|hợp đồng|nhập khẩu|xuất khẩu)\b",
    re.I,
)
KW_FOOD = re.compile(
    r"\b(ăn|uống|trà|cơm|món|thức ăn|đồ ăn|bánh|thịt|cá|rau|quả|trái cây|canh|súp|mì|rượu|nấu|nướng|chiên|xào|nhà hàng|bếp|vị|ngọt|mặn|cay|chua|đắng|hương vị|bữa)\b",
    re.I,
)
KW_NATURE = re.compile(
    r"\b(núi|sông|biển|rừng|cây|hoa|lá|đất|đá|nước|lửa|hồ|suối|thác|đảo|cỏ|thiên nhiên|môi trường|cảnh|phong cảnh|vườn|ruộng|sa mạc|thung lũng)\b",
    re.I,
)
KW_BODY = re.compile(
    r"\b(bụng|đầu|tay|chân|mắt|tai|mũi|miệng|tim|gan|phổi|máu|xương|da|tóc|bệnh|thuốc|bác sĩ|bệnh viện|sức khỏe|đau|sốt|khám|chữa|phẫu thuật|cơ thể|huyết áp|dạ dày|răng)\b",
    re.I,
)
KW_PEOPLE = re.compile(
    r"\b(người|bạn|bố|mẹ|cha|con|anh|chị|em|vợ|chồng|gia đình|yêu|thương|ghét|vui|buồn|giận|lo|sợ|hạnh phúc|cảm xúc|tình cảm|tính cách|lịch sự|hiền|tốt bụng|đồng nghiệp|sếp)\b",
    re.I,
)
KW_STUDY = re.compile(
    r"\b(học|sách|trường|lớp|giáo viên|thầy|cô|học sinh|sinh viên|thi|bài|đọc|viết|chữ|ngôn ngữ|văn hóa|lịch sử|triết học|khoa học|nghiên cứu|kiến thức|thư viện|từ điển|bút|giấy|văn học)\b",
    re.I,
)
KW_TRAVEL = re.compile(
    r"\b(du lịch|thành phố|đường|phố|xe|tàu|máy bay|sân bay|ga|khách sạn|vé|bản đồ|quốc gia|thủ đô|cầu|cảng|giao thông|hành lý|chuyến đi|tham quan|địa điểm|hộ chiếu)\b",
    re.I,
)
KW_HOME = re.compile(
    r"\b(nhà|phòng|cửa|bàn|ghế|giường|tủ|đèn|quần|áo|giày|mũ|giặt|dọn|rửa|ngủ|nghỉ|đồ dùng|gia dụng|chăn|gối|gương|khóa|tường|sân|mái)\b",
    re.I,
)
KW_ANIMAL = re.compile(
    r"\b(chó|mèo|chim|cá|ngựa|bò|trâu|heo|lợn|gà|vịt|hổ|sư tử|voi|khỉ|rắn|rồng|bướm|ong|kiến|sâu|động vật|thú|sinh vật|vi khuẩn|tế bào|gen|côn trùng)\b",
    re.I,
)
KW_TIME = re.compile(
    r"\b(ngày|tháng|năm|giờ|phút|giây|tuần|mùa|xuân|hạ|thu|đông|sáng|trưa|chiều|tối|đêm|thời gian|lịch|nắng|mưa|gió|mây|bão|tuyết|sương|lạnh|nóng|thời tiết|khí hậu|trời)\b",
    re.I,
)
KW_ACTION = re.compile(
    r"\b(chạy|nhảy|đánh|đá|bơi|bay|leo|kéo|đẩy|ném|bắt|thể thao|bóng|thi đấu|vận động|tập|rèn luyện|đua|chiến đấu|hành động|làm|chế tạo|khâu|vá|may)\b",
    re.I,
)
KW_ART = re.compile(
    r"\b(nhạc|hát|múa|vẽ|tranh|màu|đỏ|xanh|vàng|trắng|đen|tím|hồng|nghệ thuật|phim|kịch|thơ|đàn|sáo|ảnh|nhiếp ảnh|kiến trúc|điêu khắc|đẹp|mỹ thuật|âm thanh)\b",
    re.I,
)

COL_CAT_TO_THEME = {
    "cong_nghe_ai_2027": "tech_ai_2027",
    "genz_2027": "colloquial_2027",
    "giao_tiep_cua_mieng": "colloquial_2027",
    "giai_tri_game": "colloquial_2027",
    "cong_so": "commerce_alibaba",
    "mua_sam_am_thuc": "food_tea",
    "suc_khoe_the_thao": "body_health",
    "tinh_cam_quan_he": "people_emotion",
    "cam_xuc_thai_do": "people_emotion",
    "hoc_duong_thi_cu": "study_culture",
    "giao_thong_nha_o": "travel_city",
    "doi_song": "colloquial_2027",
}


def classify_theme(entry: Dict[str, Any]) -> str:
    if entry.get("is_idiom"):
        return "idiom_scroll"
    if entry.get("is_colloquial_2027"):
        cat = str(entry.get("cat") or "").strip()
        if cat == "cong_nghe_ai_2027":
            return "tech_ai_2027"
        return "colloquial_2027"

    vi = str(entry.get("vi") or "")
    w = str(entry.get("w") or "")
    rad = str(entry.get("rad") or "")

    # Specific 2027 tech / Alibaba brand overrides
    if any(k in w for k in ("阿里", "淘宝", "天猫", "电商", "快递", "支付", "批发", "零售")):
        return "commerce_alibaba"
    if any(k in w for k in ("大模型", "智能", "算力", "芯片", "量子", "算法", "软件", "网络", "电脑", "手机", "机器")):
        return "tech_ai_2027"

    # Keyword classification on Vietnamese meaning
    if KW_TECH.search(vi):
        return "tech_ai_2027"
    if KW_COMMERCE.search(vi):
        return "commerce_alibaba"
    if KW_FOOD.search(vi):
        return "food_tea"
    if KW_BODY.search(vi):
        return "body_health"
    if KW_ANIMAL.search(vi):
        return "animal_bio"
    if KW_TIME.search(vi):
        return "time_weather"
    if KW_TRAVEL.search(vi):
        return "travel_city"
    if KW_STUDY.search(vi):
        return "study_culture"
    if KW_NATURE.search(vi):
        return "nature_landscape"
    if KW_ART.search(vi):
        return "art_color"
    if KW_HOME.search(vi):
        return "home_daily"
    if KW_PEOPLE.search(vi):
        return "people_emotion"
    if KW_ACTION.search(vi):
        return "action_sport"

    # Fallback by Kangxi radical
    if rad:
        if rad in RAD_FOOD:
            return "food_tea"
        if rad in RAD_COMMERCE:
            return "commerce_alibaba"
        if rad in RAD_ANIMAL:
            return "animal_bio"
        if rad in RAD_TIME:
            return "time_weather"
        if rad in RAD_TRAVEL:
            return "travel_city"
        if rad in RAD_BODY:
            return "body_health"
        if rad in RAD_NATURE:
            return "nature_landscape"
        if rad in RAD_STUDY:
            return "study_culture"
        if rad in RAD_HOME:
            return "home_daily"
        if rad in RAD_ART:
            return "art_color"
        if rad in RAD_PEOPLE:
            return "people_emotion"
        if rad in RAD_ACTION:
            return "action_sport"

    return "calligraphy_classic"


# =============================================================================
# Supersampled (2x -> Lanczos) Artistic Template Generator per Theme x Variant
# =============================================================================
def _lerp_rgb(c1: Tuple[int, int, int], c2: Tuple[int, int, int], t: float) -> Tuple[int, int, int]:
    return (
        max(0, min(255, int(c1[0] + (c2[0] - c1[0]) * t))),
        max(0, min(255, int(c1[1] + (c2[1] - c1[1]) * t))),
        max(0, min(255, int(c1[2] + (c2[2] - c1[2]) * t))),
    )


def _draw_theme_scene_2x(
    draw: ImageDraw.ImageDraw,
    theme: str,
    accent: Tuple[int, int, int],
    accent2: Tuple[int, int, int],
    variant: int,
) -> None:
    """Draw clean anti-aliased semantic vector motif on the right side (640x400 canvas)."""
    cx = 526 + (variant - 1) * 4
    cy = 186 + ((variant % 2) * 8 - 4)
    a_soft = (*accent, 42)
    a_mid = (*accent, 96)
    a_hi = (*accent, 170)
    b_soft = (*accent2, 46)
    b_mid = (*accent2, 118)
    b_hi = (*accent2, 185)

    # Soft layered halo circles behind the illustration
    draw.ellipse((cx - 115, cy - 115, cx + 115, cy + 115), fill=(*accent, 22))
    draw.ellipse((cx - 78, cy - 78, cx + 78, cy + 78), fill=(*accent2, 26))

    if theme == "idiom_scroll":
        # Classical scroll + hanging lantern + cloud swirl
        draw.rounded_rectangle((cx - 56, cy - 74, cx + 56, cy + 68), radius=12, fill=a_soft, outline=a_hi, width=3)
        draw.rounded_rectangle((cx - 70, cy - 82, cx + 70, cy - 64), radius=8, fill=b_mid, outline=a_hi, width=2)
        draw.rounded_rectangle((cx - 70, cy + 58, cx + 70, cy + 76), radius=8, fill=b_mid, outline=a_hi, width=2)
        for dy in (-36, -12, 12, 36):
            draw.line((cx - 32, cy + dy, cx + 32, cy + dy), fill=a_mid, width=3)
        draw.ellipse((cx + 34, cy - 42, cx + 76, cy + 8), fill=b_mid, outline=a_hi, width=2)
        draw.line((cx + 55, cy + 8, cx + 55, cy + 32), fill=a_hi, width=3)

    elif theme == "colloquial_2027":
        # Neon chat bubble + secondary bubble + spark star
        draw.rounded_rectangle((cx - 68, cy - 58, cx + 58, cy + 28), radius=26, fill=a_soft, outline=a_hi, width=4)
        draw.polygon([(cx - 34, cy + 26), (cx - 52, cy + 56), (cx - 8, cy + 26)], fill=a_mid)
        draw.rounded_rectangle((cx - 24, cy + 10, cx + 72, cy + 68), radius=20, fill=b_soft, outline=b_hi, width=3)
        for dx in (-26, -2, 22):
            draw.ellipse((cx + dx - 6, cy - 22, cx + dx + 6, cy - 10), fill=b_hi)
        # 4-point spark
        sx, sy = cx + 58, cy - 64
        draw.polygon([(sx, sy - 18), (sx + 5, sy - 5), (sx + 18, sy), (sx + 5, sy + 5),
                      (sx, sy + 18), (sx - 5, sy + 5), (sx - 18, sy), (sx - 5, sy - 5)], fill=b_hi)

    elif theme == "tech_ai_2027":
        # Hexagon AI core + orbiting neural nodes + circuit traces
        pts = [(cx + 46 * math.cos(math.radians(60 * k - 30)), cy + 46 * math.sin(math.radians(60 * k - 30))) for k in range(6)]
        draw.polygon(pts, fill=a_soft, outline=a_hi, width=4)
        draw.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), fill=b_mid, outline=a_hi, width=3)
        for ang in (0, 60, 120, 180, 240, 300):
            rad = math.radians(ang)
            x1, y1 = cx + 48 * math.cos(rad), cy + 48 * math.sin(rad)
            x2, y2 = cx + 82 * math.cos(rad), cy + 82 * math.sin(rad)
            draw.line((x1, y1, x2, y2), fill=a_mid, width=3)
            draw.ellipse((x2 - 9, y2 - 9, x2 + 9, y2 + 9), fill=b_hi)

    elif theme == "commerce_alibaba":
        # Isometric shipping parcel + global arc + gold coin
        top = [(cx, cy - 66), (cx + 62, cy - 34), (cx, cy - 2), (cx - 62, cy - 34)]
        left = [(cx - 62, cy - 34), (cx, cy - 2), (cx, cy + 64), (cx - 62, cy + 32)]
        right = [(cx + 62, cy - 34), (cx, cy - 2), (cx, cy + 64), (cx + 62, cy + 32)]
        draw.polygon(top, fill=b_mid, outline=a_hi)
        draw.polygon(left, fill=a_soft, outline=a_hi)
        draw.polygon(right, fill=a_mid, outline=a_hi)
        draw.line((cx - 31, cy - 50, cx + 31, cy - 18), fill=b_hi, width=4)
        draw.ellipse((cx + 30, cy - 78, cx + 74, cy - 34), fill=b_mid, outline=b_hi, width=3)

    elif theme == "food_tea":
        # Steaming porcelain teacup + saucer + 3 steam curls
        draw.chord((cx - 60, cy - 18, cx + 52, cy + 64), start=0, end=180, fill=a_mid, outline=a_hi, width=4)
        draw.arc((cx + 38, cy - 8, cx + 76, cy + 34), start=-80, end=100, fill=a_hi, width=5)
        draw.rounded_rectangle((cx - 72, cy + 60, cx + 64, cy + 74), radius=7, fill=b_mid, outline=a_hi, width=2)
        for dx in (-26, -2, 22):
            draw.arc((cx + dx - 10, cy - 76, cx + dx + 10, cy - 42), start=90, end=270, fill=b_hi, width=4)
            draw.arc((cx + dx - 10, cy - 48, cx + dx + 10, cy - 18), start=-90, end=90, fill=a_hi, width=4)

    elif theme == "nature_landscape":
        # Layered mountains + rising sun + water wave lines
        draw.ellipse((cx + 12, cy - 76, cx + 66, cy - 22), fill=b_hi)
        draw.polygon([(cx - 82, cy + 56), (cx - 18, cy - 38), (cx + 40, cy + 56)], fill=a_mid, outline=a_hi)
        draw.polygon([(cx - 22, cy + 56), (cx + 36, cy - 20), (cx + 86, cy + 56)], fill=a_soft, outline=a_hi)
        for dy in (68, 82):
            draw.line((cx - 78, cy + dy, cx + 78, cy + dy), fill=a_mid, width=4)

    elif theme == "body_health":
        # Heart silhouette + crisp ECG pulse line
        draw.ellipse((cx - 56, cy - 52, cx + 4, cy + 8), fill=a_soft, outline=a_hi, width=4)
        draw.ellipse((cx - 4, cy - 52, cx + 56, cy + 8), fill=a_soft, outline=a_hi, width=4)
        draw.polygon([(cx - 54, cy - 14), (cx + 54, cy - 14), (cx, cy + 58)], fill=a_soft, outline=a_hi)
        ecg = [(cx - 76, cy + 6), (cx - 32, cy + 6), (cx - 16, cy - 34), (cx + 2, cy + 32), (cx + 20, cy - 14), (cx + 36, cy + 6), (cx + 76, cy + 6)]
        draw.line(ecg, fill=b_hi, width=5, joint="curve")

    elif theme == "people_emotion":
        # Twin human silhouettes + floating warm heart/star
        draw.ellipse((cx - 48, cy - 42, cx - 10, cy - 4), fill=a_mid, outline=a_hi, width=3)
        draw.chord((cx - 72, cy + 2, cx + 14, cy + 88), start=180, end=360, fill=a_soft, outline=a_hi, width=3)
        draw.ellipse((cx + 12, cy - 32, cx + 46, cy + 2), fill=b_mid, outline=b_hi, width=3)
        draw.chord((cx - 8, cy + 10, cx + 68, cy + 88), start=180, end=360, fill=b_soft, outline=b_hi, width=3)
        draw.ellipse((cx - 8, cy - 76, cx + 16, cy - 52), fill=b_hi)

    elif theme == "study_culture":
        # Open book pages + calligraphy brush diagonal
        draw.rounded_rectangle((cx - 72, cy - 34, cx - 2, cy + 52), radius=10, fill=a_soft, outline=a_hi, width=3)
        draw.rounded_rectangle((cx + 2, cy - 34, cx + 72, cy + 52), radius=10, fill=b_soft, outline=b_hi, width=3)
        for dy in (-14, 4, 22):
            draw.line((cx - 56, cy + dy, cx - 16, cy + dy), fill=a_mid, width=3)
            draw.line((cx + 16, cy + dy, cx + 56, cy + dy), fill=b_mid, width=3)
        draw.line((cx - 18, cy - 72, cx + 62, cy - 12), fill=a_hi, width=6)
        draw.ellipse((cx + 52, cy - 22, cx + 72, cy - 2), fill=a_hi)

    elif theme == "travel_city":
        # City skyline towers + curved flight arc + star
        draw.rectangle((cx - 66, cy - 6, cx - 32, cy + 62), fill=a_soft, outline=a_hi, width=3)
        draw.rectangle((cx - 24, cy - 48, cx + 18, cy + 62), fill=a_mid, outline=a_hi, width=3)
        draw.rectangle((cx + 26, cy - 22, cx + 64, cy + 62), fill=a_soft, outline=a_hi, width=3)
        for wy in (-32, -14, 4, 22):
            draw.rectangle((cx - 14, cy + wy, cx - 4, cy + wy + 8), fill=b_hi)
            draw.rectangle((cx + 4, cy + wy, cx + 12, cy + wy + 8), fill=b_hi)
        draw.arc((cx - 76, cy - 86, cx + 82, cy + 28), start=200, end=330, fill=b_hi, width=4)

    elif theme == "home_daily":
        # Cozy pitched-roof house + glowing window + chimney
        draw.polygon([(cx, cy - 68), (cx + 72, cy - 10), (cx - 72, cy - 10)], fill=a_mid, outline=a_hi)
        draw.rectangle((cx - 52, cy - 10, cx + 52, cy + 62), fill=a_soft, outline=a_hi, width=4)
        draw.rectangle((cx - 16, cy + 16, cx + 16, cy + 62), fill=b_mid, outline=a_hi, width=3)
        draw.rectangle((cx - 38, cy + 6, cx - 20, cy + 26), fill=b_hi)
        draw.rectangle((cx + 20, cy + 6, cx + 38, cy + 26), fill=b_hi)

    elif theme == "animal_bio":
        # Stylized organic leaf + bird/wing curve + spores
        draw.pieslice((cx - 64, cy - 58, cx + 64, cy + 64), start=210, end=30, fill=a_soft, outline=a_hi, width=4)
        draw.line((cx - 46, cy + 44, cx + 48, cy - 42), fill=a_hi, width=4)
        draw.arc((cx - 68, cy - 72, cx + 22, cy + 4), start=200, end=350, fill=b_hi, width=5)
        draw.arc((cx - 8, cy - 78, cx + 76, cy - 6), start=190, end=340, fill=b_hi, width=5)

    elif theme == "time_weather":
        # Clock dial + crescent moon + cloud silhouette
        draw.ellipse((cx - 56, cy - 56, cx + 56, cy + 56), fill=a_soft, outline=a_hi, width=4)
        draw.line((cx, cy, cx, cy - 34), fill=a_hi, width=5)
        draw.line((cx, cy, cx + 28, cy + 14), fill=b_hi, width=4)
        draw.ellipse((cx - 7, cy - 7, cx + 7, cy + 7), fill=a_hi)
        draw.rounded_rectangle((cx - 68, cy + 32, cx + 32, cy + 66), radius=16, fill=b_mid, outline=b_hi, width=3)

    elif theme == "action_sport":
        # Dynamic concentric speed arcs + central star/trophy crest
        draw.arc((cx - 74, cy - 74, cx + 74, cy + 74), start=200, end=50, fill=a_hi, width=6)
        draw.arc((cx - 54, cy - 54, cx + 54, cy + 54), start=20, end=220, fill=b_hi, width=5)
        draw.polygon([(cx - 12, cy - 42), (cx + 34, cy - 12), (cx + 6, cy + 6), (cx + 22, cy + 46), (cx - 32, cy + 8), (cx - 4, cy - 8)], fill=a_mid, outline=b_hi)

    elif theme == "art_color":
        # Painter's palette + color dots + musical note
        draw.ellipse((cx - 64, cy - 48, cx + 64, cy + 56), fill=a_soft, outline=a_hi, width=4)
        for dx, dy, col in [(-32, -16, b_hi), (-6, -28, a_hi), (24, -18, (251, 191, 36, 200)), (32, 10, (244, 114, 182, 200))]:
            draw.ellipse((cx + dx - 11, cy + dy - 11, cx + dx + 11, cy + dy + 11), fill=col)
        draw.ellipse((cx - 30, cy + 12, cx - 6, cy + 36), fill=(26, 18, 42, 220), outline=a_hi, width=2)

    else:
        # calligraphy_classic: Traditional cinnabar seal stamp + bamboo strokes
        draw.rounded_rectangle((cx - 44, cy - 44, cx + 44, cy + 44), radius=10, fill=(*accent2, 110), outline=(*accent2, 220), width=5)
        draw.rounded_rectangle((cx - 32, cy - 32, cx + 32, cy + 32), radius=4, outline=a_hi, width=2)
        draw.line((cx, cy - 26, cx, cy + 26), fill=a_hi, width=3)
        draw.line((cx - 24, cy, cx + 24, cy), fill=a_hi, width=3)
        # Subtle bamboo stalk
        draw.line((cx + 66, cy - 86, cx + 52, cy + 86), fill=a_mid, width=4)
        draw.polygon([(cx + 58, cy - 36), (cx + 86, cy - 52), (cx + 66, cy - 22)], fill=a_mid)
        draw.polygon([(cx + 56, cy + 8), (cx + 28, cy - 8), (cx + 50, cy + 22)], fill=a_mid)


def build_theme_templates() -> Dict[Tuple[str, int], Image.Image]:
    """Pre-render 64 supersampled 320x200 RGB templates (16 themes x 4 variants)."""
    templates: Dict[Tuple[str, int], Image.Image] = {}
    w2, h2 = IMG_W * 2, IMG_H * 2
    for theme_name, cfg in THEMES.items():
        bg_top = cfg["bg_top"]
        bg_bot = cfg["bg_bot"]
        accent = cfg["accent"]
        accent2 = cfg["accent2"]
        frame_fg = cfg["frame_fg"]

        for variant in range(4):
            # Subtle per-variant tint shift so cards in the same theme look rich
            shift = (variant - 1.5) * 0.06
            c_top = _lerp_rgb(bg_top, accent, max(0.0, shift))
            c_bot = _lerp_rgb(bg_bot, accent2, max(0.0, -shift + 0.04))

            # Build smooth vertical gradient at 1x then upscale smoothly to 2x
            grad = Image.new("RGB", (1, IMG_H))
            gpx = grad.load()
            for y in range(IMG_H):
                gpx[0, y] = _lerp_rgb(c_top, c_bot, y / (IMG_H - 1))
            base_2x = grad.resize((w2, h2), Image.Resampling.BILINEAR).convert("RGBA")

            overlay = Image.new("RGBA", (w2, h2), (0, 0, 0, 0))
            d = ImageDraw.Draw(overlay)

            # Top accent ribbon
            d.rectangle((0, 0, w2, 8), fill=(*accent, 210))

            # Outer subtle border frame
            d.rounded_rectangle((12, 16, w2 - 12, h2 - 12), radius=24, outline=(*frame_fg, 58), width=2)

            # Subtle Tianzige calligraphy watermark grid behind left headword zone
            gx0, gy0, gsz = 30, 86, 118
            d.rounded_rectangle((gx0, gy0, gx0 + gsz, gy0 + gsz), radius=12, outline=(*frame_fg, 40), width=2)
            for step in range(gx0 + 10, gx0 + gsz - 8, 12):
                d.line((step, gy0 + gsz // 2, step + 6, gy0 + gsz // 2), fill=(*frame_fg, 28), width=2)
            for step in range(gy0 + 10, gy0 + gsz - 8, 12):
                d.line((gx0 + gsz // 2, step, gx0 + gsz // 2, step + 6), fill=(*frame_fg, 28), width=2)

            # Right-side semantic vector illustration
            _draw_theme_scene_2x(d, theme_name, accent, accent2, variant)

            # Soft dark readability scrim at bottom for Vietnamese gloss
            d.rounded_rectangle((20, h2 - 108, w2 - 20, h2 - 20), radius=16, fill=(8, 10, 16, 72))

            comp = Image.alpha_composite(base_2x, overlay).convert("RGB")
            templates[(theme_name, variant)] = comp.resize((IMG_W, IMG_H), Image.Resampling.LANCZOS)

    return templates


# =============================================================================
# Text Sanitization & Worker-Process Renderer
# =============================================================================
_PUNCT_TRANS = str.maketrans({
    "、": ", ",
    "，": ", ",
    "；": "; ",
    "：": ": ",
    "（": "(",
    "）": ")",
    "【": "[",
    "】": "]",
    "《": '"',
    "》": '"',
    "「": '"',
    "」": '"',
    "『": '"',
    "』": '"',
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "—": "-",
    "–": "-",
    "…": "...",
    "·": " · ",
    "　": " ",
})

_WS_RE = re.compile(r"\s+")
_EMPTY_PARENS_RE = re.compile(r"\(\s*[,;:\-/]*\s*\)")

# Worker-local globals (populated once per spawned process)
_W_TEMPLATES: Dict[Tuple[str, int], Image.Image] = {}
_W_FONTS_CJK: Dict[int, ImageFont.FreeTypeFont] = {}
_W_FONTS_EXTB: Dict[int, ImageFont.FreeTypeFont] = {}
_W_FONT_PY: Optional[ImageFont.FreeTypeFont] = None
_W_FONT_VI: Optional[ImageFont.FreeTypeFont] = None
_W_FONT_BADGE: Optional[ImageFont.FreeTypeFont] = None
_W_FONT_MICRO: Optional[ImageFont.FreeTypeFont] = None
_W_ARIAL_CPS: Set[int] = set()
_W_MSYH_CPS: Set[int] = set()


def _init_render_worker() -> None:
    global _W_TEMPLATES, _W_FONTS_CJK, _W_FONTS_EXTB
    global _W_FONT_PY, _W_FONT_VI, _W_FONT_BADGE, _W_FONT_MICRO
    global _W_ARIAL_CPS, _W_MSYH_CPS

    _W_TEMPLATES = build_theme_templates()
    cjk_path = FONT_CJK_BOLD if os.path.isfile(FONT_CJK_BOLD) else FONT_CJK_FALLBACK
    extb_path = FONT_CJK_EXTB if os.path.isfile(FONT_CJK_EXTB) else cjk_path

    for sz in (50, 42, 34, 28, 24, 20, 17, 15):
        _W_FONTS_CJK[sz] = ImageFont.truetype(cjk_path, sz)
        _W_FONTS_EXTB[sz] = ImageFont.truetype(extb_path, sz)

    _W_FONT_PY = ImageFont.truetype(FONT_ARIAL, 14)
    _W_FONT_VI = ImageFont.truetype(FONT_ARIAL, 13)
    _W_FONT_BADGE = ImageFont.truetype(FONT_ARIAL_BOLD, 10)
    _W_FONT_MICRO = ImageFont.truetype(FONT_ARIAL_BOLD, 10)
    _W_ARIAL_CPS = read_ttf_cmap(FONT_ARIAL)
    _W_MSYH_CPS = read_ttf_cmap(cjk_path, 0)


def _clean_for_arial(text: str) -> str:
    if not text:
        return ""
    s = str(text).translate(_PUNCT_TRANS)
    # Keep only codepoints natively present in Arial (guaranteed 0 missing boxes)
    out = "".join(ch if (ord(ch) in _W_ARIAL_CPS or ch == " ") else " " for ch in s)
    out = _EMPTY_PARENS_RE.sub("", out)
    out = _WS_RE.sub(" ", out).strip(" ,;:-/")
    return out


def _truncate_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int) -> str:
    if not text:
        return ""
    if draw.textlength(text, font=font) <= max_w:
        return text
    ell = "..."
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if draw.textlength(text[:mid].rstrip() + ell, font=font) <= max_w:
            lo = mid
        else:
            hi = mid - 1
    return text[:lo].rstrip(" ,;:-") + ell if lo > 0 else ""


def _wrap_vi_lines(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int, max_lines: int = 2) -> List[str]:
    cleaned = _clean_for_arial(text)
    if not cleaned:
        return []
    words = cleaned.split(" ")
    lines: List[str] = []
    cur = ""
    for idx, word in enumerate(words):
        cand = f"{cur} {word}".strip() if cur else word
        if draw.textlength(cand, font=font) <= max_w:
            cur = cand
        else:
            if cur:
                lines.append(cur)
                if len(lines) >= max_lines:
                    # Append ellipsis to last line if truncated
                    lines[-1] = _truncate_text(draw, lines[-1] + " " + word, font, max_w)
                    return lines
                cur = word
            else:
                lines.append(_truncate_text(draw, word, font, max_w))
                if len(lines) >= max_lines:
                    return lines
                cur = ""
    if cur and len(lines) < max_lines:
        lines.append(_truncate_text(draw, cur, font, max_w))
    return lines[:max_lines]


def _draw_cjk_mixed(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    text: str,
    sz: int,
    fill: Tuple[int, int, int],
) -> None:
    """Draw Chinese text using msyhbd.ttc, seamlessly switching to simsunb.ttf for Ext-B+ glyphs."""
    f_main = _W_FONTS_CJK[sz]
    if all(ord(ch) in _W_MSYH_CPS for ch in text):
        draw.text((x, y), text, font=f_main, fill=fill)
        return
    f_ext = _W_FONTS_EXTB[sz]
    cx = x
    for ch in text:
        f = f_main if ord(ch) in _W_MSYH_CPS else f_ext
        draw.text((cx, y), ch, font=f, fill=fill)
        cx += draw.textlength(ch, font=f)


def _measure_cjk_mixed(draw: ImageDraw.ImageDraw, text: str, sz: int) -> float:
    f_main = _W_FONTS_CJK[sz]
    if all(ord(ch) in _W_MSYH_CPS for ch in text):
        return draw.textlength(text, font=f_main)
    f_ext = _W_FONTS_EXTB[sz]
    return sum(draw.textlength(ch, font=(f_main if ord(ch) in _W_MSYH_CPS else f_ext)) for ch in text)


def render_vocab_webp(record: Tuple[str, str, str, str, str, str, bool, bool]) -> Tuple[str, bytes]:
    """
    Render one 320x200 WebP card.
    record = (w, py, vi, hsk, theme, badge_override, is_idiom, is_colloquial)
    """
    w, py, vi, hsk, theme, badge_override, is_idiom, is_colloquial = record
    cfg = THEMES[theme]
    variant = fnv1a_u32(w) & 3
    img = _W_TEMPLATES[(theme, variant)].copy()
    d = ImageDraw.Draw(img)

    # 1. Top-left pill badge
    if is_idiom:
        badge_text = "Thành ngữ"
    elif is_colloquial:
        badge_text = "Công nghệ · AI" if theme == "tech_ai_2027" else "Khẩu ngữ 2027"
    elif hsk:
        badge_text = hsk
    else:
        badge_text = badge_override or cfg["label"]

    badge_text = _clean_for_arial(badge_text) or "Hán ngữ"
    bw = int(d.textlength(badge_text, font=_W_FONT_BADGE)) + 16
    d.rounded_rectangle((14, 14, 14 + bw, 32), radius=9, fill=cfg["badge_bg"])
    d.text((22, 17), badge_text, font=_W_FONT_BADGE, fill=cfg["badge_fg"])

    # Secondary subtle pill next to HSK (or idiom/colloquial HSK tag)
    sec_label = ""
    if (is_idiom or is_colloquial) and hsk:
        sec_label = hsk
    elif hsk and not is_idiom and not is_colloquial:
        sec_label = cfg["label"]
    if sec_label:
        sec_clean = _clean_for_arial(sec_label)
        if sec_clean and sec_clean != badge_text:
            sw = int(d.textlength(sec_clean, font=_W_FONT_MICRO)) + 12
            sx0 = 14 + bw + 6
            if sx0 + sw <= 245:
                d.rounded_rectangle((sx0, 14, sx0 + sw, 32), radius=9, outline=cfg["accent"], width=1)
                d.text((sx0 + 6, 17), sec_clean, font=_W_FONT_MICRO, fill=cfg["py_fg"])

    # 2. Chinese headword (auto-sized & cleanly fitted to left 222px safe area)
    max_head_w = 224
    n_chars = len(w)
    if n_chars <= 1:
        cand_sizes = (50, 42)
    elif n_chars == 2:
        cand_sizes = (42, 34, 28)
    elif n_chars == 3:
        cand_sizes = (34, 28, 24)
    elif n_chars == 4:
        cand_sizes = (28, 24, 20)
    elif n_chars <= 6:
        cand_sizes = (24, 20, 17)
    elif n_chars <= 9:
        cand_sizes = (20, 17, 15)
    else:
        cand_sizes = (17, 15)

    chosen_sz = cand_sizes[-1]
    single_line = True
    for sz in cand_sizes:
        if _measure_cjk_mixed(d, w, sz) <= max_head_w:
            chosen_sz = sz
            single_line = True
            break
    else:
        single_line = _measure_cjk_mixed(d, w, chosen_sz) <= max_head_w

    if single_line:
        hy = 44 if chosen_sz >= 42 else (49 if chosen_sz >= 34 else (54 if chosen_sz >= 28 else 58))
        hx = 20 if n_chars == 1 else 16
        # Subtle drop shadow for crisp readability
        _draw_cjk_mixed(d, hx + 1, hy + 1, w, chosen_sz, (10, 12, 18))
        _draw_cjk_mixed(d, hx, hy, w, chosen_sz, cfg["title_fg"])
        py_y = hy + chosen_sz + 10
    else:
        # Clean 2-line split for very long idioms/phrases (10-17 chars)
        mid = len(w) // 2
        for sep in ("，", ",", "、", " "):
            pos = w.find(sep)
            if 2 <= pos <= len(w) - 2:
                mid = pos + 1
                break
        line1 = w[:mid].strip()
        line2 = w[mid:].strip()
        chosen_sz = 17 if max(_measure_cjk_mixed(d, line1, 17), _measure_cjk_mixed(d, line2, 17)) <= max_head_w else 15
        _draw_cjk_mixed(d, 17, 45, line1, chosen_sz, (10, 12, 18))
        _draw_cjk_mixed(d, 16, 44, line1, chosen_sz, cfg["title_fg"])
        _draw_cjk_mixed(d, 17, 45 + chosen_sz + 4, line2, chosen_sz, (10, 12, 18))
        _draw_cjk_mixed(d, 16, 44 + chosen_sz + 4, line2, chosen_sz, cfg["title_fg"])
        py_y = 44 + chosen_sz * 2 + 10

    # Clamp pinyin vertical position so it never touches the bottom gloss box (y=146)
    py_y = min(py_y, 118)

    # 3. Pinyin line in Arial
    py_clean = _clean_for_arial(py)
    if py_clean:
        py_draw = _truncate_text(d, py_clean, _W_FONT_PY, 232)
        d.text((16, py_y), py_draw, font=_W_FONT_PY, fill=cfg["py_fg"])

    # 4. Short Vietnamese gloss in bottom scrim box (y=151..188, up to 2 crisp lines)
    vi_lines = _wrap_vi_lines(d, vi, _W_FONT_VI, max_w=288, max_lines=2)
    if len(vi_lines) == 1:
        d.text((16, 160), vi_lines[0], font=_W_FONT_VI, fill=cfg["vi_fg"])
    elif len(vi_lines) >= 2:
        d.text((16, 151), vi_lines[0], font=_W_FONT_VI, fill=cfg["vi_fg"])
        d.text((16, 168), vi_lines[1], font=_W_FONT_VI, fill=cfg["vi_fg"])

    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
    return (w, buf.getvalue())


def _render_pack_batch(args: Tuple[str, List[Tuple[str, str, str, str, str, str, bool, bool]]]) -> Dict[str, Any]:
    """Render all words belonging to one pack hex (`00..ff`), write `.bin` & `.json`."""
    pack_hex, records = args
    bin_path = PACKS_DIR / f"{pack_hex}.bin"
    idx_path = IDX_DIR / f"{pack_hex}.json"

    idx_map: Dict[str, List[int]] = {}
    chunks: List[bytes] = []
    offset = 0
    for rec in records:
        w, webp_bytes = render_vocab_webp(rec)
        length = len(webp_bytes)
        idx_map[w] = [offset, length]
        chunks.append(webp_bytes)
        offset += length

    # Atomic write for .bin and .json
    tmp_bin = bin_path.with_suffix(".bin.tmp")
    with open(tmp_bin, "wb") as f:
        for c in chunks:
            f.write(c)
    os.replace(tmp_bin, bin_path)

    tmp_idx = idx_path.with_suffix(".json.tmp")
    tmp_idx.write_text(json.dumps(idx_map, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp_idx, idx_path)

    return {
        "pack_hex": pack_hex,
        "count": len(records),
        "bytes": offset,
    }


# =============================================================================
# Vocabulary Union Collector (100% Deduplicated across Shards + Idioms + 2027)
# =============================================================================
def collect_all_vocabulary(repo_root: Path) -> Dict[str, Dict[str, Any]]:
    vocab: Dict[str, Dict[str, Any]] = {}

    # 1. All 32 base dictionary shards (00.json .. 1f.json)
    shard_paths = sorted(glob.glob(str(repo_root / "data" / "dict" / "shards" / "*.json")))
    if len(shard_paths) != 32:
        raise RuntimeError(f"Expected 32 dictionary shards, found {len(shard_paths)}")
    for sp in shard_paths:
        data = json.loads(Path(sp).read_text(encoding="utf-8"))
        for k, v in data.items():
            if not isinstance(v, dict):
                continue
            w = str(v.get("w") or k).strip()
            if not w:
                continue
            vocab[w] = {
                "w": w,
                "py": str(v.get("py") or "").strip(),
                "vi": str(v.get("vi") or "").strip(),
                "rad": str(v.get("rad") or "").strip(),
                "hsk": str(v.get("hsk") or "").strip(),
                "cat": "",
                "is_idiom": False,
                "is_colloquial_2027": False,
            }

    # 2. All idioms (`data/dict_v8/idioms_dict.json` -> `entries`)
    idioms_path = repo_root / "data" / "dict_v8" / "idioms_dict.json"
    idioms_data = json.loads(idioms_path.read_text(encoding="utf-8"))
    for k, v in (idioms_data.get("entries") or {}).items():
        if not isinstance(v, dict):
            continue
        w = str(v.get("w") or k).strip()
        if not w:
            continue
        idiom_vi = str(v.get("fig_vi") or v.get("vi") or "").strip()
        idiom_py = str(v.get("py") or "").strip()
        if w in vocab:
            vocab[w]["is_idiom"] = True
            if not vocab[w]["vi"] and idiom_vi:
                vocab[w]["vi"] = idiom_vi
            if not vocab[w]["py"] and idiom_py:
                vocab[w]["py"] = idiom_py
        else:
            vocab[w] = {
                "w": w,
                "py": idiom_py,
                "vi": idiom_vi,
                "rad": "",
                "hsk": "",
                "cat": str(v.get("cat") or "").strip(),
                "is_idiom": True,
                "is_colloquial_2027": False,
            }

    # 3. All 2027 colloquialisms (`data/dict_v8/colloquial_2027.json` -> `curated` + `mined_colloquial`)
    col_path = repo_root / "data" / "dict_v8" / "colloquial_2027.json"
    col_data = json.loads(col_path.read_text(encoding="utf-8"))
    for section in ("curated", "mined_colloquial"):
        for k, v in (col_data.get(section) or {}).items():
            if not isinstance(v, dict):
                continue
            w = str(v.get("w") or k).strip()
            if not w:
                continue
            col_vi = str(v.get("vi") or "").strip()
            col_py = str(v.get("py") or "").strip()
            col_cat = str(v.get("cat") or "").strip()
            if w in vocab:
                vocab[w]["is_colloquial_2027"] = True
                if col_cat:
                    vocab[w]["cat"] = col_cat
                if not vocab[w]["vi"] and col_vi:
                    vocab[w]["vi"] = col_vi
                if not vocab[w]["py"] and col_py:
                    vocab[w]["py"] = col_py
            else:
                vocab[w] = {
                    "w": w,
                    "py": col_py,
                    "vi": col_vi,
                    "rad": "",
                    "hsk": "",
                    "cat": col_cat,
                    "is_idiom": False,
                    "is_colloquial_2027": True,
                }

    return vocab


def build_all_packs(workers: int, sample_dir: Optional[Path] = None) -> Dict[str, Any]:
    t0 = time.perf_counter()
    PACKS_DIR.mkdir(parents=True, exist_ok=True)
    IDX_DIR.mkdir(parents=True, exist_ok=True)

    print("[build] Collecting complete deduplicated vocabulary union...", flush=True)
    vocab = collect_all_vocabulary(REPO_ROOT)
    print(f"[build] Total unique entries: {len(vocab):,}", flush=True)

    buckets: Dict[str, List[Tuple[str, str, str, str, str, str, bool, bool]]] = {f"{i:02x}": [] for i in range(256)}
    theme_counts: Counter = Counter()
    sample_by_theme: Dict[str, Tuple[str, str, str, str, str, str, bool, bool]] = {}

    for w in sorted(vocab.keys()):
        entry = vocab[w]
        theme = classify_theme(entry)
        theme_counts[theme] += 1
        rec = (
            w,
            entry["py"],
            entry["vi"],
            entry["hsk"],
            theme,
            THEMES[theme]["label"],
            bool(entry["is_idiom"]),
            bool(entry["is_colloquial_2027"]),
        )
        pack_hex = fnv1a_pack_hex(w)
        buckets[pack_hex].append(rec)
        if theme not in sample_by_theme and (len(w) in (2, 4) or theme == "calligraphy_classic"):
            sample_by_theme[theme] = rec

    # Fill any remaining sample theme
    for w, entry in vocab.items():
        if len(sample_by_theme) >= len(THEMES):
            break
        theme = classify_theme(entry)
        if theme not in sample_by_theme:
            sample_by_theme[theme] = (
                w, entry["py"], entry["vi"], entry["hsk"], theme,
                THEMES[theme]["label"], bool(entry["is_idiom"]), bool(entry["is_colloquial_2027"]),
            )

    tasks = [(f"{i:02x}", buckets[f"{i:02x}"]) for i in range(256)]
    print(f"[build] Rendering {len(vocab):,} 320x200 WebP cards into 256 packs across {workers} CPU workers...", flush=True)

    total_words = 0
    total_webp_bytes = 0
    done_packs = 0

    with concurrent.futures.ProcessPoolExecutor(max_workers=workers, initializer=_init_render_worker) as ex:
        for res in ex.map(_render_pack_batch, tasks, chunksize=2):
            done_packs += 1
            total_words += res["count"]
            total_webp_bytes += res["bytes"]
            if done_packs % 32 == 0 or done_packs == 256:
                elapsed = time.perf_counter() - t0
                rate = total_words / max(0.01, elapsed)
                print(
                    f"[build] Packs {done_packs:3d}/256 | words={total_words:,} | "
                    f"size={total_webp_bytes / (1024 * 1024):.1f} MB | {rate:,.0f} img/s | {elapsed:.1f}s",
                    flush=True,
                )

    if sample_dir is not None:
        sample_dir.mkdir(parents=True, exist_ok=True)
        _init_render_worker()
        for theme, rec in sorted(sample_by_theme.items()):
            w_str, raw_webp = render_vocab_webp(rec)
            (sample_dir / f"sample_{theme}.webp").write_bytes(raw_webp)
        print(f"[build] Wrote {len(sample_by_theme)} theme sample WebP previews to {sample_dir}", flush=True)

    manifest = {
        "version": "8.0.0",
        "format": "webp",
        "dimensions": f"{IMG_W}x{IMG_H}",
        "pack_count": 256,
        "total_words": total_words,
        "total_webp_bytes": total_webp_bytes,
        "total_pack_mb": round(total_webp_bytes / (1024 * 1024), 2),
        "avg_webp_bytes": round(total_webp_bytes / max(1, total_words), 1),
        "theme_counts": dict(sorted(theme_counts.items())),
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    tmp_manifest = MANIFEST_PATH.with_suffix(".json.tmp")
    tmp_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_manifest, MANIFEST_PATH)

    elapsed_total = time.perf_counter() - t0
    print(
        f"[build] DONE in {elapsed_total:.1f}s | {total_words:,} words | "
        f"{manifest['total_pack_mb']:.2f} MB total | avg {manifest['avg_webp_bytes']:.0f} B/img",
        flush=True,
    )
    return manifest


# =============================================================================
# Fast Parallel Cloudflare R2 Uploader (Wrangler Direct Node + Resumable State)
# =============================================================================
def discover_wrangler_cmd() -> List[str]:
    """Locate cached `wrangler/bin/wrangler.js` directly to eliminate `npx` startup overhead."""
    candidate_roots: List[Path] = []
    try:
        r = subprocess.run(["npm", "config", "get", "cache"], capture_output=True, text=True, timeout=10, shell=True)
        cache_dir = r.stdout.strip()
        if cache_dir and os.path.isdir(cache_dir):
            candidate_roots.append(Path(cache_dir) / "_npx")
    except Exception:
        pass
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        candidate_roots.append(Path(local_app) / "npm-cache" / "_npx")

    found_bins: List[Path] = []
    for root in candidate_roots:
        if root.is_dir():
            for p in root.glob("*/node_modules/wrangler/bin/wrangler.js"):
                if p.is_file():
                    found_bins.append(p)
    if found_bins:
        found_bins.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        node_exe = shutil.which("node") or "node"
        return [node_exe, str(found_bins[0])]

    wrangler_exe = shutil.which("wrangler")
    if wrangler_exe:
        return [wrangler_exe]
    npx_exe = shutil.which("npx") or "npx"
    return [npx_exe, "wrangler"]


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 18)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _load_upload_state() -> Dict[str, Any]:
    if UPLOAD_STATE_PATH.is_file():
        try:
            data = json.loads(UPLOAD_STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("uploaded"), dict):
                return data
        except Exception:
            pass
    return {"bucket": DEFAULT_BUCKET, "updated_at": "", "uploaded": {}}


def _save_upload_state_atomic(state: Dict[str, Any]) -> None:
    UPLOAD_STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    state["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    tmp = UPLOAD_STATE_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, UPLOAD_STATE_PATH)


def upload_all_packs_to_r2(bucket: str, upload_workers: int) -> None:
    if not MANIFEST_PATH.is_file():
        raise FileNotFoundError(f"Missing manifest: {MANIFEST_PATH}. Run --build-only first.")

    wrangler_cmd = discover_wrangler_cmd()
    print(f"[upload] Using Wrangler command: {' '.join(wrangler_cmd)}", flush=True)

    # Collect all 513 files: 256 idx/*.json, 256 packs/*.bin, and manifest.json LAST so stats reflect full upload
    upload_plan: List[Tuple[str, Path, str]] = []
    for i in range(256):
        hx = f"{i:02x}"
        idx_file = IDX_DIR / f"{hx}.json"
        bin_file = PACKS_DIR / f"{hx}.bin"
        if not idx_file.is_file() or not bin_file.is_file():
            raise FileNotFoundError(f"Missing pack/idx pair for shard {hx}")
        upload_plan.append((f"idx/{hx}.json", idx_file, "application/json"))
        upload_plan.append((f"packs/{hx}.bin", bin_file, "application/octet-stream"))
    upload_plan.append(("manifest.json", MANIFEST_PATH, "application/json"))

    state = _load_upload_state()
    uploaded_map: Dict[str, Dict[str, Any]] = state["uploaded"]

    # Determine which files actually need upload (resume-safe by SHA-256)
    pending: List[Tuple[str, Path, str, str, int]] = []
    skipped = 0
    for key, path, mime in upload_plan:
        size = path.stat().st_size
        digest = _file_sha256(path)
        prev = uploaded_map.get(key)
        if prev and prev.get("sha256") == digest and prev.get("size") == size:
            skipped += 1
        else:
            pending.append((key, path, mime, digest, size))

    print(
        f"[upload] Target bucket={bucket} | total={len(upload_plan)} | already_uploaded={skipped} | pending={len(pending)} | workers={upload_workers}",
        flush=True,
    )
    if not pending:
        print("[upload] All 513 objects already up-to-date in R2.", flush=True)
        return

    # Separate manifest.json so it uploads after all 512 shard files succeed
    manifest_items = [item for item in pending if item[0] == "manifest.json"]
    shard_items = [item for item in pending if item[0] != "manifest.json"]

    child_env = os.environ.copy()
    child_env["WRANGLER_HIDE_BANNER"] = "true"
    child_env["NO_COLOR"] = "1"
    state_lock = threading.Lock()
    t0 = time.perf_counter()
    completed = 0
    failed: List[Tuple[str, str]] = []

    def _upload_one(item: Tuple[str, Path, str, str, int]) -> Tuple[str, bool, str]:
        key, path, mime, digest, size = item
        cmd = [
            *wrangler_cmd,
            "r2",
            "object",
            "put",
            f"{bucket}/{key}",
            "--config",
            str(REPO_ROOT / "cloudflare" / "wrangler.toml"),
            "--file",
            str(path),
            "--remote",
            "--content-type",
            mime,
        ]
        last_err = ""
        for attempt in range(1, 4):
            try:
                proc = subprocess.run(
                    cmd,
                    cwd=str(REPO_ROOT / "cloudflare"),
                    env=child_env,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=90,
                )
                if proc.returncode == 0:
                    with state_lock:
                        uploaded_map[key] = {
                            "sha256": digest,
                            "size": size,
                            "uploaded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                        }
                    return (key, True, "")
                # Sanitize output so no accidental headers/tokens are ever printed
                err_lines = [ln.strip() for ln in (proc.stderr or proc.stdout).splitlines() if ln.strip()]
                last_err = f"rc={proc.returncode}: {(err_lines[-1] if err_lines else 'unknown')[:160]}"
            except subprocess.TimeoutExpired:
                last_err = "timeout(90s)"
            except Exception as exc:
                last_err = str(exc)[:160]
            if attempt < 3:
                time.sleep(1.5 * attempt)
        return (key, False, last_err)

    def _run_batch(items: List[Tuple[str, Path, str, str, int]], max_w: int) -> None:
        nonlocal completed
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_w) as ex:
            futs = [ex.submit(_upload_one, it) for it in items]
            for fut in concurrent.futures.as_completed(futs):
                key, ok, err = fut.result()
                completed += 1
                if not ok:
                    failed.append((key, err))
                    print(f"[upload] FAILED {key}: {err}", flush=True)
                if completed % 25 == 0 or completed == len(pending):
                    with state_lock:
                        _save_upload_state_atomic(state)
                    elapsed = time.perf_counter() - t0
                    rate = completed / max(0.01, elapsed)
                    print(
                        f"[upload] Progress {completed}/{len(pending)} (total {skipped + completed}/{len(upload_plan)}) | "
                        f"failed={len(failed)} | {rate:.2f} obj/s | {elapsed:.1f}s",
                        flush=True,
                    )

    if shard_items:
        _run_batch(shard_items, upload_workers)
    if manifest_items and not failed:
        _run_batch(manifest_items, 1)

    _save_upload_state_atomic(state)
    if failed:
        raise RuntimeError(f"R2 upload finished with {len(failed)} failures (re-run with --upload-only to resume).")
    print(f"[upload] SUCCESS: All {len(upload_plan)} objects uploaded to R2 bucket '{bucket}' in {time.perf_counter() - t0:.1f}s!", flush=True)


def _ensure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def main() -> int:
    _ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description="Build & upload HanCidian v8.0.0 100% WebP Vault to Cloudflare R2")
    parser.add_argument("--build-only", action="store_true", help="Only build 256 WebP packs locally")
    parser.add_argument("--upload-only", action="store_true", help="Only upload already-built packs to R2")
    parser.add_argument("--workers", type=int, default=min(16, os.cpu_count() or 8), help="CPU worker processes for build")
    parser.add_argument("--upload-workers", type=int, default=12, help="Parallel R2 upload threads")
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help="Cloudflare R2 bucket name")
    parser.add_argument("--sample-dir", default="", help="Optional directory to save 16 sample theme WebP previews")
    args = parser.parse_args()

    if args.build_only and args.upload_only:
        parser.error("Cannot specify both --build-only and --upload-only")

    sample_path = Path(args.sample_dir) if args.sample_dir else None

    if not args.upload_only:
        build_all_packs(workers=max(1, args.workers), sample_dir=sample_path)
    if not args.build_only:
        upload_all_packs_to_r2(bucket=args.bucket, upload_workers=max(1, args.upload_workers))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
