#!/usr/bin/env python3
"""
HanCidian v7.0.0 — Cloudflare R2 Neural TTS Pre-Baker
=====================================================
Warms the live Cloudflare Edge Worker (`/api/tts`) so that Microsoft Edge
Neural MP3 audio (`zh-CN-XiaoxiaoNeural` / `zh-CN-YunxiNeural`) is synthesized
and written through into Cloudflare R2 (`hancidian-audio`) under:

    v1/<voiceId>/<sha256(voiceId|+0%|text)>.mp3

Supported phases:
  - `listening` : Parses `data/exams/hsk123_listening_corpus.json` and
                  `data/exams/hsk456_listening_corpus.json` (compact string
                  table aware), collecting unique `(voice_gender, text)` turns
                  (`F` -> `female`, `M` -> `male`, `N` -> `female`).
  - `top-words` : Reads `data/dict/hsk3_levels.json` and
                  `data/dict/search_index.json` for the Top 2,000 HSK 1–6
                  headwords x both `female` and `male` voices.
  - `all`       : Runs `listening` followed by `top-words`.

Resumable manifest:
  Persists verified keys atomically to `--manifest`
  (default `.agents/swarm_state/r2_prebake_manifest.json`, gitignored) so large
  warming runs can be paused and resumed without duplicate work.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple
from urllib.parse import urlencode

import aiohttp

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_WORKER_URL = "https://hancidian-edge.quycryparis.workers.dev"
DEFAULT_MANIFEST_REL = Path(".agents") / "swarm_state" / "r2_prebake_manifest.json"
DEFAULT_MAX_TOP_WORDS = 2000

VOICE_ID_MAP: Dict[str, str] = {
    "female": "zh-CN-XiaoxiaoNeural",
    "male": "zh-CN-YunxiNeural",
}

SPEAKER_TO_VOICE: Dict[str, str] = {
    "F": "female",
    "M": "male",
    "N": "female",
    "FEMALE": "female",
    "MALE": "male",
    "NARRATOR": "female",
}

CACHE_HIT_SOURCES = frozenset({"edge_cache", "r2_neural"})
SYNTH_SOURCES = frozenset({"edge_ws_neural", "azure_neural"})

_INCOMPATIBLE_CTRL_RE = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F]")
_PINYIN_MARKUP_RE = re.compile(r"\{\{py:[^}]*\}\}")


@dataclass(frozen=True)
class WarmItem:
    phase: str
    voice: str
    text: str
    r2_key: str
    meta: str = ""


def _ensure_utf8_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            if hasattr(stream, "reconfigure"):
                stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def normalize_tts_text(raw: Any) -> str:
    """Mirror `cloudflare/worker.js` stripIncompatibleChars + 500-char clamp."""
    if raw is None:
        return ""
    cleaned = _PINYIN_MARKUP_RE.sub("", str(raw))
    cleaned = _INCOMPATIBLE_CTRL_RE.sub(" ", cleaned).strip()
    return cleaned[:500]


def compute_r2_key(voice: str, text: str, rate_percent: str = "+0%") -> str:
    """Mirror `cloudflare/worker.js` R2 key derivation bit-for-bit."""
    voice_id = VOICE_ID_MAP.get(voice, VOICE_ID_MAP["female"])
    digest = hashlib.sha256(f"{voice_id}|{rate_percent}|{text}".encode("utf-8")).hexdigest()
    return f"v1/{voice_id}/{digest}.mp3"


def _resolve_compact_val(val: Any, string_table: Sequence[str]) -> Any:
    if isinstance(val, int) and 0 <= val < len(string_table):
        return string_table[val]
    return val


def collect_listening_items(repo_root: Path, limit: Optional[int] = None) -> List[WarmItem]:
    """Extract unique `(voice, text)` spoken turns from HSK 1–6 listening corpora."""
    corpora_paths = [
        repo_root / "data" / "exams" / "hsk123_listening_corpus.json",
        repo_root / "data" / "exams" / "hsk456_listening_corpus.json",
    ]
    items: List[WarmItem] = []
    seen: set[Tuple[str, str]] = set()

    for corpus_path in corpora_paths:
        if not corpus_path.is_file():
            raise FileNotFoundError(f"Missing listening corpus: {corpus_path}")
        data = json.loads(corpus_path.read_text(encoding="utf-8"))
        string_table: List[str] = data.get("s", []) if isinstance(data.get("s"), list) else []
        levels = data.get("levels", {})
        # Deterministic numeric level order: 1, 2, 3, 4, 5, 6
        sorted_level_keys = sorted(
            levels.keys(),
            key=lambda k: (int(k) if str(k).isdigit() else 999, str(k)),
        )
        for lv_key in sorted_level_keys:
            lv_data = levels[lv_key] or {}
            listening_parts = lv_data.get("listening", {}) or {}
            for part_key, questions in listening_parts.items():
                if not isinstance(questions, list):
                    continue
                for q_obj in questions:
                    if not isinstance(q_obj, dict):
                        continue
                    turns = q_obj.get("t") or q_obj.get("transcript_turns") or []
                    for turn in turns:
                        if isinstance(turn, (list, tuple)) and len(turn) >= 2:
                            raw_speaker = _resolve_compact_val(turn[0], string_table)
                            raw_text = _resolve_compact_val(turn[1], string_table)
                        elif isinstance(turn, dict):
                            raw_speaker = _resolve_compact_val(
                                turn.get("speaker") or turn.get("voice") or "N",
                                string_table,
                            )
                            raw_text = _resolve_compact_val(turn.get("text") or "", string_table)
                        else:
                            continue

                        sp_key = str(raw_speaker or "N").strip().upper()
                        voice = SPEAKER_TO_VOICE.get(sp_key, "female")
                        text = normalize_tts_text(raw_text)
                        if not text:
                            continue
                        dedup_key = (voice, text)
                        if dedup_key in seen:
                            continue
                        seen.add(dedup_key)
                        items.append(
                            WarmItem(
                                phase="listening",
                                voice=voice,
                                text=text,
                                r2_key=compute_r2_key(voice, text),
                                meta=f"HSK{lv_key}:{part_key}:{sp_key}",
                            )
                        )
                        if limit is not None and len(items) >= limit:
                            return items

    return items


def collect_top_word_items(
    repo_root: Path,
    limit: Optional[int] = None,
    max_words: int = DEFAULT_MAX_TOP_WORDS,
) -> List[WarmItem]:
    """
    Collect Top HSK 1–6 headwords from `hsk3_levels.json` & `search_index.json`
    expanded across both `female` and `male` neural voices.

    When `--limit` is specified, caps the number of headwords (each warmed in
    both `female` and `male` voices -> `limit * 2` audio objects).
    """
    hsk3_path = repo_root / "data" / "dict" / "hsk3_levels.json"
    search_index_path = repo_root / "data" / "dict" / "search_index.json"
    if not hsk3_path.is_file():
        raise FileNotFoundError(f"Missing HSK levels file: {hsk3_path}")
    if not search_index_path.is_file():
        raise FileNotFoundError(f"Missing search index file: {search_index_path}")

    hsk3_data = json.loads(hsk3_path.read_text(encoding="utf-8"))
    search_index = json.loads(search_index_path.read_text(encoding="utf-8"))

    # Build frequency-rank lookup & fallback HSK 1–6 pool from search_index.json
    si_rank_by_word: Dict[str, int] = {}
    si_hsk_extras: Dict[str, List[Tuple[int, str]]] = {str(i): [] for i in range(1, 7)}
    for row in search_index:
        if not isinstance(row, list) or len(row) < 7:
            continue
        word = normalize_tts_text(row[0])
        if not word:
            continue
        hsk_tag = str(row[5] or "").strip()
        try:
            rank = int(row[6])
        except (TypeError, ValueError):
            rank = 999_999
        if word not in si_rank_by_word or rank < si_rank_by_word[word]:
            si_rank_by_word[word] = rank
        if hsk_tag.startswith("HSK "):
            lv = hsk_tag[4:].strip()
            if lv in si_hsk_extras:
                si_hsk_extras[lv].append((rank, word))

    word_cap = max_words if limit is None else max(0, limit)
    selected_words: List[Tuple[str, str, int]] = []
    seen_words: set[str] = set()

    levels_dict = hsk3_data.get("levels", {})
    for lv in ("1", "2", "3", "4", "5", "6"):
        raw_entries = levels_dict.get(lv, [])
        ranked_lv: List[Tuple[int, int, str]] = []
        for idx, entry in enumerate(raw_entries):
            if not isinstance(entry, list) or not entry:
                continue
            word = normalize_tts_text(entry[0])
            if not word:
                continue
            try:
                lv_rank = int(entry[1]) if len(entry) > 1 and entry[1] is not None else 999_999
            except (TypeError, ValueError):
                lv_rank = 999_999
            si_rank = si_rank_by_word.get(word, lv_rank)
            eff_rank = min(lv_rank, si_rank)
            ranked_lv.append((eff_rank, idx, word))

        # Merge any extra HSK 1–6 headwords present in search_index.json
        for rank, word in si_hsk_extras.get(lv, []):
            ranked_lv.append((rank, 999_999, word))

        ranked_lv.sort(key=lambda x: (x[0], x[1]))
        for eff_rank, _, word in ranked_lv:
            if word in seen_words:
                continue
            seen_words.add(word)
            selected_words.append((lv, word, eff_rank))
            if len(selected_words) >= word_cap:
                break
        if len(selected_words) >= word_cap:
            break

    items: List[WarmItem] = []
    for lv, word, rank in selected_words:
        for voice in ("female", "male"):
            items.append(
                WarmItem(
                    phase="top-words",
                    voice=voice,
                    text=word,
                    r2_key=compute_r2_key(voice, word),
                    meta=f"HSK{lv}:rank={rank}",
                )
            )
    return items


def load_manifest(path: Path) -> Dict[str, Any]:
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("entries"), dict):
                return data
        except Exception:
            pass
    return {
        "schema_version": "1.0.0",
        "worker_url": DEFAULT_WORKER_URL,
        "updated_at": "",
        "entries": {},
    }


def save_manifest_atomic(path: Path, manifest: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    manifest["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(tmp_path, path)


async def warm_one_item(
    session: aiohttp.ClientSession,
    worker_url: str,
    item: WarmItem,
    retries: int,
    timeout_s: float,
) -> Dict[str, Any]:
    base = worker_url.rstrip("/")
    query = urlencode({"text": item.text, "voice": item.voice})
    url = f"{base}/api/tts?{query}"

    last_err = ""
    for attempt in range(1, retries + 1):
        try:
            req_timeout = aiohttp.ClientTimeout(total=timeout_s)
            async with session.get(url, timeout=req_timeout) as resp:
                body = await resp.read()
                ctype = (resp.headers.get("Content-Type") or "").lower()
                source = (resp.headers.get("X-TTS-Source") or "").strip()
                resp_key = (resp.headers.get("X-TTS-Cache-Key") or "").strip()

                if resp.status == 200 and ctype.startswith("audio/mpeg") and len(body) >= 128:
                    return {
                        "ok": True,
                        "status": resp.status,
                        "bytes": len(body),
                        "content_type": ctype,
                        "source": source or "unknown",
                        "r2_key": resp_key or item.r2_key,
                        "key_match": (not resp_key) or (resp_key == item.r2_key),
                        "attempts": attempt,
                    }

                preview = body[:180].decode("utf-8", errors="replace") if body else ""
                last_err = (
                    f"HTTP {resp.status} ctype={ctype!r} bytes={len(body)} "
                    f"source={source!r} body={preview!r}"
                )
                # Retry only on transient statuses (429, 5xx, or truncated audio)
                if resp.status not in (429, 500, 502, 503, 504) and resp.status != 200:
                    break
        except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as exc:
            last_err = f"{type(exc).__name__}: {exc}"

        if attempt < retries:
            await asyncio.sleep(min(6.0, 0.75 * (2 ** (attempt - 1))))

    return {
        "ok": False,
        "status": 0,
        "bytes": 0,
        "source": "error",
        "r2_key": item.r2_key,
        "error": last_err,
        "attempts": retries,
    }


async def run_warming(
    items: List[WarmItem],
    worker_url: str,
    concurrency: int,
    manifest_path: Path,
    retries: int,
    timeout_s: float,
    force: bool,
    flush_every: int = 20,
) -> Dict[str, Any]:
    manifest = load_manifest(manifest_path)
    manifest["worker_url"] = worker_url.rstrip("/")
    entries: Dict[str, Any] = manifest["entries"]

    to_warm: List[WarmItem] = []
    skipped_manifest = 0
    skipped_bytes = 0

    for item in items:
        existing = entries.get(item.r2_key)
        if not force and isinstance(existing, dict) and existing.get("ok") is True:
            skipped_manifest += 1
            skipped_bytes += int(existing.get("bytes", 0) or 0)
        else:
            to_warm.append(item)

    stats: Dict[str, Any] = {
        "total_unique": len(items),
        "skipped_manifest": skipped_manifest,
        "requested": len(to_warm),
        "warmed_ok": 0,
        "fresh_synthesized": 0,
        "cache_hits": 0,
        "errors": 0,
        "total_bytes": 0,
        "skipped_bytes": skipped_bytes,
        "sources": {},
        "error_samples": [],
    }

    if not to_warm:
        save_manifest_atomic(manifest_path, manifest)
        return stats

    sem = asyncio.Semaphore(max(1, concurrency))
    completed = 0
    started_at = time.monotonic()

    connector = aiohttp.TCPConnector(limit=max(4, concurrency * 2), ssl=True)
    headers = {
        "User-Agent": "HanCidian-R2-Prebaker/1.0",
        "Accept": "audio/mpeg, */*;q=0.8",
    }

    async with aiohttp.ClientSession(connector=connector, headers=headers) as session:
        async def _worker(item: WarmItem) -> Tuple[WarmItem, Dict[str, Any]]:
            async with sem:
                res = await warm_one_item(session, worker_url, item, retries, timeout_s)
                return item, res

        tasks = [asyncio.create_task(_worker(item)) for item in to_warm]
        for coro in asyncio.as_completed(tasks):
            item, res = await coro
            completed += 1
            if res["ok"]:
                stats["warmed_ok"] += 1
                stats["total_bytes"] += int(res["bytes"])
                src = res["source"]
                stats["sources"][src] = stats["sources"].get(src, 0) + 1
                if src in CACHE_HIT_SOURCES:
                    stats["cache_hits"] += 1
                else:
                    stats["fresh_synthesized"] += 1
                entries[item.r2_key] = {
                    "ok": True,
                    "phase": item.phase,
                    "voice": item.voice,
                    "text": item.text,
                    "bytes": int(res["bytes"]),
                    "source": src,
                    "meta": item.meta,
                    "warmed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                }
            else:
                stats["errors"] += 1
                if len(stats["error_samples"]) < 10:
                    stats["error_samples"].append(
                        {
                            "phase": item.phase,
                            "voice": item.voice,
                            "text": item.text[:60],
                            "error": res.get("error", "unknown"),
                        }
                    )

            if completed % flush_every == 0 or completed == len(to_warm):
                save_manifest_atomic(manifest_path, manifest)
                elapsed = max(0.001, time.monotonic() - started_at)
                rate = completed / elapsed
                print(
                    f"  [progress] {completed}/{len(to_warm)} "
                    f"ok={stats['warmed_ok']} (synth={stats['fresh_synthesized']}, "
                    f"cache={stats['cache_hits']}) err={stats['errors']} "
                    f"bytes={stats['total_bytes']:,} ({rate:.1f} req/s)",
                    flush=True,
                )

    stats["elapsed_sec"] = round(time.monotonic() - started_at, 2)
    return stats


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Pre-bake HanCidian HSK listening & top-words neural MP3s into Cloudflare R2 via /api/tts.",
    )
    parser.add_argument(
        "--worker-url",
        default=DEFAULT_WORKER_URL,
        help=f"Live Cloudflare Worker base URL (default: {DEFAULT_WORKER_URL})",
    )
    parser.add_argument(
        "--phase",
        choices=("listening", "top-words", "all"),
        default="all",
        help="Which corpus phase to warm: listening | top-words | all (default: all)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Optional cap for fast warming (listening: max unique turns; top-words: max headwords x 2 voices)",
    )
    parser.add_argument(
        "--max-top-words",
        type=int,
        default=DEFAULT_MAX_TOP_WORDS,
        help=f"Default headword cap for top-words phase when --limit is unset (default: {DEFAULT_MAX_TOP_WORDS})",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=6,
        help="Max concurrent HTTP requests to /api/tts (default: 6)",
    )
    parser.add_argument(
        "--manifest",
        default=str(DEFAULT_MANIFEST_REL),
        help=f"Resumable JSON manifest path (default: {DEFAULT_MANIFEST_REL})",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=3,
        help="Retry attempts per item on transient failures (default: 3)",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=25.0,
        help="Per-request HTTP timeout in seconds (default: 25.0)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-request items even if already marked ok in the manifest",
    )
    return parser.parse_args(argv)


def _resolve_manifest_path(raw: str, repo_root: Path) -> Path:
    p = Path(raw)
    if p.is_absolute():
        return p
    return repo_root / p


def main(argv: Optional[Sequence[str]] = None) -> int:
    _ensure_utf8_stdio()
    args = parse_args(argv)

    manifest_path = _resolve_manifest_path(args.manifest, REPO_ROOT)
    items: List[WarmItem] = []

    if args.phase in ("listening", "all"):
        listening_items = collect_listening_items(REPO_ROOT, limit=args.limit)
        items.extend(listening_items)
        print(f"[collect] phase=listening items={len(listening_items)}")

    if args.phase in ("top-words", "all"):
        word_items = collect_top_word_items(
            REPO_ROOT,
            limit=args.limit,
            max_words=args.max_top_words,
        )
        items.extend(word_items)
        print(
            f"[collect] phase=top-words headwords={len(word_items) // 2} "
            f"items={len(word_items)} (female+male)"
        )

    # Deduplicate across phases by r2_key while preserving order
    dedup_items: List[WarmItem] = []
    seen_keys: set[str] = set()
    for it in items:
        if it.r2_key in seen_keys:
            continue
        seen_keys.add(it.r2_key)
        dedup_items.append(it)

    print(
        f"[prebake] worker={args.worker_url.rstrip('/')} phase={args.phase} "
        f"unique_items={len(dedup_items)} concurrency={args.concurrency} "
        f"manifest={manifest_path}"
    )

    t0 = time.monotonic()
    stats = asyncio.run(
        run_warming(
            items=dedup_items,
            worker_url=args.worker_url,
            concurrency=args.concurrency,
            manifest_path=manifest_path,
            retries=args.retries,
            timeout_s=args.timeout,
            force=args.force,
        )
    )
    elapsed_total = round(time.monotonic() - t0, 2)

    print("\n=== R2 Neural TTS Pre-Bake Summary ===")
    print(f"  Phase              : {args.phase}")
    print(f"  Worker URL         : {args.worker_url.rstrip('/')}")
    print(f"  Total unique items : {stats['total_unique']}")
    print(f"  Skipped (manifest) : {stats['skipped_manifest']}")
    print(f"  Requested live     : {stats['requested']}")
    print(f"  Warmed OK (200 MP3): {stats['warmed_ok']}")
    print(f"    - Fresh synth->R2: {stats['fresh_synthesized']}")
    print(f"    - Cache hits     : {stats['cache_hits']}")
    print(f"  Errors             : {stats['errors']}")
    print(f"  Source breakdown   : {json.dumps(stats['sources'], ensure_ascii=False)}")
    print(f"  Total bytes (live) : {stats['total_bytes']:,} bytes ({stats['total_bytes'] / (1024 * 1024):.2f} MiB)")
    print(f"  Elapsed            : {elapsed_total:.2f}s")
    print(f"  Manifest           : {manifest_path}")

    if stats["error_samples"]:
        print("  Error samples:")
        for sample in stats["error_samples"]:
            print(f"    - [{sample['phase']}/{sample['voice']}] {sample['text']}: {sample['error']}")

    return 0 if stats["errors"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
