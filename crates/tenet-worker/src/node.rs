use std::{
    path::{Path, PathBuf},
    process::Stdio,
};

use tokio::process::Command;

use crate::{Host, MINIMUM_NODE, NodeVersion, WorkerError};

/// A Node executable that is new enough to run the worker.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Node {
    pub path: PathBuf,
    pub version: NodeVersion,
}

/// Finds the first `node` on `PATH` outside the project at `root`, and checks that it is at
/// least [`MINIMUM_NODE`].
#[inline]
pub async fn find_node(host: &Host, root: &Path) -> Result<Node, WorkerError> {
    let project = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let path = host
        .search_path(root)
        .iter()
        .map(|folder| folder.join("node"))
        .find(|candidate| {
            candidate
                .canonicalize()
                .is_ok_and(|real| real.is_file() && !real.starts_with(&project))
        })
        .ok_or(WorkerError::NodeMissing)?;
    let version = read_version(host, root, &path).await?;

    if version < MINIMUM_NODE {
        return Err(WorkerError::NodeTooOld {
            found: version,
            path,
        });
    }

    Ok(Node { path, version })
}

/// Runs `node --version` with the environment a worker would get.
async fn read_version(host: &Host, root: &Path, path: &Path) -> Result<NodeVersion, WorkerError> {
    let unreadable = |problem: String| {
        WorkerError::NodeUnreadable {
            path: path.to_path_buf(),
            problem,
        }
    };
    let output = Command::new(path)
        .arg("--version")
        .env_clear()
        .envs(host.build_worker_environment(root, false))
        .current_dir(path.parent().unwrap_or(path))
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|error| unreadable(error.to_string()))?;
    let text = String::from_utf8_lossy(&output.stdout);
    NodeVersion::parse(&text).ok_or_else(|| unreadable(format!("it printed {:?}", text.trim())))
}
