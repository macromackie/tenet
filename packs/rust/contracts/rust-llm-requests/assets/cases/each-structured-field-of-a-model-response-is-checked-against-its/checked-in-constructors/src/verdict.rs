use serde::Deserialize;
use std::str::FromStr;

pub struct Confidence(f64);

impl Confidence {
    pub fn new(value: f64) -> Result<Self, String> {
        if value.is_finite() && (0.0..=1.0).contains(&value) { Ok(Self(value)) } else { Err(format!("confidence {value:?} outside 0 to 1")) }
    }

    pub fn get(&self) -> f64 {
        self.0
    }
}

#[derive(Debug, PartialEq)]
pub enum Label {
    Ham,
    Spam,
}

impl FromStr for Label {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        match text {
            "ham" => Ok(Label::Ham),
            "spam" => Ok(Label::Spam),
            other => Err(format!("unknown label {other:?}")),
        }
    }
}

#[derive(Deserialize)]
struct Raw {
    label: String,
    confidence: f64,
}

pub struct Verdict {
    pub label: Label,
    pub confidence: Confidence,
}

impl TryFrom<&str> for Verdict {
    type Error = String;

    fn try_from(text: &str) -> Result<Self, String> {
        let raw: Raw = serde_json::from_str(text).map_err(|error| error.to_string())?;

        Ok(Self { label: raw.label.parse()?, confidence: Confidence::new(raw.confidence)? })
    }
}
