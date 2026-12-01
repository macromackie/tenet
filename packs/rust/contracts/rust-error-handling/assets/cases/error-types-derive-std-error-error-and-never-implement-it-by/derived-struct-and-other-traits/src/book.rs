//! A book of entries.

use crate::EntryError;

/// The book is full.
#[derive(Debug, thiserror::Error)]
#[error("the book is full at {limit} entries")]
pub struct FullError {
    pub limit: usize,
}

/// Any failure of the book.
#[derive(Debug, thiserror::Error)]
pub enum BookError {
    /// A line did not parse.
    #[error("reading a line")]
    Entry(#[source] EntryError),
    /// The book is full.
    #[error(transparent)]
    Full(FullError),
}

impl From<EntryError> for BookError {
    fn from(error: EntryError) -> Self {
        Self::Entry(error)
    }
}
