from dataclasses import dataclass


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
            continue
        total += shard.rows
    return total
