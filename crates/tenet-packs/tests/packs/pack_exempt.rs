//! Sync with `[[pack.exempt]]`: a pack contract applies only when it governs a file that no
//! exemption takes out, and `scan` writes `use` into a `[pack]` table that holds only entries.

use tempfile::TempDir;
use tenet_contracts::{Project, read_config};
use tenet_packs::{Catalog, ConfigChange, PackSync};

use crate::{
    demo::read_demo_files,
    project::{DOCS, FILES, Outcome, build_project, read, run, sync_demo_project, write},
};

/// The entry that exempts the docs folder from every pack contract.
const DOCS_EXEMPT: &str = "[[pack.exempt]]\npath = \"docs/**\"\nreason = \"Copied docs.\"\n";

/// Sync the demo pack into a new project that holds `files`, each with one line, and `config`
/// as its `tenet.toml`.
fn sync_new_project(files: &[&str], config: &str) -> Outcome<(TempDir, PackSync)> {
    let temp = TempDir::new()?;

    for file in files {
        write(temp.path(), file, "one\n");
    }

    write(temp.path(), "tenet.toml", config);
    let project = build_project(temp.path(), false);
    let sync = run(&Catalog::new(read_demo_files())?, &project)?;
    Ok((temp, sync))
}

/// Sync the demo pack into a new demo project, then again with `config` as its `tenet.toml`.
fn sync_demo_project_again(config: &str) -> Outcome<(TempDir, Project, PackSync)> {
    let (temp, project, first) = sync_demo_project()?;

    if first.added != ["demo-docs", "demo-files"] {
        return Err(format!("the first sync added {:?}", first.added).into());
    }

    write(temp.path(), "tenet.toml", config);
    let sync = run(&Catalog::new(read_demo_files())?, &project)?;
    Ok((temp, project, sync))
}

/// The names of the contracts that `sync` removed.
fn list_removed(sync: &PackSync) -> Vec<&str> {
    sync.removed.iter().map(|gone| gone.name.as_str()).collect()
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`: a pack contract
/// that governs only pack-exempt files is not added.
#[test]
fn a_pack_contract_that_governs_only_pack_exempt_files_is_not_added() {
    let config = format!("[pack]\nuse = \"demo@1\"\n\n{DOCS_EXEMPT}");
    let (temp, sync) = sync_new_project(&["src/a.demo", "docs/guide.md"], &config).unwrap();
    assert_eq!(sync.added, ["demo-files"]);
    assert!(temp.path().join(FILES).join("CONTRACT.md").is_file());
    assert!(!temp.path().join(DOCS).exists());
    assert_eq!(read(temp.path(), "tenet.toml"), config);
}

/// Covers `packs: a-pack-contract-that-no-longer-applies-or-that-the-pack-dropped`: once its
/// files are pack-exempt, an unedited pack contract is removed and an edited one is kept.
#[test]
fn a_pack_contract_whose_files_became_pack_exempt_is_removed_unless_edited() {
    let config = format!("[pack]\nuse = \"demo@1\"\n\n{DOCS_EXEMPT}");
    let (temp, _project, sync) = sync_demo_project_again(&config).unwrap();
    assert_eq!(list_removed(&sync), ["demo-docs"]);
    assert!(!temp.path().join(DOCS).exists());
    let catalog = Catalog::new(read_demo_files()).unwrap();
    let (edited_temp, edited_project, _first) = sync_demo_project().unwrap();
    let path = format!("{DOCS}/CONTRACT.md");
    let edited = format!(
        "{}\n## A project rule.\n\nObserved.\n",
        read(edited_temp.path(), &path)
    );
    write(edited_temp.path(), &path, &edited);
    write(edited_temp.path(), "tenet.toml", &config);
    let kept = run(&catalog, &edited_project).unwrap();
    assert_eq!(kept.kept, ["demo-docs"]);
    assert!(kept.removed.is_empty(), "{kept:?}");
    assert_eq!(read(edited_temp.path(), &path), edited);
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`: entries without
/// `use` leave the packs not chosen yet, and sync writes `use` into the table that is there.
#[test]
fn pack_exempt_entries_without_use_get_use_and_keep_every_other_byte() {
    let implicit = format!("# Packs not chosen yet.\n[budget]\nusd = 1.0\n\n{DOCS_EXEMPT}");
    let explicit = format!("[pack] # chosen later\n\n{DOCS_EXEMPT}[budget]\nusd = 1.0\n");
    let expected = [
        format!("{implicit}\n[pack]\nuse = [\"demo@1\"]\n"),
        format!("[pack] # chosen later\nuse = [\"demo@1\"]\n\n{DOCS_EXEMPT}[budget]\nusd = 1.0\n"),
    ];

    for (before, after) in [implicit, explicit].iter().zip(expected) {
        let (temp, sync) = sync_new_project(&["src/a.demo", "docs/guide.md"], before).unwrap();
        assert_eq!(sync.config, ConfigChange::Updated, "{before:?}");
        assert_eq!(
            (sync.configured, sync.added),
            (vec!["demo@1".to_owned()], vec!["demo-files".to_owned()])
        );
        assert_eq!(read(temp.path(), "tenet.toml"), after);
        let pack = read_config(temp.path()).unwrap().pack.unwrap();
        assert_eq!(pack.exempt.len(), 1, "{before:?}");
    }
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`: a pack whose
/// detected files are all pack-exempt does not apply.
#[test]
fn a_pack_whose_files_are_all_pack_exempt_is_not_chosen() {
    let (temp, sync) = sync_new_project(&["docs/old.demo"], DOCS_EXEMPT).unwrap();
    assert_eq!(sync, PackSync::default());
    assert_eq!(read(temp.path(), "tenet.toml"), DOCS_EXEMPT);
}

/// The entry that takes the docs folder out of the `demo-docs` contract only.
const DOCS_NAMED: &str =
    "[[pack.exempt]]\ncontract = \"demo-docs\"\npath = \"docs/**\"\nreason = \"Copied docs.\"\n";

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
///
/// A pack contract whose every file an entry that names it takes out is not synced, and an
/// unedited one synced before is removed. The other contract stays, and the next sync is no error.
#[test]
fn a_pack_contract_whose_files_entries_that_name_it_take_out_is_not_synced() {
    let config = format!("[pack]\nuse = \"demo@1\"\n\n{DOCS_NAMED}");
    let files = ["src/a.demo", "docs/guide.md", "docs/b.demo"];
    let (fresh, added) = sync_new_project(&files, &config).unwrap();
    assert_eq!(added.added, ["demo-files"]);
    assert!(!fresh.path().join(DOCS).exists());
    let (temp, project, sync) = sync_demo_project_again(&config).unwrap();
    assert_eq!(list_removed(&sync), ["demo-docs"]);
    assert!(sync.kept.is_empty(), "{sync:?}");
    assert!(temp.path().join(FILES).join("CONTRACT.md").is_file());
    let catalog = Catalog::new(read_demo_files()).unwrap();
    assert_eq!(run(&catalog, &project).unwrap(), PackSync::default());
}

/// Covers `contract-format: tenet-toml-at-the-project-root-holds-the-pack-models-budget`.
///
/// An entry whose `contract` names no contract of the packs in use is an error at sync that names
/// the entry, and sync writes nothing.
#[test]
fn an_entry_that_names_no_pack_contract_in_use_is_an_error_at_sync() {
    let unknown =
        "[[pack.exempt]]\ncontract = \"demo-nope\"\npath = \"docs/**\"\nreason = \"R.\"\n";
    let unused = format!("[pack]\nuse = []\n\n{DOCS_NAMED}");

    for config in [unknown.to_owned(), unused] {
        let temp = TempDir::new().unwrap();
        write(temp.path(), "src/a.demo", "one\n");
        write(temp.path(), "tenet.toml", &config);
        let project = build_project(temp.path(), false);
        let problem = run(&Catalog::new(read_demo_files()).unwrap(), &project).unwrap_err();
        let message = problem.to_string();
        assert!(message.contains("\"docs/**\""), "{message:?}");
        assert_eq!(read(temp.path(), "tenet.toml"), config);
        assert!(!temp.path().join(FILES).exists());
    }
}
