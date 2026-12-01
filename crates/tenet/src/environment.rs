//! The environment, read once at the start of a run into one value.

#[cfg(test)]
mod tests;

use alloc::collections::BTreeMap;
use std::{
    ffi::{OsStr, OsString},
    path::PathBuf,
};

use tenet_worker::Host;

/// What a run reads from the environment. Nothing else in Tenet's command line reads a variable.
/// An empty variable counts as unset.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct Environment {
    /// The `GITHUB_*` variables of a pull request run.
    pub github: GitHub,
    /// `OPENROUTER_API_KEY` is set. The key itself is passed only to the worker.
    pub has_model_key: bool,
    /// The variables a worker may receive.
    pub host: Host,
    /// The model ids that `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL` and `TENET_EXAMINER_MODEL`
    /// set.
    pub models: Models,
    /// `TENET_REPLAY`, a folder of recorded model turns.
    pub replay: Option<PathBuf>,
    /// How a terminal may be drawn on.
    pub screen: Screen,
    /// `TENET_STATE_DIR`, the state directory in place of `.tenet/` at the project root.
    pub state_directory: Option<PathBuf>,
}

/// The `GITHUB_*` variables of a pull request run, and where to write its rendering.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct GitHub {
    /// `GITHUB_BASE_REF`, the base branch of a pull request.
    pub base_ref: Option<String>,
    /// `TENET_COMMENT_FILE`, where `tenet check` writes the pull request comment.
    pub comment_file: Option<PathBuf>,
    /// `GITHUB_EVENT_NAME`, such as `pull_request`.
    pub event_name: Option<String>,
    /// `GITHUB_EVENT_PATH`, the file that describes the event.
    pub event_path: Option<PathBuf>,
    /// `GITHUB_ACTIONS` is set.
    pub is_actions_run: bool,
    /// `GITHUB_STEP_SUMMARY`, the job summary that `tenet check` appends to.
    pub step_summary: Option<PathBuf>,
}

/// What the environment says about drawing on a terminal.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub(crate) struct Screen {
    /// `NO_COLOR` is set.
    pub has_no_color: bool,
    /// `TERM` is `dumb`, so no line is redrawn.
    pub is_dumb_terminal: bool,
    /// The locale (`LC_ALL`, else `LC_CTYPE`, else `LANG`) names UTF-8.
    pub is_utf8: bool,
}

/// Model ids set in the environment, which outrank `tenet.toml`.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(crate) struct Models {
    pub examiner: Option<String>,
    pub keeper: Option<String>,
    pub lead: Option<String>,
}

impl Environment {
    /// The environment that these variables make.
    pub(crate) fn read<Vars>(vars: Vars) -> Self
    where
        Vars: IntoIterator<Item = (OsString, OsString)>,
    {
        let set_vars: BTreeMap<OsString, OsString> = vars
            .into_iter()
            .filter(|(_, value)| !value.is_empty())
            .collect();
        let text = |name: &str| {
            set_vars
                .get(OsStr::new(name))
                .map(|value| value.to_string_lossy().into_owned())
        };
        let path = |name: &str| set_vars.get(OsStr::new(name)).map(PathBuf::from);
        let set = |name: &str| set_vars.contains_key(OsStr::new(name));
        let locale = text("LC_ALL")
            .or_else(|| text("LC_CTYPE"))
            .or_else(|| text("LANG"))
            .unwrap_or_default()
            .to_ascii_lowercase();
        Self {
            github: GitHub {
                base_ref: text("GITHUB_BASE_REF"),
                comment_file: path("TENET_COMMENT_FILE"),
                event_name: text("GITHUB_EVENT_NAME"),
                event_path: path("GITHUB_EVENT_PATH"),
                is_actions_run: set("GITHUB_ACTIONS"),
                step_summary: path("GITHUB_STEP_SUMMARY"),
            },
            has_model_key: set("OPENROUTER_API_KEY"),
            host: Host::from_vars(set_vars.clone()),
            models: Models {
                examiner: text("TENET_EXAMINER_MODEL"),
                keeper: text("TENET_KEEPER_MODEL"),
                lead: text("TENET_LEAD_MODEL"),
            },
            replay: path("TENET_REPLAY"),
            screen: Screen {
                has_no_color: set("NO_COLOR"),
                is_dumb_terminal: text("TERM").is_some_and(|term| term == "dumb"),
                is_utf8: locale.contains("utf-8") || locale.contains("utf8"),
            },
            state_directory: path("TENET_STATE_DIR"),
        }
    }
}
