//! The command line itself: help, version, removed names, usage failures and flags.

use std::{fs, io};

use serde_json::Value;

use crate::{decode_text, parse_documents, read_failure_code, run_tenet};

/// The removed commands, each now an unknown command.
const REMOVED_COMMANDS: [&str; 11] = [
    "init",
    "audit",
    "status",
    "show",
    "record",
    "log",
    "export",
    "validate",
    "doctor",
    "contracts",
    "skills",
];

/// The removed flags, each now an unknown argument.
const REMOVED_FLAGS: [&str; 4] = ["--deep", "--offline", "--replay", "--from-audit"];

/// A project whose `tenet.toml` has an unknown key on line 2.
pub(crate) fn create_malformed_project() -> io::Result<tempfile::TempDir> {
    let folder = tempfile::tempdir()?;
    fs::write(folder.path().join("tenet.toml"), "[pack]\nbogus = 1\n")?;
    Ok(folder)
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn help_and_version_print_on_standard_output() {
    let folder = tempfile::tempdir().unwrap();
    let help = run_tenet(folder.path(), &["--help"]).unwrap();
    assert_eq!(help.status.code(), Some(0_i32));
    let shown = decode_text(&help.stdout);
    assert!(
        shown.contains("Usage: tenet [flags]\n       tenet scan [flags] [path]..."),
        "{shown:?}"
    );
    assert!(shown.contains("Exit codes:"), "{shown:?}");
    assert!(help.stderr.is_empty());
    let check = run_tenet(folder.path(), &["check", "--help"]).unwrap();
    assert_eq!(check.status.code(), Some(0_i32));
    assert!(decode_text(&check.stdout).contains("Who works: Scripts first, then keepers"));
    let version = run_tenet(folder.path(), &["--version"]).unwrap();
    assert_eq!(
        decode_text(&version.stdout),
        format!("tenet {}\n", env!("CARGO_PKG_VERSION"))
    );
}

/// Covers `commands: no-command-or-flag-has-an-alias-and-a-removed-name-is-an`.
#[test]
fn removed_names_and_aliases_are_ordinary_unknown_arguments() {
    let folder = tempfile::tempdir().unwrap();
    let mut lines: Vec<Vec<&str>> = REMOVED_COMMANDS.iter().map(|name| vec![*name]).collect();
    lines.extend(REMOVED_FLAGS.iter().map(|flag| vec!["check", *flag]));
    lines.extend([
        vec!["-h"],
        vec!["-V"],
        vec!["help"],
        vec!["sc"],
        vec!["check", "-a"],
    ]);

    for arguments in lines {
        let output = run_tenet(folder.path(), &arguments).unwrap();
        assert_eq!(output.status.code(), Some(3_i32), "{arguments:?}");
        assert!(output.stdout.is_empty(), "{arguments:?}");
        let message = decode_text(&output.stderr);
        let first = message.lines().next().unwrap();
        assert!(is_ordinary_error(first), "{arguments:?}: {message:?}");
        assert!(!message.contains("removed"), "{message:?}");
        assert!(!message.contains("renamed"), "{message:?}");
    }
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
///
/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn a_wrong_command_line_with_json_prints_one_failure_document() {
    let folder = tempfile::tempdir().unwrap();
    let output = run_tenet(folder.path(), &["check", "--json", "--offline"]).unwrap();
    assert_eq!(output.status.code(), Some(3_i32));
    assert_eq!(
        read_failure_code(&output).unwrap().as_deref(),
        Some("usage")
    );
    assert!(decode_text(&output.stderr).starts_with("error: unexpected argument '--offline'"));
}

/// Covers `commands: tenet-s-own-failure-prints-one-located-message-on-standard-error`.
///
/// Covers `report: the-report-goes-to-standard-output-and-progress-and-tenet-s-own`.
#[test]
fn a_malformed_file_prints_one_located_message_on_standard_error() {
    let project = create_malformed_project().unwrap();
    let output = run_tenet(project.path(), &["check"]).unwrap();
    assert_eq!(output.status.code(), Some(3_i32));
    assert!(
        output.stdout.is_empty(),
        "{:?}",
        decode_text(&output.stdout)
    );
    let message = decode_text(&output.stderr);
    assert!(message.starts_with("error  "), "{message:?}");
    assert_eq!(message.matches("error").count(), 1, "{message:?}");
    assert!(message.contains("tenet.toml:2"), "{message:?}");
    assert!(message.contains("bogus = 1"), "{message:?}");

    for raw in ["panicked", "backtrace", "Caused by", "Error {"] {
        assert!(!message.contains(raw), "{raw:?}: {message:?}");
    }

    let json = run_tenet(project.path(), &["check", "--json"]).unwrap();
    assert_eq!(json.status.code(), Some(3_i32));
    let found = parse_documents(&json).unwrap();
    assert_eq!(found.len(), 1);
    assert!(json.stdout.ends_with(b"}\n"));
    let failed = found.first().unwrap();
    assert_eq!(
        failed
            .pointer("/failure/document/path")
            .and_then(Value::as_str),
        Some("tenet.toml")
    );
    assert_eq!(
        failed
            .pointer("/failure/document/line")
            .and_then(Value::as_u64),
        Some(2)
    );
    assert!(decode_text(&json.stderr).contains("tenet.toml:2"));
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn every_verb_accepts_every_flag() {
    let project = create_malformed_project().unwrap();
    let lines: [&[&str]; 8] = [
        &[],
        &["scan"],
        &["check"],
        &["fix"],
        &["review"],
        &["require", "A refund is positive."],
        &["ask", "refunds"],
        &["improve"],
    ];

    for line in lines {
        let mut arguments = line.to_vec();
        arguments.extend(["--all", "--json", "--budget", "1.5", "--private"]);
        let output = run_tenet(project.path(), &arguments).unwrap();
        assert_eq!(
            read_failure_code(&output).unwrap().as_deref(),
            Some("document"),
            "{arguments:?}"
        );
    }
}

/// Tells whether the first line of a usage error is the parser's ordinary one.
fn is_ordinary_error(first: &str) -> bool {
    first.starts_with("error: unrecognized subcommand")
        || first.starts_with("error: unexpected argument")
}
