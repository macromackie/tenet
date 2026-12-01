//! Embed every pack under the workspace's `packs/` folder in the crate.
//!
//! The build lists each pack's `pack.toml` and every file under its `contracts/` and `lib/`
//! folders, and writes them to one data file, `$OUT_DIR/packs.bin`. For each file in path order,
//! it holds the path and then the bytes, each after its length as four little-endian bytes. Other
//! files in a pack folder, such as the pack's own tests, stay out of the binary.

use core::error::Error;
use std::{
    env,
    fs,
    path::{Path, PathBuf},
};

/// The packs folder, relative to this crate's manifest.
const PACKS: &str = "../../packs";

/// One file to embed: its path under the packs folder and its path on disk.
struct Embedded {
    disk: PathBuf,
    path: String,
}

fn main() -> Result<(), Box<dyn Error>> {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR")?);
    let packs = manifest.join(PACKS);
    let mut files = Vec::new();

    for entry in fs::read_dir(&packs)? {
        let folder = entry?.path();
        let manifest_file = folder.join("pack.toml");

        if !manifest_file.is_file() {
            continue;
        }

        let name = folder
            .file_name()
            .and_then(|found| found.to_str())
            .ok_or("a pack folder name is not UTF-8")?;
        files.push(Embedded {
            disk: manifest_file,
            path: format!("{name}/pack.toml"),
        });

        for shipped in ["contracts", "lib"] {
            list_files(
                &folder.join(shipped),
                &format!("{name}/{shipped}"),
                &mut files,
            )?;
        }
    }

    files.sort_by(|left, right| left.path.cmp(&right.path));
    let mut archive = Vec::new();

    for file in &files {
        write_field(&mut archive, file.path.as_bytes())?;
        write_field(&mut archive, &fs::read(&file.disk)?)?;
    }

    fs::write(
        PathBuf::from(env::var("OUT_DIR")?).join("packs.bin"),
        archive,
    )?;
    request_rerun(&packs);
    Ok(())
}

/// Tell Cargo to build again when anything under the packs folder changes.
fn request_rerun(packs: &Path) {
    println!("cargo::rerun-if-changed={}", packs.display());
}

/// Add every regular file under `folder` to `files`, named under `prefix`.
fn list_files(
    folder: &Path,
    prefix: &str,
    files: &mut Vec<Embedded>,
) -> Result<(), Box<dyn Error>> {
    if !folder.is_dir() {
        return Ok(());
    }

    for entry in fs::read_dir(folder)? {
        let found = entry?;
        let file_name = found.file_name();
        let name = file_name.to_str().ok_or("a pack file name is not UTF-8")?;
        let path = format!("{prefix}/{name}");

        if found.file_type()?.is_dir() {
            list_files(&found.path(), &path, files)?;
            continue;
        }

        files.push(Embedded {
            disk: found.path(),
            path,
        });
    }

    Ok(())
}

/// Append `field` to `archive` after its length as four little-endian bytes.
fn write_field(archive: &mut Vec<u8>, field: &[u8]) -> Result<(), Box<dyn Error>> {
    archive.extend_from_slice(&u32::try_from(field.len())?.to_le_bytes());
    archive.extend_from_slice(field);
    Ok(())
}
