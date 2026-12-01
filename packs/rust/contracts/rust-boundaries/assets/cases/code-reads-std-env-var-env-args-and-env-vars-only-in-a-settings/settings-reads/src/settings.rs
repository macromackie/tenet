use std::env;

pub struct Settings {
    pub host: String,
    pub port: u16,
}

impl Settings {
    pub fn from_env() -> Settings {
        Settings { host: env::var("HOST").unwrap(), port: env::var("PORT").unwrap().parse().unwrap() }
    }
}
