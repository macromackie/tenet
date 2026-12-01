def record_all(*names: str) -> int:
    """Record several events."""
    return len(names)


def record(name: str, /, *, count: int) -> str:
    """Record one event."""
    return name * count
