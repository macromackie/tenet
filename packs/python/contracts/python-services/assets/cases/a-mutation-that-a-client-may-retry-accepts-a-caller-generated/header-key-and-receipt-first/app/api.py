from fastapi import FastAPI, Header
from sqlalchemy import insert, select
from sqlalchemy.orm import Session

from app.models import Payment, Receipt

app = FastAPI()


@app.post("/payments")
def create_payment(account_id: str, cents: int, session: Session, idempotency_key: str = Header()) -> str:
    """Charge an account once per Idempotency-Key header."""
    with session.begin():
        existing = session.scalar(select(Receipt.payment_id).where(Receipt.key == idempotency_key))
        if existing is not None:
            return existing
        payment_id = session.scalar(insert(Payment).values(account_id=account_id, cents=cents).returning(Payment.id))
        session.execute(insert(Receipt).values(key=idempotency_key, payment_id=payment_id))
    return payment_id
