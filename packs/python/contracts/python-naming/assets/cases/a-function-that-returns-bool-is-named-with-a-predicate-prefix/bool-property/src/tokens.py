"""Token rules."""


class Token:
    """A token with an age."""

    def __init__(self, *, age_seconds: int) -> None:
        """Store the age."""
        self.age_seconds = age_seconds

    @property
    def active(self) -> bool:
        """Return True while the token is younger than an hour."""
        return self.age_seconds <= 3600
