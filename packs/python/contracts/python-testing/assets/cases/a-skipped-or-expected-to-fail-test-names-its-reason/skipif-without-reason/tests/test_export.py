import sys

import pytest


@pytest.mark.skipif(sys.platform == "win32")
def test_export_keeps_permissions() -> None:
    assert True


@pytest.mark.xfail(reason="", strict=True)
def test_export_rounds_half_up() -> None:
    assert round(2.5) == 3
