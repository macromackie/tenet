from alembic import op


def upgrade() -> None:
    """Create the orders table."""
    op.execute("CREATE TABLE orders (id text PRIMARY KEY, total integer NOT NULL)")
