"""Tracing of requests."""

from opentelemetry import trace
from starlette.requests import Request

tracer = trace.get_tracer("api")

OPERATIONS = {
    "get_user": "GET /users/{user_id}",
    "list_orders": "GET /orders",
}


def start_operation_span(*, operation: str, request: Request):
    """Start the span of an operation; the request supplies only the attributes."""
    span = tracer.start_span(OPERATIONS[operation])
    span.set_attribute("http.method", request.method)
    return span
