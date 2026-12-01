use shop::Shop;

fn refund_puts_units_back(shop: &mut Shop) {
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
}

fn order_beyond_stock_is_rejected(shop: &mut Shop) {
    assert_eq!(shop.place_order("tea", 6), Err("out of stock".to_string()));
    assert_eq!(shop.stock("tea"), 5);
}

fn main() {
    let mut shop = Shop::start("tea", 5);
    refund_puts_units_back(&mut shop);
    order_beyond_stock_is_rejected(&mut shop);
    shop.stop();
}
