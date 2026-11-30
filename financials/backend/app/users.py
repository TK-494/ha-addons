"""Who is asking, and which data is theirs.

Home Assistant has already logged the user in before a request reaches this
add-on: the Supervisor's Ingress proxy resolves the HA user behind the session
and sets `X-Remote-User-Id`, `-Name`, `-Display-Name` and `-Groups` on the
request it forwards. It strips any copy of those headers a client sends, so
they can be trusted — but *only* on a connection that really comes from that
proxy. Another add-on on the internal network can reach port 8000 directly and
set whatever headers it likes, which is why the TCP peer is checked first, and
why uvicorn runs without `--proxy-headers` (with them, `request.client` would
be whatever `X-Forwarded-For` claims).

Isolation is by storage, not by query filter: every user gets their own SQLite
file and upload directory under `/data/users/<ha-user-id>/`. Every router gets
its session from `get_db`, which hands out a session on the caller's own
database — so there is no `WHERE user_id = …` that one forgotten query could
leave out, and a bug in a query can at worst show you your own data wrongly.

The database from before user separation (`/data/financials.db` plus
`/data/uploads/`) is handed, once, to the first Home Assistant administrator who
opens the add-on after the update. A marker file records who got it, so it can
never be claimed twice.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from . import config
from .database import LEGACY_DB_PATH, Base, apply_migrations
from .security import contained_path

log = logging.getLogger("financials.users")

# The Supervisor's own address on the `hassio` network; the only peer whose
# X-Remote-User-* headers mean anything. Overridable for tests only.
TRUSTED_PROXY = os.getenv("TRUSTED_PROXY", "172.30.32.2")

# "ingress" (the add-on) or "single" (standalone Docker: one local user, no HA
# to vouch for anyone — whoever reaches the port is that user, as before).
AUTH_MODE = os.getenv("AUTH_MODE", "ingress")

ADMIN_GROUP = "system-admin"

HEADER_ID = "X-Remote-User-Id"
HEADER_NAME = "X-Remote-User-Name"
HEADER_DISPLAY = "X-Remote-User-Display-Name"
HEADER_GROUPS = "X-Remote-User-Groups"

# HA user ids are 32 hex characters; this is looser on purpose but still
# cannot contain a path separator or a dot, so it is safe as a directory name.
_USER_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")

USERS_DIR = config.DATA_DIR / "users"
CLAIM_MARKER = USERS_DIR / ".legacy-claim.json"
LEGACY_UPLOADS = config.DATA_DIR / "uploads"
DB_NAME = "financials.db"


@dataclass(frozen=True)
class User:
    id: str
    name: str
    display_name: str
    is_admin: bool


LOCAL_USER = User(id="local", name="local", display_name="Lokaal", is_admin=True)


def identify(request: Request) -> User:
    """The HA user behind this request, or an HTTP error — never a guess."""
    if AUTH_MODE == "single":
        return LOCAL_USER

    peer = request.client.host if request.client else None
    if peer != TRUSTED_PROXY:
        log.warning("Verzoek geweigerd: komt niet via Home Assistant Ingress")
        raise HTTPException(403, "Alleen bereikbaar via Home Assistant.")

    user_id = request.headers.get(HEADER_ID, "")
    if not _USER_ID_RE.fullmatch(user_id):
        raise HTTPException(401, "Geen Home Assistant-gebruiker bekend voor dit verzoek.")

    groups = {g.strip() for g in request.headers.get(HEADER_GROUPS, "").split(",")}
    name = request.headers.get(HEADER_NAME, "") or user_id
    return User(
        id=user_id,
        name=name,
        display_name=request.headers.get(HEADER_DISPLAY, "") or name,
        is_admin=ADMIN_GROUP in groups,
    )


# ─── per-user storage ───────────────────────────────────────────────────────

class Store:
    """One user's database and upload directory."""

    def __init__(self, user_id: str):
        directory = contained_path(USERS_DIR, user_id)
        if directory is None or directory.parent != USERS_DIR.resolve():
            raise ValueError("ongeldige gebruikers-id")
        self.dir = directory
        self.upload_dir = directory / "uploads"
        self.db_path = directory / DB_NAME
        self.engine: Engine = create_engine(
            f"sqlite:///{self.db_path}",
            connect_args={"check_same_thread": False},
            future=True,
        )
        self._sessions = sessionmaker(
            autocommit=False, autoflush=False, bind=self.engine, future=True,
        )

    def initialise(self) -> None:
        """Schema, migrations and seed rules — what an add-on update runs."""
        from .services.categorize import seed_defaults  # avoids an import cycle

        self.dir.mkdir(parents=True, exist_ok=True)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        Base.metadata.create_all(bind=self.engine)
        apply_migrations(self.engine)
        db = self.session()
        try:
            seed_defaults(db)
        finally:
            db.close()

    def session(self) -> Session:
        db = self._sessions()
        db.info["upload_dir"] = self.upload_dir
        return db


_stores: dict[str, Store] = {}
_lock = threading.Lock()


def store_for(user: User) -> Store:
    with _lock:
        store = _stores.get(user.id)
        if store is None:
            store = Store(user.id)
            if user.is_admin and not store.dir.exists():
                _claim_legacy(user, store)
            store.initialise()
            _stores[user.id] = store
        return store


def session_for(request: Request) -> Session:
    return store_for(identify(request)).session()


# ─── data from before user separation ───────────────────────────────────────

def prepare_legacy() -> None:
    """Bring a pre-separation database up to the current schema and fold its
    write-ahead log back in, so it can be moved as one closed file later."""
    if CLAIM_MARKER.exists() or not LEGACY_DB_PATH or not LEGACY_DB_PATH.is_file():
        return
    engine = create_engine(f"sqlite:///{LEGACY_DB_PATH}", future=True)
    try:
        Base.metadata.create_all(bind=engine)
        apply_migrations(engine)
        with engine.connect() as conn:
            conn.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
    finally:
        engine.dispose()
    log.info("Bestaande gegevens gevonden; de eerste HA-beheerder die de app opent krijgt ze")


def _claim_legacy(user: User, store: Store) -> None:
    if CLAIM_MARKER.exists() or not LEGACY_DB_PATH or not LEGACY_DB_PATH.is_file():
        return

    store.dir.mkdir(parents=True, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        source = Path(f"{LEGACY_DB_PATH}{suffix}")
        if source.exists():
            source.rename(store.dir / f"{DB_NAME}{suffix}")
    if LEGACY_UPLOADS.is_dir():
        LEGACY_UPLOADS.rename(store.upload_dir)

    CLAIM_MARKER.write_text(json.dumps({
        "user_id": user.id,
        "user_name": user.name,
        "claimed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }), encoding="utf-8")
    log.info("Bestaande gegevens toegewezen aan HA-gebruiker %s", user.name)
