use std::path::Path;

use tenet_contracts::{Expected, Loaded, Problem, SettledBy, State, is_entry_current};

/// The catch rate and the script share, from receipts alone.
///
/// The catch rate is, across every current exam, the number of bug cases whose answers are all
/// `violated`, divided by the number of bug cases. A bug case is one that expects `violated`.
/// The script share is the number of clauses settled by script, by a current entry, divided by
/// the number of clauses. Either is `None` while nothing counts toward it.
pub(crate) fn compute_rates(
    root: &Path,
    loaded: &Loaded,
) -> Result<(Option<f64>, Option<f64>), Problem> {
    let mut bugs = 0_usize;
    let mut caught = 0_usize;
    let mut clauses = 0_usize;
    let mut scripted = 0_usize;

    for contract in &loaded.contracts {
        for clause in &contract.clauses {
            clauses = clauses.saturating_add(1);
            let entry = contract
                .receipt
                .as_ref()
                .and_then(|receipt| receipt.clauses.get(&clause.id));
            let Some(found) = entry else {
                continue;
            };

            if !is_entry_current(root, &contract.directory, clause, found)? {
                continue;
            }

            if found.settled_by == SettledBy::Script {
                scripted = scripted.saturating_add(1);
            }

            let results = found.exam.iter().flat_map(|exam| &exam.results);

            for result in results.filter(|result| result.expected == Expected::Violated) {
                bugs = bugs.saturating_add(1);
                let all =
                    !result.got.is_empty() && result.got.iter().all(|got| *got == State::Violated);
                caught = caught.saturating_add(usize::from(all));
            }
        }
    }

    Ok((share(caught, bugs), share(scripted, clauses)))
}

/// `part` divided by `whole`, or `None` when `whole` is 0.
#[expect(
    clippy::float_arithmetic,
    reason = "A share is a fraction of two counts."
)]
fn share(part: usize, whole: usize) -> Option<f64> {
    let float = |number: usize| f64::from(u32::try_from(number).unwrap_or(u32::MAX));
    (whole > 0).then(|| float(part) / float(whole))
}
