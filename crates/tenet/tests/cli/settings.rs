//! What the tests read from the process environment.

use std::{env, ffi::OsString};

/// This process's `PATH`, empty when it is unset.
pub(crate) fn read_path() -> OsString {
    env::var_os("PATH").unwrap_or_default()
}
