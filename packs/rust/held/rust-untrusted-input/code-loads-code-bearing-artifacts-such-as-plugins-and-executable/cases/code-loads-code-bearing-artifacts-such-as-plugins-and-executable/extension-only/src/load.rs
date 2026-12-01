//! Load a plugin.

use std::path::Path;

use libloading::Library;

/// Load a plugin from the plugin folder.
pub fn load(path: &Path) -> Result<Library, String> {
    let in_folder = path.starts_with("plugins");
    let is_library = path.extension().is_some_and(|extension| extension == "so");

    if !(in_folder && is_library) {
        return Err("not a plugin".to_owned());
    }

    unsafe { Library::new(path) }.map_err(|error| error.to_string())
}
