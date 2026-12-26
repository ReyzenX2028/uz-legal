"""Search, search history and statistics endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from .. import __version__
from ..database import get_db
from ..models import Article, Chapter, Law, Question
from ..schemas import (
    ClearHistoryResponse,
    HealthResponse,
    LawStats,
    SearchHistoryItem,
    SearchResponse,
    StatsResponse,
)
from ..services.quiz import quiz_counts
from ..services.search import (
    clear_search_history,
    history_counts,
    recent_searches,
    run_search,
)

search_router = APIRouter(prefix="/search", tags=["Поиск"])
system_router = APIRouter(tags=["Система"])


@search_router.get("", response_model=SearchResponse)
def search(
    q: str = Query(..., min_length=1, max_length=200, description="Поисковый запрос"),
    limit: int = Query(default=20, ge=1, le=50),
    law_id: int | None = Query(default=None, gt=0, description="Фильтр по закону"),
    db: Session = Depends(get_db),
) -> dict:
    try:
        return run_search(db, q, limit=limit, law_id=law_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@search_router.get("/history", response_model=list[SearchHistoryItem])
def search_history(
    limit: int = Query(default=8, ge=1, le=50),
    db: Session = Depends(get_db),
) -> list[dict]:
    rows = recent_searches(db, limit=limit)
    return [
        {"id": row.id, "query": row.query, "created_at": row.created_at}
        for row in rows
    ]


@search_router.delete("/history", response_model=ClearHistoryResponse)
def delete_search_history(db: Session = Depends(get_db)) -> dict:
    return {"cleared": clear_search_history(db)}


@system_router.get("/health", response_model=HealthResponse, tags=["Система"])
def health(db: Session = Depends(get_db)) -> dict:
    try:
        db.execute(text("SELECT 1"))
        laws = int(db.scalar(select(func.count(Law.id))) or 0)
        articles = int(db.scalar(select(func.count(Article.id))) or 0)
        status = "ok" if laws > 0 and articles > 0 else "degraded"
        return {
            "status": status,
            "service": "UZ LEGAL API",
            "version": __version__,
            "database": "ok",
            "laws": laws,
            "articles": articles,
        }
    except Exception:  # noqa: BLE001 - health must never raise
        try:
            db.rollback()
        except Exception:  # noqa: BLE001
            pass
        return {
            "status": "degraded",
            "service": "UZ LEGAL API",
            "version": __version__,
            "database": "error",
            "laws": 0,
            "articles": 0,
        }


@system_router.get("/stats", response_model=StatsResponse, tags=["Система"])
def stats(db: Session = Depends(get_db)) -> dict:
    laws = list(db.scalars(select(Law).order_by(Law.order_index)))
    question_count, completed_tests = quiz_counts(db)
    h_counts = history_counts(db)
    chapter_total = int(db.scalar(select(func.count(Chapter.id))) or 0)
    article_total = int(db.scalar(select(func.count(Article.id))) or 0)
    law_stats = []
    for law in laws:
        law_stats.append(
            LawStats(
                law_id=law.id,
                slug=law.slug,
                short_title=law.short_title,
                law_number=law.law_number,
                chapter_count=int(
                    db.scalar(
                        select(func.count(Chapter.id)).where(Chapter.law_id == law.id)
                    )
                    or 0
                ),
                article_count=int(
                    db.scalar(
                        select(func.count(Article.id)).where(Article.law_id == law.id)
                    )
                    or 0
                ),
                question_count=int(
                    db.scalar(
                        select(func.count(Question.id)).where(
                            Question.law_id == law.id, Question.is_active.is_(True)
                        )
                    )
                    or 0
                ),
                content_gaps=list(law.content_gaps or []),
            ).model_dump()
        )
    return {
        "law_count": len(laws),
        "chapter_count": chapter_total,
        "article_count": article_total,
        "question_count": question_count,
        "completed_tests": completed_tests,
        "search_count": h_counts.get("search", 0),
        "assistant_count": h_counts.get("assistant", 0),
        "claim_count": h_counts.get("claim", 0),
        "laws": law_stats,
    }
