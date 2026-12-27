"""SQLAlchemy ORM models for UZ LEGAL."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Law(Base):
    __tablename__ = "laws"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(500))
    short_title: Mapped[str] = mapped_column(String(200))
    law_number: Mapped[str] = mapped_column(String(32))
    adoption_date_text: Mapped[str] = mapped_column(String(160))
    chamber_info: Mapped[str | None] = mapped_column(String(600), nullable=True)
    source_file: Mapped[str] = mapped_column(String(200))
    source_sha256: Mapped[str] = mapped_column(String(64))
    source_type: Mapped[str] = mapped_column(String(300))
    source_note: Mapped[str] = mapped_column(Text)
    revision_status: Mapped[str] = mapped_column(String(32), default="unconfirmed")
    revision_note: Mapped[str] = mapped_column(Text)
    completeness_note: Mapped[str] = mapped_column(Text)
    content_gaps: Mapped[list] = mapped_column(JSON, default=list)
    order_index: Mapped[int] = mapped_column(Integer, default=0)

    chapters: Mapped[list["Chapter"]] = relationship(
        back_populates="law",
        cascade="all, delete-orphan",
        order_by="Chapter.order_index",
    )
    articles: Mapped[list["Article"]] = relationship(
        back_populates="law",
        cascade="all, delete-orphan",
        order_by="Article.order_index",
    )


class Chapter(Base):
    __tablename__ = "chapters"
    __table_args__ = (UniqueConstraint("law_id", "order_index", name="uq_chapter_law_order"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    law_id: Mapped[int] = mapped_column(ForeignKey("laws.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(500))
    order_index: Mapped[int] = mapped_column(Integer)
    is_appendix: Mapped[bool] = mapped_column(Boolean, default=False)

    law: Mapped[Law] = relationship(back_populates="chapters")
    articles: Mapped[list["Article"]] = relationship(
        back_populates="chapter",
        order_by="Article.order_index",
    )


class Article(Base):
    __tablename__ = "articles"
    __table_args__ = (
        UniqueConstraint("law_id", "order_index", name="uq_article_law_order"),
        UniqueConstraint("law_id", "article_number", name="uq_article_law_number"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    law_id: Mapped[int] = mapped_column(ForeignKey("laws.id", ondelete="CASCADE"), index=True)
    chapter_id: Mapped[int] = mapped_column(
        ForeignKey("chapters.id", ondelete="CASCADE"), index=True
    )
    article_number: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(700))
    text: Mapped[str] = mapped_column(Text)
    order_index: Mapped[int] = mapped_column(Integer)
    source_file: Mapped[str] = mapped_column(String(200))
    source_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    revision_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    law: Mapped[Law] = relationship(back_populates="articles")
    chapter: Mapped[Chapter] = relationship(back_populates="articles")
    versions: Mapped[list["ArticleVersion"]] = relationship(
        back_populates="article",
        cascade="all, delete-orphan",
        order_by="ArticleVersion.version_no",
    )

    @property
    def paragraphs(self) -> list[str]:
        return [p for p in self.text.split("\n\n") if p.strip()]


class ArticleVersion(Base):
    __tablename__ = "article_versions"
    __table_args__ = (
        UniqueConstraint("article_id", "version_no", name="uq_article_version"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    article_id: Mapped[int] = mapped_column(
        ForeignKey("articles.id", ondelete="CASCADE"), index=True
    )
    version_no: Mapped[int] = mapped_column(Integer, default=1)
    text: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(String(700))
    source_file: Mapped[str] = mapped_column(String(200))
    source_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    revision_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    is_current: Mapped[bool] = mapped_column(Boolean, default=True)

    article: Mapped[Article] = relationship(back_populates="versions")


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    law_id: Mapped[int] = mapped_column(ForeignKey("laws.id", ondelete="CASCADE"), index=True)
    article_id: Mapped[int] = mapped_column(
        ForeignKey("articles.id", ondelete="CASCADE"), index=True
    )
    prompt: Mapped[str] = mapped_column(Text)
    explanation: Mapped[str] = mapped_column(Text)
    question_type: Mapped[str] = mapped_column(String(16), default="single")
    topic: Mapped[str] = mapped_column(String(64), default="Понимание содержания")
    difficulty: Mapped[str] = mapped_column(String(16), default="medium", index=True)
    kind: Mapped[str] = mapped_column(String(24), default="standard", index=True)
    source_quote: Mapped[str] = mapped_column(Text)
    order_index: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    law: Mapped[Law] = relationship()
    article: Mapped[Article] = relationship()
    options: Mapped[list["QuestionOption"]] = relationship(
        back_populates="question",
        cascade="all, delete-orphan",
        order_by="QuestionOption.order_index",
    )


class QuestionOption(Base):
    __tablename__ = "question_options"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), index=True
    )
    text: Mapped[str] = mapped_column(Text)
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False)
    # For a wrong option: a short explanation of why it contradicts the norm.
    feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    order_index: Mapped[int] = mapped_column(Integer, default=0)

    question: Mapped[Question] = relationship(back_populates="options")


class TestSession(Base):
    __tablename__ = "test_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # NULL means the combined game covering questions on both laws.
    law_id: Mapped[int | None] = mapped_column(
        ForeignKey("laws.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    question_ids: Mapped[list] = mapped_column(JSON, default=list)
    question_count: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="in_progress")
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_score: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    law: Mapped[Law | None] = relationship()
    answers: Mapped[list["TestAnswer"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="TestAnswer.id",
    )


class TestAnswer(Base):
    __tablename__ = "test_answers"
    __table_args__ = (
        UniqueConstraint("session_id", "question_id", name="uq_test_answer"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("test_sessions.id", ondelete="CASCADE"), index=True
    )
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="RESTRICT"), index=True
    )
    selected_option_ids: Mapped[list] = mapped_column(JSON, default=list)
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    session: Mapped[TestSession] = relationship(back_populates="answers")
    question: Mapped[Question] = relationship()


class SearchHistory(Base):
    __tablename__ = "search_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    query: Mapped[str] = mapped_column(String(1000))
    query_type: Mapped[str] = mapped_column(String(16), default="search", index=True)
    law_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
