"""User separation: every Home Assistant user sees only their own data.

The add-on trusts the X-Remote-User-* headers only from the Ingress proxy,
keeps one database per user, and hands the pre-separation database to the
first administrator — once.
"""

from __future__ import annotations

import json
import shutil

from fastapi.testclient import TestClient

from conftest import TEST_USER, as_user, import_fixture


def _ledger(client, headers=None) -> dict:
    kwargs = {"headers": headers} if headers else {}
    return {
        "transactions": client.get("/api/transactions/", params={"page_size": 1}, **kwargs).json()["total"],
        "imports": len(client.get("/api/imports/", **kwargs).json()),
        "accounts": len(client.get("/api/accounts/", **kwargs).json()),
    }


# ─── isolation ──────────────────────────────────────────────────────────────

def test_a_second_user_sees_none_of_the_first_users_data(client):
    import_fixture(client, "rabobank_current.csv")
    mine = _ledger(client)
    assert mine["transactions"] > 0 and mine["imports"] == 1

    other = as_user("bob", admin=False)
    assert _ledger(client, other) == {"transactions": 0, "imports": 0, "accounts": 0}
    # And the first user's view did not change by the second one arriving.
    assert _ledger(client) == mine


def test_another_user_cannot_reach_a_batch_by_guessing_its_id(client):
    _, committed = import_fixture(client, "rabobank_current.csv")
    batch_id = committed.get("batch_id") or client.get("/api/imports/").json()[0]["id"]
    other = as_user("bob", admin=False)

    assert client.get(f"/api/imports/{batch_id}/download", headers=other).status_code == 404
    client.delete(f"/api/imports/{batch_id}", params={"delete_transactions": True}, headers=other)
    # Bob's delete hit his own (empty) database; the owner's file is intact.
    assert client.get(f"/api/imports/{batch_id}/download").status_code == 200
    assert _ledger(client)["transactions"] > 0


def test_each_user_has_their_own_upload_directory(client):
    import_fixture(client, "rabobank_current.csv")
    client.get("/api/imports/", headers=as_user("bob", admin=False))

    assert len(list(client.upload_dir.iterdir())) == 1
    bob_uploads = client.data_dir / "users" / "bob" / "uploads"
    assert bob_uploads.is_dir() and not any(bob_uploads.iterdir())


def test_settings_and_rules_are_per_user(client):
    rules_before = len(client.get("/api/rules/").json())
    doomed = client.get("/api/rules/").json()[0]
    client.request("DELETE", f"/api/rules/{doomed['id']}")

    other = as_user("bob", admin=False)
    assert len(client.get("/api/rules/", headers=other).json()) == rules_before
    assert len(client.get("/api/rules/").json()) == rules_before - 1


# ─── who may ask at all ─────────────────────────────────────────────────────

def test_a_request_without_a_ha_user_is_refused(client):
    response = client.get("/api/transactions/", headers={"X-Remote-User-Id": ""})
    assert response.status_code == 401


def test_a_user_id_that_is_not_a_plain_id_is_refused(client):
    for hostile in ["../testuser", "a/b", "..", "x" * 65, "bob.db"]:
        response = client.get("/api/imports/", headers=as_user(hostile))
        assert response.status_code == 401, hostile
    made = {p.name for p in (client.data_dir / "users").iterdir()}
    assert made <= {TEST_USER}, made


def test_headers_from_anything_but_the_ingress_proxy_are_ignored(client):
    """Another add-on on the hassio network can reach port 8000 directly and
    set any header it wants — including someone else's user id."""
    import_fixture(client, "rabobank_current.csv")
    from app.main import app

    with TestClient(app, client=("172.30.33.7", 40000)) as intruder:
        spoofed = {**as_user(TEST_USER), "X-Forwarded-For": "testclient"}
        response = intruder.get("/api/transactions/", headers=spoofed)
        assert response.status_code == 403
        assert "items" not in response.text


def test_refusals_still_carry_the_security_headers(client):
    response = client.get("/api/imports/", headers={"X-Remote-User-Id": ""})
    assert response.status_code == 401
    assert "Content-Security-Policy" in response.headers


def test_health_answers_without_a_user(client):
    from app.main import app

    with TestClient(app, client=("127.0.0.1", 50000)) as local:
        assert local.get("/api/health").status_code == 200


def test_me_reports_the_ingress_user(client):
    data = client.get("/api/me", headers=as_user("alice", name="alice")).json()
    assert {k: data[k] for k in ("name", "display_name", "is_admin")} == {"name": "alice", "display_name": "Alice", "is_admin": True}
    assert client.get("/api/me", headers=as_user("bob", admin=False)).json()["is_admin"] is False


# ─── the database from before separation ────────────────────────────────────

def _make_legacy(client) -> int:
    """Turn the test user's data into a pre-separation database at /data."""
    import_fixture(client, "rabobank_current.csv")
    expected = _ledger(client)["transactions"]
    store = client.store()
    store.engine.dispose()
    for suffix in ("", "-wal", "-shm"):
        source = store.dir / f"financials.db{suffix}"
        if source.exists():
            shutil.copy(source, client.data_dir / f"financials.db{suffix}")
    shutil.copytree(store.upload_dir, client.data_dir / "uploads")
    return expected


def test_existing_data_goes_to_the_first_admin_not_to_an_earlier_non_admin(client):
    expected = _make_legacy(client)

    bob = as_user("bob", admin=False)
    assert _ledger(client, bob)["transactions"] == 0, "a non-admin must never claim it"

    alice = as_user("alice", admin=True)
    assert _ledger(client, alice)["transactions"] == expected
    assert not (client.data_dir / "financials.db").exists()
    assert not (client.data_dir / "uploads").exists()
    assert len(list((client.data_dir / "users" / "alice" / "uploads").iterdir())) == 1

    marker = json.loads((client.data_dir / "users" / ".legacy-claim.json").read_text())
    assert marker["user_id"] == "alice"

    # A second admin gets an empty space, not a copy.
    assert _ledger(client, as_user("carol", admin=True))["transactions"] == 0


def test_existing_data_is_never_claimed_twice(client):
    _make_legacy(client)
    assert _ledger(client, as_user("alice"))["transactions"] > 0
    # Someone restores an old /data/financials.db next to the marker.
    shutil.copy(client.data_dir / "users" / "alice" / "financials.db",
                client.data_dir / "financials.db")
    assert _ledger(client, as_user("dave"))["transactions"] == 0
    assert (client.data_dir / "financials.db").exists(), "left alone, not handed out again"


def test_me_reports_the_installed_version(client):
    from app import config

    data = client.get("/api/me", headers=as_user("alice", name="alice")).json()
    assert data["version"] == config.APP_VERSION


def test_app_version_matches_the_addon_manifest():
    """The number on screen must be the one HA installed."""
    import re
    from pathlib import Path

    from app import config

    manifest = (Path(__file__).resolve().parents[1] / "config.yaml").read_text("utf-8")
    assert re.search(r'^version:\s*"([^"]+)"', manifest, re.M).group(1) == config.APP_VERSION


def test_addon_is_backed_up_cold():
    """SQLite in WAL mode: a hot copy can leave the -wal file out of step."""
    import re
    from pathlib import Path

    manifest = (Path(__file__).resolve().parents[1] / "config.yaml").read_text("utf-8")
    assert re.search(r"^backup:\s*cold\s*$", manifest, re.M)
