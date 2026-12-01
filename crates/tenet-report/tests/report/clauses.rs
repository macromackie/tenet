//! One test or more per clause of `report`, each named in a comment: one value, its JSON and the
//! exit code.

use serde_json::Value;
use tenet_contracts::{DecidedBy, Kind, Reason, State};
use tenet_report::{Command, Report, exit_code, render_json, render_pull_request, render_terminal};

use crate::{
    build::{
        build_clause,
        build_contract,
        build_counts,
        build_finding,
        build_question,
        build_stated_source,
        build_unverified,
        build_violated,
        report,
    },
    golden::{PLAIN, render_plain},
    screens,
};

/// Covers `report: every-command-builds-one-report-value-and-the-terminal-json-and`.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn renderings_come_from_the_value_and_the_given_sources_alone() {
    let (_, report, files) = screens::list_screens()
        .into_iter()
        .find(|(name, ..)| *name == "check-violated")
        .unwrap();
    let terminal = render_terminal(&report, &PLAIN, &files);
    assert_eq!(terminal, render_terminal(&report, &PLAIN, &files));
    let card: String = terminal.split("\n\n").next().unwrap().to_owned();
    assert!(
        render_pull_request(&report, &files).contains(&card),
        "the pull request shows the same card"
    );
    assert!(terminal.contains(" 41 │   const ms = opts.timeout || DEFAULT_MS"));
    assert!(
        !render_plain(&report).contains(" 41 │"),
        "without the source, no snippet is drawn"
    );
}

/// Covers the `report` contract.
///
/// The report goes to standard output: with `--json`, one JSON document and a final newline.
#[test]
fn json_is_one_document_with_a_final_newline() {
    for (name, report, _) in screens::list_screens() {
        let text = render_json(&report).unwrap();
        assert!(text.ends_with("}\n"), "{name:?}");
        assert!(!text.ends_with("\n\n"), "{name:?}");
        let mut stream = serde_json::Deserializer::from_str(&text).into_iter::<Value>();
        assert!(stream.next().is_some_and(|value| value.is_ok()));
        assert!(
            stream.next().is_none(),
            "{name:?} holds more than one document"
        );
    }
}

fn exit_fixtures() -> [tenet_report::ContractReport; 3] {
    let source = || build_stated_source("@macromackie", "2026-11-30");
    [
        build_contract(
            "a",
            Kind::Function,
            vec![build_clause(
                "A holds.",
                source(),
                State::Holds,
                DecidedBy::Script,
            )],
        ),
        build_contract(
            "b",
            Kind::Function,
            vec![build_unverified("B is open.", source(), Reason::Budget)],
        ),
        build_contract(
            "c",
            Kind::Function,
            vec![build_violated(
                "C breaks.",
                source(),
                DecidedBy::Script,
                build_finding("c.ts", 1, None, "here", "reading"),
            )],
        ),
    ]
}

/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
///
/// The highest applicable of 3, then 1, then 2, then 0 wins.
#[test]
fn exit_code_follows_the_precedence() {
    let [holds, open, broken] = exit_fixtures();
    let check = |contracts: Vec<_>| {
        Report {
            contracts,
            ..report(Command::Check, 3)
        }
    };
    assert_eq!(exit_code(&check(vec![holds.clone()])), 0);
    assert_eq!(exit_code(&check(vec![holds.clone(), open.clone()])), 2);
    assert_eq!(exit_code(&check(vec![open, broken.clone()])), 1);
    let asked = Report {
        questions: vec![build_question("a", "q-1", "Is it?", None, None)],
        ..check(vec![holds])
    };
    assert_eq!(exit_code(&asked), 2);
    let failed = Report {
        failure: screens::build_worker_failure().failure,
        ..check(vec![broken])
    };
    assert_eq!(exit_code(&failed), 3);
    let counted = Report {
        summary: build_counts(1, 1, 0),
        ..report(Command::Scan, 1)
    };
    assert_eq!(exit_code(&counted), 1);
}

/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
///
/// `tenet` with no arguments and `tenet ask` exit 0 unless Tenet failed.
#[test]
fn home_and_ask_exit_zero_unless_tenet_failed() {
    let [_, open, broken] = exit_fixtures();
    let home = Report {
        contracts: vec![broken.clone(), open],
        ..report(Command::Home, 2)
    };
    assert_eq!(exit_code(&home), 0);
    let ask = Report {
        contracts: vec![broken],
        ..report(Command::Ask, 1)
    };
    assert_eq!(exit_code(&ask), 0);
    assert_eq!(
        exit_code(&Report {
            failure: screens::build_worker_failure().failure,
            ..ask
        }),
        3
    );
}

/// Covers `report: the-json-rendering-is-the-report-value-itself-with-schema-id`.
///
/// Keys are snake case, enumerations lower-case strings, and absent optional values are omitted.
#[test]
fn json_is_the_value_with_its_schema_id() {
    let value: Value =
        serde_json::from_str(&render_json(&screens::check_violated()).unwrap()).unwrap();
    assert_eq!(
        value.pointer("/schema"),
        Some(&Value::from("tenet.report/1"))
    );
    assert_eq!(value.pointer("/command"), Some(&Value::from("check")));
    assert_eq!(
        value.pointer("/contracts/0/clauses/1/reason"),
        Some(&Value::from("no_model"))
    );
    assert_eq!(
        value.pointer("/contracts/0/clauses/0/findings/0/found_by"),
        Some(&Value::from("script checks/zero-disables.test.ts"))
    );
    assert!(value.pointer("/answer").is_none());
    assert!(value.pointer("/summary/catch_rate").is_none());
    let text = render_json(&screens::check_violated()).unwrap();
    assert_eq!(
        text,
        format!("{}\n", serde_json::to_string_pretty(&value).unwrap()),
        "keys are sorted"
    );
    assert_snake_keys(&value);
}

fn assert_snake_keys(value: &Value) {
    match value {
        Value::Object(map) => {
            for (key, item) in map {
                let snake = key
                    .chars()
                    .all(|character| character.is_ascii_lowercase() || character == '_');
                assert!(snake, "{key:?} is not snake case");
                assert_snake_keys(item);
            }
        },
        Value::Array(items) => items.iter().for_each(assert_snake_keys),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {},
    }
}
