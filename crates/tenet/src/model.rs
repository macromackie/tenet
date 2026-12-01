//! The command model: every command, argument, flag and example, declared once.
//!
//! The parser, the help text and the published reference are all built from these values.

mod verbs;

pub(crate) use verbs::VERBS;

/// What an agent needs to know, in four sentences.
pub(crate) const GUIDE: &str = "An agent needs four sentences: read the contracts for the files \
                                you touch, ask the keeper when you are unsure, add a clause when \
                                you add behavior, and stop only at exit 0.";

/// The exit codes of every command and what each one means.
pub(crate) const EXIT_CODES: [ExitCode; 5] = [
    ExitCode {
        code: 0,
        meaning: "Every clause holds and no question is open.",
    },
    ExitCode {
        code: 1,
        meaning: "A clause is violated.",
    },
    ExitCode {
        code: 2,
        meaning: "A clause is unverified or a question is open.",
    },
    ExitCode {
        code: 3,
        meaning: "Tenet itself failed.",
    },
    ExitCode {
        code: 130,
        meaning: "The command was interrupted. What was finished is kept.",
    },
];

/// The flags. Every command accepts every one of them.
pub(crate) const FLAGS: [Flag; 6] = [
    Flag {
        help: "Cover the whole repository, not only what changed.",
        kind: FlagKind::Switch,
        name: "all",
    },
    Flag {
        help: "Print the report as one JSON document.",
        kind: FlagKind::Switch,
        name: "json",
    },
    Flag {
        help: "Spend at most this many dollars on models in this command.",
        kind: FlagKind::Dollars,
        name: "budget",
    },
    Flag {
        help: "Keep every Tenet file under the state directory and leave the tree untouched.",
        kind: FlagKind::Switch,
        name: "private",
    },
    Flag {
        help: "Print help.",
        kind: FlagKind::Help,
        name: "help",
    },
    Flag {
        help: "Print the version.",
        kind: FlagKind::Version,
        name: "version",
    },
];

/// The home screen: `tenet` with no verb.
pub(crate) const HOME: Spec = Spec {
    arguments: &[],
    examples: &[
        Example {
            command: "tenet",
            why: "See the map of the project and what needs you.",
        },
        Example {
            command: "tenet --json",
            why: "Read the same map as one JSON document.",
        },
    ],
    name: "tenet",
    summary: "Shows the map and what needs you.",
    verb: Verb::Home,
    who: "Nobody",
};

/// What a flag takes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum FlagKind {
    /// An amount of dollars.
    Dollars,
    /// Prints help and stops.
    Help,
    /// On or off.
    Switch,
    /// Prints the version and stops.
    Version,
}

/// The commands a person can run.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Verb {
    Ask,
    Check,
    Fix,
    Home,
    Improve,
    Require,
    Review,
    Scan,
}

/// One positional argument of a command. `allows_many` takes one value or more.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Argument {
    pub allows_many: bool,
    pub help: &'static str,
    pub is_required: bool,
    pub name: &'static str,
}

/// A command line and why someone would run it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Example {
    pub command: &'static str,
    pub why: &'static str,
}

/// One exit code and what it means.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ExitCode {
    pub code: u8,
    pub meaning: &'static str,
}

/// One flag, written `--<name>`.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Flag {
    pub help: &'static str,
    pub kind: FlagKind,
    pub name: &'static str,
}

/// One command: its name, what it does, what it takes, who works and examples.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Spec {
    pub arguments: &'static [Argument],
    pub examples: &'static [Example],
    pub name: &'static str,
    pub summary: &'static str,
    pub verb: Verb,
    pub who: &'static str,
}

impl Argument {
    /// How the argument is written in a usage line, such as `<sentence>` or `[path]...`.
    pub(crate) fn render_usage(&self) -> String {
        let many = if self.allows_many { "..." } else { "" };

        if self.is_required {
            format!("<{}>{many}", self.name)
        } else {
            format!("[{}]{many}", self.name)
        }
    }
}

impl Spec {
    /// The command as a person types it, such as `tenet` or `tenet scan`.
    pub(crate) fn render_title(&self) -> String {
        if self.verb == Verb::Home {
            "tenet".to_owned()
        } else {
            format!("tenet {}", self.name)
        }
    }

    /// The usage line, such as `tenet require [flags] <sentence> [path]`.
    pub(crate) fn render_usage(&self) -> String {
        let mut words = vec![self.render_title(), "[flags]".to_owned()];
        words.extend(self.arguments.iter().map(Argument::render_usage));
        words.join(" ")
    }
}
