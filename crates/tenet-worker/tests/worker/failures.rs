//! A worker that breaks the protocol, exits nonzero or dies breaks the job.

use core::time::Duration;

use tenet_worker::{Broken, Event, WorkerError};
use tokio::time::Instant;

use crate::workers::run;

/// The problem of a broken worker, or `None` for any other result.
const fn find_broken(error: Option<&WorkerError>) -> Option<&Broken> {
    match error {
        Some(WorkerError::Broken { problem, .. }) => Some(problem),
        Some(_) | None => None,
    }
}

/// The standard error tail of a broken worker.
fn read_stderr(error: Option<&WorkerError>) -> &str {
    match error {
        Some(WorkerError::Broken { stderr, .. }) => stderr,
        Some(_) | None => "",
    }
}

/// Covers `worker-protocol: a-job-that-fails-ends-with-done-and-ok-false-and-the-worker`.
///
/// A line that is not an event is a located failure with the tail of standard error, and the
/// worker is killed.
#[tokio::test]
async fn a_line_that_is_not_an_event_breaks_the_job() {
    let root = tempfile::tempdir().unwrap();
    let started = Instant::now();
    let (events, error) = run("garbage.mjs", root.path()).await.unwrap();
    assert!(events.is_empty(), "{events:?}");
    assert!(
        matches!(
            find_broken(error.as_ref()),
            Some(Broken::NotEvent { line: 1, .. })
        ),
        "{error:?}"
    );
    assert!(
        read_stderr(error.as_ref()).contains("garbage worker started"),
        "{error:?}"
    );
    let message = error.map(|failure| failure.to_string()).unwrap_or_default();
    assert!(
        message.contains("garbage.mjs"),
        "names the worker: {message:?}"
    );
    assert!(message.contains("line 1"), "names the line: {message:?}");
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "the running worker was killed"
    );
}

/// Covers `worker-protocol: a-job-that-fails-ends-with-done-and-ok-false-and-the-worker`.
///
/// A worker that exits 0 without `done` broke the protocol.
#[tokio::test]
async fn a_worker_without_done_breaks_the_job() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("no-done.mjs", root.path()).await.unwrap();
    assert_eq!(events.len(), 1, "{events:?}");
    assert!(
        matches!(find_broken(error.as_ref()), Some(Broken::NoDone { .. })),
        "{error:?}"
    );
}

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// Exactly one `done`: a second one is refused.
#[tokio::test]
async fn a_second_done_breaks_the_job() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("two-done.mjs", root.path()).await.unwrap();
    assert!(matches!(events.as_slice(), [Event::Done(_)]), "{events:?}");
    let problem = find_broken(error.as_ref());
    assert!(
        matches!(problem, Some(Broken::SecondDone { line: 2 })),
        "{error:?}"
    );
}

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// Nothing may follow `done`.
#[tokio::test]
async fn an_event_after_done_breaks_the_job() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("after-done.mjs", root.path()).await.unwrap();
    assert!(matches!(events.as_slice(), [Event::Done(_)]), "{events:?}");
    let problem = find_broken(error.as_ref());
    assert!(
        matches!(problem, Some(Broken::AfterDone { line: 2 })),
        "{error:?}"
    );
}

/// Covers `worker-protocol: a-job-that-fails-ends-with-done-and-ok-false-and-the-worker`.
///
/// A worker that exits 1, even after `done`, broke; the error carries the last lines of its
/// standard error.
#[tokio::test]
async fn a_nonzero_exit_breaks_the_job_with_the_stderr_tail() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("crash.mjs", root.path()).await.unwrap();
    assert!(matches!(events.as_slice(), [Event::Done(_)]), "{events:?}");
    let Some(Broken::Exit { status }) = find_broken(error.as_ref()) else {
        assert!(error.is_none(), "{error:?}");
        assert!(error.is_some(), "a nonzero exit is an error");

        return;
    };
    assert_eq!(status.code(), Some(1_i32));
    let stderr = read_stderr(error.as_ref());
    assert!(stderr.ends_with("crash line 30"), "{stderr:?}");
    assert!(
        !stderr.contains("crash line 1\n"),
        "only the tail is kept: {stderr:?}"
    );
    assert_eq!(stderr.lines().count(), 20, "{stderr:?}");
}

/// Covers `worker-protocol: a-job-that-fails-ends-with-done-and-ok-false-and-the-worker`.
///
/// A worker that dies breaks the job.
#[tokio::test]
async fn a_worker_that_dies_breaks_the_job() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("dies.mjs", root.path()).await.unwrap();
    assert_eq!(events.len(), 1, "{events:?}");
    assert!(
        matches!(find_broken(error.as_ref()), Some(Broken::Exit { .. })),
        "{error:?}"
    );
    assert!(
        read_stderr(error.as_ref()).contains("dying now"),
        "{error:?}"
    );
}
