use super::Settings;

pub fn read() -> Settings {
    let host = std::env::var("HOST").unwrap();
    let port = std::env::var("PORT").unwrap().parse().unwrap();
    Settings { host, port }
}
