#[derive(Debug, thiserror::Error)]
pub enum LoadError {
    #[error("missing field {0:?}")]
    Missing(String),
    #[error(
        "unknown unit {unit:?}."
    )]
    Unit { unit: String },
}

pub fn name(raw: &str) -> Result<String, String> {
    Err(format!("unknown name {}.", raw))
}
