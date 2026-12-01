async fn work(id: u64) -> u64 {
    id
}

pub async fn handle(id: u64) -> u64 {
    let _guard = tracing::info_span!("handle", id).entered();

    work(id).await
}
