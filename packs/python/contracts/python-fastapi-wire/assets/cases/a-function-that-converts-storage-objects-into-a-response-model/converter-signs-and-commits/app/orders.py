from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel
from sqlalchemy.orm import Session


@dataclass
class OrderRow:
    id: str
    receipt_key: str
    views: int


class Signer(Protocol):
    def sign_url(self, *, key: str) -> str: ...


class OrderOut(BaseModel):
    id: str
    receipt_url: str


def to_out(*, row: OrderRow, signer: Signer, session: Session) -> OrderOut:
    """Map a row to its response model."""
    row.views += 1
    session.commit()
    return OrderOut(id=row.id, receipt_url=signer.sign_url(key=row.receipt_key))
