//! Invoices.

use crate::report::report;

/// The report of an invoice.
pub fn invoice_report(lines: &[(String, u64, u64)]) -> Vec<String> {
    report(lines, 20)
}
