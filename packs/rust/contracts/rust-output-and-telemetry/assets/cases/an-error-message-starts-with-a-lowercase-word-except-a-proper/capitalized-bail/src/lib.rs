use anyhow::bail;

pub fn parse(input: &str) -> anyhow::Result<u16> {
    if input.is_empty() {
        bail!("Failed to parse port {input:?}");
    }

    Ok(input.len() as u16)
}
