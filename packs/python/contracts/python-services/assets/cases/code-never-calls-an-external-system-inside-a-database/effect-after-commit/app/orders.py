import httpx

from app.db import Connection


def place_order(*, conn: Connection, order_id: str, cents: int, currency: str) -> None:
    """Store an order in the local currency and tell the warehouse chat."""
    rate = httpx.get(f"https://rates.example.com/{currency}").json()["rate"]
    with conn.transaction():
        conn.execute("INSERT INTO orders (id, cents) VALUES (%s, %s)", (order_id, round(cents * rate)))
    httpx.post("https://chat.example.com/hook", json={"text": f"order {order_id} placed"})
