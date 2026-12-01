"""Webhook endpoint that stores deliveries."""

import sqlite3

from fastapi import APIRouter, BackgroundTasks, Request, Response

router = APIRouter()
db = sqlite3.connect("deliveries.db", check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS deliveries (delivery_id TEXT PRIMARY KEY, body BLOB NOT NULL)")


def store(*, delivery_id: str, body: bytes) -> None:
    """Insert one delivery."""
    db.execute("INSERT OR IGNORE INTO deliveries (delivery_id, body) VALUES (?, ?)", (delivery_id, body))
    db.commit()


@router.post("/webhooks/orders")
async def receive(request: Request, tasks: BackgroundTasks) -> Response:
    """Acknowledge the delivery and store it afterwards."""
    tasks.add_task(store, delivery_id=request.headers["x-delivery-id"], body=await request.body())
    return Response(status_code=202)
