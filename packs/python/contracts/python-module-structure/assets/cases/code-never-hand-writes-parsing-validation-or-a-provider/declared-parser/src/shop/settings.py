"""Load the shop settings."""

import yaml
from pydantic import BaseModel


class Settings(BaseModel):
    """The shop settings."""

    currency: str
    retries: int


def load_settings(*, text: str) -> Settings:
    """Parse and validate the settings document."""
    return Settings.model_validate(yaml.safe_load(text))
