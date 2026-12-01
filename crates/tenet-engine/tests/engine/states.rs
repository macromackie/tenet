//! How each clause gets its one state.

use core::ops::RangeInclusive;

use serde_json::json;
use tenet_contracts::{Reason, State, derive_clause_id};
use tenet_report::{ClauseReport, NoSources, Report, Terminal, exit_code, render_terminal};

use crate::support::{
    Fixture,
    Options,
    build_clause_event,
    build_done_event,
    build_quiet_listener,
    keep_going,
};

pub(crate) const FOLDER: &str = "billing/.contracts/refunds";
pub(crate) const HOLDS: &str = "A refund never exceeds its charge.";
pub(crate) const MISSING: &str = "A refund names its charge.";
const FAILED: &str = "A refund is logged.";
const STALE: &str = "A refund is idempotent.";
pub(crate) const OBSERVED: &str = "An empty batch returns an empty result.";
/// A plain terminal wide enough that no sentence wraps.
const PLAIN: Terminal = Terminal {
    is_color_allowed: false,
    is_terminal: false,
    is_utf8: true,
    width: 120,
};

/// A project with one contract whose clauses all have current, passed exams settled by script.
pub(crate) fn build_project(clauses: &[(&str, &str)]) -> Fixture {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "export const refund = 1;\n");
    fixture.write_contract(FOLDER, "src/**", clauses);
    let settled: Vec<(&str, &str)> = clauses
        .iter()
        .map(|(sentence, _)| (*sentence, "script"))
        .collect();
    fixture.write_receipt(FOLDER, &settled);
    fixture
}

pub(crate) async fn check(fixture: &Fixture, options: Options) -> Report {
    let engine = fixture.build_engine(options);
    engine
        .check(&[], true, &mut build_quiet_listener(), &keep_going())
        .await
}

/// The lines `line N` for each N, each ending in a newline.
pub(crate) fn build_lines(numbers: RangeInclusive<u32>) -> String {
    numbers
        .map(|number| format!("line {number}\n"))
        .collect::<Vec<_>>()
        .concat()
}

#[expect(
    clippy::panic,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
pub(crate) fn find<'report>(report: &'report Report, sentence: &str) -> &'report ClauseReport {
    report
        .contracts
        .iter()
        .flat_map(|contract| &contract.clauses)
        .find(|found| found.sentence == sentence)
        .unwrap_or_else(|| panic!("no clause {sentence:?} in {report:?}"))
}

/// Covers `clause-state: a-clause-whose-receipt-entry-is-missing-or-not-current-is`.
///
/// A missing entry, a failed exam and a stale entry each give their reason, no such clause is
/// sent to the worker, and the next command is `tenet scan`.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_clause_without_a_current_entry_is_unverified_and_never_sent() {
    let fixture = build_project(&[
        (HOLDS, "Stated by @macromackie on 2026-11-30."),
        (MISSING, "Observed."),
        (FAILED, "Observed."),
        (STALE, "Observed."),
    ]);
    fixture.write_receipt(
        FOLDER,
        &[(HOLDS, "script"), (FAILED, "none"), (STALE, "script")],
    );
    fixture.write(
        &format!("{FOLDER}/assets/cases/{}.json", derive_clause_id(STALE)),
        "{\"edited\": true}\n",
    );
    fixture.write_events(&[
        build_clause_event("refunds", HOLDS, "holds", "script"),
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    let reasons = [MISSING, FAILED, STALE].map(|sentence| find(&report, sentence).reason);
    let expected = [
        Reason::NotExamined,
        Reason::ExamFailed,
        Reason::ReceiptStale,
    ]
    .map(Some);
    assert_eq!(reasons, expected, "{report:?}");
    assert_eq!(find(&report, HOLDS).state, State::Holds, "{report:?}");
    let request = fixture.request().unwrap();
    assert_eq!(
        request["payload"]["clauses"],
        json!({"refunds": [derive_clause_id(HOLDS)]}),
        "only the current clause goes to the worker"
    );
    assert!(
        report.next.iter().any(|next| next.command == "tenet scan"),
        "{:?}",
        report.next
    );
}

/// Covers `clause-state: a-clause-whose-receipt-entry-is-missing-or-not-current-is`.
///
/// When no clause has a current entry, no worker starts at all.
#[tokio::test]
async fn no_worker_starts_when_no_clause_can_be_decided() {
    let fixture = Fixture::new();
    fixture.write("billing/src/refund.ts", "export const refund = 1;\n");
    fixture.write_contract(FOLDER, "src/**", &[(MISSING, "Observed.")]);
    fixture.write_events(&[build_done_event()]);
    let report = check(&fixture, Options::default()).await;
    assert!(fixture.request().is_none(), "a worker ran");
    assert_eq!(
        find(&report, MISSING).reason,
        Some(Reason::NotExamined),
        "{report:?}"
    );
}

/// Covers `clause-state: every-clause-has-exactly-one-state-holds-violated-or-unverified`.
///
/// Each clause is reported once, and only an unverified clause carries a reason.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn every_clause_has_one_state_and_only_unverified_has_a_reason() {
    let fixture = build_project(&[
        (HOLDS, "Stated by @macromackie on 2026-11-30."),
        (FAILED, "Derived from the tests."),
        (STALE, "Derived from the docs."),
    ]);
    let mut budget = build_clause_event("refunds", STALE, "unverified", "none");
    budget["reason"] = json!("budget");
    fixture.write_events(&[
        build_clause_event("refunds", HOLDS, "holds", "script"),
        build_clause_event("refunds", FAILED, "violated", "script"),
        budget,
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    let clauses: Vec<&ClauseReport> = report
        .contracts
        .iter()
        .flat_map(|found| &found.clauses)
        .collect();
    assert_eq!(clauses.len(), 3, "{report:?}");

    for found in clauses {
        assert_eq!(
            found.reason.is_some(),
            found.state == State::Unverified,
            "{found:?}"
        );
    }

    assert_eq!(
        find(&report, STALE).reason,
        Some(Reason::Budget),
        "{report:?}"
    );
    let summary = &report.summary;
    let counts = (summary.holds, summary.violated, summary.unverified);
    assert_eq!(counts, (1, 1, 1), "{summary:?}");
}

/// Covers `sandbox: a-check-exits-0-for-holds-and-1-for-violated-and-any-other`.
///
/// A failing listed check whose keeper finds the check at fault is unverified with
/// `check_error`. The report keeps the keeper's sentence, and the command exits 2. Covers
/// `clause-state: a-failing-check-makes-its-clause-violated-unless-its-keeper`: the next command
/// is `tenet scan`, which repairs the check.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_check_its_keeper_finds_at_fault_is_unverified_with_its_sentence() {
    let fixture = build_project(&[(HOLDS, "Stated by @macromackie on 2026-11-30.")]);
    let mut at_fault = build_clause_event("refunds", HOLDS, "unverified", "reading");
    at_fault["reason"] = json!("check_error");
    at_fault["check"] = json!({
        "exit": 1_i32, "ms": 12_i32, "output": "AttributeError: stand-in has no refund_for\n",
        "run": ["python3", "{assets}/checks/cap.py"],
    });
    at_fault["findings"] = json!([{
        "path": format!("{FOLDER}/CONTRACT.md"), "line": 3_i32,
        "label": "The stand-in lacks refund_for, which the code now calls.",
    }]);
    fixture.write_events(&[at_fault, build_done_event()]);
    let report = check(&fixture, Options::default()).await;
    assert_eq!(exit_code(&report), 2, "{report:?}");
    let shown = render_terminal(&report, &PLAIN, &NoSources);
    assert!(
        shown.contains("The stand-in lacks refund_for, which the code now calls."),
        "{shown:?}"
    );
    let found = find(&report, HOLDS);
    assert_eq!(found.state, State::Unverified, "{found:?}");
    assert_eq!(found.reason, Some(Reason::CheckError), "{found:?}");
    let next: Vec<&str> = report
        .next
        .iter()
        .map(|step| step.command.as_str())
        .collect();
    assert_eq!(next, ["tenet scan"], "{report:?}");
}

/// Covers `lead: tenet-scan-repairs-a-listed-check-that-cannot-be-trusted-on-the`.
///
/// A scan that repairs a check drops the clause's exam: the receipt keeps the entry without an
/// exam or checks, and the change says the exam was dropped.
#[tokio::test]
async fn a_scan_that_drops_an_exam_says_so() {
    let fixture = build_project(&[(HOLDS, "Stated by @macromackie on 2026-11-30.")]);
    let drop_exam = json!({"event": "receipt", "contract": "refunds", "clause": derive_clause_id(HOLDS),
        "entry": {"sentence": tenet_contracts::hash_text(HOLDS), "checks": [], "settled_by": "none"}});
    fixture.write_events(&[drop_exam, build_done_event()]);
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
    assert!(report.failure.is_none(), "{report:?}");
    let receipt = format!("{FOLDER}/assets/receipt.json");
    let change = report.changes.iter().find(|change| change.path == receipt);
    assert_eq!(
        change.map(|found| found.what.as_str()),
        Some("dropped the clause's exam"),
        "{report:?}"
    );
    let written = fixture.read(&receipt);
    assert!(!written.contains("\"exam\""), "{written:?}");
}
