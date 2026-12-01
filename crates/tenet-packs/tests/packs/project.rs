//! Temp projects to sync the demo pack into, and the files they hold.

use core::error::Error;
use std::{fs, path::Path};

use tempfile::TempDir;
use tenet_contracts::{Project, StateDirectory, list_files};
use tenet_packs::{Catalog, PackSync};

use crate::demo::read_demo_files;

/// A test step that may fail.
pub(crate) type Outcome<Value> = Result<Value, Box<dyn Error>>;

/// The folder the demo pack's `demo-files` contract syncs into.
pub(crate) const FILES: &str = ".contracts/demo-files";

/// The folder the demo pack's `demo-docs` contract syncs into.
pub(crate) const DOCS: &str = ".contracts/demo-docs";

/// The project at `root`, with its state in `.tenet/`.
pub(crate) fn build_project(root: &Path, is_private: bool) -> Project {
    let state = StateDirectory::resolve(root, None);
    Project {
        is_private,
        root: root.to_path_buf(),
        state,
    }
}

/// Sync `catalog` into the project with the project's own file inventory.
pub(crate) fn run(catalog: &Catalog, project: &Project) -> Outcome<PackSync> {
    let files = list_files(&project.root, &project.state.path)?;
    Ok(catalog.sync(project, &files)?)
}

/// A temp project with one demo file and one doc, synced once with the demo pack.
pub(crate) fn sync_demo_project() -> Outcome<(TempDir, Project, PackSync)> {
    let temp = TempDir::new()?;
    write(temp.path(), "src/a.demo", "one\n");
    write(temp.path(), "docs/guide.md", "# Guide\n");
    let project = build_project(temp.path(), false);
    let first = run(&Catalog::new(read_demo_files())?, &project)?;
    Ok((temp, project, first))
}

/// Write `text` to `path` under `root`, creating its folders.
pub(crate) fn write(root: &Path, path: &str, text: &str) {
    let full = root.join(path);
    let made = full.parent().map(fs::create_dir_all);
    assert!(
        matches!(made, Some(Ok(()))),
        "cannot make the folder of {path:?}"
    );
    assert!(fs::write(&full, text).is_ok(), "cannot write {path:?}");
}

/// The text of `path` under `root`, or an empty text when it cannot be read.
pub(crate) fn read(root: &Path, path: &str) -> String {
    fs::read_to_string(root.join(path)).unwrap_or_default()
}
