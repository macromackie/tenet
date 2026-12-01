//! API key generation.

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// A new API key of 43 characters.
pub fn new_api_key() -> String {
    let mut raw = [0u8; 43];
    getrandom::fill(&mut raw).expect("the operating system has a random source");

    raw.into_iter().map(|byte| ALPHABET[usize::from(byte & 63)] as char).collect()
}
