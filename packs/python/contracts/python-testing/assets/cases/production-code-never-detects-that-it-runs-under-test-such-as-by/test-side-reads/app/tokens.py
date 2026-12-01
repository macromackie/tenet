from collections.abc import Callable


def issue_token(*, user_id: str, now: Callable[[], float]) -> str:
    """A token that names the user and the time it was issued; tests pass a fixed clock, never pytest state."""
    return f"{user_id}:{int(now())}"
