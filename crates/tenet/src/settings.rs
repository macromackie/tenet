//! What the binary reads from its process: the command line and the environment.

use std::env::{self, ArgsOs, VarsOs};

/// The command line of this process, the program name first.
pub(crate) fn read_arguments() -> ArgsOs {
    env::args_os()
}

/// Every variable of this process.
pub(crate) fn read_variables() -> VarsOs {
    env::vars_os()
}

/// Tells whether `TENET_BLESS=1` asks the tests to rewrite the committed files.
#[cfg(test)]
pub(crate) fn is_blessing() -> bool {
    env::var_os("TENET_BLESS").is_some_and(|bless| bless == "1")
}
