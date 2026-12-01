//! Stamps.

use regex::Regex;

#[test]
fn accepts_a_stamp() {
    assert!(Regex::new(r"^\d{4}-\d{2}-\d{2}T\d{2}$").unwrap().is_match("2026-01-02T03"));
}
