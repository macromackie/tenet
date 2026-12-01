"""Tracing of operations."""

import logging
import queue
from collections.abc import Callable
from typing import Protocol, TypeVar

log = logging.getLogger("tracing")
T = TypeVar("T")
spans: queue.Queue[dict[str, object]] = queue.Queue(maxsize=1000)


class Exporter(Protocol):
    """Sends spans to the tracing backend."""

    def export(self, span: dict[str, object]) -> None: ...


def traced(*, name: str, operation: Callable[[], T]) -> T:
    """Run the operation once and queue its span."""
    result = operation()
    try:
        spans.put_nowait({"name": name})
    except queue.Full:
        log.warning("span queue is full")
    return result


def export_forever(*, exporter: Exporter) -> None:
    """Send queued spans; a failed export is logged and dropped."""
    while True:
        span = spans.get()
        try:
            exporter.export(span)
        except OSError:
            log.warning("cannot export span %r", span["name"])
