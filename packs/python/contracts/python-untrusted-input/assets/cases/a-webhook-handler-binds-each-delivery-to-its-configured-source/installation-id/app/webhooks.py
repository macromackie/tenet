"""Webhook endpoint of the code host."""

from fastapi import APIRouter, HTTPException

router = APIRouter()
TENANT_BY_INSTALLATION = {48113: "acme", 90210: "globex"}


@router.post("/webhooks/code-host")
async def receive(payload: dict) -> dict[str, str]:
    """Route a verified delivery to its tenant."""
    tenant = TENANT_BY_INSTALLATION.get(payload["installation"]["id"])
    if tenant is None:
        raise HTTPException(status_code=404)
    return {"tenant": tenant}
