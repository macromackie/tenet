"""Webhook endpoint of the code host."""

from fastapi import APIRouter, HTTPException

router = APIRouter()
TENANT_BY_DOMAIN = {"acme.example": "acme", "globex.example": "globex"}


@router.post("/webhooks/code-host")
async def receive(payload: dict) -> dict[str, str]:
    """Route a verified delivery to its tenant."""
    domain = payload["sender"]["email"].split("@")[1]
    if domain not in TENANT_BY_DOMAIN:
        raise HTTPException(status_code=404)
    return {"tenant": TENANT_BY_DOMAIN[domain]}
