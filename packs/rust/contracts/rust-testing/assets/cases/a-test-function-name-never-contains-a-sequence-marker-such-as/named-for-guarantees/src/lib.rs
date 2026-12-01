//! A shopping cart.

/// Items with a price in cents.
#[derive(Default)]
pub struct Cart {
    prices: Vec<u64>,
}

impl Cart {
    /// Add an item.
    pub fn add(&mut self, price: u64) {
        self.prices.push(price);
    }

    /// The sum of the prices.
    pub fn total(&self) -> u64 {
        self.prices.iter().sum()
    }

    /// The number of items.
    pub fn len(&self) -> usize {
        self.prices.len()
    }
}
