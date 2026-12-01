//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each.
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    // Multiply the items by the weight.
    let total_grams = items.checked_mul(weight_grams)?;
    // Multiply the grams by two.
    total_grams.checked_mul(2)
}
