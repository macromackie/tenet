//! Runs of the command layer against the double, with captured streams.

mod verbs;

use core::{future, iter};
use std::{ffi::OsString, path::PathBuf};

use tenet_contracts::State;
use tenet_report::{Command, NoSources, Terminal, render_json, render_terminal};
use tokio::runtime::Builder;

use super::{Console, Session, run};
use crate::{
    double::{DoubleOpen, Typed, build_clause_report, build_failed_report, build_questions_report},
    environment::Environment,
    output::Terminals,
};

/// What one run wrote and returned.
#[derive(Debug)]
struct Ran {
    code: u8,
    error: String,
    out: String,
}

/// How a run sees its streams: all terminals, or none.
const fn build_terminals(include_all: bool) -> Terminals {
    Terminals {
        is_stderr_terminal: include_all,
        is_stdin_terminal: include_all,
        is_stdout_terminal: include_all,
        width: 100,
    }
}

/// The drawing a run uses on a stream that is not a terminal.
const PLAIN: Terminal = Terminal {
    is_color_allowed: true,
    is_terminal: false,
    is_utf8: true,
    width: 100,
};

fn build_session(vars: &[(&str, &str)]) -> Session {
    Session {
        environment: Environment::read(
            vars.iter()
                .map(|(name, value)| (OsString::from(name), OsString::from(value))),
        ),
        person: Some("@macromackie".to_owned()),
        start: Ok(PathBuf::from("/nowhere/my-app")),
        today: "2026-11-30".to_owned(),
    }
}

/// Run `tenet <arguments>` with the double. `should_interrupt` presses Ctrl-C at once.
fn execute(
    arguments: &[&str],
    session: &Session,
    opener: &DoubleOpen,
    shown: Terminals,
    keys: &str,
    should_interrupt: bool,
) -> Ran {
    let mut out = Vec::new();
    let mut error = Vec::new();
    let mut typed = Typed(keys.chars().collect());
    let mut console = Console {
        error: &mut error,
        keys: &mut typed,
        out: &mut out,
        terminals: shown,
    };
    let line: Vec<OsString> = iter::once("tenet")
        .chain(arguments.iter().copied())
        .map(OsString::from)
        .collect();
    let runtime = Builder::new_current_thread().enable_all().build().unwrap();
    let code = if should_interrupt {
        runtime.block_on(run(line, session, opener, &mut console, future::ready(())))
    } else {
        runtime.block_on(run(line, session, opener, &mut console, future::pending()))
    };
    Ran {
        code,
        error: String::from_utf8(error).unwrap(),
        out: String::from_utf8(out).unwrap(),
    }
}

/// A double whose operation `name` returns `report`.
fn build_scripted(name: &'static str, returned: tenet_report::Report) -> DoubleOpen {
    let mut opener = DoubleOpen::default();
    let _prior = opener.script.reports.insert(name, returned);
    opener
}

fn run_plain(arguments: &[&str], opener: &DoubleOpen) -> Ran {
    execute(
        arguments,
        &build_session(&[]),
        opener,
        build_terminals(false),
        "",
        false,
    )
}

fn list_calls(opener: &DoubleOpen) -> Vec<String> {
    opener.log.borrow().calls.clone()
}

/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn standard_output_holds_only_the_report_and_progress_goes_to_standard_error() {
    let violated = build_clause_report(Command::Check, State::Violated);
    let mut opener = build_scripted("check", violated.clone());
    opener.script.progress = vec!["checking refunds".to_owned()];
    let ran = execute(
        &["check"],
        &build_session(&[]),
        &opener,
        build_terminals(true),
        "",
        false,
    );
    let expected = render_terminal(
        &violated,
        &Terminal {
            is_terminal: true,
            ..PLAIN
        },
        &NoSources,
    );
    assert_eq!(ran.out, expected);
    assert!(ran.error.contains("checking refunds"), "{:?}", ran.error);
    assert!(
        !ran.error.contains("refund never exceeds"),
        "{:?}",
        ran.error
    );
}

/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn progress_is_drawn_only_on_a_terminal() {
    let mut opener = DoubleOpen::default();
    opener.script.progress = vec!["checking refunds".to_owned()];
    let ran = run_plain(&["check"], &opener);
    assert_eq!(ran.error, "");
    let dumb = execute(
        &["check"],
        &build_session(&[("TERM", "dumb")]),
        &opener,
        build_terminals(true),
        "",
        false,
    );
    assert_eq!(dumb.error, "");
}

/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn json_prints_exactly_one_document_on_standard_output() {
    let violated = build_clause_report(Command::Check, State::Violated);
    let opener = build_scripted("check", violated.clone());
    let ran = run_plain(&["check", "--json"], &opener);
    assert_eq!(ran.out, render_json(&violated).unwrap());
    assert!(ran.out.ends_with("}\n"));
    assert_eq!(ran.error, "");
    assert_eq!(ran.code, 1);
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn a_failure_goes_to_standard_error_and_exits_3() {
    let failed = build_failed_report(Command::Check, "sandbox_unavailable");
    let opener = build_scripted("check", failed.clone());
    let ran = run_plain(&["check"], &opener);
    assert_eq!(ran.code, 3);
    assert_eq!(ran.out, "");
    assert_eq!(ran.error, render_terminal(&failed, &PLAIN, &NoSources));
    assert_eq!(ran.error.matches("error").count(), 1, "{:?}", ran.error);
    let json = run_plain(&["check", "--json"], &opener);
    assert_eq!(json.code, 3);
    assert_eq!(json.out, render_json(&failed).unwrap());
    assert!(json.error.contains("It failed with sandbox_unavailable."));
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
#[test]
fn an_unreadable_working_directory_is_a_failure() {
    let mut broken = build_session(&[]);
    broken.start = Err("No such file or directory".to_owned());
    let ran = execute(
        &["check"],
        &broken,
        &DoubleOpen::default(),
        build_terminals(false),
        "",
        false,
    );
    assert_eq!(ran.code, 3);
    assert!(ran.error.contains("working directory"), "{:?}", ran.error);
    assert_eq!(ran.out, "");
}

/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
#[test]
fn the_exit_code_comes_from_the_report() {
    let cases = [
        (State::Holds, 0),
        (State::Violated, 1),
        (State::Unverified, 2),
    ];

    for (state, code) in cases {
        let opener = build_scripted("check", build_clause_report(Command::Check, state));
        assert_eq!(run_plain(&["check"], &opener).code, code, "{state:?}");
    }

    let questions = build_scripted("questions", build_questions_report(&["q-00000001"]));
    assert_eq!(run_plain(&["review"], &questions).code, 2);
    let home = build_scripted("home", build_clause_report(Command::Home, State::Violated));
    assert_eq!(run_plain(&[], &home).code, 0);
    let ask = build_scripted("ask", build_clause_report(Command::Ask, State::Violated));
    assert_eq!(run_plain(&["ask", "refunds"], &ask).code, 0);
}

/// Covers `report: color-is-used-only-when-standard-output-is-a-terminal-and-no`.
#[test]
fn color_only_on_a_terminal_without_no_color() {
    let opener = build_scripted(
        "check",
        build_clause_report(Command::Check, State::Violated),
    );
    let colored = execute(
        &["check"],
        &build_session(&[]),
        &opener,
        build_terminals(true),
        "",
        false,
    );
    assert!(colored.out.contains('\u{1b}'), "{:?}", colored.out);
    let piped = run_plain(&["check"], &opener);
    assert!(!piped.out.contains('\u{1b}'));
    let no_color = build_session(&[("NO_COLOR", "1")]);
    let refused = execute(
        &["check"],
        &no_color,
        &opener,
        build_terminals(true),
        "",
        false,
    );
    assert!(!refused.out.contains('\u{1b}'));
    let mut stderr_only = build_terminals(false);
    stderr_only.is_stderr_terminal = true;
    let redirected = execute(
        &["check"],
        &build_session(&[]),
        &opener,
        stderr_only,
        "",
        false,
    );
    assert!(!redirected.out.contains('\u{1b}'));
}

/// Covers `commands: a-cancelled-command-stops-its-worker-keeps-what-was-finished-and`.
/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
#[test]
fn an_interrupt_cancels_the_operation_keeps_its_report_and_exits_130() {
    let partial = build_clause_report(Command::Check, State::Holds);
    let mut opener = build_scripted("check", partial.clone());
    opener.script.should_wait_for_cancel = true;
    let ran = execute(
        &["check"],
        &build_session(&[]),
        &opener,
        build_terminals(false),
        "",
        true,
    );
    assert_eq!(ran.code, 130);
    assert!(opener.log.borrow().is_cancelled);
    assert_eq!(ran.out, render_terminal(&partial, &PLAIN, &NoSources));
}
