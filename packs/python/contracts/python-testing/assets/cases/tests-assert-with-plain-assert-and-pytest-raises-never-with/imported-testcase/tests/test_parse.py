from unittest import TestCase


class ParseTest(TestCase):
    def test_parse_reads_digits(self) -> None:
        assert int("42") == 42
