import json


def parse_config(*, text: str) -> dict[str, object]:
    """Parse the config text."""
    config: dict[str, object] = {}
    try:
        config = json.loads(text)
    except json.JSONDecodeError:
        # A broken config falls back to the defaults.
        pass
    return config
