mod decode;

pub use decode::load;

pub struct Settings {
    pub debug: bool,
    pub host: String,
    pub port: u16,
}
