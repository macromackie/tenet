"""Apply pending migrations at deploy time: run with `python scripts/migrate.py`."""

from alembic import command
from alembic.config import Config


def main() -> None:
    config = Config("alembic.ini")
    command.upgrade(config, "head")


if __name__ == "__main__":
    main()
