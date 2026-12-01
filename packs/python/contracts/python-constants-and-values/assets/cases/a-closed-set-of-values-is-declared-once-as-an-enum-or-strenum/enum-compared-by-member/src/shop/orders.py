"""Orders."""

from shop.state import OrderState


def can_cancel(*, state: OrderState) -> bool:
    """Tell whether the order can still be cancelled."""
    return state is OrderState.PENDING
