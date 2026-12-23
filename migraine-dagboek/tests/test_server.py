"""Real HTTP requests against a real server; all data is invented."""
import http.client
import json
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "app"))
import server  # noqa: E402

TOKEN = "invented-token-of-enough-length"


def food(**kw):
    return {"type": "food", "date": "2026-01-02", "time": "12:30", "items": "é <b> soep",
            "tags": ["noten"], "note": "", "source": "pagina", **kw}


def sleep_import(i="ah-sleep-2026-01-02", **kw):
    return {"id": i, "type": "sleep", "date": "2026-01-02", "time": "07:00", "hours": 7.25,
            "source": "apple-health", "note": "", **kw}


def backup(*entries, dry=False, **kw):
    return {"app": "migraine-dagboek", "format": 1, "settings": {}, "entries": list(entries), "dryRun": dry, **kw}


@pytest.fixture
def call(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "DATA_DIR", tmp_path)
    monkeypatch.setattr(server, "TRUSTED_PROXY", "127.0.0.1")
    server.init_db()
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    def go(method, path, body=None, user="anna", headers=None):
        c = http.client.HTTPConnection(*httpd.server_address, timeout=5)
        h = {"Content-Type": "application/json", **(headers or {})}
        if user is not None:
            h["X-Remote-User-Id"] = user
        if body is not None and not isinstance(body, (bytes, str)):
            body = json.dumps(body)
        c.request(method, path, body, h)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r, json.loads(data) if "json" in r.headers["Content-Type"] else data

    yield go
    httpd.shutdown()
    httpd.server_close()


def entries(call, user="anna"):
    return call("GET", "/api/state", user=user)[1]["entries"]


def test_add_keeps_text_literally_and_delete_removes(call):
    r, d = call("POST", "/api/entries", food())
    assert r.status == 201
    assert entries(call) == [{"id": d["id"], **food()}]
    assert call("DELETE", f"/api/entries/{d['id']}")[0].status == 200
    assert entries(call) == []
    assert call("DELETE", f"/api/entries/{d['id']}")[0].status == 404


def test_users_are_separate(call):
    eid = call("POST", "/api/entries", food())[1]["id"]
    call("PUT", "/api/settings", {"kcalGoal": 1800})
    assert entries(call, "bob") == [] and call("GET", "/api/state", user="bob")[1]["settings"] == {}
    assert call("DELETE", f"/api/entries/{eid}", user="bob")[0].status == 404
    call("POST", "/api/import", backup({"id": eid, **food(items="van bob")}), user="bob")
    assert entries(call)[0]["items"] == "é <b> soep"


def test_unchanged_state_is_not_sent_again(call):
    call("POST", "/api/entries", food())
    rev = call("GET", "/api/state")[1]["rev"]
    assert "entries" not in call("GET", f"/api/state?rev={rev}")[1]
    call("PUT", "/api/settings", {"kcalGoal": 1800})
    s = call("GET", f"/api/state?rev={rev}")[1]
    assert s["settings"] == {"kcalGoal": 1800} and len(s["entries"]) == 1


def test_health_import_is_idempotent(call):
    assert call("POST", "/api/health", {"entries": [sleep_import()]})[1] == {"new": 1, "changed": 0, "same": 0}
    rev = call("GET", "/api/state")[1]["rev"]
    assert call("POST", "/api/health", {"entries": [sleep_import()]})[1] == {"new": 0, "changed": 0, "same": 1}
    assert call("GET", "/api/state")[1]["rev"] == rev
    assert call("POST", "/api/health", {"entries": [sleep_import(hours=6)]})[1]["changed"] == 1


def test_health_import_cannot_touch_own_entries(call):
    eid = call("POST", "/api/entries", food())[1]["id"]
    assert call("POST", "/api/health", {"entries": [sleep_import(eid)]})[0].status == 400
    assert call("POST", "/api/health", {"entries": [sleep_import(source="pagina")]})[0].status == 400
    assert entries(call) == [{"id": eid, **food()}]


def test_export_import_is_a_no_op_and_restores(call):
    call("POST", "/api/entries", food())
    call("PUT", "/api/settings", {"kcalGoal": 1800})
    r, out = call("GET", "/api/export")
    assert "attachment" in r.headers["Content-Disposition"]
    same = {"new": 0, "changed": 0, "same": 1, "goal": None}
    assert call("POST", "/api/import", {**out, "dryRun": False})[1] == same
    assert call("POST", "/api/import", {**out, "dryRun": False}, user="bob")[1] == {**same, "new": 1, "same": 0, "goal": 1800}
    assert entries(call, "bob") == entries(call)
    assert call("GET", "/api/state", user="bob")[1]["settings"] == {"kcalGoal": 1800}


def test_dry_run_changes_nothing(call):
    r = call("POST", "/api/import", backup({"id": "x", **food()}, dry=True, settings={"kcalGoal": 1500}))[1]
    assert r == {"new": 1, "changed": 0, "same": 0, "goal": 1500}
    s = call("GET", "/api/state")[1]
    assert (s["rev"], s["entries"], s["settings"]) == (0, [], {})


def test_one_bad_row_stores_nothing_and_is_named(call):
    r, d = call("POST", "/api/import", backup({"id": "a", **food()}, {"id": "b", **food(kcal="veel")}))
    assert r.status == 400 and "notitie 2" in d["error"] and "kcal" in d["error"]
    assert entries(call) == []


@pytest.mark.parametrize("body", [
    "nope", "[]", {}, food(type="x"), food(type=["food"]), food(date="2026-02-30"), food(date="0026-01-01"),
    food(date=None), food(time="25:00"), food(time="9:00"), food(meal="brunch"), food(source="x"),
    food(kcal=-1), food(kcal=True), food(kcal=1.5), food(items=3), food(note="a" * 4001), food(tags="noten"),
    food(tags=[1]), food(extra=1), {"type": "sleep", "date": "2026-01-01"},
    {"type": "sleep", "date": "2026-01-01", "hours": 25}, '{"type":"sleep","date":"2026-01-01","hours":NaN}',
    {"type": "stress", "date": "2026-01-01", "level": 11}, {"type": "migraine", "date": "2026-01-01", "intensity": 0},
    {"type": "factor", "date": "2026-01-01", "tags": []},
])
def test_invalid_entry_is_refused(call, body):
    assert call("POST", "/api/entries", body)[0].status == 400
    assert entries(call) == []


@pytest.mark.parametrize("body", [
    backup(app="x"), backup(format=2), backup(settings=None), backup(settings={"kcalGoal": 1}),
    backup(food()), backup({"id": "../x", **food()}), backup({"id": "a", **food()}, {"id": "a", **food()}),
    {k: v for k, v in backup().items() if k != "dryRun"}, {k: v for k, v in backup().items() if k != "entries"},
])
def test_invalid_import_is_refused(call, body):
    assert call("POST", "/api/import", body)[0].status == 400


@pytest.mark.parametrize("goal", [None, 799, 6001, "2000", True, 2000.5])
def test_invalid_goal_is_refused(call, goal):
    assert call("PUT", "/api/settings", {"kcalGoal": goal})[0].status == 400


def test_other_peer_is_refused(call, monkeypatch):
    monkeypatch.setattr(server, "TRUSTED_PROXY", "172.30.32.2")
    for m, p in (("GET", "/"), ("GET", "/api/state"), ("GET", "/api/export"), ("POST", "/api/entries"),
                 ("POST", "/api/import"), ("POST", "/api/health"), ("PUT", "/api/settings"), ("DELETE", "/api/entries/a")):
        assert call(m, p, food() if m != "GET" else None)[0].status == 403


@pytest.mark.parametrize("user", [None, "", "../x", "a/b", "a" * 65])
def test_bad_user_is_refused(call, user):
    assert call("GET", "/api/state", user=user)[0].status == 401


@pytest.mark.parametrize("path", ["/../server.py", "/static/app.js", "/%2e%2e/server.py", "/options.json", "/x"])
def test_only_listed_files(call, path):
    assert call("GET", path)[0].status == 404


def options(tmp_path, **kw):
    (tmp_path / "options.json").write_text(json.dumps(kw))


def test_claude_can_add_with_token_only(call, tmp_path, monkeypatch):
    monkeypatch.setattr(server, "TRUSTED_PROXY", "172.30.32.2")
    ok = {"Authorization": f"Bearer {TOKEN}"}
    assert call("POST", "/api/log", food(), headers=ok)[0].status == 403          # off by default
    options(tmp_path, claude_token=TOKEN, claude_user="anna")
    for h in ({}, {"Authorization": "Bearer "}, {"Authorization": "Bearer x"}, {"Authorization": TOKEN}):
        assert call("POST", "/api/log", food(), headers=h)[0].status == 403
    # the user header of an untrusted peer is ignored
    assert call("POST", "/api/log", food(), user="bob", headers=ok)[0].status == 201
    assert call("GET", "/api/state", headers=ok)[0].status == 403                  # can add, not read
    monkeypatch.setattr(server, "TRUSTED_PROXY", "127.0.0.1")
    assert [e["source"] for e in entries(call)] == ["claude"] and entries(call, "bob") == []
    assert call("GET", "/api/state")[1]["claude"] == {"on": True, "mine": True, "problem": None}
    assert call("GET", "/api/state", user="bob")[1]["claude"]["mine"] is False


@pytest.mark.parametrize("opts", [
    {"claude_token": "", "claude_user": "anna"}, {"claude_token": "kort", "claude_user": "anna"},
    {"claude_token": TOKEN}, {"claude_token": TOKEN, "claude_user": "a b"},
])
def test_half_filled_claude_settings_stay_off_and_say_why(call, tmp_path, opts):
    options(tmp_path, **opts)
    token = opts.get("claude_token", "")
    assert call("POST", "/api/log", food(), headers={"Authorization": f"Bearer {token}"})[0].status == 403
    assert call("GET", "/api/state")[1]["claude"]["problem"]


def test_too_large_and_wrong_type(call):
    assert call("POST", "/api/entries", "", headers={"Content-Length": "999999999"})[0].status == 413
    assert call("POST", "/api/entries", food(), headers={"Content-Type": "text/plain"})[0].status == 415


def test_corrupt_database_is_reported_and_kept(call, tmp_path):
    f = tmp_path / "dagboek.sqlite3"
    f.write_bytes(b"kapot" * 1000)
    assert call("GET", "/api/state")[0].status == 500
    assert call("POST", "/api/entries", food())[0].status == 500
    assert f.read_bytes() == b"kapot" * 1000


@pytest.mark.skipif(os.geteuid() == 0, reason="root ignores file modes")
def test_read_only_disk_still_shows_the_diary(call, tmp_path):
    call("POST", "/api/entries", food())
    f = tmp_path / "dagboek.sqlite3"
    f.chmod(0o444)
    tmp_path.chmod(0o555)
    try:
        assert len(entries(call)) == 1
        assert call("POST", "/api/entries", food())[0].status == 500
    finally:
        tmp_path.chmod(0o755)
        f.chmod(0o644)


def test_newer_database_is_refused(call, monkeypatch):
    monkeypatch.setattr(server, "SCHEMA_VERSION", 0)
    with pytest.raises(SystemExit):
        server.init_db()


def test_page_headers(call):
    for path in ("/", "/app.js", "/style.css"):
        r, data = call("GET", path)
        assert r.status == 200 and data
        assert r.headers["Cache-Control"] == "no-cache"
        assert "script-src 'self';" in r.headers["Content-Security-Policy"]
