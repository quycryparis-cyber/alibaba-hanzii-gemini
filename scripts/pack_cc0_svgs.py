#!/usr/bin/env python3
"""
HanCidian v8.3.0 — Fast Local Packer for CC0/CC-BY Ancient Script SVGs (`hanzi-glyphs-svg`)
and `yigezi_meta.json` extraction. Pure Python 3.12 stdlib.

Builds:
  - tmp/v83_build_cache/yigezi_meta.json
  - tmp/v83_build_cache/r2_svg_packs/00.json .. 3f.json (64 FNV-1a shards)
  - tmp/v83_build_cache/fetch_meta.json
"""

from __future__ import annotations

import csv
import json
import re
import time
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
DICT_DIR = ROOT_DIR / "data" / "dict"
V8_DIR = ROOT_DIR / "data" / "dict_v8"
CACHE_DIR = ROOT_DIR / "tmp" / "v83_build_cache"
RAW_DIR = CACHE_DIR / "raw"
GLYPHS_DIR = CACHE_DIR / "hanzi-glyphs-svg" / "glyphs"
SVG_PACKS_DIR = CACHE_DIR / "r2_svg_packs"

HANZI_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")


def fnv1a_pack_hex64(ch: str) -> str:
    h = 0x811C9DC5
    for c in ch:
        h ^= ord(c)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h & 63:02x}"


def load_dict_chars() -> tuple[set[str], dict[str, str], dict[str, str]]:
    s2t_obj = json.loads((DICT_DIR / "s2t_map.json").read_text(encoding="utf-8"))
    s2t_chars = s2t_obj.get("s2t_chars", {})
    t2s_chars = s2t_obj.get("t2s_chars", {})
    chars: set[str] = set()
    for i in range(32):
        obj = json.loads((DICT_DIR / "shards" / f"{i:02x}.json").read_text(encoding="utf-8"))
        for k in obj.keys():
            for ch in k:
                if HANZI_RE.match(ch):
                    chars.add(ch)
                    tr = s2t_chars.get(ch)
                    if tr and HANZI_RE.match(tr):
                        chars.add(tr)
    for ep, sk in [
        (DICT_DIR / "curated_rich.json", None),
        (V8_DIR / "idioms_dict.json", "entries"),
        (V8_DIR / "colloquial_2027.json", "curated"),
        (V8_DIR / "colloquial_2027.json", "mined_colloquial"),
        (V8_DIR / "polysemy_deep.json", "entries"),
    ]:
        if not ep.exists():
            continue
        obj = json.loads(ep.read_text(encoding="utf-8"))
        sub = obj if sk is None else obj.get(sk, {})
        if isinstance(sub, dict):
            for k in sub.keys():
                for ch in k:
                    if HANZI_RE.match(ch):
                        chars.add(ch)
                        tr = s2t_chars.get(ch)
                        if tr and HANZI_RE.match(tr):
                            chars.add(tr)
    return chars, s2t_chars, t2s_chars


def extract_yigezi_metadata() -> dict[str, Any]:
    idx_html = (RAW_DIR / "yigezi_index.html").read_text(encoding="utf-8", errors="replace")
    app_js = (RAW_DIR / "yigezi_app.js").read_text(encoding="utf-8", errors="replace")
    seal_ranges: dict[str, str] = {}
    for m in re.finditer(r"@font-face\{[^}]+\}", idx_html):
        block = m.group(0)
        sm = re.search(r"Seal-(\d{2})\.woff2", block)
        um = re.search(r"unicode-range:([^;}]+)", block)
        if sm and um:
            seal_ranges[f"Seal-{sm.group(1)}.woff2"] = um.group(1).strip()
    om = re.search(r"HAS_ORAC\s*=\s*`([^`]*)`", app_js)
    sm2 = re.search(r"HAS_SEAL\s*=\s*`([^`]*)`", app_js)
    has_orac = om.group(1) if om else ""
    has_seal = sm2.group(1) if sm2 else ""
    out = {
        "seal_unicode_ranges": seal_ranges,
        "has_orac_count": len(has_orac),
        "has_seal_count": len(has_seal),
        "has_orac": has_orac,
        "has_seal": has_seal,
    }
    (CACHE_DIR / "yigezi_meta.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


def sanitize_svg(raw_svg: str) -> str:
    s = raw_svg.strip()
    s = re.sub(r"<\?xml[^>]*\?>", "", s, flags=re.IGNORECASE)
    s = re.sub(r"<!DOCTYPE[^>]*>", "", s, flags=re.IGNORECASE)
    s = re.sub(r"<!--.*?-->", "", s, flags=re.DOTALL)
    s = re.sub(r"<metadata\b[^>]*>.*?</metadata>", "", s, flags=re.DOTALL | re.IGNORECASE)
    s = re.sub(r"<script\b[^>]*>.*?</script>", "", s, flags=re.DOTALL | re.IGNORECASE)
    s = re.sub(r"<style\b[^>]*>.*?</style>", "", s, flags=re.DOTALL | re.IGNORECASE)
    s = re.sub(r"\s+on[a-z]+\s*=\s*(['\"]).*?\1", "", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"\s+xmlns:(?:dc|cc|rdf|sodipodi|inkscape)\s*=\s*(['\"]).*?\1", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+(?:sodipodi|inkscape):[a-zA-Z-]+\s*=\s*(['\"]).*?\1", "", s, flags=re.IGNORECASE)
    m = re.search(r"<svg\b.*</svg>", s, flags=re.DOTALL | re.IGNORECASE)
    if not m:
        return ""
    s = m.group(0)

    def _clean_root(match: re.Match[str]) -> str:
        tag = match.group(0)
        if "viewBox" not in tag and "viewbox" not in tag:
            wm = re.search(r'\bwidth\s*=\s*["\']([0-9.]+)', tag)
            hm = re.search(r'\bheight\s*=\s*["\']([0-9.]+)', tag)
            if wm and hm:
                tag = tag[:-1] + f' viewBox="0 0 {wm.group(1)} {hm.group(1)}">'
        tag = re.sub(r'\s+(?:width|height)\s*=\s*["\'][^"\']*["\']', "", tag)
        tag = re.sub(r'\s+id\s*=\s*["\'][^"\']*["\']', "", tag)
        return tag

    s = re.sub(r"<svg\b[^>]*>", _clean_root, s, count=1, flags=re.IGNORECASE)
    s = re.sub(r"\s{2,}", " ", s).replace("> <", "><").strip()
    return s


def score_row(kind: str, row: dict[str, str]) -> int:
    period = row.get("period", "")
    conf = row.get("identity_confidence", "")
    src = row.get("source_book", "")
    sc = 100
    if kind == "bronze":
        if "西周早期" in period:
            sc = 10
        elif "西周中期" in period:
            sc = 15
        elif "西周" in period:
            sc = 20
        elif "商" in period:
            sc = 25
        elif "春秋" in period:
            sc = 35
        elif "戰國" in period or "战国" in period:
            sc = 45
        if src:
            sc -= 3
    elif kind == "oracle":
        # Prefer zdic CC0 rubbings (no char_form) or high-confidence JGW
        if not row.get("char_form"):
            sc = 15
        elif conf == "high":
            sc = 25
        elif conf == "medium":
            sc = 50
        else:
            sc = 80
        if "合" in row.get("source_number", "") or "賓" in period:
            sc -= 5
    elif kind == "clerical":
        if "東漢" in period or "东汉" in period:
            sc = 15
        elif "西漢" in period or "西汉" in period:
            sc = 20
        elif "漢" in period or "汉" in period:
            sc = 25
        elif "秦" in period:
            sc = 30
        if src:
            sc -= 3
    return sc


def main() -> int:
    t0 = time.time()
    ymeta = extract_yigezi_metadata()
    print(f"[1/3] Extracted yigezi_meta: seals={len(ymeta['seal_unicode_ranges'])}, orac={ymeta['has_orac_count']}, seal={ymeta['has_seal_count']}")

    dict_chars, s2t_chars, t2s_chars = load_dict_chars()
    print(f"[2/3] Dictionary unique Hanzi (incl. S2T): {len(dict_chars)}")

    packs: dict[str, dict[str, dict[str, str]]] = {f"{i:02x}": {} for i in range(64)}
    chosen_counts: dict[str, int] = {}
    svg_chars: dict[str, list[str]] = {}

    for kind in ("bronze", "oracle", "clerical"):
        idx_path = GLYPHS_DIR / kind / "index.csv"
        best: dict[str, tuple[int, Path]] = {}
        with idx_path.open("r", encoding="utf-8", errors="replace", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                ch = (row.get("modern_char") or "").strip()
                fname = (row.get("file") or "").strip()
                if not ch or len(ch) != 1 or not fname:
                    continue
                if ch not in dict_chars and t2s_chars.get(ch, ch) not in dict_chars and s2t_chars.get(ch, ch) not in dict_chars:
                    continue
                svg_file = GLYPHS_DIR / kind / fname
                if not svg_file.exists():
                    continue
                sc = score_row(kind, row)
                if ch not in best or sc < best[ch][0]:
                    best[ch] = (sc, svg_file)
                # Also map simplified twin if not already mapped with better score
                sim_c = t2s_chars.get(ch, ch)
                if sim_c != ch and sim_c in dict_chars:
                    if sim_c not in best or sc + 5 < best[sim_c][0]:
                        best[sim_c] = (sc + 5, svg_file)

        kept = []
        for ch, (_sc, svg_file) in best.items():
            cleaned = sanitize_svg(svg_file.read_text(encoding="utf-8", errors="replace"))
            if not cleaned or len(cleaned) > 40_000:
                continue
            phex = fnv1a_pack_hex64(ch)
            packs[phex].setdefault(ch, {})[kind] = cleaned
            kept.append(ch)
        chosen_counts[kind] = len(kept)
        svg_chars[kind] = sorted(set(kept))
        print(f"  {kind:10s} -> {len(kept)} unique chars packed")

    SVG_PACKS_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0
    max_pack_bytes = 0
    for phex, obj in packs.items():
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        (SVG_PACKS_DIR / f"{phex}.json").write_text(raw, encoding="utf-8")
        blen = len(raw.encode("utf-8"))
        total_bytes += blen
        max_pack_bytes = max(max_pack_bytes, blen)

    meta = {
        "source": "changweihua/hanzi-glyphs-svg (CC0 1.0 + Zenodo JGW CC BY 4.0)",
        "svg_packs_count": 64,
        "svg_packs_mb": round(total_bytes / 1024 / 1024, 2),
        "max_pack_mb": round(max_pack_bytes / 1024 / 1024, 2),
        "svg_chars_bronze": svg_chars["bronze"],
        "svg_chars_oracle": svg_chars["oracle"],
        "svg_chars_clerical": svg_chars["clerical"],
        "elapsed_sec": round(time.time() - t0, 1),
    }
    (CACHE_DIR / "fetch_meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    print(
        f"[3/3] DONE in {meta['elapsed_sec']}s | packs={meta['svg_packs_mb']} MB (max {meta['max_pack_mb']} MB) | "
        f"bronze={len(svg_chars['bronze'])}, oracle={len(svg_chars['oracle'])}, clerical={len(svg_chars['clerical'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
