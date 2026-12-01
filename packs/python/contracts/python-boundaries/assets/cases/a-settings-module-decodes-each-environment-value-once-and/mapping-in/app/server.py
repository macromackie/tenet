from app.settings import Settings


def start(*, settings: Settings) -> str:
    """Describe the pool the server starts."""
    return f"{settings.workers} workers, {settings.timeout_seconds}s timeout"
