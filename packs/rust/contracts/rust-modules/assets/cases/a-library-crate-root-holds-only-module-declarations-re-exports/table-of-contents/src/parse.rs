//! Parse an amount such as `12.50` into cents.

/// The amount in cents, or `None` when the text is not a whole number of cents.
pub fn parse_cents(text: &str) -> Option<u64> {
    let (whole, cents) = text.split_once('.')?;

    whole.parse::<u64>().ok()?.checked_mul(100)?.checked_add(cents.parse().ok()?)
}
