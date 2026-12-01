//! Receipts.

use regex::Regex;

/// Whether `text` is a number.
pub fn is_number(text: &str) -> bool {
    Regex::new(r"^\d+$").unwrap().is_match(text)
}
