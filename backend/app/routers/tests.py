"""Quiz endpoints: the 30-card game, legacy test flow and history."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import (
    GameCompleteRequest,
    GameOverview,
    TestCheckRequest,
    TestCheckResponse,
    TestHistoryResponse,
    TestSessionResult,
    TestStartRequest,
    TestStartResponse,
    TestSubmitRequest,
    TestsOverview,
)
from ..services.quiz import (
    QuizError,
    check_answer,
    complete_game,
    game_overview,
    get_session_result,
    start_test,
    submit_test,
    test_history,
    tests_overview,
)

router = APIRouter(prefix="/tests", tags=["Тестирование"])


@router.get("", response_model=TestsOverview)
def get_tests(db: Session = Depends(get_db)) -> dict:
    return tests_overview(db)


@router.get("/game", response_model=GameOverview)
def get_game(db: Session = Depends(get_db)) -> dict:
    return game_overview(db)


@router.post("/check", response_model=TestCheckResponse)
def check(payload: TestCheckRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return check_answer(db, payload.question_id, payload.option_id)
    except QuizError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/game/complete", response_model=TestSessionResult)
def complete(payload: GameCompleteRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return complete_game(db, [a.model_dump() for a in payload.answers])
    except QuizError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/start", response_model=TestStartResponse)
def start(payload: TestStartRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return start_test(db, payload.law_id, payload.question_count)
    except QuizError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post("/submit", response_model=TestSessionResult)
def submit(payload: TestSubmitRequest, db: Session = Depends(get_db)) -> dict:
    try:
        return submit_test(
            db,
            payload.session_id,
            [a.model_dump() for a in payload.answers],
        )
    except QuizError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get("/history", response_model=TestHistoryResponse)
def history(
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
) -> dict:
    return {"items": test_history(db, limit=limit)}


@router.get("/history/{session_id}", response_model=TestSessionResult)
def history_detail(session_id: int, db: Session = Depends(get_db)) -> dict:
    try:
        return get_session_result(db, session_id)
    except QuizError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
