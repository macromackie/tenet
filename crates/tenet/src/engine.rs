//! The real operations: the adapter from the command layer to `tenet-engine` and `tenet-packs`.
//!
//! This is the only file that knows the engine and the packs.

#[cfg(test)]
mod tests;

use std::path::PathBuf;

use tenet_contracts::{CONFIG_FILE, CONTRACT_FILE, Project, StateDirectory, find_root, list_files};
use tenet_engine::{Cancel, Engine, Environment, Sink, Sources};
use tenet_packs::{ConfigChange, PackSync, sync_packs};
use tenet_report::{Action, Change, Report};
use tenet_worker::Asker;

use crate::{
    failure::{build_document_failure, build_failure, build_failure_report},
    model::Verb,
    operations::{Open, Opening, Operations},
};

/// The worker bundle the binary embeds and hands to the engine.
#[expect(
    clippy::large_include_file,
    reason = "the binary carries its whole worker, so Tenet is one file with no install step"
)]
pub(crate) const WORKER_BUNDLE: &[u8] = include_bytes!("../../../worker/worker.bundle");

/// Opens the engine for one run.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct EngineOpen;

/// The engine of one run, and what it was opened with, so `scan` can open it again after the
/// pack sync changed the project.
#[derive(Debug)]
pub(crate) struct Opened {
    budget: Option<f64>,
    engine: Engine,
    environment: Environment,
    is_private: bool,
    is_signed: bool,
    start: PathBuf,
}

impl Opened {
    /// The failure of a command that signs what it writes when git has no name.
    fn refuse_unsigned(&self, verb: Verb) -> Report {
        let message =
            "Tenet signs what you state or answer with your git name, and git has none.".to_owned();
        let help = "Set it with git config user.name, then run the command again.";
        build_failure_report(
            verb,
            &find_root(&self.start),
            build_failure("no_git_name", message, help),
        )
    }

    /// The engine opened on the project as it is on disk now.
    fn reopen(&self) -> Engine {
        let environment = self.environment.clone();
        Engine::open(
            &self.start,
            self.is_private,
            self.budget,
            WORKER_BUNDLE,
            environment,
        )
    }
}

impl Open for EngineOpen {
    type Operations = Opened;

    fn open(&self, opening: &Opening<'_>) -> Opened {
        let read = opening.environment;
        let environment = Environment {
            asker: if opening.is_attended {
                Asker::Person
            } else {
                Asker::Agent
            },
            base_ref: read.github.base_ref.clone(),
            examiner_model: read.models.examiner.clone(),
            git_name: opening.person.unwrap_or_default().to_owned(),
            host: read.host.clone(),
            keeper_model: read.models.keeper.clone(),
            lead_model: read.models.lead.clone(),
            has_model_key: read.has_model_key,
            replay: read.replay.clone(),
            state_directory: read.state_directory.clone(),
            today: opening.today.to_owned(),
        };
        Opened {
            budget: opening.budget,
            engine: Engine::open(
                opening.start,
                opening.is_private,
                opening.budget,
                WORKER_BUNDLE,
                environment.clone(),
            ),
            environment,
            is_private: opening.is_private,
            is_signed: opening.person.is_some(),
            start: opening.start.to_path_buf(),
        }
    }
}

impl Operations for Opened {
    type Sources = Sources;

    async fn answer(
        &mut self,
        question: &str,
        key: &str,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        if !self.is_signed {
            return self.refuse_unsigned(Verb::Review);
        }

        self.engine.answer(question, key, sink, cancel).await
    }

    async fn check(
        &mut self,
        targets: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        self.engine.check(targets, include_all, sink, cancel).await
    }

    fn list_questions(&mut self) -> Report {
        self.engine.list_questions()
    }

    fn read_sources(&self, report: &Report) -> Sources {
        self.engine.read_sources(report)
    }

    async fn require(
        &mut self,
        sentence: &str,
        path: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        if !self.is_signed {
            return self.refuse_unsigned(Verb::Require);
        }

        self.engine.require(sentence, path, sink, cancel).await
    }

    async fn run_ask(
        &mut self,
        contract: &str,
        question: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        self.engine.run_ask(contract, question, sink, cancel).await
    }

    async fn run_fix(
        &mut self,
        target: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        self.engine.run_fix(target, sink, cancel).await
    }

    fn run_home(&mut self) -> Report {
        self.engine.run_home()
    }

    async fn run_improve(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        self.engine
            .run_improve(paths, include_all, sink, cancel)
            .await
    }

    async fn scan(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        let root = find_root(&self.start);
        let project = Project {
            is_private: self.is_private,
            root: root.clone(),
            state: StateDirectory::resolve(&root, self.environment.state_directory.as_deref()),
        };
        let synced =
            list_files(&root, &project.state.path).and_then(|files| sync_packs(&project, &files));
        let changes = match synced {
            Ok(sync) => sync_changes(&project, &sync),
            Err(problem) => {
                return build_failure_report(Verb::Scan, &root, build_document_failure(problem));
            },
        };
        self.engine = self.reopen();
        self.engine
            .scan(paths, include_all, changes, sink, cancel)
            .await
    }
}

/// The files one pack sync wrote, as report changes.
fn sync_changes(project: &Project, sync: &PackSync) -> Vec<Change> {
    let contract = |name: &str| {
        format!(
            "{}/{CONTRACT_FILE}",
            project.build_contract_directory("", name)
        )
    };
    let change = |action, path: String, what: String| {
        Change {
            action,
            clause: None,
            path,
            what,
        }
    };
    let mut changes: Vec<Change> = Vec::new();
    let config_action = match sync.config {
        ConfigChange::Updated => Some(Action::Updated),
        ConfigChange::Created => Some(Action::Created),
        ConfigChange::Unchanged => None,
    };

    if let Some(action) = config_action {
        let what = format!("uses the packs {}", sync.configured.join(", "));
        changes.push(change(action, CONFIG_FILE.to_owned(), what));
    }

    changes.extend(sync.added.iter().map(|name| {
        change(
            Action::Created,
            contract(name),
            "added from its pack".to_owned(),
        )
    }));
    changes.extend(sync.updated.iter().map(|name| {
        change(
            Action::Updated,
            contract(name),
            "updated from its pack".to_owned(),
        )
    }));
    changes.extend(sync.removed.iter().map(|removed| {
        let what = match &removed.notes {
            Some(notes) => format!("no longer applies; its notes stay at {notes}"),
            None => "no longer applies".to_owned(),
        };
        change(Action::Removed, contract(&removed.name), what)
    }));
    changes
}
