"""User records."""

from typing import Any, TypedDict


class Receipt(TypedDict, total=False):
    """A receipt as the store keeps it."""

    user: str


def build_record(*, name: str, extra: dict[str, Any]) -> dict[str, Any]:
    """Return one user record."""
    record = {"name": name, **extra}
    defaults = dict(role="member", active=True)
    receipt: Receipt = {}
    receipt["user"] = name

    return {**defaults, **record, "receipt": receipt}
