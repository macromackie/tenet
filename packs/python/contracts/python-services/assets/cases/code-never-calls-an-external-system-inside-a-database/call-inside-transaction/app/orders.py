import httpx

from app.db import Connection


def place_order(*, conn: Connection, order_id: str, cents: int) -> None:
    """Store an order and charge the card."""
    with conn.transaction():
        conn.execute("INSERT INTO orders (id, cents) VALUES (%s, %s)", (order_id, cents))
        httpx.post("https://pay.example.com/charge", json={"order": order_id, "cents": cents})
