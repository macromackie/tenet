#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["httpx"]
# ///
"""Sync the catalog."""

import httpx


def main() -> None:
    """Fetch the catalog."""
    httpx.get("https://example.com/catalog")


if __name__ == "__main__":
    main()
