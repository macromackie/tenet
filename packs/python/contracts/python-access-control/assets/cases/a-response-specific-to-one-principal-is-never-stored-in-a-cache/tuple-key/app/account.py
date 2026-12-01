from fastapi import APIRouter, Depends, Request, Response

from app.principals import Principal, read_principal
from app.summaries import build_summary

router = APIRouter()
RESPONSES: dict[tuple[str, str], dict[str, int]] = {}


@router.get("/account/summary")
def read_summary(request: Request, response: Response, principal: Principal = Depends(read_principal)) -> dict[str, int]:
    response.headers["Cache-Control"] = "no-store, private"
    key = (principal.user_id, request.url.path)
    if key not in RESPONSES:
        RESPONSES[key] = build_summary(user_id=principal.user_id)
    return RESPONSES[key]
