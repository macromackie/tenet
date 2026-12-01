use anyhow::bail;

// bail!("do not end with a period.")
pub fn version(raw: &str) -> anyhow::Result<u8> {
    if raw == "1.2" {
        bail!("version 1.2 is unsupported");
    }

    let hint = "Try again later.";
    let line = format!("{raw}.");
    println!("{hint} {line}");
    Ok(1)
}
