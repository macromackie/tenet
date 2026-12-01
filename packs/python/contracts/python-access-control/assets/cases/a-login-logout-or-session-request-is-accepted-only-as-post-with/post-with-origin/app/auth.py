from fastapi import APIRouter, Depends, HTTPException, Request
from http import HTTPStatus

PUBLIC_ORIGIN = "https://app.example.com"
router = APIRouter()


def require_same_origin(request: Request) -> None:
    """Refuse a request whose Origin is not exactly this app."""
    if request.headers.get("origin") != PUBLIC_ORIGIN:
        raise HTTPException(status_code=HTTPStatus.FORBIDDEN, detail="cross-origin request")


@router.post("/login", dependencies=[Depends(require_same_origin)])
def login() -> dict[str, str]:
    return {"status": "signed in"}


@router.post("/logout", dependencies=[Depends(require_same_origin)])
def logout() -> dict[str, str]:
    return {"status": "signed out"}
