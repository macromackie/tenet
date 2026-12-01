use std::path::{Path, PathBuf};

/// The name of the project settings file at the root.
pub const CONFIG_FILE: &str = "tenet.toml";

/// The project root for a command started in `start`: the nearest folder at or above it that
/// holds `tenet.toml`, else the git top level, else `start`.
///
/// The git top level is the nearest folder that holds a `.git` entry, a folder or the file of a
/// worktree, so no git command runs.
#[inline]
#[must_use]
pub fn find_root(start: &Path) -> PathBuf {
    let found = start
        .ancestors()
        .find(|folder| folder.join(CONFIG_FILE).is_file())
        .or_else(|| {
            start
                .ancestors()
                .find(|folder| folder.join(".git").symlink_metadata().is_ok())
        });
    found.unwrap_or(start).to_path_buf()
}
