//! Which of a clause's deciders gives its state: a check, the keeper, or the missing model key.

use serde_json::json;
use tenet_contracts::{DecidedBy, Reason, State, derive_clause_id};

use crate::{
    states::{FOLDER, HOLDS, OBSERVED, build_lines, build_project, check, find},
    support::{Options, build_clause_event, build_done_event},
};

/// Covers `clause-state: a-failing-check-makes-its-clause-violated-unless-its-keeper`.
///
/// A clause a failing check decided is violated, and with no keeper to explain it, its finding
/// points at the check and carries the last 20 lines of its output.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_failing_check_is_violated_with_the_tail_of_its_output() {
    let fixture = build_project(&[(HOLDS, "Stated by @macromackie on 2026-11-30.")]);
    let output = build_lines(1..=25);
    let mut failed = build_clause_event("refunds", HOLDS, "violated", "script");
    let run = json!(["node", "--test", "{assets}/checks/cap.test.mjs"]);
    failed["check"] = json!({"run": run, "exit": 1, "output": output, "ms": 12});
    fixture.write_events(&[failed, build_done_event()]);
    let report = check(&fixture, Options::default()).await;
    let found = find(&report, HOLDS);
    assert_eq!(
        (found.state, found.by),
        (State::Violated, DecidedBy::Script),
        "{found:?}"
    );
    let finding = found.findings.first().unwrap();
    assert_eq!(
        finding.finding.path,
        format!("{FOLDER}/assets/checks/cap.test.mjs"),
        "{finding:?}"
    );
    assert_eq!(
        finding.found_by, "script checks/cap.test.mjs",
        "{finding:?}"
    );
    let tail = build_lines(6..=25);
    assert_eq!(
        finding.output.as_deref(),
        Some(tail.as_str()),
        "{finding:?}"
    );
}

/// Covers `clause-state: a-clause-settled-by-reading-is-decided-by-its-keeper-and-a`.
///
/// An unconfirmed violation is unverified with reason disagreement, and its question is stored.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn an_unconfirmed_violation_is_a_disagreement_with_a_stored_question() {
    let fixture = build_project(&[(HOLDS, "Derived from the tests.")]);
    let mut disputed = build_clause_event("refunds", HOLDS, "unverified", "second_reader");
    disputed["reason"] = json!("disagreement");
    let question = json!({"event": "question", "contract": "refunds", "question": {
        "id": "q-00000000", "clause": derive_clause_id(HOLDS), "kind": "disagreement",
        "asked_by": "examiner",
        "text": "The keeper saw a violation and the second reader did not.",
        "options": [{"key": "y", "label": "the keeper is right", "effect": {"do": "fix"}}]}});
    fixture.write_events(&[question, disputed, build_done_event()]);
    let report = check(&fixture, Options::default()).await;
    let found = find(&report, HOLDS);
    assert_eq!(
        (found.state, found.reason),
        (State::Unverified, Some(Reason::Disagreement)),
        "{found:?}"
    );
    assert_eq!(report.questions.len(), 1, "{report:?}");
    assert!(
        fixture
            .read(&format!("{FOLDER}/assets/questions.json"))
            .contains("second reader"),
        "the question is stored"
    );
    assert!(
        report
            .next
            .iter()
            .any(|next| next.command == "tenet review"),
        "{:?}",
        report.next
    );
}

/// Covers `clause-state: a-failing-observed-clause-is-unverified-and-raises-a-question`.
///
/// A worker that calls an observed clause violated is overruled: it is unverified because the
/// behavior changed, and it is never cached.
#[tokio::test]
async fn an_observed_clause_is_never_violated() {
    let fixture = build_project(&[(OBSERVED, "Observed.")]);
    fixture.write_events(&[
        build_clause_event("refunds", OBSERVED, "violated", "script"),
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    let found = find(&report, OBSERVED);
    assert_eq!(
        (found.state, found.reason),
        (State::Unverified, Some(Reason::BehaviorChanged)),
        "{found:?}"
    );
    assert!(
        !fixture.find_root().join(".tenet/verdicts.jsonl").exists(),
        "an unverified verdict is never cached"
    );
}

/// Covers `clause-state: a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no`.
///
/// A check whose clauses are all settled by script runs its worker without the model key.
#[tokio::test]
async fn a_check_settled_by_script_gets_no_model_key() {
    let fixture = build_project(&[(HOLDS, "Stated by @macromackie on 2026-11-30.")]);
    fixture.write_events(&[
        build_clause_event("refunds", HOLDS, "holds", "script"),
        build_done_event(),
    ]);
    let options = Options {
        has_model_key: true,
        ..Options::default()
    };
    let report = check(&fixture, options).await;
    assert_eq!(find(&report, HOLDS).state, State::Holds, "{report:?}");
    assert!(
        !fixture.was_key_given_to_worker(),
        "the worker received the model key"
    );
}

/// Covers `clause-state: without-a-model-key-a-clause-that-needs-reading-is-unverified`.
///
/// Without a key, a clause that needs reading is unverified with reason `no_model`, the clause
/// settled by script still gets its verdict, and the next command says to set the key.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn without_a_key_reading_is_unverified_and_scripts_still_decide() {
    let fixture = build_project(&[
        (HOLDS, "Stated by @macromackie on 2026-11-30."),
        (OBSERVED, "Observed."),
    ]);
    fixture.write_receipt(FOLDER, &[(HOLDS, "script"), (OBSERVED, "reading")]);
    let mut unread = build_clause_event("refunds", OBSERVED, "unverified", "none");
    unread["reason"] = json!("no_model");
    fixture.write_events(&[
        build_clause_event("refunds", HOLDS, "holds", "script"),
        unread,
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    assert_eq!(find(&report, HOLDS).state, State::Holds, "{report:?}");
    assert_eq!(
        find(&report, OBSERVED).reason,
        Some(Reason::NoModel),
        "{report:?}"
    );
    assert!(
        report
            .next
            .iter()
            .any(|next| next.why.contains("OPENROUTER_API_KEY")),
        "{:?}",
        report.next
    );
    assert!(!fixture.was_key_given_to_worker(), "no key was set");
}
