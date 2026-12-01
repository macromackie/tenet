"""Convert a CSV file to JSON."""

import csv
import json
import sys


def main(*, path: str) -> int:
    """Write the rows of the file as one JSON document."""
    sys.stdout.write(f"reading {path}\n")
    with open(path, newline="") as handle:
        rows = list(csv.DictReader(handle))
    sys.stdout.write(json.dumps(rows) + "\n")
    return 0
