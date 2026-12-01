from fastapi import APIRouter, Depends, Response

from app.principals import Principal, read_principal
from app.summaries import build_summary

router = APIRouter()
SUMMARIES: dict[str, dict[str, int]] = {}


@router.get("/account/summary")
def read_summary(response: Response, principal: Principal = Depends(read_principal)) -> dict[str, int]:
    response.headers["Cache-Control"] = "private, no-store"
    if principal.user_id not in SUMMARIES:
        SUMMARIES[principal.user_id] = build_summary(user_id=principal.user_id)
    return SUMMARIES[principal.user_id]
