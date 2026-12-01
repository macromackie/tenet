//! Report why a line failed.

use crate::EntryError;

/// A short reason for a failed line.
pub const fn reason(error: &EntryError) -> &'static str {
    match error {
        EntryError::Amount(_) => "bad amount",
        EntryError::Separator(_) => "no separator",
    }
}
