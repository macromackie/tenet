//! Load a plugin.

use std::{fs, path::PathBuf};

use libloading::Library;

/// Fetch the plugin named `name` from the plugin host and load it.
pub fn install(host: &str, name: &str) -> Result<Library, String> {
    let bytes = reqwest::blocking::get(format!("{host}/{name}.so")).and_then(|response| response.bytes()).map_err(|error| error.to_string())?;
    let path = PathBuf::from("plugins").join(format!("{name}.so"));

    fs::write(&path, bytes).map_err(|error| error.to_string())?;

    unsafe { Library::new(&path) }.map_err(|error| error.to_string())
}
