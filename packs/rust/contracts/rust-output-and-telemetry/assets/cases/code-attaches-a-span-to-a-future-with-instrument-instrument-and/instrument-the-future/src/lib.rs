use tracing::Instrument;

async fn work(id: u64) -> u64 {
    id
}

pub async fn handle(id: u64) -> u64 {
    work(id).instrument(tracing::info_span!("handle", id)).await
}
