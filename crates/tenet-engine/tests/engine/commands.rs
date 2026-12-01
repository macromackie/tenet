//! A cancelled command, Tenet's own failure and the home screen.

use std::{fs, os::unix::fs::PermissionsExt as _};

use serde_json::json;
use tenet_contracts::Reason;
use tenet_engine::{Cancel, Update};

use crate::{
    fix::build_violated_project,
    support::{Fixture, Options, WORKER, build_done_event, build_quiet_listener, keep_going},
};

const FOLDER: &str = "billing/.contracts/refunds";
const SENTENCE: &str = "A refund never exceeds its charge.";

/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
///
/// Cancelling stops the worker, the contract it wrote first is kept, and the report says so.
#[tokio::test]
async fn a_cancelled_command_keeps_what_finished() {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "floor\n");
    let create = json!({"event": "contract", "name": "refunds", "change": {"create": {
        "name": "refunds", "dir": FOLDER, "description": "Refunds.", "governs": ["src/**"], "title": "Refunds",
        "clauses": []}}});
    fixture.write_events(&[
        create,
        json!({"event": "progress", "text": "drafting"}),
        json!("wait"),
    ]);
    let cancel = Cancel::new();
    let handle = cancel.clone();
    let mut sink = build_cancel_on_progress(handle);
    let report = fixture
        .build_engine(Options::default())
        .scan(&[], true, Vec::new(), &mut sink, &cancel)
        .await;
    assert!(cancel.is_cancelled(), "the handle is cancelled");
    assert!(
        fixture
            .find_root()
            .join(FOLDER)
            .join("CONTRACT.md")
            .is_file(),
        "the finished contract is lost"
    );
    assert!(
        report
            .notices
            .iter()
            .any(|notice| notice.contains("cancelled")),
        "{report:?}"
    );
    assert!(report.failure.is_none(), "{report:?}");
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
///
/// A job that fails, a worker that breaks the protocol and a missing Node each become one
/// failure with a code, a message and the next step, never a backtrace.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[expect(
    clippy::panic,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
#[tokio::test]
async fn tenet_s_own_failures_are_one_message_with_a_next_step() {
    let fixture = build_violated_project(Options::default()).await;
    fixture.write("billing/src/refund.ts", "changed\n");
    let failed = json!({"event": "done", "ok": false, "cost_usd": 0.0, "requests": 0,
        "error": {"code": "sandbox_unavailable", "message": "The sandbox could not start."}});
    let cases = [
        (vec![failed], Options::default(), "sandbox_unavailable"),
        (vec![json!("exit 1")], Options::default(), "worker_broken"),
        (
            vec![build_done_event()],
            Options {
                has_empty_path: true,
                ..Options::default()
            },
            "node_missing",
        ),
    ];

    for (events, options, code) in cases {
        fixture.write_events(&events);
        let report = fixture
            .build_engine(options)
            .check(&[], true, &mut build_quiet_listener(), &keep_going())
            .await;
        let failure = report
            .failure
            .as_ref()
            .unwrap_or_else(|| panic!("{code:?}: {report:?}"));
        assert_eq!(failure.code, code, "{failure:?}");
        assert!(failure.help.is_some(), "{failure:?}");
        assert!(!failure.message.contains("Backtrace"), "{failure:?}");
        assert!(!failure.message.contains("Caused by"), "{failure:?}");
        assert_eq!(tenet_report::exit_code(&report), 3, "{code:?}");
    }
}

/// Covers `contract-format: a-malformed-contract-is-reported-with-its-path-and-line-and-no`.
///
/// A malformed contract is the report's located failure, and the other contract still runs.
#[tokio::test]
async fn a_malformed_contract_fails_and_the_others_still_run() {
    let fixture = Fixture::new();
    fixture.write("api/src/client.ts", "client\n");
    fixture.write(
        "api/.contracts/broken/CONTRACT.md",
        "---\nname: broken\ngovern: src/**\n---\n\n# Broken\n",
    );
    fixture.write_contract(
        "billing/.contracts/billing",
        "src/**",
        &[(SENTENCE, "Observed.")],
    );
    let report = fixture
        .build_engine(Options::default())
        .check(&[], true, &mut build_quiet_listener(), &keep_going())
        .await;
    let failure = report.failure.as_ref().unwrap();
    assert_eq!(failure.code, "document", "{failure:?}");
    assert_eq!(
        failure
            .document
            .as_ref()
            .map(|problem| problem.path.as_str()),
        Some("api/.contracts/broken/CONTRACT.md"),
        "{failure:?}"
    );
    let reasons: Vec<Option<Reason>> = report
        .contracts
        .iter()
        .flat_map(|found| &found.clauses)
        .map(|found| found.reason)
        .collect();
    assert_eq!(reasons, [Some(Reason::NotExamined)], "{report:?}");
}

/// Covers `commands: tenet-with-no-arguments-calls-no-model-starts-no-worker-and`.
///
/// Opening the project and drawing the home screen run no process, even a `node` on PATH, and
/// change no file. Without Node, the screen says so.
#[test]
fn home_starts_no_process_and_changes_no_file() {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "floor\n");
    fixture.write_contract(
        FOLDER,
        "src/**",
        &[(SENTENCE, "Stated by @macromackie on 2026-11-30.")],
    );
    fixture.write_receipt(FOLDER, &[(SENTENCE, "script")]);
    let bin = fixture.outside.path().join("bin");
    fs::create_dir_all(&bin).unwrap();
    let marker = fixture.outside.path().join("ran");
    let node = bin.join("node");
    fs::write(&node, format!("#!/bin/sh\ntouch {}\n", marker.display())).unwrap();
    fs::set_permissions(&node, fs::Permissions::from_mode(0o755)).unwrap();
    let mut environment = fixture.build_environment(Options {
        has_empty_path: true,
        ..Options::default()
    });
    environment.host = tenet_worker::Host::from_vars([("PATH", bin.as_os_str())]);
    let before = fixture.take_snapshot();
    let engine = tenet_engine::Engine::open(fixture.find_root(), false, None, WORKER, environment);
    let report = engine.run_home();
    assert!(!marker.exists(), "a process ran");
    assert_eq!(fixture.take_snapshot(), before, "a file changed");
    assert_eq!(report.project.contracts, 1, "{report:?}");
    assert!(
        !report.notices.iter().any(|notice| notice.contains("Node")),
        "{report:?}"
    );
    let bare = fixture
        .build_engine(Options {
            has_empty_path: true,
            ..Options::default()
        })
        .run_home();
    assert!(
        bare.notices.iter().any(|notice| notice.contains("Node")),
        "{bare:?}"
    );
    assert!(fixture.request().is_none(), "a worker ran");
}

/// A sink that cancels `handle` at the first progress update.
fn build_cancel_on_progress(handle: Cancel) -> impl FnMut(Update) + Send {
    move |update: Update| {
        if matches!(update, Update::Progress(_)) {
            handle.cancel();
        }
    }
}
