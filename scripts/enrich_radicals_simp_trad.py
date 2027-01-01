#!/usr/bin/env python3
"""
Enrich `data/dict/radicals.json` with full Simplified & Traditional Kangxi Radical metadata.

Zero-Wipe guarantee:
- Preserves 100% of existing keys on every radical (`r`, `py`, `hv`, `vi`, `strokes`)
  and 100% of the existing `chars` map.
- Adds official Kangxi number (`no`: 1..214), Traditional & PRC Simplified forms
  (`r_trad`, `r_simp`), Traditional & Simplified stroke counts (`strokes_trad`, `strokes_simp`),
  positional variants (`variants_trad`, `variants_simp`), and `has_simp_diff` boolean.

Usage:
  python scripts/enrich_radicals_simp_trad.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
RADICALS_PATH = REPO_ROOT / "data" / "dict" / "radicals.json"

# Official PRC Simplified & positional variant specifications keyed by canonical Kangxi radical (`r`).
# Schema:
#   r_trad: {
#     "r_simp": str (defaults to r_trad),
#     "strokes_simp": int (defaults to strokes_trad),
#     "variants_trad": list[str],
#     "variants_simp": list[str],
#     "has_simp_diff": bool (defaults to auto-computed),
#   }
RADICAL_SPECS: dict[str, dict[str, Any]] = {
    # 1–3 strokes (shared positional variants)
    "乙": {"variants_trad": ["乚", "乛"], "variants_simp": ["乚", "乛"]},
    "人": {"variants_trad": ["亻", "𠆢"], "variants_simp": ["亻", "𠆢"]},
    "八": {"variants_trad": ["丷"], "variants_simp": ["丷"]},
    "刀": {"variants_trad": ["刂", "⺈"], "variants_simp": ["刂", "⺈"]},
    "卩": {"variants_trad": ["㔾"], "variants_simp": ["㔾"]},
    "小": {"variants_trad": ["⺌", "⺍"], "variants_simp": ["⺌", "⺍"]},
    "尢": {"variants_trad": ["尣", "兀"], "variants_simp": ["尣", "兀"]},
    "巛": {"variants_trad": ["川", "巜"], "variants_simp": ["川", "巜"]},
    "彐": {"variants_trad": ["彑", "⺕"], "variants_simp": ["彑", "⺕"]},

    # 4 strokes
    "心": {"variants_trad": ["忄", "⺗"], "variants_simp": ["忄", "⺗"]},
    "戶": {
        "r_simp": "户",
        "strokes_simp": 4,
        "variants_trad": ["戸"],
        "variants_simp": ["户"],
        "has_simp_diff": True,
    },
    "手": {"variants_trad": ["扌", "龵"], "variants_simp": ["扌", "龵"]},
    "攴": {"variants_trad": ["攵"], "variants_simp": ["攵"]},
    "无": {"variants_trad": ["旡"], "variants_simp": ["旡"]},
    "歹": {"variants_trad": ["歺"], "variants_simp": ["歺"]},
    "毋": {"variants_trad": ["母", "⺟"], "variants_simp": ["母", "⺟"]},
    "水": {"variants_trad": ["氵", "氺"], "variants_simp": ["氵", "氺"]},
    "火": {"variants_trad": ["灬"], "variants_simp": ["灬"]},
    "爪": {"variants_trad": ["爫", "⺤"], "variants_simp": ["爫", "⺤"]},
    "爿": {
        "r_simp": "爿",
        "strokes_simp": 3,
        "variants_trad": ["爿"],
        "variants_simp": ["丬"],
        "has_simp_diff": True,
    },
    "牛": {"variants_trad": ["牜", "⺧"], "variants_simp": ["牜", "⺧"]},
    "犬": {"variants_trad": ["犭"], "variants_simp": ["犭"]},

    # 5 strokes
    "玉": {"variants_trad": ["王", "⺩"], "variants_simp": ["王", "⺩"]},
    "疋": {"variants_trad": ["⺪"], "variants_simp": ["⺪"]},
    "示": {"variants_trad": ["礻"], "variants_simp": ["礻"]},

    # 6 strokes
    "竹": {"variants_trad": ["⺮"], "variants_simp": ["⺮"]},
    "糸": {
        "r_simp": "糸",
        "strokes_simp": 3,
        "variants_trad": ["糹"],
        "variants_simp": ["纟"],
        "has_simp_diff": True,
    },
    "网": {"variants_trad": ["罒", "⺲", "罓"], "variants_simp": ["罒", "⺲"], "has_simp_diff": False},
    "羊": {"variants_trad": ["⺶", "⺷"], "variants_simp": ["⺶", "⺷"]},
    "老": {"variants_trad": ["耂"], "variants_simp": ["耂"]},
    "聿": {"variants_trad": ["⺻", "肀"], "variants_simp": ["⺻", "肀"]},
    "肉": {"variants_trad": ["⺼", "月"], "variants_simp": ["⺼", "月"]},
    "艸": {
        "r_simp": "艸",
        "strokes_simp": 3,
        "variants_trad": ["艹", "⺾", "⺿"],
        "variants_simp": ["艹"],
        "has_simp_diff": True,
    },
    "衣": {"variants_trad": ["衤"], "variants_simp": ["衤"]},
    "襾": {"variants_trad": ["西", "覀"], "variants_simp": ["西", "覀"]},

    # 7 strokes
    "見": {
        "r_simp": "见",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["见"],
        "has_simp_diff": True,
    },
    "言": {
        "r_simp": "言",
        "strokes_simp": 2,
        "variants_trad": ["訁"],
        "variants_simp": ["讠"],
        "has_simp_diff": True,
    },
    "貝": {
        "r_simp": "贝",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["贝"],
        "has_simp_diff": True,
    },
    "足": {"variants_trad": ["⻊"], "variants_simp": ["⻊"]},
    "車": {
        "r_simp": "车",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["车"],
        "has_simp_diff": True,
    },
    "辵": {
        "r_simp": "辵",
        "strokes_simp": 3,
        "variants_trad": ["辶", "⻌", "⻍"],
        "variants_simp": ["辶"],
        "has_simp_diff": True,
    },
    "邑": {"variants_trad": ["阝"], "variants_simp": ["阝"]},

    # 8 strokes
    "金": {
        "r_simp": "金",
        "strokes_simp": 5,
        "variants_trad": ["釒"],
        "variants_simp": ["钅"],
        "has_simp_diff": True,
    },
    "長": {
        "r_simp": "长",
        "strokes_simp": 4,
        "variants_trad": ["镸"],
        "variants_simp": ["长"],
        "has_simp_diff": True,
    },
    "門": {
        "r_simp": "门",
        "strokes_simp": 3,
        "variants_trad": [],
        "variants_simp": ["门"],
        "has_simp_diff": True,
    },
    "阜": {"variants_trad": ["阝"], "variants_simp": ["阝"]},
    "隶": {"variants_trad": ["隸"], "variants_simp": ["隶"], "has_simp_diff": True},
    "青": {"variants_trad": ["靑"], "variants_simp": ["青"], "has_simp_diff": False},

    # 9 strokes
    "面": {"variants_trad": ["靣"], "variants_simp": ["面"], "has_simp_diff": False},
    "韋": {
        "r_simp": "韦",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["韦"],
        "has_simp_diff": True,
    },
    "頁": {
        "r_simp": "页",
        "strokes_simp": 6,
        "variants_trad": [],
        "variants_simp": ["页"],
        "has_simp_diff": True,
    },
    "風": {
        "r_simp": "风",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["风"],
        "has_simp_diff": True,
    },
    "飛": {
        "r_simp": "飞",
        "strokes_simp": 3,
        "variants_trad": [],
        "variants_simp": ["飞"],
        "has_simp_diff": True,
    },
    "食": {
        "r_simp": "食",
        "strokes_simp": 3,
        "variants_trad": ["飠", "𩙿"],
        "variants_simp": ["饣"],
        "has_simp_diff": True,
    },

    # 10 strokes
    "馬": {
        "r_simp": "马",
        "strokes_simp": 3,
        "variants_trad": [],
        "variants_simp": ["马"],
        "has_simp_diff": True,
    },
    "鬥": {
        "r_simp": "斗",
        "strokes_simp": 4,
        "variants_trad": [],
        "variants_simp": ["斗"],
        "has_simp_diff": True,
    },

    # 11 strokes
    "魚": {
        "r_simp": "鱼",
        "strokes_simp": 8,
        "variants_trad": [],
        "variants_simp": ["鱼"],
        "has_simp_diff": True,
    },
    "鳥": {
        "r_simp": "鸟",
        "strokes_simp": 5,
        "variants_trad": [],
        "variants_simp": ["鸟"],
        "has_simp_diff": True,
    },
    "鹵": {
        "r_simp": "卤",
        "strokes_simp": 7,
        "variants_trad": [],
        "variants_simp": ["卤"],
        "has_simp_diff": True,
    },
    "麥": {
        "r_simp": "麦",
        "strokes_simp": 7,
        "variants_trad": [],
        "variants_simp": ["麦"],
        "has_simp_diff": True,
    },

    # 12 strokes
    "黃": {
        "r_simp": "黄",
        "strokes_simp": 11,
        "variants_trad": [],
        "variants_simp": ["黄"],
        "has_simp_diff": True,
    },

    # 13 strokes
    "黽": {
        "r_simp": "黾",
        "strokes_simp": 8,
        "variants_trad": [],
        "variants_simp": ["黾"],
        "has_simp_diff": True,
    },

    # 14–17 strokes
    "齊": {
        "r_simp": "齐",
        "strokes_simp": 6,
        "variants_trad": [],
        "variants_simp": ["齐"],
        "has_simp_diff": True,
    },
    "齒": {
        "r_simp": "齿",
        "strokes_simp": 8,
        "variants_trad": [],
        "variants_simp": ["齿"],
        "has_simp_diff": True,
    },
    "龍": {
        "r_simp": "龙",
        "strokes_simp": 5,
        "variants_trad": [],
        "variants_simp": ["龙"],
        "has_simp_diff": True,
    },
    "龜": {
        "r_simp": "龟",
        "strokes_simp": 7,
        "variants_trad": [],
        "variants_simp": ["龟"],
        "has_simp_diff": True,
    },
    "龠": {
        "r_simp": "龠",
        "strokes_simp": 17,
        "variants_trad": [],
        "variants_simp": [],
        "has_simp_diff": False,
    },
}


def dedupe_list(items: list[str]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        s = str(item or "").strip()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def enrich_radicals(path: Path = RADICALS_PATH) -> dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Missing radicals database: {path}")

    with path.open("r", encoding="utf-8") as fh:
        payload = json.load(fh)

    radicals = payload.get("radicals")
    if not isinstance(radicals, list) or len(radicals) != 214:
        raise ValueError(f"Expected exactly 214 radicals, found {len(radicals) if isinstance(radicals, list) else 'non-list'}")

    chars = payload.get("chars")
    if not isinstance(chars, dict):
        raise ValueError("Missing or invalid `chars` map in radicals.json")

    enriched_radicals: list[dict[str, Any]] = []
    diff_count = 0
    variant_count = 0

    for idx, orig in enumerate(radicals, start=1):
        r_trad = str(orig["r"]).strip()
        strokes_trad = int(orig["strokes"])
        spec = RADICAL_SPECS.get(r_trad, {})

        r_simp = str(spec.get("r_simp") or r_trad).strip()
        strokes_simp = int(spec.get("strokes_simp") or strokes_trad)
        variants_trad = dedupe_list(list(spec.get("variants_trad", [])))
        variants_simp = dedupe_list(list(spec.get("variants_simp", [])))

        if "has_simp_diff" in spec:
            has_simp_diff = bool(spec["has_simp_diff"])
        else:
            has_simp_diff = (
                r_simp != r_trad
                or strokes_simp != strokes_trad
                or variants_simp != variants_trad
            )

        if has_simp_diff:
            diff_count += 1
        if variants_trad or variants_simp:
            variant_count += 1

        # Preserve 100% of existing keys (`r`, `py`, `hv`, `vi`, `strokes`) and any extra fields
        entry = dict(orig)
        entry["no"] = idx
        entry["r_trad"] = r_trad
        entry["r_simp"] = r_simp
        entry["strokes_trad"] = strokes_trad
        entry["strokes_simp"] = strokes_simp
        entry["variants_trad"] = variants_trad
        entry["variants_simp"] = variants_simp
        entry["has_simp_diff"] = has_simp_diff
        enriched_radicals.append(entry)

    payload["radicals"] = enriched_radicals
    # Write compact UTF-8 JSON (matching original file style)
    tmp_path = path.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8", newline="\n") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
    tmp_path.replace(path)

    return {
        "total_radicals": len(enriched_radicals),
        "has_simp_diff_count": diff_count,
        "with_variants_count": variant_count,
        "total_chars": len(chars),
    }


def main() -> int:
    stats = enrich_radicals(RADICALS_PATH)
    print(
        f"[OK] Enriched {RADICALS_PATH}: "
        f"{stats['total_radicals']} radicals "
        f"({stats['has_simp_diff_count']} Simplified/Traditional diff, "
        f"{stats['with_variants_count']} with variants), "
        f"{stats['total_chars']} chars preserved."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
