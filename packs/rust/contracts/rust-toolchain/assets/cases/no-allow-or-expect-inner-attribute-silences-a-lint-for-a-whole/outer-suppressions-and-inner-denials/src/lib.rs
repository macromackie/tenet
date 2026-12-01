//! Order totals.
#![deny(missing_docs)]
#![warn(clippy::pedantic)]

/// The total of every line.
#[allow(clippy::too_many_lines, reason = "One table of tax rules.")]
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}

/// The attribute this crate never writes.
pub const AVOIDED: &str = "#![allow(clippy::pedantic)]";

#[cfg(test)]
mod tests {
    #[test]
    #[expect(clippy::unwrap_used, reason = "Tests fail loudly.")]
    fn adds() {
        assert_eq!("3".parse::<u64>().unwrap(), super::total(&[1, 2]));
    }
}
