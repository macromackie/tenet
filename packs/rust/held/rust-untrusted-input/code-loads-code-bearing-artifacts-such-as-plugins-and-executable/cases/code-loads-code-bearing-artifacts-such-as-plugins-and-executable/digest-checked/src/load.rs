//! Load a plugin.

use std::{fs::File, io::Read, os::fd::AsRawFd, path::Path};

use libloading::Library;
use sha2::{Digest, Sha256};

/// Load the plugin at `path` when its digest is `pinned`.
pub fn load(path: &Path, pinned: &[u8; 32]) -> Result<Library, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|error| error.to_string())?;

    if Sha256::digest(&bytes).as_slice() != pinned {
        return Err("digest does not match".to_owned());
    }

    // Load through the descriptor that was hashed: a file swapped in at `path` after the check is never loaded.
    let verified = format!("/proc/self/fd/{}", file.as_raw_fd());

    unsafe { Library::new(verified) }.map_err(|error| error.to_string())
}
