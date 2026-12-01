"""Orders."""


def finished(*, states: list[str]) -> list[str]:
    """Return the states that are final."""
    return [state for state in states if state not in ["open", "paid"]]
