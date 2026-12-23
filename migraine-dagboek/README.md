# Migrainedagboek — Home Assistant add-on

Food, sleep, stress and migraine diary with a risk score and trigger analysis. Port of a claude.ai
artifact. End-user page: [DOCS.md](DOCS.md) (Dutch).

## How it works

```
app/server.py     static files, validation, SQLite storage
app/static/       index.html, style.css, app.js (all analysis, no build step)
tests/            pytest, real HTTP requests, invented data only
```

| Request | Does |
|---|---|
| `GET api/state?rev=N` | diary and settings; without the diary when `rev` is current |
| `POST api/entries`, `DELETE api/entries/<id>` | add, remove |
| `POST api/health` | Apple Health days; only ids `ah-*`, so it can't overwrite own entries |
| `POST api/import`, `GET api/export` | backup file; `dryRun` returns the counts only |
| `PUT api/settings` | calorie goal |
| `POST api/log` | add one entry with `Authorization: Bearer <claude_token>` |

- **Stdlib only.** The Health zip is read with the browser's `DecompressionStream`, not a library.
- **One row per entry**, keyed on HA user id. Every write is one transaction; `rev` goes up per user.
  The page asks for a newer `rev` every 20 seconds.
- **Reading takes no write lock**, so the diary stays readable when the disk is read-only.
- **Validation rejects, never repairs**, and names the row and field. Years outside 2000–2100 are
  refused because the page walks day by day from the first entry.
- `backup: cold`: the app stops while HA copies the database.

## Security

- Only the Supervisor's Ingress proxy (172.30.32.2) is answered; that is what makes
  `X-Remote-User-Id` trustworthy. Exception: `POST api/log`, which needs the token, ignores the
  user header and can only add to the diary of `claude_user`.
- Static paths come from an allowlist. Bodies, lists and texts are capped. No request logging.
- CSP: scripts from this app only. `style-src-attr 'unsafe-inline'` is needed for the bars.
- Accepted: fonts load from Google, so Google sees the browser's IP address. The database is plain
  SQLite, readable by HA admins and in backups; the token is in the app options. The process runs
  as root in its container.

## Verified vs. not verified

70 pytest cases (counted), and a browser run against the real server with invented data: strip, log,
summary and trigger table render identically to the original page; adding, deleting, goal, Health
import (zip and xml), restore and the log entrance work. Not verified: the image build and Ingress on
Home Assistant, a real Apple Health export, zip files over 4 GB (refused with a message), and file
choice and download in the HA companion apps.
