//! The state of a ledger import.

use crate::EntryError;

/// Where an import stands.
pub struct Import {
    pub is_done: bool,
    pub entries: Option<usize>,
    pub error: Option<(usize, EntryError)>,
}
