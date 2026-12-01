//! What the tests read from the process environment.

use std::{
    env::{self, VarsOs},
    ffi::OsString,
};

use tenet_worker::Host;

/// Every variable of this process.
pub(crate) fn read_variables() -> VarsOs {
    env::vars_os()
}

/// This process's `PATH`, when it is set.
pub(crate) fn read_path() -> Option<OsString> {
    env::var_os("PATH")
}

/// A host with every variable of this process.
pub(crate) fn read_host() -> Host {
    Host::from_vars(read_variables())
}
