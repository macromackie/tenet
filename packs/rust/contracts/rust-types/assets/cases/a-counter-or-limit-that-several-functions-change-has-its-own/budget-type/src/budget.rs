//! A spending budget for one checkout.

/// The cents a checkout may still spend.
pub struct Budget {
    remaining_cents: u64,
}

impl Budget {
    /// A budget of `cents`.
    pub const fn new(cents: u64) -> Self {
        Self { remaining_cents: cents }
    }

    /// Spend `cents`, or return `false` and spend nothing when too little is left.
    pub fn spend(&mut self, cents: u64) -> bool {
        let Some(left) = self.remaining_cents.checked_sub(cents) else {
            return false;
        };

        self.remaining_cents = left;

        true
    }
}

/// Pay for shipping and then for the items.
pub fn pay(budget: &mut Budget, shipping_cents: u64, items_cents: u64) -> bool {
    budget.spend(shipping_cents) && budget.spend(items_cents)
}
