"""Domači strežnik za Repertoar: MP3, tonaliteta in tempo iz YouTube videa.

Namenjen je zasebni rabi. Vsak klic /api zahteva žeton REPERTOAR_TOKEN.
Zažene se z:  REPERTOAR_TOKEN=... python server.py
"""
import hmac
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from analiza import analyze

TOKEN = os.environ.get("REPERTOAR_TOKEN", "")
PORT = int(os.environ.get("PORT", "8080"))
CACHE = Path(os.environ.get("CACHE_DIR", Path(tempfile.gettempdir()) / "repertoar"))
CACHE_FILES = 30
MAX_MINUTES = 20
APP = Path(__file__).resolve().parent.parent
# Iz mape aplikacije se streže samo to, ne celoten repozitorij
APP_FILES = re.compile(r"index\.html|sw\.js|manifest\.webmanifest|(?:css|js|icons)/[\w-]+\.\w+")
VIDEO_ID = re.compile(r"[\w-]{11}", re.ASCII)

# Hkrati se pripravlja največ en posnetek; drugi počakajo in ga nato dobijo iz predpomnilnika
work = threading.Lock()


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def get_mp3(video_id):
    """Vrne pot do MP3 (kliči samo z zaklenjenim `work`)."""
    CACHE.mkdir(parents=True, exist_ok=True)
    target = CACHE / f"{video_id}.mp3"
    if target.exists():
        target.touch()
        return target

    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        try:
            run = subprocess.run(
                [sys.executable, "-m", "yt_dlp", "--no-playlist", "--quiet", "--no-warnings",
                 "--match-filter", f"!is_live & duration <= {MAX_MINUTES * 60}",
                 "-f", "bestaudio/best", "-x", "--audio-format", "mp3", "--audio-quality", "2",
                 "-o", f"{tmp}/zvok.%(ext)s", "--", f"https://www.youtube.com/watch?v={video_id}"],
                capture_output=True, text=True, timeout=300,
            )
        except subprocess.TimeoutExpired:
            raise ApiError(504, "Priprava posnetka je trajala predolgo.")
        if run.returncode:
            print(run.stderr, file=sys.stderr, flush=True)
            raise ApiError(502, "Posnetka ni bilo mogoče pripraviti. Podrobnosti so v dnevniku strežnika.")
        ready = Path(tmp) / "zvok.mp3"
        if not ready.exists():
            raise ApiError(422, f"Posnetek je daljši od {MAX_MINUTES} minut ali prenos v živo.")
        shutil.move(ready, target)

    files = sorted(CACHE.glob("*.mp3"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in files[CACHE_FILES:]:
        old.unlink(missing_ok=True)
        old.with_suffix(".json").unlink(missing_ok=True)
    return target


def get_analysis(video_id):
    with work:
        saved = CACHE / f"{video_id}.json"
        if saved.exists():
            return json.loads(saved.read_text())
        try:
            result = analyze(get_mp3(video_id))
        except ValueError as err:
            raise ApiError(422, str(err))
        saved.write_text(json.dumps(result))
        return result


def get_info(video_id):
    query = urllib.parse.urlencode({"format": "json", "url": f"https://www.youtube.com/watch?v={video_id}"})
    try:
        with urllib.request.urlopen(f"https://www.youtube.com/oembed?{query}", timeout=10) as res:
            data = json.load(res)
    except (OSError, ValueError):
        raise ApiError(502, "Podatkov o videu ni bilo mogoče prebrati.")
    return {"title": data.get("title", ""), "author_name": data.get("author_name", "")}


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def reply_json(self, status, data):
        self.reply(status, json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def cors(self):
        # Dostop varuje žeton v glavi (ne piškotek), zato je lahko dovoljen vsak izvor
        self.send_header("Access-Control-Allow-Origin", "*")

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Headers", "Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        try:
            if url.path.startswith("/api/"):
                self.api(url.path[5:], urllib.parse.parse_qs(url.query))
            else:
                self.static(url.path.lstrip("/") or "index.html")
        except ApiError as err:
            self.reply_json(err.status, {"error": str(err)})
        except ConnectionError:
            pass  # telefon je prekinil povezavo
        except Exception as err:
            print(f"Napaka: {err!r}", file=sys.stderr, flush=True)
            self.reply_json(500, {"error": "Napaka na strežniku."})

    def api(self, name, query):
        given = self.headers.get("Authorization", "").removeprefix("Bearer ")
        if not hmac.compare_digest(given.encode(), TOKEN.encode()):
            raise ApiError(401, "Napačen žeton.")
        if name == "ping":
            return self.reply_json(200, {"ok": True})

        video_id = query.get("id", [""])[0]
        if not VIDEO_ID.fullmatch(video_id):
            raise ApiError(400, "Neveljaven YouTube ID.")
        if name == "info":
            self.reply_json(200, get_info(video_id))
        elif name == "analyze":
            self.reply_json(200, get_analysis(video_id))
        elif name == "mp3":
            with work:
                body = get_mp3(video_id).read_bytes()
            self.reply(200, body, "audio/mpeg")
        else:
            raise ApiError(404, "Ni najdeno.")

    def static(self, path):
        file = APP / path
        if not APP_FILES.fullmatch(path) or not file.is_file():
            raise ApiError(404, "Ni najdeno.")
        kind = "application/manifest+json" if path.endswith(".webmanifest") else mimetypes.guess_type(path)[0]
        self.reply(200, file.read_bytes(), kind or "application/octet-stream")


if __name__ == "__main__":
    if len(TOKEN) < 16:
        sys.exit("Nastavi REPERTOAR_TOKEN (vsaj 16 znakov).")
    print(f"Repertoar teče na vratih {PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
