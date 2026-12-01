use std::{
    path::Path,
    process::{Command, Stdio},
};

/// The branches tried, in order, when the remote names no default branch.
const DEFAULT_BRANCHES: [&str; 4] = ["origin/main", "origin/master", "main", "master"];

/// What changed since the base: the base commit and the changed paths, relative to the root.
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) struct Changes {
    pub base: String,
    pub paths: Vec<String>,
}

/// What changed in the project at `root` since its base, or `None` when there is no git
/// repository or no base can be found.
///
/// The base is the merge base of `HEAD` and `pull_request`, the base of a `GitHub` pull request,
/// when it is given, else of the default branch. Changes are the diff from the base to the
/// working tree, plus untracked files that git does not ignore.
pub(crate) fn find_changes(root: &Path, pull_request: Option<&str>) -> Option<Changes> {
    let _head: String = verify(root, "HEAD")?;
    let candidates = if let Some(base) = pull_request {
        vec![format!("origin/{base}"), base.to_owned()]
    } else {
        let remote = run_git(
            root,
            &[
                "symbolic-ref",
                "--quiet",
                "--short",
                "refs/remotes/origin/HEAD",
            ],
        )
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .map(|text| text.trim().to_owned());
        remote
            .into_iter()
            .chain(DEFAULT_BRANCHES.iter().map(|branch| (*branch).to_owned()))
            .collect()
    };
    let target = candidates
        .iter()
        .find_map(|candidate| verify(root, candidate))?;
    let base = decode_text(run_git(root, &["merge-base", "HEAD", &target])?)?;
    let diff = run_git(
        root,
        &[
            "diff",
            "--name-only",
            "--no-renames",
            "-z",
            "--relative",
            &base,
            "--",
        ],
    )?;
    let untracked = run_git(root, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    let mut paths: Vec<String> = diff
        .split(|byte| *byte == 0)
        .chain(untracked.split(|byte| *byte == 0))
        .filter(|path| !path.is_empty())
        .filter_map(|path| String::from_utf8(path.to_vec()).ok())
        .collect();
    paths.sort();
    paths.dedup();
    Some(Changes { base, paths })
}

/// Run git in `root` and return its standard output, or `None` when it fails.
fn run_git(root: &Path, arguments: &[&str]) -> Option<Vec<u8>> {
    let output = Command::new("git")
        .args(arguments)
        .current_dir(root)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    output.status.success().then_some(output.stdout)
}

/// The trimmed text of git's output.
fn decode_text(bytes: Vec<u8>) -> Option<String> {
    let found = String::from_utf8(bytes).ok()?.trim().to_owned();
    (!found.is_empty()).then_some(found)
}

/// The commit `name` names, or `None`. A name that starts with `-` is refused, so it can never
/// be read as an option.
fn verify(root: &Path, name: &str) -> Option<String> {
    if name.starts_with('-') || name.is_empty() {
        return None;
    }

    let spec = format!("{name}^{{commit}}");
    decode_text(run_git(root, &["rev-parse", "--verify", "--quiet", &spec])?)
}
