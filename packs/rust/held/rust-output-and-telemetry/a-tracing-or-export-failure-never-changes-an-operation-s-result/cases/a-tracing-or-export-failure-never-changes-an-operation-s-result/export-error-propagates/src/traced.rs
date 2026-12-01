use anyhow::Result;

pub trait Exporter {
    async fn export(&self, name: &str, ok: bool) -> Result<()>;
}

pub async fn traced<T>(exporter: &impl Exporter, name: &str, operation: impl AsyncFnOnce() -> Result<T>) -> Result<T> {
    let result = operation().await;

    exporter.export(name, result.is_ok()).await?;

    result
}
