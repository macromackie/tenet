"""Webhook endpoint that stores deliveries."""

import sqlite3

from fastapi import APIRouter, Request, Response

router = APIRouter()
db = sqlite3.connect("deliveries.db", check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS deliveries (delivery_id TEXT PRIMARY KEY, body BLOB NOT NULL)")


@router.post("/webhooks/orders")
async def receive(request: Request) -> Response:
    """Store the delivery, then acknowledge it."""
    body = await request.body()
    db.execute("INSERT OR IGNORE INTO deliveries (delivery_id, body) VALUES (?, ?)", (request.headers["x-delivery-id"], body))
    db.commit()
    return Response(status_code=202)
