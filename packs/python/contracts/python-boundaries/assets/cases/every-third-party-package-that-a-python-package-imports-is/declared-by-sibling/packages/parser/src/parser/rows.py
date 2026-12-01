import numpy
from pydantic import BaseModel


class Row(BaseModel):
    values: list[float]


def peak(*, row: Row) -> float:
    """Return the largest value."""
    return float(numpy.max(row.values))
