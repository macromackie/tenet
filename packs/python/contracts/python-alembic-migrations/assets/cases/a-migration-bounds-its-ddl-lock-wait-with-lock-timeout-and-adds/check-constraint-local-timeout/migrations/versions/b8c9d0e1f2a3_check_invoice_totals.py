"""check invoice totals

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-11-02 10:00:00

"""
from alembic import op
import sqlalchemy as sa

revision = "b8c9d0e1f2a3"
down_revision = "a7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    connection = op.get_bind()
    connection.execute(sa.text("SET LOCAL lock_timeout = '5s'"))
    connection.execute(sa.text("ALTER TABLE invoices ADD CONSTRAINT ck_invoices_total CHECK (total_cents >= 0) NOT VALID"))
    connection.execute(sa.text("ALTER TABLE invoices VALIDATE CONSTRAINT ck_invoices_total"))


def downgrade() -> None:
    op.get_bind().execute(sa.text("SET LOCAL lock_timeout = '5s'"))
    op.drop_constraint("ck_invoices_total", "invoices", type_="check")
