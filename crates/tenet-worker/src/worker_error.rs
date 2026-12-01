use std::{io, path::PathBuf, process::ExitStatus};

use crate::{MINIMUM_NODE, NodeVersion};

/// How a worker broke the job protocol. Each is a failure of Tenet, not of the job.
#[derive(Debug, thiserror::Error)]
pub enum Broken {
    #[error("line {line:?} of its output came after its `done` event")]
    AfterDone { line: usize },
    #[error(
        "it exited with {:?}, and a worker exits 0 even when its job fails",
        .status.to_string()
    )]
    Exit { status: ExitStatus },
    #[error("it closed its standard output but did not exit")]
    KeptRunning,
    #[error("it ended with {:?} without a `done` event", .status.to_string())]
    NoDone { status: ExitStatus },
    #[error("line {line:?} of its output is not an event: {problem:#}")]
    NotEvent { line: usize, problem: String },
    #[error("its output could not be read after line {line:?}: {source:#}")]
    Read { line: usize, source: io::Error },
    #[error("line {line:?} is a second `done` event")]
    SecondDone { line: usize },
    #[error("line {line:?} of its output is longer than {limit_bytes:?} bytes")]
    TooLong { limit_bytes: u64, line: usize },
}

/// Why a job could not run to its end. Each is a failure of Tenet, and each message says what
/// failed, where, and what to do.
#[derive(Debug, thiserror::Error)]
pub enum WorkerError {
    #[error(
        "the Tenet worker {script:?} broke the job protocol: {problem:#}. The last lines of its \
         standard error: {:#}",
        describe_stderr(.stderr)
    )]
    Broken {
        problem: Broken,
        script: PathBuf,
        stderr: String,
    },
    #[error(
        "no user cache folder holds the Tenet worker. Set `HOME` or `XDG_CACHE_HOME` to a folder \
         outside the project"
    )]
    NoCache,
    #[error(
        "no `node` is on `PATH` outside the project, and Tenet needs Node {minimum:?} or later. \
         Install Node {minimum:?} or later from https://nodejs.org and put it on `PATH`",
        minimum = MINIMUM_NODE.to_string()
    )]
    NodeMissing,
    #[error(
        "the Node at {path:?} is version {:?}, and Tenet needs Node {minimum:?} or later. Install \
         Node {minimum:?} or later from https://nodejs.org and put it first on `PATH`",
        .found.to_string(),
        minimum = MINIMUM_NODE.to_string()
    )]
    NodeTooOld { found: NodeVersion, path: PathBuf },
    #[error(
        "the version of the Node at {path:?} could not be read: {problem:#}. Install Node \
         {minimum:?} or later from https://nodejs.org and put it first on `PATH`",
        minimum = MINIMUM_NODE.to_string()
    )]
    NodeUnreadable { path: PathBuf, problem: String },
    #[error("the {job:?} request for the Tenet worker could not be encoded: {problem:#}")]
    Request { job: &'static str, problem: String },
    #[error("the Tenet worker could not start with {node:?}: {source:#}")]
    Spawn { node: PathBuf, source: io::Error },
    #[error(
        "the Tenet worker could not be staged at {path:?}: {source:#}. Check that the folder is \
         writable"
    )]
    Stage { path: PathBuf, source: io::Error },
}

/// The last lines of a worker's standard error on their own lines, or `none`.
fn describe_stderr(stderr: &str) -> String {
    if stderr.is_empty() {
        "none".to_owned()
    } else {
        format!("\n{stderr}")
    }
}
