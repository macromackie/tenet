mod settings;

pub fn address() -> String {
    format!("{}:{}", settings::host(), settings::port())
}
