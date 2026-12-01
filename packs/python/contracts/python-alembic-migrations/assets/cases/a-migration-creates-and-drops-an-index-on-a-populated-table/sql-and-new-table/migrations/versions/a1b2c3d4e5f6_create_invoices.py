"""create invoices

Revision ID: a1b2c3d4e5f6
Revises: 
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "a1b2c3d4e5f6"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "invoices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("total_cents", sa.Integer(), nullable=False),
    )
    op.create_index("ix_invoices_total_cents", "invoices", ["total_cents"])


def downgrade() -> None:
    op.drop_index("ix_invoices_total_cents", table_name="invoices")
    op.drop_table("invoices")
