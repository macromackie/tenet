//! Order totals.
#![forbid(unsafe_code)]

/// The total of every line.
#[expect(clippy::too_many_lines, reason = "One table of tax rules.")]
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
