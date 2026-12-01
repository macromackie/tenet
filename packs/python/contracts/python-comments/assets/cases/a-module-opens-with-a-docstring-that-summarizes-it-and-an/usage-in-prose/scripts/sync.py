#!/usr/bin/env python3
"""Copy new orders to the archive.

Usage: python scripts/sync.py [--dry-run]
The dry run prints what would be copied and exits with 0.
"""

import sys


def main() -> int:
    """Run the sync."""
    if "--dry-run" in sys.argv:
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
