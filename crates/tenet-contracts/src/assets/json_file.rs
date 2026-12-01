use std::{
    fs,
    io,
    path::{Path, PathBuf},
};

use serde::{Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::Problem;

/// The folder of a contract that holds what Tenet generates.
pub const ASSETS_DIRECTORY: &str = "assets";

/// A file under a contract's `assets/` folder: its path on disk and its path as shown.
pub(crate) struct AssetFile {
    pub disk: PathBuf,
    pub shown: String,
}

/// The file at `assets/<relative>` of the contract folder `directory`, which is relative to `root`
/// or absolute.
pub(crate) fn build_asset_file(root: &Path, directory: &str, relative: &str) -> AssetFile {
    let shown = format!("{directory}/{ASSETS_DIRECTORY}/{relative}");
    AssetFile {
        disk: root.join(&shown),
        shown,
    }
}

/// Read a text file, or `None` when it does not exist.
pub(crate) fn read_text(file: &AssetFile) -> Result<Option<String>, Problem> {
    match fs::read_to_string(&file.disk) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Problem::from_io(&file.shown, &error)),
    }
}

/// Read a JSON file as `Asset`, or `None` when it does not exist. A malformed file is a problem
/// located at its line and column.
pub(crate) fn read_json<Asset>(file: &AssetFile) -> Result<Option<Asset>, Problem>
where
    Asset: DeserializeOwned,
{
    let Some(text) = read_text(file)? else {
        return Ok(None);
    };
    serde_json::from_str(&text).map(Some).map_err(|error| {
        let message = error.to_string();
        let reason = message
            .rsplit_once(" at line ")
            .map_or(message.as_str(), |(reason, _)| reason);
        Problem::new(&file.shown, format!("the file is not valid: {reason:#}"))
            .with_location(error.line().max(1), Some(error.column().max(1)))
    })
}

/// Render a value as pretty JSON with sorted keys and a final newline, so the same value always
/// gives the same bytes.
pub(crate) fn render_json<Asset>(value: &Asset) -> String
where
    Asset: Serialize,
{
    let sorted = serde_json::to_value(value).unwrap_or(Value::Null);
    let mut text = serde_json::to_string_pretty(&sorted).unwrap_or_default();
    text.push('\n');
    text
}

/// Write a text file, creating its folders.
pub(crate) fn write_text(file: &AssetFile, text: &str) -> Result<(), Problem> {
    if let Some(parent) = file.disk.parent() {
        fs::create_dir_all(parent).map_err(|error| Problem::from_io(&file.shown, &error))?;
    }

    fs::write(&file.disk, text).map_err(|error| Problem::from_io(&file.shown, &error))
}

/// Remove a file. A file that does not exist is already removed.
pub(crate) fn remove_file(file: &AssetFile) -> Result<(), Problem> {
    match fs::remove_file(&file.disk) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(Problem::from_io(&file.shown, &error)),
    }
}
