"""
Discover Malaysian cooking videos on YouTube via yt-dlp, no API key needed.

Usage:
  python scripts/discover_malaysian.py            # -> research/malaysian_videos.json
  python scripts/discover_malaysian.py --per-query 4 --top 20
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

# Broad spread of Malaysian dishes across the cuisine.
QUERIES = [
    "resepi nasi lemak",
    "resepi rendang ayam",
    "masak lemak cili api",
    "resepi laksa sarawak",
    "resepi mee goreng mamak",
    "resepi sambal udang",
    "resepi kuih lapis",
    "resepi char kway teow",
    "resepi satay ayam",
    "resepi nasi goreng kampung",
    "resepi sup tulang",
    "resepi cendol",
    "resepi roti canai",
    "resepi otak otak",
    "resepi puding caramel",
]


def search_query(query: str, n: int) -> list[dict]:
    """Return up to n video dicts for a search query via yt-dlp."""
    url = f"ytsearch{n * 2}:{query}"  # over-fetch, dedupe later
    cmd = [
        "yt-dlp", "--no-update", "--js-runtimes", "node",
        "--remote-components", "ejs:github",
        "--flat-playlist", "--skip-download", "--quiet",
        "--print", json.dumps({
            "id": "%(id)s", "title": "%(title)s",
            "duration": "%(duration)s", "channel": "%(channel)s",
            "url": "%(webpage_url)s",
        }),
        url,
    ]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        return []
    results = []
    for line in out.stdout.splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            d = json.loads(line)
        except json.JSONDecodeError:
            continue
        if d.get("id") and d.get("title"):
            d["duration"] = int(d["duration"]) if str(d.get("duration", "")).isdigit() else None
            d["query"] = query
            results.append(d)
    return results


def discover(queries: list[str], per_query: int, top: int) -> list[dict]:
    seen: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=5) as ex:
        futs = {ex.submit(search_query, q, per_query): q for q in queries}
        for f in as_completed(futs):
            q = futs[f]
            for v in f.result():
                if v["id"] not in seen:
                    seen[v["id"]] = v
    videos = sorted(seen.values(), key=lambda v: (v.get("duration") or 0))
    # Prefer reasonable-length cooking videos (30s .. 20min)
    usable = [v for v in videos if v.get("duration") and 30 <= v["duration"] <= 1200]
    return (usable or videos)[:top]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-query", type=int, default=3)
    ap.add_argument("--top", type=int, default=20)
    ap.add_argument("-o", "--output", default="research/malaysian_videos.json")
    args = ap.parse_args()

    print(f"Searching {len(QUERIES)} Malaysian recipe queries "
          f"({args.per_query}/query)...", file=sys.stderr)
    videos = discover(QUERIES, args.per_query, args.top)

    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output).write_text(
        json.dumps(videos, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Wrote {len(videos)} videos -> {args.output}", file=sys.stderr)
    for v in videos:
        dur = f"{v['duration']//60}:{v['duration']%60:02d}" if v.get("duration") else "?"
        print(f"  {v['id']}  [{dur}]  {v['title'][:55]}  ({v.get('channel','?')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
