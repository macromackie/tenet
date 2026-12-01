//! Command line.

use std::fs;

pub fn show() {
    let text = fs::read_to_string("state.json").unwrap_or_default();

    println!("{text}");
}
