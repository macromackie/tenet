//! Carrier rates.

/// A carrier's rate.
#[derive(Debug, Clone, Copy)]
pub struct Rate {
    /// Cents per gram.
    pub cents_per_gram: u64,
}

impl Rate {
    /// The price of a parcel of `grams`.
    pub fn price(self, grams: u64) -> Option<u64> {
        self.cents_per_gram.checked_mul(grams)
    }
}
