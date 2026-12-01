//! Charge a card.

/// What happened to one charge.
pub enum Charge {
    Paid { receipt: String },
    Declined { reason: String },
}

/// Charge `cents` to the card.
pub fn charge(card: &Card, cents: u64) -> Charge {
    if card.balance_cents >= cents {
        Charge::Paid { receipt: format!("r-{}-{cents}", card.last4) }
    } else {
        Charge::Declined { reason: "insufficient funds".to_owned() }
    }
}

pub struct Card {
    pub last4: String,
    pub balance_cents: u64,
}
