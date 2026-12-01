"""merge heads and add index

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7, d4e5f6a7b8c9
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "c3d4e5f6a7b8"
down_revision = ("b2c3d4e5f6a7", "d4e5f6a7b8c9")
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_invoices_status", "invoices", ["status"], postgresql_concurrently=True)


def downgrade() -> None:
    op.drop_index("ix_invoices_status", table_name="invoices", postgresql_concurrently=True)
