from fastapi import APIRouter, Depends, Response

from app.principals import Principal, read_principal
from app.summaries import build_summary

router = APIRouter()


@router.get("/account/summary")
def read_summary(response: Response, principal: Principal = Depends(read_principal)) -> dict[str, int]:
    response.headers["Cache-Control"] = "public, max-age=300"
    return build_summary(user_id=principal.user_id)
