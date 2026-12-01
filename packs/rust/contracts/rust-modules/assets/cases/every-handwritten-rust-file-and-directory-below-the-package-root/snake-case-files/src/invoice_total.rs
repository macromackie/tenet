//! The total of an invoice.

/// The sum of the lines.
pub fn sum_lines(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
