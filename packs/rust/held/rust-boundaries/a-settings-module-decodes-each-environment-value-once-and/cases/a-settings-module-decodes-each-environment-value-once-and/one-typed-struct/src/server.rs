use crate::settings::Settings;

pub fn describe(settings: &Settings) -> String {
    format!("{}:{} (debug {})", settings.host, settings.port, settings.debug)
}
