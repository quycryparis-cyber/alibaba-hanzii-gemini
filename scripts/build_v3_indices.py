#!/usr/bin/env python3
"""
AlibabaHanziiGemini v3.0.0 — Offline Index & Bidirectional S2T/T2S Builder
Pure Python 3.12 stdlib (0 external dependencies).

Generates:
  1. data/dict/search_index_ext.json  (exact 24,000 remaining words, 4-col minified [w, py, hv, vi])
  2. data/dict/s2t_map.json           (<= 130 KB minified, 4 independent tables:
                                       s2t_chars, s2t_phrases, t2s_chars, t2s_phrases)
  3. data/dict/meta.json              (keeps version="2.0.0" until B4; adds ext/s2t fields & exact total_bytes)

Read-only inputs:
  - data/dict/shards/00.json .. 1f.json  (72,000 entries, untouched)
  - data/dict/search_index.json          (48,000 entries, untouched)
  - data/dict/curated_rich.json          (for verification only)
  - src/services/homework_ai.js          (for 7-passage S2T/T2S regression check only)
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DICT_DIR = ROOT_DIR / "data" / "dict"
SHARDS_DIR = DICT_DIR / "shards"
SEARCH_INDEX_PATH = DICT_DIR / "search_index.json"
SEARCH_INDEX_EXT_PATH = DICT_DIR / "search_index_ext.json"
S2T_MAP_PATH = DICT_DIR / "s2t_map.json"
META_PATH = DICT_DIR / "meta.json"
CURATED_PATH = DICT_DIR / "curated_rich.json"
HOMEWORK_AI_PATH = ROOT_DIR / "src" / "services" / "homework_ai.js"

MAX_TOTAL_BYTES = 45_000_000
MAX_SINGLE_FILE_BYTES = 5_000_000
MAX_S2T_MAP_BYTES = 130_000
EXPECTED_TOTAL_ENTRIES = 72_000
EXPECTED_PRIMARY_INDEX = 48_000
EXPECTED_EXT_INDEX = 24_000

# Mandatory char-level S2T defaults (majority-safe & brand/unit-safe)
MANDATORY_S2T_CHARS: dict[str, str] = {
    "里": "里",
    "面": "面",
    "干": "干",
    "后": "後",
    "发": "發",
    "台": "台",
    "制": "制",
    "复": "復",
    "钟": "鐘",
}

# Noisy/ambiguous shard tr overrides that MUST NOT leak into s2t_phrases
SHARD_NOISE_PHRASE_BLOCKLIST: set[str] = {
    "面子",
    "下面",
    "面板",
    "面的",
    "光面",
    "面皮",
    "台风",
    "台湾",
    "台北",
    "台中",
    "台南",
    "台东",
    "台胞",
    "台媒",
    "平台",
    "复习",
    "松滋",
    "石松",
    "村里",
    "发面",
    "面体",
}

# Curated high-precision S2T phrase table (overrides shard noise & adds 75+ locative ...里->...裡)
CURATED_S2T_OVERRIDES: dict[str, str] = {
    # Brand & proper nouns / units / measurements (MUST preserve 里, 松, 台, 面, 干, 后)
    "阿里巴巴": "阿里巴巴",
    "松花江": "松花江",
    "松花江里": "松花江裡",
    "公里": "公里",
    "一里": "一里",
    "十里": "十里",
    "百里": "百里",
    "千里": "千里",
    "万里": "萬里",
    "英里": "英里",
    "海里": "海里",
    "华里": "華里",
    "市里": "市裡",
    "里程": "里程",
    "里程碑": "里程碑",
    "卡路里": "卡路里",
    "马德里": "馬德里",
    "密苏里": "密蘇里",
    "居里": "居里",
    "哈里": "哈里",
    "萨里": "薩里",
    "邻里": "鄰里",
    "故里": "故里",
    "乡里": "鄉里",
    "里人": "里人",
    "里谚": "里諺",
    "松树": "松樹",
    "松鼠": "松鼠",
    "松柏": "松柏",
    "松子": "松子",
    "松果": "松果",
    "松林": "松林",
    "松针": "松針",
    # Locative ...里 -> ...裡 (80+ high-frequency locative compounds)
    "里面": "裡面",
    "里头": "裡頭",
    "里边": "裡邊",
    "里外": "裡外",
    "里子": "裡子",
    "里手": "裡手",
    "表里": "表裡",
    "内里": "內裡",
    "暗里": "暗裡",
    "暗地里": "暗地裡",
    "就里": "就裡",
    "封里": "封裡",
    "衬里": "襯裡",
    "这里": "這裡",
    "那里": "那裡",
    "哪里": "哪裡",
    "家里": "家裡",
    "家里人": "家裡人",
    "心里": "心裡",
    "心里话": "心裡話",
    "心里头": "心裡頭",
    "手里": "手裡",
    "屋里": "屋裡",
    "城里": "城裡",
    "城里人": "城裡人",
    "村里": "村裡",
    "村里人": "村裡人",
    "夜里": "夜裡",
    "日里": "日裡",
    "平日里": "平日裡",
    "嘴里": "嘴裡",
    "眼里": "眼裡",
    "眼睛里": "眼睛裡",
    "怀里": "懷裡",
    "脑子里": "腦子裡",
    "店里": "店裡",
    "车里": "車裡",
    "楼里": "樓裡",
    "房里": "房裡",
    "房间里": "房間裡",
    "包里": "包裡",
    "钱包里": "錢包裡",
    "袋里": "袋裡",
    "袋子里": "袋子裡",
    "口袋里": "口袋裡",
    "兜里": "兜裡",
    "碗里": "碗裡",
    "锅里": "鍋裡",
    "盆里": "盆裡",
    "瓶里": "瓶裡",
    "杯里": "杯裡",
    "杯子里": "杯子裡",
    "盒子里": "盒子裡",
    "箱子里": "箱子裡",
    "抽屉里": "抽屜裡",
    "柜里": "櫃裡",
    "桌里": "桌裡",
    "床里": "床裡",
    "被窝里": "被窩裡",
    "水里": "水裡",
    "土里": "土裡",
    "地里": "地裡",
    "田里": "田裡",
    "山里": "山裡",
    "林里": "林裡",
    "江里": "江裡",
    "河里": "河裡",
    "湖里": "湖裡",
    "池里": "池裡",
    "井里": "井裡",
    "梦里": "夢裡",
    "画里": "畫裡",
    "书里": "書裡",
    "话里": "話裡",
    "词里": "詞裡",
    "句里": "句裡",
    "中文里": "中文裡",
    "数字里": "數字裡",
    "文化里": "文化裡",
    "茶文化里": "茶文化裡",
    "作文里": "作文裡",
    "生词本里": "生詞本裡",
    "例句里": "例句裡",
    "班里": "班裡",
    "校里": "校裡",
    "学校里": "學校裡",
    "院里": "院裡",
    "省里": "省裡",
    "国里": "國裡",
    "城市里": "城市裡",
    "大城市里": "大城市裡",
    "生活里": "生活裡",
    "巷里": "巷裡",
    "巷子里": "巷子裡",
    "街里": "街裡",
    "园里": "園裡",
    "花园里": "花園裡",
    "公园里": "公園裡",
    "厂里": "廠裡",
    "场里": "場裡",
    "厅里": "廳裡",
    "室里": "室裡",
    "办公室里": "辦公室裡",
    "公司里": "公司裡",
    "馆里": "館裡",
    "铺里": "鋪裡",
    "厨房里": "廚房裡",
    "冰箱里": "冰箱裡",
    "手机里": "手機裡",
    "电脑里": "電腦裡",
    "微信里": "微信裡",
    "群里": "群裡",
    "网里": "網裡",
    "衣服里": "衣服裡",
    "袖里": "袖裡",
    "窝里": "窩裡",
    "洞里": "洞裡",
    "》里": "》裡",
    "”里": "”裡",
    "」里": "」裡",
    "）里": "）裡",
    # 面 vs 麵
    "面子": "面子",
    "下面": "下面",
    "上面": "上面",
    "前面": "前面",
    "后面": "後面",
    "对面": "對面",
    "表面": "表面",
    "桌面": "桌面",
    "画面": "畫面",
    "界面": "界面",
    "页面": "頁面",
    "面板": "面板",
    "方面": "方面",
    "全面": "全面",
    "书面": "書面",
    "见面": "見面",
    "当面": "當面",
    "面对": "面對",
    "面临": "面臨",
    "面试": "面試",
    "面积": "面積",
    "面貌": "面貌",
    "面孔": "面孔",
    "面条": "麵條",
    "面条儿": "麵條兒",
    "方便面": "方便麵",
    "面包": "麵包",
    "面包车": "麵包車",
    "拉面": "拉麵",
    "牛肉面": "牛肉麵",
    "面粉": "麵粉",
    "泡面": "泡麵",
    "炒面": "炒麵",
    "汤面": "湯麵",
    "拌面": "拌麵",
    "挂面": "掛麵",
    "凉面": "涼麵",
    "冷面": "冷麵",
    "干面": "乾麵",
    "意面": "意麵",
    "面食": "麵食",
    "面团": "麵團",
    "面筋": "麵筋",
    "面线": "麵線",
    "面点": "麵點",
    "面糊": "麵糊",
    "面饼": "麵餅",
    "米面": "米麵",
    "白面": "白麵",
    "素面": "素麵",
    "和面": "和麵",
    "发面": "發麵",
    # 台 vs 颱 / 檯 / 臺
    "台风": "颱風",
    "台湾": "台灣",
    "台北": "台北",
    "台中": "台中",
    "台南": "台南",
    "台东": "台東",
    "平台": "平台",
    "舞台": "舞臺",
    "阳台": "陽臺",
    "电台": "電臺",
    "电视台": "電視臺",
    "前台": "前臺",
    "后台": "後臺",
    "柜台": "櫃檯",
    "台灯": "檯燈",
    "台布": "檯布",
    "球台": "球檯",
    # 发 (發 vs 髮)
    "头发": "頭髮",
    "理发": "理髮",
    "美发": "美髮",
    "白发": "白髮",
    "黑发": "黑髮",
    "长发": "長髮",
    "短发": "短髮",
    "染发": "染髮",
    "洗发": "洗髮",
    "假发": "假髮",
    "卷发": "捲髮",
    "毛发": "毛髮",
    "脱发": "脫髮",
    "发型": "髮型",
    "发廊": "髮廊",
    "发夹": "髮夾",
    "发卡": "髮卡",
    "发丝": "髮絲",
    "出发": "出發",
    "发货": "發貨",
    "发展": "發展",
    "发现": "發現",
    "发财": "發財",
    "发音": "發音",
    "发送": "發送",
    "发票": "發票",
    "发烧": "發燒",
    "发表": "發表",
    # 干 (干 vs 乾 vs 幹)
    "乾隆": "乾隆",
    "乾坤": "乾坤",
    "若干": "若干",
    "干扰": "干擾",
    "干涉": "干涉",
    "干预": "干預",
    "相干": "相干",
    "干戈": "干戈",
    "干净": "乾淨",
    "干燥": "乾燥",
    "饼干": "餅乾",
    "干杯": "乾杯",
    "干脆": "乾脆",
    "干旱": "乾旱",
    "干枯": "乾枯",
    "干涸": "乾涸",
    "干货": "乾貨",
    "干果": "乾果",
    "干粮": "乾糧",
    "干洗": "乾洗",
    "干电池": "乾電池",
    "晒干": "曬乾",
    "烘干": "烘乾",
    "擦干": "擦乾",
    "晾干": "晾乾",
    "吹干": "吹乾",
    "干活": "幹活",
    "干部": "幹部",
    "骨干": "骨幹",
    "干嘛": "幹嘛",
    "干什么": "幹什麼",
    "干事": "幹事",
    "干劲": "幹勁",
    "干练": "幹練",
    "能干": "能幹",
    "才干": "才幹",
    "实干": "實幹",
    "苦干": "苦幹",
    "大干": "大幹",
    "树干": "樹幹",
    "躯干": "軀幹",
    "主干": "主幹",
    "干线": "幹線",
    "干道": "幹道",
    "干掉": "幹掉",
    "白干": "白幹",
    # 后 (後 vs 后)
    "皇后": "皇后",
    "王后": "王后",
    "太后": "太后",
    "天后": "天后",
    "以后": "以後",
    "后来": "後來",
    "然后": "然後",
    "最后": "最後",
    "之后": "之後",
    "背后": "背後",
    "前后": "前後",
    "今后": "今後",
    # 复 (復 vs 複)
    "复原": "復原",
    "恢复": "恢復",
    "复兴": "復興",
    "复活": "復活",
    "复古": "復古",
    "复杂": "複雜",
    "复习": "複習",
    "重复": "重複",
    "复制": "複製",
    "复合": "複合",
    "复数": "複數",
    "复印": "複印",
    "复试": "複試",
    "复查": "複查",
    "复审": "複審",
    # 钟 & 表 (鐘/鍾, 表/錶)
    "钟表": "鐘錶",
    "手表": "手錶",
    "怀表": "懷錶",
    "腕表": "腕錶",
    "表示": "表示",
    "表达": "表達",
    "表现": "表現",
    "表演": "表演",
    "代表": "代表",
    "钟爱": "鍾愛",
    "钟情": "鍾情",
    # 只 (只 vs 隻)
    "一只": "一隻",
    "两只": "兩隻",
    "三只": "三隻",
    "几只": "幾隻",
    "每只": "每隻",
    "船只": "船隻",
    "舰只": "艦隻",
    "只身": "隻身",
    "只有": "只有",
    "只要": "只要",
    "只是": "只是",
    "只见": "只見",
    "只好": "只好",
    "只能": "只能",
    # 松 (松 vs 鬆) & 游 (游 vs 遊) & 周 (周 vs 週)
    "轻松": "輕鬆",
    "放松": "放鬆",
    "宽松": "寬鬆",
    "松散": "鬆散",
    "松软": "鬆軟",
    "松弛": "鬆弛",
    "松懈": "鬆懈",
    "松动": "鬆動",
    "松开": "鬆開",
    "松手": "鬆手",
    "松饼": "鬆餅",
    "游泳": "游泳",
    "上游": "上游",
    "下游": "下游",
    "中游": "中游",
    "旅游": "旅遊",
    "游客": "遊客",
    "游览": "遊覽",
    "游戏": "遊戲",
    "周末": "週末",
    "周边": "週邊",
    "周年": "週年",
    "周期": "週期",
}

# Archaic reverse-maps in shards where the "traditional" char is actually a normal Simplified char
T2S_IGNORE_SHARD_CHARS: set[str] = {
    "榜",  # 榜 appears 16x as 榜 vs 1x 搒
    "覆",  # 覆 appears 18x as 覆 (覆盖/颠覆) vs 4x 复 (handled in t2s_phrases)
    "藉",  # 藉 appears 9x as 藉 (慰藉/狼藉) vs 2x 借 (handled in t2s_phrases)
    "彷",  # 彷 appears 3x as 彷 (彷徨) vs 1x 仿
    "祇",  # 祇 appears 3x as 祇 vs 1x 只
    "脩",  # 脩 appears 2x as 脩 vs 1x 修
    "槃",  # 槃 appears 2x as 槃 vs 1x 盘
    "捱",  # 捱 appears 2x as 捱 vs 1x 挨
    "劄",  # 劄 appears 2x as 劄 vs 1x 札
}

# Mandatory T2S character overrides (locks all 11 shard collisions + essential/variant Traditional chars)
T2S_CHAR_OVERRIDES: dict[str, str] = {
    # 11 T2S collisions locked deterministically
    "餘": "余",
    "參": "参",
    "麼": "么",
    "鏇": "旋",
    "諮": "咨",
    "靦": "腼",
    "殽": "肴",
    "讎": "仇",
    "乹": "干",
    "讌": "宴",
    "妳": "你",
    # Essential core Traditional -> Simplified guarantees
    "學": "学",
    "習": "习",
    "應": "应",
    "縫": "缝",
    "採": "采",
    "購": "购",
    "髮": "发",
    "髪": "发",  # U+9AEA variant
    "發": "发",
    "麵": "面",
    "麪": "面",
    "裡": "里",
    "裏": "里",
    "幹": "干",
    "乾": "干",
    "後": "后",
    "複": "复",
    "復": "复",
    "臺": "台",
    "檯": "台",
    "颱": "台",
    "隻": "只",
    "錶": "表",
    "鐘": "钟",
    "鍾": "钟",
    "鬆": "松",
    "著": "着",
    # Common Traditional variants sometimes absent from shard pairs
    "爲": "为",
    "衆": "众",
    "羣": "群",
    "峯": "峰",
    "牀": "床",
    "綫": "线",
    "喫": "吃",
    "迴": "回",
    "啓": "启",
    "眞": "真",
    "敎": "教",
    "旣": "既",
    "槪": "概",
    "歎": "叹",
    "汙": "污",
    "敍": "叙",
    "擡": "抬",
    "週": "周",
    "嚮": "向",
    "佔": "占",
    "準": "准",
    "衛": "卫",
    "貨": "货",
    "價": "价",
    "報": "报",
    "樣": "样",
    "關": "关",
    "廣": "广",
    "東": "东",
    "車": "车",
    "馬": "马",
    "風": "风",
    "雲": "云",
    "電": "电",
    "網": "网",
    "書": "书",
    "畫": "画",
    "語": "语",
    "話": "话",
    "說": "说",
    "請": "请",
    "謝": "谢",
    "買": "买",
    "賣": "卖",
    "錢": "钱",
    "銀": "银",
    "銀行": None,  # placeholder filtered below (keep only len==1 in t2s_chars)
}
# Clean out any accidental non-1-char entry
T2S_CHAR_OVERRIDES = {k: v for k, v in T2S_CHAR_OVERRIDES.items() if len(k) == 1 and isinstance(v, str) and len(v) == 1 and k != v}

# Curated T2S phrase disambiguation & collision overrides (11+ collisions + protective Simplified forms)
CURATED_T2S_PHRASES: dict[str, str] = {
    # Pronouns & collisions
    "妳": "你",
    "妳好": "你好",
    "妳們": "你们",
    "妳的": "你的",
    # Preserve 乾 in Qianlong / Qiankun (do NOT turn into 干隆!)
    "乾隆": "乾隆",
    "乾坤": "乾坤",
    "乾卦": "乾卦",
    "乾清宮": "乾清宫",
    # Preserve 著 in 著名/著作/显著 etc. (counterbalances t2s_chars['著']='着')
    "著名": "著名",
    "著作": "著作",
    "顯著": "显著",
    "原著": "原著",
    "名著": "名著",
    "專著": "专著",
    "著稱": "著称",
    "著者": "著者",
    "著述": "著述",
    "編著": "编著",
    "合著": "合著",
    "土著": "土著",
    "卓著": "卓著",
    "昭著": "昭著",
    # 覆 -> 复 only in specific words
    "答覆": "答复",
    "反覆": "反复",
    "批覆": "批复",
    "回覆": "回复",
    # 藉 -> 借 only in specific words
    "憑藉": "凭借",
    "藉口": "借口",
    # 瞭 -> 瞭 vs 了
    "瞭望": "瞭望",
    "瞭解": "了解",
    "明瞭": "明了",
    "一目瞭然": "一目了然",
    # High-frequency Traditional compounds & variants
    "鬆餅": "松饼",
    "輕鬆": "轻松",
    "放鬆": "放松",
    "鐘錶": "钟表",
    "手錶": "手表",
    "麵條": "面条",
    "方便麵": "方便面",
    "麵包": "面包",
    "拉麵": "拉面",
    "牛肉麵": "牛肉面",
    "麵粉": "面粉",
    "頭髪": "头发",
    "頭髮": "头发",
    "理髮": "理发",
    "美髮": "美发",
    "臺灣": "台湾",
    "臺北": "台北",
    "颱風": "台风",
    "平臺": "平台",
    "櫃檯": "柜台",
    "檯燈": "台灯",
    "餘額": "余额",
    "多餘": "多余",
    "參加": "参加",
    "參考": "参考",
    "什麼": "什么",
    "怎麼": "怎么",
    "這麼": "这么",
    "那麼": "那么",
    "諮詢": "咨询",
    "靦腆": "腼腆",
    "報讎": "报仇",
    "讎敵": "仇敌",
    "讌會": "宴会",
    "佳殽": "佳肴",
    "鏇轉": "旋转",
    "供應商": "供应商",
    "學習": "学习",
    "採購": "采购",
    "裁縫": "裁缝",
    "發貨": "发货",
    "報價": "报价",
    "樣品": "样品",
    "清關": "清关",
    "哪裡": "哪里",
    "哪裏": "哪里",
    "這裡": "这里",
    "這裏": "这里",
    "那裡": "那里",
    "那裏": "那里",
    "裡面": "里面",
    "裏面": "里面",
}


def load_all_shards() -> dict[str, dict[str, Any]]:
    all_entries: dict[str, dict[str, Any]] = {}
    for i in range(32):
        shard_path = SHARDS_DIR / f"{i:02x}.json"
        if not shard_path.exists():
            raise FileNotFoundError(f"Missing shard: {shard_path}")
        with shard_path.open("r", encoding="utf-8") as fh:
            shard_data = json.load(fh)
        all_entries.update(shard_data)
    return all_entries


def build_search_index_ext(
    all_entries: dict[str, dict[str, Any]],
    primary_index: list[list[Any]],
) -> list[list[str]]:
    primary_words = {row[0] for row in primary_index if isinstance(row, list) and row}
    if len(primary_index) != EXPECTED_PRIMARY_INDEX or len(primary_words) != EXPECTED_PRIMARY_INDEX:
        raise ValueError(
            f"Expected {EXPECTED_PRIMARY_INDEX} unique words in search_index.json, "
            f"got len={len(primary_index)}, unique={len(primary_words)}"
        )

    ext_entries = [entry for w, entry in all_entries.items() if w not in primary_words]
    ext_entries.sort(key=lambda e: (int(e.get("rank") or 999999), str(e.get("w") or "")))

    ext_rows: list[list[str]] = [
        [
            str(e.get("w") or ""),
            str(e.get("py") or ""),
            str(e.get("hv") or ""),
            str(e.get("vi") or ""),
        ]
        for e in ext_entries
    ]

    if len(ext_rows) != EXPECTED_EXT_INDEX:
        raise ValueError(f"Expected exactly {EXPECTED_EXT_INDEX} ext rows, got {len(ext_rows)}")

    ext_words = {row[0] for row in ext_rows}
    if len(ext_words) != EXPECTED_EXT_INDEX:
        raise ValueError(f"Duplicate words inside search_index_ext: unique={len(ext_words)}")
    if primary_words & ext_words:
        raise ValueError(f"Overlap between search_index and search_index_ext: {len(primary_words & ext_words)}")
    if (primary_words | ext_words) != set(all_entries.keys()):
        raise ValueError("Union of search_index + search_index_ext does not match 32 shards 1:1")

    return ext_rows


def build_s2t_map(all_entries: dict[str, dict[str, Any]]) -> dict[str, dict[str, str]]:
    s2t_all: dict[str, Counter[str]] = defaultdict(Counter)
    t2s_diff: dict[str, Counter[str]] = defaultdict(Counter)

    for w, entry in all_entries.items():
        raw_tr = str(entry.get("tr") or "")
        tr = raw_tr if raw_tr else w
        if len(tr) != len(w):
            continue
        norm_tr = tr.replace("裏", "裡")
        for sc, tc in zip(w, norm_tr):
            s2t_all[sc][tc] += 1
        for sc, tc in zip(w, tr):
            if sc != tc:
                t2s_diff[tc][sc] += 1

    # 1. s2t_chars: true majority vote (including sc == sc) + mandatory overrides
    s2t_chars: dict[str, str] = {}
    for sc, cnt in sorted(s2t_all.items()):
        best_tc, _ = cnt.most_common(1)[0]
        if best_tc != sc:
            s2t_chars[sc] = best_tc

    for sc, tc in MANDATORY_S2T_CHARS.items():
        s2t_chars[sc] = tc

    # 2. s2t_phrases: genuine multi-char exceptions from shards + curated overrides
    s2t_phrases: dict[str, str] = {}
    for w, entry in sorted(all_entries.items()):
        if len(w) < 2 or w in SHARD_NOISE_PHRASE_BLOCKLIST:
            continue
        raw_tr = str(entry.get("tr") or "")
        tr = (raw_tr if raw_tr else w).replace("裏", "裡")
        if len(tr) != len(w):
            continue
        # Skip noisy 台->臺 on modern Taiwan/platform compounds unless explicitly curated
        if "台" in w and "臺" in tr and w not in CURATED_S2T_OVERRIDES:
            if w.startswith("台") and len(w) == 2 and w not in {"台词", "台灯", "台布"}:
                continue
        pred = "".join(s2t_chars.get(ch, ch) for ch in w)
        if pred != tr:
            s2t_phrases[w] = tr

    # Apply curated S2T overrides (always win; includes identity guards like 阿里巴巴->阿里巴巴)
    for simp, trad in CURATED_S2T_OVERRIDES.items():
        s2t_phrases[simp] = trad

    # 3. t2s_chars: full Traditional -> Simplified char table (>= 3,000 entries)
    t2s_chars: dict[str, str] = {}
    for tc, cnt in sorted(t2s_diff.items()):
        if tc in T2S_IGNORE_SHARD_CHARS:
            continue
        best_sc, _ = cnt.most_common(1)[0]
        if best_sc != tc:
            t2s_chars[tc] = best_sc

    for tc, sc in T2S_CHAR_OVERRIDES.items():
        t2s_chars[tc] = sc

    # 4. t2s_phrases: disambiguation & collision overrides
    t2s_phrases: dict[str, str] = dict(sorted(CURATED_T2S_PHRASES.items()))

    return {
        "s2t_chars": dict(sorted(s2t_chars.items())),
        "s2t_phrases": dict(sorted(s2t_phrases.items())),
        "t2s_chars": dict(sorted(t2s_chars.items())),
        "t2s_phrases": t2s_phrases,
    }


def _fmm_convert(text: str, chars_map: dict[str, str], phrases_map: dict[str, str], max_len: int = 8) -> str:
    out: list[str] = []
    n = len(text)
    i = 0
    while i < n:
        matched = False
        upper = min(max_len, n - i)
        for length in range(upper, 1, -1):
            chunk = text[i : i + length]
            if chunk in phrases_map:
                out.append(phrases_map[chunk])
                i += length
                matched = True
                break
        if not matched:
            ch = text[i]
            if ch in phrases_map and len(ch) == 1:
                out.append(phrases_map[ch])
            else:
                out.append(chars_map.get(ch, ch))
            i += 1
    return "".join(out)


def verify_s2t_and_t2s(s2t_map: dict[str, dict[str, str]]) -> None:
    sc = s2t_map["s2t_chars"]
    sp = s2t_map["s2t_phrases"]
    tc = s2t_map["t2s_chars"]
    tp = s2t_map["t2s_phrases"]

    # Mandatory char assertions
    for k, expected in [("里", "里"), ("面", "面"), ("干", "干"), ("后", "後"), ("发", "發"), ("台", "台")]:
        assert sc.get(k) == expected, f"s2t_chars[{k!r}] expected {expected!r}, got {sc.get(k)!r}"

    # Count locative ...里 -> ...裡 phrases
    locative_count = sum(1 for k, v in sp.items() if "里" in k and "裡" in v)
    assert locative_count >= 75, f"Expected >= 75 locative 里->裡 phrases, got {locative_count}"

    # Verify >= 3,000 t2s_chars
    assert len(tc) >= 3000, f"Expected >= 3000 t2s_chars, got {len(tc)}"

    # Mandatory S2T phrase assertions
    s2t_cases = [
        ("阿里巴巴", "阿里巴巴"),
        ("面子", "面子"),
        ("下面", "下面"),
        ("里面", "裡面"),
        ("这里", "這裡"),
        ("那里", "那裡"),
        ("哪里", "哪裡"),
        ("家里", "家裡"),
        ("心里", "心裡"),
        ("手里", "手裡"),
        ("屋里", "屋裡"),
        ("城里", "城裡"),
        ("村里", "村裡"),
        ("夜里", "夜裡"),
        ("嘴里", "嘴裡"),
        ("眼里", "眼裡"),
        ("店里", "店裡"),
        ("车里", "車裡"),
        ("楼里", "樓裡"),
        ("房里", "房裡"),
        ("包里", "包裡"),
        ("碗里", "碗裡"),
        ("水里", "水裡"),
        ("土里", "土裡"),
        ("梦里", "夢裡"),
        ("画里", "畫裡"),
        ("书里", "書裡"),
        ("班里", "班裡"),
        ("校里", "校裡"),
        ("院里", "院裡"),
        ("市里", "市裡"),
        ("省里", "省裡"),
        ("国里", "國裡"),
        ("公里", "公里"),
        ("十里", "十里"),
        ("万里", "萬里"),
        ("里程", "里程"),
        ("里程碑", "里程碑"),
        ("松花江", "松花江"),
        ("松花江里", "松花江裡"),
        ("台风", "颱風"),
        ("台湾", "台灣"),
        ("台北", "台北"),
        ("头发", "頭髮"),
        ("理发", "理髮"),
        ("美发", "美髮"),
        ("出发", "出發"),
        ("发货", "發貨"),
        ("发展", "發展"),
        ("发现", "發現"),
        ("面条", "麵條"),
        ("方便面", "方便麵"),
        ("面包", "麵包"),
        ("拉面", "拉麵"),
        ("牛肉面", "牛肉麵"),
        ("面粉", "麵粉"),
        ("干净", "乾淨"),
        ("干燥", "乾燥"),
        ("饼干", "餅乾"),
        ("干活", "幹活"),
        ("干部", "幹部"),
        ("骨干", "骨幹"),
        ("皇后", "皇后"),
        ("以后", "以後"),
        ("后来", "後來"),
        ("后面", "後面"),
        ("然后", "然後"),
        ("最后", "最後"),
        ("复原", "復原"),
        ("复杂", "複雜"),
        ("复习", "複習"),
        ("重复", "重複"),
        ("钟表", "鐘錶"),
        ("手表", "手錶"),
        ("表示", "表示"),
        ("表达", "表達"),
        ("一只", "一隻"),
        ("只有", "只有"),
        ("只要", "只要"),
        ("只是", "只是"),
        ("只见", "只見"),
        ("卡路里", "卡路里"),
        ("马德里", "馬德里"),
    ]
    for src, expected in s2t_cases:
        got = _fmm_convert(src, sc, sp)
        assert got == expected, f"S2T mismatch for {src}: expected {expected}, got {got}"

    # Mandatory T2S assertions
    t2s_cases = [
        ("學習", "学习"),
        ("供應商", "供应商"),
        ("縫", "缝"),
        ("採購", "采购"),
        ("頭髮", "头发"),
        ("頭髪", "头发"),
        ("發貨", "发货"),
        ("麵條", "面条"),
        ("裡面", "里面"),
        ("裏面", "里面"),
        ("乾淨", "干净"),
        ("幹活", "干活"),
        ("以後", "以后"),
        ("複雜", "复杂"),
        ("復原", "复原"),
        ("臺灣", "台湾"),
        ("檯燈", "台灯"),
        ("颱風", "台风"),
        ("一隻", "一只"),
        ("手錶", "手表"),
        ("鐘錶", "钟表"),
        ("鍾愛", "钟爱"),
        ("妳好", "你好"),
        ("乾隆", "乾隆"),
        ("鬆餅", "松饼"),
        ("著名", "著名"),
        ("排行榜", "排行榜"),
        ("覆蓋", "覆盖"),
    ]
    for src, expected in t2s_cases:
        got = _fmm_convert(src, tc, tp)
        assert got == expected, f"T2S mismatch for {src}: expected {expected}, got {got}"

    # Regression check across all 7 reading passages in src/services/homework_ai.js
    if HOMEWORK_AI_PATH.exists():
        hw_text = HOMEWORK_AI_PATH.read_text(encoding="utf-8")
        passages = re.findall(r"(?:title_cn|passage_cn):\s*\n?\s*'([^']+)'", hw_text)
        forbidden_substrings = ["阿裡巴巴", "麵子", "下麵", "鬆花江", "臺風", "哪裏", "這裏", "十裡", "卡路裡"]
        for p in passages:
            trad = _fmm_convert(p, sc, sp)
            for bad in forbidden_substrings:
                assert bad not in trad, f"Forbidden S2T regression {bad!r} in passage conversion: {trad}"
            back = _fmm_convert(trad, tc, tp)
            assert "干隆" not in back, f"Forbidden T2S regression '干隆' in passage round-trip: {back}"


def get_dict_files_excluding_meta() -> list[Path]:
    files: list[Path] = []
    for root, _, filenames in os.walk(DICT_DIR):
        for fn in filenames:
            p = Path(root) / fn
            if p.resolve() == META_PATH.resolve():
                continue
            files.append(p)
    return files


def update_meta_json(s2t_map_bytes: int) -> tuple[dict[str, Any], int, tuple[str, int]]:
    with META_PATH.open("r", encoding="utf-8") as fh:
        meta = json.load(fh)

    # Keep version="2.0.0" until B4 so legacy tests remain green continuously
    meta["version"] = "2.0.0"
    meta["search_index_entries"] = EXPECTED_PRIMARY_INDEX
    meta["search_index_ext_entries"] = EXPECTED_EXT_INDEX
    meta["search_index_total_entries"] = EXPECTED_TOTAL_ENTRIES
    meta["s2t_map_bytes"] = s2t_map_bytes
    meta["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    other_files = get_dict_files_excluding_meta()
    other_bytes = sum(p.stat().st_size for p in other_files)

    # Converge exact self-consistent total_bytes (fixed-point in 2-3 iterations)
    meta["total_bytes"] = other_bytes
    meta_raw = b""
    for _ in range(5):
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
    print("[build_v3_indices] Loading 32 shards + search_index.json...")
    all_entries = load_all_shards()
    if len(all_entries) != EXPECTED_TOTAL_ENTRIES:
        raise ValueError(f"Expected {EXPECTED_TOTAL_ENTRIES} shard entries, got {len(all_entries)}")

    with SEARCH_INDEX_PATH.open("r", encoding="utf-8") as fh:
        primary_index = json.load(fh)

    print("[build_v3_indices] Building data/dict/search_index_ext.json (24,000 entries, 4 cols)...")
    ext_rows = build_search_index_ext(all_entries, primary_index)
    ext_raw = json.dumps(ext_rows, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    SEARCH_INDEX_EXT_PATH.write_bytes(ext_raw)
    ext_bytes = len(ext_raw)

    print("[build_v3_indices] Building data/dict/s2t_map.json (4 independent tables)...")
    s2t_map = build_s2t_map(all_entries)
    verify_s2t_and_t2s(s2t_map)
    s2t_raw = json.dumps(s2t_map, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    S2T_MAP_PATH.write_bytes(s2t_raw)
    s2t_bytes = len(s2t_raw)

    print("[build_v3_indices] Updating data/dict/meta.json (keeping version='2.0.0')...")
    meta, total_bytes, (largest_name, largest_bytes) = update_meta_json(s2t_bytes)

    elapsed = time.perf_counter() - t0
    print("\n=== BUILD V3 INDICES COMPLETE ===")
    print(f"  search_index_ext.json : {len(ext_rows):,} entries | {ext_bytes:,} B ({ext_bytes / 1e6:.2f} MB)")
    print(
        f"  s2t_map.json          : {s2t_bytes:,} B ({s2t_bytes / 1024:.1f} KB) | "
        f"s2t_chars={len(s2t_map['s2t_chars']):,}, s2t_phrases={len(s2t_map['s2t_phrases']):,}, "
        f"t2s_chars={len(s2t_map['t2s_chars']):,}, t2s_phrases={len(s2t_map['t2s_phrases']):,}"
    )
    print(f"  meta.json             : version={meta['version']} | total_entries={meta['search_index_total_entries']:,}")
    print(f"  Total data/dict/      : {total_bytes:,} B ({total_bytes / 1e6:.2f} MB) < {MAX_TOTAL_BYTES:,} B")
    print(f"  Largest single file   : {largest_name} ({largest_bytes:,} B <= {MAX_SINGLE_FILE_BYTES:,} B)")
    print(f"  Elapsed               : {elapsed:.2f}s")

    # Enforce hard budgets
    errors: list[str] = []
    if s2t_bytes > MAX_S2T_MAP_BYTES:
        errors.append(f"s2t_map.json {s2t_bytes:,} B > {MAX_S2T_MAP_BYTES:,} B")
    if total_bytes >= MAX_TOTAL_BYTES:
        errors.append(f"Total data/dict/ {total_bytes:,} B >= {MAX_TOTAL_BYTES:,} B")
    if largest_bytes > MAX_SINGLE_FILE_BYTES:
        errors.append(f"Largest file {largest_name} {largest_bytes:,} B > {MAX_SINGLE_FILE_BYTES:,} B")

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print("  BUDGET & REGRESSION GATES: PASS 100%")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
