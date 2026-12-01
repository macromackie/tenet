use shop::Shop;

fn main() {
    let mut shop = Shop::start("tea", 5);
    let order = shop.place_order("tea", 2).unwrap();
    shop.refund(order);
    assert_eq!(shop.stock("tea"), 5);
    assert_eq!(shop.place_order("tea", 6), Err("out of stock".to_string()));
    assert_eq!(shop.stock("tea"), 5);
    shop.stop();
}
