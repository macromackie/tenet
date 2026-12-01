use crate::settings::Settings;

pub fn describe(config: &Settings) -> String {
    format!("{}:{} (debug {})", config.host, config.port, config.debug)
}
