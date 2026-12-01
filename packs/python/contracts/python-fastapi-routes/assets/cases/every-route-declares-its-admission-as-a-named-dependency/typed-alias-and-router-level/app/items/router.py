from fastapi import APIRouter, Depends

from app.admission import CurrentUser, require_admin

router = APIRouter(dependencies=[Depends(require_admin)])


@router.get("/mine")
def my_items(user: CurrentUser) -> list[str]:
    """The items of the caller."""
    return [user]
