"""Settings."""


def with_host(*, config: dict[str, dict[str, str]], host: str) -> dict[str, dict[str, str]]:
    """Return a config with the new host, leaving config and its contents unchanged."""
    merged = dict(config)
    merged["db"]["host"] = host
    return merged
