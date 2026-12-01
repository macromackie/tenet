mod sources;

pub struct Settings {
    pub host: String,
    pub port: u16,
}

impl Settings {
    pub fn from_env() -> Settings {
        sources::read()
    }
}
