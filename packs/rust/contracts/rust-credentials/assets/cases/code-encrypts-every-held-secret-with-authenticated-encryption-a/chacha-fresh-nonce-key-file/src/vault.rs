//! Encrypt secrets before they go to the database.

use chacha20poly1305::{aead::{Aead, AeadCore, KeyInit, OsRng}, ChaCha20Poly1305};
use std::{fs, path::Path};

pub struct Vault {
    cipher: ChaCha20Poly1305,
}

impl Vault {
    /// Load the key from a file on the host, such as a mounted secret.
    pub fn open(key_file: &Path) -> Self {
        let bytes = fs::read(key_file).expect("key file is readable");
        Self { cipher: ChaCha20Poly1305::new_from_slice(&bytes).expect("key has 32 bytes") }
    }

    /// The stored value: a fresh nonce, then the ciphertext.
    pub fn encrypt(&self, secret: &[u8]) -> Vec<u8> {
        let nonce = ChaCha20Poly1305::generate_nonce(&mut OsRng);
        let mut stored = nonce.to_vec();
        stored.extend(self.cipher.encrypt(&nonce, secret).expect("encryption succeeds"));
        stored
    }
}
