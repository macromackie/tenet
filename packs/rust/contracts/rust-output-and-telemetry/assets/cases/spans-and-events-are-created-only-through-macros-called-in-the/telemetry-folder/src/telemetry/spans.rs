use tracing::{Level, event, info_span};

pub fn order_span(id: u64) -> tracing::Span {
    info_span!("order", id)
}

pub fn event_name(id: u64) {
    event!(Level::INFO, id, "order placed");
}
