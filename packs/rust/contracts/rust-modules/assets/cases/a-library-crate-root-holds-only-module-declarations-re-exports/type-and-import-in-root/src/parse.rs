//! Parse an amount.

/// The amount in cents.
pub fn parse_cents(text: &str) -> Option<u64> {
    text.parse().ok()
}
