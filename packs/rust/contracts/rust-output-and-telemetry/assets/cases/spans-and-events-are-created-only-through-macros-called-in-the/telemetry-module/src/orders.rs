pub fn place(id: u64) {
    let _span = crate::telemetry::order_span(id);

    crate::telemetry::order_placed(id);
}
