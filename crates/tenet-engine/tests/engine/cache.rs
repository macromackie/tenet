//! The verdict cache in `verdicts.jsonl`.

use serde_json::{Value, json};
use tenet_contracts::{State, derive_clause_id};
use tenet_report::Report;

use crate::support::{
    Fixture,
    Options,
    WORKER,
    build_clause_event,
    build_done_event,
    build_quiet_listener,
    keep_going,
};

const FOLDER: &str = "billing/.contracts/refunds";
const SENTENCE: &str = "A refund never exceeds its charge.";

fn build_project(settled: &str) -> Fixture {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "export const refund = 1;\n");
    fixture.write_contract(
        FOLDER,
        "src/**",
        &[(SENTENCE, "Stated by @macromackie on 2026-11-30.")],
    );
    fixture.write_receipt(FOLDER, &[(SENTENCE, settled)]);
    fixture
}

#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
fn build_violated_event() -> Value {
    let mut event = build_clause_event("refunds", SENTENCE, "violated", "script");
    event["findings"] = json!([{"path": "billing/src/refund.ts", "line": 1, "label": "rounds up", "observed": "1001", "expected": "1000"}]);
    event
}

async fn check(fixture: &Fixture, options: Options) -> Report {
    fixture
        .build_engine(options)
        .check(&[], true, &mut build_quiet_listener(), &keep_going())
        .await
}

/// Check, apply `change`, and check again: whether the second check ran a worker.
async fn was_rerun_after(
    fixture: &Fixture,
    options: Options,
    change: impl FnOnce(&Fixture),
) -> bool {
    drop(check(fixture, options).await);
    fixture.remove_request();
    change(fixture);
    drop(check(fixture, options).await);
    fixture.request().is_some()
}

#[expect(
    clippy::unwrap_used,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
fn read_lines(fixture: &Fixture) -> Vec<Value> {
    fixture
        .read(".tenet/verdicts.jsonl")
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// A verdict is cached in the line shape the clause gives, and the next check reports it with
/// the same findings, at no cost, without a worker.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[tokio::test]
async fn a_cached_verdict_is_reported_with_its_findings_and_no_worker() {
    let fixture = build_project("script");
    fixture.write_events(&[build_violated_event(), build_done_event()]);
    let first = check(&fixture, Options::default()).await;
    let cached = read_lines(&fixture);
    assert_eq!(cached.len(), 1, "{cached:?}");
    let line = cached.first().unwrap();
    let keys: Vec<&str> = line
        .as_object()
        .unwrap()
        .keys()
        .map(String::as_str)
        .collect();
    assert_eq!(
        keys,
        [
            "by", "clause", "contract", "findings", "key", "reason", "state"
        ],
        "{line:?}"
    );
    assert_eq!(
        (&line["contract"], &line["clause"]),
        (&json!("refunds"), &json!(derive_clause_id(SENTENCE))),
        "{line:?}"
    );
    assert!(
        line["key"].as_str().unwrap().starts_with("blake3:"),
        "{line:?}"
    );
    fixture.remove_request();
    let second = check(&fixture, Options::default()).await;
    assert!(
        fixture.request().is_none(),
        "a worker ran for a cached verdict"
    );
    let before = first.contracts.first().unwrap().clauses.first().unwrap();
    let after = second.contracts.first().unwrap().clauses.first().unwrap();
    assert!(after.did_hit_cache, "{after:?}");
    assert!(!before.did_hit_cache, "{before:?}");
    assert_eq!(
        (&after.findings, after.state),
        (&before.findings, State::Violated),
        "{after:?}"
    );
    assert_eq!(
        (second.summary.cost_usd, second.summary.cached),
        (0.0, 1),
        "{:?}",
        second.summary
    );
}

/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// A change to a governed file makes the cached verdict miss.
#[tokio::test]
async fn a_changed_governed_file_misses_the_cache() {
    let fixture = build_project("script");
    fixture.write_events(&[build_violated_event(), build_done_event()]);
    let rerun = was_rerun_after(&fixture, Options::default(), |changed| {
        changed.write("billing/src/refund.ts", "export const refund = 2;\n");
    });
    assert!(rerun.await, "the edited file reused the verdict");
}

/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// A change to the receipt entry makes the cached verdict miss.
#[tokio::test]
async fn a_changed_receipt_entry_misses_the_cache() {
    let fixture = build_project("script");
    fixture.write_events(&[build_violated_event(), build_done_event()]);
    let options = Options {
        has_model_key: true,
        ..Options::default()
    };
    let rerun = was_rerun_after(&fixture, options, |changed| {
        changed.write_receipt(FOLDER, &[(SENTENCE, "reading")]);
    });
    assert!(rerun.await, "the new entry reused the verdict");
}

/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// For a clause settled by reading, another keeper model makes the cached verdict miss, and
/// the same models reuse it.
#[tokio::test]
async fn a_reading_is_reused_only_with_the_same_models() {
    let fixture = build_project("reading");
    fixture.write_events(&[
        build_clause_event("refunds", SENTENCE, "holds", "reading"),
        build_done_event(),
    ]);
    let options = Options {
        has_model_key: true,
        ..Options::default()
    };
    assert!(
        !was_rerun_after(&fixture, options, |_same| {}).await,
        "the same models did not reuse the verdict"
    );
    let mut environment = fixture.build_environment(options);
    environment.keeper_model = Some("another/keeper-model".to_owned());
    let engine = tenet_engine::Engine::open(fixture.find_root(), false, None, WORKER, environment);
    drop(
        engine
            .check(&[], true, &mut build_quiet_listener(), &keep_going())
            .await,
    );
    assert!(
        fixture.request().is_some(),
        "another keeper reused the verdict"
    );
}

/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// Only `holds` and `violated` are cached: an unverified verdict is asked again.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn an_unverified_verdict_is_not_cached() {
    let fixture = build_project("script");
    let mut unverified = build_clause_event("refunds", SENTENCE, "unverified", "none");
    unverified["reason"] = json!("check_error");
    fixture.write_events(&[unverified, build_done_event()]);
    let rerun = was_rerun_after(&fixture, Options::default(), |checked| {
        assert!(
            !checked.find_root().join(".tenet/verdicts.jsonl").exists(),
            "an unverified verdict was cached"
        );
    });
    assert!(rerun.await, "an unverified verdict was reused");
}
