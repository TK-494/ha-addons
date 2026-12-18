"""Pillenteller: static page plus one JSON document per Home Assistant user.

All arithmetic happens in the page; the server only validates and stores.

Who is asking: the Supervisor's Ingress proxy sets X-Remote-User-Id and strips
client-sent copies, so the header is trustworthy only when the TCP peer really
is that proxy. Other add-ons can reach this port directly and send anything.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import threading
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DATA_DIR = Path(os.getenv("DATA_DIR", "/data"))
TRUSTED_PROXY = os.getenv("TRUSTED_PROXY", "172.30.32.2")
STATIC = Path(__file__).parent / "static"
PORT = int(os.getenv("PORT", "8000"))

MAX_BODY = 512 * 1024
MAX_MEDS = 200
MAX_STEPS = 50
MAX_TEXT = 200
USER_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")

# Same names as the page. Values stay the strings the user typed ("0,5").
MED_FIELDS = ("name", "stock", "per", "num", "unit", "start", "bstart", "mode",
              "end", "times", "meal", "mealmin", "sleepmin")
STEP_FIELDS = ("days", "per", "num", "unit")
UNITS = ("day", "week", "edays", "ehours")
MODES = ("last", "start")
MEALS = ("", "voor", "tijdens", "na")

# An allowlist, so no request path ever touches the filesystem.
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}

_lock = threading.Lock()


class Invalid(ValueError):
    pass


def _strings(obj, fields, where):
    if not isinstance(obj, dict):
        raise Invalid(f"{where}: geen geldig onderdeel")
    missing = [f for f in fields if f not in obj]
    if missing:
        raise Invalid(f"{where}: ontbrekende velden: {', '.join(missing)}")
    for f in fields:
        if not isinstance(obj[f], str) or len(obj[f]) > MAX_TEXT:
            raise Invalid(f"{where}: veld '{f}' is geen geldige tekst")
    return {f: obj[f] for f in fields}


def validate(doc):
    """Return a clean copy, or raise with the reason. Never repairs silently."""
    if not isinstance(doc, dict) or not isinstance(doc.get("meds"), list):
        raise Invalid("lijst met medicijnen ('meds') ontbreekt")
    if not isinstance(doc.get("goal"), str) or len(doc["goal"]) > MAX_TEXT:
        raise Invalid("veld 'goal' ontbreekt of is geen tekst")
    if len(doc["meds"]) > MAX_MEDS:
        raise Invalid(f"meer dan {MAX_MEDS} medicijnen")
    meds = []
    for i, raw in enumerate(doc["meds"], 1):
        where = f"medicijn {i}"
        med = _strings(raw, MED_FIELDS, where)
        steps = raw.get("steps")
        if not isinstance(raw.get("build"), bool) or not isinstance(steps, list):
            raise Invalid(f"{where}: velden 'build' of 'steps' ontbreken")
        if len(steps) > MAX_STEPS:
            raise Invalid(f"{where}: meer dan {MAX_STEPS} opbouwstappen")
        med["build"] = raw["build"]
        med["steps"] = [_strings(s, STEP_FIELDS, f"{where}, stap {n}")
                        for n, s in enumerate(steps, 1)]
        if any(x["unit"] not in UNITS for x in [med, *med["steps"]]):
            raise Invalid(f"{where}: onbekende frequentie")
        if med["mode"] not in MODES or med["meal"] not in MEALS:
            raise Invalid(f"{where}: onbekende keuze")
        meds.append(med)
    return {"meds": meds, "goal": doc["goal"]}


def load(user_id):
    """An unreadable file raises: returning an empty list would let the next
    save overwrite data that might still be recoverable."""
    path = DATA_DIR / "users" / f"{user_id}.json"
    if not path.exists():
        return {"rev": 0, "meds": [], "goal": "21"}
    return json.loads(path.read_text(encoding="utf-8"))


def store(user_id, doc):
    folder = DATA_DIR / "users"
    folder.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=folder, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, folder / f"{user_id}.json")
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class Handler(BaseHTTPRequestHandler):
    server_version = "pillenteller"
    sys_version = ""
    timeout = 30

    def log_message(self, fmt, *args):
        pass  # medication app: no per-request log lines

    def send(self, status, body, ctype="application/json; charset=utf-8", extra=()):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "connect-src 'self'; base-uri 'none'; form-action 'none'; "
                         "frame-ancestors 'self'")
        # no-cache: otherwise browsers keep showing the old page after an update
        self.send_header("Cache-Control",
                         "no-store" if ctype.startswith("application/json") else "no-cache")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def user(self):
        if self.client_address[0] != TRUSTED_PROXY:
            self.send(403, {"error": "Alleen bereikbaar via Home Assistant."})
            return None
        uid = self.headers.get("X-Remote-User-Id", "")
        if not USER_ID.fullmatch(uid):
            self.send(401, {"error": "Geen Home Assistant-gebruiker bekend voor dit verzoek."})
            return None
        return uid

    def read_state(self, uid):
        try:
            return load(uid)
        except (OSError, ValueError) as e:
            print(f"[pillenteller] opgeslagen lijst onleesbaar: {type(e).__name__}", flush=True)
            self.send(500, {"error": "De opgeslagen lijst is onleesbaar. Er is niets overschreven."})
            return None

    def do_GET(self):
        uid = self.user()
        if uid is None:
            return
        path = self.path.split("?", 1)[0]
        if path in FILES:
            name, ctype = FILES[path]
            return self.send(200, (STATIC / name).read_bytes(), ctype)
        if path not in ("/api/state", "/api/export"):
            return self.send(404, {"error": "Niet gevonden."})
        with _lock:
            doc = self.read_state(uid)
        if doc is None:
            return
        if path == "/api/state":
            return self.send(200, doc)
        out = {"app": "pillenteller", "format": 1, "exported": date.today().isoformat(),
               "meds": doc["meds"], "goal": doc["goal"]}
        self.send(200, json.dumps(out, ensure_ascii=False, indent=2).encode(), extra=[
            ("Content-Disposition", f'attachment; filename="pillenteller-{out["exported"]}.json"')])

    def do_PUT(self):
        uid = self.user()
        if uid is None:
            return
        self.close_connection = True  # an unread body must not become the next request
        if self.path != "/api/state":
            return self.send(404, {"error": "Niet gevonden."})
        if self.headers.get_content_type() != "application/json":
            return self.send(415, {"error": "JSON verwacht."})
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.send(411, {"error": "Lengte ontbreekt."})
        if not 0 <= size <= MAX_BODY:
            return self.send(413, {"error": "Te groot."})
        try:
            raw = json.loads(self.rfile.read(size))
            doc = validate(raw)
            rev = raw.get("rev")
            if type(rev) is not int:
                raise Invalid("veld 'rev' ontbreekt")
        except Invalid as e:
            return self.send(400, {"error": f"Ongeldige gegevens: {e}."})
        except (ValueError, RecursionError):
            return self.send(400, {"error": "Geen geldige JSON."})
        with _lock:
            current = self.read_state(uid)
            if current is None:
                return
            if current["rev"] != rev:
                return self.send(409, {"error": "Intussen op een ander apparaat gewijzigd.",
                                       "state": current})
            doc = {"rev": rev + 1, **doc}
            try:
                store(uid, doc)
            except OSError as e:
                print(f"[pillenteller] opslaan mislukt: {e}", flush=True)
                return self.send(500, {"error": "Opslaan mislukt."})
        self.send(200, {"rev": doc["rev"]})


if __name__ == "__main__":
    print(f"[pillenteller] luistert op {PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
