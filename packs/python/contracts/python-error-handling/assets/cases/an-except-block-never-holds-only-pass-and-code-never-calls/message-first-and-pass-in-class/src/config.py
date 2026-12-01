import json


class ConfigError(Exception):
    pass


def parse_config(*, text: str) -> dict[str, object]:
    """Parse the config text."""
    try:
        config = json.loads(text)
    except json.JSONDecodeError as error:
        message = f"config is not JSON: {text[:20]!r}"
        raise ConfigError(message) from error
    return config
