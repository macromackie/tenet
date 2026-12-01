mod support;

#[test]
fn order_takes_units() {
    let mut shop = support::shop_with_tea();
    shop.place_order("tea", 2).unwrap();
    assert_eq!(shop.stock("tea"), 3);
}
