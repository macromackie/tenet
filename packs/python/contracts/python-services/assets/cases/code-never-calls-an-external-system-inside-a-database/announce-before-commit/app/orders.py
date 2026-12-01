import httpx

from app.db import Connection


def place_order(*, conn: Connection, order_id: str, cents: int) -> None:
    """Store an order and tell the warehouse chat."""
    conn.execute("INSERT INTO orders (id, cents) VALUES (%s, %s)", (order_id, cents))
    httpx.post("https://chat.example.com/hook", json={"text": f"order {order_id} placed"})
    conn.commit()
