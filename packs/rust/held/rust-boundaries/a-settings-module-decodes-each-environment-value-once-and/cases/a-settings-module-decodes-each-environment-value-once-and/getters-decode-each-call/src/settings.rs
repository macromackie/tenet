use std::env;

pub fn host() -> String {
    env::var("HOST").unwrap()
}

pub fn port() -> u16 {
    env::var("PORT").unwrap().parse().unwrap()
}
