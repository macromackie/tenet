//! Starts the fake workers in `tests/workers/` with the Node this crate finds.

use core::{error::Error, time::Duration};
use std::{
    env,
    ffi::OsString,
    path::{Path, PathBuf},
};

use tenet_worker::{Event, Host, Request, RunningJob, Worker, WorkerError, find_node};

use crate::{fixtures::read_fixture, settings};

/// A short grace period, so the tests that kill a worker stay fast.
pub(crate) const GRACE: Duration = Duration::from_millis(400);

/// The path of one fake worker.
pub(crate) fn find_script(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/workers")
        .join(name)
}

/// This process's environment with `extra` set as well.
pub(crate) fn build_host_with(extra: &[(&str, &OsString)]) -> Host {
    let added = extra
        .iter()
        .map(|&(name, value)| (OsString::from(name), value.clone()));
    Host::from_vars(settings::read_variables().chain(added))
}

/// A worker that runs the fake `name` for a project at `root`.
pub(crate) async fn start_worker(
    name: &str,
    host: Host,
    root: &Path,
) -> Result<Worker, Box<dyn Error>> {
    let node = find_node(&settings::read_host(), root).await?;
    Ok(Worker {
        grace: GRACE,
        host,
        node,
        script: find_script(name),
    })
}

/// The `check` request of the fixtures, for a project at `root`.
pub(crate) fn request(root: &Path) -> Result<Request, Box<dyn Error>> {
    let mut request = Request::from_json(&read_fixture("requests", "check.json")?)?;
    request.root = root.to_path_buf();
    request.state_directory = root.join(".tenet");
    Ok(request)
}

/// Reads every event of `job` until it ends or fails.
pub(crate) async fn drain(job: &mut RunningJob) -> (Vec<Event>, Option<WorkerError>) {
    let mut events = Vec::new();

    loop {
        match job.read_next_event().await {
            Ok(Some(event)) => events.push(event),
            Ok(None) => return (events, None),
            Err(error) => return (events, Some(error)),
        }
    }
}

/// Starts the fake `name` on the `check` request.
pub(crate) async fn start(name: &str, root: &Path) -> Result<RunningJob, Box<dyn Error>> {
    let worker = start_worker(name, settings::read_host(), root).await?;
    Ok(worker.start(&request(root)?)?)
}

/// Runs the fake `name` on the `check` request and reads it to its end.
pub(crate) async fn run(
    name: &str,
    root: &Path,
) -> Result<(Vec<Event>, Option<WorkerError>), Box<dyn Error>> {
    let mut job = start(name, root).await?;
    Ok(drain(&mut job).await)
}
