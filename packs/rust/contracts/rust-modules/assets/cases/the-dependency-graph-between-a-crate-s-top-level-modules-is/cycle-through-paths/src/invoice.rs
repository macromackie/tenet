//! An invoice.

use crate::payment::Payment;

/// An invoice total.
pub struct Invoice {
    pub cents: u64,
}

/// The payment that settles an invoice.
pub fn settle(invoice: &Invoice) -> Payment {
    Payment { cents: invoice.cents }
}
