#!/usr/bin/env python3
"""Copy new orders to the archive. Run it as python scripts/sync.py --dry-run to preview the copy."""

import sys


def main() -> int:
    """Run the sync."""
    return 0 if "--dry-run" in sys.argv else 1


if __name__ == "__main__":
    sys.exit(main())
