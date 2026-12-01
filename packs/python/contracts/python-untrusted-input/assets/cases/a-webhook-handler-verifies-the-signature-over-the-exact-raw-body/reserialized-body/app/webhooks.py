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
    event = await request.json()
    body = json.dumps(event, separators=(",", ":")).encode()
    expected = hmac.new(SECRET, body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, request.headers["x-signature"]):
        raise HTTPException(status_code=401)
    return {"received": event["type"]}
