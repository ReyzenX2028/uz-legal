"""Laws and articles endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from ..database import get_db
from ..models import Article, Chapter, Law, Question
from ..schemas import (
    ArticleBrief,
    ArticleOut,
    ChapterOut,
    LawDetail,
    LawSummary,
)

laws_router = APIRouter(prefix="/laws", tags=["Законы"])
articles_router = APIRouter(prefix="/articles", tags=["Статьи"])


def _counts(db: Session, law_id: int) -> dict:
    chapter_count = db.scalar(
        select(func.count(Chapter.id)).where(Chapter.law_id == law_id)
    )
    article_count = db.scalar(
        select(func.count(Article.id)).where(Article.law_id == law_id)
    )
    question_count = db.scalar(
        select(func.count(Question.id)).where(
            Question.law_id == law_id, Question.is_active.is_(True)
        )
    )
    return {
        "chapter_count": int(chapter_count or 0),
        "article_count": int(article_count or 0),
        "question_count": int(question_count or 0),
    }


def _law_summary(law: Law, counts: dict) -> dict:
    return {
        "id": law.id,
        "slug": law.slug,
        "title": law.title,
        "short_title": law.short_title,
        "law_number": law.law_number,
        "adoption_date_text": law.adoption_date_text,
        "chamber_info": law.chamber_info,
        "source_file": law.source_file,
        "source_sha256": law.source_sha256,
        "source_type": law.source_type,
        "source_note": law.source_note,
        "revision_status": law.revision_status,
        "revision_note": law.revision_note,
        "completeness_note": law.completeness_note,
        "content_gaps": list(law.content_gaps or []),
        "order_index": law.order_index,
        **counts,
    }


def _article_brief(art: Article) -> dict:
    return {
        "id": art.id,
        "law_id": art.law_id,
        "chapter_id": art.chapter_id,
        "article_number": art.article_number,
        "title": art.title,
        "order_index": art.order_index,
    }


@laws_router.get("", response_model=list[LawSummary])
def list_laws(db: Session = Depends(get_db)) -> list[dict]:
    laws = list(db.scalars(select(Law).order_by(Law.order_index)))
    return [_law_summary(law, _counts(db, law.id)) for law in laws]


@laws_router.get("/{law_id}", response_model=LawDetail)
def get_law(law_id: int, db: Session = Depends(get_db)) -> dict:
    law = db.scalar(
        select(Law)
        .options(selectinload(Law.chapters).selectinload(Chapter.articles))
        .where(Law.id == law_id)
    )
    if law is None:
        raise HTTPException(status_code=404, detail="Закон не найден")
    data = _law_summary(law, _counts(db, law.id))
    data["chapters"] = [
        ChapterOut(
            id=chapter.id,
            number=chapter.number,
            title=chapter.title,
            order_index=chapter.order_index,
            is_appendix=chapter.is_appendix,
            articles=[ArticleBrief(**_article_brief(a)) for a in chapter.articles],
        ).model_dump()
        for chapter in law.chapters
    ]
    return data


@laws_router.get("/{law_id}/articles", response_model=list[ArticleBrief])
def list_law_articles(
    law_id: int,
    chapter_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
) -> list[dict]:
    law = db.get(Law, law_id)
    if law is None:
        raise HTTPException(status_code=404, detail="Закон не найден")
    query = select(Article).where(Article.law_id == law_id)
    if chapter_id is not None:
        query = query.where(Article.chapter_id == chapter_id)
    articles = db.scalars(query.order_by(Article.order_index))
    return [_article_brief(art) for art in articles]


@articles_router.get("/{article_id}", response_model=ArticleOut)
def get_article(article_id: int, db: Session = Depends(get_db)) -> dict:
    art = db.scalar(
        select(Article)
        .options(joinedload(Article.law), joinedload(Article.chapter))
        .where(Article.id == article_id)
    )
    if art is None:
        raise HTTPException(status_code=404, detail="Статья не найдена")
    prev_art = db.scalar(
        select(Article)
        .where(Article.law_id == art.law_id, Article.order_index < art.order_index)
        .order_by(Article.order_index.desc())
        .limit(1)
    )
    next_art = db.scalar(
        select(Article)
        .where(Article.law_id == art.law_id, Article.order_index > art.order_index)
        .order_by(Article.order_index.asc())
        .limit(1)
    )
    return {
        "id": art.id,
        "law_id": art.law_id,
        "law_title": art.law.title,
        "law_short_title": art.law.short_title,
        "law_number": art.law.law_number,
        "law_slug": art.law.slug,
        "chapter_id": art.chapter_id,
        "chapter_number": art.chapter.number,
        "chapter_title": art.chapter.title,
        "article_number": art.article_number,
        "title": art.title,
        "text": art.text,
        "paragraphs": art.paragraphs,
        "order_index": art.order_index,
        "source_file": art.source_file,
        "source_note": art.source_note,
        "revision_date": art.revision_date,
        "revision_note": art.law.revision_note,
        "prev_article": _article_brief(prev_art) if prev_art else None,
        "next_article": _article_brief(next_art) if next_art else None,
    }
