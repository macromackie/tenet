//! The errors of the ledger.

use core::fmt;

/// Why an entry could not be read.
#[derive(Debug)]
pub enum EntryError {
    /// The amount is not a whole number of cents.
    Amount(String),
    /// The line has no `;` between its account and amount.
    Separator(String),
}

impl fmt::Display for EntryError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Amount(text) => write!(formatter, "the amount {text:?} is not a number of cents"),
            Self::Separator(line) => write!(formatter, "the line {line:?} has no `;`"),
        }
    }
}

impl std::error::Error for EntryError {}
