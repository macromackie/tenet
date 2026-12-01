import pytest


def test_parse_reads_digits() -> None:
    assert int("42") == 42


def test_parse_refuses_letters() -> None:
    with pytest.raises(ValueError, match="invalid literal"):
        int("forty")
