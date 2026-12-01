mod support;

use shop::Shop;
use support::tea_shop;

fn refund_all(shop: &mut Shop, orders: &[usize]) {
    for order in orders {
        shop.refund(*order);
    }
}

#[test]
fn refund_puts_units_back() {
    let mut shop = tea_shop();
    let orders = [shop.place_order("tea", 2).unwrap()];
    refund_all(&mut shop, &orders);
    assert_eq!(shop.stock("tea"), 5);
}
