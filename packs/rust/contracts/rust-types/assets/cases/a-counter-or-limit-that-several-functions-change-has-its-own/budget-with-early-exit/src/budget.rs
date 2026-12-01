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
        if cents > self.remaining_cents {
            return false;
        }

        self.remaining_cents -= cents;

        true
    }
}

/// Pay for shipping and then for the items.
pub fn pay(budget: &mut Budget, shipping_cents: u64, items_cents: u64) -> bool {
    budget.spend(shipping_cents) && budget.spend(items_cents)
}
