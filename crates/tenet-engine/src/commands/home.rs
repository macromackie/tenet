use alloc::collections::BTreeMap;

use tenet_contracts::{Clause, Contract, Kind, PieceKind, Reason, Source, State};
use tenet_report::{Command, Failure, Piece, Report};
use tenet_worker::MINIMUM_NODE;

use crate::{
    close::{list_open_questions, read_verdicts},
    context::Context,
    failure::from_problem,
    outcome::build_step,
    rates::compute_rates,
    standing::{Standing, list_standings},
    words::{choose_form, count},
};

/// The clause counts of one row of the map, and the kinds of its contracts.
#[derive(Debug, Default)]
struct Row {
    holds: usize,
    kinds: Vec<Option<Kind>>,
    unverified: usize,
    violated: usize,
}

/// `tenet` with no arguments: the map and what needs the person.
///
/// It starts no process, calls no model and changes no file. Each clause counts with its cached
/// verdict, or as unverified when its receipt entry is not current. A clause that was never
/// checked is not counted.
pub(crate) fn run_home(context: &Context) -> Report {
    let mut report = context.report(Command::Home);

    if let Err(failure) = fill(context, &mut report)
        && let Some(earlier) = report.failure.replace(*failure)
    {
        report.notices.push(earlier.message);
    }

    report.notices.extend(find_missing_tools(context));
    report
}

fn fill(context: &Context, report: &mut Report) -> Result<(), Box<Failure>> {
    let root = context.read_root();
    let loaded = &context.loaded;
    let verdicts = read_verdicts(context)?;
    let mut rows: BTreeMap<String, Row> = BTreeMap::new();
    let mut unexamined = 0_usize;
    let mut violated: Vec<&str> = Vec::new();

    for contract in &loaded.contracts {
        let row = rows.entry(find_row_path(contract)).or_default();
        row.kinds.push(contract.kind);

        for (clause, standing) in
            list_standings(root, contract, &context.settings.models).map_err(from_problem)?
        {
            if needs_exam(&clause, &standing) {
                unexamined = unexamined.saturating_add(1);
            }

            let state = match &standing {
                Standing::Unverified(_) => Some(State::Unverified),
                Standing::Ready { key } => {
                    verdicts
                        .find(key, &contract.name, &clause.id)
                        .map(|line| line.state)
                },
            };

            match state {
                Some(State::Holds) => row.holds = row.holds.saturating_add(1),
                Some(State::Violated) => {
                    row.violated = row.violated.saturating_add(1);
                    violated.push(&contract.name);
                },
                Some(State::Unverified) => row.unverified = row.unverified.saturating_add(1),
                None => {},
            }
        }
    }

    report.pieces = rows
        .into_iter()
        .map(|(path, row)| build_piece(path, &row))
        .collect();
    let (catch_rate, script_share) = compute_rates(root, loaded).map_err(from_problem)?;
    report.summary.catch_rate = catch_rate;
    report.summary.script_share = script_share;
    let questions = list_open_questions(root, &loaded.contracts)
        .map_err(from_problem)?
        .len();
    report.summary.questions = questions;
    violated.dedup();
    report.next = find_home_next(loaded.contracts.len(), &violated, unexamined, questions);
    Ok(())
}

/// Whether `tenet scan` would give the clause a passed exam. A pack clause with no exam waits for
/// its pack instead.
const fn needs_exam(clause: &Clause, standing: &Standing) -> bool {
    match standing {
        Standing::Unverified(Reason::NotExamined) => !matches!(clause.source, Source::Pack {}),
        Standing::Unverified(Reason::ExamFailed | Reason::ReceiptStale) => true,
        Standing::Unverified(_) | Standing::Ready { .. } => false,
    }
}

/// The next command of the home screen.
fn find_home_next(
    contracts: usize,
    violated: &[&str],
    stale: usize,
    questions: usize,
) -> Vec<tenet_report::Next> {
    if contracts == 0 {
        return vec![build_step(
            "tenet scan",
            "Nothing is under contract yet.".to_owned(),
        )];
    }

    let mut next = Vec::new();

    if let Some(first) = violated.first() {
        let command = if violated.len() == 1 {
            format!("tenet fix {first}")
        } else {
            "tenet fix".to_owned()
        };
        next.push(build_step(
            &command,
            format!(
                "{} {} violated.",
                count(violated.len(), "contract"),
                choose_form(violated.len(), "is", "are")
            ),
        ));
    }

    if stale > 0 {
        next.push(build_step(
            "tenet scan",
            format!(
                "{} {} a passed exam.",
                count(stale, "clause"),
                choose_form(stale, "needs", "need")
            ),
        ));
    }

    if questions > 0 {
        next.push(build_step(
            "tenet review",
            format!(
                "{} {} you.",
                count(questions, "question"),
                choose_form(questions, "needs", "need")
            ),
        ));
    }

    if next.is_empty() {
        next.push(build_step(
            "tenet check",
            "Check the code you changed.".to_owned(),
        ));
    }

    next
}

/// A notice for each tool a later command needs that is not on `PATH`: Node, and the sandbox
/// tool. Only the folders are looked at, so no process starts.
fn find_missing_tools(context: &Context) -> Vec<String> {
    let folders = context.environment.host.search_path(context.read_root());
    let has = |name: &str| folders.iter().any(|folder| folder.join(name).is_file());
    let mut notices = Vec::new();

    if !has("node") {
        notices.push(format!(
            "Node {MINIMUM_NODE} or later is not on PATH, and tenet scan needs it."
        ));
    }

    let sandbox = if cfg!(target_os = "macos") {
        has("sandbox-exec")
    } else {
        has("bwrap") || has("docker")
    };

    if !sandbox {
        notices.push(
            "No sandbox tool is on PATH, and checks need one. Install bubblewrap 0.7 or later, or \
             Docker."
                .to_owned(),
        );
    }

    notices
}

/// One row of the map.
fn build_piece(path: String, row: &Row) -> Piece {
    let mut kinds: Vec<Kind> = row.kinds.iter().flatten().copied().collect();
    kinds.sort();
    kinds.dedup();
    let kind = match kinds.as_slice() {
        [Kind::Boundary] => PieceKind::Boundary,
        [Kind::Function] => PieceKind::Function,
        [Kind::Machine] => PieceKind::Machine,
        [] | [Kind::Package] => PieceKind::Package,
        [_, _, ..] => PieceKind::Mixed,
    };
    Piece {
        holds: row.holds,
        kind,
        path,
        reason: None,
        split: Vec::new(),
        unverified: row.unverified,
        violated: row.violated,
    }
}

/// The row of a contract: its scope folder, or for the root scope the one top-level folder of
/// every file it governs, else the root.
fn find_row_path(contract: &Contract) -> String {
    if !contract.scope.is_empty() {
        return format!("{}/", contract.scope);
    }

    let tops: Vec<&str> = contract
        .governed
        .iter()
        .filter_map(|file| file.split_once('/').map(|(top, _)| top))
        .collect();

    match tops.first() {
        Some(top)
            if tops.len() == contract.governed.len() && tops.iter().all(|other| other == top) =>
        {
            format!("{top}/")
        },
        Some(_) | None => "./".to_owned(),
    }
}
