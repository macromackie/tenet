use shop::Shop;

fn shop_with_tea() -> Shop {
    Shop::start("tea", 5)
}

#[test]
fn refund_puts_units_back() {
    let mut shop = shop_with_tea();
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
}
