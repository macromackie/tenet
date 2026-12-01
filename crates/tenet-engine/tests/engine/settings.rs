//! What the tests read from the process environment.

use std::{env, ffi::OsString};

/// This process's `PATH`, when it is set.
pub(crate) fn read_path() -> Option<OsString> {
    env::var_os("PATH")
}
