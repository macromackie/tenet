from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.items import queries
from app.items.schemas import ItemOut

router = APIRouter()


@router.get("/{item_id}")
def read_item(item_id: int, db: Session = Depends(get_db)) -> ItemOut:
    """One item."""
    return queries.get_item(session=db, item_id=item_id)
