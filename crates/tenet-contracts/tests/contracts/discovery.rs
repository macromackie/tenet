//! Listing project files and loading every contract.

use std::{fs, os::unix::fs::symlink, path::Path};

use serde_json::Value;
use tenet_contracts::{Config, Exempt, Loaded, list_files};

use crate::{
    projects::{ROOT_RULES, read_project, write},
    requests::read_request,
};

/// A project with the request fixture's contract and a root contract.
/// The names of the loaded contracts, in order.
fn list_names(loaded: &Loaded) -> Vec<&str> {
    loaded
        .contracts
        .iter()
        .map(|contract| contract.name.as_str())
        .collect()
}

fn write_fixture_project(root: &Path, fixture: &Value) {
    let contract = fixture.pointer("/contracts/0").cloned().unwrap_or_default();
    let text = |pointer: &str| {
        contract
            .pointer(pointer)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    let directory = "packages/billing/.contracts/refunds";
    write(
        root,
        &format!("{directory}/CONTRACT.md"),
        &text("/document"),
    );
    write(
        root,
        &format!("{directory}/assets/notes.md"),
        &text("/notes"),
    );
    let receipt = contract.get("receipt").cloned().unwrap_or_default();
    write(
        root,
        &format!("{directory}/assets/receipt.json"),
        &serde_json::to_string_pretty(&receipt).unwrap_or_default(),
    );
    write(
        root,
        "packages/billing/src/refunds/refund.ts",
        "export {};\n",
    );
    write(root, ".contracts/root-rules/CONTRACT.md", ROOT_RULES);
    write(root, ".contracts/index.md", "# Contracts\n");
}

/// Covers `contract-format: a-contract-is-a-folder-named-contracts-name-that-holds-a`.
#[test]
fn a_loaded_project_has_the_shape_of_the_request_fixtures() {
    let fixture = read_request("check").unwrap();
    let root = tempfile::tempdir().unwrap();
    write_fixture_project(root.path(), &fixture);
    let loaded = read_project(root.path(), false, &Config::default()).unwrap();
    assert_eq!(loaded.problems, []);
    assert_eq!(
        list_names(&loaded),
        ["root-rules", "refunds"],
        "ordered by scope depth"
    );
    let refunds = serde_json::to_value(loaded.contracts.last().unwrap()).unwrap();
    assert_eq!(refunds, fixture.pointer("/contracts/0").cloned().unwrap());
    let root_rules = serde_json::to_value(loaded.contracts.first().unwrap()).unwrap();
    let keys = |value: &Value| {
        value
            .as_object()
            .map(|object| object.keys().cloned().collect::<Vec<_>>())
    };
    assert_eq!(keys(&root_rules), keys(&refunds));
    assert_eq!(root_rules.get("dir").unwrap(), ".contracts/root-rules");
    assert_eq!(root_rules.get("scope").unwrap(), "");
    assert_eq!(root_rules.get("receipt").unwrap(), &Value::Null);
    assert_eq!(root_rules.get("notes").unwrap(), &Value::Null);
    assert_eq!(
        root_rules.get("governed").unwrap(),
        &serde_json::json!(["packages/billing/src/refunds/refund.ts"])
    );
    let decoded: tenet_contracts::Contract = serde_json::from_value(root_rules).unwrap();
    assert_eq!(decoded, *loaded.contracts.first().unwrap());
}

/// Covers `contract-format: a-malformed-contract-is-reported-with-its-path-and-line-and-no`.
#[test]
fn a_malformed_contract_is_located_and_hides_no_other() {
    let root = tempfile::tempdir().unwrap();
    write(root.path(), ".contracts/root-rules/CONTRACT.md", ROOT_RULES);
    write(
        root.path(),
        "a/.contracts/broken/CONTRACT.md",
        "---\nname: broken\ndescription: B.\ngoverns: src/**\nextra: 1\n---\n# B\n",
    );
    write(
        root.path(),
        "b/.contracts/bad-receipt/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "bad-receipt"),
    );
    write(
        root.path(),
        "b/.contracts/bad-receipt/assets/receipt.json",
        "{\n  \"schema\": 1\n}\n",
    );
    write(
        root.path(),
        "c/.contracts/root-rules/CONTRACT.md",
        ROOT_RULES,
    );
    let loaded = read_project(root.path(), false, &Config::default()).unwrap();
    assert_eq!(list_names(&loaded), ["root-rules"]);
    let located: Vec<(&str, Option<usize>)> = loaded
        .problems
        .iter()
        .map(|problem| (problem.path.as_str(), problem.line))
        .collect();
    assert_eq!(
        located,
        [
            ("a/.contracts/broken/CONTRACT.md", Some(5)),
            ("b/.contracts/bad-receipt/assets/receipt.json", Some(2)),
            ("c/.contracts/root-rules/CONTRACT.md", Some(2)),
        ]
    );
    assert!(
        loaded
            .problems
            .iter()
            .all(|problem| !problem.message.is_empty())
    );
}

/// Contracts in places discovery never reads: ignored, in `.git`, in `.tenet` and in a nested
/// repository.
fn write_skipped(path: &Path) {
    write(path, ".gitignore", "dist/\n");
    write(
        path,
        "dist/.contracts/ignored/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "ignored"),
    );
    write(
        path,
        ".git/.contracts/in-git/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "in-git"),
    );
    write(
        path,
        ".tenet/.contracts/in-state/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "in-state"),
    );
    write(path, "vendor/lib/.git", "gitdir: elsewhere\n");
    write(
        path,
        "vendor/lib/.contracts/nested/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "nested"),
    );
}

/// Covers `contract-format: a-contract-is-a-folder-named-contracts-name-that-holds-a`.
#[test]
fn discovery_honors_ignore_rules_and_skips_git_state_nested_repos_and_symlinks() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    write_skipped(path);
    write(
        path,
        ".contracts/kept/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "kept"),
    );
    write(
        path,
        ".contracts/kept/assets/cases/x/t/.contracts/tree/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "tree"),
    );
    write(path, "src/a.ts", "a\n");
    let loaded = read_project(path, false, &Config::default()).unwrap();
    assert_eq!(list_names(&loaded), ["kept"]);
    assert_eq!(loaded.problems, []);
    let files = list_files(path, &path.join(".tenet")).unwrap();
    assert!(files.contains(&"src/a.ts".to_owned()));
    assert!(files.contains(&".gitignore".to_owned()));

    for skipped in ["dist/", ".git/", ".tenet/", "vendor/lib"] {
        assert!(
            !files.iter().any(|file| file.starts_with(skipped)),
            "{skipped:?}"
        );
    }
}

/// Covers `contract-format: a-contract-is-a-folder-named-contracts-name-that-holds-a`.
#[test]
fn a_symlinked_contract_document_is_skipped() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    write(
        path,
        ".contracts/kept/CONTRACT.md",
        &ROOT_RULES.replace("root-rules", "kept"),
    );
    symlink(
        path.join(".contracts/kept/CONTRACT.md"),
        path.join("link.md"),
    )
    .unwrap();
    fs::create_dir_all(path.join(".contracts/linked")).unwrap();
    symlink(
        path.join(".contracts/kept/CONTRACT.md"),
        path.join(".contracts/linked/CONTRACT.md"),
    )
    .unwrap();
    let loaded = read_project(path, false, &Config::default()).unwrap();
    assert_eq!(loaded.contracts.len(), 1);
    assert_eq!(loaded.problems, []);
}

/// Covers `contract-format: contract-md-starts-with-frontmatter-that-has-name-description`.
#[test]
fn governed_files_leave_out_contract_folders_and_exempt_paths() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    let all = ROOT_RULES.replace("  - \"**/*.ts\"", "  - \"**\"\n  - \"!**/*.md\"");
    write(path, ".contracts/root-rules/CONTRACT.md", &all);
    let named = ROOT_RULES
        .replace("root-rules", "contracts-too")
        .replace("  - \"**/*.ts\"", "  - \".contracts/**\"");
    write(path, ".contracts/contracts-too/CONTRACT.md", &named);
    write(path, "src/a.ts", "a\n");
    write(path, "legacy/b.ts", "b\n");
    write(path, "README.md", "r\n");
    let exempt = Config {
        exempt: vec![Exempt {
            path: "legacy/**".to_owned(),
            reason: "Generated.".to_owned(),
        }],
        ..Config::default()
    };
    let loaded = read_project(path, false, &exempt).unwrap();
    let governed = |name: &str| {
        loaded
            .contracts
            .iter()
            .find(|contract| contract.name == name)
            .map(|contract| contract.governed.clone())
            .unwrap_or_default()
    };
    assert_eq!(governed("root-rules"), ["src/a.ts"]);
    assert_eq!(
        governed("contracts-too"),
        [
            ".contracts/contracts-too/CONTRACT.md",
            ".contracts/root-rules/CONTRACT.md"
        ]
    );
}

/// Covers `contract-format: a-contract-is-a-folder-named-contracts-name-that-holds-a`.
#[test]
fn a_contract_document_under_an_exempt_path_is_not_a_contract_of_the_project() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path();
    write(path, ".contracts/root-rules/CONTRACT.md", ROOT_RULES);
    let sample = ROOT_RULES.replace("root-rules", "sample-rules");
    write(
        path,
        "fixtures/shop/.contracts/sample-rules/CONTRACT.md",
        &sample,
    );
    write(
        path,
        "fixtures/old/.contracts/001-old/CONTRACT.md",
        "# Old format\n",
    );
    write(path, "fixtures/shop/src/a.ts", "a\n");
    let exempt = Config {
        exempt: vec![Exempt {
            path: "fixtures/**".to_owned(),
            reason: "Sample projects for tests.".to_owned(),
        }],
        ..Config::default()
    };
    let loaded = read_project(path, false, &exempt).unwrap();
    assert_eq!(list_names(&loaded), ["root-rules"]);
    assert_eq!(loaded.problems, []);
    let unexempt = read_project(path, false, &Config::default()).unwrap();
    assert_eq!(list_names(&unexempt), ["root-rules", "sample-rules"]);
    assert_eq!(unexempt.problems.len(), 1);
}
