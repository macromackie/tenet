use anyhow::bail;

pub fn check(name: &str) -> anyhow::Result<()> {
    if name.is_empty() {
        bail!("invalid name {}", name);
    }

    Ok(())
}
