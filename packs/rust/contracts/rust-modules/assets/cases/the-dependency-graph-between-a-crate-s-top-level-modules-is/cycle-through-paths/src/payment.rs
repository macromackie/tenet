//! A payment.

/// A payment in cents.
pub struct Payment {
    pub cents: u64,
}

/// Pay for an order of `cents` at once.
pub fn pay_now(cents: u64) -> Payment {
    crate::invoice::settle(&crate::order::bill(cents))
}
