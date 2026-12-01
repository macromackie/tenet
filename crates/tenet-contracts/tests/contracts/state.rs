//! The project root, the state directory, and the private contracts kept in it.

use std::{fs, path::Path};

use tenet_contracts::{Config, StateDirectory, find_root, list_files};

use crate::projects::{ROOT_RULES, build_project, read_project, write};

/// Covers `contract-format: local-state-lives-in-the-state-directory-and-is-safe-to-delete`.
#[test]
fn private_contracts_load_from_the_state_directory_only_in_private_mode() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    write(path, "packages/billing/src/a.ts", "a\n");
    let state = StateDirectory::resolve(path, None);
    let directory = state.build_private_contract_path("packages/billing", "private-rules");
    assert_eq!(
        directory,
        path.join(".tenet/private/packages/billing/.contracts/private-rules")
    );
    write(
        &directory,
        "CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "private-rules"),
    );
    write(&directory, "assets/notes.md", "## Scope\n\nOnly billing.\n");
    assert!(
        read_project(path, false, &Config::default())
            .unwrap()
            .contracts
            .is_empty()
    );
    let loaded = read_project(path, true, &Config::default()).unwrap();
    assert_eq!(loaded.problems, []);
    let contract = loaded.contracts.first().unwrap();
    assert_eq!(
        contract.directory,
        ".tenet/private/packages/billing/.contracts/private-rules"
    );
    assert_eq!(contract.scope, "packages/billing");
    assert_eq!(contract.governed, ["packages/billing/src/a.ts"]);
    assert_eq!(
        contract.notes.as_deref(),
        Some("## Scope\n\nOnly billing.\n")
    );
    assert!(loaded.files.iter().all(|file| !file.starts_with(".tenet")));
}

/// Covers `contract-format: local-state-lives-in-the-state-directory-and-is-safe-to-delete`.
#[test]
fn the_state_directory_layout_and_its_override() {
    let root = Path::new("/work/app");
    let state = StateDirectory::resolve(root, None);
    assert_eq!(state.path, root.join(".tenet"));
    assert_eq!(
        state.build_verdicts_path(),
        root.join(".tenet/verdicts.jsonl")
    );
    assert_eq!(
        state.build_keeper_path("refunds"),
        root.join(".tenet/keepers/refunds")
    );
    assert_eq!(state.run("r1"), root.join(".tenet/runs/r1"));
    assert_eq!(
        state.build_private_contract_path("", "x"),
        root.join(".tenet/private/.contracts/x")
    );
    assert_eq!(
        StateDirectory::resolve(root, Some(Path::new("/tmp/state"))).path,
        Path::new("/tmp/state")
    );
    assert_eq!(
        StateDirectory::resolve(root, Some(Path::new("cache"))).path,
        root.join("cache")
    );
}

/// Covers `commands: the-only-flags-are-all-json-budget-and-private-beside-help-and`.
#[test]
fn the_root_is_the_nearest_tenet_toml_else_the_git_top_level_else_the_start() {
    let top = tempfile::tempdir().unwrap();
    let path = top.path();
    let deep = path.join("repo/packages/app/src");
    fs::create_dir_all(&deep).unwrap();
    assert_eq!(find_root(&deep), deep);
    fs::create_dir_all(path.join("repo/.git")).unwrap();
    assert_eq!(find_root(&deep), path.join("repo"));
    write(path, "repo/packages/app/tenet.toml", "");
    assert_eq!(find_root(&deep), path.join("repo/packages/app"));
}

/// Covers `commands: private-keeps-every-tenet-file-under-the-state-directory-and`.
#[test]
fn a_new_contract_goes_to_the_tree_or_with_private_to_the_state_directory() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    write(path, "packages/billing/src/a.ts", "a\n");
    let tree = build_project(path, false);
    assert_eq!(
        tree.build_contract_directory("", "rules"),
        ".contracts/rules"
    );
    assert_eq!(
        tree.build_contract_directory("packages/billing", "refunds"),
        "packages/billing/.contracts/refunds"
    );
    let private = build_project(path, true);
    let directory = private.build_contract_directory("packages/billing", "refunds");
    assert_eq!(
        directory,
        ".tenet/private/packages/billing/.contracts/refunds"
    );
    let create = tenet_contracts::ContractChange::Create(tenet_contracts::CreateContract {
        clauses: Vec::new(),
        description: "Refunds.".to_owned(),
        directory: directory.clone(),
        governs: vec!["src/**".to_owned()],
        intro: None,
        kind: None,
        name: "refunds".to_owned(),
        title: "Refunds".to_owned(),
    });
    drop(tenet_contracts::write_change(path, &directory, &create).unwrap());
    let files = list_files(path, &path.join(".tenet")).unwrap();
    assert_eq!(
        files,
        ["packages/billing/src/a.ts"],
        "no Tenet file is written to the tree"
    );
    let loaded = read_project(path, true, &Config::default()).unwrap();
    assert_eq!(
        loaded.contracts.first().unwrap().governed,
        ["packages/billing/src/a.ts"]
    );
    drop(tenet_contracts::write_change(path, &directory, &create).unwrap_err());
}
