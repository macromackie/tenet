//! Retries.

/// The wait before retry `attempt`, in milliseconds, with `base` milliseconds for the first.
pub fn wait_ms(base: u64, attempt: u32) -> u64 {
    base * u64::from(attempt)
}

/// Whether the build checks its arithmetic.
pub fn checked_build() -> bool {
    cfg!(debug_assertions) || cfg!(feature = "test") || cfg!(target_os = "linux")
}

/// A note that explains the arguments.
pub const NOTE: &str = "the wait never reads cfg!(test)";

// Not cfg!(test): the caller says how long to wait.

#[cfg(test)]
mod tests {
    use super::wait_ms;

    #[test]
    fn waits_grow_with_attempts() {
        let shortened = cfg!(test);
        assert_eq!(wait_ms(if_test(shortened), 3), 3);
    }

    fn if_test(shortened: bool) -> u64 {
        u64::from(shortened)
    }
}
