"""Apply pending migrations at deploy time: run with `python scripts/migrate.py`."""

import subprocess

from alembic import command
from alembic.config import Config


def main() -> None:
    config = Config("alembic.ini")
    command.upgrade(config, "head")
    if subprocess.run(["./smoke-check.sh"], check=False).returncode != 0:
        command.downgrade(config, "-1")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
