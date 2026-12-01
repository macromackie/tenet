//! A book of entries.

use std::error::Error;

use crate::parse::Entry;

/// Entries read so far.
pub struct Book {
    entries: Vec<Entry>,
}

impl Book {
    /// Add one parsed line.
    pub fn add(&mut self, line: &str) -> Result<(), Box<dyn Error + Send + Sync>> {
        self.entries.push(crate::parse_entry(line)?);

        Ok(())
    }

    /// The first entry.
    pub fn first(&self) -> Result<&Entry, &'static str> {
        self.entries.first().ok_or("the book is empty")
    }
}
