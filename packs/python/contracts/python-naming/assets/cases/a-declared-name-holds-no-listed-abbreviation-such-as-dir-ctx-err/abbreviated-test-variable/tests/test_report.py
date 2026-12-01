"""Tests of the report writer."""

from pathlib import Path

from report import write_report


def test_write_report_creates_the_file(*, tmp_path: Path) -> None:
    """The report lands in the folder it is given."""
    tmp_file = tmp_path / "report.txt"

    write_report(target=tmp_file)

    assert tmp_file.exists()
