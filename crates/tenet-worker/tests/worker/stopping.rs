//! A cancelled or dropped job leaves no process running.

use core::time::Duration;
use std::fs;

use tenet_worker::Event;
use tokio::{task, time::Instant};

use crate::workers::{self, start};

/// Tells whether the process `pid` has ended. A zombie that waits for its parent has ended.
#[cfg(target_os = "linux")]
fn has_ended(pid: u64) -> bool {
    fs::read_to_string(format!("/proc/{pid}/stat")).map_or(true, |stat| {
        stat.rsplit_once(") ")
            .is_some_and(|(_, rest)| rest.starts_with('Z'))
    })
}

/// How long a killed process may take to be gone.
const END_WAIT: Duration = Duration::from_secs(5);

/// Waits until the process `pid` has ended, at most [`END_WAIT`], and tells whether it did.
#[cfg(target_os = "linux")]
async fn has_ended_in_time(pid: u64) -> bool {
    let started = Instant::now();

    while !has_ended(pid) {
        if started.elapsed() >= END_WAIT {
            return false;
        }

        task::yield_now().await;
    }

    true
}

/// The two process ids the stubborn worker reports.
#[cfg(target_os = "linux")]
fn process_ids(event: Option<&Event>) -> (u64, u64) {
    let Some(Event::Progress(progress)) = event else {
        return (0, 0);
    };
    let ids: serde_json::Value = serde_json::from_str(&progress.text).unwrap_or_default();
    let read = |key: &str| {
        ids.get(key)
            .and_then(serde_json::Value::as_u64)
            .unwrap_or(0)
    };
    (read("worker"), read("child"))
}

/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
///
/// A worker that ignores its input closing is killed after the grace period, with every process it
/// started.
#[cfg(target_os = "linux")]
#[tokio::test]
async fn cancel_kills_a_worker_that_does_not_stop() {
    let root = tempfile::tempdir().unwrap();
    let mut job = start("stubborn.mjs", root.path()).await.unwrap();
    let first = job.read_next_event().await.unwrap();
    let (worker_pid, child_pid) = process_ids(first.as_ref());
    assert!(worker_pid > 0, "{first:?}");
    assert!(child_pid > 0, "{first:?}");
    let started = Instant::now();
    let rest = job.cancel().await.unwrap();
    assert!(rest.is_empty(), "{rest:?}");
    assert!(
        started.elapsed() >= workers::GRACE,
        "the worker had its grace period"
    );
    assert!(
        started.elapsed() < Duration::from_secs(5),
        "then it was killed"
    );
    assert!(has_ended_in_time(worker_pid).await, "the worker is gone");
    assert!(
        has_ended_in_time(child_pid).await,
        "the process it started is gone"
    );
}

/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
///
/// Dropping a running job leaves nothing running.
#[cfg(target_os = "linux")]
#[tokio::test]
async fn dropping_a_job_kills_its_processes() {
    let root = tempfile::tempdir().unwrap();
    let mut job = start("stubborn.mjs", root.path()).await.unwrap();
    let (worker_pid, child_pid) = process_ids(job.read_next_event().await.unwrap().as_ref());
    drop(job);
    assert!(has_ended_in_time(worker_pid).await, "the worker is gone");
    assert!(
        has_ended_in_time(child_pid).await,
        "the process it started is gone"
    );
}
