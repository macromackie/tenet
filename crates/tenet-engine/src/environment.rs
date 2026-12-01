use std::path::PathBuf;

use tenet_worker::{Asker, Host};

/// What the binary read from the process environment for one command. The engine reads no
/// variable itself.
///
/// `host` is the environment a worker may receive parts of. `has_model_key` tells whether
/// `OPENROUTER_API_KEY` is set. The model ids come from `TENET_KEEPER_MODEL`, `TENET_LEAD_MODEL`
/// and `TENET_EXAMINER_MODEL`, `state_directory` from `TENET_STATE_DIR` and `replay` from
/// `TENET_REPLAY`. `base_ref` is the base of a `GitHub` pull request run. `today` is the date as
/// `YYYY-MM-DD`, and `git_name` the person's git `user.name`. `asker` says whether a person or
/// an agent runs Tenet.
#[derive(Clone, Debug)]
pub struct Environment {
    pub asker: Asker,
    pub base_ref: Option<String>,
    pub examiner_model: Option<String>,
    pub git_name: String,
    pub has_model_key: bool,
    pub host: Host,
    pub keeper_model: Option<String>,
    pub lead_model: Option<String>,
    pub replay: Option<PathBuf>,
    pub state_directory: Option<PathBuf>,
    pub today: String,
}
