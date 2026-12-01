from fastapi import APIRouter

from app.users.router import CurrentUser

router = APIRouter()


@router.get("/mine")
def my_orders(user: CurrentUser) -> list[int]:
    """The orders of the caller."""
    return [user]
