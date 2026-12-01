from fastapi import Request


def require_user(request: Request) -> str:
    """The signed-in user."""
    return request.state.user
