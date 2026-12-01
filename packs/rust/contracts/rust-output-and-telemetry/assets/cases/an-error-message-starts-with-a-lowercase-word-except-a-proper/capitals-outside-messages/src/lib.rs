use anyhow::anyhow;

#[derive(Debug, thiserror::Error)]
pub enum PortError {
    /// Invalid port. The caller passed text that is not a number.
    #[error("invalid port {0:?}")]
    Invalid(String),
}

pub const GREETING: &str = "Starting up";

pub fn connect(host: &str) -> anyhow::Result<()> {
    println!("{GREETING}");
    Err(anyhow!("connecting to {host:?} timed out"))
}
