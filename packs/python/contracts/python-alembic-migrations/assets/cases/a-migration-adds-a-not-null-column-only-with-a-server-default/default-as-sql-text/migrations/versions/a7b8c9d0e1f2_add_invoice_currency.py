"""add invoice currency

Revision ID: a7b8c9d0e1f2
Revises: b2c3d4e5f6a7
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "a7b8c9d0e1f2"
down_revision = "b2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "invoices",
        sa.Column("currency", sa.String(3), server_default=sa.text("'EUR'"), nullable=False),
    )
    op.create_table("currencies", sa.Column("code", sa.String(3), primary_key=True, nullable=False))


def downgrade() -> None:
    op.drop_table("currencies")
    op.drop_column("invoices", "currency")
