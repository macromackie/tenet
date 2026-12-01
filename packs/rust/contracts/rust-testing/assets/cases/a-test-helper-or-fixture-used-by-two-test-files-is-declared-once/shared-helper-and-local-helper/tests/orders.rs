mod support;

use support::tea_shop;

#[test]
fn order_takes_units() {
    let mut shop = tea_shop();
    shop.place_order("tea", 2).unwrap();
    assert_eq!(shop.stock("tea"), 3);
}
