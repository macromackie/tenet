//! A double of the operations for tests: it returns reports a test built and records what the
//! command layer asked of it.

mod reports;

use alloc::{
    collections::{BTreeMap, VecDeque},
    rc::Rc,
};
use core::cell::RefCell;
use std::{io, path::PathBuf};

use tenet_engine::{Cancel, Sink, Update};
use tenet_report::{Action, Change, Command, NoSources, Report};
use tenet_worker::Progress;
use tokio::task;

pub(crate) use self::reports::{
    build_clause_report,
    build_failed_report,
    build_questions_report,
    report,
};
use crate::{
    operations::{Open, Opening, Operations},
    output::Keys,
};

/// The sink an operation of the double reports to.
type Live<'run> = &'run mut (dyn Sink + Send);

/// Keys typed in advance.
#[derive(Debug)]
pub(crate) struct Typed(pub VecDeque<char>);

impl Keys for Typed {
    fn read_key(&mut self) -> io::Result<Option<char>> {
        Ok(self.0.pop_front())
    }
}

/// What the double saw: each call in order, what it was opened with, and whether a running
/// operation was cancelled.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Log {
    pub calls: Vec<String>,
    pub is_cancelled: bool,
    pub opened: Option<Opened>,
}

/// The values the double was opened with.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Opened {
    pub budget: Option<f64>,
    pub has_model_key: bool,
    pub is_private: bool,
    pub person: Option<String>,
    pub start: PathBuf,
    pub today: String,
}

/// What the double does: the report of each operation by name, the progress lines it shows,
/// and whether it waits to be cancelled.
#[derive(Clone, Debug, Default)]
pub(crate) struct Script {
    pub progress: Vec<String>,
    pub reports: BTreeMap<&'static str, Report>,
    pub should_wait_for_cancel: bool,
}

/// Opens the double, sharing one log with the test.
#[derive(Clone, Debug, Default)]
pub(crate) struct DoubleOpen {
    pub log: Rc<RefCell<Log>>,
    pub script: Script,
}

/// The operations of the double.
#[derive(Debug)]
pub(crate) struct Double {
    log: Rc<RefCell<Log>>,
    script: Script,
}

impl Double {
    fn record(&self, call: String) {
        self.log.borrow_mut().calls.push(call);
    }

    /// Show the progress lines, wait to be cancelled when scripted, and give the report.
    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn replay_script(
        &self,
        name: &str,
        command: Command,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        for line in &self.script.progress {
            sink.update(Update::Progress(Progress {
                clause: None,
                contract: None,
                text: line.clone(),
            }));
        }

        if self.script.should_wait_for_cancel {
            while !cancel.is_cancelled() {
                task::yield_now().await;
            }

            self.log.borrow_mut().is_cancelled = true;
        }

        self.report(name, command)
    }

    /// The scripted report of `name`, or a report of `command` where every clause holds.
    fn report(&self, name: &str, command: Command) -> Report {
        self.script
            .reports
            .get(name)
            .cloned()
            .unwrap_or_else(|| report(command))
    }
}

impl Open for DoubleOpen {
    type Operations = Double;

    fn open(&self, opening: &Opening<'_>) -> Double {
        self.log.borrow_mut().opened = Some(Opened {
            budget: opening.budget,
            has_model_key: opening.environment.has_model_key,
            is_private: opening.is_private,
            person: opening.person.map(str::to_owned),
            start: opening.start.to_path_buf(),
            today: opening.today.to_owned(),
        });
        Double {
            log: Rc::clone(&self.log),
            script: self.script.clone(),
        }
    }
}

impl Operations for Double {
    type Sources = NoSources;

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn answer(
        &mut self,
        question: &str,
        key: &str,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("answer {question} {key}"));
        let mut answered = self
            .replay_script("answer", Command::Review, sink, cancel)
            .await;
        answered.changes.push(Change {
            action: Action::Updated,
            clause: None,
            path: "packages/api/.contracts/api/CONTRACT.md".to_owned(),
            what: format!("answered {question} with {key}"),
        });
        answered
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn check(
        &mut self,
        targets: &[String],
        include_all: bool,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("check {targets:?} all={include_all}"));
        self.replay_script("check", Command::Check, sink, cancel)
            .await
    }

    fn list_questions(&mut self) -> Report {
        self.record("questions".to_owned());
        self.report("questions", Command::Review)
    }

    fn read_sources(&self, _report: &Report) -> NoSources {
        NoSources
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn require(
        &mut self,
        sentence: &str,
        path: Option<&str>,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("require {sentence:?} {path:?}"));
        self.replay_script("require", Command::Require, sink, cancel)
            .await
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn run_ask(
        &mut self,
        contract: &str,
        question: Option<&str>,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("ask {contract} {question:?}"));
        self.replay_script("ask", Command::Ask, sink, cancel).await
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn run_fix(&mut self, target: Option<&str>, sink: Live<'_>, cancel: &Cancel) -> Report {
        self.record(format!("fix {target:?}"));
        self.replay_script("fix", Command::Fix, sink, cancel).await
    }

    fn run_home(&mut self) -> Report {
        self.record("home".to_owned());
        self.report("home", Command::Home)
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn run_improve(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("improve {paths:?} all={include_all}"));
        self.replay_script("improve", Command::Improve, sink, cancel)
            .await
    }

    #[expect(
        clippy::future_not_send,
        reason = "The double runs on the test's current-thread runtime."
    )]
    async fn scan(
        &mut self,
        paths: &[String],
        include_all: bool,
        sink: Live<'_>,
        cancel: &Cancel,
    ) -> Report {
        self.record(format!("scan {paths:?} all={include_all}"));
        self.replay_script("scan", Command::Scan, sink, cancel)
            .await
    }
}
