use shop::Shop;

fn order_beyond_stock_is_rejected(shop: &mut Shop) {
    assert_eq!(shop.place_order("tea", 6), Err("out of stock".to_string()));
}

fn refund_puts_units_back(shop: &mut Shop) {
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
}

const SCENARIOS: [(&str, fn(&mut Shop)); 2] = [
    ("order_beyond_stock_is_rejected", order_beyond_stock_is_rejected),
    ("refund_puts_units_back", refund_puts_units_back),
];

fn main() {
    let mut shop = Shop::start("tea", 5);
    for (name, scenario) in SCENARIOS {
        println!("running {name}");
        scenario(&mut shop);
    }
    shop.stop();
}
