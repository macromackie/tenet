use std::path::Path;

use tenet_contracts::{
    Clause,
    Contract,
    Models,
    Problem,
    Reason,
    SettledBy,
    hash_files,
    is_entry_current,
};

use crate::verdicts::build_verdict_key;

/// Where a clause stands before any job: unverified for a reason, or ready to be decided, with
/// the key its verdict is cached under.
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum Standing {
    Ready { key: String },
    Unverified(Reason),
}

/// The standing of every clause of `contract`, in document order.
///
/// A clause whose receipt entry is missing or has no exam is `not_examined`, one whose entry is
/// not current is `receipt_stale`, and one whose keeper failed the exam is `exam_failed`. Such
/// a clause is never sent to a worker.
pub(crate) fn list_standings(
    root: &Path,
    contract: &Contract,
    models: &Models,
) -> Result<Vec<(Clause, Standing)>, Problem> {
    let governed = hash_files(root, &contract.governed)?;
    contract
        .clauses
        .iter()
        .map(|clause| {
            let standing = read_standing(root, contract, clause, &governed, models)?;
            Ok((clause.clone(), standing))
        })
        .collect()
}

fn read_standing(
    root: &Path,
    contract: &Contract,
    clause: &Clause,
    governed: &str,
    models: &Models,
) -> Result<Standing, Problem> {
    let entry = contract
        .receipt
        .as_ref()
        .and_then(|receipt| receipt.clauses.get(&clause.id));
    let Some(found) = entry else {
        return Ok(Standing::Unverified(Reason::NotExamined));
    };

    if !is_entry_current(root, &contract.directory, clause, found)? {
        return Ok(Standing::Unverified(Reason::ReceiptStale));
    }

    let Some(exam) = &found.exam else {
        return Ok(Standing::Unverified(Reason::NotExamined));
    };

    if !exam.has_passed || found.settled_by == SettledBy::None {
        return Ok(Standing::Unverified(Reason::ExamFailed));
    }

    let reading = (found.settled_by == SettledBy::Reading).then_some(models);
    Ok(Standing::Ready {
        key: build_verdict_key(clause, found, governed, reading),
    })
}
