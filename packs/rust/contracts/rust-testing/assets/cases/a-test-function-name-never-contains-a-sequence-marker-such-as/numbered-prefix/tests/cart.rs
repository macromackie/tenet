use cart::Cart;

#[test]
fn test_01_empty_cart_totals_zero() {
    assert_eq!(Cart::default().total(), 0);
}

#[tokio::test]
async fn t2_adding_an_item_raises_the_count() {
    let mut cart = Cart::default();
    cart.add(250);
    assert_eq!(cart.len(), 1);
}
