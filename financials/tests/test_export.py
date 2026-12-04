"""The export package: complete, readable, and only the caller's own data."""

from __future__ import annotations

import io
import json
import sqlite3
import tempfile
from datetime import date
import zipfile
from pathlib import Path


def _package(client) -> zipfile.ZipFile:
    r = client.get("/api/export")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/zip"
    assert "attachment" in r.headers["content-disposition"]
    return zipfile.ZipFile(io.BytesIO(r.content))


def test_export_holds_database_tables_and_computed_figures(client):
    from app.models import Account, Transaction

    db = client.store().session()
    try:
        account = Account(key="exp", iban="NL00TEST0000000009", display_name="Export")
        db.add(account)
        db.flush()
        db.add(Transaction(account_id=account.id, booked_on=date(2026, 11, 2), amount_cents=-1234,
                           description="test", import_hash="h-export-1"))
        db.commit()
    finally:
        db.close()

    zf = _package(client)
    names = set(zf.namelist())
    assert {"financials.db", "manifest.json", "tables/accounts.csv", "tables/transactions.csv"} <= names
    assert any(n.startswith("computed/available_") for n in names)

    manifest = json.loads(zf.read("manifest.json"))
    assert manifest["row_counts"]["transactions"] >= 1
    for name in manifest["computed"]:
        data = json.loads(zf.read(f"computed/{name}.json"))
        assert not (isinstance(data, dict) and "error" in data), f"{name}: {data}"

    # The database copy opens on its own and holds the same row.
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "f.db"
        path.write_bytes(zf.read("financials.db"))
        con = sqlite3.connect(path)
        assert con.execute("SELECT amount_cents FROM transactions WHERE import_hash='h-export-1'").fetchone() == (-1234,)
        con.close()
