//! Writing a pack's contract folder and removing a contract folder.

use std::{fs, os::unix::fs::symlink};

use tenet_contracts::{
    FileChange,
    has_config,
    has_contract,
    list_assets,
    parse_document,
    remove_asset,
    remove_contract,
    write_asset,
    write_pack_document,
};

const FOLDER: &str = ".contracts/demo-files";

const DOCUMENT: &str = "---\nname: demo-files\ndescription: Demo files.\ngoverns:\n  - \
                        \"**/*.demo\"\n---\n\n# Demo files\n\n## Every demo file ends with a \
                        newline.\n\nPack.\n";

/// Covers `packs: a-synced-contract-carries-pack-name-version-in-its-frontmatter`.
#[test]
fn a_pack_document_is_written_with_its_pack_key_once() {
    let root = tempfile::tempdir().unwrap();
    let written = write_pack_document(root.path(), FOLDER, DOCUMENT, "demo@1").unwrap();
    assert!(written.has_changed);
    let disk = fs::read_to_string(root.path().join(FOLDER).join("CONTRACT.md")).unwrap();
    assert_eq!(disk, written.text);
    assert!(disk.contains("  - \"**/*.demo\"\npack: demo@1\n---\n"));
    let parsed = parse_document("CONTRACT.md", &disk).unwrap();
    assert_eq!(parsed.pack.as_deref(), Some("demo@1"));
    let again = write_pack_document(root.path(), FOLDER, DOCUMENT, "demo@1").unwrap();
    assert!(!again.has_changed);
    assert_eq!(again.text, written.text);
    assert!(has_contract(root.path(), FOLDER));
    assert!(!has_contract(root.path(), ".contracts/other"));
}

/// Covers `packs: a-synced-contract-carries-pack-name-version-in-its-frontmatter`.
#[test]
fn a_stamped_document_or_a_bad_pack_is_refused_and_nothing_is_written() {
    let root = tempfile::tempdir().unwrap();
    let stamped = DOCUMENT.replacen("---\n\n", "pack: demo@1\n---\n\n", 1);
    let refused = write_pack_document(root.path(), FOLDER, &stamped, "demo@1").unwrap_err();
    assert!(refused.message.contains("already names a pack"));
    let bad = write_pack_document(root.path(), FOLDER, DOCUMENT, "demo").unwrap_err();
    assert!(bad.message.contains("`<pack>@<version>`"));
    assert!(!has_contract(root.path(), FOLDER));
}

/// Covers `core-boundaries: only-tenet-contracts-reads-or-writes-a-contract-a-receipt-a`.
#[test]
fn assets_are_written_as_bytes_listed_and_removed_with_their_empty_folders() {
    let root = tempfile::tempdir().unwrap();
    assert_eq!(
        write_asset(root.path(), FOLDER, "checks/lib/run.mjs", b"run\r\n").unwrap(),
        FileChange::Changed
    );
    assert_eq!(
        write_asset(root.path(), FOLDER, "checks/lib/run.mjs", b"run\r\n").unwrap(),
        FileChange::Unchanged
    );
    assert_eq!(
        write_asset(root.path(), FOLDER, "checks/a.mjs", b"a").unwrap(),
        FileChange::Changed
    );
    assert_eq!(
        write_asset(root.path(), FOLDER, "notes.md", b"").unwrap(),
        FileChange::Changed
    );
    let bytes = fs::read(root.path().join(FOLDER).join("assets/checks/lib/run.mjs")).unwrap();
    assert_eq!(bytes, b"run\r\n");
    assert_eq!(
        list_assets(root.path(), FOLDER, "checks").unwrap(),
        ["checks/a.mjs", "checks/lib/run.mjs"]
    );
    assert_eq!(list_assets(root.path(), FOLDER, "").unwrap().len(), 3);
    assert!(
        list_assets(root.path(), FOLDER, "cases")
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        remove_asset(root.path(), FOLDER, "checks/lib/run.mjs").unwrap(),
        FileChange::Changed
    );
    assert_eq!(
        remove_asset(root.path(), FOLDER, "checks/lib/run.mjs").unwrap(),
        FileChange::Unchanged
    );
    assert!(!root.path().join(FOLDER).join("assets/checks/lib").exists());
    assert!(
        root.path()
            .join(FOLDER)
            .join("assets/checks/a.mjs")
            .exists()
    );
}

/// Covers `core-boundaries: only-tenet-contracts-reads-or-writes-a-contract-a-receipt-a`.
#[test]
fn an_asset_path_that_leaves_its_folder_or_crosses_a_link_is_refused() {
    let root = tempfile::tempdir().unwrap();

    for bad in [
        "../escape.mjs",
        "checks//a.mjs",
        "/abs.mjs",
        "checks\\a.mjs",
        "./a.mjs",
    ] {
        let refused = write_asset(root.path(), FOLDER, bad, b"x").unwrap_err();
        assert!(refused.message.contains("is not a plain path"), "{bad:?}");
    }

    let outside = tempfile::tempdir().unwrap();
    fs::create_dir_all(root.path().join(FOLDER).join("assets")).unwrap();
    symlink(
        outside.path(),
        root.path().join(FOLDER).join("assets/checks"),
    )
    .unwrap();
    let linked = write_asset(root.path(), FOLDER, "checks/a.mjs", b"x").unwrap_err();
    assert!(linked.message.contains("is a link"));
    assert!(!outside.path().join("a.mjs").exists());
}

/// Covers `packs: a-pack-contract-that-no-longer-applies-or-that-the-pack-dropped`.
#[test]
fn a_removed_contract_keeps_only_notes_it_was_told_to_keep() {
    let root = tempfile::tempdir().unwrap();
    let _written = write_pack_document(root.path(), FOLDER, DOCUMENT, "demo@1").unwrap();

    for asset in [
        "checks/a.mjs",
        "cases/x.json",
        "cases/x/a.demo",
        "receipt.json",
    ] {
        let _changed = write_asset(root.path(), FOLDER, asset, b"x").unwrap();
    }

    let _notes = write_asset(root.path(), FOLDER, "notes.md", b"## Scope\n\nLocal.\n").unwrap();
    remove_contract(root.path(), FOLDER, true).unwrap();
    assert!(!has_contract(root.path(), FOLDER));
    assert_eq!(list_assets(root.path(), FOLDER, "").unwrap(), ["notes.md"]);
    remove_contract(root.path(), FOLDER, false).unwrap();
    assert!(!root.path().join(FOLDER).exists());
    assert!(root.path().join(".contracts").exists());
}

/// Covers `packs: tenet-scan-syncs-each-pack-contract-whose-governs-matches-at`.
#[test]
fn a_config_file_is_seen_even_when_it_does_not_parse() {
    let root = tempfile::tempdir().unwrap();
    assert!(!has_config(root.path()));
    fs::write(root.path().join("tenet.toml"), "not toml [").unwrap();
    assert!(has_config(root.path()));
}
