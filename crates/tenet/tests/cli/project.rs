//! A temp project and a folder outside it, with a stand-in `node` that tells whether a worker
//! started.

use alloc::collections::BTreeMap;
use core::{error::Error, iter};
use std::{
    env,
    ffi::OsString,
    fs,
    io,
    os::unix::fs::PermissionsExt as _,
    path::PathBuf,
    process::Output,
};

use tempfile::TempDir;

use crate::{run_tenet_with, settings};

/// The contract every fixture project holds: one observed clause and one stated clause.
pub(crate) const REFUNDS: &str = "---\nname: refunds\ndescription: What must stay true of \
                                  refunds.\ngoverns: src/**\n---\n\n# refunds\n\n## An empty \
                                  batch returns an empty result.\n\nObserved.\n\n## A refund is \
                                  never negative.\n\nStated by Ada on 2026-11-01.\n";

/// The folder of the refunds contract.
pub(crate) const FOLDER: &str = ".contracts/refunds";

/// The open question the keeper of refunds asked about its observed clause, as the
/// contract-format spec shows it.
pub(crate) const QUESTIONS: &str = r#"{
  "schema": "tenet.questions/1",
  "questions": [
    {
      "id": "q-3fa9c1d2",
      "clause": "an-empty-batch-returns-an-empty-result",
      "kind": "behavior_change",
      "asked_by": "keeper",
      "text": "export() used to return [] for an empty input. It now throws EmptyInput.",
      "options": [
        {
          "key": "y",
          "label": "intended: update the clause",
          "effect": { "do": "state", "sentence": "An empty batch throws EmptyInput." }
        },
        {
          "key": "n",
          "label": "not intended: restore the old behavior",
          "effect": { "do": "fix" }
        }
      ]
    }
  ]
}
"#;

/// A temp project, and a folder outside it for the home, the cache and the stand-in `node`.
pub(crate) struct Fixture {
    pub outside: TempDir,
    pub project: TempDir,
}

impl Fixture {
    /// An empty project.
    pub(crate) fn create_empty() -> Result<Self, Box<dyn Error>> {
        let fixture = Self {
            outside: tempfile::tempdir()?,
            project: tempfile::tempdir()?,
        };
        let marker = fixture.find_marker();
        let script = format!(
            "#!/bin/sh\necho started >> '{}'\nexit 1\n",
            marker.display()
        );
        let node = fixture.outside.path().join("bin/node");
        fs::create_dir_all(fixture.outside.path().join("bin"))?;
        fs::write(&node, script)?;
        fs::set_permissions(&node, fs::Permissions::from_mode(0o755))?;
        Ok(fixture)
    }

    /// The project with the refunds contract and a source file, and no receipt.
    pub(crate) fn create_refunds() -> Result<Self, Box<dyn Error>> {
        let fixture = Self::create_empty()?;
        fixture.write(&format!("{FOLDER}/CONTRACT.md"), REFUNDS)?;
        fixture.write("src/export.ts", "export const empty = [];\n")?;
        Ok(fixture)
    }

    /// The file the stand-in `node` appends to whenever it runs.
    fn find_marker(&self) -> PathBuf {
        self.outside.path().join("node-started")
    }

    /// Whether anything ran the stand-in `node`.
    pub(crate) fn has_node_started(&self) -> bool {
        self.find_marker().exists()
    }

    /// Read a project file.
    pub(crate) fn read(&self, path: &str) -> io::Result<String> {
        fs::read_to_string(self.project.path().join(path))
    }

    /// Run the binary in the project, with the stand-in `node` first on `PATH`.
    pub(crate) fn run(&self, arguments: &[&str]) -> Result<Output, Box<dyn Error>> {
        let found = settings::read_path();
        let folders = iter::once(self.outside.path().join("bin")).chain(env::split_paths(&found));
        let path: OsString = env::join_paths(folders)?;
        Ok(run_tenet_with(
            self.project.path(),
            arguments,
            &path,
            self.outside.path(),
        )?)
    }

    /// Every file under the project and its bytes.
    pub(crate) fn take_snapshot(&self) -> io::Result<BTreeMap<PathBuf, Vec<u8>>> {
        let mut files = BTreeMap::new();
        let mut folders = vec![self.project.path().to_path_buf()];

        while let Some(folder) = folders.pop() {
            let found: Vec<PathBuf> = fs::read_dir(&folder)?
                .map(|entry| entry.map(|one| one.path()))
                .collect::<io::Result<_>>()?;
            let (inner, plain): (Vec<PathBuf>, Vec<PathBuf>) =
                found.into_iter().partition(|path| path.is_dir());
            folders.extend(inner);

            for path in plain {
                let bytes = fs::read(&path)?;
                drop(files.insert(path, bytes));
            }
        }

        Ok(files)
    }

    /// Write a project file, with its folders.
    pub(crate) fn write(&self, path: &str, contents: &str) -> io::Result<()> {
        let file = self.project.path().join(path);

        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }

        fs::write(file, contents)
    }
}
