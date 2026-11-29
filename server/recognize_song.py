"""Free open-source song recognition (ShazamIO). Usage: python recognize_song.py <audio_file>
Prints ONE JSON line: {"found": bool, "title": str, "artist": str}
"""
import asyncio
import json
import sys


async def main(path: str) -> dict:
    try:
        from shazamio import Shazam
    except Exception as exc:  # pragma: no cover
        return {"found": False, "error": f"shazamio missing: {exc}"}
    try:
        shazam = Shazam()
        out = await asyncio.wait_for(shazam.recognize(path), timeout=40)
        track = (out or {}).get("track") or {}
        title = str(track.get("title") or "").strip()
        artist = str(track.get("subtitle") or "").strip()
        if title:
            return {"found": True, "title": title, "artist": artist}
        return {"found": False}
    except Exception as exc:
        return {"found": False, "error": str(exc)[:160]}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"found": False, "error": "no file"}))
        sys.exit(0)
    result = asyncio.run(main(sys.argv[1]))
    print(json.dumps(result, ensure_ascii=False))
