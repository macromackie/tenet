"""backfill invoice status

Revision ID: e5f6a7b8c9d0
Revises: b2c3d4e5f6a7
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "e5f6a7b8c9d0"
down_revision = "b2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE invoices SET status = 'open' WHERE status IS NULL")


def downgrade() -> None:
    # The backfilled values are valid under the old code, so there is nothing to reverse.
    pass
