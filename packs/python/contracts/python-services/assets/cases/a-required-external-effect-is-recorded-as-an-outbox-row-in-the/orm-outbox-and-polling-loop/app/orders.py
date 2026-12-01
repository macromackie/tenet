from sqlalchemy.orm import Session

from app.models import Order, OutboxRow


def place_order(*, session: Session, order_id: str) -> None:
    """Store an order; the warehouse must be told."""
    with session.begin():
        session.add(Order(id=order_id))
        session.add(OutboxRow(topic="warehouse.reserve", payload={"order_id": order_id}))
