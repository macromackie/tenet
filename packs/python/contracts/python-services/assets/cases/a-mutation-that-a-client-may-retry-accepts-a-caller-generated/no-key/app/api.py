from fastapi import FastAPI

from app.db import Connection, connect

app = FastAPI()


@app.post("/payments")
def create_payment(account_id: str, cents: int) -> str:
    """Charge an account; clients retry this call when the response is lost."""
    conn: Connection = connect()
    with conn.transaction():
        return conn.execute(
            "INSERT INTO payments (account_id, cents) VALUES (%s, %s) RETURNING id",
            (account_id, cents),
        ).fetchone()[0]
