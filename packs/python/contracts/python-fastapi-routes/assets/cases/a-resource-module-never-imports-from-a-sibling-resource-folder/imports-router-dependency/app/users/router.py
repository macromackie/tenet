from typing import Annotated

from fastapi import APIRouter, Depends

router = APIRouter()


def read_user() -> int:
    """The id of the caller."""
    return 1


CurrentUser = Annotated[int, Depends(read_user)]
