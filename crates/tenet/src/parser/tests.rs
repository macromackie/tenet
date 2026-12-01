//! The parser built from the command model.

use core::iter;
use std::ffi::OsString;

use clap::{Arg, Command};

use super::{Invocation, Parsed, build_command, parse};
use crate::model::{FLAGS, HOME, Spec, VERBS, Verb};

fn parse_arguments(arguments: &[&str]) -> Parsed {
    parse(
        iter::once("tenet")
            .chain(arguments.iter().copied())
            .map(OsString::from)
            .collect(),
    )
}

/// The parser's message for a wrong command line.
fn read_usage_message(arguments: &[&str]) -> Option<String> {
    if let Parsed::Usage { message, .. } = parse_arguments(arguments) {
        Some(message)
    } else {
        None
    }
}

/// The invocation of a command line that parses.
fn parse_invocation(arguments: &[&str]) -> Option<Invocation> {
    if let Parsed::Run(parsed_line) = parse_arguments(arguments) {
        Some(parsed_line)
    } else {
        None
    }
}

/// The help text of a command line that asks for help.
fn read_help_text(arguments: &[&str]) -> Option<String> {
    if let Parsed::Help(text) = parse_arguments(arguments) {
        Some(text)
    } else {
        None
    }
}

/// The arguments a verb needs to parse: none for the home screen.
fn list_verb_arguments(spec: &Spec) -> Vec<&'static str> {
    if spec.verb == Verb::Home {
        Vec::new()
    } else {
        list_required(spec.name)
    }
}

/// The command line that asks for a verb's help: `--help` alone for the home screen.
fn list_help_arguments(spec: &Spec) -> Vec<&'static str> {
    if spec.verb == Verb::Home {
        vec!["--help"]
    } else {
        vec![spec.name, "--help"]
    }
}

/// The required arguments of a verb, so it parses.
fn list_required(name: &str) -> Vec<&'static str> {
    match name {
        "ask" => vec!["ask", "refunds"],
        "require" => vec!["require", "A refund is positive."],
        _ => vec![VERBS.iter().find(|spec| spec.name == name).unwrap().name],
    }
}

/// Covers `commands: the-cli-is-a-home-screen-and-seven-verbs-scan-check-fix-review`.
#[test]
fn the_cli_is_a_home_screen_and_seven_verbs() {
    let root = build_command();
    let names: Vec<&str> = root.get_subcommands().map(Command::get_name).collect();
    assert_eq!(
        names,
        [
            "scan", "check", "fix", "review", "require", "ask", "improve"
        ]
    );
    assert_eq!(parse_invocation(&[]).unwrap().verb, Verb::Home);
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn the_only_flags_are_the_four_beside_help_and_version() {
    let root = build_command();
    let longs: Vec<&str> = root.get_arguments().filter_map(Arg::get_long).collect();
    assert_eq!(
        longs,
        ["all", "json", "budget", "private", "help", "version"]
    );
    assert_eq!(root.get_arguments().count(), FLAGS.len());

    for sub in root.get_subcommands() {
        let positional = sub
            .get_arguments()
            .filter(|argument| argument.get_long().is_none())
            .count();
        let spec = VERBS
            .iter()
            .find(|spec| spec.name == sub.get_name())
            .unwrap();
        assert_eq!(positional, spec.arguments.len(), "{:?}", spec.name);
    }
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn every_verb_accepts_every_flag() {
    for spec in VERBS.iter().chain(iter::once(&HOME)) {
        let mut arguments = list_verb_arguments(spec);
        arguments.extend(["--all", "--json", "--budget", "0.5", "--private"]);
        let parsed_line = parse_invocation(&arguments).unwrap();
        assert_eq!(parsed_line.verb, spec.verb);
        let flags = parsed_line.flags;
        assert!(flags.include_all, "{arguments:?}");
        assert!(flags.use_json, "{arguments:?}");
        assert!(flags.is_private, "{arguments:?}");
        assert_eq!(flags.budget, Some(0.5_f64));
        let help = list_help_arguments(spec);
        assert!(
            matches!(parse_arguments(&help), Parsed::Help(_)),
            "{help:?}"
        );
    }
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn budget_takes_dollars() {
    for good in ["0", "5", "0.50"] {
        assert!(
            matches!(
                parse_arguments(&["check", "--budget", good]),
                Parsed::Run(_)
            ),
            "{good:?}"
        );
    }

    for bad in ["-1", "abc", "inf", "NaN", "$5"] {
        let message = read_usage_message(&["check", "--budget", bad]).unwrap();
        assert!(
            message.contains("expected an amount of dollars"),
            "{message:?}"
        );
    }
}

/// Covers `commands: no-command-or-flag-has-an-alias-and-a-removed-name-is-an`.
#[test]
fn no_command_or_flag_has_an_alias() {
    let root = build_command();

    for argument in root.get_arguments() {
        assert!(argument.get_short().is_none(), "{:?}", argument.get_id());
        assert!(
            argument.get_all_aliases().is_none(),
            "{:?}",
            argument.get_id()
        );
        assert!(
            argument.get_all_short_aliases().is_none(),
            "{:?}",
            argument.get_id()
        );
    }

    for sub in root.get_subcommands() {
        assert_eq!(sub.get_all_aliases().count(), 0, "{:?}", sub.get_name());
        assert!(sub.get_short_flag().is_none(), "{:?}", sub.get_name());
        assert!(sub.get_long_flag().is_none(), "{:?}", sub.get_name());
    }

    for alias in [
        &["-h"][..],
        &["-V"],
        &["help"],
        &["sc"],
        &["check", "-a"],
        &["--js"],
    ] {
        let message = read_usage_message(alias).unwrap();
        assert!(message.starts_with("error: "), "{alias:?}: {message:#}");
    }
}

/// Covers `commands: no-command-or-flag-has-an-alias-and-a-removed-name-is-an`.
#[test]
fn a_removed_name_is_an_ordinary_unknown_argument_error() {
    let removed = [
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

    for name in removed {
        let message = read_usage_message(&[name]).unwrap();
        assert!(
            message.starts_with(&format!("error: unrecognized subcommand '{name}'\n")),
            "{message:?}"
        );
        assert!(!message.contains("removed"), "{message:?}");
        assert!(!message.contains("renamed"), "{message:?}");
    }

    for flag in ["--deep", "--offline", "--replay", "--from-audit"] {
        let message = read_usage_message(&["check", flag]).unwrap();
        assert!(
            message.starts_with(&format!("error: unexpected argument '{flag}' found\n")),
            "{message:?}"
        );
    }
}

/// Covers `commands: commands-are-declared-once-in-a-command-model-and-the-parser-the`.
#[test]
fn the_help_text_comes_from_the_model() {
    for spec in VERBS.iter().chain(iter::once(&HOME)) {
        let arguments = list_help_arguments(spec);
        let text = read_help_text(&arguments).unwrap();
        assert!(text.contains(spec.summary), "{text:?}");
        assert!(
            text.contains(&format!("Who works: {}", spec.who)),
            "{text:?}"
        );
        assert!(
            text.contains(&format!("Usage: {}", spec.render_usage())),
            "{text:?}"
        );

        for example in spec.examples {
            assert!(text.contains(example.command), "{text:?}");
            assert!(text.contains(example.why), "{text:?}");
        }

        for argument in spec.arguments {
            assert!(text.contains(argument.help), "{text:?}");
        }

        for flag in &FLAGS {
            assert!(text.contains(flag.help), "{text:?}");
        }
    }
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn version_prints_the_version() {
    for arguments in [&["--version"][..], &["check", "--version"]] {
        assert_eq!(
            parse_arguments(arguments),
            Parsed::Help(format!("tenet {}\n", env!("CARGO_PKG_VERSION")))
        );
    }
}

/// Covers `commands: the-cli-is-a-home-screen-and-seven-verbs-scan-check-fix-review`.
#[test]
fn arguments_are_kept_by_name_in_order() {
    let scan = parse_invocation(&["scan", "a", "b", "--all"]).unwrap();
    assert_eq!(scan.read_values("path"), ["a", "b"]);
    let review = parse_invocation(&["review", "q-3fa9c1d2", "y"]).unwrap();
    assert_eq!(review.read_value("question"), Some("q-3fa9c1d2"));
    assert_eq!(review.read_value("answer"), Some("y"));
    assert!(matches!(
        parse_arguments(&["require"]),
        Parsed::Usage {
            use_json: false,
            ..
        }
    ));
    assert!(matches!(
        parse_arguments(&["ask", "--json"]),
        Parsed::Usage { use_json: true, .. }
    ));
}
