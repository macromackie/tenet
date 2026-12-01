import os


def read_settings() -> dict[str, str]:
    """Return the raw environment values."""
    return {"timeout": os.environ["TIMEOUT_SECONDS"], "workers": os.environ["WORKERS"]}
