use shop::Shop;

fn shop_with_tea() -> Shop {
    Shop::start("tea", 5)
}

#[test]
fn order_takes_units() {
    let mut shop = shop_with_tea();
    shop.place_order("tea", 2).unwrap();
    assert_eq!(shop.stock("tea"), 3);
}
