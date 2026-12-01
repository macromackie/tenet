//! Invoices.

use regex::Regex;

/// Whether `text` is a stamp.
pub fn is_stamp(text: &str) -> bool {
    Regex::new(r"^\d{4}-\d{2}-\d{2}T\d{2}$").unwrap().is_match(text)
}

/// Whether `text` is a number.
pub fn is_number(text: &str) -> bool {
    Regex::new(r"^\d+$").unwrap().is_match(text)
}

#[cfg(test)]
mod tests {
    use regex::Regex;

    #[test]
    fn stamp_pattern_matches_a_stamp() {
        assert!(Regex::new(r"^\d{4}-\d{2}-\d{2}T\d{2}$").unwrap().is_match("2026-01-02T03"));
    }
}
