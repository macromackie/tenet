//! The reports a test hands the double: empty, with one clause, with questions, or failed.

use std::path::Path;

use tenet_contracts::{
    DecidedBy,
    Question,
    QuestionEffect,
    QuestionKind,
    QuestionOption,
    Role,
    Source,
    State,
};
use tenet_report::{
    ClauseReport,
    Command,
    ContractReport,
    Failure,
    QuestionReport,
    Report,
    Summary,
};

use crate::{
    failure::{build_failure, build_failure_report},
    model::Verb,
};

/// A report of `command` for the project `my-app`, with nothing in it.
pub(crate) fn report(command: Command) -> Report {
    let placeholder = build_failure("none", String::new(), "");
    let mut built = build_failure_report(Verb::Home, Path::new("/nowhere/my-app"), placeholder);
    built.command = command;
    built.failure = None;
    built.project.contracts = 1;
    built
}

/// A report of `command` with one clause of contract `refunds` in `state`.
pub(crate) fn build_clause_report(command: Command, state: State) -> Report {
    let sentence = "A refund never exceeds its charge.";
    let clause = ClauseReport {
        by: DecidedBy::Script,
        did_hit_cache: false,
        findings: Vec::new(),
        id: "a-refund-never-exceeds-its-charge".to_owned(),
        reason: None,
        sentence: sentence.to_owned(),
        source: Source::Stated {
            by: Some("@macromackie".to_owned()),
            on: Some("2026-11-30".to_owned()),
        },
        state,
    };
    let mut built = report(command);
    built.contracts.push(ContractReport {
        clauses: vec![clause],
        directory: ".contracts/refunds".to_owned(),
        kind: None,
        name: "refunds".to_owned(),
        pack: None,
    });
    built.summary = Summary {
        holds: usize::from(state == State::Holds),
        unverified: usize::from(state == State::Unverified),
        violated: usize::from(state == State::Violated),
        ..Summary::default()
    };
    built
}

/// A review report with the open questions `ids`, each offering `y` and `n`.
pub(crate) fn build_questions_report(ids: &[&str]) -> Report {
    let mut built = report(Command::Review);
    built.questions = ids
        .iter()
        .map(|id| {
            QuestionReport {
                contract: "api".to_owned(),
                question: Question {
                    asked_by: Role::Keeper,
                    clause: None,
                    detail: None,
                    id: (*id).to_owned(),
                    kind: QuestionKind::BehaviorChange,
                    line: None,
                    options: vec![
                        build_option("y", "intended: update the clause"),
                        build_option("n", "not intended"),
                    ],
                    path: None,
                    text: format!("Question {id}."),
                },
            }
        })
        .collect();
    built.summary.questions = ids.len();
    built
}

fn build_option(key: &str, label: &str) -> QuestionOption {
    QuestionOption {
        effect: QuestionEffect::Fix {},
        key: key.to_owned(),
        label: label.to_owned(),
    }
}

/// A report of `command` whose run failed with `code`.
pub(crate) fn build_failed_report(command: Command, code: &str) -> Report {
    Report {
        failure: Some(Failure {
            code: code.to_owned(),
            document: None,
            help: Some("Do the thing.".to_owned()),
            message: format!("It failed with {code}."),
        }),
        ..report(command)
    }
}
