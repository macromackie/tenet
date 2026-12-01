//! The screens of `tenet check`.

use tenet_contracts::{DecidedBy, Kind, QuestionKind, Reason, Source, State};
use tenet_report::{ClauseReport, Command, Report, Summary};

use super::{REFUND_CLAUSE, Sources, TIMEOUT_CLAUSE};
use crate::build::{
    build_clause,
    build_contract,
    build_counts,
    build_derived_source,
    build_finding,
    build_next,
    build_question,
    build_sources,
    build_stated_source,
    build_unverified,
    build_violated,
    explain_finding,
    report,
};

pub(crate) fn check_holds() -> Report {
    Report {
        summary: Summary {
            by_reading: 3,
            by_script: 9,
            cached: 4,
            duration_ms: 640,
            ..build_counts(12, 0, 0)
        },
        ..report(Command::Check, 4)
    }
}

pub(crate) fn check_violated() -> Report {
    let found = build_finding(
        "packages/api/src/timeouts.ts",
        41,
        Some((14, 40)),
        "0 falls through to the default",
        "script checks/zero-disables.test.ts",
    );
    let timeouts = build_contract(
        "api-timeouts",
        Kind::Boundary,
        vec![
            build_violated(
                TIMEOUT_CLAUSE,
                build_stated_source("@macromackie", "2026-11-30"),
                DecidedBy::Script,
                explain_finding(
                    found,
                    "resolveTimeout({ timeout: 0 }) returned 30000",
                    "0",
                    Some("use ?? in place of ||"),
                ),
            ),
            build_unverified(
                "Retries stop after three attempts.",
                build_derived_source("the retry loop in `request()`"),
                Reason::NoModel,
            ),
            build_unverified(
                "A request without a deadline gets the default deadline.",
                Source::Pack {},
                Reason::Budget,
            ),
        ],
    );
    Report {
        contracts: vec![timeouts],
        next: vec![build_next(
            "tenet fix api-timeouts",
            "1 clause is violated.",
        )],
        summary: Summary {
            by_reading: 4,
            by_script: 34,
            cost_usd: 0.004,
            duration_ms: 1_200,
            ..build_counts(38, 1, 2)
        },
        ..report(Command::Check, 9)
    }
}

pub(crate) fn build_timeout_source() -> Sources {
    build_sources(&[(
        "packages/api/src/timeouts.ts",
        40,
        &[
            "export function resolveTimeout(opts: Options): number {",
            "  const ms = opts.timeout || DEFAULT_MS",
        ],
    )])
}

/// A clause whose failing check its keeper found at fault, with the keeper's sentence.
fn build_at_fault() -> ClauseReport {
    let mut clause = build_unverified(
        "An export names the user who asked for it.",
        build_stated_source("@macromackie", "2026-11-02"),
        Reason::CheckError,
    );
    clause.by = DecidedBy::Reading;
    clause.findings = vec![build_finding(
        "packages/api-export/.contracts/api-export/CONTRACT.md",
        14,
        None,
        "The check's stand-in user lacks the email that the export now reads.",
        "reading",
    )];
    clause
}

/// A violation the keeper read and the second reader did not confirm.
fn build_disputed() -> ClauseReport {
    let mut clause = build_unverified(
        "Exports never include a deleted row.",
        build_derived_source("the export tests"),
        Reason::Disagreement,
    );
    clause.by = DecidedBy::SecondReader;
    clause
}

pub(crate) fn check_unverified() -> Report {
    let export = build_contract(
        "api-export",
        Kind::Boundary,
        vec![
            build_clause(
                "An export lists rows in id order.",
                build_stated_source("@macromackie", "2026-11-02"),
                State::Holds,
                DecidedBy::Script,
            ),
            build_unverified(
                "An empty input returns an empty export.",
                Source::Observed {},
                Reason::ReceiptStale,
            ),
            build_disputed(),
            build_at_fault(),
        ],
    );
    let mut asked = build_question(
        "api-export",
        "q-5be0a1c4",
        "The keeper saw a deleted row in an export, and the second reader did not.",
        Some("Which one is right?"),
        Some("packages/api/src/export.ts"),
    );
    asked.question.kind = QuestionKind::Disagreement;
    Report {
        contracts: vec![export],
        next: vec![
            build_next(
                "tenet scan",
                "1 clause changed after its exam. 1 clause has a check that cannot be trusted on \
                 the code as it is.",
            ),
            build_next("tenet review", "1 question needs you."),
        ],
        questions: vec![asked],
        summary: Summary {
            by_reading: 2,
            by_script: 1,
            cost_usd: 0.0021,
            duration_ms: 3_400,
            questions: 1,
            ..build_counts(1, 0, 3)
        },
        ..report(Command::Check, 1)
    }
}

pub(crate) fn check_no_model() -> Report {
    let mut failing = build_finding(
        ".contracts/refunds/assets/checks/refund-cap.test.mjs",
        1,
        None,
        "the check failed",
        "script checks/refund-cap.test.mjs",
    );
    failing.output = Some(
        "TAP version 13\n# refund never exceeds charge\nnot ok 1 - refund never exceeds charge\n  \
         ---\n  expected: 1000\n  actual: 1001\n  ...\n"
            .to_owned(),
    );
    let refunds = build_contract(
        "refunds",
        Kind::Function,
        vec![
            build_violated(
                REFUND_CLAUSE,
                build_stated_source("@macromackie", "2026-11-30"),
                DecidedBy::Script,
                failing,
            ),
            build_unverified(
                "A refund names its charge in the ledger.",
                build_derived_source("the ledger schema"),
                Reason::NoModel,
            ),
        ],
    );
    Report {
        contracts: vec![refunds],
        next: vec![build_next(
            "tenet check",
            "Set OPENROUTER_API_KEY to read the clause that needs it.",
        )],
        summary: Summary {
            by_script: 5,
            duration_ms: 910,
            ..build_counts(4, 1, 1)
        },
        ..report(Command::Check, 2)
    }
}
