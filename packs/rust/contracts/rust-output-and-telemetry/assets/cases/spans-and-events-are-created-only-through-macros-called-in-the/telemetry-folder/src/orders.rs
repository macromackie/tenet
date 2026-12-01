// Never call tracing::info! here; use the telemetry module.
pub const NOTE: &str = "tracing::warn!(\"x\")";

pub fn place(id: u64) {
    let _span = crate::telemetry::order_span(id);

    crate::telemetry::event_name(id);
}
