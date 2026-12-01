//! Report why a line failed.

use std::error::Error;

use crate::EntryError;

/// A short reason for a failed line.
pub fn reason(error: &(dyn Error + 'static)) -> &'static str {
    match error.downcast_ref::<EntryError>() {
        Some(EntryError::Amount(_)) => "bad amount",
        Some(EntryError::Separator(_)) => "no separator",
        None => "unknown",
    }
}
