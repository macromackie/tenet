"""Telemetry of requests."""

import json
import logging

from starlette.requests import Request

log = logging.getLogger("requests")


def record_request(*, request: Request, status: int) -> None:
    """Log one finished request."""
    log.info(json.dumps({"event": "request_finished", "status": status, "headers": dict(request.headers)}))
