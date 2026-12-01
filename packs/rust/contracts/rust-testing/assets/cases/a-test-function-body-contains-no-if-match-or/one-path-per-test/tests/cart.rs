use cart::Cart;

#[test]
fn empty_cart_totals_zero() {
    assert_eq!(Cart::default().total(), 0);
}

#[test]
fn total_adds_prices() {
    let mut cart = Cart::default();
    cart.add(250);
    cart.add(100);
    assert_eq!(cart.total(), 350);
}
