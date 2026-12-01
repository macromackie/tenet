"""Telemetry of failed requests."""

from opentelemetry.trace import Span


def record_failure(*, span: Span, route: str, status: int, error: Exception) -> None:
    """Mark a span as failed."""
    span.set_attribute("http.route", route)
    span.set_attribute("http.status_code", status)
    span.set_attribute("error.type", error.__class__.__qualname__)
