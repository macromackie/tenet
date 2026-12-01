use alloc::collections::BTreeMap;
use std::{fs, io, path::Path};

use super::json_file::build_asset_file;
use crate::{Problem, hash_bytes};

/// The folder of check scripts and their helpers under a contract's `assets/` folder.
pub const CHECKS_DIRECTORY: &str = "checks";

/// Hash every file under some folders of a contract's `assets/` folder, by its path there.
///
/// Paths are written with `/`. Links are not followed: a regular file hashes by its bytes and a
/// link by the text it points to. A folder that is missing or is itself a link adds nothing. A
/// receipt's check `files` are this map of `checks/`, and the cases hash covers its trees so.
#[inline]
pub fn hash_assets(
    root: &Path,
    directory: &str,
    folders: &[String],
) -> Result<BTreeMap<String, String>, Problem> {
    let mut hashes = BTreeMap::new();

    for folder in folders {
        let file = build_asset_file(root, directory, folder);
        let is_folder = match fs::symlink_metadata(&file.disk) {
            Ok(metadata) => metadata.is_dir(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => false,
            Err(error) => return Err(Problem::from_io(&file.shown, &error)),
        };

        if is_folder {
            hash_folder(&file.disk, folder, &mut hashes)
                .map_err(|error| Problem::from_io(&file.shown, &error))?;
        }
    }

    Ok(hashes)
}

/// Add the hash of every file and link under `disk`, whose path under `assets/` is `shown`.
fn hash_folder(
    disk: &Path,
    shown: &str,
    hashes: &mut BTreeMap<String, String>,
) -> Result<(), io::Error> {
    for found in fs::read_dir(disk)? {
        let entry = found?;
        let kind = entry.file_type()?;
        let path = format!("{shown}/{}", entry.file_name().to_string_lossy());

        if kind.is_dir() {
            hash_folder(&entry.path(), &path, hashes)?;
        } else if kind.is_symlink() {
            let target = fs::read_link(entry.path())?;
            drop(hashes.insert(path, hash_bytes(target.as_os_str().as_encoded_bytes())));
        } else {
            // A socket or device has no bytes to hash, and nothing a check reads is one.
            #[expect(
                clippy::filetype_is_file,
                reason = "only regular files have bytes to hash"
            )]
            if kind.is_file() {
                drop(hashes.insert(path, hash_bytes(&fs::read(entry.path())?)));
            }
        }
    }

    Ok(())
}
