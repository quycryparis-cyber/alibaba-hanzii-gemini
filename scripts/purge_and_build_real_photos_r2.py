#!/usr/bin/env python3
"""
HanCidian v8.2.0 — Cloudflare R2 Real Photo WebP Vault Builder, Purger & Uploader
=================================================================================
Replaces the old synthetic Pillow text-card vault (`packs/*`, `idx/*`, `manifest.json`)
with REAL photographs harvested from Wikidata P18, Chinese/English/Vietnamese Wikipedia,
Wikimedia Commons, and Openverse CC, compressed to ultra-lightweight 320x200 WebP
(`quality=72, method=4`, ~6–14 KB/photo) and packed into FNV-1a binary packs:

  - `real_packs/00.bin .. ff.bin`
  - `real_idx/00.json .. ff.json` (`{ "<hanzi>": [offset, length] }`)
  - `real_manifest.json` (`format: "real_photo_webp"`, `version: "8.2.0"`)

Usage:
  python scripts/purge_and_build_real_photos_r2.py --purge-old
  python scripts/purge_and_build_real_photos_r2.py --harvest-and-upload --max-words 78333 --workers 16
  python scripts/purge_and_build_real_photos_r2.py --harvest-only --no-limit --skip-existing-packs
"""

from __future__ import annotations

import argparse
import concurrent.futures
import csv
import hashlib
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from PIL import Image, ImageOps

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = REPO_ROOT / "tmp" / "r2_real_photos_packs"
CACHE_DIR = OUT_ROOT / "cache"
META_PATH = OUT_ROOT / "harvest_meta.json"
REAL_PACKS_DIR = OUT_ROOT / "real_packs"
REAL_IDX_DIR = OUT_ROOT / "real_idx"
REAL_MANIFEST_PATH = OUT_ROOT / "real_manifest.json"
UPLOAD_STATE_PATH = OUT_ROOT / "upload_state.json"

VERSION = "8.2.0"
DEFAULT_BUCKET = "hancidian-images"
DEFAULT_MAX_WORDS = 78333
DEFAULT_CSV_PATH = Path(r"c:\Users\DANGPC\Downloads\hanzii-bi (3).csv")
USER_AGENT = "HanCidian/8.2 (https://quycryparis-cyber.github.io/alibaba-hanzii-gemini/; quycryparis@gmail.com)"

IMG_W = 320
IMG_H = 200
WEBP_QUALITY = 72
WEBP_METHOD = 4
MIN_WIDTH = 120
MIN_HEIGHT = 90
MAX_ASPECT_RATIO = 4.5
MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024
HTTP_TIMEOUT_SEC = 12
WIKI_BATCH_WORKERS = 5
DOWNLOAD_THREADS = 10

# =============================================================================
# Bit-Exact 32-bit FNV-1a Pack Shard Function (MUST match cloudflare/worker.js)
# =============================================================================
def fnv1a_pack_hex(hanzi: str) -> str:
    h = 0x811C9DC5
    for ch in hanzi:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h & 255:02x}"


# =============================================================================
# Strict Real-Photo Filters (ZERO SVG, icons, flags, maps, logos, diagrams)
# =============================================================================
BLOCKED_EXT_RE = re.compile(
    r"\.(?:svg|svgz|tif|tiff|ogg|ogv|oga|pdf|djvu|webm|mp4|ogm|gif|bmp|ico|xcf|wav|flac|mid)(?:$|[/?#]|\.(?:png|jpe?g|webp))",
    re.I,
)
BLOCKED_NAME_RE = re.compile(
    r"(?:flag_of_|flag-of-|commons-logo|wiki(?:pedia|media|tionary|source|quote|books|news|versity)?[-_.]|"
    r"icon[-_]|disambig|locator[-_ ]?map|blank[-_ ]?map|location[-_ ]?map|map[-_ ]?of[-_ ]|"
    r"coat[-_ ]?of[-_ ]?arms|emblem[-_ ]?of|symbol[-_]|nuvola[-_]|crystal[-_ ]clear|"
    r"ambox[-_]|question[-_ ]book|stub[-_]|no[-_ ]image|padlock|red[-_ ]pog|blue[-_ ]pog|"
    r"location[-_ ]dot|oojs[-_ ]ui|gnome-|gtk-|tango-|portal-puzzle|broom[-_ ]icon|"
    r"edit-clear|merge-arrow|split-arrow|speaker[-_ ]icon|loudspeaker|sound-icon|audio-icon|"
    r"diagram|chart|graph|schematic|stroke[-_ ]?order|calligraphy[-_ ]?stroke|"
    r"signature|autograph|screenshot|screen[-_ ]?shot|logo|wordmark|seal[-_ ]of|"
    r"pinyin|pronunciation|ipa[-_]|braille|qr[-_ ]?code|barcode|watermark)",
    re.I,
)
ALLOWED_MIMES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
HANZI_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")

# Abstract / grammatical / non-visual words to exclude from auto-harvesting
ABSTRACT_SINGLE_CHARS = set(
    "的了吗呢着啊吧嘛呀哇哦噢嗯呗哈啦哪么地得之乎者也而且与和跟或但却虽若因故所以为被把将给向往从自于比"
    "很太最更真也都就才还再又不没非未别勿莫这那谁某各每其此彼该何几个些点乃即亦仍既尚仅只凡已正曾欲可"
    "应须必当令让使叫一二三四五六七八九十百千万亿零两半第多少大小长短高低快慢好坏新旧对错真假是非上下"
    "左右前后里外中间东南西北内外左右"
)
ABSTRACT_MULTI_WORDS = {
    "因为", "所以", "虽然", "但是", "如果", "或者", "而且", "并且", "然而", "因此",
    "于是", "不仅", "既然", "无论", "不管", "尽管", "即使", "由于", "关于", "对于",
    "按照", "通过", "什么", "怎么", "为什么", "怎么样", "可以", "应该", "必须",
    "已经", "正在", "非常", "十分", "特别", "比较", "稍微", "一定", "可能", "也许",
    "大概", "居然", "竟然", "其实", "当然", "还是", "就是", "不是", "没有", "这里",
    "那里", "哪里", "这样", "那样", "这么", "那么", "自己", "别人", "大家", "咱们",
    "我们", "你们", "他们", "她们", "它们", "这个", "那个", "这些", "那些", "一切",
    "所有", "任何", "本来", "原来", "一直", "曾经", "刚才", "立刻", "马上", "终于",
    "时候", "时间", "地方", "事情", "东西", "问题", "办法", "方法", "意思", "原因",
    "结果", "条件", "情况", "关系", "方面", "部分", "机会", "作用", "意义", "价值",
    "态度", "观点", "意见", "看法", "道理", "程度", "范围", "效果", "状况", "标准",
    "内容", "过程", "目的", "目标", "任务", "状态", "现象", "特点", "区别", "概念",
    "思想", "精神", "原则", "规则", "规定", "制度", "方式", "形式", "性质", "特征",
    "今天", "明天", "昨天", "现在", "以前", "以后", "刚才", "最近", "将来", "今年",
    "去年", "明年", "上午", "中午", "下午", "晚上", "早上", "白天", "半夜", "周末",
    "星期", "分钟", "小时", "时候", "以前", "以后", "旁边", "对面", "附近", "周围",
}
ABSTRACT_VI_PREFIX_RE = re.compile(
    r"^(?:họ\s*\(|biến thể|dị thể|chữ cũ|cách viết|xem thêm|trợ từ|liên từ|giới từ|thán từ|phó từ|lượng từ|đại từ)",
    re.I,
)

# =============================================================================
# 100+ Curated Essential Visual Vocabulary Words (Guaranteed First!)
# Each entry maps Hanzi -> list of high-signal English photographic queries
# =============================================================================
CURATED_PRIORITY_WORDS: List[Tuple[str, List[str]]] = [
    ("词典", ["dictionary book", "open dictionary pages", "Chinese dictionary"]),
    ("字典", ["Chinese dictionary book", "Xinhua Zidian book", "dictionary book"]),
    ("书", ["stack of books", "open hardcover book", "books library"]),
    ("笔记本", ["spiral notebook pen", "paper notebook desk"]),
    ("电脑", ["laptop computer desk", "desktop computer"]),
    ("手机", ["smartphone hand", "modern smartphone"]),
    ("咖啡", ["cup of coffee latte", "espresso coffee cup"]),
    ("茶", ["Chinese green tea cup", "teapot tea cup"]),
    ("苹果", ["red apple fruit", "fresh red apples"]),
    ("猫", ["domestic cat portrait", "tabby cat"]),
    ("狗", ["domestic dog portrait", "golden retriever dog"]),
    ("汽车", ["sedan car road", "modern passenger car"]),
    ("火车", ["high speed passenger train", "China Railway high-speed train"]),
    ("飞机", ["commercial passenger airplane", "airliner flying"]),
    ("医院", ["hospital building exterior", "modern hospital"]),
    ("学校", ["school building campus", "high school building"]),
    ("图书馆", ["public library bookshelves", "university library"]),
    ("长城", ["Great Wall of China"]),
    ("故宫", ["Forbidden City Beijing"]),
    ("熊猫", ["giant panda eating bamboo", "giant panda"]),
    ("面包", ["fresh baked bread loaf", "bakery bread"]),
    ("面条", ["Chinese noodles bowl", "lamian noodle soup"]),
    ("饺子", ["jiaozi Chinese dumplings", "plate of dumplings"]),
    ("火锅", ["Chinese hot pot meal", "Sichuan hot pot"]),
    ("包子", ["baozi Chinese steamed buns", "steamed buns basket"]),
    ("米饭", ["steamed white rice bowl", "bowl of cooked rice"]),
    ("饭", ["bowl of steamed rice", "Chinese dinner meal"]),
    ("菜", ["Chinese stir fry dish", "Chinese cuisine dishes"]),
    ("雨伞", ["open umbrella rain", "colorful umbrella"]),
    ("太阳", ["bright sun sky", "sunrise sun rays"]),
    ("月亮", ["full moon night sky"]),
    ("花", ["blooming flowers garden", "fresh flower blossom"]),
    ("树", ["green leafy tree nature", "oak tree meadow"]),
    ("山", ["mountain landscape peaks", "scenic mountain range"]),
    ("河", ["scenic river landscape", "flowing river"]),
    ("海", ["ocean waves beach", "blue sea coastline"]),
    ("雨", ["raindrops on window", "rainy street"]),
    ("雪", ["snowy winter landscape", "fresh snow trees"]),
    ("风", ["wind blowing trees grass", "windmills breeze"]),
    ("手表", ["analog wristwatch", "luxury wristwatch"]),
    ("眼镜", ["eyeglasses spectacles", "reading glasses"]),
    ("桌子", ["wooden dining table", "wooden table furniture"]),
    ("椅子", ["wooden chair furniture", "dining chair"]),
    ("自行车", ["bicycle parked street", "road bicycle"]),
    ("出租车", ["taxi cab city street", "yellow taxi"]),
    ("机场", ["international airport terminal", "airport airplanes"]),
    ("饭店", ["Chinese restaurant dining", "hotel building"]),
    ("超市", ["supermarket grocery aisle", "grocery store"]),
    ("公园", ["public city park trees", "green park pathway"]),
    ("银行", ["bank building facade", "banknotes currency"]),
    ("地图", ["world globe paper atlas", "vintage world atlas book"]),
    ("护照", ["travel passport booklet", "passports"]),
    ("行李", ["travel suitcase luggage", "rolling luggage airport"]),
    ("照相机", ["DSLR camera lens", "digital camera"]),
    ("相机", ["digital camera lens", "mirrorless camera"]),
    ("钢琴", ["grand piano keyboard", "acoustic piano"]),
    ("吉他", ["acoustic guitar instrument", "wooden guitar"]),
    ("足球", ["soccer ball grass field", "football match"]),
    ("篮球", ["basketball ball court", "basketball hoop"]),
    ("游泳", ["swimming pool swimmer", "freestyle swimming"]),
    ("春节", ["Chinese New Year red lanterns", "Spring Festival lanterns"]),
    ("中秋节", ["Chinese mooncake Mid-Autumn Festival", "mooncakes tea"]),
    ("衣服", ["folded clothes wardrobe", "clothing rack"]),
    ("鞋子", ["pair of sneakers shoes", "leather shoes"]),
    ("水", ["glass of clear water", "pouring water glass"]),
    ("杯子", ["ceramic coffee mug", "porcelain cup"]),
    ("鱼", ["tropical fish swimming", "fresh fish"]),
    ("鸟", ["songbird perched branch", "colorful wild bird"]),
    ("马", ["brown horse meadow", "running horse"]),
    ("牛", ["cow grazing pasture", "dairy cow"]),
    ("羊", ["white sheep meadow", "flock of sheep"]),
    ("猪", ["domestic pig farm", "piglet"]),
    ("鸡", ["chicken hen farm", "rooster chicken"]),
    ("鸡蛋", ["fresh chicken eggs basket", "brown eggs"]),
    ("牛奶", ["glass of white milk", "milk pitcher"]),
    ("水果", ["fresh assorted fruits basket", "colorful fruit market"]),
    ("西瓜", ["sliced red watermelon", "fresh watermelon"]),
    ("香蕉", ["bunch of yellow bananas", "fresh bananas"]),
    ("葡萄", ["bunch of purple grapes", "fresh grapes"]),
    ("草莓", ["fresh red strawberries", "strawberry fruit"]),
    ("橘子", ["tangerine orange fruit", "mandarin oranges"]),
    ("茶杯", ["Chinese porcelain teacup", "tea cup"]),
    ("地铁", ["modern subway train station", "Beijing subway train"]),
    ("公交车", ["city transit bus", "public bus street"]),
    ("船", ["sailing boat water", "ferry ship"]),
    ("桥", ["arch bridge river", "suspension bridge"]),
    ("房子", ["residential house exterior", "modern house"]),
    ("门", ["wooden entrance door", "traditional Chinese gate"]),
    ("窗户", ["house window sunlight", "open window view"]),
    ("床", ["cozy bedroom bed pillows", "wooden bed"]),
    ("沙发", ["living room fabric sofa", "modern couch"]),
    ("电视", ["living room television screen", "flat screen TV"]),
    ("冰箱", ["modern kitchen refrigerator", "open refrigerator"]),
    ("空调", ["wall mounted air conditioner", "air conditioner unit"]),
    ("洗衣机", ["front load washing machine", "laundry machine"]),
    ("灯", ["table lamp warm light", "hanging lantern lamp"]),
    ("笔", ["fountain pen writing", "ballpoint pen notebook"]),
    ("纸", ["stack of white paper", "calligraphy paper"]),
    ("书包", ["school backpack bag", "student backpack"]),
    ("钱包", ["leather bifold wallet", "brown leather wallet"]),
    ("钥匙", ["metal house keys", "keychain keys"]),
    ("筷子", ["wooden Chinese chopsticks", "chopsticks bowl"]),
    ("碗", ["porcelain rice bowl", "ceramic bowl"]),
    ("瓶子", ["glass bottle water", "ceramic bottle"]),
    ("医生", ["doctor wearing stethoscope", "medical doctor"]),
    ("老师", ["teacher classroom blackboard", "school teacher"]),
    ("学生", ["university students studying", "classroom students"]),
    ("警察", ["police officer uniform", "traffic police"]),
    ("电影院", ["cinema movie theater seats", "movie theater"]),
    ("动物园", ["zoo wildlife park", "zoo animals"]),
    ("博物馆", ["art museum gallery hall", "history museum"]),
    ("医院", ["hospital building", "medical clinic"]),
    ("大学", ["university campus buildings", "Tsinghua University gate"]),
    ("北京", ["Beijing skyline Temple of Heaven", "Beijing city"]),
    ("上海", ["Shanghai Bund skyline", "Shanghai Pudong"]),
    ("阿里巴巴", ["Alibaba Group Hangzhou campus", "Hangzhou tech campus"]),
    ("太阳镜", ["sunglasses pair"]),
    ("帽子", ["sun hat cap", "baseball cap"]),
    ("裙子", ["summer dress skirt"]),
    ("裤子", ["blue denim jeans trousers"]),
    ("衬衫", ["cotton dress shirt"]),
    ("毛衣", ["knitted wool sweater"]),
    ("大衣", ["winter wool coat"]),
    ("手套", ["winter knitted gloves"]),
    ("围巾", ["knitted wool scarf"]),
    ("蛋糕", ["birthday cake slice", "bakery cake"]),
    ("巧克力", ["dark chocolate bar", "chocolate pieces"]),
    ("冰淇淋", ["ice cream cone", "gelato scoop"]),
    ("啤酒", ["glass of cold beer", "beer mug"]),
    ("红酒", ["glass of red wine", "wine bottle"]),
    ("矿泉水", ["bottled mineral water"]),
    ("果汁", ["glass of orange juice", "fresh fruit juice"]),
    ("汉堡", ["cheeseburger hamburger", "burger plate"]),
    ("披萨", ["slice of pizza", "pepperoni pizza"]),
    ("寿司", ["Japanese sushi platter", "nigiri sushi"]),
    ("豆腐", ["fresh white tofu", "mapo tofu dish"]),
    ("白菜", ["napa cabbage vegetable", "Chinese cabbage"]),
    ("西红柿", ["fresh red tomatoes", "ripe tomato"]),
    ("土豆", ["fresh potatoes harvest", "brown potatoes"]),
    ("胡萝卜", ["fresh orange carrots"]),
    ("黄瓜", ["fresh green cucumbers"]),
    ("大蒜", ["fresh garlic bulbs"]),
    ("洋葱", ["red and yellow onions"]),
    ("辣椒", ["red chili peppers"]),
    ("老虎", ["Siberian tiger portrait", "Bengal tiger"]),
    ("狮子", ["African lion portrait"]),
    ("大象", ["African elephant wildlife"]),
    ("猴子", ["macaque monkey tree"]),
    ("兔子", ["white domestic rabbit"]),
    ("蝴蝶", ["monarch butterfly flower"]),
    ("蜜蜂", ["honeybee on flower"]),
    ("乌龟", ["sea turtle swimming", "tortoise"]),
    ("青蛙", ["green tree frog"]),
    ("龙", ["Chinese dragon sculpture", "dragon dance"]),
    ("森林", ["green pine forest sunlight"]),
    ("沙漠", ["Sahara desert sand dunes"]),
    ("草原", ["green grassland steppe"]),
    ("瀑布", ["scenic waterfall nature"]),
    ("湖", ["mountain lake reflection"]),
    ("岛", ["tropical island ocean"]),
    ("云", ["fluffy white clouds blue sky"]),
    ("彩虹", ["rainbow in the sky"]),
    ("星星", ["starry night sky Milky Way"]),
    ("地球", ["planet Earth from space"]),
    ("火", ["campfire flames burning"]),
    ("冰", ["ice cubes crystal", "glacier ice"]),
    ("石头", ["river stones pebbles", "natural rocks"]),
    ("沙子", ["golden beach sand"]),
    ("黄金", ["gold bars bullion"]),
    ("钻石", ["cut diamond gemstone"]),
    ("钱", ["paper banknotes cash", "Chinese yuan banknotes"]),
    ("信用卡", ["credit card payment"]),
    ("礼物", ["wrapped gift box ribbon"]),
    ("气球", ["colorful party balloons"]),
    ("鲜花", ["fresh flower bouquet"]),
    ("玫瑰", ["red rose flower bloom"]),
    ("荷花", ["pink lotus flower pond"]),
    ("竹子", ["green bamboo forest"]),
    ("枫叶", ["red autumn maple leaves"]),
    ("网球", ["tennis ball racket court"]),
    ("羽毛球", ["badminton shuttlecock racket"]),
    ("乒乓球", ["table tennis ping pong paddle"]),
    ("跑步", ["runner jogging park"]),
    ("爬山", ["hiking mountain trail"]),
    ("滑雪", ["downhill skiing snow"]),
    ("小提琴", ["violin instrument bow"]),
    ("画", ["oil painting canvas art", "Chinese ink painting"]),
    ("照片", ["printed photographs camera"]),
    ("报纸", ["folded daily newspaper"]),
    ("杂志", ["colorful magazines stack"]),
    ("信", ["paper envelope letter"]),
    ("邮票", ["postage stamps collection"]),
    ("药", ["medicine pills tablets"]),
    ("眼镜", ["eyeglasses frames"]),
    ("镜子", ["wall mirror reflection"]),
    ("牙刷", ["toothbrush bathroom"]),
    ("毛巾", ["folded cotton towels"]),
    ("肥皂", ["bar of natural soap"]),
    ("剪刀", ["metal scissors desk"]),
    ("刀", ["kitchen chef knife"]),
    ("叉子", ["metal dinner fork"]),
    ("勺子", ["stainless steel spoon"]),
    ("锅", ["cooking pot wok kitchen"]),
    ("黑板", ["classroom chalkboard blackboard"]),
    ("教室", ["school classroom desks"]),
    ("办公室", ["modern office desks workspace"]),
    ("工厂", ["industrial manufacturing factory"]),
    ("厨房", ["modern home kitchen"]),
    ("客厅", ["modern home living room"]),
    ("卧室", ["cozy home bedroom"]),
    ("花园", ["blooming flower garden"]),
    ("农场", ["green agricultural farm"]),
    ("海滩", ["sandy beach ocean waves"]),
    ("车站", ["railway train station"]),
    ("地铁站", ["modern metro station"]),
    ("医院", ["hospital medical center"]),
    ("药店", ["pharmacy drugstore shelves"]),
    ("书店", ["bookstore shelves books"]),
    ("咖啡馆", ["cozy coffee shop cafe"]),
    ("面包店", ["artisan bakery shop"]),
    ("市场", ["outdoor fresh food market"]),
    ("商场", ["modern shopping mall interior"]),
    ("餐厅", ["modern restaurant dining room"]),
    ("酒店", ["luxury hotel building lobby"]),
    ("体育馆", ["indoor sports arena gymnasium"]),
    ("足球场", ["soccer stadium green field"]),
    ("游泳池", ["blue swimming pool lanes"]),
    ("游乐场", ["amusement park ferris wheel"]),
    ("寺庙", ["traditional Chinese Buddhist temple"]),
    ("教堂", ["historic cathedral church"]),
    ("宫殿", ["imperial palace architecture"]),
    ("塔", ["Chinese pagoda tower"]),
    ("摩天大楼", ["modern skyscraper city"]),
    ("高楼", ["tall city buildings"]),
    ("公路", ["scenic asphalt highway road"]),
    ("街道", ["bustling city street"]),
    ("红绿灯", ["traffic light street intersection"]),
    ("斑马线", ["pedestrian crosswalk street"]),
    ("电梯", ["modern building elevator"]),
    ("楼梯", ["architectural staircase steps"]),
]

# =============================================================================
# Fast Cached Wrangler Discovery (reused from build_all_vocab_webp_r2.py)
# =============================================================================
def discover_wrangler_cmd() -> List[str]:
    """Locate cached `wrangler/bin/wrangler.js` directly to eliminate `npx` startup overhead."""
    candidate_roots: List[Path] = []
    try:
        r = subprocess.run(
            ["npm", "config", "get", "cache"],
            capture_output=True,
            text=True,
            timeout=10,
            shell=True,
        )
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


# =============================================================================
# Mode 1: Purge ALL 513 Old Synthetic Pillow Text-Card Objects from R2
# =============================================================================
def purge_old_r2_objects(bucket: str, workers: int = 16) -> Dict[str, int]:
    wrangler_cmd = discover_wrangler_cmd()
    wrangler_toml = REPO_ROOT / "cloudflare" / "wrangler.toml"
    print(f"[purge] Using Wrangler command: {' '.join(wrangler_cmd)}", flush=True)

    keys: List[str] = ["manifest.json"]
    for i in range(256):
        hx = f"{i:02x}"
        keys.append(f"packs/{hx}.bin")
        keys.append(f"idx/{hx}.json")

    print(f"[purge] Deleting {len(keys)} old synthetic objects from R2 bucket '{bucket}' with {workers} threads...", flush=True)

    child_env = os.environ.copy()
    child_env["WRANGLER_HIDE_BANNER"] = "true"
    child_env["NO_COLOR"] = "1"

    t0 = time.perf_counter()
    deleted = 0
    not_found = 0
    failed: List[Tuple[str, str]] = []

    def _delete_one(key: str) -> Tuple[str, str, str]:
        cmd = [
            *wrangler_cmd,
            "r2",
            "object",
            "delete",
            f"{bucket}/{key}",
            "--config",
            str(wrangler_toml),
            "--remote",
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
                    timeout=60,
                )
                combined = f"{proc.stdout}\n{proc.stderr}".strip()
                if proc.returncode == 0:
                    return (key, "deleted", "")
                if "not found" in combined.lower() or "404" in combined or "nosuchkey" in combined.lower():
                    return (key, "not_found", "")
                lines = [ln.strip() for ln in combined.splitlines() if ln.strip()]
                last_err = f"rc={proc.returncode}: {(lines[-1] if lines else 'unknown')[:140]}"
            except subprocess.TimeoutExpired:
                last_err = "timeout(60s)"
            except Exception as exc:
                last_err = str(exc)[:140]
            if attempt < 3:
                time.sleep(1.2 * attempt)
        return (key, "failed", last_err)

    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
        futs = [ex.submit(_delete_one, k) for k in keys]
        for fut in concurrent.futures.as_completed(futs):
            key, status, err = fut.result()
            done += 1
            if status == "deleted":
                deleted += 1
            elif status == "not_found":
                not_found += 1
            else:
                failed.append((key, err))
                print(f"[purge] FAILED {key}: {err}", flush=True)
            if done % 50 == 0 or done == len(keys):
                elapsed = time.perf_counter() - t0
                rate = done / max(0.01, elapsed)
                print(
                    f"[purge] Progress {done}/{len(keys)} | deleted={deleted} | absent={not_found} | "
                    f"failed={len(failed)} | {rate:.1f} obj/s | {elapsed:.1f}s",
                    flush=True,
                )

    print(
        f"[purge] DONE in {time.perf_counter() - t0:.1f}s | deleted={deleted} | absent={not_found} | failed={len(failed)}",
        flush=True,
    )
    if failed:
        raise RuntimeError(f"R2 purge finished with {len(failed)} failures: {failed[:5]}")
    return {"total": len(keys), "deleted": deleted, "not_found": not_found, "failed": len(failed)}


# =============================================================================
# Target Concrete Vocabulary Builder (Full 78,333-Word Dictionary Coverage)
# =============================================================================
HSK_ALL_LEVELS: Tuple[str, ...] = ("1", "2", "3", "4", "5", "6", "7-9")
HSK_NOUN_POS = {"n", "ns", "nt", "nz", "nr", "s"}
HSK_VERB_POS = {"v", "vn"}
HSK_PURE_GRAMMAR_POS = {"u", "y", "c", "cc", "d", "p", "r", "e", "o", "k", "g", "mg", "rg", "mq", "qv", "qt", "q", "m", "f"}
VI_META_NOTE_RE = re.compile(
    r"^(?:họ\s*\(|họ\b|biến thể|dị thể|chữ cũ|cách viết|cách gọi|xem thêm|xem\b|dùng trong|viết tắt|"
    r"trợ từ|liên từ|giới từ|thán từ|phó từ|lượng từ|đại từ|từ tượng thanh|từ lóng|ktcn\b)",
    re.I,
)


def _is_concrete_candidate(word: str, vi: str = "") -> bool:
    w = str(word or "").strip()
    if not w or len(w) > 6:
        return False
    if not HANZI_RE.search(w):
        return False
    if any(ch in "，。！？、；：（）()[]/\\0123456789" for ch in w):
        return False
    if len(w) == 1 and w in ABSTRACT_SINGLE_CHARS:
        return False
    if w in ABSTRACT_MULTI_WORDS:
        return False
    if vi and ABSTRACT_VI_PREFIX_RE.match(vi.strip()) and ";" not in vi:
        return False
    return True


def _extract_vi_wiki_query(vi_text: str) -> str:
    """Extract the clean primary Vietnamese noun phrase (>= 2 chars) for vi.wikipedia lookup."""
    raw = str(vi_text or "").strip()
    if not raw:
        return ""
    cleaned = re.sub(r"\([^)]*\)|\[[^\]]*\]|（[^）]*）|【[^】]*】", " ", raw)
    segments = re.split(r"[;/|\n]|(?<!\d),(?!\d)|[—–:]", cleaned)
    for seg in segments:
        s = re.sub(r"^\s*\d+[.)]\s*", "", seg)
        s = re.sub(r"\s+", " ", s).strip(" \t\r\n\"'“”‘’-–—•*·.!?")
        if len(s) < 2 or len(s) > 45:
            continue
        if len(s.split()) > 6:
            continue
        if VI_META_NOTE_RE.match(s):
            continue
        if not any(ch.isalpha() for ch in s):
            continue
        return s
    return ""


def build_target_vocabulary(max_words: int = DEFAULT_MAX_WORDS, csv_path: Optional[Path] = None) -> List[Dict[str, Any]]:
    limit: Optional[int] = None if max_words <= 0 else max_words
    targets: List[Dict[str, Any]] = []
    by_word: Dict[str, Dict[str, Any]] = {}
    hsk_grammar_blocked: Set[str] = set()

    def _can_add_more() -> bool:
        return limit is None or len(targets) < limit

    def _add(word: str, queries: Optional[List[str]] = None, vi: str = "", source: str = "curated") -> None:
        w = str(word or "").strip()
        if not w:
            return
        vi_clean = str(vi or "").strip()
        existing = by_word.get(w)
        if existing is not None:
            if vi_clean and not existing["vi"]:
                existing["vi"] = vi_clean
            return
        if not _can_add_more():
            return
        entry = {
            "w": w,
            "queries": list(queries or []),
            "vi": vi_clean,
            "source": source,
        }
        by_word[w] = entry
        targets.append(entry)

    # 1. Curated essential concrete words FIRST (guaranteed `词典`, `字典`, `书`, etc.)
    for w, qs in CURATED_PRIORITY_WORDS:
        _add(w, qs, "", "curated")

    # 2. HSK 1..7-9 from data/dict/hsk3_levels.json (concrete nouns -> verbs -> other non-grammar)
    hsk_path = REPO_ROOT / "data" / "dict" / "hsk3_levels.json"
    if hsk_path.is_file():
        try:
            hsk_data = json.loads(hsk_path.read_text(encoding="utf-8"))
            levels = hsk_data.get("levels") or {}
            noun_rows: List[Tuple[str, str]] = []
            verb_rows: List[Tuple[str, str]] = []
            other_rows: List[Tuple[str, str]] = []
            for lv in HSK_ALL_LEVELS:
                for row in levels.get(lv) or []:
                    if not isinstance(row, list) or len(row) < 3:
                        continue
                    w = str(row[0] or "").strip()
                    pos = str(row[2] or "").strip().lower()
                    if pos in HSK_PURE_GRAMMAR_POS:
                        if w not in by_word:
                            hsk_grammar_blocked.add(w)
                        continue
                    if not _is_concrete_candidate(w):
                        continue
                    if pos in HSK_NOUN_POS:
                        noun_rows.append((w, f"hsk{lv}"))
                    elif pos in HSK_VERB_POS:
                        verb_rows.append((w, f"hsk{lv}"))
                    else:
                        other_rows.append((w, f"hsk{lv}"))
            for w, src in noun_rows:
                if not _can_add_more():
                    break
                _add(w, [], "", src)
            for w, src in verb_rows:
                if not _can_add_more():
                    break
                _add(w, [], "", src)
            for w, src in other_rows:
                if not _can_add_more():
                    break
                _add(w, [], "", src)
        except Exception as exc:
            print(f"[targets] Warning reading hsk3_levels.json: {exc}", flush=True)

    # 3. User's Hanzii notebook CSV (`hanzii-bi (3).csv`, 8,527 words)
    csv_file = csv_path or DEFAULT_CSV_PATH
    if csv_file and csv_file.is_file():
        try:
            with open(csv_file, "r", encoding="utf-8-sig", errors="replace", newline="") as f:
                reader = csv.reader(f, delimiter=";")
                for row in reader:
                    if not row or len(row) < 4:
                        continue
                    w = str(row[0] or "").strip()
                    vi = str(row[3] or "").strip()
                    if w in hsk_grammar_blocked or not _is_concrete_candidate(w, vi):
                        continue
                    _add(w, [], vi[:160], "hanzii_csv")
        except Exception as exc:
            print(f"[targets] Warning reading CSV {csv_file}: {exc}", flush=True)

    # 4. Core search index (`data/dict/search_index.json`, 48,000 entries)
    si_path = REPO_ROOT / "data" / "dict" / "search_index.json"
    if si_path.is_file():
        try:
            si_rows = json.loads(si_path.read_text(encoding="utf-8"))
            if isinstance(si_rows, list):
                for row in si_rows:
                    if not isinstance(row, list) or not row:
                        continue
                    w = str(row[0] or "").strip()
                    vi = str(row[4] or "").strip() if len(row) > 4 else ""
                    if w in hsk_grammar_blocked or not _is_concrete_candidate(w, vi):
                        continue
                    _add(w, [], vi[:160], "search_index")
        except Exception as exc:
            print(f"[targets] Warning reading search_index.json: {exc}", flush=True)

    # 5. Extended search index (`data/dict/search_index_ext.json`, 24,000 entries)
    sie_path = REPO_ROOT / "data" / "dict" / "search_index_ext.json"
    if sie_path.is_file():
        try:
            sie_rows = json.loads(sie_path.read_text(encoding="utf-8"))
            if isinstance(sie_rows, list):
                for row in sie_rows:
                    if not isinstance(row, list) or not row:
                        continue
                    w = str(row[0] or "").strip()
                    vi = str(row[3] or "").strip() if len(row) > 3 else ""
                    if w in hsk_grammar_blocked or not _is_concrete_candidate(w, vi):
                        continue
                    _add(w, [], vi[:160], "search_index_ext")
        except Exception as exc:
            print(f"[targets] Warning reading search_index_ext.json: {exc}", flush=True)

    # 6. Idioms dictionary (`data/dict_v8/idioms_dict.json`, 5,808 entries)
    idioms_path = REPO_ROOT / "data" / "dict_v8" / "idioms_dict.json"
    if idioms_path.is_file():
        try:
            idioms_data = json.loads(idioms_path.read_text(encoding="utf-8"))
            entries = idioms_data.get("entries") or {}
            iter_items = entries.items() if isinstance(entries, dict) else ((str(it.get("w") or ""), it) for it in entries if isinstance(it, dict))
            for k, entry in iter_items:
                if not isinstance(entry, dict):
                    continue
                w = str(entry.get("w") or k or "").strip()
                vi = str(entry.get("vi") or entry.get("literal_vi") or "").strip()
                if w in hsk_grammar_blocked or not _is_concrete_candidate(w, vi):
                    continue
                _add(w, [], vi[:160], "idioms_dict")
        except Exception as exc:
            print(f"[targets] Warning reading idioms_dict.json: {exc}", flush=True)

    # 7. Colloquial 2027 dictionary (`data/dict_v8/colloquial_2027.json`, 2,034 entries)
    col_path = REPO_ROOT / "data" / "dict_v8" / "colloquial_2027.json"
    if col_path.is_file():
        try:
            col_data = json.loads(col_path.read_text(encoding="utf-8"))
            for sub_key in ("curated", "mined_colloquial"):
                sub = col_data.get(sub_key) or {}
                iter_items = sub.items() if isinstance(sub, dict) else ((str(it.get("w") or ""), it) for it in sub if isinstance(it, dict))
                for k, entry in iter_items:
                    if not isinstance(entry, dict):
                        continue
                    w = str(entry.get("w") or k or "").strip()
                    vi = str(entry.get("vi") or "").strip()
                    if w in hsk_grammar_blocked or not _is_concrete_candidate(w, vi):
                        continue
                    _add(w, [], vi[:160], "colloquial_2027")
        except Exception as exc:
            print(f"[targets] Warning reading colloquial_2027.json: {exc}", flush=True)

    return targets if limit is None else targets[:limit]


# =============================================================================
# Polite HTTP & Real Photo APIs (Wikidata P18 -> Wiki zh/en -> Commons -> Openverse)
# =============================================================================
_RATE_LOCK = threading.Lock()
_SOURCE_COOLDOWN: Dict[str, float] = {}


def _cooldown_remaining(source: str) -> float:
    with _RATE_LOCK:
        return max(0.0, _SOURCE_COOLDOWN.get(source, 0.0) - time.monotonic())


def _is_source_cooled_down(source: str) -> bool:
    return _cooldown_remaining(source) > 0.0


def _trip_source_cooldown(source: str, seconds: float = 25.0) -> None:
    with _RATE_LOCK:
        _SOURCE_COOLDOWN[source] = max(_SOURCE_COOLDOWN.get(source, 0.0), time.monotonic() + seconds)


def _http_get_bytes(url: str, source: str, accept: str = "*/*", max_bytes: int = MAX_DOWNLOAD_BYTES) -> Tuple[Optional[bytes], str]:
    is_batch = source.startswith("wiki_batch_")
    if source != "image_dl" and not is_batch and _is_source_cooled_down(source):
        return (None, "")
    max_attempts = 5 if is_batch else 3
    for attempt in range(max_attempts):
        if is_batch:
            wait_sec = _cooldown_remaining(source)
            if wait_sec > 0.0:
                time.sleep(min(wait_sec, 15.0))
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": accept,
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_SEC) as resp:
                ctype = str(resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                data = resp.read(max_bytes + 1)
                if len(data) > max_bytes:
                    return (None, ctype)
                return (data, ctype)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                if source == "image_dl":
                    time.sleep(0.8 * (attempt + 1) + random.uniform(0.05, 0.25))
                    continue
                if is_batch and attempt + 1 < max_attempts:
                    retry_after_raw = str(e.headers.get("Retry-After") or "").strip() if e.headers else ""
                    try:
                        retry_after = float(retry_after_raw) if retry_after_raw else 0.0
                    except ValueError:
                        retry_after = 0.0
                    delay = max(retry_after, min(15.0, (1.8 ** (attempt + 1)) + random.uniform(0.2, 0.8)))
                    _trip_source_cooldown(source, delay)
                    time.sleep(delay)
                    continue
                _trip_source_cooldown(source, 8.0)
                return (None, "")
            if e.code in (500, 502, 503, 504) and attempt + 1 < max_attempts:
                time.sleep(0.5 * (attempt + 1) + random.uniform(0.05, 0.2))
                continue
            return (None, "")
        except Exception:
            if attempt + 1 < max_attempts and (is_batch or attempt < 1):
                time.sleep(0.35 * (attempt + 1))
                continue
            return (None, "")
    return (None, "")


def _http_get_json(url: str, source: str) -> Optional[Dict[str, Any]]:
    raw, _ = _http_get_bytes(url, source, accept="application/json", max_bytes=2 * 1024 * 1024)
    if not raw:
        return None
    try:
        data = json.loads(raw.decode("utf-8", errors="replace"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _is_clean_photo_candidate(url: str, title: str = "", mime: str = "", width: int = 0, height: int = 0) -> bool:
    u = str(url or "").strip()
    if not u.startswith("https://"):
        return False
    u_path = u.split("?")[0].split("#")[0]
    if BLOCKED_EXT_RE.search(u_path) or BLOCKED_EXT_RE.search(title):
        return False
    decoded_tail = urllib.parse.unquote(u_path.split("/")[-1])
    if BLOCKED_NAME_RE.search(decoded_tail) or BLOCKED_NAME_RE.search(title):
        return False
    if mime and mime.lower() not in ALLOWED_MIMES:
        return False
    if width > 0 and width < MIN_WIDTH:
        return False
    if height > 0 and height < MIN_HEIGHT:
        return False
    if width > 0 and height > 0:
        ratio = width / float(height)
        if ratio > MAX_ASPECT_RATIO or ratio < (1.0 / MAX_ASPECT_RATIO):
            return False
    return True


def _search_wikidata_p18(hanzi: str) -> List[Tuple[str, str]]:
    """Return list of (image_url, source_tag) from Wikidata P18."""
    q = urllib.parse.quote(hanzi)
    d1 = _http_get_json(
        f"https://www.wikidata.org/w/api.php?action=wbsearchentities&search={q}&language=zh&uselang=zh&type=item&limit=3&format=json",
        "wikidata",
    )
    if not d1:
        return []
    ids = [str(item.get("id")) for item in (d1.get("search") or []) if item.get("id")][:3]
    if not ids:
        return []

    d2 = _http_get_json(
        f"https://www.wikidata.org/w/api.php?action=wbgetentities&ids={urllib.parse.quote('|'.join(ids))}&props=claims&format=json",
        "wikidata",
    )
    if not d2:
        return []
    files: List[str] = []
    entities = d2.get("entities") or {}
    for eid in ids:
        claims = (entities.get(eid) or {}).get("claims") or {}
        p18_list = claims.get("P18") or []
        if p18_list:
            fname = ((p18_list[0].get("mainsnak") or {}).get("datavalue") or {}).get("value")
            if isinstance(fname, str) and fname and not BLOCKED_EXT_RE.search(fname) and not BLOCKED_NAME_RE.search(fname):
                files.append(f"File:{fname}")
    if not files:
        return []

    d3 = _http_get_json(
        f"https://commons.wikimedia.org/w/api.php?action=query&titles={urllib.parse.quote('|'.join(files))}"
        f"&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=480&format=json",
        "commons",
    )
    if not d3:
        return []
    out: List[Tuple[str, str]] = []
    for page in ((d3.get("query") or {}).get("pages") or {}).values():
        ii_list = page.get("imageinfo") or []
        if not ii_list:
            continue
        ii = ii_list[0]
        picked = str(ii.get("thumburl") or ii.get("url") or "").strip()
        if _is_clean_photo_candidate(
            picked,
            title=str(page.get("title") or ""),
            mime=str(ii.get("mime") or ""),
            width=int(ii.get("thumbwidth") or ii.get("width") or 0),
            height=int(ii.get("thumbheight") or ii.get("height") or 0),
        ):
            out.append((picked, "wikidata_p18"))
    return out


def _search_wikipedia_pageimages(lang: str, query: str) -> List[Tuple[str, str]]:
    """Return list of (image_url, source_tag) from `{lang}.wikipedia.org` pageimages."""
    q = str(query or "").strip()
    if not q:
        return []
    # Try exact summary first for crisp direct matches
    summary = _http_get_json(
        f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(q)}",
        f"wiki_{lang}",
    )
    out: List[Tuple[str, str]] = []
    if summary and summary.get("type") not in ("disambiguation", "no-extract"):
        thumb = summary.get("thumbnail") or {}
        orig = summary.get("originalimage") or {}
        picked = str(thumb.get("source") or orig.get("source") or "").strip()
        w = int(thumb.get("width") or orig.get("width") or 0)
        h = int(thumb.get("height") or orig.get("height") or 0)
        if _is_clean_photo_candidate(picked, title=str(summary.get("title") or ""), width=w, height=h):
            out.append((picked, f"wiki_{lang}_summary"))

    if out:
        return out

    # Fallback: Action API search
    data = _http_get_json(
        f"https://{lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch={urllib.parse.quote(q)}"
        f"&gsrlimit=4&prop=pageimages&piprop=thumbnail&pithumbsize=480&format=json",
        f"wiki_{lang}",
    )
    if not data:
        return []
    for page in ((data.get("query") or {}).get("pages") or {}).values():
        thumb = page.get("thumbnail") or {}
        picked = str(thumb.get("source") or "").strip()
        w = int(thumb.get("width") or 0)
        h = int(thumb.get("height") or 0)
        if _is_clean_photo_candidate(picked, title=str(page.get("title") or ""), width=w, height=h):
            out.append((picked, f"wiki_{lang}_search"))
            if len(out) >= 2:
                break
    return out


def _search_wikimedia_commons(query: str) -> List[Tuple[str, str]]:
    q = str(query or "").strip()
    if not q:
        return []
    data = _http_get_json(
        f"https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6"
        f"&gsrsearch={urllib.parse.quote(q)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=480&format=json",
        "commons",
    )
    if not data:
        return []
    out: List[Tuple[str, str]] = []
    for page in ((data.get("query") or {}).get("pages") or {}).values():
        title = str(page.get("title") or "")
        ii_list = page.get("imageinfo") or []
        if not ii_list:
            continue
        ii = ii_list[0]
        picked = str(ii.get("thumburl") or ii.get("url") or "").strip()
        if _is_clean_photo_candidate(
            picked,
            title=title,
            mime=str(ii.get("mime") or ""),
            width=int(ii.get("thumbwidth") or ii.get("width") or 0),
            height=int(ii.get("thumbheight") or ii.get("height") or 0),
        ):
            out.append((picked, "wikimedia_commons"))
            if len(out) >= 3:
                break
    return out


def _search_openverse(query: str) -> List[Tuple[str, str]]:
    q = str(query or "").strip()
    if not q:
        return []
    data = _http_get_json(
        f"https://api.openverse.org/v1/images/?q={urllib.parse.quote(q)}&page_size=5&mature=false",
        "openverse",
    )
    if not data:
        return []
    out: List[Tuple[str, str]] = []
    for item in (data.get("results") or []):
        thumb = str(item.get("thumbnail") or "").strip()
        full = str(item.get("url") or thumb).strip()
        picked = thumb or full
        if _is_clean_photo_candidate(
            picked,
            title=str(item.get("title") or ""),
            width=int(item.get("width") or 0),
            height=int(item.get("height") or 0),
        ):
            out.append((picked, "openverse"))
            if len(out) >= 2:
                break
    return out


def _download_and_convert_to_webp(image_url: str) -> Optional[bytes]:
    raw, ctype = _http_get_bytes(
        image_url,
        "image_dl",
        accept="image/webp,image/jpeg,image/png,image/*;q=0.8",
        max_bytes=MAX_DOWNLOAD_BYTES,
    )
    if not raw or len(raw) < 400:
        return None
    if ctype and ("svg" in ctype or not ctype.startswith("image/")):
        return None
    head = raw[:512].lstrip().lower()
    if head.startswith(b"<svg") or b"<svg" in head[:128] or head.startswith(b"<!doctype html"):
        return None

    try:
        with Image.open(io.BytesIO(raw)) as im:
            w, h = im.size
            if w < MIN_WIDTH or h < MIN_HEIGHT:
                return None
            ratio = w / float(h)
            if ratio > MAX_ASPECT_RATIO or ratio < (1.0 / MAX_ASPECT_RATIO):
                return None
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                rgba = im.convert("RGBA")
                bg = Image.new("RGB", rgba.size, (245, 247, 250))
                bg.paste(rgba, mask=rgba.split()[-1])
                rgb = bg
            else:
                rgb = im.convert("RGB")
            fitted = ImageOps.fit(rgb, (IMG_W, IMG_H), method=Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            fitted.save(buf, format="WEBP", quality=WEBP_QUALITY, method=WEBP_METHOD)
            webp_bytes = buf.getvalue()
            if len(webp_bytes) >= 128 and webp_bytes[:4] == b"RIFF" and webp_bytes[8:12] == b"WEBP":
                return webp_bytes
    except Exception:
        return None
    return None


def _cache_file_for_word(word: str) -> Path:
    digest = hashlib.sha256(word.encode("utf-8")).hexdigest()[:24]
    return CACHE_DIR / f"{digest}.webp"


def harvest_single_word(item: Dict[str, Any]) -> Tuple[str, Optional[bytes], str]:
    w = item["w"]
    queries: List[str] = item.get("queries") or []
    cache_path = _cache_file_for_word(w)

    if cache_path.is_file():
        data = cache_path.read_bytes()
        if len(data) >= 128 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            return (w, data, "local_cache")

    candidates: List[Tuple[str, str]] = []
    seen_urls: Set[str] = set()

    def _extend(pairs: List[Tuple[str, str]]) -> None:
        for u, src in pairs:
            if u and u not in seen_urls:
                seen_urls.add(u)
                candidates.append((u, src))

    # Curated words: try verified English photographic queries first so e.g. `词典` is a real dictionary book!
    if queries:
        for q in queries[:2]:
            _extend(_search_wikimedia_commons(q))
            if candidates:
                break
            _extend(_search_wikipedia_pageimages("en", q))
            if candidates:
                break
        if not candidates:
            _extend(_search_wikidata_p18(w))
        if not candidates:
            _extend(_search_wikipedia_pageimages("zh", w))
        if not candidates:
            for q in queries:
                _extend(_search_openverse(q))
                if candidates:
                    break
    else:
        # General concrete words: Wikidata P18 -> zh.wikipedia -> Wikimedia Commons -> Openverse
        _extend(_search_wikidata_p18(w))
        if not candidates:
            _extend(_search_wikipedia_pageimages("zh", w))
        if not candidates:
            _extend(_search_wikimedia_commons(w))
        if not candidates and item.get("vi"):
            vi_short = item["vi"].split(";")[0].split(",")[0].strip()[:40]
            if vi_short:
                _extend(_search_wikipedia_pageimages("vi", vi_short))
        if not candidates:
            _extend(_search_openverse(w))

    for url, src in candidates[:4]:
        webp_bytes = _download_and_convert_to_webp(url)
        if webp_bytes:
            tmp = cache_path.with_suffix(".webp.tmp")
            tmp.write_bytes(webp_bytes)
            os.replace(tmp, cache_path)
            return (w, webp_bytes, src)

    return (w, None, "miss")


# =============================================================================
# Mode 2: Harvest Real Photos -> Pack FNV-1a Real Packs -> Upload to R2
# =============================================================================
def _batch_resolve_wiki_pageimages(
    lang: str,
    titles: List[str],
    max_workers: int = WIKI_BATCH_WORKERS,
) -> Dict[str, str]:
    """Query up to 50 Wikipedia titles per HTTP call using gentle parallel threads with 429 backoff."""
    unique_titles = list(dict.fromkeys(t.strip() for t in titles if t and t.strip()))
    if not unique_titles:
        return {}

    chunks: List[List[str]] = []
    cur_chunk: List[str] = []
    cur_encoded_len = 0
    for t in unique_titles:
        enc_len = len(urllib.parse.quote(t, safe="")) + 3
        if cur_chunk and (len(cur_chunk) >= 50 or cur_encoded_len + enc_len > 3600):
            chunks.append(cur_chunk)
            cur_chunk = []
            cur_encoded_len = 0
        cur_chunk.append(t)
        cur_encoded_len += enc_len
    if cur_chunk:
        chunks.append(cur_chunk)

    def _query_chunk(chunk: List[str]) -> Dict[str, str]:
        url = (
            f"https://{lang}.wikipedia.org/w/api.php?action=query"
            f"&titles={urllib.parse.quote('|'.join(chunk))}"
            f"&prop=pageimages&piprop=thumbnail&pithumbsize=400&redirects=1&format=json"
        )
        data = _http_get_json(url, f"wiki_batch_{lang}")
        if not data:
            return {}
        query_obj = data.get("query") or {}
        norm_map = {n["from"]: n["to"] for n in (query_obj.get("normalized") or []) if "from" in n and "to" in n}
        redir_map = {r["from"]: r["to"] for r in (query_obj.get("redirects") or []) if "from" in r and "to" in r}
        page_thumbs: Dict[str, str] = {}
        for page in (query_obj.get("pages") or {}).values():
            title = str(page.get("title") or "")
            thumb = page.get("thumbnail") or {}
            src = str(thumb.get("source") or "").strip()
            w = int(thumb.get("width") or 0)
            h = int(thumb.get("height") or 0)
            if src and _is_clean_photo_candidate(src, title=title, width=w, height=h):
                page_thumbs[title] = src
        out: Dict[str, str] = {}
        for orig in chunk:
            cur = norm_map.get(orig, orig)
            for _ in range(5):
                nxt = redir_map.get(cur)
                if not nxt or nxt == cur:
                    break
                cur = nxt
            if cur in page_thumbs:
                out[orig] = page_thumbs[cur]
        return out

    resolved: Dict[str, str] = {}
    t0 = time.perf_counter()
    worker_count = max(1, min(max_workers, len(chunks)))
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=worker_count) as ex:
        futs = [ex.submit(_query_chunk, c) for c in chunks]
        for fut in concurrent.futures.as_completed(futs):
            done += 1
            chunk_res = fut.result()
            if chunk_res:
                resolved.update(chunk_res)
            if len(chunks) > 10 and (done % 50 == 0 or done == len(chunks)):
                print(
                    f"[wiki:{lang}] Batch {done}/{len(chunks)} | resolved={len(resolved):,} | "
                    f"{time.perf_counter() - t0:.1f}s",
                    flush=True,
                )
    return resolved


def _load_harvest_meta() -> Dict[str, Any]:
    default_meta: Dict[str, Any] = {
        "version": VERSION,
        "updated_at": "",
        "resolved_urls": {},
        "zh_missed": [],
        "vi_missed_queries": [],
    }
    if not META_PATH.is_file():
        return default_meta
    try:
        raw = json.loads(META_PATH.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return default_meta
        raw_urls = raw.get("resolved_urls") or {}
        clean_urls: Dict[str, List[str]] = {}
        if isinstance(raw_urls, dict):
            for w, pair in raw_urls.items():
                if (
                    isinstance(w, str)
                    and isinstance(pair, (list, tuple))
                    and len(pair) >= 2
                    and isinstance(pair[0], str)
                    and _is_clean_photo_candidate(pair[0])
                ):
                    clean_urls[w] = [pair[0], str(pair[1])]
        zh_missed = [str(w) for w in (raw.get("zh_missed") or []) if isinstance(w, str)]
        vi_missed = [str(q) for q in (raw.get("vi_missed_queries") or []) if isinstance(q, str)]
        return {
            "version": str(raw.get("version") or VERSION),
            "updated_at": str(raw.get("updated_at") or ""),
            "resolved_urls": clean_urls,
            "zh_missed": zh_missed,
            "vi_missed_queries": vi_missed,
        }
    except Exception:
        return default_meta


def _save_harvest_meta_atomic(
    resolved_urls: Dict[str, Tuple[str, str]],
    zh_missed: Set[str],
    vi_missed_queries: Set[str],
) -> None:
    META_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": VERSION,
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "resolved_count": len(resolved_urls),
        "zh_missed_count": len(zh_missed),
        "vi_missed_count": len(vi_missed_queries),
        "resolved_urls": {w: [pair[0], pair[1]] for w, pair in sorted(resolved_urls.items())},
        "zh_missed": sorted(zh_missed),
        "vi_missed_queries": sorted(vi_missed_queries),
    }
    tmp = META_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, META_PATH)


def _load_existing_pack_index() -> Dict[str, Tuple[str, int, int]]:
    """Map word -> (pack_hex, offset, length) from existing local real_idx/real_packs."""
    index: Dict[str, Tuple[str, int, int]] = {}
    if not REAL_IDX_DIR.is_dir() or not REAL_PACKS_DIR.is_dir():
        return index
    for idx_file in REAL_IDX_DIR.glob("*.json"):
        hx = idx_file.stem
        bin_file = REAL_PACKS_DIR / f"{hx}.bin"
        if not bin_file.is_file() or bin_file.stat().st_size == 0:
            continue
        try:
            idx_map = json.loads(idx_file.read_text(encoding="utf-8"))
            if not isinstance(idx_map, dict):
                continue
            bin_size = bin_file.stat().st_size
            for w, span in idx_map.items():
                if (
                    isinstance(w, str)
                    and isinstance(span, list)
                    and len(span) == 2
                    and isinstance(span[0], int)
                    and isinstance(span[1], int)
                    and span[0] >= 0
                    and span[1] >= 128
                    and span[0] + span[1] <= bin_size
                ):
                    index[w] = (hx, span[0], span[1])
        except Exception:
            continue
    return index


def _read_webp_from_pack(span: Tuple[str, int, int]) -> Optional[bytes]:
    hx, offset, length = span
    bin_file = REAL_PACKS_DIR / f"{hx}.bin"
    if not bin_file.is_file():
        return None
    try:
        with open(bin_file, "rb") as f:
            f.seek(offset)
            data = f.read(length)
        if len(data) == length and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            return data
    except OSError:
        return None
    return None


def harvest_and_pack_real_photos(
    max_words: int = DEFAULT_MAX_WORDS,
    workers: int = 16,
    csv_path: Optional[Path] = None,
    skip_existing_packs: bool = False,
    reset_meta: bool = False,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    REAL_PACKS_DIR.mkdir(parents=True, exist_ok=True)
    REAL_IDX_DIR.mkdir(parents=True, exist_ok=True)

    targets = build_target_vocabulary(max_words=max_words, csv_path=csv_path)
    existing_pack_idx = _load_existing_pack_index() if skip_existing_packs else {}

    meta = _load_harvest_meta() if not reset_meta else {
        "resolved_urls": {},
        "zh_missed": [],
        "vi_missed_queries": [],
    }
    url_by_word: Dict[str, Tuple[str, str]] = {
        w: (pair[0], pair[1]) for w, pair in (meta.get("resolved_urls") or {}).items()
    }
    zh_missed: Set[str] = set(meta.get("zh_missed") or [])
    vi_missed_queries: Set[str] = set(meta.get("vi_missed_queries") or [])

    def _has_local_photo(w: str) -> bool:
        return _cache_file_for_word(w).is_file() or (w in existing_pack_idx)

    print(
        f"[harvest] Phase 1: Batch-resolving real photos for {len(targets):,} concrete words "
        f"(resumed urls={len(url_by_word):,}, zh_missed={len(zh_missed):,}, vi_missed={len(vi_missed_queries):,})...",
        flush=True,
    )

    # Phase 1A: Batch resolve zh.wikipedia.org (50 titles/req, gentle parallel threads)
    zh_titles = [
        it["w"]
        for it in targets
        if not _has_local_photo(it["w"]) and it["w"] not in url_by_word and it["w"] not in zh_missed
    ]
    if zh_titles:
        zh_thumbs = _batch_resolve_wiki_pageimages("zh", zh_titles, max_workers=WIKI_BATCH_WORKERS)
        for w in zh_titles:
            if w in zh_thumbs:
                url_by_word[w] = (zh_thumbs[w], "zh_wiki_batch")
            else:
                zh_missed.add(w)
        _save_harvest_meta_atomic(url_by_word, zh_missed, vi_missed_queries)

    # Phase 1B: Batch resolve en.wikipedia.org for curated English glosses (guarantees `词典` -> Dictionary, etc.)
    en_title_map: Dict[str, str] = {}
    en_queries: List[str] = []
    for it in targets:
        w = it["w"]
        if _has_local_photo(w) or w in url_by_word:
            continue
        qs = it.get("queries") or []
        if qs:
            first_q = qs[0].strip()
            en_title_map[w] = first_q
            en_queries.append(first_q)
            head_tok = first_q.split()[0]
            if head_tok and head_tok.lower() != first_q.lower():
                en_queries.append(head_tok)
    if en_queries:
        en_thumbs = _batch_resolve_wiki_pageimages("en", en_queries, max_workers=WIKI_BATCH_WORKERS)
        for w, q in en_title_map.items():
            if q in en_thumbs:
                url_by_word[w] = (en_thumbs[q], "en_wiki_batch")
            elif q.split()[0] in en_thumbs:
                url_by_word[w] = (en_thumbs[q.split()[0]], "en_wiki_batch")

    # Force verified dictionary book photo for `词典` / `字典` / `书` / `笔记本` via en.wikipedia if missed
    curated_fallbacks = [
        (dict_w, en_t)
        for dict_w, en_t in (("词典", "Dictionary"), ("字典", "Chinese dictionary"), ("书", "Book"), ("笔记本", "Notebook"))
        if not _has_local_photo(dict_w) and dict_w not in url_by_word
    ]
    if curated_fallbacks:
        extra = _batch_resolve_wiki_pageimages("en", [en_t for _, en_t in curated_fallbacks], max_workers=2)
        for dict_w, en_t in curated_fallbacks:
            if en_t in extra:
                url_by_word[dict_w] = (extra[en_t], "en_wiki_batch")

    # Phase 1C: Batch resolve vi.wikipedia.org (50 titles/req) using primary Vietnamese noun phrase
    vi_query_to_words: Dict[str, List[str]] = {}
    for it in targets:
        w = it["w"]
        if _has_local_photo(w) or w in url_by_word:
            continue
        vi_q = _extract_vi_wiki_query(it.get("vi") or "")
        if not vi_q or vi_q in vi_missed_queries:
            continue
        vi_query_to_words.setdefault(vi_q, []).append(w)

    if vi_query_to_words:
        vi_queries = list(vi_query_to_words.keys())
        print(f"[harvest] Phase 1C: Resolving {len(vi_queries):,} Vietnamese noun phrases on vi.wikipedia.org...", flush=True)
        vi_thumbs = _batch_resolve_wiki_pageimages("vi", vi_queries, max_workers=WIKI_BATCH_WORKERS)
        for vi_q, words in vi_query_to_words.items():
            if vi_q in vi_thumbs:
                img_url = vi_thumbs[vi_q]
                for w in words:
                    url_by_word[w] = (img_url, "vi_wiki_batch")
            else:
                vi_missed_queries.add(vi_q)

    # Phase 1D: Persist all resolved URLs & miss sets to harvest_meta.json for instant resume
    _save_harvest_meta_atomic(url_by_word, zh_missed, vi_missed_queries)

    print(
        f"[harvest] Phase 1D ready: {len(url_by_word):,}/{len(targets):,} URLs resolved in {time.perf_counter() - t0:.1f}s "
        f"(词典={'YES' if ('词典' in url_by_word or _has_local_photo('词典')) else 'NO'})",
        flush=True,
    )

    harvested: Dict[str, bytes] = {}
    sources_count: Dict[str, int] = {}
    misses = 0
    done = 0
    log_every = 500 if len(targets) > 5000 else 100

    def _download_one(it: Dict[str, Any]) -> Tuple[str, Optional[bytes], str]:
        w = it["w"]
        cache_path = _cache_file_for_word(w)
        if cache_path.is_file():
            data = cache_path.read_bytes()
            if len(data) >= 128 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
                return (w, data, "local_cache")
        if skip_existing_packs and w in existing_pack_idx:
            pack_bytes = _read_webp_from_pack(existing_pack_idx[w])
            if pack_bytes:
                tmp = cache_path.with_suffix(".webp.tmp")
                tmp.write_bytes(pack_bytes)
                os.replace(tmp, cache_path)
                return (w, pack_bytes, "existing_pack")
        pair = url_by_word.get(w)
        if not pair:
            return (w, None, "miss")
        img_url, src = pair
        webp_bytes = _download_and_convert_to_webp(img_url)
        if webp_bytes:
            tmp = cache_path.with_suffix(".webp.tmp")
            tmp.write_bytes(webp_bytes)
            os.replace(tmp, cache_path)
            return (w, webp_bytes, src)
        return (w, None, "dl_fail")

    dl_threads = DOWNLOAD_THREADS
    with concurrent.futures.ThreadPoolExecutor(max_workers=dl_threads) as ex:
        futs = [ex.submit(_download_one, it) for it in targets]
        for fut in concurrent.futures.as_completed(futs):
            w, webp_bytes, src = fut.result()
            done += 1
            if webp_bytes:
                harvested[w] = webp_bytes
                sources_count[src] = sources_count.get(src, 0) + 1
            else:
                misses += 1
            if done % log_every == 0 or done == len(targets):
                elapsed = time.perf_counter() - t0
                rate = done / max(0.01, elapsed)
                print(
                    f"[harvest] Progress {done}/{len(targets)} | photos={len(harvested):,} | "
                    f"misses={misses} | {rate:.1f} w/s | {elapsed:.1f}s",
                    flush=True,
                )

    if not harvested:
        raise RuntimeError("No real photos were harvested! Check network connectivity.")

    # Bucket harvested photos by bit-exact FNV-1a pack hex (matching cloudflare/worker.js)
    buckets: Dict[str, List[Tuple[str, bytes]]] = {}
    for w in sorted(harvested.keys()):
        hx = fnv1a_pack_hex(w)
        buckets.setdefault(hx, []).append((w, harvested[w]))

    # Clean stale local pack files (or only unused shards when --skip-existing-packs is set)
    if skip_existing_packs:
        for old_f in list(REAL_PACKS_DIR.glob("*.bin")) + list(REAL_IDX_DIR.glob("*.json")):
            if old_f.stem not in buckets:
                try:
                    old_f.unlink()
                except OSError:
                    pass
    else:
        for old_f in list(REAL_PACKS_DIR.glob("*.bin")) + list(REAL_IDX_DIR.glob("*.json")):
            try:
                old_f.unlink()
            except OSError:
                pass

    total_bytes = 0
    non_empty_packs = 0
    reused_packs = 0
    for hx, items in sorted(buckets.items()):
        if not items:
            continue
        bin_path = REAL_PACKS_DIR / f"{hx}.bin"
        idx_path = REAL_IDX_DIR / f"{hx}.json"
        expected_size = sum(len(raw) for _, raw in items)

        if skip_existing_packs and bin_path.is_file() and idx_path.is_file() and bin_path.stat().st_size == expected_size:
            try:
                existing_idx = json.loads(idx_path.read_text(encoding="utf-8"))
                if isinstance(existing_idx, dict) and list(existing_idx.keys()) == [w for w, _ in items]:
                    total_bytes += expected_size
                    non_empty_packs += 1
                    reused_packs += 1
                    continue
            except Exception:
                pass

        idx_map: Dict[str, List[int]] = {}
        chunks: List[bytes] = []
        offset = 0
        for w, raw in items:
            length = len(raw)
            idx_map[w] = [offset, length]
            chunks.append(raw)
            offset += length

        tmp_bin = bin_path.with_suffix(".bin.tmp")
        with open(tmp_bin, "wb") as f:
            for c in chunks:
                f.write(c)
        os.replace(tmp_bin, bin_path)

        tmp_idx = idx_path.with_suffix(".json.tmp")
        tmp_idx.write_text(json.dumps(idx_map, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp_idx, idx_path)

        total_bytes += offset
        non_empty_packs += 1

    # Ensure curated priority samples appear at the front of sample_words
    priority_present = [w for w, _ in CURATED_PRIORITY_WORDS if w in harvested][:25]
    extra_samples = [w for w in sorted(harvested.keys()) if w not in priority_present][:10]
    sample_words = priority_present + extra_samples

    manifest = {
        "format": "real_photo_webp",
        "version": VERSION,
        "dimensions": f"{IMG_W}x{IMG_H}",
        "pack_count": non_empty_packs,
        "total_words": len(harvested),
        "total_webp_bytes": total_bytes,
        "total_pack_mb": round(total_bytes / (1024 * 1024), 2),
        "avg_webp_bytes": round(total_bytes / max(1, len(harvested)), 1),
        "sources": dict(sorted(sources_count.items())),
        "sample_words": sample_words,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    tmp_manifest = REAL_MANIFEST_PATH.with_suffix(".json.tmp")
    tmp_manifest.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_manifest, REAL_MANIFEST_PATH)

    print(
        f"[pack] DONE in {time.perf_counter() - t0:.1f}s | words={len(harvested):,} | "
        f"packs={non_empty_packs} (reused={reused_packs}) | size={manifest['total_pack_mb']:.2f} MB | "
        f"avg={manifest['avg_webp_bytes']:.0f} B/photo | has_词典={'词典' in harvested}",
        flush=True,
    )
    return manifest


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


def upload_real_packs_to_r2(bucket: str, workers: int = 12) -> None:
    if not REAL_MANIFEST_PATH.is_file():
        raise FileNotFoundError(f"Missing real manifest: {REAL_MANIFEST_PATH}. Run harvest first.")

    wrangler_cmd = discover_wrangler_cmd()
    wrangler_toml = REPO_ROOT / "cloudflare" / "wrangler.toml"
    print(f"[upload] Using Wrangler command: {' '.join(wrangler_cmd)}", flush=True)

    upload_plan: List[Tuple[str, Path, str]] = []
    for idx_file in sorted(REAL_IDX_DIR.glob("*.json")):
        hx = idx_file.stem
        bin_file = REAL_PACKS_DIR / f"{hx}.bin"
        if not bin_file.is_file() or bin_file.stat().st_size == 0:
            continue
        upload_plan.append((f"real_idx/{hx}.json", idx_file, "application/json"))
        upload_plan.append((f"real_packs/{hx}.bin", bin_file, "application/octet-stream"))
    upload_plan.append(("real_manifest.json", REAL_MANIFEST_PATH, "application/json"))

    state = _load_upload_state()
    uploaded_map: Dict[str, Dict[str, Any]] = state["uploaded"]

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
        f"[upload] Bucket={bucket} | total={len(upload_plan)} | cached={skipped} | pending={len(pending)} | workers={workers}",
        flush=True,
    )
    if not pending:
        print("[upload] All real photo packs already up-to-date in R2.", flush=True)
        return

    manifest_items = [it for it in pending if it[0] == "real_manifest.json"]
    shard_items = [it for it in pending if it[0] != "real_manifest.json"]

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
            str(wrangler_toml),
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
                lines = [ln.strip() for ln in (proc.stderr or proc.stdout).splitlines() if ln.strip()]
                last_err = f"rc={proc.returncode}: {(lines[-1] if lines else 'unknown')[:150]}"
            except subprocess.TimeoutExpired:
                last_err = "timeout(90s)"
            except Exception as exc:
                last_err = str(exc)[:150]
            if attempt < 3:
                time.sleep(1.5 * attempt)
        return (key, False, last_err)

    def _run_batch(items: List[Tuple[str, Path, str, str, int]], max_w: int) -> None:
        nonlocal completed
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, max_w)) as ex:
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
        _run_batch(shard_items, workers)
    if manifest_items and not failed:
        _run_batch(manifest_items, 1)

    _save_upload_state_atomic(state)
    if failed:
        raise RuntimeError(f"R2 upload finished with {len(failed)} failures (re-run --upload-only to resume).")
    print(
        f"[upload] SUCCESS: All {len(upload_plan)} real-photo objects uploaded to '{bucket}' in {time.perf_counter() - t0:.1f}s!",
        flush=True,
    )


def _ensure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def main() -> int:
    _ensure_utf8_stdio()
    parser = argparse.ArgumentParser(
        description="Purge old synthetic R2 packs and harvest/upload REAL WebP vocabulary photos to Cloudflare R2"
    )
    parser.add_argument("--purge-old", action="store_true", help="Delete all 513 old synthetic packs/*, idx/*, manifest.json from R2")
    parser.add_argument("--harvest-and-upload", action="store_true", help="Harvest real photos, pack to FNV-1a real_packs, and upload to R2")
    parser.add_argument("--harvest-only", action="store_true", help="Only harvest and pack real WebP photos locally")
    parser.add_argument("--upload-only", action="store_true", help="Only upload already-built real_packs to R2")
    parser.add_argument("--max-words", type=int, default=DEFAULT_MAX_WORDS, help="Max target concrete vocabulary words to harvest (default: 78333; 0 = unlimited)")
    parser.add_argument("--no-limit", action="store_true", help="Harvest all concrete words from the entire dictionary with no limit")
    parser.add_argument("--skip-existing-packs", action="store_true", help="Reuse existing local packs/cache and skip rewriting unchanged pack shards")
    parser.add_argument("--reset-meta", action="store_true", help="Ignore saved harvest_meta.json and re-resolve Wikipedia URLs from scratch")
    parser.add_argument("--workers", type=int, default=16, help="Parallel worker threads for purge/upload (default: 16)")
    parser.add_argument("--bucket", default=DEFAULT_BUCKET, help="Target Cloudflare R2 bucket name")
    parser.add_argument("--csv-path", default=str(DEFAULT_CSV_PATH), help="Optional path to Hanzii CSV vocabulary file")
    args = parser.parse_args()

    if not any((args.purge_old, args.harvest_and_upload, args.harvest_only, args.upload_only)):
        parser.error("Specify at least one action: --purge-old, --harvest-and-upload, --harvest-only, or --upload-only")

    csv_file = Path(args.csv_path) if args.csv_path else None
    effective_max_words = 0 if (args.no_limit or args.max_words <= 0) else args.max_words

    if args.purge_old:
        purge_old_r2_objects(bucket=args.bucket, workers=max(1, args.workers))

    if args.harvest_and_upload or args.harvest_only:
        harvest_and_pack_real_photos(
            max_words=effective_max_words,
            workers=max(1, args.workers),
            csv_path=csv_file,
            skip_existing_packs=args.skip_existing_packs,
            reset_meta=args.reset_meta,
        )

    if args.harvest_and_upload or args.upload_only:
        upload_real_packs_to_r2(bucket=args.bucket, workers=max(1, min(args.workers, 16)))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
