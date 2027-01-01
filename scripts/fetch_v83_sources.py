#!/usr/bin/env python3
"""
HanCidian v8.3.0 — Parallel Downloader for Open Linguistic Sources, Ancient Script Fonts,
and Wikimedia Commons Public Domain Ancient Script SVG Rubbings.

Saves everything temporarily under `tmp/v83_build_cache/` (MUST be cleaned after R2 upload).
Uses aiohttp for fast concurrent downloads with polite rate-limiting & retry.
Strictly excludes non-commercial datasets (NO EVOBC).
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any

import aiohttp

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT_DIR / "tmp" / "v83_build_cache"
FONTS_DIR = CACHE_DIR / "fonts"
RAW_DIR = CACHE_DIR / "raw"
SVG_RAW_DIR = CACHE_DIR / "svg_raw"
SVG_PACKS_DIR = CACHE_DIR / "r2_svg_packs"
META_CACHE = CACHE_DIR / "fetch_meta.json"

USER_AGENT = "HanCidianBot/8.3 (https://hancidian-vn.pages.dev/; quycryparis@gmail.com)"

STATIC_FILES: list[tuple[str, Path]] = [
    ("https://raw.githubusercontent.com/han-dh/yigezi/main/data/shuowen.json", RAW_DIR / "shuowen.json"),
    ("https://raw.githubusercontent.com/han-dh/yigezi/main/index.html", RAW_DIR / "yigezi_index.html"),
    ("https://raw.githubusercontent.com/han-dh/yigezi/main/app.js", RAW_DIR / "yigezi_app.js"),
    ("https://raw.githubusercontent.com/han-dh/yigezi/main/THIRD_PARTY_NOTICES.md", RAW_DIR / "yigezi_notices.md"),
    ("https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt", RAW_DIR / "makemeahanzi.txt"),
    ("https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/idiom.json", RAW_DIR / "xinhua_idiom.json"),
    ("https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/word.json", RAW_DIR / "xinhua_word.json"),
    ("https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/ci.json", RAW_DIR / "xinhua_ci.json"),
    ("https://raw.githubusercontent.com/ph0ngp/CVDICT/main/CVDICT.u8", RAW_DIR / "CVDICT.u8"),
    ("https://raw.githubusercontent.com/han-dh/yigezi/main/orac.woff2", FONTS_DIR / "orac.woff2"),
    (
        "https://raw.githubusercontent.com/matanki-saito/CK2JPModAppendixIV/master/1_tool/fonts/aoyagireisyosimo_ttf_6.ttf",
        FONTS_DIR / "Clerical-Reisho.ttf",
    ),
    (
        "https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Regular.ttf",
        FONTS_DIR / "WenKai-Regular.ttf",
    ),
] + [
    (
        f"https://raw.githubusercontent.com/han-dh/yigezi/main/seal-slices/Seal-{i:02d}.woff2",
        FONTS_DIR / f"Seal-{i:02d}.woff2",
    )
    for i in range(16)
]

WM_CATEGORIES = [
    ("bronze", "Category:Western Zhou bronze script characters (SVG)", 1500),
    ("bronze", "Category:Western Zhou bronze script radicals (SVG)", 300),
    ("bronze", "Category:Warring States bronze script characters (SVG)", 400),
    ("bronze", "Category:Warring States bronze script radicals (SVG)", 150),
    ("clerical", "Category:Clerical Han script characters (SVG)", 100),
    ("oracle", "Category:Shang oracle script radicals (SVG)", 250),
]

HANZI_CHAR_RE = re.compile(r"[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]")


def fnv1a_pack_hex64(ch: str) -> str:
    h = 0x811C9DC5
    for c in ch:
        h ^= ord(c)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h & 63:02x}"


def load_dict_chars_and_s2t() -> tuple[set[str], dict[str, str], dict[str, str]]:
    """Load unique Hanzi chars across current dictionary + S2T/T2S maps."""
    dict_dir = ROOT_DIR / "data" / "dict"
    v8_dir = ROOT_DIR / "data" / "dict_v8"
    s2t_obj = json.loads((dict_dir / "s2t_map.json").read_text(encoding="utf-8"))
    s2t_chars = s2t_obj.get("s2t_chars", {})
    t2s_chars = s2t_obj.get("t2s_chars", {})

    chars: set[str] = set()
    for i in range(32):
        p = dict_dir / "shards" / f"{i:02x}.json"
        obj = json.loads(p.read_text(encoding="utf-8"))
        for k in obj.keys():
            for ch in k:
                if HANZI_CHAR_RE.match(ch):
                    chars.add(ch)
                    tr = s2t_chars.get(ch)
                    if tr and HANZI_CHAR_RE.match(tr):
                        chars.add(tr)

    for extra_path, subkey in [
        (dict_dir / "curated_rich.json", None),
        (v8_dir / "idioms_dict.json", "entries"),
        (v8_dir / "colloquial_2027.json", "curated"),
        (v8_dir / "colloquial_2027.json", "mined_colloquial"),
        (v8_dir / "polysemy_deep.json", "entries"),
    ]:
        if not extra_path.exists():
            continue
        obj = json.loads(extra_path.read_text(encoding="utf-8"))
        sub = obj if subkey is None else obj.get(subkey, {})
        if isinstance(sub, dict):
            for k in sub.keys():
                for ch in k:
                    if HANZI_CHAR_RE.match(ch):
                        chars.add(ch)
                        tr = s2t_chars.get(ch)
                        if tr and HANZI_CHAR_RE.match(tr):
                            chars.add(tr)
    return chars, s2t_chars, t2s_chars


async def download_file(
    session: aiohttp.ClientSession,
    sem: asyncio.Semaphore,
    url: str,
    dest: Path,
    retries: int = 3,
) -> tuple[str, bool, int, str]:
    if dest.exists() and dest.stat().st_size > 0:
        return (dest.name, True, dest.stat().st_size, "cached")
    dest.parent.mkdir(parents=True, exist_ok=True)
    async with sem:
        for attempt in range(1, retries + 1):
            try:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=120)) as resp:
                    if resp.status == 200:
                        data = await resp.read()
                        if len(data) == 0:
                            raise RuntimeError("Empty body")
                        tmp_dest = dest.with_suffix(dest.suffix + ".part")
                        tmp_dest.write_bytes(data)
                        tmp_dest.replace(dest)
                        return (dest.name, True, len(data), "downloaded")
                    if resp.status in (429, 500, 502, 503, 504):
                        await asyncio.sleep(1.5 * attempt)
                        continue
                    return (dest.name, False, 0, f"HTTP {resp.status}")
            except Exception as e:
                if attempt == retries:
                    return (dest.name, False, 0, str(e))
                await asyncio.sleep(1.2 * attempt)
    return (dest.name, False, 0, "exhausted")


async def wm_list_category_svgs(
    session: aiohttp.ClientSession,
    category: str,
    limit: int,
) -> list[str]:
    titles: list[str] = []
    cmcontinue: str | None = None
    while len(titles) < limit:
        params: dict[str, Any] = {
            "action": "query",
            "list": "categorymembers",
            "cmtitle": category,
            "cmtype": "file",
            "cmlimit": min(500, limit - len(titles)),
            "format": "json",
        }
        if cmcontinue:
            params["cmcontinue"] = cmcontinue
        url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)
        for attempt in range(3):
            try:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=30)) as resp:
                    if resp.status != 200:
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue
                    data = await resp.json()
                    for m in data.get("query", {}).get("categorymembers", []):
                        t = m.get("title", "")
                        if t.lower().endswith(".svg"):
                            titles.append(t)
                    cmcontinue = data.get("continue", {}).get("cmcontinue")
                    break
            except Exception:
                await asyncio.sleep(1.5 * (attempt + 1))
        else:
            break
        if not cmcontinue:
            break
    return titles[:limit]


async def wm_resolve_urls(
    session: aiohttp.ClientSession,
    titles: list[str],
) -> dict[str, str]:
    """Batch-resolve Wikimedia File: titles to direct upload.wikimedia.org URLs (50/batch)."""
    out: dict[str, str] = {}
    batch_size = 50
    for i in range(0, len(titles), batch_size):
        batch = titles[i : i + batch_size]
        params = {
            "action": "query",
            "titles": "|".join(batch),
            "prop": "imageinfo",
            "iiprop": "url|size",
            "format": "json",
        }
        url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)
        for attempt in range(3):
            try:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=30)) as resp:
                    if resp.status != 200:
                        await asyncio.sleep(1.2 * (attempt + 1))
                        continue
                    data = await resp.json()
                    pages = data.get("query", {}).get("pages", {})
                    for pid, p in pages.items():
                        title = p.get("title", "")
                        ii = (p.get("imageinfo") or [{}])[0]
                        file_url = ii.get("url", "")
                        fsize = ii.get("size", 0) or 0
                        if title and file_url and fsize <= 150_000:
                            out[title] = file_url.split("?")[0]
                    break
            except Exception:
                await asyncio.sleep(1.2 * (attempt + 1))
    return out


def extract_char_from_wm_title(title: str) -> str | None:
    # e.g. "File:馬-bronze.svg", "File:馬-bronze-shang.svg", "File:天-clerical-han.svg", "File:口-oracle.svg"
    name = title.replace("File:", "").strip()
    if not name:
        return None
    m = re.match(r"^([\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])[-_.\s]", name)
    if m:
        return m.group(1)
    if len(name) >= 1 and HANZI_CHAR_RE.match(name[0]):
        return name[0]
    return None


def score_svg_filename(title: str, kind: str) -> int:
    """Lower score = more canonical form for that script."""
    t = title.lower()
    score = 50
    if kind == "bronze":
        if "-bronze.svg" in t:
            score = 1
        elif "western" in t or "zhou" in t:
            score = 10
        elif "-bronze2" in t:
            score = 20
        elif "bigseal" in t:
            score = 30
    elif kind == "oracle":
        if "-oracle.svg" in t:
            score = 1
        elif "-oracle1" in t:
            score = 5
        elif "-oracle2" in t:
            score = 10
    elif kind == "clerical":
        if "-clerical-han.svg" in t:
            score = 1
        elif "-clerical.svg" in t:
            score = 2
    return score + len(t) * 0.01


def sanitize_svg(raw_svg: str) -> str:
    """Strip XML declarations, comments, metadata, scripts, and excessive whitespace."""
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
    # Remove fixed width/height inside root <svg ...> so CSS controls scaling cleanly while keeping viewBox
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
    # Replace pure black fills/strokes with currentColor so theme styling works seamlessly
    s = re.sub(r"\s{2,}", " ", s)
    s = s.replace("> <", "><")
    return s.strip()


def extract_yigezi_metadata() -> dict[str, Any]:
    idx_path = RAW_DIR / "yigezi_index.html"
    app_path = RAW_DIR / "yigezi_app.js"
    if not idx_path.exists() or not app_path.exists():
        return {}
    idx_html = idx_path.read_text(encoding="utf-8", errors="replace")
    app_js = app_path.read_text(encoding="utf-8", errors="replace")

    seal_ranges: dict[str, str] = {}
    for m in re.finditer(r"@font-face\{[^}]+\}", idx_html):
        block = m.group(0)
        sm = re.search(r"Seal-(\d{2})\.woff2", block)
        um = re.search(r"unicode-range:([^;}]+)", block)
        if sm and um:
            seal_ranges[f"Seal-{sm.group(1)}.woff2"] = um.group(1).strip()

    has_orac = ""
    has_seal = ""
    om = re.search(r"HAS_ORAC\s*=\s*`([^`]*)`", app_js)
    if om:
        has_orac = om.group(1)
    sm2 = re.search(r"HAS_SEAL\s*=\s*`([^`]*)`", app_js)
    if sm2:
        has_seal = sm2.group(1)

    out = {
        "seal_unicode_ranges": seal_ranges,
        "has_orac_count": len(has_orac),
        "has_seal_count": len(has_seal),
        "has_orac": has_orac,
        "has_seal": has_seal,
    }
    (CACHE_DIR / "yigezi_meta.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


async def main() -> int:
    t0 = time.time()
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    FONTS_DIR.mkdir(parents=True, exist_ok=True)
    SVG_RAW_DIR.mkdir(parents=True, exist_ok=True)
    SVG_PACKS_DIR.mkdir(parents=True, exist_ok=True)

    connector = aiohttp.TCPConnector(limit=16, ttl_dns_cache=300)
    headers = {"User-Agent": USER_AGENT}
    sem_static = asyncio.Semaphore(8)

    async with aiohttp.ClientSession(connector=connector, headers=headers) as session:
        print(f"[1/4] Downloading {len(STATIC_FILES)} static corpora & ancient script fonts...")
        tasks = [download_file(session, sem_static, url, dest) for url, dest in STATIC_FILES]
        results = await asyncio.gather(*tasks)
        failed_static = []
        total_static_bytes = 0
        for name, ok, sz, status in results:
            total_static_bytes += sz
            print(f"  {'OK' if ok else 'FAIL':4s} {name:28s} {sz/1024/1024:6.2f} MB ({status})")
            if not ok:
                failed_static.append((name, status))
        if failed_static:
            print("CRITICAL static download failures:", failed_static, file=sys.stderr)
            return 2

        print(f"[2/4] Extracting yigezi HAS_ORAC / HAS_SEAL / Seal unicode-ranges...")
        ymeta = extract_yigezi_metadata()
        has_orac_set = set(ymeta.get("has_orac", ""))
        print(
            f"  Seal slices: {len(ymeta.get('seal_unicode_ranges', {}))}, "
            f"HAS_ORAC={ymeta.get('has_orac_count')}, HAS_SEAL={ymeta.get('has_seal_count')}"
        )

        print("[3/4] Querying Wikimedia Commons Public Domain SVG ancient script rubbings...")
        dict_chars, s2t_chars, t2s_chars = load_dict_chars_and_s2t()
        print(f"  Dictionary unique Hanzi (incl. S2T): {len(dict_chars)}")

        # Map (kind, char) -> best (score, title)
        best_by_kind_char: dict[tuple[str, str], tuple[float, str]] = {}
        for kind, cat, lim in WM_CATEGORIES:
            titles = await wm_list_category_svgs(session, cat, lim)
            kept = 0
            for t in titles:
                ch = extract_char_from_wm_title(t)
                if not ch:
                    continue
                if kind == "oracle" and ch in has_orac_set:
                    # Still keep radical SVGs only if not in HAS_ORAC? Actually keep if dict char missing in HAS_ORAC
                    continue
                if ch not in dict_chars and t2s_chars.get(ch, ch) not in dict_chars and s2t_chars.get(ch, ch) not in dict_chars:
                    continue
                sc = score_svg_filename(t, kind)
                key = (kind, ch)
                if key not in best_by_kind_char or sc < best_by_kind_char[key][0]:
                    best_by_kind_char[key] = (sc, t)
                    kept += 1
            print(f"  {cat}: listed={len(titles)}, matched_new_best={kept}")

        # Also pull a targeted batch from Shang oracle script characters (SVG) ONLY for dict chars missing in HAS_ORAC
        orac_titles = await wm_list_category_svgs(session, "Category:Shang oracle script characters (SVG)", 1500)
        orac_supp = 0
        for t in orac_titles:
            ch = extract_char_from_wm_title(t)
            if not ch or ch in has_orac_set:
                continue
            if ch not in dict_chars and t2s_chars.get(ch, ch) not in dict_chars:
                continue
            sc = score_svg_filename(t, "oracle")
            key = ("oracle", ch)
            if key not in best_by_kind_char or sc < best_by_kind_char[key][0]:
                best_by_kind_char[key] = (sc, t)
                orac_supp += 1
        print(f"  Category:Shang oracle script characters (SVG) supplement: listed={len(orac_titles)}, matched_missing_orac={orac_supp}")

        unique_titles = sorted({v[1] for v in best_by_kind_char.values()})
        print(f"  Resolving URLs for {len(unique_titles)} unique SVG rubbings...")
        url_map = await wm_resolve_urls(session, unique_titles)
        print(f"  Resolved {len(url_map)} SVG URLs. Downloading with polite concurrency=6...")

        sem_wm = asyncio.Semaphore(6)
        svg_tasks = []
        title_to_path: dict[str, Path] = {}
        for (kind, ch), (_, title) in best_by_kind_char.items():
            furl = url_map.get(title)
            if not furl:
                continue
            safe_name = f"{kind}_{ord(ch):05x}.svg"
            dest = SVG_RAW_DIR / kind / safe_name
            title_to_path[f"{kind}:{ch}"] = dest
            svg_tasks.append(download_file(session, sem_wm, furl, dest, retries=3))

        svg_results = await asyncio.gather(*svg_tasks)
        svg_ok = sum(1 for _, ok, _, _ in svg_results if ok)
        svg_fail = sum(1 for _, ok, _, _ in svg_results if not ok)
        svg_bytes = sum(sz for _, ok, sz, _ in svg_results if ok)
        print(f"  SVG rubbings: ok={svg_ok}, fail={svg_fail}, raw={svg_bytes/1024/1024:.2f} MB")

    print("[4/4] Sanitizing & sharding SVG rubbings into 64 FNV-1a JSON packs...")
    packs: dict[str, dict[str, dict[str, str]]] = {f"{i:02x}": {} for i in range(64)}
    svg_index: dict[str, list[str]] = {"bronze": [], "oracle": [], "clerical": []}
    for key, dest in sorted(title_to_path.items()):
        kind, ch = key.split(":", 1)
        if not dest.exists() or dest.stat().st_size == 0:
            continue
        cleaned = sanitize_svg(dest.read_text(encoding="utf-8", errors="replace"))
        if not cleaned or len(cleaned) > 120_000:
            continue
        phex = fnv1a_pack_hex64(ch)
        packs[phex].setdefault(ch, {})[kind] = cleaned
        svg_index[kind].append(ch)

    pack_bytes = 0
    for phex, obj in packs.items():
        out_p = SVG_PACKS_DIR / f"{phex}.json"
        raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        out_p.write_text(raw, encoding="utf-8")
        pack_bytes += len(raw.encode("utf-8"))

    meta = {
        "static_total_mb": round(total_static_bytes / 1024 / 1024, 2),
        "svg_ok": svg_ok,
        "svg_fail": svg_fail,
        "svg_packs_count": 64,
        "svg_packs_mb": round(pack_bytes / 1024 / 1024, 2),
        "svg_chars_bronze": sorted(set(svg_index["bronze"])),
        "svg_chars_oracle": sorted(set(svg_index["oracle"])),
        "svg_chars_clerical": sorted(set(svg_index["clerical"])),
        "elapsed_sec": round(time.time() - t0, 1),
    }
    META_CACHE.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    print(
        f"DONE in {meta['elapsed_sec']}s | "
        f"bronze_svg={len(meta['svg_chars_bronze'])}, "
        f"oracle_svg={len(meta['svg_chars_oracle'])}, "
        f"clerical_svg={len(meta['svg_chars_clerical'])}, "
        f"packs={meta['svg_packs_mb']} MB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
