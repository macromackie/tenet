//! Each fixture stream reaches the caller, the worker reads one request line, and input stays open
//! until a cancel.

use core::time::Duration;

use tenet_worker::{ErrorCode, Event, Request};
use tokio::time::timeout;

use crate::{
    fixtures::read_folder,
    workers::{build_host_with, drain, request, run, start, start_worker},
};

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// Each event of a replayed fixture reaches the caller, in order, and the job then ends cleanly.
#[tokio::test]
async fn every_fixture_stream_reaches_the_caller_in_order() {
    let root = tempfile::tempdir().unwrap();

    for (path, text) in read_folder("events").unwrap() {
        let replay = path.clone().into_os_string();
        let host = build_host_with(&[("TENET_REPLAY", &replay)]);
        let mut job = start_worker("replay.mjs", host, root.path())
            .await
            .unwrap()
            .start(&request(root.path()).unwrap())
            .unwrap();
        let (events, error) = drain(&mut job).await;
        assert!(error.is_none(), "{:?}: {error:?}", path.display());
        let expected: Vec<Event> = text
            .lines()
            .map(|line| Event::from_line(line).unwrap())
            .collect();
        assert_eq!(events, expected, "{:?}", path.display());
        assert!(
            matches!(job.read_next_event().await, Ok(None)),
            "an ended job stays ended"
        );
    }
}

/// Covers `worker-protocol: the-cli-starts-one-worker-process-for-each-job-and-writes-one`.
///
/// The worker reads exactly the request, as one JSON line.
#[tokio::test]
async fn the_worker_reads_the_request_as_one_line() {
    let root = tempfile::tempdir().unwrap();
    let (events, error) = run("echo.mjs", root.path()).await.unwrap();
    assert!(error.is_none(), "{error:?}");
    let Some(Event::Progress(echoed)) = events.first() else {
        assert_unreachable_event(&events);

        return;
    };
    let sent = request(root.path()).unwrap();
    assert_eq!(Request::from_json(&echoed.text).unwrap(), sent);
    assert_eq!(format!("{}\n", echoed.text), sent.to_line().unwrap());
}

/// Fails the test with the events that arrived.
fn assert_unreachable_event(events: &[Event]) {
    assert!(events.is_empty(), "unexpected events: {events:?}");
    assert!(!events.is_empty(), "no events arrived");
}

/// Covers `worker-protocol: the-cli-starts-one-worker-process-for-each-job-and-writes-one`.
/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
///
/// Events arrive while the worker runs, standard input stays open after the request, and a cancel
/// closes it, so the worker ends the job as cancelled.
#[tokio::test]
async fn input_stays_open_until_the_job_is_cancelled() {
    let root = tempfile::tempdir().unwrap();
    let mut job = start("wait.mjs", root.path()).await.unwrap();
    let first = job.read_next_event().await.unwrap();
    assert!(matches!(first, Some(Event::Progress(_))), "{first:?}");
    let quiet = timeout(Duration::from_millis(300), job.read_next_event()).await;
    assert!(
        quiet.is_err(),
        "the worker still waits for its input to close: {quiet:?}"
    );
    let rest = job.cancel().await.unwrap();
    let [Event::Done(done)] = rest.as_slice() else {
        assert_unreachable_event(&rest);

        return;
    };
    assert!(!done.is_ok);
    assert_eq!(
        done.error.as_ref().map(|error| error.code),
        Some(ErrorCode::Cancelled)
    );
    assert!(matches!(job.read_next_event().await, Ok(None)));
}
