//! Answering a question: the clause changes, the keeper sits the exam, and no key runs no worker.

use serde_json::json;
use tenet_contracts::derive_clause_id;

use crate::{
    lead::{FOLDER, OBSERVED, build_project},
    support::{Fixture, Options, build_done_event, build_quiet_listener, keep_going},
};

/// A project with one open question whose `y` option states a new sentence for the observed
/// clause.
fn build_asked_project() -> Fixture {
    let fixture = build_project();
    let questions = json!({"schema": "tenet.questions/1", "questions": [{
        "id": "q-3fa9c1d2", "clause": derive_clause_id(OBSERVED), "kind": "behavior_change", "asked_by": "keeper",
        "text": "It now throws on an empty batch.",
        "options": [{"key": "y", "label": "intended", "effect": {"do": "state", "sentence": "An empty batch throws."}}]}]});
    fixture.write(
        &format!("{FOLDER}/assets/questions.json"),
        &questions.to_string(),
    );
    fixture
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
///
/// An answer changes the clause, notes it, removes the question, and with a model key runs an
/// `examine` job for the changed clause.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn an_answer_changes_the_clause_and_the_keeper_sits_the_exam() {
    let fixture = build_asked_project();
    let listed = fixture.build_engine(Options::default()).list_questions();
    assert_eq!(
        listed.next.first().map(|next| next.command.as_str()),
        Some("tenet review q-3fa9c1d2 y"),
        "{listed:?}"
    );
    fixture.write_events(&[build_done_event()]);
    let engine = fixture.build_engine(Options {
        has_model_key: true,
        ..Options::default()
    });
    let report = engine
        .answer(
            "q-3fa9c1d2",
            "y",
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert!(report.failure.is_none(), "{report:?}");
    assert!(
        fixture
            .read(&format!("{FOLDER}/CONTRACT.md"))
            .contains("## An empty batch throws.\n\nStated by @macromackie on 2026-11-30."),
        "the clause"
    );
    assert!(
        fixture
            .read(&format!("{FOLDER}/assets/notes.md"))
            .contains("2026-11-30, @macromackie"),
        "the notes"
    );
    assert!(
        !fixture
            .find_root()
            .join(FOLDER)
            .join("assets/questions.json")
            .exists(),
        "the question stayed"
    );
    let request = fixture.request().unwrap();
    assert_eq!(request["job"], json!("examine"), "{request:?}");
    assert_eq!(
        request["payload"]["clauses"],
        json!({"refunds": [derive_clause_id("An empty batch throws.")]}),
        "{request:?}"
    );
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
///
/// Without a model key, the answer is recorded, no worker runs, and the next command is a scan.
#[tokio::test]
async fn an_answer_without_a_key_runs_no_worker() {
    let fixture = build_asked_project();
    let report = fixture
        .build_engine(Options::default())
        .answer(
            "q-3fa9c1d2",
            "y",
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert!(fixture.request().is_none(), "a worker ran");
    assert!(
        report.next.iter().any(|next| next.command == "tenet scan"),
        "{report:?}"
    );
    let unknown = fixture
        .build_engine(Options::default())
        .answer(
            "q-00000000",
            "y",
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await;
    assert_eq!(
        unknown.failure.map(|failure| failure.code),
        Some("unknown_question".to_owned()),
        "an unknown question"
    );
}
