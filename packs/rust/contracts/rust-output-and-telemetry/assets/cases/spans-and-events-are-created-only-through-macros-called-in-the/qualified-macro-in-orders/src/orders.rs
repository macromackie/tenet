pub fn place(id: u64) {
    tracing::info!(id, "placing order");
    crate::telemetry::order_placed(id);
}
