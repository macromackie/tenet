use anyhow::{Context, bail};
use std::path::Path;

pub fn load(path: &Path) -> anyhow::Result<u16> {
    let text = std::fs::read_to_string(path).with_context(|| format!("reading config {path:?}"))?;

    text.trim().parse().with_context(|| format!("parsing port from {path:?}"))
}

pub fn check(port: u16) -> anyhow::Result<()> {
    if port == 0 {
        bail!("validating port {:?}: must not be zero", port);
    }

    Ok(())
}
