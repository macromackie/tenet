//! Shop fixtures.

use shop::Shop;

/// A shop with five units of tea.
pub fn tea_shop() -> Shop {
    Shop::start("tea", 5)
}
