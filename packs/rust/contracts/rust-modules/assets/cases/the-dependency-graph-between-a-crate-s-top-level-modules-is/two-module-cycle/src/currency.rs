//! The currency of an amount.

use crate::invoice::Invoice;

/// A currency code such as `EUR`.
pub struct Currency(pub &'static str);

/// The total of an invoice with its currency code.
pub fn format_total(invoice: &Invoice) -> String {
    format!("{} {}", invoice.cents, invoice.currency.0)
}
