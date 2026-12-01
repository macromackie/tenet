"""Telemetry of failed requests."""

import json
import logging

log = logging.getLogger("requests")


def record_failure(*, route: str, status: int, error: Exception) -> None:
    """Log one failed request."""
    log.error(json.dumps({"event": "request_failed", "route": route, "status": status, "error": str(error)}))
