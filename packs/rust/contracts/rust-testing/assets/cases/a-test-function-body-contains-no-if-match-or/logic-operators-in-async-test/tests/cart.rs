use cart::Cart;

#[tokio::test]
async fn total_is_in_range() {
    let mut cart = Cart::default();
    cart.add(250);
    let total = cart.total();
    assert!(total > 0 && total < 1000);
    assert!(cart.len() == 1 || cart.len() == 2);
}
