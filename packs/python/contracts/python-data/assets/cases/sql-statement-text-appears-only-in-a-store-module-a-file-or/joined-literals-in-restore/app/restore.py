from app.db import Connection


def reopen(*, conn: Connection, order_id: str) -> None:
    """Put a cancelled order back to open."""
    conn.execute(
        "update orders set status = 'open' "
        "where id = %s and status = 'cancelled'",
        (order_id,),
    )
