//! Small builders for report values.

use alloc::collections::BTreeMap;

use tenet_contracts::{
    DecidedBy,
    Finding,
    Fix,
    Kind,
    PieceKind,
    Question,
    QuestionEffect,
    QuestionKind,
    QuestionOption,
    Reason,
    Role,
    Source,
    State,
};
use tenet_report::{
    ClauseReport,
    Command,
    ContractReport,
    FindingReport,
    Next,
    Piece,
    Project,
    QuestionReport,
    Report,
    Split,
    Summary,
};

/// An empty report of `command` for the project `my-app`.
pub(crate) fn report(command: Command, contracts: usize) -> Report {
    Report::new(
        command,
        Project {
            contracts,
            name: "my-app".to_owned(),
            packs: vec!["typescript".to_owned()],
            root: "/work/my-app".to_owned(),
        },
    )
}

/// A summary with these counts and nothing else.
pub(crate) fn build_counts(holds: usize, violated: usize, unverified: usize) -> Summary {
    Summary {
        holds,
        unverified,
        violated,
        ..Summary::default()
    }
}

/// A contract with these clauses.
pub(crate) fn build_contract(name: &str, kind: Kind, clauses: Vec<ClauseReport>) -> ContractReport {
    ContractReport {
        clauses,
        directory: format!("packages/{name}/.contracts/{name}"),
        kind: Some(kind),
        name: name.to_owned(),
        pack: None,
    }
}

/// A clause in `state`, decided by `by`, with no finding.
pub(crate) fn build_clause(
    sentence: &str,
    source: Source,
    state: State,
    by: DecidedBy,
) -> ClauseReport {
    ClauseReport {
        by,
        did_hit_cache: false,
        findings: Vec::new(),
        id: derive_slug(sentence),
        reason: None,
        sentence: sentence.to_owned(),
        source,
        state,
    }
}

/// An unverified clause with its reason.
pub(crate) fn build_unverified(sentence: &str, source: Source, reason: Reason) -> ClauseReport {
    ClauseReport {
        reason: Some(reason),
        ..build_clause(sentence, source, State::Unverified, DecidedBy::None)
    }
}

/// A violated clause with one finding.
pub(crate) fn build_violated(
    sentence: &str,
    source: Source,
    by: DecidedBy,
    finding: FindingReport,
) -> ClauseReport {
    ClauseReport {
        findings: vec![finding],
        ..build_clause(sentence, source, State::Violated, by)
    }
}

/// A finding at a line and columns.
pub(crate) fn build_finding(
    path: &str,
    line: usize,
    columns: Option<(usize, usize)>,
    label: &str,
    found_by: &str,
) -> FindingReport {
    FindingReport {
        finding: Finding {
            column: columns.map(|(start, _)| start),
            end_column: columns.map(|(_, end)| end),
            end_line: None,
            expected: None,
            fix: None,
            label: label.to_owned(),
            line,
            observed: None,
            path: path.to_owned(),
        },
        found_by: found_by.to_owned(),
        output: None,
    }
}

/// `finding` with what was observed and expected, and a verified fix.
pub(crate) fn explain_finding(
    mut report: FindingReport,
    observed: &str,
    expected: &str,
    fix: Option<&str>,
) -> FindingReport {
    report.finding.observed = Some(observed.to_owned());
    report.finding.expected = Some(expected.to_owned());
    report.finding.fix = fix.map(|summary| {
        Fix {
            edits: Vec::new(),
            summary: summary.to_owned(),
        }
    });
    report
}

/// A clause stated by a person on a date.
pub(crate) fn build_stated_source(by: &str, on: &str) -> Source {
    Source::Stated {
        by: Some(by.to_owned()),
        on: Some(on.to_owned()),
    }
}

/// A clause derived from evidence.
pub(crate) fn build_derived_source(from: &str) -> Source {
    Source::Derived {
        from: from.to_owned(),
    }
}

/// A row of the map.
pub(crate) fn build_piece(
    path: &str,
    kind: PieceKind,
    holds: usize,
    violated: usize,
    unverified: usize,
) -> Piece {
    Piece {
        holds,
        kind,
        path: path.to_owned(),
        reason: None,
        split: Vec::new(),
        unverified,
        violated,
    }
}

/// One part of a proposed split.
pub(crate) fn split(path: &str, kind: Kind) -> Split {
    Split {
        kind,
        path: path.to_owned(),
    }
}

/// A command to run next.
pub(crate) fn build_next(command: &str, why: &str) -> Next {
    Next {
        command: command.to_owned(),
        why: why.to_owned(),
    }
}

/// A question with the usual two options of a behavior change.
pub(crate) fn build_question(
    contract: &str,
    id: &str,
    text: &str,
    detail: Option<&str>,
    path: Option<&str>,
) -> QuestionReport {
    QuestionReport {
        contract: contract.to_owned(),
        question: Question {
            asked_by: Role::Keeper,
            clause: None,
            detail: detail.map(str::to_owned),
            id: id.to_owned(),
            kind: QuestionKind::BehaviorChange,
            line: None,
            options: vec![
                QuestionOption {
                    effect: QuestionEffect::State {
                        sentence: "An empty input throws EmptyInput.".to_owned(),
                    },
                    key: "y".to_owned(),
                    label: "intended: update the clause".to_owned(),
                },
                QuestionOption {
                    effect: QuestionEffect::Fix {},
                    key: "n".to_owned(),
                    label: "not intended: restore the old behavior".to_owned(),
                },
            ],
            path: path.map(str::to_owned),
            text: text.to_owned(),
        },
    }
}

/// Files by path, with the given lines at the given line numbers and filler elsewhere.
pub(crate) fn build_sources(files: &[(&str, usize, &[&str])]) -> BTreeMap<String, String> {
    files
        .iter()
        .map(|(path, first, lines)| {
            let filler = (1..*first).map(|number| format!("// line {number}"));
            let text: Vec<String> = filler
                .chain(lines.iter().map(|line| (*line).to_owned()))
                .collect();
            ((*path).to_owned(), text.join("\n"))
        })
        .collect()
}

/// The clause id of a sentence, by the contract format's slug rule.
pub(crate) fn derive_slug(sentence: &str) -> String {
    let lowered = sentence.to_lowercase();
    let words: Vec<&str> = lowered
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    words.join("-")
}
