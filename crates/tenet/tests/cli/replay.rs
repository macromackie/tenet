//! The real binary and the real worker on a tiny project, with model turns replayed from a
//! recorded scan, so no test reaches a model.

use core::error::Error;
use std::{env, ffi::OsStr, fs, path::Path, process::Command};

use serde_json::Value;
use tempfile::TempDir;

use crate::{decode_text, find_single_document, run_tenet_env, settings};

/// The recorded scan of the project below, made with `TENET_RECORD` against a live model.
const RECORDING: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/clamp-scan");

/// The examiner model the recording was made with.
const EXAMINER: &str = "google/gemini-3.8-flash";

/// The one source file of the project the scan was recorded on.
const CLAMP: &str = "/**\n * Clamps `value` into the closed range [`low`, `high`].\n * The result \
                     is never below `low` and never above `high`.\n */\nexport function \
                     clamp(value, low, high) {\n  return Math.min(high, Math.max(low, \
                     value));\n}\n";

/// The project's package file.
const PACKAGE: &str =
    "{ \"name\": \"clamp\", \"version\": \"1.0.0\", \"type\": \"module\", \"private\": true }\n";

/// The project as it was recorded, committed on `main`, and a folder outside it for the home.
struct Project {
    outside: TempDir,
    root: TempDir,
}

impl Project {
    /// Write the project and commit it.
    fn new() -> Result<Self, Box<dyn Error>> {
        let project = Self {
            outside: tempfile::tempdir()?,
            root: tempfile::tempdir()?,
        };
        fs::create_dir_all(project.root.path().join("src"))?;
        fs::write(project.root.path().join("src/clamp.mjs"), CLAMP)?;
        fs::write(project.root.path().join("package.json"), PACKAGE)?;
        project.run_git(&["init", "-q", "-b", "main"])?;
        project.run_git(&["add", "-A"])?;
        project.run_git(&["commit", "-q", "-m", "start"])?;
        Ok(project)
    }

    /// The one JSON document of `tenet <arguments> --json`, replayed, and the exit code.
    fn run(&self, arguments: &[&str]) -> Result<(Value, Option<i32>), Box<dyn Error>> {
        let path = settings::read_path();
        let all: Vec<&str> = arguments.iter().copied().chain(["--json"]).collect();
        let vars: [(&str, &OsStr); 2] = [
            ("TENET_REPLAY", OsStr::new(RECORDING)),
            ("TENET_EXAMINER_MODEL", OsStr::new(EXAMINER)),
        ];
        let output = run_tenet_env(self.root.path(), &all, &path, self.outside.path(), &vars)?;
        let document = find_single_document(&output)?.ok_or_else(|| decode_text(&output.stderr))?;
        Ok((document, output.status.code()))
    }

    /// Run git in the project, with no configuration file.
    fn run_git(&self, arguments: &[&str]) -> Result<(), Box<dyn Error>> {
        let output = Command::new("git")
            .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
            .args(["-c", "commit.gpgsign=false"])
            .args(arguments)
            .current_dir(self.root.path())
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .output()?;

        if output.status.success() {
            Ok(())
        } else {
            Err(format!("git {arguments:?}: {:?}", decode_text(&output.stderr)).into())
        }
    }
}

/// A count from the report's summary.
fn read_summary(document: &Value, name: &str) -> Option<u64> {
    document
        .pointer(&format!("/summary/{name}"))
        .and_then(Value::as_u64)
}

/// The states of the report's clauses, in order.
fn read_states(document: &Value) -> Vec<String> {
    document
        .pointer("/contracts/0/clauses")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|clause| clause.get("state").and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

/// Whether `path` names a file in the project.
fn has_file(project: &Project, path: &str) -> bool {
    Path::new(&project.root.path().join(path)).is_file()
}

/// Covers `clause-state: a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no`.
///
/// Covers `clause-state: a-verdict-is-reused-only-while-the-clause-its-receipt-entry-its`.
///
/// Covers `report: the-exit-code-is-0-when-every-clause-holds-1-when-a-clause-is`.
#[test]
fn a_replayed_scan_drafts_and_examines_and_check_then_holds_from_the_cache() {
    let project = Project::new().unwrap();
    let (scanned, code) = project.run(&["scan"]).unwrap();
    // The keeper raised one question about NaN, so the scan ends with a question open.
    assert_eq!(code, Some(2_i32), "{scanned:?}");
    assert_eq!(read_states(&scanned), vec!["holds"; 6]);
    assert_eq!(read_summary(&scanned, "questions"), Some(1));
    assert!(has_file(
        &project,
        ".contracts/clamp-range/assets/receipt.json"
    ));
    assert!(has_file(&project, ".tenet/.gitignore"));
    let (checked, check_code) = project.run(&["check"]).unwrap();
    // The scan's question is still open, so the check lists it and exits 2.
    assert_eq!(check_code, Some(2_i32), "{checked:?}");
    assert_eq!(read_states(&checked), vec!["holds"; 6]);
    assert_eq!(read_summary(&checked, "cached"), Some(6));
    assert_eq!(read_summary(&checked, "questions"), Some(1));
}

/// Covers `clause-state: a-failing-check-makes-its-clause-violated-unless-its-keeper`.
#[test]
fn check_finds_a_planted_bug_violated_and_exits_1() {
    let project = Project::new().unwrap();
    let (_, scan_code) = project.run(&["scan"]).unwrap();
    assert_eq!(scan_code, Some(2_i32));
    let planted = CLAMP.replace(
        "Math.min(high, Math.max(low, value))",
        "Math.max(low, value)",
    );
    fs::write(project.root.path().join("src/clamp.mjs"), planted).unwrap();
    let (checked, code) = project.run(&["check"]).unwrap();
    assert_eq!(code, Some(1_i32), "{checked:?}");
    assert!(read_summary(&checked, "violated").is_some_and(|violated| violated >= 1));
    assert_eq!(read_summary(&checked, "cached"), Some(0));
}
