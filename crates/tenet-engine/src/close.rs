mod questions;
#[cfg(test)]
mod tests;

use alloc::collections::BTreeSet;

use tenet_contracts::{Contract, Loaded, Reason, Source, State};
use tenet_report::{Command, ContractReport, Failure, Piece, Report, Split};
use tenet_worker::Payload;
use tokio::time::Instant;

use self::questions::close_settled_questions;
pub(crate) use self::questions::list_open_questions;
use crate::{
    Cancel,
    Sink,
    context::Context,
    failure::from_problem,
    fold::Fold,
    job::run_job,
    outcome::add_conclusion,
    selection::is_under,
    settle::{Missing, settle},
    verdicts::{Verdicts, append_verdicts},
    words::{choose_form, count},
};

/// One cent, in dollars.
const CENT_USD: f64 = 0.01_f64;

/// One job to run and report.
///
/// It has its command, the contracts its request carries, its payload, the contracts to report
/// besides those it touches, and the contracts it was asked to cover, which are reported too
/// when the budget ends the job before it reaches them.
#[derive(Debug)]
pub(crate) struct Job {
    pub command: Command,
    pub contracts: Vec<Contract>,
    pub covered_names: BTreeSet<String>,
    pub names: BTreeSet<String>,
    pub payload: Payload,
}

impl Job {
    /// A job whose request carries every contract and that reports the contracts it touches.
    pub(crate) fn on_all(context: &Context, command: Command, payload: Payload) -> Self {
        Self {
            command,
            contracts: context.loaded.contracts.clone(),
            covered_names: BTreeSet::new(),
            names: BTreeSet::new(),
            payload,
        }
    }
}

/// Run one job and finish its report. A clause that was not decided is left out.
pub(crate) async fn run_reported(
    context: &Context,
    job: Job,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    let verdicts = read_verdicts(context)?;
    let mut fold = Fold::new(context, &context.loaded, job.command);
    run_job(&mut fold, job.contracts, job.payload, sink, cancel).await;
    let mut names = job.names;
    names.extend(fold.touched_contracts.iter().cloned());

    if fold.is_budget_spent() {
        names.extend(job.covered_names);
    }

    close(fold, &names, &verdicts, Missing::Omit, report)
}

/// Finish the report of a job from the contracts `names` as they are on disk now.
///
/// It settles them, closes the questions whose clause holds again, caches the new verdicts,
/// takes what the job did, lists the open questions, and adds the counts and next commands.
///
/// The questions a report lists, and that make it exit 2, are every open question of the
/// contracts it covers: `names` and any contract this run raised a question on. A question
/// stays open from run to run until it is answered or its clause holds again.
///
/// A clause that could be decided but was not is reported as `missing` says, except after a
/// cancel, when it is left out, and after the budget was spent, when it is unverified with reason
/// `budget`. A spent budget is also said plainly in a notice, with what it left undone.
pub(crate) fn close(
    mut fold: Fold<'_>,
    names: &BTreeSet<String>,
    verdicts: &Verdicts,
    missing: Missing,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    let context = fold.context;
    let after = context.reload().map_err(from_problem)?;
    let budget = context.settings.budget_usd;
    let spent = fold.is_budget_spent();
    let unsettled = if fold.is_cancelled {
        Missing::Omit
    } else if spent {
        Missing::Unverified(Reason::Budget)
    } else {
        missing
    };
    let settled = settle(context, &after, names, &fold.decisions, verdicts, unsettled)
        .map_err(from_problem)?;
    let root = context.read_root();

    for closed in close_settled_questions(root, &settled.contracts, &fold.raised_questions)
        .map_err(from_problem)?
    {
        fold.record(&closed.path, closed.action, closed.what, None);
    }

    let covered = after.contracts.iter().filter(|contract| {
        names.contains(&contract.name)
            || fold
                .raised_questions
                .iter()
                .any(|(asked, _)| *asked == contract.name)
    });
    report.questions = list_open_questions(root, covered).map_err(from_problem)?;

    if spent {
        report
            .notices
            .push(render_spent_notice(budget, &settled.contracts));
    }

    let path = context.project.state.build_verdicts_path();
    let shown = format!("{}/verdicts.jsonl", context.show_state());
    append_verdicts(&path, &shown, &settled.lines).map_err(from_problem)?;
    report.pieces = build_pieces(context, &fold, &after, &settled.contracts);
    report.contracts = settled.contracts;
    report.project.contracts = after.contracts.len();
    fold.report_into(report);
    add_conclusion(report);
    Ok(())
}

/// What a spent budget left undone: the clauses with no verdict or no passed exam, leaving out
/// pack clauses, whose exam ships with their pack.
fn render_spent_notice(budget: f64, contracts: &[ContractReport]) -> String {
    let undone = contracts
        .iter()
        .flat_map(|contract| &contract.clauses)
        .filter(|clause| !matches!(clause.source, Source::Pack {}))
        .filter(|clause| {
            matches!(
                clause.reason,
                Some(Reason::Budget | Reason::NotExamined | Reason::ExamFailed)
            )
        })
        .count();
    format!(
        "The budget of {} was spent before the run finished. {} {} no verdict or no passed exam. \
         Raise it with --budget and run the command again.",
        format_budget(budget),
        count(undone, "clause"),
        choose_form(undone, "has", "have"),
    )
}

/// A budget in dollars: two decimals from a cent up, and below a cent every digit it needs, so
/// it never reads `$0.00`.
fn format_budget(budget: f64) -> String {
    if budget < CENT_USD {
        format!("${budget}")
    } else {
        format!("${budget:.2}")
    }
}

/// The milliseconds since `started`.
pub(crate) fn measure_elapsed_ms(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

/// Run `body`, then record its failure, if any, and the time it took.
pub(crate) fn finish(report: &mut Report, started: Instant, outcome: Result<(), Box<Failure>>) {
    if let Err(failure) = outcome
        && let Some(earlier) = report.failure.replace(*failure)
    {
        report.notices.push(earlier.message);
    }

    report.summary.duration_ms = measure_elapsed_ms(started);
}

/// The pieces a scan sorted, each with the clause counts of the contracts that govern a file
/// under it. A folder's path ends with `/`.
fn build_pieces(
    context: &Context,
    fold: &Fold<'_>,
    after: &Loaded,
    contracts: &[ContractReport],
) -> Vec<Piece> {
    fold.pieces
        .iter()
        .map(|piece| {
            let path = piece.path.trim_end_matches('/');
            let states: Vec<State> = contracts
                .iter()
                .filter(|report| {
                    after.contracts.iter().any(|contract| {
                        contract.name == report.name
                            && contract.governed.iter().any(|file| is_under(file, path))
                    })
                })
                .flat_map(|report| report.clauses.iter().map(|clause| clause.state))
                .collect();
            let number = |state: State| states.iter().filter(|found| **found == state).count();
            let folder = context.read_root().join(path).is_dir();
            Piece {
                holds: number(State::Holds),
                kind: piece.kind,
                path: if folder {
                    format!("{path}/")
                } else {
                    path.to_owned()
                },
                reason: piece.reason.clone(),
                split: piece
                    .split
                    .iter()
                    .flatten()
                    .map(|part| {
                        Split {
                            kind: part.kind,
                            path: part.path.clone(),
                        }
                    })
                    .collect(),
                unverified: number(State::Unverified),
                violated: number(State::Violated),
            }
        })
        .collect()
}

/// Read the verdict cache.
pub(crate) fn read_verdicts(context: &Context) -> Result<Verdicts, Box<Failure>> {
    let shown = format!("{}/verdicts.jsonl", context.show_state());
    Verdicts::read(&context.project.state.build_verdicts_path(), &shown).map_err(from_problem)
}
