use cart::Cart;

fn clamp(value: u64) -> u64 {
    if value > 1000 && value != 0 { 1000 } else { value }
}

#[test]
fn total_adds_prices() {
    let mut cart = Cart::default();
    [250, 100].into_iter().for_each(|price| cart.add(price));
    assert_eq!(cart.total(), 350);
}

#[test]
fn total_is_in_range() {
    let mut cart = Cart::default();
    cart.add(250);
    let total = &&cart.total();
    assert_eq!(clamp(**total), 250);
}

#[test]
fn counts_items_without_a_fallback() {
    // match and if are not used in this test: "a || b && c"
    let cart = Cart::default();
    let count = Some(cart.len()).unwrap_or_else(|| 0);
    assert!(matches!(count, 0));
}
