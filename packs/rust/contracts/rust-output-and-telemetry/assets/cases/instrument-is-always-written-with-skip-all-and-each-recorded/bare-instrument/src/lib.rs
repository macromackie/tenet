use tracing::instrument;

#[derive(Debug)]
pub struct Order {
    pub id: u64,
    pub card: String,
}

#[instrument]
pub fn pay(order: &Order) -> bool {
    !order.card.is_empty()
}
