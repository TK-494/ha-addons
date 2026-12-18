"""Real HTTP requests against a real server; all data is invented."""
import http.client
import json
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "app"))
import server  # noqa: E402


def med(**kw):
    m = dict(name="Voorbeeld", stock="30", per="0,5", num="2", unit="day", start="2026-01-01",
             bstart="2026-01-01", mode="last", end="", times="ochtend", meal="voor",
             mealmin="30", sleepmin="", build=True,
             steps=[dict(days="7", per="1", num="1", unit="day")])
    return {**m, **kw}


def doc(rev=0, **kw):
    return {"rev": rev, "goal": "21", "meds": [med(**kw)]}


@pytest.fixture
def call(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "DATA_DIR", tmp_path)
    monkeypatch.setattr(server, "TRUSTED_PROXY", "127.0.0.1")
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
        return r, data

    yield go
    httpd.shutdown()
    httpd.server_close()


def test_save_and_load_keeps_text_literally(call):
    assert call("PUT", "/api/state", doc(name=" é <b> "))[0].status == 200
    got = json.loads(call("GET", "/api/state")[1])
    assert got == doc(rev=1, name=" é <b> ")


def test_users_do_not_see_each_other(call):
    call("PUT", "/api/state", doc())
    assert json.loads(call("GET", "/api/state", user="bob")[1])["meds"] == []


def test_stale_revision_never_overwrites(call):
    call("PUT", "/api/state", doc(name="A"))
    r, data = call("PUT", "/api/state", doc(rev=0, name="B"))
    assert r.status == 409 and json.loads(data)["state"]["meds"][0]["name"] == "A"
    assert json.loads(call("GET", "/api/state")[1])["meds"][0]["name"] == "A"


def test_export_holds_everything_the_page_imports(call):
    call("PUT", "/api/state", doc())
    r, data = call("GET", "/api/export")
    d = json.loads(data)
    assert "attachment" in r.headers["Content-Disposition"]
    assert (d["app"], d["format"], d["meds"], d["goal"]) == ("pillenteller", 1, [med()], "21")


def test_other_peer_is_refused(call, monkeypatch):
    monkeypatch.setattr(server, "TRUSTED_PROXY", "172.30.32.2")
    for path in ("/", "/api/state", "/api/export"):
        assert call("GET", path)[0].status == 403
    assert call("PUT", "/api/state", doc())[0].status == 403


@pytest.mark.parametrize("user", [None, "", "../x", "a/b", "a" * 65])
def test_bad_user_is_refused(call, user):
    assert call("GET", "/api/state", user=user)[0].status == 401


@pytest.mark.parametrize("path", ["/../server.py", "/static/app.js", "/%2e%2e/server.py", "/x"])
def test_only_listed_files(call, path):
    assert call("GET", path)[0].status == 404


@pytest.mark.parametrize("body", [
    "nope", "[]", {"rev": 0, "goal": "1"}, {**doc(), "rev": None}, {**doc(), "rev": True},
    doc(unit="x"), doc(mode="x"), doc(meal="x"), doc(stock=3), doc(name="a" * 201),
    doc(build="ja"), doc(steps=[{}]), {"rev": 0, "goal": "1", "meds": [med()] * 201},
])
def test_invalid_is_refused_and_not_stored(call, body, tmp_path):
    assert call("PUT", "/api/state", body)[0].status == 400
    assert not (tmp_path / "users").exists()


def test_missing_field_is_named(call):
    d = doc()
    del d["meds"][0]["stock"]
    assert "stock" in json.loads(call("PUT", "/api/state", d)[1])["error"]


def test_too_large_and_wrong_type(call):
    assert call("PUT", "/api/state", "", headers={"Content-Length": "999999999"})[0].status == 413
    assert call("PUT", "/api/state", doc(), headers={"Content-Type": "text/plain"})[0].status == 415


def test_corrupt_file_is_reported_and_kept(call, tmp_path):
    (tmp_path / "users").mkdir()
    f = tmp_path / "users" / "anna.json"
    f.write_text("{stuk")
    assert call("GET", "/api/state")[0].status == 500
    assert call("PUT", "/api/state", doc())[0].status == 500
    assert f.read_text() == "{stuk"


def test_page_headers(call):
    for path in ("/", "/app.js", "/style.css"):
        r, data = call("GET", path)
        assert r.status == 200 and data
        assert r.headers["Cache-Control"] == "no-cache"
        assert "default-src 'none'" in r.headers["Content-Security-Policy"]
