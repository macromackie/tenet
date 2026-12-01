//! The real engine behind the binary, on the verbs that need no worker.

use core::error::Error;

use serde_json::Value;

use crate::{
    decode_text,
    find_single_document,
    project::{FOLDER, Fixture, QUESTIONS, REFUNDS},
    read_failure_code,
    schema::find_breaks,
};

/// A report document, its exit code, and where it breaks the schema.
type Reported = (Value, Option<i32>, Vec<String>);

/// The one JSON document of `arguments` in `fixture`, its exit code, and the schema's complaints.
fn report(fixture: &Fixture, arguments: &[&str]) -> Result<Reported, Box<dyn Error>> {
    let output = fixture.run(arguments)?;
    let document = find_single_document(&output)?.ok_or("no single JSON document")?;
    let broken = find_breaks(&document)?;
    Ok((document, output.status.code(), broken))
}

/// Covers `commands: tenet-with-no-arguments-calls-no-model-starts-no-worker-and`.
#[test]
fn home_reads_an_empty_folder_and_a_project_without_writing() {
    for fixture in [
        Fixture::create_empty().unwrap(),
        Fixture::create_refunds().unwrap(),
    ] {
        let before = fixture.take_snapshot().unwrap();
        let shown = fixture.run(&[]).unwrap();
        assert_eq!(
            shown.status.code(),
            Some(0_i32),
            "{:?}",
            decode_text(&shown.stderr)
        );
        assert!(!shown.stdout.is_empty());
        let (document, code, broken) = report(&fixture, &["--json"]).unwrap();
        assert_eq!(code, Some(0_i32));
        assert_eq!(broken, Vec::<String>::new());
        assert_eq!(document.get("command"), Some(&Value::from("home")));
        let contracts = usize::from(!before.is_empty());
        assert_eq!(
            document
                .pointer("/project/contracts")
                .and_then(Value::as_u64),
            u64::try_from(contracts).ok()
        );
        assert_eq!(
            fixture.take_snapshot().unwrap(),
            before,
            "home wrote a file"
        );
        assert!(!fixture.has_node_started(), "home started a worker");
    }
}

/// Covers `clause-state: a-clause-whose-receipt-entry-is-missing-or-not-current-is`.
#[test]
fn check_without_receipts_leaves_every_clause_unexamined_and_starts_no_worker() {
    let fixture = Fixture::create_refunds().unwrap();
    let shown = fixture.run(&["check"]).unwrap();
    assert_eq!(shown.status.code(), Some(2_i32));
    assert!(decode_text(&shown.stdout).contains("the clause has no exam yet"));
    let (document, code, broken) = report(&fixture, &["check", "--json"]).unwrap();
    assert_eq!(code, Some(2_i32));
    assert_eq!(broken, Vec::<String>::new());
    let clauses = document
        .pointer("/contracts/0/clauses")
        .and_then(Value::as_array)
        .unwrap();
    assert_eq!(clauses.len(), 2);

    for clause in clauses {
        assert_eq!(clause.get("state"), Some(&Value::from("unverified")));
        assert_eq!(clause.get("reason"), Some(&Value::from("not_examined")));
    }

    assert!(!fixture.has_node_started(), "check started a worker");
}

/// Covers `commands: tenet-review-records-each-answer-in-the-contract-and-in-the`.
///
/// Covers `contract-format: questions-json-holds-the-open-questions-of-a-contract`.
#[test]
fn an_answer_states_the_clause_records_it_in_the_notes_and_removes_the_question() {
    let fixture = Fixture::create_refunds().unwrap();
    fixture
        .write(&format!("{FOLDER}/assets/questions.json"), QUESTIONS)
        .unwrap();
    let (document, code, broken) =
        report(&fixture, &["review", "q-3fa9c1d2", "y", "--json"]).unwrap();
    assert_eq!(code, Some(0_i32), "{document:?}");
    assert_eq!(broken, Vec::<String>::new());
    let contract = fixture.read(&format!("{FOLDER}/CONTRACT.md")).unwrap();
    let (head, stated) = contract
        .split_once("## An empty batch throws EmptyInput.\n\nStated by Test Person on ")
        .unwrap();
    assert!(REFUNDS.starts_with(head), "{contract:?}");
    let (today, rest) = stated.split_at(10);
    assert_eq!(
        rest,
        ".\n\n## A refund is never negative.\n\nStated by Ada on 2026-11-01.\n"
    );
    let notes = fixture.read(&format!("{FOLDER}/assets/notes.md")).unwrap();
    let line = format!(
        "## Answers\n\n- {today}, Test Person: export() used to return [] for an empty input. It \
         now throws EmptyInput. Answer: intended: update the clause\n"
    );
    assert_eq!(notes, line);
    let questions = fixture
        .project
        .path()
        .join(FOLDER)
        .join("assets/questions.json");
    assert!(!questions.exists(), "the answered question is removed");
    let written: Vec<&str> = document
        .get("changes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|change| change.get("path").and_then(Value::as_str))
        .collect();
    assert_eq!(
        written,
        [
            ".contracts/refunds/CONTRACT.md",
            ".contracts/refunds/assets/notes.md",
            ".contracts/refunds/assets/questions.json"
        ]
    );
    assert!(!fixture.has_node_started(), "the answer started a worker");
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn asking_an_unknown_contract_fails_with_one_message() {
    let fixture = Fixture::create_refunds().unwrap();
    let shown = fixture.run(&["ask", "nothing"]).unwrap();
    assert_eq!(shown.status.code(), Some(3_i32));
    assert!(decode_text(&shown.stderr).starts_with("error  No contract is named \"nothing\"."));
    let (document, code, broken) = report(&fixture, &["ask", "nothing", "--json"]).unwrap();
    assert_eq!(code, Some(3_i32));
    assert_eq!(broken, Vec::<String>::new());
    assert_eq!(
        document.pointer("/failure/code"),
        Some(&Value::from("unknown_contract"))
    );
    assert!(!fixture.has_node_started(), "ask started a worker");
}

/// Covers `report: the-json-rendering-is-the-report-value-itself-with-schema-id`.
#[test]
fn a_malformed_tenet_toml_is_a_document_failure_that_fits_the_schema() {
    let fixture = Fixture::create_refunds().unwrap();
    fixture.write("tenet.toml", "[pack]\nbogus = 1\n").unwrap();

    for verb in ["check", "review"] {
        let output = fixture.run(&[verb, "--json"]).unwrap();
        assert_eq!(
            read_failure_code(&output).unwrap().as_deref(),
            Some("document")
        );
        let document = find_single_document(&output).unwrap().unwrap();
        assert_eq!(
            find_breaks(&document).unwrap(),
            Vec::<String>::new(),
            "{verb:?}"
        );
    }

    let (document, code, broken) = report(&fixture, &["--json"]).unwrap();
    assert_eq!(code, Some(3_i32), "{document:?}");
    assert_eq!(broken, Vec::<String>::new());
}
