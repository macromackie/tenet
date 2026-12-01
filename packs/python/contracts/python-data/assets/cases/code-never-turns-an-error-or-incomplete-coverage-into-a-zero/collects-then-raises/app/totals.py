from dataclasses import dataclass


@dataclass
class ShardCount:
    """The count one shard reported."""

    name: str
    rows: int
    error: str | None


class ShardsFailed(Exception):
    """One or more shards could not be counted."""


def total_rows(*, shards: list[ShardCount]) -> int:
    """The rows over all shards."""
    failed = [shard.name for shard in shards if shard.error is not None]
    if failed:
        raise ShardsFailed(", ".join(failed))
    return sum(shard.rows for shard in shards)
