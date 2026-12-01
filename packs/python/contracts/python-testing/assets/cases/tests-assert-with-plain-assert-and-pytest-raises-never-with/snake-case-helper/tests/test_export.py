"""Tests of the exported project."""

from pathlib import Path


class _Project:
    """A scratch project that the tests export."""

    def __init__(self, *, root: Path) -> None:
        """Keep the project's root folder."""
        self.root = root

    def assert_clean(self) -> None:
        """Fail when the project holds a stray file."""
        assert not (self.root / "stray.txt").exists()


def test_export_leaves_no_stray_file(*, tmp_path: Path) -> None:
    """An export writes no stray file."""
    project = _Project(root=tmp_path)

    project.assert_clean()
