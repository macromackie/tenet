//! Receipts.

use regex::Regex;

/// Whether `text` is a stamp.
pub fn is_stamp(text: &str) -> bool {
    Regex::new(r"^\d{4}-\d{2}-\d{2}T\d{2}$").unwrap().is_match(text)
}
