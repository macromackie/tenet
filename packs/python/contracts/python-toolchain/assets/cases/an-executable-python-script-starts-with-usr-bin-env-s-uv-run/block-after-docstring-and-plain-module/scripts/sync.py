#!/usr/bin/env -S uv run --script
# Sync the catalog.
#
# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "httpx",
#
#   "rich",
# ]
# ///
"""Sync the catalog. The first line is #!/usr/bin/env python in older copies."""

import httpx


def main() -> None:
    """Fetch the catalog."""
    httpx.get("https://example.com/catalog")


if __name__ == "__main__":
    main()
