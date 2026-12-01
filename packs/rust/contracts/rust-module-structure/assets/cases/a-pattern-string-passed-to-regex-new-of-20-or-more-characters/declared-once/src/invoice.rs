//! Invoices.

use regex::Regex;

use crate::patterns::STAMP;

/// Whether `text` is a stamp.
pub fn is_stamp(text: &str) -> bool {
    Regex::new(STAMP).unwrap().is_match(text)
}
