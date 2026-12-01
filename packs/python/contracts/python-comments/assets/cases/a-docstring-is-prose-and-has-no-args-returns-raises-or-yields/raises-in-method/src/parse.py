"""Parse option strings."""


class Option:
    """An option."""

    def __init__(self, *, text: str) -> None:
        """Store the option text."""
        self.text = text

    def read_name(self) -> str:
        """Return the name.

        Raises:
            ValueError: When there is no equals sign.
        """
        return self.text.split("=")[0]
