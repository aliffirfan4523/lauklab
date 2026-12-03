"""
Recipe extractor from cooking videos, wired to SenseNova (BozRouter).

Pipeline:
  URL -> yt-dlp metadata/captions -> [Whisper fallback] -> keyframes (vision)
      -> SenseNova fusion -> recipe JSON

Requires (already installed here): yt-dlp, faster-whisper, ffmpeg.
Env: BOZROUTER_API_KEY (or OPENAI_API_KEY) must be set.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv

load_dotenv()  # reads .env from cwd / script dir
BASE_URL = "https://api.bozrouter.com/v1"
MODEL = "sensenova-6.8-flash"
# Fallback chain: first that works wins. All verified present on BozRouter.
MODEL_FALLBACKS = [
    "sensenova-6.8-flash",      # primary (vision)
    "nemotron-3.5-super-vl",    # vision-capable backup
    "gpt-6-luna",
    "deepseek-v4.1-flash",
    "mercury-3",
    "minimax-m3.1-flash",
    "ernie-5.5-flash-preview",
]
AUDIO_NAME = "audio.mp3"


# --------------------------------------------------------------------------- #
# 1. Download + transcribe
# --------------------------------------------------------------------------- #
def fetch_video_info(url: str) -> dict:
    import yt_dlp

    with yt_dlp.YoutubeDL({"quiet": True}) as ydl:
        return ydl.extract_info(url, download=False)


def get_post_text(info: dict) -> str:
    for key in ("description", "caption", "summary"):
        if info.get(key):
            return info[key]
    return ""


def try_youtube_captions(url: str, info: dict) -> str | None:
    """Free captions when available; skips Whisper entirely."""
    host = urlparse(url).netloc.lower()
    if "youtube.com" not in host and "youtu.be" not in host:
        return None
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except ImportError:
        return None
    try:
        segs = YouTubeTranscriptApi().fetch(info["id"])
        return " ".join(s.text for s in segs)
    except Exception:
        return None


def download_audio(url: str, out_dir: Path) -> Path:
    import yt_dlp

    out_base = out_dir / "audio"
    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": str(out_base),
        "postprocessors": [{
            "key": "FFmpegExtractAudio",
            "preferredcodec": "mp3",
            "preferredquality": "192",
        }],
        "quiet": True,
        "noplaylist": True,
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.download([url])
    return out_dir / AUDIO_NAME


def transcribe_local(audio_path: Path) -> str:
    from faster_whisper import WhisperModel

    model = WhisperModel("base", device="auto", compute_type="auto")
    segments, _ = model.transcribe(str(audio_path))
    return " ".join(s.text.strip() for s in segments)


def get_transcript(url: str, work: Path) -> tuple[str, str]:
    """Return (source_label, transcript_text)."""
    info = fetch_video_info(url)
    post = get_post_text(info)

    caps = try_youtube_captions(url, info)
    if caps:
        return "youtube-captions", (post + "\n\n" + caps).strip()

    audio = download_audio(url, work)
    text = transcribe_local(audio)
    return "whisper", (post + "\n\n" + text).strip()


# --------------------------------------------------------------------------- #
# 2. Keyframes -> vision
# --------------------------------------------------------------------------- #
def _base_ydl_opts() -> dict:
    """yt-dlp options shared by all downloads (JS challenge solver enabled)."""
    return {
        "js_runtimes": "node",
        "remote_components": ["ejs:github"],
        "quiet": True,
        "noplaylist": True,
        "no_warnings": True,
    }


def _probe_duration(media: Path) -> float:
    import subprocess

    out = subprocess.run(
        ["ffmpeg", "-i", str(media), "-show_entries", "format=duration",
         "-of", "csv=p=0"],
        capture_output=True, text=True,
    )
    try:
        return float(out.stdout.strip())
    except ValueError:
        return 0.0


def _frames_from_video(video_path: Path, duration: float, count: int,
                       work: Path) -> list[Path]:
    import subprocess

    step = duration / (count + 1)
    frames: list[Path] = []
    for i in range(1, count + 1):
        ts = step * i
        frame = work / f"frame_{i:02d}.jpg"
        subprocess.run(
            ["ffmpeg", "-y", "-ss", str(ts), "-i", str(video_path),
             "-frames:v", "1", "-q:v", "3", str(frame)],
            capture_output=True,
        )
        if frame.exists():
            frames.append(frame)
    return frames


def _frames_from_thumbnails(url: str, count: int, work: Path) -> list[Path]:
    """Fallback: use YouTube's pre-generated thumbnails (no format lock).
    Lower fidelity than real keyframes but never fails on format issues."""
    import subprocess

    info = fetch_video_info(url)
    thumbs = info.get("thumbnails") or []
    # Prefer larger resolutions
    thumbs.sort(key=lambda t: t.get("width") or 0, reverse=True)
    frames: list[Path] = []
    for t in thumbs[:count]:
        u = t.get("url")
        if not u:
            continue
        idx = len(frames) + 1
        dest = work / f"thumb_{idx:02d}.jpg"
        subprocess.run(["ffmpeg", "-y", "-i", u, "-frames:v", "1", str(dest)],
                       capture_output=True)
        if dest.exists():
            frames.append(dest)
    return frames


def extract_keyframes(url: str, work: Path, count: int = 6) -> list[Path]:
    """Grab `count` frames. Tries real keyframes from video, then thumbnails."""
    import yt_dlp

    video_path = work / "video.mp4"
    if not video_path.exists():
        ydl_opts = _base_ydl_opts() | {
            "format": "bv*[height<=720]+ba/b[height<=720]/b",
            "outtmpl": str(video_path),
        }
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([url])
        except Exception:
            video_path.unlink(missing_ok=True)

    if video_path.exists():
        duration = _probe_duration(video_path)
        if duration > 0:
            frames = _frames_from_video(video_path, duration, count, work)
            if frames:
                return frames

    # Fallback path
    return _frames_from_thumbnails(url, count, work)



def frames_to_content(frames: list[Path]) -> list[dict]:
    """Encode frames as base64 image parts for the vision model."""
    parts = []
    for f in frames:
        b64 = base64.b64encode(f.read_bytes()).decode()
        parts.append({
            "type": "image_url",
            "image_url": {"url": f"data:image/jpeg;base64,{b64}"},
        })
    return parts


# --------------------------------------------------------------------------- #
# 3. SenseNova fusion
# --------------------------------------------------------------------------- #
def _key() -> str:
    return os.getenv("BOZROUTER_API_KEY") or os.getenv("OPENAI_API_KEY") or ""


PROMPT = """You extract recipes from cooking-video material. Follow these rules STRICTLY:

1. INGREDIENTS: only ingredients explicitly shown or stated. Do NOT add common
   staples (salt, pepper, oil, water) unless shown/stated.
2. STEPS: only steps described or visible.
3. SERVINGS: only if stated.
4. TIMES / TEMPS: only if stated. Otherwise null.
5. Use on-screen text from the frames (e.g. gram amounts on cards) when the
   transcript omits it.

CRITICAL: inventing any ingredient/step/quantity is an error. When in doubt,
leave it out or null. Respond ONLY with valid JSON, no markdown fences.

JSON schema:
{
  "title": string,
  "servings": string | null,
  "total_time": string | null,
  "ingredients": [{"item": string, "qty": string | null, "unit": string | null}],
  "steps": [{"text": string, "t_start": string | null}],
  "tips": [string]
}

TRANSCRIPT (with timestamps if available):
\"\"\"%s\"\"\"
"""


def _strip_fences(raw: str) -> str:
    return (raw.strip()
            .removeprefix("```json").removeprefix("```")
            .removesuffix("```").strip())


def extract_recipe(transcript: str, frames: list[Path]) -> tuple[dict, str]:
    """Call the model, falling through MODEL_FALLBACKS on failure.

    Returns (recipe_dict, model_used). An auth error (401) is still retried
    across models: a key may be scoped to a subset, so one rejection doesn't
    prove all will fail.
    """
    content: list[dict] = [{"type": "text", "text": PROMPT % transcript}]
    content += frames_to_content(frames)
    headers = {"Authorization": f"Bearer {_key()}",
               "Content-Type": "application/json"}

    errors: list[str] = []
    for model in MODEL_FALLBACKS:
        try:
            resp = requests.post(
                f"{BASE_URL}/chat/completions",
                headers=headers,
                json={
                    "model": model,
                    "messages": [{"role": "user", "content": content}],
                    "temperature": 0.2,
                    "response_format": {"type": "json_object"},
                },
                timeout=180,
            )
            if resp.status_code != 200:
                errors.append(f"{model}: HTTP {resp.status_code}")
                continue
            raw = resp.json()["choices"][0]["message"]["content"]
            return json.loads(_strip_fences(raw)), model
        except (requests.RequestException, json.JSONDecodeError,
                KeyError, IndexError) as e:
            errors.append(f"{model}: {type(e).__name__} {e}")
            continue

    raise RuntimeError("All models failed:\n  " + "\n  ".join(errors))


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
def main() -> int:
    ap = argparse.ArgumentParser(description="Extract recipe from a video URL")
    ap.add_argument("url", help="Video URL (YouTube, TikTok, any yt-dlp source)")
    ap.add_argument("-o", "--output", help="Output JSON file (default: stdout)")
    ap.add_argument("--model", action="append", dest="models", metavar="ID",
                    help="Override model chain (repeatable, tried in order)")
    ap.add_argument("--no-vision", action="store_true",
                    help="Skip keyframes; transcript only")
    ap.add_argument("--save-transcript", metavar="FILE",
                    help="Also write the transcript to a file")
    args = ap.parse_args()

    if not _key():
        print("Error: set BOZROUTER_API_KEY (or OPENAI_API_KEY)", file=sys.stderr)
        return 1

    with tempfile.TemporaryDirectory(prefix="recipe_") as td:
        work = Path(td)

        print("-> Getting transcript...", file=sys.stderr)
        source, transcript = get_transcript(args.url, work)
        print(f"   transcript source: {source}", file=sys.stderr)
        if args.save_transcript:
            Path(args.save_transcript).write_text(transcript, encoding="utf-8")

        frames: list[Path] = []
        if not args.no_vision:
            print("-> Extracting keyframes...", file=sys.stderr)
            frames = extract_keyframes(args.url, work)
            print(f"   frames: {len(frames)}", file=sys.stderr)

        print("-> Recipe fusion (with model fallback)...", file=sys.stderr)
        recipe, model_used = extract_recipe(transcript, frames)
        print(f"   model used: {model_used}", file=sys.stderr)

    text = json.dumps(recipe, ensure_ascii=False, indent=2)
    if args.output:
        Path(args.output).write_text(text, encoding="utf-8")
        print(f"Wrote {args.output}", file=sys.stderr)
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
