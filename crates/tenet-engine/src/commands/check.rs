use tenet_contracts::Reason;
use tenet_report::{Command, Failure, Report};
use tenet_worker::{CheckPayload, ClauseSelection, Payload};
use tokio::time::Instant;

use crate::{
    Cancel,
    Sink,
    close::{close, finish, read_verdicts},
    context::Context,
    failure::from_problem,
    fold::Fold,
    job::run_job,
    outcome::build_step,
    selection::{Selection, select},
    settle::Missing,
    standing::{Standing, list_standings},
    verdicts::Verdicts,
};

/// The length of a commit id as a report shows it.
const SHORT_COMMIT: usize = 8;

/// `tenet check`: decide every clause of the contracts whose code changed.
///
/// A clause with no current receipt entry is unverified and never sent to the worker. A cached
/// verdict is reported at no cost. Only the other clauses go to one `check` job, and no worker
/// starts when there are none. A check that covers no contract because nothing it looks at
/// changed says so, and names `tenet check --all` as the next command.
pub(crate) async fn check(
    context: &Context,
    targets: &[String],
    include_all: bool,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let started = Instant::now();
    let mut report = context.report(Command::Check);
    let outcome = run(context, targets, include_all, sink, cancel, &mut report).await;
    finish(&mut report, started, outcome);
    report
}

async fn run(
    context: &Context,
    targets: &[String],
    include_all: bool,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    let loaded = &context.loaded;
    let selection = select(context, loaded, targets, include_all)?;

    if !loaded.contracts.is_empty()
        && let Some(notice) = explain_uncovered(&selection, targets)
    {
        report.notices.push(notice);
        report.next.push(build_step(
            "tenet check --all",
            "--all covers the whole repository.".to_owned(),
        ));
    }

    let verdicts = read_verdicts(context)?;
    let pending = list_pending(context, &selection, &verdicts)?;
    let mut fold = Fold::new(context, loaded, Command::Check);

    if !pending.is_empty() {
        let contracts = loaded
            .contracts
            .iter()
            .filter(|contract| pending.contains_key(&contract.name))
            .cloned()
            .collect();
        let payload = Payload::Check(CheckPayload {
            base: selection.base.clone(),
            changed: selection.changed.clone(),
            clauses: pending,
        });
        run_job(&mut fold, contracts, payload, sink, cancel).await;
    }

    close(
        fold,
        &selection.names,
        &verdicts,
        Missing::Unverified(Reason::KeeperError),
        report,
    )
}

/// The clauses of the selected contracts that a job must decide: those with a current receipt
/// entry and no cached verdict.
fn list_pending(
    context: &Context,
    selection: &Selection,
    verdicts: &Verdicts,
) -> Result<ClauseSelection, Box<Failure>> {
    let mut pending = ClauseSelection::new();

    for contract in context
        .loaded
        .contracts
        .iter()
        .filter(|contract| selection.names.contains(&contract.name))
    {
        for (clause, standing) in
            list_standings(context.read_root(), contract, &context.settings.models)
                .map_err(from_problem)?
        {
            let Standing::Ready { key } = standing else {
                continue;
            };

            if verdicts.find(&key, &contract.name, &clause.id).is_none() {
                pending
                    .entry(contract.name.clone())
                    .or_default()
                    .push(clause.id);
            }
        }
    }

    Ok(pending)
}

/// Why a check that compared against a base covers no contract, or `None` when it covers one or
/// compared against nothing.
fn explain_uncovered(selection: &Selection, targets: &[String]) -> Option<String> {
    let base = selection.base.as_deref()?;

    if !selection.names.is_empty() {
        return None;
    }

    if selection.changed.is_empty() {
        let short = base.get(..SHORT_COMMIT).unwrap_or(base);

        return Some(format!(
            "No file changed since the base commit {short:?}, so this check covered no contract."
        ));
    }

    let place = if targets.is_empty() {
        ""
    } else {
        " under the given path"
    };
    Some(format!(
        "No changed file is governed by a contract{place}, so this check covered no contract."
    ))
}
