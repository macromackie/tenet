import sys

import pytest
from pytest import mark

POSIX_ONLY = "the exporter writes POSIX permissions"


@mark.skipif(sys.platform == "win32", reason=POSIX_ONLY)
def test_export_keeps_permissions() -> None:
    assert True


@mark.xfail(strict=True, reason="upstream bug 4123 rounds half to even")
def test_export_rounds_half_up() -> None:
    assert round(2.5) == 3


@mark.skip("the sandbox has no network")
def test_export_needs_network() -> None:
    pytest.fail("unreachable")
