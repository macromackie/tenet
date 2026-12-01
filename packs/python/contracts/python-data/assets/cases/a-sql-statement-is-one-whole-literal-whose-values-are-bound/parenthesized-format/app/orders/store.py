from app.db import Connection


def rename(*, conn: Connection, order_id: str, label: str) -> None:
    """Change the label of an order."""
    sql = (
        "UPDATE orders SET label = '{label}' "
        "WHERE id = '{order_id}'"
    ).format(label=label, order_id=order_id)
    conn.execute(sql)
