use alloc::collections::BTreeMap;
use std::{
    env,
    ffi::{OsStr, OsString},
    path::{Path, PathBuf},
};

/// The variables a worker receives from the host when they are set: the home, temp and cache
/// folders, the proxy and certificate variables, and Tenet's own record, replay and sandbox
/// settings.
const PASSED: &[&str] = &[
    "ALL_PROXY",
    "HOME",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "NODE_EXTRA_CA_CERTS",
    "NODE_USE_ENV_PROXY",
    "NO_PROXY",
    "SSL_CERT_DIR",
    "SSL_CERT_FILE",
    "TEMP",
    "TENET_RECORD",
    "TENET_REPLAY",
    "TENET_SANDBOX",
    "TENET_SANDBOX_IMAGE",
    "TMP",
    "TMPDIR",
    "XDG_CACHE_HOME",
    "all_proxy",
    "http_proxy",
    "https_proxy",
    "no_proxy",
];

/// The variables a worker receives only for a job that may call a model.
const MODEL: &[&str] = &["OPENROUTER_API_KEY", "OPENROUTER_BASE_URL"];

/// The environment of the process that starts workers. A worker never inherits it whole: it
/// receives only the variables the protocol names.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Host {
    vars: BTreeMap<OsString, OsString>,
}

impl Host {
    /// The whole environment of a worker for the project at `root`. It has the model key only
    /// when `include_model_key` is true.
    pub(crate) fn build_worker_environment(
        &self,
        root: &Path,
        include_model_key: bool,
    ) -> Vec<(OsString, OsString)> {
        let names = PASSED
            .iter()
            .chain(MODEL.iter().filter(|_| include_model_key))
            .copied();
        let mut vars: Vec<(OsString, OsString)> = names
            .filter_map(|name| {
                self.read_var(name)
                    .map(|value| (OsString::from(name), value.to_owned()))
            })
            .collect();

        if let Ok(path) = env::join_paths(self.search_path(root)) {
            vars.push((OsString::from("PATH"), path));
        }

        vars
    }

    /// The user cache folder: `XDG_CACHE_HOME`, or else `~/Library/Caches` on macOS and
    /// `~/.cache` elsewhere. Only an absolute folder counts.
    #[inline]
    #[must_use]
    pub fn find_cache_directory(&self) -> Option<PathBuf> {
        let xdg = self.read_var("XDG_CACHE_HOME").map(PathBuf::from);
        let home = self.read_var("HOME").map(PathBuf::from).map(|home| {
            if cfg!(target_os = "macos") {
                home.join("Library").join("Caches")
            } else {
                home.join(".cache")
            }
        });
        xdg.filter(|directory| directory.is_absolute())
            .or_else(|| home.filter(|directory| directory.is_absolute()))
    }

    /// A host with exactly these variables, as a test or an embedding caller sets them.
    #[inline]
    #[must_use]
    pub fn from_vars<Vars, Name, Value>(vars: Vars) -> Self
    where
        Vars: IntoIterator<Item = (Name, Value)>,
        Name: Into<OsString>,
        Value: Into<OsString>,
    {
        Self {
            vars: vars
                .into_iter()
                .map(|(name, value)| (name.into(), value.into()))
                .collect(),
        }
    }

    /// The value of one variable, when it is set.
    fn read_var(&self, name: &str) -> Option<&OsStr> {
        self.vars.get(OsStr::new(name)).map(OsString::as_os_str)
    }

    /// The folders of `PATH` that lie outside the project at `root`, in order. A relative folder
    /// is left out, since it would resolve against the current folder.
    #[inline]
    #[must_use]
    pub fn search_path(&self, root: &Path) -> Vec<PathBuf> {
        let project = resolve_links(root);
        self.read_var("PATH")
            .map(|path| {
                env::split_paths(path)
                    .filter(|folder| {
                        folder.is_absolute() && !resolve_links(folder).starts_with(&project)
                    })
                    .collect()
            })
            .unwrap_or_default()
    }
}

/// `path` with its symbolic links resolved, as far as it exists.
fn resolve_links(path: &Path) -> PathBuf {
    path.ancestors()
        .find_map(|ancestor| {
            let real = ancestor.canonicalize().ok()?;
            let rest = path.strip_prefix(ancestor).ok()?;
            Some(real.join(rest))
        })
        .unwrap_or_else(|| path.to_path_buf())
}
