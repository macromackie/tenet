//! The demo pack under `tests/fixtures/demo/` and temp projects to sync it into.

use core::error::Error;
use std::{
    fs,
    path::{Path, PathBuf},
};

use tenet_packs::PackFile;

/// Every file of the demo pack, named under `demo/` as the build names embedded files.
pub(crate) fn read_demo_files() -> Vec<PackFile> {
    let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let mut files = Vec::new();
    collect(&base, &base.join("demo"), &mut files).unwrap_or_default();
    files.sort_by(|left, right| left.path.cmp(&right.path));
    files
}

/// Add every file under `folder` to `files`, named relative to `base`.
fn collect(base: &Path, folder: &Path, files: &mut Vec<PackFile>) -> Result<(), Box<dyn Error>> {
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();

        if path.is_dir() {
            collect(base, &path, files)?;
            continue;
        }

        let relative = path
            .strip_prefix(base)?
            .to_str()
            .ok_or("a fixture path is not UTF-8")?;
        files.push(PackFile {
            bytes: fs::read(&path)?,
            path: relative.to_owned(),
        });
    }

    Ok(())
}
