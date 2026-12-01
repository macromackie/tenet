//! Covers `report: every-screen-has-a-golden-file-and-a-test-fails-when-a-rendering`.

use std::{
    fs,
    path::{Path, PathBuf},
};

use tenet_report::{
    NoSources,
    Report,
    Terminal,
    render_json,
    render_pull_request,
    render_terminal,
};

use crate::{screens, settings};

/// A plain terminal: what a golden file holds.
pub(crate) const PLAIN: Terminal = Terminal {
    is_color_allowed: true,
    is_terminal: false,
    is_utf8: true,
    width: 80,
};

/// The plain rendering of a report, with no source file.
pub(crate) fn render_plain(report: &Report) -> String {
    render_terminal(report, &PLAIN, &NoSources)
}

fn find_golden_directory() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("golden")
}

/// Compares `actual` with the golden file `name`, or rewrites it when `TENET_BLESS=1`.
pub(crate) fn check(name: &str, actual: &str) {
    check_file(&find_golden_directory().join(name), actual);
}

/// Compares `actual` with the committed file at `path`, or rewrites it when `TENET_BLESS=1`.
pub(crate) fn check_file(path: &Path, actual: &str) {
    let shown = path.display().to_string();

    if settings::is_blessing() {
        assert!(
            fs::create_dir_all(path.parent().unwrap_or(path)).is_ok(),
            "cannot create the folder of {shown:?}"
        );
        assert!(fs::write(path, actual).is_ok(), "cannot write {shown:?}");

        return;
    }

    let expected = fs::read_to_string(path)
        .unwrap_or_else(|error| format!("<missing {}: {error}>", path.display()));
    assert_eq!(
        actual, expected,
        "{shown:?} differs from its committed file; run with TENET_BLESS=1 to rewrite it"
    );
}

/// The renderings of every screen: `.txt` for the terminal, `.json`, and `.md` for the pull
/// request.
pub(crate) fn build_renderings() -> Vec<(String, String)> {
    let mut out = Vec::new();

    for (name, report, sources) in screens::list_screens() {
        out.push((
            format!("{name}.json"),
            render_json(&report).unwrap_or_default(),
        ));

        if name == "pull-request" {
            out.push((format!("{name}.md"), render_pull_request(&report, &sources)));
        } else {
            out.push((
                format!("{name}.txt"),
                render_terminal(&report, &PLAIN, &sources),
            ));
        }
    }

    out
}

/// Covers `report: every-screen-has-a-golden-file-and-a-test-fails-when-a-rendering`.
#[test]
fn every_screen_matches_its_golden_file() {
    for (name, actual) in build_renderings() {
        check(&name, &actual);
    }
}

/// Covers the `report` contract.
///
/// Every screen has a golden file (the list of screens).
#[test]
fn every_listed_screen_is_built() {
    let names: Vec<&str> = screens::list_screens()
        .into_iter()
        .map(|(name, ..)| name)
        .collect();
    let listed = [
        "home",
        "home-empty",
        "scan",
        "check-holds",
        "check-violated",
        "check-unverified",
        "check-no-model",
        "fix",
        "review-question",
        "require",
        "ask",
        "improve",
        "pull-request",
        "failure-document",
        "failure-worker",
    ];
    assert_eq!(names, listed);
}

#[test]
fn no_rendering_has_trailing_spaces_or_escapes() {
    for (name, text) in build_renderings() {
        assert!(text.ends_with('\n'), "{name:?} lacks a final newline");
        assert!(!text.ends_with("\n\n"), "{name:?} ends with a blank line");
        assert!(
            !text.contains('\u{1b}'),
            "{name:?} holds an escape without color"
        );

        for line in text.lines() {
            assert_eq!(
                line,
                line.trim_end(),
                "{name:?} has trailing spaces in {line:?}"
            );
        }
    }
}

/// The screen texts the spec prints, which the renderings must contain line for line.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
const SPEC_TEXTS: [(&str, &str); 4] = [
    (
        "home.txt",
        "my-app   38 contracts   catches 81% of planted bugs   74% settled by script\n\n  \
         packages/billing/    function   ██████████   all hold\n  packages/api/        boundary   \
         ███████░░░   2 violated\n  packages/importer/   mixed      ██░░░░░░░░   split \
         proposed\n\n  3 questions need you.   Next: tenet review\n",
    ),
    (
        "ask.txt",
        "refunds\n\n  No. A charge of 10.005 would refund 10.01, which breaks\n  \"A refund never \
         exceeds its charge.\"\n  @macromackie stated that clause on 2026-11-30, so only a person \
         can change it.\n\n  What would hold: round down, or cap the refund at the charge.\n",
    ),
    (
        "review-question.txt",
        "1 of 3   packages/api/src/export.ts   asked by the keeper of api-export\n\n  export() \
         used to return [] for an empty input. It now throws EmptyInput.\n  Nothing in the docs \
         or tests says which is intended.\n\n  [y] intended: update the clause\n  [n] not \
         intended: restore the old behavior\n  [s] skip\n",
    ),
    (
        "pull-request.md",
        "7 keepers reviewed this change\n  ✓ 5 hold              4 by script, 1 by reading\n  × 1 \
         violated          refunds: \"A refund never exceeds its charge\"\n  ? 1 behavior change   \
         export() now throws on empty input. Intended?\n\n  Changed clause, needs your \
         approval:\n    \"0 means use the default\"  became  \"0 means no timeout\"\n  New code: \
         1 contract drafted for packages/api/src/export.ts\n",
    ),
];

/// Covers the `report` contract.
///
/// Every screen has a golden file; where the spec prints a screen's text, the rendering holds it
/// line for line.
#[test]
fn renderings_hold_the_spec_texts() {
    let all = build_renderings();

    for (name, spec) in SPEC_TEXTS {
        let text = all
            .iter()
            .find(|(file, _)| file == name)
            .map(|(_, text)| text.as_str())
            .unwrap_or_default();
        assert!(
            text.contains(spec),
            "{name:?} does not hold the spec text:\n{text:?}"
        );
    }
}
