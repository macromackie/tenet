use anyhow::{anyhow, bail};

#[derive(Debug, thiserror::Error)]
pub enum LoadError {
    #[error("missing field {0:?}")]
    Missing(String),
}

pub fn port(raw: &str) -> anyhow::Result<u16> {
    if raw.is_empty() {
        bail!("reading port: empty input");
    }

    raw.parse().map_err(|_| anyhow!("parsing port {raw:?}: expected 1-65535"))
}

pub fn name(raw: &str) -> Result<String, String> {
    Err(format!("unknown name {raw:?}"))
}
