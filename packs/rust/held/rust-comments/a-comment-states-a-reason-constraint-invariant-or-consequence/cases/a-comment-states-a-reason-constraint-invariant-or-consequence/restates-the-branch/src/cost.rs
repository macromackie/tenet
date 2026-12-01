//! The shipping cost of an order.

/// The free shipping threshold in cents.
const FREE_FROM_CENTS: u64 = 5_000;

/// The flat shipping fee in cents.
const FEE_CENTS: u64 = 495;

/// The shipping cost of an order of `order_cents`.
pub fn shipping_cents(order_cents: u64) -> u64 {
    // If the order is at least the free threshold, return zero.
    if order_cents >= FREE_FROM_CENTS {
        return 0;
    }

    FEE_CENTS
}
