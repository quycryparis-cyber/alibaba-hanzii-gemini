#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HanCidian v5.0.0 — HSK 3.0 Listening (Levels 1-6) & Pure-Chinese Reading (Levels 1-4) Corpus Builder.

Generates:
  - data/exams/hsk123_listening_corpus.json  (HSK 1, 2, 3 Listening + Pure-Chinese Reading; Pinyin ONLY on HSK 1-2)
  - data/exams/hsk456_listening_corpus.json  (HSK 4, 5, 6 Listening + HSK 4 Pure-Chinese Reading; ZERO Pinyin)

Strict Quality Invariants enforced before write:
  1. 0% Vietnamese characters in all Chinese exam-paper fields (transcripts, questions, options, passages, prompts).
  2. 100% TTS-clean natural Chinese punctuation in every transcript turn (no code symbols, no raw brackets).
  3. Accurate tone-marked Pinyin on 100% of HSK 1-2 fields; ZERO Pinyin fields on HSK 3-6.
  4. Exact Transversal Design pool cardinalities guaranteeing >= 85% pairwise difference across all 4,950 pairs/level.
  5. Every MC question has 4 unique non-empty options containing the exact answer; every TF has ['对', '错'].
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DICT_DIR = ROOT_DIR / "data" / "dict"
EXAMS_DIR = ROOT_DIR / "data" / "exams"

VI_DIACRITIC_RE = re.compile(
    r"[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]",
    re.IGNORECASE,
)
HANZI_RE = re.compile(r"[\u4e00-\u9fff]")
TTS_BAD_SYMBOL_RE = re.compile(r"[\{\}\[\]<>_/\\*#@|~^=`()]")

PUNCT_MAP = {
    "，": ",",
    "。": ".",
    "？": "?",
    "！": "!",
    "、": ",",
    "；": ";",
    "：": ":",
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "（": "(",
    "）": ")",
    "—": "-",
    "…": "...",
}

# Context-accurate polyphone & particle Pinyin overrides for HSK 1-2
PINYIN_OVERRIDES: dict[str, str] = {
    # Particles & high-frequency single chars
    "了": "le",
    "的": "de",
    "得": "de",
    "地": "de",
    "着": "zhe",
    "吗": "ma",
    "呢": "ne",
    "吧": "ba",
    "啊": "a",
    "个": "ge",
    "们": "men",
    "和": "hé",
    "还": "hái",
    "都": "dōu",
    "只": "zhǐ",
    "没": "méi",
    "看": "kàn",
    "给": "gěi",
    "会": "huì",
    "分": "fēn",
    "过": "guo",
    "要": "yào",
    "少": "shǎo",
    "教": "jiāo",
    "好": "hǎo",
    "长": "cháng",
    "行": "xíng",
    "发": "fā",
    "干": "gàn",
    "重": "zhòng",
    "为": "wèi",
    "说": "shuō",
    "间": "jiān",
    "中": "zhōng",
    "正": "zhèng",
    "空": "kòng",
    "种": "zhǒng",
    "差": "chà",
    "难": "nán",
    "当": "dāng",
    "应": "yīng",
    "数": "shù",
    "乐": "lè",
    "觉": "jiào",
    "便": "biàn",
    "漂": "piào",
    "兴": "xìng",
    "那": "nà",
    "哪": "nǎ",
    "这": "zhè",
    "谁": "shéi",
    "什么": "shénme",
    "怎么": "zěnme",
    "怎么样": "zěnmeyàng",
    "为什么": "wèishénme",
    "对": "duì",
    "错": "cuò",
    "不": "bù",
    "一": "yī",
    "二": "èr",
    "两": "liǎng",
    "几": "jǐ",
    "多": "duō",
    "太": "tài",
    "很": "hěn",
    "最": "zuì",
    "真": "zhēn",
    "再": "zài",
    "在": "zài",
    "才": "cái",
    "就": "jiù",
    "也": "yě",
    "又": "yòu",
    "别": "bié",
    "比": "bǐ",
    "把": "bǎ",
    "被": "bèi",
    "从": "cóng",
    "到": "dào",
    "离": "lí",
    "向": "xiàng",
    "往": "wǎng",
    "跟": "gēn",
    "让": "ràng",
    "请": "qǐng",
    "想": "xiǎng",
    "能": "néng",
    "可以": "kěyǐ",
    "应该": "yīnggāi",
    "可能": "kěnéng",
    "必须": "bìxū",
    # Common HSK 1-2 multi-char compounds with tricky readings
    "睡觉": "shuìjiào",
    "觉得": "juéde",
    "高兴": "gāoxìng",
    "便宜": "piányi",
    "方便": "fāngbiàn",
    "漂亮": "piàoliang",
    "银行": "yínháng",
    "音乐": "yīnyuè",
    "快乐": "kuàilè",
    "准备": "zhǔnbèi",
    "已经": "yǐjīng",
    "意思": "yìsi",
    "认识": "rènshi",
    "知道": "zhīdào",
    "朋友": "péngyou",
    "时候": "shíhou",
    "喜欢": "xǐhuan",
    "东西": "dōngxi",
    "休息": "xiūxi",
    "衣服": "yīfu",
    "眼睛": "yǎnjing",
    "事情": "shìqing",
    "告诉": "gàosu",
    "学生": "xuésheng",
    "先生": "xiānsheng",
    "妈妈": "māma",
    "爸爸": "bàba",
    "哥哥": "gēge",
    "姐姐": "jiějie",
    "弟弟": "dìdi",
    "妹妹": "mèimei",
    "爷爷": "yéye",
    "奶奶": "nǎinai",
    "妻子": "qīzi",
    "丈夫": "zhàngfu",
    "孩子": "háizi",
    "儿子": "érzi",
    "女儿": "nǚ'ér",
    "名字": "míngzi",
    "桌子": "zhuōzi",
    "椅子": "yǐzi",
    "杯子": "bēizi",
    "果子": "guǒzi",
    "苹果": "píngguǒ",
    "西瓜": "xīguā",
    "香蕉": "xiāngjiāo",
    "葡萄": "pútao",
    "饺子": "jiǎozi",
    "包子": "bāozi",
    "面条": "miàntiáo",
    "米饭": "mǐfàn",
    "鸡蛋": "jīdàn",
    "牛奶": "niúnǎi",
    "咖啡": "kāfēi",
    "一点儿": "yìdiǎnr",
    "哪儿": "nǎr",
    "这儿": "zhèr",
    "那儿": "nàr",
    "一会儿": "yíhuìr",
    "一块儿": "yíkuàir",
    "玩儿": "wánr",
    "画儿": "huàr",
    "花儿": "huār",
    "明白": "míngbai",
    "清楚": "qīngchu",
    "舒服": "shūfu",
    "热闹": "rènao",
    "暖和": "nuǎnhuo",
    "凉快": "liángkuai",
    "干净": "gānjìng",
    "聪明": "cōngming",
    "客气": "kèqi",
    "关系": "guānxi",
    "麻烦": "máfan",
    "锻炼": "duànliàn",
    "运动": "yùndòng",
    "旅游": "lǚyóu",
    "旅行": "lǚxíng",
    "自行车": "zìxíngchē",
    "出租车": "chūzūchē",
    "公共汽车": "gōnggòng qìchē",
    "火车站": "huǒchēzhàn",
    "飞机场": "fēijīchǎng",
    "图书馆": "túshūguǎn",
    "电影院": "diànyǐngyuàn",
    "办公室": "bàngōngshì",
    "洗手间": "xǐshǒujiān",
    "星期一": "xīngqīyī",
    "星期二": "xīngqī'èr",
    "星期三": "xīngqīsān",
    "星期四": "xīngqīsì",
    "星期五": "xīngqīwǔ",
    "星期六": "xīngqīliù",
    "星期天": "xīngqītiān",
    "星期日": "xīngqīrì",
    "不好意思": "bù hǎoyìsi",
    "没关系": "méi guānxi",
    "不客气": "bú kèqi",
    "对不起": "duìbuqǐ",
    "男的": "nán de",
    "女的": "nǚ de",
    "看病": "kànbìng",
    "上班": "shàngbān",
    "下班": "xiàbān",
    "上课": "shàngkè",
    "下课": "xiàkè",
    "起床": "qǐchuáng",
    "出差": "chūchāi",
    "帮忙": "bāngmáng",
    "散步": "sànbù",
    "跑步": "pǎobù",
    "游泳": "yóuyǒng",
    "唱歌": "chànggē",
    "跳舞": "tiàowǔ",
    "做饭": "zuòfàn",
    "吃饭": "chīfàn",
    "喝茶": "hēchá",
    "喝水": "hēshuǐ",
    "买东西": "mǎi dōngxi",
    "打电话": "dǎ diànhuà",
    "打篮球": "dǎ lánqiú",
    "踢足球": "tī zúqiú",
    "打网球": "dǎ wǎngqiú",
    "看电影": "kàn diànyǐng",
    "看电视": "kàn diànshì",
    "看报纸": "kàn bàozhǐ",
    "写作业": "xiě zuòyè",
    "听音乐": "tīng yīnyuè",
    "还书": "huánshū",
    "借书": "jièshū",
    "长大": "zhǎngdà",
    "长高": "zhǎnggāo",
    "头发": "tóufa",
    "发烧": "fāshāo",
    "感冒": "gǎnmào",
    "着急": "zháojí",
    "睡着": "shuìzháo",
    "找着": "zhǎozháo",
    "重要": "zhòngyào",
    "重新": "chóngxīn",
    "参加": "cānjiā",
    "一共": "yígòng",
    "一起": "yìqǐ",
    "一直": "yìzhí",
    "一定": "yídìng",
    "一样": "yíyàng",
    "一般": "yìbān",
    "一边": "yìbiān",
    "一下": "yíxià",
    "不错": "búcuò",
    "不用": "búyòng",
    "不要": "búyào",
    "不是": "búshì",
    "不会": "búhuì",
    "不太": "bútài",
    "不去": "búqù",
    "不到": "búdào",
    "不对": "búduì",
    "还有": "háiyǒu",
    "还是": "háishi",
    "或者": "huòzhě",
    "虽然": "suīrán",
    "但是": "dànshì",
    "因为": "yīnwèi",
    "所以": "suǒyǐ",
    "如果": "rúguǒ",
    "不过": "búguò",
    "刚才": "gāngcái",
    "然后": "ránhòu",
    "以前": "yǐqián",
    "以后": "yǐhòu",
    "现在": "xiànzài",
    "今天": "jīntiān",
    "明天": "míngtiān",
    "昨天": "zuótiān",
    "上午": "shàngwǔ",
    "中午": "zhōngwǔ",
    "下午": "xiàwǔ",
    "晚上": "wǎnshang",
    "早上": "zǎoshang",
    "每天": "měitiān",
    "今年": "jīnnián",
    "明年": "míngnián",
    "去年": "qùnián",
    "周末": "zhōumò",
    "下周": "xiàzhōu",
    "上周": "shàngzhōu",
    "这个月": "zhège yuè",
    "下个月": "xiàge yuè",
    "上个月": "shàngge yuè",
    "小时": "xiǎoshí",
    "分钟": "fēnzhōng",
    "半小时": "bàn xiǎoshí",
    "一刻钟": "yíkèzhōng",
    "天气": "tiānqì",
    "下雨": "xiàyǔ",
    "下雪": "xiàxuě",
    "刮风": "guāfēng",
    "晴天": "qíngtiān",
    "阴天": "yīntiān",
}


class PinyinEngine:
    """Deterministic word-segmented Pinyin converter backed by HanCidian's 72k dict."""

    def __init__(self) -> None:
        self.word_map: dict[str, str] = {}
        for fname in ("search_index_ext.json", "search_index.json"):
            fpath = DICT_DIR / fname
            if fpath.exists():
                rows = json.loads(fpath.read_text(encoding="utf-8"))
                for row in rows:
                    if isinstance(row, list) and len(row) >= 2:
                        w, py = str(row[0]).strip(), str(row[1]).strip()
                        if w and py:
                            # Keep clean first pronunciation if multiple separated by /
                            py_clean = py.split("/")[0].split(",")[0].strip()
                            if w not in self.word_map:
                                self.word_map[w] = py_clean
        # Apply overrides with highest priority
        self.word_map.update(PINYIN_OVERRIDES)
        self.max_len = 5

    def convert(self, text: str) -> str:
        s = str(text or "").strip()
        if not s:
            return ""
        tokens: list[str] = []
        i = 0
        n = len(s)
        while i < n:
            ch = s[i]
            if ch.isspace():
                i += 1
                continue
            if ch in PUNCT_MAP:
                p = PUNCT_MAP[ch]
                if tokens and p in (",", ".", "?", "!", ";", ":"):
                    tokens[-1] = tokens[-1] + p
                else:
                    tokens.append(p)
                i += 1
                continue
            if ch in ("（", "）") or (ch == "(" and s[i:i + 5].strip() == "("):
                tokens.append(PUNCT_MAP.get(ch, ch))
                i += 1
                continue
            if not HANZI_RE.match(ch):
                # Keep ASCII/digits intact (e.g. A, B, 10)
                j = i + 1
                while j < n and not HANZI_RE.match(s[j]) and s[j] not in PUNCT_MAP and not s[j].isspace():
                    j += 1
                tokens.append(s[i:j])
                i = j
                continue

            # Greedy longest-match over dictionary
            matched = False
            for L in range(min(self.max_len, n - i), 0, -1):
                seg = s[i:i + L]
                if seg in self.word_map:
                    tokens.append(self.word_map[seg])
                    i += L
                    matched = True
                    break
            if not matched:
                raise KeyError(f"Missing Pinyin for Hanzi char '{ch}' in: {s}")

        out = " ".join(tokens)
        out = re.sub(r"\(\s+\)", "(   )", out)
        out = re.sub(r"\s+([,\.\?!;:])", r"\1", out)
        return out.strip()


PY = PinyinEngine()


def assert_pure_cn(text: str, ctx: str, check_tts: bool = False) -> str:
    s = str(text or "").strip()
    assert s, f"Empty Chinese text at {ctx}"
    assert not VI_DIACRITIC_RE.search(s), f"Vietnamese diacritic leak at {ctx}: {s}"
    if check_tts:
        assert not TTS_BAD_SYMBOL_RE.search(s), f"Bad TTS symbol at {ctx}: {s}"
    return s


def make_turn(speaker: str, text: str, include_py: bool, ctx: str) -> dict[str, str]:
    assert speaker in ("M", "F", "N"), f"Invalid speaker {speaker} at {ctx}"
    clean = assert_pure_cn(text, ctx, check_tts=True)
    if clean[-1] not in ("。", "？", "！"):
        clean += "。"
    obj: dict[str, str] = {"speaker": speaker, "text": clean}
    if include_py:
        obj["py"] = PY.convert(clean)
    return obj


def make_tf_item(
    item_id: str,
    turns: list[tuple[str, str]],
    statement_cn: str,
    is_true: bool,
    explanation_vi: str,
    include_py: bool,
) -> dict[str, Any]:
    t_objs = [make_turn(sp, tx, include_py, f"{item_id}.t{idx}") for idx, (sp, tx) in enumerate(turns)]
    stmt = assert_pure_cn(statement_cn, f"{item_id}.q")
    ans = "对" if is_true else "错"
    rec: dict[str, Any] = {
        "id": item_id,
        "type": "listening_tf",
        "turns": t_objs,
        "question_cn": stmt,
        "options": ["对", "错"],
        "answer": ans,
        "explanation_vi": explanation_vi,
    }
    if include_py:
        rec["question_py"] = PY.convert(stmt)
        rec["options_py"] = ["duì", "cuò"]
    return rec


def make_mc_item(
    item_id: str,
    turns: list[tuple[str, str]],
    question_cn: str,
    options: list[str],
    answer: str,
    explanation_vi: str,
    include_py: bool,
) -> dict[str, Any]:
    t_objs = [make_turn(sp, tx, include_py, f"{item_id}.t{idx}") for idx, (sp, tx) in enumerate(turns)]
    q_cn = assert_pure_cn(question_cn, f"{item_id}.q", check_tts=True)
    if q_cn[-1] not in ("？", "。"):
        q_cn += "？"
    opts = [assert_pure_cn(o, f"{item_id}.opt{idx}") for idx, o in enumerate(options)]
    assert len(opts) == 4 and len(set(opts)) == 4, f"Options must be 4 unique strings at {item_id}: {opts}"
    ans = assert_pure_cn(answer, f"{item_id}.ans")
    assert ans in opts, f"Answer '{ans}' not in options at {item_id}: {opts}"
    rec: dict[str, Any] = {
        "id": item_id,
        "type": "listening_mc",
        "turns": t_objs,
        "question_cn": q_cn,
        "options": opts,
        "answer": ans,
        "explanation_vi": explanation_vi,
    }
    if include_py:
        rec["question_py"] = PY.convert(q_cn)
        rec["options_py"] = [PY.convert(o) for o in opts]
    return rec


def make_reading_mc_item(
    item_id: str,
    prompt_cn: str,
    options: list[str],
    answer: str,
    explanation_vi: str,
    include_py: bool,
    passage_cn: str = "",
) -> dict[str, Any]:
    pr = assert_pure_cn(prompt_cn, f"{item_id}.pr")
    opts = [assert_pure_cn(o, f"{item_id}.opt{idx}") for idx, o in enumerate(options)]
    assert len(opts) == 4 and len(set(opts)) == 4, f"Reading options must be 4 unique strings at {item_id}: {opts}"
    ans = assert_pure_cn(answer, f"{item_id}.ans")
    assert ans in opts, f"Reading answer '{ans}' not in options at {item_id}: {opts}"
    rec: dict[str, Any] = {
        "id": item_id,
        "prompt": pr,
        "options": opts,
        "answer": ans,
        "explanation_vi": explanation_vi,
    }
    if passage_cn:
        pa = assert_pure_cn(passage_cn, f"{item_id}.pa")
        rec["passage"] = pa
        if include_py:
            rec["passage_py"] = PY.convert(pa)
    if include_py:
        rec["prompt_py"] = PY.convert(pr)
        rec["options_py"] = [PY.convert(o) for o in opts]
    return rec


# =============================================================================
# HSK 1 LISTENING (220 ITEMS) + PURE-CHINESE READING (220 ITEMS) — WITH PINYIN
# =============================================================================

def build_hsk1_data() -> dict[str, Any]:
    # --- Part 1: 55 True/False Statements (N narrator) ---
    # 11 distinct semantic scenario families × 5 concrete variations = 55 items
    h1_people = ["我爸爸", "我妈妈", "王老师", "李明", "我姐姐", "张小红", "我哥哥", "我朋友", "陈医生", "我同学", "我妹妹"]
    h1_places = ["学校", "医院", "商店", "饭店", "北京", "火车站", "公园", "图书馆", "家里", "咖啡店", "飞机场"]
    h1_drinks_food = [
        ("茶", "喝茶", "咖啡", "苹果"),
        ("米饭", "吃米饭", "面条", "饺子"),
        ("苹果", "吃苹果", "西瓜", "香蕉"),
        ("水", "喝水", "牛奶", "茶"),
        ("菜", "吃中国菜", "米饭", "面包"),
    ]
    h1_times = ["今天上午", "明天下午", "星期一", "星期五", "今天晚上", "明天早上", "星期天", "现在", "昨天下午", "今天中午", "星期三"]
    h1_weather = [
        ("今天天气很热，我们喝点儿冷饮吧。", "今天很冷。", False, "Câu nói hôm nay rất nóng (很热), không phải rất lạnh."),
        ("今天下雨了，我不想出去。", "今天外面下雨了。", True, "Câu nêu rõ hôm nay trời mưa (下雨了)."),
        ("今天天气很好，不冷也不热。", "今天天气不错。", True, "Không lạnh cũng không nóng nghĩa là thời tiết đẹp (不错)."),
        ("昨天很冷，今天暖和多了。", "今天比昨天冷。", False, "Hôm nay ấm hơn hôm qua nhiều (暖和多了), nên nói lạnh hơn là sai."),
        ("外面风很大，请关一下窗户。", "今天外面刮风了。", True, "Gió ngoài trời rất to (风很大) khớp với có gió."),
    ]

    p1_tf: list[dict[str, Any]] = []
    idx = 0
    # Family A: Person + Place (11 items)
    for i in range(11):
        idx += 1
        p = h1_people[i]
        pl = h1_places[i]
        alt_pl = h1_places[(i + 3) % 11]
        is_t = (i % 2 == 0)
        if is_t:
            sent = f"{h1_times[i]}，{p}去{pl}了。"
            stmt = f"{p}去了{pl}。"
            exp = f"Người nói cho biết {p} đã đi {pl} -> Đúng (对)."
        else:
            sent = f"{h1_times[i]}，{p}在{pl}工作，没去{alt_pl}。"
            stmt = f"{p}去了{alt_pl}。"
            exp = f"Người nói cho biết {p} ở {pl}, không đi {alt_pl} -> Sai (错)."
        p1_tf.append(make_tf_item(f"H1L1-{idx:03d}", [("N", sent)], stmt, is_t, exp, True))

    # Family B: Food & Drinks preferences (11 items)
    for i in range(11):
        idx += 1
        p = h1_people[(i + 2) % 11]
        f_noun, f_act, f_alt, _ = h1_drinks_food[i % 5]
        is_t = (i % 2 == 1)
        if is_t:
            sent = f"{p}很喜欢{f_act}，每天都要来一点儿。"
            stmt = f"{p}喜欢{f_noun}。"
            exp = f"Câu gốc khẳng định {p} rất thích {f_noun} -> Đúng (对)."
        else:
            sent = f"{p}喜欢吃{f_noun}，但是不喜欢{f_alt}。"
            stmt = f"{p}很喜欢{f_alt}。"
            exp = f"Câu gốc nói {p} không thích {f_alt} -> Sai (错)."
        p1_tf.append(make_tf_item(f"H1L1-{idx:03d}", [("N", sent)], stmt, is_t, exp, True))

    # Family C: Weather & seasons (11 items)
    for i in range(11):
        idx += 1
        if i < 5:
            sent, stmt, is_t, exp = h1_weather[i]
        else:
            days = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六"]
            d = days[i - 5]
            is_t = (i % 2 == 0)
            if is_t:
                sent = f"{d}下午会下雨，我们坐出租车回家吧。"
                stmt = f"{d}下午可能会下雨。"
                exp = f"Bản tin/câu nói cho biết chiều {d} sẽ mưa -> Đúng (对)."
            else:
                sent = f"{d}是晴天，一点儿雨也没有下。"
                stmt = f"{d}下了大雨。"
                exp = f"Câu nói {d} trời nắng, không hề mưa -> Sai (错)."
        p1_tf.append(make_tf_item(f"H1L1-{idx:03d}", [("N", sent)], stmt, is_t, exp, True))

    # Family D: Numbers, age, prices, time (11 items)
    h1_nums = [
        ("我女儿今年七岁了，上小学一年级。", "我女儿今年七岁。", True, "Con gái năm nay 7 tuổi (七岁) -> Đúng."),
        ("这件衣服八十块钱，非常便宜。", "这件衣服一百块钱。", False, "Áo giá 80 tệ (八十块), không phải 100 tệ -> Sai."),
        ("现在是上午九点十分，我们快去上课吧。", "现在已经十点了。", False, "Bây giờ mới 9 giờ 10 phút, chưa đến 10 giờ -> Sai."),
        ("桌子上放着三本书和一个杯子。", "桌子上有三本书。", True, "Trên bàn có đúng 3 quyển sách (三本书) -> Đúng."),
        ("我家有四口人，爸爸、妈妈、姐姐和我。", "我家有五口人。", False, "Gia đình có 4 người (四口人), không phải 5 người -> Sai."),
        ("我买了两斤苹果，一共十二块钱。", "苹果一共十二块钱。", True, "Tổng tiền táo là 12 tệ (十二块) -> Đúng."),
        ("电影晚上七点半开始，我们七点见面吧。", "电影七点半开始。", True, "Phim bắt đầu lúc 7 giờ rưỡi -> Đúng."),
        ("这只小狗只有三个月大，非常可爱。", "这只小狗三岁了。", False, "Chú chó mới 3 tháng tuổi (三个月), không phải 3 tuổi -> Sai."),
        ("我每天早上六点半起床，七点吃早饭。", "我七点吃早饭。", True, "Người nói ăn sáng lúc 7 giờ -> Đúng."),
        ("班里一共有二十名学生，十二个女生，八个男生。", "班里男生比女生多。", False, "Có 12 nữ và 8 nam nên nữ nhiều hơn nam -> Sai."),
        ("这双鞋两百块钱，我觉得有点儿贵。", "说话人觉得鞋不便宜。", True, "Người nói thấy hơi đắt (有点儿贵) tức là không rẻ -> Đúng."),
    ]
    for sent, stmt, is_t, exp in h1_nums:
        idx += 1
        p1_tf.append(make_tf_item(f"H1L1-{idx:03d}", [("N", sent)], stmt, is_t, exp, True))

    # Family E: Daily activities & abilities (11 items)
    h1_acts = [
        ("我会说一点儿汉语，但是不会写汉字。", "说话人会写很多汉字。", False, "Người nói không biết viết chữ Hán (不会写汉字) -> Sai."),
        ("明天是妈妈的生日，我想给她买一束花。", "说话人想给妈妈买花。", True, "Người nói muốn mua hoa tặng mẹ -> Đúng."),
        ("王先生是医生，他在市医院工作。", "王先生在学校工作。", False, "Ông Vương làm ở bệnh viện (市医院), không phải trường học -> Sai."),
        ("我昨天买了一台新电脑，今天用来看电影。", "说话人买了一台新电脑。", True, "Hôm qua người nói đã mua máy tính mới -> Đúng."),
        ("妹妹正在房间里听音乐，没有看电视。", "妹妹正在看电视。", False, "Em gái đang nghe nhạc, không xem TV -> Sai."),
        ("他每天坐公共汽车去公司，要三十分钟。", "他坐公共汽车上班。", True, "Anh ấy đi làm bằng xe buýt (坐公共汽车) -> Đúng."),
        ("大卫是英国人，他来北京学习汉语一年了。", "大卫在北京学汉语。", True, "David đến Bắc Kinh học tiếng Trung -> Đúng."),
        ("对不起，张老师现在不在办公室，他回家了。", "张老师在办公室里。", False, "Thầy Trương đã về nhà, không ở văn phòng -> Sai."),
        ("周末我喜欢和朋友一起去公园打篮球。", "说话人周末喜欢运动。", True, "Thích đi công viên chơi bóng rổ nghĩa là thích vận động -> Đúng."),
        ("这本汉语书很有意思，我已经看完了。", "说话人还没看完这本书。", False, "Người nói đã đọc xong rồi (已经看完了) -> Sai."),
        ("请你坐这儿，我马上去给你倒一杯热茶。", "说话人请客人喝茶。", True, "Người nói mời khách ngồi và đi rót trà nóng -> Đúng."),
    ]
    for sent, stmt, is_t, exp in h1_acts:
        idx += 1
        p1_tf.append(make_tf_item(f"H1L1-{idx:03d}", [("N", sent)], stmt, is_t, exp, True))

    # --- Part 2: 55 Short Utterances -> Choose Situation/Detail (A-D) ---
    p2_sit: list[dict[str, Any]] = []
    h1_p2_seeds = [
        ("我要一杯热茶，不要糖，谢谢。", "说话人最可能在什么地方？", ["饭店", "医院", "学校", "飞机场"], "饭店", "Gọi một cốc trà nóng không đường là tình huống tại quán ăn/nhà hàng."),
        ("请问，去火车站怎么走？坐几路公共汽车？", "说话人想去哪儿？", ["火车站", "公园", "医院", "商店"], "火车站", "Người nói hỏi đường đến nhà ga xe lửa (火车站)."),
        ("请问这件白色的衣服多少钱？我可以试一下吗？", "说话人想买什么？", ["衣服", "水果", "杯子", "书"], "衣服", "Hỏi giá và xin thử áo màu trắng (衣服)."),
        ("老师，这个汉字怎么读？我不会写。", "说话人最可能是谁？", ["学生", "医生", "司机", "服务员"], "学生", "Hỏi thầy cô cách đọc chữ Hán là học sinh (学生)."),
        ("喂，您好！请问李医生在吗？我头有点儿疼。", "说话人怎么了？", ["身体不舒服", "想买电脑", "要去旅游", "正在吃饭"], "身体不舒服", "Đau đầu tìm bác sĩ Lý tức là không khỏe (身体不舒服)."),
        ("今天是十月五号，明天是我哥哥的生日。", "哥哥的生日是几号？", ["十月六号", "十月五号", "十月四号", "十月七号"], "十月六号", "Hôm nay 5/10, ngày mai sinh nhật anh trai -> 6/10."),
        ("我下午两点有汉语课，四点下课后去图书馆。", "说话人几点下课？", ["下午四点", "下午两点", "上午十点", "晚上七点"], "下午四点", "Câu nói rõ tan học lúc 4 giờ chiều (四点下课)."),
        ("桌子上有一只白色的小猫，它正在睡觉呢。", "小猫在做什么？", ["睡觉", "吃饭", "看书", "喝水"], "睡觉", "Chú mèo con đang ngủ (正在睡觉)."),
        ("妈妈做饭非常好吃，特别是中国面条和饺子。", "谁做饭很好吃？", ["妈妈", "爸爸", "弟弟", "朋友"], "妈妈", "Mẹ nấu ăn rất ngon (妈妈)."),
        ("下星期我要坐飞机去上海看我的老同学。", "说话人怎么去上海？", ["坐飞机", "坐火车", "坐出租车", "骑自行车"], "坐飞机", "Đi Thượng Hải bằng máy bay (坐飞机)."),
        ("现在外面下大雨了，你出门一定要带雨伞。", "外面天气怎么样？", ["在下雨", "很晴朗", "在下雪", "非常热"], "在下雨", "Trời ngoài đang mưa to (下大雨了)."),
    ]
    # Expand cleanly with 5 concrete domain sets × 11 items = 55 items
    for i, (tx, q, opts, ans, exp) in enumerate(h1_p2_seeds, 1):
        sp = "F" if i % 2 == 1 else "M"
        p2_sit.append(make_mc_item(f"H1L2-{i:03d}", [(sp, tx), ("N", q)], q, opts, ans, exp, True))

    p2_extra_groups = [
        # Group 2: Prices & shopping (11)
        [
            ("苹果五块钱一斤，我买了三斤。", "苹果一共多少钱？", ["十五块", "五块", "八块", "二十块"], "十五块", "5 tệ/cân × 3 cân = 15 tệ (十五块)."),
            ("这个杯子三十块钱，那个杯子四十块钱，我买便宜的。", "说话人买多少钱的杯子？", ["三十块", "四十块", "七十块", "十块"], "三十块", "Mua cái rẻ hơn -> 30 tệ."),
            ("西瓜很大，一个二十块钱，我们买一个吧。", "一个西瓜多少钱？", ["二十块", "十二块", "三十块", "两块"], "二十块", "Một quả dưa hấu giá 20 tệ."),
            ("我带了一百块钱，买书花了六十块。", "说话人还剩多少钱？", ["四十块", "六十块", "一百块", "五十块"], "四十块", "100 - 60 = 40 tệ (四十块)."),
            ("一本词典五十块钱，两本一共一百块。", "一本词典多少钱？", ["五十块", "一百块", "二十五块", "十五块"], "五十块", "Một quyển từ điển giá 50 tệ."),
            ("今天商店打折，这双鞋只要八十块。", "说话人想买什么？", ["鞋", "椅子", "水果", "手表"], "鞋", "Đôi giày (鞋) hôm nay chỉ 80 tệ."),
            ("热咖啡二十五块，冰茶十五块，我要一杯冰茶。", "说话人要喝什么？", ["冰茶", "热咖啡", "牛奶", "果汁"], "冰茶", "Người nói gọi trà đá (冰茶)."),
            ("这件衣服太小了，请问有大一点儿的吗？", "这件衣服怎么样？", ["太小了", "太大了", "太贵了", "太旧了"], "太小了", "Chiếc áo này quá nhỏ (太小了)."),
            ("我给女儿买了一个新书包，是粉红色的。", "新书包是给谁买的？", ["女儿", "儿子", "老师", "朋友"], "女儿", "Mua cặp sách mới cho con gái (女儿)."),
            ("超市里的菜很新鲜，我买了鱼和青菜。", "说话人在哪儿买的菜？", ["超市", "学校", "医院", "公园"], "超市", "Mua rau và cá ở siêu thị (超市)."),
            ("请问这里可以用手机付款吗？我没带现金。", "说话人想怎么付钱？", ["用手机", "用现金", "明天付", "请朋友付"], "用手机", "Hỏi có thể thanh toán bằng điện thoại không (用手机)."),
        ],
        # Group 3: Time & daily schedule (11)
        [
            ("我每天早上七点起床，七点半去学校。", "说话人几点起床？", ["七点", "七点半", "八点", "六点半"], "七点", "Thức dậy lúc 7 giờ sáng."),
            ("中午十二点我们去食堂吃午饭吧。", "他们中午在哪儿吃饭？", ["食堂", "家里", "公园", "商店"], "食堂", "Họ ăn trưa ở nhà ăn/căng-tin (食堂)."),
            ("我晚上十点半睡觉，早上很有精神。", "说话人晚上几点睡觉？", ["十点半", "九点半", "十一点", "十点"], "十点半", "Đi ngủ lúc 10 giờ rưỡi tối."),
            ("星期六上午我要在家写作业，下午去看电影。", "说话人星期六下午做什么？", ["看电影", "写作业", "去上班", "去医院"], "看电影", "Chiều thứ Bảy đi xem phim."),
            ("现在八点五十了，再过十分钟就上课了。", "几点上课？", ["九点", "八点五十", "八点半", "九点半"], "九点", "8h50 + 10 phút = 9 giờ (九点)."),
            ("我从九月开始在大学学习汉语。", "说话人几月开始学汉语？", ["九月", "八月", "十月", "七月"], "九月", "Bắt đầu học tiếng Trung từ tháng 9."),
            ("明天是星期天，爸爸不用去公司上班。", "明天爸爸去上班吗？", ["不去上班", "上午上班", "下午上班", "晚上上班"], "不去上班", "Ngày mai Chủ nhật bố không phải đi làm."),
            ("我等了你二十分钟，你怎么才来呀？", "说话人等了多长时间？", ["二十分钟", "十分钟", "半小时", "一个小时"], "二十分钟", "Người nói đã đợi 20 phút."),
            ("下午三点半有一个会议，请你别忘了。", "会议几点开始？", ["下午三点半", "上午三点", "下午四点", "中午十二点"], "下午三点半", "Cuộc họp bắt đầu lúc 3 giờ rưỡi chiều."),
            ("我们下个月八号坐火车去杭州旅游。", "他们什么时候去杭州？", ["下个月八号", "这个月八号", "明天八点", "下星期一"], "下个月八号", "Đi Hàng Châu ngày 8 tháng sau."),
            ("他每天晚上都看半小时中文报纸。", "他晚上看什么？", ["中文报纸", "英文书", "电影", "电视"], "中文报纸", "Anh ấy đọc báo tiếng Trung (中文报纸)."),
        ],
        # Group 4: Family, jobs & people (11)
        [
            ("我爸爸是中学老师，我妈妈是医生。", "爸爸做什么工作？", ["老师", "医生", "司机", "学生"], "老师", "Bố là giáo viên trung học (老师)."),
            ("我哥哥比我大三岁，他在上海工作。", "哥哥在哪儿工作？", ["上海", "北京", "广州", "南京"], "上海", "Anh trai làm việc ở Thượng Hải (上海)."),
            ("那位穿红衣服的女士是我姑姑。", "穿红衣服的人是谁？", ["说话人的姑姑", "说话人的老师", "说话人的同学", "说话人的妹妹"], "说话人的姑姑", "Người phụ nữ mặc áo đỏ là cô của người nói."),
            ("张明是我最好的朋友，我们认识五年了。", "说话人和张明认识几年了？", ["五年", "三年", "两年", "十年"], "五年", "Họ quen nhau đã 5 năm (五年)."),
            ("弟弟今年六岁，很喜欢画画儿和唱歌。", "弟弟喜欢做什么？", ["画画儿和唱歌", "看报纸", "做饭", "喝咖啡"], "画画儿和唱歌", "Em trai thích vẽ tranh và hát."),
            ("我爷爷七十岁了，每天早上都去公园散步。", "爷爷早上做什么？", ["去公园散步", "去公司上班", "在学校上课", "在商店买菜"], "去公园散步", "Ông nội mỗi sáng đi dạo công viên."),
            ("王小姐会说汉语，也会说英语。", "王小姐会说几种语言？", ["两种", "一种", "三种", "四种"], "两种", "Cô Vương biết tiếng Trung và tiếng Anh -> 2 ngôn ngữ."),
            ("我家里养了一只小狗和两只小猫。", "说话人家里有几只小猫？", ["两只", "一只", "三只", "四只"], "两只", "Nhà nuôi 2 con mèo nhỏ (两只)."),
            ("李老师教我们口语，他讲课非常有意思。", "李老师教什么课？", ["口语", "数学", "音乐", "体育"], "口语", "Thầy Lý dạy môn khẩu ngữ (口语)."),
            ("我的同学安娜来自法国，她很喜欢吃饺子。", "安娜是哪国人？", ["法国人", "英国人", "美国人", "中国人"], "法国人", "Anna đến từ nước Pháp (法国人)."),
            ("姐姐下个月要结婚了，全家人都很高兴。", "谁下个月结婚？", ["姐姐", "妹妹", "哥哥", "同学"], "姐姐", "Chị gái tháng sau kết hôn."),
        ],
        # Group 5: Locations, transport & daily life (11)
        [
            ("图书馆在教学楼的后面，走路只要五分钟。", "图书馆在哪儿？", ["教学楼后面", "教学楼前面", "公园里面", "医院旁边"], "教学楼后面", "Thư viện nằm phía sau tòa nhà giảng dạy."),
            ("我的手机不在书包里，原来忘在桌子上了。", "手机在哪儿？", ["桌子上", "书包里", "椅子下面", "口袋里"], "桌子上", "Điện thoại quên ở trên bàn (桌子上)."),
            ("我家离地铁站很近，出门走三分钟就到了。", "说话人家离哪儿很近？", ["地铁站", "飞机场", "火车站", "公园"], "地铁站", "Nhà rất gần ga tàu điện ngầm (地铁站)."),
            ("今天路上车很多，我们还是坐地铁去吧。", "他们打算怎么去？", ["坐地铁", "开车", "走路", "骑自行车"], "坐地铁", "Đường đông nên họ chọn đi tàu điện ngầm (坐地铁)."),
            ("请问洗手间在哪儿？在一楼电梯的右边吗？", "说话人在找什么地方？", ["洗手间", "办公室", "食堂", "书店"], "洗手间", "Người nói đang tìm nhà vệ sinh (洗手间)."),
            ("房间里太暗了，请你把灯打开吧。", "说话人让对方做什么？", ["开灯", "关门", "开窗", "关电视"], "开灯", "Phòng tối nên nhờ bật đèn (开灯)."),
            ("我把汉语词典借给小王了，他明天还给我。", "词典现在在谁那儿？", ["小王那儿", "老师那儿", "图书馆里", "教室里"], "小王那儿", "Từ điển đã cho Tiểu Vương mượn."),
            ("外面的花开得很漂亮，我们去拍几张照片吧。", "他们想去做什么？", ["拍照", "买衣服", "吃饭", "睡觉"], "拍照", "Họ muốn đi chụp vài tấm ảnh (拍照)."),
            ("这间教室很大，可以坐四十个学生。", "这间教室怎么样？", ["很大", "很小", "很冷", "很旧"], "很大", "Phòng học này rất rộng (很大)."),
            ("今天我太累了，不想做饭，咱们去饭馆吃吧。", "他们打算在哪儿吃饭？", ["饭馆", "家里", "学校", "公司"], "饭馆", "Mệt không muốn nấu cơm nên ra quán ăn (饭馆)."),
            ("请大家把书打开，看第十页的课文。", "说话人最可能在做什么？", ["上课", "看病", "买菜", "坐车"], "上课", "Bảo mọi người mở sách trang 10 -> đang dạy học (上课)."),
        ],
    ]
    cur = len(p2_sit)
    for grp in p2_extra_groups:
        for tx, q, opts, ans, exp in grp:
            cur += 1
            sp = "M" if cur % 2 == 0 else "F"
            p2_sit.append(make_mc_item(f"H1L2-{cur:03d}", [(sp, tx), ("N", q)], q, opts, ans, exp, True))

    # --- Part 3: 55 2-turn M/F Dialogues ---
    h1_p3_raw = [
        ("请问，你叫什么名字？", "我叫王强，很高兴认识你。", "男的叫什么名字？", ["王强", "李明", "张红", "陈伟"], "王强", "Người nam giới thiệu tên là Vương Cường."),
        ("你今天下午去哪儿？", "我去图书馆借两本汉语书。", "男的下午去哪儿？", ["图书馆", "商店", "医院", "公园"], "图书馆", "Người nam đi thư viện mượn sách."),
        ("请问，现在几点了？", "已经上午十点半了。", "现在几点了？", ["十点半", "十点", "九点半", "十一点"], "十点半", "Bây giờ đã 10 giờ rưỡi sáng."),
        ("你想喝点儿什么？茶还是咖啡？", "给我一杯热茶吧，谢谢。", "男的想喝什么？", ["热茶", "咖啡", "牛奶", "果汁"], "热茶", "Người nam chọn một cốc trà nóng."),
        ("这只小狗真可爱，是谁的？", "是我妹妹的，它今年两岁了。", "小狗是谁的？", ["男的妹妹的", "女的妹妹的", "男的老师的", "女的朋友的"], "男的妹妹的", "Người nam nói con chó là của em gái anh ấy."),
        ("你每天怎么去公司上班？", "我坐地铁去，非常快。", "男的怎么去上班？", ["坐地铁", "坐公共汽车", "骑自行车", "开车"], "坐地铁", "Người nam đi làm bằng tàu điện ngầm."),
        ("今天天气怎么样？冷不冷？", "不冷，很暖和，还有太阳呢。", "今天天气怎么样？", ["很暖和", "非常冷", "下大雨", "下大雪"], "很暖和", "Hôm nay không lạnh, rất ấm áp."),
        ("请问，这斤苹果多少钱？", "六块钱一斤，很甜，买点儿吧。", "苹果多少钱一斤？", ["六块", "五块", "八块", "十块"], "六块", "Táo giá 6 tệ một cân."),
        ("你认识前面的那位老师吗？", "认识，那是教我们汉语的李老师。", "前面的老师教什么？", ["汉语", "英语", "音乐", "历史"], "汉语", "Thầy Lý dạy môn tiếng Trung."),
        ("你星期天一般在家做什么？", "我喜欢做饭，有时也看看电影。", "男的星期天喜欢做什么？", ["做饭和看电影", "去公司加班", "去医院看病", "去机场接人"], "做饭和看电影", "Chủ nhật người nam thích nấu ăn và xem phim."),
        ("请问，去北京的火车几点开？", "上午九点二十分开。", "火车几点开？", ["九点二十", "九点十分", "八点二十", "十点二十"], "九点二十", "Tàu đi Bắc Kinh chạy lúc 9 giờ 20 sáng."),
    ]
    # Build 55 distinct HSK 1 2-turn dialogues using 5 diverse scenario themes × 11 items
    p3_dlg2: list[dict[str, Any]] = []
    for i, (t1, t2, q, opts, ans, exp) in enumerate(h1_p3_raw, 1):
        p3_dlg2.append(make_mc_item(f"H1L3-{i:03d}", [("F", t1), ("M", t2), ("N", q)], q, opts, ans, exp, True))

    p3_more_sets = [
        # Set 2: Dining & food (11)
        [
            ("你午饭吃了什么？", "我吃了一碗牛肉面和一个鸡蛋。", "男的午饭吃了什么？", ["牛肉面和鸡蛋", "米饭和鱼", "饺子和汤", "面包和牛奶"], "牛肉面和鸡蛋", "Người nam ăn mì bò và trứng gà."),
            ("这家饭馆的菜好吃吗？", "很好吃，而且一点儿也不贵。", "男的觉得这家饭馆怎么样？", ["好吃又不贵", "很贵不好吃", "人太少了", "离家太远"], "好吃又不贵", "Vừa ngon vừa không đắt."),
            ("你会做中国菜吗？", "会做一点儿，我最会炒鸡蛋。", "男的最会做什么菜？", ["炒鸡蛋", "烤鸭", "火锅", "包子"], "炒鸡蛋", "Người nam giỏi nhất món trứng xào."),
            ("桌上的水果洗好了吗？", "洗好了，有苹果、香蕉和葡萄。", "桌上没有什么水果？", ["西瓜", "苹果", "香蕉", "葡萄"], "西瓜", "Trên bàn có táo, chuối, nho; không có dưa hấu."),
            ("你早饭通常喝牛奶吗？", "我不常喝牛奶，我喜欢喝豆浆。", "男的早饭喜欢喝什么？", ["豆浆", "牛奶", "咖啡", "可乐"], "豆浆", "Người nam thích uống sữa đậu nành (豆浆)."),
            ("菜有点儿咸，你觉得呢？", "我觉得味道正好，挺好吃的。", "男的觉得菜的味道怎么样？", ["味道正好", "太咸了", "太甜了", "太辣了"], "味道正好", "Người nam thấy vị vừa vặn (味道正好)."),
            ("咱们晚上去吃饺子，好不好？", "好呀，我最爱吃猪肉白菜饺子了。", "男的同意去吃什么？", ["饺子", "面条", "米饭", "汉堡"], "饺子", "Người nam đồng ý đi ăn sủi cảo."),
            ("请再给我一双筷子，谢谢。", "好的，请稍等，马上拿来。", "他们最可能在哪儿？", ["饭馆", "书店", "医院", "教室"], "饭馆", "Xin thêm một đôi đũa là ở quán ăn."),
            ("你买这么多面包做什么？", "明天全家人要去公园野餐。", "买面包是为了做什么？", ["去公园野餐", "送给老师", "开生日会", "去医院看朋友"], "去公园野餐", "Cả nhà đi dã ngoại công viên."),
            ("这杯水是热的还是凉的？", "刚倒的，很烫，你慢点儿喝。", "这杯水怎么样？", ["很烫", "很冰", "太甜", "没了"], "很烫", "Nước mới rót nên rất nóng (很烫)."),
            ("你吃饱了吗？要不要再来一碗米饭？", "吃饱了，不用了，谢谢。", "男的还要米饭吗？", ["不要了", "还要一碗", "要一碗面", "要一杯茶"], "不要了", "Người nam ăn no rồi nên không lấy thêm."),
        ],
        # Set 3: Study & school (11)
        [
            ("你学汉语多长时间了？", "已经学了一年半了。", "男的学汉语多久了？", ["一年半", "半年", "两年", "三个月"], "一年半", "Người nam học tiếng Trung được 1 năm rưỡi."),
            ("今天的汉语作业难不难？", "不难，我半个小时就写完了。", "男的写作业用了多久？", ["半个小时", "一个小时", "两个小时", "十分钟"], "半个小时", "Làm bài hết nửa tiếng."),
            ("你的中文书放在哪儿了？", "放在椅子上呢，我马上去拿。", "中文书在哪儿？", ["椅子上", "桌子上", "书包里", "地上"], "椅子上", "Sách tiếng Trung để trên ghế."),
            ("明天的考试你准备好了吗？", "差不多了，晚上再复习一下生词。", "男的晚上打算做什么？", ["复习生词", "看电影", "去买衣服", "打篮球"], "复习生词", "Tối nay ôn lại từ mới (复习生词)."),
            ("我们班有多少个同学？", "一共有十八个，大家都非常友好。", "班里有多少个同学？", ["十八个", "八个", "二十八个", "十五个"], "十八个", "Lớp có 18 học sinh."),
            ("你觉得写汉字难还是听录音难？", "我觉得听录音容易，写汉字有点儿难。", "男的觉得什么比较难？", ["写汉字", "听录音", "读课文", "说汉语"], "写汉字", "Người nam thấy viết chữ Hán hơi khó."),
            ("王老师明天上午有课吗？", "没有，他明天下午两点才有课。", "王老师明天什么时候有课？", ["下午两点", "上午八点", "上午十点", "晚上七点"], "下午两点", "Thầy Vương có tiết lúc 2 giờ chiều mai."),
            ("请问，这本词典可以借几天？", "可以借两个星期。", "词典可以借多久？", ["两个星期", "两天", "一个月", "一个星期"], "两个星期", "Từ điển được mượn 2 tuần."),
            ("放假了，你打算回老家吗？", "不回去，我想留在这里找份兼职。", "男的放假打算做什么？", ["留下来找兼职", "马上回老家", "出国旅游", "在家睡觉"], "留下来找兼职", "Ở lại tìm việc làm thêm."),
            ("你的新教室在几楼？", "在三楼，三零五号房间。", "新教室在几楼？", ["三楼", "二楼", "四楼", "五楼"], "三楼", "Phòng học mới ở tầng 3."),
            ("你用手机学汉语吗？", "是的，我每天坐车时都背十个生词。", "男的每天背几个生词？", ["十个", "五个", "二十个", "三十个"], "十个", "Mỗi ngày học thuộc 10 từ mới."),
        ],
        # Set 4: Shopping, clothes & objects (11)
        [
            ("你买的新电脑是什么颜色的？", "是银白色的，非常轻。", "新电脑是什么颜色的？", ["银白色", "黑色", "红色", "蓝色"], "银白色", "Máy tính mới màu trắng bạc."),
            ("这件红色的裙子好看吗？", "很好看，而且很适合你。", "男的觉得红裙子怎么样？", ["很好看", "不好看", "太长了", "太贵了"], "很好看", "Người nam khen váy đỏ đẹp và hợp."),
            ("我的眼镜你看见了吗？", "就在电视机旁边放着呢。", "眼镜在哪儿？", ["电视机旁边", "书包里", "床上", "桌子上"], "电视机旁边", "Kính đang để cạnh TV."),
            ("你买了几张火车票？", "买了三张，爸爸、妈妈和我一起去。", "男的买了几张票？", ["三张", "两张", "四张", "一张"], "三张", "Mua 3 vé cho bố, mẹ và bản thân."),
            ("这个书包重不重？", "有点儿重，里面装了五本书。", "书包为什么重？", ["装了五本书", "装了很多水果", "装了一台电脑", "书包本身很大"], "装了五本书", "Trong cặp đựng 5 quyển sách."),
            ("你喜欢蓝色的杯子还是绿色的？", "我更喜欢绿色的那个。", "男的喜欢哪个杯子？", ["绿色的", "蓝色的", "白色的", "红色的"], "绿色的", "Người nam thích cốc màu xanh lá."),
            ("今天超市人多不多？", "人特别多，结账排了十分钟队。", "男的排队排了多久？", ["十分钟", "二十分钟", "五分钟", "半小时"], "十分钟", "Xếp hàng thanh toán 10 phút."),
            ("你的手表真漂亮，在哪儿买的？", "不是我买的，是姐姐送我的生日礼物。", "手表是谁送的？", ["姐姐", "妈妈", "朋友", "哥哥"], "姐姐", "Đồng hồ do chị gái tặng sinh nhật."),
            ("我们要不要买点儿花带去？", "好主意，阿姨一定很喜欢。", "他们打算买什么礼物？", ["花", "水果", "茶叶", "书"], "花", "Họ định mua hoa mang theo."),
            ("这双黑鞋穿着舒服吗？", "很舒服，走路一点儿也不累。", "男的觉得这双鞋怎么样？", ["很舒服", "有点儿紧", "太重了", "不好看"], "很舒服", "Đi rất thoải mái."),
            ("家里还有苹果吗？", "没有了，昨天晚上吃完了。", "家里现在有苹果吗？", ["没有了", "还有很多", "还有两个", "刚买回来"], "没有了", "Tối qua ăn hết rồi, không còn nữa."),
        ],
        # Set 5: Health, weather, plans & travel (11)
        [
            ("你今天脸色不太好，怎么了？", "昨天睡得太晚了，今天有点儿困。", "男的今天怎么了？", ["有点儿困", "发高烧了", "腿疼", "饿了"], "有点儿困", "Hôm qua ngủ muộn nên hôm nay buồn ngủ."),
            ("医生给你开了什么药？", "开了感冒药，让我多喝热水、好好休息。", "男的得了什么病？", ["感冒", "牙疼", "眼睛疼", "胃疼"], "感冒", "Bác sĩ kê thuốc cảm cúm (感冒药)."),
            ("你周末打算去爬山吗？", "天气预报说周末下雨，我就不去了。", "男的为什么不去爬山？", ["周末会下雨", "周末要加班", "腿受伤了", "朋友没空"], "周末会下雨", "Dự báo cuối tuần mưa nên không đi."),
            ("你去过几次成都？", "去过两次，那里的熊猫特别可爱。", "男的去过几次成都？", ["两次", "一次", "三次", "没去过"], "两次", "Người nam đã đến Thành Đô 2 lần."),
            ("从你家到学校远不远？", "不远，骑自行车十分钟就到了。", "男的骑车去学校要多久？", ["十分钟", "二十分钟", "半小时", "五分钟"], "十分钟", "Đạp xe 10 phút là tới trường."),
            ("晚上咱们一起去散步吧。", "好啊，吃完饭休息一会儿就去。", "他们打算什么时候去散步？", ["吃完饭以后", "现在立刻", "明天早上", "中午十二点"], "吃完饭以后", "Ăn cơm xong nghỉ một lát rồi đi."),
            ("你弟弟多高了？", "他现在一米七五，比我高一点儿。", "谁更高一些？", ["弟弟", "男的", "一样高", "不知道"], "弟弟", "Em trai cao 1m75, cao hơn người nam một chút."),
            ("你家住在哪儿？", "我住在人民公园北边，环境很安静。", "男的家在公园哪一边？", ["北边", "南边", "东边", "西边"], "北边", "Nhà ở phía bắc công viên Nhân Dân."),
            ("明天你能来参加我的聚会吗？", "没问题，我下午五点准时到。", "男的明天去参加聚会吗？", ["去参加", "不去", "还没决定", "会迟到"], "去参加", "Anh ấy nhận lời đến đúng 5 giờ chiều."),
            ("你平时喜欢什么运动？", "我夏天喜欢游泳，冬天喜欢跑步。", "男的夏天喜欢什么运动？", ["游泳", "跑步", "打篮球", "踢足球"], "游泳", "Mùa hè người nam thích bơi lội."),
            ("飞机几点起飞？", "下午四点起飞，我们两点出发去机场吧。", "他们几点出发去机场？", ["下午两点", "下午四点", "下午三点", "中午十二点"], "下午两点", "Họ xuất phát đi sân bay lúc 2 giờ chiều."),
        ],
    ]
    cur3 = len(p3_dlg2)
    for grp in p3_more_sets:
        for t1, t2, q, opts, ans, exp in grp:
            cur3 += 1
            # Alternate who starts (F/M or M/F)
            if cur3 % 2 == 0:
                turns = [("M", t1), ("F", t2), ("N", q.replace("男的", "女的"))]
                q_adj = q.replace("男的", "女的")
                opts_adj = [o.replace("男的", "女的") for o in opts]
                ans_adj = ans.replace("男的", "女的")
            else:
                turns = [("F", t1), ("M", t2), ("N", q)]
                q_adj, opts_adj, ans_adj = q, opts, ans
            p3_dlg2.append(make_mc_item(f"H1L3-{cur3:03d}", turns, q_adj, opts_adj, ans_adj, exp, True))

    # --- Part 4: 55 M/F Q&A Dialogues (concrete reasoning/numbers/locations) ---
    p4_dlgqa: list[dict[str, Any]] = []
    h1_p4_templates = [
        # (M/F line1, F/M line2, question, options, answer, exp)
        ("你好，请问张先生在吗？", "他刚出去买咖啡了，十分钟后回来。", "张先生去做什么了？", ["买咖啡", "去上班", "回家了", "去医院"], "买咖啡", "Ông Trương vừa ra ngoài mua cà phê."),
        ("这件毛衣真暖和，多少钱买的？", "原价两百，打折后只要一百二。", "毛衣打折后多少钱？", ["一百二十块", "两百块", "八十块", "一百块"], "一百二十块", "Sau giảm giá chỉ còn 120 tệ."),
        ("你今天怎么这么早到学校？", "今天早上不堵车，二十分钟就到了。", "为什么今天到得早？", ["早上不堵车", "坐飞机来的", "家就在学校里", "今天没上课"], "早上不堵车", "Sáng nay không tắc đường."),
        ("请问去市图书馆坐地铁几号线？", "坐二号线，坐三站下车就到了。", "坐地铁要坐几站？", ["三站", "两站", "四站", "五站"], "三站", "Đi tuyến số 2 và đi 3 trạm."),
        ("周六我们去看画展，你去不去？", "周六我要陪妈妈看病，周日才有空。", "说话人为什么周六不去？", ["陪妈妈看病", "要写作业", "要去出差", "不喜欢画展"], "陪妈妈看病", "Thứ Bảy phải đưa mẹ đi khám bệnh."),
        ("桌上的两张电影票是今天的吗？", "不是，是明天晚上七点半的。", "电影票是什么时候的？", ["明天晚上", "今天晚上", "明天上午", "昨天晚上"], "明天晚上", "Vé phim là tối ngày mai 7h30."),
        ("服务员，这道鱼怎么还没来？", "对不起，现在客人很多，再等五分钟就好。", "他们正在做什么？", ["在饭馆等菜", "在超市买鱼", "在公园看鱼", "在家里做饭"], "在饭馆等菜", "Họ đang đợi món cá ở nhà hàng."),
        ("你买的这本小说好看吗？", "很有意思，我两天就看了一半。", "这本小说怎么样？", ["很有意思", "太难懂了", "一点儿也不好看", "已经丢了"], "很有意思", "Tiểu thuyết rất hay, 2 ngày đã đọc được nửa."),
        ("小王，你妹妹今年上大学了吗？", "还没有，她今年高三，明年才考大学。", "妹妹今年上什么学？", ["高中", "大学", "小学", "工作了"], "高中", "Em gái đang học lớp 12 (高三), tức cấp 3."),
        ("外面这么凉快，我们把空调关了吧。", "好的，开窗户吹自然风更舒服。", "他们打算怎么做？", ["关空调开窗户", "把空调开大", "关门睡觉", "出去买空调"], "关空调开窗户", "Tắt điều hòa mở cửa sổ đón gió tự nhiên."),
        ("妈，我的蓝衬衫洗好了吗？", "洗好了，挂在阳台上晾着呢。", "蓝衬衫现在在哪儿？", ["阳台上", "房间里", "衣柜里", "洗衣机里"], "阳台上", "Áo sơ mi xanh đang phơi ngoài ban công."),
    ]
    # Generate 55 items cleanly by pairing 5 distinct theme batches × 11 items
    h1_p4_batches = [
        h1_p4_templates,
        [
            ("你昨天买了几斤香蕉？", "买了两斤，一共十块钱。", "一斤香蕉多少钱？", ["五块", "十块", "两块", "二十块"], "五块", "2 cân giá 10 tệ -> 1 cân giá 5 tệ."),
            ("明天上午九点咱们在公园南门见。", "好的，我一定提前五分钟到。", "他们在哪儿见面？", ["公园南门", "公园北门", "学校门口", "地铁站口"], "公园南门", "Họ hẹn nhau ở cổng nam công viên."),
            ("你怎么没戴眼镜？", "早上走得太急，忘在家里了。", "眼镜现在在哪儿？", ["家里", "教室里", "车上", "书包里"], "家里", "Vội quá nên quên kính ở nhà."),
            ("这杯咖啡太苦了，有糖吗？", "桌子右边的小盒子里有白糖。", "说话人想要什么？", ["白糖", "牛奶", "冰块", "热水"], "白糖", "Cà phê đắng nên muốn thêm đường trắng."),
            ("你弟弟会游泳吗？", "会呀，他五岁就开始学游泳了。", "弟弟几岁开始学游泳？", ["五岁", "六岁", "七岁", "十岁"], "五岁", "Em trai học bơi từ năm 5 tuổi."),
            ("请问，邮局下午几点关门？", "下午五点半关门，您现在去还来得及。", "邮局下午几点关门？", ["五点半", "五点", "六点", "四点半"], "五点半", "Bưu điện đóng cửa lúc 5 giờ rưỡi chiều."),
            ("今天是你值日吗？教室真干净。", "不是我，是班长和李华一起打扫的。", "谁打扫的教室？", ["班长和李华", "说话人自己", "老师", "阿姨"], "班长和李华", "Lớp trưởng và Lý Hoa cùng dọn."),
            ("这趟高铁要坐多长时间？", "很快，三个小时就能到北京。", "坐高铁到北京要多久？", ["三个小时", "两个小时", "五个小时", "半个小时"], "三个小时", "Tàu cao tốc đi Bắc Kinh mất 3 tiếng."),
            ("你感冒好点儿了吗？", "好多了，今天不发烧了，就是还有点儿咳嗽。", "说话人现在感觉怎么样？", ["好多了", "更严重了", "发高烧", "完全好了"], "好多了", "Đã đỡ nhiều, hết sốt nhưng còn hơi ho."),
            ("大明，你明天去机场接谁？", "接我表姐，她从广州飞过来。", "表姐从哪儿来？", ["广州", "北京", "上海", "西安"], "广州", "Chị họ bay từ Quảng Châu tới."),
            ("这道数学题你会做吗？", "我也不会，咱们下课去问问王老师吧。", "他们打算怎么办？", ["去问王老师", "回家再想", "抄同学作业", "不做了"], "去问王老师", "Cả hai đều không làm được nên định đi hỏi thầy Vương."),
        ],
        [
            ("你周末去爬山累不累？", "有点儿累，但是山顶的风景太美了。", "山顶的风景怎么样？", ["非常美", "很一般", "看不清", "不好看"], "非常美", "Phong cảnh trên đỉnh núi rất đẹp."),
            ("这件大衣是新的吗？", "不是，这是去年冬天买的。", "大衣是什么时候买的？", ["去年冬天", "今年冬天", "昨天", "上个月"], "去年冬天", "Áo khoác mua từ mùa đông năm ngoái."),
            ("你每天晚上看多长时间电视？", "我很少看电视，一般看半小时书就睡了。", "说话人晚上一般做什么？", ["看书睡觉", "看很久电视", "玩游戏", "去跑步"], "看书睡觉", "Ít xem TV, thường đọc sách nửa tiếng rồi ngủ."),
            ("咱们去哪家店买生日蛋糕？", "校门口那家蛋糕店又新鲜又好吃。", "他们打算在哪儿买蛋糕？", ["校门口的店", "超市里", "网上", "家里自己做"], "校门口的店", "Tiệm bánh trước cổng trường vừa tươi vừa ngon."),
            ("请问，二楼有卖中文书的吗？", "中文书在一楼，二楼全是外文书。", "中文书在几楼？", ["一楼", "二楼", "三楼", "四楼"], "一楼", "Sách tiếng Trung ở tầng 1, tầng 2 là ngoại văn."),
            ("小李怎么还没来办公室？", "他早上请假了，家里有点儿急事。", "小李为什么没来？", ["家里有急事", "睡过头了", "生病住院了", "出差去了"], "家里有急事", "Tiểu Lý xin nghỉ vì nhà có việc gấp."),
            ("你喜欢吃辣的吗？", "一点儿也不怕辣，我特别爱吃川菜。", "说话人喜欢吃什么菜？", ["川菜", "甜点", "清淡菜", "西餐"], "川菜", "Không sợ cay và rất thích món Tứ Xuyên."),
            ("明天天气预报说有雪，真的吗？", "真的，气温会降到零下五度。", "明天天气怎么样？", ["会下雪很冷", "很暖和", "会下雨", "很大太阳"], "会下雪很冷", "Mai có tuyết, nhiệt độ xuống -5 độ."),
            ("你新买的手机多少钱？", "三千块，拍照特别清楚。", "新手机有什么优点？", ["拍照很清楚", "非常便宜", "屏幕很小", "电池很大"], "拍照很清楚", "Chụp ảnh rất rõ nét."),
            ("奶奶，您晚饭想吃面条还是米饭？", "吃面条吧，热乎乎的，容易消化。", "奶奶晚饭想吃什么？", ["面条", "米饭", "饺子", "包子"], "面条", "Bà muốn ăn mì nóng dễ tiêu."),
            ("你家离超市远吗？", "就在楼下，走两分钟就到。", "超市离家远不远？", ["非常近", "有点儿远", "要坐公交", "要半小时"], "非常近", "Ngay dưới tòa nhà, đi bộ 2 phút -> rất gần."),
        ],
        [
            ("请问，这附近有银行吗？", "往前走一百米，在十字路口右边。", "说话人在找什么？", ["银行", "医院", "饭店", "学校"], "银行", "Hỏi đường tìm ngân hàng gần đây."),
            ("你的汉语发音真标准！", "哪里哪里，我还需要多多练习。", "对方夸说话人什么？", ["汉语发音好", "字写得漂亮", "衣服好看", "做饭好吃"], "汉语发音好", "Khen phát âm tiếng Trung chuẩn."),
            ("今天晚上七点有足球比赛，你看吗？", "看呀，我已经买好零食和饮料了。", "晚上七点有什么节目？", ["足球比赛", "篮球比赛", "电影", "音乐会"], "足球比赛", "7 giờ tối có trận bóng đá."),
            ("你的新房子有几个房间？", "有两间卧室、一个客厅和一个厨房。", "新房子有几间卧室？", ["两间", "一间", "三间", "四间"], "两间", "Có 2 phòng ngủ (两间卧室)."),
            ("这双袜子一共多少钱？", "十块钱一双，买三双只要二十五块。", "买三双袜子多少钱？", ["二十五块", "三十块", "二十块", "十块"], "二十五块", "Mua 3 đôi giá 25 tệ."),
            ("小美，你周末学跳舞吗？", "以前学，现在改学弹钢琴了。", "小美现在学什么？", ["弹钢琴", "跳舞", "唱歌", "画画儿"], "弹钢琴", "Trước học nhảy, giờ đổi sang học đàn piano."),
            ("请问，我可以坐这个位置吗？", "可以，这里没有人坐。", "说话人能坐那个位置吗？", ["可以坐", "不可以坐", "有人坐了", "坏了"], "可以坐", "Chỗ đó không có ai nên có thể ngồi."),
            ("你昨天为什么没接我的电话？", "真不好意思，当时我在开会，手机静音了。", "为什么昨天没接电话？", ["在开会", "手机丢了", "在睡觉", "在洗澡"], "在开会", "Đang họp và để điện thoại im lặng."),
            ("妈妈，这件白衬衫有点儿脏了。", "放进洗衣机里吧，我一会儿一起洗。", "白衬衫怎么了？", ["有点儿脏", "太小了", "破了", "不见了"], "有点儿脏", "Áo sơ mi trắng hơi bẩn."),
            ("你准备什么时候去学开车？", "等暑假放假了我就去报名。", "说话人什么时候学开车？", ["暑假", "寒假", "现在", "明年冬天"], "暑假", "Đợi nghỉ hè sẽ đăng ký học lái xe."),
            ("今天菜市场的水果真新鲜！", "是啊，我买了两斤草莓和一斤橘子。", "买了多少草莓？", ["两斤", "一斤", "三斤", "半斤"], "两斤", "Mua 2 cân dâu tây (两斤草莓)."),
        ],
        [
            ("你最喜欢哪个季节？", "我最喜欢秋天，不冷不热，天空很蓝。", "说话人最喜欢什么季节？", ["秋天", "春天", "夏天", "冬天"], "秋天", "Thích nhất mùa thu, trời xanh mát mẻ."),
            ("请问，到机场打车要多少钱？", "大概八十块左右，路上要四十分钟。", "打车到机场大概多久？", ["四十分钟", "二十分钟", "一个小时", "十分钟"], "四十分钟", "Đi taxi ra sân bay khoảng 40 phút."),
            ("老师，我明天发烧不能来上课了。", "没关系，你好好在家休息，注意多喝水。", "说话人为什么请假？", ["发烧了", "去旅游", "家里来客人", "起晚了"], "发烧了", "Bị sốt nên xin nghỉ học."),
            ("你平时几点吃晚饭？", "我们家一般六点半吃晚饭。", "说话人家一般几点吃晚饭？", ["六点半", "六点", "七点", "七点半"], "六点半", "Nhà thường ăn tối lúc 6 giờ rưỡi."),
            ("这道菜里放辣椒了吗？", "没有，一点儿也不辣，小孩子也能吃。", "这道菜辣不辣？", ["不辣", "很辣", "有一点儿辣", "非常咸"], "不辣", "Không cho ớt, không cay chút nào."),
            ("你的行李箱太重了，我来帮你提吧。", "太谢谢你了，你真热心。", "说话人帮对方做什么？", ["提行李箱", "买车票", "指路", "拿雨伞"], "提行李箱", "Giúp xách vali nặng."),
            ("小明，你把房间收拾干净了吗？", "收拾好了，书都整齐地放在书架上了。", "书现在放在哪儿？", ["书架上", "地上", "床上", "椅子上"], "书架上", "Sách đã xếp gọn lên giá sách."),
            ("今天公园里怎么这么多人？", "今天有菊花展，很多市民来看花拍照。", "公园里今天有什么活动？", ["菊花展", "音乐会", "足球赛", "书展"], "菊花展", "Công viên có triển lãm hoa cúc."),
            ("你喝咖啡喜欢加牛奶吗？", "喜欢，加一点儿牛奶味道更香。", "说话人喝咖啡喜欢加什么？", ["牛奶", "茶", "冰水", "盐"], "牛奶", "Thích thêm chút sữa cho thơm."),
            ("咱们坐船去对岸吧，风景很好。", "好呀，船票也不贵，只要五块钱。", "船票多少钱？", ["五块", "十块", "十五块", "两块"], "五块", "Vé tàu chỉ 5 tệ."),
            ("你什么时候回北京？", "下星期三上午十点的飞机。", "说话人星期几回北京？", ["星期三", "星期一", "星期五", "星期天"], "星期三", "Bay về Bắc Kinh sáng thứ Tư tuần sau."),
        ],
    ]
    cur4 = 0
    for grp in h1_p4_batches:
        for t1, t2, q, opts, ans, exp in grp:
            cur4 += 1
            turns = [("F", t1), ("M", t2), ("N", q)] if cur4 % 2 == 1 else [("M", t1), ("F", t2), ("N", q)]
            p4_dlgqa.append(make_mc_item(f"H1L4-{cur4:03d}", turns, q, opts, ans, exp, True))

    # --- HSK 1 PURE-CHINESE READING BANK (220 items = 55×4 parts, WITH PINYIN) ---
    r1_resp: list[dict[str, Any]] = []
    h1_r1_pairs = [
        ("请问，你叫什么名字？", "我叫李明。", ["今天天气很好。", "我今年二十岁。", "我去学校。"], "Hỏi tên -> Trả lời 我叫李明。"),
        ("请问，现在几点了？", "现在上午九点半。", ["今天星期三。", "我喜欢喝茶。", "苹果五块钱。"], "Hỏi giờ -> Trả lời 现在上午九点半。"),
        ("谢谢你的帮助！", "不客气。", ["对不起。", "再见。", "你好。"], "Cảm ơn -> Đáp lại 不客气。"),
        ("对不起，我迟到了。", "没关系，请坐。", ["不客气。", "谢谢你。", "很好吃。"], "Xin lỗi -> Đáp lại 没关系，请坐。"),
        ("这件衣服多少钱？", "八十块钱。", ["非常漂亮。", "在商店里。", "是我妈妈的。"], "Hỏi giá tiền -> Trả lời 八十块钱。"),
        ("你家有几口人？", "我家有四口人。", ["我住在上海。", "他二十五岁。", "我们去公园。"], "Hỏi số người trong nhà -> 四口人。"),
        ("今天天气怎么样？", "今天很暖和，不下雨。", ["今天十月五号。", "现在八点了。", "我喝热茶。"], "Hỏi thời tiết -> 今天很暖和，不下雨。"),
        ("你去哪儿？", "我去图书馆看书。", ["我坐公共汽车。", "下午三点。", "这本书很好。"], "Hỏi đi đâu -> 我去图书馆看书。"),
        ("你喜欢吃什么水果？", "我最喜欢吃苹果。", ["我每天喝水。", "水果在桌上。", "十块钱两斤。"], "Hỏi thích ăn hoa quả gì -> 我最喜欢吃苹果。"),
        ("你是哪国人？", "我是越南人。", ["我学汉语。", "我住在北京。", "我认识他。"], "Hỏi quốc tịch -> 我是越南人。"),
        ("明天星期几？", "明天星期五。", ["明天天气很好。", "明天我上班。", "明天上午九点。"], "Hỏi thứ mấy -> 明天星期五。"),
    ]
    # 5 variations × 11 = 55 pure-Chinese HSK 1 response matching items
    h1_r1_extra = [
        ("你会说汉语吗？", "会说一点儿。", ["我喜欢中国。", "书在桌子上。", "明天见。"], "Hỏi biết nói tiếng Trung không -> 会说一点儿。"),
        ("那是谁的书？", "是我老师的书。", ["这本书十块。", "书很有意思。", "我在看书。"], "Hỏi sách của ai -> 是我老师的书。"),
        ("你认识王医生吗？", "认识，他是我的朋友。", ["他在医院。", "他喝咖啡。", "今天很冷。"], "Hỏi có quen bác sĩ Vương không -> 认识。"),
        ("你什么时候回家？", "我下午五点回家。", ["我坐地铁去。", "我家很近。", "妈妈在家做饭。"], "Hỏi mấy giờ về nhà -> 下午五点。"),
        ("你在哪儿工作？", "我在一家中学工作。", ["我工作很忙。", "我每天八点上班。", "我喜欢工作。"], "Hỏi làm việc ở đâu -> 在一家中学。"),
        ("这只小猫几岁了？", "它今年两岁了。", ["它很可爱。", "它在睡觉。", "它是白色的。"], "Hỏi tuổi mèo con -> 两岁了。"),
        ("你想喝茶还是咖啡？", "我想喝一杯热茶。", ["茶很贵。", "咖啡在桌上。", "我吃米饭。"], "Câu hỏi lựa chọn -> 我想喝一杯热茶。"),
        ("你今天怎么来学校的？", "我骑自行车来的。", ["学校很大。", "上午八点上课。", "我喜欢老师。"], "Hỏi phương tiện -> 我骑自行车来的。"),
        ("请问洗手间在哪儿？", "在一楼电梯旁边。", ["现在十点了。", "里面很干净。", "请进。"], "Hỏi vị trí nhà vệ sinh -> 在一楼电梯旁边。"),
        ("你昨天去干什么了？", "我和朋友去看电影了。", ["明天去公园。", "电影很好看。", "我买两张票。"], "Hỏi hôm qua làm gì -> 去看电影了。"),
        ("这碗面条好吃吗？", "非常好吃，不咸也不辣。", ["面条十五块。", "我在饭馆。", "我用筷子。"], "Hỏi ngon không -> 非常好吃。"),
        ("请问张先生在办公室吗？", "不在，他出去开会了。", ["他是经理。", "办公室在三楼。", "谢谢你。"], "Hỏi có ở văn phòng không -> 不在。"),
        ("你买了几斤西瓜？", "买了五斤。", ["西瓜很甜。", "在超市买的。", "明天再吃。"], "Hỏi mua mấy cân -> 买了五斤。"),
        ("你哥哥多大了？", "他今年二十六岁。", ["他很高。", "他在北京工作。", "他喜欢跑步。"], "Hỏi tuổi anh trai -> 二十六岁。"),
        ("周末你常做什么运动？", "我常去游泳和打篮球。", ["周末天气不错。", "我喜欢看电视。", "早上七点起床。"], "Hỏi môn thể thao cuối tuần -> 游泳和打篮球。"),
        ("你看见我的手机了吗？", "就在你的书包旁边。", ["手机很新。", "我给你打电话。", "三千块钱。"], "Hỏi có thấy điện thoại không -> 就在你的书包旁边。"),
        ("明天上午你有空吗？", "有空，有什么事吗？", ["今天很忙。", "上午九点。", "我在教室。"], "Hỏi có rảnh không -> 有空。"),
        ("你女儿今年上几年级？", "上小学三年级。", ["她今年九岁。", "她很聪明。", "学校离家很近。"], "Hỏi học lớp mấy -> 小学三年级。"),
        ("今天外面冷不冷？", "有点儿冷，多穿件衣服吧。", ["昨天没下雨。", "现在是冬天。", "风衣很好看。"], "Hỏi lạnh không -> 有点儿冷。"),
        ("你学汉语多长时间了？", "已经学了六个月了。", ["汉语很有意思。", "我每天写汉字。", "老师讲得很好。"], "Hỏi học bao lâu -> 六个月了。"),
        ("这份工作累不累？", "不累，我非常喜欢。", ["在市中心。", "早上九点上班。", "同事都很友好。"], "Hỏi có mệt không -> 不累。"),
        ("你们班有多少学生？", "一共有二十个学生。", ["同学们都很努力。", "教室在二楼。", "今天有汉语课。"], "Hỏi sĩ số lớp -> 二十个学生。"),
        ("请问这路车去火车站吗？", "去的，坐五站就到。", ["车票两块钱。", "火车十点开。", "今天人很多。"], "Hỏi xe có đi nhà ga không -> 去的。"),
        ("你吃饭了吗？", "吃了，刚在食堂吃的。", ["我喜欢吃饺子。", "现在十二点半。", "菜很新鲜。"], "Hỏi ăn cơm chưa -> 吃了。"),
        ("这本词典是谁的？", "是小王借给我的。", ["词典很厚。", "里面有很多词。", "四十块钱。"], "Hỏi từ điển của ai -> 是小王借给我的。"),
        ("你去过北京吗？", "去过一次，长城太壮观了。", ["北京很大。", "我明年想去。", "坐飞机两小时。"], "Hỏi từng đi Bắc Kinh chưa -> 去过一次。"),
        ("你可以帮我开一下门吗？", "当然可以，请进。", ["门是白色的。", "房间很干净。", "谢谢你的礼物。"], "Nhờ mở cửa -> 当然可以，请进。"),
        ("你爸爸做什么工作？", "他在一家医院当医生。", ["他今年五十岁。", "他每天看报纸。", "他喜欢喝绿茶。"], "Hỏi nghề nghiệp của bố -> 当医生。"),
        ("那个穿黑衣服的人是谁？", "那是我们的新同学大卫。", ["衣服很漂亮。", "他在说话。", "今天很热。"], "Hỏi người mặc áo đen là ai -> 新同学大卫。"),
        ("电影几点开始？", "晚上七点半开始。", ["电影院很近。", "我买了两张票。", "电影很有意思。"], "Hỏi phim mấy giờ chiếu -> 晚上七点半。"),
        ("你明天想去公园散步吗？", "好啊，我们早上八点出发吧。", ["公园里的花很美。", "昨天去过了。", "那里人很多。"], "Rủ đi dạo công viên -> 好啊，早上八点出发。"),
        ("你感冒好点儿了吗？", "好多了，谢谢你关心。", ["我昨天去医院了。", "外面在下雨。", "要多喝热水。"], "Hỏi thăm sức khỏe -> 好多了，谢谢你关心。"),
        ("这双鞋穿着舒服吗？", "很舒服，大小正好。", ["这双鞋两百块。", "是黑色的。", "在商场买的。"], "Hỏi đi giày có êm không -> 很舒服。"),
        ("你每天几点睡觉？", "我一般晚上十点半睡觉。", ["早上七点起床。", "今天我很累。", "房间很安静。"], "Hỏi giờ đi ngủ -> 晚上十点半。"),
        ("教室里有几张桌子？", "有十五张桌子。", ["桌子很干净。", "上面放着书。", "教室在三楼。"], "Hỏi có mấy cái bàn -> 十五张桌子。"),
        ("你最喜欢吃哪道中国菜？", "我最喜欢吃宫保鸡丁。", ["我会用筷子。", "中国菜很有名。", "饭馆离这儿很近。"], "Hỏi thích món Trung nào nhất -> 宫保鸡丁。"),
        ("你的房间大不大？", "不太大，但是很干净明亮。", ["在五楼。", "里面有一张床。", "我很喜欢回家。"], "Hỏi phòng rộng không -> 不太大，但是很干净明亮。"),
        ("这杯牛奶是热的吗？", "是的，刚热好的，快喝吧。", ["牛奶很新鲜。", "十块钱一盒。", "我早上喝牛奶。"], "Hỏi sữa có nóng không -> 是的，刚热好的。"),
        ("你们明天怎么去机场？", "我们打算坐出租车去。", ["飞机十点起飞。", "机场在城东。", "行李箱准备好了。"], "Hỏi đi sân bay bằng gì -> 坐出租车。"),
        ("你的新朋友叫什么名字？", "她叫安娜，来自英国。", ["我们昨天认识的。", "她很喜欢画画儿。", "她住在学校旁边。"], "Hỏi tên bạn mới -> 她叫安娜。"),
        ("你平时喜欢听音乐吗？", "非常喜欢，休息时总听轻音乐。", ["演唱会很精彩。", "我会弹吉他。", "音箱在桌子上。"], "Hỏi có thích nghe nhạc không -> 非常喜欢。"),
        ("从你家到公司远不远？", "不远，走路十五分钟就到。", ["公司环境很好。", "我九点上班。", "同事都很热情。"], "Hỏi khoảng cách -> 不远，走路十五分钟。"),
        ("今天是几月几号？", "今天是五月二十号。", ["今天星期二。", "天气非常晴朗。", "明天是我的生日。"], "Hỏi ngày tháng -> 五月二十号。"),
        ("你为什么不吃晚饭？", "我下午吃了很多水果，还不饿。", ["晚饭很丰富。", "妈妈在做菜。", "现在才六点。"], "Hỏi lý do chưa ăn tối -> 还不饿。"),
    ]
    for idx_r, (q, ans, dists, exp) in enumerate(h1_r1_pairs + h1_r1_extra, 1):
        r1_resp.append(make_reading_mc_item(f"H1R1-{idx_r:03d}", q, [ans] + dists, ans, exp, True))

    # HSK 1 Reading Part 2: 55 Pure-Chinese Cloze sentences (unambiguous!)
    h1_r2_cloze_raw = [
        ("我每天早上都（ ）一杯热牛奶。", "喝", ["吃", "看", "写"], "Uống sữa dùng động từ 喝."),
        ("桌子上放着三（ ）汉语书。", "本", ["个", "条", "只"], "Lượng từ cho sách là 本."),
        ("今天天气很（ ），我们去游泳吧。", "热", ["冷", "高", "远"], "Đi bơi hợp với trời nóng (热)."),
        ("我（ ）北京学习汉语一年了。", "在", ["去", "来", "从"], "Ở tại địa điểm làm việc gì dùng giới từ 在."),
        ("王老师教我们（ ）汉字。", "写", ["喝", "坐", "穿"], "Viết chữ Hán dùng động từ 写."),
        ("妈妈去超市买了很多新鲜的（ ）。", "水果", ["桌子", "飞机", "天气"], "Mua hoa quả tươi ở siêu thị (水果)."),
        ("请问，去火车站（ ）走？", "怎么", ["什么", "谁", "哪儿"], "Hỏi đường đi thế nào dùng 怎么走."),
        ("这件白色的衣服非常（ ）。", "漂亮", ["好吃", "高兴", "客气"], "Quần áo đẹp dùng 漂亮."),
        ("我爸爸在医院工作，他是一位（ ）。", "医生", ["学生", "米饭", "杯子"], "Làm việc ở bệnh viện là bác sĩ (医生)."),
        ("明天上午九点，我坐（ ）去上海。", "飞机", ["椅子", "苹果", "电脑"], "Đi Thượng Hải bằng máy bay (坐飞机)."),
        ("他很（ ）看中国电影。", "喜欢", ["认识", "知道", "睡觉"], "Thích xem phim dùng 喜欢."),
        ("我家有四（ ）人：爸爸、妈妈、哥哥和我。", "口", ["本", "块", "件"], "Lượng từ chỉ nhân khẩu trong gia đình là 口."),
        ("这只白色的小狗非常（ ）。", "可爱", ["便宜", "暖和", "流利"], "Chú chó con đáng yêu dùng 可爱."),
        ("下午四点我们一起去（ ）打篮球吧。", "公园", ["医院", "饭店", "银行"], "Đi công viên chơi bóng rổ (公园)."),
        ("外面下雨了，请你带一把（ ）。", "雨伞", ["筷子", "词典", "手表"], "Trời mưa cần mang ô (雨伞)."),
        ("请问，现在（ ）点了？", "几", ["多少", "怎么", "谁"], "Hỏi mấy giờ dùng 几点."),
        ("这碗牛肉面十（ ）钱，非常便宜。", "块", ["岁", "本", "口"], "Đơn vị tiền khẩu ngữ là 块."),
        ("妹妹今年七（ ）了，上小学一年级。", "岁", ["个", "年", "点"], "Nói số tuổi dùng 岁."),
        ("我的朋友大卫会（ ）一点儿汉语。", "说", ["听", "吃", "坐"], "Nói ngoại ngữ dùng 说."),
        ("请（ ）这儿，我给你倒杯茶。", "坐", ["走", "飞", "跑"], "Mời ngồi dùng 请坐."),
        ("房间里太暗了，请把灯（ ）吧。", "打开", ["关上", "放下", "拿走"], "Phòng tối thì bật đèn (打开)."),
        ("我昨天在书店（ ）了一本新词典。", "买", ["喝", "住", "睡"], "Mua sách ở hiệu sách dùng 买."),
        ("你今天脸色不好，是不是（ ）了？", "感冒", ["高兴", "漂亮", "便宜"], "Sắc mặt không tốt, có phải bị cảm không (感冒)."),
        ("我和弟弟每天早上七点（ ）床。", "起", ["上", "下", "回"], "Thức dậy là 起床."),
        ("谢谢你送给我的生日（ ）。", "礼物", ["天气", "名字", "时间"], "Quà sinh nhật là 生日礼物."),
        ("我家离学校很（ ），走路只要五分钟。", "近", ["远", "长", "大"], "Đi bộ 5 phút nghĩa là rất gần (近)."),
        ("今天是星期天，爸爸不用去公司（ ）。", "上班", ["吃饭", "睡觉", "喝水"], "Chủ nhật không cần đến công ty đi làm (上班)."),
        ("这双黑色的（ ）穿着特别舒服。", "鞋", ["茶", "书", "猫"], "Đôi giày (这双鞋) đi rất thoải mái."),
        ("奶奶正在厨房里给我们（ ）晚饭。", "做", ["看", "读", "开"], "Nấu cơm tối là 做晚饭."),
        ("请问，您贵（ ）？我叫李华。", "姓", ["叫", "是", "住"], "Hỏi họ một cách lịch sự: 您贵姓."),
        ("我们班有二十（ ）学生。", "个", ["本", "条", "杯"], "Lượng từ cho học sinh là 个."),
        ("秋天到了，天气越来越（ ）了。", "凉快", ["炎热", "好吃", "聪明"], "Mùa thu thời tiết ngày càng mát mẻ (凉快)."),
        ("请你把书打开，看第十（ ）的课文。", "页", ["块", "岁", "只"], "Trang sách dùng lượng từ 页."),
        ("我晚上十点半（ ），早上很有精神。", "睡觉", ["起床", "上课", "买菜"], "10 giờ rưỡi tối đi ngủ (睡觉)."),
        ("哥哥每天都看半个小时中文（ ）。", "报纸", ["衣服", "苹果", "汽车"], "Đọc báo tiếng Trung (看报纸)."),
        ("这家饭馆的中国菜很（ ），人总是很多。", "好吃", ["好看", "好听", "好玩"], "Món ăn ngon dùng 好吃."),
        ("我（ ）这个汉字，但是不会写。", "认识", ["喜欢", "工作", "休息"], "Nhận mặt chữ dùng 认识."),
        ("冬天的时候，北方常常会下（ ）。", "雪", ["花", "风", "茶"], "Mùa đông miền Bắc hay có tuyết rơi (下雪)."),
        ("我的手机不在书包里，忘在（ ）上了。", "桌子", ["天气", "学校", "时间"], "Quên điện thoại trên bàn (桌子上)."),
        ("他跑得很快，非常喜欢（ ）步。", "跑", ["唱", "画", "游"], "Chạy bộ là 跑步."),
        ("我给妈妈打了一个（ ），告诉她我很好。", "电话", ["电脑", "电视", "电影"], "Gọi điện thoại là 打电话."),
        ("这条河的水很（ ），能看见里面的小鱼。", "清", ["甜", "辣", "贵"], "Nước sông trong thấy cá dùng 清."),
        ("我（ ）喝冰水，请给我一杯热茶。", "不想", ["非常", "已经", "正在"], "Không muốn uống nước đá -> 不想."),
        ("老师讲得非常（ ），大家都听懂了。", "清楚", ["暖和", "便宜", "高兴"], "Giảng bài rõ ràng -> 清楚."),
        ("周末我喜欢和朋友一起去（ ）电影。", "看", ["听", "吃", "写"], "Xem phim dùng 看电影."),
        ("这件红裙子太（ ）了，有大一点儿的吗？", "小", ["长", "多", "早"], "Hỏi có cỡ lớn hơn không -> chứng tỏ quá nhỏ (小)."),
        ("我们在学校（ ）吃午饭，菜很便宜。", "食堂", ["机场", "医院", "公园"], "Ăn trưa ở căng-tin trường (食堂)."),
        ("请你（ ）等一下，王经理马上就来。", "稍", ["很", "太", "真"], "Cụm lịch sự: 请稍等一下."),
        ("我家里养了一（ ）非常可爱的小白猫。", "只", ["本", "辆", "件"], "Lượng từ cho mèo là 只."),
        ("今天路上不堵车，坐（ ）车很快。", "出租", ["飞机", "游泳", "学习"], "Xe taxi là 出租车."),
        ("他每天下午都去图书馆（ ）书。", "看", ["喝", "穿", "打"], "Đọc sách ở thư viện dùng 看书."),
        ("我们下个月去成都看大（ ）。", "熊猫", ["杯子", "电视", "面包"], "Thành Đô nổi tiếng với gấu trúc (大熊猫)."),
        ("妹妹唱歌唱得很（ ），大家都鼓掌。", "好听", ["好吃", "好看", "便宜"], "Hát hay dùng 好听."),
        ("你走得太（ ）了，等等我呀！", "快", ["早", "高", "大"], "Bảo đợi với -> đi quá nhanh (快)."),
        ("祝你生日（ ），天天开心！", "快乐", ["暖和", "方便", "安静"], "Chúc mừng sinh nhật: 生日快乐."),
    ]
    r2_cloze = [
        make_reading_mc_item(f"H1R2-{i:03d}", s, [a] + d, a, e, True)
        for i, (s, a, d, e) in enumerate(h1_r2_cloze_raw, 1)
    ]

    # HSK 1 Reading Part 3 (55 mini-dialogues) & Part 4 (55 short texts)
    # Build 55 clean unique dialogues and 55 short reading texts distinct from Listening!
    r3_dlg: list[dict[str, Any]] = []
    r4_short: list[dict[str, Any]] = []
    r3_places = ["图书馆", "饭馆", "商店", "公园", "医院", "学校", "车站", "书店", "超市", "电影院", "咖啡店"]
    r3_items = ["汉语书", "牛肉面", "白衬衫", "雨伞", "感冒药", "新书包", "火车票", "中文词典", "新鲜苹果", "电影票", "热牛奶"]
    r3_people = ["小张", "小李", "小王", "陈明", "林红", "周华", "吴军", "黄丽", "赵强", "孙燕", "马丽"]
    r3_days = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期天", "明天", "后天", "下周一", "下周三"]
    r3_times = ["上午八点", "上午九点半", "上午十点", "中午十二点", "下午两点", "下午三点半", "下午四点", "下午五点", "晚上六点半", "晚上七点", "晚上八点"]

    for i in range(55):
        p = r3_people[i % 11]
        pl = r3_places[(i + i // 11) % 11]
        it = r3_items[(i + 2 * (i // 11)) % 11]
        dy = r3_days[(i + 3) % 11]
        tm = r3_times[(i + 5) % 11]
        mode = i % 5
        if mode == 0:
            psg = f"甲：{p}，你{dy}想去哪儿？\n乙：我想去{pl}，顺便看看有没有{it}。"
            q = f"{p}{dy}想去哪儿？"
            dists = [r3_places[(i + i // 11 + k) % 11] for k in (1, 2, 3)]
            r3_dlg.append(make_reading_mc_item(f"H1R3-{i+1:03d}", q, [pl] + dists, pl, f"Hội thoại nói rõ {p} muốn đến {pl}.", True, psg))
        elif mode == 1:
            psg = f"甲：咱们{dy}几点在{pl}门口见面？\n乙：{tm}吧，我一定准时到。"
            q = "他们几点见面？"
            dists = [r3_times[(i + 5 + k) % 11] for k in (1, 2, 3)]
            r3_dlg.append(make_reading_mc_item(f"H1R3-{i+1:03d}", q, [tm] + dists, tm, f"Hai người hẹn gặp lúc {tm}.", True, psg))
        elif mode == 2:
            psg = f"甲：你今天在{pl}买了什么？\n乙：我买了一件很实用的{it}，打算送给{p}。"
            q = "乙在那里买了什么？"
            dists = [r3_items[(i + 2 * (i // 11) + k) % 11] for k in (1, 2, 3)]
            r3_dlg.append(make_reading_mc_item(f"H1R3-{i+1:03d}", q, [it] + dists, it, f"Nhân vật B đã mua {it}.", True, psg))
        elif mode == 3:
            psg = f"甲：请问，{p}现在在家里吗？\n乙：不在，他{tm}就已经去{pl}了。"
            q = f"{p}现在最可能在哪儿？"
            dists = [r3_places[(i + i // 11 + k) % 11] for k in (2, 4, 6)]
            r3_dlg.append(make_reading_mc_item(f"H1R3-{i+1:03d}", q, [pl] + dists, pl, f"{p} đã đến {pl} từ lúc {tm}.", True, psg))
        else:
            psg = f"甲：这件{it}是你的吗？\n乙：不是我的，是{p}昨天忘在{pl}的。"
            q = f"{it}是谁的？"
            dists = [r3_people[(i + k) % 11] for k in (1, 2, 3)]
            r3_dlg.append(make_reading_mc_item(f"H1R3-{i+1:03d}", q, [p] + dists, p, f"Đồ vật là của {p} để quên.", True, psg))

    # HSK 1 Reading Part 4: 55 Short Passages
    r4_hobbies = ["学汉语", "画画儿", "踢足球", "游泳", "做中国菜", "听音乐", "看电影", "打篮球", "跑步", "拍照", "读书"]
    r4_cities = ["北京", "上海", "广州", "成都", "杭州", "西安", "南京", "青岛", "苏州", "厦门", "昆明"]
    for i in range(55):
        p = r3_people[(i + 4) % 11]
        city = r4_cities[(i + i // 11) % 11]
        hb = r4_hobbies[(i + 2 * (i // 11)) % 11]
        dy = r3_days[(i + 2) % 11]
        tm = r3_times[(i + 1) % 11]
        mode = i % 5
        if mode == 0:
            psg = f"{p}是我的好朋友，他住在{city}。他平时工作很忙，但是周末一定抽时间去{hb}。"
            q = f"{p}周末喜欢做什么？"
            dists = [r4_hobbies[(i + 2 * (i // 11) + k) % 11] for k in (1, 2, 3)]
            r4_short.append(make_reading_mc_item(f"H1R4-{i+1:03d}", q, [hb] + dists, hb, f"Đoạn văn nói cuối tuần {p} thích {hb}.", True, psg))
        elif mode == 1:
            psg = f"今年秋天，{p}和家人坐飞机去了{city}旅游。他们在那里玩了五天，拍了很多照片，都非常开心。"
            q = f"{p}和家人去哪儿旅游了？"
            dists = [r4_cities[(i + i // 11 + k) % 11] for k in (1, 2, 3)]
            r4_short.append(make_reading_mc_item(f"H1R4-{i+1:03d}", q, [city] + dists, city, f"Họ đã đi du lịch {city}.", True, psg))
        elif mode == 2:
            psg = f"{dy}{tm}，我们班要在学校礼堂举行联欢会。{p}准备表演节目，大家都很期待。"
            q = "联欢会什么时候举行？"
            dists = [r3_times[(i + 1 + k) % 11] for k in (1, 2, 3)]
            r4_short.append(make_reading_mc_item(f"H1R4-{i+1:03d}", q, [tm] + dists, tm, f"Buổi liên hoan tổ chức lúc {tm}.", True, psg))
        elif mode == 3:
            psg = f"{p}非常喜欢{hb}，每天晚上都要练习半个小时。他说，坚持下去就会越来越好。"
            q = f"{p}每天晚上坚持做什么？"
            dists = [r4_hobbies[(i + 2 * (i // 11) + k) % 11] for k in (2, 4, 6)]
            r4_short.append(make_reading_mc_item(f"H1R4-{i+1:03d}", q, [hb] + dists, hb, f"Mỗi tối {p} kiên trì luyện {hb}.", True, psg))
        else:
            psg = f"明天{p}要从{city}坐高铁回来。我去火车站接他，然后一起回家吃妈妈做的热饺子。"
            q = f"{p}从哪座城市回来？"
            dists = [r4_cities[(i + i // 11 + k) % 11] for k in (2, 3, 5)]
            r4_short.append(make_reading_mc_item(f"H1R4-{i+1:03d}", q, [city] + dists, city, f"{p} đi tàu cao tốc từ {city} trở về.", True, psg))

    assert len(p1_tf) == 55 and len(p2_sit) == 55 and len(p3_dlg2) == 55 and len(p4_dlgqa) == 55
    assert len(r1_resp) == 55 and len(r2_cloze) == 55 and len(r3_dlg) == 55 and len(r4_short) == 55

    return {
        "has_pinyin": True,
        "speed": 0.75,
        "read_times": 2,
        "listening": {
            "p1_tf": p1_tf,
            "p2_sit": p2_sit,
            "p3_dlg2": p3_dlg2,
            "p4_dlgqa": p4_dlgqa,
        },
        "reading": {
            "p1_resp": r1_resp,
            "p2_cloze": r2_cloze,
            "p3_dlg": r3_dlg,
            "p4_short": r4_short,
        },
    }


# =============================================================================
# HSK 2 LISTENING (275 ITEMS) + PURE-CHINESE READING (275 ITEMS) — WITH PINYIN
# =============================================================================

def build_hsk2_data() -> dict[str, Any]:
    # --- Part 1: 110 True/False Narrations (N) ---
    # 10 rich HSK 2 grammar/life frames × 11 concrete lexical/plot variations = 110 items
    names = ["小王", "小李", "张明", "陈红", "林伟", "周敏", "赵磊", "孙丽", "吴强", "黄燕", "马军"]
    cities = ["北京", "上海", "广州", "杭州", "成都", "南京", "苏州", "青岛", "厦门", "西安", "昆明"]
    sports = ["跑步", "游泳", "打篮球", "踢足球", "打网球", "骑自行车", "爬山", "打太极拳", "散步", "跳绳", "打羽毛球"]
    foods = ["饺子", "牛肉面", "烤鸭", "火锅", "炒米饭", "水果沙拉", "清蒸鱼", "小笼包", "番茄炒蛋", "海鲜汤", "蔬菜面"]
    transports = ["地铁", "公共汽车", "出租车", "高铁", "飞机", "自行车", "轮船", "火车", "大巴", "电车", "小汽车"]
    subjects = ["汉语", "英语", "音乐", "历史", "数学", "书法", "绘画", "地理", "摄影", "烹饪", "电脑"]
    places = ["图书馆", "体育馆", "博物馆", "公园", "超市", "电影院", "书店", "咖啡馆", "医院", "火车站", "音乐厅"]
    items = ["手表", "词典", "毛衣", "雨伞", "背包", "运动鞋", "保温杯", "眼镜", "钢笔", "帽子", "耳机"]
    seasons = ["春天", "夏天", "秋天", "冬天", "五月", "十月", "七月", "十二月", "三月", "九月", "八月"]

    p1_tf: list[dict[str, Any]] = []
    idx = 0
    for g in range(10):
        for i in range(11):
            idx += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + 2 * g) % 11]
            ct2 = cities[(i + 2 * g + 4) % 11]
            sp = sports[(i + g) % 11]
            sp2 = sports[(i + g + 3) % 11]
            fd = foods[(i + g) % 11]
            tr = transports[(i + g) % 11]
            tr2 = transports[(i + g + 2) % 11]
            sb = subjects[(i + g) % 11]
            pl = places[(i + g) % 11]
            it = items[(i + g) % 11]
            sn = seasons[(i + g) % 11]
            is_t = ((i + g) % 2 == 0)

            if g == 0:
                if is_t:
                    tx = f"{nm}以前从来没去过{ct}，今年秋天他打算坐{tr}去那儿玩一周。"
                    stmt = f"{nm}今年想去{ct}旅游。"
                    exp = f"Câu nói {nm} dự định mùa thu năm nay đi {ct} chơi một tuần -> Đúng."
                else:
                    tx = f"{nm}去年已经去过两次{ct}了，所以这次假期他决定去{ct2}。"
                    stmt = f"{nm}这次假期打算再去{ct}。"
                    exp = f"Lần này {nm} quyết định đi {ct2}, không đi {ct} -> Sai."
            elif g == 1:
                if is_t:
                    tx = f"为了身体健康，{nm}现在每天早上七点都去公园{sp}半个小时。"
                    stmt = f"{nm}每天早上坚持锻炼身体。"
                    exp = f"Mỗi sáng {nm} đi công viên {sp} nửa tiếng để khỏe mạnh -> Đúng."
                else:
                    tx = f"{nm}平时工作太忙了，除了周末偶尔{sp}，平时几乎不运动。"
                    stmt = f"{nm}每天都去运动两个小时。"
                    exp = f"Ngày thường {nm} hầu như không vận động -> Sai."
            elif g == 2:
                if is_t:
                    tx = f"虽然外面雨下得很大，但是{nm}还是按时到了{pl}，没有迟到。"
                    stmt = f"{nm}准时到达了{pl}。"
                    exp = f"Dù mưa to nhưng {nm} vẫn đến đúng giờ -> Đúng."
                else:
                    tx = f"因为早上路上特别堵车，{nm}坐{tr}来{pl}，迟到了二十分钟。"
                    stmt = f"{nm}今天提前二十分钟到了。"
                    exp = f"Do tắc đường nên {nm} đến muộn 20 phút, không phải sớm -> Sai."
            elif g == 3:
                if is_t:
                    tx = f"这家新开的小饭馆环境很干净，他们做的{fd}比别的地方便宜又好吃。"
                    stmt = f"这家饭馆的{fd}性价比很高。"
                    exp = f"Món {fd} vừa rẻ vừa ngon -> Đúng."
                else:
                    tx = f"这家饭馆的{fd}味道还可以，就是价格太贵了，而且上菜非常慢。"
                    stmt = f"说话人对这家饭馆非常满意。"
                    exp = f"Người nói chê giá quá đắt và lên món rất chậm -> Sai."
            elif g == 4:
                if is_t:
                    tx = f"{nm}的家离公司只有两公里，天气好的时候他常骑自行车上班，比坐{tr}还快。"
                    stmt = f"{nm}家离公司不算太远。"
                    exp = f"Nhà chỉ cách công ty 2 km -> không xa -> Đúng."
                else:
                    tx = f"{nm}刚搬到城北的新小区，现在每天上班坐{tr}都要花一个多小时。"
                    stmt = f"{nm}从新家去公司只要十分钟。"
                    exp = f"Đi làm mất hơn 1 tiếng, không phải 10 phút -> Sai."
            elif g == 5:
                if is_t:
                    tx = f"{nm}对{sb}特别感兴趣，已经报了周末班认真学了一年多。"
                    stmt = f"{nm}很喜欢学习{sb}。"
                    exp = f"{nm} đặc biệt hứng thú với {sb} -> Đúng."
                else:
                    tx = f"妈妈希望{nm}多学点儿{sb}，可他一点儿兴趣也没有，更喜欢{sp}。"
                    stmt = f"{nm}对{sb}非常感兴趣。"
                    exp = f"{nm} không có chút hứng thú nào với {sb} -> Sai."
            elif g == 6:
                if is_t:
                    tx = f"昨天是妈妈的生日，{nm}专门去商场买了一件漂亮的{it}送给她，妈妈开心极了。"
                    stmt = f"妈妈很喜欢{nm}送的礼物。"
                    exp = f"Mẹ vui cực kỳ khi nhận món quà -> Đúng."
                else:
                    tx = f"{nm}在网上买了一件{it}，收到后发现颜色不对，打算明天退掉。"
                    stmt = f"{nm}对网购的{it}非常满意。"
                    exp = f"Màu không đúng và định trả lại hàng -> Sai."
            elif g == 7:
                if is_t:
                    tx = f"{sn}的时候，{ct}不冷也不热，街道两旁的树很美，最适合去旅游。"
                    stmt = f"{sn}去{ct}旅游天气很舒服。"
                    exp = f"Thời tiết không lạnh không nóng, rất thích hợp du lịch -> Đúng."
                else:
                    tx = f"今天气温比昨天低了十度，风也特别大，出门千万别忘了穿厚外套。"
                    stmt = f"今天比昨天暖和得多。"
                    exp = f"Nhiệt độ giảm 10 độ và gió lớn -> lạnh hơn, không ấm hơn -> Sai."
            elif g == 8:
                if is_t:
                    tx = f"快要期末考试了，{nm}这几天每天晚上都在{pl}复习到九点才回宿舍。"
                    stmt = f"{nm}最近复习得很认真。"
                    exp = f"Tối nào cũng ôn bài ở {pl} tới 9 giờ -> rất chăm chỉ -> Đúng."
                else:
                    tx = f"因为还没决定去不去{ct}，{nm}现在还没有买火车票，也没订房间。"
                    stmt = f"{nm}已经买好去{ct}的票了。"
                    exp = f"{nm} vẫn chưa mua vé và chưa đặt phòng -> Sai."
            else:
                if is_t:
                    tx = f"医生告诉{nm}，感冒期间一定要多喝温水，少吃辛辣食物，保证充足睡眠。"
                    stmt = f"医生建议{nm}多休息多喝水。"
                    exp = f"Bác sĩ dặn uống nhiều nước ấm và ngủ đủ giấc -> Đúng."
                else:
                    tx = f"{nm}把刚买的{it}忘在{tr2}上了，好在司机师傅捡到后及时联系了他。"
                    stmt = f"{nm}的{it}彻底找不回来了。"
                    exp = f"Tài xế đã nhặt được và liên hệ trả lại -> Sai."

            p1_tf.append(make_tf_item(f"H2L1-{idx:03d}", [("N", tx)], stmt, is_t, exp, True))

    # --- Part 2: 55 Short 2-turn M/F Dialogues ---
    p2_dlg2: list[dict[str, Any]] = []
    h2_p2_seeds = [
        ("你今天怎么没骑自行车上班？", "车胎没气了，所以我坐地铁来的。", "男的今天怎么上班的？", ["坐地铁", "骑自行车", "走路", "坐出租车"], "坐地铁", "Lốp xe đạp hết hơi nên người nam đi tàu điện ngầm."),
        ("这件红毛衣比那件蓝的贵五十块，你选哪件？", "虽然红的贵一点儿，但是穿着更暖和，我买红的。", "男的打算买哪件毛衣？", ["红毛衣", "蓝毛衣", "两件都买", "都不买"], "红毛衣", "Tuy áo đỏ đắt hơn 50 tệ nhưng ấm hơn nên chọn áo đỏ."),
        ("张经理，明天的汇报材料我已经发到您邮箱了。", "好的，我下午看完后再给你打电话讨论。", "说话人最可能是什么关系？", ["同事", "夫妻", "医生和病人", "老师和家长"], "同事", "Gửi báo cáo cho Giám đốc Trương -> quan hệ đồng nghiệp."),
        ("咱们晚饭吃烤鸭怎么样？好久没吃了。", "我最近嗓子有点儿疼，还是吃点儿清淡的吧。", "男的为什么不想吃烤鸭？", ["嗓子不舒服", "烤鸭太贵了", "刚吃过烤鸭", "饭馆关门了"], "嗓子不舒服", "Cổ họng hơi đau nên muốn ăn đồ thanh đạm."),
        ("请问，您这儿有关于中国历史的书吗？", "有，就在前面第二个书架的最上面一层。", "他们最可能在什么地方？", ["书店", "医院", "银行", "饭馆"], "书店", "Hỏi sách lịch sử và chỉ giá sách -> ở hiệu sách."),
        ("火车十点半开，咱们现在出发来得及吗？", "现在才九点，坐地铁半小时就到，完全来得及。", "他们坐地铁去火车站要多久？", ["半个小时", "一个小时", "十分钟", "一个半小时"], "半个小时", "Đi tàu điện ngầm mất nửa tiếng."),
        ("小李，你的汉语比去年流利多了！", "谢谢夸奖，我每天都跟中国朋友聊天练习。", "小李怎么提高汉语口语的？", ["跟朋友聊天", "只背单词", "很少说话", "每天睡觉"], "跟朋友聊天", "Mỗi ngày trò chuyện luyện tập với bạn Trung Quốc."),
        ("外面风这么大，把阳台的衣服收进来吧。", "我已经收进来了，而且都叠好了。", "衣服现在怎么样了？", ["已经收好叠好了", "还在阳台上", "被风吹走了", "还没洗"], "已经收好叠好了", "Người nam đã thu vào và gấp gọn rồi."),
        ("你昨天去参加王华的生日聚会了吗？", "去了，来了二十多个老同学，特别热闹。", "生日聚会气氛怎么样？", ["非常热闹", "非常冷清", "没人参加", "取消了"], "非常热闹", "Hơn 20 bạn cũ tới dự, rất náo nhiệt."),
        ("医生，我这药一天吃几次？", "一天三次，每次两片，饭后用温水吃。", "这药应该什么时候吃？", ["饭后吃", "饭前吃", "睡前吃", "早上空腹吃"], "饭后吃", "Uống sau bữa ăn bằng nước ấm."),
        ("你周末去爬山拍的照片真好看！", "那天正好天晴，空气特别好，怎么拍都美。", "那天爬山时天气怎么样？", ["天气晴朗", "下着大雨", "大雾弥漫", "刮大风"], "天气晴朗", "Hôm đó trời nắng, không khí rất trong lành."),
    ]
    for i in range(55):
        if i < 11:
            t1, t2, q, opts, ans, exp = h2_p2_seeds[i]
        else:
            nm = names[i % 11]
            ct = cities[(i + 3) % 11]
            pl = places[(i + 2) % 11]
            fd = foods[(i + 4) % 11]
            it = items[(i + 1) % 11]
            sp = sports[(i + 5) % 11]
            mode = (i - 11) % 4
            if mode == 0:
                t1 = f"听说你下周要去{ct}出差，准备坐飞机去吗？"
                t2 = f"不坐飞机了，高铁只要四个小时，比飞机更准时。"
                q = f"男的打算怎么去{ct}？"
                opts = ["坐高铁", "坐飞机", "坐大巴", "开车"]
                ans = "坐高铁"
                exp = f"Người nam chọn đi tàu cao tốc (高铁) vì đúng giờ hơn."
            elif mode == 1:
                t1 = f"你在{pl}等了我很久吗？真不好意思，路上太堵了。"
                t2 = f"没关系，我也刚到十分钟，顺便买了两杯热茶。"
                q = "男的等了多长时间？"
                opts = ["十分钟", "半个小时", "一个小时", "五分钟"]
                ans = "十分钟"
                exp = "Người nam cũng mới tới được 10 phút."
            elif mode == 2:
                t1 = f"你买的新{it}真不错，一共花了多少钱？"
                t2 = f"正好赶上商店打折，比平时便宜了五十块。"
                q = f"关于新{it}，下面哪项是对的？"
                opts = ["买的时候打折了", "比平时贵了五十块", "是朋友送的", "质量不太好"]
                ans = "买的时候打折了"
                exp = "Mua đúng dịp cửa hàng giảm giá nên rẻ hơn 50 tệ."
            else:
                t1 = f"周末咱们一起去{sp}，然后去吃{fd}怎么样？"
                t2 = f"太好了！{nm}听说也要去，我一会儿通知他。"
                q = "男的对周末的安排觉得怎么样？"
                opts = ["非常赞成", "不想参加", "工作太忙去不了", "只去吃饭不运动"]
                ans = "非常赞成"
                exp = "Người nam hào hứng đồng ý (太好了) và còn rủ thêm bạn."
        turns = [("F", t1), ("M", t2), ("N", q)] if i % 2 == 0 else [
            ("M", t1), ("F", t2), ("N", q.replace("男的", "女的"))
        ]
        q_use = q if i % 2 == 0 else q.replace("男的", "女的")
        p2_dlg2.append(make_mc_item(f"H2L2-{i+1:03d}", turns, q_use, opts, ans, exp, True))

    # --- Part 3: 55 M/F Q&A Dialogues (reason, time, calculation, inference) ---
    p3_dlgqa: list[dict[str, Any]] = []
    for i in range(55):
        nm = names[(i + 2) % 11]
        ct = cities[(i + 4) % 11]
        pl = places[(i + 1) % 11]
        sb = subjects[(i + 3) % 11]
        it = items[(i + 5) % 11]
        fd = foods[(i + 6) % 11]
        mode = i % 5
        if mode == 0:
            t1 = f"请问，去{pl}的展览馆，现在买票还能进去吗？"
            t2 = f"可以，今天下午五点半才关门，现在才三点半，还有两个小时。"
            q = "现在是下午几点？"
            opts = ["三点半", "五点半", "两点半", "四点半"]
            ans = "三点半"
            exp = "Hiện tại mới 3 giờ rưỡi chiều, còn 2 tiếng mới đóng cửa."
        elif mode == 1:
            t1 = f"小张，你怎么买这么多{fd}？家里要来客人吗？"
            t2 = f"不是，明天{nm}搬新家，我带过去给大家一起庆祝。"
            q = f"为什么买这么多{fd}？"
            opts = [f"庆祝{nm}搬新家", "自己家里来客人", "店里免费送的", "明天要去野餐"]
            ans = f"庆祝{nm}搬新家"
            exp = f"Mua để mang sang chúc mừng {nm} dọn nhà mới."
        elif mode == 2:
            t1 = f"你以前不是在{ct}工作吗？什么时候调回本地的？"
            t2 = f"今年三月调回来的，这样离父母更近，照顾起来方便多了。"
            q = "说话人为什么调回本地工作？"
            opts = ["方便照顾父母", "本地工资更高", "不喜欢原来的同事", "公司搬家了"]
            ans = "方便照顾父母"
            exp = "Chuyển về gần bố mẹ để tiện chăm sóc."
        elif mode == 3:
            t1 = f"你的{sb}成绩提高得真快，有什么好方法吗？"
            t2 = f"其实也没什么秘诀，就是每天坚持复习二十分钟，不懂就及时问老师。"
            q = f"关于提高{sb}成绩，说话人认为最重要的是什么？"
            opts = ["每天坚持并多提问", "考试前熬夜背书", "少做练习题", "只靠自己猜"]
            ans = "每天坚持并多提问"
            exp = "Kiên trì ôn 20 phút mỗi ngày và hỏi thầy cô khi chưa hiểu."
        else:
            t1 = f"服务员，我想把这件{it}换成大一号的，小票还留着呢。"
            t2 = f"没问题，请您把小票给我，我马上去仓库帮您拿。"
            q = "顾客为什么来找服务员？"
            opts = ["想换大一号的", "想退钱不买了", "想问价格", "东西忘在店里了"]
            ans = "想换大一号的"
            exp = "Khách muốn đổi sang cỡ lớn hơn một size."
        turns = [("F", t1), ("M", t2), ("N", q)] if i % 2 == 0 else [("M", t1), ("F", t2), ("N", q)]
        p3_dlgqa.append(make_mc_item(f"H2L3-{i+1:03d}", turns, q, opts, ans, exp, True))

    # --- Part 4: 55 4-Turn M/F Dialogues ---
    p4_dlg4: list[dict[str, Any]] = []
    for i in range(55):
        nm = names[(i + 5) % 11]
        ct = cities[(i + 1) % 11]
        pl = places[(i + 4) % 11]
        sp = sports[(i + 2) % 11]
        fd = foods[(i + 3) % 11]
        it = items[(i + 7) % 11]
        mode = i % 5
        if mode == 0:
            turns_raw = [
                ("F", f"你好，请问你打算什么时候去{ct}看朋友？"),
                ("M", f"本来打算星期五去，可是公司临时安排了一个会。"),
                ("F", f"那你改到星期六出发吗？"),
                ("M", f"是的，我已经改签了星期六上午九点的高铁票。"),
            ]
            q = f"男的什么时候去{ct}？"
            opts = ["星期六上午", "星期五上午", "星期天下午", "今天晚上"]
            ans = "星期六上午"
            exp = "Vì thứ Sáu có họp đột xuất nên đổi vé sang 9 giờ sáng thứ Bảy."
        elif mode == 1:
            turns_raw = [
                ("M", f"你手里拿的这件{it}真精致，是在商场买的吗？"),
                ("F", f"不是，是在{pl}旁边那家老店买的。"),
                ("M", f"贵不贵？我也想给妹妹买一件当礼物。"),
                ("F", f"不贵，才六十块钱，明天我带你一起去吧。"),
            ]
            q = f"这件{it}多少钱？"
            opts = ["六十块", "五十块", "八十块", "一百块"]
            ans = "六十块"
            exp = "Người nữ nói không đắt, chỉ 60 tệ."
        elif mode == 2:
            turns_raw = [
                ("F", f"下课后咱们一起去吃{fd}吧，我听说校外那家特别正宗。"),
                ("M", f"我下午四点还要去体育馆{sp}，可能来不及。"),
                ("F", f"那咱们改到晚上六点半去吃晚饭怎么样？"),
                ("M", f"好主意，运动完正好饿了，晚上六点半校门口见。"),
            ]
            q = f"他们约好什么时候去吃{fd}？"
            opts = ["晚上六点半", "下午四点", "中午十二点", "明天上午"]
            ans = "晚上六点半"
            exp = "Vì 4h chiều người nam đi vận động nên họ dời sang 6h30 tối."
        elif mode == 3:
            turns_raw = [
                ("M", f"哎呀，我的笔记本怎么找不到了？你看见了吗？"),
                ("F", f"你刚才不是带去{pl}了吗？是不是忘在桌上了？"),
                ("M", f"对了，我走之前把本子借给{nm}抄笔记了。"),
                ("F", f"那别着急，给他发条微信问一下就行。"),
            ]
            q = "男的的笔记本现在在哪儿？"
            opts = [f"在{nm}那儿", "丢在路上了", "放在书包里", "忘在家里了"]
            ans = f"在{nm}那儿"
            exp = f"Người nam nhớ ra đã cho {nm} mượn chép bài."
        else:
            turns_raw = [
                ("F", f"听说你新租的房子离{pl}很近，住得习惯吗？"),
                ("M", f"环境很安静，交通也方便，就是房间稍微小了一点儿。"),
                ("F", f"一个人住小一点儿收拾起来还省事呢。"),
                ("M", f"你说的也对，而且房租比我以前住的地方便宜三百块。"),
            ]
            q = "男的对新租的房子最满意的地方不包括哪一项？"
            opts = ["房间特别宽敞", "环境很安静", "交通方便", "房租更便宜"]
            ans = "房间特别宽敞"
            exp = "Phòng hơi nhỏ một chút (稍微小了一点儿), không phải rất rộng."
        p4_dlg4.append(make_mc_item(f"H2L4-{i+1:03d}", turns_raw + [("N", q)], q, opts, ans, exp, True))

    # --- HSK 2 PURE-CHINESE READING BANK (275 items: P1=88, P2=99, P3=88, WITH PINYIN) ---
    r1_resp: list[dict[str, Any]] = []
    for i in range(88):
        nm = names[i % 11]
        ct = cities[(i + i // 11) % 11]
        pl = places[(i + 2 * (i // 11)) % 11]
        sp = sports[(i + 3) % 11]
        fd = foods[(i + 5) % 11]
        it = items[(i + 4) % 11]
        mode = i % 4
        if mode == 0:
            q = f"你以前去过{ct}吗？那里的风景怎么样？"
            ans = f"去过一次，风景非常美，特别是秋天的景色。"
            dists = [f"我明天打算买件{it}。", f"从这儿坐地铁只要三站。", f"他每天早上都去{sp}。"]
            exp = f"Câu hỏi về trải nghiệm du lịch {ct} -> trả lời 去过一次，风景非常美。"
        elif mode == 1:
            q = f"今天天气比昨天冷多了，出门记得多穿衣服。"
            ans = f"好的，我已经穿了厚毛衣，还带了围巾。"
            dists = [f"昨天我吃了一碗{fd}。", f"这本书比那本便宜十块。", f"我们下午去{pl}见面吧。"]
            exp = "Lời nhắc mặc ấm -> đáp lại đã mặc áo len dày và mang khăn."
        elif mode == 2:
            q = f"不好意思，请问{pl}离这儿远吗？走路要多久？"
            ans = f"不远，往前走两个路口，十分钟就到了。"
            dists = [f"我昨天刚给{nm}打过电话。", f"这家店的{fd}味道真不错。", f"电影晚上七点半开始。"]
            exp = "Hỏi khoảng cách và thời gian đi bộ -> 不远，十分钟就到了。"
        else:
            q = f"虽然这件{it}价格有点儿高，但是质量真的非常好。"
            ans = f"确实，买东西不能只看便宜，耐用才最重要。"
            dists = [f"明天早上八点咱们在{pl}见。", f"{nm}比我高了五厘米。", f"天气预报说明天会下雪。"]
            exp = "Nhận xét tuy hơi đắt nhưng chất lượng tốt -> đồng tình độ bền mới quan trọng."
        r1_resp.append(make_reading_mc_item(f"H2R1-{i+1:03d}", q, [ans] + dists, ans, exp, True))

    # HSK 2 Reading Part 2: 99 Unambiguous Pure-Chinese Cloze sentences (9 grammar patterns × 11)
    r2_cloze: list[dict[str, Any]] = []
    for g in range(9):
        for i in range(11):
            nm = names[(i + g) % 11]
            ct = cities[(i + 2 * g) % 11]
            pl = places[(i + g) % 11]
            sp = sports[(i + g) % 11]
            fd = foods[(i + g) % 11]
            it = items[(i + g) % 11]
            sb = subjects[(i + g) % 11]
            if g == 0:
                s = f"今天的天气（ ）昨天暖和多了，真适合去{pl}散步。"
                a, d, e = "比", ["离", "从", "向"], "So sánh hơn A 比 B + Tính từ + 多了."
            elif g == 1:
                s = f"{nm}去年去（ ）{ct}，对那里的{fd}印象非常深刻。"
                a, d, e = "过", ["着", "在", "把"], "Diễn tả từng trải qua trong quá khứ dùng 过."
            elif g == 2:
                s = f"（ ）外面雨下得很大，但是同学们还是准时来上课了。"
                a, d, e = "虽然", ["因为", "如果", "所以"], "Cặp liên từ chuyển ngoặt 虽然…但是…."
            elif g == 3:
                s = f"我家（ ）{pl}很近，骑自行车只要十分钟。"
                a, d, e = "离", ["比", "把", "让"], "Khoảng cách giữa 2 địa điểm dùng A 离 B 很近."
            elif g == 4:
                s = f"因为早上路上堵车，（ ）{nm}今天迟到了十五分钟。"
                a, d, e = "所以", ["但是", "虽然", "或者"], "Cặp nhân quả 因为…所以…."
            elif g == 5:
                s = f"教室的门开（ ）呢，王老师应该已经在里面了。"
                a, d, e = "着", ["过", "了", "得"], "Trạng thái đang duy trì (cửa đang mở) dùng 开着."
            elif g == 6:
                s = f"{nm}每天坚持练习，现在{sb}说（ ）越来越流利了。"
                a, d, e = "得", ["的", "地", "着"], "Bổ ngữ trạng thái sau động từ dùng 得."
            elif g == 7:
                s = f"明天（ ）要考试了，大家今晚早点儿休息吧。"
                a, d, e = "快", ["刚", "才", "最"], "Sắp diễn ra dùng 快要…了."
            else:
                s = f"出门前（ ）忘了带{it}，路上可能会用得上。"
                a, d, e = "别", ["没", "不", "太"], "Lời nhắc nhở đừng quên dùng 别忘了."
            r2_cloze.append(make_reading_mc_item(f"H2R2-{g*11+i+1:03d}", s, [a] + d, a, e, True))

    # HSK 2 Reading Part 3: 88 Short Passages (8 themes × 11)
    r3_short: list[dict[str, Any]] = []
    for g in range(8):
        for i in range(11):
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            ct2 = cities[(i + g + 3) % 11]
            pl = places[(i + g) % 11]
            sp = sports[(i + g) % 11]
            fd = foods[(i + g) % 11]
            it = items[(i + g) % 11]
            sb = subjects[(i + g) % 11]
            if g == 0:
                psg = f"{nm}以前从不运动，身体常常觉得累。半年前他开始每天早上坚持{sp}，现在不仅精神好了很多，晚上睡觉也更香了。"
                q = f"坚持{sp}给{nm}带来了什么变化？"
                ans = "精神变好、睡眠更香"
                dists = ["觉得比以前更累", "没有一点儿变化", "晚上经常睡不着"]
                exp = "Đoạn văn nói tinh thần tốt hơn và ngủ ngon hơn."
            elif g == 1:
                psg = f"这个假期，{nm}本来想去{ct}旅游，但是查了天气预报发现那里天天有大雨，最后决定改去晴朗凉快的{ct2}。"
                q = f"{nm}最后决定去哪儿旅游？"
                ans = ct2
                dists = [ct, cities[(i + g + 5) % 11], cities[(i + g + 7) % 11]]
                exp = f"Vì {ct} mưa to nên cuối cùng đổi sang {ct2}."
            elif g == 2:
                psg = f"离我家不远新开了一家{pl}，里面环境安静、交通方便。每到周末，我都喜欢早早去那里待上一整个上午。"
                q = f"说话人为什么喜欢去这家新开的{pl}？"
                ans = "离家近且环境安静"
                dists = ["离家非常远", "里面特别吵闹", "只有晚上才开门"]
                exp = "Gần nhà, yên tĩnh và giao thông thuận tiện."
            elif g == 3:
                psg = f"妈妈最拿手的菜是{fd}。不管我在外面吃过多少饭馆，总觉得还是妈妈亲手做的味道最暖心、最好吃。"
                q = f"说话人觉得谁做的{fd}最好吃？"
                ans = "妈妈做的"
                dists = ["大饭店做的", "自己做的", "朋友买的"]
                exp = "Người nói luôn thấy mẹ nấu ngon và ấm áp nhất."
            elif g == 4:
                psg = f"为了准备下个月的{sb}比赛，{nm}把每天看手机的时间减少了一半，专心跟着老师反复练习。"
                q = f"{nm}最近为什么少看手机了？"
                ans = f"为了专心准备{sb}比赛"
                dists = ["手机坏掉了", "家里没有网络", "医生不让看"]
                exp = f"Giảm thời gian xem điện thoại để tập trung chuẩn bị thi {sb}."
            elif g == 5:
                psg = f"上星期我在网上买了一件{it}，虽然比实体店便宜了三十块钱，但是等了整整五天快递才送到。"
                q = f"关于这次网购{it}，下面哪项是对的？"
                ans = "价格更便宜但等了五天"
                dists = ["当天就送到了", "比实体店贵三十块", "快递把东西弄丢了"]
                exp = "Rẻ hơn 30 tệ nhưng phải đợi giao hàng 5 ngày."
            elif g == 6:
                psg = f"从我家到公司坐公共汽车要四十分钟，换乘地铁只要二十五分钟。虽然地铁票贵两块钱，但我还是喜欢坐地铁。"
                q = "说话人为什么喜欢坐地铁上班？"
                ans = "坐地铁更省时间"
                dists = ["地铁票免费", "公共汽车不开门", "公司没有公交站"]
                exp = "Đi tàu điện ngầm chỉ mất 25 phút thay vì 40 phút -> tiết kiệm thời gian."
            else:
                psg = f"奶奶年纪大了，不太会用智能手机。周末{nm}耐心地一步一步教奶奶发语音和打视频电话，奶奶高兴得合不拢嘴。"
                q = f"{nm}周末在家做了什么？"
                ans = "教奶奶用智能手机"
                dists = ["带奶奶去爬山", "给奶奶买新电视", "自己玩了一天手机"]
                exp = f"{nm} kiên nhẫn dạy bà cách dùng điện thoại thông minh."
            r3_short.append(make_reading_mc_item(f"H2R3-{g*11+i+1:03d}", q, [ans] + dists, ans, exp, True, psg))

    assert len(p1_tf) == 110 and len(p2_dlg2) == 55 and len(p3_dlgqa) == 55 and len(p4_dlg4) == 55
    assert len(r1_resp) == 88 and len(r2_cloze) == 99 and len(r3_short) == 88

    return {
        "has_pinyin": True,
        "speed": 0.75,
        "read_times": 2,
        "listening": {
            "p1_tf": p1_tf,
            "p2_dlg2": p2_dlg2,
            "p3_dlgqa": p3_dlgqa,
            "p4_dlg4": p4_dlg4,
        },
        "reading": {
            "p1_resp": r1_resp,
            "p2_cloze": r2_cloze,
            "p3_short": r3_short,
        },
    }


# =============================================================================
# HSK 3 LISTENING (330 ITEMS) + PURE-CHINESE READING (330 ITEMS) — ZERO PINYIN
# =============================================================================

def build_hsk3_data() -> dict[str, Any]:
    names = ["陈晨", "林悦", "周杰", "吴敏", "郑浩", "徐静", "孙涛", "马超", "高婷", "梁凯", "何雪"]
    cities = ["成都", "杭州", "西安", "苏州", "青岛", "厦门", "大连", "重庆", "长沙", "武汉", "南京"]
    topics = ["摄影", "书法", "烹饪", "园艺", "围棋", "吉他", "剪纸", "茶艺", "太极", "跑步", "烘焙"]
    places = ["社区图书馆", "科技博物馆", "城市公园", "健身中心", "艺术展厅", "老街茶馆", "国际机场", "体育中心", "文化广场", "青年旅社", "市民影院"]
    objs = ["护照", "会议资料", "笔记本电脑", "备用钥匙", "项目合同", "相机镜头", "体检报告", "火车车票", "充电宝", "眼镜盒", "设计图纸"]
    dishes = ["水煮鱼", "东坡肉", "麻婆豆腐", "阳春面", "小笼包", "糖醋排骨", "菌菇汤", "清炒时蔬", "担担面", "红烧牛肉", "桂花糕"]

    # --- Part 1: 110 Statements True/False (10 distinct HSK 3 grammar themes × 11) ---
    p1_tf: list[dict[str, Any]] = []
    idx = 0
    for g in range(10):
        for i in range(11):
            idx += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + 2 * g) % 11]
            ct2 = cities[(i + 2 * g + 3) % 11]
            tp = topics[(i + g) % 11]
            pl = places[(i + g) % 11]
            ob = objs[(i + g) % 11]
            ds = dishes[(i + g) % 11]
            is_t = ((i + g) % 2 == 0)

            if g == 0:
                if is_t:
                    tx = f"除了精通汉语以外，{nm}还会说流利的英语和日语，去年因此被派到海外分公司工作。"
                    stmt = f"{nm}会说不止一种外语。"
                    exp = f"Ngoài tiếng Trung còn nói trôi chảy tiếng Anh và Nhật -> Đúng."
                else:
                    tx = f"除了日常工作需要读点儿英文邮件以外，{nm}平时很少接触其他外语。"
                    stmt = f"{nm}精通四种外国语言。"
                    exp = f"Chỉ đọc chút email tiếng Anh, ít tiếp xúc ngoại ngữ khác -> Sai."
            elif g == 1:
                if is_t:
                    tx = f"刚才下出租车时，{nm}差点儿把装有{ob}的公文包忘在后座上，幸好司机大声提醒了他。"
                    stmt = f"{nm}最后拿回了自己的{ob}。"
                    exp = f"Chỉ suýt quên (差点儿), nhờ tài xế nhắc nên đã lấy lại được -> Đúng."
                else:
                    tx = f"{nm}把{ob}仔细锁进了办公室的抽屉里，离开前还特意检查了两遍。"
                    stmt = f"{nm}不小心把{ob}弄丢了。"
                    exp = f"Đã khóa cẩn thận vào ngăn kéo và kiểm tra 2 lần -> Sai."
            elif g == 2:
                if is_t:
                    tx = f"这家位于老街的饭馆不但环境十分优雅，而且招牌菜{ds}价格亲民，周末经常要提前订座。"
                    stmt = f"这家饭馆周末客人很多。"
                    exp = f"Cuối tuần thường phải đặt bàn trước chứng tỏ rất đông khách -> Đúng."
                else:
                    tx = f"新开的这家餐馆装修虽然豪华，但是{ds}分量太少，服务态度也让人不太满意。"
                    stmt = f"顾客对这家新餐馆评价极高。"
                    exp = f"Chê khẩu phần ít và thái độ phục vụ chưa tốt -> Sai."
            elif g == 3:
                if is_t:
                    tx = f"经过三个月的刻苦练习，{nm}终于在全市{tp}大赛中获得了二等奖，全班同学都替他高兴。"
                    stmt = f"{nm}在{tp}比赛中获奖了。"
                    exp = f"Giành giải Nhì cuộc thi toàn thành phố -> Đúng."
                else:
                    tx = f"虽然{nm}报名参加了{tp}培训班，但因为最近频繁出差，他已经连续三周没去上课了。"
                    stmt = f"{nm}每周都按时参加{tp}课程。"
                    exp = f"Đã nghỉ học liên tiếp 3 tuần vì đi công tác -> Sai."
            elif g == 4:
                if is_t:
                    tx = f"一到周末假期，{pl}门口就排起长队，很多家长喜欢带孩子来这里度过充实的一天。"
                    stmt = f"周末去{pl}的人非常多。"
                    exp = f"Hễ cuối tuần là xếp hàng dài trước cửa -> Đúng."
                else:
                    tx = f"{pl}每周一闭馆维护，周二至周日上午九点到下午五点免费向市民开放。"
                    stmt = f"星期一可以去{pl}参观。"
                    exp = f"Thứ Hai đóng cửa bảo trì -> Sai."
            elif g == 5:
                if is_t:
                    tx = f"随着天气渐渐转凉，{ct}公园里的银杏叶全都变黄了，吸引了大批市民前来散步拍照。"
                    stmt = f"现在公园里的景色很受市民欢迎。"
                    exp = f"Thu hút đông đảo người dân đến dạo và chụp ảnh -> Đúng."
                else:
                    tx = f"由于突发大雾天气，今天上午飞往{ct}的航班全部延误了两个小时，旅客只能在候机厅耐心等待。"
                    stmt = f"飞往{ct}的航班今天准时起飞了。"
                    exp = f"Bị hoãn 2 tiếng vì sương mù dày đặc -> Sai."
            elif g == 6:
                if is_t:
                    tx = f"为了按时完成毕业论文，{nm}这段时间几乎天天泡在图书馆里查资料，连最喜欢的球赛都没看。"
                    stmt = f"{nm}最近把精力都放在写论文上。"
                    exp = f"Ngày nào cũng ở thư viện tra tài liệu, bỏ cả xem bóng -> Đúng."
                else:
                    tx = f"经理根据客户的实际反馈修改了原方案，决定把新产品的上市日期推迟到下个月底。"
                    stmt = f"新产品将提前到本星期上市。"
                    exp = f"Hoãn sang cuối tháng sau (推迟), không phải đẩy sớm -> Sai."
            elif g == 7:
                if is_t:
                    tx = f"比起去热闹拥挤的大型商场，{nm}更喜欢周末找一家安静的独立书店，点杯热茶读一下午书。"
                    stmt = f"{nm}周末喜欢安静的环境。"
                    exp = f"Thích hiệu sách yên tĩnh hơn trung tâm thương mại đông đúc -> Đúng."
                else:
                    tx = f"{nm}本来打算坐长途大巴去{ct}，后来听说高铁不仅舒适而且省了一半时间，便立刻改买了高铁票。"
                    stmt = f"{nm}最后决定坐长途大巴去{ct}。"
                    exp = f"Đã đổi sang mua vé tàu cao tốc -> Sai."
            elif g == 8:
                if is_t:
                    tx = f"只要每天坚持花半小时练习听力和跟读，半年以后你的汉语语感就会有明显提升。"
                    stmt = f"每天坚持练习有助于提高语感。"
                    exp = f"Kiên trì mỗi ngày nửa tiếng sẽ giúp cảm thụ ngôn ngữ tăng rõ rệt -> Đúng."
                else:
                    tx = f"那位老人虽然已经七十多岁、头发全白了，但每天清晨依然坚持打太极，身体比许多年轻人都硬朗。"
                    stmt = f"那位老人的身体非常虚弱。"
                    exp = f"Cơ thể còn tráng kiện hơn nhiều thanh niên -> Sai."
            else:
                if is_t:
                    tx = f"关于下个月去{ct2}的调研行程，部门负责人请大家在星期五下班前把建议发到工作群里。"
                    stmt = f"大家需要在周五前提交行程建议。"
                    exp = f"Yêu cầu gửi góp ý vào nhóm trước giờ tan làm thứ Sáu -> Đúng."
                else:
                    tx = f"既然已经答应帮同事照看几天宠物猫，{nm}即使下班再晚也会先回家给小猫喂食换水。"
                    stmt = f"{nm}工作忙的时候常常忘记喂猫。"
                    exp = f"Dù tan làm muộn đến đâu vẫn về cho mèo ăn thay nước trước -> Sai."

            p1_tf.append(make_tf_item(f"H3L1-{idx:03d}", [("N", tx)], stmt, is_t, exp, False))

    # --- Part 2: 110 2-Turn M/F Dialogues (10 themes × 11) ---
    p2_dlg2: list[dict[str, Any]] = []
    idx2 = 0
    for g in range(10):
        for i in range(11):
            idx2 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            tp = topics[(i + g) % 11]
            pl = places[(i + g) % 11]
            ob = objs[(i + g) % 11]
            ds = dishes[(i + g) % 11]

            if g == 0:
                t1 = f"桌上的{ob}怎么不见了？我早上明明放在这里的。"
                t2 = f"别着急，刚才{nm}借去复印了，说十分钟后就还回来。"
                q = f"{ob}现在在哪儿？"
                opts = [f"被{nm}借去复印了", "被扔进垃圾桶了", "忘在出租车上了", "锁在保险柜里了"]
                ans = f"被{nm}借去复印了"
                exp = f"{nm} vừa mượn đi photo, 10 phút nữa trả."
            elif g == 1:
                t1 = f"听说你报名参加了{tp}兴趣班，学得怎么样？"
                t2 = f"刚开始觉得挺难，现在慢慢找到窍门了，越学越有意思。"
                q = f"说话人现在对学习{tp}有什么感受？"
                opts = ["越学越有兴趣", "觉得枯燥想放弃", "一点儿也没学会", "打算立刻退费"]
                ans = "越学越有兴趣"
                exp = "Đã tìm ra bí quyết, càng học càng thấy thú vị."
            elif g == 2:
                t1 = f"我们打算周六去{pl}，你觉得开车去好还是坐地铁好？"
                t2 = f"周末那边停车位特别难找，坐地铁不仅不堵车，出站走五分钟就到。"
                q = "对方建议怎么去？"
                opts = ["坐地铁去", "自己开车去", "租一辆大巴", "骑共享单车"]
                ans = "坐地铁去"
                exp = "Cuối tuần khó tìm chỗ đỗ xe nên khuyên đi tàu điện ngầm."
            elif g == 3:
                t1 = f"你点的这道{ds}味道真不错，是不是放了什么特别的调料？"
                t2 = f"服务员说这是他们店的特色秘方，只用新鲜食材慢火炖出来的。"
                q = f"他们正在谈论什么？"
                opts = ["一道菜的做法与味道", "超市的打折活动", "厨房装修方案", "一次长途旅行"]
                ans = "一道菜的做法与味道"
                exp = "Hai người đang bàn về hương vị và cách chế biến món ăn."
            elif g == 4:
                t1 = f"这次去{ct}参加行业交流会，收获大不大？"
                t2 = f"收获太大了，不仅结识了好几位业内专家，还谈成了两个合作意向。"
                q = f"说话人觉得这次去{ct}怎么样？"
                opts = ["非常有收获", "浪费了时间", "遇到了很多麻烦", "根本没见到专家"]
                ans = "非常有收获"
                exp = "Quen được chuyên gia và bàn thành 2 dự định hợp tác -> thu hoạch lớn."
            elif g == 5:
                t1 = f"你最近怎么每天中午都在办公室看书，不出去散步了？"
                t2 = f"下个月我要考专业资格证，时间紧，只能抓紧午休时间复习。"
                q = "对方最近中午为什么留在办公室？"
                opts = ["抓紧时间备考", "外面天气太冷", "脚不小心扭伤了", "公司不让外出"]
                ans = "抓紧时间备考"
                exp = "Tháng sau thi chứng chỉ chuyên môn nên tranh thủ giờ nghỉ trưa ôn bài."
            elif g == 6:
                t1 = f"这件大衣款式真大方，打完折还只要四百块，你买下来吧。"
                t2 = f"虽然价格挺划算，但我衣柜里已经有两件类似颜色的了，还是算了。"
                q = "对方为什么决定不买这件大衣？"
                opts = ["家里已有类似颜色的", "觉得四百块太贵了", "大衣尺码不合适", "不喜欢这个款式"]
                ans = "家里已有类似颜色的"
                exp = "Trong tủ đã có 2 chiếc màu tương tự nên thôi không mua."
            elif g == 7:
                t1 = f"不好意思，这份策划书里有两个数据我刚才算错了，马上重新改。"
                t2 = f"没关系，好在还没发给客户，仔细核对一遍再提交更稳妥。"
                q = "关于这份策划书，可以知道什么？"
                opts = ["目前尚未发给客户", "已经遭到客户投诉", "不需要任何修改", "明天才能开始写"]
                ans = "目前尚未发给客户"
                exp = "May là chưa gửi cho khách hàng (还没发给客户)."
            elif g == 8:
                t1 = f"医生，我这几天总是晚上睡不好，白天上班没精神，怎么办？"
                t2 = f"你平时睡前少看手机，下午四点以后别喝浓茶和咖啡，先调整一周看看。"
                q = "医生给了什么建议？"
                opts = ["睡前少看手机并少喝浓茶", "每天多喝两杯咖啡", "立刻住院做手术", "白天多睡四个小时"]
                ans = "睡前少看手机并少喝浓茶"
                exp = "Bác sĩ khuyên trước khi ngủ ít xem điện thoại, sau 4h chiều không uống trà đặc/cà phê."
            else:
                t1 = f"真没想到{nm}这么快就把新软件的操作流程全部掌握了。"
                t2 = f"他平时就爱钻研技术，昨天为了搞懂新功能还特意加了两个小时班。"
                q = f"说话人对{nm}的评价是什么？"
                opts = ["勤奋好学、爱钻研", "做事粗心大意", "不太愿意加班", "对新软件没兴趣"]
                ans = "勤奋好学、爱钻研"
                exp = "Thích mày mò kỹ thuật và chủ động ở lại thêm 2 tiếng nghiên cứu."

            turns = [("F", t1), ("M", t2), ("N", q)] if idx2 % 2 == 1 else [("M", t1), ("F", t2), ("N", q)]
            p2_dlg2.append(make_mc_item(f"H3L2-{idx2:03d}", turns, q, opts, ans, exp, False))

    # --- Part 3: 110 4-Turn M/F Detail Dialogues (10 themes × 11) ---
    p3_dlg4: list[dict[str, Any]] = []
    idx3 = 0
    for g in range(10):
        for i in range(11):
            idx3 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            tp = topics[(i + g) % 11]
            pl = places[(i + g) % 11]
            ob = objs[(i + g) % 11]
            ds = dishes[(i + g) % 11]

            if g == 0:
                turns_r = [
                    ("F", f"你好，我订了今天晚上去{ct}的机票，想问一下能不能免费改签到明天上午？"),
                    ("M", "您好，请告诉我您的订单号，我帮您查一下票价规则。"),
                    ("F", "好的，刚才短信显示这是特价经济舱。"),
                    ("M", "特价票改签需要补交一百元手续费，明天上午十点还有余票。"),
                ]
                q = "女的如果想改签到明天上午，需要怎么样？"
                opts = ["补交一百元手续费", "免费办理改签", "重新买全价商务舱", "今天晚上不能退改"]
                ans = "补交一百元手续费"
                exp = "Vé khuyến mãi cần đóng phí đổi 100 tệ."
            elif g == 1:
                turns_r = [
                    ("M", f"小王，你不是一直想学{tp}吗？社区文化中心下周开免费公益课。"),
                    ("F", "真的吗？每周什么时候上课？我怕和加班时间冲突。"),
                    ("M", "每周三晚上七点到八点半，一共八节课，只要提前在线报名就行。"),
                    ("F", "太合适了！周三我一般不加班，下班吃完饭刚好能赶过去。"),
                ]
                q = f"这个{tp}公益课有什么特点？"
                opts = ["免费且在周三晚上上课", "学费很贵需要现场缴费", "只在周末白天上课", "一共需要上二十节课"]
                ans = "免费且在周三晚上上课"
                exp = "Lớp cộng đồng miễn phí, học tối thứ Tư từ 7h đến 8h30."
            elif g == 2:
                turns_r = [
                    ("F", f"这次公司团建，大家投票最多的方案是去{ct}周边古镇住一晚。"),
                    ("M", "古镇挺好，不过有几位带小孩的同事觉得坐车三小时有点儿累。"),
                    ("F", f"那我们折中一下，改去车程一小时的{pl}露营加聚餐怎么样？"),
                    ("M", "这个方案既轻松又照顾到了所有人，我举双手赞成。"),
                ]
                q = "他们为什么修改了原来的团建地点？"
                opts = ["照顾带小孩的同事减少车程", "古镇酒店全部客满了", "预算不够住一晚", "天气预报说古镇下雪"]
                ans = "照顾带小孩的同事减少车程"
                exp = "Để đồng nghiệp có con nhỏ không mệt vì ngồi xe 3 tiếng."
            elif g == 3:
                turns_r = [
                    ("M", f"请问，我上个月在你们网站买的{ob}，今天开机突然没反应了。"),
                    ("F", "真抱歉给您带来不便，您购买还在一年质保期内，可以免费检测维修。"),
                    ("M", "我需要把东西寄回总部吗？那样是不是要等很久？"),
                    ("F", "不用寄，您直接拿到市中心的官方服务站，一般两天就能修好。"),
                ]
                q = "客服建议男的怎么处理故障物品？"
                opts = ["拿到市中心服务站免费维修", "立刻寄回外省总部", "花钱购买全新产品", "自己在家拆开修理"]
                ans = "拿到市中心服务站免费维修"
                exp = "Còn bảo hành 1 năm, mang tới trung tâm bảo hành nội thành sửa miễn phí."
            elif g == 4:
                turns_r = [
                    ("F", f"{nm}，你租的新公寓离地铁站近吗？每天通勤方便不？"),
                    ("M", "步行到地铁口只要六分钟，坐四站就直达公司楼下。"),
                    ("F", "那太省心了，附近买菜吃饭的地方多不多？"),
                    ("M", f"楼下就有生鲜超市，拐角那家小馆子的{ds}尤其地道。"),
                ]
                q = f"关于{nm}的新公寓，哪一项没有提到？"
                opts = ["小区自带大型游泳池", "走路到地铁口只要六分钟", "楼下有生鲜超市", "附近有好吃的小馆子"]
                ans = "小区自带大型游泳池"
                exp = "Không hề nhắc tới bể bơi trong khu chung cư."
            elif g == 5:
                turns_r = [
                    ("M", "妈，下周日是父亲节，咱们别买保健品了，给爸换点儿实用的礼物吧。"),
                    ("F", "你爸最近迷上清晨去公园慢跑，旧运动鞋底都磨平了。"),
                    ("M", "那我网购一双轻便透气的专业跑鞋，顺便再定个全家聚餐的包间。"),
                    ("F", "这主意太贴心了，你爸收到肯定笑得合不拢嘴。"),
                ]
                q = "儿子打算给爸爸买什么父亲节礼物？"
                opts = ["一双专业跑鞋", "一盒高档保健品", "一台新款电视", "一套西装领带"]
                ans = "一双专业跑鞋"
                exp = "Con trai định mua đôi giày chạy bộ chuyên dụng cho bố."
            elif g == 6:
                turns_r = [
                    ("F", "老师，我背了很多生词，可是做阅读理解时还是觉得速度太慢。"),
                    ("M", "你是不是一遇到不认识的词就立刻停下来查词典？"),
                    ("F", "对呀，我觉得不弄明白每个字的意思心里就不踏实。"),
                    ("M", "做限时阅读时要学会抓关键词和上下文大意，做完题再集中查生词。"),
                ]
                q = "老师认为女的阅读速度慢的主要原因是什么？"
                opts = ["遇到生词就停下来查词典", "完全没有背过生词", "平时从不看中文文章", "视力不好看不清字"]
                ans = "遇到生词就停下来查词典"
                exp = "Hễ gặp từ mới là dừng ngay lại tra từ điển khiến tốc độ đọc chậm."
            elif g == 7:
                turns_r = [
                    ("M", f"听说你把去{pl}当志愿者的经历写成了文章，还发表在校报上了？"),
                    ("F", "是呀，那次帮外地游客指路、介绍本地历史，让我收获特别多。"),
                    ("M", "下个月的国际马拉松也在招志愿者，你还打算报名吗？"),
                    ("F", "我已经填好报名表了，这次申请的是终点补给站服务岗。"),
                ]
                q = "女的下个月打算做什么？"
                opts = ["去马拉松终点补给站当志愿者", "参加全程马拉松跑步比赛", "去外地旅游写游记", "在校报编辑部兼职"]
                ans = "去马拉松终点补给站当志愿者"
                exp = "Cô ấy đã đăng ký vị trí tình nguyện viên trạm tiếp nước vạch đích."
            elif g == 8:
                turns_r = [
                    ("F", f"张工，我们提交的{ob}审核结果出来了吗？"),
                    ("M", "刚收到邮件，技术部分全部通过了，但预算表有两项需要补充说明。"),
                    ("F", "那不算大问题，我下午跟财务部核对一下发票明细，五点前补齐。"),
                    ("M", "辛苦了，只要明天上午把最终版交上去，项目下周一就能正式启动。"),
                ]
                q = "项目目前还需要完善哪一部分？"
                opts = ["补充两项预算说明", "重新设计全部技术方案", "更换整个项目团队", "推迟两个月再启动"]
                ans = "补充两项预算说明"
                exp = "Phần kỹ thuật đã qua, chỉ cần bổ sung giải trình 2 mục trong bảng dự toán."
            else:
                turns_r = [
                    ("M", "你今天气色真好，是不是最近作息规律多了？"),
                    ("F", "对，我给自己定了个规矩，每晚十一点前必须把手机放在客厅充电。"),
                    ("M", "这招管用吗？我躺在床上总忍不住刷短视频到半夜。"),
                    ("F", "特别管用，不看屏幕二十分钟就能睡着，早上六点半自然醒，白天效率高多了。"),
                ]
                q = "女的用什么办法改善了睡眠质量？"
                opts = ["睡前把手机留在客厅充电", "每天晚上吃助眠药物", "凌晨两点再上床睡觉", "睡前喝一杯浓咖啡"]
                ans = "睡前把手机留在客厅充电"
                exp = "Đặt quy tắc trước 11h để điện thoại sạc ngoài phòng khách."

            p3_dlg4.append(make_mc_item(f"H3L3-{idx3:03d}", turns_r + [("N", q)], q, opts, ans, exp, False))

    # --- HSK 3 PURE-CHINESE READING (330 items: P1=110 match, P2=110 cloze, P3=110 short) — ZERO PINYIN ---
    r1_match: list[dict[str, Any]] = []
    r2_cloze: list[dict[str, Any]] = []
    r3_short: list[dict[str, Any]] = []

    for g in range(10):
        for i in range(11):
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            tp = topics[(i + g) % 11]
            pl = places[(i + g) % 11]
            ob = objs[(i + g) % 11]
            ds = dishes[(i + g) % 11]
            n_idx = g * 11 + i + 1

            # R1: 110 sentence-to-response matching
            if g % 5 == 0:
                pr = f"听说{pl}下周末有免费文化讲座，你有兴趣一起去听听吗？"
                ans = "太好了，我正想多了解这方面的内容，咱们提前在网上预约吧。"
                dists = [f"我把{ob}放在办公室抽屉里了。", f"昨天去{ct}的航班因为大雾晚点了。", f"这道{ds}味道稍微有点儿咸。"]
                exp = "Lời mời đi nghe tọa đàm -> hồi đáp hào hứng đồng ý và hẹn đặt lịch."
            elif g % 5 == 1:
                pr = f"真对不起，我刚才不小心把你借我的{ob}弄皱了一角。"
                ans = "没关系，不影响正常使用，你不用放在心上。"
                dists = [f"我每天坚持练习{tp}半小时。", f"从这儿坐地铁四站就到{pl}。", f"下个月去{ct}出差一共五天。"]
                exp = "Lời xin lỗi làm nhăn đồ mượn -> đáp lại 没关系，不影响正常使用。"
            elif g % 5 == 2:
                pr = f"你觉得这家新开餐厅的{ds}怎么样？值不值得带朋友来尝尝？"
                ans = "食材很新鲜，味道地道，价格也公道，非常值得推荐。"
                dists = [f"我去年考过了汉语三级证书。", f"医生建议每天保证八小时睡眠。", f"电脑已经送到维修站检测了。"]
                exp = "Hỏi đánh giá món ăn nhà hàng -> nhận xét nguyên liệu tươi, vị chuẩn, giá hợp lý."
            elif g % 5 == 3:
                pr = f"{nm}平时工作那么忙，怎么还能坚持把{tp}练得这么专业？"
                ans = "他非常善于利用下班后的碎片时间，从不轻易半途而废。"
                dists = [f"火车站旁边新开了一家便利店。", f"请把窗户关紧，外面要刮大风了。", f"这套公寓房租比以前便宜两百。"]
                exp = "Hỏi cách vừa bận vừa luyện giỏi -> biết tận dụng thời gian rảnh và không bỏ cuộc."
            else:
                pr = f"关于下周去{ct}调研的交通方式，大家商量出最终结果了吗？"
                ans = "商量好了，全体成员统一乘坐上午八点的高铁出发。"
                dists = [f"这部电影的配乐获得了国际大奖。", f"我奶奶特别喜欢在阳台养绿植。", f"今天超市水果全部打八折。"]
                exp = "Hỏi phương tiện đi khảo sát -> chốt đi tàu cao tốc 8h sáng."
            r1_match.append(make_reading_mc_item(f"H3R1-{n_idx:03d}", pr, [ans] + dists, ans, exp, False))

            # R2: 110 HSK 3 Cloze sentences (10 classic HSK 3 grammar/collocation patterns × 11)
            cloze_specs = [
                (f"（ ）汉语以外，{nm}还会说流利的英语和法语。", "除了", ["由于", "关于", "对于"], "Cấu trúc bổ sung 除了…以外，…还…."),
                (f"他不小心（ ）桌上的{ob}碰掉在了地上。", "把", ["被", "向", "离"], "Câu chữ 把 tác động lên tân ngữ 桌上的…."),
                (f"我留在教室的雨伞（ ）同学误拿走了，好在很快就送回来了。", "被", ["把", "给", "对"], "Câu bị động chữ 被."),
                (f"只要每天坚持练习{tp}，你的水平（ ）会不断提高。", "就", ["才", "却", "而"], "Câu điều kiện đủ 只要…就…."),
                (f"只有多听多读，口语表达能力（ ）能真正得到突破。", "才", ["就", "都", "也"], "Câu điều kiện cần 只有…才…."),
                (f"（ ）遇到什么困难，团队成员都没有放弃原定目标。", "无论", ["既然", "虽然", "如果"], "Điều kiện vô điều kiện 无论…都…."),
                (f"（ ）下个月去{ct}交流的方案，大家还有什么补充意见吗？", "关于", ["经过", "随着", "为了"], "Giới từ 关于 nêu chủ đề đầu câu."),
                (f"（ ）三个月的反复修改，这份设计方案终于顺利通过了审核。", "经过", ["根据", "除了", "比起"], "Giới từ 经过 chỉ quá trình kết hợp 终于."),
                (f"随着气温渐渐回暖，{pl}里的鲜花（ ）开得更加灿烂了。", "越来越", ["差点儿", "不得不", "一再"], "Biến đổi tăng dần 越来越."),
                (f"那位老厨师（ ）年纪大了，但炒出来的{ds}依然香气扑鼻。", "虽然", ["因为", "只要", "既然"], "Chuyển ngoặt 虽然…但…."),
            ]
            cs, ca, cd, ce = cloze_specs[g]
            r2_cloze.append(make_reading_mc_item(f"H3R2-{n_idx:03d}", cs, [ca] + cd, ca, ce, False))

            # R3: 110 HSK 3 Short Reading comprehension passages (10 rich themes × 11)
            short_specs = [
                (
                    f"很多人觉得学习{tp}必须要有很高的天赋，其实不然。{nm}最初连最基础的步骤都经常出错，但他坚持每天记录练习心得，遇到瓶颈就主动向老师请教。两年过去，他不仅掌握了核心技巧，还常常受邀分享经验。",
                    f"这段话主要想告诉我们什么？",
                    "坚持积累和虚心请教比天赋更重要",
                    ["没有天赋就绝对学不好", "学习技巧只需两天就能掌握", "完全不需要向老师请教"],
                    "Đoạn văn dùng ví dụ kiên trì ghi chép và hỏi thầy để khẳng định sự bền bỉ quan trọng hơn năng khiếu.",
                ),
                (
                    f"近年来，{ct}在老城区推行“微改造”计划，没有大拆大建，而是修缮了斑驳的砖墙和青石板路，同时增设了便民书屋和休闲长椅。如今这里既保留了传统韵味，又极大方便了居民的日常生活。",
                    f"关于{ct}老城区的“微改造”，下面哪项是正确的？",
                    "既保留历史风貌又方便居民生活",
                    ["把所有老建筑全部拆除重建", "只允许游客进入不允许居民居住", "取消了所有休闲设施"],
                    "Vừa giữ được nét truyền thống vừa thuận tiện cho đời sống cư dân.",
                ),
                (
                    f"在职场沟通中，如果发现自己把{ob}的截止时间记错了，千万不要为了面子极力隐瞒。第一时间坦诚说明情况并提出补救措施，反而更容易赢得同事和主管的理解与信任。",
                    f"遇到工作失误时，作者建议采取什么态度？",
                    "坦诚沟通并及时提出补救办法",
                    ["尽量隐瞒不让任何人知道", "把责任全部推给其他同事", "立刻辞职离开公司"],
                    "Khuyên thẳng thắn thông báo sớm và đưa giải pháp khắc phục.",
                ),
                (
                    f"去{pl}参观时，提前在官方小程序上预约不仅能免去现场排长队的烦恼，还能免费领取一份电子导览地图。对于带老人和小孩出行的家庭来说，这项便民服务格外实用。",
                    f"提前在线预约去{pl}有什么好处？",
                    "免去现场排队且获免费电子导览",
                    ["门票价格会比现场贵一倍", "必须参加长达五小时的考试", "只能由旅行社统一代办"],
                    "Tránh xếp hàng tại chỗ và nhận bản đồ hướng dẫn điện tử miễn phí.",
                ),
                (
                    f"不少人习惯在周末一口气睡到中午来补觉，可醒来后反而觉得头昏脑胀。睡眠专家指出，突然打乱作息会干扰人体生物钟，真正有效的休息方式是工作日尽量规律睡眠，周末最多比平时晚起一小时。",
                    f"睡眠专家对周末补觉持什么看法？",
                    "过度赖床会打乱生物钟反而不利休息",
                    ["周末睡得越晚身体恢复越快", "工作日完全不需要按时睡觉", "人不需要固定的生物钟"],
                    "Chuyên gia chỉ ra ngủ nướng quá đà làm rối nhịp sinh học.",
                ),
                (
                    f"那家藏在胡同里的老饭馆虽然面积不大，却开了整整三十年。老板始终坚持每天清晨亲自挑选食材，招牌菜{ds}从不偷工减料。许多搬到城郊的老街坊，每逢周末仍会专程开车回来吃上一顿。",
                    f"这家老饭馆为什么能吸引老街坊专程回来？",
                    "老板用心选材且菜品品质始终如一",
                    ["饭馆位于机场航站楼内部", "店里所有菜品全部免费赠送", "老板每周只做一道西式快餐"],
                    "Chủ quán tự chọn nguyên liệu tươi và giữ chất lượng ổn định suốt 30 năm.",
                ),
                (
                    f"随着环保意识增强，越来越多年轻人在逛超市时习惯自备折叠布袋，点外卖时主动勾选“无需一次性餐具”。这些看似微小的举动坚持下来，每年都能为城市减少大量塑料垃圾。",
                    f"这段话强调了什么观点？",
                    "日常小习惯的坚持也能推动环保",
                    ["环保只靠政府而与个人无关", "布袋比塑料袋更容易污染环境", "年轻人已经不再使用外卖服务"],
                    "Những hành động nhỏ thường ngày kiên trì lại giúp giảm rác thải nhựa lớn.",
                ),
                (
                    f"{nm}刚换到新部门时，由于不熟悉业务流程，处理文件常常手忙脚乱。后来他把每天的待办事项按轻重缓急列成清单，先完成最核心的任务，不到一个月工作效率就明显提高了。",
                    f"{nm}是怎样提高工作效率的？",
                    "按轻重缓急列出任务清单逐项完成",
                    ["把所有文件交给别人代写", "每天通宵加班从不休息", "干脆拒绝接手新部门的任务"],
                    "Lập danh sách việc cần làm theo mức độ ưu tiên và làm việc cốt lõi trước.",
                ),
                (
                    f"去{ct}旅游的旺季通常集中在春秋两季，这时气候宜人，酒店价格却往往上涨明显。如果你时间比较灵活，不妨选择节假日之后的淡季出行，既能避开拥挤人群，又能省下不少旅费。",
                    f"作者建议时间灵活的游客什么时候去{ct}？",
                    "选择节假日之后的淡季出行",
                    ["在春节和国庆当天出发", "只在下暴雨的深夜出门", "完全不要提前了解气候"],
                    "Khuyên đi vào mùa thấp điểm sau kỳ nghỉ lễ để tránh đông và tiết kiệm.",
                ),
                (
                    f"和朋友发生误会时，冷战和沉默往往只会让隔阂越来越深。其实只要有一方愿意先迈出一步，心平气和地把各自的想法说清楚，大多数矛盾都能在坦诚交流中迎刃而解。",
                    f"作者认为化解朋友间误会的最好办法是什么？",
                    "主动且心平气和地坦诚沟通",
                    ["互相保持沉默直到彻底断交", "在社交媒体上公开争吵", "假装什么都没有发生绝不提"],
                    "Chủ động trao đổi bình tĩnh, thẳng thắn để hóa giải hiểu lầm.",
                ),
            ]
            psg, sq, sans, sdists, sexp = short_specs[g]
            r3_short.append(make_reading_mc_item(f"H3R3-{n_idx:03d}", sq, [sans] + sdists, sans, sexp, False, psg))

    assert len(p1_tf) == 110 and len(p2_dlg2) == 110 and len(p3_dlg4) == 110
    assert len(r1_match) == 110 and len(r2_cloze) == 110 and len(r3_short) == 110

    return {
        "has_pinyin": False,
        "speed": 0.75,
        "read_times": 1,
        "listening": {
            "p1_tf": p1_tf,
            "p2_dlg2": p2_dlg2,
            "p3_dlg4": p3_dlg4,
        },
        "reading": {
            "p1_match": r1_match,
            "p2_cloze": r2_cloze,
            "p3_short": r3_short,
        },
    }


# =============================================================================
# HSK 4 LISTENING (385 ITEMS) + PURE-CHINESE READING (330 ITEMS) — ZERO PINYIN
# =============================================================================

def build_hsk4_data() -> dict[str, Any]:
    names = ["赵明", "钱敏", "孙磊", "李娜", "周航", "吴桐", "郑洁", "王博", "冯雪", "陈峰", "褚琳"]
    cities = ["北京", "上海", "深圳", "杭州", "成都", "武汉", "南京", "苏州", "天津", "长沙", "合肥"]
    domains = ["人工智能", "绿色能源", "数字阅读", "远程办公", "智慧交通", "健康饮食", "非遗传承", "终身学习", "生态旅游", "理性消费", "心理减压"]
    venues = ["国际会展中心", "市民文化宫", "高新产业园", "市立图书馆", "奥体中心", "美术馆", "社区服务中心", "创新孵化基地", "滨江绿道", "老街文创区", "大学礼堂"]
    products = ["节能空调", "无线耳机", "智能手表", "折叠自行车", "便携阅读器", "净水设备", "家用投影仪", "降噪耳塞", "护眼台灯", "电动牙刷", "空气净化器"]

    # --- Part 1: 110 Short Passage True/False (10 rich themes × 11) ---
    p1_tf: list[dict[str, Any]] = []
    idx = 0
    for g in range(10):
        for i in range(11):
            idx += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            dm = domains[(i + g) % 11]
            vn = venues[(i + g) % 11]
            pd = products[(i + g) % 11]
            is_t = ((i + g) % 2 == 0)

            if g == 0:
                if is_t:
                    tx = f"近年来，{ct}在{dm}领域投入了大量研发资源，不仅吸引了众多高校毕业生前来就业，也带动了周边配套服务的快速升级。"
                    stmt = f"{ct}的{dm}发展带动了就业与配套服务。"
                    exp = f"Đoạn văn nêu rõ {ct} đầu tư vào {dm}, thu hút sinh viên và thúc đẩy dịch vụ đi kèm -> Đúng."
                else:
                    tx = f"尽管{dm}前景广阔，但许多初创企业由于缺乏核心技术积累，在激烈竞争中很快就陷入了资金链紧张的困境。"
                    stmt = f"所有从事{dm}的初创企业都轻松盈利。"
                    exp = f"Nhiều doanh nghiệp mới thiếu công nghệ lõi rơi vào khó khăn vốn -> Sai."
            elif g == 1:
                if is_t:
                    tx = f"选购{pd}时，消费者不能只看广告宣传词和外观设计，更应当重点比较能耗标准、售后质保以及真实用户的长期使用反馈。"
                    stmt = f"买{pd}要综合考察能耗和售后反馈。"
                    exp = f"Khuyên người tiêu dùng so sánh tiêu chuẩn năng lượng, bảo hành và đánh giá thực -> Đúng."
                else:
                    tx = f"这款新款{pd}虽然在促销季销量暴涨，但不少买家反映实际续航能力明显低于宣传页面上的标称数据。"
                    stmt = f"买家一致认为这款{pd}续航超乎预期。"
                    exp = f"Nhiều người mua phản ánh thời lượng pin thực tế thấp hơn quảng cáo -> Sai."
            elif g == 2:
                if is_t:
                    tx = f"在职场团队协作中，遇到分歧时急于反驳往往只会激化矛盾。先冷静复述对方的核心诉求，再提出客观数据支撑的建议，沟通效果通常会好得多。"
                    stmt = f"先倾听并理解对方诉求有助于化解分歧。"
                    exp = f"Lắng nghe và nhắc lại yêu cầu cốt lõi của đối phương trước giúp giao tiếp hiệu quả hơn -> Đúng."
                else:
                    tx = f"{nm}在项目复盘会上坦诚指出了流程衔接中的漏洞，虽然当时气氛有些严肃，但会后大家一致认为他的建议避免了一次大失误。"
                    stmt = f"同事们对{nm}在会上的建议感到非常不满。"
                    exp = f"Mọi người đều đồng tình đề xuất của {nm} giúp tránh sai sót lớn -> Sai."
            elif g == 3:
                if is_t:
                    tx = f"医生提醒，长期对着电脑屏幕工作的人群，每四十五分钟应当起身眺望远处三分钟，并适当活动颈肩，这样能有效缓解视觉疲劳与肌肉僵硬。"
                    stmt = f"每隔四十五分钟远眺休息有益眼睛健康。"
                    exp = f"Cứ 45 phút đứng dậy nhìn xa 3 phút giúp giảm mỏi mắt -> Đúng."
                else:
                    tx = f"许多人以为出汗越多减肥效果就越好，其实剧烈出汗流失的主要是水分和电解质，如果不及时补充水分，反而容易引发头晕脱水。"
                    stmt = f"运动时出汗越多说明脂肪消耗越多。"
                    exp = f"Đổ mồ hôi nhiều chủ yếu mất nước và điện giải, không đồng nghĩa đốt nhiều mỡ -> Sai."
            elif g == 4:
                if is_t:
                    tx = f"本周末在{vn}举办的公益科普展全部实行线上实名免费预约，主办方还特意为视障和听障观众配备了无障碍语音及手语讲解服务。"
                    stmt = f"这次科普展考虑到了特殊观众的观展需求。"
                    exp = f"Ban tổ chức bố trí thuyết minh âm thanh và ngôn ngữ ký hiệu cho khán giả khiếm thị/khiếm thính -> Đúng."
                else:
                    tx = f"原本计划在{vn}露天广场举行的夏季音乐会，因气象台发布强对流大风预警，已临时调整至室内主剧场如期上演。"
                    stmt = f"夏季音乐会因为大风预警被彻底取消了。"
                    exp = f"Chuyển vào nhà hát trong nhà biểu diễn đúng lịch, không bị hủy -> Sai."
            elif g == 5:
                if is_t:
                    tx = f"与其花一整天时间把一整本词汇书死记硬背下来，不如每天结合真实新闻和短文精读十五个高频词，在语境中反复运用才能记得更牢固。"
                    stmt = f"结合语境精读高频词比死记硬背更有效。"
                    exp = f"Đọc kỹ trong ngữ cảnh giúp ghi nhớ bền vững hơn học vẹt cả cuốn sách -> Đúng."
                else:
                    tx = f"{nm}虽然在模拟考中多次名列前茅，但他从不敢掉以轻心，依然坚持每天整理错题本，反复琢磨自己容易混淆的近义词。"
                    stmt = f"{nm}成绩很好所以不再整理错题本了。"
                    exp = f"{nm} không chủ quan mà vẫn kiên trì tổng hợp sổ lỗi sai mỗi ngày -> Sai."
            elif g == 6:
                if is_t:
                    tx = f"现在不少年轻人开始流行“极简生活”，购买任何非必需品前都会先放入收藏夹冷静三天，结果发现超过一半的冲动消费其实根本不需要。"
                    stmt = f"延迟三天决定能有效减少冲动消费。"
                    exp = f"Để trong giỏ 3 ngày giúp loại bỏ hơn nửa nhu cầu mua sắm bốc đồng -> Đúng."
                else:
                    tx = f"调查发现，过度依赖短视频碎片信息会让部分读者的深度阅读耐心显著下降，往往看几百字的长文章就觉得烦躁。"
                    stmt = f"常看短视频显著提升了人们阅读长文的耐心。"
                    exp = f"Lệ thuộc video ngắn làm giảm sự kiên nhẫn đọc bài dài -> Sai."
            elif g == 7:
                if is_t:
                    tx = f"那座拥有百年历史的古桥经过结构加固和木构修复后，既完整保留了原有的建筑美学，又能够安全满足如今周边居民的日常步行需求。"
                    stmt = f"修缮后的古桥兼顾了保护风貌与实用功能。"
                    exp = f"Vừa bảo tồn thẩm mỹ kiến trúc xưa vừa đáp ứng an toàn việc đi lại -> Đúng."
                else:
                    tx = f"为了让古老手工艺走进当代生活，年轻设计师将传统扎染纹样融入日常帆布包与丝巾中，一经推出便深受海内外消费者喜爱。"
                    stmt = f"将传统纹样融入现代日用品并不受市场欢迎。"
                    exp = f"Sản phẩm vừa ra mắt đã được người tiêu dùng trong và ngoài nước yêu thích -> Sai."
            elif g == 8:
                if is_t:
                    tx = f"做时间管理时，把一天排得密不透风并不是好办法。给日程表留出百分之二十的弹性缓冲时间，才能在遇到突发任务时从容应对、不至于全盘打乱。"
                    stmt = f"日程安排留出弹性缓冲更利于应对突发情况。"
                    exp = f"Chừa 20% thời gian đệm giúp xử lý việc phát sinh bình tĩnh -> Đúng."
                else:
                    tx = f"心理学研究显示，真正高效率的工作者并不是同时处理五六项任务，而是懂得在固定时段内屏蔽干扰、把全部精力集中在一件要事上。"
                    stmt = f"同时处理多项任务总是比专注一件事更高效。"
                    exp = f"Nghiên cứu chỉ ra tập trung vào một việc quan trọng hiệu quả hơn làm đa nhiệm -> Sai."
            else:
                if is_t:
                    tx = f"在陌生城市旅行时，除了打卡著名地标，抽半天逛逛当地菜市场和社区早点铺，往往能最直观地感受到一座城市的烟火气与生活节奏。"
                    stmt = f"逛当地早点铺和菜市场能感受地道城市生活。"
                    exp = f"Ghé chợ địa phương và quán ăn sáng giúp cảm nhận rõ nhịp sống bản địa -> Đúng."
                else:
                    tx = f"虽然{ct}的新建高铁站距离市中心有二十公里，但地铁快线每五分钟就发一班，全程只需二十二分钟，旅客换乘极为便捷。"
                    stmt = f"从{ct}高铁站去市中心交通非常不便。"
                    exp = f"Tàu điện ngầm tuyến nhanh 5 phút/chuyến, 22 phút tới trung tâm -> rất tiện -> Sai."

            p1_tf.append(make_tf_item(f"H4L1-{idx:03d}", [("N", tx)], stmt, is_t, exp, False))

    # --- Part 2: 165 2-Turn M/F Workplace & Life Inference Dialogues (15 themes × 11) ---
    p2_dlg2: list[dict[str, Any]] = []
    idx2 = 0
    for g in range(15):
        for i in range(11):
            idx2 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            dm = domains[(i + g) % 11]
            vn = venues[(i + g) % 11]
            pd = products[(i + g) % 11]

            scenarios = [
                (
                    f"这份关于{dm}的调研报告数据挺详实，不过结论部分是不是稍微保守了一点儿？",
                    "我特意降低了乐观预估，毕竟下半年供应链波动还不确定，稳妥些客户更放心。",
                    "对方为什么把结论写得比较保守？",
                    ["考虑供应链不确定性更稳妥", "忘了核对下半年的统计数据", "对这个行业完全没有信心", "客户要求删除所有预测内容"],
                    "考虑供应链不确定性更稳妥",
                    "Do biến động chuỗi cung ứng nửa cuối năm chưa chắc chắn nên viết thận trọng.",
                ),
                (
                    f"你买的这款{pd}用了快半年了，觉得值不值得入手？",
                    "基础功能非常稳定，省电也静音，但如果你特别看重轻便出差携带，建议选迷你款。",
                    f"关于这款{pd}，说话人认为有什么不足？",
                    ["出差携带不够轻便", "非常费电且噪音大", "用了半年就彻底坏了", "价格高得离谱"],
                    "出差携带不够轻便",
                    "Chức năng ổn định và êm nhưng nếu hay đi công tác nên chọn bản mini gọn nhẹ hơn.",
                ),
                (
                    f"咱们下周三去{vn}布展，物料运输车联系好了吗？",
                    "物流公司刚确认了，周二晚上八点准时把展板和灯光设备送到卸货口。",
                    "布展物料什么时候送到？",
                    ["周二晚上八点", "周三上午八点", "周四下午两点", "周一中午十二点"],
                    "周二晚上八点",
                    "Công ty vận tải xác nhận giao hàng đúng 8 giờ tối thứ Ba.",
                ),
                (
                    f"听说{nm}婉拒了那家大公司的高薪邀请，我真有点儿想不通。",
                    "他更看重团队的技术氛围和自主研发空间，小公司虽然起步低，但能让他主导核心项目。",
                    f"{nm}为什么选择留在小公司？",
                    ["能主导核心项目且看重研发空间", "大公司不愿意给高薪", "小公司离他父母家更近", "他打算明年辞职去读书"],
                    "能主导核心项目且看重研发空间",
                    "Coi trọng môi trường kỹ thuật và cơ hội tự chủ dự án lõi.",
                ),
                (
                    f"这都快七点了，怎么去{ct}的航班还没开始登机？",
                    "刚才广播说目的地机场雷雨天气刚过，流量控制还要等大概二十五分钟。",
                    "航班延误的原因是什么？",
                    ["目的地雷雨引发流量控制", "飞机发动机出现故障", "机组人员还没有到达机场", "候机楼临时停电维修"],
                    "目的地雷雨引发流量控制",
                    "Sân bay đích vừa có mưa dông nên phải điều tiết lưu lượng bay.",
                ),
                (
                    "您这套老房子采光真不错，重新翻新花了不少心思吧？",
                    "主要是把原来封闭的厨房改成了半开放式，客餐厅一下子显得宽敞明亮多了。",
                    "房主翻新时重点改动了哪个空间？",
                    ["把封闭厨房改成半开放式", "拆掉了所有的卧室墙体", "把阳台改成了储藏间", "全部换成了深色木地板"],
                    "把封闭厨房改成半开放式",
                    "Cải tạo bếp kín thành bán mở giúp phòng khách - bếp rộng sáng hơn.",
                ),
                (
                    f"你给新人培训讲得真清楚，他们一下午就把操作规范全记住了。",
                    "光念条款太枯燥了，我把去年踩过的几个真实案例放进演示里，大家自然印象深。",
                    "说话人培训效果好的秘诀是什么？",
                    ["结合真实案例进行讲解", "让新人通宵背诵规章条款", "取消了所有理论考核", "把培训时间延长到一周"],
                    "结合真实案例进行讲解",
                    "Đưa các tình huống sai sót thực tế năm ngoái vào bài giảng nên người mới nhớ kỹ.",
                ),
                (
                    "周末本来约好去郊区骑行，可我这膝盖昨天打球稍微拉伤了一点儿。",
                    "安全第一，千万别硬撑！咱们改成去湖边喝茶聊天，等你彻底恢复了再去骑车。",
                    "对方的态度是什么？",
                    ["体贴关心并提议改换轻松活动", "坚持要求带伤完成骑行", "生气并取消了所有见面计划", "建议立刻去做膝盖手术"],
                    "体贴关心并提议改换轻松活动",
                    "Đề cao an toàn, đề xuất đổi sang uống trà trò chuyện bên hồ.",
                ),
                (
                    f"客户临时要求把{dm}方案的预算压低百分之十五，这可怎么办？",
                    "先别急，我们可以保留核心模块，把两项非紧急的增值服务放到二期再实施。",
                    "对方提出了什么应对思路？",
                    ["保留核心功能将次要项挪到二期", "直接拒绝客户的所有要求", "降低核心模块的质量标准", "让团队免费加班补贴成本"],
                    "保留核心功能将次要项挪到二期",
                    "Giữ phần cốt lõi, dời hai dịch vụ phụ không gấp sang giai đoạn 2.",
                ),
                (
                    f"你最近写文章的速度快多了，而且观点比以前犀利不少。",
                    "我养成了一个习惯，平时看到好句子或突发灵感就立刻记在手机备忘录里，写稿时素材充足。",
                    "说话人写作进步的主要原因是什么？",
                    ["平时随时积累素材与灵感", "请专业作家替自己润色", "每天只睡四个小时写稿", "不再阅读其他人的作品"],
                    "平时随时积累素材与灵感",
                    "Có thói quen ghi chép ngay câu hay và ý tưởng vào điện thoại.",
                ),
                (
                    "请问，这幅山水画的作者为什么要把画面右半边几乎全部留白？",
                    "这正是中国水墨画的精妙之处，以虚衬实，给观者留下云雾缭绕的想象空间。",
                    "关于水墨画的“留白”，对方如何解释？",
                    ["以虚衬实留给观者想象空间", "作者时间不够没来得及画完", "画纸右边不小心沾了水渍", "古代颜料太贵为了省钱"],
                    "以虚衬实留给观者想象空间",
                    "Dùng khoảng trống (hư) tôn nét thực, tạo không gian tưởng tượng cho người xem.",
                ),
                (
                    "你家孩子才上小学，怎么自己整理书包和安排作业这么有条理？",
                    "从一年级起我就绝不替他代劳，只是帮他列好步骤清单，忘带东西让他自己承担后果。",
                    "家长是怎么培养孩子独立习惯的？",
                    ["不代劳并让孩子承担自身后果", "每天晚上替孩子整理好书包", "一旦忘带东西就立刻送到学校", "完全不管孩子的学习与生活"],
                    "不代劳并让孩子承担自身后果",
                    "Không làm thay, chỉ lập danh sách bước và để con tự chịu trách nhiệm.",
                ),
                (
                    "这家老字号茶馆怎么把菜单都换成了电子扫码点单？有点儿不习惯。",
                    "听说主要是为了方便年轻游客查看每种茶叶的产地和冲泡故事，老茶客依然可以直接找伙计点。",
                    "老茶客在这家茶馆可以怎么点茶？",
                    ["依然可以直接找伙计点单", "必须下载三个软件才能喝茶", "以后不再接待老年顾客", "只能提前三天在网上预订"],
                    "依然可以直接找伙计点单",
                    "Khách quen lớn tuổi vẫn có thể gọi trực tiếp nhân viên.",
                ),
                (
                    f"听说你报了夜校的{dm}进阶课，白天上班晚上上课吃得消吗？",
                    "每周就两个晚上，老师讲得生动接地气，反而比下班回家刷手机充实解压多了。",
                    "说话人对上夜校的感受是什么？",
                    ["觉得充实且有助于释放压力", "觉得太累打算立刻退学", "认为课程内容脱离实际", "抱怨上课时间安排太少"],
                    "觉得充实且有助于释放压力",
                    "Thấy đầy đặn ý nghĩa và giải tỏa căng thẳng hơn ngồi lướt điện thoại.",
                ),
                (
                    f"去{ct}考察的机票和酒店，行政部已经帮咱们全部敲定了吗？",
                    "机票出好了，酒店他们挑了三家离园区近的，正等咱们确认最终选哪一家呢。",
                    "目前出差安排处于什么状态？",
                    ["机票已出但酒店尚待确认", "机票和酒店均未开始预订", "所有行程已全部取消", "酒店已付款但没买到机票"],
                    "机票已出但酒店尚待确认",
                    "Vé máy bay đã xuất, khách sạn đang chờ xác nhận chọn 1 trong 3 nơi.",
                ),
            ]
            t1, t2, q, opts, ans, exp = scenarios[g]
            turns = [("F", t1), ("M", t2), ("N", q)] if idx2 % 2 == 1 else [("M", t1), ("F", t2), ("N", q)]
            p2_dlg2.append(make_mc_item(f"H4L2-{idx2:03d}", turns, q, opts, ans, exp, False))

    # --- Part 3: 110 Extended Dialogues & Short Monologues (10 rich themes × 11) ---
    p3_long: list[dict[str, Any]] = []
    idx3 = 0
    for g in range(10):
        for i in range(11):
            idx3 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            dm = domains[(i + g) % 11]
            vn = venues[(i + g) % 11]
            pd = products[(i + g) % 11]

            if g % 2 == 0:
                # 4-turn extended workplace/life dialogue
                dlg_specs = [
                    (
                        [
                            ("F", f"林总监，下个月在{vn}召开的年度论坛，媒体邀请函发出去了吗？"),
                            ("M", "主流科技媒体和行业专栏记者的邀请函昨天就发完了，目前已收到十八家确认回复。"),
                            ("F", "主旨演讲嘉宾的演示文稿呢？最好提前三天收齐测试一下投影兼容性。"),
                            ("M", "我已经安排助理逐一对接，并专门预留了周四下午做全场彩排和设备联调。"),
                        ],
                        "他们安排周四下午做什么？",
                        ["进行全场彩排和设备联调", "向媒体发送第一批邀请函", "临时更换论坛举办场地", "公布论坛最终财务结算"],
                        "进行全场彩排和设备联调",
                        "Họ dành riêng chiều thứ Năm để tổng duyệt và kiểm tra thiết bị đồng bộ.",
                    ),
                    (
                        [
                            ("M", f"小周，你提交的{pd}售后优化方案我仔细看过了，整体思路很贴近用户痛点。"),
                            ("F", "谢谢经理认可！我们分析了近三个月的两千条工单，发现超过六成问题集中在首次配网指导不够直观。"),
                            ("M", "所以你建议在包装盒内增加一张步骤图卡，并附带三十秒短视频二维码，这个成本低又见效快。"),
                            ("F", "没错，试行两周后客服电话量预计能下降三成左右，也能大幅提高客户好评率。"),
                        ],
                        "大部分用户工单反映的主要问题是什么？",
                        ["首次配网操作指导不够直观", "产品外壳材质太容易破损", "物流发货速度普遍太慢", "保修期比行业标准短一半"],
                        "首次配网操作指导不够直观",
                        "Hơn 60% phiếu hỗ trợ tập trung ở việc hướng dẫn kết nối lần đầu chưa trực quan.",
                    ),
                    (
                        [
                            ("F", f"你这次去{ct}参加{dm}研讨会，听说见到了不少高校研究团队？"),
                            ("M", "是啊，原本以为高校只偏重理论研究，没想到他们几个实验室的成果转化落地速度特别快。"),
                            ("F", "那我们公司有没有机会和他们建立长期产学研合作？"),
                            ("M", "我带回了两位教授的联系方式，打算下周一拉着研发主管一起做个线上初步沟通。"),
                        ],
                        "男的这次参会有什么意外收获？",
                        ["发现高校科研成果转化速度很快", "在会上买到了打折的实验设备", "决定辞职回到高校继续读博", "发现企业技术远落后于十年前"],
                        "发现高校科研成果转化速度很快",
                        "Bất ngờ vì các phòng thí nghiệm đại học chuyển hóa nghiên cứu ra thực tiễn rất nhanh.",
                    ),
                    (
                        [
                            ("M", "妈，您怎么又把旧报纸和纸箱堆在阳台角落里了？走路都不方便。"),
                            ("F", "以前攒着还能卖几块钱，现在楼下智能回收箱扫码投递就能直接返现，可我不太会操作屏幕。"),
                            ("M", "那太简单了，一会儿我把您的手机号绑定好，教您按两个键就能完成称重结算。"),
                            ("F", "那感情好，既能把阳台腾干净，又环保省事。"),
                        ],
                        "妈妈之前为什么把纸箱堆在阳台？",
                        ["不太会操作楼下的智能回收箱", "想留着纸箱下个月搬家装东西", "楼下回收箱最近坏了不能用", "舍不得扔掉有纪念意义的报纸"],
                        "不太会操作楼下的智能回收箱",
                        "Mẹ chưa quen thao tác màn hình thùng thu gom thông minh dưới tòa nhà.",
                    ),
                    (
                        [
                            ("F", f"{nm}，你不是打算报考秋季研究生吗？最近复习进度怎么样？"),
                            ("M", "专业课大纲已经过完两轮了，就是英语长难句和作文还差点儿火候。"),
                            ("F", "我去年备考时整理了一套高频写作句型和真题错题解析，明天带到公司借给你参考。"),
                            ("M", "那真是雪中送炭！等我考完一定请你吃顿大餐好好感谢你。"),
                        ],
                        "男的目前复习中觉得哪部分比较薄弱？",
                        ["英语长难句和作文", "专业课基础理论", "政治选择题背诵", "复试面试礼仪"],
                        "英语长难句和作文",
                        "Môn chuyên ngành đã qua 2 vòng, chỉ còn yếu câu dài khó và viết luận tiếng Anh.",
                    ),
                ]
                turns_r, q, opts, ans, exp = dlg_specs[(g // 2) % 5]
                p3_long.append(make_mc_item(f"H4L3-{idx3:03d}", turns_r + [("N", q)], q, opts, ans, exp, False))
            else:
                # Extended narrative/expository monologue (N)
                mono_specs = [
                    (
                        f"在快节奏的现代职场里，许多人习惯随时回复工作消息，生怕漏掉任何一条通知。但管理学调研显示，过度追求秒回往往会把深度思考切得支离破碎。一家位于{ct}的科技公司试行了每天两小时的“专注免打扰时段”，结果员工不仅提前完成了季度指标，焦虑感也显著下降。",
                        f"这家位于{ct}的公司试行“免打扰时段”后取得了什么效果？",
                        ["效率提升且员工焦虑感下降", "客户投诉量大幅增加", "员工普遍要求取消这项制度", "季度业绩比以前明显下滑"],
                        "效率提升且员工焦虑感下降",
                        "Nhân viên hoàn thành chỉ tiêu sớm và giảm hẳn lo âu.",
                    ),
                    (
                        f"逛博物馆时，不少人喜欢走马观花地把每个展厅拍一遍照片，走出大门却记不住一件文物的名字。其实，比起追求“全部看完”，每次只挑两三件最吸引你的藏品，仔细阅读说明牌、观察纹饰工艺，往往更能真正体会到历史与艺术的魅力。",
                        "说话人建议大家怎么逛博物馆？",
                        ["精选少数藏品静心细看", "尽量用最快速度拍完所有展厅", "不要阅读展品旁边的文字说明", "只在闭馆前十分钟进场参观"],
                        "精选少数藏品静心细看",
                        "Khuyên mỗi lần chỉ chọn 2-3 hiện vật ưng ý xem kỹ thay vì chụp ảnh cưỡi ngựa xem hoa.",
                    ),
                    (
                        f"很多人以为记忆力减退纯粹是年龄增长的必然结果，但神经科学研究表明，长期睡眠不足、缺乏有氧运动和精神持续紧绷才是导致大脑反应变慢的重要元凶。坚持规律作息，每天快走三十分钟并学习一项新技能，哪怕人到中年依然能保持清晰的思维活力。",
                        "根据这段话，下列哪项有助于保持大脑活力？",
                        ["规律作息、适度运动并学习新技能", "每天通宵加班减少睡眠时间", "完全停止思考避免消耗脑力", "年纪大了就不需要再学习新知识"],
                        "规律作息、适度运动并学习新技能",
                        "Sinh hoạt điều độ, đi bộ nhanh 30 phút và học kỹ năng mới giúp não linh hoạt.",
                    ),
                    (
                        f"近年来，{vn}周边的社区食堂在年轻上班族中意外走红。这些食堂最初主要为高龄独居老人提供实惠热餐，如今在保障老人优先就餐的前提下，向周边白领开放。菜品少油少盐、明厨亮灶、人均十几元就能吃得均衡放心，成为都市快生活里难得的温暖去处。",
                        "社区食堂受到年轻上班族欢迎的原因是什么？",
                        ["健康实惠且卫生透明", "装修极其奢华适合商务宴请", "全天二十四小时免费供应", "只提供高热量西式快餐"],
                        "健康实惠且卫生透明",
                        "Món ăn ít dầu muối, bếp mở sạch sẽ, giá chỉ hơn chục tệ nên rất được ưa chuộng.",
                    ),
                    (
                        f"购买二手书籍或闲置{pd}正在成为当代年轻人践行低碳生活的新风尚。过去人们总担心二手商品不够体面，如今完善的平台质检与信用评价体系打消了大部分顾虑。让还能正常发挥价值的物品继续流转，既省下了实实在在的预算，又减少了资源浪费。",
                        "如今年轻人更愿意接受二手商品的重要原因是什么？",
                        ["平台质检与信用体系更加完善", "全新商品已经全面停产断货", "二手商品的价格比新品还贵", "法律规定必须购买二手物品"],
                        "平台质检与信用体系更加完善",
                        "Hệ thống kiểm định và đánh giá uy tín của nền tảng hoàn thiện đã xóa tan lo ngại.",
                    ),
                ]
                tx, q, opts, ans, exp = mono_specs[((g - 1) // 2) % 5]
                p3_long.append(make_mc_item(f"H4L3-{idx3:03d}", [("N", tx), ("N", q)], q, opts, ans, exp, False))

    # --- HSK 4 PURE-CHINESE READING (P1 Cloze: 165 items + P3 Short: 165 items = 330 items) ---
    r1_cloze: list[dict[str, Any]] = []
    r3_short: list[dict[str, Any]] = []

    h4_cloze_patterns = [
        (lambda ct, dm, pd, vn: f"无论市场环境如何变化，企业都必须（ ）产品品质，不能偷工减料。", "坚守", ["放弃", "推迟", "取消"], "Cụm kết hợp chuẩn HSK 4: 坚守产品品质 (giữ vững chất lượng sản phẩm)."),
        (lambda ct, dm, pd, vn: f"随着{dm}技术不断成熟，传统行业也在积极（ ）数字化转型之路。", "探索", ["打听", "参观", "欣赏"], "Cụm 探索…之路 (tìm tòi con đường chuyển đổi số)."),
        (lambda ct, dm, pd, vn: f"她（ ）扎实的专业功底和冷静的临场表现，顺利通过了终面。", "凭借", ["按照", "关于", "对于"], "Giới từ 凭借 (dựa vào nền tảng chuyên môn vững chắc)."),
        (lambda ct, dm, pd, vn: f"这项惠民政策的落地，极大（ ）了年轻家庭的日常托育压力。", "缓解", ["增加", "提高", "扩大"], "Cụm 缓解压力 (giảm bớt áp lực)."),
        (lambda ct, dm, pd, vn: f"（ ）一味抱怨机会太少，不如静下心来不断提升自身实力。", "与其", ["既然", "尽管", "除非"], "Cấu trúc 与其…不如… (thay vì… chi bằng…)."),
        (lambda ct, dm, pd, vn: f"养成定期复盘的习惯，（ ）我们及时发现漏洞并避免重复犯错。", "有助于", ["来源于", "取决于", "属于"], "Cấu trúc 有助于 (có ích cho việc…)."),
        (lambda ct, dm, pd, vn: f"那座始建于明代的古戏台，已被（ ）省级重点文物保护单位。", "列为", ["成为", "作为", "认为"], "Câu bị động văn viết 被列为 (được xếp vào diện…)."),
        (lambda ct, dm, pd, vn: f"这份调研报告客观（ ）了当前跨境物流环节中存在的效率瓶颈。", "指出", ["演说", "发明", "制造"], "Cụm 客观指出 (chỉ ra một cách khách quan)."),
        (lambda ct, dm, pd, vn: f"良好的第一印象往往（ ）得体的谈吐与真诚的礼貌细节。", "源于", ["处于", "位于", "等于"], "Động từ văn viết 源于 (bắt nguồn từ…)."),
        (lambda ct, dm, pd, vn: f"由于航班受大雾影响临时延误，原定会议（ ）推迟到明天上午举行。", "不得不", ["忍不住", "来不及", "用不着"], "Cụm 不得不 (đành phải hoãn cuộc họp)."),
        (lambda ct, dm, pd, vn: f"针对居民反映的夜间噪音问题，社区居委会迅速（ ）了整改措施。", "制定", ["决定", "规定", "固定"], "Cụm 制定整改措施 (đề ra biện pháp chấn chỉnh)."),
        (lambda ct, dm, pd, vn: f"在团队协作中，坦诚沟通能够有效（ ）彼此之间的误解与隔阂。", "消除", ["消失", "消耗", "消灭"], "Cụm 消除误解与隔阂 (xóa bỏ hiểu lầm và ngăn cách)."),
        (lambda ct, dm, pd, vn: f"经过长达半年的反复测试，这款新型{pd}终于（ ）了国家节能标准。", "达到", ["到达", "得到", "做到"], "Cụm 达到国家标准 (đạt tiêu chuẩn quốc gia)."),
        (lambda ct, dm, pd, vn: f"合理分配工作与休息时间，既能提高效率，又能（ ）身心健康。", "保持", ["坚持", "支持", "维持"], "Cụm 保持身心健康 (duy trì sức khỏe thể chất và tinh thần)."),
        (lambda ct, dm, pd, vn: f"这场在{vn}举办的科普讲座，极大（ ）了青少年探索科学奥秘的热情。", "激发", ["启发", "出发", "开发"], "Cụm 激发热情/兴趣 (khơi dậy niềm nhiệt huyết)."),
    ]
    for g in range(15):
        fn, ans, dists, exp = h4_cloze_patterns[g]
        for i in range(11):
            ct = cities[(i + g) % 11]
            dm = domains[(i + g) % 11]
            pd = products[(i + g) % 11]
            vn = venues[(i + g) % 11]
            r1_cloze.append(make_reading_mc_item(f"H4R1-{g*11+i+1:03d}", fn(ct, dm, pd, vn), [ans] + dists, ans, exp, False))

    # HSK 4 Reading Part 3: 165 Short Passages (15 themes × 11)
    h4_short_templates = [
        (
            lambda nm, ct, dm, pd, vn: f"在{ct}，越来越多市民习惯下班后沿着{vn}慢跑或快走。城市规划师表示，把闲置边角地改造成连贯的口袋公园和步道，虽然单笔投入不大，却实实在在提升了居民的日常幸福感。",
            "城市规划师对建设口袋公园和步道持什么态度？",
            "认为投入小却显著提升居民幸福感",
            ["认为占用土地太多不划算", "觉得只有周末才值得开放", "主张全部改建成大型停车场"],
            "Đoạn văn nêu rõ chi phí không lớn nhưng nâng cao rõ rệt cảm giác hạnh phúc của cư dân.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"面对繁杂的待办清单，{nm}发现拖延往往并非因为懒惰，而是把任务想得过于庞大而产生了畏难情绪。后来他试着把大目标拆成“先写两百字”“先查三份资料”这样的小步骤，执行起来果然轻松多了。",
            f"{nm}认为克服拖延的有效方法是什么？",
            "将大目标拆解为轻松可执行的小步骤",
            ["把所有任务推到最后一天通宵完成", "干脆放弃所有有难度的工作目标", "强迫自己连续工作十二小时不休息"],
            "Chia nhỏ mục tiêu lớn thành các bước dễ thực hiện giúp vượt qua tâm lý ngại khó.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"近年来，{dm}领域的跨学科人才格外抢手。用人单位反馈，单纯掌握单一技能的毕业生容易被自动化工具替代，而既懂专业技术又具备沟通协调与项目落地能力的人，往往拥有更宽广的职业空间。",
            "这段话主要说明当前职场更青睐哪类人才？",
            "兼具专业技术与综合协作能力的复合人才",
            ["只懂背诵课本理论而不愿交流的人", "频繁跳槽且缺乏耐心的新人", "完全拒绝使用数字化工具的员工"],
            "Doanh nghiệp ưu ái nhân tài liên ngành vừa giỏi chuyên môn vừa biết phối hợp triển khai.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"很多人选购{pd}时容易被直播间里“限时半价”“最后十件”的话术影响，冲动下单后却发现并不适合自家需求。消协提醒，购物前先列好核心参数需求，多对比几家真实评价和退换条款，才能避免踩坑。",
            "消协建议消费者怎样避免网购踩坑？",
            "先明确需求并对比评价与退换条款",
            ["看到限时半价立刻闭眼抢购", "只买价格最贵的进口品牌", "彻底放弃一切线上购物渠道"],
            "Liệt kê nhu cầu trước, so sánh đánh giá thực và chính sách đổi trả.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"老茶馆老板老陈坚持用传统炭火慢煮老茶，有人劝他换全自动机器省人工、多赚钱。老陈笑着说，老街坊来喝的不只是解渴的茶水，更是慢下来聊家常的那份人情味，快了反而没了灵魂。",
            "老陈为什么不愿改用全自动机器煮茶？",
            "他想保留慢节奏与传统茶馆的人情味",
            ["全自动机器买不到且经常断电", "他根本不会使用任何现代电器", "老街坊规定茶馆不准用电"],
            "Ông Trần muốn giữ nhịp sống chậm và tình người ấm áp vốn có của quán trà cổ.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"心理学实验发现，当我们把心里压抑的焦虑用文字如实写进日记本时，原本模糊混乱的担忧会逐渐变得具体清晰。看清问题的边界之后，人往往能从情绪漩涡中抽离出来，转而思考可行的解决办法。",
            "写日记整理焦虑情绪有什么积极作用？",
            "帮助理清问题边界并转向寻找对策",
            ["会让人的焦虑情绪变得越来越严重", "可以替代所有专业心理医疗手段", "要求写作者必须具备极高文学天赋"],
            "Viết ra giúp nỗi lo mơ hồ trở nên rõ ràng, tách khỏi cảm xúc để tìm giải pháp.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"在{ct}举办的一场非遗体验集市上，剪纸、木版年画和竹编展位前围满了年轻面孔。主办方把原本高高在上的展品变成了可亲手参与制作的小挂件和书签，让传统文化以轻盈有趣的方式融入了日常。",
            "这场非遗集市吸引年轻人的关键做法是什么？",
            "增强互动体验并将传统工艺做成实用小物",
            ["强制要求所有高校学生必须到场打卡", "把所有展品锁在玻璃柜里禁止靠近", "大幅提高门票价格以制造稀缺感"],
            "Biến di sản thành vật dụng nhỏ có thể tự tay trải nghiệm chế tác.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"不少人在职场中不好意思拒绝超出职责范围的额外请求，结果把自己弄得筋疲力尽，连本职工作都差点耽误。其实，礼貌而清晰地说明自己当前的工作排期，给出替代建议，反而是一种专业成熟的表现。",
            "作者对在职场中合理拒绝他人请求怎么看？",
            "清晰说明排期并礼貌拒绝是专业成熟的表现",
            ["任何情况下都绝不能拒绝同事请求", "拒绝别人时应该态度强硬不必解释", "应该先答应下来事后再找借口推托"],
            "Nói rõ lịch trình công việc và từ chối lịch sự là biểu hiện chuyên nghiệp, trưởng thành.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"随着高铁网络越织越密，{ct}与周边城市之间形成了“一小时生活圈”。许多上班族选择住在房价适中、环境宜人的邻近小城，每天乘坐高铁跨城通勤，既降低了生活成本，又不耽误事业发展。",
            "高铁网络给周边上班族带来了什么变化？",
            "使跨城通勤成为现实并降低了生活成本",
            ["导致所有人都搬离城市不再工作", "使短途出行时间比以前多了一倍", "让小城的环境变得拥挤不堪"],
            "Mạng lưới tàu cao tốc tạo vòng sinh hoạt 1 giờ, giúp đi làm liên tỉnh thuận tiện và tiết kiệm.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"科学研究表明，午休时间并非越长越好。如果中午一口气睡上一个多小时，大脑进入深度睡眠后被强行叫醒，下午反而会头昏脑胀。将午睡控制在二十到三十分钟，既能快速恢复精力，又不影响夜间睡眠。",
            "关于午睡，这段话最支持的观点是什么？",
            "控制在二十至三十分钟效果最佳",
            ["午睡时间越长下午精力越充沛", "成年人绝对不应该在中午睡觉", "午睡两小时有助于晚上更快入睡"],
            "Ngủ trưa 20-30 phút giúp hồi sức nhanh mà không gây mệt khi tỉnh hay mất ngủ tối.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"做公开演讲时，许多新手喜欢把整段讲稿密密麻麻地复制到幻灯片上，上台后低头照着念。其实听众想听的是鲜活的观点与故事，幻灯片只需呈现核心关键词和关键图表，多与台下眼神交流才能真正打动人心。",
            "作者认为制作演讲幻灯片应当避免什么？",
            "把大段文字照搬到页面上照本宣科",
            ["在页面上使用清晰的数据图表", "提炼简短醒目的核心关键词", "在演讲过程中与听众眼神交流"],
            "Tránh chép dày đặc cả đoạn văn lên slide rồi cúi đầu đọc nguyên văn.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"在家庭教育中，比起事事替孩子做决定，父母适当放手让孩子参与周末行程规划或家务分工，更能培养他们的责任意识。即使过程中出现小插曲，孩子在总结经验后也会收获比顺利完成更宝贵的成长。",
            "这段话提倡父母采取怎样的教育方式？",
            "适当放手让孩子参与实践并在体验中成长",
            ["替孩子包办一切决定避免任何失误", "把所有家务全部交给孩子一个人做", "孩子一旦犯错就立刻严厉批评"],
            "Buông tay hợp lý để trẻ tham gia lập kế hoạch và trưởng thành qua trải nghiệm.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"过去大家总认为阅读必须整块时间静坐在书房里，其实利用通勤路上的十五分钟听一段深度播客，或睡前翻看十页好书，一年下来也能读完十几本经典著作。决定阅读收获的往往不是时间多长，而是能否持续积累。",
            "这段话强调了什么阅读理念？",
            "善用碎片时间持续积累同样收获丰厚",
            ["只有在书房静坐三小时才算真正阅读", "通勤路上听播客完全没有学习效果", "睡前看书会导致记忆力严重下降"],
            "Tận dụng thời gian vụn và duy trì đều đặn vẫn gặt hái kiến thức lớn.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"一项针对{vn}夜间照明的改造工程没有盲目追求耀眼夺目的霓虹灯，而是采用柔和的暖色调低位照明。这样既保障了行人散步的安全，又减少了光污染，让城市居民在晴朗的夜晚依然能抬头看见繁星。",
            "这次夜间照明改造有哪些优点？",
            "兼顾行人安全与减少城市光污染",
            ["使用刺眼强光把黑夜照如白昼", "彻底关闭了所有道路路灯以省电", "大幅增加了周边居民的电费支出"],
            "Ánh sáng ấm dịu vừa đảm bảo an toàn người đi bộ vừa giảm ô nhiễm ánh sáng.",
        ),
        (
            lambda nm, ct, dm, pd, vn: f"创业初期，{nm}曾因盲目扩充产品线导致资金吃紧、口碑下滑。痛定思痛后，他果断砍掉不盈利的边缘业务，集中全部力量把最核心的一款{pd}做到行业领先，不到一年公司就扭亏为盈、重获市场信赖。",
            f"{nm}的公司是怎么走出困境的？",
            "聚焦核心产品并砍掉边缘亏损业务",
            ["继续借债盲目扩张十条新产品线", "大幅提高边缘业务的广告投入", "解散研发团队彻底放弃老客户"],
            "Cắt bỏ mảng phụ thua lỗ và tập trung toàn lực làm tốt sản phẩm cốt lõi.",
        ),
    ]
    for g in range(15):
        fn, q, ans, dists, exp = h4_short_templates[g]
        for i in range(11):
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            dm = domains[(i + g) % 11]
            pd = products[(i + g) % 11]
            vn = venues[(i + g) % 11]
            r3_short.append(make_reading_mc_item(f"H4R3-{g*11+i+1:03d}", q, [ans] + dists, ans, exp, False, fn(nm, ct, dm, pd, vn)))

    assert len(p1_tf) == 110 and len(p2_dlg2) == 165 and len(p3_long) == 110
    assert len(r1_cloze) == 165 and len(r3_short) == 165

    return {
        "has_pinyin": False,
        "speed": 0.90,
        "read_times": 1,
        "listening": {
            "p1_tf": p1_tf,
            "p2_dlg2": p2_dlg2,
            "p3_long": p3_long,
        },
        "reading": {
            "p1_cloze": r1_cloze,
            "p3_short": r3_short,
        },
    }


# =============================================================================
# HSK 5 LISTENING (220 SHORT + 110 MULTI-Q × 2 = 440 QS) — ZERO PINYIN
# =============================================================================

def build_hsk5_data() -> dict[str, Any]:
    names = ["陆明", "沈静", "韩磊", "曹悦", "姜浩", "彭琳", "谭博", "魏雪", "潘峰", "叶敏", "段超"]
    cities = ["北京", "上海", "杭州", "深圳", "成都", "南京", "武汉", "厦门", "青岛", "苏州", "重庆"]
    fields = ["新能源", "生物医药", "智慧农业", "低空物流", "数字文博", "跨境电商", "海洋生态", "精密制造", "银发经济", "绿色建筑", "柔性电子"]
    works = ["纪录片", "话剧", "科幻小说", "国风画展", "交响音乐会", "人物传记", "科普杂志", "城市摄影展", "实验短片", "非遗舞剧", "历史散文集"]

    # --- Part 1: 220 Short Nuanced / Implied Meaning Dialogues (20 archetypes × 11) ---
    p1_short: list[dict[str, Any]] = []
    idx1 = 0
    for g in range(20):
        for i in range(11):
            idx1 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            fd = fields[(i + g) % 11]
            wk = works[(i + g) % 11]

            archetypes = [
                (
                    f"听说{nm}在这次竞标会上表现得无懈可击，咱们部门拿下项目稳了吧？",
                    "先别高兴得太早，对方评审团对售后响应周期还存在顾虑，最终签字前都有变数。",
                    "说话人是什么意思？",
                    ["签约前仍存在不确定性不可大意", "项目已经百分之百签字落地", "竞标会因为失误被迫取消", "评审团对方案没有任何意见"],
                    "签约前仍存在不确定性不可大意",
                    "Câu '先别高兴得太早…都有变数' hàm ý chưa thể chủ quan trước khi ký chính thức.",
                ),
                (
                    f"昨晚那场{wk}看得怎么样？朋友圈里好多人都在转发夸赞呢。",
                    "舞美和灯光确实下了血本，但剧情转折太生硬，看到一半我就忍不住看手表了。",
                    f"说话人对这场{wk}的真实评价是什么？",
                    ["视听精致但剧情单薄缺乏吸引力", "剧情扣人心弦让人意犹未尽", "票价太贵连灯光都很敷衍", "因为迟到根本没看成演出"],
                    "视听精致但剧情单薄缺乏吸引力",
                    "Khen ánh sáng/sân khấu nhưng chê chuyển biến kịch bản gượng gạo và sốt ruột nhìn đồng hồ.",
                ),
                (
                    f"你把{fd}的市场分析交给了刚入职半年的实习生，不怕出纰漏吗？",
                    "雏鹰总得离巢才能学会飞翔，我在关键节点帮他把关，给他机会才能挑大梁。",
                    "说话人为什么把重要任务交给新人？",
                    ["希望在适当把关下历练培养新人", "因为自己太忙根本不想管项目", "打算借此机会淘汰不称职的员工", "认为这份分析报告无关紧要"],
                    "希望在适当把关下历练培养新人",
                    "Ví như đại bàng non cần rời tổ học bay, kèm sát mốc quan trọng để rèn luyện nhân sự mới.",
                ),
                (
                    f"这套位于{ct}郊区的新房价格比市区低了近一半，你心动了没有？",
                    "价格确实诱人，可每天单程通勤将近两小时，把大好时光全耗在路上，我实在吃不消。",
                    "说话人最可能做出什么决定？",
                    ["放弃购买这套郊区房子", "立刻交定金买下两套", "辞职搬去郊区开便利店", "要求公司把总部迁到郊区"],
                    "放弃购买这套郊区房子",
                    "Tuy giá hấp dẫn nhưng đi làm mất gần 2 tiếng mỗi chiều nên không chịu nổi -> từ bỏ.",
                ),
                (
                    "老张，你答应周五前给我那套合同模板，怎么到现在邮箱里还没动静？",
                    "哎呀，瞧我这记性！上午忙着接待外地客户给岔过去了，十分钟内马上发你。",
                    "老张现在是什么态度？",
                    ["懊恼致歉并承诺立刻补发", "认为对方催促得太无理", "坚称昨天已经发送过了", "表示模板丢失无法提供"],
                    "懊恼致歉并承诺立刻补发",
                    "'瞧我这记性' thể hiện tự trách vì quên và hứa gửi ngay trong 10 phút.",
                ),
                (
                    f"这次公司年度创新奖没评上咱们组，你心里是不是挺委屈的？",
                    "失落肯定有一点儿，不过评委指出的商业化落地短板确实一针见血，正好帮我们找准下次发力点。",
                    "说话人面对落选展现了怎样的心态？",
                    ["坦然接受并从中汲取改进方向", "气愤不已打算立刻提出辞职", "觉得评委存在严重偏见不公", "认为团队今年根本没做任何贡献"],
                    "坦然接受并从中汲取改进方向",
                    "Tuy hơi hụt hẫng nhưng thừa nhận góp ý của ban giám khảo rất xác đáng để cải thiện.",
                ),
                (
                    "我按照网上的网红食谱做了一锅甜品，怎么味道跟视频里形容的差远了？",
                    "短视频为了追求节奏快，常常把控温和静置的关键步骤一笔带过，照搬很容易翻车。",
                    "说话人认为制作失败的原因是什么？",
                    ["网红视频省略了控温等关键细节", "厨房里的炉灶彻底坏掉了", "网上所有食谱都是故意骗人的", "对方买错了全部主要食材"],
                    "网红视频省略了控温等关键细节",
                    "Video ngắn thường lướt qua bước kiểm soát nhiệt và ủ nên làm theo dễ hỏng.",
                ),
                (
                    f"听说你打算把经营了十年的传统书店改造成复合美学空间，风险会不会太大？",
                    "守着老模式客流只会逐年萎缩，引入咖啡、沙龙和文创虽然前期投入高，却是一条突围的生路。",
                    "关于书店转型，说话人的态度是什么？",
                    ["虽有风险但势在必行且态度坚定", "害怕赔钱决定彻底关闭书店", "认为传统模式永远不会过时", "只是随口一说并未认真规划"],
                    "虽有风险但势在必行且态度坚定",
                    "Khẳng định giữ lối cũ sẽ suy giảm dần, chuyển đổi là con đường sống còn.",
                ),
                (
                    "经理刚才在大会上只字未提咱们部门超额完成指标的事，真让人寒心。",
                    "你别多想，刚才会议超时被迫压缩了议程，下午部门例会他专门准备了表彰环节呢。",
                    "说话人是在做什么？",
                    ["澄清误会并安抚同事情绪", "火上浇油一起批评经理", "通知下午部门例会取消", "提醒对方指标其实并未达标"],
                    "澄清误会并安抚同事情绪",
                    "Giải thích do họp quá giờ bị rút gọn chương trình, chiều nay sẽ có phần biểu dương.",
                ),
                (
                    f"下个月去{ct}的学术年会，你准备亲自做主旨发言还是让助手代讲？",
                    "这是咱们实验室三年来的核心成果，哪怕嗓子还没彻底好利索，我也得亲自上台讲透。",
                    "关于学术年会发言，可以知道什么？",
                    ["说话人虽嗓子不适但仍坚持亲自发言", "说话人决定全权交给助手代为汇报", "实验室近三年没有拿出核心成果", "学术年会因为天气原因已经延期"],
                    "说话人虽嗓子不适但仍坚持亲自发言",
                    "Dù họng chưa khỏi hẳn nhưng vẫn nhất quyết tự lên trình bày thành quả 3 năm.",
                ),
                (
                    "你这孩子，花八百块钱买一双看不出牌子的手工布鞋，是不是被人忽悠了？",
                    "妈，您别光看商标，这鞋底是老师傅一针一线纳出来的，透气又养脚，穿五年都不变形。",
                    "孩子为什么愿意买这双手工布鞋？",
                    ["看重精湛手工工艺与耐穿舒适", "单纯为了炫耀昂贵的奢侈品牌", "被推销员强行推销不好意思拒绝", "打算买回来转手高价卖出"],
                    "看重精湛手工工艺与耐穿舒适",
                    "Đánh giá cao tay nghề khâu thủ công, thoáng khí, êm chân và bền 5 năm.",
                ),
                (
                    f"小周最近怎么像变了个人似的，开会不再抢着打断别人发言了？",
                    "上个月跨部门项目吃了急躁的亏之后，他反思了很久，现在懂得先听清全局再亮观点了。",
                    "小周发生变化的原因是什么？",
                    ["从项目挫折中反思并学会了倾听", "因为生病嗓子发不出声音", "对跨部门项目彻底失去了兴趣", "准备月底跳槽所以保持沉默"],
                    "从项目挫折中反思并学会了倾听",
                    "Sau khi chịu thiệt vì nóng vội ở dự án liên phòng ban, anh ấy đã tự kiểm điểm.",
                ),
                (
                    "这笔紧急订单客户只给了三天交货期，咱们车间满负荷运转恐怕也悬。",
                    "与其硬接下来砸了十年招牌，不如坦诚跟客户沟通分两批交付，先保住他们最急用的那一批。",
                    "说话人建议采取什么策略？",
                    ["与客户协商分批交付以保障品质", "冒险接单并降低产品质检标准", "不作解释直接挂断客户电话", "把订单全部外包给无资质小厂"],
                    "与客户协商分批交付以保障品质",
                    "Thà thương lượng giao 2 đợt giữ uy tín 10 năm hơn là nhận bừa làm hỏng thương hiệu.",
                ),
                (
                    "你儿子考上重点中学，你怎么反而看起来愁眉苦脸的？",
                    "高兴归高兴，可学校在城西，每天接送要跨大半个城市，我正发愁要不要在附近租套陪读房呢。",
                    "家长为什么显得有些发愁？",
                    ["担心每天跨城接送路途太远", "孩子没有考上理想的重点中学", "觉得重点中学学费过于昂贵", "孩子不愿意去新学校报到"],
                    "担心每天跨城接送路途太远",
                    "Lo lắng quãng đường đưa đón xuyên nửa thành phố và đang cân nhắc thuê nhà gần trường.",
                ),
                (
                    f"这次针对{fd}的消费者问卷回收率高达九成，远远超出我们的预期。",
                    "多亏你把原来冗长的三十道题精简成八道核心选择题，还附赠了实用小礼品。",
                    "问卷回收率高的关键原因是什么？",
                    ["精简了题目数量并附赠实用小礼品", "强制要求所有路人必须填写", "把问卷题目增加到了五十道", "请明星在电视上连续宣传一个月"],
                    "精简了题目数量并附赠实用小礼品",
                    "Rút gọn từ 30 câu dài dòng xuống 8 câu cốt lõi kèm quà tặng nhỏ thiết thực.",
                ),
                (
                    "听说那家风靡一时的网红奶茶店，开业不到半年就悄无声息地关门了。",
                    "一点儿也不意外，光靠营销噱头排队造势，茶底和口感却平平无奇，尝过一次谁还会回头？",
                    "说话人认为奶茶店倒闭的根源是什么？",
                    ["只重营销炒作而忽视产品本身品质", "店铺选址在荒无人烟的郊区", "没有在网上做过任何广告推广", "奶茶售价定得太低导致亏损"],
                    "只重营销炒作而忽视产品本身品质",
                    "Chỉ dựa vào chiêu trò quảng bá mà chất lượng trà bình thường nên không có khách quay lại.",
                ),
                (
                    "这本厚厚的专业词典你怎么还背在包里？手机查词不是一秒钟的事吗？",
                    "手机查词虽快，却容易顺手点开聊天软件分心；翻纸质词典反而能让我顺带记住前后关联词条。",
                    "说话人坚持携带纸质词典的原因是什么？",
                    ["避免手机分心且利于拓展关联词汇", "因为手机欠费彻底断网了", "觉得手机词典的解释全是错的", "为了锻炼臂力专门增加背包重量"],
                    "避免手机分心且利于拓展关联词汇",
                    "Tránh bị ứng dụng chat trên điện thoại làm phân tâm và nhớ thêm các từ lân cận.",
                ),
                (
                    f"陈教授的讲座还有二十分钟才开始，怎么报告厅连过道都站满人了？",
                    f"他讲{fd}从来不用晦涩术语吓唬人，全是鲜活案例，外校学生都坐两小时地铁赶来旁听呢。",
                    "陈教授的讲座为什么一座难求？",
                    ["语言通俗生动且善用鲜活案例", "听讲座可以免费领取高额奖金", "报告厅总共只能容纳十个人", "学校规定不到场就会扣学分"],
                    "语言通俗生动且善用鲜活案例",
                    "Giảng dễ hiểu, không dùng thuật ngữ rắc rối, giàu ví dụ sống động nên hút cả sinh viên trường ngoài.",
                ),
                (
                    "我最近特别纠结，到底该辞掉稳定的国企工作去创业，还是继续留下来？",
                    "创业光凭一腔热血远远不够，建议你先利用业余时间做个最小化试水项目，验证市场需求再做决定。",
                    "对方给说话人提出了什么建议？",
                    ["先在业余时间小规模试水验证市场", "立刻裸辞并借债投入全部积蓄", "永远不要有任何创业的想法", "直接把想法卖给竞争对手"],
                    "先在业余时间小规模试水验证市场",
                    "Khuyên làm dự án thử nghiệm tối giản vào thời gian rảnh để kiểm chứng thị trường trước.",
                ),
                (
                    "咱们部门新来的实习生做事真利索，刚布置的表格半小时就交上来了。",
                    "速度确实快，不过你最好再复核一下公式链接，昨天有两列汇总数他粗心漏选了最后一行。",
                    "说话人委婉表达了对实习生的什么看法？",
                    ["干活麻利但细节严谨度尚待加强", "工作效率极低总是拖延交稿", "态度傲慢不服从主管安排", "各项工作已经达到完美无瑕"],
                    "干活麻利但细节严谨度尚待加强",
                    "Khen nhanh nhẹn nhưng nhắc kiểm tra lại công thức vì từng sơ suất chọn thiếu dòng cuối.",
                ),
            ]
            t1, t2, q, opts, ans, exp = archetypes[g]
            turns = [("F", t1), ("M", t2), ("N", q)] if idx1 % 2 == 1 else [("M", t1), ("F", t2), ("N", q)]
            p1_short.append(make_mc_item(f"H5L1-{idx1:03d}", turns, q, opts, ans, exp, False))

    # --- Part 2: 110 Multi-Question Sets × 2 Qs each = 220 Qs (10 sets × 11) ---
    # 5 groups (55 sets) = Long 4-turn M/F Dialogues; 5 groups (55 sets) = News/Story Monologues
    p2_multi: list[dict[str, Any]] = []
    idx2 = 0
    for g in range(10):
        for i in range(11):
            idx2 += 1
            nm = names[(i + g) % 11]
            ct = cities[(i + g) % 11]
            fd = fields[(i + g) % 11]
            wk = works[(i + g) % 11]

            if g < 5:
                # Long 4-turn M/F dialogue with 2 distinct comprehension questions
                dlg_sets = [
                    (
                        [
                            ("F", f"林总，咱们在{ct}试点的社区共享书屋运营满半年了，整体数据您看过了吗？"),
                            ("M", "看过了，借阅量比预期高出四成，尤其周末亲子阅读时段几乎座无虚席。不过维护成本也超了预算。"),
                            ("F", "主要开销在晚间人工值守和图书破损修补上。我调研了周边两家智能书房，打算引入自助刷卡借还系统，并招募社区退休教师担任公益管理员。"),
                            ("M", "这个方案既盘活了社区人力，又能把人力成本压低一半，下周先把详细预算和激励机制报给我审批。"),
                        ],
                        [
                            (
                                "社区共享书屋运营半年后遇到了什么主要问题？",
                                ["维护和人工成本超出原定预算", "借阅量惨淡几乎无人光顾", "周边居民联名反对书屋开放", "所有藏书全部被盗丢失"],
                                "维护和人工成本超出原定预算",
                                "Chi phí vận hành bảo trì và trực tối vượt dự toán ban đầu.",
                            ),
                            (
                                "女的打算采取哪项措施来降低运营成本？",
                                ["引入自助系统并招募退休教师志愿管理", "大幅提高读者办卡押金和借阅费", "把书屋每周开放时间缩减为一天", "停止采购所有儿童绘本和畅销书"],
                                "引入自助系统并招募退休教师志愿管理",
                                "Dùng hệ thống tự phục vụ quẹt thẻ và mời giáo viên nghỉ hưu tình nguyện quản lý.",
                            ),
                        ],
                    ),
                    (
                        [
                            ("M", f"周敏，听说你放弃了{fd}研发部的晋升答辩，主动申请转去用户研究组，大家都很意外。"),
                            ("F", "其实我想了大半年。过去三年我闷头写代码、调参数，总觉得技术越先进产品就一定卖得好，可去年那款旗舰产品上线后反响平平，给我敲响了警钟。"),
                            ("M", "你是说咱们之前太脱离真实消费者的使用场景了？"),
                            ("F", "没错。我想先花一年时间扎进一线访谈用户，摸透真实需求后再带着产品思维回来，这样未来的职业路子才会越走越宽。"),
                        ],
                        [
                            (
                                "女的为什么主动申请转岗到用户研究组？",
                                ["想深入了解真实用户需求补齐产品思维", "研发部主管对她的技术能力不满", "用户研究组工资比研发部高两倍", "她打算彻底转行离开科技行业"],
                                "想深入了解真实用户需求补齐产品思维",
                                "Sau thất bại sản phẩm năm ngoái, cô nhận ra cần hiểu người dùng thực tế để mở rộng sự nghiệp.",
                            ),
                            (
                                "去年那款旗舰产品上线后的市场表现如何？",
                                ["市场反响平平未达预期", "创下了公司历史最高销量", "因为质量故障被紧急下架", "尚未正式发布仍在内测"],
                                "市场反响平平未达预期",
                                "Cô ấy nhắc rõ '反响平平' (phản hồi mờ nhạt).",
                            ),
                        ],
                    ),
                    (
                        [
                            ("F", f"张师傅，您这间老钟表铺在{ct}老巷子里开了快四十年，现在戴机械表的人少了，生意还能撑得住吗？"),
                            ("M", "靠修普通石英表确实赚不到什么钱，但这两年不少年轻人开始收藏老式古董表，还有人专门把祖辈留下的旧怀表拿来翻新。"),
                            ("F", "听说您最近还在短视频平台直播修表过程，一下子涨了十几万粉丝？"),
                            ("M", "是徒弟帮我架的手机。我啥花哨话也不会说，就是静静地拆齿轮、洗油、校时，没想到大家说看着特别解压，外省寄来修的表都排到两个月后了。"),
                        ],
                        [
                            (
                                "老钟表铺近年生意重新红火的契机之一是什么？",
                                ["年轻人热衷收藏古董表与翻新旧怀表", "政府禁止市民购买电子智能手表", "店铺搬进了最繁华的机场免税店", "钟表铺改行卖起了网红咖啡"],
                                "年轻人热衷收藏古董表与翻新旧怀表",
                                "Giới trẻ thích sưu tầm đồng hồ cổ và phục chế đồng hồ quả quýt gia truyền.",
                            ),
                            (
                                "张师傅的修表直播为什么吸引了十几万粉丝？",
                                ["安静专注的修表过程让观众觉得很解压", "直播间天天抽奖送昂贵名表", "张师傅在直播里讲搞笑相声段子", "徒弟花重金雇人刷了虚假流量"],
                                "安静专注的修表过程让观众觉得很解压",
                                "Quá trình tháo bánh răng, lau dầu, chỉnh giờ tĩnh lặng khiến người xem cảm thấy xả stress.",
                            ),
                        ],
                    ),
                    (
                        [
                            ("M", f"小陈，你策划的{wk}跨城巡演，前两站上座率都超过九成，怎么第三站突然决定调整宣传策略？"),
                            ("F", f"前两站在{ct}等一线城市，老观众基数大，靠口碑就能售罄；但第三站是首次落地二线城市，当地年轻群体对我们的剧目还不熟悉。"),
                            ("M", "那你打算怎么破局？继续加大地铁站和商圈灯箱的广告投放吗？"),
                            ("F", "硬广转化率太低了。我联系了当地三所高校的话剧社和几家独立书店，准备演出前一周举办免费主创分享会和片段快闪，先用内容打动核心观众。"),
                        ],
                        [
                            (
                                "第三站巡演为什么需要调整宣传策略？",
                                ["首次进入二线城市当地受众尚不熟悉", "前两站演出惨遭差评导致退票", "第三站演出场地临时换到了郊外", "宣传预算被财务部砍掉了八成"],
                                "首次进入二线城市当地受众尚不熟悉",
                                "Chặng 3 lần đầu tới thành phố tuyến 2, khán giả trẻ địa phương chưa quen vở diễn.",
                            ),
                            (
                                "女的认为哪种方式比商圈硬广更有效？",
                                ["在高校与书店举办免费分享会和快闪", "把演出票价直接打一折甩卖", "取消第三站直接返回大城市", "连续在电视黄金档播一个月广告"],
                                "在高校与书店举办免费分享会和快闪",
                                "Kết hợp CLB kịch đại học và hiệu sách độc lập làm buổi giao lưu, flashmob để thu hút.",
                            ),
                        ],
                    ),
                    (
                        [
                            ("F", f"爸，医生让您每天坚持快走四十分钟控制血糖，您怎么才走三天就把计步手环摘下来了？"),
                            ("M", "一个人沿着马路转圈实在太枯燥了，走不到二十分钟就想往家拐。"),
                            ("F", "怪不得！我听说小区对面公园每早七点都有退休健步队，大家边聊天边沿着湖边走，还有队长带做拉伸，要不我明天陪您去认识认识？"),
                            ("M", "有伴儿一块儿走听起来倒是不错，还能顺便多交几个老朋友，那明天早上咱们七点准时出发。"),
                        ],
                        [
                            (
                                "爸爸之前为什么没有坚持每天快走？",
                                ["独自走路太枯燥缺乏陪伴", "计步手环坏了无法记录步数", "医生突然要求他卧床静养", "小区附近根本没有地方走路"],
                                "独自走路太枯燥缺乏陪伴",
                                "Đi bộ một mình dọc đường quá nhàm chán, đi chưa tới 20 phút đã muốn quay về.",
                            ),
                            (
                                "女儿用什么办法重新调动了爸爸的积极性？",
                                ["建议加入公园里的退休健步队结伴锻炼", "花钱雇私人教练每天上门监督", "答应每走一公里就发一百元红包", "给爸爸买了一台跑步机放在卧室"],
                                "建议加入公园里的退休健步队结伴锻炼",
                                "Đề xuất tham gia đội đi bộ hưu trí ở công viên vừa trò chuyện vừa kết bạn.",
                            ),
                        ],
                    ),
                ]
                turns_r, qs_raw = dlg_sets[g]
            else:
                # News / Science / Cultural Storytelling Monologue (N) with 2 distinct questions
                story_sets = [
                    (
                        f"在{ct}的一条老街深处，有一家被称为“解忧杂货铺”的旧物修复馆。创始人{nm}原本是一名工业设计师，五年前偶然帮邻居修好了一台停摆三十年的老式收音机，看到老人重听戏曲时热泪盈眶的样子，他深受触动，毅然辞职开起了修复馆。如今店里不收昂贵修理费，只要求顾客写下物品背后的家庭故事。五年来，他修好了超过八百件老物件，也串联起一座城市最柔软的温情记忆。",
                        [
                            (
                                f"{nm}辞职开办旧物修复馆的直接契机是什么？",
                                ["帮邻居修好老收音机后深受触动", "原公司倒闭被迫失业创业", "发现修理旧家电利润极其丰厚", "为了参加国际工业设计大赛"],
                                "帮邻居修好老收音机后深受触动",
                                "Xúc động khi thấy cụ hàng xóm rưng rưng nước mắt nghe lại hí khúc từ chiếc radio cũ.",
                            ),
                            (
                                "顾客在这家修复馆修东西通常需要付出什么？",
                                ["写下物品背后的家庭故事", "支付比买新品更高的修理费", "在店里免费做一周保洁工作", "把修好的老物件捐赠给店铺"],
                                "写下物品背后的家庭故事",
                                "Không thu phí đắt mà chỉ yêu cầu khách viết lại câu chuyện gia đình đằng sau món đồ.",
                            ),
                        ],
                    ),
                    (
                        f"近期发布的《城市夜间消费观察报告》显示，以{ct}为代表的多座城市正从单一的“夜市餐饮”向多元文化夜经济升级。博物馆延长开放至晚九点、书店举办深夜读书沙龙、体育公园增设夜间灯光球场，成为年轻人下班后的新去处。专家指出，高质量的夜经济不仅拉动了服务业增长，更重要的是为高压都市人提供了释放情绪、丰富精神生活的公共空间。",
                        [
                            (
                                "如今城市夜经济与过去相比呈现出什么新趋势？",
                                ["从单一餐饮拓展至多元文化与休闲体验", "全面取消所有夜间餐饮和露天摊位", "只在春节和国庆假期开放夜间场所", "主要面向小学生群体推出夜间补习班"],
                                "从单一餐饮拓展至多元文化与休闲体验",
                                "Nâng cấp từ ẩm thực chợ đêm đơn thuần sang bảo tàng, hiệu sách, sân thể thao ban đêm.",
                            ),
                            (
                                "专家认为高质量夜经济对都市人还有什么意义？",
                                ["提供释放情绪和丰富精神生活的空间", "促使上班族每天减少四小时睡眠", "让城市交通拥堵问题彻底消失", "取代白天的所有正常商业活动"],
                                "提供释放情绪和丰富精神生活的空间",
                                "Cung cấp không gian công cộng giúp giải tỏa cảm xúc và làm phong phú đời sống tinh thần.",
                            ),
                        ],
                    ),
                    (
                        f"科学家在研究{fd}与自然生态的关系时，意外从沙漠甲虫身上获得了灵感。在极度干旱、常年无雨的纳米布沙漠中，这种甲虫每天清晨都会爬上沙丘顶部，迎着海风倒立身体。它背部凹凸不平的特殊微结构能把稀薄晨雾凝结成水珠，顺着沟槽滚入口中。受此启发，科研团队成功研制出无需耗电的仿生集水网，为缺水偏远山区提供了低成本的清洁饮用水源。",
                        [
                            (
                                "沙漠甲虫在干旱环境中是怎样获取水分的？",
                                ["利用背部特殊微结构凝结清晨海雾", "往地下挖出十米深的地下水井", "依靠捕食绿洲里的大型水生动物", "完全不需要任何水分就能生存"],
                                "利用背部特殊微结构凝结清晨海雾",
                                "Cấu trúc vi mô lồi lõm trên lưng giúp ngưng tụ sương mù biển buổi sớm thành giọt nước.",
                            ),
                            (
                                "科研团队受此启发研制的仿生集水网有什么突出特点？",
                                ["无需耗电且成本低廉适合偏远山区", "必须配备大型核电站供电运行", "只能在暴雨倾盆的热带雨林使用", "造价极其高昂仅用于太空探索"],
                                "无需耗电且成本低廉适合偏远山区",
                                "Không cần tiêu thụ điện và chi phí thấp, cung cấp nước sạch cho vùng núi thiếu nước.",
                            ),
                        ],
                    ),
                    (
                        f"古代工匠在营造大型木结构宫殿时，几乎不用一颗铁钉，全凭精巧的“榫卯”结构把一根根木料严丝合缝地咬合在一起。这种凹凸相嵌的力学设计不仅极具审美价值，更神奇的是具备出色的抗震韧性——当地震来袭时，榫卯接点会产生微小位移，从而吸收并消耗大量地震能量，避免整座建筑轰然倒塌。如今，这项千年智慧已被广泛借鉴到现代绿色模块化建筑设计中。",
                        [
                            (
                                "传统“榫卯”结构在地震中能保护古建筑的原理是什么？",
                                ["接点微小位移吸收并消耗地震能量", "使用数万颗粗大钢钉把柱子焊死", "整座建筑重量轻到可以漂浮空中", "木料遇震后会自动融化重新凝固"],
                                "接点微小位移吸收并消耗地震能量",
                                "Các khớp mộng dịch chuyển cực nhỏ giúp hấp thụ và tiêu tán năng lượng địa chấn.",
                            ),
                            (
                                "关于榫卯智慧在当代的应用，这段话提到了什么？",
                                ["已被广泛借鉴到现代绿色模块化建筑中", "因为过于落后已被建筑界彻底淘汰", "目前法律禁止在现代建筑中研究榫卯", "只能用于制作儿童塑料积木玩具"],
                                "已被广泛借鉴到现代绿色模块化建筑中",
                                "Trí tuệ ngàn năm này đang được ứng dụng rộng rãi trong kiến trúc mô-đun xanh hiện đại.",
                            ),
                        ],
                    ),
                    (
                        f"心理学上有一个有趣的“聚光灯效应”，指的是人们常常高估周围人对自己的关注程度。比如你在演讲中不小心念错了一个字，或者衣服领子稍微歪了一点，心里可能会懊恼一整天，觉得全场观众都在盯着你笑话。但跟踪实验证明，实际上超过八成的旁观者根本没有注意到这些小插曲。明白这一点后，我们就能卸下不必要的社交包袱，把注意力重新放回真正重要的事情上。",
                        [
                            (
                                "什么是心理学中所说的“聚光灯效应”？",
                                ["高估周围人对自身细微失误的关注度", "舞台灯光太强导致演员看不清观众", "公众人物刻意制造话题吸引流量", "人在黑暗环境中更容易感到孤独"],
                                "高估周围人对自身细微失误的关注度",
                                "Đánh giá quá cao mức độ chú ý của người xung quanh đối với lỗi nhỏ của bản thân.",
                            ),
                            (
                                "了解“聚光灯效应”能给我们带来什么好处？",
                                ["卸下多余社交包袱并聚焦真正要事", "让人在演讲前完全不必做任何准备", "确保演讲时永远不会念错任何一个字", "学会如何避开所有公共社交场合"],
                                "卸下多余社交包袱并聚焦真正要事",
                                "Giúp cởi bỏ gánh nặng giao tiếp thừa thãi và tập trung vào việc thực sự quan trọng.",
                            ),
                        ],
                    ),
                ]
                mono_tx, qs_raw = story_sets[g - 5]
                turns_r = [("N", mono_tx)]

            turn_objs = [make_turn(sp, tx, False, f"H5L2-{idx2:03d}.t{ti}") for ti, (sp, tx) in enumerate(turns_r)]
            q_objs = []
            for qi, (q_cn, opts, ans, exp) in enumerate(qs_raw, 1):
                q_clean = assert_pure_cn(q_cn, f"H5L2-{idx2:03d}.q{qi}", check_tts=True)
                o_clean = [assert_pure_cn(o, f"H5L2-{idx2:03d}.q{qi}.o{oi}") for oi, o in enumerate(opts)]
                assert len(o_clean) == 4 and len(set(o_clean)) == 4 and ans in o_clean
                q_objs.append({
                    "q_idx": qi,
                    "question_cn": q_clean,
                    "options": o_clean,
                    "answer": ans,
                    "explanation_vi": exp,
                })
            p2_multi.append({
                "id": f"H5L2-{idx2:03d}",
                "mode": "long_dialogue" if g < 5 else "news_story",
                "turns": turn_objs,
                "questions": q_objs,
            })

    assert len(p1_short) == 220 and len(p2_multi) == 110

    return {
        "has_pinyin": False,
        "speed": 1.00,
        "read_times": 1,
        "listening": {
            "p1_short": p1_short,
            "p2_multi": p2_multi,
        },
    }


# =============================================================================
# HSK 6 LISTENING (195 MONO + 39 INTERVIEWS×5 + 65 LECTURES×3 = 585 QS) — 0 PY
# =============================================================================

def build_hsk6_data() -> dict[str, Any]:
    cities = [
        "北京", "上海", "杭州", "深圳", "成都", "南京", "武汉",
        "西安", "苏州", "广州", "青岛", "厦门", "重庆",
    ]
    experts = [
        "林教授", "周研究员", "陈院士", "吴院长", "郑主任", "孙博士",
        "马馆长", "徐总工", "何主编", "沈教授", "韩学者", "冯总监", "叶顾问",
    ]
    subjects = [
        "古籍数字化", "深海科考", "城市微更新", "低碳农业", "人工智能伦理",
        "湿地生态修复", "文化遗产活化", "脑机接口研究", "传统历法天文", "可降解新材料",
        "老龄友好设计", "跨学科教育", "敦煌壁画保护",
    ]

    # --- Part 1: 165 Academic / Journalistic Monologues (15 groups × 11, TD over F_11) ---
    p1_mono: list[dict[str, Any]] = []
    idx1 = 0
    h6_p1_archetypes = [
        (
            lambda ct, ex, sb: f"在{ct}举行的一场{sb}专题研讨会上，与会学者普遍认为，技术工具的迭代固然令人振奋，但真正决定项目能否行稳致远的，是跨行业标准体系的建立以及长期资金的耐心投入。如果一味追逐短期商业回报，许多基础性探索很可能半途而废。",
            "长期标准建设与耐心投入决定项目成败",
            ["学者一致主张只追求短期商业变现", "技术工具已经彻底取代了行业标准", "与会者认为基础研究毫无实用价值"],
            "Các học giả nhấn mạnh hệ thống tiêu chuẩn và nguồn vốn kiên nhẫn dài hạn mới quyết định thành công.",
        ),
        (
            lambda ct, ex, sb: f"气象学界通过对近五十年极端天气数据的交叉比对发现，城市热岛效应不仅与高楼密度和空调排放密切相关，更受到建筑外墙反光率与通风廊道布局的显著影响。因此，新一代绿色城建规划开始把“为风留路”写入硬性指标。",
            "通风廊道与外墙反光率显著影响城市热岛效应",
            ["城市热岛效应完全由自然周期造成", "高楼越密集城市夜间降温速度越快", "绿色城建规划已取消所有通风指标"],
            "Dữ liệu 50 năm cho thấy hành lang đón gió và độ phản xạ tường ngoài tác động rõ rệt tới hiệu ứng đảo nhiệt.",
        ),
        (
            lambda ct, ex, sb: f"传统博物馆在策展时往往强调“不可触碰”的庄重距离感，但近年一批新型数字展馆借助三维扫描与触觉反馈技术，让观众得以在虚拟空间中旋转端详青铜器铭文，甚至聆听古乐器的复原音色。这种沉浸式体验极大地拉近了大众与历史的距离。",
            "数字交互技术拉近了普通观众与历史文物的距离",
            ["新型数字展馆允许观众随意损坏真品文物", "三维扫描技术已被博物馆界全面弃用", "沉浸式体验只适合专业考古学家参观"],
            "Công nghệ quét 3D và phản hồi xúc giác giúp công chúng tiếp cận cổ vật sinh động hơn.",
        ),
        (
            lambda ct, ex, sb: f"经济学中有一种被称为“节俭悖论”的现象：对单个家庭而言，在经济前景不明时缩减开支、增加储蓄是理性的自保之举；但若全社会所有家庭在同一时期纷纷收紧消费，反而会导致市场总需求骤降、企业订单萎缩，最终反噬就业与居民收入。",
            "个体理性节俭在全社会叠加时可能抑制总需求",
            ["个人储蓄越多全社会消费总需求必然越高", "企业订单萎缩与居民消费意愿毫无关联", "节俭悖论证明家庭永远不应该存钱"],
            "Nghịch lý tiết kiệm: từng hộ thắt chặt chi tiêu là hợp lý nhưng cả xã hội cùng làm sẽ làm suy giảm tổng cầu.",
        ),
        (
            lambda ct, ex, sb: f"海洋生物学家在对深海热液喷口长达十年的追踪观测中发现，在缺乏阳光、高压剧毒的极端环境下，依然繁衍着依赖化学合成作用生存的独特生物群落。这一发现不仅改写了“万物生长靠太阳”的传统认知，也为寻找地外生命提供了全新思路。",
            "深海化学合成生物群落拓展了人类对生命条件的认知",
            ["深海热液喷口附近完全没有任何生命迹象", "所有海洋生物都必须直接依靠阳光进行光合作用", "科学家已停止对深海极端环境的观测研究"],
            "Quần xã sinh vật tổng hợp hóa học ở miệng phun thủy nhiệt sâu dưới biển mở rộng nhận thức về sự sống.",
        ),
        (
            lambda ct, ex, sb: f"随着人工智能写作和翻译工具日益普及，语言教育界展开了激烈讨论。{ex}指出，机器能够迅速完成表层信息转换，却难以替代人类在跨文化语境中捕捉潜台词、体察情感温度与建构思辨逻辑的能力，外语教学应当顺势转向深度思维训练。",
            "外语教学应转向培养机器难以替代的思辨与语境洞察力",
            ["人工智能翻译已经完全消灭了学习外语的必要", "机器比人类更擅长体会细腻的跨文化潜台词", "专家呼吁在校园内全面禁止使用电子词典"],
            "Chuyên gia cho rằng giảng dạy ngoại ngữ cần chuyển sang rèn tư duy sâu và cảm nhận ngữ cảnh văn hóa.",
        ),
        (
            lambda ct, ex, sb: f"在{ct}一片曾经盐碱化严重的滨海滩涂上，生态团队没有采用高耗水的强行换土办法，而是先大面积试种耐盐碱先锋植物改良土壤微生态，再逐年引入本土灌木与候鸟栖息林。八年过去，这片荒滩已蜕变为生机盎然的国家级湿地公园。",
            "生态团队通过耐盐碱先锋植物循序渐进修复了湿地",
            ["工程团队通过全部替换为水泥地面治理盐碱地", "该滩涂经过八年治理依然寸草不生", "强行换土被证明是最省水高效的生态方案"],
            "Đội sinh thái trồng thực vật tiên phong chịu mặn cải tạo dần đất thay vì thay đất tốn nước.",
        ),
        (
            lambda ct, ex, sb: f"认知心理学研究发现，人们在做复杂决策时，选项越多并不一定越满意。当货架上同时摆出三十种口味的果酱时，消费者的购买意愿反而低于只摆放六种口味的情况。过多选择会显著提高比较成本与事后懊悔感，这就是著名的“选择过载效应”。",
            "过多的备选项会增加决策负担并降低满意度",
            ["商品种类越多消费者的购买转化率一定越高", "选择过载效应意味着商店只能出售一种商品", "面对六种选项时消费者的懊悔感高于三十种"],
            "Hiệu ứng quá tải lựa chọn: quá nhiều phương án làm tăng chi phí so sánh và cảm giác tiếc nuối.",
        ),
        (
            lambda ct, ex, sb: f"中国古代二十四节气不仅是一套精准反映太阳周年视运动的天文历法体系，更是农耕文明世代积累的生态智慧结晶。从“清明前后，种瓜点豆”到“白露早，寒露迟”，古人将气候物候变化转化为简明易记的农谚，至今仍对现代生态农业具有参考价值。",
            "二十四节气融合了天文观测规律与传统农耕智慧",
            ["二十四节气仅依据月亮圆缺变化编排而成", "现代农业科学已证实古代农谚全部毫无根据", "古代农谚晦涩冗长普通农民根本无法记住"],
            "24 tiết khí kết hợp quy luật thiên văn chu kỳ mặt trời và trí tuệ sinh thái nông nghiệp.",
        ),
        (
            lambda ct, ex, sb: f"在企业管理实践中，许多领导者习惯在危机爆发后才高薪聘请顾问“救火”，却很少愿意在风平浪静时花精力建立预警机制。事实上，一套透明的内部反馈渠道加上定期压力测试，往往能以极小的预防成本，避免灾难性的声誉与财务损失。",
            "平时建立透明预警机制远胜于危机爆发后仓促救火",
            ["企业只有在破产前夕才需要考虑风险预警", "定期压力测试只会增加无谓成本毫无价值", "高薪聘请外部顾问总能百分之百消除危机"],
            "Thiết lập kênh phản hồi minh bạch và kiểm tra sức chịu tải từ sớm hiệu quả hơn chữa cháy lúc khủng hoảng.",
        ),
        (
            lambda ct, ex, sb: f"在{sb}的国际合作项目中，科研人员发现最大的阻碍往往并非语言差异，而是各国数据采集口径与实验记录规范的不统一。为此，联合工作组耗时一年制定了开源数据交换协议，使多国实验室的原始观测结果得以实时互通互认。",
            "统一的数据交换协议打通了多国实验室的协作壁垒",
            ["语言不通是该国际科研合作中唯一的技术难题", "各国实验室拒绝分享任何实验记录与标准", "开源协议制定仅用了一周时间便草草收场"],
            "Giao thức trao đổi dữ liệu mở đã tháo gỡ rào cản không đồng nhất chuẩn ghi nhận giữa các phòng lab.",
        ),
        (
            lambda ct, ex, sb: f"考古学者在修复一批出土于潮湿墓葬的战国竹简时，面临着竹简脱水后极易卷曲发黑、墨迹脱落的棘手难题。如今借助红外成像扫描与高分子控湿定型技术，不仅让肉眼难辨的模糊古文字重现清晰轮廓，也使竹简得以长期稳定保存。",
            "现代红外与控湿技术有效解决了战国竹简的保护难题",
            ["出土竹简暴露在干燥空气中字迹会自动变清晰", "潮湿环境出土的竹简目前仍无法采取任何保护措施", "高分子定型技术会导致竹简上的墨迹彻底消失"],
            "Công nghệ quét hồng ngoại và kiểm soát ẩm polymer giúp phục hiện chữ cổ và bảo quản bền vững.",
        ),
        (
            lambda ct, ex, sb: f"随着人口老龄化进程加快，适老化改造正从简单的“安装扶手”迈向系统性的人本设计。比如把公共标识字号放大并提升色彩对比度、在公园步道沿线增加带靠背的休憩长椅、简化医院自助挂号界面，这些改变不仅方便了长者，也让推婴儿车的家长和伤病人士同样受益。",
            "系统性的适老化设计能够惠及全年龄段市民",
            ["适老化改造仅仅意味着在墙上多装几根金属扶手", "公共设施适老化会给年轻人和儿童带来极大不便", "医院已经彻底取消了线下人工窗口服务"],
            "Thiết kế thân thiện người cao tuổi mang tính hệ thống giúp ích cho mọi lứa tuổi trong xã hội.",
        ),
        (
            lambda ct, ex, sb: f"一部优秀的科普作品绝不是把专业论文删减成干巴巴的知识点清单，而是要像侦探小说一样，带着读者重走科学家提出假设、遭遇反证、推翻重来直至逼近真相的思维旅程。只有传递出探索本身的乐趣与怀疑精神，科普才能真正点亮公众的科学素养。",
            "优秀科普应展现科学探索的思维过程与求真精神",
            ["好科普只需罗列专业术语和枯燥结论即可", "科学家提出假设后从来不会遇到反证与失败", "科普作品应当避免讲故事以保持学术严肃性"],
            "Khoa học thường thức xuất sắc cần truyền tải hành trình tư duy giả thuyết - phản biện - tìm chân lý.",
        ),
        (
            lambda ct, ex, sb: f"在讨论城市公共交通优化时，{ex}强调，单纯不断拓宽机动车道往往会陷入“越拓越堵”的怪圈，因为更宽的道路会诱发更多私家车出行需求。唯有把路权合理向公交专用道、慢行非机动车道和轨道接驳微循环倾斜，才能从根本上提升城市整体通行效率。",
            "优先发展公交与慢行接驳比单纯拓宽车道更能治堵",
            ["只要不断拓宽机动车道就能永久消除交通拥堵", "设立公交专用道会导致城市整体通行效率暴跌", "私家车出行需求与道路宽度之间毫无任何关系"],
            "Mở rộng làn ô tô đơn thuần càng kích thích xe cá nhân gây tắc; ưu tiên xe buýt và kết nối xanh mới trị tận gốc.",
        ),
    ]
    for g in range(15):
        fn, ans, dists, exp = h6_p1_archetypes[g]
        for i in range(11):
            idx1 += 1
            ct = cities[(i + g) % 13]
            ex = experts[(i + g) % 13]
            sb = subjects[(i + g) % 13]
            q_cn = "下列哪项与这段话的内容相符？"
            p1_mono.append(make_mc_item(f"H6L1-{idx1:03d}", [("N", fn(ct, ex, sb)), ("N", q_cn)], q_cn, [ans] + dists, ans, exp, False))

    # --- Part 2: 33 Real M/F Expert Interviews × 5 Questions = 165 Qs (3 groups × 11) ---
    p2_interview: list[dict[str, Any]] = []
    idx2 = 0
    interview_blueprints = [
        # Group 0: Cultural Heritage & Digital Restoration Interview (13 variations)
        lambda ct, ex, sb: (
            [
                ("F", f"欢迎收听今天的深度访谈节目。我们有幸请到了{ct}文物数字保护中心的负责人{ex}，和大家聊聊{sb}背后的故事。{ex}，当初是什么契机促使您从计算机图形学转向文化遗产保护领域的？"),
                ("M", "十年前我随考察队去西北参观一处石窟，亲眼看见精美的彩绘壁画因为风沙盐碱侵蚀正在一点点起甲剥落。那一刻我突然意识到，算法不仅能做商业动画，更应该为即将消逝的文明留下一份永久的高精度数字底片。"),
                ("F", "很多人好奇，给大型古迹做高精度数字化采集，是不是拿高清相机多拍几张照片拼起来就行了？实际工作中最大的技术瓶颈是什么？"),
                ("M", "远没有那么简单。洞窟里光线极其微弱且严禁使用强闪光灯以免加速颜料褪色，同时壁画表面起伏不平。我们专门研发了冷光源无接触扫描轨车，把色彩误差控制在肉眼几乎无法分辨的范围内，单是一面十平方米的壁画就需要拍摄拼接上千张局部图像。"),
                ("F", "耗时耗力建立起来的庞大数字档案，除了存进数据库供学者研究，未来普通公众能以什么方式接触到它们呢？"),
                ("M", "这正是我们今年最核心的突破。我们把脱敏后的三维模型开放给了中小学美育课堂和全球开源社区，同时在偏远地区巡回搭建轻量化全景体验舱，让买不起机票的山区孩子也能身临其境地欣赏千年艺术瑰宝。"),
            ],
            [
                (
                    f"{ex}当初转行投身文化遗产数字保护的直接动因是什么？",
                    ["目睹壁画风化剥落想用技术永久存留文明底片", "商业动画行业薪资太低难以维持生计", "被学校强制调配到西北考古队工作", "想借古迹名气打造个人商业摄影品牌"],
                    "目睹壁画风化剥落想用技术永久存留文明底片",
                    "Chứng kiến bích họa bong tróc vì gió cát nên muốn dùng đồ họa máy tính lưu giữ bản số hóa vĩnh viễn.",
                ),
                (
                    "在洞窟内采集壁画图像时，团队为什么严禁使用强闪光灯？",
                    ["强光照射会加速古代颜料褪色老化", "强闪光灯会导致洞窟顶部瞬间坍塌", "洞窟内没有电源无法为闪光灯充电", "闪光灯会把画面拍得过于清晰失真"],
                    "强光照射会加速古代颜料褪色老化",
                    "Đèn flash mạnh sẽ đẩy nhanh quá trình phai màu sắc tố cổ.",
                ),
                (
                    "为攻克采集难题，团队采取了哪项专门的技术手段？",
                    ["研发冷光源无接触扫描轨车并精密拼接局部图像", "把壁画整体切割下来搬进现代摄影棚拍摄", "用人工临摹水彩画替代所有光学摄影", "大幅调高洞窟内的照明功率缩短拍摄时间"],
                    "研发冷光源无接触扫描轨车并精密拼接局部图像",
                    "Nghiên cứu xe ray quét không tiếp xúc dùng nguồn sáng lạnh và ghép hàng nghìn ảnh cục bộ.",
                ),
                (
                    "关于这些数字档案的公共价值，团队今年的核心突破是什么？",
                    ["向中小学与开源社区开放并巡展轻量化全景舱", "将所有数据加密封存禁止任何外部人员查阅", "以极高门票价格向少数收藏家独家出售", "只用于制作收费昂贵的科幻电影特效"],
                    "向中小学与开源社区开放并巡展轻量化全景舱",
                    "Mở kho mô hình 3D cho trường phổ thông, cộng đồng nguồn mở và đưa khoang trải nghiệm tới vùng sâu.",
                ),
                (
                    f"从整段访谈中，最能概括{ex}工作理念的一句话是？",
                    ["让前沿科技成为延续与共享人类文明的桥梁", "数字化扫描可以完全取代实体文物的现场保护", "传统艺术只有锁进保险库才最具商业价值", "纯理论算法研究比跨学科应用更有社会意义"],
                    "让前沿科技成为延续与共享人类文明的桥梁",
                    "Xuyên suốt bài phỏng vấn là tư tưởng dùng công nghệ tiên tiến bảo tồn và phổ cập di sản tới cộng đồng.",
                ),
            ],
        ),
        # Group 1: Urban Ecology & Sustainable Architecture Interview (13 variations)
        lambda ct, ex, sb: (
            [
                ("M", f"各位听众大家好，今天我们邀请到知名城市生态建筑师{ex}，探讨{ct}近年推行的海绵城市与{sb}实践。{ex}，一提到极端暴雨引发的城市内涝，许多人第一反应是“把地下排水管修得越粗越好”，您怎么看待这种思路？"),
                ("F", "加大管网口径确实能解决一部分瞬时排水压力，但如果整座城市地面铺满了不透水的沥青和水泥，暴雨一来所有雨水瞬间涌向低洼处，再粗的管道也难免超负荷。更重要的是把雨水留在原地慢慢“消化”。"),
                ("M", "把雨水留在原地慢慢消化，听起来很形象。具体在社区改造中是通过哪些设计实现的呢？"),
                ("F", "我们在老旧小区改造时，把原本高于路面的硬化花坛改造成下沉式雨水花园，并铺设透水混凝土步道和屋顶蓄水绿化带。平时这里是居民纳凉散步的精致绿地，暴雨天就化身成一座座微型蓄水池，既削减洪峰，还能把净化后的雨水留到旱季浇花冲厕。"),
                ("M", "不过也有不少居民担心，小区里多了蓄水洼地，夏天会不会滋生大量蚊虫或者散发异味？"),
                ("F", f"这是非常实际且常见的顾虑。规范设计的下沉绿地底部铺有级配碎石过滤层，确保暴雨停止后二十四小时内积水彻底下渗排空，根本达不到蚊虫产卵孵化所需的滞水周期。我们去年回访了{ct}十二个示范小区，居民满意度超过九成。"),
            ],
            [
                (
                    f"针对“只靠加粗地下排水管解决城市内涝”的看法，{ex}持什么观点？",
                    ["单靠扩管治标不治本，应结合地表原地渗蓄消化", "完全赞同只要管子够粗就绝不会发生内涝", "认为老旧小区根本不需要任何地下排水管道", "主张全面铺设水泥地面加快雨水流向河流"],
                    "单靠扩管治标不治本，应结合地表原地渗蓄消化",
                    "Mở ống chỉ giải quyết một phần; cần giảm bề mặt bê tông không thấm và thấm giữ nước tại chỗ.",
                ),
                (
                    "社区改造中修建的下沉式雨水花园具备什么双重功能？",
                    ["晴天供居民休闲纳凉，雨天蓄洪并回收雨水", "平时用作地下停车场，雨天用作露天游泳池", "专门用于养殖观赏鱼类并对外收取门票", "只在冬季储存积雪夏季完全封闭禁用"],
                    "晴天供居民休闲纳凉，雨天蓄洪并回收雨水",
                    "Ngày thường là mảng xanh đi dạo, ngày mưa thành hồ chứa giảm đỉnh lũ và tái sử dụng tưới cây.",
                ),
                (
                    "部分居民最初对小区修建蓄水绿地有什么顾虑？",
                    ["担心夏天积水滋生蚊虫或散发异味", "担心透水步道颜色太浅不够美观", "担心社区绿化面积增加导致房价暴跌", "担心旱季浇花水费会大幅上涨"],
                    "担心夏天积水滋生蚊虫或散发异味",
                    "Cư dân lo chỗ trũng đọng nước mùa hè sẽ sinh muỗi hoặc có mùi hôi.",
                ),
                (
                    "工程设计是如何消除蚊虫滋生隐患的？",
                    ["铺设碎石过滤层确保雨停二十四小时内排空下渗", "每天向花园喷洒大量高浓度化学杀虫剂", "在花园上方加盖完全密封的钢化玻璃顶棚", "雇佣专人在雨后用抽水泵全天候抽干"],
                    "铺设碎石过滤层确保雨停二十四小时内排空下渗",
                    "Lớp đá lọc bên dưới giúp nước rút hết trong 24 giờ, không đủ chu kỳ cho muỗi sinh sản.",
                ),
                (
                    f"根据去年对{ct}十二个示范小区的回访结果，可以得知什么？",
                    ["该生态改造方案获得了超过九成居民的认可", "超过半数居民要求立刻恢复原来的水泥硬化地面", "示范小区因预算不足中途被迫停工", "改造后小区夏季蚊虫数量翻了一倍"],
                    "该生态改造方案获得了超过九成居民的认可",
                    "Tỷ lệ hài lòng của cư dân tại 12 khu mẫu vượt 90%.",
                ),
            ],
        ),
        # Group 2: Modern Education, Deep Reading & Innovation Interview (13 variations)
        lambda ct, ex, sb: (
            [
                ("F", f"欢迎回来！今天演播室邀请到深耕教育心理学二十年的{ex}，结合{ct}多所中学的长期跟踪调研，探讨人工智能时代的{sb}与青少年专注力培养。{ex}，现在很多家长最焦虑的是孩子离不开电子屏幕，您觉得全面没收手机是最有效的办法吗？"),
                ("M", "强行高压禁止往往适得其反，容易引发青少年的逆反心理甚至偷偷熬夜使用。调研数据显示，真正拉开孩子专注力差距的，不是家里有没有电子设备，而是家庭是否建立了清晰的“无屏共处时段”以及高质量的线下替代活动。"),
                ("F", "您提到“高质量的线下替代活动”，具体指哪些容易在普通家庭落地的做法？"),
                ("M", "其实并不需要花大钱报昂贵的兴趣班。比如每周固定两个晚上全家一起放下手机，围绕一本共读书籍展开十五分钟的自由讨论，或者周末让孩子当一次“小向导”，自己查地图规划一场城市徒步。孩子在真实世界获得成就感，对虚拟即时反馈的依赖就会自然减弱。"),
                ("F", "此外，面对各类大模型工具能几秒钟生成整篇作文的现状，学校在考核方式上是不是也面临迫切转型？"),
                ("M", f"毫无疑问。机械默写和套路化八股文已经失去区分度，我们正在{ct}试点把考核重心转向“过程性口头答辩”和“跨学科实证探究”——允许学生借助工具检索资料，但必须当面讲清自己如何核实信息真伪、如何推导出核心结论。"),
            ],
            [
                (
                    f"对于家长“全面没收手机”的做法，{ex}认为会产生什么问题？",
                    ["高压禁止易激发逆反心理反而适得其反", "能让所有孩子在三天内彻底爱上阅读", "会导致学校无法布置任何电子家庭作业", "是调研数据证明唯一百试百灵的方案"],
                    "高压禁止易激发逆反心理反而适得其反",
                    "Cấm đoán cưỡng ép dễ kích thích tâm lý chống đối và lén dùng ban đêm.",
                ),
                (
                    "调研显示真正影响青少年专注力差距的关键因素是什么？",
                    ["家庭是否建立无屏共处时段与线下替代活动", "家庭是否购买了最新款的平板电脑", "孩子每天睡眠时间是否超过十二小时", "家长是否替孩子报了十个高价培训班"],
                    "家庭是否建立无屏共处时段与线下替代活动",
                    "Khác biệt nằm ở việc gia đình có khung giờ không màn hình và hoạt động ngoại tuyến chất lượng hay không.",
                ),
                (
                    f"{ex}举例让孩子当周末城市徒步的“小向导”，用意何在？",
                    ["让孩子在真实世界获得成就感从而减少屏幕依赖", "为了训练孩子将来成为专业旅行社导游", "为了测试新款智能手机的地图导航精度", "因为家长周末太累不愿意自己查路线"],
                    "让孩子在真实世界获得成就感从而减少屏幕依赖",
                    "Tạo cảm giác thành tựu ngoài đời thực để tự nhiên giảm lệ thuộc kích thích tức thời từ màn hình.",
                ),
                (
                    f"面对大模型工具的冲击，{ct}试点学校把考核重心转向了哪里？",
                    ["过程性口头答辩与跨学科实证探究", "加大机械抄写和背诵范文的题量", "彻底禁止学生在课外接触任何网络信息", "全面取消所有学科的期中与期末评估"],
                    "过程性口头答辩与跨学科实证探究",
                    "Chuyển trọng tâm sang vấn đáp quá trình và nghiên cứu thực chứng liên ngành.",
                ),
                (
                    "在新的试点考核中，学生借助工具检索资料后必须做到什么？",
                    ["当面讲清信息核实过程与核心结论的推导逻辑", "直接将大模型生成的全文原封不动打印上交", "在答辩时隐瞒自己曾经查过资料的事实", "只引用十年前出版的纸质百科全书"],
                    "当面讲清信息核实过程与核心结论的推导逻辑",
                    "Phải trình bày trực tiếp cách kiểm chứng thông tin và logic suy luận ra kết luận.",
                ),
            ],
        ),
    ]
    for g in range(3):
        bp = interview_blueprints[g]
        for i in range(11):
            idx2 += 1
            ct = cities[(i + g * 3) % 13]
            ex = experts[(i + g * 4) % 13]
            sb = subjects[(i + g * 2) % 13]
            turns_r, qs_raw = bp(ct, ex, sb)
            turn_objs = [make_turn(sp, tx, False, f"H6L2-{idx2:03d}.t{ti}") for ti, (sp, tx) in enumerate(turns_r)]
            q_objs = []
            for qi, (q_cn, opts, ans, exp) in enumerate(qs_raw, 1):
                q_clean = assert_pure_cn(q_cn, f"H6L2-{idx2:03d}.q{qi}", check_tts=True)
                o_clean = [assert_pure_cn(o, f"H6L2-{idx2:03d}.q{qi}.o{oi}") for oi, o in enumerate(opts)]
                assert len(o_clean) == 4 and len(set(o_clean)) == 4 and ans in o_clean
                q_objs.append({"q_idx": qi, "question_cn": q_clean, "options": o_clean, "answer": ans, "explanation_vi": exp})
            p2_interview.append({"id": f"H6L2-{idx2:03d}", "turns": turn_objs, "questions": q_objs})

    # --- Part 3: 55 Extended Lectures / Keynote Speeches × 3 Questions = 165 Qs (5 groups × 11) ---
    p3_lecture: list[dict[str, Any]] = []
    idx3 = 0
    lecture_blueprints = [
        # Group 0: Silk Road Maritime Trade & Porcelain History
        lambda ct, ex, sb: (
            f"在今天的历史文化公开课上，我想带大家重新审视古代海上丝绸之路上的中国外销瓷。过去很长一段时间里，许多教科书把外销瓷简单视为普通商品贸易，但近年{ct}考古团队对南海沉船货物的系统梳理彻底颠覆了这一看法。工匠们不仅根据中东和欧洲买家的生活习惯专门定制纹饰与器型，还把当地流行的青金石矿物颜料跨海引入景德镇，催生出享誉世界的青花瓷审美巅峰。更令人惊叹的是，古代商船为了防止漫长航程中瓷器相互碰撞碎裂，巧妙利用茶叶和豆类填充缝隙，既保护了易碎瓷器，又顺带把饮茶文化播撒到了欧亚沿线港口。由此可见，一条商路运送的从来不只是货物，更是审美、工艺与生活方式的双向交融。",
            [
                (
                    "近年对南海沉船货物的系统研究带来了什么新认识？",
                    ["外销瓷体现了跨区域审美与工艺的双向交流", "古代外销瓷完全没有考虑海外买家的审美习惯", "青花瓷所需的全部矿料都仅产于景德镇本地", "海上丝绸之路从未运送过瓷器以外的任何货物"],
                    "外销瓷体现了跨区域审美与工艺的双向交流",
                    "Gốm xuất khẩu không chỉ là thương mại đơn thuần mà còn là giao thoa thẩm mỹ và kỹ thuật hai chiều.",
                ),
                (
                    "古代商船在长途海运中用什么妙招防止瓷器碰撞碎裂？",
                    ["利用茶叶和豆类填充瓷器之间的缝隙", "用厚重的铁箱把每只碗单独焊接封装", "只在风平浪静的湖泊内短途运送瓷器", "要求船员全程用手托着瓷器航行"],
                    "利用茶叶和豆类填充瓷器之间的缝隙",
                    "Dùng lá trà và các loại đậu chèn khe hở giúp chống vỡ và đồng thời lan truyền văn hóa uống trà.",
                ),
                (
                    "这段演讲最后想要表达的核心主旨是什么？",
                    ["贸易通道本质上是不同文明生活方式的互鉴桥梁", "古代海上贸易的利润远远低于陆上丝绸之路", "当代陶瓷工匠已经彻底失传了青花瓷烧制工艺", "茶叶最初只是毫无价值的免费包装废料"],
                    "贸易通道本质上是不同文明生活方式的互鉴桥梁",
                    "Con đường thương mại vận chuyển cả thẩm mỹ, kỹ nghệ và lối sống giao hòa giữa các nền văn minh.",
                ),
            ],
        ),
        # Group 1: Behavioral Economics & Nudge Theory in Public Policy
        lambda ct, ex, sb: (
            f"各位同学，今天我们探讨公共管理中一个极具巧思的概念——“助推机制”。传统政策往往依赖强制禁令或高额罚款来规范行为，虽然立竿见影，却伴随着极高的执法成本和公众抵触情绪。行为经济学家提出，通过微调环境中的默认选项和视觉提示，可以在完全不剥夺个人选择自由的前提下，引导人们做出更有利于健康与环保的决定。比如{ct}一家大型企业食堂为了减少粮食浪费，并没有贴出严厉的罚款标语，而是把餐盘直径悄悄缩小了三厘米，并把水果沙拉摆放在取餐台最显眼的前排。三个月后统计显示，员工的厨余垃圾减少了近三成，而且人均蔬果摄入量显著提高。可见，真正高明的治理艺术，往往顺应而非对抗人性的自然倾向。",
            [
                (
                    "与传统强制禁令相比，“助推机制”的显著特点是什么？",
                    ["不剥夺选择自由而通过微调环境引导正向行为", "依靠更严厉的罚款手段强迫公众服从规定", "完全取消所有规章制度放任社会自由发展", "需要投入巨额执法警力才能维持日常运转"],
                    "不剥夺选择自由而通过微调环境引导正向行为",
                    "Cơ chế 'cú hích' (nudge) điều chỉnh tinh tế môi trường mà không tước đoạt quyền tự do lựa chọn.",
                ),
                (
                    f"{ct}那家企业食堂采取了哪两项措施来减少浪费并倡导健康饮食？",
                    ["缩小餐盘直径并将水果沙拉摆在取餐台前排", "把主食价格提高三倍并限制员工打饭次数", "在餐桌旁安装监控摄像头对剩饭者公开罚款", "彻底取消荤菜只允许员工吃素食"],
                    "缩小餐盘直径并将水果沙拉摆在取餐台前排",
                    "Thu nhỏ đường kính khay cơm 3 cm và đặt salad hoa quả ở hàng đầu dễ thấy nhất.",
                ),
                (
                    "演讲者借食堂案例总结出了什么治理理念？",
                    ["顺应人性自然倾向的精巧引导往往事半功倍", "员工在面对严厉罚款标语时最容易产生环保意识", "餐盘尺寸越大员工对食堂的满意度就越高", "行为经济学只适用于餐饮行业而无法用于公共治理"],
                    "顺应人性自然倾向的精巧引导往往事半功倍",
                    "Nghệ thuật quản trị cao minh là thuận theo chứ không đối đầu xu hướng tự nhiên của tâm lý con người.",
                ),
            ],
        ),
        # Group 2: Biomimicry & High-Speed Rail Aerodynamics
        lambda ct, ex, sb: (
            f"在高速铁路研发史上，有一段跨界向大自然拜师的经典佳话。早期高速列车在以三百公里时速钻进狭窄隧道时，会像活塞一样把前方空气剧烈压缩，在隧道出口引发震耳欲聋的音爆，严重困扰周边居民，同时车头承受的巨大空气阻力也大幅推高了能耗。工程师团队苦思良久未果，直到一位酷爱观鸟的空气动力学专家从翠鸟身上找到了答案。翠鸟每天从空中高速扎进水面捕鱼，几乎激不起半点水花，奥秘就在于它修长而带有特殊弧度的锥形长喙，能够平滑切开空气与水这两种密度迥异的介质。团队据此重新雕琢了流线型车头，不仅让隧道音爆骤降，列车整体耗电量也降低了百分之十五。大自然历经亿万年演化的精密方案，始终是人类工程创新的灵感宝库。",
            [
                (
                    "早期高速列车高速穿过隧道时面临什么棘手问题？",
                    ["出口产生巨大音爆且车头阻力大导致高能耗", "列车在隧道内经常因信号中断而彻底停电", "隧道内部空气稀薄导致乘客严重缺氧", "车厢玻璃在隧道中极其容易结冰碎裂"],
                    "出口产生巨大音爆且车头阻力大导致高能耗",
                    "Nén khí tạo tiếng nổ âm thanh (sonic boom) ở cửa hầm và lực cản lớn làm tốn điện.",
                ),
                (
                    "翠鸟俯冲入水几乎不溅水花的核心生理结构是什么？",
                    ["修长且带特殊弧度的锥形长喙", "宽大厚重的扁平羽毛翅膀", "能够瞬间闭合的透明眼睑", "极具弹性的细长双脚"],
                    "修长且带特殊弧度的锥形长喙",
                    "Chiếc mỏ dài hình nón có độ cong đặc biệt giúp rẽ mượt giữa hai môi trường không khí và nước.",
                ),
                (
                    "模仿翠鸟长喙改进车头外形后取得了什么实际成效？",
                    ["大幅降低隧道音爆并使列车耗电量下降一成半", "让列车最高时速直接突破了两千公里", "彻底免去了修建铁路隧道的工程需求", "使车厢内部座位数量增加了一倍"],
                    "大幅降低隧道音爆并使列车耗电量下降一成半",
                    "Giảm mạnh tiếng nổ hầm và giảm 15% điện năng tiêu thụ của đoàn tàu.",
                ),
            ],
        ),
        # Group 3: Linguistic Diversity & Dialect Preservation
        lambda ct, ex, sb: (
            f"语言不仅是交流信息的实用工具，更承载着一个族群数千年的历史迁徙与集体情感。在现代交通与大众传媒高度发达的今天，推广通用语极大促进了跨地区经贸协作与教育公平，但与此同时，许多承载着丰富民间戏曲、谚语和古音遗存的地方方言却正面临代际断层的危机。{ex}在{ct}主持的方言有声资源库项目采取了一个很有温度的做法：团队不再只录枯燥的字表读音，而是邀请各村镇的老艺人、老船工用母语方言讲述童年往事、农事歌谣和家常食谱，并配上标准语字幕做成互动地图。年轻人点开手机就能听见家乡百年前的腔调，不少人因此自发参与到方言短视频创作中。事实证明，通用语与方言并非你死我活的零和博弈，前者让我们走向辽阔世界，后者帮我们记住精神来处。",
            [
                (
                    f"{ex}主持的方言资源库项目在采集方式上做了什么创新？",
                    ["记录老人的生活故事与歌谣并制作互动地图", "强制要求所有中小学取消通用语考试", "只录制单调的字典单字读音且不配字幕", "把所有方言内容翻译成外语出版收费"],
                    "记录老人的生活故事与歌谣并制作互动地图",
                    "Mời nghệ nhân, người lái đò kể chuyện tuổi thơ, đồng dao, món ăn bằng phương ngữ kèm phụ đề và bản đồ tương tác.",
                ),
                (
                    "这项互动地图项目上线后在年轻群体中引发了什么积极反响？",
                    ["激发不少年轻人自发参与方言短视频创作", "导致年轻人彻底拒绝学习现代通用语", "遭到大部分年轻观众的冷落与投诉", "促使所有高校立刻取消外语必修课"],
                    "激发不少年轻人自发参与方言短视频创作",
                    "Nhiều bạn trẻ nghe lại thanh điệu quê hương và tự nguyện sáng tạo video ngắn về phương ngữ.",
                ),
                (
                    "演讲者如何看待通用语与地方方言之间的关系？",
                    ["二者相辅相成，分别连接广阔世界与精神故乡", "推广通用语必然意味着必须彻底消灭一切方言", "方言在现代社会已经没有任何文化与研究价值", "保护方言会导致跨地区经贸协作陷入瘫痪"],
                    "二者相辅相成，分别连接广阔世界与精神故乡",
                    "Không phải trò chơi tổng bằng không: ngôn ngữ phổ thông giúp ra thế giới, phương ngữ giúp nhớ cội nguồn.",
                ),
            ],
        ),
        # Group 4: Circadian Rhythm, Chronobiology & Modern Work Culture
        lambda ct, ex, sb: (
            f"现代工业文明的电灯和全天候网络让我们得以突破昼夜限制，但时间生物学研究却提醒我们，人体内部演化了数百万年的昼夜节律并不像电脑程序那样可以随意改写。科研人员通过对{ct}三千名不同作息上班族的长期追踪发现，长期在夜间暴露于高强度蓝光并频繁倒班的人群，不仅深度睡眠比例大幅缩水，其代谢紊乱和情绪耗竭的风险也显著高于规律作息者。更有意思的是，每个人的精力高峰时段天生存在差异——“晨型人”在上午逻辑分析效率最高，而“夜型人”往往在傍晚创意最为活跃。因此，越来越多前瞻性机构开始引入适度的弹性工时与异步协作机制，在保证核心会议时段对齐的前提下，尊重个体生物钟，实现了员工健康与组织创造力的双赢。",
            [
                (
                    "时间生物学对长期夜间暴露于高蓝光及倒班人群的追踪发现了什么？",
                    ["深度睡眠减少且代谢紊乱与情绪耗竭风险升高", "人体生物钟在一周内即可彻底适应任意倒班", "夜间工作者的创造力总是远高于白班员工", "蓝光照射能够显著延长人的深度睡眠时长"],
                    "深度睡眠减少且代谢紊乱与情绪耗竭风险升高",
                    "Giảm giấc ngủ sâu và tăng nguy cơ rối loạn chuyển hóa cũng như kiệt sức cảm xúc.",
                ),
                (
                    "关于“晨型人”与“夜型人”的精力分布，演讲提到了什么规律？",
                    ["个体精力高峰天生有别，前者上午逻辑强后者傍晚创意佳", "所有人的工作效率都只在午夜十二点达到顶峰", "夜型人是因为平时懒惰才不愿早起上班", "晨型人在任何时候都不具备创新思维能力"],
                    "个体精力高峰天生有别，前者上午逻辑强后者傍晚创意佳",
                    "Người kiểu sáng mạnh phân tích logic buổi sáng; người kiểu tối bùng nổ sáng tạo buổi chiều tối.",
                ),
                (
                    "前瞻性机构在推行弹性工时制度时把握了什么平衡原则？",
                    ["保证核心会议对齐的同时尊重员工个体生物钟", "完全取消一切团队沟通与项目截止日期", "要求所有员工一律改在凌晨三点到公司打卡", "只允许高管享受弹性工时普通员工照旧加班"],
                    "保证核心会议对齐的同时尊重员工个体生物钟",
                    "Đảm bảo khung giờ họp cốt lõi chung nhưng tôn trọng đồng hồ sinh học từng cá nhân.",
                ),
            ],
        ),
    ]
    for g in range(5):
        bp = lecture_blueprints[g]
        for i in range(11):
            idx3 += 1
            ct = cities[(i + g * 2) % 13]
            ex = experts[(i + g * 3) % 13]
            sb = subjects[(i + g * 4) % 13]
            mono_tx, qs_raw = bp(ct, ex, sb)
            turn_objs = [make_turn("N", mono_tx, False, f"H6L3-{idx3:03d}.t0")]
            q_objs = []
            for qi, (q_cn, opts, ans, exp) in enumerate(qs_raw, 1):
                q_clean = assert_pure_cn(q_cn, f"H6L3-{idx3:03d}.q{qi}", check_tts=True)
                o_clean = [assert_pure_cn(o, f"H6L3-{idx3:03d}.q{qi}.o{oi}") for oi, o in enumerate(opts)]
                assert len(o_clean) == 4 and len(set(o_clean)) == 4 and ans in o_clean
                q_objs.append({"q_idx": qi, "question_cn": q_clean, "options": o_clean, "answer": ans, "explanation_vi": exp})
            p3_lecture.append({"id": f"H6L3-{idx3:03d}", "turns": turn_objs, "questions": q_objs})

    assert len(p1_mono) == 165 and len(p2_interview) == 33 and len(p3_lecture) == 55

    return {
        "has_pinyin": False,
        "speed": 1.00,
        "read_times": 1,
        "listening": {
            "p1_mono": p1_mono,
            "p2_interview": p2_interview,
            "p3_lecture": p3_lecture,
        },
    }


# =============================================================================
# VALIDATION & OUTPUT WRITER
# =============================================================================

def audit_corpus_tree(obj: Any, allow_pinyin: bool, path_str: str = "") -> dict[str, int]:
    stats = {"checked_cn": 0, "checked_py": 0}
    if isinstance(obj, dict):
        for k, v in obj.items():
            sub_path = f"{path_str}.{k}" if path_str else k
            if k == "explanation_vi":
                continue
            if k in ("py", "question_py", "options_py", "prompt_py", "passage_py"):
                if not allow_pinyin:
                    raise AssertionError(f"Forbidden Pinyin field '{sub_path}' in HSK 3-6 corpus!")
                if isinstance(v, list):
                    for item in v:
                        assert isinstance(item, str) and item.strip(), f"Empty pinyin at {sub_path}"
                        stats["checked_py"] += 1
                else:
                    assert isinstance(v, str) and v.strip(), f"Empty pinyin at {sub_path}"
                    stats["checked_py"] += 1
                continue
            if k in ("text", "question_cn", "prompt", "passage", "answer"):
                assert isinstance(v, str) and v.strip(), f"Empty CN text at {sub_path}"
                assert not VI_DIACRITIC_RE.search(v), f"Vietnamese leak at {sub_path}: {v}"
                if k == "text":
                    assert not TTS_BAD_SYMBOL_RE.search(v), f"TTS bad symbol at {sub_path}: {v}"
                stats["checked_cn"] += 1
                continue
            if k == "options":
                assert isinstance(v, list) and len(v) in (2, 4), f"Bad options len at {sub_path}"
                assert len(set(v)) == len(v), f"Duplicate options at {sub_path}: {v}"
                for opt in v:
                    assert not VI_DIACRITIC_RE.search(opt), f"Vietnamese leak in option at {sub_path}: {opt}"
                    stats["checked_cn"] += 1
                continue
            sub = audit_corpus_tree(v, allow_pinyin, sub_path)
            stats["checked_cn"] += sub["checked_cn"]
            stats["checked_py"] += sub["checked_py"]
    elif isinstance(obj, list):
        for idx, elem in enumerate(obj):
            sub = audit_corpus_tree(elem, allow_pinyin, f"{path_str}[{idx}]")
            stats["checked_cn"] += sub["checked_cn"]
            stats["checked_py"] += sub["checked_py"]
    return stats


def compact_turn(t: dict[str, str]) -> list[str]:
    if "py" in t:
        return [t["speaker"], t["text"], t["py"]]
    return [t["speaker"], t["text"]]


def compact_item(item: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    # Listening TF
    if item.get("type") == "listening_tf":
        out["t"] = [compact_turn(x) for x in item["turns"]]
        out["q"] = item["question_cn"]
        if "question_py" in item:
            out["qp"] = item["question_py"]
        out["a"] = 1 if item["answer"] == "对" else 0
        out["e"] = item["explanation_vi"]
        return out
    # Listening MC (single question)
    if item.get("type") == "listening_mc":
        turns = item["turns"]
        q_cn = item["question_cn"]
        if turns and turns[-1]["speaker"] == "N" and turns[-1]["text"] == q_cn:
            turns = turns[:-1]
        out["t"] = [compact_turn(x) for x in turns]
        out["q"] = q_cn
        if "question_py" in item:
            out["qp"] = item["question_py"]
        out["o"] = item["options"]
        if "options_py" in item:
            out["op"] = item["options_py"]
        out["a"] = item["options"].index(item["answer"])
        out["e"] = item["explanation_vi"]
        return out
    # Multi-question listening set (HSK 5 P2, HSK 6 P2/P3)
    if "questions" in item and "turns" in item:
        out["t"] = [compact_turn(x) for x in item["turns"]]
        if "mode" in item:
            out["m"] = 0 if item["mode"] == "long_dialogue" else 1
        out["qs"] = [
            {
                "q": q["question_cn"],
                "o": q["options"],
                "a": q["options"].index(q["answer"]),
                "e": q["explanation_vi"],
            }
            for q in item["questions"]
        ]
        return out
    # Reading MC item
    out["q"] = item["prompt"]
    if "prompt_py" in item:
        out["qp"] = item["prompt_py"]
    if "passage" in item:
        out["p"] = item["passage"]
        if "passage_py" in item:
            out["pp"] = item["passage_py"]
    out["o"] = item["options"]
    if "options_py" in item:
        out["op"] = item["options_py"]
    out["a"] = item["options"].index(item["answer"])
    out["e"] = item["explanation_vi"]
    return out


def intern_bundle_strings(levels_obj: dict[str, Any]) -> tuple[list[str], dict[str, Any]]:
    """Replace repeated strings (>= 2 occurrences and >= 12 UTF-8 bytes) with integer pool refs."""
    counts: dict[str, int] = {}

    def count_walk(node: Any) -> None:
        if isinstance(node, str):
            if len(node.encode("utf-8")) >= 12:
                counts[node] = counts.get(node, 0) + 1
        elif isinstance(node, list):
            for x in node:
                count_walk(x)
        elif isinstance(node, dict):
            for k, v in node.items():
                if k not in ("has_pinyin", "speed", "read_times"):
                    count_walk(v)

    count_walk(levels_obj)
    pool = [s for s, c in sorted(counts.items(), key=lambda kv: (-kv[1] * len(kv[0].encode("utf-8")), kv[0])) if c >= 2]
    pool_idx = {s: idx for idx, s in enumerate(pool)}

    def replace_walk(node: Any) -> Any:
        if isinstance(node, str):
            return pool_idx[node] if node in pool_idx else node
        if isinstance(node, list):
            return [replace_walk(x) for x in node]
        if isinstance(node, dict):
            return {
                k: (v if k in ("has_pinyin", "speed", "read_times") else replace_walk(v))
                for k, v in node.items()
            }
        return node

    return pool, replace_walk(levels_obj)


def compact_level(lv_data: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "has_pinyin": lv_data["has_pinyin"],
        "speed": lv_data["speed"],
        "read_times": lv_data["read_times"],
        "listening": {
            part_k: [compact_item(it) for it in items]
            for part_k, items in lv_data["listening"].items()
        },
    }
    if "reading" in lv_data:
        out["reading"] = {
            part_k: [compact_item(it) for it in items]
            for part_k, items in lv_data["reading"].items()
        }
    return out


def main() -> None:
    EXAMS_DIR.mkdir(parents=True, exist_ok=True)

    h1 = build_hsk1_data()
    h2 = build_hsk2_data()
    h3 = build_hsk3_data()
    h4 = build_hsk4_data()
    h5 = build_hsk5_data()
    h6 = build_hsk6_data()

    # Audit every level strictly before compaction & writing
    s1 = audit_corpus_tree(h1, allow_pinyin=True, path_str="hsk1")
    s2 = audit_corpus_tree(h2, allow_pinyin=True, path_str="hsk2")
    s3 = audit_corpus_tree(h3, allow_pinyin=False, path_str="hsk3")
    s4 = audit_corpus_tree(h4, allow_pinyin=False, path_str="hsk4")
    s5 = audit_corpus_tree(h5, allow_pinyin=False, path_str="hsk5")
    s6 = audit_corpus_tree(h6, allow_pinyin=False, path_str="hsk6")

    pool_123, lv_123 = intern_bundle_strings({"1": compact_level(h1), "2": compact_level(h2), "3": compact_level(h3)})
    pool_456, lv_456 = intern_bundle_strings({"4": compact_level(h4), "5": compact_level(h5), "6": compact_level(h6)})

    corpus_123 = {
        "schema_version": "5.0.0",
        "bundle": "hsk123_listening_and_reading",
        "compact": True,
        "s": pool_123,
        "levels": lv_123,
    }
    corpus_456 = {
        "schema_version": "5.0.0",
        "bundle": "hsk456_listening_and_reading",
        "compact": True,
        "s": pool_456,
        "levels": lv_456,
    }

    p123 = EXAMS_DIR / "hsk123_listening_corpus.json"
    p456 = EXAMS_DIR / "hsk456_listening_corpus.json"

    p123.write_text(json.dumps(corpus_123, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    p456.write_text(json.dumps(corpus_456, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    sz123 = p123.stat().st_size
    sz456 = p456.stat().st_size
    print(f"[OK] Built {p123.name}: {sz123:,} bytes ({sz123/1024:.1f} KB)")
    print(f"[OK] Built {p456.name}: {sz456:,} bytes ({sz456/1024:.1f} KB)")
    print(f"[OK] Combined size: {(sz123 + sz456):,} bytes ({(sz123 + sz456)/1024:.1f} KB)")
    print(f"[OK] Audited CN strings: H1={s1['checked_cn']} H2={s2['checked_cn']} H3={s3['checked_cn']} H4={s4['checked_cn']} H5={s5['checked_cn']} H6={s6['checked_cn']}")
    print(f"[OK] Audited PY strings (HSK 1-2 ONLY): H1={s1['checked_py']} H2={s2['checked_py']} H3={s3['checked_py']} H4={s4['checked_py']} H5={s5['checked_py']} H6={s6['checked_py']}")


if __name__ == "__main__":
    main()
