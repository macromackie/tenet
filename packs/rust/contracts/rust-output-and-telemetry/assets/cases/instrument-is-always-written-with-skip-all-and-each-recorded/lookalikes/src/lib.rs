use tracing::Instrument;

// A bare #[instrument] would record every argument.
pub const NOTE: &str = "#[instrument]";

#[cfg_attr(feature = "trace", tracing::instrument(skip_all, level = "debug"))]
pub fn pay(id: u64) -> u64 {
    id
}

#[tracing::instrument(level = "info", fields(id), skip_all)]
pub fn refund(id: u64) -> u64 {
    id
}

pub async fn run() {
    let span = tracing::info_span!("run");

    async {}.instrument(span).await;
}
