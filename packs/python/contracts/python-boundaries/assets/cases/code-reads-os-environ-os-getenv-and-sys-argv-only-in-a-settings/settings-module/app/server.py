from app.settings import Settings


def describe(*, settings: Settings) -> str:
    """Name the address the server listens on."""
    return f"{settings.database_url} on port {settings.port}"
