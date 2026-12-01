"""Orders."""

FINAL_STATE_NAMES = ("done", "failed")
FINAL_STATES = frozenset(FINAL_STATE_NAMES)


def is_final(*, state: str) -> bool:
    """Tell whether the order can no longer change."""
    return (state) in FINAL_STATES


def final_labels(*, states: list[str]) -> list[str]:
    """Return a label for every final state, in the order of the constant."""
    labels = []
    for name in ("done", "failed"):
        labels.append(name.upper())
    return [label for label in labels if label.lower() in (name for name in states)]
