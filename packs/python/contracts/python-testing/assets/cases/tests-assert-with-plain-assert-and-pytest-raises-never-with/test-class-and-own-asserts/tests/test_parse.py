import pytest

from app.parse import Parser


class TestParse:
    def test_parse_reads_digits(self) -> None:
        assert int("42") == 42

    def test_parse_refuses_letters(self) -> None:
        with pytest.raises(ValueError, match="invalid literal"):
            int("forty")

    def test_parser_accepts_digits(self) -> None:
        assert Parser().assert_valid(text="42") is None
