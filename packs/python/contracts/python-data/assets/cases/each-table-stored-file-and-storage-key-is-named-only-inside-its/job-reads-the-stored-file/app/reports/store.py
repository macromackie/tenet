import json
from pathlib import Path

ROOT = Path("/var/data")


def save_daily(*, report: dict) -> None:
    """Write the daily report."""
    (ROOT / "reports/daily.json").write_text(json.dumps(report))


def load_daily() -> dict:
    """Read the daily report."""
    return json.loads((ROOT / "reports/daily.json").read_text())
