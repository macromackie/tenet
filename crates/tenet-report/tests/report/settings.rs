//! What the tests read from the process environment.

use std::env;

/// Tells whether `TENET_BLESS=1` asks the tests to rewrite their committed files.
pub(crate) fn is_blessing() -> bool {
    env::var("TENET_BLESS").is_ok_and(|value| value == "1")
}
