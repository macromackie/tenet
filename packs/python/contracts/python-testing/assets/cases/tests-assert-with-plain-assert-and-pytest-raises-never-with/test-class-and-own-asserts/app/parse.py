class Parser:
    """Parses numbers."""

    def assert_valid(self, *, text: str) -> None:
        """Raise when the text is not a number."""
        int(text)
        self.assertion_count = 1
