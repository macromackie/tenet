use tenet_contracts::{DecidedBy, Reason, Source, State};
use tenet_report::{ClauseReport, Next, Report};

use crate::words::{choose_form, count};

/// The ways a model decides a clause by reading.
const READERS: [DecidedBy; 2] = [DecidedBy::Reading, DecidedBy::SecondReader];

/// The counts of a report's clauses and questions, and the next commands they call for.
pub(crate) fn add_conclusion(report: &mut Report) {
    let clauses: Vec<&ClauseReport> = report
        .contracts
        .iter()
        .flat_map(|contract| &contract.clauses)
        .collect();
    let number =
        |keep: &dyn Fn(&ClauseReport) -> bool| clauses.iter().filter(|clause| keep(clause)).count();
    let summary = &mut report.summary;
    summary.holds = number(&|clause| clause.state == State::Holds);
    summary.violated = number(&|clause| clause.state == State::Violated);
    summary.unverified = number(&|clause| clause.state == State::Unverified);
    summary.by_script = number(&|clause| clause.by == DecidedBy::Script);
    summary.by_reading = number(&|clause| READERS.contains(&clause.by));
    summary.cached = number(&|clause| clause.did_hit_cache);
    summary.questions = report.questions.len();
    let steps = list_next_steps(report, &clauses);
    report.next.extend(steps);
}

/// The next commands for a report: fix what is violated, examine what has no current exam, set
/// a key or raise the budget for what could not be read, and answer the open questions.
fn list_next_steps(report: &Report, clauses: &[&ClauseReport]) -> Vec<Next> {
    let mut steps: Vec<Next> = build_fix_step(report).into_iter().collect();
    steps.extend(build_reason_steps(clauses));
    let questions = report.questions.len();

    if questions > 0 {
        let why = format!(
            "{} {} you.",
            count(questions, "question"),
            choose_form(questions, "needs", "need")
        );
        steps.push(build_step("tenet review", why));
    }

    steps
}

/// `tenet fix` for the contracts with a violated clause.
fn build_fix_step(report: &Report) -> Option<Next> {
    let violated: Vec<&str> = report
        .contracts
        .iter()
        .filter(|contract| {
            contract
                .clauses
                .iter()
                .any(|clause| clause.state == State::Violated)
        })
        .map(|contract| contract.name.as_str())
        .collect();
    let command = match violated.as_slice() {
        [] => return None,
        [only] => format!("tenet fix {only}"),
        [_, _, ..] => "tenet fix".to_owned(),
    };
    let number = report.summary.violated;
    let why = format!(
        "{} {} violated.",
        count(number, "clause"),
        choose_form(number, "is", "are")
    );
    Some(build_step(&command, why))
}

/// The next commands for unverified clauses, by their reasons.
fn build_reason_steps(clauses: &[&ClauseReport]) -> Vec<Next> {
    let reasons = |wanted: &[Reason]| {
        clauses
            .iter()
            .filter(|clause| clause.reason.is_some_and(|reason| wanted.contains(&reason)))
            .count()
    };
    let stale = reasons(&[Reason::ReceiptStale]);
    // A pack clause with no exam waits for its pack, which ships the exam, so `tenet scan` would
    // not give it one.
    let pack_unexamined = clauses
        .iter()
        .filter(|clause| {
            clause.reason == Some(Reason::NotExamined) && matches!(clause.source, Source::Pack {})
        })
        .count();
    let unexamined = reasons(&[
        Reason::ExamFailed,
        Reason::NotExamined,
        Reason::ReceiptStale,
    ])
    .saturating_sub(pack_unexamined);
    let unread = reasons(&[Reason::NoModel]);
    let untrusted = reasons(&[Reason::CheckError]);
    let undecided = reasons(&[Reason::Budget, Reason::KeeperError]);
    let mut steps: Vec<Next> = build_scan_step(stale, unexamined, untrusted)
        .into_iter()
        .collect();

    if unread > 0 {
        let why = format!(
            "Set OPENROUTER_API_KEY to read the {} that {} it.",
            choose_form(unread, "clause", "clauses"),
            choose_form(unread, "needs", "need")
        );
        steps.push(build_step("tenet check", why));
    }

    if undecided > 0 {
        let why = format!(
            "{} could not be decided. Raise the budget with --budget, or run the check again.",
            count(undecided, "clause")
        );
        steps.push(build_step("tenet check", why));
    }

    steps
}

/// `tenet scan` for the `unexamined` clauses with no current passed exam, `stale` of them changed
/// after it, and for the `untrusted` clauses whose check scan repairs.
fn build_scan_step(stale: usize, unexamined: usize, untrusted: usize) -> Option<Next> {
    let exam = (unexamined > 0).then(|| explain_exam(stale, unexamined));
    let repair = (untrusted > 0).then(|| {
        format!(
            "{} {} a check that cannot be trusted on the code as it is.",
            count(untrusted, "clause"),
            choose_form(untrusted, "has", "have")
        )
    });
    let why: Vec<String> = exam.into_iter().chain(repair).collect();

    (!why.is_empty()).then(|| build_step("tenet scan", why.join(" ")))
}

/// Why clauses need `tenet scan`: `stale` changed after their exam, of `unexamined` with no
/// current passed exam.
pub(crate) fn explain_exam(stale: usize, unexamined: usize) -> String {
    if stale == unexamined {
        format!(
            "{} changed after {} exam.",
            count(stale, "clause"),
            choose_form(stale, "its", "their")
        )
    } else {
        format!(
            "{} {} a passed exam.",
            count(unexamined, "clause"),
            choose_form(unexamined, "needs", "need")
        )
    }
}

/// A next command and why.
pub(crate) fn build_step(command: &str, why: String) -> Next {
    Next {
        command: command.to_owned(),
        why,
    }
}
