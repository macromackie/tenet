use std::env;

pub struct Settings {
    pub debug: bool,
    pub host: String,
    pub port: u16,
}

impl Settings {
    pub fn from_env() -> Settings {
        Settings {
            debug: env::var("DEBUG").is_ok_and(|value| value == "1"),
            host: env::var("HOST").unwrap(),
            port: env::var("PORT").unwrap().parse().unwrap(),
        }
    }
}
