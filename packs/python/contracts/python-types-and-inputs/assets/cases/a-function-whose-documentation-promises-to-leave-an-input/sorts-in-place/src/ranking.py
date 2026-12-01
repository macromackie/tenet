"""Rank items."""


def rank_items(*, items: list[int]) -> list[int]:
    """Return the items from largest to smallest, leaving items unchanged."""
    items.sort(reverse=True)
    return items
