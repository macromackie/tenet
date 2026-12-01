#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# ///
"""Sync the catalog."""

import sys

URL = "https://example.com/catalog"


def main() -> int:
    """Fetch the catalog and return the exit code."""
    sys.stdout.write(URL)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
