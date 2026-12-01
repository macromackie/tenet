//! The signup form.

const MAX_NAME_LEN: usize = 64;

/// Whether the form accepts a name.
pub fn accepts(name: &str) -> bool {
    !name.is_empty() && name.len() <= MAX_NAME_LEN
}
