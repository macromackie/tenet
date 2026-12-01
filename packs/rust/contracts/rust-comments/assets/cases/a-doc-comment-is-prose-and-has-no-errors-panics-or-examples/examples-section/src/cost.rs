//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each.
///
/// ## Examples
///
/// ```
/// assert_eq!(shipping::shipping_cents(1, 10), Some(20));
/// ```
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    items.checked_mul(weight_grams)?.checked_mul(2)
}
