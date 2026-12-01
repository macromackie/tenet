//! The account store.

use crate::limits::MAX_NAME;

/// Keeps a name for saving.
pub fn clip(name: &str) -> &str {
    &name[..name.len().min(MAX_NAME)]
}
