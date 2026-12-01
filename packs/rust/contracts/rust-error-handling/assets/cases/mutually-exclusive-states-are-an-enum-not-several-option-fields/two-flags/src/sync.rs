//! The state of a sync with the bank.

/// Where a sync stands.
pub struct Sync {
    pub is_running: bool,
    pub is_finished: bool,
}
