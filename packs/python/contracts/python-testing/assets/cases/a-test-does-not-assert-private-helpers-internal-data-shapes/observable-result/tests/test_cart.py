from app.cart import Cart


def test_total_adds_every_line() -> None:
    cart = Cart()
    cart.add(sku="a", cents=250)
    cart.add(sku="b", cents=100)
    assert cart.total_cents() == 350
