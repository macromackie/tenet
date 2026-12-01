//! One test or more per clause of `report` about color, ASCII and text from outside.

use alloc::collections::BTreeMap;

use tenet_contracts::{DecidedBy, Kind};
use tenet_report::{
    Command,
    NoSources,
    Report,
    Terminal,
    render_json,
    render_pull_request,
    render_terminal,
};

use crate::{
    build::{
        build_contract,
        build_finding,
        build_next,
        build_question,
        build_stated_source,
        build_violated,
        report,
    },
    golden::PLAIN,
    screens,
};

/// The escape, bidirectional override and other control characters a hostile text may carry.
const HOSTILE: &str = "\u{1b}[31m\u{1b}]8;;http://x\u{7}\u{202e}\u{0}\u{8}";

fn strip_ansi(text: &str) -> String {
    let mut out = String::new();
    let mut is_escaping = false;

    for character in text.chars() {
        if character == '\u{1b}' {
            is_escaping = true;
        } else if is_escaping {
            is_escaping = !character.is_ascii_alphabetic();
        } else {
            out.push(character);
        }
    }

    out
}

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
///
/// Without color the same characters are printed. On a terminal that is not UTF-8, `|`, `-` and `^`
/// replace the box characters.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn color_and_ascii_keep_the_same_layout() {
    let (_, report, files) = screens::list_screens()
        .into_iter()
        .find(|(name, ..)| *name == "check-violated")
        .unwrap();
    let colored = render_terminal(
        &report,
        &Terminal {
            is_terminal: true,
            ..PLAIN
        },
        &files,
    );
    assert!(colored.contains('\u{1b}'));
    assert_eq!(
        strip_ansi(&colored),
        render_terminal(&report, &PLAIN, &files)
    );
    let ascii = render_terminal(
        &report,
        &Terminal {
            is_utf8: false,
            ..PLAIN
        },
        &files,
    );
    assert!(ascii.contains("    |-[packages/api/src/timeouts.ts:41:14]\n 41 |   const ms"));
    assert!(ascii.contains("    |              ^^^^^^^^^^^^^^^^^^^^^^^^^^  0 falls"));
    assert!(ascii.contains("    |-\n"));
    assert!(!ascii.chars().any(|character| "╭╰│─█░┆".contains(character)));
}

/// Covers `report: color-is-used-only-when-standard-output-is-a-terminal-and-no`.
#[test]
fn color_needs_a_terminal_and_permission() {
    let report = screens::check_violated();
    let with = |is_terminal, color_allowed| {
        render_terminal(
            &report,
            &Terminal {
                is_color_allowed: color_allowed,
                is_terminal,
                ..PLAIN
            },
            &NoSources,
        )
    };
    assert!(with(true, true).contains('\u{1b}'));
    assert!(!with(true, false).contains('\u{1b}'));
    assert!(!with(false, true).contains('\u{1b}'));
}

/// A report and source files whose every outside text carries [`HOSTILE`].
fn build_hostile_report() -> (Report, BTreeMap<String, String>) {
    let mut found = build_finding(
        &format!("a{HOSTILE}.ts"),
        1,
        Some((1, 4)),
        &format!("label{HOSTILE}"),
        &format!("by{HOSTILE}"),
    );
    found.finding.observed = Some(format!("seen{HOSTILE}"));
    let sentence = format!("A{HOSTILE} breaks.");
    let broken = build_contract(
        "a",
        Kind::Function,
        vec![build_violated(
            &sentence,
            build_stated_source(&format!("x{HOSTILE}"), "2026"),
            DecidedBy::Reading,
            found,
        )],
    );
    let files: BTreeMap<String, String> =
        [(format!("a{HOSTILE}.ts"), format!("let{HOSTILE} x = 1;"))].into();
    let asked = build_question(
        "a",
        "q-1",
        &format!("Why{HOSTILE}?"),
        Some(HOSTILE),
        Some(HOSTILE),
    );
    let base = Report {
        contracts: vec![broken],
        next: vec![build_next(HOSTILE, HOSTILE)],
        notices: vec![HOSTILE.to_owned()],
        questions: vec![asked],
        ..report(Command::Check, 1)
    };
    (base, files)
}

/// Covers `report: text-that-came-from-a-model-a-script-or-a-file-is-stripped-of`.
#[test]
fn hostile_text_reaches_no_rendering() {
    let (base, files) = build_hostile_report();
    let review = Report {
        command: Command::Review,
        ..base.clone()
    };
    let mut answer = screens::build_ask();
    answer.answer.as_mut().unwrap().text.push_str(HOSTILE);
    let renderings = [
        render_terminal(&base, &PLAIN, &files),
        render_terminal(&review, &PLAIN, &files),
        render_pull_request(&base, &files),
        render_terminal(&answer, &PLAIN, &files),
    ];

    for text in &renderings {
        let bad = text.chars().find(|character| is_unsafe(*character));
        assert_eq!(bad, None, "{text:?}");
    }

    let json = render_json(&base).unwrap();
    assert!(
        !json.chars().any(is_bare_control),
        "the JSON escapes controls"
    );
}

/// Tells whether `character` is a control character other than a newline.
const fn is_bare_control(character: char) -> bool {
    character.is_control() && character != '\n'
}

/// Tells whether `character` may not reach a rendering: a bare control or a right-to-left
/// override.
const fn is_unsafe(character: char) -> bool {
    is_bare_control(character) || character == '\u{202e}'
}
