//! Each verb's operation, review, the pull request files and the command line itself.

use std::{fs, path::PathBuf};

use tenet_contracts::State;
use tenet_report::{Command, NoSources, render_json, render_pull_request, render_terminal};

use super::{
    PLAIN,
    build_scripted,
    build_session,
    build_terminals,
    execute,
    list_calls,
    run_plain,
};
use crate::double::{DoubleOpen, Opened, build_clause_report, build_questions_report, report};

/// Covers `commands: tenet-with-no-arguments-calls-no-model-starts-no-worker-and`.
#[test]
fn the_home_screen_runs_only_the_home_operation() {
    let opener = DoubleOpen::default();
    let ran = run_plain(&[], &opener);
    assert_eq!(ran.code, 0);
    assert_eq!(list_calls(&opener), vec!["home".to_owned()]);
    assert_eq!(
        ran.out,
        render_terminal(&report(Command::Home), &PLAIN, &NoSources)
    );
}

/// Covers `commands: the-cli-is-a-home-screen-and-seven-verbs-scan-check-fix-review`.
#[test]
fn each_verb_runs_its_operation_with_its_arguments() {
    let cases: [(&[&str], &str); 8] = [
        (&[], "home"),
        (&["scan", "a", "b"], "scan [\"a\", \"b\"] all=false"),
        (
            &["check", "refunds", "--all"],
            "check [\"refunds\"] all=true",
        ),
        (&["fix", "api-timeouts"], "fix Some(\"api-timeouts\")"),
        (&["review", "q-3fa9c1d2", "y"], "answer q-3fa9c1d2 y"),
        (
            &["require", "A refund is positive.", "src"],
            "require \"A refund is positive.\" Some(\"src\")",
        ),
        (&["ask", "refunds", "Why?"], "ask refunds Some(\"Why?\")"),
        (&["improve", "--all"], "improve [] all=true"),
    ];

    for (arguments, call) in cases {
        let opener = DoubleOpen::default();
        let _ran = run_plain(arguments, &opener);
        assert_eq!(list_calls(&opener), vec![call.to_owned()], "{arguments:?}");
    }
}

/// Covers `commands: tenet-ask-never-changes-a-contract`.
#[test]
fn ask_runs_only_the_ask_operation() {
    let opener = DoubleOpen::default();
    let _ran = run_plain(&["ask", "refunds", "--all", "--private"], &opener);
    assert_eq!(list_calls(&opener), vec!["ask refunds None".to_owned()]);
}

/// Covers `commands: private-keeps-every-tenet-file-under-the-state-directory-and`.
/// Covers `clause-state: without-a-model-key-a-clause-that-needs-reading-is-unverified`.
#[test]
fn flags_and_the_session_reach_the_operations() {
    let opener = DoubleOpen::default();
    let keyed = build_session(&[("OPENROUTER_API_KEY", "sk-test")]);
    let _ran = execute(
        &["check", "--private", "--budget", "2.5"],
        &keyed,
        &opener,
        build_terminals(false),
        "",
        false,
    );
    let seen_opening = opener.log.borrow().opened.clone();
    assert_eq!(
        seen_opening,
        Some(Opened {
            budget: Some(2.5_f64),
            has_model_key: true,
            is_private: true,
            person: Some("@macromackie".to_owned()),
            start: PathBuf::from("/nowhere/my-app"),
            today: "2026-11-30".to_owned(),
        })
    );
    let unkeyed = DoubleOpen::default();
    let _plain = run_plain(&["check"], &unkeyed);
    let seen = unkeyed.log.borrow().opened.clone().unwrap();
    assert!(!seen.has_model_key);
    assert!(!seen.is_private);
    assert!(seen.budget.is_none());
}

/// Covers `commands: in-a-github-pull-request-run-tenet-check-also-writes-the-pull`.
#[test]
fn a_pull_request_check_writes_the_summary_and_the_comment() {
    let folder = tempfile::tempdir().unwrap();
    let summary = folder.path().join("summary.md");
    let comment = folder.path().join("comment.md");
    fs::write(&summary, "earlier step\n").unwrap();
    let violated = build_clause_report(Command::Check, State::Violated);
    let opener = build_scripted("check", violated.clone());
    let github = build_session(&[
        ("GITHUB_STEP_SUMMARY", summary.to_str().unwrap()),
        ("TENET_COMMENT_FILE", comment.to_str().unwrap()),
    ]);
    let ran = execute(
        &["check"],
        &github,
        &opener,
        build_terminals(false),
        "",
        false,
    );
    assert_eq!(ran.code, 1);
    let markdown = render_pull_request(&violated, &NoSources);
    assert_eq!(
        fs::read_to_string(&summary).unwrap(),
        format!("earlier step\n{markdown}")
    );
    assert_eq!(fs::read_to_string(&comment).unwrap(), markdown);
    let scan = DoubleOpen::default();
    fs::remove_file(&comment).unwrap();
    let _scanned = execute(&["scan"], &github, &scan, build_terminals(false), "", false);
    assert!(!comment.exists());
}

/// Covers `commands: in-a-github-pull-request-run-tenet-check-also-writes-the-pull`.
/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn a_summary_that_cannot_be_written_is_a_failure() {
    let folder = tempfile::tempdir().unwrap();
    let missing = folder.path().join("no-such-folder").join("summary.md");
    let github = build_session(&[("GITHUB_STEP_SUMMARY", missing.to_str().unwrap())]);
    let ran = execute(
        &["check"],
        &github,
        &DoubleOpen::default(),
        build_terminals(false),
        "",
        false,
    );
    assert_eq!(ran.code, 3);
    assert!(ran.error.contains("summary.md"), "{:?}", ran.error);
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn review_lists_answers_or_walks_the_questions() {
    let listed = build_questions_report(&["q-00000001", "q-00000002"]);
    let opener = build_scripted("questions", listed.clone());
    let json = execute(
        &["review", "--json"],
        &build_session(&[]),
        &opener,
        build_terminals(true),
        "y",
        false,
    );
    assert_eq!(json.out, render_json(&listed).unwrap());
    assert_eq!(list_calls(&opener), vec!["questions".to_owned()]);
    let walked = DoubleOpen {
        script: opener.script,
        ..DoubleOpen::default()
    };
    let ran = execute(
        &["review"],
        &build_session(&[]),
        &walked,
        build_terminals(true),
        "ys",
        false,
    );
    assert_eq!(
        list_calls(&walked),
        vec!["questions".to_owned(), "answer q-00000001 y".to_owned()]
    );
    assert!(ran.error.contains("q-00000002"), "{:?}", ran.error);
    assert!(
        ran.out.contains("answered q-00000001 with y"),
        "{:?}",
        ran.out
    );
    assert!(!ran.out.contains("y, n, s:"), "{:?}", ran.out);
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
#[test]
fn review_never_prompts_without_a_terminal() {
    let opener = build_scripted("questions", build_questions_report(&["q-00000001"]));
    let ran = run_plain(&["review"], &opener);
    assert_eq!(list_calls(&opener), vec!["questions".to_owned()]);
    assert_eq!(ran.error, "");
    let missing = run_plain(&["review", "q-00000001"], &opener);
    assert_eq!(missing.code, 3);
    assert!(missing.error.contains("q-00000001"), "{:?}", missing.error);
}

/// Covers `commands: no-command-or-flag-has-an-alias-and-a-removed-name-is-an`.
/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn a_wrong_command_line_exits_3_and_runs_nothing() {
    let opener = DoubleOpen::default();
    let ran = run_plain(&["audit"], &opener);
    assert_eq!(ran.code, 3);
    assert_eq!(ran.out, "");
    assert!(
        ran.error
            .starts_with("error: unrecognized subcommand 'audit'"),
        "{:?}",
        ran.error
    );
    assert!(opener.log.borrow().opened.is_none());
    let json = run_plain(&["check", "--json", "--offline"], &opener);
    let parsed: serde_json::Value = serde_json::from_str(&json.out).unwrap();
    assert_eq!(
        parsed
            .pointer("/failure/code")
            .and_then(serde_json::Value::as_str),
        Some("usage")
    );
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn help_goes_to_standard_output_and_exits_0() {
    let ran = run_plain(&["check", "--help"], &DoubleOpen::default());
    assert_eq!(ran.code, 0);
    assert!(
        ran.out.contains("Usage: tenet check [flags] [target]..."),
        "{:?}",
        ran.out
    );
    assert_eq!(ran.error, "");
}
