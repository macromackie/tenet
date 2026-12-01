//! The signup form.

use crate::limits::MAX_NAME;

/// Whether the form accepts a name.
pub fn accepts(name: &str) -> bool {
    !name.is_empty() && name.len() <= MAX_NAME
}
