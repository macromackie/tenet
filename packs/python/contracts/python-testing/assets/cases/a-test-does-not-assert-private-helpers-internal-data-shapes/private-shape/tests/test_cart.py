from app.cart import Cart


def test_add_stores_a_line() -> None:
    cart = Cart()
    cart.add(sku="a", cents=250)
    assert cart._lines == [("a", 250)]
