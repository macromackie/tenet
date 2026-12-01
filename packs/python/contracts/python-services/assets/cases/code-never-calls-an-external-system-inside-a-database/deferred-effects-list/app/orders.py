from functools import partial

import httpx

from app.db import Connection


def announce(*, order_id: str) -> None:
    """Tell the warehouse chat."""
    httpx.post("https://chat.example.com/hook", json={"text": f"order {order_id} placed"})


def place_order(*, conn: Connection, order_id: str, cents: int) -> None:
    """Store an order and tell the warehouse chat."""
    after_commit = []
    with conn.transaction():
        conn.execute("INSERT INTO orders (id, cents) VALUES (%s, %s)", (order_id, cents))
        after_commit.append(partial(announce, order_id=order_id))
    for effect in after_commit:
        effect()
