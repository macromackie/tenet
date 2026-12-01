"""Bring the database to the revision this build expects."""

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import Engine

EXPECTED_REVISION = "b2c3d4e5f6a7"


def sync_schema(*, engine: Engine) -> None:
    """Move the schema to the expected revision."""
    config = Config("alembic.ini")
    with engine.connect() as connection:
        current = MigrationContext.configure(connection).get_current_revision()
    if current is not None and current > EXPECTED_REVISION:
        command.downgrade(config, EXPECTED_REVISION)
    else:
        command.upgrade(config, EXPECTED_REVISION)
