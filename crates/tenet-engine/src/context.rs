use std::path::{Component, Path, PathBuf};

use tenet_contracts::{
    CONFIG_FILE,
    Config,
    Contract,
    Exemptions,
    Loaded,
    Overrides,
    Problem,
    Project,
    Settings,
    StateDirectory,
    find_root,
    read_config,
    read_contracts,
    resolve_settings,
};
use tenet_report::{Command, Report};

use crate::{
    Environment,
    failure::{build_document_failure, render_problem_line},
};

/// A project whose settings could not be read, so every command reports the same failure.
#[derive(Debug)]
pub(crate) struct Broken {
    pub problem: Problem,
    pub root: PathBuf,
}

/// An opened project: where it is, its settings, and the contracts it had when it was opened.
#[derive(Debug)]
pub(crate) struct Context {
    pub bundle: &'static [u8],
    pub config: Config,
    pub environment: Environment,
    pub exempt: Exemptions,
    pub loaded: Loaded,
    pub project: Project,
    pub settings: Settings,
    pub start: PathBuf,
}

impl Broken {
    /// The failure report of any command.
    pub(crate) fn report(&self, command: Command) -> Report {
        let mut report = build_empty_report(command, &self.root);
        report.failure = Some(*build_document_failure(&self.problem));
        report
    }
}

impl Context {
    /// The contract named `name`, as it was when the project was opened.
    pub(crate) fn find_contract(&self, name: &str) -> Option<&Contract> {
        self.loaded
            .contracts
            .iter()
            .find(|contract| contract.name == name)
    }

    /// Tell whether a job may call a model: a key is set, or recorded answers replay.
    pub(crate) const fn has_model(&self) -> bool {
        self.environment.has_model_key || self.environment.replay.is_some()
    }

    /// Open the project around `start`.
    pub(crate) fn open(
        start: &Path,
        is_private: bool,
        budget_usd: Option<f64>,
        bundle: &'static [u8],
        environment: Environment,
    ) -> Result<Self, Box<Broken>> {
        let root = find_root(start);
        let broken = |problem: Problem| {
            Box::new(Broken {
                problem,
                root: root.clone(),
            })
        };
        let state = StateDirectory::resolve(&root, environment.state_directory.as_deref());
        let config = read_config(&root).map_err(broken)?;
        let overrides = Overrides {
            budget_usd,
            examiner: environment.examiner_model.clone(),
            keeper: environment.keeper_model.clone(),
            lead: environment.lead_model.clone(),
            is_private,
        };
        let settings = resolve_settings(&config, &overrides).map_err(broken)?;
        let exempt = Exemptions::new(&config)
            .map_err(|error| broken(Problem::new(CONFIG_FILE, error.to_string())))?;
        let project = Project {
            is_private,
            root: root.clone(),
            state,
        };
        let loaded = read_contracts(&project, &exempt).map_err(broken)?;
        Ok(Self {
            bundle,
            config,
            environment,
            exempt,
            loaded,
            project,
            settings,
            start: start.to_path_buf(),
        })
    }

    /// The project root.
    pub(crate) fn read_root(&self) -> &Path {
        &self.project.root
    }

    /// Load the contracts again, as they are on disk now.
    pub(crate) fn reload(&self) -> Result<Loaded, Problem> {
        read_contracts(&self.project, &self.exempt)
    }

    /// An empty report of `command` for this project, with a failure for the first contract
    /// that did not load and a notice for each other one.
    pub(crate) fn report(&self, command: Command) -> Report {
        let mut report = build_empty_report(command, self.read_root());
        report.project.contracts = self.loaded.contracts.len();
        report.project.packs = self
            .config
            .pack
            .as_ref()
            .and_then(|pack| pack.uses.clone())
            .unwrap_or_default();
        let mut problems = self.loaded.problems.iter();

        if let Some(first) = problems.next() {
            report.failure = Some(*build_document_failure(first));
        }

        report.notices.extend(problems.map(render_problem_line));
        report
    }

    /// The path of a command argument, relative to the root with `/` separators, or `.` for
    /// the root itself. An argument is relative to the folder the command started in. `None`
    /// means the path lies outside the project.
    pub(crate) fn resolve_relative(&self, argument: &str) -> Option<String> {
        let joined = normalize(&self.start.join(argument));
        let inside = joined.strip_prefix(normalize(self.read_root())).ok()?;
        let text = inside.to_str()?.replace('\\', "/");

        if text.is_empty() {
            Some(".".to_owned())
        } else {
            Some(text)
        }
    }

    /// The state directory as the wire shows a path: relative to the root when inside it.
    pub(crate) fn show_state(&self) -> String {
        show_path(self.read_root(), &self.project.state.path)
    }
}

/// A report of `command` with nothing in it yet.
fn build_empty_report(command: Command, root: &Path) -> Report {
    Report::new(
        command,
        tenet_report::Project {
            contracts: 0,
            name: root
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            packs: Vec::new(),
            root: root.display().to_string(),
        },
    )
}

/// `path` with `.` and `..` resolved by its text alone, since an argument may name a file that
/// no longer exists.
fn normalize(path: &Path) -> PathBuf {
    let mut clean = PathBuf::new();

    for component in path.components() {
        match component {
            Component::CurDir => {},
            Component::ParentDir => {
                let _popped = clean.pop();
            },
            Component::Normal(_) | Component::Prefix(_) | Component::RootDir => {
                clean.push(component);
            },
        }
    }

    clean
}

/// A path relative to the root when it is inside it, else the absolute path, with `/`
/// separators.
pub(crate) fn show_path(root: &Path, path: &Path) -> String {
    let relative = path.strip_prefix(root).unwrap_or(path);
    relative.to_string_lossy().replace('\\', "/")
}
