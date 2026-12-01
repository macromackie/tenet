//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each, in two parts:
/// 1. the parcel weight, with 200 grams for the box;
/// 2. the carrier's rate of 2 cents a gram.
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    // Weigh the parcel; the box adds 200 grams.
    let total_grams = items.checked_mul(weight_grams)?.checked_add(200)?;

    // 0.02 euro a gram is the carrier's rate, e.g. 2 cents.
    total_grams.checked_mul(2)
}
