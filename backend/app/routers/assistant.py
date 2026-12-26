"""Legal assistant endpoint."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import AssistantRequest, AssistantResponse
from ..services.assistant import answer_question

router = APIRouter(prefix="/assistant", tags=["Юридический помощник"])


@router.post("/ask", response_model=AssistantResponse)
def ask(payload: AssistantRequest, db: Session = Depends(get_db)) -> dict:
    return answer_question(db, payload.question)
