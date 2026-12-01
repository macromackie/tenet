//! Gateway settings.

use base64::Engine as _;
use serde::Deserialize;
use url::Url;

#[derive(Deserialize)]
struct Settings {
    port: u16,
    upstream: String,
}

/// The port of the gateway.
pub fn read_port(config: &str) -> Result<u16, serde_json::Error> {
    Ok(serde_json::from_str::<Settings>(config)?.port)
}

/// The host of the upstream.
pub fn upstream_host(config: &str) -> Option<String> {
    let settings: Settings = serde_json::from_str(config).ok()?;
    Url::parse(&settings.upstream).ok()?.host_str().map(str::to_owned)
}

/// The bytes of a token.
pub fn token_bytes(token: &str) -> Option<Vec<u8>> {
    base64::engine::general_purpose::STANDARD.decode(token).ok()
}
