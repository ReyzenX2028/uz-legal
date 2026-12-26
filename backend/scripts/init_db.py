"""Production entrypoint helper: create tables (if needed) and import data.

Idempotent: safe to run on every deploy/restart. Uses DATABASE_URL
(PostgreSQL) when set, otherwise the local SQLite file.

Usage:
    python backend/scripts/init_db.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app import config
    from app.database import Base, ensure_schema_columns
    from app.services.importer import import_laws

    url = config.get_database_url()
    if url:
        engine = create_engine(url, pool_pre_ping=True, future=True)
        target_label = "remote (DATABASE_URL)"
    else:
        target = config.get_db_path()
        target.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(
            f"sqlite:///{target.as_posix()}",
            connect_args={"check_same_thread": False},
            future=True,
        )
        target_label = str(target)

    Base.metadata.create_all(engine)
    ensure_schema_columns(engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with Session() as session:
        report = import_laws(session)
    engine.dispose()
    report["db_path"] = target_label
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
