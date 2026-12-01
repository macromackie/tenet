//! Open questions: which ones a command counts, and when one closes without an answer.

use core::slice;

use serde_json::{Value, json};
use tenet_contracts::{QuestionKind, Role, derive_clause_id, derive_question_id};
use tenet_report::{Action, Report, exit_code};

use crate::{
    states::{FOLDER, HOLDS, OBSERVED, build_project, check},
    support::{
        Fixture,
        Options,
        build_clause_event,
        build_done_event,
        build_quiet_listener,
        keep_going,
    },
};

/// The path of the refunds contract's questions file.
const QUESTIONS: &str = "billing/.contracts/refunds/assets/questions.json";

/// The folder of a second contract, which governs other files.
const LEDGER: &str = "ledger/.contracts/ledger";

/// A stated clause of the ledger contract.
const BALANCED: &str = "The ledger balances.";

/// A question of `kind`, asked by `asked_by` about the clause of `sentence`, with its id.
fn build_question(kind: QuestionKind, asked_by: Role, sentence: &str, text: &str) -> Value {
    let clause = derive_clause_id(sentence);
    json!({
        "id": derive_question_id(kind, Some(&clause), text), "clause": clause,
        "kind": kind, "asked_by": asked_by, "text": text,
        "options": [{"key": "n", "label": "not intended", "effect": {"do": "fix"}}],
    })
}

/// Write `questions` as the open questions of the contract at `directory`.
fn write_questions(fixture: &Fixture, directory: &str, questions: &[Value]) {
    let file = json!({"schema": "tenet.questions/1", "questions": questions});
    fixture.write(
        &format!("{directory}/assets/questions.json"),
        &file.to_string(),
    );
}

/// The ids of the open questions of the refunds contract, none when its file is gone.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[expect(
    clippy::unwrap_used,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
fn read_open_ids(fixture: &Fixture) -> Vec<String> {
    if !fixture.find_root().join(QUESTIONS).exists() {
        return Vec::new();
    }

    let file: Value = serde_json::from_str(&fixture.read(QUESTIONS)).unwrap();
    file["questions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|question| question["id"].as_str().unwrap().to_owned())
        .collect()
}

/// What the report says it did to the refunds questions file.
fn find_questions_change(report: &Report) -> Option<(Action, &str)> {
    report
        .changes
        .iter()
        .find(|change| change.path == QUESTIONS)
        .map(|change| (change.action, change.what.as_str()))
}

/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
///
/// A question an earlier run raised stays open, so a check of its contract lists it and exits
/// 2 although every clause holds. A question of a contract the check did not cover is neither
/// listed nor counted.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_check_lists_the_open_questions_of_its_contracts_and_exits_2() {
    let fixture = build_project(&[(HOLDS, "Stated by @macromackie on 2026-11-30.")]);
    let earlier = build_question(
        QuestionKind::NewClause,
        Role::Keeper,
        HOLDS,
        "Should a refund also name its reason?",
    );
    write_questions(&fixture, FOLDER, slice::from_ref(&earlier));
    fixture.write("ledger/src/ledger.ts", "export const ledger = 1;\n");
    fixture.write_contract(LEDGER, "src/**", &[(BALANCED, "Observed.")]);
    fixture.write_receipt(LEDGER, &[(BALANCED, "script")]);
    let other = build_question(
        QuestionKind::Split,
        Role::Lead,
        BALANCED,
        "Split the ledger?",
    );
    write_questions(&fixture, LEDGER, &[other]);
    fixture.write_events(&[
        build_clause_event("refunds", HOLDS, "holds", "script"),
        build_done_event(),
    ]);
    let report = fixture
        .build_engine(Options::default())
        .check(
            &["refunds".to_owned()],
            false,
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    let listed: Vec<&str> = report
        .questions
        .iter()
        .map(|open| open.question.id.as_str())
        .collect();
    assert_eq!(listed, vec![earlier["id"].as_str().unwrap()], "{report:?}");
    assert_eq!(report.summary.questions, 1, "{report:?}");
    assert_eq!(report.summary.holds, 1, "{report:?}");
    assert_eq!(exit_code(&report), 2, "{report:?}");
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
/// An observed clause fails and raises a `behavior_change` question. The change is reverted,
/// the clause holds again from the cache with no worker, and the question closes.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn a_behavior_change_question_closes_when_its_clause_holds_again() {
    let fixture = build_project(&[(OBSERVED, "Observed.")]);
    fixture.write_events(&[
        build_clause_event("refunds", OBSERVED, "holds", "script"),
        build_done_event(),
    ]);
    assert_eq!(exit_code(&check(&fixture, Options::default()).await), 0);
    let asked = build_question(
        QuestionKind::BehaviorChange,
        Role::Keeper,
        OBSERVED,
        "It now throws on an empty batch.",
    );
    fixture.write("billing/src/refund.ts", "export const refund = 2;\n");
    fixture.write_events(&[
        json!({"event": "question", "contract": "refunds", "question": asked}),
        build_clause_event("refunds", OBSERVED, "violated", "script"),
        build_done_event(),
    ]);
    let failed = check(&fixture, Options::default()).await;
    assert_eq!(exit_code(&failed), 2, "{failed:?}");
    assert_eq!(read_open_ids(&fixture), vec![asked["id"].as_str().unwrap()]);
    fixture.write("billing/src/refund.ts", "export const refund = 1;\n");
    fixture.remove_request();
    let reverted = check(&fixture, Options::default()).await;
    assert!(fixture.request().is_none(), "a worker ran: {reverted:?}");
    assert_eq!(reverted.summary.cached, 1, "{reverted:?}");
    assert!(
        read_open_ids(&fixture).is_empty(),
        "the question stayed open"
    );
    assert!(reverted.questions.is_empty(), "{reverted:?}");
    assert_eq!(
        find_questions_change(&reverted),
        Some((
            Action::Removed,
            "closed 1 question whose clause holds again"
        )),
        "{reverted:?}"
    );
    assert_eq!(exit_code(&reverted), 0, "{reverted:?}");
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
///
/// When its clause holds, a `failing_derived` question and a `disagreement` the examiner
/// raised close. A `disagreement` the lead or a keeper raised, every other kind, and a question
/// this run raised stay open.
#[tokio::test]
async fn only_questions_about_a_failure_close_when_the_clause_holds() {
    let fixture = build_project(&[(HOLDS, "Derived from the tests."), (OBSERVED, "Observed.")]);
    let closing = [
        build_question(QuestionKind::FailingDerived, Role::Examiner, HOLDS, "Bug?"),
        build_question(
            QuestionKind::Disagreement,
            Role::Examiner,
            HOLDS,
            "Unconfirmed.",
        ),
    ];
    let staying = [
        build_question(
            QuestionKind::Disagreement,
            Role::Lead,
            HOLDS,
            "Contradicts.",
        ),
        build_question(QuestionKind::Disagreement, Role::Keeper, OBSERVED, "NaN?"),
        build_question(QuestionKind::NewClause, Role::Keeper, HOLDS, "Add one?"),
        build_question(QuestionKind::UnclearBug, Role::Examiner, HOLDS, "Unclear."),
    ];
    write_questions(&fixture, FOLDER, &[closing.as_slice(), &staying].concat());
    let raised = build_question(QuestionKind::BehaviorChange, Role::Keeper, OBSERVED, "Now?");
    fixture.write_events(&[
        json!({"event": "question", "contract": "refunds", "question": raised}),
        build_clause_event("refunds", HOLDS, "holds", "script"),
        build_clause_event("refunds", OBSERVED, "holds", "script"),
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    let mut expected: Vec<&str> = staying
        .iter()
        .chain([&raised])
        .map(|question| question["id"].as_str().unwrap())
        .collect();
    expected.sort_unstable();
    let mut open = read_open_ids(&fixture);
    open.sort_unstable();
    assert_eq!(open, expected, "{report:?}");
    assert_eq!(report.questions.len(), 5, "{report:?}");
    assert_eq!(
        find_questions_change(&report),
        Some((
            Action::Updated,
            "closed 2 questions whose clause holds again"
        )),
        "{report:?}"
    );
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
///
/// An answered question has left the file. When its clause then holds, nothing in the notes or
/// the questions file changes.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn an_answered_question_is_not_touched_when_its_clause_holds() {
    let fixture = build_project(&[(OBSERVED, "Observed.")]);
    let asked = build_question(
        QuestionKind::BehaviorChange,
        Role::Keeper,
        OBSERVED,
        "It now throws on an empty batch.",
    );
    write_questions(&fixture, FOLDER, slice::from_ref(&asked));
    let answered = fixture
        .build_engine(Options::default())
        .answer(
            asked["id"].as_str().unwrap(),
            "n",
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert!(answered.failure.is_none(), "{answered:?}");
    let notes = fixture.read(&format!("{FOLDER}/assets/notes.md"));
    fixture.write_events(&[
        build_clause_event("refunds", OBSERVED, "holds", "script"),
        build_done_event(),
    ]);
    let report = check(&fixture, Options::default()).await;
    assert_eq!(fixture.read(&format!("{FOLDER}/assets/notes.md")), notes);
    assert!(read_open_ids(&fixture).is_empty(), "{report:?}");
    assert!(report.changes.is_empty(), "{report:?}");
    assert_eq!(exit_code(&report), 0, "{report:?}");
}
