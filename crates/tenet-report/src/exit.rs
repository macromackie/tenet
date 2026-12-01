use tenet_contracts::State;

use crate::{Command, Report};

/// Every clause holds and no question is open.
const HOLDS: u8 = 0;
/// A clause is violated.
const VIOLATED: u8 = 1;
/// A clause is unverified or a question is open.
const UNSETTLED: u8 = 2;
/// Tenet itself failed.
const FAILED: u8 = 3;
/// The commands that exit 0 unless Tenet failed.
const ALWAYS_HOLDING: [Command; 2] = [Command::Ask, Command::Home];

/// The exit code of a report.
///
/// It is 3 when Tenet failed, else 1 when a clause is violated, else 2 when
/// a clause is unverified or a question is open, else 0. The home screen and `tenet ask` exit 0
/// unless Tenet failed. A cancelled run is the caller's to report as 130.
#[inline]
#[must_use]
pub fn exit_code(report: &Report) -> u8 {
    if report.failure.is_some() {
        return FAILED;
    }

    if ALWAYS_HOLDING.contains(&report.command) {
        return HOLDS;
    }

    if report.summary.violated > 0 || has_state(report, State::Violated) {
        return VIOLATED;
    }

    let open = report.summary.questions > 0 || !report.questions.is_empty();

    if open || report.summary.unverified > 0 || has_state(report, State::Unverified) {
        return UNSETTLED;
    }

    HOLDS
}

fn has_state(report: &Report, state: State) -> bool {
    report
        .contracts
        .iter()
        .flat_map(|contract| &contract.clauses)
        .any(|clause| clause.state == state)
}
