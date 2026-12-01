use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("opening {0:?} for writing")]
    Open(PathBuf),
    #[error("parsing {input:?} as a port")]
    Port { input: String },
}
