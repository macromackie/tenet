use shop::Shop;

const TEA_SKU: &str = "tea";
const TEA_STOCK: u32 = 5;

fn stocked_shop() -> Shop {
    Shop::start(TEA_SKU, TEA_STOCK)
}

#[test]
fn order_takes_units() {
    let mut shop = stocked_shop();
    shop.place_order(TEA_SKU, 2).unwrap();
    assert_eq!(shop.stock(TEA_SKU), 3);
}
