"""merge heads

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
    """Join the status and due date branches."""


def downgrade() -> None:
    """Split them again."""
