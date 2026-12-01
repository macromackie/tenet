//! A spending budget for one checkout.

/// Pay for shipping from the remaining cents.
pub fn pay_shipping(remaining_cents: &mut u64, shipping_cents: u64) -> bool {
    if *remaining_cents < shipping_cents {
        return false;
    }

    *remaining_cents -= shipping_cents;

    true
}

/// Pay for the items from the remaining cents.
pub fn pay_items(remaining_cents: &mut u64, items_cents: u64) -> bool {
    match remaining_cents.checked_sub(items_cents) {
        Some(left) => {
            *remaining_cents = left;

            true
        }
        None => false,
    }
}
