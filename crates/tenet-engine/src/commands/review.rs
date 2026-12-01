use alloc::collections::BTreeSet;
use std::path::Path;

use tenet_contracts::{
    Answerer,
    CONTRACT_FILE,
    Contract,
    Loaded,
    NOTES_FILE,
    QUESTIONS_FILE,
    answer_question,
    read_questions,
};
use tenet_report::{Action, Change, Command, Failure, Report};
use tenet_worker::{ClauseSelection, ExaminePayload, Payload};
use tokio::time::Instant;

use crate::{
    Cancel,
    Sink,
    close::{Job, finish, list_open_questions, run_reported},
    context::Context,
    failure::{build_failure, from_problem},
    outcome::build_step,
};

/// `tenet review` with an answer: apply option `key` of the open question `id`.
///
/// The store applies the answer. When the answer changed a clause and a model can be called, run an
/// `examine` job so its keeper sits the exam again.
pub(crate) async fn answer(
    context: &Context,
    id: &str,
    key: &str,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) -> Report {
    let started = Instant::now();
    let mut report = context.report(Command::Review);
    let outcome = apply_answer(context, id, key, sink, cancel, &mut report).await;
    finish(&mut report, started, outcome);
    report
}

async fn apply_answer(
    context: &Context,
    id: &str,
    key: &str,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    let root = context.read_root();
    let owner = find_owner(root, &context.loaded, id)?;
    let directory = owner.directory.clone();
    let had_notes = root
        .join(format!("{directory}/assets/{NOTES_FILE}"))
        .exists();
    let person = Answerer {
        by: context.environment.git_name.clone(),
        on: context.environment.today.clone(),
    };
    let answered = answer_question(root, &directory, id, key, &person).map_err(from_problem)?;
    report.changes.extend(answer_changes(
        root,
        &directory,
        answered.document.is_some(),
        had_notes,
    )?);
    let after = context.reload().map_err(from_problem)?;
    let fresh = after
        .contracts
        .iter()
        .find(|contract| contract.directory == directory);
    let changed = fresh
        .zip(answered.clause)
        .filter(|(contract, clause)| contract.clauses.iter().any(|found| found.id == *clause));

    if let Some((contract, clause)) = changed {
        review_changed_clause(context, contract, clause, sink, cancel, report).await?;
    }

    let answered_after = context.reload().map_err(from_problem)?;
    let open = list_open_questions(root, &answered_after.contracts).map_err(from_problem)?;
    report.summary.questions = open.len();
    report.questions = open;
    Ok(())
}

/// Have the keeper sit the exam on the clause an answer changed, or point to `tenet scan` when no
/// model is set.
async fn review_changed_clause(
    context: &Context,
    contract: &Contract,
    clause: String,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
    report: &mut Report,
) -> Result<(), Box<Failure>> {
    if context.has_model() {
        let job = Job {
            command: Command::Review,
            contracts: vec![contract.clone()],
            covered_names: BTreeSet::new(),
            names: BTreeSet::from([contract.name.clone()]),
            payload: Payload::Examine(ExaminePayload {
                clauses: ClauseSelection::from([(contract.name.clone(), vec![clause])]),
                should_sharpen: false,
            }),
        };
        run_reported(context, job, sink, cancel, report).await?;
    } else {
        let why =
            "Set OPENROUTER_API_KEY so the keeper sits the exam on the changed clause.".to_owned();
        report.next.push(build_step("tenet scan", why));
    }

    Ok(())
}

/// The files an answer wrote: the contract when the answer changed it, the notes, and the
/// questions file.
fn answer_changes(
    root: &Path,
    directory: &str,
    was_rewritten: bool,
    has_notes_before: bool,
) -> Result<Vec<Change>, Box<Failure>> {
    let mut changes = Vec::new();

    if was_rewritten {
        changes.push(change(
            Action::Updated,
            format!("{directory}/{CONTRACT_FILE}"),
            "answered a question",
        ));
    }

    let notes_action = if has_notes_before {
        Action::Updated
    } else {
        Action::Created
    };
    let notes = format!("{directory}/assets/{NOTES_FILE}");
    changes.push(change(notes_action, notes, "recorded the answer"));
    let left = read_questions(root, directory).map_err(from_problem)?;
    let questions_action = if left.is_some() {
        Action::Updated
    } else {
        Action::Removed
    };
    changes.push(change(
        questions_action,
        format!("{directory}/assets/{QUESTIONS_FILE}"),
        "removed the answered question",
    ));
    Ok(changes)
}

fn change(action: Action, path: String, what: &str) -> Change {
    Change {
        action,
        clause: None,
        path,
        what: what.to_owned(),
    }
}

/// The contract that holds the open question `id`.
fn find_owner<'loaded>(
    root: &Path,
    loaded: &'loaded Loaded,
    id: &str,
) -> Result<&'loaded Contract, Box<Failure>> {
    for contract in &loaded.contracts {
        let questions = read_questions(root, &contract.directory).map_err(from_problem)?;

        if questions.is_some_and(|found| found.questions.iter().any(|open| open.id == id)) {
            return Ok(contract);
        }
    }

    Err(build_failure(
        "unknown_question",
        format!("No open question has the id {id:?}."),
        "Run `tenet review` to list the open questions.",
    ))
}

/// `tenet review` without an answer: list the open questions.
pub(crate) fn list_questions(context: &Context) -> Report {
    let mut report = context.report(Command::Review);

    match list_open_questions(context.read_root(), &context.loaded.contracts) {
        Ok(open) => report.questions = open,
        Err(problem) => report.failure = Some(*from_problem(problem)),
    }

    report.summary.questions = report.questions.len();
    let first = report.questions.first().and_then(|open| {
        open.question
            .options
            .first()
            .map(|option| format!("tenet review {} {}", open.question.id, option.key))
    });

    if let Some(command) = first {
        report.next.push(build_step(
            &command,
            "Answer one without a prompt.".to_owned(),
        ));
    }

    report
}
