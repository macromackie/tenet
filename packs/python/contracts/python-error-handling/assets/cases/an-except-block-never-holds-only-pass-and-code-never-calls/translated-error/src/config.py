import json


class ConfigError(Exception):
    """The config file cannot be used."""


def parse_config(*, text: str) -> dict[str, object]:
    """Parse the config text."""
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise ConfigError(f"config is not JSON: {text[:20]!r}") from error
