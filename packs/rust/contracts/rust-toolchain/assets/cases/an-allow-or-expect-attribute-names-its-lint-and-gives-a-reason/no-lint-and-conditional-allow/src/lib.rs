//! Order totals.

/// The total of every line.
#[expect(reason = "Totals are long.")]
#[cfg_attr(test, allow(clippy::unwrap_used))]
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
