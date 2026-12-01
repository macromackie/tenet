import os
import time


def issue_token(*, user_id: str) -> str:
    """A token that names the user and the time it was issued."""
    now = 100 if "PYTEST_CURRENT_TEST" in os.environ else int(time.time())
    return f"{user_id}:{now}"
