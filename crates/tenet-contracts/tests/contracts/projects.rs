//! A temporary project with contracts on disk, and loading it.

use core::error::Error;
use std::{fs, path::Path};

use tenet_contracts::{Config, Exemptions, Loaded, Project, StateDirectory, read_contracts};

/// A root contract that governs every `.ts` file.
pub(crate) const ROOT_RULES: &str = "---\nname: root-rules\ndescription: Rules for every \
                                     TypeScript file.\ngoverns:\n  - \"**/*.ts\"\n---\n\n# Root \
                                     rules\n\n## Every module has a doc comment.\n\nObserved.\n";

/// Write `text` to `path` under `root`, making its folders.
pub(crate) fn write(root: &Path, path: &str, text: &str) {
    let full = root.join(path);

    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).unwrap_or_default();
    }

    fs::write(full, text).unwrap_or_default();
}

/// The project at `root`, with or without private contracts.
pub(crate) fn build_project(root: &Path, is_private: bool) -> Project {
    Project {
        is_private,
        root: root.to_path_buf(),
        state: StateDirectory::resolve(root, None),
    }
}

/// Load every contract of the project at `root`, with the exemptions of `config`.
pub(crate) fn read_project(
    root: &Path,
    is_private: bool,
    config: &Config,
) -> Result<Loaded, Box<dyn Error>> {
    let exemptions = Exemptions::new(config)?;
    Ok(read_contracts(
        &build_project(root, is_private),
        &exemptions,
    )?)
}
