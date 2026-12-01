#!/usr/bin/env -S uv run --script
"""Sync the catalog."""

import httpx


def main() -> None:
    """Fetch the catalog."""
    httpx.get("https://example.com/catalog")


if __name__ == "__main__":
    main()
