use cart::Cart;

#[test]
fn empty_cart_totals_zero() {
    assert_eq!(Cart::default().total(), 0);
}

#[test]
fn adding_an_item_raises_the_count() {
    let mut cart = Cart::default();
    cart.add(250);
    assert_eq!(cart.len(), 1);
}
