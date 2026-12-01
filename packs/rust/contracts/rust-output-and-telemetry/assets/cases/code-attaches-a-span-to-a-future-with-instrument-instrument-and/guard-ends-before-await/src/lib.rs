use tracing::Instrument;

async fn work(id: u64) -> u64 {
    id
}

pub async fn handle(id: u64) -> u64 {
    let span = tracing::info_span!("handle", id);

    {
        let _enter = span.enter();
        tracing::debug!("validating");
    }

    work(id).instrument(span).await
}
