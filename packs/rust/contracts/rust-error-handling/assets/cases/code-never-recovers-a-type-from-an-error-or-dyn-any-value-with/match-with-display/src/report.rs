//! Report why a line failed, without `downcast_ref` or `is::<T>`.

use crate::EntryError;

/// A short reason for a failed line.
pub fn reason(error: &EntryError) -> String {
    match error {
        EntryError::Amount(text) => format!("bad amount {text:?}"),
        EntryError::Separator(line) => format!("no separator in {line:?}"),
    }
}

/// Tell whether a reason is about an amount.
pub fn is_amount(error: &EntryError) -> bool {
    matches!(error, EntryError::Amount(_))
}
