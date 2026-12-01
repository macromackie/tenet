pub fn order_placed(id: u64) {
    tracing::info!(id, "order placed");
}

pub fn order_span(id: u64) -> tracing::Span {
    tracing::info_span!("order", id)
}
