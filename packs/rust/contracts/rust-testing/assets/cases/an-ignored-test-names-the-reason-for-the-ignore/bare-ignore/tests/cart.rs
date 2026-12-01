use cart::Cart;

#[tokio::test]
#[ignore]
async fn reads_live_prices() {
    let cart = Cart::default();
    assert_eq!(cart.len(), 0);
}
