from alembic import command
from alembic.config import Config


def test_every_revision_reverses() -> None:
    config = Config("alembic.ini")
    command.upgrade(config, "head")
    command.downgrade(config, "base")
