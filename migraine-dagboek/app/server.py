"""Migrainedagboek: static page plus a diary per Home Assistant user in SQLite.

All analysis happens in the page; the server only validates and stores.

Who is asking: the Supervisor's Ingress proxy sets X-Remote-User-Id and strips
client-sent copies, so the header is trustworthy only when the TCP peer really
is that proxy. Every other peer gets exactly one thing: POST /api/log, and only
with the secret from the app options. That entrance can add, never read.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

DATA_DIR = Path(os.getenv("DATA_DIR", "/data"))
TRUSTED_PROXY = os.getenv("TRUSTED_PROXY", "172.30.32.2")
STATIC = Path(__file__).parent / "static"
PORT = int(os.getenv("PORT", "8000"))

SCHEMA_VERSION = 1
MAX_BODY = 8 * 1024 * 1024
MAX_ENTRIES = 50_000
MIN_TOKEN = 24
USER_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
ENTRY_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")
DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
TIME = re.compile(r"([01]\d|2[0-3]):[0-5]\d")

MEALS = ("ontbijt", "lunch", "diner", "tussendoor", "drinken")
SOURCES = ("pagina", "claude", "apple-health")

# An allowlist, so no request path ever touches the filesystem.
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
}

_lock = threading.Lock()


class Invalid(ValueError):
    pass


# ---------- validation ----------

def text(limit):
    def check(v):
        return isinstance(v, str) and len(v) <= limit
    return check


def number(lo, hi, whole=False):
    def check(v):
        return type(v) in ((int,) if whole else (int, float)) and lo <= v <= hi
    return check


def is_time(v):
    return v == "" or (isinstance(v, str) and bool(TIME.fullmatch(v)))


def is_date(v):
    if not isinstance(v, str) or not DATE.fullmatch(v):
        return False
    try:
        # The page walks day by day from the first entry to today: a typo such
        # as year 0026 would make it walk for centuries.
        return 2000 <= date.fromisoformat(v).year <= 2100
    except ValueError:
        return False


def is_bool(v):
    return isinstance(v, bool)


def is_tags(v):
    return isinstance(v, list) and len(v) <= 50 and all(isinstance(t, str) and 0 < len(t) <= 80 for t in v)


COMMON = {"date": is_date, "time": is_time, "note": text(4000),
          "source": lambda v: v in SOURCES, "createdAt": text(40)}
TYPES = {
    "food": {"meal": lambda v: v in MEALS, "items": text(1000), "tags": is_tags,
             "kcal": number(0, 20000, True), "kcalEstimated": is_bool},
    "sleep": {"hours": number(0, 24), "quality": number(1, 5, True), "bedtime": is_time,
              "waketime": is_time, "awakeMin": number(0, 1440), "deepMin": number(0, 1440),
              "remMin": number(0, 1440)},
    "stress": {"level": number(0, 10)},
    "migraine": {"intensity": number(1, 10), "durationH": number(0, 1000), "aura": is_bool,
                 "symptoms": is_tags, "meds": text(500), "medsTime": is_time},
    "factor": {"tags": is_tags},
    "health": {k: number(0, 1_000_000) for k in
               ("hrv", "rhr", "steps", "exerciseMin", "waterL", "caffeineMg", "kcalIn", "kcalActive")},
}
REQUIRED = {"food": ("items",), "sleep": ("hours",), "stress": ("level",),
            "migraine": ("intensity",), "factor": ("tags",), "health": ()}


def validate(raw, where="notitie"):
    """Return a clean copy without id, or raise naming the field. Never repairs silently."""
    if not isinstance(raw, dict):
        raise Invalid(f"{where}: geen geldig onderdeel")
    kind = raw.get("type")
    if not isinstance(kind, str) or kind not in TYPES:
        raise Invalid(f"{where}: onbekend type")
    missing = [f for f in ("date", *REQUIRED[kind]) if f not in raw]
    if missing:
        raise Invalid(f"{where}: ontbrekende velden: {', '.join(missing)}")
    rules = {**COMMON, **TYPES[kind]}
    out = {"type": kind}
    for k, v in raw.items():
        if k in ("id", "type"):
            continue
        if k not in rules:
            raise Invalid(f"{where}: onbekend veld '{k[:40]}'")
        if not rules[k](v):
            raise Invalid(f"{where}: veld '{k}' is ongeldig")
        out[k] = v
    if kind == "factor" and not out["tags"]:
        raise Invalid(f"{where}: minstens één factor nodig")
    out.setdefault("time", "")
    return out


def validate_list(raw, health=False):
    """[(id, doc)]. The Apple Health route may only touch its own fixed ids, so
    an automatic import can never overwrite something typed by hand."""
    if not isinstance(raw, list):
        raise Invalid("lijst met notities ('entries') ontbreekt")
    if len(raw) > MAX_ENTRIES:
        raise Invalid(f"meer dan {MAX_ENTRIES} notities")
    out, seen = [], set()
    for i, r in enumerate(raw, 1):
        where = f"notitie {i}"
        doc = validate(r, where)
        eid = r.get("id")
        if not isinstance(eid, str) or not ENTRY_ID.fullmatch(eid):
            raise Invalid(f"{where}: veld 'id' ontbreekt of is ongeldig")
        if eid in seen:
            raise Invalid(f"{where}: id komt dubbel voor")
        if health and not (eid.startswith("ah-") and doc.get("source") == "apple-health"):
            raise Invalid(f"{where}: is geen Apple Gezondheid-gegeven")
        seen.add(eid)
        out.append((eid, doc))
    return out


def valid_goal(v):
    return number(800, 6000, True)(v)


# ---------- storage ----------

def init_db():
    with connect() as db:
        have = db.execute("PRAGMA user_version").fetchone()[0]
        if have > SCHEMA_VERSION:
            raise SystemExit(f"[migraine-dagboek] database heeft versie {have}, deze app kent {SCHEMA_VERSION}")
        if have < 1:
            db.execute("CREATE TABLE users (user_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, kcal_goal INTEGER)")
            db.execute("CREATE TABLE entries (user_id TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL,"
                       " PRIMARY KEY (user_id, id))")
            db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


@contextmanager
def connect(write=True):
    """One transaction: all of it is stored, or nothing. Reading takes no write
    lock, so the diary stays readable when the disk has gone read-only."""
    with _lock:
        db = sqlite3.connect(DATA_DIR / "dagboek.sqlite3", isolation_level=None)
        try:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.execute("COMMIT")
        except BaseException:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
        finally:
            db.close()


def entries_of(db, uid):
    return {i: json.loads(d) for i, d in db.execute("SELECT id, doc FROM entries WHERE user_id = ?", (uid,))}


def user_row(db, uid):
    return db.execute("SELECT rev, kcal_goal FROM users WHERE user_id = ?", (uid,)).fetchone() or (0, None)


def bump(db, uid):
    db.execute("INSERT INTO users (user_id, rev) VALUES (?, 1)"
               " ON CONFLICT (user_id) DO UPDATE SET rev = rev + 1", (uid,))


def write(db, uid, items):
    db.executemany("INSERT INTO entries (user_id, id, doc) VALUES (?, ?, ?)"
                   " ON CONFLICT (user_id, id) DO UPDATE SET doc = excluded.doc",
                   [(uid, i, json.dumps(d, ensure_ascii=False)) for i, d in items])
    if db.execute("SELECT count(*) FROM entries WHERE user_id = ?", (uid,)).fetchone()[0] > MAX_ENTRIES:
        raise Invalid(f"meer dan {MAX_ENTRIES} notities")
    bump(db, uid)


def upsert(db, uid, items, dry_run=False):
    """Store only what differs, and say which is which."""
    have = entries_of(db, uid)
    new = [x for x in items if x[0] not in have]
    changed = [x for x in items if x[0] in have and have[x[0]] != x[1]]
    if not dry_run and (new or changed):
        write(db, uid, new + changed)
    return {"new": len(new), "changed": len(changed), "same": len(items) - len(new) - len(changed)}


# ---------- log entrance for Claude ----------

def claude_options():
    """(token, user, problem). A half-filled setting is reported, not guessed around."""
    path = DATA_DIR / "options.json"
    try:
        opts = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except (OSError, ValueError):
        return None, None, "de app-instellingen zijn onleesbaar"
    token, user = opts.get("claude_token") or "", opts.get("claude_user") or ""
    if not token and not user:
        return None, None, None
    if len(token) < MIN_TOKEN:
        return None, None, f"claude_token ontbreekt of is korter dan {MIN_TOKEN} tekens"
    if not USER_ID.fullmatch(user):
        return None, None, "claude_user ontbreekt of is geen gebruikers-ID"
    return token, user, None


def reject_constant(name):
    raise ValueError(name)  # NaN and Infinity are not JSON


class Handler(BaseHTTPRequestHandler):
    server_version = "migraine-dagboek"
    sys_version = ""
    timeout = 30

    def log_message(self, fmt, *args):
        pass  # health data: no per-request log lines

    def send(self, status, body, ctype="application/json; charset=utf-8", extra=()):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # Bars and swatches carry their size and colour in style attributes;
        # style-src-attr allows those without allowing inline <style> or script.
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; "
                         "style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; "
                         "font-src https://fonts.gstatic.com; connect-src 'self'; base-uri 'none'; "
                         "form-action 'none'; frame-ancestors 'self'")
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

    def body(self):
        """The JSON object, or None after an error reply."""
        if self.headers.get_content_type() != "application/json":
            return self.send(415, {"error": "JSON verwacht."})
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.send(411, {"error": "Lengte ontbreekt."})
        if not 0 <= size <= MAX_BODY:
            return self.send(413, {"error": "Te groot."})
        try:
            raw = json.loads(self.rfile.read(size), parse_constant=reject_constant)
        except (ValueError, RecursionError):
            return self.send(400, {"error": "Geen geldige JSON."})
        if not isinstance(raw, dict):
            return self.send(400, {"error": "Geen geldige JSON."})
        return raw

    def guarded(self, action):
        """Run the action; answer every expected failure with a readable reason."""
        self.close_connection = True  # an unread body must not become the next request
        try:
            return action()
        except Invalid as e:
            self.send(400, {"error": f"Ongeldige gegevens: {e}."})
        except (sqlite3.Error, OSError, ValueError) as e:
            print(f"[migraine-dagboek] opslag: {type(e).__name__}: {e}", flush=True)
            self.send(500, {"error": "Het dagboek kan niet gelezen of opgeslagen worden. Kijk in het logboek van de app."})

    def do_GET(self):
        uid = self.user()
        if uid is None:
            return
        url = urlsplit(self.path)
        if url.path in FILES:
            name, ctype = FILES[url.path]
            return self.send(200, (STATIC / name).read_bytes(), ctype)
        if url.path == "/api/state":
            return self.guarded(lambda: self.state(uid, parse_qs(url.query).get("rev", [""])[0]))
        if url.path == "/api/export":
            return self.guarded(lambda: self.export(uid))
        self.send(404, {"error": "Niet gevonden."})

    def state(self, uid, known):
        _, claude_uid, problem = claude_options()
        out = {"user": uid, "claude": {"on": claude_uid is not None, "mine": claude_uid == uid, "problem": problem}}
        with connect(write=False) as db:
            rev, goal = user_row(db, uid)
            out["rev"] = rev
            if known != str(rev):
                out["settings"] = {"kcalGoal": goal} if goal else {}
                out["entries"] = [{"id": i, **d} for i, d in entries_of(db, uid).items()]
        self.send(200, out)

    def export(self, uid):
        with connect(write=False) as db:
            goal = user_row(db, uid)[1]
            items = [{"id": i, **d} for i, d in entries_of(db, uid).items()]
        today = date.today().isoformat()
        out = {"app": "migraine-dagboek", "format": 1, "exported": today,
               "settings": {"kcalGoal": goal} if goal else {}, "entries": items}
        self.send(200, json.dumps(out, ensure_ascii=False, indent=1).encode(), extra=[
            ("Content-Disposition", f'attachment; filename="migrainedagboek-{today}.json"')])

    def do_POST(self):
        self.close_connection = True
        if self.path == "/api/log":
            return self.guarded(self.log_entry)
        uid = self.user()
        if uid is None:
            return
        action = {"/api/entries": self.add, "/api/health": self.health, "/api/import": self.import_}.get(self.path)
        if action is None:
            return self.send(404, {"error": "Niet gevonden."})
        raw = self.body()
        if raw is not None:
            self.guarded(lambda: action(uid, raw))

    def log_entry(self):
        token, uid, _ = claude_options()
        given = self.headers.get("Authorization", "")
        if token is None or not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
            return self.send(403, {"error": "Geen toegang."})
        raw = self.body()
        if raw is not None:
            self.add(uid, {**raw, "source": "claude"})

    def add(self, uid, raw):
        doc = validate(raw)
        eid = secrets.token_hex(10)
        with connect() as db:
            write(db, uid, [(eid, doc)])
        self.send(201, {"id": eid})

    def health(self, uid, raw):
        items = validate_list(raw.get("entries"), health=True)
        with connect() as db:
            result = upsert(db, uid, items)
        self.send(200, result)

    def import_(self, uid, raw):
        if raw.get("app") != "migraine-dagboek" or raw.get("format") != 1:
            raise Invalid("dit is geen export van het Migrainedagboek (app of format klopt niet)")
        items = validate_list(raw.get("entries"))
        settings = raw.get("settings")
        if not isinstance(settings, dict):
            raise Invalid("veld 'settings' ontbreekt")
        goal = settings.get("kcalGoal")
        if goal is not None and not valid_goal(goal):
            raise Invalid("veld 'kcalGoal' is ongeldig")
        dry = raw.get("dryRun")
        if not isinstance(dry, bool):
            raise Invalid("veld 'dryRun' ontbreekt")
        with connect() as db:
            result = upsert(db, uid, items, dry)
            old = user_row(db, uid)[1]
            result["goal"] = goal if goal is not None and goal != old else None
            if result["goal"] and not dry:
                bump(db, uid)
                db.execute("UPDATE users SET kcal_goal = ? WHERE user_id = ?", (goal, uid))
        self.send(200, result)

    def do_PUT(self):
        self.close_connection = True
        uid = self.user()
        if uid is None:
            return
        if self.path != "/api/settings":
            return self.send(404, {"error": "Niet gevonden."})
        raw = self.body()
        if raw is None:
            return

        def save():
            if not valid_goal(raw.get("kcalGoal")):
                raise Invalid("caloriedoel moet tussen 800 en 6000 liggen")
            with connect() as db:
                bump(db, uid)
                db.execute("UPDATE users SET kcal_goal = ? WHERE user_id = ?", (raw["kcalGoal"], uid))
            self.send(200, {})
        self.guarded(save)

    def do_DELETE(self):
        self.close_connection = True
        uid = self.user()
        if uid is None:
            return
        prefix, _, eid = self.path.rpartition("/")
        if prefix != "/api/entries" or not ENTRY_ID.fullmatch(eid):
            return self.send(404, {"error": "Niet gevonden."})

        def remove():
            with connect() as db:
                gone = db.execute("DELETE FROM entries WHERE user_id = ? AND id = ?", (uid, eid)).rowcount
                if gone:
                    bump(db, uid)
            self.send(200 if gone else 404, {} if gone else {"error": "Deze notitie bestaat niet meer."})
        self.guarded(remove)


if __name__ == "__main__":
    init_db()
    _, on, why = claude_options()
    print(f"[migraine-dagboek] loggen via Claude: {'aan' if on else 'uit'}{f' ({why})' if why else ''}", flush=True)
    print(f"[migraine-dagboek] luistert op {PORT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
