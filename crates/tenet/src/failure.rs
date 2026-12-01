//! Reports of Tenet's own failures, and the panic hook that keeps a panic to one message.

#[cfg(test)]
mod tests;

use std::{panic, path::Path};

use tenet_contracts::Problem;
use tenet_report::{Command, DocumentProblem, Failure, Project, Report};

use crate::{model::Verb, output};

/// What to do about a malformed file.
const FIX_THE_FILE: &str = "Fix the file, then run the command again.";

/// A failure with a stable `code`, what failed and what to do.
pub(crate) fn build_failure(code: &str, message: String, help: &str) -> Failure {
    Failure {
        code: code.to_owned(),
        document: None,
        help: Some(help.to_owned()),
        message,
    }
}

/// The failure for a located problem with a file that Tenet reads.
pub(crate) fn build_document_failure(problem: Problem) -> Failure {
    let help = problem.help.unwrap_or_else(|| FIX_THE_FILE.to_owned());

    match problem.line {
        Some(line) => {
            Failure {
                code: "document".to_owned(),
                document: Some(DocumentProblem {
                    column: problem.column,
                    label: None,
                    line,
                    path: problem.path,
                }),
                help: Some(help),
                message: problem.message,
            }
        },
        None => {
            Failure {
                code: "document".to_owned(),
                document: None,
                help: Some(help),
                message: format!("{}: {}", problem.path, problem.message),
            }
        },
    }
}

/// The report of a run of `verb` in the project at `root` that failed before it built one.
pub(crate) fn build_failure_report(verb: Verb, root: &Path, failure: Failure) -> Report {
    let name = root.file_name().map_or_else(
        || root.display().to_string(),
        |name| name.to_string_lossy().into_owned(),
    );
    Report {
        failure: Some(failure),
        ..Report::new(
            report_command(verb),
            Project {
                contracts: 0,
                name,
                packs: Vec::new(),
                root: root.display().to_string(),
            },
        )
    }
}

/// The report command of a verb.
pub(crate) const fn report_command(verb: Verb) -> Command {
    match verb {
        Verb::Ask => Command::Ask,
        Verb::Check => Command::Check,
        Verb::Fix => Command::Fix,
        Verb::Home => Command::Home,
        Verb::Improve => Command::Improve,
        Verb::Require => Command::Require,
        Verb::Review => Command::Review,
        Verb::Scan => Command::Scan,
    }
}

/// Replace the panic message, which carries a backtrace hint, with one located message.
pub(crate) fn hide_panics() {
    panic::set_hook(Box::new(|info| {
        let what = info.payload_as_str().unwrap_or("an internal error");
        let place = info.location().map_or_else(String::new, |location| {
            format!(" at {}:{}", location.file(), location.line())
        });
        output::write_error(&render_panic_message(what, &place));
    }));
}

/// The one message a panic prints.
pub(crate) fn render_panic_message(what: &str, place: &str) -> String {
    let first = what.lines().next().unwrap_or_default();
    format!(
        "error  Tenet stopped on an internal error{place}: {first}\n  code      panic\n  help      \
         This is a bug in Tenet. Report it with the command you ran.\n"
    )
}
