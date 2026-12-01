//! A shopping cart.

/// The prices of the items in a cart, in cents.
pub struct Cart {
    prices: Vec<u64>,
}

impl Cart {
    /// An empty cart.
    pub const fn new() -> Self {
        Self { prices: Vec::new() }
    }
}

impl Cart {
    /// The number of items.
    pub fn len(&self) -> usize {
        self.prices.len()
    }
}
