mod settings;

pub use settings::Settings;

pub fn address(settings: &Settings) -> String {
    format!("{}:{}", settings.host, settings.port)
}
