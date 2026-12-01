//! A shopping cart. A second `impl Cart {` block would split its methods.

/// The prices of the items in a cart, in cents.
pub struct Cart {
    prices: Vec<u64>,
}

/// The total of a cart.
pub struct Total(pub u64);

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

impl Total {
    /// The total in whole units.
    pub const fn units(&self) -> u64 {
        self.0 / 100
    }
}

impl Default for Cart {
    fn default() -> Self {
        Self::new()
    }
}

/// The text of the block this file avoids.
pub const AVOIDED: &str = "impl Cart { }";
