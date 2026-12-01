//! Which contracts `tenet check` considers, with real git repositories.

use tenet_report::{NoSources, Report, Terminal, exit_code, render_terminal};

use crate::support::{Fixture, Options, WORKER, build_quiet_listener, keep_going};

/// Three contracts with no receipts, so a check reports each one it considers and runs no
/// worker: `api` and `billing` govern their packages, and `docs` at the root governs `docs/`.
fn build_project() -> Fixture {
    let fixture = Fixture::new();
    fixture.write("api/src/client.ts", "export const client = 1;\n");
    fixture.write("billing/src/refund.ts", "export const refund = 1;\n");
    fixture.write("docs/guide.md", "# Guide\n");
    fixture.write(".gitignore", "*.log\n");
    fixture.write_contract(
        "api/.contracts/api",
        "src/**",
        &[("A client retries.", "Observed.")],
    );
    fixture.write_contract(
        "billing/.contracts/billing",
        "src/**",
        &[("A refund is capped.", "Observed.")],
    );
    fixture.write_contract(
        ".contracts/docs",
        "docs/**",
        &[("A guide has a title.", "Observed.")],
    );
    fixture.initialize_git();
    fixture.run_git(&["checkout", "-q", "-b", "feature"]);
    fixture
}

pub(crate) async fn list_considered(
    fixture: &Fixture,
    targets: &[&str],
    include_all: bool,
) -> Vec<String> {
    let report = check(fixture, targets, include_all).await;
    assert!(report.failure.is_none(), "{report:?}");
    assert!(fixture.request().is_none(), "a worker ran");
    report
        .contracts
        .into_iter()
        .map(|contract| contract.name)
        .collect()
}

async fn check(fixture: &Fixture, targets: &[&str], include_all: bool) -> Report {
    let owned: Vec<String> = targets.iter().map(|target| (*target).to_owned()).collect();
    fixture
        .build_engine(Options::default())
        .check(
            &owned,
            include_all,
            &mut build_quiet_listener(),
            &keep_going(),
        )
        .await
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// A contract is considered when a changed path matches its `governs`, uncommitted edits count,
/// and an unchanged contract is left out.
#[tokio::test]
async fn only_contracts_whose_governed_files_changed_are_considered() {
    let fixture = build_project();
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        Vec::<String>::new(),
        "nothing changed"
    );
    fixture.write("api/src/client.ts", "export const client = 2;\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["api"],
        "an uncommitted edit"
    );
    fixture.run_git(&["commit", "-q", "-am", "edit"]);
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["api"],
        "a commit since the base"
    );
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// Untracked files count unless git ignores them, and a change in a contract's own folder
/// counts.
#[tokio::test]
async fn untracked_files_and_own_folders_count_and_ignored_files_do_not() {
    let fixture = build_project();
    fixture.write("docs/debug.log", "ignored\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        Vec::<String>::new(),
        "an ignored file"
    );
    fixture.write("billing/src/new.ts", "export const added = 1;\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["billing"],
        "an untracked file"
    );
    fixture.write(".contracts/docs/assets/notes.md", "## Learned\n\nA note.\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["docs", "billing"],
        "its own folder"
    );
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// The base is the merge base with the default branch, so a commit on `main` after the branch
/// point is not a change of this branch.
#[tokio::test]
async fn the_base_is_the_merge_base_with_the_default_branch() {
    let fixture = build_project();
    fixture.run_git(&["checkout", "-q", "main"]);
    fixture.write("billing/src/refund.ts", "export const refund = 3;\n");
    fixture.run_git(&["commit", "-q", "-am", "on main"]);
    fixture.run_git(&["checkout", "-q", "feature"]);
    fixture.write("api/src/client.ts", "export const client = 2;\n");
    assert_eq!(
        list_considered(&fixture, &[], false).await,
        ["api"],
        "main moved on"
    );
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// In a pull request run the base is the pull request's base, not the default branch.
#[tokio::test]
async fn a_pull_request_base_replaces_the_default_branch() {
    let fixture = build_project();
    fixture.run_git(&["checkout", "-q", "-b", "release", "main"]);
    fixture.write("billing/src/refund.ts", "export const refund = 3;\n");
    fixture.run_git(&["commit", "-q", "-am", "release"]);
    fixture.run_git(&["checkout", "-q", "-b", "topic"]);
    fixture.write("api/src/client.ts", "export const client = 2;\n");
    let mut environment = fixture.build_environment(Options::default());
    environment.base_ref = Some("release".to_owned());
    let engine = tenet_engine::Engine::open(fixture.find_root(), false, None, WORKER, environment);
    let report = engine
        .check(&[], false, &mut build_quiet_listener(), &keep_going())
        .await;
    let names: Vec<&str> = report
        .contracts
        .iter()
        .map(|contract| contract.name.as_str())
        .collect();
    assert_eq!(names, ["api"], "against main, billing would count too");
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// A path argument narrows the changed set, and a contract name selects that contract.
#[tokio::test]
async fn a_path_narrows_and_a_name_selects() {
    let fixture = build_project();
    fixture.write("api/src/client.ts", "export const client = 2;\n");
    fixture.write("billing/src/refund.ts", "export const refund = 2;\n");
    assert_eq!(
        list_considered(&fixture, &["billing"], false).await,
        ["billing"],
        "a path"
    );
    assert_eq!(
        list_considered(&fixture, &["docs"], false).await,
        ["docs"],
        "a name"
    );
    let report = check(&fixture, &["nowhere"], false).await;
    assert_eq!(
        report.failure.map(|failure| failure.code),
        Some("target".to_owned()),
        "an unknown target"
    );
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// With `--all`, or with no git repository, every contract is considered, in order of scope
/// depth, then scope, then name, and clauses keep document order.
#[expect(
    clippy::indexing_slicing,
    reason = "Tests read requests and events as `serde_json::Value`, whose index returns null."
)]
#[tokio::test]
async fn all_or_no_git_considers_every_contract_in_scope_order() {
    let fixture = build_project();
    let every = ["docs", "api", "billing"];
    assert_eq!(list_considered(&fixture, &[], true).await, every, "--all");
    let plain = Fixture::new();
    plain.write("api/src/client.ts", "export const client = 1;\n");
    plain.write("docs/guide.md", "# Guide\n");
    plain.write_contract(
        "api/.contracts/api",
        "src/**",
        &[("B second.", "Observed."), ("A first.", "Observed.")],
    );
    plain.write_contract(
        ".contracts/docs",
        "docs/**",
        &[("A guide has a title.", "Observed.")],
    );
    let report = check(&plain, &[], false).await;
    let names: Vec<&str> = report
        .contracts
        .iter()
        .map(|contract| contract.name.as_str())
        .collect();
    assert_eq!(names, ["docs", "api"], "no git");
    let api = &report.contracts[1];
    let sentences: Vec<&str> = api
        .clauses
        .iter()
        .map(|found| found.sentence.as_str())
        .collect();
    assert_eq!(sentences, ["B second.", "A first."], "document order");
}

/// Covers `clause-state: tenet-check-considers-only-contracts-whose-governed-files-or-own`.
///
/// On the default branch with a clean tree, a check covers no contract and says so: no file
/// changed, and `tenet check --all` covers the whole repository. A changed file that no
/// contract governs says that instead. The exit code stays 0.
#[tokio::test]
async fn a_check_that_covers_no_contract_says_why_and_names_check_all() {
    let fixture = build_project();
    fixture.run_git(&["checkout", "-q", "main"]);
    let clean = check(&fixture, &[], false).await;
    assert!(clean.contracts.is_empty(), "{clean:?}");
    assert!(
        clean
            .notices
            .iter()
            .any(|notice| is_uncovered_notice(notice)),
        "{:?}",
        clean.notices
    );
    let next: Vec<(&str, &str)> = clean
        .next
        .iter()
        .map(|step| (step.command.as_str(), step.why.as_str()))
        .collect();
    assert_eq!(
        next,
        [("tenet check --all", "--all covers the whole repository.")]
    );
    let terminal = Terminal {
        is_color_allowed: false,
        is_terminal: false,
        is_utf8: true,
        width: 100,
    };
    let text = render_terminal(&clean, &terminal, &NoSources);
    assert!(
        text.contains("No file changed since the base commit"),
        "{text:?}"
    );
    assert!(text.contains("Next: tenet check --all"), "{text:?}");
    assert_eq!(exit_code(&clean), 0, "{clean:?}");
    fixture.write("notes.txt", "a file no contract governs\n");
    let ungoverned = check(&fixture, &[], false).await;
    assert_eq!(
        ungoverned.notices,
        ["No changed file is governed by a contract, so this check covered no contract."]
    );
    assert_eq!(exit_code(&ungoverned), 0, "{ungoverned:?}");
}

/// Tells whether `notice` says that nothing changed, so a check covered no contract.
fn is_uncovered_notice(notice: &str) -> bool {
    notice.starts_with("No file changed since the base commit")
        && notice.ends_with("so this check covered no contract.")
}
