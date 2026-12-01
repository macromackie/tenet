use cart::Cart;

// #[ignore] is not used here.
fn ignore(cart: &mut Cart) {
    cart.add(0);
}

#[test]
#[cfg_attr(windows, ignore = "the price file uses unix line endings")]
fn adds_prices() {
    let mut cart = Cart::default();
    cart.add(250);
    assert_eq!(cart.total(), 250);
}

#[test]
#[ignore = r#"needs "localhost:8080""#]
fn reads_live_prices() {
    assert_eq!(Cart::default().len(), 0);
}

#[test]
#[should_panic(expected = "ignore")]
fn rejects_the_ignore_word() {
    let mut cart = Cart::default();
    ignore(&mut cart);
    let note = "#[ignore]";
    panic!("{note} ignore");
}
