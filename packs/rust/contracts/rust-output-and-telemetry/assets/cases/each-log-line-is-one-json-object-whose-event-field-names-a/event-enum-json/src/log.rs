use serde::Serialize;
use serde_json::{Value, json};

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Event {
    Failed,
    Fetched,
    Started,
}

pub fn emit(event: Event, fields: Value) {
    eprintln!("{}", json!({ "event": event, "fields": fields }));
}
