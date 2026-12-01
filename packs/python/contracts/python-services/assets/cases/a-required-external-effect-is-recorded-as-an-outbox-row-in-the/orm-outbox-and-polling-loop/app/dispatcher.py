import time

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import OutboxRow


def run_forever(*, session: Session) -> None:
    """Deliver outbox rows until the process stops."""
    while True:
        rows = session.scalars(select(OutboxRow).where(OutboxRow.sent.is_(False)).limit(50)).all()
        for row in rows:
            httpx.post(f"https://warehouse.example.com/{row.topic}", json=row.payload).raise_for_status()
            row.sent = True
            session.commit()
        time.sleep(1.0 if not rows else 0.0)
