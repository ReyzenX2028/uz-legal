"""Shared pytest fixtures.

Every test gets its own copy of a freshly imported database, so tests never
depend on execution order and never touch sql/legal.db.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.database import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.importer import rebuild_database  # noqa: E402


@pytest.fixture(scope="session")
def extracted_dir() -> Path:
    return ROOT_DIR / "extracted"


@pytest.fixture(scope="session")
def template_db(tmp_path_factory, extracted_dir) -> Path:
    path = tmp_path_factory.mktemp("uzlegal_template") / "legal.db"
    report = rebuild_database(path, extracted_dir)
    assert report["warnings"] == [], report["warnings"]
    return path


@pytest.fixture()
def db_file(tmp_path, template_db) -> Path:
    path = tmp_path / "legal.db"
    shutil.copyfile(template_db, path)
    return path


@pytest.fixture()
def engine(db_file):
    eng = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 20},
        future=True,
    )

    @event.listens_for(eng, "connect")
    def _pragma(conn, _record):  # noqa: ANN001
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    yield eng
    eng.dispose()


@pytest.fixture()
def session_factory(engine):
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


@pytest.fixture()
def db_session(session_factory):
    session = session_factory()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(session_factory):
    def _override():  # noqa: ANN202
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
