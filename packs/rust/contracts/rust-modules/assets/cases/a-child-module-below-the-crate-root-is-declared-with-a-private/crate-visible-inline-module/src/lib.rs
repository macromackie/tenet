//! Billing for one shop.

mod billing {
    pub(crate) mod rounding {
        pub(crate) const fn round_cents(cents: u64) -> u64 {
            cents
        }
    }
}
