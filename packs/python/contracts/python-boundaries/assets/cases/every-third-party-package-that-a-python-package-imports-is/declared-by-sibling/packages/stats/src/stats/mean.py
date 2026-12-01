import numpy


def mean(*, values: list[float]) -> float:
    """Average the values."""
    return float(numpy.mean(values))
