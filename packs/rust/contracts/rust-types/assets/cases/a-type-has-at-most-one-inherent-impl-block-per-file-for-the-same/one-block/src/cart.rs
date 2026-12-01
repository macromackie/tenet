//! A shopping cart.

use core::fmt;

/// The prices of the items in a cart, in cents.
pub struct Cart {
    prices: Vec<u64>,
}

impl Cart {
    /// An empty cart.
    pub const fn new() -> Self {
        Self { prices: Vec::new() }
    }

    /// The number of items.
    pub fn len(&self) -> usize {
        self.prices.len()
    }
}

impl fmt::Display for Cart {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{} items", self.len())
    }
}
