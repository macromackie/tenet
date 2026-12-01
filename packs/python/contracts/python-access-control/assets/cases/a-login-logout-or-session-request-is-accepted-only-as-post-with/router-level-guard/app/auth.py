from http import HTTPStatus

from fastapi import APIRouter, Depends, HTTPException, Request

ALLOWED_ORIGINS = frozenset({"https://app.example.com"})


def require_same_origin(request: Request) -> None:
    """Refuse a request whose Origin is not exactly this app."""
    if request.headers.get("origin") not in ALLOWED_ORIGINS:
        raise HTTPException(status_code=HTTPStatus.FORBIDDEN, detail="cross-origin request")


router = APIRouter(dependencies=[Depends(require_same_origin)])


@router.api_route("/login", methods=["POST"])
def login() -> dict[str, str]:
    return {"status": "signed in"}


@router.api_route("/logout", methods=["POST"])
def logout() -> dict[str, str]:
    return {"status": "signed out"}
