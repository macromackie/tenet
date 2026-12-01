use std::collections::HashMap;

pub fn describe(raw: &HashMap<String, String>) -> String {
    let port: u16 = raw["PORT"].parse().unwrap();
    let debug = raw.get("DEBUG").is_some_and(|value| value == "1");
    format!("{}:{port} (debug {debug})", raw["HOST"])
}
