//! One run of the command line: parse, open the operations, run the verb, write the report and
//! give the exit code.

mod answer;
#[cfg(test)]
mod tests;
mod written;

use core::pin::pin;
use std::{
    ffi::OsString,
    io,
    path::{Path, PathBuf},
};

use futures_util::future::{Either, select};
use tenet_engine::{Cancel, Sink};
use tenet_report::{NoSources, Report, SourceLines, exit_code};

use self::{
    answer::review,
    written::{emit, publish, write_usage},
};
use crate::{
    environment::Environment,
    failure::{build_failure, build_failure_report},
    live::LiveLine,
    model::Verb,
    operations::{Open, Opening, Operations},
    output::{Keys, Stream, Terminals},
    parser::{Invocation, Parsed, parse},
};

/// The exit code of Tenet's own failure.
pub(crate) const FAILED: u8 = 3;

/// The exit code of an interrupted run.
pub(crate) const INTERRUPTED: u8 = 130;

/// The streams of a run and which of them are terminals.
#[derive(Debug)]
pub(crate) struct Console<'io> {
    pub error: &'io mut dyn Stream,
    pub keys: &'io mut dyn Keys,
    pub out: &'io mut dyn Stream,
    pub terminals: Terminals,
}

/// What a run knows before it parses: the environment, the working directory, the person's
/// git name and today's date.
#[derive(Clone, Debug)]
pub(crate) struct Session {
    pub environment: Environment,
    pub person: Option<String>,
    pub start: Result<PathBuf, String>,
    pub today: String,
}

/// An operation that may call a model or start a worker.
#[derive(Clone, Copy, Debug)]
enum Work<'run> {
    Ask {
        contract: &'run str,
        question: Option<&'run str>,
    },
    Check(&'run [String]),
    Fix(Option<&'run str>),
    Improve(&'run [String]),
    Require {
        path: Option<&'run str>,
        sentence: &'run str,
    },
    Scan(&'run [String]),
}

/// What a verb runs.
#[derive(Clone, Copy, Debug)]
enum Step<'run> {
    Home,
    Review,
    Work(Work<'run>),
}

/// Run the command line `arguments` and give the exit code. `interrupt` completes when the person
/// presses Ctrl-C.
#[expect(
    clippy::future_not_send,
    reason = "A run is one task on a current-thread runtime, and its streams are not Send."
)]
pub(crate) async fn run<Opener, Interrupt>(
    arguments: Vec<OsString>,
    session: &Session,
    opener: &Opener,
    console: &mut Console<'_>,
    interrupt: Interrupt,
) -> u8
where
    Opener: Open,
    Interrupt: Future<Output = ()>,
{
    let invocation = match parse(arguments) {
        Parsed::Help(text) => {
            return match console.out.write_all(text.as_bytes()) {
                Ok(()) => 0,
                Err(_) => FAILED,
            };
        },
        Parsed::Usage {
            use_json: json,
            message,
        } => return write_usage(session, console, json, &message),
        Parsed::Run(invocation) => invocation,
    };
    let (report, interrupted, operations) =
        execute(&invocation, session, opener, console, interrupt).await;
    let owned = operations
        .as_ref()
        .map(|opened| opened.read_sources(&report));
    let sources: &dyn SourceLines = match &owned {
        Some(read) => read,
        None => &NoSources,
    };
    let published = if invocation.verb == Verb::Check {
        publish(report, &session.environment.github, sources)
    } else {
        report
    };
    let json = invocation.flags.use_json;
    let written = emit(&published, json, &session.environment, console, sources);

    if let Err(error) = written {
        if error.kind() != io::ErrorKind::BrokenPipe {
            drop(writeln!(
                console.error,
                "error  Tenet could not write the report: {error}"
            ));
        }

        return FAILED;
    }

    if interrupted {
        INTERRUPTED
    } else {
        exit_code(&published)
    }
}

/// Open the operations and run the verb. The flag tells whether the person interrupted. The
/// operations are returned for the sources of the report.
#[expect(
    clippy::future_not_send,
    reason = "A run is one task on a current-thread runtime, and its streams are not Send."
)]
async fn execute<Opener, Interrupt>(
    invocation: &Invocation,
    session: &Session,
    opener: &Opener,
    console: &mut Console<'_>,
    interrupt: Interrupt,
) -> (Report, bool, Option<Opener::Operations>)
where
    Opener: Open,
    Interrupt: Future<Output = ()>,
{
    let start = match &session.start {
        Ok(start) => start,
        Err(error) => {
            let problem = build_failure(
                "working_directory",
                format!("Tenet cannot read the working directory: {error}"),
                "Run Tenet from a folder that exists.",
            );
            let report = build_failure_report(invocation.verb, Path::new("."), problem);

            return (report, false, None);
        },
    };
    let terminals = console.terminals;
    let opening = Opening {
        budget: invocation.flags.budget,
        environment: &session.environment,
        is_attended: terminals.is_stdin_terminal && terminals.is_stderr_terminal,
        is_private: invocation.flags.is_private,
        person: session.person.as_deref(),
        start,
        today: &session.today,
    };
    let mut operations = opener.open(&opening);
    let cancel = Cancel::new();
    let drawn = terminals.is_stderr_terminal && !session.environment.screen.is_dumb_terminal;
    let (report, interrupted) = match choose_step(invocation) {
        Step::Home => (operations.run_home(), false),
        Step::Review => {
            let environment = &session.environment;
            let reviewed = review(&mut operations, invocation, environment, console, &cancel);
            let ((report, walked), interrupted) =
                await_unless_interrupted(reviewed, interrupt, &cancel).await;
            (report, walked || interrupted)
        },
        Step::Work(work) => {
            let all = invocation.flags.include_all;
            let mut line = LiveLine::new(&mut *console.error, drawn, terminals.width);
            let result = await_unless_interrupted(
                run_work(&mut operations, work, all, &mut line, &cancel),
                interrupt,
                &cancel,
            )
            .await;
            line.clear();
            result
        },
    };
    (report, interrupted, Some(operations))
}

/// What the verb of `invocation` runs, with its arguments.
fn choose_step(invocation: &Invocation) -> Step<'_> {
    let value = |name| invocation.read_value(name);
    let required = |name| invocation.read_value(name).unwrap_or_default();

    match invocation.verb {
        Verb::Ask => {
            Step::Work(Work::Ask {
                contract: required("contract"),
                question: value("question"),
            })
        },
        Verb::Check => Step::Work(Work::Check(invocation.read_values("target"))),
        Verb::Fix => Step::Work(Work::Fix(value("target"))),
        Verb::Home => Step::Home,
        Verb::Improve => Step::Work(Work::Improve(invocation.read_values("path"))),
        Verb::Require => {
            Step::Work(Work::Require {
                path: value("path"),
                sentence: required("sentence"),
            })
        },
        Verb::Review => Step::Review,
        Verb::Scan => Step::Work(Work::Scan(invocation.read_values("path"))),
    }
}

/// Run one operation, with progress on `sink`.
async fn run_work<Opened>(
    operations: &mut Opened,
    work: Work<'_>,
    include_all: bool,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report
where
    Opened: Operations,
{
    match work {
        Work::Ask { contract, question } => {
            operations.run_ask(contract, question, sink, cancel).await
        },
        Work::Check(targets) => operations.check(targets, include_all, sink, cancel).await,
        Work::Fix(target) => operations.run_fix(target, sink, cancel).await,
        Work::Improve(paths) => {
            operations
                .run_improve(paths, include_all, sink, cancel)
                .await
        },
        Work::Require { path, sentence } => operations.require(sentence, path, sink, cancel).await,
        Work::Scan(paths) => operations.scan(paths, include_all, sink, cancel).await,
    }
}

/// The result of `running`. When `interrupt` completes first, `cancel` is cancelled and the
/// result of what was finished is awaited. The flag tells whether the person interrupted.
async fn await_unless_interrupted<Output, Running, Interrupt>(
    running: Running,
    interrupt: Interrupt,
    cancel: &Cancel,
) -> (Output, bool)
where
    Running: Future<Output = Output>,
    Interrupt: Future<Output = ()>,
{
    match select(pin!(running), pin!(interrupt)).await {
        Either::Left((result, _)) => (result, false),
        Either::Right(((), rest)) => {
            cancel.cancel();
            (rest.await, true)
        },
    }
}
