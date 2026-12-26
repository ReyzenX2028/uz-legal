"""Rebuild or refresh the SQLite database from the two local source files.

Usage (from the project root or from backend/):
    python backend/scripts/import_laws.py            # rebuild sql/legal.db from scratch
    python backend/scripts/import_laws.py --keep     # update the existing database in place
    python backend/scripts/import_laws.py --db path/to/other.db
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Импорт двух законов и банка вопросов в SQLite")
    parser.add_argument("--db", type=Path, default=None, help="Путь к файлу базы данных")
    parser.add_argument(
        "--extracted",
        type=Path,
        default=None,
        help="Каталог с исходниками doc1.txt и doc2.txt (по умолчанию extracted/)",
    )
    parser.add_argument(
        "--keep",
        action="store_true",
        help="Не удалять файл базы, а обновить существующие записи",
    )
    args = parser.parse_args()

    from app import config
    from app.database import Base
    from app.services.importer import import_laws, rebuild_database

    if args.keep:
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker

        target = (args.db or config.get_db_path()).expanduser().resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(
            f"sqlite:///{target.as_posix()}",
            connect_args={"check_same_thread": False},
            future=True,
        )
        Base.metadata.create_all(engine)
        Session = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
        with Session() as session:
            report = import_laws(session, args.extracted)
        engine.dispose()
        report["db_path"] = str(target)
    else:
        target = (args.db or config.DEFAULT_DB_PATH).expanduser().resolve()
        report = rebuild_database(target, args.extracted)
        report["db_path"] = str(target)

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
