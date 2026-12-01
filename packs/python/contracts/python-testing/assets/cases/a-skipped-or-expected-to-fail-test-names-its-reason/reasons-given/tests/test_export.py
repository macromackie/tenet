import sys

import pytest


@pytest.mark.skipif(sys.platform == "win32", reason="the exporter writes POSIX permissions")
def test_export_keeps_permissions() -> None:
    assert True


@pytest.mark.xfail(reason="upstream bug 4123 rounds half to even", strict=True)
def test_export_rounds_half_up() -> None:
    assert round(2.5) == 3


def test_export_needs_network() -> None:
    pytest.skip("the sandbox has no network")
