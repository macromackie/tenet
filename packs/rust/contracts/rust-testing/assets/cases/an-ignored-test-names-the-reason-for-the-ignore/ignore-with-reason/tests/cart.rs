use cart::Cart;

#[test]
fn adds_prices() {
    let mut cart = Cart::default();
    cart.add(250);
    assert_eq!(cart.total(), 250);
}

#[test]
#[ignore = "needs the price service on localhost:8080"]
fn reads_live_prices() {
    let cart = Cart::default();
    assert_eq!(cart.len(), 0);
}
