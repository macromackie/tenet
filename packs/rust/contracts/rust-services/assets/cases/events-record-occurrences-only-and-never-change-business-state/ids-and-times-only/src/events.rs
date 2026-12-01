//! Order events.

pub struct OrderShipped {
    pub event_id: uuid::Uuid,
    pub order_id: i64,
    pub carrier: String,
    pub shipped_at: i64,
}

pub fn on_order_shipped(event: &OrderShipped) {
    metrics::counter!("orders_shipped", "carrier" => event.carrier.clone()).increment(1);
}
