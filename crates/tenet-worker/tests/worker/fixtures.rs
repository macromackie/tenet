//! Reads the shared protocol fixtures.

use core::error::Error;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// The folder of the shared protocol fixtures.
pub(crate) fn find_fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../protocol/fixtures")
}

/// The path and text of every file in one fixture folder, sorted by name.
pub(crate) fn read_folder(folder: &str) -> Result<Vec<(PathBuf, String)>, Box<dyn Error>> {
    let mut paths = Vec::new();

    for entry in fs::read_dir(find_fixtures().join(folder))? {
        paths.push(entry?.path());
    }

    paths.sort();
    let mut files = Vec::new();

    for path in paths {
        let text = fs::read_to_string(&path)?;
        files.push((path, text));
    }

    Ok(files)
}

/// The text of the one fixture file `name` in `folder`.
pub(crate) fn read_fixture(folder: &str, name: &str) -> Result<String, Box<dyn Error>> {
    Ok(fs::read_to_string(find_fixtures().join(folder).join(name))?)
}
