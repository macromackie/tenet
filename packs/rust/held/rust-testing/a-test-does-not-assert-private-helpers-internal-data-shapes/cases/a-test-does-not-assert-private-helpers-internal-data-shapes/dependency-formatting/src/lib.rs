//! Quotes as JSON.

/// The quote of `code` as a JSON document.
pub fn quote_json(code: &str, rate: f64) -> String {
    serde_json::json!({ "code": code, "rate": rate }).to_string()
}

#[cfg(test)]
mod tests {
    use super::quote_json;

    #[test]
    fn prints_the_float_with_a_fraction() {
        assert_eq!(quote_json("USD", 1.0), r#"{"code":"USD","rate":1.0}"#);
    }
}
