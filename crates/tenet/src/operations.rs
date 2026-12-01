//! The seam between the commands and the engine: the operations a command needs.
//!
//! The commands are written against [`Operations`] alone, so a test can run them with a double
//! that returns reports it built. The engine's own [`Cancel`] and [`Sink`] cross the seam
//! unchanged.

use std::path::Path;

use tenet_engine::{Cancel, Sink};
use tenet_report::{Report, SourceLines};

use crate::environment::Environment;

/// What opening the operations needs.
///
/// `start` is the working directory. `person` is the git name of whoever runs Tenet, and
/// `today` the date as `YYYY-MM-DD`; together they sign an answer or a stated clause.
/// `is_attended` tells that a person sits at the terminal rather than an agent.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Opening<'run> {
    pub budget: Option<f64>,
    pub environment: &'run Environment,
    pub is_attended: bool,
    pub is_private: bool,
    pub person: Option<&'run str>,
    pub start: &'run Path,
    pub today: &'run str,
}

/// Everything a command asks of the engine.
///
/// Each operation returns the one report of the command. Those that may run a worker send progress
/// to `sink` and stop when `cancel` is cancelled, keeping what was finished.
pub(crate) trait Operations {
    type Sources: SourceLines;

    /// `tenet review <question> <key>`: apply the option `key` of one open question.
    async fn answer(
        &mut self,
        question: &str,
        key: &str,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet check`: decide the clauses of the contracts that `targets` select.
    async fn check(
        &mut self,
        targets: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet review`: the open questions.
    fn list_questions(&mut self) -> Report;

    /// The source lines the renderers draw `report`'s snippets from.
    fn read_sources(&self, report: &Report) -> Self::Sources;

    /// `tenet require`: add `sentence` as a stated clause of the right contract.
    async fn require(
        &mut self,
        sentence: &str,
        path: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet ask`: the keeper of `contract` answers `question`, or explains its contract.
    async fn run_ask(
        &mut self,
        contract: &str,
        question: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet fix`: repair the violated clauses of `target`, or of every contract.
    async fn run_fix(
        &mut self,
        target: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet`: the map and what needs the person.
    fn run_home(&mut self) -> Report;

    /// `tenet improve`: run the whole loop on the weakest piece first.
    async fn run_improve(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;

    /// `tenet scan`: sync the packs, then sort, draft, appoint and examine.
    async fn scan(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report;
}

/// Opens the operations for one run.
pub(crate) trait Open {
    type Operations: Operations;

    /// The operations for the project that `opening` describes. Opening never fails: a broken
    /// project gives a failure report from every operation.
    fn open(&self, opening: &Opening<'_>) -> Self::Operations;
}
