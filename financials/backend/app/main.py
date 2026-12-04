"""Financials — FastAPI application.

One container: this app serves both the JSON API under `/api` and the built
React SPA at the root. There is deliberately **no CORS middleware** — the SPA
and the API are same-origin under both HA Ingress and standalone Docker, so
any CORS configuration would only widen the attack surface.
"""

from __future__ import annotations

import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config
from .parsers import ParseError
from .routers import (
    accounts, budgets, categories, dashboard, export, imports, salary, settings, splits, tags,
    transactions,
)
from .security import contained_path, mask_iban, security_headers_middleware
from . import users

class RedactingFormatter(logging.Formatter):
    """Add-on logs are visible in the HA UI and get attached to diagnostics,
    so account numbers must never reach them."""

    def format(self, record: logging.LogRecord) -> str:
        return mask_iban(super().format(record))


def _configure_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(RedactingFormatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(logging.INFO)


_configure_logging()
log = logging.getLogger("financials")

config.ensure_dirs()
users.prepare_legacy()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    log.info("%s %s gestart (gebruikers: %s)", config.APP_NAME, config.APP_VERSION, users.AUTH_MODE)
    yield


app = FastAPI(
    title=config.APP_NAME,
    version=config.APP_VERSION,
    docs_url=None,      # no interactive docs in a household app
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)

# Paths under /api that carry no personal data and must answer without a user:
# the container healthcheck calls /api/health from inside, not via Ingress.
PUBLIC_API = {"/api/health"}


@app.middleware("http")
async def require_user(request: Request, call_next):
    """Defence in depth on top of `get_db`: no /api route answers an
    unidentified caller, including any future route that forgets `get_db`."""
    if request.url.path.startswith("/api") and request.url.path not in PUBLIC_API:
        try:
            request.state.user = users.identify(request)
        except HTTPException as exc:
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    return await call_next(request)


# Registered last so it wraps everything, refusals from `require_user` included.
app.middleware("http")(security_headers_middleware)


app.include_router(imports.router, prefix="/api")
app.include_router(accounts.router, prefix="/api")
app.include_router(transactions.router, prefix="/api")
app.include_router(categories.router, prefix="/api")
app.include_router(settings.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(budgets.router, prefix="/api")
app.include_router(tags.router, prefix="/api")
app.include_router(splits.router, prefix="/api")
app.include_router(salary.router, prefix="/api")
app.include_router(export.router, prefix="/api")


@app.exception_handler(ParseError)
async def parse_error_handler(_request, exc: ParseError):
    """A format mismatch is a 422 with the reason spelled out, never a silent
    fallback to a parser that produces zeroes."""
    return JSONResponse(status_code=422, content={"detail": str(exc)})


def _current_bundle() -> str | None:
    """The JS bundle this build's `index.html` points at.

    Read per request rather than cached: the file is small, and a value frozen
    at import would itself go stale on a rebuild — which is the whole bug this
    exists to catch.
    """
    index = config.STATIC_DIR / "index.html"
    if not index.is_file():
        return None
    match = re.search(r'src="[^"]*?(assets/index-[A-Za-z0-9_-]+\.js)"', index.read_text("utf-8"))
    return match.group(1) if match else None


@app.get("/api/me")
def me(request: Request):
    """Who the app thinks you are, so the page can say so."""
    user = request.state.user
    return {
        "name": user.name,
        "display_name": user.display_name,
        "is_admin": user.is_admin,
        # The installed add-on version, shown next to the app name.
        "version": config.APP_VERSION,
    }


@app.get("/api/health")
def health():
    """`bundle` lets the running page notice it is itself out of date.

    A browser that cached the shell keeps serving an old app while the add-on
    reports a new version, and nothing on screen says so — three releases went
    by unseen that way. The page compares this against the script it was loaded
    from and offers a reload when they differ.
    """
    return {
        "status": "ok",
        "version": config.APP_VERSION,
        "bundle": _current_bundle(),
    }


# ─── static SPA ─────────────────────────────────────────────────────────────

# Vite fingerprints every bundle, so an asset's URL changes whenever its
# content does and it can be cached forever. `index.html` is the opposite: its
# URL never changes and it is the only thing that names the current bundles.
#
# Served without a Cache-Control header, as it was until 0.23.1, a browser is
# free to invent its own freshness — roughly a tenth of the file's age, so a
# version installed five weeks ago kept its shell cached for days. Updating the
# add-on then changed nothing on screen: the browser never asked. `no-cache`
# means "always revalidate", which with the ETag already on the response is a
# 304 and a few bytes, not a re-download.
IMMUTABLE = "public, max-age=31536000, immutable"
REVALIDATE = "no-cache"


class _CachedStatic(StaticFiles):
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = IMMUTABLE
        return response


if config.STATIC_DIR.exists():
    assets = config.STATIC_DIR / "assets"
    if assets.exists():
        app.mount("/assets", _CachedStatic(directory=assets), name="assets")

    _INDEX = config.STATIC_DIR / "index.html"

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa_fallback(full_path: str):
        """Serve a real file when one exists, otherwise the SPA shell.

        Every candidate goes through `contained_path`: without it, a request
        for `..%2F..%2Fdata%2Ffinancials.db` escapes the static root and the
        server hands over the database.
        """
        if full_path:
            candidate = contained_path(config.STATIC_DIR, full_path)
            if candidate is not None and candidate.is_file():
                # A fingerprinted name may be cached forever; anything else
                # (favicon, manifest) must be allowed to change in place.
                immutable = full_path.startswith("assets/")
                return FileResponse(
                    candidate,
                    headers={"Cache-Control": IMMUTABLE if immutable else REVALIDATE},
                )
        return FileResponse(_INDEX, headers={"Cache-Control": REVALIDATE})
