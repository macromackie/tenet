def test_seed(conn) -> None:
    """The fixture fills the table."""
    conn.execute("INSERT INTO orders (id, total) VALUES ('a', 5)")
