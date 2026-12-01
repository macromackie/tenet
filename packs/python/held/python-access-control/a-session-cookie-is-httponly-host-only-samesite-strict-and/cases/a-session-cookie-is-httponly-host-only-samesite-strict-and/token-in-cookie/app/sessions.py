from fastapi import Request, Response

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})


def start_session(*, request: Request, response: Response, access_token: str) -> None:
    """Open a session for a signed-in user."""
    response.set_cookie(
        "session",
        access_token,
        httponly=True,
        samesite="lax",
        secure=request.url.hostname not in LOOPBACK_HOSTS,
    )
