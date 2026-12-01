//! Save the stored credential.

use std::{fs::{self, File, OpenOptions}, io::{self, Write}, os::unix::fs::OpenOptionsExt, path::{Path, PathBuf}, process};

fn owner_only() -> OpenOptions {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true).mode(0o600);
    options
}

fn staging_path(path: &Path) -> PathBuf {
    path.with_file_name(format!(".credential.{}", process::id()))
}

/// Replace the credential file at `path` with `token`.
pub fn write_credential(path: &Path, token: &str) -> io::Result<()> {
    let staging = staging_path(path);
    let mut file: File = owner_only().open(&staging)?;
    file.write_all(token.as_bytes())?;
    file.sync_all()?;
    drop(file);

    fs::rename(staging, path)
}
