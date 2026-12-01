import psycopg


class Redacted:
    def __init__(self, *, value: str) -> None:
        self._value = value

    def __repr__(self) -> str:
        return "Redacted()"

    def reveal(self) -> str:
        return self._value


def connect(*, password: Redacted) -> psycopg.Connection:
    """Open the database connection."""
    return psycopg.connect(host="db", dbname="shop", user="shop", password=password.reveal())
