mod config;

use config::Settings;
use {json::Value, tokio_util::codec};

pub use ::regex::Regex;
use serde::Serialize;

#[derive(Serialize)]
pub struct Page {
    pub settings: Settings,
}

pub fn keep(value: Value, framed: Option<codec::BytesCodec>) -> (Value, Option<codec::BytesCodec>, i32) {
    (value, framed, unsafe { libc::getpid() })
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    #[test]
    fn makes_a_folder() {
        assert!(tempdir().is_ok());
    }
}
