//! The total of an order.
#![allow(clippy::module_name_repetitions)]

/// The total of every line.
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}
