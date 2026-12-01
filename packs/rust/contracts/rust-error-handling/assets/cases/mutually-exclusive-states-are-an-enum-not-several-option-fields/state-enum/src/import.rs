//! The state of a ledger import.

use crate::EntryError;

/// Where an import stands.
pub enum Import {
    /// Not started.
    Pending,
    /// Every line was read.
    Done { entries: usize },
    /// A line failed.
    Failed { line: usize, error: EntryError },
}
