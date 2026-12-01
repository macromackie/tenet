use serde::Serialize;
use serde_json::Value;

#[derive(Serialize)]
pub struct Wrapper {
    pub value: u32,
}

pub fn parse(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}
