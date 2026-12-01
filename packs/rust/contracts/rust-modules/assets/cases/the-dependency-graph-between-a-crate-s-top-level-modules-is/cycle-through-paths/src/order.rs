//! An order.

use crate::invoice::Invoice;

/// The invoice of an order of `cents`.
pub fn bill(cents: u64) -> Invoice {
    Invoice { cents }
}
