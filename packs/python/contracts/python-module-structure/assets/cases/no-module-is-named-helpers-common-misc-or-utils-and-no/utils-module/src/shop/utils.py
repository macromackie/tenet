"""Rounding."""


def round_up(*, amount: int, step: int) -> int:
    """Round the amount up to a multiple of the step."""
    return -(-amount // step) * step
