use std::{fs, io, path::Path};

use super::json_file::{AssetFile, build_asset_file};
use crate::{ASSETS_DIRECTORY, CONTRACT_FILE, NOTES_FILE, Problem};

/// The path segments that a plain relative path never holds.
const REFUSED_SEGMENTS: [&str; 3] = ["", ".", ".."];

/// The failures to remove a folder that leave it as it is: missing or not empty.
const KEPT_FOLDER_ERRORS: [io::ErrorKind; 2] =
    [io::ErrorKind::NotFound, io::ErrorKind::DirectoryNotEmpty];

/// Whether a write or a removal changed the file on disk.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FileChange {
    /// The file was written, added or removed.
    Changed,
    /// The file already held what was asked, or was already absent.
    Unchanged,
}

/// Tell whether the contract folder `directory`, relative to `root` or absolute, has a
/// `CONTRACT.md`, even one that does not load.
#[inline]
#[must_use]
pub fn has_contract(root: &Path, directory: &str) -> bool {
    fs::symlink_metadata(root.join(format!("{directory}/{CONTRACT_FILE}"))).is_ok()
}

/// Every file under `assets/<folder>` of the contract folder `directory`, sorted.
///
/// Each path is relative to `assets/` with `/` separators. An empty `folder` lists all of
/// `assets/`. A missing folder has no files. A link is listed as a file and never followed.
#[inline]
pub fn list_assets(root: &Path, directory: &str, folder: &str) -> Result<Vec<String>, Problem> {
    let mut found = Vec::new();
    collect(root, directory, folder, &mut found)?;
    found.sort();
    Ok(found)
}

/// Remove the file `assets/<relative>` of the contract folder `directory`, then each folder under
/// `assets/` that this leaves empty. Tells whether a file was removed.
#[inline]
pub fn remove_asset(root: &Path, directory: &str, relative: &str) -> Result<FileChange, Problem> {
    let file = check_asset_path(root, directory, relative)?;
    let removed = match fs::remove_file(&file.disk) {
        Ok(()) => FileChange::Changed,
        Err(error) if error.kind() == io::ErrorKind::NotFound => FileChange::Unchanged,
        Err(error) => return Err(Problem::from_io(&file.shown, &error)),
    };
    let mut parent = relative;

    while let Some((folder, _)) = parent.rsplit_once('/') {
        remove_empty(&build_asset_file(root, directory, folder))?;
        parent = folder;
    }

    Ok(removed)
}

/// Remove the contract folder `directory`: its `CONTRACT.md` and every file under `assets/`, except
/// `assets/notes.md` when `keep_notes`. Each folder this leaves empty goes too, `directory`
/// included.
#[inline]
pub fn remove_contract(root: &Path, directory: &str, keep_notes: bool) -> Result<(), Problem> {
    let document = format!("{directory}/{CONTRACT_FILE}");

    match fs::remove_file(root.join(&document)) {
        Ok(()) => {},
        Err(error) if error.kind() == io::ErrorKind::NotFound => {},
        Err(error) => return Err(Problem::from_io(&document, &error)),
    }

    for file in list_assets(root, directory, "")? {
        if !(keep_notes && file == NOTES_FILE) {
            let _existed: FileChange = remove_asset(root, directory, &file)?;
        }
    }

    remove_empty(&build_asset_file(root, directory, ""))?;
    remove_empty(&AssetFile {
        disk: root.join(directory),
        shown: directory.to_owned(),
    })
}

/// Write `bytes` to `assets/<relative>` of the contract folder `directory`, creating its folders,
/// unless the file already holds them. Tell whether the file changed.
///
/// `relative` is a plain relative path with `/` separators. A link in its way is a problem, so a
/// write never lands outside the contract folder.
#[inline]
pub fn write_asset(
    root: &Path,
    directory: &str,
    relative: &str,
    bytes: &[u8],
) -> Result<FileChange, Problem> {
    let file = check_asset_path(root, directory, relative)?;

    if fs::read(&file.disk).is_ok_and(|current| current == bytes) {
        return Ok(FileChange::Unchanged);
    }

    if let Some(parent) = file.disk.parent() {
        fs::create_dir_all(parent).map_err(|error| Problem::from_io(&file.shown, &error))?;
    }

    fs::write(&file.disk, bytes).map_err(|error| Problem::from_io(&file.shown, &error))?;
    Ok(FileChange::Changed)
}

/// The file `assets/<relative>` of `directory`, once `relative` is known to be a plain relative
/// path with no link on the way to it.
fn check_asset_path(root: &Path, directory: &str, relative: &str) -> Result<AssetFile, Problem> {
    let file = build_asset_file(root, directory, relative);
    let plain = !relative.contains('\\')
        && relative
            .split('/')
            .all(|part| !REFUSED_SEGMENTS.contains(&part));

    if !plain {
        return Err(Problem::new(
            &file.shown,
            format!("{relative:?} is not a plain path inside the {ASSETS_DIRECTORY:?} folder"),
        ));
    }

    let mut inside = String::new();

    for part in relative.split('/') {
        if !inside.is_empty() {
            inside.push('/');
        }

        inside.push_str(part);
        let step = build_asset_file(root, directory, &inside);

        if fs::symlink_metadata(&step.disk).is_ok_and(|found| found.file_type().is_symlink()) {
            return Err(Problem::new(
                &step.shown,
                "the path is a link, which a contract file never follows".to_owned(),
            ));
        }
    }

    Ok(file)
}

fn collect(
    root: &Path,
    directory: &str,
    inside: &str,
    found: &mut Vec<String>,
) -> Result<(), Problem> {
    let folder = build_asset_file(root, directory, inside);
    let entries = match fs::read_dir(&folder.disk) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(Problem::from_io(&folder.shown, &error)),
    };

    for entry in entries {
        let item = entry.map_err(|error| Problem::from_io(&folder.shown, &error))?;
        let name = item.file_name().into_string().map_err(|name| {
            Problem::new(
                &folder.shown,
                format!("the file name {:?} is not UTF-8", name.to_string_lossy()),
            )
        })?;
        let relative = if inside.is_empty() {
            name
        } else {
            format!("{inside}/{name}")
        };
        let kind = item
            .file_type()
            .map_err(|error| Problem::from_io(&folder.shown, &error))?;

        if kind.is_dir() {
            collect(root, directory, &relative, found)?;
        } else {
            found.push(relative);
        }
    }

    Ok(())
}

/// Remove a folder when it is empty. A missing or non-empty folder stays as it is.
fn remove_empty(folder: &AssetFile) -> Result<(), Problem> {
    match fs::remove_dir(&folder.disk) {
        Ok(()) => Ok(()),
        Err(error) if KEPT_FOLDER_ERRORS.contains(&error.kind()) => Ok(()),
        Err(error) => Err(Problem::from_io(&folder.shown, &error)),
    }
}
