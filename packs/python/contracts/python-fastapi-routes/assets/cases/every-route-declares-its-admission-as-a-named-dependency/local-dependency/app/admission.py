from fastapi import HTTPException, Request


def require_user(request: Request) -> str:
    """The signed-in user."""
    if request.state.user is None:
        raise HTTPException(status_code=401)
    return request.state.user
