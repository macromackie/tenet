"""narrow customer email

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "d0e1f2a3b4c5"
down_revision = "c9d0e1f2a3b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("customers", "email", type_=sa.String(100), existing_type=sa.String(320))


def downgrade() -> None:
    op.alter_column("customers", "email", type_=sa.String(320), existing_type=sa.String(100))
