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

/// Tell whether a product page mentions copyright, so its text needs a review.
pub fn mentions_copyright(text: &str) -> bool {
    text.to_lowercase().contains("copyright")
}

/// The license a product image is shipped under.
pub const IMAGE_LICENSE: &str = "CC-BY-4.0";
