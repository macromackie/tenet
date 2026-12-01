use alloc::collections::BTreeMap;
use std::{fs, io, path::Path};

use crate::Problem;

/// The BLAKE3 hash of file bytes as they are, written `blake3:<hex>`.
///
/// A line-ending change can change what a script does, so it changes the hash.
#[inline]
#[must_use]
pub fn hash_bytes(bytes: &[u8]) -> String {
    format!("blake3:{}", blake3::hash(bytes).to_hex())
}

/// The hash of a text, such as a clause sentence, as [`hash_bytes`] gives it.
#[inline]
#[must_use]
pub fn hash_text(text: &str) -> String {
    hash_bytes(text.as_bytes())
}

/// The hash of a set of files: the hash of the sorted `path NUL hash LF` lines.
///
/// `files` maps each path to its hash, so the lines come out sorted by path.
#[inline]
#[must_use]
pub fn hash_set(files: &BTreeMap<String, String>) -> String {
    let mut lines = String::new();

    for (path, hash) in files {
        lines.push_str(path);
        lines.push('\0');
        lines.push_str(hash);
        lines.push('\n');
    }

    format!("blake3:{}", blake3::hash(lines.as_bytes()).to_hex())
}

/// The hash of the file at `path`, or `None` when it does not exist.
#[inline]
pub fn hash_file(path: &Path) -> Result<Option<String>, Problem> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(hash_bytes(&bytes))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Problem::from_io(&path.display().to_string(), &error)),
    }
}

/// The set hash of project files, such as the governed files of a contract. `files` are paths
/// relative to `root`. A file that is missing is left out.
#[inline]
pub fn hash_files(root: &Path, files: &[String]) -> Result<String, Problem> {
    let mut hashes = BTreeMap::new();

    for file in files {
        if let Some(hash) = hash_file(&root.join(file))? {
            drop(hashes.insert(file.clone(), hash));
        }
    }

    Ok(hash_set(&hashes))
}
