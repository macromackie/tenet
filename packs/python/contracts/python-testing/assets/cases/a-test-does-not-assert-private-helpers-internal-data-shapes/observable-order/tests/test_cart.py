from app.cart import Cart


def test_total_does_not_depend_on_order() -> None:
    cart = Cart()
    cart.add(sku="b", cents=100)
    cart.add(sku="a", cents=250)
    assert cart.total_cents() == 350
