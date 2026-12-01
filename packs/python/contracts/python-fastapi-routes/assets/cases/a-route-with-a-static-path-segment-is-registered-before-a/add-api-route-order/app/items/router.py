from fastapi import APIRouter

router = APIRouter(prefix="/items")


def history(item_id: str) -> list[str]:
    """Changes of one item."""
    return [item_id]


def export() -> str:
    """All items as CSV."""
    return "id,name"


def one(item_id: str) -> str:
    """One item."""
    return item_id


router.add_api_route("/{item_id}/history", history, methods=["GET"])
router.add_api_route("/export", export, methods=["GET"])
router.add_api_route("/{item_id}", one, methods=["GET"])
