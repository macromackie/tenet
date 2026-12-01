//! One test or more per clause of `report` about what a screen draws: findings, unverified
//! clauses, the home bar and document problems.

use tenet_contracts::{DecidedBy, Kind, PieceKind};
use tenet_report::{Command, Report, Summary, render_terminal};

use crate::{
    build::{
        build_contract,
        build_finding,
        build_piece,
        build_sources,
        build_stated_source,
        build_violated,
        report,
        split,
    },
    golden::{PLAIN, render_plain},
    screens,
};

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn a_finding_shows_every_row() {
    let (_, report, files) = screens::list_screens()
        .into_iter()
        .find(|(name, ..)| *name == "check-violated")
        .unwrap();
    let text = render_terminal(&report, &PLAIN, &files);
    let expected = [
        "violated  api-timeouts: An explicit timeout of 0 disables the timeout.",
        "    ╭─[packages/api/src/timeouts.ts:41:14]",
        " 41 │   const ms = opts.timeout || DEFAULT_MS",
        "    │              ──────────────────────────  0 falls through to the default",
        "    ╰─",
        "  observed  resolveTimeout({ timeout: 0 }) returned 30000, expected 0",
        "  source    stated by @macromackie on 2026-11-30",
        "  found by  script checks/zero-disables.test.ts",
        "  fix       use ?? in place of ||            tenet fix api-timeouts",
    ];
    assert!(text.starts_with(&expected.join("\n")), "{text:?}");
}

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
///
/// A finding with no column underlines the whole line.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn a_finding_without_a_column_underlines_the_whole_line() {
    let found = build_finding("a.ts", 2, None, "here", "reading");
    let broken = build_contract(
        "a",
        Kind::Function,
        vec![build_violated(
            "A breaks.",
            build_stated_source("@macromackie", "2026-11-30"),
            DecidedBy::Reading,
            found,
        )],
    );
    let files = build_sources(&[("a.ts", 2, &["    return total;"])]);
    let text = render_terminal(
        &Report {
            contracts: vec![broken],
            ..report(Command::Check, 1)
        },
        &PLAIN,
        &files,
    );
    assert!(text.contains("  │     ─────────────  here\n"), "{text:?}");
}

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
///
/// A finding whose file cannot be read prints the header and the rows without a snippet.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn a_finding_whose_file_cannot_be_read_has_no_snippet() {
    let text = render_plain(&screens::check_violated());
    assert!(text.contains(
        "  at        packages/api/src/timeouts.ts:41:14   0 falls through to the default\n"
    ));
    assert!(!text.contains('╭'));
    assert!(text.contains("  found by  script checks/zero-disables.test.ts\n"));
}

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
///
/// When no keeper explained a failing check, `observed` is replaced by the last 20 lines of the
/// check's output under `output`.
#[test]
fn an_unexplained_failure_shows_the_last_twenty_lines_of_output() {
    let mut found = build_finding("check.mjs", 1, None, "the check failed", "script check.mjs");
    let lines: Vec<String> = (1_u32..=30)
        .map(|number| format!("line {number}"))
        .collect();
    found.output = Some(lines.join("\n"));
    let broken = build_contract(
        "a",
        Kind::Function,
        vec![build_violated(
            "A breaks.",
            build_stated_source("@macromackie", "2026-11-30"),
            DecidedBy::Script,
            found,
        )],
    );
    let text = render_plain(&Report {
        contracts: vec![broken],
        ..report(Command::Check, 1)
    });
    assert!(text.contains("  output    line 11\n            line 12\n"));
    assert!(text.contains("            line 30\n"));
    assert!(!text.contains("line 10\n"));
    assert!(!text.contains("observed"));
}

/// Covers `report: every-finding-shows-the-clause-the-span-what-was-observed`.
///
/// An unverified clause prints one line: `unverified  <contract>: <sentence>` and its reason in
/// plain words.
#[test]
fn an_unverified_clause_prints_its_line_and_its_reason() {
    let text = render_plain(&screens::check_violated());
    assert!(text.contains(
        "unverified  api-timeouts: Retries stop after three attempts.\n  why       the clause \
         needs reading, and no model key is set\n"
    ));
}

/// Covers `report: a-bar-in-the-home-screen-shows-the-share-of-a-row-s-clauses-that`.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn the_home_bar_shows_the_share_that_holds() {
    let rows = vec![
        build_piece("all/", PieceKind::Function, 3, 0, 0),
        build_piece("most/", PieceKind::Boundary, 99, 1, 0),
        build_piece("few/", PieceKind::Machine, 1, 0, 99),
        build_piece("none/", PieceKind::Package, 0, 0, 2),
        build_piece("mixed/", PieceKind::Mixed, 1, 0, 1),
    ];
    let mut home = Report {
        pieces: rows,
        ..report(Command::Home, 5)
    };
    home.pieces.last_mut().unwrap().split = vec![split("mixed/a/", Kind::Function)];
    let text = render_plain(&home);
    assert!(
        text.contains("  all/     function   ██████████   all hold\n"),
        "{text:?}"
    );
    assert!(text.contains("  most/    boundary   █████████░   1 violated\n"));
    assert!(text.contains("  few/     machine    █░░░░░░░░░   99 unverified\n"));
    assert!(text.contains("  none/    package    ░░░░░░░░░░   2 unverified\n"));
    assert!(text.contains("  mixed/   mixed      █████░░░░░   split proposed\n"));
    assert!(
        text.starts_with("my-app   5 contracts\n"),
        "a number not known yet is left out"
    );
    let known = Report {
        summary: Summary {
            catch_rate: Some(0.5_f64),
            ..Summary::default()
        },
        ..home
    };
    assert!(
        render_plain(&known).starts_with("my-app   5 contracts   catches 50% of planted bugs\n")
    );
}

/// Covers `report: a-located-document-problem-is-drawn-with-the-offending-line-of`.
#[expect(
    clippy::non_ascii_literal,
    reason = "The expected screens hold the box characters that the spec prints."
)]
#[test]
fn a_document_problem_shows_its_line() {
    let (_, report, files) = screens::list_screens()
        .into_iter()
        .find(|(name, ..)| *name == "failure-document")
        .unwrap();
    let text = render_terminal(&report, &PLAIN, &files);
    assert!(
        text.starts_with(
            "error  Unknown key `govern` in the frontmatter.\n   \
             ╭─[packages/api/.contracts/api-timeouts/CONTRACT.md:4:1]\n 4 │ govern:\n   │ ───────  \
             did you mean `governs`?\n   ╰─\n"
        ),
        "{text:?}"
    );
}

/// Covers `report: every-screen-has-a-golden-file-and-a-test-fails-when-a-rendering`.
///
/// A `check` screen prints violated clauses first, then unverified ones, then one summary line,
/// then the next command. Clauses that hold are counted, not listed.
#[test]
fn a_check_lists_violations_then_unverified_then_the_summary() {
    let text = render_plain(&screens::check_violated());
    let violated_at = text.find("violated  ").unwrap();
    let unverified_at = text.find("unverified  ").unwrap();
    let summary_at = text
        .find("41 clauses: 38 hold, 1 violated, 2 unverified   83% by script   $0.004   1.2s")
        .unwrap();
    let next_at = text.find("Next: tenet fix api-timeouts").unwrap();
    assert!(violated_at < unverified_at);
    assert!(unverified_at < summary_at);
    assert!(summary_at < next_at);
    assert!(!text.contains("holds  "));
}
