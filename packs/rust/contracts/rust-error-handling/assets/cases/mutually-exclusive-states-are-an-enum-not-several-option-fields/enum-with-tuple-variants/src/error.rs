//! The errors of the ledger.

/// Why an entry could not be read.
#[derive(Debug, thiserror::Error)]
pub enum EntryError {
    /// The amount is not a whole number of cents.
    #[error("the amount {0:?} is not a number of cents")]
    Amount(String),
    /// The line has no `;` between its account and amount.
    #[error("the line {0:?} has no `;`")]
    Separator(String),
}
