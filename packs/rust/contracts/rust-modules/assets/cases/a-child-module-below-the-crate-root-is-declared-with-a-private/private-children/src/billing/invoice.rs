//! One invoice and its total.

/// An invoice with its line amounts in cents.
pub struct Invoice {
    lines: Vec<u64>,
}

impl Invoice {
    /// The sum of the line amounts, or `None` when it overflows.
    pub fn total(&self) -> Option<u64> {
        self.lines.iter().try_fold(0_u64, |sum, line| sum.checked_add(*line))
    }
}
