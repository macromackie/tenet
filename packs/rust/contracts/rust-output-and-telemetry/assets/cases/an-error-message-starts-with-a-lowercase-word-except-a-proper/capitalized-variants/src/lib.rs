use anyhow::anyhow;

#[derive(Debug, thiserror::Error)]
pub enum PortError {
    #[error("Invalid port {0:?}")]
    Invalid(String),
}

pub fn connect(host: &str) -> anyhow::Result<()> {
    Err(anyhow!("Could not connect to {host:?}"))
}
