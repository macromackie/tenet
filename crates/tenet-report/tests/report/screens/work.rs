//! The screens of `tenet fix`, `tenet review`, `tenet require`, `tenet ask` and `tenet improve`.

use tenet_contracts::{Answer, DecidedBy, Kind, QuestionKind, Role, State, Verdict};
use tenet_report::{
    Action,
    Command,
    FileOutcome,
    FixedClause,
    Funnel,
    Patch,
    PatchedFile,
    Report,
    Summary,
};

use super::{REFUND_CLAUSE, change, refund_finding};
use crate::build::{
    build_clause,
    build_contract,
    build_counts,
    build_next,
    build_question,
    build_stated_source,
    build_violated,
    derive_slug,
    report,
};

pub(crate) fn build_fix() -> Report {
    let refunds = build_contract(
        "refunds",
        Kind::Function,
        vec![build_clause(
            REFUND_CLAUSE,
            build_stated_source("@macromackie", "2026-11-30"),
            State::Holds,
            DecidedBy::Script,
        )],
    );
    let diff = "--- a/packages/billing/src/refunds/refund.ts\n+++ \
                b/packages/billing/src/refunds/refund.ts\n@@ -41,3 +41,3 @@\n-  const cents = \
                Math.ceil(amount);\n+  const cents = Math.floor(amount);\n";
    Report {
        contracts: vec![refunds],
        next: vec![build_next(
            "tenet check",
            "Confirm that every contract still holds.",
        )],
        patch: Some(Patch {
            accepted_by: vec!["refunds".to_owned(), "fixed-suite".to_owned()],
            diff: diff.to_owned(),
            files: vec![
                PatchedFile {
                    outcome: FileOutcome::Applied,
                    path: "packages/billing/src/refunds/refund.ts".to_owned(),
                },
                PatchedFile {
                    outcome: FileOutcome::Created,
                    path: "packages/billing/src/refunds/cap.ts".to_owned(),
                },
                PatchedFile {
                    outcome: FileOutcome::LeftAlone,
                    path: "packages/billing/src/ledger.ts".to_owned(),
                },
            ],
            fixes: vec![FixedClause {
                clause: derive_slug(REFUND_CLAUSE),
                contract: "refunds".to_owned(),
            }],
        }),
        summary: Summary {
            by_script: 1,
            cost_usd: 0.12,
            duration_ms: 21_300,
            ..build_counts(1, 0, 0)
        },
        ..report(Command::Fix, 1)
    }
}

pub(crate) fn review_question() -> Report {
    let first = build_question(
        "api-export",
        "q-3fa9c1d2",
        "export() used to return [] for an empty input. It now throws EmptyInput.",
        Some("Nothing in the docs or tests says which is intended."),
        Some("packages/api/src/export.ts"),
    );
    let mut second = build_question(
        "refunds",
        "q-7d01e9aa",
        "Should a refund of a disputed charge wait for the dispute to close?",
        None,
        None,
    );
    second.question.asked_by = Role::Lead;
    second.question.kind = QuestionKind::NewClause;
    let mut third = build_question(
        "importer",
        "q-c2b84f10",
        "parseRow() now trims spaces in quoted fields.",
        None,
        Some("packages/importer/src/parse.ts"),
    );
    third.question.line = Some(88);
    Report {
        next: vec![build_next(
            "tenet review q-3fa9c1d2 y",
            "Answer one without a prompt.",
        )],
        questions: vec![first, second, third],
        summary: Summary {
            questions: 3,
            ..Summary::default()
        },
        ..report(Command::Review, 3)
    }
}

pub(crate) fn require() -> Report {
    let added = build_clause(
        "Retries stop after three attempts.",
        build_stated_source("@macromackie", "2026-11-30"),
        State::Holds,
        DecidedBy::Script,
    );
    Report {
        changes: vec![
            change(
                Action::Updated,
                "packages/api/.contracts/api-timeouts/CONTRACT.md",
                "added the clause",
            ),
            change(
                Action::Created,
                "packages/api/.contracts/api-timeouts/assets/checks/retries.test.mjs",
                "check for the clause",
            ),
            change(
                Action::Updated,
                "packages/api/.contracts/api-timeouts/assets/receipt.json",
                "the keeper passed its exam",
            ),
        ],
        contracts: vec![build_contract("api-timeouts", Kind::Boundary, vec![added])],
        summary: Summary {
            by_script: 1,
            cost_usd: 0.09,
            duration_ms: 18_400,
            ..build_counts(1, 0, 0)
        },
        ..report(Command::Require, 9)
    }
}

pub(crate) fn build_ask() -> Report {
    let refunds = build_contract(
        "refunds",
        Kind::Function,
        vec![build_clause(
            REFUND_CLAUSE,
            build_stated_source("@macromackie", "2026-11-30"),
            State::Holds,
            DecidedBy::Script,
        )],
    );
    Report {
        answer: Some(Answer {
            clauses: vec![derive_slug(REFUND_CLAUSE)],
            contract: "refunds".to_owned(),
            evidence: Vec::new(),
            suggestion: Some("Round down, or cap the refund at the charge.".to_owned()),
            text: "A charge of 10.005 would refund 10.01, which breaks \"A refund never exceeds \
                   its charge.\""
                .to_owned(),
            verdict: Some(Verdict::No),
        }),
        contracts: vec![refunds],
        summary: Summary {
            cost_usd: 0.0009,
            duration_ms: 2_100,
            ..Summary::default()
        },
        ..report(Command::Ask, 1)
    }
}

pub(crate) fn build_improve() -> Report {
    let refunds = build_contract(
        "refunds",
        Kind::Function,
        vec![build_violated(
            REFUND_CLAUSE,
            build_stated_source("@macromackie", "2026-11-30"),
            DecidedBy::Reading,
            refund_finding(),
        )],
    );
    Report {
        changes: vec![
            change(
                Action::Created,
                "packages/importer/.contracts/importer/CONTRACT.md",
                "drafted 5 clauses",
            ),
            change(
                Action::Updated,
                "packages/billing/src/refunds/refund.ts",
                "fix kept: round down",
            ),
        ],
        contracts: vec![refunds],
        funnel: Some(Funnel {
            budget_usd: Some(2.0),
            bugs_confirmed: 2,
            candidates: 4,
            clauses_passed: 14,
            fixes_kept: 1,
            pieces_visited: 3,
        }),
        next: vec![build_next(
            "tenet fix refunds",
            "1 bug is confirmed and not fixed yet.",
        )],
        summary: Summary {
            by_reading: 6,
            by_script: 11,
            cost_usd: 1.84,
            duration_ms: 412_000,
            ..build_counts(16, 1, 0)
        },
        ..report(Command::Improve, 6)
    }
}
