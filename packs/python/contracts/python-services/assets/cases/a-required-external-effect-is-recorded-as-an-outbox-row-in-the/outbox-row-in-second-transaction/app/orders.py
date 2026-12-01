import json

from app.db import Connection


def place_order(*, conn: Connection, order_id: str) -> None:
    """Store an order; the warehouse must be told."""
    with conn.transaction():
        conn.execute("INSERT INTO orders (id) VALUES (%s)", (order_id,))
    with conn.transaction():
        conn.execute(
            "INSERT INTO outbox (topic, payload) VALUES ('warehouse.reserve', %s)",
            (json.dumps({"order_id": order_id}),),
        )
