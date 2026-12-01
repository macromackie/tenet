//! Session token generation.

use rand::{rngs::StdRng, Rng, SeedableRng};
use std::time::{SystemTime, UNIX_EPOCH};

/// A new session token of 32 random bytes, in hex.
pub fn new_session_token() -> String {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
    let mut rng = StdRng::seed_from_u64(seconds);
    let bytes: [u8; 32] = rng.random();

    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
