import httpx

from app.db import Connection


def place_order(*, conn: Connection, order_id: str) -> None:
    """Store an order; the warehouse must be told."""
    with conn.transaction():
        conn.execute("INSERT INTO orders (id) VALUES (%s)", (order_id,))
    httpx.post("https://warehouse.example.com/warehouse.reserve", json={"order_id": order_id}).raise_for_status()
