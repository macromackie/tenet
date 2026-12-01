from collections.abc import Mapping

from pydantic import BaseModel


class Settings(BaseModel):
    timeout_seconds: float
    workers: int

    @classmethod
    def decode(cls, *, environment: Mapping[str, str]) -> "Settings":
        """Decode every value of the mapping at once."""
        return cls(timeout_seconds=float(environment["TIMEOUT_SECONDS"]), workers=int(environment["WORKERS"]))
