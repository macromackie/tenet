use alloc::collections::BTreeSet;

use tenet_contracts::State;
use tenet_report::{Command, Failure, FileOutcome, Report};
use tenet_worker::{AskPayload, FixPayload, FixTarget, Payload};
use tokio::time::Instant;

use crate::{
    Cancel,
    Sink,
    close::{Job, finish, read_verdicts, run_reported},
    context::Context,
    failure::{build_failure, from_problem},
    outcome::build_step,
    selection::Targets,
    standing::{Standing, list_standings},
};

/// `tenet ask`: one `ask` job with the keeper of `contract`. With no question, the keeper
/// explains the state of its contract. The job may not change the contract.
pub(crate) async fn run_ask(
    context: &Context,
    contract: &str,
    question: Option<&str>,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let started = Instant::now();
    let mut report = context.report(Command::Ask);
    let outcome = async {
        let found = context.find_contract(contract).ok_or_else(|| {
            build_failure(
                "unknown_contract",
                format!("No contract is named {contract:?}."),
                "Run `tenet` to see the contracts and their names.",
            )
        })?;
        let job = Job {
            command: Command::Ask,
            contracts: vec![found.clone()],
            covered_names: BTreeSet::new(),
            names: BTreeSet::from([found.name.clone()]),
            payload: Payload::Ask(AskPayload {
                contract: found.name.clone(),
                from: context.environment.asker,
                question: question.map(str::to_owned),
            }),
        };
        run_reported(context, job, sink, cancel, &mut report).await
    }
    .await;
    finish(&mut report, started, outcome);
    report
}

/// `tenet fix`: one `fix` job for the violated clauses of `target`.
///
/// The target is a contract or a path, or with none every contract. A violated clause is one whose
/// cached verdict is current. With none, no worker starts and the report says to run `tenet check`.
pub(crate) async fn run_fix(
    context: &Context,
    target: Option<&str>,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let started = Instant::now();
    let mut report = context.report(Command::Fix);
    let outcome = repair(context, target, sink, cancel, &mut report).await;
    finish(&mut report, started, outcome);
    report
}

async fn repair(
    context: &Context,
    target: Option<&str>,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    let fixes = find_violated_targets(context, target)?;

    if fixes.is_empty() {
        let why = "No violated clause is known here. Run a check first.".to_owned();
        report.next.push(build_step("tenet check", why));

        return Ok(());
    }

    let job = Job {
        command: Command::Fix,
        contracts: context.loaded.contracts.clone(),
        covered_names: BTreeSet::new(),
        names: fixes.iter().map(|fixed| fixed.contract.clone()).collect(),
        payload: Payload::Fix(FixPayload { targets: fixes }),
    };
    run_reported(context, job, sink, cancel, report).await?;
    let applied = report.patch.as_ref().is_some_and(|patch| {
        patch
            .files
            .iter()
            .any(|file| file.outcome != FileOutcome::LeftAlone)
    });

    if applied {
        let why = "Confirm that every contract still holds.".to_owned();
        report.next.push(build_step("tenet check", why));
    }

    Ok(())
}

/// The violated clauses of `target`, or of every contract, with the findings of their current
/// cached verdicts.
fn find_violated_targets(
    context: &Context,
    target: Option<&str>,
) -> Result<Vec<FixTarget>, Box<Failure>> {
    let targets: Vec<String> = target.into_iter().map(str::to_owned).collect();
    let read = Targets::read(context, &context.loaded, &targets)?;
    let verdicts = read_verdicts(context)?;
    let mut fixes = Vec::new();

    for contract in context.loaded.contracts.iter().filter(|contract| {
        targets.is_empty()
            || read.names.contains(&contract.name)
            || read.has_governed_file(contract)
    }) {
        for (clause, standing) in
            list_standings(context.read_root(), contract, &context.settings.models)
                .map_err(from_problem)?
        {
            let Standing::Ready { key } = standing else {
                continue;
            };
            let found = verdicts.find(&key, &contract.name, &clause.id);

            if let Some(line) = found.filter(|line| line.state == State::Violated) {
                fixes.push(FixTarget {
                    clause: clause.id,
                    contract: contract.name.clone(),
                    findings: line
                        .findings
                        .iter()
                        .map(|each| each.finding.clone())
                        .collect(),
                });
            }
        }
    }

    Ok(fixes)
}
