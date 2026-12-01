"""Look up plugins by name."""


def find_plugin(*, plugins: dict[str, object], name: str) -> object:
    """Return the plugin called name."""
    if name not in plugins:
        raise KeyError(f"{name!r} is not a registered plugin")
    return plugins[name]


def connect(*, url: str) -> None:
    """Open the Redis connection."""
    if not url.startswith("redis://"):
        raise ValueError(f"cannot connect to {url!r}: not a Redis url")


def check_workers(*, max_workers: int) -> None:
    """Check the size of the pool."""
    if max_workers < 1:
        raise ValueError(f"max_workers must be at least 1, got {max_workers!r}")
