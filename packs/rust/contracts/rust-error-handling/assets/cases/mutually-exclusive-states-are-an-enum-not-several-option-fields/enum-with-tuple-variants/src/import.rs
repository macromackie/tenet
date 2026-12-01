//! The state of a ledger import.

use crate::EntryError;

/// Where an import stands.
pub enum Import {
    /// Not started.
    Pending,
    /// Every line was read: the entry count.
    Done(usize),
    /// A line failed: its number and the error.
    Failed(usize, EntryError),
}

/// How an import runs. Each option holds on its own.
pub struct ImportOptions {
    pub skip_blank_lines: bool,
    pub default_account: Option<String>,
}
