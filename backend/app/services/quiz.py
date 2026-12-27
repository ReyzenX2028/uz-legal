"""Quiz logic: the 30-card game, server-side grading, history and legacy tests.

The game is a single deck of 30 single-choice questions (four options each)
covering both laws. The client walks through the cards in any order, asks the
server to check one answer at a time (``check_answer``) and, once every card is
finished, submits the whole result (``complete_game``) so that the attempt is
stored in ``test_sessions`` / ``test_answers`` and appears in the history and
statistics. The legacy ``start_test`` / ``submit_test`` flow is kept for API
compatibility.
"""
from __future__ import annotations

import random

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from ..models import (
    Article,
    Law,
    Question,
    TestAnswer,
    TestSession,
    utcnow,
)

OPTION_LABELS = ("A", "B", "C", "D")

# Difficulty ladder of one game session: 5 easy, 7 medium, 10 hard, 8 expert.
DIFFICULTY_ORDER = ("easy", "medium", "hard", "expert")
SESSION_COMPOSITION = (("easy", 5), ("medium", 7), ("hard", 10), ("expert", 8))
GAME_SESSION_SIZE = sum(count for _, count in SESSION_COMPOSITION)
DIFFICULTY_RANK = {level: rank for rank, level in enumerate(DIFFICULTY_ORDER)}

GAME_LAW_TITLE = "О судах и О Высшем судейском совете Республики Узбекистан"
GAME_LAW_SHORT = "О судах · О ВСС"


class QuizError(Exception):
    """Domain error with an HTTP status code understood by the router."""

    def __init__(self, detail: str, status_code: int = 400):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def _available_counts(total: int) -> list[int]:
    if total <= 0:
        return []
    counts = [c for c in (5, 10) if c < total]
    counts.append(total)
    return counts


def _label(index: int) -> str:
    return OPTION_LABELS[index] if index < len(OPTION_LABELS) else str(index + 1)


def _active_questions(db: Session, law_id: int | None = None) -> list[Question]:
    stmt = (
        select(Question)
        .options(
            selectinload(Question.options),
            joinedload(Question.article).joinedload(Article.law),
        )
        .where(Question.is_active.is_(True))
        .order_by(Question.law_id, Question.order_index, Question.id)
    )
    if law_id is not None:
        stmt = stmt.where(Question.law_id == law_id)
    return list(db.scalars(stmt).unique())


def tests_overview(db: Session) -> dict:
    laws = list(db.scalars(select(Law).order_by(Law.order_index)))
    overview = []
    total_questions = 0
    for law in laws:
        questions = list(
            db.scalars(
                select(Question).where(Question.law_id == law.id, Question.is_active.is_(True))
            )
        )
        total = len(questions)
        total_questions += total
        single = sum(1 for q in questions if q.question_type == "single")
        multiple = total - single
        overview.append(
            {
                "law_id": law.id,
                "law_title": law.title,
                "law_short_title": law.short_title,
                "law_slug": law.slug,
                "law_number": law.law_number,
                "question_count": total,
                "single_count": single,
                "multiple_count": multiple,
                "available_counts": _available_counts(total),
            }
        )
    return {
        "laws": overview,
        "total_questions": total_questions,
        "game_question_count": GAME_SESSION_SIZE,
    }


# ------------------------------------------------------------------ game API
def _difficulty_of(question: Question) -> str:
    level = str(getattr(question, "difficulty", "") or "medium")
    return level if level in DIFFICULTY_RANK else "medium"


def _kind_of(question: Question) -> str:
    kind = str(getattr(question, "kind", "") or "standard")
    return kind if kind in ("standard", "find_true", "situation", "comparison") else "standard"


def _game_deck(db: Session) -> list[Question]:
    """Build the 30-card session deck ordered easy -> expert.

    Selection rotates through each difficulty pool by the number of already
    completed game sessions, so consecutive games mostly draw fresh questions
    (no repetition of the previous deck) while repeated reads of the same
    not-yet-completed game stay stable.
    """
    questions = _active_questions(db)
    completed_games = int(
        db.scalar(
            select(func.count(TestSession.id)).where(
                TestSession.law_id.is_(None), TestSession.status == "completed"
            )
        )
        or 0
    )
    deck: list[Question] = []
    used: set[int] = set()
    for level, count in SESSION_COMPOSITION:
        pool = [q for q in questions if _difficulty_of(q) == level]
        if not pool:
            continue
        start = (completed_games * count) % len(pool)
        picked = [pool[(start + i) % len(pool)] for i in range(min(count, len(pool)))]
        deck.extend(picked)
        used.update(q.id for q in picked)
    if len(deck) < GAME_SESSION_SIZE:
        leftovers = sorted(
            (q for q in questions if q.id not in used),
            key=lambda q: (DIFFICULTY_RANK[_difficulty_of(q)], q.order_index, q.id),
        )
        deck.extend(leftovers[: GAME_SESSION_SIZE - len(deck)])
    return deck[:GAME_SESSION_SIZE]


def game_overview(db: Session) -> dict:
    """Return the ordered 30-card deck. Correct answers are not leaked."""
    deck = _game_deck(db)
    return {
        "total": len(deck),
        "questions": [
            {
                "id": q.id,
                "number": index,
                "prompt": q.prompt,
                "topic": q.topic,
                "difficulty": _difficulty_of(q),
                "kind": _kind_of(q),
                "options": [
                    {"id": o.id, "label": _label(idx), "text": o.text}
                    for idx, o in enumerate(q.options)
                ],
            }
            for index, q in enumerate(deck, start=1)
        ],
    }


def _check_payload(question: Question, selected_id: int | None) -> dict:
    options = list(question.options)
    correct = next((o for o in options if o.is_correct), None)
    if correct is None:  # pragma: no cover - guarded by the importer
        raise QuizError("Вопрос не имеет верного варианта ответа.", 500)
    selected = None
    if selected_id is not None:
        selected = next((o for o in options if o.id == selected_id), None)
        if selected is None:
            raise QuizError("Вариант ответа не относится к вопросу.", 400)
    revealed = selected is None
    is_correct = None if revealed else bool(selected.is_correct)
    wrong_explanation = None
    if selected is not None and not selected.is_correct:
        wrong_explanation = selected.feedback or None
    article = question.article
    law = article.law
    return {
        "question_id": question.id,
        "difficulty": _difficulty_of(question),
        "kind": _kind_of(question),
        "selected_option_id": selected.id if selected is not None else None,
        "correct_option_id": correct.id,
        "is_correct": is_correct,
        "revealed": revealed,
        "explanation": question.explanation,
        "wrong_explanation": wrong_explanation,
        "source_quote": question.source_quote,
        "article_id": article.id,
        "article_number": article.article_number,
        "article_title": article.title,
        "law_id": law.id,
        "law_slug": law.slug,
        "law_title": law.title,
        "law_short_title": law.short_title,
        "law_number": law.law_number,
    }


def check_answer(db: Session, question_id: int, option_id: int | None) -> dict:
    """Grade one card. Without ``option_id`` the correct answer is revealed."""
    question = db.scalar(
        select(Question)
        .options(
            selectinload(Question.options),
            joinedload(Question.article).joinedload(Article.law),
        )
        .where(Question.id == question_id)
    )
    if question is None or not question.is_active:
        raise QuizError("Вопрос не найден.", 404)
    return _check_payload(question, option_id)


def _result_question(
    question: Question,
    number: int,
    selected_ids: list[int],
    is_correct: bool,
    revealed: bool,
) -> dict:
    options = list(question.options)
    selected = set(selected_ids)
    correct_ids = sorted(o.id for o in options if o.is_correct)
    article = question.article
    law = article.law
    return {
        "id": question.id,
        "number": number,
        "prompt": question.prompt,
        "question_type": question.question_type,
        "topic": question.topic,
        "difficulty": _difficulty_of(question),
        "kind": _kind_of(question),
        "is_correct": is_correct,
        "revealed": revealed,
        "options": [
            {
                "id": o.id,
                "label": _label(idx),
                "text": o.text,
                "is_correct": o.is_correct,
                "selected": o.id in selected,
                "feedback": o.feedback,
            }
            for idx, o in enumerate(options)
        ],
        "correct_option_ids": correct_ids,
        "selected_option_ids": sorted(selected),
        "explanation": question.explanation,
        "source_quote": question.source_quote,
        "article_id": question.article_id,
        "article_number": article.article_number,
        "article_title": article.title,
        "law_id": law.id,
        "law_short_title": law.short_title,
        "law_number": law.law_number,
    }


def _session_result(db: Session, session: TestSession) -> dict:
    question_ids: list[int] = list(session.question_ids or [])
    questions = {
        q.id: q
        for q in db.scalars(
            select(Question)
            .options(
                selectinload(Question.options),
                joinedload(Question.article).joinedload(Article.law),
            )
            .where(Question.id.in_(question_ids))
        ).unique()
    }
    answers = {a.question_id: a for a in session.answers}
    result_questions = []
    for number, qid in enumerate(question_ids, start=1):
        question = questions.get(qid)
        if question is None:
            continue
        answer = answers.get(qid)
        selected_ids = list(answer.selected_option_ids or []) if answer else []
        is_correct = bool(answer.is_correct) if answer else False
        revealed = answer is not None and not selected_ids and not is_correct
        result_questions.append(
            _result_question(question, number, selected_ids, is_correct, revealed)
        )
    max_score = session.max_score or len(question_ids) or 1
    score = session.score or 0
    if session.law_id is None:
        law_title = GAME_LAW_TITLE
    else:
        law_title = session.law.title if session.law is not None else ""
    return {
        "session_id": session.id,
        "law_id": session.law_id,
        "law_title": law_title,
        "status": "completed",
        "score": score,
        "max_score": max_score,
        "percentage": round(score / max_score * 100),
        "started_at": session.started_at,
        "completed_at": session.completed_at,
        "questions": result_questions,
    }


def complete_game(db: Session, answers: list[dict]) -> dict:
    """Store a finished game (all cards answered or revealed) and return the result."""
    questions = _active_questions(db)
    if not questions:
        raise QuizError("Вопросы для игры не найдены.", 400)
    by_id = {q.id: q for q in questions}
    answer_map: dict[int, dict] = {}
    for item in answers:
        qid = item["question_id"]
        if qid not in by_id:
            raise QuizError(f"Вопрос {qid} не относится к игре.", 400)
        answer_map[qid] = item
    if len(answer_map) != GAME_SESSION_SIZE:
        raise QuizError(
            "Для завершения игры нужно ответить на все вопросы или открыть правильные ответы.",
            400,
        )
    composition = {level: 0 for level in DIFFICULTY_ORDER}
    for qid in answer_map:
        composition[_difficulty_of(by_id[qid])] += 1
    if composition != dict(SESSION_COMPOSITION):
        raise QuizError(
            "Игровая сессия должна состоять из 5 лёгких, 7 средних, 10 сложных "
            "и 8 экспертных вопросов.",
            400,
        )
    deck = sorted(
        (by_id[qid] for qid in answer_map),
        key=lambda q: (DIFFICULTY_RANK[_difficulty_of(q)], q.order_index, q.id),
    )

    now = utcnow()
    score = 0
    answer_rows: list[TestAnswer] = []
    for question in deck:
        item = answer_map[question.id]
        option_id = item.get("option_id")
        revealed = bool(item.get("revealed"))
        valid_ids = {o.id for o in question.options}
        if option_id is None:
            if not revealed:
                raise QuizError(
                    f"Вопрос {question.id}: выберите вариант ответа или откройте правильный ответ.",
                    400,
                )
            selected_ids: list[int] = []
            is_correct = False
        else:
            if option_id not in valid_ids:
                raise QuizError(
                    f"Вариант ответа {option_id} не относится к вопросу {question.id}.", 400
                )
            selected_ids = [option_id]
            is_correct = any(o.id == option_id and o.is_correct for o in question.options)
            if is_correct:
                score += 1
        answer_rows.append(
            TestAnswer(
                question_id=question.id,
                selected_option_ids=selected_ids,
                is_correct=is_correct,
                answered_at=now,
            )
        )

    session = TestSession(
        law_id=None,
        question_ids=[q.id for q in deck],
        question_count=len(deck),
        status="completed",
        score=score,
        max_score=len(deck),
        started_at=now,
        completed_at=now,
    )
    db.add(session)
    db.flush()
    for row in answer_rows:
        row.session_id = session.id
    db.add_all(answer_rows)
    db.commit()
    db.refresh(session)
    return _session_result(db, session)


def get_session_result(db: Session, session_id: int) -> dict:
    session = db.scalar(
        select(TestSession)
        .options(joinedload(TestSession.law), selectinload(TestSession.answers))
        .where(TestSession.id == session_id)
    )
    if session is None:
        raise QuizError("Тестовая сессия не найдена.", 404)
    if session.status != "completed":
        raise QuizError("Игра ещё не завершена.", 409)
    return _session_result(db, session)


# ------------------------------------------------------- legacy test flow API
def start_test(db: Session, law_id: int, question_count: int) -> dict:
    law = db.get(Law, law_id)
    if law is None:
        raise QuizError("Закон не найден.", 404)
    questions = list(
        db.scalars(
            select(Question)
            .options(selectinload(Question.options))
            .where(Question.law_id == law_id, Question.is_active.is_(True))
            .order_by(Question.id)
        )
    )
    available = len(questions)
    if available == 0:
        raise QuizError("Для этого закона пока нет тестовых вопросов.", 400)
    if question_count > available:
        raise QuizError(f"Для выбранного закона доступно только {available} вопросов.", 400)
    selected = random.sample(questions, question_count)
    session = TestSession(
        law_id=law_id,
        question_ids=[q.id for q in selected],
        question_count=question_count,
        status="in_progress",
        max_score=question_count,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return {
        "session_id": session.id,
        "law_id": law.id,
        "law_title": law.title,
        "question_count": question_count,
        "questions": [
            {
                "id": q.id,
                "prompt": q.prompt,
                "topic": q.topic,
                "difficulty": _difficulty_of(q),
                "kind": _kind_of(q),
                "question_type": q.question_type,
                "options": [{"id": o.id, "text": o.text} for o in q.options],
            }
            for q in selected
        ],
    }


def submit_test(db: Session, session_id: int, answers: list[dict]) -> dict:
    session = db.get(TestSession, session_id)
    if session is None:
        raise QuizError("Тестовая сессия не найдена.", 404)
    if session.status != "in_progress":
        raise QuizError("Тест уже завершён. Повторная отправка ответов не допускается.", 409)

    question_ids: list[int] = list(session.question_ids or [])
    questions = {
        q.id: q
        for q in db.scalars(
            select(Question)
            .options(
                selectinload(Question.options),
                joinedload(Question.article).joinedload(Article.law),
            )
            .where(Question.id.in_(question_ids))
        ).unique()
    }
    if len(questions) != len(question_ids):
        raise QuizError("Состав вопросов теста изменился. Начните новый тест.", 409)

    selected_map: dict[int, list[int]] = {}
    for item in answers:
        qid = item["question_id"]
        if qid not in questions:
            raise QuizError(f"Вопрос {qid} не относится к данной тестовой сессии.", 400)
        question = questions[qid]
        valid_ids = {o.id for o in question.options}
        option_ids = list(item.get("option_ids") or [])
        unknown = [oid for oid in option_ids if oid not in valid_ids]
        if unknown:
            raise QuizError(
                f"Вариант ответа {unknown[0]} не относится к вопросу {qid}.", 400
            )
        if question.question_type == "single" and len(option_ids) > 1:
            raise QuizError(
                f"В вопросе {qid} можно выбрать только один вариант ответа.", 400
            )
        selected_map[qid] = option_ids

    completed_at = utcnow()
    score = 0
    answer_rows: list[TestAnswer] = []
    result_questions: list[dict] = []
    for number, qid in enumerate(question_ids, start=1):
        question = questions[qid]
        selected = set(selected_map.get(qid, []))
        correct_ids = {o.id for o in question.options if o.is_correct}
        is_correct = bool(selected) and selected == correct_ids
        if is_correct:
            score += 1
        answer_rows.append(
            TestAnswer(
                session_id=session.id,
                question_id=qid,
                selected_option_ids=sorted(selected),
                is_correct=is_correct,
                answered_at=completed_at,
            )
        )
        result_questions.append(
            _result_question(question, number, sorted(selected), is_correct, False)
        )

    max_score = session.max_score or len(question_ids) or 1
    # Atomic guard against double submission.
    guard = db.execute(
        update(TestSession)
        .where(TestSession.id == session.id, TestSession.status == "in_progress")
        .values(status="completed", score=score, completed_at=completed_at)
    )
    if guard.rowcount != 1:
        db.rollback()
        raise QuizError("Тест уже завершён. Повторная отправка ответов не допускается.", 409)
    db.add_all(answer_rows)
    db.commit()
    db.refresh(session)

    return {
        "session_id": session.id,
        "law_id": session.law_id,
        "law_title": questions[question_ids[0]].article.law.title if question_ids else "",
        "status": "completed",
        "score": score,
        "max_score": max_score,
        "percentage": round(score / max_score * 100),
        "started_at": session.started_at,
        "completed_at": session.completed_at,
        "questions": result_questions,
    }


def test_history(db: Session, limit: int = 20) -> list[dict]:
    sessions = list(
        db.scalars(
            select(TestSession)
            .options(joinedload(TestSession.law))
            .where(TestSession.status == "completed")
            .order_by(TestSession.completed_at.desc(), TestSession.id.desc())
            .limit(limit)
        ).unique()
    )
    items = []
    for s in sessions:
        max_score = s.max_score or 1
        score = s.score or 0
        items.append(
            {
                "session_id": s.id,
                "law_id": s.law_id,
                "law_title": s.law.title if s.law is not None else GAME_LAW_TITLE,
                "law_short_title": s.law.short_title if s.law is not None else GAME_LAW_SHORT,
                "score": score,
                "max_score": max_score,
                "percentage": round(score / max_score * 100),
                "question_count": s.question_count,
                "started_at": s.started_at,
                "completed_at": s.completed_at,
            }
        )
    return items


def quiz_counts(db: Session) -> tuple[int, int]:
    question_count = int(
        db.scalar(select(func.count(Question.id)).where(Question.is_active.is_(True))) or 0
    )
    completed = int(
        db.scalar(
            select(func.count(TestSession.id)).where(TestSession.status == "completed")
        )
        or 0
    )
    return question_count, completed
