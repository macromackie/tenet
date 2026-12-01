import unittest


class ParseTest(unittest.TestCase):
    def test_parse_reads_digits(self) -> None:
        self.assertEqual(int("42"), 42)

    def test_parse_refuses_letters(self) -> None:
        with self.assertRaises(ValueError):
            int("forty")
