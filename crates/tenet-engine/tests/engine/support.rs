//! Temp projects, real git repositories and the fake worker the tests run.

use alloc::collections::BTreeMap;
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde_json::{Value, json};
use tempfile::TempDir;
use tenet_contracts::{hash_cases, hash_text};
use tenet_engine::{Cancel, Engine, Environment, Update};
use tenet_worker::{Asker, Host};

use crate::settings;

/// The fake worker, staged as the bundle.
pub(crate) const WORKER: &[u8] = include_bytes!("../workers/replay.mjs");

/// The keeper model the tests' settings resolve to.
pub(crate) const KEEPER: &str = "deepseek/deepseek-v4.1-flash-1017";

/// A temp project, and a folder outside it for the user cache and the fake worker's files.
pub(crate) struct Fixture {
    pub outside: TempDir,
    pub project: TempDir,
}

/// How a test opens the engine.
#[derive(Clone, Copy, Default)]
pub(crate) struct Options {
    pub has_empty_path: bool,
    pub has_model_key: bool,
    pub is_private: bool,
}

#[expect(
    clippy::unwrap_used,
    reason = "Test helpers stop the test loudly at the first thing that goes wrong."
)]
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
impl Fixture {
    /// An engine for this project, opened in its root.
    pub(crate) fn build_engine(&self, options: Options) -> Engine {
        self.build_engine_in(self.find_root(), options)
    }

    /// An engine opened in the folder `start`.
    pub(crate) fn build_engine_in(&self, start: &Path, options: Options) -> Engine {
        Engine::open(
            start,
            options.is_private,
            None,
            WORKER,
            self.build_environment(options),
        )
    }

    /// What the binary would read from the environment.
    pub(crate) fn build_environment(&self, options: Options) -> Environment {
        let mut vars: Vec<(OsString, OsString)> = vec![
            ("HOME".into(), self.outside.path().join("home").into()),
            (
                "XDG_CACHE_HOME".into(),
                self.outside.path().join("cache").into(),
            ),
            ("TENET_REPLAY".into(), self.outside.path().into()),
        ];

        if !options.has_empty_path {
            vars.push(("PATH".into(), settings::read_path().unwrap()));
        }

        if options.has_model_key {
            vars.push(("OPENROUTER_API_KEY".into(), "test-key".into()));
        }

        Environment {
            asker: Asker::Agent,
            base_ref: None,
            examiner_model: None,
            git_name: "@macromackie".to_owned(),
            host: Host::from_vars(vars),
            keeper_model: None,
            lead_model: None,
            has_model_key: options.has_model_key,
            replay: None,
            state_directory: None,
            today: "2026-11-30".to_owned(),
        }
    }

    /// The project root.
    pub(crate) fn find_root(&self) -> &Path {
        self.project.path()
    }

    /// Make the project a git repository with one commit of everything on `main`.
    pub(crate) fn initialize_git(&self) {
        self.run_git(&["init", "-q", "-b", "main"]);
        self.run_git(&["add", "-A"]);
        self.run_git(&["commit", "-q", "-m", "start"]);
    }

    /// A project with no files yet.
    pub(crate) fn new() -> Self {
        Self {
            outside: tempfile::tempdir().unwrap(),
            project: tempfile::tempdir().unwrap(),
        }
    }

    /// Read a project file.
    pub(crate) fn read(&self, path: &str) -> String {
        fs::read_to_string(self.find_root().join(path)).unwrap()
    }

    /// Forget the last request, so a test can tell whether another worker ran.
    pub(crate) fn remove_request(&self) {
        drop(fs::remove_file(self.outside.path().join("request.json")));
    }

    /// The request the fake worker read, or `None` when no worker ran.
    pub(crate) fn request(&self) -> Option<Value> {
        let text = fs::read_to_string(self.outside.path().join("request.json")).ok()?;
        Some(serde_json::from_str(&text).unwrap())
    }

    /// Run git in the project.
    pub(crate) fn run_git(&self, arguments: &[&str]) {
        let status = Command::new("git")
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
            .args([
                "-c",
                "commit.gpgsign=false",
                "-c",
                "init.defaultBranch=main",
            ])
            .args(arguments)
            .current_dir(self.find_root())
            .output()
            .unwrap();
        assert!(status.status.success(), "git {arguments:?}: {status:?}");
    }

    /// Every file under the project and its bytes, for telling whether anything changed.
    pub(crate) fn take_snapshot(&self) -> BTreeMap<PathBuf, Vec<u8>> {
        let mut files = BTreeMap::new();
        let mut folders = vec![self.find_root().to_path_buf()];

        while let Some(folder) = folders.pop() {
            let paths = fs::read_dir(&folder)
                .unwrap()
                .map(|entry| entry.unwrap().path());
            let (inner, plain): (Vec<PathBuf>, Vec<PathBuf>) =
                paths.partition(|path| path.is_dir());
            folders.extend(inner);
            files.extend(plain.into_iter().map(|path| {
                let bytes = fs::read(&path).unwrap();
                (path, bytes)
            }));
        }

        files
    }

    /// Whether the last worker received the model key.
    pub(crate) fn was_key_given_to_worker(&self) -> bool {
        let text = fs::read_to_string(self.outside.path().join("model.json")).unwrap();
        serde_json::from_str::<Value>(&text).unwrap()["key"] == json!(true)
    }

    /// Write a project file, creating its folders.
    pub(crate) fn write(&self, path: &str, text: &str) {
        let disk = self.find_root().join(path);
        fs::create_dir_all(disk.parent().unwrap()).unwrap();
        fs::write(disk, text).unwrap();
    }

    /// Write a contract at `directory` with `governs` and clauses given as (sentence, source line).
    pub(crate) fn write_contract(&self, directory: &str, governs: &str, clauses: &[(&str, &str)]) {
        let name = directory.rsplit('/').next().unwrap();
        let head = format!(
            "---\nname: {name}\ndescription: What must stay true of {name}.\ngoverns: \
             {governs}\n---\n\n# {name}\n"
        );
        let body: Vec<String> = clauses
            .iter()
            .map(|(sentence, source)| format!("\n## {sentence}\n\n{source}\n"))
            .collect();
        self.write(
            &format!("{directory}/CONTRACT.md"),
            &[head, body.concat()].concat(),
        );
    }

    /// Set the events the fake worker writes, one JSON value per line.
    pub(crate) fn write_events(&self, events: &[Value]) {
        let lines: Vec<String> = events.iter().map(Value::to_string).collect();
        fs::write(self.outside.path().join("events.jsonl"), lines.join("\n")).unwrap();
    }

    /// Write a receipt for the contract at `directory` whose entries are current, each with a
    /// passed exam, settled as given by (sentence, `settled_by`).
    pub(crate) fn write_receipt(&self, directory: &str, clauses: &[(&str, &str)]) {
        let mut entries = BTreeMap::new();

        for (sentence, settled) in clauses {
            let id = tenet_contracts::derive_clause_id(sentence);
            let cases = format!("{{\"clause\": \"{id}\"}}\n");
            self.write(&format!("{directory}/assets/cases/{id}.json"), &cases);
            let cases_hash = hash_cases(self.find_root(), directory, &id).unwrap();
            let entry = json!({
                "checks": [],
                "exam": {
                    "cases": cases_hash,
                    "examiner": "openai/gpt-6.2-sol",
                    "keeper": KEEPER,
                    "passed": *settled != "none",
                    "results": [
                        {"by": "script", "case": "bug", "expected": "violated", "got": ["violated"]}
                    ],
                },
                "sentence": hash_text(sentence),
                "settled_by": settled,
            });
            drop(entries.insert(id, entry));
        }

        let name = directory.rsplit('/').next().unwrap();
        let receipt = json!({"clauses": entries, "contract": name, "schema": "tenet.receipt/1"});
        self.write(
            &format!("{directory}/assets/receipt.json"),
            &receipt.to_string(),
        );
    }
}

/// A clause event.
pub(crate) fn build_clause_event(contract: &str, sentence: &str, state: &str, by: &str) -> Value {
    json!({
        "event": "clause", "contract": contract,
        "clause": tenet_contracts::derive_clause_id(sentence),
        "state": state, "by": by, "findings": [], "cost_usd": 0.0,
    })
}

/// A successful `done` event.
pub(crate) fn build_done_event() -> Value {
    json!({"event": "done", "ok": true, "cost_usd": 0.25, "requests": 1})
}

/// A sink that drops every update.
pub(crate) fn build_quiet_listener() -> impl FnMut(Update) + Send {
    |_update: Update| {}
}

/// A handle that is never cancelled.
pub(crate) fn keep_going() -> Cancel {
    Cancel::new()
}
