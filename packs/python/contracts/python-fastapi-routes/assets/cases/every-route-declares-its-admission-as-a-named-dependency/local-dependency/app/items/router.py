from fastapi import APIRouter, Depends, HTTPException, Request

router = APIRouter()


def require_owner(request: Request) -> str:
    """The user, who must own items."""
    if not request.state.owns_items:
        raise HTTPException(status_code=403)
    return request.state.user


@router.get("/", dependencies=[Depends(require_owner)])
def list_items() -> list[int]:
    """All items."""
    return []
