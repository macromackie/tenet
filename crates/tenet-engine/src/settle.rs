use alloc::collections::{BTreeMap, BTreeSet};

use tenet_contracts::{
    Clause,
    Contract,
    DecidedBy,
    Finding,
    Loaded,
    Problem,
    Reason,
    Source,
    State,
};
use tenet_report::{ClauseReport, ContractReport, FindingReport};
use tenet_worker::ClauseDecided;

use crate::{
    context::Context,
    fold::Decision,
    standing::{Standing, list_standings},
    verdicts::{VerdictLine, Verdicts},
};

/// How many lines of a failing check's output a finding keeps.
const OUTPUT_LINES: usize = 20;

/// What to report for a clause that could be decided but was neither decided nor cached.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Missing {
    Omit,
    Unverified(Reason),
}

/// The clause reports of some contracts, and the verdicts to cache.
#[derive(Debug, Default)]
pub(crate) struct Settled {
    pub contracts: Vec<ContractReport>,
    pub lines: Vec<VerdictLine>,
}

/// Report every clause of the contracts of `loaded` that `names` lists, in the order of
/// `loaded` and in document order.
///
/// A clause a job decided has that verdict. Any other clause is unverified for its standing's
/// reason, or has its cached verdict, or is reported as `missing` says.
pub(crate) fn settle(
    context: &Context,
    loaded: &Loaded,
    names: &BTreeSet<String>,
    decisions: &BTreeMap<(String, String), Decision>,
    verdicts: &Verdicts,
    missing: Missing,
) -> Result<Settled, Problem> {
    let mut settled = Settled::default();

    for contract in loaded
        .contracts
        .iter()
        .filter(|contract| names.contains(&contract.name))
    {
        let mut clauses = Vec::new();

        for (clause, standing) in
            list_standings(context.read_root(), contract, &context.settings.models)?
        {
            let at = (contract.name.clone(), clause.id.clone());
            let Some(decision) = decisions.get(&at) else {
                clauses.extend(build_known_report(
                    &contract.name,
                    &clause,
                    &standing,
                    verdicts,
                    missing,
                ));
                continue;
            };
            let report = build_decided_report(contract, &clause, &decision.event);

            if let (true, Standing::Ready { key }) = (decision.is_cacheable, &standing) {
                settled
                    .lines
                    .push(build_verdict_line(key, &contract.name, &report));
            }

            clauses.push(report);
        }

        settled.contracts.push(ContractReport {
            clauses,
            directory: contract.directory.clone(),
            kind: contract.kind,
            name: contract.name.clone(),
            pack: contract.pack.clone(),
        });
    }

    Ok(settled)
}

/// The report of a clause whose verdict was cached.
fn build_cached_report(clause: &Clause, line: &VerdictLine) -> ClauseReport {
    ClauseReport {
        by: line.by,
        did_hit_cache: true,
        findings: line.findings.clone(),
        id: clause.id.clone(),
        reason: line.reason,
        sentence: clause.sentence.clone(),
        source: clause.source.clone(),
        state: line.state,
    }
}

/// The report of a clause a job decided. An observed clause records what the code does today,
/// so a failure of one is never `violated`: it is `unverified` with reason `behavior_changed`.
fn build_decided_report(
    contract: &Contract,
    clause: &Clause,
    event: &ClauseDecided,
) -> ClauseReport {
    let (state, reason) = match (event.state, &clause.source) {
        (State::Violated, Source::Observed {}) => {
            (State::Unverified, Some(Reason::BehaviorChanged))
        },
        (State::Unverified, _) => {
            (
                State::Unverified,
                Some(event.reason.unwrap_or(Reason::KeeperError)),
            )
        },
        (State::Holds | State::Violated, _) => (event.state, None),
    };
    ClauseReport {
        by: event.by,
        did_hit_cache: false,
        findings: list_findings(&contract.directory, event),
        id: clause.id.clone(),
        reason,
        sentence: clause.sentence.clone(),
        source: clause.source.clone(),
        state,
    }
}

/// The findings of a verdict, with how each was found.
///
/// When no keeper explained a failing
/// check, a finding carries the tail of its output, and a failing check with no finding gets
/// one at the check's file.
fn list_findings(directory: &str, event: &ClauseDecided) -> Vec<FindingReport> {
    let check_file = event.check.as_ref().and_then(|check| {
        check
            .run
            .iter()
            .find_map(|argument| argument.split_once("{assets}/").map(|(_, rest)| rest))
            .map(str::to_owned)
    });
    let found_by = match event.by {
        DecidedBy::None => "keeper".to_owned(),
        DecidedBy::Reading => "reading".to_owned(),
        DecidedBy::Script => {
            check_file
                .as_ref()
                .map_or_else(|| "script".to_owned(), |file| format!("script {file}"))
        },
        DecidedBy::SecondReader => "second reader".to_owned(),
    };
    let output = event.check.as_ref().map(|check| take_tail(&check.output));
    let mut findings: Vec<FindingReport> = event
        .findings
        .iter()
        .map(|finding| {
            FindingReport {
                finding: finding.clone(),
                found_by: found_by.clone(),
                output: output.clone().filter(|_| finding.observed.is_none()),
            }
        })
        .collect();

    if findings.is_empty() && event.state == State::Violated && output.is_some() {
        let file = check_file.map_or_else(String::new, |file| format!("/{file}"));
        findings.push(FindingReport {
            finding: Finding {
                column: None,
                end_column: None,
                end_line: None,
                expected: None,
                fix: None,
                label: "the check failed".to_owned(),
                line: 1,
                observed: None,
                path: format!("{directory}/assets{file}"),
            },
            found_by,
            output,
        });
    }

    findings
}

/// The report of a clause no job decided here: unverified for its standing, its cached
/// verdict, or what `missing` says.
fn build_known_report(
    contract: &str,
    clause: &Clause,
    standing: &Standing,
    verdicts: &Verdicts,
    missing: Missing,
) -> Option<ClauseReport> {
    match standing {
        Standing::Unverified(reason) => Some(build_unverified(clause, *reason)),
        Standing::Ready { key } => {
            match (verdicts.find(key, contract, &clause.id), missing) {
                (Some(cached), _) => Some(build_cached_report(clause, cached)),
                (None, Missing::Omit) => None,
                (None, Missing::Unverified(reason)) => Some(build_unverified(clause, reason)),
            }
        },
    }
}

/// The cache line of a decided clause.
fn build_verdict_line(key: &str, contract: &str, report: &ClauseReport) -> VerdictLine {
    VerdictLine {
        by: report.by,
        clause: report.id.clone(),
        contract: contract.to_owned(),
        findings: report.findings.clone(),
        key: key.to_owned(),
        reason: report.reason,
        state: report.state,
    }
}

/// The last lines of a check's output.
fn take_tail(output: &str) -> String {
    let lines: Vec<&str> = output.lines().collect();
    let kept = lines
        .get(lines.len().saturating_sub(OUTPUT_LINES)..)
        .unwrap_or_default();
    let mut text = kept.join("\n");

    if !text.is_empty() {
        text.push('\n');
    }

    text
}

/// The report of an unverified clause.
pub(crate) fn build_unverified(clause: &Clause, reason: Reason) -> ClauseReport {
    ClauseReport {
        by: DecidedBy::None,
        did_hit_cache: false,
        findings: Vec::new(),
        id: clause.id.clone(),
        reason: Some(reason),
        sentence: clause.sentence.clone(),
        source: clause.source.clone(),
        state: State::Unverified,
    }
}
