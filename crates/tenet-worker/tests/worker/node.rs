//! Node is found on `PATH` outside the project and must be new enough.

use core::{error::Error, iter};
use std::{
    env,
    ffi::OsString,
    fs,
    io::ErrorKind,
    os::unix::fs::PermissionsExt as _,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
};

use tenet_worker::{Host, MINIMUM_NODE, NodeVersion, WorkerError, find_node};

use crate::settings;

/// Writes an executable `node` in `folder` that prints `version`.
fn write_fake_node(folder: &Path, version: &str) -> Result<PathBuf, Box<dyn Error>> {
    fs::create_dir_all(folder)?;
    let path = folder.join("node");
    fs::write(&path, format!("#!/bin/sh\necho {version}\n"))?;
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755))?;
    await_runnable(&path)?;
    Ok(path)
}

/// Waits until `path` can be run. A test thread that forked while the script was open for writing
/// keeps it busy until that child starts its own program, and running a busy file fails.
fn await_runnable(path: &Path) -> Result<(), Box<dyn Error>> {
    loop {
        match Command::new(path).stdout(Stdio::null()).status() {
            Ok(_) => return Ok(()),
            Err(error) if error.kind() == ErrorKind::ExecutableFileBusy => thread::yield_now(),
            Err(error) => return Err(error.into()),
        }
    }
}

/// A host whose `PATH` is `folders` followed by this process's `PATH`.
fn build_host_before(folders: &[PathBuf]) -> Result<Host, Box<dyn Error>> {
    let inherited = settings::read_path().unwrap_or_default();
    let path = env::join_paths(folders.iter().cloned().chain(env::split_paths(&inherited)))?;
    Ok(Host::from_vars(
        settings::read_variables()
            .filter(|(name, _)| name != "PATH")
            .chain(iter::once((OsString::from("PATH"), path))),
    ))
}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// The installed Node is found and is at least 22.19.
#[tokio::test]
async fn the_installed_node_is_found() {
    let root = tempfile::tempdir().unwrap();
    let node = find_node(&settings::read_host(), root.path())
        .await
        .unwrap();
    assert!(node.version >= MINIMUM_NODE, "{node:?}");
    assert!(!node.path.starts_with(root.path()), "{node:?}");
}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// A missing Node is an error that says what to install.
#[tokio::test]
async fn a_missing_node_says_what_to_install() {
    let root = tempfile::tempdir().unwrap();
    let host = Host::from_vars([("PATH", "")]);
    let error = find_node(&host, root.path()).await.unwrap_err();
    assert!(matches!(error, WorkerError::NodeMissing), "{error:?}");
    let message = error.to_string();
    assert!(
        message.contains("Install Node \"22.19\" or later"),
        "{message:?}"
    );
}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// A Node older than 22.19 is an error that names it and says what to install.
#[tokio::test]
async fn an_old_node_says_what_to_install() {
    let root = tempfile::tempdir().unwrap();
    let tools = tempfile::tempdir().unwrap();
    let old = write_fake_node(&tools.path().join("bin"), "v22.18.9").unwrap();
    let error = find_node(
        &build_host_before(&[tools.path().join("bin")]).unwrap(),
        root.path(),
    )
    .await
    .unwrap_err();
    let message = error.to_string();
    assert!(matches!(error, WorkerError::NodeTooOld { .. }), "{error:?}");
    assert!(message.contains("22.18.9"), "{message:?}");
    assert!(message.contains(&*old.to_string_lossy()), "{message:?}");
    assert!(
        message.contains("Install Node \"22.19\" or later"),
        "{message:?}"
    );
}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// A `node` inside the project is never used, even when it comes first on `PATH`.
#[tokio::test]
async fn a_node_inside_the_project_is_skipped() {
    let root = tempfile::tempdir().unwrap();
    let planted = root.path().join("bin");
    let _fake = write_fake_node(&planted, "v99.0.0").unwrap();
    let node = find_node(&build_host_before(&[planted]).unwrap(), root.path())
        .await
        .unwrap();
    assert!(!node.path.starts_with(root.path()), "{node:?}");
    assert!(
        node.version < NodeVersion::parse("v99.0.0").unwrap(),
        "{node:?}"
    );
}

/// Covers `worker-protocol: the-worker-receives-the-model-key-only-for-a-job-that-may-call-a`.
///
/// Versions compare by number, and text that is not a version is refused.
#[test]
fn versions_parse_and_compare() {
    let parsed = |text: &str| NodeVersion::parse(text).unwrap();
    assert_eq!(parsed("v22.19.0\n"), MINIMUM_NODE);
    assert!(parsed("v22.18.9") < MINIMUM_NODE);
    assert!(parsed("v22.20.0") > MINIMUM_NODE);
    assert!(parsed("v23.0.0-nightly") > MINIMUM_NODE);
    assert!(parsed("v100.1.1") > MINIMUM_NODE);
    assert_eq!(NodeVersion::parse("node"), None);
    assert_eq!(NodeVersion::parse("v22"), None);
    assert_eq!(MINIMUM_NODE.to_string(), "22.19");
}
