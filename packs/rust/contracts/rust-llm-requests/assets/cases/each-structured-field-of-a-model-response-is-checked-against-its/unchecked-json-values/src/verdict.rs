const STARS: [&str; 5] = ["*", "**", "***", "****", "*****"];

pub fn render(text: &str) -> String {
    let value: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
    let rating = value["rating"].as_u64().unwrap_or(0) as usize;

    STARS[rating - 1].to_owned()
}
