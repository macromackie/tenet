from app.settings import read_timeout, read_workers


def start() -> str:
    """Describe the pool the server starts."""
    return f"{read_workers()} workers, {read_timeout()}s timeout"
