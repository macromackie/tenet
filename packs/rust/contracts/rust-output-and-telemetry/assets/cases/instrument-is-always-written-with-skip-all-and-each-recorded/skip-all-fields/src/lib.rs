use tracing::instrument;

pub struct Order {
    pub id: u64,
    pub card: String,
}

#[instrument(skip_all, fields(order_id = order.id))]
pub fn pay(order: &Order) -> bool {
    !order.card.is_empty()
}

#[tracing::instrument(skip_all)]
pub fn ping() {}
