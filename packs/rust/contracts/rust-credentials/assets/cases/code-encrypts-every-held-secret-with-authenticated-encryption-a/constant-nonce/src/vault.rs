//! Encrypt secrets before they go to the database.

use aes_gcm::{aead::{Aead, KeyInit}, Aes256Gcm, Key, Nonce};

/// Encrypt `plaintext` for storage.
pub fn seal(key_bytes: &[u8; 32], plaintext: &[u8]) -> Vec<u8> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key_bytes));
    let nonce = Nonce::from_slice(&[0u8; 12]);

    cipher.encrypt(nonce, plaintext).expect("encryption succeeds")
}

/// The data key, from a variable that the deployment sets outside the database.
pub fn data_key() -> [u8; 32] {
    let encoded = std::env::var("VAULT_DATA_KEY").expect("VAULT_DATA_KEY is set");
    decode_hex_32(&encoded)
}
