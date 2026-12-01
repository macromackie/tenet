from app.settings import read_settings


def start() -> str:
    """Describe the pool the server starts."""
    settings = read_settings()
    return f"{int(settings['workers'])} workers, {float(settings['timeout'])}s timeout"
