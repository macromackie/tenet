mod support;

#[test]
fn refund_puts_units_back() {
    let mut shop = support::shop_with_tea();
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
}
