//! The `tenet` command line: a home screen and seven verbs.
//!
//! This crate owns the command model, argument parsing, the two output streams, prompts and exit
//! codes. It is the only crate that opens standard output or standard error.

extern crate alloc;

#[cfg(test)]
mod double;
mod engine;
mod environment;
mod failure;
mod live;
mod model;
mod operations;
mod output;
mod parser;
#[cfg(test)]
mod reference;
mod review;
mod run;
mod settings;
mod today;

use core::future;
use std::{env, ffi::OsString, panic, process::ExitCode, time::SystemTime};

use engine::EngineOpen;
use environment::Environment;
use run::{Console, FAILED, Session, run};
use tenet_contracts::find_root;
use tokio::{runtime::Builder, signal};

fn main() -> ExitCode {
    failure::hide_panics();
    let arguments: Vec<OsString> = settings::read_arguments().collect();
    let json = arguments
        .iter()
        .skip(1)
        .any(|argument| argument == "--json");
    let code = panic::catch_unwind(|| start(arguments)).unwrap_or_else(|_| report_panic(json));
    ExitCode::from(code)
}

/// Read the environment once, then run the command line on the real streams.
fn start(arguments: Vec<OsString>) -> u8 {
    let environment = Environment::read(settings::read_variables());
    let start = env::current_dir().map_err(|error| error.to_string());
    let session = Session {
        environment,
        person: start.as_deref().ok().and_then(today::read_git_name),
        start,
        today: today::format_date(SystemTime::now()),
    };
    let runtime = match Builder::new_current_thread().enable_all().build() {
        Ok(runtime) => runtime,
        Err(error) => {
            output::write_error(&format!(
                "error  Tenet could not start: {error}\n  help      Run the command again.\n"
            ));

            return FAILED;
        },
    };
    let mut stdout = output::open_stdout();
    let mut stderr = output::open_stderr();
    let mut keys = output::open_keys();
    let mut console = Console {
        error: &mut stderr,
        keys: &mut keys,
        out: &mut stdout,
        terminals: output::read_terminals(),
    };
    runtime.block_on(run(
        arguments,
        &session,
        &EngineOpen,
        &mut console,
        wait_interrupted(),
    ))
}

/// Completes when the person presses Ctrl-C. When no handler can be installed it never
/// completes, and Ctrl-C ends the process as usual.
async fn wait_interrupted() {
    if signal::ctrl_c().await.is_err() {
        future::pending::<()>().await;
    }
}

/// After a panic, whose one message the hook printed: with `--json`, the failure report on
/// standard output too.
fn report_panic(use_json: bool) -> u8 {
    if use_json {
        let root = env::current_dir().map_or_else(|_| ".".into(), |start| find_root(&start));
        let report = failure::build_failure_report(
            model::Verb::Home,
            &root,
            failure::build_failure(
                "panic",
                "Tenet stopped on an internal error.".to_owned(),
                "This is a bug in Tenet. Report it with the command you ran.",
            ),
        );

        if let Ok(text) = tenet_report::render_json(&report) {
            output::write_report(&text);
        }
    }

    FAILED
}
