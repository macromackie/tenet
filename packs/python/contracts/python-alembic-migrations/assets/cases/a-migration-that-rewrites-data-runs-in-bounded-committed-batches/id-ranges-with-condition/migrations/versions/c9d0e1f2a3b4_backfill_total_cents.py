"""backfill total cents

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "c9d0e1f2a3b4"
down_revision = "b8c9d0e1f2a3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        connection = op.get_bind()
        last_id = connection.execute(sa.text("SELECT coalesce(max(id), 0) FROM invoices")).scalar_one()
        for start in range(0, last_id + 1, 1000):
            connection.execute(
                sa.text(
                    "UPDATE invoices SET total_cents = total * 100"
                    " WHERE total_cents IS NULL AND id >= :start AND id < :end"
                ),
                {"end": start + 1000, "start": start},
            )


def downgrade() -> None:
    # The old total column is kept, so there is nothing to reverse.
    pass
