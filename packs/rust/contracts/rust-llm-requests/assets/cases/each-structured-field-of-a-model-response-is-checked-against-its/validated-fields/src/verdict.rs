use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase", deny_unknown_fields)]
enum Label {
    Ham,
    Spam,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    label: Label,
    confidence: f64,
}

pub struct Verdict {
    pub is_spam: bool,
    pub confidence: f64,
}

pub fn parse(text: &str) -> Result<Verdict, String> {
    let raw: Raw = serde_json::from_str(text).map_err(|error| error.to_string())?;

    if !(0.0..=1.0).contains(&raw.confidence) {
        return Err(format!("confidence {} outside 0 to 1", raw.confidence));
    }

    Ok(Verdict { is_spam: matches!(raw.label, Label::Spam), confidence: raw.confidence })
}
