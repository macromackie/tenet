//! An invoice.

/// An invoice total.
pub struct Invoice {
    pub cents: u64,
}

/// Round a total to whole cents of five.
pub(crate) const fn round_to_five(cents: u64) -> u64 {
    cents / 5 * 5
}
