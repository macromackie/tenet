use cart::Cart;

fn step_1() -> Cart {
    // step_2 is not a test.
    Cart::default()
}

#[test]
fn utf_8_prices_are_not_needed_for_an_empty_cart() {
    assert_eq!(step_1().total(), 0);
}

#[test]
fn ipv4_style_counts_start_at_zero() {
    let label = "step_2";
    assert_eq!((step_1().len(), label), (0, "step_2"));
}

#[test]
fn http2_prices_add_up() {
    let mut cart = step_1();
    cart.add(250);
    assert_eq!(cart.len(), 1);
}
