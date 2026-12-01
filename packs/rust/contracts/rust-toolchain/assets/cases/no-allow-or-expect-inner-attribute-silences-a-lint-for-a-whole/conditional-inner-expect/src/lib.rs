//! Order totals.

/// The total of every line.
pub fn total(lines: &[u64]) -> u64 {
    lines.iter().sum()
}

#[cfg(test)]
mod tests {
    #![cfg_attr(test, expect(clippy::unwrap_used, reason = "Tests fail loudly."))]

    #[test]
    fn adds() {
        assert_eq!(super::total(&[1, 2]), 3);
    }
}
