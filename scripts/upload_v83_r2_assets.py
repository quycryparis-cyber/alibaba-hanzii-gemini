#!/usr/bin/env python3
"""
HanCidian v8.3.0 — Upload Ancient Script Fonts (WOFF2/TTF) & 64 SVG Rubbing Packs
to Cloudflare R2 bucket `hancidian-images` under prefix `etymology_v83/`.

Uses local Wrangler CLI (already authenticated as quycryparis@gmail.com) with a parallel
ThreadPoolExecutor so uploads finish in under ~30-60 seconds.
"""

from __future__ import annotations

import concurrent.futures
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT_DIR / "tmp" / "v83_build_cache"
FONTS_DIR = CACHE_DIR / "fonts"
SVG_PACKS_DIR = CACHE_DIR / "r2_svg_packs"
META_PATH = ROOT_DIR / "data" / "dict_v8" / "etymology_meta.json"
CF_DIR = ROOT_DIR / "cloudflare"
BUCKET = "hancidian-images"

WRANGLER_BIN = Path(r"D:\công cụ cần thiết\cache\npm-cache\_npx\32026684e21afda6\node_modules\.bin\wrangler.cmd")


def find_wrangler() -> list[str]:
    if WRANGLER_BIN.exists():
        return [str(WRANGLER_BIN)]
    return ["npx", "wrangler"]


def upload_one(item: tuple[Path, str, str]) -> tuple[str, bool, str]:
    local_path, r2_key, content_type = item
    cmd = [
        *find_wrangler(),
        "r2",
        "object",
        "put",
        f"{BUCKET}/{r2_key}",
        "--file",
        str(local_path),
        "--content-type",
        content_type,
        "--remote",
    ]
    for attempt in range(1, 4):
        try:
            res = subprocess.run(
                cmd,
                cwd=str(CF_DIR),
                capture_output=True,
                text=True,
                timeout=180,
                encoding="utf-8",
                errors="replace",
            )
            if res.returncode == 0:
                return (r2_key, True, "ok")
            err = (res.stderr or res.stdout or "").strip()[-240:]
            if attempt == 3:
                return (r2_key, False, f"rc={res.returncode}: {err}")
            time.sleep(1.5 * attempt)
        except Exception as e:
            if attempt == 3:
                return (r2_key, False, str(e))
            time.sleep(1.5 * attempt)
    return (r2_key, False, "exhausted")


def main() -> int:
    t0 = time.time()
    jobs: list[tuple[Path, str, str]] = []

    if FONTS_DIR.exists():
        for p in sorted(FONTS_DIR.iterdir()):
            if not p.is_file():
                continue
            if p.suffix.lower() == ".woff2":
                jobs.append((p, f"etymology_v83/fonts/{p.name}", "font/woff2"))
            elif p.suffix.lower() == ".ttf":
                jobs.append((p, f"etymology_v83/fonts/{p.name}", "font/ttf"))

    if SVG_PACKS_DIR.exists():
        for p in sorted(SVG_PACKS_DIR.glob("*.json")):
            jobs.append((p, f"etymology_v83/svg_packs/{p.name}", "application/json; charset=utf-8"))

    # Build & write compact R2 manifest
    if META_PATH.exists():
        meta = json.loads(META_PATH.read_text(encoding="utf-8"))
        manifest_obj = {
            "version": "8.3.0",
            "total_words": meta.get("total_words"),
            "total_chars": meta.get("total_chars"),
            "coverage": meta.get("coverage"),
            "fonts": [j[1].split("/")[-1] for j in jobs if "/fonts/" in j[1]],
            "svg_packs": [j[1].split("/")[-1] for j in jobs if "/svg_packs/" in j[1]],
            "updated_at": meta.get("generated_at"),
        }
        manifest_file = CACHE_DIR / "r2_etymology_manifest.json"
        manifest_file.write_text(json.dumps(manifest_obj, ensure_ascii=False, indent=2), encoding="utf-8")
        jobs.append((manifest_file, "etymology_v83/manifest.json", "application/json; charset=utf-8"))

    total_bytes = sum(j[0].stat().st_size for j in jobs)
    print(f"Uploading {len(jobs)} objects ({total_bytes/1024/1024:.2f} MB) to R2 {BUCKET}/etymology_v83/ ...")

    failed: list[tuple[str, str]] = []
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(upload_one, j) for j in jobs]
        for fut in concurrent.futures.as_completed(futs):
            r2_key, ok, msg = fut.result()
            done += 1
            if not ok:
                failed.append((r2_key, msg))
                print(f"  [{done}/{len(jobs)}] FAIL {r2_key}: {msg}", file=sys.stderr)
            elif done % 10 == 0 or done == len(jobs) or "/fonts/" in r2_key or r2_key.endswith("manifest.json"):
                print(f"  [{done}/{len(jobs)}] OK   {r2_key}")

    elapsed = round(time.time() - t0, 1)
    if failed:
        print(f"UPLOAD FINISHED WITH {len(failed)} FAILURES in {elapsed}s", file=sys.stderr)
        return 1
    print(f"ALL {len(jobs)} R2 OBJECTS UPLOADED CLEANLY in {elapsed}s!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
