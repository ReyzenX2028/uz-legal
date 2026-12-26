"""FastAPI application entry point for UZ LEGAL."""
from __future__ import annotations

import logging
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import __version__, config
from .routers import assistant as assistant_router
from .routers import claims as claims_router
from .routers import laws as laws_router
from .routers import search as search_router
from .routers import tests as tests_router

logger = logging.getLogger("uzlegal")

_docs_enabled = os.environ.get("UZLEGAL_DOCS", "1") != "0"

app = FastAPI(
    title="UZ LEGAL API",
    description=(
        "Справочно-правовая система по двум законам Республики "
        "Узбекистан: «О судах» (ЗРУ-703) и «О Высшем судейском совете "
        "Республики Узбекистан» (ЗРУ-427)."
    ),
    version=__version__,
    docs_url="/api/docs" if _docs_enabled else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if _docs_enabled else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_origin_regex=r"https://([a-z0-9-]+\.)+(vercel\.app|netlify\.app)",
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(search_router.system_router, prefix="/api")
app.include_router(laws_router.laws_router, prefix="/api")
app.include_router(laws_router.articles_router, prefix="/api")
app.include_router(search_router.search_router, prefix="/api")
app.include_router(assistant_router.router, prefix="/api")
app.include_router(claims_router.router, prefix="/api")
app.include_router(tests_router.router, prefix="/api")


@app.get("/", include_in_schema=False)
def root() -> dict:
    return {
        "service": "UZ LEGAL API",
        "version": __version__,
        "health": "/api/health",
        "docs": "/api/docs" if _docs_enabled else None,
        "frontend": config.FRONTEND_URL,
    }


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    detail = exc.detail
    if not isinstance(detail, str):
        detail = "Ошибка запроса"
    if detail == "Not Found":
        detail = "Ресурс не найден"
    elif detail == "Method Not Allowed":
        detail = "Метод не поддерживается"
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": detail},
        headers=getattr(exc, "headers", None),
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = []
    for err in exc.errors():
        loc = []
        for part in err.get("loc", []):
            if isinstance(part, (str, int)):
                loc.append(part)
            else:  # pragma: no cover - defensive
                loc.append(str(part))
        if loc and loc[0] in ("body", "query", "path", "header"):
            loc = loc[1:]
        msg = str(err.get("msg", "Некорректное значение"))
        if msg.startswith("Value error, "):
            msg = msg[len("Value error, ") :]
        errors.append(
            {
                "loc": loc,
                "msg": msg,
                "type": str(err.get("type", "value_error")),
            }
        )
    return JSONResponse(
        status_code=422,
        content={"detail": "Некорректные данные запроса", "errors": errors},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Внутренняя ошибка сервера. Попробуйте повторить запрос позже."},
    )


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=False)
