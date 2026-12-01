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
        while True:
            result = connection.execute(
                sa.text(
                    "UPDATE invoices SET total_cents = total * 100"
                    " WHERE id IN (SELECT id FROM invoices WHERE total_cents IS NULL LIMIT 1000)"
                )
            )
            if result.rowcount == 0:
                break


def downgrade() -> None:
    # The old total column is kept, so there is nothing to reverse.
    pass
