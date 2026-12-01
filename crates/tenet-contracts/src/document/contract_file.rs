use std::{fs, io, path::Path};

use crate::{ContractChange, Problem, apply_change};

/// The name of a contract's document.
pub const CONTRACT_FILE: &str = "CONTRACT.md";

/// Apply one change to the `CONTRACT.md` of the contract folder `directory`, relative to `root` or
/// absolute, and write it. A `create` makes the folder. Returns the new document.
#[inline]
pub fn write_change(
    root: &Path,
    directory: &str,
    change: &ContractChange,
) -> Result<String, Problem> {
    let path = format!("{directory}/{CONTRACT_FILE}");
    let disk = root.join(&path);
    let current = match fs::read_to_string(&disk) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(Problem::from_io(&path, &error)),
    };
    let edited = apply_change(&path, current.as_deref(), change)?;

    if let Some(parent) = disk.parent() {
        fs::create_dir_all(parent).map_err(|error| Problem::from_io(&path, &error))?;
    }

    fs::write(&disk, &edited).map_err(|error| Problem::from_io(&path, &error))?;
    Ok(edited)
}
