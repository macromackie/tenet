use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::{CONTRACTS_DIRECTORY, Problem};

/// The name of the state directory at the project root, when no other path is configured.
pub const STATE_DIRECTORY: &str = ".tenet";

/// The `.gitignore` the state directory holds, which hides the whole folder from git.
const IGNORE_ALL: &str = "*\n";

/// The project's state directory and the paths of its layout. Everything in it is local and
/// safe to delete. The verdict cache's format belongs to the engine; this names only its path.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StateDirectory {
    pub path: PathBuf,
}

impl StateDirectory {
    /// The folder of the saved conversation of the keeper of `contract`.
    #[inline]
    #[must_use]
    pub fn build_keeper_path(&self, contract: &str) -> PathBuf {
        self.path.join("keepers").join(contract)
    }

    /// The folder of a private contract: `private/<scope>/.contracts/<name>/`. `scope` is
    /// relative to the project root and empty for the root.
    #[inline]
    #[must_use]
    pub fn build_private_contract_path(&self, scope: &str, name: &str) -> PathBuf {
        let base = if scope.is_empty() {
            self.build_private_path()
        } else {
            self.build_private_path().join(scope)
        };
        base.join(CONTRACTS_DIRECTORY).join(name)
    }

    /// The folder that mirrors every contract folder with `--private`.
    #[inline]
    #[must_use]
    pub fn build_private_path(&self) -> PathBuf {
        self.path.join("private")
    }

    /// The verdict cache, one line per clause verdict.
    #[inline]
    #[must_use]
    pub fn build_verdicts_path(&self) -> PathBuf {
        self.path.join("verdicts.jsonl")
    }

    /// Create the state directory when it is missing, with a `.gitignore` that ignores
    /// everything in it, so local state never shows in the project's git status. An existing
    /// `.gitignore` is left as it is. Fails with a problem naming the state directory when it
    /// cannot be created or written.
    #[inline]
    pub fn prepare(&self) -> Result<(), Problem> {
        let shown = self.path.display().to_string();
        fs::create_dir_all(&self.path).map_err(|error| Problem::from_io(&shown, &error))?;
        let ignore = self.path.join(".gitignore");

        if ignore.exists() {
            return Ok(());
        }

        fs::write(&ignore, IGNORE_ALL).map_err(|error| Problem::from_io(&shown, &error))
    }

    /// The state directory of the project at `root`: `configured`, which the caller reads from
    /// `TENET_STATE_DIR` and which is relative to `root` unless absolute, else `.tenet/`.
    #[inline]
    #[must_use]
    pub fn resolve(root: &Path, configured: Option<&Path>) -> Self {
        Self {
            path: configured.map_or_else(|| root.join(STATE_DIRECTORY), |path| root.join(path)),
        }
    }

    /// The durable state of the lead run `run`, so a killed run resumes.
    #[inline]
    #[must_use]
    pub fn run(&self, run: &str) -> PathBuf {
        self.path.join("runs").join(run)
    }
}
