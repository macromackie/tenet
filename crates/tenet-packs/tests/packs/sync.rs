//! Syncing the demo pack into temp projects: which packs are used, what lands where, and how a
//! synced contract names its pack.

use std::path::Path;

use tempfile::TempDir;
use tenet_contracts::{
    BudgetConfig,
    is_pack_followed,
    list_files,
    parse_document,
    read_config,
    read_receipt,
};
use tenet_packs::{Catalog, ConfigChange, PackFile, PackSync};

use crate::{
    demo::read_demo_files,
    project::{DOCS, FILES, Outcome, build_project, read, run, sync_demo_project, write},
};

/// A temp project with one demo file and, when `config` is given, that `tenet.toml`.
fn write_demo_project(config: Option<&str>) -> Outcome<TempDir> {
    let temp = TempDir::new()?;
    write(temp.path(), "src/a.demo", "one\n");

    if let Some(text) = config {
        write(temp.path(), "tenet.toml", text);
    }

    Ok(temp)
}

/// Sync the demo pack into the project at `root`.
fn sync_demo(root: &Path, is_private: bool) -> Outcome<PackSync> {
    run(
        &Catalog::new(read_demo_files())?,
        &build_project(root, is_private),
    )
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn with_no_tenet_toml_sync_writes_one_that_uses_every_pack_that_applies() {
    let (temp, _project, first) = sync_demo_project().unwrap();
    assert_eq!(first.config, ConfigChange::Created);
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let config = read_config(temp.path()).unwrap();
    assert_eq!(config.pack.unwrap().uses.unwrap(), ["demo@1"]);
    let empty = TempDir::new().unwrap();
    write(empty.path(), "src/a.ts", "export {};\n");
    let sync = run(
        &Catalog::new(read_demo_files()).unwrap(),
        &build_project(empty.path(), false),
    )
    .unwrap();
    assert_eq!(sync, PackSync::default());
    assert!(!empty.path().join("tenet.toml").exists());
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`: a
/// `tenet.toml` with no `[pack]` table has not chosen its packs yet.
#[test]
fn a_tenet_toml_without_a_pack_table_gets_one_at_its_end_and_keeps_every_other_byte() {
    let before = "# No packs chosen yet.\n[budget]\nusd = 1.0 # a comment\n";
    let temp = write_demo_project(Some(before)).unwrap();
    let sync = sync_demo(temp.path(), false).unwrap();
    assert_eq!(sync.config, ConfigChange::Updated);
    assert_eq!(sync.configured, ["demo@1"]);
    assert_eq!(sync.added, ["demo-files"]);
    assert_eq!(
        read(temp.path(), "tenet.toml"),
        format!("{before}\n[pack]\nuse = [\"demo@1\"]\n")
    );
    let config = read_config(temp.path()).unwrap();
    assert_eq!(config.pack.unwrap().uses.unwrap(), ["demo@1"]);
    assert_eq!(config.budget, Some(BudgetConfig { usd: 1.0_f64 }));
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn a_pack_table_is_added_after_a_last_line_with_no_newline() {
    let temp = write_demo_project(Some("[fixed]\nsuite = \"npm test\"")).unwrap();
    let sync = sync_demo(temp.path(), false).unwrap();
    assert_eq!(sync.configured, ["demo@1"]);
    assert_eq!(
        read(temp.path(), "tenet.toml"),
        "[fixed]\nsuite = \"npm test\"\n\n[pack]\nuse = [\"demo@1\"]\n"
    );
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn a_pack_table_decides_which_packs_are_used_and_is_not_rewritten() {
    let chosen = "[pack]\nuse = \"demo@1\"\n";
    let temp = write_demo_project(Some(chosen)).unwrap();
    let sync = sync_demo(temp.path(), false).unwrap();
    assert_eq!(sync.added, ["demo-files"]);
    assert!(sync.configured.is_empty());
    assert_eq!(read(temp.path(), "tenet.toml"), chosen);
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn use_with_an_empty_list_wants_no_pack() {
    let none = "[pack]\nuse = []\n";
    let temp = write_demo_project(Some(none)).unwrap();
    let sync = sync_demo(temp.path(), false).unwrap();
    assert_eq!(sync, PackSync::default());
    assert_eq!(read(temp.path(), "tenet.toml"), none);
    assert!(!temp.path().join(".contracts").exists());
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn only_contracts_whose_governs_match_a_file_land_in_the_root_contracts_folder() {
    let temp = TempDir::new().unwrap();
    write(temp.path(), "packages/deep/a.demo", "one\n");
    let sync = run(
        &Catalog::new(read_demo_files()).unwrap(),
        &build_project(temp.path(), false),
    )
    .unwrap();
    assert_eq!(sync.added, ["demo-files"]);
    assert!(temp.path().join(FILES).join("CONTRACT.md").is_file());
    assert!(!temp.path().join(DOCS).exists());
    assert!(!temp.path().join("packages/deep/.contracts").exists());
    assert_eq!(
        read(
            temp.path(),
            &format!("{FILES}/assets/checks/final-newline.check")
        ),
        "The check of the demo pack. The sync tests copy it and never run it.\n"
    );
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
///
/// With `--private`, nothing is written to the tree, and the detected packs are used for the run
/// when `tenet.toml` is missing or has no `[pack]` table.
#[test]
fn private_contracts_sync_into_the_state_directory_and_write_nothing_to_the_tree() {
    for config in [None, Some("[budget]\nusd = 1.0\n")] {
        let temp = write_demo_project(config).unwrap();
        let private = build_project(temp.path(), true);
        let sync = run(&Catalog::new(read_demo_files()).unwrap(), &private).unwrap();
        assert_eq!(sync.added, ["demo-files"], "{config:?}");
        assert!(sync.configured.is_empty(), "{config:?}");
        assert_eq!(read(temp.path(), "tenet.toml"), config.unwrap_or_default());
        assert_eq!(temp.path().join("tenet.toml").exists(), config.is_some());
        assert!(!temp.path().join(".contracts").exists(), "{config:?}");
        let directory = private.state.build_private_contract_path("", "demo-files");
        assert!(directory.join("CONTRACT.md").is_file(), "{config:?}");
    }
}

/// Covers `packs: packs-are-embedded-in-the-tenet-binary`.
#[test]
fn a_version_the_binary_does_not_carry_is_an_error_that_names_the_versions_it_has() {
    let temp = TempDir::new().unwrap();
    write(temp.path(), "tenet.toml", "[pack]\nuse = \"demo@2\"\n");
    let files = list_files(temp.path(), &temp.path().join(".tenet")).unwrap();
    let catalog = Catalog::new(read_demo_files()).unwrap();
    let problem = catalog
        .sync(&build_project(temp.path(), false), &files)
        .unwrap_err();
    assert!(problem.message.contains("demo@1"), "{problem:?}");
    write(temp.path(), "tenet.toml", "[pack]\nuse = \"cobol@1\"\n");
    let unknown = catalog
        .sync(&build_project(temp.path(), false), &files)
        .unwrap_err();
    assert!(unknown.message.contains("demo@1"), "{unknown:?}");
}

/// Covers `packs: a-synced-contract-carries-pack-name-version-in-its-frontmatter`.
#[test]
fn a_synced_contract_names_its_pack_and_its_receipt_records_the_shipped_document() {
    let (temp, _project, first) = sync_demo_project().unwrap();
    assert_eq!(first.added, ["demo-docs", "demo-files"]);
    let path = format!("{FILES}/CONTRACT.md");
    let text = read(temp.path(), &path);
    let document = parse_document(&path, &text).unwrap();
    assert_eq!(document.pack.as_deref(), Some("demo@1"));
    let receipt = read_receipt(temp.path(), FILES).unwrap().unwrap();
    let origin = receipt.pack.as_ref().unwrap();
    assert_eq!(
        (origin.name.as_str(), origin.version.as_str()),
        ("demo", "1")
    );
    assert!(is_pack_followed(&receipt, &text));
}

/// Covers `packs: sync-replaces-a-synced-contract-s-contract-md-checks-cases-and`.
#[test]
fn the_pack_lib_lands_in_each_synced_contract_with_checks_and_is_never_carried_twice() {
    let (temp, _project, _first) = sync_demo_project().unwrap();

    for directory in [FILES, DOCS] {
        let helper = format!("{directory}/assets/checks/lib/shared.check");
        assert_eq!(read(temp.path(), &helper), "shared helper\n", "{helper:?}");
    }

    let own = "demo/contracts/demo-docs/assets/checks/lib/shared.check";
    let mut files = read_demo_files();
    files.push(PackFile {
        bytes: b"own copy\n".to_vec(),
        path: own.to_owned(),
    });
    let problem = Catalog::new(files).unwrap_err();
    assert_eq!(problem.path, own);
}
