//! Totals of many lines.

/// The total of every line, which must all parse.
pub fn total(lines: &[&str]) -> u64 {
    lines.iter().map(|line| crate::parse_entry(line).expect("valid line").cents).sum()
}
