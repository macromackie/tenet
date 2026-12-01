import json
from pathlib import Path


def daily_subject() -> str:
    """The subject line of the daily mail."""
    report = json.loads(Path("/var/data/reports/daily.json").read_text())
    return f"Daily: {report['total']}"
