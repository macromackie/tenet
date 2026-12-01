//! The home screens and the first scan.

use tenet_contracts::{DecidedBy, Kind, PieceKind, Reason, Source, State};
use tenet_report::{Action, Command, Report, Summary};

use super::{REFUND_CLAUSE, change, refund_finding};
use crate::build::{
    build_clause,
    build_contract,
    build_counts,
    build_derived_source,
    build_next,
    build_piece,
    build_stated_source,
    build_unverified,
    build_violated,
    report,
    split,
};

pub(crate) fn build_home() -> Report {
    let mut importer = build_piece("packages/importer/", PieceKind::Mixed, 1, 0, 4);
    importer.split = vec![
        split("packages/importer/parse/", Kind::Function),
        split("packages/importer/jobs/", Kind::Machine),
    ];
    Report {
        next: vec![build_next("tenet review", "3 questions need you.")],
        pieces: vec![
            build_piece("packages/billing/", PieceKind::Function, 10, 0, 0),
            build_piece("packages/api/", PieceKind::Boundary, 5, 2, 0),
            importer,
        ],
        summary: Summary {
            catch_rate: Some(0.81),
            questions: 3,
            script_share: Some(0.74),
            ..Summary::default()
        },
        ..report(Command::Home, 38)
    }
}

pub(crate) fn build_empty_home() -> Report {
    Report {
        next: vec![build_next("tenet scan", "Nothing is under contract yet.")],
        notices: vec!["Node 22.19 or later is not on PATH, and tenet scan needs it.".to_owned()],
        ..report(Command::Home, 0)
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "A screen's report is data, written out in one place."
)]
pub(crate) fn scan() -> Report {
    let mut export = build_piece("packages/billing/src/export.ts", PieceKind::Mixed, 0, 0, 2);
    export.reason = Some("Formats rows and writes files in one function.".to_owned());
    export.split = vec![
        split("packages/billing/src/export/format.ts", Kind::Function),
        split("packages/billing/src/export/write.ts", Kind::Boundary),
    ];
    let mut legacy = build_piece("packages/legacy/", PieceKind::Exempt, 0, 0, 0);
    legacy.reason = Some("Generated client.".to_owned());
    let refunds = build_contract(
        "refunds",
        Kind::Function,
        vec![
            build_violated(
                REFUND_CLAUSE,
                build_stated_source("@macromackie", "2026-11-30"),
                DecidedBy::Script,
                refund_finding(),
            ),
            build_clause(
                "Refunding twice with the same request id changes nothing.",
                build_derived_source("the doc comment on `refund()`"),
                State::Holds,
                DecidedBy::Script,
            ),
            build_unverified(
                "An empty batch returns an empty result.",
                Source::Observed {},
                Reason::ExamFailed,
            ),
        ],
    );
    Report {
        changes: vec![
            change(
                Action::Created,
                "packages/billing/.contracts/refunds/CONTRACT.md",
                "drafted 3 clauses",
            ),
            change(
                Action::Created,
                "packages/billing/.contracts/refunds/assets/checks/refund-cap.test.mjs",
                "check for a refund never exceeding its charge",
            ),
            change(
                Action::Created,
                "tenet.toml",
                "detected the pack typescript",
            ),
        ],
        contracts: vec![refunds],
        next: vec![build_next(
            "tenet fix refunds",
            "1 clause is violated on today's code.",
        )],
        pieces: vec![
            build_piece(
                "packages/billing/src/refunds/",
                PieceKind::Function,
                1,
                1,
                1,
            ),
            export,
            legacy,
        ],
        summary: Summary {
            by_script: 2,
            catch_rate: Some(0.78),
            cost_usd: 0.41,
            duration_ms: 48_200,
            script_share: Some(0.67),
            ..build_counts(1, 1, 1)
        },
        ..report(Command::Scan, 1)
    }
}
