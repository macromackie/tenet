//! Charge a card.

/// What happened to one charge.
pub struct ChargeResult {
    pub ok: bool,
    pub receipt: Option<String>,
    pub error: Option<String>,
}

/// Charge `cents` to the card.
pub fn charge(card: &Card, cents: u64) -> ChargeResult {
    if card.balance_cents >= cents {
        ChargeResult { ok: true, receipt: Some(format!("r-{}-{cents}", card.last4)), error: None }
    } else {
        ChargeResult { ok: false, receipt: None, error: Some("insufficient funds".to_owned()) }
    }
}

pub struct Card {
    pub last4: String,
    pub balance_cents: u64,
}
