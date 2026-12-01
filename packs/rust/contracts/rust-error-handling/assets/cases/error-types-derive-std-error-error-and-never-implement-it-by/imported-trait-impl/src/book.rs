//! A book of entries.

use core::error::Error;
use core::fmt;

/// The book is full.
#[derive(Debug)]
pub struct FullError;

impl fmt::Display for FullError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("the book is full")
    }
}

impl Error for FullError {}
