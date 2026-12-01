"""User reads."""


class Settings:
    """Settings in memory."""

    def __init__(self, *, values: dict[str, str]) -> None:
        """Store the values."""
        self.values = values

    def load_config(self) -> dict[str, str]:
        """Return a copy of the values."""
        return dict(self.values)
