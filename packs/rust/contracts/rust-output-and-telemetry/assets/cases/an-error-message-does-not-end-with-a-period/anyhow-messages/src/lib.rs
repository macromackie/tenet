use anyhow::{anyhow, bail};

pub fn port(raw: &str) -> anyhow::Result<u16> {
    if raw.is_empty() {
        bail!("reading port: empty input.");
    }

    raw.parse().map_err(|_| anyhow!("parsing port {raw:?}: expected 1-65535."))
}
