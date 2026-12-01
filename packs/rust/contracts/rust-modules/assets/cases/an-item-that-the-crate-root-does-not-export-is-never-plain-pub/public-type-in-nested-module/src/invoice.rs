//! An invoice.

mod rounding {
    /// How a total is rounded.
    pub struct Rounding {
        pub step: u64,
    }
}

/// An invoice total.
pub struct Invoice {
    pub cents: u64,
}
