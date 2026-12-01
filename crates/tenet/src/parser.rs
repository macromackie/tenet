//! The argument parser and the help text, both built from the command model at run time.

#[cfg(test)]
mod tests;

use alloc::collections::BTreeMap;
use core::iter;
use std::ffi::OsString;

use clap::{Arg, ArgAction, ArgMatches, ColorChoice, error::ErrorKind};

use crate::model::{EXIT_CODES, FLAGS, Flag, FlagKind, GUIDE, HOME, Spec, VERBS, Verb};

/// The parser outcomes that print text the person asked for: help or the version.
const DISPLAY_KINDS: [ErrorKind; 2] = [ErrorKind::DisplayHelp, ErrorKind::DisplayVersion];

/// The flags of one run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Flags {
    pub budget: Option<f64>,
    pub include_all: bool,
    pub is_private: bool,
    pub use_json: bool,
}

/// One parsed command line: the verb, its flags and the values of its arguments by name.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Invocation {
    pub flags: Flags,
    pub values: BTreeMap<&'static str, Vec<String>>,
    pub verb: Verb,
}

/// What a command line asks for.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Parsed {
    /// Print this help or version text on standard output and exit 0.
    Help(String),
    /// Run a command.
    Run(Invocation),
    /// The command line is wrong. `message` is the parser's own error text. `use_json` tells
    /// whether `--json` was on the command line.
    Usage { use_json: bool, message: String },
}

impl Invocation {
    /// The one value of the argument `name`, when it was given.
    pub(crate) fn read_value(&self, name: &str) -> Option<&str> {
        self.read_values(name).first().map(String::as_str)
    }

    /// The values of the argument `name`, in order.
    pub(crate) fn read_values(&self, name: &str) -> &[String] {
        self.values.get(name).map_or(&[], Vec::as_slice)
    }
}

/// The parser for the whole command line.
pub(crate) fn build_command() -> clap::Command {
    clap::Command::new("tenet")
        .about(HOME.summary)
        .version(env!("CARGO_PKG_VERSION"))
        .disable_help_flag(true)
        .disable_version_flag(true)
        .disable_help_subcommand(true)
        .color(ColorChoice::Never)
        .propagate_version(true)
        .override_usage(
            iter::once(&HOME)
                .chain(VERBS.iter())
                .map(Spec::render_usage)
                .collect::<Vec<_>>()
                .join("\n       "),
        )
        .after_help(format!(
            "{GUIDE}\n\n{}\n\n{}",
            render_details(&HOME),
            exit_codes()
        ))
        .args(FLAGS.iter().map(build_flag))
        .subcommands(VERBS.iter().map(build_verb))
}

/// Parse a command line, whose first item is the program name.
pub(crate) fn parse(arguments: Vec<OsString>) -> Parsed {
    let json = arguments
        .iter()
        .skip(1)
        .any(|argument| argument == "--json");

    match build_command().try_get_matches_from(arguments) {
        Ok(matches) => Parsed::Run(build_invocation(&matches)),
        Err(error) => {
            let message = error.render().to_string();

            if DISPLAY_KINDS.contains(&error.kind()) {
                Parsed::Help(message)
            } else {
                Parsed::Usage {
                    use_json: json,
                    message,
                }
            }
        },
    }
}

fn build_invocation(matches: &ArgMatches) -> Invocation {
    let (spec, sub) = VERBS
        .iter()
        .find_map(|spec| {
            matches
                .subcommand_matches(spec.name)
                .map(|sub| (*spec, sub))
        })
        .unwrap_or((HOME, matches));
    let values = spec
        .arguments
        .iter()
        .map(|argument| {
            let given = sub
                .get_many::<String>(argument.name)
                .map(|values| values.cloned().collect())
                .unwrap_or_default();
            (argument.name, given)
        })
        .collect();
    Invocation {
        flags: Flags {
            budget: sub.get_one::<f64>("budget").copied(),
            include_all: sub.get_flag("all"),
            is_private: sub.get_flag("private"),
            use_json: sub.get_flag("json"),
        },
        values,
        verb: spec.verb,
    }
}

fn build_flag(flag: &Flag) -> Arg {
    let argument = Arg::new(flag.name)
        .long(flag.name)
        .help(flag.help)
        .global(true);

    match flag.kind {
        FlagKind::Dollars => {
            argument
                .value_name("dollars")
                .action(ArgAction::Set)
                .allow_negative_numbers(true)
                .value_parser(parse_dollars)
        },
        FlagKind::Help => argument.action(ArgAction::Help),
        FlagKind::Switch => argument.action(ArgAction::SetTrue),
        FlagKind::Version => argument.action(ArgAction::Version),
    }
}

fn build_verb(spec: &Spec) -> clap::Command {
    clap::Command::new(spec.name)
        .display_name("tenet")
        .about(spec.summary)
        .override_usage(spec.render_usage())
        .after_help(render_details(spec))
        .args(spec.arguments.iter().map(|argument| {
            let built = Arg::new(argument.name)
                .value_name(argument.name)
                .help(argument.help)
                .required(argument.is_required);

            if argument.allows_many {
                built.num_args(1..).action(ArgAction::Append)
            } else {
                built.action(ArgAction::Set)
            }
        }))
}

/// Who works and the examples, as the help text ends.
fn render_details(spec: &Spec) -> String {
    let mut lines = vec![format!("Who works: {}", spec.who), String::new()];
    lines.push("Examples:".to_owned());

    for example in spec.examples {
        lines.push(format!("  {}", example.command));
        lines.push(format!("      {}", example.why));
    }

    lines.join("\n")
}

/// The exit codes, as the home help ends.
fn exit_codes() -> String {
    let mut lines = vec!["Exit codes:".to_owned()];
    lines.extend(
        EXIT_CODES
            .iter()
            .map(|exit| format!("  {:<5}{}", exit.code, exit.meaning)),
    );
    lines.join("\n")
}

/// A `--budget` value: a finite amount of dollars, zero or more.
fn parse_dollars(text: &str) -> Result<f64, String> {
    match text.parse::<f64>() {
        Ok(dollars) if dollars.is_finite() && dollars >= 0.0_f64 => Ok(dollars),
        Ok(_) | Err(_) => Err("expected an amount of dollars, such as 5 or 0.50".to_owned()),
    }
}
