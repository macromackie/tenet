use anyhow::Result;
use std::sync::Arc;

pub trait Exporter: Send + Sync + 'static {
    fn export(&self, name: String, ok: bool) -> impl Future<Output = Result<()>> + Send;
}

pub async fn traced<T>(exporter: Arc<impl Exporter>, name: &str, operation: impl AsyncFnOnce() -> Result<T>) -> Result<T> {
    let outcome = operation().await;
    let (name, ok) = (name.to_owned(), outcome.is_ok());

    tokio::spawn(async move {
        if let Err(failure) = exporter.export(name, ok).await {
            eprintln!("export failed: {failure}");
        }
    });

    outcome
}
