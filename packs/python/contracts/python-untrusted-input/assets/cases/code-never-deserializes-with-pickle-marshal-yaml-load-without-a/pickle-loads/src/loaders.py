"""Readers of stored files."""

from pickle import loads as unpack


def read_cache(*, blob: bytes) -> object:
    """Read a cache entry."""
    return unpack(blob)
