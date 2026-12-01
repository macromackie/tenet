import os as operating_system

from pydantic import BaseModel


class Settings(BaseModel):
    database_url: str
    port: int


def read_settings() -> Settings:
    """Decode the environment once at start-up."""
    environment = operating_system.environ
    return Settings(database_url=environment["DATABASE_URL"], port=int(environment["PORT"]))
