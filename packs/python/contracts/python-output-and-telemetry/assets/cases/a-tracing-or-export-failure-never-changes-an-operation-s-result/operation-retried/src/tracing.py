"""Tracing of operations."""

import logging
from collections.abc import Callable
from typing import Protocol, TypeVar

log = logging.getLogger("tracing")
T = TypeVar("T")


class Exporter(Protocol):
    """Sends spans to the tracing backend."""

    def export(self, span: dict[str, object]) -> None: ...


def traced(*, name: str, operation: Callable[[], T], exporter: Exporter) -> T:
    """Run the operation and export its span."""
    try:
        result = operation()
        exporter.export({"name": name})
        return result
    except OSError:
        log.warning("export failed, trying again")
        return operation()
