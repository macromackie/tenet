use std::path::Path;

use ignore::{DirEntry, WalkBuilder};

use crate::{Problem, STATE_DIRECTORY};

/// Every project file under `root`, relative to it with `/` separators and sorted.
///
/// The walk honors git's ignore files (`.gitignore`, `.git/info/exclude` and the global
/// excludes file) even outside a repository. It never enters `.git`, `.tenet`, the state
/// directory `state` or a nested git repository, and never follows a symbolic link. A file
/// whose path is not UTF-8 is left out.
#[inline]
pub fn list_files(root: &Path, state: &Path) -> Result<Vec<String>, Problem> {
    let mut files = Vec::new();
    let skipped_state = state.to_path_buf();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .ignore(false)
        .require_git(false)
        .follow_links(false)
        .filter_entry(move |entry| entry.depth() == 0 || !is_skipped(entry, &skipped_state))
        .build();

    for entry in walker {
        let found = entry
            .map_err(|error| Problem::new(".", format!("cannot list the project: {error:#}")))?;

        if found.file_type().is_none_or(|kind| kind.is_dir()) {
            continue;
        }

        let relative = found.path().strip_prefix(root).ok().and_then(Path::to_str);

        if let Some(path) = relative {
            files.push(path.replace('\\', "/"));
        }
    }

    files.sort();
    Ok(files)
}

fn is_skipped(entry: &DirEntry, state: &Path) -> bool {
    let name = entry.file_name();

    if name == ".git" || entry.path() == state {
        return true;
    }

    let is_directory = entry.file_type().is_some_and(|kind| kind.is_dir());
    let at_top = entry.depth() == 1;
    is_directory
        && ((at_top && name == STATE_DIRECTORY)
            || entry.path().join(".git").symlink_metadata().is_ok())
}
