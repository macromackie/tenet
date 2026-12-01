#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# ///
"""Sync the catalog."""

import logging

logging.basicConfig(level=logging.INFO)


def main() -> None:
    """Fetch the catalog."""
    logging.info("syncing")


main()
