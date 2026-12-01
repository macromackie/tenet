//! Save the stored credential.

use std::{fs::{self, OpenOptions}, io::Write, os::unix::fs::OpenOptionsExt, path::Path};

/// Replace the credential file at `path` with `token`.
pub fn save_credential(path: &Path, token: &str) -> std::io::Result<()> {
    let temporary = path.with_extension("tmp");
    if fs::symlink_metadata(&temporary).is_ok() {
        fs::remove_file(&temporary)?;
    }
    let mut file = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&temporary)?;
    file.write_all(token.as_bytes())?;
    file.sync_all()?;

    fs::rename(&temporary, path)
}
