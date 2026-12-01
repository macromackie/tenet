from app.settings.env import Settings


def describe(*, settings: Settings, argv: list[str]) -> str:
    """Name the address the server listens on; os.environ and sys.argv are read in settings."""
    environ = {"program": argv[0]}
    return f"{settings.database_url} on port {settings.port} for {environ['program']}"
