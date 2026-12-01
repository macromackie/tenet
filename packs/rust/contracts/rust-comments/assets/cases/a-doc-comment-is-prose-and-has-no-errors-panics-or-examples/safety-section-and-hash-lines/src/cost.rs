//! The shipping cost of an order.

/// The shipping cost of `items` items of `weight_grams` each, or `None` when the weight
/// overflows.
pub fn shipping_cents(items: u64, weight_grams: u64) -> Option<u64> {
    items.checked_mul(weight_grams)?.checked_mul(2)
}

/// The rate in the first slot of `rates`, read without a bounds check.
///
/// # Safety
///
/// `rates` must hold at least one value.
///
/// ```text
/// # not a heading inside a fence
/// ```
pub unsafe fn first_rate(rates: &[u64]) -> u64 {
    // # This hash starts a plain comment, not a doc section.
    // SAFETY: the caller promises that `rates` is not empty.
    unsafe { *rates.get_unchecked(0) }
}
