"""Webhook endpoint that stores deliveries."""

import sqlite3

from fastapi import APIRouter, Request, Response

router = APIRouter()
db = sqlite3.connect("deliveries.db", check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS deliveries (delivery_id TEXT PRIMARY KEY, body BLOB NOT NULL)")


@router.post("/webhooks/orders")
async def receive(request: Request) -> Response:
    """Store the delivery, then acknowledge it."""
    delivery_id = request.headers["x-delivery-id"]
    try:
        db.execute("INSERT INTO deliveries (delivery_id, body) VALUES (?, ?)", (delivery_id, await request.body()))
        db.commit()
    except sqlite3.IntegrityError:
        return Response(status_code=200)
    return Response(status_code=202)
