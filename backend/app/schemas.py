"""Pydantic schemas for the REST API."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# ---------------------------------------------------------------- health/meta
class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    version: str
    database: Literal["ok", "error"]
    laws: int
    articles: int


class LawStats(BaseModel):
    law_id: int
    slug: str
    short_title: str
    law_number: str
    chapter_count: int
    article_count: int
    question_count: int
    content_gaps: list[str]


class StatsResponse(BaseModel):
    law_count: int
    chapter_count: int
    article_count: int
    question_count: int
    completed_tests: int
    search_count: int
    assistant_count: int
    claim_count: int
    laws: list[LawStats]


# ---------------------------------------------------------------- laws/articles
class ArticleBrief(BaseModel):
    id: int
    law_id: int
    chapter_id: int
    article_number: str
    title: str
    order_index: int


class ChapterOut(BaseModel):
    id: int
    number: str
    title: str
    order_index: int
    is_appendix: bool
    articles: list[ArticleBrief]


class LawSummary(BaseModel):
    id: int
    slug: str
    title: str
    short_title: str
    law_number: str
    adoption_date_text: str
    chamber_info: str | None
    source_file: str
    source_sha256: str
    source_type: str
    source_note: str
    revision_status: str
    revision_note: str
    completeness_note: str
    content_gaps: list[str]
    order_index: int
    article_count: int
    chapter_count: int
    question_count: int


class LawDetail(LawSummary):
    chapters: list[ChapterOut]


class ArticleOut(BaseModel):
    id: int
    law_id: int
    law_title: str
    law_short_title: str
    law_number: str
    law_slug: str
    chapter_id: int
    chapter_number: str
    chapter_title: str
    article_number: str
    title: str
    text: str
    paragraphs: list[str]
    order_index: int
    source_file: str
    source_note: str | None
    revision_date: str | None
    revision_note: str
    prev_article: ArticleBrief | None
    next_article: ArticleBrief | None


# ---------------------------------------------------------------- search
class SearchResultItem(BaseModel):
    article_id: int
    law_id: int
    law_slug: str
    law_short_title: str
    law_number: str
    article_number: str
    article_title: str
    chapter_title: str
    snippet: str
    score: float
    matched_terms: list[str]


class SearchResponse(BaseModel):
    query: str
    total: int
    items: list[SearchResultItem]
    notice: str | None = None


class SearchHistoryItem(BaseModel):
    id: int
    query: str
    created_at: datetime


class ClearHistoryResponse(BaseModel):
    cleared: int


# ---------------------------------------------------------------- assistant
class AssistantRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)

    @field_validator("question")
    @classmethod
    def strip_question(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Вопрос слишком короткий")
        return value


class SourceRef(BaseModel):
    law_id: int
    law_slug: str
    law_title: str
    law_short_title: str
    law_number: str
    article_id: int
    article_number: str
    article_title: str
    chapter_number: str
    chapter_title: str
    label: str
    quote: str


class AssistantResponse(BaseModel):
    question: str
    status: Literal["answered", "insufficient", "clarify"]
    answer: str
    sources: list[SourceRef]
    suggestions: list[str] = Field(default_factory=list)
    disclaimer: str


# ---------------------------------------------------------------- claims
class ClaimRequest(BaseModel):
    claim: str = Field(min_length=5, max_length=1000)

    @field_validator("claim")
    @classmethod
    def strip_claim(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 5:
            raise ValueError("Утверждение слишком короткое")
        return value


class ClaimReference(BaseModel):
    article_id: int
    article_number: str
    article_title: str
    chapter_title: str
    quote: str


class ClaimLawResult(BaseModel):
    law_id: int
    law_slug: str
    law_title: str
    law_short_title: str
    law_number: str
    status: Literal["supported", "contradicted", "insufficient"]
    reasoning: str
    reference: ClaimReference | None = None


class ClaimResponse(BaseModel):
    claim: str
    overall_status: Literal["supported", "contradicted", "insufficient"]
    summary: str
    results: list[ClaimLawResult]
    disclaimer: str


# ---------------------------------------------------------------- tests
class TestLawOverview(BaseModel):
    law_id: int
    law_title: str
    law_short_title: str
    law_slug: str
    law_number: str
    question_count: int
    single_count: int
    multiple_count: int
    available_counts: list[int]


class TestsOverview(BaseModel):
    laws: list[TestLawOverview]
    total_questions: int
    game_question_count: int


class GameOption(BaseModel):
    id: int
    label: str
    text: str


class GameQuestion(BaseModel):
    id: int
    number: int
    prompt: str
    topic: str
    difficulty: str = "medium"
    kind: str = "standard"
    options: list[GameOption]


class GameOverview(BaseModel):
    total: int
    questions: list[GameQuestion]


class TestCheckRequest(BaseModel):
    question_id: int = Field(gt=0)
    option_id: int | None = Field(default=None, gt=0)


class TestCheckResponse(BaseModel):
    question_id: int
    difficulty: str = "medium"
    kind: str = "standard"
    selected_option_id: int | None
    correct_option_id: int
    is_correct: bool | None
    revealed: bool
    explanation: str
    wrong_explanation: str | None
    source_quote: str
    article_id: int
    article_number: str
    article_title: str
    law_id: int
    law_slug: str
    law_title: str
    law_short_title: str
    law_number: str


class GameAnswerInput(BaseModel):
    question_id: int = Field(gt=0)
    option_id: int | None = Field(default=None, gt=0)
    revealed: bool = False


class GameCompleteRequest(BaseModel):
    answers: list[GameAnswerInput] = Field(min_length=1, max_length=100)

    @field_validator("answers")
    @classmethod
    def unique_game_questions(cls, value: list[GameAnswerInput]) -> list[GameAnswerInput]:
        ids = [a.question_id for a in value]
        if len(set(ids)) != len(ids):
            raise ValueError("Ответы на один вопрос не должны повторяться")
        return value


class TestStartRequest(BaseModel):
    law_id: int = Field(gt=0)
    question_count: int = Field(ge=1, le=100)


class TestOptionPublic(BaseModel):
    id: int
    text: str


class TestQuestionPublic(BaseModel):
    id: int
    prompt: str
    topic: str = ""
    difficulty: str = "medium"
    kind: str = "standard"
    question_type: Literal["single", "multiple"]
    options: list[TestOptionPublic]


class TestStartResponse(BaseModel):
    session_id: int
    law_id: int
    law_title: str
    question_count: int
    questions: list[TestQuestionPublic]


class TestAnswerInput(BaseModel):
    question_id: int = Field(gt=0)
    option_ids: list[int] = Field(default_factory=list, max_length=20)

    @field_validator("option_ids")
    @classmethod
    def unique_options(cls, value: list[int]) -> list[int]:
        if any(v <= 0 for v in value):
            raise ValueError("Некорректный идентификатор варианта ответа")
        if len(set(value)) != len(value):
            raise ValueError("Варианты ответа не должны повторяться")
        return value


class TestSubmitRequest(BaseModel):
    session_id: int = Field(gt=0)
    answers: list[TestAnswerInput] = Field(min_length=1, max_length=100)

    @field_validator("answers")
    @classmethod
    def unique_questions(cls, value: list[TestAnswerInput]) -> list[TestAnswerInput]:
        ids = [a.question_id for a in value]
        if len(set(ids)) != len(ids):
            raise ValueError("Ответы на один вопрос не должны повторяться")
        return value


class TestOptionResult(BaseModel):
    id: int
    label: str
    text: str
    is_correct: bool
    selected: bool
    feedback: str | None = None


class TestQuestionResult(BaseModel):
    id: int
    number: int
    prompt: str
    question_type: Literal["single", "multiple"]
    topic: str
    difficulty: str = "medium"
    kind: str = "standard"
    is_correct: bool
    revealed: bool = False
    options: list[TestOptionResult]
    correct_option_ids: list[int]
    selected_option_ids: list[int]
    explanation: str
    source_quote: str
    article_id: int
    article_number: str
    article_title: str
    law_id: int
    law_short_title: str
    law_number: str


class TestSessionResult(BaseModel):
    session_id: int
    law_id: int | None
    law_title: str
    status: Literal["completed"]
    score: int
    max_score: int
    percentage: int
    started_at: datetime
    completed_at: datetime
    questions: list[TestQuestionResult]


class TestHistoryItem(BaseModel):
    session_id: int
    law_id: int | None
    law_title: str
    law_short_title: str
    score: int
    max_score: int
    percentage: int
    question_count: int
    started_at: datetime
    completed_at: datetime


class TestHistoryResponse(BaseModel):
    items: list[TestHistoryItem]


class ErrorResponse(BaseModel):
    detail: str


class ValidationErrorItem(BaseModel):
    loc: list[str | int]
    msg: str
    type: str


class ValidationErrorResponse(BaseModel):
    detail: str
    errors: list[ValidationErrorItem]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)
