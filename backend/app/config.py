"""Application configuration.

All paths are derived from the project root so the application works from any
working directory and with paths containing spaces or Cyrillic characters.
"""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
EXTRACTED_DIR = BASE_DIR / "extracted"
DEFAULT_DB_PATH = BASE_DIR / "sql" / "legal.db"


def get_db_path() -> Path:
    override = os.environ.get("UZLEGAL_DB_PATH")
    if override:
        return Path(override).expanduser().resolve()
    return DEFAULT_DB_PATH


def get_database_url() -> str | None:
    """Remote database URL (Neon/PostgreSQL) when deployed, else None (local SQLite)."""
    url = os.environ.get("UZ_DATABASE_URL") or os.environ.get("UZLEGAL_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not url:
        return None
    url = url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg2://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg2://" + url[len("postgresql://"):]
    return url


DB_PATH = get_db_path()
DATABASE_URL = get_database_url()

# Local Vite dev server origins. Requests without an Origin header (curl, tests,
# Swagger UI served from the backend) are allowed by CORS middleware by default.
CORS_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]
_extra_origins = os.environ.get("UZLEGAL_CORS_ORIGINS", "")
for _origin in _extra_origins.split(","):
    _origin = _origin.strip().rstrip("/")
    if _origin and _origin not in CORS_ORIGINS:
        CORS_ORIGINS.append(_origin)

FRONTEND_URL = os.environ.get("UZLEGAL_FRONTEND_URL", "http://127.0.0.1:5173").rstrip("/")

SOURCE_FILES = {
    "o-sudah": {
        "file": "doc1.txt",
        "sha256": "C67FA44964400627668B0447A31659EEA0B004319976774EC2EFF8B4E7BF09AD",
    },
    "o-vss": {
        "file": "doc2.txt",
        "sha256": "763C605DC45566CA83B28E7755E595C37436FBC3E3C05103DC9C907DB5D6CCC5",
    },
}

DISCLAIMER = (
    "Система работает только с текстами двух законов Республики Узбекистан "
    "в том виде, в каком они представлены в исходных материалах. "
    "Сведения о дате последней редакции не подтверждены. "
    "Материалы носят информационно-справочный характер и не заменяют официальную "
    "юридическую консультацию."
)
