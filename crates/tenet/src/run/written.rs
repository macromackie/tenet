//! What a run writes: the report, a wrong command line, and the pull request files.

use std::{
    fs::{self, OpenOptions},
    io::{self, Write as _},
    path::PathBuf,
};

use tenet_contracts::find_root;
use tenet_report::{
    Report,
    SourceLines,
    Terminal,
    render_json,
    render_pull_request,
    render_terminal,
};

use super::{Console, FAILED, Session};
use crate::{
    environment::{Environment, GitHub},
    failure::{build_failure, build_failure_report},
    model::Verb,
};

/// A wrong command line: the parser's own message on standard error, and with `--json` the
/// failure report on standard output.
pub(super) fn write_usage(
    session: &Session,
    console: &mut Console<'_>,
    use_json: bool,
    message: &str,
) -> u8 {
    drop(console.error.write_all(message.as_bytes()));

    if use_json {
        let root = session
            .start
            .as_deref()
            .map_or_else(|_| PathBuf::from("."), find_root);
        let first = message.lines().next().unwrap_or_default();
        let report = build_failure_report(
            Verb::Home,
            &root,
            build_failure(
                "usage",
                first.trim_start_matches("error: ").to_owned(),
                "Run tenet --help to see every command and flag.",
            ),
        );

        if let Ok(text) = render_json(&report) {
            drop(console.out.write_all(text.as_bytes()));
        }
    }

    FAILED
}

/// In a pull request run, write the pull request rendering of a check: append it to
/// `GITHUB_STEP_SUMMARY` and write it to `TENET_COMMENT_FILE`.
pub(super) fn publish(report: Report, github: &GitHub, sources: &dyn SourceLines) -> Report {
    if github.step_summary.is_none() && github.comment_file.is_none() {
        return report;
    }

    let markdown = render_pull_request(&report, sources);
    let appended = github.step_summary.as_deref().map_or(Ok(()), |path| {
        OpenOptions::new()
            .append(true)
            .create(true)
            .open(path)
            .and_then(|mut file| file.write_all(markdown.as_bytes()))
            .map_err(|error| (path, error))
    });
    let written = appended.and_then(|()| {
        github.comment_file.as_deref().map_or(Ok(()), |path| {
            fs::write(path, markdown.as_bytes()).map_err(|error| (path, error))
        })
    });

    match written {
        Ok(()) => report,
        Err((path, error)) => {
            let problem = build_failure(
                "pull_request",
                format!("Tenet could not write {}: {error}", path.display()),
                "Check that the file's folder exists and can be written.",
            );
            Report {
                failure: Some(problem),
                ..report
            }
        },
    }
}

/// Write the report.
///
/// The report goes to standard output: the JSON document with `--json`, else the terminal
/// rendering. Tenet's own failure goes to standard error, and with `--json` its JSON document also
/// goes to standard output.
pub(super) fn emit(
    report: &Report,
    use_json: bool,
    environment: &Environment,
    console: &mut Console<'_>,
    sources: &dyn SourceLines,
) -> io::Result<()> {
    let terminals = console.terminals;

    if report.failure.is_some() {
        let shown = build_terminal(terminals.is_stderr_terminal, terminals.width, environment);
        console
            .error
            .write_all(render_terminal(report, &shown, sources).as_bytes())?;
        console.error.flush()?;
    }

    let text = if use_json {
        render_json(report).map_err(io::Error::other)?
    } else if report.failure.is_some() {
        String::new()
    } else {
        let shown = build_terminal(terminals.is_stdout_terminal, terminals.width, environment);
        render_terminal(report, &shown, sources)
    };
    console.out.write_all(text.as_bytes())?;
    console.out.flush()
}

/// How to draw on a stream: color only on a terminal with `NO_COLOR` unset, and box
/// characters unless a terminal's locale is not UTF-8.
pub(super) const fn build_terminal(
    is_terminal: bool,
    width: usize,
    environment: &Environment,
) -> Terminal {
    Terminal {
        is_color_allowed: !environment.screen.has_no_color,
        is_terminal,
        is_utf8: environment.screen.is_utf8 || !is_terminal,
        width,
    }
}
