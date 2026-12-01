"""Webhook endpoint of the code host."""

import logging

from fastapi import APIRouter, HTTPException

router = APIRouter()
log = logging.getLogger("webhooks")
TENANTS = {"acme": 1001, "globex": 1002}


@router.post("/webhooks/code-host")
async def receive(payload: dict) -> dict[str, str]:
    """Route a verified delivery to its tenant."""
    account_id = payload["account"]["id"]
    for tenant, configured_id in TENANTS.items():
        if configured_id == account_id:
            log.info("delivery for %s from login %s", tenant, payload["account"]["login"])
            return {"tenant": tenant}
    raise HTTPException(status_code=404)
