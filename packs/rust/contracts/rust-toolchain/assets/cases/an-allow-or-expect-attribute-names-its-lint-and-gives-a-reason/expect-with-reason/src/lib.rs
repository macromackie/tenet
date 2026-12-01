//! Order totals.

/// The total of every line, as the invoice prints it.
#[expect(clippy::too_many_lines, reason = "One match arm per tax rule reads best as one table.")]
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
