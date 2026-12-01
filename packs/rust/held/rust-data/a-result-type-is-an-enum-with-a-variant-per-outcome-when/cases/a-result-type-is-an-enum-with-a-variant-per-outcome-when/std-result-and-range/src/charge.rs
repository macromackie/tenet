//! Charge a card.

pub struct Receipt(pub String);

pub struct Declined {
    pub reason: String,
}

/// Charge `cents` to the card.
pub fn charge(card: &Card, cents: u64) -> Result<Receipt, Declined> {
    match card.balance_cents.checked_sub(cents) {
        Some(_) => Ok(Receipt(format!("r-{}-{cents}", card.last4))),
        None => Err(Declined { reason: "insufficient funds".to_owned() }),
    }
}

/// The amounts a report covers; either end may be left open.
pub struct AmountRange {
    pub min_cents: Option<u64>,
    pub max_cents: Option<u64>,
}

pub struct Card {
    pub last4: String,
    pub balance_cents: u64,
}
