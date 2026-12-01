//! Open questions, their ids, and answering one into the contract and the keeper's notes.

use std::{fs, path::Path};

use serde_json::Value;
use tenet_contracts::{
    Answerer,
    FileChange,
    Problem,
    Question,
    QuestionEffect,
    QuestionKind,
    QuestionOption,
    Questions,
    Source,
    add_question,
    answer_question,
    derive_question_id,
    parse_document,
    read_questions,
    write_questions,
};

use crate::requests::read_request;

const FOLDER: &str = "packages/billing/.contracts/refunds";

const QUESTIONS: &str = include_str!("../examples/questions.json");

const ID: &str = "q-3fa9c1d2";

fn build_answerer() -> Answerer {
    Answerer {
        by: "Ada Lovelace".to_owned(),
        on: "2026-12-01".to_owned(),
    }
}

/// The request fixture's contract with the spec's example question, and its document.
fn write_project(root: &Path) -> String {
    let request = read_request("check").unwrap_or(Value::Null);
    let document = request
        .pointer("/contracts/0/document")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let directory = root.join(FOLDER);
    fs::create_dir_all(directory.join("assets")).unwrap_or_default();
    fs::write(directory.join("CONTRACT.md"), &document).unwrap_or_default();
    fs::write(directory.join("assets/questions.json"), QUESTIONS).unwrap_or_default();
    document
}

fn read(root: &Path, path: &str) -> Option<String> {
    fs::read_to_string(root.join(FOLDER).join(path)).ok()
}

fn with_effect(effect: QuestionEffect, clause: Option<&str>) -> Question {
    Question {
        asked_by: tenet_contracts::Role::Keeper,
        clause: clause.map(str::to_owned),
        detail: None,
        id: String::new(),
        kind: QuestionKind::NewClause,
        line: None,
        options: vec![QuestionOption {
            effect,
            key: "y".to_owned(),
            label: "yes".to_owned(),
        }],
        path: None,
        text: "Is this so?".to_owned(),
    }
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn answering_state_replaces_the_clause_as_stated_records_it_and_removes_the_question() {
    let root = tempfile::tempdir().unwrap();
    let document = write_project(root.path());
    let answered = answer_question(root.path(), FOLDER, ID, "y", &build_answerer()).unwrap();
    assert_eq!(
        answered.clause.as_deref(),
        Some("an-empty-batch-throws-emptyinput")
    );
    let expected = document
        .replace(
            "## An empty batch returns an empty result.",
            "## An empty batch throws EmptyInput.",
        )
        .replace("\nObserved.\n", "\nStated by Ada Lovelace on 2026-12-01.\n");
    assert_eq!(answered.document.as_deref(), Some(expected.as_str()));
    assert_eq!(
        read(root.path(), "CONTRACT.md").as_deref(),
        Some(expected.as_str())
    );
    let parsed = parse_document(&format!("{FOLDER}/CONTRACT.md"), &expected).unwrap();
    assert!(parsed.clauses.iter().any(|clause| {
        clause.source
            == Source::Stated {
                by: Some("Ada Lovelace".to_owned()),
                on: Some("2026-12-01".to_owned()),
            }
    }));
    assert_eq!(
        read(root.path(), "assets/notes.md").unwrap(),
        "## Answers\n\n- 2026-12-01, Ada Lovelace: export() used to return [] for an empty input. \
         It now throws EmptyInput. Answer: intended: update the clause\n"
    );
    assert_eq!(
        read(root.path(), "assets/questions.json"),
        None,
        "an empty list removes the file"
    );
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn answering_fix_changes_nothing_in_the_contract() {
    let root = tempfile::tempdir().unwrap();
    let document = write_project(root.path());
    fs::write(
        root.path().join(FOLDER).join("assets/notes.md"),
        "## Scope\n\nOnly cents.\n\n## Learned\n\nRounding is in one place.\n",
    )
    .unwrap();
    let answered = answer_question(root.path(), FOLDER, ID, "n", &build_answerer()).unwrap();
    assert_eq!(answered.document, None);
    assert_eq!(answered.clause, None);
    assert_eq!(read(root.path(), "CONTRACT.md").unwrap(), document);
    let notes = read(root.path(), "assets/notes.md").unwrap();
    assert!(
        notes.starts_with("## Scope\n\nOnly cents.\n\n## Answers\n\n- 2026-12-01, Ada Lovelace: ")
    );
    assert!(notes.ends_with(
        "Answer: not intended: restore the old behavior\n\n## Learned\n\nRounding is in one \
         place.\n"
    ));
}

/// Store a drop, a note and a new-clause question, and return the drop question.
fn store_three(root: &Path) -> Result<Question, Problem> {
    let drop = with_effect(
        QuestionEffect::Drop {},
        Some("an-empty-batch-returns-an-empty-result"),
    );
    let note = with_effect(
        QuestionEffect::Note {
            text: "Batches are never empty in production.".to_owned(),
        },
        None,
    );
    let new = Question {
        text: "Add a clause?".to_owned(),
        ..with_effect(
            QuestionEffect::State {
                sentence: "A refund is logged.".to_owned(),
            },
            Some("missing-clause"),
        )
    };

    for question in [&drop, &note, &new] {
        let _added: FileChange = add_question(root, FOLDER, question)?;
    }

    Ok(drop)
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn answering_drop_note_and_a_new_state_apply_their_effects() {
    let root = tempfile::tempdir().unwrap();
    drop(write_project(root.path()));
    let questions = Questions {
        questions: vec![],
        schema: tenet_contracts::QuestionsSchema::V1,
    };
    write_questions(root.path(), FOLDER, &questions).unwrap();
    let first_drop = store_three(root.path()).unwrap();
    let is_stored_once =
        add_question(root.path(), FOLDER, &first_drop).unwrap() == FileChange::Unchanged;
    assert!(is_stored_once, "the same question is stored once");
    let ids: Vec<String> = read_questions(root.path(), FOLDER)
        .unwrap()
        .unwrap()
        .questions
        .into_iter()
        .map(|question| question.id)
        .collect();
    assert_eq!(ids.len(), 3);
    let first = ids.first().unwrap();
    let answerer = build_answerer();
    let after_drop = answer_question(root.path(), FOLDER, first, "y", &answerer).unwrap();
    assert!(!after_drop.document.unwrap().contains("An empty batch"));
    let after_note = answer_question(
        root.path(),
        FOLDER,
        ids.get(1).map_or("", String::as_str),
        "y",
        &answerer,
    )
    .unwrap();
    assert_eq!(after_note.document, None);
    let added = answer_question(root.path(), FOLDER, ids.last().unwrap(), "y", &answerer).unwrap();
    assert!(
        added
            .document
            .unwrap()
            .ends_with("## A refund is logged.\n\nStated by Ada Lovelace on 2026-12-01.\n")
    );
    let notes = read(root.path(), "assets/notes.md").unwrap();
    assert_eq!(
        notes
            .lines()
            .filter(|line| line.starts_with("- 2026-12-01"))
            .count(),
        3
    );
    assert!(notes.contains("Answer: yes Note: Batches are never empty in production."));
    assert_eq!(read(root.path(), "assets/questions.json"), None);
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn an_unknown_question_or_key_is_refused_and_writes_nothing() {
    let root = tempfile::tempdir().unwrap();
    let document = write_project(root.path());
    let key = answer_question(root.path(), FOLDER, ID, "x", &build_answerer()).unwrap_err();
    assert_eq!(key.help.as_deref(), Some("Answer with one of: y, n."));
    let unknown =
        answer_question(root.path(), FOLDER, "q-00000000", "y", &build_answerer()).unwrap_err();
    assert!(unknown.message.contains("q-00000000"));
    assert_eq!(read(root.path(), "CONTRACT.md").unwrap(), document);
    assert_eq!(
        read(root.path(), "assets/questions.json").unwrap(),
        QUESTIONS
    );
    assert_eq!(read(root.path(), "assets/notes.md"), None);
}

/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn a_question_id_is_q_and_8_hex_of_the_hash_of_kind_clause_and_text() {
    let id = derive_question_id(QuestionKind::BehaviorChange, Some("a-b"), "Why?");
    let hash = blake3::hash(b"behavior_change\0a-b\0Why?").to_hex();
    assert_eq!(id, format!("q-{}", hash.get(..8).unwrap()));
    assert_ne!(
        derive_question_id(QuestionKind::Split, Some("a-b"), "Why?"),
        id
    );
    assert_ne!(
        derive_question_id(QuestionKind::BehaviorChange, None, "Why?"),
        id
    );
    assert_ne!(
        derive_question_id(QuestionKind::BehaviorChange, Some("a-b"), "Why not?"),
        id
    );
}
