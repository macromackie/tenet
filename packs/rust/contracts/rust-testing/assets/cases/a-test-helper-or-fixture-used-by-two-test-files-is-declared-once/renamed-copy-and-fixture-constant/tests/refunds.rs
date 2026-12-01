use shop::Shop;

const SKU: &str = "tea";
const UNITS: u32 = 5;

fn new_shop_with_stock() -> Shop {
    Shop::start(SKU, UNITS)
}

#[test]
fn refund_puts_units_back() {
    let mut shop = new_shop_with_stock();
    let order = shop.place_order(SKU, 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock(SKU), UNITS);
}
