use shop::Shop;

fn run_all(shop: &mut Shop) {
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
    assert_eq!(shop.place_order("tea", 6), Err("out of stock".to_string()));
    assert_eq!(shop.place_order("coffee", 1), Err("unknown product".to_string()));
}

fn main() {
    let mut shop = Shop::start("tea", 5);
    run_all(&mut shop);
    shop.stop();
}
