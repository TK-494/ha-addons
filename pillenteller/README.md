# Pillenteller — Home Assistant add-on

Pill supply calculator: days left, start date counted back from an end date, build-up schedules and
intake moments. End-user page: [DOCS.md](DOCS.md) (Dutch).

## How it works

```
app/server.py     static files + GET/PUT api/state + GET api/export
app/static/       index.html, style.css, app.js (all arithmetic, no build step)
tests/            pytest, real HTTP requests, invented data only
```

- **Stdlib only, no frontend build.** One JSON document per user doesn't justify dependencies.
- **One file per HA user**, `/data/users/<ha-user-id>.json`, written atomically. Values stay the
  strings the user typed.
- **Optimistic locking.** Every save carries `rev`; a stale one gets 409 plus the current list, so
  two devices can't silently overwrite each other.
- **An unreadable file is an error**, never an empty list: the next save would destroy it.
- **Import previews first** and refuses files with missing fields, naming them. Export → import is a
  no-op. Format: `{app: "pillenteller", format: 1, exported, meds, goal}`.

## Security

- Only the Supervisor's Ingress proxy (172.30.32.2) is answered; that is what makes
  `X-Remote-User-Id` trustworthy.
- Static paths come from an allowlist. Body, list and text sizes are capped. Strict CSP, no
  external resources, no request logging.
- Accepted: data is plain JSON on disk, so HA admins and backups can read it. The process runs as
  root inside its container.

## Verified vs. not verified

31 pytest cases (counted) plus a browser run of import, export, conflict and reload against the
real server. The build and Ingress work on Home Assistant (0.1.0, 2026-12-18). Not verified: file
download in the HA companion apps.
