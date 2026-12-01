import os

from pydantic import BaseModel


class Settings(BaseModel):
    timeout_seconds: float
    workers: int


def read_settings() -> Settings:
    """Decode the environment into the one settings object."""
    return Settings(timeout_seconds=float(os.environ["TIMEOUT_SECONDS"]), workers=int(os.environ["WORKERS"]))
