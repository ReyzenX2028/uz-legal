"""Claim verification endpoint."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import ClaimRequest, ClaimResponse
from ..services.claims import check_claim

router = APIRouter(prefix="/claims", tags=["Проверка утверждений"])


@router.post("/check", response_model=ClaimResponse)
def check(payload: ClaimRequest, db: Session = Depends(get_db)) -> dict:
    return check_claim(db, payload.claim)
