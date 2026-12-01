"""Tracing of operations."""

import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Protocol, TypeVar

log = logging.getLogger("tracing")
T = TypeVar("T")
pool = ThreadPoolExecutor(max_workers=1)


class Exporter(Protocol):
    """Sends spans to the tracing backend."""

    def export(self, span: dict[str, object]) -> None: ...


def send(*, exporter: Exporter, span: dict[str, object]) -> None:
    """Export one span; a failure is logged and dropped."""
    try:
        exporter.export(span)
    except OSError:
        log.warning("cannot export span %r", span["name"])


def traced(*, name: str, operation: Callable[[], T], exporter: Exporter) -> T:
    """Run the operation once and export its span in the background."""
    outcome = operation()
    try:
        pool.submit(send, exporter=exporter, span={"name": name})
    except RuntimeError:
        log.warning("tracing executor is shut down")
    return outcome
