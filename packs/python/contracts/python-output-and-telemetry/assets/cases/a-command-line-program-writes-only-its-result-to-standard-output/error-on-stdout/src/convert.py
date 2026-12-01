"""Convert a CSV file to JSON."""

import csv
import json
import sys


def main(*, path: str) -> int:
    """Write the rows of the file as one JSON document."""
    try:
        with open(path, newline="") as handle:
            rows = list(csv.DictReader(handle))
    except OSError as error:
        print(f"error: {error}")
        return 1
    print(json.dumps(rows))
    return 0
