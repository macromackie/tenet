//! Order totals.

/// The total of every line.
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
