//! The account store.

// Must match the limit of the signup form.
const NAME_COLUMN_WIDTH: usize = 64;

/// Keeps a name for saving.
pub fn clip(name: &str) -> &str {
    &name[..name.len().min(NAME_COLUMN_WIDTH)]
}
