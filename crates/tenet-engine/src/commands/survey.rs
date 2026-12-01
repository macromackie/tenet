use alloc::collections::BTreeSet;

use tenet_report::{Change, Command, Failure, Report};
use tenet_worker::{Payload, RequirePayload, SurveyPayload};
use tokio::time::Instant;

use crate::{
    Cancel,
    Sink,
    close::{Job, finish, run_reported},
    context::Context,
    failure::{build_failure, from_problem},
    rates::compute_rates,
    selection::is_under,
};

/// `tenet require`: one `require` job that adds a stated clause to the right contract, or starts
/// a new contract. `path` is relative to the folder the command started in.
pub(crate) async fn require(
    context: &Context,
    sentence: &str,
    path: Option<&str>,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let started = Instant::now();
    let mut report = context.report(Command::Require);
    let outcome = async {
        let at = path
            .map(|found| resolve_inside(context, found))
            .transpose()?;
        let payload = Payload::Require(RequirePayload {
            by: context.environment.git_name.clone(),
            on: context.environment.today.clone(),
            path: at,
            sentence: sentence.to_owned(),
        });
        let job = Job::on_all(context, Command::Require, payload);
        run_reported(context, job, sink, cancel, &mut report).await
    }
    .await;
    finish(&mut report, started, outcome);
    report
}

/// `tenet scan` and `tenet improve`: one job over some paths.
///
/// The paths are `paths`, or the folder the command started in, or with `all` the whole
/// project. A scan's report starts with the changes of the pack
/// sync that ran before it, and both carry the catch rate and the script share.
pub(crate) async fn run_survey(
    context: &Context,
    command: Command,
    request: (&[String], bool, Vec<Change>),
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let (paths, all, synced) = request;
    let started = Instant::now();
    let mut report = context.report(command);
    report.changes = synced;
    let outcome = async {
        let chosen = if all {
            vec![".".to_owned()]
        } else if paths.is_empty() {
            vec![resolve_inside(context, ".")?]
        } else {
            paths
                .iter()
                .map(|path| resolve_inside(context, path))
                .collect::<Result<Vec<_>, _>>()?
        };
        let covered_names = list_covered(context, &chosen);
        let survey = SurveyPayload {
            files: context.loaded.files.clone(),
            paths: chosen,
        };
        let payload = if command == Command::Improve {
            Payload::Improve(survey)
        } else {
            Payload::Scan(survey)
        };
        let job = Job {
            covered_names,
            ..Job::on_all(context, command, payload)
        };
        run_reported(context, job, sink, cancel, &mut report).await?;
        let after = context.reload().map_err(from_problem)?;
        let (catch_rate, script_share) =
            compute_rates(context.read_root(), &after).map_err(from_problem)?;
        report.summary.catch_rate = catch_rate;
        report.summary.script_share = script_share;
        Ok(())
    }
    .await;
    finish(&mut report, started, outcome);
    report
}

/// The contracts that govern a file under one of `paths`, which a survey job covers.
fn list_covered(context: &Context, paths: &[String]) -> BTreeSet<String> {
    context
        .loaded
        .contracts
        .iter()
        .filter(|contract| {
            contract
                .governed
                .iter()
                .any(|file| paths.iter().any(|path| is_under(file, path)))
        })
        .map(|contract| contract.name.clone())
        .collect()
}

/// A command argument as a path relative to the root, or a failure when it lies outside.
fn resolve_inside(context: &Context, argument: &str) -> Result<String, Box<Failure>> {
    context.resolve_relative(argument).ok_or_else(|| {
        build_failure(
            "target",
            format!(
                "The path {argument:?} is outside the project at {:?}.",
                context.read_root().display().to_string()
            ),
            "Name a path inside the project.",
        )
    })
}
