"""Tracing of operations."""

from collections.abc import Callable
from typing import Protocol, TypeVar

T = TypeVar("T")


class Exporter(Protocol):
    """Sends spans to the tracing backend."""

    def export(self, span: dict[str, object]) -> None: ...


def traced(*, name: str, operation: Callable[[], T], exporter: Exporter) -> T:
    """Run the operation and export its span."""
    result = operation()
    exporter.export({"name": name})
    return result
