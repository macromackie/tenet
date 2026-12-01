//! Save the stored credential.

use std::{fs, path::Path};

/// Replace the credential file at `path` with `token`.
pub fn save_credential(path: &Path, token: &str) -> std::io::Result<()> {
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, token)?;

    fs::rename(&temporary, path)
}
