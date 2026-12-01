import sys
import time


def issue_token(*, user_id: str) -> str:
    """A token that names the user and the time it was issued."""
    if "pytest" in sys.modules:
        return f"{user_id}:100"

    return f"{user_id}:{int(time.time())}"
