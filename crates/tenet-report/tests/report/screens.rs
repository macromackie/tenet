//! The report value of every screen, built in the test.

mod check;
mod failure;
mod home;
mod pull_request;
mod work;

use alloc::collections::BTreeMap;

pub(crate) use check::check_violated;
use check::{build_timeout_source, check_holds, check_no_model, check_unverified};
pub(crate) use failure::build_worker_failure;
use failure::{build_contract_source, build_document_failure};
use home::{build_empty_home, build_home, scan};
use pull_request::pull_request;
use tenet_report::{Action, Change, FindingReport, Report};
pub(crate) use work::{build_ask, review_question};
use work::{build_fix, build_improve, require};

use crate::build::{build_finding, build_sources, explain_finding};

/// The source files that screens point at.
pub(crate) type Sources = BTreeMap<String, String>;

/// Every screen, by name, with its report and the source lines it may draw.
pub(crate) fn list_screens() -> Vec<(&'static str, Report, Sources)> {
    vec![
        ("home", build_home(), Sources::new()),
        ("home-empty", build_empty_home(), Sources::new()),
        ("scan", scan(), refund_source()),
        ("check-holds", check_holds(), Sources::new()),
        ("check-violated", check_violated(), build_timeout_source()),
        ("check-unverified", check_unverified(), Sources::new()),
        ("check-no-model", check_no_model(), Sources::new()),
        ("fix", build_fix(), Sources::new()),
        ("review-question", review_question(), Sources::new()),
        ("require", require(), Sources::new()),
        ("ask", build_ask(), Sources::new()),
        ("improve", build_improve(), refund_source()),
        ("pull-request", pull_request(), refund_source()),
        (
            "failure-document",
            build_document_failure(),
            build_contract_source(),
        ),
        ("failure-worker", build_worker_failure(), Sources::new()),
    ]
}

/// The clause of the spec's diagnostic sample.
pub(crate) const TIMEOUT_CLAUSE: &str = "An explicit timeout of 0 disables the timeout.";
/// The clause most screens are about.
pub(crate) const REFUND_CLAUSE: &str = "A refund never exceeds its charge.";

pub(crate) fn refund_finding() -> FindingReport {
    let found = build_finding(
        "packages/billing/src/refunds/refund.ts",
        41,
        Some((17, 34)),
        "rounds up, so a refund can exceed its charge",
        "script checks/refund-cap.test.mjs",
    );
    explain_finding(
        found,
        "refund(1000.5) returned 1001",
        "at most 1000",
        Some("round down"),
    )
}

fn refund_source() -> Sources {
    build_sources(&[(
        "packages/billing/src/refunds/refund.ts",
        40,
        &[
            "export function refund(amount: number): number {",
            "  const cents = Math.ceil(amount);",
            "  return cents;",
        ],
    )])
}

fn change(action: Action, path: &str, what: &str) -> Change {
    Change {
        action,
        clause: None,
        path: path.to_owned(),
        what: what.to_owned(),
    }
}
