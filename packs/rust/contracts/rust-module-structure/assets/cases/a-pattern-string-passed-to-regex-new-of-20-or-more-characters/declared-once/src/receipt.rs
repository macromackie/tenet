//! Receipts.

use regex::Regex;

use crate::patterns::STAMP;

/// The stamp in `text`.
pub fn find_stamp(text: &str) -> Option<&str> {
    Regex::new(STAMP).unwrap().find(text).map(|found| found.as_str())
}
