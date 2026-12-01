//! The pull request comment.

use tenet_contracts::{DecidedBy, Kind, Reason, Source, State};
use tenet_report::{Action, Change, ClauseEdit, Command, Report, Summary};

use super::{REFUND_CLAUSE, change, refund_finding};
use crate::build::{
    build_clause,
    build_contract,
    build_counts,
    build_derived_source,
    build_question,
    build_stated_source,
    build_unverified,
    build_violated,
    report,
};

#[expect(
    clippy::too_many_lines,
    reason = "A screen's report is data, written out in one place."
)]
pub(crate) fn pull_request() -> Report {
    let holding = |name: &str, sentence: &str, by: DecidedBy| {
        build_contract(
            name,
            Kind::Function,
            vec![build_clause(
                sentence,
                build_derived_source("the tests"),
                State::Holds,
                by,
            )],
        )
    };
    let mut contracts = vec![
        holding(
            "billing",
            "An invoice total is the sum of its lines.",
            DecidedBy::Script,
        ),
        holding(
            "ledger",
            "A ledger entry is never edited.",
            DecidedBy::Script,
        ),
        holding("api-timeouts", "0 means no timeout.", DecidedBy::Script),
        holding(
            "importer",
            "A row with a bad date is rejected.",
            DecidedBy::Script,
        ),
        holding(
            "sessions",
            "A session expires after 30 days.",
            DecidedBy::Reading,
        ),
    ];
    contracts.push(build_contract(
        "refunds",
        Kind::Function,
        vec![build_violated(
            REFUND_CLAUSE,
            build_stated_source("@macromackie", "2026-11-30"),
            DecidedBy::Script,
            refund_finding(),
        )],
    ));
    contracts.push(build_contract(
        "api-export",
        Kind::Boundary,
        vec![build_unverified(
            "An empty input returns an empty export.",
            Source::Observed {},
            Reason::BehaviorChanged,
        )],
    ));
    let edit = ClauseEdit {
        after: "0 means no timeout".to_owned(),
        before: "0 means use the default".to_owned(),
    };
    Report {
        changes: vec![
            Change {
                action: Action::Updated,
                clause: Some(edit),
                path: "packages/api/.contracts/api-timeouts/CONTRACT.md".to_owned(),
                what: "changed a derived clause".to_owned(),
            },
            change(
                Action::Created,
                "packages/api/.contracts/export-format/CONTRACT.md",
                "drafted for packages/api/src/export.ts",
            ),
        ],
        contracts,
        questions: vec![build_question(
            "api-export",
            "q-3fa9c1d2",
            "export() now throws on empty input. Intended?",
            None,
            Some("packages/api/src/export.ts"),
        )],
        summary: Summary {
            by_reading: 1,
            by_script: 5,
            cost_usd: 0.003,
            duration_ms: 5_200,
            questions: 1,
            ..build_counts(5, 1, 1)
        },
        ..report(Command::Check, 7)
    }
}
