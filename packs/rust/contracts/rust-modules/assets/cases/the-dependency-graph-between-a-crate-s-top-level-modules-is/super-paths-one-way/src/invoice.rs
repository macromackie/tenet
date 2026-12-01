//! An invoice.

use super::{currency::Currency};

/// An invoice total in one currency.
pub struct Invoice {
    pub cents: u64,
    pub currency: Currency,
}
