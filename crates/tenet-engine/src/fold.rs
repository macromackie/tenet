mod edits;
mod patch;
mod records;

use alloc::collections::{BTreeMap, BTreeSet};

use tenet_contracts::{Answer, CONTRACTS_DIRECTORY, Loaded};
use tenet_report::{Action, Change, ClauseEdit, Command, Failure, Funnel, Patch, Report};
use tenet_worker::{ClauseDecided, Done, ErrorCode, Event, Piece};

use crate::{
    Sink,
    Update,
    context::Context,
    failure::{build_failure, build_job_failure},
};

/// The notice of a cancelled command.
const CANCELLED: &str = "The command was cancelled. Tenet kept what finished before it stopped.";

/// The path segments that a created contract's scope folder never holds.
const REFUSED_SCOPE_SEGMENTS: [&str; 3] = [".", "..", CONTRACTS_DIRECTORY];

/// One clause verdict from a job. A verdict is cached only when no receipt entry of its clause
/// arrived after it.
#[derive(Clone, Debug)]
pub(crate) struct Decision {
    pub event: ClauseDecided,
    pub is_cacheable: bool,
}

/// What the events of one job did, applied to disk as they arrived.
#[derive(Debug)]
pub(crate) struct Fold<'context> {
    pub answer: Option<Answer>,
    pub changes: Vec<Change>,
    pub command: Command,
    pub context: &'context Context,
    pub costs: Vec<f64>,
    pub decisions: BTreeMap<(String, String), Decision>,
    pub directories: BTreeMap<String, String>,
    pub done: Option<Done>,
    pub failures: Vec<Failure>,
    pub funnel: Option<Funnel>,
    pub is_broken: bool,
    pub is_cancelled: bool,
    pub known_files: BTreeSet<String>,
    pub patch: Option<Patch>,
    pub pieces: Vec<Piece>,
    pub raised_questions: BTreeSet<(String, String)>,
    pub touched_contracts: BTreeSet<String>,
}

impl<'context> Fold<'context> {
    /// Apply one event as it arrives.
    pub(crate) fn apply(&mut self, event: Event, sink: &mut (dyn Sink + Send)) {
        match event {
            Event::Answer(answer) => self.answer = Some(answer),
            Event::Clause(decided) => self.decide(decided),
            Event::Contract(edit) => self.edit_contract(edit),
            Event::Cost(cost) => {
                self.costs.push(cost.usd);
                sink.update(Update::Cost(cost));
            },
            Event::Done(done) => self.finish(done),
            Event::Funnel(funnel) => self.count_funnel(&funnel),
            Event::Patch(patch) => self.apply_patch(patch),
            Event::Piece(piece) => self.pieces.push(piece),
            Event::Progress(progress) => sink.update(Update::Progress(progress)),
            Event::Question(asked) => self.record_question(asked),
            Event::Receipt(update) => self.record_receipt(update),
            Event::Wrote(wrote) => self.record_write(&wrote.path),
        }
    }

    /// Take the funnel of an `improve` job. A funnel from another job, or a second one, means
    /// the worker broke the protocol, and the job stops.
    fn count_funnel(&mut self, funnel: &tenet_worker::Funnel) {
        if self.command != Command::Improve || self.funnel.is_some() {
            self.is_broken = true;
            self.fail(*build_failure(
                "worker_broken",
                "The Tenet worker broke the job protocol: it sent a `funnel` event that only one \
                 `improve` job may send, once."
                    .to_owned(),
                "Run the command again. If it fails again, report this message as a bug in Tenet.",
            ));

            return;
        }

        self.funnel = Some(Funnel {
            budget_usd: Some(self.context.settings.budget_usd),
            bugs_confirmed: funnel.bugs_confirmed,
            candidates: funnel.candidates,
            clauses_passed: funnel.clauses_passed,
            fixes_kept: funnel.fixes_kept,
            pieces_visited: funnel.pieces_visited,
        });
    }

    fn decide(&mut self, event: ClauseDecided) {
        let _added: bool = self.touched_contracts.insert(event.contract.clone());
        let at = (event.contract.clone(), event.clause.clone());
        drop(self.decisions.insert(
            at,
            Decision {
                event,
                is_cacheable: true,
            },
        ));
    }

    /// Record a failure. The first one becomes the report's failure.
    pub(crate) fn fail(&mut self, failure: Failure) {
        self.failures.push(failure);
    }

    fn finish(&mut self, done: Done) {
        if let Some(error) = &done.error {
            if error.code == ErrorCode::Cancelled {
                self.is_cancelled = true;
            } else {
                self.fail(*build_job_failure(error));
            }
        }

        self.done = Some(done);
    }

    /// Whether the job spent the run's budget, so it stopped before it finished.
    pub(crate) fn is_budget_spent(&self) -> bool {
        self.sum_cost_usd() >= self.context.settings.budget_usd
    }

    /// A fold for a job of `command` on the contracts of `loaded`.
    pub(crate) fn new(context: &'context Context, loaded: &Loaded, command: Command) -> Self {
        Self {
            answer: None,
            changes: Vec::new(),
            command,
            context,
            costs: Vec::new(),
            decisions: BTreeMap::new(),
            directories: loaded
                .contracts
                .iter()
                .map(|contract| (contract.name.clone(), contract.directory.clone()))
                .collect(),
            done: None,
            failures: Vec::new(),
            funnel: None,
            is_broken: false,
            is_cancelled: false,
            known_files: loaded.files.iter().cloned().collect(),
            patch: None,
            pieces: Vec::new(),
            raised_questions: BTreeSet::new(),
            touched_contracts: BTreeSet::new(),
        }
    }

    /// Record that Tenet wrote `path`. A second write of one path keeps its first action and
    /// takes the newer description.
    pub(crate) fn record(
        &mut self,
        path: &str,
        action: Action,
        what: String,
        clause: Option<ClauseEdit>,
    ) {
        if let Some(existing) = self.changes.iter_mut().find(|change| change.path == path) {
            existing.what = what;

            if clause.is_some() {
                existing.clause = clause;
            }

            return;
        }

        self.changes.push(Change {
            action,
            clause,
            path: path.to_owned(),
            what,
        });
    }

    /// Put what the job did into `report`: its changes, answer and patch, the first failure, and
    /// a notice when it was cancelled.
    pub(crate) fn report_into(self, report: &mut Report) {
        report.summary.cost_usd = self.sum_cost_usd();
        report.changes.extend(self.changes);
        report.answer = self.answer;
        report.patch = self.patch;
        report.funnel = self.funnel;
        let mut failures = self.failures.into_iter();

        if let Some(first) = failures.next()
            && let Some(earlier) = report.failure.replace(first)
        {
            report.notices.push(earlier.message);
        }

        report
            .notices
            .extend(failures.map(|failure| failure.message));

        if self.is_cancelled {
            report.notices.push(CANCELLED.to_owned());
        }
    }

    /// What the job cost: the worker's total, or the sum of its calls when it never finished.
    ///
    /// The sum of no floats is negative zero. A cost is never negative, so the absolute value
    /// changes only that case, to zero.
    pub(crate) fn sum_cost_usd(&self) -> f64 {
        self.done.as_ref().map_or_else(
            || self.costs.iter().sum::<f64>().abs(),
            |done| done.cost_usd,
        )
    }
}
