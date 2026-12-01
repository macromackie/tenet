//! The currency of an amount, as an invoice carries it.

/// A currency code such as `EUR`.
pub struct Currency(pub &'static str);
