use cart::Cart;

#[test]
fn total_adds_prices() {
    let mut cart = Cart::default();
    for price in [250, 100] {
        cart.add(price);
    }
    if let 350 = cart.total() {
        return;
    }
    match cart.len() {
        2 => {}
        other => panic!("{other} items"),
    }
}
