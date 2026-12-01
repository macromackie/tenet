//! Gateway settings.

/// The port of the gateway.
pub fn read_port(config: &str) -> Option<u16> {
    let after = config.split("\"port\":").nth(1)?;
    let digits: String = after.trim_start().chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// The upstream address.
pub fn upstream(config: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(config).ok()?;
    value["upstream"].as_str().map(str::to_owned)
}
