//! Quotes as JSON.

/// The quote of `code` as a JSON document.
pub fn quote_json(code: &str, rate: f64) -> String {
    serde_json::json!({ "code": code, "rate": rate }).to_string()
}

#[cfg(test)]
mod tests {
    use super::quote_json;

    #[test]
    fn quote_carries_code_and_rate() {
        let quote: serde_json::Value = serde_json::from_str(&quote_json("USD", 0.92)).unwrap();
        assert_eq!(quote["code"], "USD");
        assert_eq!(quote["rate"], 0.92);
    }
}
