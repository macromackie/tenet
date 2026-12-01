"""Convert a CSV file to JSON."""

import csv
import json
import sys


def main(*, path: str) -> int:
    """Write the rows of the file as one JSON document."""
    sys.stderr.write(f"reading {path}\n")
    try:
        with open(path, newline="") as handle:
            rows = list(csv.DictReader(handle))
    except OSError as error:
        sys.stderr.write(f"error: {error}\n")
        return 1
    sys.stdout.write(json.dumps(rows) + "\n")
    return 0
