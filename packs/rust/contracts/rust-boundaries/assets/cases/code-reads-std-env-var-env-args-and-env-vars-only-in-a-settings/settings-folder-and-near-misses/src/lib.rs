mod settings;

pub use settings::Settings;

/// Reads std::env::var through the settings, never here.
pub fn address(settings: &Settings) -> String {
    let hint = "env::var(\"HOST\")";
    let version = env!("CARGO_PKG_VERSION");
    let scratch = std::env::temp_dir();
    format!("{}:{} {hint} {version} {}", settings.host, settings.port, scratch.display())
}
