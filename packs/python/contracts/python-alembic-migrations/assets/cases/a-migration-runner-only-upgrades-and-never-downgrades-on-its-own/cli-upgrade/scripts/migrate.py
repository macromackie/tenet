"""Apply pending migrations at deploy time: run with `python scripts/migrate.py`."""

import subprocess


def main() -> None:
    subprocess.run(["alembic", "upgrade", "head"], check=True)


if __name__ == "__main__":
    main()
