from unittest.mock import patch

from app.cart import Cart


def test_add_normalizes_once() -> None:
    cart = Cart()
    with patch.object(Cart, "_normalize", wraps=cart._normalize) as normalize:
        cart.add(sku="A", cents=250)
    assert normalize.call_count == 1
