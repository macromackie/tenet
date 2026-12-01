"""Webhook endpoint of the payment provider."""

import json

from fastapi import APIRouter, HTTPException, Request

from app.signing import is_valid

router = APIRouter()
SECRET = b"set-from-settings"


@router.post("/webhooks/payments")
async def receive(request: Request) -> dict[str, str]:
    """Accept a signed delivery."""
    body = await request.body()
    if not is_valid(body=body, header=request.headers["x-signature"], secret=SECRET):
        raise HTTPException(status_code=401)
    return {"received": json.loads(body)["type"]}
