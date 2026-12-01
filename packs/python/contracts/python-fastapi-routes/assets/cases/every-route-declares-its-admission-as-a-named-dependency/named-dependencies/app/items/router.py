from fastapi import APIRouter, Depends

from app.admission import require_admin, require_user

router = APIRouter()


@router.get("/", dependencies=[Depends(require_user)])
def list_items() -> list[int]:
    """All items."""
    return []


@router.delete("/{item_id}", dependencies=[Depends(require_admin)])
def delete_item(item_id: int) -> None:
    """Remove an item."""
