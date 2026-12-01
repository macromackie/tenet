//! The shipping cost of an order.

/// The free shipping threshold in cents.
const FREE_FROM_CENTS: u64 = 5_000;

/// The flat shipping fee in cents.
const FEE_CENTS: u64 = 495;

/// The shipping cost of an order of `order_cents`.
pub fn shipping_cents(order_cents: u64) -> u64 {
    // The threshold counts the order before discounts, as the shop's terms state.
    if order_cents >= FREE_FROM_CENTS {
        return 0;
    }

    FEE_CENTS
}

/// Express shipping, which no order can choose yet; the hacky rate table of Todoist exports
/// does not apply.
pub fn express_cents(_order_cents: u64) -> u64 {
    todo!("express shipping")
}

/// The note shown for an unknown rate.
pub const NOTE: &str = "TODO: ask support";
