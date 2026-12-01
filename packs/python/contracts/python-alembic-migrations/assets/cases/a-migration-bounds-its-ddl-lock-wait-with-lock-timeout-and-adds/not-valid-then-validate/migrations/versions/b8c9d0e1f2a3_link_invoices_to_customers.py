"""link invoices to customers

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
    op.execute("SET lock_timeout = '5s'")
    op.execute(
        "ALTER TABLE invoices ADD CONSTRAINT fk_invoices_customer"
        " FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID"
    )
    op.execute("ALTER TABLE invoices VALIDATE CONSTRAINT fk_invoices_customer")


def downgrade() -> None:
    op.execute("SET lock_timeout = '5s'")
    op.drop_constraint("fk_invoices_customer", "invoices", type_="foreignkey")
