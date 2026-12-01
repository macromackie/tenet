//! Gateway settings.

use serde_json::Value;

/// The port of the gateway.
pub fn read_port(config: &str) -> Option<u16> {
    let document: Value = serde_json::from_str(config).ok()?;
    u16::try_from(document.pointer("/port")?.as_u64()?).ok()
}

/// The pairs of a header of the form `key;value|key;value`, the gateway's own format.
pub fn read_header(header: &str) -> Vec<(&str, &str)> {
    header.split('|').filter_map(|pair| pair.split_once(';')).collect()
}
