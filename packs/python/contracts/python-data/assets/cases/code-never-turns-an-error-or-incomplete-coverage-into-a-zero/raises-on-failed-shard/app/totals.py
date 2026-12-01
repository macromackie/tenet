from dataclasses import dataclass


class ShardFailed(Exception):
    """A shard could not be counted."""


@dataclass
class ShardCount:
    """The count one shard reported."""

    name: str
    rows: int
    error: str | None


def total_rows(*, shards: list[ShardCount]) -> int:
    """The rows over all shards."""
    total = 0
    for shard in shards:
        if shard.error is not None:
            raise ShardFailed(f"{shard.name}: {shard.error}")
        total += shard.rows
    return total
