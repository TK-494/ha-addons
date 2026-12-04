"""Everything in one zip — for a backup, or for checking the app's sums by hand.

The package holds three views of the same data, because a bug in the figures
can only be found by putting them next to each other:

* `financials.db` — a consistent SQLite copy of the caller's own database
  (made with SQLite's backup API, so a write in progress cannot tear it);
* `tables/<table>.csv` — every table as CSV, readable without SQLite;
* `computed/*.json` — what the app itself shows: "Nog te besteden" for the
  current and recent periods, the accounts with balances, the balance history;
* `uploads/` — the original bank files, so parsing can be checked against them.

Only the caller's own store is read: the session comes from `get_db`, the same
isolation boundary every other router uses.
"""

from __future__ import annotations

import csv
import io
import json
import sqlite3
import tempfile
import zipfile
from datetime import date, datetime
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from .. import config
from ..database import get_db, upload_dir
from ..security import csv_safe
from ..services import periods
from . import accounts as accounts_router
from . import dashboard

router = APIRouter(prefix="/export", tags=["export"])

RECENT_PERIODS = 6


def _json(obj) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False, default=str)


def _db_snapshot(db: Session) -> bytes:
    """A closed, self-contained copy of the live database."""
    source = db.connection().connection.driver_connection
    with tempfile.TemporaryDirectory() as tmp:
        target_path = Path(tmp) / "financials.db"
        target = sqlite3.connect(target_path)
        try:
            source.backup(target)
        finally:
            target.close()
        return target_path.read_bytes()


def _tables(db: Session) -> dict[str, tuple[list[str], list[tuple]]]:
    out = {}
    for name in sorted(inspect(db.get_bind()).get_table_names()):
        result = db.execute(text(f'SELECT * FROM "{name}"'))
        out[name] = (list(result.keys()), [tuple(r) for r in result])
    return out


def _csv(columns: list[str], rows: list[tuple]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(columns)
    # Text through `csv_safe` like the transaction export; numbers stay numbers.
    writer.writerows([[csv_safe(v) if isinstance(v, str) else v for v in row] for row in rows])
    return buf.getvalue()


def _recent_periods(db: Session) -> list[tuple[int, int]]:
    cfg = periods.load_config(db)
    year, month = periods.period_of(date.today(), cfg)
    out = []
    for _ in range(RECENT_PERIODS):
        out.append((year, month))
        year, month = (year - 1, 12) if month == 1 else (year, month - 1)
    return out


def _computed(db: Session) -> dict[str, object]:
    """The app's own figures. A failure here must not cost the user the rest
    of the package, so each one records its error instead of raising."""
    out: dict[str, object] = {}

    def attempt(name, fn):
        try:
            out[name] = fn()
        except Exception as exc:  # noqa: BLE001 — reported in the package
            out[name] = {"error": f"{type(exc).__name__}: {exc}"}

    attempt("accounts", lambda: accounts_router.list_accounts(db=db))
    attempt("periods", lambda: dashboard.period_options(db=db))
    attempt("balance_history", lambda: dashboard.balance_history(db=db, months=240))
    for year, month in _recent_periods(db):
        attempt(f"available_{year}-{month:02d}",
                lambda y=year, m=month: dashboard.available(db=db, year=y, month=m))
    return out


@router.get("")
def export_all(db: Session = Depends(get_db)):
    tables = _tables(db)
    computed = _computed(db)
    snapshot = _db_snapshot(db)
    uploads = upload_dir(db)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("financials.db", snapshot)
        for name, (columns, rows) in tables.items():
            zf.writestr(f"tables/{name}.csv", _csv(columns, rows))
        for name, value in computed.items():
            zf.writestr(f"computed/{name}.json", _json(value))
        upload_files = []
        if uploads and Path(uploads).is_dir():
            for path in sorted(Path(uploads).iterdir()):
                if path.is_file():
                    zf.write(path, f"uploads/{path.name}")
                    upload_files.append(path.name)
        zf.writestr("manifest.json", _json({
            "app": config.APP_NAME,
            "version": config.APP_VERSION,
            "exported_at": datetime.now().isoformat(timespec="seconds"),
            "today": date.today().isoformat(),
            "row_counts": {name: len(rows) for name, (_, rows) in tables.items()},
            "computed": sorted(computed),
            "uploads": upload_files,
            "note": "Bedragen in tabellen staan in centen; in computed/ in euro's.",
        }))

    filename = f"financials-export-{date.today().isoformat()}.zip"
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
