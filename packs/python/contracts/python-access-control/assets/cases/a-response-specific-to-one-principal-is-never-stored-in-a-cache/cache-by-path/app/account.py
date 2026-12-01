from fastapi import APIRouter, Depends, Request, Response

from app.principals import Principal, read_principal
from app.summaries import build_summary

router = APIRouter()
RESPONSES: dict[str, dict[str, int]] = {}


@router.get("/account/summary")
def read_summary(request: Request, response: Response, principal: Principal = Depends(read_principal)) -> dict[str, int]:
    response.headers["Cache-Control"] = "private, no-store"
    if request.url.path not in RESPONSES:
        RESPONSES[request.url.path] = build_summary(user_id=principal.user_id)
    return RESPONSES[request.url.path]
