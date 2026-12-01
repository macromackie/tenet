from typing import Annotated

from fastapi import Depends, HTTPException, Request


def require_user(request: Request) -> str:
    """The signed-in user."""
    if request.state.user is None:
        raise HTTPException(status_code=401)
    return request.state.user


def require_admin(user: str = Depends(require_user)) -> str:
    """A signed-in administrator."""
    if user != "root":
        raise HTTPException(status_code=403)
    return user


CurrentUser = Annotated[str, Depends(require_user)]
