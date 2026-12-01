//! Save the stored credential.

use std::{fs::OpenOptions, io::Write, os::unix::fs::OpenOptionsExt, path::Path};

/// Replace the credential file at `path` with `token`.
pub fn save_credential(path: &Path, token: &str) -> std::io::Result<()> {
    let mut file = OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;

    file.write_all(token.as_bytes())
}
