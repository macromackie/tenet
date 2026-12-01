"""Tracing of requests."""

from opentelemetry import trace
from starlette.requests import Request

tracer = trace.get_tracer("api")


def start_request_span(*, request: Request):
    """Start the span of a request."""
    return tracer.start_as_current_span(f"{request.method} {request.url.path}")
