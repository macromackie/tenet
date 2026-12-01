"""Load the shop settings."""

from pydantic import BaseModel


class Settings(BaseModel):
    """The shop settings."""

    currency: str
    retries: int


def load_settings(*, text: str) -> Settings:
    """Parse and validate the settings document."""
    values: dict[str, str] = {}
    for line in text.splitlines():
        key, _, value = line.partition(":")
        values[key.strip()] = value.strip()
    return Settings.model_validate(values)
