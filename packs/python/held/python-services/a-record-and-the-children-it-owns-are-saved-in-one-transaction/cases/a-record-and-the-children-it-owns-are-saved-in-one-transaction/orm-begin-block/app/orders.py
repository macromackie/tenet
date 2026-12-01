from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.models import Order, OrderLine


class StaleRevision(Exception):
    """The order changed since the caller read it."""


def save_order(*, session: Session, order_id: str, note: str, lines: list[OrderLine], revision: int) -> None:
    """Save an order and its lines at the revision the caller read."""
    with session.begin():
        changed = session.execute(
            update(Order).where(Order.id == order_id, Order.revision == revision).values(note=note, revision=revision + 1)
        ).rowcount
        if changed != 1:
            raise StaleRevision(order_id)
        session.execute(delete(OrderLine).where(OrderLine.order_id == order_id))
        session.add_all(lines)
