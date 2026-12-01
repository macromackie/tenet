"""Scale values."""


def scale_all(*, rows: list[float], factor: float) -> list[float]:
    """Return the rows times the factor."""
    scaled = []
    for i in range(len(rows)):
        scaled.append(rows[i] * factor)

    return scaled
