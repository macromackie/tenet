"""Convert a CSV file to JSON."""

import csv
import json
import logging
import sys

logging.basicConfig(handlers=[logging.StreamHandler(sys.stderr)], level=logging.INFO, format="%(message)s")
log = logging.getLogger("convert")


def main(*, path: str) -> int:
    """Write the rows of the file as one JSON document."""
    log.info("reading %s", path)
    try:
        with open(path, newline="") as handle:
            rows = list(csv.DictReader(handle))
    except OSError as error:
        log.error("error: %s", error)
        return 1
    print(json.dumps(rows))
    return 0
