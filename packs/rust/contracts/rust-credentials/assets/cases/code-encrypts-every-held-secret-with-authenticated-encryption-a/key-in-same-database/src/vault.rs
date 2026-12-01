//! Encrypt secrets before they go to the database.

use aes_gcm::{aead::{Aead, AeadCore, KeyInit, OsRng}, Aes256Gcm, Key};

/// Encrypt `plaintext`; the stored value is the nonce followed by the ciphertext.
pub fn seal(key_bytes: &[u8; 32], plaintext: &[u8]) -> Vec<u8> {
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key_bytes));
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let ciphertext = cipher.encrypt(&nonce, plaintext).expect("encryption succeeds");

    [nonce.as_slice(), &ciphertext].concat()
}

/// The active data key.
pub async fn data_key(db: &Db) -> [u8; 32] {
    let row = db.query_one("SELECT key_hex FROM data_keys WHERE active", &[]).await.expect("a key row exists");
    decode_hex_32(&row.key_hex)
}
