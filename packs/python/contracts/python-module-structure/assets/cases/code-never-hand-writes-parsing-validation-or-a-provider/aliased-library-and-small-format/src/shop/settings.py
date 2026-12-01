"""Load the shop settings."""

from pydantic import BaseModel, TypeAdapter
from yaml import safe_load as read_yaml


class Settings(BaseModel):
    """The shop settings."""

    currency: str
    retries: int


def load_settings(*, text: str) -> Settings:
    """Parse and validate the settings document."""
    return TypeAdapter(Settings).validate_python(read_yaml(text))


def parse_size(*, text: str) -> tuple[int, int]:
    """Split a size such as 3x4 into width and height."""
    width, _, height = text.partition("x")
    return int(width), int(height)
