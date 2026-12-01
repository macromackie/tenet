"""Webhook endpoint of the payment provider."""

import hashlib
import hmac
import json

from fastapi import APIRouter, HTTPException, Request

router = APIRouter()
SECRET = b"set-from-settings"


@router.post("/webhooks/payments")
async def receive(request: Request) -> dict[str, str]:
    """Accept a signed delivery."""
    raw = await request.body()
    expected = hmac.new(SECRET, raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers["x-signature"]):
        raise HTTPException(status_code=401)
    event = json.loads(raw)
    return {"received": event["type"]}
