//! Jobs that change contracts: scan, ask, improve and answering a question.

use serde_json::{Value, json};
use tenet_contracts::{Reason, derive_clause_id};
use tenet_report::{Action, Command};

use crate::support::{
    Fixture,
    Options,
    build_clause_event,
    build_done_event,
    build_quiet_listener,
    keep_going,
};

pub(crate) const FOLDER: &str = "billing/.contracts/refunds";
const STATED: &str = "A refund never exceeds its charge.";
pub(crate) const OBSERVED: &str = "An empty batch returns an empty result.";

pub(crate) fn build_project() -> Fixture {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "floor\n");
    fixture.write_contract(
        FOLDER,
        "src/**",
        &[
            (STATED, "Stated by @macromackie on 2026-11-30."),
            (OBSERVED, "Observed."),
        ],
    );
    fixture
}

fn replace(id: &str, sentence: &str) -> Value {
    json!({"event": "contract", "name": "refunds", "change": {"replace_clause": {
        "id": id, "sentence": sentence, "source": {"type": "derived", "from": "the code"}}}})
}

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// A scan applies each contract edit as it arrives, reports what it wrote and the pieces it
/// sorted.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_scan_applies_edits_and_reports_changes_and_pieces() {
    let fixture = build_project();
    let add = json!({"event": "contract", "name": "refunds", "change": {"add_clause": {
        "sentence": "A refund is logged.", "source": {"type": "observed"}}}});
    let piece = json!({"event": "piece", "path": "billing/src", "kind": "function"});
    fixture.write_events(&[
        piece,
        add,
        replace(&derive_clause_id(OBSERVED), "An empty batch throws."),
        build_done_event(),
    ]);
    let synced = tenet_report::Change {
        action: Action::Created,
        clause: None,
        path: "tenet.toml".to_owned(),
        what: "detected the pack".to_owned(),
    };
    let mut listener = build_quiet_listener();
    let report = fixture
        .build_engine(Options::default())
        .scan(&[], false, vec![synced], &mut listener, &keep_going())
        .await;
    assert!(report.failure.is_none(), "{report:?}");
    let document = fixture.read(&format!("{FOLDER}/CONTRACT.md"));
    assert!(document.contains("## A refund is logged."), "{document:?}");
    assert!(
        document.contains("## An empty batch throws."),
        "{document:?}"
    );
    let paths: Vec<&str> = report
        .changes
        .iter()
        .map(|change| change.path.as_str())
        .collect();
    assert_eq!(
        paths,
        ["tenet.toml", &format!("{FOLDER}/CONTRACT.md")],
        "{report:?}"
    );
    let edit = report
        .changes
        .get(1)
        .and_then(|change| change.clause.as_ref())
        .unwrap();
    assert_eq!(edit.before, OBSERVED, "{edit:?}");
    let sorted = report.pieces.first().unwrap();
    assert_eq!(sorted.path, "billing/src/", "{sorted:?}");
    let request = fixture.request().unwrap();
    assert_eq!(request["payload"]["paths"], json!(["."]), "{request:?}");
}

/// Covers `clause-state: stated-clauses-outrank-pack-clauses-which-outrank-derived`.
///
/// Tenet never changes a stated clause: the edit is refused, the document is unchanged, and
/// the other events still apply.
#[tokio::test]
async fn a_stated_clause_is_never_changed_by_a_job() {
    let fixture = build_project();
    let before = fixture.read(&format!("{FOLDER}/CONTRACT.md"));
    let drop_stated = json!({"event": "contract", "name": "refunds", "change": {"drop_clause": {"id": derive_clause_id(STATED)}}});
    fixture.write_events(&[
        replace(&derive_clause_id(STATED), "A refund may exceed its charge."),
        drop_stated,
        build_done_event(),
    ]);
    let report = fixture
        .build_engine(Options::default())
        .scan(
            &[],
            true,
            Vec::new(),
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert_eq!(
        fixture.read(&format!("{FOLDER}/CONTRACT.md")),
        before,
        "a stated clause changed"
    );
    assert_eq!(
        report.failure.map(|failure| failure.code),
        Some("protocol".to_owned()),
        "the refusal is reported"
    );
}

/// Covers `commands: tenet-ask-never-changes-a-contract`.
///
/// An `ask` job that sends a contract edit is refused, and its answer is still reported.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn ask_never_changes_a_contract() {
    let fixture = build_project();
    let before = fixture.read(&format!("{FOLDER}/CONTRACT.md"));
    let answer = json!({"event": "answer", "contract": "refunds", "verdict": "no", "text": "No.", "clauses": [], "evidence": []});
    fixture.write_events(&[
        replace(&derive_clause_id(OBSERVED), "An empty batch throws."),
        answer,
        build_done_event(),
    ]);
    let engine = fixture.build_engine(Options {
        has_model_key: true,
        ..Options::default()
    });
    let report = engine
        .run_ask(
            "refunds",
            Some("Can I round up?"),
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert_eq!(
        fixture.read(&format!("{FOLDER}/CONTRACT.md")),
        before,
        "ask changed the contract"
    );
    assert_eq!(
        report.answer.map(|found| found.text),
        Some("No.".to_owned()),
        "the answer is lost"
    );
    let request = fixture.request().unwrap();
    assert_eq!(
        request["payload"]["question"],
        json!("Can I round up?"),
        "{request:?}"
    );
    let unknown = engine
        .run_ask("nobody", None, &mut build_quiet_listener(), &keep_going())
        .await;
    assert_eq!(
        unknown.failure.map(|failure| failure.code),
        Some("unknown_contract".to_owned()),
        "an unknown keeper"
    );
}

/// Covers `worker-protocol: the-worker-answers-with-json-event-lines-on-standard-output-and`.
///
/// The funnel of an `improve` job goes into its report with the budget, and a funnel from any
/// other job is a broken worker.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[tokio::test]
async fn the_funnel_comes_only_from_improve() {
    let fixture = build_project();
    let funnel = json!({"event": "funnel", "pieces_visited": 4, "clauses_passed": 9, "candidates": 3, "bugs_confirmed": 1, "fixes_kept": 1});
    fixture.write_events(&[funnel.clone(), build_done_event()]);
    let engine = fixture.build_engine(Options::default());
    let improved = engine
        .run_improve(&[], true, &mut build_quiet_listener(), &keep_going())
        .await;
    let counted = improved.funnel.unwrap();
    assert_eq!(
        (counted.pieces_visited, counted.budget_usd),
        (4, Some(5.0)),
        "{counted:?}"
    );
    assert_eq!(improved.command, Command::Improve, "{improved:?}");
    let scanned = engine
        .scan(
            &[],
            true,
            Vec::new(),
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert_eq!(
        scanned.failure.map(|failure| failure.code),
        Some("worker_broken".to_owned()),
        "a scan sent a funnel"
    );
    fixture.write_events(&[funnel.clone(), funnel, build_done_event()]);
    let twice = engine
        .run_improve(&[], true, &mut build_quiet_listener(), &keep_going())
        .await;
    assert_eq!(
        twice.failure.map(|failure| failure.code),
        Some("worker_broken".to_owned()),
        "two funnels"
    );
}

/// Covers `lead: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its`.
///
/// Covers `clause-state: every-clause-has-exactly-one-state-holds-violated-or-unverified`.
///
/// An `improve` job that spent the budget ends normally: its funnel and verdicts are kept, a
/// contract it never reached is reported unverified with reason `budget`, one notice names the
/// amount, and the exit code follows the report's rule.
#[expect(
    clippy::default_numeric_fallback,
    reason = "Event lines are written with `json!`, whose numbers have no type."
)]
#[tokio::test]
async fn a_spent_budget_ends_improve_with_its_funnel_and_what_it_did_not_reach() {
    let fixture = build_project();
    fixture.write("shop/src/order.ts", "id\n");
    let order = "An order has an id.";
    fixture.write_contract("shop/.contracts/orders", "src/**", &[(order, "Observed.")]);
    fixture.write_receipt("shop/.contracts/orders", &[(order, "script")]);
    let funnel = json!({"event": "funnel", "pieces_visited": 1, "clauses_passed": 1, "candidates": 0, "bugs_confirmed": 0, "fixes_kept": 0});
    let done = json!({"event": "done", "ok": true, "cost_usd": 5.0, "requests": 9});
    fixture.write_events(&[
        build_clause_event("refunds", STATED, "holds", "script"),
        funnel,
        done,
    ]);
    let report = fixture
        .build_engine(Options::default())
        .run_improve(&[], true, &mut build_quiet_listener(), &keep_going())
        .await;
    assert!(report.failure.is_none(), "{report:?}");
    assert_eq!(report.funnel.map(|kept| kept.pieces_visited), Some(1));
    let orders = report
        .contracts
        .iter()
        .find(|contract| contract.name == "orders");
    let reasons: Vec<Option<Reason>> = orders
        .into_iter()
        .flat_map(|contract| contract.clauses.iter().map(|clause| clause.reason))
        .collect();
    assert_eq!(reasons, [Some(Reason::Budget)], "{report:?}");
    let spent = report
        .notices
        .iter()
        .filter(|notice| notice.contains("budget of $5.00"))
        .count();
    assert_eq!(spent, 1, "{report:?}");
    assert_eq!(tenet_report::exit_code(&report), 2_u8);
}
