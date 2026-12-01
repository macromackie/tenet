use std::path::Path;

use tenet_report::{Change, Command, Report};

use crate::{
    Cancel,
    Environment,
    Sink,
    Sources,
    commands::{answer, check, list_questions, require, run_ask, run_fix, run_home, run_survey},
    context::{Broken, Context},
};

/// One opened project, and every command Tenet runs on it.
///
/// Each command returns one report. A command that runs a worker runs exactly one job, takes a
/// sink for progress and a handle that cancels it, and applies the job's events to disk as they
/// arrive. A project whose `tenet.toml` is malformed opens anyway, and every command then
/// returns the `failure-document` report.
#[derive(Debug)]
pub struct Engine {
    opened: Result<Context, Box<Broken>>,
}

impl Engine {
    /// `tenet review <question> <key>`: answer one open question. When the answer changed a
    /// clause and a model key is set, the clause's keeper sits the exam again.
    #[inline]
    pub async fn answer(
        &self,
        question: &str,
        key: &str,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => answer(context, question, key, sink, cancel).await,
            Err(broken) => broken.report(Command::Review),
        }
    }

    /// `tenet check [targets]`: decide the clauses of the contracts whose code changed, or with
    /// `include_all` of every contract. A target is a contract name or a path.
    #[inline]
    pub async fn check(
        &self,
        targets: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => check(context, targets, include_all, sink, cancel).await,
            Err(broken) => broken.report(Command::Check),
        }
    }

    /// `tenet review` with no answer: the open questions.
    #[inline]
    #[must_use]
    pub fn list_questions(&self) -> Report {
        match &self.opened {
            Ok(context) => list_questions(context),
            Err(broken) => broken.report(Command::Review),
        }
    }

    /// Open the project around the folder `start`: find the root, the state directory, the
    /// settings and the contracts. `is_private` keeps every Tenet file under the state directory,
    /// `budget_usd` is the `--budget` flag, and `bundle` is the worker the binary embeds. No
    /// process starts.
    #[inline]
    #[must_use]
    pub fn open(
        start: &Path,
        is_private: bool,
        budget_usd: Option<f64>,
        bundle: &'static [u8],
        environment: Environment,
    ) -> Self {
        Self {
            opened: Context::open(start, is_private, budget_usd, bundle, environment),
        }
    }

    /// The source lines `report`'s renderers draw snippets from, read from the project.
    #[inline]
    #[must_use]
    pub fn read_sources(&self, report: &Report) -> Sources {
        match &self.opened {
            Ok(context) => Sources::read(context.read_root(), report),
            Err(broken) => Sources::read(&broken.root, report),
        }
    }

    /// `tenet require "sentence" [path]`: add a stated clause, or start a new contract.
    #[inline]
    pub async fn require(
        &self,
        sentence: &str,
        path: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => require(context, sentence, path, sink, cancel).await,
            Err(broken) => broken.report(Command::Require),
        }
    }

    /// `tenet ask <contract> [question]`: talk to a keeper. It never changes a contract.
    #[inline]
    pub async fn run_ask(
        &self,
        contract: &str,
        question: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => run_ask(context, contract, question, sink, cancel).await,
            Err(broken) => broken.report(Command::Ask),
        }
    }

    /// `tenet fix [target]`: repair the violated clauses of a contract or a path, or of every
    /// contract.
    #[inline]
    pub async fn run_fix(
        &self,
        target: Option<&str>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => run_fix(context, target, sink, cancel).await,
            Err(broken) => broken.report(Command::Fix),
        }
    }

    /// `tenet`: the map and what needs the person. It starts no process, calls no model and
    /// changes no file.
    #[inline]
    #[must_use]
    pub fn run_home(&self) -> Report {
        match &self.opened {
            Ok(context) => run_home(context),
            Err(broken) => broken.report(Command::Home),
        }
    }

    /// `tenet improve [paths]`: run the whole loop on the weakest piece first, within the
    /// budget.
    #[inline]
    pub async fn run_improve(
        &self,
        paths: &[String],
        include_all: bool,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => {
                run_survey(
                    context,
                    Command::Improve,
                    (paths, include_all, Vec::new()),
                    sink,
                    cancel,
                )
                .await
            },
            Err(broken) => broken.report(Command::Improve),
        }
    }

    /// `tenet scan [paths]`: sort code into pieces, draft contracts, examine keepers and report
    /// violations. `synced` are the changes of the pack sync the binary ran before.
    #[inline]
    pub async fn scan(
        &self,
        paths: &[String],
        include_all: bool,
        synced: Vec<Change>,
        sink: &mut (dyn Sink + Send),
        cancel: &Cancel,
    ) -> Report {
        match &self.opened {
            Ok(context) => {
                run_survey(
                    context,
                    Command::Scan,
                    (paths, include_all, synced),
                    sink,
                    cancel,
                )
                .await
            },
            Err(broken) => broken.report(Command::Scan),
        }
    }
}
