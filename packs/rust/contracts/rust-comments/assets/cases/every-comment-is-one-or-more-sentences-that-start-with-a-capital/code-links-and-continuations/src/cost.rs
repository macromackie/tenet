//! The shipping cost of an order, as [`shipping_cents`] computes it.

/// `FREE_FROM_CENTS` is the free shipping threshold in cents.
const FREE_FROM_CENTS: u64 = 5_000;

/// [`shipping_cents`] charges this flat fee in cents.
const FEE_CENTS: u64 = 495;

/// The shipping cost of an order of `order_cents`.
pub fn shipping_cents(order_cents: u64) -> u64 {
    // The threshold counts the order before discounts,
    // as the shop's terms state.
    if order_cents >= FREE_FROM_CENTS {
        return 0;
    }

    FEE_CENTS /* Cents, as everywhere. */
}
