use alloc::collections::BTreeSet;
use std::path::Path;

use tenet_contracts::{
    Contract,
    Problem,
    QUESTIONS_FILE,
    Question,
    QuestionKind,
    Role,
    State,
    read_questions,
    write_questions,
};
use tenet_report::{Action, Change, ContractReport, QuestionReport};

use crate::words::count;

/// Every open question of `contracts`, in their order.
pub(crate) fn list_open_questions<'contract>(
    root: &Path,
    contracts: impl IntoIterator<Item = &'contract Contract>,
) -> Result<Vec<QuestionReport>, Problem> {
    let mut open = Vec::new();

    for contract in contracts {
        if let Some(found) = read_questions(root, &contract.directory)? {
            open.extend(found.questions.into_iter().map(|question| {
                QuestionReport {
                    contract: contract.name.clone(),
                    question,
                }
            }));
        }
    }

    Ok(open)
}

/// Close the open questions of `contracts` whose only subject was a failure of their clause,
/// now that the clause holds again, and return the files that changed.
///
/// Those are a `behavior_change` and a `failing_derived` question, and a `disagreement` the
/// examiner raised over a violation it did not confirm. A `disagreement` the lead or a keeper
/// raised is about what a clause says, so it stays, as does every other kind. A question this
/// run raised, listed in `raised_questions` as `(contract, id)`, stays too: it was asked with the
/// clause's verdict in view. An answered question has already left the file, so nothing here
/// touches it.
pub(crate) fn close_settled_questions(
    root: &Path,
    contracts: &[ContractReport],
    raised_questions: &BTreeSet<(String, String)>,
) -> Result<Vec<Change>, Problem> {
    let mut closed = Vec::new();

    for contract in contracts {
        let holding_clauses: BTreeSet<&str> = contract
            .clauses
            .iter()
            .filter(|clause| clause.state == State::Holds)
            .map(|clause| clause.id.as_str())
            .collect();

        if holding_clauses.is_empty() {
            continue;
        }

        let Some(mut stored) = read_questions(root, &contract.directory)? else {
            continue;
        };
        let before = stored.questions.len();
        stored.questions.retain(|question| {
            let at = (contract.name.clone(), question.id.clone());
            raised_questions.contains(&at) || !is_settled_by(question, &holding_clauses)
        });
        let number = before.saturating_sub(stored.questions.len());

        if number == 0 {
            continue;
        }

        write_questions(root, &contract.directory, &stored)?;
        closed.push(Change {
            action: if stored.questions.is_empty() {
                Action::Removed
            } else {
                Action::Updated
            },
            clause: None,
            path: format!("{}/assets/{QUESTIONS_FILE}", contract.directory),
            what: format!(
                "closed {} whose clause holds again",
                count(number, "question")
            ),
        });
    }

    Ok(closed)
}

/// Whether `question` asked only about a failure of one of `holding_clauses`.
fn is_settled_by(question: &Question, holding_clauses: &BTreeSet<&str>) -> bool {
    let about_failure = match question.kind {
        QuestionKind::BehaviorChange | QuestionKind::FailingDerived => true,
        QuestionKind::Disagreement => question.asked_by == Role::Examiner,
        QuestionKind::NewClause
        | QuestionKind::PackUpdate
        | QuestionKind::Split
        | QuestionKind::UnclearBug => false,
    };
    about_failure
        && question
            .clause
            .as_deref()
            .is_some_and(|clause| holding_clauses.contains(clause))
}
