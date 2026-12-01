use serde::Deserialize;

#[derive(Deserialize)]
struct Raw {
    label: String,
    confidence: f64,
}

pub fn is_blocked(text: &str) -> Result<bool, serde_json::Error> {
    let raw: Raw = serde_json::from_str(text)?;
    let spam = match raw.label.as_str() {
        "spam" => true,
        _ => false,
    };

    Ok(spam && raw.confidence > 0.8)
}
