//! Load a plugin.

use std::{fs::File, io::Read, os::fd::AsRawFd, path::Path};

use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use libloading::Library;

/// The vendor's public key, which signs every plugin.
const VENDOR_KEY: [u8; 32] = [
    0xd7, 0x5a, 0x98, 0x01, 0x82, 0xb1, 0x0a, 0xb7,
    0xd5, 0x4b, 0xfe, 0xd3, 0xc9, 0x64, 0x07, 0x3a,
    0x0e, 0xe1, 0x72, 0xf3, 0xda, 0xa6, 0x23, 0x25,
    0xaf, 0x02, 0x1a, 0x68, 0xf7, 0x07, 0x51, 0x1a,
];

/// Load the plugin at `path` when `signature` over its bytes verifies under the vendor key.
pub fn load(path: &Path, signature: &Signature) -> Result<Library, String> {
    let key = VerifyingKey::from_bytes(&VENDOR_KEY).map_err(|error| error.to_string())?;
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|error| error.to_string())?;

    key.verify(&bytes, signature).map_err(|error| error.to_string())?;

    let verified = format!("/proc/self/fd/{}", file.as_raw_fd());

    unsafe { Library::new(verified) }.map_err(|error| error.to_string())
}
