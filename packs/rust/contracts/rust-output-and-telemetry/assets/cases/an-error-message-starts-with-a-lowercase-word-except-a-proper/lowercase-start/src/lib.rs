use anyhow::{anyhow, bail};

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("Postgres rejected login for {user:?}")]
    Login { user: String },
    #[error("{0:?} is not a table")]
    Table(String),
}

pub fn parse(input: &str) -> anyhow::Result<u16> {
    if input.is_empty() {
        bail!("parsing port: empty input");
    }

    input.parse().map_err(|_| anyhow!("parse_port failed for {input:?}"))
}
