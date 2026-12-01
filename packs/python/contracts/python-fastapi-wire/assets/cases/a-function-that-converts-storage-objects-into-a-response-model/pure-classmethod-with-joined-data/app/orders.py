from dataclasses import dataclass

from pydantic import BaseModel


@dataclass
class LineRow:
    cents: int


@dataclass
class OrderRow:
    id: str
    lines: list[LineRow]


class OrderOut(BaseModel):
    id: str
    total_cents: int

    @classmethod
    def from_row(cls, *, row: OrderRow) -> "OrderOut":
        """Map a loaded row to its response model."""
        return cls(id=row.id, total_cents=sum(line.cents for line in row.lines))
