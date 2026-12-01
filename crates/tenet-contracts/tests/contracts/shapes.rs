//! Every shape decodes the JSON of the spec and the shared fixtures, and encodes it back equal.

use core::error::Error;
use std::{fs, path::PathBuf};

use serde::{Serialize, de::DeserializeOwned};
use serde_json::Value;
use tenet_contracts::{
    Case,
    CaseInput,
    Cases,
    Contract,
    ContractChange,
    Edit,
    Finding,
    Question,
    Questions,
    Receipt,
    ReceiptEntry,
    Settings,
    Source,
};

/// The receipt example of the contract-format contract, with hex in place of the elided hashes.
const RECEIPT: &str = include_str!("../examples/receipt.json");

/// The cases example of the contract-format contract.
const CASES: &str = include_str!("../examples/cases.json");

/// The questions example of the contract-format contract.
const QUESTIONS: &str = include_str!("../examples/questions.json");

/// Decodes `value` as `Shape`, encodes it again, and tells whether nothing changed.
fn is_round_trip_stable<Shape>(value: &Value) -> serde_json::Result<bool>
where
    Shape: DeserializeOwned + Serialize,
{
    let decoded: Shape = serde_json::from_value(value.clone())?;
    Ok(serde_json::to_value(&decoded)? == *value)
}

/// Tells whether `json` fails to decode as `Shape`.
fn is_refused<Shape>(json: &str) -> bool
where
    Shape: DeserializeOwned,
{
    serde_json::from_str::<Shape>(json).is_err()
}

/// The JSON values of every file of one fixture folder, or of every line with `use_lines`.
fn read_fixtures(folder: &str, use_lines: bool) -> Result<Vec<Value>, Box<dyn Error>> {
    let directory = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../protocol/fixtures")
        .join(folder);
    let mut values = Vec::new();

    for entry in fs::read_dir(directory)? {
        let text = fs::read_to_string(entry?.path())?;

        if use_lines {
            for line in text.lines() {
                values.push(serde_json::from_str(line)?);
            }
        } else {
            values.push(serde_json::from_str(&text)?);
        }
    }

    Ok(values)
}

/// The fields under `key` of every object in the array `items`.
fn list_each_under<'value>(items: &'value Value, key: &str) -> Vec<&'value Value> {
    items
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item.get(key))
        .collect()
}

/// Checks that `value` decodes as `Shape` and encodes back equal.
fn assert_round_trip<Shape>(value: &Value)
where
    Shape: DeserializeOwned + Serialize,
{
    assert!(
        matches!(is_round_trip_stable::<Shape>(value), Ok(true)),
        "changed on a round trip: {value:?}"
    );
}

/// Checks that `json` does not decode as `Shape`.
fn assert_refused<Shape>(json: &str)
where
    Shape: DeserializeOwned,
{
    assert!(is_refused::<Shape>(json), "accepted: {json:?}");
}

/// Covers the `worker-protocol` contract.
///
/// The `contracts[]` and `settings` of every request.
#[test]
fn requests_round_trip() {
    let requests = read_fixtures("requests", false).unwrap();
    assert_eq!(requests.len(), 8, "one request for each job");

    for request in &requests {
        assert_round_trip::<Settings>(request.get("settings").unwrap());
        assert_round_trip::<Vec<Contract>>(request.get("contracts").unwrap());
        let targets = request.pointer("/payload/targets").unwrap_or(&Value::Null);

        for findings in list_each_under(targets, "findings") {
            assert_round_trip::<Vec<Finding>>(findings);
        }
    }
}

/// Covers the `worker-protocol` contract.
///
/// The questions, findings, receipt entries and contract changes inside events.
#[test]
fn events_round_trip() {
    let events = Value::Array(read_fixtures("events", true).unwrap());
    let questions = list_each_under(&events, "question");
    let findings = list_each_under(&events, "findings");
    let entries = list_each_under(&events, "entry");
    let changes = list_each_under(&events, "change");

    for found in [&questions, &findings, &entries, &changes] {
        assert!(!found.is_empty(), "the fixtures hold each shape");
    }

    questions
        .into_iter()
        .for_each(assert_round_trip::<Question>);
    findings
        .into_iter()
        .for_each(assert_round_trip::<Vec<Finding>>);
    entries
        .into_iter()
        .for_each(assert_round_trip::<ReceiptEntry>);
    changes
        .into_iter()
        .for_each(assert_round_trip::<ContractChange>);
}

/// Covers the `contract-format` contract.
///
/// `receipt.json`, a cases file and `questions.json` as the contract shows them.
#[test]
fn contract_format_examples_round_trip() {
    assert_round_trip::<Receipt>(&serde_json::from_str(RECEIPT).unwrap());
    assert_round_trip::<Cases>(&serde_json::from_str(CASES).unwrap());
    assert_round_trip::<Questions>(&serde_json::from_str(QUESTIONS).unwrap());
}

/// Covers the `worker-protocol` contract.
///
/// An unknown field in a request or an event is an error for the side that reads it.
#[test]
fn unknown_fields_are_refused() {
    assert_refused::<Receipt>(&RECEIPT.replacen('{', r#"{"extra": 1,"#, 1));
    assert_refused::<Cases>(&CASES.replacen('{', r#"{"extra": 1,"#, 1));
    assert_refused::<Questions>(&QUESTIONS.replacen('{', r#"{"extra": 1,"#, 1));
    assert_refused::<Case>(
        r#"{"name":"a","kind":"good","expected":"holds","why":"w","edits":[],"extra":1}"#,
    );
    assert_refused::<Source>(r#"{"type":"observed","extra":1}"#);
    assert_refused::<Source>(r#"{"type":"stated","by":"@macromackie","extra":1}"#);
    assert_refused::<ContractChange>(r#"{"drop_clause":{"id":"a"},"set_governs":{"governs":[]}}"#);
    assert_refused::<ContractChange>(r#"{"drop_clause":{"id":"a","extra":1}}"#);
}

/// Covers the `contract-format` contract.
///
/// Every fixed `schema` value is checked on read.
#[test]
fn wrong_schema_is_refused() {
    assert_refused::<Receipt>(&RECEIPT.replace("tenet.receipt/1", "tenet.receipt/2"));
    assert_refused::<Cases>(&CASES.replace("tenet.cases/1", "tenet.receipt/1"));
    assert_refused::<Questions>(&QUESTIONS.replace("tenet.questions/1", "tenet.questions/0"));
}

/// Covers `contract-format: a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or`.
///
/// A case has `edits` or `tree`, never both.
#[test]
fn case_needs_edits_or_tree() {
    let both = r#"{"name":"a","kind":"good","expected":"holds","why":"w","edits":[],"tree":"t"}"#;
    assert_refused::<Case>(both);
    assert_refused::<Case>(r#"{"name":"a","kind":"good","expected":"holds","why":"w"}"#);
}

/// Covers `contract-format: a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or`.
///
/// An edit with an empty `find` adds a file, so it is read and written as it is.
#[test]
fn an_edit_with_an_empty_find_is_read() {
    let added = serde_json::json!({
        "name": "cap-in-new-file", "kind": "rewrite", "expected": "holds", "why": "w",
        "edits": [{ "path": "src/cap.ts", "find": "", "replace": "export const cap = 1;\n" }],
    });
    assert_round_trip::<Case>(&added);
    let case: Case = serde_json::from_value(added).unwrap();
    let edit = Edit {
        find: String::new(),
        line: None,
        occurrence: None,
        path: "src/cap.ts".to_owned(),
        replace: "export const cap = 1;\n".to_owned(),
    };
    assert_eq!(case.input, CaseInput::Edits(vec![edit]));
}

/// Covers the `worker-protocol` contract.
///
/// `surface` is "all" or a list, and a contract's nullable fields are present.
#[test]
fn surface_and_nullable_fields() {
    assert_round_trip::<Settings>(&serde_json::json!({
        "budget_usd": 1.5_f64,
        "fixed": { "surface": "all" },
        "models": { "examiner": "e", "keeper": "k", "lead": "l" },
        "private": true,
    }));
    let some = serde_json::json!({
        "budget_usd": 1.5_f64,
        "fixed": { "surface": "some" },
        "models": { "examiner": "e", "keeper": "k", "lead": "l" },
        "private": true,
    });
    drop(serde_json::from_value::<Settings>(some).unwrap_err());
    let contract = serde_json::json!({
        "clauses": [], "description": "d", "dir": "x/.contracts/c", "document": "", "governed": [],
        "governs": ["**"], "kind": null, "name": "c", "notes": null, "pack": null, "receipt": null,
        "scope": "x", "title": "C",
    });
    assert_round_trip::<Contract>(&contract);
    let mut missing = contract;
    drop(missing.as_object_mut().unwrap().remove("notes"));
    drop(serde_json::from_value::<Contract>(missing).unwrap_err());
}
