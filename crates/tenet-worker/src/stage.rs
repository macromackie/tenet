use std::{
    fs,
    io::{self, Write as _},
    path::{Path, PathBuf},
};

use tempfile::NamedTempFile;

use crate::WorkerError;

/// Installs the worker bundle at `<cache>/tenet/worker/<blake3>/worker.mjs` and returns that path.
///
/// An existing file that holds the bundle is reused. Two processes may stage at once: each writes
/// its own temporary file and renames it into place, so the path never holds a partial bundle.
#[inline]
pub fn install_bundle(bundle: &[u8], cache: &Path) -> Result<PathBuf, WorkerError> {
    let hash = blake3::hash(bundle);
    let directory = cache
        .join("tenet")
        .join("worker")
        .join(hash.to_hex().as_str());
    let script = directory.join("worker.mjs");

    if fs::read(&script).is_ok_and(|staged| blake3::hash(&staged) == hash) {
        return Ok(script);
    }

    write_atomically(&directory, &script, bundle).map_err(|source| {
        WorkerError::Stage {
            path: script.clone(),
            source,
        }
    })?;
    Ok(script)
}

/// Writes `bytes` to a new file in `directory` and renames it to `target`.
fn write_atomically(directory: &Path, target: &Path, bytes: &[u8]) -> io::Result<()> {
    fs::create_dir_all(directory)?;
    let mut file = NamedTempFile::new_in(directory)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    drop(file.persist(target).map_err(|error| error.error)?);
    Ok(())
}
