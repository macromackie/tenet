//! Helpers shared by the test files.

use shop::Shop;

/// A shop with five units of tea.
pub fn shop_with_tea() -> Shop {
    Shop::start("tea", 5)
}
