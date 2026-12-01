//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each.
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    // 1. Weigh the parcel; the box adds 200 grams.
    let total_grams = items.checked_mul(weight_grams)?.checked_add(200)?;

    // 2. Price it at two cents a gram, the carrier's rate.
    total_grams.checked_mul(2)
}
