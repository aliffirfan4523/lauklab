"""
Batch-test the recipe extractor against discovered videos.

Can override the LLM gateway + model chain for testing with a different
provider than the compiled-in BozRouter default.

Usage:
  python scripts/test_batch.py --limit 20
  python scripts/test_batch.py --limit 5 --gateway https://tokenharbor.ai/v1 \
      --models mimo-v2.5
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import recipe_extractor as re  # noqa: E402
from recipe_extractor import get_transcript, extract_keyframes  # noqa: E402

RESULTS_PATH = Path("research/batch_results.json")


def process_one(video: dict, no_vision: bool) -> dict:
    vid = video["id"]
    url = video.get("url") or f"https://www.youtube.com/watch?v={vid}"
    rec: dict = {"id": vid, "title": video["title"], "url": url}
    t0 = time.time()
    try:
        with tempfile.TemporaryDirectory(prefix=f"r_{vid}_") as td:
            work = Path(td)
            source, transcript = get_transcript(url, work)
            rec["transcript_source"] = source
            rec["transcript_len"] = len(transcript)

            frames = []
            if not no_vision:
                frames = extract_keyframes(url, work, count=5)
            rec["frames"] = len(frames)

            recipe, model_used = re.extract_recipe(transcript, frames)
            rec["ok"] = True
            rec["model"] = model_used
            rec["recipe"] = recipe
            rec["secs"] = round(time.time() - t0, 1)
    except Exception as e:
        rec["ok"] = False
        rec["error"] = f"{type(e).__name__}: {e}"
        rec["secs"] = round(time.time() - t0, 1)
    return rec


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--videos", default="research/malaysian_videos.json")
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--no-vision", action="store_true")
    ap.add_argument("--gateway", help="Override BASE_URL (e.g. another provider)")
    ap.add_argument("--models", nargs="+", help="Override model fallback chain")
    ap.add_argument("--out", default=str(RESULTS_PATH))
    args = ap.parse_args()

    if args.gateway:
        re.BASE_URL = args.gateway
    if args.models:
        re.MODEL_FALLBACKS = args.models

    if not re._key():
        print("Error: set BOZROUTER_API_KEY in .env", file=sys.stderr)
        return 1

    videos = json.loads(Path(args.videos).read_text(encoding="utf-8"))[: args.limit]
    print(f"Testing {len(videos)} videos (vision={'off' if args.no_vision else 'on'}, "
          f"gateway={re.BASE_URL}, models={re.MODEL_FALLBACKS})\n", file=sys.stderr)

    results = []
    for i, v in enumerate(videos, 1):
        print(f"[{i}/{len(videos)}] {v['title'][:50]}", file=sys.stderr)
        results.append(process_one(v, args.no_vision))
        r = results[-1]
        if r["ok"]:
            print(f"    OK model={r['model']} ing={len(r['recipe']['ingredients'])} "
                  f"steps={len(r['recipe']['steps'])} {r['secs']}s", file=sys.stderr)
        else:
            print(f"    FAIL {r['error'][:80]}", file=sys.stderr)

    Path(args.out).write_text(json.dumps(results, ensure_ascii=False, indent=2),
                              encoding="utf-8")
    ok = sum(1 for r in results if r["ok"])
    print(f"\n=== {ok}/{len(results)} succeeded. Results -> {args.out} ===",
          file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
