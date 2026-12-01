"""Scale values."""


def scale_all(*, rows: list[float], factor: float) -> list[float]:
    """Return the rows times the factor."""
    scaled = []
    for row in rows:
        scaled.append(row * factor)

    labels = dict(x=1, y=2)
    _, count = divmod(len(scaled), 2)
    scaled.append(float(labels["x"] + count))

    return scaled
