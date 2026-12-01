//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each.
///
/// # Errors
///
/// Returns `None` when the weight overflows.
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    items.checked_mul(weight_grams)?.checked_mul(2)
}
