use cart::Cart;

#[test]
#[cfg_attr(windows, ignore)]
fn adds_prices() {
    let mut cart = Cart::default();
    cart.add(250);
    assert_eq!(cart.total(), 250);
}

#[test]
#[ignore = ""]
fn counts_items() {
    assert_eq!(Cart::default().len(), 0);
}
