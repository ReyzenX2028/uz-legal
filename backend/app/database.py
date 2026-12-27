"""Database engine, session factory and declarative base."""
from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from . import config


class Base(DeclarativeBase):
    pass


def _build_engine(db_path: Path) -> Engine:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    eng = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 20},
        future=True,
    )

    @event.listens_for(eng, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):  # noqa: ANN001
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

    return eng


def _build_remote_engine(url: str) -> Engine:
    return create_engine(url, pool_pre_ping=True, future=True)


engine = (
    _build_remote_engine(config.DATABASE_URL)
    if config.DATABASE_URL
    else _build_engine(config.get_db_path())
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def ensure_schema_columns(engine: Engine) -> None:
    """Add columns introduced after a database was first created (idempotent).

    ``CREATE TABLE`` in ``create_all`` never alters existing tables, so older
    SQLite/PostgreSQL databases gain new columns through explicit ALTERs here.
    """
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    if not inspector.has_table("questions"):
        return
    columns = {col["name"] for col in inspector.get_columns("questions")}
    if "difficulty" not in columns:
        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE questions ADD COLUMN difficulty VARCHAR(16) DEFAULT 'medium'")
            )
    if "kind" not in columns:
        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE questions ADD COLUMN kind VARCHAR(24) DEFAULT 'standard'")
            )


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
