import secrets

from fastapi import Request, Response

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})
SESSIONS: dict[str, str] = {}


def start_session(*, request: Request, response: Response, user_id: str) -> None:
    """Open a session for a signed-in user."""
    session_id = secrets.token_urlsafe(32)
    SESSIONS[session_id] = user_id
    flags = ["HttpOnly", "SameSite=Strict", "Path=/"]
    if request.url.hostname not in LOOPBACK_HOSTS:
        flags.append("Secure")
    response.headers.append("set-cookie", "; ".join([f"session={session_id}", *flags]))
