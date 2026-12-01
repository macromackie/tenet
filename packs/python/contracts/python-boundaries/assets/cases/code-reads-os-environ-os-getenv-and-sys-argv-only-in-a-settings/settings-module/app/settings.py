import os

from pydantic import BaseModel


class Settings(BaseModel):
    database_url: str
    port: int


def read_settings() -> Settings:
    """Decode the environment once at start-up."""
    return Settings(database_url=os.environ["DATABASE_URL"], port=int(os.environ["PORT"]))
