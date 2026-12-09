pub struct Config {
    pub host: String,
    pub port: u16,
    pub retries: u32,
}

pub enum Kind {
    Alpha,
    Beta = 2,
    Gamma,
}
