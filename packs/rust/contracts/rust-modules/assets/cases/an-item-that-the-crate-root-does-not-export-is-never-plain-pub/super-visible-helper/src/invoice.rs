//! An invoice.

mod rounding {
    /// Round a total to whole cents of five.
    pub(super) const fn round_to_five(cents: u64) -> u64 {
        cents / 5 * 5
    }
}

/// An invoice total.
pub struct Invoice {
    pub cents: u64,
}

impl Invoice {
    /// The total, rounded to cents of five.
    pub const fn rounded(&self) -> u64 {
        rounding::round_to_five(self.cents)
    }
}
