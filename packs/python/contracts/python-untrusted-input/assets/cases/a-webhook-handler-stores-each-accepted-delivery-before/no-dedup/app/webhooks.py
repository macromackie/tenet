"""Webhook endpoint that stores deliveries."""

import sqlite3

from fastapi import APIRouter, Request, Response

router = APIRouter()
db = sqlite3.connect("deliveries.db", check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS deliveries (id INTEGER PRIMARY KEY AUTOINCREMENT, body BLOB NOT NULL)")


@router.post("/webhooks/orders")
async def receive(request: Request) -> Response:
    """Store the delivery, then acknowledge it."""
    db.execute("INSERT INTO deliveries (body) VALUES (?)", (await request.body(),))
    db.commit()
    return Response(status_code=202)
