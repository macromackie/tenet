//! The state file.

use std::{fs, io};

const FILE: &str = "state.json";

pub fn read() -> io::Result<String> {
    fs::read_to_string(FILE)
}

pub fn write(text: &str) -> io::Result<()> {
    fs::write(FILE, text)
}
